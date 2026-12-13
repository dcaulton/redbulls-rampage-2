import { describe, expect, it } from "vitest";
import type {
  CharacterDesc,
  ColliderShape,
  CollisionEvent,
  MovementIntent,
  PhysicsOptions,
  PhysicsStatus,
  QualityTier,
  QueryResult,
  RayHit,
  RendererBackend,
  RigidBodyDesc,
  IRenderer,
  SaveEnvelope,
  Transform,
  TriggerEvent,
  Vector3,
} from "@rbr2/shared";
import { SAVE_STORAGE_KEY, debugOverlayIdentity, GameEventBus, type StorageLike } from "@rbr2/game-core";
import {
  boot,
  PhysicsStartupError,
  resolveShowDebugOverlay,
  type BootOptions,
  type GameHandle,
  type PhysicsWorld,
} from "./boot";
import type { CapabilityProbe } from "./capability";
import { placeholderNoticeText, PlaceholderRenderer } from "./placeholder-renderer";

/**
 * Composition-root contract (GRND-001 / GRND-001b / CORE-001b).
 *
 * 09_ACCEPTANCE_AND_RISKS.md "Boot and renderer" requires the debug overlay to show the
 * selected backend and quality tier, GRND-001 adds the physics backend, body count and step
 * Hz, and CORE-001b adds what game-core's save adapter and heat system contribute. Those
 * criteria are easy to ship without, because the shell's canvas is intentionally blank — so
 * they are pinned here, at the seam that produces them.
 *
 * CORE-001b moved the frame pump into game-core's `createFixedLoop` and the overlay's
 * formatting into `formatDebugOverlay`. The cases that used to construct driver-loop
 * options by hand (spiral-of-death cap, fractional remainder, stop idempotency) are now
 * `packages/game-core/src/core/fixed-loop.test.ts`'s; what remains is the composition
 * root's own responsibility: what gets registered on the loop, what one rendered frame
 * does to the renderer and the panel, and how save state reaches the boot log.
 *
 * The unit project runs in `node` (vitest.config.ts: "no browser, no GPU, no WASM"), so the
 * DOM is a structural stand-in, the frame clock is injected through `GameHandle.start`, and
 * `boot()` is always handed a renderer, a physics binding, a capability probe and a storage
 * double. Real Rapier is exercised in the integration project
 * (`test/boot-rapier-physics.test.ts`), never here. `fixedStepMs` is an exact integer so
 * tick counts never depend on float rounding of 1000/60.
 */

interface TextRoot {
  textContent: string;
}

/** A probe with no WebGPU and a WebGL2 context that always exists — no GPU needed. */
const WEBGL2_PROBE: CapabilityProbe = {
  gpu: undefined,
  createWebGL2Context: () => ({}),
  devicePixelRatio: 1,
  hardwareConcurrency: 2,
};

/** The same WebGL2 path on an 8-core machine -> tier "medium". */
const WEBGL2_MEDIUM_PROBE: CapabilityProbe = { ...WEBGL2_PROBE, hardwareConcurrency: 8 };

/** A WebGPU adapter is present -> WebGPU wins; 8 cores at dpr 1 -> tier "high". */
const WEBGPU_PROBE: CapabilityProbe = {
  gpu: { requestAdapter: async () => ({ name: "test-adapter" }) },
  createWebGL2Context: () => ({}),
  devicePixelRatio: 1,
  hardwareConcurrency: 8,
};

/**
 * Minimal `IPhysics` + `status()` stand-in that records what the composition root asks of
 * it. `@rbr2/testing`'s MockPhysics is deliberately not used here: the integration project
 * is the only place allowed to import that package (ARCH-001).
 */
interface StubPhysics extends PhysicsWorld {
  readonly backend: string;
  readonly inits: PhysicsOptions[];
  readonly stepCalls: number[];
  readonly characters: CharacterDesc[];
  disposeCount: number;
}

