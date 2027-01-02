/**
 * The real `IAudio` — `AUD-001`.
 *
 * Node, like every unit test in this repo (`vitest.config.ts` runs a `node` environment with no jsdom), which is
 * exactly what the package's structural WebAudio types (`./webaudio-types`) were written for. The fakes below
 * implement *those* shapes, so nothing needs a DOM shim and every assertion is about a graph the adapter actually
 * built — which node was created, what it was wired to, what number ended up on a gain — rather than about a spy
 * that only recorded that a method was called.
 *
 * What the file exists to protect, in the order the describes run:
 *  - constructing the adapter is inert, and the context arrives only with `unlock()` (D-580);
 *  - the mixer is seven gains into one master, and only the master reaches `destination` (06:231);
 *  - mute and band separation are multipliers on the master and on two buses — never edits to authored levels;
 *  - nothing a caller does makes `play*` throw, whatever the asset layer does: AUD-001's "logged silence";
 *  - a looping cue (PRNK-003, D-765) is a sustained source with a stop handle, and nothing else — same bus rules,
 *    same sanitising, no duck, and a `stop()` that survives the buffer arriving after the alarm has already ended;
 *  - `dispose()` leaves nothing running and nothing listening.
 */

import { describe, expect, it } from "vitest";
import type { AudioBus, IAudio } from "@rbr2/shared";
import { AudioAdapter, isLoopingCuePlayer, type AudioLogger } from "./audio-adapter";
import { AudioAssetLoader, AUDIO_ASSET_SAMPLE_RATE, audioAssetCandidates } from "./audio-assets";
import { AUDIO_BUSES, MUSIC_DUCK_AT_FULL_SEPARATION } from "./audio-buses";
import { MUSIC_DUCK_GAIN } from "./music/types";
import { ENTRANCE_AMBIENCE, HALLWAY_AMBIENCE } from "./music/zone-ambience";
import type {
  BiquadFilterNodeLike,
  BiquadFilterTypeLike,
  OscillatorNodeLike,
  OscillatorTypeLike,
} from "./webaudio-types";
import type {
  AudioBufferLike,
  AudioBufferSourceLike,
  AudioContextLike,
  AudioNodeLike,
  AudioParamLike,
  FetchLike,
  GainNodeLike,
  PannerNodeLike,
} from "./index";

/** The bus each `createGain()` belongs to: `BusGraph` builds the master, then the rest, in `AUDIO_BUSES` order. */
const GAIN_ORDER: readonly (AudioBus | undefined)[] = [...AUDIO_BUSES];

/** One node in a fake graph: what it is wired to, and whether it was unwired. */
class FakeNode implements AudioNodeLike {
  readonly connections: AudioNodeLike[] = [];
  disconnects = 0;
  connect(destination: AudioNodeLike): void {
    this.connections.push(destination);
  }
  disconnect(): void {
    this.disconnects += 1;
    this.connections.length = 0;
  }
}

class FakeParam implements AudioParamLike {
  value: number;
  constructor(initial = 0) {
    this.value = initial;
  }
}

class FakeGainNode extends FakeNode implements GainNodeLike {
  readonly gain = new FakeParam(1);
}

/** A param of a synth node: this host has the automation ramps, so voices take the fast path (D-760). */
class FakeSynthParam extends FakeParam {
  setValueAtTime(value: number, _when: number): void {
    this.value = value;
  }
  linearRampToValueAtTime(value: number, _when: number): void {
    this.value = value;
  }
  exponentialRampToValueAtTime(value: number, _when: number): void {
    this.value = Math.max(0, value);
  }
}

/** A voice the score scheduler hands a note to — what matters is the `when` it was started at. */
class FakeOscillatorNode extends FakeNode implements OscillatorNodeLike {
  type: OscillatorTypeLike = "sine";
  readonly frequency = new FakeSynthParam(440);
  readonly detune = new FakeSynthParam();
  readonly startCalls: (number | undefined)[] = [];
  readonly stopCalls: (number | undefined)[] = [];
  start(when?: number): void {
    this.startCalls.push(when);
  }
  stop(when?: number): void {
    this.stopCalls.push(when);
  }
}

/** The band a noise swell is pushed through, and the rumble's low shelf. */
class FakeBiquadFilterNode extends FakeNode implements BiquadFilterNodeLike {
  type: BiquadFilterTypeLike = "lowpass";
  readonly frequency = new FakeSynthParam(350);
  readonly Q = new FakeSynthParam(1);
  readonly gain = new FakeSynthParam();
  readonly detune = new FakeSynthParam();
}

class FakeSourceNode extends FakeNode implements AudioBufferSourceLike {
  buffer: AudioBufferLike | null = null;
  loop = false;
  readonly playbackRate = new FakeParam(1);
  onended: (() => void) | null = null;
  readonly startCalls: (number | undefined)[] = [];
  readonly stopCalls: (number | undefined)[] = [];
  start(when?: number): void {
    this.startCalls.push(when);
  }
  stop(when?: number): void {
    this.stopCalls.push(when);
  }
  /** What a finished one-shot looks like in a browser: `onended` fires while the node is still there to stop. */
  end(): void {
    this.onended?.();
  }
}

class FakePannerNode extends FakeNode implements PannerNodeLike {
  readonly positionX = new FakeParam();
  readonly positionY = new FakeParam();
  readonly positionZ = new FakeParam();
  refDistance: AudioParamLike | number;
  maxDistance: AudioParamLike | number;
  rolloffFactor: AudioParamLike | number;

  /** `legacy` is the older host: the attenuation fields are plain numbers there, not `AudioParam`s. */
  constructor(legacy = false) {
    super();
    this.refDistance = legacy ? 1 : new FakeParam(1);
    this.maxDistance = legacy ? 10000 : new FakeParam(10000);
    this.rolloffFactor = legacy ? 1 : new FakeParam(1);
  }
}

/**
 * The host the adapter believes it is running in.
 *
 * `decodeAudioData` is a recorder, not a decoder: what the adapter cares about is which bytes were asked for and
 * whether the decode accepted them. A context that refuses to decode is AUD-001's "bad audio file" case, a context
 * with `createPanner` removed is the pre-Firefox-121 case, and a `resume()` that waits is the case where the
 * context exists but the device has not been handed over yet.
 */
class FakeContext implements AudioContextLike {
  readonly destination = new FakeNode();
  readonly sampleRate: number;
  state: "suspended" | "running" | "closed" = "suspended";
  currentTime = 0;
  readonly gains: FakeGainNode[] = [];
  readonly sources: FakeSourceNode[] = [];
  readonly panners: FakePannerNode[] = [];
  /** Synth voices, in creation order — the score and the room are built from these, cue playback is not. */
  readonly oscillators: FakeOscillatorNode[] = [];
  readonly filters: FakeBiquadFilterNode[] = [];
  readonly buffers: AudioBufferLike[] = [];
  readonly decoded: ArrayBuffer[] = [];
  resumes = 0;
  closes = 0;

  private readonly pannerAvailable: boolean;
  private readonly synthAvailable: boolean;
  private readonly decodeBehaviour: "ok" | "throws";
  private readonly resumeHangs: boolean;
  private resumeGate: (() => void) | null = null;

