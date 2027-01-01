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

/** Which of the tuned speed bands a body is animated in — the row of the table its silhouette comes from. */
export type GaitBand = "idle" | "walk" | "run" | "crouch";

/**
 * One band's silhouette, as ALIVE-7 lists it: stride, cadence (stride length is what sets cadence in a
 * distance-driven integrator — AD-1 divides travelled metres by the stride to advance phase, so cadence is
 * `speed / strideLengthMetres` and is *measured*, never divided by speed), swing amplitude, and the two
 * pitches that stand in for hip height and forward lean.
 *
 * `hipPitchRad` pitches the pelvis forward over the stride. It is the honest version of ALIVE-7's "hip height
 * per band": `hips` is one of the eleven joint *angles*, `joints.ts` can only write `rest · Δ` rotations, and
 * WS4 AD-10 bans the vertical pelvis offset a real dropped pelvis would need — see ANIM-002's F-1.
 *
 * `amplitudeRange` and `cadenceRange` are the "documented ranges" the exit gate (`docs/ws5/01_sequence.md:104`)
 * measures the band against, and `cadenceSampleSpeedMetresPerSecond` is the speed each cadence range is quoted
 * at. They live next to the numbers they describe rather than in the test file, so a re-tune moves both halves
 * of the assertion together (CR-4-7).
 */
