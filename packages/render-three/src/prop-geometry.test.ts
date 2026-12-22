import { describe, expect, it, vi } from "vitest";
import {
  Box3,
  type BoxGeometry,
  Group,
  Mesh,
  type MeshStandardMaterial,
  Vector3,
  type BufferGeometry,
} from "three";

import type { ZoneId } from "@rbr2/shared";

import {
  buildPropGeometry,
  GENERIC_TAG,
  groupPropRecordsByZone,
  MODELLED_SEMANTIC_TAGS,
  parseZonePropRecord,
  partOffsets,
  partsForTag,
  partStaysInBounds,
  PRO_GEOMETRY_GRAMMAR,
  PROPART_COUNT_BY_TAG,
  STAIR_TREAD_COUNT,
  UNSHIPPED_SCHEMA_TAGS,
  ZonePropGeometrySource,
  zonePropStubBuilder,
  type ModelledSemanticTag,
  type PropGeometryBatch,
} from "./prop-geometry";
import { PROP_MATERIAL_STYLE, PROP_PALETTE, PropMaterialCache } from "./prop-palette";
import { applyZoneWeight, ZoneRoots } from "./zone-roots";
import { countRenderables, disposeSubtree, ResourceLedger } from "./resources";

/**
 * A record in the shape the content pack actually uses: world-space `bounds` AABB, a ground
 * `position` anchor, and `orientation.yawRadians`. Defaults are a wall lying along x.
 */
function propRecord(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    id: "prop.test.1",
    zoneId: "zone.a",
    kind: "blockable",
    semanticTag: "wall",
    position: { x: 0, y: 0, z: 0 },
    bounds: { min: { x: -1, y: 0, z: -0.1 }, max: { x: 1, y: 3, z: 0.1 } },
    orientation: { yawRadians: 0 },
    ...overrides,
  };
}

function recordBounds(record: Record<string, unknown>): Box3 {
  const { min, max } = record.bounds as { min: Vector3; max: Vector3 };
  return new Box3(new Vector3(min.x, min.y, min.z), new Vector3(max.x, max.y, max.z));
}

function meshesOf(root: Group): Mesh[] {
  const found: Mesh[] = [];
  root.traverse((object) => {
    if (object instanceof Mesh) found.push(object);
  });
  return found;
}

/**
 * The distinct geometries a subtree references.
 *
 * The batch's cache is private on purpose; this is what the tests can see of it, and it is the
 * number that matters — a part that ended up sharing a box is a box the GPU only holds once.
 */
function geometriesOf(root: Group): BufferGeometry[] {
  return [...new Set(meshesOf(root).map((mesh) => mesh.geometry))];
}

/** The distinct materials a subtree references, for the same reason. */
function materialsOf(root: Group): MeshStandardMaterial[] {
  return [...new Set(meshesOf(root).map((mesh) => materialOf(mesh)))];
}

/** World-space AABB of one node, after the graph's matrices have been resolved. */
function worldBox(root: Group, name: string): Box3 {
  root.updateMatrixWorld(true);
  const node = root.getObjectByName(name);
  if (!node) throw new Error(`expected a node named ${name}`);
  return new Box3().setFromObject(node);
}

function materialOf(mesh: Mesh): MeshStandardMaterial {
  return mesh.material as MeshStandardMaterial;
}

function meshOf(root: Group, name: string): Mesh {
  const node = root.getObjectByName(name);
  if (!(node instanceof Mesh)) throw new Error(`expected a mesh named ${name}`);
  return node;
}

function firstMesh(root: Group): Mesh {
  const [mesh] = meshesOf(root);
  if (!mesh) throw new Error("expected at least one mesh");
  return mesh;
}

/** Three aspect ratios every tag is checked against: thin along x, thin along z, and a cube. */
function extentsFor(tag: ModelledSemanticTag | string): Record<string, unknown>[] {
  return [
    propRecord({ semanticTag: tag, bounds: { min: { x: -2, y: 0, z: -0.15 }, max: { x: 2, y: 3, z: 0.15 } } }),
    propRecord({ semanticTag: tag, bounds: { min: { x: -0.15, y: 0, z: -2 }, max: { x: 0.15, y: 3, z: 2 } } }),
    propRecord({ semanticTag: tag, bounds: { min: { x: -0.4, y: 0, z: -0.4 }, max: { x: 0.4, y: 2.2, z: 0.4 } } }),
  ];
}

