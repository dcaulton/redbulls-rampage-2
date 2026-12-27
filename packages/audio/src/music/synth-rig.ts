/**
 * The synth one generated layer plays through (AUD-002).
 *
 * A {@link SynthRig} owns three things and nothing musical: the context it schedules on, the node its sound arrives
 * at, and the list of voices it is responsible for. The layer above it (`scheduler.ts`, `ambience.ts`) owns the
 * notes; the tables own the pitch. That split is what lets `scheduler.test.ts` assert *what was scheduled and when*
 * by handing a rig a fake context and a bar number.
 *
 * Two invariants, both from AUD-001's rules for this package:
 *
 *   - **Every entry point returns a boolean and never throws.** The caller is a frame pump, not a click handler. A
 *     host missing `createOscillator`, or a fake that never heard of `createBiquadFilter`, costs one counted
 *     fallback and one log line, and the mix carries on (`audio-adapter.ts`'s D5, restated here for the new nodes).
 *   - **The node order is boring and fixed:** `source → [filter] → voice gain → layer gain → bus`. The duck lives on
 *     the layer gain, so no note ever has to know a duck happened, and master mute stays upstream of all of it.
 */

import type {
  AudioBufferLike,
  AudioContextLike,
  AudioNodeLike,
  AudioScheduledSourceLike,
  GainNodeLike,
} from "../webaudio-types";
import { midiToFrequencyHz } from "./tables";
import type { MusicLogger, MusicNote } from "./types";
import {
  NOISE_BUFFER_SEC,
  NOISE_FILTER_HZ,
  NOISE_FILTER_Q,
  SYNTH_HEADROOM,
  VOICE_TIMBRES,
  releaseOf,
  shapeEnvelope,
  stopVoiceSafe,
  synthCapabilitiesOf,
  type SynthCapabilities,
} from "./voices";

/** One scheduled voice, kept until the host says it ended or the layer stops. */
interface VoiceRecord {
  readonly source: AudioScheduledSourceLike;
  readonly nodes: readonly AudioNodeLike[];
  readonly endsAt: number;
}

/** Who a rig reports its one-per-kind log lines and its fallback counts to. */
export interface SynthRigOptions {
  readonly logger: MusicLogger;
  /** Called for every missing capability, every time — the count is the adapter's, the log is the rig's (once each). */
  readonly onFallback?: (name: string) => void;
}

/**
 * The synthesiser behind one layer. `output` is the layer's own gain node, which is where a duck is written; the
 * layer's own `connect` to a bus is the adapter's doing (`audio-adapter.ts`).
 */
export class SynthRig {
  private readonly context: AudioContextLike;
  private readonly output: AudioNodeLike;
  private readonly voices = new Set<VoiceRecord>();
  private readonly logged = new Set<string>();
  private readonly counts = new Map<string, number>();
  private readonly logger: MusicLogger;
  private readonly onFallback: (name: string) => void;
  private readonly capabilities: SynthCapabilities;
  private noiseBuffer: AudioBufferLike | null = null;
  private noiseTried = false;

  constructor(context: AudioContextLike, output: AudioNodeLike, options: SynthRigOptions) {
    this.context = context;
    this.output = output;
    this.logger = options.logger;
    this.onFallback = options.onFallback ?? (() => {});
    this.capabilities = synthCapabilitiesOf(context);
  }

  /** Read once, at construction: a host's capabilities do not change mid-night. */
  get capabilitiesRead(): SynthCapabilities {
    return this.capabilities;
  }

  /** Voices scheduled and not yet finished — what `musicStatus().sourcesActive` adds up. */
  get liveVoices(): number {
    return this.voices.size;
  }

