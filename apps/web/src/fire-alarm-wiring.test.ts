/**
 * PRNK-003 — the fire alarm's three behaviours, tested where the decisions actually live.
 *
 * Why a unit file and not only a boot case: the packet's exit gate is three sentences about the world — the lamp
 * blinks, the bell sustains, heat rises only if a monitor saw it — and a boot rig can observe at best that something
 * was called. The two decisions with real consequences are both invisible there:
 *
 * - **The witness test** (D-765) decides whether heat rises, so getting it wrong quietly changes the game's
 *   difficulty. It has to be tested as geometry: a monitor that faces the alarm counts, one with its back turned
 *   does not, and the radius is the heat-scaled one rather than a constant someone typed in.
 * - **The bell's ownership** (D-764). One cue, one voice: `takeBell` returning `true` is what stops the prank-audio
 *   dispatcher from also playing the cue one-shot, so a double-start is audible at `t = 0` and an over-eager `true`
 *   is a silent bell. Both are asserted here against a handle the test can count stops on.
 *
 * Fakes are as wide as the ports and no wider: the renderer seam is the one method `FireAlarmLampPort` has, and the
 * audio seam is `FireAlarmAudioPort`'s two — the same reasoning BARK-001 records for its `Pick<IAudio, …>` double
 * (`./prank-audio-wiring.test.ts:12-15`). A fuller fake would let this module reach for a mix control that belongs to
 * `@rbr2/audio`. Distances are written relative to `monitorConeFor(...)`'s own answer rather than in metres, so a
 * retune by AUTH-003 moves the fixture with the tuning instead of failing for it; the shipped `FIRE_ALARM_POSITION`
 * appears only where the point itself is the thing under test.
 */
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { GameEventBus } from "@rbr2/game-core";
import type { AudioCueId, PrankId, Vector3 } from "@rbr2/shared";
import {
  FIRE_ALARM_BELL_CUE_ID,
  FIRE_ALARM_HEAT_COST,
  FIRE_ALARM_HEAT_REASON,
  FIRE_ALARM_LAMP_SECONDS,
  FIRE_ALARM_POSITION,
  FIRE_ALARM_PRANK_ID,
  FIRE_ALARM_PROP_ID,
  FireAlarmWiring,
  createWitnessedHeatPort,
  monitorConeFor,
  monitorSeesFireAlarm,
  subscribeFireAlarm,
  wrapRadians,
  type FireAlarmAudioPort,
  type FireAlarmLampPort,
  type FireAlarmSubscription,
  type GroundPoint,
  type HeatSink,
  type MonitorSight,
  type OfferedLoopingCue,
  type WitnessedHeatPort,
} from "./fire-alarm-wiring";
import { FIRE_ALARM_FLASH_EFFECT_ID, FIRE_ALARM_FLASH_MS, type PrankEffectFlashPort } from "./prank-effect-flash";

const ALARM: GroundPoint = { x: 0, z: 0 };
const NO_POSITION: Vector3 = { x: 0, y: 1.4, z: 0 };

/** The reporter every case wants: a gap this module notices must be a line, never a throw. */
const reporter = (): { messages: string[]; report: (message: string) => void } => {
  const messages: string[] = [];
  return { messages, report: (message: string) => void messages.push(message) };
};

/** A monitor standing `distance` m short of the alarm on -z; yaw 0 looks down +z, so it faces the prop. */
const monitorAt = (distance: number, facing = 0): MonitorSight => ({
  position: { x: 0, y: 0, z: -distance },
  yawRadians: facing,
});

/** The renderer half: every toggle, in order. "The lamp went dark" has to be an assertion, not a screenshot. */
const lampDouble = (): { port: FireAlarmLampPort; toggles: boolean[] } => {
  const toggles: boolean[] = [];
  return { port: { setBlinking: (active: boolean) => void toggles.push(active) }, toggles };
};

/**
 * PRNK-005's other renderer half: every wash asked for, by name, and every time one was put down. The port is the
 * whole seam (`prank-effect-flash.ts:165-170`), so this fake cannot reach for a duration or a mix control the wiring
 * does not own — which is also what makes it a fair stand-in for the real layer in the boot case
 * (`test/fire-alarm-visible-effect.test.ts`).
 */
interface FlashRig {
  port: PrankEffectFlashPort;
  /** `show(effectId)` calls, in order. The id is the assertion: PRNK-005's gate is a *named* effect. */
  readonly shown: string[];
  /** How many times the wash was told to come down. */
  hides(): number;
}

const flashDouble = (): FlashRig => {
  const shown: string[] = [];
  let hidden = 0;
  const port: PrankEffectFlashPort = {
    show: (effectId: string) => void shown.push(effectId),
    hide: () => {
      hidden += 1;
    },
  };
  return { port, shown, hides: () => hidden };
};


interface AudioRig {
  port: FireAlarmAudioPort;
  /** One-shot `playCue` calls, with the options they carried. */
  readonly cues: { cueId: AudioCueId; bus?: string; gain?: number }[];
  /** `playLoopingCue` calls — the sustains this module started. */
  readonly loops: { cueId: AudioCueId; bus?: string; gain?: number }[];
  /** How many times a held voice has been told to stop. */
  stops(): number;
  /** Makes the next `stop()` throw, the way a voice whose graph is gone would. */
  breakStops(): void;
  /** Makes the next `playCue` throw. */
  breakPlay(): void;
}

