import { describe, expect, it } from "vitest";
import type { QualityTier, RayHit, Vector3 } from "@rbr2/shared";

import {
  cameraTargetFor,
  OCCLUSION_TUNING,
  OcclusionClamp,
  PLAYER_CAMERA_TARGET_OFFSET_Y,
  approachArmScale,
  probeOcclusion,
  type SceneRayFn,
} from "./occlusion";

/**
 * RNDR-004 Deliverable 3: the occlusion clamp. Its contract is that it owns one number — the arm scale —
 * and one rate limit on it, so it is pinned without a scene, a GPU, or a `CameraState`: the ray is a
 * scripted function and the arm is a pair of points.
 */

const TIERS: readonly QualityTier[] = ["low", "medium", "high"];

function vec(x: number, y = 0, z = 0): Vector3 {
  return { x, y, z };
}

function hitAt(distance: number, entityId = "wall"): RayHit {
  return { entityId, distance, point: vec(0, 1.2, -distance), normal: vec(0, 0, 1) };
}

/** A cast that answers one scripted hit, and records what it was asked. */
function scriptedCast(hit: RayHit | null): {
  cast: SceneRayFn;
  asks: { maxDistance: number; dir: Vector3 }[];
} {
  const asks: { maxDistance: number; dir: Vector3 }[] = [];
  return {
    cast: (_origin, dir, maxDistance) => {
      asks.push({ maxDistance, dir });
      return hit;
    },
    asks,
  };
}

const HEAD = vec(0, 1.2, 0);
const EYE_BEHIND = vec(0, 1.2, -8);

describe("cameraTargetFor", () => {
  it("raises the orbit's aim from the capsule base to shoulder height", () => {
    // D-410: `RenderFrame.camera.target` is the player's transform, which is the base of the collider.
    // Aiming there aims at the floor; the raise happens here and nowhere else.
    const target = cameraTargetFor(vec(3, 0, -5));
    expect(target.x).toBe(3);
    expect(target.z).toBe(-5);
    expect(target.y).toBeCloseTo(PLAYER_CAMERA_TARGET_OFFSET_Y, 10);
  });

  it("keeps a raised position raised rather than re-basing it", () => {
    expect(cameraTargetFor(vec(0, 4, 0)).y).toBeCloseTo(4 + PLAYER_CAMERA_TARGET_OFFSET_Y, 10);
  });

  it("answers a usable point for a position that has no usable height", () => {
    // Not "the player is on the ground": the height is currently unknowable, and an aim of NaN would build
    // a NaN eye and draw nothing. The horizontal position is still trustworthy, so it is kept.
    const target = cameraTargetFor(vec(2, Number.NaN, -2));
    expect(target.y).toBe(0);
    expect(target.x).toBe(2);
    expect(target.z).toBe(-2);
  });
});

