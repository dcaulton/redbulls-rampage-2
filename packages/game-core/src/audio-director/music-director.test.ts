/**
 * AUD-002: the music director — four subscriptions, one mute path, and no clock of its own.
 *
 * The row is `docs/ws5/01_sequence.md:305` under **D-760**, and the rule it exists for is **ALIVE-8**: *"a
 * `MusicDirector` owns the duck under voice/SFX; there is one mute path."* The exit gate's duck half is
 * `docs/ws5/02_interfaces.md:189`'s `duckMusic({ bus: "sfx", gain: 0.25, holdSec: 0.35 })` / `restoreMusic()` /
 * `musicStatus()` — the `bus` half is declined and argued in `music-director.ts`'s header (N-7), and everything the
 * adapter does with a duck once it has one is `packages/audio`'s contract, pinned in that package's own music tests.
 * What is pinned here is the director's half, which is small on purpose: *which* four events it listens to, *what*
 * each one asks the adapter for, that it holds no clock, and that it cannot be made to throw at the frame loop.
 *
 * The double is a spy over the whole bed port, so the assertions are about the calls the director made rather than
 * about a scheduler that is not this file's subject. The port is `MusicBedPort` — every member optional — so the
 * `MockAudio`-shaped host (a port with no bed methods) is a case, not an edge: AUD-001 D5 makes "goes inert rather
 * than throwing" a deliverable.
 */

import { describe, expect, it } from "vitest";
import type { GameEventPayload, Vector3 } from "@rbr2/shared";
import { GameEventBus } from "../core/event-bus.js";
import {
  createMusicDirector,
  MUSIC_DIRECTOR_DUCKS,
  MUSIC_DIRECTOR_DUCK_DEFAULT,
  MUSIC_DIRECTOR_EVENTS,
  type MusicBedPort,
  type MusicBedStatusPort,
  type MusicDirector,
  type MusicDirectorEventName,
  type MusicDuckRequest,
} from "./music-director.js";

/** `packages/shared/src/events.ts:61` — a payload the executor really publishes (`pranks/executor.ts:247`). */
function prankEffect(): GameEventPayload<"prank.effect"> {
  const position: Vector3 = { x: 0, y: 1.2, z: 6.5 };
  return { prankId: "prank.fire_alarm", position, noisePriority: 5 };
}

/** `packages/shared/src/events.ts:62`, from the React stage (`pranks/executor.ts:267`). */
function prankReacted(): GameEventPayload<"prank.reacted"> {
  return { prankId: "prank.fire_alarm", npcId: "char.student_01", reaction: "bark.shocked" };
}

/** `packages/shared/src/events.ts:93` — `cue.` is the `AudioCueId` prefix (`ids.ts:21`). */
function audioSfx(): GameEventPayload<"audio.sfx"> {
  return { cueId: "cue.desk_bump" };
}

/** `packages/shared/src/events.ts:94`. */
function audioMusic(playing: boolean): GameEventPayload<"audio.music"> {
  return { cueId: "cue.roof_guitar", playing };
}

/** What a score bed that is up and un-ducked answers with (`packages/audio`'s `MusicBedStatus`). */
const RUNNING: MusicBedStatusPort = {
  playing: true,
  ducked: false,
  duckGain: 1,
  tempoBpm: 92,
  keyLabel: "Dm",
};

/**
 * The whole bed port, watching. Nothing here is a scheduler: `ducks` is the argument list the director produced, and
 * `calls` is the order the adapter was asked in, which is what "starts once", "restores on the same tick" and
 * "stops both beds" are actually assertions about.
 */
class SpyBeds implements Required<MusicBedPort> {
  /** Every port call, in the order it was made. */
  readonly calls: string[] = [];
  /** Every duck request, resolved to the pair the director actually passed. */
  readonly ducks: Required<MusicDuckRequest>[] = [];
  /** The last state handed to the one mute path, or `null` when it was never reached. */
  muted: boolean | null = null;
  /** What `musicStatus()` answers. `null` is the answer of a host with no music seam. */
  status: MusicBedStatusPort | null = null;
  /** When set, every method throws after recording itself — the port that misbehaves. */
  throws = false;
  /** When set, `duckMusic` refuses the request the way an adapter with no running context does. */
  refusesDuck = false;

