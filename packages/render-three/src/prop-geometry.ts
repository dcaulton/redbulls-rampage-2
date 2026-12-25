/**
 * Content-driven zone prop geometry (WRLD-004).
 *
 * The defect this closes: WRLD-002 made prop records visible, but through
 * `apps/web`'s `planPropEntities`, which turns every record into one box the size of its
 * own AABB and hands it to the renderer as a global `RenderEntity`. A wall, a locker and
 * a fire extinguisher therefore looked identical, and none of them belonged to a zone —
 * they lived under `entityRoot` and ignored `setActiveZones` entirely.
 *
 * What this file builds instead, per zone: one `Group` (a `ZoneStub` root) holding, per
 * record, a child group whose position is the record's `position` and whose parts are
 * primitive meshes chosen by `semanticTag`. Everything is a `MeshStandardMaterial` over a
 * `BoxGeometry` — one shader program, no textures, so the WebGL2 fallback path (D-714) is
 * exercised with no asset pipeline, exactly as the hallway blockout does.
 *
 * Two rules the whole file is organised around:
 *
 *   - **Silhouette comes from `semanticTag`; only detail comes from `kind`.** `kind` is the *physics*
 *     field: `collidersFromPropRecords` reads it to decide blockable vs marker-only. A door is
 *     blockable, a poster is not, and neither fact should change the shape of the thing. So the
 *     silhouette grammar below stays `semanticTag`-only, and `kind` reaches the appearance twice, both
 *     times from `src/props/`: `kind-palette.ts` re-colours existing parts, and `prop-dressing.ts`
 *     appends detail parts that reuse this file's own extents and palette slots (ENVD-001 D2). A `kind`
 *     nobody has dressed renders exactly as it did before ENVD-001 — the dressing step is additive, and
 *     dropping it would return WRLD-004 rather than something broken. `kind` is read for one further
 *     purpose: `kind === "trigger"` records are reported separately, because a trigger is a volume the
 *     player is not meant to see, and giving it furniture geometry would be a content bug the overlay
 *     should surface rather than hide (packet open question N3).
 *   - **Every part stays inside the record's bounds**, in the record's own frame. A part
 *     that crossed the AABB would disagree with the collider WRLD-001 built from the same
 *     bounds, and "I walked through a locker" is a worse bug than a locker that looks
 *     simple. Parts are therefore authored as offsets from the bounds centre with
 *     half-sizes that provably sum to at most the half-extent on every axis; the builder
 *     asserts it rather than trusting the arithmetic.
 *
 * Orientation: `orientation.yawRadians` is applied as a `rotation.y` on the record's own
 * group, which is positioned at the record's `position`. So yaw rotates the prop about
 * its authored anchor — the point `position` names — and the packet's bounds rule applies
 * to the unrotated local geometry. Rotation of an AABB is a content question (should a
 * rotated prop's collider rotate too? `packages/physics-rapier` says no today), so this
 * file reports how many records asked for yaw and decides nothing about collision.
 */

import { BoxGeometry, Group, Mesh } from "three";

import { PROP_PALETTE, PropMaterialCache } from "./prop-palette";
import { paletteRemapForKind } from "./props/kind-palette";
import {
  dressingsForKind,
  isRegisteredKind,
  placeDressing,
  unknownKindVisualLabel,
} from "./props/prop-dressing";
import type { ZoneStub, ZoneStubBuilder } from "./zone-roots";

/** The `semanticTag` values this file knows how to model. */
export const MODELLED_SEMANTIC_TAGS = [
  "wall",
  "floor",
  "door",
  "locker",
  "furniture",
  "sign",
  "equipment",
  "decoration",
  "stair",
] as const;

export type ModelledSemanticTag = (typeof MODELLED_SEMANTIC_TAGS)[number];

/**
 * Parts one record of each modelled tag produces, for a record of ordinary shipped proportions.
 *
 * These are the numbers the packet's budget arithmetic is built from (9 lockers × 6 = 54 in
 * `hallway_north_1`), so `prop-geometry.test.ts` asserts them in both directions: a tag that
 * produces fewer parts has lost its shape, and one that produces more has quietly doubled the
 * draw calls that budget was written against. The pinned number is compared with what
 * `partsForTag` actually returns, never with a copy of itself.
 *
 * `furniture` is the packet's count (4). The packet's prose shape for it (four legs plus a top)
 * would be 5 parts; what is built is two end panels, a top and an apron, which honours the pinned
 * number the budgets are computed from. That discrepancy is recorded in
 * `docs/packets/WRLD-004.md` rather than resolved silently here.
 */
export const PROPART_COUNT_BY_TAG: Readonly<Record<ModelledSemanticTag | "generic", number>> = {
  wall: 1,
  floor: 2,
  stair: 4,
  door: 3,
  locker: 6,
  furniture: 4,
  sign: 2,
  equipment: 3,
  decoration: 1,
  generic: 1,
};

/** The same grammar in prose: what a test iterates over and a PR body quotes. */
export const PRO_GEOMETRY_GRAMMAR: Readonly<Record<ModelledSemanticTag | "generic", string>> = {
  wall: "the full volume",
  floor: "a slab filling the volume to clamp(0.06 x spanY, min 0.15), plus a skirt below it",
  stair: "4 equal treads along the longer horizontal span, solid under each",
  door: "a recessed surround, a head band, and one leaf filling the left reveal",
  locker: "a full-height body inset 0.03, 3 door fronts recessed 0.02 on the front face, a vent band and a plinth",
  furniture: "two end panels to 0.7 spanY, a top filling the volume above, an apron under it",
  sign: "a board inset 0.04 on its thin axis, plus a backing plate at half thickness",
  equipment: "a housing at 0.7 of the volume, a base bracket, a face band on the front",
  decoration: "the full volume, flattest palette entry",
  generic: "the full bounds AABB — exactly today's WRLD-002 box",
};

/**
 * Tags the grammar models but the shipped content pack has no record for.
 *
 * Called out rather than quietly included: the geometry is written and unit-tested, but no
 * acceptance evidence for it can come from the real pack until Content ships a record.
 */