describe("parseZonePropRecord", () => {
  it("reads a shipped-shaped record", () => {
    const parsed = parseZonePropRecord(propRecord({ semanticTag: "locker", id: "prop.locker.1" }));
    if (!parsed.ok) throw new Error("expected the record to parse");
    expect(parsed.record.id).toBe("prop.locker.1");
    expect(parsed.record.zoneId).toBe("zone.a");
    expect(parsed.record.semanticTag).toBe("locker");
    expect(parsed.record.yawRadians).toBe(0);
    expect(parsed.record.unknownTag).toBe(false);
    expect(parsed.record.isTrigger).toBe(false);
  });

  it("reads both yaw spellings — the packet's nested one and the pack's top-level one", () => {
    const nested = parseZonePropRecord(propRecord({ orientation: { yawRadians: Math.PI / 2 } }));
    if (!nested.ok) throw new Error("expected the record to parse");
    expect(nested.record.yawRadians).toBeCloseTo(Math.PI / 2, 9);

    // `json/props/hallway_north_1.json` writes `prop.yawRadians` at the top level for its two
    // notice boards. Reading only the packet's spelling would drop both silently and the boards
    // would face into the wall.
    const topLevel = parseZonePropRecord(propRecord({ yawRadians: (3 * Math.PI) / 2 }));
    if (!topLevel.ok) throw new Error("expected the record to parse");
    expect(topLevel.record.yawRadians).toBeCloseTo((3 * Math.PI) / 2, 9);

    // A record that asks for no yaw stays at zero; neither spelling is invented.
    const none = parseZonePropRecord(
      propRecord({ orientation: { yawRadians: undefined }, yawRadians: undefined }),
    );
    if (!none.ok) throw new Error("expected the record to parse");
    expect(none.record.yawRadians).toBe(0);
  });

  it("refuses a record with no zone, because zone scoping is the whole point", () => {
    const parsed = parseZonePropRecord(propRecord({ zoneId: undefined }));
    if (parsed.ok) throw new Error("expected a refusal");
    expect(parsed.reason).toContain("zoneId");
  });

  it("refuses a record with no semanticTag, and reports empty and degenerate bounds", () => {
    expect(parseZonePropRecord(propRecord({ semanticTag: undefined }))).toMatchObject({ ok: false });
    const empty = parseZonePropRecord(
      propRecord({ bounds: { min: { x: 0, y: 0, z: 0 }, max: { x: 1, y: 0, z: 1 } } }),
    );
    if (empty.ok) throw new Error("expected empty bounds to be refused");
    expect(empty.reason).toContain("empty");
    const nan = parseZonePropRecord(
      propRecord({ bounds: { min: { x: Number.NaN, y: 0, z: 0 }, max: { x: 1, y: 2, z: 1 } } }),
    );
    if (nan.ok) throw new Error("expected a non-finite min to be refused");
    expect(nan.reason).toContain("finite");
  });

  it("falls back to the bounds centre when a record has no usable anchor", () => {
    const parsed = parseZonePropRecord(propRecord({ position: undefined }));
    if (!parsed.ok) throw new Error("expected the record to parse");
    expect(parsed.record.position).toEqual({ x: 0, y: 1.5, z: 0 });
  });

  it("flags unmodelled tags and trigger kinds instead of failing on them", () => {
    const odd = parseZonePropRecord(propRecord({ semanticTag: "potted_petunia" }));
    if (!odd.ok) throw new Error("an unmodelled tag is a fallback, not a rejection");
    expect(odd.record.unknownTag).toBe(true);
    const trigger = parseZonePropRecord(propRecord({ kind: "trigger" }));
    if (!trigger.ok) throw new Error("expected the record to parse");
    expect(trigger.record.isTrigger).toBe(true);
  });
});

describe("groupPropRecordsByZone", () => {
  it("buckets by zoneId in pack order and drops records with no zone", () => {
    const groups = groupPropRecordsByZone([
      propRecord({ id: "a1", zoneId: "zone.a" }),
      propRecord({ id: "b1", zoneId: "zone.b" }),
      propRecord({ id: "a2", zoneId: "zone.a" }),
      propRecord({ id: "nope", zoneId: undefined }),
    ]);
    expect([...groups.keys()]).toEqual(["zone.a", "zone.b"]);
    expect((groups.get("zone.a") ?? []).map((r) => (r as { id: string }).id)).toEqual(["a1", "a2"]);
  });
});

