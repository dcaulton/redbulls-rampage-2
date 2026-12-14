/**
 * The authority tuning table (CORE-002).
 *
 * 03_CORE_LOOP.md:112-118 asks the questions this table answers provisionally: transition
 * conditions per state, whether suspicion can decay, whether a chase can end in escape, and
 * "TODO: escape timer values". Because the numbers are placeholders, what the suite pins is
 * not their magnitude but their *shape*: heat may only ever make an authority more
 * perceptive, noise priority may only ever make a noise more interesting, and a typo in an
 * override must fail loudly at construction instead of producing an authority that quietly
 * never chases anybody.
 *
 * One number is not a placeholder and is pinned as canon: the 30-second BUSTED length
 * (03:151).
 */

import { describe, expect, it } from "vitest";
import {
  BUSTED_SEQUENCE_SECONDS,
  clampSuspicion,
  DEFAULT_AUTHORITY_TUNING,
  noiseSuspicionFor,
  resolveTuning,
  sightRadiusFor,
  suspicionRateFor,
  type AuthorityTuning,
} from "./tuning";

describe("the shipped table", () => {
  it("keeps the BUSTED sequence at 03:151's 30 seconds", () => {
    expect(BUSTED_SEQUENCE_SECONDS).toBe(30);
    expect(DEFAULT_AUTHORITY_TUNING.bustedSequenceSeconds).toBe(BUSTED_SEQUENCE_SECONDS);
  });

  it("makes a witnessed prank decisive against the threshold", () => {
    // Seeing it happen is the only route to attribution (D-304/D-305), so one look should
    // escalate on the next tick. Reaching the threshold *exactly* is not enough: a tick of
    // decay runs before the threshold is judged, so a bonus equal to it can land just under.
    expect(DEFAULT_AUTHORITY_TUNING.suspicionWitnessBonus).toBeGreaterThan(
      DEFAULT_AUTHORITY_TUNING.suspicionThreshold + 0.1,
    );
  });

  it("scales heat the same way for sight and for suspicion gain", () => {
    // 03:70 gives heat one role here: response intensity. Both scalers use the same
    // `1 + bonus * level` shape so a tuning pass can read them side by side.
    expect(sightRadiusFor(2)).toBe(
      DEFAULT_AUTHORITY_TUNING.sightRadiusMps *
        (1 + DEFAULT_AUTHORITY_TUNING.sightHeatBonusPerLevel * 2),
    );
    expect(suspicionRateFor(2)).toBe(
      DEFAULT_AUTHORITY_TUNING.suspicionSightGainPerSecond *
        (1 + DEFAULT_AUTHORITY_TUNING.suspicionHeatBonusPerLevel * 2),
    );
  });

  it("runs the chase faster than the patrol and the patrol faster than nothing", () => {
    // Not canon — a coherence check. An authority that cannot outrun its own patrol speed
    // would never close on a fleeing Roger, and the failure would look like a broken chase.
    expect(DEFAULT_AUTHORITY_TUNING.chaseSpeedMps).toBeGreaterThan(
      DEFAULT_AUTHORITY_TUNING.investigateSpeedMps,
    );
    expect(DEFAULT_AUTHORITY_TUNING.investigateSpeedMps).toBeGreaterThan(
      DEFAULT_AUTHORITY_TUNING.patrolSpeedMps,
    );
  });
});

describe("sightRadiusFor", () => {
  it("grows monotonically with heat — D-302's modulated response intensity", () => {
    const radii = [0, 1, 2, 3].map((heat) => sightRadiusFor(heat));
    expect(radii[0]!).toBeLessThan(radii[1]!);
    expect(radii[1]!).toBeLessThan(radii[2]!);
    expect(radii[2]!).toBeLessThan(radii[3]!);
    expect(radii[0]).toBe(DEFAULT_AUTHORITY_TUNING.sightRadiusMps);
  });

  it("treats an unusable heat level as calm rather than as a huge multiplier", () => {
    expect(sightRadiusFor(Number.NaN)).toBe(DEFAULT_AUTHORITY_TUNING.sightRadiusMps);
    // Out-of-range levels clamp into the 0-3 band instead of extrapolating forever.
    expect(sightRadiusFor(99)).toBe(sightRadiusFor(3));
    expect(sightRadiusFor(-4)).toBe(sightRadiusFor(0));
  });

  it("stops scaling when the bonus is tuned to zero", () => {
    const tuning = resolveTuning({ sightHeatBonusPerLevel: 0 });
    expect(sightRadiusFor(3, tuning)).toBe(sightRadiusFor(0, tuning));
  });
});