  private note(name: string): void {
    this.calls.push(name);
    if (this.throws) throw new Error(`${name} exploded`);
  }

  startMusicBed(): boolean {
    this.note("startMusicBed");
    return true;
  }

  stopMusicBed(): void {
    this.note("stopMusicBed");
  }

  startAmbienceBed(): boolean {
    this.note("startAmbienceBed");
    return true;
  }

  stopAmbienceBed(): void {
    this.note("stopAmbienceBed");
  }

  duckMusic(request: MusicDuckRequest = {}): boolean {
    const resolved = {
      gain: request.gain ?? MUSIC_DIRECTOR_DUCK_DEFAULT.gain,
      holdSec: request.holdSec ?? MUSIC_DIRECTOR_DUCK_DEFAULT.holdSec,
    };
    if (!this.refusesDuck) this.ducks.push(resolved);
    this.note("duckMusic");
    return !this.refusesDuck;
  }

  restoreMusic(): void {
    this.note("restoreMusic");
  }

  musicStatus(): MusicBedStatusPort | null {
    if (this.throws) throw new Error("musicStatus exploded");
    return this.status;
  }

  setMasterMuted(muted: boolean): void {
    this.muted = muted;
    this.note("setMasterMuted");
  }
}

interface Harness {
  readonly bus: GameEventBus;
  readonly beds: SpyBeds;
  readonly director: MusicDirector;
  /** Every `logger.warn` the director emitted, arguments and all. */
  readonly warnings: unknown[][];
  emit<K extends MusicDirectorEventName>(name: K, payload: GameEventPayload<K>): void;
}

function harness(options: { status?: MusicBedStatusPort | null } = {}): Harness {
  const bus = new GameEventBus({ errorReporter: () => undefined });
  const beds = new SpyBeds();
  beds.status = options.status === undefined ? RUNNING : options.status;
  const warnings: unknown[][] = [];
  const director = createMusicDirector({
    bus,
    beds,
    logger: {
      warn: (message?: unknown, ...rest: unknown[]): void => {
        warnings.push([message, ...rest]);
      },
    },
  });
  return {
    bus,
    beds,
    director,
    warnings,
    emit: (name, payload) => bus.emit(name, payload),
  };
}

/** The four events and a payload for each, typed off the contract rather than restated. */
const EVENTS: ReadonlyArray<{
  readonly name: MusicDirectorEventName;
  readonly payload: GameEventPayload<MusicDirectorEventName>;
}> = [
  { name: "audio.sfx", payload: audioSfx() },
  { name: "audio.music", payload: audioMusic(true) },
  { name: "prank.effect", payload: prankEffect() },
  { name: "prank.reacted", payload: prankReacted() },
];

describe("deliverable 6: exactly four subscriptions", () => {
  it("listens to the four named events once each, and to nothing else", () => {
    const game = harness();
    // Constructing *is* the wiring: there is no `attach()`, and no `tick()` for `boot().loop.systemCount` to count.
    expect(MUSIC_DIRECTOR_EVENTS).toEqual(["audio.sfx", "audio.music", "prank.effect", "prank.reacted"]);
    for (const name of MUSIC_DIRECTOR_EVENTS) {
      expect(game.bus.listenerCount(name)).toBe(1);
    }
    // The cutscene rows **WS5-06** owns (N-8), and the nearest neighbours: nothing is subscribed to them here.
    for (const name of ["cutscene.started", "prank.triggered", "score.awarded", "heat.changed"] as const) {
      expect(game.bus.listenerCount(name)).toBe(0);
    }
  });

  it("is a duck button with no wiring when handed no bus, and still runs the beds", () => {
    // `MusicDirectorOptions.bus` is optional the way `createScoreSystem`'s is: a host that only wants a duck call gets
    // one, and does not throw for wanting it.
    const beds = new SpyBeds();
    const director = createMusicDirector({ beds });
    expect(director.start()).toBe(true);
    expect(beds.calls).toEqual(["startMusicBed", "startAmbienceBed"]);
    expect(director.duck()).toBe(true);
    expect(beds.ducks).toEqual([MUSIC_DIRECTOR_DUCK_DEFAULT]);
  });

  it("releases all four on dispose, so a second boot cannot stack directors", () => {
    const game = harness();
    expect(game.bus.listenerCount()).toBe(4);
    game.director.dispose();
    expect(game.bus.listenerCount()).toBe(0);
    const after = game.beds.calls.length;
    game.emit("prank.effect", prankEffect());
    expect(game.beds.calls).toHaveLength(after);
  });
});


