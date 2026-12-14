/**
 * `ThreeRenderer` — the `IRenderer` implementation (RNDR-001a).
 *
 * What this class owns, and what it deliberately does not:
 *
 *   Owns: the Three.js scene graph (zone roots, entity meshes, VFX markers, the two
 *   scene lights, the chase camera), render-side interpolation of entity transforms,
 *   the quality-tier pixel-ratio cap, budget measurement, and GPU-resource disposal.
 *
 *   Does not own: backend selection. 07 "Renderer abstraction" and
 *   `apps/web/src/capability.ts` decide WebGPU → WebGL2 → error screen, so the adapter
 *   is constructed *with* the chosen backend and `init()` refuses a `forceBackend` that
 *   contradicts it (`BackendConflictError`) rather than quietly rendering on a backend
 *   the debug overlay would then misreport.
 *
 *   Does not own: gameplay. Canon — "renderer degradation must not change gameplay" —
 *   is why nothing here may read or write simulation state, and why interpolation
 *   clamps instead of extrapolating (`pose-buffer.ts`).
 *
 * Frames arrive as two calls (`update` then `render`) because `IRenderer` says so and
 * because game-core's loop is fixed-step while presentation is not (D-708): `update`
 * advances render-side state (poses, VFX ageing, camera, budgets), `render` pushes the
 * scene to the backend. Both are idempotent for the same frame, so a shell that renders
 * twice per tick, or updates without rendering (paused), stays coherent.
 */

import {
  Color,
  DirectionalLight,
  Group,
  HemisphereLight,
  MeshBasicMaterial,
  Scene,
  SphereGeometry,
  type Mesh,
  type PerspectiveCamera,
} from "three";
import type {
  ActiveZone,
  CameraState,
  EntityId,
  IRenderer,
  QualityTier,
  RenderEntity,
  RenderFrame,
  RendererBackend,
  RendererCapability,
  RendererOptions,
  Transform,
  VfxCue,
} from "@rbr2/shared";

import {
  BackendConflictError,
  BackendUnavailableError,
  type BackendLoaderMap,
  type BackendRenderer,
  type BackendRenderStats,
} from "./backend-port";
import {
  BACKEND_BUDGET_LIMITS,
  BudgetMonitor,
  type BudgetUsage,
  type BudgetViolation,
} from "./budgets";
import {
  applyCameraAspect,
  applyCameraState,
  createCamera,
  DEFAULT_CAMERA_STATE,
} from "./camera-rig";
import {
  applyEntityDescriptor,
  applyTransform,
  createEntityMesh,
  keysOf,
  type DescriptorKeys,
  VisualResources,
} from "./entity-visuals";
import { buildHallwayMainStub, isHallwayMainZone } from "./hallway-stub";
import { PoseBuffer } from "./pose-buffer";
import { cappedDevicePixelRatio } from "./quality";
import { countLights, countRenderables, disposeSubtree, ResourceLedger } from "./resources";
import { DEFAULT_BACKEND_LOADERS } from "./three-backends";
import { createPooledMarker, VfxLedger } from "./vfx-ledger";
import { ZoneRoots, type ZoneStubBuilder } from "./zone-roots";

/** Scene background while the palette work (06 "color palette") is unowned. */
export const SCENE_BACKGROUND_COLOR = 0x1b2130;

/**
 * The adapter installs the scene's only two lights and no zone does either, so the
 * WebGL2 combined light budget of 5 has room for future content.
 */
export const SCENE_LIGHTING = {
  hemisphere: { sky: 0xcfe3ff, ground: 0x4a4f5a, intensity: 0.9 },
  directional: { color: 0xffffff, intensity: 0.55, position: [6, 10, 4] as const },
} as const;

/** Pooled VFX marker: one sphere geometry and one material for every cue in the scene. */
export const VFX_MARKER = { radius: 0.5, color: 0xffe9a8, opacity: 0.9 } as const;

/** Thrown by every render call after `dispose()`, matching the placeholder renderer. */
export class RendererDisposedError extends Error {
  constructor(method: string) {
    super(`ThreeRenderer.${method}() called after dispose()`);
    this.name = "RendererDisposedError";
  }
}

