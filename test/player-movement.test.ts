/**
 * PLY-004 integration: a key press at the composition root becomes a camera-relative `MovementIntent`,
 * and real Rapier answers it by moving the capsule.
 *
 * Canon under test — PAL-2 (`docs/ws3/README.md` §1: "WASD walks; the character turns to face where it
 * walks"), D-731 (the movement basis is the camera yaw, read back by the composition root; `wishDirection`
 * stays world-space; no pitch, no roll), D-725 (game-core only *asks* — every position asserted here is
 * Rapier's answer), D-737 (the test drives `KeyW`/`Space` through the shipped binding table, and game-core
 * never sees either), and 07:238 (a cutscene freezes the simulation).
 *
 * Why this belongs to the integration project (07 "Testing") rather than to a fifth read of
 * `packages/game-core/src/player/movement.ts`: the unit suite there already proves the basis algebra
 * against `MockInput`. What nothing else in the repo can see is the four seams this file pins:
 *
 *  - **`boot()` builds the system at all**, closing over the input adapter, the Rapier world as the intent
 *    port, and `IRenderer.getCameraState` — the read-back `ARCH-004`'s amendment (PLY-004 Notes 1) exists
 *    to provide. Deleting the construction is invisible to game-core's own tests.
 *  - **it is registered ahead of physics** (Notes 5), so the wish lands in the tick it was read. The boot
 *    unit test sees the *order* through a stub; only Rapier can show the capsule answering the wish, which
 *    is what makes "one tick late" a visible failure instead of a latency argument.
 *  - **the grounded route works**: `RapierPhysics.characterGrounded` → boot's structural probe →
 *    `MovementIntent.airControl`. `MockPhysics` has no grounded state at all, so a mock-only test cannot
 *    tell `1` from `0.65` and the air-control half of PLY-002 would ship unwired.
 *  - **the shipped WASD→`move` collapse is the one being walked.**
 *
 * That last point is the packet's one deviation, and it is worth stating plainly: `PLY-004.md`'s acceptance
 * line says "boot, `MockInput`, real Rapier". `boot()` has no `IInput` seam to substitute — `BootOptions`
 * offers `inputTarget`, and INP-001 owns the construction (`apps/web/src/boot.ts`) — so injecting the double
 * would mean a new seam in a borrowed file. Instead the real `KeyboardMouseInput` is driven the way
 * `test/input-mock-parity.test.ts` drives it: a plain `EventTarget` with field-stamped `Event`s, since node
 * has no `KeyboardEvent`. That tests one more thing (the binding table, the axis collapse, the `pressed`
 * edge) and one less thing not at all.
 *
 * The staged camera yaw is the load-bearing fixture. At yaw `0` the camera looks down `-Z`, which is *also*
 * the world's forward, so a world-relative bug passes a yaw-0 test; every direction case therefore pairs its
 * yaw-0 expectation with a `π/2` one.
 *
 * `PLY-006` adds a second describe to this file rather than a new one: the gait gate — "`Shift`+`W` reaches
 * the authored run speed in the authored time; `C`+`W` the crouch speed" — is only worth asserting against
 * Rapier, since the selector behind it is already covered in `packages/game-core`. Driving it here is what
 * puts the *key codes* in the test: a binding table that loses `run`, or a gait that arrives as an edge
 * instead of a level, is invisible to every unit suite in the repo.
 *
 * `PLY-007` moves one expectation in that describe and adds a case to it. "`C`+`W` the crouch speed" was
 * read as half the walk, and the capsule obediently covered half the ground in a second — a crouch that
 * walks. The stance's speed is 0 now, so the same fixture has to measure him *not* moving, and measure the
 * facing still turning while he does not: that pair is the whole behaviour, and neither half is visible in
 * a unit suite that has no capsule to stop.
 */
import { afterEach, describe, expect, it } from "vitest";
import { SHIPPED_CUTSCENES } from "@rbr2/content";
import { PLAYER_MOVE_TUNING, wrapRadians } from "@rbr2/game-core";
import type { CutsceneId, RigidBodyDesc, Vector3 } from "@rbr2/shared";
import { MockRenderer } from "@rbr2/testing";
import { PLAYER_CHARACTER, PLAYER_ENTITY_ID, boot, type GameHandle } from "../apps/web/src/boot";
import type { CapabilityProbe } from "../apps/web/src/capability";

