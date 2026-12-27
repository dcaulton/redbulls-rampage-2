/**
 * The generated bed: what one pump puts into the graph, and what a duck does to a level (AUD-002).
 *
 * Node, like every unit test in this repo — `vitest.config.ts` runs `node` with no jsdom — so the fake context below
 * **is** the host. It implements the structural WebAudio surface (`../webaudio-types`) the same way
 * `audio-adapter.test.ts`'s does, which keeps every assertion about a graph the bed actually built: which node was
 * created, when it was told to start, what number ended up on which gain. No spy stands in for the arithmetic.
 *
 * What the file exists to protect, in the order the describes run:
 *  - a bed that was never started, and a bed whose lookahead window is full, put nothing in the graph;
 *  - one pump puts in one bar, and a stalled frame loop catches up by at most `MUSIC_MAX_BARS_PER_PUMP`;
 *  - the duck lands on the layer's own gain at `0.25` of rest and never touches the authored bus fader (ALIVE-8);
 *  - repeated ducks extend one hold and keep the deepest gain — there is nothing to release, so nothing can bury the
 *    bed the way a balancing `duck` / `restore` pair can;
 *  - `stop()` leaves no voice running and nothing scheduled after it;
 *  - a host missing oscillators, filters, buffers or ramp methods costs a counted fallback and a log line, never a
 *    throw — the exit gate's "synth fallbacks on missing capabilities without throwing".
 */

import { describe, expect, it } from "vitest";
import type {
  AudioBufferLike,
  AudioBufferSourceLike,
  AudioContextLike,
  AudioNodeLike,
  AudioParamLike,
  BiquadFilterNodeLike,
  BiquadFilterTypeLike,
  GainNodeLike,
  OscillatorNodeLike,
  OscillatorTypeLike,
} from "../webaudio-types";
import { AMBIENCE_TABLE, ambienceBarForLoop } from "./ambience";
import { MUSIC_MAX_BARS_PER_PUMP, MUSIC_START_LEAD_SEC, MusicBed } from "./scheduler";
import { SCORE_TABLE, secondsPerBar } from "./tables";
import { MUSIC_DUCK_GAIN, MUSIC_DUCK_MAX_SEC, MUSIC_LAYER_REST_LEVEL, type MusicLogger } from "./types";

/** Silence — these tests count fallbacks; they do not read the commentary. */
const QUIET: MusicLogger = {
  log: () => {},
  warn: () => {},
};

/** Automation events recorded as text, so a test can assert a ramp happened without matching floats. */
const stamp = (when: number): string => when.toFixed(2);

class FakeParam implements AudioParamLike {
  value: number;
  readonly writes: string[] = [];
  constructor(initial = 0) {
    this.value = initial;
  }
  setValueAtTime(value: number, when: number): void {
    this.value = value;
    this.writes.push(`set ${stamp(when)}`);
  }
  linearRampToValueAtTime(value: number, when: number): void {
    this.value = value;
    this.writes.push(`ramp ${stamp(when)}`);
  }
  cancelScheduledValues(): void {
    this.writes.push("cancel");
  }
}

/** A param as an older or lazier host hands it over: a number, and no automation at all. */
class BareParam implements AudioParamLike {
  value: number;
  constructor(initial = 0) {
    this.value = initial;
  }
}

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

class FakeGain extends FakeNode implements GainNodeLike {
  readonly gain: AudioParamLike;
  constructor(ramps = true) {
    super();
    this.gain = ramps ? new FakeParam(1) : new BareParam(1);
  }
}

class FakeOscillator extends FakeNode implements OscillatorNodeLike {
  type: OscillatorTypeLike = "sine";
  readonly frequency = new FakeParam(0);
  readonly detune = new FakeParam(0);
  readonly startCalls: (number | undefined)[] = [];
  readonly stopCalls: (number | undefined)[] = [];
  onended: (() => void) | null = null;
  start(when?: number): void {
    this.startCalls.push(when);
  }
  stop(when?: number): void {
    this.stopCalls.push(when);
  }
}

class FakeFilter extends FakeNode implements BiquadFilterNodeLike {
  type: BiquadFilterTypeLike = "bandpass";
  readonly frequency = new FakeParam(0);
  readonly Q = new FakeParam(0);
}

class FakeNoiseSource extends FakeNode implements AudioBufferSourceLike {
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
}

