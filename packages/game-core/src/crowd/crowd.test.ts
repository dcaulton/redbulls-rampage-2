/**
 * CRWD-001: the zone crowd — D-749's five clauses, run against the record that authorises them.
 *
 * The specification is **D-749** (`docs/ws4/00_decisions.md`, "Crowd spawn and despawn rule") and the
 * crowd clause of the order-4 exit gate (`docs/ws4/01_sequence.md:117-120`): "the number of ambient
 * students in the first zone matches the content-configured crowd count, they walk their authored routes
 * at the configured speed, and each one despawns at the end of its route". The overlay half of that
 * sentence lives in `apps/web/src/boot.test.ts` and `test/crowd-boot-render.test.ts`; this file carries the
 * three clauses the system owns.
 *
 * The record is the real one: `packages/content/json/zones/hallway_north_1.json`, read the way
 * `score/score.test.ts:31-44` reads `fire_alarm.json` and for the reason that file gives — a hand-built
 * fixture would let a crowd system pass without the shipped `crowd` block ever having been read. The
 * numbers are then pinned (`targetCount: 6`, `arrivalWindowSeconds: 600`, `priority: "normal"`, and a
 * 34-metre route down `+z`), so a content edit moves these tests instead of sliding underneath them, and
 * every timing assertion below is stated in terms of *those* numbers rather than a literal.
 *
 * What is deliberately absent, because D-749 says the crowd "does not participate in gameplay": no event
 * assertions (the system holds no bus and there is no crowd channel in `@rbr2/shared`'s registry), no
 * physics or collider assertions, no player, no push, no obstacle avoidance. Two of this file's tests
 * exist to keep that absence honest rather than accidental: the corridor invariant (a member's x and y
 * never move, because the authored route is a straight line and the system has no reason to leave it) and
 * the determinism test (same content, same tick count, same layout — exit-gate clause 4).
 */

import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import type { Vector3 } from "@rbr2/shared";
import { createCrowdSystem, crowdIdPrefixFor, type CrowdSystem } from "./crowd-system.js";
import {
  CROWD_WALK_SPEED_MPS,
  crowdArrivalTimesSeconds,
  usableRoute,
  type CrowdPriority,
} from "./tuning.js";

const here = path.dirname(fileURLToPath(import.meta.url));
const zonesDir = path.resolve(here, "../../../content/json/zones");

interface ZoneCrowd {
  readonly zoneId: string;
  readonly targetCount: number;
  readonly arrivalWindowSeconds: number;
  readonly priority: CrowdPriority;
  readonly route: readonly Vector3[];
}

/**
 * Reads one zone's `crowd` block straight off the shipped record.
 *
 * Zone packs are `{ "$comment", "zones": [ … ] }` wrappers, and `crowd.routes` is one flat array of
 * waypoints rather than a list of routes (`zone.schema.json`'s `routes.items` is a `vector3`, which
 * D-749 calls out in prose). game-core parses no content at runtime — this is a test reading a file, and
 * what the shell does with it is `test/crowd-boot-render.test.ts`'s subject.
 */
function loadCrowd(file: string, zoneId: string): ZoneCrowd {
  const document = JSON.parse(readFileSync(path.join(zonesDir, file), "utf8")) as {
    zones?: {
      id?: string;
      crowd?: {
        targetCount?: number;
        arrivalWindowSeconds?: number;
        priority?: string;
        routes?: (Vector3 | null)[];
      };
    }[];
  };
  const [record] = document.zones ?? [];
  if (document.zones?.length !== 1 || record?.id !== zoneId) {
    throw new RangeError(`[rbr2] expected the one zone ${zoneId} in ${file}`);
  }
  const crowd = record.crowd;
  if (crowd === undefined) throw new RangeError(`[rbr2] ${zoneId} has no crowd block in ${file}`);
  return {
    zoneId,
    targetCount: crowd.targetCount ?? 0,
    arrivalWindowSeconds: crowd.arrivalWindowSeconds ?? 0,
    // `zone.schema.json` types `priority` as the enum `["boot", "normal"]`; the pack is the contract.
    priority: (crowd.priority ?? "normal") as CrowdPriority,
    route: usableRoute(crowd.routes),
  };
}

const HALLWAY = loadCrowd("hallway_north_1.json", "zone.hallway_north_1");
const ENTRANCE = loadCrowd("north_entrance.json", "zone.north_entrance");

