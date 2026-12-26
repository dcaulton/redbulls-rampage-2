/**
 * @rbr2/content — declared pack layout invariants (CONTENT-001).
 *
 * This file deliberately imports no node builtins. `packages/content/tsconfig.json` extends
 * `tsconfig.base.json`, which pins `"types": []`, so nothing under this package may reach for
 * `node:fs` — and the package has to stay safe for a future browser boot. The filesystem half of
 * the layout rules (nothing exists under `json/` that is not declared here, the shipped records'
 * debug labels are unique) therefore runs in `tools/content-validate/src/pack.test.ts`, where node
 * types exist and the validator lives anyway.
 *
 * What is pinned here is the contract the validator and the CLI read: one directory per record
 * kind, the shared content-ID grammar as the only source of prefixes, and an explicit
 * schema/no-schema decision for every kind so an unauthored schema can never read as a pass.
 */
import { CONTENT_ID_PREFIXES } from "@rbr2/shared";
import { describe, expect, it } from "vitest";
import {
  CONTENT_DIRS,
  CONTENT_JSON_DIR,
  CONTENT_MANIFEST_FILE,
  CONTENT_PACK_SCHEMA_VERSION,
  CONTENT_RECORD_KINDS,
  CONTENT_SCHEMA_DIR,
  CONTENT_SCHEMA_FILES,
  CONTENT_SCHEMA_ID_PREFIX,
  SHIPPED_ZONES,
  SHIPPED_PROPS,
  SHIPPED_CHARACTERS,
  SHIPPED_BARKS,
  SHIPPED_CUES,
} from "./index";

const kindsWithSchema = CONTENT_RECORD_KINDS.filter((entry) => entry.schema !== null);
const kindsWithoutSchema = CONTENT_RECORD_KINDS.filter((entry) => entry.schema === null);

describe("CONTENT_RECORD_KINDS — directory layout", () => {
  it("declares exactly one directory per kind, named after its record key", () => {
    for (const entry of CONTENT_RECORD_KINDS) {
      // `recordKey` is always the plural of the kind. The directory is that plural too, except for
      // flags, whose directory keeps the manifest's `world_flags` spelling (07 "Content
      // architecture") so a flag file cannot be mistaken for a schema-level `flags` block.
      expect(entry.recordKey).toBe(`${entry.kind}s`);
      const dirName = entry.dir.slice(CONTENT_JSON_DIR.length + 1);
      expect(dirName).toMatch(/^[a-z][a-z0-9_]*$/);
      expect(entry.dir).toBe(
        `${CONTENT_JSON_DIR}/${entry.kind === "flag" ? "world_flags" : entry.recordKey}`,
      );
    }
    expect(new Set(CONTENT_RECORD_KINDS.map((entry) => entry.dir)).size).toBe(
      CONTENT_RECORD_KINDS.length,
    );
    expect(new Set(CONTENT_RECORD_KINDS.map((entry) => entry.kind)).size).toBe(
      CONTENT_RECORD_KINDS.length,
    );
    expect(new Set(CONTENT_RECORD_KINDS.map((entry) => entry.recordKey)).size).toBe(
      CONTENT_RECORD_KINDS.length,
    );
  });

  it("keeps CONTENT_DIRS derived from the kind table", () => {
    expect(CONTENT_DIRS).toEqual(CONTENT_RECORD_KINDS.map((entry) => entry.dir));
    expect(CONTENT_DIRS.every((dir) => dir.startsWith(`${CONTENT_JSON_DIR}/`))).toBe(true);
  });

  it("stays immutable, because content is data and not code", () => {
    expect(Object.isFrozen(CONTENT_RECORD_KINDS)).toBe(true);
    for (const entry of CONTENT_RECORD_KINDS) expect(Object.isFrozen(entry)).toBe(true);
    expect(Object.isFrozen(CONTENT_DIRS)).toBe(true);
    expect(Object.isFrozen(CONTENT_SCHEMA_FILES)).toBe(true);
  });
});

describe("CONTENT_RECORD_KINDS — content-ID grammar", () => {
  it("declares only prefixes @rbr2/shared admits", () => {
    for (const entry of CONTENT_RECORD_KINDS) {
      expect(CONTENT_ID_PREFIXES, `prefix for kind "${entry.kind}"`).toContain(`${entry.prefix}.`);
    }
  });

  it("keeps prefixes unique so one record cannot match two kinds", () => {
    const prefixes = CONTENT_RECORD_KINDS.map((entry) => entry.prefix);
    expect(new Set(prefixes).size).toBe(prefixes.length);
  });
});