export const UNSHIPPED_SCHEMA_TAGS = ["rail", "glass", "trigger", "generic"] as const;

/** A record whose `kind` is `trigger` is a gameplay volume, not furniture. */
export const TRIGGER_PROP_KIND = "trigger";

/** Tags modelled as a single generic box, counted in `report.unknownTags`. */
export const GENERIC_TAG = "generic";

interface Vec3Like {
  readonly x: number;
  readonly y: number;
  readonly z: number;
}

/**
 * A prop record, reduced to what geometry needs.
 *
 * Deliberately structural: `@rbr2/content`'s `ContentPropRecord` must not become a
 * dependency of the render package (07 "Dependency rule" admits only `@rbr2/shared`), so
 * `apps/web` hands in the parsed JSON it already has and `parseZonePropRecord` narrows it
 * here. Anything the pack may grow — `materialId`, `lod`, `vfxHint` — is simply not read.
 */
export interface ZonePropRecord {
  readonly id: string;
  readonly zoneId: string;
  readonly semanticTag: string;
  readonly kind: string | null;
  /** The authored anchor. Group position, and the pivot yaw rotates about. */
  readonly position: Vec3Like;
  /** World-space AABB. The collider's frame, and the geometry's bounding contract. */
  readonly boundsMin: Vec3Like;
  readonly boundsMax: Vec3Like;
  /** Radians; 0 when the record does not ask for yaw. */
  readonly yawRadians: number;
  /** True when `semanticTag` is not modelled and the generic box is used. */
  readonly unknownTag: boolean;
  /** True when `kind === "trigger"`. */
  readonly isTrigger: boolean;
}

export type ParseFailure = { readonly ok: false; readonly id: string; readonly reason: string };
export type ParseSuccess = { readonly ok: true; readonly record: ZonePropRecord };


function finiteNumber(value: unknown): number | null {
  return typeof value === "number" && Number.isFinite(value) ? value : null;
}

/** The packet's spelling: `{ orientation: { yawRadians } }`. */
function nestedYawRadians(value: unknown): number {
  if (typeof value !== "object" || value === null) return 0;
  return finiteNumber((value as { yawRadians?: unknown }).yawRadians) ?? 0;
}

function finiteVec(value: unknown): Vec3Like | null {
  if (typeof value !== "object" || value === null) return null;
  const { x, y, z } = value as { x?: unknown; y?: unknown; z?: unknown };
  if (typeof x !== "number" || typeof y !== "number" || typeof z !== "number") return null;
  if (!Number.isFinite(x) || !Number.isFinite(y) || !Number.isFinite(z)) return null;
  return { x, y, z };
}

function isModelledTag(tag: string): tag is ModelledSemanticTag {
  return (MODELLED_SEMANTIC_TAGS as readonly string[]).includes(tag);
}

/**
 * Narrow one parsed content record to a {@link ZonePropRecord}, or say why it cannot be
 * placed.
 *
 * The reasons are returned, not swallowed: `planPropEntities`'s precedent (WRLD-002) is
 * that an unplaceable prop is a finding the boot line reports, not a default-sized box at
 * the origin. A record missing `zoneId` is the notable one — it is the reason geometry is
 * zone-scoped at all, and silently defaulting it to the current zone would paint a prop
 * into a room the content never put it in.
 *
 * An unknown `semanticTag` is **not** a failure: it gets the generic box and a report line,
 * because a school has more prop types than this file has grammar, and refusing to draw
 * them would be a regression against today's behaviour where every record draws a box.
 */
export function parseZonePropRecord(raw: unknown, index = -1): ParseSuccess | ParseFailure {
  const record = typeof raw === "object" && raw !== null ? (raw as Record<string, unknown>) : {};
  const id = typeof record.id === "string" && record.id !== "" ? record.id : `record ${index}`;

  const zoneId = record.zoneId;
  if (typeof zoneId !== "string" || zoneId === "") {
    return { ok: false, id, reason: "no zoneId — zone prop geometry must belong to a zone" };
  }
  const semanticTag = typeof record.semanticTag === "string" ? record.semanticTag : "";
  if (semanticTag === "") {
    return { ok: false, id, reason: "no semanticTag — geometry has nothing to choose from" };
  }
  const bounds =
    typeof record.bounds === "object" && record.bounds !== null
      ? (record.bounds as { min?: unknown; max?: unknown })
      : undefined;
  const boundsMin = bounds ? finiteVec(bounds.min) : null;
  const boundsMax = bounds ? finiteVec(bounds.max) : null;
  if (boundsMin === null || boundsMax === null) {
    return { ok: false, id, reason: "bounds.min/max are not finite xyz pairs" };
  }
  if (boundsMax.x <= boundsMin.x || boundsMax.y <= boundsMin.y || boundsMax.z <= boundsMin.z) {
    return { ok: false, id, reason: "bounds are empty (max does not exceed min on every axis)" };
  }
  // A missing or malformed anchor falls back to the bounds centre rather than failing: the
  // anchor only chooses the yaw pivot and the local-frame origin, so unlike missing bounds
  // there is a defensible default, and every shipped record supplies one anyway.
  const position = finiteVec(record.position) ?? {
    x: (boundsMin.x + boundsMax.x) / 2,
    y: (boundsMin.y + boundsMax.y) / 2,
    z: (boundsMin.z + boundsMax.z) / 2,
  };
  // The packet writes `prop.orientation.yawRadians`; every shipped record writes a top-level
  // `prop.yawRadians` (`json/props/hallway_north_1.json` has two, the notice boards at 90° and
  // 270°, and `json/props/north_entrance.json` has none). Both spellings are read, and neither is
  // invented: a record that asks for no yaw stays at zero. Reading only the packet's spelling
  // would have been the quieter bug — the yaw would have been dropped silently, acceptance test 4's
  // `yawRequested: 2` could never be satisfied, and the notice boards would face into the wall.
  const yawRadians = finiteNumber(record.yawRadians) ?? nestedYawRadians(record.orientation);

  return {
    ok: true,
    record: {
      id,
      zoneId,
      semanticTag,
      kind: typeof record.kind === "string" ? record.kind : null,
      position,
      boundsMin,
      boundsMax,
      yawRadians,
      unknownTag: !isModelledTag(semanticTag),
      isTrigger: record.kind === TRIGGER_PROP_KIND,
    },
  };
}

