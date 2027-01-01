/**
 * LOOP-001: the debug panel's slice button, against a booted game.
 *
 * The packet's exit gate is a sequence — the button produces the alarm's flash, the authority cue, a BUSTED cutscene
 * and a way back, in that order (`docs/packets/LOOP-001.md:41-44`) — and its falsifier is "the button runs and one
 * stage does not occur". No existing file can see that: `test/fire-alarm-visible-effect.test.ts` watches the wash,
 * `test/prank-authority-link.test.ts` watches the chip and the report, `test/catch-starts-busted-cutscene.test.ts`
 * watches the manager. What none of them watches is a single caller walking all of them inside one running game,
 * which is exactly what `apps/web/src/debug-slice.ts` is. So this file clicks it — through `debugSliceSummary`, the
 * very function `main.ts` wires to the panel's `loop → busted` row, so the button and the assertion travel together.
 *
 * The rig is the alarm stage of `test/prank-authority-link.test.ts` (one zone carrying both a patrol route and a
 * station, which is what makes the pull a *reporting* change rather than a silent one) carrying the cutscene nodes and
 * shipped definitions of `test/catch-starts-busted-cutscene.test.ts` (without them `pause_catch` has no timeline to be
 * requested with and no screen to draw on). One boot per case: the alarm's cooldown (`fire_alarm.json`'s
 * `cooldownSeconds`, keyed prank+prop per 04:154) is part of the slice's behaviour rather than an obstacle in front of
 * it, so the second click is its own case below.
 *
 * What this file does not do is edit a gameplay rule to make a stage happen. The refusals and the broken builds are
 * built by handing the *harness* a handle view with one member withheld or replaced — `debug-panel.test.ts`'s
 * `withoutAuthoritySeam` trick — because a debug control's other job is to answer an older build in words instead of
 * throwing at it (`debug-panel.ts:437-441`). The alarm, the authority report, the trigger, the manager and the pause
 * gate stay exactly as `boot()` composed them.
 */
import { afterEach, describe, expect, it } from "vitest";
import type { GameEventMap, GameEventName, RigidBodyDesc } from "@rbr2/shared";
import { SHIPPED_CUES, SHIPPED_CUTSCENES, SHIPPED_PRANKS } from "@rbr2/content";
import { MockAudio, MockRenderer } from "@rbr2/testing";
import { PLAYER_ENTITY_ID, boot, type BootOptions, type GameHandle } from "../apps/web/src/boot";
import type { CapabilityProbe } from "../apps/web/src/capability";
import { describeSpawnPlacement } from "../apps/web/src/boot-spawn";
import {
  DEBUG_SLICE_ALARM_RUNG,
  DEBUG_SLICE_AUTHORITY_STATE,
  DEBUG_SLICE_BUSTED_DURATION_MS,
  DEBUG_SLICE_BUSTED_PAYLOAD,
  DEBUG_SLICE_BUSTED_REASON,
  DEBUG_SLICE_MAX_FRAMES,
  debugSliceSummary,
  runAlarmAuthorityBustedSlice,
} from "../apps/web/src/debug-slice";
import { PAUSE_CATCH } from "../apps/web/src/cutscene-trigger";
import { FIRE_ALARM_PRANK_ID, FIRE_ALARM_PROP_ID } from "../apps/web/src/fire-alarm-wiring";
import {
  FIRE_ALARM_FLASH_EFFECT_ID,
  prankEffectFlashColour,
  prankEffectFlashState,
  stylePrankEffectFlashLayer,
  type PrankEffectFlashLayer,
  type PrankEffectFlashState,
  type PrankEffectFlashStyle,
} from "../apps/web/src/prank-effect-flash";
import type { CutsceneScreenElement } from "../apps/web/src/cutscene-screen";

/** The step every rig drives with — boot's own fixed step, the one `test/**` drives the game with. */
const STEP_MS = 1000 / 60;

/** The one zone, carrying both a patrol route and the station, for the reason given in the header. */
const ZONE_ID = "zone.hallway.loop001";
const AUTHORITY_ID = "char.patrol_authority";
/** The station's door, far enough from the capsule's spawn point that Roger does not start inside it. */
const ALARM_Z = 1.1;
const ALARM_VERB = "pull";

