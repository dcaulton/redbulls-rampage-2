/**
 * PRNK-003 — what the fire alarm actually *does*, composed in the web shell out of the seams the wave owns.
 *
 * The packet's three behaviours are owned by three different files, and none of them is a prank file:
 *
 * | Behaviour                        | Lives in                                                    |
 * | --------------------------------- | ------------------------------------------------------------ |
 * | "ring for 10.0 s"                | this file's timer, driven by the `prank.effect` event          |
 * | the bell sustains                | `@rbr2/audio`'s `LoopingCuePlayer`, reached through this file  |
 * | the prop blinks red              | `@rbr2/render-three`'s `FireAlarmLamp`, switched by this file  |
 * | the screen flashes once          | `prank-effect-flash.ts`'s layer, asked for by this file (PRNK-005) |
 * | heat only if a monitor watched    | this file's heat gate, wrapped around `HeatSystem`             |
 *
 * The split is `docs/ws5/01_sequence.md` §1.3 with D-764 and D-765 (`docs/ws5/00_decisions.md`): the alarm is lamp
 * + loop + a heat gate, it gets no `VfxLedger` slot, and it does not grow a fixed-loop system of its own. That last
 * constraint is why this module is an event subscriber whose `update(deltaMs)` the shell pumps, rather than a
 * `FixedLoopSystem`: `boot.test.ts:835` pins `systemCount()` at eight, and a ninth entry would fail a test this
 * packet does not own.
 *
 * **Why the clock is fed in rather than read.** `window.performance.now()` would let the alarm run through a pause
 * — the bell going on ringing under a cutscene whose `sfx` strip is ducked to `GAIN_DUCKED`
 * (`packages/audio/src/audio-adapter.ts:123`). Boot therefore hands this timer the same game-time delta it gates
 * the fixed loop on, and zero while the simulation is paused.
 *
 * **Why the witness test lives here.** `AuthorityStateMachine.sightingFor` (`packages/game-core/src/authorities/
 * state-machine.ts:417`) already runs a cone test, but the machine boot builds is not on `GameHandle`, is not
 * pumped with the monitor's yaw for a prop, and takes a `PlayerSnapshot`. So the test is recomputed here from
 * `PatrolRouteSystem.snapshot()` against game-core's own tuning, so the cone cannot disagree with the one an
 * authority actually sees with. The seam that would delete this duplication is a cross-workstream request.
 */

import { resolveTuning, sightRadiusFor, type PatrolRouteSnapshot } from "@rbr2/game-core";
import { isLoopingCuePlayer, type AudioVoiceHandle } from "@rbr2/audio";
import type { AudioBus, AudioCueId, EventBus, HeatLevel, PlayOptions } from "@rbr2/shared";
import { FIRE_ALARM_FLASH_EFFECT_ID, FIRE_ALARM_FLASH_MS, type PrankEffectFlashPort } from "./prank-effect-flash";

/** The prank whose effects this module hosts. */
export const FIRE_ALARM_PRANK_ID = "prank.fire_alarm" as const;

/** The prop the lamp is painted on — the same id `requiredProps` names in `fire_alarm.json`. */
export const FIRE_ALARM_PROP_ID = "prop.fire_alarm.basic";

/**
 * The bell, as the pack names it. `packages/content/json/cues/prank_effects.json` authors the record
 * `{"id": "cue.fire_bell_loop", "bus": "ambience", "loop": true, "assetId": "cue.fire_bell_loop"}` — the loop flag is
 * what makes `apps/web/src/prank-audio-wiring.ts` offer it here before playing it, and its strip is `ambience` rather
 * than `sfx` because "a hallway hears it as the room rather than as an impact" (that record's own words). The bus is
 * carried through to the play call rather than chosen here, and `assetId` equals the id (D-753), so this module never
 * guesses an asset path.
 */
export const FIRE_ALARM_BELL_CUE_ID = "cue.fire_bell_loop";

