/**
 * Procedural locomotion: motion estimated from the pose stream, and the gait it plays (ANIM-001).
 *
 * D-751 (`docs/ws4/00_decisions.md:167-173`): "rotates the binder's nodes from the motion the pose
 * already carries: leg swing and counter-swing from planar speed, torso pitch from acceleration and turn
 * rate, head yaw from the delta between heading and camera for the player and between heading and gaze
 * target for NPCs, arm swing opposite the legs." ALIVE-4 (`docs/ws4/README.md:35`) puts it plainly:
 * "legs swing from the speed actually travelled, the torso leans into the turn, the head tracks the
 * heading". Both are satisfied here, with no clip, no mixer and no `three` import — the same reason
 * `pose-buffer.ts` stays Three-free: the maths is asserted in `node`, and owning scene objects is
 * `joints.ts`'s job.
 *
 * Two rules the exit gate (`01_sequence.md:140-143`) exists to keep:
 *  - **nothing divides by speed.** The gait phase advances by `2π · distance / stride` (AD-1), so a
 *    character at rest freezes its phase instead of producing `NaN` out of `0/0`, and speed enters only
 *    as an amplitude scale, which is safe at zero.
 *  - **angles are absolute, never accumulated.** `stepGait` derives a pose from state and never reads a
 *    node, and the walk phase — the only accumulator — is wrapped into `[0, 2π)` every frame.
 *
 * `ANIM-002` added the third thing a gait needs on top of those two: *which gait*. A walk, a run and a crouch
 * are one integrator read against four rows of `tuning.bands` (`GaitBand`), selected by the speed actually
 * travelled and the stance actually told — `gaitBandOf` picks the row, `state.runBlend` and `state.stanceBlend`
 * cross-fade between rows inside the phase integrator, and nothing about that swaps a cycle or imports a clip.
 *
 * The sign conventions are the ones written down in `joints.ts` (pitch forward, yaw left, roll left), and
 * every constant comes from `tuning.ts`: the numbers in this file are `π`, `2π` and the geometry of one
 * cycle.
 */

import type { CharacterStance, Quaternion, Vector3 } from "@rbr2/shared";

import {
  LOCOMOTION_TUNING,
  type BipedJoint,
  type GaitBand,
  type LocomotionTuning,
} from "./tuning";

/** One full turn, in radians. */
const TAU = Math.PI * 2;

/**
 * Planar travel below this counts as "no movement", so the travel heading is held rather than recomputed
 * from a direction that is mostly float noise. An epsilon on a *distance*, not a speed threshold: the
 * idle/walk decision is `gaitBlendOf`'s, made against tuned numbers.
 */
const MIN_TRAVEL_METRES = 1e-4;

/** One joint's semantic angles — see `joints.ts` for what each axis means and which way is positive. */
export interface JointAngles {
  readonly pitch: number;
  readonly yaw: number;
  readonly roll: number;
}

/** The whole pose: every joint the gait drives, keyed by semantic role, in semantic angles. */
export type GaitPose = Readonly<Record<BipedJoint, JointAngles>>;

/** What one character's pose stream says happened since the last frame. */
export interface MotionEstimate {
  readonly speedMetresPerSecond: number;
  readonly accelerationMetresPerSecondSquared: number;
  /** Rate of change of the *travel* heading; positive is a left turn (toward the body's +X). */
  readonly turnRateRadiansPerSecond: number;
  /** Heading of the planar displacement, held while stationary; `atan2(dx, dz)`, like `game-core`'s `facing()`. */
  readonly travelHeadingRadians: number;
  /** Heading the entity's own rotation points its +Z at. */
  readonly bodyHeadingRadians: number;
  /** Planar distance covered this frame — this is what advances the gait phase. */
  readonly travelledMetres: number;
}

function zero(): JointAngles {
  return { pitch: 0, yaw: 0, roll: 0 };
}

