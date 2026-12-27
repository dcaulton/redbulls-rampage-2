/**
 * @rbr2/game-core — fixed loop, game state, event bus, heat, score, authority.
 *
 * Owned by the Game Core workstream. ARCH-001 created this stub; CORE-001 fills it.
 * Boundary rule (07): this package must never import `three` or Rapier.
 */

export const GAME_CORE_PACKAGE = "@rbr2/game-core";

/**
 * INT-001 public surface — the interaction prompt authority. Spec: `docs/ws4/01_sequence.md` §2 order 1;
 * behaviour: D-741…D-745 in `docs/ws4/00_decisions.md`.
 *
 * Exported for `apps/web`'s `boot()`, which owns the choices this package refuses to make: which entity is
 * prompting, which props are candidates, where they stand in the world, which pranks this build registers, and
 * who runs one when `E` is pressed. `InteractionPromptSystem` is structurally a `FixedLoopSystem`, so a host
 * registers it in its own fixed loop; `snapshot()` is what the debug overlay reads. The `targeting.js` helpers and
 * `tuning.js` scalars are re-exported because a host cannot build a candidate list, or explain a refusal, without
 * asking the same questions the prompt system asked.
 */
export {
  chooseInteractionTarget,
  type Interactable,
  type InteractableKind,
  type InteractionTarget,
  nearestInteractable,
  type TargetingOptions,
} from "./interaction/targeting.js";
/*
 * D-741's two thresholds, from the one file that owns them. A host needs both for the same reasons the prompt
 * system does: `INTERACT_REACH_M` to size the candidate query it hands over, and both gates to explain a refusal
 * in the debug overlay in the units the system actually measured in.
 */
export { INTERACT_FACING_MIN_DOT, INTERACT_REACH_M } from "./interaction/tuning.js";
export {
  createInteractionPromptSystem,
  INTERACTION_PROMPT_ACTION,
  INTERACTION_PROMPT_SEPARATOR,
  type InteractSnapshot,
  type InteractionBlockReason,
  type InteractionFacingPort,
  type InteractionPlayerPort,
  type InteractionPromptedPayload,
  type InteractionPromptInputPort,
  type InteractionPromptSnapshot,
  InteractionPromptSystem,
  type InteractionPromptSystemOptions,
  type InteractionStartPort,
  type InteractionStartRequest,
  prankIdForHook,
  promptTextFor,
  type PrankInteractable,
  type PrankRegistry,
} from "./interaction/interaction-prompt-system.js";

/*
 * AUTH-001 — the hallway patrol (`docs/ws4/01_sequence.md` §3 order 6). The route follower is the machine half of
 * D-747's split: game-core owns walking a polyline, `apps/web`'s `patrolBlockOf` owns the zone record that supplies
 * it, and the zone id, the waypoint list, the walk speed and the end-of-loop wait are all arguments. The state
 * machine stays where it is: `AUTH-001` patrols and cannot catch, so `state-machine.ts` is a later wave's wiring,
 * and `GameHandle.patrol` is the seam it will replace.
 */
export {
  createPatrolRouteSystem,
  type PatrolActivity,
  type PatrolDirection,
  type PatrolRouteSnapshot,
  type PatrolRouteSystem,
  type PatrolRouteSystemOptions,
} from "./authorities/route";

/*
 * Fixed simulation rate from D-708 (60 Hz, 30 Hz fallback). Defined in `core/sim-step.ts`
 * and re-exported here: a core module that uses the rate at module scope cannot read it
 * from this barrel without creating an import cycle.
 */
export { SIM_STEP_HZ, SIM_STEP_FALLBACK_HZ } from "./core/sim-step";

/*
 * CORE-001 surface. Everything here is typed against `@rbr2/shared` contracts and
 * reaches no renderer or physics object (07:187).
 */

export {
  GameEventBus,
  type GameEventBusOptions,
  type ListenerErrorHandler,
} from "./core/event-bus";

export {
  createFixedLoop,
  type FixedFrameInfo,
  type FixedLoop,
  type FixedLoopOptions,
  type FixedLoopStats,
  type FixedLoopSystem,
} from "./core/fixed-loop";

export {
  createHeatSystem,
  heatLevelFor,
  HEAT_COOLDOWN_SECONDS,
  HEAT_LEVEL_EPSILON,
  HEAT_MAX_LEVEL,
  HEAT_MAX_VALUE,
  HEAT_MIN_VALUE,
  HEAT_SECONDS_PER_LEVEL,
  type HeatSystem,
  type HeatSystemOptions,
} from "./core/heat";

