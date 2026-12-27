/**
 * Crowd system (CRWD-001, extended by CRWD-002).
 *
 * Canon — `docs/ws4/00_decisions.md` **D-749** ("The crowd is spawned up to target, walks authored
 * routes, and despawns"), and `docs/ws4/01_sequence.md:108-124`'s order-4 exit gate. D-749 states the
 * whole algorithm in five clauses, and this file is those clauses and nothing else:
 *
 *   - spawn up to `crowd.targetCount`, the first `CROWD_INITIAL_BATCH` at `t = 0`, the rest staggered
 *     over `arrivalWindowSeconds / targetCount` (`crowdArrivalTimesSeconds`, and SC-2 of
 *     `docs/packets/CRWD-001.md` for why that span is the one D-749's own exit gate can satisfy);
 *   - walk the `crowd.routes` polyline linearly at a constant speed (`CROWD_WALK_SPEED_MPS` until F-1
 *     lands a speed in the record), advancing *along* the polyline rather than *to* a waypoint, so a
 *     tick that crosses a corner spends its leftover metres on the next segment;
 *   - turn to face the next waypoint — instantly, because ANIM-001 owns smoothing (SC-7);
 *   - retire at the last waypoint, reported on `snapshot().removed`, and re-admit at the first only
 *     while the zone is active and the target is unmet;
 *   - render-only: no physics body, no collider, no push, no reaction to the player. D-749 is explicit
 *     ("they are render-only entities that do not participate in gameplay"), and `01_sequence.md:279-281`
 *     hands blocking/pushing to a physics packet.
 *
 * Deliberately absent, each one a stop condition: an event on the bus (there is no crowd channel in
 * `packages/shared/src/events.ts`, and inventing one is not this row's contract change), a physics body,
 * obstacle avoidance or pathfinding (routes are straight segments — a member walks *through* anything
 * not on its polyline), the authority state machine (AUTH-001, order 6, gives this shape a body with
 * intents, and shares `authorities/movement` with it already), save state, HUD, LOD.
 *
 * The system owns the state and reports it; `apps/web` draws it. `@rbr2/game-core` has never read a
 * content record and still does not — the shell parses `zone.crowd` (`crowdBlockOf` in
 * `apps/web/src/renderer-setup.ts`) and hands plain numbers to `createCrowdSystem`, the boundary
 * PRNK-002 DEV-1 recorded.
 *
 * **CRWD-002** adds the crowd's *who* and *where across the corridor* on the same boundary, per
 * `docs/ws5/00_decisions.md` **D-761** ("The crowd is lanes, three bodies and a seed; twins are the seed
 * twice"): a signed lateral lane offset per member (`crowd/tuning.ts`, three lanes round-robin over the one
 * authored polyline), a body id dealt out of a pool the shell hands in under a per-zone seed, a height scale
 * from the record's authored menu, and one adjacent twin pair per zone that shares both. The three additions
 * arrive as state on the member and one count on the snapshot; the shell reads them and nothing else changes,
 * which is why D-749's five clauses above still describe this file's tick.
 */

import type { Vector3 } from "@rbr2/shared";
import type { FixedLoopSystem } from "../core/fixed-loop";
import { distanceBetween, moveToward } from "../authorities/movement";
import {
  CROWD_CONTACT_RELEASE_METRES,
  CROWD_CONTACT_RECOVERY_METRES_PER_SECOND,
  crowdArrivalTimesSeconds,
  crowdHeightScaleFor,
  crowdLaneFor,
  crowdLaneOffsetMetresFor,
  crowdTwinStartIndex,
  crowdVariantIndexFor,
  usableCount,
  usableRoute,
  usableSpeedMps,
  type CrowdPriority,
} from "./tuning";
import {
  CROWD_STANCE_FALLBACK,
  crowdCapsuleFor,
  crowdCapsuleSweep,
  crowdPairGap,
  crowdPairSeparation,
  type CrowdCapsule,
  type CrowdStance,
  type SweptCrowdCapsule,
} from "./contact";

/** Below this a tick has no metres left to spend; guards the segment loop against float residue. */
const EPSILON_METRES = 1e-9;