function stubPhysics(
  behaviour: { initThrows?: Error; status?: PhysicsStatus } = {},
): StubPhysics {
  const status = behaviour.status ?? {
    initialised: true,
    wasmLoaded: true,
    bodyCount: 1,
    stepHz: 60,
  };
  const stub: StubPhysics = {
    backend: "stub",
    inits: [],
    stepCalls: [],
    characters: [],
    disposeCount: 0,
    async init(options: PhysicsOptions): Promise<void> {
      if (behaviour.initThrows) throw behaviour.initThrows;
      stub.inits.push(options);
    },
    step(dt: number): void {
      stub.stepCalls.push(dt);
    },
    createCharacter(_id: string, desc: CharacterDesc): void {
      stub.characters.push(desc);
    },
    createBody(_id: string, _desc: RigidBodyDesc): void {},
    removeBody(_id: string): void {},
    applyMovementIntent(_id: string, _intent: MovementIntent): void {},
    applyImpulse(_id: string, _impulse: Vector3): void {},
    setKinematicTarget(_id: string, _target: Transform): void {},
    getTransform: (): Transform => ({
      position: { x: 0, y: 0, z: 0 },
      rotation: { x: 0, y: 0, z: 0, w: 1 },
    }),
    getVelocity: (): Vector3 => ({ x: 0, y: 0, z: 0 }),
    raycast(): RayHit | null {
      return null;
    },
    queryShape(_shape: ColliderShape): QueryResult[] {
      return [];
    },
    drainCollisionEvents(): CollisionEvent[] {
      return [];
    },
    drainTriggerEvents(): TriggerEvent[] {
      return [];
    },
    status: (): PhysicsStatus => status,
    dispose(): void {
      stub.disposeCount += 1;
    },
  };
  return stub;
}

/**
 * The real `PlaceholderRenderer` (the production default) with call counting added, so the
 * D-708 split — one update+render per animation frame, one physics step per fixed tick — is
 * asserted against the adapter boot would actually mount rather than a hand-written stub.
 */
function countingRenderer(
  backend: RendererBackend,
  qualityTier: QualityTier,
): { renderer: IRenderer; counts: { init: number; update: number; render: number; dispose: number } } {
  const inner = new PlaceholderRenderer(backend, qualityTier);
  const counts = { init: 0, update: 0, render: 0, dispose: 0 };
  const renderer: IRenderer = {
    backend: inner.backend,
    qualityTier: inner.qualityTier,
    init: async (canvas, options) => {
      counts.init += 1;
      await inner.init(canvas, options);
    },
    resize: (width, height, dpr) => inner.resize(width, height, dpr),
    setActiveZones: (zones) => inner.setActiveZones(zones),
    update: (frame) => {
      counts.update += 1;
      inner.update(frame);
    },
    render: (frame) => {
      counts.render += 1;
      inner.render(frame);
    },
    createOrUpdateEntity: (entity) => inner.createOrUpdateEntity(entity),
    removeEntity: (entityId) => inner.removeEntity(entityId),
    spawnVfx: (cue) => inner.spawnVfx(cue),
    setCameraState: (state) => inner.setCameraState(state),
    onDeviceLost: (handler) => inner.onDeviceLost(handler),
    dispose: () => {
      counts.dispose += 1;
      inner.dispose();
    },
  };
  return { renderer, counts };
}

/** In-memory `StorageLike` (game-core's own seam) that records which keys were touched. */
interface FakeStorage extends StorageLike {
  readonly reads: string[];
  readonly writes: string[];
  raw(): string | null;
}

function fakeStorage(initial: Record<string, string> = {}): FakeStorage {
  const items = new Map<string, string>(Object.entries(initial));
  const reads: string[] = [];
  const writes: string[] = [];
  return {
    reads,
    writes,
    raw: (): string | null => items.get(SAVE_STORAGE_KEY) ?? null,
    getItem: (key: string): string | null => {
      reads.push(key);
      return items.get(key) ?? null;
    },
    setItem: (key: string, value: string): void => {
      writes.push(key);
      items.set(key, value);
    },
    removeItem: (key: string): void => {
      items.delete(key);
    },
  };
}

