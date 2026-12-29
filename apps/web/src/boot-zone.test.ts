import { describe, expect, it } from "vitest";
import type { ZoneId } from "@rbr2/shared";
import {
  type BootZoneDecision,
  type BootZoneSource,
  describeBootZone,
  MANIFEST_UNREACHABLE_NOTE,
  resolveBootZone,
} from "./boot-zone";

/**
 * The boot-zone resolver (WRLD-006, D-769).
 *
 * These are the tests the decision exists to make possible: before this module, "which zone does a first
 * run open in" was answerable only by reading `packages/content/src/index.ts`'s concatenation order and
 * `bootActiveZones`'s `??` — which is how the shipped game came to open in a corridor while
 * `manifest.json` and the README describe an arrival at the north doors.
 *
 * Every pack here is a literal record, not a mock of `@rbr2/content`: what is under test is the resolver's
 * reading of a zone record's `id` and `spawnPoints[].use`, and a mock of the pack would let this file drift
 * from the schema while staying green. The shipped pack's own shape is asserted in
 * `test/boot-zone-resolution.test.ts`.
 */

/** A zone record carrying only what the resolver reads: an id and, when it claims one, spawn uses. */
function zone(id: string, spawnUses: readonly string[] = []): Record<string, unknown> {
  return {
    schemaVersion: 1,
    id,
    name: `${id} (test)`,
    spawnPoints: spawnUses.map((use, index) => ({
      id: `${id}_spawn_${String(index)}`,
      name: `${id} spawn ${String(index)}`,
      position: { x: 0, y: 0, z: index },
      yawRadians: 0,
      use,
      tags: [],
    })),
  };
}

const idsOf = (records: readonly Record<string, unknown>[]): string[] =>
  records.map((record) => String(record.id));

/** The shipped pack's order, abbreviated: hallway first, entrance second — the accident D-769 names. */
const SHIPPED_LIKE: readonly Record<string, unknown>[] = [
  zone("zone.hallway_north_1", ["after_busted"]),
  zone("zone.north_entrance", ["fresh_session"]),
  zone("zone.classroom_101"),
];

const SHIPPED_LIKE_IDS = idsOf(SHIPPED_LIKE);

/** The line boot prints, minus the `boot-zone: ` prefix boot adds. */
const line = (decision: BootZoneDecision): string => describeBootZone(decision);

/** A decision with no fall-throughs, to check the label alone. */
const rung = (source: BootZoneSource, zoneId: ZoneId): string =>
  describeBootZone({ zoneId, source, reasons: [], manifestReachable: true });

