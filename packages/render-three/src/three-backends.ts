/**
 * The two real Three.js backends behind the port (RNDR-001a).
 *
 * Import boundary, which is the point of this file:
 *   - `WebGLRenderer` is imported statically from `"three"` — it is in the main entry
 *     and is the fallback every build needs.
 *   - `WebGPURenderer` lives only in `"three/webgpu"` and is loaded with a dynamic
 *     `import()` inside the WebGPU loader. That keeps the WebGPU/TSL bundle out of a
 *     WebGL2 session, and it means nothing in the `node` unit gate evaluates
 *     `three/webgpu` at import time — `three.webgpu.js` is a browser bundle.
 *   - Nothing else in this package may import `three/webgpu`; the loader map is the
 *     single seam.
 *
 * Device loss (D-714): three r187's `WebGLRenderer` registers its own
 * `webglcontextlost` listener and exposes no public lost event (verified in
 * `three/build/three.module.js`), so this file listens on the canvas itself — and does
 * so *before* the renderer is constructed, which three's own source comment (#12753)
 * requires. three's common `Renderer` (which `WebGPURenderer` extends) instead calls a
 * replaceable `renderer.onDeviceLost` callback (`three/build/three.webgpu.js`), so the
 * WebGPU loader wraps that and chains to three's default.
 */

import { WebGLRenderer } from "three";
import type { Camera, Scene } from "three";

import type {
  BackendContext,
  BackendLoader,
  BackendLoaderMap,
  BackendRenderStats,
  BackendRenderer,
} from "./backend-port";

function numberAt(source: unknown, key: string): number | null {
  if (typeof source !== "object" || source === null) return null;
  const value = (source as Record<string, unknown>)[key];
  return typeof value === "number" && Number.isFinite(value) ? value : null;
}

function numberHolder(source: unknown, key: string): unknown {
  if (typeof source !== "object" || source === null) return undefined;
  return (source as Record<string, unknown>)[key];
}

/**
 * Frame counters off a Three.js renderer, tolerant of the two `Info` shapes in r187:
 * the legacy `WebGLRenderer.info.render` resets `calls` each render, while the common
 * `Renderer.info.render` reports cumulative `calls` alongside per-frame
 * `frameCalls`/`drawCalls`. Preferring `drawCalls`, then `frameCalls`, then `calls`
 * yields per-frame numbers for both, which is what a draw-call budget needs.
 */
export function readRenderStats(renderer: unknown): BackendRenderStats {
  const render = numberHolder(numberHolder(renderer, "info"), "render");
  return {
    drawCalls: numberAt(render, "drawCalls") ?? numberAt(render, "frameCalls") ?? numberAt(render, "calls"),
    triangles: numberAt(render, "triangles"),
  };
}

export interface CanvasEventTargetLike {
  addEventListener(type: string, listener: (event: unknown) => void): void;
  removeEventListener(type: string, listener: (event: unknown) => void): void;
}

/**
 * Listens for WebGL context loss on the canvas and returns an unsubscribe function.
 *
 * Exported because it is the piece of GPU plumbing this package can prove without a
 * browser: pure DOM event wiring, against an object that can be faked.
 */
export function registerContextLostListener(
  canvas: CanvasEventTargetLike,
  handler: () => void,
): () => void {
  const listener = (event: unknown): void => {
    // Cancelling the default is what keeps context restoration possible at all.
    (event as { preventDefault?: () => void } | null)?.preventDefault?.();
    handler();
  };
  canvas.addEventListener("webglcontextlost", listener);
  return () => canvas.removeEventListener("webglcontextlost", listener);
}

/**
 * Wraps a common-`Renderer`'s replaceable `onDeviceLost` callback, chaining to three's
 * default handler so three still marks the device as lost. Returns an unsubscribe.
 */
export function registerRendererDeviceLostHook(renderer: unknown, handler: () => void): () => void {
  if (typeof renderer !== "object" || renderer === null) return () => {};
  const holder = renderer as Record<string, unknown>;
  if (typeof holder.onDeviceLost !== "function") return () => {};
  const original = holder.onDeviceLost as (...args: unknown[]) => void;
  holder.onDeviceLost = (...args: unknown[]): void => {
    handler();
    original(...args);
  };
  return () => {
    holder.onDeviceLost = original;
  };
}

/**
 * WebGL2 backend — the D-714 fallback path, and the only backend this repo has ever
 * actually run.
 *
 * `setSize(w, h, false)` deliberately leaves the canvas `style` attribute alone:
 * `apps/web` sizes the canvas in CSS, and letting three write inline pixel sizes would
 * fight the layout on every resize.
 */
