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
 */

import { describe, expect, it } from "vitest";
import type { CutsceneId, GameEventPayload } from "@rbr2/shared";
import {
  PAUSE_CATCH,
  subscribeBustedCutsceneTrigger,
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
