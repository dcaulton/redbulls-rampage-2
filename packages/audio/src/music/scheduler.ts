/**
 * The music bed scheduler: turns the score table into oscillator notes on the WebAudio clock, one bar at a time.
 *
 * Three rules, because everything else about generated audio is a taste decision:
 *
 * **The context clock is the only clock.** `pump()` is handed `AudioContextLike.currentTime` by the adapter's frame
 * tick and never reads `Date.now()` or `performance.now()`. A drift-free `anchor + barIndex * barSeconds` walk from
 * the instant `start()` was called is what keeps the beat steady over a thousand pumps, and it is why this class has
 * no timers to leak: the adapter's frame tick is the only heartbeat it knows (07:158).
 *
 * **Lookahead is one bar, never more.** `MUSIC_LOOKAHEAD_BARS` bounds how far ahead of the clock notes are handed to
 * the graph, so `stop()` cannot strand a pile of scheduled-but-unheard voices. The gate `scheduler.test.ts` asserts
 * is exactly this: after one pump from a stop, the sources that exist are the ones inside the lookahead window.
 *
 * **Ducking lives here, on the layer gain — not on the bus.** `duck()` drops the bed's own fader and `restore()`
 * walks it back up. The `music` bus keeps the level `setBusLevel` authored, so the adapter's status report still says
 * what the mix settings said, and mute stays the master-only operation `BusGraph` implements (AUD-001's rule). Ducking
 * the bus instead would make `music`'s reported level lie about what the player set, and would pull the ambience bed
 * down for the wrong reason.
 *
 * Scheduling is a pure function of `(barIndex, table)`, and `MusicDirector` in game-core
 * (`packages/game-core/src/audio-director/music-director.ts`) is what asks for the ducks: it hears `audio.sfx`,
 * `audio.music`, `prank.effect` and `prank.reacted`, and never touches a node itself.
 */

import type { AudioContextLike, AudioParamLike, GainNodeLike } from "../webaudio-types";
import { SynthRig } from "./synth-rig";
import type {
  MusicBar,
  MusicBedStartOptions,
  MusicDuckRequest,
  MusicLayerKind,
  MusicLayerStatus,
  MusicLogger,
  MusicNote,
  MusicVoiceKind,
  TempoTable,
} from "./types";
import {
  MUSIC_DUCK_GAIN,
  MUSIC_DUCK_HOLD_SEC,
  MUSIC_DUCK_MAX_SEC,
  MUSIC_DUCK_RELEASE_SEC,
  MUSIC_LAYER_REST_LEVEL,
  MUSIC_LOOKAHEAD_BARS,
} from "./types";
import { barForLoop, secondsPerBar, withTempo } from "./tables";

/** Seconds between `start()` and the first note: a lead-in so the bed does not open mid-frame. */
export const MUSIC_START_LEAD_SEC = 0.25;

/**
 * How many bars one pump may schedule. The lookahead window normally lets one bar through; a host that stalls the
 * frame loop for longer than a bar would otherwise want several at once, so this caps the catch-up and lets the rest
 * of the score in one go.
 */
export const MUSIC_MAX_BARS_PER_PUMP = 2;

/** The floor on a hold: a cue that measured 2 ms still gets a duck long enough to read as one. */
export const MUSIC_DUCK_MIN_SEC = 0.05;

/** Silence this bed's own gain with a ramp this long, so stopping does not click. */
export const MUSIC_STOP_RAMP_SEC = 0.05;

/** Faders per role, applied to a note's own gain before the synth sees it — the mix the tables are authored against. */
const DEFAULT_ROLE_GAINS: Partial<Record<MusicVoiceKind, number>> = {
  lead: 1,
  bass: 0.9,
  pad: 0.55,
  drone: 0.5,
  noise: 0.4,
};

/**
 * What a bed logs to when its caller did not inject a logger.
 *
 * `log` goes out as `console.warn`: the repo's lint bans `console.log` in package code (`no-console` permits only
 * `warn`/`error`), and a music line is diagnostic-shaped anyway — the same reason the adapter's own logger has exactly
 * one method. A caller that wants the commentary elsewhere (the boot debug line, a test counting lines) injects one,
 * which is why every seam takes `logger`.
 */
