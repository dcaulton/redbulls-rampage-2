import type { CameraCommand, Vector3 } from "@rbr2/shared";
import type { WheelDeltaSample } from "@rbr2/input";

/**
 * The player's camera gestures, expressed as renderer commands (`PLY-003`).
 *
 * This is the whole of `apps/web`'s camera job. D-730 (`docs/ws3/00_decisions.md:128-132`) splits the camera into
 * "gesture → command delta at the input layer; command → camera state in the renderer; the renderer stays
 * policy-free and keeps only the clamps", and D-730's rejected alternative is exactly the design this file
 * must not slide back into — a camera rig inside `apps/web` with `@rbr2/render-three` behind it. So nothing
 * here holds a yaw, a pitch or a distance. It reads the two samples `@rbr2/input` produces per tick and
 * turns them into `CameraCommand`s; {@link ./boot} sends them and nothing else does.
 *
 * The direction split is the one `docs/ws3/01_sequence.md` row 9 pins and D-730 records
 * (`docs/ws3/00_decisions.md:130-132`: the mouse/wheel events "are captured in `apps/web`'s input layer and
 * translated into `CameraCommand`s — the renderer stays policy-free and keeps only the clamps"):
 *
 *   - `@rbr2/input` — raw DOM translation, pointer-lock state, the unlocked client-coordinate diff, the
 *     per-tick `look` integral and the per-tick `wheelDelta()` integral. It owns nothing about the camera.
 *   - `apps/web` (this file plus `boot.ts`) — samples those two integrals once per fixed tick, scales them
 *     into command deltas, requests pointer lock, and stops sending gestures while a cutscene holds the sim.
 *   - `@rbr2/render-three` — camera state, yaw wrap, pitch clamp, the preset's distance range, occlusion,
 *     easing, presets, and which framing source holds authority (RNDR-004).
 *
 * Deliberately absent, because all of it is the rig's: clamping pitch, wrapping yaw, distance limits, easing,
 * presets, sensitivity persistence, inversion, and any second copy of a camera number (RNDR-004 deleted
 * `playerCameraOrbit.ts` for exactly that). Inverting the look means one minus sign in this file, not a
 * player setting — a settings UI is a later packet.
 *
 * Sign conventions, stated because the tests pin them and a sign error is invisible in a headless test and
 * immediately obvious to a player. The frame is the rig's own: `orbitPosition` puts the eye at
 * `target + distance · (sin yaw · cos pitch, sin pitch, cos yaw · cos pitch)` and aims it back at the target,
 * so the view direction is `(−sin yaw, 0, −cos yaw)` — a bigger yaw turns the view left, a bigger pitch lifts
 * the eye and tips the view down.
 *
 *   - `look.x` is the pointer's screen-x delta; dragging right is +x. Turning the view right is yaw
 *     *decreasing* in that frame, so the command is `{ kind: "yaw", deltaYaw: -look.x · radiansPerPixel }`:
 *     pointer and view travel the same way.
 *   - `look.y` is the pointer's screen-y delta, and screen-y grows downward. Lifting the eye is what tips the
 *     view down, so a drag down is a *positive* `deltaPitch` — pointer and view agree again. The gesture is
 *     direct rather than inverted; an inversion toggle is a settings packet, not a second sign in this file.
 *   - `wheel.y` is the adapter's normalised wheel delta, positive for the scroll usually read as "down".
 *     `{ kind: "zoom", deltaDistance }` adds to `CameraState.distance`, and `orbitPosition` sits `distance`
 *     out from the target, so positive means further away: scrolling down zooms out.
 *   - `yaw` and `pitch` stay separate commands, because the rig keeps them separate (`applyCameraCommand` in
 *     `packages/render-three/src/camera-rig.ts`) and clamps the pitch it accumulates while yaw only wraps — a
 *     gesture that overshoots the zenith stops at the limit instead of flipping the world over.
 *
 * `camera-gestures.test.ts` pins all three signs at this file's output, and
 * `test/camera-gesture-camera.test.ts` pins what the booted rig does with them — the two halves are tested apart
 * because `eslint.config.js:196-219` lets a test under `apps/**` import only `@rbr2/shared`, `@rbr2/testing`,
 * `@rbr2/game-core` and `@rbr2/ui` — neither `@rbr2/render-three` nor `@rbr2/input`, so no unit file here can
 * hold both halves — which is the only reason a sign claim written here is worth anything.
 */

