/**
 * CUT-001 integration: the shipped cutscene freezes the world, and the player can hand it back.
 *
 * Canon under test — D-315 ("cutscenes pause the game and can be skipped immediately"), 07:238 ("the
 * game is paused (sim time frozen) while it plays"), 07 "Cutscene architecture" (JSON timeline, no
 * third-party library, D-710).
 *
 * Why this belongs to the integration project (07 "Testing": real cross-package wiring, mock adapters
 * from `@rbr2/testing`) rather than to a third look at `packages/cutscene`:
 *
 *  - **The timeline is the shipped record.** `SHIPPED_CUTSCENES` is
 *    `packages/content/json/cutscenes/class_bored.json` as JSON, fed through `boot()` → the real parser.
 *    No unit project can see this seam: `packages/cutscene` may not import `@rbr2/content` (07 "Dependency
 *    rule"), which is exactly how a grammar drift — a `wait` step's `ms` is a number, not a label — would
 *    have shipped as a cutscene that silently never plays. The parser's rejection is also *reported and
 *    dropped* by boot (a bad record must not stop the sim booting), so in a unit project the only symptom
 *    would be `handle.report.messages`.
 *  - **The freeze lands in boot's system list, not in the cutscene package.** `createSimulationGate`
 *    wraps the loop's `physics` and `heat` entries (boot.ts). Asserting on those two, through the real
 *    fixed loop, is the difference between "the manager holds a boolean" and "the world stopped".
 *  - **The skip button is wired.** `mountHud`'s `onSkipRequest` now calls `cutscene.skip()`, so a click
 *    here travels all the way into the runtime. UI-001's file could only hand-emit `cutscene.skipped` —
 *    `packages/cutscene` was a placeholder when it was written (its XWR-2 note).
 *
 * Mocks are the two adapters `@rbr2/testing` owns (Rapier WASM and the GPU have their own file,
 * `boot-rapier-physics.test.ts`) plus the HUD's `HudSurface` port in place of `#ui-root` (UI-001 Note 5).
 * No canvas, no WebGL, no DOM.
 */
import { afterEach, describe, expect, it } from "vitest";
import type { CutsceneId, Unsubscribe } from "@rbr2/shared";
import { SHIPPED_CUTSCENES } from "@rbr2/content";
import { parseCutsceneTimeline } from "@rbr2/cutscene";
import { MockPhysics, MockRenderer } from "@rbr2/testing";
import { HUD_HIDDEN_CLASS, type HudNode, type HudSurface } from "@rbr2/ui";
import { boot, type GameHandle } from "../apps/web/src/boot";
import type { CapabilityProbe } from "../apps/web/src/capability";

const STEP_MS = 1000 / 60;

/** The v0.1 story beat (02:461, 08:441) from `packages/content/json/cutscenes/class_bored.json`. */
const CLASS_BORED: CutsceneId = "cutscene.class_bored";

/**
 * The BUSTED beat CUT-002 adds to the shipped pack (`pause_catch.json`). This file never plays it; it is
 * here because the exact library list below has to stay exact, and because the manager refuses *every*
 * timeline when one of them fails to parse — so a beat this rig ignores can still take this one down.
 */
const PAUSE_CATCH: CutsceneId = "cutscene.pause_catch";

/**
 * How long the shipped classroom timeline runs, read off the pack rather than hardcoded so editing
 * `class_bored.json`'s pacing moves these tests with it. Every step that carries an `ms` occupies time:
 * a `wait` for its full length, and a `fadeOut`/`fadeIn` for the fade it was authored with — the runtime
 * treats a step's `ms` as its duration and only a step with none as instantaneous (manager.ts `advance`),
 * which is the "parsed, timed and reported" half of Note 5. Summing only the waits would under-count this
 * record by its two 400ms fades and budget a timeline that never ends in time.
 *
 * CUT-002 adds a second shipped record, which is why this picks the classroom definition by id instead of
 * summing every shipped timeline as it did until then: summed, the two records would budget a beat more
 * than twice the length of the one under test, and the "it ran its authored length" assertion below would
 * be measuring the wrong cutscene. Records are parsed one at a time, the way boot parses them.
 */
const CLASS_BORED_TIMELINE = (() => {
  const definitions = SHIPPED_CUTSCENES.flatMap((record) => parseCutsceneTimeline(record));
  const definition = definitions.find((candidate) => candidate.id === CLASS_BORED);
  if (definition === undefined) throw new Error(`${CLASS_BORED} is not in the shipped pack`);
  return definition;
})();

const TIMELINE_MS = CLASS_BORED_TIMELINE.steps.reduce((sum, step) => sum + (step.ms ?? 0), 0);

