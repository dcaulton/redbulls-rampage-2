/**
 * Crowd tuning (CRWD-001).
 *
 * Canon — `docs/ws4/00_decisions.md` **D-749** ("The crowd is spawned up to target, walks authored
 * routes, and despawns"), and `docs/ws4/01_sequence.md:108-124`'s order-4 exit gate. The zone record
 * supplies the *shape* of the crowd — `targetCount`, `arrivalWindowSeconds`, `priority`, `routes`
 * (`packages/content/schemas/zone.schema.json`, whose `crowd` object is `additionalProperties: false`
 * over exactly those four fields). What it cannot supply is **how fast a student walks**: the schema has
 * no speed field, `char.generic_student`'s `movementSet` is the name list `["walk","run"]` with no
 * number attached, and no canon document states an ambient pace. `docs/packets/CRWD-001.md` **F-1**
 * files that as a Content/Architecture ask; until it lands, the number lives here, overridable by
 * `createCrowdSystem({ speedMps })` exactly as `resolveTuning` (`authorities/tuning.ts:176`) lets an
 * authority's numbers be overridden.
 *
 * 1.2 m/s is a human walking pace, chosen to sit well under `PLAYER_MOVE_TUNING.walkSpeedMps` (3.2) so
 * Roger overtakes the hallway rather than being out-walked by it. It is a tuning default, not canon, and
 * the tests read it from here rather than restating it.
 */

import type { Vector3 } from "@rbr2/shared";

/** How fast one crowd member covers its route, in metres per second. See the file header. */
export const CROWD_WALK_SPEED_MPS = 1.2;

/** `crowd.priority`'s two schema values (`zone.schema.json`'s `enum`). */
export type CrowdPriority = "boot" | "normal";

/** How many students start walking on the very first tick, whatever `priority` says (D-749: "the first **two**"). */
export const CROWD_INITIAL_BATCH = 2;

export interface CrowdArrivalOptions {
  /** `crowd.targetCount` as authored. Anything unusable means "no crowd". */
  readonly targetCount: number;
  /** `crowd.arrivalWindowSeconds`, optional in the schema. */
  readonly arrivalWindowSeconds?: number;
  /** `crowd.priority`, optional in the schema; an omitted priority staggers (SC-3). */
  readonly priority?: CrowdPriority;
}

/**
 * When each of `targetCount` students is released onto the route, in simulated seconds, ascending.
 *
 * D-749: "the first **two** students start at `t = 0` … the rest start staggered evenly across
 * `arrivalWindowSeconds / targetCount`", and "`priority` … `boot` fills immediately, `normal` uses the
 * stagger". The span is `arrivalWindowSeconds / targetCount` (100 s for `zone.hallway_north_1`), so the
 * remaining `target − 2` arrivals are spaced `span / (target − 2)` apart and the last one lands *at* the
 * end of the span: `[0, 0, 25, 50, 75, 100]` for the shipped zone. `docs/packets/CRWD-001.md` SC-2
 * records why the span reading is the taken one — the alternative (six arrivals spread across all 600 s)
 * makes that row's "six live by mid-window" clause arithmetically unreachable at any walking speed.
 *
 * Three edges, all from the schema rather than from taste: `targetCount` 0 or unusable → `[]` (no crowd,
 * and per SC-8 no overlay segment either) · `priority: "boot"` → every arrival at 0 (the north
 * entrance's 12 would all be on the first frame) · an absent or unusable `arrivalWindowSeconds` → no
 * stagger, because a release schedule with no window is "all of them, now".
 */
export function crowdArrivalTimesSeconds(options: CrowdArrivalOptions): number[] {
  const target = usableCount(options.targetCount);
  if (target === 0) return [];
  if (options.priority === "boot") return new Array<number>(target).fill(0);
  if (target <= CROWD_INITIAL_BATCH) return new Array<number>(target).fill(0);

  const window = options.arrivalWindowSeconds;
  const span = typeof window === "number" && Number.isFinite(window) && window > 0 ? window / target : 0;
  if (span <= 0) return new Array<number>(target).fill(0);

  const remaining = target - CROWD_INITIAL_BATCH;
  const gap = span / remaining;
  const times: number[] = [];
  for (let index = 0; index < target; index += 1) {
    times.push(index < CROWD_INITIAL_BATCH ? 0 : gap * (index - CROWD_INITIAL_BATCH + 1));
  }
  return times;
}

/** A finite, non-negative integer count, or 0 for "no crowd". Shared by the schedule and the system. */
export function usableCount(value: number | undefined): number {
  if (typeof value !== "number" || !Number.isFinite(value) || value <= 0) return 0;
  return Math.floor(value);
}