/**
 * Bucket raw content records by their `zoneId`, in pack order.
 *
 * The grouping lives here rather than in `apps/web` so the rule "a zone's geometry comes
 * only from records that name that zone" has one implementation, and the zone-scoping test
 * can assert it without booting the shell. Records that cannot be parsed are dropped here
 * and surfaced by the caller's report, not silently relocated.
 */
export function groupPropRecordsByZone(records: readonly unknown[]): Map<string, unknown[]> {
  const byZone = new Map<string, unknown[]>();
  for (const raw of records) {
    const zoneId =
      typeof raw === "object" && raw !== null
        ? (raw as { zoneId?: unknown }).zoneId
        : undefined;
    if (typeof zoneId !== "string" || zoneId === "") continue;
    const bucket = byZone.get(zoneId);
    if (bucket) bucket.push(raw);
    else byZone.set(zoneId, [raw]);
  }
  return byZone;
}

/**
 * One primitive of a prop, authored in the record's own frame: the record's bounds centre is
 * the origin, so a part is inside the record's AABB when `|offset| + size/2 <= extent/2` on
 * every axis. Every grammar entry below satisfies that by construction, and
 * {@link partStaysInBounds} verifies it instead of trusting the arithmetic.
 *
 * An omitted offset means "centred on that axis". That is not a convenience: several grammar
 * entries build their offsets by spreading a helper that only knows one or two axes
 * (`across`, `shift`, the thin-axis ternaries), and TypeScript does not catch a missing key
 * behind a spread. Leaving one out used to read as `undefined` in {@link partStaysInBounds},
 * which compared as `NaN`, which failed the check — 35 of the real pack's 143 parts were being
 * dropped for exactly that reason. Offsets are therefore normalised once, at
 * {@link partOffsets}, and nothing else reads them raw.
 */
export interface PartSpec {
  readonly name: string;
  readonly color: number;
  readonly dx?: number;
  readonly dy?: number;
  readonly dz?: number;
  readonly sx: number;
  readonly sy: number;
  readonly sz: number;
}

/** A part's offsets with the "omitted means centred" rule applied. */
export function partOffsets(part: PartSpec): { readonly dx: number; readonly dy: number; readonly dz: number } {
  return { dx: part.dx ?? 0, dy: part.dy ?? 0, dz: part.dz ?? 0 };
}

export interface Extent {
  readonly fx: number;
  readonly fy: number;
  readonly fz: number;
  /** True when x is the thin horizontal axis, i.e. the face normal points along x. */
  readonly thinX: boolean;
  /** Full extent along the wide horizontal axis (the direction a wall/locker run faces). */
  readonly along: number;
  /** Full extent along the thin horizontal axis (the thickness). */
  readonly thick: number;
}

function extentOf(record: ZonePropRecord): Extent {
  const fx = record.boundsMax.x - record.boundsMin.x;
  const fy = record.boundsMax.y - record.boundsMin.y;
  const fz = record.boundsMax.z - record.boundsMin.z;
  const thinX = fx <= fz;
  return { fx, fy, fz, thinX, along: thinX ? fz : fx, thick: thinX ? fx : fz };
}

/** Size split across the wide/thin horizontal axes, honouring which one is which. */
function across(e: Extent, alongSize: number, thickSize: number): { sx: number; sz: number } {
  return e.thinX ? { sx: thickSize, sz: alongSize } : { sx: alongSize, sz: thickSize };
}

/** Offset along the wide horizontal axis, expressed in world-axis terms. */
function shift(e: Extent, dAlong: number): { dx: number; dz: number } {
  return e.thinX ? { dx: 0, dz: dAlong } : { dx: dAlong, dz: 0 };
}

/**
 * Treads every `stair` record gets.
 *
 * Fixed at four because the packet pins the part count (`PROPART_COUNT_BY_TAG.stair === 4`) and
 * the draw-call budget is computed from that pin; a count derived from the record's rise would
 * make the budget a function of content. The grammar's own limit on runaway geometry is the
 * bounds rule, not the tread count: treads tile the record's own AABB, they never extend it.
 */
export const STAIR_TREAD_COUNT = 4;

/** Whether one authored part stays inside the record's AABB (the collider's footprint). */
export function partStaysInBounds(part: PartSpec, e: Extent): boolean {
  const slack = 1e-9;
  const { dx, dy, dz } = partOffsets(part);
  return (
    Math.abs(dx) + part.sx / 2 <= e.fx / 2 + slack &&
    Math.abs(dy) + part.sy / 2 <= e.fy / 2 + slack &&
    Math.abs(dz) + part.sz / 2 <= e.fz / 2 + slack
  );
}

/**
 * The grammar: `semanticTag` → parts. Axis-aligned only (see the yaw note in the header).
 *
 * Each entry splits the record's bounds into a few blocks whose *proportions* carry the
 * read — skirting band under a panel for a wall, jambs and lintel around a recessed leaf for
 * a door, a carcass behind two locker doors, a top on two end panels for furniture, plate on
 * post for a sign, carcass with a face plate for equipment, trunk under canopy for
 * decoration. Every block stays strictly inside the record's AABB: nothing is ever placed
 * proud of the bounds to look "more detailed", because that is how geometry starts
 * disagreeing with the collider WRLD-001 built from the same bounds.
 */
/**
 * The grammar: `semanticTag` → parts, exactly as `docs/packets/WRLD-004.md`
 * pins it (see {@link PRO_GEOMETRY_GRAMMAR} for the prose and {@link PROPART_COUNT_BY_TAG} for the
 * counts those shapes are budgeted at).
 *
 * Axis-aligned only (see the yaw note in the header). Each entry splits the record's bounds into a
 * few blocks whose *proportions* carry the read, and every block stays inside the record's AABB:
 * nothing is ever placed proud of the bounds to look "more detailed", because that is how geometry
 * starts disagreeing with the collider WRLD-001 built from the same bounds. Insets are absolute
 * where the packet names a distance (`locker`'s 0.03/0.02) and proportional where it names a
 * fraction; both are re-measured by {@link partStaysInBounds} rather than trusted.
 */
