/**
 * PLY-003 integration — the player's mouse gesture all the way into the shipped camera rig.
 *
 * `apps/web/src/camera-gestures.test.ts` pins the gesture → `CameraCommand` half, and
 * `packages/render-three/src/camera-rig.test.ts` pins the `CameraCommand` → `CameraState` half. Neither can see
 * the other: the apps test project may not import `@rbr2/render-three`, the render package may not import
 * `apps/web` (eslint.config.js, in both directions), and the composition-root seam in `boot.test.ts` substitutes
 * the renderer, so it can count commands but cannot tell whether a `deltaYaw: -0.52` turns the eye the way a
 * player means "right". The link between the two sign conventions — the reason `camera-gestures.ts` states them
 * at such length — was therefore untested, and it is exactly the kind of bug a headless run cannot feel and a
 * player names immediately ("my camera is inverted").
 *
 * This file is where both halves can be named: `boot()` is called without `createRenderer`, so the adapter it
 * builds is the real `ThreeRenderer` (the same trick as `test/boot-camera-framing.test.ts`), the input adapter is
 * the real one attached to the `inputTarget` below, and the only fake is the backend, which records the `three`
 * camera it was handed. The rig is then read through `currentCameraState()` — the read-back RNDR-004's acceptance
 * names and what `apps/web/src/debug-overlay.ts` reads — so no import of the render package is needed or wanted.
 *
 * Numbers are expected from `camera-gestures.ts`'s own published rates, not re-derived from its arithmetic: the
 * claim is "120 px of drag becomes the yaw delta that mapper says, and that delta is in the rig afterwards".
 * Yaw, pitch and distance are read as deltas because RNDR-004 rule 1 (`camera-history.ts`) makes them stable — a
 * command claims the framing and later frames contribute only the follow target — while the eye itself also
 * carries Roger's walk, which is why the eye is only ever compared for *having moved*.
 */
import { afterEach, describe, expect, it } from "vitest";
import { boot, type GameHandle } from "../apps/web/src/boot";
import type { CapabilityProbe } from "../apps/web/src/capability";
import {
  CAMERA_ORBIT_RADIANS_PER_PIXEL,
  CAMERA_PITCH_RADIANS_PER_PIXEL,
  CAMERA_ZOOM_METERS_PER_WHEEL_PIXEL,
} from "../apps/web/src/camera-gestures";

/** The default fixed step (DEFAULT_FIXED_STEP_HZ = 60), so one pumped frame is exactly one input tick. */
const STEP_MS = 1000 / 60;

/** No WebGPU, a WebGL2 context that always exists → detection takes WebGL2 without needing a GPU. */
const WEBGL2_PROBE: CapabilityProbe = {
  gpu: undefined,
  createWebGL2Context: () => ({}),
  devicePixelRatio: 1,
  hardwareConcurrency: 8,
};

/** Where `three` was standing for one rendered frame. */
interface Eye {
  readonly x: number;
  readonly y: number;
  readonly z: number;
}

/** The rig's own answer, off the real adapter. Only the three fields a gesture writes are read. */
interface RigState {
  readonly yaw: number;
  readonly pitch: number;
  readonly distance: number;
}

interface Scene {
  readonly handle: GameHandle;
  /** What `@rbr2/input` attached its listeners to — everything this file dispatches goes here. */
  readonly input: EventTarget;
  /** Drives the fixed loop: one tick and one render per frame. */
  pump(frames?: number): void;
  cameraState(): RigState;
  /** The eye from the most recent render. */
  lastEye(): Eye;
  /** Press the orbit button, move the pointer by `dx`/`dy` CSS pixels, then release. */
  drag(dx: number, dy: number): void;
  /** One wheel gesture in normalised CSS pixels; positive is the scroll read as "down". */
  wheel(deltaY: number): void;
  /** Hold a movement key down — the "nothing else sends camera commands" case. */
  holdMovementKey(code: string): void;
}

const booted: GameHandle[] = [];

afterEach(() => {
  for (const handle of booted.splice(0)) handle.dispose();
});

/** Distance between two renders of the eye — how far the camera actually travelled. */
function travelled(a: Eye, b: Eye): number {
  return Math.hypot(b.x - a.x, b.y - a.y, b.z - a.z);
}

/**
 * Boots one live scene: real renderer, real input adapter, real Rapier, fake backend.
 *
 * The canvas carries no `requestPointerLock`, which is deliberate — `attachPointerLockRequest` then says so once
 * and every gesture below arrives through the unlocked path (`clientX`/`clientY` diffs while the orbit button is
 * held), the path a browser that refused the lock still has to work on (`docs/packets/INP-001.md`'s standing
 * requirement on the shell). The pointer-lock path is pinned at the seam in `boot.test.ts` and inside
 * `packages/input/src`.
 */
