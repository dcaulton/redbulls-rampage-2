/**
 * The real `IAudio`: a WebAudio graph behind the same contract `MockAudio` pretends to be.
 *
 * Four rules shape the whole file.
 *
 * **Construction is inert.** `BootFn`s run before the first user gesture (D-580) and `bootGame` builds every
 * engine up front, so constructing this must not create an `AudioContext` (Chrome starts one already suspended
 * and logs a warning), must not fetch, and must not read `window`. Everything browser-shaped is injected or read
 * at call time — the discipline `KeyboardMouseInputSource.attach` keeps.
 *
 * **Nothing in the playback path throws.** `IAudio` documents `playCue`/`playBark`/`setMusic` as "calling this
 * before `unlock()` or with a missing asset must never throw", and the callers are gameplay code — a thrown error
 * from a footstep cue takes the frame with it. So every WebAudio call is guarded by a context check or wrapped,
 * and every failure becomes one log line plus a number in `status()`. `MockAudio` sets the bar: its body for an
 * unknown id is `_missingAssets.add(cueId)` and a counter.
 *
 * **The graph is built once, at unlock.** One `GainNode` per bus (06:231), master feeding `destination`, every
 * voice feeding a bus — see `./audio-buses.ts`. Before unlock there is no graph, which is why bus levels set by a
 * menu interaction are remembered and replayed onto the graph the moment it exists.
 *
 * **Sample rate is a canon rule, not a detail.** 06:241 fixes the pack at 48 kHz and 06:296 repeats it as "No
 * exceptions." Most hosts already run at 48 kHz; a host that does not gets the MP3 container instead of the
 * Vorbis ({@link chooseAudioFormat}) and one log line naming the rate it found.
 *
 * See `docs/packets/AUD-001.md` for the acceptance list, and Q3 there for the autoplay question `unlock()` answers.
 */

import type {
  AudioBus,
  AudioCueId,
  AudioStatus,
  BarkId,
  CharacterId,
  IAudio,
  PlayOptions,
  PositionalParams,
  Vector3,
} from "@rbr2/shared";
import { AudioAssetLoader, AUDIO_ASSET_SAMPLE_RATE, chooseAudioFormat } from "./audio-assets";
import type { FetchLike } from "./audio-assets";
import { BusGraph, clampLevel } from "./audio-buses";
import type { AudioContextFactory } from "./audio-context";
import { defaultAudioContextFactory } from "./audio-context";
import type {
  AudioContextLike,
  AudioNodeLike,
  AudioParamLike,
  GainNodeLike,
  PannerNodeLike,
} from "./webaudio-types";
import { createAmbienceBed } from "./music/ambience";
import {
  ambienceRecipeForZoneTags,
  createZoneAmbienceBed,
  type ZoneAmbienceRecipe,
} from "./music/zone-ambience";
import { MusicBed } from "./music/scheduler";
import type {
  AudioMusicStatus,
  MusicDuckRequest,
  MusicBedStartOptions,
  MusicLayerKind,
  MusicLayerStatus,
  MusicLogger,
} from "./music/types";
import { barForLoop, SCORE_TABLE, secondsPerBar } from "./music/tables";
import type { ActiveZoneAmbience, ZoneAmbienceControls } from "./zone-ambience-controls";

/** The bus `playCue` lands on when the caller does not say. */
const DEFAULT_CUE_BUS: AudioBus = "sfx";
/** The bus `playBark` lands on — never the generic one, so 06:231's separate bus stays meaningful. */
const DEFAULT_BARK_BUS: AudioBus = "bark";
/** The bus `setMusic` loops on. */
const DEFAULT_MUSIC_BUS: AudioBus = "music";

/**
 * How much longer than its own length a one-shot holds the music bed down (AUD-002).
 *
 * The duck is measured from the moment the buffer is in hand, and a sound's decay is the part that still occupies the
 * mix; the cap inside the bed (`MUSIC_DUCK_MAX_SEC`) is what stops a long sting from burying the score.
 */
const CUE_DUCK_TAIL_SEC = 0.15;

/**
 * Which authored fader a bed sits behind (AUD-002).
 *
 * The generated score takes the `music` fader — `AudioBus` in `@rbr2/shared` has no `score` entry, and the score is
 * what that fader is for — while the room takes `ambience`. Neither is the master, and neither is the other.
 */
const BED_BUS: Record<MusicLayerKind, AudioBus> = {
  score: DEFAULT_MUSIC_BUS,
  ambience: "ambience",
};

/**
 * A stand-in for `console.warn` — injectable so the "logs it once" assertions never touch the real console, and a
 * warning rather than a log because everything the adapter has to say is about something not working (D5, and
 * 07:400's "continue silently with a logged warning"). The default sink is `console.warn` on purpose: the repo's
 * `no-console` rule allows `warn` and `error` and nothing else.
 */
export interface AudioLogger {
  warn(message: string, error?: unknown): void;
}

const defaultLogger: AudioLogger = {
  warn: (message: string, error?: unknown): void => {
    if (error === undefined) console.warn(message);
    else console.warn(message, error);
  },
};

/** Everything {@link AudioAdapter} refuses to hard-code. */
export interface AudioAdapterOptions {
  /**
   * How to obtain the `AudioContext`. Defaults to reading `AudioContext` / `webkitAudioContext` off the global at
   * call time, and to a factory returning `null` where neither exists — the degraded path, never a throw.
   */
  readonly contextFactory?: AudioContextFactory;
  /** An already-built loader; takes precedence over {@link fetchImpl} and {@link baseUrl}. */
  readonly assetLoader?: AudioAssetLoader;
  /** Passed to a new {@link AudioAssetLoader}. Defaults to `globalThis.fetch` at call time. */
  readonly fetchImpl?: FetchLike;
  /** Passed to a new {@link AudioAssetLoader}. Defaults to `/assets/audio`. */
  readonly baseUrl?: string;
  /** Bus levels to build the graph with — the shape a settings screen will hand over. */
  readonly busLevels?: Partial<Record<AudioBus, number>>;
  /** Defaults to `console`. */
  readonly logger?: AudioLogger;
}

/** A track asked for before the graph existed, kept so `unlock()` can start it. */
interface PendingMusic {
  readonly cueId: AudioCueId;
  readonly options: PlayOptions;
}

/** Any node this adapter stops and disconnects — an `AudioBufferSourceNode`, structurally. */
type Voice = AudioNodeLike & {
  stop(when?: number): void;
  onended?: (() => void) | null;
};