/** A pose with every joint at zero, which `CharacterJointRig` writes as "back to rest". */
export function restPose(): GaitPose {
  return {
    hips: zero(),
    torso: zero(),
    head: zero(),
    armUpperL: zero(),
    armUpperR: zero(),
    armLowerL: zero(),
    armLowerR: zero(),
    legUpperL: zero(),
    legUpperR: zero(),
    legLowerL: zero(),
    legLowerR: zero(),
  };
}

function finite(value: number): boolean {
  return Number.isFinite(value);
}

function clamp01(value: number): number {
  if (!finite(value)) return 0;
  return value < 0 ? 0 : value > 1 ? 1 : value;
}

function clampMagnitude(value: number, max: number): number {
  if (!finite(value)) return 0;
  return value < -max ? -max : value > max ? max : value;
}

/** Wrap into `(-π, π]`, so a 350° turn measures as −10° rather than as 350°. */
export function wrapRadians(angle: number): number {
  if (!finite(angle)) return 0;
  const wrapped = ((angle % TAU) + TAU) % TAU;
  return wrapped > Math.PI ? wrapped - TAU : wrapped;
}

/** Wrap a gait phase into `[0, 2π)` so the accumulator cannot run to infinity over a long session. */
export function wrapPhase(phase: number): number {
  if (!finite(phase)) return 0;
  return ((phase % TAU) + TAU) % TAU;
}

/**
 * Which way the entity points, in the plane: its local **+Z** projected onto x/z, read with `atan2(x, z)`.
 *
 * +Z is the body's front because `assets/characters/roger/roger_body_base.glb` puts `attach_apron` at
 * `z +0.18` and `attach_backpack` at `z −0.23`; `atan2(x, z)` is the convention `game-core`'s `facing()`
 * already uses to turn a direction into a yaw, so a body `CRWD-001`'s route follower turned to face its
 * next waypoint measures as facing that waypoint here, with no per-rig correction.
 */
export function bodyHeadingOf(rotation: Quaternion): number {
  const { x, y, z, w } = rotation;
  if (!finite(x) || !finite(y) || !finite(z) || !finite(w)) return 0;
  // q · (0,0,1) — the third column of the rotation matrix, projected onto the plane.
  return Math.atan2(2 * (x * z + w * y), 1 - 2 * (x * x + y * y));
}

/**
 * 0 = pure idle, 1 = pure walk, ramped across the tuned window.
 *
 * A linear ramp rather than a smoothstep: at the hallway's speeds the difference is one frame of blend,
 * and a linear ramp lets the V-3 decay test name the exact crossover.
 */
export function gaitBlendOf(
  speedMetresPerSecond: number,
  tuning: LocomotionTuning = LOCOMOTION_TUNING,
): number {
  const span = tuning.idleBlendWalkSpeed - tuning.idleBlendIdleSpeed;
  if (span <= 0) return speedMetresPerSecond >= tuning.idleBlendWalkSpeed ? 1 : 0;
  return clamp01((speedMetresPerSecond - tuning.idleBlendIdleSpeed) / span);
}

/**
 * Which band of the gait table a body is animated from (`ANIM-002`, ALIVE-7, D-759) — the row that supplies
 * this frame's stride, swing and pitches. A running body is the same integrator with a longer stride, not a
 * second animation set.
 *
 * Three rules, in this order, and the order is the point:
 *  - **the stance outranks the speed.** A crouch is *told* and a speed is *guessed* from the pose stream, and
 *    PLY-007's S-4 is exactly the case where the guess is wrong: a knockback slides a bent body along and the
 *    estimator reports a walk. Posture wins over the estimate, every frame.
 *  - **a stopped body is idle, whatever the band it is leaving.** The threshold is `idleBlendIdleSpeed`, the
 *    same tuned number `gaitBlendOf` ramps on, so the two speed-keyed mechanisms can never disagree about when
 *    a character has stopped moving.
 *  - **the run boundary has a window, and the body's own history picks a row inside it.** Between
 *    `runBandExitSpeedMetresPerSecond` and `runBandEnterSpeedMetresPerSecond` a body keeps the band it had;
 *    without that, a speed that hovered there would flip the stride every frame and pump the whole silhouette
 *    at the frame rate. `wasRunning` is the caller's previous band — per character, never a latch shared
 *    between two of them.
 */