/** One student walking its route, as the shell sees it. */
export interface CrowdMember {
  /** The entity key the shell draws this student under — `idPrefix` plus the student's index. */
  readonly id: string;
  /** Which of the `targetCount` release slots this student fills; an identity, never reused. */
  readonly index: number;
  /** How many routes this student has already completed; 0 on its first. */
  readonly lap: number;
  /**
   * Where the student is **on its authored polyline**, unshifted by its lane.
   *
   * D-749's clause 2 is about the route, and CRWD-001's corridor test reads this field to prove the system
   * never invents a route of its own; the lane is an offset *from* it, reported beside it rather than folded
   * into it. Draw {@link lanePosition}.
   */
  readonly position: Vector3;
  /** Facing, `atan2(x, z)` — PLY-004's convention (`player/movement.ts:243-249`), so a heading here is comparable with Roger's. */
  readonly yawRadians: number;
  /** Index of the waypoint this student walked *from*; `route.length - 1` marks one standing at the end. */
  readonly waypointIndex: number;
  /** Which of the three lanes this student owns: `0`, `+1` or `-1` (D-761, `CROWD_LANE_PATTERN`). */
  readonly lane: number;
  /** `lane` in metres — the signed lateral offset from `position` that {@link lanePosition} applies. */
  readonly laneOffsetMetres: number;
  /** `position` shifted sideways by {@link laneOffsetMetres} and then by the contact push — the point the shell places the entity at. */
  readonly lanePosition: Vector3;
  /**
   * The `char.*` record this student is drawn as, dealt from the shell's `variantPool`.
   *
   * `null` when the pack offered no crowd body: the shell then draws its labelled capsule fallback rather
   * than inventing an id nothing declares (D-735).
   */
  readonly bodyAssetId: string | null;
  /**
   * Height multiplier inside the record's authored `heightScaleRange`, for the student's look.
   *
   * Sim state only for now: `@rbr2/shared`'s `RenderEntity`/`Transform` have no scale channel, and
   * `packages/shared` is Architecture-owned — see this packet's PR. `CRWD-003` sizes colliders from it.
   */
  readonly heightScale: number;
  /** The id shared by the zone's one twin pair, or `null` for a student standing on its own (D-761). */
  readonly twinId: string | null;
  /**
   * The contact capsule's radius — the record's `stance.capsuleRadiusMetres` × {@link heightScale} (D-762, **D2**).
   *
   * Reported so the contact rule is checkable from the outside: a tall variant and a short variant have different
   * numbers here, which is the whole of "size-dependent contact", and a test can read the reach without reaching into
   * `contact.ts`. No Rapier body is ever built from it — the pair maths is sim state (D-762).
   */
  readonly radiusMetres: number;
  /** The contact capsule's half-height — `stance.capsuleHalfHeightMetres` × {@link heightScale}. */
  readonly halfHeightMetres: number;
  /**
   * How far this student currently stands from its lane point because of contact, in metres, with sign carried in the
   * vector rather than here. `0` is a student standing in its lane, untouched.
   *
   * This is the only spatial consequence of contact in the row, and it is deliberately **not** folded into
   * {@link position}: that field is the authored-route point CRWD-001's corridor test reads, and **D1**'s "the walk
   * still happens" means a push must never be able to move it. {@link lanePosition} is the point plus the lane plus this.
   */
  readonly contactOffsetMetres: number;
  /** Whether this student is in the middle of a contact episode right now — the flag that keeps `onBump` to one per episode. */
  readonly inContact: boolean;
}

/**
 * The player's body, in the crowd's own convention, handed in by the shell each tick.
 *
 * `apps/web` owns this because it is the only one who knows what the player *is*: the crowd system stays content-blind
 * (CRWD-001's boundary) and must not learn to read `char.roger`'s record or a physics world. `groundPoint` is a
 * **ground point**, not the capsule centre `IPhysics.getTransform` answers — `boot.ts` converts it with the shipped
 * `characterFeetY` so the two conventions never meet inside the sim, and `contact.ts` can treat both bodies as standing
 * on the floor they are given.
 */
export interface CrowdPlayerPose {
  /** Where the player stands — the floor under the capsule, `{x, y, z}` with `y` the floor height. */
  readonly groundPoint: Vector3;
  /** The player capsule's radius — `stance.capsuleRadiusMetres` of the player's record, unscaled. */
  readonly radiusMetres: number;
  /** The player capsule's half-height. */
  readonly halfHeightMetres: number;
}

/** Read once per fixed tick, after the walk, so contact uses the pose the player is standing in. */
export interface CrowdPlayerSource {
  /**
   * The player's pose, or `null` when there is no player to collide with yet.
   *
   * `null` is not an error and not a zero: a boot that has not spawned the character, or a headless harness with no
   * physics at all, resolves no contacts and reports zero bumps rather than placing students against an origin.
   */
  pose(): CrowdPlayerPose | null;
}

/**
 * One contact episode, as delivered to {@link CrowdSystemOptions.onBump} — **D-763**'s "the bump is one port".
 *
 * The payload is what an apology line needs and nothing else: who, where, and how hard. `speedMps` is measured across
 * fixed ticks (the relative ground-plane displacement of the two bodies divided by the tick), never by a wall-clock
 * read, so the same collision in the same loop reports the same number on every machine and in every recording.
 */
export interface CrowdBump {
  /** The member that was hit — its entity id, so the consumer never has to know the release-slot ordering. */
  readonly memberId: string;
  /** Where the member stood when the contact began — a ground point, on the same convention as {@link CrowdMember.position}. */
  readonly position: Vector3;
  /** Closing speed in metres per second: `0` is two bodies meeting at rest, a run into a standing student is ~5.2. */
  readonly speedMps: number;
}


export interface CrowdSnapshot {
  /** What the zone asked for (`crowd.targetCount`), after the same usability filter the schedule uses. */
  readonly target: number;
  /** How many are on the route right now — the number the `crowd:` overlay prints. */
  readonly live: number;
  /**
   * How many distinct bodies the live members are wearing — the `· 3 bodies` of `crowd: 6 of 6 · 3 bodies`.
   *
   * Counted off the members rather than the pool, so a zone three-quarters released reports the variety the
   * player can actually see, and a crowd with no authored bodies reports `0` — which is the shell's cue to
   * leave the suffix off rather than claim "0 bodies" on screen.
   */
  readonly distinctBodyCount: number;
  readonly elapsedSeconds: number;
  readonly members: readonly CrowdMember[];
  /** Entity ids retired by the tick that produced this snapshot: the shell's cue for `IRenderer.removeEntity`. */
  readonly removed: readonly string[];
  /**
   * Contact episodes the system has reported since it was created — the `· N bumps` of the `crowd:` segment.
   *
   * A running total, not a per-tick count, because the number a human wants off the overlay is "has the crowd been
   * touched at all, and how many times", and a per-tick figure would be `0` in every frame but the one where a body
   * actually closed. Like `distinctBodyCount`, zero means the shell leaves the suffix off rather than print "0 bumps".
   */
  readonly bumpCount: number;
  /** Members that began a contact episode on the tick that produced this snapshot — usually empty, and not the count above. */
  readonly bumped: readonly string[];
}