export interface ThreeRendererOptions {
  /** Backend loaders. Tests substitute a fake; production uses `DEFAULT_BACKEND_LOADERS`. */
  readonly backends?: BackendLoaderMap;
  /** Zone content builder. Defaults to the hallway blockout plus nothing for other zones. */
  readonly zoneStubFor?: ZoneStubBuilder;
  /** Where warnings go. Defaults to `console.warn` (the lint config allows warn/error). */
  readonly warn?: (message: string) => void;
}

interface EntityEntry {
  readonly mesh: Mesh;
  keys: DescriptorKeys;
}

export interface RendererStats {
  readonly backend: RendererBackend;
  readonly qualityTier: QualityTier;
  readonly framesUpdated: number;
  readonly framesRendered: number;
  readonly activeZones: readonly string[];
  readonly entities: number;
  readonly vfxActive: number;
  readonly vfxDropped: number;
  /** Renderables the adapter built — the number the draw-call budget is checked against. */
  readonly sceneRenderables: number;
  readonly dynamicLights: number;
  /** Counters the backend reported for the last frame, when it reports any. */
  readonly backendStats: BackendRenderStats;
  readonly budgetViolations: readonly BudgetViolation[];
  readonly surface: { readonly width: number; readonly height: number; readonly dpr: number };
  readonly disposed: boolean;
}

export interface DebugLabel {
  readonly entityId: EntityId;
  readonly label: string;
  /** Where the labelled mesh currently sits, i.e. the interpolated position. */
  readonly position: { readonly x: number; readonly y: number; readonly z: number };
}

/**
 * The only zone with blockout content in 001a. Every other zone resolves to `null`,
 * which `ZoneRoots` reports as a warning and then renders nothing for — the honest
 * state until CONTENT-002 delivers blockout data.
 */
export const DEFAULT_ZONE_STUB_FOR: ZoneStubBuilder = (zoneId) =>
  isHallwayMainZone(zoneId) ? buildHallwayMainStub() : null;

export class ThreeRenderer implements IRenderer {
  readonly backend: RendererBackend;
  readonly qualityTier: QualityTier;

  private readonly backends: BackendLoaderMap;

  private readonly scene = new Scene();
  private readonly camera: PerspectiveCamera = createCamera(DEFAULT_CAMERA_STATE);
  private readonly zoneRoot = new Group();
  private readonly entityRoot = new Group();
  private readonly vfxRoot = new Group();
  private readonly ledger = new ResourceLedger();
  private readonly visuals = new VisualResources(this.ledger);
  private readonly poses = new PoseBuffer();
  private readonly entities = new Map<EntityId, EntityEntry>();
  private readonly labels = new Map<EntityId, string>();
  private readonly zones: ZoneRoots;
  private readonly vfx: VfxLedger;
  private readonly budgetMonitor: BudgetMonitor;

  private backendRenderer: BackendRenderer | null = null;
  private deviceLostHandler: (() => void) | null = null;
  private cameraState: CameraState = DEFAULT_CAMERA_STATE;
  private lastFrameTick = 0;
  private lastFrameAlpha = 0;
  private surface = { width: 0, height: 0, dpr: 1 };
  private backendStats: BackendRenderStats = { drawCalls: null, triangles: null };
  private budgetViolations: readonly BudgetViolation[] = [];
  private framesUpdated = 0;
  private framesRendered = 0;
  private initialised = false;
  private disposed = false;