/** A finite, positive speed, or the tuning default. A crowd with no speed would stand still forever. */
export function usableSpeedMps(value: number | undefined): number {
  if (typeof value !== "number" || !Number.isFinite(value) || value <= 0) return CROWD_WALK_SPEED_MPS;
  return value;
}

/**
 * The polyline the crowd walks, filtered to usable waypoints.
 *
 * `crowd.routes` is one array of waypoints, not a list of routes (D-749 calls this out, and
 * `zone.schema.json` types it as `routes: { items: { $ref: vector3 } }`). A malformed entry is dropped
 * rather than clamped — the same rule `isFiniteVector` applies to authority routes in CORE-002 — and the
 * caller decides what a route with fewer than two points means.
 */
export function usableRoute(route: readonly (Vector3 | null | undefined)[] | undefined): Vector3[] {
  const points: Vector3[] = [];
  for (const point of route ?? []) {
    if (
      point === null ||
      point === undefined ||
      !Number.isFinite(point.x) ||
      !Number.isFinite(point.y) ||
      !Number.isFinite(point.z)
    ) {
      continue;
    }
    points.push({ x: point.x, y: point.y, z: point.z });
  }
  return points;
}

/* ---------------------------------------------------------------------------------------------
 * CRWD-002 — lanes, the variant seed, and twins (D-761).
 *
 * Everything below is a named constant plus a pure function, which is what D-761 asks for: "No schema
 * field, no validator change: the width is a tuning constant." The zone record still authors one polyline
 * and one target count; the fan-out, the body each student wears and the sibling pair are derived here from
 * the member's index and the zone's seed, so two constructions of the same zone are the same crowd. There
 * is no RNG and no wall-clock read in this file — determinism is the deliverable, and a seeded PRNG would
 * only add a stream to keep in sync.
 * --------------------------------------------------------------------------------------------- */

/**
 * The lanes, in the order members take them: middle, right, left, middle, …
 *
 * D-761: "three lanes, assigned round-robin, with the middle lane shared", and `docs/ws5/01_sequence.md`
 * order 5's exit gate names the resulting array for six members — `[0, +1, -1, 0, +1, -1]`. Lane *indices*
 * are what the gate asserts, so they are what a member carries; metres are one multiplication away
 * ({@link crowdLaneOffsetMetresFor}) and are what gets drawn.
 */
export const CROWD_LANE_PATTERN = [0, 1, -1] as const;

/**
 * The lateral distance between neighbouring lanes, in metres — D-761's "`±laneHalfWidth`".
 *
 * 0.45 m is half the 0.9 m shoulder box the shared generic proportions author in
 * `packages/content/json/characters/generic_authorities.json`, so two students in neighbouring lanes stand
 * shoulder to shoulder without touching, and three lanes span 0.9 m of the hallway rather than its whole
 * width. Nothing in the pack states a lane width, which is exactly why this is here and not in
 * `zone.schema.json`'s `crowd` block (that object is `additionalProperties: false`).
 */
export const CROWD_LANE_HALF_WIDTH_METRES = 0.45;

/**
 * The height menu the variants are drawn from, as authored: `[0.85, 1.05]`.
 *
 * This is `variation.heightScaleRange` from `packages/content/json/characters/generic_students.json`,
 * which `tools/content-validate/src/pack.test.ts:1441` pins as "02:34's crowd is teens, so it stops short
 * of the adults". `apps/web` passes the record's own range when it can read one; this constant is the
 * default, and it is the same pair of numbers so the sim cannot invent an adult out of a teen.
 */
export const CROWD_HEIGHT_SCALE_RANGE: readonly [number, number] = [0.85, 1.05];

/** How finely {@link CROWD_HEIGHT_SCALE_RANGE} is stepped — one centimetre of a ~1.66 m student. */
export const CROWD_HEIGHT_SCALE_STEPS = 20;

/**
 * The lane index of member `memberIndex`: round-robin over {@link CROWD_LANE_PATTERN}.
 *
 * Index-based rather than occupancy-based on purpose. A lane chosen by "nearest free lane" would make the
 * layout depend on who arrived first, which puts D-749's release schedule into the look of the crowd; an
 * index makes it a function of nothing but the member, which is what the gate asserts.
 */
export function crowdLaneFor(memberIndex: number): number {
  if (!Number.isFinite(memberIndex) || memberIndex < 0) return 0;
  return CROWD_LANE_PATTERN[Math.floor(memberIndex) % CROWD_LANE_PATTERN.length] ?? 0;
}