/**
 * The music seam {@link AudioAdapter} adds on top of `IAudio` (AUD-002).
 *
 * `IAudio` is Architecture-owned and unchanged, so the two beds are **additive** members on this class — which makes
 * them invisible to anything typed as `IAudio`, and `apps/web`'s composition root has an `IAudio`: `resolveAudio()`
 * may hand back `MockAudio`. This interface is what that probe has a name, and what {@link isMusicBedControls}
 * narrows to. `MusicDirector`'s `MusicBedPort` in `@rbr2/game-core` declares the same members structurally — that
 * package may not import this one (AUD-002 DEV-3) — and narrowing through the guard is what bridges the two: the
 * port's members are all optional, and a structural type with no required member rejects an unrelated object.
 */
export interface MusicBedControls {
  /** Start the score bed on the `music` fader; `false` when there is no graph to start it into. */
  startMusicBed(options?: MusicBedStartOptions): boolean;
  stopMusicBed(): void;
  /** Start the room bed on the `ambience` fader; same unlock rule as the score. */
  startAmbienceBed(options?: MusicBedStartOptions): boolean;
  stopAmbienceBed(): void;
  /** Pull both beds down; returns whether anything was ducked. */
  duckMusic(request?: MusicDuckRequest): boolean;
  /** Bring both beds back now. */
  restoreMusic(): void;
  /** Advance the beds' lookahead on the **context clock** — once per rendered frame, from the composition root. */
  tickMusic(now?: number): number;
  /** What is playing, at what tempo, at what level. */
  musicStatus(): AudioMusicStatus;
}

/**
 * Whether the `IAudio` in hand can run beds — the runtime form of "this is the adapter, not a fake".
 *
 * Checks all eight members rather than the first: a half-built fake that could start a bed but not report one would
 * let the boot debug line claim a bed it cannot describe, and the reason this seam is probed at all is so the shell
 * can tell "quiet" from "broken". `MockAudio` fails it and the shell's music path goes inert — no throw, no
 * pretending, per AUD-001 D5.
 */
export function isMusicBedControls(audio: object): audio is MusicBedControls {
  const candidate = audio as Partial<MusicBedControls>;
  return (
    typeof candidate.startMusicBed === "function" &&
    typeof candidate.stopMusicBed === "function" &&
    typeof candidate.startAmbienceBed === "function" &&
    typeof candidate.stopAmbienceBed === "function" &&
    typeof candidate.duckMusic === "function" &&
    typeof candidate.restoreMusic === "function" &&
    typeof candidate.tickMusic === "function" &&
    typeof candidate.musicStatus === "function"
  );
}

/**
 * A voice this adapter started and can silence again (PRNK-003).
 *
 * `IAudio.playCue` returns `void`, so a voice that has begun had no off switch — `CR-5-4` asks Architecture for
 * `PlayOptions.loop` plus a handle on the interface itself. Until that lands the handle is what this class offers
 * through {@link LoopingCuePlayer}, and it is the shape `CR-5-4`'s snippet proposes, so the day the interface grows
 * the member nothing here has to be rethought.
 */
export interface AudioVoiceHandle {
  /**
   * Silence the voice, or cancel it if the asset has not arrived yet.
   *
   * Idempotent, and it never throws: a handle whose cue was dropped (no graph, missing asset, an adapter since
   * disposed) has nothing to stop, and saying so by returning quietly is the whole point of a handle.
   */
  stop(): void;
}

/**
 * The looping-cue seam {@link AudioAdapter} adds on top of `IAudio` (PRNK-003).
 *
 * Same reasoning as {@link MusicBedControls}: `IAudio` is Architecture-owned, so the capability lives on the class
 * and the composition root probes for it. That probe is what lets `apps/web` keep `IAudio` as the type it passes
 * around — `resolveAudio()` may hand back `MockAudio`, which has no looping seam at all, and a shell holding one has
 * to be able to tell "the bell is a one-shot here" from "the bell is broken".
 */
export interface LoopingCuePlayer {
  /**
   * Start `cueId` sustaining — its buffer end to end, forever — and hand back the thing that stops it.
   *
   * Nothing about the request throws: every failure this class already logs for `playCue` (no graph yet, unknown
   * bus, missing asset) is reported the same way here, and the handle comes back inert rather than absent.
   */
  playLoopingCue(cueId: AudioCueId, options?: PlayOptions): AudioVoiceHandle;
}

/**
 * Whether the `IAudio` in hand can sustain a cue — the runtime form of "this is the adapter, not a fake".
 *
 * One member, not a suite: unlike the beds there is no status to lie about. A handle that stops nothing is still a
 * handle, and the caller's fallback (play the cue once) is available whether or not the probe passes.
 */
export function isLoopingCuePlayer(audio: object): audio is LoopingCuePlayer {
  return typeof (audio as Partial<LoopingCuePlayer>).playLoopingCue === "function";
}

/**
 * The `IAudio` the shipped game runs on.
 *
 * The class also exposes the read-only counters the boot overlay and the tests need — `requestedUrls`,
 * `missingAssetIds`, `activeVoices` — because "it logs it once, including the request it tried" is an acceptance
 * criterion, and a criterion nobody can observe is not one.
 *
 * AMB-001 adds the third capability seam, {@link ZoneAmbienceControls}: the room under the **active zone**, chosen
 * from the zone's own tags (`./music/zone-ambience.ts`). It is a separate bed from the AUD-002 hallway on purpose —
 * `MusicDirector` owns the hallway's start and stop, and a zone's room is the shell's business.
 */
export class AudioAdapter implements IAudio, MusicBedControls, LoopingCuePlayer, ZoneAmbienceControls {
  private readonly contextFactory: AudioContextFactory;
  private readonly loader: AudioAssetLoader;
  private readonly logger: AudioLogger;

  /** Set when no context could be had, so the reason is logged once rather than per cue. */
  private unsupported = false;
  private disposed = false;

  private context: AudioContextLike | null = null;
  private buses: BusGraph | null = null;

  /** Levels asked for before the graph existed, replayed onto it at unlock. */
  private readonly pendingLevels = new Map<AudioBus, number>();
  private muted = false;
  private separation = 0;

  /** The one looping music voice, the track it is playing, and any track asked for before unlock. */
  private musicVoice: Voice | null = null;
  private musicId: AudioCueId | null = null;
  private pendingMusic: PendingMusic | null = null;

