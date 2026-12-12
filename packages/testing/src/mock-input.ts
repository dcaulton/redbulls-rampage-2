import {
  ALL_INPUT_ACTIONS,
  type ActionValue,
  type IInput,
  type InputAction,
  type Vector3,
  vec3,
} from "@rbr2/shared";

export interface MockInputStats {
  readonly ticks: number;
  readonly attached: boolean;
  readonly pressedThisTick: readonly InputAction[];
}

interface VectorAction {
  action: "move" | "look";
}

const isVectorAction = (action: InputAction): action is "move" | "look" =>
  action === "move" || action === "look";

const ZERO: Vector3 = { x: 0, y: 0, z: 0 };

/**
 * Scriptable input double implementing the real `IInput` contract.
 *
 * Tick-stable edge detection is the point of this class: `pressed`/`released`
 * are defined relative to `beginTick()`, so a test that presses between ticks
 * gets the same edge behaviour the game core will see at runtime (07: "Input
 * package emits action state; game systems consume actions, not raw keys").
 */
export class MockInput implements IInput {
  private readonly booleans = new Map<Exclude<InputAction, "move" | "look">, boolean>();
  private readonly previousBooleans = new Map<Exclude<InputAction, "move" | "look">, boolean>();
  private readonly vectors = new Map<VectorAction["action"], Vector3>();
  private readonly previousVectors = new Map<VectorAction["action"], Vector3>();

  private ticks = 0;
  private attached = false;

  constructor() {
    for (const action of ALL_INPUT_ACTIONS) {
      if (isVectorAction(action)) {
        this.vectors.set(action, { ...ZERO });
        this.previousVectors.set(action, { ...ZERO });
      } else {
        this.booleans.set(action, false);
        this.previousBooleans.set(action, false);
      }
    }
  }

  beginTick(): void {
    this.ticks += 1;
    for (const [action, value] of this.booleans) this.previousBooleans.set(action, value);
    for (const [action, value] of this.vectors) {
      this.previousVectors.set(action, { ...value });
    }
  }

  value<A extends InputAction>(action: A): ActionValue<A> {
    if (isVectorAction(action)) {
      return { ...(this.vectors.get(action) ?? ZERO) } as ActionValue<A>;
    }
    return (this.booleans.get(action as Exclude<InputAction, "move" | "look">) ??
      false) as ActionValue<A>;
  }

  held(action: InputAction): boolean {
    if (isVectorAction(action)) {
      const v = this.vectors.get(action) ?? ZERO;
      return v.x !== 0 || v.y !== 0 || v.z !== 0;
    }
    return this.booleans.get(action as Exclude<InputAction, "move" | "look">) ?? false;
  }

  pressed(action: InputAction): boolean {
    return this.held(action) && !this.pastHeld(action);
  }

  released(action: InputAction): boolean {
    return !this.held(action) && this.pastHeld(action);
  }

  attach(target?: EventTarget): void {
    this.attached = true;
    void target;
  }

  detach(): void {
    this.attached = false;
  }

  isAttached(): boolean {
    return this.attached;
  }

  // --- scripting API (not part of IInput) -----------------------------------

  setActive(action: "move" | "look", value: Vector3): void {
    this.vectors.set(action, { ...value });
  }

  /** Convenience for the common case: a planar wish direction of length <= 1. */
  setMoveAxis(x: number, z: number): void {
    const length = Math.hypot(x, z) || 1;
    const scale = Math.hypot(x, z) > 1 ? 1 / length : 1;
    this.vectors.set("move", vec3(x * scale, 0, z * scale));
  }

  setBoolean(action: Exclude<InputAction, "move" | "look">, active: boolean): void {
    this.booleans.set(action, active);
  }

  /** Press for exactly one tick: caller still must call beginTick() to advance. */
  tap(action: Exclude<InputAction, "move" | "look">): void {
    this.booleans.set(action, true);
  }

  clear(): void {
    for (const action of ALL_INPUT_ACTIONS) {
      if (isVectorAction(action)) this.vectors.set(action, { ...ZERO });
      else this.booleans.set(action as Exclude<InputAction, "move" | "look">, false);
    }
  }

  get stats(): MockInputStats {
    return {
      ticks: this.ticks,
      attached: this.attached,
      pressedThisTick: ALL_INPUT_ACTIONS.filter((action) => this.pressed(action)),
    };
  }

  private pastHeld(action: InputAction): boolean {
    if (isVectorAction(action)) {
      const v = this.previousVectors.get(action) ?? ZERO;
      return v.x !== 0 || v.y !== 0 || v.z !== 0;
    }
    return this.previousBooleans.get(action as Exclude<InputAction, "move" | "look">) ?? false;
  }
}