/** Member `memberIndex`'s lateral offset in metres: signed, and `0` for the shared middle lane. */
export function crowdLaneOffsetMetresFor(memberIndex: number): number {
  return crowdLaneFor(memberIndex) * CROWD_LANE_HALF_WIDTH_METRES;
}

/**
 * FNV-1a, 32-bit. A published hash rather than a home-grown one: the seed has to be reproducible by anyone
 * reading this file, and "some maths I wrote" is not reproducible in that sense.
 */
function fnv1a32(text: string): number {
  let hash = 0x811c9dc5;
  for (let index = 0; index < text.length; index += 1) {
    hash ^= text.charCodeAt(index);
    hash = Math.imul(hash, 0x01000193) >>> 0;
  }
  return hash >>> 0;
}

/** murmur3's finaliser, so neighbouring inputs do not share their low bits. */
function mix32(value: number): number {
  let x = value >>> 0;
  x = Math.imul(x ^ (x >>> 16), 0x85ebca6b) >>> 0;
  x = Math.imul(x ^ (x >>> 13), 0xc2b2ae35) >>> 0;
  return (x ^ (x >>> 16)) >>> 0;
}

/** One integer per (seed, counter) pair, already reduced into `spread`. */
function draw(seed: number, counter: number, spread: number): number {
  if (spread <= 1) return 0;
  const input = ((seed >>> 0) ^ Math.imul(counter + 1, 0x9e3779b9)) >>> 0;
  return mix32(input) % spread;
}

/** The seed for one zone's crowd: the zone id's FNV-1a, so a rename is a new crowd and a reload is not. */
export function crowdVariantSeedFor(zoneId: string): number {
  const id = typeof zoneId === "string" ? zoneId : "";
  if (id.length === 0) return 0;
  return fnv1a32(id);
}

export interface CrowdVariantDrawOptions {
  /** {@link crowdVariantSeedFor} for the zone the crowd belongs to. */
  readonly seed: number;
  /** The member's release slot — the same index its lane and its twin come from. */
  readonly memberIndex: number;
  /** How many bodies the pack offers. Fewer than one is handled upstream, where "no body" means capsule. */
  readonly poolSize: number;
}

/**
 * Which of `poolSize` bodies member `memberIndex` wears, as an index into the pool.
 *
 * The pool is dealt, not sampled. Members are walked in blocks of `poolSize`: inside a block every body is
 * issued exactly once, and the seed decides *how the block is rotated*. Sampling with replacement
 * (`hash(index) % poolSize`) would let a six-student crowd wear one body four times, which would make the
 * overlay's `· 3 bodies` a coincidence; dealing makes "three bodies in a six-strong crowd" structural while
 * leaving the seed in charge of who wears which.
 */
export function crowdVariantIndexFor(options: CrowdVariantDrawOptions): number {
  const pool = Math.max(1, Math.floor(options.poolSize));
  if (pool === 1) return 0;
  const memberIndex = Math.max(0, Math.floor(Number.isFinite(options.memberIndex) ? options.memberIndex : 0));
  const block = Math.floor(memberIndex / pool);
  const slot = memberIndex % pool;
  return (slot + draw(options.seed, block, pool)) % pool;
}

export interface CrowdHeightScaleOptions {
  /** {@link crowdVariantSeedFor} for the zone. */
  readonly seed: number;
  /** The member's release slot. */
  readonly memberIndex: number;
  /** The record's authored `heightScaleRange`; anything unusable falls back to the default menu. */
  readonly range?: readonly [number, number];
}

/**
 * Member `memberIndex`'s height scale, inside the record's authored menu, to the centimetre.
 *
 * Presentation only, and deliberately still computed here: `@rbr2/shared`'s `RenderEntity` / `Transform`
 * carry no scale channel today (the shared-interface request is filed in this packet's PR), but `CRWD-003`
 * sizes colliders from this number, and a twin pair's identity *is* "same body, same height scale".
 */
export function crowdHeightScaleFor(options: CrowdHeightScaleOptions): number {
  const authored = options.range;
  let low = CROWD_HEIGHT_SCALE_RANGE[0];
  let high = CROWD_HEIGHT_SCALE_RANGE[1];
  if (
    authored !== undefined &&
    Number.isFinite(authored[0]) &&
    Number.isFinite(authored[1]) &&
    authored[0] <= authored[1]
  ) {
    low = authored[0] as number;
    high = authored[1] as number;
  }
  const memberIndex = Math.max(0, Math.floor(Number.isFinite(options.memberIndex) ? options.memberIndex : 0));
  const step = draw(options.seed, 7919 + memberIndex, CROWD_HEIGHT_SCALE_STEPS + 1);
  const scale = low + ((high - low) * step) / CROWD_HEIGHT_SCALE_STEPS;
  return Math.round(scale * 100) / 100;
}

