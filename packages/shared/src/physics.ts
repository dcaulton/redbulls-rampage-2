/**
 * Physics adapter contract.
 *
 * Verbatim shape from 07_TECH_ARCHITECTURE.md "Physics abstraction — IPhysics".
 * Rapier is the only implementation and it lives in packages/physics-rapier.
 */

import type { EntityId } from "./ids";
import type { AABB, Quaternion, Transform, Vector3 } from "./geometry";

export interface PhysicsOptions {
  readonly gravity: Vector3;
  /** Fixed step the adapter is expected to be driven at. Canon: 60 Hz, 30 Hz fallback. */
  readonly fixedStepHz: number;
  /** Force the WASM entrypoint/URL. Used to decide bundled vs static asset. */
  readonly wasmSource?: "bundled" | "static";
}

export interface CharacterDesc {
  readonly halfHeight: number;
  readonly radius: number;
  readonly mass: number;
  readonly standingUp: boolean;
}

export type ColliderShape =
  | { readonly kind: "cuboid"; readonly halfExtents: Vector3 }
  | { readonly kind: "ball"; readonly radius: number }
  | { readonly kind: "capsule"; readonly halfHeight: number; readonly radius: number };

export type BodyKind = "dynamic" | "fixed" | "kinematicPosition" | "kinematicVelocity";

export interface RigidBodyDesc {
  readonly kind: BodyKind;
  readonly transform: Transform;
  readonly collider: ColliderShape;
  readonly restitution?: number;
  readonly friction?: number;
  readonly semanticTag?: string;
}

/** Movement intent, not force. Arcade movement is intent-driven by design. */
export interface MovementIntent {
  /** Normalised wish direction in world space, length <= 1. */
  readonly wishDirection: Vector3;
  readonly desiredSpeedMps: number;
  readonly jump: boolean;
  readonly vault: boolean;
  readonly airControl: number;
  /**
   * The body stance asked for this tick: `true` is the crouched posture (`PLY-007`).
   *
   * **Decided here, drawn elsewhere.** No physics adapter reads this field — a crouched capsule is
   * `CR-5-2`, still deferred by D-758, so the body keeps its standing volume and its standing clearance.
   * It is on the intent rather than left on the keyboard because the system that reads the keys
   * (`game-core/src/player/movement.ts`) is the one place allowed to decide that a crouch is happening;
   * the shell then renders `lastIntent()` instead of polling `IInput` a second time and disagreeing with
   * the system that also stopped the character.
   *
   * Optional, and optional forever: an absent stance reads as standing, and every intent built before
   * `PLY-007` keeps compiling and behaves identically. The *motion* half of a crouch is not this field —
   * it is `desiredSpeedMps` authored to 0 while the stance is held, which is what actually halts the body.
   */
  readonly crouch?: boolean;
}

export interface RayHit {
  readonly entityId: EntityId;
  readonly point: Vector3;
  readonly normal: Vector3;
  readonly distance: number;
}

export interface QueryFilter {
  readonly excludeEntityIds?: readonly EntityId[];
  readonly onlySemanticTags?: readonly string[];
}

export interface QueryResult {
  readonly entityId: EntityId;
  readonly distance: number;
}

export interface CollisionEvent {
  readonly entityIdA: EntityId;
  readonly entityIdB: EntityId;
  readonly started: boolean;
}

export interface TriggerEvent {
  readonly triggerId: EntityId;
  readonly otherEntityId: EntityId;
  readonly entered: boolean;
}

export interface IPhysics {
  init(options: PhysicsOptions): Promise<void>;
  step(dt: number): void;

  createCharacter(id: EntityId, desc: CharacterDesc): void;
  createBody(id: EntityId, desc: RigidBodyDesc): void;
  removeBody(id: EntityId): void;

  applyMovementIntent(id: EntityId, intent: MovementIntent): void;
  applyImpulse(id: EntityId, impulse: Vector3): void;
  setKinematicTarget(id: EntityId, target: Transform): void;

  /**
   * Where the adapter actually put a body (D-739).
   *
   * Both shipped adapters have answered this since GRND-001 (`rapier-physics.ts:286`,
   * `mock-physics.ts:143`); it was absent from the contract, which forced `apps/web/src/boot.ts` to
   * widen the type locally and left GRND-001b's read-back request open. It is on the contract now, so
   * a movement system in `game-core` may read where its character ended up without importing an
   * adapter — the package boundary in 07 "Package dependency rules" is the reason this half of the
   * read-back has to be here rather than in `game-core`.
   */
  getTransform(id: EntityId): Transform;
  /** Body velocity in world units per second — the other half of the same read-back (D-739). */
  getVelocity(id: EntityId): Vector3;

  raycast(origin: Vector3, dir: Vector3, maxDist: number, filter?: QueryFilter): RayHit | null;
  queryShape(shape: ColliderShape, pose: Transform, filter?: QueryFilter): QueryResult[];

  drainCollisionEvents(): CollisionEvent[];
  drainTriggerEvents(): TriggerEvent[];

  /**
   * World health in one call: is there a world, is its WASM resident, how many bodies, what step
   * rate. Contract since D-739 — the boot report's `physicsWasmLoaded` and the debug overlay's physics
   * segment both need it, which is what made the old "debug helper, not contract" comment false.
   */
  status(): PhysicsStatus;

  dispose(): void;
}

/** What `IPhysics.status()` answers (D-739: contract, not a debug-only helper). */
export interface PhysicsStatus {
  readonly initialised: boolean;
  readonly wasmLoaded: boolean;
  readonly bodyCount: number;
  readonly stepHz: number;
}

export const DEFAULT_GRAVITY: Readonly<Vector3> = Object.freeze({ x: 0, y: -24, z: 0 });
export const DEFAULT_FIXED_STEP_HZ = 60;

export const aabbOverlaps = (a: AABB, b: AABB): boolean =>
  a.min.x <= b.max.x && a.max.x >= b.min.x &&
  a.min.y <= b.max.y && a.max.y >= b.min.y &&
  a.min.z <= b.max.z && a.max.z >= b.min.z;

export const identityQuaternion = (): Quaternion => ({ x: 0, y: 0, z: 0, w: 1 });
