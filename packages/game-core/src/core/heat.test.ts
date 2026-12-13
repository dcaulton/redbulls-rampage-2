/**
 * The heat model (CORE-001) — D-302's "0-3 scale, cools over three minutes" turned into
 * the two-field shape the contract actually publishes: a continuous `value` that decays,
 * and a quantised `level` that crosses on boundaries.
 *
 * What the suite pins is mostly the *quantisation*, because that is where the model can
 * silently contradict the canon. With `floor`, a prank worth exactly one point would
 * leave the level at 0 and heat would look broken; with `ceil` and no epsilon, float dust
 * left behind by a decay subtraction would print level 1 after the world had cooled to
 * zero, and the HUD would show a wanted player who is actually clean. Both are pinned
 * below, along with the 180-second cooldown landing on the boundaries at the tick counts
 * D-302 implies rather than drifting with frame rate.
 *
 * Heat is deliberately simulated, not wall-clock: the last case in the file proves time
 * passing on the system clock cools nothing, which is the point of running decay off the
 * fixed tick (D-708) instead of `Date.now()`.
 */

import type { HeatLevel } from "@rbr2/shared";
import { describe, expect, it, vi } from "vitest";
import { GameEventBus } from "./event-bus";
import {
  createHeatSystem,
  heatLevelFor,
  HEAT_COOLDOWN_SECONDS,
  HEAT_LEVEL_EPSILON,
  HEAT_MAX_VALUE,
  HEAT_SECONDS_PER_LEVEL,
  type HeatSystem,
  type HeatSystemOptions,
} from "./heat";

interface Crossing {
  from: HeatLevel;
  to: HeatLevel;
  reason: string;
}

interface Capping {
  level: HeatLevel;
  reason: string;
}

interface HeatHarness {
  bus: GameEventBus;
  heat: HeatSystem;
  changed: Crossing[];
  capped: Capping[];
}

const harness = (initialValue = 0, options: HeatSystemOptions = {}): HeatHarness => {
  const bus = new GameEventBus();
  const changed: Crossing[] = [];
  const capped: Capping[] = [];
  bus.on("heat.changed", (payload) => changed.push(payload));
  bus.on("heat.capped", (payload) => capped.push(payload));
  const heat = createHeatSystem({ bus, initialValue, ...options });
  return { bus, heat, changed, capped };
};

/** D-302's full cooldown expressed in fixed ticks at 60 Hz. */
const TICKS_PER_COOLDOWN = 10_800;
const FIXED_STEP_MS = 1000 / 60;

describe("heatLevelFor: accumulator to published level", () => {
  it("maps the 0-3 accumulator onto the contract's levels", () => {
    expect(heatLevelFor(0)).toBe(0);
    expect(heatLevelFor(0.0001)).toBe(1);
    expect(heatLevelFor(1)).toBe(1);
    expect(heatLevelFor(1.0001)).toBe(2);
    expect(heatLevelFor(2)).toBe(2);
    expect(heatLevelFor(2.0001)).toBe(3);
    expect(heatLevelFor(HEAT_MAX_VALUE)).toBe(3);
    // Callers clamp, but the mapping must not be able to produce a level the union forbids.
    expect(heatLevelFor(99)).toBe(3);
  });

  it("treats float dust as cooled, not as a sliver of heat", () => {
    // The subtraction in `tick` cannot land on exactly zero every time. Without the
    // epsilon the overlay would print `heat: 1` for a player who is clean.
    expect(heatLevelFor(HEAT_LEVEL_EPSILON)).toBe(0);
    expect(heatLevelFor(1e-12)).toBe(0);
    expect(heatLevelFor(HEAT_LEVEL_EPSILON * 10)).toBe(1);
  });

  it("keeps whole-point boundaries on their own level", () => {
    // `ceil(value - ε)` rather than `ceil(value)`: reaching exactly 2.0 is level 2, not a
    // jump to 3 for having arrived at the boundary at all.
    expect(heatLevelFor(1 - 1e-10)).toBe(1);
    expect(heatLevelFor(2 - 1e-10)).toBe(2);
    expect(heatLevelFor(3 - 1e-10)).toBe(3);
  });

  it("answers 0 for anything that is not a usable number", () => {
    for (const value of [Number.NaN, Number.POSITIVE_INFINITY, Number.NEGATIVE_INFINITY, -1, -1000]) {
      expect(heatLevelFor(value)).toBe(0);
    }
  });

  it("never leaves the 0-3 union across a sweep of the range", () => {
    for (let value = -1; value <= 4; value += 0.025) {
      expect([0, 1, 2, 3]).toContain(heatLevelFor(value));
    }
  });
});