  /**
   * One note from the tables, at a moment in the context clock. `secondsPerBeatValue` is the only place tempo enters
   * the synth — the tables write beats, and the layer that knows the tempo does the multiplication.
   */
  playNote(note: MusicNote, when: number, secondsPerBeatValue: number): boolean {
    const durationSec = Math.max(0.05, note.durationBeats * secondsPerBeatValue);
    if (note.kind === "noise") {
      return this.playNoiseSwell(when, durationSec, note.filterHz ?? NOISE_FILTER_HZ, note.gain ?? 1);
    }
    if (note.kind === "drone") {
      return this.playDrone(note.midi, when, durationSec, note.gain ?? 1);
    }
    const timbre = VOICE_TIMBRES[note.kind];
    const oscillator = this.createNode("oscillator", () => this.context.createOscillator?.());
    if (oscillator === null) {
      return false;
    }
    const gain = this.makeGain(SYNTH_HEADROOM * timbre.gainScale * clamp01(note.gain ?? 1));
    if (gain === null) {
      return false;
    }
    oscillator.type = timbre.type;
    oscillator.frequency.value = midiToFrequencyHz(note.midi);
    if (!shapeEnvelope(gain.gain, when, 1, when + durationSec, timbre.attackSec, releaseOf(durationSec))) {
      this.fallback("envelope", "host AudioParam has no ramp methods — notes arrive stepped, not shaped");
    }
    return this.startVoice(oscillator, [gain], when, when + durationSec);
  }

  /** A long single pitch — the ambience's sub drone: a bar long rather than a beat long, and slower to arrive. */
  playDrone(midi: number, when: number, durationSec: number, gainScale = 1): boolean {
    const timbre = VOICE_TIMBRES.drone;
    const oscillator = this.createNode("oscillator", () => this.context.createOscillator?.());
    if (oscillator === null) {
      return false;
    }
    const gain = this.makeGain(SYNTH_HEADROOM * timbre.gainScale * clamp01(gainScale));
    if (gain === null) {
      return false;
    }
    oscillator.type = timbre.type;
    oscillator.frequency.value = midiToFrequencyHz(midi);
    if (
      !shapeEnvelope(gain.gain, when, 1, when + durationSec, timbre.attackSec, Math.max(0.4, durationSec * 0.4))
    ) {
      this.fallback("envelope", "host AudioParam has no ramp methods — the drone arrives stepped, not shaped");
    }
    return this.startVoice(oscillator, [gain], when, when + durationSec);
  }

  /**
   * A filtered noise swell — the room tone and the distant rumble. The noise is generated once into a short buffer and
   * looped under the swell, which is how "no licensed audio, ever" (D-760) stays literally true: there is no byte to
   * license, only samples of `Math.random` shaped by a bandpass.
   */
  playNoiseSwell(when: number, durationSec: number, filterHz: number, gainScale = 1): boolean {
    const buffer = this.noiseBufferOrNull();
    if (buffer === null) {
      return false;
    }
    const source = this.createNode("noise source", () => this.context.createBufferSource());
    if (source === null) {
      return false;
    }
    const nodes: AudioNodeLike[] = [];
    const filter = this.createNode("filter", () => this.context.createBiquadFilter?.());
    if (filter === null) {
      this.fallback("filter", "host has no createBiquadFilter — the noise swell plays unfiltered");
    } else {
      filter.type = "bandpass";
      filter.frequency.value = filterHz;
      filter.Q.value = NOISE_FILTER_Q;
      nodes.push(filter);
    }
    const gain = this.makeGain(SYNTH_HEADROOM * 0.3 * clamp01(gainScale));
    if (gain === null) {
      stopVoiceSafe(source, when);
      return false;
    }
    source.buffer = buffer;
    source.loop = true;
    shapeEnvelope(gain.gain, when, 1, when + durationSec, Math.min(1.2, durationSec * 0.35), durationSec * 0.5);
    nodes.push(gain);
    return this.startVoice(source, nodes, when, when + durationSec);
  }

  /**
   * Forget voices the clock says have finished. A real host also fires `onended`; the clock path is what makes
   * `liveVoices` trustworthy in a test, where nobody fires anything.
   */
  pruneEnded(now: number): void {
    for (const record of [...this.voices]) {
      if (record.endsAt <= now) {
        this.forget(record);
      }
    }
  }

  /** ALIVE-8's other half and the exit gate's "schedules nothing after": silence now, and nothing left pending. */
  stopAll(now: number = this.context.currentTime): void {
    for (const record of [...this.voices]) {
      this.forget(record, now);
    }
    this.voices.clear();
  }

