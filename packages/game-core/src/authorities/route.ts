/**
 * The patrol route follower (AUTH-001).
 *
 * Canon — `docs/ws4/00_decisions.md` **D-747** ("The patrol route is content; the machine is not told
 * how to walk it") and **D-748** ("The authority is kinematic and render-only in this wave"), and
 * `docs/ws4/01_sequence.md` §3 order 6's exit gate: "the monitor follows the authored waypoints in order
 * at the authored speed, reverses at the loop's end, and the machine reports `patrol` while it moves and
 * `idle` while it waits".
 *
 * D-747's split is the whole design: the zone record owns the *route* — waypoints, a speed, a wait — and
 * this file owns only the walking. Nothing here reads a content record (the shell's `patrolBlockOf` in
 * `apps/web/src/renderer-setup.ts` does, and hands plain numbers across that boundary, which is what
 * PRNK-002 DEV-1 recorded), and nothing here holds a route, a coordinate or a speed of its own: there is
 * no `PATROL_ROUTE` constant to drift away from `json/zones/hallway_north_1.json`, which is what D-747
 * exists to prevent.
 *
 * **`patrol`, not `idle`.** `@rbr2/shared`'s `AuthorityState` is `"patrol" | "suspicious" | "chase" |
 * "return"` and `packages/shared` is Architecture-owned (D-813), so there is no `idle` to report.
 * `state-machine.ts:9-16` already set the precedent for a behaviour the union cannot name — model it on a
 * second axis rather than widen the contract — so the end-of-loop wait is `activity: "idle"`, a report
 * field, while `state` stays `"patrol"` and `snapshot().live` is what the overlay's `authorities:` slot
 * reads. `state-machine.ts` Notes 1 already asks Architecture to widen that union; if it lands,
 * `activity` narrows to the wait timer alone.
 *
 * **What this is not.** It is not `createAuthorityStateMachine`: that machine is a *decision* engine
 * (D-747: "a content-owned route is… `state-machine.ts` is a decision engine, not a route"), and its
 * escalation chain — `suspicious` → `chase` → `catch` → BUSTED → `return` — is named out of this wave by
 * `docs/ws4/01_sequence.md` §5 item 2 ("`AUTH-001` patrols but cannot catch"). Instantiating it here
 * would put a chaser in the hallway before `AUTH-002` decides what a catch is. The seam it leaves:
 * `GameHandle.patrol` carries this system, and `snapshot().position` is already the shape the machine's
 * `startPosition` takes.
 *
 * **Kinematic and render-only** (D-748): no physics body, no collider, no blocking, no push, no player
 * interaction, no bus events — there is no authority channel in `packages/shared/src/events.ts` to invent
 * one for. It reuses `authorities/movement.ts`'s `moveToward`/`distanceBetween` instead of re-deriving
 * them, so "did it reach the waypoint?" is the same equality test `return` uses (`movement.ts:45-47`).
 *
 * Malformed content is inert, never fatal and never `NaN` — the division of labour D-724 gives the
 * validator and the shell: `content:validate` refuses a bad `patrol` block, this refuses to walk anybody.
 * A non-finite `deltaSeconds` advances nothing (`movement.ts:12-14`'s rule).
 */

import type { AuthorityState, Vector3 } from "@rbr2/shared";
import type { FixedLoopSystem } from "../core/fixed-loop";
import { distanceBetween, isFiniteVector, moveToward } from "./movement";

/** Below this a tick has no metres left to spend; also bounds the segment loop against float residue. */
const EPSILON_METRES = 1e-9;

/** A wait timer this close to zero is finished; keeps float residue from holding `idle` open forever. */
const EPSILON_SECONDS = 1e-9;

/** Which way along the polyline the authority is walking. The loop shuttles; it never wraps (D-747). */
export type PatrolDirection = 1 | -1;

/**
 * What the authority is doing on its route, in the words the exit gate uses.
 *
 * Deliberately **not** an `AuthorityState`: `"idle"` is not in `@rbr2/shared`'s union and
 * `packages/shared` is Architecture-owned (D-813). See the file header.
 */
export type PatrolActivity = "walking" | "idle";

