/**
 * WRLD-005 — the committed character tree is the tree the shell serves, and both ends name the same
 * character ids.
 *
 * Canon: D-736 (docs/ws3/00_decisions.md:195-206) — `assets/characters/` is committed and the shell's
 * Vite `publicDir` is not, so "the served copy is a stale copy of a half-finished iteration" is not
 * allowed to be true, and this packet's script is the only thing between the two trees; D-734
 * (docs/ws3/00_decisions.md:175-183) — the content id is the runtime id, so `char.roger` is the
 * record's id, the manifest's asset id and the renderer's lookup key at once, and the packet that
 * ships the serving "asserts that tie with a test, not by eye".
 *
 * The failure this locks out is the one docs/STATE_OF_THE_GAME.md:105 records — "Model assets | 2
 * `.glb` files, 64,844 bytes — **never fetched at runtime**" — and item 6 of what is next at `:125`
 * is this packet's slot. The two `.glb`s and their two binders have been committed since `CHRP-003`
 * (`c223e7d`), `pnpm assets:validate` has reported 0 errors over them ever since, and the browser
 * still could not fetch a single one, because nothing put them where Vite serves. A green validator
 * over assets nobody loads is the trap.
 *
 * The sync engine's own behaviour — idempotence, pruning, hard links, refusing to fake a link on a
 * cross-device copy — is `tools/asset-manifest/src/sync.test.ts`. What belongs to *this* project is
 * the cross-system seam: this file runs the sync tool as a CLI, for the same reason
 * `tooling-gates.test.ts` shells out to the validators (a tool wired into `pnpm` is only proven when
 * it is invoked that way), against the real committed tree and into a temp tree shaped like the app's
 * public dir. It never writes to `apps/web/public`: that directory is a build product, and on a
 * machine that has not run `pnpm assets:sync` yet — a fresh clone, CI before the assets job — it
 * simply is not there.
 */
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, relative } from "node:path";
import { fileURLToPath } from "node:url";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { SHIPPED_CHARACTERS } from "@rbr2/content";

const REPO_ROOT = fileURLToPath(new URL("..", import.meta.url));
/** The committed source tree — the only copy an author ever edits (D-736). */
const COMMITTED_ROOT = join(REPO_ROOT, "assets", "characters");
/** Everything under the app's publicDir is served at its own path (apps/web/vite.config.ts). */
const PUBLIC_DIR = join(REPO_ROOT, "apps", "web", "public");
const SERVED_BASE_URL = "/assets/characters";
/** The destination the sync tool defaults to, and the directory the base url resolves to. */
const SERVED_IN_REPO = join(PUBLIC_DIR, "assets", "characters");
const SYNC_CLI = join(REPO_ROOT, "tools", "asset-manifest", "src", "sync.ts");
const VALIDATE_CLI = join(REPO_ROOT, "tools", "asset-manifest", "src", "cli.ts");
const ROGER_ID = "char.roger";
const GENERIC_BODY_OWNER_ID = "char.generic_hall_monitor";

// One sync for the whole file, into a temp tree laid out like the app's public dir so the served copy
// can also be validated as an asset root the way CI validates the real one.
const tempDirs: string[] = [];
const tempRoot = mkdtempSync(join(tmpdir(), "rbr2-serve-consistency-"));
tempDirs.push(tempRoot);
const servedPublicDir = join(tempRoot, "apps", "web", "public");
const servedRoot = join(servedPublicDir, "assets", "characters");

afterAll(() => {
  for (const dir of tempDirs) {
    rmSync(dir, { recursive: true, force: true });
  }
});

interface CliResult {
  readonly status: number | null;
  readonly output: string;
}

function runCli(cli: string, args: readonly string[]): CliResult {
  const result = spawnSync(process.execPath, [cli, ...args], { cwd: REPO_ROOT, encoding: "utf8" });
  return { status: result.status, output: `${result.stdout ?? ""}${result.stderr ?? ""}` };
}

/** The sha256 of a file's bytes — not its mtime or inode: a hard link is a legitimate copy. */
function sha256(path: string): string {
  return createHash("sha256").update(readFileSync(path)).digest("hex");
}

/**
 * Every file under `root`, keyed by its `/`-separated path relative to `root` and valued by
 * `"<kind>:<sha256>"`. The kind is part of the value so a symlink can never pass as a file.
 */
