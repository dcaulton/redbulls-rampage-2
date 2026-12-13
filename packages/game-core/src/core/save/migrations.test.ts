/**
 * Envelope parsing and the migration walk (CORE-001).
 *
 * The packet's acceptance lines for this file are: "a chain of two migrations runs in
 * order", "an unknown gap in the chain raises `SaveStoreError` rather than
 * half-migrating", and "a version above `SAVE_VERSION` is refused instead of
 * downgraded". `SAVE_MIGRATIONS` ships empty while `SAVE_VERSION` is 1, so every chain
 * exercised here is registered by the test — which is precisely the situation the real
 * constant will be in the first time PRNK-004 or PRNK-006 advances the version.
 *
 * `targetVersion` is a parameter on `runSaveMigrations` for exactly this reason: with
 * `SAVE_VERSION` at 1 the walk cannot be reached any other way.
 */

import { SAVE_VERSION, type SaveEnvelope, type SaveMigration } from "@rbr2/shared";
import { describe, expect, it } from "vitest";
import { type SaveFailureReason, SaveStoreError } from "./errors";
import { SAVE_MIGRATIONS, parseStoredEnvelope, runSaveMigrations } from "./migrations";

/** The stored shape as it appears on disk: a bag of keys, not a type. */
type StoredEnvelope = Record<string, unknown>;

const envelopeAt = (version: number, extra: StoredEnvelope = {}): SaveEnvelope =>
  ({
    version,
    createdAt: "2026-01-01T00:00:00.000Z",
    updatedAt: "2026-01-01T00:00:00.000Z",
    settings: { masterMuted: true },
    progress: { currentZoneId: "zone.midtown", flags: { "flag.intro_seen": true } },
    lockerStash: {},
    watchedCutscenes: [],
    challengeScores: {},
    sandboxState: {},
    ...extra,
  }) as SaveEnvelope;

/**
 * Vitest can assert the class or the message, not the `reason` field — and `reason` is
 * the whole point of the error type (the caller branches on it to choose between "offer
 * a new game" and "warn the player"). Capture, check the type, hand it back.
 */
const captureSaveError = (run: () => unknown): SaveStoreError => {
  try {
    run();
  } catch (error) {
    expect(error).toBeInstanceOf(SaveStoreError);
    return error as SaveStoreError;
  }
  throw new Error("expected a SaveStoreError, but the call returned normally");
};

const expectReason = (run: () => unknown, reason: SaveFailureReason): SaveStoreError => {
  const error = captureSaveError(run);
  expect(error.reason).toBe(reason);
  return error;
};

