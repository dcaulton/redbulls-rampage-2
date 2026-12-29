import { describe, expect, it } from "vitest";
import type { Quaternion } from "@rbr2/shared";
import {
  type CapsuleStandards,
  describeSpawnPlacement,
  type SpawnPlacement,
  type SpawnPlacementInput,
  quaternionFromYaw,
  spawnPlacementFor,
} from "./boot-spawn";

/**
 * The boot spawn placement (PLY-008, **D-770**).
 *
 * Two things are under test here, and both are parts `boot()` must not be trusted with: which authored spawn
 * the player belongs at, and the arithmetic that turns a two-dimensional plan position into the centre of a
 * capsule standing on the floor under it. Whether `boot()` calls `setKinematicTarget` at the right moment is
 * `boot.test.ts`; the shipped pack's own records, and the north-door slab's height, are
 * `test/boot-spawn-placement.test.ts`. This file stays pack-free on purpose — a mock of `@rbr2/content` would
 * keep passing after the pack changed shape.
 */

/** `PLAYER_CAPSULE`'s two relevant numbers (player.ts, from PACK-007's `char.roger_c_001`). */
const CAPSULE: CapsuleStandards = { halfHeight: 0.6, radius: 0.35 };

/**
 * `spawnPlacementFor` with the player's capsule defaulted.
 *
 * The capsule is required at this seam — `boot()` is the caller that owns it and hands `PLAYER_CAPSULE` — so
 * the type forces every call to say which body it is placing. Almost every case here varies something else,
 * so the default lives in the test rather than in the contract. The two cases that care pass a capsule of
 * their own, which is how the suite shows the height is arithmetic on these numbers and not a remembered
 * total.
 */
function placeFor(input: Omit<SpawnPlacementInput, "capsule"> & { capsule?: CapsuleStandards }): SpawnPlacement {
  return spawnPlacementFor({ ...input, capsule: input.capsule ?? CAPSULE });
}

/**
 * The authored plan point as a zone record's `spawnPoints[]` entry carries it.
 *
 * The label field is `name`, because that is what `zone.schema.json` requires and `additionalProperties: false`
 * allows — an entry authored with `id` would be refused by the pack gate, so nothing here authors one.
 */
function spawnPoint(name: string, x: number, z: number, use: string, yawRadians = 0): Record<string, unknown> {
  return { name, position: { x, y: 0, z }, yawRadians, use };
}

/** A zone record carrying only what the placement reads: an id and its spawn points. */
function zone(id: string, spawnPoints: readonly Record<string, unknown>[] = []): Record<string, unknown> {
  return { schemaVersion: 1, id, kind: "zone", name: `${id} (test)`, spawnPoints };
}

/**
 * A floor slab. The placement reads three things off it: `zoneId` scoping, the XZ range, and `bounds.max.y`
 * (the top surface). `collidersFromPropRecords` installs these same records as static bodies (D-723), so the
 * surface the player is placed on and the surface it lands on are the one record.
 */
function floor(
  id: string,
  zoneId: string,
  topY: number,
  footprint: { x: number; z: number } = { x: 40, z: 40 },
): Record<string, unknown> {
  return {
    id,
    zoneId,
    kind: "generic",
    semanticTag: "floor",
    bounds: {
      min: { x: -footprint.x / 2, y: topY - 0.2, z: -footprint.z / 2 },
      max: { x: footprint.x / 2, y: topY, z: footprint.z / 2 },
    },
  };
}

/**
 * The north entrance as the pack shapes it: a 0.2 m slab under the whole zone, the `fresh_session` door spawn
 * at plan `(0, -6)` facing yaw 0, and a wall that must never be mistaken for a floor.
 */
function northEntrance(): { zoneRecord: Record<string, unknown>; propRecords: Record<string, unknown>[] } {
  return {
    zoneRecord: zone("zone.north_entrance", [
      spawnPoint("northdoors_fresh_entry", 0, -6, "fresh_session", 0),
      spawnPoint("northdoors_busted_return", 0, -4, "after_busted", 0),
    ]),
    propRecords: [
      floor("prop.floor.NW_station_002_p00", "zone.north_entrance", 0.2),
      {
        id: "prop.wall.north_01",
        zoneId: "zone.north_entrance",
        kind: "generic",
        semanticTag: "wall",
        // Tall and standing across the plan point: if `semanticTag` ever stopped deciding, this record's
        // top (3.4) would show up in the height and the test would notice.
        bounds: { min: { x: -12, y: 0.2, z: -8 }, max: { x: 12, y: 3.4, z: -5 } },
      },
    ],
  };
}

