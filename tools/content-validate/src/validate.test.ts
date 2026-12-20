/**
 * Content JSON gate tests (ARCH-001 scaffold, CONTENT-001 gate).
 *
 * What is pinned here is the part ARCH-001 depends on: the gate must skip loudly rather than
 * pass quietly while `content/` is empty, ids must be namespaced and unique, and namespaced
 * references must resolve — a dangling reference is what breaks a pack at load time
 * (07 "Content loading"). Every call passes a permissive schema directory (see
 * `PERMISSIVE_SCHEMA_DIR`) so these cases stay about ids and references; schema conformance
 * itself is schemas.test.ts, and pack semantics are pack.test.ts.
 */
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { afterAll, describe, expect, it } from "vitest";
import {
  discoverJsonFiles,
  errorsOf,
  formatReport,
  validateContentRoot as validateRootWithSchemas,
  warningsOf,
  type ValidationReport,
} from "./validate.ts";

const tempRoots: string[] = [];

/** Build a throwaway `content/` stand-in and return its root path. */
function fixtureRoot(files: Record<string, string>): string {
  const root = mkdtempSync(join(tmpdir(), "rbr2-content-"));
  tempRoots.push(root);
  for (const [rel, body] of Object.entries(files)) {
    const full = join(root, rel);
    mkdirSync(dirname(full), { recursive: true });
    writeFileSync(full, body, "utf8");
  }
  return root;
}

/**
 * Stand-in schemas that accept any object, one per record kind these tests use. Kept outside
 * every content root because `discoverJsonFiles` would otherwise pick them up as records.
 */
const PERMISSIVE_SCHEMA_DIR = mkdtempSync(join(tmpdir(), "rbr2-schemas-"));
tempRoots.push(PERMISSIVE_SCHEMA_DIR);
for (const kind of ["zone", "prop", "flag", "cue", "stunt", "vfx", "man", "item", "puzzle", "dialogue", "action", "effect", "trigger", "stunt_fragment", "manifest"]) {
  writeFileSync(
    join(PERMISSIVE_SCHEMA_DIR, `${kind}.schema.json`),
    JSON.stringify({ $id: `rbr2://content/schema/${kind}`, type: "object" }),
    "utf8",
  );
}

/** The wrapper every test uses: same gate, schemas that never interfere. */
function validateContentRoot(root: string): ValidationReport {
  return validateRootWithSchemas(root, { schemaDir: PERMISSIVE_SCHEMA_DIR });
}

afterAll(() => {
  for (const dir of tempRoots) rmSync(dir, { recursive: true, force: true });
});

const messagesIn = (report: ValidationReport): string[] => report.issues.map((issue) => issue.message);
const errorsIn = (report: ValidationReport): string[] => errorsOf(report).map((issue) => issue.message);

/**
 * A fixture root with the manifest rule already satisfied — CONTENT-001 makes a declaring pack
 * carry a manifest that owns its zones, which is a distraction in the id and reference tests
 * below. Pack semantics are pinned in pack.test.ts, not here.
 */
function fixtureRootWithManifest(files: Record<string, string>, zoneIds: readonly string[] = []): string {
  return fixtureRoot({
    ...files,
    "manifest.json": JSON.stringify({
      version: "1",
      schemaVersion: 1,
      ...(zoneIds.length === 0 ? {} : { bootZoneId: zoneIds[0] }),
      packs: zoneIds.length === 0 ? [] : [{ name: "test_pack", zones: [...zoneIds] }],
    }),
  });
}

describe("validateContentRoot — missing inputs", () => {
  it("skips with an owner and reason instead of reporting a pass", () => {
    const report = validateContentRoot(join(tmpdir(), "rbr2-no-such-content"));
    expect(report.skipped).toBe(true);
    expect(report.skipReason).toContain("CONTENT-001");
    expect(report.files).toEqual([]);
    expect(report.recordCount).toBe(0);
    expect(report.issues).toEqual([]);
  });

  it("says SKIPPED in human output so CI logs cannot be misread", () => {
    const text = formatReport(validateContentRoot(join(tmpdir(), "rbr2-no-such-content")));
    expect(text).toContain("content:validate SKIPPED (not a pass)");
  });

  it("reports a zero-record run rather than failing when the root is empty", () => {
    const root = fixtureRoot({});
    const report = validateContentRoot(root);
    expect(report.skipped).toBe(false);
    expect(report.files).toEqual([]);
    expect(errorsOf(report)).toHaveLength(0);
    expect(formatReport(report)).toContain("0 file(s), 0 record(s), 0 error(s), 0 warning(s)");
  });
});

