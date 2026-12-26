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
 */

import { readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

import { Euler, Group, Object3D, Quaternion, Vector3 } from "three";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { RenderEntity, RendererBackend, Transform } from "@rbr2/shared";

import type { BackendLoaderMap, BackendRenderStats, BackendRenderer } from "../backend-port";
import { DEFAULT_CAMERA_STATE } from "../camera-rig";
import { ThreeRenderer } from "../render-three";
import {
  LocomotionEstimator,
  createGaitState,
  restPose,
  stepGait,
  type GaitPose,
  type JointAngles,
  type MotionEstimate,
} from "./gait";
import { CharacterJointRig } from "./joints";
import { CharacterLocomotion } from "./locomotion";
import {
  BIPED_V1_JOINT_NODES,
  BIPED_V1_REQUIRED_JOINTS,
  BIPED_V1_RIG_NAME,
  type BipedJoint,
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

    // Turning on the spot, still crouched: PLY-007 stops the legs, never the facing. The driver writes joints
    // and never the root, so the yaw the game decided is what gets drawn however deep the stance is.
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