/**
 * A save file as a previous session would have written it. Every container
 * `parseStoredEnvelope` checks (migrations.ts `matchesEnvelopeShape`) is present: that
 * validator refuses a payload missing a field rather than repairing it, so a test envelope
 * that only carried `settings`/`progress` would read back as a corrupt save.
 */
function savedEnvelope(overrides: Partial<SaveEnvelope> = {}): string {
  const envelope: SaveEnvelope = {
    version: 1,
    createdAt: "2026-01-01T00:00:00.000Z",
    updatedAt: "2026-01-02T00:00:00.000Z",
    settings: { showDebugOverlay: true },
    progress: { currentZoneId: "zone.downtown", flags: {} },
    lockerStash: {},
    watchedCutscenes: [],
    challengeScores: {},
    sandboxState: {},
    ...overrides,
  };
  return JSON.stringify(envelope);
}

/** `boot()` inputs with every browser dependency substituted. */
function bootOptions(overrides: Partial<BootOptions> = {}): BootOptions {
  return {
    canvas: {} as unknown as HTMLCanvasElement,
    overlayRoot: {} as unknown as HTMLElement,
    debugRoot: { textContent: "" } as unknown as HTMLElement,
    debugErrorRoot: { textContent: "" } as unknown as HTMLElement,
    capabilityProbe: WEBGL2_PROBE,
    createPhysics: () => ({ backend: "stub", world: stubPhysics() }),
    // `null` is "storage is not available at all" — the neutral default, so a test only
    // exercises the save path when it hands boot a storage double on purpose.
    storage: null,
    ...overrides,
  };
}

interface Rig {
  readonly handle: GameHandle;
  readonly physics: StubPhysics;
  readonly counts: { init: number; update: number; render: number; dispose: number };
  readonly storage: FakeStorage | null;
  /** The debug panel's text — the one line game-core's formatter owns. */
  panel(): string;
  /** The line `main.ts` mounts beneath the panel for the full save error. */
  errorLine(): string;
  /** Drive `frames` animation frames, each `frameMs` of wall time apart. */
  pump(frames: number, frameMs?: number): void;
  stop(): void;
}

interface RigOptions {
  readonly probe?: CapabilityProbe;
  readonly physics?: StubPhysics;
  readonly storage?: StorageLike | null;
  readonly fixedStepMs?: number;
}

/**
 * Boots the composition root with all four external dependencies substituted — renderer,
 * physics, capability probe, storage — then returns a handle whose loop is driven by
 * `pump`, which advances the injected clock and fires the frame callback the loop asked
 * for. This is the same seam `test/boot-rapier-physics.test.ts` uses; only the physics and
 * the storage differ.
 */
async function rig(options: RigOptions = {}): Promise<Rig> {
  const { renderer, counts } = countingRenderer("webgl2", "low");
  const physics = options.physics ?? stubPhysics();
  const storage: StorageLike | null = options.storage === undefined ? fakeStorage() : options.storage;
  const panel: TextRoot = { textContent: "" };
  const errorLine: TextRoot = { textContent: "" };

  const handle = await boot(
    bootOptions({
      debugRoot: panel as unknown as HTMLElement,
      debugErrorRoot: errorLine as unknown as HTMLElement,
      capabilityProbe: options.probe ?? WEBGL2_PROBE,
      createRenderer: () => renderer,
      createPhysics: () => ({ backend: "stub", world: physics }),
      storage,
    }),
  );

  const fixedStepMs = options.fixedStepMs ?? 16;
  let clockMs = 0;
  let pending: ((timeMs: number) => void) | null = null;
  const stop = handle.start({
    fixedStepMs,
    now: () => clockMs,
    requestFrame: (callback) => {
      pending = callback;
      return 1;
    },
    cancelFrame: () => {
      pending = null;
    },
  });

  return {
    handle,
    physics,
    counts,
    storage:
      storage !== null && typeof (storage as FakeStorage).raw === "function"
        ? (storage as FakeStorage)
        : null,
    panel: (): string => panel.textContent,
    errorLine: (): string => errorLine.textContent,
    pump: (frames: number, frameMs = fixedStepMs): void => {
      for (let i = 0; i < frames; i += 1) {
        const frame = pending;
        if (!frame) throw new Error("the fixed loop stopped requesting frames");
        clockMs += frameMs;
        frame(clockMs);
      }
    },
    stop,
  };
}

