import { describe, expect, it, vi } from "vitest";
import { BoxGeometry, Color, Group, Light, Mesh, MeshBasicMaterial, PerspectiveCamera, type Scene, type Camera, type Material, type Object3D } from "three";
import type {
  CameraState,
  IRenderer,
  QualityTier,
  RenderEntity,
  RenderFrame,
  RendererBackend,
  VfxCue,
  ZoneId,
} from "@rbr2/shared";

import {
  BackendConflictError,
  BackendUnavailableError,
  type BackendLoaderMap,
  type BackendRenderStats,
  type BackendRenderer,
} from "./backend-port";
import {
  CAMERA_DISTANCE_MAX,
  CAMERA_PITCH_MIN,
  CAMERA_PRESETS,
  DEFAULT_CAMERA_STATE,
} from "./camera-rig";
import { HALLWAY_MAIN_ZONE, HALLWAY_MAIN_ZONE_LITERAL, HALLWAY_STUB_RENDERABLES } from "./hallway-stub";
import { exteriorGradientStops, RENDERER_EXTERIOR_NAMES } from "./exterior";
import {
  createThreeRenderer,
  DEFAULT_ZONE_STUB_FOR,
  RendererDisposedError,
  SCENE_BACKGROUND_COLOR,
  ThreeRenderer,
  type ThreeRendererOptions,
} from "./render-three";
import { VFX_LIFETIME_TICKS } from "./vfx-ledger";
import { BACKEND_BUDGET_LIMITS } from "./budgets";

const CANVAS = {
  addEventListener: () => {},
  removeEventListener: () => {},
} as unknown as HTMLCanvasElement;

const HALLWAY = HALLWAY_MAIN_ZONE satisfies ZoneId;

/** A backend that records what the adapter asked of it — no canvas, no GPU. */
interface FakeBackend {
  renderer: BackendRenderer;
  resizeCalls: Array<{ width: number; height: number; dpr: number }>;
  renders: Array<{ scene: Scene; camera: Camera }>;
  deviceLostHandlers: Array<() => void>;
  disposeCount(): number;
}

function fakeBackend(backend: RendererBackend = "webgl2"): FakeBackend {
  const resizeCalls: FakeBackend["resizeCalls"] = [];
  const renders: FakeBackend["renders"] = [];
  const deviceLostHandlers: Array<() => void> = [];
  let disposed = 0;
  const renderer: BackendRenderer = {
    backend,
    resize: (width, height, dpr) => {
      resizeCalls.push({ width, height, dpr });
    },
    render: (scene, camera) => {
      renders.push({ scene, camera });
    },
    info: (): BackendRenderStats => ({ drawCalls: 7, triangles: 21 }),
    onDeviceLost: (handler) => {
      deviceLostHandlers.push(handler);
    },
    dispose: () => {
      disposed += 1;
    },
  };
  return { renderer, resizeCalls, renders, deviceLostHandlers, disposeCount: () => disposed };
}

interface Rig {
  renderer: ThreeRenderer;
  fake: FakeBackend;
  warnings: string[];
}

function rig(
  backend: RendererBackend = "webgl2",
  qualityTier: QualityTier = "high",
  options: Omit<ThreeRendererOptions, "warn"> = {},
): Rig {
  const fake = fakeBackend(backend);
  const warnings: string[] = [];
  const renderer = new ThreeRenderer(backend, qualityTier, {
    ...options,
    backends: options.backends ?? ({ [backend]: async () => fake.renderer } as BackendLoaderMap),
    warn: (message) => warnings.push(message),
  });
  return { renderer, fake, warnings };
}

async function initialised(backend: RendererBackend = "webgl2", tier: QualityTier = "high"): Promise<Rig> {
  const setup = rig(backend, tier);
  await setup.renderer.init(CANVAS, {});
  return setup;
}

function frame(tick: number, alpha = 0, camera: CameraState = DEFAULT_CAMERA_STATE): RenderFrame {
  return { tick, alpha, camera };
}

function boxAt(entityId: string, x: number, size = 1): RenderEntity {
  return {
    entityId,
    primitive: { kind: "box", size: { x: size, y: size, z: size } },
    transform: { position: { x, y: 0, z: 0 }, rotation: { x: 0, y: 0, z: 0, w: 1 } },
  };
}

function cueAt(vfxId: `vfx.${string}` = "vfx.smoke_bomb", x = 0): VfxCue {
  return { vfxId, position: { x, y: 1, z: 0 } };
}

function cameraOf(renderer: ThreeRenderer): PerspectiveCamera {
  const camera = renderer.sceneGraph().getObjectByName("rbr2.camera");
  if (!(camera instanceof PerspectiveCamera)) throw new Error("expected the chase camera in the scene graph");
  return camera;
}

function meshOf(renderer: ThreeRenderer, entityId: string): Mesh {
  const mesh = renderer.sceneGraph().getObjectByName(`entity:${entityId}`);
  if (!(mesh instanceof Mesh)) throw new Error(`expected a mesh for ${entityId}`);
  return mesh;
}

function named(scene: Scene, name: string): Object3D | undefined {
  return scene.getObjectByName(name);
}

describe("ThreeRenderer scene graph", () => {
  it("names every root node an inspector or a test needs to find", () => {
    const { renderer } = rig();
    const scene = renderer.sceneGraph();
    expect(scene.name).toBe("rbr2.scene");
    for (const name of [
      "rbr2.zones",
      "rbr2.entities",
      "rbr2.vfx",
      "rbr2.light.hemisphere",
      "rbr2.light.key",
      "rbr2.camera",
    ]) {
      expect(named(scene, name)).toBeDefined();
    }
    const background = renderer.sceneGraph().background;
    expect(background instanceof Color ? background.getHex() : null).toBe(SCENE_BACKGROUND_COLOR);
  });

  it("installs two scene lights and no shadow caster (06 baked lighting)", () => {
    const { renderer } = rig();
    expect(renderer.stats.dynamicLights).toBe(2);
    expect(named(renderer.sceneGraph(), "rbr2.light.key")?.castShadow).toBe(false);
    expect(renderer.sceneRenderables()).toBe(0);
  });

  it("satisfies the app-facing IRenderer contract", () => {
    const renderer: IRenderer = new ThreeRenderer("webgpu", "low");
    expect(renderer.backend).toBe("webgpu");
    expect(renderer.qualityTier).toBe("low");
    expect(typeof renderer.init).toBe("function");
    expect(typeof renderer.onDeviceLost).toBe("function");
    renderer.dispose();
  });
});

