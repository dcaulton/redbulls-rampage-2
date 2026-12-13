/**
 * The canonical fixed-timestep loop (CORE-001) — the file that decides what D-708
 * actually means in code: "fixed-rate simulation, variable-rate render".
 *
 * The behaviours pinned here are the ones a Wave 2 game system cannot debug from
 * outside. If a system ever receives the *frame* delta instead of the fixed step, heat
 * decay and authority timers desynchronise between a 30 fps and a 60 fps machine and
 * the symptom looks like gameplay, not like timing. Likewise the spiral-of-death guard:
 * a loop that keeps stepping after `maxStepsPerFrame` turns one hitch into an
 * unbounded catch-up, and a loop that clamps work without dropping the backlog carries
 * that backlog forward and jitters for the next hundred frames.
 *
 * Frames are driven through `pump` or an injected `requestFrame`/`now` pair, so the
 * suite runs in `node` with no `requestAnimationFrame` — the seam this packet added.
 */

import { SIM_STEP_HZ } from "../index";
import { describe, expect, it } from "vitest";
import {
  createFixedLoop,
  type FixedFrameInfo,
  type FixedLoop,
  type FixedLoopOptions,
  type FixedLoopSystem,
} from "./fixed-loop";

interface SystemError {
  system: FixedLoopSystem;
  error: unknown;
  tick: number;
}

interface Harness {
  loop: FixedLoop;
  /** One entry per `onFrame` callback, snapshotted so later mutations cannot rewrite history. */
  frames: FixedFrameInfo[];
  errors: SystemError[];
  /** Handles handed to `requestFrame`, in order. */
  requests: number[];
  /** Handles passed to `cancelFrame`, in order. */
  cancels: number[];
  /** Every callback the loop was handed, by handle — including cancelled ones. */
  handles: Map<number, (time: number) => void>;
  /** Frames scheduled, not cancelled, and not yet run. */
  pending(): number;
  /** Advance the fake clock and run the frame the loop last asked for. */
  runFrame(elapsedMs?: number): void;
  /** A named system that records every delta it was ticked with. */
  recorder(name: string, sink: number[], onTick?: () => void): FixedLoopSystem;
}

const harness = (options: FixedLoopOptions = {}): Harness => {
  const frames: FixedFrameInfo[] = [];
  const errors: SystemError[] = [];
  const requests: number[] = [];
  const cancels: number[] = [];
  const handles = new Map<number, (time: number) => void>();
  let clock = 0;
  let handle = 0;
  let runs = 0;

  const loop = createFixedLoop({
    fixedStepMs: 16,
    now: (): number => clock,
    requestFrame: (callback): number => {
      handle += 1;
      // Cancelled callbacks stay reachable on purpose: `stop()` cannot un-deliver a frame
      // a browser has already decided to run, and the loop's guard has to be testable.
      handles.set(handle, callback);
      requests.push(handle);
      return handle;
    },
    cancelFrame: (id): void => {
      cancels.push(id);
    },
    onFrame: (info): void => {
      frames.push({ ...info, stats: { ...info.stats } });
    },
    onSystemError: (info): void => {
      errors.push(info);
    },
    ...options,
  });

  return {
    loop,
    frames,
    errors,
    requests,
    cancels,
    handles,
    pending(): number {
      return requests.filter((id) => !cancels.includes(id)).length - runs;
    },
    runFrame: (elapsedMs = 16): void => {
      clock += elapsedMs;
      const id = requests[requests.length - 1];
      const callback = id === undefined ? undefined : handles.get(id);
      if (!callback) throw new Error("the loop has no frame scheduled to run");
      runs += 1;
      callback(clock);
    },
    recorder: (name, sink, onTick): FixedLoopSystem => ({
      name,
      tick: (deltaSeconds): void => {
        sink.push(deltaSeconds);
        onTick?.();
      },
    }),
  };
};

