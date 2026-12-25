/**
 * The patrol route follower (AUTH-001).
 *
 * Canon — `docs/ws4/00_decisions.md` **D-747** and **D-748**, and `docs/ws4/01_sequence.md` §3 order 6's exit
 * gate: "the monitor follows the authored waypoints in order at the authored speed, reverses at the loop's end,
 * and the machine reports `patrol` while it moves and `idle` while it waits".
 *
 * Every route, speed and wait in this file is an argument, because D-747 forbids the machine owning any of them:
 * a test that let `route.ts` keep a route of its own would pass while the hallway's monitor walked a line nobody
 * wrote. One case transcribes the shipped block (`hallway_north_1.json`) on purpose — that is the only place a
 * test may state those numbers, and it is what makes "the machine matches the record" checkable.
 *
 * The attention goes to the three ways an authority misbehaves in public: it overshoots a waypoint and oscillates
 * (so arrival is asserted as exact equality, the same rule `movement.ts:45-47` pins), it shrinks or `NaN`s at the
 * end of a leg (so the bounds are asserted across five hundred ticks), and it freezes at an endpoint instead of
 * turning back (so `turns` is asserted, not inferred from position). Malformed content is the fourth: the
 * validator is supposed to refuse it (D-724), and this is what it means if a pack reaches a build anyway.
 */

import { describe, expect, it } from "vitest";
import type { Vector3 } from "@rbr2/shared";
import {
  createPatrolRouteSystem,
  type PatrolRouteSnapshot,
  type PatrolRouteSystem,
  type PatrolRouteSystemOptions,
} from "./route";

const v = (x: number, y = 0, z = 0): Vector3 => ({ x, y, z });

/** A ten-metre leg along `+z` at one metre per second: one tick per metre, so every assertion is exact. */
const ROUTE = [v(0, 0, 0), v(0, 0, 10)];

function patrol(overrides: Partial<PatrolRouteSystemOptions> = {}): PatrolRouteSystem {
  return createPatrolRouteSystem({
    entityId: "char.generic_hall_monitor",
    waypoints: ROUTE,
    speedMps: 1,
    ...overrides,
  });
}

/** Spend `ticks` fixed steps of `step` seconds, and hand back the snapshot the last one left. */
function walk(system: PatrolRouteSystem, ticks: number, step = 1): PatrolRouteSnapshot {
  let snapshot = system.snapshot();
  for (let index = 0; index < ticks; index += 1) {
    system.tick(step);
    snapshot = system.snapshot();
  }
  return snapshot;
}

/** The report's field list, in one place: `boot.ts` and the `authorities:` segment read it off here. */
const REPORT_FIELDS = [
  "activity",
  "direction",
  "elapsedSeconds",
  "entityId",
  "live",
  "position",
  "remainingWaitSeconds",
  "speedMps",
  "state",
  "targetIndex",
  "turns",
  "waitSeconds",
  "waypointIndex",
  "yawRadians",
];

