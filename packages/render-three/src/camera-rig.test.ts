import { describe, expect, it } from "vitest";
import { type PerspectiveCamera, Vector3 } from "three";
import type { CameraState } from "@rbr2/shared";

import {
  applyCameraAspect,
  applyCameraState,
  CAMERA_FAR,
  CAMERA_NEAR,
  createCamera,
  DEFAULT_CAMERA_STATE,
  MIN_CAMERA_HEIGHT,
  orbitPosition,
} from "./camera-rig";

function state(overrides: Partial<CameraState> = {}): CameraState {
  return {
    target: { x: 0, y: 1, z: 0 },
    distance: 6,
    yaw: 0,
    pitch: 0,
    fieldOfViewDeg: 60,
    ...overrides,
  };
}

function lookDirection(camera: PerspectiveCamera): Vector3 {
  camera.updateMatrixWorld(true);
  return camera.getWorldDirection(new Vector3());
}

describe("orbitPosition", () => {
  it("puts the eye behind the target at +Z when yaw is zero", () => {
    // Target above MIN_CAMERA_HEIGHT so the floor clamp is not what is under test.
    const eye = orbitPosition(state({ target: { x: 0, y: 1, z: 0 } }));
    expect(eye.x).toBeCloseTo(0, 6);
    expect(eye.y).toBeCloseTo(1, 6);
    expect(eye.z).toBeCloseTo(6, 6);
  });

  it("swings the eye to +X for a quarter turn of yaw", () => {
    const eye = orbitPosition(state({ target: { x: 0, y: 0, z: 0 }, yaw: Math.PI / 2 }));
    expect(eye.x).toBeCloseTo(6, 6);
    expect(eye.z).toBeCloseTo(0, 4);
  });

  it("lifts the eye above the target for a positive pitch", () => {
    const eye = orbitPosition(state({ target: { x: 0, y: 0, z: 0 }, pitch: Math.PI / 2 }));
    expect(eye.y).toBeCloseTo(6, 6);
    expect(Math.hypot(eye.x, eye.z)).toBeLessThan(1e-6);
  });

  it("offsets by the target position", () => {
    const eye = orbitPosition(state({ target: { x: 3, y: 1, z: -2 } }));
    expect(eye.x).toBeCloseTo(3, 6);
    expect(eye.z).toBeCloseTo(4, 6);
  });

  it("refuses to place the eye under the hallway floor", () => {
    const eye = orbitPosition(state({ target: { x: 0, y: 0, z: 0 }, pitch: -Math.PI / 2 }));
    expect(eye.y).toBe(MIN_CAMERA_HEIGHT);
  });
});

describe("createCamera", () => {
  it("names the camera and takes near/far plus fov from the state", () => {
    const camera = createCamera(state({ fieldOfViewDeg: 72 }));
    expect(camera.name).toBe("rbr2.camera");
    expect(camera.near).toBe(CAMERA_NEAR);
    expect(camera.far).toBe(CAMERA_FAR);
    expect(camera.fov).toBe(72);
  });

  it("starts from the boot default so the adapter never frames through a raw camera", () => {
    const camera = createCamera();
    const eye = orbitPosition(DEFAULT_CAMERA_STATE);
    expect(camera.position.x).toBeCloseTo(eye.x, 6);
    expect(camera.position.y).toBeCloseTo(eye.y, 6);
    expect(camera.position.z).toBeCloseTo(eye.z, 6);
  });
});

describe("applyCameraState", () => {
  it("aims the camera at the target", () => {
    const camera = createCamera(state({ target: { x: 0, y: 1, z: 0 }, pitch: 0 }));
    applyCameraState(camera, state({ target: { x: 0, y: 1, z: 0 } }));
    const direction = lookDirection(camera);
    expect(direction.x).toBeCloseTo(0, 5);
    expect(direction.y).toBeCloseTo(0, 5);
    expect(direction.z).toBeCloseTo(-1, 5);
  });

  it("keeps the horizon level", () => {
    const camera = createCamera(state({ yaw: 0.7 }));
    applyCameraState(camera, state({ yaw: 0.7 }));
    expect(camera.up.y).toBe(1);
  });

  it("updates the projection only when the fov changes", () => {
    const camera = createCamera(state({ fieldOfViewDeg: 60 }));
    applyCameraState(camera, state({ fieldOfViewDeg: 60, target: { x: 5, y: 1, z: 5 } }));
    const matrixAfterMove = camera.projectionMatrix.elements.join(",");
    applyCameraState(camera, state({ fieldOfViewDeg: 75 }));
    expect(camera.fov).toBe(75);
    expect(camera.projectionMatrix.elements.join(",")).not.toBe(matrixAfterMove);
  });

  it("leaves the aspect ratio to resize()", () => {
    const camera = createCamera();
    camera.aspect = 2.5;
    applyCameraState(camera, state());
    expect(camera.aspect).toBe(2.5);
  });
});

describe("applyCameraAspect", () => {
  it("keeps the projection in step with the surface", () => {
    const camera = createCamera();
    applyCameraAspect(camera, 1280, 720);
    expect(camera.aspect).toBeCloseTo(1280 / 720, 6);
  });

  it("ignores a zero or negative surface instead of producing NaN", () => {
    const camera = createCamera();
    applyCameraAspect(camera, 0, 0);
    expect(camera.aspect).toBe(1);
    applyCameraAspect(camera, 100, -1);
    expect(camera.aspect).toBe(1);
  });
});
