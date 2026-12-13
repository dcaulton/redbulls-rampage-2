/**
 * The canonical fixed-timestep game loop (CORE-001).
 *
 * D-708: variable-rate render, fixed-rate simulation. 03_CORE_LOOP.md "Game loop"
 * spells out the shape this file implements:
 *
 *   - accumulator, max ~5 steps per frame (spiral-of-death guard);
 *   - systems tick at the **fixed** delta in seconds, never the frame delta.
 *     This is the rule the pre-CORE-001 boot driver got wrong for heat-style
 *     timers: a 30 fps tab renders half as many frames as a 60 fps tab, so
 *     anything integrated against `deltaMs` desynchronises between machines;
 *   - when the backlog is dropped, that is a hitch and must be visible — the
 *     debug overlay counts dropped backlog (07 "Debug overlay": "frame hitches").
 *
 * This file has no knowledge of the renderer, Rapier, or the DOM. Rendering is
 * the host's `onFrame` callback, which lets apps/web drive its own render step
 * without game-core importing either renderer.
 */

import { SIM_STEP_HZ } from "./sim-step";

/** One simulation system. `deltaSeconds` is always exactly `fixedStepMs / 1000`. */
export interface FixedLoopSystem {
  /** Shown in error reports; keeps a throwing system identifiable. */
  readonly name?: string;
  tick(deltaSeconds: number): void;
}

/** Mutable for speed; every field is a monotonic counter except `lastFrameMs`. */
export interface FixedLoopStats {
  ticks: number;
  frames: number;
  lastFrameMs: number;
  /** Frames that ended with work still in the accumulator (D-708 dropped backlog). */
  backlogDrops: number;
  /** Ticks lost to dropped backlog — what the player actually failed to simulate. */
  droppedTicks: number;
}

/** Handed to `onFrame` once per rendered frame, after any fixed ticks for it. */
export interface FixedFrameInfo {
  /** Monotonic tick count; identical to `stats.ticks`. */
  tick: number;
  /** Interpolation factor in [0,1) for render-time smoothing (D-708). */
  alpha: number;
  /** Wall time the pumped frame claims to have taken. */
  frameMs: number;
  /** `1000 / frameMs`, rounded; 0 when `frameMs` is not positive. */
  fps: number;
  readonly stats: Readonly<FixedLoopStats>;
}

export interface FixedLoopOptions {
  /** Simulation step in milliseconds. Default `1000 / SIM_STEP_HZ` (60 Hz, D-708). */
  readonly fixedStepMs?: number;
  /** Spiral-of-death cap. Default 5, per 03_CORE_LOOP.md. */
  readonly maxStepsPerFrame?: number;
  /**
   * Clamp on the elapsed time accepted per frame, in ms. Default 250. Without a
   * clamp a backgrounded tab returns from `requestAnimationFrame` with a delta of
   * minutes and the loop either stalls or fast-forwards the whole world.
   */
  readonly maxFrameMs?: number;
  readonly now?: () => number;
  readonly requestFrame?: (callback: (time: number) => void) => number;
  readonly cancelFrame?: (handle: number) => void;
  readonly systems?: readonly FixedLoopSystem[];
  /** Render hook. Called once per frame, after that frame's fixed ticks. */
  readonly onFrame?: (info: FixedFrameInfo) => void;
  /**
   * A system that throws must not end the frame (07 "Error handling"). The tick
   * count still advances so downstream systems stay in step with physics; the
   * failure is surfaced here and counted.
   */
  readonly onSystemError?: (info: { system: FixedLoopSystem; error: unknown; tick: number }) => void;
  readonly errorReporter?: (message: string, error: unknown) => void;
}

export interface FixedLoop {
  readonly fixedStepMs: number;
  readonly maxStepsPerFrame: number;
  readonly running: boolean;
  readonly stats: Readonly<FixedLoopStats>;
  /** Register a system. Safe to call on a running loop; it joins at the next tick. */
  addSystem(system: FixedLoopSystem): () => void;
  removeSystem(system: FixedLoopSystem): boolean;
  systemCount(): number;
  /** Begin driving frames. Idempotent. */
  start(): void;
  /** Stop driving frames. Idempotent; the accumulator and stats survive. */
  stop(): void;
  /**
   * Drive exactly one frame worth of elapsed time by hand. The seam that makes the
   * loop testable in `node`, which has no `requestAnimationFrame`, and that lets
   * integration tests advance the world deterministically.
   */
  pump(deltaMs: number): void;
  resetStats(): void;
}