describe("part offsets", () => {
  it("treats an omitted offset as centred", () => {
    expect(partOffsets({ name: "body", color: 0, sx: 1, sy: 1, sz: 1 })).toEqual({ dx: 0, dy: 0, dz: 0 });
    expect(partOffsets({ name: "body", color: 0, dx: 0.5, sx: 1, sy: 1, sz: 1 })).toEqual({ dx: 0.5, dy: 0, dz: 0 });
  });

  it("reads a part with no offsets written as inside the record's bounds", () => {
    // The bug this pins: several grammar entries build their offsets by spreading a helper that
    // knows only one or two axes. The missing key read as `undefined`, compared as NaN, and failed
    // the bounds check — 35 of the real pack's 143 parts were being dropped for that reason.
    const extent = { fx: 2, fy: 3, fz: 1.8, thinX: false, along: 2, thick: 1.8 };
    expect(partStaysInBounds({ name: "body", color: 0, sx: 1, sy: 1, sz: 1 }, extent)).toBe(true);
    expect(partStaysInBounds({ name: "body", color: 0, dx: 0.9, sx: 1, sy: 1, sz: 1 }, extent)).toBe(false);
  });

  it("drops no part of the shipped grammar, at any aspect ratio", () => {
    const dropped: string[] = [];
    for (const tag of MODELLED_SEMANTIC_TAGS) {
      for (const record of extentsFor(tag)) {
        const batch = buildPropGeometry([record]);
        if (batch.report.outOfBounds.length > 0) {
          dropped.push(`${tag}: ${JSON.stringify(batch.report.outOfBounds)}`);
        }
        batch.dispose();
      }
    }
    expect(dropped).toEqual([]);
  });
});