  /**
   * The two runtime beds (AUD-002), each hanging its own fader off the bus it belongs to. `null` means "never started
   * since the last unlock"; a bed the game stopped stays built and silent, so restarting it cannot double the graph.
   */
  private scoreBed: MusicBed | null = null;
  private ambienceBed: MusicBed | null = null;
  /**
   * The room under the active zone (AMB-001), on the same `ambience` fader as the hallway bed above. A third field
   * rather than a re-use of `ambienceBed` because `MusicDirector` starts and stops that one, and a zone's room
   * follows the shell's boot zone — one owner each, or the two fight over one gain.
   */
  private zoneBed: MusicBed | null = null;
  /** What `zoneBed` is playing for, so a re-ask for the same zone keeps the bed and a new zone swaps the room. */
  private zoneId: string | null = null;
  private zoneRecipe: ZoneAmbienceRecipe | null = null;
  /** The zone bed asked for before unlock, replayed onto the graph with the others. */
  private pendingZoneAmbience: { readonly zoneId: string; readonly tags: readonly unknown[] | null } | null = null;
  /** Beds asked for before unlock, started when the graph arrives — the {@link setMusic} rule, applied to the beds. */
  private pendingBeds: Partial<Record<MusicLayerKind, boolean>> = {};
  /** Host capabilities the beds' synths were missing, by name, counted across both layers. */
  private readonly musicFallbacks = new Map<string, number>();

  /**
   * The adapter's one-method logger, widened to what a bed asks for.
   *
   * Both halves route to `warn`, because in this class every line means something did not work. The beds' running
   * commentary — a loop turning around — arrives through `log`, which is why the two are separate methods.
   */
  private readonly musicLogger: MusicLogger = {
    log: (message: string, ...args: unknown[]): void => {
      this.logger.warn(message, args[0]);
    },
    warn: (message: string, ...args: unknown[]): void => {
      this.logger.warn(message, args[0]);
    },
  };

  /** Every one-shot voice still running, so `dispose()` can silence them. */
  private readonly active = new Set<Voice>();

  /** Keys of log lines already written — the once-per-each rule behind every `logOnce` call. */
  private readonly logged = new Set<string>();
  private droppedBeforeUnlock = 0;
  private positionalFallbacks = 0;

  constructor(options: AudioAdapterOptions = {}) {
    this.contextFactory = options.contextFactory ?? defaultAudioContextFactory();
    this.loader =
      options.assetLoader ??
      new AudioAssetLoader({ fetchImpl: options.fetchImpl, baseUrl: options.baseUrl });
    this.logger = options.logger ?? defaultLogger;
    for (const [bus, level] of Object.entries(options.busLevels ?? {})) {
      this.pendingLevels.set(bus as AudioBus, clampLevel(level));
    }
  }

  /** Whether the gate is open: a gesture has been answered with a context that is still alive. */
  get unlocked(): boolean {
    return this.context !== null && this.context.state !== "closed";
  }

  /**
   * Create and resume the `AudioContext`. Call it from a real user gesture (D-580) — see `./audio-context.ts`.
   *
   * Idempotent, and the idempotency is not dead code: a tab that lost audio focus comes back through this same
   * gesture, and a second call resumes the context it already has rather than building a second one. It never
   * rejects — a rejected promise handed to a click handler is an unhandled rejection, a worse bug than a silent
   * game.
   */
  async unlock(): Promise<void> {
    if (this.disposed) {
      this.logOnce("unlock-after-dispose", "unlock() was called after dispose(); this audio engine is off");
      return;
    }
    const existing = this.context;
    if (existing !== null) {
      await this.resume(existing);
      this.startPendingMusic();
      this.startPendingBeds();
      return;
    }
    if (this.unsupported) return;

    let context: AudioContextLike | null;
    try {
      context = this.contextFactory();
    } catch (error) {
      this.unsupported = true;
      this.logger.warn("creating an AudioContext threw, so audio is off for this session", error);
      return;
    }
    if (context === null) {
      this.unsupported = true;
      this.logger.warn(
        "this browser offers no AudioContext, so every cue, bark and track will be logged silence — " +
          "the game stays playable and mute",
      );
      return;
    }

    this.context = context;
    const levels: Partial<Record<AudioBus, number>> = {};
    for (const [bus, level] of this.pendingLevels) levels[bus] = level;
    this.buses = new BusGraph(context, { levels });
    this.logSampleRate(context);
    // A menu can mute or move the separation slider before the first gesture; those calls were remembered, so
    // they land here rather than having been thrown away.
    this.buses.setMuted(this.muted);
    this.buses.setSeparation(this.separation);
    await this.resume(context);
    this.startPendingMusic();
    this.startPendingBeds();
  }

  /** The counters the audio UI reads — see `AudioStatus` in `@rbr2/shared`. */
  status(): AudioStatus {
    const context = this.context;
    return {
      unlocked: this.unlocked,
      contextState: this.contextState(),
      sampleRate: context === null ? 0 : context.sampleRate,
      missingAssets: this.loader.missingCount,
    };
  }

  /**
   * What the host's context reports — or `"suspended"` while there is not one to ask.
   *
   * `AudioContextState` has no member for "the gesture gate has not fired yet", and the pre-gesture state *is*
   * suspended, so that is what an unbuilt graph reports (AUD-001 D1, and the same answer `@rbr2/testing`'s
   * `MockAudio` gives for a locked adapter). `"closed"` stays reserved for a context that existed and was closed —
   * a host with no WebAudio at all still reads `unlocked: false`, and the degraded-mode line says who refused.
   */
  private contextState(): AudioContextLike["state"] | "closed" {
    if (this.disposed) return "closed";
    const context = this.context;
    return context === null ? "suspended" : context.state;
  }

  /** The one place `resume()` is awaited — a refusal to grant audio is a log line, never a rejection. */
  private async resume(context: AudioContextLike): Promise<void> {
    try {
      await context.resume();
    } catch (error) {
      this.logger.warn("the browser has not granted audio yet; resume() refused", error);
    }
  }

  /**
   * One line if this host's context does not run at the rate the pack is authored at (06:241, 06:296).
   *
   * There is nothing to fix at runtime — the loader has already chosen the MP3 container over the Vorbis — so the
   * log exists to make the quality compromise visible to whoever is holding the mix, and to the test that proves
   * the rule is read from the context rather than assumed.
   */
  private logSampleRate(context: AudioContextLike): void {
    if (context.sampleRate === AUDIO_ASSET_SAMPLE_RATE) return;
    this.logger.warn(
      `the AudioContext runs at ${context.sampleRate} Hz but the audio pack is authored at ` +
        `${AUDIO_ASSET_SAMPLE_RATE} Hz (06:241), so assets are served as ${chooseAudioFormat(context.sampleRate)} ` +
        "instead of Vorbis and every voice is resampled by the browser",
    );
  }

