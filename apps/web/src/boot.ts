import type {
  AuthorityState,
  BootDependencies,
  BootReport,
  CharacterDesc,
  CharacterStance,
  CutsceneDefinition,
  EntityId,
  IAudio,
  IPhysics,
  IRenderer,
  QualityTier,
  RendererCapability,
  SaveEnvelope,
  SaveStatus,
  Vector3,
} from "@rbr2/shared";
import { ALL_INPUT_ACTIONS, DEFAULT_FIXED_STEP_HZ, DEFAULT_GRAVITY } from "@rbr2/shared";
import {
  createCutsceneManager,
  createCutsceneShotTracker,
  createReplayableCutsceneWatchedStore,
  createSimulationGate,
  parseCutsceneTimeline,
  type CutsceneManager,
} from "@rbr2/cutscene";
import {
  createCutsceneCameraPark,
  type CutsceneRigFraming,
} from "./cutscene-camera-park";
import { createCutsceneScreen } from "./cutscene-screen";
import { PAUSE_CATCH, subscribeBustedCutsceneTrigger } from "./cutscene-trigger";
import { writeDebugOverlay } from "./debug-panel";
import {
  GameEventBus,
  createBarkDirector,
  createCrowdSystem,
  crowdIdPrefixFor,
  crowdVariantSeedFor,
  createFixedLoop,
  createHeatSystem,
  createInteractionPromptSystem,
  createLocalSaveStore,
  createMusicDirector,
  createPatrolRouteSystem,
  createPlayerMovementSystem,
  createPrankExecutor,
  createSaveService,
  createScoreSystem,
  debugOverlayIdentity,
  formatDebugOverlay,
  formatDebugOverlayError,
  type BarkDirector,
  type CrowdPlayerPose,
  type CrowdPlayerSource,
  type CrowdSystem,
  type FixedFrameInfo,
  type FixedLoop,
  type FixedLoopSystem,
  type HeatSystem,
  type InteractionPromptSystem,
  type MusicDirector,
  type PatrolRouteSystem,
  type PlayerMovementSystem,
  type PrankDefinition,
  type PrankRegistry,
  type SaveService,
  type ScoreSystem,
  type StorageLike,
} from "@rbr2/game-core";
import { createKeyboardMouseInput, type KeyboardMouseInput } from "@rbr2/input";
import { AUDIO_PACKAGE, AudioAdapter, isMusicBedControls, type AudioMusicStatus } from "@rbr2/audio";
import { PHYSICS_BACKEND, PLAYER_CAPSULE, createPhysics } from "@rbr2/physics-rapier";
import type {
  BackendLoaderMap,
  CameraAuthority,
  CameraInitialFraming,
  CharacterAssetSource,
  CharacterVisualReport,
  ZonePropStubBuilder,
} from "@rbr2/render-three";
import { mountHud, type HudHandle, type HudSurface } from "@rbr2/ui";
import {
  attachAudioGestureGate,
  audioOverlaySegment,
  type AudioGestureHost,
  startActiveZoneAmbience,
} from "./audio-setup";
import { detectRenderer, type CapabilityProbe } from "./capability";
import { resolveQualityTier } from "./boot-quality";
import { describeCameraFraming, resolveCameraFraming, savedCameraPreset } from "./boot-camera";
import { describeBootZone, resolveBootZone } from "./boot-zone";
import { describeSpawnPlacement, spawnPlacementFor, type SpawnPlacement } from "./boot-spawn";
import { applyAuthorityWorldCue } from "./authority-feedback";
import { attachPointerLockRequest, cameraGestureCommands, type PointerLockRequestTarget } from "./camera-gestures";
import {
  authorityEntityLabel,
  AUTHORITY_FORCE_STATES,
  bootActiveZones,
  characterFeetY,
  characterVisualLine,
  crowdAssetIdFor,
  crowdBodiesFor,
  crowdBlockForActiveZone,
  crowdCharacterEntities,
  crowdHeightScaleRangeFor,
  crowdPresenceLine,
  crowdStanceFor,
  createRendererAdapter,
  DEFAULT_BOOT_ZONE_ID,
  defaultCharacterAssetSource,
  hallwayFallbackStub,
  isAuthorityForceState,
  packZoneIds,
  patrolAuthorityFor,
  patrolBlockForActiveZone,
  patrolCharacterRenderEntity,
  placedCharacterEntities,
  planPropEntities,
  playerCameraFraming,
  playerCharacterAssetId,
  playerCharacterRenderEntity,
  playerRenderEntity,
  recoveryCapability,
  withContentSegment,
  withOverlaySegment,
  writeAuthorityCue,
  writeCrowdCue,
  zonePropSourceFromRecords,
  type AuthorityForceState,
  type CharacterVisualNote,
  type CrowdPresenceFacts,
} from "./renderer-setup";
import {
  collidersFromPropRecords,
  installPropColliders,
  type PropColliderPlan,
} from "./world-colliders";
import {
  interactInputPort,
  interactOverlaySegment,
  loadShippedPrankDefinitions,
  prankEffectVfxCues,
  prankRegistryFor,
  playerFacingFromYaw,
  promptCandidatesFromPropRecords,
} from "./prank-wiring";
import {
  createWitnessedHeatPort,
  fireAlarmPositionFromProps,
  subscribeFireAlarm,
  type FireAlarmLampPort,
} from "./fire-alarm-wiring";
import { subscribePrankAudio } from "./prank-audio-wiring";
// PRNK-006: the alarm's authority half, beside the alarm's own wiring for the reason that file gives — one
// `prank.effect` listener each, so the lamp, the bell, the wash and the monitor answer the same publish.
import { subscribePrankAuthorityLink } from "./prank-authority-link";
import { createPrankEffectFlashPort } from "./prank-effect-flash";

/**
 * Boot sequence.
 *
 * Follows the canonical order in 07_TECH_ARCHITECTURE.md "Boot sequence".
 * Stages not yet owned by a delivered package are explicit no-op records rather
 * than silent gaps, so the boot report shows exactly how far the game got.
 *
 * CORE-001b makes this the composition root in the full sense: it constructs the event
 * bus, the save stack and the heat system, and `start()` builds game-core's fixed loop.
 * The loop owns the frame pump while `apps/web` keeps the renderer calls and the camera,
 * which is what keeps game-core from ever seeing a frame object (07:187, packet Note 7).
 * What `boot()` still substitutes for tests is only what has no headless implementation:
 * canvas/GPU, the Rapier WASM, and `localStorage`.
 */

export interface GameHandle {
  /** The one bus every system shares — game-core's implementation since CORE-001b. */
  readonly bus: GameEventBus;
  readonly renderer: IRenderer;
  readonly physics: PhysicsBinding;
  /** Heat system; registered on the fixed loop by `start()`. */
  readonly heat: HeatSystem;
  /**
   * SCI-001 (D-746): the score accumulator, on the handle for {@link GameHandle.heat}'s reason — with one
   * difference worth naming: a score integrates nothing, so it is *not* a loop system and `start()` registers
   * one fewer thing than this field's neighbour does. It is exposed because `value()` is the exact number the
   * debug overlay prints, and because `boot.test.ts` needs to drive an award the way it already drives
   * `heat.addHeat(1, "test.trick")`. The executor writes it through `PrankScorePort`; nothing outside
   * `apps/web` and `test/` may.
   */
  readonly score: ScoreSystem;
  /**
   * PLY-004: the player movement system, registered on the fixed loop by `start()` behind the cutscene
   * gate and ahead of physics. Exposed for the same reason `heat` is — the loop only runs it once `start()`
   * is called, and a test needs to see the system the composition root actually built (its last emitted
   * `MovementIntent` and damped facing are the observable half of the wiring). A dev-console handle may read
   * it; nothing outside `apps/web` and `test/` may write it.
   */
  readonly playerMovement: PlayerMovementSystem;
  /**
   * PRNK-002: the prank registry the executor built from the pack's prank records (PRNK-001's `PrankRegistry`).
   * Read-only by contract — the five-stage state machine and every cooldown answer live behind the executor's
   * own methods, and `performPrank` may not be called from outside game-core. It is exposed because with a
   * content pack injected the registry is the only place a test can see which records survived
   * `parsePrankDefinition` and reached the executor, which is half of what the packet's wiring has to prove.
   */
  readonly prankRegistry: PrankRegistry;
  /**
   * DEV-001: the definitions that actually reached the executor, for the debug panel's prank row. It is a
   * method rather than another view of {@link GameHandle.prankRegistry} because `definitions()` is the
   * executor's own answer about what it holds — the same list that gates a `start`, so the panel can only
   * ever offer an id the executor would accept. Debug-surface read; nothing outside `apps/web` and `test/`
   * may call it, and reading it changes nothing.
   */
  readonly debugPrankDefinitions?: () => readonly PrankDefinition[];
  /**
   * DEV-001: ask the real executor to start a prank as if the player had triggered it, and get a one-line
   * verdict back. This is the packet's "trigger a prank from the debug panel": the panel must not invent a
   * heat curve or a score line, it must go through {@link GameHandle.prankRegistry}'s owner, so the prank's
   * five stages, heat witness math, noise and cooldown all behave exactly as they do for `interact`.
   *
   * The verdict is a sentence (`fired prank.fire_alarm`, `refused: not_in_range`) rather than the
   * executor's discriminated `PrankStartResult`, because the only consumer is a panel row that prints it
   * verbatim; keeping the union out of the shell's public surface also keeps `PrankStartResult` out of
   * `apps/web`'s import list. A prank the panel is told to fire is run through
   * {@link PrankExecutor.finishActive} before the verdict is returned, so a click pays out its stages
   * instead of leaving a run in flight that only the fixed loop could advance.
   *
   * Two things make it debug-only rather than a second player path: the actor is always
   * {@link PLAYER_ENTITY_ID} — there is no parameter for a caller to point a prank at somebody else — and
   * the position is read live from the physics world, so the range gate judges the player's actual
   * position instead of a position the caller chose. A `not_in_range` refusal from the panel is the real
   * rule saying the player is standing away from the prop, which is the information a debug tool should
   * report rather than paper over.
   *
   * Optional because the handle grows it after PRNK-004 shipped: `boot.test.ts` and every existing
   * `GameHandle` consumer keep compiling, and the panel disables the fire button when it is absent.
   */
  readonly debugFirePrank?: (prankId?: string) => string;
  /**
   * AUTH-004 (D-803): the authority states the panel may offer to force — the three in `docs/ws7/01_sequence.md`'s
   * AUTH-004, in that order, and nothing else. A list rather than a hard-coded triple in the panel so the state
   * table in `renderer-setup.ts` has exactly one reader on each side of the seam.
   *
   * It does not go empty when the zone carries no monitor: `patrol` is always a state the panel can name, and
   * {@link GameHandle.debugForceAuthorityState} is where the "nothing to force" case answers. Offering a state and
   * being told `refused: no authority on screen` is the more useful row of the two — it says which of the two
   * reasons the click did nothing.
   */
  readonly debugAuthorityStates?: () => readonly AuthorityForceState[];
  /**
   * The state the screen is currently reporting, in words: `patrol · char.generic_hall_monitor · route walking`,
   * or `chase (forced) · …` once the panel has overridden it, or `none (no authority on screen)`.
   *
   * This is what {@link GameHandle.debugForceAuthorityState} writes and what the chip is painted from, so the
   * panel line, the corner chip and the `authorities:` overlay segment cannot tell three stories. The override is
   * deliberately *not* readable off {@link GameHandle.patrol}: `PatrolRouteSnapshot.state` stays `"patrol"`
   * because forcing is not a transition, and a system reporting a debug shell's choice would let a panel click
   * look like game state to everything else in the sim (D-803's second clause).
   */
  readonly debugAuthorityState?: () => string;
  /**
   * Force the on-screen authority state for debugging, and report the verdict as a sentence —
   * {@link GameHandle.debugFirePrank}'s contract, for the same consumer.
   *
   * The verb is *force*, not *transition*, and the distinction is the packet. What changes is what the shell
   * reports and paints: the chip, the panel line and the patrol entity's debug label. What does not change is
   * everything the real machine feeds — `packages/game-core/src/authorities/state-machine.ts` is untouched, so a
   * forced `chase` produces no `authority.chase` event, no suspicion timer, no chase movement, no catch and no
   * cutscene. The state machine instance that would own those is not even constructed by this shell today (see
   * `docs/ws7/02_change_requests.md` CR-7-1), which is why forcing lands on the reporting path and why asking for
   * a real transition is a game-core request, not a click here.
   *
   * Takes a bare `string` for {@link GameHandle.debugFirePrank}'s reason — the panel's select and a dev console
   * both hand one over — so an unknown word is answered (`refused: not_an_authority_state (chace)`) instead of
   * throwing through a click handler. Optional because `GameHandle` grows in place: existing consumers and
   * `boot.test.ts`'s handles keep compiling, and the panel disables the row where the seam is absent.
   */
  readonly debugForceAuthorityState?: (state: string) => string;
  /**
   * CRWD-004: the crowd, in the words the debug row prints — `none authored for zone.north_entrance`,
   * `0 of 6 (waiting)`, `2 of 6 · 3 bodies`.
   *
   * The panel prints this instead of formatting {@link GameHandle.crowd} itself, so the status row, the `crowd:`
   * overlay segment and the presence chip are one statement of one rule ({@link crowdPresenceLine}) rather than
   * three wordings of one number. That is what lets a developer tell the three zeroes apart from one line: a zone
   * that authored no crowd, a schedule that has not delivered yet, and a crowd standing there in `K` bodies. The
   * `K` is `snapshot().live` verbatim — the row never counts, it only words.
   *
   * Required, unlike {@link debugAuthorityState}: `crowd` has been on the handle since CRWD-001, so every
   * consumer already has a crowd to describe.
   */
  readonly debugCrowdStatus: () => string;
  /**
   * PRNK-002: the prompt system INT-001's `interact` edge drives (D-742). Registered on the fixed loop behind the
   * cutscene gate, so `interaction.prompted` has exactly one publisher and it is a sim system, not the shell.
   * Exposed for {@link GameHandle.prankRegistry}'s reason: `snapshot()` is the observable half of the wiring — the
   * target, the reach and facing the gates measured, and the last press's refusal — and with no HUD hook for the
   * chip (`onAction` is reserved for the pause key), it is how a test and the dev console see the offer.
   */
  readonly interaction: InteractionPromptSystem;
  /**
   * CRWD-001: the zone's crowd — D-749's release schedule and route follower, registered on the fixed loop behind
   * the cutscene gate. Exposed for {@link GameHandle.interaction}'s reason: `snapshot()` is the observable half of
   * the wiring (who is on the route, where, and who just retired), and it is the same object the `crowd:` segment
   * and the per-frame entity writes are built from, so a test or a dev console reads what the screen is being
   * shown rather than a recomputed copy. It is also the seam a zone transition would re-seed through —
   * `setActive(false)` holds the population down without dropping the system (finding F-5).
   */
  readonly crowd: CrowdSystem;
  /**
   * AUTH-001: the zone's authority on its authored route — D-747's route follower, registered on the fixed loop
   * behind the cutscene gate and built from the boot zone's `patrol` block. Exposed for
   * {@link GameHandle.crowd}'s reasons: `snapshot()` is the observable half of the wiring (where the monitor
   * stands, which waypoint it is heading for, whether it is walking or waiting), it is the same object both the
   * `authorities:` segment and the per-frame entity write are built from, and `live` is what tells a test whether
   * the pack authored a patrol at all. Like `crowd`, it stays registered when the pack authored nothing — inert,
   * not absent — so a zone transition is `setActive`, not a rebuild.
   */
  readonly patrol: PatrolRouteSystem;
  /**
   * LOOP-001: the pose `boot()` seated the capsule at — PLY-008 / D-770's answer, published rather than discarded.
   *
   * `boot()` already computed this (`spawnPlacementFor`, used for its own `spawn:` report line) and kept only the
   * sentence. The debug slice needs the *value*, because the first thing `docs/ws8/01_sequence.md:116-121` asks the
   * button to do is ensure the player is in the boot zone, and a harness that re-derived a spawn would be a second
   * resolver with a second chance to disagree with the pack. Required, not optional: every handle this shell returns
   * has one, since boot cannot report a start position it did not resolve.
   */
  readonly spawnPlacement: SpawnPlacement;
  readonly save: SaveService;

  /**
   * The mounted HUD, or null where no `hudSurface` was given (UI-001). It is a consumer of `bus`:
   * read it with `snapshot()` / `nodeFor()`, drive it with `receiveAction()` / `showSubtitle()`;
   * nothing may push display values into it, which is what keeps the panel honest about the sim
   * (UI-001 Verification 1).
   */
  readonly hud: HudHandle | null;
  /**
   * CUT-001: the cutscene runtime. `request(id)` plays one (07:238 'requested via trigger'),
   * `skip()` ends it early, and `simulationPaused` says whether the sim is frozen right now. The
   * classroom trigger that calls `request` is still owed here; the runtime, the pause and the
   * skip are what this ships.
   */
  readonly cutscene: CutsceneManager;
  /**
   * INP-001: the keyboard/mouse adapter boot constructed and attached at step 2. It is on the handle because
   * both of its remaining jobs live outside the package: {@link GameHandle.dispose} detaches it, the fixed
   * loop calls `beginTick()` once per tick, and `PLY-003`'s camera gesture is the only consumer allowed to
   * read {@link KeyboardMouseInput.wheelDelta} — the wheel is deliberately not an `InputAction` (D-737), so
   * there is no action a game system could reach the wheel through. Everything else reads it as `IInput`:
   * `value` / `held` / `pressed` / `released`, never raw keys (07 "Input abstraction").
   */
  readonly input: KeyboardMouseInput;
  /**
   * AUD-001: the audio engine boot constructed and gated. Production gets `@rbr2/audio`'s real adapter — the one
   * this file builds at step 5 and the reason `boot()` stopped promising a gate it did not have. It is on the handle
   * for the jobs that live outside the package: {@link GameHandle.dispose} disposes it, the `audio:` debug segment
   * reads `status()` from it every frame, and `BARK-001`'s dispatcher plays cues on whatever the shell hands it.
   * `unlock()` is deliberately not one of its jobs here — only the gesture gate calls that, because a system that
   * unlocks behind the player's back is how a tab ends up with an autoplay warning.
   */
  readonly audio: IAudio;
  /**
   * AUD-002 (**ALIVE-8**): the one director that ducks the two synthesised beds under the game's own events, and the
   * only music path this shell has. It is on the handle for the same two reasons `audio` is: {@link GameHandle.dispose}
   * releases its four bus subscriptions *before* disposing the adapter it talks to (UI-001's listener ordering), and a
   * test — or the F1 panel — can read {@link MusicDirector.snapshot} to see the duck depths the director last asked
   * for instead of inferring them from four emits. Starting and stopping the beds stays the frame path's job below;
   * nothing outside this file may call `start()` on it, because a bed started behind the player's gesture is the
   * thing this row's exit gate exists to catch.
   */
  readonly music: MusicDirector;
  /**
   * BARK-002 (**ALIVE-11**, D-763): the crowd bark director — one `audio.playBark` per trigger, the trigger
   * table in game-core. On the handle for the same two reasons `music` is: {@link GameHandle.dispose}
   * releases its bump-port listener and its `prank.effect` subscription *before* disposing the adapter it
   * talks to (UI-001's ordering rule), and the overlay's `barks:` slot plus the tests read
   * {@link BarkDirector.stats} instead of counting adapter calls. The dev-only `KeyB` bind in the wiring
   * block calls its `debugBark`; nothing outside this file drives the other two trigger sources.
   */
  readonly barks: BarkDirector;
  readonly report: BootReport;
  /** The fixed loop, or null until `start()` — starting the loop is what starts frames. */
  readonly loop: FixedLoop | null;
  /**
   * Start the fixed-step loop. Returns a stop function.
   *
   * `overrides` exists so the integration project can drive the loop off an injected
   * clock instead of `requestAnimationFrame`/`performance.now`, which `node` does not
   * have. Production calls it with no arguments.
   */
  start(overrides?: DriverLoopOverrides): () => void;
  /** Latest storage status without re-reading the envelope from disk. */
  saveStatus(): SaveStatus;
  /**
   * Resize the mounted renderer and remember the surface. The remembering is the point: a
   * renderer rebuilt after a device loss has to come up at the size the window already is,
   * and `main.ts`'s resize handler should not have to know a swap ever happened.
   */
  resize(width: number, height: number, dpr: number): void;
  dispose(): void;
}

/**
 * The physics world the shell drives — `IPhysics`, unchanged.
 *
 * This name used to carry a workaround: `IPhysics` intersected with the `status` / `getTransform` /
 * `getVelocity` trio that both shipped adapters answered without the contract asking them to. GRND-001b
 * filed that as a shared-interface request, D-739 granted it, and `ARCH-004` moved the three members
 * onto `IPhysics` itself (`packages/shared/src/physics.ts`) — so the intersection collapses. The name
 * survives as an alias on purpose: `PhysicsBinding` and `boot.test.ts`'s stub both speak it, and
 * deleting a workaround is not a licence to rename its callers.
 */
export type PhysicsWorld = IPhysics;

/** A physics world and the name the debug overlay prints for it. */
export interface PhysicsBinding {
  readonly backend: string;
  readonly world: PhysicsWorld;
}

/**
 * `BootDependencies` (packages/shared, Architecture-owned) has no seam for
 * substituting adapters, and GRND-001's no-touch list forbids widening it, so the
 * injection points live on the composition root's own options type (packet Note 8 —
 * still an open Architecture request). Production passes none of these and gets the
 * real adapters: the Rapier world, the localStorage save adapter, game-core's bus.
 * Tests pass a renderer factory, a physics binding, a capability probe and a storage
 * double so `boot()` can run in `node` with no GPU, no WASM, no DOM and no browser
 * feature detection.
 */
