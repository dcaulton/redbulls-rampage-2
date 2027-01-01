/**
 * CUT-002 integration: getting caught puts a card on the screen, parks the camera, and hands both back.
 *
 * Canon under test — 03:204 / D-119 ("cutscene triggers are contextual — BUSTED state entry"), 02:441 (the
 * BUSTED beat plays while the world is held), 07:238 (sim time frozen), and `docs/ws3/README.md:142` (the
 * BUSTED overlay with the camera parked).
 *
 * This is the seam CUT-001's file could not reach: `test/cutscene-pauses-and-skips.test.ts` drives the
 * manager with `cutscene.request()` and watches the simulation gate. Everything here is driven by
 * `busted.started`, and what it watches is the other three products of a shot — the DOM screen
 * (`apps/web/src/cutscene-screen.ts`), the camera park's command queue
 * (`apps/web/src/cutscene-camera-park.ts`, whose own header promises this file exists), and the watched
 * store's replay rule (`packages/cutscene/src/watched.ts`). No unit project can see any of them: each is
 * `boot()` holding two of its own subsystems in the correct order for one frame.
 *
 * What the doubles stand in for, and why that is honest:
 *
 *  - The three screen elements are field-less fakes behind `CutsceneScreenElement`'s own shape. `apps/web`
 *    has no jsdom, and this asserts classes, text and one style property — the whole contract the module
 *    has with `index.html`.
 *  - `MockRenderer` records `sendCameraCommand` and interprets nothing (`packages/testing`), so these tests
 *    prove which commands boot sent, in what order and how many times. That is the most a headless gate can
 *    claim about a rig; whether `CameraStateHistory` then holds the framing is `packages/render-three`'s
 *    own tested rule.
 *  - `busted.started` is emitted by hand. Its only publisher in the repo is the authority state machine's
 *    `catchTarget()` (`packages/game-core/src/authorities/state-machine.ts:392`), and that path is already
 *    covered by `test/authority-state-machine.test.ts:211`; what is untested until this file is what the
 *    shell does with the event. CUT-003 took that seam apart in its own file afterwards —
 *    `test/catch-starts-busted-cutscene.test.ts` drives the publisher into this same composition root — so the
 *    hand-fired event here stays the narrow question it says it is.
 */
import { afterEach, describe, expect, it } from "vitest";
import type { CameraPresetId } from "@rbr2/shared";
import { SHIPPED_CUTSCENES } from "@rbr2/content";
import { parseCutsceneTimeline } from "@rbr2/cutscene";
import { MockPhysics, MockRenderer } from "@rbr2/testing";
import { boot, type GameHandle } from "../apps/web/src/boot";
import type { CapabilityProbe } from "../apps/web/src/capability";
import { PAUSE_CATCH } from "../apps/web/src/cutscene-trigger";
import type { CutsceneScreenElement } from "../apps/web/src/cutscene-screen";

const STEP_MS = 1000 / 60;

/** The v0.1 story beat — here as the control for the replay rule, not as the subject. */
const CLASS_BORED = "cutscene.class_bored";

/** The classes `index.html` gives the screen's three elements; see `cutscene-screen.ts`. */
const VISIBLE = "is-visible";
const SINK = "is-pointer-sink";

/**
 * The shipped BUSTED timeline, read off the pack rather than retyped: its length in milliseconds decides
 * every frame budget below, so re-pacing `pause_catch.json` moves these tests with it instead of through
 * them. Picked by id out of both shipped files, because `SHIPPED_CUTSCENES` now carries two records and
 * summing all of them would budget the classroom beat into a BUSTED test.
 */
const SHOT = (() => {
  const definitions = SHIPPED_CUTSCENES.flatMap((record) => parseCutsceneTimeline(record));
  const definition = definitions.find((candidate) => candidate.id === PAUSE_CATCH);
  if (definition === undefined) throw new Error(`${PAUSE_CATCH} is not in the shipped pack`);
  return definition;
})();

/** 3200ms as authored: 2400 of `wait` plus the 400ms fade out and back. */
const SHOT_MS = SHOT.steps.reduce((sum, step) => sum + (step.ms ?? 0), 0);
/** Frames the beat needs at most, with the loop's frame arithmetic left in. */
const SHOT_FRAMES = Math.ceil(SHOT_MS / STEP_MS) + 8;

