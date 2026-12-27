/**
 * The authority state machine (CORE-002) — D-307's `patrol -> suspicious -> chase -> catch ->
 * BUSTED -> return` as a pure simulated system.
 *
 * The suite is organised as the graph itself, because the transitions are the deliverable: the
 * positions and speeds are placeholders, and an authority that patrols at the wrong metres per
 * second is a tuning bug, while one that goes `patrol -> chase` without ever being suspicious is
 * a rules bug. Two of those rules come from D-304/D-305 and are worth the tests spent on them:
 * a noise the authority merely heard must never produce a chase, and suspicion must be able to
 * cool off on its own — an authority that stays `suspicious` forever makes heat level 0 pointless.
 *
 * Everything runs on injected fixed steps. `Date.now()` is never consulted, so the BUSTED
 * sequence is pinned to simulated time (D-708/D-712) rather than to how fast the machine running
 * the test happens to be.
 */

import type { AuthorityState, CharacterId, EntityId, Vector3, ZoneId } from "@rbr2/shared";
import { describe, expect, it, vi } from "vitest";
import { GameEventBus } from "../core/event-bus";
import { createHeatSystem, type HeatSystem } from "../core/heat";
import {
  createAuthorityStateMachine,
  type AuthorityStateMachine,
  type AuthorityStateMachineOptions,
} from "./state-machine";
import {
  DEFAULT_AUTHORITY_TUNING,
  sightConeHalfAngleRadians,
  type AuthorityTuning,
} from "./tuning";

const AUTHORITY = "char.test.hall_monitor" as CharacterId;
const PLAYER = "char.roger" as EntityId;
const HOME = "zone.atrium" as ZoneId;

/** A 10 m square loop, so distances can be read off the coordinates in the assertions. */
const ROUTE: readonly Vector3[] = [
  { x: 0, y: 0, z: 0 },
  { x: 10, y: 0, z: 0 },
  { x: 10, y: 0, z: 10 },
  { x: 0, y: 0, z: 10 },
];

const STEP = 1 / 60;

interface Recorded<T> {
  payload: T;
}

interface Rig {
  bus: GameEventBus;
  heat: HeatSystem;
  machine: AuthorityStateMachine;
  transitions: Array<{ from: AuthorityState; to: AuthorityState }>;
  suspicious: Recorded<unknown>[];
  chase: Recorded<unknown>[];
  caught: Recorded<unknown>[];
  lost: Recorded<unknown>[];
  bustedStarted: Recorded<{ durationMs: number }>[];
  bustedFinished: Recorded<{ respawnZoneId: ZoneId; heatCleared: boolean }>[];
  tick(count?: number): void;
  tickUntil(check: () => boolean, maxTicks: number): number;
  playerAt(position: Vector3): void;
  prankAt(position: Vector3, noisePriority?: number): void;
}

interface RigOptions {
  tuning?: Partial<AuthorityTuning>;
  heatValue?: number;
  route?: readonly Vector3[];
  startWaypoint?: number;
  /** Default true; false exercises the machine with no bus and no heat at all. */
  bus?: boolean;
  heat?: boolean;
}

