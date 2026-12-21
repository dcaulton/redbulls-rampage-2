import { describe, expect, it } from "vitest";
import type { QualityTier, Vector3 } from "@rbr2/shared";

import {
  CameraFollowSpring,
  exponentialFollowAlpha,
  FOLLOW_TUNING,
  followTargetFor,
} from "./camera-follow";

/**
 * RNDR-004 Deliverable 5: the follow spring is the only part of the camera with behaviour in it, so it is
 * pinned here rather than through the adapter. The adapter's own suite covers the ordering (`resolveCamera`
 * raises, follows, then probes); this one covers what the numbers promise.
 */

function vec(x: number, y = 0, z = 0): Vector3 {
  return { x, y, z };
}

function distance(a: Vector3, b: Vector3): number {
  return Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z);
}

const TIERS: readonly QualityTier[] = ["low", "medium", "high"];

describe("exponentialFollowAlpha", () => {
  it("answers no movement for elapsed time that cannot be trusted", () => {
    // A stutter, a negative frame gap, or an unmeasurable one must never fling the focus forward — the
    // camera keeps the frame it has, which is the same rule `CameraFollowSpring.step` applies to a NaN.
    for (const elapsedMs of [0, -1, -16.7, Number.NaN, Number.POSITIVE_INFINITY]) {
      expect(exponentialFollowAlpha(FOLLOW_TUNING.high, elapsedMs)).toBe(0);
    }
  });

  it("moves the same distance whether the gap arrives as one frame or several", () => {
    // Frame-rate independence is the whole reason this is a function of elapsed time rather than a fixed
    // lerp factor. `followTargetFor` clamps the offset, so the comparison stays inside the lag bound.
    const player = vec(0, 0, 0);
    const tuning = FOLLOW_TUNING.high;
    const start = vec(-0.5, 0, 0);

    let stepped = start;
    for (let frame = 0; frame < 3; frame += 1) {
      stepped = followTargetFor(player, stepped, tuning, exponentialFollowAlpha(tuning, 100 / 3));
    }
    const single = followTargetFor(player, start, tuning, exponentialFollowAlpha(tuning, 100));

    expect(stepped.x).toBeCloseTo(single.x, 10);
  });

  it("closes fully rather than overshooting on an absurd frame gap", () => {
    // A tab returning after ten minutes should re-frame, not interpolate through ten minutes of history.
    expect(exponentialFollowAlpha(FOLLOW_TUNING.high, 1e9)).toBe(1);
  });

  it("keeps up sooner at a higher tier, which is the direction 06 allows tiers to differ", () => {
    // `TIERS` is ascending, so reading the mapped alphas in order is "each step up the tiers closes faster".
    // Destructured with defaults rather than indexed: positional reads are `number | undefined` under
    // `noUncheckedIndexedAccess`, and a default of 0 fails the comparison loudly if the table ever shrinks.
    const [low = 0, medium = 0, high = 0] = TIERS.map((tier) => exponentialFollowAlpha(FOLLOW_TUNING[tier], 40));
    expect(medium).toBeGreaterThan(low);
    expect(high).toBeGreaterThan(medium);
  });
});

describe("followTargetFor", () => {
  it("blends the focus the requested fraction toward the player", () => {
    const next = followTargetFor(vec(0, 0, 0), vec(-0.4, 0, 0), FOLLOW_TUNING.high, 0.25);
    expect(next.x).toBeCloseTo(-0.3, 10);
  });

  it("caps how far behind the player the focus may fall at every tier", () => {
    // The invariant the occlusion clamp's arm geometry assumes. A walk long enough to outrun the spring
    // has to end at the bound rather than at "somewhere back there".
    for (const tier of TIERS) {
      const tuning = FOLLOW_TUNING[tier];
      const next = followTargetFor(vec(0, 0, 0), vec(-100, 0, 0), tuning, 0.5);
      expect(Math.abs(next.x)).toBeCloseTo(tuning.maxLagMetres, 10);
      expect(next.y).toBe(0);
    }
  });

  it("leaves a focus already on the player exactly where it is", () => {
    // The zero-distance case returns the blend rather than a scaled offset: dividing by 0 would answer NaN
    // and the eye built from it would draw nothing.
    const next = followTargetFor(vec(2, 1, -3), vec(2, 1, -3), FOLLOW_TUNING.low, 0.5);
    expect(next).toEqual(vec(2, 1, -3));
  });

  it("applies the same bound in every direction, not only along x", () => {
    const tuning = FOLLOW_TUNING.medium;
    const next = followTargetFor(vec(0, 0, 0), vec(-40, 0, -40), tuning, 0.5);
    expect(distance(next, vec(0, 0, 0))).toBeCloseTo(tuning.maxLagMetres, 10);
  });
});