export interface BootOptions extends BootDependencies {
  readonly capabilityProbe?: CapabilityProbe;
  /**
   * Builds the renderer for a decided capability.
   *
   * The second argument is the WRLD-004 zone prop stub builder for this mount — the content pack's prop
   * records as the geometry the zones are drawn from. The production factory forwards it to
   * `createRendererAdapter`; a substitute can ignore it, which is why boot hands it over rather than
   * reaching into the adapter itself. A fresh builder is made per mount (see `mountRenderer`), so a
   * D-714 rebuild never inherits the batches the adapter it replaces had already freed.
   */
  readonly createRenderer?: (
    capability: RendererCapability,
    propStubSource: ZonePropStubBuilder,
  ) => IRenderer;
  readonly createPhysics?: () => PhysicsBinding;
  /**
   * GPU backend loaders for the render adapter — the seam RNDR-001a opened for a browser-free
   * unit project (render-three/src/backend-loaders.ts: "the seam the browser-free unit project
   * injects through"). Omitted means production: three's real WebGPU/WebGL2 loaders.
   */
  readonly backendLoaders?: BackendLoaderMap;
  /**
   * Where the adapter gets `char.*` bytes (RNDR-005, D-736). Omitted means production:
   * `renderer-setup.ts`'s {@link defaultCharacterAssetSource}, which reads the tree `assets:sync` lays at
   * `/assets/characters` — the same two GETs per asset `apps/character-designer` issues, with no manifest
   * round-trip in front of the first character frame.
   *
   * This is the seam D-735's cost clause asked for: boot itself never loads a character asset (the adapter
   * fetches lazily, on the first entity that asks for one), so a boot test that never adds a `char.*`
   * descriptor never touches the network — and a test that wants either the success path or a named fallback
   * hands over its own source instead of a fetch mock.
   */
  readonly characterAssetSource?: CharacterAssetSource;
  /**
   * Where render-adapter warnings go — an unknown active zone, a draw-call budget violation.
   * Omitted means the adapter's own default (`console.warn`).
   */
  readonly rendererWarn?: (message: string) => void;
  /**
   * Element the boot prints renderer facts on. It used to carry the "placeholder renderer
   * paints nothing" warning; from RNDR-001b it carries the D-714 device-loss story, which is
   * something a player needs to see too. Optional so a test can leave it unmounted.
   */
  readonly rendererNoticeRoot?: HTMLElement;
  /**
   * Quality tier asked for by `?quality=`. Resolved against the saved preference and device
   * detection by boot-quality.ts; detection itself stays in ./capability, which is the only
   * thing that can ask the GPU.
   */
  readonly requestedQualityTier?: QualityTier;
  /** `?quality=auto`: use device detection even when the save holds a preference. */
  readonly qualityAuto?: boolean;
  /**
   * The framing `?cam=` asked the rig to come up in (RNDR-004, D-726), parsed by dev-flags.ts and resolved
   * against the saved preference by ./boot-camera. Omitted means "no flag": the remembered preset, or the
   * shipped `over_shoulder`.
   */
  readonly requestedCameraFraming?: CameraInitialFraming;
  /**
   * Camera authority handed to the adapter (RNDR-004). Omitted means the render package's default `"auto"`,
   * which is what the shipped game wants: the frame drives the camera until something claims a framing, and
   * after a claim the rig owns the angles and boot supplies only the player's position. A test that wants to
   * prove the frame is *not* the framing source can pin `"shell"` here instead.
   */
  readonly cameraAuthority?: CameraAuthority;
  /**
   * Storage behind the save adapter. Omitted means production: game-core's
   * `detectStorage()` finds `localStorage`, or reports saves unavailable where it is
   * blocked (private mode, blocked third-party storage). `null` boots with saving
   * deliberately off — a different case from omitted, which is why the type is
   * `StorageLike | null` rather than optional-only. A double supplies a known envelope.
   */
  readonly storage?: StorageLike | null;
  /**
   * Where the save-error line is printed. Optional because `index.html` (Architecture's
   * file, untouched here) has no element for it yet — `main.ts` mounts one under
   * `#debug-root`, and a test may leave the panel unmounted.
   */
  readonly debugErrorRoot?: HTMLElement;

  /**
   * AUTH-004: the element the on-screen authority chip is painted on (D-803's "visible on screen").
   *
   * Created by `main.ts` rather than found in `index.html`, for CORE-003's reason in `mountSaveErrorLine`:
   * `index.html` and `styles.css` are Architecture's (D-816 note 3), so a packet that needs one more element
   * mounts it as a child of an existing root instead of editing their markup. Optional in the shape
   * {@link debugErrorRoot} is — the unit project boots in `environment: "node"` with no DOM, and a case that
   * wants the chip hands over an element while every other case boots a game that paints nothing, rather than
   * a crash.
   */
  readonly authorityCueRoot?: HTMLElement;

  /**
   * PRNK-005: the element the alarm's one visible effect is painted on — the named screen flash
   * (`docs/ws7/01_sequence.md:134-145`).
   *
   * Mounted by `main.ts` for `authorityCueRoot`'s reason below: `index.html` and `styles.css` are Architecture's
   * (`main.ts:92-97`), so the shell creates the one element it needs rather than editing their markup. Optional for the
   * same reason {@link authorityCueRoot} is — the unit project boots in `environment: "node"` with no DOM, and a case
   * that wants the effect hands over an element while every other case boots a game that paints nothing. No element
   * means no wash and every other fire-alarm behaviour unchanged.
   */
  readonly prankEffectRoot?: HTMLElement;

  /**
   * CRWD-004: the element the crowd presence cue is painted on — the chip that says whether the crowd the
   * status line counts is actually being drawn.
   *
   * Mounted by `main.ts` for {@link authorityCueRoot}'s reason: `index.html` and `styles.css` are Architecture's,
   * so a packet that needs one more element mounts it under an existing root instead of editing their markup.
   * Optional for the same reason: the unit project boots in `environment: "node"` with no DOM, and a case that
   * wants the cue hands over an element while every other case boots a game that paints nothing.
   */
  readonly crowdCueRoot?: HTMLElement;

  /**
   * The DOM host the HUD mounts into — `createDomSurface(dom.uiRoot)` in `main.ts`, i.e. the
   * `#ui-root` div (07:435). Optional because the unit project boots in `environment: "node"` with
   * no DOM, and `packages/ui` renders through its own `HudSurface` port rather than `HTMLElement`
   * exactly so a boot test can mount a real HUD headlessly (UI-001 Note 5). Omitting it mounts no
   * HUD and leaves `GameHandle.hud` null — which is also what a caller without an overlay host
   * (a headless harness, a future screenshot rig) gets.
   */
  readonly hudSurface?: HudSurface;
  /**
   * INP-001: the host the keyboard/mouse adapter listens on. Production leaves it unset and `attach()`
   * resolves `window` itself, which is what lets a keystroke reach the action layer from anywhere on the page
   * (`main.ts` therefore passes nothing). It is a seam for the same reason {@link hudSurface} is: the unit
   * project boots in `environment: "node"` with no DOM, so a case that wants to prove listeners were
   * installed hands boot a plain `EventTarget` and dispatches augmented `Event`s at it — no jsdom, per
   * INP-001's constraints. Omitting it is not an error: with no `window` and no `document` the adapter stays
   * unattached, keeps answering every action inactive, and says so on the boot line rather than pretending.
   */
  readonly inputTarget?: EventTarget;
  /**
   * PLY-003: the element a left-click on the game view asks to lock the pointer on. Production leaves it unset
   * and boot uses {@link BootOptions.canvas}, which is the element the game's clicks land on and the element
   * `@rbr2/render-three` paints (INP-001's note "pointer lock is `PLY-003`'s to request on the canvas"). It is a
   * seam for the same reason {@link BootOptions.inputTarget} is: the unit project runs in `node` with no DOM, so
   * a case that wants to prove the request happens hands boot an object that records `requestPointerLock`.
   * Omitting it in a test is not an error — with no `requestPointerLock` on the canvas nothing is requested, the
   * boot report says so, and the camera still orbits from the unlocked client-coordinate diff.
   */
  readonly pointerLockCanvas?: PointerLockRequestTarget;

  /**
   * AUD-001: the `IAudio` the shell reports and the gesture gate unlocks. Production leaves it unset and boot
   * constructs `@rbr2/audio`'s real {@link AudioAdapter}, which is **inert at construction** — it resolves an
   * `AudioContext` only inside `unlock()` (`packages/audio/src/audio-context.ts`), which is what lets the same
   * composition root come up in a `node` process with no WebAudio, and is the property the 20 files in `test/`
   * quietly prove on every run.
   *
   * The seam exists for the case the packet names: a test that wants the gate's *answer* (a resume the browser
   * refused, an adapter that reports a missing asset) hands over a double instead of patching a global.
   */
  readonly audio?: IAudio;
  /**
   * AUD-001: the host the audio gesture gate listens on. Production leaves it unset and the gate resolves `window`
   * itself, then `document` — the same resolution `@rbr2/input`'s `defaultEventTarget()` uses, and for the same
   * reason: the listener has to catch a gesture made anywhere in the page, not only on the canvas. It is a seam for
   * the reason {@link inputTarget} is: the unit project boots in `environment: "node"` with no DOM, so a case that
   * wants to prove the gate is attached hands boot a plain `EventTarget` and dispatches at it — no jsdom.
   */
  readonly audioGestureHost?: AudioGestureHost;

  /**
   * CUT-002: `#cutscene-overlay`, the node a `panel` step's card is drawn into (`apps/web/index.html`).
   *
   * Optional in the shape {@link hudSurface} is: the unit project boots in `environment: "node"` with no DOM,
   * so a case that wants the card layer hands over an element and every other case boots a game with no card
   * layer rather than a crash. `main.ts` supplies all three shipped nodes; boot builds the screen only when
   * all three are present, because a card with no dim and a dim with no sink are half a screen. Omitting them
   * costs a timeline its presentation only — the pause, the skip, the parked camera and the watched
   * bookkeeping still run, which is what lets the camera half of CUT-002 be tested without a DOM.
   */
  readonly cutsceneOverlay?: HTMLElement;
  /** CUT-002: `#cutscene-fade`, the full-screen dim `fadeOut`/`fadeIn` drive. See {@link cutsceneOverlay}. */
  readonly cutsceneFade?: HTMLElement;
  /**
   * CUT-002: `#input-veil`, the pointer sink held up for the duration of a shot. See {@link cutsceneOverlay}.
   */
  readonly inputVeil?: HTMLElement;

  /**
   * CUT-001: the raw cutscene records to install (07 'Cutscenes'). Records rather than a loader:
   * `main.ts` supplies the shipped content pack and a test can hand boot a small one. Records the
   * parser rejects are reported and dropped — a bad cutscene must not stop the sim from booting.
   */
  readonly cutsceneDefinitions?: readonly Record<string, unknown>[];
  /**
   * WRLD-002: raw zone/prop/character records from the content pack.
   * `main.ts` supplies the shipped constants; tests may hand a small fake pack.
   * An empty or missing pack triggers the labelled hallway-stub fallback.
   */
  readonly contentZones?: readonly Record<string, unknown>[];
  readonly contentProps?: readonly Record<string, unknown>[];
  readonly contentCharacters?: readonly Record<string, unknown>[];
  /**
   * PRNK-002: raw prank records from the content pack, in the same records-not-loader shape as the three above —
   * `main.ts` supplies `SHIPPED_PRANKS`, a test hands a small fake pack. They are handed to
   * `parsePrankDefinition` one record at a time: a record the parser rejects is reported on the boot log and
   * dropped, because a prank with a dangling hook is a content fault (D-724 says `content:validate` owns it) and
   * must not stop the sim coming up. The registry the executor ends up with is on
   * {@link GameHandle.prankRegistry} so a test can see what survived.
   */
  readonly contentPranks?: readonly Record<string, unknown>[];
  /**
   * BARK-001 (D-753): raw bark/cue records from the content pack — `main.ts` supplies `SHIPPED_BARKS` /
   * `SHIPPED_CUES`, a test hands a small fake pack. They are *not* parsed: a bark or cue record is already an
   * address (`assetId ?? id`) plus mix intent (`bus`), and `content:validate` pass 4 is what refuses a malformed
   * one (D-724). Boot hands them to `subscribePrankAudio`, which reads them by id when the executor publishes a
   * `prank.effect` / `prank.reacted` beat, and reports — never throws — for an id it cannot resolve.
   */
  readonly contentBarks?: readonly Record<string, unknown>[];
  /**
   * BARK-002: whether the `KeyB` debug-bark key is bound. Omitted, it follows `import.meta.env.DEV` —
   * which is where the packet's dev-only trigger is *erased at the root* by a production build (D-763).
   * A test passes an explicit value to pin either branch: vitest's own `DEV` cannot be flipped per-test
   * reliably (`vi.stubEnv` does not reach the SSR-transformed env object `boot()` reads), and the
   * "inert in a production build" gate has to run in the suite that also boots the live game. Passing
   * `true` with no key host is still inert — the option only decides binding, never the director.
   */
  readonly devBarkKey?: boolean;
  readonly contentCues?: readonly Record<string, unknown>[];
  /**
   * CORE-003: the first-run default behind `settings.showDebugOverlay`. `main.ts` passes `?debug=`, whose default
   * is on. It is a default and nothing more — once the envelope records the setting the envelope wins (see
   * {@link resolveShowDebugOverlay}), which is what the Backquote toggle writes through `save.updateSettings`.
   * It is an option rather than something boot reads itself because boot has to stay bootable in vitest's `node`
   * project, where there is no `location.search` to parse; the URL is the shell's business.
   */
  readonly showDebugDefault?: boolean;
}

/**
 * Hard stop for 07:399 — "If Rapier WASM fails, show a clear error screen and do
 * not pretend the game is running." Thrown out of {@link boot} so the loop never
 * starts; `main.ts` renders {@link ./fatal-screen} from it. Carries the
 * adapter's own message because the WASM loader's error text is the diagnostic a
 * developer needs (bad bundle, missing `wasm-unsafe-eval`, unsupported browser).
 */
export class PhysicsStartupError extends Error {
  readonly backend: string;
  readonly causeMessage: string;

  constructor(backend: string, cause: unknown) {
    super(`Physics backend "${backend}" failed to start; the game cannot run without physics.`);
    this.name = "PhysicsStartupError";
    this.backend = backend;
    this.causeMessage = cause instanceof Error ? cause.message : String(cause);
  }
}

/**
 * The boot shell's only piece of physics content: the player capsule. The id is
 * synthetic (GRND-001: "created by the boot shell with a synthetic `EntityId`, not
 * a content record"), and the proportions are the adapter's labelled tuning
 * placeholders — `PLAYER_CAPSULE` from packages/physics-rapier plus the same 1.8 kg
 * its own acceptance tests use, so no third copy of these numbers exists. Neither
 * number is canon (GRND-001 notes); CHAR-001 owns stance, CONTENT-001 owns geometry.
 */
export const PLAYER_ENTITY_ID = "player.roger";
export const PLAYER_CHARACTER: CharacterDesc = {
  ...PLAYER_CAPSULE,
  mass: 1.8,
  standingUp: true,
};

/**
 * DEV-001: the prank {@link GameHandle.debugFirePrank} fires when the caller names none, and the row the
 * debug panel always shows. The id lives here rather than being imported because game-core keeps it inside
 * the content grammar (`pranks/definition.ts`) and exports no constant for a single record's id — and
 * `packages/**` is Architecture-owned, so inventing one is not this packet's to do. It is the id of
 * `packages/content/json/pranks/fire_alarm.json`, and it is checked against the registry rather than
 * assumed: the panel's prank row hides itself when the build's pack does not carry it.
 */
export const FIRE_ALARM_PRANK_ID = "prank.fire_alarm";

/**
 * Whether a string sits in the prank-id namespace the executor's own signatures accept — `` `prank.${string}` ``
 * (D-721's content grammar). {@link GameHandle.debugFirePrank} takes a plain `string` because the debug panel's
 * select and a dev-console call both hand over one, so the prefix is *checked* here rather than asserted away:
 * an id outside the namespace cannot name a registered record, and the seam's job is to say that in the row's
 * own words instead of throwing through a click handler.
 */
function isPrankRecordId(value: string): value is `prank.${string}` {
  return value.startsWith("prank.");
}

/** The default physics stage: the one Rapier implementation the engine ships. */
const defaultPhysicsBinding = (): PhysicsBinding => ({
  backend: PHYSICS_BACKEND,
  world: createPhysics(),
});

/**
 * The `music:` fact, worded once for both places the shell says it: the boot-report line and the debug line
 * (AUD-002 deliverable 7, `docs/ws5/01_sequence.md:117-120`).
 *
 * Every field comes off `AudioAdapter.musicStatus()` rather than this file — the tempo and key live in
 * `packages/audio/src/music/tables.ts` (**N-6**), and a shell that printed its own `92`/`Dm` would still be passing
 * its tests the day the table changes. The word is `playing` or `stopped` because that is the pair the adapter's own
 * status carries; callers that suppress the line entirely (`renderOverlay`'s `music:` slot) check
 * {@link AudioMusicStatus.playing} themselves, so a bed that cannot start never gets a claim here.
 */
export function musicFact(status: AudioMusicStatus): string {
  return `music: ${status.playing ? "playing" : "stopped"} (tempo ${String(status.tempoBpm)}, key ${status.keyLabel})`;
}