export function partsForTag(record: ZonePropRecord): PartSpec[] {
  const e = extentOf(record);
  switch (record.semanticTag) {
    case "wall":
      // One box, the full volume. This is the load-bearing entry in the table — 12 walls are what
      // make a zone read as a place — and the cheapest: a wall run is a draw call per wall, not
      // per decoration on it.
      return [{ name: "body", color: PROP_PALETTE.wall, dx: 0, dy: 0, dz: 0, sx: e.fx, sy: e.fy, sz: e.fz }];
    case "floor": {
      // The slab rides at the top of the record so the walkable surface is at `boundsMax.y`, where
      // the physics side puts its ground — a slab centred in the record would sit with half its
      // height above the floor the player walks on.
      const slab = Math.min(e.fy, Math.max(e.fy * 0.06, 0.15));
      const parts: PartSpec[] = [
        {
          name: "slab",
          color: PROP_PALETTE.floor,
          dx: 0,
          dy: e.fy / 2 - slab / 2,
          dz: 0,
          sx: e.fx,
          sy: slab,
          sz: e.fz,
        },
      ];
      const skirt = e.fy - slab;
      // Emitted only when there is something below the slab to draw. Every shipped floor record is
      // 0.2 deep against a 0.15 slab, so the real pack is 2 parts per record; a record thinner than
      // the slab gets 1 rather than a zero-height box.
      if (skirt > 1e-9) {
        parts.push({
          name: "skirt",
          color: PROP_PALETTE.floorSkirt,
          dx: 0,
          dy: -slab / 2,
          dz: 0,
          sx: e.fx,
          sy: skirt,
          sz: e.fz,
        });
      }
      return parts;
    }
    case "door": {
      // Three parts: the surround (one recessed box rather than two jambs plus a lintel, which is
      // how the packet's count of 3 is reachable), a head band across the top, and one leaf filling
      // the left reveal. The leaf and head are thicker along the normal than the surround, so the
      // doorway reads as built up in depth rather than as one box with a colour change.
      const head = e.fy * 0.08;
      return [
        {
          name: "frame",
          color: PROP_PALETTE.doorFrame,
          dx: 0,
          dy: 0,
          dz: 0,
          sy: e.fy,
          ...across(e, e.along, e.thick * 0.55),
        },
        {
          name: "head",
          color: PROP_PALETTE.doorFrame,
          dx: 0,
          dy: e.fy / 2 - head / 2,
          dz: 0,
          sy: head,
          ...across(e, e.along, e.thick * 0.85),
        },
        {
          name: "leaf",
          color: PROP_PALETTE.doorPanel,
          dy: -e.fy * 0.04,
          sy: e.fy * 0.92,
          ...across(e, e.along * 0.42, e.thick * 0.7),
          ...shift(e, -e.along * 0.21),
        },
      ];
    }
    case "locker": {
      // Six parts: carcass, three doors, a vent band and a plinth. The bank is read as a rhythm of
      // verticals, which is what the three doors are for; the vent and plinth are the two bands that
      // stop a run of nine of them looking like nine slabs. Every front is inset, never proud — a
      // door 2 cm in front of the carcass face would break the shared silhouette the collider has.
      const inset = 0.03;
      const recess = 0.02;
      const frontThickness = 0.04;
      // The recess is absolute because the packet names a distance; the clamp is what keeps a
      // thinner-than-average locker record drawing its doors at all instead of having them dropped
      // by the bounds rule (which would still be reported, just pointlessly).
      const frontDepth = Math.max(
        e.thick / 2 - inset - recess - frontThickness / 2,
        -(e.thick / 2 - frontThickness / 2),
      );
      const front = across(e, e.along * 0.3, frontThickness);
      const fronts: PartSpec[] = [-0.3, 0, 0.3].map((alongFactor, index) => ({
        name: `door-${index}`,
        color: PROP_PALETTE.lockerDoor,
        dy: e.fy * 0.02,
        sy: e.fy * 0.92,
        ...front,
        ...shift(e, e.along * alongFactor),
        ...(e.thinX ? { dx: frontDepth } : { dz: frontDepth }),
      }));
      return [
        {
          name: "carcass",
          color: PROP_PALETTE.locker,
          dx: 0,
          dy: 0,
          dz: 0,
          sx: e.fx - inset * 2,
          sy: e.fy,
          sz: e.fz - inset * 2,
        },
        ...fronts,
        {
          name: "vent",
          color: PROP_PALETTE.lockerDoor,
          dy: e.fy * 0.44,
          sy: e.fy * 0.06,
          ...across(e, e.along * 0.86, frontThickness),
          ...(e.thinX ? { dx: frontDepth } : { dz: frontDepth }),
        },
        {
          name: "plinth",
          color: PROP_PALETTE.locker,
          dy: -e.fy * 0.46,
          sy: e.fy * 0.08,
          ...across(e, e.along, e.thick * 0.9),
        },
      ];
    }
    default:
      return partsForRemainingTag(record, e);
  }
}

/**
 * The second half of the grammar, split out only so `partsForTag` stays readable.
 *
 * `stair` lives here alongside the other tags a corridor has fewer of. Its four treads are fixed
 * (see {@link STAIR_TREAD_COUNT}) rather than derived from the record's rise, because the part count
 * is what the packet's draw-call budget is computed from.
 */
