/**
 * Input action contract.
 *
 * Canon (07 Input abstraction): the action set is
 *   move, look/orbit, jump, climb, vault, interact, prank, throw, aim, ride, hop,
 *   skip, pause, debug
 * and "Input package emits action state; game systems consume actions, not raw keys."
 */

import type { Vector3 } from "./geometry";

export type InputAction =
  | "move"
  | "look"
  | "jump"
  | "climb"
  | "vault"
  | "interact"
  | "prank"
  | "throw"
  | "aim"
  | "ride"
  | "hop"
  | "skip"
  | "pause"
  | "debug";

export const ALL_INPUT_ACTIONS: readonly InputAction[] = Object.freeze([
  "move",
  "look",
  "jump",
  "climb",
  "vault",
  "interact",
  "prank",
  "throw",
  "aim",
  "ride",
  "hop",
  "skip",
  "pause",
  "debug",
]);

/**
 * `move` is a world/camera-relative wish direction (length <= 1);
 * `look` is a pixel delta to be consumed by the camera rig;
 * boolean actions report held state, with edge queries below.
 */
export interface ActionValueMap {
  move: Vector3;
  look: Vector3;
  jump: boolean;
  climb: boolean;
  vault: boolean;
  interact: boolean;
  prank: boolean;
  throw: boolean;
  aim: boolean;
  ride: boolean;
  hop: boolean;
  skip: boolean;
  pause: boolean;
  debug: boolean;
}

export type ActionValue<A extends InputAction> = ActionValueMap[A];

export interface IInput {
  /** Called once per simulation tick so edge detection is tick-stable. */
  beginTick(): void;

  value<A extends InputAction>(action: A): ActionValue<A>;
  held(action: InputAction): boolean;
  /** True only on the tick the action became active. */
  pressed(action: InputAction): boolean;
  /** True only on the tick the action became inactive. */
  released(action: InputAction): boolean;

  /** Attach/detach DOM listeners. apps/web owns lifecycle. */
  attach(target?: EventTarget): void;
  detach(): void;
}