export function gaitBandOf(
  speedMetresPerSecond: number,
  stance: CharacterStance = "stand",
  wasRunning = false,
  tuning: LocomotionTuning = LOCOMOTION_TUNING,
): GaitBand {
  if (stance === "crouch") return "crouch";
  if (!finite(speedMetresPerSecond) || speedMetresPerSecond < tuning.idleBlendIdleSpeed) return "idle";
  if (speedMetresPerSecond >= tuning.runBandEnterSpeedMetresPerSecond) return "run";
  if (wasRunning && speedMetresPerSecond > tuning.runBandExitSpeedMetresPerSecond) return "run";
  return "walk";
}

/**
 * One frame's step towards a target, clamped so a hand-edited tuning row cannot overshoot the row it is
 * heading for. Distinct from `smoothTowards`: this is a plain mix of two tuning rows, and the ease is applied
 * to the *mix coefficient* by the caller, not to the number coming out of it.
 */
function mixToward(from: number, to: number, amount: number): number {
  if (!(amount > 0)) return from;
  return from + (to - from) * (amount > 1 ? 1 : amount);
}

/** Time-based exponential smoothing: frame-rate independent, and it never overshoots its target. */
function smoothTowards(current: number, target: number, tauSeconds: number, dt: number): number {
  if (!finite(target)) return finite(current) ? current : 0;
  if (dt <= 0) return current;
  if (tauSeconds <= 0) return target;
  return current + (target - current) * (1 - Math.exp(-dt / tauSeconds));
}

/**
 * Pose stream in, motion out — one per character instance (AD-5).
 *
 * The first usable sample only seeds: a character nobody has seen before has no previous position, and
 * pretending otherwise would read a spawn at a waypoint as a several-metre jump and play one sprint cycle
 * for a frame. Acceleration is the derivative of the *smoothed* speed rather than of the raw one, which is
 * what stops a single jittery pose from flicking the torso; turn rate is the wrapped change of the travel
 * heading, and the heading is held while the character is stationary so coming to a stop never reads as a
 * turn.
 */
export class LocomotionEstimator {
  private readonly tuning: LocomotionTuning;
  private previousX: number | null = null;
  private previousZ: number | null = null;
  private travelHeading = 0;
  private speed = 0;
  private previousSpeed = 0;
  private acceleration = 0;
  private turnRate = 0;
  private seeded = false;

  constructor(tuning: LocomotionTuning = LOCOMOTION_TUNING) {
    this.tuning = tuning;
  }

