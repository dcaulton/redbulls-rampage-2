/**
 * BARK-001 — the dispatcher that makes a prank audible, tested against the port `boot()` hands it.
 *
 * Why unit tests and not only a boot-level case: this packet's exit gate is stated as counts and arguments —
 * *exactly one* `playCue` for `cue.cartoon_fart`, one `playBark` in the reacting NPC's own voice — and a boot rig
 * can only see that some call happened. The dedupe in `prankEffectCueIds` is the clearest example:
 * `prank.pull_my_finger` names `cue.cartoon_fart` in **both** `audioCueIds` and `effectSteps`, so a naive concat
 * rings the joke twice, and nothing outside this file would notice the second call.
 *
 * The audio double is local and two methods wide: `IAudio` has ten methods and this module is allowed to reach for
 * two of them, so `Pick<IAudio, "playCue" | "playBark">` is both the real port shape and the whole fake. A fuller
 * mock would let a stray `setMusic`/`setBusLevel` in here pass unnoticed — the mix belongs to `@rbr2/audio`.
 *
 * The packs are read **off disk** with `node:fs` rather than imported: `@rbr2/content` is not a dependency of this
 * package's tests and `eslint.config.js` keeps `apps/web/src/**` on production imports — the same reasoning
 * PRNK-002 records for the prank pack (`./prank-wiring.test.ts:15-20`). Reading them is what makes "every shipped
 * cue is addressable, on the strip its record authors" one assertion instead of a fixture that can drift from the
 * pack. No sound is asserted here except by id: no bytes are committed (CR-4-3), so D-752's logged silence is what
 * a real adapter would produce for all of these.
 */
import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { GameEventBus } from "@rbr2/game-core";
import type { PrankDefinition } from "@rbr2/game-core";
import type {
  AudioCueId,
  BarkId,
  CharacterId,
  PlayOptions,
  PrankId,
  Vector3,
} from "@rbr2/shared";
import { loadShippedPrankDefinitions } from "./prank-wiring";
import type { PrankDefinitionLookup } from "./prank-wiring";
import {
  indexBarkRecords,
  indexCueRecords,
  prankEffectAudioCues,
  prankEffectCueIds,
  prankReactionBark,
  subscribePrankAudio,
  type PrankCuePlay,
} from "./prank-audio-wiring";

const here = path.dirname(fileURLToPath(import.meta.url));
const packDir = (name: string): string => path.resolve(here, `../../../packages/content/json/${name}`);

/** Every record of one content pack directory, in sorted-file order — a new file joins without an edit here. */
const readPack = (dir: string, key: string): Record<string, unknown>[] =>
  readdirSync(packDir(dir))
    .filter((file) => file.endsWith(".json"))
    .sort()
    .flatMap((file) => {
      const pack = JSON.parse(readFileSync(path.join(packDir(dir), file), "utf8")) as Record<string, unknown>;
      return (pack[key] as Record<string, unknown>[]) ?? [];
    });

const shippedCues = readPack("cues", "cues");
const shippedBarks = readPack("barks", "barks");
const shippedDefinitions = loadShippedPrankDefinitions(readPack("pranks", "pranks"), () => {});

const ALARM_ID = "prank.fire_alarm" as PrankId;
const FINGER_ID = "prank.pull_my_finger" as PrankId;
const EFFECT_POSITION: Vector3 = { x: 0, y: 1.4, z: -7.5 };

/** Collects `reports` so the "logged silence, never a throw" half of the contract is assertable per case. */
const reporter = (): { messages: string[]; report: (message: string) => void } => {
  const messages: string[] = [];
  return { messages, report: (message: string) => void messages.push(message) };
};

interface AudioDouble {
  playCue(cueId: AudioCueId, options?: PlayOptions): void;
  playBark(barkId: BarkId, speaker: CharacterId, options?: PlayOptions): void;
  readonly cues: { cueId: AudioCueId; options?: PlayOptions }[];
  readonly barks: { barkId: BarkId; speaker: CharacterId }[];
  /** Makes every call past `count` throw, the way an adapter past `dispose()` would. */
  failAfter(count: number): void;
}

const audioDouble = (): AudioDouble => {
  const cues: { cueId: AudioCueId; options?: PlayOptions }[] = [];
  const barks: { barkId: BarkId; speaker: CharacterId }[] = [];
  let allowed = Number.POSITIVE_INFINITY;
  return {
    cues,
    barks,
    playCue: (cueId, options) => {
      if (cues.length >= allowed) throw new Error(`${cueId} asked of a closed graph`);
      cues.push({ cueId, options });
    },
    playBark: (barkId, speaker) => {
      if (barks.length >= allowed) throw new Error(`${barkId} asked of a closed graph`);
      barks.push({ barkId, speaker });
    },
    failAfter: (count) => {
      allowed = count;
    },
  };
};

