import { describe, expect, it } from "vitest";
import { parseDevFlags } from "./dev-flags";

/**
 * `?cam=` (RNDR-004, D-726).
 *
 * `dev-flags.ts` deliberately does not own the camera grammar — `parseCameraModeFlag` in the render package
 * does, so the flag means one thing whether the shell or a test reads it. What this file tests is therefore
 * the two decisions that *are* the shell's: which preset a bare arm-length belongs to, and what an
 * unrecognisable value costs the player. The second one is the interesting case: a mistyped camera flag is
 * a note and the normal boot, never a failed boot and never a guessed framing.
 */
describe("parseDevFlags — ?cam= (RNDR-004)", () => {
  it("reads a preset name as the framing to come up in", () => {
    const flags = parseDevFlags("?cam=close");
    expect(flags.requestedCameraFraming).toEqual({ presetId: "close" });
    expect(flags.applied).toContain("cam close");
    expect(flags.notes).toEqual([]);
  });

  it("reads preset:distance as that preset with the arm length overridden", () => {
    const flags = parseDevFlags("?cam=wide:6");
    expect(flags.requestedCameraFraming).toEqual({ presetId: "wide", distance: 6 });
    expect(flags.applied).toContain("cam wide:6");
  });

  it("gives a bare distance the shipped preset rather than no framing at all", () => {
    // `CameraInitialFraming` frames a preset; "further out, no opinion on which" still has to name one, and
    // naming anything other than the shipped `over_shoulder` would change the framing the flag did not ask
    // to change.
    const flags = parseDevFlags("?cam=6");
    expect(flags.requestedCameraFraming).toEqual({ presetId: "over_shoulder", distance: 6 });
    expect(flags.applied).toContain("cam over_shoulder@6");
  });

  it("keeps the render package's clamp on a hand-typed distance", () => {
    // `?cam=9999` should not frame the school from orbit, and the clamp belongs to the parser this module
    // delegates to — the assertion here is that the shell forwards the clamped value untouched.
    const flags = parseDevFlags("?cam=9999");
    const distance = flags.requestedCameraFraming?.distance;
    expect(distance).toBeDefined();
    expect(distance).toBeLessThan(100);
    expect(distance).toBeGreaterThan(0);
  });

  it("notes the retired pitch spelling instead of half-applying it", () => {
    // Pre-RNDR-004, `?cam=pitch:<rad>` was the whole flag. Pitch now travels with the preset, so applying
    // it on its own would mean the shell still thinks it owns one orbit angle — the exact split RNDR-004
    // closes. The value is dropped, and the note says what to type instead.
    const flags = parseDevFlags("?cam=pitch:0.5");
    expect(flags.requestedCameraFraming).toBeUndefined();
    expect(flags.notes).toHaveLength(1);
    expect(flags.notes[0]).toContain("retired pre-RNDR-004 pitch spelling");
    expect(flags.applied.filter((entry) => entry.startsWith("cam "))).toEqual([]);
  });

  it("notes an unrecognised framing and leaves the choice to boot", () => {
    for (const search of ["?cam=whatever", "?cam=narrow:99", "?cam=", "?cam=preset-not-here"]) {
      const flags = parseDevFlags(search);
      // `?cam=` with no value is "no flag", so it gets no note; everything unparseable gets exactly one.
      expect(flags.requestedCameraFraming).toBeUndefined();
      expect(flags.notes.length).toBe(search === "?cam=" ? 0 : 1);
      if (search !== "?cam=") expect(flags.notes[0]).toContain("is not a camera framing");
    }
  });

  it("leaves the framing unset when the flag is absent, so the save or the default decides", () => {
    const flags = parseDevFlags("");
    expect(flags.requestedCameraFraming).toBeUndefined();
    expect(flags.notes).toEqual([]);
  });

  it("coexists with the other flags", () => {
    const flags = parseDevFlags("?renderer=webgl2&cam=close&debug=0");
    expect(flags.requestedCameraFraming?.presetId).toBe("close");
    expect(flags.forceBackend).toBe("webgl2");
    expect(flags.showDebugDefault).toBe(false);
    expect(flags.notes).toEqual([]);
  });
});
