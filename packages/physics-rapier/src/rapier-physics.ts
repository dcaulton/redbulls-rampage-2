import type {
  CharacterDesc,
  CollisionEvent,
  ColliderShape,
  EntityId,
  IPhysics,
  MovementIntent,
  PhysicsOptions,
  PhysicsStatus,
  QueryFilter,
  QueryResult,
  RayHit,
  RigidBodyDesc,
  Transform,
  TriggerEvent,
  Vector3,
} from "@rbr2/shared";
import type { Collider, EventQueue, RigidBody, World } from "@dimforge/rapier3d-compat";

import {
  CHARACTER_TUNING,
  GroundedCharacterController,
  createCharacterMotion,
  type CharacterMotion,
  type CharacterTuning,
} from "./character-controller";
import { NotImplementedError } from "./not-implemented-error";
import type { RapierModule, RapierRotation, RapierVector } from "./rapier-types";

/**
 * How the adapter keeps each body simulated. `"character"` is adapter-side only: a
 * `kinematicPositionBased` capsule that moves through {@link GroundedCharacterController} and nothing
 * else, created by {@link RapierPhysics.createCharacter}. It stays a kind of its own rather than
 * folding into `"kinematicPosition"`, because the two answer differently at every branch —
 * `setVelocity` refuses the latter and drives the former, `applyMovementIntent` is refused for the
 * latter and is the character's only control surface, `getVelocity` is Rapier's for the former and
 * adapter-owned for the character, and only the character is stepped by the controller.
 */
type BodyKind = "dynamic" | "fixed" | "kinematicPosition" | "kinematicVelocity" | "character";

/** Everything needed to resolve an {@link EntityId} back into Rapier objects (and vice versa). */
interface RapierBody {
  readonly id: EntityId;
  readonly body: RigidBody;
  readonly collider: Collider;
  readonly kind: BodyKind;
  /** From {@link RigidBodyDesc.semanticTag}; drives `QueryFilter.onlySemanticTags`. */
  readonly semanticTag: string | undefined;
  /** True when the collider is a Rapier sensor, i.e. a trigger volume. */
  readonly isTrigger: boolean;
  /** Used to turn contract impulses into real impulses; the contract's impulses are delta-v. */
  readonly mass: number;
  kinematicTarget: Transform | null;
  /**
   * The adapter-owned velocity and grounded state of a `"character"` body — which is all the motion
   * state a `kinematicPositionBased` capsule has, because Rapier keeps none for kinematic bodies.
   * `null` for every other kind, and it is dropped with the record when the character is removed.
   */
  character: CharacterMotion | null;
}

/**
 * `MovementIntent.jump` sets vertical velocity outright in `MockPhysics` — `MovementIntent`
 * (`packages/shared/src/physics.ts`) carries no impulse or jump speed for an adapter to honour. This
 * is the same placeholder `MockPhysics` hard-codes (`packages/testing/src/mock-physics.ts`); a change
 * request must widen the contract before either can implement the spec's jump impulse. The character
 * path reads the same figure through {@link CHARACTER_TUNING}.
 */
const PLACEHOLDER_JUMP_SPEED_MPS = 8;

/**
 * The semantic tags a character walks straight through. PLY-002 requires the blocker question be
 * answered from the shipped data rather than from body kind, and the data answers it by tag:
 * `apps/web/src/world-colliders.ts:1006` refuses to emit a solid prop whose `semanticTag` is outside
 * its `BLOCKABLE_SEMANTIC_TAGS` (`:42`), and `packages/content/schemas/prop.schema.json:51` names
 * `decoration`, `trigger` and `generic` as the tags that never block. All 52 props in
 * `packages/content/json/props/` carry a record-level `semanticTag` and **no `blockPolicy` field at
 * all** — measured: 51 use a tag from the blockable list, the 52nd is the one `decoration` (the north
 * bus shelter) — so on shipped content "in the blockable list" and "not `decoration`/`trigger`" pick
 * exactly the same set of blockers, and the two spellings are equivalent here.
 *
 * The exclusion is spelled as a deny-list because that is the half whose failure mode is survivable.
 * An allow-list of the ten would also stop every collider the nav grid produces that
 * `semanticTagForNavType` (`world-colliders.ts:478`) cannot name, since it falls back to `"generic"`,
 * plus the `"ground"` fixtures shipped tests build (`test/boot-rapier-physics.test.ts:54`) — the
 * failure would be the character falling through level geometry nobody re-tagged, which is the bug
 * class PLY-002 exists to close. `trigger` is listed for completeness: those colliders are Rapier
 * sensors and are already excluded by {@link RapierPhysics.stepCharacter}'s filter flags.
 */
const NON_BLOCKING_CHARACTER_TAGS: ReadonlySet<string> = new Set(["decoration", "trigger"]);

/**
 * Rapier3D implementation of the `IPhysics` contract that the engine core talks to.
 *
 * `MockPhysics` is the behavioural reference this class is held to: bodies are inert before `init()`,
 * `step(dt)` advances by `dt`, `applyImpulse` is delta-v, `setKinematicTarget` teleports, and both
 * queries respect `QueryFilter`. Where the contract genuinely cannot express what the engine needs
 * (crouch geometry, vault), this class throws {@link NotImplementedError} rather than quietly doing
 * something else. PACKETS.md GRND-001 records what is wired and what is not.
 */
export class RapierPhysics implements IPhysics {
  /**
   * The same D-208 ceiling `MockPhysics.BODY_LIMIT` asserts, so a content set that fits one backend
   * fits the other and the boundary tests can hold both to one number.
   */
  static readonly BODY_LIMIT = 400;

  private rapier: RapierModule | null = null;
  private world: World | null = null;
  private eventQueue: EventQueue | null = null;

