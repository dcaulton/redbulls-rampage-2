/**
 * The BUSTED cutscene trigger (CUT-002) — the seam between the world being busted and the beat that
 * presents it.
 *
 * 03:204 / D-119: "Cutscene triggers are contextual (BUSTED state entry, mission acceptance, story
 * beats), not positional." So the seam between the world and `cutscene.pause_catch` is one event and one
 * request, and nothing else — no polling of a BUSTED flag, no phase machine in boot, no second copy of
 * the trigger table `game-state.ts` already owns.
 *
 * It fires for every `busted.started`, which is the whole event contract speaking.
 * `GameEventMap["busted.started"]` is `{ reason, durationMs }` (`packages/shared/src/events.ts:76`) —
 * there is no phase on it, so filtering "street" from "race" here would mean reading a field the contract
 * does not carry. And the distinction is moot rather than unresolved: the authority state machine's
 * `catchTarget()` (`packages/game-core/src/authorities/state-machine.ts:392`) is the only publisher in the
 * repo, so a `busted.started` *is* the street catch of Roger. Should a race-phase BUSTED ever start
 * publishing the same event, this line inherits it — flagged in the PR rather than decided here, since
 * freezing a wreck mid-impact is a content call, and 01_sequence §4 keeps `CUT-002` outside the dependency
 * graph precisely so that question can be settled without stalling a wave.
 *
 * The `refusalFor` gate inside the manager (`already watched`, `not registered`, `already playing`) is
 * deliberately left to the manager: this subscribes, hands the id over, and lets the manager's `warn` be
 * the report. Retrying, falling back, or re-subscribing here would be a second copy of a rule with an
 * owner, and copies of refusal logic are how cutscenes end up firing twice.
 *
 * It also never asks again for the same bust: `CutsceneRuntime` refuses a second request while one is
 * playing, and `createReplayableCutsceneWatchedStore` (`packages/cutscene/src/watched.ts`, installed by
 * boot) is what lets the *next* bust have its beat at all. Deduplicating is not this module's job.
 */

import type { CutsceneId, GameEventPayload, Unsubscribe } from "@rbr2/shared";

/** The beat `packages/content/json/cutscenes/pause_catch.json` ships. */
export const PAUSE_CATCH: CutsceneId = "cutscene.pause_catch";

/** Just the subscription boot's bus offers — `handle.bus` satisfies it structurally. */
export interface CutsceneTriggerBus {
  on(
    name: "busted.started",
    listener: (payload: GameEventPayload<"busted.started">) => void,
  ): Unsubscribe;
}

/** Just the door on the manager a trigger is allowed to knock on. */
export interface CutsceneTriggerTarget {
  request(cutsceneId: CutsceneId): boolean;
}

export interface CutsceneTriggerOptions {
  readonly bus: CutsceneTriggerBus;
  readonly manager: CutsceneTriggerTarget;
  /** Overridable so a test, or a future trigger table, can point at another beat. */
  readonly targetCutsceneId?: CutsceneId;
}

/** Subscribe and return the unsubscribe boot's dispose closes over. */
export function subscribeBustedCutsceneTrigger(options: CutsceneTriggerOptions): Unsubscribe {
  const target = options.targetCutsceneId ?? PAUSE_CATCH;
  // The payload goes unread on purpose: `reason` and `durationMs` are the state machine's bookkeeping,
  // and the beat it opens is the same either way. Branching on them here would move a second copy of
  // BUSTED's rules into the shell.
  return options.bus.on("busted.started", () => {
    options.manager.request(target);
  });
}
