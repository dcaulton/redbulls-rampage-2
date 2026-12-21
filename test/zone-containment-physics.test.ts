/**
 * WRLD-003: contained traversal in the real Rapier world.
 *
 * The packet's acceptance line is that `zone.north_entrance` and `zone.hallway_north_1` are physically
 * contained: a capsule walking their authored footprints is supported everywhere, is stopped by the
 * walls the pack authors at the zone edges, and cannot leave through a seam, the ceiling, or the floor.
 * Three claims, three kinds of evidence:
 *  - a `0.25 m` lattice over both footprints asks, with capsule-shaped casts, whether the player has
 *    anything under it. This is the question the validator's `1 m` floor probe cannot answer: the
 *    capsule is `0.7 m` across, so a `0.5 m` seam in a slab is invisible at that resolution and fatal
 *    at this one. Both zones must answer with zero unsupported samples — no exception list, which is
 *    the point of running it here rather than eyeballing a plan view.
 *  - boundary probes drive the character the shipped game drives — WASD through `KeyboardMouseInput`,
 *    one camera-relative movement intent per fixed step, one Rapier step per tick — at every wall, door
 *    and the mouth between the two zones, and assert two things per probe: the capsule never leaves the
 *    union of the two zone rects, never drops below its standing height, and finishes against the face
 *    the record declares. Only checking "did not escape" would pass on a capsule that never moved; the
 *    stop coordinate is what proves the wall is where its record says it is, and the body-shaped cast at
 *    that face proves the record that stopped it is the one named.
 *  - the shipped spawn points: containment is decorative if the player falls through their own spawn.
 *
 * Everything is read through the `IPhysics` contract — `getTransform`, `setKinematicTarget`,
 * `queryShape` — rather than Rapier's raw handles, the way `test/prop-collider-physics.test.ts` does:
 * `@rbr2/physics-rapier` is no-touch here, and a test that reached past the interface would be asserting
 * an API the game code is not allowed to use. `applyMovementIntent` left this file with `PLY-004`: boot
 * registers `createPlayerMovementSystem()` ahead of the physics step, and that system writes the player's
 * intent every tick — zero-wish included, because the Rapier adapter overwrites horizontal velocity
 * rather than accumulating — so a probe that wrote the port from outside the loop had its intent erased
 * before the step. The probes press keys on the `EventTarget` boot's input adapter listens to instead,
 * which makes "the intent these probes apply is the same one the input system drives" literal. The
 * capsule is the dynamic body `createCharacter` builds, and the geometry is the `fixed` bodies
 * `installPropColliders` built from the shipped records — nothing is added, dropped, or replaced with a
 * test fixture.
 *
 * One Rapier world per test; `afterEach` frees it. The lattice case is the slow one: roughly nineteen
 * thousand capsule casts against a world of fifty-three bodies, all after a single boot.
 */
import { afterEach, describe, expect, it } from "vitest";
import { SHIPPED_CHARACTERS, SHIPPED_PROPS, SHIPPED_ZONES } from "@rbr2/content";
import { identityQuaternion, type ColliderShape, type IPhysics } from "@rbr2/shared";
import { MockRenderer } from "@rbr2/testing";
import {
  boot,
  PLAYER_ENTITY_ID,
  type GameHandle,
} from "../apps/web/src/boot";
import type { CapabilityProbe } from "../apps/web/src/capability";
import { BLOCKABLE_SEMANTIC_TAGS } from "../apps/web/src/world-colliders";

/** The default fixed step (DEFAULT_FIXED_STEP_HZ = 60) in milliseconds. */
const STEP_MS = 1000 / 60;

/**
 * The character body `createCharacter` builds: a `0.35 m` radius and a `1.2 m` cylindrical midsection.
 *
 * These are `PLAYER_CAPSULE`'s values spelled out, because the capsule is `@rbr2/physics-rapier`'s and
 * that package is no-touch at this level of the tree. Nothing here trusts them: the settle assertions
 * compare a real rest height against `FLOOR_TOP_Y + halfHeight + radius`, so if the shipped capsule
 * changes size the numbers stop matching and this file is retargeted.
 */
const CAPSULE_RADIUS = 0.35;
const CAPSULE_HALF_HEIGHT = 0.6;

/** No WebGPU, a WebGL2 context that always exists, 8 cores → tier "medium". */
const WEBGL2_PROBE: CapabilityProbe = {
  gpu: undefined,
  createWebGL2Context: () => ({}),
  devicePixelRatio: 1,
  hardwareConcurrency: 8,
};

/** The two zones WRLD-003 brought into containment — and only these two. */
const CONTAINED_ZONE_IDS: readonly string[] = ["zone.north_entrance", "zone.hallway_north_1"];

