import { boot, type GameHandle } from "./boot";
import { RendererUnavailableError } from "./capability";
import { placeholderNoticeText, PlaceholderRenderer } from "./placeholder-renderer";
import type { QualityTier, RendererBackend } from "@rbr2/shared";

/**
 * Composition root.
 *
 * apps/web is the only place that knows which concrete adapters exist
 * (07: "apps/web wires together: renderer backend selection, audio
 * user-gesture gate, save adapter selection").
 */

interface DomRefs {
  readonly canvas: HTMLCanvasElement;
  readonly uiRoot: HTMLElement;
  readonly debugRoot: HTMLElement;
  readonly stubNotice: HTMLElement;
  readonly bootScreen: HTMLElement;
  readonly bootStatus: HTMLElement;
  readonly errorScreen: HTMLElement;
  readonly errorDetail: HTMLElement;
  readonly errorDiags: HTMLUListElement;
}

function requireDom(): DomRefs {
  const get = <T extends HTMLElement>(id: string): T => {
    const el = document.getElementById(id);
    if (!el) throw new Error(`Missing required element #${id}`);
    return el as T;
  };
  return {
    canvas: get<HTMLCanvasElement>("game-canvas"),
    uiRoot: get("ui-root"),
    debugRoot: get("debug-root"),
    stubNotice: get("stub-notice"),
    bootScreen: get("boot-screen"),
    bootStatus: get("boot-status"),
    errorScreen: get("error-screen"),
    errorDetail: get("error-detail"),
    errorDiags: get("error-diags"),
  };
}

/**
 * Dev-only overrides: ?backend=webgpu|webgl2&quality=high|medium|low&debug=1
 * These are conveniences for local work, not a shipped configuration surface.
 */
function readDevParams(): {
  forceBackend?: RendererBackend;
  reducedQuality?: boolean;
  showDebug: boolean;
} {
  const params = new URLSearchParams(location.search);
  const backend = params.get("backend");
  const quality = params.get("quality");
  return {
    ...(backend === "webgpu" || backend === "webgl2" ? { forceBackend: backend } : {}),
    ...(quality === "low" ? { reducedQuality: true } : {}),
    showDebug: params.get("debug") !== "0",
  };
}

function showFatal(dom: DomRefs, error: unknown): void {
  dom.bootScreen.hidden = true;
  dom.errorScreen.hidden = false;

  if (error instanceof RendererUnavailableError) {
    dom.errorDetail.textContent =
      "This browser supports neither WebGPU nor WebGL2, so the game cannot render.";
    dom.errorDiags.replaceChildren(
      ...[
        `WebGPU: ${error.webgpu.adapterPresent ? "adapter present" : (error.webgpu.error ?? "unavailable")}`,
        `WebGL2: ${error.webgl2.available ? "available" : (error.webgl2.error ?? "unavailable")}`,
        "Try a recent Chrome, Edge, Firefox, or Safari build with hardware acceleration enabled.",
      ].map((text) => {
        const li = document.createElement("li");
        li.textContent = text;
        return li;
      }),
    );
  } else {
    dom.errorDetail.textContent = error instanceof Error ? error.message : String(error);
  }

  console.error("[rbr2] fatal boot error", error);
}

function mountResizeHandler(canvas: HTMLCanvasElement, handle: GameHandle): () => void {
  const apply = (): void => {
    const dpr = Math.min(globalThis.devicePixelRatio || 1, 2);
    const width = canvas.clientWidth;
    const height = canvas.clientHeight;
    canvas.width = Math.max(1, Math.floor(width * dpr));
    canvas.height = Math.max(1, Math.floor(height * dpr));
    handle.renderer.resize(width, height, dpr);
  };
  apply();
  globalThis.addEventListener("resize", apply);
  return () => globalThis.removeEventListener("resize", apply);
}

async function main(): Promise<void> {
  const dom = requireDom();
  const dev = readDevParams();
  dom.debugRoot.hidden = !dev.showDebug;

  try {
    const handle = await boot({
      canvas: dom.canvas,
      overlayRoot: dom.uiRoot,
      debugRoot: dom.debugRoot,
      ...(dev.forceBackend ? { forceBackend: dev.forceBackend } : {}),
      ...(dev.reducedQuality ? { reducedQuality: true } : {}),
    });

    const unbindResize = mountResizeHandler(dom.canvas, handle);
    dom.bootScreen.hidden = true;

    // The shell has nothing to draw yet: PlaceholderRenderer satisfies IRenderer
    // but paints no pixels, which otherwise looks identical to a broken build.
    // Gated on the concrete class on purpose — when RNDR-001 swaps in the
    // render-three adapter this check goes false and the notice retires itself.
    if (handle.renderer instanceof PlaceholderRenderer) {
      // Read the identity off the mounted renderer, not the boot report: BootReport
      // keeps backend/qualityTier nullable so a failed boot still has a shape, while
      // IRenderer (shared/src/renderer.ts) guarantees both once one is mounted.
      dom.stubNotice.textContent = placeholderNoticeText(
        handle.renderer.backend,
        handle.renderer.qualityTier,
      );
      dom.stubNotice.hidden = false;
    }

    const stop = handle.start();
    globalThis.addEventListener("beforeunload", () => {
      stop();
      unbindResize();
      handle.dispose();
    });

    // Recorded at startup per D-704; the debug overlay and any telemetry read this.
    // Line-scoped exception: no-console exists to catch leftover debug logging, and
    // this one is a spec'd boot record, not debug noise. Do not widen it.
    // eslint-disable-next-line no-console -- D-704: boot record is read by overlay/telemetry
    console.info("[rbr2] boot complete", handle.report);
    globalThis.__rbr2__ = handle;
  } catch (error) {
    showFatal(dom, error);
  }
}

declare global {
  var __rbr2__: GameHandle | undefined;
}

void main();

export type { QualityTier };