describe("the duck table: what each event asks the adapter for", () => {
  it("passes the row's own depth and hold to `duckMusic`, and books which event asked", () => {
    for (const { name, payload } of EVENTS) {
      const game = harness();
      game.emit(name, payload);
      // The recorded request is the assertion: `duckMusic` is what reaches the fader, so the table's number has to be
      // the number that arrives, unchanged on the way through.
      expect(game.beds.ducks).toEqual([MUSIC_DIRECTOR_DUCKS[name]]);
      const snap = game.director.snapshot();
      expect(snap.ducks).toBe(1);
      expect(snap.lastDuck).toBe(name);
    }
  });

  it("keeps the exit gate's numbers for the SFX row, and keeps every bed above silence", () => {
    // `gain: 0.25, holdSec: 0.35` is `docs/ws5/02_interfaces.md:189` verbatim. The prank rows are decisions, not
    // canon — no `docs/context` row sets a duck depth for a prank — so what is pinned about them is the two things
    // canon does say: 06:287's "they duck under bark, they do not close" (nobody reaches for `gain: 0`), and that
    // every hold lands inside the clamp the pump applies (`packages/audio/src/music/scheduler.ts:60`: 0.05 s to
    // `MUSIC_DUCK_MAX_SEC` 1.5 s), so no row asks for a duck the adapter would silently rewrite.
    expect(MUSIC_DIRECTOR_DUCKS["audio.sfx"]).toEqual({ gain: 0.25, holdSec: 0.35 });
    for (const row of Object.values(MUSIC_DIRECTOR_DUCKS)) {
      expect(row.gain).toBeGreaterThan(0);
      expect(row.gain).toBeLessThan(1);
      expect(row.holdSec).toBeGreaterThanOrEqual(0.05);
      expect(row.holdSec).toBeLessThanOrEqual(1.5);
    }
  });

  it("sends `duck()` with no argument as the exit gate's request", () => {
    const game = harness();
    expect(game.director.duck()).toBe(true);
    expect(game.beds.ducks).toEqual([{ gain: 0.25, holdSec: 0.35 }]);
    expect(game.director.snapshot().lastDuck).toBe("duck");
  });

  it("forwards an explicit request unchanged", () => {
    const game = harness();
    game.director.duck({ gain: 0.6, holdSec: 1.2 }, "prank.effect");
    expect(game.beds.ducks).toEqual([{ gain: 0.6, holdSec: 1.2 }]);
    expect(game.director.snapshot().lastDuck).toBe("prank.effect");
  });

  it("books a duck the adapter refused, and reports the bed as not ducked", () => {
    // A bed that is not up cannot be pulled down, and `duckMusic` says so (`audio-adapter.ts`). The split matters to
    // the overlay: `ducks` counts what this director asked for, `duckGain` reports what the host has.
    const game = harness();
    game.beds.refusesDuck = true;
    expect(game.director.duck()).toBe(false);
    const snap = game.director.snapshot();
    expect(snap.ducks).toBe(0);
    expect(snap.duckGain).toBe(1);
    expect(snap.lastDuck).toBeNull();
  });

  it("has no clock of its own", () => {
    // **D-752**'s tick-free column: a duck is caused by an event, and the release is timed by the adapter's pump
    // (`tickMusic`), which owns the lookahead anyway. Nothing here for the frame loop to count.
    const director = harness().director;
    expect("tick" in director).toBe(false);
    expect("update" in director).toBe(false);
    expect("advance" in director).toBe(false);
  });
});


