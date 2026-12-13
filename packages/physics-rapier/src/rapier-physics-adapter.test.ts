/**
 * `RapierPhysics` driven by the real Rapier WASM — GRND-001's acceptance line, "loads Rapier WASM and
 * steps a character controller". Parts of that cannot be probed against `MockPhysics`, which has no
 * WASM, no sensors and no Rapier sleep flag.
 *
 * Conventions:
 * - Each case builds its own adapter through {@link freshWorld} and disposes it in `afterEach`, so at
 *   most one Rapier world is alive at a time: `dispose()` frees WASM handles the whole process shares.
 * - Where the adapter deliberately diverges from `MockPhysics` (`packages/testing/src/mock-physics.ts`)
 *   the case says which way and points at the line in `rapier-physics.ts` that decides it. The mock is
 *   not imported here — `eslint.config.js` keeps `@rbr2/testing` out of the package sources — so the mock
 *   behaviours cited below are the documented ones, asserted from the adapter side only.
 * - Rapier's world, body records and Rapier-side flags (body type, sensor flag, sleep flag, body count)
 *   are read through {@link worldOf} / {@link recordOf}: Rapier exposes no public handle→entity map, so
 *   without the adapter's private maps these would be unobservable, and a public inspection API invented
 *   for tests would be the worse trade.
 * - Rapier's scene-query structures are rebuilt inside `world.step()`, so a body that has never been
 *   stepped past is not hittable: the raycast and queryShape cases step once after building their scene.
 *   The mock walks its live body list and needs no such step — see the `raycast` doc comment.
 */

import { afterEach, describe, expect, it } from "vitest";

import { RigidBodyType, type Collider, type RigidBody, type World } from "@dimforge/rapier3d-compat";
import type {
  CharacterDesc,
  ColliderShape,
  MovementIntent,
  PhysicsOptions,
  RigidBodyDesc,
  Transform,
  Vector3,
} from "@rbr2/shared";

import { NotImplementedError } from "./not-implemented-error";
import { RapierPhysics } from "./rapier-physics";

const FIXED_STEP_HZ = 60;
const FIXED_DT = 1 / FIXED_STEP_HZ;
/** `DEFAULT_GRAVITY` in `packages/shared/src/physics.ts`; used to predict integration by hand. */
const GRAVITY_Y = -24;
/** `PLACEHOLDER_JUMP_SPEED_MPS` in `rapier-physics.ts`. */
const JUMP_SPEED_MPS = 8;

const options = (fixedStepHz: number = FIXED_STEP_HZ): PhysicsOptions => ({
  gravity: { x: 0, y: GRAVITY_Y, z: 0 },
  fixedStepHz,
});

const pose = (x: number, y: number, z: number): Transform => ({
  position: { x, y, z },
  rotation: { x: 0, y: 0, z: 0, w: 1 },
});

const velocity = (x: number, y: number, z: number): Vector3 => ({ x, y, z });

const cuboid = (half: number): ColliderShape => ({
  kind: "cuboid",
  halfExtents: velocity(half, half, half),
});

/** A 2×2×2 cube centred on the given point; Rapier derives its mass from the default density of 1. */
const cube = (
  kind: RigidBodyDesc["kind"],
  x: number,
  y: number,
  z: number,
  semanticTag = "wall",
): RigidBodyDesc => ({ kind, transform: pose(x, y, z), collider: cuboid(1), semanticTag });

/** The contract's own default stance, restated: the adapter documents these as its reference capsule. */
const standing: CharacterDesc = { halfHeight: 0.6, radius: 0.35, mass: 1.8, standingUp: true };

/**
 * Ground a running character cannot run off the end of. The 2×2×2 {@link cube} is enough for a resting
 * capsule, but a capsule driven at 6 m/s leaves a two-metre slab inside a second and falls.
 */
const ground = (): RigidBodyDesc => ({
  kind: "fixed",
  transform: pose(0, -1, 0),
  collider: { kind: "cuboid", halfExtents: velocity(60, 1, 60) },
  semanticTag: "ground",
});

/** The same capsule asked for crouched — `CharacterDesc` has no stance, only `standingUp`. */
const crouched: CharacterDesc = { ...standing, standingUp: false };

/** `standing.halfHeight + standing.radius` — where {@link RapierPhysics.createCharacter} spawns it. */
const SPAWN_Y = standing.halfHeight + standing.radius;

const intent = (overrides: Partial<MovementIntent> = {}): MovementIntent => ({
  wishDirection: velocity(0, 0, 0),
  desiredSpeedMps: 0,
  jump: false,
  vault: false,
  airControl: 1,
  ...overrides,
});

/** Rapier reports a pair's two ends in handle order, which is not creation order. */
const pairOf = (ids: string[]): string[] => [...ids].sort();

let physics: RapierPhysics | undefined;

afterEach(() => {
  physics?.dispose();
  physics = undefined;
});

