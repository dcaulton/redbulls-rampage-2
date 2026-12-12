/**
 * Boot contracts used by the apps/web composition root.
 *
 * Mirrors the canonical boot sequence in 07_TECH_ARCHITECTURE.md so the shell
 * can report where it got to even when a later stage fails.
 */

import type { QualityTier, RendererBackend } from "./events";

export type BootStage =
  | "shell-mounted"
  | "input-initialised"
  | "ui-initialised"
  | "save-loaded"
  | "audio-gate"
  | "renderer-detected"
  | "content-loaded"
  | "physics-loaded"
  | "loop-started"
  | "failed";

export interface BootReport {
  readonly reached: BootStage;
  readonly backend: RendererBackend | null;
  readonly qualityTier: QualityTier | null;
  readonly physicsWasmLoaded: boolean;
  readonly messages: readonly string[];
  /** Populated when reached === "failed". */
  readonly fatal?: { readonly stage: BootStage; readonly message: string };
}

export interface BootDependencies {
  readonly canvas: HTMLCanvasElement;
  readonly overlayRoot: HTMLElement;
  readonly debugRoot: HTMLElement;
  /** Injected so tests can drive boot without a GPU or WASM. */
  readonly forceBackend?: RendererBackend;
  readonly reducedQuality?: boolean;
}