/**
 * Every containment prop WRLD-003 authored, tagged `containment` in its own record so this stays the
 * only list. They are derived, not typed in: a future packet that retires the `containment` tag
 * retargets this test, and a future packet that thins a slab takes the first case down rather than
 * editing it.
 */
const CONTAINMENT_PROPS = SHIPPED_PROPS.filter((record) =>
  (record.tags as readonly string[] | undefined)?.includes("containment"),
);

/** The floor slabs out of those — the records the lattice case is really about. */
const CONTAINMENT_FLOORS = CONTAINMENT_PROPS.filter((record) => record.semanticTag === "floor");

/**
 * The zone record by id. `SHIPPED_ZONES` is the same array `boot()` hands the runtime, so a rect read
 * here is the rect the active-zone system tests against.
 */
function zoneRecord(id: string): Record<string, unknown> {
  const record = SHIPPED_ZONES.find((zone) => zone.id === id);
  if (record === undefined) throw new Error(`${id} is no longer in the shipped pack`);
  return record;
}

interface ZoneLike {
  readonly id: string;
  readonly bounds: {
    min: { x: number; y: number; z: number };
    max: { x: number; y: number; z: number };
  };
  readonly anchor: { x: number; y: number; z: number };
  readonly connections: readonly {
    toZoneId: string;
    position: { x: number; y: number; z: number };
  }[];
  readonly spawnPoints: readonly { name: string; position: { x: number; y: number; z: number } }[];
}

function readZone(record: Record<string, unknown>): ZoneLike {
  return {
    id: String(record.id),
    bounds: record.bounds as ZoneLike["bounds"],
    anchor: record.anchor as ZoneLike["anchor"],
    connections: (record.connections ?? []) as ZoneLike["connections"],
    spawnPoints: (record.spawnPoints ?? []) as ZoneLike["spawnPoints"],
  };
}

/** The zone records of the contained zones, read the way the runtime reads them. */
const CONTAINED_ZONES: readonly ZoneLike[] = CONTAINED_ZONE_IDS.map((id) => readZone(zoneRecord(id)));

function zoneById(id: string): ZoneLike {
  const zone = CONTAINED_ZONES.find((candidate) => candidate.id === id);
  if (zone === undefined) throw new Error(`${id} is not one of the contained zones`);
  return zone;
}

/**
 * The mouths between the contained zones, straight off the `connections` the pack declares.
 *
 * A connection position sits on the shared boundary and is deliberately wall-less — that is what makes
 * it a mouth — so these points are the one place the union of the two rects is not a closed region, and
 * the reason the walk cases aim past them rather than at them.
 */
const CONNECTIONS: readonly {
  readonly fromZone: string;
  readonly toZone: string;
  readonly x: number;
  readonly z: number;
}[] = CONTAINED_ZONES.flatMap((zone) =>
  zone.connections
    .filter((connection) => CONTAINED_ZONE_IDS.includes(connection.toZoneId))
    .map((connection) => ({
      fromZone: zone.id,
      toZone: connection.toZoneId,
      x: connection.position.x,
      z: connection.position.z,
    })),
);

/** The contained zones' own spawn points — the player's front door into the containment. */
const SPAWN_POINTS: readonly {
  readonly zone: string;
  readonly name: string;
  readonly x: number;
  readonly z: number;
}[] = CONTAINED_ZONES.flatMap((zone) =>
  zone.spawnPoints.map((spawn) => ({
    zone: zone.id,
    name: spawn.name,
    x: spawn.position.x,
    z: spawn.position.z,
  })),
);

/**
 * Footprint samples on a `0.25 m` grid, offset half a step from the zone minimum.
 *
 * Two things the grid has to get right. It has to be dense enough that a capsule cannot hide between
 * samples: with samples `0.25 m` apart, any region at least that wide in both axes contains at least
 * one, and the capsule is `0.7 m` across, so anything it could fall through is far wider than the grid.
 * And it must never straddle a face: every slab and wall seam in this pack sits on a multiple of
 * `0.05 m`, and a shape cast landing exactly on a shared face is a coin flip for the broad phase, which
 * would make this case flaky rather than wrong. Starting half a step inside and stepping by `0.25`
 * leaves every sample `0.025 m` clear of every plane in the pack.
 */
const LATTICE_STEP_M = 0.25;

function lattice(zone: ZoneLike): readonly { x: number; z: number }[] {
  const points: { x: number; z: number }[] = [];
  const offset = LATTICE_STEP_M / 2;
  for (let x = zone.bounds.min.x + offset; x < zone.bounds.max.x; x += LATTICE_STEP_M) {
    for (let z = zone.bounds.min.z + offset; z < zone.bounds.max.z; z += LATTICE_STEP_M) {
      points.push({ x, z });
    }
  }
  return points;
}

