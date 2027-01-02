/**
 * `ThreeRenderer` — the `IRenderer` implementation (RNDR-001a).
 *
 * What this class owns, and what it deliberately does not:
 *
 *   Owns: the Three.js scene graph (zone roots, entity meshes, VFX markers, the two
 *   scene lights, the chase camera), the committed-character asset cache a `char.*`
 *   descriptor resolves to (RNDR-002, `gltf-character.ts`), render-side interpolation of
 *   entity transforms, the quality-tier pixel-ratio cap, budget measurement, and
 *   GPU-resource disposal.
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
  Raycaster,
  Scene,
  SphereGeometry,
  Vector3 as ThreeVector3,
  type Object3D,
  type PerspectiveCamera,
} from "three";
import type {
  ActiveZone,
  CameraCommand,
  CameraState,
  EntityId,
  IRenderer,
  QualityTier,
  QueryFilter,
  RayHit,
  RenderEntity,
  RenderFrame,
  RendererBackend,
  RendererCapability,
  RendererOptions,
  Transform,
  VfxCue,
  Vector3,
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
  applyCameraEye,
  applyCameraState,
  cameraFollowModeFor,
  CAMERA_SNAPSHOT_HISTORY_LIMIT,
  createCamera,
  DEFAULT_CAMERA_STATE,
  orbitPosition,
  type CameraAuthority,
  type CameraFollowMode,
  type CameraRigSnapshot,
  type ResolvedCameraAuthority,
} from "./camera-rig";
import { CameraFollowSpring, FOLLOW_TUNING } from "./camera-follow";
import {
  CameraStateHistory,
  initialFramingState,
  targetEditOf,
  type CameraInitialFraming,
} from "./camera-history";
import {
  cameraTargetFor,
  OCCLUSION_TUNING,
  OcclusionClamp,
  type OcclusionResolution,
  type SceneRayFn,
} from "./occlusion";
import {
  type CharacterVisualFallback,
  type CharacterVisualFallbackReason,
  type CharacterVisualPlacement,
  type CharacterVisualReport,
  CharacterVisualRig,
} from "./character-visuals";
import { CharacterLocomotion } from "./animation/locomotion";

import {
  applyEntityVisual,
  createEntityVisual,
  stanceOf,
  swapVisualObject,
  tintOf,
  type EntityVisual,
  VisualResources,
} from "./entity-visuals";
import { buildHallwayMainStub, isHallwayMainZone } from "./hallway-stub";
import {
  CHARACTER_INSTANCE_CEILING,
  CharacterAssetLibrary,
  CharacterAssetLoadError,
  CharacterBinderError,
  CharacterSlotTinter,
  type CharacterAsset,
  type CharacterAssetLibraryStats,
  type CharacterAssetSource,
} from "./gltf-character";
import { PoseBuffer } from "./pose-buffer";
import { cappedDevicePixelRatio } from "./quality";
import {
  countLights,
  countVisibleRenderables,
  disposeSubtree,
  ResourceLedger,
} from "./resources";
import { DEFAULT_BACKEND_LOADERS } from "./three-backends";
import { createPooledMarker, VfxLedger } from "./vfx-ledger";
import { emptyPropGeometryReport, type PropGeometryReport, type ZonePropGeometrySource } from "./prop-geometry";
import { ZoneRoots, type ZoneStubBuilder } from "./zone-roots";
import { buildPlaceholderExterior, disposePlaceholderExterior, type PlaceholderExterior } from "./exterior";
import { FireAlarmLamp, type FireAlarmLampStatus } from "./props/fire-alarm-lamp";

/** Scene background while the palette work (06 "color palette") is unowned. */
export const SCENE_BACKGROUND_COLOR = 0x1b2130;

/**
 * The two lights `ThreeRenderer` puts in the scene itself; zones add their own fixtures
 * under their roots (`zone-lighting.ts`, RNDR-009), so these are no longer the scene's only
 * lights — they are its permanent, non-zone-scoped half.
 *
 * Both were retuned for the pass, and the reason is the defect: with `hemi 0.9` every
 * corridor surface already received a strong even wash, which is precisely what made the
 * hallway read as flat, evenly lit boxes. A fixture competes with that wash for every pixel
 * it changes, so the ambient term came down and the key went warm to agree with the
 * fixtures' warm-white. Contrast is carried by the zone lights now; these two only make sure
 * an unlit or empty region is not black.
 */
export const SCENE_LIGHTING = {
  hemisphere: { sky: 0xbdd4f2, ground: 0x3c414c, intensity: 0.55 },
  directional: { color: 0xffeeda, intensity: 0.45, position: [6, 10, 4] as const },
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
  /**
   * Where the zone prop counts reported by {@link RendererStats.propGeometry} come from (WRLD-004).
   *
   * This is a *reporting* option, not a rendering one: the geometry itself already arrives through
   * `zoneStubFor`, because `zonePropStubBuilder` returns the same builder with a source attached.
   * Left unset, the stat reports an empty report rather than guessing a count from the scene graph —
   * the same rule `ResourceLedger` states for `stats`: it never changes what is drawn.
   */
  readonly propGeometrySource?: Pick<ZonePropGeometrySource, "totalReport">;
  /** Where warnings go. Defaults to `console.warn` (the lint config allows warn/error). */
  readonly warn?: (message: string) => void;
  /**
   * Where committed character assets come from (RNDR-002). Left unset, the adapter never
   * loads a glb: every `char.*` entity keeps the placeholder box and warns once, which is
   * the 07:190 degradation and what `apps/web` does today, because nothing has decided
   * where `assets/characters/**` is served from. `httpCharacterAssetSource()` is the
   * browser implementation; a designer preview can supply bytes with no network at all.
   */
  readonly characterSource?: CharacterAssetSource;
  /**
   * The framing the game comes up with, before the sim has said anything (RNDR-004 Boundary 6).
   *
   * Boot resolves `?cam=` and `settings.cameraPreset` into this and hands the winner over once; left
   * unset, the adapter comes up at {@link DEFAULT_CAMERA_STATE}, which is what a bare `new
   * ThreeRenderer()` in a test has always done.
   */
  readonly initialCameraFraming?: CameraInitialFraming;
  /**
   * Whose turn it is to express camera framing. Defaults to `"auto"`: the shipped behaviour — the frame's
   * whole state wins — until the first {@link CameraCommand} or `initialCameraFraming` claims the framing,
   * after which frames carry the `target` alone and distance/yaw/pitch/fov belong to the rig. That is the
   * split RNDR-004 Deliverable 2 draws, and it is why `apps/web` need not name an authority at all:
   * `PLY-003`'s orbit claims it, `apps/character-designer`'s turntable never does.
   * `"renderer"`, `"shell"` and `"none"` pin one answer for a caller that wants it fixed from construction.
   */
  readonly cameraAuthority?: CameraAuthority;
  /**
   * How long one simulation tick is, in ms — the camera's clock conversion. Defaults to
   * {@link CAMERA_FRAME_STEP_MS}.
   *
   * The rig's easing advances off `RenderFrame.tick`/`alpha` (RNDR-004 Note 10), which means it needs to
   * know what a tick costs. Boot is the only party that knows that: `fixedStepMs` is its override. A shell
   * that runs the loop at 30 Hz without saying so would get a camera that eases at half speed.
   */
  readonly cameraStepMs?: number;
  /**
   * Where a `char.*` visual is hung: `"world"` (the default, RNDR-002's behaviour) or `"camera-rig"`.
   *
   * Under `"camera-rig"` a **resolved** character instance is parented to the scene-level anchor
   * `rbr2.camera-rig`, which translates with the camera and never rotates, and the instance's local
   * transform is stored rig-relatively so its world transform still equals the sampled entity transform.
   * The reason is D-728's: `raycastScene()`'s probe starts at the follow target's body height and points
   * at the eye, so a chase camera parked 5.2 m behind Roger draws Roger's own body between the lens and
   * the scene, and that same body shortens the occlusion arm. The anchor sits outside the roots the probe
   * walks, so the character stops being geometry the camera can occlude against.
   *
   * The default stays `"world"` because `apps/character-designer` (D-734) previews characters in a fixed,
   * non-chase framing and reads `sceneGraph().children` directly; `apps/web` opts in. A `char.*` entity
   * whose asset never arrived keeps its descriptor mesh in `rbr2.entities` in *both* modes — a fallback
   * has no reason to move, and leaving it in the entity root means the probe, and every existing test
   * about placeholders, sees exactly what it saw before.
   *
   * {@link ThreeRenderer.characterVisualReport} is how the overlay and the tests find out which case a
   * character is in.
   */
  readonly characterVisualPlacement?: CharacterVisualPlacement;
  /**
   * Build D-771's named placeholder exterior — a gradient backdrop and a ground plate on `rbr2.exterior`.
   *
   * This is what `05_CONTENT_AND_SCHOOL_MAP.md:364`'s "keep placeholder skybox/backdrop" asks for and the tree
   * never had: until now the outside was only `SCENE_BACKGROUND_COLOR` behind the facade, which D-771:201-202
   * calls uncheckable ("indistinguishable from 'the backdrop did not build'"). Enabling it does not remove the
   * background colour: `:487`'s assignment stays and becomes what D-771:215-217 call the **last resort** — the
   * pixels above the backdrop's rim, and everything a caller who leaves this off still sees.
   *
   * Off by default, for the reason RNDR-005 gives for `characterVisualPlacement`: `sceneRenderables()` is a
   * budget proxy a dozen existing assertions pin to exact numbers (`render-three.test.ts:161,273,320,377,403`,
   * `gltf-character.test.ts:1140`), and `apps/character-designer` reads `sceneGraph().children` directly
   * (`character-visuals.ts:49`). An always-on placeholder would have meant editing twelve budget assertions to
   * admit it, which is how a real regression learns to hide. `apps/web` opts in; the package does not assume.
   *
   * The geometry is not content: `D-771:214-215` — "no content JSON, no schema, no props, no new asset" — and
   * it is not level geometry either, which is why it gets its own root rather than joining `rbr2.zones`.
   * `raycastScene()` walks `[zoneRoot, entityRoot]` and nothing else (`:904-921`), so hung off its own root the
   * plate cannot answer a scene query or shorten an occlusion arm; hung under `rbr2.zones` it would do both,
   * because `collectSceneQueryTargets` collects every visible mesh it is handed.
   */
  readonly placeholderExterior?: boolean;
}