describe("partsForTag", () => {
  it("produces exactly the part count the budget arithmetic is pinned to", () => {
    for (const tag of MODELLED_SEMANTIC_TAGS) {
      for (const record of extentsFor(tag)) {
        const parsed = parseZonePropRecord(record);
        if (!parsed.ok) throw new Error("test fixture should parse");
        expect(partsForTag(parsed.record).length, `${tag} part count`).toBe(PROPART_COUNT_BY_TAG[tag]);
      }
    }
    expect(PROPART_COUNT_BY_TAG[GENERIC_TAG]).toBe(1);
    // The prose grammar and the count table describe the same set of tags.
    expect(Object.keys(PRO_GEOMETRY_GRAMMAR).sort()).toEqual(Object.keys(PROPART_COUNT_BY_TAG).sort());
  });

  it("keeps every part of every modelled tag inside the record's bounds", () => {
    for (const tag of MODELLED_SEMANTIC_TAGS) {
      for (const record of extentsFor(tag)) {
        const batch = buildPropGeometry([record]);
        const bounds = recordBounds(record);
        for (const mesh of meshesOf(batch.root)) {
          const box = worldBox(batch.root, mesh.name);
          // 1e-6 of tolerance for float multiplication in the grammar's proportions.
          expect(box.min.x, `${tag} ${mesh.name}`).toBeGreaterThanOrEqual(bounds.min.x - 1e-6);
          expect(box.min.y).toBeGreaterThanOrEqual(bounds.min.y - 1e-6);
          expect(box.min.z).toBeGreaterThanOrEqual(bounds.min.z - 1e-6);
          expect(box.max.x).toBeLessThanOrEqual(bounds.max.x + 1e-6);
          expect(box.max.y).toBeLessThanOrEqual(bounds.max.y + 1e-6);
          expect(box.max.z).toBeLessThanOrEqual(bounds.max.z + 1e-6);
        }
        batch.dispose();
      }
    }
  });

  it("models only the tags it claims; the rest take the generic box and are reported", () => {
    expect([...MODELLED_SEMANTIC_TAGS]).toEqual([
      "wall",
      "floor",
      "door",
      "locker",
      "furniture",
      "sign",
      "equipment",
      "decoration",
      "stair",
    ]);
    // rail/glass/trigger/generic are schema tags with no modelled grammar of their own; a record
    // carrying one draws the generic box and appears in `report.unknownTags`.
    expect(UNSHIPPED_SCHEMA_TAGS).toEqual(["rail", "glass", "trigger", "generic"]);
    for (const tag of UNSHIPPED_SCHEMA_TAGS) {
      expect(MODELLED_SEMANTIC_TAGS).not.toContain(tag);
      const batch = buildPropGeometry([propRecord({ semanticTag: tag })]);
      expect(batch.report.parts).toBe(1);
      expect(batch.report.unknownTags).toEqual([tag]);
      batch.dispose();
    }
  });

  it("falls back to one generic box for an unmodelled tag", () => {
    const batch = buildPropGeometry([propRecord({ semanticTag: "fountain" })]);
    expect(batch.report.parts).toBe(1);
    expect(batch.report.unknownTags).toEqual(["fountain"]);
    const box = worldBox(batch.root, "prop.test.1:body");
    expect(box.max.x - box.min.x).toBeCloseTo(2, 6);
    expect(materialOf(firstMesh(batch.root)).color.getHex()).toBe(PROP_PALETTE.generic);
    batch.dispose();
  });

  it("gives each tag its own part names, which is what makes the stubs distinguishable", () => {
    const namesFor = (tag: ModelledSemanticTag): string[] => {
      const [record] = extentsFor(tag);
      const parsed = parseZonePropRecord(record);
      if (!parsed.ok) throw new Error("test fixture should parse");
      return partsForTag(parsed.record).map((part) => part.name);
    };
    expect(namesFor("wall")).toEqual(["body"]);
    expect(namesFor("floor")).toEqual(["slab", "skirt"]);
    expect(namesFor("door")).toEqual(["frame", "head", "leaf"]);
    expect(namesFor("locker")).toEqual(["carcass", "door-0", "door-1", "door-2", "vent", "plinth"]);
    expect(namesFor("furniture")).toEqual(["panel-a", "panel-b", "top", "apron"]);
    expect(namesFor("sign")).toEqual(["board", "backing"]);
    expect(namesFor("equipment")).toEqual(["housing", "bracket", "face"]);
    expect(namesFor("decoration")).toEqual(["body"]);
    expect(namesFor("stair")).toEqual(["tread-0", "tread-1", "tread-2", "tread-3"]);
  });

  it("stretches a wall along its wide axis whichever axis that is", () => {
    const alongX = buildPropGeometry([
      propRecord({ bounds: { min: { x: -4, y: 0, z: -0.1 }, max: { x: 4, y: 3, z: 0.1 } } }),
    ]);
    const alongZ = buildPropGeometry([
      propRecord({ bounds: { min: { x: -0.1, y: 0, z: -4 }, max: { x: 0.1, y: 3, z: 4 } } }),
    ]);
    const xPanel = meshOf(alongX.root, "prop.test.1:body").geometry as BoxGeometry;
    const zPanel = meshOf(alongZ.root, "prop.test.1:body").geometry as BoxGeometry;
    expect(xPanel.parameters.width).toBeGreaterThan(xPanel.parameters.depth);
    expect(zPanel.parameters.depth).toBeGreaterThan(zPanel.parameters.width);
    alongX.dispose();
    alongZ.dispose();
  });

  it("separates a door from a wall from a locker by colour as well as part count", () => {
    const wall = buildPropGeometry([propRecord({ semanticTag: "wall" })]);
    const door = buildPropGeometry([propRecord({ semanticTag: "door" })]);
    const locker = buildPropGeometry([propRecord({ semanticTag: "locker" })]);
    expect(materialOf(meshOf(wall.root, "prop.test.1:body")).color.getHex()).toBe(PROP_PALETTE.wall);
    expect(materialOf(meshOf(door.root, "prop.test.1:leaf")).color.getHex()).toBe(PROP_PALETTE.doorPanel);
    expect(materialOf(meshOf(door.root, "prop.test.1:frame")).color.getHex()).toBe(PROP_PALETTE.doorFrame);
    expect(materialOf(meshOf(locker.root, "prop.test.1:door-0")).color.getHex()).toBe(PROP_PALETTE.lockerDoor);
    expect(materialOf(meshOf(locker.root, "prop.test.1:carcass")).color.getHex()).toBe(PROP_PALETTE.locker);
    // Three records of identical bounds, three different part counts: the acceptance line is
    // "distinguishable placeholder shapes", not merely "a box per record".
    expect([wall.report.parts, door.report.parts, locker.report.parts]).toEqual([1, 3, 6]);
    wall.dispose();
    door.dispose();
    locker.dispose();
  });

  it("builds a stair as a fixed run of treads inside the record", () => {
    const batch = buildPropGeometry([
      propRecord({
        semanticTag: "stair",
        bounds: { min: { x: -0.5, y: 0, z: 0 }, max: { x: 0.5, y: 2.8, z: 3 } },
      }),
    ]);
    expect(batch.report.parts).toBe(STAIR_TREAD_COUNT);
    const tops: number[] = [];
    for (let index = 0; index < STAIR_TREAD_COUNT; index += 1) {
      const box = worldBox(batch.root, `prop.test.1:tread-${index}`);
      tops.push(box.max.y);
      expect(box.max.x - box.min.x).toBeCloseTo(1, 6);
    }
    // Monotonic rise, and the top tread lands on the record's own ceiling.
    expect(tops).toEqual([...tops].sort((a, b) => a - b));
    expect(tops[STAIR_TREAD_COUNT - 1]).toBeCloseTo(2.8, 6);
    batch.dispose();

    // The count is fixed, not derived from the rise: a mis-measured 40 m "stair" still spends four
    // draw calls, because the budget arithmetic reads PROPART_COUNT_BY_TAG.
    const tall = buildPropGeometry([
      propRecord({ semanticTag: "stair", bounds: { min: { x: -0.5, y: 0, z: 0 }, max: { x: 0.5, y: 40, z: 3 } } }),
    ]);
    expect(tall.report.parts).toBe(STAIR_TREAD_COUNT);
    expect(tall.report.outOfBounds).toEqual([]);
    tall.dispose();
  });
});

