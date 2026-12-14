import { describe, expect, it } from "vitest";
import type { Quaternion, Transform } from "@rbr2/shared";

import { clamp01, frameTick, lerpTransform, PoseBuffer, slerpQuaternion } from "./pose-buffer";

const NO_ROT: Quaternion = { x: 0, y: 0, z: 0, w: 1 };
/** 90° about +Y. */
const QUARTER_TURN: Quaternion = { x: 0, y: Math.SQRT1_2, z: 0, w: Math.SQRT1_2 };
/** The same 90° rotation, antipodal representative. */
const QUARTER_TURN_FLIPPED: Quaternion = { x: 0, y: -Math.SQRT1_2, z: 0, w: -Math.SQRT1_2 };

const ROGER = "entity.roger";

function at(x: number, rotation: Quaternion = NO_ROT): Transform {
  return { position: { x, y: 0, z: 0 }, rotation };
}

describe("clamp01", () => {
  it("treats NaN as 0 so a bad alpha cannot poison a transform", () => {
    expect(clamp01(Number.NaN)).toBe(0);
    expect(clamp01(-0.5)).toBe(0);
    expect(clamp01(1.5)).toBe(1);
    expect(clamp01(0.25)).toBe(0.25);
  });
});

describe("frameTick", () => {
  it("reads RenderFrame alpha as the span between tick-1 and tick", () => {
    expect(frameTick(10, 0)).toBe(9);
    expect(frameTick(10, 0.5)).toBe(9.5);
    expect(frameTick(10, 0.999)).toBeCloseTo(9.999, 6);
  });

  it("clamps an out-of-range alpha instead of running ahead of the sim", () => {
    expect(frameTick(10, 1)).toBe(10);
    expect(frameTick(10, -1)).toBe(9);
  });
});

describe("slerpQuaternion", () => {
  it("endpoints land on the inputs", () => {
    expect(slerpQuaternion(NO_ROT, QUARTER_TURN, 0)).toEqual(NO_ROT);
    const end = slerpQuaternion(NO_ROT, QUARTER_TURN, 1);
    expect(end.y).toBeCloseTo(QUARTER_TURN.y, 6);
    expect(end.w).toBeCloseTo(QUARTER_TURN.w, 6);
  });

  it("halves a quarter turn into a 45 degree yaw", () => {
    const mid = slerpQuaternion(NO_ROT, QUARTER_TURN, 0.5);
    expect(mid.y).toBeCloseTo(Math.sin(Math.PI / 8), 5);
    expect(mid.w).toBeCloseTo(Math.cos(Math.PI / 8), 5);
    expect(Math.hypot(mid.x, mid.y, mid.z, mid.w)).toBeCloseTo(1, 6);
  });

  it("takes the short arc when the far quaternion is negated", () => {
    const mid = slerpQuaternion(NO_ROT, QUARTER_TURN_FLIPPED, 0.5);
    const direct = slerpQuaternion(NO_ROT, QUARTER_TURN, 0.5);
    // Antipodal inputs must not send the interpolation the long way round.
    expect(Math.abs(mid.y)).toBeCloseTo(Math.abs(direct.y), 5);
    expect(Math.abs(mid.w)).toBeCloseTo(Math.abs(direct.w), 5);
  });

  it("keeps a valid rotation when both inputs are identical", () => {
    const out = slerpQuaternion(QUARTER_TURN, QUARTER_TURN, 0.37);
    expect(Math.hypot(out.x, out.y, out.z, out.w)).toBeCloseTo(1, 6);
    expect(out.y).toBeCloseTo(QUARTER_TURN.y, 6);
  });
});

describe("lerpTransform", () => {
  it("interpolates position and rotation together, clamping t", () => {
    const moved = lerpTransform(at(0), at(10, QUARTER_TURN), 0.25);
    expect(moved.position.x).toBeCloseTo(2.5, 6);
    expect(Math.hypot(moved.rotation.x, moved.rotation.y, moved.rotation.z, moved.rotation.w)).toBeCloseTo(1, 6);
    expect(lerpTransform(at(0), at(10), 5).position.x).toBe(10);
    expect(lerpTransform(at(0), at(10), -5).position.x).toBe(0);
  });
});

