/**
 * The one tuning table for procedural locomotion (ANIM-001, D-751).
 *
 * D-751 (`docs/ws4/00_decisions.md:165-173`): "Amplitudes and frequencies are one tuning table."
 * Every number this row's animation reads is here and nowhere else — `gait.ts` takes the table as a
 * parameter so a test can dial a value and assert the arithmetic instead of restating a constant, and a
 * future art pass changes one object rather than hunting literals through a gait solver.
 *
 * There is no authored walking *animation* to read these from: `06_AUDIO_AND_VISUAL_STYLE.md:151-167`
 * describes how characters should look, not their joint ranges, and `02_CHARACTERS.md` has no gait
 * table. These are programmer defaults chosen to read well at `over_shoulder` framing; art owns them
 * when it picks up the open request **CR-4-7** (`docs/ws4/02_change_requests.md:144-157`), which is the
 * paragraph saying v1 animation is procedural in the first place. The one motion number that *is*
 * authored is the crowd's 1.2 m/s walk speed, and CRWD-001's **F-1** already flags it as a programmer
 * constant — this table assumes it and says so in `fullSwingSpeedMetresPerSecond`.
 *
 * Units: radians, metres, seconds. The sign conventions these names assume are written down once, in
 * `joints.ts`.
 */

import type { GaitPose } from "./gait";

/** The semantic joints a gait drives, named by role; `joints.ts` maps them onto `biped_v1` nodes. */
export type BipedJoint =
  | "hips"
  | "torso"
  | "head"
  | "armUpperL"
  | "armUpperR"
  | "armLowerL"
  | "armLowerR"
  | "legUpperL"
  | "legUpperR"
  | "legLowerL"
  | "legLowerR";

/** `binder.rig` for the rigs committed under `assets/characters/**` — recorded so a rebind has a name to check. */
export const BIPED_V1_RIG_NAME = "biped_v1";

/**
 * `biped_v1` node names, exactly as `assets/characters/roger/roger_binder.json` declares them.
 *
 * This mapping is a fact about the rig, not about gait math, which is why it sits beside the table
 * rather than inside `joints.ts`: a re-export that renames `leg_upper_l` is a change to this object, and
 * `animation.test.ts` asserts it against the committed sidecar.
 */
export const BIPED_V1_JOINT_NODES: Readonly<Record<BipedJoint, string>> = Object.freeze({
  hips: "hips",
  torso: "torso",
  head: "head",
  armUpperL: "arm_upper_l",
  armUpperR: "arm_upper_r",
  armLowerL: "arm_lower_l",
  armLowerR: "arm_lower_r",
  legUpperL: "leg_upper_l",
  legUpperR: "leg_upper_r",
  legLowerL: "leg_lower_l",
  legLowerR: "leg_lower_r",
});

/**
 * The joints whose absence means "this object is not a character" (AD-8).
 *
 * All eleven rather than a representative few: the gait writes every one of them, and a rig missing a
 * hand is a different rig, not a character with an invisible arm. `hips` is in the list even though v1
 * leaves it at rest (AD-10: no hip bob) — its presence is the cheapest proof the chain is rooted where
 * the legs are.
 */
export const BIPED_V1_REQUIRED_JOINTS: readonly BipedJoint[] = Object.freeze(
  Object.keys(BIPED_V1_JOINT_NODES) as BipedJoint[],
);

export interface LocomotionTuning {
  // — timing —
  /** Metres of travel per full gait cycle (both legs once). Sets step *rate*: the phase is distance-driven (AD-1). */
  readonly strideLengthMetres: number;
  /** Frame-time clamp in seconds: a tab that stalls for a second must not teleport a leg through a cycle. */
  readonly maxFrameSeconds: number;

