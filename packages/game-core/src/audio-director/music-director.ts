/**
 * The music director (AUD-002, D-760 / ALIVE-8).
 *
 * Canon — `docs/00_overview_and_decisions.md` **D-760** ("Music and ambience are synthesised at runtime") and
 * `docs/ws5/01_sequence.md:305`, whose row names the director as one of the two things this packet adds: *"the
 * director lives here, not in the audio package."* The rule it exists to enforce is **ALIVE-8** — *"a
 * `MusicDirector` owns the duck under voice/SFX; there is one mute path; nothing in here touches an asset byte or
 * a licensed file."*
 *
 * What that leaves for this file is small, and the smallness is the point. The score itself — bars, notes,
 * envelopes, the half-bar lookahead — is `packages/audio/src/music/scheduler.ts`, because that is the only thing
 * allowed to hold an `AudioContext` (`eslint.config.js` `SHARED_ONLY`, and `DEV-3`'s browser-free rule for
 * `game-core`, which has no devDependency on `@rbr2/audio` at all). The director's whole job is to answer one
 * question per game event — *should the bed step back now?* — and to hand the answer over as a duck request. It
 * builds no nodes, owns no clock and schedules nothing: the only time-shaped thing it knows is the hold length it
 * passes down.
 *
 * Three things are absent on purpose:
 *
 *   - **no `tick()`.** A duck is caused by an event, not by time passing; the release is timed by the adapter's own
 *     pump (`packages/audio/src/audio-adapter.ts` `tickMusic`), which is where the lookahead lives anyway. So this
 *     system never reaches `boot().loop.systemCount`, and **D-752**'s "tick-free" column stays intact for this row.
 *   - **no duck by bus.** ALIVE-8's exit gate quotes a request shaped `{ bus: "sfx", gain: 0.25, holdSec: 0.35 }`, and
 *     `bus` is a real thing in this contract — it is `PlayOptions.bus`, one of the seven `AudioBus` levels
 *     (`packages/shared/src/audio.ts:15-29`). It is not a member of any *duck*: the beds sit on their own two faders
 *     (**D-760**, 06:207 + 06:231) rather than on `music`, and `duckMusic` takes depth and hold only. So the director
 *     ducks the beds and nothing else; a `bus` field on a duck request would be a knob for a fader this packet never
 *     touches. Flagged in `docs/packets/AUD-002.md` (N-7), not decided here.
 *   - **no volume, no layers, no bus gains.** `setBusGain`/`setMusicVolume` stay the settings screen's; ALIVE-8's
 *     "one mute path" is honoured by forwarding `mute()` straight to the adapter's `setMasterMuted` and keeping no
 *     mute of our own that could fall out of step with it.
 *
 * The seam is declared, not imported (DEV-3): the two ports below are structural twins of `MusicBedControls` in
 * `packages/audio/src/audio-adapter.ts`, narrowed to what this file actually calls. Every member is optional,
 * because `@rbr2/shared`'s `IAudio` (`packages/shared/src/audio.ts:42-59`) has no music row yet — a host that hands
 * over the `MockAudio` stub, or an adapter built before this packet, is a legal host and must degrade to silence
 * rather than to a `TypeError` in the frame loop.
 */

import type { GameEventMap, GameEventListener, Unsubscribe } from "@rbr2/shared";

/**
 * The four events the director listens to — `docs/packets/AUD-002.md` deliverable 6, verbatim. Cutscene ducking is
 * deliberately not among them: `docs/ws5/01_sequence.md:258` puts the cutscene mixer under the director in **WS5-06**,
 * a later row, and a fifth subscription here would be this packet reaching into a workflow that has not asked yet.
 * Flagged as N-8.
 */
export const MUSIC_DIRECTOR_EVENTS = ["audio.sfx", "audio.music", "prank.effect", "prank.reacted"] as const;

/** One of the events the director listens to. */
export type MusicDirectorEventName = (typeof MUSIC_DIRECTOR_EVENTS)[number];

/** The payloads of those four events, taken from the contract rather than restated. */
export type MusicDirectorEventMap = Pick<GameEventMap, MusicDirectorEventName>;

/**
 * The bus, narrowed to the four subscriptions this file makes. `GameEventBus` satisfies it — `on` is the same
 * generic method with a wider name constraint — and a test can hand over an object that records the names it was
 * given, which is how `dispose()` gets proven.
 */
export interface MusicDirectorBusPort {
  on<K extends MusicDirectorEventName>(name: K, listener: GameEventListener<K>): Unsubscribe;
}