describe("boot stage order and report", () => {
  it("records the canonical stage order, with the save read before the renderer", async () => {
    // 07:131 order, with CORE-001b's real save stage in place of GRND-001's placeholder:
    // settings must be in hand before anything that reads a preference is built.
    const handle = await boot(bootOptions({ storage: fakeStorage() }));

    const order = [
      "shell-mounted",
      "input-initialised",
      "ui-initialised",
      "save-loaded",
      "audio-gate",
      "renderer-detected",
      "content-loaded",
      "physics-loaded",
    ];
    const stages = handle.report.messages
      .map((message) => order.indexOf(message.split(":")[0] ?? ""))
      .filter((index) => index >= 0);

    expect(stages).toEqual([0, 1, 2, 3, 4, 5, 6, 7]);
    expect(handle.report.reached).toBe("loop-started");
    handle.dispose();
  });

  it("initialises the world with the contract's gravity, step rate and WASM strategy", async () => {
    const physics = stubPhysics();
    const handle = await boot(bootOptions({ createPhysics: () => ({ backend: "stub", world: physics }) }));

    // DEFAULT_GRAVITY / DEFAULT_FIXED_STEP_HZ from packages/shared/src/physics.ts,
    // plus the bundled-WASM strategy GRND-001 records for @dimforge/rapier3d-compat.
    expect(physics.inits).toEqual([
      { gravity: { x: 0, y: -24, z: 0 }, fixedStepHz: 60, wasmSource: "bundled" },
    ]);
    // The one body the boot shell owns: the player capsule, from PLAYER_CAPSULE.
    expect(physics.characters).toEqual([
      { halfHeight: 0.6, radius: 0.35, mass: 1.8, standingUp: true },
    ]);
    handle.dispose();
  });

  it("reports the backend, the WASM flag and the physics line", async () => {
    const handle = await boot(bootOptions());

    expect(handle.report.reached).toBe("loop-started");
    expect(handle.report.backend).toBe("webgl2");
    expect(handle.report.qualityTier).toBe("low");
    expect(handle.report.physicsWasmLoaded).toBe(true);
    expect(handle.report.messages).toContain("physics-loaded: stub · bodies 1 · 60 Hz");
    expect(handle.physics.backend).toBe("stub");
    handle.dispose();
  });

  it("stops the boot with a named error when the physics world cannot start", async () => {
    // 07:399 — WASM failure is a hard stop; nothing may report a running game.
    const physics = stubPhysics({
      initThrows: new Error("WebAssembly.instantiate: bad binary"),
    });
    const options = bootOptions({
      createPhysics: () => ({ backend: "stub", world: physics }),
    });

    let failure: PhysicsStartupError | undefined;
    await boot(options).catch((caught: unknown) => {
      failure = caught as PhysicsStartupError;
    });

    expect(failure).toBeInstanceOf(PhysicsStartupError);
    expect(failure?.backend).toBe("stub");
    expect(failure?.causeMessage).toBe("WebAssembly.instantiate: bad binary");
    expect(failure?.message).toContain("cannot run without physics");

    // init() never completed, so no world was created and no capsule was added.
    expect(physics.inits).toEqual([]);
    expect(physics.characters).toEqual([]);
  });
});