/** A fresh, initialised adapter, tracked so `afterEach` frees its Rapier world. */
async function freshWorld(init: PhysicsOptions = options()): Promise<RapierPhysics> {
  const adapter = new RapierPhysics();
  physics = adapter;
  await adapter.init(init);
  return adapter;
}

/** The adapter's private Rapier world, for reading Rapier's own state back. */
function worldOf(adapter: RapierPhysics): World {
  return (adapter as unknown as { world: World }).world;
}

/** The adapter's private record for `id` — the map events and queries resolve handles through. */
function recordOf(adapter: RapierPhysics, id: string): { body: RigidBody; collider: Collider } {
  const bodies = (adapter as unknown as { bodies: Map<string, { body: RigidBody; collider: Collider }> })
    .bodies;
  const record = bodies.get(id);
  if (record === undefined) {
    throw new Error(`test helper: RapierPhysics keeps no record for ${id}`);
  }
  return record;
}

describe("before init", () => {
  it("refuses every call that would need a world or a loaded module", () => {
    const cold = new RapierPhysics();
    expect(() => cold.step(FIXED_DT)).toThrow(/no world/);
    expect(() => cold.raycast(velocity(0, 0, 0), velocity(0, -1, 0), 10)).toThrow(/no world/);
    expect(() => cold.queryShape(cuboid(1), pose(0, 0, 0))).toThrow(/no world/);
    expect(() => cold.createCharacter("player", standing)).toThrow(/Rapier is not loaded/);
    expect(() => cold.createBody("crate", cube("dynamic", 0, 5, 0))).toThrow(/Rapier is not loaded/);
    // Body lookups are keyed first, so these report the missing body rather than the missing world.
    expect(() => cold.getTransform("crate")).toThrow(/no body for entity crate/);
    expect(() => cold.applyImpulse("crate", velocity(0, 1, 0))).toThrow(/no body for entity crate/);
    expect(() => cold.setKinematicTarget("crate", pose(0, 0, 0))).toThrow(/no body for entity crate/);
    expect(() => cold.applyMovementIntent("crate", intent())).toThrow(/no body for entity crate/);
    expect(cold.characterEntityId).toBeNull();
    expect(cold.status()).toEqual({
      initialised: false,
      wasmLoaded: false,
      bodyCount: 0,
      stepHz: 0,
    });
    expect(() => cold.dispose()).not.toThrow();
    expect(() => cold.dispose()).not.toThrow();
  });
});

describe("lifecycle", () => {
  it("builds the world the contract asked for", async () => {
    const adapter = await freshWorld();
    expect(adapter.status()).toEqual({
      initialised: true,
      wasmLoaded: true,
      bodyCount: 0,
      stepHz: FIXED_STEP_HZ,
    });
    // Rapier's timestep comes from fixedStepHz instead of being left at Rapier's own 1/60 default.
    // Rapier stores it as f32, so the f32 value is what the getter returns — an f64 `toBeCloseTo` at 12
    // decimals would fail on the widening alone.
    expect(worldOf(adapter).timestep).toBe(Math.fround(FIXED_DT));
  });

  it("refuses a second init while a world is live", async () => {
    const adapter = await freshWorld();
    adapter.createBody("crate", cube("dynamic", 0, 5, 0));
    await expect(adapter.init(options(30))).rejects.toThrow(/init\(\) called twice/);
    // The refusal leaves the live world and its timestep alone rather than half-replacing them.
    expect(adapter.status()).toEqual({
      initialised: true,
      wasmLoaded: true,
      bodyCount: 1,
      stepHz: FIXED_STEP_HZ,
    });
    expect(worldOf(adapter).timestep).toBe(Math.fround(FIXED_DT));
    expect(() => adapter.step(FIXED_DT)).not.toThrow();
  });

  it("follows the caller's dt and counts the steps that miss the fixed rate", async () => {
    const adapter = await freshWorld();
    expect(adapter.offCadenceStepCount).toBe(0);
    adapter.step(FIXED_DT);
    expect(adapter.offCadenceStepCount).toBe(0);
    adapter.step(1 / 30);
    expect(adapter.offCadenceStepCount).toBe(1);
    adapter.step(1 / 120);
    expect(adapter.offCadenceStepCount).toBe(2);
    // The dt is still honoured: status reports the configured rate, Rapier integrates the given one.
    expect(adapter.status().stepHz).toBe(FIXED_STEP_HZ);
    expect(worldOf(adapter).timestep).toBe(Math.fround(1 / 120));
  });

  it("rejects a dt that is not a positive number", async () => {
    const adapter = await freshWorld();
    expect(() => adapter.step(0)).toThrow(/positive dt/);
    expect(() => adapter.step(-FIXED_DT)).toThrow(/positive dt/);
    expect(adapter.offCadenceStepCount).toBe(0);
  });

  it("dispose closes the world, keeps the WASM loaded, and is idempotent", async () => {
    const adapter = await freshWorld();
    adapter.createBody("crate", cube("dynamic", 0, 5, 0));
    adapter.dispose();
    physics = undefined; // already disposed; afterEach must not run it a second time
    expect(adapter.status()).toEqual({
      initialised: false,
      wasmLoaded: true,
      bodyCount: 0,
      stepHz: 0,
    });
    expect(() => adapter.step(FIXED_DT)).toThrow(/no world/);
    expect(() => adapter.getTransform("crate")).toThrow(/no body for entity crate/);
    expect(() => adapter.dispose()).not.toThrow();
  });

  it("rebuilds an empty world when init runs again after dispose", async () => {
    const adapter = await freshWorld();
    adapter.createBody("crate", cube("dynamic", 0, 5, 0));
    adapter.dispose();
    await adapter.init(options(30));
    expect(adapter.status()).toEqual({
      initialised: true,
      wasmLoaded: true,
      bodyCount: 0,
      stepHz: 30,
    });
    expect(() => adapter.createBody("crate", cube("dynamic", 0, 5, 0))).not.toThrow();
    expect(worldOf(adapter).bodies.len()).toBe(1);
  });
});

