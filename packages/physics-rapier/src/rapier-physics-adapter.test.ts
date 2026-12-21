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
import { CHARACTER_TUNING, type CharacterMotion } from "./character-controller";
import { RapierPhysics } from "./rapier-physics";

const FIXED_STEP_HZ = 60;
const FIXED_DT = 1 / FIXED_STEP_HZ;
/** `DEFAULT_GRAVITY` in `packages/shared/src/physics.ts`; used to predict integration by hand. */
const GRAVITY_Y = -24;
/** `CHARACTER_TUNING.jumpSpeedMps` — what a grounded jump is worth in m/s of vertical velocity. */
const JUMP_SPEED_MPS = CHARACTER_TUNING.jumpSpeedMps;
/**
 * The rate a free-falling character's `verticalVelocity` gains per second. There is no fall constant in
 * `CharacterTuning`: `stepCharacters` hands the controller the live `world.gravity.y`, so for
 * {@link options}'s world this is exactly {@link GRAVITY_Y} magnitude — which is also why a character and
 * a crate dropped together stay together.
 */
const FALL_ACCEL_MPS2 = -GRAVITY_Y;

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

/**
 * Where the controller actually leaves a capsule standing on a surface, and the only rest height this
 * file may assert. Rapier keeps the collider `CHARACTER_TUNING.offsetM` clear of the surface it stands
 * on, so a resting or sliding capsule reads back two millimetres above `SPAWN_Y`, not on it. Measured on
 * a 60 m slab: 0.9516585 m from spawn in exact contact after four ticks, 0.9519 m at a 6 m/s run — both
 * within half a millimetre of this figure, and 5 mm is well inside the 66 mm the pre-PLY-002 dynamic
 * character sank per second of standing.
 */
const REST_Y = SPAWN_Y + CHARACTER_TUNING.offsetM;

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

/**
 * The adapter-owned {@link CharacterMotion} of a character: grounded state, queued jump, and the
 * velocities Rapier refuses to keep for a kinematic body. Read through the same private map
 * {@link recordOf} uses — see the header for why that trade was accepted.
 */
const motionOf = (adapter: RapierPhysics, id: string): CharacterMotion => {
  const motion = recordOf(adapter, id).character;
  if (motion === null) {
    throw new Error(`test helper: ${id} carries no character motion`);
  }
  return motion;
};

/** Hold the +x key for `ticks` at `speed` m/s — intent re-issued every tick, the way input arrives. */
const runFor = (adapter: RapierPhysics, ticks: number, speed = 6): void => {
  for (let index = 0; index < ticks; index += 1) {
    adapter.applyMovementIntent(
      "player",
      intent({ wishDirection: velocity(1, 0, 0), desiredSpeedMps: speed }),
    );
    adapter.step(FIXED_DT);
  }
};

/**
 * A fixed slab with its **top face** at `topY` and `halfXZ` metres either way along x and z. Written top
 * down because where the surface is, is what decides whether a capsule stands on it.
 */
const slab = (
  x: number,
  topY: number,
  halfXZ: number,
  semanticTag = "ground",
  halfY = 1,
): RigidBodyDesc => ({
  kind: "fixed",
  transform: pose(x, topY - halfY, 0),
  collider: { kind: "cuboid", halfExtents: velocity(halfXZ, halfY, halfXZ) },
  semanticTag,
});

/**
 * A fixed ramp whose **top surface** passes through the world origin and rises toward +x at `angleRad`.
 * `ColliderShape` in `@rbr2/shared` is cuboid/ball/capsule only, so an authored slope is a thick cuboid
 * rotated about z — which is also how a sloped record reaches physics: through the record's own
 * `transform.rotation`. 16 m along the slope, 2 m across in z, 1 m thick.
 */