describe("CONTENT_SCHEMA_FILES — schema coverage", () => {
  it("ships a schema for exactly the eight record kinds the pack carries today", () => {
    expect(kindsWithSchema.map((entry) => entry.kind)).toEqual([
      "zone",
      "prop",
      "flag",
      "prank",
      "character",
      // CUT-001 authored cutscene.schema.json as the JSON-Schema mirror of
      // packages/cutscene/src/timeline.ts, the only timeline parser.
      "cutscene",
      // BARK-001 (D-753): the two audio-id kinds. Before this packet `bark.` was declared but had no
      // data and no schema, and `cue.` was the one prefix the CLI reported as uncovered — the pack
      // named cue sounds in `audioCueIds` that nothing shape-checked. Both are data now, so both need
      // a schema, or a malformed bark record would read as a pass rather than a failure.
      "bark",
      "cue",
    ]);
    // Schema files are named after the content-ID prefix, not after the kind stem:
    // `tools/content-validate/src/schemas.ts` resolves a record through `schemaKindForPrefix`, so a
    // `char.roger` record is shape-checked by `char.schema.json`. Every kind but `character` has
    // prefix === stem, which is why the rule reads as "named after the kind" until CHAR-001's record
    // lands and the one divergence has to be stated instead of assumed.
    for (const entry of kindsWithSchema) expect(entry.schema).toBe(`${entry.prefix}.schema.json`);
  });

  it("leaves every unauthored kind explicitly schema-less instead of covered", () => {
    // `bark` leaves this list in BARK-001: the kind has data and a schema now. What is left is the two
    // kinds still waiting on STUN-001 and CHAL-001 — declared directories, no records, and a deliberate
    // `null` so a missing schema cannot read as "checked and fine".
    expect(kindsWithoutSchema.map((entry) => entry.kind)).toEqual(["stunt", "challenge"]);
  });

  it("declares the manifest schema once plus one file per covered kind", () => {
    expect(CONTENT_SCHEMA_FILES).toEqual([
      CONTENT_MANIFEST_FILE.replace(".json", ".schema.json"),
      ...kindsWithSchema.map((entry) => entry.schema as string),
    ]);
    expect(new Set(CONTENT_SCHEMA_FILES).size).toBe(CONTENT_SCHEMA_FILES.length);
    for (const file of CONTENT_SCHEMA_FILES) {
      expect(file).not.toContain("/");
      expect(file.endsWith(".schema.json")).toBe(true);
    }
  });

  it("names the schema directory and $id prefix the CLI loads from", () => {
    expect(CONTENT_SCHEMA_DIR).toBe("packages/content/schemas");
    expect(CONTENT_SCHEMA_ID_PREFIX).toBe("rbr2://content/schema/");
    for (const entry of kindsWithSchema) {
      // schemas.ts rejects a file whose `$id` is not SCHEMA_ID_PREFIX plus its own stem, and the stem
      // is the prefix (the naming rule above), so this is the pair a schema file has to ship for the
      // CLI to load it at all — asserted from the declaration rather than the file, since this
      // package may not read the filesystem.
      const stem = (entry.schema as string).slice(0, -".schema.json".length);
      expect(stem).toBe(entry.prefix);
      expect(`${CONTENT_SCHEMA_ID_PREFIX}${stem}`).toBe(`rbr2://content/schema/${entry.prefix}`);
    }
  });

  it("pins the pack schema version manifest.schema.json constrains to 1", () => {
    expect(CONTENT_PACK_SCHEMA_VERSION).toBe(1);
    expect(CONTENT_JSON_DIR).toBe("packages/content/json");
  });
});

/**
 * The three accessors WRLD-002 added, each described by the record kind it serves. `prefix` is read
 * from the kind's own declaration above, so this table cannot drift from `CONTENT_RECORD_KINDS`.
 */
const SHIPPED_ACCESSORS = [
  { name: "SHIPPED_ZONES", kind: "zone", records: SHIPPED_ZONES },
  { name: "SHIPPED_PROPS", kind: "prop", records: SHIPPED_PROPS },
  // The kind stem is `character`; its content-id prefix is `char` — the one kind where the two
  // words differ (index.ts's naming rule), which is why the prefix is read from the declaration.
  { name: "SHIPPED_CHARACTERS", kind: "character", records: SHIPPED_CHARACTERS },
  // BARK-001 (D-753): the two audio kinds. They join the table rather than getting their own test
  // because the dispatcher reads them the same way the world reads zones — a raw record list handed
  // to one consumer, which must be frozen, non-empty, and prefixed.
  { name: "SHIPPED_BARKS", kind: "bark", records: SHIPPED_BARKS },
  { name: "SHIPPED_CUES", kind: "cue", records: SHIPPED_CUES },
] as const;

