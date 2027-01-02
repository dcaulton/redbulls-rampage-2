/**
 * CUT-002 — `subscribeBustedCutsceneTrigger`: one event in, one request out.
 *
 * The behaviour worth paying for is the one a seam like this gets wrong by being helpful: the manager
 * refuses a request for its own reasons (`already watched`, `not registered`, already playing), and this
 * module must be entirely indifferent to that. `refusalFor` warns with the reason, so a second opinion
 * here — a retry, a fallback request, a re-subscribe — would be a copy of a rule that already has an
 * owner. The two refusal-shaped cases are that indifference, and the first case is the whole point.
 *
 * The fake bus is typed with the payload `@rbr2/shared` actually declares for `busted.started`
 * (`{ reason, durationMs }`, events.ts:76) rather than with a shape of our own: this module's claim is
 * that it fires on the event that exists, and a fake carrying a field the contract does not have is how a
 * trigger ships that only fires on data nothing publishes. There is therefore no street/race case here —
 * the event has no phase to discriminate on, and the module's only publisher is the street catch
 * (`state-machine.ts:392`). See the module header for why that is flagged rather than widened.
 *
 * CUT-004 adds the second half of this file: {@link debugPlayCutscene}, the same request reached by a click
 * from the debug panel rather than by an event. The same rule is what the tests hold it to — it asks, and it
 * is indifferent to the answer — plus one new shape: its verdict is a *sentence*, because a panel row that
 * printed a bare `false` would make a correct refusal look like a broken button. The refusal wordings are
 * therefore tested as reports of the manager's own answers (`has`, `watched`, `simulationPaused`), including
 * the case where the manager offers no answers at all and the only honest sentence is "declined".
 */

import { describe, expect, it } from "vitest";
import type { CutsceneId, GameEventPayload } from "@rbr2/shared";
import {
  PAUSE_CATCH,
  debugPlayCutscene,
  isCutsceneId,
  subscribeBustedCutsceneTrigger,
  type CutsceneDebugTarget,
  type CutsceneTriggerBus,
} from "./cutscene-trigger";

type BustedStarted = GameEventPayload<"busted.started">;

class FakeTriggerBus implements CutsceneTriggerBus {
  readonly listeners: Array<(payload: BustedStarted) => void> = [];
  unsubscribeCalls = 0;

  on(_name: "busted.started", listener: (payload: BustedStarted) => void): () => void {
    this.listeners.push(listener);
    return (): void => {
      this.unsubscribeCalls += 1;
      // The port's contract: `Unsubscribe` detaches (`GameEventBus.on` in
      // packages/game-core/src/core/event-bus.ts). A fake that only counted the call would let a module
      // pass by never using the function it was handed.
      const at = this.listeners.indexOf(listener);
      if (at >= 0) this.listeners.splice(at, 1);
    };
  }

  emit(payload: BustedStarted): void {
    for (const listener of [...this.listeners]) listener(payload);
  }
}

class FakeManager {
  readonly requests: CutsceneId[] = [];
  /** Whatever the real manager's answer would be — the trigger must not care. */
  answer = false;

  request(cutsceneId: CutsceneId): boolean {
    this.requests.push(cutsceneId);
    return this.answer;
  }
}

/** Exactly what game-core's `catchTarget()` publishes, in its own field order. */
const BUSTED: BustedStarted = { reason: "caught", durationMs: 8_000 };

describe("busted cutscene trigger (CUT-002)", () => {
  it("subscribes to busted.started and asks for the shipped beat", () => {
    const bus = new FakeTriggerBus();
    const manager = new FakeManager();
    subscribeBustedCutsceneTrigger({ bus, manager });

    bus.emit(BUSTED);
    expect(manager.requests).toEqual([PAUSE_CATCH]);
    expect(PAUSE_CATCH).toBe("cutscene.pause_catch");
  });

  it("stops asking once unsubscribed", () => {
    const bus = new FakeTriggerBus();
    const manager = new FakeManager();
    const unsubscribe = subscribeBustedCutsceneTrigger({ bus, manager });

    unsubscribe();
    bus.emit(BUSTED);
    expect(manager.requests).toEqual([]);
    expect(bus.unsubscribeCalls).toBe(1);
  });

  it("asks again for the next bust — this beat presents a recurring state, not a one-off", () => {
    const bus = new FakeTriggerBus();
    const manager = new FakeManager();
    subscribeBustedCutsceneTrigger({ bus, manager });

    bus.emit(BUSTED);
    bus.emit(BUSTED);
    // Deduplicating is the manager's job (`beginFromBus` refuses while a cutscene holds the pause);
    // requesting twice is how a second bust in one run gets its beat at all.
    expect(manager.requests).toEqual([PAUSE_CATCH, PAUSE_CATCH]);
  });

  it("leaves a refusal alone", () => {
    const bus = new FakeTriggerBus();
    const manager = new FakeManager();
    manager.answer = false;
    subscribeBustedCutsceneTrigger({ bus, manager });

    expect(() => bus.emit(BUSTED)).not.toThrow();
    expect(manager.requests).toHaveLength(1);
  });

  it("honours a target the host names instead of the default", () => {
    const bus = new FakeTriggerBus();
    const manager = new FakeManager();
    const other: CutsceneId = "cutscene.rival_arrives";
    subscribeBustedCutsceneTrigger({ bus, manager, targetCutsceneId: other });

    bus.emit(BUSTED);
    expect(manager.requests).toEqual([other]);
  });
});