describe("gravity and integration", () => {
  it("steps a dynamic body by one dt of Rapier integration", async () => {
    const adapter = await freshWorld();
    adapter.createBody("crate", cube("dynamic", 0, 20, 0));
    adapter.step(FIXED_DT);
    // Rapier reports velocity as f32, hence 6 decimals rather than exact equality.
    expect(adapter.getVelocity("crate").y).toBeCloseTo(GRAVITY_Y * FIXED_DT, 6);
    // Rapier's pose is absolute, so the fall is read as an offset from where the body was spawned. Its
    // TGS-Soft position update blends the previous and the new velocity, so a single step lands short
    // of the naive g·dt²; the tight bound is the velocity the step actually reached.
    const drop = 20 - adapter.getTransform("crate").position.y;
    expect(drop).toBeGreaterThan(0);
    expect(drop).toBeLessThan(Math.abs(GRAVITY_Y * FIXED_DT) * FIXED_DT);
  });

  it("leaves fixed and kinematic bodies where they were", async () => {
    const adapter = await freshWorld();
    adapter.createBody("wall", cube("fixed", 0, 0, 0));
    adapter.createBody("mover", cube("kinematicPosition", 0, 5, 0, "platform"));
    for (let index = 0; index < 10; index += 1) {
      adapter.step(FIXED_DT);
    }
    expect(adapter.getTransform("wall").position).toEqual(pose(0, 0, 0).position);
    expect(adapter.getTransform("mover").position).toEqual(pose(0, 5, 0).position);
    expect(adapter.getVelocity("mover").y).toBeCloseTo(0, 10);
  });
});

describe("bodies", () => {
  it("maps each contract kind onto the Rapier body type of the same name", async () => {
    const adapter = await freshWorld();
    adapter.createBody("dyn", cube("dynamic", 0, 10, 0));
    adapter.createBody("immovable", cube("fixed", 0, 0, 0));
    adapter.createBody("kp", cube("kinematicPosition", 0, 5, 0, "platform"));
    adapter.createBody("kv", cube("kinematicVelocity", 0, 5, 3, "platform"));
    expect(recordOf(adapter, "dyn").body.isDynamic()).toBe(true);
    expect(recordOf(adapter, "immovable").body.isFixed()).toBe(true);
    // Rapier 0.21 has no predicate for the two kinematic flavours — `isKinematic()` cannot tell them
    // apart — so the body-type enum is the only honest read of which descriptor was used.
    expect(recordOf(adapter, "kp").body.bodyType()).toBe(RigidBodyType.KinematicPositionBased);
    expect(recordOf(adapter, "kv").body.bodyType()).toBe(RigidBodyType.KinematicVelocityBased);
    expect(worldOf(adapter).bodies.len()).toBe(4);
    expect(adapter.status().bodyCount).toBe(4);
  });

  it("treats semanticTag \"trigger\" as a sensor and every other tag as solid", async () => {
    const adapter = await freshWorld();
    adapter.createBody("gate", cube("fixed", 0, 0, 0, "trigger"));
    adapter.createBody("wall", cube("fixed", 8, 0, 0, "wall"));
    expect(recordOf(adapter, "gate").collider.isSensor()).toBe(true);
    expect(recordOf(adapter, "wall").collider.isSensor()).toBe(false);
  });

  it("keeps Rapier's body list and its own count in step, and forgets removed ids", async () => {
    const adapter = await freshWorld();
    adapter.createBody("crate", cube("dynamic", 0, 5, 0));
    adapter.createCharacter("player", standing);
    expect(adapter.status().bodyCount).toBe(2);
    adapter.removeBody("crate");
    expect(worldOf(adapter).bodies.len()).toBe(1);
    expect(adapter.status().bodyCount).toBe(1);
    expect(() => adapter.getTransform("crate")).toThrow(/no body for entity crate/);
    expect(() => adapter.removeBody("crate")).not.toThrow();
    adapter.removeBody("player");
    expect(adapter.characterEntityId).toBeNull();
    expect(worldOf(adapter).bodies.len()).toBe(0);
  });

  it("refuses to overwrite a live id on either factory", async () => {
    const adapter = await freshWorld();
    adapter.createBody("crate", cube("dynamic", 0, 5, 0));
    expect(() => adapter.createBody("crate", cube("fixed", 3, 0, 0))).toThrow(/already has a body/);
    expect(() => adapter.createCharacter("crate", standing)).toThrow(/already has a body/);
    // Deliberate divergence from MockPhysics, which overwrites silently: the first body stays simulated.
    expect(worldOf(adapter).bodies.len()).toBe(1);
    expect(recordOf(adapter, "crate").body.isDynamic()).toBe(true);
    expect(adapter.getTransform("crate").position.y).toBeCloseTo(5, 10);
  });

  it("holds the D-208 body ceiling the mock asserts, and names it", async () => {
    const adapter = await freshWorld();
    expect(RapierPhysics.BODY_LIMIT).toBe(400);
    for (let index = 0; index < RapierPhysics.BODY_LIMIT; index += 1) {
      adapter.createBody(`b${index}`, cube("fixed", index, 0, 0));
    }
    expect(adapter.status().bodyCount).toBe(RapierPhysics.BODY_LIMIT);
    expect(() => adapter.createBody("one too many", cube("fixed", 0, 5, 0))).toThrow(
      /body limit of 400 reached/,
    );
    expect(adapter.status().bodyCount).toBe(400);
  });
});

