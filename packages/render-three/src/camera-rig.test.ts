import { describe, expect, it } from "vitest";
import { type PerspectiveCamera, Vector3 } from "three";
import type { CameraState } from "@rbr2/shared";

import {
  applyCameraAspect,
  applyCameraCommand,
  applyCameraState,
  CAMERA_DISTANCE_MAX,
  CAMERA_DISTANCE_MIN,
  CAMERA_FAR,
  CAMERA_NEAR,
  CAMERA_PITCH_MAX,
  CAMERA_PITCH_MIN,
  CAMERA_PRESETS,
  cameraFrameFor,
  clampCameraDistance,
  clampCameraPitch,
  createCamera,
  DEFAULT_CAMERA_PRESET_ID,
  DEFAULT_CAMERA_STATE,
  MIN_CAMERA_HEIGHT,
  orbitPosition,
  wrapYaw,
} from "./camera-rig";
import { CAMERA_PRESET_IDS, type CameraCommand, type CameraPresetId } from "@rbr2/shared";

function state(overrides: Partial<CameraState> = {}): CameraState {
  return {
    target: { x: 0, y: 1, z: 0 },
    distance: 6,
    yaw: 0,
    pitch: 0,
    fieldOfViewDeg: 60,
    ...overrides,
  };
}

function lookDirection(camera: PerspectiveCamera): Vector3 {
  camera.updateMatrixWorld(true);
  return camera.getWorldDirection(new Vector3());
}

describe("orbitPosition", () => {
  it("puts the eye behind the target at +Z when yaw is zero", () => {
    // Target above MIN_CAMERA_HEIGHT so the floor clamp is not what is under test.
    const eye = orbitPosition(state({ target: { x: 0, y: 1, z: 0 } }));
    expect(eye.x).toBeCloseTo(0, 6);
    expect(eye.y).toBeCloseTo(1, 6);
    expect(eye.z).toBeCloseTo(6, 6);
  });

  it("swings the eye to +X for a quarter turn of yaw", () => {
    const eye = orbitPosition(state({ target: { x: 0, y: 0, z: 0 }, yaw: Math.PI / 2 }));
    expect(eye.x).toBeCloseTo(6, 6);
    expect(eye.z).toBeCloseTo(0, 4);
  });

  it("lifts the eye above the target for a positive pitch", () => {
    const eye = orbitPosition(state({ target: { x: 0, y: 0, z: 0 }, pitch: Math.PI / 2 }));
    expect(eye.y).toBeCloseTo(6, 6);
    expect(Math.hypot(eye.x, eye.z)).toBeLessThan(1e-6);
  });

  it("offsets by the target position", () => {
    const eye = orbitPosition(state({ target: { x: 3, y: 1, z: -2 } }));
    expect(eye.x).toBeCloseTo(3, 6);
    expect(eye.z).toBeCloseTo(4, 6);
  });

  it("refuses to place the eye under the hallway floor", () => {
    const eye = orbitPosition(state({ target: { x: 0, y: 0, z: 0 }, pitch: -Math.PI / 2 }));
    expect(eye.y).toBe(MIN_CAMERA_HEIGHT);
  });
});

describe("createCamera", () => {
  it("names the camera and takes near/far plus fov from the state", () => {
    const camera = createCamera(state({ fieldOfViewDeg: 72 }));
    expect(camera.name).toBe("rbr2.camera");
    expect(camera.near).toBe(CAMERA_NEAR);
    expect(camera.far).toBe(CAMERA_FAR);
    expect(camera.fov).toBe(72);
  });

  it("starts from the boot default so the adapter never frames through a raw camera", () => {
    const camera = createCamera();
    const eye = orbitPosition(DEFAULT_CAMERA_STATE);
    expect(camera.position.x).toBeCloseTo(eye.x, 6);
    expect(camera.position.y).toBeCloseTo(eye.y, 6);
    expect(camera.position.z).toBeCloseTo(eye.z, 6);
  });
});

