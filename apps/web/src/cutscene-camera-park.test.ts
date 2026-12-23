/**
 * CUT-002 — `createCutsceneCameraPark`: the bracket a timeline's framing lives inside.
 *
 * The three behaviours that make a `setCamera` step survive a frame pump are all here, and all three are
 * ones a naive implementation gets wrong:
 *
 *   - **Once per claim, not once per frame.** The hold belongs to the renderer — rule 1 of
 *     `CameraStateHistory` (`packages/render-three/src/camera-history.ts:328`) keeps a commanded framing
 *     through later frames — so a per-frame `setPreset` would buy nothing and write a history entry every
 *     frame. The first case counts commands across a whole shot.
 *   - **The player's framing, not a neutral one.** What goes back is what was saved. Restoring
 *     `over_shoulder` at its canonical distance would silently reset a player who had zoomed in, which is
 *     PAL-2's "double-click recentres" being done for them. The wheel offset and the drag angle go back as
 *     `zoom` and `pitch` deltas measured against what the rig actually ended up at, because `setPreset`
 *     re-canonicalises both (`camera-rig.ts:257`) and the park does not keep a copy of the preset table.
 *   - **A bare `setCamera` releases the rig mid-shot**, and a later one re-claims it. Without that, the
 *     end of `pause_catch`'s last beat would freeze the camera on `close` for as long as its card stays up.
 *
 * The last cases are the failure modes: a token no shipped framing answers for must cost the player
 * nothing and be reported once rather than every frame, and an adapter that cannot read its own camera
 * back (D-731 makes `getCameraState` optional) must still get its preset back.
 */

import { describe, expect, it } from "vitest";
import type { CameraCommand, CameraPresetId } from "@rbr2/shared";
import {
  createCutsceneCameraPark,
  type CameraCommandTarget,
  type CutsceneCameraPark,
  type CutsceneCameraParkHost,
  type CutsceneFraming,
} from "./cutscene-camera-park";

/**
 * A shot, taken off the park's own `sync` instead of imported from `@rbr2/cutscene` — this project's tests may
 * not name another package (`no-restricted-imports`), and the park reads one field of the record anyway.
 */
type Shot = NonNullable<Parameters<CutsceneCameraPark["sync"]>[0]>;

/**
 * What the shipped framings sit at, in the double's own units. These are not the renderer's numbers — the
 * park never reads a preset table, so all a test needs is a rig whose `setPreset` moves the distance and
 * whose `zoom` nudges it.
 */
const PRESET_DISTANCE: Record<CameraPresetId, number> = {
  over_shoulder: 6,
  classic: 5.2,
  close: 3.2,
  wide: 9,
};

/**
 * The angles those invented presets sit at. `setPreset` re-canonicalises `pitch` alongside `distance`
 * (`camera-rig.ts:257`), so a fake rig that only moves the distance would let the park pass while silently
 * letting a player's drag get reset by every cutscene.
 */
const PRESET_PITCH: Record<CameraPresetId, number> = {
  over_shoulder: -0.18,
  classic: -0.12,
  close: -0.05,
  wide: -0.3,
};

class FakeCamera implements CameraCommandTarget {
  readonly commands: CameraCommand[] = [];
  distance: number | null = PRESET_DISTANCE.over_shoulder;
  pitch: number | null = PRESET_PITCH.over_shoulder;

  send(command: CameraCommand): void {
    this.commands.push(command);
    if (this.distance === null || this.pitch === null) return;
    if (command.kind === "setPreset") {
      this.distance = PRESET_DISTANCE[command.presetId];
      this.pitch = PRESET_PITCH[command.presetId];
    }
    if (command.kind === "zoom") this.distance += command.deltaDistance;
    if (command.kind === "pitch") this.pitch += command.deltaPitch;
  }
}

class Rig {
  readonly camera = new FakeCamera();
  readonly warnings: string[] = [];
  /** Where the player's own preset + drag + wheel sit — what the park must find and put back. */
  player: CutsceneFraming = { presetId: "over_shoulder", distance: 7.4, pitch: -0.31 };
  canReadBack = true;
  private readonly park;

  constructor() {
    const host: CutsceneCameraParkHost = {
      camera: this.camera,
      playerFraming: () => this.player,
      currentFraming: () =>
        this.canReadBack
          ? { distance: this.camera.distance, pitch: this.camera.pitch }
          : { distance: null, pitch: null },
      warn: (message) => this.warnings.push(message),
    };
    this.park = createCutsceneCameraPark(host);
  }

  sync(shot: Shot | null): void {
    this.park.sync(shot);
  }

  refresh(): void {
    this.park.refresh();
  }

  dispose(): void {
    this.park.dispose();
  }
}

/**
 * The restore, in the order the park sends it: the player's preset, then their drag and their wheel as
 * deltas measured against where that preset just left the rig.
 */
function restored(player: CutsceneFraming) {
  return [
    { kind: "setPreset", presetId: player.presetId },
    { kind: "pitch", deltaPitch: expect.closeTo(player.pitch! - PRESET_PITCH[player.presetId]) },
    { kind: "zoom", deltaDistance: expect.closeTo(player.distance! - PRESET_DISTANCE[player.presetId]) },
  ];
}

