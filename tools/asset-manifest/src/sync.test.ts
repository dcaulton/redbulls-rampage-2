import {
  linkSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  rmSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import process from "node:process";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  ASSET_ROOT_REL,
  ASSET_SUBTREE,
  committedAssetRoot,
  defaultRepoRoot,
  hardlinkFile,
  linkCommittedCharacterAssets,
  main,
  PUBLIC_DIR_REL,
  SERVED_ASSET_ROOT_REL,
  servedAssetRoot,
  syncCommittedCharacterAssets,
} from "./sync.ts";

/**
 * WRLD-005 — serving the committed character tree.
 *
 * The committed tree (`assets/characters/`) and the served tree
 * (`apps/web/public/assets/characters/`) have to be the same bytes at the same paths, because the
 * renderer fetches them by the path the manifest names. These tests hold the sync engine to that on
 * a fixture tree: same paths, same bytes, no symlinks, no leftovers, and a repeated run that changes
 * nothing. The committed tree itself is asserted against the served tree in
 * `test/character-assets-serve-consistency.test.ts`.
 */

const MANIFEST = JSON.stringify(
  {
    version: 1,
    // `path` is relative to the manifest, as `CHRP-003` committed it in `assets/characters/` — the
    // fixture stays honest to that, because the test of the served root is that a path the manifest
    // names still resolves next to it.
    assets: [{ id: "char.roger", path: "roger/roger_body_base.glb", kind: "character" }],
  },
  null,
  2,
);

const BINDER = JSON.stringify(
  { assetId: "char.roger", tier: "named", sourceRecords: ["char.roger"] },
  null,
  2,
);

const GLB = Buffer.concat([
  Buffer.from("glTF", "ascii"),
  Buffer.from(Uint32Array.of(2, 12, 20).buffer),
  Buffer.from("JASON\x00\x00\x00".slice(0, 4), "ascii"),
  Buffer.alloc(12, 0x20),
]);

let root = "";
let assetRoot = "";
let source = "";
let served = "";

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), "rbr2-asset-sync-"));
  assetRoot = join(root, ASSET_ROOT_REL);
  source = join(assetRoot, ASSET_SUBTREE);
  served = join(root, "public", "assets", ASSET_SUBTREE);
  mkdirSync(join(source, "roger"), { recursive: true });
  writeFileSync(join(source, "manifest.json"), `${MANIFEST}\n`);
  writeFileSync(join(source, "roger", "roger_binder.json"), `${BINDER}\n`);
  writeFileSync(join(source, "roger", "roger_body_base.glb"), GLB);
});

afterEach(() => {
  rmSync(root, { recursive: true, force: true });
});

/** Every path under `dir`, relative to it, sorted — symlinks included, so they cannot hide. */
function paths(dir: string): string[] {
  const found: string[] = [];
  const walk = (current: string): void => {
    for (const dirent of readdirSync(current, { withFileTypes: true })) {
      const target = join(current, dirent.name);
      found.push(dirent.isSymbolicLink() ? `${relativeTo(dir, target)} ->symlink` : relativeTo(dir, target));
      if (dirent.isDirectory()) walk(target);
    }
  };
  if (statSync(dir, { throwIfNoEntry: false })?.isDirectory()) walk(dir);
  return found.sort();
}

function relativeTo(rootDir: string, target: string): string {
  return target.slice(rootDir.length + 1).split(/[\\/]/).join("/");
}

function exists(path: string): boolean {
  return statSync(path, { throwIfNoEntry: false }) !== undefined;
}