/**
 * Seconds the alarm rings: **10.0 s**, the number D-764 sets (`docs/ws5/00_decisions.md`, "the lamp: … 10.0 s, red,
 * blink at 1 Hz") and order 9's exit gate repeats ("the lamp is on at `t = 0+` and off at `t = 10.0 s`").
 *
 * It is not content-authored: `packages/content/json/pranks/fire_alarm.json` has no duration field — its effect stage
 * is the step list `["cue.alarm_ring", "cue.fire_bell_loop", "vfx.steam_burst"]` — and a grep of `packages/content/json`
 * for `duration` returns nothing. So this is the one number in the module that a content edit cannot move, and
 * `FireAlarmWiringOptions.durationMs` exists so a caller (or a future pack field) can.
 */
export const FIRE_ALARM_LAMP_SECONDS = 10.0;

/**
 * Heat the pull costs: **2**, from `fire_alarm.json`'s `"heat": { "tier": "high", "delta": 2 }`, which is what
 * `heatDeltaFor(definition)` returns for the shipped record and what `executor.ts:270` hands to `addHeat`.
 *
 * This module never applies it — the executor does, through the gate — so the constant exists as the number the
 * witness test states and the number `fire-alarm-wiring.test.ts` checks against the pack. Editing the pack without
 * editing this line fails that test, which is the point: D-764 says the delta "is canon data (04:52/04:148) and must
 * not be edited" by this packet.
 */
export const FIRE_ALARM_HEAT_COST = 2;

/**
 * Where the alarm stands, per `packages/content/json/props/hallway_north_1.json`. Boot passes the position read
 * from content; this is the shipped value, so a caller without a content bundle (a test) still gates correctly.
 */
export const FIRE_ALARM_POSITION = Object.freeze({ x: -1.9, z: 39.7 });

/**
 * Where the alarm stands in the build that is actually running, read off the prop record handed to `boot()`.
 *
 * The cone test needs a position, and there are two candidates: the shipped pack's placement (the constant above) and
 * the placement the running build was handed. They are the same number in the shipped game and different in every
 * test rig that places the alarm by hand — `test/prank-executor-boot.test.ts` stands it 1.1 m in front of the player,
 * which is nowhere near `(-1.9, 39.7)`. A gate that judged the shipped coordinate while the world held the test
 * placement would be answering a question about a hallway that is not on screen, so boot reads the record and falls
 * back to the constant.
 *
 * Records arrive exactly as `main.ts` hands them — unvalidated, and typed as no particular shape — so this reads
 * defensively and degrades rather than guessing: an absent record, an absent `position`, or a non-finite number all
 * answer with the fallback, which is the shipped placement and therefore the answer the shipped game wants.
 */
export function fireAlarmPositionFromProps(
  records: readonly unknown[] | undefined,
  fallback: GroundPoint = FIRE_ALARM_POSITION,
): GroundPoint {
  for (const entry of records ?? []) {
    const record = entry as { readonly id?: unknown; readonly position?: unknown } | null | undefined;
    if (String(record?.id ?? "") !== FIRE_ALARM_PROP_ID) continue;
    const position = record?.position as { readonly x?: unknown; readonly z?: unknown } | null | undefined;
    const x = position?.x;
    const z = position?.z;
    if (typeof x !== "number" || typeof z !== "number") return fallback;
    if (!Number.isFinite(x) || !Number.isFinite(z)) return fallback;
    return { x, z };
  }
  return fallback;
}

/** The reason string the executor charges heat under: `executor.ts:270` hands over `definition.id`. */
export const FIRE_ALARM_HEAT_REASON = FIRE_ALARM_PRANK_ID;

/** A ground point. Deliberately not `@rbr2/physics`' `Vector3` — the alarm's height is nothing to this test. */
export interface GroundPoint {
  readonly x: number;
  readonly z: number;
}

/** What the cone test needs of a monitor: where it stands and which way it faces. */
export type MonitorSight = Pick<PatrolRouteSnapshot, "position" | "yawRadians"> | null | undefined;

/** The half of `HeatSystem` a prank charges through — `core/heat.ts:62`, where `reason` is the prank id. */
export interface HeatSink {
  addHeat(delta: number, reason: string): void;
}
const groundDist2 = (a: GroundPoint, b: GroundPoint): number => {
  const dx = a.x - b.x;
  const dz = a.z - b.z;
  return dx * dx + dz * dz;
};