/** The twin of `MusicDuckRequest` (`packages/audio/src/audio-adapter.ts`). */
export interface MusicDuckRequest {
  /** Target bed gain as a multiple of the bed's own level; `0.25` is the exit gate's number. */
  readonly gain?: number;
  /** How long the bed holds before the adapter releases it by itself. */
  readonly holdSec?: number;
}

/** The twin of `MusicBedStartOptions`. */
export interface MusicBedStartOptions {
  readonly tempoBpm?: number;
  readonly loopIndex?: number;
  /** A trim on the bed's own fader, not a replacement for it. */
  readonly level?: number;
}

/** The part of `AudioMusicStatus` the director reads. A wider object is assignable to it. */
export interface MusicBedStatusPort {
  readonly playing: boolean;
  readonly ducked: boolean;
  readonly duckGain: number;
  readonly tempoBpm: number;
  readonly keyLabel: string;
}

/**
 * The twin of `MusicBedControls`, every member optional because none of them is on `IAudio` yet (DEV-3). A method
 * that is absent is not an error; it is a bed that is not there.
 */
export interface MusicBedPort {
  startMusicBed?(options?: MusicBedStartOptions): boolean | void;
  stopMusicBed?(): void;
  startAmbienceBed?(options?: MusicBedStartOptions): boolean | void;
  stopAmbienceBed?(): void;
  duckMusic?(request?: MusicDuckRequest): boolean | void;
  restoreMusic?(): void;
  musicStatus?(): MusicBedStatusPort | null | undefined;
  setMasterMuted?(muted: boolean): void;
}

/** A `console`-shaped sink, injected the way `createHudReporter({ logger })` injects one. */
export interface MusicDirectorLogger {
  warn(message?: unknown, ...optional: unknown[]): void;
}

/**
 * What one event does to the bed. `audio.sfx` keeps the exit gate's `0.25`; the prank rows are deeper and longer
 * because a prank beat is a *moment* rather than a footstep, and **06:287**'s "ambience and score duck under bark,
 * they do not close" still holds at `0.18` — a bed that vanishes is the failure that row exists to prevent.
 *
 * Every hold sits inside the adapter's own clamp (`MUSIC_DUCK_MIN_SEC` … `MUSIC_DUCK_MAX_SEC`, 0.05–1.5 s in
 * `packages/audio/src/music/scheduler.ts`). The numbers are decisions rather than canon — the same kind of decision
 * `MUSIC_DUCK_HOLD_SEC` documents at its own definition. No row in `docs/context` sets a duck depth for a prank, so
 * the only honest move was to pick one and say so here.
 */
export const MUSIC_DIRECTOR_DUCKS: Readonly<Record<MusicDirectorEventName, Required<MusicDuckRequest>>> = {
  "audio.sfx": { gain: 0.25, holdSec: 0.35 },
  "audio.music": { gain: 0.25, holdSec: 0.5 },
  "prank.effect": { gain: 0.18, holdSec: 0.9 },
  "prank.reacted": { gain: 0.2, holdSec: 0.7 },
};

/** What `duck()` with no arguments asks for: the exit gate's `0.25` on the default hold. */
export const MUSIC_DIRECTOR_DUCK_DEFAULT: Required<MusicDuckRequest> = {
  gain: 0.25,
  holdSec: MUSIC_DIRECTOR_DUCKS["audio.sfx"].holdSec,
};

/** The director's own accounting, for the debug overlay and for a test that wants counts rather than a spy. */
export interface MusicDirectorSnapshot {
  /** Whether the beds have been asked for; whether they are actually sounding is the adapter's truth. */
  readonly bedsRequested: boolean;
  /** Duck depth in force — from `musicStatus()` when the host can answer, else from this file's own record. */
  readonly ducked: boolean;
  /** The gain of the last duck this director asked for (`1` when nothing is holding). */
  readonly duckGain: number;
  /** The one mute path's state, mirrored from the last `mute()` this director forwarded. */
  readonly muted: boolean;
  /** Ducks applied, including any that landed while nothing was playing. */
  readonly ducks: number;
  /** Releases this director asked for. */
  readonly restores: number;
  /** Which event ducked last, or `null` when nothing has ducked since the last release. */
  readonly lastDuck: MusicDirectorEventName | "duck" | null;
}

export interface MusicDirectorOptions {
  /** The bus to subscribe to. Absent means the director is a duck button with no wiring — legal, and inert. */
  readonly bus?: MusicDirectorBusPort;
  /** The adapter, or anything else with the bed methods. Absent means every call is a no-op that reports `false`. */
  readonly beds?: MusicBedPort;
  /** Re-tunes one row of `MUSIC_DIRECTOR_DUCKS`; a row of `{}` keeps that row's shipped defaults. */
  readonly duckRequests?: Partial<Readonly<Record<MusicDirectorEventName, MusicDuckRequest>>>;
  /** Sink for the port throwing; absent means the message is dropped, not rethrown. */
  readonly logger?: MusicDirectorLogger;
}