describe("probeOcclusion", () => {
  it("keeps the full arm when nothing is in the way", () => {
    const probe = probeOcclusion(HEAD, EYE_BEHIND, scriptedCast(null).cast, OCCLUSION_TUNING.high);
    expect(probe.scale).toBe(1);
    expect(probe.hit).toBeNull();
    expect(probe.armLength).toBeCloseTo(8, 10);
  });

  it("shortens the arm to just past the face that is blocking the view", () => {
    const tuning = OCCLUSION_TUNING.high;
    const probe = probeOcclusion(HEAD, EYE_BEHIND, scriptedCast(hitAt(3)).cast, tuning);
    expect(probe.armLength).toBeCloseTo(8, 10);
    expect(probe.scale).toBeCloseTo((3 + tuning.probePadding) / 8, 10);
    expect(probe.hit?.entityId).toBe("wall");
  });

  it("never pulls the eye below the floor the tuning sets", () => {
    // A hit 2 cm from the head must not put the eye 2 cm from the head — that is a camera inside Roger's
    // skull, and it is why the scale is floored rather than being the raw ratio.
    const tuning = OCCLUSION_TUNING.high;
    const probe = probeOcclusion(HEAD, EYE_BEHIND, scriptedCast(hitAt(0.02)).cast, tuning);
    expect(probe.scale * probe.armLength).toBeCloseTo(tuning.minArmMetres, 10);
  });

  it("asks nothing of an arm already at the floor", () => {
    // At that length there is no corridor left to probe, and a yes answer would hold the arm down forever.
    let fired = 0;
    const cast: SceneRayFn = () => {
      fired += 1;
      return hitAt(0.01);
    };
    const probe = probeOcclusion(HEAD, vec(0, 1.2, -0.4), cast, OCCLUSION_TUNING.high);
    expect(fired).toBe(0);
    expect(probe.scale).toBe(1);
    expect(probe.armLength).toBeCloseTo(0.4, 10);
  });

  it("treats a renderer with no scene ray as a clear corridor", () => {
    // D-728's optional-method rule: no ray, no pull-in. Saying so is the documented cost; inventing a
    // proxy for level geometry would be a false positive in the overlay.
    const probe = probeOcclusion(HEAD, EYE_BEHIND, null, OCCLUSION_TUNING.high);
    expect(probe.scale).toBe(1);
    expect(probe.hit).toBeNull();
    expect(probe.armLength).toBeCloseTo(8, 10);
  });

  it("stops the probe short of where the camera wanted to be", () => {
    // Without the padding, "the camera is already inside this wall" and "the wall is in front of the
    // camera" are the same query, and a zoomed-out preset would pin the arm at its floor forever.
    const tuning = OCCLUSION_TUNING.high;
    const { cast, asks } = scriptedCast(hitAt(3));
    probeOcclusion(HEAD, EYE_BEHIND, cast, tuning);
    expect(asks).toHaveLength(1);
    expect(asks[0]?.maxDistance).toBeCloseTo(8 - tuning.probePadding, 10);
    expect(asks[0]?.dir.z).toBeCloseTo(-1, 10);
    expect(asks[0]?.dir.y).toBe(0);
  });

  it("sends a unit direction along a diagonal arm", () => {
    const { cast, asks } = scriptedCast(null);
    probeOcclusion(HEAD, vec(3, 1.2, -4), cast, OCCLUSION_TUNING.high);
    const dir = asks[0]?.dir;
    expect(dir).toBeDefined();
    expect(Math.hypot(dir?.x ?? 0, dir?.y ?? 0, dir?.z ?? 0)).toBeCloseTo(1, 10);
    expect(dir?.x).toBeCloseTo(0.6, 10);
    expect(dir?.z).toBeCloseTo(-0.8, 10);
  });

  it("answers a clear corridor when the padding leaves nothing to probe", () => {
    // Defensive branch: every shipped tier keeps `probePadding` well below `minArmMetres`, so an arm short
    // enough for the padding to swallow is only reachable from a tuning a future preset introduces. Pinned
    // rather than dropped because the guard is what stops a `fps`-style preset firing a negative reach.
    let fired = 0;
    const cast: SceneRayFn = () => {
      fired += 1;
      return hitAt(0.01);
    };
    const synthetic = { ...OCCLUSION_TUNING.low, minArmMetres: 0.1, probePadding: 0.9 };
    const probe = probeOcclusion(HEAD, vec(0, 1.2, -0.8), cast, synthetic);
    expect(fired).toBe(0);
    expect(probe.scale).toBe(1);
    expect(probe.armLength).toBeCloseTo(0.8, 10);
  });

  it("floors the arm at its own scale in every tier", () => {
    // 06 lets tiers trade cost, not legibility: the floor is what the player sees, so every tier keeps the
    // eye out of the head whatever padding cost it accepted.
    for (const tier of TIERS) {
      const tuning = OCCLUSION_TUNING[tier];
      const probe = probeOcclusion(HEAD, EYE_BEHIND, scriptedCast(hitAt(0.01)).cast, tuning);
      expect(probe.scale * probe.armLength).toBeCloseTo(tuning.minArmMetres, 10);
    }
  });
});

