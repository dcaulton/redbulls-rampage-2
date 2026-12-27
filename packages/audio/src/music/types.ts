/**
 * The vocabulary of the generated score (AUD-002, D-760).
 *
 * D-760 is the reason this directory exists: the soundtrack and the hallway ambience are synthesised at runtime from
 * a tempo/root table, on the 48 kHz graph AUD-001 built, into the `music` and `ambience` buses. No asset byte, no
 * licence, no `assets/audio` row, and `pnpm assets:validate` is never touched — so nothing in here names a file, a
 * `ContentId`, or a fetch.
 *
 * Two shapes are worth reading before the code:
 *
 *   - **{@link MusicNote} is data, in beats.** A note is not a node. The tables produce notes, `voices.ts` turns one
 *     into an oscillator at a moment in the context clock, and the pump in `scheduler.ts` is the only thing that
 *     touches a clock. Keeping those three apart is what lets a test assert *what is scheduled, and when* without a
 *     browser.
 *   - **{@link AudioMusicStatus} is the way out.** `IAudio` is untouched — it has no music members, and this packet
 *     adds none to `@rbr2/shared` — so the shell reads the bed through `AudioAdapter.musicStatus()` and drives it
 *     through the adapter's additive methods. The debug line `music: playing (tempo 92, key Dm)` is built from these
 *     fields and nothing else.
 */

/** `docs/ws5/01_sequence.md:119` and 06:167: the tempo the boot line reports and the tables are written at. */
export const MUSIC_DEFAULT_TEMPO_BPM = 92;

/** The key label exactly as the debug line spells it; {@link MUSIC_DEFAULT_KEY_NAME} is the same fact in words. */
export const MUSIC_DEFAULT_KEY_LABEL = "Dm";

/** D minor — the tonality 06:167 gives the night, in the spelling a human would read. */
export const MUSIC_DEFAULT_KEY_NAME = "D natural minor";

/** Common time. One bar of the score is this many beats long. */
export const MUSIC_BEATS_PER_BAR = 4;

/** The phrase length. Everything the tables generate is a turn through this many bars, then it loops. */
export const MUSIC_BARS_PER_LOOP = 4;

/**
 * ALIVE-8 / `01_sequence.md:131`: the level the bed is pulled to while a cue plays. `0.25` is the number in the exit
 * gate, and it is 06:287's "duck, do not close" — a quarter of the level, not silence.
 */
export const MUSIC_DUCK_GAIN = 0.25;

/**
 * How long a duck holds after the thing that asked for it. `0.35` is a decision, not canon: short enough that one
 * bark leaves the bed back inside a beat and a half at 92 BPM, long enough that the duck reads as the cue having room
 * rather than a flutter. A `playCue` that has bytes holds for the cue's own length plus the tail instead
 * (`audio-adapter.ts`), so the only guess here is for cues that do not exist yet.
 */
export const MUSIC_DUCK_HOLD_SEC = 0.35;

/** The seconds the duck walks back over, so the level returns rather than snapping back. */
export const MUSIC_DUCK_RELEASE_SEC = 0.12;

/** The cap on a duck asked for by a cue length — a nine-second sting does not hold the bed down for nine seconds. */
export const MUSIC_DUCK_MAX_SEC = 1.5;

/**
 * The level a resting layer sits at: `1` of its own gain, because the *fader* is the bus and the balance is
 * `AUDIO_BUSES`' authored level, which `audio-buses.ts` owns (06:231). A duck multiplies this; it never replaces a bus.
 */
export const MUSIC_LAYER_REST_LEVEL = 1;

/** How long a note's gain takes to arrive, in seconds of the context clock. */
export const MUSIC_NOTE_ATTACK_SEC = 0.012;

/** How much of a note's length is release, so notes overlap slightly and the bed breathes. */
export const MUSIC_NOTE_RELEASE_FRACTION = 0.35;

/** How far ahead of the clock the pump will schedule. One bar, never more ({@link MUSIC_BARS_PER_BAR_LOOKAHEAD}). */
export const MUSIC_LOOKAHEAD_BARS = 1;

/** The MIDI range the tables are checked against, so nothing generated is subsonic or shrill. */
export const MUSIC_NOTE_RANGE = { low: 36, high: 84 } as const;

/** Who this layer is in the graph, and therefore which authored fader it sits behind. */
export type MusicLayerKind = "score" | "ambience";

/** The timbres the tables can ask for; each maps to one oscillator shape (or the noise bed) in `voices.ts`. */
export type MusicVoiceKind = "lead" | "bass" | "pad" | "drone" | "noise";