/** The executor's own read path — `boot()` hands the dispatcher the executor itself, nothing wider. */
const lookupFor = (definitions: readonly PrankDefinition[]): PrankDefinitionLookup => ({
  definition: (prankId) => definitions.find((definition) => definition.id === prankId),
});

const shipped = lookupFor(shippedDefinitions);

/** A `prank.effect` exactly as the executor publishes it: three fields, no audio id (D-744). */
const effectBeat = (bus: GameEventBus, prankId: PrankId): void =>
  bus.emit("prank.effect", { prankId, position: EFFECT_POSITION, noisePriority: 5 });

/** A `prank.reacted`, whose `reaction` is one `npcReactionIds` entry passed through verbatim. */
const reactionBeat = (bus: GameEventBus, prankId: PrankId, npcId: string, reaction: string): void =>
  bus.emit("prank.reacted", { prankId, npcId: npcId as CharacterId, reaction });

describe("prank audio cue index", () => {
  it("makes every shipped cue addressable by its own id, on the strip its record authors", () => {
    const { messages, report } = reporter();
    const index = indexCueRecords(shippedCues, report);

    expect(messages).toEqual([]);
    expect(index.size).toBe(shippedCues.length);
    for (const record of shippedCues) {
      const id = String(record.id);
      // `assetId ?? id` is D-753's rule read the other way: the shipped pack spells them equal, and the dispatcher
      // asks the adapter for the record's own address rather than the prank's reference.
      // The `loop` key is PRNK-003's sustain flag, and the index carries it only where the record authored one: the
      // offer the dispatcher makes downstream is keyed to exactly that key, so a synthesised `false` here would put
      // the module's own opinion where the pack's silence belongs.
      expect(index.get(id)).toEqual({
        id,
        assetId: String(record.assetId ?? id),
        bus: record.bus ?? null,
        ...((record as { loop?: unknown }).loop === true ? { loop: true } : {}),
      });
    }
    // The one record on a non-`sfx` strip a prank names: the bell left ringing reads as the room, not an impact.
    expect(index.get("cue.fire_bell_loop")?.bus).toBe("ambience");
    // …and the pack's one authored sustain, which is what the loop offer downstream is standing on. Were this flag
    // to disappear from `prank_effects.json`, the bell would fall back to a one-shot and the fire-alarm wiring's own
    // pack test would say so too.
    expect(index.get("cue.fire_bell_loop")?.loop).toBe(true);
    expect(index.get("cue.cartoon_fart")?.loop).toBeUndefined();
  });

  it("keeps the first of two records for one id, and refuses a record with no id or the wrong namespace", () => {
    const { messages, report } = reporter();
    const index = indexCueRecords(
      [{ id: "cue.a", bus: "sfx" }, { id: "cue.a", bus: "music" }, { id: "", bus: "sfx" }, { id: "vfx.confetti_burst" }],
      report,
    );

    expect([...index.keys()]).toEqual(["cue.a"]);
    expect(index.get("cue.a")?.bus).toBe("sfx");
    expect(messages).toEqual([
      "prank-audio: two cue records for cue.a — the first one is the one that plays",
      "prank-audio: a cue.* record with no id is ignored",
      "prank-audio: vfx.confetti_burst is not in the cue.* namespace — ignored",
    ]);
  });

  it("reports a strip the mixer does not have and leaves the choice to the adapter", () => {
    const { messages, report } = reporter();
    const index = indexCueRecords([{ id: "cue.a", bus: "kitchen" }], report);

    expect(index.get("cue.a")?.bus).toBeNull();
    expect(messages).toEqual([
      "prank-audio: cue.a names bus kitchen, which @rbr2/audio does not mix — played on the adapter's default strip",
    ]);
  });
});