export const loadWebGL2Backend: BackendLoader = async ({ canvas, qualityTier, dpr }: BackendContext) => {
  const handlers: Array<() => void> = [];
  // Registered before the context exists — see the #12753 note in the header.
  const unsubscribe = registerContextLostListener(canvas, () => {
    for (const handler of handlers) handler();
  });

  let renderer: WebGLRenderer;
  try {
    renderer = new WebGLRenderer({
      canvas,
      // 06 "flat colours, simple materials": MSAA buys little on a flat-shaded cartoon
      // scene and costs the most exactly where the budget is tightest.
      antialias: qualityTier !== "low",
      alpha: false,
      stencil: false,
      depth: true,
      powerPreference: "high-performance",
    });
  } catch (error) {
    unsubscribe();
    throw error;
  }

  // 06 "baked lighting" plus 07's "<= 1 dynamic shadow-casting light (fallback)": the
  // adapter installs no shadow-casting light, so the shadow pass never runs.
  renderer.shadowMap.enabled = false;
  renderer.setPixelRatio(dpr);

  let disposed = false;
  const port: BackendRenderer = {
    backend: "webgl2",
    resize(width: number, height: number, ratio: number): void {
      if (disposed) return;
      renderer.setPixelRatio(ratio);
      renderer.setSize(width, height, false);
    },
    render(scene: Scene, camera: Camera): void {
      if (disposed) return;
      renderer.render(scene, camera);
    },
    info(): BackendRenderStats {
      return readRenderStats(renderer);
    },
    onDeviceLost(handler: () => void): void {
      handlers.push(handler);
    },
    dispose(): void {
      if (disposed) return;
      disposed = true;
      unsubscribe();
      renderer.dispose();
    },
  };
  return port;
};

/**
 * The `three/webgpu` renderer, described by hand.
 *
 * `@types/three` does declare `WebGPURenderer`, but the package only needs six members,
 * and naming them here keeps the WebGPU surface from leaking past this file. `init()` is
 * optional because three has moved adapter/GPU-adapter initialisation between the
 * constructor and an explicit await across releases; the loader calls it when present.
 */
interface WebGPURendererLike {
  setPixelRatio(value: number): void;
  setSize(width: number, height: number, updateStyle?: boolean): void;
  render(scene: Scene, camera: Camera): void;
  dispose(): Promise<void> | void;
  info?: unknown;
  onDeviceLost?: (info: unknown) => void;
}

type WebGPURendererConstructor = new (parameters: {
  canvas: HTMLCanvasElement;
  antialias?: boolean;
  alpha?: boolean;
  stencil?: boolean;
  depth?: boolean;
}) => WebGPURendererLike;

/** Loads `three/webgpu` and builds its renderer. Separate export to make the seam visible. */
export async function createWebGPURenderer(context: BackendContext): Promise<WebGPURendererLike> {
  const webgpu = (await import("three/webgpu")) as unknown as {
    WebGPURenderer: WebGPURendererConstructor;
  };
  const renderer = new webgpu.WebGPURenderer({
    canvas: context.canvas,
    antialias: context.qualityTier !== "low",
    alpha: false,
    stencil: false,
    depth: true,
  });
  const initialisable = renderer as WebGPURendererLike & { init?: () => Promise<void> };
  await initialisable.init?.();
  return renderer;
}

/** WebGPU backend. Only constructed when capability detection picked WebGPU. */
export const loadWebGPUBackend: BackendLoader = async (context: BackendContext) => {
  const renderer = await createWebGPURenderer(context);
  const handlers: Array<() => void> = [];
  const unsubscribe = registerRendererDeviceLostHook(renderer, () => {
    for (const handler of handlers) handler();
  });
  renderer.setPixelRatio(context.dpr);

  let disposed = false;
  const port: BackendRenderer = {
    backend: "webgpu",
    resize(width: number, height: number, ratio: number): void {
      if (disposed) return;
      renderer.setPixelRatio(ratio);
      renderer.setSize(width, height, false);
    },
    render(scene: Scene, camera: Camera): void {
      if (disposed) return;
      renderer.render(scene, camera);
    },
    info(): BackendRenderStats {
      return readRenderStats(renderer);
    },
    onDeviceLost(handler: () => void): void {
      handlers.push(handler);
    },
    dispose(): void {
      if (disposed) return;
      disposed = true;
      unsubscribe();
      // three's common Renderer.dispose() is async; IRenderer.dispose() is not, and the
      // shell's teardown must not fork on backend. Nothing may touch the GPU after this.
      void Promise.resolve(renderer.dispose()).catch(() => {
        /* a lost device cannot be disposed; there is nothing actionable to do */
      });
    },
  };
  return port;
};

/** The loaders a normal build ships with. Tests substitute this map. */
export const DEFAULT_BACKEND_LOADERS: BackendLoaderMap = {
  webgpu: loadWebGPUBackend,
  webgl2: loadWebGL2Backend,
};