  /**
   * Fold one sampled world transform in and report the motion it implies.
   *
   * `dt` is seconds since the previous call. A non-positive or non-finite `dt` — a first frame, a clock
   * that went backwards, a caller that placed the same node twice in one frame — advances nothing and
   * returns the last estimate with the new body heading attached, which is the honest answer to "what
   * happened since the last time you were asked, in zero seconds".
   */
  observe(position: Vector3, rotation: Quaternion, dt: number): MotionEstimate {
    const bodyHeading = bodyHeadingOf(rotation);
    if (
      dt <= 0 ||
      !finite(dt) ||
      !finite(position.x) ||
      !finite(position.y) ||
      !finite(position.z)
    ) {
      return this.estimate(bodyHeading, 0);
    }

    if (!this.seeded || this.previousX === null || this.previousZ === null) {
      this.previousX = position.x;
      this.previousZ = position.z;
      this.travelHeading = bodyHeading;
      this.speed = 0;
      this.previousSpeed = 0;
      this.acceleration = 0;
      this.turnRate = 0;
      this.seeded = true;
      return this.estimate(bodyHeading, 0);
    }

    const dx = position.x - this.previousX;
    const dz = position.z - this.previousZ;
    this.previousX = position.x;
    this.previousZ = position.z;
    const travelled = Math.hypot(dx, dz);
    const instantSpeed = travelled / dt;

    const heading = travelled > MIN_TRAVEL_METRES ? Math.atan2(dx, dz) : this.travelHeading;
    const instantTurn = wrapRadians(heading - this.travelHeading) / dt;
    this.travelHeading = heading;

    this.speed = smoothTowards(this.speed, instantSpeed, this.tuning.speedTauSeconds, dt);
    const instantAcceleration = (this.speed - this.previousSpeed) / dt;
    this.previousSpeed = this.speed;
    this.acceleration = smoothTowards(
      this.acceleration,
      instantAcceleration,
      this.tuning.accelerationTauSeconds,
      dt,
    );
    this.turnRate = smoothTowards(this.turnRate, instantTurn, this.tuning.turnTauSeconds, dt);

    return this.estimate(bodyHeading, travelled);
  }

  /** Drop the pose history without touching the smoothed values, so the next sample re-seeds. */
  reset(): void {
    this.seeded = false;
    this.previousX = null;
    this.previousZ = null;
    this.speed = 0;
    this.previousSpeed = 0;
    this.acceleration = 0;
    this.turnRate = 0;
  }

  private estimate(bodyHeading: number, travelledMetres: number): MotionEstimate {
    return {
      speedMetresPerSecond: this.speed,
      accelerationMetresPerSecondSquared: this.acceleration,
      turnRateRadiansPerSecond: this.turnRate,
      travelHeadingRadians: this.travelHeading,
      bodyHeadingRadians: bodyHeading,
      travelledMetres,
    };
  }
}


/**
 * The state one character carries between frames: the two phases and the idle/walk blend.
 *
 * Deliberately a plain object rather than a class - `CharacterLocomotion` owns one per instance and a
 * test constructs one directly, and nothing here needs invariants a constructor would have to police.
 */
export interface GaitState {
  /** Walk cycle phase in `[0, 2PI)`; advances with distance travelled (AD-1). */
  walkPhase: number;
  /** Idle cycle phase in `[0, 2PI)`; advances with time, so a stopped character keeps breathing. */
  idlePhase: number;
  /**
   * Second-breath cycle phase in `[0, 2PI)` (`ANIM-002` D-759); advances with time at `idleSecondBreathHz`.
   * Its own accumulator, not a multiple of `idlePhase`, so the two idle rhythms never lock into step.
   */
  idleSecondPhase: number;
  /** Smoothed idle-to-walk blend, so a character does not snap into a stride on its first step. */
  blend: number;
  /**
   * Smoothed stand-to-crouch blend in `[0, 1]` (`PLY-007`), driven by the caller's stance and nothing else.
   *
   * Not derivable from the other three: a crouched body and an idle body are both speed 0, so the estimator
   * cannot tell them apart and no phase or blend in this object can either. That is why the stance arrives
   * as an argument to {@link stepGait} and only its *easing* is stored here.
   */
  stanceBlend: number;
  /**
   * The band of the gait table this character is currently animated from (`ANIM-002`).
   *
   * Only here because the run boundary is a window rather than a line: the frame that has to decide whether
   * 2.2 m/s is a fast walk or a slow run needs to know which side of that window the character was on last
   * frame. It lives per instance for the same reason `walkPhase` does — two characters crossing the boundary
   * in opposite directions must not see each other's answer.
   */
  band: GaitBand;
  /**
   * Smoothed walk-to-run blend in `[0, 1]`, eased on `bandBlendTauSeconds` towards `band === "run"`.
   *
   * The band is a decision and this is the cross-fade, so a switch of rows eases the silhouette across instead
   * of changing the stride length under a cycle that is already running. `stanceBlend` has the same job for
   * the crouch row; `blend` is ANIM-001's and mixes stride against idle, which is a different question.
   */
  runBlend: number;
}