describe("createPatrolRouteSystem", () => {
  it("stands on the first waypoint facing down the leg, mid-stride rather than mid-wait", () => {
    // D-748 puts an authority on screen from frame one: who-is-where is the claim this wave makes, not
    // who-is-off-duty. Facing is `atan2(x, z)` — PLY-004's convention, so the monitor's yaw is comparable with
    // Roger's and with the crowd's on the same overlay line.
    const system = patrol();
    const first = system.snapshot();
    expect(system.name).toBe("patrol");
    expect(system.live).toBe(true);
    expect(first.live).toBe(true);
    expect(first.state).toBe("patrol");
    expect(first.activity).toBe("walking");
    expect(first.entityId).toBe("char.generic_hall_monitor");
    expect(first.position).toEqual({ x: 0, y: 0, z: 0 });
    expect(first.yawRadians).toBe(0);
    expect(first.waypointIndex).toBe(0);
    expect(first.targetIndex).toBe(1);
    expect(first.speedMps).toBe(1);
    expect(first.waitSeconds).toBe(0);
    expect(first.turns).toBe(0);
  });

  it("wears the character record's id, which is how one authority stays one entity", () => {
    // D-748's "exactly one authority entity" and PLY-005's one-subject-one-entity rule: the system's id is the
    // `char.*` id the pack already drew the hall monitor under, so `boot.ts` re-describes that character instead
    // of adding a second body beside it. The id is an argument for D-747's reason — the record owns it.
    expect(patrol({ entityId: "char.prefect" }).snapshot().entityId).toBe("char.prefect");
  });

  it("keeps the report shape the boot wiring and the overlay read", () => {
    // SC-6's machine half: the `authorities:` slot is built from `entityId` and `activity`. A rename here is a
    // silent `undefined` on the panel, so the field list is pinned rather than spot-checked.
    expect(Object.keys(patrol().snapshot()).sort()).toEqual(REPORT_FIELDS);
  });

  it("hands out copies, so a reader cannot steer the authority", () => {
    const system = patrol();
    const first = system.snapshot();
    first.position.z = 999;
    expect(system.snapshot().position).toEqual({ x: 0, y: 0, z: 0 });
    expect(system.snapshot()).not.toBe(first);
  });
});

describe("walking the authored route", () => {
  it("follows the waypoints in order at the authored speed", () => {
    // The exit gate's first clause, asserted as exact positions: one metre per second, one metre per tick.
    const system = patrol();
    expect(walk(system, 1).position).toEqual({ x: 0, y: 0, z: 1 });
    const mid = walk(system, 4);
    expect(mid.position).toEqual({ x: 0, y: 0, z: 5 });
    expect(mid.waypointIndex).toBe(0);
    expect(mid.targetIndex).toBe(1);
    expect(mid.direction).toBe(1);
    expect(mid.elapsedSeconds).toBe(5);
    // The tenth tick lands on the far end exactly. `moveToward` returns the destination when a step would
    // overshoot it, which is why arrival is `===` and not an epsilon test (`movement.ts:45-47`).
    const arrived = walk(system, 5);
    expect(arrived.position).toEqual({ x: 0, y: 0, z: 10 });
    expect(arrived.waypointIndex).toBe(1);
  });

  it("reverses at the end of the loop and shuttles rather than wrapping", () => {
    const system = patrol();
    const turned = walk(system, 11); // ten ticks to arrive, one to be on the way back.
    expect(turned.turns).toBe(1);
    expect(turned.direction).toBe(-1);
    expect(turned.waypointIndex).toBe(1);
    expect(turned.targetIndex).toBe(0);
    expect(turned.position).toEqual({ x: 0, y: 0, z: 9 });
    expect(turned.yawRadians).toBeCloseTo(Math.PI, 12); // facing back down the leg
    const home = walk(system, 9); // tick twenty: home again, and the near end is an endpoint too.
    expect(home.position).toEqual({ x: 0, y: 0, z: 0 });
    expect(home.turns).toBe(2);
    const back = walk(system, 10); // a round trip on a two-point route is two endpoint turnarounds.
    expect(back.position).toEqual({ x: 0, y: 0, z: 10 });
    expect(back.turns).toBe(3);
  });

  it("stays inside the authored leg over a long walk, with no `NaN` and no drift", () => {
    // Five hundred ticks at a speed that does not divide the leg evenly: this is where float residue would show
    // up as an authority standing in the wall, and a `NaN` position is the failure mode `movement.ts` exists for.
    const system = patrol({ speedMps: 0.7 });
    for (let index = 0; index < 500; index += 1) {
      system.tick(0.25);
      const snapshot = system.snapshot();
      expect(Number.isFinite(snapshot.position.z)).toBe(true);
      expect(Number.isFinite(snapshot.yawRadians)).toBe(true);
      expect(snapshot.position.x).toBe(0);
      expect(snapshot.position.z).toBeGreaterThanOrEqual(0);
      expect(snapshot.position.z).toBeLessThanOrEqual(10);
    }
    // 125 s at 0.7 m/s is 87.5 m of a 10 m leg, so eight endpoint turnarounds and no ninth: the count is exact
    // because arrival clamps to the destination rather than accumulating residue.
    expect(system.snapshot().turns).toBe(8);
  });

  it("treats an interior waypoint as a corner: it turns its head and keeps its feet moving", () => {
    // Only the ends of the polyline are endpoints, and the wait is authored for the ends. Holding a monitor still
    // at a corner it never asked to stop at would be the machine deciding what a route means.
    const system = patrol({ waypoints: [v(0, 0, 0), v(10, 0, 0), v(10, 0, 10)], waitSeconds: 2 });
    const cornered = walk(system, 10);
    expect(cornered.position).toEqual({ x: 10, y: 0, z: 0 });
    expect(cornered.activity).toBe("walking");
    expect(cornered.turns).toBe(0);
    expect(cornered.waypointIndex).toBe(1);
    expect(cornered.targetIndex).toBe(2);
    expect(cornered.direction).toBe(1);
    expect(cornered.yawRadians).toBeCloseTo(Math.PI / 2, 12); // still facing the way it came in
    const downTheSecondLeg = walk(system, 1);
    expect(downTheSecondLeg.position).toEqual({ x: 10, y: 0, z: 1 });
    expect(downTheSecondLeg.yawRadians).toBeCloseTo(0, 12);
    const arrived = walk(system, 9);
    expect(arrived.position).toEqual({ x: 10, y: 0, z: 10 });
    expect(arrived.activity).toBe("idle"); // the far end is an endpoint, so it owes the wait
  });
});