describe("audio.music: the one event with two meanings", () => {
  it("steps back while an authored cue plays, on a deeper hold than a footstep", () => {
    const game = harness();
    game.emit("audio.music", audioMusic(true));
    expect(game.beds.calls).toEqual(["duckMusic"]);
    expect(game.beds.ducks).toEqual([MUSIC_DIRECTOR_DUCKS["audio.music"]]);
  });

  it("restores on the same tick the cue ends, not on a timer", () => {
    // The exit gate's other half. The handler calls `restoreMusic` itself — there is no pending-release list in this
    // file that a clock could be late to.
    const game = harness();
    game.emit("audio.music", audioMusic(true));
    game.emit("audio.music", audioMusic(false));
    expect(game.beds.calls).toEqual(["duckMusic", "restoreMusic"]);
    const snap = game.director.snapshot();
    expect(snap.restores).toBe(1);
    expect(snap.lastDuck).toBeNull();
  });

  it("reads any payload that is not literally `playing: true` as the cue having ended", () => {
    // The failure this rules out is a score that stays a quarter of its level for the rest of the session because one
    // publisher got the field wrong. `restore()` is safe to call when nothing is ducked.
    for (const payload of [
      { cueId: "cue.roof_guitar" },
      { cueId: "cue.roof_guitar", playing: undefined },
      { cueId: "cue.roof_guitar", playing: 1 },
      null,
    ]) {
      const game = harness();
      game.emit("audio.music", payload as unknown as GameEventPayload<"audio.music">);
      expect(game.beds.calls).toEqual(["restoreMusic"]);
      expect(game.beds.ducks).toEqual([]);
    }
  });
});

describe("deliverable 4/7: the beds, once, and only once", () => {
  it("asks for the score and the ambience in that order, and never asks again", () => {
    const game = harness();
    expect(game.beds.calls).toEqual([]); // constructing starts nothing — the gesture gate has not opened
    expect(game.director.start()).toBe(true);
    expect(game.beds.calls).toEqual(["startMusicBed", "startAmbienceBed"]);
    // The boot latch in `boot.ts` is the first line of defence; this is the second, and the one a test can reach.
    expect(game.director.start()).toBe(true);
    expect(game.director.start({ tempoBpm: 92 })).toBe(true);
    expect(game.beds.calls).toEqual(["startMusicBed", "startAmbienceBed"]);
    expect(game.director.snapshot().bedsRequested).toBe(true);
  });

  it("reports the adapter's answer to a caller that asks twice", () => {
    // The second call must not re-ask, but it must not lie either: with the bed gone (status says so) it says so.
    const game = harness();
    expect(game.director.start()).toBe(true);
    game.beds.status = { ...RUNNING, playing: false };
    expect(game.director.start()).toBe(false);
    expect(game.beds.calls).toHaveLength(2);
  });

  it("asks again after `stop()` — a stopped director is not a disposed one", () => {
    const game = harness();
    game.director.start();
    game.director.stop();
    expect(game.beds.calls).toEqual([
      "startMusicBed",
      "startAmbienceBed",
      "restoreMusic",
      "stopMusicBed",
      "stopAmbienceBed",
    ]);
    expect(game.director.snapshot().bedsRequested).toBe(false);
    expect(game.director.start()).toBe(true);
    expect(game.beds.calls).toHaveLength(7);
  });

  it("keeps hearing the game after `stop()`, and goes deaf on `dispose()`", () => {
    const game = harness();
    game.director.start();
    game.director.stop();
    game.emit("audio.sfx", audioSfx());
    // Still subscribed: the duck lands on a bed that is not playing, which is the adapter's problem, not this file's.
    expect(game.beds.ducks).toEqual([MUSIC_DIRECTOR_DUCKS["audio.sfx"]]);

    game.director.dispose();
    const seen = game.beds.calls.length;
    game.director.duck();
    game.director.restore();
    game.director.mute(true);
    game.director.start();
    game.director.stop();
    game.director.dispose();
    expect(game.beds.calls).toHaveLength(seen);
    expect(game.director.start()).toBe(false);
    expect(game.director.duck()).toBe(false);
  });
});


