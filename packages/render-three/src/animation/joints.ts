/**
 * Putting a gait pose onto `biped_v1` nodes (ANIM-001, D-751).
 *
 * This file is where the gait's semantic angles meet three's local axes, so it is the only file in
 * `animation/**` that carries the sign conventions - `gait.ts` never mentions x/y/z, and a joint name
 * appears here and in `tuning.ts` and nowhere else. Keeping the two apart is what lets the maths be read
 * as a walk cycle rather than as a wall of axis flips.
 *
 * THE SIGN TABLE - read this before changing a sign anywhere in `animation/**`.
 *
 * Two facts about the committed rig fix every sign here, and `animation.test.ts` asserts both:
 *  - **the body faces local +Z.** `assets/characters/roger/roger_body_base.glb` hangs `attach_apron` at
 *    `z +0.18` and `attach_backpack` at `z -0.23`; an apron is worn in front, a backpack behind.
 *  - **the body's left side is +X.** `arm_upper_l` sits at `x +0.185`, `arm_upper_r` at `x -0.185`.
 *
 * And every joint's *rest rotation is the identity quaternion* - the binder's rig is a rigid chain, not a
 * skinned one (WS2 D3) - so a joint's local axis frame is the body's axis frame and these derivations
 * never need a parent's rotation. Verified against the `.glb`'s node table, where all 21 nodes carry
 * rotation `[0,0,0,1]`.
 *
 * Semantic angles, as `gait.ts` emits them:
 *  - **pitch, positive swings the joint's rest axis toward +Z (forward).** For the torso, head and hips
 *    the rest axis is +Y (up), and rotating +Y toward +Z is a rotation about **+X**, so `euler.x = +pitch`.
 *    For the four limb pairs the rest axis is -Y (down the limb), and rotating -Y toward +Z is a rotation
 *    about **-X**, so `euler.x = -pitch`. That difference is the whole of `axisSign` below.
 *  - **roll, positive tips the rest axis toward +X (the body's left).** Rotating +Y toward +X is a rotation
 *    about **-Z**, and -Y toward +X is about **+Z**, so `euler.z = axisSign * -roll`.
 *  - **yaw, positive turns +Z (front) toward +X (left)** - a rotation about **+Y** either way, since yaw is
 *    about the up axis and does not care which end of a limb points where: `euler.y = +yaw`.
 *
 * So a thigh with `pitch = +0.3` has its knee pointing forward, a torso with `roll = +0.2` is leaning to
 * its own left (which is what a left turn wants, and V-4 checks exactly that), and a head with
 * `yaw = +0.4` is looking to its own left.
 *
 * WRITES ARE ABSOLUTE. Every joint's rest quaternion is captured once at bind time and every frame is
 * written as `rest * delta` (AD-4). Nothing here ever multiplies onto a node's current rotation, so a
 * pose held for two hundred frames and a pose applied once leave the identical quaternion - which V-7
 * asserts, because an accumulating write is the bug that turns a walk cycle into a corkscrew.
 */

import { Euler, Quaternion, type Object3D } from "three";

import type { GaitPose, JointAngles } from "./gait";
import { BIPED_V1_JOINT_NODES, BIPED_V1_REQUIRED_JOINTS, type BipedJoint } from "./tuning";

/**
 * `+1` when the joint's rest axis points up (+Y), `-1` when it points down the limb (-Y).
 *
 * This one column sets both the pitch and the roll sign, for the reason in the header: a limb hanging down
 * and a torso standing up lean "forward" about opposite local axes.
 */
const UP_AXIS_JOINTS: readonly BipedJoint[] = Object.freeze(["hips", "torso", "head"]);

function axisSign(joint: BipedJoint): number {
  return UP_AXIS_JOINTS.includes(joint) ? 1 : -1;
}

/** One bound joint: the node to write, and the quaternion it had at bind time. */
interface BoundJoint {
  readonly node: Object3D;
  readonly rest: Quaternion;
  readonly joint: BipedJoint;
}

/**
 * The eleven `biped_v1` joints of one character instance, resolved once.
 *
 * Build it with {@link CharacterJointRig.bind}, which returns `null` for an object that is not a biped - a
 * hallway prop, a fallback box, a future `modelRef` furniture piece. Callers are expected to treat `null`
 * as "nothing to animate here" rather than as an error (AD-8).
 */
export class CharacterJointRig {
  private readonly joints: readonly BoundJoint[];
  /** Scratch objects: `write` runs once per joint per character per frame, so it must not allocate there. */
  private readonly scratchDelta = new Quaternion();
  private readonly scratchEuler = new Euler();

  private constructor(joints: readonly BoundJoint[]) {
    this.joints = joints;
  }

  /**
   * Resolve every joint in {@link BIPED_V1_REQUIRED_JOINTS} under `root` by name and capture its rest pose.
   *
   * Resolution is `Object3D.getObjectByName`, the same lookup `bindCharacter` uses for attachments
   * (`gltf-character.ts:583`), and `root` may be the instance root or any ancestor of the chain - the
   * lookup descends. All-or-nothing on purpose: a chain with a hand missing is a different rig, and
   * half-animating a character whose knee is somewhere else is worse than leaving it in its rest pose.
   */
  static bind(root: Object3D): CharacterJointRig | null {
    const bound: BoundJoint[] = [];
    for (const joint of BIPED_V1_REQUIRED_JOINTS) {
      const node = root.getObjectByName(BIPED_V1_JOINT_NODES[joint]);
      if (node === undefined || node === null) return null;
      bound.push({ node, joint, rest: node.quaternion.clone() });
    }
    return new CharacterJointRig(bound);
  }

  /** Write `pose` onto the bound nodes as `rest * delta`. Joints absent from the pose are left alone. */
  applyPose(pose: GaitPose): void {
    for (const bound of this.joints) {
      const angles = pose[bound.joint];
      if (angles === undefined) continue;
      this.write(bound, angles);
    }
  }

  /** Return every bound joint to the quaternion it had at bind time. */
  resetPose(): void {
    for (const bound of this.joints) {
      bound.node.quaternion.copy(bound.rest);
    }
  }

  /** The bound node names, for a test or a debug readout; sorted, so it is stable across runs. */
  jointNames(): readonly string[] {
    return this.joints.map((bound) => bound.node.name).sort();
  }

  private write(bound: BoundJoint, angles: JointAngles): void {
    const sign = axisSign(bound.joint);
    const safe = (value: number): number => (Number.isFinite(value) ? value : 0);
    this.scratchEuler.set(sign * safe(angles.pitch), safe(angles.yaw), -sign * safe(angles.roll));
    this.scratchDelta.setFromEuler(this.scratchEuler);
    bound.node.quaternion.copy(bound.rest).multiply(this.scratchDelta);
  }
}