describe("createFixedLoop: accumulator and fixed step", () => {
  it("steps 40ms of frames twice at 16ms and finishes the remainder on the next pump", () => {
    const { loop, frames } = harness();

    loop.pump(40);

    expect(loop.stats.ticks).toBe(2);
    expect(frames[0]?.alpha).toBeCloseTo(8 / 16, 10);

    loop.pump(8);

    expect(loop.stats.ticks).toBe(3);
    expect(frames[1]?.alpha).toBeCloseTo(0, 10);
    expect(loop.stats.frames).toBe(2);
  });

  it("ticks every system at exactly fixedStepMs / 1000, never the frame delta", () => {
    const deltas: number[] = [];
    const { loop } = harness({
      maxStepsPerFrame: 8,
      systems: [{ name: "clock", tick: (delta): void => void deltas.push(delta) }],
    });

    loop.pump(100);
    loop.pump(3);

    // D-708: this is the single most load-bearing assertion in the file. A system that
    // integrated against the 100ms frame delta instead would run one timer 6.25x too
    // fast on a machine that happened to hitch.
    expect(deltas).toEqual(Array.from({ length: 6 }, () => 16 / 1000));
  });

  it("simulates nothing for a frame shorter than one step", () => {
    const { loop, frames } = harness();

    loop.pump(10);

    expect(loop.stats.ticks).toBe(0);
    expect(loop.stats.frames).toBe(1);
    expect(frames[0]?.alpha).toBeCloseTo(10 / 16, 10);
    expect(frames[0]?.tick).toBe(0);
  });

  it("keeps alpha inside [0,1) for an uneven run of frames", () => {
    const { loop, frames } = harness();

    for (const frameMs of [11, 5, 47, 1, 16, 130, 3, 249]) loop.pump(frameMs);

    expect(frames).toHaveLength(8);
    for (const frame of frames) {
      expect(frame.alpha).toBeGreaterThanOrEqual(0);
      expect(frame.alpha).toBeLessThan(1);
    }
  });

  it("calls onFrame once per frame whatever the tick count", () => {
    const { loop, frames } = harness();

    loop.pump(49); // three ticks and a remainder
    loop.pump(1); // no ticks
    loop.pump(0); // still a frame

    expect(loop.stats.ticks).toBe(3);
    expect(frames).toHaveLength(3);
    expect(frames.map((frame) => frame.tick)).toEqual([3, 3, 3]);
  });

  it("reports the frame time and fps it was pumped with", () => {
    const { loop, frames } = harness();

    loop.pump(20);

    expect(frames[0]?.frameMs).toBe(20);
    expect(frames[0]?.fps).toBe(50);
    // `stats` is a live object, not a snapshot — the overlay reads it between frames.
    expect(loop.stats.lastFrameMs).toBe(20);

    loop.pump(0);

    // A zero-length frame cannot yield a rate; printing `Infinity` would poison the overlay.
    expect(frames[1]?.fps).toBe(0);
    expect(loop.stats.lastFrameMs).toBe(0);
  });
});

describe("createFixedLoop: spiral-of-death guard", () => {
  it("caps work at maxStepsPerFrame and counts the backlog it dropped", () => {
    const { loop, frames } = harness({ maxStepsPerFrame: 2 });

    loop.pump(100);

    expect(loop.stats.ticks).toBe(2);
    expect(loop.stats.backlogDrops).toBe(1);
    expect(loop.stats.droppedTicks).toBe(4); // 68ms left over at 16ms — four whole steps
    // The excess is discarded rather than left in the accumulator, so the next frame is
    // not still paying for a hitch that already stopped the world.
    expect(frames[0]?.alpha).toBeCloseTo(4 / 16, 10);
  });

  it("carries only the sub-step remainder into the next frame after a drop", () => {
    const { loop } = harness({ maxStepsPerFrame: 2 });

    loop.pump(100);
    loop.pump(0);
    expect(loop.stats.ticks).toBe(2);

    loop.pump(12); // 4ms carried + 12ms = one step

    expect(loop.stats.ticks).toBe(3);
    expect(loop.stats.droppedTicks).toBe(4);
  });

  it("never catches up on lost time, however many absurd frames arrive", () => {
    const { loop } = harness({ maxStepsPerFrame: 2, maxFrameMs: 1000 });

    for (let index = 0; index < 10; index += 1) loop.pump(5000);

    // Two steps per frame, forever: the world runs slow during a stall, which is the
    // trade D-708 makes. Stepping the whole backlog would freeze the tab instead.
    expect(loop.stats.ticks).toBe(20);
    expect(loop.stats.backlogDrops).toBe(10);
  });

  it("clamps an absurd frame delta to maxFrameMs", () => {
    const { loop } = harness({ maxStepsPerFrame: 100 });

    loop.pump(600_000); // ten minutes: a tab restored from the background

    expect(loop.stats.lastFrameMs).toBe(250);
    expect(loop.stats.ticks).toBe(15); // 250ms of simulation at 16ms, not ten minutes
  });

  it("clamps the delta on the requestAnimationFrame path too", () => {
    const { loop, runFrame, requests } = harness({ maxStepsPerFrame: 100 });

    loop.start();
    // A backgrounded tab hands `requestAnimationFrame` a delta of minutes. The clamp
    // lives in the frame body as well as in `pump`, and the frame body is the path
    // production actually takes — testing only `pump` would leave it uncovered.
    runFrame(10_000);

    expect(loop.stats.lastFrameMs).toBe(250);
    expect(loop.stats.ticks).toBe(15);
    expect(requests).toHaveLength(2); // one from `start`, one re-scheduled by the body
  });
});