export async function boot(deps: BootOptions): Promise<GameHandle> {
  const messages: string[] = [];
  // 07 "Event bus": systems are decoupled over exactly one bus instance, so it is
  // constructed here and handed to everything else — never re-created per system.
  const bus = new GameEventBus();
  const saveStore = createLocalSaveStore(deps.storage === undefined ? {} : { storage: deps.storage });
  const save = createSaveService({ store: saveStore, bus });
  // Heat starts cold because there is nothing to seed it from: `SaveEnvelope`
  // (packages/shared/src/save.ts) persists settings, progress and the locker stash, and
  // has no heat field. Persisting heat across sessions is not this packet's call.
  const heat = createHeatSystem({ bus });
  // SCI-001 (D-746): the score accumulator, constructed beside heat for the same reason — it needs only the bus.
  // It is *not* registered on the fixed loop the way heat is, because heat integrates decay against simulated time
  // (D-708) and a score changes only when the executor's React stage pays a prank. `createPrankExecutor` below is
  // its only writer in this shell; `value()` is what the debug overlay's `score:` slot prints.
  const score = createScoreSystem({ bus });
  let reached: BootReport["reached"] = "shell-mounted";

  const record = (stage: BootReport["reached"], message: string): void => {
    reached = stage;
    messages.push(`${stage}: ${message}`);
  };

  /**
   * Adds a boot-report line the first time a degradation is seen, and never again (PLY-004).
   *
   * The movement degradations are discovered from inside a system that runs sixty times a second, so an
   * unguarded `messages.push` would write the same line sixty times a second and bury every other line of
   * the report — while the degradation itself still has to be *said*, because "the renderer had no camera"
   * turning into silent world-relative movement is exactly the invisible bug (see {@link movementCameraYaw}).
   */
  const reportedDegradations = new Set<string>();
  const reportDegradation = (key: string, line: string): void => {
    if (reportedDegradations.has(key)) return;
    reportedDegradations.add(key);
    messages.push(line);
  };

  record("shell-mounted", "DOM shell mounted");

  // 2. Input (07:131 step 2) — INP-001, which closes the CR-1 scaffolding note. The shell owns listener
  // lifecycle, not the package (`packages/shared/src/input.ts`: "Attach/detach DOM listeners. `apps/web`
  // owns lifecycle"), so the adapter is constructed and attached here, and `detach()` runs in
  // `GameHandle.dispose`. Construction is inert by design, which is what lets the node unit project boot a
  // real implementation with no DOM at all. Its `beginTick()` is driven by the fixed loop registered below —
  // one call per simulation tick, never from a frame callback — because `pressed`/`released` are defined
  // relative to it, and `PLY-004` has to see the same edge a scripted `MockInput` test scripts.
  const input: KeyboardMouseInput = createKeyboardMouseInput(
    deps.inputTarget === undefined ? {} : { target: deps.inputTarget },
  );
  input.attach();
  const inputStats = input.stats;
  record(
    "input-initialised",
    `keyboard+mouse, ${String(inputStats.boundActions)} of ${String(ALL_INPUT_ACTIONS.length)} actions bound ` +
      `on ${String(inputStats.boundSources)} sources; ` +
      (inputStats.listeners > 0
        ? `${String(inputStats.listeners)} listeners attached`
        : "no host, no window, no document — every action reports inactive"),
  );

  // PLY-003: the pointer-lock half of the camera gesture, attached next to the adapter whose lock state it
  // reads. The request is the shell's and not the input package's (`docs/packets/INP-001.md:363`), and it is
  // only a request — it carries no pointer motion and no camera number, and the gesture itself still arrives as
  // `value("look")` whether the browser grants the lock (`movementX`/`movementY`) or refuses it
  // (`clientX`/`clientY` diffs). That is what lets the shipped camera and this file's unit tests be the same
  // code path: a headless boot never gets a lock and still orbits.
  const pointerLock = attachPointerLockRequest({
    canvas: deps.pointerLockCanvas ?? deps.canvas,
    isLocked: (): boolean => input.stats.pointerLocked,
    report: (line: string): void => {
      messages.push(line);
    },
  });

  // 3. UI mount (07:131 step 3). The HUD consumes the bus built above and nothing else — no
  // system, no entity, no save (07:187: "the HUD ... consume those events; no game system imports
  // the HUD"), which is why it gets `bus` plus a `HudSurface` and never sees heat, score or the
  // loop. It mounts before the renderer so the overlay exists even where a later stage hard-stops
  // (07:399's physics failure).
  //
  // One of its ports is deliberately left unconnected: `onPauseChange` would need a pause on
  // `FixedLoop`, which game-core does not expose yet — the HUD owns the panel (06:132) and the
  // simulation freeze stays XWR-1's. Its skip port is connected just below: the HUD opens the skip
  // panel on `cutscene.started` and hands the click to the cutscene runtime, which is the only
  // thing that can end a timeline (CUT-001).
  const hud =
    deps.hudSurface === undefined
      ? null
      : mountHud({
          surface: deps.hudSurface,
          bus,
          warn: (message) => messages.push(message),
          // CUT-001: the HUD's skip button ends the cutscene that opened the panel — the runtime
          // decides whether anything is playing; the HUD never learns what a timeline is.
          onSkipRequest: (): void => cutscene.skip(),
        });
  record(
    "ui-initialised",
    hud === null
      ? "no hud surface supplied; HUD not mounted"
      : "HUD mounted (heat, score, popups, prompt, subtitle, pause panel, skip)",
  );

  // 4. Save (07:131 step 4, D-705): the adapter reads the envelope before the renderer
  // is built, because the envelope carries `settings.showDebugOverlay` and a quality
  // preference. This replaces CORE-001a's "no save adapter yet" placeholder stage.
  let envelope: SaveEnvelope | null = null;
  try {
    envelope = await save.load();
  } catch (cause) {
    // `LocalSaveStore` already turns every storage failure it can see into `null` plus a
    // recorded status, and 07 "Error handling" forbids a save problem from aborting the
    // boot. A throw escaping the adapter is therefore unexpected: report it and continue
    // from defaults rather than let it reach `main.ts`'s fatal screen.
    messages.push(`save: unexpected load failure — ${String(cause)}`);
  }
  record("save-loaded", describeSaveLoad(envelope, saveStore.status()));

  // CORE-003: from this line on, the debug panel's visibility is boot's. The rule 07:131 step 4 pins — and what
  // {@link resolveShowDebugOverlay} exists to express — is that the *saved* setting wins in both directions:
  // `?debug=` decides a first run only, so a player who switched the panel off gets a quiet game however the build
  // was served. The read is of the envelope the stage above just loaded, never of `debugRoot.hidden`, so a host
  // that mounted the panel differently (a test, a hot reload, `main.ts`'s pre-boot placeholder) cannot decide the
  // game's state by accident. `main.ts` keeps the panel hidden until here, which is also why the toggle has to
  // mirror the flag into the DOM rather than trust an element it already owns.
  let showDebugOverlay = resolveShowDebugOverlay(
    save.current().settings.showDebugOverlay,
    deps.showDebugDefault ?? true,
  );
  deps.debugRoot.hidden = !showDebugOverlay;
  /**
   * CORE-003: flip the panel, mirror it into the DOM, and record it. One physical Backquote press calls this once
   * — the adapter's `#seenDown` latch (`packages/input/src/keyboard-mouse.ts`) keeps browser auto-repeat out of
   * `pressed()`, and the call site below sits before `beginTick()` for the reason documented there. The write
   * reason is the audit trail the packet names: this is a shell action, not simulation state, so it goes through
   * the save adapter and not through a `config.debug` event (D-708 keeps `game.core` as the sim's logger).
   */
  const toggleDebugOverlay = (): void => {
    showDebugOverlay = !showDebugOverlay;
    deps.debugRoot.hidden = !showDebugOverlay;
    save.updateSettings({ showDebugOverlay }, "debug.toggle");
  };

  // 5. Audio user-gesture gate (AUD-001, 07:131 step 2's "audio unlock"). The adapter is constructed inert:
  //    `AudioAdapter` reads no browser global until `unlock()` asks it to, so the composition root builds the real
  //    `IAudio` here even in a `node` process, and there is still nothing for a browser to complain about before a
  //    gesture. The listeners belong to the shell because the gate is a *user* event, not an engine concern, and the
  //    words belong here because the gate stays silent until a gesture answers it — so this stage prints exactly one
  //    line whether or not the host has anything to listen on.
  const audio: IAudio = deps.audio ?? new AudioAdapter();
  const audioGate = attachAudioGestureGate(audio, {
    ...(deps.audioGestureHost === undefined ? {} : { host: deps.audioGestureHost }),
    // D8: the post-gesture line is a `messages.push`, not `record()` — `record()` also rewinds `reached`, which a
    // post-boot event has no business doing (the same reason `boot()` prints the camera-framing note by hand).
    report: (line: string): void => {
      messages.push(line);
    },
  });
  record(
    "audio-gate",
    audioGate.attached.length === 0
      ? `${audio.status().contextState} — no host to listen on, so ${AUDIO_PACKAGE} was never asked for a context`
      : `${audio.status().contextState}, awaiting gesture — listening for ${audioGate.attached.join(", ")}`,
  );

  // AUD-002 (**D-760** / **ALIVE-8**): the one director for the two synthesised beds. It is a game-core system on a
  // *declared* port (**DEV-3**) — `packages/**` may not import `@rbr2/audio` — so the composition root is the only
  // place the two meet: `bus` for the four events, the adapter for the beds. `isMusicBedControls` is the probe that
  // answers whether the `IAudio` in hand can run beds at all; a `MockAudio` host (`?audio=mock`, and the node test
  // project's doubles) has none, and every music path below goes inert instead of throwing (AUD-001 D5). Nothing is
  // started here: the gate above has not opened yet, and this row's exit gate is "nothing is scheduled before the
  // gesture".
  const musicBeds = isMusicBedControls(audio) ? audio : null;
  const musicDirector = createMusicDirector({
    bus,
    ...(musicBeds === null ? {} : { beds: musicBeds }),
    // A port that throws is a degradation, and it is said *once*: the pump below runs every frame, so a `beds`
    // implementation that throws forever would bury the boot report the way PLY-004's movement notes would have.
    logger: {
      warn: (message?: unknown): void =>
        reportDegradation(`port-threw:${String(message)}`, `music: ${String(message)}`),
    },
  });
  /** Whether the frame path has got the beds up — the "starts once … never twice" half of deliverable 7. */
  let musicRequested = false;
  /** Whether the `music:` boot-report line has been pushed. One-shot, like every other line of the report. */
  let musicReported = false;

  /**
   * The frame's music work: bring the beds up once the graph is *running*, report that once, then advance their
   * lookahead.
   *
   * Three rules give it this shape.
   *
   *  - **Not before the gesture.** `unlock()` can resolve with a context the browser still hands back `suspended`, and
   *    a bed started into one places its first bar on a clock that never arrives — so this waits on
   *    {@link IAudio.status}'s `contextState === "running"` rather than on the gate's promise. (`tickMusic` refuses a
   *    suspended context too; the wait is so the *report* cannot lie.)
   *  - **Not twice.** The latch is what lets this run every frame; the director's own `start()` is idempotent behind it.
   *  - **One pump per rendered frame**, on the context clock the adapter reads for itself. Its consequence — a stopped
   *    render loop starves the beds' one-bar lookahead, so the score goes quiet on tab-blur — is **N-4**, flagged in
   *    the packet rather than papered over with the `setTimeout` that would also make this untestable.
   *
   * The status read is per frame until the first "playing" (the same `status()`-per-frame cost `audio:` already pays in
   * `renderOverlay`), and it stops once the line exists: a bed that never comes up must not allocate forever either.
   */
  const pumpMusic = (): void => {
    if (musicBeds === null) return;
    if (!musicRequested && audio.status().contextState === "running") {
      musicRequested = musicDirector.start();
    }
    if (!musicReported) {
      const status = musicBeds.musicStatus();
      if (status.playing) {
        musicReported = true;
        // **DEV-4**: a line of its own, one frame after `audio-setup.ts` writes `audio-gate: running @ …` from inside
        // its own unlock callback. That file is not this row's to edit; the report carries both facts.
        messages.push(musicFact(status));
      }
    }
    musicBeds.tickMusic();
  };

  // 6. Init renderer (WebGPU -> WebGL2) and content.
  //
  // `detectRenderer` answers which backend the GPU allows; the quality tier is decided here,
  // because the envelope loaded at step 4 may hold a preference and `?quality=` outranks both
  // (boot-quality.ts). `?quality=low` used to ride into detection as `forceQualityTier`, a
  // field whose only effect was to override the tier — routing that decision here is why
  // ./capability no longer needs it, not a change in what the flag does.
  const detected = await detectRenderer({
    ...(deps.forceBackend ? { forceBackend: deps.forceBackend } : {}),
    ...(deps.capabilityProbe ? { probe: deps.capabilityProbe } : {}),
  });
  const requestedTier = deps.requestedQualityTier ?? (deps.reducedQuality === true ? "low" : undefined);
  const savedTier = envelope?.settings.qualityTier;
  const quality = resolveQualityTier({
    ...(requestedTier !== undefined ? { urlTier: requestedTier } : {}),
    ...(savedTier !== undefined ? { savedTier } : {}),
    urlAuto: deps.qualityAuto === true,
    detected: detected.qualityTier,
  });
  if (requestedTier !== undefined && savedTier !== requestedTier) {
    // A `?quality=` flag means "run at this tier", and the next boot should not need the flag
    // to still mean that. `updateSettings` only marks the envelope dirty; the write happens on
    // the normal autosave/flush path, like every other setting.
    save.updateSettings({ qualityTier: requestedTier }, "boot.quality.flag");
  }
  // The framing the rig comes up in (RNDR-004, D-726), decided next to the tier because both are "what the
  // player asked for, remembered": `?cam=` outranks `settings.cameraPreset` outranks the shipped
  // `over_shoulder`. It is handed to the adapter at construction — see `createRenderer` below — because it
  // is the state the camera exists in, not a command sent later; a preset applied after the first frame
  // would visibly jump, which is what the packet's "initial framing must not be overwritten by the first
  // frame's full-state write" acceptance line is about.
  const savedPresetId = savedCameraPreset(envelope?.settings);
  const cameraFraming = resolveCameraFraming({
    ...(deps.requestedCameraFraming !== undefined ? { urlFraming: deps.requestedCameraFraming } : {}),
    ...(savedPresetId !== undefined ? { savedPresetId } : {}),
  });
  // A plain report line rather than `record(...)`: `BootStage` is a closed union in `@rbr2/shared` and has
  // no camera stage, and `record` also *rewinds* `reached`, which a framing note has no business doing.
  // Requesting a `camera-framing` stage is a context change request (see the PR), not a unilateral edit.
  messages.push(`camera-framing: ${describeCameraFraming(cameraFraming)}`);
  // The tier the game actually runs at travels inside the capability, because that is the
  // object `createThreeRenderer` reads it from; the `qualityTier` init option states the same
  // value again so the two paths cannot drift apart unnoticed.
  let capability: RendererCapability = { ...detected, qualityTier: quality.qualityTier };

  /**
   * The renderer currently mounted. It changes mid-session only through
   * {@link recoverFromDeviceLoss}, which is why every reader goes through this binding (and
   * `GameHandle.renderer` is a getter) instead of capturing a local copy.
   */
  let renderer: IRenderer;
  /** True once `GameHandle.dispose` has run; an in-flight rebuild must not mount after it. */
  let disposed = false;
  /** True while a replacement backend is being built; the frame pump holds still. */
  let recovering = false;
  /** The last surface `GameHandle.resize` was given, so a rebuild comes up at the right size. */
  let lastSurface = { width: 0, height: 0, dpr: 1 };
  // WRLD-002: the content pack decides what the world is; the hallway stub survives only as the
  // labelled fallback for a pack that carries no usable zone. The counts on the line are of the
  // records handed in; `propPlan` is what the renderer actually gets, and the difference between
  // the two is reported (below, and on the boot log) rather than quietly defaulted.
  const contentZones = deps.contentZones ?? [];
  const contentProps = deps.contentProps ?? [];
  const contentCharacters = deps.contentCharacters ?? [];
  /**
   * PRNK-002: the prank records the pack ships, parsed at the door the way cutscene records are.
   * `parsePrankDefinition` throws on a malformed record (it is a validating parser, not a result object), and a
   * bad prank must not stop the sim coming up — each rejected record is reported and dropped (D-730, the same
   * clause `parseCutsceneTimeline`'s caller applies above). Parsing happens here rather than where the executor
   * is built so the count can ride the content line, which is the only place this boot reports what a pack held.
   */
  const contentPranks = deps.contentPranks ?? [];
  const prankDefinitions = loadShippedPrankDefinitions(contentPranks, (message) => messages.push(message));
  const zoneIds = packZoneIds(contentZones);
  const usingFallback = zoneIds.length === 0;
  // WRLD-004: the same records also draw the zones themselves. `zonePropSourceFromRecords` buckets them by
  // `zoneId` and becomes the adapter's `zoneStubFor`, so a zone's walls, lockers and doors come from the
  // pack instead of from one grey box per record in `mountRenderer`'s loop. The hand-written hallway is
  // offered only on the labelled fallback boot: with a pack loaded, a zone the pack says nothing about is a
  // content fault the adapter should warn about, not a corridor to paper over it with (**D8**). One builder
  // is made per mount — see `newPropStubSource` — because zone geometry belongs to the adapter that built it.
  const newPropStubSource = (): ZonePropStubBuilder =>
    zonePropSourceFromRecords(contentProps, {
      warn: (message) => messages.push(`prop-geometry: ${message}`),
      ...(usingFallback ? { fallbackFor: hallwayFallbackStub } : {}),
    });
  // The split (WRLD-004 **D7**): a prop is drawn either by the zone that owns its `zoneId` or by the global
  // box path, never both. The set comes off the records themselves (`propZoneIds`), so the two halves of the
  // decision cannot drift apart when Content ships a third zone. `planPropEntities` keeps the zone-fed boxes
  // in `zoneOwned` so the reported total still adds up to the records handed in.
  const propStubSource = newPropStubSource();
  const propZoneFedZones = new Set(propStubSource.source.propZoneIds);
  const propPlan = planPropEntities(contentProps, propZoneFedZones);
  // PLY-005: the same records also decide who is on screen. `playerAssetId` is the `char.*` id of the one
  // record the pack marks `playerCharacter`, `placedNpcs` is one static entity per record carrying a
  // `placement` — both read off `contentCharacters`, neither naming a character (decision P5-1). A rebuild
  // re-mounts through `mountRenderer`, which is where `placedNpcs` is sent.
  const playerAssetId = playerCharacterAssetId(contentCharacters);
  const placedNpcs = placedCharacterEntities(contentCharacters);
  if (contentCharacters.length > 0 && playerAssetId === null) {
    // The pack has characters and none of them claims to be the player. Nothing here promotes a record to
    // fill the gap — the player keeps the capsule, which is D-735's fallback rather than a guess — and the
    // line is what makes the content fault visible in `?debug=1` (D-723).
    messages.push(
      "character-binding: no character record in the pack sets playerCharacter — " +
        "the player draws as its physics capsule",
    );
  }
  /**
   * VIS-001: what the character asset source has proved about a `char.*` body's bytes.
   *
   * The shell has to decide, before it hands the renderer an entity, whether a character is drawn as its glTF
   * body or as the labelled capsule. `@rbr2/render-three` already answers that question for itself once a load
   * fails — `gltf-character.ts` resolves `null` for "this tree does not carry the asset" and rejects for "the
   * deployment is broken" — but it answers *after* the entity exists, and gate 4's report has to be on the panel
   * from the first frame. So the shell asks the same source the renderer is handed, once per bound body, and
   * reads the answer three ways:
   *
   * - resolved non-null → `served`: draw the glTF, which is what the renderer would have built anyway;
   * - resolved `null` → `absent`: draw the labelled capsule and report it (gate 4's "asset not served");
   * - rejected or threw → `unknown`: keep the glTF. A node test, an offline dev server or a 500 is not evidence
   *   that the asset is missing, and defaulting to a placeholder on an unanswered question is how "the .glb is
   *   served but the entity is a capsule" happens by accident. The renderer's own load then either succeeds or
   *   lands in `characterVisualReport`'s named fallbacks, which `reportCharacterVisualFallbacks` below reports.
   *
   * Two bodies are asked — the player's and the boot zone's authority's — never the crowd (they wear
   * `crowd.*`/`char.*` bodies the shell does not choose) and never unplaced cast. The asks are fired at boot and
   * never re-tried; on the served page they are the same two urls the renderer asks for, and because the source
   * is built here and passed to the adapter, its own cache means one GET per url rather than two. A verdict that
   * arrives late only swaps one capsule shape for another on the next frame, which is why nothing waits for one.
   */
  const characterAssetSource = deps.characterAssetSource ?? defaultCharacterAssetSource();
  const characterAssetVerdicts = new Map<string, "served" | "absent" | "unknown">();
  const probeCharacterAsset = (assetId: string): void => {
    if (characterAssetVerdicts.has(assetId)) return;
    characterAssetVerdicts.set(assetId, "unknown");
    let probe: Promise<unknown>;
    try {
      probe = characterAssetSource.fetchCharacter(assetId);
    } catch {
      return; // a source that throws on being asked keeps the body on the glTF route
    }
    probe.then(
      (bundle) => {
        characterAssetVerdicts.set(assetId, bundle === null ? "absent" : "served");
      },
      () => {
        characterAssetVerdicts.set(assetId, "unknown");
      },
    );
  };
  /** False only on the one answer that means "draw the placeholder": the source looked, and it is not there. */
  const characterAssetIsServed = (assetId: string): boolean =>
    characterAssetVerdicts.get(assetId) !== "absent";
  if (playerAssetId !== null) probeCharacterAsset(playerAssetId);
  // The reported total counts both halves: a prop drawn by its own zone is as placed as a prop drawn by the
  // global box path. `propsPlaced === contentProps.length - propPlan.unusable.length` is the identity the
  // smoke test asserts (test/boot-content.test.ts), and this is the line that keeps it honest.
  const propsPlaced = propPlan.entities.length + propPlan.zoneOwned.length;
  // WRLD-001 (D-723, D-734): which of those props become fixed collider bodies, planned next to the
  // render planning so both readings of the same pack are decided and reported on one stage.
  // A blockable record without `bounds` is a throw — `content:validate` owns that case (D-724) — but
  // arriving here with one must not be a fatal boot: the game comes up with no prop colliders and
  // says why, the way an unparseable cutscene record is dropped rather than killing the sim.
  let propColliders: PropColliderPlan;
  try {
    propColliders = collidersFromPropRecords(contentProps);
  } catch (cause) {
    propColliders = { colliders: [], skipped: [] };
    messages.push(
      `prop-colliders: no bodies created — ${cause instanceof Error ? cause.message : String(cause)}; ` +
        "this pack should have been refused by content:validate (D-724)",
    );
  }
  // WRLD-006 (**D-769**): which zone the game comes up in, decided by the resolver rather than by
  // `bootActiveZones`'s `saved ?? pack[0]`, so the save, the manifest, the pack's `fresh_session` spawn and
  // pack order each get a turn in a stated order and every rejection reaches the boot report. No
  // `manifestBootZoneId` is passed: `@rbr2/content` exports no manifest record to read `bootZoneId` from, so
  // the manifest branch prints `(manifest: not reachable)` until **CR-6-1** feeds it — see `./boot-zone`.
  const bootZone = resolveBootZone({
    savedZoneId: save.current().progress.currentZoneId,
    zoneIds,
    zoneRecords: contentZones,
  });
  // A report note, not a `BootStage` — the same call `camera-framing:` made above, for the same reason:
  // `BootStage` is a closed union in `@rbr2/shared` and `record` rewinds `reached`.
  messages.push(`boot-zone: ${describeBootZone(bootZone)}`);
  // `null` is "the pack answered nothing" — the labelled fallback boot — and stays out of the seam rather
  // than becoming an id here: `bootActiveZones` owns the hallway default on that path.
  const bootZones = bootActiveZones(contentZones, bootZone.zoneId ?? undefined);
  const contentSegment = usingFallback
    ? "content: FALLBACK stub"
    : `content: zones ${zoneIds.length} / props ${contentProps.length} / chars ${contentCharacters.length}` +
      ` / pranks ${prankDefinitions.length}` +
      (propPlan.unusable.length > 0 ? ` · ${propPlan.unusable.length} props unplaceable` : "");

  const showRendererNotice = (text: string): void => {
    if (deps.rendererNoticeRoot === undefined) return;
    deps.rendererNoticeRoot.textContent = text;
    deps.rendererNoticeRoot.hidden = false;
  };

  const createRenderer =
    deps.createRenderer ??
    ((cap: RendererCapability, propSource: ZonePropStubBuilder): IRenderer =>
      createRendererAdapter(cap, deps.backendLoaders, {
        ...(deps.rendererWarn !== undefined ? { warn: deps.rendererWarn } : {}),
        // RNDR-004: the rig comes up framed, and it is the rig that owns the framing from the first claim
        // onwards. Passing the framing here — rather than letting the first `update()` set it — is what
        // removes `apps/web`'s copy of the camera numbers.
        initialCameraFraming: cameraFraming,
        ...(deps.cameraAuthority !== undefined ? { cameraAuthority: deps.cameraAuthority } : {}),
        // WRLD-004: the zones draw themselves from the pack. `propGeometrySource` is not a second opinion
        // on the same data — it is what lets the adapter stream a zone's geometry in with the zone — so both
        // seams are passed together, from one builder, or the two would disagree mid-stream.
        zonePropStubBuilder: propSource,
        // RNDR-005: a caller-supplied source is a test wanting a success path or a named fallback. VIS-001
        // moves the default from inside `createRendererAdapter` to `characterAssetSource` above, so the shell's
        // serve probe and the renderer's loader are the same object: one cache, one GET per url, and the verdict
        // the shell draws with is the verdict the renderer reaches. Same factory, same base url, same D-736 source.
        characterAssetSource,
      }));

  /**
   * The zone prop geometry each mounted adapter owns, so its teardown frees its batches.
   *
   * Keyed weakly: an entry dies with the adapter it belongs to. Boot owns both lifetimes (it builds the
   * builder and it disposes the adapter), so leaving a source undisposed would keep a built zone root alive
   * past the renderer that mounted it — which is exactly the state a D-714 rebuild must not inherit.
   */
  const propStubSources = new WeakMap<IRenderer, ZonePropStubBuilder>();

  /** Build one renderer from `mounted`, bring it up on the canvas, and populate its zones. */
  const mountRenderer = async (mounted: RendererCapability): Promise<IRenderer> => {
    // One builder per mount: the geometry it builds is freed with the adapter that built it.
    const propSource = newPropStubSource();
    const instance = createRenderer(mounted, propSource);
    propStubSources.set(instance, propSource);
    await instance.init(deps.canvas, {
      qualityTier: mounted.qualityTier,
      // Selection is the composition root's job, so the decided backend is pinned rather than
      // left to the adapter's own detection. If a substituted `createRenderer` returns
      // something else, the identity check below is what catches it.
      forceBackend: mounted.backend,
      onStatus: (message: string) => messages.push(`renderer: ${message}`),
    });
    if (instance.backend !== mounted.backend || instance.qualityTier !== mounted.qualityTier) {
      // Nothing else will dispose it: this instance was never assigned to `renderer`, so neither
      // `recoverFromDeviceLoss` nor `GameHandle.dispose` can reach it, and a context that stays
      // behind a rejected boot is a leak with a GPU resource in it. Its zone geometry goes the same way.
      instance.dispose();
      propStubSources.get(instance)?.source.dispose();
      throw new Error(
        `renderer identity mismatch: boot decided ${debugOverlayIdentity(mounted.backend, mounted.qualityTier)}, ` +
          `the mounted adapter reports ${debugOverlayIdentity(instance.backend, instance.qualityTier)}`,
      );
    }
    // Re-apply the surface before the first frame: a rebuilt renderer must come up at the size
    // the window already is, or the swap announces itself as a stretched frame.
    if (lastSurface.width > 0 && lastSurface.height > 0) {
      instance.resize(lastSurface.width, lastSurface.height, lastSurface.dpr);
    }
    await instance.setActiveZones(bootZones);
    // One render entity per prop the zones do not draw themselves (WRLD-002, split by WRLD-004 **D7**).
    // These are the records' own AABBs as boxes, not prop geometry: `semanticTag`-driven colliders are
    // WRLD-001's, and `propPlan.zoneOwned` — the records whose geometry the zone root now builds — never
    // reaches this loop. Doing it here rather than in the adapter keeps the content→entity mapping in the
    // composition root, where a test can see it (see `test/boot-content.test.ts`).
    for (const entity of propPlan.entities) {
      instance.createOrUpdateEntity(entity);
    }
    // PLY-005: one static render entity per character record that carries a `placement`. These go through
    // `IRenderer` and nothing else — no body, no capsule (decision P5-5) — so a placed NPC cannot move the
    // overlay's `bodies` count or its prop-collider segment. This is also the rebuild path: a device-loss
    // mount re-reads the same records rather than the previous adapter's scene graph.
    for (const entity of placedNpcs) {
      instance.createOrUpdateEntity(entity);
    }
    instance.onDeviceLost?.(() => {
      void recoverFromDeviceLoss(instance, mounted);
    });
    return instance;
  };
  /**
   * D-714: "GPU device lost -> WebGPU to WebGL2 fallback within one frame, no restart".
   *
   * "Within one frame" cannot be met literally — the replacement backend arrives by promise —
   * so what is guaranteed here is the part that matters: the swap needs no reload and no user
   * action. While the replacement is being built the loop keeps ticking physics and the panel
   * keeps counting; only the renderer calls hold, because pushing a frame at a lost device is
   * how a recovery turns into an exception on every following frame.
   */
  const recoverFromDeviceLoss = async (lost: IRenderer, mounted: RendererCapability): Promise<void> => {
    // A late event from an adapter this boot already replaced must not start a second rebuild.
    if (recovering || renderer !== lost) return;
    recovering = true;
    const replacement = recoveryCapability(mounted, mounted.backend);
    try {
      const next = await mountRenderer(replacement);
      if (disposed) {
        // The game was torn down while this build was in flight: the loop is gone and `renderer`
        // was disposed with it, so nothing can mount this one. A GPU context nobody owns is one the
        // page cannot get back, so it is released here instead of being handed to a dead handle.
        next.dispose();
        propStubSources.get(next)?.source.dispose();
        return;
      }
      renderer = next;
      capability = replacement;
      // CUT-002: a parked camera did not survive the adapter — the new rig booted on the player's preset and
      // the park believes its claim is already in force. Forgetting the claim, rather than the whole bracket,
      // is what makes the next frame re-send `setPreset` for a shot still playing, while a shot that already
      // went back keeps its "nothing to undo" answer (apps/web/src/cutscene-camera-park.ts).
      cutsceneCameraPark.refresh();
      // The contract's event (packages/shared/src/events.ts): the notice below is for a
      // player, systems that need to react to a lost device subscribe to this.
      bus.emit("renderer.deviceLost", { backend: mounted.backend });
      messages.push(
        `renderer-detected: ${debugOverlayIdentity(next.backend, next.qualityTier)} — ${replacement.reason}`,
      );
      showRendererNotice(
        `GPU device lost on ${mounted.backend}; the frame was rebuilt on ${next.backend} without a restart (D-714).`,
      );
      // Only after the replacement is live: disposing the loser while it is still mounted
      // would turn the next frame into a RendererDisposedError. Its zone geometry goes with it —
      // the replacement mounted its own (see `mountRenderer`), so nothing still holds the old roots.
      lost.dispose();
      propStubSources.get(lost)?.source.dispose();
    } catch (cause) {
      const detail = cause instanceof Error ? cause.message : String(cause);
      messages.push(
        `renderer: ${mounted.backend} device lost and the ${replacement.backend} rebuild failed — ${detail}`,
      );
      showRendererNotice(
        `GPU device lost on ${mounted.backend} and the rebuild on ${replacement.backend} failed (${detail}). ` +
          "The frame is stopped; the game is not running.",
      );
      // The honest end state: nothing can be drawn and nothing can replace it, so the pump
      // stops rather than spin on a dead device. 07:399's "do not pretend the game is
      // running" applies mid-session too.
      loop?.stop();
      loop = null;
    } finally {
      recovering = false;
    }
  };

  renderer = await mountRenderer(capability);
  // One identity function for the boot log and the overlay (game-core owns it as of
  // CORE-001), so the two surfaces can no longer print different answers. The reason quoted is
  // detection's, not the mounted capability's, so a post-loss report still says what the
  // machine was capable of when the boot began.
  record(
    "renderer-detected",
    `${debugOverlayIdentity(capability.backend, capability.qualityTier)} — ${detected.reason}`,
  );
  // WRLD-002: what actually reached the renderer, and which zone list it came from. Naming the
  // zones is what makes a hallway-vs-save mismatch visible (renderer-setup.ts); naming the props
  // the shell could not place is what keeps a bad content record from being a missing box nobody
  // can explain. Pre-WRLD-002 this line claimed the content package was not loaded at all.
  record(
    "content-loaded",
    usingFallback
      ? `FALLBACK: ${bootZones.map((zone) => zone.zoneId).join(", ")} + player capsule — the content pack supplied no usable zone, so this is the pre-WRLD-002 stub path`
      : `${bootZones.map((zone) => zone.zoneId).join(", ")} + player capsule; content pack: ${zoneIds.length} zones, ${propsPlaced}/${contentProps.length} props placed` +
        // WRLD-004 **D7**: the global/zone split is shown rather than folded into one number, so whoever
        // reads the overlay can tell "the zone draws two props" from "two grey boxes were rendered".
        (propZoneFedZones.size > 0
          ? ` (${propPlan.entities.length} global + ${propPlan.zoneOwned.length} zone)`
          : "") +
        `, ${contentCharacters.length} characters` +
        (propPlan.unusable.length > 0 ? `; unplaced: ${propPlan.unusable.join(", ")}` : ""),
  );

  // 7. Load physics WASM and create the world (07:135). Eager rather than lazy:
  // physics is not optional, so a world that cannot be built is a fatal boot, not a
  // degraded one (GRND-001 notes; the 07:399 screen is rendered by main.ts).
  const physics = (deps.createPhysics ?? defaultPhysicsBinding)();
  try {
    await physics.world.init({
      gravity: DEFAULT_GRAVITY,
      fixedStepHz: DEFAULT_FIXED_STEP_HZ,
      // WASM strategy, recorded per GRND-001: `@dimforge/rapier3d-compat` embeds the
      // module as base64 inside its ESM bundle, so the boot shell never fetches a
      // separate `.wasm` for Vite's asset pipeline or a CDN base path to get wrong.
      wasmSource: "bundled",
    });
  } catch (cause) {
    record("physics-loaded", `${physics.backend}: WASM load failed — ${String(cause)}`);
    throw new PhysicsStartupError(physics.backend, cause);
  }

  physics.world.createCharacter(PLAYER_ENTITY_ID, PLAYER_CHARACTER);
  // WRLD-001: the blocking props become fixed bodies here — after the world exists, before the
  // status line below reads its count and before the loop takes a tick. Reading `bodies` *after* the
  // install is what turns the overlay number into evidence that content reached physics.
  installPropColliders(physics.world, propColliders);
  const physicsStatus = physics.world.status();
  record(
    "physics-loaded",
    `${physics.backend} · bodies ${physicsStatus.bodyCount} · ${physicsStatus.stepHz} Hz`,
  );
  if (contentProps.length > 0) {
    messages.push(
      `prop-colliders: ${String(propColliders.colliders.length)} of ${String(contentProps.length)} props ` +
        `are fixed bodies, ${String(propColliders.skipped.length)} tagged non-blocking (D-723)`,
    );
  }

  // PLY-008 (**D-770**): the boot zone WRLD-006 resolved is where Roger actually starts. `createCharacter`
  // takes no authored transform — it puts the capsule at a standable origin — so the resolved zone's authored
  // `fresh_session` spawn is applied here: its `x`, `z` and `yawRadians` are canonical, its authored `y` is
  // ignored, and the capsule-centre `y` is derived from the floor under the spawn (the same `x, z` +
  // floor-derived `y` rule D-720 gives the camera, applied to the character). After the colliders, so the floor
  // the height was derived from is already in the world; before `loop.start()`, so no tick ran on the origin
  // pose. Once, not per tick: re-applying it would overwrite `movePlayer`'s own teleports — D-730's contact
  // rescue and D-745's egress block own the capsule from the first tick onwards.
  // The camera still comes up at D-720's fixed default azimuth; its yaw is **CR-6-2's**, unshipped.
  const spawnPlacement = spawnPlacementFor({
    zoneRecord: contentZones.find((zone) => zone.id === bootZone.zoneId),
    propRecords: contentProps,
    capsule: PLAYER_CAPSULE,
  });
  messages.push(`spawn: ${describeSpawnPlacement(spawnPlacement)}`);
  if (spawnPlacement.applied) {
    physics.world.setKinematicTarget(PLAYER_ENTITY_ID, spawnPlacement.transform);
  }

  // AMB-001 (D-904): the zone WRLD-006 resolved is also the room the player hears. `bootZones` is the same value
  // `setActiveZones` was handed at the zone step and the crowd/patrol blocks read, and `contentZones` is the same
  // record list the spawn lookup above used — so this names a zone and nothing else. Which room a zone's tags mean
  // is `@rbr2/audio`'s business (`packages/audio/src/music/zone-ambience.ts`), not the composition root's, and this
  // is the packet's one call site. Before `unlock()` on purpose: the adapter queues the bed and starts it at the
  // first gesture, so a suspended context stays silent (D-580) and no sound arrives before the player acts.
  const zoneAmbience = startActiveZoneAmbience(audio, bootZones, contentZones);
  messages.push(
    zoneAmbience === null
      ? "zone-ambience: none — this audio adapter exposes no zone bed"
      : `zone-ambience: ${zoneAmbience.name} (${zoneAmbience.recipeId}) — queued for the gesture gate`,
  );

  reached = "loop-started";

  // The two systems the loop ticks. Physics is the fixed-rate authority; heat decays on
  // simulated time inside the same tick (heat.ts, D-302 as this packet read it), which is
  // why neither of them may be driven from the render path.
  const physicsSystem: FixedLoopSystem = {
    name: "physics",
    tick: (deltaSeconds: number): void => {
      physics.world.step(deltaSeconds);
    },
  };

  // CUT-001: the cutscene runtime, built from whatever records the parser accepted — `main.ts`
  // hands it the shipped content pack through `deps` (07 'Cutscenes'). The manager subscribes to
  // the bus on construction, so a `cutscene.requested` from any source (a trigger, the debug
  // console, a test) arrives exactly once, and the manager's own emissions cannot re-enter.
  //
  // Records go through the parser one at a time, because `parseCutsceneTimeline` is all-or-nothing
  // and one bad timeline in the pack must not cost the player the run they are booting into. A
  // rejection is named on the debug overlay, which is where every other boot degradation lands.
  const cutsceneDefinitions: CutsceneDefinition[] = [];
  for (const record of deps.cutsceneDefinitions ?? []) {
    try {
      cutsceneDefinitions.push(...parseCutsceneTimeline(record));
    } catch (cause) {
      messages.push(`cutscene: dropped an unparseable record — ${String(cause)}`);
    }
  }
  // The card / fade / veil layer, mounted only where a host supplied all three nodes — the same arrangement
  // as `hud` below. A DOM-less boot keeps the timeline, the pause and the camera and has no screen to draw on.
  // Declared ahead of the manager because its `onStep` is the screen's only source of steps.
  const { cutsceneOverlay, cutsceneFade, inputVeil } = deps;
  const cutsceneScreen =
    cutsceneOverlay !== undefined && cutsceneFade !== undefined && inputVeil !== undefined
      ? createCutsceneScreen({ overlay: cutsceneOverlay, fade: cutsceneFade, veil: inputVeil })
      : null;
  // CUT-002: what the timeline currently has on screen. `onStep` is the manager's only report of a step and
  // the tracker is its only reader, so "what is showing right now" is never a second guess rebuilt from
  // `stepIndex` and a copied timeline (packages/cutscene/src/shot.ts).
  const cutsceneShots = createCutsceneShotTracker();
  // The watched store (03:200, D-119) is in force for story beats — `cutscene.class_bored` plays once — and
  // deliberately lifted for the one shipped beat that presents a *recurring* world state: every bust gets its
  // catch, not only the first bust of the session (packages/cutscene/src/watched.ts). Nothing reads the save
  // field here: `SaveEnvelope.watchedCutscenes` (07:342) is game-core's to read and write, and this
  // session-scoped store is what lets a save-backed one be passed in later without the manager moving (XWR-3).
  const watchedCutscenes = createReplayableCutsceneWatchedStore({ replayable: [PAUSE_CATCH] });
  const cutscene: CutsceneManager = createCutsceneManager({
    bus,
    definitions: cutsceneDefinitions,
    watched: watchedCutscenes,
    onStep: (info) => {
      cutsceneShots.onStep(info);
      // The screen reads the step itself (`panel`/`fadeOut`/`fadeIn`), not the tracker's summary of it, so
      // the card and the dim change on the frame the timeline asked for them — before the `sync` below.
      cutsceneScreen?.applyStep(info.step);
    },
    warn: (message) => messages.push(`cutscene: ${message}`),
  });
  // 03:204 / D-119: "cutscene triggers are contextual (BUSTED state entry, ...)". The BUSTED trigger is one
  // subscription and one request; the refusal rules stay the manager's (apps/web/src/cutscene-trigger.ts).
  const unsubscribeCutsceneTrigger = subscribeBustedCutsceneTrigger({ bus, manager: cutscene });
  /**
   * The rig's live wheel distance and drag angle, or `null`s where the adapter cannot report them.
   * `IRenderer.getCameraState` is optional by contract (D-731) — `movementCameraYaw` below reports a missing
   * read because yaw 0 silently breaks walking; here the same answer only costs the restore half its
   * precision, so `null` is the report.
   */
  const rigFraming = (): CutsceneRigFraming => {
    try {
      const state = renderer.getCameraState?.();
      if (state === undefined || state === null) return { distance: null, pitch: null };
      return {
        distance: Number.isFinite(state.distance) ? state.distance : null,
        pitch: Number.isFinite(state.pitch) ? state.pitch : null,
      };
    } catch {
      return { distance: null, pitch: null };
    }
  };
  // The camera park (apps/web/src/cutscene-camera-park.ts): `setCamera close` is one command, and boot
  // re-describes `playerCameraFraming(player, cameraFraming.presetId)` every frame, so without something
  // holding the claim the close-up would last exactly one frame.
  const cutsceneCameraPark = createCutsceneCameraPark({
    // Through the `renderer` binding and never a captured adapter: a D-714 rebuild swaps the rig underneath
    // this host mid-session (see the `refresh()` in recoverFromDeviceLoss).
    camera: {
      send: (command) => {
        renderer.sendCameraCommand(command);
      },
    },
    // The preset is boot's own record of what the player asked for (`?cam=` > saved > `over_shoulder`); the
    // rig's live preset would read back the cutscene's own claim. The numbers can only come from the rig.
    playerFraming: () => {
      const live = rigFraming();
      return { presetId: cameraFraming.presetId, distance: live.distance, pitch: live.pitch };
    },
    currentFraming: rigFraming,
    warn: (message) => messages.push(`cutscene: ${message}`),
  });

  /**
   * The camera yaw the player's wish direction is measured from — the D-731 read-back PLY-004 asks for.
   *
   * The renderer owns the camera (D-730), so the yaw is *read back* through the optional
   * {@link IRenderer.getCameraState} rather than kept a second time in boot or game-core; that member's own
   * note in `packages/shared/src/renderer.ts` records why it is optional and why a plain `CameraState`
   * answers rather than the render package's `CameraRigSnapshot`. It is read through the `renderer` binding
   * and never a captured local, because {@link recoverFromDeviceLoss} swaps the adapter mid-session.
   *
   * A renderer that cannot answer is reported, not quietly assumed. Falling back to yaw `0` is the lesser
   * failure — a `FixedLoopSystem` that throws is disabled by the loop, and a Roger who cannot walk at all
   * is worse than one whose basis is briefly the world's — but it must not be a *silent* one: at yaw `0` the
   * camera looks down -Z, which is also the world's forward, so camera-relative and world-relative movement
   * are indistinguishable and the fault would never show. Hence the message, and hence
   * `test/player-movement.test.ts` pinning a staged non-zero yaw as well as zero.
   *
   * In today's shipped build that answer starts at the yaw the rig booted with, and it stays there only until
   * the player says otherwise: since `PLY-003` the only *player-driven* caller of `sendCameraCommand` is the
   * gesture path in {@link createFixedRateLoop}, so nothing in `apps/web` can turn the camera out from under a
   * player who has not touched the mouse. CUT-002's camera park (`apps/web/src/cutscene-camera-park.ts`) is
   * the one other caller, and it brackets rather than takes over: it saves this yaw's framing and puts it back
   * when the shot ends. The basis is wired to the live rig state rather than to a frame counter, so it tracks
   * the camera exactly as the player swings it.
   */
  const movementCameraYaw = (): number => {
    try {
      const state = renderer.getCameraState?.();
      if (state !== undefined && state !== null && Number.isFinite(state.yaw)) return state.yaw;
      reportDegradation(
        "movement-camera-yaw",
        "movement: the renderer gave no camera state — the movement basis has fallen back to yaw 0 " +
          "(world-relative), so camera-relative walking is NOT working",
      );
    } catch (cause) {
      reportDegradation(
        "movement-camera-yaw",
        "movement: reading the camera state threw — the movement basis has fallen back to yaw 0 " +
          `(world-relative) — ${cause instanceof Error ? cause.message : String(cause)}`,
      );
    }
    return 0;
  };

  /**
   * PLY-002's grounded flag, if this world can answer for it — it decides `MovementIntent.airControl`,
   * which is the only reason this system cares about grounding at all.
   *
   * `characterGrounded` is a concrete-class accessor on `RapierPhysics`, deliberately not on `IPhysics`
   * (`packages/physics-rapier/src/rapier-physics.ts:396-421` — D-737's `wheelDelta` precedent), and the
   * composition root is the one place allowed to name an adapter. So the structural probe is here, and what
   * crosses into `game-core` is a plain thunk. A world with no such method (a substituted double) gets
   * `isGrounded` left off entirely, which game-core documents as "treat the player as grounded".
   */
  const groundedWorld = physics.world as Partial<{ characterGrounded: (id: EntityId) => boolean }>;
  const hasGroundedReader = typeof groundedWorld.characterGrounded === "function";
  const playerIsGrounded = (): boolean => {
    try {
      return groundedWorld.characterGrounded?.(PLAYER_ENTITY_ID) ?? true;
    } catch (cause) {
      // The accessor throws `NotImplementedError` for a body the character controller does not drive. The
      // player body is a character in every shipped path, so this is a substituted-world case, and full air
      // control is the milder wrong answer.
      reportDegradation(
        "movement-grounded",
        "movement: the world refused grounded state — treating the player as grounded, so air control is " +
          `full rather than none — ${cause instanceof Error ? cause.message : String(cause)}`,
      );
      return true;
    }
  };

  // PLY-004: player movement — WASD becomes a camera-relative `MovementIntent` and `jump` becomes a pressed
  // edge. It is built here rather than inside game-core's loop because it needs three adapters: the input
  // manager, the intent port, and the renderer's camera.
  const playerMovement = createPlayerMovementSystem({
    input,
    intentPort: physics.world,
    entityId: PLAYER_ENTITY_ID,
    cameraYaw: movementCameraYaw,
    ...(hasGroundedReader ? { isGrounded: playerIsGrounded } : {}),
  });

  // PRNK-002 (D-745, D-740): the executor that owns the five-stage state machine, the per-prop cooldowns and the
  // registry the pack's prank records were parsed into. Nothing in this block re-decides eligibility — the only
  // judgment boot makes is which of its own systems answers which port, and both packets keep their rules
  // (D-741's candidate gates, D-743's one-start-path refusals, D-744's `prank.effect` contract).
  //
  // What backs each port, and why that:
  // - `heat` is handed over unwrapped. The executor applies the cost itself on completion through the `prank.heat`
  //   contract (`executor.ts:342-346`) and `HeatSystem.addHeat` already ignores a zero delta (`heat.ts:212`), so a
  //   wrapper here would only add a second place to be wrong about the number.
  // - `score` is SCI-001's `ScoreSystem`, handed over unwrapped for the same reason heat is: the executor's port
  //   is `award(points, reason)` (`executor.ts:62-64`), the system's method carries that name, and an adapter here
  //   would be the second place to be wrong about the number. It accumulates and publishes the existing
  //   `score.awarded` payload that `packages/ui`'s score box already mirrors — no new event — and its `value()` is
  //   what the debug overlay's `score:` slot prints. PRNK-002's interim shell-side score bridge did this job
  //   until SCI-001 orphaned it (SD-6) and CLEAN-001 deleted it, so the shell now contributes no score code.
  // - `actorId` is the player's entity id: the executor documents the field as carried for a multi-actor future
  //   and never read by itself (`executor.ts:50-53`), so boot's answer is an identity, not a new contract.
  // - `isPaused` reads the same flag the loop's gate closes on, so cooldown timers cannot advance during a
  //   cutscene — the executor is registered behind that gate and runs no ticks then either, and this keeps the two
  //   answers from drifting apart if the gate's shape ever changes (`executor.ts:405-410`).
  // - `currentZoneId` reads the save envelope's zone, which is the only thing that makes a prank's `allowedZones`
  //   mean anything (D-724 keeps zone eligibility in the pack; leaving this port out leaves the field inert). It is
  //   the same value the debug overlay prints as `zone:` and the value `bootActiveZones` keys off; boot does not
  //   invent a position→zone index — see the zone-granularity note raised in the PR.
  /**
   * PRNK-003 / D-765: the monitor's route system, held as a mutable reference.
   *
   * The route system is built several hundred lines below — it needs the zone boot's reading of the pack — and the
   * fire alarm's heat gate, which the executor needs *at construction*, has to be able to ask where the monitor is
   * standing. Only play charges heat and play starts after `boot()` returns, so the reference is always filled by the
   * time it is read; declaring it here is more honest than moving the executor below the patrol.
   */
  let patrolSystem: PatrolRouteSystem | null = null;
  /**
   * PRNK-003 / D-765: what the prank executor is handed as its heat sink — the gate, not the system.
   *
   * The alarm's heat is the one charge in the game that has to be *seen* to count: pull it with the monitor's sight
   * cone on the alarm and the heat lands, pull it from outside the cone and it does not. The cooldown is consumed
   * either way, which is the executor's and `createHeatSystem`'s own doing — an unwitnessed charge is forwarded as
   * `addHeat(0, reason)`, and zero delta passes the cooldown check, arms the cooldown, and returns before touching
   * the exposure accumulator (`core/heat.ts`).
   *
   * Deliberately narrow: this wraps only what the executor is given. The debug lines, the test harness and the
   * handle's `heat` still hold the raw system, because those are not a player trying to get away with something.
   */
  /**
   * PRNK-003: where the alarm stands in *this* build — the placement on the prop record `boot()` was handed, or the
   * shipped pack's position when the record carries none. Both the gate's cone test and the ring's claim read this one
   * value: a gate judging the shipped hallway while the world holds somebody else's placement would be answering a
   * question about a corridor that is not on screen.
   */
  const fireAlarmAnchor = fireAlarmPositionFromProps(deps.contentProps);
  const fireAlarmHeat = createWitnessedHeatPort(heat, {
    alarmPosition: fireAlarmAnchor,
    // `live` is the whole answer to "is anybody patrolling": a zone that authored no route has no authority to
    // witness anything, and `snapshot()` of an inert system is a position parked at the origin, not a witness.
    monitorView: () => (patrolSystem !== null && patrolSystem.live ? patrolSystem.snapshot() : null),
    heatLevel: () => heat.level,
    report: (message) => reportDegradation(`fire-alarm-heat:${message}`, message),
  });
  const prankExecutor = createPrankExecutor({
    bus,
    heat: fireAlarmHeat,
    score,
    actorId: PLAYER_ENTITY_ID,
    isPaused: () => cutscene.simulationPaused,
    currentZoneId: () => save.current().progress.currentZoneId,
  });
  // One record per prank id is the content rule, and `register` is the gate: it throws a `RangeError` for a second
  // record carrying an id already registered (`executor.ts:333-341`); `parsePrankDefinition` has already thrown for
  // a record the grammar rejects (`definition.ts:331`). Either way a refusal is one reported line and one missing
  // prank — never a page that refuses to come up, which is the rule the cutscene, prop and collider records above
  // are held to (D-733). Parsing happens at the door, so a throw reaching this loop is a duplicate id that slipped
  // past `content:validate`. It is reported, not counted: a silently absent prank reads as an unregistered hook.
  let registeredPranks = 0;
  for (const definition of prankDefinitions) {
    try {
      prankExecutor.register(definition);
      registeredPranks += 1;
    } catch (cause) {
      messages.push(
        `prank-registry: ${definition.id} not registered — ${cause instanceof Error ? cause.message : String(cause)}`,
      );
    }
  }
  // INT-001's candidate list: the props the pack says are promptable, read off the content records rather than off
  // the renderer's entity list — eligibility is a fact about the record (D-745), and `toCandidate` in game-core
  // reads the position straight from the hook, not from a renderable's transform.
  const promptCandidates = promptCandidatesFromPropRecords(contentProps, (message) =>
    messages.push(`interaction: ${message}`),
  );
  /**
   * D-741(b)'s reach origin: the candidate side of the distance is the prop's ground point (the `anchor` `y` off
   * the record), so the player half has to be the capsule's ground point too. `physics.world.getTransform` is the
   * capsule's *centre* — the same read `onFrame` makes to re-describe the body — and `characterFeetY` is the one
   * centre→feet conversion `playerRenderEntity` already uses to draw that body from its feet, so the prompt's
   * reach, the drawn body and the collider floor all come from one conversion instead of three approximations.
   * The eye height is deliberately not it: a 2.5 m reach measured from the eye would prompt a locker the
   * player's feet are inside.
   *
   * `Number.isFinite` rather than a null compare: `IGetTransform.getTransform` is declared non-null
   * (`packages/shared/src/physics.ts:103`), and the doubles of it used in tests answer a body they never
   * registered with junk rather than with `undefined` — which has to read as "no pose" (the system reports
   * `blocked: no_pose`) rather than as a distance of NaN metres.
   */
  const playerPromptPosition = (): Vector3 | null => {
    const { position } = physics.world.getTransform(PLAYER_ENTITY_ID);
    if (!Number.isFinite(position.x) || !Number.isFinite(position.y) || !Number.isFinite(position.z)) {
      return null;
    }
    return { x: position.x, y: characterFeetY(position.y), z: position.z };
  };
  // The prompt system INT-001 shipped (D-742): the only publisher of `interaction.prompted`, and the only consumer
  // of the raw `interact` press. It is registered on the loop below rather than driven from a frame callback,
  // which is what its F-2 finding is about.
  const interactionPrompt = createInteractionPromptSystem({
    entityId: PLAYER_ENTITY_ID,
    bus,
    player: { position: playerPromptPosition },
    // D-741's character facing, off `PlayerMovementSystem.getFacingYaw()` — the same accessor `cutsceneCameraYaw`
    // reads and the rig's yaw command is built from. The camera yaw is the wrong answer for this gate and boot
    // holds that one too: mouse-look turns it while the wheel gesture is locked, so pointing the lens at a prop
    // would offer a prank the character is standing with their back to.
    facing: { facing: () => playerFacingFromYaw(playerMovement.getFacingYaw()) },
    interactables: () => promptCandidates,
    // D-745's hook gate, answered by the object that holds the registry: a prop whose `interactPrankId` is unset
    // or names a prank this build never registered is not a candidate at all (I-5: the prompt path holds no
    // refusal logic of its own).
    registry: prankRegistryFor(prankExecutor),
    input: interactInputPort(input),
    // The one start path (D-743). The system's `InteractionStartRequest` is already the executor's
    // `PrankStartRequest` (`{actorId, position, facing}`) — and its `prankId` arrives as a raw string, which is
    // where the executor's own `prank_not_registered` refusal enters the loop, since eligibility above was
    // answered by the registry and a race between the two is the executor's problem, not the shell's.
    startPrank: { start: (prankId, request) => prankExecutor.start(prankId, request) },
    warn: (message) => messages.push(`interaction: ${message}`),
  });
  messages.push(
    `pranks: ${registeredPranks} registered / ${promptCandidates.length} prompt candidates from ${contentProps.length} props`,
  );
  // D-744's pixels: the executor publishes `prank.effect {prankId, position, noisePriority}` when a running prank
  // reaches its effect stage, and the renderer has supported the cue kinds for four packets — nothing connected the
  // two until now. The rule the packet sets is that the shell uses the renderer's *existing* VFX ids, and
  // `prankEffectVfxCues` is the single place that decides which of a prank's `effectSteps` qualify, so there is one
  // list of ids in the build and it is the one `content:validate` checks against `prank.schema.json:145-149` — no
  // id is synthesised here. The definition is looked up by id rather than carried in the payload because D-744
  // settled the payload as three fields; boot's answer is to hold the registry, not to widen that contract.
  //
  // `renderer` is read inside the listener, never captured: `onDeviceLost` reassigns it, and a prank whose effect
  // lands after a GPU reset must draw through the adapter that is actually mounted (D-714) — the same reason the
  // camera commands below read the binding. A listener that throws would quarantine the whole `prank.effect`
  // channel (D-725) and take every later VFX with it, so each spawn is caught and reported. Released in `dispose`:
  // this is a bus subscription outliving one mount otherwise, the same reason `unsubscribeCutsceneTrigger` is.
  const reportPrankVfx = (message: string): void => {
    reportDegradation(`prank-vfx: ${message}`, message);
  };
  const unsubscribePrankEffect = bus.on("prank.effect", (payload) => {
    for (const cue of prankEffectVfxCues(prankExecutor.definition(payload.prankId), payload, reportPrankVfx)) {
      try {
        renderer.spawnVfx(cue);
      } catch (cause) {
        reportPrankVfx(
          `prank-vfx: could not spawn ${cue.vfxId} for ${payload.prankId} — ${cause instanceof Error ? cause.message : String(cause)}`,
        );
      }
    }
  });

  // BARK-001 (D-753): the same two beats, for the ear rather than the eye. The executor publishes no per-cue event,
  // so `prank.effect` is the only beat a prank's sounds have, and `prank.reacted` already carries the bark id as
  // `reaction`. `subscribePrankAudio` holds both subscriptions, the two record indexes and every skip rule (an id
  // with no record, a `vfx.*` step, a reaction that is a label rather than a line), so the id list stays in one
  // module the way `prankEffectVfxCues` keeps the VFX list in one module. Like the sink above it is a bus
  // subscription that outlives nothing but this mount, and it never throws out of a listener: a prank that cannot
  // make a sound is one line on the boot log, which is D-752's logged silence seen from the shell's side.
  // The lamp is render-side prop state on the alarm prop, not a VFX marker (D-764). `IRenderer` is Architecture-owned
  // and carries no lamp method (D-813: no shared-interface change without a CR), so this seam is probed structurally
  // the way `audio-mix-hud.ts` probes the audio adapter's looping API; a renderer without it says so once, on the boot
  // log, rather than making a debug toggle look like it is broken.
  let lampSeamReported = false;
  const fireAlarmLamp: FireAlarmLampPort = {
    setBlinking: (active: boolean): void => {
      const target = renderer as unknown as { setFireAlarmLamp?: (active: boolean) => void };
      if (typeof target.setFireAlarmLamp !== "function") {
        if (!lampSeamReported) {
          lampSeamReported = true;
          messages.push("fire-alarm: the mounted renderer exposes no `setFireAlarmLamp` — the lamp stays dark");
        }
        return;
      }
      target.setFireAlarmLamp(active);
    },
  };
  // PRNK-005 (docs/ws7/01_sequence.md:134-145): the alarm's one visible effect. The layer is `main.ts`'s element,
  // `prank-effect-flash.ts` decides what the named effect looks like, and *when* it is up belongs to the wiring
  // below — so the wash opens on the same `prank.effect` publish as the lamp and closes on the same game-time clock
  // as the bell, which is what keeps a 300 ms flash from expiring under a pause that is still holding the bell. No
  // element means no port and no wash: the alarm keeps its lamp, its bell and its heat gate, as it did before this
  // packet.
  const prankEffectFlash = deps.prankEffectRoot
    ? createPrankEffectFlashPort(deps.prankEffectRoot, {
        report: (message) => reportDegradation(`fire-alarm:${message}`, message),
      })
    : null;
  // PRNK-003 (D-764): the alarm itself — the lamp on the prop, the bell that rings for the authored ten seconds, and
  // the ring timer the heat gate's witness is keyed to. `subscribeFireAlarm` holds the `prank.effect` listener for
  // `prank.fire_alarm` (the completion event names no effect, so it cannot be the trigger) and the bell's voice;
  // `FireAlarmWiring` holds no clock of its own, so `onFrame` below pumps it with game time.
  const fireAlarm = subscribeFireAlarm({
    bus,
    audio,
    alarm: fireAlarmLamp,
    flash: prankEffectFlash,
    // The alarm's ground point — `fireAlarmAnchor`, the placement off this build's `prop.fire_alarm.basic` record and
    // the shipped pack's position when the record carries none. D-765's rule is a distance-and-cone test against
    // wherever the monitor's route actually goes, and the cone has to be drawn from where the box on the screen
    // actually stands; `fire-alarm-wiring.ts` holds the shipped number as the fallback, not as a second answer.
    alarmPosition: fireAlarmAnchor,
    report: (message) => reportDegradation(`fire-alarm:${message}`, message),
  });
  const unsubscribePrankAudio = subscribePrankAudio({
    bus,
    audio,
    definitions: prankExecutor,
    barks: deps.contentBarks ?? [],
    cues: deps.contentCues ?? [],
    report: (message) => reportDegradation(message, message),
    // PRNK-003: the bell sustains, so the dispatcher offers it here instead of playing a one-shot it will have to
    // restart every loop. `takeLoopingCue` claims only `cue.fire_bell_loop` — every other cue of every other prank
    // still plays the way it did before this packet — and returning false hands the cue back to `audio.playCue`.
    takeLoopingCue: (cue) => fireAlarm.takeLoopingCue(cue),
  });

  /**
   * CRWD-001: the crowd — D-749's arrival schedule and the route follower, fed entirely by content, driving
   * render-only entities.
   *
   * Fed by the zone boot actually activated: `bootZones` is what `setActiveZones` is handed, and its weight-1
   * entry is the zone the player is standing in. D-749 is one zone's crowd per zone and this packet's D1 is one
   * system instance, so a zone change mid-session does not re-seed the crowd (finding F-5) — a follow-up re-seeds
   * through `GameHandle.crowd`, which is why the handle carries the system at all.
   *
   * A zone that populates no `crowd` block, or populates a target count of zero, still gets a system: with
   * `targetCount: 0` it holds no members, the overlay says so rather than saying nothing (CRWD-004), and the wiring
   * is not a branch. Nothing here can invent a student — `crowdBlockForActiveZone` reads the record or returns
   * null, and the numbers that reach the sim are the ones `packages/content/json/zones/*.json` states. A malformed
   * block is inert rather than fatal, which is D-724's division of labour: `content:validate` refuses it, the shell
   * populates nobody.
   *
   * The id prefix is game-core's own rule (`crowdIdPrefixFor`), so `crowd.hallway_north_1.0` is minted where it is
   * minted and `apps/web` never builds a `crowd.*` string by hand (D-000-6) — and never a `char.*` one, because
   * six students share one character record (decision D2).
   */
  const crowdSource = crowdBlockForActiveZone(bootZones, contentZones);
  /** The zone the boot line names when the pack populates none — the boot zone, by boot's own decision. */
  const crowdZoneLabel =
    crowdSource?.zoneId ?? bootZones.find((zone) => zone.weight === 1)?.zoneId ?? DEFAULT_BOOT_ZONE_ID;
  /** The `char.*` ids the students may wear, in pack order, and the seed that deals them (CRWD-002 / CR-5-5). */
  const crowdBodyIds = crowdBodiesFor(contentCharacters);
  /** The head of that pool — the fallback for a member the sim gave no body to. */
  const crowdAssetId = crowdAssetIdFor(contentCharacters);
  /** D-761: the zone id hashed, so a reload is the same crowd and a renamed zone is a different one. */
  const crowdVariantSeed = crowdVariantSeedFor(crowdZoneLabel);
  const crowdHeightScaleRange = crowdHeightScaleRangeFor(contentCharacters);
  const crowdWindowSeconds = crowdSource?.block.arrivalWindowSeconds ?? null;
  // CRWD-003 (D-762): the two bodies contact is resolved between. The crowd's capsule is the pack's own `stance` —
  // `crowdStanceFor` is the repository's first reader of that field — scaled per member by the height the seed already
  // dealt it, which is what makes a short variant and a tall one stop an approach at different metres. The player's is
  // `PLAYER_CHARACTER`, the pair that actually built Rapier's body, because `characterFeetY` — the one centre→ground
  // conversion in this app — is welded to those same two numbers (decision D3): a capsule measured off `char.roger`
  // would put the sim's ground point somewhere the drawn body is not standing.
  //
  // The pose is read out of the physics world every tick, so a student stops against where Roger's body really is —
  // after the grounded controller's slope snap and step handling — rather than where his intent asked him to be (D1).
  // A non-finite read answers `null`, which the system reads as "no player to collide with" (D5): that is what keeps a
  // mock-world boot test walking its crowd untouched and no `bodyCount` gate moving. Nothing in this block creates a
  // collider — the crowd has no body in the Rapier world (D1), which is `test/crowd-boot-render.test.ts`'s gate 7.
  const crowdStance = crowdStanceFor(contentCharacters);
  const crowdPlayerSource: CrowdPlayerSource = {
    pose(): CrowdPlayerPose | null {
      const { position } = physics.world.getTransform(PLAYER_ENTITY_ID);
      if (!Number.isFinite(position.x) || !Number.isFinite(position.y) || !Number.isFinite(position.z)) {
        return null;
      }
      return {
        groundPoint: { x: position.x, y: characterFeetY(position.y), z: position.z },
        radiusMetres: PLAYER_CHARACTER.radius,
        halfHeightMetres: PLAYER_CHARACTER.halfHeight,
      };
    },
  };
  const crowd = createCrowdSystem({
    targetCount: crowdSource?.block.targetCount ?? 0,
    ...(crowdWindowSeconds === null ? {} : { arrivalWindowSeconds: crowdWindowSeconds }),
    priority: crowdSource?.block.priority ?? "normal",
    route: crowdSource?.block.routes ?? [],
    idPrefix: crowdIdPrefixFor(crowdZoneLabel),
    // CRWD-002 (D-761) — "lanes + three bodies + seed; twins are seed twice". The pool and the seed are all the
    // shell adds; the lane pattern, the dealing and the twin pairing are the system's, and reading them off the
    // pack is what lets Content add a fourth body without a code change. An empty pool is legal and means capsule
    // fallback, not no crowd: the crowd still walks, it just has no authored body to wear.
    variantPool: crowdBodyIds,
    variantSeed: crowdVariantSeed,
    // Content's `prefab.variation.heightScaleRange` when a crowd record authors one; the tuning default otherwise.
    ...(crowdHeightScaleRange === null ? {} : { heightScaleRange: crowdHeightScaleRange }),
    // Omitted rather than null, and game-core then sizes the members from `CROWD_STANCE_FALLBACK` — the shipped
    // student's own numbers, so a pack that authors no stance still gets a crowd of the bodies it draws.
    ...(crowdStance === null ? {} : { crowdStance }),
    // **D-762**'s other half: who the members get pushed out of. `onBump` is not wired *here* — the
    // listener is BARK-002's, attached by the block below once the crowd const exists (D-763's apology
    // line), and `CrowdSystem.onBump` (decision D8) on `GameHandle.crowd` is how it reaches in. The
    // number the overlay prints stays the system's own `snapshot().bumpCount`.
    player: crowdPlayerSource,
  });
  // Said once, on the stage that reads the pack, the way `character-binding:` reports a pack with no player:
  // D-723's rule is that what a pack holds is visible on the panel. An absent crowd is not a fault — plenty of
  // zones hold nobody — so that branch says "none authored" rather than warning. The numbers are the block's own,
  // not the system's, because the system filters an unusable route to inertness and the line has to say what the
  // pack asked for either way (finding F-1: the walk speed is not authored, so it is not on this line).
  messages.push(
    crowdSource === null
      ? `crowd: none authored for ${crowdZoneLabel} — no students populated`
      : `crowd: ${crowdSource.block.targetCount} in ${crowdSource.zoneId}` +
        ` over ${crowdWindowSeconds ?? "default"} s · priority ${crowdSource.block.priority}` +
        ` · route ${crowdSource.block.routes.length} waypoints` +
        // CRWD-002: the pool, not one id. Saying the whole list is the point — the line is the evidence that
        // Content's three bodies reached the shell, and the fallback text names the degradation (D-735).
        ` · bodies ${crowdBodyIds.length > 0 ? crowdBodyIds.join(", ") : "capsule fallback (no crowd-tagged character record)"}`,
  );

  /**
   * CRWD-004: whether the boot zone asked for a crowd at all.
   *
   * Held next to {@link crowdZoneLabel} rather than re-derived from `crowd.snapshot().target`, because the
   * snapshot's `0` means both "this zone authors no `crowd` block" and "this block asked for nobody", and the
   * live readout has to say which of the two the developer is looking at. The boot line above already separates
   * them from the pack's side; this is the same fact kept for the running crowd.
   */
  const crowdAuthored = crowdSource !== null;

  /**
   * How many `crowd.*` descriptors the last rendered frame handed the renderer.
   *
   * The shell's own answer to "is it drawing them?", and the only renderer-side number {@link writeCrowdCue} may
   * use — the entity list is counted where it is built, so the cue cannot be a restatement of the sim's count.
   * Written once per rendered frame from the same array the `createOrUpdateEntity` calls are made from, and
   * deliberately never reset: a frame that does not render (a D-714 device-lost hold) draws nothing new, so the
   * last thing genuinely drawn stays the honest reading until the next real frame replaces it.
   */
  let crowdDrawnCount: number | null = null;

  /**
   * The crowd facts every readout renders from — {@link crowdPresenceLine}'s single input, assembled from the
   * system's snapshot plus {@link crowdAuthored} and nothing else.
   *
   * One builder for the overlay segment, the DEV status row (through {@link GameHandle.debugCrowdStatus}) and the
   * presence chip, so the three cannot word the same state three ways.
   */
  const crowdPresenceFacts = (): CrowdPresenceFacts => {
    const snapshot = crowd.snapshot();
    return {
      authored: crowdAuthored,
      zoneId: crowdZoneLabel,
      live: snapshot.live,
      target: snapshot.target,
      distinctBodyCount: snapshot.distinctBodyCount,
      bumpCount: snapshot.bumpCount,
    };
  };

  /**
   * Paint the crowd presence chip — "how many" beside "are they drawn".
   *
   * Called from `renderOverlay` exactly where {@link paintAuthorityCue} is called, for that call's reason: the
   * chip lives outside `#debug-root`, so the `showDebugOverlay` gate that hides the panel does not hide it, and a
   * developer watching the game with the panel closed still gets the answer CRWD-004 exists to give. No element,
   * no paint: see {@link BootOptions.crowdCueRoot}.
   */
  const paintCrowdCue = (): void => {
    if (!deps.crowdCueRoot) return;
    writeCrowdCue(deps.crowdCueRoot, {
      presence: crowdPresenceFacts(),
      drawnCount: crowdDrawnCount,
    });
  };

  // BARK-002 (D-763, ALIVE-11): crowd barks. The trigger table lives in game-core's `createBarkDirector`;
  // this block is the composition root's half of D-763 — the bump port's other end and the one bus
  // subscription the director takes itself. CRWD-003's note above said `onBump` was "deliberately not
  // wired here … order 8 attaches without boot's involvement": order 8 is this row, its involvement is
  // the one `crowd.onBump(…)` line below, and the `GameHandle.crowd` handle that note predicted is
  // exactly what the members provider reads. Reading the snapshot at event time — rather than a list
  // captured at boot — is what makes "nearest member" answer with a student the zone actually spawned,
  // living or retiring; a prank's panic can then name one, and a zone with no crowd can't bark about
  // nobody. `deps.contentBarks` is the same pack seam BARK-001's dispatcher reads (`main.ts` hands it
  // `SHIPPED_BARKS`), and the director's index is as tolerant as `indexBarkRecords` was.
  const barkDirector = createBarkDirector({
    bus,
    audio,
    barks: deps.contentBarks ?? [],
    members: () =>
      crowd.snapshot().members.map((member) => ({
        speakerId: member.id,
        position: member.position,
      })),
    report: (message) => reportDegradation(message, message),
  });
  // D-763's bump end of the port: one call per contact episode is the crowd system's promise (D8, and
  // CRWD-003's hysteresis keeps a held shoulder to one), one `playBark` per call is the director's.
  const offCrowdBump = crowd.onBump((bump) => {
    barkDirector.onCrowdBump(bump);
  });
  // The debug key — D-763's third trigger and the packet's dev-only surface: `KeyB` speaks the pack's
  // barks in order through `debugBark`, as each record's authored throat (a crowd-member id would be
  // answered by whoever happens to be nearest, which is not what a cycling debug key means to show).
  // Behind `import.meta.env.DEV` — a production build erases the whole bind, which is the "inert in a
  // production build" gate; the director itself stays mode-blind on purpose, because the bump and prank
  // sources are gameplay, not debug. The host is INP-001's `inputTarget` seam when one was supplied,
  // else the page's `window`; with neither (the node unit default) there is nothing to bind, the same
  // no-DOM inertness the input adapter itself reports. Modifier chords and autorepeat are ignored for
  // the input manager's reason: a held B is one bark, and `Ctrl+B` belongs to the browser.
  const devBarkKeyEnabled =
    deps.devBarkKey ??
    ((import.meta as unknown as { env?: { DEV?: boolean } }).env?.DEV === true);
  let offDevBarkKey: (() => void) | null = null;
  if (devBarkKeyEnabled) {
    const barkKeyHost: EventTarget | null =
      deps.inputTarget ??
      (typeof window === "undefined" ? null : (window as unknown as EventTarget));
    if (barkKeyHost !== null) {
      let nextBark = 0;
      const onBarkKey = (event: Event): void => {
        const key = event as {
          code?: unknown;
          repeat?: unknown;
          ctrlKey?: unknown;
          altKey?: unknown;
          shiftKey?: unknown;
          metaKey?: unknown;
        };
        if (key.code !== "KeyB" || key.repeat === true) return;
        if (
          key.ctrlKey === true ||
          key.altKey === true ||
          key.shiftKey === true ||
          key.metaKey === true
        ) {
          return;
        }
        const table = barkDirector.shippedBarks();
        if (table.length === 0) return;
        const entry = table[nextBark % table.length];
        if (entry === undefined) return;
        nextBark += 1;
        barkDirector.debugBark(entry.id, entry.speaker ?? undefined);
      };
      barkKeyHost.addEventListener("keydown", onBarkKey);
      offDevBarkKey = () => barkKeyHost.removeEventListener("keydown", onBarkKey);
    }
  }

  /**
   * AUTH-001: the hallway patrol — the other half of the same D-747 split the crowd made. The zone record owns the
   * route, `packages/game-core/src/authorities/route.ts` owns the walking, and this block is the only place the
   * two touch: `patrolBlockForActiveZone` reads the boot zone's `patrol` block, and the numbers that reach the
   * system are the ones `packages/content/json/zones/*.json` states. No coordinate is spelled in this file.
   *
   * One authority, one route, one entity. The entity id is the authority's own `char.*` id — the same id
   * {@link placedCharacterEntities} already drew a statically placed hall monitor under — so the per-frame
   * re-describe below moves that character instead of adding a second body beside it (exit gate 2, D-748's
   * "exactly one authority entity"). `patrolAuthorityFor` is what makes that id safe: a block naming a record the
   * pack does not carry, or naming the player, patrols nobody rather than drawing an asset nothing declares
   * (D-731, and PLY-005's one-subject-one-entity rule).
   *
   * A zone with no `patrol`-shaped block, a block naming nobody, and a block whose route cannot be walked all
   * produce the same thing: a registered, inert system. That is CRWD-001's SC-8 shape on purpose — the wiring
   * stays one path and `systemCount()` does not depend on what a pack happens to author — and it is D-724's
   * division of labour: `content:validate` refuses a malformed block, the shell puts nobody on the screen.
   */
  const patrolSource = patrolBlockForActiveZone(bootZones, contentZones);
  /** The zone the boot line names when the pack populates none — the boot zone, by boot's own decision. */
  const patrolZoneLabel =
    patrolSource?.zoneId ?? bootZones.find((zone) => zone.weight === 1)?.zoneId ?? DEFAULT_BOOT_ZONE_ID;
  /** The character record the authority wears, or `null` when the pack carries no such body. */
  const patrolAuthority =
    patrolSource === null
      ? null
      : patrolAuthorityFor(contentCharacters, patrolSource.block.authorityCharacterId);
  /** What to draw when a route is live — `null` is "no authority on screen", so the draw is one branch. */
  const patrolDraw =
    patrolAuthority === null
      ? null
      : { assetId: patrolAuthority.assetId, debugLabel: patrolAuthority.debugLabel };
  // VIS-001: the authority is the second body the shell asks the asset source about, after the player's. Asked
  // here, where the draw is planned, so the verdict is in before the route's first live frame. A block naming a
  // record the pack does not carry is not asked about at all: `patrolAuthority === null` is a content fault the
  // boot line reports, not a deployment one, and there is no url to probe.
  if (patrolAuthority !== null) probeCharacterAsset(patrolAuthority.assetId);
  const patrolWaitSeconds = patrolSource?.block.waitSeconds ?? null;
  // The three fields `route.ts` requires are handed its own "unusable" shapes when the pack authored none: an
  // empty id, no polyline and a speed of zero. The system's `live` turns on all three, so this is how a pack that
  // never mentioned a patrol still gets a system, an inert one (SC-8's shape above).
  const patrol = createPatrolRouteSystem({
    entityId: patrolSource?.block.authorityCharacterId ?? "",
    waypoints: patrolSource?.block.waypoints ?? [],
    speedMps: patrolSource?.block.speedMps ?? 0,
    ...(patrolWaitSeconds === null ? {} : { waitSeconds: patrolWaitSeconds }),
  });
  // PRNK-003: fill the reference the fire alarm's heat gate reads — see the declaration above the prank executor.
  patrolSystem = patrol;
  // Said once, on the stage that reads the pack, the way `crowd:` reports a zone with no students. An absent patrol
  // is not a fault — most zones hold no authority — so that branch says "none authored". A block that names a
  // record the pack does not carry *is* a pack fault the validator cannot see (a waypoint is not an id reference),
  // so it says who was named rather than staying quiet, which is D-723's "what a pack holds is visible".
  messages.push(
    patrolSource === null
      ? `patrol: none authored for ${patrolZoneLabel} — no authority patrols`
      : patrolAuthority === null
        ? `patrol: ${patrolSource.zoneId} names ${patrolSource.block.authorityCharacterId}, which the pack does not` +
          ` carry as a non-player character record — no authority patrols`
        : `patrol: ${patrolSource.block.authorityCharacterId} in ${patrolSource.zoneId}` +
          ` · route ${String(patrolSource.block.waypoints.length)} waypoints` +
          ` · ${String(patrolSource.block.speedMps)} m/s` +
          ` · wait ${patrolWaitSeconds === null ? "none" : `${String(patrolWaitSeconds)}s`}`,
  );

  /**
   * AUTH-004: the state the shell is *reporting* the authority in, when the debug panel has overridden it
   * (D-803). `null` — the only state a game ever boots in — means "say what the systems say".
   *
   * It lives here, beside the system it describes and nowhere else on purpose. `PatrolRouteSystem` keeps walking
   * its authored loop; `packages/game-core/src/authorities/state-machine.ts`, which owns the real
   * `patrol → suspicious → chase → return` ladder and everything downstream of it (suspicion timers, pursuit,
   * the BUSTED cutscene), is not constructed by this shell and is not edited by this packet. A forced `chase`
   * therefore changes what the developer is shown — the corner chip, the panel line, the `authorities:` segment,
   * the patrol entity's debug label — and nothing a gameplay system could read. That is the packet's falsifier
   * ("a forced state must not let a debug click produce a catch"), and it is why the value is a local `let`
   * rather than a field on the snapshot: putting it on the snapshot would make a panel click indistinguishable
   * from game state to every other consumer of that type.
   *
   * Read by `paintAuthorityCue` every rendered frame and written only by `debugForceAuthorityState` below.
   */
  let authorityOverride: AuthorityForceState | null = null;

  /**
   * PRNK-006 — the alarm's claim on the reported state, and the one resolver every authority surface reads.
   *
   * A pulled `prank.fire_alarm` publishes `prank.effect`; the link holds `suspicious` open for exactly as long as the
   * bell rings, and its rule, its rung and its reasons live in `prank-authority-link.ts`. This construction is the
   * packet's one call site. The link is pumped with the simulation-gated frame delta beside `fireAlarm.update`, and
   * disposed beside `fireAlarm.dispose`.
   *
   * `authorityReport` exists because there are now three sources of one fact — the machine, the panel's force button,
   * and an alarm in the wall — and four places that used to spell out `authorityOverride ?? snapshot().state` (the
   * chip, the panel row, the `authorities:` segment, the world cue, plus the patrol descriptor's label). A precedence
   * stated five times is five chances to disagree: a panel force has to beat the alarm, because a developer who
   * clicked `chase` is asking a question about `chase` and a bell must not answer it. Each site now asks one question
   * and reports who answered it.
   *
   * This is the whole of the deviation from the packet's "one boot call site": the read sites change shape, and a
   * game that never pulled an alarm and never touched the panel prints what it printed before at all five, unchanged.
   */
  const prankAuthorityLink = subscribePrankAuthorityLink({
    bus,
    // The same deduped boot-report sink the alarm's own wiring and PRNK-005's flash report through. It is the only
    // line sink this file has that a per-event reporter may use without growing the report: `reportDegradation`
    // keeps the first of each distinct line, so twenty pulls of the same alarm say it once.
    report: (message) => reportDegradation(`prank-authority:${message}`, message),
  });

  /** Who claimed the state the shell is reporting: the machine, the panel's force button, or an alarm in the wall. */
  type AuthorityReportClaim = "system" | "panel" | "alarm";

  interface AuthorityReport {
    readonly state: AuthorityState;
    readonly claim: AuthorityReportClaim;
  }

  /**
   * What to say about the authority in `frame` this frame.
   *
   * Reads, never writes: `PatrolRouteSnapshot.state` stays game-core's, which is the containment AUTH-004 chose for
   * the override and D-904's rule for a presentation packet. `authorityOnScreen()` stays the caller's gate — this
   * answers "which state", not "is there anybody".
   */
  const authorityReport = (frame: { readonly state: AuthorityState }): AuthorityReport => {
    const forced = authorityOverride;
    if (forced !== null) return { state: forced, claim: "panel" };
    const reaction = prankAuthorityLink.link.reaction;
    if (reaction !== null) return { state: reaction.state, claim: "alarm" };
    return { state: frame.state, claim: "system" };
  };

  /** The state the *shell* claimed, or `null` when the machine's own word stands — what a label is keyed on. */
  const claimedAuthorityState = (report: AuthorityReport): AuthorityForceState | null =>
    // AUTH-004's label seam carries only the three forceable words, so a claim in any other state — `return` is the
    // one that could arrive here, if a later packet ever lets something claim it — says nothing at all rather than
    // putting a word on the monitor's name that the label builder has no colour for.
    report.claim === "system" ? null : isAuthorityForceState(report.state) ? report.state : null;

  /** The DEV row's suffix: ` (forced)` (AUTH-004), ` (alarm)` (PRNK-006), or nothing when the machine is talking. */
  const authorityReportClause = (report: AuthorityReport): string => {
    const claimed = claimedAuthorityState(report);
    if (claimed === null) return "";
    return ` (${report.claim === "panel" ? "forced" : "alarm"})`;
  };

  /**
   * The `authorities:` segment's clause: ` · forced chase` (AUTH-004's shape, kept byte for byte) or
   * ` · alarm suspicious`. The package's own `activity` word stays where AUTH-001 put it, ahead of this.
   */
  const authorityOverlayClause = (report: AuthorityReport): string => {
    const claimed = claimedAuthorityState(report);
    if (claimed === null) return "";
    return ` · ${report.claim === "panel" ? "forced" : "alarm"} ${claimed}`;
  };

  /**
   * Whether there is an authority on screen to report a state for.
   *
   * Both halves are needed. `live` is `route.ts`'s own answer — an id, a walkable polyline and a non-zero speed —
   * and `patrolDraw` is the shell's answer to "is there a body to draw it with" (AUTH-001: a block naming a
   * `char.*` record the pack does not carry patrols nobody, and draws nobody). A zone that authored the route but
   * not the body would otherwise get a chip claiming `chase` for a monitor that was never on screen.
   */
  const authorityOnScreen = (): boolean => patrol.live && patrolDraw !== null;

  /**
   * Paint the corner chip: the state word on the colour that means it, with `· forced` when the panel chose it.
   *
   * Called from `renderOverlay` (once per rendered frame, outside the `recovering` guard's reach only because the
   * overlay itself is outside it — a lost GPU device is no reason for the last authority state to stay on screen
   * claiming a monitor is chasing) and immediately from the force seam, so a click is visible on the very next
   * paint rather than whenever the loop next turns. No element, no paint: see {@link BootOptions.authorityCueRoot}.
   */
  const paintAuthorityCue = (): void => {
    if (!deps.authorityCueRoot) return;
    const frame = authorityOnScreen() ? patrol.snapshot() : null;
    // PRNK-006: the report, not the raw override — a pulled alarm reaches this chip by the same route a panel click
    // does, which is what routing every surface through `authorityReport` is for. `forced` keeps its AUTH-004 meaning
    // of "the panel chose this", so `· forced` cannot quietly start meaning "something happened somewhere".
    const report = frame === null ? null : authorityReport(frame);
    writeAuthorityCue(deps.authorityCueRoot, {
      state: report?.state ?? null,
      forced: report !== null && report.claim === "panel",
    });
  };

  /**
   * The same fact in the panel's words: `chase (forced) · char.generic_hall_monitor · route walking`.
   *
   * Three fields because the packet's exit test is a developer telling the states apart from one line: which
   * state is being claimed, whether the machine or the panel claimed it, and which body and which leg of the
   * route that claim is riding on. `route walking` is the patrol system's own `activity` word, kept verbatim for
   * AUTH-001's reason — the package's vocabulary, never the shell's.
   */
  const authorityStateText = (): string => {
    if (!authorityOnScreen()) return "none (no authority on screen)";
    const frame = patrol.snapshot();
    // PRNK-006: `suspicious (alarm) · char.generic_hall_monitor · route walking` is the line the packet's exit test
    // reads — the state, who claimed it, and the fact the route word is still `walking`, because the alarm reached
    // the report and not the patrol. AUTH-004's ` (forced)` is unchanged.
    const report = authorityReport(frame);
    return `${report.state}${authorityReportClause(report)} · ${frame.entityId} · route ${frame.activity}`;
  };

  // 07:238: 'the game is paused (sim time frozen) while it plays'. The gate is the single place
  // that freeze lands, and it lands by not ticking the systems the loop owns: no gameplay system
  // reads `simulationPaused`, and the cutscene package never learns what Rapier is (07 'Package
  // boundaries'). Render, the HUD, the overlay and the loop itself stay live — only the simulation
  // entries are wrapped, so `onFrame` still fires every animation frame.
  const simulationGate = createSimulationGate(() => !cutscene.simulationPaused);
  // `TickedSystem` is game-core's `FixedLoopSystem` re-described by the cutscene package (it may
  // not import game-core — see pause-gate.ts); the two are structurally identical, so these wrappers
  // still satisfy `createFixedLoop`'s `systems` array and keep their `name` for `onSystemError`.
  const gatedSystems = [
    // PLY-004 ahead of physics: `applyMovementIntent` records the velocity the *next* `step` consumes
    // (`packages/physics-rapier/src/rapier-physics.ts:595-643` reads the queued intent inside `step`), so a
    // movement system registered after physics would act one tick late — a frame of input lag, and a jump
    // that launches a tick after the press.
    simulationGate.gate(playerMovement),
    simulationGate.gate(physicsSystem),
    simulationGate.gate(heat),
    // PRNK-002: the prompt system and the executor, last for a reason. Both are simulation systems — the prompt
    // publishes `interaction.prompted` and consumes the `interact` press (D-742), the executor advances the five
    // stages and the cooldown clocks (D-740) — so a cutscene holds both shut, which is what keeps a prank running
    // through a timeline and keeps `prank:cooldown_remaining_s` honest while the world is frozen.
    //
    // After `physicsSystem` rather than after `playerMovement`: the reach gate measures against the capsule's
    // transform, which the step above is what moves, so the prompt is decided against the position this tick is
    // also drawing — a prompt computed against last tick's position would be one tick of phantom reach.
    //
    // The executor after the prompt: the prompt's `startPrank` calls `prankExecutor.start` directly, so a press
    // that qualifies is registered before the executor's own pass, and the stage timers start on this tick instead
    // of the next. A held `E` cannot start a second prank: the executor's cooldown gate is per (prank id, prop id)
    // and refuses with `PrankRefusal.reason` (`executor.ts:304-349`), which D-743 answers on `snapshot().interact`
    // — boot adds no throttle of its own.
    simulationGate.gate(interactionPrompt),
    simulationGate.gate(prankExecutor),
    // CRWD-001: the crowd, last and gated like the rest. It is a simulation system — it advances simulated time
    // for sixty students and decides who is standing where — so a cutscene holds it shut with everything else
    // (07:238), and the students resume walking where the timeline left them.
    //
    // Ordered last because it depends on nothing here: it reads no physics body, no input edge, and no save. It
    // is *not* wrapped around `input`'s per-tick marker below, which is deliberately outside the gate.
    simulationGate.gate(crowd),
    // AUTH-001: the patrol, after the crowd and gated with the rest of the simulation. It is a simulation system —
    // it advances simulated time and decides where an authority stands — so a cutscene holds it shut (07:238) and
    // the monitor picks the walk up where the timeline left it, exactly as the crowd's students do.
    //
    // Registered whether or not the pack authored a route, which is CRWD-001 SC-8's shape: an inert patrol is
    // still a registered system, so `systemCount()` says eight whatever a zone happens to hold and the wiring
    // stays one path. Ordered last because it depends on nothing here — no body, no input edge, no save.
    simulationGate.gate(patrol),
  ];

  // INP-001: the per-tick input marker, registered first so the systems below read the action state of the
  // tick that is running rather than the previous one. It is deliberately outside the simulation gate:
  // `beginTick()` is what retires `pressed`/`released` edges and zeroes the per-tick `look` and wheel deltas,
  // so gating it would freeze the last pre-cutscene frame's actions open for the whole timeline and never
  // learn that the player let go during it. The gate exists to stop simulated time advancing, and reading
  // input advances nothing.
  const inputSystem: FixedLoopSystem = {
    name: "input",
    tick: (): void => {
      // PLY-003: the camera gesture is sampled *before* the boundary below. `look` and `wheelDelta()` are
      // per-tick integrals of what accrued *since the last* `beginTick()` — `beginTick` in
      // `packages/input/src/keyboard-mouse.ts`, and CR-2's proposed rule in `docs/ws3/02_change_requests.md:135-136`:
      // "Analogue values are per-tick integrals ... and read zero immediately after one"
      // (`packages/shared/src/input.ts:44-49` says the same of `look`). Read after the reset, the camera would
      // act on the *previous* tick's gesture, one tick late, and the last movement of a flick would be thrown
      // away at the next boundary.
      //
      // The gesture rides this system rather than a fifth system of its own for the reason in the comment above:
      // `renderer.sendCameraCommand` is the player's camera channel, and this is the only system whose whole
      // purpose is the boundary that makes those samples meaningful — so "sample, then reset" cannot be
      // reordered by whoever registers the next system. A separate system could only sit before the reset (the
      // same job, one more row in `onSystemError`) or after it (a tick late).
      //
      // Two cases drop the gesture instead of sending it, and both drop rather than defer: while a cutscene holds
      // the simulation the rig is not being stepped, so a queued gesture would swing the camera the moment the
      // timeline resumed (PAL-2 requires the cutscene's framing to survive it); and while a device-loss rebuild is
      // in flight the mounted adapter is being replaced, exactly as the frame pump holds still below.
      if (!cutscene.simulationPaused && !recovering) {
        for (const command of cameraGestureCommands({
          look: input.value("look"),
          wheel: input.wheelDelta(),
        })) {
          renderer.sendCameraCommand(command);
        }
      }
      // CORE-003: the Backquote debug toggle, sampled before the boundary for the reason the gesture above
      // documents — `pressed` is the edge the *previous* `beginTick()` armed and this one clears, so read after the
      // reset it would always be false and the key would never fire. It sits outside the cutscene/rebuild guard on
      // purpose: panel visibility is shell state, not simulated state, and reading input advances nothing (the note
      // on this system). Auto-repeat needs no second guard here — the adapter's `#seenDown` latch means one
      // physical press arms the edge once, so one press is one toggle however long the key is held.
      if (input.pressed("debug")) {
        toggleDebugOverlay();
      }
      input.beginTick();
    },
  };
  const loopSystems: FixedLoopSystem[] = [inputSystem, ...gatedSystems];

  let loop: FixedLoop | null = null;

  /**
   * The overlay's `input:` segment (INP-001). The packet's smoke check is "the overlay shows the input line
   * and never the word stubbed", and its manual step is watching `W`/`A`/`S`/`D` light the `move` vector with
   * the expected sign — neither of which a construction count can show. So the segment carries the live
   * vector, how many actions are held right now, and the `beginTick()` count that proves the fixed loop is
   * driving the adapter. Sampling it per rendered frame is deliberate: like `fps`, this is display state, and
   * no simulation system may read input through the panel.
   */
  const inputOverlaySegment = (): string => {
    const stats = input.stats;
    const move = input.value("move");
    let heldActions = 0;
    for (const action of ALL_INPUT_ACTIONS) {
      if (input.held(action)) {
        heldActions += 1;
      }
    }
    const live =
      stats.listeners === 0
        ? "unattached — no host"
        : `move ${formatAxis(move.x)},${formatAxis(move.z)} held ${String(heldActions)} ` +
          `wheel ${String(stats.wheelEvents)}`;
    return `input: keyboard+mouse ${live} · ticks ${String(stats.ticks)}`;
  };

  /**
   * RNDR-005 (R5-5): the adapter's read of where character visuals hang and what is still drawing a
   * descriptor, taken defensively because the renderer seam does not require the accessor.
   *
   * `IRenderer` (`packages/shared`) is not RNDR-005's file to widen, so the method is not on the interface:
   * `ThreeRenderer` has it, and the render fakes in this app's tests — `packages/testing`'s
   * `createMockRenderer` included — do not. Absent is not worth a crash, and it is not worth a zero either:
   * the segment is suppressed rather than drawn as `0 rig · 0 instances`, because a zero reads as "this game
   * has no characters" when the truth is "this renderer was never asked". A thrown read (the adapter
   * disposed between two frames) is suppressed the same way.
   */
  const characterVisualReport = (): CharacterVisualReport | null => {
    if (!("characterVisualReport" in renderer)) return null;
    const read = (renderer as { characterVisualReport?: () => CharacterVisualReport })
      .characterVisualReport;
    if (typeof read !== "function") return null;
    try {
      return read.call(renderer);
    } catch {
      return null;
    }
  };

  /**
   * RNDR-005 (R5-5): every character fallback the adapter knows about, once, into the boot report.
   *
   * This runs from the frame pump rather than only from the overlay, because a character drawing its box is
   * a degradation and `reportDegradation` is the shell's degradation channel — a message the player has to
   * open a panel to find would satisfy the rule's letter and not its purpose. The key is per *asset* because
   * that is how the adapter stores the failure (one `failedAssets` entry per asset), and the `Set` behind it
   * is what turns a per-frame read into one line rather than one line per frame. The line names the entity
   * whenever one is still drawing the descriptor, and says so plainly when none is.
   */
  const reportCharacterVisualFallbacks = (): void => {
    for (const fallback of characterVisualReport()?.fallbacks ?? []) {
      reportDegradation(
        `character-visuals:${fallback.assetId}`,
        `character-visuals: ${fallback.entityId ?? "no live entity"} is drawing its descriptor for ${fallback.assetId} — ${fallback.reason}: ${fallback.detail}`,
      );
    }
  };

  /**
   * VIS-001: which route each character subject the shell draws took this frame, and why.
   *
   * Two subjects, because two is what `boot.ts` decides for: the player's entity and the boot zone's authority.
   * The authority is noted only while it is actually being drawn — the frame write's own condition, spelled out so
   * `patrolDraw` narrows — because a note for a body the loop never writes would describe an entity that is not on
   * screen (an inert route leaves PLY-005's mount write standing, and `chars:` counts that). The crowd is absent
   * on purpose: CRWD-005 owns those bodies, and `crowd:` already reports them.
   */
  const characterDrawNotes = (): CharacterVisualNote[] => {
    const notes: CharacterVisualNote[] = [];
    if (contentCharacters.length > 0) {
      notes.push(
        playerAssetId !== null && characterAssetIsServed(playerAssetId)
          ? { entityId: PLAYER_ENTITY_ID, assetId: playerAssetId, route: "gltf" }
          : {
              entityId: PLAYER_ENTITY_ID,
              assetId: playerAssetId,
              route: "capsule",
              fallback: playerAssetId === null ? "binding-missing" : "asset-not-served",
            },
      );
    }
    if (patrolDraw !== null && patrol.live) {
      const entityId = patrol.snapshot().entityId;
      notes.push(
        characterAssetIsServed(patrolDraw.assetId)
          ? { entityId, assetId: patrolDraw.assetId, route: "gltf" }
          : { entityId, assetId: patrolDraw.assetId, route: "capsule", fallback: "asset-not-served" },
      );
    }
    return notes;
  };

  /**
   * VIS-001 (gate 4): a body the deployment does not serve is a degradation, said once on that channel.
   *
   * `reportCharacterVisualFallbacks` above reports what the *renderer* gave up on; this reports the shell's own
   * decision, which exists even when the renderer never answers — a mock adapter, a disposed one, a backend that
   * refuses the load before the source is asked. A fallback legible only in a `?debug=1` panel would satisfy the
   * rule's letter and not its purpose. `binding-missing` is deliberately not repeated here: the boot stage says it
   * once already, in the `character-binding:` line, for the same entity and the same reason.
   */
  const reportCharacterDrawFallbacks = (notes: readonly CharacterVisualNote[]): void => {
    for (const note of notes) {
      if (note.route !== "capsule" || note.fallback !== "asset-not-served") continue;
      reportDegradation(
        `character-draw:${note.entityId}`,
        `character-draw: ${note.entityId} draws the labelled capsule placeholder — ` +
          `${note.assetId ?? "its body"} was asked of the character asset source and is not served by it`,
      );
    }
  };

  /**
   * RNDR-005 (R5-5): the `chars:` segment — how many characters ride the rig, and the first named fallback.
   *
   * The counts are the rig's and the renderer's, not `sceneRenderables`, so the line says what placement is
   * in force. A removed asset source is legible here too (`· no asset source`) — that is precisely the
   * regression PAL-1 would otherwise only notice as a hallway full of boxes.
   */
  const characterOverlaySegment = (report: CharacterVisualReport): string => {
    const counted = (count: number, noun: string): string =>
      `${String(count)} ${noun}${count === 1 ? "" : "s"}`;
    const sourceNote = report.source ? "" : " · no asset source";
    const head = `chars: ${counted(report.rigInstanceCount, "rig")} · ${counted(report.instances, "instance")}`;
    const first = report.fallbacks[0];
    if (first === undefined) return `${head}${sourceNote}`;
    const extra =
      report.fallbacks.length > 1 ? ` +${String(report.fallbacks.length - 1)} more` : "";
    return `${head} · ${counted(report.fallbacks.length, "fallback")} (${first.assetId}: ${first.detail}${extra})${sourceNote}`;
  };

  /**
   * The overlay line, rebuilt every rendered frame through game-core's formatter — the
   * hand-rolled string and the local `identityOf` are gone (07:389's field list is now
   * the formatter's contract, asserted in `debug-overlay.test.ts`).
   */
  const renderOverlay = (info: FixedFrameInfo, fixedStepMs: number): void => {
    // RNDR-005 (R5-5): read before the overlay's own gate — a character drawing its descriptor is a
    // degradation whether or not the panel is mounted, and the renderer's answer is what both the report and
    // the `chars:` segment below are built from.
    reportCharacterVisualFallbacks();
    // VIS-001 (gate 4): the shell's own character decision, reported beside the renderer's. Read once here
    // because both the degradation channel and the `draws:` segment below are built from these notes.
    const characterNotes = characterDrawNotes();
    reportCharacterDrawFallbacks(characterNotes);
    const status = saveStore.status();
    const world = physics.world.status();
    let overlayText = formatDebugOverlay({
      backend: capability.backend,
      qualityTier: capability.qualityTier,
      ticks: info.stats.ticks,
      frames: info.stats.frames,
      fps: info.fps,
      frameMs: info.stats.lastFrameMs,
      fixedStepMs,
      listeners: bus.listenerCount(),
      backlogDrops: info.stats.backlogDrops,
      droppedTicks: info.stats.droppedTicks,
      physics: { backend: physics.backend, bodyCount: world.bodyCount, stepHz: world.stepHz },
      // Read the live envelope rather than the boot-time one: `setCurrentZone` is how
      // WRLD-001 will announce a zone change, and the panel should follow it.
      zone: save.current().progress.currentZoneId ?? null,
      heat: heat.level,
      heatValue: heat.value,
      // SCI-001 (D-746): the real accumulator. Since PRNK-002 this slot printed `score: n/a` in a build where a
      // finished prank had already paid 150 points and drawn a HUD popup — the number existed and the panel lied
      // about it. `score.value()` is the same total the executor's React stage pays into and the same number the
      // `score.awarded` payload carries as `total`, so the overlay and `packages/ui`'s chip cannot disagree.
      // AUTH-001's `authorities:` slot is swapped in below from the patrol's own snapshot; `null` here is the
      // formatter's own `authorities: none`, which is what a boot zone that authored no patrol prints. CONTENT's
      // live validator count stays null — that row is still CONTENT's.
      score: score.value(),
      authorities: null,
      contentErrors: null,
      save: status,
    });
    // The formatter's `content:` slot has no producer yet (`contentErrors` is CONTENT's live
    // validator count), so the shell puts the pack line into that slot rather than inventing a
    // second one. The swap is per segment on purpose — a regex over the line erases everything
    // from `content:` to the end of it, `save:` included (see `withContentSegment`).
    overlayText = withContentSegment(overlayText, contentSegment);
    // WRLD-001: the collider count gets its own segment rather than being folded into `content:`, so
    // the pack line keeps the shape WRLD-002 pinned and `bodies` (physics' answer) can be read
    // against `colliders` (content's answer) on the same line. Suppressed for a pack with nothing in
    // it: `colliders: 0 of 0 props` on the fallback path would imply a mapping had run.
    if (contentProps.length > 0) {
      overlayText = withOverlaySegment(
        overlayText,
        "colliders:",
        `colliders: ${String(propColliders.colliders.length)} of ${String(contentProps.length)} props`,
      );
    }
    // PRNK-002: INT-001's smoke step asks that "the prop prompt appears in the debug overlay", and the reach and
    // facing numbers its WS4 check wants are on the same line — sourced from the system's own snapshot rather than
    // from a second listener on the event INT-001 exists to own (see `interactOverlaySegment`). Unlike `colliders:`
    // this segment is unconditional: `interact: none (out_of_reach nearest=prop.…)` is the answer to the question
    // the smoke check is really asking, not an empty row worth suppressing.
    //
    // It is swapped in *before* `input:` deliberately. INP-001's overlay assertion reads its segment to the end of
    // the line, so a segment the shell appends has to land ahead of it — the same "a new segment must not eat the
    // tail" rule `withContentSegment` exists for, one notch further down the line.
    overlayText = withOverlaySegment(
      overlayText,
      "interact:",
      interactOverlaySegment(interactionPrompt.snapshot()),
    );
    // CRWD-001 (exit criterion SC-8): `crowd: <live> of <target>` — the count the renderer was last told about
    // and the count the pack is aiming for, both read off the system's own snapshot rather than a second source
    // the panel could drift from. The pair is the whole point: `crowd: 4 of 6` is a spawner still releasing on
    // D-749's schedule, `crowd: 6 of 6` is a filled zone, and a live count that never rises towards the target
    // is the bug this row exists to catch.
    //
    // Suppressed when the boot zone populates nobody, for `colliders:`' reason one row up: `crowd: 0 of 0` would
    // imply a spawner had run and found the zone empty, when the truth is the pack asked for nobody.
    //
    // Ahead of `input:` for INP-001's reason: that assertion reads its segment to the end of the line, and a
    // segment appended after it would be swallowed by the tail (the rule `withContentSegment` exists for).
    // CRWD-004: the row is unconditional now, and the wording comes from {@link crowdPresenceLine}.
    // `crowdFrame.target > 0` used to gate it, which made an absent crowd and an unbegun one both print nothing:
    // CRWD-001's reasoning ("`crowd: 0 of 0` would imply a spawner had run and found the zone empty") answered
    // the `0 of 0` case and left the `0 of 6` case exactly as ambiguous as it sounds — a row that cannot tell "not
    // yet" from "never" is the packet. `none authored for <zone>` is the pack's answer, `0 of 6 (waiting)` the
    // schedule's, `K of N` the crowd's. `withOverlaySegment` replaces by prefix, so the line is rewritten in
    // place, never stacked, and it stays ahead of `input:` for INP-001's reason.
    overlayText = withOverlaySegment(
      overlayText,
      "crowd:",
      `crowd: ${crowdPresenceLine(crowdPresenceFacts())}`,
    );
    // AUTH-001 (exit gate 5): the `authorities:` slot, from the patrol's own report — this is the one line in the
    // shell that reads it, which is D-748's "the machine reports; the shell renders" boundary. What is printed is
    // the snapshot's own `activity`, verbatim and un-derived: `walking` while the monitor spends metres on the leg,
    // `idle` while the authored end-of-loop wait holds it still. `state` is deliberately not what distinguishes the
    // two — it is `"patrol"` for the whole of this wave, because escalation is `AUTH-002`'s problem (D-748) and
    // `@rbr2/shared` has no `idle` in `AuthorityState` for anyone to widen without a decision (D-813). The words are
    // the package's own `PatrolActivity` union, so a panel reading this line is reading the system, not the shell.
    if (patrolDraw !== null) {
      const patrolFrame = patrol.snapshot();
      // AUTH-004: `· forced <state>` is appended when the panel has overridden the state, and only then. The
      // package's own `activity` word stays exactly where AUTH-001 put it, so an assertion (or a viewer) that
      // reads `authorities: char.generic_hall_monitor walking` still reads the same thing about the route; the
      // added clause is the shell admitting it is painting a different state in the corner. No override, no
      // clause — a game that never touched the panel prints the AUTH-001 line byte for byte.
      //
      // PRNK-006: `· alarm <state>` is the same admission for a pulled fire alarm. The clause names *who claimed*
      // the state, which is what keeps the two from ever overlapping, and leaves `walking` in place to say what
      // neither of them did to the route.
      overlayText = withOverlaySegment(
        overlayText,
        "authorities:",
        `authorities: ${patrolFrame.entityId} ${patrolFrame.activity}` +
          authorityOverlayClause(authorityReport(patrolFrame)),
      );
    }
    // INP-001: `input:` is a segment game-core's formatter has no producer for, so the shell supplies it
    // through the same per-segment swap WRLD-001 generalised — never a regex sweep over the line.
    // AUD-001: swapped in ahead of `input:` because INP-001 reads its own segment *to the end of the line* — a
    // segment appended after that call would land inside `input:`'s slice and disappear from the assertion.
    // AUD-002 (deliverable 7): the `music:` slot, read from the adapter's own `musicStatus()` — the tempo and the key
    // are `music/tables.ts`'s, not this file's, so the panel cannot drift from what is actually being scheduled.
    // Suppressed rather than printed as `music: stopped`: a slot that names a bed which is not there is the misleading
    // version of an empty one, for `crowd:`'s and `colliders:`' reason. Ahead of `audio:` and `input:` for INP-001's
    // reason — that assertion reads its own segment to the end of the line.
    const musicFrame = musicBeds?.musicStatus() ?? null;
    if (musicFrame !== null && musicFrame.playing) {
      overlayText = withOverlaySegment(overlayText, "music:", musicFact(musicFrame));
    }
    // BARK-002: the `barks:` slot — what the director asked the adapter for, not what came out of a
    // speaker (D-752 counts silence as an ask, and this is the same honesty rule as `audio:`'s clock
    // verdict). Suppressed at zero like `music:` and `crowd:`, and placed ahead of `audio:`/`input:` for
    // INP-001's slice reason — that assertion reads its own segment to the end of the line.
    const barkStats = barkDirector.stats();
    if (barkStats.calls > 0) {
      overlayText = withOverlaySegment(
        overlayText,
        "barks:",
        `barks: ${String(barkStats.calls)} · last ${barkStats.last?.barkId ?? "?"} → ${barkStats.last?.speaker ?? "?"}`,
      );
    }
    // PRNK-003 (D-765's legible half): the `alarm:` slot — what the witnessed-heat gate answered the last time the
    // alarm was pulled, in canon's own words (`docs/ws5/00_decisions.md` Q1: `heat: +2 (seen)` / `heat: +0 (unseen)`).
    // The `heat:` slot itself belongs to game-core's formatter and its field list (07:389), so the shell does not
    // rewrite the accumulator's number; it reports the gate's verdict beside it, which is the only place the seen /
    // unseen distinction reaches the screen at all. Suppressed until an alarm has been pulled, for `crowd:`'s reason:
    // `+0 unseen` before anybody touched the box would read as a verdict on a pull nobody made. Ahead of `audio:` and
    // `input:` for INP-001's slice reason — that assertion reads its own segment to the end of the line.
    const alarmVerdict = fireAlarmHeat.status;
    if (alarmVerdict.asks > 0) {
      const seen = alarmVerdict.lastWitnessed === true;
      overlayText = withOverlaySegment(
        overlayText,
        "alarm:",
        `alarm: +${String(alarmVerdict.lastAppliedDelta)} ${seen ? "seen" : "unseen"}` +
          ` · monitor r${alarmVerdict.lastSightRadius.toFixed(1)}m` +
          `${fireAlarm.wiring.status.ringing ? " · ringing" : ""}`,
      );
    }
    // VIS-001 (gate 4): `draws:` — the route the shell's two character subjects took, glTF or labelled capsule, and
    // which kind of "not there" a capsule stands for. `chars:` below counts what actually rides the rig; this is the
    // shell's own decision, and it is the character line that stays legible when the renderer cannot answer at all
    // (the mock adapter, a disposed one). Ahead of `audio:` and `input:` for INP-001's slice reason — that
    // assertion reads its own segment to the end of the line.
    if (characterNotes.length > 0) {
      overlayText = withOverlaySegment(
        overlayText,
        "draws:",
        `draws: ${characterVisualLine(characterNotes)}`,
      );
    }
    // CORE-003: the panel's own visibility and what decided it. `(save)` versus `(?debug=, unrecorded)` is the
    // half the panel cannot tell from its own `hidden` attribute — a saved `false` and a first-run default `false`
    // look identical on screen, and the packet asks which of the two a viewer is looking at. Swapped in ahead of
    // `audio:` and `input:` for the reason `interact:` gives above: INP-001's assertion reads its segment to the
    // end of the line, so a segment the shell appends must land in front of it. The state is the same variable the
    // toggle writes, not a re-derivation, so the panel and the segment cannot disagree.
    overlayText = withOverlaySegment(
      overlayText,
      "debug:",
      debugOverlaySegment(save.current().settings.showDebugOverlay, showDebugOverlay),
    );
    overlayText = withOverlaySegment(overlayText, "audio:", audioOverlaySegment(audio));
    overlayText = withOverlaySegment(overlayText, "input:", inputOverlaySegment());
    // RNDR-005 (R5-5): `chars:` is suppressed when the renderer cannot answer (see `characterVisualReport`)
    // rather than shown as zeroes, so a boot onto the mock renderer keeps the line it has always had.
    const characterReport = characterVisualReport();
    if (characterReport !== null) {
      overlayText = withOverlaySegment(
        overlayText,
        "chars:",
        characterOverlaySegment(characterReport),
      );
    }
    // DEV-001: written through the panel-aware helper rather than straight onto `textContent`, because the
    // parkable panel now lives inside this same root. Direct assignment would take the panel's markup with
    // it every tick — or, on a fake root that is a bare `{ textContent }` object, work as it always has.
    // Same string, same segment order, same `debugRoot.hidden` gate above and below; only the destination
    // element is chosen. `boot.test.ts`'s overlay assertions read `textContent` and keep passing on both
    // paths, which is the compatibility clause of this packet.
    writeDebugOverlay(deps.debugRoot, overlayText);
    if (deps.debugErrorRoot) {
      deps.debugErrorRoot.textContent = formatDebugOverlayError(status.lastError);
    }
    // AUTH-004 (D-803): the corner chip rides the same per-frame path as the overlay line, deliberately *after*
    // `writeDebugOverlay` rather than inside it — the chip is a separate element outside `#debug-root`, so the
    // `showDebugOverlay` gate that hides the panel does not hide it. A developer watching the game, panel closed,
    // still gets the state word and its colour; that is the half of the decision this row is about.
    paintAuthorityCue();
    // CRWD-004: the crowd chip rides the same path for the same reason — see {@link paintCrowdCue}.
    paintCrowdCue();
  };

  return {
    bus,
    get renderer(): IRenderer {
      // A getter, not the value: `main.ts`'s resize handler and `__rbr2__` both read the
      // renderer through the handle, and a D-714 rebuild swaps the adapter underneath them.
      return renderer;
    },
    physics,
    heat,
    // SCI-001: the accumulator itself, not a copy of the number. `value()` is what the overlay printed on the last
    // frame, and `add`/`award` are how `boot.test.ts` drives the score clause of this row's exit gate — the same
    // reason `heat` is on the handle and `boot.test.ts:886` calls `heat.addHeat(1, "test.trick")`.
    score,
    playerMovement,
    // PRNK-002. The registry is handed over through `prankRegistryFor`'s one-method view on purpose: the field is
    // there so a test can see which pack records reached the executor, not so anything outside `apps/web` can call
    // `start`/`register` and be a second start path (D-743 forbids exactly that).
    prankRegistry: prankRegistryFor(prankExecutor),
    // DEV-001: the panel's prank row. `definitions()` is the executor's own list, so the select can only
    // offer a record whose gates a `start` will actually judge. The array is the executor's live registry
    // order and is read-only by type; the panel copies it into its own list of ids and never sorts it.
    debugPrankDefinitions: () => prankExecutor.definitions(),
    debugFirePrank: (prankId = FIRE_ALARM_PRANK_ID) => {
      // Everything past the id is read off the record and the world, never handed in by the caller: the verb
      // and prop the definition names, the player's live position for the range gate. A call therefore asks
      // "may this player pull this station right now", which is the question whose answer the panel prints.
      if (!isPrankRecordId(prankId)) return `refused: not_registered (${prankId})`;
      const definition = prankExecutor.definition(prankId);
      // `start` answers an unregistered id by throwing (`pranks/executor.ts:351-355`), so an id the pack
      // never authored is settled here. The panel can only offer registered ones, which makes reaching this
      // line a hand-typed dev-console call — worth a word back, not an exception through a click handler.
      if (definition === undefined) return `refused: not_registered (${prankId})`;
      const propId = definition.requiredProps[0];
      const verb = definition.triggerVerb;
      const result = prankExecutor.start(prankId, {
        position: physics.world.getTransform(PLAYER_ENTITY_ID).position,
        ...(propId === undefined ? {} : { propId }),
        ...(verb === undefined ? {} : { verb }),
      });
      // The gates are the executor's own, so a refusal is a real rule (`not_in_range`, `cooldown`,
      // `already_active`, …) reported by the system that owns it rather than a shell guess about it.
      if (!result.ok) return `refused: ${result.refusal} (${prankId})`;
      // DEV-001's spec pairs the start with `finishActive()`: it drains the accepted run's stages
      // (`executor.ts:406-412`), so the React stage's score award and the heat write land inside the click.
      // A panel that only started a run would show nothing in its readouts, and it has no fixed-loop seam to
      // advance one with. The production path is untouched — the interaction prompt still starts a run the
      // loop walks stage by stage (D-743).
      const finished = prankExecutor.finishActive();
      const awarded = finished?.awardedPoints ?? result.run.awardedPoints;
      return `fired ${result.run.definition.id} (+${String(awarded)} pts)`;
    },
    // AUTH-004 (D-803): the panel's authority row. The three seams read and write one `authorityOverride` above
    // and nothing else, which is the whole mechanism — see that declaration for why forcing is a reporting
    // change and not a transition, and `docs/ws7/02_change_requests.md` CR-7-1 for why the shell cannot make the
    // real one from here.
    debugAuthorityStates: () => AUTHORITY_FORCE_STATES,
    debugAuthorityState: () => authorityStateText(),
    debugForceAuthorityState: (state: string) => {
      // A word outside the three is a typo, and it is answered as one before anything is consulted: a caller
      // that typed `chace` into a dev console should not be told the zone has no monitor.
      if (!isAuthorityForceState(state)) return `refused: not_an_authority_state (${state})`;
      if (!authorityOnScreen()) return `refused: no authority on screen (${state})`;
      authorityOverride = state;
      // Paint now, rather than on the loop's next frame: the row's outcome string and the corner chip are meant
      // to be the same fact, and a chip that lagged a click by a frame reads as a second, contradicting readout.
      paintAuthorityCue();
      return `forced ${state} · ${patrol.snapshot().entityId} · reporting only (no transition, no events)`;
    },
    // CRWD-004: the DEV status row's crowd text. It forwards {@link crowdPresenceLine} rather than letting
    // `main.ts` format `crowd.snapshot()` beside it, so the row and the `crowd:` overlay segment cannot drift.
    debugCrowdStatus: () => crowdPresenceLine(crowdPresenceFacts()),
    interaction: interactionPrompt,
    crowd,
    patrol,
    // LOOP-001: the resolved pose itself, for the debug slice's first stage. One wiring site, no second resolver —
    // this is the same object `spawn:`'s report line above was worded from.
    spawnPlacement,
    save,
    hud,
    cutscene,
    input,
    audio,
    // AUD-002: the director itself, not a copy of its numbers — `boot.test.ts` reads `snapshot()` to prove the four
    // subscriptions and the one mute path without reaching into the adapter, and it is the object `dispose()` below
    // releases, which is the plain reason the handle has to hold it.
    music: musicDirector,
    // BARK-002: the director itself, for the two reasons `music`'s comment names — `dispose()` below
    // releases the bump-port listener and the `prank.effect` subscription through it before the adapter
    // it calls, and `boot.test.ts` reads `stats()` rather than counting adapter calls.
    barks: barkDirector,
    report: {
      reached,
      backend: capability.backend,
      qualityTier: capability.qualityTier,
      physicsWasmLoaded: physicsStatus.wasmLoaded,
      messages,
    },
    get loop(): FixedLoop | null {
      return loop;
    },
    saveStatus: (): SaveStatus => saveStore.status(),
    resize: (width: number, height: number, dpr: number): void => {
      lastSurface = { width, height, dpr };
      renderer.resize(width, height, dpr);
    },
    start: (overrides = {}) => {
      if (loop !== null) {
        throw new Error("boot(): start() called twice; stop the running loop first");
      }
      // The loop's step and the adapter's `world.timestep` must agree, so both derive
      // from DEFAULT_FIXED_STEP_HZ (game-core's SIM_STEP_HZ is the same 60 Hz, D-708).
      const fixedStepMs = overrides.fixedStepMs ?? 1000 / DEFAULT_FIXED_STEP_HZ;
      const active = createFixedLoop({
        fixedStepMs,
        maxStepsPerFrame: overrides.maxStepsPerFrame,
        now: overrides.now,
        requestFrame: overrides.requestFrame,
        cancelFrame: overrides.cancelFrame,
        systems: loopSystems,
        onFrame: (info: FixedFrameInfo): void => {
          // One render per animation frame, interpolated against the last tick (D-708).
          // `update` and `render` both take the frame: the old boot called `update` once
          // per tick inside the accumulator, which made the alpha meaningless — the
          // interpolation factor only means something per frame.
          //
          // D-708 also means the camera is render-side state that game-core's loop never
          // sees (Note 7), so it is built here, from the player's authoritative transform as
          // of this tick. Re-describing the player every frame is what feeds the adapter's
          // interpolation buffer; the capsule's geometry is only rebuilt when a descriptor
          // key actually changes (entity-visuals.ts).
          //
          // While a device-loss recovery is in flight the frame is held rather than pushed at
          // a dead device; the tick and the panel above it keep running (see
          // recoverFromDeviceLoss).
          // CUT-001: the timeline steps from the frame callback rather than a tick — a cutscene is what
          // freezes sim time, so a tick-driven timeline could never advance while it plays. Outside the
          // `recovering` guard: advancing a timeline is not a GPU call (see the gate below).
          //
          // CUT-002 moved it to the top of the callback: `cutscene-screen.ts`'s contract is that a step and
          // the card it puts up reach the same frame, and the camera park's `sendCameraCommand` lands on the
          // rig at the start of the *next* `renderer.update` (packages/render-three/src/camera-history.ts) —
          // which is the only ordering the camera itself asks for, so nothing here has to race the composite.
          cutscene.advance(info.frameMs);
          // AUD-002: the two synthesised beds, pumped once per rendered frame. Outside the `recovering` guard below for
          // the same reason the timeline is: neither the context clock nor the scheduler touches the GPU, so a lost
          // device is no reason for the score to stop. `pumpMusic` holds the three rules this call obeys.
          pumpMusic();
          // PRNK-003: the fire alarm's ring — the lamp's half-periods and the ten-second cutoff — advances on frame
          // time, held at zero while the simulation is paused. The gate is boot's rather than the wiring's because the
          // wiring owns no clock (D-764: it is pumped, like the timeline and the beds above), and the condition is the
          // same one `simulationGate` closes the fixed loop on — which is also what stops a bell ringing on through a
          // cutscene that has ducked the `sfx` strip (AUD-002's rule 3).
          fireAlarm.update(cutscene.simulationPaused ? 0 : info.frameMs);
          // PRNK-006: the alarm's claim on the reported authority state ages on the same clock behind the same gate,
          // so the bell and the monitor cool off on one frame. Deliberately the frame delta and not the fixed-step
          // one: the cue is presentation, and like the ring it should hold still when the world does.
          prankAuthorityLink.link.update(cutscene.simulationPaused ? 0 : info.frameMs);
          // Then the presentation, in the order its effects depend on the shot. Clearing whenever the manager
          // is not `playing` is what stops a skipped or finished timeline from holding a card up, a veil over
          // the canvas, or the rig parked (packages/cutscene/src/shot.ts rule 2).
          if (cutscene.state !== "playing") cutsceneShots.clear();
          const cutsceneShot = cutsceneShots.shot;
          cutsceneScreen?.sync(cutsceneShot);
          // Ahead of the composite below on purpose: the frame re-describes the player's framing every frame,
          // and the park's release commands (`setPreset` back to the player, then their wheel distance) want
          // to be the last commands in the queue the next `update` drains.
          cutsceneCameraPark.sync(cutsceneShot);
          if (!recovering) {
            const player = physics.world.getTransform(PLAYER_ENTITY_ID);
            // PLY-005: the pack says what the player's body is drawn as — `playerAssetId` is the `char.*` id of
            // the record it marks `playerCharacter`, and no character name in this file picks it. The same body
            // transform is re-described either way, and only this entity's copy of it is dropped to its feet
            // (`playerCharacterRenderEntity`): the framing below keeps reading the raw centre, so dressing the
            // player does not move the lens (acceptance test 9).
            // PLY-007: the stance comes off the intent the movement system emitted, not off `input.held
            // ("crouch")` — the same object that zeroed the speed says the body is crouched, so the pose and
            // the motion cannot drift into disagreeing about it. `lastIntent()` is null before the first tick,
            // which reads as standing.
            const playerStance: CharacterStance =
              playerMovement.lastIntent()?.crouch === true ? "crouch" : "stand";
            // VIS-001: the primitive is the deployment's answer as much as the pack's. A bound body whose bytes
            // the character asset source serves is its glTF; a bound body the source says is not there is the
            // labelled capsule fallback; a pack that binds nothing keeps PLY-005's physics capsule. An unanswered
            // probe is the glTF route — see the `characterAssetVerdicts` note above for why unknown is never a
            // placeholder. Either way it stays one entity under `PLAYER_ENTITY_ID`.
            const playerDrawAsset =
              playerAssetId !== null && characterAssetIsServed(playerAssetId) ? playerAssetId : null;
            renderer.createOrUpdateEntity(
              playerDrawAsset === null
                ? playerRenderEntity(PLAYER_ENTITY_ID, player, playerStance)
                : playerCharacterRenderEntity(PLAYER_ENTITY_ID, playerDrawAsset, player, playerStance),
            );
            // CRWD-001 (SC-7): the students, re-described every frame. The crowd system ticks in the fixed loop
            // and makes no renderer call of its own, so this is the only place its positions reach the screen —
            // and it is a re-describe rather than a spawn for the player's reason: the adapter keeps one visual
            // per entity id and interpolates between descriptors (`entity-visuals.ts`), so a student that is not
            // re-described is a student standing where it was last drawn.
            //
            // Removals ride the same frame, not a later one: `snapshot().removed` names the ids the *last tick*
            // retired (`crowd-system.ts`'s tick step 1), and the sim holds that list until its next tick, so a
            // render-only frame with no tick behind it re-sends a removal that has already landed. That is
            // harmless by the adapter's own contract — `removeEntity` on an id it never saw or has already
            // dropped does not throw (`render-three.ts:692`, pinned at `render-three.test.ts:330`) — and it is
            // why there is no bookkeeping here to send each removal exactly once.
            //
            // Outside the sim's ordering on purpose: positions first, retirements second. A retiring id and a
            // fresh id never collide in one snapshot (a slot is refilled a tick after it empties), so the two
            // loops cannot race, and inventing a guard for that would be a second statement of a rule the system
            // already owns.
            const crowdFrame = crowd.snapshot();
            const crowdEntities = crowdCharacterEntities(crowdFrame.members, {
              assetId: crowdAssetId,
            });
            for (const entity of crowdEntities) {
              renderer.createOrUpdateEntity(entity);
            }
            // CRWD-004: what this frame actually handed the renderer, counted from the same array the writes were
            // made from. It is the presence chip's only renderer-side evidence, so that it can contradict the
            // count the status row prints instead of echoing it.
            crowdDrawnCount = crowdEntities.length;
            for (const removedId of crowdFrame.removed) {
              renderer.removeEntity(removedId);
            }
            // AUTH-001 (exit gate 2): one authority, re-described every frame from its own snapshot. The descriptor
            // carries the character record's id — the same id `placedNpcs` wrote once at mount for a statically
            // placed hall monitor — so this is that character moving, not a second body appearing beside it: D-748's
            // "exactly one authority entity" and PLY-005's one-subject-one-entity rule read together, and the reason
            // the system is built with the record's id rather than a synthetic one. Like the crowd's, this is a
            // re-describe and not a spawn: the adapter keeps one visual per entity id and interpolates between
            // descriptors (`entity-visuals.ts`), which is what makes the walk read as a walk at 60 fps on a 60 Hz
            // loop rather than as three hops along the leg.
            //
            // Rendered only while the route is live. An inert patrol — a zone that authored no block, or a block
            // naming a record the pack does not carry — must not park an authority at the origin and overwrite where
            // PLY-005 placed it; the mount write stands, and the boot line says who is not patrolling.
            if (patrolDraw !== null) {
              renderer.createOrUpdateEntity(
                patrolCharacterRenderEntity(patrol.snapshot(), {
                  ...patrolDraw,
                  // VIS-001: the deployment's answer overrides the pack's binding. `null` routes the builder to
                  // the labelled fallback capsule; the entity id and the route position stay the authority's own,
                  // so a missing body changes what the one monitor is drawn from, never how many there are (D-748).
                  assetId: characterAssetIsServed(patrolDraw.assetId) ? patrolDraw.assetId : null,
                  // AUTH-004: the one descriptor field a forced state touches — the debug label. The renderer
                  // draws no label text today (`render-three.ts:1073` registers labels but ships no sprite
                  // pipeline), and `RenderEntity.color` paints built primitives rather than a glTF rig's
                  // materials, so this is the seam an inspector or a future label pipeline reads; the state the
                  // player and the developer see is the chip `paintAuthorityCue` writes. The entity id, the mesh
                  // and the transform are `patrolDraw` and the snapshot's, untouched — a forced chase must not
                  // move, tint or duplicate the body (packet falsifier).
                  debugLabel: authorityEntityLabel(
                    patrolDraw.debugLabel,
                    // PRNK-006: the same seam with one more claimant. `claimedAuthorityState` is what decides whether
                    // the label carries a state word at all — when the machine is the one talking, the label stays
                    // bare, exactly as AUTH-001 shipped it.
                    claimedAuthorityState(authorityReport(patrol.snapshot())),
                  ),
                }),
              );
            }
            // AUTH-005: the same reported state, readable in the world rather than only on the chip — a state
            // disc on the floor under the monitor and, once the physics world can answer, a sight beacon over its
            // head. This is the packet's whole boot-side footprint: one call, beside the descriptor write it
            // shares an anchor and an override with. Every choice it makes (which colour, how big, when to draw
            // nothing, what an unanswerable sight question looks like) lives in `authority-feedback.ts` and is
            // tested there.
            //
            // The facts are the pair `paintAuthorityCue` reads — `authorityReport(snapshot())`, behind
            // `authorityOnScreen()` — so the chip and the world cannot disagree, and a forced `chase` reaches the
            // scene on the next rendered frame while the state machine stays unconstructed (CR-7-1): the disc is
            // presentation, and a debug click still cannot cause a catch (AUTH-004's falsifier, inherited).
            //
            // PRNK-006: this is the disc a pulled alarm grows and re-colours. It is the packet's visible reaction —
            // the same `fx.authority_state_marker` AUTH-005 owns, whose size and colour are that file's `patrol` /
            // `suspicious` / `chase` table read with `suspicious` in its place. No new entity namespace, no second
            // marker, and `PatrolRouteSnapshot.state` never learns about any of it.
            const authorityCueFrame = authorityOnScreen() ? patrol.snapshot() : null;
            const authorityCueReport =
              authorityCueFrame === null ? null : authorityReport(authorityCueFrame);
            applyAuthorityWorldCue(
              { renderer, physics: physics.world },
              {
                state: authorityCueReport?.state ?? null,
                forced: authorityCueReport !== null && authorityCueReport.claim === "panel",
                anchor: authorityCueFrame === null ? null : authorityCueFrame.position,
                authorityEntityId: authorityCueFrame === null ? null : authorityCueFrame.entityId,
                playerPosition: player.position,
                playerEntityId: PLAYER_ENTITY_ID,
              },
            );
            // RNDR-004's half of the ownership pair: the frame still carries a complete `CameraState`,
            // because `RenderFrame.camera` requires one and a renderer with no rig of its own must keep
            // working off it, but the framing in it is the boot preset re-described, not a claim. Once the
            // rig holds framing the adapter reads `target` off this state and ignores the angles, so boot
            // keeps owning the player's position (D-732) and nothing else.
            const frame = {
              tick: info.tick,
              alpha: info.alpha,
              camera: playerCameraFraming(player, cameraFraming.presetId),
            };
            renderer.update(frame);
            renderer.render(frame);
          }
          renderOverlay(info, fixedStepMs);
          // UI-001: the HUD's expiry sweep runs once per rendered frame, never per tick — popups,
          // prompts and subtitles are display state, and the bus has no "popup finished" event a
          // system could expire them from (UI-001 Note 7). It sits outside the `recovering` guard:
          // the HUD is DOM, so a lost GPU device is no reason for it to go stale.
          hud?.frame();
        },
      });
      loop = active;
      active.start();
      return (): void => {
        active.stop();
        if (loop === active) loop = null;
      };
    },
    dispose: () => {
      // Stop the frame pump before the adapters: a disposed renderer throws on the next
      // frame, and a leaked rAF handle outlives a hot reload. `disposed` is what an in-flight
      // device-loss rebuild checks before it hands a new adapter to this handle.
      disposed = true;
      loop?.stop();
      loop = null;
      // INP-001: the input listeners go immediately after the frame pump stops. A key still held when the
      // shell tears down would otherwise keep writing action state into a handle nobody owns, and `main.ts`
      // re-`boot()`s on hot reload — without this every reload stacks a second set of keyboard listeners on
      // the same `window`, which reads as double presses.
      input.detach();
      // PLY-003: the pointer-lock listener goes with the adapter's own, for the same hot-reload reason —
      // `main.ts` re-`boot()`s on reload, and a second canvas listener would fire a second `requestPointerLock`
      // per click on a canvas whose game has already been thrown away.
      pointerLock.dispose();
      // BARK-001: the audio dispatcher's two subscriptions come up here rather than down with
      // `unsubscribePrankEffect` below, because what they send to is `audio`, disposed two lines later — UI-001's
      // ordering rule is listeners before the adapter they call, and a `prank.effect` still in flight after
      // `audio.dispose()` would ask a closed graph for a voice.
      unsubscribePrankAudio();
      // PRNK-003: the alarm's `prank.effect` listener and its bell voice come down with the dispatcher's, under the
      // same rule — both call into `audio`, so they go before `audio.dispose()`, and the lamp goes dark with them.
      fireAlarm.dispose();
      // PRNK-006: the link's `prank.effect` listener comes down with the alarm's. It calls nothing — no audio, no
      // renderer — so its place in the order is not a use-after-dispose guard; it is `main.ts`'s hot re-boot, which
      // would otherwise stack a second claimant on the bus and let two windows extend a reaction one alarm owns.
      prankAuthorityLink.dispose();
      // BARK-002: the same ordering rule as the line above, three ways. The dev key goes first because
      // it is a DOM listener and `main.ts` re-boots on hot reload — a second KeyB bind would double
      // every debug bark. The bump port's listener and the director's own bus subscription go next: both
      // *call* `audio` (`playBark`), so a bump or a `prank.effect` still in flight after `audio.dispose()`
      // would ask a closed graph for a voice (UI-001: listeners before the adapter they send to). All
      // three are idempotent, like everything else in this block (D5).
      offDevBarkKey?.();
      offCrowdBump();
      barkDirector.dispose();
      // AUD-001: the gesture listeners go with the other page listeners for the same hot-reload reason — a click
      // still attached after `main.ts` re-boots would call `unlock()` on a graph that has already been torn down.
      // Then the adapter itself: `dispose()` closes the `AudioContext`, and a context left open across reloads is a
      // resource the page has no owner for. Both are idempotent and neither throws (D5, D9).
      audioGate.detach();
      // AUD-002: the director goes with the other bus listeners, before the adapter it talks to — it is a listener that
      // *calls* `audio` (duck, restore, stop both beds), so a `prank.effect` still in flight after `audio.dispose()`
      // would ask a closed graph for a bed. `dispose()` releases the duck, stops both beds and drops all four
      // subscriptions, and is idempotent like the line after it (D5).
      musicDirector.dispose();
      audio.dispose();

      // PLY-004: `playerMovement` gets no line here because it has nothing to release — no listener, timer or
      // DOM node, only a last-intent and a facing value. Both of its ports are torn down by the lines around
      // it (the input manager above, the Rapier world below), which is what a plain tick system owes.
      // The HUD before the renderer: it holds bus subscriptions, and tearing it down while events
      // could still arrive would leave listeners on a dead overlay (UI-001).
      // CUT-002 ahead of everything else here: the trigger is a bus listener, the park may be holding the rig
      // on a cutscene preset, and the screen may be holding a veil over the canvas. Left behind, the veil is a
      // page-wide dead click target and the parked framing is a camera the player cannot get back — and
      // `main.ts` re-boots on hot reload, so a leaked veil would be permanent, not one reload's worth. The park
      // goes before the renderer it sends to, for the same reason the HUD goes before it (UI-001).
      // PRNK-002: a bus listener like the cutscene trigger's, and released for the same reason — `main.ts` re-boots
      // on hot reload, and a listener left behind would spawn VFX from the dead mount's renderer into whichever
      // adapter is mounted next. It goes first among these because it is the only one that touches `renderer`
      // without owning it (UI-001's ordering rule: listeners before the thing they send to).
      unsubscribePrankEffect();
      unsubscribeCutsceneTrigger();
      cutsceneShots.clear();
      cutsceneCameraPark.dispose();
      cutsceneScreen?.dispose();
      // The cutscene before the HUD: the manager holds a bus subscription and can be holding the
      // simulation gate shut, and either left behind outlives this handle as a hidden pause.
      cutscene.dispose();
      hud?.dispose();
      renderer.dispose();
      // And the zone geometry that adapter mounted (WRLD-004): boot owns both lifetimes, so freeing the
      // builder here is the difference between "the page can be thrown away" and "it can be re-mounted".
      propStubSources.get(renderer)?.source.dispose();
      // Frees the Rapier world's WASM handles; a booted game left alive across a
      // hot reload would otherwise leak one world per reload.
      physics.world.dispose();
    },
  };
}

