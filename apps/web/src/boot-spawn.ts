/**
 * Boot-zone spawn placement (PLY-008, **D-770**).
 *
 * `physics.world.createCharacter` puts a capsule at a standable origin and takes no authored transform, so
 * before this module every session opened Roger at `(0, halfHeight + radius, 0)` whatever WRLD-006 had just
 * resolved: the `boot-zone:` line said `zone.north_entrance` while his feet were in the hallway. This module
 * turns the resolved boot zone's authored `fresh_session` spawn into the one pose `boot()` applies with
 * `setKinematicTarget` between `createCharacter` and the first fixed-loop tick.
 *
 * Three rules, all D-770's:
 *
 * 1. **The spawn's `x`/`z` are plan positions and are canonical; its `y` is not.** The only physics fact an
 *    authored spawn point carries is which way it faces.
 * 2. **The capsule-centre `y` is derived, never authored:** `floorTop + halfHeight + radius`, where `floorTop`
 *    is the top of the boot zone's own `floor` prop whose XZ range contains the spawn. So the answer moves
 *    when Content moves the slab, which is the point: `zone.north_entrance`'s `north_doors` spawn at plan
 *    `(0, -6)` stands on `prop.floor.north_entrance_slab_south` (`bounds.max.y` 0.2), and 0.2 + 0.6 + 0.35 =
 *    1.15 is arithmetic this module performs on the capsule it is handed, not a number it has memorised.
 *    `zone.north_entrance.json` is content-owned; nothing here quotes its coordinates as a constant.
 * 3. **Every fall-through is a printed reason.** No `fresh_session` in the zone → the zone's first usable
 *    authored spawn, which is D-770's "respawn uses the same resolver" moved up one step: `after_busted` and
 *    `checkpoint` stay unconsumed until the save system moves a player between zones. No spawn point at all,
 *    or nothing usable on it → a standable default at identity yaw, and the line says `spawn: none in <zone>
 *    … at identity`. No floor under the spawn → the zone's highest floor stands in; no floor in the zone →
 *    the `y` datum is 0. Both print why, because a capsule standing on nothing is a content gap, not a boot
 *    decision (D-770 calls `zone.crowd_stage` "a boot footnote, not a physics bug").
 *
 * The one adjudication here is not in the decision doc's words: D-770 says the no-spawn pose "is the
 * identity" while `docs/ws6/01_sequence.md:84` promises a missing spawn "never leaves Roger at the origin".
 * Identical *translations* would put the capsule centre at `y 0`, i.e. 0.95 m inside the ground slab, so
 * "identity" is read as the rotation and the plan point, and the centre keeps the same standable offset
 * `createCharacter` uses. The reason is printed rather than left inside the capsule.
 *
 * Purity: no DOM, no physics world, no `@rbr2/content`. It reads the records `boot()` already holds and
 * returns a `Transform` plus the story; `boot()` decides whether to apply it, which is what makes the
 * no-boot-zone case (the labelled fallback boot) testable without a Rapier world.
 */
import type { Quaternion, Transform } from "@rbr2/shared";
import { FRESH_SESSION_USE } from "./boot-zone";

/**
 * The two numbers of `PLAYER_CAPSULE` that decide where a standing capsule's centre is.
 *
 * A structural type rather than the tuple `@rbr2/physics-rapier` exports, so a test can prove the formula is
 * a formula by handing in a capsule that is not the player's.
 */
export interface CapsuleStandards {
  readonly halfHeight: number;
  readonly radius: number;
}

/** Which step produced the pose. Printed, so it is part of the observable contract. */
export type SpawnPlacementSource = "fresh_session" | "first_spawn_point" | "no_spawn" | "no_zone";

export interface SpawnPlacementInput {
  /**
   * The zone record for `BootZoneDecision.zoneId` — the record, never a re-resolved answer. `undefined` means
   * the pack answered no zone at all (the labelled fallback boot): nothing was authored to be consumed, so
   * `boot()` leaves the capsule where `createCharacter` put it instead of teleporting it to a pose no record
   * asked for.
   */
  readonly zoneRecord?: unknown;
  /** The pack's raw prop records; only `semanticTag: "floor"` ones in the boot zone are read. */
  readonly propRecords?: readonly unknown[];
  readonly capsule: CapsuleStandards;
}