/** `hallway_north_1.json`'s route: three waypoints due north, 16 m + 18 m. */
function routeMetres(route: readonly Vector3[]): number {
  let total = 0;
  for (let i = 1; i < route.length; i += 1) {
    const a = route[i - 1]!;
    const b = route[i]!;
    total += Math.hypot(b.x - a.x, b.y - a.y, b.z - a.z);
  }
  return total;
}

const ROUTE_METRES = routeMetres(HALLWAY.route);
const ROUTE_START_Z = HALLWAY.route[0]!.z;
const ROUTE_END_Z = HALLWAY.route[HALLWAY.route.length - 1]!.z;

interface Overrides {
  readonly targetCount?: number;
  readonly arrivalWindowSeconds?: number;
  readonly priority?: CrowdPriority;
  readonly route?: readonly Vector3[];
  readonly speedMps?: number;
  readonly idPrefix?: string;
}

function crowd(options: Overrides = {}): CrowdSystem {
  return createCrowdSystem({
    targetCount: HALLWAY.targetCount,
    arrivalWindowSeconds: HALLWAY.arrivalWindowSeconds,
    priority: HALLWAY.priority,
    route: HALLWAY.route,
    ...options,
  });
}


/** One removal event per tick, collected the way the shell will consume them: snapshot by snapshot. */
interface Tape {
  readonly live: number[];
  readonly removed: string[][];
}

const TICK = 1 / 60;
const ticksFor = (seconds: number): number => Math.round(seconds / TICK);

/** One removal event per tick, collected the way the shell will consume them: snapshot by snapshot. */
function record(system: CrowdSystem, ticks: number, stepSeconds = TICK): Tape {
  const live: number[] = [];
  const removed: string[][] = [];
  for (let i = 0; i < ticks; i += 1) {
    system.tick(stepSeconds);
    const snapshot = system.snapshot();
    live.push(snapshot.live);
    removed.push([...snapshot.removed]);
  }
  return { live, removed };
}

/** The flat index into `removed` at which an id first disappears, or -1. */
function removalTick(tape: Tape, id: string): number {
  return tape.removed.findIndex((tick) => tick.includes(id));
}

describe("the record this suite walks out of", () => {
  it("is the boot hallway: six students over a ten-minute window, due north", () => {
    // If the pack changes, every number below changes with it — deliberately, and from one place.
    expect(HALLWAY.targetCount).toBe(6);
    expect(HALLWAY.arrivalWindowSeconds).toBe(600);
    expect(HALLWAY.priority).toBe("normal");
    expect(HALLWAY.route).toEqual([
      { x: 0, y: 0, z: 14 },
      { x: 0, y: 0, z: 30 },
      { x: 0, y: 0, z: 48 },
    ]);
    expect(ROUTE_METRES).toBeCloseTo(34, 6);
  });

  it("is one polyline, not the per-student list the field name hints at", () => {
    // D-749: "the schema's `routes` is one array of waypoints, not a list of routes". SC-4 records the
    // consequence — everyone shares a line, so members are placed on it in time, not spread through space.
    expect(HALLWAY.route).toHaveLength(3);
    // The other authored crowd is the boot-priority one, which is what gives this suite a real record for
    // the "fills immediately" branch instead of a synthetic override.
    expect(ENTRANCE.targetCount).toBe(12);
    expect(ENTRANCE.priority).toBe("boot");
    expect(ENTRANCE.arrivalWindowSeconds).toBe(300);
    expect(ENTRANCE.route).toHaveLength(3);
  });
});

