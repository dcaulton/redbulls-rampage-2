/**
 * The camera state history — the thing that makes a camera command survive the next frame.
 *
 * RNDR-001a and ARCH-004 together left the adapter with two writes to one slot: `update`/`render` took
 * `RenderFrame.camera` as authoritative, and `sendCameraCommand` mutated the same slot between frames.
 * The last writer won, per frame, which in the shipped app meant every orbit and zoom was overwritten
 * about sixteen milliseconds later by `boot.ts` re-deriving the state from the player transform. That is
 * D-730's two-sources-of-truth failure, and it is what RNDR-004 exists to close.
 *
 * The fix is not "pick a winner". A chase camera needs *both* inputs every frame: the target comes from
 * the authoritative sim, the framing comes from what the player did to the rig. So each input arrives at
 * its own door and the history joins them:
 *
 *   - {@link CameraStateHistory.fromFrame} is the sim's door — `target` and, for a renderer with no rig
 *     of its own, the whole state.
 *   - {@link CameraStateHistory.applyCommand} is the player's door — the deltas and preset changes a rig
 *     has already clamped.
 *
 * The join is field-wise and *stale-tolerant*: a frame carries the target it wants and no framing
 * opinion, and the framing holds. That tolerance is what lets `boot.ts` push a target-only frame, which
 * is the split the shared `RenderFrame.camera` note asks for and neither packet had the other half of.
 */

import type { CameraCommand, CameraState, Vector3 } from "@rbr2/shared";
import { isCameraPresetId } from "@rbr2/shared";
import { CAMERA_PRESETS, DEFAULT_CAMERA_STATE, applyCameraCommand, wrapYaw } from "./camera-rig";

/** An intentional change to the camera, before it is applied to a state. */
export type CameraEdit =
  | { readonly kind: "target"; readonly target: Vector3 }
  | { readonly kind: "command"; readonly command: CameraCommand }
  | { readonly kind: "frame-state"; readonly state: CameraState };

/**
 * The one edit a frame is allowed to make once the rig owns the framing.
 *
 * Named rather than left as a branch of {@link CameraEdit} because callers outside this file take a
 * frame's contribution through {@link targetEditOf} and must not be handed the union they cannot honour.
 */
export type TargetEdit = Extract<CameraEdit, { readonly kind: "target" }>;

/** One entry of {@link CameraStateHistory}. */
export interface CameraHistoryEntry {
  /** Where this entered the history, for the snapshot and for a developer reading it. */
  readonly source: "frame" | "command";
  readonly kind: CameraEdit["kind"];
  /** The state as it stood once this change was applied. */
  readonly state: CameraState;
}

/** What {@link CameraStateHistory.duplicates} reports. */
export interface DuplicatePresetCommand {
  /** The preset id a `setPreset` repeats. */
  readonly presetId: string;
  /** What the repeat is framed as, so the caller's log line says something useful. */
  readonly framedAs:
    | "chase default"
    | "the saved preference"
    | "a ?cam= override"
    | "a camera command";
}

/** How many entries each of the history's logs keeps. Beyond it the list is a window, not a transcript. */
export const CAMERA_HISTORY_LIMIT = 32;

/** The `pitch` half of `?cam=pitch:<radians>`, which names an angle rather than a preset. */
const PITCH_PREFIX = "pitch:";

/** The distance bounds a framing request is clamped to — the same envelope the rig clamps to. */
const CAMERA_DISTANCE_BOUNDS = { min: 0.5, max: 40 } as const;

/** The history's answer when it has nothing to answer with: the shipped rig, framing the origin. */
export function fallbackCameraState(): CameraState {
  return { ...DEFAULT_CAMERA_STATE, target: { x: 0, y: 0, z: 0 } };
}

/**
 * The target a frame contributes, or `null` for "this frame carries no usable target".
 *
 * `null` is not the same as the origin. A `NaN` in a position comes from a bug elsewhere and must not be
 * allowed to move the camera's focus — the eye would then be built from `NaN` and the frame would draw
 * nothing, with the cause three layers away. A frame whose target is unusable therefore contributes
 * nothing and the camera keeps focusing where it was.
 */
