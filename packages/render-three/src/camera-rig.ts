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
  CAMERA_PRESET_IDS,
  isCameraPresetId,
  type CameraCommand,
  type CameraPresetId,
  type CameraState,
  type QualityTier,
  type Vector3,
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

/**
 * The framing everything falls back to: D-726 ships `over_shoulder`, and it is the row a save file, a dev
 * flag or a `cameraFrameFor` call defaults to when the name handed in is not one of the four.
 *
 * The name lives here rather than in `@rbr2/shared` because nothing in the contract picks a default — the
 * shared union is the four names, and "which one boots" is presentation, which this package owns.
 */
export const DEFAULT_CAMERA_PRESET_ID: CameraPresetId = "over_shoulder";

/** Folds a pitch into the rig's range. Assumes a finite input — {@link applyCameraCommand} validates. */
export function clampCameraPitch(pitch: number): number {
  return Math.min(CAMERA_PITCH_MAX, Math.max(CAMERA_PITCH_MIN, pitch));
}

/** Folds a distance into the rig's range. Assumes a finite input — see above. */
export function clampCameraDistance(distance: number): number {
  return Math.min(CAMERA_DISTANCE_MAX, Math.max(CAMERA_DISTANCE_MIN, distance));
}

/**
 * Builds the {@link CameraState} a shell puts in {@link RenderFrame.camera} when the rig owns the framing.
 *
 * RNDR-004 Deliverable 7 exists because {@link ThreeRenderer.setCameraState} needs a complete `CameraState`
 * and there was no way to build one without a shell holding camera numbers. `apps/web` previously kept its
 * own {@code DEFAULT_CHASE_CAMERA} literal and re-derived a full framing every frame, so the shell and the
 * rig were two sources of truth and the frame always won. This is the only place the preset numbers are
 * assembled into a state for a shell, which is what lets that literal be deleted rather than moved.
 *
 * The framing comes from {@link CAMERA_PRESETS}; the target is the caller's player position. Under the
 * resolved modes that matter here (`"shell"`, or `"auto"` after a claim) the rig reads only the target off
 * this state and ignores the angles — so a shell that keeps sending it cannot undo a player's orbit, and a
 * shell that never claims framing still gets the preset it asked for.
 *
 * An unknown `presetId` falls back to `over_shoulder`, D-1006's default-on-unparseable, and says so through
 * `warn` when given one. A preset name is authored by a human (a save file, a dev flag), so unlike every
 * other preset lookup in this package it cannot assume it was validated.
 */
