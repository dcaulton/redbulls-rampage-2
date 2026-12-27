/**
 * The bark director (BARK-002, D-763 / ALIVE-11).
 *
 * Canon — `docs/ws5/00_decisions.md` **D-763** ("Barks are triggered by events the tree already has; no
 * shared event is added") and `docs/ws5/01_sequence.md:206-226`'s order-8 exit gate. D-763's trigger table
 * is this file's whole surface, verbatim:
 *
 * | Trigger        | Source                                                        | Bark                     |
 * |----------------|---------------------------------------------------------------|----------------------------|
 * | prank reaction | `prank.effect` position matched against nearby crowd members  | `bark.student_panic`     |
 * | contact        | `CRWD-003`'s bump port (D-762)                                | `bark.student_apologize` |
 * | debug          | a key bound in dev only, naming a speaker and a bark id       | whatever the table says  |
 *
 * **No new shared event.** `audio.bark` exists (`packages/shared/src/events.ts:92`) and the crowd bump is a
 * port, not a channel — D-763 refuses `crowd.bumped` and `packages/shared/**` is Architecture-owned. So the
 * director is *constructed* with its sources: the composition root subscribes it to `prank.effect` (its one
 * bus listener) and feeds bumps through {@link BarkDirector.onCrowdBump}, which is the
 * `CrowdSystem.onBump` handle CRWD-003 deliberately left unwired for exactly this packet (D8's comment at
 * boot's crowd block).
 *
 * **One trigger, one call.** Each source resolves through the raw bark records and calls
 * `IAudio.playBark` *exactly once* with a speaker. A bump is already once-per-contact-episode (the crowd
 * system's bookkeeping), and a `prank.effect` is one beat per effect stage, so the "exactly one" gate is
 * satisfied by calling at most once per event — no de-dupe window, no cooldown invented here.
 *
 * **The throat is the event's, not the record's.** `bark.student_apologize` authors
 * `char.generic_student` because a record can only author one throat, and the bump named a *specific*
 * student; same rule BARK-001's dispatcher learned from `npcReactionIds` (`prankReactionBark` in
 * `apps/web/src/prank-audio-wiring.ts`): the member who was actually hit speaks, the record's `speaker` is
 * the fallback when the trigger has no throat to offer (the debug key), and `playBark` is never called
 * without one — inventing a character to fill the parameter would be inventing content. Crowd entity ids
 * are not `char.*` ids, and that is the *exit gate's* wording ("with the member's id"), so the cast in
 * {@link speak} is the gate, not an oversight.
 *
 * **The record supplies the address, not existence.** D-753 made a bark's id its audio id, so a trigger
 * whose record went missing is played as authored with one report line — the same rule that keeps
 * `prankReactionBark` audible against a broken pack. A missing *recording* is `@rbr2/audio`'s D-752 logged
 * silence and never reaches this file; a *throwing* `playBark` is caught in place (D-752 says a real
 * adapter never throws, and `subscribePrankAudio`'s comment on the same guard applies verbatim: the bus
 * would carry on with the next listener while the rest of *this* trigger's work unwound).
 *
 * Deliberately absent: **no `tick()`** (a bark is caused by an event, not by time — the music director
 * says the same of its ducks); **no ducking** (AUD-002's `MusicDirector` already ducks the beds on
 * `prank.effect`/`prank.reacted`; a per-bark duck is AUD-002's N-7 conversation, not this row's); **no
 * positional panning** (BARK-001's open question still stands — nothing moves the `AudioContext` listener
 * yet); and **no proximity radius authored in content** — the 4 m is D-763's exit gate's number, held here
 * beside the table that names it.
 */

import type { BarkId, CharacterId, GameEventListener, IAudio, Unsubscribe, Vector3 } from "@rbr2/shared";
import type { CrowdBump } from "../crowd/crowd-system";

/**
 * D-763's trigger table, verbatim. The keys name the sources; the values are the bark record ids the
 * sources resolve through. `bark.student_apologize` is the record BARK-002 adds
 * (`packages/content/json/barks/contact_reactions.json`); `bark.student_panic` shipped with BARK-001 and is
 * already the id both shipped pranks name in `reactSteps` / `npcReactionIds`.
 */
export const BARK_TRIGGER_TABLE = Object.freeze({
  /** `CRWD-003`'s bump port (D-762's "one port") — the student Roger walked into apologises. */
  bump: "bark.student_apologize",
  /** A prank's effect beat, heard by the nearest crowd member inside {@link BARK_REACTION_RADIUS_METRES}. */
  prank_reaction: "bark.student_panic",
} as const);

/** Which of D-763's three sources put a bark on the wire. The debug key is the third, and names its own id. */
export type BarkTriggerName = keyof typeof BARK_TRIGGER_TABLE | "debug";