function tree(root: string): Map<string, string> {
  const found = new Map<string, string>();
  const walk = (dir: string): void => {
    for (const dirent of readdirSync(dir, { withFileTypes: true })) {
      const target = join(dir, dirent.name);
      if (dirent.isDirectory()) {
        walk(target);
        continue;
      }
      const kind = dirent.isSymbolicLink() ? "symlink" : "file";
      found.set(relative(root, target).split(/[\\/]+/).join("/"), `${kind}:${sha256(target)}`);
    }
  };
  if (existsSync(root)) walk(root);
  return found;
}

interface ManifestFile {
  readonly assets: readonly { readonly id: string; readonly path: string }[];
}

interface BinderFile {
  readonly assetId: string;
  readonly tier: string;
  readonly sourceRecords: readonly string[];
}

function readJson<T>(path: string): T {
  return JSON.parse(readFileSync(path, "utf8")) as T;
}

/**
 * `char.<name>` to `<name>/<name>_body_base.glb` and `<name>/<name>_binder.json` — the CHRP-003
 * layout on disk, which `characterAssetPaths` (packages/render-three/src/gltf-character.ts:179)
 * turns back into the renderer's two relative paths. Written out here rather than imported: root
 * integration tests may not name `@rbr2/render-three` (eslint.config.js:244-254), and widening that
 * allow-list is Architecture's call, not this packet's.
 */
function assetPathsFor(assetId: string): { readonly glb: string; readonly binder: string } {
  const base = assetId.replace(/^char\./, "");
  return { glb: `${base}/${base}_body_base.glb`, binder: `${base}/${base}_binder.json` };
}

function shippedCharacterIds(): string[] {
  return SHIPPED_CHARACTERS.map((record) => record["id"])
    .filter((id): id is string => typeof id === "string")
    .sort();
}

function servedManifest(): ManifestFile {
  return readJson<ManifestFile>(join(servedRoot, "manifest.json"));
}