/** One authority on its authored loop, as the shell sees it. */
export interface PatrolRouteSnapshot {
  /** Whether the content this system was built from is walkable — `false` means nobody patrols. */
  readonly live: boolean;
  /** The contract state: always `"patrol"` here, since escalation is `AUTH-002`'s problem (D-748). */
  readonly state: AuthorityState;
  /** `"idle"` while the end-of-loop wait runs, `"walking"` the rest of the time. */
  readonly activity: PatrolActivity;
  /** The id the shell draws this authority under — the character record's `char.*` id (D-734, D-748). */
  readonly entityId: string;
  /** Ground point, unchanged from the authored waypoints — no body height is subtracted here. */
  readonly position: Vector3;
  /** Facing, `atan2(x, z)` — PLY-004's convention (`player/movement.ts:243-249`), so it is comparable with Roger's and the crowd's. */
  readonly yawRadians: number;
  /** Index of the waypoint the authority is standing on or walked from. */
  readonly waypointIndex: number;
  /** Index of the waypoint it is heading for — equal to `waypointIndex` mid-turnaround, never out of range. */
  readonly targetIndex: number;
  readonly direction: PatrolDirection;
  /** The authored walk speed in m/s; `0` when the block did not author a usable one. */
  readonly speedMps: number;
  /** The authored end-of-loop wait in seconds; `0` turns the loop around on arrival. */
  readonly waitSeconds: number;
  /** Seconds of wait left on the current stop; positive is what makes `activity` read `"idle"`. */
  readonly remainingWaitSeconds: number;
  /** Endpoint turnarounds completed — a two-waypoint route counts two per round trip. */
  readonly turns: number;
  /** Simulated seconds this system has been ticking (the crowd's field of the same name). */
  readonly elapsedSeconds: number;
}

export interface PatrolRouteSystemOptions {
  /**
   * The entity this authority is: the character record's `char.*` id, so the renderer's key is the
   * record's key (D-734) and exactly one entity answers for it (D-748's "exactly one authority entity").
   */
  readonly entityId: string;
  /** `patrol.waypoints` — the authored polyline, in order. Fewer than two usable points is inert. */
  readonly waypoints: readonly (Vector3 | null | undefined)[];
  /** `patrol.speedMps`. No default: D-747 puts the speed in the record, so an unusable one walks nobody. */
  readonly speedMps: number;
  /** `patrol.waitSeconds`, optional in the schema; absent or unusable means turn around on arrival. */
  readonly waitSeconds?: number;
  /** Freeze the walker without dropping it — the seam a zone transition would use (`setActive`). */
  readonly active?: boolean;
}

export interface PatrolRouteSystem extends FixedLoopSystem {
  /** `"patrol"` — what `fixed-loop` prints in an `onSystemError` row. */
  readonly name: string;
  /** Content says somebody patrols this route. Read it before drawing or reporting anything. */
  readonly live: boolean;
  /** `"patrol"`; read it only when `live` is true (`apps/web/src/boot.ts`'s `authorities:` slot). */
  readonly state: AuthorityState;
  /** What to draw and report this frame. Re-read every frame; positions come out as copies. */
  snapshot(): PatrolRouteSnapshot;
  /** Stop or resume the walk without dropping the system — the zone-transition seam `GameHandle.crowd` shares. */
  setActive(active: boolean): void;
}

function yawTowards(from: Vector3, to: Vector3, previous: number): number {
  const dx = to.x - from.x;
  const dz = to.z - from.z;
  if (dx === 0 && dz === 0) return previous;
  return Math.atan2(dx, dz);
}

/**
 * The authored polyline, filtered to finite points.
 *
 * A malformed waypoint is dropped rather than clamped — the crowd's `usableRoute` rule applied to content
 * read straight off disk. Dropping can shorten a leg; clamping would move one to somewhere the record
 * never stated.
 */
function usableWaypoints(waypoints: readonly (Vector3 | null | undefined)[] | undefined): Vector3[] {
  const points: Vector3[] = [];
  for (const point of waypoints ?? []) {
    if (!isFiniteVector(point)) continue;
    points.push({ x: point.x, y: point.y, z: point.z });
  }
  return points;
}

/** The authored speed, or `null` for "this block cannot walk anybody". */
function usableSpeedMps(value: number | undefined): number | null {
  return typeof value === "number" && Number.isFinite(value) && value > 0 ? value : null;
}

/** The authored wait, or 0. A negative or non-finite wait means "no wait", not "stand still forever". */
function usableWaitSeconds(value: number | undefined): number {
  return typeof value === "number" && Number.isFinite(value) && value > 0 ? value : 0;
}

/**
 * One authority walking a content-authored two-way loop: walk, stop at the ends, turn around, repeat.
 *
 * Tick order is the design — spend the wait timer first, then spend whatever seconds are left of the step
 * on metres. That ordering is what keeps the walk at the authored speed across a turnaround instead of
 * losing a tick at every endpoint: a wait that expires mid-tick leaves the rest of that tick's metres to
 * walk, exactly as arriving at a corner mid-tick leaves the leftover metres to the next leg.
 *
 * The loop is a shuttle, not a circuit. Arrival at waypoint `0` or `waypoints.length - 1` is an endpoint
 * and earns the wait; an interior waypoint is a corner, where the walker turns its head and keeps its
 * feet moving — `patrol.waypoints` is free to carry corners, and `zone.hallway_north_1`'s shipped block is
 * the straight two-point leg.
 */