describe("prank audio bark index", () => {
  it("makes every shipped bark addressable by id, with the throat the record authors", () => {
    const { messages, report } = reporter();
    const index = indexBarkRecords(shippedBarks, report);

    expect(messages).toEqual([]);
    expect(index.size).toBe(shippedBarks.length);
    expect(index.get("bark.student_laugh")).toEqual({
      id: "bark.student_laugh",
      assetId: "bark.student_laugh",
      speaker: "char.generic_student",
    });
  });

  it("keeps a bark whose speaker is not a char.* id, and says the event will have to carry the throat", () => {
    const { messages, report } = reporter();
    const index = indexBarkRecords([{ id: "bark.a", speaker: "npc-7" }], report);

    expect(index.get("bark.a")?.speaker).toBeNull();
    expect(messages).toEqual([
      "prank-audio: bark.a names speaker npc-7, which is not a char.* id — the reacting NPC's own id is used instead",
    ]);
  });
});

describe("the effect stage's cues", () => {
  it("plays the authored effect beats before the rest of the sound inventory, and never rings one id twice", () => {
    const alarm = shippedDefinitions.find((definition) => definition.id === ALARM_ID);
    const finger = shippedDefinitions.find((definition) => definition.id === FINGER_ID);

    // fire_alarm: effectSteps [alarm_ring, fire_bell_loop, vfx.steam_burst] over audioCueIds
    // [fire_alarm_pull, fire_bell_loop]. The overlap on the bell is what the dedupe exists for, and the `vfx.` step
    // is PRNK-002's mapper's business, not a cue.
    expect(prankEffectCueIds(alarm)).toEqual(["cue.alarm_ring", "cue.fire_bell_loop", "cue.fire_alarm_pull"]);
    // The exit gate's other half: the same cue named in both fields is one call.
    expect(prankEffectCueIds(finger)).toEqual(["cue.cartoon_fart"]);
    expect(prankEffectCueIds(undefined)).toEqual([]);
  });

  it("asks for each cue on its record's strip, and for an unrecorded cue on the adapter's default", () => {
    const { messages, report } = reporter();
    const alarm = shippedDefinitions.find((definition) => definition.id === ALARM_ID);

    expect(prankEffectAudioCues(alarm, "prank.fire_alarm", indexCueRecords(shippedCues, report), report)).toEqual([
      { cueId: "cue.alarm_ring", bus: "sfx" },
      // PRNK-003: the bell leaves the mapper still a sustain. The flag has to survive the trip — it is the only thing
      // that makes the dispatcher offer the cue rather than play it, and a mapper that dropped it would ring the
      // alarm's bell once at `t = 0` with nothing left to stop it.
      { cueId: "cue.fire_bell_loop", bus: "ambience", loop: true },
      { cueId: "cue.fire_alarm_pull", bus: "sfx" },
    ]);
    // `cue.fire_alarm_horn` is authored in the pack and absent from this list: no shipped prank names it.
    expect(messages).toEqual([]);

    // Same beats against an empty pack: D-753 made the id the address, so the sounds still play, silently reported.
    // And none of them carries `loop` — the sustain is a record property, not a guess this module makes from an id
    // that happens to end in `_loop`.
    expect(prankEffectAudioCues(alarm, "prank.fire_alarm", new Map(), report)).toEqual([
      { cueId: "cue.alarm_ring" },
      { cueId: "cue.fire_bell_loop" },
      { cueId: "cue.fire_alarm_pull" },
    ]);
    expect(messages).toHaveLength(3);
    expect(messages[0]).toBe("prank-audio: cue.alarm_ring has no cue record — played as authored, on the default strip");
  });

  it("names an unregistered prank instead of guessing at its sounds", () => {
    const { messages, report } = reporter();

    expect(prankEffectAudioCues(undefined, "prank.unheard", indexCueRecords(shippedCues), report)).toEqual([]);
    expect(messages).toEqual(["prank-audio: prank.unheard is not registered — no effect sound to play"]);
  });
});