/**
 * `@rbr2/audio`'s `AudioVoiceHandle`, spelled as a shape rather than an import: `eslint.config.js` restricts the
 * app-test block to `@rbr2/shared`, `@rbr2/testing`, `@rbr2/game-core` and `@rbr2/ui`, so the double mirrors the
 * adapter's seam the way `boot.test.ts`'s engine fake does. Structural typing makes that a faithful stand-in for the
 * real member `FireAlarmAudioPort.playLoopingCue` is declared to return.
 */
type AudioVoiceHandle = { stop(): void };

/** `looping: false` is the other shell's adapter — an `IAudio` with no `playLoopingCue` to find. */
const audioRig = (options: { looping?: boolean } = {}): AudioRig => {
  const cues: AudioRig["cues"] = [];
  const loops: AudioRig["loops"] = [];
  const played = (into: { cueId: AudioCueId; bus?: string; gain?: number }[], cueId: AudioCueId, play?: { bus?: string; gain?: number }): void => {
    into.push({ cueId, ...(play?.bus === undefined ? {} : { bus: play.bus }), ...(play?.gain === undefined ? {} : { gain: play.gain }) });
  };
  let stops = 0;
  let stopThrows = false;
  let playThrows = false;
  const port: FireAlarmAudioPort = {
    playCue: (cueId, play) => {
      if (playThrows) throw new Error(`${cueId} asked of a closed graph`);
      played(cues, cueId, play);
    },
  };
  if (options.looping !== false) {
    port.playLoopingCue = (cueId, play): AudioVoiceHandle => {
      played(loops, cueId, play);
      return {
        stop: () => {
          if (stopThrows) throw new Error("voice belongs to a disposed graph");
          stops += 1;
        },
      };
    };
  }
  return {
    port,
    cues,
    loops,
    stops: () => stops,
    breakStops: () => {
      stopThrows = true;
    },
    breakPlay: () => {
      playThrows = true;
    },
  };
};

/** A sink that remembers what it was charged, so "forwarded untouched" and "forwarded as zero" differ on paper. */
const heatDouble = (): { sink: HeatSink; charges: { delta: number; reason: string }[] } => {
  const charges: { delta: number; reason: string }[] = [];
  return { sink: { addHeat: (delta, reason) => void charges.push({ delta, reason }) }, charges };
};

/** The gate over one fixed monitor view, with the local alarm point. */
const gateFor = (
  sight: MonitorSight,
  options: { heatLevel?: () => 0 | 1 | 2 | 3 } = {},
): { gate: WitnessedHeatPort; charges: { delta: number; reason: string }[]; messages: string[] } => {
  const heat = heatDouble();
  const out = reporter();
  const gate = createWitnessedHeatPort(heat.sink, {
    alarmPosition: ALARM,
    monitorView: () => sight,
    ...(options.heatLevel === undefined ? {} : { heatLevel: options.heatLevel }),
    report: out.report,
  });
  return { gate, charges: heat.charges, messages: out.messages };
};