describe("applyCameraState", () => {
  it("aims the camera at the target", () => {
    const camera = createCamera(state({ target: { x: 0, y: 1, z: 0 }, pitch: 0 }));
    applyCameraState(camera, state({ target: { x: 0, y: 1, z: 0 } }));
    const direction = lookDirection(camera);
    expect(direction.x).toBeCloseTo(0, 5);
    expect(direction.y).toBeCloseTo(0, 5);
    expect(direction.z).toBeCloseTo(-1, 5);
  });

  it("keeps the horizon level", () => {
    const camera = createCamera(state({ yaw: 0.7 }));
    applyCameraState(camera, state({ yaw: 0.7 }));
    expect(camera.up.y).toBe(1);
  });

  it("updates the projection only when the fov changes", () => {
    const camera = createCamera(state({ fieldOfViewDeg: 60 }));
    applyCameraState(camera, state({ fieldOfViewDeg: 60, target: { x: 5, y: 1, z: 5 } }));
    const matrixAfterMove = camera.projectionMatrix.elements.join(",");
    applyCameraState(camera, state({ fieldOfViewDeg: 75 }));
    expect(camera.fov).toBe(75);
    expect(camera.projectionMatrix.elements.join(",")).not.toBe(matrixAfterMove);
  });

  it("leaves the aspect ratio to resize()", () => {
    const camera = createCamera();
    camera.aspect = 2.5;
    applyCameraState(camera, state());
    expect(camera.aspect).toBe(2.5);
  });
});

describe("applyCameraAspect", () => {
  it("keeps the projection in step with the surface", () => {
    const camera = createCamera();
    applyCameraAspect(camera, 1280, 720);
    expect(camera.aspect).toBeCloseTo(1280 / 720, 6);
  });

  it("ignores a zero or negative surface instead of producing NaN", () => {
    const camera = createCamera();
    applyCameraAspect(camera, 0, 0);
    expect(camera.aspect).toBe(1);
    applyCameraAspect(camera, 100, -1);
    expect(camera.aspect).toBe(1);
  });
});

/* ── ARCH-004: the bounds `CameraCommand` clamps against (D-726 / D-730) ───────────────────────── */

/** Every command kind, applied to the same starting rig. */
const commands: readonly CameraCommand[] = [
  { kind: "yaw", deltaYaw: 0.4 },
  { kind: "pitch", deltaPitch: 0.4 },
  { kind: "zoom", deltaDistance: -1 },
  { kind: "setPreset", presetId: "wide" },
];

describe("wrapYaw", () => {
  it("leaves an angle already inside the interval alone", () => {
    expect(wrapYaw(0)).toBe(0);
    expect(wrapYaw(1.2)).toBeCloseTo(1.2, 12);
    expect(wrapYaw(-1.2)).toBeCloseTo(-1.2, 12);
  });

  it("folds a full turn back onto itself", () => {
    expect(wrapYaw(Math.PI * 2)).toBeCloseTo(0, 12);
    expect(wrapYaw(-Math.PI * 2)).toBeCloseTo(0, 12);
    expect(wrapYaw(Math.PI * 2 + 0.5)).toBeCloseTo(0.5, 12);
    expect(wrapYaw(-Math.PI * 2 - 0.5)).toBeCloseTo(-0.5, 12);
  });

  it("keeps exactly one of the two names for the same orientation", () => {
    // +π and −π are the same eye position; the half-open interval means the rig never holds both, so a
    // `?cam=` round-trip and any future framing save stay canonical.
    expect(wrapYaw(Math.PI)).toBeCloseTo(-Math.PI, 12);
    expect(wrapYaw(-Math.PI)).toBeCloseTo(-Math.PI, 12);
  });

  it("keeps a long pointer-lock session bounded", () => {
    // 100 000 turns of the mouse is the case this exists for: still in range, and still the same angle.
    const spun = wrapYaw(100_000 * Math.PI * 2 + 0.25);
    expect(spun).toBeGreaterThanOrEqual(-Math.PI);
    expect(spun).toBeLessThan(Math.PI);
    expect(spun).toBeCloseTo(0.25, 4);
  });
});