  constructor(
    sampleRate: number,
    options: {
      panner?: boolean;
      legacyPanner?: boolean;
      decode?: "ok" | "throws";
      hangResume?: boolean;
      synth?: boolean;
    } = {},
  ) {
    this.sampleRate = sampleRate;
    this.pannerAvailable = options.panner ?? true;
    this.synthAvailable = options.synth ?? true;
    this.decodeBehaviour = options.decode ?? "ok";
    this.resumeHangs = options.hangResume === true;
    if (this.resumeHangs) {
      // The browser reports the context running; only the `resume()` promise is withheld.
      this.state = "running";
    }
    if (this.pannerAvailable) {
      this.createPanner = (): PannerNodeLike => {
        const node = new FakePannerNode(options.legacyPanner === true);
        this.panners.push(node);
        return node;
      };
    }
    if (this.synthAvailable) {
      this.createOscillator = (): OscillatorNodeLike => {
        const node = new FakeOscillatorNode();
        this.oscillators.push(node);
        return node;
      };
      this.createBiquadFilter = (): BiquadFilterNodeLike => {
        const node = new FakeBiquadFilterNode();
        this.filters.push(node);
        return node;
      };
      this.createBuffer = (_numberOfChannels: number, length: number, rate: number): AudioBufferLike => {
        const buffer: AudioBufferLike = {
          duration: length / rate,
          getChannelData: (): Float32Array => new Float32Array(length),
        };
        this.buffers.push(buffer);
        return buffer;
      };
    }
  }

  /** Absent entirely on a host without panners — the adapter tests `typeof context.createPanner`. */
  createPanner?: () => PannerNodeLike;

  /**
   * Absent entirely on the `synth: false` host — the D-760 case where a browser can decode bytes but cannot
   * synthesise, which the beds must count and play around rather than throw on.
   */
  createOscillator?: () => OscillatorNodeLike;
  createBiquadFilter?: () => BiquadFilterNodeLike;
  createBuffer?: (numberOfChannels: number, length: number, sampleRate: number) => AudioBufferLike;

  createGain(): GainNodeLike {
    const node = new FakeGainNode();
    this.gains.push(node);
    return node;
  }

  createBufferSource(): AudioBufferSourceLike {
    const node = new FakeSourceNode();
    this.sources.push(node);
    return node;
  }

  decodeAudioData(audioData: ArrayBuffer): Promise<AudioBufferLike> {
    if (this.decodeBehaviour === "throws") {
      return Promise.reject(new Error("this host cannot decode those bytes"));
    }
    this.decoded.push(audioData);
    // `AudioBufferLike` declares only what the adapter reads; samples of our own would prove nothing.
    return Promise.resolve({ duration: 0.5 });
  }

  async resume(): Promise<void> {
    this.resumes += 1;
    this.state = "running";
    if (this.resumeHangs) {
      await new Promise<void>((resolve) => {
        this.resumeGate = resolve;
      });
    }
  }

  /** Let the withheld `resume()` settle — see the rig's `releaseResume`. */
  releaseResume(): void {
    const resolve = this.resumeGate;
    this.resumeGate = null;
    resolve?.();
  }

  async close(): Promise<void> {
    this.closes += 1;
    this.state = "closed";
  }

  /** The node sounds of one bus connect through, or `undefined` for a name with no gain. */
  nodeOf(bus: AudioBus): FakeGainNode | undefined {
    return this.gains[GAIN_ORDER.indexOf(bus)];
  }

  /** The number actually on one bus's fader — after mute and separation, not the authored value. */
  gainOf(bus: AudioBus): number | undefined {
    return this.nodeOf(bus)?.gain.value;
  }

  /** Which bus a node was wired into, or `undefined` when it went somewhere that is not a bus. */
  busOf(node: AudioNodeLike | undefined): AudioBus | undefined {
    const index = this.gains.findIndex((gain) => gain === node);
    return index < 0 ? undefined : GAIN_ORDER[index];
  }

  /** Everything wired straight to the speakers — the one wire the mixer is allowed to own. */
  get toDestination(): number {
    return [...this.gains, ...this.sources, ...this.panners].filter((node) =>
      node.connections.includes(this.destination),
    ).length;
  }
}

/** What the network says about an audio file: bytes, a 404, or no connection at all. */
const fakeFetch = (serve: "ok" | "missing" | "offline"): { fetch: FetchLike; urls: string[] } => {
  const urls: string[] = [];
  const fetch: FetchLike = (url: string) => {
    urls.push(url);
    if (serve === "offline") return Promise.reject(new Error("the network is down"));
    if (serve === "missing") {
      return Promise.resolve({ ok: false, status: 404, arrayBuffer: async () => new ArrayBuffer(0) });
    }
    return Promise.resolve({ ok: true, status: 200, arrayBuffer: async () => new ArrayBuffer(8) });
  };
  return { fetch, urls };
};

/** How the fake host is built and what the network does — every test's one knob panel. */
interface RigOptions {
  /** The sample rate the fake context reports; defaults to the authored 48 kHz. */
  readonly sampleRate?: number;
  /** Serve bytes (`ok`), 404 every candidate (`missing`), or refuse the connection (`offline`). */
  readonly serve?: "ok" | "missing" | "offline";
  /** Whether the fake context accepts the bytes it is handed. */
  readonly decode?: "ok" | "throws";
  /** Whether the host has a `createPanner` at all. */
  readonly panner?: boolean;
  /** Whether the panner's attenuation fields are `AudioParam`s (`false`) or plain numbers (`true`). */
  readonly legacyPanner?: boolean;
  /** The host offers no `AudioContext` whatsoever. */
  readonly noHost?: boolean;
  /** The host can decode but cannot synthesise (no `createOscillator` / `createBiquadFilter` / `createBuffer`). */
  readonly synth?: boolean;
  /** Hold `resume()` open until `releaseResume()`: the gap between "a context exists" and "audio is ours". */
  readonly hangResume?: boolean;
  /** Levels to construct the adapter with, which is the shape a settings screen hands over. */
  readonly busLevels?: Partial<Record<AudioBus, number>>;
}

interface Rig {
  readonly audio: AudioAdapter;
  /** Every context the adapter has asked for, in order — empty until a gesture has been answered. */
  readonly contexts: readonly FakeContext[];
  /** Every line the adapter wrote, in order. */
  readonly logs: readonly string[];
  /** Every URL its loader asked for, in order. */
  readonly urls: readonly string[];
  /** Release a `resume()` withheld by {@link RigOptions.hangResume}. */
  releaseResume(): void;
}

const makeRig = (options: RigOptions = {}): Rig => {
  const net = fakeFetch(options.serve ?? "ok");
  const contexts: FakeContext[] = [];
  const logs: string[] = [];
  const logger: AudioLogger = {
    warn: (message: string): void => {
      logs.push(message);
    },
  };
  const audio = new AudioAdapter({
    logger,
    fetchImpl: net.fetch,
    ...(options.busLevels === undefined ? {} : { busLevels: options.busLevels }),
    contextFactory: () => {
      if (options.noHost === true) return null;
      const context = new FakeContext(options.sampleRate ?? AUDIO_ASSET_SAMPLE_RATE, {
        panner: options.panner,
        legacyPanner: options.legacyPanner,
        decode: options.decode,
        hangResume: options.hangResume,
        synth: options.synth,
      });
      contexts.push(context);
      return context;
    },
  });
  return {
    audio,
    contexts,
    logs,
    urls: net.urls,
    releaseResume: (): void => {
      contexts[0]?.releaseResume();
    },
  };
};

