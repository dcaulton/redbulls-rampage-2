/**
 * CORE-002 integration: one authority, one event bus, one heat system, one fixed loop — the
 * seam CORE-002's acceptance is actually written against ("walk the sequence, watch the
 * states"). Nothing here is a stand-in except Roger's transform, which CORE-003's player
 * controller will feed the bus instead of a script.
 *
 * Why this belongs in the integration lane and not the unit suite: `src/authorities/
 * state-machine.test.ts` drives the machine through a hand-pumped tick, which is the right way
 * to pin one transition at a time. Only the real loop can show that the authority is a
 * well-behaved `FixedLoopSystem` sharing the tick with heat (so `bustedSequenceSeconds` counts
 * in simulated seconds, not frames), that every stage of D-307 reaches the bus rather than a
 * private callback the renderer would have to poll, and that the run ends the same way at 30 Hz
 * as at 60 Hz — D-708's promise is that gameplay belongs to the tick, not to the monitor.
 *
 * No canvas, no WebGL2, no Rapier, no DOM: `loop.pump()` is the deterministic frame source, and
 * the overlay line is `formatDebugOverlay`, a pure function of counters the loop already keeps.
 * `test/core-loop-and-save.test.ts` owns booting the app; this file stays below that seam.
 */
import { afterEach, describe, expect, it } from "vitest";
import type { CharacterId, EntityId, GameEventName, Vector3, ZoneId } from "@rbr2/shared";
import {
  createAuthorityStateMachine,
  createFixedLoop,
  createHeatSystem,
  formatDebugOverlay,
  GameEventBus,
  SIM_STEP_HZ,
  type AuthorityStateMachine,
  type FixedFrameInfo,
  type FixedLoop,
  type HeatSystem,
} from "@rbr2/game-core";

const AUTHORITY = "char.test.authority" as CharacterId;
const PLAYER = "char.roger" as EntityId;
const HOME = "zone.test.lot" as ZoneId;

/** A straight route so the walking arithmetic is readable in a failure message. */
const ROUTE: readonly Vector3[] = [
  { x: 0, y: 0, z: 0 },
  { x: 10, y: 0, z: 0 },
  { x: 10, y: 0, z: 10 },
  { x: 0, y: 0, z: 10 },
];

interface Recorded {
  readonly name: GameEventName;
  readonly payload: Record<string, unknown>;
}

interface Rig {
  readonly bus: GameEventBus;
  readonly heat: HeatSystem;
  readonly loop: FixedLoop;
  readonly machine: AuthorityStateMachine;
  readonly trace: Recorded[];
  readonly lastFrame: () => FixedFrameInfo;
  /** Advance `seconds` of simulated time, one fixed step per pumped frame. */
  readonly pump: (seconds: number) => void;
  /** Pump until `check` holds, or fail with the status it stalled on. */
  readonly pumpUntil: (check: () => boolean, seconds: number) => void;
  /** Report where Roger is. The player controller will do this instead of the test. */
  readonly playerAt: (position: Vector3) => void;
  /** The overlay line as `main.ts` would render it this frame. */
  readonly overlay: () => string;
}

const live: Rig[] = [];

