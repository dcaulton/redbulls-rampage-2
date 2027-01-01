/**
 * ANIM-001 — procedural locomotion on the `biped_v1` rig (D-751).
 *
 * The exit gate (`docs/ws4/01_sequence.md:140-143`) is four clauses: a translating character gets a leg
 * amplitude inside a band and a monotonically advancing phase, a stationary one decays to idle, a heading
 * change produces a torso lean of the tuned sign, and nothing goes `NaN` at zero speed. Those are V-1…V-5.
 * V-6…V-8 pin the parts the gate relies on but cannot see: the sign table, the absoluteness of the rest
 * pose, and the non-rig skip. V-9 drives the hook through a real `ThreeRenderer.update()` so "the adapter
 * calls it" is an assertion rather than a screenshot.
 *
 * Everything here runs in `node`: the characters are plain `Group`/`Object3D` trees named like the
 * `biped_v1` nodes, and the renderer runs on the fake backend used across `render-three.test.ts` — no
 * WebGL, no canvas, no loader. Joint names come from `BIPED_V1_JOINT_NODES`, so a rename in `tuning.ts`
 * moves the fixtures with it instead of leaving a test that silently asserts nothing.
 *
 * Frame timing is explicit: `CharacterLocomotion.startFrame(nowMs)` takes the clock, so no test depends on
 * how fast the machine running it happens to be. The exception is V-9, where the adapter owns the call and
 * `performance.now` is scripted from the test instead.
 *
 * S-1…S-6 are `PLY-007`'s stance gates. They exist because a crouch is **not derivable from the pose
 * stream**: a crouched body and an idle one hand the estimator the same zero speed and zero travel, so the
 * posture has to arrive as an argument (`RenderEntity.stance` → `stanceOf` → `CharacterLocomotion.apply`'s
 * `stance` → `stepGait`'s `stance`). Those tests pin the authored pose, the easing, the fact that a saturated
 * stance replaces the stride, and — the regression this packet is about — that a zero-speed crouch and a
 * zero-speed idle are visibly *different* poses.
 *
 * A-0…A-8 are `ANIM-002`'s gates: the speed bands a body's own speed selects, the hysteresis that stops a body
 * near a threshold from flipping between two silhouettes every frame, the crouch row that makes a crouched
 * body's stride shorter than a walking one, and the second idle breath. They assert the shipped table's
 * *relations* — each band's measured amplitude and cadence inside the range the table itself quotes for it —
 * so re-authoring a number moves the gate with it instead of breaking it. A-8 exists only to prove the band
 * machinery left the pre-band walk numbers exactly where `ANIM-001` shipped them.
 *
 * C-1…C-9 are `CHAR-005`'s gates, and they read the scene graph rather than a `GaitPose`. `PLY-007` proved the
 * stance reaches the pose *numbers*; this packet's falsifier is one step further along the pipe — "the stance
 * changes in the data but the drawn mesh is identical to the same entity standing". The committed rigs are
 * rigid node chains with no clips, skins or limb morphs, so a bent `crouchPose` cannot shorten a body, and
 * `CharacterLocomotion.apply` now also sets the instance's `scale.y` (`tuning.crouchSilhouetteYScale`). C-1…C-9
 * pin the rotations, the silhouette, the single eased blend that drives both, the renderer's part in it, and the
 * two things the driver still refuses to write: a bone's position, and an instance's facing.
 */

import { readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

import { Euler, Group, Object3D, Quaternion, Vector3 } from "three";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { CharacterStance, RenderEntity, RendererBackend, Transform } from "@rbr2/shared";

import type { BackendLoaderMap, BackendRenderStats, BackendRenderer } from "../backend-port";
import { DEFAULT_CAMERA_STATE } from "../camera-rig";
import { ThreeRenderer } from "../render-three";
import {
  LocomotionEstimator,
  createGaitState,
  gaitBandOf,
  restPose,
  stepGait,
  type GaitPose,
  type JointAngles,
  type MotionEstimate,
} from "./gait";
import { CharacterJointRig } from "./joints";
import { CharacterLocomotion, stanceSilhouetteYScale } from "./locomotion";
import {
  BIPED_V1_JOINT_NODES,
  BIPED_V1_REQUIRED_JOINTS,
  BIPED_V1_RIG_NAME,
  type BipedJoint,
  type GaitBand,
  type LocomotionTuning,
  LOCOMOTION_TUNING,
} from "./tuning";

const HERE = dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = resolve(HERE, "../../../..");

const TAU = Math.PI * 2;
/** One 60 Hz frame, in the two units this suite needs. */
const FRAME_SECONDS = 1 / 60;
const FRAME_MS = 1000 / 60;
/** The authored crowd walking speed (`CRWD-001` F-1) — what "a character walking" means here. */
const WALK_SPEED = 1.2;

// ── fixtures ────────────────────────────────────────────────────────────────────────────────────────

/** A yaw-only body rotation: `bodyHeadingOf` reads back exactly `yawRadians`. */
function facing(yawRadians: number): Transform["rotation"] {
  return { x: 0, y: Math.sin(yawRadians / 2), z: 0, w: Math.cos(yawRadians / 2) };
}

/** The identity rotation — how every `biped_v1` node is modelled in these fixtures. */
const IDENTITY_QUATERNION = new Quaternion();

/** A sampled world transform: planar position, upright, optionally turned by `yawRadians`. */
function worldAt(x: number, z: number, yawRadians = 0): Transform {
  return { position: { x, y: 0, z }, rotation: facing(yawRadians) };
}

/**
 * A `biped_v1` instance as the renderer would hold it: one root node, eleven joints in the body's chain,
 * plus the rig-inert attachment/hand/foot nodes the committed rig carries. Those extras matter — V-6 and
 * V-8 both need nodes the gait must walk past without touching.
 */
interface BipedTree {
  readonly root: Group;
  readonly nodes: Readonly<Record<string, Object3D>>;
}

function bipedTree(): BipedTree {
  const root = new Group();
  root.name = "char.roger:instance";
  const nodes = new Map<string, Object3D>();
  const node = (name: string, parent: Object3D): Object3D => {
    const made = new Object3D();
    made.name = name;
    parent.add(made);
    nodes.set(name, made);
    return made;
  };

  const hips = node("hips", root);
  const torso = node("torso", hips);
  node("head", torso);
  const armUpperL = node(BIPED_V1_JOINT_NODES.armUpperL, torso);
  const armUpperR = node(BIPED_V1_JOINT_NODES.armUpperR, torso);
  node(BIPED_V1_JOINT_NODES.armLowerL, armUpperL);
  node(BIPED_V1_JOINT_NODES.armLowerR, armUpperR);
  const legUpperL = node(BIPED_V1_JOINT_NODES.legUpperL, hips);
  const legUpperR = node(BIPED_V1_JOINT_NODES.legUpperR, hips);
  node(BIPED_V1_JOINT_NODES.legLowerL, legUpperL);
  node(BIPED_V1_JOINT_NODES.legLowerR, legUpperR);
  node("hand_l", armUpperL);
  node("hand_r", armUpperR);
  node("foot_l", legUpperL);
  node("foot_r", legUpperR);
  node("attach_apron", torso);
  node("attach_cap", torso);
  node("attach_backpack", torso);
  return { root, nodes: Object.fromEntries(nodes) };
}

/** One named node of a fixture, with a failure that names the node instead of returning `undefined`. */
function jointOf(tree: BipedTree, joint: BipedJoint): Object3D {
  const name = BIPED_V1_JOINT_NODES[joint];
  const node = name === undefined ? undefined : tree.nodes[name];
  if (!node) throw new Error(`the fixture has no ${String(name)} node`);
  return node;
}

/** A pose at rest everywhere except the joints named in `overrides` — the V-6/V-7 probe. */
function poseWith(overrides: Partial<Record<BipedJoint, Partial<JointAngles>>>): GaitPose {
  const base = { ...restPose() };
  for (const joint of Object.keys(overrides) as BipedJoint[]) {
    const angles = overrides[joint];
    if (angles === undefined) continue;
    base[joint] = { ...base[joint], ...angles };
  }
  return base;
}

/**
 * The semantic pitch a node currently carries, undoing `joints.ts`'s axis sign.
 *
 * `up` is the same fact `axisSign` uses: the torso/head/hips rest axis is +Y while the limbs hang down -Y,
 * so a limb's written `euler.x` is the negation of the gait's pitch. Reading pitches back this way keeps
 * the assertions about the gait rather than about three's axis bookkeeping.
 */
function pitchOf(node: Object3D, up: boolean): number {
  return up ? node.rotation.x : -node.rotation.x;
}

/** One of a node's local body axes, after the rotation currently written on it. */
const AXES = {
  up: new Vector3(0, 1, 0),
  down: new Vector3(0, -1, 0),
  front: new Vector3(0, 0, 1),
  left: new Vector3(1, 0, 0),
} as const;

function bodyAxis(node: Object3D, axis: keyof typeof AXES): Vector3 {
  return AXES[axis].clone().applyQuaternion(node.quaternion);
}

/** Every quaternion component of a node, for the finite/no-NaN sweeps. */
function quaternionParts(quaternion: { x: number; y: number; z: number; w: number }): number[] {
  return [quaternion.x, quaternion.y, quaternion.z, quaternion.w];
}

// ── the rig facts, and the tuning table's own shape ─────────────────────────────────────────────────

describe("biped_v1 facts the animation depends on", () => {
  it("names the joints exactly as the committed sidecar declares them", () => {
    const sidecar = JSON.parse(
      readFileSync(join(REPO_ROOT, "assets/characters/roger/roger_binder.json"), "utf8"),
    ) as { rig?: unknown; nodes?: Array<{ name?: string }> };

    expect(sidecar.rig).toBe(BIPED_V1_RIG_NAME);
    const committed = new Set((sidecar.nodes ?? []).map((entry) => entry.name));
    expect(BIPED_V1_REQUIRED_JOINTS).toHaveLength(11);
    for (const joint of BIPED_V1_REQUIRED_JOINTS) {
      expect(committed.has(BIPED_V1_JOINT_NODES[joint]), BIPED_V1_JOINT_NODES[joint]).toBe(true);
    }
    // Nothing the gait can write is an attachment node, so props cannot be animated by accident.
    for (const name of Object.values(BIPED_V1_JOINT_NODES)) {
      expect(name.startsWith("attach_"), name).toBe(false);
    }
  });

  it("keeps the table's bands and clamps ordered, so a retune cannot invert them", () => {
    const tuning = LOCOMOTION_TUNING;
    expect(tuning.strideLengthMetres).toBeGreaterThan(0);
    expect(tuning.maxFrameSeconds).toBeGreaterThan(0);
    const [floor, ceiling] = tuning.legSwingBand;
    expect(floor).toBeLessThan(ceiling);
    expect(ceiling).toBeLessThanOrEqual(tuning.legSwingAmplitudeRad);
    expect(tuning.idleBlendIdleSpeed).toBeLessThan(tuning.idleBlendWalkSpeed);
    expect(tuning.idleBreathPitchRad).toBeLessThan(tuning.torsoLeanMaxRad);
    expect(tuning.torsoTurnLeanMaxRad).toBeLessThan(Math.PI / 2);
    expect(tuning.headYawMaxRad).toBeLessThan(Math.PI / 2);
    expect(tuning.elbowFlexRad).toBeGreaterThan(0);
    expect(tuning.fullSwingSpeedMetresPerSecond).toBeGreaterThan(WALK_SPEED);
  });
});

// ── V-1 … V-5: the exit-gate clauses ────────────────────────────────────────────────────────────────

describe("locomotion exit gates (01_sequence.md:140-143)", () => {
  it("V-1 — a character travelling 1.0 m in 1 s swings its legs inside the tuning band", () => {
    const tree = bipedTree();
    const driver = new CharacterLocomotion();
    const thighL = jointOf(tree, "legUpperL");
    const thighR = jointOf(tree, "legUpperR");
    const kneeL = jointOf(tree, "legLowerL");
    const kneeR = jointOf(tree, "legLowerR");
    const stepMetres = 1.0 / 60;
    const peak = { left: 0, right: 0, knee: 0 };

    // 61 frames is 60 intervals: 1.0 m of travel across exactly 1.000 s of frame clock.
    for (let frame = 0; frame <= 60; frame += 1) {
      driver.startFrame(frame * FRAME_MS);
      expect(driver.apply(tree.root, worldAt(0, frame * stepMetres))).toBe(true);
      peak.left = Math.max(peak.left, Math.abs(pitchOf(thighL, false)));
      peak.right = Math.max(peak.right, Math.abs(pitchOf(thighR, false)));
      peak.knee = Math.max(peak.knee, Math.abs(pitchOf(kneeL, false)));
    }

    const [floor, ceiling] = LOCOMOTION_TUNING.legSwingBand;
    expect(peak.left).toBeGreaterThanOrEqual(floor);
    expect(peak.left).toBeLessThanOrEqual(ceiling);
    expect(peak.right).toBeGreaterThanOrEqual(floor);
    expect(peak.right).toBeLessThanOrEqual(ceiling);

    // Counter-swing (ALIVE-4): the thighs are sin(φ) and sin(φ+π) at one amplitude, so they cancel on every
    // frame — one leg forward means the other is back by the same amount.
    expect(Math.abs(pitchOf(thighL, false) + pitchOf(thighR, false))).toBeLessThan(1e-9);
    // The knee only ever bends backwards: a rigid chain has no IK to do it honestly any other way.
    expect(peak.knee).toBeGreaterThan(0);
    expect(pitchOf(kneeL, false)).toBeLessThanOrEqual(0);
    expect(pitchOf(kneeR, false)).toBeLessThanOrEqual(0);
    // And the amplitude is the tuned fraction for this speed, not luck of the sample points.
    const swing = Math.min(1, 1.0 / LOCOMOTION_TUNING.fullSwingSpeedMetresPerSecond);
    expect(peak.left).toBeLessThanOrEqual(LOCOMOTION_TUNING.legSwingAmplitudeRad * swing + 1e-9);
  });

  it("V-2 — the walk phase advances monotonically, and one full cycle costs exactly one stride", () => {
    const estimator = new LocomotionEstimator();
    const gait = createGaitState();
    const stepMetres = WALK_SPEED * FRAME_SECONDS;
    const perFrame = (TAU * stepMetres) / LOCOMOTION_TUNING.strideLengthMetres;

    let previous = gait.walkPhase;
    let wraps = 0;
    let travelled = 0;
    let firstWrapAtMetres: number | null = null;

    // The first usable sample only seeds the estimator, so the measured loop below is all measurement.
    estimator.observe(new Vector3(0, 0, 0), IDENTITY_QUATERNION, FRAME_SECONDS);

    for (let frame = 0; frame < 600; frame += 1) {
      const motion = estimator.observe(
        new Vector3(0, 0, (frame + 1) * stepMetres),
        IDENTITY_QUATERNION,
        FRAME_SECONDS,
      );
      stepGait(gait, motion, FRAME_SECONDS);
      travelled += stepMetres;

      const phase = gait.walkPhase;
      expect(phase).toBeGreaterThanOrEqual(0);
      expect(phase).toBeLessThan(TAU);
      if (phase < previous) {
        wraps += 1;
        firstWrapAtMetres ??= travelled;
      } else {
        expect(phase - previous).toBeCloseTo(perFrame, 9);
      }
      previous = phase;
    }

    // 600 frames at the crowd speed is 12 m — eight whole cycles, each wrapped once, none skipped or lost.
    expect(wraps).toBe(8);
    // The first cycle closed at one stride's distance, which is AD-1's claim in numbers.
    expect(firstWrapAtMetres ?? 0).toBeGreaterThan(0);
    expect(Math.abs((firstWrapAtMetres ?? 0) - LOCOMOTION_TUNING.strideLengthMetres)).toBeLessThan(
      stepMetres,
    );
  });

  it("V-3 — a stationary character decays to idle, and the breath keeps the tuned amplitude", () => {
    const tree = bipedTree();
    const driver = new CharacterLocomotion();
    const thigh = jointOf(tree, "legUpperL");
    const knee = jointOf(tree, "legLowerL");
    const torso = jointOf(tree, "torso");
    const armUpper = jointOf(tree, "armUpperL");
    const head = jointOf(tree, "head");

    // One second of walking first, so "decays" has something to decay from.
    for (let frame = 0; frame <= 60; frame += 1) {
      driver.startFrame(frame * FRAME_MS);
      driver.apply(tree.root, worldAt(0, frame * WALK_SPEED * FRAME_SECONDS));
    }
    expect(Math.abs(pitchOf(thigh, false))).toBeGreaterThan(0.05);

    // Then five seconds of an unchanging transform. The last four seconds are the ones sampled, so the
    // blend's own time constant (gaitBlendTauSeconds) has finished crossing over before any assertion.
    const standStartMs = 61 * FRAME_MS;
    let breathMax = Number.NEGATIVE_INFINITY;
    let breathMin = Number.POSITIVE_INFINITY;
    let armSwayMax = 0;
    let headDriftMax = 0;
    for (let frame = 0; frame <= 300; frame += 1) {
      driver.startFrame(standStartMs + frame * FRAME_MS);
      driver.apply(tree.root, worldAt(0, WALK_SPEED));
      if (frame <= 60) continue;
      const torsoPitch = pitchOf(torso, true);
      breathMax = Math.max(breathMax, torsoPitch);
      breathMin = Math.min(breathMin, torsoPitch);
      armSwayMax = Math.max(armSwayMax, Math.abs(pitchOf(armUpper, false)));
      headDriftMax = Math.max(headDriftMax, Math.abs(head.rotation.y));
    }

    // The walk terms are gone: thigh and knee sit back on their rest pose.
    expect(Math.abs(pitchOf(thigh, false))).toBeLessThan(1e-4);
    expect(Math.abs(pitchOf(knee, false))).toBeLessThan(1e-4);
    // The breath is not: the torso still swings by exactly the tuned amplitude, both ways.
    const amplitude = LOCOMOTION_TUNING.idleBreathPitchRad;
    expect(breathMax).toBeGreaterThan(amplitude - 5e-4);
    expect(breathMax).toBeLessThanOrEqual(amplitude + 1e-6);
    expect(breathMin).toBeLessThan(-amplitude + 5e-4);
    expect(breathMin).toBeGreaterThanOrEqual(-amplitude - 1e-6);
    // Idle keeps the arms and the head alive too, each inside its own tuned amplitude.
    expect(armSwayMax).toBeGreaterThan(0.01);
    expect(armSwayMax).toBeLessThanOrEqual(LOCOMOTION_TUNING.idleArmSwayRad + 1e-6);
    expect(headDriftMax).toBeGreaterThan(0.01);
    expect(headDriftMax).toBeLessThanOrEqual(LOCOMOTION_TUNING.idleHeadDriftRad + 1e-6);
    // The standing elbow bend is not gated by the walk blend — arms are never dead straight.
    expect(pitchOf(jointOf(tree, "armLowerL"), false)).toBeGreaterThanOrEqual(
      LOCOMOTION_TUNING.elbowFlexRad - 1e-9,
    );
  });

  it("V-4 — a 90° left turn in 0.2 s leans the torso toward the body's left, at the tuned clamp", () => {
    const tree = bipedTree();
    const driver = new CharacterLocomotion();
    const torso = jointOf(tree, "torso");
    const head = jointOf(tree, "head");
    const stepMetres = WALK_SPEED * FRAME_SECONDS;
    // Continues the straight-walk path below rather than restarting at the origin: a discontinuous path
    // reads to the estimator as a 1.2 m teleport, and the acceleration spike would drown the lean this
    // gate is about.
    let x = 0;
    let z = 60 * stepMetres;

    // A second of straight walking saturates the idle→walk blend, so the lean that follows is the lean the
    // gate is asking about, not a blend that has not arrived yet.
    for (let frame = 0; frame <= 60; frame += 1) {
      driver.startFrame(frame * FRAME_MS);
      driver.apply(tree.root, worldAt(0, frame * stepMetres));
    }
    expect(-torso.rotation.z).toBeLessThan(1e-6);

    // Then the clause itself: 12 frames turning 7.5° each — 90° in 0.2 s — always moving along the new
    // heading, with the body rotated to match so the head's turn-lead is the only heading term left.
    for (let step = 1; step <= 12; step += 1) {
      const heading = (Math.PI / 2) * (step / 12);
      x += Math.sin(heading) * stepMetres;
      z += Math.cos(heading) * stepMetres;
      driver.startFrame((60 + step) * FRAME_MS);
      expect(driver.apply(tree.root, worldAt(x, z, heading))).toBe(true);
    }

    // THE SIGN FACT: a left turn leans toward +X, the body's left. The torso's up axis tips that way, and
    // its magnitude is the tuned clamp — 7.85 rad/s × 0.05 would be 0.39 rad unclamped, so this is the
    // clamp being reached rather than a coincidental angle.
    const up = bodyAxis(torso, "up");
    expect(up.x).toBeGreaterThan(0);
    expect(up.x).toBeCloseTo(Math.sin(LOCOMOTION_TUNING.torsoTurnLeanMaxRad), 4);
    expect(up.y).toBeGreaterThan(0.9);
    // Roll is the axis that carries it: positive semantic roll, and `euler.z` is its negation for an
    // up-axis joint (`joints.ts`) — the one place that sign is allowed to live.
    expect(-torso.rotation.z).toBeGreaterThan(LOCOMOTION_TUNING.torsoTurnLeanMaxRad * 0.99);
    expect(-torso.rotation.z).toBeLessThanOrEqual(LOCOMOTION_TUNING.torsoTurnLeanMaxRad + 1e-9);
    // Turning is also accelerating, so the pitch term is the tuned acceleration lean — but this fixture
    // turns at constant speed, so the estimator's acceleration is ~0 and what is left on the torso is the
    // breath still riding underneath the lean. Pinning that keeps the gate honest: the *roll* carries the
    // lean, and a pitch bigger than one breath here means the fixture's path jumped.
    expect(Math.abs(pitchOf(torso, true))).toBeLessThanOrEqual(
      LOCOMOTION_TUNING.idleBreathPitchRad + 1e-6,
    );
    expect(Math.abs(up.z)).toBeLessThanOrEqual(
      Math.sin(LOCOMOTION_TUNING.idleBreathPitchRad) + 1e-9,
    );

    // ALIVE-4's other half: the head leads the body into the turn. +yaw is +X, so its front axis points to
    // the character's own left, clamped to `headYawMaxRad` rather than spinning round.
    expect(head.rotation.y).toBeGreaterThan(0);
    expect(head.rotation.y).toBeCloseTo(LOCOMOTION_TUNING.headYawMaxRad, 3);
    const front = bodyAxis(head, "front");
    expect(front.x).toBeGreaterThan(0.6);
    expect(front.z).toBeGreaterThan(0.5);
    expect(Math.abs(front.y)).toBeLessThan(0.1);
    // The counter-pitch keeps the head level with the leaning torso, bounded by its own clamp.
    expect(Math.abs(pitchOf(head, true))).toBeLessThanOrEqual(
      LOCOMOTION_TUNING.headPitchMaxRad + 1e-9,
    );
  });

  it("V-5 — no NaN at zero speed, standing still, or turning on the spot", () => {
    const tree = bipedTree();
    const driver = new CharacterLocomotion();
    const thigh = jointOf(tree, "legUpperL");
    const armLower = jointOf(tree, "armLowerL");

    // 120 frames of an unchanged transform: the walk blend decays while the idle terms keep running.
    for (let frame = 0; frame < 120; frame += 1) {
      driver.startFrame(frame * FRAME_MS);
      expect(driver.apply(tree.root, worldAt(2, 3))).toBe(true);
    }
    // Then 60 frames of a 180° turn on the spot — the body spins, nothing travels.
    for (let frame = 0; frame < 60; frame += 1) {
      driver.startFrame((120 + frame) * FRAME_MS);
      expect(driver.apply(tree.root, worldAt(2, 3, Math.PI * (frame / 59)))).toBe(true);
    }

    for (const [name, node] of Object.entries(tree.nodes)) {
      const components = quaternionParts(node.quaternion);
      for (const component of components) {
        expect(Number.isFinite(component), `${name} quaternion`).toBe(true);
      }
      expect(Math.abs(Math.hypot(...components) - 1), `${name} unit length`).toBeLessThan(1e-9);
      for (const angle of [node.rotation.x, node.rotation.y, node.rotation.z]) {
        expect(Number.isFinite(angle), `${name} euler`).toBe(true);
      }
    }

    // An in-place turn is not travel: the legs stay at rest, and the turn rate stays zero because the
    // estimator holds the travel heading while the character is not moving.
    expect(Math.abs(pitchOf(thigh, false))).toBeLessThan(1e-6);
    expect(Math.abs(-jointOf(tree, "torso").rotation.z)).toBeLessThan(1e-6);
    // The head is allowed to look over the shoulder, and it stays bounded when it does.
    expect(Math.abs(jointOf(tree, "head").rotation.y)).toBeLessThanOrEqual(
      LOCOMOTION_TUNING.headYawMaxRad + 1e-9,
    );
    // The arms keep their standing bend, so a stationary character is not a mannequin.
    expect(pitchOf(armLower, false)).toBeGreaterThanOrEqual(LOCOMOTION_TUNING.elbowFlexRad - 1e-9);
    expect(driver.stats().animated).toBe(1);
  });
});

// ── V-6 … V-8: what the gates lean on but cannot see ────────────────────────────────────────────────

describe("the sign table, absolute writes, and non-rigs (joints.ts / AD-8)", () => {
  it("V-6 — one semantic angle means the same direction on an up-axis joint and on a hanging limb", () => {
    const tree = bipedTree();
    const rig = CharacterJointRig.bind(tree.root);
    expect(rig).not.toBeNull();

    // Angles are applied straight to the rig here rather than through the gait, because what is under test
    // is the table: which local axis a semantic pitch/roll/yaw lands on, and with which sign.
    rig!.applyPose(
      poseWith({
        legUpperL: { pitch: 0.3 },
        legLowerL: { pitch: 0.2 },
        armUpperL: { roll: 0.15 },
        torso: { pitch: 0.1 },
        head: { yaw: 0.4 },
      }),
    );

    // Limbs: positive pitch swings the rest axis (-Y, down the limb) toward +Z, the body's front — so the
    // written euler.x is the negation, and the knee really does end up in front of the hip.
    const thigh = jointOf(tree, "legUpperL");
    expect(thigh.rotation.x).toBeCloseTo(-0.3, 12);
    expect(bodyAxis(thigh, "down").z).toBeGreaterThan(0.29);
    expect(bodyAxis(jointOf(tree, "legLowerL"), "down").z).toBeGreaterThan(0.19);
    // A limb's roll tips its lower end toward +X, the body's left, and euler.z carries it un-negated.
    const arm = jointOf(tree, "armUpperL");
    expect(arm.rotation.z).toBeCloseTo(0.15, 12);
    expect(bodyAxis(arm, "down").x).toBeGreaterThan(0.14);
    // Torso: positive pitch is a bow — the up axis tips forward and the face looks down.
    const torso = jointOf(tree, "torso");
    expect(torso.rotation.x).toBeCloseTo(0.1, 12);
    expect(bodyAxis(torso, "up").z).toBeGreaterThan(0.09);
    expect(bodyAxis(torso, "front").y).toBeLessThan(0);
    // Head: positive yaw turns the front toward +X, the character's own left.
    const head = jointOf(tree, "head");
    expect(head.rotation.y).toBeCloseTo(0.4, 12);
    expect(bodyAxis(head, "front").x).toBeGreaterThan(0.38);
    // Every joint the pose did not name stayed at rest.
    expect(jointOf(tree, "legUpperR").quaternion.equals(new Quaternion())).toBe(true);
    expect(jointOf(tree, "hips").quaternion.equals(new Quaternion())).toBe(true);
  });

  it("V-7 — writes are absolute: 200 identical poses are one quaternion, and resetPose returns rest", () => {
    const tree = bipedTree();
    // Non-identity rest rotations on every node: `rest * delta` has to compose from the captured rest, and
    // a rig that started at the identity could not tell that apart from a plain overwrite.
    for (const node of Object.values(tree.nodes)) {
      node.quaternion.setFromEuler(new Euler(0.2, -0.15, 0.05));
    }
    const rest = new Map<string, Quaternion>();
    for (const [name, node] of Object.entries(tree.nodes)) {
      rest.set(name, node.quaternion.clone());
    }

    const rig = CharacterJointRig.bind(tree.root);
    expect(rig).not.toBeNull();
    const thigh = jointOf(tree, "legUpperL");
    const torso = jointOf(tree, "torso");
    const pose = poseWith({ legUpperL: { pitch: 0.4 }, torso: { roll: 0.2 } });

    rig!.applyPose(pose);
    const writtenThigh = thigh.quaternion.clone();
    const writtenTorso = torso.quaternion.clone();
    // An accumulating write is the bug that turns a walk cycle into a corkscrew (AD-4): 200 more frames of
    // the same pose must not move a joint 200 × 0.4 rad on. three keeps a node's euler and its quaternion
    // in step, so the read-back agrees only to ~1e-8, hence 1e-6 rather than exact equality.
    for (let frame = 0; frame < 200; frame += 1) {
      rig!.applyPose(pose);
    }
    expect(thigh.quaternion.angleTo(writtenThigh)).toBeLessThan(1e-6);
    expect(torso.quaternion.angleTo(writtenTorso)).toBeLessThan(1e-6);
    // And the value is the captured rest composed with the semantic angle on the local axes — `joints.ts`'s
    // sign table, not the angle alone: thigh pitch → `euler.x = -pitch`, torso roll → `euler.z = -roll`.
    const expectedThigh = rest
      .get("leg_upper_l")!
      .clone()
      .multiply(new Quaternion().setFromEuler(new Euler(-0.4, 0, 0)));
    expect(thigh.quaternion.angleTo(expectedThigh)).toBeLessThan(1e-6);
    const expectedTorso = rest
      .get("torso")!
      .clone()
      .multiply(new Quaternion().setFromEuler(new Euler(0, 0, -0.2)));
    expect(torso.quaternion.angleTo(expectedTorso)).toBeLessThan(1e-6);

    rig!.resetPose();
    for (const [name, node] of Object.entries(tree.nodes)) {
      expect(node.quaternion.equals(rest.get(name)!), name).toBe(true);
    }
    // `jointNames` is the debug readout, and it is exactly the eleven node names `tuning.ts` maps — sorted,
    // because that is what makes the readout stable across runs (`joints.ts`).
    expect(rig!.jointNames()).toEqual(Object.values(BIPED_V1_JOINT_NODES).sort());
  });

  it("V-8 — a box, and a rig with one joint renamed, are both simply not characters", () => {
    const driver = new CharacterLocomotion();
    const bind = vi.spyOn(CharacterJointRig, "bind");

    const crate = new Object3D();
    crate.name = "hallway.crate";
    const incomplete = bipedTree();
    jointOf(incomplete, "legLowerL").name = "knee_sixth_lower_l";

    for (let frame = 0; frame < 5; frame += 1) {
      driver.startFrame(frame * FRAME_MS);
      expect(driver.apply(crate, worldAt(frame * 0.02, 0))).toBe(false);
      expect(driver.apply(incomplete.root, worldAt(frame * 0.02, 0))).toBe(false);
    }

    // The frame counter reports this frame's non-rigs, and no joint of the incomplete chain moved.
    expect(driver.stats().unrigged).toBe(2);
    expect(driver.stats().animated).toBe(0);
    for (const node of Object.values(incomplete.nodes)) {
      expect(node.quaternion.equals(new Quaternion()), node.name).toBe(true);
    }
    // Resolution is not retried every frame: the answer is remembered after the first attempt (AD-8).
    expect(bind).toHaveBeenCalledTimes(2);
    bind.mockRestore();
  });
});

describe("the frame clock and the pose guards (locomotion.ts)", () => {
  it("opens a frame with zero elapsed time and never advances on a clock that went backwards", () => {
    const driver = new CharacterLocomotion();

    driver.startFrame(1_000);
    expect(driver.stats().dtSeconds).toBe(0);
    driver.startFrame(900); // a clock that moved backwards
    expect(driver.stats().dtSeconds).toBe(0);
    driver.startFrame(Number.NaN); // a host with no clock at all
    expect(driver.stats().dtSeconds).toBe(0);
    driver.startFrame(916);
    expect(driver.stats().dtSeconds).toBeCloseTo(0.016, 12);
    driver.startFrame(5_916); // a tab that backgrounded for five seconds
    expect(driver.stats().dtSeconds).toBe(LOCOMOTION_TUNING.maxFrameSeconds);
    expect(driver.stats().frames).toBe(5);
  });

  it("advances a gait once per object per frame, however often that object is placed", () => {
    const doubled = new CharacterLocomotion();
    const doubledTree = bipedTree();
    const single = new CharacterLocomotion();
    const singleTree = bipedTree();

    for (let frame = 0; frame < 60; frame += 1) {
      const transform = worldAt(frame * 0.02, 0);
      doubled.startFrame(frame * FRAME_MS);
      single.startFrame(frame * FRAME_MS);
      expect(doubled.apply(doubledTree.root, transform)).toBe(true);
      expect(single.apply(singleTree.root, transform)).toBe(true);
      // A second placement in the same frame — an attach pass, or two render passes — is ignored.
      expect(doubled.apply(doubledTree.root, worldAt(99, 99))).toBe(false);
    }

    // Same state, not merely the same band: a double-apply must not double-advance the gait phase.
    for (const joint of ["legUpperL", "legUpperR", "legLowerL", "torso", "hips"] as const) {
      const [a, b] = [jointOf(doubledTree, joint), jointOf(singleTree, joint)];
      expect(a.quaternion.angleTo(b.quaternion), joint).toBeLessThan(1e-12);
    }
  });

  it("holds the previous frame's pose when the sampled transform is missing or non-finite", () => {
    const tree = bipedTree();
    const driver = new CharacterLocomotion();
    for (let frame = 0; frame < 10; frame += 1) {
      driver.startFrame(frame * FRAME_MS);
      expect(driver.apply(tree.root, worldAt(frame * 0.02, 0))).toBe(true);
    }

    const thigh = jointOf(tree, "legUpperL");
    const held = thigh.quaternion.clone();

    const bad: readonly (readonly [string, Transform | undefined])[] = [
      ["no pose recorded", undefined],
      ["NaN position", { position: { x: NaN, y: 0, z: 0 }, rotation: facing(0) }],
      ["infinite rotation", { position: { x: 0, y: 0, z: 0 }, rotation: { x: Infinity, y: 0, z: 0, w: 1 } }],
    ];
    bad.forEach(([label, transform], index) => {
      driver.startFrame((10 + index) * FRAME_MS);
      expect(driver.apply(tree.root, transform), label).toBe(false);
      expect(thigh.quaternion.equals(held), label).toBe(true);
    });

    for (const node of Object.values(tree.nodes)) {
      for (const part of quaternionParts(node.quaternion)) {
        expect(Number.isFinite(part), node.name).toBe(true);
      }
    }
  });
});

// ── V-9: the renderer integration ───────────────────────────────────────────────────────────────────

const CANVAS = {
  addEventListener: () => {},
  removeEventListener: () => {},
} as unknown as HTMLCanvasElement;

function fakeRenderer(backend: RendererBackend): BackendRenderer {
  return {
    backend,
    render: (): BackendRenderStats => ({ drawCalls: 1, triangles: 1 }),
    info: (): BackendRenderStats => ({ drawCalls: 1, triangles: 1 }),
    resize: () => {},
    dispose: () => {},
  };
}

/** The renderer's private locomotion hook, observed rather than re-implemented. */
function locomotionOf(renderer: ThreeRenderer): CharacterLocomotion {
  const hook = (renderer as unknown as { locomotion?: CharacterLocomotion | null }).locomotion;
  if (!hook) throw new Error("ThreeRenderer never built its locomotion hook");
  return hook;
}

/**
 * The `Object3D` the renderer places for an entity — the exact object `placeTransform()` is handed.
 *
 * Looked up rather than guessed at by name because the hook is keyed on that object: a chain hung off any
 * other node in the scene is a sibling of what gets animated, and the test would be asserting that the
 * renderer ignores rigs. Same private-window style as {@link locomotionOf}.
 */
function placedObjectOf(renderer: ThreeRenderer, entityId: string): Object3D {
  const visuals = (renderer as unknown as { entities: Map<string, { object: Object3D }> }).entities;
  const visual = visuals.get(entityId);
  if (!visual) throw new Error(`ThreeRenderer placed no object for ${entityId}`);
  return visual.object;
}

function boxEntity(entityId: string, x: number): RenderEntity {
  return {
    entityId: entityId as RenderEntity["entityId"],
    primitive: { kind: "box", size: { x: 1, y: 1, z: 1 } },
    transform: { position: { x, y: 0, z: 0 }, rotation: { x: 0, y: 0, z: 0, w: 1 } },
  };
}

describe("the renderer hook (V-9)", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("V-9 — ThreeRenderer.update() opens the frame and placeTransform() drives the joints", async () => {
    // The renderer reads the wall clock through performance.now exactly as the browser does; this is the
    // scripted-clock shape `render-three.test.ts` uses for its own timed assertions.
    let now = 0;
    const advance = (): void => {
      now += FRAME_MS;
    };
    vi.stubGlobal("performance", { now: () => now });

    const warnings: string[] = [];
    const backend = "webgl2";
    const renderer = new ThreeRenderer(backend, "high", {
      backends: { [backend]: async () => fakeRenderer(backend) } as BackendLoaderMap,
      warn: (message: string) => warnings.push(message),
    });
    await renderer.init(CANVAS, {});

    // A plain prop: the hook reaches it, finds no rig, and counts it without writing anything.
    renderer.createOrUpdateEntity(boxEntity("hallway.crate", 0));
    renderer.update({ tick: 1, alpha: 0, camera: DEFAULT_CAMERA_STATE });
    const locomotion = locomotionOf(renderer);
    expect(locomotion.stats().frames).toBe(1);
    expect(locomotion.stats().animated).toBe(0);
    expect(locomotion.stats().unrigged).toBe(1);

    // A second entity that starts moving. A box placeholder is not a rig, so what this half of the gate
    // can prove — and what `placeTransform()` exists to guarantee (AD-6) — is the *handover*: the hook gets
    // the entity's placed object and that entity's sampled world transform, on every frame, and nothing
    // else calls it. Whether a chain then moves is the hook's own contract, asserted in V-9b.
    renderer.createOrUpdateEntity(boxEntity("student.1", 0));
    const studentObject = placedObjectOf(renderer, "student.1");
    const crateObject = placedObjectOf(renderer, "hallway.crate");

    const placements: { root: Object3D; worldTransform: Transform | undefined }[] = [];
    const applyForReal = locomotion.apply.bind(locomotion);
    const applySpy = vi.spyOn(locomotion, "apply").mockImplementation((root, worldTransform) => {
      placements.push({ root, worldTransform });
      return applyForReal(root, worldTransform);
    });

    for (let tick = 2; tick <= 90; tick += 1) {
      renderer.createOrUpdateEntity(boxEntity("student.1", (tick - 1) * 0.02));
      renderer.update({ tick, alpha: 0, camera: DEFAULT_CAMERA_STATE });
      advance();
    }

    // One frame in isolation: exactly one call per entity, and no third pass over the scene.
    placements.length = 0;
    renderer.update({ tick: 91, alpha: 0, camera: DEFAULT_CAMERA_STATE });
    advance();
    expect(placements.map((placement) => placement.root)).toEqual(
      expect.arrayContaining([crateObject, studentObject]),
    );
    expect(placements).toHaveLength(2);

    // THE TRANSFORM FACT: the gait is fed the world pose the node was placed at — the scripted 89 × 0.02 m
    // of travel — not the node's own transform, which is camera-relative whenever the entity hangs below
    // `rbr2.camera-rig`. That hoist is why `gait.ts` never mentions the camera rig.
    const studentPlacements = placements.filter((placement) => placement.root === studentObject);
    expect(studentPlacements).toHaveLength(1);
    expect(studentPlacements[0]!.worldTransform?.position.x).toBeCloseTo(89 * 0.02, 9);
    applySpy.mockRestore();

    // `frames` is one clock frame per `update()`. `animated` is zero because neither entity carries a rig;
    // `unrigged` is two after 91 frames because each object's rig resolution happened exactly once (V-8
    // proves the caching rule at the hook, this proves the renderer does not re-resolve per frame).
    expect(locomotion.stats()).toMatchObject({ frames: 91, animated: 0, unrigged: 2 });
    expect(locomotion.stats().dtSeconds).toBeLessThanOrEqual(LOCOMOTION_TUNING.maxFrameSeconds);

    renderer.dispose();
    expect(warnings).toEqual([]);
  });

  it("V-9b — driven the way the renderer drives it, the hook walks a `biped_v1` chain", () => {
    // The two calls `ThreeRenderer` makes, in the order `update()`/`placeTransform()` make them, against a
    // root that does carry a rig: the renderer test above shows the renderer makes them for every entity,
    // this one shows what they produce.
    const tree = bipedTree();
    const driver = new CharacterLocomotion();
    let x = 0;
    let swing = 0;

    for (let frame = 0; frame <= 90; frame += 1) {
      driver.startFrame(frame * FRAME_MS);
      expect(driver.apply(tree.root, worldAt((x += 0.02), 0))).toBe(true);
      swing = Math.max(swing, Math.abs(pitchOf(jointOf(tree, "legUpperL"), false)));
    }

    expect(driver.stats()).toMatchObject({ frames: 91, animated: 1, unrigged: 0 });
    const [bandMin, bandMax] = LOCOMOTION_TUNING.legSwingBand;
    expect(swing).toBeGreaterThanOrEqual(bandMin);
    expect(swing).toBeLessThanOrEqual(bandMax);
    for (const node of Object.values(tree.nodes)) {
      for (const part of quaternionParts(node.quaternion)) {
        expect(Number.isFinite(part)).toBe(true);
      }
    }
  });
});






