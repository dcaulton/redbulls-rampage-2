/**
 * CUT-001 — the cutscene runtime (`manager.ts`): who may start one, what the bus is told, and when the
 * world is handed back.
 *
 * The properties this file exists to hold:
 *
 *   - **One owner of the machine.** `playing` is the only state that refuses a new request (D-316: no
 *     overlay during a cutscene, and a second one would inherit the first's freeze). The `skipping` /
 *     `finished` tails are bookkeeping, and a host or a bus listener acting on `cutscene.skipped` is
 *     *chaining* cutscenes, not double-starting them — so the tail retires before the refusal is
 *     consulted. Tests 17-20 are that decision; without it, a listener that queues the next beat would
 *     be refused by the previous beat's own paperwork.
 *   - **The freeze belongs to the state machine, not to a `pauseGame` step** (Note 4). A timeline that
 *     never authors `resumeGame` — or is skipped past it — must still leave the simulation running.
 *   - **Skip is live from frame one** (D-315), including before the first `advance()`, where it means
 *     "never played it": no step is applied, no `audio.bark` escapes, nothing is rendered.
 *
 * The rig uses a real `FakeBus` (so per-name dispatch and the unsubscribe in `dispose()` are genuine),
 * the real `createSimulationGate`, and a `warn` sink — a refusal should be *explained*, so the tests
 * assert the message rather than tolerating console noise.
 */

import { describe, expect, it } from "vitest";
import type { CutsceneDefinition, CutsceneId } from "@rbr2/shared";
import { createCutsceneManager, type CutsceneManager } from "./manager";
import { createSimulationGate } from "./pause-gate";
import type { CutsceneWatchedStore } from "./watched";
import {
  CLASS_BORED,
  FakeBus,
  FakeSystem,
  ROGER,
  bark,
  definition,
  fadeOut,
  panel,
  pauseGame,
  resumeGame,
  setCamera,
  timed,
  wait,
} from "./__tests__/cutscene-test-doubles";

/** A second beat, so a test can talk about *two* cutscenes. */
const NEXT = "cutscene.roger_thinks" as CutsceneId;

/** The shipped v0.1 beat in parsed shape (Note 5): freeze, hold, fade, hand back. */
const CLASS_BORED_TIMELINE: CutsceneDefinition = definition(CLASS_BORED, [
  pauseGame,
  setCamera("classroom_desk"),
  panel("panel_class_bored_01"),
  wait(1200),
  fadeOut(400),
  setCamera("sandbox_follow"),
  resumeGame,
]);

interface RigOptions {
  readonly replayWatched?: boolean;
  readonly watched?: readonly CutsceneId[];
}

/** A manager wired to a real bus, a real gate over two fake world systems, and a watched store we can read. */
function rig(definitions: readonly CutsceneDefinition[], options: RigOptions = {}) {
  const bus = new FakeBus();
  const warnings: string[] = [];
  const steps: Array<{ index: number; type: string }> = [];
  const marks: CutsceneId[] = [];
  const seen = new Set<CutsceneId>(options.watched ?? []);
  const store: CutsceneWatchedStore = {
    list: () => [...seen],
    mark: (cutsceneId) => {
      seen.add(cutsceneId);
      marks.push(cutsceneId);
    },
  };

  // Exactly apps/web's seam: the gate's answer is the manager's flag, and the systems the loop runs are
  // the wrappers, never the originals. The closure only reads `manager` when the loop asks — by which
  // time the declaration below has run — so the forward reference is safe and the binding never moves.
  const gate = createSimulationGate(() => !manager.simulationPaused);
  const physics = new FakeSystem("physics");
  const heat = new FakeSystem("heat");
  const manager: CutsceneManager = createCutsceneManager({
    bus,
    definitions,
    watched: store,
    replayWatched: options.replayWatched,
    warn: (message) => {
      warnings.push(message);
    },
    onStep: (info) => {
      steps.push({ index: info.stepIndex, type: info.step.type });
    },
  });
  return {
    bus,
    manager,
    physics: gate.gate(physics),
    heat: gate.gate(heat),
    physicsTicks: physics.ticks,
    heatTicks: heat.ticks,
    warnings,
    steps,
    marks,
  };
}

