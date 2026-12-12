import type {
  AudioBus,
  AudioCueId,
  AudioStatus,
  BarkId,
  CharacterId,
  IAudio,
  PlayOptions,
} from "@rbr2/shared";

export interface MockAudioStats {
  readonly cuesPlayed: number;
  readonly barksPlayed: number;
  readonly missingAssets: number;
  readonly unlockCalls: number;
  readonly disposeCalls: number;
}

/**
 * Headless audio double.
 *
 * Canon error handling (07 / shared/audio.ts): an implementation must never
 * throw out of a play* call — a missing asset is recorded and playback
 * continues silently. This mock asserts that invariant rather than trusting it.
 */
export class MockAudio implements IAudio {
  private readonly cueLog: Array<{ cueId: AudioCueId; options?: PlayOptions }> = [];
  private readonly barkLog: Array<{ barkId: BarkId; speaker: CharacterId; options?: PlayOptions }> = [];
  private readonly busLevels = new Map<AudioBus, number>();
  private readonly missing = new Set<string>();

  private _unlocked = false;
  private _music: AudioCueId | null = null;
  private _separation = 0;
  private _muted = false;
  private _disposeCalls = 0;

  /** Cue ids that should be treated as missing assets. */
  markMissing(...cueIds: string[]): void {
    for (const id of cueIds) this.missing.add(id);
  }

  get unlocked(): boolean {
    return this._unlocked;
  }

  async unlock(): Promise<void> {
    this._unlocked = true;
  }

  playCue(cueId: AudioCueId, options?: PlayOptions): void {
    if (this.missing.has(cueId)) return;
    this.cueLog.push({ cueId, options });
  }

  playBark(barkId: BarkId, speaker: CharacterId, options?: PlayOptions): void {
    if (this.missing.has(barkId)) return;
    this.barkLog.push({ barkId, speaker, options });
  }

  setMusic(cueId: AudioCueId | null, options?: PlayOptions): void {
    this._music = cueId;
    if (cueId) this.cueLog.push({ cueId, options });
  }

  get music(): AudioCueId | null {
    return this._music;
  }

  setRedbullsSeparation(separation: number): void {
    this._separation = clamp01(separation);
  }

  get redbullsSeparation(): number {
    return this._separation;
  }

  setBusLevel(bus: AudioBus, level: number): void {
    this.busLevels.set(bus, clamp01(level));
  }

  busLevel(bus: AudioBus): number {
    return this.busLevels.get(bus) ?? 1;
  }

  setMasterMuted(muted: boolean): void {
    this._muted = muted;
  }

  get muted(): boolean {
    return this._muted;
  }

  get cues(): readonly { cueId: AudioCueId; options?: PlayOptions }[] {
    return this.cueLog;
  }

  get barks(): readonly { barkId: BarkId; speaker: CharacterId; options?: PlayOptions }[] {
    return this.barkLog;
  }

  status(): AudioStatus {
    return {
      unlocked: this._unlocked,
      contextState: this._unlocked ? "running" : "suspended",
      sampleRate: 48000,
      missingAssets: this.missing.size,
    };
  }

  get stats(): MockAudioStats {
    return {
      cuesPlayed: this.cueLog.length,
      barksPlayed: this.barkLog.length,
      missingAssets: this.missing.size,
      unlockCalls: this._unlocked ? 1 : 0,
      disposeCalls: this._disposeCalls,
    };
  }

  resetStats(): void {
    this.cueLog.length = 0;
    this.barkLog.length = 0;
    this.missing.clear();
    this._disposeCalls = 0;
  }

  dispose(): void {
    this._disposeCalls += 1;
    this._unlocked = false;
    this._music = null;
  }
}

function clamp01(value: number): number {
  return Math.min(1, Math.max(0, value));
}
