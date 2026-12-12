/**
 * Asset/naming manifest gate tests (ARCH-001 scaffold).
 *
 * `assets/` is owned by ART-001 and does not exist yet, so the behaviour that
 * matters most here is the skip path: the gate must announce that it checked
 * nothing rather than reporting a clean pass. The rest pins the interim schema
 * (namespaced snake_case ids, globally unique id and path, path must exist next
 * to its manifest) that content references until ART-001 lands the real schema.
 */
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { afterAll, describe, expect, it } from "vitest";
import { errorsOf, formatReport, validateManifestRoot } from "./manifest.ts";

const tempRoots: string[] = [];

/** Build a throwaway `assets/` stand-in and return its root path. */
function fixtureRoot(files: Record<string, string>): string {
  const root = mkdtempSync(join(tmpdir(), "rbr2-assets-"));
  tempRoots.push(root);
  for (const [rel, body] of Object.entries(files)) {
    const full = join(root, rel);
    mkdirSync(dirname(full), { recursive: true });
    writeFileSync(full, body, "utf8");
  }
  return root;
}

function emptyRoot(): string {
  const root = mkdtempSync(join(tmpdir(), "rbr2-assets-"));
  tempRoots.push(root);
  return root;
}

afterAll(() => {
  for (const dir of tempRoots) rmSync(dir, { recursive: true, force: true });
});

const manifest = (assets: unknown[]): string => JSON.stringify({ assets });
const errorsIn = (root: string): string[] =>
  errorsOf(validateManifestRoot(root)).map((issue) => issue.message);

describe("validateManifestRoot — missing inputs", () => {
  it("skips instead of passing when assets/ does not exist", () => {
    const report = validateManifestRoot(join(tmpdir(), "rbr2-definitely-not-here"));
    expect(report.skipped).toBe(true);
    expect(report.skipReason).toContain("ART-001");
    expect(errorsOf(report)).toHaveLength(0);
    expect(report.manifests).toEqual([]);
    expect(formatReport(report)).toContain("SKIPPED (not a pass)");
  });

  it("warns — but does not error — when the root exists with no manifests", () => {
    const report = validateManifestRoot(emptyRoot());
    expect(report.skipped).toBe(false);
    expect(errorsOf(report)).toHaveLength(0);
    expect(report.issues.map((issue) => issue.message)).toContain(
      "no manifest.json files found; every asset ID referenced by content would be unresolvable",
    );
  });
});

describe("validateManifestRoot — interim schema", () => {
  it("accepts namespaced ids whose paths exist, reported repo-relative", () => {
    const root = fixtureRoot({
      "manifest.json": manifest([
        { id: "vfx.slime_trail", path: "vfx/slime_trail.webp" },
        { id: "cue.lobby_ambience", path: "cue/lobby_ambience.ogg" },
      ]),
      "vfx/slime_trail.webp": "placeholder",
      "cue/lobby_ambience.ogg": "placeholder",
    });
    const report = validateManifestRoot(root);
    expect(report.manifests).toEqual(["manifest.json"]);
    expect(report.entryCount).toBe(2);
    expect(errorsOf(report)).toHaveLength(0);
  });

  it("walks nested manifests", () => {
    const root = fixtureRoot({
      "vfx/manifest.json": manifest([{ id: "vfx.slime_trail", path: "slime_trail.webp" }]),
      "vfx/slime_trail.webp": "placeholder",
    });
    expect(validateManifestRoot(root).manifests).toEqual(["vfx/manifest.json"]);
  });

  it("rejects ids that are un-namespaced or not snake_case", () => {
    const root = fixtureRoot({
      "manifest.json": manifest([
        { id: "slime_trail", path: "a.webp" },
        { id: "vfx.SlimeTrail", path: "b.webp" },
        { id: "vfx.slime-trail", path: "c.webp" },
      ]),
    });
    expect(errorsIn(root).filter((m) => m.includes("must be prefixed"))).toHaveLength(3);
  });

  it("rejects entries without string id and path", () => {
    const root = fixtureRoot({ "manifest.json": manifest([{ id: "vfx.no_path" }, { path: "x.webp" }]) });
    expect(errorsIn(root)).toEqual([
      'assets[0] needs string "id" and "path"',
      'assets[1] needs string "id" and "path"',
    ]);
  });

  it("rejects a body that is not an assets array", () => {
    const root = fixtureRoot({ "manifest.json": JSON.stringify({ entries: [] }) });
    expect(errorsIn(root)).toEqual(['expected an object with an "assets" array']);
  });

  it("records malformed JSON and keeps validating the rest", () => {
    const root = fixtureRoot({
      "broken/manifest.json": "{ not json",
      "ok/manifest.json": manifest([{ id: "vfx.slime_trail", path: "slime_trail.webp" }]),
      "ok/slime_trail.webp": "placeholder",
    });
    const report = validateManifestRoot(root);
    expect(report.manifests).toEqual(["broken/manifest.json", "ok/manifest.json"]);
    expect(errorsIn(root).some((m) => m.startsWith("invalid JSON:"))).toBe(true);
    expect(report.entryCount).toBe(1);
  });
});