describe("ThreeRenderer.init", () => {
  it("loads the backend it was constructed for and reports status", async () => {
    const setup = rig("webgl2", "medium");
    const statuses: string[] = [];
    await setup.renderer.init(CANVAS, { onStatus: (message) => statuses.push(message) });
    expect(statuses).toHaveLength(2);
    expect(statuses[0]).toContain("loading three webgl2 backend");
    expect(statuses[1]).toContain("webgl2 backend ready at dpr");
  });

  it("hands the loader the tier and the quality-capped pixel ratio", async () => {
    const contexts: Array<{ qualityTier: QualityTier; dpr: number }> = [];
    const fake = fakeBackend("webgpu");
    const renderer = new ThreeRenderer("webgpu", "low", {
      backends: {
        webgpu: async (context) => {
          contexts.push({ qualityTier: context.qualityTier, dpr: context.dpr });
          return fake.renderer;
        },
      },
    });
    renderer.resize(1280, 720, 3);
    await renderer.init(CANVAS, {});
    // D-704: a 3x device on the low tier renders at 1x, and a surface sized before
    // init() must still reach the backend that arrives later.
    expect(contexts).toEqual([{ qualityTier: "low", dpr: 1 }]);
    expect(fake.resizeCalls).toEqual([{ width: 1280, height: 720, dpr: 1 }]);
  });

  it("refuses a second init rather than leaking a second GPU context", async () => {
    const setup = await initialised();
    await expect(setup.renderer.init(CANVAS, {})).rejects.toThrow(/init\(\) called twice/);
  });

  it("refuses a forceBackend that contradicts the constructed backend", async () => {
    const setup = rig("webgl2");
    await expect(setup.renderer.init(CANVAS, { forceBackend: "webgpu" })).rejects.toBeInstanceOf(
      BackendConflictError,
    );
  });

  it("accepts a forceBackend that agrees with it", async () => {
    const setup = rig("webgl2");
    await expect(setup.renderer.init(CANVAS, { forceBackend: "webgl2" })).resolves.toBeUndefined();
  });

  it("names the missing loader when this build cannot produce the backend", async () => {
    const other = fakeBackend("webgl2");
    const setup = rig("webgpu", "high", { backends: { webgl2: async () => other.renderer } });
    await expect(setup.renderer.init(CANVAS, {})).rejects.toBeInstanceOf(BackendUnavailableError);
    await setup.renderer.init(CANVAS, {}).catch((error: BackendUnavailableError) => {
      expect(error.backend).toBe("webgpu");
      expect(error.available).toEqual(["webgl2"]);
    });
  });

  it("rejects init after dispose", async () => {
    const setup = rig();
    setup.renderer.dispose();
    await expect(setup.renderer.init(CANVAS, {})).rejects.toBeInstanceOf(RendererDisposedError);
  });

  it("routes backend device loss to the shell's handler", async () => {
    const setup = rig();
    const noticed = vi.fn();
    setup.renderer.onDeviceLost(noticed);
    await setup.renderer.init(CANVAS, {});
    expect(setup.fake.deviceLostHandlers).toHaveLength(1);
    setup.fake.deviceLostHandlers.forEach((handler) => handler());
    expect(noticed).toHaveBeenCalledTimes(1);
  });

  it("survives device loss before the shell registers a handler", async () => {
    const setup = await initialised();
    expect(() => setup.fake.deviceLostHandlers.forEach((handler) => handler())).not.toThrow();
  });
});

describe("ThreeRenderer.resize", () => {
  it("caps the pixel ratio by quality tier and keeps the camera aspect correct", () => {
    const { renderer } = rig("webgl2", "low");
    renderer.resize(1280, 720, 3);
    expect(renderer.stats.surface).toEqual({ width: 1280, height: 720, dpr: 1 });
    expect(cameraOf(renderer).aspect).toBeCloseTo(1280 / 720, 6);
  });

  it("passes the capped ratio to the backend, not the device ratio", async () => {
    const setup = await initialised("webgl2", "medium");
    setup.fake.resizeCalls.length = 0;
    setup.renderer.resize(800, 600, 2);
    expect(setup.fake.resizeCalls).toEqual([{ width: 800, height: 600, dpr: 1.5 }]);
  });
});

describe("ThreeRenderer entities", () => {
  it("builds a named mesh under the entity root", () => {
    const { renderer } = rig();
    renderer.createOrUpdateEntity(boxAt("entity.roger", 3));
    expect(renderer.stats.entities).toBe(1);
    expect(renderer.sceneRenderables()).toBe(1);
    const mesh = meshOf(renderer, "entity.roger");
    expect(mesh.position.x).toBe(3);
    expect(mesh.parent?.name).toBe("rbr2.entities");
  });

  it("draws the interpolated pose, not the last descriptor received", () => {
    const { renderer } = rig();
    renderer.update(frame(1, 0));
    renderer.createOrUpdateEntity(boxAt("entity.roger", 0));
    expect(meshOf(renderer, "entity.roger").position.x).toBe(0);

    renderer.update(frame(2, 0));
    expect(meshOf(renderer, "entity.roger").position.x).toBe(0);

    renderer.createOrUpdateEntity(boxAt("entity.roger", 10));
    // The mesh stays at the last sampled pose until the next frame tells it where
    // half-way between ticks looks like.
    expect(meshOf(renderer, "entity.roger").position.x).toBe(0);

    renderer.update(frame(2, 0.5));
    expect(meshOf(renderer, "entity.roger").position.x).toBeCloseTo(5, 6);
  });

  it("places an entity created before any frame at its descriptor transform", () => {
    const { renderer } = rig();
    renderer.createOrUpdateEntity(boxAt("entity.crate", 4));
    expect(meshOf(renderer, "entity.crate").position.x).toBe(4);
  });

  it("restyles an entity inside one tick without nudging it", () => {
    const { renderer } = rig();
    renderer.update(frame(1, 0));
    renderer.createOrUpdateEntity(boxAt("entity.roger", 0));
    renderer.update(frame(2, 0));
    renderer.createOrUpdateEntity({ ...boxAt("entity.roger", 0), color: 0xff0000 });
    renderer.update(frame(2, 0));
    expect(meshOf(renderer, "entity.roger").position.x).toBe(0);
    renderer.update(frame(2, 0));
    expect(meshOf(renderer, "entity.roger").position.x).toBe(0);
  });

  it("shares cached geometry and materials across entities", () => {
    const { renderer } = rig();
    renderer.createOrUpdateEntity(boxAt("entity.a", 0));
    renderer.createOrUpdateEntity(boxAt("entity.b", 5));
    expect(meshOf(renderer, "entity.b").geometry).toBe(meshOf(renderer, "entity.a").geometry);
    expect(renderer.sceneRenderables()).toBe(2);
  });

  it("removes an entity and forgets its pose", () => {
    const { renderer } = rig();
    renderer.createOrUpdateEntity(boxAt("entity.roger", 1));
    renderer.removeEntity("entity.roger");
    expect(renderer.stats.entities).toBe(0);
    expect(renderer.sceneRenderables()).toBe(0);
    expect(renderer.sceneGraph().getObjectByName("entity:entity.roger")).toBeUndefined();
    expect(() => renderer.removeEntity("entity.never.existed")).not.toThrow();
  });

  it("re-places an entity from the pose buffer after a re-send", () => {
    const { renderer } = rig();
    renderer.update(frame(1, 0));
    renderer.createOrUpdateEntity(boxAt("entity.roger", 0));
    renderer.update(frame(2, 0));
    renderer.createOrUpdateEntity(boxAt("entity.roger", 8));
    renderer.update(frame(2, 0.25));
    expect(meshOf(renderer, "entity.roger").position.x).toBeCloseTo(2, 6);
  });
});

