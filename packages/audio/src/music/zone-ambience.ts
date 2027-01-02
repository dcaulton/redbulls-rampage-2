/**
 * The zone bed, parameterised (AMB-001, D-904).
 *
 * AUD-002 built the hallway and named it (`music/ambience.ts`: a sub drone, a filtered noise swell, a rumble every
 * fourth bar, D-760's "no asset byte"). AMB-001's exit gate differs in one specific way: the bed has to belong to
 * **the active zone**, and `apps/web/src/boot-zone.ts` proves the active zone is not the hallway — D-769's order
 * resolves a first run to `zone.north_entrance`, the pack's `fresh_session` zone. A packet that simply started the
 * hallway bed would be playing a corridor under an arrival at the north doors.
 *
 * So the hallway is demoted from "the ambience" to "the hallway recipe", and the room a zone gets is chosen from the
 * zone record:
 *
 * ```text
 * "ambience:NAME" tag    (content's voice, and content needs no CR-8-3 to speak — see below)
 *   ?? corridor tag      (a hallway reads like a hallway)
 *     ?? entrance tag    (a threshold reads like a threshold)
 *       ?? outdoor tag   (the yard: wind, and the road through the wall)
 *         ?? the school default — the entrance, because that is where tonight's pack boots
 * ```
 *
 * **Why a tag and not a new record.** `docs/ws8/01_sequence.md:208` allows "a short generated or placeholder tone …
 * if named and documented" but forbids new content records without **CR-8-3**. `Zone.tags` is an existing shared
 * field (`packages/shared/src/contracts.ts:1084`), `apps/web` already reads tags for crowd and patrol grouping
 * (`boot.ts`'s `crowdBlockForActiveZone` / `patrolBlockForActiveZone`), and `packages/content/**` stays untouched:
 * the vocabulary lives in this file, the *facts* stay in the pack. `zone.schema.json` documents its tags as
 * free-form groupings, so `ambience:hallway` asks content for nothing — the day a designer wants a courtyard to
 * sound like a courtyard, they add that tag and this module is the only place that learns what it means.
 *
 * **What is not here.** No fetch, no `ContentId`, no file name, no `assets/audio` row — the same discipline as
 * `ambience.ts`, so `pnpm assets:validate` is never touched. No new synthesiser either: every layer is a
 * `MusicVoiceKind` the AUD-002 rig already plays (`drone`, `noise`), on the authored `ambience` fader (06:231),
 * through the same `MusicBed`, so ALIVE-8's duck holds every ambience layer down at once.
 */

import {
  AMBIENCE_BAR_DEGREES,
  AMBIENCE_BEATS_PER_BAR,
  AMBIENCE_DRONE_OCTAVES,
  AMBIENCE_ROOT_MIDI,
  PITCHLESS_NOTE_MIDI,
} from "./ambience";
import { MusicBed, type MusicBedOptions } from "./scheduler";
import { midiForDegree } from "./tables";
import {
  MUSIC_BARS_PER_LOOP,
  MUSIC_DEFAULT_KEY_LABEL,
  MUSIC_DEFAULT_KEY_NAME,
  MUSIC_DEFAULT_TEMPO_BPM,
  type MusicBar,
  type MusicLogger,
  type MusicNote,
  type MusicVoiceKind,
  type TempoTable,
} from "./types";
import { NOISE_FILTER_HZ, RUMBLE_FILTER_HZ } from "./voices";
import type { AudioContextLike, GainNodeLike } from "../webaudio-types";

/** The bed a school zone with nothing to say gets — and, on today's pack, the one boot actually reaches. */
export const ENTRANCE_AMBIENCE_RECIPE_ID = "entrance";

/** The corridor: AUD-002's room, reachable without editing the two lines that already prove it. */
export const HALLWAY_AMBIENCE_RECIPE_ID = "hallway";

/** The yard: outside, so no floor to resonate, and the road audible through the wall. */
export const OUTDOOR_AMBIENCE_RECIPE_ID = "outdoor";

