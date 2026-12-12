/**
 * Audio adapter contract.
 *
 * Owned implementation: packages/audio. The autoplay/user-gesture gate is wired
 * by apps/web (composition root) per 07 "apps/web wires: Audio user-gesture gate".
 */

import type { AudioCueId, BarkId, CharacterId } from "./ids";
import type { Vector3 } from "./geometry";

/**
 * Mixer buses. The Redbulls bus is separate on purpose so band audio can be
 * ducked independently (06_AUDIO_AND_VISUAL_STYLE.md).
 */
export type AudioBus = "master" | "music" | "sfx" | "bark" | "redbulls" | "ui" | "ambience";

export interface PositionalParams {
  readonly position: Vector3;
  readonly refDistance?: number;
  readonly maxDistance?: number;
  readonly rolloffFactor?: number;
}

export interface PlayOptions {
  readonly bus?: AudioBus;
  readonly gain?: number;
  readonly playbackRate?: number;
  readonly positional?: PositionalParams;
}

export interface AudioStatus {
  readonly unlocked: boolean;
  readonly contextState: "suspended" | "running" | "closed";
  readonly sampleRate: number;
  readonly missingAssets: number;
}

/**
 * Canon error handling (07): "If an audio asset fails, continue silently with a
 * logged warning." Implementations must never throw out of a play* call.
 */
export interface IAudio {
  /** Create/resume the AudioContext. Must be called from a user gesture. */
  unlock(): Promise<void>;
  readonly unlocked: boolean;

  playCue(cueId: AudioCueId, options?: PlayOptions): void;
  playBark(barkId: BarkId, speaker: CharacterId, options?: PlayOptions): void;

  setMusic(cueId: AudioCueId | null, options?: PlayOptions): void;
  /** Band separation 0..1; higher pushes The Redbulls further back in the mix. */
  setRedbullsSeparation(separation: number): void;

  setBusLevel(bus: AudioBus, level: number): void;
  setMasterMuted(muted: boolean): void;

  status(): AudioStatus;
  dispose(): void;
}