// ── S-1 … S-6: the stance, the one pose fact the pose stream cannot carry (PLY-007) ─────────────────

/**
 * The joints whose rest axis points up (`joints.ts`'s sign table); every other joint hangs down −Y, so its
 * written `euler.x` is the negation of the semantic pitch {@link pitchOf} recovers.
 */
const UP_JOINTS: readonly BipedJoint[] = ["hips", "torso", "head"];

/** Every joint the gait writes, read back off a fixture through the same sign table the V-gates use. */
function semanticPitches(tree: BipedTree): Record<BipedJoint, number> {
  const read = {} as Record<BipedJoint, number>;
  for (const joint of BIPED_V1_REQUIRED_JOINTS) {
    read[joint] = pitchOf(jointOf(tree, joint), UP_JOINTS.includes(joint));
  }
  return read;
}

/**
 * A hand-built motion estimate with exact numbers.
 *
 * The stance gates are about `crouchBlendTauSeconds`. Running them through {@link LocomotionEstimator} would
 * make each frame's blend depend on the estimator's own speed ramp as well, and "one frame into the stance"
 * would stop being an arithmetic fact about a single tuned constant.
 */
function motionAt(speed: number, travelled = speed * FRAME_SECONDS): MotionEstimate {
  return {
    speedMetresPerSecond: speed,
    accelerationMetresPerSecondSquared: 0,
    turnRateRadiansPerSecond: 0,
    travelHeadingRadians: 0,
    bodyHeadingRadians: 0,
    travelledMetres: travelled,
  };
}