  // — speed to amplitude —
  /** Speed at which the pendulum swing is at full amplitude; below it the swing ramps linearly with speed. */
  readonly fullSwingSpeedMetresPerSecond: number;
  /** Peak thigh swing from the vertical at full amplitude (radians, about 29 degrees). */
  readonly legSwingAmplitudeRad: number;
  /**
   * The band the exit gate (`01_sequence.md:140-141`) asserts a walking leg against, as `[min, max]` of
   * peak thigh pitch. Declared here rather than in the test so "what counts as walking" is one of the
   * tuned numbers, and a retune that leaves the band stale fails a test.
   */
  readonly legSwingBand: readonly [number, number];
  /** Peak knee flex, reached at toe-off (radians). Applied as a backward bend — see `joints.ts`. */
  readonly kneeFlexAmplitudeRad: number;
  /** Arm swing as a fraction of leg swing (arms counter-swing and trail the legs in amplitude). */
  readonly armSwingRatio: number;
  /** Standing elbow bend (radians) — arms are never straight; straight arms read as a mannequin. */
  readonly elbowFlexRad: number;
  /** Extra elbow bend added on the backward arm swing (radians). */
  readonly elbowSwingRad: number;

  // — torso —
  /** Torso pitch per m/s² of forward acceleration; positive acceleration leans the torso forward. */
  readonly torsoLeanPerMetrePerSecondSquared: number;
  readonly torsoLeanMaxRad: number;
  /** Torso roll per rad/s of turn rate; a positive turn rate is a left turn and leans left. */
  readonly torsoTurnLeanPerRadPerSecond: number;
  readonly torsoTurnLeanMaxRad: number;

  // — head (ALIVE-4: "the head tracks the heading") —
  /** Fraction of the heading-versus-body error the head takes up immediately. */
  readonly headLeadRatio: number;
  /** Extra head yaw per rad/s of turn rate, so the head leads the body into a turn. */
  readonly headTurnLeadPerRadPerSecond: number;
  readonly headYawMaxRad: number;
  readonly headPitchMaxRad: number;

  // — idle, which is what a stopped character does instead of freezing —
  /** Below this speed the gait is pure idle. */
  readonly idleBlendIdleSpeed: number;
  /** Above this speed the gait is pure walk; between them the two cross-fade. */
  readonly idleBlendWalkSpeed: number;
  readonly idleBreathHz: number;
  /** Torso pitch amplitude of one breath (radians) — small enough to read as breathing, not bowing. */
  readonly idleBreathPitchRad: number;
  readonly idleArmSwayRad: number;
  readonly idleHeadDriftHz: number;
  readonly idleHeadDriftRad: number;

  // — smoothing, because the pose stream is a 60 Hz sample of a noisy world —
  readonly speedTauSeconds: number;
  readonly accelerationTauSeconds: number;
  readonly turnTauSeconds: number;
  /** Time constant on the idle→walk cross-fade itself, so a first step eases in instead of snapping. */
  readonly gaitBlendTauSeconds: number;

  // — shape ratios, which are tuning and not arithmetic (see `stepGait`) —
  /** How much of the torso's turn-roll the head counter-pitches with, as a fraction. */
  readonly headPitchFromTurnRatio: number;
  /** Phase offset of the idle arm sway against the breath, so arms and chest are not in lockstep. */
  readonly idleArmPhaseOffsetRad: number;

  // — stance (PLY-007: what a held `crouch` key bends the body to) —
  /**
   * The authored crouch pose, in the same eleven-joint shape {@link stepGait} returns.
   *
   * These are `apps/character-designer/src/preview.ts`'s `crouch` still — the one `DSGN-003`'s turntable has
   * been showing since — ported joint for joint rather than re-authored, because that pose was already drawn
   * to read as a crouch in a still frame, and a second crouch in the repo is two crouches to keep in
   * agreement. Deep flexion is the point: a stance has to read with the body **not moving at all**, which is
   * exactly the case the speed-keyed terms above are blind to (idle and crouch are both speed 0).
   *
   * Expressed in joint angles only, because that is all `CharacterJointRig.applyPose` can write: the pelvis
   * does not descend, so "down low" is hips pitched forward, knees folded and torso hinged over them. All
   * eleven joints are named because `applyPose` skips a joint a pose omits, and a blend that skipped one
   * would leave that bone holding whatever the last gait frame wrote to it.
   */
  readonly crouchPose: GaitPose;
  /**
   * Time constant on the stand↔crouch blend: a keypress eases into the bend instead of snapping, and a
   * release does not pop upright. Longer than `gaitBlendTauSeconds` on purpose — taking a stance is a
   * decision, a footstep is not.
   */
  readonly crouchBlendTauSeconds: number;
}