describe("spawnPlacementFor — which spawn decides (PLY-008 / D-770)", () => {
  it("places at the fresh_session spawn's x and z, ignoring its authored y", () => {
    const pack = northEntrance();

    const placement = placeFor(pack);

    expect(placement.applied).toBe(true);
    expect(placement.source).toBe("fresh_session");
    expect(placement.zoneId).toBe("zone.north_entrance");
    expect(placement.spawnId).toBe("northdoors_fresh_entry");
    // Reading the plan z wrong — the after_busted point's −4, say — would put the player inside the north
    // wall, so both plan coordinates are asserted exactly rather than to a tolerance.
    expect(placement.x).toBe(0);
    expect(placement.z).toBe(-6);
    // The authored y this fixture carries is 0, so a placement that took the record's height instead of the
    // slab's would answer 0 — the falsifier for rule 1 rather than a comment about it.
    expect(placement.y).not.toBe(0);
    expect(placement.y).not.toBe(0.2);
    expect(placement.reasons).toEqual([]);
  });

  it("labels the spawn by its authored `name`, the field content's schema actually authors", () => {
    // `zone.schema.json` requires `name` on a spawn point and sets `additionalProperties: false`, so `name` is
    // the only label a shipped record can carry. A reader that looked for `id` would print "(unnamed spawn)"
    // against the real pack while every shorthand fixture here still looked right — so this case feeds the
    // shipped shape, `tags` included, rather than the local helper's.
    const zoneRecord = {
      schemaVersion: 1,
      id: "zone.north_entrance",
      kind: "zone",
      spawnPoints: [
        {
          name: "north_doors",
          position: { x: 0, y: 0, z: -6 },
          yawRadians: 0,
          use: "fresh_session",
          tags: ["arrival", "boot"],
        },
      ],
    };

    const placement = placeFor({ zoneRecord, propRecords: [] });

    expect(placement.spawnId).toBe("north_doors");
    expect(describeSpawnPlacement(placement)).toContain("zone.north_entrance north_doors");
  });

  it("takes a spawn's authored y for nothing: the same zone with a buried authored y places identically", () => {
    const authored = northEntrance();
    const moved = northEntrance();
    const entry = (moved.zoneRecord.spawnPoints as Record<string, unknown>[])[0]!;
    (entry.position as Record<string, unknown>).y = -99;

    const a = placeFor(authored);
    const b = placeFor(moved);

    expect(b.y).toBe(a.y);
    expect(b.z).toBe(a.z);
  });

  it("skips an after_busted spawn even when it comes first, and takes the fresh_session point", () => {
    const zoneRecord = zone("zone.auditorium_carpentry", [
      spawnPoint("auditorium_saved", 2, 3, "after_busted"),
      spawnPoint("auditorium_fresh", -4, -9, "fresh_session"),
    ]);

    const placement = placeFor({
      zoneRecord,
      propRecords: [floor("prop.floor.auditorium", "zone.auditorium_carpentry", 0)],
    });

    expect(placement.source).toBe("fresh_session");
    expect(placement.spawnId).toBe("auditorium_fresh");
    expect(placement.x).toBe(-4);
    expect(placement.z).toBe(-9);
  });

  it("falls back to the first usable authored spawn when the zone carries no fresh_session point", () => {
    const zoneRecord = zone("zone.hallway_north_1", [spawnPoint("hallway_first", 1.5, 5, "something_else")]);

    const placement = placeFor({
      zoneRecord,
      propRecords: [floor("prop.floor.hallway", "zone.hallway_north_1", 0)],
    });

    expect(placement.source).toBe("first_spawn_point");
    expect(placement.spawnId).toBe("hallway_first");
    expect(placement.applied).toBe(true);
    // D-770's fall-through has to be readable off the overlay, not inferred from a position.
    expect(placement.reasons.join("; ")).toContain("no fresh_session spawn point in zone.hallway_north_1");
  });

  it("drops a spawn whose position is unusable rather than defaulting it to the origin", () => {
    const zoneRecord = zone("zone.southeast_stairwell", [
      { id: "broken_spawn", position: { x: 0, y: 0, z: "seven" }, use: "fresh_session" },
      spawnPoint("stairwell_next", 3, 7, "checkpoint"),
    ]);

    const placement = placeFor({
      zoneRecord,
      propRecords: [floor("prop.floor.stairwell", "zone.southeast_stairwell", 0)],
    });

    // An author who typed "seven" did not ask for (0,0), and (0,0) is exactly what this packet stops being.
    expect(placement.spawnId).toBe("stairwell_next");
    expect(placement.x).toBe(3);
    expect(placement.z).toBe(7);
  });

  it("survives a malformed spawnPoints field instead of throwing", () => {
    const placement = placeFor({
      zoneRecord: zone("zone.malformed", "not-a-list" as unknown as Record<string, unknown>[]),
      propRecords: [],
    });

    expect(placement.source).toBe("no_spawn");
    expect(placement.applied).toBe(true);
  });

  it("reads the authored yaw, and defaults a spawn without one to identity", () => {
    const turned = zone("zone.turned", [spawnPoint("turned_spawn", 1, 2, "fresh_session", 0.5)]);
    const unturned = zone("zone.unturned", [
      { id: "unturned_spawn", position: { x: 1, y: 0, z: 2 }, use: "fresh_session" },
    ]);

    expect(placeFor({ zoneRecord: turned, propRecords: [] }).yawRadians).toBe(0.5);
    expect(placeFor({ zoneRecord: unturned, propRecords: [] }).yawRadians).toBe(0);
  });

  it("falls back to the standable default at plan (0,0) when nothing on the zone is usable", () => {
    const placement = placeFor({
      zoneRecord: zone("zone.elevators_north", [
        { id: "only_spawn", position: { x: 1, y: 0 }, use: "fresh_session" },
      ]),
      propRecords: [floor("prop.floor.elevators", "zone.elevators_north", 0.2)],
    });

    expect(placement.source).toBe("no_spawn");
    expect(placement.spawnId).toBeNull();
    expect(placement.x).toBe(0);
    expect(placement.z).toBe(0);
    // The one adjudication in this module: D-770 says the no-spawn pose "is the identity", which read
    // literally means a capsule centre at y 0 — 0.95 m inside the slab, where the ground snap would keep it.
    // "Identity" is therefore the rotation and the plan point; the centre keeps `createCharacter`'s offset.
    expect(placement.y).toBeCloseTo(0.2 + CAPSULE.halfHeight + CAPSULE.radius, 12);
    expect(placement.yawRadians).toBe(0);
    expect(placement.applied).toBe(true);
    expect(placement.reasons.join("; ")).toContain("standable default at identity yaw");
  });

  it("applies nothing when the pack resolved no boot zone at all", () => {
    const placement = placeFor({ zoneRecord: undefined, propRecords: [] });

    // A labelled fallback boot has no authored spawn to consume, and teleporting the capsule to a pose no
    // record asked for is the accident this packet exists to stop. `boot()` reads this flag.
    expect(placement.applied).toBe(false);
    expect(placement.source).toBe("no_zone");
    expect(placement.zoneId).toBeNull();
    expect(placement.reasons).toHaveLength(1);
  });
});