  private readonly bodies = new Map<EntityId, RapierBody>();
  /** Rapier reports colliders by handle in events and query callbacks; this maps them back. */
  private readonly byColliderHandle = new Map<number, RapierBody>();

  private characterId: EntityId | null = null;
  /**
   * The world's one grounded-character controller (PLY-002). Created in {@link init} because it borrows
   * the world, and freed there-before `world.free()` in {@link dispose}. One instance is enough: Rapier's
   * controller keeps no per-character state, so the per-character state is on the record
   * ({@link RapierBody.character}) and every character shares this one set of tuning.
   */
  private characterController: GroundedCharacterController | null = null;
  /** How many live records carry character motion — the number the leak test drives back to zero. */
  private characterMotions = 0;
  private options: PhysicsOptions | null = null;
  private wasmLoaded = false;
  /** How many {@link step} calls arrived off the configured fixed step rate. */
  private offCadenceSteps = 0;

  private pendingCollisions: CollisionEvent[] = [];
  private pendingTriggers: TriggerEvent[] = [];

  // ------------------------------------------------------------------ lifecycle

  /**
   * Loads the Rapier WASM, creates the world with the contract's gravity, and sets Rapier's
   * integration timestep from `fixedStepHz` instead of leaving Rapier's 1/60 default in place.
   *
   * @throws If called again without {@link dispose} — the previous world and its bodies would be
   *   dropped without being freed.
   */
  async init(options: PhysicsOptions): Promise<void> {
    if (this.world !== null) {
      throw new Error("RapierPhysics.init() called twice; call dispose() before re-initialising");
    }

    const rapier = await import("@dimforge/rapier3d-compat");
    await rapier.init();
    this.rapier = rapier;
    this.wasmLoaded = true;

    this.options = options;
    this.world = new rapier.World({ ...options.gravity });
    this.world.timestep = 1 / options.fixedStepHz;
    this.eventQueue = new rapier.EventQueue(false);
    this.characterController = new GroundedCharacterController(rapier, this.world);
    this.characterMotions = 0;
    this.offCadenceSteps = 0;
  }

  /**
   * Advances the world with exactly one `world.step()` per call, then splits the collision events
   * Rapier produced into the contract's collision and trigger buffers.
   *
   * Every character is moved through {@link stepCharacters} before that single `world.step()`, because
   * a kinematic body's next pose is an input to the step, not an output of it.
   *
   * @throws If `init()` has not run, or `dt` is not a positive number.
   */
  step(dt: number): void {
    const { world, eventQueue } = this.requireWorld();
    if (!(dt > 0)) {
      throw new Error(`step(dt) requires a positive dt, got ${String(dt)}`);
    }

    const fixedDt = 1 / (this.options?.fixedStepHz ?? 1 / dt);
    if (Math.abs(dt - fixedDt) > 1e-9) {
      this.offCadenceSteps += 1;
    }
    // Rapier wants one stable timestep; honour the caller's dt over a possibly stale configured one.
    world.timestep = dt;

    // Characters are posed before the step, not after it: `setNextKinematicTranslation` only tells
    // Rapier where a kinematic body should end up when `world.step()` integrates it.
    this.stepCharacters(dt);

    world.step(eventQueue);

    eventQueue.drainCollisionEvents((handleA, handleB, started) => {
      const bodyA = this.byColliderHandle.get(handleA);
      const bodyB = this.byColliderHandle.get(handleB);
      if (bodyA === undefined || bodyB === undefined) {
        return;
      }
      if (bodyA.isTrigger || bodyB.isTrigger) {
        const trigger = bodyA.isTrigger ? bodyA : bodyB;
        const other = bodyA.isTrigger ? bodyB : bodyA;
        this.pendingTriggers.push({
          triggerId: trigger.id,
          otherEntityId: other.id,
          entered: started,
        });
      } else {
        this.pendingCollisions.push({ entityIdA: bodyA.id, entityIdB: bodyB.id, started });
      }
    });
  }

  /**
   * Drops the world and every handle held against it, freeing Rapier's WASM-side world and event queue
   * on the way out — `world.free()` takes the bodies and colliders with it, so nothing is left behind.
   * The character controller goes first, since `removeCharacterController` borrows the live world.
   */
  dispose(): void {
    const world = this.world;
    if (this.characterController !== null && world !== null) {
      this.characterController.dispose(world);
    }
    this.characterController = null;
    this.characterMotions = 0;
    this.world?.free();
    this.eventQueue?.free();
    this.world = null;
    this.eventQueue = null;
    this.bodies.clear();
    this.byColliderHandle.clear();
    this.characterId = null;
    this.pendingCollisions = [];
    this.pendingTriggers = [];
    this.options = null;
  }

  /** Not in `IPhysics`; mirrors `MockPhysics.status()` so the boot smoke can report on the world. */
  status(): PhysicsStatus {
    return {
      initialised: this.world !== null,
      wasmLoaded: this.wasmLoaded,
      bodyCount: this.bodies.size,
      stepHz: this.options?.fixedStepHz ?? 0,
    };
  }

  /** How many {@link step} calls arrived off the configured fixed step rate. */
  get offCadenceStepCount(): number {
    return this.offCadenceSteps;
  }

  // -------------------------------------------------------------------- bodies