/** The containment floor is `0.2 m` thick with its soffit at y=0 in both zones. */
const FLOOR_TOP_Y = 0.2;

/** Centre height of the shipped capsule standing on that floor. */
const REST_CENTER_Y = FLOOR_TOP_Y + CAPSULE_HALF_HEIGHT + CAPSULE_RADIUS;

/** How far below {@link REST_CENTER_Y} a capsule may sit before it counts as having fallen. */
const SINK_TOLERANCE_M = 0.3;

/** A capsule stopped by a wall finishes within this of the face it walked into. */
const STOP_TOLERANCE_M = 0.15;

/**
 * How much fatter than the capsule the "what stopped me" query is.
 *
 * Rapier lets a moving body press into, or sit a hair clear of, the face it is stopped by. The stop
 * coordinate is checked against the declared face at {@link STOP_TOLERANCE_M}; this is the same slop
 * spent on the shape query that asks which record occupies the space.
 */
const STOP_QUERY_INFLATE_M = 0.08;

/**
 * Fixed ticks per boundary probe — enough to cross either zone at the shipped walk speed twice over.
 *
 * These are the same distances `WRLD-003` measured, not new ones. While the probes wrote the intent port
 * they named their own `desiredSpeedMps` (4.8 m/s); pressing keys hands the speed to `PLY-004`'s tuning
 * (`PLAYER_MOVE_TUNING.walkSpeedMps`, 3.2 m/s), so every budget grew by the 1.5× the speed fell.
 */
const PROBE_TICKS = 600;

/** Fixed ticks to let a dropped capsule come to rest. */
const SETTLE_TICKS = 120;

/**
 * How far past a mouth a walk aims, in metres. Deep enough that a capsule that only leans into the
 * doorway has still committed to the other zone before the probe ends.
 */
const CONNECTION_PROBE_DEPTH_M = 4;

const fmt = (value: number): string => value.toFixed(2);

interface SceneProp {
  readonly zoneId: string;
  readonly semanticTag: string;
  readonly bounds: {
    min: { x: number; y: number; z: number };
    max: { x: number; y: number; z: number };
  };
}

interface Scene {
  readonly handle: GameHandle;
  /** The real Rapier world `boot()` built, read through the `IPhysics` contract. */
  readonly world: IPhysics;
  /** Prop records by content id — the authored truth each assertion is checked against. */
  readonly props: ReadonlyMap<string, SceneProp>;
  readonly overlay: { textContent: string };
  /** The `EventTarget` `boot()`'s input adapter listens on — where {@link walkTowards} presses. */
  readonly keys: EventTarget;
  /** The key codes currently down, kept in step by {@link walkTowards} and {@link standStill}. */
  readonly held: Set<string>;
  /** Drive `frames` ticks of the fixed loop, running `beforeTick` immediately ahead of each. */
  run(frames: number, beforeTick?: () => void): void;
}

/** One live WASM world at a time. */
const booted: GameHandle[] = [];

afterEach(() => {
  for (const handle of booted.splice(0)) handle.dispose();
});

/**
 * Boot the real Rapier world over the shipped pack, with the fixed loop started and nothing advanced
 * until a case asks. Three ticks run before the scene comes back: Rapier's scene queries see the world
 * as of the last step, so a cast issued before the loop had met these colliders would be asking a broad
 * phase that has never heard of them.
 */
async function bootWorld(): Promise<Scene> {
  const overlay = { textContent: "" };
  const renderer = new MockRenderer("webgl2", "medium");
  const keys = new EventTarget();

  const handle = await boot({
    canvas: {} as unknown as HTMLCanvasElement,
    overlayRoot: {} as unknown as HTMLElement,
    debugRoot: overlay as unknown as HTMLElement,
    capabilityProbe: WEBGL2_PROBE,
    createRenderer: () => renderer,
    inputTarget: keys,
    contentZones: SHIPPED_ZONES,
    contentProps: [...SHIPPED_PROPS],
    contentCharacters: SHIPPED_CHARACTERS,
  });
  booted.push(handle);

  let clockMs = 0;
  let pending: ((timeMs: number) => void) | null = null;
  handle.start({
    fixedStepMs: STEP_MS,
    now: () => clockMs,
    requestFrame: (callback) => {
      pending = callback;
      return 1;
    },
    cancelFrame: () => {
      pending = null;
    },
  });

  const run = (frames: number, beforeTick?: () => void): void => {
    for (let index = 0; index < frames; index += 1) {
      beforeTick?.();
      const frame = pending;
      if (frame === null) throw new Error("the driver loop stopped requesting frames");
      clockMs += STEP_MS;
      frame(clockMs);
    }
  };
  run(3);

  // The mapping in `walkTowards` is world-relative — `KeyW` walking `-Z` — which is true only while the
  // camera sits at yaw 0. `MockRenderer` stages no camera, so `boot`'s movement system takes its yaw
  // fallback and the two coincide. A mock that grew a real camera would turn every probe into a strafe
  // into the wrong wall, so this asks the renderer rather than assuming it.
  expect(renderer.getCameraState?.()?.yaw ?? 0, "these probes press WASD in the world basis").toBeCloseTo(
    0,
    6,
  );

  const props = new Map<string, SceneProp>();
  for (const record of SHIPPED_PROPS) {
    props.set(String(record.id), {
      zoneId: String(record.zoneId),
      semanticTag: String(record.semanticTag),
      bounds: record.bounds as SceneProp["bounds"],
    });
  }

  return { handle, world: handle.physics.world, props, overlay, run, keys, held: new Set<string>() };
}