/** Degrees of camera rotation per CSS pixel of pointer movement — the conversion the constants below use. */
const RADIANS_PER_DEGREE = Math.PI / 180;

/**
 * Yaw radians per pixel of horizontal drag: 0.25°/px.
 *
 * A labelled placeholder, not canon (D-815 — "tuning values not in the canon are placeholders"). It is stated
 * in degrees because that is the unit a designer reasons in: a full 360° turn costs 1 440 px of drag, roughly
 * one sweep of a 1080p-wide window. Sensitivity is not a save setting yet, so it is a constant here rather
 * than a value that arrives from an envelope; moving it into `settings.*` is a later packet's call.
 */
export const CAMERA_ORBIT_RADIANS_PER_PIXEL = 0.25 * RADIANS_PER_DEGREE;

/**
 * Pitch radians per pixel of vertical drag: the same 0.25°/px as yaw.
 *
 * Same number on purpose — a camera that turns at different rates horizontally and vertically feels like two
 * different devices, and no canon asks for separate sensitivities. The rig clamps the pitch these accumulate
 * into; this file does not.
 */
export const CAMERA_PITCH_RADIANS_PER_PIXEL = 0.25 * RADIANS_PER_DEGREE;

/**
 * Metres of camera distance per normalised wheel pixel: 0.005 m/px.
 *
 * `@rbr2/input` normalises the wheel to CSS pixels (`packages/input/src/event-source.ts`'s
 * `WHEEL_LINE_PIXELS = 40`), so one mouse notch is about 40 units: one notch is 0.2 m, and the 2.5–12 m
 * range the camera is clamped to (`packages/render-three/src/camera-rig.ts`'s `CAMERA_DISTANCE_MIN` /
 * `CAMERA_DISTANCE_MAX`) crosses in about 48 notches. Slow enough that one accidental scroll does not swing
 * the camera across the level; the rig owns the ends of the range — `CAMERA_DISTANCE_MIN`/`_MAX` are
 * rig-global, since `over_shoulder`'s own min/max are the widest in the preset table (RNDR-004 DEV-2) — and
 * the rig's smooth zoom absorbs the steps.
 */
export const CAMERA_ZOOM_METERS_PER_WHEEL_PIXEL = 0.005;

/**
 * The most gesture a single tick may contribute, in pixels.
 *
 * This is a nonsense-gesture guard, not a sensitivity control, and the headroom says so: the fastest flick a
 * hand can make is a few thousand px/s, which at 60 ticks/s is tens of pixels per tick. A value this large
 * only ever arrives from something that is not a gesture — a window resize that jumps `clientX` mid-drag, a
 * pointer lock granted in the middle of a drag (the coordinate system changes under
 * `pointerTranslation(event, locked, last)` in `packages/input/src/event-source.ts`), or a synthetic flood.
 * Without a guard that becomes a 400 000° yaw snap: survivable numerically (yaw only wraps) and unplayable.
 */
export const MAX_GESTURE_PIXELS_PER_TICK = 1200;

/**
 * What the player's pointer did during one tick, exactly as `@rbr2/input` reports it.
 *
 * Both fields are per-tick integrals, read before the tick's `beginTick()` zeroes them: `look` is
 * `IInput.value("look")` (`packages/shared/src/input.ts:44-49` — "a pixel delta to be consumed by the camera
 * rig"; `docs/packets/INP-001.md:168` — "the accumulated pointer delta since the last `beginTick()`", and the
 * zero vector when nothing moved) and `wheel` is the concrete-class
 * `KeyboardMouseInput.wheelDelta`, which is not an action (D-737: `ActionValueMap` has no `zoom` key).
 */
export interface CameraGestureSample {
  /** Pointer translation since the last tick, in CSS pixels; `z` feeds no camera command. */
  readonly look: Vector3;
  /** Wheel motion since the last tick, in normalised CSS pixels; only `y` reaches the camera. */
  readonly wheel: WheelDeltaSample;
}