describe("buildPropGeometry", () => {
  it("reports the counts the budget check reads", () => {
    const batch = buildPropGeometry([
      propRecord({ id: "w1", semanticTag: "wall" }),
      propRecord({ id: "w2", semanticTag: "wall", position: { x: 5, y: 0, z: 0 } }),
      propRecord({ id: "d1", semanticTag: "door" }),
      propRecord({ id: "nope", semanticTag: "wall", zoneId: "" }),
    ]);
    expect(batch.report.zones).toBe(1);
    expect(batch.report.props).toBe(3);
    expect(batch.report.parts).toBe(1 + 1 + 3);
    // Two walls of identical extents share one BoxGeometry; the door's three parts are its own.
    expect(batch.report.geometries).toBe(4);
    expect(countRenderables(batch.root)).toBe(batch.report.parts);
    expect(batch.report.byTag).toEqual({ wall: 2, door: 1 });
    expect(batch.report.unplaceable).toEqual([{ id: "nope", reason: expect.stringContaining("zoneId") }]);
    batch.dispose();
  });

  it("names each part after the record and tags it with the tag it came from", () => {
    const batch = buildPropGeometry([propRecord({ id: "prop.locker.7", semanticTag: "locker" })]);
    const mesh = firstMesh(batch.root);
    expect(mesh.name).toBe("prop.locker.7:carcass");
    expect(mesh.userData.propRecordId).toBe("prop.locker.7");
    expect(mesh.userData.semanticTag).toBe("locker");
    batch.dispose();
  });

  it("places parts at the record's own coordinates under a root left at the origin", () => {
    const batch = buildPropGeometry([
      propRecord({
        semanticTag: "wall",
        position: { x: 12, y: 0, z: -7 },
        bounds: { min: { x: 11, y: 0, z: -7.1 }, max: { x: 13, y: 3, z: -6.9 } },
      }),
    ]);
    // The root stays at the origin: content coordinates are world coordinates (N1).
    expect(batch.root.position.toArray()).toEqual([0, 0, 0]);
    expect(batch.root.getObjectByName("prop:prop.test.1")?.position.toArray()).toEqual([12, 0, -7]);
    // The record's parts union to exactly its own AABB, so the union is asserted at the record
    // node rather than at one part.
    const placed = worldBox(batch.root, "prop:prop.test.1");
    expect(placed.min.x).toBeCloseTo(11, 6);
    expect(placed.max.x).toBeCloseTo(13, 6);
    expect(placed.min.z).toBeCloseTo(-7.1, 6);
    expect(placed.max.z).toBeCloseTo(-6.9, 6);
    expect(placed.min.y).toBeCloseTo(0, 6);
    expect(placed.max.y).toBeCloseTo(3, 6);
    batch.dispose();
  });

  it("rotates a yawed record about its own anchor and reports it", () => {
    const batch = buildPropGeometry([
      propRecord({
        id: "prop.sign.board",
        semanticTag: "sign",
        position: { x: 4, y: 0, z: 2 },
        bounds: { min: { x: 3, y: 0, z: 1.9 }, max: { x: 5, y: 2, z: 2.1 } },
        yawRadians: Math.PI / 2,
      }),
    ]);
    const node = batch.root.getObjectByName("prop:prop.sign.board");
    expect(node?.rotation.y).toBeCloseTo(Math.PI / 2, 6);
    // The anchor did not move: yaw is a spin in place, not a relocation.
    expect(node?.position.toArray()).toEqual([4, 0, 2]);
    const plate = worldBox(batch.root, "prop.sign.board:board");
    // A quarter turn later the board spans z and is thin in x.
    expect(plate.max.z - plate.min.z).toBeGreaterThan(1.5);
    expect(plate.max.x - plate.min.x).toBeLessThan(0.6);
    expect(batch.report.yawRequested).toEqual(["prop.sign.board"]);
    batch.dispose();
  });

  it("reports trigger records separately without hiding them", () => {
    const batch = buildPropGeometry([
      propRecord({ id: "trig.1", kind: "trigger", semanticTag: "wall" }),
      propRecord({ id: "solid.1", kind: "blockable", semanticTag: "wall" }),
    ]);
    expect(batch.report.triggers).toEqual(["trig.1"]);
    // Packet open question N3 is unresolved, so the trigger still draws; the report is what makes
    // that visible to a human instead of silently counting as furniture.
    expect(batch.report.props).toBe(2);
    batch.dispose();
  });

  it("builds nothing mountable for a zone with no usable records", () => {
    const batch = buildPropGeometry([]);
    expect(batch.report.zones).toBe(0);
    expect(batch.report.parts).toBe(0);
    expect(batch.root.children).toHaveLength(0);
    batch.dispose();
  });

  it("shares one BoxGeometry between parts of the same size and reports the cache size", () => {
    const batch = buildPropGeometry([
      propRecord({ id: "l1", semanticTag: "locker" }),
      propRecord({ id: "l2", semanticTag: "locker", position: { x: 9, y: 0, z: 0 } }),
    ]);
    // Twelve parts, but a locker is the same six boxes twice over: the cache is the difference
    // between 12 geometries and the handful the real pack needs (143 parts across 97 boxes).
    expect(batch.report.parts).toBe(12);
    expect(batch.report.geometries).toBeLessThan(batch.report.parts);
    expect(geometriesOf(batch.root)).toHaveLength(batch.report.geometries);
    expect(meshOf(batch.root, "l1:carcass").geometry).toBe(meshOf(batch.root, "l2:carcass").geometry);
    batch.dispose();

    // Different extents must not collide in the cache.
    const mixed = buildPropGeometry([
      propRecord({ id: "a", semanticTag: "wall" }),
      propRecord({
        id: "b",
        semanticTag: "wall",
        bounds: { min: { x: -8, y: 0, z: -0.1 }, max: { x: 8, y: 3, z: 0.1 } },
      }),
    ]);
    expect(mixed.report.geometries).toBe(2);
    expect(meshOf(mixed.root, "a:body").geometry).not.toBe(meshOf(mixed.root, "b:body").geometry);
    mixed.dispose();
  });

  it("frees every shared geometry and material exactly once when the zone streams out", () => {
    const batch = buildPropGeometry([
      propRecord({ id: "w1", semanticTag: "wall" }),
      propRecord({ id: "w2", semanticTag: "wall", position: { x: 5, y: 0, z: 0 } }),
      propRecord({ id: "l1", semanticTag: "locker" }),
    ]);
    // Spies are taken from what the subtree references, not from a private cache: two meshes
    // sharing a box must see exactly one dispose call, which is what a per-mesh sweep gets wrong.
    const geometrySpies = geometriesOf(batch.root).map((geometry) => vi.spyOn(geometry, "dispose"));
    const materialSpies = materialsOf(batch.root).map((material) => vi.spyOn(material, "dispose"));
    expect(geometrySpies).toHaveLength(batch.report.geometries);
    expect(materialSpies).toHaveLength(batch.report.materials);

    batch.dispose();

    expect(geometrySpies.filter((spy) => spy.mock.calls.length === 0)).toHaveLength(0);
    expect(materialSpies.filter((spy) => spy.mock.calls.length === 0)).toHaveLength(0);
    for (const spy of geometrySpies) expect(spy).toHaveBeenCalledTimes(1);
    for (const spy of materialSpies) expect(spy).toHaveBeenCalledTimes(1);
  });

  it("survives the renderer's own unload path, which sweeps meshes rather than the cache", () => {
    const batch = buildPropGeometry([
      propRecord({ id: "w1", semanticTag: "wall" }),
      propRecord({ id: "w2", semanticTag: "wall", position: { x: 5, y: 0, z: 0 } }),
    ]);
    const parent = new Group();
    parent.add(batch.root);
    const ledger = new ResourceLedger();
    const shared = meshOf(batch.root, "w1:body").geometry;
    expect(shared).toBe(meshOf(batch.root, "w2:body").geometry);
    const disposeSpy = vi.spyOn(shared, "dispose");
    // `ZoneRoots.unload` frees a content zone with `disposeSubtree`, which walks meshes — so a
    // shared box is disposed once per mesh using it. That is only safe because three's dispose is
    // idempotent and nothing in the prop path is ledger-adopted; this is the pin on that.
    disposeSubtree(batch.root, ledger);
    expect(disposeSpy.mock.calls.length).toBeGreaterThanOrEqual(1);
    expect(ledger.sharedCount).toBe(0);
    // ...and the batch's own dispose afterwards must not throw over resources already freed.
    expect(() => batch.dispose()).not.toThrow();
  });

  it("fades its materials with the zone weight, and only its own", () => {
    const mine = buildPropGeometry([propRecord({ id: "w1", semanticTag: "wall" })]);
    const theirs = buildPropGeometry([propRecord({ id: "w2", semanticTag: "wall" })]);
    applyZoneWeight(mine.root, 0.5);
    const faded = materialOf(firstMesh(mine.root));
    expect(faded.opacity).toBeCloseTo(0.5, 6);
    expect(faded.transparent).toBe(true);
    expect(faded.depthWrite).toBe(false);
    // Per-batch palettes are what make a cross-fade safe; a shared palette would leak this fade
    // into the neighbouring zone's walls.
    expect(materialOf(firstMesh(theirs.root)).opacity).toBe(1);
    applyZoneWeight(mine.root, 1);
    expect(faded.opacity).toBe(1);
    mine.dispose();
    theirs.dispose();
  });
});

