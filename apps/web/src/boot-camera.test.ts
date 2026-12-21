import { describe, expect, it } from "vitest";
import { describeCameraFraming, resolveCameraFraming, savedCameraPreset } from "./boot-camera";

/**
 * The boot-time preset choice (RNDR-004, D-726 / D-1006).
 *
 * One rule, written down once: `?cam=` wins, then the saved preference, then the shipped `over_shoulder`.
 * The reason it needs its own module — and its own tests — is that every one of those three inputs arrives
 * from a place that can hold anything: a URL a player typed, a save file from a previous build, or nothing
 * at all. `packages/render-three` refuses to pick a framing for a shell, so this is where the shell's
 * opinion is formed, and D-1006 says a value it cannot recognise must fall through rather than fault.
 */
describe("resolveCameraFraming", () => {
  it("comes up in the shipped framing when nothing was asked for", () => {
    expect(resolveCameraFraming({})).toEqual({ presetId: "over_shoulder", source: "default" });
  });

  it("prefers the flag over the saved preference", () => {
    const decision = resolveCameraFraming({
      urlFraming: { presetId: "close", distance: 4 },
      savedPresetId: "wide",
    });
    expect(decision).toEqual({ presetId: "close", distance: 4, source: "url" });
  });

  it("falls through to the saved preference when the flag is absent", () => {
    expect(resolveCameraFraming({ savedPresetId: "classic" })).toEqual({
      presetId: "classic",
      source: "save",
    });
  });

  it("drops an unrecognised flag preset onto the saved preference", () => {
    // `dev-flags.ts` already noted it; here the job is to not let a made-up name reach the rig, which would
    // otherwise mean `initialFramingState` answers `null` and the boot log claims a preset it did not use.
    const decision = resolveCameraFraming({
      urlFraming: { presetId: "cockpit_podium" },
      savedPresetId: "wide",
    });
    expect(decision).toEqual({ presetId: "wide", source: "save" });
  });

  it("drops an unrecognised saved preset onto the default", () => {
    expect(resolveCameraFraming({ savedPresetId: "hallway_cam" })).toEqual({
      presetId: "over_shoulder",
      source: "default",
    });
  });

  it("carries the flag's overrides with the preset it chose", () => {
    // `?cam=9` is "the shipped framing, at 9 m" — the distance is the flag's whole point, so losing it when
    // the preset comes out default would silently answer a different question than the one was asked.
    const decision = resolveCameraFraming({ urlFraming: { presetId: "wide", distance: 9 } });
    expect(decision).toEqual({ presetId: "wide", distance: 9, source: "url" });
  });
});

describe("savedCameraPreset", () => {
  it("reads a known preset name out of the save settings", () => {
    // Read through a structural cast, because `SaveSettings` does not declare `cameraPreset` yet — see the
    // module header. This is the shape it will have, and the read is already correct when it does.
    expect(savedCameraPreset({ cameraPreset: "close" })).toBe("close");
  });

  it("answers undefined for a save that never chose one, or is absent entirely", () => {
    expect(savedCameraPreset({})).toBeUndefined();
    expect(savedCameraPreset(undefined)).toBeUndefined();
  });

  it("answers undefined for anything that is not one of the four names", () => {
    // Save data crosses builds, and a preset that existed in one build is not a valid preset in the next.
    for (const value of ["hallway_cam", 7, null, true, {}]) {
      expect(savedCameraPreset({ cameraPreset: value })).toBeUndefined();
    }
  });
});

describe("describeCameraFraming", () => {
  it("says the preset and what chose it", () => {
    expect(
      describeCameraFraming(resolveCameraFraming({ savedPresetId: "classic" })),
    ).toBe("classic — the saved setting");
    expect(describeCameraFraming(resolveCameraFraming({}))).toBe(
      "over_shoulder — the shipped default",
    );
  });

  it("shows the overrides it carried through", () => {
    const decision = resolveCameraFraming({ urlFraming: { presetId: "wide", distance: 9 } });
    expect(describeCameraFraming(decision)).toBe("wide@9m — ?cam=");
    const fovOnly = resolveCameraFraming({ urlFraming: { presetId: "close", fieldOfViewDeg: 90 } });
    expect(describeCameraFraming(fovOnly)).toBe("close fov90 — ?cam=");
  });
});