const ramp = (angleRad: number, semanticTag = "ground"): RigidBodyDesc => {
  const sin = Math.sin(angleRad);
  const cos = Math.cos(angleRad);
  return {
    kind: "fixed",
    transform: {
      // The centre sits `halfY` under the surface, measured along the surface's own normal (-sin, cos).
      position: { x: 0.5 * sin, y: -0.5 * cos, z: 0 },
      rotation: { x: 0, y: 0, z: Math.sin(angleRad / 2), w: Math.cos(angleRad / 2) },
    },
    collider: { kind: "cuboid", halfExtents: velocity(8, 0.5, 1) },
    semanticTag,
  };
};

/**
 * How far back along -x a capsule has to start to be clear of a ramp's toe at the origin. Its own base is
 * 0.002 m over the floor plane, and the ramp surface crosses that plane at x = 0, so anywhere within a
 * radius of the toe the capsule is already inside the slope; 1.5 m is clear of both ramps this packet
 * measures (30° and 60°) and still one second of a 3 m/s run from the toe.
 */
const RAMP_START_X = -1.5;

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

/** What the adapter keeps privately per entity — the fields tests read back off the record. */
interface BodyRecord {
  body: RigidBody;
  collider: Collider;
  /** The controller's per-character motion state; `null` for every other body kind. */
  character: CharacterMotion | null;
  kinematicTarget: Transform | null;
}