describe("createHeatSystem: adding heat", () => {
  it("raises the level and publishes one crossing", () => {
    const { heat, changed, capped } = harness();

    heat.addHeat(3, "prank.vending_machine");

    expect(heat.value).toBe(3);
    expect(heat.level).toBe(3);
    expect(changed).toEqual([{ from: 0, to: 3, reason: "prank.vending_machine" }]);
    expect(capped).toEqual([]);
  });

  it("publishes a level per point, so one point is never silently worth nothing", () => {
    const { heat, changed } = harness();

    heat.addHeat(1, "prank.a");
    expect(heat.level).toBe(1);
    heat.addHeat(1, "prank.b");
    expect(heat.level).toBe(2);

    expect(changed.map((crossing) => [crossing.from, crossing.to])).toEqual([
      [0, 1],
      [1, 2],
    ]);
  });

  it("caps at 3 and says so on the bus instead of absorbing the overshoot", () => {
    const { heat, changed, capped } = harness();

    heat.addHeat(3.2, "prank.chandelier");

    expect(heat.value).toBe(HEAT_MAX_VALUE);
    expect(heat.level).toBe(3);
    // D-303: the endgame gate reads level 3 either way, but the overlay and audio need to
    // know the player pushed past it. The cap and the crossing are separate facts.
    expect(capped).toEqual([{ level: 3, reason: "prank.chandelier" }]);
    expect(changed).toEqual([{ from: 0, to: 3, reason: "prank.chandelier" }]);
  });

  it("reports a cap that does not change the level", () => {
    const { heat, changed, capped } = harness(3);

    heat.addHeat(5, "prank.fountain");

    expect(capped).toHaveLength(1);
    // The accumulator never moved, so no `heat.changed` went out — audio must not play a
    // rising-heat sting for a heat level that did not rise.
    expect(changed).toEqual([]);
    expect(heat.value).toBe(3);
  });

  it("lets a negative delta cool heat and publishes the drop", () => {
    const { heat, changed } = harness(2);

    heat.addHeat(-1.5, "cooling");

    expect(heat.value).toBeCloseTo(0.5, 10);
    expect(heat.level).toBe(1);
    expect(changed).toEqual([{ from: 2, to: 1, reason: "cooling" }]);
  });

  it("ignores deltas that cannot move anything", () => {
    const { heat, changed, capped } = harness(1);

    for (const delta of [0, Number.NaN, Number.POSITIVE_INFINITY, Number.NEGATIVE_INFINITY]) {
      heat.addHeat(delta, "no-op");
    }

    expect(heat.value).toBe(1);
    expect(changed).toEqual([]);
    expect(capped).toEqual([]);
  });

  it("emits only on a level crossing, not on every add", () => {
    const { heat, changed } = harness();

    heat.addHeat(0.4, "prank.a");
    heat.addHeat(0.4, "prank.b");

    expect(heat.value).toBeCloseTo(0.8, 10);
    expect(changed).toHaveLength(1);
  });

  it("clamps a below-zero accumulator at 0 rather than storing debt", () => {
    const { heat } = harness(1);

    heat.addHeat(-50, "cheat");

    expect(heat.value).toBe(0);
    expect(heat.level).toBe(0);
  });
});