/**
 * What the `ambience:` tag prefix is. A zone record says `"ambience:hallway"`; everything after the prefix is a
 * {@link ZONE_AMBIENCE_RECIPES} key, and an unknown key falls back rather than silencing the zone.
 */
export const AMBIENCE_TAG_PREFIX = "ambience:";

/** Zone tags that mean "this is a threshold", and therefore read as {@link ENTRANCE_AMBIENCE_RECIPE_ID}. */
export const ENTRANCE_ZONE_TAGS: readonly string[] = ["entrance", "doorway", "lobby"];

/** Zone tags that mean "this is a corridor", and therefore read as {@link HALLWAY_AMBIENCE_RECIPE_ID}. */
export const HALLWAY_ZONE_TAGS: readonly string[] = ["hallway", "corridor", "locker_bank"];

/** Zone tags that mean "this is outside", and therefore read as {@link OUTDOOR_AMBIENCE_RECIPE_ID}. */
export const OUTDOOR_ZONE_TAGS: readonly string[] = ["outdoor", "exterior", "yard", "street", "car_park"];

/** One voice of a room, in the units a recipe is readable in. */
export interface ZoneAmbienceLayer {
  /** Only the two timbres the rig knows make a room; `types.ts` owns the vocabulary. */
  readonly kind: Extract<MusicVoiceKind, "drone" | "noise">;
  /** A fraction of the layer's rest level — the same scale `ambience.ts` authors its three notes on. */
  readonly gain: number;
  /** For a `noise` layer: the band to sweep it through. Ignored by a drone, which has no filter to place. */
  readonly filterHz?: number;
  /** For a `drone` layer: octaves off the table root, so a yard can sit under a corridor without changing key. */
  readonly octaves?: number;
  /** Put this layer in every n-th bar rather than every bar — how a rumble or a passing car stays an event. */
  readonly everyBars?: number;
  /** Beats into the bar this layer arrives, so an event is not a downbeat. Default 0. */
  readonly startBeats?: number;
  /** Beats long. Default: the remainder of the bar. */
  readonly durationBeats?: number;
}

/** A room: the notes one bar of a zone's ambience is made of, plus the table they are played from. */
export interface ZoneAmbienceRecipe {
  /** Stable id — the `ambience:` tag's suffix, and what `ZoneAmbienceControls` reports back. */
  readonly id: string;
  /** A human phrase for the boot debug line: `"the north doors"`, not `"entrance"`. */
  readonly name: string;
  readonly beatsPerBar: number;
  readonly barDegrees: readonly number[];
  readonly rootMidi: number;
  readonly layers: readonly ZoneAmbienceLayer[];
}

/**
 * The north doors: the corridor's sub drone an octave lower and quieter (a threshold has a floor, but the doors are
 * open), a brighter mid swell, and the hallway's freight-car rumble replaced by a low, shorter gust — wind off a car
 * park with a road through the wall, which is what `north_entrance.json`'s own `ambience` string asks for.
 */
export const ENTRANCE_AMBIENCE: ZoneAmbienceRecipe = {
  id: ENTRANCE_AMBIENCE_RECIPE_ID,
  name: "the north doors",
  beatsPerBar: AMBIENCE_BEATS_PER_BAR,
  barDegrees: AMBIENCE_BAR_DEGREES,
  rootMidi: AMBIENCE_ROOT_MIDI,
  layers: [
    { kind: "drone", gain: 0.4, octaves: -2 },
    { kind: "noise", gain: 0.3, filterHz: 900 },
    { kind: "noise", gain: 0.55, filterHz: 150, everyBars: 4, startBeats: 8, durationBeats: 6 },
  ],
};

/**
 * The yard: no drone at all, because an open car park has nothing to resonate; a high wind band, and the traffic
 * swell under it arriving off the downbeat like something actually driving past.
 */
export const OUTDOOR_AMBIENCE: ZoneAmbienceRecipe = {
  id: OUTDOOR_AMBIENCE_RECIPE_ID,
  name: "the yard",
  beatsPerBar: AMBIENCE_BEATS_PER_BAR,
  barDegrees: AMBIENCE_BAR_DEGREES,
  rootMidi: AMBIENCE_ROOT_MIDI,
  layers: [
    { kind: "noise", gain: 0.26, filterHz: 1_400 },
    { kind: "noise", gain: 0.5, filterHz: 190, everyBars: 3, startBeats: 6, durationBeats: 10 },
  ],
};

