import { describe, expect, it } from "vitest";
import type { AudioStatus, IAudio } from "@rbr2/shared";
import {
  AUDIO_GESTURE_EVENTS,
  attachAudioGestureGate,
  audioOverlaySegment,
  type AudioGestureHost,
} from "./audio-setup";

/**
 * AUD-001 — the audio user-gesture gate (07:131 boot step 2, "input mapping + audio unlock").
 *
 * What this file defends is that the shell never describes a moment that has not happened. Before a gesture the
 * gate owns no words at all (boot's stage line does, and `boot.test.ts` pins those); during one it calls `unlock()`
 * and nothing else; after one it prints the browser's answer and is no longer listening. Each of those three has
 * been wrong in a shipped line before — this packet exists because boot printed "deferred to first user gesture"
 * with no listener behind it — so the cases are organised by moment rather than by function.
 *
 * The audio engine is a fake on purpose: `@rbr2/audio` refuses to touch an `AudioContext` where there is no browser
 * global (D1) and the unit project runs in `node` (`vitest.config.ts`), so a real `running` is unreachable from
 * here — the same reason the package's own tests stop at `suspended`. The fake is also what makes the withheld
 * paths testable at all: a gesture that leaves the context suspended, and a rejecting adapter, are things a real
 * browser will only demonstrate inside an autoplay-blocked frame.
 */

const LOCKED: AudioStatus = { unlocked: false, contextState: "suspended", sampleRate: 0, missingAssets: 0 };
const RUNNING: AudioStatus = { unlocked: true, contextState: "running", sampleRate: 48000, missingAssets: 0 };

/** `IAudio` with every call named in order, so "the gate only ever calls `unlock`" is an assertion. */
interface FakeAudio extends IAudio {
  readonly calls: string[];
  /** What `status()` reports once `unlock()` settles — the stand-in for whatever the browser answers. */
  afterUnlock: AudioStatus;
  /** When set, `unlock()` rejects with this instead of resolving. */
  rejectUnlockWith: Error | null;
}

function fakeAudio(start: AudioStatus = LOCKED): FakeAudio {
  let status = start;
  const calls: string[] = [];
  const audio: FakeAudio = {
    calls,
    afterUnlock: RUNNING,
    rejectUnlockWith: null,
    get unlocked(): boolean {
      return status.unlocked;
    },
    unlock(): Promise<void> {
      calls.push("unlock");
      if (audio.rejectUnlockWith !== null) {
        return Promise.reject(audio.rejectUnlockWith);
      }
      status = audio.afterUnlock;
      return Promise.resolve();
    },
    playCue: (): void => {
      calls.push("playCue");
    },
    playBark: (): void => {
      calls.push("playBark");
    },
    setMusic: (): void => {
      calls.push("setMusic");
    },
    setRedbullsSeparation: (): void => {
      calls.push("setRedbullsSeparation");
    },
    setBusLevel: (): void => {
      calls.push("setBusLevel");
    },
    setMasterMuted: (): void => {
      calls.push("setMasterMuted");
    },
    status: (): AudioStatus => status,
    dispose: (): void => {
      calls.push("dispose");
    },
  };
  return audio;
}

/** A host that records both halves of the pairing — attaching without detaching is the bug D4 warns about. */
interface FakeGestureHost extends AudioGestureHost {
  readonly attached: string[];
  readonly detached: string[];
  /** Types with at least one live listener. */
  live(): string[];
  /** Fire every live listener for a type, and say how many ran — how "no longer listening" gets asserted. */
  dispatch(type: string): number;
}

function fakeGestureHost(): FakeGestureHost {
  const listeners = new Map<string, Array<() => void>>();
  const attached: string[] = [];
  const detached: string[] = [];
  const live = (type: string): Array<() => void> => listeners.get(type) ?? [];
  return {
    attached,
    detached,
    live: (): string[] =>
      [...listeners.entries()].filter(([, fns]) => fns.length > 0).map(([type]) => type),
    dispatch(type: string): number {
      const forType = [...live(type)];
      for (const fn of forType) {
        fn();
      }
      return forType.length;
    },
    addEventListener(type: string, listener: () => void): void {
      attached.push(type);
      listeners.set(type, [...live(type), listener]);
    },
    removeEventListener(type: string, listener: () => void): void {
      detached.push(type);
      listeners.set(type, live(type).filter((entry) => entry !== listener));
    },
  };
}

/** A reporting gate's lines, collected the way `boot()` collects them — order included. */
function reportSink(): { readonly lines: string[]; report: (line: string) => void } {
  const lines: string[] = [];
  return { lines, report: (line: string): void => { lines.push(line); } };
}