/**
 * The host the bed believes it is running in.
 *
 * The three synth factories are declared **optional members**, which is what lets a test `delete` one: the capability
 * cases then describe a context that genuinely does not answer `createOscillator`, rather than a fake with a flag
 * switched on inside it. `ramps: false` is the same trick one level further down, on the `AudioParam`.
 */
class FakeContext implements AudioContextLike {
  readonly destination = new FakeNode();
  readonly sampleRate = 48_000;
  state: "suspended" | "running" | "closed" = "running";
  currentTime = 0;
  readonly gains: FakeGain[] = [];
  readonly oscillators: FakeOscillator[] = [];
  readonly filters: FakeFilter[] = [];
  readonly sources: FakeNoiseSource[] = [];
  private readonly ramps: boolean;

  constructor(options: { ramps?: boolean } = {}) {
    this.ramps = options.ramps ?? true;
  }

  createGain = (): GainNodeLike => {
    const node = new FakeGain(this.ramps);
    this.gains.push(node);
    return node;
  };

  createBufferSource = (): AudioBufferSourceLike => {
    const node = new FakeNoiseSource();
    this.sources.push(node);
    return node;
  };

  createOscillator?: () => OscillatorNodeLike = () => {
    const node = new FakeOscillator();
    this.oscillators.push(node);
    return node;
  };

  createBiquadFilter?: () => BiquadFilterNodeLike = () => {
    const node = new FakeFilter();
    this.filters.push(node);
    return node;
  };

  /** Noise, generated — the only `Math.random` in the package, and the reason there is no byte to licence (D-760). */
  createBuffer?: (numberOfChannels: number, length: number, sampleRate: number) => AudioBufferLike = (
    _numberOfChannels,
    length,
    sampleRate,
  ) => {
    const data = new Float32Array(length);
    return { duration: length / sampleRate, getChannelData: (): Float32Array => data };
  };

  decodeAudioData = async (): Promise<AudioBufferLike> => {
    throw new Error("a generated bed never decodes a byte");
  };

  resume = async (): Promise<void> => {};
  close = async (): Promise<void> => {};
}

/** The authored bus fader the layer hangs off — `AUDIO_BUSES` owns its level, and this file never writes to it. */
function busFader(level = 0.35): FakeGain {
  const bus = new FakeGain();
  bus.gain.value = level;
  return bus;
}

function scoreBed(context: FakeContext, bus: FakeGain = busFader()): MusicBed {
  return new MusicBed(context, bus, { kind: "score", table: SCORE_TABLE, logger: QUIET });
}

function ambienceBed(context: FakeContext, bus: FakeGain = busFader()): MusicBed {
  return new MusicBed(context, bus, {
    kind: "ambience",
    table: AMBIENCE_TABLE,
    barFor: ambienceBarForLoop,
    logger: QUIET,
  });
}

/** The bed's own fader: the first gain the context is asked for, before a single voice exists. */
function layerGain(context: FakeContext): FakeGain {
  const gain = context.gains[0];
  if (gain === undefined) throw new Error("the bed built no layer gain");
  return gain;
}

/** A score bed, started on an idle clock and pumped once: bar 0 is in the graph, bar 1 is not. */
function started(options: { ramps?: boolean } = {}): {
  context: FakeContext;
  bus: FakeGain;
  bed: MusicBed;
  layer: FakeGain;
} {
  const context = new FakeContext(options);
  const bus = busFader();
  const bed = scoreBed(context, bus);
  bed.start(0);
  bed.pump(0);
  return { context, bus, bed, layer: layerGain(context) };
}

describe("an idle bed", () => {
  it("puts nothing in the graph until it is started", () => {
    const context = new FakeContext();
    const bed = scoreBed(context);

    expect(bed.pump(0)).toBe(0);
    expect(bed.pump(30)).toBe(0);
    expect(context.oscillators).toHaveLength(0);
    expect(context.sources).toHaveLength(0);
    expect(bed.status(0).playing).toBe(false);
    expect(bed.cursorBar).toBeNull();
  });

  it("hangs its own fader off the authored bus, and nothing else", () => {
    const context = new FakeContext();
    const bus = busFader();
    const bed = scoreBed(context, bus);

    expect(layerGain(context).connections).toEqual([bus]);
    expect(bed.level).toBe(MUSIC_LAYER_REST_LEVEL);
    expect(bed.tableInfo.tempoBpm).toBe(SCORE_TABLE.tempoBpm);
  });

  it("refuses a second start rather than running two copies of the score", () => {
    const context = new FakeContext();
    const bed = scoreBed(context);

    expect(bed.start(0)).toBe(true);
    expect(bed.start(30)).toBe(false);
    expect(bed.cursorBar).toBe(0);
  });
});

