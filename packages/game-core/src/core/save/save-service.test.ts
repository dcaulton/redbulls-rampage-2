/**
 * Save write policy — the `createSaveService` clause of CORE-001's
 * "Unit — save" acceptance line (docs/packets/CORE-001.md:228-231).
 *
 * The store decides *where* a save goes; this module owns *when*, and the *when* is
 * where the data-loss bugs live. Three behaviours are load-bearing and all three are
 * invisible to a reviewer skimming the file:
 *
 *   - Requests coalesce. Three `requestSave()` calls inside one window must produce
 *     one write, not three — the packet's own wording.
 *   - The window throttles rather than debounces, so a player who keeps changing
 *     things cannot starve the autosave indefinitely (save-service.ts:10-13).
 *   - A rejected write emits `save.failed` and stays dirty. A service that swallowed
 *     the error, or that marked the change clean anyway, would quietly lose the
 *     progress the next flush was supposed to retry.
 *
 * Timers and the clock are injected, so no test here waits on real time.
 */

import type { ISaveStore, SaveEnvelope } from "@rbr2/shared";
import { SAVE_VERSION } from "@rbr2/shared";
import { describe, expect, it } from "vitest";
import { GameEventBus } from "../event-bus";
import { SaveStoreError } from "./errors";
import { emptySaveEnvelope } from "./migrations";
import { createSaveService, SAVE_DEBOUNCE_MS, type SaveCancelFn, type SaveScheduleFn } from "./save-service";

const T0 = Date.parse("2026-01-02T00:00:00.000Z");
const iso = (ms: number): string => new Date(ms).toISOString();

const makeStore = (
  options: {
    readonly save?: (envelope: SaveEnvelope) => Promise<void>;
    readonly load?: () => Promise<SaveEnvelope | null>;
  } = {},
): { readonly store: ISaveStore; readonly state: { writes: SaveEnvelope[]; clears: number; loads: number } } => {
  const state = { writes: [] as SaveEnvelope[], clears: 0, loads: 0 };
  const store: ISaveStore = {
    save: async (envelope) => {
      // Record only after the injected save resolves, so a store that rejects (quota,
      // disk busy) leaves `writes` empty the way a real store would.
      if (options.save) await options.save(envelope);
      state.writes.push(envelope);
    },
    load: async () => {
      state.loads += 1;
      return options.load ? options.load() : null;
    },
    clear: async () => {
      state.clears += 1;
    },
    hasSave: async () => state.writes.length > 0,
    status: () => ({ available: true, lastWrittenAt: null, lastError: null, bytesUsed: 0 }),
  };
  return { store, state };
};

interface FakeTimer {
  readonly callback: () => void;
  readonly ms: number;
  cancelled: boolean;
  fired: boolean;
}

const makeTimers = (): {
  readonly schedule: SaveScheduleFn;
  readonly cancel: SaveCancelFn;
  readonly timers: FakeTimer[];
  readonly live: () => FakeTimer[];
  readonly fireAll: () => void;
} => {
  const timers: FakeTimer[] = [];
  return {
    timers,
    schedule: (callback: () => void, ms: number) => {
      timers.push({ callback, ms, cancelled: false, fired: false });
      return timers[timers.length - 1];
    },
    cancel: (handle) => {
      (handle as FakeTimer).cancelled = true;
    },
    live: () => timers.filter((timer) => !timer.cancelled && !timer.fired),
    fireAll: () => {
      for (const timer of [...timers]) {
        if (timer.cancelled || timer.fired) continue;
        timer.fired = true;
        timer.callback();
      }
    },
  };
};

interface RecordedEvent {
  readonly name: string;
  readonly payload: unknown;
}

const makeBus = (): {
  readonly bus: GameEventBus;
  readonly events: RecordedEvent[];
  readonly names: () => string[];
} => {
  const bus = new GameEventBus();
  const events: RecordedEvent[] = [];
  const record = (name: string) => (payload: unknown): void => {
    events.push({ name, payload });
  };
  bus.on("save.requested", record("save.requested"));
  bus.on("save.completed", record("save.completed"));
  bus.on("save.failed", record("save.failed"));
  return { bus, events, names: () => events.map((event) => event.name.slice("save.".length)) };
};

const makeHarness = (
  options: {
    readonly debounceMs?: number;
    readonly save?: (envelope: SaveEnvelope) => Promise<void>;
    readonly load?: () => Promise<SaveEnvelope | null>;
  } = {},
) => {
  const clock = { now: T0 };
  const { store, state } = makeStore({ save: options.save, load: options.load });
  const timers = makeTimers();
  const { bus, events, names } = makeBus();
  const service = createSaveService({
    store,
    bus,
    debounceMs: options.debounceMs,
    now: () => clock.now,
    schedule: timers.schedule,
    cancel: timers.cancel,
  });
  // The debounce callback calls `void flush()`, so the write settles on a microtask;
  // one macrotask drains it without the test depending on how many hops it takes.
  const settle = async (): Promise<void> => {
    await new Promise((resolve) => {
      setTimeout(resolve, 0);
    });
  };
  return { service, store, state, timers, scheduled: timers.timers, events, names, clock, settle };
};