/** Frames to out-run the timeline, plus slack for the frame the last step's duration expires on. */
const TIMELINE_FRAMES = Math.ceil(TIMELINE_MS / STEP_MS) + 3;

/** No WebGPU, a WebGL2 context that always exists, 8 cores → tier "medium" (as every boot rig here). */
const PROBE: CapabilityProbe = {
  gpu: undefined,
  createWebGL2Context: () => ({}),
  devicePixelRatio: 1,
  hardwareConcurrency: 8,
};

/** The `#ui-root` stand-in. Kept minimal: these tests read two widgets, not the whole skin. */
class HudNodeDouble implements HudNode {
  readonly attrs = new Map<string, string>();
  readonly classes: Set<string>;
  readonly children: HudNodeDouble[] = [];
  text = "";
  handlers: Array<() => void> = [];

  constructor(
    readonly tag: string,
    className: string,
  ) {
    this.classes = new Set(className.split(" ").filter((name) => name !== ""));
  }

  setAttribute(name: string, value: string): void {
    this.attrs.set(name, value);
  }
  removeAttribute(name: string): void {
    this.attrs.delete(name);
  }
  addClass(name: string): void {
    this.classes.add(name);
  }
  removeClass(name: string): void {
    this.classes.delete(name);
  }
  setTextContent(value: string): void {
    this.text = value;
  }
  appendChild(child: HudNode): void {
    this.children.push(nodeOf(child));
  }
  removeChild(child: HudNode): void {
    const target = nodeOf(child);
    const at = this.children.indexOf(target);
    if (at >= 0) this.children.splice(at, 1);
  }
  onClick(handler: () => void): Unsubscribe {
    this.handlers.push(handler);
    return (): void => {
      this.handlers = this.handlers.filter((candidate) => candidate !== handler);
    };
  }
  /** Fire the live click handlers — what a real click on the widget does. */
  click(): void {
    for (const handler of [...this.handlers]) handler();
  }
  /** True while the skin's hide-with-class is off the node (`HUD_HIDDEN_CLASS`). */
  shown(): boolean {
    return !this.classes.has(HUD_HIDDEN_CLASS);
  }
}

function nodeOf(node: HudNode): HudNodeDouble {
  if (node instanceof HudNodeDouble) return node;
  throw new TypeError("cutscene integration: a HudNode must come from the surface that mounted it");
}

class HudSurfaceDouble implements HudSurface {
  create(tag: string, className = ""): HudNode {
    return new HudNodeDouble(tag, className);
  }
  attach(_root: HudNode): void {}
  detach(_root: HudNode): void {}
  injectStyles(_css: string, _id: string): void {}
}

interface Rig {
  readonly handle: GameHandle;
  readonly physics: MockPhysics;
  /** Every `cutscene.started|skipped|finished` this rig saw, in publish order. */
  readonly events: string[];
  stop(): void;
  /** Drive N animation frames, one fixed tick each — the loop's clock, not wall time. */
  pump(frames: number): void;
  /** A mounted HUD widget by its `HudWidgetKey`. */
  widget(key: string): HudNodeDouble;
}

const rigs: Rig[] = [];

afterEach(() => {
  for (const running of rigs.splice(0)) {
    running.stop();
    running.handle.dispose();
  }
});

/**
 * The real boot: game-core's bus, heat system and fixed loop, `@rbr2/ui`'s `mountHud`, `@rbr2/content`'s
 * shipped cutscene records, and `@rbr2/cutscene`'s manager plus the simulation gate wrapped around the
 * loop's own systems. The substitutions are only the things with no headless implementation (canvas/GPU,
 * Rapier WASM, `localStorage`) and the HUD surface.
 */
