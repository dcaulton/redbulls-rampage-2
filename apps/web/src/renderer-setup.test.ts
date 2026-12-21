import { describe, expect, it } from "vitest";
import type { RendererCapability, Transform } from "@rbr2/shared";
import { createRendererAdapter, playerCameraFraming } from "./renderer-setup";

/**
 * The shell's two remaining camera jobs (RNDR-004).
 *
 * `playerCameraFraming` is what `apps/web` still puts in `RenderFrame.camera`, and `createRendererAdapter` is
 * where boot's camera decisions reach the rig. Both sit on the seam where a second source of camera truth
 * would reappear: the retired `DEFAULT_CHASE_CAMERA` literal lived in this file and re-sent distance, yaw,
 * pitch and FOV every frame, which is how a player's orbit got undone by the next frame's numbers.
 *
 * `@rbr2/render-three` is deliberately not imported here — an apps/web test that pulls in the render
 * package's internals is the boundary violation this file exists to catch. So the framing assertions are
 * relational (what changes when the preset changes, what survives a boot-time override) and the absolute
 * numbers live in `packages/render-three`'s own tests, next to the table they come from.
 */
const capability: RendererCapability = {
  backend: "webgl2",
  qualityTier: "high",
  reason: "test",
  webgpu: { adapterPresent: false },
  webgl2: { available: true },
};

/** No GL: the loader only has to exist for the backend to be taken at construction, not at `init()`. */
const loaders = {
  webgl2: async () => ({
    backend: "webgl2" as const,
    resize: () => {},
    render: () => {},
    info: () => ({ drawCalls: null, triangles: null }),
    dispose: () => {},
  }),
};

function playerAt(x: number, y: number, z: number): Transform {
  return { position: { x, y, z }, rotation: { x: 0, y: 0, z: 0, w: 1 } };
}

/**
 * The rig's state and authority, read the way the debug overlay reads it: `cameraRigSnapshot()` is the read
 * side RNDR-004 put on the adapter so ownership is observable from outside the package. It is not on
 * `IRenderer` yet, and putting it there is a contract change rather than this packet's call — hence a local
 * structural type instead of the package's `CameraRigSnapshot`, which this file may not import.
 */
interface RigView {
  readonly state: {
    readonly target: { readonly x: number; readonly y: number; readonly z: number };
    readonly distance: number;
    readonly fieldOfViewDeg: number;
    readonly pitch: number;
    readonly presetId?: string;
  };
  readonly authority: string;
}

function cameraOf(adapter: unknown): RigView {
  return (adapter as unknown as { cameraRigSnapshot(): RigView }).cameraRigSnapshot();
}