describe("the authored wait", () => {
  it("holds the authority at the end of the loop for exactly the authored seconds", () => {
    const system = patrol({ waitSeconds: 3 });
    const arrived = walk(system, 10);
    expect(arrived.position).toEqual({ x: 0, y: 0, z: 10 });
    expect(arrived.activity).toBe("idle");
    expect(arrived.remainingWaitSeconds).toBe(3);
    expect(arrived.turns).toBe(0); // waiting is not turning; the reversal is still owed
    const waiting = walk(system, 2);
    expect(waiting.position).toEqual({ x: 0, y: 0, z: 10 }); // the wait spends no metres
    expect(waiting.activity).toBe("idle");
    expect(waiting.remainingWaitSeconds).toBe(1);
    // The tick the wait expires on is spent standing, and the reversal lands on it: three whole seconds of
    // stillness, not two-and-a-bit. The walk then resumes from the same point with no stride lost or gained.
    const expired = walk(system, 1);
    expect(expired.activity).toBe("walking");
    expect(expired.remainingWaitSeconds).toBe(0);
    expect(expired.turns).toBe(1);
    expect(expired.direction).toBe(-1);
    expect(expired.position).toEqual({ x: 0, y: 0, z: 10 });
    expect(walk(system, 1).position).toEqual({ x: 0, y: 0, z: 9 });
  });

  it("turns around on arrival when the block authors no wait at all", () => {
    const system = patrol();
    expect(system.snapshot().waitSeconds).toBe(0);
    const turned = walk(system, 10);
    expect(turned.turns).toBe(1);
    expect(turned.activity).toBe("walking");
    expect(turned.remainingWaitSeconds).toBe(0);
  });

  it("reads a broken wait as no wait rather than standing still forever", () => {
    for (const waitSeconds of [Number.NaN, -4, Number.POSITIVE_INFINITY, 0]) {
      const system = patrol({ waitSeconds });
      expect(system.snapshot().waitSeconds).toBe(0);
      const turned = walk(system, 10);
      expect(turned.turns).toBe(1);
      expect(turned.activity).toBe("walking");
    }
  });
});