/** The authored stance, spelled once. */
const CROUCH = LOCOMOTION_TUNING.crouchPose;
/** A body standing still — zero speed *and* zero travel since the last frame, which is the whole point. */
const STILL = motionAt(0, 0);

describe("the crouch stance (PLY-007: crouch is a bent, motionless hold)", () => {
  it("S-1 — the shipped stance is a bent, symmetrical pose naming all eleven joints", () => {
    expect(Object.keys(CROUCH).sort()).toEqual([...BIPED_V1_REQUIRED_JOINTS].sort());
    // Legs folded, identically on both sides: a held stance is symmetrical, unlike a stride.
    expect(CROUCH.legUpperL.pitch).toBeGreaterThan(0.7);
    expect(CROUCH.legUpperL.pitch).toBe(CROUCH.legUpperR.pitch);
    expect(CROUCH.legLowerL.pitch).toBeLessThan(-1.0);
    expect(CROUCH.legLowerL.pitch).toBe(CROUCH.legLowerR.pitch);
    // The hinge reads from the top too: torso over the legs, head back up to see where it is going, forearms
    // tucked in past the standing elbow bend.
    expect(CROUCH.torso.pitch).toBeGreaterThan(LOCOMOTION_TUNING.torsoLeanMaxRad);
    expect(CROUCH.head.pitch).toBeLessThan(0);
    expect(CROUCH.armLowerL.pitch).toBeGreaterThan(LOCOMOTION_TUNING.elbowFlexRad);
    expect(CROUCH.armLowerL.pitch).toBe(CROUCH.armLowerR.pitch);
    // Every angle is finite and folds no joint further than a half-turn — a rig can hold all of these.
    for (const joint of BIPED_V1_REQUIRED_JOINTS) {
      for (const axis of ["pitch", "yaw", "roll"] as const) {
        const angle = CROUCH[joint][axis];
        expect(Number.isFinite(angle), `${joint}.${axis}`).toBe(true);
        expect(Math.abs(angle), `${joint}.${axis}`).toBeLessThan(Math.PI / 2);
      }
    }
    // Taking a stance is a decision, a footstep is not: the stance eases slower than the gait cross-fade.
    expect(LOCOMOTION_TUNING.crouchBlendTauSeconds).toBeGreaterThan(
      LOCOMOTION_TUNING.gaitBlendTauSeconds,
    );
  });

  it("S-2 — at zero speed a crouched body is bent and motionless where a standing one is upright and breathing", () => {
    const crouchState = createGaitState();
    const standState = createGaitState();
    let crouch = restPose();
    let stand = restPose();
    let previousCrouchThigh = 0;
    let crouchThighDrift = 0;
    let crouchTorsoMin = Number.POSITIVE_INFINITY;
    let crouchTorsoMax = Number.NEGATIVE_INFINITY;
    let standTorsoMin = Number.POSITIVE_INFINITY;
    let standTorsoMax = Number.NEGATIVE_INFINITY;

    for (let frame = 0; frame < 300; frame += 1) {
      crouch = stepGait(crouchState, STILL, FRAME_SECONDS, LOCOMOTION_TUNING, "crouch");
      stand = stepGait(standState, STILL, FRAME_SECONDS, LOCOMOTION_TUNING, "stand");
      // Measured only after two seconds: before that the body is still easing down into the stance, and that
      // travel is the blend doing its job, not a stride creeping back in.
      if (frame >= 120) {
        crouchThighDrift = Math.max(
          crouchThighDrift,
          Math.abs(crouch.legUpperL.pitch - previousCrouchThigh),
        );
        crouchTorsoMin = Math.min(crouchTorsoMin, crouch.torso.pitch);
        crouchTorsoMax = Math.max(crouchTorsoMax, crouch.torso.pitch);
        standTorsoMin = Math.min(standTorsoMin, stand.torso.pitch);
        standTorsoMax = Math.max(standTorsoMax, stand.torso.pitch);
      }
      previousCrouchThigh = crouch.legUpperL.pitch;
    }

    // THE CORRECTION THIS PACKET EXISTS FOR: two bodies handed the same zero speed and zero travel, in two
    // clearly different poses. Before `PLY-007` a crouch was a half-speed walk, so the crouched column here
    // was a slower stride — and a stance with a stride in it is not a stance.
    expect(crouchState.stanceBlend).toBeGreaterThan(0.999);
    expect(crouch.legUpperL.pitch).toBeCloseTo(CROUCH.legUpperL.pitch, 9);
    expect(crouch.legLowerR.pitch).toBeCloseTo(CROUCH.legLowerR.pitch, 9);
    expect(crouch.torso.pitch).toBeCloseTo(CROUCH.torso.pitch, 9);
    // And it is a *hold*: with nothing to travel on, the stance stops moving. The ease is exponential, so it
    // never lands exactly on the authored angles — what it has to do is go still for all intents and purposes,
    // and after two seconds of settling it moves by well under a thousandth of a degree per frame.
    expect(crouchThighDrift).toBeLessThan(1e-5);
    expect(crouchTorsoMax - crouchTorsoMin).toBeLessThan(1e-5);

    // The standing body at the same zero speed: legs back on rest, torso inside one breath, and the breath
    // actually running — which is how a viewer tells "idle" from "holding a stance".
    expect(standState.stanceBlend).toBe(0);
    expect(standState.blend).toBe(0);
    expect(stand.legUpperL.pitch).toBeCloseTo(0, 12);
    expect(Math.abs(stand.torso.pitch)).toBeLessThanOrEqual(
      LOCOMOTION_TUNING.idleBreathPitchRad + 1e-9,
    );
    expect(standTorsoMax - standTorsoMin).toBeGreaterThan(1.8 * LOCOMOTION_TUNING.idleBreathPitchRad);
    expect(crouchTorsoMin).toBeGreaterThan(standTorsoMax);
  });

  it("S-3 — the stance eases in and out on its own time constant and never overshoots", () => {
    const state = createGaitState();
    const tau = LOCOMOTION_TUNING.crouchBlendTauSeconds;

    const firstFrame = stepGait(state, STILL, FRAME_SECONDS, LOCOMOTION_TUNING, "crouch");
    const oneFrame = CROUCH.legUpperL.pitch * (1 - Math.exp(-FRAME_SECONDS / tau));
    expect(firstFrame.legUpperL.pitch).toBeCloseTo(oneFrame, 12);
    // A keypress must not snap the body down: one frame is a fraction of the bend, not the bend.
    expect(firstFrame.legUpperL.pitch).toBeLessThan(CROUCH.legUpperL.pitch / 2);

    let previous = firstFrame.legUpperL.pitch;
    for (let frame = 1; frame < 300; frame += 1) {
      const pose = stepGait(state, STILL, FRAME_SECONDS, LOCOMOTION_TUNING, "crouch");
      const thigh = pose.legUpperL.pitch;
      expect(thigh, `frame ${frame} bent further than the frame before`).toBeGreaterThanOrEqual(
        previous,
      );
      expect(thigh, `frame ${frame} overshot the authored stance`).toBeLessThanOrEqual(
        CROUCH.legUpperL.pitch + 1e-12,
      );
      previous = thigh;
    }
    expect(previous).toBeCloseTo(CROUCH.legUpperL.pitch, 9);

    // Release: the same ease home, arriving at the idle pose — legs at rest, breath back on the torso.
    let release = previous;
    let breathMax = 0;
    for (let frame = 0; frame < 300; frame += 1) {
      const pose = stepGait(state, STILL, FRAME_SECONDS, LOCOMOTION_TUNING, "stand");
      expect(pose.legUpperL.pitch).toBeLessThanOrEqual(release + 1e-12);
      release = pose.legUpperL.pitch;
      breathMax = Math.max(breathMax, Math.abs(pose.torso.pitch));
    }
    expect(release).toBeCloseTo(0, 9);
    expect(state.stanceBlend).toBeLessThan(1e-9);
    expect(breathMax).toBeGreaterThan(0.9 * LOCOMOTION_TUNING.idleBreathPitchRad);
  });

  it("S-4 — a saturated stance replaces the stride, so a bent body slid along stays bent", () => {
    const state = createGaitState();
    for (let frame = 0; frame < 400; frame += 1) {
      stepGait(state, STILL, FRAME_SECONDS, LOCOMOTION_TUNING, "crouch");
    }

    // A knockback, a moving platform, a ledge slide: the pose stream says "walking" while the stance says
    // otherwise. The stance is what the body looks like; the estimator may not overrule it.
    const pose = stepGait(state, motionAt(WALK_SPEED), FRAME_SECONDS, LOCOMOTION_TUNING, "crouch");
    for (const joint of BIPED_V1_REQUIRED_JOINTS) {
      expect(pose[joint].pitch, joint).toBeCloseTo(CROUCH[joint].pitch, 6);
    }
    // The distance is still counted: the stance changes what the body looks like, not what the gait knows.
    expect(state.walkPhase).toBeGreaterThan(0);

    // The same motion, standing, really does swing — proof the assertion above is the stance overriding a
    // stride rather than a fixture whose legs never move at all.
    const walking = createGaitState();
    let swing = 0;
    for (let frame = 0; frame < 240; frame += 1) {
      const striding = stepGait(
        walking,
        motionAt(WALK_SPEED),
        FRAME_SECONDS,
        LOCOMOTION_TUNING,
        "stand",
      );
      swing = Math.max(swing, Math.abs(striding.legUpperL.pitch));
    }
    expect(swing).toBeGreaterThan(0.1);
  });


  it("S-5 — an omitted stance is exactly the pre-PLY-007 pose, at the gait and through the driver", () => {
    const told = createGaitState();
    const defaulted = createGaitState();
    for (let frame = 0; frame < 120; frame += 1) {
      const walked = motionAt(WALK_SPEED);
      const explicit = stepGait(told, walked, FRAME_SECONDS, LOCOMOTION_TUNING, "stand");
      const implicit = stepGait(defaulted, walked, FRAME_SECONDS);
      for (const joint of BIPED_V1_REQUIRED_JOINTS) {
        for (const axis of ["pitch", "yaw", "roll"] as const) {
          expect(implicit[joint][axis], `${joint}.${axis} frame ${frame}`).toBe(
            explicit[joint][axis],
          );
        }
      }
    }
    expect(defaulted.stanceBlend).toBe(0);
    expect(told.stanceBlend).toBe(0);

    // The same fact one level up, where the renderer actually calls in: asking for `"stand"` explicitly and
    // saying nothing must write the same eleven quaternions, so every pre-PLY-007 caller is unchanged.
    const silent = bipedTree();
    const silentDriver = new CharacterLocomotion();
    const explicitTree = bipedTree();
    const explicitDriver = new CharacterLocomotion();
    let swing = 0;
    for (let frame = 0; frame <= 90; frame += 1) {
      const transform = worldAt(frame * 0.02, 0);
      silentDriver.startFrame(frame * FRAME_MS);
      explicitDriver.startFrame(frame * FRAME_MS);
      expect(silentDriver.apply(silent.root, transform)).toBe(true);
      expect(explicitDriver.apply(explicitTree.root, transform, "stand")).toBe(true);
      swing = Math.max(swing, Math.abs(pitchOf(jointOf(silent, "legUpperL"), false)));
    }
    for (const joint of BIPED_V1_REQUIRED_JOINTS) {
      // Compared component by component rather than with `angleTo`: two identical unit quaternions can still
      // report a small arc, because the arc is read out of `acos` of their dot product.
      const written = quaternionParts(jointOf(silent, joint).quaternion);
      const expected = quaternionParts(jointOf(explicitTree, joint).quaternion);
      const identical = written.every(
        (component, part) => Math.abs(component - (expected[part] ?? Number.NaN)) < 1e-12,
      );
      expect(identical, `${joint} written differently by the two calls`).toBe(true);
    }
    // And it is still a walk: V-1's band is untouched by the new parameter.
    const [bandFloor] = LOCOMOTION_TUNING.legSwingBand;
    expect(swing).toBeGreaterThanOrEqual(bandFloor);
  });

  it("S-6 — through the driver the chain bends, facing stays with the caller, and nothing goes NaN", () => {
    const tree = bipedTree();
    const driver = new CharacterLocomotion();
    for (let frame = 0; frame < 120; frame += 1) {
      driver.startFrame(frame * FRAME_MS);
      expect(driver.apply(tree.root, worldAt(2, 3), "crouch")).toBe(true);
    }
    const bent = semanticPitches(tree);
    expect(bent.legUpperL).toBeCloseTo(CROUCH.legUpperL.pitch, 4);
    expect(bent.legLowerL).toBeCloseTo(CROUCH.legLowerL.pitch, 4);
    expect(bent.torso).toBeCloseTo(CROUCH.torso.pitch, 4);

    // Turning on the spot, still crouched: PLY-007 stops the legs, never the facing. The driver writes joint
    // rotations — and since CHAR-005 the instance's vertical scale, which is not its facing — and never the
    // root's rotation, so the yaw the game decided is what gets drawn however deep the stance is.
    const rootRest = tree.root.quaternion.clone();
    for (let frame = 0; frame < 30; frame += 1) {
      driver.startFrame((120 + frame) * FRAME_MS);
      expect(
        driver.apply(tree.root, worldAt(2, 3, (Math.PI / 2) * (frame / 29)), "crouch"),
      ).toBe(true);
    }
    // Bit for bit the quaternion the caller set: the driver never writes the root, at any stance depth.
    expect(quaternionParts(tree.root.quaternion)).toEqual(quaternionParts(rootRest));
    const still = semanticPitches(tree);
    expect(still.legUpperL).toBeCloseTo(CROUCH.legUpperL.pitch, 4);
    // A turn in place is not travel, so no turn-lean leaks into the stance: the torso keeps the authored hinge.
    expect(Math.abs(jointOf(tree, "torso").rotation.z)).toBeLessThan(1e-6);

    for (const [name, node] of Object.entries(tree.nodes)) {
      const components = quaternionParts(node.quaternion);
      for (const component of components) {
        expect(Number.isFinite(component), `${name} quaternion`).toBe(true);
      }
      expect(Math.abs(Math.hypot(...components) - 1), `${name} unit length`).toBeLessThan(1e-9);
    }
    expect(driver.stats().animated).toBe(1);
  });
});

