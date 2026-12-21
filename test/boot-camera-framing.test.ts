/**
 * RNDR-004 integration — the framing decision all the way to the camera `three` is asked to render with.
 *
 * Every unit case in `apps/web/src` sees one link of the chain: `dev-flags.test.ts` the `?cam=` string,
 * `boot-camera.test.ts` the priority order, `renderer-setup.test.ts` the hand-off into the adapter, and
 * `boot.test.ts` the seam with all four external dependencies substituted — including the renderer, which is
 * precisely why that file cannot see whether a resolved preset ever became a camera. Here `backendLoaders`
 * are passed and `createRenderer` is not, so the adapter `boot` builds is the real `ThreeRenderer`; the only
 * fake is the backend, which records the `three` camera it was handed.
 *
 * The failure this exists for is RNDR-004's own: a preset that resolves correctly and then never reaches the
 * camera, or reaches it and is flattened by the next pumped frame — which is what the retired
 * `DEFAULT_CHASE_CAMERA` literal did from `renderer-setup.ts`, once every 16 ms.
 *
 * Expected numbers come from `playerCameraFraming`, the composition root's own helper, because
 * `@rbr2/render-three` is not on this project's import list (eslint.config.js: a root test names the packages
 * under test, and the render package is not among them). They are checked against `orbitPosition`'s published
 * definition — the eye sits `distance × cos(pitch)` from the axis it orbits — measured as the horizontal
 * radius **of the first render**. Later eyes are not compared by position: the shipped harness holds the move
 * stick in from tick one, so Roger walks and the follow legitimately lags. What has to survive the pump is
 * read off `currentCameraState()` instead — the read-back `apps/web/src/debug-overlay.ts` reads.
 *
 * Physics is the real Rapier binding (`createPhysics` is not passed), as in `boot-rapier-physics.test.ts`;
 * one world is alive per test and `afterEach` frees it through `dispose()`.
 */
import { afterEach, describe, expect, it } from "vitest";
import type { Transform } from "@rbr2/shared";
import { boot, type GameHandle } from "../apps/web/src/boot";
import type { CapabilityProbe } from "../apps/web/src/capability";
import { playerCameraFraming } from "../apps/web/src/renderer-setup";
import { parseDevFlags } from "../apps/web/src/dev-flags";

/** The default fixed step (DEFAULT_FIXED_STEP_HZ = 60) in milliseconds, and the frames a case pumps. */
const STEP_MS = 1000 / 60;
const FRAMES = 6;

/** No WebGPU, a WebGL2 context that always exists → detection takes WebGL2 without needing a GPU. */
const WEBGL2_PROBE: CapabilityProbe = {
  gpu: undefined,
  createWebGL2Context: () => ({}),
  devicePixelRatio: 1,
  hardwareConcurrency: 8,
};

/** The player capsule's spawn transform; only `x`/`z` enter the measured radius. */
const SPAWN: Transform = {
  position: { x: 0, y: 0, z: 0 },
  rotation: { x: 0, y: 0, z: 0, w: 1 },
};

/** The shipped framing's numbers, read off the shell's helper instead of the render package. */
const SHIPPED = playerCameraFraming(SPAWN);

/** What the recording backend saw the camera at, for one rendered frame. */
interface Eye {
  /** Vertical field of view in degrees, off the real `PerspectiveCamera`. */
  readonly fovDeg: number;
  /** Horizontal distance from the orbit axis — `distance × cos(pitch)` in `orbitPosition`. */
  readonly radius: number;
}

/** The rig's own state, read the way the debug overlay reads it. */
interface RigState {
  readonly distance: number;
  readonly pitch: number;
  readonly fieldOfViewDeg: number;
  readonly presetId?: string;
}

