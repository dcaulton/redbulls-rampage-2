/**
 * Content schema registry tests (CONTENT-001).
 *
 * Two things are pinned here. First, the schemas that ship in `packages/content/schemas`
 * actually load and compile — a schema that fails to compile would otherwise take the whole
 * gate down with a stack trace instead of a line in the report. Second, the naming contract:
 * a schema file's stem is its record kind and its `$id` suffix, because that is the only thing
 * keeping 05's record kinds, the schema files, and `@rbr2/shared`'s `CONTENT_ID_PREFIXES` from
 * drifting apart.
 */
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, describe, expect, it } from "vitest";
import {
  MANIFEST_SCHEMA_KIND,
  SCHEMA_ID_PREFIX,
  formatSchemaErrors,
  loadContentSchemas,
  manifestSchema,
  repoDefaultSchemaDir,
  schemaErrorFieldPath,
  schemaForContentId,
  schemaKindForPrefix,
} from "./schemas.ts";

const tempDirs: string[] = [];

/** A throwaway schema directory from raw file bodies. */
function schemaDir(files: Record<string, unknown>): string {
  const dir = mkdtempSync(join(tmpdir(), "rbr2-schema-"));
  tempDirs.push(dir);
  for (const [name, body] of Object.entries(files)) {
    writeFileSync(join(dir, name), typeof body === "string" ? body : JSON.stringify(body), "utf8");
  }
  return dir;
}

afterAll(() => {
  for (const dir of tempDirs) rmSync(dir, { recursive: true, force: true });
});

describe("loadContentSchemas — shipped schemas", () => {
  const shipped = loadContentSchemas(repoDefaultSchemaDir());

  it("loads every schema file in packages/content/schemas", () => {
    expect(shipped.loaded).toBe(true);
    expect(shipped.files).toEqual(["flag.schema.json", "manifest.schema.json", "prop.schema.json", "zone.schema.json"]);
    expect(shipped.problems).toEqual([]);
  });

  it("registers one validator per kind, named by the file stem", () => {
    expect([...shipped.byKind.keys()].sort()).toEqual(["flag", "manifest", "prop", "zone"]);
    expect(shipped.byKind.get("prop")).toBeTypeOf("function");
    expect(manifestSchema(shipped)).toBe(shipped.byKind.get(MANIFEST_SCHEMA_KIND));
  });

  it("resolves a record to its kind's validator", () => {
    expect(schemaForContentId(shipped, "prop.locker_12")?.kind).toBe("prop");
    expect(schemaForContentId(shipped, "zone.north_entrance")?.kind).toBe("zone");
    expect(schemaForContentId(shipped, "flag.morning_arrival")?.kind).toBe("flag");
    expect(schemaForContentId(shipped, "prop.locker_12")?.validate).toBe(shipped.byKind.get("prop"));
  });

  it("returns null for an id outside the content grammar and for an unregistered kind", () => {
    // `cue.` is valid content grammar (05) but has no schema file yet, so the caller has to be
    // able to tell "no schema" from "schema says fine" — see uncoveredPrefixes in the report.
    expect(schemaForContentId(shipped, "cue.lobby_ambience")).toBeNull();
    expect(schemaForContentId(shipped, "bleachers")).toBeNull();
  });

  it("anchors its default to the repo, not the working directory", () => {
    // `pnpm content:validate` runs from tools/content-validate; a cwd-relative default would
    // silently load zero schemas and turn the gate into a no-op.
    expect(repoDefaultSchemaDir().endsWith(join("packages", "content", "schemas"))).toBe(true);
  });
});

describe("loadContentSchemas — broken schema files", () => {
  it("rejects a $id that does not match the file stem", () => {
    const set = loadContentSchemas(
      schemaDir({ "prop.schema.json": { $id: `${SCHEMA_ID_PREFIX}props`, type: "object" } }),
    );
    expect(set.problems).toEqual([
      'prop.schema.json: $id must be "rbr2://content/schema/prop" so the kind is derivable from the file name',
    ]);
    expect(set.byKind.size).toBe(0);
  });

  it("rejects a schema with no $id at all", () => {
    const set = loadContentSchemas(schemaDir({ "prop.schema.json": { type: "object" } }));
    expect(set.problems[0]).toContain("prop.schema.json: $id must be");
  });

  it("reports unparseable JSON instead of throwing", () => {
    const set = loadContentSchemas(schemaDir({ "zone.schema.json": "{ nope" }));
    expect(set.problems).toHaveLength(1);
    expect(set.problems[0]).toMatch(/^zone\.schema\.json: invalid JSON:/);
  });

  it("runs ajv in strict mode so a mistyped keyword cannot weaken a schema", () => {
    // `require` is not a JSON Schema keyword; lenient mode would accept it and validate nothing.
    const set = loadContentSchemas(
      schemaDir({ "flag.schema.json": { $id: `${SCHEMA_ID_PREFIX}flag`, type: "object", require: ["id"] } }),
    );
    expect(set.problems).toHaveLength(1);
    expect(set.problems[0]).toMatch(/^flag\.schema\.json: schema failed to compile:/);
  });

  it("reports a missing directory as not-loaded rather than an error", () => {
    const set = loadContentSchemas(join(tmpdir(), "rbr2-no-such-schemas"));
    expect(set.loaded).toBe(false);
    expect(set.files).toEqual([]);
    expect(set.problems).toEqual([]);
  });
});