describe("ThreeRenderer debug labels", () => {
  it("registers a label with the mesh position it belongs to", () => {
    const { renderer } = rig();
    renderer.update(frame(1, 0));
    renderer.createOrUpdateEntity({ ...boxAt("entity.interactable.door", 2), debugLabel: "door.main" });
    renderer.update(frame(1, 0));
    expect(renderer.debugLabels()).toEqual([
      { entityId: "entity.interactable.door", label: "door.main", position: { x: 2, y: 0, z: 0 } },
    ]);
    expect(meshOf(renderer, "entity.interactable.door").userData.debugLabel).toBe("door.main");
  });

  it("drops a label when the descriptor stops carrying one", () => {
    const { renderer } = rig();
    renderer.createOrUpdateEntity({ ...boxAt("entity.roger", 0), debugLabel: "roger" });
    renderer.createOrUpdateEntity(boxAt("entity.roger", 0));
    expect(renderer.debugLabels()).toEqual([]);
    expect(meshOf(renderer, "entity.roger").userData.debugLabel).toBeUndefined();
  });

  it("drops the label with the entity", () => {
    const { renderer } = rig();
    renderer.createOrUpdateEntity({ ...boxAt("entity.roger", 0), debugLabel: "roger" });
    renderer.removeEntity("entity.roger");
    expect(renderer.debugLabels()).toEqual([]);
  });
});

describe("ThreeRenderer zone streaming", () => {
  it("streams the hallway blockout in and back out", async () => {
    const { renderer } = rig();
    await renderer.setActiveZones([{ zoneId: HALLWAY, weight: 1 }]);
    expect(renderer.stats.activeZones).toEqual([HALLWAY]);
    expect(renderer.sceneRenderables()).toBe(HALLWAY_STUB_RENDERABLES);
    expect(renderer.sceneGraph().getObjectByName(`zone:${HALLWAY}`)?.parent?.name).toBe("rbr2.zones");

    await renderer.setActiveZones([]);
    expect(renderer.sceneRenderables()).toBe(0);
    expect(renderer.stats.activeZones).toEqual([]);
  });

  it("accepts the hallway spelling the content docs use", async () => {
    const { renderer } = rig();
    await renderer.setActiveZones([{ zoneId: HALLWAY_MAIN_ZONE_LITERAL as ZoneId, weight: 1 }]);
    expect(renderer.sceneRenderables()).toBe(HALLWAY_STUB_RENDERABLES);
  });

  it("warns and carries on for a zone with no content yet", async () => {
    const { renderer, warnings } = rig();
    await renderer.setActiveZones([{ zoneId: "zone.classroom.101" as ZoneId, weight: 1 }]);
    expect(renderer.sceneRenderables()).toBe(0);
    expect(renderer.stats.activeZones).toEqual([]);
    expect(warnings.some((message) => message.includes("no scene stub"))).toBe(true);
  });

  it("keeps entity renderables and zone renderables counted together", async () => {
    const { renderer } = rig();
    renderer.createOrUpdateEntity(boxAt("entity.roger", 0));
    await renderer.setActiveZones([{ zoneId: HALLWAY, weight: 1 }]);
    expect(renderer.sceneRenderables()).toBe(HALLWAY_STUB_RENDERABLES + 1);
  });

  it("holds a cross-fading zone visible at partial weight", async () => {
    const { renderer } = rig();
    await renderer.setActiveZones([{ zoneId: HALLWAY, weight: 0.5 }]);
    expect(renderer.sceneGraph().getObjectByName(`zone:${HALLWAY}`)?.visible).toBe(true);
    await renderer.setActiveZones([{ zoneId: HALLWAY, weight: 0 }]);
    expect(renderer.sceneGraph().getObjectByName(`zone:${HALLWAY}`)?.visible).toBe(false);
    expect(renderer.stats.activeZones).toEqual([HALLWAY]);
  });
});

describe("ThreeRenderer VFX", () => {
  it("places a pooled marker and ages it out on the simulation clock", () => {
    const { renderer } = rig();
    renderer.update(frame(100, 0));
    renderer.spawnVfx(cueAt());
    expect(renderer.stats.vfxActive).toBe(1);
    expect(renderer.sceneRenderables()).toBe(1);

    renderer.update(frame(100 + VFX_LIFETIME_TICKS - 1, 0));
    expect(renderer.stats.vfxActive).toBe(1);
    renderer.update(frame(100 + VFX_LIFETIME_TICKS, 0));
    expect(renderer.stats.vfxActive).toBe(0);
    expect(renderer.sceneRenderables()).toBe(0);
  });

  it("shares one marker geometry across cues", () => {
    const { renderer } = rig();
    renderer.spawnVfx(cueAt("vfx.smoke_bomb", 0));
    renderer.spawnVfx(cueAt("vfx.tart", 2));
    const markers = renderer.sceneGraph().getObjectByName("rbr2.vfx")?.children ?? [];
    const first = markers[0];
    const second = markers[1];
    if (!(first instanceof Mesh) || !(second instanceof Mesh)) throw new Error("expected two markers");
    expect(second.geometry).toBe(first.geometry);
    expect(second.material).toBe(first.material);
  });

  it("drops cues past the backend VFX ceiling instead of stalling the frame", () => {
    const { renderer, warnings } = rig("webgl2");
    const limit = BACKEND_BUDGET_LIMITS.webgl2.vfxInstances;
    for (let index = 0; index < limit + 3; index += 1) {
      renderer.spawnVfx(cueAt(index % 2 === 0 ? "vfx.smoke_bomb" : "vfx.tart", index));
    }
    expect(renderer.stats.vfxActive).toBe(limit);
    expect(renderer.stats.vfxDropped).toBe(3);
    expect(warnings.some((message) => message.includes("VFX budget full"))).toBe(true);
  });
});