export function targetEditOf(state: CameraState): TargetEdit | null {
  const target = state.target;
  if (
    target === null ||
    typeof target !== "object" ||
    !Number.isFinite(target.x) ||
    !Number.isFinite(target.y) ||
    !Number.isFinite(target.z)
  ) {
    return null;
  }
  return { kind: "target", target: { x: target.x, y: target.y, z: target.z } };
}

function clampFinite(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

/**
 * The framing the game comes up with, before the player or the sim have said anything.
 *
 * This is the seam RNDR-004's `?cam=` flag and `settings.cameraPreset` feed through: boot resolves the
 * two in priority order — `?cam=` wins, then the save, then the rig's shipped default (docs/packets/
 * RNDR-004.md Boundary 6) — and hands the adapter the winner once, at construction. The adapter's own
 * default stays {@link DEFAULT_CAMERA_STATE}, because a bare `new ThreeRenderer()` in a test has no save
 * to consult.
 */
export interface CameraInitialFraming {
  /** The preset to come up framed as. */
  readonly presetId: string;
  /** Overrides the preset's `fieldOfViewDeg` — what `?cam=fps` frames as. */
  readonly fieldOfViewDeg?: number;
  /** Overrides the preset's arm length — what `?cam=6` or `?cam=wide:6` frames as. */
  readonly distance?: number;
}

/**
 * The state {@link CameraInitialFraming} describes, or `null` for "no opinion, keep the default".
 *
 * An unknown preset id answers `null` rather than throwing: dev flags and save data both resolve under
 * D-1006, which makes unparseable state load defaults instead of faulting. Distance is clamped here
 * rather than dropped, because the clamp is what keeps a hand-typed `?cam=9999` from framing the school
 * from orbit while still honouring "I asked for further out".
 */
export function initialFramingState(framing: CameraInitialFraming | undefined): CameraState | null {
  if (framing === undefined) return null;
  if (!isCameraPresetId(framing.presetId)) return null;
  const base = CAMERA_PRESETS[framing.presetId];
  const fov = framing.fieldOfViewDeg;
  const distance = framing.distance;
  return {
    ...DEFAULT_CAMERA_STATE,
    target: { x: 0, y: 0, z: 0 },
    distance:
      distance !== undefined && Number.isFinite(distance)
        ? clampFinite(distance, CAMERA_DISTANCE_BOUNDS.min, CAMERA_DISTANCE_BOUNDS.max)
        : base.distance,
    pitch: base.pitch,
    fieldOfViewDeg: fov !== undefined && Number.isFinite(fov) ? fov : base.fieldOfViewDeg,
    presetId: framing.presetId,
  };
}

/** The `?cam=<value>` spelling, resolved against {@link CAMERA_PRESETS}. */
export interface CameraModeFlag {
  /** The preset named by the flag, when the flag names one. */
  readonly presetId: string | null;
  /** The arm length named by the flag, when it names one. */
  readonly distance: number | null;
}

/**
 * Parses the value of `?cam=`.
 *
 * Grammar and priority order are Boundary 6 of the packet: `preset`, then `preset:distance`, then a bare
 * distance. `pitch:<radians>` — the spelling the pre-RNDR-004 flag has always accepted — parses to
 * `{ presetId: null, distance: null }` here and is read by {@link parseCameraModePitch} instead, because
 * `CAMERA_PRESETS` carries no pitch field to resolve it against. Anything unparseable answers "no
 * opinion" under D-1006 rather than throwing at boot.
 */
export function parseCameraModeFlag(raw: string): CameraModeFlag {
  const value = raw.trim().toLowerCase();
  if (value.length === 0 || value.startsWith(PITCH_PREFIX)) return { presetId: null, distance: null };
  const separator = value.indexOf(":");
  const head = separator === -1 ? value : value.slice(0, separator);
  const tail = separator === -1 ? "" : value.slice(separator + 1);
  const presetId = Object.hasOwn(CAMERA_PRESETS, head) ? head : null;
  // `narrow:99` names a preset that does not exist *and* a distance. That is a typo, not a request, and
  // half-applying it would frame the game at a distance nobody asked for.
  if (head.length > 0 && presetId === null && tail.length > 0) return { presetId: null, distance: null };
  // A bare `?cam=6` carries no separator, so the number is in `head` and `tail` is empty — reading `tail`
  // unconditionally made the third spelling of the grammar above parse to "no opinion", which is how
  // `?cam=6` reached boot with no distance. With a separator the distance is always the tail; a bare preset
  // name has none, and a bare word that is not a preset falls through to the `parseFloat` guard below.
  const rawDistance = separator === -1 && presetId === null ? value : tail;
  if (rawDistance.length === 0) return { presetId, distance: null };
  const distance = Number.parseFloat(rawDistance);
  if (!Number.isFinite(distance)) return { presetId, distance: null };
  return {
    presetId,
    distance: clampFinite(distance, CAMERA_DISTANCE_BOUNDS.min, CAMERA_DISTANCE_BOUNDS.max),
  };
}

/**
 * The pitch `?cam=pitch:<radians>` asks for, or `null` where the flag asked for something else.
 *
 * Wrapped rather than clamped, matching {@link applyCameraCommand}'s `setPitch`, so the flag and a
 * `setPitch` command mean the same angle by the same rule.
 */
export function parseCameraModePitch(raw: string): number | null {
  const value = raw.trim().toLowerCase();
  if (!value.startsWith(PITCH_PREFIX)) return null;
  const parsed = Number.parseFloat(value.slice(PITCH_PREFIX.length));
  return Number.isFinite(parsed) ? wrapYaw(parsed) : null;
}


/** What {@link CameraStateHistory.snapshot} answers. */
export interface CameraHistorySnapshot {
  /** Applied changes, oldest first, windowed to {@link CAMERA_HISTORY_LIMIT}. */
  readonly entries: readonly CameraHistoryEntry[];
  /** Commands the rig was told to apply, in send order, including the ones it clamped. */
  readonly commands: readonly CameraCommand[];
  /** Repeats of the preset already in force — the evidence `PLY-003`'s acceptance test wants. */
  readonly duplicates: readonly DuplicatePresetCommand[];
  /** Changes dropped because the entry window is bounded. */
  readonly dropped: number;
  readonly totalEdits: number;
  readonly totalCommands: number;
}

/**
 * The adapter's camera state, with the record of how it got there.
 *
 * One instance per `ThreeRenderer`. It is deliberately *not* a rig: it owns no Three objects and touches
 * no camera. It answers "what should the camera be showing now, given everything that has asked", which
 * is the only question a chase camera has, and it keeps enough of the answer's provenance for the debug
 * overlay to show a developer which input won.
 *
 * Two rules do all the work:
 *
 *  1. **A command frames; a frame follows.** Once anything has expressed a framing (a command, a preset,
 *     an initial framing from `?cam=` or the save), a frame's distance/yaw/pitch/fov are ignored and only
 *     its target is taken. Before anything has, a frame's whole state is taken — which is exactly the
 *     pre-RNDR-004 `setCameraState` behaviour, and is what keeps a renderer with no rig of its own (a
 *     fake in a boot test, a cutscene framing a shot outside the loop) working as it always did.
 *  2. **Nothing ever snaps.** An input that cannot be honoured is dropped, never defaulted: a `NaN`
 *     target keeps the last good one, an invalid command returns the state untouched by identity. A
 *     camera that jumps to a default is a bug a player can feel; one that ignores garbage is not.
 */
export class CameraStateHistory {
  private readonly entryLog: CameraHistoryEntry[] = [];
  private readonly commandLog: CameraCommand[] = [];
  private readonly duplicateLog: DuplicatePresetCommand[] = [];
  private state: CameraState;
  /** True once anything has expressed a framing — rule 1's switch. */
  private framed = false;
  private droppedEdits = 0;
  private editCount = 0;
  private commandCount = 0;

  constructor(initial: CameraState = fallbackCameraState()) {
    // Stored by reference, not cloned: `current` is the state the adapter puts on the camera, and the
    // shipped read-back hands the caller's own object back. Callers who want a copy take one.
    this.state = initial;
  }

  /** The state to put on the camera right now. Never `null`, and every number in it is finite. */
  get current(): CameraState {
    return this.state;
  }

  /** Whether anything has expressed a framing yet — rule 1's switch, readable for tests and the overlay. */
  get hasFraming(): boolean {
    return this.framed;
  }

  /**
   * Applies a command and answers with the state the caller should put on the camera.
   *
   * The arithmetic, the clamps and the drop-on-invalid rule belong to {@link applyCameraCommand}; this
   * records the event and returns the answer. A command that rule drops returns the *same object* the
   * history holds, so a caller can tell "nothing happened" by identity instead of comparing five numbers.
   */
  /**
   * Declares the framing claimed without a command — the `?cam=` / saved-preset framing boot hands over at
   * construction.
   *
   * Without this, `?cam=close` would be claimed by frame one: the constructor's state is not an edit, so
   * nothing would have set {@link CameraStateHistory.hasFraming}, and a frame carrying the default distance
   * would quietly overwrite the preset the developer asked for. D-1006's "a bad `?cam=` boots framed" cuts
   * both ways — a *good* one has to boot framed too.
   */
  markFramed(): void {
    this.framed = true;
  }

  applyCommand(
    command: CameraCommand,
    framedAs: DuplicatePresetCommand["framedAs"] = "chase default",
  ): CameraState {
    this.noteCommand(command, framedAs);
    const next = applyCameraCommand(this.state, command);
    if (next === this.state) return this.state;
    this.commit({ kind: "command", command }, next);
    return this.state;
  }

  /**
   * Applies a preset by id, ignoring an id that is not one of the four.
   *
   * `CameraState.presetId` arrives from a frame or a save, both of which are places a string can be wrong.
   * D-1006's rule governs it: keep the framing in force rather than fault, and let the caller's own warning
   * (boot logs the unresolved `?cam=`) be the loud part. This is the same check
   * {@link applyCameraCommand} makes on `setPreset`, reached from the door that holds a bare string.
   */
  applyPreset(
    presetId: string,
    framedAs: DuplicatePresetCommand["framedAs"] = "a camera command",
  ): CameraState {
    if (!isCameraPresetId(presetId)) return this.state;
    return this.applyCommand({ kind: "setPreset", presetId }, framedAs);
  }

  /**
   * Applies the framing a saved preference or a `?cam=` flag asks for, before the loop has run.
   *
   * Marked as a framing change even though it arrives with the boot configuration: the point of both is
   * that they outrank the adapter's own default, and rule 1 is what makes that stick past frame one.
   */
  applyPreference(
    command: CameraCommand,
    framedAs: DuplicatePresetCommand["framedAs"] = "the saved preference",
  ): CameraState {
    return this.applyCommand(command, framedAs);
  }



  /**
   * Folds one frame's camera state in — the sim's door.
   *
   * Rule 1 decides how much of it is taken: everything while nothing has framed the camera, the target
   * alone afterwards. Rule 2 decides what an unusable target does, which is nothing.
   *
   * The state is stored by reference when it is taken whole, which is how it arrived. That is not laziness:
   * `currentCameraState()` is a documented read-back that shipped returning the caller's own object, and
   * `boot.test.ts` and `render-three.test.ts` both assert on that identity. Cloning here would be a
   * behaviour change dressed up as hygiene.
   */
  fromFrame(state: CameraState): void {
    if (!this.framed) {
      this.commit({ kind: "frame-state", state }, state);
      return;
    }
    this.fromTarget(state.target);
  }

  /**
   * Takes a whole state as the truth, framing and all, regardless of rule 1.
   *
   * Two doors use this instead of {@link fromFrame}, and they are the two places where "a later frame
   * overwrites it" would be wrong for different reasons:
   *
   *  - `setCameraState`, whose entire purpose is a caller outside the frame loop imposing a shot. A state
   *    that survived until the next frame arrived would not be a shot, it would be a flicker — and D-443's
   *    whole complaint about the pre-RNDR-004 camera is that the last writer wins per frame.
   *  - the `"renderer"` authority mode, where the frame *is* the whole truth and rule 1 does not apply.
   *    That mode exists so booting with no opinion reproduces the shipped game exactly.
   */
  overrideWithFrame(state: CameraState): void {
    this.commit({ kind: "frame-state", state }, state);
  }

  /**
   * Folds in the authoritative target alone, for a caller with no framing opinion at all.
   *
   * This is what `apps/web`'s frame callback calls once the renderer owns the camera: the player's
   * position is game-core's, the framing is the rig's, and neither has to know about the other.
   */
  fromTarget(target: Vector3 | null | undefined): void {
    const edit = targetEditOf({ ...this.state, target: target ?? this.state.target });
    if (edit === null) return;
    this.commit(edit, { ...this.state, target: edit.target });
  }

  /**
   * Records a command for the snapshot, and notices the one thing the rig's arithmetic cannot.
   *
   * A `setPreset` naming the preset already in force is a no-op: {@link applyCameraCommand} still
   * returns a fresh state, so a test asserting "the saved preset came through" would pass whether or not
   * anything honoured it. Counting the repeat here is what lets that test assert the repeat happened
   * *instead of* the preference being ignored — the exact failure mode RNDR-004's acceptance list calls
   * out, and the reason `ply-003-camera.test.ts` currently asserts only "the rig still frames the player".
   */
  noteCommand(command: CameraCommand, framedAs: DuplicatePresetCommand["framedAs"]): void {
    this.commandCount += 1;
    pushWindowed(this.commandLog, command);
    if (command.kind !== "setPreset") return;
    if (this.state.presetId !== command.presetId) return;
    pushWindowed(this.duplicateLog, { presetId: command.presetId, framedAs });
  }

  /** Commands seen, in send order, windowed. */
  get commands(): readonly CameraCommand[] {
    return this.commandLog;
  }

  /** Preset repeats seen — see {@link CameraStateHistory.noteCommand}. */
  get duplicates(): readonly DuplicatePresetCommand[] {
    return this.duplicateLog;
  }

  /** Changes dropped for the window bound: nonzero only past {@link CAMERA_HISTORY_LIMIT}, and reported. */
  get droppedChanges(): number {
    return this.droppedEdits;
  }

  /** The last change recorded, or `null` where nothing has been. */
  get lastEntry(): CameraHistoryEntry | null {
    return this.entryLog.at(-1) ?? null;
  }

  /** Everything the history remembers, for the overlay and a dev console. */
  snapshot(): CameraHistorySnapshot {
    return {
      entries: [...this.entryLog],
      commands: [...this.commandLog],
      duplicates: [...this.duplicateLog],
      dropped: this.droppedEdits,
      totalEdits: this.editCount,
      totalCommands: this.commandCount,
    };
  }

  private commit(edit: CameraEdit, state: CameraState): void {
    this.state = state;
    // Only a player's input claims the framing. A frame's whole state and a frame's target are both the
    // sim's door, and the sim never wins the angles — under `"auto"` the rig stays unclaimed until a
    // command arrives, which is what keeps `render-three.test.ts`'s "lets the frame's camera win, per
    // frame" passing unedited (RNDR-004 Deliverable 2's compatibility proof).
    if (edit.kind === "command") this.framed = true;
    this.editCount += 1;
    const entry: CameraHistoryEntry = {
      source: edit.kind === "target" ? "frame" : "command",
      kind: edit.kind,
      state: cloneState(state),
    };
    if (this.entryLog.length >= CAMERA_HISTORY_LIMIT) {
      this.entryLog.shift();
      this.droppedEdits += 1;
    }
    this.entryLog.push(entry);
  }
}

function cloneState(state: CameraState): CameraState {
  return { ...state, target: { ...state.target } };
}

function pushWindowed<T>(log: T[], value: T): void {
  log.push(value);
  if (log.length > CAMERA_HISTORY_LIMIT) log.shift();
}

