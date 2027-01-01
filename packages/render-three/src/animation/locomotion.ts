/**
 * The locomotion driver the renderer calls once per entity per frame (ANIM-001).
 *
 * This is the seam between `ThreeRenderer`'s per-frame loop and the gait maths: it owns the frame clock,
 * and one estimator + gait state + joint rig per character instance, and nothing else. `gait.ts` knows
 * nothing about scene objects, `joints.ts` knows nothing about motion; this file is the wiring between them.
 *
 * `ANIM-002` added one number to that wiring and no behaviour: `stats().bands` reports which row of the gait
 * band table each animated character was drawn from this frame. The band itself is `gait.ts`'s decision
 * (`gaitBandOf`, its own hysteresis memory), and this file only reads the answer back off the instance state.
 *
 * `CHAR-005` adds the stance's second channel and no new state: once the pose is written, the instance's
 * `scale.y` becomes the scale it was bound with times {@link stanceSilhouetteYScale}. That is here because the
 * committed rigs are rigid node chains — no clips, no skins, no limb morphs, see `tuning.ts`'s
 * `crouchSilhouetteYScale` — so `crouchPose` hinges the pelvis over the thighs and leaves it at the height the
 * asset was built at: a hunch, not a body that got down low. Vertical scale is the one write available that is
 * neither a joint rotation (WS4 AD-10 bans the pelvis offset that would do it properly) nor the node's position
 * or facing, which belong to `placeVisual` (`character-visuals.ts`). A standing body multiplies by 1, so every
 * rig that drew identically before this paragraph still does.
 *
 * WHY THE CLOCK IS WALL-CLOCK AND THE PHASE IS NOT.
 *
 * `ThreeRenderer.update()` runs from the render loop (`apps/web/src/boot.ts:1679-1685`), not from the fixed
 * sim step, so wall-clock deltas are the right measure for something as display-only as a walk cycle: a
 * gait tied to sim ticks would freeze whenever the sim stops stepping, and one driven by the frame's
 * interpolation alpha would run at whatever rate the loop happened to call `render`. The *phase*, on the
 * other hand, advances by distance (AD-1), so nothing here has to guess how far a character went between
 * two frames it missed.
 *
 * WHY THE STATE MAP IS KEYED BY `Object3D` AND NOT BY ENTITY ID.
 *
 * `apply` is called from `placeTransform`, which has the node and the sampled world transform and no entity
 * id - and keying by id would mean registering on add and un-registering on remove, i.e. edits to
 * `addEntity`/`removeEntity`/`dispose` this row does not own (AD-6, AD-7). A `WeakMap` keyed on the node
 * needs no un-registering: when `removeEntity` drops an instance its entry goes with it, and when
 * `installCharacterInstances` swaps in clones the fresh objects arrive with fresh, correctly-seeded state.
 * Objects that turn out not to be bipeds are remembered, so a hallway prop is resolved by name once rather
 * than once per frame per prop.
 */

import type { Object3D } from "three";
import type { CharacterStance, Transform } from "@rbr2/shared";

import { createGaitState, LocomotionEstimator, stepGait, type GaitState } from "./gait";
import { CharacterJointRig } from "./joints";
import { LOCOMOTION_TUNING, type GaitBand, type LocomotionTuning } from "./tuning";

/** What one frame of {@link CharacterLocomotion} did, for a debug readout or a test assertion. */
export interface LocomotionFrameStats {
  /** How many times `startFrame` has run - one per rendered frame. */
  readonly frames: number;
  /** Characters whose joints were written this frame. */
  readonly animated: number;
  /** Objects seen this frame that are not `biped_v1` rigs: props, fallback boxes, furniture. */
  readonly unrigged: number;
  /** Seconds this frame advanced the gaits, after the tuning clamp. */
  readonly dtSeconds: number;
  /**
   * How many of this frame's animated characters were drawn from each row of the gait band table
   * (`ANIM-002` D-3) — the readout that turns "is anyone actually running, and does the run band stay put at
   * the boundary" into a debug-hud question instead of a code-reading exercise. Counted once per character per
   * frame, on the band the gait resolved to for that frame, so a body mid-cross-fade between two rows still
   * counts exactly once.
   */
  readonly bands: Readonly<Record<GaitBand, number>>;
}

/** Per-instance state: what has been seen, what the gait currently holds, and where to write it. */
interface InstanceLocomotion {
  readonly rig: CharacterJointRig;
  readonly estimator: LocomotionEstimator;
  readonly gait: GaitState;
  /**
   * The instance's own `scale.y` when it was first bound (CHAR-005).
   *
   * The stance silhouette is composed with this rather than replacing it: an asset authored or cloned at a
   * non-unit scale keeps its own height, and the crouch stays a 28% reduction of *that* body instead of an
   * absolute one. Captured once because the driver owns the channel afterwards — reading it back each frame
   * would read its own last write. A `NaN` in the bound scale reads as 1, so a bad asset cannot poison the
   * channel permanently.
   */
  readonly baseScaleY: number;
  /** The value of the driver's frame counter when this instance was last advanced; see {@link apply}. */
  lastFrame: number;
}