/**
 * Whether the debug overlay panel is mounted, per 07:131 step 4 ("load save — settings
 * first"): the loaded envelope's `settings.showDebugOverlay` is the shipped switch and
 * wins whenever it is present, in both directions. The `?debug=` default therefore only
 * applies to a save that never recorded the setting (a first run, or a save written by an
 * older build), so a user who turned the panel off keeps it off after a reload. Lives in
 * the composition root rather than `main.ts` so the rule is unit-testable: `main.ts` runs
 * `main()` on import and cannot be imported by a test.
 */
export function resolveShowDebugOverlay(saved: boolean | undefined, devDefault: boolean): boolean {
  return saved ?? devDefault;
}

/**
 * CORE-003: the overlay's `debug:` segment — the panel's own visibility plus the source that decided it, in the
 * wording `docs/ws6/01_sequence.md` §6 fixes: `debug: on (save)` / `debug: off (save)` once the save carries a
 * value, `debug: on (?debug=, unrecorded)` / `debug: off (?debug=, unrecorded)` while it does not. The source is
 * the part a viewer cannot recover from the screen: a saved `false` and a first-run default `false` paint the
 * same `off`, and the packet wants the panel to say which of the two is showing. `savedSetting` is read from the
 * live envelope rather than carried from boot time, so the label follows any other write path
 * (`?quality=`-style flag writes, a save loaded by a later packet) the way the `save:` segment already does.
 */
