/**
 * BARK-002 (D-763 / ALIVE-11) — the bark director's unit gate.
 *
 * `docs/ws5/01_sequence.md:221-226` names this file's four required cases, and each maps to a describe
 * below: *one bump produces exactly one `playBark("bark.student_apologize", speaker)` with the member's id*
 * (`the contact trigger`); *one `prank.effect` inside 4 m of two members produces one call for the nearest*
 * (`the prank-reaction trigger`); *a bark with no asset produces one log line and resolves (no throw)* —
 * the adapter owns the missing-byte silence (D-752), so the director-side twin of that clause is that a
 * **throwing** `playBark` costs one report line and never unwinds a listener (`a playBark that throws`);
 * the dev key's inertness lives at the boot bind (`apps/web/src/boot.test.ts`), with the mode-blind
 * director half here (`the debug trigger`).
 *
 * The rig is the music director's: a real `GameEventBus` (so the subscription and its release in
 * `dispose()` are genuine), a hand-rolled `playBark` recorder rather than `MockAudio` (this row never asks
 * for a cue, unlock or a bus level, and `Pick<IAudio, "playBark">` is the contract), and a member provider
 * backed by an array a test pushes into.
 */
import { describe, expect, it } from "vitest";
import type { BarkId, CharacterId, Vector3 } from "@rbr2/shared";
import { GameEventBus } from "../core/event-bus.js";
import {
  BARK_REACTION_RADIUS_METRES,
  BARK_TRIGGER_TABLE,
  createBarkDirector,
  type BarkDirector,
  type BarkSpeakerCandidate,
} from "./bark-director";

interface BarkAsk {
  readonly barkId: BarkId;
  readonly speaker: CharacterId;
}

/** The whole `IAudio` this row touches: a recorder for `playBark`, optionally with a mind of its own. */
function barkRecorder(throwOn?: (barkId: string) => boolean) {
  const asks: BarkAsk[] = [];
  return {
    asks,
    playBark(barkId: BarkId, speaker: CharacterId): void {
      if (throwOn?.(barkId) === true) throw new Error(`graph closed for ${barkId}`);
      asks.push({ barkId, speaker });
    },
  };
}

/** D-763's two named barks, in the shape the content pack actually ships them. */
const TABLE_RECORDS: readonly Record<string, unknown>[] = [
  { id: "bark.student_panic", assetId: "bark.student_panic", speaker: "char.generic_student" },
  { id: "bark.student_apologize", assetId: "bark.student_apologize", speaker: "char.generic_student" },
];

const member = (speakerId: string, x: number, z: number): BarkSpeakerCandidate => ({
  speakerId,
  position: { x, y: 0, z },
});

interface Harness {
  readonly director: BarkDirector;
  readonly bus: GameEventBus;
  readonly audio: ReturnType<typeof barkRecorder>;
  readonly reports: string[];
  setMembers(members: readonly BarkSpeakerCandidate[]): void;
}

function harness(
  options: {
    members?: readonly BarkSpeakerCandidate[];
    barks?: readonly Record<string, unknown>[];
    throwOn?: (barkId: string) => boolean;
  } = {},
): Harness {
  const bus = new GameEventBus();
  const audio = barkRecorder(options.throwOn);
  const reports: string[] = [];
  let members = options.members ?? [];
  const director = createBarkDirector({
    bus,
    audio,
    barks: options.barks ?? TABLE_RECORDS,
    members: () => members,
    report: (message) => reports.push(message),
  });
  return { director, bus, audio, reports, setMembers: (next) => { members = next; } };
}

/** `prank.effect` as the executor publishes it — the payload is `{prankId, position, noisePriority}`. */
function fireEffect(bus: GameEventBus, position: Vector3): void {
  bus.emit("prank.effect", { prankId: "prank.fire_alarm", position, noisePriority: 2 });
}

const bump = (memberId: string, position: Vector3 = { x: 0, y: 0, z: 0 }) => ({
  memberId,
  position,
  speedMps: 1.4,
});

