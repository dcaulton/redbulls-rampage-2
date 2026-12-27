/**
 * The slice of the WebAudio API this package uses, declared structurally.
 *
 * Nothing here names a DOM type. Two things that buys, both of them the point:
 *
 *   - **The unit project runs on `node`** (`vitest.config.ts`: `environment: "node"`), where no `AudioContext`
 *     global exists at all. A fake that implements these shapes is all a test needs — no DOM shim, and no
 *     `as unknown as AudioContext` cast that would let a real API drift slip past the type-checker.
 *   - **The adapter sees only what it calls.** `connect`, `disconnect`, four `create*` calls, `resume`, `close`,
 *     `decodeAudioData`, and six parameter fields. If a future packet wants a `DynamicsCompressorNode`, it adds
 *     it here and the compiler shows every place the graph is built.
 *
 * Every `AudioContext` in a browser satisfies these shapes as they stand — the member names, optionality and
 * signatures mirror lib.dom (`AudioNode.connect`, `PannerNode.positionX`, `BaseAudioContext.decodeAudioData`,
 * `AudioContext.state`). `AudioContextLike.createPanner` and the panner's two position spellings are optional
 * because they are capability questions rather than wishes — see `PannerNodeLike`.
 */

/** A settable scalar: `GainNode.gain`, `AudioBufferSourceNode.playbackRate`, `PannerNode.positionX`. */
export interface AudioParamLike {
  value: number;
  /**
   * AUD-002: the envelope shapes a synthesised note needs. Optional, and reached through a capability check, for the
   * same reason the panner's position fields are: a fake (or an unusual host) carrying only `value` stays valid, and
   * `music/voices.ts` falls back to a plain `.value` step — a hard-edged note instead of a shaped one, logged once,
   * never a thrown error and never a dropped voice.
   */
  setValueAtTime?(value: number, startTime: number): void;
  linearRampToValueAtTime?(value: number, endTime: number): void;
  cancelScheduledValues?(cancelTime: number): void;
}

/** Graph plumbing — the only two operations this package performs on a node. */
export interface AudioNodeLike {
  connect(destination: AudioNodeLike): void;
  disconnect(): void;
}

/** One volume fader, which is what one entry of `AUDIO_BUSES` is. */
export interface GainNodeLike extends AudioNodeLike {
  readonly gain: AudioParamLike;
}

/**
 * `AudioScheduledSourceNode` — the half of a sound-producing node this package uses.
 *
 * AUD-002 pulled it out of {@link AudioBufferSourceLike} because the synth now tracks two kinds of source (an
 * oscillator and a buffer player) in one set. `onended` stays optional: a fake that never fires it is still a valid
 * host, and `music/synth-rig.ts` prunes by the clock rather than trusting the callback.
 */
export interface AudioScheduledSourceLike extends AudioNodeLike {
  start(when?: number): void;
  stop(when?: number): void;
  /** Fires when a non-looping source finishes; the adapter uses it to forget the voice. */
  onended?: (() => void) | null;
}

/** `OscillatorType`, restated so a test does not import lib.dom for one union. */
export type OscillatorTypeLike = "sine" | "square" | "sawtooth" | "triangle";

/** A synthesised pitch — what the score's lead, bass and pad voices are. See {@link AudioContextLike.createOscillator}. */
export interface OscillatorNodeLike extends AudioScheduledSourceLike {
  type: OscillatorTypeLike;
  readonly frequency: AudioParamLike;
  readonly detune: AudioParamLike;
}

/** The filter shapes the noise swell needs (the ambience's room tone is a `bandpass`). */
export type BiquadFilterTypeLike = "lowpass" | "highpass" | "bandpass";

/** A tone filter — what turns white noise into a room. See {@link AudioContextLike.createBiquadFilter}. */
export interface BiquadFilterNodeLike extends AudioNodeLike {
  type: BiquadFilterTypeLike;
  readonly frequency: AudioParamLike;
  readonly Q: AudioParamLike;
}


/**
 * Decoded PCM — and, since AUD-002, the shape a runtime-generated buffer wears too: the ambience fills one through
 * `getChannelData` instead of decoding a byte, which is how D-760's "no licensed audio" stays true of the noise.
 */
export interface AudioBufferLike {
  readonly duration: number;
  /**
   * Optional so the fakes that hand back a decoded one-sample buffer stay valid. A host without it degrades to no
   * noise layer — `music/voices.ts` asks, counts a fallback, logs once.
   */
  getChannelData?(channel: number): Float32Array;
}

/** A one-shot or looping playback of a decoded buffer — or, since AUD-002, of runtime-generated noise. */
export interface AudioBufferSourceLike extends AudioScheduledSourceLike {
  buffer: AudioBufferLike | null;
  loop: boolean;
  readonly playbackRate: AudioParamLike;
}

/**
 * Distance attenuation for `PlayOptions.positional` (06:291 — "the band is positional").
 *
 * Both position spellings are optional on purpose: `positionX/Y/Z` are the current API, `setPosition` is the
 * deprecated one that older builds still carry. An implementation with neither is not an error — it is a host
 * where a positional cue plays un-positioned, which `AudioAdapter` counts, logs once, and carries on with.
 * Declaring them optional is what makes that a supported outcome instead of a crash on the way to it.
 */
export interface PannerNodeLike extends AudioNodeLike {
  readonly positionX?: AudioParamLike;
  readonly positionY?: AudioParamLike;
  readonly positionZ?: AudioParamLike;
  setPosition?(x: number, y: number, z: number): void;
  /**
   * Attenuation shape — `PositionalParams`' three optional fields land on these, when the node has them.
   *
   * Typed as either spelling because hosts disagree: these became `AudioParam`s in Chrome 141, and every older
   * build carries them as plain numbers (`lib.dom` still types them that way, which is why `./audio-context` needs
   * its double cast). `AudioAdapter.setDistance` honours both, because writing `.value` onto a number throws and a
   * positional cue must not lose its voice over a version difference.
   */
  refDistance?: AudioParamLike | number;
  maxDistance?: AudioParamLike | number;
  rolloffFactor?: AudioParamLike | number;
}

/** `AudioContextState`, restated so the fake does not have to import lib.dom either. */
export type AudioContextStateLike = "suspended" | "running" | "closed";

/** What the adapter asks of a context: build nodes, read the clock, start and shut down. */
export interface AudioContextLike {
  readonly destination: AudioNodeLike;
  readonly sampleRate: number;
  readonly state: AudioContextStateLike;
  readonly currentTime: number;
  createGain(): GainNodeLike;
  createBufferSource(): AudioBufferSourceLike;
  /**
   * AUD-002 capability questions: a synthesised voice, a tone filter, and the buffer the ambience's noise is written
   * into. Optional for the same reason `createPanner` is — the AUD-001 fakes stay valid without them, and
   * `music/synth-rig.ts` counts a fallback and keeps the mix going instead of throwing on a host with no
   * `OscillatorNode` (exit gate: "synth fallbacks on missing capabilities without throwing").
   */
  createOscillator?(): OscillatorNodeLike;
  createBiquadFilter?(): BiquadFilterNodeLike;
  createBuffer?(numberOfChannels: number, length: number, sampleRate: number): AudioBufferLike;
  /** Absent on a host without panners — see {@link PannerNodeLike}. */
  createPanner?(): PannerNodeLike;
  decodeAudioData(audioData: ArrayBuffer): Promise<AudioBufferLike>;
  resume(): Promise<void>;
  close(): Promise<void>;
}

/** The constructor behind `globalThis.AudioContext` (or the prefixed one). */
export interface AudioContextConstructorLike {
  new (): AudioContextLike;
}