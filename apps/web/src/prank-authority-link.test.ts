/**
 * PRNK-006 — what the shell says about the monitor when the alarm is pulled, tested without a browser.
 *
 * The packet's exit gate is a boot sentence ("panel-fired alarm produces flash and authority cue"), and a boot rig
 * can only watch a string change. Everything that could quietly go wrong sits underneath that string:
 *
 * - **The rung.** D-305 hands the alarm a noise nobody can place, so the honest claim is `suspicious`. A link that
 *   claimed `chase` would read as *more* impressive on screen and contradict canon — the failure this module exists
 *   to make impossible, so it is asserted as data rather than as a colour someone would notice.
 * - **The containment.** The window is a report, not a fact: no `authority.*`, `heat.*` or `score.*` event leaves
 *   this module, which is what keeps a consumer of the bus from telling a pulled alarm apart from a quiet hall. The
 *   bus is subscribed to here specifically to watch for a link that starts publishing.
 * - **The clock.** The window ages on game time the caller feeds it. A paused frame that expired it would leave the
 *   monitor calm while the bell is still ringing, and a case that only asked "does it end" would pass either way.
 *
 * Durations are written against `FIRE_ALARM_LAMP_SECONDS` and against the rig's own override rather than as typed
 * milliseconds, for AUTH-003's reason: a retune of the authored ring has to move this fixture with it instead of
 * failing for it.
 */
import { describe, expect, it } from "vitest";
import { GameEventBus } from "@rbr2/game-core";
import type { GameEventName, PrankId, Vector3 } from "@rbr2/shared";
import {
  FIRE_ALARM_AUTHORITY_REACTION_MS,
  FIRE_ALARM_AUTHORITY_STATE,
  PRANK_AUTHORITY_REACTION_RULES,
  PrankAuthorityLink,
  prankAuthorityReactionRule,
  subscribePrankAuthorityLink,
} from "./prank-authority-link";
import { FIRE_ALARM_LAMP_SECONDS, FIRE_ALARM_PRANK_ID } from "./fire-alarm-wiring";

const NO_POSITION: Vector3 = { x: 0, y: 1.4, z: 0 };

/** The alarm as the executor puts it on the bus, and as D-306 ranks it: the top of the noise ladder. */
const PULLED = { prankId: FIRE_ALARM_PRANK_ID as PrankId, position: NO_POSITION, noisePriority: 5 };
/** A prank the rule table deliberately does not answer to — the packet's falsifier, as a publish. */
const WET_FLOOR = { prankId: "prank.wet_floor" as PrankId, position: NO_POSITION, noisePriority: 2 };

/** The reporter every case wants: a link's own claim has to be a line, never a throw. */
const reporter = (): { messages: string[]; report: (message: string) => void } => {
  const messages: string[] = [];
  return { messages, report: (message: string) => void messages.push(message) };
};

/** The link as boot composes it: a real bus, a short window so a case can age it out, and a reporter. */
const rig = (options: { durationMs?: number } = {}): {
  bus: GameEventBus;
  link: PrankAuthorityLink;
  dispose: () => void;
  messages: string[];
} => {
  const bus = new GameEventBus();
  const out = reporter();
  const handle = subscribePrankAuthorityLink({
    bus,
    durationMs: options.durationMs ?? 1000,
    report: out.report,
  });
  return { bus, link: handle.link, dispose: handle.dispose, messages: out.messages };
};

describe("the authority reaction rule (PRNK-006)", () => {
  it("claims the highest rung a noise with no identified source can honestly reach", () => {
    const rule = prankAuthorityReactionRule(FIRE_ALARM_PRANK_ID);
    expect(rule).not.toBeNull();
    expect(rule?.state).toBe(FIRE_ALARM_AUTHORITY_STATE);
    expect(rule?.state).toBe("suspicious");
    // D-305: an alarm "is immediately detected as an event, but authorities cannot identify Roger as the source".
    // `chase` is the rung that says the source *has* been identified, and `authority.chase` even carries a `targetId`
    // this shell has no standing to name — so the loudest, least placeable noise in the game stops at attention.
    expect(rule?.state).not.toBe("chase");
  });

  it("holds exactly as long as the authored bell rings", () => {
    // One authored number read twice, which is what stops the cue outliving the sound. Pinning the *pair* rather than
    // the ten means a retune in `fire-alarm-wiring.ts` moves this assertion instead of breaking it.
    expect(prankAuthorityReactionRule(FIRE_ALARM_PRANK_ID)?.durationMs).toBe(FIRE_ALARM_LAMP_SECONDS * 1000);
    expect(FIRE_ALARM_AUTHORITY_REACTION_MS).toBe(FIRE_ALARM_LAMP_SECONDS * 1000);
  });

  it("writes the second-prank-with-no-readout case down as data", () => {
    // `docs/ws8/01_sequence.md` owns exactly one reaction rule; the other pranks were never given one. So the
    // decision lives in this table where a test can see it, rather than as a default that invents a rung for
    // anything that happens to fire.
    expect(PRANK_AUTHORITY_REACTION_RULES.map((rule) => rule.prankId)).toEqual([FIRE_ALARM_PRANK_ID]);
    for (const prankId of ["prank.wet_floor", "prank.confetti", "prank.false_fire_alarm"]) {
      expect(prankAuthorityReactionRule(prankId)).toBeNull();
    }
  });
});