export function createPatrolRouteSystem(options: PatrolRouteSystemOptions): PatrolRouteSystem {
  const waypoints = usableWaypoints(options.waypoints);
  const speed = usableSpeedMps(options.speedMps);
  const waitSeconds = usableWaitSeconds(options.waitSeconds);
  const entityId = typeof options.entityId === "string" ? options.entityId : "";
  // One point has no direction to face and no end to turn around at, so the system stays inert rather
  // than planting an authority at a point with a made-up heading — `createCrowdSystem`'s `walkable` rule.
  const walkable = waypoints.length >= 2 && speed !== null && entityId.length > 0;
  const speedMps = speed ?? 0;

  let active = options.active ?? true;
  let elapsedSeconds = 0;
  let turns = 0;
  // Start standing on the first waypoint facing the second, mid-stride rather than mid-wait: the hallway
  // should show a patrol from frame one, and who-is-where is D-748's claim, not who-is-off-duty.
  let waypointIndex = 0;
  let direction: PatrolDirection = 1;
  let targetIndex = waypoints.length >= 2 ? 1 : 0;
  let remainingWaitSeconds = 0;
  let yawRadians = 0;
  let position: Vector3 = { x: 0, y: 0, z: 0 };
  const start = waypoints[0];
  const second = waypoints[1];
  if (start !== undefined) {
    position = { x: start.x, y: start.y, z: start.z };
    if (second !== undefined) yawRadians = yawTowards(position, second, 0);
  }

  /** Reverse at an endpoint. Only reached from an endpoint arrival, so the new target is in range; the clamp is belt-and-braces. */
  function turnAround(): void {
    direction = direction === 1 ? -1 : 1;
    const next = waypointIndex + direction;
    targetIndex = next < 0 ? 0 : next > waypoints.length - 1 ? waypoints.length - 1 : next;
    turns += 1;
  }

  /**
   * Spend `budget` metres along the loop, carrying leftover metres across a corner.
   *
   * `moveToward` returns the waypoint *exactly* when a step would overshoot it (`movement.ts:45-47`), so
   * arrival is an equality test, not an epsilon comparison — the same rule `return` runs on. An endpoint
   * arrival ends the walk: either the wait starts (and the tick's leftover metres are given back, because
   * the authority is standing still), or, with no wait authored, the loop reverses and the leftover carries
   * on into the new leg.
   */
  function walk(budget: number): void {
    let remaining = budget;
    let guard = waypoints.length + 1; // at most one arrival per leg; also breaks a zero-length leg.
    while (remaining > EPSILON_METRES && guard-- > 0) {
      const destination = waypoints[targetIndex];
      if (destination === undefined) return;
      const from = position;
      const next = moveToward(from, destination, remaining);
      const moved = distanceBetween(from, next);
      position = next;
      remaining -= moved;
      if (moved > 0) yawRadians = yawTowards(from, destination, yawRadians);
      const arrived = next.x === destination.x && next.y === destination.y && next.z === destination.z;
      if (!arrived) return; // mid-segment: this tick's metres are spent.
      waypointIndex = targetIndex;
      if (targetIndex === 0 || targetIndex === waypoints.length - 1) {
        if (waitSeconds > 0) {
          remainingWaitSeconds = waitSeconds;
          return;
        }
        turnAround();
        continue;
      }
      // An interior waypoint is a corner: same direction, aim at the next point along.
      targetIndex = waypointIndex + direction;
    }
  }

  return {
    name: "patrol",
    live: walkable,
    state: "patrol",

    tick(deltaSeconds: number): void {
      // A non-finite or non-positive delta advances nothing (`movement.ts:12-14`). Elapsed time still
      // counts, so a panel reading the snapshot can tell "standing at the end of the loop" from "not running".
      const step = Number.isFinite(deltaSeconds) && deltaSeconds > 0 ? deltaSeconds : 0;
      elapsedSeconds += step;
      if (!walkable || !active || step === 0) return;

      let metres = speedMps * step;
      if (remainingWaitSeconds > 0) {
        const spent = Math.min(remainingWaitSeconds, step);
        remainingWaitSeconds -= spent;
        metres = speedMps * Math.max(0, step - spent);
        if (remainingWaitSeconds <= EPSILON_SECONDS) {
          remainingWaitSeconds = 0;
          turnAround();
        }
      }
      if (metres > EPSILON_METRES) walk(metres);
    },

    snapshot(): PatrolRouteSnapshot {
      return {
        live: walkable,
        state: "patrol",
        activity: remainingWaitSeconds > 0 ? "idle" : "walking",
        entityId,
        position: { x: position.x, y: position.y, z: position.z },
        yawRadians,
        waypointIndex,
        targetIndex,
        direction,
        speedMps,
        waitSeconds,
        remainingWaitSeconds,
        turns,
        elapsedSeconds,
      };
    },

    setActive(next: boolean): void {
      active = next;
    },
  };
}