export interface SpawnPlacement {
  /** `false` only for `no_zone` — the single case in which `boot()` must not call `setKinematicTarget`. */
  readonly applied: boolean;
  /** The boot zone's id, or `null` when the pack resolved no boot zone. */
  readonly zoneId: string | null;
  /** The spawn point's authored label — its `name` in content's shape — or `null` when the pose is the standable default. */
  readonly spawnId: string | null;
  readonly source: SpawnPlacementSource;
  /** Capsule-centre translation — what Rapier's `getTransform` will report for the character. */
  readonly x: number;
  readonly y: number;
  readonly z: number;
  readonly yawRadians: number;
  /** The floor top the `y` was derived from — 0 when nothing authored a floor. */
  readonly floorTopY: number;
  /** The floor prop that decided, or `null` when the datum was 0. */
  readonly floorPropId: string | null;
  /** Every step that was reached and did not decide, prefixed with that step's name. */
  readonly reasons: readonly string[];
  /** The transform to hand `IPhysics.setKinematicTarget` — position and yaw quaternion, nothing else. */
  readonly transform: Transform;
}

const IDENTITY_QUATERNION: Readonly<Quaternion> = { x: 0, y: 0, z: 0, w: 1 };

const SOURCE_LABEL: Record<SpawnPlacementSource, string> = {
  fresh_session: `the zone's ${FRESH_SESSION_USE} spawn`,
  first_spawn_point: `first authored spawn — no ${FRESH_SESSION_USE} in the zone`,
  no_spawn: "none in the zone usable — standable default at identity",
  no_zone: "no boot zone resolved — nothing authored a spawn",
};

/** A finite number, or null. Records arrive from JSON, so no shape is trusted. */
function num(value: unknown): number | null {
  return typeof value === "number" && Number.isFinite(value) ? value : null;
}

/** An object we may index, or null. */
function asRecord(value: unknown): Record<string, unknown> | null {
  return typeof value === "object" && value !== null && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;
}

/**
 * A yaw about +Y as the quaternion `IPhysics.setKinematicTarget` takes.
 *
 * Yaw-only, because that is all a spawn point authors — `zone.schema.json` has no pitch or roll. Zero stays
 * the identity rather than a sin/cos pair that only looks like it.
 */
export function quaternionFromYaw(yawRadians: number): Quaternion {
  if (yawRadians === 0) return { ...IDENTITY_QUATERNION };
  const half = yawRadians / 2;
  return { x: 0, y: Math.sin(half), z: 0, w: Math.cos(half) };
}

/** One authored spawn point, read to the four fields that matter here (`id` is {@link labelOf}'s reading of `name`). */
interface SpawnPoint {
  readonly id: string;
  readonly x: number;
  readonly z: number;
  readonly yawRadians: number;
  readonly use: unknown;
}

/** A `floor` prop in the boot zone, reduced to the XZ range it stands on and its top. */
interface FloorBox {
  readonly id: string;
  readonly minX: number;
  readonly maxX: number;
  readonly minZ: number;
  readonly maxZ: number;
  readonly top: number;
}

/**
 * A spawn point's authored label, as the report and `SpawnPlacement.spawnId` print it.
 *
 * `zone.schema.json` names the field `name` (`spawnPoints.items` requires `name`/`position`/`yawRadians` and
 * sets `additionalProperties: false`), so `name` is what the shipped pack carries — today's arrival is
 * `north_doors` — and an `id` on a spawn point is something the pack gate would refuse. `id` is read only as a
 * fallback so a hand-built record still prints a recognisable label rather than a placeholder.
 */
function labelOf(entry: Record<string, unknown>): string {
  if (typeof entry.name === "string") return entry.name;
  return typeof entry.id === "string" ? entry.id : "(unnamed spawn)";
}

/**
 * The zone's authored spawn points, in authored order, dropping the ones physics cannot use.
 *
 * A spawn with a non-numeric `position.x`/`z` is skipped rather than defaulted to 0: an author who typed
 * `"zero"` did not ask for the origin, and the origin is exactly what this packet stops being.
 */