describe("state accessors", () => {
  it("setTransform teleports and wipes the velocity", async () => {
    const adapter = await freshWorld();
    adapter.createBody("crate", cube("dynamic", 0, 0, 0));
    adapter.setVelocity("crate", velocity(3, 12, -5));
    adapter.setTransform("crate", pose(4, 9, -2));
    expect(adapter.getTransform("crate")).toEqual(pose(4, 9, -2));
    expect(adapter.getVelocity("crate")).toEqual(velocity(0, 0, 0));
    // The teleport survives a step, i.e. it wrote Rapier's position, not just the adapter's record.
    adapter.step(FIXED_DT);
    expect(adapter.getTransform("crate").position.x).toBeCloseTo(4, 10);
  });

  it("setKinematicTarget is the position-level control for kinematicPosition bodies", async () => {
    const adapter = await freshWorld();
    adapter.createBody("shifter", cube("kinematicPosition", 0, 3, 0, "platform"));
    adapter.setKinematicTarget("shifter", pose(2, 3, 0));
    adapter.step(FIXED_DT);
    expect(adapter.getTransform("shifter").position.x).toBeCloseTo(2, 5);
  });

  it("reports Rapier's sleep flag: awake when created, asleep once settled", async () => {
    const adapter = await freshWorld();
    adapter.createBody("floor", cube("fixed", 0, -1, 0, "ground"));
    adapter.createBody("crate", cube("dynamic", 0, 1.4, 0));
    expect(adapter.isSleeping("crate")).toBe(false);
    for (let index = 0; index < 300; index += 1) {
      adapter.step(FIXED_DT);
    }
    expect(adapter.getTransform("crate").position.y).toBeCloseTo(1.4, 0);
    expect(adapter.isSleeping("crate")).toBe(true);
    // Kinematic and fixed bodies are never put to sleep by Rapier's island sleep logic in the same way.
    expect(adapter.isSleeping("floor")).toBe(false);
  });

  it("refuses velocity-level control of a kinematicPosition body", async () => {
    const adapter = await freshWorld();
    adapter.createBody("shifter", cube("kinematicPosition", 0, 3, 0, "platform"));
    expect(() => adapter.setVelocity("shifter", velocity(1, 0, 0))).toThrow(NotImplementedError);
    expect(() => adapter.setVelocity("shifter", velocity(1, 0, 0))).toThrow(/kinematicPosition/);
    expect(() => adapter.applyMovementIntent("shifter", intent({ desiredSpeedMps: 4 }))).toThrow(
      NotImplementedError,
    );
    // A kinematicVelocity body takes velocity, since Rapier derives its motion from it.
    adapter.createBody("pusher", cube("kinematicVelocity", 0, 3, 4, "platform"));
    expect(() => adapter.setVelocity("pusher", velocity(1, 0, 0))).not.toThrow();
    expect(adapter.getVelocity("pusher").x).toBeCloseTo(1, 10);
  });

  it("writes velocity on a fixed body and lets Rapier ignore it, as the mock's integrator does", async () => {
    const adapter = await freshWorld();
    adapter.createBody("wall", cube("fixed", 0, 0, 0));
    adapter.setVelocity("wall", velocity(5, 0, 0));
    adapter.step(FIXED_DT);
    expect(adapter.getTransform("wall").position.x).toBe(0);
  });
});

