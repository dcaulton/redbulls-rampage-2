/**
 * Deterministic serving of the committed character assets (WRLD-005).
 *
 * `assets/characters/` is the tree `CHRP-003` committed. `apps/web`'s Vite `publicDir` is what puts
 * bytes behind `/assets/characters/…`, and `packages/render-three`'s `httpCharacterAssetSource`
 * fetches them from there. Nothing connected the two: a fresh clone passed `assets:validate`, built
 * cleanly, and served 404s for every character body and binder.
 *
 * This module is the connection, and it is deliberately small:
 *   - it mirrors exactly one committed subtree, `assets/characters` by default, into a destination
 *     the web shell owns;
 *   - nothing is transformed, renamed, minified or generated — the manifest entry paths and binder
 *     paths `CHRP-003` fixed stay as committed, so `/assets/characters/<path>` is always addressable
 *     and the validator's relative-path arithmetic is identical on both roots;
 *   - files the source no longer has are pruned, so a stale manifest cannot keep being served next to
 *     a new one;
 *   - symlinks are never created, so the same command is correct on a developer box and in a
 *     container.
 *
 * Two verbs share the engine and differ only in inode type. `sync` lays regular files, for a host
 * whose filesystem may not support hard links. `link` lays hard links — one copy of the bytes per
 * filesystem, no second tree for a tool to drift against — and refuses to fake it: a link failure is
 * a thrown error, never a silent fallback to a copy. `--fail-on-change` lays nothing and exits
 * nonzero when the destination is not the source tree, which is the shape CI asserts.
 *
 * Like the validator CLI, this runs as a plain node script under `pnpm --filter` (node 24 strips the
 * types); the repo root is resolved from this module's location, not the caller's cwd, so the root
 * scripts work from anywhere.
 */
