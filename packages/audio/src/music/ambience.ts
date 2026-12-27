/**
 * The hallway, generated (AUD-002, D-760).
 *
 * This is the same machinery as the score — the same {@link MusicBed}, the same tables-of-beats, the same
 * `SynthRig` — pointed at a different table and a different bus. That is deliberate. A second implementation of
 * "bars in, duck out" would be a second set of duck arithmetic to get wrong, and ALIVE-8's duck has to hold for both
 * layers at once.
 *
 * What the room is made of, and why each piece is allowed:
 *
 *   - a **sub drone**, one pitch per bar, an octave under the score's root: the corridor's floor. 06:169 gives the
 *     ceiling ("deep synth bass pulsing every 2 seconds"), and the bus is 06:231's `ambience: 0.35`.
 *   - a **filtered noise swell** the length of a bar, looped out of a generated buffer — air and distance.
 *   - a **rumble** every fourth bar (06:173: "a freight car two yards away"), through a lower band than the swell.
 *
 * None of it fetches. There is no `ContentId`, no `assets/audio` row, and nothing in this file names a file, which is
 * how "no licensed audio, ever" (D-760) stays literally true rather than mostly true.
 */

import type { AudioContextLike, GainNodeLike } from "../webaudio-types";
import { MusicBed, type MusicBedOptions } from "./scheduler";
import { midiForDegree } from "./tables";
import {
  MUSIC_BARS_PER_LOOP,
  MUSIC_BEATS_PER_BAR,
  MUSIC_DEFAULT_KEY_LABEL,
  MUSIC_DEFAULT_KEY_NAME,
  MUSIC_DEFAULT_TEMPO_BPM,
  type MusicBar,
  type MusicLogger,
  type MusicNote,
  type TempoTable,
} from "./types";
import { NOISE_FILTER_HZ, RUMBLE_FILTER_HZ } from "./voices";

/**
 * One ambience bar is four score bars long (16 beats ≈ 10.4 s at 92 BPM). The room should breathe slower than the
 * phrase turns; if both changed together the corridor would sound like it was keeping time with the bass.
 */
export const AMBIENCE_BEATS_PER_BAR = MUSIC_BEATS_PER_BAR * 4;

/** D3 — the score's root, because there is one key tonight, and the room is in it. */
export const AMBIENCE_ROOT_MIDI = 50;

/** i – VI – VII – i: the drone moves, inside the same key, so `keyLabel` stays honest for the ambience too. */
export const AMBIENCE_BAR_DEGREES: readonly number[] = [0, 5, 6, 0];

/** The room's own tempo table: same tempo and key as the score, four slow bars to a turn. */
export const AMBIENCE_TABLE: TempoTable = {
  tempoBpm: MUSIC_DEFAULT_TEMPO_BPM,
  keyLabel: MUSIC_DEFAULT_KEY_LABEL,
  keyName: MUSIC_DEFAULT_KEY_NAME,
  beatsPerBar: AMBIENCE_BEATS_PER_BAR,
  barsPerLoop: MUSIC_BARS_PER_LOOP,
  rootMidi: AMBIENCE_ROOT_MIDI,
  scaleSemitones: [0, 2, 3, 5, 7, 8, 10],
  barDegrees: AMBIENCE_BAR_DEGREES,
};

/** The drone an octave under the score's root — `midiForDegree` folds it back inside the range, so it stays felt. */
export const AMBIENCE_DRONE_OCTAVES = -1;

/** A noise note has no pitch; the field is there because {@link MusicNote} is one shape for every voice. */
export const PITCHLESS_NOTE_MIDI = -1;

/** The drone is the loudest thing in the room, and still well under a bark. */
export const AMBIENCE_DRONE_GAIN = 0.5;

/** Room tone: present when nothing else is, and never a hiss on top of the score. */
export const AMBIENCE_SWELL_GAIN = 0.34;

/** One rumble every four bars (06:173), arriving mid-bar so it is not a downbeat. */
export const AMBIENCE_RUMBLE_EVERY_BARS = 4;
export const AMBIENCE_RUMBLE_GAIN = 0.75;
export const AMBIENCE_RUMBLE_START_BEATS = 4;
export const AMBIENCE_RUMBLE_DURATION_BEATS = 8;

/** The notes of one ambience bar, in beats — the ambience's answer to `barForLoop`. */
export function ambienceBarForLoop(table: TempoTable, barIndex: number): MusicBar {
  const degrees = table.barDegrees.length > 0 ? table.barDegrees : [0];
  const bar = Math.max(0, Math.trunc(barIndex));
  const degree = degrees[bar % degrees.length] ?? 0;
  const beats = table.beatsPerBar;
  const notes: MusicNote[] = [
    {
      kind: "drone",
      midi: midiForDegree(table, degree, AMBIENCE_DRONE_OCTAVES),
      startBeats: 0,
      durationBeats: beats,
      gain: AMBIENCE_DRONE_GAIN,
    },
    {
      kind: "noise",
      midi: PITCHLESS_NOTE_MIDI,
      startBeats: 0,
      durationBeats: beats,
      gain: AMBIENCE_SWELL_GAIN,
      filterHz: NOISE_FILTER_HZ,
    },
  ];
  if ((bar + 1) % Math.max(1, AMBIENCE_RUMBLE_EVERY_BARS) === 0) {
    notes.push({
      kind: "noise",
      midi: PITCHLESS_NOTE_MIDI,
      startBeats: Math.min(AMBIENCE_RUMBLE_START_BEATS, beats - 1),
      durationBeats: Math.min(AMBIENCE_RUMBLE_DURATION_BEATS, beats),
      gain: AMBIENCE_RUMBLE_GAIN,
      filterHz: RUMBLE_FILTER_HZ,
    });
  }
  return { bar, notes };
}

/** What the adapter calls to build the room. The bed is inert until `start()`, which is the adapter's unlock gate. */
export function createAmbienceBed(
  context: AudioContextLike,
  busNode: GainNodeLike,
  options: { readonly logger: MusicLogger; readonly onFallback?: MusicBedOptions["onFallback"] },
): MusicBed {
  return new MusicBed(context, busNode, {
    kind: "ambience",
    table: AMBIENCE_TABLE,
    barFor: ambienceBarForLoop,
    logger: options.logger,
    onFallback: options.onFallback,
  });
}
