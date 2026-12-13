import type {
  BootDependencies,
  BootReport,
  CharacterDesc,
  EntityId,
  EventBus,
  IPhysics,
  IRenderer,
  PhysicsStatus,
  QualityTier,
  RendererBackend,
  RendererCapability,
  Transform,
  Vector3,
} from "@rbr2/shared";
import { DEFAULT_FIXED_STEP_HZ, DEFAULT_GRAVITY } from "@rbr2/shared";
import { PHYSICS_BACKEND, PLAYER_CAPSULE, createPhysics } from "@rbr2/physics-rapier";
import { detectRenderer, type CapabilityProbe } from "./capability";
import { PlaceholderRenderer } from "./placeholder-renderer";
import { TemporaryEventBus } from "./temporary-event-bus";

/**
 * Boot sequence.
 *
 * Follows the canonical order in 07_TECH_ARCHITECTURE.md "Boot sequence".
 * Stages not yet owned by a delivered package are explicit no-op records rather
 * than silent gaps, so the boot report shows exactly how far the game got.
 */

export interface GameHandle {
  readonly bus: EventBus;
  readonly renderer: IRenderer;
  readonly physics: PhysicsBinding;
  readonly report: BootReport;
  /**
   * Start the fixed-step driver loop. Returns a stop function.
   *
   * `overrides` exists so the integration project can drive the loop off an injected
   * clock instead of `requestAnimationFrame`/`performance.now`, which `node` does not
   * have. Production calls it with no arguments.
   */
  start(overrides?: DriverLoopOverrides): () => void;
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

/** The slice of the physics stage the driver loop uses: drive it, report on it. */
export interface PhysicsDriver {
  readonly backend: string;
  step(dt: number): void;
  status(): PhysicsStatus;
}

/**
 * `BootDependencies` (packages/shared, Architecture-owned) has no seam for
 * substituting adapters, and GRND-001's no-touch list forbids widening it, so the
 * injection points live on the composition root's own options type. Production
 * passes none of these and gets the real adapters; tests pass a renderer factory,
 * a physics binding and a capability probe so `boot()` can run in `node` with no
 * GPU, no DOM and no browser feature detection.
 */
export interface BootOptions extends BootDependencies {
  readonly capabilityProbe?: CapabilityProbe;
  readonly createRenderer?: (capability: RendererCapability) => IRenderer;
  readonly createPhysics?: () => PhysicsBinding;
}

/**
 * Hard stop for 07:399 — "If Rapier WASM fails, show a clear error screen and do
 * not pretend the game is running." Thrown out of {@link boot} so the driver loop
 * never starts; `main.ts` renders {@link ./fatal-screen} from it. Carries the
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

const identityOf = (backend: RendererBackend | null, tier: QualityTier | null): string =>
  `${backend ?? "none"}/${tier ?? "none"}`;

export async function boot(deps: BootOptions): Promise<GameHandle> {
  const messages: string[] = [];
  const bus = new TemporaryEventBus();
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

  // 4. Save — CORE-001 pending.
  record("save-loaded", "no save adapter yet; starting from defaults");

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
  record(
    "renderer-detected",
    `${identityOf(capability.backend, capability.qualityTier)} — ${capability.reason}`,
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

  // The loop drives physics and reports on it; it has no business creating or removing
  // bodies, so it gets that two-member view instead of the whole world.
  const physicsDriver: PhysicsDriver = {
    backend: physics.backend,
    step: (dt: number): void => physics.world.step(dt),
    status: (): PhysicsStatus => physics.world.status(),
  };

  return {
    bus,
    renderer,
    physics,
    report: {
      reached,
      backend: capability.backend,
      qualityTier: capability.qualityTier,
      physicsWasmLoaded: physicsStatus.wasmLoaded,
      messages,
    },
    start: (overrides = {}) => {
      const loop = startDriverLoop({
        bus,
        renderer,
        physics: physicsDriver,
        debugRoot: deps.debugRoot,
        backend: capability.backend,
        qualityTier: capability.qualityTier,
        ...overrides,
      });
      return () => loop.stop();
    },
    dispose: () => {
      renderer.dispose();
      // Frees the Rapier world's WASM handles; a booted game left alive across a
      // hot reload would otherwise leak one world per reload.
      physics.world.dispose();
    },
  };
}

/**
 * Fixed-step simulation accumulator with variable-rate render (D-708): 60 Hz
 * sim, 30 Hz fallback, render every animation frame.
 *
 * The tick body drives physics and nothing else — game systems subscribe to the
 * bus and take over the tick once CORE-002 lands. The accumulator, the
 * spiral-of-death guard, and the debug counters are real so performance regressions
 * are measurable now.
 */
export interface DriverLoopOptions {
  readonly bus: EventBus;
  readonly renderer: IRenderer;
  /** Stepped once per fixed tick at exactly `fixedStepMs / 1000` seconds. */
  readonly physics: PhysicsDriver;
  readonly debugRoot: HTMLElement;
  /** Shown on the overlay: 09 "Debug overlay shows the selected backend and quality tier". */
  readonly backend: RendererBackend;
  readonly qualityTier: QualityTier;
  readonly fixedStepMs?: number;
  readonly now?: () => number;
  readonly requestFrame?: (cb: (t: number) => void) => number;
  readonly cancelFrame?: (id: number) => void;
  readonly maxStepsPerFrame?: number;
}

/**
 * Clock seam for driving the loop by hand: the integration project runs in `node`
 * (vitest.integration.config.ts), which has no `requestAnimationFrame`. Everything
 * that decides *when* a frame happens is injectable already, so `GameHandle.start`
 * just forwards these.
 */
export type DriverLoopOverrides = Partial<
  Pick<DriverLoopOptions, "fixedStepMs" | "maxStepsPerFrame" | "now" | "requestFrame" | "cancelFrame">
>;

export interface DriverLoop {
  readonly stats: {
    ticks: number;
    frames: number;
    lastFrameMs: number;
    backlogDrops: number;
  };
  stop(): void;
  /** Drive N frames by hand; used by integration tests without rAF. */
  pump(deltaMs: number): void;
}

export function startDriverLoop(options: DriverLoopOptions): DriverLoop {
  const fixedStepMs = options.fixedStepMs ?? 1000 / 60;
  const maxSteps = options.maxStepsPerFrame ?? 5;
  const now = options.now ?? ((): number => performance.now());
  const requestFrame = options.requestFrame ?? ((cb): number => requestAnimationFrame(cb));
  const cancelFrame =
    options.cancelFrame ??
    ((id: number): void => {
      cancelAnimationFrame(id);
    });

  const stats = { ticks: 0, frames: 0, lastFrameMs: 0, backlogDrops: 0 };
  const identity = identityOf(options.backend, options.qualityTier);
  const camera = {
    target: { x: 0, y: 0, z: 0 },
    distance: 6,
    yaw: 0,
    pitch: -0.25,
    fieldOfViewDeg: 60,
  };

  let accumulator = 0;
  let last = now();
  let tick = 0;
  let frameId = 0;
  let stopped = false;

  const pump = (deltaMs: number): void => {
    stats.frames += 1;
    stats.lastFrameMs = deltaMs;
    accumulator += deltaMs;

    // Rapier wants a stable timestep in seconds (rapier-physics.ts sets
    // `world.timestep` from it), so physics is stepped at the fixed rate only — never
    // at the variable frame rate the renderer runs at (D-708).
    const fixedStepSec = fixedStepMs / 1000;

    let steps = 0;
    while (accumulator >= fixedStepMs && steps < maxSteps) {
      accumulator -= fixedStepMs;
      steps += 1;
      tick += 1;
      stats.ticks += 1;
      options.physics.step(fixedStepSec);
      options.renderer.update({ tick, alpha: accumulator / fixedStepMs, camera });
    }
    if (steps >= maxSteps && accumulator >= fixedStepMs) {
      stats.backlogDrops += 1;
      accumulator = 0;
    }

    options.renderer.render({ tick, alpha: accumulator / fixedStepMs, camera });

    const fps = stats.lastFrameMs > 0 ? Math.round(1000 / stats.lastFrameMs) : 0;
    const physics = options.physics.status();
    // Identity leads the line: 09_ACCEPTANCE_AND_RISKS.md "Boot and renderer"
    // requires the overlay to show which backend and tier were selected. The physics
    // segment carries backend / body count / step Hz (GRND-001 deliverable).
    options.debugRoot.textContent =
      `${identity}  ticks ${stats.ticks}  fps ${fps}  step ${fixedStepMs.toFixed(1)}ms  listeners ${options.bus.listenerCount()}` +
      `  physics: ${options.physics.backend} · bodies ${physics.bodyCount} · ${physics.stepHz} Hz`;
  };

  const frameLoop = (): void => {
    if (stopped) return;
    const t = now();
    pump(Math.min(t - last, 250));
    last = t;
    frameId = requestFrame(frameLoop);
  };

  frameId = requestFrame(frameLoop);

  return {
    stats,
    stop(): void {
      stopped = true;
      cancelFrame(frameId);
    },
    pump,
  };
}

export { identityOf };