  /**
   * Creates the player: a capsule of `halfHeight`/`radius` on a `kinematicPositionBased` body driven by
   * the world's {@link GroundedCharacterController} (PLY-002), with a {@link CharacterMotion} on the
   * record to carry the velocity, grounded and jump state Rapier no longer owns for a character.
   *
   * The capsule is posed as the identity and never rotated. The controller only ever writes a
   * translation, so the rotation test this method used to serve with
   * `enabledRotations(false, false, false)` is served by the body type instead — a kinematic body is
   * never turned by contacts or gravity.
   *
   * `CharacterDesc` carries no spawn transform, so the character is placed at the upright origin
   * `MockPhysics` uses (`(0, halfHeight + radius, 0)`); Rapier's own default of the raw world origin
   * would leave the capsule half-buried in the arena floor, and the controller's snap-to-ground only
   * pulls a falling character down — it never pushes one back out of geometry it spawned inside.
   *
   * `CharacterDesc.mass` is still expressed as the collider density that makes Rapier's derived mass
   * equal the declared mass ({@link effectiveMass} reads it back). Rapier ignores mass when integrating
   * a kinematic body, so the figure is bookkeeping here rather than a physical input.
   *
   * @throws If `standingUp` is false — CHAR-001 has not defined crouched capsule dimensions, and
   *   silently building a standing capsule would be a fake success.
   */
  createCharacter(id: EntityId, desc: CharacterDesc): void {
    const rapier = this.requireRapier();
    if (!desc.standingUp) {
      throw new NotImplementedError(
        "createCharacter",
        "crouched capsule dimensions (CHAR-001); only standing halfHeight/radius are defined",
      );
    }

    const colliderDesc = rapier.ColliderDesc.capsule(desc.halfHeight, desc.radius)
      // `setAdditionalMass` does not survive the 0.21 WASM boundary, so the declared mass is expressed as
      // a density; see `RapierBody.mass` in `rapier-types.ts`.
      .setDensity(desc.mass / capsuleVolume(desc.halfHeight, desc.radius))
      .setActiveEvents(rapier.ActiveEvents.COLLISION_EVENTS);

    const bodyDesc = rapier.RigidBodyDesc
      .kinematicPositionBased()
      .setTranslation(0, desc.halfHeight + desc.radius, 0);

    const record = this.register(id, bodyDesc, colliderDesc, "character", undefined, false, desc.mass);
    record.character = createCharacterMotion();
    this.characterMotions += 1;
    this.characterId = id;
  }

  /**
   * Adds a contract body: `desc.kind` selects the rigid-body type, `desc.collider` the shape, and
   * `desc.semanticTag` both drives {@link QueryFilter} `onlySemanticTags` and identifies trigger
   * volumes (`semanticTag === "trigger"` becomes a Rapier sensor).
   */
  createBody(id: EntityId, desc: RigidBodyDesc): void {
    const rapier = this.requireRapier();

    const bodyDesc = this.rigidBodyDescFor(desc.kind, desc.transform);
    const isTrigger = desc.semanticTag === "trigger";
    const colliderDesc = this.colliderDescFor(desc.collider)
      .setActiveEvents(rapier.ActiveEvents.COLLISION_EVENTS)
      .setSensor(isTrigger);
    if (desc.restitution !== undefined) {
      colliderDesc.setRestitution(desc.restitution);
    }
    if (desc.friction !== undefined) {
      colliderDesc.setFriction(desc.friction);
    }

    this.register(id, bodyDesc, colliderDesc, desc.kind, desc.semanticTag, isTrigger, NaN);
  }

  /**
   * Removes a body from either factory; Rapier removes its colliders with it. A character's
   * {@link CharacterMotion} goes with the record, which is what returns the world's motion count
   * ({@link characterMotionCount}) to zero when the player is despawned mid-air.
   */
  removeBody(id: EntityId): void {
    const record = this.bodies.get(id);
    if (record === undefined) {
      return;
    }
    this.world?.removeRigidBody(record.body);
    this.bodies.delete(id);
    this.byColliderHandle.delete(record.collider.handle);
    if (record.character !== null) {
      this.characterMotions -= 1;
    }
    if (this.characterId === id) {
      this.characterId = null;
    }
  }

  // --------------------------------------------------------------- body state

  /**
   * The body's live pose, read straight from Rapier's `translation()`/`rotation()`. The adapter
   * keeps no pose of its own, so this is authoritative immediately after {@link step}.
   */
  getTransform(id: EntityId): Transform {
    const record = this.requireBody(id);
    return transformOf(record.body.translation(), record.body.rotation());
  }

  /**
   * Teleports a body and zeroes its linear velocity. Not in `IPhysics`, and `MockPhysics` has no
   * equivalent — its integrator owns position, so a test double never needs a teleport. Rapier keeps
   * velocity across a position write, so leaving it set would fling the body on the next step.
   *
   * For a character the adapter-owned {@link CharacterMotion} is reset too (PLY-002): position now
   * belongs to the caller, so the velocity and grounded state derived from the old position must not
   * survive into the new one. That holds for every caller of this method, including one-argument
   * respawns — see {@link setKinematicTarget} for the same rule on the contract's own teleport.
   *
   * Rapier's scene queries only see the new pose after the next {@link step}; see {@link raycast}.
   */
  setTransform(id: EntityId, transform: Transform): void {
    const record = this.requireBody(id);
    record.body.setTranslation({ ...transform.position }, true);
    record.body.setRotation({ ...transform.rotation }, true);
    record.body.setLinvel(ZERO_VECTOR, true);
    record.kinematicTarget = cloneTransform(transform);
    this.resetCharacterMotion(record);
  }

  /**
   * Linear velocity of the body in metres per second.
   *
   * Read from Rapier for every body kind but the character: a `kinematicPositionBased` capsule has no
   * Rapier velocity to read (its pose is written, not integrated), so {@link getVelocity} reports the
   * adapter-owned motion — planar velocity from the last {@link stepCharacters} and the vertical
   * velocity Rapier's controller left it with, including the airborne gravity integral the old dynamic
   * capsule reported through `linvel()`.
   */
  getVelocity(id: EntityId): Vector3 {
    const record = this.requireBody(id);
    const motion = record.character;
    if (motion !== null) {
      return {
        x: motion.horizontalVelocity.x,
        y: motion.verticalVelocity,
        z: motion.horizontalVelocity.z,
      };
    }
    return vector3(record.body.linvel());
  }

