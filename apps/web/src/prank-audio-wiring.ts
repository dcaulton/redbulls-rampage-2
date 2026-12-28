/**
 * BARK-001 — the adapters that make a prank audible.
 *
 * `docs/ws4/01_sequence.md` §4 order 9 owns "the ids the prank records already name become real". The records
 * shipped in `packages/content/json/{barks,cues}/` are the declarations; this module is the only thing that turns
 * one into a call on `IAudio`. Like its sibling `./prank-wiring`, it is *only* mappings, and the same rule about
 * where authority lives applies:
 *
 *   - `PrankExecutor` (PRNK-001) owns the stages and decides when a prank is loud enough to be heard — it
 *     publishes `prank.effect` and one `prank.reacted` per reacting NPC (D-744), and nothing here pre-checks a
 *     cooldown, a range or a heat gate (D-745 puts each of those in exactly one place);
 *   - `@rbr2/audio`'s `AudioAdapter` owns what a play call costs: the bus graph, the gesture gate, and D-752's
 *     rule that a missing recording is **one log line and silence, never a throw**. This module therefore never
 *     inspects asset availability — it has no manifest, and D-753 fixed that the record's id *is* the audio id,
 *     so asking is the adapter's job;
 *   - `@rbr2/content` owns which sounds exist. Every id played here was read out of a prank record or a bark/cue
 *     record; none is synthesised (`content:validate`'s cross-reference pass already checks the same references).
 *
 * Three consequences worth stating, because all three look like omissions in a review:
 *
 * 1. **One dispatcher, two subscriptions.** `prank.effect` is the only beat a *sound* has: the executor publishes
 *    no per-cue event, so a prank's whole effect-stage sound list starts at that beat. `prank.reacted` carries one
 *    `npcReactionIds` entry as `reaction` (`packages/game-core/src/pranks/executor.ts:267`), so a bark needs no
 *    registry lookup at all — and `reactSteps` is not read here, because a bark that appears in `reactSteps` but
 *    not in `npcReactionIds` publishes nothing to react to (both shipped records list the same id in both fields).
 *    That beat is also, on today's `main`, a beat no traversal reaches: the executor publishes `prank.reacted` only
 *    for a prank whose start request named a `targetId` (`executor.ts:265`), and the prompt path's request carries
 *    `propId`/`verb`/`position` and never a target. The subscription is therefore live and quiet until a packet
 *    hands the executor an NPC — finding **F-2** in `docs/packets/BARK-001.md`.
 * 2. **Nothing is positional yet.** `PlayOptions.positional` exists and `AudioAdapter` will pan a cue if asked,
 *    but nothing in the shell moves `AudioContext.listener`, so a cue panned at the prop would attenuate against a
 *    listener parked at the world origin — quieter the further the player has walked, which is backwards. Prank
 *    cues therefore play un-positioned until a packet moves the listener with the camera; the position is already
 *    on the event payload when that lands. Filed as an open question in `docs/packets/BARK-001.md`.
 * 3. **A cue the pack authors `"loop": true` is offered to the host before anything plays.** PRNK-003 (D-764)
 *    is why: `packages/content/json/cues/prank_effects.json` authors `"loop": true` on `cue.fire_bell_loop`,
 *    and a ten-second lamp over a bell that stopped after one second is exactly the mismatch ALIVE-12 is written
 *    to catch. `PlayOptions` (`packages/shared/src/audio.ts:26`) still has no loop field — CR-5-4 is open and
 *    `packages/shared/**` is owned elsewhere — so the flag lives on {@link CueRecord} here, and a looping cue is
 *    *offered* to {@link PrankAudioWiringOptions.takeLoopingCue}: a host that owns the sustain
 *    (`apps/web/src/fire-alarm-wiring.ts`, through `@rbr2/audio`'s `LoopingCuePlayer`) plays and stops it, and
 *    this dispatcher plays nothing over the top of it. A declined offer keeps today's behaviour — one-shot plus
 *    one report line — which is CR-5-4's stated plan-while-open.
 *
 * The `@rbr2/content` pack is not imported — `eslint.config.js` keeps `apps/web/src/**` on production imports, so
 * the records arrive through `BootOptions` (`contentBarks` / `contentCues`), exactly as `contentPranks` does.
 */
