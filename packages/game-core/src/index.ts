/**
 * @rbr2/game-core — fixed loop, game state, event bus, heat, score, authority.
 *
 * Owned by the Game Core workstream. ARCH-001 created this stub; CORE-001 fills it.
 * Boundary rule (07): this package must never import `three` or Rapier.
 */

export const GAME_CORE_PACKAGE = "@rbr2/game-core";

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
// a tick.
export {
  createPlayerMovementSystem,
  movementBasisFor,
  wishDirectionFor,
  wrapRadians,
  type MovementBasis,
  type PlayerMovementIntentPort,
  type PlayerMovementSystem,
  type PlayerMovementSystemOptions,
} from "./player/movement";

export { PLAYER_MOVE_TUNING, type PlayerMoveTuning } from "./player/tuning";