export function debugOverlaySegment(savedSetting: boolean | undefined, visible: boolean): string {
  const source = savedSetting === undefined ? "?debug=, unrecorded" : "save";
  return `debug: ${visible ? "on" : "off"} (${source})`;
}

/**
 * Clock seam for driving the fixed loop by hand: the integration project runs in `node`
 * (vitest.integration.config.ts), which has no `requestAnimationFrame`. Everything that
 * decides *when* a frame happens is injectable in `createFixedLoop`, so `GameHandle.start`
 * forwards these five and nothing else — the systems registered on the loop are the
 * composition root's decision, not the test's.
 */
export interface DriverLoopOverrides {
  /** Fixed-step period in ms. Defaults to `1000 / DEFAULT_FIXED_STEP_HZ`.
   * Tests pass an exact integer so tick counts never depend on float rounding. */
  readonly fixedStepMs?: number;
  /** Spiral-of-death cap; defaults to game-core's loop default (5 steps). */
  readonly maxStepsPerFrame?: number;
  readonly now?: () => number;
  readonly requestFrame?: (callback: (timeMs: number) => void) => number;
  readonly cancelFrame?: (frameHandle: number) => void;
}

/**
 * An axis to two decimals for the overlay's `move` readout, with `-0` folded to `0` — a vector that came
 * back from `0 - 0` is `-0` in JS, and `(-0).toFixed(2)` is the string `-0.00`, which reads as a sign the
 * player never gave (INP-001's manual check is exactly "does `W` give negative `z`").
 */