import type { PrankDefinition } from "@rbr2/game-core";
import type { AudioBus, AudioCueId, BarkId, CharacterId, EventBus, IAudio } from "@rbr2/shared";
import type { PrankDefinitionLookup } from "./prank-wiring";

/**
 * The seven strips `@rbr2/audio` mixes on (`packages/shared/src/audio.ts:15`). Held as a list rather than
 * hard-coded twice: a cue record naming a bus outside this set is a content fault, and the answer is the
 * adapter's own default plus one line — never a bus the mixer does not have.
 */
const AUDIO_BUSES: readonly string[] = Object.freeze([
  "master",
  "music",
  "sfx",
  "bark",
  "redbulls",
  "ui",
  "ambience",
]);

/** A cue record reduced to what this module reads. `bus` is null when the record omitted or misspelled one. */
export interface CueRecord {
  readonly id: string;
  /** The audio address to ask for — `assetId` when the record authors one, else the record's own id (D-753). */
  readonly assetId: string;
  readonly bus: AudioBus | null;
  /** Whether the record authors `"loop": true` — PRNK-003's sustain flag, read and carried, never played with. */
  readonly loop?: boolean;
}

/** A bark record reduced to what this module reads. `speaker` is null when the record omitted or misspelled one. */
export interface BarkRecord {
  readonly id: string;
  readonly assetId: string;
  readonly speaker: CharacterId | null;
}

/** One cue the dispatcher asks the adapter for. No `bus` means "whatever `playCue` defaults to" (`sfx`). */
export interface PrankCuePlay {
  readonly cueId: AudioCueId;
  readonly bus?: AudioBus;
  /**
   * The record authors this cue as a sustain (`cue.fire_bell_loop`). PRNK-003: a cue carrying this is offered
   * to {@link PrankAudioWiringOptions.takeLoopingCue} before anything is played here.
   */
  readonly loop?: boolean;
}

/** One bark the dispatcher asks the adapter for, with the throat that says it. */
export interface PrankBarkPlay {
  readonly barkId: BarkId;
  readonly speaker: CharacterId;
}

export interface PrankAudioWiringOptions {
  /** The game bus. Two subscriptions, both released by the returned disposer. */
  readonly bus: EventBus;
  /** The audio port. Only the two `play*` calls are used; `unlock` and the mix controls stay untouched. */
  readonly audio: Pick<IAudio, "playCue" | "playBark">;
  /**
   * PRNK-003's sustain offer: called for a cue whose record authors `"loop": true`, before any play call, and
   * answers whether the host took it. The shipped build answers with `apps/web/src/fire-alarm-wiring.ts`'s
   * `takeBell`, which owns the bell's voice handle and its 10.0 s stop; a take means this
   * dispatcher plays nothing for that cue, so the alarm's bell cannot sound twice at `t = 0`.
   */
  readonly takeLoopingCue?: (cue: PrankCuePlay) => boolean;
  /** The executor's registry, read by id — the same `definition(id)` PRNK-002's VFX sink reads. */
  readonly definitions: PrankDefinitionLookup;
  /** The `bark.*` records (`SHIPPED_BARKS` in the shipped build, a small fake pack in a test). */
  readonly barks?: readonly Record<string, unknown>[];
  /** The `cue.*` records, same shape and same reasoning. */
  readonly cues?: readonly Record<string, unknown>[];
  /** Where every problem goes. Absent means silence, which is what a caller with no log channel wants. */
  readonly report?: (message: string) => void;
}