/**
 * How close a crowd member must stand to a `prank.effect` position to be the one that reacts — **the exit
 * gate's "inside 4 m"** (`docs/ws5/01_sequence.md:223`). Ground-plane distance, like every other reach
 * number in this wave (CRWD-003's pair test answers on the ground axes). The boundary is inclusive:
 * exactly 4 m is "inside 4 m", matching AUTH-003's inclusive cone boundary — a gate that reads "inside" and
 * rejects the exact number is off-by-one review bait.
 */
export const BARK_REACTION_RADIUS_METRES = 4;

/** One crowd member as the director sees it: an id to put the line in, and a ground point to measure from. */
export interface BarkSpeakerCandidate {
  /** The member's entity id — the throat a bump or a reaction is answered with. */
  readonly speakerId: string;
  /** Where the member stands — the *drawn* ground point (`lanePosition`), not its authored route point. */
  readonly position: Vector3;
}

/** The bus, narrowed to the one subscription this file makes — the music director's port shape. */
export interface BarkDirectorBusPort {
  on(name: "prank.effect", listener: GameEventListener<"prank.effect">): Unsubscribe;
}

export interface BarkDirectorOptions {
  /** The game bus. One subscription (`prank.effect`), released by {@link BarkDirector.dispose}. */
  readonly bus: BarkDirectorBusPort;
  /** The audio port. Only `playBark` is used; unlock, buses and mix controls stay the composition root's. */
  readonly audio: Pick<IAudio, "playBark">;
  /** The `bark.*` records — `SHIPPED_BARKS` in the shipped build, a small fake pack in a test. */
  readonly barks?: readonly Record<string, unknown>[];
  /**
   * Who the crowd is *right now* — read at event time, never cached. The composition root wires this to
   * `crowd.snapshot().members`; a director with no provider hears no reactions (bumps and the debug key
   * still speak, because neither had to look anybody up).
   */
  readonly members?: () => readonly BarkSpeakerCandidate[];
  /** Where every problem goes. Absent means silence, same as `subscribePrankAudio`'s rule. */
  readonly report?: (message: string) => void;
}

/** One bark the director actually asked the adapter for — what the overlay's `barks:` segment renders. */
export interface BarkCall {
  readonly barkId: string;
  readonly speaker: string;
  readonly trigger: BarkTriggerName;
}

/** The director's own counters. `calls` counts asks, not sounds: D-752 silence still counts as an ask. */
export interface BarkDirectorStats {
  readonly calls: number;
  readonly last: BarkCall | null;
}

/** A shipped bark the debug key may name, as its record authors it. */
export interface ShippedBark {
  readonly id: string;
  readonly assetId: string;
  readonly speaker: CharacterId | null;
}

export interface BarkDirector {
  /**
   * D-762's bump port — wire it straight to `CrowdSystem.onBump`. Once per contact episode is the crowd
   * system's promise; once per bump *is* this file's.
   */
  onCrowdBump(bump: CrowdBump): void;
  /**
   * The debug trigger: play `barkId` with `speaker` (or the record's authored speaker when none is given).
   * Returns whether the adapter was asked. Binding a key to this is the composition root's job, and the
   * bind exists only under `import.meta.env.DEV` — the director itself is mode-blind, so the inert
   * production is proven at the bind, which is where production builds erase it.
   */
  debugBark(barkId: string, speaker?: string): boolean;
  /** The indexed records, in pack order — the debug key's table. The caller filters null throats or reports. */
  shippedBarks(): readonly ShippedBark[];
  stats(): BarkDirectorStats;
  /** Release the `prank.effect` subscription. Idempotent, and never throws. */
  dispose(): void;
}

/** A bark record reduced to what this file reads. `speaker` is null when the record omitted or misspelled one. */
interface DirectorBarkRecord {
  readonly id: string;
  /** D-753's address: `assetId` when the record authors one, else the record's own id. */
  readonly assetId: string;
  readonly speaker: CharacterId | null;
}

/**
 * Index the bark records by id.
 *
 * Mirrors `indexBarkRecords` in `apps/web/src/prank-audio-wiring.ts` rather than importing it: that module
 * lives in the app, and the dependency between packages runs the other way (`packages/game-core` may not
 * import from `apps/**`). Two small indexes with the same three tolerances (bad id → one line and dropped;
 * duplicate → first wins; bad speaker → null plus a line) beat an early cross-package extraction;
 * **DEV-1** in `docs/packets/BARK-002.md` files the consolidation.
 */