describe("the reaction window", () => {
  it("opens the moment the alarm's effect lands", () => {
    const link = new PrankAuthorityLink({ durationMs: 1000 });
    expect(link.reaction).toBeNull();
    link.react(FIRE_ALARM_PRANK_ID, PULLED.noisePriority);
    expect(link.reaction).toMatchObject({
      prankId: FIRE_ALARM_PRANK_ID,
      state: "suspicious",
      elapsedMs: 0,
      remainingMs: 1000,
    });
    expect(link.status).toMatchObject({ reacts: 1, extensions: 0, effectsSeen: 1, unmatchedEffects: 0 });
    expect(link.status.loudestNoisePriority).toBe(PULLED.noisePriority);
  });

  it("keeps the authored window when nothing overrides it", () => {
    // The default is the shipped ten seconds, so what a playthrough shows and what a case drives are the same
    // duration; the `durationMs` seam must never become a second source of truth for how long a monitor stays worked
    // up (that is a balance number, and it belongs to the alarm).
    const link = new PrankAuthorityLink();
    link.react(FIRE_ALARM_PRANK_ID);
    expect(link.reaction?.remainingMs).toBe(FIRE_ALARM_AUTHORITY_REACTION_MS);
  });

  it("closes when the ring it borrowed its length from has run out", () => {
    const link = new PrankAuthorityLink({ durationMs: 1000 });
    link.react(FIRE_ALARM_PRANK_ID);
    link.update(400);
    expect(link.reaction?.remainingMs).toBe(600);
    link.update(400);
    expect(link.reaction?.remainingMs).toBe(200);
    link.update(400);
    expect(link.reaction).toBeNull();
    // Closing is not a new fact about the world: the window goes, the counters stay, nothing re-fires.
    expect(link.status).toMatchObject({ reacts: 1, extensions: 0, effectsSeen: 1 });
  });

  it("holds still on a frame the simulation is not playing", () => {
    const link = new PrankAuthorityLink({ durationMs: 1000 });
    link.react(FIRE_ALARM_PRANK_ID);
    // Boot's call is `simulationPaused ? 0 : frameMs`, so a paused game feeds it exactly these values. A window that
    // expired here would calm the monitor mid-cutscene while `FireAlarmWiring` is still holding the bell open — two
    // halves of one prank cooling off on different clocks is the disagreement this pump exists to prevent.
    for (const frozen of [0, -16, Number.NaN, Number.POSITIVE_INFINITY]) {
      link.update(frozen);
    }
    expect(link.reaction?.remainingMs).toBe(1000);
  });

  it("restarts for a second pull rather than stacking a second reaction", () => {
    const link = new PrankAuthorityLink({ durationMs: 1000 });
    link.react(FIRE_ALARM_PRANK_ID);
    link.update(900);
    link.react(FIRE_ALARM_PRANK_ID);
    // One alarm, one monitor, however many times the panel's button was clicked. The window is a single claim on the
    // reported state, so a second pull extends it instead of queueing another claim behind the first.
    expect(link.reaction).toMatchObject({ elapsedMs: 0, remainingMs: 1000, state: "suspicious" });
    expect(link.status).toMatchObject({ reacts: 1, extensions: 1, effectsSeen: 2 });
  });

  it("counts a prank it has no rule for and says nothing about it", () => {
    const link = new PrankAuthorityLink({ durationMs: 1000 });
    link.react("prank.wet_floor", WET_FLOOR.noisePriority);
    expect(link.reaction).toBeNull();
    // Counted rather than dropped: "an alarm fired and nothing answered it" and "a different prank fired" have to be
    // distinguishable from the status while someone is watching a screen that looks unchanged.
    expect(link.status).toMatchObject({ effectsSeen: 1, unmatchedEffects: 1, reacts: 0 });
  });

  it("keeps the loudest noise it has been told about", () => {
    const link = new PrankAuthorityLink({ durationMs: 1000 });
    link.react(FIRE_ALARM_PRANK_ID, 5);
    link.react(FIRE_ALARM_PRANK_ID, 3);
    // An unmatched prank's priority still counts: the field is `events.ts:61`'s, carried by every effect, and the
    // link's report line is the only place in the shell that says what the loudest noise on screen was.
    link.react("prank.wet_floor", 8);
    expect(link.status.loudestNoisePriority).toBe(8);
  });

  it("says which state it claimed, and says out loud that it is only a claim", () => {
    const out = reporter();
    const link = new PrankAuthorityLink({ durationMs: 1000, report: out.report });
    link.react(FIRE_ALARM_PRANK_ID);
    const line = out.messages.join("\n");
    expect(line).toContain(FIRE_ALARM_PRANK_ID);
    expect(line).toContain("suspicious");
    // The wording is the containment. Anyone reading a boot report has to be able to tell from this line alone that
    // the machine's own state was not touched — otherwise the log reads like a state change it was not allowed to make.
    expect(line).toMatch(/reported/i);
    expect(line).toMatch(/unchanged/i);
  });

  it("stops answering once it is disposed", () => {
    const link = new PrankAuthorityLink({ durationMs: 1000 });
    link.react(FIRE_ALARM_PRANK_ID);
    link.dispose();
    // Disposing closes the window rather than leaving a stale claim standing: `main.ts` re-boots the shell, and a
    // reaction from the previous game showing up on the new one's chip would be a ghost, not a leftover.
    expect(link.reaction).toBeNull();
    link.react(FIRE_ALARM_PRANK_ID);
    expect(link.reaction).toBeNull();
    // The counters stop too, so a disposed link cannot be used to fake traffic: `reacts` is still the one pull this
    // case made while it was alive, and the second one was never seen at all.
    expect(link.status).toMatchObject({ reacts: 1, effectsSeen: 1 });
    link.update(1000);
    link.dispose();
  });
});

