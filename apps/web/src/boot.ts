import type { BootDependencies, BootReport, EventBus, IRenderer, RendererBackend, QualityTier } from "@rbr2/shared";
import { detectRenderer } from "./capability";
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
  readonly report: BootReport;
  /** Start the fixed-step driver loop. Returns a stop function. */
  start(): () => void;
  dispose(): void;
}

const identityOf = (backend: RendererBackend | null, tier: QualityTier | null): string =>
  `${backend ?? "none"}/${tier ?? "none"}`;

export async function boot(deps: BootDependencies): Promise<GameHandle> {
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
  });

  const renderer: IRenderer = new PlaceholderRenderer(capability.backend, capability.qualityTier);
  await renderer.init(deps.canvas, {
    qualityTier: capability.qualityTier,
    onStatus: (message: string) => messages.push(`renderer: ${message}`),
  });
  record(
    "renderer-detected",
    `${identityOf(capability.backend, capability.qualityTier)} — ${capability.reason}`,
  );

  record("content-loaded", "no content loaded; content package stubbed");

  // 7. Physics — Rapier WASM not wired yet (PHYS packets pending).
  record("physics-loaded", "Rapier WASM not wired; physics package stubbed");

  reached = "loop-started";

  return {
    bus,
    renderer,
    report: {
      reached,
      backend: capability.backend,
      qualityTier: capability.qualityTier,
      physicsWasmLoaded: false,
      messages,
    },
    start: () => {
      const loop = startDriverLoop({
        bus,
        renderer,
        debugRoot: deps.debugRoot,
        backend: capability.backend,
        qualityTier: capability.qualityTier,
      });
      return () => loop.stop();
    },
    dispose: () => renderer.dispose(),
  };
}

/**
 * Fixed-step simulation accumulator with variable-rate render (D-708): 60 Hz
 * sim, 30 Hz fallback, render every animation frame.
 *
 * The tick body is intentionally empty — game systems subscribe to the bus and
 * drive physics once CORE-002 lands. The accumulator, the spiral-of-death guard,
 * and the debug counters are real so performance regressions are measurable now.
 */
export interface DriverLoopOptions {
  readonly bus: EventBus;
  readonly renderer: IRenderer;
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

    let steps = 0;
    while (accumulator >= fixedStepMs && steps < maxSteps) {
      accumulator -= fixedStepMs;
      steps += 1;
      tick += 1;
      stats.ticks += 1;
      options.renderer.update({ tick, alpha: accumulator / fixedStepMs, camera });
    }
    if (steps >= maxSteps && accumulator >= fixedStepMs) {
      stats.backlogDrops += 1;
      accumulator = 0;
    }

    options.renderer.render({ tick, alpha: accumulator / fixedStepMs, camera });

    const fps = stats.lastFrameMs > 0 ? Math.round(1000 / stats.lastFrameMs) : 0;
    // Identity leads the line: 09_ACCEPTANCE_AND_RISKS.md "Boot and renderer"
    // requires the overlay to show which backend and tier were selected.
    options.debugRoot.textContent =
      `${identity}  ticks ${stats.ticks}  fps ${fps}  step ${fixedStepMs.toFixed(1)}ms  listeners ${options.bus.listenerCount()}`;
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