/**
 * The monitor's sight cone as game-core tunes it, at a given heat level.
 *
 * Read through `resolveTuning()` rather than hard-coded so a monitor that has escalated to `Wanted` really does see
 * further down the hallway (D-302: "heat modulates authority behavior"). The half-angle mirrors
 * `sightConeHalfAngleRadians` (`packages/game-core/src/authorities/tuning.ts:189`), which game-core's index does not
 * export; re-deriving it from the tuning keeps this honest if AUTH-003 retunes the field. A re-export is the way to
 * delete these two lines, and is filed as a cross-workstream request.
 */
export function monitorConeFor(heat: HeatLevel | number): {
  sightRadius: number;
  halfAngleRadians: number;
} {
  const tuning = resolveTuning();
  return {
    sightRadius: sightRadiusFor(heat, tuning),
    halfAngleRadians: (Math.min(360, tuning.fovDegrees) * Math.PI) / 360,
  };
}

/** Wraps an angle into `[-π, π]`, the range a half-angle comparison needs. */
export function wrapRadians(angle: number): number {
  // JS `%` keeps the dividend's sign, so `angle + π` can come back negative — and the fix for that is a lift of π,
  // not of 2π: the branch either side of zero is the same distance from it. Both arms therefore land in `[-π, π]`,
  // which is what a `<= halfAngle` comparison is allowed to do; a value outside it reads as a miss across the back
  // axis, where a bearing of ≈ −π and a yaw of ≈ +π are the same direction and a raw subtraction says 360° apart.
  const wrapped = (angle + Math.PI) % (Math.PI * 2);
  return wrapped < 0 ? wrapped + Math.PI : wrapped - Math.PI;
}

/**
 * Would that monitor, facing the way it faces, see the alarm pulled at `alarm`?
 *
 * D-765 requires AUTH-003's cone and not a radius test: `state-machine.ts:430-441` compares a 2D distance against a
 * heat-scaled sight radius, then asks whether the horizontal bearing to the target is within half the field of view
 * of the authority's facing. This is that test with a prop in place of the player, and it keeps the four decisions
 * that make it trustworthy:
 *
 * - **Radius scales with heat** (`sightRadiusFor`) — what counts as witnessed depends on how attended the hallway
 *   already is, which matters precisely because the answer decides whether heat rises.
 * - **Bearing is `atan2(dx, dz)`**, the same yaw convention `route.ts` stamps onto the snapshot, so the two compare
 *   without a conversion.
 * - **The boundary is inclusive**, so a prop exactly on the edge of the cone counts; the epsilon is for the bearing
 *   arithmetic, not for leniency.
 * - **A monitor with no bearing for the prop answers `false`** — standing inside the alarm is not watching it.
 *
 * @param sight the monitor's live view; `null`/`undefined` means nobody patrols. That is not "unseen by a witness"
 *        but "no witness", and it answers `false`: the alarm went off in a hallway nobody was watching.
 */
export function monitorSeesFireAlarm(
  alarm: GroundPoint,
  sight: MonitorSight,
  sightRadius: number,
  halfAngleRadians: number,
): boolean {
  if (sight === null || sight === undefined) return false;
  if (!Number.isFinite(sightRadius) || sightRadius <= 0) return false;
  const radius2 = sightRadius * sightRadius;
  if (!Number.isFinite(radius2) || groundDist2(alarm, sight.position) > radius2) return false;
  if (!Number.isFinite(halfAngleRadians)) return false;
  if (halfAngleRadians >= Math.PI) return true; // a full field of view sees what is behind it too
  const dx = alarm.x - sight.position.x;
  const dz = alarm.z - sight.position.z;
  if (dx === 0 && dz === 0) return false;
  return Math.abs(wrapRadians(Math.atan2(dx, dz) - sight.yawRadians)) <= halfAngleRadians + Number.EPSILON;
}

/** What a gate call decided, kept so a debug line or a test can see the answer without re-running the geometry. */
export interface WitnessedHeatStatus {
  /** How many fire-alarm heat charges have passed through the gate. */
  readonly asks: number;
  /** How many of them a monitor witnessed. */
  readonly witnessed: number;
  /** The last answer, or `null` when nothing has asked yet. */
  readonly lastWitnessed: boolean | null;
  /** The delta the gate last handed downstream — `0` for an unwitnessed charge. */
  readonly lastAppliedDelta: number;
  /** The last sight the gate tested against, for a debug readout. */
  readonly lastSightRadius: number;
}