  /**
   * PLY-002's grounded flag: whether Rapier's character controller reported the capsule standing on
   * something at the end of the last {@link step}.
   *
   * Deliberately not on `IPhysics` (`docs/packets/PLY-002.md`, "Contracts produced or changed"): this is
   * the concrete-class accessor route — the `wheelDelta()` precedent of D-737 — so `game-core` stays off
   * adapter state, and `PLY-004` reads it for the overlay.
   *
   * It is also the only honest grounding read there is. A `kinematicPositionBased` capsule resting on
   * fixed ground is not a pair Rapier's narrow phase simulates, so it raises no contact event (the
   * adapter test for that pair says so in full); nothing draining `drainCollisionEvents` can answer
   * "is he on the floor?".
   *
   * @throws NotImplementedError for a body the character controller does not drive: a dynamic crate's
   *   contact with the floor is Rapier's solver business, and the adapter keeps no grounded state for it.
   */
  characterGrounded(id: EntityId): boolean {
    const motion = this.requireBody(id).character;
    if (motion === null) {
      throw new NotImplementedError(
        "characterGrounded",
        "non-character bodies carry no grounded state; the character controller does not drive them",
      );
    }
    return motion.grounded;
  }

  /**
   * Overwrites the linear velocity. Not in `IPhysics`; the tick loop needs it to clear vertical speed
   * on landing. `MockPhysics` has the matching reader (`getVelocity`) but no setter — only its own
   * `applyImpulse`/`applyMovementIntent` move a body's velocity there — so this is adapter-only surface.
   *
   * Fixed bodies ignore it, exactly as Rapier ignores forces on them.
   *
   * A character's velocity is adapter state rather than Rapier's, so this writes the
   * {@link CharacterMotion} (horizontal in x/z, vertical in y) instead of throwing the way a plain
   * `kinematicPosition` platform does. A caller that sets vertical speed directly will find the
   * grounded snap-to-ground pulling the capsule back down on the next step — the controller, not a
   * contact solver, decides y.
   *
   * @throws NotImplementedError for a non-character `kinematicPosition` body, whose velocity Rapier
   *   derives from the next kinematic pose — {@link setKinematicTarget} is the position-level control
   *   for it.
   */
  setVelocity(id: EntityId, velocity: Vector3): void {
    const record = this.requireBody(id);
    if (record.character !== null) {
      record.character.horizontalVelocity = { x: velocity.x, y: 0, z: velocity.z };
      record.character.verticalVelocity = velocity.y;
      return;
    }
    if (record.kind === "kinematicPosition") {
      throw new NotImplementedError(
        "setVelocity",
        "velocity-level control of kinematicPosition bodies; use setKinematicTarget",
      );
    }
    record.body.setLinvel({ ...velocity }, true);
  }

  /**
   * Whether the body is asleep.
   *
   * True only for a dynamic body Rapier has parked. A character is `kinematicPositionBased`
   * (PLY-002) and so reports false even at rest — its motion state is adapter-owned — which is the
   * right answer for the one shipped caller, the respawn queue in `apps/web/src/boot.ts` that waits on
   * {@link isSleeping} to guard against respawning into pending overlap resolution: a character at rest
   * has nothing pending, and Rapier's own sleeping test would say the same for it.
   */
  isSleeping(id: EntityId): boolean {
    return this.requireBody(id).body.isSleeping();
  }

  /** The id given to {@link createCharacter}, or null. Not in `IPhysics`. */
  get characterEntityId(): EntityId | null {
    return this.characterId;
  }

  /**
   * How many live bodies carry a {@link CharacterMotion} (PLY-002). Not in `IPhysics`; the leak check in
   * the adapter tests drives this back to zero after a mid-air despawn.
   */
  get characterMotionCount(): number {
    return this.characterMotions;
  }

  /**
   * The world's character controller tuning — offset, autostep, slope and snap-to-ground figures the
   * controller was built with. Not in `IPhysics`; tests and the debug overlay read it rather than
   * hard-coding Rapier's defaults.
   */
  get characterTuning(): CharacterTuning {
    return this.characterController?.tuning ?? CHARACTER_TUNING;
  }

  /**
   * The stand/crouch transition a character controller needs. Not in `IPhysics`: `CharacterDesc` carries
   * `standingUp`, but only {@link createCharacter} ever reads it, so the contract has no path from a
   * crouch input to a smaller capsule.
   *
   * Standing is a no-op — the capsule {@link createCharacter} built is the standing one. Crouching
   * throws rather than resizing to invented numbers: CHAR-001 owns crouched proportions. Recorded as a
   * shared-interface change request (PACKETS.md GRND-001, 08:84), not patched into `@rbr2/shared` here.
   *
   * @throws If `id` is not the body {@link createCharacter} made, or `standingUp` is false.
   */
  setCharacterStanding(id: EntityId, standingUp: boolean): void {
    const record = this.requireBody(id);
    if (record.kind !== "character") {
      throw new Error(
        `RapierPhysics: entity ${id} is not a character controller; setCharacterStanding() takes the id given to createCharacter()`,
      );
    }
    if (!standingUp) {
      throw new NotImplementedError(
        "setCharacterStanding",
        "crouched capsule dimensions (CHAR-001); only standing halfHeight/radius are defined",
      );
    }
  }

  // ------------------------------------------------------------------ control