/**
 * One tick's gestures as the commands the renderer should apply, in send order.
 *
 * Returns an empty array for "the player did nothing", which is the important case: an idle camera sends
 * nothing, so no frame can accidentally drive the rig and the camera cannot drift while nobody is touching it.
 * `look.z` and `wheel.x`/`wheel.z` are read by nobody — horizontal and page-mode wheel motion is normalised by
 * the adapter and deliberately dropped here, because `CameraCommand` has nothing for it.
 *
 * Order is `yaw`, `pitch`, `zoom` — the order `docs/ws3/01_sequence.md` row 9 states them ("LMB drag +
 * pointer-lock drag → yaw/pitch; wheel → zoom inside preset clamp"). Yaw and pitch deltas do not commute, so
 * the order is pinned in `camera-gestures.test.ts` rather than left to chance.
 */
export function cameraGestureCommands(sample: CameraGestureSample): CameraCommand[] {
  const dragX = gesturePixels(sample.look.x);
  const dragY = gesturePixels(sample.look.y);
  const wheelY = gesturePixels(sample.wheel.y);

  const commands: CameraCommand[] = [];

  const deltaYaw = -dragX * CAMERA_ORBIT_RADIANS_PER_PIXEL;
  if (deltaYaw !== 0) {
    commands.push({ kind: "yaw", deltaYaw });
  }

  const deltaPitch = dragY * CAMERA_PITCH_RADIANS_PER_PIXEL;
  if (deltaPitch !== 0) {
    commands.push({ kind: "pitch", deltaPitch });
  }

  const deltaDistance = wheelY * CAMERA_ZOOM_METERS_PER_WHEEL_PIXEL;
  if (deltaDistance !== 0) {
    commands.push({ kind: "zoom", deltaDistance });
  }

  return commands;
}

/**
 * The trustworthy part of one gesture axis, in pixels.
 *
 * Invalid input is dropped rather than clamped — `packages/render-three/src/camera-rig.ts:229`'s rule,
 * "invalid input is dropped, never clamped" — and a `NaN` that reached a command would be discarded by the rig
 * anyway, so dropping it here only keeps a dead command out of the stream. Valid input is then capped by
 * {@link MAX_GESTURE_PIXELS_PER_TICK}. There is deliberately no lower dead band: a two-pixel drag is a slow,
 * careful orbit and must move the camera two pixels' worth, and the adapter already reports exact zero when
 * nothing moved.
 */
function gesturePixels(delta: number): number {
  if (!Number.isFinite(delta) || delta === 0) {
    return 0;
  }
  return Math.min(MAX_GESTURE_PIXELS_PER_TICK, Math.max(-MAX_GESTURE_PIXELS_PER_TICK, delta));
}

/**
 * The part of the canvas a pointer-lock request needs.
 *
 * Structural, for the same reason `@rbr2/input`'s own host port is (`packages/input/src/event-source.ts`'s
 * `EventListenerTarget`, 20): the unit project runs in `node` with no DOM, so `boot()`'s canvas is a plain
 * object in
 * most cases, and a seam that demanded a real `HTMLCanvasElement` would make the pointer-lock half of this
 * packet untestable here. `requestPointerLock` is optional because browsers expose it only on secure contexts
 * behind a permission the player can refuse — `docs/packets/INP-001.md:363`'s "must work with lock denied" is
 * a standing requirement on the shell, not only on the adapter.
 */
export interface PointerLockRequestTarget {
  addEventListener(type: string, listener: (event: unknown) => void): void;
  removeEventListener(type: string, listener: (event: unknown) => void): void;
  requestPointerLock?(options?: unknown): unknown;
}

/** The button that orbits the camera, and therefore the only one allowed to ask for the lock. */
const LEFT_MOUSE_BUTTON = 0;

export interface PointerLockRequestOptions {
  /** The element that receives the game's clicks — `deps.canvas` in the shipped game. */
  readonly canvas: PointerLockRequestTarget;
  /**
   * Whether the pointer already holds the lock.
   *
   * Supplied rather than read, because the shell reads no DOM state: this is `KeyboardMouseInput`'s answer —
   * the package that listens for `pointerlockchange` and publishes the state it holds on its `stats` getter
   * (`packages/input/src/keyboard-mouse.ts:381`). Boot forwards it verbatim, so the shell still reads no lock
   * state of its own.
   */
  isLocked(): boolean;
  /** Where to say what happened. Boot hands this a `messages.push`, so the boot report carries it. */
  report?(line: string): void;
}

export interface PointerLockRequestHandle {
  /** Removes the listener. Idempotent; `GameHandle.dispose` calls it. */
  dispose(): void;
}

