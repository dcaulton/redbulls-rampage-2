import { describe, expect, it } from "vitest";
import {
  initialFramingState,
  parseCameraModeFlag,
  parseCameraModePitch,
} from "./camera-history";

/**
 * The `?cam=` grammar and the state it resolves to (RNDR-004, Boundary 6 / D-726).
 *
 * `docs/packets/RNDR-004.md` assigns the flag's grammar to the render package and only its *priority* to
 * `apps/web`, which means this file is where "what does `?cam=wide:6` mean" is answerable at all — `apps/web`
 * can only test the precedence it was given. Both functions here fail the same way on anything unparseable:
 * they say "no opinion" rather than throwing, because they run under D-1006 while the page is still booting,
 * and a mistyped flag costs a framing, never a boot.
 */
describe("parseCameraModeFlag", () => {
  it("reads a bare preset name as the whole flag", () => {
    expect(parseCameraModeFlag("close")).toEqual({ presetId: "close", distance: null });
    expect(parseCameraModeFlag("  Wide ")).toEqual({ presetId: "wide", distance: null });
  });

  it("reads preset:distance as a preset plus an arm-length override", () => {
    expect(parseCameraModeFlag("wide:6")).toEqual({ presetId: "wide", distance: 6 });
  });

  it("reads a bare number as a distance with no preset", () => {
    // The third spelling of the grammar, and the easy one to lose: there is no separator, so the number sits
    // where the parser's `head` is rather than its tail. A shell receiving `presetId: null` has to invent a
    // preset for it, which is why "no preset" is the honest answer here and not a silently chosen one.
    expect(parseCameraModeFlag("6")).toEqual({ presetId: null, distance: 6 });
    expect(parseCameraModeFlag("1.5")).toEqual({ presetId: null, distance: 1.5 });
  });

  it("answers no opinion for a word that is not a preset", () => {
    for (const raw of ["whatever", "cockpit_podium", "pitch:0.5", ""]) {
      expect(parseCameraModeFlag(raw)).toEqual({ presetId: null, distance: null });
    }
  });

  it("refuses to half-apply a typo that names a preset and a distance", () => {
    // `narrow:99` wants a preset that does not exist. Framing at 99 m under some *other* preset would be a
    // camera nobody asked for, so the whole value is dropped.
    expect(parseCameraModeFlag("narrow:99")).toEqual({ presetId: null, distance: null });
  });

  it("clamps a hand-typed distance rather than rejecting it", () => {
    // `?cam=9999` should not frame the school from orbit, and "I asked for further out" is still a request
    // worth honouring as far as the rig allows (its own bounds, min 0.5 / max 40).
    expect(parseCameraModeFlag("9999").distance).toBe(40);
    expect(parseCameraModeFlag("0.01").distance).toBe(0.5);
  });

  it("answers no opinion for a distance that is not a number", () => {
    expect(parseCameraModeFlag("wide:far").distance).toBeNull();
    // The preset half of the flag is still good, so it is kept: `wide:far` is `wide`, not nothing.
    expect(parseCameraModeFlag("wide:far").presetId).toBe("wide");
  });

  it("keeps the retired pitch spelling out of the framing", () => {
    // Pitch travels with the preset now; `pitch:` is read by `parseCameraModePitch` alone, so a caller
    // resolving framing cannot mistake it for one.
    expect(parseCameraModeFlag("pitch:0.5")).toEqual({ presetId: null, distance: null });
    expect(parseCameraModePitch("pitch:0.5")).toBeCloseTo(0.5);
    expect(parseCameraModePitch("wide")).toBeNull();
  });
});

describe("initialFramingState", () => {
  it("answers null for no opinion or an unknown preset", () => {
    expect(initialFramingState(undefined)).toBeNull();
    expect(initialFramingState({ presetId: "cockpit_podium" })).toBeNull();
  });

  it("builds a complete state from a preset's own numbers", () => {
    const state = initialFramingState({ presetId: "close" });
    expect(state).not.toBeNull();
    expect(state?.presetId).toBe("close");
    expect(state?.target).toEqual({ x: 0, y: 0, z: 0 });
    // The target is the origin because the rig has not seen a frame yet; the first `CameraState` supplies the
    // player's position, and nothing here should look like a claim about where the player is.
    expect(state?.distance).toBeGreaterThan(0);
    expect(state?.fieldOfViewDeg).toBeGreaterThan(0);
  });

  it("applies the flag's overrides over the preset's numbers", () => {
    const close = initialFramingState({ presetId: "close" })!;
    const framed = initialFramingState({
      presetId: "close",
      distance: 9,
      fieldOfViewDeg: 90,
    })!;
    expect(framed.distance).toBe(9);
    expect(framed.fieldOfViewDeg).toBe(90);
    // What the flag did not mention still comes from the preset — otherwise `?cam=close:9` would be a
    // different camera rather than the same one from further out.
    expect(framed.pitch).toBe(close.pitch);
  });

  it("clamps a distance and ignores one that is not finite", () => {
    expect(initialFramingState({ presetId: "wide", distance: 9999 })!.distance).toBe(40);
    const preset = initialFramingState({ presetId: "wide" })!;
    expect(initialFramingState({ presetId: "wide", distance: Number.NaN })!.distance).toBe(
      preset.distance,
    );
  });

  it("keeps the preset's identity whatever the numbers were", () => {
    // The debug panel prints `presetId` to say which framing the game came up in; a state that had been
    // rebuilt under a different name would make that line lie.
    expect(initialFramingState({ presetId: "classic", distance: 1 })!.presetId).toBe("classic");
  });
});