describe("the pump", () => {
  it("schedules one bar, and holds the next one outside the lookahead window", () => {
    const { bed } = started();
    const barSec = secondsPerBar(SCORE_TABLE);

    expect(bed.barsPlayed).toBe(1);
    expect(bed.cursorBar).toBe(1);
    expect(bed.pump(0)).toBe(0);
    expect(bed.barsPlayed).toBe(1);
    expect(bed.pump(barSec)).toBeGreaterThan(0);
    expect(bed.barsPlayed).toBe(2);
  });

  it("caps the catch-up when the frame loop stalls for longer than a bar", () => {
    const { bed } = started();

    bed.pump(60);

    expect(bed.barsPlayed).toBe(1 + MUSIC_MAX_BARS_PER_PUMP);
  });

  it("hands every voice a moment in the future, never the past", () => {
    const { context } = started();
    const starts = context.oscillators.map((oscillator) => oscillator.startCalls[0]);

    expect(starts.length).toBeGreaterThan(0);
    for (const start of starts) {
      expect(typeof start).toBe("number");
      expect(start ?? -1).toBeGreaterThanOrEqual(MUSIC_START_LEAD_SEC);
    }
  });

  it("keeps turning the table: twelve pumps walk the loop without stumbling", () => {
    const context = new FakeContext();
    const bed = scoreBed(context);
    bed.start(0);
    const barSec = secondsPerBar(SCORE_TABLE);

    for (let index = 0; index < 12; index += 1) {
      expect(() => bed.pump(index * barSec)).not.toThrow();
    }

    expect(bed.barsPlayed).toBeGreaterThanOrEqual(10);
    expect(bed.cursorBar).toBe(bed.barsPlayed);
    expect(bed.status(12 * barSec).barsScheduled).toBe(bed.barsPlayed);
  });
});

describe("the duck", () => {
  it("takes the layer to a quarter of rest and leaves the authored bus fader alone", () => {
    const { context, bus, bed, layer } = started();

    expect(layer.gain.value).toBe(MUSIC_LAYER_REST_LEVEL);
    bed.duck({}, 0);

    expect(layer.gain.value).toBeCloseTo(MUSIC_DUCK_GAIN * MUSIC_LAYER_REST_LEVEL, 6);
    expect(bus.gain.value).toBe(0.35);
    const status = bed.status(0);
    expect(status.ducked).toBe(true);
    expect(status.duckGain).toBe(MUSIC_DUCK_GAIN);
    expect(status.level).toBeCloseTo(MUSIC_DUCK_GAIN, 6);
    const writes = (layerGain(context).gain as FakeParam).writes;
    expect(writes.at(-1) ?? "").toContain("ramp");
  });

  it("extends one hold and keeps the deepest gain, so ducks cannot stack", () => {
    const { bed } = started();

    bed.duck({ gain: 0.4, holdSec: 0.2 }, 0);
    // The bed sits at the default duck already, and a shallower ask cannot lift it — `duck` only ever pulls down.
    expect(bed.status(0).level).toBeCloseTo(MUSIC_DUCK_GAIN, 6);

    bed.duck({ gain: 0.1, holdSec: 0.1 }, 0.1);
    expect(bed.status(0.1).level).toBeCloseTo(0.1, 6);

    bed.duck({}, 0.15);
    expect(bed.status(0.2).duckGain).toBe(0.1);
    expect(bed.status(0.45).ducked).toBe(true);
    expect(bed.status(0.5).ducked).toBe(false);
    expect(bed.status(0.5).level).toBeCloseTo(MUSIC_LAYER_REST_LEVEL, 6);
  });

  it("lets the bed back up on the tick it is asked to", () => {
    const { bed, layer } = started();

    bed.duck({}, 0);
    expect(bed.status(0).ducked).toBe(true);

    bed.restore(0);
    expect(bed.status(0).ducked).toBe(false);
    expect(bed.status(0).duckGain).toBe(MUSIC_DUCK_GAIN);
    expect(layer.gain.value).toBeCloseTo(MUSIC_LAYER_REST_LEVEL, 6);
  });

  it("holds for the length of a sound, capped at the ceiling", () => {
    const { bed } = started();

    bed.hold(9, 0);

    expect(bed.status(MUSIC_DUCK_MAX_SEC - 0.05).ducked).toBe(true);
    expect(bed.status(MUSIC_DUCK_MAX_SEC + 0.01).ducked).toBe(false);
  });

  it("does nothing at all to a bed that is not playing", () => {
    const bed = scoreBed(new FakeContext());

    expect(bed.duck({}, 0)).toBe(false);
    expect(bed.hold(1, 0)).toBe(false);
    expect(bed.status(0).ducked).toBe(false);
  });
});