/** The nth context the adapter has built, with a failure message that says so instead of a `TypeError`. */
const built = (rig: Rig, index = 0): FakeContext => {
  const context = rig.contexts[index];
  if (context === undefined) throw new Error(`the adapter built no context number ${index + 1}`);
  return context;
};

/** Let the adapter's asset chains run: a cue's nodes appear a few microtasks after the call. */
const settle = (): Promise<void> => new Promise((resolve) => setTimeout(resolve, 0));

/** A panner attenuation field's number, whichever way this host spells it (`AudioParam` or bare number). */
const numberOf = (slot: AudioParamLike | number | undefined): number | undefined =>
  typeof slot === "number" ? slot : slot?.value;

/** The lines out of `rig.logs` that mention something — how every "it logs it once" assertion reads. */
const linesAbout = (rig: Rig, needle: string): string[] => rig.logs.filter((line) => line.includes(needle));

// Any `cue.*` / `bark.*` / `char.*` string is a legal id (`@rbr2/shared`'s template-literal brands), so these are
// ordinary names rather than casts — the same freedom `docs/context/07_TECH_ARCHITECTURE.md` gives callers.
const CUE = "cue.impact";
const THEME = "cue.theme_store";
const BATTLE = "cue.battle";
const BARK = "bark.alert";
const ROGER = "char.roger";

describe("the user-gesture gate", () => {
  it("reads the AudioContext global only when unlock() asks for it", async () => {
    // Built on the *default* factory — the one `apps/web` boots with — so this is the real seam rather than a fake:
    // a constructor that reached the global would build a context in the pre-gesture window, which is the exact
    // thing `packages/shared/src/audio.ts` forbids and the autoplay warning AUD-001 exists to avoid.
    const reads: string[] = [];
    Object.defineProperty(globalThis, "AudioContext", {
      configurable: true,
      get: (): undefined => {
        reads.push("AudioContext");
        return undefined;
      },
    });
    try {
      const audio = new AudioAdapter({
        fetchImpl: fakeFetch("ok").fetch,
        logger: { warn: (): void => undefined }, // the degraded-mode line this path writes is not what this test is about
      });
      expect(reads).toEqual([]);
      expect(audio.unlocked).toBe(false);
      // D1: with no context built, the honest answer is `suspended` — the same thing `MockAudio` reports for a locked
      // adapter, and the wording the boot line and the `audio:` segment print before a gesture.
      expect(audio.status()).toEqual({ unlocked: false, contextState: "suspended", sampleRate: 0, missingAssets: 0 });

      await audio.unlock();
      // `node` has no WebAudio, so the honest outcome is a logged degraded mode: the gate opened, the host refused.
      expect(reads).toEqual(["AudioContext"]);
      expect(audio.unlocked).toBe(false);
      expect(audio.status().contextState).toBe("suspended");
      audio.dispose();
    } finally {
      Reflect.deleteProperty(globalThis, "AudioContext");
    }
  });

  it("asks for no audio file and builds no voice before the gate opens", async () => {
    const rig = makeRig();
    const audio: IAudio = rig.audio; // the gameplay side only ever sees the interface.
    audio.playCue(CUE);
    audio.playBark(BARK, ROGER);
    audio.setMusic(THEME);
    await settle();
    expect(rig.urls).toEqual([]);
    expect(rig.contexts).toEqual([]);
    expect(rig.audio.activeVoices).toBe(0);
    // The two one-shots are dropped and counted; the track is remembered for later (see the music block).
    expect(rig.audio.droppedBeforeUnlockCount).toBe(2);
    // One line for the whole class of failure, not one per footstep — but the number stays findable.
    expect(linesAbout(rig, "not unlocked")).toHaveLength(1);
  });

  it("builds the mixer once on the first gesture, and only the master reaches the speakers", async () => {
    const rig = makeRig();
    await rig.audio.unlock();
    const context = built(rig);
    expect(rig.contexts).toHaveLength(1);
    expect(context.gains).toHaveLength(AUDIO_BUSES.length);

    const master = context.gains[0];
    const buses = context.gains.slice(1);
    expect(master?.connections).toEqual([context.destination]);
    expect(buses).toHaveLength(AUDIO_BUSES.length - 1);
    expect(buses.every((bus) => bus.connections.length === 1 && bus.connections[0] === master)).toBe(true);
    expect(context.toDestination).toBe(1);

    await rig.audio.unlock();
    expect(rig.contexts).toHaveLength(1);
    expect(context.gains).toHaveLength(AUDIO_BUSES.length);
    // A second gesture is a resume of the context it already has, not a second engine.
    expect(context.resumes).toBe(2);
  });

  it("keeps the game playable and mute on a host with no WebAudio", async () => {
    const rig = makeRig({ noHost: true });
    await rig.audio.unlock();
    await rig.audio.unlock();
    expect(rig.contexts).toEqual([]);
    expect(rig.audio.unlocked).toBe(false);
    expect(linesAbout(rig, "no AudioContext")).toHaveLength(1);
    rig.audio.playCue(CUE);
    await settle();
    expect(rig.urls).toEqual([]);
    expect(rig.audio.status().unlocked).toBe(false);
  });

  it("logs the 48 kHz rule once and serves the pack as MP3 to an off-canon context", async () => {
    const rig = makeRig({ sampleRate: 44100 });
    await rig.audio.unlock();
    expect(linesAbout(rig, "44100")).toHaveLength(1);
    rig.audio.playCue(CUE);
    await settle();
    // Vorbis is the canonical container only for a canonical context; the preferred container flips (06:239, 06:241).
    expect(rig.urls).toEqual(["/assets/audio/cue.impact.mp3"]);
  });

  it("does not claim the device until the browser has granted it", async () => {
    const rig = makeRig({ hangResume: true });
    rig.audio.setMusic(THEME);
    let granted = false;
    const unlocking = rig.audio.unlock().then(() => {
      granted = true;
    });
    await settle();
    const context = built(rig);
    expect(context.gains).toHaveLength(AUDIO_BUSES.length); // the mixer is built…
    expect(granted).toBe(false); // …but `unlock()` has not promised the device yet
    expect(rig.urls).toEqual([]); // and the soundtrack it is holding is still waiting
    rig.releaseResume();
    await unlocking;
    expect(granted).toBe(true);
    await settle();
    expect(rig.urls[0]).toBe("/assets/audio/cue.theme_store.ogg");
  });
});

