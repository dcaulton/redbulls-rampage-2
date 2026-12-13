/**
 * Getting a stored payload into the current envelope shape (CORE-001).
 *
 * 03_CORE_LOOP.md "Save system" says: "Migrate save format forward on load. Handle
 * corrupt save versions gracefully." This file is the whole migration story for
 * localStorage saves; `local-save-store.ts` is the storage seam, `save-service.ts`
 * is the write policy.
 *
 * Two decisions worth having in the file rather than only in the packet:
 *
 *   - **Strict shape, loud refusal.** A payload that parses but does not match
 *     `SaveEnvelope` is refused, not repaired field by field. A repaired envelope
 *     would be *typed* as complete while carrying `undefined` where a later
 *     system reads `challengeScores[id]` — a crash three packets later is a worse
 *     report than a save error here.
 *   - **Refusal preserves the bytes.** The caller that refuses a payload copies it
 *     to a `.corrupt` sibling key (see `local-save-store.ts`) so "gracefully" does
 *     not quietly mean "delete the player's progress".
 */

import { SAVE_VERSION, type SaveEnvelope, type SaveMigration } from "@rbr2/shared";
import { SaveStoreError } from "./errors";

/**
 * Migrations registered for this build. Indexed by the version they upgrade
 * **from**: entry `N` turns a version-`N` envelope into version-`N + 1`.
 *
 * `SAVE_VERSION` in `@rbr2/shared` is currently 1, so there is nothing to migrate
 * yet. The chain is live machinery with no steps: the moment PRNK-004 or PRNK-006
 * adds a save field, it must advance `SAVE_VERSION` *and* append a step here, and
 * CORE-001's tests already prove the walk works (they register their own step).
 * An unregistered old version then fails loudly instead of half-loading.
 */
export const SAVE_MIGRATIONS: readonly SaveMigration[] = Object.freeze([] as readonly SaveMigration[]);

/**
 * Shared owns the empty envelope; re-exported so a consumer of the save subsystem
 * imports from one package instead of two. Shared's signature requires the
 * timestamp — this subsystem injects clocks everywhere precisely so it never reads
 * `Date` on its own.
 */
export { emptySaveEnvelope } from "@rbr2/shared";

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

/**
 * The runtime counterpart of `SaveEnvelope` (`packages/shared/src/save.ts:25`),
 * checked field by field. This is the boundary that decides whether stored bytes may
 * be trusted as that type, so it checks every container the game reads blindly:
 * `settings`, `progress`, `lockerStash`, `watchedCutscenes`, `challengeScores`,
 * `sandboxState`. The fields *inside* `progress` are optional in the contract
 * (`SaveProgress`), so only its container is checked here.
 */
const matchesEnvelopeShape = (value: unknown): value is SaveEnvelope =>
  isRecord(value) &&
  typeof value.version === "number" &&
  Number.isInteger(value.version) &&
  typeof value.createdAt === "string" &&
  typeof value.updatedAt === "string" &&
  isRecord(value.settings) &&
  isRecord(value.progress) &&
  isRecord(value.lockerStash) &&
  Array.isArray(value.watchedCutscenes) &&
  isRecord(value.challengeScores) &&
  isRecord(value.sandboxState);

/**
 * Parse + structurally check one stored string. Throws `SaveStoreError` with
 * `corrupt-payload` for anything that is not JSON, not an object, or an object that
 * is not shaped like an envelope — including an envelope missing a field, which is
 * the case a later packet will hit if it advances `SAVE_VERSION` without a step in
 * `SAVE_MIGRATIONS`.
 */
export function parseStoredEnvelope(raw: string, key: string): SaveEnvelope {
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch (error) {
    throw new SaveStoreError("corrupt-payload", `stored save at "${key}" is not valid JSON`, {
      key,
      bytes: raw.length,
      cause: error,
    });
  }
  if (!matchesEnvelopeShape(parsed)) {
    throw new SaveStoreError("corrupt-payload", `stored save at "${key}" is not a SaveEnvelope`, {
      key,
      bytes: raw.length,
    });
  }
  return parsed;
}

/**
 * Walk `envelope` up to `targetVersion` (default `SAVE_VERSION`), applying
 * `migrations[v]` at each step.
 *
 * A newer-than-target envelope is refused rather than trimmed: we cannot guess which
 * fields a future game considered load-bearing, and a downgraded envelope written
 * back would destroy data a later build could otherwise have migrated.
 *
 * `targetVersion` is a parameter rather than a constant read so the acceptance tests
 * can exercise a two-step chain and a mid-chain gap while `SAVE_VERSION` is still 1 —
 * without it the migration walk cannot be tested until a real migration exists.
 */
export function runSaveMigrations(
  envelope: SaveEnvelope,
  migrations: readonly SaveMigration[] = SAVE_MIGRATIONS,
  options: { readonly key?: string; readonly targetVersion?: number } = {},
): SaveEnvelope {
  const key = options.key ?? "save";
  const target = options.targetVersion ?? SAVE_VERSION;

  if (envelope.version > target) {
    throw new SaveStoreError(
      "future-version",
      `save at "${key}" is version ${envelope.version}; this build understands v${target}`,
      { key },
    );
  }

  let current = envelope;
  while (current.version < target) {
    const from = current.version;
    const step = migrations[from];
    if (step === undefined) {
      throw new SaveStoreError(
        "missing-migration",
        `no save migration from v${from} to v${target} for "${key}"`,
        { key },
      );
    }
    const migrated = step(current);
    // Exactly one version per step. A step that forgets to bump would spin this loop
    // forever; a step that jumps two versions silently skips the step that was
    // supposed to sit between them, which is the same data loss as no step at all.
    // Checked dynamically because a migration is a plain function any later packet
    // can write badly — the `SaveMigration` type cannot express the version change.
    const nextVersion = (migrated as { version?: unknown } | undefined)?.version;
    if (typeof nextVersion !== "number" || nextVersion !== from + 1) {
      throw new SaveStoreError(
        "bad-migration",
        `save migration at index ${from} returned version ${String(nextVersion)}, expected v${from + 1}, for "${key}"`,
        { key },
      );
    }
    current = migrated;
  }

  if (current.version !== target) {
    throw new SaveStoreError(
      "bad-migration",
      `save ended at v${current.version}, expected v${target}, for "${key}"`,
      { key },
    );
  }
  return current;
}