/** A fresh state: both phases at zero, fully idle, standing, in the idle band at the walk stride. */
export function createGaitState(): GaitState {
  return {
    walkPhase: 0,
    idlePhase: 0,
    idleSecondPhase: 0,
    blend: 0,
    stanceBlend: 0,
    band: "idle",
    runBlend: 0,
  };
}

/**
 * Advance one character's gait and return the pose it should hold this frame.
 *
 * The shape of the calculation, and why each piece is where it is:
 *
 *  - **Phase.** `walkPhase += 2PI * travelled / stride`, where `stride` is this frame's stride *row* — see the
 *    band note below. Distance-driven, so the step rate follows the speed and the amplitude does not have to
 *    (AD-1). `travelled` is a plain sum of planar distances, so a stationary character adds zero and the phase
 *    simply does not move - there is no division by speed anywhere in this function, which is the whole of the
 *    NaN-at-zero-speed clause.
 *  - **Bands** (`ANIM-002` / D-759 / ALIVE-7) pick which row of the tuning table the stride, the swing and the
 *    two pitches come from, by the speed actually travelled and the stance actually told. A run is the same
 *    integrator with a longer stride and a bigger swing, not a second gait: `gaitBandOf` chooses a row,
 *    `state.runBlend` cross-fades to it on `bandBlendTauSeconds`, and because the cross-fade happens *here*,
 *    inside the phase integrator, a band change never drops or rewinds the cycle already in progress - every
 *    stride in the table is positive, so the phase advance keeps the sign of the metres travelled.
 *  - **Swing.** Thighs are `sin(phase)` and `sin(phase + PI)` - opposite legs at opposite phases, which
 *    is ALIVE-4's "counter-swing" - scaled by the speed ramp. The knee is a rectified half-cycle of the
 *    same wave, so it bends only on the leg that is behind it and only backwards, which is all a rigid rig
 *    with no IK can honestly do.
 *  - **Arms** are the legs' `sin` at the opposite phase times `armSwingRatio`, which is the "arm swing
 *    opposite the legs" clause, and they carry the standing elbow bend so the arms are never dead straight.
 *  - **Torso** pitch comes from acceleration and roll from turn rate, each clamped: leaning is a *response
 *    to change*, not a function of speed, so a character at constant cruise walks more upright than one
 *    speeding up, which is what ALIVE-4's "the torso leans into the turn" is asking for.
 *  - **Head** yaw is the heading error plus turn lead (AD-9): the head turns toward where the body is
 *    going and leads it into a turn, then clamps so a hard turn gives a looking-over-the-shoulder pose
 *    rather than a head that has spun round.
 *  - **Idle** is breathing plus a slow head drift, always computed, then mixed by `blend`. Mixing rather
 *    than switching means the crossover has no discontinuity to hide, and the V-3 test asserts the walk
 *    terms vanish at speed 0 while the breath does not. There are two breaths, not one sine: the torso at
 *    `idleBreathHz` and, since `ANIM-002`'s D-759 clause that a stopped crowd must not be "frozen in one
 *    sine", a slower pelvis at `idleSecondBreathHz`, gated by `1 - blend` exactly as the head drift is.
 */
