/**
 * @rbr2/cutscene — custom lightweight timeline runtime (D-710: no third-party lib).
 *
 * ARCH-001 created this stub; CUT-001 delivers the runtime. `timeline.ts` parses untrusted cutscene
 * JSON into the shared `CutsceneDefinition` shape, `manager.ts` is the D-315 pause/skip state machine
 * (`ICutsceneController`), `watched.ts` is the seen-already port that keeps cutscenes from repeating,
 * `shot.ts` remembers what the timeline currently has on screen for hosts that have to draw or park
 * something (CUT-002), and `pause-gate.ts` is the host-side seam that turns "playing" into "the world's
 * systems do not tick".
 *
 * The package depends on `@rbr2/shared` and nothing else (07 package boundaries). It does not import
 * game-core, the renderer, or the UI: it reports state, emits the four `cutscene.*` events plus
 * `audio.bark`, and lets the composition root wire it to the loop.
 */

export const CUTSCENE_PACKAGE = "@rbr2/cutscene";

/**
 * D-315: cutscenes pause the game and can be skipped immediately. Expressed as a frame number because
 * that is how the question gets asked — `skip()` is meaningful from the very first frame, before
 * `advance()` has ever run.
 */
export const CUTSCENE_SKIP_AVAILABLE_FROM_FRAME = 1;

export {
  CHARACTER_ID_PREFIX,
  CUTSCENE_ID_PREFIX,
  CUTSCENE_STEP_TYPES,
  CutsceneParseError,
  isCutsceneStepType,
  parseCutsceneDefinition,
  parseCutsceneStep,
  parseCutsceneTimeline,
} from "./timeline";

export { createCutsceneManager, createInMemoryCutsceneWatchedStore } from "./manager";
export type {
  CutsceneManager,
  CutsceneManagerOptions,
  CutsceneStepInfo,
  CutsceneWatchedStore,
} from "./manager";

export { createCutsceneShotTracker } from "./shot";
export type { CutsceneShot, CutsceneShotTracker } from "./shot";

export { createReplayableCutsceneWatchedStore } from "./watched";

export { createSimulationGate } from "./pause-gate";
export type { SimulationGate, SimulationRunning, TickedSystem } from "./pause-gate";