  /** Set a bus's authored level — `0…1`, idempotent, and it survives a mute. */
  setBusLevel(bus: AudioBus, level: number): void {
    if (this.disposed) return;
    const clamped = clampLevel(level);
    // Remembered even once the graph exists: this is the level a settings screen will read back, and it is the
    // level a mute restores to (06:231's buses keep their authored levels across a master mute).
    this.pendingLevels.set(bus, clamped);
    this.buses?.setLevel(bus, clamped);
  }

  /** Zero the master only. Per-bus levels are untouched and come back on unmute. */
  setMasterMuted(muted: boolean): void {
    if (this.disposed) return;
    this.muted = muted;
    this.buses?.setMuted(muted);
  }

  /**
   * Move the two gangs apart: 0 = both audible, 1 = the redbulls bus closed so the player band is clear.
   *
   * See `BusGraph.applySeparation` for what this does to the music bed, and `docs/packets/AUD-001.md` Q5 for the
   * bus it uses to do it.
   */
  setRedbullsSeparation(separation01: number): void {
    if (this.disposed) return;
    const clamped = clampLevel(separation01);
    this.separation = clamped;
    this.buses?.setSeparation(clamped);
  }

  /** One-shot on the `sfx` bus (or `options.bus`). Never throws; a missing asset becomes one log line. */
  playCue(cueId: AudioCueId, options: PlayOptions = {}): void {
    this.play(cueId, options, DEFAULT_CUE_BUS, false);
  }

  /**
   * **PRNK-003** — the cue keeps ringing until the handle is stopped, which is what `cue.fire_bell_loop` asks for.
   *
   * `packages/content/json/cues/prank_effects.json` authors `"loop": true` on that record; `prank-audio-wiring`
   * reads the flag and routes the cue here instead of `playCue` when the host supports it. The bus is still the
   * record's own choice — `cue.fire_bell_loop` is authored onto `ambience`, and this method does not overrule it.
   * Like every loop in this class it does **not** duck the music beds: `duckBedsFor` excludes loops, because a
   * sustained alarm would otherwise hold the score down for as long as it played.
   */
  playLoopingCue(cueId: AudioCueId, options: PlayOptions = {}): AudioVoiceHandle {
    return this.startVoice(cueId, options, DEFAULT_CUE_BUS, true);
  }

  /**
   * One-shot on the `bark` bus — never the generic one, because 06:231 gives barks their own bus precisely so the
   * mix can move them apart from footsteps without either following the other.
   *
   * `speaker` does not change the URL: the pack names a bark by its line, not by its throat, and per-speaker
   * variants are an open question (`docs/packets/AUD-001.md` Q1/Q2). It does name the voice in the log line the
   * missing-asset rule requires, so "bark.alert is missing" arrives as "bark.alert, spoken by char.roger".
   */
  playBark(barkId: BarkId, speaker: CharacterId, options: PlayOptions = {}): void {
    this.play(barkId, options, DEFAULT_BARK_BUS, false, `spoken by ${speaker}`);
  }

  /**
   * Replace the one looping music track, or stop it with `null`.
   *
   * Asking twice for the same track is a no-op rather than two copies of the soundtrack in phase opposition, and
   * asking for a different one silences the old first — `MockAudio.setMusic` has the same three branches, and a
   * real engine that diverges from them would make every future music test ambiguous.
   *
   * Called before `unlock()` the request is remembered and starts with the graph, so a menu that starts the
   * soundtrack on load still gets it after the first gesture.
   */
  setMusic(cueId: AudioCueId | null, options: PlayOptions = {}): void {
    if (this.disposed) return;
    if (cueId === null) {
      this.pendingMusic = null;
      this.stopMusic();
      return;
    }
    if (this.musicId === cueId || this.pendingMusic?.cueId === cueId) return;
    this.stopMusic();
    this.pendingMusic = { cueId, options };
    const context = this.context;
    if (context === null || this.buses === null) return; // `startPendingMusic()` will pick it up at unlock.
    this.startMusic(cueId, options, context);
  }