/**
 * The one director for the two synthesised beds. Constructed by the composition root, disposed by the composition
 * root, and never reached for by a system that could have ducked itself.
 */
export interface MusicDirector {
  /**
   * Ask for both beds — the score and the ambience, each on its own fader. Idempotent: the second call reports what
   * the first one did without asking the adapter again, because "the bed starts once the gate has opened" is a boot
   * assertion, and a boot that re-asks every frame is a boot that restarts a bed it stopped on purpose.
   */
  start(options?: MusicBedStartOptions): boolean;
  /** Step the beds back. With no argument, the exit gate's `0.25`. Returns whether the port took the request. */
  duck(request?: MusicDuckRequest, reason?: MusicDirectorSnapshot["lastDuck"]): boolean;
  /** Release the duck on the same tick it is called — the gate is *"restores on the same tick, not on a timer"*. */
  restore(): void;
  /** The one mute path (**ALIVE-8**). Idempotent: `mute(true)` twice reaches `setMasterMuted` once. */
  mute(muted: boolean): void;
  /** Release the duck and stop both beds. Subscriptions stay; a stopped director still hears the game. */
  stop(): void;
  /** `stop()`, then release every subscription. Idempotent, and every method after it is inert. */
  dispose(): void;
  /** This file's accounting. Reads the port for the duck depth when the port can answer. */
  snapshot(): MusicDirectorSnapshot;
}

class Director implements MusicDirector {
  private readonly beds: MusicBedPort;
  private readonly logger: MusicDirectorLogger | null;
  private readonly duckFor: Record<MusicDirectorEventName, Required<MusicDuckRequest>>;
  private readonly releases: Unsubscribe[] = [];
  private requested = false;
  private ducked = false;
  private duckGain = 1;
  private muted = false;
  private ducks = 0;
  private restores = 0;
  private lastDuck: MusicDirectorSnapshot["lastDuck"] = null;
  private disposed = false;

  constructor(options: MusicDirectorOptions) {
    this.beds = options.beds ?? {};
    this.logger = options.logger ?? null;
    // Built from the shipped table so a re-tuned row keeps the other half of its own defaults, and so a caller that
    // passes nothing at all is left holding `MUSIC_DIRECTOR_DUCKS`' numbers.
    this.duckFor = {
      "audio.sfx": { ...MUSIC_DIRECTOR_DUCKS["audio.sfx"], ...options.duckRequests?.["audio.sfx"] },
      "audio.music": { ...MUSIC_DIRECTOR_DUCKS["audio.music"], ...options.duckRequests?.["audio.music"] },
      "prank.effect": { ...MUSIC_DIRECTOR_DUCKS["prank.effect"], ...options.duckRequests?.["prank.effect"] },
      "prank.reacted": { ...MUSIC_DIRECTOR_DUCKS["prank.reacted"], ...options.duckRequests?.["prank.reacted"] },
    };
    if (options.bus) {
      // Subscribing is the whole wiring. `prank.effect` comes from the executor's Effect stage
      // (`pranks/executor.ts:247`) and `prank.reacted` from its React stage (`:267`), so the director needs no
      // reference to the prank system at all. `audio.sfx` and `audio.music` (`packages/shared/src/events.ts:93-94`)
      // are published today only by `apps/web/src/boot.ts`'s debug keys — the `cue()` helper and the cycling branch —
      // and by no gameplay system yet, so those two subscriptions wait on whichever row builds a real emitter
      // (AUD-002 N-9). They are subscribed now because deliverable 6 names all four, and an emitter that appears
      // later will need no change here.
      for (const name of MUSIC_DIRECTOR_EVENTS) {
        this.releases.push(options.bus.on(name, (payload) => this.onEvent(name, payload)));
      }
    }
  }

  start(options?: MusicBedStartOptions): boolean {
    if (this.disposed) return false;
    if (this.requested) return this.bedIsUp();
    this.requested = true;
    const score = this.ask("start score bed", () => this.beds.startMusicBed?.(options) !== false);
    const ambience = this.ask("start ambience bed", () => this.beds.startAmbienceBed?.(options) !== false);
    return score || ambience;
  }