/**
 * Asks the browser for pointer lock when the player left-clicks the game view (`PLY-003`).
 *
 * Why the shell owns this: `docs/packets/INP-001.md:363` — "Pointer lock is `PLY-003`'s to request on the
 * canvas; this packet must work with lock denied (deltas from client-coordinate diffs) and granted
 * (`movementX`/`movementY`)". A request is not a read: it carries no key, no pointer motion and no camera
 * number, and the gesture itself still comes from the adapter's `look` integral either way. That is what keeps
 * D-737 ("Only `packages/input` attaches DOM listeners; everything else consumes actions") honest — the one DOM
 * listener here exists to call `requestPointerLock()`, it inspects exactly one field (`button`), it never
 * `preventDefault`s, and it feeds nothing into the simulation. The tension between those two sentences is
 * flagged in `docs/packets/PLY-003.md`, not resolved unilaterally.
 *
 * What it deliberately does not do: exit the lock (`Escape` already hands the pointer back to the page, and the
 * `pause` action has no consumer yet), retry a refused request, or change how a gesture is read.
 */
export function attachPointerLockRequest(options: PointerLockRequestOptions): PointerLockRequestHandle {
  const canvas = options.canvas;
  const report = options.report ?? ((): void => {});

  // Nothing that can host a lock: say so once and carry on. The unlocked path is not a degraded camera — the
  // adapter diffs `clientX`/`clientY` while the orbit button is held, so row 9's gesture still works.
  if (typeof canvas.addEventListener !== "function" || typeof canvas.requestPointerLock !== "function") {
    report("camera-input: pointer lock not requested — no requestPointerLock here; left-drag still orbits");
    return { dispose: (): void => {} };
  }

  let deniedReported = false;

  const onMouseDown = (event: unknown): void => {
    // Only the orbit button may capture the pointer. A right- or middle-click belongs to the page, which is the
    // same rule `@rbr2/input` applies when it decides which buttons are the camera's (`DEFAULT_BINDINGS`).
    if (readMouseButton(event) !== LEFT_MOUSE_BUTTON) return;
    // Already locked — `pointerlockchange` has told the adapter, so asking again is noise. Before that
    // notification lands, a second click may re-request, which a browser treats as a no-op for one element.
    if (options.isLocked()) return;

    // Chrome's `requestPointerLock` has thrown synchronously in some builds, and a page polyfill can. This
    // listener runs on the click that starts a camera drag, so an error escaping here surfaces as an uncaught page
    // error in the middle of a gesture — which is why the denial is reported in words rather than thrown upward.
    let result: unknown;
    try {
      result = canvas.requestPointerLock?.();
    } catch {
      if (!deniedReported) {
        deniedReported = true;
        report("camera-input: requesting pointer lock failed; left-drag still orbits");
      }
      return;
    }
    // A browser that exposes the promise-shaped form rejects when the player refuses or the context is
    // insecure. That is a reason the camera feels different, so it is said — once, because every later click
    // would refuse the same way, and a boot report written sixty times a second is unreadable.
    if (result !== null && result !== undefined && typeof (result as PromiseLike<unknown>).then === "function") {
      void (result as PromiseLike<unknown>).then(undefined, () => {
        if (deniedReported) return;
        deniedReported = true;
        report("camera-input: the browser refused pointer lock; left-drag still orbits");
      });
    }
  };

  canvas.addEventListener("mousedown", onMouseDown);
  // Said at attach, because "the camera should orbit when I drag" is the first question this feature answers,
  // and the answer differs between a browser that will take the lock and one that will not.
  report("camera-input: left-click on the canvas requests pointer lock; drag → yaw/pitch, wheel → zoom");

  let disposed = false;
  return {
    dispose(): void {
      if (disposed) return;
      disposed = true;
      canvas.removeEventListener("mousedown", onMouseDown);
    },
  };
}

/**
 * The button a mousedown carries, read defensively.
 *
 * `@rbr2/input` owns the careful version of this (`mouseButtonCode` in `packages/input/src/event-source.ts`)
 * and does not export it — `packages/input/src/index.ts` keeps the browser seam private on purpose, because a
 * game system that reached for it had bypassed the adapter. Reading one field here serves the shell's
 * pointer-lock request only; nothing downstream sees it, and the camera never reads it.
 */
function readMouseButton(event: unknown): number | null {
  if (event === null || typeof event !== "object") {
    return null;
  }
  const button = (event as { button?: unknown }).button;
  return typeof button === "number" ? button : null;
}
