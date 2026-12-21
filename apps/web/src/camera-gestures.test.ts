import { describe, expect, it } from "vitest";
import type { CameraCommand, Vector3 } from "@rbr2/shared";
import {
  attachPointerLockRequest,
  cameraGestureCommands,
  type CameraGestureSample,
  CAMERA_ORBIT_RADIANS_PER_PIXEL,
  CAMERA_PITCH_RADIANS_PER_PIXEL,
  CAMERA_ZOOM_METERS_PER_WHEEL_PIXEL,
  MAX_GESTURE_PIXELS_PER_TICK,
  type PointerLockRequestTarget,
} from "./camera-gestures";

/**
 * `PLY-003` — the player's camera gestures as `CameraCommand`s.
 *
 * `docs/ws3/01_sequence.md` row 9 is the requirement: "LMB drag + pointer-lock drag → yaw/pitch; wheel → zoom
 * inside preset clamp; **nothing else sends camera commands**". This file pins the mapper half of that —
 * `boot.test.ts` pins that the composition root actually sends what this returns,
 * `packages/render-three/src/camera-rig.test.ts` already pins that the rig clamps what these accumulate, and
 * `test/camera-gesture-camera.test.ts` is the one place both halves can be named at once: it drives a booted game
 * and reads the yaw, pitch and distance the real rig ended up with. Those four files, not any one of them, are
 * what stop the two sign conventions drifting apart — `eslint.config.js:196-219` bars a test under `apps/**`
 * from importing `@rbr2/render-three`, so the cross-check cannot live here. The division is D-730: this layer
 * may say "the player asked for 0.05 radians", never "the camera is at 1.2 radians".
 *
 * So there are no camera numbers in these expectations — no yaw, no pitch, no distance, no clamp. Every
 * assertion is about a command delta's sign, size, order, or absence, which is what makes a sign error (the
 * failure mode a headless test cannot see and a player feels immediately) fail loudly here.
 */

/** The wheel answer when the player is not scrolling — `KeyboardMouseInput.wheelDelta()`'s idle value. */
const NO_WHEEL: CameraGestureSample["wheel"] = { x: 0, y: 0, z: 0 };

/**
 * One tick's samples, spelled out axis by axis so each case names only what it exercises.
 *
 * The sample is named through `CameraGestureSample` rather than `@rbr2/input`'s own types because this project's
 * tests may not import that package (eslint.config.js) — and the mapper's port, not the adapter's, is what
 * belongs under test here.
 */
function gesture(
  look: Partial<Vector3> = {},
  wheel: Partial<CameraGestureSample["wheel"]> = {},
): CameraGestureSample {
  return {
    look: { x: 0, y: 0, z: 0, ...look },
    wheel: { ...NO_WHEEL, ...wheel },
  };
}