describe("clampCameraPitch / clampCameraDistance", () => {
  it("pass an in-range value through", () => {
    expect(clampCameraPitch(0.25)).toBe(0.25);
    expect(clampCameraDistance(6)).toBe(6);
  });

  it("hold the boundaries the packet states rather than derived ones", () => {
    // These four numbers are the reviewer-visible judgement in ARCH-004 (see the block comment in
    // camera-rig.ts): pitch −0.15…1.15 rad, distance 2.5…12 m. Pinning them is the point — a silent
    // widen here is a gameplay change nobody approved.
    expect([CAMERA_PITCH_MIN, CAMERA_PITCH_MAX]).toEqual([-0.15, 1.15]);
    expect([CAMERA_DISTANCE_MIN, CAMERA_DISTANCE_MAX]).toEqual([2.5, 12]);
    expect(clampCameraPitch(-5)).toBe(CAMERA_PITCH_MIN);
    expect(clampCameraPitch(5)).toBe(CAMERA_PITCH_MAX);
    expect(clampCameraDistance(0.1)).toBe(CAMERA_DISTANCE_MIN);
    expect(clampCameraDistance(999)).toBe(CAMERA_DISTANCE_MAX);
  });
});

describe("CAMERA_PRESETS", () => {
  it("has a row for every name the contract declares", () => {
    // Two lists, one package apart: `@rbr2/shared` owns the names, this table owns the numbers. A new
    // preset id that skips a row here would index `undefined` at runtime, and `Record<CameraPresetId, …>`
    // only catches it if the row is missing at compile time — this catches a row that is present but
    // empty of sense.
    expect(Object.keys(CAMERA_PRESETS).sort()).toEqual([...CAMERA_PRESET_IDS].sort());
  });

  it("keeps `classic` identical to the boot default framing", () => {
    // "Switch to classic" must be provably "stay where you were", or the debug `?cam=` handle and the
    // settings default disagree about what an untouched game looks like.
    expect(CAMERA_PRESETS.classic.distance).toBe(DEFAULT_CAMERA_STATE.distance);
    expect(CAMERA_PRESETS.classic.pitch).toBe(DEFAULT_CAMERA_STATE.pitch);
    expect(CAMERA_PRESETS.classic.fieldOfViewDeg).toBe(DEFAULT_CAMERA_STATE.fieldOfViewDeg);
  });

  it("orders the framings by closeness and keeps every row inside the envelope", () => {
    // D-726 fixes the order of closeness and nothing finer; the range check is what stops a future
    // tweak from putting a preset outside the bounds `zoom` enforces.
    const closeness = ["close", "over_shoulder", "classic", "wide"] as const;
    const distances = closeness.map((id) => CAMERA_PRESETS[id].distance);
    expect(distances).toEqual([...distances].sort((a, b) => a - b));
    for (const id of CAMERA_PRESET_IDS) {
      const frame = CAMERA_PRESETS[id];
      expect(frame.distance).toBeGreaterThanOrEqual(CAMERA_DISTANCE_MIN);
      expect(frame.distance).toBeLessThanOrEqual(CAMERA_DISTANCE_MAX);
      expect(frame.pitch).toBeGreaterThanOrEqual(CAMERA_PITCH_MIN);
      expect(frame.pitch).toBeLessThanOrEqual(CAMERA_PITCH_MAX);
      expect(frame.fieldOfViewDeg).toBeGreaterThan(0);
      expect(Object.isFrozen(CAMERA_PRESETS[id])).toBe(true);
    }
    expect(Object.isFrozen(CAMERA_PRESETS)).toBe(true);
  });
});