// ── ANIM-002 gates: speed bands, run hysteresis, the crouch stride, the second breath ───────────────
//
// D-759 / ALIVE-7 (`docs/packets/ANIM-002.md`). Every amplitude and cadence asserted below is asserted against
// the range the shipped table itself quotes for the band being measured, so CR-4-7 re-authoring a number moves
// the gate with it instead of breaking it.

/**
 * The three speeds the band table is keyed against: `PLAYER_MOVE_TUNING` (`PLY-006`) authors Roger's walk and
 * run at `packages/game-core/src/player/tuning.ts:88-91`, and `PLAYER_CROWD_TUNING` walks the hallway at
 * `WALK_SPEED` (the fixture constant above, `CRWD-001` F-1). A-0 pins the shipped thresholds against all three,
 * so a retune on either side that would put a band on the wrong gait fails a gate rather than shipping a
 * walk-speed body animated out of the run row.
 */
const AUTHORED_WALK_SPEED = 3.2;
const AUTHORED_RUN_SPEED = 5.6;
/** The band rows; every range the A-gates read comes from here rather than from a literal in this file. */
const BANDS = LOCOMOTION_TUNING.bands;
const RUN_ENTER = LOCOMOTION_TUNING.runBandEnterSpeedMetresPerSecond;
const RUN_EXIT = LOCOMOTION_TUNING.runBandExitSpeedMetresPerSecond;
/**
 * Dead centre of the hysteresis window, so the gates that park a body "between the thresholds" still mean that
 * after CR-4-7 moves either of them.
 */
const WINDOW_SPEED = (RUN_ENTER + RUN_EXIT) / 2;

/** The shipped table with the fields in `overrides` dialled and everything else as shipped. */
function dial(overrides: Partial<LocomotionTuning>): LocomotionTuning {
  return { ...LOCOMOTION_TUNING, ...overrides };
}

/**
 * The shipped table with `band`'s row moved into the `walk` slot — the probe for anything `PLY-007`'s S-4 would
 * otherwise smother.
 *
 * At a saturated stance `towardsCrouch` *replaces* the stride with the authored posture, which is exactly what
 * S-4 asserts, and it means no band's leg swing is readable off a fully crouched pose: the thigh there reads
 * PLY-007's `crouchPose.legUpperL`, which is that packet's number to assert and not this row's. Dialling a row
 * into the walk slot runs the same integrator on the same numbers with the stance blend at zero, which is the
 * only way to measure what the `crouch` row itself contributes. Where a gate needs the stance path instead —
 * the phase in A-3, the pelvis sign in A-2, the driver's tally in A-7 — it dials nothing.
 */
function rowAsWalk(band: GaitBand): LocomotionTuning {
  return dial({ bands: { ...BANDS, walk: BANDS[band] } });
}

/** Cycles a wrapping phase advanced between two samples: a wrap counts forward, and never backwards. */
function forwardCycles(previousPhase: number, phase: number): number {
  const delta = phase - previousPhase;
  return (delta < 0 ? delta + TAU : delta) / TAU;
}

/** One band, measured through the gait that animates it. */
interface BandSample {
  /** Peak `|leg_upper_l.pitch|` over the sampled window, radians. */
  readonly peakThighRad: number;
  /** Cycles completed per second, counted off the integrated phase rather than timed off a sine. */
  readonly cyclesPerSecond: number;
  /** Metres travelled per cycle — what the stride reaching the integrator was actually worth. */
  readonly metresPerCycle: number;
  /** The pelvis pitch of the last sampled frame: constant at cruise, since turn and acceleration are zero. */
  readonly hipsPitchRad: number;
}

/**
 * Run a body at a steady `speed` long enough for every blend to arrive, then measure a long window of the pose
 * the band table gives it. The window is 10 s by default because the slowest cadence in the table is half that;
 * a band sampled over less than one cycle of itself has not been measured.
 */
function sampleBand(
  speed: number,
  tuning: LocomotionTuning = LOCOMOTION_TUNING,
  stance: CharacterStance = "stand",
  frames = 600,
): BandSample {
  const state = createGaitState();
  const motion = motionAt(speed);
  for (let frame = 0; frame < 240; frame += 1) stepGait(state, motion, FRAME_SECONDS, tuning, stance);
  let peakThighRad = 0;
  let cycles = 0;
  let hipsPitchRad = 0;
  let previousPhase = state.walkPhase;
  for (let frame = 0; frame < frames; frame += 1) {
    const pose = stepGait(state, motion, FRAME_SECONDS, tuning, stance);
    peakThighRad = Math.max(peakThighRad, Math.abs(pose.legUpperL.pitch));
    hipsPitchRad = pose.hips.pitch;
    cycles += forwardCycles(previousPhase, state.walkPhase);
    previousPhase = state.walkPhase;
  }
  const seconds = frames * FRAME_SECONDS;
  return {
    peakThighRad,
    cyclesPerSecond: cycles / seconds,
    metresPerCycle: (speed * seconds) / cycles,
    hipsPitchRad,
  };
}

/**
 * Each band, the table its measurement needs, and — below — the speed that table quotes for itself. One list, so
 * the amplitude half of A-1 and the cadence half of A-2 cannot drift apart from each other or from the table.
 *
 * The `crouch` row is the one entry that dials: its shape only reaches a pose on the frames `towardsCrouch` has
 * not saturated, so its quoted range is read with the row in the walk slot (see {@link rowAsWalk}) and its
 * stride is checked on the real stance path in A-3 instead.
 */
const BAND_SAMPLES: ReadonlyArray<readonly [band: GaitBand, tuning: LocomotionTuning]> = [
  ["walk", LOCOMOTION_TUNING],
  ["run", LOCOMOTION_TUNING],
  ["crouch", rowAsWalk("crouch")],
];