/** `unlock()` resolves on a microtask; the reported line lands with it. */
function settle(): Promise<void> {
  return new Promise((resolve) => {
    setTimeout(resolve, 0);
  });
}

describe("audio gesture gate before any gesture", () => {
  it("listens for both activation events, in the declared order", () => {
    const host = fakeGestureHost();
    const gate = attachAudioGestureGate(fakeAudio(), { host });

    expect(gate.attached).toEqual([...AUDIO_GESTURE_EVENTS]);
    expect(host.attached).toEqual(["pointerdown", "keydown"]);
    expect(host.live()).toEqual(["pointerdown", "keydown"]);
    expect(gate.unlocked).toBe(false);

    gate.detach();
  });

  it("attaches nothing when the page has nothing to attach to", () => {
    // The `node` case, which is also the honest half of boot's stage line: an empty `attached` is what lets the
    // shell say "no host" instead of printing a gesture it is not waiting for.
    const audio = fakeAudio();
    const { lines, report } = reportSink();
    const gate = attachAudioGestureGate(audio, { report });

    expect(gate.attached).toEqual([]);
    expect(gate.unlocked).toBe(false);
    expect(lines).toEqual([]);
    expect(audio.calls).toEqual([]);

    gate.detach();
    gate.detach();
  });

  it("falls back to `window` when the shell names no host", () => {
    // `main.ts` never names a host, so this default is the production path — and it is the only case here that
    // needs a global, which is why it puts its own back.
    const host = fakeGestureHost();
    const globals = globalThis as { window?: AudioGestureHost };
    const previous = globals.window;
    globals.window = host;
    try {
      const gate = attachAudioGestureGate(fakeAudio());
      expect(gate.attached).toEqual([...AUDIO_GESTURE_EVENTS]);
      expect(host.attached).toEqual(["pointerdown", "keydown"]);
      gate.detach();
      expect(host.detached).toEqual(["pointerdown", "keydown"]);
    } finally {
      if (previous === undefined) {
        delete globals.window;
      } else {
        globals.window = previous;
      }
    }
  });

  it("takes a substitute event pair without changing anything else", () => {
    // The seam a touch-only build would pass `touchend` through; it also lets a case listen for one event only.
    const host = fakeGestureHost();
    const gate = attachAudioGestureGate(fakeAudio(), { host, events: ["keydown"] });

    expect(gate.attached).toEqual(["keydown"]);
    expect(host.attached).toEqual(["keydown"]);
    gate.detach();
  });
});

describe("audio gesture gate on the first gesture", () => {
  it("calls unlock and nothing else on a pointer press", async () => {
    const audio = fakeAudio();
    const host = fakeGestureHost();
    attachAudioGestureGate(audio, { host });

    expect(host.dispatch("pointerdown")).toBe(1);
    await settle();

    // 07:69's "no audio before gesture" is only worth the words if nothing else reaches the engine either.
    expect(audio.calls).toEqual(["unlock"]);
  });

  it("counts a key exactly as a pointer", () => {
    const audio = fakeAudio();
    const host = fakeGestureHost();
    attachAudioGestureGate(audio, { host });

    expect(host.dispatch("keydown")).toBe(1);
    expect(audio.calls).toEqual(["unlock"]);
  });

  it("detaches both listeners before it unlocks, so a press is not a queue", () => {
    const audio = fakeAudio();
    const host = fakeGestureHost();
    attachAudioGestureGate(audio, { host });

    host.dispatch("pointerdown");
    // The same physical press arriving as the other event, and every later click in the session:
    expect(host.dispatch("keydown")).toBe(0);
    expect(host.dispatch("pointerdown")).toBe(0);
    expect(audio.calls).toEqual(["unlock"]);

    expect(host.detached).toEqual(["pointerdown", "keydown"]);
    expect(host.live()).toEqual([]);
  });

  it("reports the browser's answer, and only the browser's answer, once unlock settles", async () => {
    const audio = fakeAudio();
    const host = fakeGestureHost();
    const { lines, report } = reportSink();
    attachAudioGestureGate(audio, { host, report });

    expect(lines).toEqual([]); // nothing at attach time — that line is boot's to write.
    host.dispatch("pointerdown");
    await settle();

    expect(lines).toEqual([
      "audio-gate: running — unlocked by pointerdown @ 48000 Hz, 0 cue(s) with no file",
    ]);
  });

  it("says the context did not resume when the gesture was not enough", async () => {
    // An autoplay-blocked frame takes the activation and still leaves the context suspended. `unlocked: false` is
    // the difference between "running" and this line, and that distinction is the whole of D8.
    const audio = fakeAudio();
    audio.afterUnlock = LOCKED;
    const host = fakeGestureHost();
    const { lines, report } = reportSink();
    attachAudioGestureGate(audio, { host, report });

    host.dispatch("keydown");
    await settle();

    expect(lines).toEqual([
      "audio-gate: suspended — keydown reached the gate, but the context did not resume",
    ]);
  });

  it("counts the cues with no file, at the rate the browser actually handed over", async () => {
    // 44.1 kHz against a 48 kHz pack means transcoded assets, and the missing count is the visible half of D-752's
    // silence: with no `assets/audio/` tree yet, every cue an entity asks for lands here rather than on the page.
    const audio = fakeAudio();
    audio.afterUnlock = { unlocked: true, contextState: "running", sampleRate: 44100, missingAssets: 3 };
    const host = fakeGestureHost();
    const { lines, report } = reportSink();
    attachAudioGestureGate(audio, { host, report });

    host.dispatch("pointerdown");
    await settle();

    expect(lines).toEqual([
      "audio-gate: running — unlocked by pointerdown @ 44100 Hz, 3 cue(s) with no file",
    ]);
  });

  it("reports a rejecting adapter instead of throwing out of the listener", async () => {
    // `IAudio` promises never to reject; the belt matters because this runs inside a DOM event handler, where a
    // throw would surface as an uncaught page error instead of a line the shell owns.
    const audio = fakeAudio();
    audio.rejectUnlockWith = new Error("context refused");
    const host = fakeGestureHost();
    const { lines, report } = reportSink();
    attachAudioGestureGate(audio, { host, report });

    expect(() => {
      host.dispatch("pointerdown");
    }).not.toThrow();
    await settle();

    expect(lines).toEqual([
      "audio-gate: failed — pointerdown reached the gate, but the audio adapter rejected: context refused",
    ]);
    expect(audio.calls).toEqual(["unlock"]); // one attempt per attach, even when it fails.
  });

  it("marks itself unlocked as soon as the gesture runs", async () => {
    const audio = fakeAudio();
    const host = fakeGestureHost();
    const gate = attachAudioGestureGate(audio, { host });

    expect(gate.unlocked).toBe(false);
    host.dispatch("pointerdown");
    expect(gate.unlocked).toBe(true); // true at dispatch, before the await resolves.
    await settle();
  });
});