describe("the monitor's sight cone", () => {
  it("is the heat-scaled radius and the authored field of view", () => {
    const calm = monitorConeFor(0);
    const hot = monitorConeFor(3);
    // D-302: heat modulates authority behaviour, and here that modulation decides whether a pull costs heat at all.
    expect(hot.sightRadius).toBeGreaterThan(calm.sightRadius);
    expect(calm.sightRadius).toBeGreaterThan(0);
    // The field of view does not widen with heat — only the range does — and it stays a cone, not a full circle.
    expect(hot.halfAngleRadians).toBeCloseTo(calm.halfAngleRadians, 10);
    expect(calm.halfAngleRadians).toBeGreaterThan(0);
    expect(calm.halfAngleRadians).toBeLessThan(Math.PI);
  });

  it("counts a monitor facing the alarm and refuses one with its back turned", () => {
    const cone = monitorConeFor(0);
    const inside = cone.sightRadius / 2;
    expect(monitorSeesFireAlarm(ALARM, monitorAt(inside), cone.sightRadius, cone.halfAngleRadians)).toBe(true);
    expect(
      monitorSeesFireAlarm(ALARM, monitorAt(inside, Math.PI), cone.sightRadius, cone.halfAngleRadians),
    ).toBe(false);
  });

  it("stops at the radius, inclusive at the edge", () => {
    const cone = monitorConeFor(0);
    const faceOn = (distance: number): boolean =>
      monitorSeesFireAlarm(ALARM, monitorAt(distance), cone.sightRadius, cone.halfAngleRadians);
    expect(faceOn(cone.sightRadius - 0.01)).toBe(true);
    expect(faceOn(cone.sightRadius)).toBe(true);
    expect(faceOn(cone.sightRadius + 0.01)).toBe(false);
  });

  it("refuses a monitor that is standing on the prop", () => {
    // Zero bearing has no direction: touching the alarm is not the same as watching it, and `atan2(0, 0)` would say
    // "straight ahead" if this were left to the arithmetic.
    const cone = monitorConeFor(0);
    expect(monitorSeesFireAlarm(ALARM, monitorAt(0), cone.sightRadius, cone.halfAngleRadians)).toBe(false);
  });

  it("answers false when nobody patrols, which is not the same as being unseen", () => {
    const cone = monitorConeFor(0);
    expect(monitorSeesFireAlarm(ALARM, null, cone.sightRadius, cone.halfAngleRadians)).toBe(false);
    expect(monitorSeesFireAlarm(ALARM, undefined, cone.sightRadius, cone.halfAngleRadians)).toBe(false);
  });

  it("degrades to false on unusable tuning rather than guessing a cone", () => {
    const facing = monitorAt(2);
    expect(monitorSeesFireAlarm(ALARM, facing, 0, 0.5)).toBe(false);
    expect(monitorSeesFireAlarm(ALARM, facing, Number.NaN, 0.5)).toBe(false);
    expect(monitorSeesFireAlarm(ALARM, facing, 10, Number.NaN)).toBe(false);
    // A full 360° field of view is the one generous case, and it is deliberate: it sees what is behind it too.
    expect(monitorSeesFireAlarm(ALARM, monitorAt(2, Math.PI), 10, Math.PI)).toBe(true);
  });

  it("wraps a bearing across the back axis instead of comparing raw angles", () => {
    // The alarm sits almost exactly behind a monitor facing -z, so the bearing is ≈ −π while the yaw is ≈ +π: the
    // same direction, and a raw subtraction would call it a 360° miss (`wrapRadians` is what stops that).
    const almostBehind = { position: { x: 0.001, y: 0, z: 2 }, yawRadians: Math.PI - 0.01 };
    expect(monitorSeesFireAlarm(ALARM, almostBehind, 10, 0.02)).toBe(true);
    expect(monitorSeesFireAlarm(ALARM, almostBehind, 10, 0.005)).toBe(false);
    // And the same geometry, read the other way, is the miss: a monitor facing +z does not see behind itself.
    expect(monitorSeesFireAlarm(ALARM, { position: { x: 0.001, y: 0, z: 2 }, yawRadians: 0 }, 10, 1)).toBe(false);
  });

  it("keeps every wrap inside the range the cone comparison asks against", () => {
    // The cone asks `|wrap(bearing − yaw)| ≤ half`, which is only a meaningful question while the wrap answers inside
    // `[-π, π]`. JS's `%` keeps the dividend's sign, so `angle + π` arrives negative once the raw difference passes
    // below −π — and a lift of 2π there answers `3π/2`, a number no half-angle can compare against. Bearing minus yaw
    // crosses that axis whenever a monitor faces roughly +z and the alarm lies roughly -z, which is a hallway, not a
    // corner case.
    const wraps: readonly [number, number][] = [
      [0, 0],
      [-Math.PI / 2, -Math.PI / 2],
      [Math.PI * 1.5, -Math.PI / 2],
      [-Math.PI * 1.5, Math.PI / 2],
      [-Math.PI * 2 + 0.01, 0.01],
      [Math.PI * 2 - 0.01, -0.01],
    ];
    for (const [angle, expected] of wraps) {
      expect(wrapRadians(angle)).toBeCloseTo(expected, 10);
    }
    for (const angle of [-13.2, -7.5, -6.3, -6.2, -5.0, 6.2, 6.3, 7.5, 100.7]) {
      expect(wrapRadians(angle)).toBeGreaterThanOrEqual(-Math.PI);
      expect(wrapRadians(angle)).toBeLessThanOrEqual(Math.PI);
    }
  });
});

describe("the witnessed-heat gate", () => {
  const calm = monitorConeFor(0);
  const seen = monitorAt(calm.sightRadius / 2);
  const turnedAway = monitorAt(calm.sightRadius / 2, Math.PI);

  it("charges the authored cost when a monitor saw the pull", () => {
    const { gate, charges } = gateFor(seen);
    gate.addHeat(1, FIRE_ALARM_HEAT_REASON);
    expect(charges).toEqual([{ delta: 1, reason: FIRE_ALARM_HEAT_REASON }]);
    expect(gate.status).toMatchObject({ asks: 1, witnessed: 1, lastWitnessed: true, lastAppliedDelta: 1 });
  });

  it("forwards zero for an unwitnessed pull instead of swallowing the call", () => {
    const { gate, charges } = gateFor(turnedAway);
    gate.addHeat(1, FIRE_ALARM_HEAT_REASON);
    // Not "no call": `heat.ts` ignores a zero delta, and the executor keeps `cooldown` and `heat` paired because the
    // sink still saw the charge happen. A swallowed call would leave one half of that pair skipped.
    expect(charges).toEqual([{ delta: 0, reason: FIRE_ALARM_HEAT_REASON }]);
    expect(gate.status).toMatchObject({ asks: 1, witnessed: 0, lastWitnessed: false, lastAppliedDelta: 0 });
  });

  it("counts an unpatrolled hallway as no witness, which is not the same as unseen", () => {
    const { gate, charges } = gateFor(null);
    gate.addHeat(1, FIRE_ALARM_HEAT_REASON);
    expect(charges).toEqual([{ delta: 0, reason: FIRE_ALARM_HEAT_REASON }]);
    expect(gate.status.lastWitnessed).toBe(false);
  });

  it("passes every other prank's cost through untouched", () => {
    const { gate, charges } = gateFor(turnedAway);
    gate.addHeat(2, "prank.pull_my_finger");
    gate.addHeat(3, "prank.whoopie_cushion");
    expect(charges).toEqual([
      { delta: 2, reason: "prank.pull_my_finger" },
      { delta: 3, reason: "prank.whoopie_cushion" },
    ]);
    // The gate's own ledger stays empty: it never consulted a cone, so a debug readout must not imply it did.
    expect(gate.status.asks).toBe(0);
  });

  it("does not gate a charge that costs nothing", () => {
    const { gate, charges } = gateFor(turnedAway);
    gate.addHeat(0, FIRE_ALARM_HEAT_REASON);
    expect(charges).toEqual([{ delta: 0, reason: FIRE_ALARM_HEAT_REASON }]);
    expect(gate.status.asks).toBe(0);
  });

  it("reads the cone at the moment of the charge, so a hotter hallway sees further", () => {
    // One metre short of a `Wanted`-level sight line: outside the cone at heat 0, inside it at heat 3. The distance
    // is written from the tuning's own answer so AUTH-003 can retune without editing this line.
    const edge = monitorConeFor(3).sightRadius - 0.01;

    const calmGate = gateFor(monitorAt(edge));
    calmGate.gate.addHeat(1, FIRE_ALARM_HEAT_REASON);
    expect(calmGate.charges).toEqual([{ delta: 0, reason: FIRE_ALARM_HEAT_REASON }]);

    const hotGate = gateFor(monitorAt(edge), { heatLevel: () => 3 });
    hotGate.gate.addHeat(1, FIRE_ALARM_HEAT_REASON);
    expect(hotGate.charges).toEqual([{ delta: 1, reason: FIRE_ALARM_HEAT_REASON }]);
    expect(hotGate.gate.status.lastSightRadius).toBeGreaterThan(calmGate.gate.status.lastSightRadius);
  });

  it("asks the patrol for its view once per gated charge, and never for somebody else's", () => {
    let views = 0;
    const heat = heatDouble();
    const gate = createWitnessedHeatPort(heat.sink, {
      alarmPosition: ALARM,
      monitorView: () => {
        views += 1;
        return seen;
      },
    });
    gate.addHeat(1, FIRE_ALARM_HEAT_REASON);
    gate.addHeat(1, "prank.fire_alarm");
    gate.addHeat(1, "prank.card_trick");
    expect(views).toBe(2);
    expect(heat.charges).toEqual([
      { delta: 1, reason: FIRE_ALARM_HEAT_REASON },
      { delta: 1, reason: FIRE_ALARM_HEAT_REASON },
      { delta: 1, reason: "prank.card_trick" },
    ]);
  });

  it("says which way each decision went", () => {
    const { gate, messages } = gateFor(turnedAway);
    gate.addHeat(1, FIRE_ALARM_HEAT_REASON);
    expect(messages).toHaveLength(1);
    expect(messages[0]).toContain("withheld");
    expect(messages[0]).toContain(FIRE_ALARM_HEAT_REASON);
  });
});