export interface WitnessedHeatGateOptions {
  /** Where the alarm prop stands. */
  readonly alarmPosition: GroundPoint;
  /** The monitor's live view at the moment of the charge, or `null` when nothing patrols. */
  readonly monitorView: () => MonitorSight;
  /** Current heat, read per charge: sight range scales with it, so the answer is not constant. */
  readonly heatLevel?: () => HeatLevel;
  /** Only charges under this reason are gated; everything else passes through. Defaults to the fire alarm's. */
  readonly gatedReason?: string;
  /** Where to say so. */
  readonly report?: (message: string) => void;
}

/**
 * Wraps a heat sink so the fire alarm's charge only lands when a monitor's cone covered the prop (D-765).
 *
 * The reasoning behind the shape:
 *
 * - **It gates one reason and forwards everything else untouched.** The wrapper sits between `PrankExecutor` and
 *   `HeatSystem`, and a wrapper that filtered broadly would silently mute every other prank's cost — `pull_my_finger`
 *   and `whoopie_cushion` charge through this same call. So the comparison is one string: `executor.ts:270` charges
 *   `heat.addHeat(heatDeltaFor(definition), definition.id)`, which makes the reason exactly `"prank.fire_alarm"`.
 * - **An unwitnessed charge forwards `0`, it does not swallow the call.** `heat.ts` ignores a zero delta (the same
 *   behaviour boot relies on at `boot.ts:1290`), so the accumulator, the level and the `heat.changed` event are all
 *   untouched, and the sink still sees the charge happen — which keeps `cooldown` and `heat` paired in the executor
 *   instead of one of them being skipped from underneath the other.
 * - **It reads the monitor at the moment of the charge, not at the moment of the pull.** The executor applies heat
 *   on completion; the alarm's 10 s is a *duration*, not a delay, so the two coincide. If they ever separate, this
 *   is the line that has an opinion, and the opinion is "witnessed means seen when the cost was applied".
 */
export function createWitnessedHeatPort(target: HeatSink, options: WitnessedHeatGateOptions): WitnessedHeatPort {
  const gated = options.gatedReason ?? FIRE_ALARM_HEAT_REASON;
  const report = options.report ?? (() => {});
  let asks = 0;
  let witnessed = 0;
  let lastWitnessed: boolean | null = null;
  let lastAppliedDelta = 0;
  let lastSightRadius = 0;
  return {
    addHeat(delta: number, reason: string): void {
      if (reason !== gated || !(delta > 0)) {
        target.addHeat(delta, reason);
        return;
      }
      asks += 1;
      const cone = monitorConeFor(options.heatLevel === undefined ? 0 : options.heatLevel());
      lastSightRadius = cone.sightRadius;
      const seen = monitorSeesFireAlarm(
        options.alarmPosition,
        options.monitorView(),
        cone.sightRadius,
        cone.halfAngleRadians,
      );
      lastWitnessed = seen;
      if (seen) witnessed += 1;
      const applied = seen ? delta : 0;
      lastAppliedDelta = applied;
      report(
        `fire-alarm: ${reason} heat ${seen ? "applied" : "withheld"} — ` +
          `cone radius ${cone.sightRadius.toFixed(2)} m, Δ ${applied}`,
      );
      target.addHeat(applied, reason);
    },
    get status(): WitnessedHeatStatus {
      return { asks, witnessed, lastWitnessed, lastAppliedDelta, lastSightRadius };
    },
  };
}

/** What the gate has decided — read-only, for a debug line or a test. */
export interface WitnessedHeatPort extends HeatSink {
  readonly status: WitnessedHeatStatus;
}

/** The renderer seam: `ThreeRenderer.setFireAlarmLamp(...)`, which boot wraps in a structural probe. */
export interface FireAlarmLampPort {
  setBlinking(active: boolean): void;
}

/**
 * The two audio calls this module may make, declared narrow on purpose the way BARK-001's dispatcher takes
 * `Pick<IAudio, "playCue" | "playBark">` (`prank-audio-wiring.ts:105`): what a module is allowed to reach for is
 * part of its contract, and a whole `IAudio` in the signature invites a stray `setBusLevel` that belongs to
 * `@rbr2/audio`. `@rbr2/audio`'s `AudioAdapter` satisfies it as it stands.
 *
 * `playLoopingCue` is optional because the looping seam is probed, not required — CR-5-4 was closed with looping
 * lifecycle staying inside `@rbr2/audio`, so it is not on the shared `IAudio` and cannot be typed as present here.
 */