describe("ThreeRenderer camera", () => {
  it("applies a camera state set outside the frame loop", () => {
    const { renderer } = rig();
    const state: CameraState = {
      target: { x: 0, y: 1, z: 0 },
      distance: 6,
      yaw: Math.PI / 2,
      pitch: 0,
      fieldOfViewDeg: 60,
    };
    renderer.setCameraState(state);
    expect(renderer.currentCameraState()).toBe(state);
    expect(cameraOf(renderer).position.x).toBeCloseTo(6, 6);
    expect(cameraOf(renderer).position.y).toBeCloseTo(1, 6);
  });

  it("lets the frame's camera win, per frame", () => {
    const { renderer } = rig();
    renderer.setCameraState({ ...DEFAULT_CAMERA_STATE, yaw: Math.PI / 2 });
    renderer.update(frame(1, 0, DEFAULT_CAMERA_STATE));
    expect(renderer.currentCameraState()).toBe(DEFAULT_CAMERA_STATE);
    expect(cameraOf(renderer).position.x).toBeCloseTo(0, 5);
    expect(cameraOf(renderer).position.z).toBeCloseTo(
      DEFAULT_CAMERA_STATE.distance * Math.cos(DEFAULT_CAMERA_STATE.pitch),
      5,
    );
  });
});

/* ── ARCH-004: the command channel and the scene ray (D-728 / D-730) ───────────────────────────── */

describe("ThreeRenderer.sendCameraCommand", () => {
  it("moves the adapter's own camera without waiting for a frame", () => {
    // The whole reason the method is on the contract: input arrives between frames, and the adapter is
    // the only thing that knows the rig's current clamped values.
    const { renderer } = rig();
    renderer.sendCameraCommand({ kind: "yaw", deltaYaw: Math.PI / 2 });
    expect(renderer.currentCameraState().yaw).toBeCloseTo(Math.PI / 2, 12);
    expect(cameraOf(renderer).position.x).toBeCloseTo(
      DEFAULT_CAMERA_STATE.distance * Math.cos(DEFAULT_CAMERA_STATE.pitch),
      5,
    );
  });

  it("applies its own clamps to a delta the caller had no business sending", () => {
    // The renderer stays policy-free about *what a command means* and total about *what the rig will
    // tolerate* (D-730). A wheel spun far enough must park at the envelope, not fly past it.
    const { renderer } = rig();
    renderer.sendCameraCommand({ kind: "zoom", deltaDistance: 500 });
    expect(renderer.currentCameraState().distance).toBe(CAMERA_DISTANCE_MAX);
    renderer.sendCameraCommand({ kind: "pitch", deltaPitch: -50 });
    expect(renderer.currentCameraState().pitch).toBe(CAMERA_PITCH_MIN);
    // The eye still respects RNDR-001a's floor clamp — the two bounds compose instead of fighting.
    expect(cameraOf(renderer).position.y).toBeGreaterThanOrEqual(0.25);
  });

  it("drops a non-finite delta without touching the rig or the projection", () => {
    // A pointer-lock handler that has not seen a movementX yet, or a `NaN` that leaked in from a
    // normalisation elsewhere, must leave the frame as it was rather than re-aim the camera.
    const { renderer } = rig();
    const before = renderer.currentCameraState();
    const beforePosition = cameraOf(renderer).position.clone();
    const beforeProjection = cameraOf(renderer).projectionMatrix.elements.join(",");
    renderer.sendCameraCommand({ kind: "yaw", deltaYaw: NaN });
    renderer.sendCameraCommand({ kind: "zoom", deltaDistance: Infinity });
    expect(renderer.currentCameraState()).toBe(before);
    expect(cameraOf(renderer).position.distanceTo(beforePosition)).toBe(0);
    expect(cameraOf(renderer).projectionMatrix.elements.join(",")).toBe(beforeProjection);
  });

  it("switches framing through a preset while keeping the player's heading", () => {
    const { renderer } = rig();
    renderer.sendCameraCommand({ kind: "yaw", deltaYaw: 1 });
    renderer.sendCameraCommand({ kind: "setPreset", presetId: "wide" });
    const state = renderer.currentCameraState();
    expect(state.presetId).toBe("wide");
    expect(state.distance).toBe(CAMERA_PRESETS.wide.distance);
    expect(cameraOf(renderer).fov).toBe(CAMERA_PRESETS.wide.fieldOfViewDeg);
    expect(state.yaw).toBeCloseTo(1, 12);
  });

  it("lets the frame's camera win, per frame, when the shell pins authority to the renderer", () => {
    // The pre-RNDR-004 behaviour kept reachable on purpose: `apps/character-designer`'s turntable drives the
    // camera purely through `CameraState` and never sends a command, and any shell that wants the frame to be
    // the whole truth can still say `cameraAuthority: "renderer"`. This is the case RNDR-004 was expected to
    // edit rather than regress — it moves here from "what the default does" to "what this mode does".
    const { renderer } = rig("webgl2", "high", { cameraAuthority: "renderer" });
    renderer.sendCameraCommand({ kind: "yaw", deltaYaw: Math.PI / 2 });
    renderer.update(frame(1, 0, DEFAULT_CAMERA_STATE));
    expect(renderer.currentCameraState().yaw).toBe(DEFAULT_CAMERA_STATE.yaw);
  });

  it("keeps a command's framing past the frames that follow it, and still follows their target", () => {
    // RNDR-004 Deliverable 2's ownership pair in one assertion, and the reason the default is `"auto"`: the
    // angles pass to the rig at the first command, so ten frames that all say `yaw: 0` cannot undo the orbit
    // — while the `target` inside those same frames keeps carrying the camera with the player, because that
    // half of the state stayed the sim's (D-732). Before this packet the frame won and the orbit lasted one
    // tick, which is the bug the packet exists to close.
    const { renderer } = rig();
    renderer.sendCameraCommand({ kind: "yaw", deltaYaw: Math.PI / 2 });
    const yawAfterCommand = renderer.currentCameraState().yaw;
    expect(yawAfterCommand).not.toBe(DEFAULT_CAMERA_STATE.yaw);
    let firstX: number | null = null;
    let lastX = 0;
    for (let tick = 1; tick <= 10; tick += 1) {
      renderer.update(frame(tick, 0, { ...DEFAULT_CAMERA_STATE, target: { x: tick, y: 0.95, z: 0 } }));
      const x = cameraOf(renderer).position.x;
      if (firstX === null) firstX = x;
      lastX = x;
    }
    expect(renderer.currentCameraState().yaw).toBe(yawAfterCommand);
    expect(renderer.currentCameraState().target).toEqual({ x: 10, y: 0.95, z: 0 });
    // The eye orbits the authoritative target, so a player walking +X at one metre a tick carries the eye
    // with him — nine ticks of travel, spring lag notwithstanding, since lag moves the look-at, not the arm.
    expect(lastX - (firstX ?? 0)).toBeCloseTo(9, 6);
  });
});