async function rig(): Promise<Rig> {
  const renderer = new MockRenderer("webgl2", "medium");
  const physics = new MockPhysics();
  const surface = new HudSurfaceDouble();
  const events: string[] = [];

  const handle = await boot({
    canvas: {} as unknown as HTMLCanvasElement,
    overlayRoot: {} as unknown as HTMLElement,
    debugRoot: { textContent: "" } as unknown as HTMLElement,
    capabilityProbe: PROBE,
    createRenderer: () => renderer,
    createPhysics: () => ({ backend: "mock", world: physics }),
    storage: null,
    hudSurface: surface,
    cutsceneDefinitions: SHIPPED_CUTSCENES,
  });

  for (const name of ["cutscene.started", "cutscene.skipped", "cutscene.finished"] as const) {
    handle.bus.on(name, (payload) => {
      events.push(`${name} ${payload.cutsceneId}`);
    });
  }

  let clockMs = 0;
  let pending: ((timeMs: number) => void) | null = null;
  const stop = handle.start({
    fixedStepMs: STEP_MS,
    now: () => clockMs,
    requestFrame: (callback) => {
      pending = callback;
      return 1;
    },
    cancelFrame: () => {
      pending = null;
    },
  });

  const built: Rig = {
    handle,
    physics,
    events,
    stop,
    pump: (frames: number): void => {
      for (let frame = 0; frame < frames; frame += 1) {
        const next = pending;
        if (!next) throw new Error("the fixed loop stopped requesting frames");
        clockMs += STEP_MS;
        next(clockMs);
      }
    },
    widget: (key: string): HudNodeDouble => {
      const node = handle.hud?.nodeFor(key);
      if (node === undefined) throw new Error(`the mounted HUD has no widget keyed "${key}"`);
      return nodeOf(node);
    },
  };
  rigs.push(built);
  return built;
}

/** Pump one frame at a time until the cutscene leaves `playing`, reporting the frame it happened on. */
function pumpUntilNotPlaying(running: Rig, limit: number): number {
  for (let frame = 1; frame <= limit; frame += 1) {
    running.pump(1);
    if (running.handle.cutscene.state !== "playing") return frame;
  }
  throw new Error(`the cutscene was still playing after ${limit} frames`);
}