describe("V-1: the release schedule is D-749's rule, on the shipped numbers", () => {
  it("releases the first two at t = 0 and spaces the rest across window / target", () => {
    // "the rest start staggered evenly across `arrivalWindowSeconds / targetCount`" — the span is the
    // division (600 / 6 = 100 s) and the remaining four are spaced `100 / 4` apart inside it.
    expect(crowdArrivalTimesSeconds(HALLWAY)).toEqual([0, 0, 25, 50, 75, 100]);
    // "`boot` fills immediately, `normal` uses the stagger" — and the north entrance is the authored boot zone.
    expect(crowdArrivalTimesSeconds(ENTRANCE)).toEqual(new Array<number>(12).fill(0));
    // Edges from the schema, not from taste: nothing asked for, nothing released…
    expect(crowdArrivalTimesSeconds({ targetCount: 0 })).toEqual([]);
    // …a target the opening batch already covers…
    expect(crowdArrivalTimesSeconds({ targetCount: 2, arrivalWindowSeconds: 600 })).toEqual([0, 0]);
    // …and `arrivalWindowSeconds` is optional, so a stagger with no window has no span to span.
    expect(crowdArrivalTimesSeconds({ targetCount: 4 })).toEqual([0, 0, 0, 0]);
  });

  it("holds two walkers at t = 0, then releases one more every twenty-five seconds", () => {
    const system = crowd();
    system.tick(TICK);
    // t ≈ 0: the opening batch is walking and nobody else has appeared (SC-2's `t = 0` term).
    expect(system.snapshot().live).toBe(2);

    // The samples sit clear of any retirement tick: a lap is 1700 ticks, so the membership set dips one
    // tick every 1700 (plus each student's own offset), and none of these land on it.
    for (const [atSeconds, live] of [[24, 2], [26, 3], [51, 4], [76, 5], [101, 6]] as const) {
      const fresh = crowd();
      for (let i = 0; i < ticksFor(atSeconds); i += 1) fresh.tick(TICK);
      expect(fresh.snapshot().live).toBe(live);
    }

    // "six live by mid-window" — the exit gate's clause, satisfied a full 200 s early by the span reading
    // F-3 records (SC-2), and unreachable at any walking speed under the spread-across-600-s reading.
    const midpoint = crowd();
    for (let i = 0; i < ticksFor(300); i += 1) midpoint.tick(TICK);
    expect(midpoint.snapshot().live).toBe(HALLWAY.targetCount);
  });

  it("puts a boot-priority zone's whole target on the route on the first tick", () => {
    const system = createCrowdSystem({
      targetCount: ENTRANCE.targetCount,
      arrivalWindowSeconds: ENTRANCE.arrivalWindowSeconds,
      priority: ENTRANCE.priority,
      route: ENTRANCE.route,
    });
    system.tick(TICK);
    expect(system.snapshot().live).toBe(ENTRANCE.targetCount);
  });

  it("releases nobody at all for a target of zero, however long it runs", () => {
    // The exit gate's second sentence; the "and no overlay segment" half is the shell's, asserted in
    // `test/crowd-boot-render.test.ts`.
    const system = crowd({ targetCount: 0 });
    for (let i = 0; i < ticksFor(600); i += 1) system.tick(TICK);
    expect(system.snapshot()).toMatchObject({ target: 0, live: 0, members: [], removed: [] });
  });

  it("stays inert on a route with one waypoint instead of inventing a heading", () => {
    const system = crowd({ route: [{ x: 0, y: 0, z: 14 }] });
    for (let i = 0; i < ticksFor(600); i += 1) system.tick(TICK);
    expect(system.snapshot().live).toBe(0);
  });
});