describe("what the machine reports", () => {
  it("reports `patrol` as its state the whole time and puts the wait on the other axis", () => {
    // The exit gate's second clause. `AuthorityState` is Architecture-owned and has no `idle` in it (D-813), and
    // escalation to `suspicious`/`chase` is AUTH-002's (D-748) — so `state` never leaves `patrol` here and the
    // moving/stopped distinction the overlay prints is `activity`. `state-machine.ts:9-16` set this precedent.
    const system = patrol({ waitSeconds: 2 });
    const states = new Set<string>();
    const activities = new Set<string>();
    for (let index = 0; index < 24; index += 1) {
      system.tick(1);
      const snapshot = system.snapshot();
      states.add(snapshot.state);
      activities.add(snapshot.activity);
    }
    expect([...states]).toEqual(["patrol"]);
    expect(activities.has("walking")).toBe(true);
    expect(activities.has("idle")).toBe(true);
  });

  it("reports the authored speed and wait back, including when they were unusable", () => {
    expect(patrol({ speedMps: 1.2, waitSeconds: 4 }).snapshot().speedMps).toBe(1.2);
    expect(patrol({ speedMps: 1.2, waitSeconds: 4 }).snapshot().waitSeconds).toBe(4);
    // `0` is the report for "this block cannot walk anybody", which is what lets the shell print `none` rather
    // than draw an authority at a speed no clock could keep.
    expect(patrol({ speedMps: Number.NaN }).snapshot().speedMps).toBe(0);
    expect(patrol({ speedMps: 0 }).snapshot().speedMps).toBe(0);
  });
});

