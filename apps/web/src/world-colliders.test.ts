/**
 * WRLD-001 unit: prop records → collider bodies, in `node`, with no DOM and no Rapier.
 *
 * The four things the packet says this mapping must never get wrong, each pinned directly:
 *  - the body sits at the **bounds centre**, not the record's `position` (the door record's anchor is
 *    `y 0` while its volume spans `y 0…2.6`, so placing the body at the anchor buries half of it);
 *  - half-extents are half the span, and the body id is the content id (D-734);
 *  - **the `semanticTag` decides, never `kind`** (D-724): a `kind: "stairwell"` set piece can be
 *    decoration while a `kind: "generic"` crate is a blocker;
 *  - a blockable tag with no usable `bounds` is a throw naming the record, not a silent skip.
 *
 * The real-Rapier consequences — a ray actually stopping, `QueryFilter` actually filtering — are the
 * integration project's (`test/prop-collider-physics.test.ts`), because a unit test here can only
 * prove a body was *requested*.
 */
import { describe, expect, it } from "vitest";
import type { RigidBodyDesc } from "@rbr2/shared";
import {
  BLOCKABLE_SEMANTIC_TAGS,
  collidersFromPropRecords,
  installPropColliders,
} from "./world-colliders";

/** A blockable wall record with tidy numbers: 2 × 2 × 2 centred on the origin's x/z, resting on y 0. */
function prop(
  id: string,
  overrides: Record<string, unknown> = {},
): Record<string, unknown> {
  return {
    id,
    semanticTag: "wall",
    position: { x: 0, y: 0, z: 0 },
    bounds: { min: { x: -1, y: 0, z: -1 }, max: { x: 1, y: 2, z: 1 } },
    ...overrides,
  };
}

/** The shipped north-entrance door, numbers and all (`json/props/north_entrance.json`). */
const SHIPPED_DOOR: Record<string, unknown> = {
  id: "prop.door.north_entrance_main",
  kind: "door",
  semanticTag: "door",
  zoneId: "zone.north_entrance",
  floor: 1,
  position: { x: 0, y: 0, z: -8 },
  yawRadians: 0,
  bounds: {
    min: { x: -1.6, y: 0, z: -8.2 },
    max: { x: 1.6, y: 2.6, z: -7.8 },
  },
  interactable: false,
};

/**
 * A world double that refuses a duplicate id the way Rapier does
 * (`rapier-physics.ts:717`), so {@link installPropColliders}'s remove-before-create ordering is a
 * requirement here rather than a style choice.
 */
class FakeWorld {
  readonly bodies = new Map<string, RigidBodyDesc>();
  readonly calls: string[] = [];
  readonly created: { readonly id: string; readonly desc: RigidBodyDesc }[] = [];

  removeBody(id: string): void {
    this.calls.push(`remove ${id}`);
    this.bodies.delete(id);
  }

  createBody(id: string, desc: RigidBodyDesc): void {
    this.calls.push(`create ${id}`);
    if (this.bodies.has(id)) {
      throw new Error(`FakeWorld: entity ${id} already has a body; removeBody() before re-creating it`);
    }
    this.bodies.set(id, desc);
    this.created.push({ id, desc });
  }
}