/**
 * How long one simulation tick is, in ms — the camera clock's default conversion.
 *
 * Not wall-clock, and deliberately so (RNDR-004 Note 10): the rig advances off the frame's `tick`/`alpha`,
 * so the pull-in and the follow lag are functions of game time. Wall-clock would make the tuned camera
 * depend on frame rate and on how fast a test loop spins, and would make the packet's 30 Hz / 60 Hz
 * equality test impossible to write.
 */
export const CAMERA_FRAME_STEP_MS = 1000 / 60;

/**
 * The library's one fixed sentence for "the source returned nothing for this id" — a 404 on the body or
 * the sidecar (`gltf-character.ts:406`). Matched rather than typed, because the class carrying it is the
 * generic load error and `gltf-character.ts` is not RNDR-005's file to widen.
 */
const CHARACTER_ASSET_UNCOMMITTED = /no committed model\/sidecar/;

/**
 * A written-off asset id, split so the report keys a degradation on the category (`reason`) while a
 * developer still reads the transport wording (`detail`).
 */
interface CharacterAssetFailure {
  readonly reason: CharacterVisualFallbackReason;
  readonly detail: string;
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
  /**
   * D-771's placeholder exterior: whether this adapter built one and what it costs (RNDR-008).
   *
   * Reported because the whole point of naming the objects is that something can ask about them
   * (`00_decisions.md:218-219`) — and because whether the void has been replaced is a claim an overlay line can
   * settle better than a screenshot can. `renderables` is the same count already folded into
   * {@link sceneRenderables}, not a second measurement of it.
   */
  readonly placeholderExterior: { readonly enabled: boolean; readonly renderables: number };
  /**
   * The zone prop geometry this adapter was given (WRLD-004).
   *
   * Reported, never derived from the scene graph: these are the counts the grammar claims for the
   * records the shell handed in, which is what makes "52 props produced 143 zone parts" a checkable
   * statement rather than a screenshot. An adapter built without a `propGeometrySource` reports the
   * empty report, not a zero it invented.
   */
  readonly propGeometry: PropGeometryReport;
  /** Committed character assets resident in the adapter's cache (RNDR-002). */
  readonly characterAssets: number;
  /**
   * Character instances in the scene graph. Watch this against 06:394's per-zone caps —
   * 24 animated NPCs on WebGPU, 16 on WebGL2 — which it is allowed to exceed: the adapter
   * reports, it does not cull.
   */
  readonly characterInstances: number;
  /** Draw calls the character instances submit; a hidden attachment is not one of them. */
  readonly characterDrawCalls: number;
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
 * The labelled fallback for a pack with no usable zone — WRLD-004 **D8**'s demotion, comment-only.
 *
 * This was written as "the only zone with blockout content in 001a", which stopped being the useful
 * description the moment CONTENT-001 shipped 52 prop records: a shipped zone is now drawn by content-fed
 * geometry built by `zonePropStubBuilder` (`prop-geometry.ts`), which `apps/web` installs as
 * `ThreeRendererOptions.zoneStubFor`. What remains here is the rung *below* content — the boot path where
 * a pack yields no usable zone at all, which `boot.ts` labels `content: FALLBACK stub` rather than letting
 * it pass as the real world (**D-723**). Every other zone resolves to `null`, which `ZoneRoots` warns about
 * and then renders nothing for.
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
  /** The built exterior, or `null` for an adapter that did not ask for one. */
  private exterior: PlaceholderExterior | null = null;
  private readonly entityRoot = new Group();
  private readonly vfxRoot = new Group();
  private readonly ledger = new ResourceLedger();
  private readonly visuals = new VisualResources(this.ledger);
  private readonly poses = new PoseBuffer();
  /**
   * Reused for {@link raycastScene}. One per adapter, re-`set()` on every call: `Raycaster` keeps only
   * `near`/`far`/`params` as state, and the query path is synchronous, so there is nothing for a second
   * instance to buy — and five calls a frame (`RNDR-004`, D-729) should not allocate five raycasters.
   */
  private readonly sceneRay = new Raycaster();
  private readonly entities = new Map<EntityId, EntityVisual>();
  private readonly labels = new Map<EntityId, string>();
  private readonly zones: ZoneRoots;
  /**
   * The fire alarm's blinking lamp (PRNK-003, D-764) — render-side prop state painted on
   * `prop.fire_alarm.basic`, deliberately not a `VfxLedger` marker: it has an authored length, it belongs to a
   * prop rather than a cue, and it costs no pooled resource.
   */
  private readonly fireAlarmLamp: FireAlarmLamp;
  /** The zone prop counts `stats.propGeometry` reports; never re-derived from the graph. */
  private readonly propGeometrySource: Pick<ZonePropGeometrySource, "totalReport"> | undefined;
  private readonly vfx: VfxLedger;
  private readonly budgetMonitor: BudgetMonitor;
  /** `null` when no `characterSource` was configured — the box-only, no-glb mode. */
  private readonly characters: CharacterAssetLibrary | null;
  /**
   * The `rbr2.camera-rig` anchor and its placement maths (RNDR-005). Constructed always and {@link
   * CharacterVisualRig.mount}ed only under `"camera-rig"`, so a default adapter's scene children are
   * exactly what they were before — an unmounted, childless `Group` costs nothing.
   */
  private readonly characterRig = new CharacterVisualRig();
  /** Where `char.*` visuals hang (RNDR-005 R5-1): `"world"` unless the caller opts into the rig. */
  private readonly characterPlacement: CharacterVisualPlacement;
  /**
   * Per-instance slot colour (CHAR-006): the only place a descriptor's `visualState.slots` can be painted,
   * because an instance shares its asset's materials and the asset is shared by every body of that kind.
   *
   * Owned by the adapter rather than the asset library because the thing being tinted is an entity's node:
   * the clones are freed from `removeEntity`, and `dispose()` clears whatever the entity walk missed.
   */
  private readonly characterTints = new CharacterSlotTinter();
  /**
   * Procedural locomotion for `biped_v1` instances (ANIM-001): the frame clock `update()` opens and the
   * per-instance pose writer `placeTransform()` calls. Objects that are not rigs are remembered and
   * skipped, so a box-only scene pays one name lookup per object, ever.
   */
  private readonly locomotion = new CharacterLocomotion();
  /** Asset ids with a load in flight, so twenty generics spawning at once cost one fetch. */
  private readonly pendingAssets = new Set<string>();
  /**
   * Asset ids written off, reason included: one warn per asset and never one per entity, and the
   * categorised reason {@link characterVisualReport} derives fallbacks from.
   */
  private readonly failedAssets = new Map<string, CharacterAssetFailure>();
  private readonly warn: (message: string) => void;
  private characterCeilingWarned = false;