  duck(request?: MusicDuckRequest, reason: MusicDirectorSnapshot["lastDuck"] = "duck"): boolean {
    if (this.disposed) return false;
    const gain = finite(request?.gain, MUSIC_DIRECTOR_DUCK_DEFAULT.gain);
    const holdSec = finite(request?.holdSec, MUSIC_DIRECTOR_DUCK_DEFAULT.holdSec);
    const took = this.ask("duck", () => this.beds.duckMusic?.({ gain, holdSec }) !== false);
    // Booked even when nothing was playing: `ducked` here means *"this director asked"*. The adapter's answer is
    // what `snapshot()` reports whenever the host can give one, so the two never disagree in the overlay.
    this.ducked = took;
    this.duckGain = took ? gain : 1;
    this.ducks += took ? 1 : 0;
    if (took) this.lastDuck = reason;
    return took;
  }

  restore(): void {
    if (this.disposed) return;
    this.ask("restore", () => {
      this.beds.restoreMusic?.();
      return true;
    });
    this.ducked = false;
    this.duckGain = 1;
    this.restores += 1;
    this.lastDuck = null;
  }

  mute(muted: boolean): void {
    if (this.disposed) return;
    const next = muted === true;
    if (next === this.muted) return; // **ALIVE-8**'s one path: the remembered state is the memo, so a repeat is free.
    this.muted = next;
    this.ask("mute", () => {
      this.beds.setMasterMuted?.(next);
      return true;
    });
  }

  stop(): void {
    if (this.disposed) return;
    this.restore();
    this.ask("stop score bed", () => {
      this.beds.stopMusicBed?.();
      return true;
    });
    this.ask("stop ambience bed", () => {
      this.beds.stopAmbienceBed?.();
      return true;
    });
    this.requested = false;
  }

  dispose(): void {
    if (this.disposed) return;
    this.stop();
    for (const release of this.releases.splice(0)) {
      this.ask("unsubscribe", () => {
        release();
        return true;
      });
    }
    this.disposed = true;
  }

  snapshot(): MusicDirectorSnapshot {
    // The adapter holds the truth about the bed — including that a duck releases itself when the hold runs out. Ask
    // it first, and fall back to this file's own accounting when the host has no music seam at all.
    const status = this.readStatus();
    return {
      bedsRequested: this.requested,
      ducked: status ? status.ducked : this.ducked,
      duckGain: status ? status.duckGain : this.duckGain,
      muted: this.muted,
      ducks: this.ducks,
      restores: this.restores,
      lastDuck: this.lastDuck,
    };
  }

  private onEvent(name: MusicDirectorEventName, payload: unknown): void {
    if (this.disposed) return;
    if (name === "audio.music") {
      // An authored track taking the bus is the one event that means "step back", and `playing: false` is the same
      // event meaning "you may come back". Anything that is not literally `true` is the second case: a malformed
      // payload must never leave a bed ducked forever.
      if ((payload as { playing?: unknown } | null | undefined)?.playing === true) {
        this.duck(this.duckFor[name], name);
      } else {
        this.restore();
      }
      return;
    }
    this.duck(this.duckFor[name], name);
  }

  /**
   * A port call, guarded. Canon 07, quoted at `packages/shared/src/audio.ts:38-41`, is that an implementation "must
   * never throw out of a play-call", and what sits on the other end of this seam is often the real adapter
   * mid-unlock. A missing method is already handled by `?.`; a port that throws anyway is handled here.
   */
  private ask(label: string, call: () => boolean): boolean {
    try {
      return call();
    } catch (thrown) {
      this.complain(label, thrown);
      return false;
    }
  }

  private readStatus(): MusicBedStatusPort | null {
    try {
      return this.beds.musicStatus?.() ?? null;
    } catch (thrown) {
      this.complain("music status", thrown);
      return null;
    }
  }

  /** Whether the first `start()` got a bed up — the answer the calls that must not ask twice report. */
  private bedIsUp(): boolean {
    const status = this.readStatus();
    return status ? status.playing : true;
  }

  private complain(label: string, thrown: unknown): void {
    this.logger?.warn(`music director: the ${label} port threw`, thrown);
  }
}

/**
 * Create the music director. With a bus it subscribes to `MUSIC_DIRECTOR_EVENTS` immediately; with no `beds` it
 * accepts every call and does nothing, which is what a host running the `MockAudio` stub gets.
 */
export function createMusicDirector(options: MusicDirectorOptions = {}): MusicDirector {
  return new Director(options);
}

/** A value from an event payload, or the default when it is absent or not a number. */
function finite(value: unknown, fallback: number): number {
  return typeof value === "number" && Number.isFinite(value) ? value : fallback;
}