describe("createHeatSystem: clearHeat (D-310 / D-312 BUSTED)", () => {
  it("drops straight to 0 with a single crossing carrying the reason", () => {
    const { heat, changed } = harness(2.5);

    heat.clearHeat("busted");

    expect(heat.value).toBe(0);
    expect(heat.level).toBe(0);
    // One event, from the level the player was at: audio and UI branch on `reason` to tell
    // "cooled off" apart from "got caught", and three crossing events would blur it.
    expect(changed).toEqual([{ from: 3, to: 0, reason: "busted" }]);
  });

  it("is a no-op when heat was already zero", () => {
    const { heat, changed } = harness();

    heat.clearHeat("busted");

    expect(changed).toEqual([]);
    expect(heat.level).toBe(0);
  });
});

describe("createHeatSystem: cooldown decay", () => {
  const tickFor = (heat: HeatSystem, ticks: number): void => {
    for (let index = 0; index < ticks; index += 1) heat.tick(FIXED_STEP_MS / 1000);
  };

  it("cools a full three levels in 180 seconds of simulated time", () => {
    let ticks = 0;
    const crossings: { at: number; to: HeatLevel }[] = [];
    const bus = new GameEventBus();
    bus.on("heat.changed", ({ to }) => crossings.push({ at: ticks, to }));
    const heat = createHeatSystem({ bus, initialValue: 3 });

    for (; ticks < TICKS_PER_COOLDOWN; ticks += 1) heat.tick(FIXED_STEP_MS / 1000);

    expect(heat.level).toBe(0);
    // The accumulator is a float; what matters is that the epsilon, not luck, is what
    // stops `heat: 1` printing for a player who is clean.
    expect(heat.value).toBeGreaterThanOrEqual(0);
    expect(heat.value).toBeLessThanOrEqual(HEAT_LEVEL_EPSILON);
    expect(crossings.map((crossing) => crossing.to)).toEqual([2, 1, 0]);
    // D-302 states a rate, not a per-second constant: three levels over 180s is 60s per
    // level, so the crossings belong at one-minute marks. Tolerance is one tick of float
    // slop around a `ceil` boundary, not a fudge over the model.
    expect(Math.abs((crossings[0]?.at ?? 0) - 3600)).toBeLessThanOrEqual(2);
    expect(Math.abs((crossings[1]?.at ?? 0) - 7200)).toBeLessThanOrEqual(2);
    expect(Math.abs((crossings[2]?.at ?? 0) - TICKS_PER_COOLDOWN)).toBeLessThanOrEqual(2);
  });

  it("holds each level for one minute of simulated time", () => {
    const { heat } = harness(3);
    const samples: HeatLevel[] = [];

    for (let tick = 1; tick <= TICKS_PER_COOLDOWN; tick += 1) {
      heat.tick(FIXED_STEP_MS / 1000);
      if (tick === 1 || tick === 3600 || tick === 7200 || tick === TICKS_PER_COOLDOWN) samples.push(heat.level);
    }

    expect(samples).toEqual([3, 2, 1, 0]);
  });

  it("does not drop level 3 to 2 after a single tick", () => {
    const { heat, changed } = harness(3);

    tickFor(heat, 1);

    // This is the reason the mapping is `ceil` and not `floor`: with `floor`, the first
    // decay tick would print level 2 and a three-heat player would look two levels cooler
    // than they are for the whole first minute.
    expect(heat.level).toBe(3);
    expect(changed).toEqual([]);
    expect(heat.value).toBeLessThan(3);
  });

  it("ignores ticks that carry no simulated time", () => {
    const { heat, changed } = harness(2);

    for (const deltaSeconds of [0, -1 / 60, Number.NaN, Number.POSITIVE_INFINITY]) {
      heat.tick(deltaSeconds);
    }

    expect(heat.value).toBe(2);
    expect(changed).toEqual([]);
  });

  it("clamps a runaway tick at zero instead of storing negative heat", () => {
    const { heat, changed } = harness(3);

    heat.tick(100_000);

    expect(heat.value).toBe(0);
    expect(heat.level).toBe(0);
    expect(changed).toEqual([{ from: 3, to: 0, reason: "cooldown" }]);
  });

  it("does nothing once the world has cooled", () => {
    const { heat, changed } = harness(1);
    tickFor(heat, TICKS_PER_COOLDOWN);
    const crossings = changed.length;

    tickFor(heat, 600);

    expect(heat.value).toBe(0);
    expect(changed).toHaveLength(crossings);
  });

  it("cools the same per simulated second at 30 Hz as at 60 Hz", () => {
    // D-708's whole purpose. If decay were integrated against frames, the 30 Hz fallback
    // from D-708 would cool the world at half rate and heat would mean different things on
    // different machines.
    const atRate = (stepMs: number): number => {
      const heat = createHeatSystem({ initialValue: 3 });
      for (let second = 0; second < 20; second += 1) {
        for (let step = 0; step < 1000 / stepMs; step += 1) heat.tick(stepMs / 1000);
      }
      return heat.value;
    };

    expect(atRate(1000 / 60)).toBeCloseTo(atRate(1000 / 30), 8);
  });

  it("reports the simulated seconds left before the world is clean", () => {
    const { heat } = harness(3);

    expect(heat.secondsToCooldown()).toBeCloseTo(HEAT_COOLDOWN_SECONDS, 6);
    expect(HEAT_SECONDS_PER_LEVEL).toBe(60);

    heat.tick(60);
    expect(heat.secondsToCooldown()).toBeCloseTo(120, 6);

    heat.clearHeat("busted");
    expect(heat.secondsToCooldown()).toBe(0);
  });

  it("rescales the whole model to a caller's cooldown", () => {
    const heat = createHeatSystem({ initialValue: 3, cooldownSeconds: 60 });

    expect(heat.secondsToCooldown()).toBeCloseTo(60, 6);

    for (let index = 0; index < 3600; index += 1) heat.tick(FIXED_STEP_MS / 1000);

    expect(heat.level).toBe(0);
  });

  it("refuses a cooldown it cannot divide by", () => {
    for (const cooldownSeconds of [0, -180, Number.NaN, Number.POSITIVE_INFINITY]) {
      expect(() => createHeatSystem({ cooldownSeconds })).toThrow(RangeError);
    }
  });
});