import {
  copyFileSync,
  existsSync,
  linkSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  rmdirSync,
  rmSync,
  statSync,
} from "node:fs";
import type { Dirent } from "node:fs";
import { dirname, join, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";

/** The committed subtree this tool mirrors, relative to the asset root. */
export const ASSET_SUBTREE = "characters";
/** The committed asset root, relative to the repo root — the directory holding `ASSET_SUBTREE`. */
export const ASSET_ROOT_REL = "assets";
/** The web shell's Vite `publicDir`, relative to the repo root (`apps/web/vite.config.ts:11`). */
export const PUBLIC_DIR_REL = "apps/web/public";
/**
 * Where the served copy lands, relative to the repo root — D-736's directory
 * (`docs/ws3/00_decisions.md:195-206`): `<publicDir>/assets/<ASSET_SUBTREE>`.
 *
 * The tool mirrors the *contents* of the committed `assets/characters` subtree into this directory,
 * so `assets/characters/manifest.json` becomes `apps/web/public/assets/characters/manifest.json`,
 * which the shell serves at `/assets/characters/manifest.json` — the base
 * `httpCharacterAssetSource({ baseUrl: "/assets/characters" })` fetches `char.roger`'s body from.
 * One segment wrong here means a green tool and a wall of 404s, which is why it is a named constant
 * an assertion can hold rather than a string inside `main()`.
 */
export const SERVED_ASSET_ROOT_REL = "apps/web/public/assets/characters";

/** The absolute committed asset root for a repo root — the default source when no path is given. */
export function committedAssetRoot(repoRoot: string = defaultRepoRoot()): string {
  return join(repoRoot, ASSET_ROOT_REL);
}

/** The absolute served root for a repo root — the default destination of both verbs and of `--to`. */
export function servedAssetRoot(repoRoot: string = defaultRepoRoot()): string {
  return join(repoRoot, SERVED_ASSET_ROOT_REL);
}

export interface AssetSyncOptions {
  /** The directory holding the subtree — `<repo>/assets` by default, a fixture root in tests. */
  root?: string;
  /** The subtree under `root` to mirror — `characters` by default, `"."` for an explicit source. */
  subtree?: string;
  /** Where the served copy goes. Required — there is no destination to guess at. */
  dest: string;
  /** Lay hard links instead of copies, and fail if that is impossible. Default false. */
  link?: boolean;
  /** Lay nothing; exit nonzero when the destination is not already the source tree. */
  check?: boolean;
}

export interface AssetSyncReport {
  /** Relative paths placed — or verified, under `check` — sorted. */
  files: string[];
  /** Bytes under the mirrored subtree, reported so a serving change is visible as a number. */
  bytes: number;
  /** Destination paths removed because the source no longer has them. */
  pruned: string[];
  /** Relative paths that differ from the source, or exist only at the destination (`check`). */
  drifted: string[];
  /** Absolute destination root. */
  dest: string;
}

interface AssetEntry {
  /** Path relative to the source root — also the path relative to the destination root. */
  relative: string;
  source: string;
  size: number;
}

/**
 * Destination segments that are dependency or build droppings rather than asset content, and so are
 * neither mirrored, pruned, nor reported as drift.
 */
const IGNORED_DEST_SEGMENTS = new Set(["node_modules", "dist", ".DS_Store"]);

/** Mirror the committed tree into the destination as regular files. */
export function syncCommittedCharacterAssets(options: AssetSyncOptions): AssetSyncReport {
  return runSync({ ...options, link: false });
}

/**
 * Serve the committed tree through hard links (the `assets:link` verb): same mirror semantics and
 * same report as `syncCommittedCharacterAssets`, only the inode type differs.
 */
export function linkCommittedCharacterAssets(
  repoRoot: string = defaultRepoRoot(),
  servedRoot: string = servedAssetRoot(repoRoot),
): AssetSyncReport {
  return runSync({ root: committedAssetRoot(repoRoot), dest: servedRoot, link: true });
}

/**
 * Hard-link one asset into place. Exported because the served-root test asserts the shape of the
 * refusal, and a caller linking a single file should not re-implement the reason string.
 */
export function hardlinkFile(source: string, target: string): void {
  try {
    linkSync(source, target);
  } catch (error) {
    const reason = error instanceof Error ? error.message : String(error);
    throw new Error(
      `no hard link is available for "${target}" (${reason}); ` +
        "this tool refuses to fall back to a copy, because two trees that can drift apart " +
        "silently are the failure this one exists to prevent",
    );
  }
}

function runSync(options: AssetSyncOptions): AssetSyncReport {
  const root = options.root ?? defaultRepoRoot();
  const sourceRoot = resolve(root, options.subtree ?? ASSET_SUBTREE);
  const destRoot = resolve(options.dest);
  if (!statSync(sourceRoot, { throwIfNoEntry: false })?.isDirectory()) {
    failSync(`source subtree "${relative(root, sourceRoot) || "."}" not found under "${root}"`);
  }

  const entries = walkAssetTree(sourceRoot);
  const wanted = new Set(entries.map((entry) => entry.relative));
  const files = entries.map((entry) => entry.relative).sort();
  const bytes = entries.reduce((total, entry) => total + entry.size, 0);

  if (options.check === true) {
    const drifted = findDrift(entries, destRoot, wanted);
    if (drifted.length > 0) {
      failSync(
        `${drifted.length} served file(s) under "${destRoot}" do not match the committed tree: ` +
          drifted.join(", "),
      );
    }
    return { files, bytes, pruned: [], drifted, dest: destRoot };
  }

  mkdirSync(destRoot, { recursive: true });
  for (const entry of entries) placeAsset(entry, join(destRoot, entry.relative), options.link === true);
  return { files, bytes, pruned: prune(destRoot, wanted), drifted: [], dest: destRoot };
}

/**
 * Put one asset at `target`. A destination that already holds these bytes keeps its inode: an
 * unchanged file is never rewritten, which is what lets a repeated run, a hard link and
 * `--fail-on-change` agree about what "already served" means.
 */
function placeAsset(entry: AssetEntry, target: string, link: boolean): void {
  if (sameFile(target, entry.source)) return;
  rmSync(target, { force: true });
  mkdirSync(dirname(target), { recursive: true });
  if (link) hardlinkFile(entry.source, target);
  else copyFileSync(entry.source, target);
}

/** Paths that differ from the source, are missing from the destination, or exist only there. */
function findDrift(
  entries: readonly AssetEntry[],
  destRoot: string,
  wanted: ReadonlySet<string>,
): string[] {
  const changed = entries
    .filter((entry) => !sameFile(join(destRoot, entry.relative), entry.source))
    .map((entry) => entry.relative);
  const extra = listDestFiles(destRoot).filter((rel) => !wanted.has(rel));
  return [...new Set([...changed, ...extra])].sort();
}

/** Mirror the source tree, sorted by relative path so a report never depends on readdir order. */
function walkAssetTree(sourceRoot: string): AssetEntry[] {
  const entries: AssetEntry[] = [];
  const walk = (dir: string): void => {
    for (const dirent of readdirSync(dir, { withFileTypes: true })) {
      const target = join(dir, dirent.name);
      if (dirent.isDirectory()) {
        walk(target);
        continue;
      }
      entries.push({
        relative: relativeTo(sourceRoot, target),
        source: target,
        size: statSync(target).size,
      });
    }
  };
  walk(sourceRoot);
  return entries.sort((a, b) => a.relative.localeCompare(b.relative));
}

/**
 * Drop destination files the source no longer has, then any directory that became empty. Ignored
 * segments are left alone: a stray `node_modules` is not asset content and not this tool's to delete.
 */
function prune(destRoot: string, wanted: ReadonlySet<string>): string[] {
  const stale = listDestFiles(destRoot).filter((rel) => !wanted.has(rel));
  for (const rel of stale) rmSync(join(destRoot, rel), { force: true });
  for (const rel of listDestDirs(destRoot).sort((a, b) => b.length - a.length)) {
    const dir = join(destRoot, rel);
    if (readdirSync(dir).length === 0) rmdirSync(dir);
  }
  return stale.sort();
}

function listDestFiles(destRoot: string): string[] {
  const found: string[] = [];
  walkDest(destRoot, (rel, dirent) => {
    if (!dirent.isDirectory()) found.push(rel);
  });
  return found.sort();
}

function listDestDirs(destRoot: string): string[] {
  const found: string[] = [];
  walkDest(destRoot, (rel, dirent) => {
    if (dirent.isDirectory()) found.push(rel);
  });
  return found;
}

function walkDest(destRoot: string, visit: (rel: string, dirent: Dirent) => void): void {
  if (!existsSync(destRoot)) return;
  const walk = (dir: string): void => {
    for (const dirent of readdirSync(dir, { withFileTypes: true })) {
      if (dirent.isDirectory() && IGNORED_DEST_SEGMENTS.has(dirent.name)) continue;
      const target = join(dir, dirent.name);
      visit(relativeTo(destRoot, target), dirent);
      if (dirent.isDirectory()) walk(target);
    }
  };
  walk(destRoot);
}

function relativeTo(root: string, target: string): string {
  return relative(root, target).split(/[\\/]/).join("/");
}

function sameFile(a: string, b: string): boolean {
  if (!existsSync(a) || !existsSync(b)) return false;
  try {
    return readFileSync(a).equals(readFileSync(b));
  } catch {
    return false;
  }
}

/**
 * The repo root, resolved from this module's location — three levels up from
 * `tools/asset-manifest/src/` — so the root scripts work from any cwd. Exported because the test
 * that holds the served-URL contract needs the same root the CLI defaults to, and a wrong segment
 * here is a green tool that syncs into a directory nobody serves.
 */
export function defaultRepoRoot(): string {
  return resolve(dirname(fileURLToPath(import.meta.url)), "../../..");
}

function failSync(message: string): never {
  process.exitCode = 1;
  throw new Error(`asset sync failed: ${message}`);
}

/**
 * CLI: `[sourceRoot] [--to <dest>] [--link] [--fail-on-change]`.
 *
 * A source root mirrors that directory itself, which is how a tool syncing one model out of its own
 * scratch tree would call this; omitted, it serves the committed `assets/characters` subtree. `--to`
 * resolves against the caller's cwd, which is the repo root for the root scripts.
 */
export function main(
  argv: readonly string[] = process.argv.slice(2),
  stream: { write(chunk: string): void } = process.stdout,
): AssetSyncReport | null {
  const positional = positionalArgs(argv);
  // `positional.length` does not narrow `positional[0]` under noUncheckedIndexedAccess, so the
  // root is bound once and narrowed here.
  const sourceArg = positional[0];
  const link = argv.includes("--link");
  const check = argv.includes("--fail-on-change");
  const options: AssetSyncOptions = {
    ...(sourceArg === undefined
      ? { root: committedAssetRoot() }
      : { root: resolve(sourceArg), subtree: "." }),
    dest: flagValue(argv, "--to") ?? servedAssetRoot(),
    link,
    check,
  };

  try {
    const report = runSync(options);
    const verb = check ? "check" : link ? "link" : "sync";
    const pruned = report.pruned.length === 0 ? "" : `, pruned ${report.pruned.length}`;
    stream.write(
      `asset ${verb}: ${report.files.length} file(s), ${report.bytes} byte(s)${pruned} -> ${report.dest}\n`,
    );
    return report;
  } catch (error) {
    stream.write(`${error instanceof Error ? error.message : String(error)}\n`);
    throw error;
  }
}

function flagValue(args: readonly string[], name: string): string | undefined {
  const index = args.indexOf(name);
  if (index >= 0 && args[index + 1] !== undefined) return args[index + 1];
  return args.find((arg) => arg.startsWith(`${name}=`))?.slice(name.length + 1);
}

/**
 * The positional arguments, with the value of a value-taking flag spoken for.
 *
 * `--to /tmp/serve` looks like two positionals to a `!startsWith("--")` filter, and the second one
 * then reads as the source root — which made `pnpm … sync.ts --to <dest>` try to mirror `<dest>` into
 * itself and serve nothing. The destination is the only flag that takes a value, so it is the only
 * one whose value has to be consumed here.
 */
function positionalArgs(args: readonly string[]): string[] {
  const found: string[] = [];
  for (let index = 0; index < args.length; index += 1) {
    const arg = args[index];
    if (arg === undefined) continue;
    if (arg.startsWith("--")) {
      if (arg === "--to") index += 1;
      continue;
    }
    found.push(arg);
  }
  return found;
}

if (process.argv[1] !== undefined && import.meta.url === `file://${resolve(process.argv[1])}`) {
  main();
}