  /**
   * Contract impulses are delta-v — `MockPhysics.applyImpulse` adds the vector straight onto
   * velocity — so the adapter converts it into a real Rapier impulse by multiplying by the body's
   * effective mass. Fixed and non-character kinematic bodies have infinite mass in Rapier and would
   * swallow the impulse silently, so they are left alone.
   *
   * A character is `kinematicPositionBased` (PLY-002) and so has no Rapier impulse to apply — but its
   * velocity is adapter state, so the delta-v is added to that state instead (horizontal in x/z,
   * vertical in y), matching the mock's "impulse is a velocity change" rule rather than dropping the
   * knockback on the floor. A grounded character's vertical kick is immediately re-clamped by the
   * controller's snap-to-ground, and its horizontal kick is still stopped by walls: the impulse moves
   * the wish, the controller decides the resulting position.
   */
  applyImpulse(id: EntityId, impulse: Vector3): void {
    const record = this.requireBody(id);
    const motion = record.character;
    if (motion !== null) {
      motion.horizontalVelocity = {
        x: motion.horizontalVelocity.x + impulse.x,
        y: 0,
        z: motion.horizontalVelocity.z + impulse.z,
      };
      motion.verticalVelocity += impulse.y;
      return;
    }
    if (!record.body.isDynamic()) {
      return;
    }
    const mass = this.effectiveMass(record);
    record.body.applyImpulse(
      {
        x: impulse.x * mass,
        y: impulse.y * mass,
        z: impulse.z * mass,
      },
      true,
    );
  }

  /**
   * Queues the next pose of a kinematic body. `MockPhysics.setKinematicTarget` teleports
   * immediately, and Rapier applies a queued pose during the next {@link step}; for
   * `kinematicVelocity` and non-kinematic bodies this teleports to match the mock, since those body
   * types have no next-pose concept.
   *
   * {@link getTransform} keeps reporting the last simulated pose until a step has consumed the
   * target, which is what "target" means here.
   *
   * A character is the exception (PLY-002): the controller writes its next translation every step, so a
   * queued pose would be silently overwritten on the tick that was supposed to consume it. So for a
   * character this teleports — the pose is applied to Rapier immediately — and clears the
   * {@link CharacterMotion}, so a respawn through the contract's own teleport cannot inherit the old
   * fall speed or a stale grounded flag. The immediate move makes `getTransform` agree with the mock
   * here too, which is what `test/zone-containment-physics.test.ts`'s `place()` helper relies on to
   * stand the capsule over a probe start.
   */
  setKinematicTarget(id: EntityId, target: Transform): void {
    const record = this.requireBody(id);
    record.kinematicTarget = cloneTransform(target);
    if (record.character !== null) {
      record.body.setTranslation({ ...target.position }, true);
      record.body.setNextKinematicTranslation({ ...target.position });
      this.resetCharacterMotion(record);
      return;
    }
    if (record.kind === "kinematicPosition") {
      record.body.setNextKinematicTranslation({ ...target.position });
      record.body.setNextKinematicRotation({ ...target.rotation });
      return;
    }
    record.body.setTranslation({ ...target.position }, true);
    record.body.setRotation({ ...target.rotation }, true);
    record.body.setLinvel(ZERO_VECTOR, true);
  }


  // ------------------------------------------------------------------ movement

  /**
   * Contract movement is intent, not force: `MockPhysics.applyMovementIntent` overwrites the planar
   * velocity with `wishDirection * desiredSpeedMps` and leaves `y` alone unless `jump` is set, so this
   * writes velocity directly instead of accelerating the capsule. The acceleration and friction model
   * the shipped game wants (PACKETS.md GRND-001/GRND-002) belongs to the movement system on top of this;
   * hiding it in the adapter would leave the two backends disagreeing about who owns velocity.
   *
   * `intent.airControl` and `intent.vault` are ignored, exactly as the mock ignores them: the contract
   * hands the adapter a wish direction and a speed, so air control has nothing to scale, and a vault
   * needs a launch height and length the contract does not carry.
   *
   * A character's wish lands on the {@link CharacterMotion} the next {@link stepCharacters} consumes —
   * same numbers, one tick later than the mock applies them, because the controller has to see the wish
   * before Rapier integrates. `jump` does not set y velocity here: it queues a jump
   * ({@link CharacterMotion.jumpQueued}) that {@link GroundedCharacterController.move} spends only on a
   * tick whose last move reported the character grounded, so holding jump while running off a ledge no
   * longer buys the free mid-air launch the old dynamic capsule got. A second intent inside the same
   * tick overwrites the first, which is the same last-write-wins the planar velocity already had.
   *
   * @throws NotImplementedError for a non-character `kinematicPosition` body, whose velocity Rapier
   *   derives from the next kinematic pose; {@link setKinematicTarget} is their position-level control, as
   *   it is in {@link setVelocity}. A `fixed` body is written and then ignored by Rapier, which is what
   *   the mock's integrator does with it too.
   */
  applyMovementIntent(id: EntityId, intent: MovementIntent): void {
    const record = this.requireBody(id);
    const motion = record.character;
    if (motion !== null) {
      motion.horizontalVelocity = {
        x: intent.wishDirection.x * intent.desiredSpeedMps,
        y: 0,
        z: intent.wishDirection.z * intent.desiredSpeedMps,
      };
      if (intent.jump) {
        motion.jumpQueued = true;
      }
      return;
    }
    if (record.kind === "kinematicPosition") {
      throw new NotImplementedError(
        "applyMovementIntent",
        "velocity-level control of kinematicPosition bodies; use setKinematicTarget",
      );
    }
    const current = record.body.linvel();
    record.body.setLinvel(
      {
        x: intent.wishDirection.x * intent.desiredSpeedMps,
        y: intent.jump ? PLACEHOLDER_JUMP_SPEED_MPS : current.y,
        z: intent.wishDirection.z * intent.desiredSpeedMps,
      },
      true,
    );
  }

  // ------------------------------------------------------------------- queries