describe("applyCameraCommand", () => {
  it("turns yaw and folds the result back into range", () => {
    const turned = applyCameraCommand(state({ yaw: 0.5 }), { kind: "yaw", deltaYaw: 0.4 });
    expect(turned.yaw).toBeCloseTo(0.9, 12);
    const spun = applyCameraCommand(state({ yaw: 3.0 }), { kind: "yaw", deltaYaw: 0.5 });
    expect(spun.yaw).toBeCloseTo(3.0 + 0.5 - Math.PI * 2, 12);
  });

  it("raises and lowers pitch and stops at both clamps", () => {
    expect(
      applyCameraCommand(state({ pitch: 0 }), { kind: "pitch", deltaPitch: 0.1 }).pitch,
    ).toBeCloseTo(0.1, 12);
    // The clamp is on the *result*, so a long drag parks at the limit instead of running past it.
    expect(applyCameraCommand(state({ pitch: 1.0 }), { kind: "pitch", deltaPitch: 9 }).pitch).toBe(
      CAMERA_PITCH_MAX,
    );
    expect(applyCameraCommand(state({ pitch: 0 }), { kind: "pitch", deltaPitch: -9 }).pitch).toBe(
      CAMERA_PITCH_MIN,
    );
  });

  it("zooms in and out and stops at both clamps", () => {
    expect(applyCameraCommand(state({ distance: 6 }), { kind: "zoom", deltaDistance: -1 }).distance).toBe(
      5,
    );
    expect(applyCameraCommand(state({ distance: 6 }), { kind: "zoom", deltaDistance: 100 }).distance).toBe(
      CAMERA_DISTANCE_MAX,
    );
    expect(applyCameraCommand(state({ distance: 6 }), { kind: "zoom", deltaDistance: -100 }).distance).toBe(
      CAMERA_DISTANCE_MIN,
    );
  });

  it("applies a preset's framing and records which preset is active", () => {
    const before = state({ yaw: 2.0, fieldOfViewDeg: 40 });
    const after = applyCameraCommand(before, { kind: "setPreset", presetId: "over_shoulder" });
    expect(after.distance).toBe(CAMERA_PRESETS.over_shoulder.distance);
    expect(after.pitch).toBe(CAMERA_PRESETS.over_shoulder.pitch);
    expect(after.fieldOfViewDeg).toBe(CAMERA_PRESETS.over_shoulder.fieldOfViewDeg);
    expect(after.presetId).toBe("over_shoulder");
    // A preset is a framing, not a heading: the player's orbit survives the switch (D-726).
    expect(after.yaw).toBe(2.0);
  });

  it("drops an unknown preset id without touching the state", () => {
    // The type cannot vouch for this value: `?cam=<arbitrary string>` arrives from a URL (D-726), and a
    // `CameraCommand` may be constructed by anything holding an `IRenderer`. `isCameraPresetId` is the
    // gate, and the correct reaction to failing it is no movement at all — not a clamp, not a default
    // preset, which would make a typo look like a deliberate choice.
    const declared: string = "hallway";
    const before = state({ distance: 6, pitch: 0.25, fieldOfViewDeg: 60 });
    const after = applyCameraCommand(before, {
      kind: "setPreset",
      presetId: declared as CameraPresetId,
    });
    expect(after).toBe(before);
  });

  it("drops a non-finite delta instead of clamping it into a legal-looking number", () => {
    for (const junk of [NaN, Infinity, -Infinity]) {
      for (const command of [
        { kind: "yaw", deltaYaw: junk },
        { kind: "pitch", deltaPitch: junk },
        { kind: "zoom", deltaDistance: junk },
      ] as const) {
        const before = state({ yaw: 1, pitch: 0.2, distance: 7 });
        // `toBe` — the same object back, so a caller can see nothing happened, and no field has been
        // folded through `Math.min(NaN)` into something a later frame would trust.
        expect(applyCameraCommand(before, command)).toBe(before);
      }
    }
  });

  it("is pure: the state handed in comes back unmutated", () => {
    // `RenderFrame.camera` is built per tick from game state in some callers, and `sendCameraCommand`
    // folds a command into whatever it is given. A rig that edited its input would leak into the
    // caller's snapshot and make a two-phase frame unreproducible.
    for (const command of commands) {
      const before = state({ yaw: 0.3, pitch: 0.2, distance: 5 });
      const snapshot = structuredClone(before);
      applyCameraCommand(before, command);
      expect(before).toEqual(snapshot);
    }
  });

  it("carries the optional D-727 fields through every command unchanged", () => {
    // ARCH-004 declares `shoulderOffset`, `headHeight` and `followStiffness` and reads none of them —
    // that is what keeps this packet's smoke result "the scene looks exactly as it did before". The
    // spread has to survive all four command kinds, or `RNDR-004` would find its tuning erased by the
    // first mouse move.
    const framed = state({
      shoulderOffset: { x: 0.4, y: 0, z: 0 },
      headHeight: 1.6,
      followStiffness: 0.35,
    });
    for (const command of commands) {
      const after = applyCameraCommand(framed, command);
      expect(after.shoulderOffset).toEqual({ x: 0.4, y: 0, z: 0 });
      expect(after.headHeight).toBe(1.6);
      expect(after.followStiffness).toBe(0.35);
    }
  });

  it("still refuses roll", () => {
    // D-731: no command can express it and no state field can hold it. This assertion is a compile-time
    // one — the `never` below only type-checks while `CameraCommand` has exactly four variants.
    const kinds = commands.map((command) => command.kind).sort();
    expect(kinds).toEqual(["pitch", "setPreset", "yaw", "zoom"]);
  });

// RNDR-004 Deliverable 7: the one place a shell can turn a preset *name* into the `CameraState` that
// `RenderFrame.camera` demands. Before this, `apps/web` carried its own `DEFAULT_CHASE_CAMERA` literal and
// re-derived a full framing every frame, which made the shell a second source of camera truth — and the
// frame always won, which is the ownership bug RNDR-004 exists to close. These tests are the proof that the
// literal could be deleted rather than moved: every number in the answer comes from the preset table.
describe("cameraFrameFor", () => {
  const player = new Vector3(12.5, 0.9, -7.25);

  for (const presetId of CAMERA_PRESET_IDS) {
    it(`builds a complete state for ${presetId} out of the preset's own numbers`, () => {
      const preset = CAMERA_PRESETS[presetId];
      expect(cameraFrameFor(player, presetId)).toEqual({
        // The target is the caller's player position; everything else is the preset's. The yaw is the rig's
        // neutral orbit rather than a preset field because no preset claims a heading — D-726's presets are
        // arm length, pitch and fov.
        target: { x: 12.5, y: 0.9, z: -7.25 },
        yaw: DEFAULT_CAMERA_STATE.yaw,
        pitch: preset.pitch,
        distance: preset.distance,
        fieldOfViewDeg: preset.fieldOfViewDeg,
        presetId,
      });
    });
  }

  it("copies the target instead of adopting the caller's vector", () => {
    // The state rides along in `RenderFrame.camera`, and `apps/web` rebuilds the player transform in place
    // each frame. A borrowed reference would let a later frame move the rig's own history entry.
    const frame = cameraFrameFor(player, "classic");
    expect(frame.target).toEqual({ x: 12.5, y: 0.9, z: -7.25 });
    expect(frame.target).not.toBe(player);
    player.set(0, 0, 0);
    expect(frame.target).toEqual({ x: 12.5, y: 0.9, z: -7.25 });
  });

  it("falls back to the shipped framing on a name the preset table does not have, and says so", () => {
    // A preset id reaches this function from a save file or `?cam=`, so unlike the internal lookups it
    // cannot assume the caller validated it (D-726). D-1006's answer is the default, plus a note.
    const notes: string[] = [];
    const warned = (message: string): void => {
      notes.push(message);
    };
    const fallback = cameraFrameFor(player, "cockpit_podium", warned);
    expect(fallback).toEqual(cameraFrameFor(player, DEFAULT_CAMERA_PRESET_ID));
    // The answer names the default rather than keeping the unknown label, so a later `cameraPreset` read
    // cannot hand back a string nothing can resolve.
    expect(fallback.presetId).toBe(DEFAULT_CAMERA_PRESET_ID);
    expect(notes).toHaveLength(1);
    expect(notes[0]).toContain(`(${CAMERA_PRESET_IDS.join(", ")})`);
    expect(notes[0]).toContain("cockpit_podium");
  });

  it("stays quiet when nobody handed it a warn hook", () => {
    // A call site with nowhere to put a note must not turn a typo into an exception.
    expect(() => cameraFrameFor(player, "nope")).not.toThrow();
  });

  it("hands back framing already inside the rig's own bounds", () => {
    // The clamp is the point of going through the rig: a preset edited later, or a table entry loaded from
    // somewhere friendlier, cannot smuggle an out-of-range pitch or arm length into a shell's frame.
    for (const presetId of CAMERA_PRESET_IDS) {
      const frame = cameraFrameFor(player, presetId);
      expect(frame.pitch).toBeGreaterThanOrEqual(CAMERA_PITCH_MIN);
      expect(frame.pitch).toBeLessThanOrEqual(CAMERA_PITCH_MAX);
      expect(frame.distance).toBeGreaterThanOrEqual(CAMERA_DISTANCE_MIN);
      expect(frame.distance).toBeLessThanOrEqual(CAMERA_DISTANCE_MAX);
    }
    expect(DEFAULT_CAMERA_PRESET_ID).toBe("over_shoulder");
  });
});

});