describe("playerCameraFraming", () => {
  it("contributes the player's position as the target", () => {
    expect(playerCameraFraming(playerAt(12.5, 0.9, -7.25)).target).toEqual({
      x: 12.5,
      y: 0.9,
      z: -7.25,
    });
  });

  it("does not hand the render package the player's own vector", () => {
    // The frame travels into the render package, which stores it and lerps toward it. A borrowed object would
    // let the rig's follow spring write through into the player's position — sim state, which render may not
    // touch (D-732).
    const player = playerAt(0, 0, 0);
    expect(playerCameraFraming(player).target).not.toBe(player.position);
  });

  it("varies the framing with the preset instead of sending one literal every frame", () => {
    // The retired `DEFAULT_CHASE_CAMERA` was `{ distance: 6, yaw: 0, pitch: -0.25, fieldOfViewDeg: 60 }` for
    // every framing, so the tell that a shell has stopped owning camera numbers is that its frame actually
    // changes with the preset. Asserted as an ordering rather than against the package's table: the ordering
    // (nearest to widest) is the shell's responsibility — that it passes the choice through rather than over
    // it — and the absolute numbers are pinned in `packages/render-three`, beside the table they come from.
    const player = playerAt(0, 0, 0);
    const presetOrder = ["close", "over_shoulder", "classic", "wide"] as const;
    const framings = presetOrder.map((presetId) => playerCameraFraming(player, presetId));
    for (const [index, frame] of framings.entries()) {
      expect(frame.presetId).toBe(presetOrder[index]);
    }
    const distances = framings.map((frame) => frame.distance);
    expect(distances).toEqual([...distances].sort((a, b) => a - b));
    expect(new Set(distances).size).toBe(distances.length);
    expect(new Set(framings.map((frame) => frame.fieldOfViewDeg)).size).toBe(framings.length);
    expect(new Set(framings.map((frame) => frame.pitch)).size).toBe(framings.length);
  });

  it("defaults to the shipped framing when boot resolved nothing", () => {
    const player = playerAt(1, 2, 3);
    expect(playerCameraFraming(player).presetId).toBe("over_shoulder");
    expect(playerCameraFraming(player)).toEqual(playerCameraFraming(player, "over_shoulder"));
  });

  it("sends a yaw whose inertness comes from the rig's framing claim, not from the value", () => {
    // `CameraState` requires a yaw, so the per-frame state cannot simply omit one. What makes it harmless is
    // that `boot.ts` always hands the rig an initial framing first, which moves the resolved mode to one where
    // a later `setCameraState` reads only the target — asserted on the adapter below. What this pins is that
    // the frame never smuggles a per-preset yaw, which would fight the player's own orbit.
    const yaws = (["close", "classic", "over_shoulder", "wide"] as const).map(
      (presetId) => playerCameraFraming(playerAt(0, 0, 0), presetId).yaw,
    );
    expect(new Set(yaws).size).toBe(1);
    const [yaw = Number.NaN] = yaws;
    expect(Number.isFinite(yaw)).toBe(true);
    expect(Math.abs(yaw)).toBeLessThanOrEqual(Math.PI);
  });

  it("keeps the rig in boot's framing when the pump sends the preset the rig came up in", () => {
    // The coupling that makes `?cam=wide` survive frame one. `boot.ts` starts the pump with the preset it
    // resolved, so the per-frame state carries the same label the rig was constructed with, and the rig takes
    // only the target off it. The retired literal broke exactly this by always sending the shipped framing's
    // numbers, which is what made orbit input feel dead.
    const adapter = createRendererAdapter(capability, loaders, {
      initialCameraFraming: { presetId: "wide" },
    });
    const before = cameraOf(adapter).state.distance;
    adapter.setCameraState(playerCameraFraming(playerAt(4, 0, -2), "wide"));
    const state = cameraOf(adapter).state;
    expect(state.distance).toBe(before);
    expect(state.target).toEqual({ x: 4, y: 0, z: -2 });
  });

  it("moves the rig when the pump is built with a different preset — the hazard boot threads around", () => {
    // Stated as behaviour rather than wished away: the per-frame state carries a `presetId`, and in `shell`
    // mode the rig honours a changed label as a framing claim. A pump started with a preset other than the
    // rig's therefore re-frames the camera on frame one — the class of bug the retired shell literal lived
    // in, and the reason `boot.ts` passes the resolved preset into `startFrameLoop`. It gets a test because
    // nothing in the types stops a future caller from passing the wrong one.
    const adapter = createRendererAdapter(capability, loaders, {
      initialCameraFraming: { presetId: "wide" },
    });
    const before = cameraOf(adapter).state.distance;
    adapter.setCameraState(playerCameraFraming(playerAt(4, 0, -2), "over_shoulder"));
    const shipped = createRendererAdapter(capability, loaders, {
      initialCameraFraming: { presetId: "over_shoulder" },
    });
    expect(cameraOf(adapter).state.distance).toBe(cameraOf(shipped).state.distance);
    expect(cameraOf(adapter).state.distance).not.toBe(before);
  });
});