export interface CrowdSystemOptions {
  /** `crowd.targetCount` as authored; 0 or unusable means an inert system (SC-8: and no overlay segment). */
  readonly targetCount: number;
  /** `crowd.arrivalWindowSeconds`, optional in the schema. */
  readonly arrivalWindowSeconds?: number;
  /** `crowd.priority`, optional in the schema; `boot` fills at once, anything else staggers. */
  readonly priority?: CrowdPriority;
  /** `crowd.routes` — one polyline. Fewer than two usable waypoints spawns nothing: there is no direction to face. */
  readonly route: readonly Vector3[];
  /** Overrides `CROWD_WALK_SPEED_MPS`; F-1 records why the default is not authored. */
  readonly speedMps?: number;
  /**
   * The bodies the crowd may wear — `char.*` ids, in the order the character pack declares them.
   *
   * CRWD-002: the shell builds this by filtering `charPack.characters` for `tags` containing `crowd`
   * (`crowdBodiesFor` in `apps/web/src/renderer-setup.ts`); the sim only sees strings and stays
   * content-blind. Empty means the pack has no crowd body: every member then reports
   * `bodyAssetId: null` and the shell draws its capsule fallback.
   */
  readonly variantPool?: readonly string[];
  /** Seed the bodies and height scales are dealt from — `crowdVariantSeedFor(zone.id)` (D-761). */
  readonly variantSeed?: number;
  /** The record's authored `variation.heightScaleRange`; omitted means {@link CROWD_HEIGHT_SCALE_RANGE}. */
  readonly heightScaleRange?: readonly [number, number];
  /** Entity-id prefix; `boot` passes one carrying the zone id so a draw-call dump says which zone a student belongs to. */
  readonly idPrefix?: string;
  /** Zone-active flag (SC-5). `false` stops re-admissions; students already walking finish their route. */
  readonly active?: boolean;
  /**
   * The stance the crowd's capsules are sized from — the `stance` of the record its members wear, read off the pack.
   *
   * CRWD-003 / **D-762**: "sized from its content record's `stance`". The field names are `char.schema.json`'s own, and
   * the numbers stay content's: this row is the first code in the repository to read `stance` at all, and it reads it in
   * `apps/web` so `@rbr2/game-core` stays content-blind (CRWD-001's boundary, PRNK-002 DEV-1's reason).
   *
   * One stance for the crowd, not one per member, and that is a real limit rather than a finished design: the shipped
   * three crowd records author identical numbers, the pool the shell already deals is by index, and a per-member stance
   * map would be a second pool to keep in step with the first. Note N3 in `docs/packets/CRWD-003.md` files it. Omitted
   * means `CROWD_STANCE_FALLBACK`, which is the shipped record's own numbers.
   */
  readonly crowdStance?: CrowdStance;
  /**
   * Where the player is — the port **D-762**'s contact needs and the crowd must not own.
   *
   * Omitted means the system resolves no contacts at all: it walks, releases and retires exactly as CRWD-001 shipped,
   * and reports zero bumps. That is what keeps a headless harness or a zone with no player in it from inventing a body
   * at the origin for the crowd to lean on.
   */
  readonly player?: CrowdPlayerSource;
  /**
   * The bump port — one call per contact episode (**D-763**: "the bump is one port, not four events").
   *
   * Not an event-bus channel: `packages/shared/src/events.ts` has no crowd channel, adding `crowd.bumped` is refused by
   * D-763, and `packages/shared` is Architecture-owned. Subscription is the narrowest seam that gets order 8's bark
   * director what it needs, and order 8 is not written yet, so nothing here may assume a subscriber exists.
   */
  readonly onBump?: (bump: CrowdBump) => void;

}

export interface CrowdSystem extends FixedLoopSystem {
  /** The state the shell draws: who is on the route, and who left on this tick. */
  snapshot(): CrowdSnapshot;
  /** Entity ids on the route, in student-index order. */
  entityIds(): string[];
  /** Set zone activity without dropping the system — N-4's seam for a future zone transition. */
  setActive(active: boolean): void;
  /**
   * Attach a bump listener and get its unsubscribe handle — **D8**'s port shape: a subscription on the system, not an
   * event, and not the drain-once event log.
   *
   * Listeners run in subscription order inside the tick that opened the episode, and each call is guarded, so a
   * consumer that throws costs itself the one bump and nothing else. `BARK-002` (order 8) attaches through this rather
   * than through {@link CrowdSystemOptions.onBump}, which is the composition root's one-liner; both feed the same list,
   * so a bump is delivered once per listener.
   */
  onBump(listener: (bump: CrowdBump) => void): () => void;
}