  /** Silence everything, disconnect the graph, close the context. Idempotent; later calls are inert. */
  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.stopMusic();
    this.stopBeds();
    for (const voice of [...this.active]) stopVoice(voice);
    this.active.clear();
    this.pendingMusic = null;
    this.buses?.dispose();
    this.buses = null;
    const context = this.context;
    this.context = null;
    if (context === null) return;
    // A context that is already closed rejects, and closed is the state this method was trying to reach.
    void context.close().catch(() => undefined);
  }

  /** How many one-shot voices are still playing — the number a debug line and the dispose test both want. */
  get activeVoices(): number {
    return this.active.size;
  }

  /** Ids with no audio file, in the order they went missing — `AudioStatus.missingAssets` with the names. */
  get missingAssetIds(): readonly string[] {
    return this.loader.missingIds;
  }

  /** Candidate URLs asked for so far — "the request it tried is visible", straight from the loader. */
  get requestedUrls(): readonly string[] {
    return this.loader.requestedUrls;
  }

  /** How many positional voices had to play un-positioned because this host has no panner. */
  get pannerFallbacks(): number {
    return this.positionalFallbacks;
  }

  /**
   * How many cues were asked for before the gate opened.
   *
   * They are dropped — there is no graph to play them on — but the count stays visible, because "one log line
   * instead of one per footstep" is only a good trade if the number of footsteps is still findable.
   */
  get droppedBeforeUnlockCount(): number {
    return this.droppedBeforeUnlock;
  }

  /**
   * The one playback path every cue, bark and track goes through.
   *
   * `note` exists only for the missing-asset sentence (a bark names its speaker); it never reaches the URL.
   */
  private play(id: string, options: PlayOptions, defaultBus: AudioBus, loop: boolean, note = ""): void {
    this.startVoice(id, options, defaultBus, loop, note);
  }

  /**
   * `play`, keeping the voice.
   *
   * The handle is filled in when the asset arrives, because that is when a voice exists — and that gap is the case
   * it has to survive: an alarm that ends at ten seconds while the bell's bytes arrive at eleven. A `stop()` before
   * the buffer lands therefore cancels the voice instead of starting one only to silence it, and a handle from a
   * request this class dropped (no graph yet, unknown bus, missing asset, adapter since disposed) is inert from
   * birth rather than absent, so the caller never has to branch on `undefined`.
   */
  private startVoice(
    id: string,
    options: PlayOptions,
    defaultBus: AudioBus,
    loop: boolean,
    note = "",
  ): AudioVoiceHandle {
    let voice: Voice | null = null;
    let stopRequested = false;
    const handle: AudioVoiceHandle = {
      stop: (): void => {
        stopRequested = true;
        const started = voice;
        if (started === null) return;
        voice = null;
        // Left off the active set here rather than waiting for `onended`, which a looping source never reports
        // while it plays: `activeVoices` is the number the boot overlay and the dispose tests read.
        this.active.delete(started);
        stopVoice(started);
      },
    };
    if (this.disposed) return handle;
    const context = this.context;
    const buses = this.buses;
    if (context === null || buses === null) {
      this.droppedBeforeUnlock += 1;
      // One line for the whole class of failure — footsteps before a gesture would otherwise write a new line
      // every frame — naming the first thing lost and how many more followed it.
      this.logOnce(
        "not-unlocked",
        `audio is not unlocked yet, so "${id}" was dropped; the gate installed by boot opens it on the first ` +
          "pointer or key press",
      );
      return handle;
    }
    const bus = options.bus ?? defaultBus;
    const target = buses.node(bus);
    if (target === undefined) {
      this.logger.warn(`"${id}" asked for the audio bus "${bus}", which does not exist; nothing was played`);
      return handle;
    }
    void this.loader
      .load(id, context)
      .then((buffer) => {
        if (buffer === null) {
          this.logMissing(id, note);
          return;
        }
        // The asset can arrive after the game has been torn down; either way this voice has nowhere to go.
        if (this.disposed || this.context !== context) return;
        // Or the caller stopped the handle while it was still downloading — the ten-second alarm ending before
        // the bell's bytes landed. Starting the voice here would hand back a loop nobody holds a stop for.
        if (stopRequested) return;
        const source = context.createBufferSource();
        source.buffer = buffer;
        source.loop = loop;
        const rate = playbackRateOf(options);
        source.playbackRate.value = rate;
        this.wireVoice(context, source, options, target);
        source.start();
        this.track(source);
        voice = source;
        // AUD-002: a one-shot holds the beds down for its own length. `MusicDirector` ducks for the prank events on
        // the bus, but a footstep or a card flip reaches this class without ever touching one, and 06:193's problem
        // ("a prank SFX would otherwise punch through the music bed") does not care who asked. Loops are excluded —
        // an ambience loop would hold the score down forever — and the hold is capped inside the bed.
        if (!loop) this.duckBedsFor(CUE_DUCK_TAIL_SEC + buffer.duration / rate);
      })
      .catch((error: unknown) => {
        // `load` is built not to reject, so arriving here means a seam misbehaved; that is still no reason to let
        // a cue throw at the gameplay code that asked for it.
        this.logger.warn(`playing "${id}" failed unexpectedly`, error);
      });
    return handle;
  }

  /** source → [panner] → [voice gain] → bus, skipping whichever of the two extras this call does not need. */
  private wireVoice(
    context: AudioContextLike,
    source: AudioNodeLike,
    options: PlayOptions,
    target: AudioNodeLike,
  ): void {
    let node = source;
    const positional = options.positional;
    if (positional !== undefined) {
      const panner = this.makePanner(context, positional);
      if (panner !== null) {
        node.connect(panner);
        node = panner;
      }
    }
    const gain = options.gain;
    if (gain !== undefined && gain !== 1) {
      const voice = context.createGain();
      voice.gain.value = clampLevel(gain);
      node.connect(voice);
      node = voice;
    }
    node.connect(target);
  }

  /**
   * A distance-attenuated panner for these params, or `null` when this host cannot give one.
   *
   * The position always lands on the node when the node exists: `positionX/Y/Z` are the current API and
   * `setPosition` is the one a Safari from a few versions ago still needs, so both spellings are honoured. The
   * attenuation params are optional on the interface and simply do not move on a node that lacks them.
   */
  private makePanner(context: AudioContextLike, positional: PositionalParams): PannerNodeLike | null {
    if (typeof context.createPanner !== "function") {
      this.positionalFallbacks += 1;
      this.logOnce(
        "no-panner",
        "this browser offers no PannerNode, so positional cues play at full level instead of attenuating",
      );
      return null;
    }
    let panner: PannerNodeLike;
    try {
      panner = context.createPanner();
    } catch (error) {
      this.positionalFallbacks += 1;
      this.logger.warn("creating a PannerNode failed, so this cue plays un-positioned", error);
      return null;
    }
    this.setPannerPosition(panner, positional.position);
    this.setDistance(panner, "refDistance", positional.refDistance);
    this.setDistance(panner, "maxDistance", positional.maxDistance);
    this.setDistance(panner, "rolloffFactor", positional.rolloffFactor);
    return panner;
  }

  private setPannerPosition(panner: PannerNodeLike, position: Vector3): void {
    const { x, y, z } = position;
    if (panner.positionX !== undefined && panner.positionY !== undefined && panner.positionZ !== undefined) {
      panner.positionX.value = x;
      panner.positionY.value = y;
      panner.positionZ.value = z;
      return;
    }
    if (panner.setPosition !== undefined) {
      panner.setPosition(x, y, z);
      return;
    }
    this.logOnce("no-panner-position", "this PannerNode accepts no position, so positional cues play un-positioned");
  }

  /**
   * One attenuation field, written whichever way this host spells it.
   *
   * `refDistance`, `maxDistance` and `rolloffFactor` are `AudioParam`s on a current browser and plain numbers on
   * every older one (see {@link PannerNodeLike}), and writing `.value` onto a number throws — so the number spelling
   * is replaced rather than poked, and a node with neither keeps its own default rolloff.
   */
  private setDistance(
    panner: PannerNodeLike,
    field: "refDistance" | "maxDistance" | "rolloffFactor",
    value: number | undefined,
  ): void {
    if (value === undefined) return;
    const slot: AudioParamLike | number | undefined = panner[field];
    if (slot === undefined) return;
    if (typeof slot === "number") {
      (panner as unknown as Record<string, unknown>)[field] = value;
      return;
    }
    slot.value = value;
  }

  /** A voice that has not reported `onended` yet — tracked so `dispose()` can stop it rather than leak it. */
  private track(source: Voice): void {
    this.active.add(source);
    source.onended = (): void => {
      this.active.delete(source);
    };
  }

  /** Begin the looping track, guarded so a stale request cannot start after a newer one replaced it. */
  private startMusic(cueId: AudioCueId, options: PlayOptions, context: AudioContextLike): void {
    const buses = this.buses;
    if (buses === null) return;
    const target = buses.node(options.bus ?? DEFAULT_MUSIC_BUS);
    if (target === undefined) {
      this.logger.warn(`music "${cueId}" asked for the audio bus "${String(options.bus)}", which does not exist`);
      return;
    }
    void this.loader
      .load(cueId, context)
      .then((buffer) => {
        if (buffer === null) {
          this.pendingMusic = null;
          this.logMissing(cueId, "the music track");
          return;
        }
        const pending = this.pendingMusic;
        if (this.disposed || this.context !== context || pending === null || pending.cueId !== cueId) return;
        const source = context.createBufferSource();
        source.buffer = buffer;
        source.loop = true;
        source.playbackRate.value = playbackRateOf(options);
        this.wireVoice(context, source, options, target);
        source.start();
        this.musicVoice = source;
        this.musicId = cueId;
        this.pendingMusic = null;
      })
      .catch((error: unknown) => {
        this.logger.warn(`starting music "${cueId}" failed unexpectedly`, error);
      });
  }

  /** Start whatever `setMusic` asked for before there was a graph, if anything still applies. */
  private startPendingMusic(): void {
    const pending = this.pendingMusic;
    const context = this.context;
    if (pending === null || context === null || this.buses === null) return;
    this.startMusic(pending.cueId, pending.options, context);
  }

  private stopMusic(): void {
    const voice = this.musicVoice;
    this.musicVoice = null;
    this.musicId = null;
    if (voice !== null) stopVoice(voice);
  }

  /**
   * The missing-asset line: once per id, naming the id, what came back, and the URLs that were asked for — the
   * evidence AUD-001's acceptance asks for, since there are no audio bytes to fail in any other way.
   */
  private logMissing(id: string, note: string): void {
    const suffix = note === "" ? "" : ` (${note})`;
    this.logOnce(
      `missing:${id}`,
      `no audio file for "${id}"${suffix}: ${this.loader.missingReason(id) ?? "no request was made"}; ` +
        `tried ${this.loader.missingUrls(id).join(" and ")}`,
    );
  }

  /** Write a line the first time a key comes up, and never again — the once-per-each rule in one place. */
  private logOnce(key: string, message: string, error?: unknown): void {
    if (this.logged.has(key)) return;
    this.logged.add(key);
    this.logger.warn(message, error);
  }

  // ---------------------------------------------------------------------------
  // Runtime music beds (AUD-002)
  //
  // The D-760 score and the night's room are synthesised from `./music/tables.ts`; there is no asset behind either of
  // them and no entry in `AUDIO_CUE_URLS`. Both are additive to `IAudio` — the interface keeps its one looping asset
  // track (`setMusic`), which is untouched — and both feed the `music` / `ambience` faders of `./audio-buses.ts`
  // through a gain of their own, never the master and never each other's fader.
  // ---------------------------------------------------------------------------

  /**
   * Start the score bed.
   *
   * Called before `unlock()` the request is remembered and starts with the graph — the {@link setMusic} rule, and the
   * reason "starts only after the first gesture unlock" is a property of this class rather than of the caller's
   * discipline: before the first gesture there is no clock to put a beat on.
   */
  startMusicBed(options: MusicBedStartOptions = {}): boolean {
    return this.startBed("score", options);
  }

  /** Start the room — sub drone, room tone, one distant rumble every four bars (06:173). Same unlock rule. */
  startAmbienceBed(options: MusicBedStartOptions = {}): boolean {
    return this.startBed("ambience", options);
  }

  /**
   * Silence the score bed, leaving it ready to start again. Idempotent, including before unlock — and the bed stays
   * built, so restarting it does not hang a second path off the bus.
   */
  stopMusicBed(): void {
    this.pendingBeds.score = false;
    this.scoreBed?.stop(this.now());
  }

  /** Silence the room. Idempotent, including before unlock. */
  stopAmbienceBed(): void {
    this.pendingBeds.ambience = false;
    this.ambienceBed?.stop(this.now());
  }

  /**
   * **AMB-001** — put the active zone's room under the game.
   *
   * The recipe is chosen from the zone's own tags (`./music/zone-ambience.ts`), so an arrival at the north doors does
   * not hear a corridor and `apps/web` never names a room. `tags` is the pack's `tags` field as the parser hands it
   * over — `apps/web` holds content records as `Record<string, unknown>`, and this is the place that decides what a
   * string means, which is what keeps this packet out of `packages/content/**` and out of `packages/shared/**`.
   *
   * Asked before `unlock()` the request is queued with the other beds and starts when the graph does, because there
   * is no clock to place a beat on before the first gesture (D-580); the `false` it returns means "not audible yet",
   * not "failed". Asking again for the same zone keeps the bed rather than restarting it, and asking for a different
   * zone stops the room the player left — `docs/ws8/01_sequence.md:205` wants a stop on zone change, not two rooms.
   */
  startZoneAmbience(
    zoneId: string,
    tags: readonly unknown[] | null = null,
    options: MusicBedStartOptions = {},
  ): boolean {
    if (this.disposed) return false;
    const recipe = ambienceRecipeForZoneTags(tags);
    const sameRoom = this.zoneId === zoneId && this.zoneRecipe?.id === recipe.id;
    if (sameRoom && this.zoneBed !== null && this.zoneBed.playing) return true;
    // Leaving is what stops the old room: two zones at once is not a crossfade, it is two corridors.
    if (this.zoneId !== null && !sameRoom) this.stopZoneAmbience();
    this.zoneId = zoneId;
    this.zoneRecipe = recipe;
    if (this.context === null || this.buses === null) {
      this.pendingZoneAmbience = { zoneId, tags: tags ?? null };
      this.logOnce(
        "zone-ambience",
        `the ${recipe.name} ambience for ${zoneId} was asked for before unlock, so it is queued for the first ` +
          "gesture; WebAudio cannot start without a clock, and the game does not pretend otherwise (D-580)",
      );
      return false;
    }
    return this.startZoneBed(recipe, options);
  }

  /**
   * Silence the zone's room and unplug it.
   *
   * Where a stopped score bed stays built, a stopped zone bed is disposed: its layers were chosen for a zone the
   * player has left, and the next room is not the same instrument. Idempotent, and safe before unlock.
   */
  stopZoneAmbience(): void {
    this.pendingZoneAmbience = null;
    this.zoneId = null;
    this.zoneRecipe = null;
    const bed = this.zoneBed;
    if (bed === null) return;
    this.zoneBed = null;
    bed.dispose(this.now());
  }

  /** The room assigned to the active zone, or `null` when none was asked for — what the boot panel prints. */
  activeZoneAmbience(): ActiveZoneAmbience | null {
    const recipe = this.zoneRecipe;
    const activeZone = this.zoneId;
    if (recipe === null || activeZone === null) return null;
    // `playing` is the honest half: a room chosen before the gate opened is the room the player is in, and is not yet
    // a bed. The panel is allowed to say the first and must not say the second (D-580).
    return { zoneId: activeZone, recipeId: recipe.id, name: recipe.name, playing: this.zoneBed?.playing ?? false };
  }

  /**
   * Pull both beds down for `request.holdSec` at `request.gain` — the seam `MusicDirector` plays on when a prank
   * fires, since 06:193 has it that "a prank SFX would otherwise punch through the music bed".
   *
   * Repeated calls extend one hold rather than stack, and the deeper of two requested gains wins the floor; the bed
   * comes back on its own (`music/scheduler.ts`). Returns whether anything was ducked, so a caller can tell "the
   * score went quiet" from "there is no score".
   */
  duckMusic(request: MusicDuckRequest = {}): boolean {
    const now = this.now();
    let ducked = false;
    if (this.scoreBed !== null && this.scoreBed.duck(request, now)) ducked = true;
    if (this.ambienceBed !== null && this.ambienceBed.duck(request, now)) ducked = true;
    if (this.zoneBed !== null && this.zoneBed.duck(request, now)) ducked = true;
    return ducked;
  }

  /** Bring both beds back now rather than at the end of the hold — cutscene over, boss resolved, pause closed. */
  restoreMusic(): void {
    const now = this.now();
    this.scoreBed?.restore(now);
    this.ambienceBed?.restore(now);
    this.zoneBed?.restore(now);
  }

  /**
   * Advance the beds, once per rendered frame, with the **context clock** — `tickMusic(ctx.currentTime)`.
   *
   * `start(when)` and every `AudioParam` ramp are in that time; a beat placed by a frame clock drifts against the
   * graph it is scheduling, which is why `playAtTime` refuses other clocks. The pump is bounded — one bar of
   * lookahead, a capped number of bars per call — so a frame that arrives late gets caught up, not burst.
   *
   * Returns the voices handed to the graph. Nothing happens once disposed, before unlock, or while the context is
   * suspended; the exit gate's "starts only after the first gesture unlock … schedules nothing after" lands here.
   */
  tickMusic(now: number = this.now()): number {
    if (this.disposed) return 0;
    const context = this.context;
    if (context === null || context.state !== "running") return 0;
    let scheduled = 0;
    if (this.scoreBed !== null) scheduled += this.scoreBed.pump(now);
    if (this.ambienceBed !== null) scheduled += this.ambienceBed.pump(now);
    if (this.zoneBed !== null) scheduled += this.zoneBed.pump(now);
    return scheduled;
  }

  /**
   * What is playing, at what tempo, at what level — the fact behind `music: playing (tempo 92, key Dm)` on the boot
   * debug line. It never claims a bed is playing before unlock, after dispose, or after that bed was stopped.
   */
  musicStatus(): AudioMusicStatus {
    const score = this.scoreBed?.status();
    // The hallway bed and the active zone's bed (AMB-001) are one room to everything downstream: they hang off the
    // same `ambience` fader, so the status reports the louder/ducked-of-the-two rather than leaking a third layer
    // into a shape `MusicDirector` and the boot overlay already agree on.
    const ambience = roomStatus(this.ambienceBed?.status(), this.zoneBed?.status());
    return {
      scorePlaying: score?.playing ?? false,
      ambiencePlaying: ambience?.playing ?? false,
      playing: (score?.playing ?? false) || (ambience?.playing ?? false),
      ducked: (score?.ducked ?? false) || (ambience?.ducked ?? false),
      duckGain: duckGainOf(score, ambience),
      tempoBpm: SCORE_TABLE.tempoBpm,
      keyLabel: SCORE_TABLE.keyLabel,
      keyName: SCORE_TABLE.keyName,
      beatsPerBar: SCORE_TABLE.beatsPerBar,
      barsPerLoop: SCORE_TABLE.barsPerLoop,
      secondsPerBar: secondsPerBar(SCORE_TABLE),
      barsPlayed: (score?.barsScheduled ?? 0) + (ambience?.barsScheduled ?? 0),
      sourcesActive: (score?.voicesScheduled ?? 0) + (ambience?.voicesScheduled ?? 0),
      fallbacks: this.musicFallbackCounts,
      outputReady: !this.disposed && this.context !== null && this.context.state === "running",
    };
  }

  /**
   * Host capabilities the beds were missing, by name — the number behind "synth fallbacks are reported in
   * `status()`", and the reason a fake context without oscillators is a passing test rather than a crash.
   */
  get musicFallbackCounts(): Readonly<Record<string, number>> {
    const counts: Record<string, number> = {};
    for (const [name, count] of this.musicFallbacks) counts[name] = count;
    return counts;
  }

  /** Whether the score bed is running — the debug line asks, and `musicStatus().playing` is the union of both. */
  get scoreBedPlaying(): boolean {
    return this.scoreBed !== null && this.scoreBed.playing;
  }

  /** Build the bed for a layer on that layer's fader, or queue the request until the graph exists. */
  private startBed(kind: MusicLayerKind, options: MusicBedStartOptions): boolean {
    if (this.disposed) return false;
    const context = this.context;
    const buses = this.buses;
    if (context === null || buses === null) {
      this.pendingBeds[kind] = true;
      this.logOnce(
        `bed:${kind}`,
        `the ${kind} music bed was asked for before unlock, so it is queued for the first gesture; WebAudio cannot ` +
          "start without one, and the game does not pretend otherwise (D-580)",
      );
      return false;
    }
    let bed = kind === "score" ? this.scoreBed : this.ambienceBed;
    if (bed === null) {
      const bus = BED_BUS[kind];
      const layerGain = buses.node(bus);
      if (layerGain === undefined) {
        this.logger.warn(`there is no "${bus}" audio bus, so the ${kind} music bed cannot play`);
        return false;
      }
      bed = this.buildBed(kind, context, layerGain);
      if (kind === "score") this.scoreBed = bed;
      else this.ambienceBed = bed;
    }
    const started = bed.start(context.currentTime, options);
    if (started) this.pendingBeds[kind] = false;
    return started;
  }

  /** The only difference between the two beds: which table, and which generator turns a bar index into notes. */
  private buildBed(kind: MusicLayerKind, context: AudioContextLike, layerGain: GainNodeLike): MusicBed {
    const onFallback = (name: string): void => {
      this.musicFallbacks.set(name, (this.musicFallbacks.get(name) ?? 0) + 1);
    };
    if (kind === "ambience") {
      return createAmbienceBed(context, layerGain, { logger: this.musicLogger, onFallback });
    }
    return new MusicBed(context, layerGain, {
      kind: "score",
      table: SCORE_TABLE,
      barFor: barForLoop,
      logger: this.musicLogger,
      onFallback,
    });
  }

  /**
   * Build (once) and start the zone's bed on the `ambience` fader (AMB-001).
   *
   * Separate from `startBed` because the zone bed has no `MusicLayerKind` — it is not a third layer to the mix, it is
   * the room the player is in — and because its recipe, not a constant, decides what a bar is made of.
   */
  private startZoneBed(recipe: ZoneAmbienceRecipe, options: MusicBedStartOptions): boolean {
    const context = this.context;
    const buses = this.buses;
    if (context === null || buses === null || this.disposed) return false;
    let bed = this.zoneBed;
    if (bed === null) {
      const layerGain = buses.node(BED_BUS.ambience);
      if (layerGain === undefined) {
        this.logger.warn(`there is no "${BED_BUS.ambience}" audio bus, so the zone ambience bed cannot play`);
        return false;
      }
      bed = createZoneAmbienceBed(recipe, context, layerGain, {
        logger: this.musicLogger,
        onFallback: (name: string): void => {
          this.musicFallbacks.set(name, (this.musicFallbacks.get(name) ?? 0) + 1);
        },
      });
      this.zoneBed = bed;
    }
    const started = bed.start(context.currentTime, options);
    if (started) this.pendingZoneAmbience = null;
    return started;
  }

  /** Replay any bed asked for before the graph existed. Called from `unlock()`, where the clock finally exists. */
  private startPendingBeds(): void {
    for (const kind of ["score", "ambience"] as const) {
      if (this.pendingBeds[kind] !== true) continue;
      this.pendingBeds[kind] = false;
      this.startBed(kind, {});
    }
    const pending = this.pendingZoneAmbience;
    if (pending !== null) {
      this.pendingZoneAmbience = null;
      this.startZoneBed(this.zoneRecipe ?? ambienceRecipeForZoneTags(pending.tags), {});
    }
  }

  /** Unplug both beds and forget the queued requests — the teardown half, called from `dispose()`. */
  private stopBeds(): void {
    const now = this.now();
    this.pendingBeds = {};
    this.scoreBed?.dispose(now);
    this.ambienceBed?.dispose(now);
    this.scoreBed = null;
    this.ambienceBed = null;
    this.pendingZoneAmbience = null;
    this.zoneBed?.dispose(now);
    this.zoneBed = null;
    this.zoneId = null;
    this.zoneRecipe = null;
  }

  /**
   * Hold the beds down for one sound's length, capped inside the bed by `MUSIC_DUCK_MAX_SEC`.
   *
   * The director only sees the events on the bus; a footstep or a card flip reaches this adapter without touching
   * one, and 06:193's problem is the same whoever pressed play. It holds at the default depth so a prank's deeper
   * request still wins the floor, and never touches a bus fader — mute and bus reporting stay as AUD-001 left them.
   */
  private duckBedsFor(holdSec: number): void {
    const now = this.now();
    this.scoreBed?.hold(holdSec, now);
    this.ambienceBed?.hold(holdSec, now);
    this.zoneBed?.hold(holdSec, now);
  }

  /** The context clock, or 0 when there is no context — which is also the case in which no bed can be pumping. */
  private now(): number {
    return this.context?.currentTime ?? 0;
  }
}

