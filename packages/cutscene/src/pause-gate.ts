/**
 * The simulation gate (CUT-001).
 *
 * D-315 says a cutscene pauses the game. `FixedLoop` (game-core) has no pause: it ticks the systems
 * it was given, at a fixed cadence, and that is all. So the freeze is realised where the loop is
 * assembled — in `apps/web` — by registering *this* wrapper in place of the systems that own world
 * state. The loop keeps running, which is what 07:143-144 asks for: cutscenes pause the
 * *simulation*, while rendering, input, the HUD's TTL sweep and the cutscene timeline itself all keep
 * advancing.
 *
 * Stopping the loop instead would be the wrong instrument. A paused-then-resumed loop hands its
 * systems a frame of accumulated real time on the way back (or a hitch, once the spiral-of-death cap
 * drops the backlog), and `physics.step()` is not the only thing that would notice. Gating the tick
 * means the world simply receives fewer steps, so simulated time stops and nothing else moves.
 *
 * Why the system shape is re-declared here instead of imported: `eslint.config.js` applies the
 * `SHARED_ONLY` rule to every package's `src`, so `packages/cutscene` cannot import
 * `@rbr2/game-core`'s `FixedLoopSystem` — and game-core publishes no pause interface to import in
 * the first place (that is XWR-1). TypeScript's structural typing makes the clone harmless: `apps/web`
 * passes its real systems in and the compiler checks them against this shape at the seam. If game-core
 * later ships a real `PauseController`, `TickedSystem` becomes that type and no behaviour moves.
 */

/** The two members a gated system needs. Structurally compatible with `FixedLoopSystem`. */
export interface TickedSystem {
  readonly name?: string;
  tick(deltaSeconds: number): void;
}

/** Question the gate asks before letting a system run. */
export type SimulationRunning = () => boolean;

export interface SimulationGate {
  /**
   * Wrap a system so it is skipped while `isRunning()` reports false. The `name` is copied, not
   * wrapped: game-core's `onSystemError` reports it, and a wrapper that lost the name would make a
   * throwing system anonymous in the debug overlay.
   */
  gate(system: TickedSystem): TickedSystem;
  /** Systems currently wrapped by this gate, in registration order. For hosts and tests. */
  readonly gated: () => readonly string[];
}

/**
 * @param isRunning Reports whether the simulation may advance — normally
 * `() => !cutscene.simulationPaused`. Called once per system per tick; it must be cheap and pure.
 */
export function createSimulationGate(isRunning: SimulationRunning): SimulationGate {
  const names: string[] = [];
  return Object.freeze({
    gate(system: TickedSystem): TickedSystem {
      names.push(system.name ?? "(unnamed)");
      return Object.freeze({
        ...(system.name === undefined ? {} : { name: system.name }),
        tick(deltaSeconds: number): void {
          if (!isRunning()) return;
          system.tick(deltaSeconds);
        },
      });
    },
    gated: () => Object.freeze([...names]),
  });
}