const DEFAULT_LOGGER: MusicLogger = {
  log: (message: string, ...args: unknown[]): void => {
    console.warn(message, ...args);
  },
  warn: (message: string, ...args: unknown[]): void => {
    console.warn(message, ...args);
  },
};

/** How a bed is built. The table and the bar function are the only difference between score and ambience. */
export interface MusicBedOptions {
  readonly kind: MusicLayerKind;
  readonly table: TempoTable;
  /** Defaults to the score's {@link barForLoop}; the ambience passes its own (`ambience.ts`). */
  readonly barFor?: (table: TempoTable, barIndex: number) => MusicBar;
  readonly logger?: MusicLogger;
  readonly onFallback?: (name: string) => void;
  /** Per-role scalar on top of each note's own gain — how the ambience keeps its drone above its swell. */
  readonly roleGains?: Partial<Record<MusicVoiceKind, number>>;
}

/**
 * One generated layer: the score, or the room. `audio-adapter.ts` builds it on one of the authored bus faders and
 * everything downstream of that fader is this class's business.
 */
export class MusicBed {
  private readonly rig: SynthRig;
  private readonly context: AudioContextLike;
  private readonly barFor: (table: TempoTable, barIndex: number) => MusicBar;
  private readonly roleGains: Partial<Record<MusicVoiceKind, number>>;
  /** This layer's own fader — the only node this class writes a level to. */
  private readonly layerGain: GainNodeLike;
  private readonly levelParam: AudioParamLike;
  private table: TempoTable;
  /** Which bar to schedule next; `null` is the stopped state every method tests. */
  private nextBar: number | null = null;
  /** The context time bar 0 of this run sits at. */
  private anchorSec = 0;
  private barsScheduled = 0;
  private restLevel = MUSIC_LAYER_REST_LEVEL;
  private duckGain = MUSIC_DUCK_GAIN;
  private duckedUntilSec: number | null = null;
  /** The last number written to the gain node, so pumps write only when the level actually changes. */
  private writtenLevel = MUSIC_LAYER_REST_LEVEL;

  /**
   * `busNode` is the authored fader this layer feeds (`music` for the score, `ambience` for the room), and the bed
   * hangs its own gain off it rather than writing to it.
   *
   * That indirection is the point: the `music` fader is shared with whatever asset track `setMusic` puts there, and
   * `AudioStatus.busLevels` reports the fader's value. A duck that moved the fader would report a mix the player
   * never asked for — and AUD-002 requires the opposite ("ducking … does not change reported bus level").
   */
  constructor(context: AudioContextLike, busNode: GainNodeLike, private readonly options: MusicBedOptions) {
    this.context = context;
    this.table = options.table;
    this.barFor = options.barFor ?? barForLoop;
    this.roleGains = { ...DEFAULT_ROLE_GAINS, ...options.roleGains };
    this.layerGain = context.createGain();
    this.layerGain.gain.value = this.writtenLevel;
    this.layerGain.connect(busNode);
    this.levelParam = this.layerGain.gain;
    this.rig = new SynthRig(context, this.layerGain, {
      logger: options.logger ?? DEFAULT_LOGGER,
      onFallback: options.onFallback,
    });
  }

  /** Which layer this is, for the status report and for logging. */
  get kind(): MusicLayerKind {
    return this.options.kind;
  }

  /** The tempo table in force — tempo, key and loop length, which is what the debug line prints. */
  get tableInfo(): TempoTable {
    return this.table;
  }

  /** `false` until `start()` and again after `stop()` — the gate every scheduling path checks. */
  get playing(): boolean {
    return this.nextBar !== null;
  }

  /** Whether a duck is holding the bed down right now. */
  get ducked(): boolean {
    return this.duckedUntilSec !== null && this.duckedUntilSec > this.context.currentTime;
  }

  /** Rest level, or rest level × the duck gain — the number {@link MusicLayerStatus.level} reports. */
  get level(): number {
    return this.restLevel * (this.ducked ? this.duckGain : 1);
  }

  /** Bars handed to the graph so far. */
  get barsPlayed(): number {
    return this.barsScheduled;
  }

