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

/**
 * CUT-004 (D-A05): the *obvious* trigger — the same door {@link subscribeBustedCutsceneTrigger} knocks
 * on, reached by a click instead of by an event.
 *
 * D-A05's requirement is findability, not a new mechanism: "`cutscene.pause_catch` must be triggerable in
 * a way a developer can find without reading source". The BUSTED path is undiscoverable by construction —
 * it takes a caught Roger, a live authority machine and a bus to reach the one line that matters — so a
 * developer hunting for the trigger reads this file. What they need is one call that takes the id they can
 * see in `packages/content/json/cutscenes/pause_catch.json` and says out loud what the manager did.
 *
 * It stays in this module rather than in the panel because this module owns the sentence "the shell asks the
 * cutscene manager for a beat", and `debug-panel.ts` imports nothing by design (its header): a panel that
 * knew what a `CutsceneId` was could no longer be unit-tested without the cutscene package.
 *
 * Note what is *not* here, for the reason the header gives for the BUSTED trigger: no replay bookkeeping, no
 * "already playing" guard, no retry, no fallback id. Every one of those rules has an owner in
 * `packages/cutscene/src/manager.ts`, and a debug tool that reimplements a refusal is one that can start a
 * cutscene the manager would have refused — the double-play bug that file exists to prevent.
 */

/**
 * The slice of `CutsceneManager` the debug control is allowed to touch.
 *
 * `request` is the only verb, and it is required. The other three are the manager's *answers* — used solely
 * to word a refusal the manager already made ({@link debugPlayCutscene}) — and optional so a caller can hand
 * over just a door: {@link CutsceneTriggerTarget} is exactly that shape, which is what `boot.ts` hands the
 * BUSTED trigger, and a test that supplies only `request` still gets a verdict
 * (`refused: declined by the cutscene manager`) rather than a thrown read of a missing method.
 */
export interface CutsceneDebugTarget {
  request(cutsceneId: CutsceneId): boolean;
  /** `CutsceneManager.has` — whether a definition exists for this id. */
  readonly has?: (cutsceneId: CutsceneId) => boolean;
  /** `CutsceneManager.watched` — the ids the watched store currently claims are seen. */
  readonly watched?: () => readonly CutsceneId[];
  /** `CutsceneManager.simulationPaused` — true while a beat holds the world. */
  readonly simulationPaused?: boolean;
}

/**
 * Whether a string a developer typed, or the panel's select holds, is a cutscene id.
 *
 * `CutsceneId` is the template literal `cutscene.${string}` (`packages/shared/src/ids.ts:20`), so the prefix
 * is the whole test — the same shape the content pack's file names follow. This exists because the panel hands
 * over a plain `string`: `debug-panel.ts` imports nothing, so no branded type crosses into it, and the narrow
 * belongs on this side of the seam, where the type does.
 */
export function isCutsceneId(value: string): value is CutsceneId {
  return value.startsWith("cutscene.");
}

/**
 * Ask the cutscene manager to play `cutsceneId`, and get the row's one-line verdict back.
 *
 * The verdict is a sentence rather than `request`'s `boolean` for the reason {@link GameHandle}'s
 * `debugFirePrank` gives — the consumer is a debug-panel row that prints it verbatim, and a `false` that
 * renders as nothing is how a debug button comes to look broken when it is in fact answering correctly.
 * An accepted request reads `playing cutscene.pause_catch · simulation paused until it ends or is skipped`:
 * D-A05's pause half stated at the moment the developer asked for the beat, not only on the card a beat later.
 *
 * A refusal is worded from the manager's own answers, which is the distinction this packet turns on. Reading
 * `has()` / `watched()` / `simulationPaused` reports a decision the manager already made; copying
 * `refusalFor`'s conditions (`packages/cutscene/src/manager.ts:305`) into the shell would make this file a
 * second owner of the replay rule, free to disagree with the package that owns it. So the reason is *looked
 * up*, never *derived*: a watched id says `already watched`, a held world says `already playing`, an id with
 * no definition says `not_registered` (settled before the call, since `request` would only `warn`), and a
 * manager exposing no answers says `declined by the cutscene manager` — an honest "it said no", not a guess.
 */
export function debugPlayCutscene(target: CutsceneDebugTarget, cutsceneId: string): string {
  // A word without the id prefix never reached a registry, and it is answered as the typo it is before
  // anything is consulted: `chase_catch` typed into a dev console should not be told the pack is empty.
  if (!isCutsceneId(cutsceneId)) return `refused: not_a_cutscene_id (${cutsceneId})`;
  if (target.has?.(cutsceneId) === false) return `refused: not_registered (${cutsceneId})`;
  if (target.request(cutsceneId)) {
    return `playing ${cutsceneId} · simulation paused until it ends or is skipped`;
  }
  return `refused: ${refusalReasonFor(target, cutsceneId)} (${cutsceneId})`;
}

/** Why the manager said no, read off the manager — {@link debugPlayCutscene} for why nothing here is derived. */
function refusalReasonFor(target: CutsceneDebugTarget, cutsceneId: CutsceneId): string {
  if (target.watched?.().includes(cutsceneId) === true) return "already watched";
  if (target.simulationPaused === true) return "already playing";
  return "declined by the cutscene manager";
}