describe("the mixer", () => {
  it("clamps a level into 0…1 and writes it to that bus's gain, and no other", async () => {
    const rig = makeRig();
    await rig.audio.unlock();
    const context = built(rig);
    rig.audio.setBusLevel("sfx", 2);
    expect(context.gainOf("sfx")).toBe(1);
    rig.audio.setBusLevel("sfx", -3);
    expect(context.gainOf("sfx")).toBe(0);
    rig.audio.setBusLevel("sfx", Number.NaN);
    expect(context.gainOf("sfx")).toBe(0);
    rig.audio.setBusLevel("ambience", 0.4);
    expect(context.gainOf("ambience")).toBeCloseTo(0.4);
    expect(context.gainOf("bark")).toBe(1);
  });

  it("builds the graph already at the levels a settings screen asked for", async () => {
    const rig = makeRig({ busLevels: { music: 0.5, ui: 0.2 } });
    await rig.audio.unlock();
    const context = built(rig);
    expect(context.gainOf("music")).toBeCloseTo(0.5);
    expect(context.gainOf("ui")).toBeCloseTo(0.2);
    expect(context.gainOf("sfx")).toBe(1);
  });

  it("closes the master on mute and hands the authored mix back on unmute", async () => {
    const rig = makeRig({ busLevels: { music: 0.5, sfx: 0.8 } });
    await rig.audio.unlock();
    const context = built(rig);
    rig.audio.setMasterMuted(true);
    expect(context.gainOf("master")).toBe(0);
    // The player's own mix is muted, not forgotten — `IAudio` has no setter to re-author it with.
    expect(context.gainOf("music")).toBeCloseTo(0.5);
    rig.audio.setMasterMuted(false);
    expect(context.gainOf("master")).toBe(1);
    expect(context.gainOf("sfx")).toBeCloseTo(0.8);
  });

  it("pulls the Redbulls bus down and only ducks the music at full separation", async () => {
    const rig = makeRig({ busLevels: { redbulls: 1, music: 0.8 } });
    await rig.audio.unlock();
    const context = built(rig);
    rig.audio.setRedbullsSeparation(1);
    expect(context.gainOf("redbulls")).toBe(0);
    expect(context.gainOf("music")).toBeCloseTo(0.8 * (1 - MUSIC_DUCK_AT_FULL_SEPARATION));
    expect(context.gainOf("sfx")).toBe(1); // the general mix is not part of this rule (06:243)
    expect(context.gainOf("bark")).toBe(1);
    rig.audio.setRedbullsSeparation(0);
    expect(context.gainOf("redbulls")).toBe(1);
    expect(context.gainOf("music")).toBeCloseTo(0.8);
    rig.audio.setRedbullsSeparation(0.5);
    expect(context.gainOf("redbulls")).toBeCloseTo(0.5);
  });

  it("replays mute, separation and levels set before there was a graph to set them on", async () => {
    const rig = makeRig();
    rig.audio.setMasterMuted(true);
    rig.audio.setRedbullsSeparation(1);
    rig.audio.setBusLevel("ui", 0.3);
    await rig.audio.unlock();
    const context = built(rig);
    expect(context.gainOf("master")).toBe(0);
    expect(context.gainOf("redbulls")).toBe(0);
    expect(context.gainOf("ui")).toBeCloseTo(0.3);
  });
});

describe("voices", () => {
  it("routes a cue to sfx, a bark to bark, and an explicit bus to itself", async () => {
    const rig = makeRig();
    await rig.audio.unlock();
    const context = built(rig);
    // One at a time so `sources` is in the order they were asked for: each voice appears when its bytes arrive.
    rig.audio.playCue(CUE);
    await settle();
    rig.audio.playBark(BARK, ROGER);
    await settle();
    rig.audio.playCue(CUE, { bus: "ui" });
    await settle();
    // Barks are on their own bus so the separation rule can pull them without taking the world's sound with them.
    expect(context.sources).toHaveLength(3);
    expect(context.busOf(context.sources[0]?.connections[0])).toBe("sfx");
    expect(context.busOf(context.sources[1]?.connections[0])).toBe("bark");
    expect(context.busOf(context.sources[2]?.connections[0])).toBe("ui");
    expect(context.sources.every((source) => source.startCalls.length === 1)).toBe(true);
    // A voice at unity owns no extra node: the mixer is not padded with pass-through gains.
    expect(context.gains).toHaveLength(AUDIO_BUSES.length);
  });

  it("hangs a non-unity voice gain on its own node between the source and the bus", async () => {
    const rig = makeRig();
    await rig.audio.unlock();
    const context = built(rig);
    rig.audio.playCue(CUE, { gain: 0.5 });
    await settle();
    expect(context.gains).toHaveLength(AUDIO_BUSES.length + 1);
    const voice = context.gains[AUDIO_BUSES.length];
    expect(context.sources[0]?.connections).toEqual([voice]);
    expect(voice?.gain.value).toBeCloseTo(0.5);
    expect(voice?.connections).toEqual([context.nodeOf("sfx")]);
  });

  it("sanitises a playback rate a browser would throw on instead of throwing itself", async () => {
    const rig = makeRig();
    await rig.audio.unlock();
    const context = built(rig);
    rig.audio.playCue(CUE, { playbackRate: -2 });
    rig.audio.playCue(CUE, { playbackRate: Number.NaN });
    rig.audio.playCue(CUE, { playbackRate: 1.5 });
    await settle();
    expect(context.sources.map((source) => source.playbackRate.value)).toEqual([1, 1, 1.5]);
    expect(context.sources.every((source) => source.startCalls.length === 1)).toBe(true);
    expect(linesAbout(rig, "failed unexpectedly")).toEqual([]);
  });

  it("positions a cue through a panner, feeding it to the bus rather than the speakers", async () => {
    const rig = makeRig();
    await rig.audio.unlock();
    const context = built(rig);
    rig.audio.playCue(CUE, {
      positional: { position: { x: 3, y: 0, z: -2 }, refDistance: 2, maxDistance: 40, rolloffFactor: 0.5 },
    });
    await settle();
    const panner = context.panners[0];
    expect(context.sources[0]?.connections).toEqual([panner]);
    expect(panner?.connections).toEqual([context.nodeOf("sfx")]);
    expect([panner?.positionX.value, panner?.positionY.value, panner?.positionZ.value]).toEqual([3, 0, -2]);
    expect(numberOf(panner?.refDistance)).toBe(2);
    expect(numberOf(panner?.maxDistance)).toBe(40);
    expect(numberOf(panner?.rolloffFactor)).toBe(0.5);
  });

  it("still positions a cue on a host whose attenuation fields are plain numbers", async () => {
    // `lib.dom` still describes `refDistance` as a plain number, so every older host is like this one, and a
    // naive `.value` write throws. AUD-001's rule is that no audio failure may take the game down.
    const rig = makeRig({ legacyPanner: true });
    await rig.audio.unlock();
    const context = built(rig);
    rig.audio.playCue(CUE, { positional: { position: { x: 1, y: 0, z: 0 }, refDistance: 2 } });
    await settle();
    const panner = context.panners[0];
    expect(context.panners).toHaveLength(1);
    expect(numberOf(panner?.refDistance)).toBe(2);
    expect(context.busOf(panner?.connections[0])).toBe("sfx");
    expect(rig.audio.pannerFallbacks).toBe(0);
    expect(linesAbout(rig, "failed unexpectedly")).toEqual([]);
  });

  it("plays a positional cue un-positioned, once logged, on a host with no PannerNode", async () => {
    const rig = makeRig({ panner: false });
    await rig.audio.unlock();
    const context = built(rig);
    rig.audio.playCue(CUE, { positional: { position: { x: 1, y: 0, z: 0 } } });
    await settle();
    expect(context.panners).toEqual([]);
    expect(context.busOf(context.sources[0]?.connections[0])).toBe("sfx");
    expect(rig.audio.pannerFallbacks).toBe(1);
    expect(linesAbout(rig, "no PannerNode")).toHaveLength(1);
  });
});