describe("the reaction stage's bark", () => {
  const index = indexBarkRecords(shippedBarks);

  it("says the line in the throat of whoever actually reacted", () => {
    // Both shipped pranks draw their reaction from `bark.student_laugh` / `bark.student_panic`; the pack's other
    // three are the monitor's, the principal's and the crowd calling the gag. Nothing here second-guesses a `bark.*`
    // id a caller hands it — which of them a reaction stage picks is the executor's `npcReactionIds`, not this file.
    expect(
      prankReactionBark({ npcId: "char.mr_hale", reaction: "bark.student_panic" }, index, () => {}),
    ).toEqual({ barkId: "bark.student_panic", speaker: "char.mr_hale" });

    // The event's `npcId` outranks the throat the record authors, which is the point: `npcReactionIds` is a
    // per-*prank* list (CCR-2 in `docs/packets/PRNK-001.md`), so the record's speaker is a stand-in for whoever the
    // prank happened to catch — `char.mr_hale` is not the speaker of any bark record in the pack.
    expect(
      prankReactionBark({ npcId: "char.fat_freddy", reaction: "bark.student_laugh" }, index, () => {}),
    ).toEqual({ barkId: "bark.student_laugh", speaker: "char.fat_freddy" });
  });

  it("borrows the throat the record authors when the event cannot name one", () => {
    // A caller that fills `npcId` with something outside `char.*` is a caller's bug, and the line still belongs to
    // the NPC authored to say it rather than being dropped.
    expect(prankReactionBark({ npcId: "npc-7", reaction: "bark.student_laugh" }, index)).toEqual({
      barkId: "bark.student_laugh",
      speaker: "char.generic_student",
    });
  });

  it("keeps a line whose record never arrived, as long as there is a throat to say it", () => {
    const { messages, report } = reporter();

    // `npcReactionIds` is free-form, so a content edit can name a line before its bark file lands. D-753 made the
    // id the address, so the line is still said; the report is what keeps the gap on the record.
    expect(
      prankReactionBark({ npcId: "char.principal_pong", reaction: "bark.unrecorded_line" }, index, report),
    ).toEqual({ barkId: "bark.unrecorded_line", speaker: "char.principal_pong" });
    expect(messages).toEqual([
      "prank-audio: bark.unrecorded_line has no bark record — played as authored, with no line of copy",
    ]);
  });

  it("keeps the reaction label a label, and refuses to invent a character to finish a line", () => {
    const { messages, report } = reporter();

    // 04's reactSteps examples include plain verbs, and `pull_my_finger`'s `reactSteps` could be spelled one; a
    // label is not a filename, and `CharacterId` is a required parameter that this module will not synthesise.
    expect(prankReactionBark({ npcId: "char.mr_hale", reaction: "annoyed" }, index, report)).toBeNull();
    expect(prankReactionBark({ npcId: "npc-7", reaction: "bark.unrecorded_line" }, index, report)).toBeNull();
    expect(messages).toEqual([
      "prank-audio: annoyed is not a bark.* id — nothing to say",
      "prank-audio: bark.unrecorded_line has no bark record — played as authored, with no line of copy",
      "prank-audio: bark.unrecorded_line has no char.* speaker to say it — the line is not played",
    ]);
  });
});