interface Scene {
  readonly handle: GameHandle;
  /** One entry per frame the backend was asked to render, in order. */
  readonly eyes: readonly Eye[];
  firstEye(): Eye;
  lastEye(): Eye;
  /** `currentCameraState()` off the real adapter — the read-back RNDR-004's acceptance names. */
  rigState(): RigState;
}

const booted: GameHandle[] = [];

afterEach(() => {
  for (const handle of booted.splice(0)) handle.dispose();
});

/**
 * Boots one scene from a real query string run through the real parser.
 *
 * The backend fake satisfies the port's `BackendRenderer` structurally — this project may not import the
 * type — and its `render` is the only place a camera is observed. Nothing substitutes the renderer, the
 * camera, the rig or the physics.
 */
async function sceneFramedBy(search: string): Promise<Scene> {
  const flags = parseDevFlags(search);
  const eyes: Eye[] = [];

  const backend = {
    backend: "webgl2" as const,
    resize: (): void => {},
    render: (_scene: unknown, camera: unknown): void => {
      // `Camera` carries no `fov`, and this project may not import `PerspectiveCamera` from `three`; the
      // adapter hands this backend the perspective camera it built, so the lens is read off it here rather
      // than widened into the port's signature.
      const lens = camera as { fov: number; position: { x: number; y: number; z: number } };
      eyes.push({ fovDeg: lens.fov, radius: Math.hypot(lens.position.x, lens.position.z) });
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
    ...(flags.requestedCameraFraming === undefined
      ? {}
      : { requestedCameraFraming: flags.requestedCameraFraming }),
  });
  booted.push(handle);

  let clockMs = 0;
  // A queue rather than a `let`, so the callback the driver hands over survives the loop's narrowing.
  const waiting: Array<(timeMs: number) => void> = [];
  const stop = handle.start({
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

  for (let frame = 0; frame < FRAMES; frame += 1) {
    const next = waiting.pop();
    if (next === undefined) throw new Error("the fixed loop stopped requesting frames");
    clockMs += STEP_MS;
    next(clockMs);
  }
  stop();

  const eyeAt = (index: number): Eye => {
    const eye = index < 0 ? eyes.at(-1) : eyes.at(index);
    if (eye === undefined) throw new Error("the backend was never asked to render a frame");
    return eye;
  };

  return {
    handle,
    eyes,
    firstEye: () => eyeAt(0),
    lastEye: () => eyeAt(-1),
    rigState: () =>
      (
        handle.renderer as unknown as {
          currentCameraState(): RigState;
        }
      ).currentCameraState(),
  };
}

describe("booted camera framing reaches the real renderer", () => {
  it("comes up framed at the shipped preset, not at the engine default", async () => {
    const scene = await sceneFramedBy("");

    // The very first render already carries the boot decision. Without the constructor hand-off the rig
    // would come up at `DEFAULT_CAMERA_STATE` and only meet the preset on some later frame.
    expect(scene.firstEye().fovDeg).toBeCloseTo(SHIPPED.fieldOfViewDeg, 6);
    expect(scene.firstEye().radius).toBeCloseTo(SHIPPED.distance * Math.cos(SHIPPED.pitch), 4);
  });

  it("lands the requested preset in currentCameraState()", async () => {
    const scene = await sceneFramedBy("?cam=close");
    const close = playerCameraFraming(SPAWN, "close");

    expect(scene.rigState().presetId).toBe("close");
    expect(scene.rigState().distance).toBeCloseTo(close.distance, 6);
    expect(scene.rigState().pitch).toBeCloseTo(close.pitch, 6);
    expect(scene.lastEye().fovDeg).toBeCloseTo(close.fieldOfViewDeg, 6);
  });

  it("puts ?cam=close and ?cam=wide at visibly different cameras", async () => {
    const close = await sceneFramedBy("?cam=close");
    const wide = await sceneFramedBy("?cam=wide");

    // The packet's integration line, literally: two flags, two camera positions. Equality here would mean
    // the flag decided nothing and both scenes came up in the same framing. Measured on the first render:
    // the shipped harness walks Roger to the right from tick one, and an eye measured against a target that
    // has since moved says more about the follow than about the framing.
    expect(wide.firstEye().radius).toBeGreaterThan(close.firstEye().radius);
    expect(wide.firstEye().fovDeg).toBeGreaterThan(close.firstEye().fovDeg);
    expect(close.rigState().presetId).toBe("close");
    expect(wide.rigState().presetId).toBe("wide");
  });

  it("holds a boot-time distance through the frame pump instead of flattening it", async () => {
    // `?cam=wide:4.5` is the case the retired literal broke. The constructor is handed distance 4.5, while
    // every pumped frame describes `cameraFrameFor(…, "wide")`, whose distance is the preset's 9. Rule 1 of
    // `camera-history.ts` — a command frames, a frame follows — is what stops the frame winning: once boot
    // has claimed a framing, a frame contributes its target and nothing else.
    const scene = await sceneFramedBy("?cam=wide:4.5");
    const wide = playerCameraFraming(SPAWN, "wide");

    // The first render is already at the arm length the flag asked for rather than the preset's, which is
    // the constructor hand-off, and the lens is wide's own.
    expect(scene.firstEye().radius).toBeCloseTo(4.5 * Math.cos(wide.pitch), 4);
    expect(scene.firstEye().fovDeg).toBeCloseTo(wide.fieldOfViewDeg, 6);

    // …and after the six pumped frames the rig still holds it: same preset, same lens, and
    // the distance the developer typed rather than the preset's 9 m.
    expect(scene.rigState().presetId).toBe("wide");
    expect(scene.rigState().fieldOfViewDeg).toBeCloseTo(wide.fieldOfViewDeg, 6);
    expect(scene.rigState().distance).toBeCloseTo(4.5, 6);
    expect(scene.rigState().distance).not.toBeCloseTo(wide.distance, 6);
    expect(scene.lastEye().fovDeg).toBeCloseTo(wide.fieldOfViewDeg, 6);
  });

  it("keeps the shipped preset when the flag carries only a distance", async () => {
    const scene = await sceneFramedBy("?cam=6");

    // `?cam=6` is a distance with no opinion about framing: the shipped preset, its pitch and lens, longer
    // arm. The arm is the one number the flag was allowed to move, so it is the one that must still be there
    // on the read-back after the pump.
    expect(scene.rigState().presetId).toBe(SHIPPED.presetId);
    expect(scene.rigState().fieldOfViewDeg).toBeCloseTo(SHIPPED.fieldOfViewDeg, 6);
    expect(scene.rigState().pitch).toBeCloseTo(SHIPPED.pitch, 6);
    expect(scene.rigState().distance).toBeCloseTo(6, 6);
    expect(scene.firstEye().radius).toBeCloseTo(6 * Math.cos(SHIPPED.pitch), 4);
    expect(scene.lastEye().fovDeg).toBeCloseTo(SHIPPED.fieldOfViewDeg, 6);
  });

  it("leaves the shipped framing untouched for retired and unparseable spellings", async () => {
    const plain = await sceneFramedBy("");
    const retired = await sceneFramedBy("?cam=pitch:0.5");
    const nonsense = await sceneFramedBy("?cam=nonsense");

    // `?cam=pitch:<rad>` used to drive the rig's pitch directly and RNDR-004 retired it, so a scene that asks
    // for it must come up at the shipped framing rather than tilted. A word that is not a preset is the same
    // story: D-1006's unparseable input loads defaults, which here means the game boots framed, not black.
    for (const scene of [retired, nonsense]) {
      expect(scene.firstEye().fovDeg).toBe(plain.firstEye().fovDeg);
      expect(scene.firstEye().radius).toBeCloseTo(plain.firstEye().radius, 4);
      expect(scene.rigState().presetId).toBe(SHIPPED.presetId);
    }
  });
});

