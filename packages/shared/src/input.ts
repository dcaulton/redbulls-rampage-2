/**
 * Input action contract.
 *
 * Canon (07 Input abstraction): the action set is
 *   move, look/orbit, jump, climb, vault, interact, prank, throw, aim, ride, hop,
 *   skip, pause, debug
 * and "Input package emits action state; game systems consume actions, not raw keys."
 *
 * **`run` and `crouch` are not in 07's list.** They are Wave 5's **CR-5-1**, granted by the Architecture
 * owner and landed on `task/CR-5-1-run-crouch-input-actions` so that `PLY-006` has a held level to read:
 * `PLAYER_MOVE_TUNING` had exactly one speed to emit because "`sprint` is not even an `InputAction`"
 * (`packages/game-core/src/player/tuning.ts`), and the key a player would press to run was bound to
 * `vault`, which nothing reads. Widening this union is the Architecture decision; which key fires each
 * action stays in `packages/input/src/bindings.ts` (D-737), and `run`/`crouch` are deliberately *levels*
 * rather than edges — a run is a hold, and `ANIM-002` bands off the speed the intent carries, never off a
 * press. The 07 action-set line above is quoted verbatim rather than rewritten: the amendment to it is
 * filed as a context change request in that branch's PR body, not smuggled in here.
 */

import type { Vector3 } from "./geometry";

export type InputAction =
  | "move"
  | "look"
  | "jump"
  | "run"
  | "crouch"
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
  "run",
  "crouch",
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
  /** Held: the player wants the fast gait. A level, not an edge — a run is a hold (CR-5-1). */
  run: boolean;
  /** Held: the player wants the low posture. `ANIM-002` reads it for silhouette, not for collision (CR-5-1, CR-5-2 deferred). */
  crouch: boolean;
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