export interface FireAlarmAudioPort {
  playCue(cueId: AudioCueId, options?: PlayOptions): void;
  playLoopingCue?(cueId: AudioCueId, options?: PlayOptions): AudioVoiceHandle;
}

/** The bell offer `apps/web/src/prank-audio-wiring.ts` makes before it plays a cue it was told sustains. */
export interface OfferedLoopingCue {
  readonly cueId: AudioCueId;
  readonly bus?: AudioBus;
  readonly loop?: boolean;
}

export interface FireAlarmWiringOptions {
  /** The renderer's lamp seam. Omit (a headless shell, a test) and the alarm still rings, times and charges. */
  readonly alarm?: FireAlarmLampPort;
  /**
   * The shell's visible-effect layer — PRNK-005's screen flash. Omit it and the alarm keeps every behaviour it had
   * before: this is an addition to the ring, not a member of it.
   *
   * The wiring owns *when* the wash is up and asks for it by name (`FIRE_ALARM_FLASH_EFFECT_ID`); what it looks like
   * is `prank-effect-flash.ts`'s. A port built by `createPrankEffectFlashPort` reports rather than throws, which is
   * what keeps a broken layer out of the frame loop.
   */
  readonly flash?: PrankEffectFlashPort | null;
  /** How long the flash holds. Defaults to {@link FIRE_ALARM_FLASH_MS}; a test shortens it rather than waiting. */
  readonly flashDurationMs?: number;
  /** Where the alarm prop stands — the witness test's target. Defaults to the shipped position. */
  readonly alarmPosition?: GroundPoint;
  /** Bell gain; `undefined` hands the play call no gain at all, so `@rbr2/audio`'s own level for the record applies. */
  readonly bellGain?: number;
  /** How long the alarm rings. Authored at 10.0 s; a test shortens it rather than waiting. */
  readonly durationMs?: number;
  /** Where to say so. */
  readonly report?: (message: string) => void;
}

export interface FireAlarmStatus {
  /** Whether the alarm is currently ringing. */
  readonly ringing: boolean;
  /** ms of ring time accumulated on the current alarm. */
  readonly elapsedMs: number;
  /** How many pulls have started an alarm, including one that interrupted another. */
  readonly triggers: number;
  /** Whether `takeBell` ever got the sustain, as opposed to falling back to a one-shot. */
  readonly bellSustained: boolean;
  /** How many times the bell was refused by the audio adapter and reported. */
  readonly bellFallbacks: number;
  /** Whether PRNK-005's screen flash is currently up. `false` forever when no layer was handed over. */
  readonly flashing: boolean;
  /** How many alarms have asked for the flash — one per ring, including one ring restarting another. */
  readonly flashRequests: number;
}

interface BellVoice {
  handle: AudioVoiceHandle | null;
  cueId: AudioCueId | null;
  sustained: boolean;
}

/**
 * The alarm's ring: lamp on, bell held, screen flashed, and all three off again after the authored duration.
 *
 * Two entry points, because the three behaviours arrive at different times:
 *
 * - `takeBell(cue)` is the offer from the prank-audio dispatcher. Accepting it means *this* object now holds the
 *   sustain, so the dispatcher must not also play the cue one-shot. Accepting it is also what starts an alarm: the
 *   offer only ever arrives on `prank.effect`, which is the moment the prank's effect fired.
 * - `update(deltaMs)` is pumped by the shell with the game-time delta. At the duration boundary it switches the lamp
 *   off and stops the voice; at the (much shorter) flash boundary it puts the wash down.
 *
 * A second pull while the first is still ringing restarts the alarm rather than layering it: one prop, one bell
 * voice, one wash. Overlapping is the case that would leave a bell running forever, because the first ring's boundary
 * would stop a voice the second ring still owns.
 *
 * PRNK-005 adds the wash and nothing else to this class. It is deliberately not a fourth behaviour with its own
 * entry point: the packet's exit gate is that the debug panel's fire button and the in-game prompt produce *the same*
 * effect, and they already do — both run the executor, both publish `prank.effect`, and everything downstream of that
 * publish is this one code path. A second flash route would have been the way to fail that gate.
 */