const BELL = { cueId: FIRE_ALARM_BELL_CUE_ID as AudioCueId, bus: "ambience" as const, loop: true };

/**
 * The alarm under test: a lamp recorder, a chosen audio seam, an optional flash layer, and a short ring so a boundary
 * is not a wait.
 */
const wiringRig = (
  options: {
    audio?: "looping" | "plain" | "none";
    durationMs?: number;
    bellGain?: number;
    /** Attaches PRNK-005's flash layer. Off by default so the ring cases stay about the ring. */
    flash?: boolean;
  } = {},
): {
  wiring: FireAlarmWiring;
  lamp: { port: FireAlarmLampPort; toggles: boolean[] };
  audio: AudioRig | undefined;
  flash: FlashRig | undefined;
  messages: string[];
} => {
  const lamp = lampDouble();
  const audio = options.audio === "none" ? undefined : audioRig({ looping: options.audio !== "plain" });
  const flash = options.flash === true ? flashDouble() : undefined;
  const out = reporter();
  const wiring = new FireAlarmWiring({
    alarm: lamp.port,
    alarmPosition: ALARM,
    ...(audio === undefined ? {} : { audio: audio.port }),
    ...(flash === undefined ? {} : { flash: flash.port }),
    ...(options.bellGain === undefined ? {} : { bellGain: options.bellGain }),
    durationMs: options.durationMs ?? 1000,
    report: out.report,
  });
  return { wiring, lamp, audio, flash, messages: out.messages };
};