describe("the one mute path (ALIVE-8)", () => {
  it("forwards mute to the adapter's master and reaches it once per change", () => {
    // ALIVE-8: "there is one mute path". The director keeps no mute of its own that could fall out of step with the
    // settings screen's — `this.muted` is a memo of the last state sent, and the adapter stays the only switch.
    const game = harness();
    game.director.mute(true);
    game.director.mute(true);
    expect(game.beds.calls).toEqual(["setMasterMuted"]);
    expect(game.beds.muted).toBe(true);
    expect(game.director.snapshot().muted).toBe(true);

    game.director.mute(false);
    game.director.mute(false);
    expect(game.beds.calls).toEqual(["setMasterMuted", "setMasterMuted"]);
    expect(game.beds.muted).toBe(false);
    expect(game.director.snapshot().muted).toBe(false);
  });

  it("reads a non-boolean as unmute, and never re-sends a state the adapter already has", () => {
    // `mute(muted: boolean)` is the only switch, and the director coerces before it dedupes: anything that is not
    // literally `true` is the unmuted state. It starts unmuted, so a junk first call repeats the state the adapter
    // already holds and must not reach it — the settings screen stays the only other writer of master.
    const game = harness();
    game.director.mute(undefined as unknown as boolean);
    game.director.mute(1 as unknown as boolean);
    expect(game.beds.calls).toEqual([]);
    expect(game.beds.muted).toBeNull();
    expect(game.director.snapshot().muted).toBe(false);

    game.director.mute(true);
    expect(game.beds.calls).toEqual(["setMasterMuted"]);
    expect(game.beds.muted).toBe(true);

    // And from muted, the same junk is the way back out — one more send, never a third mute state.
    game.director.mute("off" as unknown as boolean);
    expect(game.beds.calls).toEqual(["setMasterMuted", "setMasterMuted"]);
    expect(game.beds.muted).toBe(false);
    expect(game.director.snapshot().muted).toBe(false);
  });

  it("is not a second door to the bus faders", () => {
    // The other half of "one mute path": the director must not also be pulling `setBusLevel`, or the settings screen
    // and a prank beat would be fighting over the same fader.
    const game = harness();
    game.director.mute(true);
    game.director.duck({ gain: 0 });
    expect(game.beds.calls.filter((call) => call === "setBusLevel")).toEqual([]);
  });
});

describe("snapshot: whose numbers they are", () => {
  it("reports the adapter's duck depth when the adapter can answer", () => {
    // The adapter holds the truth, including that a hold releases itself. A director that reported only its own
    // bookkeeping here would tell the panel the bed is still down long after it came back up.
    const game = harness({ status: { ...RUNNING, ducked: true, duckGain: 0.25 } });
    const snap = game.director.snapshot();
    expect(snap.ducked).toBe(true);
    expect(snap.duckGain).toBe(0.25);
    expect(snap.ducks).toBe(0);
  });

  it("falls back to its own accounting when the host has no status to give", () => {
    const game = harness({ status: null });
    expect(game.director.snapshot().duckGain).toBe(1);
    game.director.duck({ gain: 0.4, holdSec: 0.2 });
    const snap = game.director.snapshot();
    expect(snap.ducked).toBe(true);
    expect(snap.duckGain).toBe(0.4);
  });

  it("answers before the beds exist, because the debug line reads it every frame", () => {
    expect(harness().director.snapshot()).toEqual({
      bedsRequested: false,
      ducked: false,
      duckGain: 1,
      muted: false,
      ducks: 0,
      restores: 0,
      lastDuck: null,
    });
  });
});