describe("fixed loop wiring", () => {
  it("registers the sim systems only when the handle starts", async () => {
    // `boot()` deliberately has no loop: starting frames is `start()`'s job, and the loop
    // carries exactly the two sim systems the composition root owns.
    const handle = await boot(bootOptions({ storage: fakeStorage() }));
    expect(handle.loop).toBeNull();

    const stop = handle.start({
      fixedStepMs: 16,
      now: () => 0,
      requestFrame: () => 1,
      cancelFrame: () => {},
    });

    expect(handle.loop?.systemCount()).toBe(2); // physics, heat
    expect(handle.loop?.running).toBe(true);
    expect(handle.loop?.fixedStepMs).toBe(16);

    stop();
    expect(handle.loop).toBeNull(); // stop clears the handle's reference
    handle.dispose();
  });

  it("steps physics once per fixed tick, at the fixed step in seconds", async () => {
    const bootRig = await rig();

    bootRig.pump(2); // two 16ms frames -> two ticks
    bootRig.pump(1, 8); // ...and a short frame that completes no tick
    expect(bootRig.physics.stepCalls).toEqual([0.016, 0.016]);

    bootRig.pump(1, 8); // the 8ms left over from frame three completes the third tick
    expect(bootRig.physics.stepCalls).toEqual([0.016, 0.016, 0.016]);
    bootRig.stop();
    bootRig.handle.dispose();
  });

  it("renders every frame but steps physics only on ticks", async () => {
    // D-708: the render rate is free, the simulation rate is not. This is the assertion
    // that stops a future change from moving `world.step` back onto the render path.
    const bootRig = await rig();

    bootRig.pump(3);
    expect(bootRig.counts.render).toBe(3);
    expect(bootRig.counts.update).toBe(3);
    expect(bootRig.physics.stepCalls).toHaveLength(3);

    bootRig.pump(1, 8); // a short frame still renders, and simulates nothing
    expect(bootRig.counts.render).toBe(4);
    expect(bootRig.counts.update).toBe(4);
    expect(bootRig.physics.stepCalls).toHaveLength(3);
    bootRig.stop();
    bootRig.handle.dispose();
  });

  it("refuses to start a second loop on the same handle", async () => {
    const bootRig = await rig();

    expect(() =>
      bootRig.handle.start({
        fixedStepMs: 16,
        now: () => 0,
        requestFrame: () => 1,
        cancelFrame: () => {},
      }),
    ).toThrow(/start\(\) called twice/);
    bootRig.stop();
    bootRig.handle.dispose();
  });

  it("disposes the renderer and the physics world, and stops the pump", async () => {
    const bootRig = await rig();

    bootRig.handle.dispose();
    expect(bootRig.counts.dispose).toBe(1);
    expect(bootRig.physics.disposeCount).toBe(1);
    expect(bootRig.handle.loop).toBeNull();
    expect(bootRig.handle.report.reached).toBe("loop-started");
  });

  it("publishes heat on the one bus the handle exposes", async () => {
    // 07 "Event bus": one bus per game. If boot built a second bus for heat, the listener
    // registered on `handle.bus` below would never fire.
    const handle = await boot(bootOptions({ storage: fakeStorage() }));
    expect(handle.bus).toBeInstanceOf(GameEventBus);

    const events: Array<{ from: number; to: number }> = [];
    handle.bus.on("heat.changed", (payload) => {
      events.push({ from: payload.from, to: payload.to });
    });
    handle.heat.addHeat(2, "test.trick");

    expect(events).toEqual([{ from: 0, to: 2 }]);
    handle.dispose();
  });

  it("decays heat against simulated time, not against wall-clock or render frames", async () => {
    // heat.ts decays at HEAT_MAX_VALUE / HEAT_COOLDOWN_SECONDS = 1/60 of a point per second,
    // integrated from the fixed step: 60 ticks of 16ms is 0.96s of simulated time, so the
    // accumulator drops 0.016. A frame that simulates nothing must not decay anything.
    const bootRig = await rig();
    bootRig.handle.heat.addHeat(2, "test.trick");
    expect(bootRig.handle.heat.value).toBe(2); // no frames yet: nothing has decayed

    bootRig.pump(60);
    expect(bootRig.handle.heat.value).toBeCloseTo(2 - 0.96 / 60, 6);
    expect(bootRig.handle.heat.level).toBe(2);
    expect(bootRig.panel()).toContain("heat: 2/1.98");
    bootRig.stop();
    bootRig.handle.dispose();
  });
});

