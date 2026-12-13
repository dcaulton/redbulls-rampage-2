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
  Transform,
  TriggerEvent,
  Vector3,
} from "@rbr2/shared";
import {
  boot,
  identityOf,
  PhysicsStartupError,
  startDriverLoop,
  type BootOptions,
  type DriverLoop,
  type PhysicsWorld,
} from "./boot";
import type { CapabilityProbe } from "./capability";
import { placeholderNoticeText, PlaceholderRenderer } from "./placeholder-renderer";
import { TemporaryEventBus } from "./temporary-event-bus";

/**
 * Debug-overlay and boot-wiring contract (ARCH-001 + GRND-001b).
 *
 * 09_ACCEPTANCE_AND_RISKS.md "Boot and renderer" requires the overlay to show the
 * selected backend and quality tier, and GRND-001 requires it to show the physics
 * backend, body count and step Hz. Those criteria are easy to ship without, because
 * the shell's canvas is intentionally blank — so both are pinned here.
 *
 * The unit project runs in `node` (vitest.config.ts: "no browser, no GPU, no WASM"),
 * so the DOM is a structural stand-in, the frame clock is injected through
 * DriverLoopOptions, and `boot()` is always handed an injected renderer, physics
 * binding and capability probe. Real Rapier is exercised in the integration project
 * (`test/boot-rapier-physics.test.ts`), never here. fixedStepMs is an exact integer
 * so tick counts never depend on float rounding of 1000/60.
 */

interface TextRoot {
  textContent: string;
}

interface Harness {
  readonly loop: DriverLoop;
  readonly overlay: TextRoot;
  readonly physics: StubPhysics;
}

/** A probe with no WebGPU and a WebGL2 context that always exists — no GPU needed. */
const WEBGL2_PROBE: CapabilityProbe = {
  gpu: undefined,
  createWebGL2Context: () => ({}),
  devicePixelRatio: 1,
  hardwareConcurrency: 2,
};

/**
 * Minimal `IPhysics` + `status()` stand-in that records what the composition root
 * asks of it. `@rbr2/testing`'s MockPhysics is deliberately not used: the integration
 * project is the only place allowed to import that package.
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

function harness(
  backend: RendererBackend,
  qualityTier: QualityTier,
  physics = stubPhysics(),
): Harness {
  const overlay: TextRoot = { textContent: "" };
  const frames: Array<(t: number) => void> = [];

  const loop = startDriverLoop({
    bus: new TemporaryEventBus(),
    renderer: new PlaceholderRenderer(backend, qualityTier),
    physics,
    debugRoot: overlay as TextRoot as HTMLElement,
    backend,
    qualityTier,
    fixedStepMs: 16,
    now: () => 0,
    requestFrame: (cb) => {
      frames.push(cb);
      return frames.length;
    },
    cancelFrame: () => {
      frames.length = 0;
    },
  });

  return { loop, overlay, physics };
}

/** `boot()` inputs with every browser dependency substituted. */
function bootOptions(overrides: Partial<BootOptions> = {}): BootOptions {
  return {
    canvas: {} as unknown as HTMLCanvasElement,
    overlayRoot: {} as unknown as HTMLElement,
    debugRoot: {} as unknown as HTMLElement,
    capabilityProbe: WEBGL2_PROBE,
    createPhysics: () => ({ backend: "stub", world: stubPhysics() }),
    ...overrides,
  };
}

describe("driver-loop debug overlay", () => {
  it("leads with the selected backend and quality tier", () => {
    const { loop, overlay } = harness("webgl2", "low");
    loop.pump(16);

    expect(overlay.textContent.startsWith("webgl2/low")).toBe(true);
    expect(overlay.textContent).toContain("ticks 1");
    expect(overlay.textContent).toContain("step 16.0ms");
    expect(overlay.textContent).toContain("listeners 0");
    loop.stop();
  });

  it("keeps the identity stable while the counters advance", () => {
    const { loop, overlay } = harness("webgpu", "high");
    loop.pump(16);
    const first = overlay.textContent;
    loop.pump(32);

    expect(overlay.textContent.startsWith("webgpu/high  ticks 3")).toBe(true);
    expect(overlay.textContent).not.toBe(first);
    loop.stop();
  });

  it("reports the same identity string the boot record uses", () => {
    const { loop, overlay } = harness("webgpu", "medium");
    loop.pump(16);

    expect(overlay.textContent.startsWith(`${identityOf("webgpu", "medium")}  `)).toBe(true);
    loop.stop();
  });

  it("shows the physics backend, body count and step Hz", () => {
    const { loop, overlay } = harness(
      "webgl2",
      "low",
      stubPhysics({ status: { initialised: true, wasmLoaded: true, bodyCount: 7, stepHz: 60 } }),
    );
    loop.pump(16);

    // GRND-001 deliverable: "Debug overlay gains a physics line: backend, body count, step Hz."
    expect(overlay.textContent).toContain("physics: stub · bodies 7 · 60 Hz");
    loop.stop();
  });

  it("steps physics once per fixed tick, at the fixed step in seconds", () => {
    const { loop, physics } = harness("webgl2", "low");
    loop.pump(40); // 2 full ticks of 16ms plus 8ms left in the accumulator
    loop.pump(8); // ...which completes the third tick here

    expect(physics.stepCalls).toEqual([0.016, 0.016, 0.016]);
    loop.stop();
  });

  it("does not step physics for a frame shorter than one fixed tick", () => {
    const { loop, physics } = harness("webgl2", "low");
    loop.pump(8);

    expect(physics.stepCalls).toEqual([]);
    loop.stop();
  });
});

describe("boot physics stage", () => {
  it("initialises the world with the contract's gravity and step rate", async () => {
    const physics = stubPhysics();
    const handle = await boot(
      bootOptions({ createPhysics: () => ({ backend: "stub", world: physics }) }),
    );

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

  it("reports the WASM-backed world in the boot report and the stage log", async () => {
    const handle = await boot(bootOptions());

    expect(handle.report.physicsWasmLoaded).toBe(true);
    expect(handle.report.reached).toBe("loop-started");
    expect(handle.report.backend).toBe("webgl2");
    expect(handle.report.messages).toContain("physics-loaded: stub · bodies 1 · 60 Hz");
    expect(handle.physics.backend).toBe("stub");
    handle.dispose();
  });

  it("disposes the physics world alongside the renderer", async () => {
    const physics = stubPhysics();
    const handle = await boot(
      bootOptions({ createPhysics: () => ({ backend: "stub", world: physics }) }),
    );

    handle.dispose();
    expect(physics.disposeCount).toBe(1);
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

describe("placeholder renderer notice", () => {
  it("names the backend, the stub, and the packet that unblocks a scene", () => {
    const notice = placeholderNoticeText("webgl2", "low");

    expect(notice).toContain("webgl2/low");
    expect(notice).toContain("placeholder");
    expect(notice).toContain("RNDR-001");
  });
});