describe("camera gesture → command mapping (PLY-003)", () => {
  it("sends no command at all when the player did nothing", () => {
    // The idle case is the one that runs 59 times a second, so it is the one that must be provably silent: a
    // mapper that emitted a zero yaw every tick would hand the rig a command stream and, with easing in the rig,
    // a camera that never settles.
    expect(cameraGestureCommands(gesture())).toEqual([]);
  });

  it("turns the camera right for a rightward drag, which is a negative yaw delta", () => {
    // The rig's view direction is `(−sin yaw, 0, −cos yaw)` (`orbitPosition` aims the eye back at the target),
    // so turning the view right is yaw *decreasing*. A mapper that dropped the minus sign orbits the wrong way
    // round — the classic inverted camera, and the reason this is its own case rather than a line in a table.
    const [command] = cameraGestureCommands(gesture({ x: 120 }));

    expect(command).toEqual({ kind: "yaw", deltaYaw: -120 * CAMERA_ORBIT_RADIANS_PER_PIXEL });
    if (command?.kind === "yaw") expect(command.deltaYaw).toBeLessThan(0);
  });

  it("tilts the camera down for a downward drag, which is a positive pitch delta", () => {
    // Screen-y grows downward, and the rig's `pitch` is the eye's elevation above the target — lifting the eye is
    // what tips the view down. So a down drag is a positive delta, and pointer and view travel the same way.
    const [command] = cameraGestureCommands(gesture({ y: 80 }));

    expect(command).toEqual({ kind: "pitch", deltaPitch: 80 * CAMERA_PITCH_RADIANS_PER_PIXEL });
    if (command?.kind === "pitch") expect(command.deltaPitch).toBeGreaterThan(0);
  });

  it("sends yaw before pitch when one drag did both", () => {
    // Yaw and pitch deltas do not commute — each is applied about the frame the previous one left behind — so
    // the order a diagonal drag sends them in is a decision, and `docs/ws3/01_sequence.md` row 9 states yaw
    // first. The rig has no opinion; whoever sends decides, and here it is pinned.
    expect(cameraGestureCommands(gesture({ x: 100, y: 40 })).map((command) => command.kind)).toEqual([
      "yaw",
      "pitch",
    ]);
  });

  it("zooms out for a downward wheel notch and in for an upward one", () => {
    // `CameraCommand`'s zoom variant adds metres of distance (`packages/shared/src/renderer.ts:232-236`), and
    // `@rbr2/input` normalises the wheel so positive `y` is the scroll away from the user. Scrolling down — the
    // scroll that asks for more of the level — must therefore widen the shot.
    const [down] = cameraGestureCommands(gesture({}, { y: 40 }));
    const [up] = cameraGestureCommands(gesture({}, { y: -40 }));

    expect(down).toEqual({ kind: "zoom", deltaDistance: 40 * CAMERA_ZOOM_METERS_PER_WHEEL_PIXEL });
    expect(up).toEqual({ kind: "zoom", deltaDistance: -40 * CAMERA_ZOOM_METERS_PER_WHEEL_PIXEL });
    if (down?.kind === "zoom") expect(down.deltaDistance).toBeGreaterThan(0);
  });

  it("keeps the orbit and the zoom independent", () => {
    // One gesture, one command. A drag that happens to sit next to a scroll must not tilt the shot, and a scroll
    // must not spin the player — the three commands exist separately (`packages/shared/src/renderer.ts:232-236`) for this reason.
    expect(cameraGestureCommands(gesture({ x: 60 })).map((c) => c.kind)).toEqual(["yaw"]);
    expect(cameraGestureCommands(gesture({ y: 60 })).map((c) => c.kind)).toEqual(["pitch"]);
    expect(cameraGestureCommands(gesture({}, { y: 40 })).map((c) => c.kind)).toEqual(["zoom"]);
  });

  it("reads no camera command from `look.z` or from the wheel's other axes", () => {
    // The adapter fills `look.z` with zero, and the wheel's horizontal and page-mode motion are normalised onto
    // axes the camera contract has nothing for. If a future axis ever carries data it is dropped here rather than
    // guessed at: row 9's "nothing else sends camera commands" is about gestures as well as systems.
    expect(cameraGestureCommands(gesture({ z: 500 }))).toEqual([]);
    expect(cameraGestureCommands(gesture({}, { x: 500, z: 500 }))).toEqual([]);
  });

  it("applies exactly the documented placeholder sensitivities", () => {
    // D-815: a tuning value the canon does not name is a labelled placeholder, and the label is the
    // degrees-per-pixel and metres-per-notch numbers in `camera-gestures.ts`. Pinning the numbers is what makes a
    // sensitivity change a deliberate edit with a diff rather than a stray decimal.
    expect(CAMERA_ORBIT_RADIANS_PER_PIXEL).toBeCloseTo((0.25 * Math.PI) / 180, 12);
    expect(CAMERA_PITCH_RADIANS_PER_PIXEL).toBeCloseTo((0.25 * Math.PI) / 180, 12);
    expect(CAMERA_ZOOM_METERS_PER_WHEEL_PIXEL).toBeCloseTo(0.005, 12);
    // One notch is `WHEEL_LINE_PIXELS` (40) of @rbr2/input's normalised units → a fifth of a metre.
    const [notch] = cameraGestureCommands(gesture({}, { y: 40 }));
    if (notch?.kind !== "zoom") throw new Error("a wheel notch must produce a zoom command");
    expect(notch.deltaDistance).toBeCloseTo(0.2, 12);
  });

  it("caps an impossible single-tick delta instead of orbiting the player twice round the block", () => {
    // Not a sensitivity control — a nonsense guard. A mid-drag window resize or a pointer lock granted mid-drag
    // changes the coordinate system under `pointerTranslation`, and the adapter's diff can come back enormous.
    // Yaw only wraps in the rig, so without a cap that is a legal command for a 400 000° snap.
    const [capped] = cameraGestureCommands(gesture({ x: 1_000_000 }));
    const [atCap] = cameraGestureCommands(gesture({ x: MAX_GESTURE_PIXELS_PER_TICK }));

    expect(capped).toEqual(atCap);
    if (capped?.kind !== "yaw") throw new Error("the cap must still be an orbit command");
    expect(capped.deltaYaw).toBeCloseTo(-MAX_GESTURE_PIXELS_PER_TICK * CAMERA_ORBIT_RADIANS_PER_PIXEL, 12);
  });

  it("drops a non-finite delta rather than forwarding it", () => {
    // The rig's own rule, applied one layer up: "invalid input is dropped, never clamped"
    // (packages/render-three/src/camera-rig.ts:243-254). Nothing upstream is expected to produce these, which is
    // exactly why the mapper must not turn one into a huge delta.
    expect(cameraGestureCommands(gesture({ x: Number.NaN, y: Number.POSITIVE_INFINITY }))).toEqual([]);
    expect(cameraGestureCommands(gesture({}, { y: Number.NaN }))).toEqual([]);
  });

  it("is a pure function of one tick's samples", () => {
    // Nothing here may remember the last gesture: the camera's state is the rig's, and a mapper with memory is
    // the first step back to a camera inside `apps/web` (D-730's rejected alternative).
    const first = cameraGestureCommands(gesture({ x: 30, y: 12 }, { y: 16 }));
    const second = cameraGestureCommands(gesture({ x: 30, y: 12 }, { y: 16 }));

    expect(second).toEqual(first);
    expect(second).toHaveLength(3);
    const kinds = second.map((command: CameraCommand) => command.kind);
    expect(kinds).toEqual(["yaw", "pitch", "zoom"]);
  });
});

