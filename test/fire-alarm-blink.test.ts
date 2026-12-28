/**
 * PRNK-003: the fire alarm as the player meets it — a lamp that blinks for ten seconds, a bell that sustains, and
 * heat that only lands when a monitor was looking.
 *
 * The packet's three behaviours are one event apart and live in three packages, which is why this is a boot test
 * rather than three unit tests (`docs/packets/PRNK-003.md`; D-764 and D-765 in `docs/ws5/00_decisions.md`):
 *
 *  - one `prank.effect` for `prank.fire_alarm` lights the prop's lamp (`@rbr2/render-three`'s seam, reached through
 *    boot's structural probe) and takes the bell as a *looping* cue rather than a one-shot;
 *  - the lamp goes dark and the bell's voice is stopped after the authored 10.0 s, counted in driven frames — the
 *    timer runs on game time, not on wall time;
 *  - the charge lands in `HeatSystem` — `heat.changed`, the accumulator, the `alarm:` overlay segment — **only** in
 *    the rig where the monitor's sight cone covered the prop. In the twin rig, where the same monitor walked the
 *    same leg facing the other way, the alarm still rings and the heat does not move.
 *
 * Why the pair is the whole test: the D-765 rule is "seen, or it is free", and a single witnessed rig would pass
 * with the gate removed. Only the turned-away twin can tell a gate from a pass-through — which is why both rigs
 * boot the same pack and differ in one thing, the order of two waypoints.
 *
 * Why these live in the integration project: they name `@rbr2/content`'s shipped prank and cue records and
 * `@rbr2/testing`'s doubles, and `eslint.config.js` keeps both out of the unit project. Physics is the real Rapier
 * binding (`createPhysics` is deliberately not passed) for `test/prank-executor-boot.test.ts`'s reason: the reach
 * gate that lets the press start the prank at all is only evidence while the capsule being measured is the one the
 * game steps.
 *
 * The props and the zone are test records because **D-765**'s gate is geometry: the distance and the cone that
 * decide the assertion sit between the shipped prank's prop and a monitor I can place. Everything else is the
 * shipped pack's — `prank.fire_alarm`'s heat cost, `cue.fire_bell_loop`'s `loop: true` flag, the 10.0 s ring — and
 * every number is read from the module or the tuning that owns it rather than restated here, so a retune moves the
 * fixture with it. That includes the alarm's ground point: this rig places the prop at `z = 1.1` and boot's gate
 * judges *that*, which is `fireAlarmPositionFromProps`' whole job — the cone is drawn from where the box on the
 * screen stands, not from the shipped hallway's `(-1.9, 39.7)`.
 */
import { afterEach, describe, expect, it } from "vitest";
import { SHIPPED_CUES, SHIPPED_PRANKS } from "@rbr2/content";
import { sightRadiusFor } from "@rbr2/game-core";
import { MockAudio, MockRenderer } from "@rbr2/testing";
import type { AudioCueId, GameEventMap, PlayOptions, RigidBodyDesc } from "@rbr2/shared";
import { boot, type BootOptions, type GameHandle } from "../apps/web/src/boot";
import {
  FIRE_ALARM_BELL_CUE_ID,
  FIRE_ALARM_HEAT_COST,
  FIRE_ALARM_HEAT_REASON,
  FIRE_ALARM_LAMP_SECONDS,
  FIRE_ALARM_PRANK_ID,
  FIRE_ALARM_PROP_ID,
  monitorConeFor,
  wrapRadians,
  type MonitorSight,
} from "../apps/web/src/fire-alarm-wiring";
import type { CapabilityProbe } from "../apps/web/src/capability";

/** No WebGPU, a WebGL2 context that always exists, 8 cores → tier "medium" (boot-content's probe). */
const WEBGL2_PROBE: CapabilityProbe = {
  gpu: undefined,
  createWebGL2Context: () => ({}),
  devicePixelRatio: 1,
  hardwareConcurrency: 8,
};

/** The default fixed step (DEFAULT_FIXED_STEP_HZ = 60) in milliseconds; one tick per driven frame. */
const STEP_MS = 1000 / 60;

/** The zone both rigs boot. `prank.fire_alarm`'s `allowedZones` is `["zone.hallway*"]` (04:150 as D-813). */
const ZONE_ID = "zone.hallway.test_stage";