function indexBarks(
  records: readonly Record<string, unknown>[],
  report: (message: string) => void,
): ReadonlyMap<string, DirectorBarkRecord> {
  const index = new Map<string, DirectorBarkRecord>();
  for (const record of records) {
    if (typeof record.id !== "string" || record.id === "") {
      report("bark-director: a bark record with no id is ignored");
      continue;
    }
    if (!record.id.startsWith("bark.")) {
      report(`bark-director: ${record.id} is not in the bark.* namespace — ignored`);
      continue;
    }
    if (index.has(record.id)) {
      report(`bark-director: two bark records for ${record.id} — the first one is the one that speaks`);
      continue;
    }
    let speaker: CharacterId | null = null;
    if (typeof record.speaker === "string" && record.speaker.startsWith("char.")) {
      speaker = record.speaker as CharacterId;
    } else if (record.speaker !== undefined) {
      report(
        `bark-director: ${record.id} names speaker ${String(record.speaker)}, which is not a char.* id — ` +
          "the triggering member's own id is used instead",
      );
    }
    index.set(record.id, {
      id: record.id,
      assetId:
        typeof record.assetId === "string" && record.assetId !== "" ? record.assetId : record.id,
      speaker,
    });
  }
  return index;
}

/**
 * Build the director. Nothing subscribes or plays until a trigger fires; the single side effect at
 * construction is the `prank.effect` subscription, and {@link BarkDirector.dispose} releases it.
 */
export function createBarkDirector(options: BarkDirectorOptions): BarkDirector {
  const report = options.report ?? (() => {});
  const records = indexBarks(options.barks ?? [], report);

  let calls = 0;
  let last: BarkCall | null = null;
  let disposed = false;

  /** The member of the moment: nearest to `position` on the ground plane, within the reaction radius. */
  function nearestMember(position: Vector3): BarkSpeakerCandidate | null {
    if (options.members === undefined || !Number.isFinite(position.x) || !Number.isFinite(position.z)) {
      return null;
    }
    let best: BarkSpeakerCandidate | null = null;
    let bestGap = Number.POSITIVE_INFINITY;
    for (const member of options.members()) {
      if (
        member.speakerId === "" ||
        !Number.isFinite(member.position?.x) ||
        !Number.isFinite(member.position?.z)
      ) {
        continue;
      }
      const distance = Math.hypot(position.x - member.position.x, position.z - member.position.z);
      if (distance > BARK_REACTION_RADIUS_METRES) continue;
      // Strict `<` keeps the first candidate among equals: the provider's order (the crowd snapshot's) is
      // deterministic, so a prank equidistant between twins picks the same twin every run.
      if (distance < bestGap) {
        best = member;
        bestGap = distance;
      }
    }
    return best;
  }

  /**
   * Resolve one trigger into at most one `playBark`, exactly once.
   *
   * The speaker rule is D-763's exit gate in three branches: the event's throat (`speakerHint` — the bumped
   * member, the reacting member, or the debug key's naming) outranks the record's authored `speaker`; with
   * neither there is no line, because `playBark`'s `CharacterId` is required
   * (`packages/shared/src/audio.ts:48`) and inventing a throat is inventing content. The `char.*` cast on a
   * crowd id is the gate's "with the member's id" — the id *is* the speaker as far as this row is concerned.
   */
  function speak(barkId: string, trigger: BarkTriggerName, speakerHint?: string | null): boolean {
    const record = records.get(barkId);
    if (record === undefined) {
      report(`bark-director: ${barkId} has no bark record — played as authored, with no line of copy`);
    }
    const speaker = speakerHint !== undefined && speakerHint !== null && speakerHint !== ""
      ? speakerHint
      : (record?.speaker ?? null);
    if (speaker === null) {
      report(`bark-director: ${barkId} has no speaker to say it — the line is not played`);
      return false;
    }
    const asked = (record?.assetId ?? barkId) as BarkId;
    try {
      options.audio.playBark(asked, speaker as CharacterId);
    } catch (cause) {
      report(
        `bark-director: could not play ${asked} for ${speaker} — ` +
          `${cause instanceof Error ? cause.message : String(cause)}`,
      );
      return false;
    }
    calls += 1;
    last = { barkId: asked, speaker, trigger };
    return true;
  }

  const offEffect = options.bus.on("prank.effect", (payload) => {
    const nearest = nearestMember(payload.position);
    if (nearest === null) return;
    speak(BARK_TRIGGER_TABLE.prank_reaction, "prank_reaction", nearest.speakerId);
  });

  return {
    onCrowdBump(bump: CrowdBump): void {
      speak(BARK_TRIGGER_TABLE.bump, "bump", bump.memberId);
    },

    debugBark(barkId: string, speaker?: string): boolean {
      return speak(barkId, "debug", speaker ?? null);
    },

    shippedBarks(): readonly ShippedBark[] {
      return [...records.values()].map((record) => ({
        id: record.id,
        assetId: record.assetId,
        speaker: record.speaker,
      }));
    },

    stats(): BarkDirectorStats {
      return { calls, last };
    },

    dispose(): void {
      if (disposed) return;
      disposed = true;
      offEffect();
    },
  };
}


