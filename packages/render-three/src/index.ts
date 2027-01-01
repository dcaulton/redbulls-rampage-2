/**
 * @rbr2/render-three — Three.js WebGPU/WebGL2 adapter implementing IRenderer.
 *
 * The only package permitted to import `three` (07 "Dependency rule"; `eslint.config.js`
 * admits only `@rbr2/shared` to every other package's sources). RNDR-001a delivers the
 * adapter: scene graph, zone streaming with the `hallway.main` blockout,
 * primitive-to-mesh entities with shared resources, render-side interpolation, the chase
 * camera, budget measurement, and disposal.
 *
 * Backend selection is NOT here: `apps/web/src/capability.ts` chooses WebGPU → WebGL2 →
 * error screen and constructs this adapter with the winner.
 */

export const RENDER_THREE_PACKAGE = "@rbr2/render-three";

export { QUALITY_DPR_CAP, cappedDevicePixelRatio } from "./quality";

export {
  BACKEND_BUDGET_LIMITS,
  BudgetMonitor,
  checkBudget,
  formatBudgetViolations,
  type BudgetDimension,
  type BudgetLimits,
  type BudgetUsage,
  type BudgetViolation,
} from "./budgets";

export {
  BackendConflictError,
  BackendUnavailableError,
  type BackendContext,
  type BackendLoader,
  type BackendLoaderMap,
  type BackendRenderStats,
  type BackendRenderer,
} from "./backend-port";

export {
  createWebGPURenderer,
  DEFAULT_BACKEND_LOADERS,
  loadWebGL2Backend,
  loadWebGPUBackend,
  readRenderStats,
  registerContextLostListener,
  registerRendererDeviceLostHook,
  type CanvasEventTargetLike,
} from "./three-backends";

export {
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
  clampCameraDistance,
  clampCameraPitch,
  createCamera,
  DEFAULT_CAMERA_STATE,
  MIN_CAMERA_HEIGHT,
  orbitPosition,
  wrapYaw,
  type CameraPresetFrame,
  type OrbitPosition,
} from "./camera-rig";

// RNDR-004: the render-side camera rig. These leave the module-private fence they were written inside
// because the rig's parts are now the interface — `apps/web` selects an authority and an initial framing,
// `02_UI_UX.md`'s debug overlay reads a snapshot, and neither may reach past the package for either.
export {
  applyCameraEye,
  CAMERA_SNAPSHOT_HISTORY_LIMIT,
  cameraFrameFor,
  DEFAULT_CAMERA_PRESET_ID,
  type CameraAuthority,
  type CameraFollowMode,
  type CameraRigSnapshot,
  type ResolvedCameraAuthority,
} from "./camera-rig";

export {
  CameraFollowSpring,
  exponentialFollowAlpha,
  FOLLOW_TUNING,
  followTargetFor,
  type FollowStep,
  type FollowTuning,
} from "./camera-follow";

export {
  CAMERA_HISTORY_LIMIT,
  CameraStateHistory,
  fallbackCameraState,
  initialFramingState,
  parseCameraModeFlag,
  parseCameraModePitch,
  targetEditOf,
  type CameraEdit,
  type CameraHistoryEntry,
  type CameraHistorySnapshot,
  type CameraInitialFraming,
  type CameraModeFlag,
  type DuplicatePresetCommand,
  type TargetEdit,
} from "./camera-history";

export {
  cameraTargetFor,
  OCCLUSION_TUNING,
  OcclusionClamp,
  PLAYER_CAMERA_TARGET_OFFSET_Y,
  approachArmScale,
  probeOcclusion,
  type OcclusionProbe,
  type OcclusionResolution,
  type OcclusionTuning,
  type SceneRayFn,
} from "./occlusion";

export { clamp01, frameTick, lerpTransform, PoseBuffer, slerpQuaternion } from "./pose-buffer";

export {
  applyEntityDescriptor,
  applyEntityVisual,
  applyTransform,
  capsuleMiddleLength,
  characterAssetIdOf,
  CHARACTER_PLACEHOLDER_HEIGHT,
  CHARACTER_PLACEHOLDER_LIFT,
  CHARACTER_PLACEHOLDER_STANCE,
  characterPlaceholderGeometry,
  createEntityMesh,
  createEntityVisual,
  DEFAULT_ENTITY_COLOR,
  ENTITY_MATERIAL_STYLE,
  keysOf,
  MESH_STUB_NOTE,
  primitiveKeyOf,
  primitiveScaleOf,
  swapVisualObject,
  VisualResources,
  type DescriptorKeys,
  type EntityVisual,
} from "./entity-visuals";

