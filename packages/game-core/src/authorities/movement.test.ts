/**
 * Waypoint maths (CORE-002).
 *
 * Three functions, and the state machine's two most annoying failure modes both live in
 * them: an authority that overshoots a waypoint and oscillates around it forever, and an
 * authority whose position becomes `NaN` because something upstream reported a broken
 * transform — after which it is unrenderable, uncatchable and invisible to every distance
 * check in the game. So the arrival case and the non-finite case get more attention here
 * than the arithmetic does.
 */

import { describe, expect, it } from "vitest";
import type { Vector3 } from "@rbr2/shared";
import {
  copyVector,
  distanceBetween,
  isFiniteVector,
  moveToward,
  nearestWaypoint,
} from "./movement";

const v = (x: number, y = 0, z = 0): Vector3 => ({ x, y, z });

describe("isFiniteVector", () => {
  it("accepts a finite triple and rejects everything else", () => {
    expect(isFiniteVector(v(1, 2, 3))).toBe(true);
    expect(isFiniteVector(v(Number.NaN))).toBe(false);
    expect(isFiniteVector(v(Number.POSITIVE_INFINITY))).toBe(false);
    expect(isFiniteVector(undefined)).toBe(false);
    expect(isFiniteVector(null)).toBe(false);
  });
});

describe("distanceBetween", () => {
  it("is the straight-line distance", () => {
    expect(distanceBetween(v(0, 0, 0), v(3, 0, 4))).toBe(5);
  });

  it("is zero to itself and symmetric", () => {
    expect(distanceBetween(v(7, -2, 1), v(7, -2, 1))).toBe(0);
    expect(distanceBetween(v(-1, 2, -3), v(4, 6, 9))).toBe(distanceBetween(v(4, 6, 9), v(-1, 2, -3)));
  });

  it("counts the vertical term, because the campus has a basement and a roof", () => {
    // Two entities at the same x/z on different floors must not read as adjacent.
    expect(distanceBetween(v(0, 0, 0), v(0, 4, 0))).toBe(4);
    // Twelve metres along the corridor, five up the stairwell: 13, not 12.
    expect(distanceBetween(v(0, 0, 0), v(12, 5, 0))).toBe(13);
  });

  it("answers Infinity rather than NaN when an input is broken", () => {
    expect(distanceBetween(v(Number.NaN, 0, 0), v(1, 0, 0))).toBe(Number.POSITIVE_INFINITY);
    expect(distanceBetween(v(0, 0, 0), { x: 1, y: Number.POSITIVE_INFINITY, z: 0 })).toBe(
      Number.POSITIVE_INFINITY,
    );
  });
});

describe("moveToward", () => {
  it("takes a step of at most the requested length", () => {
    const next = moveToward(v(0, 0, 0), v(10, 0, 0), 2.5);
    expect(next).toEqual({ x: 2.5, y: 0, z: 0 });
  });

  it("lands exactly on the target instead of stopping a hair short", () => {
    // The `return` -> `patrol` handoff tests this distance against a tolerance; an
    // approximation that never equals zero is how an authority gets stuck walking.
    const next = moveToward(v(0, 0, 0), v(1, 0, 0), 5);
    expect(next).toEqual({ x: 1, y: 0, z: 0 });
    expect(distanceBetween(next, v(1, 0, 0))).toBe(0);
  });

  it("never overshoots, even when the step straddles the target", () => {
    const next = moveToward(v(0, 0, 0), v(1, 1, 1), 1.7320508);
    expect(distanceBetween(next, v(1, 1, 1))).toBeLessThan(1e-6);
    expect(Math.abs(next.x)).toBeLessThanOrEqual(1);
  });

  it("returns a copy for a zero-length step and does not alias the input", () => {
    const from = v(2, 3, 4);
    const same = moveToward(from, v(9, 9, 9), 0);
    expect(same).toEqual({ x: 2, y: 3, z: 4 });
    expect(same).not.toBe(from);
    expect(moveToward(from, from, 3)).toEqual({ x: 2, y: 3, z: 4 });
  });

  it("keeps its position when either endpoint is unusable", () => {
    const from = v(1, 2, 3);
    expect(moveToward(from, v(Number.NaN, 0, 0), 5)).toEqual({ x: 1, y: 2, z: 3 });
    expect(moveToward(from, v(5, 5, 5), Number.NaN)).toEqual({ x: 1, y: 2, z: 3 });
    expect(moveToward(from, v(5, 5, 5), -1)).toEqual({ x: 1, y: 2, z: 3 });
    // A broken *current* position has nowhere to keep, so it lands at the origin rather
    // than propagating NaN into every later distance check.
    expect(moveToward(v(Number.NaN, 0, 0), v(4, 0, 0), 1)).toEqual({ x: 0, y: 0, z: 0 });
  });
});

describe("nearestWaypoint", () => {
  const route = [v(0, 0, 0), v(10, 0, 0), v(10, 0, 10), v(0, 0, 10)];

  it("picks the closest entry, not the first or the last", () => {
    expect(nearestWaypoint(route, v(9.5, 0, 9.5))).toBe(2);
    expect(nearestWaypoint(route, v(0.1, 0, 0.1))).toBe(0);
  });

  it("keeps the lower index on a tie so the result is deterministic", () => {
    expect(nearestWaypoint([v(0, 0, 0), v(2, 0, 0)], v(1, 0, 0))).toBe(0);
  });

  it("handles a single-waypoint route", () => {
    expect(nearestWaypoint([v(5, 0, 5)], v(0, 0, 0))).toBe(0);
  });

  it("reports -1 for an empty route", () => {
    expect(nearestWaypoint([], v(0, 0, 0))).toBe(-1);
  });

  it("ignores a broken position instead of returning a guess", () => {
    expect(nearestWaypoint(route, v(Number.NaN, 0, 0))).toBe(-1);
  });
});

describe("copyVector", () => {
  it("clones so callers never share a mutable vector", () => {
    const original = v(1, 2, 3);
    const clone = copyVector(original);
    clone.x = 99;
    expect(original.x).toBe(1);
  });
});
