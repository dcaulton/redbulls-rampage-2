/**
 * Prop records → fixed collider bodies (WRLD-001, D-723, D-734).
 *
 * This is the composition-root half of "the world has colliders now": the record's `semanticTag`
 * decides whether it blocks (never `kind` — D-724), its `bounds` — absolute world AABBs, 05:255-258
 * — decide where and how big it is, and its content id *is* the body id (D-734), so a raycast hit
 * names the record an author wrote rather than a row in a mapping table.
 *
 * Three rules do all the work:
 *
 * 1. **Only a blockable tag becomes a body.** `wall, floor, stair, rail, door, locker, furniture,
 *    glass, sign, equipment` (D-723). `decoration` is paint, `trigger` belongs to a future
 *    trigger-volume list — the adapter would happily make it a Rapier sensor
 *    (`rapier-physics.ts:252`), which is exactly why it must not arrive through this list — and
 *    `generic` is unclassified, so nothing is inferred from it.
 * 2. **The body sits at the bounds centre, not at the record's `position`.** `position` is a ground
 *    anchor: `prop.door.north_entrance_main` is at `y 0` with bounds spanning `y 0…2.6`, so a body
 *    placed at the anchor is half buried in the slab and its top half is missing. This is the same
 *    rule `planPropEntities()` applies to the render box (`renderer-setup.ts`), and both have to
 *    agree or the overlay disagrees with what is on screen.
 * 3. **`yawRadians` is ignored.** Colliders are axis-aligned boxes in Wave 3; D-723 states that cost
 *    out loud. A rotated bookshelf collides as its bounding box, and a stair flight is one cuboid.
 *
 * A blockable record with no usable `bounds` is a **throw**, not a skip: D-724 puts that case on
 * `pnpm content:validate`, so reaching this code with one means the gate was bypassed, and quietly
 * dropping it is how a designed wall disappears between two commits.
 *
 * The module is pure — no DOM, no Rapier, no `@rbr2/content` — so it unit-tests in `node`, and only
 * {@link installPropColliders} touches a world.
 */
import type { EntityId, IPhysics, RigidBodyDesc, Vector3 } from "@rbr2/shared";

/**
 * D-723's blockable set, restated here on purpose.
 *
 * `tools/content-validate/src/prop-semantics.ts` is the pack gate's copy and `prop.schema.json` is
 * the data. Neither is importable from an app (the eslint boundary in `eslint.config.js` runs the
 * other way), and `packages/shared/**` — the one place both could read — is no-touch in this
 * packet. `test/content-physics-contract.test.ts` fails if the three ever disagree, which is what
 * makes the duplication safe to live with.
 */
export const BLOCKABLE_SEMANTIC_TAGS: readonly string[] = Object.freeze([
  "wall",
  "floor",
  "stair",
  "rail",
  "door",
  "locker",
  "furniture",
  "glass",
  "sign",
  "equipment",
]);

const BLOCKABLE: ReadonlySet<string> = new Set<string>(BLOCKABLE_SEMANTIC_TAGS);

/** An axis-aligned box is only useful to physics if it has extents in every axis. */
interface Extent {
  readonly min: Vector3;
  readonly max: Vector3;
}

/** One record that blocks, as the pair `IPhysics.createBody` wants. */
export interface PropCollider {
  /** The record's content id, which is the body id (D-734). */
  readonly id: EntityId;
  readonly body: RigidBodyDesc;
}

export interface PropColliderPlan {
  /** One fixed cuboid per blockable record, in pack order. */
  readonly colliders: readonly PropCollider[];
  /** Blockable-in-name-but-paint records (decoration / trigger / generic / untagged), in pack order. */
  readonly skipped: readonly string[];
}

const IDENTITY_ROTATION = { x: 0, y: 0, z: 0, w: 1 } as const;

/** A `{x, y, z}` of three finite numbers, or null. Mirrors `renderer-setup.ts`'s `vec3`. */
function vec3(value: unknown): Vector3 | null {
  if (typeof value !== "object" || value === null) return null;
  const { x, y, z } = value as { x?: unknown; y?: unknown; z?: unknown };
  if (typeof x !== "number" || typeof y !== "number" || typeof z !== "number") return null;
  if (!Number.isFinite(x) || !Number.isFinite(y) || !Number.isFinite(z)) return null;
  return { x, y, z };
}