describe("resolveBootZone — D-769's order", () => {
  it("lets the save decide over everything below it", () => {
    const decision = resolveBootZone({
      savedZoneId: "zone.classroom_101",
      manifestBootZoneId: "zone.north_entrance",
      zoneIds: SHIPPED_LIKE_IDS,
      zoneRecords: SHIPPED_LIKE,
    });

    expect(decision.zoneId).toBe("zone.classroom_101");
    expect(decision.source).toBe("save");
    // Nothing was rejected, so nothing is explained: the deciding step never appears in `reasons`.
    expect(decision.reasons).toEqual([]);
    expect(line(decision)).toBe("zone.classroom_101 (save)");
  });

  it("lets the manifest decide when there is no save, and says the save said nothing", () => {
    const decision = resolveBootZone({
      manifestBootZoneId: "zone.north_entrance",
      zoneIds: SHIPPED_LIKE_IDS,
      zoneRecords: SHIPPED_LIKE,
    });

    expect(decision.zoneId).toBe("zone.north_entrance");
    expect(decision.source).toBe("manifest");
    expect(decision.manifestReachable).toBe(true);
    expect(decision.reasons).toEqual(["save: nothing has recorded a zone yet"]);
    expect(line(decision)).toBe(
      "zone.north_entrance (manifest bootZoneId) — save: nothing has recorded a zone yet",
    );
  });

  it("lets the fresh_session owner decide when the save names a zone nobody ships", () => {
    const decision = resolveBootZone({
      savedZoneId: "zone.nowhere",
      zoneIds: SHIPPED_LIKE_IDS,
      zoneRecords: SHIPPED_LIKE,
    });

    expect(decision.zoneId).toBe("zone.north_entrance");
    expect(decision.source).toBe("fresh_session");
    // D-769's falsifier, in the other direction: a save pointing at `nowhere` may boot the entrance, but
    // only with a line saying the save was rejected. Silence is the failure, not the fallback.
    expect(line(decision)).toContain("save: the save names zone.nowhere, which this pack does not ship");
  });

  it("falls to pack order when no higher source is usable", () => {
    const noClaims = [zone("zone.hallway_north_1"), zone("zone.north_entrance")];

    const decision = resolveBootZone({ zoneIds: idsOf(noClaims), zoneRecords: noClaims });

    expect(decision.zoneId).toBe("zone.hallway_north_1");
    expect(decision.source).toBe("fallback");
    expect(line(decision)).toContain("zone.hallway_north_1 (fallback: pack order)");
    expect(line(decision)).toContain(
      "fresh_session: no zone in this pack claims a fresh_session spawn point",
    );
  });

  it("ranks the sources above one another rather than checking them independently", () => {
    // One pack, four inputs, four different winners: the order is the whole rule, so it is asserted as a
    // ladder rather than as four unrelated cases.
    const manifestWins = resolveBootZone({
      manifestBootZoneId: "zone.classroom_101",
      zoneIds: SHIPPED_LIKE_IDS,
      zoneRecords: SHIPPED_LIKE,
    });
    const freshSessionWins = resolveBootZone({
      manifestBootZoneId: "zone.a_manifest_points_nowhere",
      zoneIds: SHIPPED_LIKE_IDS,
      zoneRecords: SHIPPED_LIKE,
    });
    const packOrderWins = resolveBootZone({ zoneIds: SHIPPED_LIKE_IDS, zoneRecords: [] });

    expect([manifestWins.source, freshSessionWins.source, packOrderWins.source]).toEqual([
      "manifest",
      "fresh_session",
      "fallback",
    ]);
    expect([manifestWins.zoneId, freshSessionWins.zoneId, packOrderWins.zoneId]).toEqual([
      "zone.classroom_101",
      "zone.north_entrance",
      "zone.hallway_north_1",
    ]);
    // D-769's last sentence: a manifest pointing at nothing is content's bug and boot's footnote.
    expect(line(freshSessionWins)).toContain(
      "manifest: bootZoneId zone.a_manifest_points_nowhere names a zone this pack does not ship",
    );
  });

  it("names the deciding source in D-769's own words for each of the four rungs", () => {
    expect(line(resolveBootZone({ savedZoneId: "zone.hallway_north_1", zoneIds: SHIPPED_LIKE_IDS }))).toBe(
      "zone.hallway_north_1 (save) (manifest: not reachable) — " +
        "manifest: @rbr2/content exports no manifest record, so bootZoneId never reached the shell " +
        "(CR-6-1 pending)",
    );

    expect(rung("manifest", "zone.north_entrance")).toBe("zone.north_entrance (manifest bootZoneId)");
    expect(rung("fresh_session", "zone.north_entrance")).toBe("zone.north_entrance (fresh_session spawn)");
    expect(rung("fallback", "zone.hallway_north_1")).toBe("zone.hallway_north_1 (fallback: pack order)");
  });
});