/**
 * The pointer-lock half, exercised without a browser. `docs/packets/INP-001.md:363` puts the *request* here in
 * `apps/web`, and INP-001's own note is the constraint these cases hold to: "a denied lock is a degraded input
 * mode, not a failure" — the camera must still orbit by the unlocked client-coordinate diff. So these cases are
 * about when the request is made and what the shell says when it cannot be, never about whether a browser
 * granted it.
 */

/** A canvas-shaped recorder: `addEventListener`/`removeEventListener`/`requestPointerLock`, nothing else. */
interface FakeCanvas extends PointerLockRequestTarget {
  readonly types: string[];
  readonly requests: number[];
  listener: ((event: unknown) => void) | null;
  rejectWith?: Error;
  throwOnRequest?: boolean;
}

function fakeCanvas(options: { requestPointerLock?: boolean } = {}): FakeCanvas {
  const canvas: FakeCanvas = {
    types: [],
    requests: [],
    listener: null,
    addEventListener(type, listener) {
      canvas.types.push(type);
      canvas.listener = listener as (event: unknown) => void;
    },
    removeEventListener(type) {
      // `types` is readonly on the interface, so it is edited in place rather than reassigned.
      const index = canvas.types.indexOf(type);
      if (index >= 0) canvas.types.splice(index, 1);
      canvas.listener = null;
    },
  };
  if (options.requestPointerLock !== false) {
    canvas.requestPointerLock = (): void => {
      canvas.requests.push(canvas.requests.length);
      if (canvas.throwOnRequest === true) throw new Error("the lock API is not available");
      if (canvas.rejectWith !== undefined) return Promise.reject(canvas.rejectWith) as unknown as void;
    };
  }
  return canvas;
}

/** Fires the helper's listener the way a browser would, with the two `MouseEvent` fields it reads. */
function click(canvas: FakeCanvas, button: number): void {
  canvas.listener?.({ button });
}