/**
 * The millisecond mark the runtime *applies* a step at. A step is applied as its own duration is consumed —
 * `advance` adds the frame's ms, then while `stepElapsedMs >= step.ms` it moves the cursor and calls
 * `applyStep` (manager.ts:257-264) — so `fadeOut` fires only after the beat's 2400ms `wait` **and** the
 * fade's own 400ms have gone: at 2800ms, not at 2400ms. Derived from the pack for the same reason as
 * `SHOT_MS`; a step type that appeared twice would need this to keep counting, and none does.
 */
function appliedAtMs(stepType: string): number {
  let elapsedMs = 0;
  for (const step of SHOT.steps) {
    elapsedMs += step.ms ?? 0;
    if (step.type === stepType) return elapsedMs;
  }
  throw new Error(`the BUSTED timeline has no ${stepType} step`);
}

/** 2800ms: the frame the dim should be up on. */
const FADE_OUT_FRAME = Math.round(appliedAtMs("fadeOut") / STEP_MS);
/** 3200ms: `fadeIn` and `resumeGame` share this boundary — `resumeGame` carries no ms of its own. */
const SHOT_END_FRAME = Math.round(SHOT_MS / STEP_MS);

/** No WebGPU, a WebGL2 context that always exists, 8 cores → tier "medium" (as every boot rig here). */
const PROBE: CapabilityProbe = {
  gpu: undefined,
  createWebGL2Context: () => ({}),
  devicePixelRatio: 1,
  hardwareConcurrency: 8,
};

/**
 * One of the screen's three elements. Deliberately as dumb as a `<div>`: a class set, an opacity, an
 * attribute map and text. Anything cleverer here would be testing the fake.
 */
class ScreenElement implements CutsceneScreenElement {
  readonly classes = new Set<string>();
  /** `whiteSpace` (CUT-003) is written by the card so its hint's line breaks are breaks. */
  readonly style = { opacity: "0", whiteSpace: "normal" };
  readonly attrs = new Map<string, string>();
  textContent: string | null = null;

  readonly classList = {
    add: (...names: string[]): void => {
      for (const name of names) this.classes.add(name);
    },
    remove: (...names: string[]): void => {
      for (const name of names) this.classes.delete(name);
    },
  };

  setAttribute(name: string, value: string): void {
    this.attrs.set(name, value);
  }
  visible(): boolean {
    return this.classes.has(VISIBLE);
  }
}

/** boot types the three nodes as `HTMLElement`; this module's port is the only member anything reads. */
function asElement(element: ScreenElement): HTMLElement {
  return element as unknown as HTMLElement;
}

interface Rig {
  readonly handle: GameHandle;
  readonly renderer: MockRenderer;
  readonly physics: MockPhysics;
  readonly overlay: ScreenElement;
  readonly fade: ScreenElement;
  readonly veil: ScreenElement;
  /** Every `setPreset` boot has sent, in send order — the camera park's whole output. */
  presets(): CameraPresetId[];
  /** The last `setPreset`, or `null` where the rig has never been told to change preset. */
  lastPreset(): CameraPresetId | null;
  stop(): void;
  pump(frames: number): void;
  /** Fire the event the authority state machine fires on a catch. */
  catchHim(): void;
}

const rigs: Rig[] = [];

afterEach(() => {
  for (const running of rigs.splice(0)) {
    running.stop();
    running.handle.dispose();
  }
});

/**
 * The real boot holding its real DOM contract: `boot()` is given the three cutscene elements it would find
 * in `index.html`, so `createCutsceneScreen` is built rather than skipped and the BUSTED trigger, the shot
 * tracker, the camera park and the screen all run off the frame pump.
 */
