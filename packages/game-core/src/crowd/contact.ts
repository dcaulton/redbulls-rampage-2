/**
 * Crowd contact (CRWD-003).
 *
 * Canon — `docs/ws5/00_decisions.md` **D-762** ("Crowd members have colliders; contact pushes the member, never the
 * player, and bumps are one port"), and `docs/ws5/01_sequence.md:166-186`'s order-6 exit gate. D-762's four clauses
 * map one-to-one onto this file and `crowd-system.ts`:
 *
 *   - *"sized from its content record's `stance` and scaled by its assigned height"* → {@link crowdCapsuleFor}, whose
 *     only sizing rule is stance × heightScale (**D2**: the whole capsule scales, so height changes reach as well as
 *     height);
 *   - *"resolved in the sim state, not as Rapier crowd bodies"* → everything here is arithmetic on `Vector3`s. Nothing
 *     in this file imports a physics world, reads a clock, or draws a random number, which is what makes the pair
 *     outcome reproducible from (member state, player state, tick) alone;
 *   - *"the crowd member is displaced on the next sim tick, within one body-width"* → {@link crowdPairSeparation}
 *     answers the *smallest* push that ends the overlap, bounded by the sum of the two radii — a body-width — and the
 *     system is the one that applies it;
 *   - *"the bump is one port"* → the caller (the crowd system) owns the episode bookkeeping; this file only says
 *     whether two capsules overlap and by how much, so "one bump" is a statement about ticks, not about geometry.
 *
 * Two conventions meet here and the seam is deliberate. A crowd member's position is a **ground point** — the floor it
 * stands on, the convention `char.schema.json` authors and `crowdCharacterEntities` draws. The player's Rapier
 * transform is a **capsule centre** (`rapier-physics.ts` poses a character at `(0, halfHeight + radius, 0)`). Rather
 * than let the two conventions touch, `apps/web` converts once at the boundary (boot's player source, via the shipped
 * `characterFeetY`) and hands this file ground points for both. {@link CrowdCapsule} therefore stores `base` as a
 * ground point and derives the vertical span from it: `[y + r, y + 2r + 2h]`, the same volume Rapier's
 * `ColliderDesc.capsule(halfHeight, radius)` occupies when posed at `y + r + h`.
 *
 * Deliberately absent, each one a stop condition in `docs/packets/CRWD-003.md`: an `applyImpulse` or any force (the
 * resolution is a position write), member–member contact (D-762's clause is about the player; three lanes at
 * `CROWD_LANE_HALF_WIDTH_METRES` already sit inside each other's default-radius capsules — see note N2), avoidance or a
 * lane change to dodge (a member that hits Roger keeps walking its lane), a new `ColliderShape` kind or any other
 * `packages/shared` edit, and a Rapier body per student.
 */

import type { ColliderShape, Vector3 } from "@rbr2/shared";
import { CROWD_CONTACT_EPSILON_METRES } from "./tuning";

/**
 * The part of a character record's `stance` that a capsule can be built from.
 *
 * The field names are `char.schema.json`'s verbatim (`stance.capsuleRadiusMetres`,
 * `stance.capsuleHalfHeightMetres`) so the number the shell reads off a record and the number the sim stores are one
 * number under one name. `stance.massKg` is deliberately **not** here: mass only matters to a solver, and D-762's
 * resolution has none — nothing is pushed with a force, so nothing has a mass. It stays in the record for the order
 * that first needs one.
 */
export interface CrowdStance {
  /** `stance.capsuleRadiusMetres` — the horizontal reach at `heightScale` 1. */
  readonly capsuleRadiusMetres: number;
  /** `stance.capsuleHalfHeightMetres` — half the cylinder between the two caps, at `heightScale` 1. */
  readonly capsuleHalfHeightMetres: number;
}

/**
 * A student capsule: `char.generic_student*`'s authored stance, read off the pack by `apps/web`.
 *
 * It is a fallback and not a constant to reach for — the numbers come from content, and this is what the sim stands on
 * only when a pack offers a crowd body with no usable stance, or when the shell passed no stance to `createCrowdSystem`
 * at all. It is the shipped record's own numbers rather than an invented body, so the fallback reads as "the crowd is
 * still the authored crowd" rather than "the crowd grew".
 */
export const CROWD_STANCE_FALLBACK: CrowdStance = {
  capsuleRadiusMetres: 0.35,
  capsuleHalfHeightMetres: 0.5,
};

/**
 * An upright capsule standing on a ground point — a member's or the player's, with its size already scaled.
 *
 * `base` is the point the capsule *stands on*, so the vertical span is derived rather than stored: the two cap centres
 * sit at `y + r` and `y + r + 2h`, and the solid occupies `[y, y + 2r + 2h]`. Storing the ground point and deriving the
 * span is what keeps a student's capsule glued to the floor when its authored `y` is the floor, and keeps Roger's
 * derived from a transform this file never has to know is a centre.
 */