describe("ThreeRenderer.raycastScene", () => {
  /** One unit cube at the origin; every ray below runs along +Z through it. */
  function cubeAtOrigin(tiltDeg = 0): RenderEntity {
    const half = (tiltDeg * Math.PI) / 360;
    return {
      entityId: "entity.roger",
      primitive: { kind: "box", size: { x: 1, y: 1, z: 1 } },
      transform: {
        position: { x: 0, y: 0, z: 0 },
        rotation: { x: Math.sin(half), y: 0, z: 0, w: Math.cos(half) },
      },
    };
  }

  const along = { x: 0, y: 0, z: 1 };
  const fromBehind = { x: 0, y: 0, z: -5 };

  it("answers with the nearest mesh, its name, its face and its range", () => {
    const { renderer } = rig();
    renderer.createOrUpdateEntity(cubeAtOrigin());
    const hit = renderer.raycastScene(fromBehind, along, 20);
    expect(hit).not.toBeNull();
    // The `entity:` prefix is adapter bookkeeping; a hit reports the id a developer typed (D-728).
    expect(hit?.entityId).toBe("entity.roger");
    expect(hit?.distance).toBeCloseTo(4.5, 6);
    expect(hit?.point).toEqual({ x: 0, y: 0, z: -0.5 });
    expect(hit?.normal).toEqual({ x: 0, y: 0, z: -1 });
  });

  it("answers with level geometry, named as the stub named it", async () => {
    // Occlusion is mostly *walls*, and walls live under the zone root rather than the entity root. A
    // query that walked only entities would let the camera sit inside a corridor unseen.
    const { renderer } = rig();
    await renderer.setActiveZones([{ zoneId: HALLWAY, weight: 1 }]);
    const hit = renderer.raycastScene({ x: 0, y: 3, z: 0 }, { x: 0, y: -1, z: 0 }, 10);
    expect(hit?.entityId).toBe("hallway.floor");
    expect(hit?.distance).toBeCloseTo(3, 6);
    expect(hit?.normal).toEqual({ x: 0, y: 1, z: 0 });
  });

  it("reports the hit face's world-space normal, not its object-space one", () => {
    // three hands back the vertex normal in object space (`sceneHitNormal`'s comment). Tilting the box
    // 45° about X is what makes the difference visible: an unconverted normal would sit on an axis.
    const { renderer } = rig();
    renderer.createOrUpdateEntity(cubeAtOrigin(45));
    const hit = renderer.raycastScene(fromBehind, along, 20);
    expect(hit).not.toBeNull();
    expect(Math.abs(hit!.normal.y)).toBeGreaterThan(0.5);
    expect(hit!.normal.z).toBeLessThan(-0.5);
    expect(Math.hypot(hit!.normal.x, hit!.normal.y, hit!.normal.z)).toBeCloseTo(1, 6);
  });

  it("answers null for a ray that reaches nothing", () => {
    const { renderer } = rig();
    renderer.createOrUpdateEntity(cubeAtOrigin());
    // Short of the cube, and past it: `maxDistance` is honoured, so an arm length is a real bound.
    expect(renderer.raycastScene(fromBehind, along, 4)).toBeNull();
    expect(renderer.raycastScene({ x: 0, y: 0, z: 5 }, along, 20)).toBeNull();
  });

  it("answers null for a degenerate ray instead of guessing", () => {
    const { renderer } = rig();
    renderer.createOrUpdateEntity(cubeAtOrigin());
    const degenerate: Array<readonly [string, () => unknown]> = [
      ["a non-finite origin", () => renderer.raycastScene({ x: NaN, y: 0, z: -5 }, along, 20)],
      ["a non-finite direction", () => renderer.raycastScene(fromBehind, { x: 0, y: NaN, z: 1 }, 20)],
      ["a non-finite distance", () => renderer.raycastScene(fromBehind, along, NaN)],
      ["a zero distance", () => renderer.raycastScene(fromBehind, along, 0)],
      ["a negative distance", () => renderer.raycastScene(fromBehind, along, -1)],
      ["a zero-length direction", () => renderer.raycastScene(fromBehind, { x: 0, y: 0, z: 0 }, 20)],
    ];
    // Each of these has a legal-looking answer the rig must refuse: a degenerate ray has no *nearest*
    // hit, and a pull distance derived from `NaN` is how a camera ends up inside a wall for good
    // (D-729's pull-in is measured in exactly this number).
    for (const [label, ask] of degenerate) {
      expect(ask(), label).toBeNull();
    }
  });

  it("skips an invisible node and everything under it", () => {
    // `Raycaster` does not consult `visible`, so the walk has to (D-728). A zone that has streamed out
    // to weight 0 has to stop occluding the moment it stops drawing.
    const { renderer } = rig();
    renderer.createOrUpdateEntity(cubeAtOrigin());
    meshOf(renderer, "entity.roger").visible = false;
    expect(renderer.raycastScene(fromBehind, along, 20)).toBeNull();
  });

  it("drops a zone that has streamed out", async () => {
    const { renderer } = rig();
    await renderer.setActiveZones([{ zoneId: HALLWAY, weight: 1 }]);
    const down = { x: 0, y: -1, z: 0 };
    expect(renderer.raycastScene({ x: 0, y: 3, z: 0 }, down, 10)).not.toBeNull();
    await renderer.setActiveZones([{ zoneId: HALLWAY, weight: 0 }]);
    expect(renderer.raycastScene({ x: 0, y: 3, z: 0 }, down, 10)).toBeNull();
  });

  it("prunes an excluded entity's whole subtree, not just the node a hit named", () => {
    // The point of D-729's exclusion list: the camera ray must be able to ignore the character it is
    // following. A gltf character is a *subtree* sharing one stamped id, so matching per-node would
    // leave its arms in the way.
    const { renderer } = rig();
    renderer.createOrUpdateEntity(cubeAtOrigin());
    expect(renderer.raycastScene(fromBehind, along, 20, { excludeEntityIds: ["entity.roger"] })).toBeNull();
    // An id that is not there changes nothing.
    expect(
      renderer.raycastScene(fromBehind, along, 20, { excludeEntityIds: ["entity.microwave"] }),
    ).not.toBeNull();
  });

  it("answers null for a semantic-tag filter while nothing is tagged", () => {
    // Honest rather than convenient: nothing authors `userData.semanticTag` until WRLD-001's prop
    // records, so a tag-filtered query has to miss rather than pretend to have filtered.
    const { renderer } = rig();
    renderer.createOrUpdateEntity(cubeAtOrigin());
    expect(renderer.raycastScene(fromBehind, along, 20, { onlySemanticTags: ["wall"] })).toBeNull();
  });

  it("does not let VFX stand in front of the camera", () => {
    // The VFX root is deliberately not walked: markers are translucent with `depthWrite: false`, so
    // they paint over the scene without ever being something to keep the camera out of.
    const { renderer } = rig();
    renderer.spawnVfx(cueAt());
    expect(renderer.stats.vfxActive).toBe(1);
    expect(renderer.raycastScene({ x: 0, y: 1, z: -5 }, { x: 0, y: 1, z: 1 }, 20)).toBeNull();
  });

  it("never answers from the lights or the camera it shares the scene with", () => {
    // The scene's own children must not be queryable: a rig that hits its own camera computes an arm
    // length of zero and pulls itself inside the level permanently.
    const { renderer } = rig();
    expect(renderer.sceneGraph().children.length).toBeGreaterThan(0);
    expect(renderer.raycastScene({ x: 0, y: 0, z: 0 }, along, 100)).toBeNull();
  });
});