describe("the alarm's ring", () => {
  it("takes the bell once and holds one voice for the whole ring", () => {
    const { wiring, lamp, audio } = wiringRig();
    expect(wiring.takeBell(BELL)).toBe(true);
    expect(lamp.toggles).toEqual([true]);
    expect(audio!.loops).toEqual([{ cueId: FIRE_ALARM_BELL_CUE_ID, bus: "ambience" }]);
    expect(wiring.status).toMatchObject({ ringing: true, triggers: 1, bellSustained: true, bellFallbacks: 0 });

    // A second offer for the same loop inside the same ring must not start a second voice: one prop, one bell, and a
    // stray voice would outlive the ring that owns it.
    expect(wiring.takeBell(BELL)).toBe(true);
    expect(audio!.loops).toHaveLength(1);
  });

  it("ends on the authored ten seconds and hands the bell and the lamp back", () => {
    const { wiring, lamp, audio } = wiringRig({ audio: "looping", durationMs: FIRE_ALARM_LAMP_SECONDS * 1000 });
    wiring.takeBell(BELL);
    wiring.update(FIRE_ALARM_LAMP_SECONDS * 1000 - 1);
    expect(wiring.status.ringing).toBe(true);
    expect(audio!.stops()).toBe(0);
    wiring.update(1);
    expect(wiring.status).toMatchObject({ ringing: false, elapsedMs: 0 });
    expect(lamp.toggles).toEqual([true, false]);
    expect(audio!.stops()).toBe(1);
  });

  it("holds still while the game is paused", () => {
    const { wiring, audio } = wiringRig();
    wiring.takeBell(BELL);
    wiring.update(400);
    wiring.update(0);
    wiring.update(0);
    wiring.update(Number.NaN);
    wiring.update(-500);
    expect(wiring.status.ringing).toBe(true);
    wiring.update(600);
    expect(wiring.status.ringing).toBe(false);
    expect(audio!.stops()).toBe(1);
  });

  it("restarts a ring that is still going and counts one trigger per alarm", () => {
    const { wiring, audio, lamp } = wiringRig();
    wiring.takeBell(BELL);
    wiring.update(900);
    wiring.takeBell(BELL);
    expect(wiring.status).toMatchObject({ ringing: true, triggers: 1, elapsedMs: 0 });
    // The re-begin asserts the lamp again rather than toggling it: `setBlinking(true)` for a prop that is already
    // blinking is the same instruction, and the difference a re-pull makes is the timer the line above reads back at
    // zero. Two asserts, one lit prop.
    expect(lamp.toggles).toEqual([true, true]);
    wiring.update(1000);
    expect(wiring.status.ringing).toBe(false);

    // A fresh pull after the boundary is a fresh alarm: a new voice, a second trigger, one stop for each.
    wiring.takeBell(BELL);
    expect(wiring.status.triggers).toBe(2);
    expect(audio!.loops).toHaveLength(2);
    wiring.update(1000);
    expect(audio!.stops()).toBe(2);
  });

  it("counts the not-ringing-to-ringing edge, whichever entry point got there first", () => {
    const { wiring } = wiringRig();
    wiring.start();
    wiring.start();
    wiring.takeBell(BELL);
    expect(wiring.status.triggers).toBe(1);
    wiring.update(1000);
    wiring.start();
    expect(wiring.status.triggers).toBe(2);
  });

  it("declines the bell when there is no audio adapter to hold it", () => {
    const { wiring, lamp, messages } = wiringRig({ audio: "none" });
    // `false` is the honest answer: the dispatcher plays its one-shot, and this module's lamp still times off the
    // effect event. Claiming a sustain this object cannot stop would leave a bell nobody owns.
    expect(wiring.takeBell(BELL)).toBe(false);
    expect(lamp.toggles).toEqual([]);
    expect(messages.some((line) => line.includes("no audio adapter"))).toBe(true);

    wiring.start();
    expect(lamp.toggles).toEqual([true]);
    wiring.update(1000);
    expect(wiring.status.ringing).toBe(false);
  });

  it("falls back to one shot for an adapter with no looping seam, and says so", () => {
    const { wiring, lamp, audio, messages } = wiringRig({ audio: "plain" });
    expect(wiring.takeBell(BELL)).toBe(true);
    expect(audio!.loops).toHaveLength(0);
    expect(audio!.cues).toEqual([{ cueId: FIRE_ALARM_BELL_CUE_ID, bus: "ambience" }]);
    expect(wiring.status).toMatchObject({ bellSustained: false, bellFallbacks: 1 });
    expect(messages.some((line) => line.includes("looping-cue seam"))).toBe(true);

    // Nothing was held, so nothing is stopped — but the lamp still comes down on the boundary.
    wiring.update(1000);
    expect(audio!.stops()).toBe(0);
    expect(lamp.toggles).toEqual([true, false]);
  });

  it("hands the cue's strip through, and the gain only when a caller supplies one", () => {
    const loud = wiringRig({ bellGain: 0.7 });
    loud.wiring.takeBell(BELL);
    expect(loud.audio!.loops).toEqual([{ cueId: FIRE_ALARM_BELL_CUE_ID, bus: "ambience", gain: 0.7 }]);

    // No gain by default: the shipped record (`packages/content/json/cues/prank_effects.json`) authors a bus and a
    // loop flag and no level, so the play call carries the strip only and `@rbr2/audio`'s own level for the cue is the
    // authority — not a number this module invented.
    const authored = wiringRig();
    authored.wiring.takeBell({ cueId: FIRE_ALARM_BELL_CUE_ID as AudioCueId });
    expect(authored.audio!.loops).toEqual([{ cueId: FIRE_ALARM_BELL_CUE_ID }]);
  });

  it("reports a bell that would not play or would not stop, and never throws", () => {
    const refused = wiringRig({ audio: "plain" });
    refused.audio!.breakPlay();
    expect(() => refused.wiring.takeBell(BELL)).not.toThrow();
    expect(refused.messages.some((line) => line.includes("failed to play"))).toBe(true);

    const stuck = wiringRig();
    stuck.wiring.takeBell(BELL);
    stuck.audio!.breakStops();
    expect(() => stuck.wiring.update(1000)).not.toThrow();
    expect(stuck.wiring.status.ringing).toBe(false);
    expect(stuck.messages.some((line) => line.includes("would not stop"))).toBe(true);
  });

  it("silences everything mid-ring and refuses to be re-armed afterwards", () => {
    const { wiring, lamp, audio } = wiringRig();
    wiring.takeBell(BELL);
    wiring.dispose();
    expect(lamp.toggles).toEqual([true, false]);
    expect(audio!.stops()).toBe(1);
    expect(wiring.status).toMatchObject({ ringing: false, elapsedMs: 0 });

    expect(wiring.takeBell(BELL)).toBe(false);
    wiring.start();
    wiring.update(5000);
    expect(lamp.toggles).toEqual([true, false]);
    expect(audio!.loops).toHaveLength(1);
  });

  it("still rings and times without a renderer, which is what a headless shell gets", () => {
    const audio = audioRig();
    const wiring = new FireAlarmWiring({ audio: audio.port, durationMs: 100 });
    expect(wiring.takeBell(BELL)).toBe(true);
    wiring.update(100);
    expect(wiring.status.ringing).toBe(false);
    expect(audio.stops()).toBe(1);
  });
});

