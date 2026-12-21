import type { Collider, RigidBody, World } from "@dimforge/rapier3d-compat";

import type { RapierModule, RapierVector } from "./rapier-types";

/** Rapier's `KinematicCharacterController`, as the world hands it back. */
type RapierCharacterController = ReturnType<World["createCharacterController"]>;

/**
 * Everything PLY-002 tunes on Rapier's character controller, in one frozen object so the numbers are
 * stated once. The angles are radians because that is what Rapier's setters take — see
 * {@link CHARACTER_TUNING} for the degree reading of each.
 */
export interface CharacterTuning {
  /**
   * How far the controller keeps the capsule off the geometry it stands on (Rapier's constructor
   * `offset`). It is also the capsule's resting gap to the floor, so it is what the e2e rest-height
   * assertion's ±0.005 tolerance has to cover: 2 mm.
   */
  readonly offsetM: number;
  /** Autostep height — `enableAutostep(height, minWidth, includeDynamicBodies=false)`. 30 cm. */
  readonly stepHeightM: number;
  /** Minimum tread width a step may be climbed onto; anything narrower is a wall. */
  readonly stepMinWidthM: number;
  /** 45° — steeper faces are never climbed. Rapier takes radians. */
  readonly maxSlopeClimbRad: number;
  /** 55° — steeper than this, a standing character slides. Rapier takes radians. */
  readonly minSlopeSlideRad: number;
  /** How far snap-to-ground reaches down at the end of an otherwise airborne tick. */
  readonly snapToGroundM: number;
  /**
   * Launch speed for {@link MovementIntent.jump}. `packages/shared/src/physics.ts` carries no jump
   * impulse, so this is the same placeholder `MockPhysics` hard-codes
   * (`packages/testing/src/mock-physics.ts`); it lives here because the grounded rule below is the
   * only thing that decides when it may be spent. Widening the contract is a change request.
   */
  readonly jumpSpeedMps: number;
}

/**
 * PLY-002's tuning, measured on this Rapier build (`@dimforge/rapier3d-compat@0.21.0`, the pinned pin in
 * `packages/physics-rapier/package.json`): 30 cm is climbed, 60 cm is not, a 30°
 * authored ramp is walked up and a 60° one is stopped by. The slope angles are deliberately not
 * Rapier's 30°/45° defaults — the shipped ramps are authored at 30°, and Rapier's default
 * `maxSlopeClimbAngle` of 30° sits exactly on that pitch and refuses to climb it.
 */
export const CHARACTER_TUNING: CharacterTuning = Object.freeze({
  offsetM: 0.002,
  stepHeightM: 0.3,
  stepMinWidthM: 0.3,
  maxSlopeClimbRad: Math.PI / 4,
  minSlopeSlideRad: (55 * Math.PI) / 180,
  snapToGroundM: 0.2,
  jumpSpeedMps: 8,
});

/**
 * The controller's per-tick inputs. The velocity to move by is deliberately not one of them: that is the
 * state on the {@link CharacterMotion} handed to {@link GroundedCharacterController.move}, which is what
 * lets a unit test drive a jump or a fall by writing two numbers, with no world, gravity or intent in
 * sight.
 */
export interface CharacterMove {
  /** m/s², read from the world's gravity so the adapter never re-types a constant. */
  readonly gravityY: number;
  /** Tick length in seconds — the fixed step's dt, never a caller-chosen render dt. */
  readonly dt: number;
  /**
   * Rapier's collider filter predicate: return true for every collider the character may be stopped by.
   * `rapier-physics.ts` answers that from `semanticTag` and the sensor flag; leaving it out lets every
   * collider count as an obstacle, which is what a single-floor test wants.
   */
  readonly filter?: (collider: Collider) => boolean;
}

/** What one tick decided, in the same record the caller owns. */
export interface CharacterResult {
  /** Metres the capsule actually moved, collision included. */
  readonly movement: RapierVector;
  /** Rapier's own `computedGrounded()`, post-move. */
  readonly grounded: boolean;
  /** Whether {@link MovementIntent.jump} was honoured this tick. */
  readonly jumped: boolean;
}