  constructor(backend: RendererBackend, qualityTier: QualityTier, options: ThreeRendererOptions = {}) {
    this.backend = backend;
    this.qualityTier = qualityTier;
    this.backends = options.backends ?? DEFAULT_BACKEND_LOADERS;
    const warn = options.warn ?? ((message: string) => console.warn(`[render-three] ${message}`));

    this.scene.name = "rbr2.scene";
    this.scene.background = new Color(SCENE_BACKGROUND_COLOR);
    this.zoneRoot.name = "rbr2.zones";
    this.entityRoot.name = "rbr2.entities";
    this.vfxRoot.name = "rbr2.vfx";

    // Two scene lights and no shadow casters: 06 "baked lighting" plus 07's light budgets.
    const hemisphere = new HemisphereLight(
      SCENE_LIGHTING.hemisphere.sky,
      SCENE_LIGHTING.hemisphere.ground,
      SCENE_LIGHTING.hemisphere.intensity,
    );
    hemisphere.name = "rbr2.light.hemisphere";
    const key = new DirectionalLight(SCENE_LIGHTING.directional.color, SCENE_LIGHTING.directional.intensity);
    key.name = "rbr2.light.key";
    key.position.set(...SCENE_LIGHTING.directional.position);
    key.castShadow = false;
    // The camera joins the graph so an inspector (and the tests) can find it by name.
    // A camera renders nothing, so it never affects the draw-call proxy.
    this.scene.add(this.zoneRoot, this.entityRoot, this.vfxRoot, hemisphere, key, this.camera);

    this.zones = new ZoneRoots(this.zoneRoot, options.zoneStubFor ?? DEFAULT_ZONE_STUB_FOR, this.ledger, warn);

    // Pooled VFX marker resources: allocated once per adapter, shared by every cue.
    const markerGeometry = this.ledger.adopt(new SphereGeometry(VFX_MARKER.radius, 10, 8));
    const markerMaterial = this.ledger.adopt(
      new MeshBasicMaterial({
        color: VFX_MARKER.color,
        transparent: true,
        opacity: VFX_MARKER.opacity,
        // A translucent puff must not write depth, or it occludes what is behind it.
        depthWrite: false,
      }),
    );
    this.vfx = new VfxLedger(
      this.vfxRoot,
      (cue: VfxCue) => createPooledMarker(cue, markerGeometry, markerMaterial),
      BACKEND_BUDGET_LIMITS[backend].vfxInstances,
      warn,
    );
    this.budgetMonitor = new BudgetMonitor(BACKEND_BUDGET_LIMITS[backend], warn);
  }

  /**
   * Builds the backend renderer for this adapter's backend and attaches it to the canvas.
   *
   * The scene graph already exists by then (the constructor builds it), which is
   * deliberate: the shell's boot order can feed entities and zones either side of
   * `init()` without the adapter dropping them, and tests can drive the scene graph with
   * a fake backend or none at all.
   */
  async init(canvas: HTMLCanvasElement, options: RendererOptions): Promise<void> {
    if (this.disposed) throw new RendererDisposedError("init");
    if (this.initialised) {
      throw new Error(
        "ThreeRenderer.init() called twice — a second backend renderer would leak the first GPU context.",
      );
    }
    // Selection belongs to apps/web; a contradiction here means the overlay would report
    // one backend while another paints, which is worse than failing to boot.
    if (options.forceBackend !== undefined && options.forceBackend !== this.backend) {
      throw new BackendConflictError(this.backend, options.forceBackend);
    }
    const load = this.backends[this.backend];
    if (!load) {
      throw new BackendUnavailableError(this.backend, Object.keys(this.backends) as RendererBackend[]);
    }

    options.onStatus?.(`loading three ${this.backend} backend`);
    const devicePixelRatio = Number.isFinite(globalThis.devicePixelRatio)
      ? (globalThis.devicePixelRatio as number)
      : 1;
    const dpr = cappedDevicePixelRatio(this.qualityTier, this.surface.dpr || devicePixelRatio);
    const backendRenderer = await load({ canvas, qualityTier: this.qualityTier, dpr });
    this.backendRenderer = backendRenderer;
    backendRenderer.onDeviceLost?.(() => this.deviceLostHandler?.());
    this.initialised = true;
    options.onStatus?.(`${this.backend} backend ready at dpr ${dpr}`);

    if (this.surface.width > 0 && this.surface.height > 0) {
      backendRenderer.resize(this.surface.width, this.surface.height, this.surface.dpr);
    }
    this.budgetViolations = this.budgetMonitor.check(this.budgetUsage());
  }

  /**
   * Surface size in CSS pixels plus the device's pixel ratio.
   *
   * The ratio is capped by tier (D-704): a 3x phone on `low` renders at 1x rather than
   * nine times the fragment work. The cap is the only quality lever 001a pulls — full
   * tier degradation belongs to 07's "Quality tiers and degradation" workstream and
   * needs content present to degrade.
   */
  resize(width: number, height: number, dpr: number): void {
    this.assertUsable("resize");
    const capped = cappedDevicePixelRatio(this.qualityTier, dpr);
    this.surface = { width, height, dpr: capped };
    applyCameraAspect(this.camera, width, height);
    this.backendRenderer?.resize(width, height, capped);
  }