export function cameraFrameFor(
  target: Vector3,
  presetId: CameraPresetId | string,
  warn: (message: string) => void = () => {},
): CameraState {
  const known = isCameraPresetId(presetId);
  if (!known) {
    warn(
      `cameraFrameFor: "${String(presetId)}" is not a camera preset ` +
        `(${CAMERA_PRESET_IDS.join(", ")}); framing at ${DEFAULT_CAMERA_PRESET_ID}.`,
    );
  }
  const frame = known ? CAMERA_PRESETS[presetId] : CAMERA_PRESETS[DEFAULT_CAMERA_PRESET_ID];
  return {
    target: { x: target.x, y: target.y, z: target.z },
    yaw: DEFAULT_CAMERA_STATE.yaw,
    pitch: clampCameraPitch(frame.pitch),
    distance: clampCameraDistance(frame.distance),
    fieldOfViewDeg: frame.fieldOfViewDeg,
    presetId: known ? presetId : DEFAULT_CAMERA_PRESET_ID,
  };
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


/* ── RNDR-004: follow modes and whose turn it is to express framing ───────────────────────────── */

/**
 * How the rig treats the target it is handed.
 *
 * D-432 wants the camera to lag; D-434 wants the pull-in eased; 06 wants tiers that differ in cost. A
 * follow mode is the dial that reconciles them: the spring is the shipped answer, `rigid` is the same
 * pipeline with the lag switched off, and `off` is the pre-RNDR-004 camera — the orbit bolted to the
 * authoritative position, which is still a legitimate framing for a shot that wants it.
 */
export type CameraFollowMode = "spring" | "rigid" | "off";

/** Every follow mode, in the order the debug overlay lists them. */
export const CAMERA_FOLLOW_MODES: readonly CameraFollowMode[] = ["spring", "rigid", "off"];

/**
 * The follow mode a quality tier runs.
 *
 * All three tiers spring. The alternative — dropping to `rigid` on `low` to save the spring's arithmetic —
 * was considered and rejected: 06 lets a tier give ground on cost, and the spring is a handful of floating
 * operations per frame, which is not a cost worth spending a legibility feature on. The mode stays a
 * per-tier dial because `RNDR-005` (characters riding the rig) and any future cutscene lock need the dial
 * to exist, not because today's tiers differ.
 */
export const CAMERA_FOLLOW_MODE_BY_TIER: Record<QualityTier, CameraFollowMode> = {
  low: "spring",
  medium: "spring",
  high: "spring",
};

/** The follow mode a tier runs. Unknown tiers spring — the same fallback posture as {@link CAMERA_FOV_BY_TIER}. */
export function cameraFollowModeFor(tier: QualityTier): CameraFollowMode {
  return CAMERA_FOLLOW_MODE_BY_TIER[tier] ?? "spring";
}

/**
 * Whose turn it is to express camera framing (D-730, RNDR-004 Deliverable 1).
 *
 * The three values are the three answers a composition root can give when asked who moves the camera, and
 * the whole point of naming them is that "both of them, and whoever wrote last wins" stops being an
 * available answer:
 *
 *  - `"auto"` — the constructor default, and the split `RNDR-004` Deliverable 2 asks for: until the first
 *    framing input (a {@link CameraCommand}, a `setPreset`, or an {@link ThreeRendererOptions.initialCameraFraming}
 *    resolved from `?cam=` / the save), a frame's whole state wins exactly as it did pre-RNDR-004; after
 *    it, the mode becomes `"shell"` and frames carry the target alone. One default therefore satisfies both
 *    halves of the packet's ownership test: `apps/character-designer`'s turntable, which drives the camera
 *    purely through `CameraState` and never sends a command, is untouched, and `PLY-003`'s orbit survives
 *    the frames that follow it.
 *  - `"shell"` — `"auto"` after the framing has been claimed, spelled out: the app owns framing and sends
 *    it as {@link CameraCommand}s; a `RenderFrame` carries the authoritative *target* and no opinion about
 *    distance, yaw, pitch or fov. This is the mode D-730 says the renderer owns.
 *  - `"renderer"` — the shipped pre-RNDR-004 mode, pinned open for a caller that wants it forever: a
 *    frame's whole state wins, per frame, and a command lasts until the next frame arrives.
 *  - `"none"` — the rig applies nothing. It records the target it was given so the camera read-back stays
 *    honest, and leaves the camera exactly where it is; for a caller that drives the position itself.
 *
 * `"both, and whoever wrote last wins"` is deliberately absent — that is the state of the tree before this
 * packet, and D-730's whole complaint.
 */
export type CameraAuthority = "auto" | "shell" | "renderer" | "none";

/** The authority a {@link CameraAuthority} resolves to once the ambiguity of `"auto"` is settled. */
export type ResolvedCameraAuthority = Exclude<CameraAuthority, "auto">;

/** How much of {@link CameraRigSnapshot.history} is carried. */
export const CAMERA_SNAPSHOT_HISTORY_LIMIT = 8;

/**
 * What the rig did for one frame, for the debug overlay's camera segment (`02_UI_UX.md` "Debug overlay").
 *
 * This is the read side of "the renderer is the sole owner of camera state" (D-730). Ownership is only
 * debuggable if the owner says what it honoured: {@link CameraRigSnapshot.targetSource} distinguishes "the
 * spring followed the player" from "the spring refused to follow, so this is where the camera already was"
 * — the difference between a working camera and one that has quietly stopped updating. That is the same
 * class of question D-726 answered for the *yaw* ("did the camera drive it, the character, or the frame?"),
 * and this snapshot is deliberately shaped like that answer.
 *
 * It is deliberately `Vector3`/`CameraState` rather than Three's own types, for the reason
 * {@link applyCameraEye} has to be exported at all: the overlay lives in `apps/web`, and 07's dependency
 * rule will not let it import `three`.
 */
export interface CameraRigSnapshot {
  /** The state the rig last put on the camera — the same value `getCameraState` answers. */
  readonly state: CameraState;
  /** The follow mode in force for this adapter's tier. */
  readonly followMode: CameraFollowMode;
  /** The follow mode actually used this frame — `rigid` when a discontinuity blocked the spring. */
  readonly followModeApplied: CameraFollowMode;
  /** Whose framing the rig honoured for this frame. */
  readonly authority: CameraAuthority;
  /** What the rig aimed at: the spring's focus, or the authoritative target when the spring is not engaged. */
  readonly targetSource: "follow-spring" | "authoritative-target";
  /** Metres the camera's focus is lagging the player by; 0 when the spring is off or not engaged. */
  readonly followLagMetres: number;
  /** Elapsed real time the rig eased by, in ms; 0 outside the frame loop. */
  readonly elapsedMs: number;
  /** Whether the occlusion clamp currently holds the arm short. */
  readonly occlusionBlocked: boolean;
  /** What the arm is resting on, when it is. */
  readonly occlusionHitEntityId: string | null;
  /** The arm scale the occlusion clamp settled on — 1 when the view is unobstructed. */
  readonly occlusionArmScale: number;
  /** Recent camera state changes, newest last, windowed to {@link CAMERA_SNAPSHOT_HISTORY_LIMIT}. */
  readonly history: readonly CameraState[];
}

/**
 * Places a camera at a resolved eye looking at a resolved focus, applying the state's lens.
 *
 * The sibling of {@link applyCameraState} for a rig that has already done its own work: RNDR-004 derives
 * an eye (`orbitPosition` of a state whose `target` is the head-height focus, then the occlusion pull-in)
 * and a focus (the follow spring) that are no longer the state's own `target`, so the state can no longer
 * be handed over whole. The lens half mirrors {@link applyCameraState} exactly — same `fieldOfViewDeg`,
 * same only-reproject-when-it-changed test — because `near`/`far` belong to {@link createCamera} and a
 * second copy of that decision would be a second answer to "what does a chase lens cost".
 *
 * The floor clamp is already inside {@link orbitPosition}; a caller that resolves its own eye has to
 * clamp it itself, which is why this function does not do it quietly a second time.
 */
export function applyCameraEye(
  camera: PerspectiveCamera,
  eye: Vector3,
  focus: Vector3,
  state: CameraState,
): void {
  camera.position.set(eye.x, eye.y, eye.z);
  camera.up.set(0, 1, 0);
  camera.lookAt(focus.x, focus.y, focus.z);
  if (camera.fov !== state.fieldOfViewDeg) {
    camera.fov = state.fieldOfViewDeg;
    camera.updateProjectionMatrix();
  }
}

