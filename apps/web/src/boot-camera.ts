import { DEFAULT_CAMERA_PRESET_ID, type CameraInitialFraming } from "@rbr2/render-three";
import { isCameraPresetId, type CameraPresetId, type SaveSettings } from "@rbr2/shared";

/**
 * Boot-time camera-framing selection (RNDR-004).
 *
 * The same three-way shape as `boot-quality.ts`, for the same reason: the render package refuses to guess
 * where a player should be looking, so somebody has to pick a preset before the adapter is constructed,
 * and the rule is "respect what the player asked for". RNDR-004's acceptance list names the order —
 * `?cam=` > `settings.cameraPreset` > `over_shoulder` (D-726, D-1006) — and this module is the only place
 * that order is written down.
 *
 * What it decides is a *framing*, not an authority. The framing is the state the rig comes up in; who may
 * change it afterwards is `cameraAuthority`'s question, and the answer is the package default `"auto"`:
 * frames drive the camera until something expresses a framing (a preset at boot, or the first orbit), and
 * after that the rig owns the angles and the frame supplies only the player's position.
 *
 * One input is knowingly inert: `SaveSettings` in `packages/shared/src/save.ts` has no `cameraPreset`
 * field yet, so nothing can write the remembered preference, and {@link savedCameraPreset} reads a field
 * that the save contract does not declare. It is read anyway rather than dropped from the priority chain
 * so that the moment Architecture adds the field, the second row of the rule starts working with no change
 * here. Until then `?cam=` is the only way to get a non-default framing, and the boot line says which
 * source decided so nobody has to guess.
 */

export type CameraFramingSource = "url" | "save" | "default";

export interface CameraFramingInputs {
  /** `?cam=close` / `?cam=wide:9`, already parsed by `dev-flags.ts`. Wins over everything else. */
  readonly urlFraming?: CameraInitialFraming;
  /** `SaveEnvelope.settings.cameraPreset`, when the player (or an earlier flag) set one. */
  readonly savedPresetId?: string;
}

export interface CameraFramingDecision extends Omit<CameraInitialFraming, "presetId"> {
  /**
   * The preset to frame at — the union, not the `string` {@link CameraInitialFraming} declares, because this
   * resolver only ever returns a name {@link isCameraPresetId} accepted or `DEFAULT_CAMERA_PRESET_ID`. Keeping
   * the guarantee in the type is what lets the consumers that must hand the name to a `setPreset` camera
   * command (`cutscene-camera-park.ts`, via `boot.ts`) take it as-is instead of re-checking a string that
   * cannot be one.
   */
  readonly presetId: CameraPresetId;
  /** Which input decided, because "why is the game in close mode?" is a real question. */
  readonly source: CameraFramingSource;
}

const SOURCE_LABEL: Record<CameraFramingSource, string> = {
  url: "?cam=",
  save: "the saved setting",
  default: "the shipped default",
};

/**
 * The preset name a save carries, or `undefined` for "this save never chose one".
 *
 * Read through a narrow structural type instead of `SaveSettings.cameraPreset`, which does not exist yet —
 * see the module header. A non-string or an unknown preset name answers `undefined` rather than passing
 * garbage downstream: `initialFramingState` would already have ignored it, but ignoring it *here* is what
 * lets the boot log say "the shipped default" instead of silently framing at whatever the fallback is.
 */
export function savedCameraPreset(
  settings: SaveSettings | { readonly cameraPreset?: unknown } | undefined,
): string | undefined {
  // The cast is the missing field, spelled out: `SaveSettings` does not declare `cameraPreset`, so the
  // read goes through the shape the save *would* have. Narrowed to `string | undefined` immediately after.
  const raw = (settings as { readonly cameraPreset?: unknown } | undefined)?.cameraPreset;
  if (typeof raw !== "string") return undefined;
  return isCameraPresetId(raw) ? raw : undefined;
}

/**
 * Resolves the framing the rig should come up in, in RNDR-004's priority order.
 *
 * A `urlFraming` whose preset is not one of the four is treated as absent: `dev-flags.ts` already notes it,
 * and a second rejection here would either throw at boot or double-report. The distance and FOV overrides
 * travel with whichever preset won — a saved preset with a flagged distance (`?cam=9`) is "the remembered
 * framing, at that arm length", which is what the flag reads as meaning.
 */
export function resolveCameraFraming(inputs: CameraFramingInputs): CameraFramingDecision {
  const url = inputs.urlFraming;
  if (url !== undefined && isCameraPresetId(url.presetId)) {
    // `presetId` after the spread on purpose: the guard above narrows it to a preset, but spreading
    // `CameraInitialFraming` would widen it back to the `string` the flag arrived as.
    return { ...url, presetId: url.presetId, source: "url" };
  }
  if (inputs.savedPresetId !== undefined && isCameraPresetId(inputs.savedPresetId)) {
    return { presetId: inputs.savedPresetId, source: "save" };
  }
  return { presetId: DEFAULT_CAMERA_PRESET_ID, source: "default" };
}

/** The `camera-framing:` fragment of the boot line, naming the winner and what chose it. */
export function describeCameraFraming(decision: CameraFramingDecision): string {
  const arm = decision.distance !== undefined ? `@${String(decision.distance)}m` : "";
  const fov = decision.fieldOfViewDeg !== undefined ? ` fov${String(decision.fieldOfViewDeg)}` : "";
  return `${decision.presetId}${arm}${fov} — ${SOURCE_LABEL[decision.source]}`;
}