describe("debug overlay", () => {
  it("leads with the selected backend and quality tier, then the loop counters", async () => {
    const bootRig = await rig();
    bootRig.pump(1);

    expect(bootRig.panel().startsWith("webgl2/low  ticks 1")).toBe(true);
    expect(bootRig.panel()).toContain("fps 63"); // 1000 / 16ms frame
    expect(bootRig.panel()).toContain("step 16.0ms");
    expect(bootRig.panel()).toContain("frame 16.0ms  frames 1");
    expect(bootRig.panel()).toContain("listeners 0");
    bootRig.stop();
    bootRig.handle.dispose();
  });

  it("keeps the identity stable while the counters advance", async () => {
    const bootRig = await rig({ probe: WEBGPU_PROBE });
    bootRig.pump(1);
    const first = bootRig.panel();
    bootRig.pump(2);

    expect(bootRig.panel().startsWith("webgpu/high  ticks 3")).toBe(true);
    expect(bootRig.panel()).not.toBe(first);
    bootRig.stop();
    bootRig.handle.dispose();
  });

  it("prints the same identity string the boot record is built from", async () => {
    // The local `identityOf` GRND-001b deleted had exactly this job; the formatter in
    // game-core now owns it, so the overlay and any log line cannot disagree by accident.
    const bootRig = await rig({ probe: WEBGL2_MEDIUM_PROBE });
    bootRig.pump(1);

    expect(bootRig.panel().startsWith(`${debugOverlayIdentity("webgl2", "medium")}  ticks`)).toBe(true);
    bootRig.stop();
    bootRig.handle.dispose();
  });

  it("shows the physics backend, body count and step Hz", async () => {
    // GRND-001 deliverable: "Debug overlay gains a physics line: backend, body count, step Hz."
    const bootRig = await rig({
      physics: stubPhysics({
        status: { initialised: true, wasmLoaded: true, bodyCount: 7, stepHz: 60 },
      }),
    });
    bootRig.pump(1);

    expect(bootRig.panel()).toContain("physics: stub · bodies 7 · 60 Hz");
    bootRig.stop();
    bootRig.handle.dispose();
  });

  it("reports heat as level and accumulator, and the loaded save's zone", async () => {
    const bootRig = await rig({ storage: fakeStorage({ [SAVE_STORAGE_KEY]: savedEnvelope() }) });
    bootRig.handle.heat.addHeat(1, "test.trick");
    bootRig.pump(1);

    expect(bootRig.panel()).toContain("heat: 1/1.00");
    // Until WRLD-001 publishes an active zone, the save's progress record is the source.
    expect(bootRig.panel()).toContain("zone: zone.downtown");

    // ...and it is read live, so the zone hook WRLD-001 will call shows up next frame.
    bootRig.handle.save.setCurrentZone("zone.new_precinct");
    bootRig.pump(1);
    expect(bootRig.panel()).toContain("zone: zone.new_precinct");
    bootRig.stop();
    bootRig.handle.dispose();
  });

  it("cold-boots with idle heat, an empty save and no content diagnostics", async () => {
    const bootRig = await rig();
    bootRig.pump(1);

    expect(bootRig.panel()).toContain("heat: 0/0.00");
    expect(bootRig.panel()).toContain("zone: none");
    expect(bootRig.panel()).toContain("score: n/a"); // PRNK-001 owns score emitters
    expect(bootRig.panel()).toContain("authorities: none"); // AUTH-001 owns these
    expect(bootRig.panel()).toContain("content: none");
    expect(bootRig.panel()).toContain("save: ok · empty");
    expect(bootRig.errorLine()).toBe("none");
    bootRig.stop();
    bootRig.handle.dispose();
  });
});