describe("V-2: a member walks the authored polyline at the configured speed", () => {
  it("covers speed × elapsed along the first segment", () => {
    // F-1: no shipped record authors a speed, so the default is the configured number — and it is pinned
    // here rather than trusted, because "the configured speed" is only meaningful if someone fixed it.
    expect(CROWD_WALK_SPEED_MPS).toBe(1.2);
    const system = crowd();
    for (let i = 0; i < 60; i += 1) system.tick(TICK);
    const first = system.snapshot().members[0];
    expect(first).toBeDefined();
    // One second at 1.2 m/s from the route's first waypoint — no easing, no acceleration ramp.
    expect(first!.position.z).toBeCloseTo(ROUTE_START_Z + CROWD_WALK_SPEED_MPS, 6);
    expect(first!.waypointIndex).toBe(0);
  });

  it("spends a tick's leftover metres on the next segment instead of losing them at the corner", () => {
    // A metre per tick so the arithmetic is exact and the failure mode is unmistakable: a walker that
    // re-aims at the next waypoint without carrying the remainder would sit at `z = 10` for that tick.
    const system = crowd({
      speedMps: 60,
      route: [
        { x: 0, y: 0, z: 0 },
        { x: 0, y: 0, z: 10 },
        { x: 0, y: 0, z: 20 },
      ],
    });
    for (let i = 0; i < 10; i += 1) system.tick(TICK);
    let first = system.snapshot().members[0];
    expect(first!.position.z).toBeCloseTo(10, 9); // the corner, exactly, on the tick that reaches it.
    expect(first!.waypointIndex).toBe(1);

    system.tick(TICK);
    first = system.snapshot().members[0];
    expect(first!.position.z).toBeCloseTo(11, 9); // …and the full metre on the far side of it.
    expect(first!.waypointIndex).toBe(1);
  });

  it("turns to face the new segment the tick it reaches the corner", () => {
    const system = crowd({
      speedMps: 60,
      route: [
        { x: 0, y: 0, z: 0 },
        { x: 0, y: 0, z: 10 },
        { x: 10, y: 0, z: 10 },
      ],
    });
    system.tick(TICK);
    // Walking due north is yaw 0 under PLY-004's `atan2(x, z)` — the same reading Roger's yaw uses.
    expect(system.snapshot().members[0]!.yawRadians).toBeCloseTo(0, 9);
    for (let i = 1; i < 10; i += 1) system.tick(TICK);
    // Due east from the corner is `+x`, which that convention puts at +π/2 — a yaw a renderer can feed the
    // same path it already uses for the player. ANIM-001 owns turning it into a turn (SC-7).
    expect(system.snapshot().members[0]!.yawRadians).toBeCloseTo(Math.PI / 2, 9);
  });

  it("never leaves the corridor the route defines, across three laps", () => {
    // The authored route is a straight line down `+z` at `x = 0`, so any lateral drift is the system
    // inventing a route of its own — the thing D-749's "linear along authored waypoint sequences" forbids,
    // and the cheapest available guard until a route with a turn in the pack (F-5) makes it structural.
    const system = crowd();
    const lapTicks = Math.round((ROUTE_METRES / CROWD_WALK_SPEED_MPS) * 60);
    for (let i = 0; i < lapTicks * 3; i += 1) {
      system.tick(TICK);
      for (const member of system.snapshot().members) {
        expect(member.position.x).toBe(0);
        expect(member.position.y).toBe(0);
        expect(member.position.z).toBeGreaterThanOrEqual(ROUTE_START_Z);
        expect(member.position.z).toBeLessThanOrEqual(ROUTE_END_Z);
      }
    }
  });

  it("is the same layout for the same content and the same number of ticks", () => {
    // Exit-gate clause 4's floor: a layout that differs run to run cannot be compared against a reference,
    // and there is no RNG and no wall-clock read in this system for it to differ from.
    const left = crowd();
    const right = crowd();
    for (let i = 0; i < 2000; i += 1) {
      left.tick(TICK);
      right.tick(TICK);
    }
    expect(left.snapshot().members).toEqual(right.snapshot().members);
    expect(left.entityIds()).toEqual(right.entityIds());
  });
});