function makeRig(options: RigOptions = {}): Rig {
  const bus = options.bus === false ? undefined : new GameEventBus();
  const heat = options.heat === false ? undefined : createHeatSystem({ bus, initialValue: options.heatValue ?? 0 });
  const transitions: Array<{ from: AuthorityState; to: AuthorityState }> = [];
  const suspicious: Recorded<unknown>[] = [];
  const chase: Recorded<unknown>[] = [];
  const caught: Recorded<unknown>[] = [];
  const lost: Recorded<unknown>[] = [];
  const bustedStarted: Recorded<{ durationMs: number }>[] = [];
  const bustedFinished: Recorded<{ respawnZoneId: ZoneId; heatCleared: boolean }>[] = [];
  bus?.on("authority.stateChanged", (payload) => transitions.push(payload));
  bus?.on("authority.suspicious", (payload) => suspicious.push({ payload }));
  bus?.on("authority.chase", (payload) => chase.push({ payload }));
  bus?.on("authority.caught", (payload) => caught.push({ payload }));
  bus?.on("authority.lost", (payload) => lost.push({ payload }));
  bus?.on("busted.started", (payload) => bustedStarted.push({ payload }));
  bus?.on("busted.finished", (payload) => bustedFinished.push({ payload }));

  const machineOptions: AuthorityStateMachineOptions = {
    authorityId: AUTHORITY,
    targetId: PLAYER,
    homeZoneId: HOME,
    patrolRoute: options.route ?? ROUTE,
    tuning: options.tuning,
    ...(bus ? { bus } : {}),
    ...(heat ? { heat } : {}),
    ...(options.startWaypoint === undefined ? {} : { startWaypoint: options.startWaypoint }),
  };
  const machine = createAuthorityStateMachine(machineOptions);

  return {
    bus: bus ?? new GameEventBus(),
    heat: heat ?? createHeatSystem(),
    machine,
    transitions,
    suspicious,
    chase,
    caught,
    lost,
    bustedStarted,
    bustedFinished,
    tick(count = 1) {
      for (let index = 0; index < count; index += 1) machine.tick(STEP);
    },
    tickUntil(check, maxTicks) {
      let used = 0;
      while (!check() && used < maxTicks) {
        machine.tick(STEP);
        used += 1;
      }
      expect(used, "condition never became true").toBeLessThan(maxTicks);
      return used;
    },
    playerAt(position) {
      bus?.emit("player.moved", {
        entityId: PLAYER,
        transform: { position, rotation: { x: 0, y: 0, z: 0, w: 1 } },
        speedMps: 0,
        grounded: true,
      });
    },
    prankAt(position, noisePriority = 4) {
      bus?.emit("prank.effect", { prankId: "prank.test", position, noisePriority });
    },
  };
}

describe("the starting shape", () => {
  it("begins on patrol, standing at the waypoint it was given", () => {
    const rig = makeRig();
    const status = rig.machine.status();
    expect(status.state).toBe("patrol");
    expect(status.phase).toBe("active");
    expect(status.waypointIndex).toBe(0);
    expect(status.position).toEqual({ x: 0, y: 0, z: 0 });
    expect(status.suspicion01).toBe(0);
    expect(status.bustedSecondsLeft).toBe(0);
    expect(status.targetId).toBe(PLAYER);
    expect(status.lastSeenPosition).toBeNull();
  });

  it("is named for the fixed loop's error log", () => {
    expect(makeRig().machine.name).toBe(`authority:${AUTHORITY}`);
  });

  it("walks the route and advances through the waypoints in order", () => {
    const rig = makeRig();
    rig.tick(1); // already on waypoint 0, so the loop advances immediately
    expect(rig.machine.status().waypointIndex).toBe(1);
    rig.tick(60); // one second at 1.2 m/s
    expect(rig.machine.status().position.x).toBeCloseTo(1.2, 5);
    expect(rig.machine.status().position.z).toBeCloseTo(0, 5);
    rig.tickUntil(() => rig.machine.status().waypointIndex === 2, 600);
    expect(rig.machine.status().position.x).toBeLessThanOrEqual(10);
  });

  it("loops the route forever without drifting outside it", () => {
    const route = [
      { x: 0, y: 0, z: 0 },
      { x: 2, y: 0, z: 0 },
    ];
    const rig = makeRig({ route, tuning: { patrolSpeedMps: 10 } });
    rig.tick(600); // ten seconds at 10 m/s: several laps of a 2 m loop
    const status = rig.machine.status();
    expect([0, 1]).toContain(status.waypointIndex);
    expect(status.position.x).toBeGreaterThanOrEqual(-1e-9);
    expect(status.position.x).toBeLessThanOrEqual(2 + 1e-9);
  });

  it("ignores a tick that is not a positive, finite step", () => {
    const rig = makeRig();
    rig.tick(3);
    const moved = rig.machine.status().position;
    for (const bad of [Number.NaN, 0, -1 / 60, Number.POSITIVE_INFINITY]) {
      rig.machine.tick(bad);
      expect(rig.machine.status().position).toEqual(moved);
    }
  });

  it("runs without a bus or a heat system", () => {
    const rig = makeRig({ bus: false, heat: false });
    rig.tick(10);
    expect(rig.machine.status().state).toBe("patrol");
    rig.machine.skipBusted(); // a no-op, not a crash
    rig.machine.dispose();
  });
});