/** Frames of ordinary simulation before the click, so the slice starts on a warm world rather than frame one. */
const SETTLE_FRAMES = 10;

const ALARM_WASH_COLOUR = prankEffectFlashColour(FIRE_ALARM_FLASH_EFFECT_ID);

/**
 * The alarm station with the two ids the wiring matches on (`fire-alarm-wiring.ts:204-215`), in
 * `test/fire-alarm-visible-effect.test.ts`'s shape. No `semanticTag`, for that file's reason — it would install a
 * collider between the capsule and the prop.
 */
const ALARM_PROP: Record<string, unknown> = {
  id: FIRE_ALARM_PROP_ID,
  debugLabel: "TEST ALARM",
  displayName: "Fire Alarm Pull Station",
  position: { x: 0, y: 0, z: ALARM_Z },
  bounds: { min: { x: -0.2, y: 0, z: ALARM_Z - 0.1 }, max: { x: 0.2, y: 1.4, z: ALARM_Z + 0.1 } },
  interactable: true,
  requiredVerb: ALARM_VERB,
  hooks: { on_interact: FIRE_ALARM_PRANK_ID },
};

/**
 * The one zone, doing both jobs: a `zone.hallway*` name so `prank.fire_alarm`'s `allowedZones` (04:150 as D-813)
 * accepts the pull, and a `patrol` block so there is an authority on screen for the alarm to speak about — the
 * shape of `test/prank-authority-link.test.ts:86-110`, because `boot()` decides who is an authority from the zone's
 * `patrol.authorityCharacterId`, not from a field on the character record.
 */
const PACK = {
  zones: [
    {
      id: ZONE_ID,
      displayName: "Alarm Stage",
      patrol: {
        authorityCharacterId: AUTHORITY_ID,
        waypoints: [
          { x: 0, y: 0, z: 0 },
          { x: 0, y: 0, z: 1.2 },
        ],
        speedMps: 1.2,
        waitSeconds: 4,
      },
    },
  ],
  props: [ALARM_PROP],
  characters: [
    {
      id: AUTHORITY_ID,
      displayName: "Hall Monitor",
      placement: { zoneId: ZONE_ID, position: { x: 0, y: 0, z: 9 }, yawRadians: 0 },
    },
  ],
};

/** The floor from `test/fire-alarm-visible-effect.test.ts:58` — nothing here drifts off it. */
const FLOOR: RigidBodyDesc = {
  kind: "fixed",
  transform: { position: { x: 0, y: -1.5, z: 0 }, rotation: { x: 0, y: 0, z: 0, w: 1 } },
  collider: { kind: "cuboid", halfExtents: { x: 60, y: 1, z: 60 } },
  semanticTag: "ground",
};
const FLOOR_ID = "arena.loop001_floor";

const PROBE: CapabilityProbe = {
  gpu: undefined,
  createWebGL2Context: () => ({}),
  devicePixelRatio: 1,
  hardwareConcurrency: 8,
};

/** The three nodes the shell mounts the card / fade / veil layer into — the host of `cutscene-screen.ts`. */
class ScreenElement implements CutsceneScreenElement {
  readonly classes = new Set<string>();
  /** `opacity` is the fade's; `whiteSpace` is the card's, for the hint's line breaks. */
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
    return this.classes.has("is-visible");
  }
}

/** The flash layer as the shell hands it to boot: a bare element, styled by the module that owns the look. */
function flashLayer(): PrankEffectFlashLayer {
  const style: PrankEffectFlashStyle = {
    background: "",
    opacity: "",
    position: "",
    inset: "",
    pointerEvents: "",
    zIndex: "",
  };
  const layer: PrankEffectFlashLayer = { style, dataset: {} };
  stylePrankEffectFlashLayer(layer);
  return layer;
}

interface Rig {
  readonly handle: GameHandle;
  /** The DEV-004 overlay node boot writes its report into. */
  readonly overlay: { textContent: string };
  /** The wash layer, so a case can read it dark before the click that is supposed to light it. */
  readonly layer: PrankEffectFlashLayer;
  /** Every slice-relevant publish since the boot, in bus order. The exit gate is an order, so this keeps one. */
  readonly timeline: string[];
  /** What the wash and the cutscene manager reported the instant the catch signal went out — `null` if it never did. */
  readonly atCatch: () => AtCatch | null;
  /** How many frames the hand-driven pump has run: the loop's own heartbeat. */
  frames(): number;
  run(frames: number): void;
  stop(): void;
}

