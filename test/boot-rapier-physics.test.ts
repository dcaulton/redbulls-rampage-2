/**
 * GRND-001b integration: the composition root boots the **real** Rapier WASM adapter.
 *
 * GRND-001's acceptance line — "boot() with fake renderer + real physics reports a
 * WebGL2-or-WebGPU renderer backend and `rapier` physics with body count 1", and
 * "boot with FakeRenderer + real RapierPhysics yields a settled capsule and a
 * populated debug line".
 *
 * What makes this an integration test rather than a second look at the adapter:
 * `createPhysics` is deliberately NOT passed, so `boot()` builds the default binding
 * itself — Rapier's WASM, loaded through `apps/web`, not a double. Nothing here
 * imports `@rbr2/physics-rapier`; if the composition root stopped wiring it up, these
 * cases would go red. The renderer is `@rbr2/testing`'s MockRenderer (the packet's
 * "FakeRenderer"), and the capability probe is stubbed so detection picks WebGL2
 * without a GPU. `handle.start()` then runs the real driver loop off an injected
 * clock, because `node` has no `requestAnimationFrame`. The 07:399 WASM-failure path is
 * covered in the unit project (`apps/web/src/boot.test.ts`, `fatal-screen.test.ts`).
 *
 * One Rapier world is alive per test; `afterEach` frees it (`dispose()` → `world.free()`).
 */
import { afterEach, describe, expect, it } from "vitest";
import type { RigidBodyDesc } from "@rbr2/shared";
import { MockRenderer } from "@rbr2/testing";
import {
  boot,
  PLAYER_CHARACTER,
  PLAYER_ENTITY_ID,
  type GameHandle,
} from "../apps/web/src/boot";
import type { CapabilityProbe } from "../apps/web/src/capability";

/** The default fixed step (DEFAULT_FIXED_STEP_HZ = 60) in milliseconds. */
const STEP_MS = 1000 / 60;

/** No WebGPU, a WebGL2 context that always exists, 8 cores → tier "medium". */
const WEBGL2_PROBE: CapabilityProbe = {
  gpu: undefined,
  createWebGL2Context: () => ({}),
  devicePixelRatio: 1,
  hardwareConcurrency: 8,
};

/**
 * The boot shell creates exactly one body — the player capsule — because GRND-001
 * specifies the overlay as `bodies 1`, so the booted world has nothing to land on.
 * The test adds a floor through the public `IPhysics` contract, the same call zone
 * content will make, so "settled" means Rapier resolved a real contact. Its top face
 * sits at y = -0.5 and the capsule spawns with its bottom at y = 0, so it falls 0.5 m.
 */
const FLOOR: RigidBodyDesc = {
  kind: "fixed",
  transform: { position: { x: 0, y: -1.5, z: 0 }, rotation: { x: 0, y: 0, z: 0, w: 1 } },
  collider: { kind: "cuboid", halfExtents: { x: 60, y: 1, z: 60 } },
  semanticTag: "ground",
};
const FLOOR_ID = "arena.test_floor";

/** `createCharacter` spawns at `halfHeight + radius` (rapier-physics.ts). */
const SPAWN_Y = PLAYER_CHARACTER.halfHeight + PLAYER_CHARACTER.radius;
/** Centre height once resting on a floor whose top face is at y = -0.5. */
const REST_Y = SPAWN_Y - 0.5;

interface Rig {
  readonly handle: GameHandle;
  readonly overlay: { textContent: string };
  readonly renderer: MockRenderer;
  /** Drive N animation frames, one fixed tick each. */
  run(frames: number): void;
  stop(): void;
}

const booted: GameHandle[] = [];

afterEach(() => {
  for (const handle of booted.splice(0)) handle.dispose();
});

async function bootRapier(): Promise<Rig> {
  const overlay = { textContent: "" };
  const renderer = new MockRenderer("webgl2", "medium");

  const handle = await boot({
    canvas: {} as unknown as HTMLCanvasElement,
    overlayRoot: {} as unknown as HTMLElement,
    debugRoot: overlay as unknown as HTMLElement,
    capabilityProbe: WEBGL2_PROBE,
    createRenderer: () => renderer,
  });
  booted.push(handle);

  let clockMs = 0;
  let pending: ((t: number) => void) | null = null;
  const stop = handle.start({
    fixedStepMs: STEP_MS,
    now: () => clockMs,
    requestFrame: (cb) => {
      pending = cb;
      return 1;
    },
    cancelFrame: () => {
      pending = null;
    },
  });

  const run = (frames: number): void => {
    for (let i = 0; i < frames; i += 1) {
      const frame = pending;
      if (!frame) throw new Error("driver loop stopped requesting frames");
      clockMs += STEP_MS;
      frame(clockMs);
    }
  };

  return { handle, overlay, renderer, run, stop };
}

describe("boot with real Rapier physics", () => {
  it("reports a WebGL2 renderer and a rapier world holding one capsule", async () => {
    const rig = await bootRapier();

    expect(rig.handle.physics.backend).toBe("rapier");
    expect(rig.handle.report.physicsWasmLoaded).toBe(true);
    expect(rig.handle.report.backend).toBe("webgl2");
    expect(rig.handle.report.reached).toBe("loop-started");
    expect(rig.handle.physics.world.status()).toEqual({
      initialised: true,
      wasmLoaded: true,
      bodyCount: 1,
      stepHz: 60,
    });
    expect(rig.handle.report.messages).toContain("physics-loaded: rapier · bodies 1 · 60 Hz");

    rig.stop();
    rig.handle.dispose();
  });

  it("settles the capsule under gravity and prints the physics line", async () => {
    const rig = await bootRapier();
    const { world } = rig.handle.physics;

    // Before any frame runs, the capsule sits where `createCharacter` put it.
    expect(world.getTransform(PLAYER_ENTITY_ID).position.y).toBeCloseTo(SPAWN_Y, 5);

    // GRND-001's manual smoke string, asserted automatically: the overlay carries
    // backend, body count and step Hz from the first frame of the real loop.
    rig.run(1);
    expect(rig.overlay.textContent).toContain("physics: rapier · bodies 1 · 60 Hz");
    expect(rig.overlay.textContent.startsWith("webgl2/medium")).toBe(true);

    world.createBody(FLOOR_ID, FLOOR);

    rig.run(5);
    expect(world.getTransform(PLAYER_ENTITY_ID).position.y).toBeLessThan(SPAWN_Y - 0.01);
    expect(world.getVelocity(PLAYER_ENTITY_ID).y).toBeLessThan(0);

    rig.run(180);
    expect(world.getTransform(PLAYER_ENTITY_ID).position.y).toBeCloseTo(REST_Y, 1);
    expect(Math.abs(world.getVelocity(PLAYER_ENTITY_ID).y)).toBeLessThan(0.1);

    // The loop really ran: the renderer saw frames and the overlay counted bodies.
    expect(rig.renderer.calls.render.length).toBeGreaterThan(180);
    expect(rig.overlay.textContent).toContain("physics: rapier · bodies 2 · 60 Hz");

    rig.stop();
    rig.handle.dispose();
    expect(world.status().initialised).toBe(false);
  });
});