export interface GaitBandTuning {
  /** metres for one full cycle — both legs, one stride each; see AD-1. */
  readonly strideLengthMetres: number;
  /** peak hip pitch in radians, same sign rule as `torsoLeanRad`: positive pitches the pelvis forward. */
  readonly hipPitchRad: number;
  /** peak hip pitch on the thigh (`leg_upper_*.pitch`) in radians, on top of the band's own `hipPitchRad`. */
  readonly legSwingAmplitudeRad: number;
  /** peak knee flex — always a flexion, so always positive, per `JointAngles.knee`. */
  readonly kneeFlexAmplitudeRad: number;
  /** how much of the leg swing the opposite arm copies; AD-3 is 1.0 for a bipedal walk. */
  readonly armSwingRatio: number;
  /** the pitch the torso holds at cruise in this band, on top of the `forwardLeanGain` term. */
  readonly forwardLeanRad: number;
  /**
   * The range the **measured peak** hip pitch must fall inside at `cadenceSampleSpeedMetresPerSecond` — what
   * gate A-1 actually reads off a swinging leg. It is narrower than `legSwingAmplitudeRad` wherever that sample
   * speed sits below `fullSwingSpeedMetresPerSecond`, because ANIM-001's speed ramp still applies inside a
   * band: a crouched body shoved along at 0.5 m/s swings at a third of the row's amplitude, and a range that
   * pretended otherwise would be a range around a number nobody can observe.
   *
   * The `crouch` row's range is measured on the stride that row contributes, with {@link
   * LocomotionTuning.crouchPose} dialled to rest. `PLY-007`'s gate S-4 requires a saturated stance to replace
   * the stride outright, so at full `stanceBlend` no leg swing of any size is readable off the written pose; a
   * crouch range quoted against the shipped posture would be quoting a number nothing can measure. The
   * saturated pose itself stays S-4's to assert.
   */
  readonly amplitudeRange: readonly [min: number, max: number];
  /** the range cycles per second must fall inside at `cadenceSampleSpeedMetresPerSecond`; see A-2. */
  readonly cadenceRange: readonly [min: number, max: number];
  /** the speed the cadence range is quoted at, so the range is checkable without guessing one. */
  readonly cadenceSampleSpeedMetresPerSecond: number;
}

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
  /**
   * The vertical silhouette multiplier a saturated crouch puts on the character instance (CHAR-005).
   *
   * `crouchPose` alone cannot shorten a body. {@link CharacterJointRig.applyPose} writes rotations, and the
   * committed rigs are rigid node chains — every `.glb` under `assets/characters/**` ships no animations, no
   * skin and no morph target on a limb — so folding the knees hinges the pelvis over the thighs and leaves it
   * at the height the asset was built at (ANIM-002's F-1; WS4 AD-10 bans the pelvis offset that would do it
   * properly). A crouched Roger therefore drew a 1.755 m body with a bent back: a hunch, not a body that got
   * down low, which is the difference CHAR-005's exit gate asks to see on screen.
   *
   * The instance's **vertical scale** is the one channel that is neither a joint rotation (AD-10) nor the
   * node's position and facing (the renderer's, through `characterRig.placeVisual`), and the packet
   * pre-authorises exactly this: "If the asset has no clip, a material or scale cue is acceptable — label
   * it." So this is labelled: it is a whole-body silhouette cue, not an animation, applied only to `scale.y`
   * so shoulders and hips keep their width. At 0.72 the crown of the tallest committed asset (`roger`,
   * 1.755 m) lands at 1.26 m, and it is the fold of `crouchPose` — the torso hinged over the thighs — that
   * stops a squash from reading as a shorter person standing up.
   *
   * A programmer placeholder in the same family as every other number here, and CR-4-7's to re-author if art
   * ever binds a rig with a real crouch clip.
   */
  readonly crouchSilhouetteYScale: number;

  // --- Gait bands (ANIM-002, D-759 / ALIVE-7) ---------------------------------
  //
  // The two thresholds bracket the authored gaits rather than sitting on one of them: `PLAYER_MOVE_TUNING`
  // walks at 3.2 m/s and runs at 5.6 (`packages/game-core/src/player/tuning.ts`), so the window goes *between*
  // those two numbers — enter at 4.4 (1.375× the authored walk, 0.79× the authored run) and exit at 3.6, still
  // 1.125× the walk and three times the hallway crowd's 1.2 (`PLAYER_CROWD_TUNING`). A boundary below the
  // authored walk would animate Roger's walk from the run row, which is the opposite of ALIVE-7's "a body at
  // walk speed gets band `walk`" — that is why the shipped pair is 4.4/3.6 rather than the 2.4/2.0 `BD-2` first
  // wrote down, and why gate A-0 pins both numbers against the authored speeds. The exit stays below the enter
  // for the same reason `idleBlendWalkSpeed` is above `idleBlendIdleSpeed`: a body moving between the two keeps
  // the band it has instead of flipping every frame and pumping its stride at the frame rate. See ANIM-002 BD-2.

  /** m/s at or above which a standing body switches into the run band. */
  readonly runBandEnterSpeedMetresPerSecond: number;
  /** m/s at or below which a running body switches back to the walk band; below the enter threshold. */
  readonly runBandExitSpeedMetresPerSecond: number;
  /** ease time constant for the walk↔run cross-fade, seconds; same reason as `idleBlendTauSeconds`. */
  readonly bandBlendTauSeconds: number;
  /** one row per band; the `walk` row is ANIM-001's flat table, and gate A-0 keeps it equal to it. */
  readonly bands: Readonly<Record<GaitBand, GaitBandTuning>>;

  // --- The second idle breath (ANIM-002 BD-7, D-759) --------------------------
  //
  // D-759 asks for "a second, slower breath so a stopped crowd is not frozen in one sine". The breath ANIM-001
  // shipped is one sine on the torso, so the second rate goes on the pelvis — the one upright bone neither
  // V-3 nor PLY-007's S-gates measures — and stays gated by `1 - blend` exactly as the head drift is.

  /** the slower of the two idle breath rates, Hz; on the pelvis, and under half `idleBreathHz`. */
  readonly idleSecondBreathHz: number;
  /** peak pelvis pitch from the second breath, radians. */
  readonly idleSecondBreathPitchRad: number;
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
  // CHAR-005: the crouch's silhouette half. 0.72 × roger's 1.755 m built height is a 1.26 m crown — crouching
  // under a hallway doorframe rather than hunching at full height. See the field's note for why the cue exists
  // and why it is `scale.y` only.
  crouchSilhouetteYScale: 0.72,

  // ANIM-002 / D-759 / ALIVE-7. The `walk` row is deliberately a copy of the flat table above — same stride,
  // same swing, same knee, same arm ratio — so a body at crowd speed is posed exactly as ANIM-001 posed it and
  // gate A-0 is what keeps the two copies from drifting apart (finding F-2 wants one of them deleted). Stride
  // lengths are the whole silhouette difference, since cadence follows from `speed / stride` (AD-1): the run
  // covers 1.43× the ground per cycle, which at Roger's authored speeds is 2.29 cycles/s walking (3.2 ÷ 1.4)
  // against 2.8 cycles/s running (5.6 ÷ 2.0) — a longer stride, not a frantic one.
  // `hipPitchRad` is the pelvis leaning into the stride — see the interface note and F-1 on why it is a pitch
  // and not a dropped pelvis. All placeholder animation numbers, and all CR-4-7's to re-author.
  runBandEnterSpeedMetresPerSecond: 4.4,
  runBandExitSpeedMetresPerSecond: 3.6,
  bandBlendTauSeconds: 0.18,
  bands: Object.freeze({
    // Standing: no stride at all, so the stride length is only a placeholder and the breaths carry the pose.
    idle: Object.freeze({
      strideLengthMetres: 1.4,
      hipPitchRad: 0,
      legSwingAmplitudeRad: 0,
      kneeFlexAmplitudeRad: 0,
      armSwingRatio: 0,
      forwardLeanRad: 0,
      amplitudeRange: Object.freeze([0, 0.02]) as readonly [number, number],
      cadenceRange: Object.freeze([0, 0]) as readonly [number, number],
      cadenceSampleSpeedMetresPerSecond: 0,
    }),
    walk: Object.freeze({
      strideLengthMetres: 1.4,
      hipPitchRad: 0,
      legSwingAmplitudeRad: 0.5,
      kneeFlexAmplitudeRad: 0.65,
      armSwingRatio: 0.6,
      forwardLeanRad: 0,
      amplitudeRange: Object.freeze([0.35, 0.5]) as readonly [number, number],
      cadenceRange: Object.freeze([0.6, 1.2]) as readonly [number, number],
      cadenceSampleSpeedMetresPerSecond: 1.2,
    }),
    run: Object.freeze({
      strideLengthMetres: 2.0,
      hipPitchRad: 0.12,
      legSwingAmplitudeRad: 0.72,
      kneeFlexAmplitudeRad: 0.85,
      armSwingRatio: 0.6,
      forwardLeanRad: 0.1,
      amplitudeRange: Object.freeze([0.6, 0.75]) as readonly [number, number],
      cadenceRange: Object.freeze([2.2, 3.4]) as readonly [number, number],
      cadenceSampleSpeedMetresPerSecond: 5.6,
    }),
    // A shorter stride and a smaller swing than the walk — that half of ALIVE-7's crouch clause. The bend
    // itself is PLY-007's authored `crouchPose` above and is not re-authored here (BD-5); what this row tunes
    // is the stride showing through on the frames `towardsCrouch` has not saturated, which is also the only
    // way this band is ever reached in-game — see F-3 on `crouchSpeedMps: 0`. `amplitudeRange` is accordingly
    // the swing this row puts into the stride, read with the posture dialled to rest (see that field's note and
    // gate A-1); the cadence range is the shipped pose's, since the phase is distance-driven and the stance
    // cannot hide it.
    crouch: Object.freeze({
      strideLengthMetres: 0.9,
      hipPitchRad: 0.22,
      legSwingAmplitudeRad: 0.34,
      kneeFlexAmplitudeRad: 0.45,
      armSwingRatio: 0.4,
      forwardLeanRad: 0,
      amplitudeRange: Object.freeze([0.06, 0.15]) as readonly [number, number],
      cadenceRange: Object.freeze([0.3, 1.2]) as readonly [number, number],
      cadenceSampleSpeedMetresPerSecond: 0.5,
    }),
  }),

  idleSecondBreathHz: 0.1,
  idleSecondBreathPitchRad: 0.03,
});