describe("ThreeRenderer frame calls", () => {
  it("pushes the scene and camera to the backend and records its counters", async () => {
    const setup = await initialised();
    setup.renderer.render(frame(1, 0));
    expect(setup.fake.renders).toHaveLength(1);
    expect(setup.fake.renders[0]?.scene).toBe(setup.renderer.sceneGraph());
    expect(setup.fake.renders[0]?.camera).toBe(cameraOf(setup.renderer));
    expect(setup.renderer.stats.framesRendered).toBe(1);
    expect(setup.renderer.stats.backendStats).toEqual({ drawCalls: 7, triangles: 21 });
  });

  it("renders without a backend while the shell has not initialised one", () => {
    const { renderer } = rig();
    expect(() => renderer.render(frame(1, 0))).not.toThrow();
    expect(renderer.stats.framesRendered).toBe(1);
    expect(renderer.stats.backendStats).toEqual({ drawCalls: null, triangles: null });
  });

  it("keeps update and render idempotent for the same frame", () => {
    const { renderer } = rig();
    renderer.createOrUpdateEntity(boxAt("entity.roger", 0));
    renderer.update(frame(2, 0.5));
    renderer.createOrUpdateEntity(boxAt("entity.roger", 10));
    renderer.update(frame(2, 0.5));
    const first = meshOf(renderer, "entity.roger").position.x;
    renderer.render(frame(2, 0.5));
    renderer.render(frame(2, 0.5));
    expect(meshOf(renderer, "entity.roger").position.x).toBeCloseTo(first, 6);
    expect(renderer.stats.framesUpdated).toBe(2);
    expect(renderer.stats.framesRendered).toBe(2);
  });

  it("advances render state while paused without painting", () => {
    const { renderer } = rig();
    renderer.update(frame(1, 0));
    renderer.update(frame(2, 0));
    expect(renderer.stats.framesUpdated).toBe(2);
    expect(renderer.stats.framesRendered).toBe(0);
  });
});

describe("ThreeRenderer budgets", () => {
  it("reports no violations for a scene inside the backend budget", () => {
    const { renderer, warnings } = rig();
    renderer.createOrUpdateEntity(boxAt("entity.roger", 0));
    expect(renderer.stats.budgetViolations).toEqual([]);
    expect(warnings).toEqual([]);
  });

  it("warns once while the scene stays over the draw-call budget", async () => {
    const geometry = new BoxGeometry(1, 1, 1);
    const material = new MeshBasicMaterial();
    const limit = BACKEND_BUDGET_LIMITS.webgl2.drawCalls;
    const { renderer, warnings } = rig("webgl2", "high", {
      zoneStubFor: () => {
        const root = new Group();
        for (let index = 0; index < limit + 1; index += 1) root.add(new Mesh(geometry, material));
        return { root };
      },
    });

    await renderer.setActiveZones([{ zoneId: HALLWAY, weight: 1 }]);
    renderer.update(frame(1, 0));
    renderer.update(frame(2, 0));

    expect(renderer.stats.budgetViolations.map((violation) => violation.dimension)).toEqual(["drawCalls"]);
    expect(warnings.filter((message) => message.includes("drawCalls"))).toHaveLength(1);
    renderer.dispose();
  });

  it("keeps the scene's two lights inside the WebGL2 light budget", () => {
    const { renderer } = rig("webgl2");
    expect(renderer.stats.dynamicLights).toBeLessThan(BACKEND_BUDGET_LIMITS.webgl2.dynamicLights);
  });

  it("counts a resident zone's own fixtures in the dynamic-light stat", async () => {
    const { renderer } = rig("webgl2", "high");
    await renderer.setActiveZones([{ zoneId: HALLWAY, weight: 1 }]);
    // RNDR-009: a corridor is now lit by fixtures hanging inside it rather than by the same two
    // scene lights that light an open quad — which is what made every hallway read as a flat box.
    // The stat counts what is actually in the scene graph, so 06's ceiling has to hold with the
    // fixtures in it, not without them.
    expect(renderer.stats.dynamicLights).toBeGreaterThan(2);
    expect(renderer.stats.dynamicLights).toBeLessThan(BACKEND_BUDGET_LIMITS.webgl2.dynamicLights);
    expect(renderer.stats.budgetViolations.map((violation) => violation.dimension)).not.toContain(
      "dynamicLights",
    );
  });

  it("casts no shadow from a zone fixture, and leaves nothing behind when the zone unloads", async () => {
    const { renderer } = rig("webgl2", "high");
    await renderer.setActiveZones([{ zoneId: HALLWAY, weight: 1 }]);
    const casters: string[] = [];
    renderer.sceneGraph().traverse((object) => {
      if (object instanceof Light && object.castShadow) casters.push(object.name);
    });
    // 06 "baked lighting" is untouched by this packet: one key, no shadow casters, on both
    // backends, with zone fixtures installed or not.
    expect(casters).toEqual([]);
    await renderer.setActiveZones([]);
    expect(renderer.stats.dynamicLights).toBe(2);
  });
});

