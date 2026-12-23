/**
 * CUT-002 — the shot tracker (`shot.ts`): what a cutscene has on screen, after the step that put it there.
 *
 * The property this file exists to hold is the one every consumer of `tracker.shot` depends on and
 * nothing in `manager.ts` provides: a `setCamera` or `panel` step is instantaneous, so the thing it put
 * on screen is only still there because somebody is remembering it. Both halves matter — holding across
 * the `wait` that follows (tests 2-3), and letting go when the timeline says the world is running again
 * (test 4). Test 4's failure is the one a player feels: a shot outliving `resumeGame` is a camera still
 * parked in the cutscene's framing while the player is back in control, and `camera-gestures.ts`
 * deliberately ignores their mouse while the simulation is held, so nothing they do moves it back.
 *
 * Steps are driven in the order the shipped `cutscene.pause_catch` authors them
 * (`packages/content/json/cutscenes/pause_catch.json`) rather than as invented sequences: this tracker
 * is the only place that beat's presentation tokens are read, so a timeline that stops carrying a
 * `panel` should be felt here.
 */

import { describe, expect, it } from "vitest";
import type { CutsceneDefinition, CutsceneId, CutsceneStep } from "@rbr2/shared";
import type { CutsceneStepInfo } from "./manager";
import { createCutsceneShotTracker, type CutsceneShotTracker } from "./shot";
import {
  CLASS_BORED,
  definition,
  panel,
  pauseGame,
  resumeGame,
  setCamera,
  wait,
} from "./__tests__/cutscene-test-doubles";

const PAUSE_CATCH = "cutscene.pause_catch" as CutsceneId;

/** The shipped BUSTED beat in parsed shape: freeze, park, card, hold, fade, hand back. */
const PAUSE_CATCH_TIMELINE: CutsceneDefinition = definition(PAUSE_CATCH, [
  pauseGame,
  setCamera("close"),
  panel("busted"),
  wait(2400),
  { type: "fadeOut", ms: 400 },
  { type: "fadeIn", ms: 400 },
  resumeGame,
]);

function info(stepIndex: number, step: CutsceneStep): CutsceneStepInfo {
  return {
    cutsceneId: PAUSE_CATCH_TIMELINE.id,
    stepIndex,
    step,
    definition: PAUSE_CATCH_TIMELINE,
    stepCount: PAUSE_CATCH_TIMELINE.steps.length,
  };
}

/** Feed the tracker steps in order, as `CutsceneRuntime.applyStep` does. */
function play(tracker: CutsceneShotTracker, steps: readonly CutsceneStep[], from = 0): void {
  steps.forEach((step, offset) => tracker.onStep(info(from + offset, step)));
}

describe("cutscene shot tracker (CUT-002)", () => {
  it("reports no shot before the timeline has applied anything", () => {
    const tracker = createCutsceneShotTracker();
    expect(tracker.shot).toBeNull();
    // A host clears on every frame its manager is not playing, so clearing an empty tracker is normal.
    expect(() => tracker.clear()).not.toThrow();
    expect(tracker.shot).toBeNull();
  });

  it("holds the framing across the wait that follows it", () => {
    const tracker = createCutsceneShotTracker();
    play(tracker, PAUSE_CATCH_TIMELINE.steps.slice(0, 4));
    expect(tracker.shot?.cameraPreset).toBe("close");
    expect(tracker.shot?.stepIndex).toBe(3);
  });

  it("holds the panel across the fades that keep it on screen, and only the last step takes it down", () => {
    const tracker = createCutsceneShotTracker();
    play(tracker, PAUSE_CATCH_TIMELINE.steps.slice(0, 6));
    expect(tracker.shot?.panelAsset).toBe("busted");
    expect(tracker.shot?.cameraPreset).toBe("close");

    play(tracker, PAUSE_CATCH_TIMELINE.steps.slice(6), 6);
    expect(tracker.shot).toBeNull();
  });

  it("releases the framing when a bare setCamera asks for none, rather than keeping the old one", () => {
    const tracker = createCutsceneShotTracker();
    play(tracker, [pauseGame, setCamera("close"), panel("busted"), { type: "setCamera" }]);
    // Only the camera half is released; a panel the timeline never replaced stays up.
    expect(tracker.shot?.cameraPreset).toBeNull();
    expect(tracker.shot?.panelAsset).toBe("busted");
  });

  it("starts a new shot for a different cutscene instead of blending two timelines", () => {
    const tracker = createCutsceneShotTracker();
    const classBored = definition(CLASS_BORED, [
      setCamera("classroom_desk"),
      panel("panel_class_bored_01"),
    ]);
    classBored.steps.forEach((step, stepIndex) =>
      tracker.onStep({
        cutsceneId: classBored.id,
        stepIndex,
        step,
        definition: classBored,
        stepCount: classBored.steps.length,
      }),
    );
    expect(tracker.shot?.cutsceneId).toBe(CLASS_BORED);
    expect(tracker.shot?.cameraPreset).toBe("classroom_desk");

    // The next beat's first step arrives; nothing carries over from the previous one.
    play(tracker, [wait(100)]);
    expect(tracker.shot?.cutsceneId).toBe(PAUSE_CATCH);
    expect(tracker.shot?.cameraPreset).toBeNull();
    expect(tracker.shot?.panelAsset).toBeNull();
  });

  it("drops the shot when the host clears it for a manager that left playing without resumeGame", () => {
    const tracker = createCutsceneShotTracker();
    // A timeline skipped past its `resumeGame`: the manager retires, and the host's
    // `state !== "playing"` sweep is what releases a hold the timeline never released itself.
    play(tracker, [pauseGame, setCamera("close"), panel("busted")]);
    expect(tracker.shot?.panelAsset).toBe("busted");

    tracker.clear();
    expect(tracker.shot).toBeNull();
  });

  it("freezes the shot it hands out, so a host cannot edit a cutscene's intent", () => {
    const tracker = createCutsceneShotTracker();
    play(tracker, [pauseGame, panel("busted")]);
    expect(tracker.shot).not.toBeNull();
    expect(Object.isFrozen(tracker.shot)).toBe(true);
  });
});
