/**
 * @rbr2/game-core — fixed loop, game state, event bus, heat, score, authority.
 *
 * Owned by the Game Core workstream. ARCH-001 created this stub; CORE-001 fills it.
 * Boundary rule (07): this package must never import `three` or Rapier.
 */

export const GAME_CORE_PACKAGE = "@rbr2/game-core";

/** Fixed simulation rate from D-708. 30 Hz is the documented fallback. */
export const SIM_STEP_HZ = 60;
export const SIM_STEP_FALLBACK_HZ = 30;
