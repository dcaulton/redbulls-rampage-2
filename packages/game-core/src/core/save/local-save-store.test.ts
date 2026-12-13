/**
 * The localStorage adapter (CORE-001) — the seam `ISaveStore` (D-813) leaves open, and
 * the code that decides what "handle corrupt saves gracefully" costs a player.
 *
 * Storage is injected rather than read off `globalThis` because game-core's vitest pool
 * runs on `node` with no DOM; the `detectStorage` tests below install a temporary
 * `globalThis.localStorage` to cover the browser-only path.
 *
 * The behaviours pinned here are the ones a later packet cannot recover by trial and
 * error: a refused payload keeps its bytes at `<key>.corrupt`, an envelope from a newer
 * build is never trimmed, "no save yet" is not an error, and a quota failure reaches the
 * caller as a typed rejection so the shell can warn instead of losing progress.
 */

import { SAVE_VERSION, type SaveEnvelope, type SaveMigration } from "@rbr2/shared";
import { describe, expect, it } from "vitest";
import { SaveStoreError } from "./errors";
import { SAVE_STORAGE_KEY, createLocalSaveStore, detectStorage, type StorageLike } from "./local-save-store";

/** Storage double: a map plus the two failures a real browser can hand back. */
interface FakeStorage extends StorageLike {
  readonly values: Map<string, string>;
  /** Make the next `setItem` throw once, then behave again. */
  failNextWrite(error: Error): void;
  /** Make every `setItem` to this key throw — used to break the corrupt-key copy. */
  blockWritesTo(key: string): void;
  /** Make the next `removeItem` throw once — `clear()` must swallow this one. */
  failNextRemove(error: Error): void;
}

const fakeStorage = (initial: Record<string, string> = {}): FakeStorage => {
  const values = new Map<string, string>(Object.entries(initial));
  const blocked = new Set<string>();
  let writeError: Error | null = null;
  let removeError: Error | null = null;
  return {
    values,
    failNextWrite: (error: Error): void => {
      writeError = error;
    },
    blockWritesTo: (key: string): void => {
      blocked.add(key);
    },
    failNextRemove: (error: Error): void => {
      removeError = error;
    },
    getItem: (key: string): string | null => values.get(key) ?? null,
    setItem: (key: string, value: string): void => {
      if (writeError !== null) {
        const error = writeError;
        writeError = null;
        throw error;
      }
      if (blocked.has(key)) throw new Error(`writes to "${key}" are blocked`);
      values.set(key, value);
    },
    removeItem: (key: string): void => {
      if (removeError !== null) {
        const error = removeError;
        removeError = null;
        throw error;
      }
      values.delete(key);
    },
  };
};

/** A `localStorage` that throws on read, as a blocked third-party frame does. */
const unreadableStorage = (): StorageLike => ({
  getItem: (): string => {
    throw new Error("SecurityError: storage access denied");
  },
  setItem: (): void => undefined,
  removeItem: (): void => undefined,
});

/** Safari and Chrome disagree on the name; both must read as `quota-exceeded`. */
const quotaError = (name = "QuotaExceededError"): Error => Object.assign(new Error("quota full"), { name });

const storedEnvelope = (version: number = SAVE_VERSION): SaveEnvelope => ({
  version,
  createdAt: "2026-01-01T00:00:00.000Z",
  updatedAt: "2026-01-02T00:00:00.000Z",
  settings: { masterMuted: true },
  progress: { currentZoneId: "zone.midtown" },
  lockerStash: {},
  watchedCutscenes: [],
  challengeScores: {},
  sandboxState: {},
});

const captureRejection = async (run: () => Promise<unknown>): Promise<SaveStoreError> => {
  try {
    await run();
  } catch (error) {
    expect(error).toBeInstanceOf(SaveStoreError);
    return error as SaveStoreError;
  }
  throw new Error("expected the promise to reject with a SaveStoreError");
};

/** Temporarily stand in a `globalThis.localStorage` for the browser-only detection path. */
const withGlobalStorage = (storage: unknown, run: () => void): void => {
  const holder = globalThis as { localStorage?: unknown };
  const had = "localStorage" in holder;
  const previous = holder.localStorage;
  holder.localStorage = storage;
  try {
    run();
  } finally {
    if (had) holder.localStorage = previous;
    else delete holder.localStorage;
  }
};

