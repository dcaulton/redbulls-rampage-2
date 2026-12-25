/**
 * AUD-001 — the audio user-gesture gate (07:131 boot step 2, "input mapping + audio unlock").
 *
 * Why this file exists: a browser will not start an `AudioContext` until the user has actually interacted with
 * the page, and `packages/shared/src/audio.ts` makes that the shell's problem — `IAudio.unlock()` "Must be called
 * from a user gesture (browser autoplay policy)". A DOM listener is a composition-root job, the same reason
 * `boot.ts` attaches and detaches the input adapter (INP-001) and the pointer-lock request (PLY-003).
 *
 * What is deliberately *not* here: no `AudioContext`, no `@rbr2/audio` import, no audio numbers. This takes an
 * `IAudio` and calls one method on it, so the gate can be tested with a recording fake and the browser types stay
 * inside the adapter. The events chosen are the two a desktop player performs first, and both are user
 * activation triggers in the engines this game targets; `pointerdown` rather than `click` because the wait ends
 * the moment the button goes down, and a click would also fire after a drag the player meant for the camera.
 */

import type { IAudio } from "@rbr2/shared";

/** The listener plumbing this gate needs. `Window` and `Document` both satisfy it. */
export interface AudioGestureHost {
  addEventListener(type: string, listener: () => void): void;
  removeEventListener(type: string, listener: () => void): void;
}

/** The events that open the gate. Both grant user activation in Chromium and WebKit. */
export const AUDIO_GESTURE_EVENTS = ["pointerdown", "keydown"] as const;

export interface AudioGestureGate {
  /** The event this gate is listening for, until the first gesture or `detach()` empties it. */
  readonly attached: readonly string[];
  /** True once a gesture has run `IAudio.unlock()`. A second gesture never runs it again. */
  readonly unlocked: boolean;
  /**
   * Remove the listeners. Safe before any gesture, safe twice, and what `GameHandle.dispose` calls so a
   * disposed game does not leave a click handler that reaches into a torn-down audio graph.
   */
  detach(): void;
}

export interface AudioGestureGateOptions {
  /**
   * Where to listen. Defaults to `window`, then `document`, then nowhere — and nowhere comes back as an empty
   * {@link AudioGestureGate.attached}, which is what makes boot's stage line say so rather than pretend.
   */
  host?: AudioGestureHost | null;
  /** Overrides the event pair. Test seam, and the way a touch-only build could pass `touchend`. */
  events?: readonly string[];
  /**
   * Boot's `messages.push` — the same channel every other stage line reports through.
   *
   * The gate writes exactly one line, and only as the answer to a gesture. The pre-gesture line is boot's: D8
   * leaves the vocabulary to the shell, and two writers on one stage would print it twice.
   */
  report?(line: string): void;
}

function gestureHost(explicit: AudioGestureHost | null | undefined): AudioGestureHost | null {
  if (explicit !== undefined) return explicit;
  const host = globalThis as { window?: AudioGestureHost; document?: AudioGestureHost };
  return host.window ?? host.document ?? null;
}

/**
 * Attach the one-shot listeners that call `audio.unlock()`.
 *
 * Attaches nothing and reports why when there is no host. The first gesture detaches both listeners before it
 * calls `unlock()`, so a press that straddles a `pointerdown` and a `keydown` unlocks once, and every later
 * click costs nothing.
 */
export function attachAudioGestureGate(
  audio: IAudio,
  options: AudioGestureGateOptions = {},
): AudioGestureGate {
  const report = options.report ?? ((): void => undefined);
  const events = [...(options.events ?? AUDIO_GESTURE_EVENTS)];
  const host = gestureHost(options.host);
  const listening = new Map<string, () => void>();
  let unlocked = false;

  if (host === null) {
    // Nothing to listen on is not a state the gate gets to describe: `attached` comes back empty, and boot's
    // `audio-gate` line — the thing that owns the vocabulary (D8) — is what says audio stayed locked.
    return { attached: [], unlocked: false, detach: (): void => undefined };
  }

  const detach = (): void => {
    for (const [type, listener] of listening) {
      host.removeEventListener(type, listener);
    }
    listening.clear();
  };

  const onGesture = (event: string): void => {
    if (unlocked) return;
    unlocked = true;
    // Detach first: the line below is written after an await, and a report must not find a gate still listening.
    detach();
    // The browser grants audio asynchronously, and it does not always grant it. `IAudio.unlock()` never rejects, so
    // the honest moment to write the line is once it settles: `contextState` is the browser's answer — `running` when
    // the resume was granted, still `suspended` when it was withheld (an autoplay-blocked frame, a host that refused
    // to build a context at all). Printing `running` at call time would claim an unlock that never arrived.
    void audio.unlock().then(
      (): void => {
        const status = audio.status();
        // `unlocked` is the browser's answer, not the gate's intention: an autoplay-blocked frame can take the
        // gesture and still leave the context suspended, and saying "unlocked" then would be the same lie in a
        // later tense. Sample rate and missing cues only mean something once there is a context to have them.
        report(
          `audio-gate: ${status.contextState} — ` +
            (status.unlocked
              ? `unlocked by ${event} @ ${String(status.sampleRate)} Hz, ` +
                `${String(status.missingAssets)} cue(s) with no file`
              : `${event} reached the gate, but the context did not resume`),
        );
      },
      (cause: unknown): void => {
        // `IAudio` promises an implementation never throws out of `unlock()`; this is the belt, not the plan.
        report(
          `audio-gate: failed — ${event} reached the gate, but the audio adapter rejected: ` +
            `${cause instanceof Error ? cause.message : String(cause)}`,
        );
      },
    );
  };

  for (const type of events) {
    const listener = (): void => onGesture(type);
    listening.set(type, listener);
    host.addEventListener(type, listener);
  }

  return {
    get attached(): readonly string[] {
      return [...listening.keys()];
    },
    get unlocked(): boolean {
      return unlocked;
    },
    detach,
  };
}

/**
 * The overlay's `audio:` segment (AUD-001), shaped like `inputOverlaySegment`'s contract: one label, read live
 * per frame, and derived from nothing but `IAudio.status()` — which is exactly four fields wide (`AudioStatus`,
 * `packages/shared/src/audio.ts`), so nothing here can invent a counter the contract does not have.
 *
 * Before the gesture it says what a player would otherwise only infer — nothing is playing yet, and why. After
 * it, the sample rate is on the line because the pack is authored at 48 kHz and a browser that hands this game a
 * 44.1 kHz context is playing transcoded assets; that is worth seeing on screen and not only in a log
 * (`packages/audio/src/audio-adapter.ts`). The missing count is the visible half of D-752's silence: with no
 * `assets/audio/` tree yet, every cue an entity asks for lands here rather than on the page.
 */
export function audioOverlaySegment(audio: IAudio): string {
  const status = audio.status();
  if (status.contextState === "closed") {
    // `dispose()` has run. "awaiting gesture" would promise a future that cannot arrive — no listener is left, and
    // the adapter will not build another context.
    return "audio: closed — disposed";
  }
  if (!status.unlocked) {
    return `audio: locked (${status.contextState}) — awaiting gesture`;
  }
  return (
    `audio: ${status.contextState} @ ${String(status.sampleRate)} Hz` + ` · missing ${String(status.missingAssets)}`
  );
}

