/**
 * Content JSON gate tests (ARCH-001 scaffold).
 *
 * CONTENT-001 owns the per-record JSON Schemas; what is pinned here is the part
 * ARCH-001 depends on: the gate must skip loudly rather than pass quietly while
 * `content/` is empty, ids must be namespaced and unique, and namespaced
 * references must resolve — a dangling reference is what breaks a pack at load
 * time (07 "Content loading").
 */
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { afterAll, describe, expect, it } from "vitest";
import {
  discoverJsonFiles,
  errorsOf,
  formatReport,
  validateContentRoot,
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

afterAll(() => {
  for (const dir of tempRoots) rmSync(dir, { recursive: true, force: true });
});

const messagesIn = (report: ValidationReport): string[] => report.issues.map((issue) => issue.message);
const errorsIn = (report: ValidationReport): string[] => errorsOf(report).map((issue) => issue.message);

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
      fixtureRoot({
        "zones.json": JSON.stringify({ zones: [{ id: "zone.dorm_hallway" }, { id: "zone.quad" }] }),
      }),
    );
    expect(errorsOf(report)).toHaveLength(0);
    expect(report.recordCount).toBe(3);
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
      fixtureRoot({
        "zones.json": JSON.stringify({ zones: [{ id: "zone.dorm_hallway", ambience: "cue.lobby_ambience" }] }),
        "cues.json": JSON.stringify({ cues: [{ id: "cue.lobby_ambience" }] }),
      }),
    );
    expect(errorsOf(report)).toHaveLength(0);
    expect(warningsOf(report)).toHaveLength(0);
  });

  it("warns without erroring on a dangling reference", () => {
    // Deliberately a warning: content packs land incrementally under CONTENT-001,
    // so a reference into a pack that has not shipped yet must be visible in the
    // report without turning the gate red.
    const report = validateContentRoot(
      fixtureRoot({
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
      fixtureRoot({
        "zones.json": JSON.stringify({ zones: [{ id: "zone.quad", returns: "zone.quad", label: "bleachers" }] }),
      }),
    );
    expect(report.issues).toEqual([]);
  });

  it("attributes issues to the file and record that produced them", () => {
    const report = validateContentRoot(fixtureRoot({ "zones/bad.json": JSON.stringify({ id: "bleachers" }) }));
    expect(report.issues[0]).toMatchObject({ file: "zones/bad.json", id: "bleachers", severity: "error" });
  });
});

describe("formatReport", () => {
  it("summarises counts then lists each issue with its id", () => {
    const report = validateContentRoot(fixtureRoot({ "bad.json": JSON.stringify({ id: "bleachers" }) }));
    const text = formatReport(report);
    expect(text).toContain("content:validate: 1 file(s), 1 record(s), 1 error(s), 0 warning(s)");
    expect(text).toContain("ERROR bad.json [bleachers]");
  });

  it("says what it has not checked yet when the report is clean", () => {
    const report = validateContentRoot(fixtureRoot({ "props.json": JSON.stringify({ id: "prop.bleachers" }) }));
    expect(formatReport(report)).toContain("(per-record schema validation pending CONTENT-001)");
  });
});
