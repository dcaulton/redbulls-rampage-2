/**
 * Score system (SCI-001).
 *
 * Canon — `docs/ws4/00_decisions.md` **D-746** ("The score is a sink with one writer, and the HUD is
 * the only display"), **D-410** ("Pranks and stunts award points. A score layer exists in v0.1"), and
 * 04:326's direction of travel: *"Keep the scorer decoupled from the prank execution; pranks emit
 * score events."* D-746 spells out the shape, and this file is that shape and nothing more: a number
 * that starts at zero, rises by the points the executor's React stage reports, and is published on the
 * shared bus as the existing `score.awarded` payload (`packages/shared/src/events.ts:67`).
 *
 * Three things are absent on purpose, and each is a decision in `docs/packets/SCI-001.md` rather than
 * an oversight:
 *
 *   - **no `score.summary`.** The contract declares it (`events.ts:68`, a per-reason breakdown) and
 *     nothing consumes it — `packages/ui` subscribes to `score.awarded` only (`hud-state.ts:189`).
 *     D-746's title is "one writer … the HUD is the only display" and its body forbids storage,
 *     persistence and multipliers; `01_sequence.md:282` says this row "stops at a number that only
 *     goes up". A second aggregate nobody reads is a contract with no consumer, and `01_sequence.md`
 *     lists "a new event" as a stop condition. It stays without a publisher and is flagged.
 *   - **no `initialValue`, no save, no reset.** D-746: "no storage, no persistence". A seed would be a
 *     load seam pretending to be a test hook, and the save envelope has no score field to seed from.
 *   - **no `tick`.** Heat is on the fixed loop because it integrates decay against simulated time
 *     (D-708, `core/heat.ts:118-122`). A score changes when a prank pays and never otherwise, so it is
 *     not a loop system and `boot().loop.systemCount` is unchanged by it.
 *
 * Two method names, one implementation. `award(points, reason)` is `PrankScorePort`
 * (`pranks/executor.ts:62-64`) verbatim, so `boot()` can hand this system to `createPrankExecutor`
 * unwrapped exactly as it hands over `HeatSystem` (`boot.ts:1067-1069`: a wrapper would be "a second
 * place to be wrong about the number"). `add(points, reason)` is **D-746's** name for the same call —
 * it is an alias to `add`'s body, not a second path that could drift — and `value()` is the other name
 * that decision names.
 *
 * Zero and non-finite awards are refused rather than rounded: an award that did not happen must not
 * draw a `+0` popup, and a `NaN` in the total is unrecoverable. A negative award is honoured — no
 * shipped record authors one, D-746 defers BUSTED penalties to a packet whose authority can actually
 * catch someone, and PRNK-002's bridge already settled that a legitimate future penalty is not this
 * sink's to veto (`prank-wiring.test.ts:122`). The accumulator is therefore unclamped.
 */

import type { EventBus } from "@rbr2/shared";

/**
 * The score accumulator, and the executor's score port. Plain data out, event out; nothing in but
 * `award`/`add`.
 */
export interface ScoreSystem {
  /** The total as it stands — `0` at boot. This is what the debug overlay's `score:` slot prints. */
  value(): number;
  /** D-746's name for the one mutation. Zero and non-finite points are ignored; negatives land. */
  add(points: number, reason: string): void;
  /**
   * The same call through `PrankScorePort`'s name, so `createPrankExecutor({ score })` takes this
   * object directly. Not a second implementation: it calls `add`.
   */
  award(points: number, reason: string): void;
}

export interface ScoreSystemOptions {
  readonly bus?: EventBus;
}

class Score implements ScoreSystem {
  private readonly bus?: EventBus;
  private accumulated = 0;

  constructor(options: ScoreSystemOptions) {
    this.bus = options.bus;
  }

  value(): number {
    return this.accumulated;
  }

  /**
   * The one place score state changes and the one place `score.awarded` is published — the same rule
   * `Heat.apply` runs (`core/heat.ts:129-136`), because a second emit site is how a total and the HUD
   * that mirrors it start disagreeing. `total` is the accumulator's **new** value, which is what makes
   * `hud-state.ts:194`'s `score = payload.total` copy correct without the HUD tracking anything.
   */
  add(points: number, reason: string): void {
    if (!Number.isFinite(points) || points === 0) return;
    this.accumulated += points;
    this.bus?.emit("score.awarded", { points, reason, total: this.accumulated });
  }

  award(points: number, reason: string): void {
    this.add(points, reason);
  }
}

/**
 * Create the score system. Unlike heat it is not registered on the fixed loop — nothing here advances
 * with time — so a host constructs it, passes it to `createPrankExecutor` as the `score` port, and
 * reads `value()` wherever the number is displayed.
 */
export function createScoreSystem(options: ScoreSystemOptions = {}): ScoreSystem {
  return new Score(options);
}
