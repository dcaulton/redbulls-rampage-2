/**
 * CORE-001b integration: the composition root drives the real game-core systems — the one
 * event bus, the save stack, the heat system — over game-core's fixed loop, with
 * @rbr2/testing's mock adapters.
 *
 * ARCH-001: `@rbr2/testing` is imported by integration tests only. `apps/web/src/boot.test.ts`
 * therefore cannot use these mocks (its physics is a local stub); this is the project where
 * the mock adapters are allowed to stand in for the render and physics packets while the
 * game-core side is entirely real.
 *
 * `test/boot-rapier-physics.test.ts` covers the same seam with real Rapier WASM. What this
 * file adds is the state CORE-001b put behind that seam: a save envelope that survives a
 * boot, and heat that decays from the fixed step rather than from a render frame.
 *
 * The unit project's "no browser, no GPU, no WASM" rule holds here too: no canvas, no
 * WebGL2, no requestAnimationFrame. The renderer is MockRenderer, the physics is MockPhysics,
 * and the clock is injected through `GameHandle.start`.
 */
import { afterEach, describe, expect, it } from "vitest";
import type { StorageLike } from "@rbr2/game-core";
import { SAVE_STORAGE_KEY, GameEventBus } from "@rbr2/game-core";
import { MockPhysics, MockRenderer } from "@rbr2/testing";
import { boot, type GameHandle } from "../apps/web/src/boot";
import type { CapabilityProbe } from "../apps/web/src/capability";

const STEP_MS = 1000 / 60;

/** WebGL2 with 8 cores -> tier "medium"; no WebGPU adapter, so no WebGPU branch. */
const PROBE: CapabilityProbe = {
  gpu: undefined,
  createWebGL2Context: () => ({}),
  devicePixelRatio: 1,
  hardwareConcurrency: 8,
};

/** game-core's storage seam over a Map — the localStorage stand-in the unit rules require. */
class MemoryStorage implements StorageLike {
  private readonly items = new Map<string, string>();
  writes = 0;

  getItem(key: string): string | null {
    return this.items.get(key) ?? null;
  }

  setItem(key: string, value: string): void {
    this.writes += 1;
    this.items.set(key, value);
  }

  removeItem(key: string): void {
    this.items.delete(key);
  }

  raw(key: string = SAVE_STORAGE_KEY): string | null {
    return this.items.get(key) ?? null;
  }
}

interface Rig {
  handle: GameHandle;
  renderer: MockRenderer;
  physics: MockPhysics;
  storage: MemoryStorage;
  panel: { textContent: string };
  pump: (frames: number) => void;
}

let handles: GameHandle[] = [];

async function rig(
  storage: StorageLike | null = new MemoryStorage(),
  startLoop = true,
): Promise<Rig> {
  const renderer = new MockRenderer("webgl2", "medium");
  const physics = new MockPhysics();
  const panel = { textContent: "" };

  const handle = await boot({
    canvas: {} as unknown as HTMLCanvasElement,
    overlayRoot: {} as unknown as HTMLElement,
    debugRoot: panel as unknown as HTMLElement,
    capabilityProbe: PROBE,
    createRenderer: () => renderer,
    createPhysics: () => ({ backend: "mock", world: physics }),
    storage,
  });
  handles.push(handle);

  let clockMs = 0;
  let pending: ((timeMs: number) => void) | null = null;
  if (startLoop) {
    handle.start({
      fixedStepMs: STEP_MS,
      now: () => clockMs,
      requestFrame: (callback) => {
        pending = callback;
        return 1;
      },
      cancelFrame: () => {
        pending = null;
      },
    });
  }

  return {
    handle,
    renderer,
    physics,
    storage: storage as MemoryStorage,
    panel,
    pump: (frames: number): void => {
      for (let i = 0; i < frames; i += 1) {
        const frame = pending;
        if (!frame) throw new Error("the fixed loop stopped requesting frames");
        clockMs += STEP_MS;
        frame(clockMs);
      }
    },
  };
}

afterEach(() => {
  for (const handle of handles) handle.dispose();
  handles = [];
});