describe("discoverJsonFiles", () => {
  it("returns sorted repo-relative posix paths and ignores vendored dirs", () => {
    const root = fixtureRoot({
      "props.json": "[]",
      "zones/hall.json": "[]",
      "node_modules/vendored/thing.json": "[]",
      ".cache/thing.json": "[]",
      "README.md": "not json",
    });
    expect(discoverJsonFiles(root)).toEqual(["props.json", "zones/hall.json"]);
  });
});

describe("validateContentRoot — id grammar", () => {
  it("accepts namespaced records and counts the wrapper plus its records", () => {
    const report = validateContentRoot(
      fixtureRootWithManifest(
        {
          "zones.json": JSON.stringify({ zones: [{ id: "zone.dorm_hallway" }, { id: "zone.quad" }] }),
        },
        ["zone.dorm_hallway", "zone.quad"],
      ),
    );
    expect(errorsOf(report)).toHaveLength(0);
    // Five top-level-or-nested JSON objects: the two zones, the array wrapper holding them,
    // the manifest, and its one pack entry. `recordCount` counts every object `recordsIn`
    // walks, which is ARCH-001's rough "what is in this pack" number.
    expect(report.recordCount).toBe(5);
  });

  it("errors on ids with no known content prefix", () => {
    const report = validateContentRoot(fixtureRoot({ "bad.json": JSON.stringify({ id: "bleachers" }) }));
    expect(errorsIn(report)).toEqual([
      expect.stringMatching(/^id "bleachers" has no known content prefix \(expected one of /),
    ]);
  });

  it("errors on empty suffixes and stray whitespace", () => {
    const report = validateContentRoot(
      fixtureRoot({
        "props.json": JSON.stringify({ props: [{ id: "prop." }, { id: "vfx.slime trail" }] }),
      }),
    );
    expect(errorsIn(report).filter((m) => m.includes("stray whitespace or an empty suffix"))).toHaveLength(2);
  });

  it("errors when one id is declared twice, naming the first file", () => {
    const report = validateContentRoot(
      fixtureRoot({
        "props.json": JSON.stringify({ props: [{ id: "prop.bleachers" }, { id: "prop.bleachers" }] }),
      }),
    );
    expect(errorsIn(report)).toContain('duplicate id "prop.bleachers" (also declared in props.json)');
  });

  it("reports malformed JSON per file and continues with the rest", () => {
    const report = validateContentRoot(
      fixtureRoot({ "broken.json": "{ nope", "props.json": JSON.stringify({ id: "prop.bleachers" }) }),
    );
    expect(report.files).toEqual(["broken.json", "props.json"]);
    expect(messagesIn(report).some((m) => m.startsWith("invalid JSON:"))).toBe(true);
    expect(report.recordCount).toBe(1);
  });
});

describe("validateContentRoot — references", () => {
  it("accepts a namespaced reference that resolves in another file", () => {
    const report = validateContentRoot(
      fixtureRootWithManifest(
        {
          "zones.json": JSON.stringify({ zones: [{ id: "zone.dorm_hallway", ambience: "cue.lobby_ambience" }] }),
          "cues.json": JSON.stringify({ cues: [{ id: "cue.lobby_ambience" }] }),
        },
        ["zone.dorm_hallway"],
      ),
    );
    expect(errorsOf(report)).toHaveLength(0);
    expect(warningsOf(report)).toHaveLength(0);
  });

  it("warns without erroring on a dangling reference", () => {
    // Deliberately a warning: content packs land incrementally, so a reference into a pack
    // that has not shipped yet must be visible in the report without turning the gate red
    // (CONTENT-002 leans on this for zone.hallway_north_1).
    const report = validateContentRoot(
      fixtureRootWithManifest({
        "stunts.json": JSON.stringify({ stunts: [{ id: "stunt.gym_jump", requires: "item.rubber_chick" }] }),
      }),
    );
    expect(errorsOf(report)).toHaveLength(0);
    expect(warningsOf(report).map((issue) => issue.message)).toEqual([
      'field "requires" references "item.rubber_chick" which no content record declares',
    ]);
  });

  it("ignores self-references and strings that are not ids", () => {
    const report = validateContentRoot(
      fixtureRootWithManifest(
        {
          "zones.json": JSON.stringify({ zones: [{ id: "zone.quad", returns: "zone.quad", label: "bleachers" }] }),
        },
        ["zone.quad"],
      ),
    );
    expect(report.issues).toEqual([]);
  });

  it("ignores scripted text that only looks like a reference", () => {
    // A zone.enter('…') call is a scripted action, not a record this pack ships — the hallway's
    // classroom doors write them in their hook tables (CONTENT-002). Matching a prefix is not
    // enough; a reference has to be a whole content id.
    const report = validateContentRoot(
      fixtureRootWithManifest({
        "props.json": JSON.stringify({
          props: [
            { id: "prop.classroom_door_a", detail: "zone.enter('zone.classroom_104')" },
            { id: "prop.classroom_door_b", detail: "zone.lobby" },
          ],
        }),
      }),
    );
    expect(warningsOf(report).map((issue) => issue.message)).toEqual([
      'field "detail" references "zone.lobby" which no content record declares',
    ]);
  });

  it("does not treat hook targets as content references", () => {
    // hooks is prop.schema.json's free-form escape hatch for what a prop fires: prank.fire_alarm,
    // stunt.mop_bucket_ride, zone.enter('zone.classroom_105'). None of them name a record in this
    // pack, and scanning them buries the dangling references that do (CONTENT-002 ships four of
    // these props). A real reference elsewhere in the same record is still checked.
    const report = validateContentRoot(
      fixtureRootWithManifest({
        "props.json": JSON.stringify({
          props: [
            {
              id: "prop.fire_alarm",
              hooks: {
                on_interact: "prank.fire_alarm",
                on_enter: "zone.enter('zone.classroom_104')",
                on_mount: "stunt.mop_bucket_ride",
              },
              contents: ["item.bottle_rocket"],
            },
          ],
        }),
      }),
    );
    expect(warningsOf(report).map((issue) => issue.message)).toEqual([
      'field "contents" references "item.bottle_rocket" which no content record declares',
    ]);
  });

  it("attributes issues to the file and record that produced them", () => {
    const report = validateContentRoot(fixtureRoot({ "zones/bad.json": JSON.stringify({ id: "bleachers" }) }));
    expect(report.issues[0]).toMatchObject({ file: "zones/bad.json", id: "bleachers", severity: "error" });
  });
});

describe("validateContentRoot — a blockable semanticTag implies bounds (WRLD-001, D-724)", () => {
  /**
   * One props file, no zones: the pack rules that need a zone stay silent. The schemas are permissive on
   * purpose — the schema pass has its own tests, and a schema complaint here would mask the cross-field
   * one under test. These fixtures deliberately carry no manifest, which does add the manifest rule's own
   * complaint to every report, so the helper filters to the rule under test rather than pretending the
   * rest of the gate is quiet (`validate.ts`'s "pack declares N record(s) but has no manifest.json").
   */
  const BLOCKS_MOVEMENT = /^semanticTag "(.*)" blocks movement but the record carries no usable bounds/;

  const blockingErrors = (props: readonly Record<string, unknown>[]): readonly string[] =>
    errorsIn(validateContentRoot(fixtureRoot({ "props.json": JSON.stringify({ props }) }))).filter((message) =>
      BLOCKS_MOVEMENT.test(message),
    );

  it("errors on a blockable tag with no bounds, naming the tag", () => {
    const errors = blockingErrors([
      { id: "prop.wall.test_a", semanticTag: "wall", position: { x: 0, y: 0, z: 0 } },
    ]);
    expect(errors).toHaveLength(1);
    expect(errors[0]).toContain('"wall"');
    expect(errors[0]).toContain("D-724");
  });

  it("attributes the error to the record that carries it", () => {
    const report = validateContentRoot(
      fixtureRoot({
        "props/lockers.json": JSON.stringify({
          props: [{ id: "prop.locker.test_b", semanticTag: "locker", position: { x: 0, y: 0, z: 0 } }],
        }),
      }),
    );
    const issue = report.issues.find((candidate) => BLOCKS_MOVEMENT.test(candidate.message));
    expect(issue).toMatchObject({ file: "props/lockers.json", id: "prop.locker.test_b", severity: "error" });
  });

  it("accepts a blockable tag that carries usable bounds, including a zero-span slab", () => {
    // A wall authored as a slab (zero x span) is a legitimate thin collider — the same tolerance
    // `boundsOf` gives the geometry rules — so the rule asks for extents, not for volume.
    const errors = blockingErrors([
      {
        id: "prop.wall.test_c",
        semanticTag: "wall",
        position: { x: 0, y: 0, z: 0 },
        bounds: { min: { x: 0, y: 0, z: 0 }, max: { x: 0, y: 3, z: 4 } },
      },
      {
        id: "prop.equipment.test_d",
        semanticTag: "equipment",
        position: { x: 1, y: 1, z: 1 },
        bounds: { min: { x: 0.9, y: 0, z: 0.9 }, max: { x: 1.1, y: 1.2, z: 1.1 } },
      },
    ]);
    expect(errors).toEqual([]);
  });

  it("catches bounds that are present but unusable", () => {
    // Inverted min/max is not a box any collider can be built from, and Rapier would take the
    // negative half-extents and produce something no author drew.
    const errors = blockingErrors([
      {
        id: "prop.door.test_e",
        semanticTag: "door",
        position: { x: 0, y: 0, z: 0 },
        bounds: { min: { x: 2, y: 0, z: 0 }, max: { x: 1, y: 2, z: 1 } },
      },
    ]);
    expect(errors).toHaveLength(1);
    expect(errors[0]).toContain('"door"');
  });

  it("leaves the never-blocking tags alone, because they never need extents", () => {
    // `decoration` is paint, `trigger` becomes a sensor in the adapter, `generic` is unclassified
    // (D-723). Requiring bounds of them would be the gate inventing a wall that has to be collidable.
    const errors = blockingErrors(
      ["decoration", "trigger", "generic"].map((tag, index) => ({
        id: `prop.poster.test_${String(index)}`,
        semanticTag: tag,
        position: { x: index, y: 0, z: 0 },
      })),
    );
    expect(errors).toEqual([]);
  });

  it("does not report a missing or unadmitted tag — that is the schema pass's to own", () => {
    // One rule, one owner. `prop.schema.json` requires the field and constrains it to the enum; a
    // second error here for the same mistake would send the author to the wrong document.
    const errors = blockingErrors([
      { id: "prop.poster.test_f", position: { x: 0, y: 0, z: 0 } },
      { id: "prop.poster.test_g", semanticTag: "walls", position: { x: 1, y: 0, z: 0 } },
    ]);
    expect(errors).toEqual([]);
  });
});

describe("formatReport", () => {
  it("summarises counts then lists each issue with its id", () => {
    const report = validateContentRoot(fixtureRoot({ "bad.json": JSON.stringify({ id: "bleachers" }) }));
    const text = formatReport(report);
    expect(text).toContain("content:validate: 1 file(s), 1 record(s), 1 error(s), 0 warning(s)");
    expect(text).toContain("ERROR bad.json [bleachers]");
  });

  it("summarises what the pack contains, which is how a bad pack is diagnosed from CI logs", () => {
    const report = validateContentRoot(
      fixtureRootWithManifest({ "props.json": JSON.stringify({ id: "prop.bleachers" }) }),
    );
    const text = formatReport(report);
    expect(text).toContain("kinds — prop: 1; manifest: yes");
    expect(text).toContain(`${PERMISSIVE_SCHEMA_DIR}`);
    expect(text).not.toContain("manifest: MISSING");
  });

  it("calls out a missing manifest in the summary line", () => {
    const report = validateContentRoot(fixtureRoot({ "props.json": JSON.stringify({ id: "prop.bleachers" }) }));
    expect(formatReport(report)).toContain("manifest: MISSING");
  });
});