describe("collidersFromPropRecords — geometry", () => {
  it("builds one fixed cuboid per blockable record, in pack order, keyed by content id", () => {
    const plan = collidersFromPropRecords([prop("prop.wall.a"), prop("prop.wall.b")]);

    expect(plan.colliders.map((collider) => collider.id)).toEqual(["prop.wall.a", "prop.wall.b"]);
    expect(plan.skipped).toEqual([]);
    for (const collider of plan.colliders) {
      expect(collider.body.kind).toBe("fixed");
      expect(collider.body.collider.kind).toBe("cuboid");
    }
    // D-734: the id handed to `createBody` is the record's own — no second namespace to drift.
    expect(plan.colliders[1]?.id).toBe("prop.wall.b");
  });

  it("takes half-extents from the bounds span", () => {
    const [collider] = collidersFromPropRecords([prop("prop.wall.a")]).colliders;

    expect(collider?.body.collider).toEqual({
      kind: "cuboid",
      halfExtents: { x: 1, y: 1, z: 1 },
    });
  });

  it("places the body at the bounds centre, not at the record's ground anchor", () => {
    const [collider] = collidersFromPropRecords([SHIPPED_DOOR]).colliders;

    // The record's `position` is x 0 / y 0 / z -8; the volume spans y 0…2.6. A body at the anchor
    // would have its lower half inside the slab and its upper half missing above the lintel.
    expect(collider?.body.transform.position).toEqual({ x: 0, y: 1.3, z: -8 });
    const shape = collider?.body.collider;
    expect(shape?.kind).toBe("cuboid");
    if (shape?.kind !== "cuboid") throw new Error("expected a cuboid collider");
    // Compared per axis and approximately: the record's z span is `max - min` = -7.8 - (-8.2) =
    // 0.3999999999999997 in doubles, so the half-extent is 0.19999999999999973, not 0.2. The error is
    // ~3e-17 m — the arithmetic belongs to the record's own numbers, and `halfSpan` does no rounding
    // it should not do. Exact-equality here would be a test that only nice numbers can pass.
    expect(shape.halfExtents.x).toBeCloseTo(1.6, 12);
    expect(shape.halfExtents.y).toBeCloseTo(1.3, 12);
    expect(shape.halfExtents.z).toBeCloseTo(0.2, 12);
    // Spelled against the anchor rather than a literal, so the intent ("not `position`") survives a
    // record edit: this is the number a body must not use.
    const anchor = SHIPPED_DOOR.position as { x: number; y: number; z: number };
    expect(collider?.body.transform.position.y).not.toBe(anchor.y);
  });

  it("keeps colliders axis-aligned: yawRadians is read by the renderer and ignored here", () => {
    const [collider] =
      collidersFromPropRecords([prop("prop.shelf.rotated", { yawRadians: 1.5708 })]).colliders;

    // D-723's stated cost: a rotated bookshelf collides as its bounding box. If this ever becomes a
    // rotated collider, it is a deliberate decision, not a quiet addition.
    expect(collider?.body.transform.rotation).toEqual({ x: 0, y: 0, z: 0, w: 1 });
  });

  it("carries the record's semanticTag onto the body, which is what QueryFilter reads", () => {
    const [collider] = collidersFromPropRecords([SHIPPED_DOOR]).colliders;

    expect(collider?.body.semanticTag).toBe("door");
  });

  it("accepts a zero span on one axis — a slab-authored wall is still a wall", () => {
    const plan = collidersFromPropRecords([
      prop("prop.wall.thin", {
        bounds: { min: { x: 0, y: 0, z: -4 }, max: { x: 0, y: 3, z: 4 } },
      }),
    ]);

    expect(plan.colliders).toHaveLength(1);
    expect(plan.colliders[0]?.body.collider).toEqual({
      kind: "cuboid",
      halfExtents: { x: 0, y: 1.5, z: 4 },
    });
  });
});

describe("collidersFromPropRecords — the semanticTag decides, not the kind", () => {
  it("turns every blockable tag into a body", () => {
    const records = BLOCKABLE_SEMANTIC_TAGS.map((tag, index) =>
      prop(`prop.block.${tag}_${String(index)}`, { semanticTag: tag, kind: "generic" }),
    );

    const plan = collidersFromPropRecords(records);

    expect(plan.colliders).toHaveLength(BLOCKABLE_SEMANTIC_TAGS.length);
    expect(plan.skipped).toEqual([]);
    expect(plan.colliders.map((collider) => collider.body.semanticTag)).toEqual([
      ...BLOCKABLE_SEMANTIC_TAGS,
    ]);
  });

  it("creates no body for decoration, trigger or generic", () => {
    const plan = collidersFromPropRecords([
      prop("prop.decoration.poster", { semanticTag: "decoration" }),
      prop("prop.trigger.stairwell_b", { semanticTag: "trigger" }),
      prop("prop.unknown.mystery", { semanticTag: "generic" }),
    ]);

    expect(plan.colliders).toEqual([]);
    expect(plan.skipped).toEqual([
      "prop.decoration.poster",
      "prop.trigger.stairwell_b",
      "prop.unknown.mystery",
    ]);
  });

  it("reads the tag and never the kind: a stairwell can be paint, a crate can block", () => {
    // D-724's whole argument, as two records. `kind` is a modelling convenience free to mean whatever
    // a Content author needed it to mean last week; the tag is the physics contract.
    const setPiece = prop("prop.stairwell.scenic_b", {
      kind: "stairwell",
      semanticTag: "decoration",
    });
    const crate = prop("prop.generic.crate", { kind: "generic", semanticTag: "furniture" });

    const plan = collidersFromPropRecords([setPiece, crate]);

    expect(plan.skipped).toEqual(["prop.stairwell.scenic_b"]);
    expect(plan.colliders.map((collider) => collider.id)).toEqual(["prop.generic.crate"]);
  });

  it("skips a record with no tag rather than guessing one", () => {
    const untagged = prop("prop.wall.untagged");
    delete untagged.semanticTag;

    const plan = collidersFromPropRecords([untagged]);

    // `content:validate`'s schema pass reports the missing tag; inferring one from the id's `wall.`
    // segment or from `kind` is what produces an invisible wall (D-211).
    expect(plan.colliders).toEqual([]);
    expect(plan.skipped).toEqual(["prop.wall.untagged"]);
  });

  it("skips a tag outside the blockable set even when the record looks like a wall", () => {
    const plan = collidersFromPropRecords([
      prop("prop.wall.unadmitted", { semanticTag: "ceiling" }),
    ]);

    expect(plan.colliders).toEqual([]);
    expect(plan.skipped).toEqual(["prop.wall.unadmitted"]);
  });
});