describe("audio gesture gate detach", () => {
  it("removes both listeners before any gesture and silences the gate", () => {
    const audio = fakeAudio();
    const host = fakeGestureHost();
    const { lines, report } = reportSink();
    const gate = attachAudioGestureGate(audio, { host, report });

    gate.detach();

    expect(host.detached).toEqual(["pointerdown", "keydown"]);
    expect(host.live()).toEqual([]);
    expect(host.dispatch("pointerdown")).toBe(0);
    expect(audio.calls).toEqual([]);
    expect(lines).toEqual([]);
    expect(gate.attached).toEqual([]);

    gate.detach(); // safe twice — `dispose()` can meet a gate that never fired.
    expect(host.detached).toEqual(["pointerdown", "keydown"]);
  });

  it("is inert after a gesture already took it down", () => {
    const host = fakeGestureHost();
    const gate = attachAudioGestureGate(fakeAudio(), { host });

    host.dispatch("pointerdown");
    expect(host.detached).toHaveLength(2);

    gate.detach();
    expect(host.detached).toHaveLength(2);
  });
});

describe("audio overlay segment", () => {
  it("names the lock and the reason before a gesture", () => {
    expect(audioOverlaySegment(fakeAudio())).toBe("audio: locked (suspended) — awaiting gesture");
  });

  it("reports the context, its rate, and the cues with no file", () => {
    expect(audioOverlaySegment(fakeAudio(RUNNING))).toBe("audio: running @ 48000 Hz · missing 0");
    expect(audioOverlaySegment(fakeAudio({ ...RUNNING, missingAssets: 12 }))).toBe(
      "audio: running @ 48000 Hz · missing 12",
    );
  });

  it("says disposed once the context is closed", () => {
    // After `dispose()` no gesture is coming, so "awaiting gesture" would promise a future that cannot arrive.
    expect(audioOverlaySegment(fakeAudio({ ...RUNNING, unlocked: false, contextState: "closed" }))).toBe(
      "audio: closed — disposed",
    );
  });

  it("reads live, so one gesture is enough to change the line", async () => {
    // The segment is a function of `status()` rather than a value captured at boot — which is what lets the same
    // line carry the answer without the shell re-rendering anything.
    const audio = fakeAudio();
    const host = fakeGestureHost();
    attachAudioGestureGate(audio, { host });

    expect(audioOverlaySegment(audio)).toContain("awaiting gesture");
    host.dispatch("pointerdown");
    await settle();

    expect(audioOverlaySegment(audio)).toBe("audio: running @ 48000 Hz · missing 0");
  });
});