function makeRig(options: { stepHz?: number; heatValue?: number } = {}): Rig {
  const stepHz = options.stepHz ?? SIM_STEP_HZ;
  const bus = new GameEventBus();
  const heat = createHeatSystem({ bus, initialValue: options.heatValue ?? 0 });
  const machine = createAuthorityStateMachine({
    authorityId: AUTHORITY,
    targetId: PLAYER,
    homeZoneId: HOME,
    patrolRoute: ROUTE,
    bus,
    heat,
  });

  const trace: Recorded[] = [];
  for (const name of [
    "authority.stateChanged",
    "authority.suspicious",
    "authority.chase",
    "authority.caught",
    "authority.lost",
    "busted.started",
    "busted.finished",
    "heat.changed",
  ] satisfies readonly GameEventName[]) {
    bus.on(name, (payload: unknown) => trace.push({ name, payload: payload as Record<string, unknown> }));
  }

  let lastFrame: FixedFrameInfo | null = null;

  // `onFrame` is the only place the loop's per-frame info is observable, and the overlay line
  // needs it: it reports ticks, fps and frame time exactly as `main.ts` sees them.
  const loop = createFixedLoop({
    fixedStepMs: 1000 / stepHz,
    systems: [heat, machine],
    onFrame: (info) => {
      lastFrame = info;
    },
  });
  const rig: Rig = {
    bus,
    heat,
    loop,
    machine,
    trace,
    lastFrame: () => {
      if (lastFrame === null) throw new Error("no frame pumped yet");
      return lastFrame;
    },
    pump: (seconds) => {
      for (let i = 0; i < Math.round(seconds * stepHz); i += 1) loop.pump(loop.fixedStepMs);
    },
    pumpUntil: (check, seconds) => {
      for (let i = 0; i < Math.round(seconds * stepHz); i += 1) {
        loop.pump(loop.fixedStepMs);
        if (check()) return;
      }
      throw new Error(`stalled: ${JSON.stringify(rig.machine.status())}`);
    },
    playerAt: (position) => {
      bus.emit("player.moved", {
        entityId: PLAYER,
        transform: { position, rotation: { x: 0, y: 0, z: 0, w: 1 } },
        speedMps: 0,
        grounded: true,
      });
    },
    overlay: () => {
      const frame = rig.lastFrame();
      const listeners = bus
        .subscribedEvents()
        .reduce((total, name) => total + bus.listenerCount(name), 0);
      return formatDebugOverlay({
        backend: null,
        qualityTier: null,
        ticks: frame.stats.ticks,
        frames: frame.stats.frames,
        fps: frame.fps,
        frameMs: frame.stats.lastFrameMs,
        fixedStepMs: loop.fixedStepMs,
        listeners,
        zone: HOME,
        heat: heat.level,
        heatValue: heat.value,
        authorities: [machine.status().state],
      });
    },
  };

  live.push(rig);
  return rig;
}

afterEach(() => {
  for (const rig of live.splice(0)) {
    rig.machine.dispose();
    rig.loop.stop();
  }
});

/**
 * The bus trace as D-307 reads: transitions by their endpoints, everything else by the event
 * that announces it. A chain that reaches the right state through the wrong event — a catch
 * that only changes `status()` — would satisfy a polling renderer and fail this.
 */
const chainOf = (rig: Rig): string[] =>
  rig.trace.map(({ name, payload }) =>
    name === "authority.stateChanged"
      ? `${String(payload["from"])}→${String(payload["to"])}`
      : name,
  );

/** Start the escalation the only two ways D-304/D-305 allow: a noise, then a sighting. */
function startHunt(rig: Rig): void {
  rig.bus.emit("prank.effect", {
    prankId: "prank.test.spray_can",
    position: { x: 0, y: 0, z: 4 },
    noisePriority: 5,
  });
  rig.playerAt({ x: 0, y: 0, z: 6 });
}