export function stepGait(
  state: GaitState,
  motion: MotionEstimate,
  dt: number,
  tuning: LocomotionTuning = LOCOMOTION_TUNING,
  stance: CharacterStance = "stand",
): GaitPose {
  const step = dt > 0 && finite(dt) ? dt : 0;

  state.idlePhase = wrapPhase(state.idlePhase + TAU * tuning.idleBreathHz * step);
  state.blend = smoothTowards(
    state.blend,
    gaitBlendOf(motion.speedMetresPerSecond, tuning),
    tuning.gaitBlendTauSeconds,
    step,
  );
  // PLY-007: the stance eases toward whatever the caller says the body is doing, on its own time constant,
  // and it is the only term here that does not read `motion`. It has to be that way — a held crouch and a
  // stopped walk hand the estimator the same zero speed and zero travel, so posture is not recoverable from
  // the pose stream and can only be *told* to the gait. Everything downstream is a mix against this number.
  state.stanceBlend = smoothTowards(
    state.stanceBlend,
    stance === "crouch" ? 1 : 0,
    tuning.crouchBlendTauSeconds,
    step,
  );
  // ANIM-002 BD-2/BD-3: which row of the band table this body is animated from, and BD-4: how far across to
  // it this frame's silhouette has eased. `state.band` is the hysteresis memory, and it is per character for
  // the same reason the phase is — two bodies crossing the run boundary in opposite directions must not see
  // each other's answer. The stance is inside `gaitBandOf`, not beside it, because posture outranks estimate.
  state.band = gaitBandOf(motion.speedMetresPerSecond, stance, state.band === "run", tuning);
  state.runBlend = smoothTowards(
    state.runBlend,
    state.band === "run" ? 1 : 0,
    tuning.bandBlendTauSeconds,
    step,
  );

  // The band resolves to a stride length *before* the phase is integrated, because in a distance-driven gait
  // the stride is what a metre is worth (AD-1). Mixing it here rather than swapping it between rows is what
  // lets a body change band mid-cycle without dropping or rewinding part of that cycle: what reaches the
  // integrator is always one of the table's strides or a mix between two of them, so it is always positive, so
  // the phase advance keeps the sign of the metres travelled however the band moved (gate A-5). The
  // `stanceBlend` half gives the crouch row the same treatment PLY-007 already gives the posture, which is why
  // a crouched body's stride eases in step with its bend.
  const walkBand = tuning.bands.walk;
  const runBand = tuning.bands.run;
  const crouchBand = tuning.bands.crouch;
  const strideLengthMetres = mixToward(
    mixToward(walkBand.strideLengthMetres, runBand.strideLengthMetres, state.runBlend),
    crouchBand.strideLengthMetres,
    state.stanceBlend,
  );
  state.walkPhase = wrapPhase(state.walkPhase + (TAU * motion.travelledMetres) / strideLengthMetres);

  const swing = Math.min(1, motion.speedMetresPerSecond / tuning.fullSwingSpeedMetresPerSecond);
  // The shape terms ride the same two blends one frame later. At the walk row every one of them is the number
  // ANIM-001 shipped with — gate A-0 pins `bands.walk` to the flat table, gate A-8 checks the pose that comes
  // out of the mix is identical to the pose that used to come out of the flat table.
  const legSwingRad = mixToward(
    mixToward(walkBand.legSwingAmplitudeRad, runBand.legSwingAmplitudeRad, state.runBlend),
    crouchBand.legSwingAmplitudeRad,
    state.stanceBlend,
  );
  const kneeFlexRad = mixToward(
    mixToward(walkBand.kneeFlexAmplitudeRad, runBand.kneeFlexAmplitudeRad, state.runBlend),
    crouchBand.kneeFlexAmplitudeRad,
    state.stanceBlend,
  );
  const armRatio = mixToward(
    mixToward(walkBand.armSwingRatio, runBand.armSwingRatio, state.runBlend),
    crouchBand.armSwingRatio,
    state.stanceBlend,
  );
  // ALIVE-7's "hip height per band" and "forward lean", both of which this rig can only express as pitches —
  // see `GaitBandTuning.hipPitchRad` and ANIM-002's finding F-1. Both are gated by `walk` below, so a body
  // that has stopped does not hold a run's lean over a breath.
  const hipPitchRad = mixToward(
    mixToward(walkBand.hipPitchRad, runBand.hipPitchRad, state.runBlend),
    crouchBand.hipPitchRad,
    state.stanceBlend,
  );
  const cruiseLeanRad = mixToward(
    mixToward(walkBand.forwardLeanRad, runBand.forwardLeanRad, state.runBlend),
    crouchBand.forwardLeanRad,
    state.stanceBlend,
  );
  const legAmplitude = legSwingRad * swing;
  const armAmplitude = legSwingRad * armRatio * swing;
  const walk = state.blend;

  const thighL = Math.sin(state.walkPhase) * legAmplitude;
  const thighR = Math.sin(state.walkPhase + Math.PI) * legAmplitude;
  // Knee bends backwards, hardest when the leg is behind it - hence half a cycle of the *opposite* thigh. The
  // amplitude comes from the active band, not the flat table (ANIM-002 BD-1): a run snaps the knee up, a crouch
  // keeps it already folded so the swing barely moves it. The clamp stays in the pose below, so no band can
  // make a knee bend forwards.
  const kneeL = Math.max(0, -Math.sin(state.walkPhase)) * kneeFlexRad * swing;
  const kneeR = Math.max(0, -Math.sin(state.walkPhase + Math.PI)) * kneeFlexRad * swing;

  const armL = Math.sin(state.walkPhase + Math.PI) * armAmplitude;
  const armR = Math.sin(state.walkPhase) * armAmplitude;

  const breath = Math.sin(state.idlePhase) * tuning.idleBreathPitchRad;
  // D-759: one sine is what makes a stopped crowd read as frozen rather than resting. The second breath runs on
  // its own accumulator at `idleSecondBreathHz` — 2.5× slower than the torso's — and lands on the pelvis rather
  // than the torso, which is also why ANIM-001's V-3 clause that the idle torso stays inside
  // `idleBreathPitchRad` still passes.
  state.idleSecondPhase = wrapPhase(state.idleSecondPhase + TAU * tuning.idleSecondBreathHz * step);
  const secondBreath = Math.sin(state.idleSecondPhase) * tuning.idleSecondBreathPitchRad;
  const idleArm = Math.sin(state.idlePhase + tuning.idleArmPhaseOffsetRad) * tuning.idleArmSwayRad;
  const headDrift =
    Math.sin(state.idlePhase * (tuning.idleHeadDriftHz / tuning.idleBreathHz)) * tuning.idleHeadDriftRad;

  const lean = clampMagnitude(
    motion.accelerationMetresPerSecondSquared * tuning.torsoLeanPerMetrePerSecondSquared,
    tuning.torsoLeanMaxRad,
  );
  const turnLean = clampMagnitude(
    motion.turnRateRadiansPerSecond * tuning.torsoTurnLeanPerRadPerSecond,
    tuning.torsoTurnLeanMaxRad,
  );
  const headYaw = clampMagnitude(
    wrapRadians(motion.travelHeadingRadians - motion.bodyHeadingRadians) * tuning.headLeadRatio +
      motion.turnRateRadiansPerSecond * tuning.headTurnLeadPerRadPerSecond,
    tuning.headYawMaxRad,
  );
  // The head counter-rolls a fraction of the torso, or the torso would lean out from under it.
  const headPitch = clampMagnitude(
    -turnLean * tuning.headPitchFromTurnRatio,
    tuning.headPitchMaxRad,
  );

  // The stride the speed and phase imply, before the stance is mixed over it — named so the mix below reads
  // as what it is: two poses and one number.
  const stride: GaitPose = {
    hips: {
      // ALIVE-7's "hip height per band", expressed as the pelvis pitch this rig actually has (finding F-1) —
      // never a vertical offset, which WS4's AD-10 reserves for the stride itself. Both terms are gated by
      // `walk`, in opposite directions: the band's tilt is a term for a body that is travelling, so a stopped
      // runner does not keep its lean over a breath, and D-759's second breath is an idle term, so it lives
      // under the same `1 - walk` gate as the head drift and the idle arm sway. Gate A-2's "a walking pelvis
      // still reads zero" is that second half.
      pitch: hipPitchRad * walk + secondBreath * (1 - walk),
      yaw: 0,
      roll: 0,
    },
    torso: {
      // `lean` is what this frame's acceleration says, `cruiseLeanRad` is what the band's speed says; both are
      // zero at the walk row, so this is the exact expression ANIM-001 shipped until a body starts to run.
      pitch: (lean + cruiseLeanRad) * walk + breath,
      yaw: 0,
      roll: turnLean * walk,
    },
    head: {
      pitch: headPitch * walk,
      yaw: headYaw * walk + headDrift * (1 - walk),
      roll: 0,
    },
    armUpperL: {
      pitch: armL * walk + idleArm * (1 - walk),
      yaw: 0,
      roll: 0,
    },
    armUpperR: {
      pitch: armR * walk - idleArm * (1 - walk),
      yaw: 0,
      roll: 0,
    },
    armLowerL: {
      // Positive is forward, so the standing bend puts the forearm in front of the elbow, and the extra
      // flex lands on the arm that is swinging backward - which is where a walking elbow bends to.
      pitch: tuning.elbowFlexRad + Math.max(0, -armL) * tuning.elbowSwingRad,
      yaw: 0,
      roll: 0,
    },
    armLowerR: {
      pitch: tuning.elbowFlexRad + Math.max(0, -armR) * tuning.elbowSwingRad,
      yaw: 0,
      roll: 0,
    },
    legUpperL: {
      pitch: thighL * walk,
      yaw: 0,
      roll: 0,
    },
    legUpperR: {
      pitch: thighR * walk,
      yaw: 0,
      roll: 0,
    },
    legLowerL: {
      pitch: -kneeL * walk,
      yaw: 0,
      roll: 0,
    },
    legLowerR: {
      pitch: -kneeR * walk,
      yaw: 0,
      roll: 0,
    },
  };

  return towardsCrouch(stride, tuning, state.stanceBlend);
}