function partsForRemainingTag(record: ZonePropRecord, e: Extent): PartSpec[] {
  switch (record.semanticTag) {
    case "stair": {
      // Four equal treads along the wide horizontal axis, each a full-height-to-its-step block
      // rising from the bottom of the record. Solid under each tread rather than a plank on a
      // stringer: it keeps every tread inside the AABB without needing a landing, and the
      // silhouette still separates into risers from the chase camera.
      const treads = STAIR_TREAD_COUNT;
      const depth = e.along / treads;
      const parts: PartSpec[] = [];
      for (let index = 0; index < treads; index += 1) {
        const height = e.fy * ((index + 1) / treads);
        const along = -e.along / 2 + depth * (index + 0.5);
        parts.push({
          name: `tread-${index}`,
          // Alternating tones so the run reads as steps at a distance instead of one wedge.
          color: index % 2 === 0 ? PROP_PALETTE.stairLow : PROP_PALETTE.stairHigh,
          dy: -e.fy / 2 + height / 2,
          sy: height,
          ...across(e, depth, e.thick),
          ...shift(e, along),
        });
      }
      return parts;
    }
    case "furniture": {
      // Four parts: two end panels to 0.7 of the height, a top filling the volume above them, and an
      // apron tying the panels together just under the top. Panels rather than four legs because the
      // packet pins this tag at 4 parts (its prose shape of 4 legs + 1 top would be 5 — recorded in
      // the packet file), and because the tag covers desks, shelves, benches and trophy cases alike:
      // a panelled box is the shape all four have in common.
      const legHeight = e.fy * 0.7;
      const leg = across(e, e.along * 0.1, e.thick * 0.85);
      const inset = (e.along - e.along * 0.1) / 2;
      return [
        {
          name: "panel-a",
          color: PROP_PALETTE.furnitureBase,
          dy: -e.fy / 2 + legHeight / 2,
          sy: legHeight,
          ...leg,
          ...shift(e, -inset),
        },
        {
          name: "panel-b",
          color: PROP_PALETTE.furnitureBase,
          dy: -e.fy / 2 + legHeight / 2,
          sy: legHeight,
          ...leg,
          ...shift(e, inset),
        },
        {
          name: "top",
          color: PROP_PALETTE.furniture,
          dx: 0,
          dy: e.fy / 2 - (e.fy - legHeight) / 2,
          dz: 0,
          sy: e.fy - legHeight,
          ...across(e, e.along, e.thick),
        },
        {
          name: "apron",
          color: PROP_PALETTE.furnitureBase,
          dy: -e.fy / 2 + legHeight - e.fy * 0.06,
          sy: e.fy * 0.12,
          ...across(e, e.along * 0.8, e.thick * 0.5),
        },
      ];
    }
    case "sign": {
      // The board carries the read (notice board, sign, display-case front); the backing plate is
      // what gives it depth behind the plate so it is not a floating card. The board is the packet's
      // "filling the volume inset 0.04 on its thin axis"; the clamp is what keeps a notice board
      // authored 0.1 m deep from becoming a 0.02 m sheet of chipboard at the grammar's absolute inset.
      const boardThick = Math.max(e.thick * 0.4, e.thick - 0.04);
      const backThick = e.thick * 0.5;
      return [
        {
          name: "board",
          color: PROP_PALETTE.signPlate,
          dx: 0,
          dy: 0,
          dz: 0,
          sy: e.fy,
          ...across(e, e.along, boardThick),
        },
        {
          name: "backing",
          color: PROP_PALETTE.signPost,
          dy: 0,
          sy: e.fy * 0.9,
          ...across(e, e.along * 0.9, backThick),
          ...(e.thinX ? { dx: -(e.thick / 2 - backThick / 2) } : { dz: -(e.thick / 2 - backThick / 2) }),
        },
      ];
    }
    case "equipment": {
      // Housing, base bracket, face band. The band is the saturated one: extinguishers, alarms and
      // wall units are the safety-coloured objects in a corridor, and 06 wants them to read instantly
      // rather than as more grey furniture. The band's thickness is the packet's 0.12 m capped at 30%
      // of the record's own thickness, so a wall speaker does not become all bezel.
      const faceThick = Math.min(0.12, e.thick * 0.3);
      const bracketHeight = e.fy * 0.25;
      return [
        {
          name: "housing",
          color: PROP_PALETTE.equipment,
          dx: 0,
          dy: 0,
          dz: 0,
          sy: e.fy * 0.7,
          ...across(e, e.along * 0.7, e.thick * 0.7),
        },
        {
          name: "bracket",
          color: PROP_PALETTE.signPost,
          dy: -e.fy / 2 + bracketHeight / 2,
          sy: bracketHeight,
          ...across(e, e.along * 0.8, e.thick * 0.8),
        },
        {
          name: "face",
          color: PROP_PALETTE.equipmentFace,
          dy: e.fy * 0.15,
          sy: e.fy * 0.3,
          ...across(e, e.along * 0.5, faceThick),
          ...(e.thinX ? { dx: e.thick / 2 - faceThick / 2 } : { dz: e.thick / 2 - faceThick / 2 }),
        },
      ];
    }
    case "decoration":
      // One box at the flattest entry in the table, per the packet. `potted_plant` records are this
      // tag; a trunk and a canopy would be two more draw calls to say "something soft goes here",
      // which is what the colour already says.
      return [{ name: "body", color: PROP_PALETTE.decoration, dx: 0, dy: 0, dz: 0, sx: e.fx, sy: e.fy, sz: e.fz }];
    default:
      // Unknown or unshipped tag: exactly today's behaviour (the WRLD-002 AABB box), counted
      // into `report.unknownTags` so the pack's gaps are visible rather than assumed away.
      return [
        { name: "body", color: PROP_PALETTE.generic, dx: 0, dy: 0, dz: 0, sx: e.fx, sy: e.fy, sz: e.fz },
      ];
  }
}

/**
 * Every part one record produces: the `semanticTag` silhouette, then that `kind`'s detail parts.
 *
 * This is the seam ENVD-001 opens. {@link partsForTag} stays `kind`-agnostic and remains what WRLD-004's
 * pinned grammar counts (`PROPART_COUNT_BY_TAG`) refer to; everything that has to know what a record
 * will actually put on screen — the builder below, and the budget arithmetic in `budgets.test.ts` —
 * calls this instead, because since ENVD-001 `PROPART_COUNT_BY_TAG[tag]` alone undercounts every
 * dressed record.
 *
 * Dressing offsets resolve against the same {@link Extent} the base parts used, so a dressing is bounded
 * by the record's AABB for the same reason a base part is, and {@link partStaysInBounds} checks them the
 * same way.
 */