describe("the looping cue voice", () => {
  // PRNK-003's half of D-765. The fire alarm needs one cue that keeps sounding and is then put out at exactly
  // 10.0 s, and `PlayOptions` still has no `loop` field — adding it to `IAudio` is CR-5-4, an Architecture-owned
  // change to `packages/shared/src/audio.ts` that this branch does not make. So the adapter grows the method and
  // the voice handle itself, and a caller that can see them (`isLoopingCuePlayer`) uses them; one that cannot gets
  // the same bytes as a one-shot. What is asserted below is that the loop is *only* a sustained source: same bus,
  // same sanitising, same never-throws rule, and the same put-out path a disposed adapter already drives.
  const BELL = "cue.fire_bell_loop";

  it("sustains what a one-shot would play once, and hands back a handle that puts it out", async () => {
    const rig = makeRig();
    await rig.audio.unlock();
    const context = built(rig);

    const bell = rig.audio.playLoopingCue(BELL);
    await settle();

    const source = context.sources[0];
    expect(context.sources).toHaveLength(1);
    expect(source?.loop).toBe(true); // the one thing the node knows differently from `playCue`
    expect(source?.startCalls).toHaveLength(1);
    expect(context.busOf(source?.connections[0])).toBe("sfx");
    // A looping source never reports `onended` while it plays, so the count comes down on `stop()`, not on end.
    expect(rig.audio.activeVoices).toBe(1);

    bell.stop();
    expect(source?.stopCalls).toHaveLength(1);
    expect(source?.disconnects).toBe(1);
    expect(rig.audio.activeVoices).toBe(0);

    // The handle is idempotent: the shell's timer and any other holder of it cannot put the voice out twice.
    bell.stop();
    expect(source?.stopCalls).toHaveLength(1);
    rig.audio.dispose();
  });

  it("cancels the voice a late buffer would have started when the hand was already closed", async () => {
    // The case D-765 was argued over: the alarm ends at ten seconds and the bell's bytes arrive at eleven.
    const rig = makeRig();
    await rig.audio.unlock();
    const context = built(rig);

    const bell = rig.audio.playLoopingCue(BELL);
    bell.stop(); // the asset is still in flight — nothing has been built yet
    await settle();

    expect(context.sources).toEqual([]);
    expect(rig.audio.activeVoices).toBe(0);
    rig.audio.dispose();
  });

  it("routes the loop onto the bus the caller named, sanitising the rate like `playCue` does", async () => {
    const rig = makeRig();
    await rig.audio.unlock();
    const context = built(rig);

    rig.audio.playLoopingCue(BELL, { bus: "ambience", playbackRate: -2 });
    await settle();

    const source = context.sources[0];
    expect(context.busOf(source?.connections[0])).toBe("ambience");
    expect(source?.playbackRate.value).toBe(1);
    expect(source?.loop).toBe(true);
    expect(linesAbout(rig, "failed unexpectedly")).toEqual([]);
    rig.audio.dispose();
  });

  it("leaves the beds at their authored level, where the same cue as a one-shot ducks them", async () => {
    // An ambience loop would otherwise hold the score down forever, so loops are out of the ducking rule — and
    // the alarm's bell is exactly such a loop.
    const rig = makeRig();
    await rig.audio.unlock();
    const context = built(rig);
    expect(rig.audio.startMusicBed()).toBe(true);
    const layer = context.gains[AUDIO_BUSES.length];
    const authored = layer?.gain.value ?? 0;
    expect(authored).toBeGreaterThan(0);

    rig.audio.playLoopingCue(BELL);
    await settle();
    expect(rig.audio.musicStatus().ducked).toBe(false);
    expect(layer?.gain.value).toBeCloseTo(authored, 6);

    rig.audio.playCue(BELL);
    await settle();
    expect(rig.audio.musicStatus().ducked).toBe(true);
    expect((layer?.gain.value ?? 0)).toBeLessThan(authored);
    rig.audio.dispose();
  });

  it("answers a request made before the gesture with an inert handle, and says so once", () => {
    const rig = makeRig();

    const bell = rig.audio.playLoopingCue(BELL);
    expect(rig.contexts).toEqual([]);
    expect(rig.audio.droppedBeforeUnlockCount).toBe(1);
    expect(linesAbout(rig, "not unlocked yet")).toHaveLength(1);

    // Closing a hand that never opened a voice is not an error, and it does not open a context.
    bell.stop();
    expect(rig.contexts).toEqual([]);
    expect(linesAbout(rig, "not unlocked yet")).toHaveLength(1);
  });

  it("is what `isLoopingCuePlayer` asks for — and an `IAudio` without the method honestly says no", () => {
    const rig = makeRig();
    expect(isLoopingCuePlayer(rig.audio)).toBe(true);
    rig.audio.dispose();
    // The pre-gesture branch of the shell's probe: an `IAudio` that answers nothing but `IAudio` is not a caster.
    const plain = { playCue: (): void => undefined } as unknown as IAudio;
    expect(isLoopingCuePlayer(plain)).toBe(false);
  });
});

describe("assets the pack does not have yet", () => {
  it("logs a missing asset once, naming the id, the reason and every URL it tried", async () => {
    const rig = makeRig({ serve: "missing" });
    await rig.audio.unlock();
    rig.audio.playCue(CUE);
    await settle();
    expect(rig.audio.status().missingAssets).toBe(1);
    expect(rig.audio.missingAssetIds).toEqual([CUE]);
    // Vorbis first at the canonical rate (06:239), and both candidates are always sent.
    expect(rig.urls).toEqual(["/assets/audio/cue.impact.ogg", "/assets/audio/cue.impact.mp3"]);
    const [line] = linesAbout(rig, "no audio file");
    expect(linesAbout(rig, "no audio file")).toHaveLength(1);
    expect(line).toContain(CUE);
    expect(line).toContain("HTTP 404");
    expect(line).toContain("/assets/audio/cue.impact.ogg");
    expect(line).toContain("/assets/audio/cue.impact.mp3");
    // Nothing is built for a sound that does not exist, and the game keeps running without it.
    expect(built(rig).sources).toEqual([]);
    expect(rig.audio.activeVoices).toBe(0);

    rig.audio.playCue(CUE);
    await settle();
    // One round of network per id, not one per footstep.
    expect(rig.urls).toHaveLength(2);
    expect(linesAbout(rig, "no audio file")).toHaveLength(1);
    expect(rig.audio.status().missingAssets).toBe(1);
  });

  it("swallows a network that refuses and a body that will not decode", async () => {
    const offline = makeRig({ serve: "offline" });
    await offline.audio.unlock();
    offline.audio.playCue(CUE);
    await settle();
    expect(offline.audio.status().missingAssets).toBe(1);
    expect(offline.audio.activeVoices).toBe(0);
    expect(linesAbout(offline, "the request for")).toHaveLength(1);

    const corrupt = makeRig({ serve: "ok", decode: "throws" });
    await corrupt.audio.unlock();
    corrupt.audio.playBark(BARK, ROGER);
    await settle();
    expect(corrupt.audio.status().missingAssets).toBe(1);
    expect(linesAbout(corrupt, "did not decode")).toHaveLength(1);
    expect(built(corrupt).sources).toEqual([]);
  });

  it("plays the bytes that arrive, and decodes a cue only once however often it fires", async () => {
    const rig = makeRig();
    await rig.audio.unlock();
    const context = built(rig);
    rig.audio.playCue(CUE);
    rig.audio.playCue(CUE);
    await settle();
    expect(context.decoded).toHaveLength(1);
    // One round of bytes for a cue fired twice: the second voice is built from the buffer it already has.
    expect(rig.urls).toEqual(["/assets/audio/cue.impact.ogg"]);
    expect(rig.audio.activeVoices).toBe(2);
    expect(context.sources).toHaveLength(2);
    expect(context.sources.every((source) => source.buffer !== null)).toBe(true);
    // One-shots do not loop; only the music track does (see the music block).
    expect(context.sources.every((source) => source.loop === false)).toBe(true);
  });

  it("names the speaker in a missing bark's line", async () => {
    const rig = makeRig({ serve: "missing" });
    await rig.audio.unlock();
    rig.audio.playBark(BARK, ROGER);
    await settle();
    const [line] = linesAbout(rig, "no audio file");
    expect(linesAbout(rig, "no audio file")).toHaveLength(1);
    expect(line).toContain(BARK);
    expect(line).toContain(ROGER);
  });
});