interface Student {
  index: number;
  lap: number;
  waypointIndex: number;
  position: Vector3;
  yawRadians: number;
  /* --- assigned once, at admission, from the index alone: lane, body, height, twin (D-761). --- */
  lane: number;
  laneOffsetMetres: number;
  bodyAssetId: string | null;
  heightScale: number;
  twinId: string | null;
  /** Set on the tick the student reaches the last waypoint; retired at the start of the next. */
  arrived: boolean;
  /* --- CRWD-003: the contact body and where the last push left it. Sized at admission from stance × height. --- */
  radiusMetres: number;
  halfHeightMetres: number;
  /**
   * The accumulated push, in metres, relative to the student's lane point. Never applied to `position` (**D1**), and
   * never negative-of-itself: the recovery glide shrinks it toward zero and the clamp in `resolveContact` refuses a
   * glide that would re-enter the player, so it is monotone in both directions — which is what "no jitter" means here.
   */
  contactOffset: Vector3;
  /** Whether a contact episode is open. The episode closes on a release distance, not on a tick that needed no push. */
  inContact: boolean;
  /** Where the student stood (lane point plus offset) at the end of the previous tick — the bump speed's other half. */
  previousGround: Vector3 | null;
}

function copyVector(v: Vector3): Vector3 {
  return { x: v.x, y: v.y, z: v.z };
}

/**
 * `position` moved sideways across the direction of travel — the lane, in world space.
 *
 * Facing is `atan2(x, z)`, so forward is `(sin yaw, 0, cos yaw)` and the unit normal `(cos yaw, 0, −sin yaw)`
 * is orthogonal to it in the ground plane. Concretely: a student walking due north (`yaw = 0`, `+z`) with a
 * `+0.45 m` offset stands at `x = +0.45`, i.e. the lane to the east of the polyline. The authored `y` is
 * carried through untouched — lanes are a ground-plane idea, and D-749's clause 2 says this system never
 * invents a height.
 */
function laneShifted(position: Vector3, yawRadians: number, offsetMetres: number): Vector3 {
  if (offsetMetres === 0) return copyVector(position);
  return {
    x: position.x + Math.cos(yawRadians) * offsetMetres,
    y: position.y,
    z: position.z - Math.sin(yawRadians) * offsetMetres,
  };
}

/**
 * Facing for a step from `from` to `to`, keeping the previous heading for a zero-length step.
 *
 * `atan2(x, z)` is not invented here: it is PLY-004's `+Z→+X` facing convention
 * (`player/movement.ts:243-249`), so Roger's yaw and a student's yaw mean the same direction.
 */
function yawTowards(from: Vector3, to: Vector3, previous: number): number {
  const dx = to.x - from.x;
  const dz = to.z - from.z;
  if (dx === 0 && dz === 0) return previous;
  return Math.atan2(dx, dz);
}

/** The origin, for the calls that need *a* base for a capsule and care only about its size. */
const ORIGIN: Vector3 = { x: 0, y: 0, z: 0 };

/** A student standing in its lane: no contact push. Returned rather than mutated into, because `Vector3` is read-only. */
const ZERO_OFFSET: Vector3 = { x: 0, y: 0, z: 0 };

/** A point plus an offset, keeping the point's own height — the offset is a ground-plane vector. */
function plusOffset(point: Vector3, offset: Vector3): Vector3 {
  return { x: point.x + offset.x, y: point.y + offset.y, z: point.z + offset.z };
}

/** The lane point — authored route point plus lane — with no contact term. */
function lanePointOf(student: Student): Vector3 {
  return laneShifted(student.position, student.yawRadians, student.laneOffsetMetres);
}

/**
 * Where a student's feet actually are: the authored route point, then the lane, then the contact push.
 *
 * The three terms are separate on purpose (**D1**, **D9**). `position` is the walk's answer and CRWD-001's corridor test
 * reads it, so a push can never move it; the lane is the route's answer and nothing in this row changes it; only the
 * third term belongs to contact, which is why `contactOffsetMetres` is the field a test asserts a push in, and why "the
 * walk still happens" and "the bump still happened" are both true of the same student in the same tick.
 */
function drawnGroundOf(student: Student): Vector3 {
  return plusOffset(lanePointOf(student), student.contactOffset);
}

/** The contact capsule a student occupies at a given ground point: that point, plus the size admission gave it. */
function capsuleAt(student: Student, base: Vector3): CrowdCapsule {
  return { base, radiusMetres: student.radiusMetres, halfHeightMetres: student.halfHeightMetres };
}

/**
 * Whether a pose the shell handed out actually describes a body — every coordinate and radius finite.
 *
 * `apps/web`'s source screens the transform it reads off the rig and hands out `null` rather than a `NaN`; the seam is
 * per-tick and unenforced, so the sim screens it too rather than trusting it. See `resolveContact` for what a pose that
 * fails this is treated as.
 */
function placeablePose(pose: CrowdPlayerPose): boolean {
  const { x, y, z } = pose.groundPoint;
  return (
    Number.isFinite(x) &&
    Number.isFinite(y) &&
    Number.isFinite(z) &&
    Number.isFinite(pose.radiusMetres) &&
    Number.isFinite(pose.halfHeightMetres)
  );
}