describe("createHeatSystem: setup and wiring", () => {
  it("clamps a seeded accumulator and publishes nothing at construction", () => {
    // A save can carry heat; loading it must not fire the rising-heat sting.
    expect(createHeatSystem({ initialValue: 10 }).value).toBe(3);
    expect(createHeatSystem({ initialValue: -5 }).value).toBe(0);
    expect(createHeatSystem({ initialValue: Number.NaN }).value).toBe(0);
    expect(createHeatSystem().value).toBe(0);

    const silent = new GameEventBus();
    const spy = vi.fn();
    silent.on("heat.changed", spy);
    createHeatSystem({ bus: silent, initialValue: 2.5 });
    expect(spy).not.toHaveBeenCalled();
  });

  it("works without a bus, for tests and headless worlds", () => {
    const heat = createHeatSystem({ initialValue: 2 });

    expect(() => {
      heat.addHeat(1, "prank");
      heat.tick(1);
      heat.clearHeat("busted");
    }).not.toThrow();
    expect(heat.level).toBe(0);
  });

  it("carries the name the loop reports a throwing system with", () => {
    // `fixed-loop` prints `system.name` when a tick throws; an unnamed heat system would
    // make the most timing-sensitive system in the game the hardest one to identify.
    expect(createHeatSystem().name).toBe("heat");
  });

  it("cools nothing while the wall clock runs", () => {
    vi.useFakeTimers();
    try {
      const { heat, changed } = harness(3);

      vi.advanceTimersByTime(20 * 60 * 1000);

      // Twenty real minutes with no tick: alt-tabbing must not cool the world for free,
      // and heat must not move at all unless the fixed loop advances it.
      expect(heat.value).toBe(3);
      expect(changed).toEqual([]);
    } finally {
      vi.useRealTimers();
    }
  });
});