describe("escalation", () => {
  it("hears a far noise, goes suspicious, and never chases", () => {
    // (0,0,17) is inside the 18 m hearing radius and outside the 12 m sight radius at heat 0.
    // D-304/D-305: the authority heard something but never saw who did it, so there is nobody
    // to chase — a chase here would make every dropped skateboard an arrest.
    const rig = makeRig();
    rig.prankAt({ x: 0, y: 0, z: 17 }, 4); // 0.2 + 0.05 * 4 = 0.4
    rig.prankAt({ x: 0, y: 0, z: 17 }, 4); // 0.8 >= the 0.6 threshold
    expect(rig.machine.status().state).toBe("patrol"); // the tick judges, not the event
    rig.tick(1);
    expect(rig.machine.status().state).toBe("suspicious");
    expect(rig.transitions).toEqual([{ authorityId: AUTHORITY, from: "patrol", to: "suspicious" }]);
    expect(rig.suspicious).toHaveLength(1);

    rig.tick(60);
    expect(rig.machine.status().position.z).toBeGreaterThan(1); // it walked toward the noise
    expect(rig.chase).toHaveLength(0);
  });

  it("cools off and returns to patrol when the noise turns out to be nothing", () => {
    // 03:115 asks whether suspicion can decay. If it cannot, heat level 0 buys nothing and the
    // authority hard-locks into permanent investigation after its first heard noise.
    const rig = makeRig();
    rig.prankAt({ x: 0, y: 0, z: 17 }, 4);
    rig.prankAt({ x: 0, y: 0, z: 17 }, 4);
    rig.tickUntil(() => rig.machine.status().state === "suspicious", 5);
    rig.tickUntil(() => rig.machine.status().state === "patrol", 400);
    expect(rig.machine.status().suspicion01).toBe(0);
    expect(rig.lost).toHaveLength(1);
    expect(rig.machine.status().lastLostReason).toMatch(/cooled off/);
  });

  it("crosses the threshold in one step on a prank it watched happen", () => {
    const rig = makeRig();
    rig.prankAt({ x: 0, y: 0, z: 4 }, 4); // 4 m away: seen, not merely heard
    rig.tick(1);
    expect(rig.machine.status().state).toBe("suspicious");
    // The bonus clears the 0.6 threshold, and one tick of decay is all that has touched it.
    expect(rig.machine.status().suspicion01).toBeGreaterThan(0.7);
  });

  it("ignores movement reported for some other entity", () => {
    // The bus is not a Roger channel — NPCs and future players report transforms too.
    const rig = makeRig();
    rig.bus.emit("player.moved", {
      entityId: "char.test.other" as EntityId,
      transform: { position: { x: 1, y: 0, z: 1 }, rotation: { x: 0, y: 0, z: 0, w: 1 } },
      speedMps: 0,
      grounded: true,
    });
    rig.tick(30);
    expect(rig.machine.status().targetInSight).toBe(false);
    expect(rig.machine.status().lastSeenPosition).toBeNull();
    expect(rig.machine.status().state).toBe("patrol");
  });

  it("goes to chase the moment the person it is looking for steps into view", () => {
    const rig = makeRig();
    rig.prankAt({ x: 0, y: 0, z: 17 }, 4);
    rig.prankAt({ x: 0, y: 0, z: 17 }, 4);
    rig.tickUntil(() => rig.machine.status().state === "suspicious", 5);
    rig.playerAt({ x: 0, y: 0, z: 6 });
    rig.tick(1);
    expect(rig.machine.status().state).toBe("chase");
    expect(rig.transitions.map((t) => t.to)).toEqual(["suspicious", "chase"]);
    expect(rig.chase).toHaveLength(1);
    expect(rig.machine.status().targetInSight).toBe(true);
    expect(rig.machine.status().lastSeenPosition).toEqual({ x: 0, y: 0, z: 6 });
  });

  it("sees farther at heat 3 than at heat 0 — D-302's response intensity", () => {
    // The same player standing in the same spot, 15 m away: invisible to a calm authority
    // (12 m), obvious to a heat-3 one (12 * (1 + 0.25 * 3) = 21 m).
    const calm = makeRig({ heatValue: 0 });
    const angry = makeRig({ heatValue: 3 });
    for (const rig of [calm, angry]) rig.playerAt({ x: 0, y: 0, z: 15 });
    expect(calm.machine.status().targetInSight).toBe(false);
    expect(angry.machine.status().targetInSight).toBe(true);

    for (const rig of [calm, angry]) rig.tick(120);
    expect(calm.machine.status().state).toBe("patrol");
    expect(["suspicious", "chase"]).toContain(angry.machine.status().state);
  });

  it("loses interest after enough time out of sight and heads back", () => {
    // D-308's escape is "break line of sight, evade for X seconds". Here X is the
    // lose-interest timer, and the trigger is the player reporting a position beyond sight.
    const rig = makeRig();
    rig.prankAt({ x: 0, y: 0, z: 4 }, 4);
    rig.tickUntil(() => rig.machine.status().state === "suspicious", 5);
    rig.playerAt({ x: 0, y: 0, z: 6 });
    rig.tickUntil(() => rig.machine.status().state === "chase", 5);

    rig.playerAt({ x: 0, y: 0, z: 90 }); // off screen; the last sighting stays at z = 6
    expect(rig.machine.status().lastSeenPosition).toEqual({ x: 0, y: 0, z: 6 });
    rig.tickUntil(() => rig.machine.status().state === "return", 400);
    expect(rig.lost).toHaveLength(1);
    expect(rig.caught).toHaveLength(0);
    expect(rig.machine.status().lastLostReason).toMatch(/no sight/);

    // D-307: `return` walks back and the loop resumes from where it rejoined, not index 0.
    rig.tickUntil(() => rig.machine.status().state === "patrol", 400);
    expect(rig.machine.status().suspicion01).toBe(0);
  });

  it("never leaves the four states AuthorityState allows", () => {
    // `catch` and `BUSTED` are real stages (D-307/D-315) with no names in the published
    // contract, so they ride on `phase` and on events. The state field must never invent one.
    const allowed: readonly AuthorityState[] = ["patrol", "suspicious", "chase", "return"];
    const rig = makeRig({ heatValue: 1 });
    rig.prankAt({ x: 0, y: 0, z: 4 }, 6);
    rig.tickUntil(() => rig.machine.status().state === "suspicious", 5);
    rig.playerAt({ x: 0, y: 0, z: 5 });
    rig.tickUntil(() => rig.machine.status().phase === "busted", 200);
    rig.machine.skipBusted();
    rig.tickUntil(() => rig.machine.status().state === "patrol", 600);
    for (const transition of rig.transitions) {
      expect(allowed).toContain(transition.from);
      expect(allowed).toContain(transition.to);
    }
    expect(rig.transitions.map((t) => t.to)).toEqual([
      "suspicious",
      "chase",
      "return",
      "patrol",
    ]);
  });
});