export function partsForRecord(record: ZonePropRecord): readonly PartSpec[] {
  const remap = paletteRemapForKind(record.kind);
  const base = partsForTag(record).map((part) => {
    const recoloured = remap.get(part.color);
    return recoloured === undefined ? part : { ...part, color: recoloured };
  });
  const dressings = dressingsForKind(record.kind);
  if (dressings.length === 0) return base;
  const e = extentOf(record);
  return [
    ...base,
    ...dressings.map((dressing) => {
      // `placeDressing` resolves the final hex itself — accent, or the remapped slot — so nothing here
      // has to know which parts came from where, and a dressing can't be recoloured twice.
      const p = placeDressing(dressing, e, remap);
      return {
        name: `${record.semanticTag}_${dressing.name}`,
        color: p.color,
        dx: p.dx,
        dy: p.dy,
        dz: p.dz,
        sx: p.sx,
        sy: p.sy,
        sz: p.sz,
      };
    }),
  ];
}

/** A record the geometry could not place, with the reason it says on the overlay. */
export interface PropReject {
  readonly id: string;
  readonly reason: string;
}

/**
 * What a zone batch (or several merged) is holding, and what went wrong building it.
 *
 * This exists because "does it look right" is not a gate. Materials and draw calls are
 * budget dimensions content moves without anyone noticing, and the only way this packet's
 * budget test can be honest is if the geometry reports its own counts rather than a caller
 * guessing them off a traverse.
 */
export interface PropGeometryReport {
  /** Zones represented. Always 0/1 on a single batch; summed across an aggregate. */
  readonly zones: number;
  /** Records that produced at least one part (`props` in the packet's report table). */
  readonly props: number;
  /** Meshes created — the draw-call contribution. */
  readonly parts: number;
  /** Distinct `BoxGeometry` objects owned by the batch. */
  readonly geometries: number;
  /** Distinct materials in the batch's own palette — a budget-relevant count. */
  readonly materials: number;
  /** Records per `semanticTag`, modelled or not. */
  readonly byTag: Readonly<Record<string, number>>;
  /**
   * `semanticTag`s the grammar did not recognise, in first-seen order.
   *
   * Tag names, not record ids, per the packet's table — `byTag` carries the counts, so the pair
   * says both *which* tags fell back and *how many* records each one covers.
   */
  readonly unknownTags: readonly string[];
  /** Record ids carrying non-zero `yawRadians` — reported, not modelled per part. */
  readonly yawRequested: readonly string[];
  /** Record ids whose `kind === "trigger"` (packet open question N3). */
  readonly triggers: readonly string[];
  /**
   * `prop-visuals:<kind>`, in first-seen order, for every `kind` ENVD-001's registry has never heard of
   * — one entry per kind, spelled by `unknownKindVisualLabel`.
   *
   * This is the exit gate's census ("an unknown kind falls back to the one-box blockout *and reports
   * `prop-visuals:<kind>` once"), and it lists gaps, not decisions. `generic` and `bus_stop` *do* have
   * registry entries, ones that add no parts on purpose, and ED-6 keeps them out of here: 28 `generic`
   * records on this line would read as 28 props missing work. The deliberate empty answers are on the
   * record in `PROP_KIND_PART_COUNT` and `PROP_KIND_GRAMMAR` instead.
   */
  readonly unknownKinds: readonly string[];
  /** Records that produced no geometry, with the reason the overlay prints. */
  readonly unplaceable: readonly PropReject[];
  /** `<recordId>/<part>` for parts dropped for crossing the record's bounds. */
  readonly outOfBounds: readonly string[];
}

interface ReportAccumulator {
  zones: number;
  props: number;
  parts: number;
  geometries: number;
  materials: number;
  readonly byTag: Record<string, number>;
  readonly unknownTags: string[];
  readonly yawRequested: string[];
  readonly triggers: string[];
  readonly unknownKinds: string[];
  readonly outOfBounds: string[];
  readonly unplaceable: PropReject[];
  countTag(tag: string, unknown: boolean): void;
  countKind(kind: string | null): void;
  snapshot(): PropGeometryReport;
}

function reportAccumulator(zones: number): ReportAccumulator {
  const byTag: Record<string, number> = {};
  const unknownTags: string[] = [];
  return {
    zones,
    props: 0,
    parts: 0,
    geometries: 0,
    materials: 0,
    byTag,
    unknownTags,
    yawRequested: [],
    triggers: [],
    unknownKinds: [],
    outOfBounds: [],
    unplaceable: [],
    countTag(tag, unknown) {
      byTag[tag] = (byTag[tag] ?? 0) + 1;
      if (unknown && !unknownTags.includes(tag)) unknownTags.push(tag);
    },
    countKind(kind) {
      // A record with no `kind` gives the census nothing to name. A kind the registry answers with no
      // parts (`generic`, `bus_stop`) is a decision rather than a gap — ED-6, on the field above.
      if (kind === null || isRegisteredKind(kind)) return;
      const label = unknownKindVisualLabel(kind);
      if (!this.unknownKinds.includes(label)) this.unknownKinds.push(label);
    },
    snapshot() {
      return {
        zones: this.zones,
        props: this.props,
        parts: this.parts,
        geometries: this.geometries,
        materials: this.materials,
        byTag: { ...byTag },
        unknownTags: [...unknownTags],
        yawRequested: [...this.yawRequested],
        triggers: [...this.triggers],
        unknownKinds: [...this.unknownKinds],
        outOfBounds: [...this.outOfBounds],
        unplaceable: [...this.unplaceable],
      };
    },
  };
}

/** A report of nothing at all, for merging against. */
export function emptyPropGeometryReport(): PropGeometryReport {
  return reportAccumulator(0).snapshot();
}

