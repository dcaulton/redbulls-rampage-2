/**
 * `PLY-004` — the player movement system's fixed-step tests.
 *
 * Everything here runs in `node`, with no world. That is the point of the system's shape: it takes action
 * state and a yaw and produces an `Intent`, so the yaw→world basis, the facing damp and the jump edge are
 * all checkable without Rapier. Position authority is *not* tested here because it is not this system's to
 * test — `physics-rapier` owns where the character ends up, and case "the port is the only method" below
 * is the pin that keeps this file from quietly becoming a physics test.
 *
 * Two pins are load-bearing and easy to "simplify" away later, so they are named here:
 *
 *   - **the `pressed()`-blind input double.** `boot.ts` runs `input.beginTick()` ahead of every consumer,
 *     which retires every edge before anything reads it (measured: a between-frames keydown yields
 *     `held=true, pressed=false` forever). `movement.ts` therefore derives its own rising edge from `held`.
 *     The double that reports `pressed() === false` always is what keeps that workaround honest: delete the
 *     `held` term and a case here goes red, delete the `pressed` term and none do, which is the accurate
 *     statement of what works today.
 *   - **the facing damp takes the short arc.** A wrap bug in an angle lerp is invisible in a screenshot
 *     until the character spins the long way round a doorway, and the two yaw values that trigger it
 *     (≈ +3 and ≈ -3 rad) are ordinary ones. The case drives exactly that pair.
 *
 * `MockInput` is not used: `@rbr2/testing` is importable only from the root integration project
 * (`eslint.config.js`; `INP-001` had to relocate its own parity gate for the same reason), so game-core
 * keeps its own scripted double, built to the same edge semantics.
 */

import type { ActionValue, EntityId, IInput, InputAction, MovementIntent, Vector3 } from "@rbr2/shared";
import { describe, expect, it } from "vitest";
import {
  createPlayerMovementSystem,
  movementBasisFor,
  wishDirectionFor,
  wrapRadians,
  type PlayerMovementIntentPort,
} from "./movement";
import { PLAYER_MOVE_TUNING } from "./tuning";

/** The fixed step in seconds — `SIM_STEP_HZ` is 60, and `FixedLoopSystem.tick` always receives this. */
const STEP = 1 / 60;
/** Camera yaws the basis is pinned at, including the two that catch sign errors. */
const CAMERA_YAWS: readonly number[] = [0, Math.PI / 3, -2.4, Math.PI];

/**
 * Scripted `IInput`. `beginTick()` snapshots held state into `previousHeld`, which is the semantics both
 * `KeyboardMouseInput` and `MockInput` implement, so edges here mean what they mean in the game.
 */
class ScriptedInput implements IInput {
  ticks = 0;
  private move: Vector3 = { x: 0, y: 0, z: 0 };
  private readonly heldActions = new Set<InputAction>();
  // Not `readonly`: `beginTick()` swaps in a fresh snapshot, which is exactly how `KeyboardMouseInput`
  // and `MockInput` carry a held edge across a tick.
  private previousHeld = new Set<InputAction>();

  beginTick(): void {
    this.ticks += 1;
    this.previousHeld = new Set(this.heldActions);
  }

  value<A extends InputAction>(action: A): ActionValue<A> {
    if (action === "move") return { ...this.move } as ActionValue<A>;
    if (action === "look") return { x: 0, y: 0, z: 0 } as ActionValue<A>;
    return this.heldActions.has(action) as unknown as ActionValue<A>;
  }

  held(action: InputAction): boolean {
    if (action === "move" || action === "look") {
      const v = action === "move" ? this.move : { x: 0, y: 0, z: 0 };
      return v.x !== 0 || v.y !== 0 || v.z !== 0;
    }
    return this.heldActions.has(action);
  }

  pressed(action: InputAction): boolean {
    return this.held(action) && !this.previousHeld.has(action);
  }

  released(action: InputAction): boolean {
    return !this.held(action) && this.previousHeld.has(action);
  }

  attach(_target?: EventTarget): void {
    /* nothing to attach: this double is driven, not listened to */
  }
  detach(): void {
    /* as above */
  }

  // ---- script surface ----
  setMove(x: number, z: number, y = 0): void {
    this.move = { x, y, z };
  }
  press(action: InputAction): void {
    this.heldActions.add(action);
  }
  release(action: InputAction): void {
    this.heldActions.delete(action);
  }
}