/*
 * SCI-001 surface — the score accumulator, D-746's "smallest possible score". It is a *sink with one
 * writer*: `createPrankExecutor`'s React stage calls `award(points, reason)` (`pranks/executor.ts:272`)
 * and this is the object that answers it, publishes the existing `score.awarded` payload for
 * `packages/ui`'s score box, and feeds the debug overlay's `score:` slot. Deliberately absent, per the
 * same decision: persistence, multipliers, `points.bonus`, a `tick` (nothing here integrates time), and
 * any publisher for `score.summary` — the payload exists in `packages/shared` with no consumer, so it
 * stays unwired, and `docs/packets/SCI-001.md` SD-2 records that instead of inventing a reader.
 */
export {
  createScoreSystem,
  type ScoreSystem,
  type ScoreSystemOptions,
} from "./score/score";

export {
  createLocalSaveStore,
  detectStorage,
  SAVE_STORAGE_KEY,
  type LocalSaveStore,
  type LocalSaveStoreOptions,
  type StorageLike,
} from "./core/save/local-save-store";

export {
  emptySaveEnvelope,
  parseStoredEnvelope,
  runSaveMigrations,
  SAVE_MIGRATIONS,
} from "./core/save/migrations";

export { isQuotaError, SaveStoreError, type SaveFailureReason } from "./core/save/errors";

export {
  createSaveService,
  SAVE_DEBOUNCE_MS,
  type SaveCancelFn,
  type SaveOutcome,
  type SaveScheduleFn,
  type SaveService,
  type SaveServiceOptions,
  type SaveTimerHandle,
} from "./core/save/save-service";

export {
  debugOverlayIdentity,
  DEFAULT_OVERLAY_STEP_MS,
  formatDebugOverlay,
  formatDebugOverlayError,
  type DebugOverlayInput,
  type DebugOverlayPhysics,
} from "./core/debug-overlay";


export {
  distanceBetween,
  isFiniteVector,
  moveToward,
  nearestWaypoint,
  copyVector,
} from "./authorities/movement";

export {
  BUSTED_SEQUENCE_SECONDS,
  clampSuspicion,
  DEFAULT_AUTHORITY_TUNING,
  noiseSuspicionFor,
  resolveTuning,
  sightRadiusFor,
  suspicionRateFor,
  type AuthorityTuning,
} from "./authorities/tuning";

export {
  createAuthorityStateMachine,
  type AuthorityPhase,
  type AuthorityStateMachine,
  type AuthorityStateMachineOptions,
  type AuthorityStatus,
} from "./authorities/state-machine";

/*
 * PRNK-001 surface — 04 "Prank Definitions" as data. `parsePrankDefinition` is the loader's gate:
 * a record that contradicts 04:67-72's field list cannot reach the executor, and the two
 * tier-derived tables (`PRANK_NOISE_PRIORITY`, `HEAT_DELTA_BY_TIER`) are where the numbers a
 * record leaves out get resolved. `createPrankExecutor` is the fixed-loop system that walks one
 * prank at a time through D-402's five stages; heat and score reach it only through the ports
 * below, so neither system is imported here (07:187).
 */

export {
  HEAT_DELTA_BY_TIER,
  PRANK_NOISE_PRIORITY,
  PRANK_STAGES,
  PRANK_TIERS,
  ZONE_MATCHER_PATTERN,
  heatDeltaFor,
  isZoneMatcher,
  noisePriorityFor,
  parsePrankDefinition,
  zoneAllowsPrank,
  zoneListAllows,
  type PrankDefinition,
  type PrankHeatCost,
  type PrankPoints,
  type PrankTierName,
} from "./pranks/definition";

export {
  createPrankExecutor,
  type PrankExecutor,
  type PrankExecutorOptions,
  type PrankHeatPort,
  type PrankRefusal,
  type PrankRun,
  type PrankScorePort,
  type PrankStartRequest,
  type PrankStartResult,
} from "./pranks/executor";

// PLY-004: the player movement system and the tuning it reads. The ports are exported for the same reason
// `PrankHeatPort` is — the composition root implements the need, and a caller should be able to see the
// shape it has to satisfy. `movementBasisFor` / `wishDirectionFor` / `wrapRadians` come along because the
// yaw→world maths is the part most likely to be got wrong, and pinning it directly beats inferring it from
// a tick. `gaitSpeedFor` joins them for `PLY-006`: which of the three speeds a pair of held levels selects,
// and the tie-break behind it, is the other decision in this system a reader should be able to interrogate
// without driving a loop to see it.
export {
  createPlayerMovementSystem,
  gaitSpeedFor,
  movementBasisFor,
  wishDirectionFor,
  wrapRadians,
  type MovementBasis,
  type PlayerMovementIntentPort,
  type PlayerMovementSystem,
  type PlayerMovementSystemOptions,
} from "./player/movement";