describe("syncCommittedCharacterAssets", () => {
  it("mirrors the committed manifest, binder and binary at the same paths and the same bytes", () => {
    const report = syncCommittedCharacterAssets({ root: assetRoot, dest: served });

    expect(report.files).toEqual([
      "manifest.json",
      "roger/roger_binder.json",
      "roger/roger_body_base.glb",
    ]);
    expect(paths(served)).toEqual(paths(source));
    expect(readFileSync(join(served, "manifest.json"), "utf8")).toBe(`${MANIFEST}\n`);
    expect(readFileSync(join(served, "roger", "roger_body_base.glb"))).toEqual(GLB);
    expect(report.bytes).toBe(
      Buffer.byteLength(`${MANIFEST}\n`) + Buffer.byteLength(`${BINDER}\n`) + GLB.length,
    );
  });

  it("changes nothing on a second run, down to the modification times", () => {
    const first = syncCommittedCharacterAssets({ root: assetRoot, dest: served });
    const servedFiles = ["manifest.json", "roger/roger_binder.json"];
    const before = servedFiles.map((rel) => statSync(join(served, rel)).mtimeMs);

    const second = syncCommittedCharacterAssets({ root: assetRoot, dest: served });

    expect(second.files).toEqual(first.files);
    expect(second.pruned).toEqual([]);
    expect(servedFiles.map((rel) => statSync(join(served, rel)).mtimeMs)).toEqual(before);
  });

  it("prunes what the committed tree no longer has, so a stale manifest cannot keep being served", () => {
    syncCommittedCharacterAssets({ root: assetRoot, dest: served });
    mkdirSync(join(served, "char.retired"), { recursive: true });
    writeFileSync(join(served, "char.retired", "retired_binder.json"), "{}\n");

    const report = syncCommittedCharacterAssets({ root: assetRoot, dest: served });

    expect(report.pruned).toEqual(["char.retired/retired_binder.json"]);
    expect(paths(served)).toEqual(paths(source));
  });

  it("leaves a dependency or build directory it did not create alone", () => {
    syncCommittedCharacterAssets({ root: assetRoot, dest: served });
    mkdirSync(join(served, "node_modules", "left-over"), { recursive: true });
    writeFileSync(join(served, "node_modules", "left-over", "index.js"), "// not asset content\n");

    const report = syncCommittedCharacterAssets({ root: assetRoot, dest: served });

    expect(report.pruned).toEqual([]);
    expect(exists(join(served, "node_modules", "left-over", "index.js"))).toBe(true);
  });

  it("lays regular files, so the served tree stands on its own", () => {
    syncCommittedCharacterAssets({ root: assetRoot, dest: served });
    const servedGlb = join(served, "roger", "roger_body_base.glb");

    expect(statSync(servedGlb).nlink).toBe(1);
    expect(statSync(servedGlb).ino).not.toBe(
      statSync(join(source, "roger", "roger_body_base.glb")).ino,
    );
    expect(paths(served)).toEqual(paths(source));
  });

  it("refuses a source subtree that is not there rather than serving an empty tree", () => {
    rmSync(source, { recursive: true, force: true });

    expectSyncFailure(() => syncCommittedCharacterAssets({ root: assetRoot, dest: served }), /not found/);
    expect(exists(served)).toBe(false);
  });
});

describe("linkCommittedCharacterAssets", () => {
  it("serves the committed inode rather than a second copy of it", () => {
    linkCommittedCharacterAssets(root, served);
    const servedGlb = join(served, "roger", "roger_body_base.glb");

    expect(statSync(servedGlb).ino).toBe(
      statSync(join(source, "roger", "roger_body_base.glb")).ino,
    );
    expect(statSync(servedGlb).nlink).toBe(2);
    expect(paths(served)).toEqual(paths(source));
  });

  it("keeps the same inode on a second link and prunes nothing", () => {
    linkCommittedCharacterAssets(root, served);
    const inode = statSync(join(served, "manifest.json")).ino;

    const second = linkCommittedCharacterAssets(root, served);

    expect(second.pruned).toEqual([]);
    expect(statSync(join(served, "manifest.json")).ino).toBe(inode);
  });

  it("lays hard links, never symlinks", () => {
    linkCommittedCharacterAssets(root, served);

    expect(paths(served).filter((entry) => entry.includes("->symlink"))).toEqual([]);
    // A third name for the same bytes is what a hard link is; a symlink to a symlink is not this.
    linkSync(join(served, "manifest.json"), join(root, "third-name.json"));
    expect(readFileSync(join(root, "third-name.json"), "utf8")).toBe(`${MANIFEST}\n`);
  });

  it("fails instead of quietly copying when the hard link is impossible", () => {
    expect(() => hardlinkFile(join(source, "nope.glb"), join(served, "nope.glb"))).toThrow(
      /no hard link is available/,
    );
    expect(exists(join(served, "nope.glb"))).toBe(false);
  });
});