export {
  CHARACTER_ASSET_ID_PREFIX,
  CHARACTER_BINDER_SCHEMA_VERSION,
  CHARACTER_INSTANCE_CEILING,
  CharacterAssetLibrary,
  CharacterAssetLoadError,
  CharacterBinderError,
  characterAssetPaths,
  httpCharacterAssetSource,
  parseCharacterBinder,
  type CharacterAsset,
  type CharacterAssetBundle,
  type CharacterAssetLibraryOptions,
  type CharacterAssetLibraryStats,
  type CharacterAssetPaths,
  type CharacterAssetSource,
  type CharacterBinder,
  type CharacterBinderAttachment,
  type CharacterBinderMorph,
  type CharacterBinderNode,
  type CharacterBinderSlot,
  type HttpCharacterAssetSourceOptions,
} from "./gltf-character";

// RNDR-005: where character visuals hang (world vs. camera-rig relative) and the read-back that says
// which is in force and what is still drawing a descriptor. `CharacterVisualRig` itself stays
// module-internal — `apps/web` and the overlay only ever read the report the renderer hands back.
export {
  CHARACTER_VISUAL_ANCHOR_NAME,
  type CharacterVisualFallback,
  type CharacterVisualFallbackReason,
  type CharacterVisualPlacement,
  type CharacterVisualReport,
} from "./character-visuals";

export {
  buildHallwayMainStub,
  HALLWAY_DIMENSIONS,
  HALLWAY_MAIN_ZONE,
  HALLWAY_MAIN_ZONE_LITERAL,
  HALLWAY_PALETTE,
  HALLWAY_STUB_RENDERABLES,
  isHallwayMainZone,
} from "./hallway-stub";

export {
  applyZoneWeight,
  HIDDEN_WEIGHT,
  OPAQUE_WEIGHT,
  ZoneRoots,
  type ZoneRootsOptions,
  type ZoneStub,
  type ZoneStubBuilder,
} from "./zone-roots";

// RNDR-009 — zone-scoped dynamic lighting. The budget arithmetic is what a review has to
// check (what the ceiling is, what the adapter keeps back, how many fixtures a tier lays
// out and how far they reach), and `stats.dynamicLights` only means anything next to it, so
// the tables leave the package rather than being re-derived from a scene graph.
export {
  addZoneLights,
  applyZoneLightWeight,
  countZoneLights,
  planZoneLights,
  SCENE_LIGHT_COUNT,
  ZONE_LIGHT_BASE_INTENSITY,
  ZONE_LIGHT_HEADROOM,
  ZONE_LIGHT_ROOT_NAME,
  ZONE_LIGHT_TUNING,
  zoneLightBudget,
  zoneSpanOf,
  type ZoneLightPlacement,
  type ZoneLightTierTuning,
  type ZoneSpan,
} from "./zone-lighting";

// RNDR-008 — D-771's placeholder exterior. Exported for the same reason the zone tables above are: what a
// review has to check (what the two objects are called, how far the plate reaches, what the gradient's two
// stops actually are) is a set of facts about constants, and a caller that has to re-derive them from the
// scene graph ends up asserting against a copy of the implementation instead.
export {
  buildPlaceholderExterior,
  disposePlaceholderExterior,
  exteriorGradientStops,
  EXTERIOR_BACKDROP_RADIUS_M,
  EXTERIOR_BACKDROP_SEGMENTS,
  EXTERIOR_BACKDROP_STOP_MULTIPLIERS,
  EXTERIOR_GROUND_COLOR,
  EXTERIOR_GROUND_EXTENT_M,
  RENDERER_EXTERIOR_NAMES,
  type ExteriorGradientStops,
  type ExteriorObjectName,
  type ExteriorStops,
  type PlaceholderExterior,
} from "./exterior";

// WRLD-004: content-driven zone prop geometry. `zonePropStubBuilder()` is the only entry point
// `apps/web` needs; the rest is exported so the counts a report claims can be asserted without
// going through the scene graph.
export {
  aggregatePropGeometryReports,
  buildPropGeometry,
  emptyPropGeometryReport,
  GENERIC_TAG,
  groupPropRecordsByZone,
  MODELLED_SEMANTIC_TAGS,
  parseZonePropRecord,
  partsForTag,
  partOffsets,
  partStaysInBounds,
  PRO_GEOMETRY_GRAMMAR,
  PROPART_COUNT_BY_TAG,
  STAIR_TREAD_COUNT,
  TRIGGER_PROP_KIND,
  UNSHIPPED_SCHEMA_TAGS,
  ZonePropGeometrySource,
  zonePropStubBuilder,
  type Extent,
  type ModelledSemanticTag,
  type ParseFailure,
  type ParseSuccess,
  type PartSpec,
  type PropGeometryBatch,
  type PropGeometryReport,
  type PropReject,
  type ZonePropRecord,
  type ZonePropStubBuilder,
} from "./prop-geometry";

