#!/usr/bin/env node
// rbr2-charpipe — prefab → .glb + binder sidecar (CHRP-001).
//
// Usage:
//   rbr2-charpipe [--pack <dir>] [--schema-dir <dir>] [--out <dir>]
//                 [--only|--record <char.id>] [--json] [--check]
//
// Defaults anchor to the repo root rather than `process.cwd()`, the same way
// `tools/content-validate/src/cli.ts` does: `pnpm --filter @rbr2/charpipe start` runs
// from `tools/charpipe`, and a generator whose output location depends on where it was
// invoked from is a generator that cannot be gated.
//
// `--check` writes nothing: it rebuilds every asset in memory, hashes each file with
// sha256 and compares against the committed pair, reporting drift by record and both
// hashes. CHRP-002 replaced this loop's byte comparison with that hash comparison —
// same verdict, and it is what lets `char:check` name both hashes (`06:91`) and let a
// consumer check one sidecar instead of diffing two binaries. It is only cheap because
// clause 6 of `06_designer_converter.md:87-88` makes the builder deterministic.
//
// Validation runs through `validate.ts` (CHRP-002), which is the single place that
// decides whether a record may be built. `06:91`'s `file:path: message` per failure and
// the "one rejection, one error" rule are that module's contract, not this file's.
//
// Exit 0 when everything built (or matched), 1 on a validation or pack error, 2 when
// `--check` found drift — the three-way split `docs/ws2/06_designer_converter.md:90-91`
// fixes, so a gate can tell "the content is wrong" from "run the generator".
//
// Pack discovery: `packages/content/src/index.ts` declares the kind table, but
// `eslint.config.js` restricts `tools/*/src` to `@rbr2/shared` — the same reason
// content-validate reads its schemas off disk (CONTENT-001 note 1). So this walks the
// pack the way that tool's walker does, for "any array of objects carrying an `id`",
// and keeps the `char.` prefix. The `characters` envelope key is therefore never
// hard-coded here; a pack that renames its wrapper key stays readable.