export interface CrowdTwinOptions {
  /** {@link crowdVariantSeedFor} for the zone — the seed picks where the pair stands. */
  readonly seed: number;
  /** The zone's target population. */
  readonly targetCount: number;
}

/**
 * The first member of the zone's one twin pair, or `null` when the crowd is too small to pair.
 *
 * D-761: "twins are two adjacent members resolving to the same variant **and** the same height scale", and
 * order 5's objective is "one adjacent twin pair per zone" — one, so this returns a single start index
 * instead of pairing the whole crowd. The seed chooses among eligible starts only: those whose two lanes
 * are actually neighbours. Under `[0, +1, -1]` that rules the `+1 → -1` step out, because the two side
 * lanes are one *full* width apart and a pair drawn across them would read as two strangers with a gap.
 *
 * A target below two has nobody to be adjacent to, and order 5's gate says so: `targetCount` 1 is "lane 0
 * and no twin".
 */
export function crowdTwinStartIndex(options: CrowdTwinOptions): number | null {
  const target = Math.max(0, Math.floor(Number.isFinite(options.targetCount) ? options.targetCount : 0));
  if (target < 2) return null;
  const eligible: number[] = [];
  for (let index = 0; index + 1 < target; index += 1) {
    const gap = Math.abs(crowdLaneOffsetMetresFor(index + 1) - crowdLaneOffsetMetresFor(index));
    if (gap === CROWD_LANE_HALF_WIDTH_METRES) eligible.push(index);
  }
  if (eligible.length === 0) return null;
  return eligible[draw(options.seed, 104729, eligible.length)] ?? null;
}

/* ---------------------------------------------------------------- contact (CRWD-003) */

/**
 * How far past the touching point a resolved pair is separated, in metres — **D-762**'s contact margin.
 *
 * 1 mm, and the number is small on purpose: it is the gap that decides whether a pair that has just been separated is
 * still touching on the next tick. At zero, separation lands the two capsules exactly tangent, and the next tick's
 * float rounding decides whether the student is contacted again — which is a bump episode that flickers and a
 * `crowd: … · N bumps` that counts the same shove twice. Larger than a few millimetres and the student visibly hovers
 * off Roger's surface instead of standing against him. Below float noise for a 1.7 m body (`f64` epsilon at this
 * magnitude is ~2.2e-16, and the walk accumulates at ~1e-16 per tick over a 30 m route) it stops doing its job.
 */
export const CROWD_CONTACT_EPSILON_METRES = 0.001;

/**
 * How far the pair has to come apart before the contact episode is over and the next touch is a new bump, in metres.
 *
 * Hysteresis, and the reason the bump count is one per shove instead of one per tick. A pair that has just been
 * separated sits {@link CROWD_CONTACT_EPSILON_METRES} apart, and while Roger shoulders a student along, the gap is
 * re-opened and re-closed every tick at walk pace — 0.02 m of travel per 1/60 s tick against a 0.70 m reach. Ending the
 * episode the moment the gap turns positive would therefore fire a bump on nearly every one of those ticks, which is the
 * failure this order's exit gate names out loud. 5 cm is above a tick's worth of travel at run speed (0.087 m at
 * 5.2 m/s is two ticks, and the push keeps the pair inside 1 cm of the surface throughout) and far below a body-width,
 * so "he has actually left her alone" is what the release means rather than "there happened to be a gap this tick".
 */
export const CROWD_CONTACT_RELEASE_METRES = 0.05;

/**
 * How fast a pushed student slides back into its lane once contact ends, in metres per second.
 *
 * Half of `CROWD_WALK_SPEED_MPS`: the return is a step sideways, not a dash, and at walking pace a shove would look
 * like the student was flicked off and snapped back. It is a *speed* and not a per-tick distance so the glide is the
 * same at 60 Hz and at whatever `maxSubsteps` produces — the same reason `speedMps` is a speed.
 *
 * The clamp that keeps the glide from re-entering Roger lives in `crowd-system.ts` (a candidate offset is only adopted
 * if it still separates the pair), which is what makes the recovery monotone and the exit gate's "no jitter" a
 * consequence rather than a hope.
 */
export const CROWD_CONTACT_RECOVERY_METRES_PER_SECOND = 0.6;



