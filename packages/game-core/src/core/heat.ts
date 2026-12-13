/**
 * Heat system (CORE-001).
 *
 * Canon — 03_CORE_LOOP.md "Heat (D-302)" and DECISIONS D-302 / D-303:
 *   - Heat is a 0-3 level scale (D-302); it caps at 3 and **cannot bypass the
 *     endgame gate** (D-303). This file therefore models heat only. Zone gating,
 *     rooftop availability and the endgame stay in their owning packets
 *     (CONTENT-001 / PRNK-003 / WRLD-001); nothing here knows about them.
 *   - Decay is linear over three real minutes (D-302): 0-3 across 180s, so
 *     180 / 3 = 60 seconds per level — a rate, not a per-second constant.
 *   - BUSTED clears heat to 0 (D-310); the `reason` on the emitted event carries
 *     the difference between "cooled off" and "got caught" for audio/UI.
 *   - Heat is **simulated time** (this packet's ruling on D-302's "real minutes",
 *     read against D-708's authority on time): decay advances inside the fixed
 *     tick, so alt-tabbing never cools the world for free and a 30 fps tab and a
 *     60 fps tab cool at the same rate.
 *
 * Two fields, deliberately: `value` is the continuous accumulator every system
 * reads, and `level` is the quantised view the contract publishes
 * (`GameEventMap["heat.changed"]` carries `HeatLevel`, not a float).
 */

import type { EventBus, HeatLevel } from "@rbr2/shared";
import type { FixedLoopSystem } from "./fixed-loop";

export const HEAT_MAX_LEVEL = 3;

/** D-302: full cooldown from 3 to 0 takes three minutes of simulated time. */
export const HEAT_COOLDOWN_SECONDS = 180;

/** Simulated seconds per heat level; the shape D-302 actually states. */
export const HEAT_SECONDS_PER_LEVEL = HEAT_COOLDOWN_SECONDS / HEAT_MAX_LEVEL;

export const HEAT_MIN_VALUE = 0;
export const HEAT_MAX_VALUE = HEAT_MAX_LEVEL;

/**
 * Quantisation tolerance. `ceil` is the mapping that keeps D-302's promise that a
 * level boundary is *reachable*: with `floor`, reaching exactly 1.0 would still
 * print level 0, so a prank worth "one level" would visibly do nothing. With
 * `ceil`, any heat at all is level 1 and each whole point crossed raises a level.
 * The epsilon stops float dust (`1e-12` left by a decay subtraction) from printing
 * level 1 after the world has legitimately cooled to zero.
 */
export const HEAT_LEVEL_EPSILON = 1e-9;

/** Continuous accumulator → published 0-3 level. */
export function heatLevelFor(value: number): HeatLevel {
  if (!Number.isFinite(value) || value <= HEAT_LEVEL_EPSILON) return 0;
  if (value >= HEAT_MAX_VALUE - HEAT_LEVEL_EPSILON) return 3;
  return Math.min(3, Math.ceil(value - HEAT_LEVEL_EPSILON)) as HeatLevel;
}

export interface HeatSystem extends FixedLoopSystem {
  /** Continuous accumulator in [0, 3] — the value decay integrates, not the level. */
  readonly value: number;
  /** The 0-3 view of `value`, recomputed on every change. */
  readonly level: HeatLevel;
  /** Positive raises heat, negative lowers it. Clamped both ends; emits `heat.capped` at 3. */
  addHeat(delta: number, reason: string): void;
  /** D-310: BUSTED drops heat straight to 0. */
  clearHeat(reason: string): void;
  /** Simulated seconds from the current value to a full cooldown. */
  secondsToCooldown(): number;
}

export interface HeatSystemOptions {
  readonly bus?: EventBus;
  /** Starting accumulator, for loading a save or setting up a test. */
  readonly initialValue?: number;
  readonly cooldownSeconds?: number;
}

const clamp = (value: number): number => Math.min(HEAT_MAX_VALUE, Math.max(HEAT_MIN_VALUE, value));

class Heat implements HeatSystem {
  readonly name = "heat";
  private readonly bus?: EventBus;
  private readonly decayPerSecond: number;
  private accumulated: number;
  private currentLevel: HeatLevel;

  constructor(options: HeatSystemOptions, decayPerSecond: number) {
    this.bus = options.bus;
    this.decayPerSecond = decayPerSecond;
    const seed = options.initialValue ?? 0;
    this.accumulated = clamp(Number.isFinite(seed) ? seed : 0);
    this.currentLevel = heatLevelFor(this.accumulated);
  }

  get value(): number {
    return this.accumulated;
  }

  get level(): HeatLevel {
    return this.currentLevel;
  }

  secondsToCooldown(): number {
    return this.accumulated / this.decayPerSecond;
  }

  addHeat(delta: number, reason: string): void {
    if (!Number.isFinite(delta) || delta === 0) return;
    // D-302: heat caps. Say so on the bus rather than silently absorbing the
    // overshoot — the endgame gate reads level 3 either way (D-303).
    if (this.accumulated + delta > HEAT_MAX_VALUE) {
      this.bus?.emit("heat.capped", { level: 3, reason });
    }
    this.apply(clamp(this.accumulated + delta), reason);
  }

  clearHeat(reason: string): void {
    if (this.accumulated === HEAT_MIN_VALUE) return;
    this.apply(HEAT_MIN_VALUE, reason);
  }

  tick(deltaSeconds: number): void {
    if (!Number.isFinite(deltaSeconds) || deltaSeconds <= 0) return;
    if (this.accumulated === HEAT_MIN_VALUE) return;
    this.apply(clamp(this.accumulated - this.decayPerSecond * deltaSeconds), "cooldown");
  }

  /**
   * The one place heat state changes. Level recomputation and the `heat.changed`
   * emit live here, not at each call site, so decay and a prank cannot drift on
   * which of them remembers to publish.
   */
  private apply(next: number, reason: string): void {
    this.accumulated = next;
    const nextLevel = heatLevelFor(next);
    if (nextLevel === this.currentLevel) return;
    const from = this.currentLevel;
    this.currentLevel = nextLevel;
    this.bus?.emit("heat.changed", { from, to: nextLevel, reason });
  }
}

/**
 * Create the heat system. Register the result on the fixed loop — heat is a
 * simulated system, so its `tick` must receive the fixed step, not a frame delta.
 */
export function createHeatSystem(options: HeatSystemOptions = {}): HeatSystem {
  const cooldownSeconds = options.cooldownSeconds ?? HEAT_COOLDOWN_SECONDS;
  if (!Number.isFinite(cooldownSeconds) || cooldownSeconds <= 0) {
    throw new RangeError(`cooldownSeconds must be positive, got ${String(cooldownSeconds)}`);
  }
  return new Heat(options, HEAT_MAX_VALUE / cooldownSeconds);
}