describe("PropMaterialCache", () => {
  it("hands out one material per colour", () => {
    const cache = new PropMaterialCache();
    expect(cache.materialFor(PROP_PALETTE.wall)).toBe(cache.materialFor(PROP_PALETTE.wall));
    expect(cache.materialFor(PROP_PALETTE.wall)).not.toBe(cache.materialFor(PROP_PALETTE.floor));
    expect(cache.size).toBe(2);
    cache.dispose();
    expect(cache.size).toBe(0);
  });

  it("keeps every palette entry flat and unlit, per 06's cartoon direction", () => {
    const cache = new PropMaterialCache();
    for (const color of Object.values(PROP_PALETTE)) {
      const material = cache.materialFor(color);
      expect(material.metalness).toBe(PROP_MATERIAL_STYLE.metalness);
      expect(material.roughness).toBe(PROP_MATERIAL_STYLE.roughness);
      expect(material.metalness).toBe(0);
    }
    cache.dispose();
  });

  it("reuses one material across every part of a batch that shares a colour", () => {
    const batch = buildPropGeometry([
      propRecord({ id: "w1", semanticTag: "wall" }),
      propRecord({ id: "w2", semanticTag: "wall", position: { x: 9, y: 0, z: 0 } }),
    ]);
    // Two walls, one colour: two meshes, one material.
    expect(countRenderables(batch.root)).toBe(2);
    expect(new Set(meshesOf(batch.root).map((mesh) => materialOf(mesh))).size).toBe(1);
    expect(batch.report.materials).toBe(1);
    batch.dispose();
  });
});

