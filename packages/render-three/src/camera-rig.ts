/**
 * Third-person chase camera (RNDR-001a).
 *
 * `CameraState` in `@rbr2/shared` is an orbit rig: a world `target`, a `distance`,
 * `yaw`/`pitch` in radians and a vertical FOV. Canon 07 "Camera" describes it as the
 * fixed third-person hybrid, and 09 acceptance requires orbit input to respond — so
 * the mapping from orbit angles to an eye position has to be exact and testable
 * rather than incidental to the render call.
 *
 * Angle convention (documented here because it is the one thing a caller cannot see
 * from the type): `yaw` is measured from +Z toward +X, so yaw 0 puts the camera
 * behind an actor that faces +Z... i.e. the camera sits at +Z and looks back toward
 * the target. `pitch` is elevation above the target: positive looks down at the
 * scene from above, negative looks up from below, and the rig refuses to place the
 * eye under the floor plane (see `MIN_CAMERA_HEIGHT`).
 */

import { PerspectiveCamera } from "three";
import type { CameraState } from "@rbr2/shared";

export const CAMERA_NEAR = 0.1;
export const CAMERA_FAR = 120;

/**
 * The floor of `hallway.main` sits at y = 0 (see `hallway-stub.ts`), so a chase
 * camera that dips below it would look up through the level. Clamping the eye is
 * render-side only — it changes nothing about the simulation.
 */
export const MIN_CAMERA_HEIGHT = 0.25;

/**
 * Camera used before the shell has produced a frame: the ARCH-001 boot default
 * (`apps/web/src/boot.ts` starts Roger mid-hallway with a slightly low orbit), kept
 * here so the adapter is never rendering through an unpositioned camera.
 */
export const DEFAULT_CAMERA_STATE: CameraState = {
  target: { x: 0, y: 1, z: 0 },
  distance: 6,
  yaw: 0,
  pitch: 0.25,
  fieldOfViewDeg: 60,
};

export interface OrbitPosition {
  x: number;
  y: number;
  z: number;
}

/** Eye position for an orbit state, with the floor clamp applied. */
export function orbitPosition(state: CameraState): OrbitPosition {
  const horizontal = state.distance * Math.cos(state.pitch);
  const y = state.target.y + state.distance * Math.sin(state.pitch);
  return {
    x: state.target.x + horizontal * Math.sin(state.yaw),
    y: Math.max(y, MIN_CAMERA_HEIGHT),
    z: state.target.z + horizontal * Math.cos(state.yaw),
  };
}

export function createCamera(state: CameraState = DEFAULT_CAMERA_STATE): PerspectiveCamera {
  const camera = new PerspectiveCamera(state.fieldOfViewDeg, 1, CAMERA_NEAR, CAMERA_FAR);
  camera.name = "rbr2.camera";
  applyCameraState(camera, state);
  return camera;
}

/**
 * Move an existing camera to an orbit state. The aspect ratio is left alone —
 * `resize()` owns it, because it is the only caller that knows the surface size.
 */
export function applyCameraState(camera: PerspectiveCamera, state: CameraState): void {
  const eye = orbitPosition(state);
  camera.position.set(eye.x, eye.y, eye.z);
  camera.up.set(0, 1, 0);
  camera.lookAt(state.target.x, state.target.y, state.target.z);
  if (camera.fov !== state.fieldOfViewDeg) {
    camera.fov = state.fieldOfViewDeg;
    camera.updateProjectionMatrix();
  }
}

/** Keep the projection in step with a canvas resize. */
export function applyCameraAspect(camera: PerspectiveCamera, width: number, height: number): void {
  if (width <= 0 || height <= 0) return;
  camera.aspect = width / height;
  camera.updateProjectionMatrix();
}
