/**
 * The cutscene camera park (CUT-002) — keeping a timeline's framing on screen.
 *
 * `cutscene.pause_catch` says `setCamera close` (`packages/content/json/cutscenes/pause_catch.json`).
 * `packages/cutscene` reports that step to its host through `onStep` and forgets it, and boot answers the
 * camera from scratch every frame: `RenderFrame.camera` carries
 * `playerCameraFraming(player, cameraFraming.presetId)` (`boot.ts`), the wheel zooms through a `zoom`
 * command and a left-drag orbits through `yaw`/`pitch` commands (`camera-gestures.ts`). So one
 * `setPreset` command parks the rig for exactly one frame unless something holds the claim — which is
 * what this does, and why `test/camera-gesture-camera.test.ts`'s own note about "fight[ing] a cutscene
 * camera if CUT-002 ever wants to park the rig on a preset of its own" is this module's other half.
 *
 * The park is a bracket around the player's camera, not a replacement for it:
 *
 *   - Entering a shot whose `setCamera` named a preset sends one `{ kind: "setPreset" }` command and
 *     remembers what the player's own framing was. `CameraCommand` (`packages/shared/src/renderer.ts:232`)
 *     carries no absolute framing — `setPreset` and `yaw`/`pitch`/`zoom` deltas, nothing else — and
 *     `applyCameraCommand` (`camera-rig.ts:253`) shows what that costs the player: `setPreset` writes
 *     `distance`, `pitch` and `fieldOfViewDeg` back to the preset's own values and leaves `yaw` alone. So the
 *     bracket saves the preset, the distance and the pitch; the orbit survives the swap, the FOV comes back
 *     with the preset, and the two numbers go back as deltas measured against the live rig.
 *   - The command goes out **once per distinct preset**, not once per frame. The hold belongs to the
 *     renderer: `CameraStateHistory` rule 1 (`camera-history.ts:328`) is that once a command has expressed
 *     a framing, later frames contribute only the follow target. So the close-up survives the frame pump
 *     while the camera keeps tracking the player, and re-sending `setPreset` every frame would buy nothing
 *     but a history entry per frame.
 *   - A bare `setCamera` (`preset` absent) means the timeline wants the player's framing back *while its
 *     shot is still up*: the saved framing goes back and the claim is dropped, so a later `setCamera` can
 *     claim the rig again inside the same shot.
 *   - Leaving the shot restores the player's own framing — the preset first, then the pitch and the wheel
 *     distance on top of it, because `setPreset` re-canonicalises both (`camera-rig.ts:257`). Never a
 *     neutral default: PAL-2 reserves re-centring for the player's own double-click, so a cutscene that
 *     "helpfully" recentred would be a control change wearing a costume. A player who never touched the
 *     mouse gets the defaults back, because that is what was saved. A timeline that never named a preset
 *     sends nothing on the way out either, for the same reason.
 *   - A D-714 device-loss rebuild mounts a rig that has never heard of the shot. {@link
 *     CutsceneCameraPark.refresh} forgets the claim — and only the claim, so the saved framing survives to
 *     be restored later — which is what makes the next `sync` re-send `setPreset` onto the new adapter
 *     instead of sitting out the rest of the beat believing its own command is still in force.
 *
 * Two limits are stated rather than papered over:
 *
 *   - **Nothing here holds the player off the rig.** boot already drops every camera gesture while
 *     `cutscene.simulationPaused` (`boot.ts`'s `input` system), and `#input-veil` (`cutscene-screen.ts`)
 *     swallows the pointer for the duration of the shot. A third hold here would be a second owner of one
 *     rule, and the two that exist are narrower and better placed.
 *   - **The hold needs a renderer with a rig.** An adapter with no `CameraStateHistory` of its own takes
 *     the whole `CameraState` from the frame every frame, and no command can outrank that — the shot would
 *     last one frame. That is `IRenderer`'s own contract (D-730: the renderer owns the camera), the shipped
 *     `ThreeRenderer` has the rig, and `test/cutscene-pause-catch.test.ts` asserts the command sequence
 *     rather than pixels, which is the most a headless gate can honestly claim.
 *
 * Nothing here knows the shot came from a cutscene rather than from anything else that could park a rig:
 * it reads a preset token and the player's framing, which is all of `CutsceneShot` it uses.
 */

import type { CutsceneShot } from "@rbr2/cutscene";
import { isCameraPresetId, type CameraCommand, type CameraPresetId } from "@rbr2/shared";

/** Whatever takes camera commands — `renderer.sendCameraCommand` in boot, structural so this is testable. */
export interface CameraCommandTarget {
  send(command: CameraCommand): void;
}

/** What the renderer reports back: the two numbers `setPreset` overwrites, where it can report them. */
export interface CutsceneRigFraming {
  readonly distance: number | null;
  readonly pitch: number | null;
}