describe("PoseBuffer", () => {
  it("seeds previous and current on first sighting so nothing slides in from the origin", () => {
    const buffer = new PoseBuffer();
    buffer.record(ROGER, at(4), 7);
    expect(buffer.size).toBe(1);
    expect(buffer.has(ROGER)).toBe(true);
    expect(buffer.sample(ROGER, 7, 0)?.position.x).toBe(4);
    expect(buffer.sample(ROGER, 7, 0.9)?.position.x).toBe(4);
    // A frame before the first sighting clamps rather than easing out of the world origin.
    expect(buffer.sample(ROGER, 1, 0)?.position.x).toBe(4);
  });

  it("returns undefined for an entity it has never seen", () => {
    expect(new PoseBuffer().sample("entity.unknown", 3, 0.5)).toBeUndefined();
  });

  it("replaces the current transform in place on a same-tick restyle", () => {
    const buffer = new PoseBuffer();
    buffer.record(ROGER, at(0), 5);
    // A colour/label re-send inside tick 5 is not motion: it draws where the entity
    // already is instead of sliding from the older transform.
    buffer.record(ROGER, at(2), 5);
    expect(buffer.sample(ROGER, 5, 0)?.position.x).toBe(2);
    expect(buffer.sample(ROGER, 5, 0.9)?.position.x).toBe(2);

    // The restyled transform is the one the next tick interpolates from. Had the
    // re-send been recorded as a pose of its own, the span would be shorter and the
    // entity would appear to move half as fast.
    buffer.record(ROGER, at(6), 6);
    expect(buffer.sample(ROGER, 6, 0)?.position.x).toBe(2);
    expect(buffer.sample(ROGER, 6, 0.5)?.position.x).toBeCloseTo(4, 6);
  });

  it("shifts previous/current when a later tick arrives", () => {
    const buffer = new PoseBuffer();
    buffer.record(ROGER, at(0), 0);
    buffer.record(ROGER, at(10), 1);
    expect(buffer.sample(ROGER, 1, 0)?.position.x).toBe(0);
    expect(buffer.sample(ROGER, 1, 0.25)?.position.x).toBeCloseTo(2.5, 6);
    expect(buffer.sample(ROGER, 1, 0.999)?.position.x).toBeCloseTo(9.99, 3);
  });

  it("ignores stale records from an earlier tick", () => {
    const buffer = new PoseBuffer();
    buffer.record(ROGER, at(0), 10);
    buffer.record(ROGER, at(99), 4);
    expect(buffer.sample(ROGER, 10, 0)?.position.x).toBe(0);
  });

  it("clamps at the far end rather than extrapolating gameplay-visible motion", () => {
    const buffer = new PoseBuffer();
    buffer.record(ROGER, at(0), 0);
    buffer.record(ROGER, at(10), 1);
    // tick 2 alpha 0 sits one whole frame past the last known transform.
    expect(buffer.sample(ROGER, 2, 0)?.position.x).toBe(10);
    expect(buffer.sample(ROGER, 60, 0.5)?.position.x).toBe(10);
  });

  it("interpolates across a multi-tick span, so a rarely-updated entity still moves", () => {
    const buffer = new PoseBuffer();
    buffer.record(ROGER, at(0), 0);
    buffer.record(ROGER, at(100), 10);
    expect(buffer.sample(ROGER, 5, 0.5)?.position.x).toBeCloseTo(45, 6);
  });

  it("drops records on forget and clear", () => {
    const buffer = new PoseBuffer();
    buffer.record(ROGER, at(1), 0);
    buffer.forget(ROGER);
    expect(buffer.has(ROGER)).toBe(false);
    expect(buffer.size).toBe(0);

    buffer.record("entity.a", at(1), 0);
    buffer.record("entity.b", at(2), 0);
    buffer.clear();
    expect(buffer.size).toBe(0);
  });
});