/**
 * Adapter-owned per-character state. Rapier's character controller is deliberately stateless about
 * velocity and grounded-ness — a `kinematicPositionBased` body has no velocity for Rapier to own —
 * so this is where those live. One per character, owned by the adapter's body record.
 */
export interface CharacterMotion {
  /** m/s, latched from the last {@link MovementIntent} (or `setVelocity`/`applyImpulse`). */
  horizontalVelocity: RapierVector;
  /** m/s, integrated by {@link GroundedCharacterController.move}; positive is up. */
  verticalVelocity: number;
  /** Rapier's `computedGrounded()` from the last move; false before the first, i.e. falling. */
  grounded: boolean;
  /** `MovementIntent.jump`, waiting for the grounded check at the next move. */
  jumpQueued: boolean;
  /** The last move's collision-resolved translation, in metres. */
  lastMovement: RapierVector;
  /** The dt {@link lastMovement} was taken over, so a caller can turn it back into m/s. */
  lastStepDt: number;
}

/** A character at rest in mid-air: nothing commanded, nothing resolved, falling. */
export function createCharacterMotion(): CharacterMotion {
  return {
    horizontalVelocity: { x: 0, y: 0, z: 0 },
    verticalVelocity: 0,
    grounded: false,
    jumpQueued: false,
    lastMovement: { x: 0, y: 0, z: 0 },
    lastStepDt: 0,
  };
}

/**
 * PLY-002's grounded kinematic character step, built on Rapier's `KinematicCharacterController`.
 *
 * The class owns exactly two things: one Rapier controller instance and its {@link CharacterTuning},
 * plus the two rules that are not Rapier's — "jump only from the ground" and "gravity is the
 * adapter's". Everything Rapier already does well is left to Rapier: contact and shape-cast shaving,
 * slide projection, depenetration, autostep, slope limiting and snap-to-ground all happen inside
 * {@link move}'s single `computeColliderMovement` call. It creates no bodies and no colliders, reads
 * no game state, and decides no semantics — the caller hands over a live capsule-shaped collider, the
 * body to write to, and an obstacle predicate.
 *
 * Per tick, in order: honour a queued jump if (and only if) the last move reported the character
 * grounded, otherwise integrate gravity into `verticalVelocity` (explicit Euler, so a test can predict
 * the arc by hand) — except on a tick that starts grounded and is not launching, which is commanded with
 * no vertical movement at all for the reason spelled out in {@link move}; turn velocity into a desired
 * translation; let Rapier resolve it; write the result with `setNextKinematicTranslation`, which is what
 * gives `world.step()` the pose to integrate; then read Rapier's post-collision translation and
 * `computedGrounded()` back into the caller's record.
 *
 * Deliberate: on the tick a capsule lands, the translation Rapier resolves is shorter than the tick's
 * desired fall because contact shaving stops it above the floor. Deriving velocity from the actual
 * translation (`lastMovement / lastStepDt`) would report that short tick as a spike or a zero. The
 * adapter-owned velocity is the honest number, which is why it lives here and survives the tick.
 */
export class GroundedCharacterController {
  private readonly controller: RapierCharacterController;
  private disposed = false;

  /**
   * @param rapier The loaded module namespace — only `QueryFilterFlags` is taken from it, which is why
   *   it is a parameter rather than a dynamic import: this class must stay testable without loading
   *   WASM a second time, and {@link move} can then be driven on its own.
   */
  constructor(
    private readonly rapier: RapierModule,
    world: World,
    readonly tuning: CharacterTuning = CHARACTER_TUNING,
  ) {
    this.controller = world.createCharacterController(tuning.offsetM);
    this.controller.setUp({ x: 0, y: 1, z: 0 });
    // includeDynamicBodies=false: crates and forklifts are never stepped onto. The capsule still
    // collides with them (they are obstacles); it just cannot gain height on them.
    this.controller.enableAutostep(tuning.stepHeightM, tuning.stepMinWidthM, false);
    this.controller.enableSnapToGround(tuning.snapToGroundM);
    this.controller.setMaxSlopeClimbAngle(tuning.maxSlopeClimbRad);
    this.controller.setMinSlopeSlideAngle(tuning.minSlopeSlideRad);
    // Rapier 0.21's default; stated so a future reader knows the character never shoves a crate.
    this.controller.setApplyImpulsesToDynamicBodies(false);
  }