describe("requesting a cutscene", () => {
  it("goes through the state machine in the order 07:156 gives", () => {
    const { bus, manager, warnings } = rig([CLASS_BORED_TIMELINE]);

    expect(manager.request(CLASS_BORED)).toBe(true);
    expect(manager.state).toBe("playing");
    expect(manager.current).toBe(CLASS_BORED);
    expect(manager.simulationPaused).toBe(true);
    expect(manager.stepIndex).toBe(0);
    expect(bus.names()).toEqual(["cutscene.requested", "cutscene.started"]);
    expect(bus.emitted.map((entry) => entry.payload)).toEqual([
      { cutsceneId: CLASS_BORED },
      { cutsceneId: CLASS_BORED },
    ]);
    // An accepted request is not a warning.
    expect(warnings).toEqual([]);
  });

  it("freezes the simulation without a `pauseGame` step being consulted", () => {
    const { bus, manager, physics, physicsTicks } = rig([timed(NEXT, 900)]);

    manager.request(NEXT);
    expect(manager.simulationPaused).toBe(true);
    physics.tick(1 / 60);
    expect(physicsTicks).toEqual([]);
    expect(bus.names()).toEqual(["cutscene.requested", "cutscene.started"]);
  });

  it("refuses an unknown id with no event, no freeze, and an explanation", () => {
    const { bus, manager, warnings } = rig([CLASS_BORED_TIMELINE]);

    expect(manager.request("cutscene.missing")).toBe(false);
    expect(manager.state).toBe("idle");
    expect(manager.current).toBeNull();
    expect(manager.simulationPaused).toBe(false);
    expect(manager.stepIndex).toBe(-1);
    expect(bus.names()).toEqual([]);
    expect(warnings).toEqual(['no cutscene definition for "cutscene.missing" (1 registered)']);
  });

  it("refuses a second cutscene while the first is playing, and does not touch the first", () => {
    // D-316: no overlay, no chaining, no queue during a cutscene — the refusal is the design.
    const { bus, manager, warnings } = rig([CLASS_BORED_TIMELINE, timed(NEXT, 400)]);

    manager.request(CLASS_BORED);
    expect(manager.request(NEXT)).toBe(false);
    expect(manager.current).toBe(CLASS_BORED);
    expect(bus.countOf("cutscene.started")).toBe(1);
    expect(warnings).toEqual([
      'cutscene "cutscene.class_bored" is playing; ignored "cutscene.roger_thinks"',
    ]);
  });

  it("knows what is registered, and says so when a hand-built array repeats an id", () => {
    const { manager, warnings } = rig([CLASS_BORED_TIMELINE, definition(CLASS_BORED, [wait(10)])]);

    expect(manager.list()).toEqual([CLASS_BORED]);
    expect(manager.has(CLASS_BORED)).toBe(true);
    expect(manager.has(NEXT)).toBe(false);
    expect(warnings).toEqual([
      'duplicate cutscene definition "cutscene.class_bored" — the later one is in use',
    ]);
  });
});

describe("the simulation gate seam", () => {
  it("stops the world's systems for the duration of a cutscene and releases them at the skip", () => {
    const { manager, physics, heat, physicsTicks, heatTicks } = rig([CLASS_BORED_TIMELINE]);

    physics.tick(1 / 60);
    heat.tick(1 / 60);
    expect([physicsTicks.length, heatTicks.length]).toEqual([1, 1]);

    manager.request(CLASS_BORED);
    for (let frame = 0; frame < 20; frame += 1) {
      physics.tick(1 / 60);
      manager.advance(16.7);
    }
    expect(manager.state).toBe("playing");
    expect([physicsTicks.length, heatTicks.length]).toEqual([1, 1]);

    manager.skip();
    physics.tick(1 / 60);
    heat.tick(1 / 60);
    expect([physicsTicks.length, heatTicks.length]).toEqual([2, 2]);
  });
});