describe("ANIM-002 gates — gait bands, run hysteresis, crouch stride, second breath (D-759)", () => {
  it("A-0 — the walk row is ANIM-001's table, and the run thresholds bracket the authored gaits", () => {
    // BD-1's guard. `bands.walk` is the second home of four numbers the flat table already carries, which is
    // only safe while they are the same numbers; F-2 proposes deleting one copy, and until then this is the pin
    // that keeps ANIM-001's V-1 / V-2 / V-4 measuring the walk they have always measured.
    expect(BANDS.walk.strideLengthMetres).toBe(LOCOMOTION_TUNING.strideLengthMetres);
    expect(BANDS.walk.legSwingAmplitudeRad).toBe(LOCOMOTION_TUNING.legSwingAmplitudeRad);
    expect(BANDS.walk.kneeFlexAmplitudeRad).toBe(LOCOMOTION_TUNING.kneeFlexAmplitudeRad);
    expect(BANDS.walk.armSwingRatio).toBe(LOCOMOTION_TUNING.armSwingRatio);

    // BD-6: the two pitches the bands add have no flat-table counterpart, and both stay zero on the walk row.
    // A cruise lean in the walk band would be a walk retune — V-4 asserts a walking torso at constant speed
    // inside `idleBreathPitchRad` — so a lean is CR-4-7's to add and not this row's to slip in.
    expect(BANDS.walk.hipPitchRad).toBe(0);
    expect(BANDS.walk.forwardLeanRad).toBe(0);
    expect(BANDS.crouch.forwardLeanRad).toBe(0); // `crouchPose.torso` already carries the authored hinge
    expect(BANDS.idle.legSwingAmplitudeRad).toBe(0); // standing is the two breaths, not a walk slowed down

    // The hysteresis pair, against the three speeds the game actually authors. This pairing is the clause the
    // first candidate (BD-2's 2.4 / 2.0) failed: at those numbers Roger's authored walk was already past the
    // run threshold, so V-1 through V-4 measured a walk no player ever sees. See the verification record.
    expect(RUN_EXIT).toBeLessThan(RUN_ENTER);
    expect(RUN_EXIT).toBeGreaterThan(AUTHORED_WALK_SPEED);
    expect(RUN_ENTER).toBeLessThan(AUTHORED_RUN_SPEED);
    expect(RUN_EXIT).toBeGreaterThan(WALK_SPEED);

    // Three authored gaits, three different rows, with room on both sides of every boundary.
    expect(gaitBandOf(WALK_SPEED)).toBe("walk");
    expect(gaitBandOf(AUTHORED_WALK_SPEED)).toBe("walk");
    expect(gaitBandOf(AUTHORED_RUN_SPEED)).toBe("run");

    // And each band's own sample speed selects the band it is a row for: the table cannot quote a range for a
    // row its own thresholds would never pick.
    for (const [band, tuning] of BAND_SAMPLES) {
      const row = BANDS[band];
      const stance: CharacterStance = band === "crouch" ? "crouch" : "stand";
      expect(gaitBandOf(row.cadenceSampleSpeedMetresPerSecond, stance, false, tuning)).toBe(band);
    }
  });

  it("A-1 — the speed says the band, the stance outranks it, and every band swings inside its own range", () => {
    // The exit gate's first clause, one row at a time.
    expect(gaitBandOf(WALK_SPEED)).toBe("walk");
    expect(gaitBandOf(AUTHORED_RUN_SPEED)).toBe("run");
    expect(gaitBandOf(0.5, "crouch")).toBe("crouch");
    expect(gaitBandOf(0)).toBe("idle");
    expect(gaitBandOf(LOCOMOTION_TUNING.idleBlendIdleSpeed / 2)).toBe("idle");

    // BD-3's precedence, spelled out: a knockback slides a bent body through run speed, and the pose stream
    // would say "running" while the game says "crouching". Posture is told to the renderer, speed is guessed,
    // so posture wins — and the `crouch` row's cadence is then what carries the movement.
    expect(gaitBandOf(AUTHORED_RUN_SPEED, "crouch")).toBe("crouch");
    expect(gaitBandOf(0, "crouch")).toBe("crouch");

    // At the thresholds themselves. Both boundaries are inclusive, and inside the window the caller's previous
    // band decides — that is the whole of BD-2, and `walk` is the safe side to fail to.
    expect(gaitBandOf(RUN_ENTER - 1e-9, "stand", false)).toBe("walk");
    expect(gaitBandOf(RUN_ENTER, "stand", false)).toBe("run");
    expect(gaitBandOf(WINDOW_SPEED, "stand", true)).toBe("run");
    expect(gaitBandOf(WINDOW_SPEED, "stand", false)).toBe("walk");
    expect(gaitBandOf(RUN_EXIT + 1e-9, "stand", true)).toBe("run");
    expect(gaitBandOf(RUN_EXIT, "stand", true)).toBe("walk");

    // The pure function and a real gait agree once the gait has had frames to make up its own mind.
    const selected: ReadonlyArray<readonly [speed: number, stance: CharacterStance, band: GaitBand]> = [
      [WALK_SPEED, "stand", "walk"],
      [AUTHORED_WALK_SPEED, "stand", "walk"],
      [AUTHORED_RUN_SPEED, "stand", "run"],
      [0.5, "crouch", "crouch"],
      [0, "stand", "idle"],
    ];
    for (const [speed, stance, band] of selected) {
      const state = createGaitState();
      const motion = motionAt(speed);
      for (let frame = 0; frame < 40; frame += 1) {
        stepGait(state, motion, FRAME_SECONDS, LOCOMOTION_TUNING, stance);
      }
      expect(state.band, `${speed} m/s, crouched=${String(stance === "crouch")}`).toBe(band);
    }

    // "each with amplitudes inside the tuning table's documented ranges": the peak of the same thigh V-1
    // measures, against the range the band actually being animated quotes for itself.
    for (const [band, tuning] of BAND_SAMPLES) {
      const row = BANDS[band];
      const sample = sampleBand(row.cadenceSampleSpeedMetresPerSecond, tuning);
      const [floor, ceiling] = row.amplitudeRange;
      expect(sample.peakThighRad, `${band} peak thigh`).toBeGreaterThanOrEqual(floor);
      expect(sample.peakThighRad, `${band} peak thigh`).toBeLessThanOrEqual(ceiling);
    }

    // The one amplitude a saturated crouch stance does write is PLY-007's, untouched by this packet: the thigh
    // there is the authored bend, not a smaller stride. S-4 asserts the pose; this says ANIM-002 left it alone.
    expect(sampleBand(0.5, LOCOMOTION_TUNING, "crouch").peakThighRad).toBeCloseTo(
      LOCOMOTION_TUNING.crouchPose.legUpperL.pitch,
      9,
    );
  });

  it("A-2 — cadence per band comes from its stride, and the pelvis pitch signs are per band", () => {
    for (const [band, tuning] of BAND_SAMPLES) {
      const row = BANDS[band];
      const sample = sampleBand(row.cadenceSampleSpeedMetresPerSecond, tuning);
      const [floor, ceiling] = row.cadenceRange;
      expect(sample.cyclesPerSecond, `${band} cycles per second`).toBeGreaterThanOrEqual(floor);
      expect(sample.cyclesPerSecond, `${band} cycles per second`).toBeLessThanOrEqual(ceiling);
      // The mechanism, not just the number: the cadence is the row's stride divided into the distance, so a
      // band that stopped reading its own stride would show up here and not in the range check.
      expect(sample.metresPerCycle, `${band} metres per cycle`).toBeCloseTo(row.strideLengthMetres, 6);
    }

    // The order CR-4-7 asked the bands to keep (BD-9): stride and thigh amplitude both climb walk → run, and the
    // crouch is the small stride at the small amplitude. `sampleBand`'s comment explains why the crouch half of
    // these two comparisons is only readable with the row dialled into the walk slot.
    expect(BANDS.crouch.strideLengthMetres).toBeLessThan(BANDS.walk.strideLengthMetres);
    expect(BANDS.walk.strideLengthMetres).toBeLessThan(BANDS.run.strideLengthMetres);
    expect(BANDS.crouch.legSwingAmplitudeRad).toBeLessThan(BANDS.walk.legSwingAmplitudeRad);
    expect(BANDS.walk.legSwingAmplitudeRad).toBeLessThan(BANDS.run.legSwingAmplitudeRad);

    // A-2's pose half, at cruise so the acceleration lean and the turn lean are both zero and what is left is
    // the row. The walk pelvis is the pre-band zero V-2 reads at 1 m/s; the run pelvis tilts into its stride;
    // the crouch row's own value is read the same dialled way the amplitudes are, because on the stance path
    // `towardsCrouch` replaces the pelvis with `crouchPose.hips` at saturation — which is S-5's, not this
    // row's, and is the reason F-1 is filed.
    expect(sampleBand(BANDS.walk.cadenceSampleSpeedMetresPerSecond).hipsPitchRad).toBeCloseTo(
      BANDS.walk.hipPitchRad,
      8,
    );
    expect(sampleBand(BANDS.run.cadenceSampleSpeedMetresPerSecond).hipsPitchRad).toBeCloseTo(
      BANDS.run.hipPitchRad,
      8,
    );
    const crouchRow = sampleBand(
      BANDS.crouch.cadenceSampleSpeedMetresPerSecond,
      rowAsWalk("crouch"),
    );
    expect(crouchRow.hipsPitchRad).toBeCloseTo(BANDS.crouch.hipPitchRad, 8);
    expect(BANDS.crouch.hipPitchRad).toBeGreaterThan(0);

    // On the stance path the same tilt eases in, keeps its sign the whole way, and converges on the row's own
    // value — the row's contribution, that is: PLY-007's authored bend is put on top of it at write time by
    // `towardsCrouch` in `gait.ts`, which is S-5's to assert and the reason F-1 is filed.
    const stanceState = createGaitState();
    const crouchMotion = motionAt(0.5);
    let stancePeak = 0;
    let stanceFinal = 0;
    for (let frame = 0; frame < 240; frame += 1) {
      const pose = stepGait(stanceState, crouchMotion, FRAME_SECONDS, LOCOMOTION_TUNING, "crouch");
      expect(pose.hips.pitch, `frame ${frame} pelvis`).toBeGreaterThan(0);
      stancePeak = Math.max(stancePeak, pose.hips.pitch);
      stanceFinal = pose.hips.pitch;
    }
    expect(stanceState.band).toBe("crouch");
    expect(stanceState.stanceBlend).toBeGreaterThan(0.999);
    const authoredCrouchPelvis = LOCOMOTION_TUNING.crouchPose.hips.pitch;
    // At saturation the pelvis is PLY-007's authored tilt — 0.1 rad — and not this row's 0.22, because
    // `towardsCrouch` (`gait.ts`) replaces the joint rather than mixing with it. That is why the row's own
    // value had to be read dialled above, and the disagreement between the two is findings F-1 and F-6.
    expect(stanceFinal).toBeCloseTo(authoredCrouchPelvis, 6);
    // The disagreement is visible, not just clerical: partway up the ease the row's tilt is already in while the
    // authored bend has not fully taken over, so the pelvis peaks between the two and settles back. Pinned as a
    // fact of the shipped gait, not as an endorsement: measured peak on this tree is 0.110-0.115 rad.
    // When F-1 or F-6 lands, that overshoot is what should disappear.
    expect(stancePeak).toBeGreaterThan(authoredCrouchPelvis);
    expect(stancePeak).toBeLessThan(BANDS.crouch.hipPitchRad);
    expect(stancePeak).toBeLessThan(authoredCrouchPelvis * 1.25);
  });

  it("A-3 — phase advances monotonically in every band, and the crouch costs more cycles per metre", () => {
    const gaits: ReadonlyArray<readonly [band: GaitBand, speed: number]> = [
      ["walk", 1.0],
      ["run", AUTHORED_RUN_SPEED],
      ["crouch", 0.5],
    ];
    const cyclesPerMetre: Record<GaitBand, number> = { idle: 0, walk: 0, run: 0, crouch: 0 };
    for (const [band, speed] of gaits) {
      const stance: CharacterStance = band === "crouch" ? "crouch" : "stand";
      const state = createGaitState();
      const motion = motionAt(speed);
      // 400 frames before measuring: every blend in the state — walk, band, stance — has to have arrived, or
      // the stride being integrated is still a mix and the exact comparison below is comparing the wrong thing.
      for (let frame = 0; frame < 400; frame += 1) {
        stepGait(state, motion, FRAME_SECONDS, LOCOMOTION_TUNING, stance);
      }
      expect(state.band).toBe(band);
      const start = state.walkPhase;
      let unwrapped = start;
      let travelled = 0;
      let worstForwardStep = Infinity;
      // 88 frames at run speed crosses five wraps; the wrap is handled here, not hidden.
      for (let frame = 0; frame < 88; frame += 1) {
        const before = state.walkPhase;
        stepGait(state, motion, FRAME_SECONDS, LOCOMOTION_TUNING, stance);
        const forward = forwardCycles(before, state.walkPhase) * TAU;
        worstForwardStep = Math.min(worstForwardStep, forward);
        unwrapped += forward;
        travelled += motion.travelledMetres;
      }
      // "monotonically advanced phase": the worst single frame still carried its share of the stride — the
      // phase neither stalled nor stepped back across a wrap or a band boundary.
      expect(worstForwardStep, `${band} worst frame step`).toBeGreaterThan(0);
      // And the total is exactly what the row's stride says it should be: AD-1's distance rule, one row per
      // band. This is V-6 with the crouch and run rows substituted for the walk stride.
      expect(unwrapped - start).toBeCloseTo((TAU * travelled) / BANDS[band].strideLengthMetres, 8);
      cyclesPerMetre[band] = (unwrapped - start) / TAU / travelled;
    }

    // The crouch clause of the exit gate: at a constant speed the `crouch` row costs more cycles per metre than
    // the `walk` row — the short stride is what makes small steps read as small steps — and the run row costs
    // fewer. The phase stayed monotone inside each measurement above.
    expect(cyclesPerMetre.crouch).toBeGreaterThan(cyclesPerMetre.walk);
    expect(cyclesPerMetre.run).toBeLessThan(cyclesPerMetre.walk);
  });

  it("A-4 — the run band lags behind the walk band on the way down", () => {
    // Entered through the driver, because that is where hysteresis could actually go wrong: `CharacterLocomotion`
    // owns the speed estimate and the per-instance `GaitState`, and a body coasting through the window is the
    // case the window exists for.
    for (const from of [AUTHORED_RUN_SPEED, WALK_SPEED]) {
      const driver = new CharacterLocomotion();
      const tree = bipedTree();
      const hips = jointOf(tree, "hips");
      const thigh = jointOf(tree, "legUpperL");
      const bands: Record<GaitBand, number> = { idle: 0, walk: 0, run: 0, crouch: 0 };
      let clockMs = 0;
      let travelled = 0;
      let previousHip = 0;
      let previousThigh = 0;
      let maxHipJump = 0;
      let maxThighJump = 0;
      const drive = (speed: number, frames: number): void => {
        for (let frame = 0; frame < frames; frame += 1) {
          clockMs += FRAME_MS;
          travelled += speed * FRAME_SECONDS;
          driver.startFrame(clockMs);
          expect(driver.apply(tree.root, worldAt(travelled, 0), "stand")).toBe(true);
          const tally = driver.stats().bands;
          for (const band of ["idle", "walk", "run", "crouch"] as const) bands[band] += tally[band];
          const hip = pitchOf(hips, true);
          const swing = pitchOf(thigh, false);
          maxHipJump = Math.max(maxHipJump, Math.abs(hip - previousHip));
          maxThighJump = Math.max(maxThighJump, Math.abs(swing - previousThigh));
          previousHip = hip;
          previousThigh = swing;
        }
      };
      // Arrive at the window from one side with the tally dark, then sit in it for half a second counting — far
      // past the run row's 0.18 s ease, so what survives is the lag and not an ease still running. The approach
      // has to be dark because the estimator ramps its speed estimate up from a standing start: those frames
      // really are the walk band, on the way to the run band, and are not this gate's question.
      drive(from, 90);
      for (const band of ["idle", "walk", "run", "crouch"] as const) bands[band] = 0;
      drive(WINDOW_SPEED, 30);
      if (from > WALK_SPEED) {
        // Coasting down from the authored run speed: the body stays on the run row inside the window, and the
        // pelvis stays tilted into a stride the pre-band gait would have already dropped.
        expect(bands.walk).toBe(0);
        expect(bands.run).toBeGreaterThanOrEqual(28);
        expect(pitchOf(hips, true)).toBeGreaterThan(BANDS.walk.hipPitchRad);
      } else {
        // Walking up into the same numbers: the window is not an invitation to run. `walk` is the safe side to
        // fail to (BD-2), and that is only true if this half of the window is as quiet as the other.
        expect(bands.run).toBe(0);
        expect(bands.walk).toBeGreaterThanOrEqual(28);
      }
      // The switch itself is invisible: the rows ease through `bandBlendTauSeconds`, so the largest single-frame
      // move anywhere in the sweep stays a fraction of the 1.0 rad per-joint clamp `joints.ts` enforces.
      expect(maxHipJump).toBeLessThan(0.2);
      expect(maxThighJump).toBeLessThan(0.6);
    }
  });

  it("A-5 — walk → run → walk keeps the phase continuous and the stride inside the two rows", () => {
    // The same sweep on the pure gait, where the expectation can be recomputed frame by frame: a body crossing
    // the run boundary mid-cycle must neither drop nor rewind part of that cycle, and the only strides allowed
    // into the integrator are the table's own two (BD-4).
    const state = createGaitState();
    const RAMP_FRAMES = 300;
    let expectedCycles = 0;
    let actualCycles = 0;
    let worstForwardStep = Infinity;
    let minStride = Infinity;
    let maxStride = 0;
    let sawRun = false;
    let previousPhase = state.walkPhase;
    for (let frame = 0; frame < RAMP_FRAMES * 2; frame += 1) {
      // One continuous ramp: 5 s from the crowd walk to the authored run, 5 s back, no steps anywhere in it.
      const ramp = frame < RAMP_FRAMES ? frame / RAMP_FRAMES : (RAMP_FRAMES * 2 - frame) / RAMP_FRAMES;
      const motion = motionAt(WALK_SPEED + (AUTHORED_RUN_SPEED - WALK_SPEED) * ramp);
      stepGait(state, motion, FRAME_SECONDS, LOCOMOTION_TUNING, "stand");
      const forward = forwardCycles(previousPhase, state.walkPhase);
      previousPhase = state.walkPhase;
      sawRun = sawRun || state.band === "run";
      worstForwardStep = Math.min(worstForwardStep, forward);
      // The frame's metres divided by the frame's phase step is the stride that actually reached the
      // integrator. It has to stay between the two rows it is allowed to mix: never zero, never negative.
      const stride = motion.travelledMetres / forward;
      minStride = Math.min(minStride, stride);
      maxStride = Math.max(maxStride, stride);
      // ...and the expectation, computed from the mix rather than from the answer: the walk stride eased toward
      // the run stride by `runBlend`, which `stepGait` resolves before it integrates (gait.ts BD-4 block).
      expectedCycles +=
        motion.travelledMetres /
        (BANDS.walk.strideLengthMetres +
          (BANDS.run.strideLengthMetres - BANDS.walk.strideLengthMetres) * state.runBlend);
      actualCycles += forward;
    }
    expect(sawRun).toBe(true);
    expect(state.band).toBe("walk"); // and it came back down
    expect(worstForwardStep).toBeGreaterThan(0); // no rewind, no stall, no phase reset
    expect(minStride).toBeGreaterThanOrEqual(BANDS.walk.strideLengthMetres - 1e-9);
    expect(maxStride).toBeLessThanOrEqual(BANDS.run.strideLengthMetres + 1e-9);
    // Ten seconds of a distance-driven gait crossing its own band boundary twice, worth exactly the sum of the
    // frames' strides — 17 cycles at the walk stride, and not one of them dropped or rewound by the swap.
    expect(actualCycles).toBeCloseTo(expectedCycles, 9);
  });

  it("A-6 — zero speed decays to the idle band with two breaths and no divide-by-zero", () => {
    const state = createGaitState();
    for (let frame = 0; frame < 120; frame += 1) {
      stepGait(state, motionAt(1), FRAME_SECONDS, LOCOMOTION_TUNING, "stand");
    }
    const stopped = motionAt(0);
    let pose = stepGait(state, stopped, FRAME_SECONDS, LOCOMOTION_TUNING, "stand");
    for (let frame = 1; frame < 300; frame += 1) {
      pose = stepGait(state, stopped, FRAME_SECONDS, LOCOMOTION_TUNING, "stand");
    }
    expect(state.band).toBe("idle");
    // The legs are back on their rest pose *exactly*: `swing = min(1, speed / fullSwingSpeed)` zeroes the row
    // amplitudes, so this does not depend on how long the body has stood or on the blend's exponential tail.
    expect(Math.abs(pose.legUpperL.pitch)).toBe(0);
    expect(Math.abs(pose.legUpperR.pitch)).toBe(0);
    expect(Math.abs(pose.legLowerL.pitch)).toBe(0);
    expect(Math.abs(pose.legLowerR.pitch)).toBe(0);
    // The stride the phase is divided by is a row stride even at zero speed — never the body's own speed — so
    // nothing here divides by zero: the metres travelled are zero, the stride is 1.4 m, and the phase simply
    // does not move.
    expect(LOCOMOTION_TUNING.bands.walk.strideLengthMetres).toBeGreaterThan(0);
    const phaseAfterStop = state.walkPhase;
    for (let frame = 0; frame < 60; frame += 1) {
      stepGait(state, stopped, FRAME_SECONDS, LOCOMOTION_TUNING, "stand");
    }
    expect(state.walkPhase).toBe(phaseAfterStop);
    for (const [name, rotation] of Object.entries(pose)) {
      expect(Number.isFinite(rotation.pitch), name).toBe(true);
      expect(Number.isFinite(rotation.roll), name).toBe(true);
      expect(Number.isFinite(rotation.yaw), name).toBe(true);
    }

    // Two breaths at two rates, counted over a minute of standing so the difference is a count and not a guess:
    // the torso's `idleBreathHz`, and the pelvis's slower `idleSecondBreathHz`, each at its tuned amplitude.
    expect(LOCOMOTION_TUNING.idleSecondBreathHz).toBeLessThan(LOCOMOTION_TUNING.idleBreathHz / 2);
    const standingSeconds = 3600 * FRAME_SECONDS;
    let torsoCrossings = 0;
    let pelvisCrossings = 0;
    let breathPeak = 0;
    let secondPeak = 0;
    let previousTorso = pose.torso.pitch;
    let previousHips = pose.hips.pitch;
    for (let frame = 0; frame < 3600; frame += 1) {
      pose = stepGait(state, stopped, FRAME_SECONDS, LOCOMOTION_TUNING, "stand");
      if (previousTorso <= 0 && pose.torso.pitch > 0) torsoCrossings += 1;
      if (previousHips <= 0 && pose.hips.pitch > 0) pelvisCrossings += 1;
      previousTorso = pose.torso.pitch;
      previousHips = pose.hips.pitch;
      breathPeak = Math.max(breathPeak, Math.abs(pose.torso.pitch));
      secondPeak = Math.max(secondPeak, Math.abs(pose.hips.pitch));
    }
    // Breaths per second times the length of the window, to within the one crossing the window's own rising
    // edge can add. The claim is the ratio: the pelvis counts at a quarter of the torso's rate, not the same
    // rate with a smaller dial.
    expect(Math.abs(torsoCrossings - LOCOMOTION_TUNING.idleBreathHz * standingSeconds)).toBeLessThanOrEqual(1);
    expect(Math.abs(pelvisCrossings - LOCOMOTION_TUNING.idleSecondBreathHz * standingSeconds)).toBeLessThanOrEqual(1);
    expect(pelvisCrossings).toBeLessThan(torsoCrossings);
    expect(breathPeak).toBeGreaterThan(LOCOMOTION_TUNING.idleBreathPitchRad - 5e-4);
    expect(breathPeak).toBeLessThanOrEqual(LOCOMOTION_TUNING.idleBreathPitchRad + 1e-6);
    expect(secondPeak).toBeGreaterThan(LOCOMOTION_TUNING.idleSecondBreathPitchRad - 5e-4);
    expect(secondPeak).toBeLessThanOrEqual(LOCOMOTION_TUNING.idleSecondBreathPitchRad + 1e-6);
  });

  it("A-7 — the driver tallies every band, and a runner through the yaw seam stays finite", () => {
    // F-5's surface: `stats().bands`, which is how the V-7 hysteresis gate gets read at all — there is no debug
    // field for "which row is this body on" other than the pose itself. Two bodies, two bands, one frame.
    const driver = new CharacterLocomotion();
    const runner = bipedTree();
    const croucher = bipedTree();
    let clockMs = 0;
    let ranMetres = 0;
    let crouchedMetres = 0;
    for (let frame = 0; frame < 90; frame += 1) {
      clockMs += FRAME_MS;
      ranMetres += AUTHORED_RUN_SPEED * FRAME_SECONDS;
      crouchedMetres += 0.5 * FRAME_SECONDS;
      driver.startFrame(clockMs);
      expect(driver.apply(runner.root, worldAt(ranMetres, 0), "stand")).toBe(true);
      expect(driver.apply(croucher.root, worldAt(crouchedMetres, 5), "crouch")).toBe(true);
    }
    const tally = driver.stats().bands;
    expect(driver.stats().animated).toBe(2);
    // One body running, one crouching, this frame: a per-frame tally, not a lifetime one, and the run/crouch
    // pair proves the stance outranks the estimate inside the driver too (the croucher is never at 0 m/s).
    expect(tally.run).toBe(1);
    expect(tally.crouch).toBe(1);
    expect(tally.walk).toBe(0);
    expect(tally.idle).toBe(0);
    expect(tally.run + tally.crouch + tally.walk + tally.idle).toBe(2);

    // The ±π clause of the yaw-continuity gate: the estimator's turn rate is the wrapped change of heading, so
    // a body whose facing crosses the seam must not have that read as a half-turn, and the pose it writes must
    // stay finite. Thirty frames of turn at run speed, through the seam and past it.
    const seam = new CharacterLocomotion();
    const tree = bipedTree();
    let metres = 0;
    let yaw = Math.PI - 0.2;
    // Forty frames of straight running first: the estimator builds its speed estimate up from the seed, and a
    // body still climbing through the walk band is not the body this clause is about.
    for (let frame = 0; frame < 40; frame += 1) {
      clockMs += FRAME_MS;
      metres += AUTHORED_RUN_SPEED * FRAME_SECONDS;
      seam.startFrame(clockMs);
      expect(seam.apply(tree.root, worldAt(metres, 0, yaw), "stand")).toBe(true);
    }
    expect(seam.stats().bands.run).toBe(1);
    for (let frame = 0; frame < 30; frame += 1) {
      clockMs += FRAME_MS;
      metres += AUTHORED_RUN_SPEED * FRAME_SECONDS;
      yaw += 0.03; // past +π on frame ~4, and the wrapped side for the rest of the sweep
      seam.startFrame(clockMs);
      expect(seam.apply(tree.root, worldAt(metres, 0, yaw), "stand")).toBe(true);
      for (const [name, node] of Object.entries(tree.nodes)) {
        const parts = quaternionParts(node.quaternion);
        for (const component of parts) expect(Number.isFinite(component), `${name} on frame ${frame}`).toBe(true);
      }
      // The driver writes joints and never the instance root — the root is the renderer's transform, and the
      // gait must not fight it over who owns facing.
      expect(tree.root.quaternion.equals(new Quaternion()), `frame ${frame} root untouched`).toBe(true);
      expect(seam.stats().bands.run, `frame ${frame} band`).toBe(1);
    }
  });

  it("A-8 — the band machinery left the pre-band walk exactly where ANIM-001 shipped it", () => {
    // The no-regression clause. The pre-band gait is reconstructed rather than fetched from history: the flat
    // `ANIM-001` numbers with band fields no in-game speed could ever select — thresholds off the top of the
    // authored range, the row blend instantaneous, the run and crouch rows copies of the walk row, and neither
    // of BD-6's two new pitch terms present. V-7's `neverRanTuning()` is the same trick on the estimator side.
    const preBand: LocomotionTuning = {
      ...dial({
        runBandEnterSpeedMetresPerSecond: 1000,
        runBandExitSpeedMetresPerSecond: 999,
        bandBlendTauSeconds: 0,
        idleSecondBreathHz: 0,
        idleSecondBreathPitchRad: 0,
      }),
      bands: {
        ...BANDS,
        walk: { ...BANDS.walk, hipPitchRad: 0 },
        run: { ...BANDS.walk },
        crouch: { ...BANDS.walk },
      },
    };
    for (const speed of [1.0, WALK_SPEED, AUTHORED_WALK_SPEED]) {
      const shippedState = createGaitState();
      const legacyState = createGaitState();
      for (let frame = 0; frame < 120; frame += 1) {
        const motion = motionAt(speed);
        // The fifth argument omitted on the shipped call: the default stance is the whole surface V-2 drove.
        const shipped = stepGait(shippedState, motion, FRAME_SECONDS, LOCOMOTION_TUNING);
        const legacy = stepGait(legacyState, motion, FRAME_SECONDS, preBand, "stand");
        for (const [name, rotation] of Object.entries(shipped)) {
          const before = legacy[name as keyof GaitPose];
          if (name === "hips") {
            // The one difference this packet intends on a walking body, and it is bounded by the gate that
            // allows it: BD-6's second breath is applied under `1 - walk`, and at these speeds the walk blend
            // has not fully saturated, so a fraction of it still reaches the pelvis. Anything the band's own
            // tilt contributed here would break this bound — `bands.walk.hipPitchRad` is pinned to zero by A-0.
            expect(Math.abs(rotation.pitch - before.pitch), `${speed} m/s ${name}.pitch`).toBeLessThan(
              LOCOMOTION_TUNING.idleSecondBreathPitchRad * (1 - shippedState.blend) + 1e-12,
            );
          } else {
            expect(Math.abs(rotation.pitch - before.pitch), `${speed} m/s ${name}.pitch`).toBeLessThan(1e-12);
          }
          expect(Math.abs(rotation.roll - before.roll), `${speed} m/s ${name}.roll`).toBeLessThan(1e-12);
          expect(Math.abs(rotation.yaw - before.yaw), `${speed} m/s ${name}.yaw`).toBeLessThan(1e-12);
        }
        expect(shippedState.walkPhase).toBeCloseTo(legacyState.walkPhase, 12);
      }
    }
  });
});
// ── CHAR-005: the stance has to reach the pixels ────────────────────────────────────────────────────
//
// `PLY-007` proved the stance reaches the pose numbers. This packet's falsifier is one step further along the
// pipe: the stance changes in the render data and the *drawn* body is the one that was already there. So every
// gate below reads the scene graph — the quaternions actually written on nodes, the scale actually written on
// the instance — and not one of them reads a `GaitPose`.
//
// They also pin the edges of the one channel `CHAR-005` adds. The committed rigs are rigid node chains
// (`tuning.crouchSilhouetteYScale`'s note carries the evidence), so rotations cannot shorten a body and the
// driver now also writes the instance's `scale.y`. Two claims need gates because of that: the body really does
// draw shorter, and nothing else moved — no bone changed position, no instance changed width, no prop was touched.