describe("character controller", () => {
  it("spawns the standing capsule one halfHeight + radius above the origin", async () => {
    const adapter = await freshWorld();
    adapter.createCharacter("player", standing);
    expect(adapter.characterEntityId).toBe("player");
    const transform = adapter.getTransform("player");
    // Rapier stores translation as f32, so the spawn height reads back as the f32 neighbour of 0.95.
    expect(transform.position).toEqual(velocity(0, Math.fround(SPAWN_Y), 0));
    expect(transform.rotation).toEqual(pose(0, 0, 0).rotation);
    // It is a dynamic capsule with locked rotations, so gravity owns it and it cannot tip over.
    const body = recordOf(adapter, "player").body;
    expect(body.isDynamic()).toBe(true);
    expect(body.isKinematic()).toBe(false);
    expect(body.mass()).toBeCloseTo(standing.mass, 6);
    adapter.step(FIXED_DT);
    expect(adapter.getTransform("player").position.y).toBeLessThan(SPAWN_Y);
    expect(adapter.getVelocity("player").y).toBeLessThan(0);
  });

  it("keeps the capsule upright while it slides along the floor", async () => {
    const adapter = await freshWorld();
    adapter.createBody("floor", ground());
    adapter.createCharacter("player", standing);
    adapter.applyMovementIntent("player", intent({ wishDirection: velocity(1, 0, 0), desiredSpeedMps: 6 }));
    for (let index = 0; index < 120; index += 1) {
      adapter.applyMovementIntent(
        "player",
        intent({ wishDirection: velocity(1, 0, 0), desiredSpeedMps: 6 }),
      );
      adapter.step(FIXED_DT);
    }
    const { position, rotation } = adapter.getTransform("player");
    expect(position.x).toBeGreaterThan(3);
    // Locked rotations: the quaternion stays the identity, so pitch/roll never enter the capsule.
    expect(rotation.x).toBeCloseTo(0, 6);
    expect(rotation.y).toBeCloseTo(0, 6);
    expect(rotation.z).toBeCloseTo(0, 6);
    expect(rotation.w).toBeCloseTo(1, 6);
    expect(position.y).toBeGreaterThan(SPAWN_Y - 0.6);
  });

  it("applies movement intent as planar velocity and leaves y alone unless jumping", async () => {
    const adapter = await freshWorld();
    adapter.createCharacter("player", standing);
    adapter.setVelocity("player", velocity(0, -7, 0));
    adapter.applyMovementIntent(
      "player",
      intent({ wishDirection: velocity(0.6, 0, 0.8), desiredSpeedMps: 5 }),
    );
    const after = adapter.getVelocity("player");
    expect(after.x).toBeCloseTo(0.6 * 5, 10);
    expect(after.z).toBeCloseTo(0.8 * 5, 10);
    expect(after.y).toBeCloseTo(-7, 10);
  });

  it("turns jump into the placeholder launch speed the contract has no field for", async () => {
    const adapter = await freshWorld();
    adapter.createCharacter("player", standing);
    adapter.applyMovementIntent("player", intent({ jump: true }));
    expect(adapter.getVelocity("player").y).toBeCloseTo(JUMP_SPEED_MPS, 10);
    expect(adapter.getVelocity("player").x).toBeCloseTo(0, 10);
  });

  it("ignores airControl and vault exactly as the mock does", async () => {
    const adapter = await freshWorld();
    adapter.createCharacter("player", standing);
    adapter.applyMovementIntent(
      "player",
      intent({ wishDirection: velocity(1, 0, 0), desiredSpeedMps: 4, airControl: 0 }),
    );
    const noAir = adapter.getVelocity("player");
    adapter.applyMovementIntent(
      "player",
      intent({ wishDirection: velocity(1, 0, 0), desiredSpeedMps: 4, airControl: 1, vault: true }),
    );
    const withAir = adapter.getVelocity("player");
    // airControl has nothing to scale and vault has no launch height in the contract, so both are no-ops.
    expect(withAir).toEqual(noAir);
    expect(withAir.x).toBeCloseTo(4, 10);
  });

  it("refuses a crouched capsule, which the contract cannot describe", async () => {
    const adapter = await freshWorld();
    let thrown: unknown;
    try {
      adapter.createCharacter("player", crouched);
    } catch (error) {
      thrown = error;
    }
    expect(thrown).toBeInstanceOf(NotImplementedError);
    expect((thrown as NotImplementedError).method).toBe("createCharacter");
    expect((thrown as Error).message).toMatch(/createCharacter/);
    expect(adapter.status().bodyCount).toBe(0);
    expect(worldOf(adapter).bodies.len()).toBe(0);
    expect(adapter.characterEntityId).toBeNull();
  });

  it("refuses a crouch transition for a body it did not create", async () => {
    const adapter = await freshWorld();
    adapter.createBody("crate", cube("dynamic", 0, 5, 0));
    expect(() => adapter.setCharacterStanding("crate", false)).toThrow(/is not a character controller/);
    adapter.createCharacter("player", standing);
    expect(() => adapter.setCharacterStanding("player", false)).toThrow(NotImplementedError);
    expect(adapter.characterEntityId).toBe("player");
  });
});