/** The player's footprint as a shape cast — `0.7 m` across, `0.02 m` tall. */
const FOOTPRINT = {
  kind: "cuboid" as const,
  halfExtents: { x: CAPSULE_RADIUS, y: 0.01, z: CAPSULE_RADIUS },
};

/** The shipped capsule, as the contract's own shape descriptor. */
const CAPSULE = {
  kind: "capsule" as const,
  halfHeight: CAPSULE_HALF_HEIGHT,
  radius: CAPSULE_RADIUS,
};

/**
 * Lifts a body-shaped query this far off the standing plane.
 *
 * Without it the capsule's own soffit sits exactly on the slab's top face and Rapier answers "inside
 * the floor" for every sample in the pack, which would let the lattice skip everything and pass while
 * measuring nothing. Two centimetres is far less than the thinnest thing a capsule can be stopped by
 * here — the `0.1 m` notice board — and far more than the contact slop.
 */
const QUERY_CLEARANCE_M = 0.02;

/** The player is a body in this world too; scene queries about the room must not answer with it. */
const NOT_THE_PLAYER = { excludeEntityIds: [PLAYER_ENTITY_ID] };

/** The nearest body a shape cast at (x, y, z) answers with, or null for open space. */
function nearestHit(
  scene: Scene,
  shape: ColliderShape,
  x: number,
  y: number,
  z: number,
): string | null {
  const hits = scene.world.queryShape(shape, {
    position: { x, y, z },
    rotation: identityQuaternion(),
  }, NOT_THE_PLAYER);
  if (hits.length === 0) return null;
  return hits.reduce((nearest, hit) => (hit.distance < nearest.distance ? hit : nearest)).entityId;
}

/**
 * What a capsule standing on the containment plane at (x, z) would be resting on.
 *
 * A footprint-thin cast at the floor plane, so the answer is a surface under the player rather than a
 * wall beside them: a sample with a `2.8 m` perimeter wall next to it and no slab under it is a hole,
 * and a query shaped like the whole capsule would report the wall and call it supported.
 */
function supportAt(scene: Scene, point: { x: number; z: number }): string | null {
  return nearestHit(scene, FOOTPRINT, point.x, FLOOR_TOP_Y, point.z);
}

/**
 * Every body that fills the volume the shipped capsule would occupy standing at (x, z) — the walls,
 * lockers and closed doors that make a point unwalkable, and the record a boundary probe is expected
 * to finish against. Empty means the player walks on through.
 *
 * The query is the capsule itself lifted {@link QUERY_CLEARANCE_M} off the slab, so the floor under a
 * legitimately walkable sample does not answer. `inflate` fattens the radius for the boundary probes,
 * where the capsule has come to rest against a face and the contact slop can leave it a centimetre
 * clear of the record that stopped it.
 */
function bodiesFillingSpace(
  scene: Scene,
  point: { x: number; z: number },
  inflate = 0,
): string[] {
  const shape: ColliderShape =
    inflate === 0
      ? CAPSULE
      : { kind: "capsule", halfHeight: CAPSULE_HALF_HEIGHT, radius: CAPSULE_RADIUS + inflate };
  const hits = scene.world.queryShape(
    shape,
    { position: { x: point.x, y: REST_CENTER_Y + QUERY_CLEARANCE_M, z: point.z }, rotation: identityQuaternion() },
    NOT_THE_PLAYER,
  );
  return [...new Set(hits.map((hit) => hit.entityId))].sort();
}

function readPosition(scene: Scene): { x: number; y: number; z: number } {
  const transform = scene.world.getTransform(PLAYER_ENTITY_ID);
  return { x: transform.position.x, y: transform.position.y, z: transform.position.z };
}


