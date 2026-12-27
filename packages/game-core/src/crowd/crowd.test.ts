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
import {
  createCrowdSystem,
  crowdIdPrefixFor,
  type CrowdMember,
  type CrowdSystem,
} from "./crowd-system.js";
import {
  CROWD_HEIGHT_SCALE_RANGE,
  CROWD_LANE_HALF_WIDTH_METRES,
  CROWD_LANE_PATTERN,
  CROWD_WALK_SPEED_MPS,
  crowdArrivalTimesSeconds,
  crowdLaneOffsetMetresFor,
  crowdTwinStartIndex,
  crowdVariantIndexFor,
  crowdVariantSeedFor,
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
  readonly variantPool?: readonly string[];
  readonly variantSeed?: number;
  readonly heightScaleRange?: readonly [number, number];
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

/* --------------------------------------------------------------------------------------------
 * CRWD-002 — lanes, three bodies, one twin pair (D-761 / CR-5-5).
 *
 * The specification is `docs/ws5/00_decisions.md` **D-761** read with the order-5 exit gate
 * (`docs/ws5/01_sequence.md`), which names four of these assertions literally: the lanes of six members over
 * the one shipped polyline are `[0, +1, -1, 0, +1, -1]`; two constructions with the same seed return the same
 * three ids; "the twin pair is adjacent and shares one variant id and one height scale"; and "a `targetCount`
 * of 1 produces lane 0 and no twin". The bodies themselves are CR-5-5's three records — here they are a pool
 * of id strings, because game-core is content-blind and the pack half of that contract is
 * `tools/content-validate/src/pack.test.ts`.
 * -------------------------------------------------------------------------------------------- */

/** CR-5-5's three crowd bodies, as the shell would hand them over (`crowdBodiesFor` in `apps/web`). */
const BODIES = ["char.generic_student_a", "char.generic_student_b", "char.generic_student_c"];
/** D-761's "seeded off the zone id" — the same derivation `apps/web/src/boot.ts` performs. */
const SEED = crowdVariantSeedFor(HALLWAY.zoneId);

/**
 * The hallway crowd, fully released: `boot` priority puts all six on the first tick, so the snapshot's order is
 * the authored slot order the lanes, the deal and the twin are indexed by. Override anything by keyword.
 */
function house(overrides: Overrides = {}): readonly CrowdMember[] {
  const system = crowd({ priority: "boot", variantPool: BODIES, variantSeed: SEED, ...overrides });
  system.tick(TICK);
  return system.snapshot().members;
}

describe("V-6: lanes fan a crowd off the authored polyline (D-761)", () => {
  it("gives the shipped six the gate's [0, +1, -1, 0, +1, -1]", () => {
    const members = house();
    expect(members).toHaveLength(HALLWAY.targetCount);
    expect(members.map((member) => member.lane)).toEqual([0, 1, -1, 0, 1, -1]);
    // The pattern is the gate's, and the width is the one that clears a 0.9 m body and a 1.5 m spacing.
    expect([...CROWD_LANE_PATTERN]).toEqual([0, 1, -1]);
    expect(CROWD_LANE_HALF_WIDTH_METRES).toBeCloseTo(0.45, 12);
    for (const member of members) {
      expect(member.laneOffsetMetres).toBeCloseTo(member.lane * CROWD_LANE_HALF_WIDTH_METRES, 12);
    }
    // Three abreast occupy three lanes — the point of the pattern is that nobody walks inside anybody.
    expect(new Set(members.slice(0, 3).map((member) => member.lane))).toEqual(new Set([0, 1, -1]));
  });

  it("holds `position` on the authored route and puts the whole offset in `lanePosition`", () => {
    const [start] = HALLWAY.route;
    for (const member of house()) {
      // Both shipped routes are straight lines along x = 0, so the authored polyline is checkable exactly.
      expect(member.position.x).toBe(start!.x);
      expect(member.position.y).toBe(start!.y);
      // The lane is lateral only: it moves a student sideways, never up the route or off the ground plane.
      expect(member.lanePosition.z).toBe(member.position.z);
      expect(member.lanePosition.y).toBe(member.position.y);
      expect(member.lanePosition.x - member.position.x).toBeCloseTo(
        crowdLaneOffsetMetresFor(member.index),
        12,
      );
    }
    // In half-width units rather than metres, so a tuning change reads as a pattern change, not a green test.
    expect(
      house().map((member) =>
        Math.round((member.lanePosition.x - member.position.x) / CROWD_LANE_HALF_WIDTH_METRES),
      ),
    ).toEqual([0, 1, -1, 0, 1, -1]);
  });

  it("walks due north in lane, so the heading is still the route's", () => {
    for (const member of house()) {
      expect(member.yawRadians).toBeCloseTo(0, 12);
      expect(Math.abs(member.lanePosition.x)).toBeLessThanOrEqual(
        CROWD_LANE_HALF_WIDTH_METRES + 1e-12,
      );
    }
  });

  it("keeps a student in its lane, its body and its height across a lap", () => {
    // Past the first retirement, on the authored stagger: a re-admitted student is the same index, and CRWD-002
    // assigns all three looks from the index alone, so a lap must not redeal them.
    const system = crowd({ variantPool: BODIES, variantSeed: SEED });
    const seen = new Map<string, readonly [number, string | null, number]>();
    let laps = 0;
    for (let tick = 0; tick < ticksFor(700); tick += 1) {
      system.tick(TICK);
      for (const member of system.snapshot().members) {
        laps = Math.max(laps, member.lap);
        const now = [member.lane, member.bodyAssetId, member.heightScale] as const;
        const before = seen.get(member.id);
        if (before !== undefined) expect(now).toEqual(before);
        seen.set(member.id, now);
      }
    }
    expect(laps).toBeGreaterThanOrEqual(1); // the lap actually happened
    expect(seen.size).toBe(HALLWAY.targetCount);
  });

  it("indexes the lane by slot, so any crowd of six reads the same way", () => {
    for (const index of [0, 1, 2, 3, 4, 5]) {
      expect(crowdLaneOffsetMetresFor(index)).toBeCloseTo(
        [0, 1, -1, 0, 1, -1][index]! * CROWD_LANE_HALF_WIDTH_METRES,
        12,
      );
    }
    // The pattern tiles, so the twelve-student entrance queue fans the same three lanes four times over.
    const entrance = crowd({ ...ENTRANCE, priority: "boot", variantPool: BODIES, variantSeed: SEED });
    entrance.tick(TICK);
    expect(entrance.snapshot().members.map((member) => member.lane)).toEqual([
      0, 1, -1, 0, 1, -1, 0, 1, -1, 0, 1, -1,
    ]);
  });
});

describe("V-7: bodies and heights are dealt from the pool, deterministically (D-761)", () => {
  it("puts every authored body on the route, with one deliberate pair dressed alike", () => {
    const members = house();
    expect(new Set(members.map((member) => member.bodyAssetId))).toEqual(new Set(BODIES));
    const counts = BODIES.map(
      (body) => members.filter((member) => member.bodyAssetId === body).length,
    );
    expect(counts.reduce((total, count) => total + count, 0)).toBe(HALLWAY.targetCount);
    // A perfectly dealt crowd would be 2 / 2 / 2; the twin override (V-8) tips one body up and another down.
    expect(Math.min(...counts)).toBeGreaterThanOrEqual(1);
  });

  it("returns the same ids and heights from the same seed across two constructions", () => {
    const signature = (members: readonly CrowdMember[]) =>
      members.map((member) => [member.id, member.bodyAssetId, member.heightScale, member.twinId]);
    expect(signature(house())).toEqual(signature(house()));
    expect(signature(house({ idPrefix: "hallway" }))).toEqual(
      signature(house({ idPrefix: "hallway" })),
    );
  });

  it("seeds the deal off the zone, so another zone's crowd is dressed differently", () => {
    const entranceSeed = crowdVariantSeedFor(ENTRANCE.zoneId);
    expect(entranceSeed).not.toBe(SEED);
    const here = house().map((member) => member.bodyAssetId);
    const there = house({ variantSeed: entranceSeed, idPrefix: "entrance" }).map(
      (member) => member.bodyAssetId,
    );
    expect(there).not.toEqual(here);
  });

  it("deals a permutation of the pool inside every block of three", () => {
    // The property behind "the next three students are not all dressed alike": within a block of `poolSize` every
    // body is dealt exactly once. The twin pair is the one duplicate the design asks for.
    for (const seed of [0, 1, 4242, SEED]) {
      for (const block of [0, 1, 2, 3]) {
        const dealt = [0, 1, 2].map((slot) =>
          crowdVariantIndexFor({ seed, memberIndex: block * 3 + slot, poolSize: BODIES.length }),
        );
        expect(new Set(dealt)).toEqual(new Set([0, 1, 2]));
      }
    }
  });

  it("reports `3 bodies` once the zone is full and fewer while it fills", () => {
    const filling = crowd({ variantPool: BODIES, variantSeed: SEED });
    filling.tick(TICK);
    expect(filling.snapshot().live).toBe(2); // D-749's first batch
    expect(filling.snapshot().distinctBodyCount).toBe(2);

    const full = crowd({ variantPool: BODIES, variantSeed: SEED });
    for (let tick = 0; tick < ticksFor(101); tick += 1) full.tick(TICK);
    const snapshot = full.snapshot();
    expect(snapshot.live).toBe(HALLWAY.targetCount);
    expect(snapshot.distinctBodyCount).toBe(BODIES.length); // the `· 3 bodies` of `crowd: 6 of 6 · 3 bodies`
  });

  it("reports no body at all when the pack offers none, and still lanes and heights", () => {
    // The capsule fallback's sim half: `bodyAssetId: null` is the shell's cue to degrade loudly (D-735). The lane
    // work is a routing property rather than a rendering one, so it does not depend on there being a body.
    const system = crowd({ variantPool: [], variantSeed: SEED });
    system.tick(TICK);
    const snapshot = system.snapshot();
    expect(snapshot.members.length).toBeGreaterThan(0);
    for (const member of snapshot.members) {
      expect(member.bodyAssetId).toBeNull();
      expect(member.lane).not.toBeUndefined();
      expect(member.heightScale).toBeGreaterThanOrEqual(CROWD_HEIGHT_SCALE_RANGE[0]);
      expect(member.heightScale).toBeLessThanOrEqual(CROWD_HEIGHT_SCALE_RANGE[1]);
    }
    expect(snapshot.distinctBodyCount).toBe(0); // the overlay's cue to leave the suffix off
  });

  it("draws every height inside the menu, the record's or the default", () => {
    const members = house();
    for (const member of members) {
      expect(member.heightScale).toBeGreaterThanOrEqual(CROWD_HEIGHT_SCALE_RANGE[0]);
      expect(member.heightScale).toBeLessThanOrEqual(CROWD_HEIGHT_SCALE_RANGE[1]);
      expect(member.heightScale * 100).toBeCloseTo(Math.round(member.heightScale * 100), 9);
    }
    // A crowd of clones is the bug this row exists to catch.
    expect(new Set(members.map((member) => member.heightScale)).size).toBeGreaterThan(1);
    // And the menu is the record's, not the sim's: an authored range beats the shipped one.
    for (const member of house({ heightScaleRange: [1.4, 1.6] })) {
      expect(member.heightScale).toBeGreaterThanOrEqual(1.4);
      expect(member.heightScale).toBeLessThanOrEqual(1.6);
    }
  });
});

describe("V-8: one adjacent twin pair per zone (D-761)", () => {
  it("dresses two adjacent members in one body at one height under one twin id", () => {
    const zonePrefix = crowdIdPrefixFor(HALLWAY.zoneId);
    const members = house({ idPrefix: zonePrefix });
    const pair = members.filter((member) => member.twinId !== null);
    expect(pair).toHaveLength(2);
    const [first, second] = pair as [CrowdMember, CrowdMember];
    expect(second.index - first.index).toBe(1); // adjacent in release order
    expect(second.twinId).toBe(first.twinId);
    expect(second.bodyAssetId).toBe(first.bodyAssetId); // one variant id
    expect(second.heightScale).toBe(first.heightScale); // one height scale
    expect(first.twinId).toBe(
      `${zonePrefix}.twin.${crowdTwinStartIndex({ seed: SEED, targetCount: HALLWAY.targetCount })}`,
    );
    // The pair is picked where the two stand shoulder to shoulder — half a width apart, not a full one.
    expect(Math.abs(second.laneOffsetMetres - first.laneOffsetMetres)).toBeCloseTo(
      CROWD_LANE_HALF_WIDTH_METRES,
      12,
    );
    // Everyone else is their own student.
    expect(members.filter((member) => member.twinId === null)).toHaveLength(
      HALLWAY.targetCount - 2,
    );
  });

  it("gives a crowd of one lane 0 and no twin", () => {
    const system = crowd({
      targetCount: 1,
      priority: "boot",
      variantPool: BODIES,
      variantSeed: SEED,
    });
    system.tick(TICK);
    const snapshot = system.snapshot();
    expect(snapshot.target).toBe(1);
    expect(snapshot.live).toBe(1);
    const [member] = snapshot.members;
    expect(member!.lane).toBe(0);
    expect(member!.laneOffsetMetres).toBe(0);
    expect(member!.lanePosition).toEqual(member!.position);
    expect(member!.twinId).toBeNull();
    expect(member!.bodyAssetId).not.toBeNull();
    expect(snapshot.distinctBodyCount).toBe(1);
    expect(crowdTwinStartIndex({ seed: SEED, targetCount: 1 })).toBeNull();
    expect(crowdTwinStartIndex({ seed: SEED, targetCount: 0 })).toBeNull();
  });

  it("never pairs a second couple while the zone fills, empties and refills", () => {
    const system = crowd({ variantPool: BODIES, variantSeed: SEED });
    let widest = 0;
    for (let tick = 0; tick < ticksFor(700); tick += 1) {
      system.tick(TICK);
      widest = Math.max(
        widest,
        system.snapshot().members.filter((member) => member.twinId !== null).length,
      );
    }
    expect(widest).toBe(2);
  });

  it("only ever starts a pair where the two lanes are half a width apart", () => {
    for (const seed of [0, 1, 7, 4242, SEED, 0xfffffff]) {
      for (const targetCount of [2, 3, 6, 12]) {
        const start = crowdTwinStartIndex({ seed, targetCount });
        expect(start).not.toBeNull();
        expect(
          Math.abs(crowdLaneOffsetMetresFor(start! + 1) - crowdLaneOffsetMetresFor(start!)),
        ).toBeCloseTo(CROWD_LANE_HALF_WIDTH_METRES, 12);
      }
      expect(crowdTwinStartIndex({ seed, targetCount: 1 })).toBeNull();
    }
  });

  it("still pairs the twins when the pack has no bodies to dress them in", () => {
    // The twin is a routing fact about the zone, not a rendering one: an empty pool must not lose the pair, or the
    // capsule fallback would show a crowd the authored seed never asked for.
    const pair = house({ variantPool: [] }).filter((member) => member.twinId !== null);
    expect(pair).toHaveLength(2);
    expect(pair[1]!.bodyAssetId).toBeNull();
    expect(pair[1]!.twinId).toBe(pair[0]!.twinId);
    expect(pair[1]!.heightScale).toBe(pair[0]!.heightScale);
  });
});