describe("the one music track", () => {
  it("loops a track, replaces it without a second copy, and stops it with null", async () => {
    const rig = makeRig();
    await rig.audio.unlock();
    const context = built(rig);
    rig.audio.setMusic(THEME);
    await settle();
    expect(context.sources).toHaveLength(1);
    expect(context.sources[0]?.loop).toBe(true); // the bed loops; a cue does not
    expect(context.busOf(context.sources[0]?.connections[0])).toBe("music");
    expect(rig.urls).toEqual(["/assets/audio/cue.theme_store.ogg"]);

    rig.audio.setMusic(THEME); // the store screen opens, closes and opens again
    await settle();
    expect(context.sources).toHaveLength(1);
    expect(context.sources[0]?.startCalls).toHaveLength(1);
    expect(rig.urls).toHaveLength(1);

    rig.audio.setMusic(BATTLE);
    await settle();
    expect(context.sources).toHaveLength(2);
    expect(rig.urls).toEqual(["/assets/audio/cue.theme_store.ogg", "/assets/audio/cue.battle.ogg"]);
    expect(context.sources[0]?.stopCalls).toHaveLength(1); // the old bed is closed, not left under the new one
    expect(context.sources[1]?.stopCalls).toHaveLength(0);

    rig.audio.setMusic(null);
    await settle();
    expect(context.sources[1]?.stopCalls).toHaveLength(1);
    // Stopped means stopped: nothing is waiting to start the bed again.
    await rig.audio.unlock();
    await settle();
    expect(context.sources).toHaveLength(2);
  });

  it("starts, once, the track a menu asked for before there was a gesture", async () => {
    const rig = makeRig();
    rig.audio.setMusic(THEME);
    rig.audio.setMusic(THEME);
    await settle();
    expect(rig.urls).toEqual([]); // nothing is fetched into a context that does not exist
    await rig.audio.unlock();
    await settle();
    const context = built(rig);
    expect(context.sources).toHaveLength(1); // the last request wins, and it wins only once
    expect(rig.urls).toEqual(["/assets/audio/cue.theme_store.ogg"]);
  });
});

describe("dispose()", () => {
  it("silences every voice, unwires the graph, closes the context, then stays inert", async () => {
    const rig = makeRig();
    await rig.audio.unlock();
    const context = built(rig);
    rig.audio.playCue(CUE);
    rig.audio.playCue(CUE, { bus: "ui" });
    rig.audio.setMusic(THEME);
    await settle();
    expect(context.sources).toHaveLength(3);
    expect(rig.audio.activeVoices).toBe(2); // the music bed is the track's own, not a voice

    rig.audio.dispose();
    expect(context.sources.every((source) => source.stopCalls.length === 1)).toBe(true);
    expect(context.sources.every((source) => source.disconnects >= 1)).toBe(true);
    // The master and every bus leave the graph — the seven gains made at unlock, not the voice nodes.
    expect(context.gains.slice(0, AUDIO_BUSES.length).every((gain) => gain.disconnects >= 1)).toBe(true);
    expect(context.closes).toBe(1);
    expect(rig.audio.activeVoices).toBe(0);
    // D9: locked again, and this is the one place the adapter reports `"closed"` — a context existed and was
    // closed. An adapter that never opened its gate says `"suspended"` instead (D1), because it has nothing to close.
    expect(rig.audio.status()).toEqual({ unlocked: false, contextState: "closed", sampleRate: 0, missingAssets: 0 });

    rig.audio.playCue(CUE);
    rig.audio.setMusic(BATTLE);
    rig.audio.setBusLevel("sfx", 0.5);
    await rig.audio.unlock();
    await settle();
    // Inert: no new nodes, no rebuilt graph, no second close.
    expect(context.sources).toHaveLength(3);
    expect(context.gains).toHaveLength(AUDIO_BUSES.length);
    expect(context.closes).toBe(1);
    expect(rig.contexts).toHaveLength(1);
    rig.audio.dispose();
    expect(context.closes).toBe(1);
  });
});

describe("the loader's own counters", () => {
  it("separates bytes that never arrived from bytes the host refused to decode", async () => {
    const net = fakeFetch("ok");
    const loader = new AudioAssetLoader({ fetchImpl: net.fetch });
    const context = new FakeContext(AUDIO_ASSET_SAMPLE_RATE, { decode: "throws" });
    expect(await loader.load(CUE, context)).toBeNull();
    // Both containers came back — a decode failure is exactly why the fallback candidate exists — and this host
    // could read neither. `okRequests - decodeFailures` is what the overlay would read as "the pack has no file".
    expect(loader.okRequests).toBe(2);
    expect(loader.decodeFailures).toBe(2);
    expect(loader.missingIds).toEqual([CUE]);
    expect(loader.missingReason(CUE)).toContain("did not decode");
  });

  it("asks for Vorbis at the authored rate and MP3 at any other", () => {
    // The canonical container is conditional on the context the pack will actually play through (06:239, 06:241).
    expect(audioAssetCandidates(CUE)).toEqual(["/assets/audio/cue.impact.ogg", "/assets/audio/cue.impact.mp3"]);
    expect(audioAssetCandidates(CUE, 44100)).toEqual(["/assets/audio/cue.impact.mp3", "/assets/audio/cue.impact.ogg"]);
  });
});

/**
 * AUD-002's additions to this file — the exit gate's "nothing is scheduled before the gesture and one bar after it;
 * `duck()` takes the music bus to `0.25` and restores it; mute zeroes master", read at the graph rather than through
 * a fake engine. The beds are D-760's: generated here, in the package, with no asset behind any of it.
 */
