/**
 * AUD-001 — the audio user-gesture gate (07:131 boot step 2, "input mapping + audio unlock").
 *
 * Why this file exists: a browser will not start an `AudioContext` until the user has actually interacted with
 * the page, and `packages/shared/src/audio.ts` makes that the shell's problem — `IAudio.unlock()` "Must be called
 * from a user gesture (browser autoplay policy)". A DOM listener is a composition-root job, the same reason
 * `boot.ts` attaches and detaches the input adapter (INP-001) and the pointer-lock request (PLY-003).
 *
 * What is deliberately *not* here: no `AudioContext` and no audio numbers. The gate takes an `IAudio` and calls one
 * method on it, so it can be tested with a recording fake and the browser types stay inside the adapter. The events
 * chosen are the two a desktop player performs first, and both are user activation triggers in the engines this game
 * targets; `pointerdown` rather than `click` because the wait ends the moment the button goes down, and a click would
 * also fire after a drag the player meant for the camera.
 *
 * AMB-001 added the zone-bed host helper at the bottom of the file. It is the one place this module speaks
 * `@rbr2/audio`, and it imports the package's own `isZoneAmbienceControls` probe rather than re-declaring the seam
 * locally — a host that wrote its own `typeof audio.startZoneAmbience` check would be free to call a method the
 * adapter does not have.
 */

import { type ActiveZoneAmbience, isZoneAmbienceControls } from "@rbr2/audio";
import type { ActiveZone, IAudio } from "@rbr2/shared";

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

/**
 * The slice of a zone record the room picker reads. `boot()`'s content records are parsed `Record<string, unknown>`
 * values, so both fields are `unknown` and read defensively: naming a narrower type here would only move a cast from
 * the caller to here, and the vocabulary decision belongs to `@rbr2/audio` anyway.
 */
export interface ZoneAmbienceRecord {
  readonly id?: unknown;
  readonly tags?: unknown;
}

/**
 * Put the active zone's room under the game (AMB-001, D-904).
 *
 * `boot()` has already resolved where the player is: {@link ActiveZone} is the renderer's answer, and the record is
 * the content pack's answer about the same id. This pairs them and hands the pair to the adapter's seam — the room
 * itself is chosen by `@rbr2/audio` from the zone's tags, so the composition root names a zone and never a room
 * (`packages/audio/src/music/zone-ambience.ts` owns that vocabulary).
 *
 * Called once, before the gesture gate has opened. The adapter queues the bed and starts it at `unlock()`; nothing
 * audible happens here, which is what lets `boot()` say this before a player has pressed anything (D-580).
 *
 * Returns the room now assigned, or `null` when there is nothing to assign it to: an `IAudio` without the seam
 * (`MockAudio`, a stub dependency, a host that refused to build an `AudioContext`), or no active zone. Both are
 * silence, not failure — `IAudio`'s published contract is four methods wide, and a host may not assume more of it
 * than the contract, so this probes rather than casts.
 */
export function startActiveZoneAmbience(
  audio: IAudio,
  activeZones: readonly ActiveZone[],
  contentZones: readonly ZoneAmbienceRecord[],
): ActiveZoneAmbience | null {
  if (!isZoneAmbienceControls(audio)) return null;
  // `weight === 1` is the zone the renderer treats as loaded and visible — the same pick `boot.ts` makes for the
  // crowd and patrol blocks. `?? [0]` covers the single-active-zone case a partial stream still answers with.
  const active = activeZones.find((zone) => zone.weight === 1) ?? activeZones[0];
  if (active === undefined) return null;
  const record = contentZones.find((zone) => zone.id === active.zoneId);
  // An absent record — a fallback boot with no content pack — carries no tags, and a `tags` field that is not an
  // array is read the same way: no tags is the school default, and a zone with an odd JSON field must not cost the
  // player a room, let alone a boot.
  const tags: unknown = record?.tags;
  audio.startZoneAmbience(active.zoneId, Array.isArray(tags) ? tags : []);
  return audio.activeZoneAmbience();
}