/**
 * AUD-002's hallway, re-expressed as data. It stays in the file because the alternative — a hallway branch in the
 * adapter — is a second implementation of a bed that already exists; `zone-ambience.test.ts` asserts this recipe
 * generates note-for-note what `ambience.ts` generates, so "kept" is a test rather than a claim.
 */
export function hallwayBedRecipe(): ZoneAmbienceRecipe {
  return {
    id: HALLWAY_AMBIENCE_RECIPE_ID,
    name: "the north corridor",
    beatsPerBar: AMBIENCE_BEATS_PER_BAR,
    barDegrees: AMBIENCE_BAR_DEGREES,
    rootMidi: AMBIENCE_ROOT_MIDI,
    layers: [
      { kind: "drone", gain: 0.5, octaves: AMBIENCE_DRONE_OCTAVES },
      { kind: "noise", gain: 0.34, filterHz: NOISE_FILTER_HZ },
      { kind: "noise", gain: 0.75, filterHz: RUMBLE_FILTER_HZ, everyBars: 4, startBeats: 4, durationBeats: 8 },
    ],
  };
}

/** AUD-002's bed, built once: the tag fallback and the `ambience:` map share one object, so recipe identity holds. */
export const HALLWAY_AMBIENCE: ZoneAmbienceRecipe = hallwayBedRecipe();

/** Every recipe the `ambience:` vocabulary knows, by tag suffix. */
export const ZONE_AMBIENCE_RECIPES: Readonly<Record<string, ZoneAmbienceRecipe>> = {
  [ENTRANCE_AMBIENCE_RECIPE_ID]: ENTRANCE_AMBIENCE,
  [HALLWAY_AMBIENCE_RECIPE_ID]: HALLWAY_AMBIENCE,
  [OUTDOOR_AMBIENCE_RECIPE_ID]: OUTDOOR_AMBIENCE,
};

/**
 * The recipe a zone with nothing to say gets. This is the documented default the packet asks for: tonight's pack
 * boots indoors at a door, so an untagged zone sounds like a threshold, not like a corridor.
 */
export const SCHOOL_DEFAULT_AMBIENCE_RECIPE: ZoneAmbienceRecipe = ENTRANCE_AMBIENCE;

/** Case-insensitive membership of any of `tags` in a vocabulary, tolerating anything a JSON file can hold. */
function tagsInclude(tags: readonly unknown[], vocabulary: readonly string[]): boolean {
  return tags.some((tag) => {
    if (typeof tag !== "string") return false;
    const value = tag.trim().toLowerCase();
    return vocabulary.some((name) => name === value);
  });
}

/** The named recipe a tag list asks for by `ambience:NAME`, or `null` when it names none. */
function namedRecipe(tags: readonly unknown[]): ZoneAmbienceRecipe | null {
  for (const tag of tags) {
    if (typeof tag !== "string") continue;
    const value = tag.trim().toLowerCase();
    if (!value.startsWith(AMBIENCE_TAG_PREFIX) || value.length <= AMBIENCE_TAG_PREFIX.length) continue;
    const recipe = ZONE_AMBIENCE_RECIPES[value.slice(AMBIENCE_TAG_PREFIX.length)];
    // An unknown recipe is a designer's typo, not a broken build: the caller falls back and says which zone got it.
    if (recipe !== undefined) return recipe;
  }
  return null;
}

/**
 * The room a zone gets, from its tags alone — the table described at the top of this file. A missing or malformed
 * tag list is not an error, it is the school default: a zone must never be silent because a JSON field is odd.
 *
 * The fallback rungs run most-specific-room first for a reason visible only in the pack: `zone.hallway_north_1`
 * carries `hallway` *and* `locker_bank`, while `zone.north_entrance` carries `entrance` *and* `exterior`. Test the
 * corridor before the threshold and the threshold before the outdoors it opens onto, or every hallway in the game
 * sounds like a doorway and the doors sound like the yard.
 */