describe("the generated beds", () => {
  it("plays nothing at all when nobody asked for a bed", async () => {
    const rig = makeRig();
    await rig.audio.unlock();
    const context = built(rig);
    // The beds are opt-in: a game loop pumping a graph with no bed in it stays silent and builds no voice.
    expect(rig.audio.tickMusic(0)).toBe(0);
    expect(rig.audio.tickMusic(4)).toBe(0);
    expect(context.oscillators).toHaveLength(0);
    expect(rig.audio.musicStatus().playing).toBe(false);
    rig.audio.dispose();
  });

  it("asks for no context and schedules no voice before the gesture", () => {
    const rig = makeRig();
    // The composition root may ask for the score the moment it exists; the honest answer is "queued", not "playing".
    expect(rig.audio.startMusicBed()).toBe(false);
    expect(rig.audio.startAmbienceBed()).toBe(false);
    expect(rig.audio.tickMusic(0)).toBe(0);
    expect(rig.audio.duckMusic({ gain: MUSIC_DUCK_GAIN, holdSec: 0.5 })).toBe(false);
    expect(rig.contexts).toEqual([]);
    expect(rig.audio.musicStatus()).toMatchObject({
      playing: false,
      scorePlaying: false,
      ambiencePlaying: false,
      barsPlayed: 0,
      sourcesActive: 0,
      outputReady: false,
    });
    rig.audio.dispose();
  });

  it("plays the queued beds once the gate opens, one bar per pump, inside one bar of the clock", async () => {
    const rig = makeRig();
    expect(rig.audio.startMusicBed()).toBe(false); // queued behind the gate, exactly as above
    await rig.audio.unlock();
    const context = built(rig);

    // The gate opening replays the request; it does not schedule a note by itself.
    expect(rig.audio.musicStatus()).toMatchObject({ scorePlaying: true, ambiencePlaying: false, barsPlayed: 0 });
    expect(context.oscillators).toHaveLength(0);

    expect(rig.audio.tickMusic(context.currentTime)).toBeGreaterThan(0);
    const onsets = context.oscillators
      .map((oscillator) => oscillator.startCalls[0])
      .filter((when): when is number => when !== undefined);
    expect(onsets.length).toBeGreaterThan(0);
    for (const onset of onsets) {
      // One bar of 4/4 at 92 BPM is 4 / (92 / 60) ≈ 2.609 s, and nothing is placed past it (06:231's grid).
      expect(onset).toBeGreaterThanOrEqual(0);
      expect(onset).toBeLessThan(2.61);
    }
    expect(rig.audio.musicStatus().barsPlayed).toBeGreaterThan(0);
    rig.audio.dispose();
  });

  it("ducks the layer the score owns and puts the authored number back on the same turn", async () => {
    const rig = makeRig();
    await rig.audio.unlock();
    const context = built(rig);
    expect(rig.audio.startMusicBed()).toBe(true);
    // The bed hangs its own fader off the `music` bus, so the duck never touches an authored bus level (AUD-001's
    // mixer rules) and never edits the master either: it is a layer the music owns.
    const layer = context.gains[AUDIO_BUSES.length];
    expect(layer?.connections).toContain(context.nodeOf("music"));
    const authored = layer?.gain.value ?? 0;
    const busLevel = context.gainOf("music");
    const master = context.gainOf("master");
    expect(authored).toBeGreaterThan(0);

    expect(rig.audio.duckMusic({ gain: MUSIC_DUCK_GAIN, holdSec: 1 })).toBe(true);
    expect(layer?.gain.value).toBeCloseTo(authored * MUSIC_DUCK_GAIN, 6);
    expect(rig.audio.musicStatus()).toMatchObject({ ducked: true, duckGain: MUSIC_DUCK_GAIN, playing: true });

    // A second cue inside the hold extends it and cannot dig a deeper hole than the deepest ask.
    expect(rig.audio.duckMusic({ gain: 0.4, holdSec: 1 })).toBe(true);
    expect(layer?.gain.value).toBeCloseTo(authored * MUSIC_DUCK_GAIN, 6);

    rig.audio.restoreMusic();
    expect(layer?.gain.value).toBeCloseTo(authored, 6);
    expect(rig.audio.musicStatus().ducked).toBe(false);
    // Restoring a bed that is already up is a no-op, not a second lift.
    rig.audio.restoreMusic();
    expect(layer?.gain.value).toBeCloseTo(authored, 6);
    // Neither the bus the layer hangs on nor the master above it were part of the duck.
    expect(context.gainOf("music")).toBeCloseTo(busLevel ?? 1, 6);
    expect(context.gainOf("master")).toBeCloseTo(master ?? 1, 6);
    rig.audio.dispose();
  });

  it("keeps mute one path: master goes to zero and the bed keeps its level under it", async () => {
    const rig = makeRig();
    await rig.audio.unlock();
    const context = built(rig);
    rig.audio.startMusicBed();
    const layer = context.gains[AUDIO_BUSES.length];
    const authored = layer?.gain.value ?? 0;

    rig.audio.setMasterMuted(true);
    expect(context.gainOf("master")).toBe(0);
    expect(layer?.gain.value).toBeCloseTo(authored, 6);

    rig.audio.setMasterMuted(false);
    expect(context.gainOf("master")).toBeGreaterThan(0);
    expect(layer?.gain.value).toBeCloseTo(authored, 6);
    rig.audio.dispose();
  });

  it("counts the synthesis a host cannot offer and keeps playing what it can", async () => {
    const rig = makeRig({ synth: false });
    await rig.audio.unlock();
    const context = built(rig);

    expect(rig.audio.startMusicBed()).toBe(true);
    expect(() => rig.audio.tickMusic(0)).not.toThrow();

    expect(context.oscillators).toHaveLength(0);
    expect(rig.audio.musicStatus()).toMatchObject({ scorePlaying: true, sourcesActive: 0 });
    expect(rig.audio.musicStatus().fallbacks).toHaveProperty("oscillator");
    // The game loop is unaffected: the pump still answers with a number, and the status still answers honestly.
    expect(rig.audio.tickMusic(1)).toBe(0);
    rig.audio.dispose();
  });
});

/**
 * **AMB-001** — the room of the zone the player is standing in.
 *
 * Three rules hold this block together. The recipe comes from the zone's own tags, so the adapter is the thing that
 * decides what a corridor sounds like and `apps/web` never names a room. A bed asked for before the first gesture is
 * queued rather than faked (D-580): the `false` means "not audible yet", and `activeZoneAmbience()` may say which
 * room was chosen while refusing to say it is playing. And it is a second room on the same `ambience` fader, never a
 * third layer — `AudioMusicStatus` is the shape `MusicDirector` and the boot overlay already agree on, and this
 * packet does not get to widen it.
 */