/** The same double with the shipped loop's edge starvation applied. */
class PressedBlindInput extends ScriptedInput {
  override pressed(_action: InputAction): boolean {
    return false;
  }
}

interface IntentCall {
  readonly id: EntityId;
  readonly intent: MovementIntent;
}

/** The only physics side the system is allowed to touch, and a record of every call it received. */
class IntentRecorder implements PlayerMovementIntentPort {
  readonly calls: IntentCall[] = [];
  applyMovementIntent(id: EntityId, intent: MovementIntent): void {
    this.calls.push({ id, intent });
  }
  get intents(): readonly MovementIntent[] {
    return this.calls.map((call) => call.intent);
  }
  get last(): MovementIntent {
    const last = this.calls.at(-1);
    if (!last) throw new Error("no intent has been emitted yet");
    return last.intent;
  }
}

interface RigOptions {
  readonly yaw?: number;
  readonly isGrounded?: () => boolean;
  readonly tuning?: Partial<typeof PLAYER_MOVE_TUNING>;
  readonly input?: ScriptedInput;
  readonly entityId?: EntityId;
}

/**
 * A system wired the way `boot.ts` wires it: the input boundary advances first, then the system ticks, at
 * the fixed 60 Hz step. Keeping that order in the rig is deliberate — it is what makes the edge-starvation
 * workaround in `movement.ts` observable here rather than papered over by a more convenient call order.
 */
function makeRig(options: RigOptions = {}) {
  const input = options.input ?? new ScriptedInput();
  const port = new IntentRecorder();
  const yawRef = { value: options.yaw ?? 0 };
  let yawReads = 0;

  const system = createPlayerMovementSystem({
    input,
    intentPort: port,
    entityId: options.entityId ?? "player.test_roger",
    cameraYaw: () => {
      yawReads += 1;
      return yawRef.value;
    },
    ...(options.isGrounded ? { isGrounded: options.isGrounded } : {}),
    ...(options.tuning ? { tuning: { ...PLAYER_MOVE_TUNING, ...options.tuning } } : {}),
  });

  return {
    input,
    port,
    system,
    setYaw: (value: number): void => {
      yawRef.value = value;
    },
    yawReads: (): number => yawReads,
    advance: (steps = 1): void => {
      for (let i = 0; i < steps; i += 1) {
        input.beginTick();
        system.tick(STEP);
      }
    },
  };
}

/** `y` is asserted exactly: D-731 keeps the vertical axis out of the movement basis entirely. */
const expectGroundVector = (actual: Vector3, x: number, z: number): void => {
  expect(actual.y).toBe(0);
  expect(actual.x).toBeCloseTo(x, 10);
  expect(actual.z).toBeCloseTo(z, 10);
};

/** `@rbr2/input`'s own convention: W is -Z, D is +X (`INP-001` Note 2). */
const KEY_MOVE: Readonly<Record<"W" | "A" | "S" | "D", readonly [number, number]>> = {
  W: [0, -1],
  A: [-1, 0],
  S: [0, 1],
  D: [1, 0],
};

/**
 * The wish vector the camera basis implies for one key at one yaw, stated independently of
 * `movement.ts` so a sign flip in either shows up as a disagreement rather than as a test that agrees
 * with its own implementation's bug. A tuple, so the pair arrives at the assertion without an index.
 */
function cameraWishAt(yaw: number, key: "W" | "A" | "S" | "D"): readonly [number, number] {
  switch (key) {
    case "W":
      return [-Math.sin(yaw), -Math.cos(yaw)];
    case "A":
      return [-Math.cos(yaw), Math.sin(yaw)];
    case "S":
      return [Math.sin(yaw), Math.cos(yaw)];
    case "D":
      return [Math.cos(yaw), -Math.sin(yaw)];
  }
}