describe(
  "SHIPPED_ZONES / SHIPPED_PROPS / SHIPPED_CHARACTERS / SHIPPED_BARKS / SHIPPED_CUES — the runtime's view of the pack",
  () => {
  it("every accessor is frozen and non-empty", () => {
    for (const entry of SHIPPED_ACCESSORS) {
      expect(Object.isFrozen(entry.records), entry.name).toBe(true);
      // An accessor that reads as present but ships nothing is how a boot silently loses its world:
      // the shell treats a zero-zone pack as "content did not load" and falls back to the hallway
      // stub, so the regression is invisible in the browser and obvious here.
      expect(entry.records.length, entry.name).toBeGreaterThan(0);
    }
  });

  it("every record carries the fields every shipped schema marks required", () => {
    // `zone.schema.json`, `prop.schema.json` and `char.schema.json` each require exactly these
    // three at the top of their `required` list, and they are the only fields this path can read
    // (`id`) or print (`displayName`, `debugLabel`). The schema files themselves — and the rest of
    // each `required` list — are checked by `tools/content-validate` and by
    // `test/boot-content.test.ts`, because this package may not use `node:fs` (see this file's
    // header).
    //
    // `semanticTag` is deliberately not asserted: no shipped schema declares it yet. WRLD-001 adds
    // it to `prop.schema.json` and carries it to `RigidBodyDesc.semanticTag` (D-734), and extends
    // this list when it lands.
    for (const entry of SHIPPED_ACCESSORS) {
      for (const record of entry.records) {
        expect(typeof record.id, entry.name).toBe("string");
        expect(typeof record.displayName, String(record.id)).toBe("string");
        expect(typeof record.debugLabel, String(record.id)).toBe("string");
      }
    }
  });

  it("ids are unique and carry their kind's content-id prefix", () => {
    for (const entry of SHIPPED_ACCESSORS) {
      const declared = CONTENT_RECORD_KINDS.find((kind) => kind.kind === entry.kind);
      expect(declared, entry.kind).toBeDefined();
      const prefix = `${declared?.prefix}.`;
      const seen = new Set<string>();
      for (const record of entry.records) {
        const id = String(record.id);
        expect(id.startsWith(prefix), `${entry.name}: ${id}`).toBe(true);
        expect(seen.has(id), `${entry.name}: duplicate id ${id}`).toBe(false);
        seen.add(id);
      }
    }
  });

  it("gives the audio kinds the fields the dispatcher asks for", () => {
    // apps/web/src/prank-audio-wiring.ts reads exactly these: a cue's id and bus, a bark's id, copy and
    // speaker. `@rbr2/content` stays data-only — it never plays a sound — so the promise that the
    // records carry what the one consumer needs has to be pinned with the records. bark.schema.json
    // and cue.schema.json enforce it for the CLI; this reads it off the exported arrays instead of off
    // the files, because this package may not use `node:fs`.
    for (const bark of SHIPPED_BARKS) {
      const id = String(bark.id);
      // Authored copy is the difference between a bark record and a bare audio id (D-753) — without it
      // the record is a filename with a namespace on it, which is what this packet replaced.
      expect(typeof bark.text, `${id} carries authored copy`).toBe("string");
      expect(String(bark.text).length, `${id}'s copy is not empty`).toBeGreaterThan(0);
      // The speaker is a CharacterId, so pass 4 of the validator refuses a line no shipped character
      // can say. The generic tier is the intended speaker: 02:30-34's `char.generic_student` role is
      // literally "Ambient crowd, reactions".
      expect(String(bark.speaker), `${id} is spoken by a character record`).toMatch(/^char\./);
      // D-753's point in one assertion: the record's id *is* the audio id `IAudio.playBark` is asked
      // for, so the record and the recording share one address.
      expect(String(bark.assetId), `${id} names its own audio asset`).toBe(id);
    }
    for (const cue of SHIPPED_CUES) {
      const id = String(cue.id);
      // The seven strips `@rbr2/audio` owns (packages/shared/src/audio.ts). A cue naming anything else
      // routes nowhere, so the vocabulary is pinned here rather than leaning on the adapter's default.
      expect(
        ["master", "music", "sfx", "bark", "redbulls", "ui", "ambience"],
        `${id} plays on a bus the mixer has`,
      ).toContain(String(cue.bus));
      expect(String(cue.assetId), `${id} names its own audio asset`).toBe(id);
    }
  });
});