describe("the shipped cutscene pauses and skips through the real composition root", () => {
  it("installs the shipped records without a word of complaint", async () => {
    const { handle } = await rig();

    // The pack parses, and boot's cutscene channel stayed silent. This is the assertion that keeps the
    // content grammar and the runtime grammar in step: a rejected record is *dropped with a message*,
    // never fatal, so `class_bored` could vanish from the game with the boot report as its only epitaph.
    // The list is still exact — it just grew by CUT-002's beat. Going loose (`toContain`) would have been
    // the cheaper edit and would have stopped noticing a third record arriving or one of these two vanish.
    expect(handle.report.messages.filter((line) => line.startsWith("cutscene:"))).toEqual([]);
    expect(handle.cutscene.has(CLASS_BORED)).toBe(true);
    expect(handle.cutscene.list()).toEqual([CLASS_BORED, PAUSE_CATCH]);
    expect(handle.cutscene.state).toBe("idle");
    expect(handle.cutscene.simulationPaused).toBe(false);
  });

  it("freezes the world it is playing in, and not the frame loop", async () => {
    const running = await rig();
    const { handle, physics, events, widget } = running;
    handle.heat.addHeat(2, "test");

    expect(handle.cutscene.request(CLASS_BORED)).toBe(true);
    expect(handle.cutscene.state).toBe("playing");
    // The freeze belongs to the state machine, not to the timeline's `pauseGame` step: it is already on
    // before the first frame runs (manager.ts `begin`, packet Note 4).
    expect(handle.cutscene.simulationPaused).toBe(true);
    expect(events).toEqual([`cutscene.started ${CLASS_BORED}`]);

    const stepsFrozen = physics.stepLog.length;
    const heatFrozen = handle.heat.value;
    const ticksBefore = handle.loop?.stats.ticks ?? 0;

    // Forty frames is two-thirds of the way through the timeline's first `wait`.
    running.pump(40);

    expect(handle.cutscene.state).toBe("playing");
    // D-315's "paused" is a sim pause: the two systems the boot shell owns received nothing…
    expect(physics.stepLog.length).toBe(stepsFrozen);
    expect(handle.heat.value).toBe(heatFrozen);
    // …while the loop itself kept running, which is what keeps the HUD live and the skip button clickable
    // (XWR-1: `FixedLoop` has no pause, and nothing may fake one by stopping the pump).
    expect(handle.loop?.stats.ticks ?? 0).toBeGreaterThan(ticksBefore);
    // The affordance came up off the manager's own event, not a hand-emit (UI-001 XWR-2).
    expect(widget("skip").shown()).toBe(true);
    expect(handle.hud?.snapshot().cutscene?.cutsceneId).toBe(CLASS_BORED);
  });

  it("hands the world back when the player clicks the skip button (D-315, D-316)", async () => {
    const running = await rig();
    const { handle, physics, events, pump, widget } = running;
    handle.heat.addHeat(2, "test");
    handle.cutscene.request(CLASS_BORED);
    pump(6);

    const stepsFrozen = physics.stepLog.length;
    const heatFrozen = handle.heat.value;

    widget("skip-button").click();

    // The click reaches the runtime: `skipping` is the manager's own state, and the freeze lifts at the
    // event rather than at the frame that books it (Note 12).
    expect(handle.cutscene.state).toBe("skipping");
    expect(handle.cutscene.simulationPaused).toBe(false);
    expect(events).toEqual([`cutscene.started ${CLASS_BORED}`, `cutscene.skipped ${CLASS_BORED}`]);
    // The affordance went with the payload — the HUD never decided on its own that its request worked.
    expect(widget("skip").shown()).toBe(false);
    expect(handle.hud?.snapshot().cutscene).toBeNull();

    // The tail retires on the next frame, and the world starts again on the one after.
    pump(1);
    expect(handle.cutscene.state).toBe("idle");
    pump(20);
    expect(physics.stepLog.length).toBeGreaterThan(stepsFrozen);
    expect(handle.heat.value).toBeLessThan(heatFrozen);
  });

  it("plays to its authored end, marks the beat watched, and releases the world", async () => {
    const running = await rig();
    const { handle, physics, events, pump } = running;

    handle.cutscene.request(CLASS_BORED);
    const stepsFrozen = physics.stepLog.length;
    const finishedAt = pumpUntilNotPlaying(running, TIMELINE_FRAMES);

    expect(handle.cutscene.state).toBe("finished");
    // It ran its authored length: a timeline's duration is the sum of its `wait`s (07 "Cutscene
    // architecture"), so a timeline that finished in half the frames is one the runtime skipped past.
    expect(finishedAt).toBeGreaterThanOrEqual(Math.floor(TIMELINE_MS / STEP_MS) - 1);
    expect(physics.stepLog.length).toBe(stepsFrozen);
    expect(handle.cutscene.simulationPaused).toBe(false);
    expect(handle.cutscene.watched()).toContain(CLASS_BORED);
    expect(events).toEqual([`cutscene.started ${CLASS_BORED}`, `cutscene.finished ${CLASS_BORED}`]);

    pump(1);
    expect(handle.cutscene.state).toBe("idle");
    const stepsResumed = physics.stepLog.length;
    pump(10);
    expect(physics.stepLog.length).toBeGreaterThan(stepsResumed);
  });

  it("starts from a `cutscene.requested` on the bus, and refuses to repeat itself", async () => {
    const running = await rig();
    const { handle, physics, events, pump } = running;

    // Any system may ask; only the manager decides (07:156's inbound/outbound split). Nothing in this test
    // holds the manager — this is the seam the classroom trigger will use (Note 6, XWR-4).
    const stepsBefore = physics.stepLog.length;
    handle.bus.emit("cutscene.requested", { cutsceneId: CLASS_BORED });
    expect(handle.cutscene.state).toBe("playing");
    pump(10);
    expect(physics.stepLog.length).toBe(stepsBefore);

    handle.cutscene.skip();
    pump(2);
    expect(handle.cutscene.state).toBe("idle");
    pump(5);
    expect(physics.stepLog.length).toBeGreaterThan(stepsBefore);

    // D-119 / 03:200: a skipped beat counts as seen and does not replay. The refusal is reported through
    // the boot log rather than thrown.
    handle.bus.emit("cutscene.requested", { cutsceneId: CLASS_BORED });
    expect(handle.cutscene.state).toBe("idle");
    expect(handle.cutscene.simulationPaused).toBe(false);
    expect(
      handle.report.messages.filter((line) => line.includes("ignored cutscene.requested")),
    ).toHaveLength(1);
    expect(events).toEqual([`cutscene.started ${CLASS_BORED}`, `cutscene.skipped ${CLASS_BORED}`]);
  });

  it("hands the world back on dispose instead of pretending the beat finished", async () => {
    const running = await rig();
    const { handle, physics, events, stop } = running;
    handle.heat.addHeat(2, "test");
    handle.cutscene.request(CLASS_BORED);
    running.pump(5);
    const stepsFrozen = physics.stepLog.length;

    expect(handle.bus.listenerCount("cutscene.requested")).toBe(1);
    stop();
    handle.dispose();

    // A manager disposed mid-cutscene must not leave the simulation frozen for whatever inherits the loop,
    // and it must not credit a half-played timeline: no `cutscene.finished`, nothing watched.
    expect(handle.cutscene.simulationPaused).toBe(false);
    expect(handle.bus.listenerCount("cutscene.requested")).toBe(0);
    expect(handle.cutscene.state).toBe("idle");
    expect(handle.cutscene.watched()).toEqual([]);
    expect(events).toEqual([`cutscene.started ${CLASS_BORED}`]);

    // The loop is stopped, so the world cannot be seen stepping again — but the gate asks the manager
    // every tick, and its answer is now permanently "run".
    expect(physics.stepLog.length).toBe(stepsFrozen);
  });
});