describe("D-763's trigger table", () => {
  it("names the two barks the packet's exit gate quotes, and the 4 m it measures in", () => {
    // Pinned as data, not behaviour: `docs/ws5/00_decisions.md:129-133` is a table, and a refactor that
    // swaps which bark a source resolves to must edit this assertion, not just a call site.
    expect(BARK_TRIGGER_TABLE).toEqual({
      bump: "bark.student_apologize",
      prank_reaction: "bark.student_panic",
    });
    expect(BARK_REACTION_RADIUS_METRES).toBe(4);
  });
});

describe("the contact trigger (CRWD-003's bump port)", () => {
  it("answers one bump with exactly one apology, in the mouth of the member that was hit", () => {
    const rig = harness();
    rig.director.onCrowdBump(bump("student-hallway_north_1-2"));

    expect(rig.audio.asks).toEqual([
      { barkId: "bark.student_apologize", speaker: "student-hallway_north_1-2" },
    ]);
    expect(rig.reports).toEqual([]);
  });

  it("answers with the member's id even though it is not a char.* id — the exit gate's wording", () => {
    // The record authors `char.generic_student`; the gate says "with the member's id". A crowd entity id
    // outranks the authored throat, exactly as `prankReactionBark` lets the reacting NPC outrank the pack.
    const rig = harness();
    rig.director.onCrowdBump(bump("student-hallway_north_1-0"));
    expect(rig.audio.asks[0]?.speaker).toBe("student-hallway_north_1-0");
  });

  it("keeps one call per bump across separate episodes", () => {
    // Once-per-*episode* is the crowd system's bookkeeping (its own tests gate that); the director's half
    // is once-per-call it receives, with no de-dupe window of its own to fall out of step.
    const rig = harness();
    rig.director.onCrowdBump(bump("student-a"));
    rig.director.onCrowdBump(bump("student-b"));
    rig.director.onCrowdBump(bump("student-a"));
    expect(rig.audio.asks.map((ask) => ask.speaker)).toEqual(["student-a", "student-b", "student-a"]);
  });
});

describe("the prank-reaction trigger", () => {
  it("asks one nearby member — the nearest of two — to react to one prank.effect", () => {
    // The exit gate verbatim: "one prank.effect inside 4 m of two members produces one call for the
    // nearest". Far member at 3.9 m, near member at 0.5 m; one call, near id, `bark.student_panic`.
    const rig = harness({ members: [member("student-far", 3.9, 0), member("student-near", 0.5, 0)] });
    fireEffect(rig.bus, { x: 0, y: 0, z: 0 });

    expect(rig.audio.asks).toEqual([
      { barkId: "bark.student_panic", speaker: "student-near" },
    ]);
  });

  it("says nothing when every member stands outside 4 m", () => {
    const rig = harness({ members: [member("student-across-hall", 4.5, 2)] });
    fireEffect(rig.bus, { x: 0, y: 0, z: 0 });
    expect(rig.audio.asks).toEqual([]);
    expect(rig.reports).toEqual([]);
  });

  it("counts exactly 4 m as inside 4 m — the boundary is inclusive", () => {
    // AUTH-003's cone made its boundary inclusive for the same reason: a gate that words the threshold
    // "inside 4 m" should not silently reject the member standing on it.
    const rig = harness({ members: [member("student-on-the-line", 4, 0)] });
    fireEffect(rig.bus, { x: 0, y: 0, z: 0 });
    expect(rig.audio.asks.map((ask) => ask.speaker)).toEqual(["student-on-the-line"]);
  });

  it("breaks an equidistant tie by provider order, so twins react the same way every run", () => {
    // Two members mirror-image across the effect. `Math.hypot` answers the same number twice; strict `<`
    // keeps the first, and the crowd snapshot's order is deterministic, so so is this.
    const rig = harness({ members: [member("twin-first", 2, 2), member("twin-second", -2, -2)] });
    fireEffect(rig.bus, { x: 0, y: 0, z: 0 });
    expect(rig.audio.asks.map((ask) => ask.speaker)).toEqual(["twin-first"]);
  });

  it("measures on the ground plane, not the volumes", () => {
    // A member one floor up is a member, and the pair maths this row mirrors (CRWD-003's ground axes)
    // ignores `y`. `lanePosition` carries the floor height; the reaction radius does not care.
    const rig = harness({ members: [{ speakerId: "student-upstairs", position: { x: 1, y: 3.2, z: 0 } }] });
    fireEffect(rig.bus, { x: 0, y: 0, z: 0 });
    expect(rig.audio.asks.map((ask) => ask.speaker)).toEqual(["student-upstairs"]);
  });

  it("hears no reaction when the composition root supplied no crowd to ask", () => {
    const bus = new GameEventBus();
    const audio = barkRecorder();
    const reports: string[] = [];
    createBarkDirector({ bus, audio, barks: TABLE_RECORDS, report: (m) => reports.push(m) });
    fireEffect(bus, { x: 0, y: 0, z: 0 });
    expect(audio.asks).toEqual([]);
    expect(reports).toEqual([]);
  });

  it("skips a member it cannot locate rather than measuring from a NaN", () => {
    const rig = harness({
      members: [
        member("student-nowhere", Number.NaN, 0),
        member("student-here", 1, 0),
      ],
    });
    fireEffect(rig.bus, { x: 0, y: 0, z: 0 });
    expect(rig.audio.asks.map((ask) => ask.speaker)).toEqual(["student-here"]);
  });
});