describe("the alarm's one visible effect (PRNK-005)", () => {
  it("raises the named wash on the pull and puts it down on the shipped 300 ms window", () => {
    const { wiring, flash } = wiringRig({ flash: true });
    wiring.start();
    expect(flash!.shown).toEqual([FIRE_ALARM_FLASH_EFFECT_ID]);
    expect(wiring.status).toMatchObject({ flashing: true, flashRequests: 1 });

    // One millisecond short of the window and it is still up. The window is the flash's own clock fed by the same
    // delta as the ring's, so a pause stops this wash on the frame it stops the bell.
    wiring.update(FIRE_ALARM_FLASH_MS - 1);
    expect(wiring.status.flashing).toBe(true);
    expect(flash!.hides()).toBe(0);

    wiring.update(1);
    expect(wiring.status.flashing).toBe(false);
    expect(flash!.hides()).toBe(1);

    // …and the ring outlives the wash: the ten-second alarm is the state, the flash is the moment.
    wiring.update(600);
    expect(wiring.status.ringing).toBe(true);
    expect(flash!.hides()).toBe(1);
  });

  it("counts one wash per ring when a pull reaches `start` twice", () => {
    const { wiring, flash } = wiringRig({ flash: true });
    // The `prank.effect` listener and the dispatcher's bell offer are two listeners on one publish and both call
    // `start()`; `triggers` counts that pair off the not-ringing edge, and `flashRequests` off the wash being up.
    wiring.takeBell(BELL);
    wiring.update(150);
    wiring.start();
    expect(wiring.status).toMatchObject({ triggers: 1, flashRequests: 1 });
    expect(flash!.shown).toEqual([FIRE_ALARM_FLASH_EFFECT_ID]);

    // The late request re-opens the window from that pull instead of raising a second wash — so the window still runs
    // the full 300 ms from the second request, then closes once.
    wiring.update(FIRE_ALARM_FLASH_MS - 1);
    expect(wiring.status.flashing).toBe(true);
    wiring.update(1);
    expect(wiring.status.flashing).toBe(false);
    expect(flash!.hides()).toBe(1);
  });

  it("puts the wash down when the ring ends early or the alarm is silenced", () => {
    // A ring shorter than the flash: the flash never got its own boundary, and still must not outlive the alarm.
    const ended = wiringRig({ flash: true, durationMs: 100 });
    ended.wiring.start();
    expect(ended.wiring.status.flashing).toBe(true);
    ended.wiring.update(100);
    expect(ended.wiring.status).toMatchObject({ ringing: false, flashing: false });
    expect(ended.flash!.hides()).toBe(1);

    const silenced = wiringRig({ flash: true });
    silenced.wiring.start();
    silenced.wiring.dispose();
    expect(silenced.wiring.status.flashing).toBe(false);
    expect(silenced.flash!.hides()).toBe(1);
  });

  it("rings without a flash layer, and claims no wash it had nowhere to paint", () => {
    const wiring = new FireAlarmWiring({ durationMs: 100 });
    expect(() => wiring.start()).not.toThrow();
    // `flashing` / `flashRequests` describe a wash a player was shown. With no layer there was none, so the status
    // says so instead of reporting a request that painted nothing.
    expect(wiring.status).toMatchObject({ ringing: true, flashing: false, flashRequests: 0 });
    expect(() => wiring.update(100)).not.toThrow();
    expect(() => wiring.dispose()).not.toThrow();
    expect(wiring.status.ringing).toBe(false);
  });
});


const PULLED = {
  prankId: FIRE_ALARM_PRANK_ID as PrankId,
  position: NO_POSITION,
  noisePriority: 5,
};

/** The alarm as boot composes it: a real bus, a lamp recorder, a real audio seam, a flash layer, and a subscriber that plays nothing. */
const subscriptionRig = (options: { durationMs?: number } = {}): {
  bus: GameEventBus;
  wiring: FireAlarmWiring;
  lamp: { port: FireAlarmLampPort; toggles: boolean[] };
  audio: AudioRig;
  /** The wash layer boot would hand the subscription (`BootOptions.prankEffectRoot`'s stand-in). */
  flash: FlashRig;
  subscription: FireAlarmSubscription;
  messages: string[];
} => {
  const bus = new GameEventBus();
  const lamp = lampDouble();
  const audio = audioRig();
  const flash = flashDouble();
  const out = reporter();
  // One composition, drawn the way `boot.ts` draws it: `subscribeFireAlarm` builds the wiring over the lamp port and
  // the audio seam, and hands the wiring back so the frame loop's `update` and a test's `start()` reach the same
  // object the listeners drive.
  const subscription = subscribeFireAlarm({
    bus,
    alarm: lamp.port,
    audio: audio.port,
    flash: flash.port,
    alarmPosition: ALARM,
    durationMs: options.durationMs ?? 1000,
    report: out.report,
  });
  return { bus, wiring: subscription.wiring, lamp, audio, flash, subscription, messages: out.messages };
};