describe("spawnPlacementFor — the height of the capsule centre (PLY-008 D3/D4)", () => {
  /**
   * The formula asserted as arithmetic at several heights, so it cannot pass by remembering the one number
   * the north entrance happens to produce.
   */
  it.each([
    { topY: 0, centre: CAPSULE.halfHeight + CAPSULE.radius },
    { topY: 0.2, centre: 1.15 },
    { topY: 4.5, centre: CAPSULE.halfHeight + CAPSULE.radius + 4.5 },
    { topY: -1.25, centre: CAPSULE.halfHeight + CAPSULE.radius - 1.25 },
  ])("puts the centre at slab top $topY plus halfHeight plus radius", ({ topY, centre }) => {
    const placement = placeFor({
      zoneRecord: zone("zone.tall", [spawnPoint("s", 0, 0, "fresh_session")]),
      propRecords: [floor("prop.floor.tall", "zone.tall", topY)],
      capsule: CAPSULE,
    });

    expect(placement.floorTopY).toBe(topY);
    expect(placement.y).toBeCloseTo(centre, 12);
  });

  it("is a formula, not a memorised total: a different capsule moves the centre", () => {
    const shared = {
      zoneRecord: zone("zone.tall", [spawnPoint("s", 0, 0, "fresh_session")]),
      propRecords: [floor("prop.floor.tall", "zone.tall", 0.2)],
    };

    const placement = placeFor({ ...shared, capsule: { halfHeight: 0.6, radius: 0.5 } });

    expect(placement.y).toBeCloseTo(0.2 + 0.6 + 0.5, 12);
    expect(placement.y).not.toBe(1.15);
  });

  it("answers the north entrance's own numbers: a 0.2 m slab puts the centre at 1.15", () => {
    const placement = placeFor(northEntrance());

    expect(placement.floorPropId).toBe("prop.floor.NW_station_002_p00");
    expect(placement.floorTopY).toBe(0.2);
    expect(placement.y).toBeCloseTo(1.15, 12);
  });

  it("moves when Content moves the slab: the same zone one metre higher", () => {
    const pack = northEntrance();
    const slab = pack.propRecords[0]!;
    const bounds = slab.bounds as { min: { y: number }; max: { y: number } };
    bounds.min.y += 1;
    bounds.max.y += 1;

    expect(placeFor(pack).y).toBeCloseTo(2.15, 12);
  });

  it("takes the slab the spawn actually stands on: the highest top under the point", () => {
    const zoneRecord = zone("zone.stack", [spawnPoint("s", 0, 0, "fresh_session")]);

    const placement = placeFor({
      zoneRecord,
      propRecords: [floor("prop.floor.lower", "zone.stack", 0), floor("prop.floor.upper", "zone.stack", 3.2)],
    });

    expect(placement.floorPropId).toBe("prop.floor.upper");
    expect(placement.floorTopY).toBe(3.2);
  });

  it("refuses a floor authored into another zone even when it covers the point geometrically", () => {
    // The pack's slabs are large and its zones adjacent, so geometry alone would let the north entrance borrow
    // a corridor's height and hang the player over a floor it can see. D-770 writes `floorTopOf(zone)`.
    const placement = placeFor({
      zoneRecord: zone("zone.north_entrance", [spawnPoint("s", 0, -6, "fresh_session")]),
      propRecords: [floor("prop.floor.hallway_north_1_a", "zone.hallway_north_1", 4.1)],
    });

    expect(placement.floorPropId).toBeNull();
    expect(placement.floorTopY).toBe(0);
    expect(placement.reasons.join("; ")).toContain("no floor record is authored in zone.north_entrance");
  });

  it("falls back to the zone's highest slab when the spawn sits outside every slab, and says so", () => {
    const placement = placeFor({
      zoneRecord: zone("zone.wide", [spawnPoint("s", 60, 60, "fresh_session")]),
      propRecords: [floor("prop.floor.wide_a", "zone.wide", 0), floor("prop.floor.wide_b", "zone.wide", 0.2)],
    });

    expect(placement.floorPropId).toBe("prop.floor.wide_b");
    expect(placement.floorTopY).toBe(0.2);
    expect(placement.reasons.join("; ")).toContain(
      "no floor in zone.wide covers the spawn plan (60, 60)",
    );
  });

  it("treats a spawn on a slab's edge as standing on that slab", () => {
    const placement = placeFor({
      zoneRecord: zone("zone.edge", [spawnPoint("s", 20, 20, "fresh_session")]),
      propRecords: [floor("prop.floor.edge", "zone.edge", 0.2)],
    });

    expect(placement.floorPropId).toBe("prop.floor.edge");
    expect(placement.reasons).toEqual([]);
  });

  it("uses the y datum 0 when the zone authors no floor record, and says so", () => {
    const placement = placeFor({
      zoneRecord: zone("zone.bare", [spawnPoint("s", 0, 0, "fresh_session")]),
      propRecords: [],
    });

    expect(placement.floorPropId).toBeNull();
    expect(placement.floorTopY).toBe(0);
    expect(placement.y).toBeCloseTo(CAPSULE.halfHeight + CAPSULE.radius, 12);
    expect(placement.reasons.join("; ")).toContain("the y datum is 0");
  });

  it("skips a malformed floor record instead of trusting its bounds", () => {
    const placement = placeFor({
      zoneRecord: zone("zone.bad", [spawnPoint("s", 0, 0, "fresh_session")]),
      propRecords: [
        { id: "prop.floor.bad", zoneId: "zone.bad", semanticTag: "floor", bounds: { min: 0, max: 1 } },
        floor("prop.floor.good", "zone.bad", 0.2),
      ],
    });

    // Unlike `collidersFromPropRecords`, which throws because the pack gate should have caught a bounds-less
    // blockable record, this is a placement opinion: a bad floor costs the line a candidate, not the boot.
    expect(placement.floorPropId).toBe("prop.floor.good");
  });

  it("counts a record only when it is tagged floor: the same box as a wall decides nothing", () => {
    const slab = floor("prop.deck.north", "zone.north_entrance", 0.2);
    const asWall = { ...slab, semanticTag: "wall" };

    expect(placeFor({ ...northEntrance(), propRecords: [asWall] }).floorPropId).toBeNull();
  });
});

