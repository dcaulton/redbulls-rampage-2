/**
 * The fixed simulation rate constants (CORE-001).
 *
 * These have their own module for a load-order reason, not a design preference.
 * `packages/game-core/src/index.ts` re-exports every core module, and both `fixed-loop.ts`
 * and `debug-overlay.ts` need the rate. Read through the barrel, that is an import cycle:
 * when a module the barrel re-exports is evaluated, the barrel's body has not run yet, so
 * `SIM_STEP_HZ` is still uninitialised there. `debug-overlay.ts` computes
 * `DEFAULT_OVERLAY_STEP_MS = 1000 / SIM_STEP_HZ` at module scope, which turned that `NaN`
 * into an exported constant — `debug-overlay.test.ts` now pins its value, so the cycle
 * cannot come back silently.
 *
 * The package surface is unchanged: `@rbr2/game-core` still exports both names from its
 * root, so no consumer import path moves.
 */

/** Fixed simulation rate from D-708. */
export const SIM_STEP_HZ = 60;

/** 30 Hz is the documented fallback rate when 60 Hz is not sustainable (D-708). */
export const SIM_STEP_FALLBACK_HZ = 30;