/**
 * AUTH-003 — the sight cone (`inSightCone`), the one mechanic that separates "in range" from "in view".
 *
 * The geometry is axis-aligned on purpose: every authority here starts at the origin and every target sits
 * on an axis, so "5 m in front" is `{x: 5}` and "5 m behind" is `{x: -5}`, and the exit gate's three
 * sentences (`docs/ws5/01_sequence.md:201-202`) read as coordinates rather than as trigonometry. "East" is
 * `+x`, whose `atan2(x, z)` heading is `+π/2` — the convention `route.ts` publishes as `yawRadians`.
 *
 * The last two cases are the ones the exit gate turns on: the cone is a *question*, and the suspicion tick
 * must keep answering AUTH-002's radius question unchanged.
 */
describe("the sight cone (AUTH-003)", () => {
  const DEG = Math.PI / 180;
  /** Facing down `+x` — `atan2(1, 0)`. */
  const EAST = Math.PI / 2;

  const onAxis = (x: number, z = 0): Vector3 => ({ x, y: 0, z });
  /** A point `offDeg` degrees off the east facing, at `distance` metres. */
  const offFacing = (offDeg: number, distance = 5): Vector3 => {
    const bearing = EAST - offDeg * DEG;
    return { x: Math.sin(bearing) * distance, y: 0, z: Math.cos(bearing) * distance };
  };

  /** A monitor pointed east and left standing, with an optional field of view. */
  function facingEast(fovDegrees?: number): AuthorityStateMachine {
    const machine = makeRig(fovDegrees === undefined ? {} : { tuning: { fovDegrees } }).machine;
    machine.setFacing(EAST);
    return machine;
  }

  it("sees a target 5 m directly in front of it", () => {
    expect(facingEast().inSightCone(onAxis(5))).toBe(true);
  });

  it("does not see the same point 5 m directly behind it", () => {
    // The radius says yes — 5 m is well inside the shipped 12 m — and the cone is what says no.
    expect(facingEast().inSightCone(onAxis(-5))).toBe(false);
  });

  it("does not see 20 m in front, because the cone sits on top of the radius", () => {
    expect(facingEast().inSightCone(onAxis(20))).toBe(false);
  });

  it("reports the half-angle it measured against, which is the overlay's `cone: 70°`", () => {
    const status = facingEast().status();
    expect(status.coneHalfAngleRadians).toBeCloseTo(35 * DEG, 10);
    expect(status.coneHalfAngleRadians).toBe(sightConeHalfAngleRadians(DEFAULT_AUTHORITY_TUNING));
  });

  it("covers 35 degrees either side and closes just past it", () => {
    const machine = facingEast();
    expect(machine.inSightCone(offFacing(0))).toBe(true);
    expect(machine.inSightCone(offFacing(30))).toBe(true);
    expect(machine.inSightCone(offFacing(-30))).toBe(true);
    // The edge itself is inclusive (`<=`, the same reading as the radius). A micro-degree brackets it,
    // because a target placed with sin/cos cannot land on the boundary to the last bit.
    expect(machine.inSightCone(offFacing(35 - 1e-6))).toBe(true);
    expect(machine.inSightCone(offFacing(35 + 1e-6))).toBe(false);
    expect(machine.inSightCone(offFacing(-35 - 1e-6))).toBe(false);
    expect(machine.inSightCone(offFacing(90))).toBe(false);
    expect(machine.inSightCone(offFacing(180))).toBe(false);
  });

  it("counts a target standing on its own apex as seen", () => {
    // No bearing exists at zero offset. Reading `atan2(0, 0)` as a heading would put this monitor's
    // cone wherever `+z` happens to be; a point you are standing on is in every direction.
    expect(facingEast().inSightCone(onAxis(0, 0))).toBe(true);
  });

  it("refuses a target it cannot measure", () => {
    const machine = facingEast();
    expect(machine.inSightCone({ x: Number.NaN, y: 0, z: 5 })).toBe(false);
    expect(machine.inSightCone(undefined as unknown as Vector3)).toBe(false);
  });

  it("says no until something has pointed it", () => {
    const machine = makeRig().machine;
    expect(machine.facingRadians).toBeNull();
    expect(machine.inSightCone(onAxis(5))).toBe(false);
    expect(machine.status().targetInSightCone).toBe(false);
    expect(machine.status().facingRadians).toBeNull();
  });

  it("forgets its direction when the host takes the facing away", () => {
    const machine = facingEast();
    expect(machine.facingRadians).toBeCloseTo(EAST, 12);
    machine.setFacing(null);
    expect(machine.facingRadians).toBeNull();
    expect(machine.inSightCone(onAxis(5))).toBe(false);
  });

  it("keeps the heading it had rather than trusting one it cannot", () => {
    const machine = facingEast();
    for (const unusable of [Number.NaN, Number.POSITIVE_INFINITY, "90", undefined]) {
      machine.setFacing(unusable as unknown as number);
      expect(machine.facingRadians).toBeCloseTo(EAST, 12);
      expect(machine.inSightCone(onAxis(5))).toBe(true);
    }
  });

  it("turns its head as it walks, so the cone follows the feet", () => {
    const rig = makeRig();
    rig.tick(1); // still standing on waypoint 0: the loop advances, and there is no step to face along
    expect(rig.machine.facingRadians).toBeNull();
    rig.tick(1); // now walking the leg toward (10, 0, 0)
    expect(rig.machine.facingRadians).toBeCloseTo(EAST, 6);
    expect(rig.machine.inSightCone(onAxis(5))).toBe(true); // ahead, down the leg
    expect(rig.machine.inSightCone(onAxis(0, 5))).toBe(false); // 90° off, at its shoulder
    expect(rig.machine.inSightCone(onAxis(-5))).toBe(false); // behind
  });

  it("reaches farther at heat 3 without seeing wider", () => {
    // D-302's response intensity scales the radius (`12 * 1.75 = 21 m`); the arc is not part of it.
    const hot = makeRig({ heatValue: 3 });
    hot.machine.setFacing(EAST);
    expect(hot.machine.inSightCone(onAxis(20))).toBe(true);
    expect(hot.machine.inSightCone(onAxis(-20))).toBe(false);
    expect(hot.machine.status().coneHalfAngleRadians).toBeCloseTo(35 * DEG, 10);
  });

  it("sees in every direction when the field is authored as a full turn", () => {
    // The escape hatch `tuning.ts` documents: 360° degenerates the cone into AUTH-002's radius test.
    const machine = facingEast(360);
    expect(machine.inSightCone(onAxis(5))).toBe(true);
    expect(machine.inSightCone(onAxis(-5))).toBe(true);
    expect(machine.inSightCone(onAxis(0, 5))).toBe(true);
    expect(machine.inSightCone(onAxis(13))).toBe(false); // the radius still decides
  });

  it("obeys a narrower authored field: 90 degrees of view is 45 degrees off facing", () => {
    const machine = facingEast(90);
    expect(machine.inSightCone(offFacing(44))).toBe(true);
    expect(machine.inSightCone(offFacing(46))).toBe(false);
  });

  it("reports the numbers behind the yes/no", () => {
    const rig = makeRig();
    const machine = rig.machine;
    machine.setFacing(EAST);
    rig.playerAt(onAxis(-6)); // astern, well inside the radius
    const status = machine.status();
    expect(status.targetInSight).toBe(true);
    expect(status.targetInSightCone).toBe(false);
    expect(status.facingRadians).toBeCloseTo(EAST, 12);
    expect(status.targetBearingRadians).toBeCloseTo(-EAST, 12);
    expect(status.targetOffFacingRadians).toBeCloseTo(Math.PI, 12);
    rig.playerAt(onAxis(6)); // ahead
    expect(machine.status().targetOffFacingRadians).toBeCloseTo(0, 12);
    expect(machine.status().targetInSightCone).toBe(true);
  });

  it("leaves the tick asking the radius question — no cone in the suspicion gain", () => {
    // The exit gate's regression clause (docs/ws5/01_sequence.md:202). Roger is 6 m away and 90° off the
    // facing: the cone says no, the radius says yes, and the tick uses the radius — a cone that changed
    // these answers would silently re-balance every AUTH-002 authority in the game.
    const rig = makeRig();
    rig.machine.setFacing(EAST);
    rig.playerAt(onAxis(0, 6));
    expect(rig.machine.inSightCone(onAxis(0, 6))).toBe(false);
    expect(rig.machine.status().targetInSight).toBe(true);
    rig.tick(60); // one simulated second at 0.5 suspicion/s: under the 0.6 threshold, over half of it
    expect(rig.machine.status().state).toBe("patrol");
    expect(rig.machine.status().suspicion01).toBeGreaterThan(0.4);
    rig.tickUntil(() => rig.machine.status().state === "suspicious", 60);
  });

  it("escalates with its back turned exactly as it did before the cone existed", () => {
    // The pair to the case above: same geometry, but the facing arrived at by walking rather than from
    // `setFacing`. The suspicion curve must stay bit-identical to an untouched machine's, which is what
    // "the answers under it do not change" means for a tick that runs at sixty hz.
    const turned = makeRig();
    turned.tick(2); // walking the leg toward (10, 0, 0), so it now faces east
    expect(turned.machine.facingRadians).toBeCloseTo(EAST, 6);
    const untouched = makeRig(); // never turned at all
    for (const rig of [turned, untouched]) rig.playerAt(onAxis(0, 6));
    for (let tick = 0; tick < 40; tick += 1) {
      turned.tick(1);
      untouched.tick(1);
      expect(turned.machine.status().suspicion01).toBe(untouched.machine.status().suspicion01);
    }
    expect(turned.machine.status().suspicion01).toBeGreaterThan(0.2);
  });
});

