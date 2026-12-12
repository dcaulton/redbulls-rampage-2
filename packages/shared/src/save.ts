/**
 * Save contracts.
 *
 * Canon (D-705, 07 "Save system"): versioned save envelope, localStorage adapter
 * first, IndexedDB-ready interface, migrations per version, debounced writes,
 * graceful quota errors.
 */

import type { ItemId, WorldFlagId, ZoneId } from "./ids";

export const SAVE_VERSION = 1 as const;

export interface SaveSettings {
  readonly masterMuted?: boolean;
  readonly busLevels?: Readonly<Record<string, number>>;
  readonly qualityTier?: "high" | "medium" | "low" | "auto";
  readonly showDebugOverlay?: boolean;
}

export interface SaveProgress {
  readonly currentZoneId?: ZoneId;
  readonly flags?: Readonly<Record<WorldFlagId, boolean | number | string>>;
}

export interface SaveEnvelope {
  readonly version: number;
  readonly createdAt: string;
  readonly updatedAt: string;
  readonly settings: SaveSettings;
  readonly progress: SaveProgress;
  /** Per-locker stash persistence. Canon: D-313. Key is the locker entity id. */
  readonly lockerStash: Readonly<Record<string, readonly ItemId[]>>;
  /** So cutscenes do not repeat unnecessarily. */
  readonly watchedCutscenes: readonly string[];
  readonly challengeScores: Readonly<Record<string, number>>;
  /** TODO (07): exact fields pending reset/inventory rules. Keep minimal. */
  readonly sandboxState: Readonly<Record<string, unknown>>;
}

export interface SaveStatus {
  readonly available: boolean;
  readonly lastWrittenAt: string | null;
  readonly lastError: string | null;
  readonly bytesUsed: number;
}

/**
 * Adapter interface. The localStorage implementation is owned by Game Core
 * (CORE-001); IndexedDB may replace it later without changing game code.
 */
export interface ISaveStore {
  /** Resolve to null when no save exists or the store is unavailable. */
  load(): Promise<SaveEnvelope | null>;
  save(envelope: SaveEnvelope): Promise<void>;
  clear(): Promise<void>;
  status(): SaveStatus;
  /** Raw existence check without parsing the full envelope. */
  hasSave(): Promise<boolean>;
}

/** Migration signature; index N upgrades version N to version N+1. */
export type SaveMigration = (save: SaveEnvelope) => SaveEnvelope;

export function emptySaveEnvelope(nowIso: string): SaveEnvelope {
  return {
    version: SAVE_VERSION,
    createdAt: nowIso,
    updatedAt: nowIso,
    settings: {},
    progress: {},
    lockerStash: {},
    watchedCutscenes: [],
    challengeScores: {},
    sandboxState: {},
  };
}