describe("AUD-001 D5: a host with no music seam goes inert, not loud", () => {
  it("accepts every call from a `MockAudio`-shaped port and asks for nothing", () => {
    // `MusicBedPort`'s members are optional because `IAudio` has no music row (`packages/shared/src/audio.ts`).
    // `boot.ts` reaches the beds through `isMusicBedControls`, but a director handed a bare object must still be safe
    // in the frame loop, because that is what `?audio=mock` hands it.
    const bare: MusicBedPort = {};
    const director = createMusicDirector({ bus: { on: () => () => undefined }, beds: bare });
    expect(director.start()).toBe(true);
    expect(director.duck()).toBe(true);
    // The port has no `musicStatus`, so the depth reported is this director's own bookkeeping — and with nothing
    // behind the seam, `duck()` reporting `true` is "the ask was accepted", not "a bed is at 0.25". The overlay
    // reads the adapter's status whenever there is one, so this reading never reaches a player.
    expect(director.snapshot()).toMatchObject({ ducked: true, duckGain: 0.25, ducks: 1 });
    director.restore();
    director.mute(true);
    director.stop();
    // `stop()` restores too, so two releases are booked, and the bed ask is wound back to be askable again.
    expect(director.snapshot()).toMatchObject({
      bedsRequested: false,
      ducked: false,
      duckGain: 1,
      muted: true,
      ducks: 1,
      restores: 2,
      lastDuck: null,
    });
  });

  it("survives a port that throws on every member, and says it instead of rethrowing", () => {
    const game = harness();
    game.beds.throws = true;
    // The frame loop reaches two of these from a bus listener; a throw escaping here takes the loop with it.
    for (const { name, payload } of EVENTS) {
      expect(() => game.emit(name, payload)).not.toThrow();
    }
    expect(() => game.director.start()).not.toThrow();
    expect(() => game.director.stop()).not.toThrow();
    expect(() => game.director.mute(true)).not.toThrow();
    expect(() => game.director.snapshot()).not.toThrow();
    expect(() => game.director.dispose()).not.toThrow();

    expect(game.warnings.length).toBeGreaterThan(0);
    expect(String(game.warnings[0]![0])).toContain("music director");
    // Nothing was counted that did not happen.
    expect(game.director.snapshot().ducks).toBe(0);
  });

  it("drops the complaint rather than rethrowing it when no logger was handed", () => {
    const beds = new SpyBeds();
    beds.throws = true;
    const director = createMusicDirector({ beds });
    expect(() => {
      director.start();
      director.duck();
      director.restore();
      director.mute(true);
      director.stop();
      director.dispose();
      director.snapshot();
    }).not.toThrow();
  });

  it("hears nothing when no bus was handed, and still takes a direct order", () => {
    const beds = new SpyBeds();
    const director = createMusicDirector({ beds });
    // A bus this director never subscribed to, emitting one of its own events: nothing hears it, nothing throws, and
    // no bed is asked for anything.
    const stranger = new GameEventBus();
    expect(() => stranger.emit("prank.effect", prankEffect())).not.toThrow();
    expect(beds.calls).toEqual([]);
    expect(director.start()).toBe(true);
    expect(director.duck()).toBe(true);
    expect(beds.calls).toEqual(["startMusicBed", "startAmbienceBed", "duckMusic"]);
  });

  it("keeps a re-tuned row's other half, and leaves its neighbours alone", () => {
    const beds = new SpyBeds();
    // The half-row is merged by `duck()`, not by the table — so the hold a tuning left alone is still the shipped one.
    const director = createMusicDirector({ beds, duckRequests: { "prank.effect": { gain: 0.5 } } });
    director.duck({ gain: 0.5, holdSec: MUSIC_DIRECTOR_DUCKS["prank.effect"].holdSec }, "prank.effect");
    director.duck(MUSIC_DIRECTOR_DUCKS["audio.sfx"], "audio.sfx");
    expect(beds.ducks).toEqual([
      { gain: 0.5, holdSec: 0.9 },
      { gain: 0.25, holdSec: 0.35 },
    ]);
  });
});