/**
 * Where each fixture bone sits relative to its parent, in metres.
 *
 * {@link bipedTree} hangs every node at the origin, which is right for rotation gates and useless for a gate
 * about height. These offsets make the same tree a 1.00 m body — hips 0.95 up, head 0.30 over the torso, shin
 * 0.45 under the thigh — so "the drawn body got shorter" is a measurement, not a restatement of `scale.y`.
 * Programmer placeholder proportions, the same family as the tuning numbers.
 */
const FIXTURE_BONES: Readonly<Record<BipedJoint, readonly [number, number, number]>> = {
  hips: [0, 0.95, 0],
  torso: [0, 0.25, 0],
  head: [0, 0.3, 0],
  armUpperL: [0.22, 0, 0],
  armUpperR: [-0.22, 0, 0],
  armLowerL: [0, -0.28, 0],
  armLowerR: [0, -0.28, 0],
  legUpperL: [0.1, 0, 0],
  legUpperR: [-0.1, 0, 0],
  legLowerL: [0, -0.45, 0],
  legLowerR: [0, -0.45, 0],
};

/** {@link bipedTree} with the fixture body's proportions, at whatever scale the "asset" was authored. */
function riggedBody(baseScaleY = 1): BipedTree {
  const tree = bipedTree();
  for (const [joint, offset] of Object.entries(FIXTURE_BONES) as [
    BipedJoint,
    readonly [number, number, number],
  ][]) {
    const node = jointOf(tree, joint);
    node.position.set(offset[0], offset[1], offset[2]);
  }
  tree.root.scale.set(1, baseScaleY, 1);
  return tree;
}

/** Metres between the lowest and the highest joint of a fixture body, in world space, as drawn right now. */
function drawnHeight(tree: BipedTree): number {
  tree.root.updateWorldMatrix(true, true);
  const scratch = new Vector3();
  let low = Number.POSITIVE_INFINITY;
  let high = Number.NEGATIVE_INFINITY;
  for (const node of Object.values(tree.nodes)) {
    const { y } = node.getWorldPosition(scratch);
    low = Math.min(low, y);
    high = Math.max(high, y);
  }
  return high - low;
}

/** Radians one joint node is turned between two drawings of the same body — stance-blind, axis-blind. */
function turnedBetween(a: Object3D, b: Object3D): number {
  return a.quaternion.angleTo(b.quaternion);
}

/** A fixture body and the stance its controller is holding, so one frame loop can drive several of them. */
interface DrivenBody {
  readonly tree: BipedTree;
  stance: CharacterStance;
}

/**
 * Hold these stances, standing still, for `frames` frames — one `startFrame` per frame with every body placed
 * inside it, the shape `ThreeRenderer.update()`/`placeTransform()` produce (V-9) and the only shape that lets
 * two bodies share one driver's clock instead of being fed a zero delta every other frame.
 */
function holdPoses(
  driver: CharacterLocomotion,
  bodies: readonly DrivenBody[],
  fromFrame: number,
  frames: number,
): void {
  for (let offset = 0; offset < frames; offset += 1) {
    driver.startFrame((fromFrame + offset) * FRAME_MS);
    for (const body of bodies) {
      expect(driver.apply(body.tree.root, worldAt(0, 0), body.stance), `frame ${fromFrame + offset}`).toBe(true);
    }
  }
}

/** Long enough for `crouchBlendTauSeconds` at 60 Hz to saturate: about thirty time constants. */
const SETTLE_FRAMES = 300;