describe("createLocalSaveStore: healthy storage", () => {
  it("reports no save for a first run without recording a failure", async () => {
    const store = createLocalSaveStore({ storage: fakeStorage() });
    await expect(store.load()).resolves.toBeNull();
    await expect(store.hasSave()).resolves.toBe(false);
    expect(store.lastError()).toBeNull();
    expect(store.status()).toEqual({ available: true, lastWrittenAt: null, lastError: null, bytesUsed: 0 });
  });

  it("round-trips an envelope and keeps its key", async () => {
    const storage = fakeStorage();
    const store = createLocalSaveStore({ storage });
    const envelope = storedEnvelope();

    await store.save(envelope);

    expect(storage.values.has(SAVE_STORAGE_KEY)).toBe(true);
    await expect(store.load()).resolves.toEqual(envelope);
    await expect(store.hasSave()).resolves.toBe(true);
  });

  it("honours a custom key", async () => {
    const storage = fakeStorage();
    const store = createLocalSaveStore({ storage, key: "rbr2.save.debug" });
    await store.save(storedEnvelope());
    expect(storage.values.has("rbr2.save.debug")).toBe(true);
    expect(storage.values.has(SAVE_STORAGE_KEY)).toBe(false);
  });

  it("reports the byte count and the envelope's own stamp as status", async () => {
    const store = createLocalSaveStore({ storage: fakeStorage() });
    const envelope = storedEnvelope();
    await store.save(envelope);
    expect(store.status()).toEqual({
      available: true,
      lastWrittenAt: envelope.updatedAt,
      lastError: null,
      bytesUsed: JSON.stringify(envelope).length,
    });
  });
});
describe("createLocalSaveStore: refused payloads", () => {
  it("keeps unreadable bytes at the corrupt sibling and reports the typed reason", async () => {
    const raw = "{ not json";
    const storage = fakeStorage({ [SAVE_STORAGE_KEY]: raw });
    const store = createLocalSaveStore({ storage });

    await expect(store.load()).resolves.toBeNull();

    const failure = store.lastError();
    expect(failure).toBeInstanceOf(SaveStoreError);
    expect(failure?.reason).toBe("corrupt-payload");
    expect(failure?.key).toBe(SAVE_STORAGE_KEY);
    expect(failure?.bytes).toBe(raw.length);
    expect(store.corruptPayloadKey()).toBe(`${SAVE_STORAGE_KEY}.corrupt`);
    expect(storage.values.get(`${SAVE_STORAGE_KEY}.corrupt`)).toBe(raw);
    // "Never write over a payload we could not read": the live key is left as it was.
    expect(storage.values.get(SAVE_STORAGE_KEY)).toBe(raw);
    expect(store.status().bytesUsed).toBe(0);
  });

  it("still refuses the save when the corrupt copy itself cannot be written", async () => {
    const raw = "{ not json";
    const storage = fakeStorage({ [SAVE_STORAGE_KEY]: raw });
    storage.blockWritesTo(`${SAVE_STORAGE_KEY}.corrupt`);
    const store = createLocalSaveStore({ storage });

    // A failed forensic copy must not turn into a throw, and must not touch the live key
    // — the bytes stay exactly where a developer can still recover them by hand.
    await expect(store.load()).resolves.toBeNull();

    expect(storage.values.has(`${SAVE_STORAGE_KEY}.corrupt`)).toBe(false);
    expect(storage.values.get(SAVE_STORAGE_KEY)).toBe(raw);
    expect(store.lastError()).toBeInstanceOf(SaveStoreError);
    expect(store.lastError()?.bytes).toBe(raw.length);
    // The refused forensic write is swallowed on purpose: the reason that survives is the
    // corruption itself, which is the one the UI-001 banner and the `save:` debug line need
    // — a second, less useful reason would only overwrite it.
    expect(store.lastError()?.reason).toBe("corrupt-payload");
  });

  it("refuses a payload that parses but is not an envelope", async () => {
    const storage = fakeStorage({ [SAVE_STORAGE_KEY]: "[]" });
    const store = createLocalSaveStore({ storage });

    await expect(store.load()).resolves.toBeNull();

    expect(store.lastError()).toMatchObject({ reason: "corrupt-payload" });
    expect(store.lastError()?.message).toContain("is not a SaveEnvelope");
  });

  it("refuses an envelope from a newer build without trimming the stored bytes", async () => {
    const future = JSON.stringify(storedEnvelope(SAVE_VERSION + 1));
    const storage = fakeStorage({ [SAVE_STORAGE_KEY]: future });
    const store = createLocalSaveStore({ storage });

    await expect(store.load()).resolves.toBeNull();

    // Rewriting it at our version would drop fields this build cannot see (03: "Handle
    // corrupt save versions gracefully" — the player keeps a save they can return to).
    expect(storage.values.get(SAVE_STORAGE_KEY)).toBe(future);
    expect(store.lastError()).toMatchObject({ reason: "future-version" });
    expect(store.lastError()?.message).toContain(`understands v${SAVE_VERSION}`);
    // A save we refused is still a save: the shell must not offer "new game" as though
    // the slot were empty.
    await expect(store.hasSave()).resolves.toBe(true);
  });

  it("reports a missing migration as its own reason, not as corrupt data", async () => {
    // `SAVE_MIGRATIONS` ships empty while `SAVE_VERSION` is 1, so a stored v0 is exactly
    // the gap the first real version bump will create if it forgets a step.
    const storage = fakeStorage({ [SAVE_STORAGE_KEY]: JSON.stringify(storedEnvelope(0)) });
    const store = createLocalSaveStore({ storage });

    await expect(store.load()).resolves.toBeNull();

    expect(store.lastError()).toMatchObject({ reason: "missing-migration" });
    expect(store.lastError()?.message).toContain("no save migration from v0");
  });

  it("loads a stored envelope through the registered chain and clears the error", async () => {
    const storage = fakeStorage({ [SAVE_STORAGE_KEY]: JSON.stringify(storedEnvelope(0)) });
    const migrations: SaveMigration[] = [(from) => ({ ...from, version: SAVE_VERSION })];
    const store = createLocalSaveStore({ storage, migrations });

    await expect(store.load()).resolves.toMatchObject({ version: SAVE_VERSION });
    expect(store.lastError()).toBeNull();
    expect(store.status().bytesUsed).toBe(storage.values.get(SAVE_STORAGE_KEY)?.length ?? 0);
  });

  it("reports every refusal through onError as it happens", async () => {
    const seen: SaveStoreError[] = [];
    const storage = fakeStorage({ [SAVE_STORAGE_KEY]: "{ broken" });
    const store = createLocalSaveStore({ storage, onError: (error) => seen.push(error) });

    await store.load();

    expect(seen).toHaveLength(1);
    expect(seen[0]?.reason).toBe("corrupt-payload");
  });

  it("clears the live key and resets status, leaving the corrupt copy alone", async () => {
    const storage = fakeStorage({ [SAVE_STORAGE_KEY]: "{ broken" });
    const store = createLocalSaveStore({ storage });
    await store.load();
    expect(store.corruptPayloadKey()).toBe(`${SAVE_STORAGE_KEY}.corrupt`);

    await store.clear();

    expect(storage.values.has(SAVE_STORAGE_KEY)).toBe(false);
    // A reset must not destroy bytes we deliberately preserved.
    expect(storage.values.get(`${SAVE_STORAGE_KEY}.corrupt`)).toBe("{ broken");
    expect(store.status()).toMatchObject({ lastWrittenAt: null, bytesUsed: 0 });
    await expect(store.hasSave()).resolves.toBe(false);
  });
});
describe("createLocalSaveStore: unavailable and full storage", () => {
  it("disables saving when there is no storage, and says so at once", async () => {
    const seen: SaveStoreError[] = [];
    const store = createLocalSaveStore({ storage: null, onError: (error) => seen.push(error) });

    // The boot records the condition up front so the debug overlay's `save:` line is
    // truthful before the first write is attempted (03: "Handle storage disabled").
    expect(seen).toHaveLength(1);
    expect(seen[0]?.reason).toBe("storage-unavailable");

    await expect(store.load()).resolves.toBeNull();
    await expect(store.hasSave()).resolves.toBe(false);
    await store.clear();
    await expect(store.save(storedEnvelope())).rejects.toMatchObject({ reason: "storage-unavailable" });

    // `status().lastError` is the message of the most recent refusal, which is the save
    // that was just attempted — not the boot-time notice the overlay would otherwise show.
    expect(store.status()).toEqual({
      available: false,
      lastWrittenAt: null,
      lastError: "cannot save; localStorage is unavailable",
      bytesUsed: 0,
    });
  });

  it("rejects a quota-exceeded save and records the reason for the warning", async () => {
    const storage = fakeStorage();
    const store = createLocalSaveStore({ storage });

    storage.failNextWrite(quotaError());
    const failure = await captureRejection(() => store.save(storedEnvelope()));

    expect(failure).toBeInstanceOf(SaveStoreError);
    expect(failure.reason).toBe("quota-exceeded");
    expect(failure.key).toBe(SAVE_STORAGE_KEY);
    expect(failure.bytes).toBe(JSON.stringify(storedEnvelope()).length);
    expect(store.lastError()).toMatchObject({ reason: "quota-exceeded" });
    expect(storage.values.has(SAVE_STORAGE_KEY)).toBe(false);
  });

  it("recognises both engine quota error names, and nothing else", async () => {
    const storage = fakeStorage();
    const store = createLocalSaveStore({ storage });

    storage.failNextWrite(Object.assign(new Error("legacy war"), { name: "NS_ERROR_DOM_QUOTA_REACHED" }));
    await expect(store.save(storedEnvelope())).rejects.toMatchObject({ reason: "quota-exceeded" });

    storage.failNextWrite(new Error("disk is gone"));
    await expect(store.save(storedEnvelope())).rejects.toMatchObject({ reason: "write-failed" });
  });

  it("leaves the previously stored save alone when a write is refused", async () => {
    const storage = fakeStorage();
    const store = createLocalSaveStore({ storage });
    const first = storedEnvelope();
    await store.save(first);

    storage.failNextWrite(quotaError());
    await expect(store.save(storedEnvelope(0))).rejects.toBeInstanceOf(SaveStoreError);

    // A refused save must not cost the player the save they already had.
    expect(storage.values.get(SAVE_STORAGE_KEY)).toBe(JSON.stringify(first));
    // And the stamp still describes what is actually on disk.
    expect(store.status().lastWrittenAt).toBe(first.updatedAt);
  });

  it("treats a throwing getItem as no save rather than a crash", async () => {
    const store = createLocalSaveStore({ storage: unreadableStorage() });

    await expect(store.load()).resolves.toBeNull();
    await expect(store.hasSave()).resolves.toBe(false);

    expect(store.lastError()).toMatchObject({ reason: "storage-unavailable" });
    expect(store.lastError()?.message).toBe(`reading "${SAVE_STORAGE_KEY}" threw`);
    // Storage exists — it only refuses reads — so `available` stays true and a later
    // read can still succeed; the shell sees the failure through `lastError`.
    expect(store.status().available).toBe(true);
  });

  it("records a failed clear without throwing at the reset button", async () => {
    const storage = fakeStorage();
    const store = createLocalSaveStore({ storage });
    await store.save(storedEnvelope());
    storage.failNextRemove(new Error("removal refused"));

    await expect(store.clear()).resolves.toBeUndefined();

    expect(store.lastError()).toMatchObject({ reason: "write-failed" });
    expect(store.status()).toMatchObject({ lastWrittenAt: null, bytesUsed: 0 });
  });
});