/**
 * Indexes the shipped cue records by id.
 *
 * Malformed entries are dropped with one line each rather than throwing: a pack that lost its `bus` spelling
 * should still make sound on the default strip, and a record with no id cannot be addressed by anything. A
 * duplicate id keeps the first record — the pack is authored by hand, and "which one won" must not depend on file
 * iteration order.
 */
export function indexCueRecords(
  records: readonly Record<string, unknown>[],
  report?: (message: string) => void,
): ReadonlyMap<string, CueRecord> {
  const index = new Map<string, CueRecord>();
  for (const record of records) {
    const id = idOf(record, "cue.", report);
    if (id === null) continue;
    if (index.has(id)) {
      report?.(`prank-audio: two cue records for ${id} — the first one is the one that plays`);
      continue;
    }
    const bus = busOf(record.bus);
    if (bus === null && record.bus !== undefined) {
      report?.(
        `prank-audio: ${id} names bus ${String(record.bus)}, which @rbr2/audio does not mix — ` +
          "played on the adapter's default strip",
      );
    }
    // The sustain flag is carried only where the record authored it. `loop: false` on every other cue would make the
    // index look like it had an opinion about looping when the pack never said one, and `prankEffectAudioCues` below
    // passes the flag on in exactly the same shape.
    index.set(id, { id, assetId: assetIdOf(record, id), bus, ...(record.loop === true ? { loop: true } : {}) });
  }
  return index;
}

/** Indexes the shipped bark records by id — see {@link indexCueRecords} for the same three tolerances. */
export function indexBarkRecords(
  records: readonly Record<string, unknown>[],
  report?: (message: string) => void,
): ReadonlyMap<string, BarkRecord> {
  const index = new Map<string, BarkRecord>();
  for (const record of records) {
    const id = idOf(record, "bark.", report);
    if (id === null) continue;
    if (index.has(id)) {
      report?.(`prank-audio: two bark records for ${id} — the first one is the one that speaks`);
      continue;
    }
    const speaker = characterIdOf(record.speaker);
    if (speaker === null && record.speaker !== undefined) {
      report?.(
        `prank-audio: ${id} names speaker ${String(record.speaker)}, which is not a char.* id — ` +
          "the reacting NPC's own id is used instead",
      );
    }
    index.set(id, { id, assetId: assetIdOf(record, id), speaker });
  }
  return index;
}

/**
 * The sounds a prank's effect stage makes, in the order the record authors them.
 *
 * `prank.effect` carries only `{ prankId, position, noisePriority }` — no audio id — so the ids come from the
 * registered definition, exactly as PRNK-002's VFX mapper takes them from the same record. Both fields are read
 * because the pack uses both: `prank.pull_my_finger` lists `cue.cartoon_fart` in `audioCueIds` *and* in
 * `effectSteps`, and `prank.fire_alarm` spreads three sounds across the two fields, overlapping on
 * `cue.fire_bell_loop`.
 *
 * `effectSteps` comes first because it is the authored beat sequence of the stage this event *is*; the
 * `audioCueIds` entries it does not already contain follow, since that field is 04:65's inventory of the prank's
 * sounds and the effect beat is the only one the executor publishes. Entries are deduplicated by id — this
 * packet's exit gate is *exactly one* `playCue` for `cue.cartoon_fart`, so a naive concat would ring every
 * overlapping id twice.
 *
 * Non-`cue.` entries are skipped rather than reported: `vfx.*` steps are the sibling VFX mapper's business, and
 * a bare verb label in the same array has no audio meaning to give here.
 */
export function prankEffectCueIds(definition: PrankDefinition | undefined): string[] {
  if (definition === undefined) return [];
  const ordered: string[] = [];
  const seen = new Set<string>();
  for (const step of [...definition.effectSteps, ...definition.audioCueIds]) {
    if (!step.startsWith("cue.") || seen.has(step)) continue;
    seen.add(step);
    ordered.push(step);
  }
  return ordered;
}