describe("skipping", () => {
  it("works before the first frame, and means the beat was never played", () => {
    // D-315's literal wording: "skipped immediately". The freeze and the release must still pair up —
    // a cutscene that never ran must not leave the world stopped.
    const { bus, manager, steps } = rig([CLASS_BORED_TIMELINE]);

    manager.request(CLASS_BORED);
    manager.skip();
    expect(manager.state).toBe("skipping");
    expect(manager.current).toBe(CLASS_BORED);
    expect(manager.simulationPaused).toBe(false);
    expect(manager.stepIndex).toBe(-1);
    expect(bus.names()).toEqual([
      "cutscene.requested",
      "cutscene.started",
      "cutscene.skipped",
    ]);
    expect(steps).toEqual([]);
  });

  it("releases the gate at the event and keeps no queue behind it", () => {
    const { bus, manager, physics, physicsTicks, steps } = rig([CLASS_BORED_TIMELINE]);

    manager.request(CLASS_BORED);
    manager.advance(600);
    expect(manager.stepIndex).toBe(3);
    expect(manager.simulationPaused).toBe(true);

    manager.skip();
    expect(manager.simulationPaused).toBe(false);
    physics.tick(1 / 60);
    expect(physicsTicks.length).toBe(1);

    // The frames after a skip advance nothing: the tail retires on the next `advance`, and the
    // timeline that was mid-`wait` is gone rather than waiting to be finished.
    manager.advance(600);
    expect(manager.state).toBe("idle");
    manager.advance(600);
    expect(bus.countOf("cutscene.finished")).toBe(0);
    expect(manager.stepIndex).toBe(-1);
    expect(steps).toHaveLength(3);
  });

  it("skips once: a stray keypress in a tail or in idle is inert", () => {
    const { bus, manager } = rig([CLASS_BORED_TIMELINE]);

    manager.skip();
    expect(bus.names()).toEqual([]);

    manager.request(CLASS_BORED);
    manager.skip();
    manager.advance(16.7);
    expect(manager.state).toBe("idle");
    expect(manager.current).toBeNull();

    manager.skip();
    expect(bus.countOf("cutscene.skipped")).toBe(1);
    expect(manager.state).toBe("idle");
  });

  it("marks the cutscene watched, so the repeat request is the one that is refused", () => {
    // Note 4 + D-119: the skip counts as having seen it, and "infrequent, do not repeat" is enforced
    // at request time rather than by starting the beat and cancelling it.
    const { bus, manager, marks, warnings } = rig([CLASS_BORED_TIMELINE]);

    manager.request(CLASS_BORED);
    manager.skip();
    manager.advance(16.7);
    expect(marks).toEqual([CLASS_BORED]);
    expect(manager.watched()).toEqual([CLASS_BORED]);

    expect(manager.request(CLASS_BORED)).toBe(false);
    expect(bus.countOf("cutscene.skipped")).toBe(1);
    expect(warnings.at(-1)).toContain("was already watched; replay is disabled");
  });

  it("lets a host with replay on play the same beat twice", () => {
    // The debug overlay / QA path (`replayWatched`), which must not be the game's default.
    const { manager } = rig([CLASS_BORED_TIMELINE], { replayWatched: true });

    manager.request(CLASS_BORED);
    manager.skip();
    manager.advance(16.7);
    expect(manager.request(CLASS_BORED)).toBe(true);
    expect(manager.state).toBe("playing");
  });
});

describe("a cutscene that runs out", () => {
  it("finishes on the frame the last duration elapses, not before", () => {
    const { bus, manager, marks } = rig([
      definition(CLASS_BORED, [pauseGame, wait(1200), resumeGame]),
    ]);

    manager.request(CLASS_BORED);
    manager.advance(1199);
    expect(bus.names()).toEqual(["cutscene.requested", "cutscene.started"]);
    expect(manager.simulationPaused).toBe(true);

    manager.advance(1);
    expect(bus.names()).toEqual([
      "cutscene.requested",
      "cutscene.started",
      "cutscene.finished",
    ]);
    expect(manager.state).toBe("finished");
    expect(manager.simulationPaused).toBe(false);
    expect(marks).toEqual([CLASS_BORED]);
  });

  it("opens the gate even when the timeline never says `resumeGame`", () => {
    // Note 4: the freeze is owned by the state machine precisely so an unbalanced record cannot strand
    // the world with the physics loop stopped.
    const { bus, manager, physics, physicsTicks } = rig([timed(NEXT, 500)]);

    manager.request(NEXT);
    physics.tick(1 / 60);
    expect(physicsTicks).toEqual([]);

    manager.advance(500);
    expect(manager.state).toBe("finished");
    expect(manager.simulationPaused).toBe(false);
    physics.tick(1 / 60);
    expect(physicsTicks).toEqual([1 / 60]);
    expect(bus.names()).toEqual([
      "cutscene.requested",
      "cutscene.started",
      "cutscene.finished",
    ]);
  });

  it("keeps playing when `resumeGame` arrives mid-timeline", () => {
    // Note 4: the freeze is owned by the state machine, not by a step. A mid-timeline `resumeGame` is
    // validated and reported to the observer as authored data (Note 5) and never moves the gate, so the
    // world stays frozen while the beat keeps playing — and the cutscene still does not end early, so the
    // HUD keeps its skip control.
    const { bus, manager } = rig([
      definition(CLASS_BORED, [pauseGame, wait(300), resumeGame, wait(300)]),
    ]);

    manager.request(CLASS_BORED);
    manager.advance(300);
    expect(manager.state).toBe("playing");
    expect(manager.simulationPaused).toBe(true);
    expect(bus.names()).toEqual(["cutscene.requested", "cutscene.started"]);

    manager.advance(300);
    expect(manager.state).toBe("finished");
    expect(bus.countOf("cutscene.finished")).toBe(1);
  });
});