  private backendRenderer: BackendRenderer | null = null;
  private deviceLostHandler: (() => void) | null = null;
  private cameraState: CameraState;
  /** The camera state and the record of what asked for it — RNDR-004's single source of camera truth. */
  private readonly history: CameraStateHistory;
  /** Whose turn it is to express framing; see {@link CameraAuthority}. */
  private readonly authority: CameraAuthority;
  /** How the rig treats the target it is handed, chosen by tier; see {@link cameraFollowModeFor}. */
  private readonly followMode: CameraFollowMode;
  private readonly spring: CameraFollowSpring;
  private readonly occlusion: OcclusionClamp;
  /**
   * The probe door handed to {@link OcclusionClamp}: this adapter's own {@link raycastScene}, which is
   * the only geometry this renderer knows about (D-728). Physics-backed occlusion is RNDR-006's call.
   */
  private readonly sceneRayFn: SceneRayFn = (origin, dir, maxDistance) =>
    this.raycastScene(origin, dir, maxDistance);
  /** States the rig has put on the camera recently, oldest first — {@link CameraRigSnapshot.history}. */
  private readonly recentStates: CameraState[] = [];
  /** Last occlusion answer, kept for {@link cameraRigSnapshot}. */
  private occlusionLast: OcclusionResolution | null = null;
  /** Authoritative target of the last frame that carried one — the last thing the camera chased. */
  private lastAuthoritativeTarget: Vector3 | null = null;
  /** Camera clock in ms, read off the frame's tick — {@link CameraRigSnapshot.elapsedMs}. */
  private cameraClockMs = 0;
  /** The tick-clock as of the last advance, so the next frame's elapsed ms can be taken from it. */
  private lastCameraClockMs: number | null = null;
  /** The point the camera last looked at, resolved through the follow spring. */
  private lastFocus: Vector3 | null = null;
  /** The eye the last occlusion resolve produced, or `null` before the pipeline has run. */
  private lastEye: Vector3 | null = null;
  /** One tick in ms, for converting `RenderFrame.tick`/`alpha` into camera time. */
  private readonly cameraStepMs: number;
  /** False before the first authoritative target, and again when a caller imposes a whole shot. */
  private focusWasValid = false;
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
    this.authority = options.cameraAuthority ?? "auto";
    this.cameraStepMs =
      options.cameraStepMs !== undefined && Number.isFinite(options.cameraStepMs)
        ? options.cameraStepMs
        : CAMERA_FRAME_STEP_MS;
    const initialFraming = initialFramingState(options.initialCameraFraming);
    this.history = new CameraStateHistory(initialFraming ?? DEFAULT_CAMERA_STATE);
    // A preset resolved from `?cam=` or the save *is* a framing claim: without this the first frame's
    // whole state would overwrite it and `?cam=close` would be indistinguishable from `?cam=wide`.
    if (initialFraming !== null) this.history.markFramed();
    // The history holds the one camera state this adapter has; `cameraState` is its mirror, kept because
    // `currentCameraState()`/`getCameraState()` are documented read-backs of it.
    this.cameraState = this.history.current;
    this.followMode = cameraFollowModeFor(qualityTier);
    this.spring = new CameraFollowSpring(FOLLOW_TUNING[qualityTier] ?? FOLLOW_TUNING.high);
    this.occlusion = new OcclusionClamp(OCCLUSION_TUNING[qualityTier] ?? OCCLUSION_TUNING.high);
    const warn = options.warn ?? ((message: string) => console.warn(`[render-three] ${message}`));
    this.warn = warn;

    this.scene.name = "rbr2.scene";
    this.scene.background = new Color(SCENE_BACKGROUND_COLOR);
    this.zoneRoot.name = "rbr2.zones";
    this.entityRoot.name = "rbr2.entities";
    this.vfxRoot.name = "rbr2.vfx";
    // RNDR-005: `"camera-rig"` is opt-in, and the anchor joins the scene graph only for a caller that asks
    // for it. Under the default the Group exists but is unmounted and childless, so `sceneGraph().children`
    // — which `apps/character-designer`'s preview harness counts (`preview-runner.ts:122`) — is unchanged.
    this.characterPlacement = options.characterVisualPlacement ?? "world";
    if (this.characterPlacement === "camera-rig") this.characterRig.mount(this.scene);

    // Two scene lights and no shadow casters: 06 "baked lighting" plus 07's light budgets.
    // Zones contribute further lights under `rbr2.zones` (RNDR-009); none of those cast
    // shadows either, and `countLights` traverses, so the budget check sees both halves.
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
    // RNDR-008: the exterior joins *after* the standing roots so a caller reading `sceneGraph().children`
    // positionally sees the same first four children it always did. It is built from the adapter's own
    // constants and the tier alone — no zone record, no content pack, no asset (`D-771:206,214-215`) — and it
    // is built synchronously here rather than on first render, because D-771:216-217 wants the honest fallback
    // to be "a boot-screen state", which only works if there is a moment at which it either exists or does not.
    // The builder's own group is the root, so the name in the graph is `RENDERER_EXTERIOR_NAMES.root` and this
    // file holds no literal for it: a second, adapter-side wrapper group would be a third name for one object.
    if (options.placeholderExterior === true) {
      this.exterior = buildPlaceholderExterior(qualityTier);
      this.scene.add(this.exterior.root);
    }

    // RNDR-009: the zone light budget is derived from the backend and tier this adapter was
    // constructed with, so a `low` WebGL2 page lays fewer fixtures out than a `high` WebGPU one
    // without either caller choosing a number. `zoneStubFor` is untouched — zones do not know
    // they are being lit.
    this.zones = new ZoneRoots(this.zoneRoot, options.zoneStubFor ?? DEFAULT_ZONE_STUB_FOR, this.ledger, warn, {
      qualityTier,
      backend,
    });
    // PRNK-003: the lamp looks for the alarm's prop parts under the whole zone root rather than one zone, because
    // `ZoneRoots` streams zones in and out and a prop list cached here would go stale the moment the hallway left.
    this.fireAlarmLamp = new FireAlarmLamp(() => [this.zoneRoot], { warn });
    // Reporting only: the geometry reached this adapter through `zoneStubFor`. A caller that hands in
    // `zonePropStubBuilder(...)` without this option still renders correctly and reports nothing, which
    // is why `apps/web` passes the same object twice rather than this reading the builder (WRLD-004 D1).
    this.propGeometrySource = options.propGeometrySource;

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
    // Character assets are opt-in per adapter: with no source every `char.*` entity keeps the
    // placeholder box, which is what `apps/web` does until the static-path question is
    // settled. The library shares this adapter's ledger, so the textures and buffers a glb
    // uploads are already counted and `dispose()` reclaims them with everything else.
    this.characters = options.characterSource
      ? new CharacterAssetLibrary({ source: options.characterSource, ledger: this.ledger, warn })
      : null;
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
    // ANIM-001 AD-6: opens the wall-clock frame the gaits advance by. Before `stepCamera`, because the
    // camera routes place characters too (`placeCharacterRig`), and a gait must not read a camera move as
    // the character walking.
    this.locomotion.startFrame();
    this.stepCamera(frame, true);
    // PRNK-003: the blink is measured against the camera's game clock (`cameraClockMs` — ms advanced by
    // `frame.tick`/`frame.alpha`, never wall time), so a paused game holds the lamp on its phase instead of
    // letting the light out-run the ten seconds the alarm was authored to last.
    this.fireAlarmLamp.update(this.cameraClockMs);