describe("detectStorage", () => {
  it("binds a global localStorage when one is present", () => {
    const backing = fakeStorage();
    withGlobalStorage(backing, () => {
      const storage = detectStorage();
      if (storage === null) throw new Error("detectStorage should have bound globalThis.localStorage");
      storage.setItem("probe", "1");
      expect(backing.values.get("probe")).toBe("1");
      expect(storage.getItem("probe")).toBe("1");
    });
  });

  it("returns null when there is no localStorage, as under node", () => {
    withGlobalStorage(undefined, () => expect(detectStorage()).toBeNull());
  });

  it("returns null when the global has no getItem", () => {
    withGlobalStorage({ setItem: () => undefined }, () => expect(detectStorage()).toBeNull());
  });

  it("returns null when touching the global throws, as in Safari private mode", () => {
    const holder = globalThis as { localStorage?: unknown };
    const descriptor = Object.getOwnPropertyDescriptor(globalThis, "localStorage");
    Object.defineProperty(globalThis, "localStorage", {
      configurable: true,
      get(): never {
        throw new Error("SecurityError: storage access denied");
      },
    });
    try {
      expect(detectStorage()).toBeNull();
    } finally {
      if (descriptor) Object.defineProperty(globalThis, "localStorage", descriptor);
      else delete holder.localStorage;
    }
  });
});