describe("ZonePropGeometrySource", () => {
  const pack = [
    propRecord({ id: "a.wall", zoneId: "zone.a", semanticTag: "wall" }),
    propRecord({ id: "b.wall", zoneId: "zone.b", semanticTag: "wall" }),
    propRecord({ id: "a.locker", zoneId: "zone.a", semanticTag: "locker" }),
  ];

  it("gives a zone only the records that name it", () => {
    const source = ZonePropGeometrySource.fromRecords(pack);
    expect(source.zoneIds).toEqual(["zone.a", "zone.b"]);
    const a = source.stubFor("zone.a");
    const b = source.stubFor("zone.b");
    if (!a || !b) throw new Error("both zones have records and should build");
    // Zone scoping is the defect this packet exists to fix: nothing from `zone.b` may appear
    // under `zone.a`'s root.
    const idsUnder = (root: Group): unknown[] => [
      ...new Set(meshesOf(root).map((mesh) => mesh.userData.propRecordId)),
    ];
    expect(idsUnder(a.root).sort()).toEqual(["a.locker", "a.wall"]);
    expect(idsUnder(b.root)).toEqual(["b.wall"]);
    source.dispose();
  });

  it("returns no stub for a zone the pack has no records for", () => {
    const source = ZonePropGeometrySource.fromRecords(pack);
    expect(source.stubFor("zone.empty")).toBeNull();
    expect(source.builtZoneIds).toEqual([]);
    expect(source.totalReport().zones).toBe(0);
    source.dispose();
  });

  it("warns and returns no stub when a zone's records are all unusable", () => {
    const warnings: string[] = [];
    const source = new ZonePropGeometrySource(
      new Map([["zone.bad", [propRecord({ id: "bad.1", zoneId: "zone.bad", bounds: undefined })]]]),
      (message) => warnings.push(message),
    );
    expect(source.stubFor("zone.bad")).toBeNull();
    expect(warnings).toHaveLength(1);
    expect(warnings[0]).toContain("zone.bad");
    expect(warnings[0]).toContain("bounds");
    source.dispose();
  });

  it("builds a zone once and sums the reports of the zones built so far", () => {
    const source = ZonePropGeometrySource.fromRecords(pack);
    const first = source.stubFor("zone.a");
    expect(source.stubFor("zone.a")).toBe(first);
    expect(source.builtZoneIds).toEqual(["zone.a"]);
    expect(source.totalReport().props).toBe(2);
    source.stubFor("zone.b");
    const total = source.totalReport();
    expect(total.zones).toBe(2);
    expect(total.props).toBe(3);
    expect(total.parts).toBe(1 + 6 + 1);
    expect(source.reportFor("zone.a")?.parts).toBe(7);
    expect(source.reportFor("zone.b")?.parts).toBe(1);
    source.dispose();
  });

  it("frees the zones it built, and rebuilds if asked again afterwards", () => {
    const source = ZonePropGeometrySource.fromRecords(pack);
    const built = source.stubFor("zone.a") as PropGeometryBatch | null;
    if (!built) throw new Error("zone.a has records");
    const [material] = materialsOf(built.root);
    if (!material) throw new Error("expected a material on the built zone");
    const disposeSpy = vi.spyOn(material, "dispose");
    source.dispose();
    expect(disposeSpy).toHaveBeenCalledTimes(1);
    expect(source.builtZoneIds).toEqual([]);
    // A stream-back-in after dispose must not hand back a disposed batch.
    expect(source.stubFor("zone.a")).not.toBe(built);
    source.dispose();
  });
});