/** The default fixed step (DEFAULT_FIXED_STEP_HZ = 60) in milliseconds — one frame, one tick. */
const STEP_MS = 1000 / 60;

/** No WebGPU, a WebGL2 context that always exists, 8 cores → tier "medium" (as every boot rig here). */
const WEBGL2_PROBE: CapabilityProbe = {
  gpu: undefined,
  createWebGL2Context: () => ({}),
  devicePixelRatio: 1,
  hardwareConcurrency: 8,
};

/** The v0.1 stub — the only cutscene shipped content currently carries (CUT-001). */
const CLASS_BORED: CutsceneId = "cutscene.class_bored";

/**
 * Same floor as `test/boot-rapier-physics.test.ts`: top face at `y = -0.5`, wide enough that 120 ticks at
 * 3.2 m/s never walks off the edge, so "he stopped" always means the wall or the keys did.
 */
const FLOOR: RigidBodyDesc = {
  kind: "fixed",
  transform: { position: { x: 0, y: -1.5, z: 0 }, rotation: { x: 0, y: 0, z: 0, w: 1 } },
  collider: { kind: "cuboid", halfExtents: { x: 60, y: 1, z: 60 } },
  semanticTag: "ground",
};
const FLOOR_ID = "arena.test_floor";

/**
 * The containment case: a slab whose near face sits at `z = -3.5`, three-and-a-half metres ahead of the
 * spawn point, and tall enough (y spans `-0.5…1.5`) that a walking capsule cannot cheat it vertically.
 */
const WALL: RigidBodyDesc = {
  kind: "fixed",
  transform: { position: { x: 0, y: 0.5, z: -4 }, rotation: { x: 0, y: 0, z: 0, w: 1 } },
  collider: { kind: "cuboid", halfExtents: { x: 8, y: 1, z: 0.5 } },
  semanticTag: "wall",
};
const WALL_ID = "arena.test_wall";
/** The wall's near face, in the axis a yaw-0 `W` walks along. */
const WALL_FACE_Z = -3.5;

interface RigOptions {
  /** What the renderer answers `getCameraState()` with. Default `0`. */
  readonly yaw?: number;
  /** `false` drops the floor, so the capsule falls — the only way to reach an airborne intent. */
  readonly floor?: boolean;
  /** Install the shipped cutscene records so `handle.cutscene.request()` has something to play. */
  readonly cutscenes?: boolean;
  /** Install the containment slab at `z = -3.5`. Default `false`. */
  readonly wall?: boolean;
}

interface Rig {
  readonly handle: GameHandle;
  readonly renderer: MockRenderer;
  /** Drive N animation frames, one fixed tick each. */
  run(frames: number): void;
  press(code: string): void;
  release(code: string): void;
  /** Settle on the floor and report the resting centre position, so bounds are measured, not assumed. */
  settle(): Vector3;
  position(): Vector3;
  /** Planar speed — the axis movement owns. `y` is gravity's, and this file does not argue with it. */
  speed(): number;
  stop(): void;
}

const booted: GameHandle[] = [];

afterEach(() => {
  for (const handle of booted.splice(0)) handle.dispose();
});

/**
 * A key event carrying the fields the adapter's readers duck-type. Stamped onto a plain `Event` because node
 * has no `KeyboardEvent` — the same shape `test/input-mock-parity.test.ts` and
 * `packages/input/src/event-source.ts` build.
 */
function keyEvent(target: EventTarget, type: "keydown" | "keyup", code: string): void {
  target.dispatchEvent(
    Object.assign(new Event(type, { cancelable: true }), {
      code,
      repeat: false,
      ctrlKey: false,
      shiftKey: false,
      altKey: false,
      metaKey: false,
    }),
  );
}