/** The only part of a shot the park reads: the `setCamera` token. */
function shot(cameraPreset: string | null): Shot {
  return {
    cutsceneId: "cutscene.pause_catch",
    stepIndex: 1,
    cameraPreset,
    panelAsset: null,
  };
}

describe("cutscene camera park (CUT-002)", () => {
  it("sends nothing while no shot is up", () => {
    const rig = new Rig();
    for (let frame = 0; frame < 10; frame += 1) rig.sync(null);
    expect(rig.camera.commands).toEqual([]);
  });

  it("parks the rig on the shot's preset exactly once across the whole shot", () => {
    const rig = new Rig();
    for (let frame = 0; frame < 6; frame += 1) rig.sync(shot("close"));
    // One command: `CameraStateHistory` rule 1 is what holds it, and a re-send per frame would mean the
    // park thinks it is the one holding the framing.
    expect(rig.camera.commands).toEqual([{ kind: "setPreset", presetId: "close" }]);
  });

  it("re-parks when a second preset claims the rig inside the same shot", () => {
    const rig = new Rig();
    rig.sync(shot("close"));
    rig.sync(shot("close"));
    rig.sync(shot("wide"));
    rig.sync(shot("wide"));
    expect(rig.camera.commands).toEqual([
      { kind: "setPreset", presetId: "close" },
      { kind: "setPreset", presetId: "wide" },
    ]);
  });

  it("hands the rig back mid-shot to a bare setCamera, and lets a later preset take it again", () => {
    const rig = new Rig();
    rig.sync(shot("close"));
    rig.sync(shot(null)); // "the framing the player was looking at"
    rig.sync(shot(null));
    // The player's preset, then their drag and wheel back on top of it — `setPreset` re-canonicalises both,
    // so the deltas have to come second and be measured against where the rig actually landed.
    expect(rig.camera.commands).toEqual([
      { kind: "setPreset", presetId: "close" },
      ...restored(rig.player),
    ]);

    rig.sync(shot("close"));
    expect(rig.camera.commands.at(-1)).toEqual({ kind: "setPreset", presetId: "close" });
  });

  it("puts the player's preset, drag and wheel back when the shot goes away", () => {
    const rig = new Rig();
    rig.sync(shot("close"));
    rig.sync(shot("close"));
    rig.sync(null); // skipped, or retired after `finished`
    expect(rig.camera.commands).toEqual([
      { kind: "setPreset", presetId: "close" },
      ...restored(rig.player),
    ]);
    // The rig ends where the player left it, on both axes the preset swap would have moved.
    expect(rig.camera.distance).toBeCloseTo(7.4);
    expect(rig.camera.pitch).toBeCloseTo(-0.31);
  });

  it("sends nothing on the way out for a shot that never named a preset", () => {
    const rig = new Rig();
    rig.sync(shot(null));
    rig.sync(null);
    // `cutscene.class_bored` has no `setCamera`; restoring anyway would reset a zoom the player set.
    expect(rig.camera.commands).toEqual([]);
  });

  it("keeps the player's camera when the token is not a shipped preset, and says so once", () => {
    const rig = new Rig();
    rig.sync(shot("hero_low_angle"));
    rig.sync(shot("hero_low_angle"));
    rig.sync(null);
    expect(rig.camera.commands).toEqual([]);
    expect(rig.warnings).toHaveLength(1);
    expect(rig.warnings[0]).toContain("hero_low_angle");
  });

  it("still returns the preset to a renderer that cannot read its camera back", () => {
    const rig = new Rig();
    rig.canReadBack = false;
    rig.sync(shot("close"));
    rig.sync(null);
    // D-731 makes `getCameraState` optional: the wheel offset cannot be restored, the preset can.
    expect(rig.camera.commands).toEqual([
      { kind: "setPreset", presetId: "close" },
      { kind: "setPreset", presetId: "over_shoulder" },
    ]);
  });

  it("gives the rig back once on dispose, and not again", () => {
    const rig = new Rig();
    rig.sync(shot("close"));
    rig.dispose();
    rig.dispose();
    rig.sync(shot("close"));
    expect(rig.camera.commands).toEqual([
      { kind: "setPreset", presetId: "close" },
      // The second dispose and the sync-after-dispose must not add the deltas again: the rig went back once.
      ...restored(rig.player),
    ]);
  });

  it("re-claims the rig onto a renderer rebuilt under a shot still playing", () => {
    const rig = new Rig();
    rig.sync(shot("close"));
    // A D-714 device-loss rebuild mounts a rig that never heard the first `setPreset`; boot refreshes the
    // binding, and the beat must get its framing on the new rig rather than sit out the rest of its duration
    // believing a command the old renderer swallowed.
    rig.refresh();
    rig.sync(shot("close"));
    rig.sync(shot("close"));
    expect(rig.camera.commands).toEqual([
      { kind: "setPreset", presetId: "close" },
      { kind: "setPreset", presetId: "close" },
    ]);
    // And the player still gets exactly one restore, carrying the framing saved before the first claim.
    rig.sync(null);
    expect(rig.camera.commands.slice(2)).toEqual(restored(rig.player));
  });

  it("sends nothing for a refresh taken while no rig is claimed", () => {
    const rig = new Rig();
    rig.refresh();
    rig.sync(shot(null));
    rig.refresh();
    expect(rig.camera.commands).toEqual([]);
  });
});