/**
 * One note, in **beats** — musical time, not seconds. `startBeats` is measured from the start of its bar, so a bar
 * can be generated without knowing the tempo or the clock. That separation is the whole reason the tables are testable.
 */
export interface MusicNote {
  readonly kind: MusicVoiceKind;
  /** MIDI note number; 60 is middle C. The tables stay inside {@link MUSIC_NOTE_RANGE}. */
  readonly midi: number;
  readonly startBeats: number;
  readonly durationBeats: number;
  /** A fraction of the layer's level, `0 … 1`. Defaults to 1. */
  readonly gain?: number;
  /** For a `noise` note: the band to sweep it through. Others ignore it — an oscillator has no filter to place. */
  readonly filterHz?: number;
}

/** A bar's worth of notes: the unit the pump schedules and the unit the tables are written in. */
export interface MusicBar {
  readonly bar: number;
  readonly notes: readonly MusicNote[];
}

/** The tempo/root table D-760 names — the facts a bar is generated from. */
export interface TempoTable {
  readonly tempoBpm: number;
  readonly keyLabel: string;
  readonly keyName: string;
  readonly beatsPerBar: number;
  readonly barsPerLoop: number;
  /** MIDI number of the key's root, in the register the lead plays in. */
  readonly rootMidi: number;
  /** Semitone offsets from the root — natural minor for the night (06:167). */
  readonly scaleSemitones: readonly number[];
  /** The degree each bar of the loop starts its phrase on, inside the same key, so `keyLabel` never drifts. */
  readonly barDegrees: readonly number[];
}

/** What one layer answers when asked how it is. */
export interface MusicLayerStatus {
  readonly kind: MusicLayerKind;
  readonly playing: boolean;
  /** The level the layer's own gain sits at right now — rest level, or ducked. */
  readonly level: number;
  readonly ducked: boolean;
  /** How far a duck pulls this layer down, as a fraction of its rest level (`0.25` for a default duck). */
  readonly duckGain: number;
  /** Voices scheduled and not yet known to have ended. */
  readonly voicesScheduled: number;
  /** Bars the pump has handed to the graph so far. */
  readonly barsScheduled: number;
}

/**
 * The fact `apps/web` renders and `MusicDirector` reads. Additive to `IAudio` — reached through
 * `AudioAdapter.musicStatus()`, never through the interface itself.
 */
export interface AudioMusicStatus {
  readonly scorePlaying: boolean;
  readonly ambiencePlaying: boolean;
  /** Either bed running; `music: playing` on the debug line means this. */
  readonly playing: boolean;
  readonly ducked: boolean;
  /** The level a duck is holding the bed at — `0.25` for a default request. */
  readonly duckGain: number;
  readonly tempoBpm: number;
  readonly keyLabel: string;
  readonly keyName: string;
  readonly beatsPerBar: number;
  readonly barsPerLoop: number;
  /** Seconds in one bar at this tempo — `60 / 92 * 4` ≈ 2.609 for the defaults. */
  readonly secondsPerBar: number;
  /** How many bars of the loop table have been turned through, so a test can watch the score advance. */
  readonly barsPlayed: number;
  /** Voices scheduled and not yet ended, across both layers. */
  readonly sourcesActive: number;
  /** Capabilities this host was missing — no oscillators, no filter, no ramps (`voices.ts`). */
  readonly fallbacks: Readonly<Record<string, number>>;
  /** Whether the context is running: before the first gesture there is nothing to schedule on. */
  readonly outputReady: boolean;
}

/** A request to pull the bed back. Both fields optional, so `duckMusic()` alone is the default duck. */
export interface MusicDuckRequest {
  /** The level to sit at while ducked, `0 … 1` of the layer's rest level. Default {@link MUSIC_DUCK_GAIN}. */
  readonly gain?: number;
  /** How long to hold before returning. Default {@link MUSIC_DUCK_HOLD_SEC}. */
  readonly holdSec?: number;
}

/** Where a bed starts musically. All optional — `startMusicBed()` alone is "the score, from the top". */
export interface MusicBedStartOptions {
  readonly tempoBpm?: number;
  /** Which turn of the table to open on, for a later packet that wants variation. Default 0. */
  readonly loopIndex?: number;
  /** A layer-level scalar for the whole bed, `0 … 1`, on top of the bus fader. Default {@link MUSIC_LAYER_REST_LEVEL}. */
  readonly level?: number;
}

/** `console`-shaped; injected so a test counts log lines. The music code never throws and never logs per frame. */
export interface MusicLogger {
  log(message: string, ...args: unknown[]): void;
  warn(message: string, ...args: unknown[]): void;
}