const defaultNow = (): number => performance.now();

const defaultRequestFrame = (callback: (time: number) => void): number =>
  requestAnimationFrame(callback);

const defaultCancelFrame = (handle: number): void => {
  cancelAnimationFrame(handle);
};

export function createFixedLoop(options: FixedLoopOptions = {}): FixedLoop {
  const fixedStepMs = options.fixedStepMs ?? 1000 / SIM_STEP_HZ;
  if (!Number.isFinite(fixedStepMs) || fixedStepMs <= 0) {
    throw new RangeError(`fixedStepMs must be a positive number, got ${String(fixedStepMs)}`);
  }
  const maxStepsPerFrame = options.maxStepsPerFrame ?? 5;
  const maxFrameMs = options.maxFrameMs ?? 250;
  const now = options.now ?? defaultNow;
  const requestFrame = options.requestFrame ?? defaultRequestFrame;
  const cancelFrame = options.cancelFrame ?? defaultCancelFrame;
  const errorReporter =
    options.errorReporter ??
    ((message: string, error: unknown): void => {
      console.error(message, error);
    });

  const fixedStepSec = fixedStepMs / 1000;
  const stats: FixedLoopStats = {
    ticks: 0,
    frames: 0,
    lastFrameMs: 0,
    backlogDrops: 0,
    droppedTicks: 0,
  };
  const systems: FixedLoopSystem[] = [...(options.systems ?? [])];

  let accumulator = 0;
  let last = 0;
  let frameHandle = 0;
  let driving = false;

  const frame = (frameMs: number): void => {
    stats.frames += 1;
    stats.lastFrameMs = frameMs;
    accumulator += frameMs;

    let steps = 0;
    while (accumulator >= fixedStepMs && steps < maxStepsPerFrame) {
      accumulator -= fixedStepMs;
      steps += 1;
      stats.ticks += 1;
      // Snapshot: a system that adds or removes a system mid-tick must not change
      // which systems this tick runs.
      for (const system of [...systems]) {
        try {
          system.tick(fixedStepSec);
        } catch (error) {
          if (options.onSystemError) {
            options.onSystemError({ system, error, tick: stats.ticks });
          } else {
            errorReporter(
              `[rbr2] loop system "${system.name ?? "unnamed"}" threw on tick ${stats.ticks}; the frame continued`,
              error,
            );
          }
        }
      }
    }

    if (steps >= maxStepsPerFrame && accumulator >= fixedStepMs) {
      const dropped = Math.floor(accumulator / fixedStepMs);
      stats.backlogDrops += 1;
      stats.droppedTicks += dropped;
      accumulator -= dropped * fixedStepMs;
    }

    options.onFrame?.({
      tick: stats.ticks,
      alpha: accumulator / fixedStepMs,
      frameMs,
      fps: frameMs > 0 ? Math.round(1000 / frameMs) : 0,
      stats,
    });
  };

  const loopBody = (): void => {
    if (!driving) return;
    const t = now();
    frame(Math.min(t - last, maxFrameMs));
    last = t;
    frameHandle = requestFrame(loopBody);
  };

  const loop: FixedLoop = {
    fixedStepMs,
    maxStepsPerFrame,
    get running(): boolean {
      return driving;
    },
    stats,
    addSystem(system: FixedLoopSystem): () => void {
      systems.push(system);
      return () => {
        loop.removeSystem(system);
      };
    },
    removeSystem(system: FixedLoopSystem): boolean {
      const index = systems.indexOf(system);
      if (index === -1) return false;
      systems.splice(index, 1);
      return true;
    },
    systemCount(): number {
      return systems.length;
    },
    start(): void {
      if (driving) return;
      driving = true;
      last = now();
      frameHandle = requestFrame(loopBody);
    },
    stop(): void {
      if (!driving) return;
      driving = false;
      cancelFrame(frameHandle);
    },
    pump(frameMs: number): void {
      frame(Math.min(frameMs, maxFrameMs));
    },
    resetStats(): void {
      stats.ticks = 0;
      stats.frames = 0;
      stats.lastFrameMs = 0;
      stats.backlogDrops = 0;
      stats.droppedTicks = 0;
      accumulator = 0;
    },
  };

  return loop;
}

