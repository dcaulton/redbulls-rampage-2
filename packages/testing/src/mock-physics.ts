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

interface MockBody {
  readonly id: EntityId;
  readonly desc: RigidBodyDesc | CharacterDesc;
  transform: Transform;
  velocity: Vector3;
  sleeping: boolean;
}

/**
 * Deterministic headless physics double implementing the real `IPhysics`
 * contract, so integration tests exercise genuine adapter wiring without
 * Rapier's WASM (07: packages/testing owns "mock adapters").
 *
 * Integration axis (D-108): `createCharacter` takes a CharacterDesc and the
 * capsule dimensions survive a step. `step()` Euler-integrates with the
 * configured gravity so drift is observable rather than hidden.
 */
export class MockPhysics implements IPhysics {
  /** D-208 hard ceiling, asserted by boundary tests. */
  static readonly BODY_LIMIT = 400;

  private readonly bodies = new Map<EntityId, MockBody>();
  private options: PhysicsOptions = { gravity: { x: 0, y: -24, z: 0 }, fixedStepHz: 60 };
  private collisions: CollisionEvent[] = [];
  private triggers: TriggerEvent[] = [];

  ready = false;
  wasmLoaded = false;
  paused = false;
  timeScale = 1;

  /** Every step call, so tests can pin tick counts and dt values. */
  readonly stepLog: Array<{ dt: number; bodyCount: number }> = [];

  async init(options: PhysicsOptions): Promise<void> {
    this.options = options;
    this.wasmLoaded = true;
    this.ready = true;
  }

  step(dt: number): void {
    if (this.paused) {
      this.stepLog.push({ dt: 0, bodyCount: this.bodies.size });
      return;
    }
    const scaled = dt * this.timeScale;
    this.stepLog.push({ dt: scaled, bodyCount: this.bodies.size });

    for (const body of this.bodies.values()) {
      if (body.sleeping) continue;
      const isFixed = "kind" in body.desc && body.desc.kind === "fixed";
      if (isFixed) continue;

      const isDynamic = !("kind" in body.desc) || body.desc.kind === "dynamic";
      if (isDynamic) {
        body.velocity = { ...body.velocity, y: body.velocity.y + this.options.gravity.y * scaled };
      }
      body.transform = {
        position: {
          x: body.transform.position.x + body.velocity.x * scaled,
          y: body.transform.position.y + body.velocity.y * scaled,
          z: body.transform.position.z + body.velocity.z * scaled,
        },
        rotation: body.transform.rotation,
      };
    }
  }

  createCharacter(id: EntityId, desc: CharacterDesc): void {
    this.assertCapacity();
    this.bodies.set(id, {
      id,
      desc,
      transform: {
        position: { x: 0, y: desc.halfHeight, z: 0 },
        rotation: { x: 0, y: 0, z: 0, w: 1 },
      },
      velocity: { x: 0, y: 0, z: 0 },
      sleeping: false,
    });
  }

  createBody(id: EntityId, desc: RigidBodyDesc): void {
    this.assertCapacity();
    this.bodies.set(id, {
      id,
      desc,
      transform: desc.transform,
      velocity: { x: 0, y: 0, z: 0 },
      sleeping: desc.kind === "fixed",
    });
  }

  removeBody(id: EntityId): void {
    this.bodies.delete(id);
  }

  applyMovementIntent(id: EntityId, intent: MovementIntent): void {
    const body = this.bodies.get(id);
    if (!body) return;
    body.velocity = {
      x: intent.wishDirection.x * intent.desiredSpeedMps,
      y: intent.jump ? 8 : body.velocity.y,
      z: intent.wishDirection.z * intent.desiredSpeedMps,
    };
    body.sleeping = false;
  }

  applyImpulse(id: EntityId, impulse: Vector3): void {
    const body = this.bodies.get(id);
    if (!body) return;
    body.velocity = {
      x: body.velocity.x + impulse.x,
      y: body.velocity.y + impulse.y,
      z: body.velocity.z + impulse.z,
    };
    body.sleeping = false;
  }

  setKinematicTarget(id: EntityId, target: Transform): void {
    const body = this.bodies.get(id);
    if (body) body.transform = target;
  }

  getTransform(id: EntityId): Transform {
    return this.require(id).transform;
  }

  getVelocity(id: EntityId): Vector3 {
    return this.require(id).velocity;
  }