describe("validateManifestRoot — cross-manifest uniqueness", () => {
  it("flags a duplicate id declared in two manifests", () => {
    const root = fixtureRoot({
      "vfx/manifest.json": manifest([{ id: "vfx.dup", path: "a.webp" }]),
      "cue/manifest.json": manifest([{ id: "vfx.dup", path: "b.ogg" }]),
      "vfx/a.webp": "placeholder",
      "cue/b.ogg": "placeholder",
    });
    // Manifests are walked in sorted order, so cue/ is seen first and the dup is
    // reported against vfx/ pointing back at cue/.
    expect(errorsIn(root)).toContain('duplicate id "vfx.dup" (also in cue/manifest.json)');
  });

  it("flags a duplicate path declared in two manifests", () => {
    const root = fixtureRoot({
      "vfx/manifest.json": manifest([{ id: "vfx.first", path: "shared.webp" }]),
      "cue/manifest.json": manifest([{ id: "cue.second", path: "shared.webp" }]),
      "vfx/shared.webp": "placeholder",
      "cue/shared.webp": "placeholder",
    });
    expect(errorsIn(root)).toContain('duplicate path "shared.webp" (also in cue/manifest.json)');
  });

  it("resolves paths relative to the manifest that declared them", () => {
    const root = fixtureRoot({
      "nested/manifest.json": manifest([{ id: "vfx.slime_trail", path: "deeper/slime_trail.webp" }]),
      "nested/deeper/slime_trail.webp": "placeholder",
    });
    expect(errorsOf(validateManifestRoot(root))).toHaveLength(0);
  });

  it("flags a path that does not exist next to its manifest", () => {
    const root = fixtureRoot({
      "manifest.json": manifest([{ id: "vfx.slime_trail", path: "vfx/slime_trail.webp" }]),
    });
    expect(errorsIn(root)).toContain(
      'path "vfx/slime_trail.webp" does not exist next to manifest.json',
    );
  });
});

describe("formatReport", () => {
  it("summarises counts and lists issues with their id", () => {
    const root = fixtureRoot({ "manifest.json": manifest([{ id: "nope.bad", path: "gone.webp" }]) });
    const text = formatReport(validateManifestRoot(root));
    expect(text).toContain("1 manifest(s), 1 entry(s), 2 error(s), 0 warning(s)");
    expect(text).toContain("ERROR manifest.json [nope.bad]");
  });

  it("names the schema owner when nothing is wrong", () => {
    const root = fixtureRoot({
      "manifest.json": manifest([{ id: "item.rubber_chick", path: "rubber_chick.webp" }]),
      "rubber_chick.webp": "placeholder",
    });
    expect(formatReport(validateManifestRoot(root))).toContain("(final manifest schema is owned by ART-001");
  });
});