  /**
   * Nearest solid hit along `dir`, or `null` when nothing lies within `maxDist`.
   *
   * Rapier scales `timeOfImpact` by the length of the ray vector, so the direction is normalised first
   * and the reported distance is in metres — the same unit assumption `MockPhysics`'s `t / |dir|` makes.
   * Where the mock approximates every collider as a bounding sphere and returns `-dir` as the normal
   * (`raySphere` in `mock-physics.ts`), this reports Rapier's exact shape hit and real surface normal,
   * which is what the game is written against.
   *
   * A zero-length direction, or a `maxDist` that is not a positive number, hits nothing: that is the
   * reading of the mock's `t > maxDist` guard that keeps `NaN` away from callers.
   *
   * Rapier rebuilds its scene-query structures inside `world.step()`, so this sees the world as of the
   * last {@link step}: a body created, or teleported by {@link setTransform}, since the last step is not
   * hit at all, and a moved body is found at its previous pose. The mock walks its live body list and
   * has no such lag, so a spawn-then-probe sequence in the same frame must step here first.
   */
  raycast(origin: Vector3, dir: Vector3, maxDist: number, filter?: QueryFilter): RayHit | null {
    const { rapier, world } = this.requireWorld();
    const length = Math.hypot(dir.x, dir.y, dir.z);
    if (length === 0 || !(maxDist > 0)) {
      return null;
    }
    const unit = { x: dir.x / length, y: dir.y / length, z: dir.z / length };
    const ray = new rapier.Ray(origin, unit);
    const hit = world.castRayAndGetNormal(
      ray,
      clampQueryDistance(maxDist),
      true,
      undefined,
      undefined,
      undefined,
      undefined,
      (collider) => this.acceptsCollider(collider, filter),
    );
    // Rapier's `Ray` is a plain JS descriptor (no WASM handle of its own), so nothing to free here; the
    // hit it returns borrows the world, and the record lookup below copies what the contract needs.
    if (hit === null) {
      return null;
    }
    const record = this.byColliderHandle.get(hit.collider.handle);
    if (record === undefined) {
      return null;
    }
    return {
      entityId: record.id,
      point: {
        x: origin.x + unit.x * hit.timeOfImpact,
        y: origin.y + unit.y * hit.timeOfImpact,
        z: origin.z + unit.z * hit.timeOfImpact,
      },
      normal: vector3(hit.normal),
      distance: hit.timeOfImpact,
    };
  }

  /**
   * Every body whose collider overlaps `shape` placed at `pose`, ordered by distance from
   * `pose.position`.
   *
   * `QueryResult.distance` is centre-to-centre — the measure `MockPhysics.queryShape` reports — so
   * ordering lines up across backends even though Rapier's overlap test is exact where the mock's is a
   * sphere test. Trigger volumes (Rapier sensors) count as overlaps, as every body does in the mock.
   *
   * Like {@link raycast}, this reports the world as of the last {@link step}, not as of `createBody`.
   */
  queryShape(shape: ColliderShape, pose: Transform, filter?: QueryFilter): QueryResult[] {
    const { world } = this.requireWorld();
    const results: QueryResult[] = [];
    world.intersectionsWithShape(
      { ...pose.position },
      { ...pose.rotation },
      this.colliderDescFor(shape).shape,
      (collider) => {
        const record = this.byColliderHandle.get(collider.handle);
        if (record !== undefined) {
          results.push({
            entityId: record.id,
            distance: distanceBetween(pose.position, collider.translation()),
          });
        }
        return true;
      },
      undefined,
      undefined,
      undefined,
      undefined,
      (collider) => this.acceptsCollider(collider, filter),
    );
    return results.sort((a, b) => a.distance - b.distance);
  }
  // -------------------------------------------------------------------- events

  /**
   * Collision `started`/`ended` pairs Rapier reported during the last {@link step}.
   *
   * `step` already drained Rapier's event queue into the pending buffers, so neither event drain
   * touches Rapier and the two kinds survive whichever order the caller reads them in — Rapier's queue
   * cannot be read twice. Draining clears the buffer, so each pair is delivered exactly once.
   *
   * The mock derives its events per step instead (a `started` at the first step two bodies overlap, an
   * `ended` at the first step that misses them), so a pair that flickers across steps reports more
   * events there than here, where Rapier's own contact graph decides when a contact began and ended.
   */
  drainCollisionEvents(): CollisionEvent[] {
    const events = this.pendingCollisions;
    this.pendingCollisions = [];
    return events;
  }

  /**
   * Trigger `entered`/`exited` pairs from the last {@link step}. {@link createBody} turns
   * `semanticTag === "trigger"` into a Rapier sensor, and Rapier reports one intersection event per
   * sensor-against-solid pair, which `step` delivers with `triggerId` on the sensor side because
   * Rapier's pair order is arbitrary.
   *
   * Two overlapping sensors report nothing: Rapier's narrow phase never pairs a sensor with another
   * sensor, so trigger-volume-inside-trigger-volume has no analogue here. `MockPhysics` derives no
   * events at all (`emitTrigger` is a test hook), so there is no mock-side rule this diverges from.
   */
  drainTriggerEvents(): TriggerEvent[] {
    const events = this.pendingTriggers;
    this.pendingTriggers = [];
    return events;
  }

  // ----------------------------------------------------------------- internals

  /** @throws If `init()` has not loaded the Rapier module yet. */
  private requireRapier(): RapierModule {
    if (this.rapier === null) {
      throw new Error("RapierPhysics: Rapier is not loaded; call init() first");
    }
    return this.rapier;
  }

  /**
   * The live world, event queue and loaded module.
   *
   * @throws If `init()` has not run or {@link dispose} has already been called.
   */
  private requireWorld(): { rapier: RapierModule; world: World; eventQueue: EventQueue } {
    const rapier = this.rapier;
    const world = this.world;
    const eventQueue = this.eventQueue;
    if (rapier === null || world === null || eventQueue === null) {
      throw new Error("RapierPhysics: no world; call init() first (dispose() closes it)");
    }
    return { rapier, world, eventQueue };
  }