describe("the transform handed to physics, and the line printed for it", () => {
  it("quaternionFromYaw keeps yaw 0 the identity rather than a sin/cos pair that only looks like it", () => {
    expect(quaternionFromYaw(0)).toEqual<Quaternion>({ x: 0, y: 0, z: 0, w: 1 });
  });

  it("quaternionFromYaw turns about +Y only, at the half-angle", () => {
    const yaw = 1.2;

    const q = quaternionFromYaw(yaw);

    expect(q.x).toBe(0);
    expect(q.z).toBe(0);
    expect(q.y).toBeCloseTo(Math.sin(yaw / 2), 12);
    expect(q.w).toBeCloseTo(Math.cos(yaw / 2), 12);
    expect(q.y ** 2 + q.w ** 2).toBeCloseTo(1, 12);
  });

  it("sends exactly the pose the placement decided, and no tilt a spawn point never authored", () => {
    const yaw = 0.5;
    const placement = placeFor({
      zoneRecord: zone("zone.yawed", [spawnPoint("s", 3, -2, "fresh_session", yaw)]),
      propRecords: [floor("prop.floor.yawed", "zone.yawed", 0.2)],
      capsule: CAPSULE,
    });

    expect(placement.transform.position).toEqual({ x: 3, y: placement.y, z: -2 });
    expect(placement.transform.rotation).toEqual(quaternionFromYaw(yaw));
    // `zone.schema.json` authors no pitch or roll, so a non-zero x/z would mean this module invented one.
    expect(placement.transform.rotation.x).toBe(0);
    expect(placement.transform.rotation.z).toBe(0);
  });

  it("names the zone, spawn and floor on the report line for a north-door first run", () => {
    const placement: SpawnPlacement = placeFor(northEntrance());

    const line = describeSpawnPlacement(placement);

    expect(line).toContain("zone.north_entrance");
    expect(line).toContain("northdoors_fresh_entry");
    expect(line).toContain("(0, 1.15, -6)");
    expect(line).toContain("the zone's fresh_session spawn");
    expect(line).toContain("floor prop.floor.NW_station_002_p00 top 0.2");
    // Nothing was rejected, so nothing is appended: reasons only ever trail a reason.
    expect(line).not.toContain("— —");
  });

  it("prints D-770's footnote shape when the zone authors no usable spawn", () => {
    const placement = placeFor({
      zoneRecord: zone("zone.crowd_stage", []),
      propRecords: [floor("prop.floor.crowd", "zone.crowd_stage", 0)],
    });

    const line = describeSpawnPlacement(placement);

    expect(line).toContain("none in zone.crowd_stage");
    expect(line).toContain("standable default at identity");
    expect(line).toContain("standable default at identity yaw");
  });

  it("says what the capsule kept when nothing was applied", () => {
    const line = describeSpawnPlacement(placeFor({ zoneRecord: undefined, propRecords: [] }));

    expect(line).toContain("no boot zone resolved");
    expect(line).toContain("the capsule keeps the pose createCharacter gave it");
  });
});