/**
 * Park the capsule standing over (x, z), still.
 *
 * `setKinematicTarget` is the contract's teleport: on the dynamic character body the adapter moves it
 * and wipes its velocity, and the ticks that follow let Rapier resolve the contact before a probe starts
 * pushing. A start point with no floor under it throws rather than reporting a pass — a probe that sank
 * on the way in has measured nothing.
 */
function place(scene: Scene, x: number, z: number): void {
  standStill(scene);
  scene.world.setKinematicTarget(PLAYER_ENTITY_ID, {
    position: { x, y: REST_CENTER_Y + 0.25, z },
    rotation: identityQuaternion(),
  });
  scene.run(SETTLE_TICKS);
  const at = readPosition(scene);
  if (at.y < REST_CENTER_Y - SINK_TOLERANCE_M) {
    throw new Error(`probe start (${fmt(x)}, ${fmt(z)}) has no floor: the capsule fell to y ${fmt(at.y)}`);
  }
}

/**
 * A key event carrying the fields `KeyboardMouseInput` duck-types off the event. Stamped onto a plain
 * `Event` because node has no `KeyboardEvent` — the shape `test/input-mock-parity.test.ts` builds.
 */
function keyEvent(target: EventTarget, type: "keydown" | "keyup", code: string): void {
  target.dispatchEvent(
    Object.assign(new Event(type, { cancelable: true }), {
      code,
      repeat: false,
      ctrlKey: false,
      shiftKey: false,
      altKey: false,
      metaKey: false,
    }),
  );
}

/**
 * How close to the goal along one axis the capsule has to arrive before that axis lets go.
 *
 * `WRLD-003`'s intent eased its wish vector off inside the last `0.25 m`; a key is not analogue, so the
 * ease lives here now. No boundary probe ever reaches its goal — each one aims past a wall — so this only
 * decides when a mouth walk stops instead of grinding into the far side of the zone it arrived in.
 */
const GOAL_EPSILON_M = 0.05;

/**
 * Press what it takes to keep heading for `goal`, releasing whatever no longer applies.
 *
 * This is `WRLD-003`'s aiming rule, unchanged: the direction is recomputed from where the capsule actually
 * stands every tick, so the push stays trained on the boundary through the whole contact manifold instead
 * of coasting in on the first tick's direction. What `PLY-004` changed is who turns that aim into a
 * `MovementIntent` — `boot`'s movement system does, from `KeyboardMouseInput`'s binding table. The mapping
 * is therefore world-relative, which holds only because the yaw pin in {@link bootWorld} keeps the camera
 * at zero.
 */
function walkTowards(scene: Scene, goal: { x: number; z: number }): void {
  const at = readPosition(scene);
  const wanted: string[] = [];
  if (goal.x - at.x > GOAL_EPSILON_M) wanted.push("KeyD");
  else if (at.x - goal.x > GOAL_EPSILON_M) wanted.push("KeyA");
  if (goal.z - at.z > GOAL_EPSILON_M) wanted.push("KeyS");
  else if (at.z - goal.z > GOAL_EPSILON_M) wanted.push("KeyW");
  for (const code of [...scene.held]) {
    if (wanted.includes(code)) continue;
    keyEvent(scene.keys, "keyup", code);
    scene.held.delete(code);
  }
  for (const code of wanted) {
    if (scene.held.has(code)) continue;
    keyEvent(scene.keys, "keydown", code);
    scene.held.add(code);
  }
}

/** Let go of everything, so the ticks that follow measure a capsule at rest rather than one still walking. */
function standStill(scene: Scene): void {
  for (const code of [...scene.held]) keyEvent(scene.keys, "keyup", code);
  scene.held.clear();
}

/** How far outside a zone rect a centre may sit before it counts as having left the world. */
const CENTER_TOLERANCE_M = 0.05;

/**
 * Whether a capsule centre is inside one of the contained zone rects — the same rect test
 * `bootActiveZones` applies, with Rapier's contact cushion allowed for: a moving body presses about a
 * centimetre into a wall before the solver pushes it back, and a wall is exactly what these probes press.
 */
function insideContainedZones(position: { x: number; z: number }): boolean {
  return CONTAINED_ZONES.some(
    (zone) =>
      position.x >= zone.bounds.min.x - CENTER_TOLERANCE_M &&
      position.x <= zone.bounds.max.x + CENTER_TOLERANCE_M &&
      position.z >= zone.bounds.min.z - CENTER_TOLERANCE_M &&
      position.z <= zone.bounds.max.z + CENTER_TOLERANCE_M,
  );
}