/**
 * The entity-id prefix for a zone's crowd — `crowd.hallway_north_1` for `zone.hallway_north_1`.
 *
 * The `zone.` strip only keeps the id readable in a draw-call dump. A crowd id deliberately does **not**
 * start with `char.`: a content character id is a *unique* entity id (D-734), and six students share one
 * record, so minting `char.generic_student` six times would put six entities under one key (SC-6). Living
 * outside that namespace is also what keeps these out of `test/character-binding-boot.test.ts`'s NPC census.
 */
export function crowdIdPrefixFor(zoneId: string): string {
  return `crowd.${zoneId.startsWith("zone.") ? zoneId.slice("zone.".length) : zoneId}`;
}

/**
 * The zone's ambient crowd: release schedule, polyline walker, retirement and re-admission.
 *
 * Tick order is the design, not an accident (SC-5): retire those that finished on the previous tick, release
 * whoever the schedule says is due, then walk everyone still on the route. Retiring at the *start* of the
 * tick after the arrival is what makes the despawn observable — the snapshot in which a student arrives still
 * shows it standing at the route's last waypoint, which is the last thing the renderer draws of it, and its
 * id is absent from exactly the next snapshot. Re-admission waits for that gap too (`respawnDue` is drained a
 * tick after the drop), so a lapping student is one removal plus one fresh appearance rather than a
 * same-tick swap the shell could not see.
 */