describe("main — the CLI shape the root scripts and CI call", () => {
  it("syncs a subtree and says what it laid", () => {
    const lines: string[] = [];

    const report = main([source, "--to", served], { write: (line) => lines.push(line) });

    expect(report?.files.length).toBe(3);
    expect(paths(served)).toEqual(paths(source));
    expect(lines.join("")).toMatch(/^asset sync: 3 file\(s\), \d+ byte\(s\) -> /);
  });

  it("treats --to's value as the destination, not as a second source root", () => {
    // The default source is the committed tree, so this is also the one test that runs the shipped
    // `assets:sync` verb end to end with no positional at all. A `--to` value that read as a source
    // root made this command mirror the (empty) destination into itself and serve nothing.
    const lines: string[] = [];

    const synced = main(["--to", served], { write: (line) => lines.push(line) });

    expect(synced?.dest).toBe(served);
    expect(paths(served)).toEqual(paths(join(committedAssetRoot(), ASSET_SUBTREE)));
    expect(lines.join("")).toContain(`-> ${served}`);

    const checked = main(["--to", served, "--fail-on-change"], { write: (line) => lines.push(line) });
    expect(checked?.drifted).toEqual([]);
  });

  it("--fail-on-change passes a served tree that already matches", () => {
    syncCommittedCharacterAssets({ root: assetRoot, dest: served });
    const lines: string[] = [];

    const report = main([source, "--to", served, "--fail-on-change"], {
      write: (line) => lines.push(line),
    });

    expect(report?.drifted).toEqual([]);
    expect(lines.join("")).toMatch(/^asset check: 3 file\(s\)/);
    expect(process.exitCode).toBeUndefined();
  });

  it("--fail-on-change is red when a served byte has been rewritten", () => {
    syncCommittedCharacterAssets({ root: assetRoot, dest: served });
    writeFileSync(join(served, "manifest.json"), '{ "version": 99, "assets": [] }\n');

    expectSyncFailure(
      () => main([source, "--to", served, "--fail-on-change"], { write: () => {} }),
      /do not match the committed tree/,
    );
  });

  it("--fail-on-change is red on a fresh clone, where nothing is served at all", () => {
    expectSyncFailure(
      () => main([source, "--to", served, "--fail-on-change"], { write: () => {} }),
      /manifest\.json/,
    );
  });
});

describe("the directory D-736 serves from", () => {
  it("is apps/web/public/assets/characters, under the shell's publicDir", () => {
    expect(PUBLIC_DIR_REL).toBe("apps/web/public");
    expect(SERVED_ASSET_ROOT_REL).toBe("apps/web/public/assets/characters");
    expect(servedAssetRoot("/repo")).toBe(join("/repo", "apps/web/public/assets/characters"));
  });

  it("resolves both roots from this module rather than the caller's cwd", () => {
    // The root scripts and CI call `node src/sync.ts` with no arguments from the repo root, and pnpm
    // may run it from the package directory. Everything has to hang off one root: the committed tree
    // the mirror reads and the publicDir it writes.
    const repo = defaultRepoRoot();

    expect(committedAssetRoot(repo)).toBe(join(repo, ASSET_ROOT_REL));
    expect(exists(join(committedAssetRoot(repo), ASSET_SUBTREE, "manifest.json"))).toBe(true);
    expect(servedAssetRoot(repo)).toBe(join(repo, SERVED_ASSET_ROOT_REL));
    expect(servedAssetRoot(repo).startsWith(join(repo, PUBLIC_DIR_REL))).toBe(true);
  });

  it("keeps the manifest next to the paths it names, which is what makes the URL addressable", () => {
    // The manifest's entries are relative to the manifest, so the served manifest has to be served
    // with its `characters/` siblings intact: `/assets/characters/roger/roger_body_base.glb` is what
    // `httpCharacterAssetSource({ baseUrl: "/assets/characters" })` asks the shell for.
    const servedHere = join(root, "public", "assets", ASSET_SUBTREE);

    syncCommittedCharacterAssets({ root: assetRoot, dest: servedHere });

    const manifest = JSON.parse(readFileSync(join(servedHere, "manifest.json"), "utf8")) as {
      assets: { path: string }[];
    };
    for (const entry of manifest.assets) {
      expect(exists(join(servedHere, entry.path))).toBe(true);
    }
  });
});

/**
 * Assert a gate failure and hand `process.exitCode` back: this module sets it to 1 on purpose, and a
 * test file must not carry that into the runner's own exit status.
 */
function expectSyncFailure(run: () => unknown, message: RegExp): void {
  const previous = process.exitCode;
  try {
    expect(run).toThrow(message);
    expect(process.exitCode).toBe(1);
  } finally {
    process.exitCode = previous;
  }
}