describe("wish direction is camera-relative (PLY-004 deliverable 2)", () => {
  it.each(CAMERA_YAWS)("rotates W/A/S/D onto the camera basis at yaw %s", (yaw) => {
    for (const key of ["W", "A", "S", "D"] as const) {
      const rig = makeRig({ yaw });
      const [x, z] = KEY_MOVE[key];
      rig.input.setMove(x, z);
      rig.advance(1);

      const [expectedX, expectedZ] = cameraWishAt(yaw, key);
      expectGroundVector(rig.port.last.wishDirection, expectedX, expectedZ);
    }
  });

  it("collapses to world-relative at yaw 0: W is -Z, D is +X", () => {
    const rig = makeRig({ yaw: 0 });

    rig.input.setMove(...KEY_MOVE.W);
    rig.advance(1);
    expectGroundVector(rig.port.last.wishDirection, 0, -1);

    rig.input.setMove(...KEY_MOVE.D);
    rig.advance(1);
    expectGroundVector(rig.port.last.wishDirection, 1, 0);
  });

  it("agrees with the exposed basis for all four keys", () => {
    const yaw = 1.9;
    const { forward, right } = movementBasisFor(yaw);
    for (const key of ["W", "A", "S", "D"] as const) {
      const [strafe, forwardAmount] = KEY_MOVE[key];
      const wish = wishDirectionFor({ x: strafe, y: 0, z: forwardAmount }, yaw);
      expectGroundVector(
        wish,
        forward.x * -forwardAmount + right.x * strafe,
        forward.z * -forwardAmount + right.z * strafe,
      );
    }
  });

  it("keeps a diagonal inside the unit disc and never reads the y term of move", () => {
    const rig = makeRig({ yaw: 0.7 });

    // y = 5 is the number that would leak a vertical component in if the basis ever grew one.
    rig.input.setMove(1, -1, 5);
    rig.advance(1);

    const wish = rig.port.last.wishDirection;
    expect(wish.y).toBe(0);
    expect(Math.hypot(wish.x, wish.z)).toBeLessThanOrEqual(1 + 1e-12);
  });

  it("reports the system's name for the loop's error reports", () => {
    expect(makeRig().system.name).toBe("player-movement");
  });
});

describe("exactly one intent per fixed tick", () => {
  it("emits nothing before the first tick and one intent for every tick after it", () => {
    const rig = makeRig();
    expect(rig.system.lastIntent()).toBeNull();

    rig.advance(3);

    expect(rig.port.calls).toHaveLength(3);
    expect(rig.system.lastIntent()).toBe(rig.port.last);
    expect(rig.port.calls.every((call) => call.id === "player.test_roger")).toBe(true);
  });

  it("emits a zero-wish intent when no key is held instead of leaving the last speed in place", () => {
    const rig = makeRig({ yaw: 0.4 });
    rig.input.setMove(0, -1);
    rig.advance(2);

    rig.input.setMove(0, 0);
    rig.advance(1);

    expectGroundVector(rig.port.last.wishDirection, 0, 0);
    expect(rig.port.last.jump).toBe(false);
    expect(rig.port.last.vault).toBe(false);
    expect(rig.port.calls).toHaveLength(3);
  });

  it("reads the camera yaw exactly once per tick", () => {
    const rig = makeRig({ yaw: 2.2 });

    rig.input.setMove(1, -1);
    rig.advance(5);

    expect(rig.yawReads()).toBe(5);
  });

  it("builds each tick's wish from where the camera is that tick, not at construction", () => {
    const rig = makeRig({ yaw: 0 });

    rig.input.setMove(...KEY_MOVE.W);
    rig.advance(1);
    expectGroundVector(rig.port.last.wishDirection, 0, -1);

    rig.setYaw(Math.PI / 2);
    rig.advance(1);
    expectGroundVector(rig.port.last.wishDirection, -1, 0);
  });
});

describe("speed, air control and the tuning table", () => {
  it("sends the tuned walk speed even at rest, because the wish vector is the throttle", () => {
    const rig = makeRig();

    rig.advance(1);
    expect(rig.port.last.desiredSpeedMps).toBe(PLAYER_MOVE_TUNING.walkSpeedMps);

    rig.input.setMove(...KEY_MOVE.W);
    rig.advance(1);
    expect(rig.port.last.desiredSpeedMps).toBe(PLAYER_MOVE_TUNING.walkSpeedMps);
  });

  it("honours a tuning override without mutating the shared default", () => {
    const rig = makeRig({ tuning: { walkSpeedMps: 7.5, airControl: 0.25 } });

    rig.advance(1);

    expect(rig.port.last.desiredSpeedMps).toBe(7.5);
    expect(PLAYER_MOVE_TUNING.walkSpeedMps).toBe(3.2);
    expect(Object.isFrozen(PLAYER_MOVE_TUNING)).toBe(true);
  });

  it("sends full control while grounded and the tuned fraction while airborne", () => {
    let grounded = true;
    let reads = 0;
    const rig = makeRig({
      isGrounded: () => {
        reads += 1;
        return grounded;
      },
    });

    rig.input.setMove(...KEY_MOVE.W);
    rig.advance(1);
    expect(rig.port.last.airControl).toBe(1);

    grounded = false;
    rig.advance(1);
    expect(rig.port.last.airControl).toBe(PLAYER_MOVE_TUNING.airControl);

    // Read every tick rather than cached at construction: the character changes state mid-press.
    expect(reads).toBe(2);
  });

  it("treats a host that cannot answer grounded-ness as grounded", () => {
    const rig = makeRig();

    rig.advance(1);

    expect(rig.port.last.airControl).toBe(1);
  });

  it("leaves the actions D-720 put out of Wave 3 out of the intent", () => {
    const rig = makeRig();

    rig.input.press("vault");
    rig.input.press("climb");
    rig.input.press("ride");
    rig.input.press("hop");
    rig.input.setMove(...KEY_MOVE.W);
    rig.advance(3);

    for (const intent of rig.port.intents) {
      expect(intent.vault).toBe(false);
      expect(intent.jump).toBe(false);
    }
  });
});