export interface CrowdCapsule {
  /** The point the capsule stands on — a **ground point**, never a centre. */
  readonly base: Vector3;
  readonly radiusMetres: number;
  readonly halfHeightMetres: number;
}

/**
 * A member's capsule from its record's stance and the height scale the seed dealt it — **D-762's sizing rule**, and
 * the only place in the repository where a stance becomes a body.
 *
 * **D2's uniform scale**: the radius *and* the half-height multiply by the same `heightScale`, so a `0.85` variant is
 * a smaller person rather than a squashed one, and its horizontal reach shrinks with it — a tall variant and a short
 * one stop an approach at different distances (1.05 × 0.35 = 0.3675 m against 0.85 × 0.35 = 0.2975 m). Scaling only
 * the half-height would leave every student stopping an approach at the same distance and make "size-dependent
 * contact" a comment instead of a measurement.
 *
 * Defensive on both inputs because both arrive from outside the sim: a non-finite or non-positive scale reads as `1`
 * (a zero-radius capsule could never be contacted, which would delete a member from the contact set silently), and an
 * unusable stance dimension falls back to {@link CROWD_STANCE_FALLBACK} rather than to zero.
 */
export function crowdCapsuleFor(stance: CrowdStance, heightScale: number, base: Vector3): CrowdCapsule {
  const scale = Number.isFinite(heightScale) && heightScale > 0 ? heightScale : 1;
  const stanceRadius = stance?.capsuleRadiusMetres;
  const stanceHalfHeight = stance?.capsuleHalfHeightMetres;
  return {
    base: { x: base.x, y: base.y, z: base.z },
    radiusMetres:
      (Number.isFinite(stanceRadius) && (stanceRadius as number) > 0
        ? (stanceRadius as number)
        : CROWD_STANCE_FALLBACK.capsuleRadiusMetres) * scale,
    halfHeightMetres:
      (Number.isFinite(stanceHalfHeight) && (stanceHalfHeight as number) > 0
        ? (stanceHalfHeight as number)
        : CROWD_STANCE_FALLBACK.capsuleHalfHeightMetres) * scale,
  };
}

/**
 * The same body as a `packages/shared` shape — the descriptor **D-762**'s "the same colliderDesc factories" is asking
 * order 7 (`AUTH-003`) to reuse for the monitor.
 *
 * It is the `{ kind: "capsule"; halfHeight; radius }` arm of `ColliderShape` (`packages/shared/src/physics.ts:26-29`),
 * which `IPhysics.addBody` and `IPhysics.queryShape` already accept, so handing it over needs no shared edit and no new
 * kind. Nothing in this row calls it: it exists so the authority's body is sized by the same rule as a student's rather
 * than by a second formula two files away, and `crowd-contact.test.ts` pins its output so the reuse cannot rot.
 */
export function crowdColliderShape(capsule: CrowdCapsule): ColliderShape {
  return { kind: "capsule", halfHeight: capsule.halfHeightMetres, radius: capsule.radiusMetres };
}

/**
 * One capsule and the ground point it travelled from during a tick.
 *
 * The sweep is not refinement, it is the alternative to tunnelling. Roger's run speed is 5.2 m/s
 * (`player/movement.ts`) against a 0.70 m-wide student: a point-instant test at the end of a tick lets him cross a
 * body inside one step (0.087 m at walk, twice that at run, more on a larger `maxSubsteps` delta) and walk on wearing a
 * student's skin. Testing the segment he travelled is exact for two upright capsules translated along a straight line,
 * and costs one point-to-segment distance instead of a per-body loop — which is why `packages/shared` needed no
 * `sweptCapsule` arm: the sweep belongs in the pair test, where the relative motion is known.
 */
export interface SweptCrowdCapsule {
  /** Where the capsule stood at the start of the tick — the previous fixed tick's ground point. */
  readonly from: CrowdCapsule;
  /** Where it stands now. Its size is the one used for reach and for the vertical span. */
  readonly to: CrowdCapsule;
}

/** Wrap a capsule and the ground point it came from; identical points sweep nothing and degenerate to a point test. */
export function crowdCapsuleSweep(current: CrowdCapsule, previousBase: Vector3): SweptCrowdCapsule {
  return {
    from: {
      base: { x: previousBase.x, y: previousBase.y, z: previousBase.z },
      radiusMetres: current.radiusMetres,
      halfHeightMetres: current.halfHeightMetres,
    },
    to: current,
  };
}