/** Sum batch reports into one, for the overlay line and the budget test. */
export function aggregatePropGeometryReports(
  reports: readonly PropGeometryReport[],
): PropGeometryReport {
  const acc = reportAccumulator(0);
  for (const report of reports) {
    acc.zones += report.zones;
    acc.props += report.props;
    acc.parts += report.parts;
    acc.geometries += report.geometries;
    acc.materials += report.materials;
    for (const [tag, count] of Object.entries(report.byTag)) {
      acc.byTag[tag] = (acc.byTag[tag] ?? 0) + count;
    }
    for (const tag of report.unknownTags) {
      // Pushed rather than counted through `countTag`, which would add the tag into `byTag` a
      // second time on top of the merge above.
      if (!acc.unknownTags.includes(tag)) acc.unknownTags.push(tag);
    }
    acc.yawRequested.push(...report.yawRequested);
    acc.triggers.push(...report.triggers);
    for (const label of report.unknownKinds) {
      // Pushed, not re-counted: these are already `prop-visuals:<kind>` labels, and a label fed back
      // through `countKind` would come out labelled twice.
      if (!acc.unknownKinds.includes(label)) acc.unknownKinds.push(label);
    }
    acc.outOfBounds.push(...report.outOfBounds);
    acc.unplaceable.push(...report.unplaceable);
  }
  return acc.snapshot();
}

/**
 * A built zone: the `ZoneStub` the renderer mounts, its own material palette, and the
 * report of what it cost.
 */
export interface PropGeometryBatch extends ZoneStub {
  readonly report: PropGeometryReport;
  /** The batch's materials. Freed by `dispose()` standalone, or by `disposeSubtree` on unload. */
  readonly materials: PropMaterialCache;
  /** Free every geometry and material the batch created. Idempotent. */
  dispose(): void;
}

/**
 * Build one zone's prop geometry from that zone's raw content records.
 *
 * Records are validated rather than trusted (`parseZonePropRecord`), parts are checked
 * against their record's bounds rather than assumed to fit, and every part is positioned at
 * the record's own world coordinates under a root left at the origin — the packet's
 * placement rule, which keeps authored coordinates and rendered positions numerically equal
 * and is what makes this file's bounds check a statement about the world rather than about
 * a local frame.
 */
export function buildPropGeometry(
  records: readonly unknown[],
  options: { readonly zoneId?: string } = {},
): PropGeometryBatch {
  const root = new Group();
  if (options.zoneId !== undefined) root.name = `props:${options.zoneId}`;
  const materials = new PropMaterialCache();
  // One `BoxGeometry` per distinct size in the batch (D4's sharing rule). The palette shares one
  // material per hex; doing the same for boxes is what keeps ten identical lockers at six
  // geometries rather than sixty, and `report.geometries` is the cache's size rather than a count
  // of `new` calls so the budget report cannot drift from what is actually resident.
  const geometries = new Map<string, BoxGeometry>();
  const acc = reportAccumulator(1);
  let disposed = false;

  records.forEach((raw, index) => {
    const parsed = parseZonePropRecord(raw, index);
    if (parsed.ok === false) {
      acc.unplaceable.push({ id: parsed.id, reason: parsed.reason });
      return;
    }
    const record = parsed.record;
    const e = extentOf(record);
    acc.countTag(record.semanticTag, record.unknownTag);
    acc.countKind(record.kind);
    if (record.isTrigger) acc.triggers.push(record.id);
    if (record.yawRadians !== 0) acc.yawRequested.push(record.id);

    const centre = {
      x: (record.boundsMin.x + record.boundsMax.x) / 2,
      y: (record.boundsMin.y + record.boundsMax.y) / 2,
      z: (record.boundsMin.z + record.boundsMax.z) / 2,
    };
    // One node per record, at the record's anchor, parts placed relative to it. That is what
    // makes `rotation.y` a rotation about the anchor rather than a swing around the world
    // origin — the difference between a notice board turning on its post and a notice board
    // arriving in a different corridor.
    const node = new Group();
    node.name = `prop:${record.id}`;
    node.position.set(record.position.x, record.position.y, record.position.z);
    node.rotation.y = record.yawRadians;

    // `partsForRecord`, not `partsForTag`: the base silhouette plus this `kind`'s detail parts. The
    // bounds check below is what the packet's "no part crosses its own AABB" claim runs against, and it
    // has to run on the dressed list for that claim to still mean what it says.
    for (const part of partsForRecord(record)) {
      if (!partStaysInBounds(part, e)) {
        // Dropped, not clamped: a clamped part silently changes shape, and a report naming
        // the part that went missing is worth more than a wall with a stub in it.
        acc.outOfBounds.push(`${record.id}/${part.name}`);
        continue;
      }
      const { dx, dy, dz } = partOffsets(part);
      const sizeKey = `${part.sx}x${part.sy}x${part.sz}`;
      let geometry = geometries.get(sizeKey);
      if (geometry === undefined) {
        geometry = new BoxGeometry(part.sx, part.sy, part.sz);
        geometries.set(sizeKey, geometry);
      }
      const mesh = new Mesh(geometry, materials.materialFor(part.color));
      mesh.name = `${record.id}:${part.name}`;
      mesh.userData.propRecordId = record.id;
      mesh.userData.semanticTag = record.semanticTag;
      // Bounds centre + authored offset, translated from world into the node's frame.
      mesh.position.set(
        centre.x + dx - record.position.x,
        centre.y + dy - record.position.y,
        centre.z + dz - record.position.z,
      );
      node.add(mesh);
      acc.parts += 1;
    }
    if (node.children.length > 0) {
      root.add(node);
      acc.props += 1;
    }
  });

  acc.geometries = geometries.size;
  acc.materials = materials.size;
  // A batch with no records is not a zone the renderer should mount — the caller turns this
  // into a `null` stub so `ZoneRoots` says "no scene stub for zone X" out loud.
  if (acc.props === 0) acc.zones = 0;

  return {
    root,
    materials,
    get report(): PropGeometryReport {
      return acc.snapshot();
    },
    dispose(): void {
      if (disposed) return;
      disposed = true;
      // Disposed from the cache rather than by traversing meshes: a shared box would otherwise
      // be disposed once per part that uses it.
      for (const geometry of geometries.values()) geometry.dispose();
      geometries.clear();
      materials.dispose();
      root.clear();
    },
  };
}

