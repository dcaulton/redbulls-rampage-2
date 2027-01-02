/**
 * WRLD-001: prop records become fixed collider bodies in the **real** Rapier world.
 *
 * The packet's acceptance lines, in order:
 *  - the record's `semanticTag` decides whether a prop gets a body at all (`decoration` stays paint);
 *  - the body sits at its `bounds` centre, never at the ground anchor `position`;
 *  - a physics hit names the record it came from, so a hit is attributable to authored content;
 *  - two records the art pass will one day merge stay two obstacles: physics follows authoring
 *    granularity, not asset granularity.
 *
 * Why this lives in the integration project (`vitest.integration.config.ts`) rather than beside
 * `boot.ts`: every claim below is about what Rapier actually built.
 * `apps/web/src/world-colliders.test.ts` already proves the mapping turns records into the right plan,
 * and `apps/web/src/boot.test.ts` already proves boot calls the install seam and prints the counts.
 * Neither can see whether the plan survives the real binding — whether a body exists where the record
 * says it exists and actually answers a ray. `createPhysics` is deliberately **not** passed, so `boot()`
 * builds the WASM world itself: if the composition root stopped wiring props into physics, or the
 * adapter dropped a semantic tag or placed a body from `position`, these cases go red. Only the
 * integration project may import `@rbr2/testing` (MockRenderer), which is the other half of what makes
 * the real path runnable here.
 *
 * Everything is read through the `IPhysics` world contract (`status`, `getTransform`, `raycast`) rather
 * than Rapier's raw handles, for the same reason `test/boot-rapier-physics.test.ts` stays on the
 * contract: `@rbr2/physics-rapier` is no-touch here, so a test that reached past the interface would be
 * asserting an API the game code is not allowed to use. The contract is also the level the claim is made
 * at — "a query against the world stops on that prop" is exactly what an NPC's line-of-sight check will
 * ask. Rays rather than character movement because movement is game-core's to own and has covered "a
 * capsule stops at a wall" since GRND-001b; what is new in this packet is *authored props as obstacles*,
 * and a downward ray asks that question of exactly one body without a dynamic body's settling behaviour
 * in the way.
 *
 * One Rapier world is alive per test; `afterEach` frees it (`dispose()`).
 */
import { afterEach, describe, expect, it } from "vitest";
import { SHIPPED_CHARACTERS, SHIPPED_PROPS, SHIPPED_ZONES } from "@rbr2/content";
import { MockRenderer } from "@rbr2/testing";
import { boot, PLAYER_ENTITY_ID, type GameHandle } from "../apps/web/src/boot";
import type { CapabilityProbe } from "../apps/web/src/capability";
import {
  BLOCKABLE_SEMANTIC_TAGS,
  collidersFromPropRecords,
  installPropColliders,
  type PropColliderPlan,
} from "../apps/web/src/world-colliders";

/** The default fixed step (DEFAULT_FIXED_STEP_HZ = 60) in milliseconds. */
const STEP_MS = 1000 / 60;

/** No WebGPU, a WebGL2 context that always exists, 8 cores → tier "medium". */
const WEBGL2_PROBE: CapabilityProbe = {
  gpu: undefined,
  createWebGL2Context: () => ({}),
  devicePixelRatio: 1,
  hardwareConcurrency: 8,
};

/**
 * The record the pack names `Trophy Case (east)`: 0.5 × 2.2 × 2.0 m, `semanticTag: "furniture"`.
 *
 * Read from the pack rather than typed in — `position` is the record's ground anchor and `bounds` the
 * volume, and the centre-vs-anchor assertion is worth nothing unless both come from the same record the
 * runtime actually read.
 */
const TROPHY_ID = "prop.trophy_case.hallway_north_1";
const TROPHY = SHIPPED_PROPS.find((record) => record.id === TROPHY_ID);
/** The pack is the fixture: if Content renames the record this file is retargeted, not skipped. */
if (TROPHY === undefined) throw new Error(`${TROPHY_ID} is no longer in the shipped pack`);
const TROPHY_BOUNDS = TROPHY.bounds as {
  min: { x: number; y: number; z: number };
  max: { x: number; y: number; z: number };
};
const TROPHY_ANCHOR = TROPHY.position as { x: number; y: number; z: number };