describe("starting one from the bus", () => {
  it("starts on `cutscene.requested` from any other system, exactly once", () => {
    // 07:156 makes `cutscene.requested` inbound: a trigger system or the debug overlay may ask, and the
    // manager's own emit inside `request()` must not re-enter its listener and start the beat twice.
    const { bus, manager } = rig([CLASS_BORED_TIMELINE]);

    bus.emit("cutscene.requested", { cutsceneId: CLASS_BORED });
    expect(manager.state).toBe("playing");
    expect(manager.simulationPaused).toBe(true);
    expect(bus.countOf("cutscene.requested")).toBe(1);
    expect(bus.countOf("cutscene.started")).toBe(1);
  });

  it("chains from inside the previous beat's `cutscene.skipped`", () => {
    // The behaviour change: a listener acting on the skip is queueing the next beat, and it must not be
    // refused by the `skipping` bookkeeping of the beat that just ended.
    const { bus, manager, warnings } = rig([CLASS_BORED_TIMELINE, timed(NEXT, 400)]);
    bus.on("cutscene.skipped", ({ cutsceneId }) => {
      if (cutsceneId === CLASS_BORED) bus.emit("cutscene.requested", { cutsceneId: NEXT });
    });

    manager.request(CLASS_BORED);
    manager.skip();
    expect(manager.current).toBe(NEXT);
    expect(manager.state).toBe("playing");
    expect(manager.simulationPaused).toBe(true);
    expect(bus.names()).toEqual([
      "cutscene.requested",
      "cutscene.started",
      "cutscene.skipped",
      "cutscene.requested",
      "cutscene.started",
    ]);
    expect(warnings).toEqual([]);
  });

  it("chains from the host straight out of `cutscene.finished`", () => {
    const { bus, manager } = rig([timed(CLASS_BORED, 500), timed(NEXT, 500)]);
    bus.on("cutscene.finished", ({ cutsceneId }) => {
      if (cutsceneId === CLASS_BORED) manager.request(NEXT);
    });

    manager.request(CLASS_BORED);
    manager.advance(500);
    expect(manager.current).toBe(NEXT);
    expect(bus.countOf("cutscene.started")).toBe(2);
    expect(bus.names()).toEqual([
      "cutscene.requested",
      "cutscene.started",
      "cutscene.finished",
      "cutscene.requested",
      "cutscene.started",
    ]);
  });

  it("never nests: a chained beat replaces the previous one rather than stacking", () => {
    const { bus, manager } = rig([CLASS_BORED_TIMELINE, timed(NEXT, 400)]);

    manager.request(CLASS_BORED);
    manager.skip();
    manager.request(NEXT);
    expect(manager.current).toBe(NEXT);
    expect(bus.countOf("cutscene.started")).toBe(2);
    expect(bus.countOf("cutscene.finished")).toBe(0);
    expect(bus.countOf("cutscene.skipped")).toBe(1);
  });

  it("still refuses a watched beat asked for out of a tail, and retires the tail anyway", () => {
    const { manager, warnings } = rig([CLASS_BORED_TIMELINE]);

    manager.request(CLASS_BORED);
    manager.skip();
    expect(manager.state).toBe("skipping");
    expect(manager.request(CLASS_BORED)).toBe(false);
    expect(warnings.at(-1)).toContain("was already watched; replay is disabled");
    expect(manager.state).toBe("idle");
    expect(manager.current).toBeNull();
    expect(manager.simulationPaused).toBe(false);
  });
});