/** Drive a rig through `patrol -> suspicious -> chase -> catch` and into the sequence. */
function toBusted(rig: Rig, playerPosition: Vector3 = { x: 0, y: 0, z: 6 }): void {
  rig.prankAt({ x: 0, y: 0, z: 4 }, 4);
  rig.tickUntil(() => rig.machine.status().state === "suspicious", 5);
  rig.playerAt(playerPosition);
  rig.tickUntil(() => rig.machine.status().state === "chase", 10);
  rig.tickUntil(() => rig.machine.status().phase === "busted", 400);
}

describe("catch and BUSTED", () => {
  it("catches him inside the radius, publishes the sequence, and wipes heat", () => {
    const rig = makeRig({ heatValue: 2 });
    toBusted(rig);
    const status = rig.machine.status();

    // D-307's `catch` has no state name in the published contract, so the state stays `chase`
    // and the stage shows up on `phase` plus `authority.caught`.
    expect(status.state).toBe("chase");
    expect(status.phase).toBe("busted");
    expect(rig.caught).toHaveLength(1);
    expect(rig.caught[0]?.payload).toMatchObject({ authorityId: AUTHORITY, targetId: PLAYER });
    expect(rig.bustedStarted).toHaveLength(1);
    expect(rig.bustedStarted[0]?.payload.durationMs).toBe(30_000); // 03:151
    expect(status.bustedSecondsLeft).toBeCloseTo(30, 5);

    // D-312 / 03:176: getting caught wipes heat, so the next stretch starts calm.
    expect(rig.heat.level).toBe(0);
    expect(rig.heat.value).toBe(0);
  });

  it("counts the sequence in simulated time, not wall-clock time", () => {
    const rig = makeRig();
    toBusted(rig);

    vi.useFakeTimers();
    vi.advanceTimersByTime(120_000); // two wall-clock minutes: nothing may have happened
    vi.useRealTimers();
    expect(rig.machine.status().phase).toBe("busted");
    expect(rig.machine.status().bustedSecondsLeft).toBeCloseTo(30, 5);

    rig.tick(29 * 60); // 29 simulated seconds
    expect(rig.machine.status().phase).toBe("busted");
    expect(rig.bustedFinished).toHaveLength(0);
    rig.tickUntil(() => rig.machine.status().phase === "active", 90);
    expect(rig.bustedFinished).toHaveLength(1);
  });

  it("holds still while the sequence runs", () => {
    // 03:149-155: the sequence owns the player and the presentation. An authority that kept
    // walking would drift away from the arrest, and one that kept sensing could re-escalate
    // at a player who is already being escorted out.
    const rig = makeRig();
    toBusted(rig);
    const parked = rig.machine.status().position;
    rig.playerAt({ x: 0, y: 0, z: 1 }); // right next to it, and still nothing to do
    rig.tick(120);
    expect(rig.machine.status().position).toEqual(parked);
    expect(rig.caught).toHaveLength(1);
    expect(rig.transitions).toHaveLength(2);
  });

  it("ends at once when the sequence is skipped — D-315", () => {
    const rig = makeRig();
    toBusted(rig);
    rig.machine.skipBusted();

    expect(rig.machine.status().phase).toBe("active");
    expect(rig.machine.status().bustedSecondsLeft).toBe(0);
    expect(rig.machine.status().state).toBe("return");
    expect(rig.bustedFinished).toHaveLength(1);
    // D-307: the authority goes back to its post, and this stub is the only thing that has an
    // opinion about where Roger respawns. BUSTED-manager takes it over later.
    expect(rig.bustedFinished[0]?.payload).toEqual({ respawnZoneId: HOME, heatCleared: true });

    rig.machine.skipBusted(); // a no-op outside the sequence
    expect(rig.bustedFinished).toHaveLength(1);
  });

  it("walks back onto the route at the nearest waypoint, then resumes the loop", () => {
    const rig = makeRig();
    toBusted(rig); // caught about 1.5 m short of the player at z = 6
    rig.machine.skipBusted();
    expect(rig.machine.status().waypointIndex).toBe(0); // (0,0,0) is the closest anchor

    rig.tickUntil(() => rig.machine.status().state === "patrol", 600);
    const status = rig.machine.status();
    expect(status.waypointIndex).toBe(0);
    expect(Math.abs(status.position.z)).toBeLessThanOrEqual(0.5);
    expect(status.suspicion01).toBe(0);
  });
});