describe("stopping", () => {
  it("stops every voice, unplugs it, and schedules nothing afterwards", () => {
    const { context, bed, layer } = started();
    const voices = [...context.oscillators];
    expect(voices.length).toBeGreaterThan(0);

    bed.stop(1);

    expect(bed.voicesScheduled).toBe(0);
    for (const voice of voices) {
      expect(voice.stopCalls).toHaveLength(1);
      expect(voice.disconnects).toBeGreaterThanOrEqual(1);
    }
    expect(bed.pump(2)).toBe(0);
    expect(bed.pump(60)).toBe(0);
    expect(context.oscillators).toHaveLength(voices.length);
    expect(bed.status(2).playing).toBe(false);
    expect(layer.gain.value).toBe(0);
  });

  it("leaves the layer wired to the bus, so a restart does not build a second path", () => {
    const { bed, layer } = started();

    bed.stop(1);

    expect(layer.connections).toEqual([expect.anything()]);
    expect(layer.disconnects).toBe(0);
  });

  it("dispose unplugs the layer from the graph for good", () => {
    const { bed, layer } = started();

    bed.dispose(0);

    expect(layer.disconnects).toBeGreaterThanOrEqual(1);
    expect(layer.connections).toHaveLength(0);
    expect(bed.status(0).playing).toBe(false);
  });
});

describe("a host that cannot synthesise", () => {
  it("counts a context with no oscillators and keeps the game loop intact", () => {
    const context = new FakeContext();
    delete context.createOscillator;
    const bed = scoreBed(context);
    bed.start(0);

    expect(() => bed.pump(0)).not.toThrow();

    expect(bed.pump(0)).toBe(0);
    expect(bed.fallbacks["oscillator"] ?? 0).toBeGreaterThan(0);
    expect(bed.status(0).playing).toBe(true);
    expect(bed.status(0).voicesScheduled).toBe(0);
  });

  it("plays the room unfiltered, and counts the filter it was not given", () => {
    const context = new FakeContext();
    delete context.createBiquadFilter;
    const bed = ambienceBed(context);
    bed.start(0);

    expect(bed.pump(0)).toBeGreaterThan(0);

    expect(bed.fallbacks["filter"] ?? 0).toBeGreaterThan(0);
    expect(context.filters).toHaveLength(0);
    expect(context.sources.length).toBeGreaterThan(0);
  });

  it("plays the room without its noise swell, and counts the buffer it was not given", () => {
    const context = new FakeContext();
    delete context.createBuffer;
    const bed = ambienceBed(context);
    bed.start(0);

    expect(bed.pump(0)).toBeGreaterThan(0);

    expect(bed.fallbacks["noise"] ?? 0).toBeGreaterThan(0);
    expect(context.oscillators.length).toBeGreaterThan(0);
    expect(context.sources).toHaveLength(0);
  });

  it("steps the envelope on a param with no automation, and counts the fallback once per voice", () => {
    const context = new FakeContext({ ramps: false });
    const bed = scoreBed(context);
    bed.start(0);

    expect(bed.pump(0)).toBeGreaterThan(0);

    expect(bed.fallbacks["envelope"] ?? 0).toBeGreaterThan(0);
    expect(bed.status(0).voicesScheduled).toBeGreaterThan(0);
  });

  it("reports every capability it had to work around, and nothing it did not need", () => {
    const context = new FakeContext();
    delete context.createOscillator;
    delete context.createBuffer;
    const bed = scoreBed(context);
    bed.start(0);
    bed.pump(0);

    expect(Object.keys(bed.fallbacks).sort()).toEqual(["oscillator"]);
  });
});
