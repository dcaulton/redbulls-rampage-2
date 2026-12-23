/**
 * The shot tracker (CUT-002).
 *
 * `manager.ts` reports the step it applied and forgets it; a presentation policy needs the opposite
 * question answered — *what is on screen right now*. Neither of the two steps answered here has a
 * duration of its own: `setCamera` holds until the next `setCamera`, and `panel` holds for as long as
 * the `wait` that follows it says (07 "Cutscene architecture" — the step shows an asset, the timeline
 * decides how long). So the answer is "the last one of these the timeline asked for", which only
 * exists if somebody remembers it.
 *
 * Two rules keep it from lying:
 *
 *   - It is driven only by what `CutsceneManager.onStep` reports. It holds no timer, no copy of the
 *     timeline and no prediction, so a skipped or aborted cutscene cannot leave it asserting something
 *     the manager already gave up on. The host that reads it also calls `clear()` once the manager is
 *     no longer `playing`, which covers a timeline that ends without one of the release steps below.
 *   - `resumeGame` clears it. That step is the timeline's own "the world is running again" marker, so
 *     a shot outliving it would be a hold with nothing left holding it. The visible failure of getting
 *     this backwards is worse than a stale frame: the camera stays parked in the cutscene's framing
 *     after the player is back in control, and a player who has never touched the mouse cannot orbit
 *     the rig back (PAL-2, and `camera-gestures.ts` suppresses gestures while the sim is held).
 *
 * `cameraPreset` and `panelAsset` are loose strings, not branded ids. `timeline.ts` already rejected a
 * `setCamera` step whose preset is not one of the shipped framings and a `panel` step with an empty
 * asset, and what a host *does* with either token is the host's business: apps/web parks the rig on the
 * first and draws a card for the second. This package owns neither the camera nor the screen.
 */

import type { CutsceneId } from "@rbr2/shared";
import type { CutsceneStepInfo } from "./manager";

/** What a cutscene currently has on screen, as of the step the manager last applied. */
export interface CutsceneShot {
  readonly cutsceneId: CutsceneId;
  /** Index into the definition's steps, so a report can name the step rather than the moment. */
  readonly stepIndex: number;
  /** The framing a `setCamera` asked for and nothing has replaced — null when the timeline wants none. */
  readonly cameraPreset: string | null;
  /** The panel asset a `panel` asked for and nothing has replaced — null when nothing is shown. */
  readonly panelAsset: string | null;
}

export interface CutsceneShotTracker {
  /**
   * Wire straight into `CutsceneManagerOptions.onStep` — the signatures are the same on purpose, so
   * boot does not have to adapt, reorder or re-report anything between the manager and the shot.
   */
  onStep(info: CutsceneStepInfo): void;
  /** Drop the shot. Call it whenever the manager is not `playing`, and on dispose. */
  clear(): void;
  /** Null while no cutscene is holding a shot. */
  readonly shot: CutsceneShot | null;
}

export function createCutsceneShotTracker(): CutsceneShotTracker {
  let current: CutsceneShot | null = null;

  return {
    onStep: (info: CutsceneStepInfo): void => {
      const step = info.step;
      // A step of a different cutscene is a new shot, not a continuation: two timelines must not blend
      // their framing and panel into a third thing no timeline ever asked for. (`CutsceneRuntime` cannot
      // currently apply a step of one timeline while `playing` another, but this tracker outlives one
      // manager's decisions and must not depend on them.)
      const held = current !== null && current.cutsceneId === info.cutsceneId ? current : null;
      if (step.type === "resumeGame") {
        current = null;
        return;
      }
      current = Object.freeze({
        cutsceneId: info.cutsceneId,
        stepIndex: info.stepIndex,
        cameraPreset:
          step.type === "setCamera" ? (step.preset ?? null) : (held?.cameraPreset ?? null),
        panelAsset: step.type === "panel" ? (step.asset ?? null) : (held?.panelAsset ?? null),
      });
    },

    clear: (): void => {
      current = null;
    },

    get shot(): CutsceneShot | null {
      return current;
    },
  };
}