describe("the D-307 chain over the real loop", () => {
  it("publishes every stage from noise to patrol, in order", () => {
    const rig = makeRig({ heatValue: 2 });
    expect(rig.machine.name).toBe(`authority:${AUTHORITY}`); // how the loop names it in errors
    expect(rig.loop.systemCount()).toBe(2); // heat and the authority, one tick each

    startHunt(rig);
    rig.pumpUntil(
      () =>
        rig.machine.status().state === "patrol" &&
        rig.trace.some((entry) => entry.name === "busted.finished"),
      60,
    );

    expect(chainOf(rig)).toEqual([
      "patrol→suspicious",
      "authority.suspicious",
      "suspicious→chase",
      "authority.chase",
      "authority.caught",
      "busted.started",
      "heat.changed", // D-312: caught wipes heat
      "busted.finished",
      "chase→return",
      "return→patrol",
    ]);

    const status = rig.machine.status();
    expect(status.phase).toBe("active");
    expect(status.bustedSecondsLeft).toBe(0);
    expect(status.suspicion01).toBe(0);
    // `return` rejoins at the nearest waypoint — the near end of the route, not index 0 by
    // luck — and patrol continues from there.
    expect(status.waypointIndex).toBe(0);
    expect(Math.abs(status.position.z)).toBeLessThanOrEqual(0.5);
    expect(rig.heat.value).toBe(0);
    expect(rig.trace.find((entry) => entry.name === "busted.finished")?.payload).toEqual({
      respawnZoneId: HOME,
      heatCleared: true,
    });
  });

  it("spends the BUSTED sequence in simulated seconds, not frames", () => {
    const rig = makeRig({ heatValue: 1 });
    startHunt(rig);
    rig.pump(3); // escalation and the walk into catching distance
    expect(rig.machine.status().phase).toBe("busted");

    rig.pump(26); // 29 of the 30 seconds gone, counting from the catch rather than the boot
    expect(rig.machine.status().phase).toBe("busted");
    expect(rig.machine.status().bustedSecondsLeft).toBeGreaterThan(0);
    rig.pump(4);
    expect(rig.trace.some((entry) => entry.name === "busted.finished")).toBe(true);
  });

  it("lets him go when he stays out of sight, and leaves his heat alone", () => {
    const rig = makeRig({ heatValue: 2 });
    startHunt(rig);
    rig.pump(1);
    expect(rig.machine.status().state).toBe("chase");

    rig.playerAt({ x: 0, y: 0, z: 400 }); // behind a wall, out of the 12 m sight radius
    rig.pump(12);

    expect(chainOf(rig)).toEqual([
      "patrol→suspicious",
      "authority.suspicious",
      "suspicious→chase",
      "authority.chase",
      "authority.lost", // D-308's escape: break sight, evade for X seconds
      "chase→return",
      "return→patrol",
    ]);
    expect(rig.trace.find((entry) => entry.name === "authority.caught")).toBeUndefined();
    expect(rig.heat.value).toBeGreaterThan(1.5); // escaping is not a reset
  });
});

describe("frame-rate independence", () => {
  const scenario = (stepHz: number): Rig => {
    const rig = makeRig({ stepHz, heatValue: 2 });
    startHunt(rig);
    rig.pump(45);
    return rig;
  };

  it("ends the chase-and-bust chain the same way at 30 Hz as at 60 Hz", () => {
    // D-708: the tick owns the simulation, so a player on a 30 Hz fallback must not get an
    // authority that catches later, walks differently, or clears heat at another moment.
    const slow = scenario(30);
    const fast = scenario(SIM_STEP_HZ);

    expect(chainOf(slow)).toEqual(chainOf(fast));
    expect(slow.machine.status().state).toBe(fast.machine.status().state);
    expect(slow.heat.value).toBe(fast.heat.value);

    const a = slow.machine.status().position;
    const b = fast.machine.status().position;
    // The two cannot land on the same centimetre — catching is checked once per tick, and a
    // 30 Hz stride is 87 mm — but the distance covered must not depend on the step.
    expect(Math.abs(a.x - b.x)).toBeLessThan(0.25);
    expect(Math.abs(a.z - b.z)).toBeLessThan(0.25);
  });
});

describe("the debug overlay line", () => {
  it("shows the authority's state, and the heat it is being scaled by", () => {
    const rig = makeRig({ heatValue: 2 });
    rig.pump(0.1);
    expect(rig.overlay()).toContain("authorities: patrol 1");

    startHunt(rig);
    rig.pump(1);
    expect(rig.overlay()).toContain("authorities: chase 1");
    expect(rig.overlay()).toContain("heat: 2");

    rig.pump(45);
    const line = rig.overlay();
    expect(line).toContain("authorities: patrol 1");
    expect(line).toContain("heat: 0/0.00"); // wiped by the catch, and still 0 afterwards
    expect(line).toContain(`ticks ${rig.loop.stats.ticks}`);
  });
});
