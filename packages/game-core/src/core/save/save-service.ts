/**
 * Save write policy (CORE-001).
 *
 * `ISaveStore` (D-813) says *where* a save goes. It deliberately says nothing about
 * *when*, because that is the part with a design in it: 03_CORE_LOOP.md "Save
 * system" requires a **debounced autosave**, `world.state.loaded` triggering a save,
 * and a flush on tab close. This file owns the when, and nothing else — it never
 * touches storage, migrations, or the DOM.
 *
 *   - **Throttled, not debounced.** `requestSave()` opens a `debounceMs` window and
 *     later requests join it rather than pushing it back. A true debounce can be
 *     starved by a player who keeps changing things, which is exactly when a save is
 *     most likely to be needed.
 *   - **One write in flight.** `flush()` returns the in-flight promise instead of
 *     starting a second write, so `zone.complete` arriving during a `beforeunload`
 *     flush cannot interleave two envelopes.
 *   - **The envelope is immutable from the outside.** `mutate()` takes a pure
 *     transform. That stops PRNK/CONTENT/PERF from handing a half-edited object to
 *     other listeners, and lets the debug overlay show a save that is genuinely
 *     consistent rather than one caught mid-edit.
 */

import type { EventBus, ISaveStore, SaveEnvelope, ZoneId } from "@rbr2/shared";
import { SaveStoreError } from "./errors";
import { emptySaveEnvelope } from "./migrations";

/** 03_CORE_LOOP.md "Autosave triggers": debounced. The interval itself is this packet's call. */
export const SAVE_DEBOUNCE_MS = 2000;

export type SaveTimerHandle = unknown;
export type SaveScheduleFn = (callback: () => void, ms: number) => SaveTimerHandle;
export type SaveCancelFn = (handle: SaveTimerHandle) => void;

export interface SaveServiceOptions {
  readonly store: ISaveStore;
  readonly bus?: EventBus;
  readonly debounceMs?: number;
  /** Epoch milliseconds. Injectable so tests control `createdAt` / `updatedAt`. */
  readonly now?: () => number;
  readonly schedule?: SaveScheduleFn;
  readonly cancel?: SaveCancelFn;
}

export type SaveOutcome =
  | { readonly ok: true; readonly updatedAt: string }
  | { readonly ok: false; readonly error: string };

export interface SaveService {
  /**
   * Read through the store (which runs migrations). Resolves `null` for a fresh
   * game — the service keeps a valid empty envelope either way, so callers never
   * have to branch on "is there a save" before mutating.
   */
  load(): Promise<SaveEnvelope | null>;
  current(): SaveEnvelope;
  /** Replace the envelope with a pure transform of it, then request a save. */
  mutate(transform: (envelope: SaveEnvelope) => SaveEnvelope, reason: string): SaveEnvelope;
  updateSettings(patch: Partial<SaveEnvelope["settings"]>, reason?: string): SaveEnvelope;
  /**
   * Record the zone the player is in (`SaveProgress.currentZoneId`). Idempotent:
   * re-entering the zone that is already current returns the envelope untouched and
   * schedules no write, which is what makes it safe to call from a zone-load hook
   * that can fire twice (hot reload, retry after a failed load).
   *
   * Zone *completion* is world-flag state and belongs to WRLD-001; the contract has
   * no `completedZones` list (`SaveEnvelope.progress` is `SaveProgress`, which carries
   * `currentZoneId` and `flags` only). Write completion flags through `mutate` with
   * the `flag.*` ids that packet owns rather than letting this service invent a
   * second source of truth for them.
   */
  setCurrentZone(zoneId: ZoneId, reason?: string): SaveEnvelope;
  requestSave(reason: string): void;
  /** Write now, cancelling any pending window. Returns the running write if there is one. */
  flush(): Promise<SaveOutcome>;
  hasPendingWrite(): boolean;
  /** Drop the stored save and return to a fresh envelope (UI-001's "reset save"). */
  reset(): Promise<SaveEnvelope>;
}

export function createSaveService(options: SaveServiceOptions): SaveService {
  const { store, bus } = options;
  const debounceMs = options.debounceMs ?? SAVE_DEBOUNCE_MS;
  const now = options.now ?? ((): number => Date.now());
  const schedule =
    options.schedule ?? ((callback: () => void, ms: number): SaveTimerHandle => setTimeout(callback, ms));
  const cancel =
    options.cancel ??
    ((handle: SaveTimerHandle): void => {
      clearTimeout(handle as ReturnType<typeof setTimeout>);
    });
  const nowIso = (): string => new Date(now()).toISOString();

  let envelope = emptySaveEnvelope(nowIso());
  let dirty = false;
  let handle: SaveTimerHandle = null;
  let inFlight: Promise<SaveOutcome> | null = null;

  const write = async (): Promise<SaveOutcome> => {
    const updatedAt = nowIso();
    const payload: SaveEnvelope = { ...envelope, createdAt: envelope.createdAt || updatedAt, updatedAt };
    try {
      await store.save(payload);
      // Adopt the timestamps only once the store accepted the payload: a failed
      // write leaves the envelope dirty so the next flush retries it.
      envelope = payload;
      dirty = false;
      bus?.emit("save.completed", { updatedAt });
      return { ok: true, updatedAt };
    } catch (error) {
      const reason = error instanceof SaveStoreError ? `${error.reason}: ${error.message}` : String(error);
      // The contract names the field `error` (`GameEventMap["save.failed"]`), not
      // `reason` — the reason enum stays on the SaveStoreError the debug overlay reads.
      bus?.emit("save.failed", { error: reason });
      return { ok: false, error: reason };
    }
  };

  const cancelWindow = (): void => {
    if (handle === null) return;
    cancel(handle);
    handle = null;
  };

  const flush = (): Promise<SaveOutcome> => {
    cancelWindow();
    if (inFlight) return inFlight;
    if (!dirty) return Promise.resolve({ ok: true, updatedAt: envelope.updatedAt });
    const pending = write().then((outcome): SaveOutcome => {
      if (inFlight === pending) inFlight = null;
      return outcome;
    });
    inFlight = pending;
    return pending;
  };

  const requestSave = (reason: string): void => {
    dirty = true;
    bus?.emit("save.requested", { reason });
    if (handle !== null) return;
    handle = schedule(() => {
      handle = null;
      void flush();
    }, debounceMs);
  };

  const mutate = (transform: (envelope: SaveEnvelope) => SaveEnvelope, reason: string): SaveEnvelope => {
    envelope = transform(envelope);
    requestSave(reason);
    return envelope;
  };

  return {
    async load(): Promise<SaveEnvelope | null> {
      const stored = await store.load();
      if (stored === null) return null;
      envelope = stored;
      dirty = false;
      return stored;
    },
    current(): SaveEnvelope {
      return envelope;
    },
    mutate,
    updateSettings(patch, reason = "settings"): SaveEnvelope {
      return mutate((current) => ({ ...current, settings: { ...current.settings, ...patch } }), reason);
    },
    setCurrentZone(zoneId, reason = `zone:${zoneId}`): SaveEnvelope {
      if (envelope.progress.currentZoneId === zoneId) return envelope;
      return mutate((current) => ({ ...current, progress: { ...current.progress, currentZoneId: zoneId } }), reason);
    },
    requestSave,
    flush,
    hasPendingWrite(): boolean {
      return dirty || handle !== null || inFlight !== null;
    },
    async reset(): Promise<SaveEnvelope> {
      cancelWindow();
      await store.clear();
      envelope = emptySaveEnvelope(nowIso());
      dirty = false;
      return envelope;
    },
  };
}