describe("schemaKindForPrefix", () => {
  it("bridges @rbr2/shared's dotted prefixes to dotless file stems", () => {
    expect(schemaKindForPrefix("prop.")).toBe("prop");
    expect(schemaKindForPrefix("stunt_fragment.")).toBe("stunt_fragment");
    expect(schemaKindForPrefix("zone")).toBe("zone");
  });
});

describe("schema error reporting", () => {
  const shipped = loadContentSchemas(repoDefaultSchemaDir());

  /** The smallest record `prop.schema.json` accepts — the required list is nine fields deep. */
  const propRecord = (over: Record<string, unknown> = {}): Record<string, unknown> => ({
    id: "prop.front_doors",
    displayName: "Front Doors",
    debugLabel: "FRONT_DOORS",
    kind: "door",
    zoneId: "zone.north_entrance",
    floor: 1,
    position: { x: 0, y: 0, z: 0 },
    interactable: true,
    requiredVerb: "E",
    ...over,
  });

  it("turns ajv instance paths into the dotted field paths this CLI already uses", () => {
    expect(schemaErrorFieldPath(undefined)).toBe("");
    expect(schemaErrorFieldPath("")).toBe("");
    expect(schemaErrorFieldPath("/connections/0/toZoneId")).toBe("connections[0].toZoneId");
    expect(schemaErrorFieldPath("/displayName")).toBe("displayName");
  });

  it("accepts a well-formed prop record", () => {
    const validate = schemaForContentId(shipped, "prop.front_doors")?.validate;
    expect(validate?.(propRecord())).toBe(true);
  });

  it("admits the stairwell class CONTENT-002 adds to the kind enum (CCR-1)", () => {
    // The kind list is a closed enum, so the alternative to widening it was labelling a stairwell
    // door a "door" and losing the distinction the crowd and bell-schedule systems will key on.
    // Every other class the hallway needed was already in the union — locker, door, fire_alarm,
    // notice_board, pa_speaker, storage, vehicle, world_sign, generic (the water fountain and the
    // trophy case ride on `generic`) — so this one member is the whole of the schema change.
    const validate = schemaForContentId(shipped, "prop.stairwell.north_1")?.validate;
    expect(
      validate?.(
        propRecord({
          id: "prop.stairwell.north_1",
          kind: "stairwell",
          interactable: false,
          requiredVerb: undefined,
        }),
      ),
    ).toBe(true);
    expect(validate?.(propRecord({ kind: "elevator" }))).toBe(false);
  });

  it("demands `requiredVerb` only of an interactable prop", () => {
    // 05 makes the interaction verb part of a prop's identity ("E" / "F" / "G"), so a prop that
    // claims to be interactable but never says which key acts is incomplete content. A
    // decoration is allowed to omit it — that is the conditional in prop.schema.json.
    const validate = schemaForContentId(shipped, "prop.front_doors")?.validate;
    expect(validate?.(propRecord({ requiredVerb: undefined }))).toBe(false);
    expect(formatSchemaErrors(validate?.errors)).toContain(
      "requiredVerb: must have required property 'requiredVerb'",
    );
    expect(validate?.(propRecord({ interactable: false, requiredVerb: undefined }))).toBe(true);
  });

  it("refuses an interaction verb on a prop that cannot be interacted with", () => {
    const validate = schemaForContentId(shipped, "prop.poster")?.validate;
    expect(validate?.(propRecord({ interactable: false }))).toBe(false);
    // A `not` violation carries no field path, so this generic line is as close as ajv gets;
    // the issue message around it still names prop.schema.json and the record id.
    expect(formatSchemaErrors(validate?.errors)).toContain("must NOT be valid");
  });

  it("reports every violation at once, each with its own field path", () => {
    // allErrors: true is what makes one line per mistake, so a content author fixes the whole
    // record in one pass instead of one error per run.
    const validate = schemaForContentId(shipped, "prop.front_doors")?.validate;
    expect(
      validate?.(
        propRecord({
          kind: "not_a_kind",
          floor: 9,
          position: { x: 0, y: 0 },
          requiredVerb: "Z",
        }),
      ),
    ).toBe(false);
    const details = formatSchemaErrors(validate?.errors);
    expect(details.some((detail) => detail.startsWith("kind:"))).toBe(true);
    expect(details.some((detail) => detail.startsWith("floor:"))).toBe(true);
    expect(details.some((detail) => detail.startsWith("requiredVerb:"))).toBe(true);
    // The missing `z` is reported against the field that is missing, not just its parent.
    expect(details.some((detail) => detail.startsWith("position.z:"))).toBe(true);
  });
});