/**
 * The `prank.effect` → {@link PrankCuePlay} mapping.
 *
 * A cue with no record still plays: D-753 made the id the address, so the record supplies mix intent (the strip)
 * and not existence, and muting a prank because a record went missing would replace D-752's *logged* silence with
 * a silent one. The report line is what keeps the content gap on the record.
 *
 * An unregistered prank is reported because it means a prank fired that this build never registered — the
 * executor is the only publisher, so that is a fault worth one line, and it is the same wording the VFX mapper
 * uses for the same fact.
 */
export function prankEffectAudioCues(
  definition: PrankDefinition | undefined,
  prankId: string,
  cues: ReadonlyMap<string, CueRecord>,
  report?: (message: string) => void,
): PrankCuePlay[] {
  if (definition === undefined) {
    report?.(`prank-audio: ${prankId} is not registered — no effect sound to play`);
    return [];
  }
  return prankEffectCueIds(definition).map((step) => {
    const record = cues.get(step);
    if (record === undefined) {
      report?.(`prank-audio: ${step} has no cue record — played as authored, on the default strip`);
      return { cueId: step as AudioCueId };
    }
    return {
      cueId: record.assetId as AudioCueId,
      ...(record.bus === null ? {} : { bus: record.bus }),
      // PRNK-003: the sustain flag travels with the cue so the dispatcher can offer it before playing.
      ...(record.loop === true ? { loop: true } : {}),
    };
  });
}

/**
 * The `prank.reacted` → {@link PrankBarkPlay} mapping.
 *
 * The payload's `reaction` is already the bark id: the executor emits one `prank.reacted` per `npcReactionIds`
 * entry and passes the entry through verbatim (`executor.ts:267`). A `reaction` that is not a `bark.` id is a pack
 * label rather than a line — 04's reactSteps examples include plain verbs — so it is reported and skipped instead
 * of being asked of the adapter as a filename.
 *
 * The speaker is the NPC who actually reacted, `payload.npcId`, which is why this reads the event rather than the
 * record: `npcReactionIds` is a per-*prank* list (CCR-2 in `docs/packets/PRNK-001.md` — per-NPC reactions are not
 * expressible in v0.3's grammar), so a record's authored `speaker` is a stand-in for whoever the prank happened to
 * catch. The record's speaker is the fallback for the one case where the event has no throat to offer, and
 * `playBark` cannot be called without one — `CharacterId` is a required parameter
 * (`packages/shared/src/audio.ts:48`), and inventing a character to fill it would be inventing content.
 */
export function prankReactionBark(
  payload: { readonly npcId: string; readonly reaction: string },
  barks: ReadonlyMap<string, BarkRecord>,
  report?: (message: string) => void,
): PrankBarkPlay | null {
  const reaction = payload.reaction;
  if (!reaction.startsWith("bark.")) {
    report?.(`prank-audio: ${reaction === "" ? "<empty>" : reaction} is not a bark.* id — nothing to say`);
    return null;
  }
  const record = barks.get(reaction);
  if (record === undefined) {
    report?.(`prank-audio: ${reaction} has no bark record — played as authored, with no line of copy`);
  }
  const speaker = characterIdOf(payload.npcId) ?? record?.speaker ?? null;
  if (speaker === null) {
    report?.(`prank-audio: ${reaction} has no char.* speaker to say it — the line is not played`);
    return null;
  }
  return { barkId: (record?.assetId ?? reaction) as BarkId, speaker };
}

/**
 * Subscribes the audio dispatcher to the executor's beats and returns its disposer.
 *
 * Each play call is caught in place, and that is not belt-and-braces: `GameEventBus.emit` does catch a throwing
 * listener and carry on with the next one (`packages/game-core/src/core/event-bus.ts:91-102`), but the throw
 * unwinds *this* listener — so the first cue an adapter refuses (a graph past `dispose()`, a `dispose()` racing a
 * prank's last beat) would otherwise cost the rest of the same prank's cues, and the bus's own report cannot name
 * which cue or which prank. Same for the react handler: a line that could not be said is one report line, never a
 * re-throw. (D-752 already guarantees a real `AudioAdapter` never throws for a missing asset.)
 *
 * `main.ts` re-boots on hot reload, so the disposer has to be the caller's — a listener left behind would play the
 * dead mount's audio into whichever composition is live next.
 */