    for (const [entityId, entry] of this.entities) {
      // `entry.object` can be a character instance rather than a mesh; both go through the one
      // placement helper, which is also where RNDR-005's rig-relative case lives. `placeTransform`
      // samples against the tick/alpha stamped a few lines above, so it is the same frame.
      this.placeTransform(entityId, entry.object);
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
   *
   * It re-frames without advancing the camera clock: easing the follow spring or the occlusion pull-in
   * a second time for one sim step would make camera timing depend on how many times a caller calls
   * `render` per frame.
   */
  render(frame: RenderFrame): void {
    this.assertUsable("render");
    this.stepCamera(frame, false);
    // RNDR-008: the exterior is framed, not placed. The wall only hides the plate's far edge if it stands
    // between the eye and the far plane, and `EXTERIOR_BACKDROP_RADIUS_M + CAMERA_DISTANCE_MAX < CAMERA_FAR`
    // holds from *every* position only because the group is kept centred on the eye — the player walks ~170 m
    // of strip, so an origin-anchored backdrop is out of the frustum at one end and behind the player at the
    // other. x/z only, `y` stays 0: the plate is the ground plane, and a plate that rode the camera's height
    // would stop being the surface everything else is measured against. Done here rather than in `update`
    // because a draw is the only thing it exists for — the copy lands on the path that pays for it.
    if (this.exterior) this.exterior.root.position.set(this.camera.position.x, 0, this.camera.position.z);
    if (this.backendRenderer) {
      this.backendRenderer.render(this.scene, this.camera);
      this.backendStats = this.backendRenderer.info();
    }
    this.framesRendered += 1;
  }

  /**
   * Switches the fire alarm's lamp — PRNK-003's seam, the one `apps/web`'s alarm timer drives.
   *
   * It is a method on the adapter rather than a member of `IRenderer` because `packages/shared/**` is
   * Architecture-owned, and `docs/ws5/02_change_requests.md` files no request for a lamp: D-764 settled that the
   * alarm is *prop state*, and prop state is this adapter's business. `apps/web` therefore reaches it with a
   * structural probe, exactly as it reaches `@rbr2/audio`'s `LoopingCuePlayer`, so a shell that never had a
   * `ThreeRenderer` (a headless boot, a fake renderer in a test) simply lights nothing.
   *
   * Safe to call twice with the same answer, and safe to call before any zone holds the prop: an alarm pulled at
   * the far end of the hallway should start flashing when its zone streams in, not be lost because the player
   * could not see it yet.
   */
  setFireAlarmLamp(active: boolean): void {
    this.fireAlarmLamp.setBlinking(active);
  }

  /** Whether the lamp is armed and whether it is lit right now — for a test or a panel, never for gameplay. */
  get fireAlarmLampStatus(): FireAlarmLampStatus {
    return this.fireAlarmLamp.status;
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

    // PRNK-003: the lamp borrows the alarm prop's materials, so it hands them back before the zone subtrees that
    // hold those meshes are disposed — after this point the meshes are gone and a restore would be pointless.
    this.fireAlarmLamp.dispose();
    // RNDR-008: disposed here rather than by `disposeSubtree(this.zoneRoot, ...)` below, because the exterior
    // deliberately hangs off its own root — and its geometry/material are its own, never ledger-adopted, so
    // nothing else in this method would ever free them.
    disposePlaceholderExterior(this.exterior);
    this.exterior = null;
    this.zones.dispose();
    this.vfx.clear();
    // Detach from whichever root actually holds the node: under `"camera-rig"` a resolved instance is a
    // child of `rbr2.camera-rig`, and `entityRoot.remove()` of a non-child is a silent no-op.
    for (const entry of this.entities.values()) {
      entry.object.removeFromParent();
      if (entry.gltf) this.characterTints.release(entry.object);
    }
    this.entities.clear();
    this.labels.clear();
    this.poses.clear();
    this.pendingAssets.clear();
    this.failedAssets.clear();
    this.characterCeilingWarned = false;
    this.vfxRoot.clear();
    this.entityRoot.clear();
    // Rig instances are already detached by the loop above; this drops the anchor's child list so a
    // renderer that outlives its entities (a device-loss swap) cannot still be drawing characters whose
    // assets the next line is about to free.
    this.characterRig.clear();
    disposeSubtree(this.zoneRoot, this.ledger);

    // Instances are already detached, so the assets' geometry and materials now have no
    // references left; the ledger then releases them alongside everything else it owns.
    // CHAR-006: the per-instance tint clones go first — they are instance-owned, so the ledger never
    // registered them and nothing else in this method would ever free them.
    this.characterTints.clear();
    this.characters?.dispose();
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
      existing.keys = applyEntityVisual(entity, existing, this.visuals);
      // PLY-007: refreshed here, not inside `applyEntityVisual`, because that helper returns early for a
      // character instance and a rigged player is one — a stance recorded there would never change again.
      existing.stance = stanceOf(entity);
      // CHAR-006: the same reason applies to the per-slot tint — `applyEntityVisual` returns early for a
      // character instance, so the descriptor's `visualState.slots` have no other route to a material. It is
      // applied only once an instance exists: a placeholder box has one material and takes `RenderEntity.color`
      // whole, so a `char.*` entity whose glb never arrived is not missing a slot colour, it is wearing the
      // fallback the packet keeps on purpose.
      existing.tint = tintOf(entity);
      if (existing.gltf) this.applyCharacterTint(existing);
      this.placeTransform(entity.entityId, existing.object);
    } else {
      const visual = createEntityVisual(entity, this.visuals);
      this.entityRoot.add(visual.object);
      this.entities.set(entity.entityId, visual);
      this.placeTransform(entity.entityId, visual.object);
      // A `char.*` descriptor arrives before its glb can: the entity already draws as a
      // box, and upgrading it is the asynchronous half of the same call.
      if (visual.assetId) this.requestCharacterAsset(visual.assetId);
    }

    this.recordDebugLabel(entity);
  }

