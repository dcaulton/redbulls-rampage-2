/**
 * @rbr2/input — keyboard/mouse/gamepad action mapping.
 *
 * Emits action state; game systems consume actions, never raw keys (07).
 * ARCH-001 created this stub. NOTE: no Wave 1 packet currently owns this
 * package — raised as change request CR-1 during scaffolding.
 */

export const INPUT_PACKAGE = "@rbr2/input";

/** Reference bindings for the input packet to validate against. */
export const DEFAULT_BINDINGS = {
  move_forward: ["KeyW"],
  move_left: ["KeyA"],
  move_back: ["KeyS"],
  move_right: ["KeyD"],
  jump: ["Space"],
  interact: ["KeyE"],
  prank: ["KeyF"],
  vault: ["ShiftLeft"],
  pause: ["Escape"],
} as const;