  /** @throws If `id` was never created or has been removed. */
  private requireBody(id: EntityId): RapierBody {
    const record = this.bodies.get(id);
    if (record === undefined) {
      throw new Error(`RapierPhysics: no body for entity ${id}`);
    }
    return record;
  }

  /** Whether a body survives a `QueryFilter`: `excludeEntityIds`, then `onlySemanticTags`. */
  private accepts(record: RapierBody, filter: QueryFilter | undefined): boolean {
    if (filter === undefined) {
      return true;
    }
    if (filter.excludeEntityIds?.includes(record.id) === true) {
      return false;
    }
    const tags = filter.onlySemanticTags;
    if (tags === undefined || tags.length === 0) {
      return true;
    }
    return record.semanticTag !== undefined && tags.includes(record.semanticTag);
  }

  /**
   * Filter test for a collider handle Rapier handed back. A collider this adapter never registered is
   * not a hit, so stray handles cannot leak an `EntityId` that game code cannot resolve.
   */
  private acceptsCollider(collider: Collider, filter: QueryFilter | undefined): boolean {
    const record = this.byColliderHandle.get(collider.handle);
    return record !== undefined && this.accepts(record, filter);
  }

  /**
   * Mass used to turn a contract impulse (delta-v) into a real Rapier impulse. {@link createCharacter}
   * records `CharacterDesc.mass` — and builds its collider so Rapier's own derived mass agrees with it.
   * {@link createBody} records `NaN` and lets Rapier derive mass from the collider's density, so
   * Rapier's figure is used then.
   */
  private effectiveMass(record: RapierBody): number {
    if (Number.isFinite(record.mass) && record.mass > 0) {
      return record.mass;
    }
    const rapierMass = record.body.mass();
    return rapierMass > 0 ? rapierMass : FALLBACK_BODY_MASS;
  }

  /**
   * Moves every character through the world's {@link GroundedCharacterController} ahead of
   * `world.step()` (PLY-002) — the only path that writes a character's next kinematic translation.
   *
   * Gravity, the queued jump and the grounded flag all happen inside {@link
   * GroundedCharacterController.move}, because Rapier keeps none of that state for a
   * `kinematicPositionBased` body; the per-character record is what carries it between ticks. The fall
   * *rate* is the tuning's rather than the world's — {@link characterTuning} says why — and the world's
   * gravity vector travels along because Rapier needs it to decide which surfaces count as slopes.
   */
  private stepCharacters(dt: number): void {
    if (this.characterMotions === 0) {
      return;
    }
    const { world } = this.requireWorld();
    const controller = this.requireCharacterController();
    const gravityY = world.gravity.y;
    for (const record of this.bodies.values()) {
      const motion = record.character;
      if (motion === null) {
        continue;
      }
      controller.move(motion, record.body, record.collider, {
        gravityY,
        dt,
        filter: (collider) => this.blocksCharacter(record, collider),
      });
    }
  }

  /**
   * The shipped-data answer to "is this collider something the character can be stopped by?".
   *
   * A collider this adapter never registered counts as an obstacle — an unknown is assumed solid, since
   * the alternative is walking through level geometry. The character's own collider and any other
   * character's never block (Rapier excludes the subject collider itself; this keeps the predicate
   * honest if a second character is ever added). Rapier sensors — every `semanticTag === "trigger"`
   * volume — never block, which is the character-controller half of the rule
   * `world-colliders.ts:1006` applies to the nav grid, and the rest is the tag deny-list in
   * {@link NON_BLOCKING_CHARACTER_TAGS}.
   */
  private blocksCharacter(self: RapierBody, collider: Collider): boolean {
    if (collider.handle === self.collider.handle) {
      return false;
    }
    const record = this.byColliderHandle.get(collider.handle);
    if (record === undefined) {
      return true;
    }
    if (record.kind === "character" || record.isTrigger) {
      return false;
    }
    const tag = record.semanticTag;
    return tag === undefined || !NON_BLOCKING_CHARACTER_TAGS.has(tag);
  }

  /** Clears a character's motion after a teleport; a no-op for every other kind of body. */
  private resetCharacterMotion(record: RapierBody): void {
    if (record.character !== null) {
      record.character = createCharacterMotion();
    }
  }

  /** @throws If {@link init} has not run, or {@link dispose} has already freed the controller. */
  private requireCharacterController(): GroundedCharacterController {
    if (this.characterController === null) {
      throw new Error("RapierPhysics: no character controller; call init() first (dispose() frees it)");
    }
    return this.characterController;
  }

  /**
   * Contract body kind → the matching Rapier body descriptor, posed at `transform`. The adapter-only
   * `"character"` kind never reaches here: {@link createCharacter} builds its own dynamic descriptor.
   */
  private rigidBodyDescFor(kind: RigidBodyDesc["kind"], transform: Transform): RapierRigidBodyDesc {
    const rapier = this.requireRapier();
    const desc =
      kind === "fixed"
        ? rapier.RigidBodyDesc.fixed()
        : kind === "kinematicPosition"
          ? rapier.RigidBodyDesc.kinematicPositionBased()
          : kind === "kinematicVelocity"
            ? rapier.RigidBodyDesc.kinematicVelocityBased()
            : rapier.RigidBodyDesc.dynamic();
    return desc
      .setTranslation(transform.position.x, transform.position.y, transform.position.z)
      .setRotation({ ...transform.rotation });
  }