  /** Streams zone content in and out; see `zone-roots.ts` for the residency rules. */
  async setActiveZones(zones: readonly ActiveZone[]): Promise<void> {
    this.assertUsable("setActiveZones");
    await this.zones.setActiveZones(zones);
    this.checkBudgets();
  }

  /**
   * Advances render-side state for a frame: camera, every buffered entity pose sampled
   * at `(tick, alpha)`, and VFX expiry. See the header for why this is separate from
   * `render`.
   */
  update(frame: RenderFrame): void {
    this.assertUsable("update");
    this.lastFrameTick = frame.tick;
    this.lastFrameAlpha = frame.alpha;
    this.applyCamera(frame.camera);

    for (const [entityId, entry] of this.entities) {
      const sampled = this.poses.sample(entityId, frame.tick, frame.alpha);
      if (sampled) applyTransform(entry.mesh, sampled);
    }

    this.vfx.age(frame.tick);
    this.framesUpdated += 1;
    this.checkBudgets();
  }

  /**
   * Pushes the scene to the backend.
   *
   * The camera is applied here as well as in `update`, so a shell that renders without
   * updating (paused, or holding the boot screen) still frames the scene with the camera
   * it was last given. `applyCameraState` is idempotent.
   */
  render(frame: RenderFrame): void {
    this.assertUsable("render");
    this.applyCamera(frame.camera);
    if (this.backendRenderer) {
      this.backendRenderer.render(this.scene, this.camera);
      this.backendStats = this.backendRenderer.info();
    }
    this.framesRendered += 1;
  }

  onDeviceLost(handler: () => void): void {
    this.deviceLostHandler = handler;
  }

  /**
   * Frees the scene graph, the shared resources, and the backend renderer.
   *
   * Order matters: the zone subtrees are disposed first (they own their materials), then
   * entity/VFX nodes are detached without touching the geometry and materials they share,
   * and only at the end does the ledger release those shared resources. Reversing the
   * last two steps would call `dispose()` on resources still referenced by meshes.
   */
  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;

    this.zones.dispose();
    this.vfx.clear();
    for (const entry of this.entities.values()) this.entityRoot.remove(entry.mesh);
    this.entities.clear();
    this.labels.clear();
    this.poses.clear();
    this.vfxRoot.clear();
    this.entityRoot.clear();
    disposeSubtree(this.zoneRoot, this.ledger);

    this.visuals.clear();
    this.ledger.release();