export { PLAYER_MOVE_TUNING, type PlayerMoveTuning } from "./player/tuning";

// CRWD-001: the zone crowd (D-749). The system and its tuning cross together for the same reason the
// movement tuning does — the shipped `crowd` block authors a *shape* (count, window, route) and no speed,
// so `CROWD_WALK_SPEED_MPS` is the number the shell hands in and a caller has to be able to see where it
// came from (`docs/packets/CRWD-001.md` F-1). `crowdArrivalTimesSeconds` is exported because D-749's
// release rule is prose turned into arithmetic, and pinning the arithmetic directly beats inferring it from
// how many students happen to be on screen.
export {
  createCrowdSystem,
  crowdIdPrefixFor,
  type CrowdBump,
  type CrowdMember,
  type CrowdPlayerPose,
  type CrowdPlayerSource,
  type CrowdSnapshot,
  type CrowdSystem,
  type CrowdSystemOptions,
} from "./crowd/crowd-system";

export {
  CROWD_INITIAL_BATCH,
  CROWD_WALK_SPEED_MPS,
  crowdArrivalTimesSeconds,
  crowdVariantSeedFor,
  type CrowdPriority,
} from "./crowd/tuning";

// CRWD-003: crowd contact (**D-762** / **D-763**). The capsule maths crosses the package boundary for the same reason
// `movementBasisFor` does — it is the part of the rule most likely to be got wrong (a swept capsule against an upright
// one, sized by stance × height), and `apps/web` builds the player half of the pair out of these shapes, so it has to
// be able to name them. The tuning constants come along because the epsilon and the release distance are the numbers a
// reader needs to check a bump count against, and `crowdColliderShape` is exported as `AUTH-003`'s reuse seam: it is
// already a `packages/shared` `ColliderShape`, so the authority's body can be sized by the same rule without a second
// formula. `CROWD_STANCE_FALLBACK` is exported because boot's fallback stance path is the same object, not a copy.
export {
  CROWD_STANCE_FALLBACK,
  crowdCapsuleFor,
  crowdCapsuleSweep,
  crowdColliderShape,
  crowdPairGap,
  crowdPairSeparation,
  type CrowdCapsule,
  type CrowdSeparationOptions,
  type CrowdStance,
  type SweptCrowdCapsule,
} from "./crowd/contact";

export {
  CROWD_CONTACT_EPSILON_METRES,
  CROWD_CONTACT_RELEASE_METRES,
  CROWD_CONTACT_RECOVERY_METRES_PER_SECOND,
} from "./crowd/tuning";

// AUD-002: the music director (**D-760** / **ALIVE-8**) — the game-core half of the synthesised score. It ducks
// the two runtime beds under the four events the packet names and owns the one mute path; the score itself, and the
// `AudioContext` it needs, stay in `@rbr2/audio` (`packages/audio/src/music/`), which is why `MusicBedPort` is
// declared here instead of imported (**DEV-3**). `createMusicDirector` takes the bus and the adapter, `snapshot()`
// is what the debug overlay's `music:` slot reads, and the duck table is exported because a reader should be able
// to interrogate the depths without driving four events through a bus.
export {
  createMusicDirector,
  MUSIC_DIRECTOR_DUCKS,
  MUSIC_DIRECTOR_EVENTS,
  type MusicBedPort,
  type MusicBedStartOptions,
  type MusicBedStatusPort,
  type MusicDirector,
  type MusicDirectorBusPort,
  type MusicDirectorEventMap,
  type MusicDirectorEventName,
  type MusicDirectorLogger,
  type MusicDirectorOptions,
  type MusicDirectorSnapshot,
  type MusicDuckRequest,
} from "./audio-director/music-director";

// BARK-002: the bark director (**D-763** / **ALIVE-11**) — the game-core half of D-763's three-source trigger table.
// It turns `CRWD-003`'s bump port, a `prank.effect` position near a crowd member, and the composition root's
// dev-only key into exactly one `IAudio.playBark` each; the *sounds* stay `@rbr2/content`'s records and `@rbr2/audio`'s
// D-752 logged silence. `createBarkDirector` takes the bus, the audio port and the raw bark records; the trigger
// table and the 4 m radius are exported because a reader (and the packet's exit gate) should be able to interrogate
// them without driving events through a bus.
export {
  BARK_REACTION_RADIUS_METRES,
  BARK_TRIGGER_TABLE,
  createBarkDirector,
  type BarkCall,
  type BarkDirector,
  type BarkDirectorBusPort,
  type BarkDirectorOptions,
  type BarkDirectorStats,
  type BarkSpeakerCandidate,
  type BarkTriggerName,
  type ShippedBark,
} from "./audio-dispatch/bark-director";