  /**
   * Detaches an entity's node. Removing an unknown id is a no-op, so a shell that tears down
   * an entity it never created cannot fault, and shared resources are left for whoever else
   * is using them.
   *
   * For a character instance, "whoever else is using them" is every entity of the same
   * character: the instance is detached, its count reported gone, and the asset stays
   * resident for the next one. Freeing the asset is a separate call
   * (`disposeCharacterAsset`) — despawning an NPC is not leaving the zone it lives in.
   */
  removeEntity(entityId: EntityId): void {
    this.assertUsable("removeEntity");
    const entry = this.entities.get(entityId);
    if (!entry) return;
    // Detach from whichever root holds it. Under `"camera-rig"` a resolved instance is a child of
    // `rbr2.camera-rig`, and removing a non-child is a silent no-op that would leave the instance
    // drawing — and its draw calls counted — after the entity that owns it is gone.
    entry.object.removeFromParent();
    if (entry.gltf && entry.assetId) {
      // CHAR-006: the instance's tinted material clones go with the instance. Done before the count is
      // reported gone so the pair cannot be observed apart — an asset whose `releaseInstance` left it with no
      // live instances can be unloaded by the next `disposeCharacterAsset`, and a clone still wired to a
      // detached mesh at that point is a colour nobody can see and nothing can free.
      this.characterTints.release(entry.object);
      this.characters?.releaseInstance(entry.assetId);
      this.checkCharacterCeiling();
    }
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
   * Applies a camera state immediately, for callers outside the frame loop (a cutscene framing a shot, a
   * preview).
   *
   * It goes through the history as a whole-state override rather than onto a slot the next frame owns: a
   * caller imposing a shot means the whole framing, and RNDR-004's rule is that a framing input is not
   * overwritten by the following frame's opinion. The follow spring and the occlusion arm are re-seated
   * too — a shot is a cut, not a continuation, and easing a cutscene's camera into place from wherever the
   * chase camera happened to be would be the same teleport-adjacent artefact D-434 exists to remove.
   */
  setCameraState(state: CameraState): void {
    this.assertUsable("setCameraState");
    if (this.framingMode() === "shell") {
      // The rig owns the angles, so a state arriving here contributes what the split D-732 reserves for
      // the sim — the target — plus the one framing opinion a `CameraState` is allowed to carry: a
      // different `presetId`. Ten frames of `yaw: 0` must not undo an orbit (RNDR-004 Deliverable 2), and
      // this is the door those frames arrive at.
      const edit = targetEditOf(state);
      if (edit !== null) {
        this.lastAuthoritativeTarget = edit.target;
        this.history.fromTarget(edit.target);
      }
      const presetId = state.presetId;
      if (typeof presetId === "string" && presetId !== this.history.current.presetId) {
        this.history.applyPreset(presetId);
      }
    } else {
      this.history.overrideWithFrame(state);
    }
    this.cameraState = this.history.current;
    this.focusWasValid = false;
    this.reapplyCamera();
  }

  /**
   * Applies one camera-control intent to this adapter's own rig (D-730).
   *
   * The command lands on the state the rig already holds rather than on one the caller supplies — that is
   * the split D-730 draws: the input layer says "yaw by 0.1 rad", the rig decides what that means against
   * its own clamps. {@link CameraStateHistory.applyCommand} owns the arithmetic, the clamps and the
   * drop-on-invalid rule, so this stays a delegation and cannot grow policy of its own.
   *
   * Because the command is folded into the history rather than into a frame-vulnerable slot, it *sticks*:
   * under `"shell"` authority the frames that follow contribute only their target, so `PLY-003`'s orbit
   * and zoom survive the loop. Under the legacy `"renderer"` authority a frame's whole state still wins,
   * which is the shipped behaviour this default preserves.
   */
  sendCameraCommand(command: CameraCommand): void {
    this.assertUsable("sendCameraCommand");
    const before = this.history.current;
    const next = this.history.applyCommand(command, "a camera command");
    // The history answers with the same object when the rule drops the command; re-applying an unchanged
    // state would move nothing and still touch the projection matrix.
    if (next === before) return;
    this.cameraState = next;
    this.reapplyCamera();
  }

  /**
   * Nearest hit in the geometry this adapter built — zone content and entity visuals, nothing else
   * (D-728).
   *
   * Implemented rather than stubbed, because D-728 makes *not defining this method* the report of "no
   * occlusion". An adapter that does define one has to answer honestly: a false hit pulls the camera
   * inside a wall that is not there, and a missed hit draws the player through one. What counts as
   * walkable, and what is deliberately skipped, is {@link collectSceneQueryTargets}.
   */
  raycastScene(
    origin: Vector3,
    dir: Vector3,
    maxDistance: number,
    filter?: QueryFilter,
  ): RayHit | null {
    this.assertUsable("raycastScene");
    if (!finiteVec(origin) || !finiteVec(dir)) return null;
    if (!Number.isFinite(maxDistance) || maxDistance <= 0) return null;

    const originVec = new ThreeVector3(origin.x, origin.y, origin.z);
    const direction = new ThreeVector3(dir.x, dir.y, dir.z);
    // A zero-length direction has no nearest hit to report — every point on the ray is equally close.
    if (direction.lengthSq() < 1e-12) return null;
    direction.normalize();

    const excluded = new Set<string>(filter?.excludeEntityIds ?? []);
    const onlyTags = filter?.onlySemanticTags ? new Set<string>(filter.onlySemanticTags) : null;
    const targets: Object3D[] = [];
    const ids = new Map<Object3D, string>();
    // Only the zone and entity roots are walked. The camera and the two lights are scene children but
    // not geometry; the VFX root is skipped on purpose — a marker puff is translucent with
    // `depthWrite: false`, so it paints over the scene without ever standing in front of it; and the
    // `rbr2.camera-rig` anchor is skipped for RNDR-005's reason — a character parented to the camera's
    // translation rides *with* the lens, so letting the occlusion probe hit the body the camera is
    // following would shorten the spring's arm against exactly the entity it is tracking. Its draw calls
    // still count, in `sceneRenderables()`.
    //
    // RNDR-008 keeps the placeholder exterior out of this list the same way, and it matters more here: the
    // ground plate is 200 m across and centred on the eye, so a probe that could see it would answer
    // every downward ray with a placeholder a few metres from the lens. That is this packet's own
    // false-condition made literal — a placeholder answering a scene query as though it were authored geometry —
    // and it is why the two objects hang off `RENDERER_EXTERIOR_NAMES.root` rather than joining `rbr2.zones`.
    // Their two draws still count.
    for (const root of [this.zoneRoot, this.entityRoot]) {
      collectSceneQueryTargets(root, null, null, excluded, onlyTags, targets, ids);
    }
    if (targets.length === 0) return null;

    // The graph's world matrices are refreshed here rather than assumed from the last render: a query
    // can legally arrive before the first frame (a test, or a cutscene framing a shot).
    this.scene.updateMatrixWorld();
    this.sceneRay.set(originVec, direction);
    this.sceneRay.near = 0;
    this.sceneRay.far = maxDistance;
    const hits = this.sceneRay.intersectObjects(targets, false);
    const hit = hits[0];
    if (hit === undefined) return null;

    return {
      entityId: ids.get(hit.object) ?? hit.object.name,
      point: { x: hit.point.x, y: hit.point.y, z: hit.point.z },
      normal: sceneHitNormal(hit, direction),
      // three measures this from the ray origin, which is what an arm length is made of.
      distance: hit.distance,
    };
  }

  /**
   * Loads one committed character asset and upgrades every entity waiting for it.
   *
   * This is the seam the DSGN-002 (XWR-3) designer preview will use: it resolves before the
   * entity exists, so a designer sees a load failure as an error rather than as a box, and an
   * asset that has already been written off is retried here instead of staying failed.
   * Rejects with `CharacterAssetLoadError` or `CharacterBinderError`.
   */
  async loadCharacterAsset(assetId: string): Promise<CharacterAsset> {
    this.assertUsable("loadCharacterAsset");
    if (!this.characters) {
      throw new CharacterAssetLoadError(assetId, "the adapter has no character asset source");
    }
    this.failedAssets.delete(assetId);
    const asset = await this.characters.load(assetId);
    this.installCharacterInstances(assetId);
    this.checkBudgets();
    return asset;
  }

  /**
   * Frees one character asset's GPU resources while the adapter keeps running.
   *
   * Refuses — warns and returns `false` — while any entity is still drawing an instance of
   * it. Disposing a geometry out from under a live mesh leaves it drawing nothing with no way
   * back short of a reload, so an in-use asset has to be released by removing its entities
   * first. Entities still waiting for the asset are dropped and keep their placeholder box.
   */
  disposeCharacterAsset(assetId: string): boolean {
    this.assertUsable("disposeCharacterAsset");
    this.pendingAssets.delete(assetId);
    this.failedAssets.delete(assetId);
    if (!this.characters) return false;
    const freed = this.characters.release(assetId);
    if (freed) this.checkBudgets();
    return freed;
  }

  /**
   * Cache counters: assets resident, source round-trips, cache hits, failures, and live
   * instances per asset. Zeroes for an adapter with no character source.
   */
  characterAssetStats(): CharacterAssetLibraryStats {
    return (
      this.characters?.stats ?? { assets: 0, loads: 0, cacheHits: 0, failures: 0, instances: {} }
    );
  }

  /**
   * Where the character visuals are, and what stopped being a character (RNDR-005).
   *
   * Three answers, because the packet asks three questions: whether a source was configured at all
   * (`source`), what the caller asked character visuals to be parented to (`placement`), and every entity
   * still drawing its descriptor fallback (`fallbacks`). Fallbacks are re-derived from the live records
   * rather than stored, so an entity that has since been removed or upgraded cannot be double-reported; a
   * failed asset no entity is naming any more is still a degradation the app should hear about, so it
   * appears once with `entityId: null`.
   *
   * `reason` is the category and `detail` the message: boot keys its degradation line on the former, so
   * twenty entities naming one missing asset report once, and a human reads the latter.
   */
  characterVisualReport(): CharacterVisualReport {
    const fallbacks: CharacterVisualFallback[] = [];
    const reportedAssets = new Set<string>();
    for (const [entityId, visual] of this.entities) {
      if (visual.assetId === null || visual.gltf) continue;
      const failure = this.failedAssets.get(visual.assetId);
      if (!failure) continue;
      reportedAssets.add(visual.assetId);
      fallbacks.push({ entityId, assetId: visual.assetId, reason: failure.reason, detail: failure.detail });
    }
    for (const [assetId, failure] of this.failedAssets) {
      if (reportedAssets.has(assetId)) continue;
      fallbacks.push({ entityId: null, assetId, reason: failure.reason, detail: failure.detail });
    }
    fallbacks.sort(
      (left, right) =>
        left.assetId.localeCompare(right.assetId) ||
        (left.entityId ?? "").localeCompare(right.entityId ?? ""),
    );

    return {
      source: this.characters !== null,
      placement: this.characterPlacement,
      instances: this.characterInstances(),
      rigInstanceCount: this.characterRig.instanceCount,
      // Under `"camera-rig"` this is the camera's translation. Under the default `"world"` placement the
      // anchor is never mounted, so this is `null` — the report says there is no anchor rather than
      // reporting the origin as if some character were hung off it.
      anchor: this.characterRig.anchorPosition(),
      fallbacks,
    };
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
      placeholderExterior: {
        enabled: this.exterior !== null,
        renderables: this.exterior === null ? 0 : countVisibleRenderables(this.exterior.root),
      },
      propGeometry: this.propGeometrySource?.totalReport() ?? emptyPropGeometryReport(),
      characterAssets: this.characters?.stats.assets ?? 0,
      characterInstances: this.characterInstances(),
      characterDrawCalls: this.characterDrawCalls(),
      // Counts the whole scene graph, so a resident zone's fixtures are in this number —
      // which is the point: 06's light ceiling is about the scene the GPU lights, not about
      // who installed the light (RNDR-009).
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
      const object = this.entities.get(entityId)?.object;
      if (!object) continue;
      out.push({
        entityId,
        label,
        // A rig child's `position` is rig-relative; a debug label's position is a world fact, so the
        // anchor's offset is added back (`worldTransformOf` is a no-op for an `entityRoot` child).
        position: this.characterRig.worldTransformOf(object).position,
      });
    }
    return out;
  }