describe("collidersFromPropRecords — a blocker with no extents is an error", () => {
  it("throws, naming the record, when a blockable tag has no bounds", () => {
    const wall = prop("prop.wall.measured");
    const bad = prop("prop.wall.unmeasured");
    delete bad.bounds;

    // Not a skip: `content:validate` refuses this pack (D-724), so arriving here means the gate was
    // bypassed, and silently dropping the record is how a designed wall goes missing.
    expect(() => collidersFromPropRecords([wall, bad])).toThrow(/prop\.wall\.unmeasured/);
    expect(() => collidersFromPropRecords([wall, bad])).toThrow(/bounds/);
  });

  it("throws for malformed or inverted bounds the same way", () => {
    const malformed = [
      prop("prop.wall.nomin", { bounds: { max: { x: 1, y: 1, z: 1 } } }),
      prop("prop.wall.strings", {
        bounds: { min: { x: "0", y: 0, z: 0 }, max: { x: 1, y: 1, z: 1 } },
      }),
      prop("prop.wall.nan", {
        bounds: { min: { x: Number.NaN, y: 0, z: 0 }, max: { x: 1, y: 1, z: 1 } },
      }),
      prop("prop.wall.inverted", { bounds: { min: { x: 2, y: 0, z: 0 }, max: { x: 1, y: 1, z: 1 } } }),
    ];

    for (const record of malformed) {
      const id = String(record.id).replace(/\./g, "\\.");
      expect(() => collidersFromPropRecords([record])).toThrow(new RegExp(id));
    }
  });

  it("lets a non-blocking record keep broken bounds, because it never needed them", () => {
    const plan = collidersFromPropRecords([
      prop("prop.decoration.flat_poster", { semanticTag: "decoration", bounds: undefined }),
    ]);

    // 05's `visual_only` props are a known population, and an out-of-zone decoration is
    // `content:validate`'s blockout rule's problem, not the collider mapping's.
    expect(plan.colliders).toEqual([]);
    expect(plan.skipped).toEqual(["prop.decoration.flat_poster"]);
  });

  it("throws for a record with no id, because D-734 has no fallback name", () => {
    const anonymous = prop("prop.wall.a");
    delete anonymous.id;

    expect(() => collidersFromPropRecords([anonymous])).toThrow(
      /prop record 0 declares no content id/,
    );
  });
});


describe("installPropColliders", () => {
  it("creates one body per planned collider and hands the plan back", () => {
    const world = new FakeWorld();
    const plan = collidersFromPropRecords([prop("prop.wall.a"), prop("prop.wall.b")]);

    const installed = installPropColliders(world, plan);

    expect(installed).toBe(plan);
    expect([...world.bodies.keys()]).toEqual(["prop.wall.a", "prop.wall.b"]);
    expect(world.bodies.get("prop.wall.a")?.semanticTag).toBe("wall");
  });

  it("is idempotent: installing the same pack twice leaves one body per prop", () => {
    const world = new FakeWorld();
    const plan = collidersFromPropRecords([SHIPPED_DOOR]);

    installPropColliders(world, plan);
    // Rapier refuses a duplicate id outright, so without remove-before-create the second install —
    // a zone change, or D-714's rebuild-on-context-loss — throws its way out of boot.
    installPropColliders(world, plan);

    expect(world.bodies.size).toBe(1);
    expect(world.created).toHaveLength(2);
    expect(world.calls).toEqual([
      "remove prop.door.north_entrance_main",
      "create prop.door.north_entrance_main",
      "remove prop.door.north_entrance_main",
      "create prop.door.north_entrance_main",
    ]);
  });

  it("leaves bodies the pack did not create alone", () => {
    const world = new FakeWorld();
    installPropColliders(world, collidersFromPropRecords([SHIPPED_DOOR]));
    // The player capsule is game-core's (`world.createCharacter`); a prop install must not sweep the
    // world clear the way a naive "reset then build" would.
    world.bodies.set("player", {
      kind: "dynamic",
      transform: { position: { x: 0, y: 0, z: 0 }, rotation: { x: 0, y: 0, z: 0, w: 1 } },
      collider: { kind: "capsule", halfHeight: 0.75, radius: 0.3 },
      semanticTag: "player",
    });

    installPropColliders(world, collidersFromPropRecords([prop("prop.wall.other")]));

    expect([...world.bodies.keys()]).toEqual([
      "prop.door.north_entrance_main",
      "player",
      "prop.wall.other",
    ]);
  });

  it("does nothing for a pack with nothing blockable in it", () => {
    const world = new FakeWorld();

    installPropColliders(
      world,
      collidersFromPropRecords([prop("prop.decoration.rug", { semanticTag: "decoration" })]),
    );

    expect(world.calls).toEqual([]);
    expect(world.bodies.size).toBe(0);
  });
});