describe("resolveBootZone — malformed inputs fall through with a reason, and never throw", () => {
  // A save is whatever was last in `localStorage` and a zone record is a JSON file, so the malformed half
  // of the input space is the half D-769 spends a sentence on: "Unknown or malformed inputs fall through
  // rather than throw … and each fall-through is a named reason on that line, never silence."
  const junkSaves: readonly { readonly label: string; readonly value: unknown }[] = [
    { label: "nothing recorded", value: undefined },
    { label: "null", value: null },
    { label: "a number", value: 42 },
    { label: "a boolean", value: true },
    { label: "an array", value: [] },
    { label: "an object", value: {} },
    { label: "an id without the zone. prefix", value: "hallway_north_1" },
    { label: "the bare prefix", value: "zone" },
    { label: "an uppercase id", value: "ZONE.NORTH_ENTRANCE" },
  ];

  it.each(junkSaves)("sends $label through as a saved zone without throwing", ({ value }) => {
    const decision = resolveBootZone({
      savedZoneId: value,
      zoneIds: SHIPPED_LIKE_IDS,
      zoneRecords: SHIPPED_LIKE,
    });

    // The save step never decides, and the fresh-session zone answers instead of the hallway — a junk save
    // must not cost the player the north doors.
    expect(decision.source).toBe("fresh_session");
    expect(decision.zoneId).toBe("zone.north_entrance");
    expect(decision.reasons.filter((entry) => entry.startsWith("save:"))).toHaveLength(1);
  });

  const junkManifests: readonly { readonly label: string; readonly value: unknown }[] = [
    { label: "a number", value: 42 },
    { label: "a boolean", value: true },
    { label: "an array", value: [] },
    { label: "an object", value: {} },
    { label: "null", value: null },
    { label: "an id without the zone. prefix", value: "north_entrance" },
  ];

  it.each(junkManifests)("sends $label through as a manifest bootZoneId without throwing", ({ value }) => {
    const decision = resolveBootZone({
      manifestBootZoneId: value,
      zoneIds: SHIPPED_LIKE_IDS,
      zoneRecords: SHIPPED_LIKE,
    });

    expect(decision.manifestReachable).toBe(true);
    expect(decision.source).toBe("fresh_session");
    expect(line(decision)).toContain("manifest:");
    // A manifest that was reached and found unusable must not print the CR-6-1 note: that would blame the
    // missing export for a value the pack did supply.
    expect(line(decision)).not.toContain(MANIFEST_UNREACHABLE_NOTE);
  });

  it("reports an absent manifest as unreachable rather than as a rejected candidate", () => {
    const unreachable = resolveBootZone({ zoneIds: SHIPPED_LIKE_IDS, zoneRecords: SHIPPED_LIKE });
    const reachable = resolveBootZone({
      manifestBootZoneId: "zone.north_entrance",
      zoneIds: SHIPPED_LIKE_IDS,
      zoneRecords: SHIPPED_LIKE,
    });

    expect(unreachable.manifestReachable).toBe(false);
    expect(line(unreachable)).toContain(MANIFEST_UNREACHABLE_NOTE);
    expect(reachable.manifestReachable).toBe(true);
    expect(line(reachable)).not.toContain("not reachable");
  });

  it("resolves an empty pack to no zone at all rather than inventing one", () => {
    const decision = resolveBootZone({ zoneIds: [], zoneRecords: [] });

    expect(decision.zoneId).toBeNull();
    expect(decision.source).toBe("fallback");
    expect(line(decision)).toContain("none (fallback: pack order)");
    expect(line(decision)).toContain("pack: the pack ships no usable zone");
  });

  it("survives being handed nothing at all", () => {
    const decision = resolveBootZone();

    expect(decision.zoneId).toBeNull();
    expect(decision.source).toBe("fallback");
    expect(decision.manifestReachable).toBe(false);
    expect(decision.reasons.length).toBeGreaterThan(0);
  });

  it("keeps ids that are not zone ids out of the pack list", () => {
    // `packZoneIds` already filters these; the resolver repeats it because a malformed id that reaches
    // `setActiveZones` is a zone the renderer has never heard of.
    const decision = resolveBootZone({ zoneIds: ["prop.desk_01", "zone.classroom_101"] });

    expect(decision.zoneId).toBe("zone.classroom_101");
    expect(decision.source).toBe("fallback");
  });
});