describe("save adapter at the boot seam", () => {
  it("reports a missing save and boots from defaults", async () => {
    const handle = await boot(bootOptions({ storage: fakeStorage() }));

    expect(handle.report.messages).toContain(
      "save-loaded: no save found; starting from defaults",
    );
    expect(handle.saveStatus().available).toBe(true);
    expect(handle.save.current().progress.currentZoneId).toBeUndefined();
    handle.dispose();
  });

  it("reads the envelope into the service before anything asks for a setting", async () => {
    const storage = fakeStorage({ [SAVE_STORAGE_KEY]: savedEnvelope() });
    const handle = await boot(bootOptions({ storage }));

    expect(storage.reads).toContain(SAVE_STORAGE_KEY);
    expect(
      handle.report.messages.some((message) =>
        message.startsWith("save-loaded: loaded v1 in zone.downtown, debug overlay on"),
      ),
    ).toBe(true);
    expect(handle.save.current().progress.currentZoneId).toBe("zone.downtown");
    expect(handle.save.current().settings.showDebugOverlay).toBe(true);
    handle.dispose();
  });

  it("refuses an unreadable envelope and says so on the boot log, the line and the panel", async () => {
    // local-save-store.ts, CORE-001a Note 5: a corrupt envelope is refused, not repaired,
    // and the raw bytes stay on disk for a human to inspect. Boot must still boot.
    const bootRig = await rig({ storage: fakeStorage({ [SAVE_STORAGE_KEY]: "{not an envelope" }) });

    expect(
      bootRig.handle.report.messages.some((message) => message.startsWith("save-loaded: save refused:")),
    ).toBe(true);
    bootRig.pump(1); // the panel is frame output; nothing paints before a frame
    expect(bootRig.panel()).toContain("save: error");
    expect(bootRig.errorLine().startsWith("last save error:")).toBe(true);
    expect(bootRig.handle.saveStatus().lastError).not.toBeNull();
    // Note 5: the refused bytes are copied to a `.corrupt` sibling and the original is left
    // alone, so a bad build cannot silently eat a player's progress.
    expect(bootRig.storage?.getItem(`${SAVE_STORAGE_KEY}.corrupt`)).toBe("{not an envelope");
    expect(bootRig.storage?.raw()).toBe("{not an envelope");
    bootRig.stop();
    bootRig.handle.dispose();
  });

  it("boots with saving disabled when storage is unavailable", async () => {
    // Private mode / blocked third-party storage: 07 "Error handling" forbids a save
    // problem from aborting the game, so this is a degraded boot, not a fatal one.
    const handle = await boot(bootOptions({ storage: null }));

    expect(handle.report.messages).toContain(
      "save-loaded: storage unavailable; starting from defaults, saving is disabled",
    );
    expect(handle.saveStatus().available).toBe(false);
    handle.dispose();
  });

  it("writes the envelope back through the storage adapter on flush", async () => {
    // The `beforeunload` path `main.ts` installs; the write itself is game-core's job, so
    // what is pinned here is that boot handed the service the adapter that really writes.
    const storage = fakeStorage();
    const handle = await boot(bootOptions({ storage }));

    handle.save.setCurrentZone("zone.new_precinct");
    const outcome = await handle.save.flush();

    expect(outcome.ok).toBe(true);
    expect(storage.writes).toContain(SAVE_STORAGE_KEY);
    const written = JSON.parse(storage.raw() ?? "{}") as SaveEnvelope;
    expect(written.progress.currentZoneId).toBe("zone.new_precinct");
    handle.dispose();
  });
});

describe("debug overlay visibility rule", () => {
  it("lets the loaded save decide, and falls back to the dev default", () => {
    // 07:131 step 4: settings load first, so they are the switch. `?debug=` only speaks
    // for a save that never recorded the setting.
    expect(resolveShowDebugOverlay(true, false)).toBe(true);
    expect(resolveShowDebugOverlay(false, true)).toBe(false);
    expect(resolveShowDebugOverlay(undefined, true)).toBe(true);
    expect(resolveShowDebugOverlay(undefined, false)).toBe(false);
  });
});

describe("placeholder renderer notice", () => {
  it("names the backend, the stub, and the packet that unblocks a scene", () => {
    const notice = placeholderNoticeText("webgl2", "low");

    expect(notice).toContain("webgl2/low");
    expect(notice).toContain("placeholder");
    expect(notice).toContain("RNDR-001");
  });
});
