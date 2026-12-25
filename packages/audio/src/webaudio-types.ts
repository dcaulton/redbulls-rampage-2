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

/** Decoded PCM. Nothing here reads the samples, so nothing else is declared. */
export interface AudioBufferLike {
  readonly duration: number;
}

/** A one-shot or looping playback of a decoded buffer — the only sound-producing node used. */
export interface AudioBufferSourceLike extends AudioNodeLike {
  buffer: AudioBufferLike | null;
  loop: boolean;
  readonly playbackRate: AudioParamLike;
  start(when?: number): void;
  stop(when?: number): void;
  /** Fires when a non-looping source finishes; the adapter uses it to forget the voice. */
  onended?: (() => void) | null;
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