describe("approachArmScale", () => {
  it("moves by at most the rate for the elapsed time", () => {
    // 5 scale-units/s over 50 ms is a quarter of the way, not the whole way.
    expect(approachArmScale(1, 0.5, 5, 50, 0.005)).toBeCloseTo(0.75, 10);
  });

  it("crosses the full range within the pull-in time D-1023 names", () => {
    // "Over ~200 ms, not teleport" is a statement about worst case at every distance, which is why the
    // rate is in scale units per second rather than a blend factor.
    const stepMs = 10;
    let scale = 1;
    let frames = 0;
    while (scale > 0 && frames < 100) {
      scale = approachArmScale(scale, 0, OCCLUSION_TUNING.high.pullInScalePerSecond, stepMs, 0.005);
      frames += 1;
    }
    expect(frames * stepMs).toBeLessThanOrEqual(200);
    expect(scale).toBe(0);
  });

  it("lands exactly on the target rather than asymptoting at it", () => {
    expect(approachArmScale(0.4, 0.402, 5, 16.7, 0.005)).toBe(0.402);
  });

  it("answers no movement for elapsed time that cannot be trusted", () => {
    for (const elapsedMs of [0, -20, Number.NaN, Number.POSITIVE_INFINITY]) {
      expect(approachArmScale(0.5, 1, 5, elapsedMs, 0.005)).toBe(0.5);
    }
  });

  it("adopts the target when the current scale is unusable, and holds when the target is", () => {
    expect(approachArmScale(Number.NaN, 0.3, 5, 16.7, 0.005)).toBe(0.3);
    expect(approachArmScale(0.3, Number.NaN, 5, 16.7, 0.005)).toBe(0.3);
  });

  it("always releases more slowly than it pulls in, in every tier", () => {
    // D-434 bans hard cuts both ways, and a flickering occluder (a door, a railing) would otherwise make
    // the camera breathe at the flicker rate. The pull-in rate is the legibility constant and is identical.
    for (const tier of TIERS) {
      const tuning = OCCLUSION_TUNING[tier];
      expect(tuning.releaseScalePerSecond).toBeLessThan(tuning.pullInScalePerSecond);
    }
    const pullIn = TIERS.map((tier) => OCCLUSION_TUNING[tier].pullInScalePerSecond);
    expect(new Set(pullIn).size).toBe(1);
  });
});