  /**
   * Advances one character by one tick, writing the pose Rapier resolved into `body`'s next kinematic
   * translation and the tick's outcome into `motion`.
   *
   * The caller must have applied the capsule's current pose through the contract's own teleport paths
   * (`setTransform`/`setKinematicTarget`) before this runs, and must call it once per step: an applied
   * pose is safe here because the translation is always computed from `body.translation()` at move
   * time, never from a cached pose.
   */
  move(motion: CharacterMotion, body: RigidBody, collider: Collider, move: CharacterMove): CharacterResult {
    if (this.disposed) {
      throw new Error("GroundedCharacterController.move() called after dispose()");
    }

    const jumped = motion.jumpQueued && motion.grounded;
    motion.jumpQueued = false;
    // A character that was grounded at the start of the tick and is not launching gets no downward
    // command at all. Rapier's controller shaves a downward command to nothing where there is clearance,
    // but a capsule that starts in *exact* contact with a surface — which is exactly what
    // `createCharacter`'s spawn pose is above a floor at y = 0, the body sitting at `halfHeight +
    // radius` — is handed the whole unshaved gravity step back while still reporting
    // `computedGrounded() === true`, and then sinks one gravity step per tick without bound (raw capsule
    // of total half-height 0.65 resting on a slab, dt 1/60 at g −24: body y 0.65 → 0.2952 over 40 ticks,
    // at every controller offset from 0.002 to 0.1; the same capsule released 5 mm clear rests at 0.6521
    // indefinitely, and one started 50 mm *inside* the slab climbs back out). Once the capsule is inside
    // the slab it also blocks its own horizontal casts, which is what stalls a walk into a trigger
    // volume. Sticking to the ground is `enableSnapToGround`'s job, so gravity resumes on the tick
    // `grounded` goes false rather than pressing the character into the floor while it is true.
    if (jumped) {
      motion.verticalVelocity = this.tuning.jumpSpeedMps;
    } else if (!(motion.grounded && motion.verticalVelocity <= 0)) {
      motion.verticalVelocity += move.gravityY * move.dt;
    }

    const desiredTranslation = {
      x: motion.horizontalVelocity.x * move.dt,
      y: motion.verticalVelocity * move.dt,
      z: motion.horizontalVelocity.z * move.dt,
    };
    this.controller.computeColliderMovement(
      collider,
      desiredTranslation,
      this.rapier.QueryFilterFlags.EXCLUDE_SENSORS,
      undefined,
      move.filter,
    );
    const movement = this.controller.computedMovement();
    const grounded = this.controller.computedGrounded();

    const current = body.translation();
    body.setNextKinematicTranslation({
      x: current.x + movement.x,
      y: current.y + movement.y,
      z: current.z + movement.z,
    });

    motion.lastMovement = { x: movement.x, y: movement.y, z: movement.z };
    motion.lastStepDt = move.dt;
    motion.grounded = grounded;
    // A landed character stops carrying fall speed, and stays glued to the floor by snap-to-ground
    // rather than by a gravity step pressed into the surface — see the note above on why the press is
    // unsafe.
    if (grounded && motion.verticalVelocity <= 0) {
      motion.verticalVelocity = 0;
    }

    return { movement: motion.lastMovement, grounded, jumped };
  }

  /**
   * Frees the Rapier controller. Idempotent, and the only step-ordering constraint: Rapier's
   * `removeCharacterController` must run before `world.free()`.
   */
  dispose(world: World): void {
    if (this.disposed) {
      return;
    }
    this.disposed = true;
    world.removeCharacterController(this.controller);
  }
}