describe("ThreeRenderer dispose", () => {
  it("frees the backend, the shared resources and the scene graph", async () => {
    const setup = await initialised();
    const { renderer, fake } = setup;
    renderer.createOrUpdateEntity(boxAt("entity.roger", 0));
    await renderer.setActiveZones([{ zoneId: HALLWAY, weight: 1 }]);

    const mesh = meshOf(renderer, "entity.roger");
    const geometryDispose = vi.spyOn(mesh.geometry, "dispose");
    const materialDispose = vi.spyOn(mesh.material as Material, "dispose");

    renderer.dispose();

    expect(fake.disposeCount()).toBe(1);
    expect(geometryDispose).toHaveBeenCalledTimes(1);
    expect(materialDispose).toHaveBeenCalledTimes(1);
    expect(renderer.sceneGraph().children).toHaveLength(0);
    expect(renderer.stats.disposed).toBe(true);
    expect(renderer.stats.entities).toBe(0);
    expect(renderer.debugLabels()).toEqual([]);
  });

  it("is idempotent and never disposes the backend twice", async () => {
    const setup = await initialised();
    setup.renderer.dispose();
    setup.renderer.dispose();
    expect(setup.fake.disposeCount()).toBe(1);
  });

  it("rejects every frame-loop call after dispose", async () => {
    const setup = await initialised();
    setup.renderer.dispose();
    const { renderer } = setup;
    expect(() => renderer.resize(10, 10, 1)).toThrow(RendererDisposedError);
    expect(() => renderer.update(frame(1, 0))).toThrow(RendererDisposedError);
    expect(() => renderer.render(frame(1, 0))).toThrow(RendererDisposedError);
    expect(() => renderer.createOrUpdateEntity(boxAt("entity.roger", 0))).toThrow(RendererDisposedError);
    expect(() => renderer.removeEntity("entity.roger")).toThrow(RendererDisposedError);
    expect(() => renderer.spawnVfx(cueAt())).toThrow(RendererDisposedError);
    expect(() => renderer.setCameraState(DEFAULT_CAMERA_STATE)).toThrow(RendererDisposedError);
    expect(() => renderer.sendCameraCommand({ kind: "yaw", deltaYaw: 0.1 })).toThrow(RendererDisposedError);
    expect(() => renderer.raycastScene({ x: 0, y: 0, z: 0 }, { x: 0, y: 0, z: 1 }, 10)).toThrow(
      RendererDisposedError,
    );
    await expect(renderer.setActiveZones([])).rejects.toBeInstanceOf(RendererDisposedError);
  });
});

describe("renderer factory helpers", () => {
  it("createThreeRenderer maps a detected capability onto the adapter", () => {
    const renderer = createThreeRenderer({ backend: "webgpu", qualityTier: "medium" });
    expect(renderer.backend).toBe("webgpu");
    expect(renderer.qualityTier).toBe("medium");
    renderer.dispose();
  });

  it("DEFAULT_ZONE_STUB_FOR knows only the hallway blockout", () => {
    expect(DEFAULT_ZONE_STUB_FOR(HALLWAY)).not.toBeNull();
    expect(DEFAULT_ZONE_STUB_FOR(HALLWAY_MAIN_ZONE_LITERAL as ZoneId)).not.toBeNull();
    expect(DEFAULT_ZONE_STUB_FOR("zone.gymnasium" as ZoneId)).toBeNull();
  });
});

/**
 * RNDR-008 / D-771: the placeholder exterior is the one renderer option that adds *geometry*, so these tests
 * are mostly about what it must not disturb. `sceneRenderables()` is the draw-call proxy a dozen assertions
 * elsewhere pin to exact numbers, `apps/character-designer` reads `sceneGraph().children` positionally, and
 * `raycastScene()` is what the camera's occlusion arm and the pranks' targeting both read — an 800 m plate
 * that joined that target list would answer every downward probe, which is this packet's own false-condition
 * and the reason the exterior hangs off `rbr2.exterior` rather than `rbr2.zones`.
 */