export function ambienceRecipeForZoneTags(tags: readonly unknown[] | undefined | null): ZoneAmbienceRecipe {
  const list: readonly unknown[] = Array.isArray(tags) ? tags : [];
  const named = namedRecipe(list);
  if (named !== null) return named;
  if (tagsInclude(list, HALLWAY_ZONE_TAGS)) return HALLWAY_AMBIENCE;
  if (tagsInclude(list, ENTRANCE_ZONE_TAGS)) return ENTRANCE_AMBIENCE;
  if (tagsInclude(list, OUTDOOR_ZONE_TAGS)) return OUTDOOR_AMBIENCE;
  return SCHOOL_DEFAULT_AMBIENCE_RECIPE;
}

/** The recipe's own tempo table: tonight's key and tempo, the room's slow bar, its own degree walk. */
export function zoneAmbienceTableFor(recipe: ZoneAmbienceRecipe): TempoTable {
  return {
    tempoBpm: MUSIC_DEFAULT_TEMPO_BPM,
    keyLabel: MUSIC_DEFAULT_KEY_LABEL,
    keyName: MUSIC_DEFAULT_KEY_NAME,
    beatsPerBar: recipe.beatsPerBar,
    barsPerLoop: MUSIC_BARS_PER_LOOP,
    rootMidi: recipe.rootMidi,
    scaleSemitones: [0, 2, 3, 5, 7, 8, 10],
    barDegrees: recipe.barDegrees,
  };
}

/**
 * The notes of one bar of a room, in beats — the generic answer to `ambienceBarForLoop`.
 *
 * The clamps are the hallway's own (`startBeats` never past the bar, `durationBeats` never longer than it), which is
 * what lets the hallway recipe reproduce `ambience.ts` exactly rather than approximately. A note that would start
 * past the end of the bar is dropped rather than wrapped: a bar is a window, not a modulo.
 */
export function zoneAmbienceBarFor(
  recipe: ZoneAmbienceRecipe,
): (table: TempoTable, barIndex: number) => MusicBar {
  return (table, barIndex) => {
    const degrees = table.barDegrees.length > 0 ? table.barDegrees : [0];
    const bar = Math.max(0, Math.trunc(barIndex));
    const degree = degrees[bar % degrees.length] ?? 0;
    const beats = table.beatsPerBar;
    const notes: MusicNote[] = [];
    for (const layer of recipe.layers) {
      const every = Math.max(1, Math.trunc(layer.everyBars ?? 1));
      if ((bar + 1) % every !== 0) continue;
      const startBeats = layer.startBeats === undefined ? 0 : Math.min(layer.startBeats, beats - 1);
      const durationBeats =
        layer.durationBeats === undefined ? beats - startBeats : Math.min(layer.durationBeats, beats);
      notes.push({
        kind: layer.kind,
        midi: layer.kind === "drone" ? midiForDegree(table, degree, layer.octaves ?? 0) : PITCHLESS_NOTE_MIDI,
        startBeats,
        durationBeats,
        gain: layer.gain,
        ...(layer.filterHz === undefined ? {} : { filterHz: layer.filterHz }),
      });
    }
    return { bar, notes };
  };
}

/**
 * Build one zone's bed on the `ambience` fader. Inert until `start()` — the adapter's unlock gate — and built from
 * the same {@link MusicBed} as the score and the hallway, so a duck pulled by a prank holds it down with them.
 */
export function createZoneAmbienceBed(
  recipe: ZoneAmbienceRecipe,
  context: AudioContextLike,
  busNode: GainNodeLike,
  options: { readonly logger: MusicLogger; readonly onFallback?: MusicBedOptions["onFallback"] },
): MusicBed {
  return new MusicBed(context, busNode, {
    kind: "ambience",
    table: zoneAmbienceTableFor(recipe),
    barFor: zoneAmbienceBarFor(recipe),
    logger: options.logger,
    onFallback: options.onFallback,
  });
}