  /**
   * Scene renderables the adapter built — the draw-call proxy the budget is checked on.
   *
   * Only *visible* nodes are counted, because a node three skips costs no draw call. That is
   * what keeps 06:877 affordable — "a character is 15 draw calls, not 300, because we only
   * render what is enabled" — since a body glb carries fourteen attachment meshes that the
   * binder switches off rather than deletes.
   */
  sceneRenderables(): number {
    return (
      countVisibleRenderables(this.zoneRoot) +
      countVisibleRenderables(this.entityRoot) +
      // RNDR-005: rig characters are not in `entityRoot`, and their draw calls are real. Under the
      // default placement the anchor is childless, so this term is 0 and the sum is what it was.
      countVisibleRenderables(this.characterRig.anchor) +
      countVisibleRenderables(this.vfxRoot) +
      // RNDR-008: two draws when enabled, zero when not — an adapter that did not ask for a placeholder
      // mounts nothing, so its budget is exactly what it was. The plate and the backdrop are real geometry and
      // the draw-call budget has to see them, the same way it had to see the rig's characters (RNDR-005).
      (this.exterior === null ? 0 : countVisibleRenderables(this.exterior.root))
    );
  }

  /** The camera currently framed, for tests and the overlay. */
  currentCameraState(): CameraState {
    return this.cameraState;
  }

  /**
   * The {@link IRenderer.getCameraState} half of the D-731 read-back (`PLY-004`).
   *
   * Deliberately nothing but a delegation to {@link currentCameraState}: the rig's own state is the only
   * camera truth this adapter keeps, so the composition root's yaw thunk and the tests' rig inspection can
   * not drift apart the way `DEFAULT_CHASE_CAMERA`'s pitch and `camera-rig`'s pitch already have (see
   * `docs/packets/RNDR-004.md` Notes 1 — two sources of camera truth is that packet's headline bug).
   *
   * Never `null` here: this adapter always holds a framed state (`cameraState` starts at
   * `DEFAULT_CAMERA_STATE`). The contract allows `null` for a renderer with no camera to report.
   *
   * It answers after `dispose()` as well. Reading a snapshot is not a GPU call, and `boot.ts`'s yaw thunk
   * can outlive a D-714 device-loss swap by a tick; failing that read would turn a recovery into an
   * exception in the movement system.
   */
  getCameraState(): CameraState {
    return this.currentCameraState();
  }

  /**
   * What the camera rig did for the frames it has just run, for `02_UI_UX.md`'s debug overlay and for tests.
   *
   * Derived, never stored twice: every field is read out of the state the camera pipeline already keeps, so
   * asking for a snapshot cannot perturb the framing. That matters more here than elsewhere in the debug
   * surface because the camera is the one thing the overlay is likely to be pointed at while the player is
   * moving, and an overlay that changed the camera by being opened would be indistinguishable from the bug
   * it was opened to investigate.
   *
   * `followModeApplied` is the honest half: with the legacy `"renderer"` authority the spring is built but
   * not consulted, and reporting `"spring"` there would tell a developer their camera is lagging when the
   * frame is bolting it to the player every 16 ms.
   */
  cameraRigSnapshot(): CameraRigSnapshot {
    const applied = this.authority === "shell" ? this.followMode : "off";
    const engaged = applied === "spring" && this.spring.engaged;
    return {
      state: this.cameraState,
      followMode: this.followMode,
      followModeApplied: applied,
      authority: this.framingMode(),
      targetSource: engaged ? "follow-spring" : "authoritative-target",
      followLagMetres: engaged ? this.spring.lagMetres : 0,
      elapsedMs: this.cameraClockMs,
      occlusionBlocked: this.occlusionLast?.blocked ?? false,
      occlusionHitEntityId: this.occlusionLast?.hitEntityId ?? null,
      occlusionArmScale: this.occlusionLast?.armScale ?? this.occlusion.armScale,
      history: [...this.recentStates],
    };
  }

  /** The scene graph, exposed for tests and an inspector. Mutating it is unsupported. */
  sceneGraph(): Scene {
    return this.scene;
  }

  /**
   * The camera step: fold this frame's contribution into the rig, then place the camera.
   *
   * `"renderer"` authority takes the frame's whole state, which is what the shipped game does and what
   * every pre-RNDR-004 test asserts. `"shell"` authority takes only `frame.camera.target`: the game owns
   * where Roger is, the rig owns how far back and at what angle it looks at him — the split RNDR-004
   * exists to make real, and the reason a `PLY-003` orbit now survives the frames after it. `"none"`
   * records the target and moves nothing, for a caller that drives the position itself.
   *
   * `advance` is the `update`/`render` distinction: only `update` owns the camera clock and the occlusion
   * probe. `render` may re-place the camera from what was already resolved, and that is what lets a resize
   * or a `setCameraState` reframe without a second `update` spending the frame's camera time twice.
   */
  private stepCamera(frame: RenderFrame, advance: boolean): void {
    const mode = this.framingMode();
    if (mode === "renderer") {
      this.history.overrideWithFrame(frame.camera);
    } else {
      const edit = targetEditOf(frame.camera);
      if (edit !== null) {
        this.lastAuthoritativeTarget = edit.target;
        if (mode === "shell") this.history.fromTarget(edit.target);
      }
    }
    this.cameraState = this.history.current;
    this.noteCameraState();
    if (mode === "none") return;
    if (mode === "shell") {
      const elapsedMs = advance ? this.advanceCameraClock(frame) : 0;
      if (elapsedMs === 0 && this.lastEye !== null && this.lastFocus !== null) {
        // Nothing has had time to move: put the last resolved pose back on the camera without spending a
        // scene probe to rediscover it.
        this.applyResolved();
        return;
      }
      this.resolveCamera(elapsedMs);
      return;
    }
    applyCameraState(this.camera, this.cameraState);
    // The `"renderer"` authority put the camera somewhere new this frame, so the rig's characters follow
    // it. Every `"shell"` branch above lands in `applyResolved`, which does the same for those.
    this.placeCharacterRig();
  }

  /**
   * Camera time read off `frame.tick`/`frame.alpha`, answering the ms elapsed since the previous read.
   *
   * RNDR-004 Note 10 pins the source: the rig's easing advances from the tick, never from
   * `performance.now()`, so the same play-through eases identically at 30 Hz and at 120 Hz and the packet's
   * frame-rate equality test can be written at all. A tick is one {@link cameraStepMs} of game time and
   * `alpha` is the fraction between ticks a frame is interpolated at, which together give a clock with the
   * sim's own resolution. A frame that repeats the last tick answers 0 ms — the fact that makes `render`
   * idempotent and that keeps a doubled call from easing the camera twice.
   */
  private advanceCameraClock(frame: RenderFrame): number {
    if (!Number.isFinite(frame.tick) || !Number.isFinite(frame.alpha)) return 0;
    const clockMs = (frame.tick + frame.alpha) * this.cameraStepMs;
    const previous = this.lastCameraClockMs;
    this.lastCameraClockMs = clockMs;
    this.cameraClockMs = previous === null ? clockMs : Math.max(previous, clockMs);
    if (previous === null || !Number.isFinite(clockMs)) return 0;
    return Math.max(0, clockMs - previous);
  }

  /**
   * Framing → authoritative target → follow focus → occlusion arm → eye, in that order.
   *
   * Three separations do the work, and each is a rule rather than a taste:
   *
   *  - the eye orbits the **authoritative** target, not the lagged focus, so arm length and floor
   *    clearance stay properties of where the player actually is (D-410's clearance promise would
   *    otherwise be measured from a point that is deliberately behind him);
   *  - the camera **looks at** the follow focus, which is the only place lag is allowed to show (D-432);
   *  - occlusion shortens the arm and nothing else, so Boundary 5's zoom clamp and D-434's easing cannot
   *    end up fighting over yaw, pitch or lens.
   *
   * The target is raised to body height here and nowhere else (D-410): `RenderFrame.camera.target` is the
   * player's position, and an offset applied by the shell instead would be a framing opinion living in
   * `apps/web`, where the geometry that consumes it cannot check it.
   */
  private resolveCamera(elapsedMs: number): void {
    const framing = this.cameraState;
    const player = this.lastAuthoritativeTarget ?? framing.target;
    const target = cameraTargetFor(player);
    if (!this.focusWasValid) {
      this.spring.reset(target);
      this.occlusion.reset();
      this.focusWasValid = true;
    }
    const step = this.spring.step(target, elapsedMs);
    if (!step.advanced) {
      // Either the position was unknowable or it moved further than the spring may chase. `reset` ignores a
      // non-finite position, so this is the respawn/teleport snap and nothing else.
      this.spring.reset(target);
    }
    const engaged = this.followMode === "spring" && this.spring.engaged;
    const focus = engaged ? this.spring.currentFocus : target;
    const desired = orbitPosition({ ...framing, target });
    const resolution = this.occlusion.resolve(target, desired, this.sceneRayFn, elapsedMs);
    this.occlusionLast = resolution;
    this.lastFocus = focus;
    this.lastEye = resolution.eye;
    this.applyResolved();
  }