/** One camera's framing: the preset it is on and where the player's drag and wheel left it. */
export interface CutsceneFraming {
  readonly presetId: CameraPresetId;
  /**
   * The wheel distance, or `null` where the renderer cannot answer `IRenderer.getCameraState` — that
   * member is optional by contract (D-731), so a host may legitimately not know this number. `null` costs
   * the restore half of its precision: the preset goes back, the player's wheel offset cannot.
   */
  readonly distance: number | null;
  /**
   * The pitch, or `null` under the same condition as {@link CutsceneFraming.distance}. It is here because
   * `setPreset` writes the preset's own pitch back (`camera-rig.ts:257`) — without it, a player who had
   * dragged the lens down gets the preset's default angle after the beat rather than the one they left.
   */
  readonly pitch: number | null;
}

export interface CutsceneCameraParkHost {
  readonly camera: CameraCommandTarget;
  /** The player's own framing — what the rig goes back to when the shot is over. Read, never assumed. */
  playerFraming(): CutsceneFraming;
  /**
   * The rig's live distance and pitch, or `null`s where they cannot be read back. Read *after* a
   * `setPreset` goes out, which is what makes both restores deltas against what the rig actually did rather
   * than against a copy of the preset table kept here.
   */
  currentFraming(): CutsceneRigFraming;
  /** Where a `setCamera` token no shipped framing answers for goes. */
  warn?(message: string): void;
}

export interface CutsceneCameraPark {
  /**
   * Every frame, with `shotTracker.shot` — after `cutscene.advance()`, so a step applied on this frame
   * reaches the camera on the next composite, the same frame its card reaches the screen.
   */
  sync(shot: CutsceneShot | null): void;
  /**
   * Forget the claim — and only the claim — so the next {@link CutsceneCameraPark.sync} re-sends the shot's
   * preset. boot calls it when a D-714 device-loss rebuild mounts a fresh rig under a shot still playing:
   * the new adapter came up on the player's framing, and a park that believes its command is still in force
   * would leave the beat without the framing its timeline asked for. The saved framing survives, because
   * the shot still owes the player their camera back.
   */
  refresh(): void;
  /** Put the player's camera back and stop holding. Idempotent. */
  dispose(): void;
}

export function createCutsceneCameraPark(host: CutsceneCameraParkHost): CutsceneCameraPark {
  /** What the player's camera was doing when the shot took it; `null` while the player has the rig. */
  let saved: CutsceneFraming | null = null;
  /** The preset this park last claimed the rig for; `null` when the player's own framing is in force. */
  let claimed: CameraPresetId | null = null;
  /** One report per unusable token, not one per frame. */
  let warnedToken: string | null = null;
  let disposed = false;

  /** Undo the claim: the player's preset, then their pitch and wheel back on top of it. Keeps `saved`. */
  function sendPlayerFraming(): void {
    // Nothing was ever claimed, so there is nothing to undo — a timeline with no `setCamera` step must
    // not reset the player's zoom on its way out.
    if (saved === null || claimed === null) return;
    const framing = saved;
    claimed = null;
    host.camera.send({ kind: "setPreset", presetId: framing.presetId });
    const now = host.currentFraming();
    // Both as deltas against the live rig: `setPreset` has just re-canonicalised them
    // (`camera-rig.ts:257`), and this module keeps no copy of the preset table to compute from instead.
    if (
      framing.pitch !== null &&
      now.pitch !== null &&
      Number.isFinite(now.pitch) &&
      now.pitch !== framing.pitch
    ) {
      host.camera.send({ kind: "pitch", deltaPitch: framing.pitch - now.pitch });
    }
    if (
      framing.distance !== null &&
      now.distance !== null &&
      Number.isFinite(now.distance) &&
      now.distance !== framing.distance
    ) {
      host.camera.send({ kind: "zoom", deltaDistance: framing.distance - now.distance });
    }
  }

  /** And forget the bracket, so a later shot saves the player's framing afresh. */
  function giveBack(): void {
    sendPlayerFraming();
    saved = null;
    warnedToken = null;
  }

  return Object.freeze({
    sync(shot: CutsceneShot | null): void {
      if (disposed) return;
      // A shot that is gone was not released by its own timeline — skipped, or retired after `finished`.
      // Either way the rig belongs to the player again on this frame.
      if (shot === null) {
        giveBack();
        return;
      }
      if (saved === null) saved = host.playerFraming();
      const token = shot.cameraPreset;
      if (token === null) {
        // Back to the player's framing, and nothing to claim or re-send while that stays true.
        sendPlayerFraming();
        return;
      }
      if (!isCameraPresetId(token)) {
        // `timeline.ts` is meant to have rejected this already. If a token reaches here anyway, the honest
        // answer is that the player keeps their camera and the host hears which token was unusable.
        if (warnedToken !== token) {
          warnedToken = token;
          host.warn?.(
            `setCamera "${token}" is not a shipped camera preset — the rig stays on the player's framing`,
          );
        }
        sendPlayerFraming();
        return;
      }
      if (claimed === token) return;
      claimed = token;
      host.camera.send({ kind: "setPreset", presetId: token });
    },

    refresh(): void {
      if (disposed) return;
      // Only the claim goes. `saved` stays exactly as it was — the preset boot recorded and the drag and
      // wheel the old rig carried — because the shot still owes the player that framing at its end.
      claimed = null;
    },

    dispose(): void {
      if (disposed) return;
      disposed = true;
      giveBack();
    },
  });
}