/** The adapter's private record for `id` — the map events and queries resolve handles through. */
function recordOf(adapter: RapierPhysics, id: string): BodyRecord {
  const { bodies } = adapter as unknown as { bodies: Map<string, BodyRecord> };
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
    // PLY-002: a kinematicPositionBased capsule the character controller drives, no longer a dynamic body
    // gravity pushes. Rotations stay locked either way, so it cannot tip over.
    const body = recordOf(adapter, "player").body;
    expect(body.isDynamic()).toBe(false);
    expect(body.isKinematic()).toBe(true);
    expect(body.bodyType()).toBe(RigidBodyType.KinematicPositionBased);
    expect(body.mass()).toBeCloseTo(standing.mass, 6);
    // Spawned in mid-air with nothing under it, so it starts airborne and Rapier's gravity pulls it down.
    expect(motionOf(adapter, "player").grounded).toBe(false);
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
    // Grounded the whole way: snap-to-ground keeps the capsule welded to the slab, so two seconds of
    // sprinting leave it at the controller's rest height — `offsetM` clear of the surface, no sinking.
    expect(position.y).toBeCloseTo(REST_Y, 2);
    expect(motionOf(adapter, "player").grounded).toBe(true);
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

  it("queues a jump and spends the tuning's launch speed on the next grounded step", async () => {
    const adapter = await freshWorld();
    adapter.createBody("floor", ground());
    adapter.createCharacter("player", standing);
    // Two idle ticks before the key: spawned in exact contact, the capsule needs the first tick's gravity
    // to bring the ground inside the probe's cast before Rapier reports it grounded — see the rest case in
    // the grounded-controller block below.
    for (let index = 0; index < 2; index += 1) {
      adapter.step(FIXED_DT);
    }
    expect(motionOf(adapter, "player").grounded).toBe(true);
    adapter.applyMovementIntent("player", intent({ jump: true }));
    // applyMovementIntent no longer writes y velocity the way the mock's does: the launch is gated on
    // grounding, so the tick that pressed the key only queues it.
    expect(adapter.getVelocity("player").y).toBeCloseTo(0, 10);
    expect(motionOf(adapter, "player").jumpQueued).toBe(true);
    adapter.step(FIXED_DT);
    // The launch tick spends no fall acceleration against the jump: the controller re-asserts the tuning's
    // speed after gravity, so a grounded launch ends with exactly `jumpSpeedMps`, and Rapier's linvel
    // reports the 8 m/s the capsule actually moved at.
    expect(adapter.getVelocity("player").y).toBeCloseTo(JUMP_SPEED_MPS, 5);
    expect(motionOf(adapter, "player").jumpQueued).toBe(false);
    expect(adapter.getTransform("player").position.y).toBeGreaterThan(REST_Y);
    // And the queue is empty again, so holding the key down does not stack launches: the next tick is
    // ordinary ballistic flight, one tick of the tuning's fall acceleration off the launch speed.
    adapter.applyMovementIntent("player", intent({ jump: false }));
    adapter.step(FIXED_DT);
    expect(adapter.getVelocity("player").y).toBeCloseTo(
      JUMP_SPEED_MPS - FALL_ACCEL_MPS2 * FIXED_DT,
      5,
    );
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

// PLY-002: the character is a `kinematicPositionBased` capsule moved by `character-controller.ts`, so the
// claims below are the ones only the grounded model can satisfy — rest height, jump gating, walking off a
// ledge, and semantic blocking. Velocities are asserted through the public getVelocity plus the adapter's
// own motion record, which is where a kinematic body's velocity actually lives.
describe("grounded character controller", () => {
  it("rests on the floor without being told to, and stays there", async () => {
    const adapter = await freshWorld();
    adapter.createBody("floor", slab(0, 0, 20));
    adapter.createCharacter("player", standing);
    // Spawned in exact contact with the slab. The controller's first downward cast is only
    // `offsetM + |0, -0.0066, 0|` long and Rapier keeps colliders `offsetM` apart, so the ground is
    // exactly at that reach's limit: gravity takes the capsule 6.7 mm down on tick 0 and Rapier's
    // depenetration reports it grounded on tick 1, after which the height never moves again. The loop is
    // long because the claim is "stays there" — the pre-PLY-002 dynamic capsule lost 66 mm a second here.
    for (let index = 0; index < 120; index += 1) {
      adapter.step(FIXED_DT);
    }
    expect(adapter.characterGrounded("player")).toBe(true);
    expect(adapter.getTransform("player").position.y).toBeCloseTo(REST_Y, 2);
    expect(adapter.getVelocity("player").y).toBeCloseTo(0, 10);
  });

  it("surfaces the grounded flag through characterGrounded, and refuses it for other bodies", async () => {
    const adapter = await freshWorld();
    adapter.createBody("floor", slab(0, 0, 20));
    // Nowhere near the capsule: this is here to be a body the controller does not drive.
    adapter.createBody("crate", cube("dynamic", 8, 20, 0));
    adapter.createCharacter("player", standing);
    runFor(adapter, 10);
    expect(adapter.characterGrounded("player")).toBe(true);
    // Lifting the capsule clear of the ground probe's cast eventually un-grounds it: `setTransform` resets
    // the motion state, and the controller drops the flag once its downward cast stops finding the slab.
    // How many ticks that takes after an out-of-band teleport is Rapier's business, so the loop waits for
    // it instead of pinning one — the accessor agreeing with the motion record is what is under test.
    adapter.setTransform("player", pose(0, REST_Y + 0.5, 0));
    let airborne = false;
    for (let index = 0; index < 30 && !airborne; index += 1) {
      adapter.step(FIXED_DT);
      airborne = adapter.characterGrounded("player") === false;
    }
    expect(airborne).toBe(true);
    expect(adapter.characterGrounded("player")).toBe(motionOf(adapter, "player").grounded);
    // A dynamic crate's contact with the floor is Rapier's solver business; the adapter keeps no grounded
    // state for it, so the accessor says so rather than answering "false" and being read as "airborne".
    expect(() => adapter.characterGrounded("crate")).toThrow(NotImplementedError);
    expect(() => adapter.characterGrounded("nobody")).toThrow(/no body for entity nobody/);
  });

  it("accumulates the tuning's fall acceleration tick after tick while airborne", async () => {
    const adapter = await freshWorld();
    adapter.createCharacter("player", standing);
    adapter.step(FIXED_DT);
    expect(motionOf(adapter, "player").grounded).toBe(false);
    const afterOne = adapter.getVelocity("player").y;
    adapter.step(FIXED_DT);
    adapter.step(FIXED_DT);
    const afterThree = adapter.getVelocity("player").y;
    // The old dynamic capsule could not show this in a test: Rapier's solver zeroed its downward velocity
    // the moment the pair registered. Here nothing resets it, so the arithmetic is visible.
    expect(afterOne).toBeCloseTo(-FALL_ACCEL_MPS2 * FIXED_DT, 8);
    expect(afterThree).toBeCloseTo(afterOne - 2 * FALL_ACCEL_MPS2 * FIXED_DT, 8);
    expect(adapter.getTransform("player").position.y).toBeLessThan(SPAWN_Y - 0.03);
  });

  it("runs off the end of a ledge, keeps falling, and lands on the floor below", async () => {
    const adapter = await freshWorld();
    // The packet's acceptance shape: a ledge with its top face a metre above the floor it ends over,
    // spanning x ∈ [0, 3]. At 6 m/s a capsule sprints off it inside a second and has a metre to fall
    // before the next surface stops it (PAL-4 — he stops at a drop-off instead of falling through the
    // school). The floor below matters: with nothing under the ledge the capsule ends up wedged against
    // the ledge's side face, which the ground probe reads as ground.
    adapter.createBody("floor", slab(12, 0, 24));
    adapter.createBody("ledge", slab(1.5, 1, 1.5));
    adapter.createCharacter("player", standing);
    adapter.setTransform("player", pose(0.5, 1 + REST_Y, 0));
    // On the ledge before the run starts, so the flag below is a transition and not the spawn transient.
    runFor(adapter, 4);
    expect(adapter.characterGrounded("player")).toBe(true);

    // `x > 3.5` is what makes this deterministic: while any part of the capsule's base disc is still over
    // the ledge (centre x < 3.35) snap-to-ground re-grabs it and the flag flickers true, so a bare
    // "!grounded" would sample a tick or two too early. Measured exit is x = 3.4, vy = 0.
    let leftTheLedgeAtX = -1;
    for (let index = 0; index < 90 && leftTheLedgeAtX < 0; index += 1) {
      runFor(adapter, 1);
      if (!adapter.characterGrounded("player") && adapter.getTransform("player").position.x > 3.5) {
        leftTheLedgeAtX = adapter.getTransform("player").position.x;
      }
    }
    expect(leftTheLedgeAtX).toBeGreaterThan(3.5);
    const startVel = adapter.getVelocity("player");
    expect(startVel.y).toBeLessThan(0);

    // Three ticks with no intent: a kinematic character keeps coasting on the velocity the adapter stores
    // for it, because there is no Rapier friction to bleed it off — and the fall is pure arithmetic.
    const startX = adapter.getTransform("player").position.x;
    for (let index = 0; index < 3; index += 1) {
      adapter.step(FIXED_DT);
    }
    expect(adapter.getVelocity("player").y).toBeCloseTo(
      startVel.y - 3 * FALL_ACCEL_MPS2 * FIXED_DT,
      6,
    );
    expect(adapter.getVelocity("player").x).toBeCloseTo(6, 6);
    expect(adapter.getTransform("player").position.x).toBeGreaterThan(startX + 0.25);

    // And the fall ends where it should: the lower slab's top face, at the same rest height as anywhere
    // else, with the run's horizontal speed carried the whole way (measured touch-down at x = 4.9).
    let landed = false;
    for (let index = 0; index < 60 && !landed; index += 1) {
      runFor(adapter, 1);
      landed = adapter.characterGrounded("player");
    }
    expect(landed).toBe(true);
    runFor(adapter, 8);
    const rest = adapter.getTransform("player").position;
    expect(rest.x).toBeGreaterThan(4.5);
    expect(rest.y).toBeCloseTo(REST_Y, 2);
    expect(adapter.getVelocity("player").y).toBeCloseTo(0, 10);
  });

  it("stops a running capsule at a wall instead of walking through it", async () => {
    const adapter = await freshWorld();
    adapter.createBody("floor", slab(0, 0, 60));
    // 2×2×2 centred at (4, 1): its face is at x = 3 and it is 2 m tall, well over the step height.
    adapter.createBody("wall", cube("fixed", 4, 1, 0, "wall"));
    adapter.createCharacter("player", standing);
    runFor(adapter, 120);
    const { position } = adapter.getTransform("player");
    expect(position.x).toBeGreaterThan(2);
    // Stopped by the capsule's own radius short of the face, plus Rapier's contact slop.
    expect(position.x).toBeLessThan(3 - standing.radius + 0.05);
    expect(motionOf(adapter, "player").grounded).toBe(true);
  });

  it("walks through a trigger volume rather than stopping at it", async () => {
    const adapter = await freshWorld();
    adapter.createBody("floor", slab(0, 0, 60));
    adapter.createBody("gate", cube("fixed", 3, 1, 0, "trigger"));
    adapter.createCharacter("player", standing);
    runFor(adapter, 60);
    // A second of sprinting from x = 0 crosses the gate's x ∈ [2, 4] with nothing to stop for.
    expect(adapter.getTransform("player").position.x).toBeGreaterThan(5);
    expect(motionOf(adapter, "player").grounded).toBe(true);
  });

  it("refuses to let a trigger volume count as ground", async () => {
    const adapter = await freshWorld();
    // The only thing beneath the capsule is a sensor at floor height — Rapier's `EXCLUDE_SENSORS` flag is
    // what keeps the ground probe from standing the character on it.
    adapter.createBody("gate", slab(0, 0, 20, "trigger"));
    adapter.createCharacter("player", standing);
    for (let index = 0; index < 30; index += 1) {
      adapter.step(FIXED_DT);
    }
    expect(motionOf(adapter, "player").grounded).toBe(false);
    expect(adapter.getTransform("player").position.y).toBeLessThan(SPAWN_Y - 1);
    adapter.applyMovementIntent("player", intent({ jump: true }));
    adapter.step(FIXED_DT);
    expect(adapter.getVelocity("player").y).toBeLessThan(0);
  });

  it("walks through scenery, which is solid for everything else in the world", async () => {
    const adapter = await freshWorld();
    adapter.createBody("floor", slab(0, 0, 60));
    // The same cube, in the same place, that stops the capsule when it is tagged "wall".
    adapter.createBody("deco", cube("fixed", 3, 1, 0, "decoration"));
    adapter.createCharacter("player", standing);
    runFor(adapter, 60);
    expect(adapter.getTransform("player").position.x).toBeGreaterThan(5);
    // And it is not ground either: the capsule rests on the floor, not on top of the decoration.
    expect(adapter.getTransform("player").position.y).toBeCloseTo(REST_Y, 2);
  });

  it("lifts onto a kerb within the tuning's step height", async () => {
    const adapter = await freshWorld();
    adapter.createBody("floor", slab(0, 0, 60));
    // Top face at y = 0.3 — inside CHARACTER_TUNING.maxStepHeight — rising at x = 3.
    adapter.createBody("kerb", {
      kind: "fixed",
      transform: pose(6, -0.7, 0),
      collider: { kind: "cuboid", halfExtents: velocity(3, 1, 20) },
      semanticTag: "ground",
    });
    adapter.createCharacter("player", standing);
    runFor(adapter, 60);
    const { position } = adapter.getTransform("player");
    expect(position.x).toBeGreaterThan(4.5);
    expect(position.y).toBeCloseTo(REST_Y + 0.3, 2);
    expect(motionOf(adapter, "player").grounded).toBe(true);
  });

  it("will not step onto an obstacle above the tuning's step height", async () => {
    const adapter = await freshWorld();
    adapter.createBody("floor", slab(0, 0, 60));
    // 2×2×2 centred at (4, 0): its 1 m face is more than the 0.4 m step height, so it blocks.
    adapter.createBody("wall", cube("fixed", 4, 0, 0, "wall"));
    adapter.createCharacter("player", standing);
    runFor(adapter, 90);
    const { position } = adapter.getTransform("player");
    expect(position.x).toBeLessThan(3 - standing.radius + 0.05);
    expect(position.y).toBeCloseTo(REST_Y, 2);
  });

  it("drops a jump queued while airborne: no launch, and no buffered jump either", async () => {
    const adapter = await freshWorld();
    adapter.createCharacter("player", standing);
    // Twenty free-fall ticks, so the capsule is nowhere near a surface when the key is pressed.
    for (let index = 0; index < 20; index += 1) {
      adapter.step(FIXED_DT);
    }
    expect(adapter.characterGrounded("player")).toBe(false);
    const before = adapter.getVelocity("player").y;
    adapter.applyMovementIntent("player", intent({ jump: true }));
    adapter.step(FIXED_DT);
    // No launch: the tick spent only the fall acceleration it would have spent anyway, and `jumpQueued`
    // is consumed by the step that received it whether or not the launch happened, so there is no jump
    // buffer either. PLY-002 asks for neither a buffer nor coyote time; this is the shape `PLY-003`'s
    // contract test has to pin against the mock. The free mid-air jump the dynamic capsule used to hand
    // to anyone holding the key across a gap is gone.
    expect(motionOf(adapter, "player").jumpQueued).toBe(false);
    expect(adapter.getVelocity("player").y).toBeCloseTo(before - FALL_ACCEL_MPS2 * FIXED_DT, 6);
  });

  it("honours a jump again on the first grounded tick after the capsule lands", async () => {
    const adapter = await freshWorld();
    adapter.createBody("floor", slab(0, 0, 20));
    adapter.createCharacter("player", standing);
    runFor(adapter, 6);
    expect(adapter.characterGrounded("player")).toBe(true);
    // Lift it clear of the ground probe's cast without touching anything else — the stand-in for a ledge
    // ending under a sprinting capsule, but with the moment of leaving fixed exactly.
    adapter.setTransform("player", pose(0, REST_Y + 0.5, 0));
    let airborne = false;
    for (let index = 0; index < 60 && !airborne; index += 1) {
      adapter.step(FIXED_DT);
      airborne = !adapter.characterGrounded("player");
    }
    expect(airborne).toBe(true);
    // Out of contact, the keypress is the dead press the case above describes.
    adapter.applyMovementIntent("player", intent({ jump: true }));
    adapter.step(FIXED_DT);
    expect(motionOf(adapter, "player").jumpQueued).toBe(false);
    expect(adapter.getVelocity("player").y).toBeLessThan(0);
    // Held down through the rest of the fall, the press is spent on the first tick whose last move
    // reported grounded — acceptance #3 of the packet, "lands and can jump again on the next tick".
    let jumped = false;
    for (let index = 0; index < 60 && !jumped; index += 1) {
      adapter.applyMovementIntent("player", intent({ jump: true }));
      adapter.step(FIXED_DT);
      jumped = adapter.getVelocity("player").y > 0;
    }
    expect(jumped).toBe(true);
    // Measured, not asserted to a height: the tuning has no jump height, only launch speed, and the tick
    // that launches has one tick of fall acceleration already paid against it.
    expect(adapter.getVelocity("player").y).toBeGreaterThan(
      JUMP_SPEED_MPS - 2 * FALL_ACCEL_MPS2 * FIXED_DT,
    );
  });

  it("clears velocity and grounding when a character is teleported", async () => {
    const adapter = await freshWorld();
    adapter.createBody("floor", slab(0, 0, 20));
    adapter.createCharacter("player", standing);
    runFor(adapter, 30);
    expect(motionOf(adapter, "player").grounded).toBe(true);
    adapter.setTransform("player", pose(10, SPAWN_Y + 3, 0));
    expect(motionOf(adapter, "player").grounded).toBe(false);
    expect(motionOf(adapter, "player").jumpQueued).toBe(false);
    expect(adapter.getVelocity("player")).toEqual(velocity(0, 0, 0));
  });

  it("treats setKinematicTarget as an immediate teleport for a character", async () => {
    const adapter = await freshWorld();
    adapter.createBody("floor", slab(0, 0, 20));
    adapter.createCharacter("player", standing);
    runFor(adapter, 10);
    adapter.setKinematicTarget("player", pose(-4, SPAWN_Y + 2, 1));
    const moved = adapter.getTransform("player").position;
    // It moves now rather than next tick: the controller writes the character's next-pose every step, so a
    // queued target would be overwritten before Rapier ever read it.
    // getTransform reads Rapier's f32 translation, so the teleport lands on the f32 neighbour of 2.95...
    expect(moved).toEqual(velocity(-4, Math.fround(SPAWN_Y + 2), 1));
    // ...while the record keeps the pose the caller asked for, at full f64 — the two agree to f32 and no
    // further, because `cloneTransform` never round-trips through Rapier.
    expect(recordOf(adapter, "player").kinematicTarget?.position).toEqual(velocity(-4, SPAWN_Y + 2, 1));
    expect(motionOf(adapter, "player").grounded).toBe(false);
    // From x = -4 the slab's top face is two metres under the capsule's base, well out of the ground
    // probe's reach, so the controller has nothing to stand on. Measured: the height holds at the teleport
    // pose (2.95010) for the two ticks straight after the teleport, and the fall proper starts on the
    // third at the tuning's fall acceleration. Why a kinematic teleport costs the controller two ticks is
    // the one Rapier detail here this packet cannot explain; it is flagged in the PR notes, not smoothed over.
    adapter.step(FIXED_DT);
    expect(motionOf(adapter, "player").verticalVelocity).toBe(0);
    adapter.step(FIXED_DT);
    expect(motionOf(adapter, "player").verticalVelocity).toBe(0);
    adapter.step(FIXED_DT);
    expect(motionOf(adapter, "player").verticalVelocity).toBeCloseTo(-FALL_ACCEL_MPS2 * FIXED_DT, 10);
    const after = adapter.getTransform("player").position;
    expect(after.x).toBeCloseTo(-4, 6);
    expect(after.z).toBeCloseTo(1, 6);
    // One tick of travel at -0.4 m/s is 6.7 mm down — enough to show the controller, not the old rest
    // height, owns the capsule again.
    expect(after.y).toBeLessThan(moved.y - 0.005);
    expect(motionOf(adapter, "player").grounded).toBe(false);
  });

  it("treats an impulse as delta-v on the adapter's velocity, with no mass to scale", async () => {
    const adapter = await freshWorld();
    adapter.createCharacter("player", standing);
    adapter.applyImpulse("player", velocity(2, 1, 0));
    expect(adapter.getVelocity("player")).toEqual(velocity(2, 1, 0));
    adapter.applyImpulse("player", velocity(0, -0.5, 3));
    expect(adapter.getVelocity("player")).toEqual(velocity(2, 0.5, 3));
    // Rapier was never handed an impulse — a kinematic body would ignore it — so its own velocity stays
    // zero while the contract's reads back what was pushed in.
    expect(recordOf(adapter, "player").body.linvel()).toEqual({ x: 0, y: 0, z: 0 });
  });

  it("walks up the authored 30° ramp, which is inside the tuning's slope limit", async () => {
    const adapter = await freshWorld();
    adapter.createBody("floor", ground());
    adapter.createBody("ramp", ramp(Math.PI / 6));
    adapter.createCharacter("player", standing);
    adapter.setTransform("player", pose(RAMP_START_X, SPAWN_Y, 0));
    runFor(adapter, 60, 3);
    const climbed = adapter.getTransform("player").position;
    // 30° is under `maxSlopeClimbRad` (45°), so the slope is floor, not wall: a second of a 3 m/s run from
    // 1.5 m short of the toe puts the capsule well up the ramp. The bound is the rise it must have made by
    // now (x·tan30 at the x Rapier's slide projection actually delivers), not the exact arc.
    expect(climbed.x).toBeGreaterThan(0.5);
    expect(climbed.y).toBeGreaterThan(REST_Y + 0.4);
    // No lateral wander worth asserting on, but not bit-exact either: Rapier solves the capsule against the
    // slope in f32, and depenetration off a 30° face nudges z by ~5e-4 m over a second of walking.
    expect(Math.abs(climbed.z)).toBeLessThan(0.01);
    expect(motionOf(adapter, "player").grounded).toBe(true);
  });

  it("refuses a 60° ramp, which is above the tuning's slope limit", async () => {
    const adapter = await freshWorld();
    adapter.createBody("floor", ground());
    adapter.createBody("ramp", ramp((60 * Math.PI) / 180));
    adapter.createCharacter("player", standing);
    adapter.setTransform("player", pose(RAMP_START_X, SPAWN_Y, 0));
    runFor(adapter, 60, 3);
    const stopped = adapter.getTransform("player").position;
    // Same run, same capsule, steeper face: `maxSlopeClimbRad` is 45°, so the controller never converts the
    // wish into height. It stops at the toe instead — no climb, and still standing on something.
    expect(stopped.x).toBeLessThan(0.4);
    expect(stopped.y).toBeLessThan(REST_Y + 0.05);
    expect(motionOf(adapter, "player").grounded).toBe(true);
  });

  it("gives the character motion back on every despawn across 400 create/remove cycles", async () => {
    const adapter = await freshWorld();
    adapter.createBody("floor", slab(0, 0, 20));
    // D-208's ceiling as a leak test: the adapter hands out a Rapier character controller for the world, but
    // one `CharacterMotion` per character, and a despawn that left one behind would grow without bound.
    for (let index = 0; index < RapierPhysics.BODY_LIMIT; index += 1) {
      adapter.createCharacter(`runner-${index}`, standing);
      adapter.step(FIXED_DT);
      adapter.removeBody(`runner-${index}`);
      expect(adapter.characterEntityId).toBeNull();
      expect(adapter.characterMotionCount).toBe(0);
    }
    expect(adapter.status().bodyCount).toBe(1);
    expect(worldOf(adapter).bodies.len()).toBe(1);
    // The world's one controller survived 400 cycles: a fresh character still walks onto the floor at capsule
    // height. Not the six-decimal settled figure the resting case pins — after 400 prior step cycles the
    // capsule settles 0.45 mm off it, still creeping down — so the bound here is the claim the leak test is
    // actually making: the controller lives, and a new character stands on something at the right height.
    adapter.createCharacter("player", standing);
    runFor(adapter, 40);
    expect(motionOf(adapter, "player").grounded).toBe(true);
    expect(Math.abs(adapter.getTransform("player").position.y - REST_Y)).toBeLessThan(0.002);
    expect(adapter.characterMotionCount).toBe(1);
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

  it("reports no contact pair for the capsule resting on the floor, which is Rapier's rule", async () => {
    const adapter = await freshWorld();
    adapter.createBody("floor", slab(0, 0, 20));
    adapter.createCharacter("player", standing);
    runFor(adapter, 10);
    // Standing on it, for sure...
    expect(adapter.characterGrounded("player")).toBe(true);
    // ...and Rapier raises nothing. A `kinematicPositionBased` body against a fixed one is not a pair the
    // narrow phase simulates: there is no solver contact to maintain, so there is no contact event, even
    // though both colliders set `ActiveEvents.COLLISION_EVENTS` (rapier-physics.ts:286 and :309). The
    // dynamic crate against the same slab does report a pair — the case above pins the cause to the body
    // kinds rather than to the flags.
    //
    // What this costs the game: nothing draining `drainCollisionEvents` can tell whether the player is on
    // the floor. The grounded answer comes from the controller, through `RapierPhysics.characterGrounded`.
    // The pre-PLY-002 dynamic capsule did emit this pair, by sinking into the slab and being pushed back
    // out — the very bug this packet exists to fix. `MockPhysics` emits nothing unless a test calls
    // `emitCollision` (packages/testing/src/mock-physics.ts:190), so no mock parity is lost here.
    expect(adapter.drainCollisionEvents()).toEqual([]);
    expect(adapter.drainTriggerEvents()).toEqual([]);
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