describe("the active zone's room", () => {
  /** A corridor, tagged the way a content pack tags one, and a doorway — which is what no tags falls back to. */
  const CORRIDOR = ["ambience:hallway", "primary_route", "locker_bank"];
  const DOORWAY: string[] = [];

  /** The zone bed's own fader: the mixer's seven buses are built first, so the room's is the eighth gain. */
  const roomLayer = (context: FakeContext): FakeGainNode | undefined => context.gains[AUDIO_BUSES.length];

  it("queues the room before the first gesture and names it without claiming it is audible", async () => {
    const rig = makeRig();
    expect(rig.audio.startZoneAmbience("zone.hallway_north_1", CORRIDOR)).toBe(false);
    // No context, so no clock, so no bed — and the status says nothing is playing rather than echoing the request.
    expect(rig.contexts).toEqual([]);
    expect(rig.audio.musicStatus()).toMatchObject({ playing: false, ambiencePlaying: false, outputReady: false });
    expect(rig.audio.activeZoneAmbience()).toEqual({
      zoneId: "zone.hallway_north_1",
      recipeId: "hallway",
      name: HALLWAY_AMBIENCE.name,
      playing: false,
    });
    expect(linesAbout(rig, "queued for the first gesture")).toHaveLength(1);
    rig.audio.dispose();
  });

  it("plays the queued room when the gate opens, on a fader of its own under the ambience bus", async () => {
    const rig = makeRig();
    rig.audio.startZoneAmbience("zone.north_entrance", DOORWAY);
    await rig.audio.unlock();
    const context = built(rig);
    // Untagged, so the default: the school's arrival threshold, which is what tonight's boot zone actually is.
    expect(rig.audio.activeZoneAmbience()).toEqual({
      zoneId: "zone.north_entrance",
      recipeId: "entrance",
      name: ENTRANCE_AMBIENCE.name,
      playing: true,
    });
    expect(rig.audio.musicStatus()).toMatchObject({ playing: true, ambiencePlaying: true, scorePlaying: false });
    // The room hangs one fader off the authored `ambience` bus and never wires itself to the speakers (06:231).
    const layer = roomLayer(context);
    expect(layer?.connections).toContain(context.nodeOf("ambience"));
    expect(layer?.gain.value).toBeGreaterThan(0);
    expect(context.toDestination).toBe(1);
    rig.audio.dispose();
  });

  it("keeps one room per zone, so walking back past a doorway does not stack instruments", async () => {
    const rig = makeRig();
    await rig.audio.unlock();
    const context = built(rig);
    expect(rig.audio.startZoneAmbience("zone.hallway_north_1", CORRIDOR)).toBe(true);
    const builtGains = context.gains.length;
    const layer = roomLayer(context);
    // The same zone asked again — once with the same tags, once with different tags that mean the same room.
    expect(rig.audio.startZoneAmbience("zone.hallway_north_1", CORRIDOR)).toBe(true);
    expect(rig.audio.startZoneAmbience("zone.hallway_north_1", ["ambience:hallway"])).toBe(true);
    expect(context.gains).toHaveLength(builtGains);
    expect(roomLayer(context)).toBe(layer);
    rig.audio.dispose();
  });

  it("swaps the room on a zone change instead of playing two corridors", async () => {
    const rig = makeRig();
    await rig.audio.unlock();
    const context = built(rig);
    expect(rig.audio.startZoneAmbience("zone.hallway_north_1", CORRIDOR)).toBe(true);
    const corridor = roomLayer(context);
    expect(rig.audio.startZoneAmbience("zone.north_entrance", DOORWAY)).toBe(true);
    expect(rig.audio.activeZoneAmbience()).toMatchObject({
      zoneId: "zone.north_entrance",
      recipeId: "entrance",
      playing: true,
    });
    // Leaving is what silences the room the player left: its fader closes and unplugs rather than running on under the
    // new one (`docs/ws8/01_sequence.md:205` wants a stop on zone change, and two corridors is not a crossfade).
    expect(corridor?.gain.value).toBe(0);
    expect(corridor?.connections).toEqual([]);
    expect(rig.audio.musicStatus()).toMatchObject({ ambiencePlaying: true, scorePlaying: false });
    rig.audio.dispose();
  });

  it("counts two rooms as the one ambience layer the status shape already has", async () => {
    const rig = makeRig();
    await rig.audio.unlock();
    const context = built(rig);
    expect(rig.audio.startAmbienceBed()).toBe(true); // AUD-002's hallway, which this packet leaves alone
    expect(rig.audio.startZoneAmbience("zone.hallway_north_1", CORRIDOR)).toBe(true);
    const status = rig.audio.musicStatus();
    // Both beds feed the authored `ambience` fader, so the room is a bit of one field rather than a third layer:
    // `MusicDirector` and the boot overlay read `ambiencePlaying`, and widening that shape is not this packet's call.
    expect(status).toMatchObject({ ambiencePlaying: true, scorePlaying: false, playing: true });
    expect(Object.keys(status)).not.toContain("zonePlaying");
    expect(Object.keys(status)).not.toContain("zoneAmbiencePlaying");
    expect(context.toDestination).toBe(1);
    rig.audio.dispose();
  });

  it("pumps the room off the frame clock and ducks it along with the rest of the music", async () => {
    const rig = makeRig();
    await rig.audio.unlock();
    const context = built(rig);
    expect(rig.audio.startZoneAmbience("zone.hallway_north_1", CORRIDOR)).toBe(true);
    const layer = roomLayer(context);
    const authored = layer?.gain.value ?? 0;
    expect(authored).toBeGreaterThan(0);

    expect(rig.audio.tickMusic(context.currentTime)).toBeGreaterThanOrEqual(0);
    expect(rig.audio.musicStatus().barsPlayed).toBeGreaterThan(0);

    expect(rig.audio.duckMusic({ gain: MUSIC_DUCK_GAIN, holdSec: 1 })).toBe(true);
    expect(layer?.gain.value).toBeCloseTo(authored * MUSIC_DUCK_GAIN, 6);
    expect(rig.audio.musicStatus()).toMatchObject({ ducked: true, duckGain: MUSIC_DUCK_GAIN, ambiencePlaying: true });
    rig.audio.restoreMusic();
    expect(layer?.gain.value).toBeCloseTo(authored, 6);
    expect(rig.audio.musicStatus().ducked).toBe(false);
    // The authored bus fader above the bed took no part: the room goes quiet, the mix the player set does not.
    expect(context.gainOf("ambience")).toBe(1);
    rig.audio.dispose();
  });

  it("drops a queued room when the player leaves before the gate ever opens", async () => {
    const rig = makeRig();
    expect(rig.audio.startZoneAmbience("zone.north_entrance", DOORWAY)).toBe(false);
    rig.audio.stopZoneAmbience();
    expect(rig.audio.activeZoneAmbience()).toBeNull();
    await rig.audio.unlock();
    // The queue went with the request, so opening the gate builds the mixer and nothing else.
    expect(built(rig).gains).toHaveLength(AUDIO_BUSES.length);
    expect(rig.audio.musicStatus()).toMatchObject({ ambiencePlaying: false, playing: false });
    rig.audio.dispose();
  });

  it("unplugs the room on stop, and again on dispose", async () => {
    const rig = makeRig();
    await rig.audio.unlock();
    const context = built(rig);
    expect(rig.audio.startZoneAmbience("zone.hallway_north_1", CORRIDOR)).toBe(true);
    const layer = roomLayer(context);
    rig.audio.stopZoneAmbience();
    expect(rig.audio.activeZoneAmbience()).toBeNull();
    expect(rig.audio.musicStatus()).toMatchObject({ ambiencePlaying: false, playing: false });
    // A stopped zone bed leaves the graph for good — unlike a stopped score bed, which stays built for a restart —
    // because the room it was playing belongs to a zone the player may never come back to.
    expect(layer?.gain.value).toBe(0);
    expect(layer?.connections).toEqual([]);
    expect(() => rig.audio.stopZoneAmbience()).not.toThrow();
    rig.audio.dispose();
    expect(() => rig.audio.startZoneAmbience("zone.north_entrance", DOORWAY)).not.toThrow();
    expect(rig.audio.activeZoneAmbience()).toBeNull();
  });

  it("keeps the room honest on a host that cannot synthesise", async () => {
    const rig = makeRig({ synth: false });
    await rig.audio.unlock();
    expect(rig.audio.startZoneAmbience("zone.hallway_north_1", CORRIDOR)).toBe(true);
    // The room has nowhere to be built, so it degrades to silence: no throw, nothing scheduled, and the game loop
    // is none the worse — the same posture AUD-004 pins for the score on a degraded context.
    expect(() => rig.audio.tickMusic(0)).not.toThrow();
    expect(rig.audio.musicStatus()).toMatchObject({ ambiencePlaying: true, playing: true });
    expect(rig.audio.tickMusic(1)).toBe(0);
    rig.audio.dispose();
  });
});