describe("the stance reaches the drawing (CHAR-005: no clip, so the rig itself has to change)", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("C-1 — the falsifier: one world transform drawn standing and drawn crouched is not one drawing", () => {
    const driver = new CharacterLocomotion();
    const bodies: DrivenBody[] = [
      { tree: riggedBody(), stance: "stand" },
      { tree: riggedBody(), stance: "stand" },
    ];
    // Two bodies, one clock, one identical transform: everything asserted below differs by the stance argument
    // and by nothing else, which is what makes this the falsifier rather than a fixture.
    holdPoses(driver, bodies, 0, SETTLE_FRAMES);
    bodies[1]!.stance = "crouch";
    holdPoses(driver, bodies, SETTLE_FRAMES, SETTLE_FRAMES);

    const standing = bodies[0]!.tree;
    const crouched = bodies[1]!.tree;

    // What the crouched body is drawn as, joint by joint, read off the nodes with the same sign table the
    // ANIM/PLY gates use. A saturated stance replaces the pose (`S-4`), so these are the authored angles —
    // signs and all — rather than a difference that depends on what the standing body happened to be doing.
    const drawn = semanticPitches(crouched);
    for (const joint of BIPED_V1_REQUIRED_JOINTS) {
      expect(drawn[joint], `${joint} drawn at its authored crouch pitch`).toBeCloseTo(
        CROUCH[joint].pitch,
        6,
      );
    }

    // And the pair is not one drawing: every joint the stance turns is turned by at least three degrees on
    // screen. The forearms pay for `elbowFlexRad` here — a standing body already holds its elbows at 0.25 rad,
    // so the forearm's *difference* (0.45) is smaller than its authored angle (0.7) — which is why this loop
    // measures the visible gap and the loop above owns the exact angles.
    for (const joint of BIPED_V1_REQUIRED_JOINTS) {
      const delta = turnedBetween(jointOf(standing, joint), jointOf(crouched, joint));
      expect(delta, `${joint} is different on screen, not only in the numbers`).toBeGreaterThan(0.05);
    }

    // The rotations are the half `PLY-007` could already see. This is the half that was missing: at the same
    // transform, on the same frame, the drawn body is smaller.
    expect(standing.root.scale.y).toBe(1);
    expect(crouched.root.scale.y).toBeLessThan(standing.root.scale.y);

    for (const [name, node] of Object.entries(crouched.nodes)) {
      for (const component of quaternionParts(node.quaternion)) {
        expect(Number.isFinite(component), `${name} quaternion`).toBe(true);
      }
    }
    expect(Number.isFinite(crouched.root.scale.y)).toBe(true);
    expect(driver.stats().animated).toBe(2);
  });

  it("C-2 — a crouch draws a shorter body, and shortens it along one axis only", () => {
    const driver = new CharacterLocomotion();
    const bodies: DrivenBody[] = [
      { tree: riggedBody(), stance: "stand" },
      { tree: riggedBody(), stance: "crouch" },
    ];
    const upright = drawnHeight(bodies[0]!.tree);
    // The fixture body is exactly a metre joint to joint before anything drives it, so every ratio below is a
    // height and not a coincidence of the offsets.
    expect(upright).toBeGreaterThan(0.98);
    expect(upright).toBeLessThan(1.02);

    holdPoses(driver, bodies, 0, SETTLE_FRAMES);

    const lowered = drawnHeight(bodies[1]!.tree);
    // Down by at least a fifth of the body — the silhouette cue, with the fold of the knees doing the rest —
    // and not flat on the floor, which would read as a bug rather than as a stance.
    expect(lowered).toBeLessThanOrEqual(0.8 * upright);
    expect(lowered).toBeGreaterThanOrEqual(0.35 * upright);

    const root = bodies[1]!.tree.root;
    expect(root.scale.y).toBeCloseTo(LOCOMOTION_TUNING.crouchSilhouetteYScale, 10);
    // Width is never written: shoulders and hips stay as wide as the asset made them, so a crouched body
    // becomes a lower body rather than a thinner character.
    expect(root.scale.x).toBe(1);
    expect(root.scale.z).toBe(1);
  });

  it("C-3 — the silhouette and the pose are one eased blend, frame for frame", () => {
    const driver = new CharacterLocomotion();
    const tree = riggedBody();
    // The same stance stepped on a state object in lockstep is the blend the driver must be drawing from. If
    // the two channels ever ease on different curves, this is the gate that says so.
    const state = createGaitState();
    let previous = 1;
    for (let frame = 0; frame < SETTLE_FRAMES; frame += 1) {
      driver.startFrame(frame * FRAME_MS);
      expect(driver.apply(tree.root, worldAt(0, 0), "crouch")).toBe(true);
      // The driver's own clock, stepped in lockstep: frame 0 opens with zero elapsed time, so its blend does
      // not move until there is a delta to ease over. Stepping a full frame here would make the harness and the
      // driver disagree on the first frame, and the gate would be testing the harness.
      stepGait(state, STILL, frame === 0 ? 0 : FRAME_SECONDS, LOCOMOTION_TUNING, "crouch");

      const expected = stanceSilhouetteYScale(state.stanceBlend, LOCOMOTION_TUNING);
      expect(tree.root.scale.y, `frame ${frame} draws the height its stance blend asks for`).toBeCloseTo(
        expected,
        12,
      );
      expect(tree.root.scale.y, `frame ${frame} sinks no further than the frame before`).toBeLessThanOrEqual(
        previous + 1e-12,
      );
      previous = tree.root.scale.y;
    }
    // Monotone down, and it arrives at the tuned height without overshooting it.
    expect(previous).toBeLessThan(1);
    expect(previous).toBeCloseTo(LOCOMOTION_TUNING.crouchSilhouetteYScale, 10);
  });

  it("C-4 — bones keep their positions, and the instance keeps the renderer's position and facing", () => {
    const tree = riggedBody();
    const driver = new CharacterLocomotion();
    holdPoses(driver, [{ tree, stance: "crouch" }], 0, SETTLE_FRAMES);

    // WS4 AD-10 stays honoured at CHAR-005: the crouch is rotations plus a silhouette scale, never a bone
    // offset. No `pelvis.y` compensation, no dropped hip — the joints keep the places the asset put them.
    for (const [joint, offset] of Object.entries(FIXTURE_BONES) as [
      BipedJoint,
      readonly [number, number, number],
    ][]) {
      expect(jointOf(tree, joint).position.toArray(), `${joint} position`).toEqual([...offset]);
    }

    // And the instance's own transform is still the renderer's to write: `placeVisual` owns position and
    // facing, and the driver took only the vertical scale.
    const root = tree.root;
    expect(root.position.toArray()).toEqual([0, 0, 0]);
    expect(root.quaternion.toArray()).toEqual([0, 0, 0, 1]);
    expect(root.scale.x).toBe(1);
    expect(root.scale.z).toBe(1);
    expect(root.scale.y).toBeCloseTo(LOCOMOTION_TUNING.crouchSilhouetteYScale, 10);
  });

  it("C-5 — an instance crouches from the height it arrived at, and standing keeps it exactly", () => {
    const driver = new CharacterLocomotion();
    // A cloned asset authored at 1.5 and a unit-conversion box at 1.0, so `baseScaleY` is proved to be composed
    // with the authored scale rather than written over it, and the crouch is proved to be a fraction of a body
    // rather than an absolute height.
    const bodies: DrivenBody[] = [
      { tree: riggedBody(1.5), stance: "stand" },
      { tree: riggedBody(1), stance: "stand" },
    ];
    holdPoses(driver, bodies, 0, SETTLE_FRAMES);
    // Standing multiplies by one: a body the packet did not touch keeps its pre-CHAR-005 transform bit for bit.
    expect(bodies[0]!.tree.root.scale.toArray()).toEqual([1, 1.5, 1]);
    expect(bodies[1]!.tree.root.scale.toArray()).toEqual([1, 1, 1]);

    for (const body of bodies) body.stance = "crouch";
    holdPoses(driver, bodies, SETTLE_FRAMES, SETTLE_FRAMES);
    expect(bodies[0]!.tree.root.scale.y).toBeCloseTo(
      1.5 * LOCOMOTION_TUNING.crouchSilhouetteYScale,
      10,
    );
    expect(bodies[1]!.tree.root.scale.y).toBeCloseTo(LOCOMOTION_TUNING.crouchSilhouetteYScale, 10);
    // The authored scale was read once, at bind: what the renderer or a hook does to the instance afterwards
    // is its own business, and is not folded back into the height.
    bodies[0]!.tree.root.scale.y = 4;
    holdPoses(driver, bodies, SETTLE_FRAMES * 2, SETTLE_FRAMES);
    expect(bodies[0]!.tree.root.scale.y).toBeCloseTo(1.5 * LOCOMOTION_TUNING.crouchSilhouetteYScale, 10);
  });

  it("C-6 — an omitted stance keeps the pre-CHAR-005 drawing, height included", () => {
    const driver = new CharacterLocomotion();
    const told = riggedBody();
    const defaulted = riggedBody();
    for (let frame = 0; frame < SETTLE_FRAMES; frame += 1) {
      driver.startFrame(frame * FRAME_MS);
      expect(driver.apply(told.root, worldAt(0, 0), "stand")).toBe(true);
      // Pre-`PLY-007` callers: a renderer built before stances existed never passes the third argument, and
      // gets exactly what it got before this packet — including the height.
      expect(driver.apply(defaulted.root, worldAt(0, 0))).toBe(true);
    }
    expect(defaulted.root.scale.toArray()).toEqual([1, 1, 1]);
    for (const joint of BIPED_V1_REQUIRED_JOINTS) {
      // Component by component, exactly as S-5 compares them: `angleTo` reads its arc out of `acos` of the dot
      // product, so two identical unit quaternions still report a few ten-millionths of a radian.
      const toldQuaternion = jointOf(told, joint).quaternion;
      const defaultedQuaternion = jointOf(defaulted, joint).quaternion;
      for (const axis of ["x", "y", "z", "w"] as const) {
        expect(defaultedQuaternion[axis], `${joint}.${axis}`).toBe(toldQuaternion[axis]);
      }
    }
  });

  it("C-7 — a prop or a placeholder box keeps the scale it arrived with", () => {
    const driver = new CharacterLocomotion();
    const crate = new Object3D();
    crate.name = "hallway.crate";
    crate.scale.set(1, 3, 1);
    for (let frame = 0; frame < 4; frame += 1) {
      driver.startFrame(frame * FRAME_MS);
      expect(driver.apply(crate, worldAt(0, 0), "crouch")).toBe(false);
    }
    // Not rigged, so not touched: the crouch of a character must never become a squash of the furniture, and
    // `CharacterJointRig.bind` answering `null` is the only guard the height channel needs.
    expect(crate.scale.toArray()).toEqual([1, 3, 1]);
    expect(crate.quaternion.toArray()).toEqual([0, 0, 0, 1]);
    expect(driver.stats().unrigged).toBe(1);
  });

  it("C-8 — stanceSilhouetteYScale answers on the interval for any blend it is handed", () => {
    const crouch = LOCOMOTION_TUNING.crouchSilhouetteYScale;
    // Deep enough to read as a stance at the camera's distance, shallow enough that a headband and an eye line
    // survive it. Both ends of this range are authored, so both are worth pinning.
    expect(crouch).toBeGreaterThan(0.4);
    expect(crouch).toBeLessThan(1);
    expect(stanceSilhouetteYScale(0)).toBe(1);
    expect(stanceSilhouetteYScale(1)).toBe(crouch);
    expect(stanceSilhouetteYScale(0.5)).toBeCloseTo((1 + crouch) / 2, 12);
    expect(stanceSilhouetteYScale(2)).toBe(crouch);
    expect(stanceSilhouetteYScale(-3)).toBe(1);
    // A bad blend from a bad estimate has to answer with a standing height, never with a zero or a negative
    // one, which is the only way this channel can turn a character into an invisible one.
    expect(stanceSilhouetteYScale(Number.NaN)).toBe(1);
    const custom: LocomotionTuning = { ...LOCOMOTION_TUNING, crouchSilhouetteYScale: 0.5 };
    expect(stanceSilhouetteYScale(1, custom)).toBe(0.5);
    expect(stanceSilhouetteYScale(0.25, custom)).toBeCloseTo(0.875, 12);
  });

  it("C-9 — the stance in the render data reaches the instance the renderer put in the scene graph", async () => {
    // The seam this packet depends on and does not own: `RenderEntity.stance` travels from `createOrUpdateEntity`
    // through `placeTransform` into the driver. Everything above this line could pass with the renderer still
    // dropping the field, which is the version of this where nothing breaks and nothing crouches. The placeholder
    // is the one rig the harness can drive without a loader or a GPU, and the hook resolves rigs by node name
    // (AD-8), so hanging the committed joint names under the placed objects makes them characters to the hook.
    const backend = "webgl2";
    const warnings: string[] = [];
    let now = 0;
    vi.stubGlobal("performance", { now: () => now });
    const renderer = new ThreeRenderer(backend, "high", {
      backends: { [backend]: async () => fakeRenderer(backend) } as BackendLoaderMap,
      warn: (message) => warnings.push(message),
    });
    await renderer.init(CANVAS, {});

    renderer.createOrUpdateEntity({ ...boxEntity("student.1", 0), stance: "crouch" });
    renderer.createOrUpdateEntity(boxEntity("student.2", 4));
    for (const id of ["student.1", "student.2"]) {
      const placed = placedObjectOf(renderer, id);
      const tree = bipedTree();
      for (const child of [...tree.root.children]) placed.add(child);
    }
    // The hook resolves a rig once and remembers the verdict, including "this object is not a rig" — and the
    // renderer hands it the placeholder during `createOrUpdateEntity`, before any test can hang a chain on it.
    // So the fixture lifts that stale verdict for its two objects, through the same private window it reads
    // `locomotion` and `entities` through. Everything after this line is the shipped per-frame path: the
    // renderer's own `update()` → `placeTransform()` → `apply()` with the stance it recorded.
    const nonRigs = (
      renderer as unknown as { locomotion: { nonRigs: WeakSet<Object3D> } }
    ).locomotion.nonRigs;
    for (const id of ["student.1", "student.2"]) {
      expect(nonRigs.has(placedObjectOf(renderer, id)), `${id} was classed before the rig arrived`).toBe(true);
      nonRigs.delete(placedObjectOf(renderer, id));
    }

    for (let tick = 1; tick <= SETTLE_FRAMES; tick += 1) {
      renderer.update({ tick, alpha: 0, camera: DEFAULT_CAMERA_STATE });
      now += FRAME_MS;
    }
    expect(warnings).toEqual([]);

    const driver = locomotionOf(renderer);
    expect(driver.stats().animated).toBe(2);

    const crouched = placedObjectOf(renderer, "student.1");
    const standing = placedObjectOf(renderer, "student.2");
    expect(standing.scale.y).toBe(1);
    expect(crouched.scale.y).toBeCloseTo(LOCOMOTION_TUNING.crouchSilhouetteYScale, 10);
    expect(crouched.scale.x).toBe(1);
    expect(crouched.scale.z).toBe(1);
    // Still the renderer's placement: the crouch changed the height, not where the entity is or which way it
    // got turned by the facing fix.
    expect(crouched.position.x).toBe(0);
    expect(standing.position.x).toBe(4);
    renderer.dispose();
  });
});