describe("ThreeRenderer placeholder exterior", () => {
  const STANDING_CHILDREN = [
    "rbr2.zones",
    "rbr2.entities",
    "rbr2.vfx",
    "rbr2.light.hemisphere",
    "rbr2.light.key",
    "rbr2.camera",
  ] as const;

  function childNames(renderer: ThreeRenderer): string[] {
    return renderer.sceneGraph().children.map((child) => child.name);
  }

  it("leaves the scene graph, the budget and the stats alone when the option is off", () => {
    const { renderer } = rig();
    expect(childNames(renderer)).toEqual([...STANDING_CHILDREN]);
    expect(named(renderer.sceneGraph(), RENDERER_EXTERIOR_NAMES.root)).toBeUndefined();
    expect(renderer.sceneRenderables()).toBe(0);
    expect(renderer.stats.placeholderExterior).toEqual({ enabled: false, renderables: 0 });
    renderer.dispose();
  });

  it("mounts one named root holding the two named objects, after the standing roots", () => {
    const { renderer } = rig("webgl2", "high", { placeholderExterior: true });
    const scene = renderer.sceneGraph();
    expect(childNames(renderer)).toEqual([...STANDING_CHILDREN, RENDERER_EXTERIOR_NAMES.root]);
    const root = named(scene, RENDERER_EXTERIOR_NAMES.root);
    expect(root?.children).toHaveLength(2);
    for (const name of [RENDERER_EXTERIOR_NAMES.ground, RENDERER_EXTERIOR_NAMES.backdrop]) {
      expect(named(scene, name)?.parent).toBe(root);
    }
    renderer.dispose();
  });

  it("costs exactly two renderables, and does not disturb an entity's count", () => {
    const bare = rig("webgl2", "high", { placeholderExterior: true }).renderer;
    expect(bare.sceneRenderables()).toBe(2);
    bare.createOrUpdateEntity(boxAt("entity.roger", 3));
    expect(bare.sceneRenderables()).toBe(3);
    bare.dispose();
  });

  it("reports itself in stats, which is how the overlay and a PR screenshot agree it is on", () => {
    const { renderer } = rig("webgl2", "low", { placeholderExterior: true });
    expect(renderer.stats.placeholderExterior).toEqual({ enabled: true, renderables: 2 });
    renderer.dispose();
  });

  it("takes the gradient from the adapter's quality tier, not a default of its own", () => {
    // The `qualityTier` seam D-771:209-210 asks for, asserted where the tier is actually held. A builder that
    // ignored the tier it was handed would still pass `exterior.test.ts` — that file calls the builder
    // directly — and give every machine the same sky. Compared as a *set* of colours rather than per vertex:
    // `CylinderGeometry`'s ring order is three's business, and `exterior.test.ts` already binds each stop to
    // its own latitude, so this test only has to prove the adapter's tier reached the geometry.
    const coloursOf = (tier: QualityTier): string[] => {
      const renderer = rig("webgl2", tier, { placeholderExterior: true }).renderer;
      const backdrop = renderer.sceneGraph().getObjectByName(RENDERER_EXTERIOR_NAMES.backdrop) as Mesh;
      const attribute = backdrop.geometry.getAttribute("color");
      const seen = new Set<string>();
      for (let vertex = 0; vertex < attribute.count; vertex += 1) {
        seen.add(
          [
            attribute.getX(vertex).toFixed(6),
            attribute.getY(vertex).toFixed(6),
            attribute.getZ(vertex).toFixed(6),
          ].join(","),
        );
      }
      renderer.dispose();
      return [...seen].sort();
    };

    for (const tier of ["low", "high"] as const) {
      const stops = exteriorGradientStops(tier);
      const want = [new Color(stops.horizonHex), new Color(stops.zenithHex)]
        .map((colour) =>
          [colour.r, colour.g, colour.b].map((channel) => channel.toFixed(6)).join(","),
        )
        .sort();
      // Exactly two authored values, and they are this tier's — not `low`'s by default.
      expect(coloursOf(tier)).toEqual(want);
    }
    expect(coloursOf("low")).not.toEqual(coloursOf("high"));
  });

  it("is invisible to scene queries, which is what keeps the plate from being the ground", () => {
    const { renderer } = rig("webgl2", "high", { placeholderExterior: true });
    renderer.update(frame(1, 0));
    // Straight down, well away from anything real, and long enough to reach the plate if it were a target.
    expect(renderer.raycastScene({ x: 40, y: 5, z: -40 }, { x: 0, y: -1, z: 0 }, 1000)).toBeNull();
    // And up, into the backdrop's inside face.
    expect(renderer.raycastScene({ x: 0, y: 1.6, z: 0 }, { x: 0, y: 1, z: 0 }, 5000)).toBeNull();
    // A real entity in the same path still answers, so the null above is the root list, not a broken probe.
    renderer.createOrUpdateEntity(boxAt("entity.crate", 40, 2));
    const hit = renderer.raycastScene({ x: 40, y: 5, z: 0 }, { x: 0, y: -1, z: 0 }, 1000);
    expect(hit?.entityId).toBe("entity.crate");
    renderer.dispose();
  });

  it("rides with the camera, so the wall is wherever the eye can reach it", () => {
    // The exterior is framed, not placed. `EXTERIOR_BACKDROP_RADIUS_M + CAMERA_DISTANCE_MAX < CAMERA_FAR` is a
    // guarantee about the wall in *front of the frame* only while the group stays centred on the eye; centred on
    // the origin instead, the far end of the strip leaves the backdrop outside the frustum and the player is
    // looking at `SCENE_BACKGROUND_COLOR` — the exact thing D-771 exists to end. Asserted against the rig's own
    // camera, so a change to the chase rig cannot quietly outrun this.
    const { renderer } = rig("webgl2", "high", { placeholderExterior: true });
    const scene = renderer.sceneGraph();
    const root = named(scene, RENDERER_EXTERIOR_NAMES.root);
    expect(root).toBeDefined();
    const camera = cameraOf(renderer);

    renderer.render(frame(1, 0));
    expect(root!.position.x).toBeCloseTo(camera.position.x, 6);
    expect(root!.position.z).toBeCloseTo(camera.position.z, 6);
    // x/z only, and always: the plate is the ground plane, and a plate that rode the camera's height would stop
    // being the surface every other height in this scene is measured against.
    expect(root!.position.y).toBe(0);

    // A different framing must mean a different centre — a new state, not a nudge, so this is about following.
    renderer.render(
      frame(2, 0, { ...DEFAULT_CAMERA_STATE, target: { x: 22, y: 1, z: -37 }, distance: 9, yaw: 0.8 }),
    );
    expect(root!.position.x).toBeCloseTo(camera.position.x, 6);
    expect(root!.position.z).toBeCloseTo(camera.position.z, 6);
    expect(root!.position.y).toBe(0);
    renderer.dispose();
  });

  it("is detached and disposed with the renderer, leaving no orphan behind", () => {
    const { renderer } = rig("webgl2", "high", { placeholderExterior: true });
    const scene = renderer.sceneGraph();
    const root = named(scene, RENDERER_EXTERIOR_NAMES.root);
    const ground = named(scene, RENDERER_EXTERIOR_NAMES.ground) as Mesh;
    const backdrop = named(scene, RENDERER_EXTERIOR_NAMES.backdrop) as Mesh;
    const disposed: string[] = [];
    for (const [label, mesh] of [["ground", ground], ["backdrop", backdrop]] as const) {
      mesh.geometry.dispose = () => void disposed.push(`${label}.geometry`);
      (mesh.material as Material).dispose = () => void disposed.push(`${label}.material`);
    }

    renderer.dispose();

    expect(root?.parent).toBeNull();
    expect(named(scene, RENDERER_EXTERIOR_NAMES.root)).toBeUndefined();
    expect(disposed.sort()).toEqual(
      ["backdrop.geometry", "backdrop.material", "ground.geometry", "ground.material"].sort(),
    );
  });
});
