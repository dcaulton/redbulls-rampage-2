/**
 * localStorage save adapter (CORE-001).
 *
 * 07_TECH_ARCHITECTURE.md "Save system": the **store** is an interface, localStorage
 * is one implementation. That seam is `ISaveStore` in `@rbr2/shared` (D-813 froze it
 * with Cloud Save deliberately in mind), and this file implements it. The second
 * half of the seam is `StorageLike` below: game-core's vitest pool runs on `node`
 * with no DOM, so a store that reached for `globalThis.localStorage` directly could
 * only be tested through `apps/web`. Injecting storage — like
 * `createRampageBoot({ physics })` already does for the one thing 07 demands be
 * injected — keeps the whole save story unit-testable in the game-core pool.
 *
 * Failure policy (03_CORE_LOOP.md "Save system": "Handle corrupt save versions
 * gracefully"):
 *   - Nothing stored            -> `load()` resolves `null` ("fresh game", normal).
 *   - Unparseable / wrong shape -> `null`, the error is recorded, and the raw bytes
 *                                  are preserved at `<key>.corrupt` so a future
 *                                  build can still recover them. We never write
 *                                  over a payload we could not read.
 *   - Newer envelope than this  -> `null` + `future-version`. Trimming a future save
 *                                  to our shape would destroy fields we cannot see.
 *   - `localStorage` disabled   -> available:false, `load()` null, `save()` rejects.
 *   - Quota                     -> `save()` rejects with `quota-exceeded` so the
 *                                  shell can warn "progress is not being saved"
 *                                  rather than lose it silently (07: "Graceful
 *                                  quota errors").
 */

import type { ISaveStore, SaveEnvelope, SaveMigration, SaveStatus } from "@rbr2/shared";
import { SaveStoreError, isQuotaError } from "./errors";
import {
  SAVE_MIGRATIONS,
  parseStoredEnvelope,
  runSaveMigrations,
} from "./migrations";

/**
 * The only save key game-core uses. The `.v1` suffix is belt-and-braces next to
 * `SaveEnvelope.version`: it keeps two builds of different save versions from
 * clobbering each other on the same origin during development.
 */
export const SAVE_STORAGE_KEY = "rbr2.save.v1";