/** Two adjacent runs of the *same* west locker bank — one future asset, two records, two bodies. */
const LOCKER_A_ID = "prop.locker.bank_hallway_north_1_west_1";
const LOCKER_B_ID = "prop.locker.bank_hallway_north_1_west_2";
const LOCKER_A = SHIPPED_PROPS.find((record) => record.id === LOCKER_A_ID);
const LOCKER_B = SHIPPED_PROPS.find((record) => record.id === LOCKER_B_ID);
/** A third record — one locker, not a bank — authored in the seam between those two runs. */
const SEAM_LOCKER_ID = "prop.locker.hallway_north_1_a";
const SEAM_LOCKER = SHIPPED_PROPS.find((record) => record.id === SEAM_LOCKER_ID);
if (LOCKER_A === undefined || LOCKER_B === undefined || SEAM_LOCKER === undefined) {
  throw new Error("the west locker bank runs are no longer in the shipped pack");
}
const LOCKER_A_BOUNDS = LOCKER_A.bounds as {
  min: { x: number; y: number; z: number };
  max: { x: number; y: number; z: number };
};

/**
 * The front doors — the pack's widest blocker, and the target of the lateral query below.
 *
 * Read from the record for the same reason the trophy case is: the aim point is derived from the face
 * the body is supposed to have, so moving the door in content moves the query with it.
 */
const DOOR_ID = "prop.door.north_entrance_main";
const DOOR = SHIPPED_PROPS.find((record) => record.id === DOOR_ID);
if (DOOR === undefined) throw new Error(`${DOOR_ID} is no longer in the shipped pack`);
const DOOR_BOUNDS = DOOR.bounds as {
  min: { x: number; y: number; z: number };
  max: { x: number; y: number; z: number };
};

/** The pack's one `decoration` — the record D-724 exists for (a bus shelter is scenery, not gameplay). */
const DECORATION_ID = "prop.bus_stop.north_01";

/** The mapping over the shipped pack — every count below is derived from this, not typed in. */
const PLAN: PropColliderPlan = collidersFromPropRecords([...SHIPPED_PROPS]);

/** A record's footprint centre in x/z — where a correctly placed body has to answer a ray. */
function boundsCentre(record: Record<string, unknown>): { x: number; z: number } {
  const bounds = record.bounds as {
    min: { x: number; y: number; z: number };
    max: { x: number; y: number; z: number };
  };
  return { x: (bounds.min.x + bounds.max.x) / 2, z: (bounds.min.z + bounds.max.z) / 2 };
}

interface Scene {
  readonly handle: GameHandle;
  /** The plan `boot()` should have installed for the same records. */
  readonly plan: PropColliderPlan;
  readonly report: readonly string[];
  readonly overlay: { textContent: string };
  /** Drive N animation frames, one fixed physics tick each. */
  run(frames: number): void;
}

/** One live WASM world at a time. */
const booted: GameHandle[] = [];

afterEach(() => {
  for (const handle of booted.splice(0)) handle.dispose();
});

/**
 * Boot the real Rapier world over the shipped pack plus `extraProps`.
 *
 * `extraProps` is the seam for a tag the pack does not carry: `SHIPPED_PROPS` is a frozen readonly
 * array, so a `trigger` record has to enter at the boot seam. Three frames run before the scene is
 * handed back, because Rapier's scene queries report the world *as of the last step* — a ray cast
 * before the loop has ticked would be asking a broad phase that has never seen these colliders — and
 * because the debug overlay is written per frame.
 */