/**
 * The driver.
 *
 * The adapter constructs one (`render-three.ts`), calls {@link startFrame} once from `update()` and
 * {@link apply} once per entity visual from `placeTransform()`. `apply` is safe to call on any `Object3D`
 * in the scene, props included, and returns whether it wrote anything.
 */
export class CharacterLocomotion {
  private readonly tuning: LocomotionTuning;
  private readonly instances = new WeakMap<Object3D, InstanceLocomotion>();
  private readonly nonRigs = new WeakSet<Object3D>();
  private lastTimeMs: number | null = null;
  private frameDtSeconds = 0;
  /** Monotonic frame id for {@link InstanceLocomotion.lastFrame}; never reset, not even by `clear()`. */
  private frameSeq = 0;
  private frameCount = 0;
  private frameAnimated = 0;
  private frameUnrigged = 0;
  /** This frame's per-band tally of animated characters; see {@link LocomotionFrameStats.bands}. */
  private frameBands: Record<GaitBand, number> = bandTally();

  constructor(tuning: LocomotionTuning = LOCOMOTION_TUNING) {
    this.tuning = tuning;
  }

  /**
   * Open a frame; call once per `update()`, before any `apply`.
   *
   * `nowMs` defaults to `performance.now()` and tests pass a clock. The first call only establishes the
   * origin and reports `dtSeconds: 0`. A negative or non-finite delta - a tab that backgrounded its clock,
   * a `performance` origin that moved - reads as zero rather than as a jump. Anything longer than
   * `maxFrameSeconds` is clamped: a two-second stall may leave a leg mid-swing, it may not send every
   * character through three cycles on the way back.
   */
  startFrame(nowMs: number = defaultNow()): void {
    const previous = this.lastTimeMs;
    if (Number.isFinite(nowMs)) this.lastTimeMs = nowMs;
    let dt = 0;
    if (previous !== null && Number.isFinite(nowMs)) {
      const elapsed = (nowMs - previous) / 1000;
      dt = elapsed > 0 ? Math.min(elapsed, this.tuning.maxFrameSeconds) : 0;
    }
    this.frameDtSeconds = dt;
    this.frameSeq += 1;
    this.frameCount += 1;
    this.frameAnimated = 0;
    this.frameUnrigged = 0;
    this.frameBands = bandTally();
  }

  /**
   * Animate one character instance from the world transform the renderer just sampled for it.
   *
   * `worldTransform` must be the **sampled** pose, never the node's own: under the shipped
   * `characterVisualPlacement: "camera-rig"` a node's position is world-minus-camera-anchor
   * (`character-visuals.ts:174`), so reading motion off the node would make standing still look like
   * sprinting whenever the camera moves. `placeTransform` already holds the sampled transform for both
   * placement modes, which is why the call lives there (AD-5).
   *
   * Returns `false` when `root` is not a `biped_v1` chain - the common case for everything in the scene
   * that is not a rigged character, and cheap after the first frame because the answer is remembered.
   *
   * `stance` is the `PLY-007` posture for this character this frame - `"crouch"` bends it to
   * `tuning.crouchPose`, and omitted means standing. It arrives as an argument rather than being read off
   * the node because the node carries no game state: `placeTransform` holds the entity id, looks the stance
   * up on the entity visual (where `RenderEntity.stance` was recorded), and hands it down. Anything that
   * calls `apply` without one draws the same pose it drew before this parameter existed.
   *
   * Since `CHAR-005` the stance is also the body's silhouette: the same argument sets the instance's
   * `scale.y` through {@link stanceSilhouetteYScale}, so an omitted stance means both the upright pose and
   * the height the asset was built at.
   */
  apply(
    root: Object3D,
    worldTransform: Transform | undefined,
    stance: CharacterStance = "stand",
  ): boolean {
    if (this.nonRigs.has(root)) {
      this.frameUnrigged += 1;
      return false;
    }

    const entry = this.entryFor(root);
    if (entry === null) {
      this.nonRigs.add(root);
      this.frameUnrigged += 1;
      return false;
    }

    // Once per frame per instance, because `placeTransform` is not the only caller: the camera routes
    // (`placeCharacterRig`, `render-three.ts:1235`) and the add/upgrade routes call it too, and observing
    // the same pose twice in one frame would read the second observation as "stopped dead".
    if (entry.lastFrame === this.frameSeq) return false;
    entry.lastFrame = this.frameSeq;

    // No pose yet, or a pose with a `NaN` in it: `placeTransform` leaves such an entity where it is
    // (`render-three.ts:1220-1224`) and so does the gait - the last written pose simply holds.
    if (worldTransform === undefined || !finiteTransform(worldTransform)) return false;

    // A caller that skipped `startFrame` - a direct `render()` with no `update()`, which `IRenderer`
    // permits - leaves the frame delta at zero, so the pose holds instead of inventing motion.
    const dt = this.frameDtSeconds;
    const motion = entry.estimator.observe(worldTransform.position, worldTransform.rotation, dt);
    entry.rig.applyPose(stepGait(entry.gait, motion, dt, this.tuning, stance));
    // CHAR-005: the stance's other half, written from the blend `stepGait` just eased. Rotations alone cannot
    // shorten a rigid node chain, so a crouched body used to keep the height it was modelled at; scaling the
    // instance vertically is what makes the stance readable at a glance. `scale.x`/`scale.z` are never
    // touched — shoulders and hips keep their width — and a standing body multiplies its base by 1, which
    // leaves an untouched instance exactly where the loader put it.
    root.scale.y = entry.baseScaleY * stanceSilhouetteYScale(entry.gait.stanceBlend, this.tuning);
    this.frameAnimated += 1;
    // ANIM-002 D-3: which row of the band table the pose just written came from. Read off the instance's own
    // gait state after `stepGait` ran, so the hysteresis is already resolved and a body between two rows is
    // counted once, in the band it is actually being drawn from.
    this.frameBands[entry.gait.band] += 1;
    return true;
  }