/**
 * A stand-in for the shipped manager's *answers*. `packages/cutscene/src/manager.ts` owns `refusalFor`
 * (`already watched` / `not registered` / `already playing`); this fake only reports which of those the shell
 * would be allowed to observe, so a wording here that does not come from one of them shows up as a mismatch.
 */
class FakeDebugManager implements CutsceneDebugTarget {
  readonly requests: CutsceneId[] = [];
  /** `CutsceneManager.list()` — the ids with a definition. `undefined` answers `has` for every id. */
  registered: readonly CutsceneId[] | undefined = [PAUSE_CATCH];
  /** `CutsceneManager.watched()`. */
  watchedIds: readonly CutsceneId[] = [];
  /** `CutsceneManager.simulationPaused`. */
  simulationPaused = false;
  /** Whether `request` accepts — and the only answer the shell may not second-guess. */
  answer = true;

  request(cutsceneId: CutsceneId): boolean {
    this.requests.push(cutsceneId);
    return this.answer;
  }

  has(cutsceneId: CutsceneId): boolean {
    return this.registered?.includes(cutsceneId) ?? true;
  }

  watched(): readonly CutsceneId[] {
    return this.watchedIds;
  }
}

/** The answers stripped off, leaving only `request` — the shape `boot.ts` passes the BUSTED trigger. */
function doorOnly(manager: FakeDebugManager): CutsceneDebugTarget {
  return {
    request: (cutsceneId: CutsceneId): boolean => manager.request(cutsceneId),
  };
}

describe("debug cutscene trigger (CUT-004, D-A05)", () => {
  it("requests the id it was handed and says the simulation is paused while it runs", () => {
    const manager = new FakeDebugManager();

    const verdict = debugPlayCutscene(manager, PAUSE_CATCH);

    expect(manager.requests).toEqual([PAUSE_CATCH]);
    // The pause is half of D-A05's beat, and the developer reads it at the moment they asked for it — the card
    // carrying the same words is CUT-003's, and this line does not get to contradict it.
    expect(verdict).toBe("playing cutscene.pause_catch · simulation paused until it ends or is skipped");
  });

  it("reports a word that is not a cutscene id without asking the manager anything", () => {
    const manager = new FakeDebugManager();

    // `chase_catch` is what someone types from memory. The registry never saw it, so saying `not_registered`
    // would blame the pack for a typo — and consulting `has` first would make the manager answer for a string
    // that is not even a `CutsceneId`.
    expect(debugPlayCutscene(manager, "pause_catch")).toBe("refused: not_a_cutscene_id (pause_catch)");
    expect(manager.requests).toEqual([]);
    expect(isCutsceneId("pause_catch")).toBe(false);
    expect(isCutsceneId(PAUSE_CATCH)).toBe(true);
    // Any authored beat shares the prefix — the id space is the content pack's, not a list kept here.
    expect(isCutsceneId("cutscene.class_bored")).toBe(true);
  });

  it("reports an id the pack never authored as not registered, and does not request it", () => {
    const manager = new FakeDebugManager();
    manager.registered = [PAUSE_CATCH];

    expect(debugPlayCutscene(manager, "cutscene.chase_transit")).toBe(
      "refused: not_registered (cutscene.chase_transit)",
    );
    // `request` on an unknown id only `warn`s in the manager, so the row would read `refused: declined …` for
    // what is really "the pack has no such beat". Asking `has` first is a lookup, not a rule.
    expect(manager.requests).toEqual([]);
  });

  it("words a watched refusal from the manager's own watched list", () => {
    const manager = new FakeDebugManager();
    manager.answer = false;
    manager.watchedIds = [PAUSE_CATCH];

    expect(debugPlayCutscene(manager, PAUSE_CATCH)).toBe(`refused: already watched (${PAUSE_CATCH})`);
  });

  it("words a refusal as already playing when the manager is holding the simulation", () => {
    const manager = new FakeDebugManager();
    manager.answer = false;
    manager.simulationPaused = true;

    expect(debugPlayCutscene(manager, PAUSE_CATCH)).toBe(`refused: already playing (${PAUSE_CATCH})`);
  });

  it("says only that the manager declined when the manager offers no answers", () => {
    const manager = new FakeDebugManager();
    manager.answer = false;

    // Honest over informative: inventing a reason the shell cannot observe is how a debug line starts lying
    // about the rules of the package that owns them.
    expect(debugPlayCutscene(doorOnly(manager), PAUSE_CATCH)).toBe(
      `refused: declined by the cutscene manager (${PAUSE_CATCH})`,
    );
  });

  it("asks once per click and never retries or falls back to another id", () => {
    const manager = new FakeDebugManager();
    manager.answer = false;

    for (let click = 0; click < 3; click += 1) debugPlayCutscene(manager, PAUSE_CATCH);

    // Three clicks, three requests, one id. A "helpful" trigger would deduplicate the clicks or quietly aim at
    // a different beat — either one hides the manager's refusal from the developer who needs to see it.
    expect(manager.requests).toEqual([PAUSE_CATCH, PAUSE_CATCH, PAUSE_CATCH]);
  });
});