describe("impulses", () => {
  it("treats an impulse as delta-v, scaled by the mass Rapier derived", async () => {
    const adapter = await freshWorld();
    adapter.createBody("pushed", cube("dynamic", 0, 20, 0));
    // A 2×2×2 cube at Rapier's default collider density of 1.0 → 8 kg, which the adapter must multiply by.
    expect(recordOf(adapter, "pushed").body.mass()).toBeCloseTo(8, 5);
    // A second identical cube, untouched, so gravity and Rapier's default linear damping cancel out.
    adapter.createBody("control", cube("dynamic", 0, 20, 60));
    adapter.applyImpulse("pushed", velocity(0, 3, 0));
    adapter.step(FIXED_DT);
    const delta = adapter.getVelocity("pushed").y - adapter.getVelocity("control").y;
    expect(Math.abs(delta - 3)).toBeLessThan(1e-3);
    expect(adapter.getVelocity("pushed").x).toBeCloseTo(0, 6);
  });

  it("uses the mass CharacterDesc declared for a character, not one Rapier derived", async () => {
    const adapter = await freshWorld();
    adapter.createCharacter("player", standing);
    expect(recordOf(adapter, "player").body.mass()).toBeCloseTo(standing.mass, 6);
    adapter.applyImpulse("player", velocity(0, 4, 0));
    adapter.step(FIXED_DT);
    // Rapier's default 0.01 linear damping accounts for the slack in this bound.
    expect(Math.abs(adapter.getVelocity("player").y - (4 + GRAVITY_Y * FIXED_DT))).toBeLessThan(1e-3);
  });

  it("leaves fixed and kinematic bodies alone rather than swallowing the impulse silently", async () => {
    const adapter = await freshWorld();
    adapter.createBody("wall", cube("fixed", 0, 0, 0));
    adapter.createBody("shifter", cube("kinematicPosition", 0, 4, 0, "platform"));
    expect(() => adapter.applyImpulse("wall", velocity(0, 100, 0))).not.toThrow();
    expect(() => adapter.applyImpulse("shifter", velocity(0, 100, 0))).not.toThrow();
    adapter.step(FIXED_DT);
    expect(adapter.getTransform("wall").position).toEqual(pose(0, 0, 0).position);
    expect(adapter.getTransform("shifter").position).toEqual(pose(0, 4, 0).position);
  });
});

describe("kinematic control", () => {
  it("queues the next pose of a kinematicPosition body instead of teleporting it", async () => {
    const adapter = await freshWorld();
    adapter.createBody("shifter", cube("kinematicPosition", 0, 3, 0, "platform"));
    adapter.setKinematicTarget("shifter", pose(6, 3, 0));
    // getTransform stays on the last simulated pose until a step consumes the target.
    expect(adapter.getTransform("shifter").position.x).toBe(0);
    adapter.step(FIXED_DT);
    expect(adapter.getTransform("shifter").position.x).toBeCloseTo(6, 5);
    expect(adapter.getTransform("shifter").position.y).toBeCloseTo(3, 5);
  });

  it("keeps only the last target queued before a step", async () => {
    const adapter = await freshWorld();
    adapter.createBody("shifter", cube("kinematicPosition", 0, 3, 0, "platform"));
    adapter.setKinematicTarget("shifter", pose(6, 3, 0));
    adapter.setKinematicTarget("shifter", pose(-2, 3, 0));
    adapter.step(FIXED_DT);
    expect(adapter.getTransform("shifter").position.x).toBeCloseTo(-2, 5);
  });

  it("teleports kinematicVelocity and dynamic bodies, as MockPhysics.setKinematicTarget does", async () => {
    const adapter = await freshWorld();
    adapter.createBody("kv", cube("kinematicVelocity", 0, 3, 0, "platform"));
    adapter.createBody("dyn", cube("dynamic", 0, 12, 0));
    adapter.setKinematicTarget("kv", pose(5, 3, 0));
    adapter.setKinematicTarget("dyn", pose(-5, 12, 0));
    expect(adapter.getTransform("kv").position.x).toBeCloseTo(5, 10);
    expect(adapter.getTransform("dyn").position.x).toBeCloseTo(-5, 10);
    // The teleport wipes velocity too, which is what keeps a kinematicVelocity body from drifting on.
    expect(adapter.getVelocity("kv").y).toBeCloseTo(0, 10);
    expect(adapter.getVelocity("dyn")).toEqual(velocity(0, 0, 0));
  });
});

