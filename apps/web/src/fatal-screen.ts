/**
 * Fatal boot screen copy (07 "Graceful degradation": "If Rapier WASM fails, show a
 * clear error screen and do not pretend the game is running", and the same rule for
 * a renderer that cannot be selected — 09 "Boot and renderer").
 *
 * The wording lives here, away from the DOM, because the acceptance criterion is
 * about what the player *reads*: "a clear error screen… the app does not pretend to
 * run". Keeping it a pure function means the unit suite (node, no DOM per
 * vitest.config.ts) can pin the copy, while `main.ts` keeps the element plumbing.
 */

import { PhysicsStartupError } from "./boot";
import { RendererUnavailableError } from "./capability";

export interface FatalNotice {
  readonly detail: string;
  readonly diagnostics: readonly string[];
}

export function fatalNoticeFor(error: unknown): FatalNotice {
  if (error instanceof RendererUnavailableError) {
    return {
      detail: "This browser supports neither WebGPU nor WebGL2, so the game cannot render.",
      diagnostics: [
        `WebGPU: ${error.webgpu.adapterPresent ? "adapter present" : (error.webgpu.error ?? "unavailable")}`,
        `WebGL2: ${error.webgl2.available ? "available" : (error.webgl2.error ?? "unavailable")}`,
        "Try a recent Chrome, Edge, Firefox, or Safari build with hardware acceleration enabled.",
      ],
    };
  }

  if (error instanceof PhysicsStartupError) {
    return {
      detail:
        `The ${error.backend} physics engine failed to start, and the game cannot run without it. ` +
        "Nothing has been simulated, so no world is being shown.",
      diagnostics: [
        `Physics backend: ${error.backend}`,
        `Load error: ${error.causeMessage}`,
        "Physics ships as WASM compiled into the JS bundle (@dimforge/rapier3d-compat). A browser " +
          "with WebAssembly disabled, a Content-Security-Policy without 'wasm-unsafe-eval', or a " +
          "truncated bundle can all stop it loading.",
        "Try a recent Chrome, Edge, Firefox, or Safari build, then hard-reload to discard a stale bundle.",
      ],
    };
  }

  return {
    detail: error instanceof Error ? error.message : String(error),
    diagnostics: [],
  };
}