describe("createFixedLoop: registered systems", () => {
  it("ticks systems in registration order", () => {
    const order: string[] = [];
    const { loop, recorder } = harness();

    loop.addSystem(recorder("physics", [], () => order.push("physics")));
    loop.addSystem(recorder("heat", [], () => order.push("heat")));
    loop.addSystem(recorder("authority", [], () => order.push("authority")));

    loop.pump(32);

    // Heat reads what physics just moved, and authority reads what heat raised; a
    // reordering would give every system one tick of lag or one tick of foresight.
    expect(order).toEqual(["physics", "heat", "authority", "physics", "heat", "authority"]);
  });

  it("admits an added system at the next tick and drops a removed one at the next", () => {
    const counted: string[] = [];
    const { loop } = harness();
    const early = { name: "early", tick: (): void => void counted.push("early") };
    const late = { name: "late", tick: (): void => void counted.push("late") };

    loop.addSystem(early);
    loop.pump(16);
    expect(counted).toEqual(["early"]);

    loop.addSystem(late);
    loop.removeSystem(early);
    loop.pump(16);

    expect(counted).toEqual(["early", "late"]);
    expect(loop.systemCount()).toBe(1);
  });

  it("detaches through the unsubscribe handle `addSystem` returns", () => {
    const { loop, recorder } = harness();
    const ticks: number[] = [];
    const off = loop.addSystem(recorder("temp", ticks));

    loop.pump(16);
    off();
    loop.pump(16);

    expect(ticks).toHaveLength(1);
    expect(loop.removeSystem({ tick: () => undefined })).toBe(false);
  });

  it("does not run a system that subscribed during a tick, and finishes one that unsubscribed", () => {
    const { loop } = harness();
    const ran: string[] = [];
    let admitted = false;
    const late: FixedLoopSystem = {
      name: "late",
      tick: (): void => {
        ran.push("late");
      },
    };
    const inserter: FixedLoopSystem = {
      name: "inserter",
      tick: (): void => {
        if (!admitted) {
          admitted = true;
          loop.addSystem(late);
        }
      },
    };
    loop.addSystem(inserter);

    loop.pump(16);
    expect(ran).toEqual([]);

    loop.pump(16);
    expect(ran).toEqual(["late"]);
  });

  it("keeps a system that removes itself mid-tick for the rest of that tick", () => {
    const { loop } = harness();
    const ran: string[] = [];
    const selfRemoving: FixedLoopSystem = {
      name: "self-removing",
      tick: (): void => {
        ran.push("first");
        loop.removeSystem(selfRemoving);
      },
    };
    loop.addSystem(selfRemoving);
    loop.addSystem({ name: "second", tick: (): void => void ran.push("second") });

    loop.pump(16);

    expect(ran).toEqual(["first", "second"]);

    // Only the one entry was spliced: the neighbour that stayed registered keeps ticking,
    // and the self-removed system is gone from the next tick onward.
    loop.pump(16);
    expect(ran).toEqual(["first", "second", "second"]);
  });
});

describe("createFixedLoop: a throwing system must not end the frame", () => {
  it("reports the system, the error and the tick, then ticks the rest", () => {
    const ran: string[] = [];
    const { loop, errors } = harness();

    loop.addSystem({
      name: "pranks",
      tick: (): void => {
        throw new Error("prank registry is undefined");
      },
    });
    loop.addSystem({ name: "heat", tick: (): void => void ran.push("heat") });

    expect(() => loop.pump(16)).not.toThrow();

    // 07 "Error handling". The alternative — letting it propagate — stops the frame,
    // which stops rendering, which looks to the player like a crash of the whole game.
    expect(ran).toEqual(["heat"]);
    expect(errors).toHaveLength(1);
    expect(errors[0]?.tick).toBe(1);
    expect((errors[0]?.system as FixedLoopSystem & { name: string }).name).toBe("pranks");
    expect(String((errors[0]?.error as Error).message)).toBe("prank registry is undefined");

    // The tick still counted, so the surviving systems stay in step with physics rather
    // than drifting a tick behind every time a neighbour throws.
    expect(loop.stats.ticks).toBe(1);
    loop.pump(16);
    expect(errors).toHaveLength(2);
    expect(errors[1]?.tick).toBe(2);
  });

  it("names the system and the tick through the default reporter", () => {
    const lines: [string, unknown][] = [];
    const { loop } = harness({
      onSystemError: undefined,
      errorReporter: (message, error) => lines.push([message, error]),
    });

    loop.addSystem({ name: "watcher", tick: () => undefined });
    loop.addSystem({
      name: "pranks",
      tick: (): void => {
        throw new Error("no name to report");
      },
    });

    loop.pump(16);

    expect(lines).toHaveLength(1);
    expect(lines[0]?.[0]).toContain('"pranks"');
    expect(lines[0]?.[0]).toContain("on tick 1");
    expect(lines[0]?.[0]).toContain("the frame continued");
    expect(lines[0]?.[1]).toBeInstanceOf(Error);
  });

  it("labels an unnamed system in the report rather than printing nothing", () => {
    const lines: string[] = [];
    const { loop } = harness({
      onSystemError: undefined,
      errorReporter: (message) => lines.push(message),
    });
    loop.addSystem({
      tick: (): void => {
        throw new Error("nameless");
      },
    });

    loop.pump(16);

    expect(lines[0]).toContain('"unnamed"');
  });
});

