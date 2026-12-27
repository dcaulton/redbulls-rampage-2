/**
 * Turning a {@link MusicNote} into sound: one oscillator with an envelope, or one filtered noise swell.
 *
 * This is the only file in the package that creates a *sound-producing* node for generated audio, so it is where the
 * host's synth capabilities get asked about. AUD-001 set the precedent at `webaudio-types.ts:75-79` — `createPanner?`
 * is optional because a host without one is a **capability question, not a wish** — and D5's rule from
 * `audio-adapter.ts` carries straight over: a fallback is a log line and a quieter mix, never an exception thrown at
 * the game loop. A host without `createOscillator` is not a host this file gets to crash in.
 *
 * The envelope is written through `AudioParam` ramp methods **when the host has them** and falls back to a plain
 * `.value` step when it does not. That is not decorative: `AudioParamLike` is a structural surface, the fakes in this
 * suite are allowed to carry `value` alone, and a note with hard edges is a worse note, not a failed packet.
 */

import type { AudioContextLike, AudioParamLike, AudioScheduledSourceLike, OscillatorTypeLike } from "../webaudio-types";
import { MUSIC_NOTE_ATTACK_SEC, MUSIC_NOTE_RELEASE_FRACTION, type MusicVoiceKind } from "./types";

/** How far below full scale the synthesised bed sits, before its bus fader. */
export const SYNTH_HEADROOM = 0.5;

/** The band the ambience's noise swell sits in — air and room tone, not a hiss. */
export const NOISE_FILTER_HZ = 420;

/** The band for the distant rumble every fourth bar (06:173: "a freight car two yards away"). */
export const RUMBLE_FILTER_HZ = 95;

/** How wide either noise band is. Low and broad: a swell with a pitch to notice is the wrong swell. */
export const NOISE_FILTER_Q = 0.7;

/** Seconds of white noise generated once per rig and looped under each swell. */
export const NOISE_BUFFER_SEC = 1.5;

/**
 * What the host can synthesise with, read off the context once per rig. Every field is something the score could be
 * missing, in the `createPanner?` mould: the answer changes what gets scheduled, and nothing else.
 */
export interface SynthCapabilities {
  readonly oscillators: boolean;
  readonly filters: boolean;
  readonly noise: boolean;
  readonly envelopes: boolean;
}

/** Probing is a member check, never a `try` — a host either exposes the factory or it does not. */
export function synthCapabilitiesOf(context: AudioContextLike): SynthCapabilities {
  return {
    oscillators: typeof context.createOscillator === "function",
    filters: typeof context.createBiquadFilter === "function",
    noise: typeof context.createBuffer === "function",
    envelopes: typeof context.createGain === "function" && envelopeMethodsPresent({ value: 0 }),
  };
}

/**
 * `AudioParamLike` declares `setValueAtTime` / `linearRampToValueAtTime` / `cancelScheduledValues` as optional, so
 * the check is per param rather than per host: a fake that supplies a ramp-less gain still gets notes, just stepped.
 */
export function envelopeMethodsPresent(param: AudioParamLike): boolean {
  return typeof param.setValueAtTime === "function" && typeof param.linearRampToValueAtTime === "function";
}

/** One voice's timbre: the wave, and its share of the bed. */
export interface VoiceTimbre {
  readonly type: OscillatorTypeLike;
  readonly gainScale: number;
  readonly attackSec: number;
}

/**
 * The four oscillator roles. The pitch an oscillator is pointed at is a frequency, so the register a role lives in is
 * decided by the tables (`tables.ts` folds octaves there), not here — a `detune` param would be the wrong tool.
 */
export const VOICE_TIMBRES: Readonly<Record<Exclude<MusicVoiceKind, "noise">, VoiceTimbre>> = {
  lead: { type: "triangle", gainScale: 0.42, attackSec: MUSIC_NOTE_ATTACK_SEC },
  bass: { type: "sine", gainScale: 0.55, attackSec: MUSIC_NOTE_ATTACK_SEC },
  pad: { type: "sine", gainScale: 0.16, attackSec: 0.18 },
  drone: { type: "sine", gainScale: 0.3, attackSec: 0.6 },
};

/**
 * Attack–hold–release on one param. Falls back to a single `.value` step and returns `false` when the host's param
 * has no ramp methods, which is the caller's cue to count a fallback — once, not per note.
 */
export function shapeEnvelope(
  param: AudioParamLike,
  when: number,
  peak: number,
  endAt: number,
  attackSec: number,
  releaseSec: number,
): boolean {
  if (!envelopeMethodsPresent(param)) {
    param.value = peak;
    return false;
  }
  const span = Math.max(0.01, endAt - when);
  const attack = Math.min(Math.max(attackSec, 0.001), span * 0.4);
  const release = Math.min(Math.max(releaseSec, 0.005), span * 0.6);
  param.setValueAtTime?.(0, when);
  param.linearRampToValueAtTime?.(peak, when + attack);
  param.setValueAtTime?.(peak, endAt - release);
  param.linearRampToValueAtTime?.(0, endAt);
  return true;
}

/**
 * Stop a voice without letting the host's opinion about a node that already ended become an exception — the rule
 * `audio-adapter.ts`'s `stopVoice` states for one-shots: the node is gone, the voice is forgotten, gameplay hears
 * nothing.
 */
export function stopVoiceSafe(source: AudioScheduledSourceLike, when = 0): void {
  try {
    source.stop(when);
  } catch {
    // Already stopped, or never started: both mean the voice is over.
  }
}

/** How much of a note's length is release, floored so a sixteenth at 92 BPM still has an attack left. */
export function releaseOf(durationSec: number): number {
  return Math.max(0.02, durationSec * MUSIC_NOTE_RELEASE_FRACTION);
}