/** The authority both rigs patrol — a `char.*` record, because D-731 allows no other kind of body. */
const AUTHORITY_ID = "char.patrol_authority";

/** The floor from `test/player-movement.test.ts` — nothing here drifts off it. */
const FLOOR: RigidBodyDesc = {
  kind: "fixed",
  transform: { position: { x: 0, y: -1.5, z: 0 }, rotation: { x: 0, y: 0, z: 0, w: 1 } },
  collider: { kind: "cuboid", halfExtents: { x: 60, y: 1, z: 60 } },
  semanticTag: "ground",
};
const FLOOR_ID = "arena.test_floor";

/** The alarm's placement: 1.1 m in front of the yaw-0 spawn, inside the interact reach gate. */
const ALARM_Z = 1.1;

/** The `interact` action's binding (`packages/input/src/bindings.ts`: `interact: ["KeyE"]`). */
const INTERACT_KEY = "KeyE";

/** The prop's verb, forwarded into the start request and compared with `triggerVerb` by the executor. */
const ALARM_VERB = "pull";

/**
 * The leg both rigs walk, in the yaw convention the route itself stamps: `yawTowards` is `atan2(dx, dz)`
 * (`packages/game-core/src/authorities/route.ts:124`), so a body's facing is `(sin yaw, cos yaw)` and yaw 0 looks
 * down **+Z**. Two metres of walking that ends three metres short of a prop standing at 1.1.
 *
 * Both ends sit well inside the sight radius (below) and on the corridor's own line, so distance never decides the
 * pair below — which way the authority is facing when it stops does.
 */
const MONITOR_NEAR_Z = -2;
const MONITOR_FAR_Z = -4;
/** The authored walk speed — the number `test/patrol-boot-render.test.ts` stages its route on. */
const WALK_SPEED_MPS = 1.2;
/** Long enough that the whole ring happens inside one end-of-loop wait, so the monitor never turns mid-alarm. */
const WAIT_SECONDS = 60;

/** game-core's own sight radius at heat 0 — retune the authority tuning and this fixture moves with it. */
const SIGHT_RADIUS = sightRadiusFor(0);

/** Ticks to walk the leg, plus a few to be settled into the wait before the press. */
const PARK_TICKS =
  Math.round((((MONITOR_NEAR_Z - MONITOR_FAR_Z) / WALK_SPEED_MPS) * 1000) / STEP_MS) + 5;

/** The ring's length in driven frames — the count the lamp-off assertion is measured against. */
const RING_FRAMES = Math.round((FIRE_ALARM_LAMP_SECONDS * 1000) / STEP_MS);

/** How many frames past the ring to keep watching for the lamp going dark before giving up. */
const RING_GRACE_FRAMES = 40;

/**
 * Waypoints in walking order, and this pair is the whole packet. A route stamps its walking direction as its facing,
 * so which end the monitor stops at is which way it looks: `WITNESS_LEG` walks it up the corridor toward the alarm
 * (yaw 0, the prop dead ahead at 3.1 m), `TURNED_LEG` walks the same two metres away from it (yaw π, the prop behind
 * it at 5.1 m). Both stand well inside the sight radius, facing opposite ways — only a cone test tells them apart,
 * and the two rigs otherwise boot the identical pack.
 */
const WITNESS_LEG = [
  { x: 0, y: 0, z: MONITOR_FAR_Z },
  { x: 0, y: 0, z: MONITOR_NEAR_Z },
];
const TURNED_LEG = [
  { x: 0, y: 0, z: MONITOR_NEAR_Z },
  { x: 0, y: 0, z: MONITOR_FAR_Z },
];
/** The renderer double with the lamp seam PRNK-003 probes — `ThreeRenderer.setFireAlarmLamp`'s shape. */
class LampRenderer extends MockRenderer {
  /** One entry per `setFireAlarmLamp` call, in call order — `[true, false]` is one alarm. */
  readonly lampCalls: boolean[] = [];

  setFireAlarmLamp(active: boolean): void {
    this.lampCalls.push(active);
  }
}

/** One bell the audio port was asked to sustain, and how many times its voice was stopped. */
interface RecordedLoop {
  readonly cueId: AudioCueId;
  readonly options?: PlayOptions;
  stops: number;
}