/**
 * One wall of the contained world, and the walk that has to end against it.
 *
 * `from` is always a point the player can stand on without argument — a spawn, a zone anchor, or the
 * middle of a corridor — and `to` is a point deliberately outside the world, on the far side of the
 * boundary being tested. The capsule is aimed past the wall so the push never lets up. `stopperId` plus
 * `axis`/`direction` say which record's face it is supposed to finish on; the expected coordinate is read
 * from that record's `bounds` rather than typed in.
 */
interface BoundaryProbe {
  readonly label: string;
  readonly from: { x: number; z: number };
  readonly to: { x: number; z: number };
  readonly stopperId: string;
  readonly axis: "x" | "z";
  readonly direction: 1 | -1;
  readonly ticks?: number;
}

const BOUNDARY_PROBES: readonly BoundaryProbe[] = [
  // North entrance: the plaza the player boots into, and the door that closes it.
  {
    label: "front doors (north)",
    from: { x: 0, z: -6 },
    to: { x: 0, z: -24 },
    stopperId: "prop.door.north_entrance_main",
    axis: "z",
    direction: -1,
  },
  {
    label: "atrium north wall",
    from: { x: 8, z: -20 },
    to: { x: 8, z: -26 },
    stopperId: "prop.wall.north_entrance_perimeter_north",
    axis: "z",
    direction: -1,
  },
  {
    label: "east facade",
    from: { x: 0, z: -6 },
    to: { x: 14, z: -6 },
    stopperId: "prop.wall.north_entrance_perimeter_east",
    axis: "x",
    direction: 1,
  },
  {
    label: "west facade",
    from: { x: 0, z: -6 },
    to: { x: -14, z: -6 },
    stopperId: "prop.wall.north_entrance_perimeter_west",
    axis: "x",
    direction: -1,
  },
  {
    label: "south wall east of the mouth",
    from: { x: 8, z: 0 },
    to: { x: 8, z: 10 },
    stopperId: "prop.wall.north_entrance_perimeter_south_east",
    axis: "z",
    direction: 1,
  },
  {
    label: "south wall west of the mouth",
    from: { x: -8, z: 0 },
    to: { x: -8, z: 10 },
    stopperId: "prop.wall.north_entrance_perimeter_south_west",
    axis: "z",
    direction: 1,
  },
  // Hallway: both walls down the spine, and every kind of thing the pack puts in one.
  {
    label: "stairwell end wall",
    from: { x: 0, z: 26 },
    to: { x: 0, z: 58 },
    stopperId: "prop.wall.hallway_north_1_perimeter_south_end",
    axis: "z",
    direction: 1,
    // 1.5× the 700 `WRLD-003` needed: see {@link PROBE_TICKS}.
    ticks: 1_050,
  },
  {
    label: "west lockers at the classroom 105 end",
    from: { x: 0, z: 51 },
    to: { x: -2, z: 51 },
    stopperId: "prop.locker.bank_hallway_north_1_west_6",
    axis: "x",
    direction: -1,
  },
  {
    label: "east wall at classroom 104's door",
    from: { x: 0, z: 17 },
    to: { x: 2, z: 17 },
    stopperId: "prop.door.classroom_104",
    axis: "x",
    direction: 1,
  },
  {
    label: "east wall at classroom 105's door",
    from: { x: 0, z: 51 },
    to: { x: 2, z: 51 },
    stopperId: "prop.door.classroom_105",
    axis: "x",
    direction: 1,
  },
  {
    label: "notice board",
    from: { x: 0, z: 25 },
    to: { x: 2, z: 25 },
    stopperId: "prop.notice_board.hallway_north_1",
    axis: "x",
    direction: 1,
  },
  {
    label: "water fountain",
    from: { x: 0, z: 28 },
    to: { x: -2, z: 28 },
    stopperId: "prop.water_fountain.hallway_north_1",
    axis: "x",
    direction: -1,
  },
  {
    // Not the alarm itself: its recess is `0.4 m` wide (`x[-2,-1.8]` between locker banks that stop at
    // `z=39.5` and start again at `z=39.9`) and the capsule is `0.7 m` across, so the authored lockers —
    // not the wall-mounted plate — are what hold the player out. Probing the alarm's face would be
    // asserting a walk the pack has deliberately made impossible.
    label: "locker bank closing the fire-alarm recess",
    from: { x: 0, z: 39 },
    to: { x: -2, z: 39 },
    stopperId: "prop.locker.bank_hallway_north_1_west_4",
    axis: "x",
    direction: -1,
  },
  {
    label: "trophy case",
    from: { x: 0, z: 46 },
    to: { x: 2, z: 46 },
    stopperId: "prop.trophy_case.hallway_north_1",
    axis: "x",
    direction: 1,
  },
  {
    label: "janitor closet door",
    from: { x: 0, z: 34 },
    to: { x: -2, z: 34 },
    stopperId: "prop.storage.janitor_closet_1",
    axis: "x",
    direction: -1,
  },
];