async function bootMovement(options: RigOptions = {}): Promise<Rig> {
  const { yaw = 0, floor = true, cutscenes = false, wall = false } = options;
  const overlay = { textContent: "" };
  const renderer = new MockRenderer("webgl2", "medium");
  // The camera the movement basis is built from. `render-three`'s rig is not under test here, and
  // RNDR-004's mouse-look is not merged yet, so the yaw is staged rather than orbit-derived.
  renderer.stagedCameraState = {
    target: { x: 0, y: 0, z: 0 },
    distance: 6,
    yaw,
    pitch: -0.3,
    fieldOfViewDeg: 60,
  };
  const keys = new EventTarget();

  const handle = await boot({
    canvas: {} as unknown as HTMLCanvasElement,
    overlayRoot: {} as unknown as HTMLElement,
    debugRoot: overlay as unknown as HTMLElement,
    capabilityProbe: WEBGL2_PROBE,
    createRenderer: () => renderer,
    inputTarget: keys,
    ...(cutscenes ? { cutsceneDefinitions: SHIPPED_CUTSCENES } : {}),
  });
  booted.push(handle);

  const world = handle.physics.world;
  if (floor) {
    world.createBody(FLOOR_ID, FLOOR);
  }
  if (wall) {
    world.createBody(WALL_ID, WALL);
  }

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

  const position = (): Vector3 => world.getTransform(PLAYER_ENTITY_ID).position;

  const run = (frames: number): void => {
    for (let i = 0; i < frames; i += 1) {
      const frame = pending;
      if (!frame) throw new Error("the driver loop stopped requesting frames");
      clockMs += STEP_MS;
      frame(clockMs);
    }
  };

  const settle = (): Vector3 => {
    run(180); // fall the half-metre gap and come to rest — boot-rapier's own budget
    return position();
  };

  return {
    handle,
    renderer,
    run,
    press: (code: string) => keyEvent(keys, "keydown", code),
    release: (code: string) => keyEvent(keys, "keyup", code),
    settle,
    position,
    speed(): number {
      const v = world.getVelocity(PLAYER_ENTITY_ID);
      return Math.hypot(v.x, v.z);
    },
    stop,
  };
}

/** The last intent the booted movement system emitted, making "it never ticked" a loud failure. */
function lastIntent(rig: Rig): NonNullable<ReturnType<GameHandle["playerMovement"]["lastIntent"]>> {
  const intent = rig.handle.playerMovement.lastIntent();
  if (intent === null) throw new Error("the movement system emitted no intent — it is not on the loop");
  return intent;
}
/** A copy of the capsule's centre — `getTransform` hands out the live object's fields, not a promise. */
function snap(rig: Rig): Vector3 {
  const p = rig.position();
  return { x: p.x, y: p.y, z: p.z };
}

