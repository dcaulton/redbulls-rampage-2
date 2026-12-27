/**
 * Asset/naming manifest gate tests (ARCH-001 scaffold, CHRP-003).
 *
 * The behaviour that matters most here is the skip path: where an asset root has not landed,
 * the gate must announce that it checked nothing rather than reporting a clean pass. Where it
 * has landed — `assets/characters/` since CHRP-003 — the last block runs the gate over the
 * tree that ships, so a committed binary cannot be undiscoverable and pass CI. The rest pins
 * the interim schema (namespaced snake_case ids, globally unique id and path, path must exist
 * next to its manifest) that content references until ART-001 lands the real schema.
 */
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, relative } from "node:path";
import { fileURLToPath } from "node:url";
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

describe("validateManifestRoot — the char. namespace (CHRP-003)", () => {
  /** One entry and the file beside it, so the only variable is the id's spelling. */
  const errorsForCharId = (id: string): string[] =>
    errorsIn(fixtureRoot({ "manifest.json": manifest([{ id, path: `${id}.glb` }]), [`${id}.glb`]: "glb" }));

  const prefixComplaint = (id: string): string =>
    `id "${id}" must be prefixed vfx./cue./bark./prop./item./char. and use snake_case`;

  it("accepts char.roger", () => {
    expect(errorsForCharId("char.roger")).toEqual([]);
  });

  it("accepts a multi-word character id", () => {
    expect(errorsForCharId("char.generic_hall_monitor")).toEqual([]);
  });

  it("rejects char.Roger — the body stays snake_case", () => {
    expect(errorsForCharId("char.Roger")).toEqual([prefixComplaint("char.Roger")]);
  });

  it("rejects character.roger — the namespace is the id prefix, not the file's contents", () => {
    expect(errorsForCharId("character.roger")).toEqual([prefixComplaint("character.roger")]);
  });

  it("still demands the .glb on disk for a well-formed char id", () => {
    const root = fixtureRoot({
      "manifest.json": manifest([{ id: "char.roger", path: "roger/roger_body_base.glb" }]),
    });
    expect(errorsIn(root)).toContain('path "roger/roger_body_base.glb" does not exist next to manifest.json');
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

/* The shipped asset tree: assets/characters under the real gate.                */

/**
 * Repo-rooted, because a fixture cannot prove that what will be committed is discoverable.
 * `char:check` proves the bytes match a rebuild; only this gate proves the bytes have an id.
 */
const CHAR_ASSET_ROOT = fileURLToPath(new URL("../../../assets/characters", import.meta.url));

interface ShippedEntry {
  readonly id: string;
  readonly path: string;
}

/** The manifest as it is on disk, not as the gate reparses it — these tests check the file. */
function shippedEntries(): ShippedEntry[] {
  const body = JSON.parse(readFileSync(join(CHAR_ASSET_ROOT, "manifest.json"), "utf8")) as { assets: ShippedEntry[] };
  return body.assets;
}

/** Every committed body in the tree, repo-relative, whatever directory it was built into. */
function committedBodies(dir: string): string[] {
  const out: string[] = [];
  for (const entry of readdirSync(dir, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name))) {
    const full = join(dir, entry.name);
    if (entry.isDirectory()) out.push(...committedBodies(full));
    else if (entry.name.endsWith("_body_base.glb")) out.push(relative(CHAR_ASSET_ROOT, full).split("\\").join("/"));
  }
  return out.sort();
}

/**
 * The sidecar name is derived, not imported: eslint.config.js keeps every tools/<name>/src
 * on @rbr2/shared alone, and tools/charpipe/src/cli.ts:67-68 owns the two suffixes.
 */
const binderPathOf = (glbPath: string): string => glbPath.replace(/_body_base\.glb$/, "_binder.json");

describe("the shipped character manifest — assets/characters/manifest.json", () => {
  const report = validateManifestRoot(CHAR_ASSET_ROOT);

  it("is checked rather than skipped, with 5 entries and 0 issues", () => {
    // The count is what the asset tree commits: roger, the shared authority body, and CRWD-002's three
    // crowd bodies (D-761, CR-5-5). Another body is supposed to land here as a failing test that gets
    // updated on purpose, not as a silent entry.
    expect(report.skipped, report.skipReason ?? "not skipped").toBe(false);
    expect(report.manifests).toEqual(["manifest.json"]);
    expect(report.entryCount).toBe(5);
    expect(errorsOf(report)).toEqual([]);
  });

  it("lists exactly the bodies that are committed", () => {
    expect(shippedEntries().map((entry) => entry.path).sort()).toEqual(committedBodies(CHAR_ASSET_ROOT));
  });

  it("does not list a binder as an asset", () => {
    // The sidecar has no id of its own: a consumer reaches it through its glb. Listing it would
    // hand the same geometry two names, and `charId → assetId` is the identity Q4 fixed.
    expect(shippedEntries().filter((entry) => entry.path.endsWith("_binder.json"))).toEqual([]);
  });

  it("points every entry at a sidecar that claims the same asset id", () => {
    for (const entry of shippedEntries()) {
      const sidecar = join(CHAR_ASSET_ROOT, binderPathOf(entry.path));
      expect(existsSync(sidecar), `no sidecar beside ${entry.path}`).toBe(true);
      const binder = JSON.parse(readFileSync(sidecar, "utf8")) as { assetId: string; sourceRecords: string[] };
      expect(binder.assetId, `${entry.path} describes ${binder.assetId}`).toBe(entry.id);
      expect(binder.sourceRecords).toContain(entry.id);
    }
  });

  it("keeps the shared generic body one entry whose sidecar carries the sharing", () => {
    const generic = shippedEntries().filter((entry) => entry.id.startsWith("char.generic"));
    // One shared body for the authority tier plus one per crowd body: CRWD-002 (D-761, CR-5-5) asked
    // Content for `char.generic_student_a|b|c`, and a record with its own proportions is a `.glb`.
    expect(generic.map((entry) => entry.id).sort()).toEqual([
      "char.generic_hall_monitor",
      "char.generic_student_a",
      "char.generic_student_b",
      "char.generic_student_c",
    ]);
    const shared = generic.find((entry) => entry.id === "char.generic_hall_monitor")!;
    const binder = JSON.parse(readFileSync(join(CHAR_ASSET_ROOT, binderPathOf(shared.path)), "utf8")) as {
      tier: string;
      sourceRecords: string[];
    };
    // 06:193's shared skeletons (CHAR-004's generic tier; note tools/charpipe cites this rule as
    // 06:81, which CHAR-004's findings record as a mis-citation): the manifest says "one asset" for
    // the roles that share a body, the sidecar says "several records".
    expect(binder.tier).toBe("generic");
    expect(binder.sourceRecords.length).toBeGreaterThan(1);
    // …and each crowd body claims exactly its own record: authored variety, not a runtime draw.
    for (const entry of generic.filter((candidate) => candidate.id !== "char.generic_hall_monitor")) {
      const own = JSON.parse(readFileSync(join(CHAR_ASSET_ROOT, binderPathOf(entry.path)), "utf8")) as {
        tier: string;
        assetId: string;
        sourceRecords: string[];
      };
      expect(own.tier, `${entry.id} is not a generic body`).toBe("generic");
      expect(own.sourceRecords, `${entry.id} shares a body it was meant to own`).toEqual([entry.id]);
    }
  });
});