describe("createFixedLoop: start, stop and stats", () => {
  it("drives frames from the injected clock once started", () => {
    const { loop, runFrame, requests, pending } = harness();

    loop.start();
    expect(requests).toHaveLength(1);
    expect(loop.running).toBe(true);

    runFrame(16);
    runFrame(16);
    runFrame(16);

    expect(loop.stats.ticks).toBe(3);
    expect(loop.stats.frames).toBe(3);
    // Each body re-schedules the next frame; if it did not, the game would render exactly
    // one frame and appear to freeze with no error anywhere.
    expect(requests).toHaveLength(4);
    expect(pending()).toBe(1);
  });

  it("cancels the scheduled frame on stop, so a late callback simulates nothing", () => {
    const { loop, cancels, requests, handles } = harness();

    loop.start();
    const inFlight = requests[0];
    loop.stop();

    expect(cancels).toEqual([inFlight]);
    expect(loop.running).toBe(false);

    // A browser may still deliver a callback that was cancelled, and `stop()` can race a
    // frame already in flight; the loop's own guard is what keeps the world frozen.
    const late = inFlight === undefined ? undefined : handles.get(inFlight);
    expect(late).toBeTypeOf("function");
    late?.(16);
    late?.(32);

    expect(loop.stats.ticks).toBe(0);
    expect(loop.stats.frames).toBe(0);
  });

  it("treats start and stop as idempotent", () => {
    const { loop, requests, cancels } = harness();

    loop.start();
    loop.start();
    expect(requests).toHaveLength(1);

    loop.stop();
    loop.stop();
    expect(cancels).toHaveLength(1);
  });

  it("keeps the accumulator and the counters across a stop/start pair", () => {
    const { loop, runFrame } = harness();

    loop.pump(36); // two whole steps at 16ms, 4ms carried
    loop.start();
    loop.stop();
    loop.start();

    expect(loop.stats.ticks).toBe(2);
    expect(loop.stats.frames).toBe(1);

    runFrame(12); // the carried 4ms completes a step

    expect(loop.stats.ticks).toBe(3);
    expect(loop.stats.frames).toBe(2);
  });

  it("zeroes the counters and the accumulator on resetStats", () => {
    const { loop } = harness({ maxStepsPerFrame: 2 });

    loop.pump(100);
    expect(loop.stats.backlogDrops).toBe(1);

    loop.resetStats();

    expect(loop.stats).toEqual({ ticks: 0, frames: 0, lastFrameMs: 0, backlogDrops: 0, droppedTicks: 0 });

    // A leftover accumulator would make the next frame's tick count depend on a run
    // someone has just declared over.
    loop.pump(10);
    expect(loop.stats.ticks).toBe(0);
  });
});

describe("createFixedLoop: configuration", () => {
  it("defaults to the D-708 rate and a five-step cap", () => {
    const loop = createFixedLoop();

    expect(loop.fixedStepMs).toBeCloseTo(1000 / SIM_STEP_HZ, 10);
    expect(loop.maxStepsPerFrame).toBe(5);
  });

  it("refuses a fixed step that cannot drive a step", () => {
    for (const fixedStepMs of [0, -16, Number.NaN, Number.POSITIVE_INFINITY]) {
      expect(() => createFixedLoop({ fixedStepMs })).toThrow(RangeError);
    }
  });

  it("honours a caller's own step and cap", () => {
    const deltas: number[] = [];
    const { loop } = harness({
      fixedStepMs: 1000 / 30,
      maxStepsPerFrame: 3,
      systems: [{ name: "clock", tick: (delta): void => void deltas.push(delta) }],
    });

    expect(loop.fixedStepMs).toBeCloseTo(1000 / 30, 10);
    loop.pump(1000);

    // The 30 Hz fallback from D-708 has to be a supported configuration, not a
    // hand-edited constant in apps/web.
    expect(deltas).toEqual(Array.from({ length: 3 }, () => 1 / 30));
  });
});