describe("records, throats, and what is played when either is missing", () => {
  it("plays the record's assetId, not its record id, when the record authors one (D-753)", () => {
    const rig = harness({
      barks: [
        { id: "bark.student_apologize", assetId: "bark.student_apologize.v2", speaker: "char.generic_student" },
      ],
    });
    rig.director.onCrowdBump(bump("anyone"));
    expect(rig.audio.asks[0]?.barkId).toBe("bark.student_apologize.v2");
  });

  it("plays a table id with no record as authored, with one report line", () => {
    // The BARK-001 rule, kept: the record supplies mix intent and copy, not existence. Silencing bumps
    // because a content file went missing would trade D-752's *logged* silence for a silent one.
    const rig = harness({ barks: [] });
    rig.director.onCrowdBump(bump("student-a"));
    expect(rig.audio.asks).toEqual([{ barkId: "bark.student_apologize", speaker: "student-a" }]);
    expect(rig.reports).toEqual([
      "bark-director: bark.student_apologize has no bark record — played as authored, with no line of copy",
    ]);
  });

  it("refuses a line with no throat at all — no speaker, no play, one report", () => {
    // Empty member id (a bump that named nobody) against a pack that authors no `speaker`: `CharacterId`
    // is a required parameter and inventing one is inventing content.
    const rig = harness({ barks: [{ id: "bark.student_apologize" }] });
    rig.director.onCrowdBump(bump(""));
    expect(rig.audio.asks).toEqual([]);
    expect(rig.reports).toEqual([
      "bark-director: bark.student_apologize has no speaker to say it — the line is not played",
    ]);
  });

  it("falls back to the record's authored speaker when the trigger names none (the debug path's rule)", () => {
    const rig = harness();
    expect(rig.director.debugBark("bark.student_panic")).toBe(true);
    expect(rig.audio.asks).toEqual([{ barkId: "bark.student_panic", speaker: "char.generic_student" }]);
  });

  it("indexes a shipped pack tolerantly: bad ids dropped, first duplicate wins, bad speakers null — one line each", () => {
    const rig = harness({
      barks: [
        { id: "", speaker: "char.generic_student" },
        { id: "cue.not_a_bark" },
        { id: "bark.student_panic", speaker: "char.generic_student" },
        { id: "bark.student_panic", speaker: "char.somebody_else" },
        { id: "bark.mismouthed", speaker: "npc.not_a_char" },
      ],
    });
    expect(rig.director.shippedBarks().map((bark) => bark.id)).toEqual([
      "bark.student_panic",
      "bark.mismouthed",
    ]);
    expect(rig.director.shippedBarks()[1]?.speaker).toBeNull();
    expect(rig.reports).toEqual([
      "bark-director: a bark record with no id is ignored",
      "bark-director: cue.not_a_bark is not in the bark.* namespace — ignored",
      "bark-director: two bark records for bark.student_panic — the first one is the one that speaks",
      "bark-director: bark.mismouthed names speaker npc.not_a_char, which is not a char.* id — " +
        "the triggering member's own id is used instead",
    ]);
  });

  it("lists the shipped pack, in pack order, for the dev key's table", () => {
    const rig = harness();
    expect(rig.director.shippedBarks()).toEqual([
      { id: "bark.student_panic", assetId: "bark.student_panic", speaker: "char.generic_student" },
      { id: "bark.student_apologize", assetId: "bark.student_apologize", speaker: "char.generic_student" },
    ]);
  });
});