export class FireAlarmWiring {
  private readonly alarmPosition: GroundPoint;
  private readonly durationMs: number;
  private readonly flashPort: PrankEffectFlashPort | null;
  private readonly flashDurationMs: number;
  private readonly report: (message: string) => void;
  private readonly bell: BellVoice = { handle: null, cueId: null, sustained: false };
  private triggers = 0;
  private bellFallbacks = 0;
  private elapsedMs = 0;
  private ringing = false;
  private flashElapsedMs = 0;
  private flashing = false;
  private flashRequests = 0;
  private disposed = false;

  constructor(
    private readonly options: FireAlarmWiringOptions & { audio?: FireAlarmAudioPort },
  ) {
    this.alarmPosition = options.alarmPosition ?? FIRE_ALARM_POSITION;
    this.durationMs = options.durationMs ?? FIRE_ALARM_LAMP_SECONDS * 1000;
    this.flashPort = options.flash ?? null;
    this.flashDurationMs = options.flashDurationMs ?? FIRE_ALARM_FLASH_MS;
    this.report = options.report ?? (() => {});
  }

  get status(): FireAlarmStatus {
    return {
      ringing: this.ringing,
      elapsedMs: this.elapsedMs,
      triggers: this.triggers,
      bellSustained: this.bell.sustained,
      bellFallbacks: this.bellFallbacks,
      flashing: this.flashing,
      flashRequests: this.flashRequests,
    };
  }

  /** Where the prop that is ringing stands — the point the heat gate tests the cone against. */
  get position(): GroundPoint {
    return this.alarmPosition;
  }

  /**
   * Accept the bell sustain.
   *
   * Returning `false` means the dispatcher plays the cue itself as it always has: with no audio adapter there is
   * nothing here that could hold a voice, and a bell nobody started is worse than a bell started twice. Anything
   * else means this object owns the sustain — and its stop — from here.
   */
  takeBell(cue: OfferedLoopingCue): boolean {
    if (this.disposed) return false;
    const audio = this.options.audio;
    if (audio === undefined) {
      this.report(`fire-alarm: no audio adapter — ${cue.cueId} is left to the prank dispatcher`);
      return false;
    }
    this.start();
    this.startBell(cue, audio);
    return true;
  }

  /**
   * Begin — or re-begin — a ring: lamp on, timer at zero.
   *
   * Both entry points call this, and both have to. The offer and the `prank.effect` event are two listeners on the
   * same publish, so whichever the bus reaches first opens the alarm and the other must not undo it; a ring already
   * running therefore keeps the bell voice it holds (one prop, one bell) and only has its clock reset. `triggers`
   * counts the not-ringing-to-ringing transition, so one pull counts once whichever order the listeners ran in.
   */
  start(): void {
    if (this.disposed) return;
    if (!this.ringing) {
      this.stopBell();
      this.bell.sustained = false;
      this.triggers += 1;
    }
    this.ringing = true;
    this.elapsedMs = 0;
    this.options.alarm?.setBlinking(true);
    this.requestFlash();
  }

  /**
   * Ask the shell's effect layer for this alarm's named flash, and open its window.
   *
   * A re-pull while the wash is already up does not raise a second one — it extends the window from that pull instead,
   * and does not count again. Two things make that the right shape:
   *
   * - `start()` is reached twice for a *single* pull: the `prank.effect` listener and the dispatcher's bell offer are
   *   two listeners on one publish (`start`'s own docs at `:444-451`, `takeBell` handing over to it at `:439`), and
   *   `triggers` already counts that pair once by watching the not-ringing-to-ringing edge. `flashRequests` uses the
   *   same trick — the wash being up is the edge that has already happened.
   * - A pull that lands inside a wash already at peak is the same visual moment, and the prop lamp behaves the same
   *   way for it: `setBlinking(true)` on a blinking prop is the same instruction, not a new one.
   */
  private requestFlash(): void {
    const port = this.flashPort;
    if (port === null) return;
    if (this.flashing) {
      this.flashElapsedMs = 0;
      return;
    }
    this.flashing = true;
    this.flashElapsedMs = 0;
    this.flashRequests += 1;
    port.show(FIRE_ALARM_FLASH_EFFECT_ID);
  }