/**
 * The smallest ground-plane push that ends a member's overlap with a swept player capsule, or `null` when the pair is
 * not overlapping — **the whole of D-762's contact rule**, and the only geometry in the row.
 *
 * The pair test is a capsule against a *swept* capsule, and for two upright capsules translated along a straight line
 * it collapses to exact two-dimensional maths: the horizontal distance from the member's vertical axis to the player's
 * travel segment, against the sum of the two radii, plus a vertical-span overlap test. Exact, because the axes are both
 * vertical and the relative motion is a straight line; there is no time-stepping inside the tick and no continuous
 * collision detector to configure.
 *
 * Two decisions live in the numbers it returns, and both belong to D-762 rather than to geometry:
 *
 *   - the push is the member's, never the player's ({@link CrowdSeparationOptions}' caller applies it to the member
 *     alone) — the exit gate's "Roger is physically stopped by a body" is the *shell's* half of that bargain, and
 *     note N1 records what it costs;
 *   - the pair ends `epsilonMetres` apart rather than tangent, so the next tick's rounding cannot silently re-open the
 *     contact. Touching exactly (`axisGap === reach`) is *not* contact: the test is strict.
 *
 * The returned vector is bounded by `member.radiusMetres + player.radiusMetres + epsilon` — one body-width — because
 * the deepest possible overlap is the member's axis lying on the player's segment. That bound is the exit gate's "no
 * shove across the corridor", and it holds whatever the input geometry is.
 */
export function crowdPairSeparation(
  member: CrowdCapsule,
  player: SweptCrowdCapsule,
  options: CrowdSeparationOptions = {},
): Vector3 | null {
  const epsilon = Number.isFinite(options.epsilonMetres) && (options.epsilonMetres as number) >= 0
    ? (options.epsilonMetres as number)
    : CROWD_CONTACT_EPSILON_METRES;

  const axes = pairGroundAxes(member, player);
  if (axes === null || axes.gap >= 0) return null;

  const push = -axes.gap + epsilon;
  const normal = axes.axisGap > GROUND_EPSILON_METRES
    ? { x: axes.dx / axes.axisGap, z: axes.dz / axes.axisGap }
    : degenerateSeparationNormal(player, options.fallbackNormal);
  return { x: normal.x * push, y: 0, z: normal.z * push };
}

/**
 * How far apart a member and a swept player capsule are in the ground plane, in metres: negative is overlapping by
 * that much, `0` is touching, positive is a gap. `Number.POSITIVE_INFINITY` means the two volumes cannot meet at all —
 * because their vertical spans miss, or because one of the capsules is not finite and so cannot be located.
 *
 * This is the signed version of the pair test, and the crowd system needs the *sign* rather than a yes/no: the bump
 * episode ends on a release distance (see `crowd-system.ts`'s step 5), not on the first tick that happens to need no
 * push. Without it, Roger shouldering a student down a corridor would read as a fresh contact every tick — the push and
 * the release are both ~1 mm apart at walk speed, 0.02 m per tick — and the one-port promise would be a comment.
 */
export function crowdPairGap(member: CrowdCapsule, player: SweptCrowdCapsule): number {
  const axes = pairGroundAxes(member, player);
  return axes === null ? Number.POSITIVE_INFINITY : axes.gap;
}

/** The ground-plane geometry of a pair: signed gap, and the vector from the player's sweep to the member's axis. */
interface PairGroundAxes {
  readonly gap: number;
  readonly axisGap: number;
  readonly dx: number;
  readonly dz: number;
}