describe("jump intent", () => {
  it("fires on the tick a press becomes visible and not on the ticks it stays held", () => {
    const rig = makeRig();

    // One idle tick first. `advance()` runs `beginTick()` before the system, so a key that came down
    // beforehand was already down when the loop's first tick ran — that is the "held at boot" case below,
    // not a press. A real keydown lands between two `beginTick()` calls, which is what this models.
    rig.advance(1);

    rig.input.press("jump");
    rig.advance(1);
    expect(rig.port.last.jump).toBe(true);

    rig.advance(3);
    expect(rig.port.intents.filter((intent) => intent.jump)).toHaveLength(1);
  });

  it("fires again on the next press", () => {
    const rig = makeRig();
    rig.advance(1);

    rig.input.press("jump");
    rig.advance(1);
    rig.input.release("jump");
    rig.advance(2);
    rig.input.press("jump");
    rig.advance(1);

    expect(rig.port.intents.filter((intent) => intent.jump)).toHaveLength(2);
  });

  it("adopts a key that was already held before the first tick instead of launching", () => {
    const rig = makeRig();

    // The loading-screen case: Space is down before the loop takes a tick.
    rig.input.press("jump");
    rig.advance(4);

    expect(rig.port.intents.filter((intent) => intent.jump)).toHaveLength(0);

    // One release-and-press later it works, so the key is not simply dead.
    rig.input.release("jump");
    rig.advance(1);
    rig.input.press("jump");
    rig.advance(1);
    expect(rig.port.intents.filter((intent) => intent.jump)).toHaveLength(1);
  });

  it("still fires exactly once per press when the input never reports a pressed edge", () => {
    // This is the shipped game's shape: boot's `input` system runs `beginTick()` ahead of every consumer,
    // so `pressed()` is already retired by the time a movement system reads it. The `held`-derived edge is
    // what makes jump work at all, and this case is the pin that says so.
    const rig = makeRig({ input: new PressedBlindInput() });
    rig.advance(1);

    rig.input.press("jump");
    rig.advance(1);
    expect(rig.port.last.jump).toBe(true);

    rig.advance(4);
    expect(rig.port.intents.filter((intent) => intent.jump)).toHaveLength(1);

    rig.input.release("jump");
    rig.advance(2);
    rig.input.press("jump");
    rig.advance(1);
    expect(rig.port.intents.filter((intent) => intent.jump)).toHaveLength(2);
  });
});