  /** Put the wash down. Painting dark is safe to ask for when it is already dark, so `finish` and `dispose` both may. */
  private endFlash(): void {
    const port = this.flashPort;
    this.flashing = false;
    this.flashElapsedMs = 0;
    if (port === null) return;
    port.hide();
  }

  /**
   * Hold the bell for as long as the alarm rings.
   *
   * `@rbr2/audio`'s looping seam is `AudioAdapter.playLoopingCue`, deliberately **not** on the shared `IAudio`:
   * CR-5-4 (`docs/ws5/02_change_requests.md`) proposed adding loop fields to `PlayOptions`, and Architecture closed
   * it with "no — looping cue lifecycle belongs to @rbr2/audio". So the probe is structural, exactly as `boot.ts:709`
   * probes the same adapter with `isMusicBedControls` before touching the beds, and an adapter that is not ours is not
   * a failure: it degrades to one `playCue`, reported.
   */
  private startBell(cue: OfferedLoopingCue, audio: FireAlarmAudioPort): void {
    // One bell per ring: the offer can arrive on a ring the effect listener already opened, and starting a second
    // voice for the same loop would leave one running that nothing owns.
    if (this.bell.handle !== null && this.bell.cueId === cue.cueId) return;
    const playOptions = this.options.bellGain === undefined ? {} : { gain: this.options.bellGain };
    const busOptions = cue.bus === undefined ? {} : { bus: cue.bus };
    if (isLoopingCuePlayer(audio)) {
      // There is no failure branch here on purpose. The adapter's documented answer to a request it cannot honour —
      // no graph yet, unknown bus, missing asset — is an *inert* handle rather than `null` (`audio-adapter.ts:216-219`),
      // and it logs the reason itself. Falling back to a one-shot on a handle that stops nothing would only mean the
      // bell rang twice, so the voice is held and `stopBell` is where it comes back.
      const voice = audio.playLoopingCue(cue.cueId, { ...playOptions, ...busOptions });
      this.bell.handle = voice;
      this.bell.cueId = cue.cueId;
      this.bell.sustained = true;
      return;
    }
    this.bellFallbacks += 1;
    this.report(
      `fire-alarm: this audio adapter has no looping-cue seam — ${cue.cueId} plays one-shot for ` +
        `${(this.durationMs / 1000).toFixed(1)} s of alarm rather than sustaining (CR-5-4 is closed as deferred)`,
    );
    try {
      void audio.playCue(cue.cueId, { ...playOptions, ...busOptions });
      this.bell.cueId = cue.cueId;
    } catch (cause) {
      this.report(
        `fire-alarm: ${cue.cueId} failed to play — ${cause instanceof Error ? cause.message : String(cause)}`,
      );
    }
  }

  /**
   * Advance the ring by `deltaMs` of game time.
   *
   * The shell owns the number and hands zero while the simulation is paused, which is what keeps the ring, the bell,
   * the lamp and PRNK-005's wash in step with a game under a cutscene. Nothing here reads a wall clock — and the flash
   * needs saying, because a 300 ms wash is short enough that a shell reading a real clock would let it expire under a
   * pause the bell is still holding.
   */
  update(deltaMs: number): void {
    if (this.disposed || !this.ringing) return;
    if (!Number.isFinite(deltaMs) || deltaMs <= 0) return;
    this.elapsedMs += deltaMs;
    if (this.flashing) {
      this.flashElapsedMs += deltaMs;
      if (this.flashElapsedMs >= this.flashDurationMs) this.endFlash();
    }
    if (this.elapsedMs < this.durationMs) return;
    this.finish();
  }

  /** Switches everything off without forgetting the alarm ever happened — the boundary `update` reaches. */
  private finish(): void {
    this.ringing = false;
    this.elapsedMs = 0;
    this.options.alarm?.setBlinking(false);
    this.endFlash();
    this.stopBell();
  }

  private stopBell(): void {
    const voice = this.bell.handle;
    this.bell.handle = null;
    if (voice === null) return;
    try {
      voice.stop();
    } catch (cause) {
      this.report(
        `fire-alarm: ${this.bell.cueId ?? "the bell"} would not stop — ` +
          `${cause instanceof Error ? cause.message : String(cause)}`,
      );
    }
  }