describe("V-3: each member despawns at the end of its route and re-enters at the start", () => {
  // 34 m at 1.2 m/s is 28 1/3 s — 1700 ticks at 60 Hz, and the float residue can move that by a tick.
  // Every assertion below is anchored to the tick the tape reports, not to a literal.
  const lapTicks = Math.round((ROUTE_METRES / CROWD_WALK_SPEED_MPS) * 60);
  const prefix = crowdIdPrefixFor("zone.hallway_north_1");

  it("drops the id of a member that reached the last waypoint, on the tick after", () => {
    const system = crowd({ idPrefix: prefix });
    const tape = record(system, lapTicks + 8);
    const retiredAt = removalTick(tape, `${prefix}.0`);
    expect(retiredAt).toBeGreaterThanOrEqual(lapTicks);
    expect(retiredAt).toBeLessThanOrEqual(lapTicks + 2);

    // Students 0 and 1 were released together on the same tick, so they reach the terminal waypoint on the
    // same tick and leave on the same tick. The population is stated relative to the tick before rather
    // than as a literal so the assertion is about the retirement, not about how many the schedule had
    // released by 28 s.
    expect(tape.removed[retiredAt]).toEqual([`${prefix}.0`, `${prefix}.1`]);
    expect(tape.live[retiredAt]).toBe(tape.live[retiredAt - 1]! - 2);
    expect(tape.live[retiredAt + 1]).toBe(tape.live[retiredAt - 1]);
    // Only one tick in this window reports a removal — the despawn is a single tick wide per lap, not a
    // state that lingers across a few frames. (The other four students are still mid-lap here: their own
    // retirements land a lap later each, at 25 s × n + 28.35 s.)
    expect(tape.removed.filter((tick) => tick.length > 0)).toHaveLength(1);
  });

  it("re-admits a retired member at the first waypoint one tick after the drop", () => {
    // The one-tick gap is the point: a same-tick swap would keep the id in the membership set, and the
    // renderer would never see the despawn the exit gate asks it to show.
    const probe = crowd({ idPrefix: prefix });
    const retiredAt = removalTick(record(probe, lapTicks + 8), `${prefix}.0`);

    // `tape` index k is the state after k + 1 ticks, so the retirement happened on tick `retiredAt + 1` and
    // the re-admission lands at the end of the tick after it. A fresh system run to exactly that tick is how
    // "on the first waypoint" can be asserted as an equality instead of a shrug.
    const system = crowd({ idPrefix: prefix });
    for (let i = 0; i < retiredAt + 2; i += 1) system.tick(TICK);
    const back = system.snapshot().members.find((member) => member.id === `${prefix}.0`);
    expect(back).toBeDefined();
    // Re-admitted at the first waypoint and walked for that one tick — the fresh appearance is at the head of
    // the route, not at a blend of the end of the last lap and the start of this one.
    expect(back!.position.z).toBeCloseTo(ROUTE_START_Z + CROWD_WALK_SPEED_MPS * TICK, 9);
    expect(back!.position.x).toBe(0);
    expect(back!.waypointIndex).toBe(0);
    expect(back!.lap).toBe(1); // its own slot and identity reused; the lap count is what changed (N-7).

    system.tick(TICK);
    const walking = system.snapshot().members.find((member) => member.id === `${prefix}.0`);
    expect(walking!.position.z).toBeCloseTo(ROUTE_START_Z + 2 * CROWD_WALK_SPEED_MPS * TICK, 9); // and it walks on.
  });

  it("holds the population at the target once the schedule is spent", () => {
    const system = crowd();
    const { live } = record(system, ticksFor(700));
    expect(Math.max(...live)).toBe(HALLWAY.targetCount);
    // At most the initial batch's worth retires on one tick (students 0 and 1 share a start time), and a
    // retirement is one tick wide — so the count dips, comes back, and never falls further.
    const settled = live.slice(ticksFor(410));
    expect(Math.min(...settled)).toBeGreaterThanOrEqual(HALLWAY.targetCount - 2);
    expect(Math.max(...settled)).toBe(HALLWAY.targetCount);
  });

  it("walks members out when the zone goes inactive, and stops releasing", () => {
    // SC-5. `boot` holds one active zone and nothing can deactivate it until N-4's transition exists, so
    // this tests the system's rule, not a state the shipped game can reach.
    const system = crowd({ priority: "boot", idPrefix: prefix });
    system.tick(TICK);
    expect(system.snapshot().live).toBe(HALLWAY.targetCount);
    const startedAt = system.snapshot().members[0]!.position.z;
    system.setActive(false);
    for (let i = 0; i < lapTicks / 2; i += 1) system.tick(TICK);
    // Already-walking members keep walking: deactivation is neither a freeze nor an instant despawn.
    expect(system.snapshot().members[0]!.position.z).toBeGreaterThan(startedAt);
    const tape = record(system, lapTicks);
    expect(tape.removed.flat()).toHaveLength(HALLWAY.targetCount); // six ids, one tick, all of them.
    expect(system.snapshot().live).toBe(0); // …and none of them re-enters while the zone is inactive.
  });

  it("keys members outside the `char.` namespace, with the zone in the id", () => {
    // SC-6: `char.generic_student` is one content record with one unique entity id (D-734) that six
    // students share, so the crowd mints its own keys — and staying out of `char.` is also what keeps this
    // population out of `test/character-binding-boot.test.ts`'s NPC census.
    expect(prefix).toBe("crowd.hallway_north_1");
    expect(crowdIdPrefixFor("north_entrance")).toBe("crowd.north_entrance");
    const system = crowd({ idPrefix: prefix });
    system.tick(TICK);
    const ids = system.entityIds();
    expect(ids).toEqual([`${prefix}.0`, `${prefix}.1`]);
    expect(ids.every((id) => !id.startsWith("char."))).toBe(true);
  });
});


