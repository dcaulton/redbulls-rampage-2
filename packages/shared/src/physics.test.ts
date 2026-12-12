/**
 * The physics contract's value-level helpers. The interfaces themselves are
 * verified by the mock adapter in packages/testing (integration project); what
 * lives here are the constants and geometry predicates game-core reasons about
 * directly, so their numbers are canon and must not shift silently.
 */
import { describe, expect, it } from "vitest";
import {
  DEFAULT_FIXED_STEP_HZ,
  DEFAULT_GRAVITY,
  aabbOverlaps,
  identityQuaternion,
  type AABB,
  type Vector3,
} from "./index";

const box = (min: Vector3, max: Vector3): AABB => ({ min, max });
const unit = box({ x: 0, y: 0, z: 0 }, { x: 1, y: 1, z: 1 });

describe("aabbOverlaps", () => {
  it("reports a box as overlapping itself", () => {
    expect(aabbOverlaps(unit, unit)).toBe(true);
  });

  it("reports disjoint boxes as non-overlapping on each axis", () => {
    expect(aabbOverlaps(unit, box({ x: 5, y: 0, z: 0 }, { x: 6, y: 1, z: 1 }))).toBe(false);
    expect(aabbOverlaps(unit, box({ x: 0, y: 5, z: 0 }, { x: 1, y: 6, z: 1 }))).toBe(false);
    expect(aabbOverlaps(unit, box({ x: 0, y: 0, z: 5 }, { x: 1, y: 1, z: 6 }))).toBe(false);
  });

  it("treats touching faces as overlapping", () => {
    // Broadphase queries lean on this being inclusive: a character resting on a
    // floor must still hit its trigger, so boundary contact is a hit, not a miss.
    expect(aabbOverlaps(unit, box({ x: 1, y: 0, z: 0 }, { x: 2, y: 1, z: 1 }))).toBe(true);
  });

  it("contains fully nested boxes", () => {
    const big = box({ x: -5, y: -5, z: -5 }, { x: 5, y: 5, z: 5 });
    expect(aabbOverlaps(big, unit)).toBe(true);
    expect(aabbOverlaps(unit, big)).toBe(true);
  });
});

describe("physics defaults", () => {
  it("pins the arcade gravity and 60 Hz fixed step from the canon", () => {
    expect(DEFAULT_FIXED_STEP_HZ).toBe(60);
    expect(DEFAULT_GRAVITY).toEqual({ x: 0, y: -24, z: 0 });
  });

  it("freezes the shared defaults so no package can mutate them for everyone", () => {
    expect(Object.isFrozen(DEFAULT_GRAVITY)).toBe(true);
  });
});

describe("identityQuaternion", () => {
  it("returns a normalised identity rotation", () => {
    const q = identityQuaternion();
    expect(q).toEqual({ x: 0, y: 0, z: 0, w: 1 });
    // Fresh object per call: callers stash these in transforms.
    expect(identityQuaternion()).not.toBe(q);
  });
});