  /**
   * Puts the last resolved eye and focus on the camera without spending a probe or any easing time.
   *
   * This is what makes `render(frame)` a reframe rather than a second camera step: boot calls `update` and
   * `render` back to back with the same frame, and a rig that resolved twice per frame would run its follow
   * lag and its occlusion pull-in at double speed on whichever machine rendered fastest.
   */
  private applyResolved(): void {
    if (this.lastEye === null || this.lastFocus === null) applyCameraState(this.camera, this.cameraState);
    else applyCameraEye(this.camera, this.lastEye, this.lastFocus, this.cameraState);
    // Every `"shell"`-authority camera move lands here, so this is where the rig's characters get
    // re-placed against wherever the anchor has to go now (RNDR-005).
    this.placeCharacterRig();
  }

  /**
   * The authority in force for this frame, with `"auto"` resolved.
   *
   * `"auto"` is not a fourth behaviour — it is `"renderer"` until something claims the framing, and
   * `"shell"` from then on. The claim is recorded by {@link CameraStateHistory} (a command edits the
   * history; a frame does not), and an `initialCameraFraming` from `?cam=` / the save claims it at
   * construction, which is what makes `?cam=close` and `?cam=wide` differ on frame one instead of after
   * the first orbit.
   */
  private framingMode(): ResolvedCameraAuthority {
    if (this.authority !== "auto") return this.authority;
    return this.history.hasFraming ? "shell" : "renderer";
  }

  /** Puts the state the rig holds on the camera by whichever route its authority implies. */
  private reapplyCamera(): void {
    this.noteCameraState();
    if (this.framingMode() === "shell" && this.lastAuthoritativeTarget !== null) {
      // Elapsed 0: a caller that imposes a shot wants the new framing placed now, not eased into.
      this.resolveCamera(0);
      return;
    }
    applyCameraState(this.camera, this.cameraState);
    // A caller-imposed shot under the `"renderer"` authority: same reason as `stepCamera`'s exit.
    this.placeCharacterRig();
  }

  /**
   * Records the state for {@link CameraRigSnapshot.history}, windowed, skipping repeats.
   *
   * Identity-compared rather than deep-compared: the history hands back the same object when an input was
   * clamped into the state already in force, and a snapshot of the camera's framing should show one entry
   * per framing, not one per frame.
   */
  private noteCameraState(): void {
    if (this.recentStates.at(-1) === this.cameraState) return;
    this.recentStates.push(this.cameraState);
    if (this.recentStates.length > CAMERA_SNAPSHOT_HISTORY_LIMIT) this.recentStates.shift();
  }

  /**
   * Puts a node where its entity's sampled pose says it belongs — by whichever convention its parent
   * implies: rig-relative below `rbr2.camera-rig`, world anywhere else. That is the one placement rule
   * RNDR-005 needed, and it is why `update()` has no per-kind branch.
   *
   * `null` (an entity with no pose yet) leaves the node where it is, as before: an unplaced entity draws
   * at its construction transform rather than teleporting.
   */
  private placeTransform(entityId: EntityId, object: Object3D): void {
    // ANIM-001 AD-6: the sampled pose is hoisted so the gait reads the *same* world transform the node is
    // placed at. Reading `object.position` instead would read camera-relative coords under `"camera-rig"`.
    const world = this.sampledTransform(entityId);
    this.characterRig.placeVisual(object, world);
    // PLY-007: the stance rides the entity, not the node — `CharacterLocomotion` keys its state by `Object3D`
    // (AD-6/AD-7) and knows nothing about game state, so the posture is looked up here, where the id is, and
    // handed down as an argument. An id with no visual yet stands; nothing else answers for it.
    this.locomotion.apply(object, world, this.entities.get(entityId)?.stance ?? "stand");
  }

  /**
   * Re-reads the camera's translation and re-places every character the rig owns.
   *
   * Called from every route that moves the camera, because rig-relative placement is only correct against
   * the anchor the camera is at *now*. The rig's maths read `anchor.position` directly rather than world
   * matrices, so this needs no `updateMatrixWorld` and stays correct when called outside the render loop,
   * where world matrices are one frame stale at best.
   */
  private placeCharacterRig(): void {
    this.characterRig.followCamera(this.camera);
    for (const [entityId, entry] of this.entities) {
      if (!this.characterRig.owns(entry.object)) continue;
      this.placeTransform(entityId, entry.object);
    }
  }

  /**
   * Asks for the asset an entity's descriptor names.
   *
   * Three outcomes, all of which still draw something. The asset resolves and every entity
   * waiting for it gets an instance; it is already resident and this entity is upgraded
   * immediately; or it is missing or unreadable and the entities that asked keep the
   * placeholder box, with exactly one warning per asset id however many asked (07:190's
   * degradation is visual only, and Q6's one-shared-generic-body rule means twenty NPCs
   * naming `char.generic_hall_monitor` must produce one message, not twenty).
   */
  private requestCharacterAsset(assetId: string): void {
    if (!this.characters) {
      this.noteCharacterFailure(assetId, "no-source", "no character asset source is configured");
      return;
    }
    if (this.failedAssets.has(assetId) || this.pendingAssets.has(assetId)) return;
    if (this.characters.isLoaded(assetId)) {
      this.installCharacterInstances(assetId);
      return;
    }
    this.pendingAssets.add(assetId);
    this.characters.load(assetId).then(
      () => {
        this.pendingAssets.delete(assetId);
        this.installCharacterInstances(assetId);
        this.checkBudgets();
      },
      (error: unknown) => {
        this.pendingAssets.delete(assetId);
        this.noteCharacterFailure(
          assetId,
          this.characterFailureReason(error),
          error instanceof Error ? error.message : String(error),
        );
      },
    );
  }

  /**
   * Replaces the placeholder box of every entity that names `assetId` with its own clone.
   *
   * Idempotent, and safe to call for an entity created after the asset landed: an upgrade is
   * only ever applied to a visual that is not one yet. Position, orientation, visibility and
   * the debug label carry across the swap, so nothing that reads the graph by entity id — the
   * overlay, an inspector, a test — notices the change of node. RNDR-005 made the *parent* the
   * one thing that can change, and `CharacterVisualRig.attachInstance` owns that case.
   */
  private installCharacterInstances(assetId: string): void {
    if (!this.characters) return;
    let upgraded = 0;
    for (const [entityId, visual] of this.entities) {
      if (visual.assetId !== assetId || visual.gltf) continue;
      const instance = this.characters.createInstance(assetId);
      // `null` means the asset stopped being resident while this entity waited for it. The
      // box it is holding is the right answer for that case too, so there is nothing to undo.
      if (!instance) break;
      // The instance is named for its asset (`char.roger:instance`), which is what an
      // inspector wants when telling a glb from a placeholder box; the entity mapping goes in
      // `userData`, alongside the debug label the swap carries across.
      instance.userData.entityId = entityId;
      if (this.characterPlacement === "camera-rig") {
        // RNDR-005: the instance rides the anchor instead of `entityRoot`, so this cannot go through
        // `swapVisualObject` — that copies the placeholder's *local* transform, which for an
        // `entityRoot` child is a world transform. `attachInstance` reads the world transform first
        // and then places the instance rig-relative.
        this.characterRig.attachInstance(instance, visual.object);
      } else {
        swapVisualObject(this.entityRoot, visual.object, instance);
      }
      visual.object = instance;
      visual.gltf = true;
      // CHAR-006: the tint usually arrives *before* the clone (a `char.*` descriptor is sent on the frame the
      // entity appears, its glb resolves some frames later), so this is where a queued look actually lands.
      this.applyCharacterTint(visual);
      upgraded += 1;
    }
    if (upgraded > 0) this.checkCharacterCeiling();
  }

