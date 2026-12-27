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
  /** `position` shifted sideways by {@link laneOffsetMetres} — the point the shell places the entity at. */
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
}

export interface CrowdSystem extends FixedLoopSystem {
  /** The state the shell draws: who is on the route, and who left on this tick. */
  snapshot(): CrowdSnapshot;
  /** Entity ids on the route, in student-index order. */
  entityIds(): string[];
  /** Set zone activity without dropping the system — N-4's seam for a future zone transition. */
  setActive(active: boolean): void;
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
  // A one-point route has no direction to face, so the system ticks, reports zero members and stays inert
  // rather than placing students at a point with a made-up heading.
  const walkable = route.length >= 2;
  const slots = Math.max(target, arrivals.length);

  let active = options.active ?? true;
  let elapsedSeconds = 0;
  let releasedCount = 0;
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
    };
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
          lanePosition: laneShifted(student.position, student.yawRadians, student.laneOffsetMetres),
          bodyAssetId: student.bodyAssetId,
          heightScale: student.heightScale,
          twinId: student.twinId,
        });
      }
      return {
        target,
        live: members.length,
        distinctBodyCount: bodies.size,
        elapsedSeconds,
        members,
        removed: [...removedThisTick],
      };
    },

    entityIds(): string[] {
      const ids: string[] = [];
      for (let index = 0; index < students.length; index += 1) {
        if (students[index] !== null) ids.push(idFor(index));
      }
      return ids;
    },

    setActive(next: boolean): void {
      active = next;
    },
  };
}


