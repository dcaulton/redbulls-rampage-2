/**
 * The watched-cutscene port (CUT-001).
 *
 * 03:200 and 09:129 want "watched cutscene" state persisted so a cutscene does not repeat, and
 * `SaveEnvelope.watchedCutscenes` already has a home in the save contract (07:335, 07:342). Writing
 * it, though, is the save service's job, and that is Game Core's (08:70). A cutscene package that
 * wrote saves would own two things at once and cross a package boundary to do it.
 *
 * So the manager talks to this port instead. `boot()` supplies nothing, which leaves the in-memory
 * store in charge: repeats are suppressed for the session and forgotten on reload. That is strictly
 * better than no suppression at all, and it means the day Game Core exposes a save-backed store
 * (XWR-3) the host passes it in and nothing in `manager.ts` moves.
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