describe("parseStoredEnvelope", () => {
  it("returns a current-version envelope untouched", () => {
    const stored = envelopeAt(SAVE_VERSION);
    expect(parseStoredEnvelope(JSON.stringify(stored), "rbr2.save.v1")).toEqual(stored);
  });

  it("keeps fields it does not recognise", () => {
    // The shape check validates the containers the game reads blindly. Extra keys belong
    // to another build and must survive to be migrated or written back.
    const stored = { ...envelopeAt(SAVE_VERSION), futureField: { kept: true } };
    const parsed = parseStoredEnvelope(JSON.stringify(stored), "k") as unknown as StoredEnvelope;
    expect(parsed.futureField).toEqual({ kept: true });
  });

  it("refuses text that is not JSON", () => {
    const raw = "{ not json";
    const error = expectReason(() => parseStoredEnvelope(raw, "rbr2.save.v1"), "corrupt-payload");
    expect(error.key).toBe("rbr2.save.v1");
    expect(error.bytes).toBe(raw.length);
    expect(error.cause).toBeInstanceOf(SyntaxError);
  });

  it("refuses JSON that is not an object", () => {
    expectReason(() => parseStoredEnvelope("[]", "k"), "corrupt-payload");
    expectReason(() => parseStoredEnvelope("null", "k"), "corrupt-payload");
    expectReason(() => parseStoredEnvelope('"1"', "k"), "corrupt-payload");
  });

  it("refuses an envelope missing a container rather than repairing it", () => {
    // The case a later packet hits by adding a required field to SaveEnvelope without
    // shipping a migration: repairing here would type a hole as complete data.
    const missing = { ...envelopeAt(SAVE_VERSION) } as unknown as StoredEnvelope;
    delete missing.challengeScores;
    const error = expectReason(() => parseStoredEnvelope(JSON.stringify(missing), "k"), "corrupt-payload");
    expect(error.message).toContain("SaveEnvelope");
  });

  it("refuses a non-integer version", () => {
    const odd = { ...envelopeAt(SAVE_VERSION), version: 1.5 };
    expectReason(() => parseStoredEnvelope(JSON.stringify(odd), "k"), "corrupt-payload");
  });

  it("parses an older version instead of ruling the version wrong", () => {
    // Version policy belongs to runSaveMigrations, so one read path serves every version.
    expect(parseStoredEnvelope(JSON.stringify(envelopeAt(0)), "k").version).toBe(0);
  });
});
describe("runSaveMigrations", () => {
  it("returns a current-version envelope untouched", () => {
    const stored = envelopeAt(SAVE_VERSION);
    expect(runSaveMigrations(stored)).toBe(stored);
  });

  it("applies a single registered step", () => {
    const steps: SaveMigration[] = [
      (from) => ({ ...from, version: 1, settings: { ...from.settings, qualityTier: "high" } }),
    ];
    const result = runSaveMigrations(envelopeAt(0), steps);
    expect(result.version).toBe(1);
    expect(result.settings.qualityTier).toBe("high");
  });

  it("runs a chain of two migrations in order", () => {
    const visited: number[] = [];
    const steps: SaveMigration[] = [
      (from) => {
        visited.push(from.version);
        return { ...from, version: 1, challengeScores: { ...from.challengeScores, "challenge.ramp": 1 } };
      },
      (from) => {
        visited.push(from.version);
        return {
          ...from,
          version: 2,
          challengeScores: { ...from.challengeScores, "challenge.ramp": 2 },
        };
      },
    ];

    const result = runSaveMigrations(envelopeAt(0), steps, { targetVersion: 2 });

    expect(visited).toEqual([0, 1]);
    expect(result.version).toBe(2);
    expect(result.challengeScores["challenge.ramp"]).toBe(2);
  });

  it("raises on a gap in the chain instead of half-migrating", () => {
    // v0 -> v1 exists, v1 -> v2 does not: the walk reaches v1 and stops there.
    const steps: SaveMigration[] = [(from) => ({ ...from, version: 1 })];
    const error = expectReason(
      () => runSaveMigrations(envelopeAt(0), steps, { targetVersion: 2, key: "rbr2.save.v1" }),
      "missing-migration",
    );
    expect(error.message).toContain("v1");
    expect(error.key).toBe("rbr2.save.v1");
  });

  it("raises immediately when no step exists at all", () => {
    expectReason(() => runSaveMigrations(envelopeAt(0)), "missing-migration");
  });

  it("refuses an envelope newer than this build rather than downgrading it", () => {
    const future = envelopeAt(SAVE_VERSION + 1, { unknownLoadBearing: [] });
    const error = expectReason(() => runSaveMigrations(future, [], { key: "rbr2.save.v1" }), "future-version");
    expect(error.message).toContain(`v${SAVE_VERSION}`);
    // Trimming would have handed back an envelope at our version; the input is intact.
    expect(future.version).toBe(SAVE_VERSION + 1);
  });

  it("walks past SAVE_VERSION when the caller targets a version it understands", () => {
    // targetVersion is what lets a build that owns three versions load a v1 save; the
    // future-version guard compares against what this build understands, not the frozen
    // constant alone. Steps are looked up by the version they migrate *from*
    // (migrations[from]), so the v0 slot is deliberately left empty.
    const steps: SaveMigration[] = [];
    steps[1] = (from) => ({ ...from, version: 2 });
    steps[2] = (from) => ({ ...from, version: 3 });
    expect(runSaveMigrations(envelopeAt(1), steps, { targetVersion: 3 }).version).toBe(3);
  });

  it.each([
    ["forgets to bump the version", (from: SaveEnvelope) => ({ ...from })],
    ["jumps two versions", (from: SaveEnvelope) => ({ ...from, version: from.version + 2 })],
    ["drops the version field", (from: SaveEnvelope) => ({ ...from, version: undefined })],
  ])("refuses a migration that %s", (_label, step) => {
    const error = expectReason(
      () => runSaveMigrations(envelopeAt(0), [step as unknown as SaveMigration], { targetVersion: 1 }),
      "bad-migration",
    );
    expect(error.message).toContain("expected v1");
  });

  it("leaves the caller's envelope untouched", () => {
    const stored = envelopeAt(0);
    const snapshot = JSON.stringify(stored);
    runSaveMigrations(stored, [(from) => ({ ...from, version: 1, challengeScores: {} })], {
      targetVersion: 1,
    });
    expect(JSON.stringify(stored)).toBe(snapshot);
  });

  it("ships no migrations while SAVE_VERSION is 1", () => {
    // Guards the assumption every test above works around: the shipped chain is empty,
    // so an older stored envelope must fail loudly rather than load as v1.
    expect(SAVE_MIGRATIONS).toHaveLength(0);
  });
});