function formatAxis(value: number): string {
  return value === 0 ? "0.00" : value.toFixed(2);
}

/**
 * The `save-loaded` stage message, built from the adapter's own status rather than a
 * guess: 07:389 wants save status readable, and the boot log is where a developer looks
 * first. `lastError` is quoted in full here — unlike the overlay, this line is not
 * competing with an fps counter for width.
 */
function describeSaveLoad(envelope: SaveEnvelope | null, status: SaveStatus): string {
  if (!status.available) {
    return "storage unavailable; starting from defaults, saving is disabled";
  }
  if (envelope !== null) {
    const currentZone = envelope.progress.currentZoneId;
    const zone = currentZone === undefined ? "" : ` in ${currentZone}`;
    const overlay =
      envelope.settings.showDebugOverlay === undefined
        ? ""
        : `, debug overlay ${envelope.settings.showDebugOverlay ? "on" : "off"}`;
    const stamp = status.lastWrittenAt === null ? "" : ` (saved ${status.lastWrittenAt})`;
    return `loaded v${envelope.version}${zone}${overlay}${stamp}`;
  }
  if (status.lastError !== null) {
    // Corrupt, unreadable or from a newer build: the envelope is refused, not repaired,
    // and the raw bytes stay put (local-save-store.ts, packet Note 5).
    return `save refused: ${status.lastError}; starting from defaults`;
  }
  return "no save found; starting from defaults";
}