/** `null` when a capsule cannot be located at all, or when the vertical spans miss. */
function pairGroundAxes(member: CrowdCapsule, player: SweptCrowdCapsule): PairGroundAxes | null {
  // A capsule nobody can place — a caller that handed over a non-finite ground point or radius — answers the same `null`
  // as a pair whose spans miss. The alternatives are a `NaN` gap, which the system would read as "not released" and hold
  // an episode open forever, and a `NaN` push, which it would write into a member's contact offset and carry for the
  // rest of the run. `apps/web`'s player source screens its own transforms and `crowd-system.ts` screens the pose it is
  // handed; this is the same promise made locally rather than trusted across a seam.
  const placeable = [
    member.base.x,
    member.base.y,
    member.base.z,
    member.radiusMetres,
    member.halfHeightMetres,
    player.from.base.x,
    player.from.base.y,
    player.from.base.z,
    player.to.base.x,
    player.to.base.y,
    player.to.base.z,
    player.to.radiusMetres,
    player.to.halfHeightMetres,
  ];
  if (!placeable.every((value) => Number.isFinite(value))) return null;

  // Vertical next: two students on a stair and one player below them are not a contact, and treating the spans as
  // infinite would push a member sideways for no reason. Both spans are the *solid* volume above a ground point
  // (`[y, y + 2r + 2h]`), which is the cheap test rather than the exact core-segment one: it is exact for the case all
  // shipped content exercises — everybody standing on the same floor — and errs toward contacting on a staircase, which
  // is the safe direction for a rule whose whole job is "do not walk through people". The player's span is the union of
  // the two sweep endpoints, so a step up or down mid-tick cannot open a hole under the test.
  const memberLow = member.base.y;
  const memberTop = member.base.y + 2 * member.radiusMetres + 2 * member.halfHeightMetres;
  const playerLow = Math.min(player.from.base.y, player.to.base.y);
  const playerTop = Math.max(
    player.from.base.y + 2 * player.from.radiusMetres + 2 * player.from.halfHeightMetres,
    player.to.base.y + 2 * player.to.radiusMetres + 2 * player.to.halfHeightMetres,
  );
  if (memberTop <= playerLow || playerTop <= memberLow) return null;

  const anchor = closestOnGroundSegment(member.base, player.from.base, player.to.base);
  const dx = member.base.x - anchor.x;
  const dz = member.base.z - anchor.z;
  const axisGap = Math.hypot(dx, dz);
  const reach = member.radiusMetres + player.to.radiusMetres;
  return { gap: axisGap - reach, axisGap, dx, dz };
}

export interface CrowdSeparationOptions {
  /** Separation margin; omit for {@link CROWD_CONTACT_EPSILON_METRES}. A test passes a number to probe the boundary. */
  readonly epsilonMetres?: number;
  /**
   * Which way to separate when the member's axis lies exactly on the player's travel segment, where the shortest
   * direction is undefined. `crowd-system.ts` passes the member's own lane normal, so a student steps back onto the
   * side of the corridor it was already standing on instead of across it.
   */
  readonly fallbackNormal?: { readonly x: number; readonly z: number };
}

/** Below this a ground-plane direction carries no information; guards the normalisation below. */
const GROUND_EPSILON_METRES = 1e-9;

/**
 * The nearest point of the ground-plane segment `from`→`to` to `point`.
 *
 * Plain point-to-segment maths — the reason a swept capsule needs no new collider kind: a capsule translated along a
 * straight line is the set of points within `radius` of that segment, so the pair test is one clamp and one hypotenuse.
 * A zero-length segment (a player at rest, or the very first tick, where there is no previous pose to sweep from)
 * clamps to `from` and the test degrades to the ordinary point-instant one rather than dividing by nothing.
 */
function closestOnGroundSegment(point: Vector3, from: Vector3, to: Vector3): { x: number; z: number } {
  const dx = to.x - from.x;
  const dz = to.z - from.z;
  const lengthSq = dx * dx + dz * dz;
  if (lengthSq <= GROUND_EPSILON_METRES * GROUND_EPSILON_METRES) return { x: from.x, z: from.z };
  const along = ((point.x - from.x) * dx + (point.z - from.z) * dz) / lengthSq;
  const t = along < 0 ? 0 : along > 1 ? 1 : along;
  return { x: from.x + dx * t, z: from.z + dz * t };
}

/**
 * Which way to push when the member's axis lies exactly on the player's travel segment and the shortest direction is
 * undefined — a student walked straight down, or Roger ran straight at one and the tick landed them co-axial.
 *
 * The chain is deterministic and terminates on a constant, because "pick whichever side is roomier" would make the
 * outcome depend on the rest of the crowd and break the row's reproducibility gate: the caller's fallback (the member's
 * own lane normal, so it steps back onto the side it was already standing on), else the perpendicular of the player's
 * travel — `(dz, −dx)`, which for a player running due north (`+z`) is `+x` — else `+x` outright. `+z` is deliberately
 * never the answer on its own: the shipped corridor's route runs along `z`, so a push along it would shove the student
 * down the route and read as the contact having picked a new waypoint.
 */
function degenerateSeparationNormal(
  player: SweptCrowdCapsule,
  fallback: { readonly x: number; readonly z: number } | undefined,
): { x: number; z: number } {
  if (fallback !== undefined && Number.isFinite(fallback.x) && Number.isFinite(fallback.z)) {
    const length = Math.hypot(fallback.x, fallback.z);
    if (length > GROUND_EPSILON_METRES) return { x: fallback.x / length, z: fallback.z / length };
  }
  const dx = player.to.base.x - player.from.base.x;
  const dz = player.to.base.z - player.from.base.z;
  const length = Math.hypot(dx, dz);
  if (length > GROUND_EPSILON_METRES) return { x: dz / length, z: -dx / length };
  return { x: 1, z: 0 };
}