/** What the wash and the cutscene manager reported while the catch signal was being delivered. */
interface AtCatch {
  readonly flash: PrankEffectFlashState;
  readonly cutscene: string | null;
  readonly simulationPaused: boolean;
}

const booted: GameHandle[] = [];

afterEach(() => {
  for (const handle of booted.splice(0)) handle.dispose();
});

/**
 * Boot the alarm stage on a scripted frame loop, with the cutscene layer mounted and the shipped definitions
 * registered — the alarm stage of `test/prank-authority-link.test.ts` plus the cutscene half of
 * `test/catch-starts-busted-cutscene.test.ts`, for the reasons in this file's header.
 *
 * `prank.effect` and `busted.started` are recorded from outside, by a reader that owns none of it, because the exit
 * gate is an order. The wash is sampled from inside the `busted.started` listener on purpose: the slice runs from the
 * click handler and pumps nothing between the alarm and the catch signal — its waits test the condition before the
 * first pump, and both the authority claim and the cutscene request land on the publish — so that instant is the only
 * one this file can read the flash at, and it is the instant the gate is about.
 */
async function bootStage(): Promise<Rig> {
  const layer = flashLayer();
  const overlay = { textContent: "" };
  const cutsceneOverlay = new ScreenElement();
  const cutsceneFade = new ScreenElement();
  const inputVeil = new ScreenElement();
  const handle = await boot({
    canvas: {} as unknown as HTMLCanvasElement,
    overlayRoot: {} as unknown as HTMLElement,
    debugRoot: overlay as unknown as HTMLElement,
    // The three nodes `index.html` gives the cutscene layer, so the trigger, the shot tracker and the simulation gate
    // all run for real — as in `test/catch-starts-busted-cutscene.test.ts:156-168`.
    cutsceneOverlay: cutsceneOverlay as unknown as HTMLElement,
    cutsceneFade: cutsceneFade as unknown as HTMLElement,
    inputVeil: inputVeil as unknown as HTMLElement,
    // …and the node `main.ts` gives the flash layer, the half `test/fire-alarm-visible-effect.test.ts` proves.
    prankEffectRoot: layer as unknown as HTMLElement,
    capabilityProbe: PROBE,
    createRenderer: () => new MockRenderer("webgl2", "medium"),
    audio: new MockAudio(),
    contentZones: PACK.zones,
    contentProps: PACK.props,
    contentCharacters: PACK.characters,
    contentPranks: SHIPPED_PRANKS,
    contentCues: SHIPPED_CUES,
    contentBarks: [],
    cutsceneDefinitions: SHIPPED_CUTSCENES,
  } satisfies BootOptions);
  booted.push(handle);
  handle.physics.world.createBody(FLOOR_ID, FLOOR);

  // boot's own frame pump, driven by hand: the callbacks it registers are what advance the loop, the cutscene and the
  // screen, and a loop that stops requesting frames throws — which is the check behind "the game is still running".
  let clockMs = 0;
  let frames = 0;
  let pending: ((timeMs: number) => void) | null = null;
  handle.start({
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

  const caught: { value: AtCatch | null } = { value: null };
  // Recorded from outside the slice, by a reader that owns none of it, because the exit gate is an order. The wash and
  // the manager are sampled inside the `busted.started` listener on purpose: the slice runs from the click handler and
  // pumps nothing between the alarm and the catch signal — its waits test the condition before the first pump, and both
  // the authority claim and the cutscene request land on the publish — so this is the one instant they can be read at,
  // and it is the instant the gate is about.
  handle.bus.on("prank.effect", () => {
    rig.timeline.push("prank.effect");
  });
  handle.bus.on("busted.started", (payload) => {
    rig.timeline.push(`busted.started ${JSON.stringify(payload)}`);
    caught.value = {
      flash: prankEffectFlashState(layer),
      cutscene: handle.cutscene.current,
      simulationPaused: handle.cutscene.simulationPaused,
    };
  });
  handle.bus.on("cutscene.started", (payload) => {
    rig.timeline.push(`cutscene.started ${JSON.stringify(payload)}`);
  });
  const rig: Rig = {
    handle,
    overlay,
    layer,
    timeline: [],
    atCatch: () => caught.value,
    frames: () => frames,
    run: (count) => {
      for (let frame = 0; frame < count; frame += 1) {
        const tick = pending;
        if (tick === null) throw new Error("boot's loop stopped requesting frames");
        clockMs += STEP_MS;
        frames += 1;
        tick(clockMs);
      }
    },
    stop: () => handle.dispose(),
  };
  rig.run(SETTLE_FRAMES);
  return rig;
}

/**
 * A handle view onto a build without the BUSTED trigger: the listener count the slice reads beside its `emit` answers
 * zero, and the signal reaches nobody. `boot.ts` owns that subscription; this is the shape of a build that never grew
 * one, which the slice has to report in words rather than blame on the cutscene. The rest of the bus forwards, so only
 * the catch is deaf.
 */
function deafToBusted(handle: GameHandle): GameHandle {
  const bus = handle.bus;
  // A Proxy rather than a spread: the bus is a class instance, and every member the slice never looks at still has to
  // run against the real bus with its own `this`.
  const deaf = new Proxy(bus, {
    get(target, property: string | symbol): unknown {
      if (property === "listenerCount") {
        return (name?: GameEventName): number => (name === "busted.started" ? 0 : target.listenerCount(name));
      }
      if (property === "emit") {
        return <K extends GameEventName>(name: K, payload: GameEventMap[K]): void => {
          if (name !== "busted.started") target.emit(name, payload);
        };
      }
      const value: unknown = Reflect.get(target, property, target);
      return typeof value === "function" ? (value as (...args: never[]) => unknown).bind(target) : value;
    },
  });
  return { ...handle, bus: deaf };
}

describe("LOOP-001 the debug panel's slice button", () => {
  /** The stage list read by name, so a missing stage fails with the stages the button actually reported. */
  const outcome = (stages: readonly { readonly stage: string; readonly outcome: string }[], stage: string): string => {
    const found = stages.find((entry) => entry.stage === stage);
    if (found === undefined) throw new Error(`no ${stage} stage in: ${stages.map((s) => s.stage).join(", ")}`);
    return found.outcome;
  };

  it("walks the alarm, the cue, the catch and the way back from one click", async () => {
    const rig = await bootStage();
    const handle = rig.handle;
    // The rig's premise, asserted rather than assumed: `boot()` seated the capsule inside the zone that owns the
    // station, which is what makes the pull below a reporting change. Where it seated it is `boot-spawn.ts`'s call —
    // this file only checks the slice reports that decision instead of picking a spot of its own.
    const placement = handle.spawnPlacement;
    if (placement === undefined || placement.zoneId !== ZONE_ID || !placement.applied) {
      throw new Error(`boot did not seat the capsule in ${ZONE_ID}: ${JSON.stringify(placement ?? null)}`);
    }
    expect(prankEffectFlashState(rig.layer)).toEqual({ lit: false, effectId: "" });
    // The monitor is on screen and unbothered: the report names it, and it does not yet carry the alarm's rung.
    expect(handle.debugAuthorityState?.()).toContain(AUTHORITY_ID);
    expect(handle.debugAuthorityState?.()).not.toContain(DEBUG_SLICE_ALARM_RUNG);
    expect(handle.cutscene.current).toBeNull();

    const result = runAlarmAuthorityBustedSlice(handle);

    expect(result.stages.map((stage) => stage.stage)).toEqual([
      "spawn",
      "alarm",
      "cue",
      "authority",
      "busted",
      "cutscene",
      "resume",
    ]);
    // Each stage in the words of the seam that answered it, never this file's: the alarm's verdict is `boot.ts`'s, the
    // cue and the forced state are its report's, and the seat is the boot placement's own pose sentence.
    expect(outcome(result.stages, "spawn")).toContain(placement.zoneId ?? "");
    expect(outcome(result.stages, "spawn")).toContain(describeSpawnPlacement(placement));
    // This pack authors no `fresh_session` spawn point, so `boot-spawn.ts:69` seats the capsule at the standable
    // default the placement sentence describes — and `createCharacter` drops the body at the world origin, so stage
    // zero has a real job here: it moves Roger to that pose and says it did, in the pose's own words.
    expect(outcome(result.stages, "spawn")).toContain("Roger moved from");
    expect(outcome(result.stages, "alarm")).toContain(`fired ${FIRE_ALARM_PRANK_ID}`);
    expect(outcome(result.stages, "cue")).toContain(DEBUG_SLICE_ALARM_RUNG);
    expect(outcome(result.stages, "cue")).toContain(AUTHORITY_ID);
    expect(outcome(result.stages, "authority")).toContain(`forced ${DEBUG_SLICE_AUTHORITY_STATE}`);
    expect(outcome(result.stages, "authority")).toContain(AUTHORITY_ID);
    expect(outcome(result.stages, "busted")).toContain(DEBUG_SLICE_BUSTED_REASON);
    expect(outcome(result.stages, "busted")).toContain(`${String(DEBUG_SLICE_BUSTED_DURATION_MS)} ms`);
    expect(outcome(result.stages, "cutscene")).toContain(PAUSE_CATCH);

    // The capsule is where the boot put it, which is the whole of the spec's "ensures the player is in the boot zone".
    const live = handle.physics.world.getTransform(PLAYER_ENTITY_ID).position;
    expect(live.x).toBeCloseTo(placement.x, 2);
    expect(live.z).toBeCloseTo(placement.z, 2);

    // The gate's own three words — flash, cue, cutscene — read by a listener that owns none of it. The alarm's effect
    // lands first, and the catch and the shot are one publish apart: which of those two reaches *this* timeline first is
    // bus subscription order, not cause — `cutscene-trigger.ts` subscribed during `boot()` and this rig subscribed after
    // it, so the trigger's listener runs `request()` (and `cutscene.started` is emitted) before this file's listener is
    // reached. That the one publish is the cause of the other is what `caught` below proves, by reading the manager from
    // inside the `busted.started` publish itself.
    const order = rig.timeline.map((entry) => entry.split(" ")[0]);
    expect(order[0]).toBe("prank.effect");
    expect(order.slice(1).sort()).toEqual(["busted.started", "cutscene.started"]);
    const onBus = (kind: string): string => {
      const entry = rig.timeline.find((line) => line.startsWith(kind));
      if (entry === undefined) throw new Error(`no ${kind} on the bus: ${rig.timeline.join(" | ")}`);
      return entry;
    };
    // The payload the trigger received is the slice's own: 03:151's 30 s and the reason a real catch publishes. Read
    // off the publish rather than off the stage's sentence, so the claim is about what the bus carried; compared whole
    // rather than by substring, because a substring passes when some other reason merely contains the word.
    expect(JSON.parse(onBus("busted.started").slice("busted.started ".length))).toEqual(
      DEBUG_SLICE_BUSTED_PAYLOAD,
    );
    expect(onBus("cutscene.started")).toContain(PAUSE_CATCH);

    const caught = rig.atCatch();
    expect(caught?.flash).toEqual({ lit: true, effectId: FIRE_ALARM_FLASH_EFFECT_ID });
    expect(rig.layer.style.background).toBe(ALARM_WASH_COLOUR);
    expect(caught?.cutscene).toBe(PAUSE_CATCH);
    expect(caught?.simulationPaused).toBe(true);

    // And the world comes back playable — the row has to be pressable again, which is what separates this from a
    // cutscene test that ends on a paused simulation. The counter is boot's own: the overlay it writes every loop frame.
    expect(handle.cutscene.current).toBeNull();
    expect(handle.cutscene.simulationPaused).toBe(false);
    // The loop still turns — `run` throws if boot stops requesting frames — which is the difference between a control
    // that can be pressed again and one that ends the game.
    const before = rig.frames();
    rig.run(20);
    expect(rig.frames()).toBe(before + 20);
  });

  it("brings the whole slice back as the one line the panel row prints", async () => {
    const rig = await bootStage();
    // `debugSliceSummary` is the function `main.ts` wires to the row, and the row prints it verbatim, so this string is
    // exactly what a developer reads: one line, one clause per stage, and the frames the slice drove — the only number
    // that tells a wait from a stall. The falsifier is a stage that does not occur, so every stage has to be on it.
    const line = debugSliceSummary(rig.handle);
    const clauses = line.split(" → ");
    expect(clauses.slice(0, -1).map((clause) => clause.split(": ")[0])).toEqual([
      "spawn",
      "alarm",
      "cue",
      "authority",
      "busted",
      "cutscene",
      "resume",
    ]);
    expect(clauses.at(-1)).toMatch(/^frames driven: \d+$/);
    expect(line.includes("\n")).toBe(false);
    // No stage smuggled a separator of its own onto the line: the count is the stage count plus the frame clause.
    expect(clauses).toHaveLength(8);
  });

  it("presses a second time into the alarm's own cooldown, and stops there", async () => {
    const rig = await bootStage();
    const handle = rig.handle;
    expect(runAlarmAuthorityBustedSlice(handle).ok).toBe(true);
    // Everything the clean run put on the bus, so the second press is judged on its own traffic alone.
    const afterFirst = rig.timeline.length;

    // The same button, seconds later, in the same game: `fire_alarm.json`'s cooldown is 30 s of game clock and the alarm
    // has already run ~10 s of it, so the second press is a refusal — `boot.ts`'s wording, not this file's. A row that
    // reported a clean slice on a press that never fired would be the worst kind of debug control.
    const second = runAlarmAuthorityBustedSlice(handle);
    expect(second.ok).toBe(false);
    expect(second.stoppedAt).toBe("alarm");
    expect(second.stages.map((stage) => stage.stage)).toEqual(["spawn", "alarm"]);
    expect(second.stages[1]?.outcome).toContain("refused: cooldown");
    expect(second.stages[1]?.outcome).toContain(FIRE_ALARM_PRANK_ID);
    expect(second.summary.split(" → ")).toHaveLength(3);
    // Nothing downstream ran at all: no catch was published, no timeline was requested, the world never stopped.
    expect(rig.timeline.slice(afterFirst)).toEqual([]);
    expect(handle.cutscene.current).toBeNull();
    expect(handle.cutscene.simulationPaused).toBe(false);
  });

  it("names a catch nobody is listening for instead of a cutscene that failed", async () => {
    const rig = await bootStage();
    const handle = rig.handle;
    const result = runAlarmAuthorityBustedSlice(deafToBusted(handle));
    expect(result.stages.map((stage) => stage.stage)).toEqual([
      "spawn",
      "alarm",
      "cue",
      "authority",
      "busted",
    ]);
    expect(result.stoppedAt).toBe("busted");
    expect(result.stages[4]?.outcome).toContain("reached no listener");
    // The alarm and the cue still happened — the line is the only place this build's gap shows, and it shows as itself.
    expect(outcome(result.stages, "cue")).toContain(DEBUG_SLICE_ALARM_RUNG);
    expect(outcome(result.stages, "authority")).toContain(`forced ${DEBUG_SLICE_AUTHORITY_STATE}`);
    expect(handle.cutscene.current).toBeNull();
    expect(handle.cutscene.simulationPaused).toBe(false);
  });

  it("answers a build without the seams in the seams' own words", async () => {
    const rig = await bootStage();
    const handle = rig.handle;

    // A handle from before the authority rows existed. `debug-panel.ts:437-441` is the precedent: a debug surface has
    // to answer an older build, not throw at it. Nothing downstream of the missing seam may run, so the bus is silent.
    const noFire = runAlarmAuthorityBustedSlice({ ...handle, debugFirePrank: undefined });
    expect(noFire.stoppedAt).toBe("alarm");
    expect(noFire.stages.map((stage) => stage.stage)).toEqual(["spawn", "alarm"]);
    expect(noFire.stages[1]?.outcome).toBe("refused: debugFirePrank_missing");
    expect(rig.timeline).toEqual([]);
    expect(handle.cutscene.current).toBeNull();

    // The alarm pulled, the cue arrived on the publish — so nothing had to be driven — and then the row that is not
    // there. The report still carries the alarm's own claim: a missing control does not invent a state either.
    const noForce = runAlarmAuthorityBustedSlice({ ...handle, debugForceAuthorityState: undefined });
    expect(noForce.stoppedAt).toBe("authority");
    expect(noForce.stages.map((stage) => stage.stage)).toEqual(["spawn", "alarm", "cue", "authority"]);
    expect(noForce.stages[3]?.outcome).toBe("refused: debugForceAuthorityState_missing");
    expect(noForce.framesDriven).toBe(0);
    expect(handle.debugAuthorityState?.()).toContain(DEBUG_SLICE_ALARM_RUNG);
    expect(handle.cutscene.current).toBeNull();
  });

  it("says which wall it hit when the cue the alarm was to buy never arrives", async () => {
    const rig = await bootStage();
    // A fire verdict with no effect behind it: the wording is `boot.ts`'s `fired …`, so the slice walks on and waits
    // for a cue that is never coming. This is the one case here that spends the whole frame budget, and that is the
    // point — a debug control that runs out of patience has to say so rather than return a short line quietly.
    const liar = {
      ...rig.handle,
      debugFirePrank: (prankId?: string) => `fired ${prankId ?? FIRE_ALARM_PRANK_ID} (+150 pts) — nothing published`,
    };
    const result = runAlarmAuthorityBustedSlice(liar);
    expect(result.stages.map((stage) => stage.stage)).toEqual(["spawn", "alarm", "cue stalled"]);
    expect(result.stoppedAt).toBe("alarm");
    expect(result.stages[2]?.outcome).toContain(`frame_budget after ${String(DEBUG_SLICE_MAX_FRAMES)} frames`);
    expect(result.framesDriven).toBe(DEBUG_SLICE_MAX_FRAMES);
    expect(rig.handle.cutscene.current).toBeNull();
  });

  it("says no_loop for a handle that never started a loop", async () => {
    const rig = await bootStage();
    // The alarm fires and the world simply never turns. Every seam answered; there is no frame in which a cue could
    // have landed. That is a stall with a name of its own, not a refusal and not a timeout.
    const result = runAlarmAuthorityBustedSlice({ ...rig.handle, loop: null });
    expect(result.stages.map((stage) => stage.stage)).toEqual(["spawn", "alarm", "cue stalled"]);
    expect(result.stoppedAt).toBe("alarm");
    expect(result.stages[2]?.outcome).toContain("no_loop after 0 frames");
    expect(result.framesDriven).toBe(0);
    expect(rig.handle.cutscene.current).toBeNull();
  });

  it("lets a catch that will not end out through the manager's own skip", async () => {
    const rig = await bootStage();
    const handle = rig.handle;
    // A build whose `pause_catch` never retires — the manager's timeline runs long, or a step never lands. The handle
    // view keeps the real manager and adds a `current` that stays armed until somebody skips, because the route the
    // slice takes when it cannot wait any longer must be the manager's own way out (`cutscene.skip`, D-315), which is
    // also what the HUD's skip button calls. Nothing here pauses or resumes anything by hand.
    let armed = false;
    let skipCalls = 0;
    handle.bus.on("busted.started", () => {
      armed = true;
    });
    const stuck: GameHandle = {
      ...handle,
      cutscene: {
        ...handle.cutscene,
        get current(): GameHandle["cutscene"]["current"] {
          return armed ? PAUSE_CATCH : handle.cutscene.current;
        },
        get simulationPaused(): boolean {
          return armed ? true : handle.cutscene.simulationPaused;
        },
        skip(): void {
          skipCalls += 1;
          armed = false;
          handle.cutscene.skip();
        },
      },
    };

    const result = runAlarmAuthorityBustedSlice(stuck);
    expect(result.stages.map((stage) => stage.stage)).toEqual([
      "spawn",
      "alarm",
      "cue",
      "authority",
      "busted",
      "cutscene",
      "resume",
    ]);
    expect(result.stoppedAt).toBeNull();
    // It waited the whole allowance first, then skipped once, and says on the line that it is the one that skipped.
    expect(result.framesDriven).toBe(DEBUG_SLICE_MAX_FRAMES);
    expect(result.stages[6]?.outcome).toContain("released by skip()");
    expect(result.stages[6]?.outcome).toContain("frame_budget");
    expect(skipCalls).toBe(1);
    // Left playable, which is the difference between a control that can be pressed twice and one that cannot.
    expect(handle.cutscene.current).toBeNull();
    expect(handle.cutscene.simulationPaused).toBe(false);
  });
});