import { existsSync, mkdirSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import process from 'node:process';
import {
  buildAsset,
  genericBaseKey,
  loadPrefabChecker,
  type AssetInput,
  type BuiltAsset,
  type CharacterRecord,
  type Issue,
  type Prefab,
} from './builder.ts';
import { buildBinder, checkBinderAgainstGltf, writeBinder } from './binder.ts';
import { emitGlb, readGlb } from './gltf.ts';
import { driftOf, formatDrift, type Drift } from './diff.ts';
import {
  checkBuiltAssetRules,
  checkEmittedFeatures,
  inspectRecord,
  resolveGenericBases,
  type Candidate,
} from './validate.ts';

const REPO_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../../..');
const DEFAULT_PACK = 'packages/content/json';
const DEFAULT_SCHEMA_DIR = 'packages/content/schemas';
/** Q4 (`docs/ws2/00_decisions.md`): `assets/characters/<name>/<name>_body_base.glb`. */
const DEFAULT_ASSET_ROOT = 'assets';
/** `06:429`'s naming: the file stem is the content id without its `char.` prefix. */
const CHAR_ID_PREFIX = 'char.';
export const GLB_SUFFIX = '_body_base.glb';
export const BINDER_SUFFIX = '_binder.json';

export interface Args {
  pack: string;
  schemaDir: string;
  out: string;
  only: string | null;
  json: boolean;
  check: boolean;
  help: boolean;
}

/** Flags that carry no value, so the argument after them is not swallowed. */
const BOOLEAN_FLAGS = new Set(['json', 'check', 'help', 'h']);

/**
 * The pack directory is the one positional argument — `--pack <dir>` is the same thing
 * spelled as a flag, and `parseArgs` prefers the flag when both appear.
 *
 * "Doesn't start with `--`" is not enough to find it: in `--out /tmp/x` the path also
 * does not start with a dash, and taking it as the pack silently repointed the input at
 * the output directory — which reads as "no char records found" rather than as an error.
 */
function firstPositional(argv: readonly string[]): string | undefined {
  for (let index = 0; index < argv.length; index += 1) {
    const arg = argv[index];
    if (arg === undefined) continue;
    if (arg.startsWith('-')) {
      const name = arg.replace(/^-+/, '');
      const inlineValue = arg.includes('=');
      if (!BOOLEAN_FLAGS.has(name) && !inlineValue) index += 1;
      continue;
    }
    return arg;
  }
  return undefined;
}

export function parseArgs(argv: readonly string[]): Args {
  const flag = (name: string, fallback: string): string => {
    const inline = argv.find((arg) => arg.startsWith(`--${name}=`));
    if (inline !== undefined) return inline.slice(name.length + 3);
    const index = argv.indexOf(`--${name}`);
    const value = index === -1 ? undefined : argv[index + 1];
    return typeof value === 'string' && !value.startsWith('--') ? value : fallback;
  };
  const positional = firstPositional(argv);
  // `--record` is the spelling `docs/ws2/06_designer_converter.md:42` documents for the
  // per-record filter; `--only` is the one `--help` and the tests have always shown. Both
  // mean the same thing, so the docs and the tool cannot drift apart.
  const only = flag('only', '') || flag('record', '');
  // The pack has two spellings — the bare positional this tool grew up with, and the
  // `--pack <dir>` that `--help` and the file header advertise. A documented flag that
  // silently does nothing is the worst failure an asset generator can have: `char:build
  // --pack <fixtures>` would quietly rebuild the *content* pack into `--out` and look
  // like it worked. The flag wins when both are given, because it is the explicit one.
  const pack = flag('pack', '') !== '' ? flag('pack', '') : (positional ?? DEFAULT_PACK);
  return {
    pack: resolve(REPO_ROOT, pack),
    schemaDir: resolve(REPO_ROOT, flag('schema-dir', DEFAULT_SCHEMA_DIR)),
    out: resolve(REPO_ROOT, flag('out', DEFAULT_ASSET_ROOT)),
    only: only === '' ? null : only.startsWith(CHAR_ID_PREFIX) ? only : `${CHAR_ID_PREFIX}${only}`,
    json: argv.includes('--json'),
    check: argv.includes('--check'),
    help: argv.includes('--help') || argv.includes('-h'),
  };
}

/** One record plus the file it came from, so an issue can be printed as `file:path`. */
export interface Discovered {
  file: string;
  record: CharacterRecord;
}

function collectJsonFiles(root: string): string[] {
  const out: string[] = [];
  const walk = (dir: string): void => {
    for (const entry of readdirSync(dir).sort()) {
      const path = join(dir, entry);
      if (statSync(path).isDirectory()) walk(path);
      else if (entry.endsWith('.json') && entry !== 'manifest.json') out.push(path);
    }
  };
  if (existsSync(root)) walk(root);
  return out;
}

/**
 * Pull the `char.*` records out of one parsed file, at any nesting depth.
 *
 * Mirrors content-validate's rule instead of `@rbr2/content`'s kind table: look for
 * arrays of objects carrying a string `id`. That keeps the envelope key out of this
 * package and keeps the two tools agreeing on what "a record" means.
 */
export function charRecordsIn(value: unknown, file: string, problems: string[]): CharacterRecord[] {
  const out: CharacterRecord[] = [];
  const seen = new Set<string>();
  const visit = (node: unknown): void => {
    if (Array.isArray(node)) {
      for (const item of node) {
        const id = typeof item === 'object' && item !== null ? (item as CharacterRecord).id : undefined;
        if (typeof id !== 'string' || !id.startsWith(CHAR_ID_PREFIX)) continue;
        if (seen.has(id)) {
          problems.push(`${file}: duplicate record id "${id}"`);
          continue;
        }
        seen.add(id);
        out.push(item as CharacterRecord);
      }
      for (const item of node) visit(item);
      return;
    }
    if (typeof node === 'object' && node !== null) {
      for (const child of Object.values(node as Record<string, unknown>)) visit(child);
    }
  };
  visit(value);
  return out;
}

/** Every `char.*` record under the pack root, in id order. */
export function readCharRecords(pack: string, problems: string[]): Discovered[] {
  const found: Discovered[] = [];
  for (const file of collectJsonFiles(pack)) {
    let parsed: unknown;
    try {
      parsed = JSON.parse(readFileSync(file, 'utf8')) as unknown;
    } catch (error) {
      // Unparseable is a problem, never a skip: otherwise a character vanishes from the
      // build and the run reports "nothing to do" about a file nobody can read.
      problems.push(`${file}: invalid JSON: ${error instanceof Error ? error.message : String(error)}`);
      continue;
    }
    for (const record of charRecordsIn(parsed, relative(pack, file), problems)) {
      found.push({ file: relative(pack, file), record });
    }
  }
  return found.sort((left, right) => left.record.id.localeCompare(right.record.id));
}

function fileBaseOf(assetId: string): string {
  return assetId.startsWith(CHAR_ID_PREFIX) ? assetId.slice(CHAR_ID_PREFIX.length) : assetId;
}

/** `<asset-root>/characters/<base>/<base>_body_base.glb` and its sidecar — Q4's shape. */
export function assetPaths(outRoot: string, assetId: string): { glb: string; binder: string } {
  const base = fileBaseOf(assetId);
  const dir = join(outRoot, 'characters', base);
  return { glb: join(dir, `${base}${GLB_SUFFIX}`), binder: join(dir, `${base}${BINDER_SUFFIX}`) };
}

export interface AssetOutput {
  assetId: string;
  glbPath: string;
  binderPath: string;
  glb: Uint8Array;
  binder: string;
  triangles: number;
  nodes: number;
}

/**
 * Build one record's files: hierarchy, glb bytes, sidecar.
 *
 * `--only` and the tests use this directly; `runCli` goes through `finishAsset`
 * because it has already folded the generic records together and knows the real
 * `sourceRecords` list.
 */
export function buildRecord(record: CharacterRecord, prefab: Prefab, outRoot: string): AssetOutput {
  return finishAsset(
    buildAsset({
      assetId: record.id,
      fileBase: fileBaseOf(record.id),
      sourceRecords: [record.id],
      prefab,
    }),
    outRoot,
  );
}

/** Frame an asset and prove the pair agrees with itself before it reaches disk. */
export function finishAsset(asset: BuiltAsset, outRoot: string): AssetOutput {
  const glb = emitGlb(asset);
  const sidecar = buildBinder(asset, glb);
  const paths = assetPaths(outRoot, asset.assetId);
  return {
    assetId: asset.assetId,
    glbPath: paths.glb,
    binderPath: paths.binder,
    glb,
    binder: writeBinder(sidecar),
    triangles: asset.triangles,
    nodes: asset.nodes.length,
  };
}

/**
 * Re-read the emitted container and hold the sidecar against it.
 *
 * The two files are one contract, and the failure this catches is the ordinary one:
 * someone regenerates half of it. `checkEmittedFeatures` applies the 0-textures /
 * 0-animations ban to the parsed container rather than to the in-memory document that
 * built it, so a `.glb` that grew a key by hand is refused here too.
 */
export function checkAssetPair(output: AssetOutput): Issue[] {
  const issues: Issue[] = [];
  const say = (message: string): void => {
    issues.push({ record: output.assetId, path: 'pair', message });
  };
  try {
    const parsed = readGlb(output.glb);
    issues.push(...checkEmittedFeatures(output.assetId, parsed.json));
    const sidecar = JSON.parse(output.binder) as Parameters<typeof checkBinderAgainstGltf>[0];
    for (const problem of checkBinderAgainstGltf(sidecar, parsed.json, output.glb)) say(problem);
  } catch (error) {
    say(`emitted container rejected: ${error instanceof Error ? error.message : String(error)}`);
  }
  return issues;
}

export interface RunReport {
  packRoot: string;
  schemaDir: string;
  outRoot: string;
  mode: 'build' | 'check';
  /** `char.*` records found, before `--only` filtering. */
  recordsFound: number;
  /** Records with no `prefab` block — not convertible yet, and not an error. */
  skipped: { id: string; file: string }[];
  /** Generic records folded into another record's body: `06:81`'s shared base. */
  shared: { id: string; into: string }[];
  built: { assetId: string; glbPath: string; bytes: number; triangles: number; nodes: number }[];
  /**
   * Files whose sha256 differs from what is committed (check) or that this run
   * rewrote (build). Each entry names its record and both hashes (`06:91`), which is
   * what the byte-level `changed: string[]` this replaces could not do.
   */
  drift: Drift[];
  /** Committed asset files no record produces any more. */
  stale: string[];
  issues: Issue[];
  /**
   * `06:81`'s shared-body notices: generic records that ship their own body. Reported,
   * built, and never fatal (CRWD-002 / **CR-5-5**).
   */
  warnings: Issue[];
  problems: string[];
}

function bytesOf(payload: Uint8Array | string): Buffer {
  return typeof payload === 'string' ? Buffer.from(payload, 'utf8') : Buffer.from(payload);
}

/** Every asset file under `<outRoot>/characters`, so a stale `.glb` can be named. */
function committedAssetFiles(outRoot: string): string[] {
  const root = join(outRoot, 'characters');
  if (!existsSync(root)) return [];
  const out: string[] = [];
  for (const entry of readdirSync(root).sort()) {
    const dir = join(root, entry);
    if (!statSync(dir).isDirectory()) continue;
    for (const file of readdirSync(dir).sort()) {
      if (file.endsWith(GLB_SUFFIX) || file.endsWith(BINDER_SUFFIX)) out.push(join(dir, file));
    }
  }
  return out;
}

/**
 * One whole run: read the pack, validate, build, then write or compare.
 *
 * Generic records are folded before anything is written. `06:81` states one shared
 * body for the generic tier, so once two records agree on `rig`, proportions and
 * slots, emitting a second byte-identical `.glb` for the second would double the
 * asset count and leave two sidecars to drift apart. The lowest content id owns the
 * file and every id in the group is listed in its sidecar's `sourceRecords` — which
 * is why that field is an array rather than a string.
 *
 * A record that fails validation does not stop the run: the CLI reports every bad
 * record in one pass, because a designer fixing a prefab should not have to rerun the
 * tool four times to learn about four mistakes.
 */
export function runCli(args: Args): RunReport {
  const problems: string[] = [];
  const issues: Issue[] = [];
  const report: RunReport = {
    packRoot: args.pack,
    schemaDir: args.schemaDir,
    outRoot: args.out,
    mode: args.check ? 'check' : 'build',
    recordsFound: 0,
    skipped: [],
    shared: [],
    built: [],
    drift: [],
    stale: [],
    issues,
    warnings: [],
    problems,
  };

  const { checker, problems: schemaProblems } = loadPrefabChecker(args.schemaDir);
  problems.push(...schemaProblems);

  const discovered = readCharRecords(args.pack, problems);
  report.recordsFound = discovered.length;
  const selected =
    args.only === null ? discovered : discovered.filter((entry) => entry.record.id === args.only);
  if (args.only !== null && selected.length === 0) {
    problems.push(`${args.pack}: no char record with id "${args.only}"`);
  }

  const candidates: Candidate[] = [];
  for (const entry of selected) {
    // One verdict per record: skipping is not an error, and an invalid record produces
    // its issues and stops there. Families 1-3 and 5 gate the build — geometry from a
    // prefab that failed them is not a shape worth measuring, and its budget numbers
    // would be noise on top of the real complaint.
    const verdict = inspectRecord(entry, checker, { requested: args.only !== null });
    if (verdict.kind === 'skip') {
      report.skipped.push({ id: entry.record.id, file: entry.file });
      continue;
    }
    if (verdict.kind === 'invalid') {
      issues.push(...verdict.issues);
      continue;
    }
    candidates.push({ record: entry.record, prefab: verdict.prefab });
  }

  // `06:81`'s one generic body is a pack-level rule, so it lives in `validate.ts`
  // rather than in this loop. Since CRWD-002 / **CR-5-5** a record whose rig, proportions
  // or slots diverge from the shared body is a *warning*, and it does get its own `.glb` —
  // the crowd is three authored student bodies now. The grouping below therefore sees more
  // than one generic key, and the warning is what keeps that extra asset un-spent quietly.
  const resolution = resolveGenericBases(candidates);
  issues.push(...resolution.issues);
  report.warnings.push(...resolution.warnings);

  const groups = new Map<string, Candidate[]>();
  for (const entry of resolution.buildable) {
    const key =
      entry.prefab.tier === 'generic' ? `generic|${genericBaseKey(entry.prefab)}` : `named|${entry.record.id}`;
    const bucket = groups.get(key);
    if (bucket === undefined) groups.set(key, [entry]);
    else bucket.push(entry);
  }

  const produced = new Set<string>();
  for (const [, group] of [...groups.entries()].sort(([left], [right]) => left.localeCompare(right))) {
    const [owner, ...rest] = group;
    if (owner === undefined) continue;
    for (const member of rest) report.shared.push({ id: member.record.id, into: owner.record.id });

    const input: AssetInput = {
      assetId: owner.record.id,
      fileBase: fileBaseOf(owner.record.id),
      sourceRecords: group.map((member) => member.record.id).sort((left, right) => left.localeCompare(right)),
      prefab: owner.prefab,
    };
    let output: AssetOutput;
    try {
      const asset = buildAsset(input);
      // Family 4 plus the closed node vocabulary: budgets are meaningless until the
      // hierarchy is assembled, so this is the earliest point they can be enforced.
      const built = checkBuiltAssetRules(asset);
      if (built.length > 0) {
        issues.push(...built);
        continue;
      }
      output = finishAsset(asset, args.out);
    } catch (error) {
      issues.push({
        record: owner.record.id,
        path: '',
        message: `build failed: ${error instanceof Error ? error.message : String(error)}`,
      });
      continue;
    }
    produced.add(output.glbPath);
    produced.add(output.binderPath);
    report.built.push({
      assetId: output.assetId,
      glbPath: output.glbPath,
      bytes: output.glb.length,
      triangles: output.triangles,
      nodes: output.nodes,
    });

    const pair = checkAssetPair(output);
    if (pair.length > 0) {
      issues.push(...pair);
      continue;
    }
    const files: readonly [string, Uint8Array | string][] = [
      [output.glbPath, output.glb],
      [output.binderPath, output.binder],
    ];
    for (const [path, payload] of files) {
      // sha256 rather than a byte compare: identical output is a hash equality, so the
      // check and the report can quote the same number (`06:91`).
      const drift = driftOf({ assetId: output.assetId, outRoot: args.out, path, payload });
      if (drift === null) continue;
      report.drift.push(drift);
      if (!args.check) {
        mkdirSync(dirname(path), { recursive: true });
        writeFileSync(path, bytesOf(payload));
      }
    }
  }

  // Only a full run may call a committed file stale: `--only` rebuilds one record, and
  // everything else on disk is legitimately untouched.
  if (args.only === null) {
    report.stale = committedAssetFiles(args.out)
      .filter((path) => !produced.has(path))
      .map((path) => relative(args.out, path));
    for (const path of report.stale) {
      // In build mode a committed file nobody produces is a pack problem to fix by hand;
      // in check mode it is drift the next build would remove, and drift carries its own
      // exit code (`06_designer_converter.md:90-91`).
      if (!args.check) problems.push(`${path}: committed asset no char record produces — delete it`);
    }
  }
  return report;
}

/**
 * `0` clean, `1` validation/budget/pack error, `2` `char:check` drift
 * (`docs/ws2/06_designer_converter.md:90-91`). Validation outranks drift on purpose: a
 * record that cannot be built at all is the harder failure, and a gate that sees `1`
 * should read the errors rather than reach for the generator.
 */
export function exitCodeOf(report: RunReport): number {
  if (report.issues.length + report.problems.length > 0) return 1;
  if (report.mode === 'check' && report.drift.length + report.stale.length > 0) return 2;
  return 0;
}

/**
 * How many things this report is complaining about. In check mode a drift *is* the
 * failure; in build mode writing the file is the success. `formatReport` counts from here
 * so its summary cannot disagree with the lines above it.
 */
function reportFailureCount(report: RunReport): number {
  const drift = report.mode === 'check' ? report.drift.length + report.stale.length : 0;
  return report.issues.length + report.problems.length + drift;
}

/** `record: path: message`, the same shape `content-validate` prints. */
export function formatReport(report: RunReport): string {
  const lines: string[] = [
    `charpipe ${report.mode} — pack ${report.packRoot}`,
    `  assets ${report.outRoot}`,
    `  ${String(report.recordsFound)} char record(s): ${String(report.built.length)} built, ` +
      `${String(report.skipped.length)} without a prefab, ${String(report.shared.length)} sharing a body`,
  ];
  for (const asset of report.built) {
    lines.push(
      `    ${asset.assetId} → ${relative(report.outRoot, asset.glbPath)} ` +
        `(${String(asset.bytes)} bytes, ${String(asset.triangles)} tris, ${String(asset.nodes)} nodes)`,
    );
  }
  for (const entry of report.shared) lines.push(`    ${entry.id} shares ${entry.into}'s body`);
  if (report.drift.length > 0) {
    // One line per drifted file: the file, the record, both hashes (`06:91`). In build
    // mode the same line reads as "written", because there the difference was real and
    // this run closed it.
    const verb = report.mode === 'check' ? 'DRIFT' : 'WRITTEN';
    for (const entry of report.drift) lines.push(`  ${verb} ${formatDrift(entry)}`);
  }
  if (report.stale.length > 0) lines.push(`  stale: ${report.stale.join(', ')}`);
  // Notices, not failures: `06:81`'s shared-body rule, demoted by CRWD-002 so the crowd can
  // ship three student bodies. Printed every run — the audit trail for spending a `.glb` of
  // the budget `06:386` sized for one generic body per zone.
  for (const warning of report.warnings) {
    lines.push(`  WARN ${warning.record}${warning.path === '' ? '' : `:${warning.path}`}: ${warning.message}`);
  }
  for (const issue of report.issues) {
    lines.push(`  ERROR ${issue.record}${issue.path === '' ? '' : `:${issue.path}`}: ${issue.message}`);
  }
  for (const problem of report.problems) lines.push(`  ERROR ${problem}`);
  const failed = reportFailureCount(report);
  const exit = exitCodeOf(report);
  lines.push(
    `  ${String(report.issues.length)} validation error(s), ${String(report.problems.length)} pack problem(s)` +
      (report.mode === 'check'
        ? `, ${String(report.drift.length)} file(s) drifted, ${String(report.stale.length)} stale`
        : '') +
      (report.warnings.length > 0 ? `, ${String(report.warnings.length)} warning(s)` : '') +
      (failed === 0 ? ' — OK' : ` — exit ${String(exit)}`),
  );
  return lines.join('\n');
}

/**
 * `--json`, shaped as `06:90` fixes it: exit 0 carries `{ built, skipped, triangles,
 * bytes }`. Those four are scalars, because a harness that has to reach into an array
 * to learn how much work happened is a harness that will get it wrong. The rest of the
 * human report rides along underneath them — per-asset detail, drift with both hashes,
 * issues, problems — since a machine reading a failure needs the messages as well, and
 * `06:90` prescribes those four keys, not an exclusive four.
 */
export interface JsonSummary {
  mode: 'build' | 'check';
  /** Assets written (build) or verified (check) — the count, not the list. */
  built: number;
  /** Records with no `prefab` yet, so `built: 0` is distinguishable from "empty pack". */
  skipped: number;
  triangles: number;
  bytes: number;
  nodes: number;
  recordsFound: number;
  exit: number;
  packRoot: string;
  schemaDir: string;
  outRoot: string;
  assets: RunReport['built'];
  shared: RunReport['shared'];
  skippedRecords: RunReport['skipped'];
  drift: Drift[];
  stale: string[];
  issues: Issue[];
  /** `06:81` shared-body notices — reported, built, never fatal (CRWD-002 / CR-5-5). */
  warnings: Issue[];
  problems: string[];
}

export function jsonSummary(report: RunReport): JsonSummary {
  const total = (pick: (asset: RunReport['built'][number]) => number): number =>
    report.built.reduce((sum, asset) => sum + pick(asset), 0);
  return {
    mode: report.mode,
    built: report.built.length,
    skipped: report.skipped.length,
    triangles: total((asset) => asset.triangles),
    bytes: total((asset) => asset.bytes),
    nodes: total((asset) => asset.nodes),
    recordsFound: report.recordsFound,
    exit: exitCodeOf(report),
    packRoot: report.packRoot,
    schemaDir: report.schemaDir,
    outRoot: report.outRoot,
    assets: report.built,
    shared: report.shared,
    skippedRecords: report.skipped,
    drift: report.drift,
    stale: report.stale,
    issues: report.issues,
    warnings: report.warnings,
    problems: report.problems,
  };
}

const invokedDirectly =
  process.argv[1] !== undefined && resolve(process.argv[1]) === fileURLToPath(import.meta.url);

if (invokedDirectly) {
  const args = parseArgs(process.argv.slice(2));
  if (args.help) {
    process.stdout.write(
      'usage: rbr2-charpipe [--pack <dir>] [--schema-dir <dir>] [--out <dir>]' +
        ' [--only|--record <char.id>] [--check] [--json]\n' +
        '  --check  rebuild in memory and compare with what is committed; write nothing\n' +
        '  --json   machine summary { built, skipped, triangles, bytes } plus detail\n' +
        '  exit 0 clean, 1 validation or pack error, 2 char:check drift\n',
    );
    process.exit(0);
  }
  const report = runCli(args);
  process.stdout.write(`${args.json ? JSON.stringify(jsonSummary(report), null, 2) : formatReport(report)}\n`);
  process.exit(exitCodeOf(report));
}
