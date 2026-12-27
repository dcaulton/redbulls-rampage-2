/**
 * The tempo/root table D-760 asks for (`docs/ws5/00_decisions.md:63-75`): ninety-two, D minor, four-four, four bars
 * to a phrase, and the notes each bar plays.
 *
 * This file is **data and pure functions only** — no node is created, no clock is read, no `Math.random` is called.
 * That is not tidiness: it is what makes "the score" answerable from a unit test (`tables.test.ts` asserts the shape
 * of the music), and it is why the pump in `scheduler.ts` can be tested by handing it a bar number instead of waiting
 * two and a half seconds for one.
 *
 * Two decisions worth having in writing:
 *
 *   - **The key does not modulate.** Each bar of the loop starts its phrase on a different *degree* of D natural
 *     minor (`barDegrees`), which is what keeps four bars from being one bar, and it means the `key Dm` the boot line
 *     and the debug line report stays true for the whole loop. A later packet that wants a real chord change adds a
 *     table, not a code path.
 *   - **Notes are written in steps, played in beats.** A pattern entry's position is a sixteenth-note index, and the
 *     conversion to seconds happens in one place (`scheduler.ts`), so retuning the tempo retunes everything.
 */

import {
  MUSIC_BARS_PER_LOOP,
  MUSIC_BEATS_PER_BAR,
  MUSIC_DEFAULT_KEY_LABEL,
  MUSIC_DEFAULT_KEY_NAME,
  MUSIC_DEFAULT_TEMPO_BPM,
  MUSIC_NOTE_RANGE,
  type MusicBar,
  type MusicNote,
  type MusicVoiceKind,
  type TempoTable,
} from "./types";

/** Sixteenth notes per beat. Every pattern position below is in these. */
export const MUSIC_STEPS_PER_BEAT = 4;

/** Natural minor — the tonality 06:167 gives the night ("D minor, mid-tempo, ~92 BPM"). */
export const NATURAL_MINOR_SEMITONES: readonly number[] = [0, 2, 3, 5, 7, 8, 10];

/** D3. Low enough that the lead sits above it and the bass, an octave down, is still inside {@link MUSIC_NOTE_RANGE}. */
export const D_MINOR_ROOT_MIDI = 50;

/** The degrees each bar of the loop starts its phrase on: statement, statement, answer, turn. */
export const SCORE_BAR_DEGREES: readonly number[] = [0, 0, 5, 3];

/** The score, at the tempo and key the boot line reports. */
export const SCORE_TABLE: TempoTable = {
  tempoBpm: MUSIC_DEFAULT_TEMPO_BPM,
  keyLabel: MUSIC_DEFAULT_KEY_LABEL,
  keyName: MUSIC_DEFAULT_KEY_NAME,
  beatsPerBar: MUSIC_BEATS_PER_BAR,
  barsPerLoop: MUSIC_BARS_PER_LOOP,
  rootMidi: D_MINOR_ROOT_MIDI,
  scaleSemitones: NATURAL_MINOR_SEMITONES,
  barDegrees: SCORE_BAR_DEGREES,
};

/** The same table at another tempo — the only variation `MusicBedStartOptions` needs today. */
export function withTempo(table: TempoTable, tempoBpm: number): TempoTable {
  if (!Number.isFinite(tempoBpm) || tempoBpm <= 0) {
    return table;
  }
  return { ...table, tempoBpm };
}

/** Seconds in one beat. `60 / 92` ≈ 0.652 for the defaults. */
export function secondsPerBeat(tempoBpm: number): number {
  if (!Number.isFinite(tempoBpm) || tempoBpm <= 0) {
    return 60 / MUSIC_DEFAULT_TEMPO_BPM;
  }
  return 60 / tempoBpm;
}

/** Seconds in one bar — the window the pump will not schedule past. `60 / 92 * 4` ≈ 2.609. */
export function secondsPerBar(table: TempoTable): number {
  return secondsPerBeat(table.tempoBpm) * table.beatsPerBar;
}

/**
 * A scale degree as a MIDI number, with any whole number of octaves added. Degrees wrap past the seven notes of the
 * scale into the next octave (degree 7 is the octave), which is how a table can write `7` and mean "the root, up".
 */
export function midiForDegree(table: TempoTable, degree: number, octaves = 0): number {
  const count = table.scaleSemitones.length;
  const whole = Math.floor(degree / count);
  const index = ((degree % count) + count) % count;
  const raw = table.rootMidi + whole * 12 + (table.scaleSemitones[index] ?? 0) + octaves * 12;
  // Fold, rather than let a table reach past the range: a note two octaves up is a different sound, and a note below
  // 36 is felt rather than heard. Tables are checked against this by musicBarStats().
  if (raw < MUSIC_NOTE_RANGE.low) {
    return raw + 12 * Math.ceil((MUSIC_NOTE_RANGE.low - raw) / 12);
  }
  if (raw > MUSIC_NOTE_RANGE.high) {
    return raw - 12 * Math.ceil((raw - MUSIC_NOTE_RANGE.high) / 12);
  }
  return raw;
}

/** A111 at MIDI 69 — the one place the score converts pitch into hertz. */
export function midiToFrequencyHz(midi: number): number {
  return 440 * Math.pow(2, (midi - 69) / 12);
}

/** One position in a bar: when it starts, which degree above the bar's degree, how long, how loud. */
interface StepPattern {
  readonly startStep: number;
  readonly degree: number;
  readonly durationSteps: number;
  readonly gain: number;
}

const step = (startStep: number, degree: number, durationSteps: number, gain = 1): StepPattern => ({
  startStep,
  degree,
  durationSteps,
  gain,
});

