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