/**
 * The two rooms as one layer (AMB-001).
 *
 * The AUD-002 hallway and the active zone's bed hang separate faders off the same `ambience` bus, so the status shape
 * stays what it was: the room is playing when either bed is, ducked when either is, and its counts are the sum. It is
 * `undefined` only when neither exists, which is what keeps `ambiencePlaying: false` honest before unlock.
 */
function roomStatus(
  hallway: MusicLayerStatus | undefined,
  zone: MusicLayerStatus | undefined,
): MusicLayerStatus | undefined {
  const rooms = [hallway, zone].filter((room): room is MusicLayerStatus => room !== undefined);
  if (rooms.length === 0) return undefined;
  if (rooms.length === 1) return rooms[0];
  return {
    kind: "ambience",
    playing: rooms.some((room) => room.playing),
    // The louder of the two is what "the room's level" means when two faders share one bus.
    level: Math.max(...rooms.map((room) => room.level)),
    ducked: rooms.some((room) => room.ducked),
    duckGain: Math.min(...rooms.map((room) => room.duckGain)),
    voicesScheduled: rooms.reduce((total, room) => total + room.voicesScheduled, 0),
    barsScheduled: rooms.reduce((total, room) => total + room.barsScheduled, 0),
  };
}

/**
 * The deeper of two layers' ducks, or `1` when neither is holding one — `AudioMusicStatus.duckGain`, so the number
 * means "how far down the bed is right now" rather than "the last depth somebody asked for".
 */
function duckGainOf(...layers: readonly (MusicLayerStatus | undefined)[]): number {
  let gain = 1;
  let ducked = false;
  for (const layer of layers) {
    if (layer === undefined || !layer.ducked) continue;
    ducked = true;
    gain = Math.min(gain, layer.duckGain);
  }
  return ducked ? gain : 1;
}

/**
 * The rate to play at: `1` unless a usable number was asked for.
 *
 * A negative or non-finite `playbackRate` would reach `AudioBufferSourceNode.start()` and throw there, which is
 * the one place this file's "never throws" rule could break in a browser rather than in a test.
 */
function playbackRateOf(options: PlayOptions): number {
  const rate = options.playbackRate;
  if (rate === undefined) return 1;
  return Number.isFinite(rate) && rate >= 0 ? rate : 1;
}

/**
 * Silence a voice and cut it loose.
 *
 * `stop()` throws on a source that has already finished playing, which is the ordinary case for a one-shot whose
 * `onended` has not been collected yet — hence the empty catch, and the disconnect outside it so the node really
 * does leave the graph either way.
 */
function stopVoice(voice: Voice): void {
  try {
    voice.stop();
  } catch {
    // Already ended.
  }
  voice.disconnect();
}