describe("content that cannot walk anybody", () => {
  // D-724's division of labour: `content:validate` refuses a malformed `patrol` block, and this is what it means
  // if one reaches a build anyway — the system refuses to walk anyone. Inert is not fatal, and it is never `NaN`.
  const unusable: [string, Partial<PatrolRouteSystemOptions>][] = [
    ["no waypoints", { waypoints: [] }],
    ["one waypoint, so no direction to face and no end to turn at", { waypoints: [v(0, 0, 5)] }],
    ["a speed of zero", { speedMps: 0 }],
    ["a speed that is not a number", { speedMps: Number.NaN }],
    ["a negative speed", { speedMps: -1.2 }],
    ["no entity to be — the shape `boot.ts` passes for a zone with no `patrol` block", { entityId: "" }],
    [
      "waypoints that are all malformed",
      { waypoints: [v(Number.NaN, 0, 0), v(Number.POSITIVE_INFINITY, 0, 0), null, undefined] },
    ],
  ];

  for (const [label, overrides] of unusable) {
    it(`registers but stays inert: ${label}`, () => {
      const system = patrol(overrides);
      expect(system.live).toBe(false);
      expect(system.snapshot().live).toBe(false);
      const before = system.snapshot().position;
      const after = walk(system, 30);
      expect(after.turns).toBe(0);
      expect(after.position).toEqual(before); // including the origin: nobody is parked anywhere
      expect(Number.isFinite(after.yawRadians)).toBe(true);
      expect(Number.isFinite(after.speedMps)).toBe(true);
    });
  }

  it("drops a malformed waypoint instead of clamping it somewhere the record never stated", () => {
    // The crowd's `usableRoute` rule applied to a route: dropping can shorten a leg, clamping would relocate a
    // point to a coordinate the zone JSON does not contain. Facing is the tell — a clamped stand-in for the
    // broken middle point would send the monitor off along the `z` axis instead of the diagonal.
    const system = patrol({ waypoints: [v(0, 0, 0), v(Number.NaN, 0, 5), v(10, 0, 10)] });
    expect(system.live).toBe(true);
    expect(system.snapshot().yawRadians).toBeCloseTo(Math.PI / 4, 12);
    const midway = walk(system, 5);
    expect(midway.targetIndex).toBe(1); // the far end is index 1 of the two usable points
    expect(midway.position.x).toBeCloseTo(5 / Math.SQRT2, 9); // straight down the diagonal, never via x = 0

    // The leg is hypot(10, 10) ≈ 14.14 m at the fixture's 1 m/s, so a whole number of seconds never lands on the
    // end. Quarter-second steps until the turnaround, watching how far out it got: arrival is an equality test on
    // the waypoint (`movement.ts:45-47`) and with no wait authored the tick's leftover metres carry back down the
    // leg (`route.ts`'s `walk`), so the endpoint itself is not something a snapshot ever shows. The turn is.
    let turned = false;
    let furthestX = 0;
    for (let tick = 0; tick < 200 && !turned; tick += 1) {
      system.tick(0.25);
      const snapshot = system.snapshot();
      furthestX = Math.max(furthestX, snapshot.position.x);
      turned = snapshot.turns >= 1;
    }

    expect(turned).toBe(true);
    const at = system.snapshot();
    // It turned standing on the last usable waypoint and headed for the first — not on a clamped corner at
    // `x = 0`, which is where a repaired middle point would have taken it.
    expect(at.waypointIndex).toBe(1);
    expect(at.targetIndex).toBe(0);
    expect(at.direction).toBe(-1);
    expect(at.turns).toBe(1);
    expect(at.yawRadians).toBeCloseTo(-Math.PI * 0.75, 12); // turned back down the same diagonal
    expect(furthestX).toBeGreaterThan(9);
    expect(furthestX).toBeLessThanOrEqual(10 + 1e-9); // it never walks past the coordinate the record states
    expect(Math.hypot(10 - at.position.x, 10 - at.position.z)).toBeLessThanOrEqual(0.25 + 1e-9);
  });

  it("advances nothing for a delta it cannot trust", () => {
    // `movement.ts:12-14`'s rule, and the only guard against a broken frame time putting the monitor through a
    // wall. Elapsed time is not advanced either, so a panel cannot read a frozen authority as a slow one.
    const system = patrol();
    walk(system, 5);
    const before = system.snapshot();
    for (const deltaSeconds of [Number.NaN, Number.POSITIVE_INFINITY, -1, 0]) {
      system.tick(deltaSeconds);
      const after = system.snapshot();
      expect(after.position).toEqual(before.position);
      expect(after.turns).toBe(before.turns);
      expect(after.elapsedSeconds).toBe(before.elapsedSeconds);
    }
  });

  it("holds the walk shut without dropping the system, and picks it up where it stopped", () => {
    // The zone-transition seam `GameHandle.crowd` shares (finding F-5): an authority another zone owns is frozen,
    // not deleted, and its position resumes rather than teleporting to the first waypoint.
    const system = patrol();
    walk(system, 3);
    system.setActive(false);
    const held = walk(system, 20);
    expect(held.live).toBe(true); // still an authority on a route — just not walking right now
    expect(held.turns).toBe(0);
    expect(held.position).toEqual({ x: 0, y: 0, z: 3 });
    expect(held.elapsedSeconds).toBe(23); // elapsed still counts: "held" reads differently from "not running"
    system.setActive(true);
    expect(walk(system, 1).position).toEqual({ x: 0, y: 0, z: 4 });
  });

  it("walks the shipped hallway leg: 38 m at 1.2 m/s with a 4 s wait at each end", () => {
    // Transcribed from `packages/content/json/zones/hallway_north_1.json`'s `patrol` block — the one place a test
    // may state the pack's numbers, because "the machine matches the record" is only checkable against them. The
    // leg is 38 m at 1.2 m/s, so arrival lands two thirds of the way through tick 32, the four-second wait ends
    // with tick 36, and the monitor is a metre and change back down the hall by tick 37.
    const system = patrol({
      waypoints: [v(1.25, 0, 14), v(1.25, 0, 52)],
      speedMps: 1.2,
      waitSeconds: 4,
    });
    expect(walk(system, 5).position.z).toBeCloseTo(20, 9); // five seconds spent, six metres walked
    const waiting = walk(system, 28); // tick 33
    expect(waiting.position.z).toBeCloseTo(52, 9);
    expect(waiting.activity).toBe("idle");
    expect(waiting.turns).toBe(0);
    const turned = walk(system, 3); // tick 36
    expect(turned.turns).toBe(1);
    expect(turned.activity).toBe("walking");
    expect(turned.position.z).toBeCloseTo(52, 9);
    expect(walk(system, 1).position.z).toBeCloseTo(50.8, 9); // tick 37
    expect(system.snapshot().position.x).toBeCloseTo(1.25, 12); // it never leaves the wall line
  });
});