/**
 * The four-bar phrase. Bar 1 states the figure on the root, bar 2 repeats it, bar 3 answers from the degree the loop
 * rotates to, bar 4 turns back. Written as steps so it reads like a bar of music.
 */
export const SCORE_LEAD_PATTERNS: readonly (readonly StepPattern[])[] = [
  [step(0, 0, 2), step(2, 2, 2), step(4, 4, 2), step(6, 2, 2), step(8, 0, 2), step(10, 4, 2), step(12, 5, 2), step(14, 4, 2)],
  [step(0, 0, 3), step(3, 2, 1), step(6, 4, 2), step(8, 3, 3), step(11, 5, 1), step(14, 4, 2)],
  [step(0, 7, 8, 0.85), step(8, 4, 4, 0.8), step(12, 2, 4, 0.75)],
  [step(0, 4, 2), step(2, 5, 2), step(4, 7, 4, 0.9), step(8, 4, 2), step(10, 2, 2), step(12, 0, 4, 0.9)],
];

/** Two half-notes on the bar's degree, an octave below the lead — the pulse the bed sits on. */
export const SCORE_BASS_PATTERN: readonly StepPattern[] = [step(0, 0, 8, 0.95), step(8, 0, 8, 0.8)];

/** A sustained triad under the phrase: root, third, fifth of the bar's degree, at a level below the lead. */
export const SCORE_PAD_DEGREES: readonly number[] = [0, 2, 4];

/** The level the pad sits at — present, never competing with the lead or a bark. */
export const SCORE_PAD_GAIN = 0.22;

/**
 * The notes of one bar, in beats. `barIndex` runs forever — the loop rotation (`% barsPerLoop`) and the bar's degree
 * are resolved here, so `scheduler.ts` never has to know the phrase is four bars long.
 */
export function barForLoop(table: TempoTable, barIndex: number): MusicBar {
  const degrees = table.barDegrees.length > 0 ? table.barDegrees : [0];
  const bar = Math.max(0, Math.trunc(barIndex));
  const barDegree = degrees[bar % degrees.length] ?? 0;
  const pattern = SCORE_LEAD_PATTERNS[bar % SCORE_LEAD_PATTERNS.length] ?? [];
  const beats = table.beatsPerBar;
  const notes: MusicNote[] = [];

  const push = (kind: MusicVoiceKind, degree: number, octaves: number, entry: StepPattern): void => {
    const startBeats = entry.startStep / MUSIC_STEPS_PER_BEAT;
    if (startBeats >= beats) {
      // A pattern that overruns the bar is a table bug, and the safe answer is to drop the note, not to schedule it
      // into the next bar where it would collide with the next turn of the pump.
      return;
    }
    notes.push({
      kind,
      midi: midiForDegree(table, barDegree + degree, octaves),
      startBeats,
      durationBeats: Math.min(entry.durationSteps / MUSIC_STEPS_PER_BEAT, beats - startBeats),
      gain: entry.gain,
    });
  };

  for (const entry of pattern) {
    push("lead", entry.degree, 1, entry);
  }
  for (const entry of SCORE_BASS_PATTERN) {
    push("bass", entry.degree, -1, entry);
  }
  for (const degree of SCORE_PAD_DEGREES) {
    notes.push({
      kind: "pad",
      midi: midiForDegree(table, barDegree + degree, 0),
      startBeats: 0,
      durationBeats: beats,
      gain: SCORE_PAD_GAIN,
    });
  }

  return { bar, notes };
}

/**
 * What the tables contain, in the shape a test and a debug line can read. Lives next to the tables for the reason
 * `audio-buses.ts:117` gives for its own stats function: if it lived in the test, it would only be restating them.
 */
export interface MusicTableStats {
  readonly bars: number;
  readonly beatsPerBar: number;
  readonly stepsPerBeat: number;
  readonly patterns: number;
  readonly notesPerBar: readonly [number, number];
  readonly kinds: readonly MusicVoiceKind[];
  readonly midiRange: readonly [number, number];
  readonly degreeRange: readonly [number, number];
}

export function musicBarStats(table: TempoTable = SCORE_TABLE): MusicTableStats {
  const kinds = new Set<MusicVoiceKind>();
  let midiLow = Number.POSITIVE_INFINITY;
  let midiHigh = Number.NEGATIVE_INFINITY;
  let minNotes = Number.POSITIVE_INFINITY;
  let maxNotes = 0;
  for (let bar = 0; bar < table.barsPerLoop; bar += 1) {
    const generated = barForLoop(table, bar);
    minNotes = Math.min(minNotes, generated.notes.length);
    maxNotes = Math.max(maxNotes, generated.notes.length);
    for (const note of generated.notes) {
      kinds.add(note.kind);
      midiLow = Math.min(midiLow, note.midi);
      midiHigh = Math.max(midiHigh, note.midi);
    }
  }
  const degrees = table.barDegrees;
  return {
    bars: table.barsPerLoop,
    beatsPerBar: table.beatsPerBar,
    stepsPerBeat: MUSIC_STEPS_PER_BEAT,
    patterns: SCORE_LEAD_PATTERNS.length,
    notesPerBar: [minNotes === Number.POSITIVE_INFINITY ? 0 : minNotes, maxNotes],
    kinds: [...kinds].sort(),
    midiRange: [
      midiLow === Number.POSITIVE_INFINITY ? 0 : midiLow,
      midiHigh === Number.NEGATIVE_INFINITY ? 0 : midiHigh,
    ],
    degreeRange: degrees.length > 0 ? [Math.min(...degrees), Math.max(...degrees)] : [0, 0],
  };
}