async function gestureScene(): Promise<Scene> {
  const input = new EventTarget();
  const eyes: Eye[] = [];

  const backend = {
    backend: "webgl2" as const,
    resize: (): void => {},
    render: (_scene: unknown, camera: unknown): void => {
      // This project may not import `three`, so the camera the adapter hands over is read structurally.
      const lens = camera as { position: { x: number; y: number; z: number } };
      eyes.push({ x: lens.position.x, y: lens.position.y, z: lens.position.z });
    },
    info: () => ({ drawCalls: null, triangles: null }),
    dispose: (): void => {},
  };

  const handle = await boot({
    canvas: {
      clientWidth: 640,
      clientHeight: 400,
      addEventListener: () => {},
      removeEventListener: () => {},
    } as unknown as HTMLCanvasElement,
    overlayRoot: {} as unknown as HTMLElement,
    debugRoot: { textContent: "" } as unknown as HTMLElement,
    capabilityProbe: WEBGL2_PROBE,
    backendLoaders: { webgl2: async () => backend, webgpu: async () => backend },
    inputTarget: input,
  });
  booted.push(handle);

  let clockMs = 0;
  // A queue rather than a `let`, so the callback the driver hands over survives the loop's narrowing. The loop is
  // left running and stopped by `handle.dispose()` in `afterEach`, because these cases pump between assertions.
  const waiting: Array<(timeMs: number) => void> = [];
  handle.start({
    fixedStepMs: STEP_MS,
    now: () => clockMs,
    requestFrame: (callback) => {
      waiting.push(callback);
      return 1;
    },
    cancelFrame: () => {
      waiting.length = 0;
    },
  });

  const pump = (frames = 1): void => {
    for (let frame = 0; frame < frames; frame += 1) {
      const next = waiting.pop();
      if (next === undefined) throw new Error("the fixed loop stopped requesting frames");
      clockMs += STEP_MS;
      next(clockMs);
    }
  };

  // Node's `Event` carries none of the pointer fields, and the adapter reads them structurally
  // (`packages/input/src/event-source.ts`), so they are assigned onto the instance before dispatch.
  const dispatch = (type: string, init: Record<string, unknown> = {}): void => {
    input.dispatchEvent(Object.assign(new Event(type), init));
  };

  return {
    handle,
    input,
    pump,
    cameraState: () =>
      (
        handle.renderer as unknown as {
          currentCameraState(): RigState;
        }
      ).currentCameraState(),
    lastEye: () => {
      const eye = eyes.at(-1);
      if (eye === undefined) throw new Error("the backend was never asked to render a frame");
      return eye;
    },
    drag: (dx, dy) => {
      dispatch("mousedown", { button: 0, clientX: 300, clientY: 200 });
      dispatch("mousemove", { clientX: 300 + dx, clientY: 200 + dy });
      dispatch("mouseup", { button: 0, clientX: 300 + dx, clientY: 200 + dy });
    },
    wheel: (deltaY) => {
      dispatch("wheel", { deltaY, deltaMode: 0 });
    },
    holdMovementKey: (code) => {
      dispatch("keydown", { code });
    },
  };
}

describe("player camera gestures reach the booted camera (PLY-003)", () => {
  it("turns the real camera right for a rightward drag, and the eye moves with it", async () => {
    const scene = await gestureScene();
    scene.pump(2);
    const before = scene.cameraState();
    const eyeBefore = scene.lastEye();

    // 120 px right: the mapper's negative `deltaYaw` (the view direction is `(−sin yaw, 0, −cos yaw)`, so yaw
    // decreasing is the view swinging right) meeting the rig's `yaw + deltaYaw` in `applyCameraCommand`.
    scene.drag(120, 0);
    scene.pump(2);
    const after = scene.cameraState();

    expect(after.yaw - before.yaw).toBeCloseTo(-120 * CAMERA_ORBIT_RADIANS_PER_PIXEL, 6);
    expect(after.yaw).toBeLessThan(before.yaw);
    // The claim the two unit files cannot make between them: the command did not just land in a struct, it moved
    // the camera `three` is rendering from. Generous margin, because Roger's walk contributes to this too.
    expect(travelled(eyeBefore, scene.lastEye())).toBeGreaterThan(1);
  });

  it("lifts the real eye for a downward drag", async () => {
    const scene = await gestureScene();
    scene.pump(2);
    const before = scene.cameraState();

    // 60 px down → positive `deltaPitch`, and the rig's pitch is the eye's elevation above the target, so the eye
    // ends higher. Pointer and view travel the same way, which is what "not inverted" means for this axis.
    scene.drag(0, 60);
    scene.pump(2);

    expect(scene.cameraState().pitch - before.pitch).toBeCloseTo(60 * CAMERA_PITCH_RADIANS_PER_PIXEL, 6);
  });

  it("moves the real camera further out for one wheel gesture down", async () => {
    const scene = await gestureScene();
    scene.pump(2);
    const before = scene.cameraState();

    // 100 normalised px crosses only a fraction of `over_shoulder`'s distance range, so what is under test is the
    // sign and the rate — scroll down, back away — rather than the clamp at either end of the range.
    scene.wheel(100);
    scene.pump(2);

    expect(scene.cameraState().distance - before.distance).toBeCloseTo(
      100 * CAMERA_ZOOM_METERS_PER_WHEEL_PIXEL,
      6,
    );
  });

  it("leaves the camera alone for a player who only walks", async () => {
    const scene = await gestureScene();
    scene.pump(2);
    const before = scene.cameraState();
    const eyeBefore = scene.lastEye();

    // Row 9's second half, "nothing else sends camera commands": walking is the loudest other input there is, and
    // the follow may move the target all it likes — yaw, pitch and distance must not budge.
    scene.holdMovementKey("KeyW");
    scene.pump(8);
    const after = scene.cameraState();

    expect(after.yaw).toBeCloseTo(before.yaw, 9);
    expect(after.pitch).toBeCloseTo(before.pitch, 9);
    expect(after.distance).toBeCloseTo(before.distance, 9);
    // And the walk did happen, or the three lines above would pass on a scene that never ran.
    expect(travelled(eyeBefore, scene.lastEye())).toBeGreaterThan(0.05);
  });
});