  /** Voices scheduled and not yet known to have ended. */
  get voicesScheduled(): number {
    return this.rig.liveVoices;
  }

  /** Where the next pump will reach: the bar index it is holding, or `null` when stopped. */
  get cursorBar(): number | null {
    return this.nextBar;
  }

  /**
   * Begin playing. The caller's job is to call this only when the context is running — before the first gesture there
   * is no clock to schedule on, and the first acceptance test of this packet is that nothing is scheduled then.
   *
   * Returns `false` when already playing: asking twice must not start a second copy of the score phasing against the
   * first, which is the same branch {@link AudioAdapter.setMusic} documents for the asset track.
   */
  start(now: number, options: MusicBedStartOptions = {}): boolean {
    if (this.playing) return false;
    this.table = withTempo(this.table, options.tempoBpm ?? this.table.tempoBpm);
    this.restLevel = clamp(options.level ?? MUSIC_LAYER_REST_LEVEL, 0, 1);
    this.writtenLevel = this.restLevel;
    this.duckGain = MUSIC_DUCK_GAIN;
    this.duckedUntilSec = null;
    this.barsScheduled = 0;
    this.nextBar = Math.max(0, Math.trunc(options.loopIndex ?? 0));
    this.anchorSec = now + MUSIC_START_LEAD_SEC;
    this.writeLevel(this.restLevel, now);
    return true;
  }

  /**
   * Silence this layer and forget where in the loop it was. Voices are stopped **and** dropped, because the exit gate
   * counts sources, not intentions — "stops cleanly … schedules nothing after".
   */
  stop(now: number = this.context.currentTime): void {
    this.nextBar = null;
    this.duckedUntilSec = null;
    this.rig.stopAll(now);
    this.writeLevel(0, now, MUSIC_STOP_RAMP_SEC);
  }

  /**
   * Silence the layer and unplug it from the bus.
   *
   * Separate from {@link stop} on purpose: a bed the player stopped stays wired so that restarting it does not build a
   * second path into the graph, while a bed the adapter is tearing down has to leave the graph for good.
   */
  dispose(now: number = this.context.currentTime): void {
    this.stop(now);
    this.layerGain.disconnect();
  }

  /**
   * The pump: called from the adapter's frame tick with the context clock, and the only place notes reach the graph.
   * Returns how many notes were handed over, which is how `scheduler.test.ts` proves the one-bar window.
   */
  pump(now: number = this.context.currentTime): number {
    if (!this.playing) return 0;
    this.rig.pruneEnded(now);
    const barSec = secondsPerBar(this.table);
    const horizon = now + barSec * MUSIC_LOOKAHEAD_BARS;
    let scheduled = 0;
    for (let guard = 0; guard < MUSIC_MAX_BARS_PER_PUMP; guard += 1) {
      const barIndex = this.nextBar;
      if (barIndex === null) break;
      if (this.anchorSec + barIndex * barSec >= horizon) break;
      scheduled += this.scheduleBar(this.barFor(this.table, barIndex));
      this.nextBar = barIndex + 1;
      this.barsScheduled += 1;
    }
    this.applyDuck(now);
    return scheduled;
  }

  /**
   * Pull the bed back. Repeated requests **extend the one hold** instead of stacking, and the lowest gain asked for is
   * the gain held — a snare under a prank still leaves the bed where the louder of the two asked it to sit. There is
   * no balancing release to remember, which is the point: an unreleased request cannot bury the bed forever.
   */
  duck(request: MusicDuckRequest = {}, now: number = this.context.currentTime): boolean {
    if (!this.playing) return false;
    const hold = clamp(request.holdSec ?? MUSIC_DUCK_HOLD_SEC, MUSIC_DUCK_MIN_SEC, MUSIC_DUCK_MAX_SEC);
    const gain = clamp(request.gain ?? MUSIC_DUCK_GAIN, 0, 1);
    this.duckGain = Math.min(this.duckGain, gain);
    const until = now + hold;
    this.duckedUntilSec = this.duckedUntilSec === null ? until : Math.max(this.duckedUntilSec, until);
    this.applyDuck(now);
    return true;
  }