async function rig(): Promise<Rig> {
  const renderer = new MockRenderer("webgl2", "medium");
  const physics = new MockPhysics();
  const overlay = new ScreenElement();
  const fade = new ScreenElement();
  const veil = new ScreenElement();

  const handle = await boot({
    canvas: {} as unknown as HTMLCanvasElement,
    overlayRoot: {} as unknown as HTMLElement,
    debugRoot: { textContent: "" } as unknown as HTMLElement,
    cutsceneOverlay: asElement(overlay),
    cutsceneFade: asElement(fade),
    inputVeil: asElement(veil),
    capabilityProbe: PROBE,
    createRenderer: () => renderer,
    createPhysics: () => ({ backend: "mock", world: physics }),
    storage: null,
    cutsceneDefinitions: SHIPPED_CUTSCENES,
  });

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
    renderer,
    physics,
    overlay,
    fade,
    veil,
    presets: (): CameraPresetId[] =>
      renderer.calls.cameraCommands.flatMap((command) =>
        command.kind === "setPreset" ? [command.presetId] : [],
      ),
    lastPreset: (): CameraPresetId | null => built.presets().at(-1) ?? null,
    stop,
    pump: (frames: number): void => {
      for (let frame = 0; frame < frames; frame += 1) {
        const next = pending;
        if (!next) throw new Error("the fixed loop stopped requesting frames");
        clockMs += STEP_MS;
        next(clockMs);
      }
    },
    catchHim: (): void => {
      // The payload `packages/shared/src/events.ts:76` declares. The trigger reads none of it; this is the
      // shape the contract has, so the rig cannot flatter a trigger that only fits its own invention.
      handle.bus.emit("busted.started", { reason: "caught by authority", durationMs: 5000 });
    },
  };
  rigs.push(built);
  return built;
}

/**
 * Pump one frame at a time until the manager leaves `playing`, reporting the frame it happened on counted
 * from the start of the shot — `framesAlreadyPumped` is how many the caller already spent, so a test that
 * wound the beat part-way can still compare against `SHOT_END_FRAME`.
 */
function pumpUntilNotPlaying(running: Rig, limit: number, framesAlreadyPumped = 0): number {
  for (let frame = 1; frame <= limit; frame += 1) {
    running.pump(1);
    if (running.handle.cutscene.state !== "playing") return framesAlreadyPumped + frame;
  }
  throw new Error(`the BUSTED beat was still playing after ${limit} more frames`);
}