/**
 * The shipped table; `animation.test.ts` V-1/V-3/V-4 read the band, the idle amplitudes and the clamps
 * from here rather than repeating them.
 *
 * The three numbers that matter most on screen: a 1.4 m stride puts the authored crowd speed (1.2 m/s)
 * at 0.86 cycles/s — about 1.7 steps/s, which is a walk and not a march; full swing at 1.6 m/s means a
 * hallway student swings roughly 75% of peak, so the crowd never looks sprinty; and the turn clamp of
 * 0.18 rad (about 10 degrees) is reachable inside `01_sequence.md:142`'s 90-degrees-in-0.2-s turn
 * (7.85 rad/s × 0.05 = 0.39, clamped), which is what makes the gate's "lean of the tuned sign" visible
 * rather than theoretical.
 */
export const LOCOMOTION_TUNING: LocomotionTuning = Object.freeze({
  strideLengthMetres: 1.4,
  maxFrameSeconds: 0.1,

  fullSwingSpeedMetresPerSecond: 1.6,
  legSwingAmplitudeRad: 0.5,
  legSwingBand: Object.freeze([0.18, 0.5]) as readonly [number, number],
  kneeFlexAmplitudeRad: 0.65,
  armSwingRatio: 0.6,
  elbowFlexRad: 0.25,
  elbowSwingRad: 0.15,

  torsoLeanPerMetrePerSecondSquared: 0.02,
  torsoLeanMaxRad: 0.12,
  torsoTurnLeanPerRadPerSecond: 0.05,
  torsoTurnLeanMaxRad: 0.18,

  headLeadRatio: 0.6,
  headTurnLeadPerRadPerSecond: 0.25,
  headYawMaxRad: 0.7,
  headPitchMaxRad: 0.3,

  idleBlendIdleSpeed: 0.08,
  idleBlendWalkSpeed: 0.4,
  idleBreathHz: 0.25,
  idleBreathPitchRad: 0.035,
  idleArmSwayRad: 0.05,
  idleHeadDriftHz: 0.11,
  idleHeadDriftRad: 0.06,

  speedTauSeconds: 0.08,
  accelerationTauSeconds: 0.12,
  turnTauSeconds: 0.15,
  gaitBlendTauSeconds: 0.12,

  headPitchFromTurnRatio: 0.35,
  idleArmPhaseOffsetRad: 0.7,
  // PLY-007: `apps/character-designer/src/preview.ts`'s authored `crouch` still, joint for joint (radians;
  // signs per `joints.ts` — pitch forward, so a negative shin is a knee folding backward). Both legs take
  // the same angle: a held stance is symmetrical, unlike a stride.
  crouchPose: Object.freeze({
    hips: Object.freeze({ pitch: 0.1, yaw: 0, roll: 0 }),
    torso: Object.freeze({ pitch: 0.5, yaw: 0, roll: 0 }),
    head: Object.freeze({ pitch: -0.4, yaw: 0, roll: 0 }),
    armUpperL: Object.freeze({ pitch: 0.3, yaw: 0, roll: 0 }),
    armUpperR: Object.freeze({ pitch: 0.3, yaw: 0, roll: 0 }),
    armLowerL: Object.freeze({ pitch: 0.7, yaw: 0, roll: 0 }),
    armLowerR: Object.freeze({ pitch: 0.7, yaw: 0, roll: 0 }),
    legUpperL: Object.freeze({ pitch: 0.95, yaw: 0, roll: 0 }),
    legUpperR: Object.freeze({ pitch: 0.95, yaw: 0, roll: 0 }),
    legLowerL: Object.freeze({ pitch: -1.3, yaw: 0, roll: 0 }),
    legLowerR: Object.freeze({ pitch: -1.3, yaw: 0, roll: 0 }),
  }),
  crouchBlendTauSeconds: 0.18,
});