export { PROP_MATERIAL_STYLE, PROP_PALETTE, PropMaterialCache, type PropPaletteSlot } from "./prop-palette";

// ENVD-001 — the per-`kind` visual layer, re-exported for the same reason WRLD-004 re-exported its
// geometry tables: the review answers (which `kind`s are dressed, what each one adds, how many colours
// the recolour may add to a zone) are censuses a reviewer reads, and a cross-package consumer must not
// have to deep-import them. `DEFAULT_PROP_KIND_VISUALS` / `NO_PROP_KIND_VISUALS` / `PropKindVisuals` from
// the packet's file map are D-2 naming for what shipped as `paletteSlotsForKind` and
// `props/kind-palette.ts`; the seam they describe is `partsForRecord` in `./prop-geometry`.
export {
  KIND_PALETTE_SLOTS,
  paletteRemapForKind,
  paletteSlotsForKind,
  PROP_KIND_ACCENTS,
  PROP_KIND_REMAP,
  type PropKindAccent,
  type PropVisualKind,
} from "./props/kind-palette";

export {
  dressingsForKind,
  dressingAlongWidth,
  isRegisteredKind,
  placeDressing,
  type DressingAlong,
  type PlacedDressing,
  type PropDressingSpec,
  type PropExtentShape,
  PROP_KIND_DRESSINGS,
  PROP_KIND_GRAMMAR,
  PROP_KIND_PART_COUNT,
  PROP_KIND_VISUAL_NAMES,
  REGISTERED_PROP_KINDS,
  SHIPPED_PROP_KINDS,
  unknownKindVisualLabel,
  UNBUILT_SCHEMA_KINDS,
} from "./props/prop-dressing";

export {
  createPooledMarker,
  VFX_DEFAULT_SCALE,
  VFX_LIFETIME_TICKS,
  VfxLedger,
  type VfxMarkerFactory,
  type VfxRecord,
} from "./vfx-ledger";

export {
  countLights,
  countRenderables,
  countVisibleRenderables,
  disposeSubtree,
  ResourceLedger,
} from "./resources";

export {
  createThreeRenderer,
  DEFAULT_ZONE_STUB_FOR,
  RendererDisposedError,
  SCENE_BACKGROUND_COLOR,
  SCENE_LIGHTING,
  ThreeRenderer,
  VFX_MARKER,
  type DebugLabel,
  type RendererStats,
  type ThreeRendererOptions,
} from "./render-three";

// ANIM-001 — procedural locomotion for `biped_v1` rigs. `./animation/gait` is pure maths and imports no
// more than `pose-buffer.ts` does; only `./animation/joints` touches `three`'s scene objects. ANIM-002 adds
// the band table (`GaitBand`, `GaitBandTuning`, `LOCOMOTION_TUNING.bands`) and its selector `gaitBandOf`.
export {
  BIPED_V1_REQUIRED_JOINTS,
  BIPED_V1_RIG_NAME,
  BIPED_V1_JOINT_NODES,
  LOCOMOTION_TUNING,
  type BipedJoint,
  type GaitBand,
  type GaitBandTuning,
  type LocomotionTuning,
} from "./animation/tuning";
export {
  bodyHeadingOf,
  createGaitState,
  gaitBandOf,
  gaitBlendOf,
  LocomotionEstimator,
  restPose,
  stepGait,
  wrapPhase,
  wrapRadians,
  type GaitPose,
  type GaitState,
  type JointAngles,
  type MotionEstimate,
} from "./animation/gait";
export { CharacterJointRig } from "./animation/joints";
export { CharacterLocomotion, type LocomotionFrameStats } from "./animation/locomotion";

// PRNK-003 / D-764 — the fire alarm's lamp, re-exported for the same reason WRLD-004 re-exported its prop
// geometry: `apps/web` drives it through `ThreeRenderer.setFireAlarmLamp(...)` and never imports three itself, and
// a test that wants to assert the blink's phase constants needs them without reaching into `src/props/`.
export {
  FIRE_ALARM_LAMP_BLINK_HZ,
  FIRE_ALARM_LAMP_COLOR,
  FIRE_ALARM_LAMP_HALF_PERIOD_MS,
  FIRE_ALARM_PROP_RECORD_ID,
  FireAlarmLamp,
  type FireAlarmLampOptions,
  type FireAlarmLampStatus,
} from "./props/fire-alarm-lamp";