describe("createSaveService: the autosave window", () => {
  it("emits save.requested at once and writes only when the window closes", async () => {
    const h = makeHarness();
    h.service.requestSave("test");
    expect(h.names()).toEqual(["requested"]);
    expect(h.state.writes).toHaveLength(0);
    expect(h.service.hasPendingWrite()).toBe(true);

    h.timers.fireAll();
    await h.settle();
    expect(h.state.writes).toHaveLength(1);
    expect(h.names()).toEqual(["requested", "completed"]);
    expect(h.service.hasPendingWrite()).toBe(false);
  });

  it("coalesces several requests inside one window into a single write", async () => {
    const h = makeHarness();
    h.service.requestSave("prank");
    h.clock.now += 400;
    h.service.requestSave("prank");
    h.clock.now += 400;
    h.service.requestSave("prank");

    expect(h.timers.live()).toHaveLength(1);
    expect(h.names()).toEqual(["requested", "requested", "requested"]);

    h.timers.fireAll();
    await h.settle();
    expect(h.state.writes).toHaveLength(1);
    expect(h.names()).toEqual(["requested", "requested", "requested", "completed"]);
  });

  it("throttles rather than debounces: a later request cannot push the window back", () => {
    const h = makeHarness({ debounceMs: 2000 });
    h.service.requestSave("prank");
    h.clock.now += 1900;
    h.service.requestSave("prank");
    h.clock.now += 1900;
    h.service.requestSave("prank");

    // Three requests spread over 3.8s, one still-live window opened at the first.
    expect(h.scheduled).toHaveLength(1);
    expect(h.scheduled[0]?.ms).toBe(2000);
    expect(h.timers.live()).toHaveLength(1);
  });

  it("opens a fresh window after one has fired", async () => {
    const h = makeHarness();
    h.service.requestSave("first");
    h.timers.fireAll();
    await h.settle();
    h.service.requestSave("second");
    expect(h.scheduled).toHaveLength(2);
    h.timers.fireAll();
    await h.settle();
    expect(h.state.writes).toHaveLength(2);
    expect(h.names()).toEqual(["requested", "completed", "requested", "completed"]);
  });

  it("defaults the window to the packet's own constant", () => {
    const h = makeHarness();
    h.service.requestSave("test");
    expect(h.scheduled[0]?.ms).toBe(SAVE_DEBOUNCE_MS);
  });
});

describe("createSaveService: flush", () => {
  it("stamps the write with the injected clock and keeps the original createdAt", async () => {
    const h = makeHarness();
    h.service.requestSave("test");
    h.clock.now = T0 + 5000;
    const outcome = await h.service.flush();

    expect(outcome).toEqual({ ok: true, updatedAt: iso(T0 + 5000) });
    expect(h.state.writes[0]).toMatchObject({ createdAt: iso(T0), updatedAt: iso(T0 + 5000) });
    expect(h.service.current()).toEqual(h.state.writes[0]);
  });

  it("resolves ok without touching the store when nothing has changed", async () => {
    const h = makeHarness();
    const untouched = h.service.current();
    const outcome = await h.service.flush();

    expect(outcome).toEqual({ ok: true, updatedAt: untouched.updatedAt });
    expect(h.state.writes).toHaveLength(0);
    expect(h.state.loads).toBe(0);
    expect(h.names()).toEqual([]);
  });

  it("returns the write already in flight instead of starting a second one", async () => {
    let release!: () => void;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    const h = makeHarness({
      save: async () => {
        await gate;
      },
    });
    h.service.requestSave("beforeunload");
    const first = h.service.flush();
    // A second trigger arriving mid-flush must not interleave another envelope.
    const second = h.service.flush();
    expect(second).toBe(first);
    release();
    const [a, b] = await Promise.all([first, second]);
    expect(a.ok).toBe(true);
    expect(b).toEqual(a);
    expect(h.state.writes).toHaveLength(1);
  });

  it("cancels the pending window so a flush writes exactly once", async () => {
    const h = makeHarness();
    h.service.requestSave("test");
    const [autosaveWindow] = h.timers.live();
    await h.service.flush();
    expect(autosaveWindow?.cancelled).toBe(true);
    expect(h.timers.live()).toHaveLength(0);

    // The window still fires; it must find the change clean and write nothing more.
    h.timers.fireAll();
    await h.settle();
    expect(h.state.writes).toHaveLength(1);
    expect(h.names()).toEqual(["requested", "completed"]);
  });
});