    this.backendRenderer?.dispose();
    this.backendRenderer = null;
    this.scene.clear();
    this.scene.background = null;
  }

  /**
   * Creates or updates an entity mesh, and records its transform for interpolation.
   *
   * The pose is stamped with the latest `RenderFrame.tick` the adapter has seen, because
   * `RenderEntity` carries no tick — the contract puts transforms and frames on separate
   * channels (game-core's loop calls this outside the render frame). What the drawn mesh
   * shows is always the *sampled* pose, so a re-send inside one tick restyles without
   * nudging the entity, and an entity created mid-frame appears where it belongs.
   */
  createOrUpdateEntity(entity: RenderEntity): void {
    this.assertUsable("createOrUpdateEntity");
    this.poses.record(entity.entityId, entity.transform, this.lastFrameTick);

    const existing = this.entities.get(entity.entityId);
    if (existing) {
      existing.keys = applyEntityDescriptor(existing.mesh, entity, this.visuals, existing.keys);
      this.placeMesh(entity.entityId, existing.mesh);
    } else {
      const mesh = createEntityMesh(entity, this.visuals);
      this.entityRoot.add(mesh);
      this.entities.set(entity.entityId, { mesh, keys: keysOf(entity) });
      this.placeMesh(entity.entityId, mesh);
    }

    this.recordDebugLabel(entity);
  }

  /**
   * Detaches an entity's mesh. Removing an unknown id is a no-op, so a shell that tears
   * down an entity it never created cannot fault, and the shared geometry/material are
   * left for whoever else is using them.
   */
  removeEntity(entityId: EntityId): void {
    this.assertUsable("removeEntity");
    const entry = this.entities.get(entityId);
    if (!entry) return;
    this.entityRoot.remove(entry.mesh);
    this.entities.delete(entityId);
    this.poses.forget(entityId);
    this.labels.delete(entityId);
  }

  /** Places a pooled VFX marker, or drops it when the VFX budget is already full. */
  spawnVfx(cue: VfxCue): void {
    this.assertUsable("spawnVfx");
    this.vfx.spawn(cue, this.lastFrameTick);
  }

  /**
   * Applies a camera state immediately, for callers outside the frame loop (a cutscene
   * framing a shot, a preview). `update`/`render` re-apply `RenderFrame.camera`, which is
   * authoritative for anything driven by the loop — last writer wins, per frame.
   */
  setCameraState(state: CameraState): void {
    this.assertUsable("setCameraState");
    this.applyCamera(state);
  }

  /** Counters for the debug overlay and tests. Nothing here changes rendering. */
  get stats(): RendererStats {
    return {
      backend: this.backend,
      qualityTier: this.qualityTier,
      framesUpdated: this.framesUpdated,
      framesRendered: this.framesRendered,
      activeZones: this.zones.activeIds(),
      entities: this.entities.size,
      vfxActive: this.vfx.activeCount(),
      vfxDropped: this.vfx.droppedCount(),
      sceneRenderables: this.sceneRenderables(),
      dynamicLights: countLights(this.scene),
      backendStats: this.backendStats,
      budgetViolations: this.budgetViolations,
      surface: { ...this.surface },
      disposed: this.disposed,
    };
  }

  /**
   * Debug labels the adapter is holding, with the position each belongs to.
   *
   * `RenderEntity.debugLabel` is a dev-build affordance (07: "Debug labels show
   * interactable/entity IDs in dev builds"). 001a registers and exposes them; drawing
   * them as in-world text needs a sprite/font pipeline no packet owns yet, so each
   * labelled mesh also carries `userData.debugLabel` for an inspector to read. "The
   * renderer draws no label text" is the honest gap, recorded in the packet.
   */
  debugLabels(): DebugLabel[] {
    const out: DebugLabel[] = [];
    for (const [entityId, label] of this.labels) {
      const mesh = this.entities.get(entityId)?.mesh;
      if (!mesh) continue;
      out.push({ entityId, label, position: { x: mesh.position.x, y: mesh.position.y, z: mesh.position.z } });
    }
    return out;
  }

  /** Scene renderables the adapter built — the draw-call proxy the budget is checked on. */
  sceneRenderables(): number {
    return countRenderables(this.zoneRoot) + countRenderables(this.entityRoot) + countRenderables(this.vfxRoot);
  }

  /** The camera currently framed, for tests and the overlay. */
  currentCameraState(): CameraState {
    return this.cameraState;
  }

  /** The scene graph, exposed for tests and an inspector. Mutating it is unsupported. */
  sceneGraph(): Scene {
    return this.scene;
  }

  private applyCamera(state: CameraState): void {
    this.cameraState = state;
    applyCameraState(this.camera, state);
  }

  private placeMesh(entityId: EntityId, mesh: Mesh): void {
    const sampled = this.sampledTransform(entityId);
    if (sampled) applyTransform(mesh, sampled);
  }

  private sampledTransform(entityId: EntityId): Transform | undefined {
    return this.poses.sample(entityId, this.lastFrameTick, this.lastFrameAlpha);
  }

  private recordDebugLabel(entity: RenderEntity): void {
    const mesh = this.entities.get(entity.entityId)?.mesh;
    if (!mesh) return;
    if (entity.debugLabel === undefined) {
      this.labels.delete(entity.entityId);
      delete mesh.userData.debugLabel;
      return;
    }
    this.labels.set(entity.entityId, entity.debugLabel);
    mesh.userData.debugLabel = entity.debugLabel;
  }

  private budgetUsage(): BudgetUsage {
    return {
      drawCalls: this.sceneRenderables(),
      dynamicLights: countLights(this.scene),
      vfxInstances: this.vfx.activeCount(),
    };
  }

  private checkBudgets(): void {
    this.budgetViolations = this.budgetMonitor.check(this.budgetUsage());
  }

  private assertUsable(method: string): void {
    if (this.disposed) throw new RendererDisposedError(method);
  }
}

/**
 * Builds the adapter for a detected capability — the shape `apps/web`'s
 * `createRenderer(capability)` hook wants in RNDR-001b.
 */
export function createThreeRenderer(
  capability: Pick<RendererCapability, "backend" | "qualityTier">,
  options: ThreeRendererOptions = {},
): ThreeRenderer {
  return new ThreeRenderer(capability.backend, capability.qualityTier, options);
}