describe("the BUSTED catch drives the cutscene screen and the camera through the real composition root", () => {
  it("ships the beat and reaches it from `busted.started` alone", async () => {
    const running = await rig();
    const { handle } = running;

    // Grammar drift is silent otherwise: boot *drops* a rejected record with a message, so a beat that
    // stopped parsing would leave the trigger asking for nothing and the boot log as its only epitaph.
    expect(handle.report.messages.filter((line) => line.startsWith("cutscene:"))).toEqual([]);
    expect(handle.cutscene.has(PAUSE_CATCH)).toBe(true);
    expect(handle.cutscene.list()).toEqual([CLASS_BORED, PAUSE_CATCH]);

    // Nothing in this test holds the manager or calls `request` — the trigger is the only caller, and one
    // event is the whole trigger.
    running.catchHim();
    expect(handle.cutscene.state).toBe("playing");
    expect(handle.cutscene.simulationPaused).toBe(true);
    running.pump(2);
    expect(running.overlay.visible()).toBe(true);
  });

  it("brings up the card, the veil and the parked close-up on the frame the shot starts", async () => {
    const running = await rig();
    const { physics, overlay, veil, fade } = running;

    const stepsBefore = physics.stepLog.length;
    running.catchHim();
    running.pump(1);

    // The card `panel busted` asks for: the slug uppercased for the caption, and verbatim on the attribute
    // so a stylesheet can style by asset once ART-001's real panel art exists. The two lines under it are
    // CUT-003's — the beat holds the world, and Skip is the way out. `cutscene-screen.test.ts` owns the copy;
    // this is the proof it arrives through `boot()`, not just through the module's own rig.
    expect(overlay.textContent).toBe("BUSTED\nSIM PAUSED\nSKIP TO RESUME");
    expect(overlay.attrs.get("data-panel-asset")).toBe("busted");
    expect(overlay.visible()).toBe(true);
    // The veil is up with it: boot's input system already drops the camera gesture while the sim is held, and
    // this is the DOM half — no click reaches the canvas's pointer-lock request under a frozen world.
    expect(veil.visible()).toBe(true);
    expect(veil.classes.has(SINK)).toBe(true);
    // Nothing is dimmed yet: `fadeOut` is step five of seven, behind the beat's 2400ms `wait`.
    expect(fade.style.opacity).toBe("0");
    // The rig is on the shot's preset, claimed once.
    expect(running.presets()).toEqual(["close"]);
    // And the world is held, exactly as the classroom beat holds it (CUT-001's rule, unchanged).
    expect(physics.stepLog.length).toBe(stepsBefore);
  });

  it("holds the close-up for the whole beat without re-sending it, and dims on the beat's own step", async () => {
    const running = await rig();
    const { handle, overlay, fade } = running;

    running.catchHim();
    running.pump(30);
    // A third of the beat gone and the claim is still the single command it was: the hold belongs to
    // `CameraStateHistory` (camera-history.ts rule 1), and boot's per-frame
    // `playerCameraFraming(player, "over_shoulder")` in `RenderFrame.camera` does not knock the rig off. A
    // second `setPreset` every frame would be this packet's own bug, not the renderer's.
    expect(running.presets()).toEqual(["close"]);
    expect(handle.cutscene.state).toBe("playing");
    expect(fade.style.opacity).toBe("0");

    // Step through the rest of the beat one frame at a time and catch the frame the dim comes up on, rather
    // than asserting a frame number copied from the JSON: what is being claimed is that the dip is authored
    // pacing, not that this file is good at arithmetic.
    let dimmedAt = 0;
    for (let frame = 31; frame <= SHOT_FRAMES; frame += 1) {
      running.pump(1);
      if (fade.style.opacity === "1") {
        dimmedAt = frame;
        break;
      }
    }
    expect(dimmedAt).toBeGreaterThan(0);
    // It lands on the boundary `fadeOut` is applied at — 2800ms in, which is the `wait` *plus* the fade's own
    // 400ms. The three-frame tolerance is the fixed loop's frame arithmetic, not the pacing: re-cutting the
    // beat's timing moves this expectation with it, which is the point of deriving it.
    expect(Math.abs(dimmedAt - FADE_OUT_FRAME)).toBeLessThanOrEqual(3);
    // And the shot that owns the dim is still the BUSTED one: the card is up and the rig is still parked on
    // the close-up `setCamera` asked for, five steps into a seven-step timeline.
    expect(running.presets()).toEqual(["close"]);
    expect(overlay.visible()).toBe(true);
    expect(handle.cutscene.state).toBe("playing");
  });

  it("gives the screen, the rig and the world back on the beat's own `resumeGame`", async () => {
    const running = await rig();
    const { handle, physics, overlay, veil, fade } = running;

    running.catchHim();
    running.pump(5);
    // The catch lands between frames and the gate is already down when the loop's first tick runs, so every
    // frame of the beat so far has run with sim time stopped (07:238).
    expect(physics.stepLog).toEqual([]);

    const finishedAt = pumpUntilNotPlaying(running, SHOT_FRAMES, 5);
    expect(handle.cutscene.state).toBe("finished");
    // It ran its authored 3200ms rather than being stepped past or cut short. The three-frame tolerance is
    // the fixed loop's own frame arithmetic, not the pacing.
    expect(Math.abs(finishedAt - SHOT_END_FRAME)).toBeLessThanOrEqual(3);
    // Not one tick of the beat's ~192 frames reached the world — including the frame `resumeGame` was
    // applied on, because `advance()` runs in the frame callback, which is *after* that frame's ticks
    // (fixed-loop.ts:141-182). The freeze is total for the authored duration, and the world's first live
    // step is the next frame's.
    expect(physics.stepLog).toEqual([]);

    // The frame the shot is retired, everything goes back in the same frame: card down, veil down and no
    // longer swallowing the pointer, the fade released, and the player's own preset back on the rig.
    running.pump(1);
    expect(overlay.visible()).toBe(false);
    expect(veil.visible()).toBe(false);
    expect(veil.classes.has(SINK)).toBe(false);
    expect(fade.style.opacity).toBe("0");
    expect(running.lastPreset()).toBe("over_shoulder");
    // The player's pitch and wheel go back as deltas measured against the live rig
    // (`cutscene-camera-park.ts`). This renderer answers `getCameraState` with the framing it was last
    // handed, which is the player's own, so nothing was owed a delta and nothing sent one — an assertion a
    // rig that *had* moved would fail, as it should.
    expect(
      running.renderer.calls.cameraCommands.filter((command) => command.kind !== "setPreset"),
    ).toEqual([]);

    // Live again, at the loop's own rate rather than one step a beat at a time.
    const resumed = physics.stepLog.length;
    running.pump(20);
    expect(physics.stepLog.length).toBeGreaterThan(resumed + 1);
  });

  it("replays on the next catch while the story beat stays watched (03:200, D-119)", async () => {
    const running = await rig();
    const { handle } = running;

    // A BUSTED beat is the presentation of a recurring world state, so `mark` never records it
    // (`createReplayableCutsceneWatchedStore`): `watched()` stays clean and a second catch is not the repeat
    // 03:200's rule exists to suppress.
    running.catchHim();
    pumpUntilNotPlaying(running, SHOT_FRAMES);
    running.pump(1);
    expect(handle.cutscene.watched()).toEqual([]);

    running.catchHim();
    running.pump(2);
    expect(handle.cutscene.state).toBe("playing");
    // One claim, one hand-back, one claim again: the second catch re-parks the rig instead of finding the
    // park already holding a stale shot.
    expect(running.presets()).toEqual(["close", "over_shoulder", "close"]);

    // The story beat keeps the opposite rule: watched once, then refused for the session, and the refusal is
    // reported rather than thrown. The second BUSTED beat has to be stood down first — one manager, one
    // shot at a time, and a `request` against a playing timeline is refused for that reason alone.
    handle.cutscene.skip();
    running.pump(2);
    expect(handle.cutscene.state).toBe("idle");
    expect(handle.cutscene.request(CLASS_BORED)).toBe(true);
    running.pump(2);
    handle.cutscene.skip();
    running.pump(2);
    expect(handle.cutscene.watched()).toEqual([CLASS_BORED]);
    expect(handle.cutscene.request(CLASS_BORED)).toBe(false);
    expect(handle.report.messages.filter((line) => line.includes("already watched"))).toHaveLength(1);
  });

  it("hands the rig and the pointer back on a skip", async () => {
    const running = await rig();
    const { handle, physics, overlay, veil } = running;

    handle.heat.addHeat(2, "test");
    running.catchHim();
    running.pump(10);
    const stepsFrozen = physics.stepLog.length;

    // Nothing in the timeline retires a skipped shot, so the screen and the park both learn it from the shot
    // tracker being cleared once the manager is no longer `playing` (boot's frame callback).
    handle.cutscene.skip();
    running.pump(2);

    expect(handle.cutscene.state).toBe("idle");
    expect(handle.cutscene.simulationPaused).toBe(false);
    expect(overlay.visible()).toBe(false);
    expect(veil.visible()).toBe(false);
    expect(veil.classes.has(SINK)).toBe(false);
    expect(running.lastPreset()).toBe("over_shoulder");
    running.pump(20);
    expect(physics.stepLog.length).toBeGreaterThan(stepsFrozen);
  });

  it("leaves nothing holding the screen, the camera or the bus when the handle is disposed", async () => {
    const running = await rig();
    const { handle, overlay, veil } = running;

    running.catchHim();
    running.pump(5);
    expect(handle.bus.listenerCount("busted.started")).toBe(1);
    expect(running.presets()).toEqual(["close"]);

    running.stop();
    handle.dispose();

    // A half-played beat must not outlive its handle as a dark screen, a pointer sink over the canvas, a rig
    // parked on someone else's preset, or a subscription still asking for one.
    expect(handle.bus.listenerCount("busted.started")).toBe(0);
    expect(overlay.visible()).toBe(false);
    expect(veil.visible()).toBe(false);
    expect(veil.classes.has(SINK)).toBe(false);
    expect(running.lastPreset()).toBe("over_shoulder");
    expect(handle.cutscene.state).toBe("idle");
    expect(handle.cutscene.watched()).toEqual([]);
  });
});