/** The subset of the DOM `Storage` interface this adapter needs. */
export interface StorageLike {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

/** The DOM `Storage` methods, bound — reading them off `window` unbound throws. */
export function detectStorage(): StorageLike | null {
  try {
    const storage = (globalThis as { localStorage?: StorageLike }).localStorage;
    if (!storage || typeof storage.getItem !== "function") return null;
    return {
      getItem: (key: string): string | null => storage.getItem(key),
      setItem: (key: string, value: string): void => storage.setItem(key, value),
      removeItem: (key: string): void => storage.removeItem(key),
    };
  } catch (error) {
    // Safari private mode and blocked-third-party storage throw on *touch*, not on
    // read. Either way the answer is "no storage", not "crash the boot".
    void error;
    return null;
  }
}

export interface LocalSaveStoreOptions {
  /** Injected storage. Default: `detectStorage()`. Pass `null` for a memoryless run. */
  readonly storage?: StorageLike | null;
  readonly key?: string;
  readonly migrations?: readonly SaveMigration[];
  /** Called for every recorded failure — the debug overlay and `save.failed` both hang off this. */
  readonly onError?: (error: SaveStoreError) => void;
}

export interface LocalSaveStore extends ISaveStore {
  /** Synchronous snapshot for the debug overlay's `save:` line (07:389). */
  status(): SaveStatus;
  /** Most recent failure as a typed error, or `null`. Cleared by the next successful load or save. */
  lastError(): SaveStoreError | null;
  /** Key holding a preserved unparseable payload, or `null` if there was none. */
  corruptPayloadKey(): string | null;
}

/**
 * The localStorage implementation of `ISaveStore`. Every method is async because
 * the contract is async (D-813: one interface for localStorage today and Cloud Save
 * later); the localStorage calls themselves are synchronous and the awaits are only
 * at the boundary.
 */
export function createLocalSaveStore(options: LocalSaveStoreOptions = {}): LocalSaveStore {
  const key = options.key ?? SAVE_STORAGE_KEY;
  const corruptKey = `${key}.corrupt`;
  const storage = options.storage === undefined ? detectStorage() : options.storage;
  const migrations = options.migrations ?? SAVE_MIGRATIONS;

  let lastError: SaveStoreError | null = null;
  let lastWrittenAt: string | null = null;
  let preservedKey: string | null = null;
  let bytes = 0;

  const record = (error: SaveStoreError): void => {
    lastError = error;
    options.onError?.(error);
  };

  // "Gracefully" must not mean "quietly delete the player's progress": the bytes we
  // could not read are kept where a future build (or a person debugging) can find them.
  const preserveUnreadablePayload = (raw: string): void => {
    if (!storage) return;
    try {
      storage.setItem(corruptKey, raw);
      preservedKey = corruptKey;
    } catch (error) {
      // Best-effort. A full disk must not turn one unreadable save into a crash.
      void error;
    }
  };

  if (storage === null) {
    record(new SaveStoreError("storage-unavailable", "localStorage is unavailable; saves are disabled"));
  }

  const readRaw = (): string | null => {
    if (!storage) return null;
    try {
      return storage.getItem(key);
    } catch (error) {
      record(new SaveStoreError("storage-unavailable", `reading "${key}" threw`, { key, cause: error }));
      return null;
    }
  };

  const store: LocalSaveStore = {
    async load(): Promise<SaveEnvelope | null> {
      const raw = readRaw();
      // Absent is not an error: it is the ordinary first-run answer.
      if (raw === null) return null;
      try {
        const envelope = runSaveMigrations(parseStoredEnvelope(raw, key), migrations, { key });
        lastError = null;
        bytes = raw.length;
        return envelope;
      } catch (error) {
        record(
          error instanceof SaveStoreError
            ? error
            : new SaveStoreError("corrupt-payload", `loading "${key}" threw`, { key, cause: error }),
        );
        preserveUnreadablePayload(raw);
        return null;
      }
    },

    async save(envelope: SaveEnvelope): Promise<void> {
      if (!storage) {
        const failure = new SaveStoreError("storage-unavailable", "cannot save; localStorage is unavailable", {
          key,
        });
        record(failure);
        throw failure;
      }
      const payload = JSON.stringify(envelope);
      try {
        storage.setItem(key, payload);
      } catch (error) {
        const failure = new SaveStoreError(
          isQuotaError(error) ? "quota-exceeded" : "write-failed",
          `writing "${key}" threw`,
          { key, bytes: payload.length, cause: error },
        );
        record(failure);
        throw failure;
      }
      bytes = payload.length;
      // `SaveStatus.lastWrittenAt` is the ISO stamp from the contract, not a wall
      // clock read here: the envelope carries the timestamp the service gave it.
      lastWrittenAt = envelope.updatedAt;
      lastError = null;
    },

    async clear(): Promise<void> {
      // No storage, nothing to clear. Clearing is deliberately not an error here —
      // UI-001's "reset save" runs on the same path whether or not saving works.
      if (!storage) return;
      try {
        storage.removeItem(key);
      } catch (error) {
        record(new SaveStoreError("write-failed", `removing "${key}" threw`, { key, cause: error }));
      }
      lastWrittenAt = null;
      bytes = 0;
    },

    async hasSave(): Promise<boolean> {
      return readRaw() !== null;
    },

    status(): SaveStatus {
      return {
        available: storage !== null,
        lastWrittenAt,
        lastError: lastError?.message ?? null,
        bytesUsed: bytes,
      };
    },

    lastError(): SaveStoreError | null {
      return lastError;
    },

    corruptPayloadKey(): string | null {
      return preservedKey;
    },
  };

  return store;
}