describe("the event subscription", () => {
  it("rings for its own prank's effect, without touching the audio adapter", () => {
    const { bus, wiring, lamp, audio } = subscriptionRig();
    bus.emit("prank.effect", PULLED);
    expect(wiring.status).toMatchObject({ ringing: true, triggers: 1 });
    expect(lamp.toggles).toEqual([true]);
    // The listener's job is the lamp and the heat. Playing the bell from here as well would double it against the
    // dispatcher's own claim of the same cue.
    expect(audio.loops).toHaveLength(0);
    expect(audio.cues).toHaveLength(0);
  });

  it("ignores another prank's effect and every other stage event", () => {
    const { bus, wiring, lamp } = subscriptionRig();
    bus.emit("prank.effect", { ...PULLED, prankId: "prank.pull_my_finger" as PrankId });
    bus.emit("prank.reacted", { prankId: FIRE_ALARM_PRANK_ID as PrankId, npcId: "npc.brenda" as never, reaction: "startled" });
    bus.emit("prank.triggered", {
      prankId: FIRE_ALARM_PRANK_ID as PrankId,
      stage: "effect",
      actorId: "player" as never,
      position: NO_POSITION,
    });
    expect(wiring.status.ringing).toBe(false);
    expect(lamp.toggles).toEqual([]);
  });

  it("claims only the alarm's bell", () => {
    const { audio, subscription } = subscriptionRig();
    const offered = (cueId: string): OfferedLoopingCue => ({ cueId: cueId as AudioCueId, loop: true });

    expect(subscription.takeLoopingCue(offered("cue.cartoon_fart"))).toBe(false);
    expect(subscription.takeLoopingCue(offered(FIRE_ALARM_BELL_CUE_ID))).toBe(true);
    expect(audio.loops).toEqual([{ cueId: FIRE_ALARM_BELL_CUE_ID }]);
  });

  it("rings on the cue offer alone, because the offer can arrive before the effect", () => {
    const { bus, wiring, lamp, audio, subscription } = subscriptionRig();
    expect(subscription.takeLoopingCue({ cueId: FIRE_ALARM_BELL_CUE_ID as AudioCueId, loop: true })).toBe(true);
    expect(lamp.toggles).toEqual([true]);

    // …and the effect event that follows re-begins the same ring instead of starting a second alarm: one trigger, and
    // still one voice, because `start()` keeps the bell a ring already holds. The lamp port does hear the re-begin —
    // `start()` asserts `setBlinking(true)` whatever the state, which is what lets either listener open the alarm
    // first without a race, and `FireAlarmLamp.setBlinking` returns early on a repeat (`fire-alarm-lamp.ts:118`).
    bus.emit("prank.effect", PULLED);
    expect(wiring.status).toMatchObject({ ringing: true, triggers: 1 });
    expect(audio.loops).toHaveLength(1);
    expect(lamp.toggles).toEqual([true, true]);
  });

  it("times the ring off the shell's clock and hands everything back", () => {
    const { bus, wiring, lamp, audio, subscription } = subscriptionRig();
    bus.emit("prank.effect", PULLED);
    subscription.takeLoopingCue({ cueId: FIRE_ALARM_BELL_CUE_ID as AudioCueId, loop: true });
    wiring.update(999);
    expect(wiring.status.ringing).toBe(true);
    wiring.update(1);
    // Two asserts on (the effect and the offer both `start()` the ring), one off (`finish`), and the voice stopped
    // with it — the lamp and the bell leave together whatever order they arrived in.
    expect(lamp.toggles).toEqual([true, true, false]);
    expect(audio.stops()).toBe(1);
  });

  it("detach unsubscribes, silences, and refuses late offers out loud", () => {
    const { bus, wiring, lamp, audio, subscription, messages } = subscriptionRig();
    bus.emit("prank.effect", PULLED);
    subscription.takeLoopingCue({ cueId: FIRE_ALARM_BELL_CUE_ID as AudioCueId, loop: true });
    subscription.dispose();

    expect(lamp.toggles).toEqual([true, true, false]);
    expect(audio.stops()).toBe(1);
    bus.emit("prank.effect", PULLED);
    expect(wiring.status.ringing).toBe(false);

    // A queue still holding the cue after teardown gets a refusal the shell can see, not a silent swallow: a
    // dispatcher told to move on would otherwise play its one-shot with nobody left to stop it.
    expect(subscription.takeLoopingCue({ cueId: FIRE_ALARM_BELL_CUE_ID as AudioCueId, loop: true })).toBe(false);
    expect(messages.at(-1)).toContain("dropped");
    expect(audio.loops).toHaveLength(1);
  });

  it("raises the alarm's named wash for the one effect event both fire routes publish", () => {
    const { bus, wiring, flash } = subscriptionRig();
    // The debug panel's fire button and the in-game prompt both end at the prank executor, and the executor publishes
    // this one event — so the assertion below is the pair's shared line, and `apps/web/src/boot.ts` holds the only
    // `prank.effect` listener that answers to it. `test/fire-alarm-visible-effect.test.ts` walks both routes.
    bus.emit("prank.effect", PULLED);
    expect(flash.shown).toEqual([FIRE_ALARM_FLASH_EFFECT_ID]);
    expect(wiring.status).toMatchObject({ ringing: true, flashRequests: 1 });

    // A re-pull inside the wash is the same visual moment: the window re-opens, the count does not move, and no
    // second layer is raised.
    bus.emit("prank.effect", PULLED);
    expect(flash.shown).toEqual([FIRE_ALARM_FLASH_EFFECT_ID]);
    expect(wiring.status.flashRequests).toBe(1);

    // Another prank's effect buys this alarm nothing — not a lamp toggle, not a wash.
    bus.emit("prank.effect", { ...PULLED, prankId: "prank.pull_my_finger" as PrankId });
    expect(flash.shown).toEqual([FIRE_ALARM_FLASH_EFFECT_ID]);
    expect(wiring.status.flashRequests).toBe(1);

    wiring.update(FIRE_ALARM_FLASH_MS);
    expect(flash.hides()).toBe(1);
  });

  it("puts the wash down with the subscription, so a boot teardown cannot strand a lit frame", () => {
    const { bus, wiring, flash, subscription } = subscriptionRig();
    bus.emit("prank.effect", PULLED);
    expect(flash.shown).toEqual([FIRE_ALARM_FLASH_EFFECT_ID]);
    subscription.dispose();
    expect(flash.hides()).toBe(1);
    expect(wiring.status.flashing).toBe(false);
  });

});