/**
 * A record's `bounds` as a usable box, or null when they are absent, malformed or inverted.
 *
 * A zero span on one axis is kept: a wall authored as a slab is a legitimate thin collider, and
 * the pack gate already admits zero-volume slabs (`validate.ts`, `boxWithin`'s comment).
 */
function boundsOf(record: Record<string, unknown>): Extent | null {
  if (typeof record.bounds !== "object" || record.bounds === null) return null;
  const bounds = record.bounds as { min?: unknown; max?: unknown };
  const min = vec3(bounds.min);
  const max = vec3(bounds.max);
  if (min === null || max === null) return null;
  return min.x <= max.x && min.y <= max.y && min.z <= max.z ? { min, max } : null;
}

const halfSpan = (lo: number, hi: number): number => (hi - lo) / 2;
const centre = (lo: number, hi: number): number => (lo + hi) / 2;

/**
 * Prop records → the collider bodies they imply, without touching a physics world.
 *
 * Records are read in the order the pack holds them. The result carries the deliberately-skipped ids
 * as well as the bodies, because the debug line reports both numbers (`colliders: N of M props`) and
 * "N is small because most of this pack is decoration" has to be distinguishable from "N is small
 * because the mapping is broken".
 *
 * @throws when a record with a blockable `semanticTag` carries no usable `bounds`, naming the record.
 */
export function collidersFromPropRecords(
  contentProps: readonly Record<string, unknown>[],
): PropColliderPlan {
  const colliders: PropCollider[] = [];
  const skipped: string[] = [];

  contentProps.forEach((record, index) => {
    const id = record.id;
    if (typeof id !== "string" || id === "") {
      // D-734 has no fallback: a body created under a synthesised name could never be found by a
      // query result, a door system, or the author whose record it came from.
      throw new Error(
        `collidersFromPropRecords: prop record ${String(index)} declares no content id, ` +
          "so no body id exists for it (D-734)",
      );
    }

    const tag = record.semanticTag;
    if (typeof tag !== "string" || !BLOCKABLE.has(tag)) {
      // Includes the untagged and the unadmitted: `content:validate` reports those, and inferring a
      // blocker from `kind` is the mistake D-724 exists to prevent.
      skipped.push(id);
      return;
    }

    const box = boundsOf(record);
    if (box === null) {
      throw new Error(
        `collidersFromPropRecords: ${id} is tagged "${tag}", which blocks movement, but carries no ` +
          "usable bounds — a collider cannot be derived from nothing (D-204, D-724)",
      );
    }

    colliders.push({
      id: id as EntityId,
      body: {
        kind: "fixed",
        transform: {
          position: {
            x: centre(box.min.x, box.max.x),
            y: centre(box.min.y, box.max.y),
            z: centre(box.min.z, box.max.z),
          },
          rotation: IDENTITY_ROTATION,
        },
        collider: {
          kind: "cuboid",
          halfExtents: {
            x: halfSpan(box.min.x, box.max.x),
            y: halfSpan(box.min.y, box.max.y),
            z: halfSpan(box.min.z, box.max.z),
          },
        },
        semanticTag: tag,
      },
    });
  });

  return { colliders, skipped };
}

/**
 * Create every planned body, idempotently, and hand the plan back.
 *
 * `removeBody` runs before each `createBody` because Rapier refuses a duplicate id outright
 * (`rapier-physics.ts:717` — replacing the record instead would leave the first body simulating
 * forever), and the composition root is allowed to install the same pack twice: a zone change or a
 * D-714 renderer rebuild must not be the thing that turns boot into a thrown error. `MockPhysics`
 * overwrites silently, so the same call is harmless against the test double too.
 *
 * Nothing here removes bodies a *previous, different* pack created; unloading a zone's colliders is
 * the streaming packet's job, not a side effect of installing another zone's.
 */
export function installPropColliders(
  world: Pick<IPhysics, "createBody" | "removeBody">,
  plan: PropColliderPlan,
): PropColliderPlan {
  for (const collider of plan.colliders) {
    world.removeBody(collider.id);
    world.createBody(collider.id, collider.body);
  }
  return plan;
}