describe("the bus subscription", () => {
  it("answers the same publish the bell, the lamp and the flash answer", () => {
    const { bus, link } = rig();
    bus.emit("prank.effect", PULLED);
    expect(link.reaction?.state).toBe("suspicious");
    // Same event, same filter, same `prankId`: the panel's fire button and the in-game prompt both arrive through the
    // executor's publish, so there is no second route to the alarm's reaction to fall out of step.
    expect(link.status).toMatchObject({ effectsSeen: 1, reacts: 1, unmatchedEffects: 0 });
  });

  it("ignores a prank the rule table has no answer for", () => {
    const { bus, link } = rig();
    bus.emit("prank.effect", WET_FLOOR);
    expect(link.reaction).toBeNull();
    expect(link.status).toMatchObject({ effectsSeen: 1, reacts: 0, unmatchedEffects: 1 });
  });

  it("publishes nothing of its own while it reacts", () => {
    const { bus, link } = rig();
    const watched: GameEventName[] = [
      "authority.suspicious",
      "authority.chase",
      "authority.caught",
      "authority.stateChanged",
      "heat.changed",
      "score.awarded",
    ];
    const seen: string[] = [];
    for (const name of watched) {
      bus.on(name, () => {
        seen.push(name);
      });
    }
    const listenersBefore = bus.listenerCount();
    bus.emit("prank.effect", PULLED);
    // The sequence offers "raise the authority state, or emit the event AUTH-005 already listens for", and both
    // branches of that are a shell-published machine fact. This shell does not construct the state machine
    // (CR-7-1), so an event here would be indistinguishable from the real thing to every consumer, present and
    // future — and it would move suspicion, pursuit and the BUSTED cutscene, which is gameplay.
    expect(seen).toEqual([]);
    expect(bus.listenerCount()).toBe(listenersBefore);
    expect(link.reaction?.state).toBe("suspicious");
  });

  it("adds exactly one listener and takes it back on dispose", () => {
    const { bus, link, dispose } = rig();
    // The baseline is an empty bus rather than a second rig: `listenerCount` is `events.ts:126`'s own leak-check
    // accessor, and what this case claims is the delta one subscription adds and takes back.
    const base = new GameEventBus().listenerCount("prank.effect");
    expect(bus.listenerCount("prank.effect")).toBe(base + 1);
    dispose();
    // Boot disposes this next to `fireAlarm.dispose()`. Leaving the listener up would be survivable in one game and
    // not in two: `main.ts` re-boots the shell into the same document, and a second claimant would extend a reaction
    // one alarm owns.
    expect(bus.listenerCount("prank.effect")).toBe(base);
    bus.emit("prank.effect", PULLED);
    expect(link.status.reacts).toBe(0);
    expect(link.reaction).toBeNull();
    dispose();
  });
});
