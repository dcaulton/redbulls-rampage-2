/**
 * One error type for every way a save can fail (CORE-001).
 *
 * 07_TECH_ARCHITECTURE.md "Save system" requires graceful quota errors, and
 * 03_CORE_LOOP.md "Save system" requires graceful corrupt-version and
 * storage-disabled handling. Both need a caller that can branch on *why* it
 * failed — "offer a new game" and "warn the player their progress is not being
 * kept" are different responses to the same `save.failed` event. A `reason` enum
 * carries that distinction; the message stays free-form for the debug overlay.
 *
 * This is a game-core concern, not a shared-contract one: `ISaveStore` in
 * `@rbr2/shared` deliberately declares no error type, and D-813 forbids editing
 * that package from this packet.
 */

export type SaveFailureReason =
  /** `localStorage` is missing or throws on touch (private mode, disabled storage). */
  | "storage-unavailable"
  /** The stored string is not JSON, not an object, or not shaped like an envelope. */
  | "corrupt-payload"
  /** The stored envelope is from a newer game version than this build understands. */
  | "future-version"
  /** A stored envelope predates this build and no step exists to bring it forward. */
  | "missing-migration"
  /** A registered migration returned something unusable (wrong version, non-object). */
  | "bad-migration"
  /** `setItem` threw for a reason other than quota. */
  | "write-failed"
  /** `setItem` threw a quota error (07: "Graceful quota errors"). */
  | "quota-exceeded";

export class SaveStoreError extends Error {
  readonly reason: SaveFailureReason;
  /** Storage key involved, when a specific key is at fault. */
  readonly key: string | null;
  /** Raw bytes involved, when known — the number a quota failure is about. */
  readonly bytes: number | null;

  constructor(
    reason: SaveFailureReason,
    message: string,
    options: { readonly key?: string | null; readonly bytes?: number | null; readonly cause?: unknown } = {},
  ) {
    super(message);
    this.name = "SaveStoreError";
    this.reason = reason;
    this.key = options.key ?? null;
    this.bytes = options.bytes ?? null;
    if (options.cause !== undefined) {
      // `Error.cause` is ES2022; keep the original for `console.error` trees
      // without assuming the downlevel target has the property declared.
      (this as { cause?: unknown }).cause = options.cause;
    }
  }
}

/** Quota detection across engines: Safari historically used a different name. */
export const isQuotaError = (error: unknown): boolean => {
  if (typeof error !== "object" || error === null) return false;
  const name = (error as { name?: unknown }).name;
  return name === "QuotaExceededError" || name === "NS_ERROR_DOM_QUOTA_REACHED";
};