describe("PLY-004 integration: boot turns keys into camera-relative movement", () => {
  it("walks the real capsule along -Z at yaw 0, at rest height and facing where it walks", async () => {
    const rig = await bootMovement();
    const rest = rig.settle();
    const before = snap(rig);

    rig.press("KeyW");
    rig.run(120); // the packet's figure: two seconds of holding the key

    const after = snap(rig);
    expect(before.z - after.z).toBeGreaterThanOrEqual(0.5);
    expect(Math.abs(after.x - before.x)).toBeLessThanOrEqual(0.05);
    // Autostep, not a slope: he is still on the floor's resting height, not climbing.
    expect(Math.abs(after.y - rest.y)).toBeLessThanOrEqual(0.05);

    // What the intent carried: the camera's forward at yaw 0, the one speed the system can emit, and full
    // authority — which only arrives if Rapier's `characterGrounded` reached the intent through boot's probe.
    const intent = lastIntent(rig);
    expect(intent.wishDirection.x).toBeCloseTo(0, 6);
    expect(intent.wishDirection.z).toBeCloseTo(-1, 6);
    expect(intent.desiredSpeedMps).toBe(PLAYER_MOVE_TUNING.walkSpeedMps);
    expect(intent.airControl).toBe(1);

    // PAL-2: "the character turns to face where it walks" — game-core owns facing, so it is read there.
    expect(Math.abs(rig.handle.playerMovement.getFacingYaw())).toBeGreaterThan(Math.PI - 0.02);

    rig.stop();
    rig.handle.dispose();
  });

  it("turns the wish with the camera: the same key walks him along -X at yaw π/2", async () => {
    // The case that makes this file worth writing. At yaw 0 the camera looks down -Z, which is also the
    // world's forward, so a movement system that ignored the camera entirely would pass the test above.
    // Swap the basis to -X and only a camera-relative implementation still walks "forward".
    const rig = await bootMovement({ yaw: Math.PI / 2 });
    const rest = rig.settle();
    const before = snap(rig);

    rig.press("KeyW");
    rig.run(90);

    const after = snap(rig);
    expect(before.x - after.x).toBeGreaterThanOrEqual(0.5);
    expect(Math.abs(after.z - before.z)).toBeLessThanOrEqual(0.15);
    expect(Math.abs(after.y - rest.y)).toBeLessThanOrEqual(0.05);

    const intent = lastIntent(rig);
    expect(intent.wishDirection.x).toBeCloseTo(-1, 6);
    expect(intent.wishDirection.z).toBeCloseTo(0, 6);
    expect(rig.handle.playerMovement.getFacingYaw()).toBeCloseTo(-Math.PI / 2, 2);

    rig.stop();
    rig.handle.dispose();
  });

  it("walks him into a wall and stops him at the face, never through it", async () => {
    const rig = await bootMovement({ wall: true });
    const spawn = rig.settle();

    rig.press("KeyW");
    rig.run(60); // most of the way there: proves the case is not vacuous
    const approaching = snap(rig);
    expect(spawn.z - approaching.z).toBeGreaterThanOrEqual(1);

    rig.run(180); // far more than the ~66 ticks the 3.5 m would take at 3.2 m/s
    const after = snap(rig);
    expect(after.z).toBeGreaterThan(WALL_FACE_Z); // the capsule centre never entered the slab
    const gap = after.z - WALL_FACE_Z;
    // Stopped *at* the wall, not four metres short of it: one body radius plus Rapier's contact slop.
    expect(gap).toBeLessThanOrEqual(2 * PLAYER_CHARACTER.radius + 0.15);

    // Held key, parked: no further travel. Travel is measured rather than read back as velocity because a
    // `kinematicPositionBased` body reports the *commanded* velocity (3.2 m/s into the wall forever) — the
    // controller cancels it against the contact, and only the transform shows the cancellation.
    rig.run(30);
    expect(Math.abs(snap(rig).z - after.z)).toBeLessThan(0.02);

    rig.stop();
    rig.handle.dispose();
  });

  it("brings him to rest within 30 ticks of letting go, and keeps emitting the zero-wish intent", async () => {
    const rig = await bootMovement();
    rig.settle();

    rig.press("KeyW");
    rig.run(60);
    expect(rig.speed()).toBeGreaterThan(1);

    rig.release("KeyW");
    rig.run(1);
    // Notes 7: the intent is emitted every fixed tick, including the zero-wish ones, because Rapier's
    // `applyMovementIntent` overwrites horizontal velocity rather than accumulating into it. Skipping the
    // empty ticks would leave the last walking velocity queued and Roger would slide on forever.
    const coasting = lastIntent(rig);
    expect(Math.hypot(coasting.wishDirection.x, coasting.wishDirection.z)).toBeLessThan(1e-9);
    expect(coasting.desiredSpeedMps).toBe(PLAYER_MOVE_TUNING.walkSpeedMps);

    rig.run(29); // the packet's figure: no friction model in Wave 3, so release means stop
    expect(rig.speed()).toBeLessThan(0.05);

    rig.stop();
    rig.handle.dispose();
  });

  it("launches exactly one jump per press — holding Space does not re-fire every tick", async () => {
    const rig = await bootMovement();
    const rest = rig.settle();

    rig.press("Space");
    const jumps: boolean[] = [];
    const heights: number[] = [];
    for (let i = 0; i < 30; i += 1) {
      rig.run(1);
      jumps.push(lastIntent(rig).jump);
      heights.push(rig.position().y);
    }

    // One `pressed` edge, one `jump: true`, while the key stays down for the other 29 ticks. Rapier's
    // controller spending a queued jump only while grounded is PLY-002's guarantee; what this pins is that
    // game-core only ever *asked* once — the `held`-edge workaround in boot exists precisely for this.
    expect(jumps.filter((fired) => fired)).toHaveLength(1);
    expect(Math.max(...heights)).toBeGreaterThan(rest.y + 0.05);

    rig.stop();
    rig.handle.dispose();
  });

  it("carries Rapier's grounded flag into airControl, and the tuning figure once he is not grounded", async () => {
    const grounded = await bootMovement();
    grounded.settle();
    grounded.press("KeyW");
    grounded.run(10);
    expect(lastIntent(grounded).airControl).toBe(1);
    grounded.stop();
    grounded.handle.dispose();

    // No floor, so the capsule is in free fall and `characterGrounded` says so. `MockPhysics` has no
    // grounded state at all, which is why this half needs the real adapter: a mock-only suite cannot tell
    // "full authority" from "65% of it", and PLY-002's air control could ship unwired unnoticed.
    const airborne = await bootMovement({ floor: false });
    const start = snap(airborne);
    airborne.press("KeyW");
    airborne.run(40);
    expect(airborne.position().y).toBeLessThan(start.y - 0.5);
    expect(lastIntent(airborne).airControl).toBe(PLAYER_MOVE_TUNING.airControl);

    airborne.stop();
    airborne.handle.dispose();
  });

  it("falls back to the world basis when the renderer has no camera to read — and says so, once", async () => {
    const rig = await bootMovement();
    rig.settle();
    const before = snap(rig);

    // Blind the renderer from here on: `getCameraState` answers nothing. Boot reads it through the
    // `renderer` binding each tick, never a captured local, so this takes effect immediately.
    rig.renderer.getCameraState = () => null;

    rig.press("KeyW");
    rig.run(120);
    const after = snap(rig);
    // The lesser failure the composition root chose: yaw 0 is also the world's forward, so he can walk.
    expect(before.z - after.z).toBeGreaterThanOrEqual(0.5);
    // ...but the report carries it, once. The fault is discovered inside a system that runs 60×/second.
    const lines = rig.handle.report.messages.filter((line) =>
      line.startsWith("movement: the renderer gave no camera state"),
    );
    expect(lines).toHaveLength(1);
    expect(lines[0]).toContain("camera-relative walking is NOT working");

    rig.stop();
    rig.handle.dispose();
  });

  it("freezes the capsule, the facing and the intent stream for a cutscene, and skips back to life", async () => {
    const rig = await bootMovement({ cutscenes: true });
    rig.settle();

    rig.press("KeyW");
    rig.run(30);
    expect(rig.handle.cutscene.simulationPaused).toBe(false);

    expect(rig.handle.cutscene.request(CLASS_BORED)).toBe(true);
    expect(rig.handle.cutscene.simulationPaused).toBe(true);

    const frozen = snap(rig);
    const frozenFacing = rig.handle.playerMovement.getFacingYaw();
    const frozenIntent = rig.handle.playerMovement.lastIntent();
    rig.run(40); // W stays physically down the whole time

    expect(snap(rig)).toEqual(frozen);
    expect(rig.handle.playerMovement.getFacingYaw()).toBe(frozenFacing);
    // The system builds a fresh `MovementIntent` every tick, so an unchanged *reference* is what proves it
    // never ran (Notes 6). Field equality would also pass for a system that ticked and emitted zeros.
    expect(rig.handle.playerMovement.lastIntent()).toBe(frozenIntent);

    rig.handle.cutscene.skip();
    expect(rig.handle.cutscene.simulationPaused).toBe(false);
    rig.run(40);
    expect(snap(rig).z).toBeLessThan(frozen.z - 0.2);
    expect(rig.handle.playerMovement.lastIntent()).not.toBe(frozenIntent);

    rig.stop();
    rig.handle.dispose();
  });

  it("takes movement off the loop on dispose, and frees the world", async () => {
    const rig = await bootMovement();
    rig.settle();
    rig.press("KeyW");
    rig.run(20);
    const intent = rig.handle.playerMovement.lastIntent();

    rig.stop();
    rig.handle.dispose();

    expect(rig.handle.loop).toBeNull();
    expect(rig.handle.playerMovement.lastIntent()).toBe(intent); // not one tick after dispose
    expect(rig.handle.physics.world.status().initialised).toBe(false);
  });
});

