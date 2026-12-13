import type {
  BootDependencies,
  BootReport,
  CameraState,
  CharacterDesc,
  EntityId,
  IPhysics,
  IRenderer,
  PhysicsStatus,
  RendererCapability,
  SaveEnvelope,
  SaveStatus,
  Transform,
  Vector3,
} from "@rbr2/shared";
import { DEFAULT_FIXED_STEP_HZ, DEFAULT_GRAVITY } from "@rbr2/shared";
import {
  GameEventBus,
  createFixedLoop,
  createHeatSystem,
  createLocalSaveStore,
  createSaveService,
  debugOverlayIdentity,
  formatDebugOverlay,
  formatDebugOverlayError,
  type FixedFrameInfo,
  type FixedLoop,
  type FixedLoopSystem,
  type HeatSystem,
  type SaveService,
  type StorageLike,
} from "@rbr2/game-core";
import { PHYSICS_BACKEND, PLAYER_CAPSULE, createPhysics } from "@rbr2/physics-rapier";
import { detectRenderer, type CapabilityProbe } from "./capability";
import { PlaceholderRenderer } from "./placeholder-renderer";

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
  readonly save: SaveService;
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
  dispose(): void;
}

/**
 * `IPhysics` plus the members both shipped adapters carry and the boot shell needs.
 *
 * `PhysicsStatus` is documented in `packages/shared/src/physics.ts` as "a debug
 * helper, not contract", so it is deliberately absent from `IPhysics` — yet the boot
 * report's `physicsWasmLoaded` and the overlay's physics line both need it. So does
 * the read-back pair: `RapierPhysics` and `MockPhysics` both answer `getTransform` /
 * `getVelocity`, and neither is on `IPhysics`. Adding them would be a
 * `packages/shared` edit, which GRND-001's no-touch list and D-813 forbid, so the
 * composition root widens the contract locally and GRND-001b's PR files the
 * shared-interface change request.
 */
export type PhysicsWorld = IPhysics & {
  status(): PhysicsStatus;
  getTransform(id: EntityId): Transform;
  getVelocity(id: EntityId): Vector3;
};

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
  readonly createRenderer?: (capability: RendererCapability) => IRenderer;
  readonly createPhysics?: () => PhysicsBinding;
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

/** The default physics stage: the one Rapier implementation the engine ships. */
const defaultPhysicsBinding = (): PhysicsBinding => ({
  backend: PHYSICS_BACKEND,
  world: createPhysics(),
});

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
  let reached: BootReport["reached"] = "shell-mounted";

  const record = (stage: BootReport["reached"], message: string): void => {
    reached = stage;
    messages.push(`${stage}: ${message}`);
  };

  record("shell-mounted", "DOM shell mounted");

  // 2. Input — no Wave 1 packet owns this yet (change request CR-1).
  record("input-initialised", "not implemented; input package stubbed");

  // 3. UI — UI-001 pending.
  record("ui-initialised", "not implemented; ui package stubbed");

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

  // 5. Audio user-gesture gate — audio packets pending.
  record("audio-gate", "not implemented; deferred to first user gesture");

  // 6. Init renderer (WebGPU -> WebGL2) and content.
  const capability = await detectRenderer({
    ...(deps.forceBackend ? { forceBackend: deps.forceBackend } : {}),
    ...(deps.reducedQuality ? { forceQualityTier: "low" as const } : {}),
    ...(deps.capabilityProbe ? { probe: deps.capabilityProbe } : {}),
  });

  const createRenderer =
    deps.createRenderer ??
    ((cap: RendererCapability): IRenderer => new PlaceholderRenderer(cap.backend, cap.qualityTier));
  const renderer: IRenderer = createRenderer(capability);
  await renderer.init(deps.canvas, {
    qualityTier: capability.qualityTier,
    onStatus: (message: string) => messages.push(`renderer: ${message}`),
  });
  // One identity function for the boot log and the overlay (game-core owns it as of
  // CORE-001), so the two surfaces can no longer print different answers.
  record(
    "renderer-detected",
    `${debugOverlayIdentity(capability.backend, capability.qualityTier)} — ${capability.reason}`,
  );

  record("content-loaded", "no content loaded; content package stubbed");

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
  const physicsStatus = physics.world.status();
  record(
    "physics-loaded",
    `${physics.backend} · bodies ${physicsStatus.bodyCount} · ${physicsStatus.stepHz} Hz`,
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

  // D-708: the camera is render-side state. game-core's loop has no idea a renderer
  // exists (Note 7), so the composition root holds it and passes it to `update`/`render`.
  const camera: CameraState = {
    target: { x: 0, y: 0, z: 0 },
    distance: 6,
    yaw: 0,
    pitch: -0.25,
    fieldOfViewDeg: 60,
  };

  let loop: FixedLoop | null = null;

  /**
   * The overlay line, rebuilt every rendered frame through game-core's formatter — the
   * hand-rolled string and the local `identityOf` are gone (07:389's field list is now
   * the formatter's contract, asserted in `debug-overlay.test.ts`).
   */
  const renderOverlay = (info: FixedFrameInfo, fixedStepMs: number): void => {
    const status = saveStore.status();
    const world = physics.world.status();
    deps.debugRoot.textContent = formatDebugOverlay({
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
      // Reserved: PRNK-001 owns score emitters, AUTH-001 the authority states, and the
      // content validator's live count is CONTENT's — the formatter prints n/a / none.
      score: null,
      authorities: null,
      contentErrors: null,
      save: status,
    });
    if (deps.debugErrorRoot) {
      deps.debugErrorRoot.textContent = formatDebugOverlayError(status.lastError);
    }
  };

  return {
    bus,
    renderer,
    physics,
    heat,
    save,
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
        systems: [physicsSystem, heat],
        onFrame: (info: FixedFrameInfo): void => {
          // One render per animation frame, interpolated against the last tick (D-708).
          // `update` and `render` both take the frame: the old boot called `update` once
          // per tick inside the accumulator, which made the alpha meaningless — the
          // interpolation factor only means something per frame.
          const frame = { tick: info.tick, alpha: info.alpha, camera };
          renderer.update(frame);
          renderer.render(frame);
          renderOverlay(info, fixedStepMs);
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
      // frame, and a leaked rAF handle outlives a hot reload.
      loop?.stop();
      loop = null;
      renderer.dispose();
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