/**
 * `MockAudio` plus `@rbr2/audio`'s looping seam.
 *
 * `LoopingCuePlayer` is not on the shared `IAudio` (D-813: no shared-interface change without a CR), so
 * `@rbr2/audio`'s own `isLoopingCuePlayer` guard duck-types it (`audio-adapter.ts:228`). This double satisfies the
 * same duck, which is the point: what is under test is what boot *asks* of an adapter that can sustain a cue, not a
 * class identity.
 */
class LoopingAudio extends MockAudio {
  readonly loops: RecordedLoop[] = [];

  playLoopingCue(cueId: AudioCueId, options?: PlayOptions): { stop(): void } {
    const loop: RecordedLoop = { cueId, options, stops: 0 };
    this.loops.push(loop);
    return {
      stop: (): void => {
        loop.stops += 1;
      },
    };
  }
}

/**
 * The alarm's prop record: the four fields the prompt path reads and the shipped id the executor's `requiredProps`
 * names, and deliberately no `semanticTag` — a blockable tag installs a collider between the capsule and the prop.
 */
function alarmProp(): Record<string, unknown> {
  return {
    id: FIRE_ALARM_PROP_ID,
    debugLabel: "TEST ALARM",
    displayName: "Fire Alarm Pull Station",
    position: { x: 0, y: 0, z: ALARM_Z },
    bounds: { min: { x: -0.2, y: 0, z: ALARM_Z - 0.1 }, max: { x: 0.2, y: 1.4, z: ALARM_Z + 0.1 } },
    interactable: true,
    requiredVerb: ALARM_VERB,
    hooks: { on_interact: FIRE_ALARM_PRANK_ID },
  };
}

/** One zone record carrying the patrol block — the `test/patrol-boot-render.test.ts` shape. */
function stageZone(waypoints: readonly { x: number; y: number; z: number }[]): Record<string, unknown> {
  return {
    id: ZONE_ID,
    displayName: "Test hallway",
    patrol: {
      authorityCharacterId: AUTHORITY_ID,
      waypoints,
      speedMps: WALK_SPEED_MPS,
      waitSeconds: WAIT_SECONDS,
    },
  };
}

/** A key event carrying the fields the input adapter duck-types — node has no `KeyboardEvent`. */
function keyEvent(target: EventTarget, type: "keydown" | "keyup", code: string): void {
  target.dispatchEvent(
    Object.assign(new Event(type, { cancelable: true }), {
      code,
      repeat: false,
      ctrlKey: false,
      shiftKey: false,
      altKey: false,
      metaKey: false,
    }),
  );
}

interface RigOptions {
  /** Which way the monitor ends up facing: the leg's order. Default {@link WITNESS_LEG}. */
  readonly waypoints?: readonly { x: number; y: number; z: number }[];
  /** Boot the plain `MockRenderer`, which exposes no lamp seam — the case D-764's probe exists for. Default off. */
  readonly plainRenderer?: boolean;
}

interface Rig {
  readonly handle: GameHandle;
  readonly renderer: LampRenderer;
  readonly audio: LoopingAudio;
  /** The element `boot()` was handed as `debugRoot` and writes `textContent` on. */
  readonly overlay: { textContent: string };
  /** Driven frames so far — the clock every timing claim below counts on. */
  frames(): number;
  run(frames: number): void;
  /**
   * Press `E` and advance exactly one tick — `test/prank-executor-boot.test.ts`'s reason: the input port reports its
   * rising edge on the single tick on which it samples the change.
   */
  tapInteract(): void;
  /** Every payload of one event name that passed over `boot()`'s own bus since the rig was built. */
  events<K extends keyof GameEventMap>(name: K): GameEventMap[K][];
  /** One debug-overlay segment, whatever else is on the line (`withOverlaySegment`'s two-space format). */
  segment(prefix: string): string;
}

const booted: GameHandle[] = [];

afterEach(() => {
  for (const handle of booted.splice(0)) handle.dispose();
});

/**
 * Boot the hallway — the shipped prank and cue records, one alarm prop, one patrolling monitor — on a scripted frame
 * loop: `run(n)` is exactly `n` fixed ticks, which is what lets a ten-second ring be counted rather than estimated.
 */