  isSleeping(id: EntityId): boolean {
    return this.require(id).sleeping;
  }

  setSleep(id: EntityId, sleeping: boolean): void {
    const body = this.bodies.get(id);
    if (body) body.sleeping = sleeping;
  }

  raycast(origin: Vector3, dir: Vector3, maxDist: number, filter?: QueryFilter): RayHit | null {
    let best: RayHit | null = null;
    for (const body of this.bodies.values()) {
      if (filter?.excludeEntityIds?.includes(body.id)) continue;
      const t = raySphere(origin, dir, body.transform.position, shapeRadius(colliderOf(body.desc)));
      if (t === null || t > maxDist) continue;
      if (!best || t < best.distance) {
        best = {
          entityId: body.id,
          distance: t,
          point: { x: origin.x + dir.x * t, y: origin.y + dir.y * t, z: origin.z + dir.z * t },
          normal: { x: -dir.x, y: -dir.y, z: -dir.z },
        };
      }
    }
    return best;
  }

  queryShape(shape: ColliderShape, pose: Transform, filter?: QueryFilter): QueryResult[] {
    const out: QueryResult[] = [];
    const reach0 = shapeRadius(shape);
    for (const body of this.bodies.values()) {
      if (filter?.excludeEntityIds?.includes(body.id)) continue;
      const d = distance(body.transform.position, pose.position);
      if (d <= reach0 + shapeRadius(colliderOf(body.desc))) out.push({ entityId: body.id, distance: d });
    }
    return out.sort((a, b) => a.distance - b.distance);
  }

  /** Test hooks: queue events the game systems will drain next tick. */
  emitCollision(a: EntityId, b: EntityId, started = true): void {
    this.collisions.push({ entityIdA: a, entityIdB: b, started });
  }

  emitTrigger(triggerId: EntityId, other: EntityId, entered = true): void {
    this.triggers.push({ triggerId, otherEntityId: other, entered });
  }

  drainCollisionEvents(): CollisionEvent[] {
    const drained = this.collisions;
    this.collisions = [];
    return drained;
  }

  drainTriggerEvents(): TriggerEvent[] {
    const drained = this.triggers;
    this.triggers = [];
    return drained;
  }

  status(): PhysicsStatus {
    return {
      initialised: this.ready,
      wasmLoaded: this.wasmLoaded,
      bodyCount: this.bodies.size,
      stepHz: this.options.fixedStepHz,
    };
  }

  dispose(): void {
    this.bodies.clear();
    this.collisions = [];
    this.triggers = [];
    this.ready = false;
    this.wasmLoaded = false;
  }

  private require(id: EntityId): MockBody {
    const body = this.bodies.get(id);
    if (!body) throw new Error(`MockPhysics: unknown body ${id}`);
    return body;
  }

  private assertCapacity(): void {
    if (this.bodies.size >= MockPhysics.BODY_LIMIT) {
      throw new Error(`MockPhysics: body limit of ${MockPhysics.BODY_LIMIT} reached`);
    }
  }
}


function colliderOf(desc: CharacterDesc | RigidBodyDesc): ColliderShape {
  return "collider" in desc
    ? desc.collider
    : { kind: "capsule", halfHeight: desc.halfHeight, radius: desc.radius };
}

function shapeRadius(shape: ColliderShape): number {
  switch (shape.kind) {
    case "ball":
    case "capsule":
      return shape.radius;
    case "cuboid":
      return Math.max(shape.halfExtents.x, shape.halfExtents.y, shape.halfExtents.z);
  }
}

function distance(a: Vector3, b: Vector3): number {
  const dx = a.x - b.x;
  const dy = a.y - b.y;
  const dz = a.z - b.z;
  return Math.sqrt(dx * dx + dy * dy + dz * dz);
}

function raySphere(origin: Vector3, dir: Vector3, center: Vector3, radius: number): number | null {
  const ox = origin.x - center.x;
  const oy = origin.y - center.y;
  const oz = origin.z - center.z;
  const b = ox * dir.x + oy * dir.y + oz * dir.z;
  const c = ox * ox + oy * oy + oz * oz - radius * radius;
  const disc = b * b - c;
  if (disc < 0) return null;
  const t = -b - Math.sqrt(disc);
  return t < 0 ? null : t;
}