function spawnPointsOf(zone: Record<string, unknown>): SpawnPoint[] {
  const entries = Array.isArray(zone.spawnPoints) ? zone.spawnPoints : [];
  const points: SpawnPoint[] = [];
  for (const raw of entries) {
    const entry = asRecord(raw);
    if (entry === null) continue;
    const position = asRecord(entry.position);
    if (position === null) continue;
    const x = num(position.x);
    const z = num(position.z);
    if (x === null || z === null) continue;
    points.push({
      id: labelOf(entry),
      x,
      z,
      yawRadians: num(entry.yawRadians) ?? 0,
      use: entry.use,
    });
  }
  return points;
}

/**
 * The boot zone's `floor` props, as XZ ranges with their tops.
 *
 * `semanticTag` decides, exactly as it does for colliders (D-723), and `zoneId` narrows the field so a taller
 * slab authored into a neighbouring zone is never a candidate under a spawn that is not in this zone — D-770
 * writes `floorTopOf(zone)`, not `floorTopOf(world)`. Records with no usable `bounds` cost nothing but a
 * candidate: unlike `world-colliders.ts`, which throws because the pack gate should have caught a
 * bounds-less blockable record, this is a placement *opinion*, and a bad floor should cost the line a reason
 * rather than cost the boot.
 */
function floorBoxesOf(
  propRecords: readonly unknown[] | undefined,
  zoneId: string | null,
): FloorBox[] {
  const boxes: FloorBox[] = [];
  for (const raw of propRecords ?? []) {
    const prop = asRecord(raw);
    if (prop === null || prop.semanticTag !== "floor") continue;
    if (zoneId !== null && prop.zoneId !== zoneId) continue;
    const min = asRecord(asRecord(prop.bounds)?.min);
    const max = asRecord(asRecord(prop.bounds)?.max);
    if (min === null || max === null) continue;
    const minX = num(min.x);
    const maxX = num(max.x);
    const minZ = num(min.z);
    const maxZ = num(max.z);
    const top = num(max.y);
    if (minX === null || maxX === null || minZ === null || maxZ === null || top === null) continue;
    boxes.push({
      id: typeof prop.id === "string" ? prop.id : "(unidentified floor)",
      minX: Math.min(minX, maxX),
      maxX: Math.max(minX, maxX),
      minZ: Math.min(minZ, maxZ),
      maxZ: Math.max(minZ, maxZ),
      top,
    });
  }
  return boxes;
}

const highest = (boxes: readonly FloorBox[]): FloorBox =>
  boxes.reduce((best, box) => (box.top > best.top ? box : best), boxes[0] as FloorBox);

/** Inclusive on both axes: a spawn authored on a slab's edge stands on that slab. */
const covers = (box: FloorBox, x: number, z: number): boolean =>
  box.minX <= x && x <= box.maxX && box.minZ <= z && z <= box.maxZ;

interface PlacementParts {
  readonly applied: boolean;
  readonly zoneId: string | null;
  readonly spawnId: string | null;
  readonly source: SpawnPlacementSource;
  readonly planX: number;
  readonly planZ: number;
  readonly yawRadians: number;
  readonly floor: FloorBox | null;
  readonly reasons: string[];
  readonly halfHeight: number;
  readonly radius: number;
}

/** The one place the rest formula lives: a floor top, plus the two capsule numbers that make a centre. */
function placementOf(parts: PlacementParts): SpawnPlacement {
  const floorTopY = parts.floor?.top ?? 0;
  const y = floorTopY + parts.halfHeight + parts.radius;
  const position = { x: parts.planX, y, z: parts.planZ };
  return {
    applied: parts.applied,
    zoneId: parts.zoneId,
    spawnId: parts.spawnId,
    source: parts.source,
    x: position.x,
    y,
    z: position.z,
    yawRadians: parts.yawRadians,
    floorTopY,
    floorPropId: parts.floor?.id ?? null,
    reasons: parts.reasons,
    transform: { position, rotation: quaternionFromYaw(parts.yawRadians) },
  };
}

/**
 * Where the capsule goes, given the resolved boot zone's record and the pack's props.
 *
 * Total by construction: nothing throws on a malformed record, and every path returns a pose plus reasons.
 * The only answer that suppresses the `setKinematicTarget` call is "there is no boot zone at all" — moving a
 * capsule to a pose no record asked for is the accident this packet exists to stop.
 */