  /** Contract shape → Rapier collider descriptor. */
  private colliderDescFor(shape: ColliderShape): RapierColliderDesc {
    const rapier = this.requireRapier();
    switch (shape.kind) {
      case "ball":
        return rapier.ColliderDesc.ball(shape.radius);
      case "cuboid":
        return rapier.ColliderDesc.cuboid(shape.halfExtents.x, shape.halfExtents.y, shape.halfExtents.z);
      case "capsule":
        // The contract's `halfHeight` is the half-length of the cylindrical section — the reading
        // `MockPhysics`'s `halfHeight + radius` approximation takes, and Rapier's `capsule(halfHeight,
        // radius)` the same. A capsule stood along another axis would need a collider rotation this
        // contract has no field for.
        return rapier.ColliderDesc.capsule(shape.halfHeight, shape.radius);
    }
  }

  /**
   * Creates the Rapier body and its single collider, then records both so Rapier's handles resolve back
   * to `id` in events and query callbacks. `mass` is the caller's own figure where one exists
   * ({@link createCharacter} hands over `CharacterDesc.mass`) and `NaN` where Rapier should derive mass
   * from collider density ({@link createBody}); {@link effectiveMass} reads it back.
   *
   * One collider per body is all `RigidBodyDesc` can ask for, so no list is kept: the arena's one-way
   * platforms are their own entities (PACKETS.md), not extra colliders on one body.
   *
   * Both factory paths run through here, so this is where the two creation guards live. The capacity
   * check is the same D-208 ceiling `MockPhysics.assertCapacity()`
   * (`packages/testing/src/mock-physics.ts`) asserts, taken verbatim so boundary tests can hold both
   * backends to one number and message shape. The duplicate-id check is a deliberate divergence from the
   * mock, which overwrites silently: a Rapier body is a handle into the WASM world, so replacing the
   * record would leave the first body simulating forever — unremovable by id, invisible to queries
   * ({@link acceptsCollider} drops unregistered colliders), and still pushing contacts into the event
   * queue.
   */
  private register(
    id: EntityId,
    bodyDesc: RapierRigidBodyDesc,
    colliderDesc: RapierColliderDesc,
    kind: BodyKind,
    semanticTag: string | undefined,
    isTrigger: boolean,
    mass: number,
  ): RapierBody {
    const { world } = this.requireWorld();
    if (this.bodies.has(id)) {
      throw new Error(`RapierPhysics: entity ${id} already has a body; removeBody() before re-creating it`);
    }
    if (this.bodies.size >= RapierPhysics.BODY_LIMIT) {
      throw new Error(`RapierPhysics: body limit of ${RapierPhysics.BODY_LIMIT} reached`);
    }
    const body = world.createRigidBody(bodyDesc);
    const collider = world.createCollider(colliderDesc, body);
    const record: RapierBody = {
      id,
      body,
      collider,
      kind,
      semanticTag,
      isTrigger,
      mass,
      kinematicTarget: transformOf(body.translation(), body.rotation()),
      // {@link createCharacter} attaches the motion right after; every other kind never carries one.
      character: null,
    };
    this.bodies.set(id, record);
    this.byColliderHandle.set(collider.handle, record);
    return record;
  }
}

/**
 * Mass {@link RapierPhysics.effectiveMass} falls back to when neither a factory recorded one nor Rapier
 * reports a positive mass yet. Rapier's default collider density is 1.0, so a derived mass of zero only
 * happens for a degenerate shape; treating those as 1kg keeps impulses finite.
 */
const FALLBACK_BODY_MASS = 1;

/**
 * Ceiling for query distances handed to Rapier. Rapier accepts any finite positive `maxToi`/`maxDist`;
 * the cap only stops an `Infinity` or absurd range from turning one query into a sweep of the whole
 * world, and sits far above the arena's longest span (PACKETS.md).
 */
const MAX_QUERY_DISTANCE = 1000;

/** A positive, finite, capped query distance for Rapier's query methods. */
function clampQueryDistance(distance: number): number {
  return Math.min(distance, MAX_QUERY_DISTANCE);
}

/**
 * Volume of the capsule Rapier builds for `ColliderDesc.capsule(halfHeight, radius)` — the cylinder
 * `πr²·2h` plus a full sphere `4/3·πr³`. {@link RapierPhysics.createCharacter} divides
 * `CharacterDesc.mass` by this to get the density that yields that mass.
 */
function capsuleVolume(halfHeight: number, radius: number): number {
  return Math.PI * radius * radius * (2 * halfHeight + (4 / 3) * radius);
}

/** Point-to-point distance — the measure `QueryResult.distance` reports, as in the mock. */
function distanceBetween(a: Vector3, b: Vector3): number {
  return Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z);
}

/** Rapier's `Vector` → the contract's plain {@link Vector3}. */
function vector3(value: RapierVector): Vector3 {
  return { x: value.x, y: value.y, z: value.z };
}

/** Rapier's position and rotation → the contract's {@link Transform}. */
function transformOf(position: RapierVector, rotation: RapierRotation): Transform {
  return {
    position: vector3(position),
    rotation: { x: rotation.x, y: rotation.y, z: rotation.z, w: rotation.w },
  };
}

/** A detached copy, so a caller's object is never the one kept on a record. */
function cloneTransform(transform: Transform): Transform {
  return transformOf(transform.position, transform.rotation);
}

/** The velocity to clear a body's motion with, for {@link RapierPhysics.setTransform}. */
const ZERO_VECTOR: RapierVector = { x: 0, y: 0, z: 0 };

/**
 * `RigidBodyDesc` as its own builder chain leaves it. Naming it here keeps Rapier's module namespace out
 * of method signatures while the descriptors are still built through `rapier.RigidBodyDesc`.
 */
type RapierRigidBodyDesc = ReturnType<RapierModule["RigidBodyDesc"]["fixed"]>;

/** As {@link RapierRigidBodyDesc}, for the collider builder chain. */
type RapierColliderDesc = ReturnType<RapierModule["ColliderDesc"]["ball"]>;