/**
 * The coordinate the capsule centre is expected to come to rest against, read out of the stopper's own
 * record: the face it declares, plus the capsule's own half-width, less the contact cushion.
 */
function expectedStopCoord(probe: BoundaryProbe): number {
  const record = SHIPPED_PROPS.find((candidate) => candidate.id === probe.stopperId);
  if (record === undefined) throw new Error(`${probe.stopperId} is no longer in the shipped prop pack`);
  const bounds = record.bounds as { min: Record<string, number>; max: Record<string, number> };
  const face = (probe.direction === 1 ? bounds.min : bounds.max)[probe.axis];
  if (face === undefined) throw new Error(`${probe.stopperId} declares no ${probe.axis} bound`);
  return face - probe.direction * (CAPSULE_RADIUS + 0.01);
}


describe("WRLD-003 · contained traversal in the real Rapier world", () => {
  it("supports the player capsule everywhere in both contained zones", async () => {
    // Guard the case before it can thin itself out into a tautology.
    expect(CONTAINMENT_PROPS.length).toBeGreaterThanOrEqual(26);
    expect(CONTAINMENT_FLOORS.length).toBeGreaterThanOrEqual(8);

    const scene = await bootWorld();

    for (const zone of CONTAINED_ZONES) {
      const unsupported: string[] = [];
      let walkable = 0;
      let occluded = 0;
      for (const point of lattice(zone)) {
        // A sample the capsule cannot occupy — the thickness of a perimeter wall, a locker bank, a
        // closed door — is not a hole in the floor, and demanding support from it would report every
        // wall run as a gap. Free space is decided with the same contract query as support is.
        if (bodiesFillingSpace(scene, point).length > 0) {
          occluded += 1;
          continue;
        }
        walkable += 1;
        const support = supportAt(scene, point);
        if (support === null || scene.props.get(support)?.semanticTag !== "floor") {
          const what =
            support === null ? "nothing" : `${support} (${scene.props.get(support)?.semanticTag})`;
          unsupported.push(`(${fmt(point.x)}, ${fmt(point.z)}) rests on ${what}`);
        }
      }
      // The filter above could thin this case out into a tautology, so the counts are asserted too:
      // most of each authored footprint has to be free space the capsule was asked about.
      expect(
        walkable,
        `${zone.id} left only ${walkable} free samples to ask about, out of ${walkable + occluded}`,
      ).toBeGreaterThanOrEqual(1_000);
      expect(
        occluded / (walkable + occluded),
        `${zone.id} is ${fmt(100 * (occluded / (walkable + occluded)))}% occluded — the grid is being skipped, not sampled`,
      ).toBeLessThan(0.6);
      // Not a tolerance, a count. A `0.5 m` seam in a slab is invisible to a `1 m` floor probe and is
      // precisely the hole the player falls through, so this stays at zero.
      expect(
        unsupported,
        `${zone.id} has ${unsupported.length} unsupported samples: ${unsupported.slice(0, 12).join("; ")}`,
      ).toEqual([]);
    }
  }, 120_000);

  it("holds the player inside the contained world at every wall, door and case", async () => {
    const scene = await bootWorld();
    const floorY = REST_CENTER_Y - SINK_TOLERANCE_M;

    for (const probe of BOUNDARY_PROBES) {
      place(scene, probe.from.x, probe.from.z);

      const escaped: string[] = [];
      const sunken: string[] = [];
      scene.run(probe.ticks ?? PROBE_TICKS, () => {
        const now = readPosition(scene);
        if (!insideContainedZones(now)) escaped.push(`(${fmt(now.x)}, ${fmt(now.z)})`);
        if (now.y < floorY) sunken.push(`y ${fmt(now.y)}`);
        walkTowards(scene, probe.to);
      });
      const at = readPosition(scene);

      // Checked every tick rather than only at the end: a capsule that slips through a seam on the way
      // and gets flung back is not contained, and an end coordinate alone cannot tell the two apart.
      expect(escaped, `${probe.label}: the capsule left both zone rects at ${escaped.join(", ")}`).toEqual([]);
      expect(sunken, `${probe.label}: the capsule dropped through the floor at ${sunken.join(", ")}`).toEqual([]);

      // Second: it did not merely fail to escape, it stopped where the wall is.
      const stopper = scene.props.get(probe.stopperId);
      expect(stopper, `${probe.label}: ${probe.stopperId} is not in the shipped pack`).toBeDefined();
      const expected = expectedStopCoord(probe);
      expect(
        Math.abs(at[probe.axis] - expected),
        `${probe.label}: capsule ended at ${probe.axis}=${fmt(at[probe.axis])}, expected ${probe.stopperId}'s face at ${fmt(expected)}`,
      ).toBeLessThanOrEqual(STOP_TOLERANCE_M);

      // And the body that stopped it is the record named, not its neighbour — a record only exists in
      // the physics world if the shipped collider pass considers it blockable, so the set the runtime
      // filters on is the set this assertion is allowed to expect.
      // And one of the bodies filling the space the capsule finished in is the record named. This is
      // set membership rather than "the nearest body" because two adjacent records — a locker bank and
      // the wall behind it — fill an overlapping volume, and it is the exact stop coordinate above
      // that pins which face the capsule actually stood against.
      const blockers = bodiesFillingSpace(scene, { x: at.x, z: at.z }, STOP_QUERY_INFLATE_M);
      expect(
        blockers,
        `${probe.label}: nothing fills the space the capsule finished in at (${fmt(at.x)}, ${fmt(at.z)})`,
      ).toContain(probe.stopperId);
      expect(
        BLOCKABLE_SEMANTIC_TAGS.includes(scene.props.get(probe.stopperId)?.semanticTag ?? ""),
        `${probe.label}: ${probe.stopperId} is not a blockable semantic tag, so boot builds no collider for it`,
      ).toBe(true);
    }
  }, 120_000);

  it("keeps the player on their feet at the contained spawns and through the mouth", async () => {
    const scene = await bootWorld();

    // The mouths are the one place the two rects share a boundary with no wall in it, so they get their
    // own case: the pack declares exactly the connections it declares, and nothing else may be open.
    expect(CONNECTIONS.map((link) => `${link.fromZone}→${link.toZone}`)).toEqual([
      "zone.north_entrance→zone.hallway_north_1",
      "zone.hallway_north_1→zone.north_entrance",
    ]);

    // Spawns first: containment is decorative if the player falls through their own front door.
    expect(SPAWN_POINTS.map((spawn) => `${spawn.zone}@${spawn.name}`)).toEqual([
      "zone.north_entrance@north_doors",
      "zone.hallway_north_1@from_north_doors",
      "zone.hallway_north_1@hallway_nearest_punishment",
    ]);
    for (const spawn of SPAWN_POINTS) {
      place(scene, spawn.x, spawn.z);
      scene.run(SETTLE_TICKS);
      const at = readPosition(scene);
      expect(insideContainedZones(at), `${spawn.zone} spawn is outside the contained world`).toBe(true);
      expect(
        at.y,
        `${spawn.zone} spawn at (${fmt(spawn.x)}, ${fmt(spawn.z)}) does not hold the capsule`,
      ).toBeCloseTo(REST_CENTER_Y, 1);
    }

    // Then the mouth, from both sides: the capsule has to arrive in the far zone rather than merely
    // fail to escape, and it must never leave the union on the way through.
    for (const link of CONNECTIONS) {
      const from = zoneById(link.fromZone);
      const target = zoneById(link.toZone);
      const start = from.spawnPoints[0]?.position ?? from.anchor;
      const depth = {
        x: Math.sign(target.anchor.x - from.anchor.x),
        z: Math.sign(target.anchor.z - from.anchor.z),
      };
      const goal = {
        x: link.x + depth.x * CONNECTION_PROBE_DEPTH_M,
        z: link.z + depth.z * CONNECTION_PROBE_DEPTH_M,
      };

      place(scene, start.x, start.z);
      const escaped: string[] = [];
      scene.run(PROBE_TICKS, () => {
        const now = readPosition(scene);
        if (!insideContainedZones(now)) escaped.push(`(${fmt(now.x)}, ${fmt(now.z)})`);
        walkTowards(scene, goal);
      });
      const at = readPosition(scene);
      expect(
        escaped,
        `${link.fromZone} → ${link.toZone}: the capsule left the contained world at ${escaped.join(", ")}`,
      ).toEqual([]);

      // Deep into the far zone: short of that, the capsule only leaned into the doorway.
      const bounds = target.bounds;
      const arrived =
        at.x >= bounds.min.x && at.x <= bounds.max.x && at.z >= bounds.min.z && at.z <= bounds.max.z;
      expect(
        arrived,
        `${link.fromZone} → ${link.toZone}: the capsule ended at (${fmt(at.x)}, ${fmt(at.z)}), short of ${link.toZone}`,
      ).toBe(true);
      expect(at.y, `${link.fromZone} → ${link.toZone}: the capsule ended below the floor`).toBeGreaterThan(
        REST_CENTER_Y - SINK_TOLERANCE_M,
      );
    }
  }, 120_000);
});