export function spawnPlacementFor(input: SpawnPlacementInput): SpawnPlacement {
  const { halfHeight, radius } = input.capsule;
  const zone = asRecord(input.zoneRecord);
  if (zone === null) {
    return placementOf({
      applied: false,
      zoneId: null,
      spawnId: null,
      source: "no_zone",
      planX: 0,
      planZ: 0,
      yawRadians: 0,
      floor: null,
      reasons: [
        "no boot zone reached the shell — the pack shipped no zone for boot to resolve, " +
          "so there is no authored spawn to consume",
      ],
      halfHeight,
      radius,
    });
  }

  const zoneId = typeof zone.id === "string" ? zone.id : null;
  const reasons: string[] = [];
  if (zoneId === null) {
    reasons.push(
      "the boot zone record carries no usable `id` — floor records could not be narrowed to a zone",
    );
  }

  const points = spawnPointsOf(zone);
  const fresh = points.find((point) => point.use === FRESH_SESSION_USE);
  const chosen = fresh ?? points[0];
  const source: SpawnPlacementSource =
    chosen === undefined ? "no_spawn" : fresh === undefined ? "first_spawn_point" : "fresh_session";
  if (chosen === undefined) {
    reasons.push(
      `none in ${zoneId ?? "the boot zone"} authors a usable ${FRESH_SESSION_USE} spawn point — ` +
        `the capsule centre keeps a standable default at identity yaw`,
    );
  } else if (fresh === undefined) {
    reasons.push(
      `no ${FRESH_SESSION_USE} spawn point in ${zoneId ?? "the boot zone"} — ` +
        `its first authored spawn (${chosen.id}) decided instead`,
    );
  }

  const planX = chosen?.x ?? 0;
  const planZ = chosen?.z ?? 0;
  const floors = floorBoxesOf(input.propRecords, zoneId);
  const under = floors.filter((box) => covers(box, planX, planZ));
  let floor: FloorBox | null = null;
  if (under.length > 0) {
    floor = highest(under);
  } else if (floors.length > 0) {
    floor = highest(floors);
    reasons.push(
      `no floor in ${zoneId ?? "the boot zone"} covers the spawn plan (${planX}, ${planZ}) — ` +
        `the zone's highest floor (${floor.id}, top ${floor.top}) stood in`,
    );
  } else {
    reasons.push(
      `no floor record is authored in ${zoneId ?? "the boot zone"} — the y datum is 0, ` +
        `so the capsule rests on the plane the ground would be`,
    );
  }

  return placementOf({
    applied: true,
    zoneId,
    spawnId: chosen?.id ?? null,
    source,
    planX,
    planZ,
    yawRadians: chosen?.yawRadians ?? 0,
    floor,
    reasons,
    halfHeight,
    radius,
  });
}

/** Trims `1.1500000000000001` to something a debug line can be read at a glance. */
const fmt = (value: number): string => String(Number(value.toFixed(3)));

/**
 * The `spawn:` line's body — the zone and spawn that decided, the pose applied, and every reason a step was
 * reached and rejected.
 *
 * `zone.north_entrance north_doors — (0, 1.15, -6) yaw 0 (the zone's fresh_session spawn, floor
 * prop.floor.north_entrance_slab_south top 0.2)` on today's first run, and D-770's footnote shape —
 * `spawn: none in zone.crowd_stage … at identity` — when the boot zone authors nothing usable. It is a report
 * note, not a `BootStage`: the same reason `boot()` prints `camera-framing:` and `boot-zone:` by hand.
 */
export function describeSpawnPlacement(placement: SpawnPlacement): string {
  const tail = placement.reasons.length === 0 ? "" : ` — ${placement.reasons.join("; ")}`;
  if (!placement.applied) {
    return `${SOURCE_LABEL.no_zone} — the capsule keeps the pose createCharacter gave it${tail}`;
  }
  const where = `(${fmt(placement.x)}, ${fmt(placement.y)}, ${fmt(placement.z)}) yaw ${fmt(placement.yawRadians)}`;
  const head =
    placement.spawnId === null
      ? `none in ${placement.zoneId ?? "any zone"} — ${where}`
      : `${placement.zoneId} ${placement.spawnId} — ${where}`;
  const floorNote =
    placement.floorPropId === null
      ? "no floor record, y datum 0"
      : `floor ${placement.floorPropId} top ${fmt(placement.floorTopY)}`;
  return `${head} (${SOURCE_LABEL[placement.source]}, ${floorNote})${tail}`;
}