async function bootScene(extraProps: readonly Record<string, unknown>[] = []): Promise<Scene> {
  const overlay = { textContent: "" };
  const renderer = new MockRenderer("webgl2", "medium");

  const handle = await boot({
    canvas: {} as unknown as HTMLCanvasElement,
    overlayRoot: {} as unknown as HTMLElement,
    debugRoot: overlay as unknown as HTMLElement,
    capabilityProbe: WEBGL2_PROBE,
    createRenderer: () => renderer,
    contentZones: SHIPPED_ZONES,
    contentProps: [...SHIPPED_PROPS, ...extraProps],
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

  const run = (frames: number): void => {
    for (let index = 0; index < frames; index += 1) {
      const frame = pending;
      if (frame === null) throw new Error("the driver loop stopped requesting frames");
      clockMs += STEP_MS;
      frame(clockMs);
    }
  };
  run(3);

  return {
    handle,
    plan: collidersFromPropRecords([...SHIPPED_PROPS, ...extraProps]),
    report: handle.report.messages,
    overlay,
    run,
  };
}

/**
 * The content id a downward ray at (x, z) hits first, or null when nothing is there.
 *
 * The cast starts 6 m up — above the tallest thing the pack authors (2.6 m) — so the answer is the
 * topmost obstacle over the point rather than an artefact of where the ray began.
 */
function probeUnder(scene: Scene, point: { x: number; z: number }): string | null {
  const hit = scene.handle.physics.world.raycast(
    { x: point.x, y: 6, z: point.z },
    { x: 0, y: -1, z: 0 },
    12,
  );
  return hit === null ? null : hit.entityId;
}

/** As {@link probeUnder}, narrowed by the contract's `onlySemanticTags` query filter. */
function probeUnderWithTags(
  scene: Scene,
  point: { x: number; z: number },
  onlySemanticTags: readonly string[],
): string | null {
  const hit = scene.handle.physics.world.raycast(
    { x: point.x, y: 6, z: point.z },
    { x: 0, y: -1, z: 0 },
    12,
    { onlySemanticTags },
  );
  return hit === null ? null : hit.entityId;
}

/** The content id an arbitrary ray hits first — the lateral counterpart of {@link probeUnder}. */
function cast(
  scene: Scene,
  origin: { x: number; y: number; z: number },
  dir: { x: number; y: number; z: number },
  maxToi: number,
  onlySemanticTags?: readonly string[],
): string | null {
  const hit =
    onlySemanticTags === undefined
      ? scene.handle.physics.world.raycast(origin, dir, maxToi)
      : scene.handle.physics.world.raycast(origin, dir, maxToi, { onlySemanticTags });
  return hit === null ? null : hit.entityId;
}

function bodyCount(scene: Scene): number {
  return scene.handle.physics.world.status().bodyCount;
}

function bodyAt(scene: Scene, id: string): { x: number; y: number; z: number } {
  return scene.handle.physics.world.getTransform(id).position;
}

describe("WRLD-001 — the shipped pack's props as bodies in a real Rapier world", () => {
  it("built one body for every blockable prop, plus the player capsule", async () => {
    const scene = await bootScene();

    // Derived from the records, not typed in: the line stays true when Content tags another prop, and a
    // prop that silently lost its collider cannot keep the file green by a hard-coded total happening to
    // match. WRLD-003 took the pack from 26 records to 52 by authoring both zones' floor slabs, perimeter
    // walls and wall-band strips; 51 of them are blockable, and pinning the plan's own size here is what
    // turns "the pack changed" into a message rather than a mystery further down.
    expect(PLAN.colliders.length).toBe(51);
    // The skipped list is the pack's `decoration` records, in pack order: the bus stop, and VIS-003's nine
    // courtyard records (D-A02 — planters, shrubs, the two bench halves, bollards). The blockable 51 is
    // unchanged by all nine; dressing is paint, and paint stays paint (D-723's rule, extended).
    expect(PLAN.skipped).toEqual([
      DECORATION_ID,
      "prop.planter.north_west",
      "prop.shrub.north_west",
      "prop.planter.north_east",
      "prop.shrub.north_east",
      "prop.shrub.hedge_west",
      "prop.bench.north_east",
      "prop.bench.north_east_back",
      "prop.bollard.north_west",
      "prop.bollard.north_east",
    ]);
    expect(bodyCount(scene)).toBe(1 + PLAN.colliders.length);

    // The player capsule is still there beside them — the props are an addition to boot's world, not a
    // replacement for it (`boot.ts:546` creates the character, `:550` installs the props).
    expect(bodyAt(scene, PLAYER_ENTITY_ID)).toBeDefined();
  });

  it("centred the trophy case's body on its bounds, not on the record's `position`", async () => {
    const scene = await bootScene();
    const at = bodyAt(scene, TROPHY_ID);

    const centre = {
      x: (TROPHY_BOUNDS.min.x + TROPHY_BOUNDS.max.x) / 2,
      y: (TROPHY_BOUNDS.min.y + TROPHY_BOUNDS.max.y) / 2,
      z: (TROPHY_BOUNDS.min.z + TROPHY_BOUNDS.max.z) / 2,
    };
    expect(at.x).toBeCloseTo(centre.x, 6);
    expect(at.y).toBeCloseTo(centre.y, 6);
    expect(at.z).toBeCloseTo(centre.z, 6);

    // The half of the assertion that makes it a test rather than a restatement: the pack authors this
    // case's `position` on the floor at y 0, so a body built from the anchor would sit 1.1 m low, with
    // the lower half of a 2.2 m case under the corridor. `world-colliders.test.ts` checks the same rule
    // over a fixture built to separate x/z from y; here it is checked against real content, which is the
    // only place "the shipped records anchor at footprint centres" can be caught changing.
    expect(TROPHY_ANCHOR.y).toBe(0);
    expect(at.y).toBeCloseTo((TROPHY_BOUNDS.max.y - TROPHY_BOUNDS.min.y) / 2, 6);
  });

  it("put a box there that stops a query dead centre and answers nothing beside it", async () => {
    const scene = await bootScene();

    expect(probeUnder(scene, boundsCentre(TROPHY))).toBe(TROPHY_ID);

    // The case is 0.5 m across (bounds x 1.5…2.0), so 2 m east of its centre is well past its face — and
    // it is also 1.75 m outside the hallway's east face (x 2), which is where WRLD-003's containment
    // geometry stops: neither the trophy nor any authored floor is out there. The `null` is the point: it
    // fails if the box is centred on `position`, if it is sized from the wrong pair of corners, or if it
    // was inflated to hide a gap.
    expect(probeUnder(scene, { x: boundsCentre(TROPHY).x + 2, z: boundsCentre(TROPHY).z })).toBeNull();
  });

  it("stopped a lateral query at torso height on the record it was aimed at", async () => {
    // The packet's own wording of its acceptance line, met literally: aim a ray horizontally at chest
    // height at real content, get that record's id back, then ask the same ray filtered to a class the
    // record does not carry and get nothing. A centred downward probe proves a body stands where the
    // record says it stands; only a lateral one proves it blocks along the axis the player walks, which
    // is the question `IPhysics.raycast` exists to answer (D-204) — a downward probe would pass straight
    // through a body that had been flattened into a floor-like shell.
    const scene = await bootScene();
    const torsoY = 1; // Inside both targets: the doors span y 0…2.6, the locker bank 0…1.9.

    // Aimed at the doors from three metres south, one metre east of their centre line. The easting is
    // PLY-008's doing: Roger now starts at the boot zone's authored `fresh_session` spawn — plan `(0, -6)`,
    // dead centre on this line — so a ray down the centre line stops on `player.roger` before it reaches the
    // door. A metre off it is still well inside the door's 3.2 m footprint and clear of the 0.35 m capsule,
    // so the query still asks what it was written to ask. The capsule in the doorway is asserted below.
    const fromDoors = { x: 1, y: torsoY, z: DOOR_BOUNDS.max.z + 3 };
    const north = { x: 0, y: 0, z: -1 };
    expect(cast(scene, fromDoors, north, 10)).toBe(DOOR_ID);
    // The same ray, asked of a class it does not carry: nothing on this line is authored `glass`, so a
    // hit here would mean the query filter is decorative rather than load-bearing.
    expect(cast(scene, fromDoors, north, 10, ["glass"])).toBeNull();
    // And the reason for the easting, stated as an assertion rather than a comment: the player capsule is a
    // body in this world, standing where the pack says the boot zone's arrival is.
    expect(cast(scene, { x: 0, y: torsoY, z: DOOR_BOUNDS.max.z + 3 }, north, 10)).toBe(PLAYER_ENTITY_ID);

    // The west locker bank from the corridor side — the other horizontal axis, one metre off its face.
    const lockerCentreZ = (LOCKER_A_BOUNDS.min.z + LOCKER_A_BOUNDS.max.z) / 2;
    const fromLockers = { x: LOCKER_A_BOUNDS.max.x + 1, y: torsoY, z: lockerCentreZ };
    const west = { x: -1, y: 0, z: 0 };
    expect(cast(scene, fromLockers, west, 3)).toBe(LOCKER_A_ID);
    expect(cast(scene, fromLockers, west, 3, ["glass"])).toBeNull();
  });

  it("left the bus stop as paint, because `decoration` never becomes a body", async () => {
    const scene = await bootScene();
    const busStop = SHIPPED_PROPS.find((record) => record.id === DECORATION_ID);
    if (busStop === undefined) throw new Error(`${DECORATION_ID} is no longer in the shipped pack`);

    // D-724: no `kind`-based rule would have caught this. A bus shelter is scenery in a way the gameplay
    // taxonomy has no word for, and its 6 × 0.2 × 3 m bounds read as a low platform to any geometry-only
    // heuristic. Standing where it is drawn, a query reaches the plaza floor under it and not the shelter:
    // no body, so no obstacle, so no player wedged behind a shelter the art pass will draw flat on the
    // ground.
    expect(busStop.semanticTag).toBe("decoration");
    expect(PLAN.colliders.map((collider) => collider.id)).not.toContain(DECORATION_ID);
    // WRLD-003 ran a floor slab under the whole plaza, so this ray now ends on the walking surface instead
    // of on nothing. The claim is unchanged and still needs the id: the ray passes through the shelter and
    // reaches the authored floor, never a body built from the shelter's bounds.
    const underBusStop = probeUnder(scene, boundsCentre(busStop));
    expect(underBusStop).not.toBe(DECORATION_ID);
    expect(underBusStop).toMatch(/^prop\.floor\./);
  });

  it("kept every prop where the pack put it once the loop had been running", async () => {
    const scene = await bootScene();
    const ids = PLAN.colliders.map((collider) => collider.id);
    const before = ids.map((id) => bodyAt(scene, id));

    // Ten more fixed ticks under gravity. Authored geometry is not integrated (`world-colliders.ts`:
    // the body is fixed, so `bounds` is the truth rather than the sum of the physics), so every prop has
    // to be exactly where its record says. A prop that had become dynamic would sink out of the corridor
    // and take the two assertions above down with it, eventually, in a way no one would trace back here.
    scene.run(10);

    for (const [index, id] of ids.entries()) {
      const at = bodyAt(scene, id);
      expect(at.x, id).toBeCloseTo(before[index]!.x, 9);
      expect(at.y, id).toBeCloseTo(before[index]!.y, 9);
      expect(at.z, id).toBeCloseTo(before[index]!.z, 9);
    }
  });

  it("kept two runs of one locker bank as two obstacles, gap and all", async () => {
    const scene = await bootScene();

    // One visual asset today, two records today, two bodies today. The packet's rule is that physics
    // follows authoring granularity: the art pass merging these into a single `locker_bank_west` is a
    // content change with its own commit, and only then does one box become correct. Both runs answer on
    // their own ids — which is also the "a hit is attributable to the record" acceptance line, since a
    // locker run is the least distinguishable object in the pack.
    expect(probeUnder(scene, boundsCentre(LOCKER_A))).toBe(LOCKER_A_ID);
    expect(probeUnder(scene, boundsCentre(LOCKER_B))).toBe(LOCKER_B_ID);

    // The seam between the two runs is not a gap: the pack authors a third record — a single locker, not a
    // bank — right inside it, which is only visible because the records are read rather than eyeballed. So
    // the corridor's west wall is three bodies answering three ids over one continuous run of lockers, and
    // physics keeps them apart the way authoring has them apart. The art pass merging the bank into one
    // `locker_bank_west` asset is a content change with its own commit; until then one box would be wrong,
    // and it would also make a hit on the seam unattributable.
    const boundsA = LOCKER_A.bounds as { max: { z: number } };
    const boundsB = LOCKER_B.bounds as { min: { z: number } };
    const seamCentre = boundsCentre(SEAM_LOCKER);
    expect(seamCentre.z).toBeGreaterThan(boundsA.max.z);
    expect(seamCentre.z).toBeLessThan(boundsB.min.z);
    expect(probeUnder(scene, seamCentre)).toBe(SEAM_LOCKER_ID);
  });

  it("told the operator what reached physics, in the report and on the overlay", async () => {
    const scene = await bootScene();
    const total = SHIPPED_PROPS.length;

    // The boot report's own line: content's answer (`N of M props`) against physics' answer (`bodies`),
    // which is what made the WASM-failure path diagnosable in GRND-001b and does the same for props here.
    expect(scene.report).toContain(
      `physics-loaded: rapier · bodies ${String(1 + PLAN.colliders.length)} · 60 Hz`,
    );
    expect(scene.report).toContain(
      `prop-colliders: ${String(PLAN.colliders.length)} of ${String(total)} props ` +
        `are fixed bodies, ${String(PLAN.skipped.length)} tagged non-blocking (D-723)`,
    );

    // The overlay gets its own segment, on the same line as the pack line WRLD-002 pinned, so a playtest
    // report with `colliders: 0 of 48 props` is legible as "props never reached physics" without a debugger.
    expect(scene.overlay.textContent).toContain(
      `colliders: ${String(PLAN.colliders.length)} of ${String(total)} props`,
    );
  });
});

describe("WRLD-001 — installing the same plan again", () => {
  it("replaces the set instead of doubling it, and leaves no prop without a body", async () => {
    const scene = await bootScene();
    const before = bodyCount(scene);

    // boot already installs once; this is the second install of the same plan. Remove-then-create has to
    // be safe to repeat, because a re-install is what a future zone-swap or content-reload path will call
    // — and the alternative is a world that grows a second copy of every prop, or one that lost them.
    installPropColliders(scene.handle.physics.world, scene.plan);

    expect(bodyCount(scene)).toBe(before);
    for (const collider of scene.plan.colliders) {
      expect(bodyAt(scene, collider.id)).toBeDefined();
    }
  });
});

describe("WRLD-001 — the tags D-723 keeps out of the blocker set", () => {
  // The shipped pack authors no `trigger` or `generic` prop, so the other tags D-723 holds outside the
  // blockable set are untested against real content. They enter through `bootScene`'s `extraProps`.
  const TRIGGER_ID = "prop.trigger.wrld001_probe";
  const TRIGGER_BOUNDS = { min: { x: 9, y: 0, z: 9 }, max: { x: 11, y: 2.5, z: 11 } };

  const TRIGGER_RECORD: Record<string, unknown> = {
    id: TRIGGER_ID,
    displayName: "WRLD-001 probe volume",
    debugLabel: "WRLD001_TRIGGER",
    kind: "generic",
    semanticTag: "trigger",
    zoneId: "zone.north_entrance",
    floor: 1,
    position: { x: 10, y: 0, z: 10 },
    bounds: TRIGGER_BOUNDS,
    interactable: false,
  };

  it("built no body for a `trigger` volume, so it cannot stop the player", async () => {
    const scene = await bootScene([TRIGGER_RECORD]);

    // D-723 is a two-sided rule, and the side the shipped pack cannot exercise is the one that goes
    // unnoticed quietly: `trigger` is a real semantic tag — the schema accepts it, the mapping carries it —
    // but it is not one of the ten that stop the player, so the volume is skipped exactly as the bus stop
    // is. The world's body count does not move (`1 + PLAN.colliders.length` is the count of the pack
    // without it), and a query at its centre reaches nothing. A future doorway trigger therefore cannot be
    // the prop a player gets wedged behind.
    expect(BLOCKABLE_SEMANTIC_TAGS).not.toContain("trigger");
    expect(BLOCKABLE_SEMANTIC_TAGS).not.toContain("decoration");
    expect(scene.plan.skipped).toContain(TRIGGER_ID);
    expect(scene.plan.colliders.map((collider) => collider.id)).not.toContain(TRIGGER_ID);
    expect(bodyCount(scene)).toBe(1 + PLAN.colliders.length);
    // WRLD-003 authored a floor under every point of this zone, so the cast down the volume's centre now
    // answers with the entrance slab instead of nothing. What this case owns is that the answer is never
    // the volume, and that a cast at walking height straight through the volume's own 2.5 m of height
    // still reaches nothing — that pair is the "cannot stop the player" claim, and neither half of it
    // depends on what happens to be under it.
    expect(probeUnder(scene, { x: 10, z: 10 })).not.toBe(TRIGGER_ID);
    expect(cast(scene, { x: 6, y: 1, z: 10 }, { x: 1, y: 0, z: 0 }, 8)).toBeNull();
  });

  it("answered a semantic-tag query with the class the record actually carried", async () => {
    const scene = await bootScene();
    const centre = boundsCentre(TROPHY);

    // The tag has to survive the trip into the adapter, not just into the plan — the plan's copy is what
    // `world-colliders.test.ts` already proves. `onlySemanticTags: ["locker"]` finds nothing over the
    // trophy case and `["furniture"]` finds the case itself, which is what lets WRLD-004's line-of-sight
    // queries ask for sight lines through glass rather than through lockers. If the adapter ever dropped
    // the tag onto the collider as decoration only, the filtered query would go blind and this is red.
    expect(probeUnderWithTags(scene, centre, ["furniture"])).toBe(TROPHY_ID);
    expect(probeUnderWithTags(scene, centre, ["locker"])).toBeNull();
  });
});