export function createCrowdSystem(options: CrowdSystemOptions): CrowdSystem {
  const target = usableCount(options.targetCount);
  const route = usableRoute(options.route);
  const speedMps = usableSpeedMps(options.speedMps);
  const arrivals = crowdArrivalTimesSeconds({
    targetCount: target,
    arrivalWindowSeconds: options.arrivalWindowSeconds,
    priority: options.priority,
  });
  const idPrefix = typeof options.idPrefix === "string" && options.idPrefix.length > 0 ? options.idPrefix : "crowd";

  /* --- CRWD-002: who wears what, and where across the corridor. All of it is (index, seed) — no RNG. --- */
  const seed = Number.isFinite(options.variantSeed) ? (options.variantSeed as number) >>> 0 : 0;
  const variantPool = (options.variantPool ?? []).filter(
    (bodyId) => typeof bodyId === "string" && bodyId.length > 0,
  );
  // One pair per zone, at a lane-adjacent start the seed picks; `null` for a crowd too small to pair.
  const twinStart = crowdTwinStartIndex({ seed, targetCount: target });
  const twinId = twinStart === null ? null : `${idPrefix}.twin.${twinStart}`;

  /**
   * The release slot whose body and height a member wears — the second twin wears the first twin's.
   *
   * D-761's "twins are the seed twice" is this one line: the seed picks the pair, and the second half of it
   * draws from the first half's slot instead of its own. Nothing else about the two differs — same lane
   * maths, same lap behaviour, two entities.
   */
  function appearanceSlotFor(index: number): number {
    return twinStart !== null && index === twinStart + 1 ? twinStart : index;
  }

  /** The body a release slot wears; `null` when the pack offered nothing for the crowd to wear. */
  function bodyFor(index: number): string | null {
    if (variantPool.length === 0) return null;
    const slot = appearanceSlotFor(index);
    return variantPool[crowdVariantIndexFor({ seed, memberIndex: slot, poolSize: variantPool.length })] ?? null;
  }

  /** The height scale a release slot gets — drawn from the same slot, so a pair shares body *and* height. */
  function heightFor(index: number): number {
    return crowdHeightScaleFor({
      seed,
      memberIndex: appearanceSlotFor(index),
      range: options.heightScaleRange,
    });
  }

  /* --- CRWD-003: what the students are made of, and who they can be pushed by. Still no RNG, no clock, no world. --- */
  const stance = options.crowdStance ?? CROWD_STANCE_FALLBACK;
  const playerSource = options.player ?? null;
  /**
   * The bump listeners — **D8**'s "subscription on the system, not an event".
   *
   * A copy-on-dispatch list, because D8 requires listeners to be called *in subscription order* and a listener that
   * unsubscribes another (or itself) mid-bump is legal: order 8's bark director and the debug panel can both be
   * attached, and the second must not be skipped because the first detached the first. The option seed is the shell's
   * one-line wiring; {@link CrowdSystem.onBump} is the seam a later consumer attaches through.
   */
  const bumpListeners: Array<(bump: CrowdBump) => void> = options.onBump === undefined ? [] : [options.onBump];

  /** Deliver one bump to every listener, in subscription order, with each call guarded (**D8**'s last clause). */
  function publishBump(bump: CrowdBump): void {
    for (const listener of bumpListeners.slice()) {
      try {
        listener(bump);
      } catch {
        // A throwing consumer is that consumer's bug, and the fixed loop does not unwind for it: a bark line that
        // cannot be phrased must not cost the tick's remaining members their bump, nor the loop its next frame.
        // `GameEventBus.emit` (`core/event-bus.ts:91-102`) takes the same line; the crowd has no reporter port to
        // hand the error to, so the failure is swallowed here and N5 in the packet files that as a limit.
      }
    }
  }

  /**
   * The contact capsule a release slot is built from — **D-762**'s sizing rule, applied once at admission.
   *
   * Sized from the slot rather than per tick because the answer must not drift within a lap: a student who laps and is
   * re-admitted is wearing the same body at the same size in the same lane, and a capsule that resized on the way round
   * would silently change the crowd's reach. The base point is a placeholder here on purpose — the *position* of a
   * capsule is the lane point at resolution time, and only its size belongs to the slot.
   */
  function capsuleDimsFor(index: number): { radiusMetres: number; halfHeightMetres: number } {
    const sized = crowdCapsuleFor(stance, heightFor(index), ORIGIN);
    return { radiusMetres: sized.radiusMetres, halfHeightMetres: sized.halfHeightMetres };
  }

  // A one-point route has no direction to face, so the system ticks, reports zero members and stays inert
  // rather than placing students at a point with a made-up heading.
  const walkable = route.length >= 2;
  const slots = Math.max(target, arrivals.length);

  let active = options.active ?? true;
  let elapsedSeconds = 0;
  let releasedCount = 0;
  let bumpCount = 0;
  let bumpedThisTick: string[] = [];
  /** The player's ground point at the end of the previous tick — the other half of the bump's closing speed. */
  let previousPlayerGround: Vector3 | null = null;
  const students: (Student | null)[] = new Array<Student | null>(slots).fill(null);
  const lapsFinished: number[] = new Array<number>(slots).fill(0);
  let removedThisTick: string[] = [];
  let respawnDue: number[] = [];
  let respawnNext: number[] = [];

  const idFor = (index: number): string => `${idPrefix}.${index}`;

  /**
   * Spend `budget` metres walking `student` along the polyline.
   *
   * Leftover budget carries into the next segment, which is what keeps the speed constant across a corner
   * instead of losing the remainder of the tick at every waypoint — the difference between "the authored
   * speed" and "roughly the authored speed, minus a waypoint's worth of rounding". `moveToward` returns the
   * waypoint *exactly* when a step would overshoot (`authorities/movement.ts:45-47`: "Arriving short of the
   * target returns the target itself"), so arrival is an equality test, not an epsilon comparison.
   */
  function advance(student: Student, budget: number): void {
    let remaining = budget;
    let segments = route.length; // at most one iteration per segment; also breaks a zero-length segment.
    while (remaining > EPSILON_METRES && student.waypointIndex < route.length - 1 && segments-- > 0) {
      const destination = route[student.waypointIndex + 1] as Vector3;
      const from = student.position;
      const next = moveToward(from, destination, remaining);
      const moved = distanceBetween(from, next);
      student.position = next;
      remaining -= moved;
      if (moved > 0) student.yawRadians = yawTowards(from, destination, student.yawRadians);
      const arrivedHere = next.x === destination.x && next.y === destination.y && next.z === destination.z;
      if (!arrivedHere) return; // mid-segment: this tick's metres are spent.
      if (student.waypointIndex + 1 === route.length - 1) {
        student.arrived = true; // stands at the terminal waypoint until next tick's retirement.
        return;
      }
      student.waypointIndex += 1;
      // Turn to face the new segment immediately, so a snapshot taken at the corner already carries the
      // heading the renderer should show. ANIM-001 owns making this look like a turn (SC-7).
      student.yawRadians = yawTowards(student.position, route[student.waypointIndex + 1] as Vector3, student.yawRadians);
    }
  }

  function admit(index: number, lap: number): void {
    const first = route[0] as Vector3;
    students[index] = {
      index,
      lap,
      waypointIndex: 0,
      position: copyVector(first),
      yawRadians: yawTowards(first, route[1] as Vector3, 0),
      // CRWD-002: lane, body, height and twin come from the slot alone, so a student that laps and returns
      // is wearing the same body in the same lane — the crowd is stable across laps, not redrawn each time.
      lane: crowdLaneFor(index),
      laneOffsetMetres: crowdLaneOffsetMetresFor(index),
      bodyAssetId: bodyFor(index),
      heightScale: heightFor(index),
      twinId: twinStart !== null && (index === twinStart || index === twinStart + 1) ? twinId : null,
      arrived: false,
      // CRWD-003: the contact body, sized from the stance and this slot's height (**D-762**), and a push that starts at
      // nothing. A student admitted into a body already standing at the first waypoint is *not* treated as having been
      // shoved there — `inContact` opens only on a resolved overlap, so a release never barks.
      ...capsuleDimsFor(index),
      contactOffset: { x: 0, y: 0, z: 0 },
      inContact: false,
      previousGround: null,
    };
  }

  /**
   * Shrink a student's push back toward its lane at the recovery rate — and refuse a step that would put it back inside
   * the body it was just pushed out of.
   *
   * The refusal is what stops recovery re-opening the contact it is unwinding: gliding home unchecked would walk the
   * student back into Roger's capsule, get pushed out again next tick, and draw a sawtooth at exactly the amplitude the
   * packet's exit gate calls jitter. Holding position for a tick costs nothing visible — the student stands where it was
   * already standing. `sweep === null` means there is nothing to refuse, so the glide runs free.
   */
  function glideHome(student: Student, step: number, sweep: SweptCrowdCapsule | null): Vector3 {
    const { x, y, z } = student.contactOffset;
    const distance = Math.hypot(x, y, z);
    if (distance <= 0) return ZERO_OFFSET;
    const remaining = Math.max(0, distance - CROWD_CONTACT_RECOVERY_METRES_PER_SECOND * Math.max(0, step));
    const scale = remaining === 0 ? 0 : remaining / distance;
    if (scale === 0) return ZERO_OFFSET;
    const candidate: Vector3 = { x: x * scale, y: 0, z: z * scale };
    if (sweep !== null && crowdPairSeparation(capsuleAt(student, plusOffset(lanePointOf(student), candidate)), sweep) !== null) {
      return student.contactOffset;
    }
    return candidate;
  }

  /**
   * The bump's `speedMps`: how fast the two bodies came together across the tick that opened the episode.
   *
   * Ground plane only — a stair does not make a softer bump — and measured between two fixed ticks rather than read off
   * a wall clock, which is the difference between a number order 8 can pick a bark line from and a number that changes
   * with frame rate. `0` when either body has no previous tick to measure from, which is the true answer for a student
   * admitted this tick or a player who has just spawned.
   */
  function closingSpeed(
    memberPrevious: Vector3 | null,
    memberNow: Vector3,
    playerPrevious: Vector3 | null,
    playerNow: Vector3,
    step: number,
  ): number {
    if (step <= 0 || memberPrevious === null || playerPrevious === null) return 0;
    const dx = memberNow.x - memberPrevious.x - (playerNow.x - playerPrevious.x);
    const dz = memberNow.z - memberPrevious.z - (playerNow.z - playerPrevious.z);
    return Math.hypot(dx, dz) / step;
  }

  /**
   * CRWD-003 step 5 — crowd/player contact, after the walk and before the snapshot (**D1**, **D9**).
   *
   * The order is load-bearing. Contact reads the position the walk produced, so a student released and walked on this
   * tick is resolved where it now stands rather than where it was admitted; and it writes `contactOffset` before the
   * snapshot reads it, so the pair the shell draws and the pair the sim resolved are the same pair. Resolved the other
   * way round, a body would be drawn one push behind, which is how "no jitter" turns into "vibrates".
   *
   * Only the member moves (**D9**): what `crowdPairSeparation` returns is added to `contactOffset` and nowhere else. No
   * impulse reaches `IPhysics`, so Roger's walk is untouched by what he walked into — stopping the player is a design
   * decision this row does not get to make (packet note N4).
   */
  function resolveContact(step: number): void {
    bumpedThisTick = [];
    const handed = playerSource === null ? null : playerSource.pose();
    // A pose the sim cannot place — a non-finite ground point or radius from a shell mid-transform — is answered exactly
    // as no player at all is. Screening it here rather than downstream is what keeps `previousPlayerGround` finite: one
    // bad frame would otherwise be swept into every later tick and quietly kill contact for the rest of the run, and the
    // pair maths would read an unscreened `NaN` as a body wherever the segment arithmetic happened to land.
    const pose = handed !== null && placeablePose(handed) ? handed : null;
    // The player's travel across this tick is swept into one capsule, so a fast frame cannot put him *through* a student
    // between two poses (D-762). On the first tick there is no previous pose to sweep from and the sweep degenerates to
    // the capsule he is standing in — the honest answer rather than a guessed one.
    const sweep = pose === null
      ? null
      : crowdCapsuleSweep(
          {
            base: pose.groundPoint,
            radiusMetres: pose.radiusMetres,
            halfHeightMetres: pose.halfHeightMetres,
          },
          previousPlayerGround ?? pose.groundPoint,
        );
    const playerPrevious = previousPlayerGround;
    if (pose !== null) previousPlayerGround = copyVector(pose.groundPoint);

    for (let index = 0; index < students.length; index += 1) {
      const student = students[index];
      if (student === undefined || student === null) continue;
      const lanePoint = lanePointOf(student);
      const ground = plusOffset(lanePoint, student.contactOffset);

      if (pose === null || sweep === null) {
        // No player to be pushed by: no episode can open, and a push left over from a player who has since despawned
        // glides home on its own. It is *not* zeroed where it stands — a student snapping back across the corridor is
        // the jump the packet's no-jitter exit gate is about.
        student.inContact = false;
        student.contactOffset = glideHome(student, step, null);
        student.previousGround = plusOffset(lanePoint, student.contactOffset);
        continue;
      }

      const push = crowdPairSeparation(capsuleAt(student, ground), sweep, {
        // Only reached when the two axes sit on top of each other and the maths has no direction to push with. The
        // student's own lane normal is the honest fallback — the direction it already stands offset in, taken further
        // out of the lane rather than across it — and `contact.ts` documents the chain it falls back through when this
        // one is unusable too (D-762: "never NaN, never a zero-length push").
        fallbackNormal: {
          x: Math.cos(student.yawRadians) * (student.laneOffsetMetres < 0 ? -1 : 1),
          z: -Math.sin(student.yawRadians) * (student.laneOffsetMetres < 0 ? -1 : 1),
        },
      });

      if (push !== null) {
        const wasInContact = student.inContact;
        student.inContact = true;
        if (!wasInContact) {
          const memberId = idFor(index);
          bumpCount += 1;
          bumpedThisTick.push(memberId);
          publishBump({
            memberId,
            position: copyVector(ground),
            speedMps: closingSpeed(student.previousGround, ground, playerPrevious, pose.groundPoint, step),
          });
        }
        student.contactOffset = plusOffset(student.contactOffset, push);
        student.previousGround = plusOffset(ground, push);
        continue;
      }

      // Nothing to push this tick. The episode closes on a *release distance*, not on this tick: while Roger shoulders a
      // student along, the pair sits inside a centimetre of the surface and needs no fresh push every other frame, so
      // closing the episode here would bark once per shove instead of once per contact.
      if (crowdPairGap(capsuleAt(student, ground), sweep) > CROWD_CONTACT_RELEASE_METRES) {
        student.inContact = false;
      }
      student.contactOffset = glideHome(student, step, sweep);
      student.previousGround = plusOffset(lanePoint, student.contactOffset);
    }
  }

  return {
    name: "crowd",

    tick(deltaSeconds: number): void {
      // A non-finite or non-positive delta advances nothing. `createFixedLoop` hands a finite `stepSeconds`,
      // and the guard is here because a crowd that walks 34 m on a `NaN` frame is a crowd that is gone.
      const step = Number.isFinite(deltaSeconds) && deltaSeconds > 0 ? deltaSeconds : 0;
      elapsedSeconds += step;
      removedThisTick = [];
      if (!walkable || target === 0) return;

      // 1. Retire. The student reached the last waypoint on the previous tick and was drawn standing there;
      //    its id leaves the membership set now, which is the despawn the exit gate asks to see.
      respawnNext = [];
      for (let index = 0; index < students.length; index += 1) {
        // The `undefined` arm is not decoration: `apps/web` compiles these sources under `noUncheckedIndexedAccess`,
        // where an indexed read out of a plain array is `T | undefined`. The array is dense by construction
        // (`new Array(slots).fill(null)`), so neither arm ever fires — the guard is what lets the loop typecheck.
        const student = students[index];
        if (student !== undefined && student !== null && student.arrived) {
          students[index] = null;
          lapsFinished[index] = (lapsFinished[index] ?? 0) + 1;
          removedThisTick.push(idFor(index));
          respawnNext.push(index);
        }
      }

      // 3. Re-admit and release — both only while the zone is active and the target unmet (D-749: "respawns
      //    at the first waypoint only if the zone is still active and the target is still unmet"). The queue
      //    drained here is *last* tick's retirements, which is the one-tick gap that makes step 1's removal
      //    visible in a snapshot. `releasedCount` only walks forward: a student's slot is refilled by its own
      //    retirement, never by re-running the schedule, so `targetCount` is a population and not a budget.
      const reanimate = active ? respawnDue : [];
      respawnDue = respawnNext;
      for (const index of reanimate) {
        if (students[index] === null) admit(index, lapsFinished[index] ?? 0);
      }
      if (active) {
        while (releasedCount < target) {
          const arrival = arrivals[releasedCount];
          if (arrival === undefined || arrival > elapsedSeconds) break;
          if (students[releasedCount] === null) admit(releasedCount, 0);
          releasedCount += 1;
        }
      }

      // 4. Walk, last, so a student released on this tick walks on it too. Released at the first waypoint at
      //    `t`, at `speed × Δ` further along at `t + Δ` — which is what makes "each at the authored speed
      //    along the polyline" a position assertion instead of a position plus a tick's worth of slack.
      if (step > 0) {
        for (const student of students) {
          if (student !== null && !student.arrived) advance(student, speedMps * step);
        }
      }

      // 5. Contact, after the walk and before anything reads a position (CRWD-003 / **D1**). Runs on a zero step too:
      //    the initial `tick(0)` is where the player's first pose is recorded, and a push that has nothing left to hold
      //    it open still owes its glide home. What it never does is move a route point or a lane (**D9**).
      resolveContact(step);
    },

    snapshot(): CrowdSnapshot {
      const members: CrowdMember[] = [];
      const bodies = new Set<string>();
      for (const student of students) {
        if (student === null) continue;
        if (student.bodyAssetId !== null) bodies.add(student.bodyAssetId);
        members.push({
          id: idFor(student.index),
          index: student.index,
          lap: student.lap,
          position: copyVector(student.position),
          yawRadians: student.yawRadians,
          waypointIndex: student.waypointIndex,
          lane: student.lane,
          laneOffsetMetres: student.laneOffsetMetres,
          lanePosition: drawnGroundOf(student),
          bodyAssetId: student.bodyAssetId,
          heightScale: student.heightScale,
          twinId: student.twinId,
          radiusMetres: student.radiusMetres,
          halfHeightMetres: student.halfHeightMetres,
          contactOffsetMetres: Math.hypot(
            student.contactOffset.x,
            student.contactOffset.y,
            student.contactOffset.z,
          ),
          inContact: student.inContact,
        });
      }
      return {
        target,
        live: members.length,
        distinctBodyCount: bodies.size,
        elapsedSeconds,
        members,
        removed: [...removedThisTick],
        bumpCount,
        bumped: [...bumpedThisTick],
      };
    },

    entityIds(): string[] {
      const ids: string[] = [];
      for (let index = 0; index < students.length; index += 1) {
        if (students[index] !== null) ids.push(idFor(index));
      }
      return ids;
    },

    onBump(listener: (bump: CrowdBump) => void): () => void {
      bumpListeners.push(listener);
      let attached = true;
      return () => {
        if (!attached) {
          return; // idempotent: a detach racing its own teardown removes the listener exactly once.
        }
        attached = false;
        const at = bumpListeners.indexOf(listener);
        if (at >= 0) {
          bumpListeners.splice(at, 1);
        }
      };
    },

    setActive(next: boolean): void {
      active = next;
    },
  };
}