describe("raycast", () => {
  it("reports the nearest solid hit with point, normal and metres", async () => {
    const adapter = await freshWorld();
    adapter.createBody("wall", cube("fixed", 0, 0, 0));
    // Rapier's query pipeline only knows about the wall after a step has rebuilt it.
    adapter.step(FIXED_DT);
    // The direction is deliberately not normalised: Rapier scales timeOfImpact by the ray length, so the
    // adapter normalises it first and reports the distance in metres.
    const hit = adapter.raycast(velocity(-5, 0, 0), velocity(2, 0, 0), 20);
    expect(hit).not.toBeNull();
    expect(hit?.entityId).toBe("wall");
    expect(hit?.distance).toBeCloseTo(4, 6);
    expect(hit?.point.x).toBeCloseTo(-1, 6);
    expect(hit?.point.y).toBeCloseTo(0, 6);
    expect(hit?.point.z).toBeCloseTo(0, 6);
    expect(hit?.normal.x).toBeCloseTo(-1, 6);
    expect(hit?.normal.y).toBeCloseTo(0, 6);
    expect(hit?.normal.z).toBeCloseTo(0, 6);
  });

  it("returns null for a miss, a zero direction, or a range that is not positive", async () => {
    const adapter = await freshWorld();
    adapter.createBody("wall", cube("fixed", 0, 0, 0));
    adapter.step(FIXED_DT);
    expect(adapter.raycast(velocity(-5, 0, 0), velocity(1, 0, 0), 3)).toBeNull();
    expect(adapter.raycast(velocity(-5, 0, 0), velocity(-1, 0, 0), 50)).toBeNull();
    expect(adapter.raycast(velocity(0, 50, 0), velocity(0, 1, 0), 50)).toBeNull();
    expect(adapter.raycast(velocity(-5, 0, 0), velocity(0, 0, 0), 10)).toBeNull();
    expect(adapter.raycast(velocity(-5, 0, 0), velocity(1, 0, 0), 0)).toBeNull();
    expect(adapter.raycast(velocity(-5, 0, 0), velocity(1, 0, 0), -1)).toBeNull();
    // An unbounded range is clamped to the adapter's query ceiling, not swept to Infinity or turned to NaN.
    const unbounded = adapter.raycast(velocity(-5, 0, 0), velocity(1, 0, 0), Number.POSITIVE_INFINITY);
    expect(unbounded?.distance).toBeCloseTo(4, 6);
  });

  it("honours excludeEntityIds and onlySemanticTags", async () => {
    const adapter = await freshWorld();
    adapter.createBody("wall", cube("fixed", 0, 0, 0, "wall"));
    adapter.createBody("slab", cube("fixed", 8, 0, 0, "platform"));
    adapter.step(FIXED_DT);
    const origin = velocity(-5, 0, 0);
    const dir = velocity(1, 0, 0);
    expect(adapter.raycast(origin, dir, 40)?.entityId).toBe("wall");
    expect(adapter.raycast(origin, dir, 40, { excludeEntityIds: ["wall"] })?.entityId).toBe("slab");
    expect(adapter.raycast(origin, dir, 40, { excludeEntityIds: ["wall", "slab"] })).toBeNull();
    expect(adapter.raycast(origin, dir, 40, { onlySemanticTags: ["platform"] })?.entityId).toBe("slab");
    expect(adapter.raycast(origin, dir, 40, { onlySemanticTags: [] })?.entityId).toBe("wall");
    expect(adapter.raycast(origin, dir, 40, { onlySemanticTags: ["decor"] })).toBeNull();
  });
});

describe("queryShape", () => {
  it("lists every overlap nearest-first, centre-to-centre", async () => {
    const adapter = await freshWorld();
    adapter.createBody("near", cube("fixed", 0, 0, 0));
    adapter.createBody("far", cube("fixed", 3, 0, 0));
    adapter.step(FIXED_DT);
    expect(adapter.queryShape(cuboid(0.5), pose(0, 0, 0)).map((hit) => hit.entityId)).toEqual(["near"]);
    const wide = adapter.queryShape(cuboid(2.5), pose(0, 0, 0));
    expect(wide.map((hit) => hit.entityId)).toEqual(["near", "far"]);
    expect(wide[0]?.distance).toBeCloseTo(0, 6);
    expect(wide[1]?.distance).toBeCloseTo(3, 6);
    expect(adapter.queryShape(cuboid(0.5), pose(0, 30, 0))).toEqual([]);
  });

  it("filters by the same QueryFilter fields the raycast respects", async () => {
    const adapter = await freshWorld();
    adapter.createBody("wall", cube("fixed", 0, 0, 0, "wall"));
    adapter.createBody("slab", cube("fixed", 1.5, 0, 0, "platform"));
    adapter.step(FIXED_DT);
    const shape = cuboid(1.2);
    expect(adapter.queryShape(shape, pose(0, 0, 0)).map((hit) => hit.entityId)).toEqual([
      "wall",
      "slab",
    ]);
    expect(
      adapter
        .queryShape(shape, pose(0, 0, 0), { excludeEntityIds: ["wall"] })
        .map((hit) => hit.entityId),
    ).toEqual(["slab"]);
    expect(
      adapter
        .queryShape(shape, pose(0, 0, 0), { onlySemanticTags: ["platform"] })
        .map((hit) => hit.entityId),
    ).toEqual(["slab"]);
  });

  it("counts a trigger volume as an overlap, the way the mock's isTrigger body does", async () => {
    const adapter = await freshWorld();
    adapter.createBody("gate", cube("fixed", 1.5, 0, 0, "trigger"));
    adapter.createBody("wall", cube("fixed", 0, 0, 0));
    adapter.step(FIXED_DT);
    const hits = adapter.queryShape(cuboid(1.2), pose(0, 0, 0));
    expect(hits.map((hit) => hit.entityId)).toEqual(["wall", "gate"]);
    expect(hits[1]?.distance).toBeCloseTo(1.5, 6);
  });

  it("takes the shape from the query, not from the bodies it hits", async () => {
    const adapter = await freshWorld();
    adapter.createBody("pillar", cube("fixed", 0, 0, 0));
    adapter.step(FIXED_DT);
    const ballHits = adapter.queryShape({ kind: "ball", radius: 0.5 }, pose(2.4, 0, 0));
    expect(ballHits).toEqual([]);
    const capsuleHits = adapter.queryShape(
      { kind: "capsule", halfHeight: 0.6, radius: 0.35 },
      pose(1.2, 0, 0),
    );
    expect(capsuleHits.map((hit) => hit.entityId)).toEqual(["pillar"]);
  });
});