describe("committed character assets reach the shell's publicDir", () => {
  let syncResult: CliResult = { status: null, output: "" };

  beforeAll(() => {
    syncResult = runCli(SYNC_CLI, ["--to", servedRoot]);
  });

  it("serves the committed tree path for path and byte for byte", () => {
    expect(syncResult.status, syncResult.output).toBe(0);

    const committed = tree(COMMITTED_ROOT);
    const served = tree(servedRoot);
    // A gate that compares two empty trees proves nothing, so the source has to be the known set.
    // Five bodies since CRWD-002 (D-761, CR-5-5): Roger, the shared generic body, and one per crowd
    // record. `char.generic_student` is absent on purpose — its proportions are the shared body's, so its
    // record rides on `generic_hall_monitor`'s file instead of adding a sixth pair.
    expect([...committed.keys()].sort()).toEqual([
      "generic_hall_monitor/generic_hall_monitor_binder.json",
      "generic_hall_monitor/generic_hall_monitor_body_base.glb",
      "generic_student_a/generic_student_a_binder.json",
      "generic_student_a/generic_student_a_body_base.glb",
      "generic_student_b/generic_student_b_binder.json",
      "generic_student_b/generic_student_b_body_base.glb",
      "generic_student_c/generic_student_c_binder.json",
      "generic_student_c/generic_student_c_body_base.glb",
      "manifest.json",
      "roger/roger_binder.json",
      "roger/roger_body_base.glb",
    ]);
    expect([...served.keys()].sort()).toEqual([...committed.keys()].sort());
    expect(served).toEqual(committed);
    for (const [path, value] of served) {
      expect(value.startsWith("file:"), `${path} reached the served tree as a link`).toBe(true);
    }
  });

  it("answers every manifest entry at the url the renderer will ask for", () => {
    const manifest = servedManifest();
    expect(manifest.assets.length).toBeGreaterThan(0);

    for (const entry of manifest.assets) {
      // The asset id is the content id (D-734), so the path is the pack's rule, not a coincidence.
      expect(entry.path, `${entry.id} is not at the pack's asset path`).toBe(assetPathsFor(entry.id).glb);
      // A path that escapes the served root would be served somewhere else entirely, and the url the
      // renderer builds (packages/render-three: `<name>/<name>_body_base.glb` off the asset root)
      // would miss it.
      expect(entry.path.startsWith("/")).toBe(false);
      expect(entry.path.split("/")).not.toContain("..");
      const url = `${SERVED_BASE_URL}/${entry.path}`;
      expect(existsSync(join(servedRoot, entry.path)), `${url} would 404`).toBe(true);
    }
  });

  it("gives every manifest entry a sibling binder that names the same asset id", () => {
    for (const entry of servedManifest().assets) {
      const binderPath = join(servedRoot, assetPathsFor(entry.id).binder);
      expect(existsSync(binderPath), `${entry.id} has no binder next to its body`).toBe(true);
      expect(readJson<BinderFile>(binderPath).assetId, `${entry.id}'s binder names another asset`).toBe(
        entry.id,
      );
    }
  });

  it("covers every shipped character record exactly once through sourceRecords", () => {
    const shipped = shippedCharacterIds();
    expect(shipped.length).toBeGreaterThan(0);

    const covered: string[] = [];
    for (const entry of servedManifest().assets) {
      const binder = readJson<BinderFile>(join(servedRoot, assetPathsFor(entry.id).binder));
      // The asset serves its own record: a binder that dropped its owner would leave `char.roger`
      // with no body while still looking complete to the manifest validator.
      expect(binder.sourceRecords).toContain(binder.assetId);
      covered.push(...binder.sourceRecords);
    }
    // The D-734 tie, asserted rather than eyeballed: the records the game boots are exactly the
    // records the served assets claim.
    expect(covered.sort()).toEqual(shipped);
    expect(new Set(covered).size, "a record is claimed by two bodies").toBe(covered.length);
  });

  it("keeps roger one record and one body, and pays for a generic body only where one is authored", () => {
    const manifest = servedManifest();
    const roger = manifest.assets.filter((entry) => entry.id === ROGER_ID);
    expect(roger).toHaveLength(1);
    const rogerBinder = readJson<BinderFile>(join(servedRoot, assetPathsFor(ROGER_ID).binder));
    expect(rogerBinder.tier).toBe("named");
    expect([...rogerBinder.sourceRecords]).toEqual([ROGER_ID]);

    const generics = shippedCharacterIds().filter((id) => id !== ROGER_ID);
    expect(generics).toEqual([
      "char.generic_hall_monitor",
      "char.generic_principal",
      "char.generic_student",
      "char.generic_student_a",
      "char.generic_student_b",
      "char.generic_student_c",
      "char.generic_teacher",
    ]);
    // D-734's rule survives CRWD-002 unchanged in kind: a generic record does not buy a `.glb` by existing.
    // What moved is what counts as a body. The four records whose proportions agree still ride on
    // `generic_hall_monitor`'s file; the three crowd records each own one, because D-761's "three generic
    // bodies × N" cannot be served by one mesh drawn three times — and CR-5-5 asked Content for three
    // records with three proportion sets, which is exactly what `genericBaseKey` prices as three files.
    expect(
      manifest.assets
        .map((entry) => entry.id)
        .filter((id) => id !== ROGER_ID)
        .sort(),
    ).toEqual([
      GENERIC_BODY_OWNER_ID,
      "char.generic_student_a",
      "char.generic_student_b",
      "char.generic_student_c",
    ]);
    const genericBinder = readJson<BinderFile>(
      join(servedRoot, assetPathsFor(GENERIC_BODY_OWNER_ID).binder),
    );
    expect(genericBinder.tier).toBe("generic");
    expect([...genericBinder.sourceRecords].sort()).toEqual([
      GENERIC_BODY_OWNER_ID,
      "char.generic_principal",
      "char.generic_student",
      "char.generic_teacher",
    ]);
    // …and each crowd body claims exactly its own record: three bodies, three claimants, nothing shared.
    for (const id of ["char.generic_student_a", "char.generic_student_b", "char.generic_student_c"]) {
      const binder = readJson<BinderFile>(join(servedRoot, assetPathsFor(id).binder));
      expect(binder.tier, `${id} is a generic body`).toBe("generic");
      expect([...binder.sourceRecords], `${id} shares a body it was authored to own`).toEqual([id]);
    }
  });

  it("validates the served copy as an asset root, not only as bytes", () => {
    // CI runs the manifest validator against the served root; equality with the committed tree does
    // not say the served manifest parses, resolves and stays referentially clean.
    const result = runCli(VALIDATE_CLI, [servedPublicDir, "--json"]);
    expect(result.status, result.output).toBe(0);
    const verdict = JSON.parse(result.output) as {
      readonly skipped: boolean;
      readonly issues: readonly unknown[];
      readonly manifests: readonly string[];
      readonly entryCount: number;
    };
    expect(verdict.skipped, "the served root was invisible to the validator").toBe(false);
    // No errors and no warnings: the served root is a manifest root like any other, so a dangling
    // path or a namespace slip shows up here even after the byte comparison above passed.
    expect(verdict.issues).toEqual([]);
    // The validator walks from the root it is given, so this is the manifest's position under
    // publicDir — which is the url path it is served from, one more time the same four segments.
    expect(verdict.manifests).toEqual(["assets/characters/manifest.json"]);
    expect(verdict.entryCount).toBe(servedManifest().assets.length);
  });

  it("refuses a drifted served copy and names the file", () => {
    // Last test to touch the temp tree: this one breaks it on purpose, and nothing after it reads it.
    expect(runCli(SYNC_CLI, ["--to", servedRoot, "--fail-on-change"]).status, "a fresh sync is drift").toBe(0);

    const victim = join(servedRoot, "roger", "roger_body_base.glb");
    writeFileSync(victim, readFileSync(victim).subarray(0, 64));
    const drifted = runCli(SYNC_CLI, ["--to", servedRoot, "--fail-on-change"]);
    expect(drifted.status).toBe(1);
    expect(drifted.output).toContain("roger/roger_body_base.glb");

    rmSync(victim);
    const deleted = runCli(SYNC_CLI, ["--to", servedRoot, "--fail-on-change"]);
    expect(deleted.status, "a body the browser would 404 on has to fail the gate").toBe(1);
    expect(deleted.output).toContain("roger/roger_body_base.glb");
  });

  it("points its default destination at the app's publicDir", () => {
    // `pnpm assets:sync` passes no destination, so the tool's own default is what CI, the Dockerfile
    // and `pnpm build` serve. `--fail-on-change` writes nothing, so this only reads the verdict.
    const result = runCli(SYNC_CLI, ["--fail-on-change"]);
    expect(result.output, "the sync tool no longer names the publicDir as its destination").toContain(
      join("apps", "web", "public", "assets", "characters"),
    );
    // And that default directory is the one the url resolves to: publicDir + the base url, one rule.
    expect(SERVED_IN_REPO).toBe(join(PUBLIC_DIR, SERVED_BASE_URL.slice(1)));
    if (existsSync(SERVED_IN_REPO)) {
      // A served copy sitting in the working tree is either fresh or drift; there is no third option.
      expect(result.status, result.output).toBe(0);
    }
  });

  it("is wired into the scripts CI, the image build and the dev server all run", () => {
    const scripts = readJson<{ readonly scripts: Record<string, string> }>(
      join(REPO_ROOT, "package.json"),
    ).scripts;
    expect(scripts["assets:sync"]).toBe("pnpm --filter @rbr2/asset-manifest run serve");
    expect(scripts["assets:check"]).toBe("pnpm --filter @rbr2/asset-manifest run check-served");
    // Both the dev server and the image build go through these two lines, which is the point: nobody
    // has to remember the sync step (D-736 puts the step in this packet, not on whoever is serving).
    expect(scripts["dev"]).toContain("pnpm assets:sync &&");
    expect(scripts["build"]).toContain("pnpm assets:sync &&");

    const workflow = readFileSync(join(REPO_ROOT, ".github", "workflows", "ci.yml"), "utf8");
    expect(workflow).toContain("pnpm assets:sync");
    expect(workflow).toContain("pnpm assets:check");
    expect(workflow).toContain("pnpm assets:validate apps/web/public");
    // Syncing after the build would produce an image without characters in it. Compared on the step
    // line, not the phrase: the phrase appears in this workflow's own explanatory comments too.
    expect(workflow.indexOf("run: pnpm assets:sync")).toBeLessThan(workflow.indexOf("run: pnpm build"));

    const image = readFileSync(join(REPO_ROOT, "deploy", "docker", "Dockerfile"), "utf8");
    expect(image).toContain("RUN pnpm build");
  });
});