describe("the debug trigger (the dev key's director half)", () => {
  it("plays any id and any speaker the caller names — the table is the caller's", () => {
    // The director is mode-blind by design; the exit gate's "the dev key is inert in production" is a
    // statement about the *bind* (`boot.test.ts` proves it under a stubbed `import.meta.env.DEV`), and a
    // production build erases the bind, not this method.
    const rig = harness();
    expect(rig.director.debugBark("bark.hall_monitor_stop", "char.generic_hall_monitor")).toBe(true);
    expect(rig.audio.asks).toEqual([
      { barkId: "bark.hall_monitor_stop", speaker: "char.generic_hall_monitor" },
    ]);
  });

  it("reports an id nobody can say and plays nothing", () => {
    const rig = harness({ barks: [] });
    expect(rig.director.debugBark("bark.unwritten")).toBe(false);
    expect(rig.audio.asks).toEqual([]);
    expect(rig.reports).toEqual([
      "bark-director: bark.unwritten has no bark record — played as authored, with no line of copy",
      "bark-director: bark.unwritten has no speaker to say it — the line is not played",
    ]);
  });
});

describe("a playBark that throws", () => {
  it("costs one report line and a false return — the line is not retried and the caller is not unwound", () => {
    // D-752 promises a real adapter never throws for a *missing asset*; this is the guard for the graph
    // past `dispose()` case `subscribePrankAudio` documents — the first cue an adapter refuses must not
    // cost the rest of the beat, and here it must not escape `onCrowdBump` into the crowd system's tick.
    const rig = harness({ throwOn: () => true });
    expect(() => rig.director.onCrowdBump(bump("student-a"))).not.toThrow();
    expect(rig.audio.asks).toEqual([]);
    expect(rig.reports).toEqual([
      "bark-director: could not play bark.student_apologize for student-a — graph closed for bark.student_apologize",
    ]);
    expect(rig.director.debugBark("bark.student_panic", "char.generic_student")).toBe(false);
  });

  it("does not count an ask the adapter refused — `calls` counts playBarks that completed", () => {
    const rig = harness({ throwOn: (barkId) => barkId === "bark.student_apologize" });
    rig.director.onCrowdBump(bump("student-a"));
    expect(rig.director.stats()).toEqual({ calls: 0, last: null });
  });
});

describe("stats and the subscription's lifetime", () => {
  it("starts silent and reports the last call with its trigger", () => {
    const rig = harness({ members: [member("student-a", 1, 0)] });
    expect(rig.director.stats()).toEqual({ calls: 0, last: null });

    rig.bus.emit("prank.effect", {
      prankId: "prank.fire_alarm",
      position: { x: 0, y: 0, z: 0 },
      noisePriority: 2,
    });
    expect(rig.director.stats()).toEqual({
      calls: 1,
      last: { barkId: "bark.student_panic", speaker: "student-a", trigger: "prank_reaction" },
    });

    rig.director.onCrowdBump(bump("student-b"));
    expect(rig.director.stats()).toEqual({
      calls: 2,
      last: { barkId: "bark.student_apologize", speaker: "student-b", trigger: "bump" },
    });
  });

  it("holds exactly one bus subscription, releases it on dispose, and stops reacting after", () => {
    const rig = harness({ members: [member("student-a", 0, 0)] });
    expect(rig.bus.listenerCount("prank.effect")).toBe(1);

    rig.director.dispose();
    expect(rig.bus.listenerCount("prank.effect")).toBe(0);

    fireEffect(rig.bus, { x: 0, y: 0, z: 0 });
    expect(rig.audio.asks).toEqual([]);
  });

  it("treats dispose as idempotent — a double release never throws", () => {
    const rig = harness();
    rig.director.dispose();
    expect(() => rig.director.dispose()).not.toThrow();
  });
});



