import { describe, expect, it } from "vitest";
import type { CameraCommand, RayHit } from "@rbr2/shared";
import { MockRenderer } from "./mock-renderer";

/**
 * `ARCH-004` / D-728: the double's camera surface is a tape recorder, not a rig.
 *
 * The packet's acceptance line for `packages/testing` is one sentence — "`MockRenderer.cameraCommands`
 * records in send order" — and it is short because the fake's whole job is to be readable by the test
 * that owns the policy. `PLY-003` asserts "drag sends `yaw`/`pitch`, the wheel sends `zoom`, nothing
 * else sends anything", and `RNDR-004`'s occlusion tests need a double that can say both "there is a
 * wall at 0.8 m" and "this renderer cannot ray at all" (D-728 makes the second one a reportable state,
 * not a bug). Both readings only work if the double refuses to interpret what it is handed.
 */

const WALL: RayHit = {
  entityId: "hallway.wall.north",
  point: { x: 0, y: 1.6, z: 2 },
  normal: { x: 0, y: 0, z: -1 },
  distance: 0.8,
};

describe("MockRenderer camera command tape", () => {
  it("records commands in send order and interprets none of them", () => {
    const renderer = new MockRenderer();
    const sent: CameraCommand[] = [
      { kind: "yaw", deltaYaw: 0.25 },
      { kind: "pitch", deltaPitch: -0.25 },
      { kind: "zoom", deltaDistance: 1.5 },
      { kind: "zoom", deltaDistance: 1.5 },
      { kind: "setPreset", presetId: "over_shoulder" },
    ];
    for (const command of sent) renderer.sendCameraCommand(command);

    // Verbatim, repeats included: a test that cannot see the second wheel tick cannot assert that the
    // wheel was the only thing that produced it.
    expect(renderer.cameraCommands).toEqual(sent);
  });

  it("keeps a command out of the camera-state record", () => {
    const renderer = new MockRenderer();
    renderer.sendCameraCommand({ kind: "yaw", deltaYaw: 0.5 });
    // The double has no rig, so a command must not conjure a `CameraState` — `stats.cameraUpdates`
    // counts `setCameraState` calls only, which is what the boot-seam assertions read.
    expect(renderer.stats.cameraUpdates).toBe(0);
    expect(renderer.stats.lastCamera).toBeUndefined();
  });

  it("records the two camera channels separately, in their own order", () => {
    const renderer = new MockRenderer();
    const frame = { tick: 1, alpha: 0, camera: { target: { x: 0, y: 1, z: 0 }, distance: 6, yaw: 0, pitch: -0.25, fieldOfViewDeg: 60 } };
    renderer.update(frame);
    renderer.sendCameraCommand({ kind: "zoom", deltaDistance: -1 });
    renderer.setCameraState(frame.camera);
    expect(renderer.cameraCommands).toEqual([{ kind: "zoom", deltaDistance: -1 }]);
    expect(renderer.stats.cameraUpdates).toBe(1);
    expect(renderer.stats.lastCamera).toBe(frame.camera);
  });
});

describe("MockRenderer scene ray", () => {
  it("answers null — \"no occlusion\" — unless a test stages a hit", () => {
    const renderer = new MockRenderer();
    // D-728's default is the reportable one: an answer of `null` here means "nothing between the eye and
    // the pull distance", and the double must not invent a wall to make a test pass.
    expect(
      renderer.raycastScene({ x: 0, y: 1.6, z: 0 }, { x: 0, y: 0, z: 1 }, 1.2),
    ).toBeNull();
  });

  it("records the question, and keeps an absent filter absent", () => {
    const renderer = new MockRenderer();
    renderer.raycastScene({ x: 0, y: 1.6, z: 0 }, { x: 0, y: 0, z: 1 }, 1.2);
    // `toStrictEqual`, not `toEqual`: `{ filter: undefined }` and no filter at all are two different
    // records, and a test reading "the caller filtered nothing" should not have to know which one the
    // double stored.
    expect(renderer.calls.sceneQueries).toStrictEqual([
      {
        origin: { x: 0, y: 1.6, z: 0 },
        dir: { x: 0, y: 0, z: 1 },
        maxDistance: 1.2,
      },
    ]);
  });

  it("records a filter alongside the ray when the caller passed one", () => {
    const renderer = new MockRenderer();
    renderer.raycastScene({ x: 0, y: 1.6, z: 0 }, { x: 1, y: 0, z: 0 }, 0.9, {
      excludeEntityIds: ["entity.player"],
    });
    expect(renderer.calls.sceneQueries[0]).toEqual({
      origin: { x: 0, y: 1.6, z: 0 },
      dir: { x: 1, y: 0, z: 0 },
      maxDistance: 0.9,
      filter: { excludeEntityIds: ["entity.player"] },
    });
  });

  it("answers with the staged wall until the test clears it", () => {
    const renderer = new MockRenderer();
    renderer.sceneRayHit = WALL;
    expect(renderer.raycastScene({ x: 0, y: 1.6, z: 0 }, { x: 0, y: 0, z: 1 }, 1.2)).toEqual(WALL);
    // One staged answer per call, and the same answer every call — the point is to hold occlusion still
    // while `RNDR-004` proves its pull-in distance, not to simulate a moving world.
    expect(renderer.raycastScene({ x: 0, y: 1.6, z: 0 }, { x: 0, y: 0, z: 1 }, 1.2)).toEqual(WALL);
    expect(renderer.calls.sceneQueries).toHaveLength(2);
    renderer.sceneRayHit = null;
    expect(renderer.raycastScene({ x: 0, y: 1.6, z: 0 }, { x: 0, y: 0, z: 1 }, 1.2)).toBeNull();
  });

  it("still answers after dispose, because a query is not a draw call", () => {
    // `update`/`render`/`createOrUpdateEntity` guard themselves; the camera pair does not, matching
    // `setCameraState`. A torn-down frame that asks one last occlusion question must not fail the test
    // that was watching the frame.
    const renderer = new MockRenderer();
    renderer.sceneRayHit = WALL;
    renderer.dispose();
    expect(renderer.raycastScene({ x: 0, y: 1.6, z: 0 }, { x: 0, y: 0, z: 1 }, 1.2)).toEqual(WALL);
    expect(() => renderer.sendCameraCommand({ kind: "yaw", deltaYaw: 0.1 })).not.toThrow();
  });
});