async function bootHallway(options: RigOptions = {}): Promise<Rig> {
  const { waypoints = WITNESS_LEG, plainRenderer = false } = options;
  const overlay = { textContent: "" };
  const renderer = new LampRenderer("webgl2", "medium");
  const audio = new LoopingAudio();
  const keys = new EventTarget();

  const handle = await boot({
    canvas: {} as unknown as HTMLCanvasElement,
    overlayRoot: {} as unknown as HTMLElement,
    debugRoot: overlay as unknown as HTMLElement,
    capabilityProbe: WEBGL2_PROBE,
    // `plainRenderer` hands boot a `MockRenderer`, which exposes no `setFireAlarmLamp` — `IRenderer` is
    // Architecture-owned and carries no lamp method (D-813), so the seam is probed, and a renderer without it has to
    // still come up ringing.
    createRenderer: () => (plainRenderer ? new MockRenderer("webgl2", "medium") : renderer),
    inputTarget: keys,
    audio,
    contentZones: [stageZone(waypoints)],
    contentProps: [alarmProp()],
    contentCharacters: [
      {
        id: AUTHORITY_ID,
        displayName: "Hall Monitor",
        placement: {
          zoneId: ZONE_ID,
          // The route, not the placement, decides where the walk starts — but seeding it at the leg's first waypoint
          // keeps the two rigs describing the same body from the first frame.
          position: waypoints[0] ?? { x: 0, y: 0, z: MONITOR_NEAR_Z },
          yawRadians: 0,
        },
      },
    ],
    contentPranks: SHIPPED_PRANKS,
    // The dispatcher only offers a cue as a loop when the record says it is one, and that flag is the pack's.
    contentCues: SHIPPED_CUES,
    contentBarks: [],
  } satisfies BootOptions);
  booted.push(handle);
  handle.physics.world.createBody(FLOOR_ID, FLOOR);

  const seen = new Map<string, unknown[]>();
  const watched = ["prank.effect", "heat.changed", "score.awarded"] as const;
  for (const name of watched) {
    seen.set(name, []);
    (handle.bus.on as (event: string, cb: (payload: unknown) => void) => () => void)(name, (payload) => {
      seen.get(name)?.push(payload);
    });
  }

  let clockMs = 0;
  let frames = 0;
  let pending: ((t: number) => void) | null = null;
  handle.start({
    fixedStepMs: STEP_MS,
    now: () => clockMs,
    requestFrame: (cb) => {
      pending = cb;
      return 1;
    },
    cancelFrame: () => {
      pending = null;
    },
  });

  const run = (count: number): void => {
    for (let i = 0; i < count; i += 1) {
      const frame = pending;
      if (!frame) throw new Error("the driver loop stopped requesting frames");
      clockMs += STEP_MS;
      frames += 1;
      frame(clockMs);
    }
  };

  return {
    handle,
    renderer,
    audio,
    overlay,
    frames: () => frames,
    run,
    tapInteract: () => {
      keyEvent(keys, "keydown", INTERACT_KEY);
      run(1);
    },
    events: <K extends keyof GameEventMap>(name: K): GameEventMap[K][] =>
      (seen.get(name as string) ?? []) as GameEventMap[K][],
    segment: (prefix: string) =>
      (overlay.textContent.split("  ").find((part) => part.startsWith(prefix)) ?? "").trim(),
  };
}

/** Half the monitor's field of view, off the same tuning the gate reads — so a retune moves these checks too. */
const HALF_FOV_RADIANS = monitorConeFor(0).halfAngleRadians;

/**
 * How the alarm sits for whoever the patrol snapshot describes: ground range, and how far off that body's own facing
 * the prop lies, in the route's `atan2(dx, dz)` convention. The two rigs below differ in the second number only,
 * which is what D-765's rule turns on — so neither number is hard-coded here.
 */
function alarmBearing(sight: NonNullable<MonitorSight>): {
  readonly range: number;
  readonly offAxis: number;
} {
  return {
    range: Math.hypot(sight.position.x - 0, sight.position.z - ALARM_Z),
    offAxis: Math.abs(
      wrapRadians(Math.atan2(0 - sight.position.x, ALARM_Z - sight.position.z) - sight.yawRadians),
    ),
  };
}

