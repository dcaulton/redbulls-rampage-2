/**
 * The narrow backend port the adapter renders through (RNDR-001a).
 *
 * Why this exists at all: `IRenderer` is the app-facing contract, and inside this
 * package there still has to be a seam one level down, for three reasons.
 *
 *   1. Testability. This repo's unit gate runs in `node` with no canvas, no GPU and no
 *      WebGPU adapter, and there is no browser available. A port with four methods can
 *      be faked, so the adapter's real logic — scene graph, streaming, interpolation,
 *      budgets, disposal — is under test, and only the eleven lines that talk to
 *      Three.js are not.
 *   2. Backend selection stays where canon puts it. 07 "Renderer abstraction" and
 *      `apps/web/src/capability.ts` decide WebGPU → WebGL2 → error screen; the adapter
 *      receives the chosen backend and must not re-decide it. Injecting loaders keeps
 *      that boundary honest, and `RendererOptions.forceBackend` disagreeing with the
 *      constructed backend is an error rather than a silent second opinion.
 *   3. `three/webgpu` is heavy and its renderer is a different class. Loading it with
 *      a dynamic `import()` inside the WebGPU loader means a WebGL2 session never
 *      parses it, and a `node` test that never asks for WebGPU never loads it either.
 *
 * The port deliberately mirrors only what the adapter needs from Three.js's renderer:
 * `resize`, `render`, `info`, optional `onDeviceLost`, `dispose`.
 */

import type { Camera, Scene } from "three";
import type { QualityTier, RendererBackend } from "@rbr2/shared";

/** Frame counters read back from a backend renderer for the debug overlay/budgets. */
export interface BackendRenderStats {
  /** Draw calls in the most recent frame; `null` when the backend reports nothing. */
  readonly drawCalls: number | null;
  /** Triangles in the most recent frame; `null` when unreported. */
  readonly triangles: number | null;
}

export interface BackendRenderer {
  readonly backend: RendererBackend;
  /** Surface size in CSS pixels plus the device-pixel ratio already quality-capped. */
  resize(width: number, height: number, dpr: number): void;
  render(scene: Scene, camera: Camera): void;
  info(): BackendRenderStats;
  /**
   * Registers a device-lost handler (D-714: "WebGL2 context loss → game remains
   * playable after recovery"). Optional because the port is satisfied by fakes that
   * have no context to lose.
   */
  onDeviceLost?(handler: () => void): void;
  dispose(): void;
}

export interface BackendContext {
  readonly canvas: HTMLCanvasElement;
  /** Known ahead of construction so antialias/precision can be chosen per tier. */
  readonly qualityTier: QualityTier;
  /** Device-pixel ratio after the quality-tier cap (`QUALITY_DPR_CAP`). */
  readonly dpr: number;
}

export type BackendLoader = (context: BackendContext) => Promise<BackendRenderer>;

/**
 * Loaders by backend. `Partial` on purpose: a build that ships without WebGPU support
 * simply has no entry, and `init()` then fails with a named error instead of
 * half-working.
 */
export type BackendLoaderMap = Partial<Record<RendererBackend, BackendLoader>>;

/** Thrown when `init()` was given a backend this build cannot produce. */
export class BackendUnavailableError extends Error {
  constructor(
    readonly backend: RendererBackend,
    readonly available: readonly RendererBackend[],
    override readonly cause?: unknown,
  ) {
    super(
      `Renderer backend "${backend}" has no loader in this build ` +
        `(registered: ${available.length > 0 ? available.join(", ") : "none"}). ` +
        "WebGPU comes from the three/webgpu entry and WebGL2 from three; see three-backends.ts.",
    );
    this.name = "BackendUnavailableError";
  }
}

/** Thrown when `RendererOptions.forceBackend` contradicts the constructed backend. */
export class BackendConflictError extends Error {
  constructor(
    readonly constructed: RendererBackend,
    readonly requested: RendererBackend,
  ) {
    super(
      `Renderer was constructed for "${constructed}" but init() was passed forceBackend "${requested}". ` +
        "apps/web/src/capability.ts owns backend selection; rebuild the adapter with the chosen backend.",
    );
    this.name = "BackendConflictError";
  }
}