/**
 * The seam `apps/web` hands to `ThreeRendererOptions.zoneStubFor`.
 *
 * `ZoneStubBuilder` is `(zoneId) => ZoneStub | null`, and it stays exactly that — no
 * contract change, no new adapter option, no `@rbr2/content` import in the render package.
 * The shell buckets the pack's prop records by zone, constructs this, and passes
 * `source.stubFor` (falling back to the hallway blockout for a zone with no records). The
 * renderer keeps owning its own scene graph, streaming and disposal; this only answers the
 * question the builder was always asked.
 *
 * Batches are built lazily, when `ZoneRoots` first loads a zone, and freed by `ZoneRoots`
 * when it unloads one (`disposeSubtree` frees geometries and materials the ledger does not
 * own, and nothing here is ledger-adopted). Reports therefore cover zones *built so far*,
 * which is the honest number for a scene that is still streaming in.
 */
export class ZonePropGeometrySource {
  private readonly built = new Map<string, PropGeometryBatch>();

  constructor(
    private readonly recordsByZone: ReadonlyMap<string, readonly unknown[]>,
    private readonly warn: (message: string) => void = () => {},
  ) {}

  /** Bucket a whole content pack so each zone gets only its own records. */
  static fromRecords(
    contentProps: readonly unknown[],
    warn?: (message: string) => void,
  ): ZonePropGeometrySource {
    return new ZonePropGeometrySource(groupPropRecordsByZone(contentProps), warn);
  }

  /** Zone ids the pack has prop records for, in pack order. */
  get zoneIds(): readonly string[] {
    return [...this.recordsByZone.keys()];
  }

  /** Records bucketed to a zone (0 when the pack has none for it). */
  recordCount(zoneId: string): number {
    return this.recordsByZone.get(zoneId)?.length ?? 0;
  }

  /** The `ZoneStubBuilder` to hand the adapter. */
  readonly stubFor = (zoneId: string): ZoneStub | null => {
    const existing = this.built.get(zoneId);
    // A zone is built once per residency. A reload after unload must rebuild — the previous
    // root was detached and its resources freed — so the stale entry is dropped rather than
    // handed back. `ZoneRoots` deletes its own entry on unload, so an entry here means the
    // root is still mounted; keeping it is both correct and what makes a re-activation cheap.
    if (existing) return existing;
    const records = this.recordsByZone.get(zoneId);
    if (records === undefined || records.length === 0) return null;
    const batch = buildPropGeometry(records, { zoneId });
    if (batch.report.zones === 0) {
      batch.dispose();
      this.warn(
        `zone ${zoneId}: ${records.length} prop record(s) yielded no geometry ` +
          `(${batch.report.unplaceable.map((r) => `${r.id}: ${r.reason}`).join("; ")})`,
      );
      return null;
    }
    this.built.set(zoneId, batch);
    return batch;
  };

  /** The report for one zone, or `undefined` if it has not been built yet. */
  reportFor(zoneId: string): PropGeometryReport | undefined {
    return this.built.get(zoneId)?.report;
  }

  /** Zones whose geometry has actually been built (a streamed-out zone leaves this set). */
  get builtZoneIds(): readonly string[] {
    return [...this.built.keys()];
  }

  /**
   * Zones this source holds prop records for, in first-seen order.
   *
   * The web shell needs this to tell "the content pack has nothing for this zone" apart from
   * "the content pack never covered this zone" before it reaches for a hand-written stub — WRLD-004
   * acceptance 10 requires the absence to be reported, not inferred from an empty render.
   */
  get propZoneIds(): readonly string[] {
    return [...this.recordsByZone.keys()];
  }

  /**
   * Sum of every built zone's report — the numbers for the overlay line and the budget test.
   *
   * Materials are summed per zone rather than deduplicated globally, because each zone owns
   * its own palette on purpose (see `prop-palette.ts`). Two zones both using `wall` really do
   * hold two materials; that is the cost of a cross-fade that cannot repaint a neighbour.
   */
  totalReport(): PropGeometryReport {
    return aggregatePropGeometryReports([...this.built.values()].map((batch) => batch.report));
  }

  /** Free every built batch. Only for a caller discarding the source mid-session. */
  dispose(): void {
    for (const batch of this.built.values()) batch.dispose();
    this.built.clear();
  }
}

/** A {@link ZoneStubBuilder} that also exposes the {@link ZonePropGeometrySource} behind it. */
export type ZonePropStubBuilder = ZoneStubBuilder & {
  readonly source: ZonePropGeometrySource;
};

/**
 * Wrap a content pack's prop records as the `ZoneStubBuilder` `ThreeRendererOptions.zoneStubFor`
 * takes, so a caller hands the pack to the renderer without reimplementing the grouping.
 *
 * `fallbackFor` is consulted only for zones this source holds **no records for** — a zone that has
 * records but yields no geometry stays `null` and reaches the renderer's "no scene stub for zone"
 * warning, because that is a content fault worth hearing, not a gap to paper over with a fallback.
 * Deciding what the fallback is stays with the caller: only the web shell knows whether it is
 * running on the content pack at all.
 */
export function zonePropStubBuilder(
  records: Iterable<Record<string, unknown>>,
  options: {
    readonly warn?: (message: string) => void;
    readonly fallbackFor?: (zoneId: string) => ZoneStub | null;
  } = {},
): ZonePropStubBuilder {
  const source = ZonePropGeometrySource.fromRecords([...records], options.warn);
  return Object.assign(
    (zoneId: string) => {
      const built = source.stubFor(zoneId);
      if (built) return built;
      // Guarded on the records, not on the result: `stubFor` also returns null for a zone whose
      // records all failed validation, and papering over that with a fallback would turn a
      // content fault into a generic hallway. That zone stays `null`, so the renderer's "no scene
      // stub for zone X" warning and the source's own `warn()` both still fire.
      if (source.recordCount(zoneId) > 0) return null;
      return options.fallbackFor?.(zoneId) ?? null;
    },
    { source },
  );
}