describe("zonePropStubBuilder", () => {
  const pack = [
    propRecord({ id: "a.wall", zoneId: "zone.a", semanticTag: "wall" }),
    propRecord({ id: "b.door", zoneId: "zone.b", semanticTag: "door" }),
  ];

  it("builds a zone's stub from its own records and returns null for a zone with none", () => {
    const builder = zonePropStubBuilder(pack);
    const a = builder("zone.a");
    if (!a) throw new Error("zone.a has records");
    expect(countRenderables(a.root)).toBe(PROPART_COUNT_BY_TAG.wall);
    expect(builder("zone.c")).toBeNull();
    expect(builder.source.zoneIds).toEqual(["zone.a", "zone.b"]);
    builder.source.dispose();
  });

  it("falls back only when the pack has no zone to build at all", () => {
    const fallbackRoot = new Group();
    const fallbackFor = vi.fn(() => ({ name: "zone:stub:fallback", root: fallbackRoot }));
    const builder = zonePropStubBuilder(pack, { fallbackFor });

    expect(builder("zone.a")?.root).not.toBe(fallbackRoot);
    expect(fallbackFor).not.toHaveBeenCalled();

    const empty = zonePropStubBuilder([], { fallbackFor });
    expect(empty("zone.a")?.root).toBe(fallbackRoot);
    expect(fallbackFor).toHaveBeenCalledTimes(1);
    builder.source.dispose();
    empty.source.dispose();
  });

  it("does not fall back for a zone whose records exist but are unusable", () => {
    // Silently substituting a generic hallway for a zone content actually described is the bug
    // this guards: the defect would then look like "the pack has no props in it".
    const fallbackFor = vi.fn(() => ({ name: "zone:stub:fallback", root: new Group() }));
    const warnings: string[] = [];
    const builder = zonePropStubBuilder([propRecord({ id: "bad.1", zoneId: "zone.bad", bounds: undefined })], {
      fallbackFor,
      warn: (message) => warnings.push(message),
    });
    expect(builder("zone.bad")).toBeNull();
    expect(fallbackFor).not.toHaveBeenCalled();
    expect(warnings).toHaveLength(1);
    builder.source.dispose();
  });

  it("exposes the geometry report the boot line and the renderer stats read", () => {
    const builder = zonePropStubBuilder(pack);
    builder("zone.a");
    expect(builder.source.totalReport()).toMatchObject({ zones: 1, props: 1, parts: 1 });
    builder("zone.b");
    expect(builder.source.totalReport().parts).toBe(1 + PROPART_COUNT_BY_TAG.door);
    builder.source.dispose();
  });

  it("lands in `ZoneRoots.drawCalls()` — the number the draw-call budget actually reads", async () => {
    // Acceptance 6's third clause. `ZoneRoots.drawCalls()` is what `render-three.ts` hands the
    // `BudgetMonitor` every frame, so a prop part that never reached it would be geometry the ceiling
    // cannot see — 143 parts would be free, and the budget report would be fiction. Streaming the zone
    // out has to take the number back down too, or a player walking the map drifts the ceiling up one
    // zone at a time.
    const builder = zonePropStubBuilder([
      propRecord({ id: "a.wall", zoneId: "zone.a", semanticTag: "wall" }),
      propRecord({ id: "a.locker", zoneId: "zone.a", semanticTag: "locker" }),
    ]);
    const roots = new ZoneRoots(new Group(), builder, new ResourceLedger());
    await roots.setActiveZones([{ zoneId: "zone.a" as ZoneId, weight: 1 }]);
    expect(roots.activeIds()).toEqual(["zone.a"]);
    expect(roots.drawCalls()).toBe(PROPART_COUNT_BY_TAG.wall + PROPART_COUNT_BY_TAG.locker);
    await roots.setActiveZones([]);
    expect(roots.drawCalls()).toBe(0);
    builder.source.dispose();
  });

  it("releases built zones on dispose so a later request rebuilds", () => {
    const builder = zonePropStubBuilder(pack);
    const first = builder("zone.a");
    expect(builder("zone.a")).toBe(first);
    builder.source.dispose();
    expect(builder.source.builtZoneIds).toEqual([]);
    expect(builder("zone.a")).not.toBe(first);
    builder.source.dispose();
  });
});