  /**
   * Let the bed back up now rather than at the end of the hold — the cutscene and busted paths want this, and it is
   * the counterpart that lets a test watch the level come back rather than only hear it go down.
   */
  restore(now: number = this.context.currentTime): void {
    this.duckedUntilSec = null;
    this.duckGain = MUSIC_DUCK_GAIN;
    if (this.playing) this.applyDuck(now);
  }

  /**
   * Extend the hold without deciding the gain, so a caller that knows a sound's length (an adapter holding a decoded
   * buffer) can say "stay down this long" without overriding a deeper duck somebody else already asked for. Capped by
   * {@link MUSIC_DUCK_MAX_SEC}: a nine-second sting does not hold the bed down for nine seconds.
   */
  hold(seconds: number, now: number = this.context.currentTime): boolean {
    if (!this.playing) return false;
    return this.duck({ holdSec: seconds }, now);
  }

  /**
   * Everything the shell and the director are allowed to know about this layer. `now` is a parameter rather than a
   * clock read, so the status a test asserts is the status at the moment it pumped to.
   */
  status(now: number = this.context.currentTime): MusicLayerStatus {
    return {
      kind: this.kind,
      playing: this.playing,
      level: round(this.levelAt(now)),
      ducked: this.duckedAt(now),
      duckGain: round(this.duckGain),
      voicesScheduled: this.rig.liveVoices,
      barsScheduled: this.barsScheduled,
    };
  }

  /** This layer's rig tally of missing host capabilities. */
  get fallbacks(): Readonly<Record<string, number>> {
    return this.rig.fallbackCounts;
  }

  /**
   * Turn one bar of table data into voices. Returns how many the rig accepted — a host missing `createOscillator`
   * accepts zero, which is how a fallback shows up as a number rather than an exception.
   */
  private scheduleBar(bar: MusicBar): number {
    const barSec = secondsPerBar(this.table);
    const beatSec = barSec / this.table.beatsPerBar;
    const barStart = this.anchorSec + bar.bar * barSec;
    const roleScale = (kind: MusicVoiceKind): number => this.roleGains[kind] ?? 1;
    let scheduled = 0;
    for (const note of bar.notes) {
      const when = barStart + note.startBeats * beatSec;
      const scaled = withRoleGain(note, roleScale(note.kind));
      if (this.rig.playNote(scaled, when, beatSec)) scheduled += 1;
    }
    return scheduled;
  }

  /** Write the level the duck implies, if it moved — the ramp is what makes the return a swell, not a click. */
  private applyDuck(now: number): void {
    this.writeLevel(this.levelAt(now), now, MUSIC_DUCK_RELEASE_SEC);
  }

  private duckedAt(now: number): boolean {
    return this.duckedUntilSec !== null && this.duckedUntilSec > now;
  }

  private levelAt(now: number): number {
    return this.restLevel * (this.duckedAt(now) ? this.duckGain : 1);
  }

  /**
   * Move this layer's own fader, through whichever envelope spelling this host offers.
   *
   * The "only when it changed" test matters: the pump runs every frame, and scheduling a ramp onto the same value
   * sixty times a second is a queue of automation events nobody drains.
   */
  private writeLevel(target: number, now: number, rampSec = 0): void {
    if (target === this.writtenLevel && rampSec === 0) return;
    this.writtenLevel = target;
    const param = this.levelParam;
    if (rampSec > 0 && param.linearRampToValueAtTime !== undefined) {
      param.setValueAtTime?.(param.value, now);
      param.linearRampToValueAtTime(target, now + rampSec);
      return;
    }
    if (param.setValueAtTime !== undefined) {
      param.setValueAtTime(target, now);
      return;
    }
    param.value = target;
  }
}

/** Scale a note by its role's gain, staying inside the `0 … 1` the note's own gain field promises. */
function withRoleGain(note: MusicNote, scale: number): MusicNote {
  if (scale === 1) return note;
  return { ...note, gain: clamp((note.gain ?? 1) * scale, 0, 1) };
}

function clamp(value: number, low: number, high: number): number {
  if (!Number.isFinite(value)) return low;
  return value < low ? low : value > high ? high : value;
}

function round(value: number): number {
  return Math.round(value * 1000) / 1000;
}