describe("resolveBootZone — reading the fresh_session claim off the pack", () => {
  it("picks the claimant even though pack order would have chosen another zone", () => {
    // The bug this packet exists for: `@rbr2/content` concatenates the hallway pack first, so pack order
    // says corridor while the authored spawn point says the north doors.
    const decision = resolveBootZone({ zoneIds: SHIPPED_LIKE_IDS, zoneRecords: SHIPPED_LIKE });

    expect(decision.zoneId).toBe("zone.north_entrance");
    expect(decision.source).toBe("fresh_session");
  });

  it("ignores spawn points that claim a different use", () => {
    const noFresh = [
      zone("zone.hallway_north_1", ["after_busted"]),
      zone("zone.downtown", ["checkpoint"]),
    ];

    const decision = resolveBootZone({ zoneIds: idsOf(noFresh), zoneRecords: noFresh });

    expect(decision.zoneId).toBe("zone.hallway_north_1");
    expect(decision.source).toBe("fallback");
  });

  it("reads the claim from the records rather than from a zone-name constant", () => {
    // A pack that moves the arrival has to move the boot zone with it, which a
    // `id === "zone.north_entrance"` shortcut in the resolver would silently prevent.
    const moved = [
      zone("zone.hallway_north_1"),
      zone("zone.gym", ["fresh_session"]),
      zone("zone.north_entrance"),
    ];

    const decision = resolveBootZone({ zoneIds: idsOf(moved), zoneRecords: moved });

    expect(decision.zoneId).toBe("zone.gym");
    expect(decision.source).toBe("fresh_session");
  });

  it("breaks a two-claimant tie by pack order and says the schema was broken", () => {
    const broken = [zone("zone.north_entrance", ["fresh_session"]), zone("zone.gym", ["fresh_session"])];

    const decision = resolveBootZone({ zoneIds: idsOf(broken), zoneRecords: broken });

    expect(decision.zoneId).toBe("zone.north_entrance");
    expect(decision.source).toBe("fresh_session");
    expect(line(decision)).toContain("fresh_session: 2 zones claim fresh_session");
    expect(line(decision)).toContain("the schema allows one");
  });

  it("rejects a claim from a record the pack list does not contain", () => {
    const records = [
      zone("zone.north_entrance", ["fresh_session"]),
      zone("zone.ghost", ["fresh_session"]),
    ];

    const decision = resolveBootZone({ zoneIds: ["zone.north_entrance"], zoneRecords: records });

    expect(decision.zoneId).toBe("zone.north_entrance");
    expect(line(decision)).toContain(
      "fresh_session: zone.ghost claims fresh_session but the pack lists no such zone",
    );
  });

  it("tolerates malformed spawn point shapes and records with no usable id", () => {
    const records = [
      { id: 7, spawnPoints: [{ use: "fresh_session" }] },
      { id: "zone.scalar", spawnPoints: "fresh_session" },
      { id: "zone.entry", spawnPoints: ["fresh_session"] },
      null as unknown as Record<string, unknown>,
    ];

    const decision = resolveBootZone({
      zoneIds: ["zone.hallway_north_1", "zone.scalar", "zone.entry"],
      zoneRecords: records,
    });

    expect(decision.source).toBe("fallback");
    expect(decision.zoneId).toBe("zone.hallway_north_1");
    expect(line(decision)).toContain(
      "fresh_session: a zone record claims fresh_session with a number as its id",
    );
  });

  it("leaves every input untouched", () => {
    // The purity that makes this callable from `boot()` before the renderer exists: no storage, no DOM, no
    // record rewritten. A resolver that sorted `zoneRecords` in place would reorder the pack for the
    // collider and prop passes that read the same array afterwards.
    const records = [zone("zone.hallway_north_1"), zone("zone.north_entrance", ["fresh_session"])];
    const ids = idsOf(records);
    const before = JSON.stringify({ records, ids });

    resolveBootZone({ savedZoneId: "zone.nowhere", manifestBootZoneId: 42, zoneIds: ids, zoneRecords: records });

    expect(JSON.stringify({ records, ids })).toBe(before);
  });
});