  /** Tally of missing host capabilities, by name — what `AudioMusicStatus.fallbacks` reports. */
  get fallbackCounts(): Readonly<Record<string, number>> {
    const counts: Record<string, number> = {};
    for (const [name, count] of this.counts) {
      counts[name] = count;
    }
    return counts;
  }

  private makeGain(level: number): GainNodeLike | null {
    const gain = this.createNode("gain", () => this.context.createGain());
    if (gain === null) {
      return null;
    }
    gain.gain.value = level;
    gain.connect(this.output);
    return gain;
  }

  /** `nodes` are chained in signal order; the rig's layer gain is already the far end of that chain. */
  private startVoice(
    source: AudioScheduledSourceLike,
    nodes: readonly AudioNodeLike[],
    when: number,
    endsAt: number,
  ): boolean {
    let previous: AudioNodeLike = source;
    for (const node of nodes) {
      previous.connect(node);
      previous = node;
    }
    const record: VoiceRecord = { source, nodes, endsAt };
    this.voices.add(record);
    source.onended = () => {
      this.forget(record);
    };
    try {
      source.start(when);
      return true;
    } catch (error) {
      this.fallback("start", "host refused to start a voice", error);
      this.forget(record);
      return false;
    }
  }

  /** Stop it, unplug it, drop it. The exit gate's "leaves no sources behind" is this method plus `stopAll`. */
  private forget(record: VoiceRecord, now: number = this.context.currentTime): void {
    if (!this.voices.delete(record)) {
      return;
    }
    stopVoiceSafe(record.source, now);
    for (const node of [...record.nodes, record.source]) {
      try {
        node.disconnect();
      } catch {
        // Already unplugged. Nothing here is left holding a voice open.
      }
    }
  }

  /** The host's factories are the one thing this file cannot check statically, so even the call is guarded. */
  private createNode<T extends AudioNodeLike>(what: string, make: () => T | undefined | null): T | null {
    try {
      const node = make();
      if (node === undefined || node === null) {
        this.fallback(what, `host returned no ${what}`);
        return null;
      }
      return node;
    } catch (error) {
      this.fallback(what, `host refused to create a ${what}`, error);
      return null;
    }
  }

  private noiseBufferOrNull(): AudioBufferLike | null {
    if (this.noiseBuffer !== null) {
      return this.noiseBuffer;
    }
    if (this.noiseTried) {
      return null;
    }
    this.noiseTried = true;
    if (typeof this.context.createBuffer !== "function") {
      this.fallback("noise", "host has no createBuffer — this layer plays without its noise swell");
      return null;
    }
    const seconds = Math.max(0.1, NOISE_BUFFER_SEC);
    const length = Math.max(1, Math.floor(this.context.sampleRate * seconds));
    // Not through `createNode`: a buffer is data, not a node, so it fails that helper's constraint.
    let buffer: AudioBufferLike;
    try {
      buffer = this.context.createBuffer(1, length, this.context.sampleRate);
    } catch (error) {
      this.fallback("buffer", "host refused to create a buffer", error);
      return null;
    }
    if (buffer === null || typeof buffer.getChannelData !== "function") {
      this.fallback("noise", "host buffer has no getChannelData — no noise swell for this layer");
      return null;
    }
    // White noise is the one place in this directory where Math.random is the point rather than a flaw: the tables
    // are deterministic so a bar is auditable, a room is not.
    const data = buffer.getChannelData(0);
    for (let index = 0; index < data.length; index += 1) {
      data[index] = (Math.random() * 2 - 1) * 0.6;
    }
    this.noiseBuffer = buffer;
    return buffer;
  }

  /** Counted every time, logged once per kind — the shape of the adapter's panner/attribute fallbacks. */
  private fallback(name: string, message: string, error?: unknown): void {
    this.onFallback(name);
    this.counts.set(name, (this.counts.get(name) ?? 0) + 1);
    if (this.logged.has(name)) {
      return;
    }
    this.logged.add(name);
    this.logger.warn(`@rbr2/audio: ${message}`, ...(error === undefined ? [] : [error]));
  }
}

/** Note gains are authored 0..1; anything outside that is the table's problem, not the synth's. */
function clamp01(value: number): number {
  return Math.min(Math.max(value, 0), 1);
}