export function subscribePrankAudio(options: PrankAudioWiringOptions): () => void {
  const report = options.report ?? (() => {});
  const cues = indexCueRecords(options.cues ?? [], report);
  const barks = indexBarkRecords(options.barks ?? [], report);

  const attempt = (what: string, play: () => void): void => {
    try {
      play();
    } catch (cause) {
      report(`prank-audio: ${what} — ${cause instanceof Error ? cause.message : String(cause)}`);
    }
  };

  const offEffect = options.bus.on("prank.effect", (payload) => {
    const definition = options.definitions.definition(payload.prankId);
    for (const cue of prankEffectAudioCues(definition, String(payload.prankId), cues, report)) {
      // PRNK-003: a cue the pack authors as a sustain is offered to the host before it is played, so the fire
      // alarm's bell does not sound twice at `t = 0` — once held by the alarm wiring, once as this one-shot. A
      // declined offer (no host, or one that does not own this cue) is today's behaviour, plus one line naming
      // the gap: CR-5-4's plan-while-open says the bell plays one-shot, and it should say so out loud.
      if (cue.loop === true) {
        // The offer is caught like the plays are. A host that throws — an alarm wiring mid-`dispose()`, an adapter
        // whose graph went away under it — must not unwind this listener and cost the rest of the prank's cues, and
        // a host that could not take the bell still leaves the bell to be played, so the throw is reported and the
        // one-shot below is what answers.
        let taken = false;
        try {
          taken = options.takeLoopingCue?.(cue) === true;
        } catch (cause) {
          report(
            `prank-audio: the looping host threw taking ${cue.cueId} — ` +
              `${cause instanceof Error ? cause.message : String(cause)}`,
          );
        }
        if (taken) continue;
        report(`prank-audio: ${cue.cueId} is authored to loop and nothing sustained it — played once`);
      }
      attempt(`could not play ${cue.cueId} for ${String(payload.prankId)}`, () =>
        options.audio.playCue(cue.cueId, cue.bus === undefined ? {} : { bus: cue.bus }),
      );
    }
  });

  const offReacted = options.bus.on("prank.reacted", (payload) => {
    const bark = prankReactionBark(payload, barks, report);
    if (bark === null) return;
    attempt(`could not play ${bark.barkId} for ${String(payload.prankId)}`, () =>
      options.audio.playBark(bark.barkId, bark.speaker),
    );
  });

  return (): void => {
    offEffect();
    offReacted();
  };
}

/** The record's id when it is a string in the expected namespace, or null — with one report line either way. */
const idOf = (
  record: Record<string, unknown>,
  prefix: string,
  report?: (message: string) => void,
): string | null => {
  if (typeof record.id !== "string" || record.id === "") {
    report?.(`prank-audio: a ${prefix}* record with no id is ignored`);
    return null;
  }
  if (!record.id.startsWith(prefix)) {
    report?.(`prank-audio: ${record.id} is not in the ${prefix}* namespace — ignored`);
    return null;
  }
  return record.id;
};

/** `assetId` when the record authors one — D-753's rule is that it equals the id, and the record wins if not. */
const assetIdOf = (record: Record<string, unknown>, id: string): string =>
  typeof record.assetId === "string" && record.assetId !== "" ? record.assetId : id;

/** A strip the mixer owns, or null for "not one of the seven". */
const busOf = (value: unknown): AudioBus | null =>
  typeof value === "string" && AUDIO_BUSES.includes(value) ? (value as AudioBus) : null;

/** A `char.*` id, or null — the same prefix test the content pack applies to a speaker. */
const characterIdOf = (value: unknown): CharacterId | null =>
  typeof value === "string" && value.startsWith("char.") ? (value as CharacterId) : null;