/**
 * `PLY-006`'s exit gate, end to end: the two gait keys, driven as key *codes*.
 *
 * `packages/game-core`'s own suite proves the selector; what it cannot see is the chain this file is for —
 * `ShiftLeft`/`KeyC` resolved by `DEFAULT_BINDINGS`, published by the adapter as a held level, read by the
 * movement system, carried by `MovementIntent`, and answered by Rapier with a capsule that covers more or
 * less ground in the same second. A binding table that put `run` on a key nobody presses, or a gait that
 * reached `pressed()` instead of `held()`, both look correct in the unit suite.
 */
describe("PLY-006 integration: the gait keys change the capsule's pace", () => {
  /** One second at the fixed step — the window a pace is measured over. */
  const SECOND = 60;

  /**
   * Walks `KeyW` for one second at yaw 0, with one optional gait key held the whole time, and reports what
   * the intent asked for and what the capsule actually covered. `-Z` is the axis a yaw-0 `W` travels along,
   * so one component is the whole story; `x` is returned as the drift check.
   */
  async function pace(gaitCode?: string): Promise<
    {
      readonly rig: Rig;
      readonly desiredSpeedMps: number;
      readonly crouched: boolean;
      readonly metres: number;
      readonly driftX: number;
      readonly reportedSpeed: number;
    }
  > {
    const rig = await bootMovement();
    rig.settle();
    const before = snap(rig);
    if (gaitCode !== undefined) rig.press(gaitCode);
    rig.press("KeyW");
    rig.run(SECOND);
    const after = snap(rig);
    const intent = lastIntent(rig);
    return {
      rig,
      desiredSpeedMps: intent.desiredSpeedMps,
      crouched: intent.crouch ?? false,
      metres: before.z - after.z,
      driftX: Math.abs(after.x - before.x),
      reportedSpeed: rig.speed(),
    };
  }

  it("covers the walk's ground, the run's more, and the crouch's nothing, in the same second", async () => {
    const walk = await pace();
    const run = await pace("ShiftLeft");
    const crouch = await pace("KeyC");

    // The intent is the ask and the capsule is the answer; both are asserted, because a gait that reached
    // the intent but not the physics would pass the first pair of lines and ship a broken feel.
    expect(walk.desiredSpeedMps).toBe(PLAYER_MOVE_TUNING.walkSpeedMps);
    expect(run.desiredSpeedMps).toBe(PLAYER_MOVE_TUNING.runSpeedMps);
    expect(crouch.desiredSpeedMps).toBe(PLAYER_MOVE_TUNING.crouchSpeedMps);
    // The stance is a field, not an inference: nothing downstream may have to guess it from a speed of 0.
    expect(walk.crouched).toBe(false);
    expect(run.crouched).toBe(false);
    expect(crouch.crouched).toBe(true);

    for (const [label, sample, expected] of [
      ["walk", walk, PLAYER_MOVE_TUNING.walkSpeedMps],
      ["run", run, PLAYER_MOVE_TUNING.runSpeedMps],
    ] as const) {
      // One second at `expected`, loose by 15 cm — the first tick of a hold lands the intent, and the
      // capsule is `kinematicPositionBased`, so the commanded pace is what the transform shows.
      expect(Math.abs(sample.metres - expected), `${label} metres in one second`).toBeLessThanOrEqual(0.15);
      expect(sample.reportedSpeed, `${label} reported pace`).toBeLessThanOrEqual(expected + 0.05);
      expect(sample.driftX, `${label} stays on the -Z line`).toBeLessThanOrEqual(0.05);
    }

    // PLY-007's whole gate, measured off the capsule: `KeyC` + `KeyW` for one second covers no ground. This
    // is the assertion that used to read "half the walk" (ratio 0.42…0.58), which is precisely the bug — a
    // stance with a pace on it travels, and travels in a straight line into whatever is behind it.
    expect(crouch.metres, "crouch metres in one second").toBeLessThanOrEqual(0.02);
    expect(crouch.reportedSpeed, "crouch reported pace").toBeLessThanOrEqual(0.02);
    expect(crouch.driftX, "crouch stays on the -Z line").toBeLessThanOrEqual(0.02);

    expect(run.metres).toBeGreaterThan(walk.metres);

    for (const sample of [walk, run, crouch]) {
      sample.rig.stop();
      sample.rig.handle.dispose();
    }
  });

  it("stops him mid-stride the instant the stance is taken, and still lets him turn on the spot", async () => {
    // The second half of "motionless": the capsule already has walk-speed velocity when `KeyC` lands, so the
    // zero pace has to arrest it, not merely decline to add more — a coast would keep him travelling for
    // metres after the key goes down, which is the same complaint in a different costume.
    //
    // And the arrest must not be a freeze: `wishDirection` survives the stance on purpose, so the facing
    // damp (PLY-004's short-arc turn) keeps working with the character parked. Zeroing the wish would have
    // been the easier way to stop him and would have silently killed the turn.
    const rig = await bootMovement();
    rig.settle();
    rig.press("KeyW");
    rig.run(30);
    expect(rig.speed()).toBeGreaterThan(1);

    const atStance = snap(rig);
    rig.press("KeyC");
    rig.run(SECOND);
    const parked = snap(rig);

    expect(rig.speed(), "velocity arrested, not coasting").toBeLessThanOrEqual(0.02);
    expect(Math.abs(parked.z - atStance.z), "metres coasted after the stance").toBeLessThanOrEqual(0.25);

    // Turned 90° while parked, then measured again: the yaw moved, the capsule did not. `KeyW` comes off as
    // `KeyA` goes on so the wish swings a clean quarter turn — held together the two keys would have moved the
    // wish 45°, and the yaw with it.
    const yawBefore = rig.handle.playerMovement.getFacingYaw();
    rig.press("KeyA");
    rig.release("KeyW");
    rig.run(SECOND);
    const yawAfter = rig.handle.playerMovement.getFacingYaw();
    const afterTurn = snap(rig);

    expect(Math.abs(wrapRadians(yawAfter - yawBefore)), "facing turned in place").toBeGreaterThanOrEqual(1.4);
    expect(Math.abs(afterTurn.z - parked.z), "still parked after the turn").toBeLessThanOrEqual(0.05);
    expect(Math.abs(afterTurn.x - parked.x), "still parked after the turn").toBeLessThanOrEqual(0.05);
    expect(lastIntent(rig).crouch).toBe(true);
    expect(Math.hypot(lastIntent(rig).wishDirection.x, lastIntent(rig).wishDirection.z)).toBeGreaterThan(0.9);

    rig.stop();
    rig.handle.dispose();
  });

  it("keeps the shift key the property of one action: Shift alone runs him nowhere", async () => {
    // CR-5-1 moved `vault` onto its own key instead of doubling `ShiftLeft` up, and this is the end-to-end
    // consequence. If one code fed two actions, `run` could not be read as a level — and here the same key
    // would have to leave the capsule parked while still asking for the run speed. Both halves hold.
    const rig = await bootMovement();
    rig.settle();
    const before = snap(rig);

    rig.press("ShiftLeft");
    rig.run(SECOND);

    const intent = lastIntent(rig);
    expect(intent.desiredSpeedMps).toBe(PLAYER_MOVE_TUNING.runSpeedMps);
    expect(Math.hypot(intent.wishDirection.x, intent.wishDirection.z)).toBe(0);
    const after = snap(rig);
    expect(after.z).toBe(before.z);
    expect(after.x).toBe(before.x);

    rig.stop();
    rig.handle.dispose();
  });

  it("changes pace mid-hold without a press, a release or a lost tick", async () => {
    // The shape a player actually produces: `W` down, then `Shift` added, then dropped. `beginTick()` has
    // already retired every edge by the time the movement system reads (INP-001 Note 4), so if the gait
    // were an edge the pace would stutter back to a walk one tick after it started.
    const rig = await bootMovement();
    rig.settle();
    rig.press("KeyW");
    rig.run(10);
    expect(lastIntent(rig).desiredSpeedMps).toBe(PLAYER_MOVE_TUNING.walkSpeedMps);

    const paces: number[] = [];
    rig.press("ShiftLeft");
    for (let i = 0; i < 20; i += 1) {
      rig.run(1);
      paces.push(lastIntent(rig).desiredSpeedMps);
    }
    expect(paces.every((pace) => pace === PLAYER_MOVE_TUNING.runSpeedMps)).toBe(true);

    rig.release("ShiftLeft");
    rig.run(1);
    expect(lastIntent(rig).desiredSpeedMps).toBe(PLAYER_MOVE_TUNING.walkSpeedMps);

    rig.stop();
    rig.handle.dispose();
  });
});