/** One shipped pack, parsed — so a constant that copies a number the content owns is checked against the content. */
const packFile = <T>(relative: string): T =>
  JSON.parse(
    readFileSync(
      path.resolve(path.dirname(fileURLToPath(import.meta.url)), `../../../packages/content/json/${relative}`),
      "utf8",
    ),
  ) as T;

describe("the tuning this module borrows from content", () => {
  it("charges the two heat the pack authors", () => {
    // `heatDeltaFor(definition)` reads `heat.delta`, and `executor.ts:270` hands that straight to `addHeat` — so this
    // constant is the pack's number, not this module's. D-764 records the delta as canon data (04:52, 04:148) that
    // this packet must not edit: retune the JSON and this line together, or the ring's cost changes silently.
    const pack = packFile<{ pranks: { id: string; heat?: { delta?: number } }[] }>("pranks/fire_alarm.json");
    const alarm = pack.pranks.find((entry) => entry.id === FIRE_ALARM_PRANK_ID);
    expect(alarm?.heat?.delta).toBe(FIRE_ALARM_HEAT_COST);
  });

  it("names a bell the pack authors, and authors it to loop", () => {
    // The `loop` flag is what makes `apps/web/src/prank-audio-wiring.ts` offer the cue to `takeLoopingCue` instead of
    // playing it one-shot. Should the pack stop marking it a loop, no offer is ever made, the bell rings once and
    // stops, and this is the line that explains why the hallway went quiet.
    const pack = packFile<{ cues: { id: string; bus?: string; loop?: boolean }[] }>("cues/prank_effects.json");
    const bell = pack.cues.find((cue) => cue.id === FIRE_ALARM_BELL_CUE_ID);
    expect(bell?.loop).toBe(true);
  });

  it("gates the one reason the executor charges under, and everything else not at all", () => {
    // There is exactly one heat call site in the prank path — `executor.ts:270`, `heat.addHeat(heatDeltaFor(definition),
    // definition.id)` — which makes the reason for this prank its own id and no other string. An alias set would gate
    // charges nothing makes; a broader rule would mute `pull_my_finger`'s cost through the same wrapper.
    const turnedAway = monitorAt(monitorConeFor(0).sightRadius / 2, Math.PI);
    const heat = heatDouble();
    const gate = createWitnessedHeatPort(heat.sink, { alarmPosition: ALARM, monitorView: () => turnedAway });
    gate.addHeat(FIRE_ALARM_HEAT_COST, FIRE_ALARM_HEAT_REASON);
    gate.addHeat(FIRE_ALARM_HEAT_COST, `${FIRE_ALARM_HEAT_REASON}.heat_from`);
    expect(heat.charges).toEqual([
      { delta: 0, reason: FIRE_ALARM_HEAT_REASON },
      { delta: FIRE_ALARM_HEAT_COST, reason: "prank.fire_alarm.heat_from" },
    ]);
    expect(gate.status).toMatchObject({ asks: 1, witnessed: 0, lastAppliedDelta: 0 });

    // A caller that charges under some other name says which one the gate should watch rather than this module
    // guessing at a pattern: the override is exact, and the prank id goes back to passing through.
    const renamed = createWitnessedHeatPort(heat.sink, {
      alarmPosition: ALARM,
      monitorView: () => turnedAway,
      gatedReason: "prank.fire_alarm.heat_from",
    });
    renamed.addHeat(FIRE_ALARM_HEAT_COST, FIRE_ALARM_HEAT_REASON);
    renamed.addHeat(FIRE_ALARM_HEAT_COST, "prank.fire_alarm.heat_from");
    expect(heat.charges.slice(-2)).toEqual([
      { delta: FIRE_ALARM_HEAT_COST, reason: FIRE_ALARM_HEAT_REASON },
      { delta: 0, reason: "prank.fire_alarm.heat_from" },
    ]);
  });

  it("stands where the pack puts the prop", () => {
    // A retune of the prop's `position` changes which monitor can witness the pull, so a constant that drifts from the
    // pack leaves the gate judging the wrong patch of floor. It is read from the file boot reads, not copied here.
    const pack = packFile<{ props: { id: string; position?: { x: number; y: number; z: number } }[] }>(
      "props/hallway_north_1.json",
    );
    const prop = pack.props.find((entry) => entry.id === FIRE_ALARM_PROP_ID);
    expect(prop?.position).toBeDefined();
    expect(FIRE_ALARM_POSITION).toEqual({ x: prop!.position!.x, z: prop!.position!.z });
  });
});