describe("suspicionRateFor", () => {
  it("rises with heat and equals the base rate at level 0", () => {
    expect(suspicionRateFor(0)).toBe(DEFAULT_AUTHORITY_TUNING.suspicionSightGainPerSecond);
    expect(suspicionRateFor(3)).toBeGreaterThan(suspicionRateFor(1));
  });

  it("can be switched off, which is how a test isolates the mechanic", () => {
    const tuning = resolveTuning({ suspicionSightGainPerSecond: 0 });
    expect(suspicionRateFor(3, tuning)).toBe(0);
  });
});

describe("noiseSuspicionFor", () => {
  it("rises with D-306's priority ordering and stays inside the accumulator", () => {
    const quiet = noiseSuspicionFor(0);
    const loud = noiseSuspicionFor(10);
    expect(quiet).toBeLessThan(loud);
    expect(noiseSuspicionFor(1000)).toBeLessThanOrEqual(1);
    expect(noiseSuspicionFor(1000)).toBeGreaterThanOrEqual(quiet);
  });

  it("reads a missing or negative priority as the quietest sound in the building", () => {
    expect(noiseSuspicionFor(Number.NaN)).toBe(noiseSuspicionFor(0));
    expect(noiseSuspicionFor(-50)).toBe(noiseSuspicionFor(0));
  });
});

describe("clampSuspicion", () => {
  it("holds the accumulator inside [0, 1] and reads NaN as no attention", () => {
    expect(clampSuspicion(-3)).toBe(0);
    expect(clampSuspicion(0)).toBe(0);
    expect(clampSuspicion(0.5)).toBe(0.5);
    expect(clampSuspicion(1)).toBe(1);
    expect(clampSuspicion(4)).toBe(1);
    expect(clampSuspicion(Number.NaN)).toBe(0);
    expect(clampSuspicion(Number.POSITIVE_INFINITY)).toBe(1);
  });
});

describe("resolveTuning", () => {
  it("defaults to the shipped table", () => {
    expect(resolveTuning()).toEqual(DEFAULT_AUTHORITY_TUNING);
  });

  it("overrides only what it is given and freezes the result", () => {
    const tuned = resolveTuning({ chaseSpeedMps: 4 });
    expect(tuned.chaseSpeedMps).toBe(4);
    expect(tuned.patrolSpeedMps).toBe(DEFAULT_AUTHORITY_TUNING.patrolSpeedMps);
    expect(Object.isFrozen(tuned)).toBe(true);
  });

  it("accepts zero for a rate, which is how a bonus gets disabled", () => {
    expect(resolveTuning({ suspicionDecayPerSecond: 0 }).suspicionDecayPerSecond).toBe(0);
  });

  it("rejects a threshold outside its range instead of an authority that never escalates", () => {
    expect(() => resolveTuning({ suspicionThreshold: 0 })).toThrow(RangeError);
    expect(() => resolveTuning({ suspicionThreshold: 1.5 })).toThrow(RangeError);
    expect(() => resolveTuning({ suspicionThreshold: -0.1 })).toThrow(RangeError);
  });

  it("rejects a zero or negative radius, speed or timer", () => {
    expect(() => resolveTuning({ chaseSpeedMps: 0 })).toThrow(/positive/);
    expect(() => resolveTuning({ catchRadiusMps: -1 })).toThrow(/positive/);
    // The one that would hurt most to debug: every chase ends the instant it starts.
    expect(() => resolveTuning({ loseInterestSeconds: 0 })).toThrow(/positive/);
    expect(() => resolveTuning({ bustedSequenceSeconds: 0 })).toThrow(/positive/);
  });

  it("rejects a negative bonus, which would make noise soothing", () => {
    expect(() => resolveTuning({ suspicionNoisePerPriority: -0.05 })).toThrow(/negative/);
  });

  it("rejects a typo rather than silently ignoring it", () => {
    expect(() =>
      resolveTuning({ suspisionThreshold: 0.2 } as unknown as Partial<AuthorityTuning>),
    ).toThrow(/unknown authority tuning key "suspisionThreshold"/);
  });

  it("rejects a non-numeric value", () => {
    expect(() =>
      resolveTuning({ sightRadiusMps: "twelve" } as unknown as Partial<AuthorityTuning>),
    ).toThrow(/finite number/);
  });

  it("validates every field it knows about", () => {
    // A field added to the table without a validation class is the one an authority can be
    // built with unchecked; NaN trips the first guard for every key, so this loop is really
    // asserting that the table and the validator still share a key set.
    for (const key of Object.keys(DEFAULT_AUTHORITY_TUNING)) {
      expect(() =>
        resolveTuning({ [key]: Number.NaN } as unknown as Partial<AuthorityTuning>),
      ).toThrow(RangeError);
    }
  });
});