/**
 * Ticks after the press long enough for the executor's five-stage flow to reach its `prank.effect` beat — the same
 * headroom `test/prank-executor-boot.test.ts` runs. Everything asserted below lands on that beat, so this is slack,
 * not a claim about when.
 */
const EFFECT_TICKS = 12;

describe("PRNK-003 · heat only when the monitor was looking", () => {
  it("charges the full cost when the sight cone covered the prop", async () => {
    const rig = await bootHallway({ waypoints: WITNESS_LEG });
    rig.run(PARK_TICKS);

    // The geometry the verdict rests on, read off the system that produced it rather than assumed: a live monitor,
    // parked at the end of its leg, with the alarm inside its radius and inside its cone.
    const patrol = rig.handle.patrol.snapshot();
    expect(patrol.live).toBe(true);
    expect(patrol.activity).toBe("idle");
    const sight = alarmBearing(patrol);
    expect(sight.range).toBeLessThan(SIGHT_RADIUS);
    expect(sight.offAxis).toBeLessThan(HALF_FOV_RADIANS);

    const heatBefore = rig.handle.heat.level;
    rig.tapInteract();
    rig.run(EFFECT_TICKS);

    // The pull went off on the scripted path in both rigs; everything below is about what it cost.
    expect(rig.events("prank.effect")).toMatchObject([{ prankId: FIRE_ALARM_PRANK_ID }]);
    expect(rig.handle.heat.value).toBeGreaterThanOrEqual(FIRE_ALARM_HEAT_COST - 0.05);
    expect(rig.handle.heat.level).toBeGreaterThan(heatBefore);
    // Exactly one charge, under the prank's own reason, and through the gate rather than around it.
    expect(rig.events("heat.changed")).toHaveLength(1);
    expect(rig.events("heat.changed")[0]).toMatchObject({ from: heatBefore, reason: FIRE_ALARM_HEAT_REASON });
    // Canon's own wording for the verdict (Q1: `heat: +2 (seen)`), printed while the alarm is still ringing.
    expect(rig.segment("alarm:")).toContain(`+${String(FIRE_ALARM_HEAT_COST)} seen`);
    expect(rig.segment("alarm:")).toContain("ringing");
  });

  it("rings just as loudly, and charges nothing, when the same monitor had its back turned", async () => {
    const rig = await bootHallway({ waypoints: TURNED_LEG });
    rig.run(PARK_TICKS);

    const patrol = rig.handle.patrol.snapshot();
    expect(patrol.live).toBe(true);
    expect(patrol.activity).toBe("idle");
    const sight = alarmBearing(patrol);
    // Inside the radius, outside the cone: the facing is what refuses this pull, not the distance. A radius-only
    // shortcut would pass in the rig above and fail here, which is the whole reason the pair ships together.
    expect(sight.range).toBeLessThan(SIGHT_RADIUS);
    expect(sight.offAxis).toBeGreaterThan(HALF_FOV_RADIANS);

    const heatBefore = rig.handle.heat.level;
    rig.tapInteract();
    rig.run(EFFECT_TICKS);

    // The alarm still goes off: D-765 makes a hallway blind, it does not make the prop inert.
    expect(rig.events("prank.effect")).toHaveLength(1);
    expect(rig.renderer.lampCalls[0]).toBe(true);
    expect(rig.audio.loops.map((loop) => String(loop.cueId))).toEqual([FIRE_ALARM_BELL_CUE_ID]);
    // And the accumulator never moved — `addHeat(0, reason)` is all that reached the heat system, and `heat.changed`
    // is the proof rather than a quieter reading of the same number: the tier never changed, so nothing was emitted.
    expect(rig.handle.heat.value).toBe(0);
    expect(rig.handle.heat.level).toBe(heatBefore);
    expect(rig.events("heat.changed")).toEqual([]);
    expect(rig.segment("alarm:")).toContain("+0 unseen");
  });
});