describe("CameraFollowSpring", () => {
  it("frames the player on the first usable position instead of easing in from the origin", () => {
    const spring = new CameraFollowSpring();
    const step = spring.step(vec(3, 0.2, -4), 16.7);
    expect(step.snappedToPlayer).toBe(true);
    expect(step.advanced).toBe(true);
    expect(step.focus).toEqual(vec(3, 0.2, -4));
    expect(spring.lagMetres).toBe(0);
    expect(spring.engaged).toBe(true);
  });

  it("keeps the frame it has when the position is unknowable", () => {
    const spring = new CameraFollowSpring(FOLLOW_TUNING.high, vec(1, 0, 0));
    spring.step(vec(1, 0, 0), 16.7);
    const held = spring.step(vec(Number.NaN, 0, 0), 16.7);
    expect(held.advanced).toBe(false);
    expect(held.focus).toEqual(vec(1, 0, 0));

    // And it recovers on its own: the refusal must not disengage the spring.
    const resumed = spring.step(vec(1.2, 0, 0), 16.7);
    expect(resumed.advanced).toBe(true);
    expect(resumed.focus.x).toBeGreaterThan(1);
  });

  it("refuses to chase a discontinuity rather than sweeping across the map", () => {
    // D-432's complaint about the old rig was that it moved *with* the player; a spring that swept two
    // zones' worth of metres looking for a respawned player would be a worse camera than a hard cut.
    const spring = new CameraFollowSpring(FOLLOW_TUNING.high, vec(0, 0, 0));
    spring.step(vec(0, 0, 0), 16.7);
    const teleported = spring.step(vec(50, 0, 0), 16.7);
    expect(teleported.advanced).toBe(false);
    expect(teleported.snappedToPlayer).toBe(false);
    expect(teleported.focus).toEqual(vec(0, 0, 0));
    expect(spring.refusedSteps).toBe(1);
  });

  it("re-seats on reset so the step after a teleport is measured from the new position", () => {
    // Without the re-reference the next step is still measured against the pre-teleport position and is
    // refused again, which would leave the camera framed on where the player used to be.
    const spring = new CameraFollowSpring(FOLLOW_TUNING.high, vec(0, 0, 0));
    spring.step(vec(0, 0, 0), 16.7);
    spring.step(vec(50, 0, 0), 16.7);
    spring.reset(vec(50, 0, 0));
    expect(spring.currentFocus).toEqual(vec(50, 0, 0));

    const next = spring.step(vec(50.2, 0, 0), 16.7);
    expect(next.advanced).toBe(true);
    expect(next.lagMetres).toBeLessThan(0.2);
  });

  it("ignores a reset it cannot trust", () => {
    const spring = new CameraFollowSpring(FOLLOW_TUNING.high, vec(7, 0, 0));
    spring.reset(vec(Number.NaN, 0, 0));
    expect(spring.currentFocus).toEqual(vec(7, 0, 0));
    expect(spring.engaged).toBe(false);
  });

  it("holds lag inside the tier's bound across a long walk, at every tier", () => {
    for (const tier of TIERS) {
      const tuning = FOLLOW_TUNING[tier];
      const spring = new CameraFollowSpring(tuning);
      let player = vec(0, 0, 0);
      spring.step(player, 16.7);

      let worstLag = 0;
      for (let frame = 0; frame < 240; frame += 1) {
        player = vec(player.x + 0.25, 0, 0);
        const step = spring.step(player, 16.7);
        expect(step.advanced).toBe(true);
        worstLag = Math.max(worstLag, step.lagMetres);
        // Lag means behind: the focus trails the direction of travel and never runs ahead of it.
        expect(step.focus.x).toBeLessThanOrEqual(player.x + 1e-9);
      }

      expect(spring.refusedSteps).toBe(0);
      expect(worstLag).toBeLessThanOrEqual(tuning.maxLagMetres + 1e-9);
      // The bound has to actually bind, or the test would pass with a spring pinned to the player — which
      // is precisely the no-lag camera D-432 exists to remove.
      expect(worstLag).toBeGreaterThan(0.05);
    }
  });

  it("settles behind a stopped player rather than dithering", () => {
    const tuning = FOLLOW_TUNING.high;
    const spring = new CameraFollowSpring(tuning);
    let player = vec(0, 0, 0);
    spring.step(player, 16.7);
    for (let frame = 0; frame < 40; frame += 1) {
      player = vec(player.x + 0.25, 0, 0);
      spring.step(player, 16.7);
    }
    let last = spring.step(player, 16.7);
    for (let frame = 0; frame < 120; frame += 1) {
      last = spring.step(player, 16.7);
    }
    expect(last.lagMetres).toBeLessThan(tuning.settleEpsilonMetres);
  });

  it("reports the tuning in force for the overlay's camera segment", () => {
    expect(new CameraFollowSpring().tuningInUse).toBe(FOLLOW_TUNING.high);
    expect(new CameraFollowSpring(FOLLOW_TUNING.low).tuningInUse).toBe(FOLLOW_TUNING.low);
  });

  it("ships the tier table with the ordering the module documents", () => {
    // Lower tiers smooth less (smaller ω) and are allowed to trail further; higher tiers smooth faster and
    // hold tighter. The module note's "tight at every tier" claim is about the *advance* bound, and the table
    // keeps that below the lag bound at every tier — leading the player is what D-432 is against, at any tier.
    expect(FOLLOW_TUNING.low.omegaPerSecond).toBeLessThan(FOLLOW_TUNING.medium.omegaPerSecond);
    expect(FOLLOW_TUNING.medium.omegaPerSecond).toBeLessThan(FOLLOW_TUNING.high.omegaPerSecond);
    expect(FOLLOW_TUNING.low.maxLagMetres).toBeGreaterThan(FOLLOW_TUNING.medium.maxLagMetres);
    expect(FOLLOW_TUNING.medium.maxLagMetres).toBeGreaterThan(FOLLOW_TUNING.high.maxLagMetres);
    for (const tier of TIERS) {
      expect(FOLLOW_TUNING[tier].maxAdvanceMetres).toBeLessThan(FOLLOW_TUNING[tier].maxLagMetres);
    }
  });
});