describe("OcclusionClamp", () => {
  const FRAME_MS = 16.7;
  const PULLED_IN_SCALE = (3 + OCCLUSION_TUNING.high.probePadding) / 8;

  it("eases the arm in over frames rather than snapping on the first hit", () => {
    // D-1023 / D-434: "pull in over ~200 ms, not teleport". One probe answers a target; the clamp owns the
    // path to it, which is the only reason the same 200 ms holds at 3 m of arm and at 12 m.
    const blocked = scriptedCast(hitAt(3)).cast;
    const clamp = new OcclusionClamp();
    const scales: number[] = [];
    for (let frame = 0; frame < 4; frame += 1) {
      scales.push(clamp.resolve(HEAD, EYE_BEHIND, blocked, FRAME_MS).armScale);
    }
    expect(scales[0]).toBeLessThan(1);
    expect(scales[0]).toBeGreaterThan(0.8);
    for (let frame = 1; frame < scales.length; frame += 1) {
      expect(scales[frame]).toBeLessThan(scales[frame - 1]!);
    }
  });

  it("finishes the pull-in inside D-1023's window", () => {
    const clamp = new OcclusionClamp();
    const blocked = scriptedCast(hitAt(3)).cast;
    let frame = 0;
    let resolution = clamp.resolve(HEAD, EYE_BEHIND, blocked, FRAME_MS);
    while (resolution.armScale > PULLED_IN_SCALE + OCCLUSION_TUNING.high.settleEpsilonScale && frame < 100) {
      frame += 1;
      resolution = clamp.resolve(HEAD, EYE_BEHIND, blocked, FRAME_MS);
    }
    expect((frame + 1) * FRAME_MS).toBeLessThanOrEqual(200);
    expect(resolution.armScale).toBeCloseTo(PULLED_IN_SCALE, 6);
  });

  it("takes longer to let the arm back out than it did to pull it in", () => {
    // The anti-breathing rule. A flickering occluder at equal rates reads as two cameras fighting.
    const blocked = scriptedCast(hitAt(3)).cast;
    const clear = scriptedCast(null).cast;
    const clamp = new OcclusionClamp();

    let inFrames = 0;
    let r = clamp.resolve(HEAD, EYE_BEHIND, blocked, FRAME_MS);
    while (r.armScale > PULLED_IN_SCALE + 0.005 && inFrames < 100) {
      inFrames += 1;
      r = clamp.resolve(HEAD, EYE_BEHIND, blocked, FRAME_MS);
    }

    let outFrames = 0;
    r = clamp.resolve(HEAD, EYE_BEHIND, clear, FRAME_MS);
    while (r.armScale < 1 && outFrames < 200) {
      outFrames += 1;
      r = clamp.resolve(HEAD, EYE_BEHIND, clear, FRAME_MS);
    }
    expect(outFrames).toBeGreaterThan(inFrames);
    expect(r.armScale).toBe(1);
  });

  it("reports what is holding the arm short, which is what the overlay's occlusion segment shows", () => {
    const clamp = new OcclusionClamp();
    const blocked = scriptedCast(hitAt(2, "hallway.main:wall_north")).cast;
    let resolution = clamp.resolve(HEAD, EYE_BEHIND, blocked, FRAME_MS);
    for (let frame = 0; frame < 12; frame += 1) {
      resolution = clamp.resolve(HEAD, EYE_BEHIND, blocked, FRAME_MS);
    }
    expect(resolution.blocked).toBe(true);
    expect(resolution.hitEntityId).toBe("hallway.main:wall_north");
    expect(clamp.blocked).toBe(true);
    expect(clamp.lastHit?.entityId).toBe("hallway.main:wall_north");
  });

  it("puts the shortened eye on the arm, between the target and where the framing wanted the camera", () => {
    // The clamp never moves the orbit's aim or its direction — only how far along the arm the eye sits.
    const clamp = new OcclusionClamp();
    const blocked = scriptedCast(hitAt(3)).cast;
    clamp.resolve(HEAD, EYE_BEHIND, blocked, 1000);
    const resolution = clamp.resolve(HEAD, EYE_BEHIND, blocked, 1000);
    expect(resolution.armScale).toBeCloseTo(PULLED_IN_SCALE, 6);
    expect(resolution.eye.x).toBeCloseTo(0, 10);
    expect(resolution.eye.y).toBeCloseTo(1.2, 10);
    expect(resolution.eye.z).toBeCloseTo(-8 * resolution.armScale, 10);
    expect(Math.abs(resolution.eye.z)).toBeLessThan(8);
  });

  it("drops an inherited pull-in on reset", () => {
    // Respawn and preset changes: an arm still pulled in for a wall the player is no longer near is a lie,
    // and `resolveCamera` calls this on exactly those transitions.
    const clamp = new OcclusionClamp();
    const blocked = scriptedCast(hitAt(1)).cast;
    for (let frame = 0; frame < 20; frame += 1) {
      clamp.resolve(HEAD, EYE_BEHIND, blocked, FRAME_MS);
    }
    expect(clamp.blocked).toBe(true);
    clamp.reset();
    expect(clamp.armScale).toBe(1);
    expect(clamp.blocked).toBe(false);
    expect(clamp.lastHit).toBeNull();
  });

  it("keeps the framing's own eye when the renderer cannot answer for the scene", () => {
    // D-728's documented cost, asserted at the clamp rather than only at the probe: an adapter built
    // without `raycastScene` must draw exactly the framing it was given, not a guess at occlusion.
    const clamp = new OcclusionClamp();
    const resolution = clamp.resolve(HEAD, EYE_BEHIND, null, FRAME_MS);
    expect(resolution.eye).toEqual(EYE_BEHIND);
    expect(resolution.armScale).toBe(1);
    expect(resolution.blocked).toBe(false);
    expect(resolution.hitEntityId).toBeNull();
  });

  it("leaves the eye where the framing put it when there is no arm to shorten", () => {
    // The degenerate arm — a first frame before any target, or an `fps` framing sitting at the floor.
    // Scaling by arm/armLength would divide by zero here, so the eye is passed through.
    const clamp = new OcclusionClamp();
    const resolution = clamp.resolve(HEAD, { ...HEAD }, scriptedCast(hitAt(0.01)).cast, FRAME_MS);
    expect(resolution.eye).toEqual(HEAD);
    expect(resolution.blocked).toBe(false);
  });

  it("rests the arm on its floor for an occluder that never clears", () => {
    // A player standing with his back to a wall: the camera parks at `minArmMetres` and stays there rather
    // than oscillating, and `blocked` reports true for the whole period.
    const clamp = new OcclusionClamp();
    const blocked = scriptedCast(hitAt(0.01)).cast;
    let resolution = clamp.resolve(HEAD, EYE_BEHIND, blocked, FRAME_MS);
    for (let frame = 0; frame < 40; frame += 1) {
      resolution = clamp.resolve(HEAD, EYE_BEHIND, blocked, FRAME_MS);
    }
    const armFromTarget = Math.hypot(
      resolution.eye.x - HEAD.x,
      resolution.eye.y - HEAD.y,
      resolution.eye.z - HEAD.z,
    );
    expect(armFromTarget).toBeCloseTo(OCCLUSION_TUNING.high.minArmMetres, 6);
    expect(clamp.blocked).toBe(true);
  });
});