describe("PRNK-003 · the ten-second ring", () => {
  it("holds lamp and bell for the authored duration and puts both out on that second", async () => {
    // Turned away on purpose: nothing about the ring should depend on the charge, and this rig's heat stays at zero.
    const rig = await bootHallway({ waypoints: TURNED_LEG });
    rig.run(PARK_TICKS);
    rig.tapInteract();

    let litFrame = -1;
    let darkFrame = -1;
    let heldAtHalfway = false;
    let seenCalls = 0;
    for (let i = 0; i < RING_FRAMES + RING_GRACE_FRAMES; i += 1) {
      rig.run(1);
      const calls = rig.renderer.lampCalls;
      if (calls.length > seenCalls) {
        // Two things open this alarm, on two listeners of one publish — the bell's looping offer and the effect beat —
        // and each switches the lamp on. The ring's own clock resets with the second, so the frame that counts is the
        // last one that lit it. The frame number only advances the window when a call actually arrives: re-reading the
        // last entry on every frame would slide the window forward and measure one frame.
        seenCalls = calls.length;
        if (calls[calls.length - 1] === true) {
          litFrame = rig.frames();
        } else if (litFrame > 0) {
          darkFrame = rig.frames();
          break;
        }
      }
      if (litFrame > 0 && rig.frames() - litFrame === Math.round(RING_FRAMES / 2)) {
        // Halfway through a ten-second alarm, neither half of it may have let go yet.
        heldAtHalfway = rig.renderer.lampCalls.at(-1) === true && (rig.audio.loops[0]?.stops ?? 0) === 0;
      }
    }

    // The lamp is switched, not painted: twice on (the offer and the effect beat — one alarm opening), once off. A
    // wiring that re-asserted it every frame would be three figures long by now, and a ring that restarted itself
    // would have a `false` in the middle of it.
    expect(rig.renderer.lampCalls).toEqual([true, true, false]);
    expect(litFrame).toBeGreaterThan(0);
    expect(darkFrame).toBeGreaterThan(litFrame);
    expect(heldAtHalfway).toBe(true);
    const heldFrames = darkFrame - litFrame;
    // ±1 frame, and only one: the beat that lights the lamp and the timer's first tick land inside the same driven
    // frame, so the ring's last frame is either this one or the next. The span itself is `FIRE_ALARM_LAMP_SECONDS`,
    // converted to frames above — this file never restates ten seconds.
    expect(Math.abs(heldFrames - RING_FRAMES)).toBeLessThanOrEqual(1);

    // The bell is the same span: one looping offer for the shipped cue, one voice, stopped once, on the frame the
    // lamp went dark — and never played as a one-shot, which is what a silent fallback to `playCue` would look like.
    expect(rig.audio.loops).toHaveLength(1);
    expect(String(rig.audio.loops[0]?.cueId)).toBe(FIRE_ALARM_BELL_CUE_ID);
    expect(rig.audio.loops[0]?.stops).toBe(1);
    expect(rig.audio.cues.map((cue) => String(cue.cueId))).not.toContain(FIRE_ALARM_BELL_CUE_ID);
    // The debug line stops saying `ringing` on the same boundary the renderer and the audio obeyed...
    expect(rig.segment("alarm:")).not.toContain("ringing");
    // ...and none of the above needed a witness.
    expect(rig.handle.heat.value).toBe(0);
  });

  it("rings through a renderer that exposes no lamp seam, and says which half is missing", async () => {
    // `IRenderer` is Architecture-owned and carries no lamp method (D-813), so boot probes for the seam rather than
    // widening the port. The claim is that a renderer without one is a dark prop and nothing else: same bell, same
    // gate, same charge, plus one honest line on the boot log — reported once, where a player can be told.
    const rig = await bootHallway({ plainRenderer: true });
    rig.run(PARK_TICKS);
    const heatBefore = rig.handle.heat.level;
    rig.tapInteract();
    rig.run(EFFECT_TICKS);

    expect(rig.audio.loops.map((loop) => String(loop.cueId))).toEqual([FIRE_ALARM_BELL_CUE_ID]);
    expect(rig.audio.loops[0]?.stops).toBe(0); // mid-ring at this point: the bell is still going
    expect(rig.renderer.lampCalls).toEqual([]); // the renderer boot was never handed, was never touched
    expect(rig.handle.report.messages.filter((line) => line.includes("setFireAlarmLamp"))).toHaveLength(1);
    expect(rig.handle.heat.level).toBeGreaterThan(heatBefore); // the witness gate is not the renderer's business
  });
});