  /**
   * Paints one entity's resolved instance with the tint its latest descriptor asked for (`CHAR-006`).
   *
   * A no-op — never an error — when the asset is not resident. `disposeCharacterAsset` can unload an asset
   * while entities still hold instances of it (a designer preview rebuilding the same body), and keeping a
   * freed asset alive to preserve a colour would invert what that call is for; the body keeps whatever
   * material it is already wearing.
   */
  private applyCharacterTint(visual: EntityVisual): void {
    if (!visual.gltf || !visual.assetId) return;
    const asset = this.characters?.get(visual.assetId);
    if (!asset) return;
    this.characterTints.apply(visual.object, asset, visual.tint);
  }

  /**
   * Records one failure per asset id and warns once, however many entities named it (07:190, Q6).
   *
   * `detail` is the wording the log carries; `reason` is the category the report and the boot
   * degradation key are built from, so twenty `char.generic_*` entities produce one line and one key
   * rather than twenty transport strings.
   */
  private noteCharacterFailure(
    assetId: string,
    reason: CharacterVisualFallbackReason,
    detail: string,
  ): void {
    if (this.failedAssets.has(assetId)) return;
    this.failedAssets.set(assetId, { reason, detail });
    this.warn(`character asset ${assetId} is not available (${detail}); drawing placeholder boxes`);
  }

  /**
   * Which kind of failure this is, so a fallback key is a stable category rather than a string that
   * changes with the deployment.
   *
   * Classified from the library's own error types and wording, because a rejected promise carries nothing
   * else and `gltf-character.ts` is not RNDR-005's file to widen: the body/sidecar miss has one fixed
   * sentence, a bad rig arrives as {@link CharacterBinderError} from parse or bind, and everything else
   * was transport or a parse that produced nothing usable.
   */
  private characterFailureReason(error: unknown): CharacterVisualFallbackReason {
    if (error instanceof CharacterBinderError) return "binder";
    if (CHARACTER_ASSET_UNCOMMITTED.test(error instanceof Error ? error.message : String(error))) return "missing";
    return "load";
  }

  /**
   * 06:394 allows 24 animated NPCs per zone on WebGPU and 16 on WebGL2. Crossing that line is
   * reported, never culled: 06:209 makes frame-rate the authority and CHRP-004's LOD tier
   * table owns the answer, so deciding here would be the renderer overstepping its packet.
   * One warning per crossing, so a crowd cannot spam the log.
   */
  private checkCharacterCeiling(): void {
    const ceiling = CHARACTER_INSTANCE_CEILING[this.backend];
    const live = this.characterInstances();
    if (live <= ceiling) {
      this.characterCeilingWarned = false;
      return;
    }
    if (this.characterCeilingWarned) return;
    this.characterCeilingWarned = true;
    this.warn(
      `${live} character instances exceed the ${this.backend} cap of ${ceiling} (06:394); nothing culled`,
    );
  }

  /** Character instances currently in the scene graph, counted from the records that own them. */
  private characterInstances(): number {
    let total = 0;
    for (const visual of this.entities.values()) if (visual.gltf) total += 1;
    return total;
  }

  /** Draw calls the character instances submit — a hidden attachment is not one of them. */
  private characterDrawCalls(): number {
    let total = 0;
    for (const visual of this.entities.values()) {
      if (visual.gltf) total += countVisibleRenderables(visual.object);
    }
    return total;
  }

  private sampledTransform(entityId: EntityId): Transform | undefined {
    return this.poses.sample(entityId, this.lastFrameTick, this.lastFrameAlpha);
  }

  private recordDebugLabel(entity: RenderEntity): void {
    const object = this.entities.get(entity.entityId)?.object;
    if (!object) return;
    if (entity.debugLabel === undefined) {
      this.labels.delete(entity.entityId);
      delete object.userData.debugLabel;
      return;
    }
    this.labels.set(entity.entityId, entity.debugLabel);
    object.userData.debugLabel = entity.debugLabel;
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

/** Every component of a shared `Vector3` is a usable number. */
function finiteVec(value: Vector3): boolean {
  return Number.isFinite(value.x) && Number.isFinite(value.y) && Number.isFinite(value.z);
}

/**
 * What a scene node *is* called, for the `RayHit.entityId` a scene query reports (D-728).
 *
 * Order matters. A character instance carries `userData.entityId` — the adapter stamps it when a gltf
 * replaces a placeholder box (`installCharacterInstances`) — an entity visual's node is named
 * `entity:<id>`, and level geometry is named for what it is (`hallway.wall.north`). So the stamped id
 * wins, then the name with the `entity:` prefix stripped, and a hit reports something a developer can
 * grep for rather than a generated number: `entity.npc_roger_a` for a body, `hallway.wall.north` for a
 * wall. Returns `null` for an unnamed node, which lets the caller fall back to the nearest named
 * ancestor.
 */
function sceneObjectIdOf(node: Object3D): string | null {
  const stamped = node.userData?.entityId;
  if (typeof stamped === "string" && stamped.length > 0) return stamped;
  const name = node.name;
  if (typeof name !== "string" || name.length === 0) return null;
  return name.startsWith("entity:") ? name.slice("entity:".length) : name;
}

/**
 * Gathers the nodes a scene query may answer with, remembering what each one is called.
 *
 * Four rules, each one a way the camera could otherwise be lied to:
 *  - An invisible node and its whole subtree are skipped. `Raycaster` never consults `visible`, and a
 *    zone streamed out at weight 0 has to stop occluding the moment it stops drawing.
 *  - A node whose resolved id is excluded prunes its subtree. Excluding a character means its instance
 *    *and every part of it*, not just whichever node the hit happened to name.
 *  - Meshes only. This deliberately does not reuse `resources.ts`'s `isRenderable`: that predicate
 *    counts `Points`, `Line` and `Sprite` for draw-call purposes, and none of them stand in front of a
 *    camera.
 *  - `onlySemanticTags` matches the *nearest* tag, inherited downward from an ancestor. Nothing authors
 *    `userData.semanticTag` yet — that arrives with `WRLD-001`'s prop records — so today a tag-filtered
 *    query honestly answers `null` instead of quietly ignoring the filter. D-729's exclusion list
 *    becomes expressible the day the tags exist; a filter that passes everything would be worse than no
 *    filter, because it would look implemented.
 */
function collectSceneQueryTargets(
  node: Object3D,
  inheritedId: string | null,
  inheritedTag: string | null,
  excluded: ReadonlySet<string>,
  onlyTags: ReadonlySet<string> | null,
  out: Object3D[],
  ids: Map<Object3D, string>,
): void {
  if (node.visible === false) return;
  const resolvedId = sceneObjectIdOf(node) ?? inheritedId;
  if (resolvedId !== null && excluded.has(resolvedId)) return;
  const stampedTag = node.userData?.semanticTag;
  const tag = typeof stampedTag === "string" ? stampedTag : inheritedTag;
  if ((node as { isMesh?: boolean }).isMesh === true) {
    if (onlyTags === null || (tag !== null && onlyTags.has(tag))) {
      out.push(node);
      // `rbr2.zones` / `rbr2.entities` are named, so an otherwise unnamed node still resolves to the
      // root it came from. Nothing the renderer builds reaches the empty-string case.
      ids.set(node, resolvedId ?? node.name);
    }
  }
  for (const child of node.children) {
    collectSceneQueryTargets(child, resolvedId, tag, excluded, onlyTags, out, ids);
  }
}

/**
 * The hit face's normal in world space.
 *
 * three returns the *interpolated vertex* normal in object space (`Mesh.js`,
 * `checkGeometryIntersection`, r0.187), so it means nothing to a camera until it is rotated by the hit
 * node's world transform. `transformDirection` takes the upper 3×3 and renormalises — correct for every
 * node this wave builds, all of which are uniformly scaled (geometry carries the extents, `scale` stays
 * 1). A non-uniformly scaled prop would need the inverse-transpose instead, and the day one is authored
 * is the day that becomes a test.
 *
 * A geometry with no normal attribute gives `undefined`; for an occlusion query the honest stand-in is
 * "the face pointed back at the ray", which is the negated direction.
 */
function sceneHitNormal(hit: { normal?: ThreeVector3; object: Object3D }, dir: ThreeVector3): Vector3 {
  if (hit.normal === undefined) return { x: -dir.x, y: -dir.y, z: -dir.z };
  const world = hit.normal.clone().transformDirection(hit.object.matrixWorld).normalize();
  return { x: world.x, y: world.y, z: world.z };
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