describe("createSaveService: a rejected write", () => {
  it("emits save.failed with the reason and the message instead of swallowing it", async () => {
    const h = makeHarness({
      save: async () => {
        throw new SaveStoreError("quota-exceeded", "localStorage is full", { bytes: 5242880 });
      },
    });
    h.service.requestSave("prank");
    h.timers.fireAll();
    await h.settle();

    expect(h.names()).toEqual(["requested", "failed"]);
    expect(h.events[1]?.payload).toEqual({ error: "quota-exceeded: localStorage is full" });
    expect(h.state.writes).toHaveLength(0);
  });

  it("leaves the change dirty so the next flush retries it", async () => {
    let attempts = 0;
    const accepted: SaveEnvelope[] = [];
    const h = makeHarness({
      save: async (envelope) => {
        attempts += 1;
        if (attempts === 1) throw new SaveStoreError("write-failed", "disk busy");
        accepted.push(envelope);
      },
    });
    h.service.requestSave("prank");
    const failed = await h.service.flush();

    expect(failed.ok).toBe(false);
    expect(h.service.hasPendingWrite()).toBe(true);
    // The envelope must not adopt the stamp of a write the store refused.
    expect(h.service.current().updatedAt).toBe(iso(T0));

    h.clock.now = T0 + 10000;
    expect(await h.service.flush()).toEqual({ ok: true, updatedAt: iso(T0 + 10000) });
    expect(accepted).toHaveLength(1);
    expect(h.service.hasPendingWrite()).toBe(false);
    expect(h.names()).toEqual(["requested", "failed", "completed"]);
  });

  it("reports a plain Error from the store by its string form", async () => {
    const h = makeHarness({
      save: async () => {
        throw new Error("disk on fire");
      },
    });
    h.service.requestSave("test");
    expect(await h.service.flush()).toEqual({ ok: false, error: "Error: disk on fire" });
  });
});

describe("createSaveService: the in-memory envelope", () => {
  it("holds a valid empty envelope for a fresh game and reports null", async () => {
    const h = makeHarness();
    await expect(h.service.load()).resolves.toBeNull();
    expect(h.service.current()).toEqual(emptySaveEnvelope(iso(T0)));
    expect(h.service.current().version).toBe(SAVE_VERSION);
    // Nothing has been written, but the game is not "unsaved" either — the envelope
    // matches what an empty store implies, so a flush must not pad the storage.
    expect(h.service.hasPendingWrite()).toBe(false);
  });

  it("adopts a stored envelope and stops treating it as pending", async () => {
    const stored: SaveEnvelope = {
      ...emptySaveEnvelope(iso(T0 - 86400000)),
      settings: { qualityTier: "high" },
      updatedAt: iso(T0 - 86400000),
    };
    const h = makeHarness({
      load: async () => stored,
    });

    await expect(h.service.load()).resolves.toEqual(stored);
    expect(h.service.current()).toBe(stored);
    expect(await h.service.flush()).toEqual({ ok: true, updatedAt: stored.updatedAt });
    expect(h.state.writes).toHaveLength(0);
    expect(h.service.hasPendingWrite()).toBe(false);
  });

  it("mutate hands over a new object and never edits the previous envelope", () => {
    const h = makeHarness();
    const before = h.service.current();
    const after = h.service.mutate(
      (envelope) => ({
        ...envelope,
        challengeScores: { ...envelope.challengeScores, "chase.clock": 900 },
      }),
      "prank",
    );

    expect(after).not.toBe(before);
    expect(before.challengeScores).toEqual({});
    expect(after.challengeScores).toEqual({ "chase.clock": 900 });
    expect(h.events[0]).toEqual({ name: "save.requested", payload: { reason: "prank" } });
    expect(h.service.hasPendingWrite()).toBe(true);
  });

  it("updateSettings merges a patch instead of replacing the block", () => {
    const h = makeHarness();
    h.service.updateSettings({ qualityTier: "high" });
    h.service.updateSettings({ masterMuted: true });

    expect(h.service.current().settings).toEqual({ qualityTier: "high", masterMuted: true });
    expect(h.events.map((event) => event.payload)).toEqual([{ reason: "settings" }, { reason: "settings" }]);
  });

  it("setCurrentZone is idempotent, so a zone hook may fire twice", () => {
    const h = makeHarness();
    const first = h.service.setCurrentZone("zone.midtown");
    expect(first.progress.currentZoneId).toBe("zone.midtown");
    expect(h.timers.live()).toHaveLength(1);

    const again = h.service.setCurrentZone("zone.midtown");
    expect(again).toBe(first);
    expect(h.names()).toEqual(["requested"]);
    expect(h.timers.live()).toHaveLength(1);
  });
});

describe("createSaveService: reset", () => {
  it("clears storage, drops the pending window and returns a fresh envelope", async () => {
    const h = makeHarness();
    h.service.requestSave("prank");
    h.clock.now = T0 + 60000;

    const fresh = await h.service.reset();
    expect(h.state.clears).toBe(1);
    expect(h.timers.live()).toHaveLength(0);
    expect(fresh).toEqual(emptySaveEnvelope(iso(T0 + 60000)));
    expect(h.service.current()).toBe(fresh);
    expect(h.service.hasPendingWrite()).toBe(false);

    // The cancelled window must not resurrect the deleted game.
    h.timers.fireAll();
    await h.settle();
    expect(h.state.writes).toHaveLength(0);
    expect(h.names()).toEqual(["requested"]);
  });
});