describe("facing yaw", () => {
  it("holds facing exactly where it is when there is no wish direction", () => {
    const rig = makeRig({ yaw: 0.4 });
    rig.input.setMove(...KEY_MOVE.D);
    rig.advance(4);
    const before = rig.system.getFacingYaw();
    expect(before).toBeGreaterThan(0);

    rig.input.setMove(0, 0);
    rig.advance(20);

    // `toBe`, not `toBeCloseTo`: with no wish direction nothing may be written at all, because the facing
    // the player earned by aiming is the only thing standing between two keypresses and a spin.
    expect(rig.system.getFacingYaw()).toBe(before);
  });

  it("damps toward the wish direction instead of snapping to it", () => {
    const rig = makeRig({ yaw: 0 });
    rig.input.setMove(...KEY_MOVE.D); // wish +X → atan2(x, z) = π/2

    rig.advance(1);
    expect(rig.system.getFacingYaw()).toBeLessThan(Math.PI / 2);

    for (let i = 0; i < 20; i += 1) {
      const before = rig.system.getFacingYaw();
      rig.advance(1);
      const after = rig.system.getFacingYaw();
      expect(after).toBeGreaterThanOrEqual(before);
      expect(after).toBeLessThanOrEqual(Math.PI / 2 + 1e-12);
    }
    expect(rig.system.getFacingYaw()).toBeCloseTo(Math.PI / 2, 12);
  });

  it("turns the short way across the ±π seam", () => {
    // A naive lerp between +3 and -3 crosses zero — the character spins through the whole world instead of
    // stepping over the seam. Both angles are ordinary ones, so this is not a corner case so much as the
    // case that shows up first in a corridor behind the camera.
    const rig = makeRig({ yaw: 3 - Math.PI, tuning: { turnRatePerSecond: 1.2 } });
    rig.input.setMove(...KEY_MOVE.W);

    // Seed facing at ≈ +3: at yaw (3 - π), W's wish direction is exactly the angle whose atan2 is 3.
    rig.advance(200);
    expect(rig.system.getFacingYaw()).toBeCloseTo(3, 9);

    rig.setYaw(Math.PI - 3); // the wish direction is now -3; the short path crosses ±π
    const samples: number[] = [];
    for (let i = 0; i < 40; i += 1) {
      rig.advance(1);
      const facing = rig.system.getFacingYaw();
      samples.push(facing);
      if (Math.abs(facing + 3) < 1e-9) break;
    }

    for (const sample of samples) {
      expect(Math.abs(sample)).toBeGreaterThanOrEqual(3 - 1e-6);
    }
    // The short arc is 0.283 rad ≈ 15 ticks at 0.02 rad/tick; the long way would be over 300.
    expect(samples.length).toBeLessThan(30);
    expect(rig.system.getFacingYaw()).toBeCloseTo(-3, 9);
  });

  it("folds angles into [-π, π)", () => {
    expect(wrapRadians(0)).toBe(0);
    expect(wrapRadians(Math.PI / 2)).toBeCloseTo(Math.PI / 2, 12);
    expect(wrapRadians(-Math.PI / 2)).toBeCloseTo(-Math.PI / 2, 12);
    // +π and -π are the same heading, and the half-open interval always answers with -π.
    expect(wrapRadians(Math.PI)).toBeCloseTo(-Math.PI, 12);
    expect(wrapRadians(3 * Math.PI)).toBeCloseTo(-Math.PI, 12);
    expect(wrapRadians(-3 * Math.PI)).toBeCloseTo(-Math.PI, 12);
    for (const wild of [100, -100, 1000]) {
      expect(wrapRadians(wild)).toBeGreaterThanOrEqual(-Math.PI);
      expect(wrapRadians(wild)).toBeLessThan(Math.PI);
    }
  });
});

describe("physics boundary (D-725)", () => {
  it("reaches physics through applyMovementIntent and nothing else", () => {
    // The port type only offers one method; this makes the extra doors visible so the test fails loudly if
    // a future change starts walking through them. Position authority belongs to `physics-rapier`, and the
    // moment game-core writes a transform, this file cannot express it.
    const recorder = new IntentRecorder();
    const widePort = {
      applyMovementIntent: (id: EntityId, intent: MovementIntent): void => {
        recorder.applyMovementIntent(id, intent);
      },
      setTransform: (): never => {
        throw new Error("movement wrote a transform");
      },
      setVelocity: (): never => {
        throw new Error("movement wrote a velocity");
      },
      applyImpulse: (): never => {
        throw new Error("movement applied an impulse");
      },
      getTransform: (): never => {
        throw new Error("movement read a transform");
      },
    } as unknown as PlayerMovementIntentPort;
    const input = new ScriptedInput();
    const system = createPlayerMovementSystem({
      input,
      intentPort: widePort,
      entityId: "player.test_roger",
      cameraYaw: () => 1.2,
    });

    input.setMove(1, -1);
    for (let i = 0; i < 6; i += 1) {
      input.beginTick();
      system.tick(STEP);
    }
    input.press("jump");
    for (let i = 0; i < 3; i += 1) {
      input.beginTick();
      system.tick(STEP);
    }

    expect(recorder.calls).toHaveLength(9);
    expect(recorder.calls.every((call) => call.id === "player.test_roger")).toBe(true);
  });
});