  /** What the current frame has done so far. Always complete, even before the first `startFrame`. */
  stats(): LocomotionFrameStats {
    return {
      frames: this.frameCount,
      animated: this.frameAnimated,
      unrigged: this.frameUnrigged,
      dtSeconds: this.frameDtSeconds,
      bands: { ...this.frameBands },
    };
  }

  /**
   * Reset the frame bookkeeping. There is nothing per-instance to release: the state map is a `WeakMap`
   * and the non-rig set a `WeakSet`, so both drain themselves once a dropped instance is collected.
   */
  clear(): void {
    this.lastTimeMs = null;
    this.frameDtSeconds = 0;
    this.frameCount = 0;
    this.frameAnimated = 0;
    this.frameUnrigged = 0;
    this.frameBands = bandTally();
  }

  /** Resolve-or-reuse. `null` means `root` is not a rig, which the caller caches as a non-rig. */
  private entryFor(root: Object3D): InstanceLocomotion | null {
    const existing = this.instances.get(root);
    if (existing !== undefined) return existing;
    const rig = CharacterJointRig.bind(root);
    if (rig === null) return null;
    const created: InstanceLocomotion = {
      rig,
      estimator: new LocomotionEstimator(this.tuning),
      gait: createGaitState(),
      // CHAR-005: the height this instance arrived with, taken before the driver ever writes the channel.
      baseScaleY: Number.isFinite(root.scale.y) ? root.scale.y : 1,
      lastFrame: -1,
    };
    this.instances.set(root, created);
    return created;
  }
}

/**
 * How tall the instance is drawn at a given stand↔crouch blend (CHAR-005).
 *
 * `1` standing, `tuning.crouchSilhouetteYScale` at a saturated crouch, linear in between. Linear on purpose:
 * the blend is already eased on `crouchBlendTauSeconds` by `stepGait`, and easing the silhouette a second time
 * would give the stance two curves to disagree about. The blend is clamped rather than trusted, so a state
 * object from another tuning table cannot ask for a zero-or-negative-height body, and a `NaN` answers
 * "standing", which is what every other guard in this file answers too.
 *
 * This is a silhouette multiplier, not a pose: `tuning.crouchSilhouetteYScale`'s note carries the reason it
 * exists (rigid node chains, no clips, AD-10's ban on a pelvis offset) and `docs/packets/CHAR-005.md` labels
 * it as the packet's scale cue.
 */
export function stanceSilhouetteYScale(
  stanceBlend: number,
  tuning: LocomotionTuning = LOCOMOTION_TUNING,
): number {
  const blend = Number.isFinite(stanceBlend) ? Math.min(Math.max(stanceBlend, 0), 1) : 0;
  return 1 + (tuning.crouchSilhouetteYScale - 1) * blend;
}

/**
 * A zeroed per-band tally (`ANIM-002` D-3).
 *
 * Written out rather than built from a list of bands so TypeScript's exhaustiveness check bites when
 * `GaitBand` gains a member: a new band that is not counted here is a compile error, not a stats readout that
 * quietly never reports it.
 */
function bandTally(): Record<GaitBand, number> {
  return { idle: 0, walk: 0, run: 0, crouch: 0 };
}

/** `performance.now()` where it exists, and a coarse fallback where it does not, so node tests need no shim. */
function defaultNow(): number {
  const perf = (globalThis as { performance?: { now?: () => number } }).performance;
  if (perf !== undefined && typeof perf.now === "function") return perf.now();
  return Date.now();
}

/**
 * The same guard `placeTransform` applies before writing a node (`character-visuals.ts`'s `finiteTransform`):
 * one `NaN` from a bad pose sample would otherwise poison every joint's quaternion permanently, since writes
 * are composed from the rest pose and a `NaN` never leaves a quaternion on its own.
 */
function finiteTransform(transform: Transform): boolean {
  const { position, rotation } = transform;
  return (
    Number.isFinite(position.x) &&
    Number.isFinite(position.y) &&
    Number.isFinite(position.z) &&
    Number.isFinite(rotation.x) &&
    Number.isFinite(rotation.y) &&
    Number.isFinite(rotation.z) &&
    Number.isFinite(rotation.w)
  );
}