/**
 * Mixes a stride pose onto the authored crouch pose by the stance blend (`PLY-007`).
 *
 * A plain per-joint lerp over all eleven joints rather than a per-joint table of which bones a crouch
 * touches: `tuning.crouchPose` names every joint the gait writes, so there is nothing to omit, and a stance
 * that folded the legs and left the torso standing upright over them is precisely the unreadable pose this
 * is meant to replace. At blend `0` the stride is returned untouched — the identity case every ANIM-001
 * assertion about walking and idling depends on, and the reason an entity that never mentions a stance is
 * drawn exactly as it was before this packet.
 *
 * Returns a fresh object every call; the caller hands it straight to `CharacterJointRig.applyPose`, which
 * reads it and keeps no reference.
 */
function towardsCrouch(stride: GaitPose, tuning: LocomotionTuning, blend: number): GaitPose {
  if (!(blend > 0)) return stride;
  const amount = blend > 1 ? 1 : blend;
  const target: Partial<Record<BipedJoint, JointAngles>> = tuning.crouchPose;
  const blended = {} as Record<BipedJoint, JointAngles>;
  for (const joint of Object.keys(stride) as BipedJoint[]) {
    const from = stride[joint];
    const to = target[joint];
    // A pose from a hand-dialled tuning table that names fewer joints than the gait does leaves that joint on
    // the stride rather than inventing an angle for it: the missing term is the test's mistake, and the
    // honest answer is the pose the gait would have held anyway.
    if (to === undefined) {
      blended[joint] = from;
      continue;
    }
    blended[joint] = {
      pitch: from.pitch + (to.pitch - from.pitch) * amount,
      yaw: from.yaw + (to.yaw - from.yaw) * amount,
      roll: from.roll + (to.roll - from.roll) * amount,
    };
  }
  return blended;
}