describe("boot and the fixed loop over the mock adapters", () => {
  it("boots the full stage order onto a null loop with the real systems attached", async () => {
    // `startLoop: false` — this is the handle as `boot()` returns it, before `main.ts`
    // would call `start()`.
    const bootRig = await rig(undefined, false);
    expect(bootRig.handle.report.reached).toBe("loop-started");
    expect(bootRig.handle.report.backend).toBe("webgl2");
    expect(bootRig.handle.report.qualityTier).toBe("medium");
    expect(bootRig.handle.bus).toBeInstanceOf(GameEventBus);
    expect(bootRig.handle.loop).toBeNull(); // boot() itself never starts the pump
    expect(bootRig.handle.saveStatus().available).toBe(true);
  });

  it("steps the mock world once per fixed tick and renders every frame", async () => {
    const bootRig = await rig();
    bootRig.pump(30);

    expect(bootRig.handle.loop?.stats.ticks).toBe(30);
    expect(bootRig.physics.stepLog).toHaveLength(30);
    for (const entry of bootRig.physics.stepLog) {
      expect(entry.dt).toBeCloseTo(STEP_MS / 1000, 10);
      expect(entry.bodyCount).toBe(1); // the player capsule, still resident at every step
    }
    // D-708: the render rate is free; here it happens to match the tick rate, and the
    // overlay's counters are what a real browser would show.
    expect(bootRig.renderer.calls.render).toHaveLength(30);
    expect(bootRig.renderer.calls.update).toHaveLength(30);
    const frame = bootRig.renderer.calls.render[29];
    expect(frame?.tick).toBe(30);
    expect(frame?.alpha).toBeGreaterThanOrEqual(0);
    expect(frame?.alpha).toBeLessThan(1);
  });

  it("decays heat from the fixed step and publishes the change on the one bus", async () => {
    const bootRig = await rig();
    const seen: Array<{ from: number; to: number; reason: string }> = [];
    bootRig.handle.bus.on("heat.changed", (payload) => {
      seen.push(payload);
    });

    bootRig.handle.heat.addHeat(2, "boot.test.trick");
    expect(bootRig.handle.heat.value).toBe(2);
    expect(seen).toEqual([{ from: 0, to: 2, reason: "boot.test.trick" }]);

    // Heat decays at HEAT_MAX_VALUE / HEAT_COOLDOWN_SECONDS = 1/60 of a point per second of
    // *simulated* time, so 60 fixed steps (1 s) drops about 1/60 of a point. Asserted as a
    // band because a 1000/60 ms clock drifts a hair past a whole number of steps.
    bootRig.pump(60);
    expect(bootRig.handle.loop?.stats.ticks).toBeGreaterThanOrEqual(59);
    expect(bootRig.handle.heat.level).toBe(2);
    expect(bootRig.handle.heat.value).toBeLessThan(2);
    expect(bootRig.handle.heat.value).toBeGreaterThan(1.95);
  });

  it("writes the save envelope through the storage adapter, then disposes the adapters", async () => {
    const bootRig = await rig();

    bootRig.handle.save.setCurrentZone("zone.new_precinct");
    const outcome = await bootRig.handle.save.flush(); // the beforeunload path
    expect(outcome.ok).toBe(true);

    const written = JSON.parse(bootRig.storage.raw() ?? "{}") as {
      version: number;
      progress: { currentZoneId?: string };
    };
    expect(written.version).toBe(1);
    expect(written.progress.currentZoneId).toBe("zone.new_precinct");

    bootRig.handle.dispose();
    expect(bootRig.physics.status().initialised).toBe(false);
    expect(bootRig.renderer.isDisposed).toBe(true);
    expect(bootRig.handle.loop).toBeNull();
  });

  it("boots from defaults when a previous session left an unreadable envelope", async () => {
    const storage = new MemoryStorage();
    storage.setItem(SAVE_STORAGE_KEY, "}"); // a truncated write from a crash
    const bootRig = await rig(storage);

    // The store refuses it and keeps the bytes (CORE-001a Note 5); boot must not break.
    expect(
      bootRig.handle.report.messages.some((message) => message.startsWith("save-loaded: save refused:")),
    ).toBe(true);
    expect(bootRig.handle.save.current().progress.currentZoneId).toBeUndefined();
    expect(storage.raw()).toBe("}");

    // And the game still runs: the loop steps the world on the very next frame, and the
    // panel — which is frame output — carries the diagnosis.
    bootRig.pump(5);
    expect(bootRig.physics.stepLog).toHaveLength(5);
    expect(bootRig.panel.textContent).toContain("save: error");
  });
});