describe("lifecycle", () => {
  it("detaches from the bus and goes inert on dispose", () => {
    const rig = makeRig();
    rig.tick(2);
    const before = {
      moved: rig.bus.listenerCount("player.moved"),
      prank: rig.bus.listenerCount("prank.effect"),
    };
    expect(before.moved).toBe(1);
    expect(before.prank).toBe(1);

    rig.machine.dispose();
    expect(rig.bus.listenerCount("player.moved")).toBe(before.moved - 1);
    expect(rig.bus.listenerCount("prank.effect")).toBe(before.prank - 1);

    const parked = rig.machine.status().position;
    rig.prankAt({ x: 0, y: 0, z: 0 }, 10);
    rig.playerAt({ x: 0, y: 0, z: 0 });
    rig.tick(30);
    expect(rig.machine.status().position).toEqual(parked);
    expect(rig.machine.status().state).toBe("patrol");
    expect(rig.transitions).toHaveLength(0);
    rig.machine.dispose(); // idempotent
  });

  it("rejects a route it cannot walk and a start index off the end of it", () => {
    const base = {
      authorityId: AUTHORITY,
      targetId: PLAYER,
      homeZoneId: HOME,
    };
    expect(() => createAuthorityStateMachine({ ...base, patrolRoute: [] })).toThrow(RangeError);
    expect(() =>
      createAuthorityStateMachine({ ...base, patrolRoute: ROUTE, startWaypoint: 4 }),
    ).toThrow(RangeError);
    expect(() =>
      createAuthorityStateMachine({ ...base, patrolRoute: ROUTE, startWaypoint: -1 }),
    ).toThrow(RangeError);
    expect(() =>
      createAuthorityStateMachine({ ...base, patrolRoute: ROUTE, startWaypoint: 1.5 }),
    ).toThrow(RangeError);
    expect(() =>
      createAuthorityStateMachine({ ...base, patrolRoute: ROUTE, tuning: { loseInterestSeconds: 0 } }),
    ).toThrow(RangeError);
  });

  it("honours the waypoint and position it is asked to start at", () => {
    const started = createAuthorityStateMachine({
      authorityId: AUTHORITY,
      targetId: PLAYER,
      homeZoneId: HOME,
      patrolRoute: ROUTE,
      startWaypoint: 2,
      startPosition: { x: 10, y: 0, z: 9 },
    });
    expect(started.status().waypointIndex).toBe(2);
    expect(started.status().position).toEqual({ x: 10, y: 0, z: 9 });
  });
});
