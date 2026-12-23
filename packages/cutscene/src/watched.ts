/**
 * The watched-cutscene port (CUT-001).
 *
 * 03:200 and 09:129 want "watched cutscene" state persisted so a cutscene does not repeat, and
 * `SaveEnvelope.watchedCutscenes` already has a home in the save contract (07:335, 07:342). Writing
 * it, though, is the save service's job, and that is Game Core's (08:70). A cutscene package that
 * wrote saves would own two things at once and cross a package boundary to do it.
 *
 * So the manager talks to this port instead. `boot()` supplies a `createReplayableCutsceneWatchedStore`
 * over the in-memory one (CUT-002), which keeps repeats suppressed for the session and forgotten on
 * reload for story beats while letting the recurring BUSTED beat play again. That is strictly better
 * than no suppression at all, and it means the day Game Core exposes a save-backed store (XWR-3) the
 * host passes it in as `backing` and nothing in `manager.ts` moves.
 */

import type { CutsceneId } from "@rbr2/shared";

export interface CutsceneWatchedStore {
  /** Ids the player has already seen. Order is unspecified; membership is all the manager reads. */
  list(): readonly CutsceneId[];
  /** Record one as seen. Called on skip as well as on natural end — see `manager.ts`. */
  mark(cutsceneId: CutsceneId): void;
}

/** The default store: correct for one session, amnesiac across reloads. */
export function createInMemoryCutsceneWatchedStore(
  seed: readonly CutsceneId[] = [],
): CutsceneWatchedStore {
  const seen = new Set<CutsceneId>(seed);
  return Object.freeze({
    list: (): readonly CutsceneId[] => Object.freeze([...seen]),
    mark: (cutsceneId: CutsceneId): void => {
      seen.add(cutsceneId);
    },
  });
}

/**
 * A store that keeps the no-repeat rule for story beats and lifts it for the ids a host names
 * (CUT-002).
 *
 * 03:200 / D-119's "cutscenes are infrequent and do not repeat" is about story beats: a scripted
 * scene the player would otherwise sit through twice. Not every timeline is one. The shipped
 * `cutscene.pause_catch` is the presentation of a *recurring* world state — getting busted happens
 * many times in a run — and under the plain store it would play exactly once per session and every
 * later bust would be refused by `refusalFor` with a message no player asked for.
 *
 * Rather than widen `manager.ts` with per-id rules, the host names the ids that may replay and this
 * wrapper never records them — on either side, so a save-backed `backing` store that already carries
 * one of them (XWR-3) cannot bring the refusal back. Everything else is passed straight through, so
 * persistence, seeding and ordering stay the backing store's business.
 */
export function createReplayableCutsceneWatchedStore(options: {
  readonly replayable: readonly CutsceneId[];
  readonly backing?: CutsceneWatchedStore;
}): CutsceneWatchedStore {
  const replayable = new Set<CutsceneId>(options.replayable);
  const backing = options.backing ?? createInMemoryCutsceneWatchedStore();
  return Object.freeze({
    list: (): readonly CutsceneId[] => backing.list().filter((id) => !replayable.has(id)),
    mark: (cutsceneId: CutsceneId): void => {
      if (replayable.has(cutsceneId)) return;
      backing.mark(cutsceneId);
    },
  });
}