describe("contact and trigger events", () => {
  it("has nothing pending before the first step", async () => {
    const adapter = await freshWorld();
    adapter.createBody("wall", cube("fixed", 0, 0, 0));
    adapter.createBody("crate", cube("dynamic", 1.2, 0, 0));
    adapter.createBody("gate", cube("fixed", 0, 0, 8, "trigger"));
    adapter.createBody("zone", cube("kinematicPosition", 1, 0, 8, "trigger"));
    expect(adapter.drainCollisionEvents()).toEqual([]);
    expect(adapter.drainTriggerEvents()).toEqual([]);
  });

  it("reports a contact pair once, and routes it as a collision", async () => {
    const adapter = await freshWorld();
    adapter.createBody("wall", cube("fixed", 0, 0, 0));
    adapter.createBody("crate", cube("dynamic", 1.2, 0, 0));
    adapter.step(FIXED_DT);
    const collisions = adapter.drainCollisionEvents();
    expect(collisions).toHaveLength(1);
    expect(pairOf([collisions[0]?.entityIdA ?? "", collisions[0]?.entityIdB ?? ""])).toEqual([
      "crate",
      "wall",
    ]);
    expect(collisions[0]?.started).toBe(true);
    expect(adapter.drainCollisionEvents()).toEqual([]);
    expect(adapter.drainTriggerEvents()).toEqual([]);
  });

  it("reports the character resting on the floor as a contact pair", async () => {
    const adapter = await freshWorld();
    adapter.createBody("floor", cube("fixed", 0, -1, 0, "ground"));
    adapter.createCharacter("player", standing);
    adapter.step(FIXED_DT);
    const collisions = adapter.drainCollisionEvents();
    const pair = collisions.flatMap((event) => [event.entityIdA, event.entityIdB]).sort();
    expect(pair).toEqual(["floor", "player"]);
    expect(collisions[0]?.started).toBe(true);
  });

  it("pairs a sensor with the solid body it intersects, in the trigger queue", async () => {
    const adapter = await freshWorld();
    adapter.createBody("gate", cube("fixed", 0, 0, 0, "trigger"));
    adapter.createBody("crate", cube("dynamic", 1, 0, 0));
    adapter.step(FIXED_DT);
    const events = adapter.drainTriggerEvents();
    expect(events).toHaveLength(1);
    // Rapier reports a pair in handle order; `step` is what puts the sensor side in `triggerId`.
    expect(events[0]?.triggerId).toBe("gate");
    expect(events[0]?.otherEntityId).toBe("crate");
    expect(events[0]?.entered).toBe(true);
    // A sensor makes no contact, so the pair reaches the collision queue not at all.
    expect(adapter.drainCollisionEvents()).toEqual([]);
  });

  it("reports nothing for two overlapping sensors, which Rapier never pairs", async () => {
    const adapter = await freshWorld();
    adapter.createBody("gate", cube("fixed", 0, 0, 0, "trigger"));
    adapter.createBody("zone", cube("kinematicPosition", 1, 0, 0, "trigger"));
    adapter.step(FIXED_DT);
    // Rapier's narrow phase builds no pair for two sensors, so trigger-volume-inside-trigger-volume is
    // silent here. The mock derives no events at all (`emitTrigger` is a test hook), so it has no rule
    // to disagree with; see the doc comment on drainTriggerEvents.
    expect(adapter.drainTriggerEvents()).toEqual([]);
    expect(adapter.drainCollisionEvents()).toEqual([]);
  });
});