  /**
   * Stops the bell and darkens the lamp whatever was mid-ring.
   *
   * The renderer half matters more than it looks: `FireAlarmLamp` hands the prop's real materials back on
   * `setBlinking(false)`, and a shell that tore down without this line would leave a red prop standing in
   * `hallway.north_1` until something else repainted it.
   */
  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.ringing = false;
    this.elapsedMs = 0;
    this.options.alarm?.setBlinking(false);
    this.endFlash();
    this.stopBell();
  }
}

/** Alias, for symmetry with the `subscribe…` factories the rest of `apps/web` uses. */
export const createFireAlarmWiring = (
  options: FireAlarmWiringOptions & { audio?: FireAlarmAudioPort },
): FireAlarmWiring => new FireAlarmWiring(options);

export interface FireAlarmSubscriptionOptions extends FireAlarmWiringOptions {
  /** The boot bus, for `prank.effect`. */
  readonly bus: EventBus;
  /** The audio adapter — the seam is `@rbr2/audio`'s `LoopingCuePlayer`, probed structurally. */
  readonly audio?: FireAlarmAudioPort;
}

export interface FireAlarmSubscription {
  /** The live wiring, so a debug line or a test can read status and drive `start()` directly. */
  readonly wiring: FireAlarmWiring;
  /**
   * Pump the ring timer with game-time ms. Boot passes zero while `cutscene.simulationPaused` holds, which is the
   * same gate the fixed loop closes on — the alarm cannot ring through a cutscene that has ducked the `sfx` strip.
   */
  update(deltaMs: number): void;
  /**
   * The `takeLoopingCue` answer to hand `subscribePrankAudio`: it claims the fire alarm's bell and refuses every
   * other cue, so a future looping prank still plays the way it does today.
   */
  takeLoopingCue(cue: OfferedLoopingCue): boolean;
  /** Detaches the listener, silences the bell and darkens the lamp. */
  dispose(): void;
}

/**
 * Subscribes the fire alarm to its own prank: `prank.effect` for `prank.fire_alarm` rings it for the authored ten
 * seconds, and nothing else passes this way.
 *
 * Why the effect event and not a stage event: `prank.triggered` is published once per prank with a `stage` and no
 * effect detail, and `prank.reacted` names an NPC rather than a beat (`packages/shared/src/events.ts:54-62`), so
 * neither can tell the alarm's bell from a card trick's click. `prank.effect` is the per-effect publish; its payload
 * carries `prankId`, `position` and `noisePriority`, so
 * this filter is on the prank id — sound enough while `fire_alarm.json` ships exactly one effect, and the line to
 * change if that pack grows a second one whose lamp must not ring. The ring's *duration* is not read from the event
 * and it is not read from the pack either: `fire_alarm.json`'s effect stage is the step list `["cue.alarm_ring",
 * "cue.fire_bell_loop", "vfx.steam_burst"]` with no parameters to read, so the length is D-764's authored 10.0 s
 * (`FIRE_ALARM_LAMP_SECONDS`), which a caller may override with `durationMs` and which boot leaves alone.
 *
 * The listener deliberately does not play the bell: that job belongs to whichever listener claims the cue, and the
 * offer in `prank-audio-wiring.ts` is the only place the audio adapter is guaranteed to be reachable with a bus.
 */
export function subscribeFireAlarm(options: FireAlarmSubscriptionOptions): FireAlarmSubscription {
  const wiring = new FireAlarmWiring(options);
  const report = options.report ?? (() => {});
  const offEffect = options.bus.on("prank.effect", (payload) => {
    if (String(payload.prankId) !== FIRE_ALARM_PRANK_ID) return;
    wiring.start();
  });
  return {
    wiring,
    update: (deltaMs: number) => wiring.update(deltaMs),
    takeLoopingCue: (cue: OfferedLoopingCue) => {
      if (String(cue.cueId) !== FIRE_ALARM_BELL_CUE_ID) return false;
      const taken = wiring.takeBell(cue);
      if (!taken) report(`fire-alarm: ${cue.cueId} offered after the alarm was disposed — dropped`);
      return taken;
    },
    dispose: () => {
      offEffect();
      wiring.dispose();
    },
  };
}