describe("pointer-lock request (PLY-003)", () => {
  it("asks for the lock on a left-click of the canvas and says what it wired up", () => {
    const canvas = fakeCanvas();
    const lines: string[] = [];
    attachPointerLockRequest({ canvas, isLocked: () => false, report: (line) => lines.push(line) });

    expect(canvas.types).toEqual(["mousedown"]);
    click(canvas, 0);
    expect(canvas.requests).toHaveLength(1);
    // D-804: said out loud rather than silently degraded, so the difference between "locked" and "dragging" is
    // visible in the boot report rather than discovered later as a bug report about how the camera feels.
    expect(lines.join("\n")).toMatch(/pointer lock/i);
  });

  it("leaves the page alone for a right- or middle-click", () => {
    // Only the left button is bound to the camera. Locking on a right-click would swallow a context menu the
    // player expects, and the input package's own rule is that an unbound button contributes nothing
    // (`packages/input/src/keyboard-mouse.ts:276-283`).
    const canvas = fakeCanvas();
    attachPointerLockRequest({ canvas, isLocked: () => false, report: () => undefined });

    click(canvas, 2);
    click(canvas, 1);
    expect(canvas.requests).toHaveLength(0);
  });

  it("does not ask again while the pointer is already locked", () => {
    // While locked, every click is a click on the game, and clicking must not re-enter a lock the browser holds.
    // `pointerLocked()` is the adapter's answer — the same answer the unlocked-diff fallback switches on, so the
    // two halves of the camera gesture cannot disagree about which mode they are in.
    const canvas = fakeCanvas();
    attachPointerLockRequest({ canvas, isLocked: () => true, report: () => undefined });

    click(canvas, 0);
    click(canvas, 0);
    expect(canvas.requests).toHaveLength(0);
  });

  it("reports a denied request once, in words that say the camera still works", () => {
    // Pointer lock is transient-user-gesture-gated, so this is the realistic failure: the request rejects, or in
    // an iframe without `allow="pointer-lock"` it rejects outright. The player keeps an orbiting camera either
    // way, so what is owed is a line in the boot report — and only one, however many clicks refuse.
    const canvas = fakeCanvas();
    canvas.rejectWith = new Error("pointer lock refused by the embedder");
    const lines: string[] = [];
    attachPointerLockRequest({ canvas, isLocked: () => false, report: (line) => lines.push(line) });

    click(canvas, 0);
    click(canvas, 0);
    return Promise.resolve().then(() => {
      expect(lines.filter((line) => /refused pointer lock/i.test(line))).toHaveLength(1);
      expect(lines.join("\n")).toMatch(/left-drag still orbits/i);
    });
  });

  it("survives a request that throws synchronously instead of taking the boot down", () => {
    // `requestPointerLock` has thrown synchronously in some browser builds, and a polyfill may. One click
    // handler throwing must not become a page whose game never started, and the boot report is where it shows up.
    const canvas = fakeCanvas();
    canvas.throwOnRequest = true;
    const lines: string[] = [];
    expect(() => {
      attachPointerLockRequest({ canvas, isLocked: () => false, report: (line) => lines.push(line) });
      click(canvas, 0);
    }).not.toThrow();
    expect(lines.join("\n")).toMatch(/failed/i);
  });

  it("says so, and attaches nothing, on a canvas with no lock to request", () => {
    // A DOM node in a test runner, or a browser that has since removed the method: the mapper is the same code
    // either way, which is the point of the fallback. No listener is added because there is nothing for it to do.
    const canvas = fakeCanvas({ requestPointerLock: false });
    const lines: string[] = [];
    attachPointerLockRequest({ canvas, isLocked: () => false, report: (line) => lines.push(line) });

    expect(canvas.types).toEqual([]);
    expect(lines.join("\n")).toMatch(/no requestPointerLock/i);
  });

  it("stops asking once disposed", () => {
    // `main.ts` re-boots on hot reload, so a listener left on the canvas would fire a lock request for a game
    // that has already been thrown away. Disposing twice is what `main.ts` does on an early teardown.
    const canvas = fakeCanvas();
    const handle = attachPointerLockRequest({ canvas, isLocked: () => false, report: () => undefined });
    click(canvas, 0);
    handle.dispose();

    expect(canvas.types).toEqual([]);
    expect(canvas.listener).toBeNull();
    handle.dispose();
  });
});