describe("prank audio wiring", () => {
  interface Rig {
    bus: GameEventBus;
    audio: AudioDouble;
    messages: string[];
    /** Every sustain offer the dispatcher made, in the order it made them. */
    offers: PrankCuePlay[];
    unsubscribe: () => void;
  }

  interface RigOptions {
    readonly barks?: readonly Record<string, unknown>[];
    readonly cues?: readonly Record<string, unknown>[];
    /** The host's answer to a sustain offer. Absent means no `takeLoopingCue` is wired — the pre-PRNK-003 build. */
    readonly takeLoopingCue?: (cue: PrankCuePlay) => boolean;
  }

  const rig = (options: RigOptions = {}): Rig => {
    const bus = new GameEventBus();
    const audio = audioDouble();
    const offers: PrankCuePlay[] = [];
    const { messages, report } = reporter();
    const unsubscribe = subscribePrankAudio({
      bus,
      audio,
      definitions: shipped,
      barks: options.barks ?? shippedBarks,
      cues: options.cues ?? shippedCues,
      // Being asked and taking it are two facts, so the offer is recorded whatever the host answers.
      ...(options.takeLoopingCue === undefined
        ? {}
        : {
            takeLoopingCue: (cue: PrankCuePlay): boolean => {
              offers.push(cue);
              return options.takeLoopingCue!(cue);
            },
          }),
      report,
    });
    return { bus, audio, messages, offers, unsubscribe };
  };

  it("gives the effect stage one call per sound, each on the strip its record authors", () => {
    const { bus, audio, messages } = rig();

    effectBeat(bus, ALARM_ID);

    expect(audio.cues.map((cue) => cue.cueId)).toEqual([
      "cue.alarm_ring",
      "cue.fire_bell_loop",
      "cue.fire_alarm_pull",
    ]);
    expect(audio.cues.map((cue) => cue.options)).toEqual([{ bus: "sfx" }, { bus: "ambience" }, { bus: "sfx" }]);
    // No `positional` on any of them: the shell never moves `AudioContext.listener`, so a panned cue would
    // attenuate against a listener parked at the world origin.
    //
    // This rig has no `takeLoopingCue` at all, so the bell is the one sound here that reports itself: the dispatcher
    // played a cue the pack authored to loop exactly once, and said so rather than letting the gap pass for design.
    expect(messages).toEqual([
      "prank-audio: cue.fire_bell_loop is authored to loop and nothing sustained it — played once",
    ]);
  });

  it("plays a prank that names one cue in both of its audio fields exactly once", () => {
    const { bus, audio, messages } = rig();

    effectBeat(bus, FINGER_ID);

    // The exit gate stated as a count rather than a list: `cue.cartoon_fart` sits in both `effectSteps` and
    // `audioCueIds` of `prank.pull_my_finger`, and only one voice should answer.
    expect(audio.cues).toEqual([{ cueId: "cue.cartoon_fart", options: { bus: "sfx" } }]);
    expect(messages).toEqual([]);
  });

  it("leaves the steps the VFX mapper owns unplayed and unsaid", () => {
    const bus = new GameEventBus();
    const audio = audioDouble();
    const { messages, report } = reporter();
    // `pull_my_finger`'s effect stage is `[cue.cartoon_fart, vfx.stink_cloud]`, and `fire_alarm`'s ends in
    // `vfx.steam_burst`; a bare verb label can be spelled in the same array. None of them means a sound, and a
    // `vfx.*` string reaching `playCue` would be a filename nobody authored (`prank-wiring.ts`'s mapper fires them).
    const definitions: PrankDefinitionLookup = {
      definition: () =>
        ({ id: "prank.silent_gag", effectSteps: ["vfx.confetti_burst", "wiggle_finger"], audioCueIds: [] }) as unknown as PrankDefinition,
    };
    subscribePrankAudio({ bus, audio, definitions, cues: shippedCues, report });

    effectBeat(bus, "prank.silent_gag" as PrankId);

    expect(audio.cues).toEqual([]);
    // A prank with nothing to say is not a fault: the mapper owns its effect stage, so nothing is reported either.
    expect(messages).toEqual([]);
  });

  it("plays a cue whose record never arrived, on the adapter's default strip, and says the pack is short", () => {
    const { bus, audio, messages } = rig({ cues: [] });

    effectBeat(bus, FINGER_ID);

    // `{}` rather than `{ bus: … }`: the record supplies mix intent and not existence, so with no record the call
    // asks for the adapter's own default instead of this module guessing at a strip.
    expect(audio.cues).toEqual([{ cueId: "cue.cartoon_fart", options: {} }]);
    expect(messages).toEqual([
      "prank-audio: cue.cartoon_fart has no cue record — played as authored, on the default strip",
    ]);
  });

  it("says the reaction out loud, through the same two calls and no others", () => {
    const { bus, audio, messages } = rig();

    reactionBeat(bus, ALARM_ID, "char.mr_hale", "bark.student_panic");

    expect(audio.barks).toEqual([{ barkId: "bark.student_panic", speaker: "char.mr_hale" }]);
    expect(messages).toEqual([]);

    // A label instead of a line, and a throat the pack does not have: nothing is said, twice.
    reactionBeat(bus, ALARM_ID, "char.mr_hale", "annoyed");
    reactionBeat(bus, ALARM_ID, "npc-7", "bark.unrecorded_line");
    expect(audio.barks).toHaveLength(1);
    expect(messages).toHaveLength(3);
  });

  it("reports a play the adapter refuses instead of throwing out of the listener", () => {
    const { bus, audio, messages } = rig();
    // An adapter past `dispose()`, or one that refuses a strip. `GameEventBus.emit` would catch the throw, but it
    // unwinds this listener — without the per-call catch the second and third cues of the same prank would be lost,
    // and the bus's own report cannot name which cue failed.
    audio.failAfter(0);

    expect(() => {
      effectBeat(bus, ALARM_ID);
      reactionBeat(bus, ALARM_ID, "char.mr_hale", "bark.student_panic");
    }).not.toThrow();

    expect(audio.cues).toEqual([]);
    expect(audio.barks).toEqual([]);
    // Four refusals plus the sustain gap: the bell was offered to no host, so its one-shot is reported before the
    // play is even attempted — which is why the two lines naming a bell cue here are neighbours.
    expect(messages).toHaveLength(5);
    expect(messages[0]).toContain("prank-audio: could not play cue.alarm_ring for prank.fire_alarm");
    expect(messages[1]).toContain("cue.fire_bell_loop is authored to loop and nothing sustained it");
    expect(messages[2]).toContain("prank-audio: could not play cue.fire_bell_loop for prank.fire_alarm");
    expect(messages[3]).toContain("prank-audio: could not play cue.fire_alarm_pull for prank.fire_alarm");
    expect(messages[4]).toContain("prank-audio: could not play bark.student_panic for prank.fire_alarm");
  });

  it("hands a cue the pack authored as a loop to the host before anything plays it", () => {
    const { bus, audio, messages, offers } = rig({ takeLoopingCue: () => true });

    effectBeat(bus, ALARM_ID);

    // Asked once, with the record's own answer attached: the bell sits in both `effectSteps` and `audioCueIds`, and the
    // exit gate upstream is what keeps this to a single offer rather than a bell on two voices.
    expect(offers).toEqual([{ cueId: "cue.fire_bell_loop", bus: "ambience", loop: true }]);
    // A host that took it means one voice for it — nothing here played the bell, and the two one-shots still rang.
    expect(audio.cues.map((cue) => cue.cueId)).toEqual(["cue.alarm_ring", "cue.fire_alarm_pull"]);
    expect(messages).toEqual([]);
  });

  it("plays a loop once, and says so, when there is no host or the host declines", () => {
    const declined = rig({ takeLoopingCue: () => false });
    const unhosted = rig();

    effectBeat(declined.bus, ALARM_ID);
    effectBeat(unhosted.bus, ALARM_ID);

    // Both answers leave the room with the bell having rung: the fallback is why the play stays here rather than
    // trusting a host that may not be wired at all.
    for (const one of [declined, unhosted]) {
      expect(one.audio.cues.map((cue) => cue.cueId)).toEqual([
        "cue.alarm_ring",
        "cue.fire_bell_loop",
        "cue.fire_alarm_pull",
      ]);
      expect(one.messages).toEqual([
        "prank-audio: cue.fire_bell_loop is authored to loop and nothing sustained it — played once",
      ]);
    }
    // What separates the two is only whether the seam was asked.
    expect(declined.offers).toHaveLength(1);
    expect(unhosted.offers).toEqual([]);
  });

  it("offers nothing for a cue the pack does not author as a loop", () => {
    // A host wired to answer everything must never be asked about a one-shot: an alarm that answered `true` here
    // would swallow the fart and leave its own prank silent.
    const { bus, audio, messages, offers } = rig({ takeLoopingCue: () => true });

    effectBeat(bus, FINGER_ID);

    expect(offers).toEqual([]);
    expect(audio.cues).toEqual([{ cueId: "cue.cartoon_fart", options: { bus: "sfx" } }]);
    expect(messages).toEqual([]);
  });

  it("keeps a host that throws from costing the rest of the prank's cues", () => {
    const { bus, audio, messages, offers } = rig({
      takeLoopingCue: () => {
        throw new Error("the alarm wiring is mid-dispose");
      },
    });

    expect(() => {
      effectBeat(bus, ALARM_ID);
      reactionBeat(bus, ALARM_ID, "char.mr_hale", "bark.student_panic");
    }).not.toThrow();

    expect(offers).toHaveLength(1);
    // The throw is named, the bell is still played — a host that could not take it leaves the sound behind — and the
    // cue after it, and the reaction after that, are unaffected.
    expect(messages[0]).toBe(
      "prank-audio: the looping host threw taking cue.fire_bell_loop — the alarm wiring is mid-dispose",
    );
    expect(audio.cues.map((cue) => cue.cueId)).toEqual([
      "cue.alarm_ring",
      "cue.fire_bell_loop",
      "cue.fire_alarm_pull",
    ]);
    expect(audio.barks).toEqual([{ barkId: "bark.student_panic", speaker: "char.mr_hale" }]);
  });

  it("gives both subscriptions back, so a re-mount cannot play into a dead adapter", () => {
    const { bus, audio, unsubscribe } = rig();

    // Two listeners, both from this module — `boot()`'s listener count is what a leak here would move.
    expect(bus.listenerCount()).toBe(2);
    unsubscribe();
    expect(bus.listenerCount()).toBe(0);

    effectBeat(bus, ALARM_ID);
    reactionBeat(bus, ALARM_ID, "char.mr_hale", "bark.student_panic");
    expect(audio.cues).toEqual([]);
    expect(audio.barks).toEqual([]);
    // Idempotent: the disposer joins `boot()`'s teardown list, and a second call must not throw.
    expect(() => unsubscribe()).not.toThrow();
  });
});

