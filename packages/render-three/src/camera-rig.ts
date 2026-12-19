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
import {
  isCameraPresetId,
  type CameraCommand,
  type CameraPresetId,
  type CameraState,
} from "@rbr2/shared";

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

/**
 * ── Clamps and presets (ARCH-004, D-726 / D-730) ────────────────────────────────────────────────
 *
 * Before this packet the rig had exactly one limit — {@link MIN_CAMERA_HEIGHT} — because nothing could
 * ask it to move: `setCameraState` was fed a state whose yaw never changed (`docs/ws3/README.md` §2.2).
 * `CameraCommand` is the first caller that can hand the rig an arbitrary delta, so the bounds D-730
 * presupposes ("the wheel changes distance within the preset's clamp"; "the renderer stays policy-free
 * and keeps only the clamps") have to exist here before `PLY-003` has anything to send into them.
 *
 * Two of these numbers are stated rather than derived, so a reviewer can disagree with them:
 *   - pitch stays inside `[-0.15, 1.15]` rad. Positive looks down (see the header), so the upper bound
 *     is ~66° — steep enough to read a room, short of the straight-down view that turns a chase camera
 *     into a map. The lower bound dips just under level; {@link MIN_CAMERA_HEIGHT} still does the real
 *     work of keeping the eye out of the floor.
 *   - distance stays inside `[2.5, 12]` m. `12` keeps the hallway in frame and stays far inside
 *     {@link CAMERA_FAR}; `2.5` clears {@link CAMERA_NEAR} at the closest framing the table offers and
 *     sits above the 0.6 m floor D-729 gives an occlusion-pulled-in arm.
 *
 * `RNDR-004` owns the per-preset clamps D-730 describes, the occlusion pull-in on top of them (D-729),
 * and the `shoulderOffset` / `headHeight` values of the over-shoulder framing (D-726). What lives here
 * is the envelope `zoom` clamps against plus the four framings `CameraPresetId` names — enough for
 * `sendCameraCommand` to be honest, and nothing more.
 */
export const CAMERA_PITCH_MIN = -0.15;
export const CAMERA_PITCH_MAX = 1.15;
export const CAMERA_DISTANCE_MIN = 2.5;
export const CAMERA_DISTANCE_MAX = 12;

/** The framing one preset stands for — the numbers {@link applyCameraCommand} swaps in. */
export interface CameraPresetFrame {
  readonly distance: number;
  readonly pitch: number;
  readonly fieldOfViewDeg: number;
}

/**
 * The four framings D-726 names.
 *
 * `classic` is a transcription, not a choice: it is {@link DEFAULT_CAMERA_STATE}'s distance, pitch and
 * FOV, so "switch to classic" is provably "stay where the boot default put you". The other three rows
 * are provisional ARCH-004 numbers — canon fixes the order of closeness (`close` < `wide`, with
 * `over_shoulder` the shipped default) and nothing finer — and `RNDR-004` is expected to settle them
 * against 06's framing notes. All frozen, because a preset table a command indexes must be
 * unmutatable: a preset the adapter can edit is a second source of camera truth.
 */
export const CAMERA_PRESETS: Readonly<Record<CameraPresetId, CameraPresetFrame>> = Object.freeze({
  over_shoulder: Object.freeze({ distance: 3.6, pitch: 0.12, fieldOfViewDeg: 62 }),
  classic: Object.freeze({ distance: 6, pitch: 0.25, fieldOfViewDeg: 60 }),
  close: Object.freeze({ distance: 3.2, pitch: 0.18, fieldOfViewDeg: 58 }),
  wide: Object.freeze({ distance: 9, pitch: 0.35, fieldOfViewDeg: 66 }),
});

/** Folds a pitch into the rig's range. Assumes a finite input — {@link applyCameraCommand} validates. */
export function clampCameraPitch(pitch: number): number {
  return Math.min(CAMERA_PITCH_MAX, Math.max(CAMERA_PITCH_MIN, pitch));
}

/** Folds a distance into the rig's range. Assumes a finite input — see above. */
export function clampCameraDistance(distance: number): number {
  return Math.min(CAMERA_DISTANCE_MAX, Math.max(CAMERA_DISTANCE_MIN, distance));
}

/**
 * Wraps a yaw into `[-π, π)`.
 *
 * Yaw is an angle, so unlike pitch and distance it has no natural bound: a pointer-lock session that
 * circles the character would otherwise accumulate a float that grows without limit, and once an angle
 * is past ~2^53 rad two more turns stop meaning anything to the arithmetic while still meaning
 * something to the player. The interval is half-open on purpose — `Math.PI` and `-Math.PI` describe the
 * same orientation, so the rig keeps exactly one of them.
 */
export function wrapYaw(yaw: number): number {
  const shifted = (yaw + Math.PI) % (Math.PI * 2);
  return (shifted < 0 ? shifted + Math.PI * 2 : shifted) - Math.PI;
}

/**
 * Applies one {@link CameraCommand} to a rig state and returns the new state.
 *
 * Pure — no Three.js, no canvas, no adapter — which is what makes the two rules this packet exists for
 * testable directly:
 *   1. **Invalid input is dropped, never clamped into place.** A non-finite delta leaves the state
 *      untouched, and so does an unknown preset id. Folding `NaN` or `Infinity` through `Math.min`
 *      would hand back a number that looks legal and buries the caller's bug, and the preset id cannot
 *      be trusted just because the type says `CameraPresetId` — `?cam=<arbitrary string>` arrives from
 *      a URL (D-726).
 *   2. **The rig owns the bounds.** `pitch` and `distance` come back clamped, `yaw` comes back wrapped.
 *
 * There is no roll variant, so there is nothing here that can introduce one (D-731). The optional D-727
 * fields ride through the spread unchanged and only `setPreset` writes one of them (`presetId`):
 * ARCH-004 declares `shoulderOffset`, `headHeight` and `followStiffness` and reads none of them, which
 * is what keeps this packet's smoke result "the scene looks exactly as it did before".
 */
export function applyCameraCommand(state: CameraState, command: CameraCommand): CameraState {
  switch (command.kind) {
    case "yaw": {
      if (!Number.isFinite(command.deltaYaw) || !Number.isFinite(state.yaw)) return state;
      return { ...state, yaw: wrapYaw(state.yaw + command.deltaYaw) };
    }
    case "pitch": {
      if (!Number.isFinite(command.deltaPitch) || !Number.isFinite(state.pitch)) return state;
      return { ...state, pitch: clampCameraPitch(state.pitch + command.deltaPitch) };
    }
    case "zoom": {
      if (!Number.isFinite(command.deltaDistance) || !Number.isFinite(state.distance)) return state;
      return { ...state, distance: clampCameraDistance(state.distance + command.deltaDistance) };
    }
    case "setPreset": {
      if (!isCameraPresetId(command.presetId)) return state;
      const frame = CAMERA_PRESETS[command.presetId];
      return {
        ...state,
        distance: frame.distance,
        pitch: frame.pitch,
        fieldOfViewDeg: frame.fieldOfViewDeg,
        presetId: command.presetId,
      };
    }
  }
}