describe("createRendererAdapter", () => {
  it("comes up with the package's own default framing when boot has no opinion", () => {
    // A bare adapter is what a test, or a shell that never chose a framing, gets. Which numbers that default
    // is belongs to `packages/render-three` and is pinned there; what this seam owns is that the shell put no
    // preset label on it — the label is a framing claim, and a shell that never chose one must not make one.
    const state = cameraOf(createRendererAdapter(capability, loaders)).state;
    expect(state.presetId).toBeUndefined();
    expect(state.distance).toBeGreaterThan(0);
    expect(state.fieldOfViewDeg).toBeGreaterThan(0);
  });

  it("resolves to `renderer` until something claims framing, and to `shell` once boot has", () => {
    // `"auto"` is not a fourth behaviour: it is the frame driving framing (`renderer`, the pre-RNDR-004
    // contract every older caller depends on) until a command or a boot-time framing claims it, and the rig
    // taking only targets from then on. The second half is why `boot.ts` always passes a resolved framing —
    // `?cam=` and the save are not cosmetic, they are what makes frame one honour the choice.
    expect(cameraOf(createRendererAdapter(capability, loaders)).authority).toBe("renderer");
    expect(
      cameraOf(
        createRendererAdapter(capability, loaders, {
          initialCameraFraming: { presetId: "over_shoulder" },
        }),
      ).authority,
    ).toBe("shell");
  });

  it("forwards the initial framing boot resolved, override and all", () => {
    // The `?cam=close:9` shape: the distance is the flag's, and everything the flag did not name stays the
    // preset's — otherwise `close` at 9 m would be a different camera rather than the same one further out.
    const overridden = cameraOf(
      createRendererAdapter(capability, loaders, {
        initialCameraFraming: { presetId: "close", distance: 9 },
      }),
    ).state;
    const presetOnly = cameraOf(
      createRendererAdapter(capability, loaders, { initialCameraFraming: { presetId: "close" } }),
    ).state;
    expect(overridden.presetId).toBe("close");
    expect(overridden.distance).toBe(9);
    expect(overridden.fieldOfViewDeg).toBe(presetOnly.fieldOfViewDeg);
    expect(presetOnly.distance).not.toBe(9);
  });

  it("forwards a framing authority the shell declares", () => {
    // `"auto"` is the package default and resolves per the test above; these are the modes a shell can pin.
    // `"none"` is worth naming because it is the one a frame cannot disturb at all — the mode to reach for if
    // the frame pump ever became the bug rather than the input.
    for (const cameraAuthority of ["shell", "renderer", "none"] as const) {
      expect(
        cameraOf(createRendererAdapter(capability, loaders, { cameraAuthority })).authority,
      ).toBe(cameraAuthority);
    }
  });

  it("forwards the easing step length without changing the framing", () => {
    const stepped = cameraOf(createRendererAdapter(capability, loaders, { cameraStepMs: 33 })).state;
    const bare = cameraOf(createRendererAdapter(capability, loaders)).state;
    expect(stepped.distance).toBe(bare.distance);
    expect(stepped.presetId).toBeUndefined();
  });

  it("omits the options boot did not supply instead of inventing them", () => {
    // `{ cameraAuthority: undefined }` would hand the package a value its own default has to interpret. The
    // shell's job here is to stay out of the way so the default stays visibly the package's.
    const snapshot = cameraOf(createRendererAdapter(capability, loaders, { warn: () => {} }));
    expect(snapshot.authority).toBe("renderer");
    expect(snapshot.state.presetId).toBeUndefined();
  });

  it("keeps the backend-loader injection this file exists for", () => {
    // Pre-existing behaviour the camera options must not disturb: the vitest projects run in `node`, where
    // `DEFAULT_BACKEND_LOADERS` cannot produce a context.
    const adapter = createRendererAdapter(capability, loaders);
    expect(adapter.backend).toBe("webgl2");
    expect(adapter.qualityTier).toBe("high");
  });
});