describe("applying steps", () => {
  it("applies every step that has come due, in order, once", () => {
    const { manager, steps } = rig([CLASS_BORED_TIMELINE]);

    manager.request(CLASS_BORED);
    manager.advance(600);
    // The three payload-free/instant steps at the head of the beat all land in the same frame, and the
    // 1200ms `wait` is the one still running.
    expect(steps).toEqual([
      { index: 0, type: "pauseGame" },
      { index: 1, type: "setCamera" },
      { index: 2, type: "panel" },
    ]);
    expect(manager.stepIndex).toBe(3);
  });

  it("tells the host's observer which beat and which step it is", () => {
    const bus = new FakeBus();
    const seen: Array<{ cutsceneId: CutsceneId; stepIndex: number; stepCount: number }> = [];
    const manager = createCutsceneManager({
      bus,
      definitions: [CLASS_BORED_TIMELINE],
      warn: () => undefined,
      onStep: (info) => {
        seen.push({
          cutsceneId: info.cutsceneId,
          stepIndex: info.stepIndex,
          stepCount: info.stepCount,
        });
      },
    });

    manager.request(CLASS_BORED);
    manager.advance(1);
    expect(seen).toEqual([
      { cutsceneId: CLASS_BORED, stepIndex: 0, stepCount: 7 },
      { cutsceneId: CLASS_BORED, stepIndex: 1, stepCount: 7 },
      { cutsceneId: CLASS_BORED, stepIndex: 2, stepCount: 7 },
    ]);
  });

  it("is the only thing that puts a `bark` step on the bus as `audio.bark`", () => {
    const bus = new FakeBus();
    const manager = createCutsceneManager({
      bus,
      definitions: [definition(CLASS_BORED, [pauseGame, bark(ROGER, "voice.beulah.roger_shout"), wait(10)])],
      warn: () => undefined,
    });

    manager.request(CLASS_BORED);
    manager.advance(0);
    expect(bus.names()).toEqual([
      "cutscene.requested",
      "cutscene.started",
      "audio.bark",
    ]);
    expect(bus.emitted.at(-1)?.payload).toEqual({
      barkId: "voice.beulah.roger_shout",
      speaker: ROGER,
    });

    // Skipped before it is due, the bark never happened — the cutscene's audio must not leak.
    const quiet = new FakeBus();
    const other = createCutsceneManager({
      bus: quiet,
      definitions: [definition(CLASS_BORED, [pauseGame, wait(200), bark(ROGER, "voice.a")])],
      warn: () => undefined,
    });
    other.request(CLASS_BORED);
    other.advance(100);
    other.skip();
    expect(quiet.names()).toEqual(["cutscene.requested", "cutscene.started", "cutscene.skipped"]);
  });

  it("stops the frame when a step observer skips mid-timeline", () => {
    // A host callback is host code: it may skip or dispose. Continuing would keep applying steps to a
    // beat that has ended, and worse, could emit `cutscene.finished` on top of the skip.
    const bus = new FakeBus();
    const manager = createCutsceneManager({
      bus,
      definitions: [definition(CLASS_BORED, [pauseGame, wait(100), resumeGame])],
      warn: () => undefined,
      onStep: (info) => {
        if (info.stepIndex === 1) manager.skip();
      },
    });

    manager.request(CLASS_BORED);
    manager.advance(100);
    expect(bus.names()).toEqual([
      "cutscene.requested",
      "cutscene.started",
      "cutscene.skipped",
    ]);
    expect(manager.simulationPaused).toBe(false);
  });
});

describe("dispose", () => {
  it("hands the world back silently and stops taking part in anything", () => {
    const { bus, manager, physics, physicsTicks } = rig([CLASS_BORED_TIMELINE]);

    manager.request(CLASS_BORED);
    manager.dispose();

    // A teardown is not a gameplay event: no `cutscene.finished`, and no watched mark for a beat that
    // never played out — but the freeze must not survive it either.
    expect(bus.names()).toEqual(["cutscene.requested", "cutscene.started"]);
    expect(manager.simulationPaused).toBe(false);
    expect(manager.state).toBe("idle");
    expect(manager.current).toBeNull();
    physics.tick(1 / 60);
    expect(physicsTicks).toEqual([1 / 60]);

    expect(manager.request(CLASS_BORED)).toBe(false);
    bus.emit("cutscene.requested", { cutsceneId: CLASS_BORED });
    manager.advance(5000);
    manager.skip();
    expect(bus.countOf("cutscene.started")).toBe(1);
    expect(manager.state).toBe("idle");
  });

  it("is idempotent", () => {
    const { manager } = rig([CLASS_BORED_TIMELINE]);

    manager.request(CLASS_BORED);
    manager.dispose();
    expect(() => {
      manager.dispose();
    }).not.toThrow();
    expect(manager.simulationPaused).toBe(false);
  });
});
