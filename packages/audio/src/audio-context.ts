/**
 * The one place in this package allowed to name a real `AudioContext` — and the reason it is a *factory*.
 *
 * `docs/context/07_TECH_ARCHITECTURE.md:158` puts the autoplay gate here ("audio user-gesture gate"), and
 * `packages/shared/src/audio.ts:83` states the consequence for construction: "Creating the adapter must not
 * start audio; the browser only permits it inside a user gesture, and the caller is responsible for that
 * gesture." So the constructor of `AudioAdapter` takes a factory rather than a context: nothing in this package
 * can reach `new AudioContext()` without going through `IAudio.unlock()`, and the unit test asserts the factory
 * has not been called until then.
 *
 * Reading `globalThis` at module scope is not an option for the same reason: `vitest.config.ts` runs the unit
 * project on `node`, where neither `AudioContext` nor `webkitAudioContext` exists, and a top-level read would
 * break `import "@rbr2/audio"` before any test ran. Hence the resolver below runs at call time.
 */

import type { AudioContextConstructorLike, AudioContextLike } from "./webaudio-types";

/**
 * Makes a context, or returns `null` when this host has no WebAudio.
 *
 * Nullable because that is the honest signature: a host without `AudioContext` is a supported outcome (the
 * adapter degrades to inert silence and says so) rather than a crash. A test passes a closure returning a fake
 * graph, a counting wrapper, or `() => null` to stand in for a browser with WebAudio disabled.
 */
export type AudioContextFactory = () => AudioContextLike | null;

/** The prefixed constructor Safari shipped for years, if that is all this host has. */
interface AudioContextGlobals {
  AudioContext?: AudioContextConstructorLike;
  webkitAudioContext?: AudioContextConstructorLike;
}

/**
 * The browser's own constructor, resolved per call.
 *
 * Returns a factory so the "no WebAudio here" answer arrives as `null` from the same shape a test injects, and
 * so a host that gains a WebAudio implementation later (an iframe that finishes loading, a polyfill installed
 * after boot) still gets audio on the next gesture.
 */
export function defaultAudioContextFactory(): AudioContextFactory {
  return (): AudioContextLike | null => {
    // The double cast is load-bearing. `lib.dom`'s `AudioContext` is *nearly* `AudioContextLike` — it is not
    // exactly it (`PannerNode.refDistance` is typed a number there, `decodeAudioData` is overloaded), and TS
    // refuses the single cast over the difference. Widening `webaudio-types` to match lib.dom's older shapes is
    // the other fix; either way the honest claim lives here, at the one place a browser object enters the graph.
    const globals = globalThis as unknown as AudioContextGlobals;
    const Constructor = globals.AudioContext ?? globals.webkitAudioContext;
    if (Constructor === undefined) return null;
    return new Constructor();
  };
}

/**
 * A factory that always answers `null` — what {@link AudioAdapter} behaves as under `node`, and what a test
 * passes to pin the degraded path without deleting the seam.
 */
export function unavailableAudioContextFactory(): AudioContextFactory {
  return () => null;
}