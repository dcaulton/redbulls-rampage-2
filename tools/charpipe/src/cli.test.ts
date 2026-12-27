/**
 * The CLI: pack discovery, argument handling, the build/check split, and the shape of
 * the report (`charpipe --help`, CHRP-001 acceptance 8/9).
 *
 * These run against a throwaway pack in a temp directory rather than
 * `packages/content/json`, because the interesting cases — a record with no prefab, a
 * prefab that fails validation, a committed `.glb` no record produces — are exactly what
 * the real pack must not contain.
 */

import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import {
  BINDER_SUFFIX,
  GLB_SUFFIX,
  assetPaths,
  charRecordsIn,
  checkAssetPair,
  exitCodeOf,
  finishAsset,
  formatReport,
  jsonSummary,
  parseArgs,
  readCharRecords,
  runCli,
  type Args,
  type RunReport,
} from './cli.ts';
import { buildAsset, type CharacterRecord, type Prefab } from './builder.ts';
import { formatDrift, hashOf } from './diff.ts';
import { readGlb, type GltfRoot } from './gltf.ts';
import {
  BAD_SOCKET_PREFAB,
  DUPLICATE_SLOT_PREFAB,
  GENERIC_PREFAB,
  GENERIC_TWIN_PREFAB,
  NAMED_PREFAB,
} from './fixtures.ts';

const repoRoot = resolve(dirname(fileURLToPath(import.meta.url)), '../../..');

function record(id: string, prefab: Prefab | null): CharacterRecord {
  return {
    id,
    kind: 'char',
    tier: prefab === null ? 'named' : String(prefab.tier),
    ...(prefab === null ? {} : { prefab: prefab as unknown }),
  };
}

function writePack(root: string, records: CharacterRecord[], indent: number = 2): string {
  const dir = join(root, 'characters');
  mkdirSync(dir, { recursive: true });
  // charpipe never reads the envelope key - it walks for arrays of objects carrying an
  // `id` - so this wrapper key is deliberately unlike the real pack's. `indent` is only
  // ever varied to prove the file's whitespace cannot reach the output bytes.
  const file = join(dir, 'roster.json');
  writeFileSync(file, `${JSON.stringify({ schema_version: 1, roster: { items: records } }, null, indent)}\n`);
  return file;
}

let root = '';

function args(overrides: Partial<Args>): Args {
  return {
    pack: join(root, 'pack'),
    schemaDir: resolve(repoRoot, 'packages/content/schemas'),
    out: join(root, 'assets'),
    only: null,
    json: false,
    check: false,
    help: false,
    ...overrides,
  };
}

let cleanRoot = '';

beforeAll(() => {
  root = mkdtempSync(join(tmpdir(), 'charpipe-cli-'));
  writePack(join(root, 'pack'), [
    record('char.fixture_named', NAMED_PREFAB),
    record('char.fixture_generic', GENERIC_PREFAB),
    record('char.fixture_generic_twin', GENERIC_TWIN_PREFAB),
    record('char.fixture_no_prefab', null),
    record('char.fixture_bad_socket', BAD_SOCKET_PREFAB),
    record('char.fixture_duplicate_slot', DUPLICATE_SLOT_PREFAB),
  ]);
  // A pack with nothing wrong in it. Check mode is about the files on disk, and its exit
  // code distinguishes drift (2) from invalid content (1) - which the deliberately broken
  // pack above can never demonstrate, because it always reports validation errors.
  cleanRoot = mkdtempSync(join(tmpdir(), 'charpipe-cli-clean-'));
  writePack(join(cleanRoot, 'pack'), [
    record('char.fixture_named', NAMED_PREFAB),
    record('char.fixture_generic', GENERIC_PREFAB),
  ]);
});

afterAll(() => {
  rmSync(root, { recursive: true, force: true });
  rmSync(cleanRoot, { recursive: true, force: true });
});

describe('parseArgs', () => {
  it('defaults to the content pack, its schema dir, and the agreed asset root', () => {
    const parsed = parseArgs([]);
    expect(parsed.pack).toBe(resolve(repoRoot, 'packages/content/json'));
    expect(parsed.schemaDir).toBe(resolve(repoRoot, 'packages/content/schemas'));
    expect(parsed.out).toBe(resolve(repoRoot, 'assets'));
    expect(parsed).toMatchObject({ only: null, json: false, check: false, help: false });
  });

  it('does not let a flag value be mistaken for the pack', () => {
    // Taking /tmp/x as the pack would read the output directory as input and report
    // \"no char records\" instead of the mistake that caused it.
    const parsed = parseArgs(['--out', '/tmp/x']);
    expect(parsed.out).toBe('/tmp/x');
    expect(parsed.pack).toBe(resolve(repoRoot, 'packages/content/json'));
  });

  it('takes the pack positionally, including after a boolean flag', () => {
    expect(parseArgs(['/tmp/pack']).pack).toBe('/tmp/pack');
    expect(parseArgs(['--check', '/tmp/pack']).pack).toBe('/tmp/pack');
    expect(parseArgs(['--json', '/tmp/pack']).pack).toBe('/tmp/pack');
  });

  it('honours --pack, the other spelling --help advertises', () => {
    // A documented flag that quietly did nothing is the worst shape this tool can have:
    // `char:build --pack <fixtures>` would rebuild the *content* pack into `--out`,
    // overwrite real assets, and still report success.
    expect(parseArgs(['--pack', '/tmp/p']).pack).toBe('/tmp/p');
    expect(parseArgs(['--pack=/tmp/p']).pack).toBe('/tmp/p');
    expect(parseArgs(['--pack', '/tmp/p', '--out', '/tmp/o']).out).toBe('/tmp/o');
    // The flag is the explicit spelling, so it outranks a leftover positional.
    expect(parseArgs(['/tmp/q', '--pack', '/tmp/p']).pack).toBe('/tmp/p');
  });

  it('accepts both flag spellings and normalises the char. prefix', () => {
    expect(parseArgs(['--only', 'roger']).only).toBe('char.roger');
    expect(parseArgs(['--only=char.roger']).only).toBe('char.roger');
    expect(parseArgs(['--out=/tmp/y']).out).toBe('/tmp/y');
    expect(parseArgs(['--help']).help).toBe(true);
    expect(parseArgs(['-h']).help).toBe(true);
    expect(parseArgs(['--check', '--json']).check).toBe(true);
    expect(parseArgs(['--check', '--json']).json).toBe(true);
  });

  it('accepts the documented --record spelling without stealing the pack', () => {
    // `06_designer_converter.md:42` documents `char:build --record <charId>`; the same
    // filter must not depend on which spelling the caller read first.
    expect(parseArgs(['--record', 'roger']).only).toBe('char.roger');
    expect(parseArgs(['--record=char.roger']).only).toBe('char.roger');
    expect(parseArgs(['--record', 'roger']).pack).toBe(resolve(repoRoot, 'packages/content/json'));
    // `--only` wins when both are given, because it is the one `--help` prints.
    expect(parseArgs(['--only', 'char.a', '--record', 'char.b']).only).toBe('char.a');
  });
});

describe('assetPaths', () => {
  it('follows the naming decision: the stem is the id without its kind prefix', () => {
    expect(assetPaths('/tmp/assets', 'char.roger')).toEqual({
      glb: '/tmp/assets/characters/roger/roger_body_base.glb',
      binder: '/tmp/assets/characters/roger/roger_binder.json',
    });
    expect(GLB_SUFFIX).toBe('_body_base.glb');
    expect(BINDER_SUFFIX).toBe('_binder.json');
  });
});

describe('pack discovery', () => {
  it('pulls char records out of any nesting and ignores other kinds', () => {
    const problems: string[] = [];
    const found = charRecordsIn(
      { items: [{ id: 'item.sword' }, { id: 'char.a' }, { nested: { things: [{ id: 'char.b' }] } }] },
      'roster.json',
      problems,
    );
    expect(found.map((entry) => entry.id)).toEqual(['char.a', 'char.b']);
    expect(problems).toEqual([]);
  });

  it('reports a duplicate id instead of building one asset twice', () => {
    const problems: string[] = [];
    const found = charRecordsIn({ items: [{ id: 'char.a' }, { id: 'char.a' }] }, 'roster.json', problems);
    expect(found).toHaveLength(1);
    expect(problems[0]).toMatch(/duplicate record id "char\.a"/);
  });

  it('reads the pack in id order, whatever the envelope key is', () => {
    const problems: string[] = [];
    const found = readCharRecords(join(root, 'pack'), problems);
    expect(found.map((entry) => entry.record.id)).toEqual([
      'char.fixture_bad_socket',
      'char.fixture_duplicate_slot',
      'char.fixture_generic',
      'char.fixture_generic_twin',
      'char.fixture_named',
      'char.fixture_no_prefab',
    ]);
    expect(found[0]?.file).toBe(join('characters', 'roster.json'));
    expect(problems).toEqual([]);
  });

  it('treats unparseable JSON as a problem, never as an empty pack', () => {
    mkdirSync(join(root, 'broken'), { recursive: true });
    writeFileSync(join(root, 'broken', 'roster.json'), '{ nope');
    const problems: string[] = [];
    expect(readCharRecords(join(root, 'broken'), problems)).toEqual([]);
    expect(problems[0]).toMatch(/invalid JSON/);
  });
});

describe('a full build run', () => {
  it('writes one pair per asset, in the agreed place, and reports nothing wrong', () => {
    const report = runCli(args({}));
    expect(report.mode).toBe('build');
    expect(report.recordsFound).toBe(6);
    expect(report.problems).toEqual([]);
    expect(report.built.map((asset) => asset.assetId)).toEqual([
      'char.fixture_generic',
      'char.fixture_named',
    ]);
    for (const asset of report.built) {
      expect(existsSync(asset.glbPath)).toBe(true);
      expect(existsSync(asset.glbPath.replace(GLB_SUFFIX, BINDER_SUFFIX))).toBe(true);
      const doc = readGlb(readFileSync(asset.glbPath).subarray(0)).json as unknown as GltfRoot;
      // The scene name is the file stem, which is the only place the asset's identity
      // appears inside a container that carries no ids of its own.
      expect(doc.scenes[0]?.name).toBe(asset.assetId.replace(/^char\./, ''));
    }
    // The two deliberately broken fixtures still hold the run's exit code at 1 (`--only`
    // and check-mode exit codes are asserted in their own tests below).
    expect(exitCodeOf(report)).toBe(1);
  });

  it('counts the records it skipped, shared, and refused without stopping', () => {
    const report = runCli(args({}));
    expect(report.skipped).toEqual([{ id: 'char.fixture_no_prefab', file: join('characters', 'roster.json') }]);
    // 06:81: one shared body for the generic tier, owned by the lowest id in the group.
    expect(report.shared).toEqual([{ id: 'char.fixture_generic_twin', into: 'char.fixture_generic' }]);
    const records = report.issues.map((issue) => issue.record).sort((left, right) => left.localeCompare(right));
    // One defect per fixture record, and exactly one message per defect — CHRP-002's
    // "each rejection yields exactly one error". Asserted as a list rather than a length
    // so a rule that starts cascading shows up by name instead of as a count that quietly
    // grew. (The same contract over the on-disk fixtures is swept below.)
    expect(records).toEqual(['char.fixture_bad_socket', 'char.fixture_duplicate_slot']);
    for (const blamed of records) {
      expect(report.issues.filter((issue) => issue.record === blamed)).toHaveLength(1);
    }
  });

  it('names the socket a record attached to and the slot name it duplicated', () => {
    const report = runCli(args({}));
    // `path` and `message` are separate fields precisely so a report can print
    // `record: path: message` without a parser. Asserting on the fields keeps this honest
    // about which half carries the offending value: ajv's own sentence is anonymous, so the
    // converter appends it, and the slot name is the only duplicate that can be named,
    // because a glTF table keys by name.
    const socket = report.issues.find((issue) => issue.record === 'char.fixture_bad_socket');
    expect(socket).toMatchObject({ path: 'attachments[0].socket', message: /got "side"$/ });
    const slot = report.issues.find((issue) => issue.record === 'char.fixture_duplicate_slot');
    expect(slot).toMatchObject({ path: 'slots', message: 'slot "skin" is declared more than once' });
  });

  it('lists both generic ids in the shared sidecar, which is why that field is an array', () => {
    const sidecar = JSON.parse(
      readFileSync(assetPaths(join(root, 'assets'), 'char.fixture_generic').binder, 'utf8'),
    ) as { sourceRecords: string[]; tier: string };
    expect(sidecar.tier).toBe('generic');
    expect(sidecar.sourceRecords).toEqual(['char.fixture_generic', 'char.fixture_generic_twin']);
  });

  it('is byte-for-byte stable: a second run finds nothing to rewrite', () => {
    runCli(args({}));
    const again = runCli(args({}));
    // Determinism is about the files. The run still exits 1, because two of these six
    // fixtures are deliberately invalid and that is reported every time.
    expect(again.drift).toEqual([]);
    expect(again.stale).toEqual([]);
    expect(again.built).toHaveLength(2);
  });

  it('reports nothing as stale while only one record was rebuilt', () => {
    runCli(args({}));
    const only = runCli(args({ only: 'char.fixture_named' }));
    expect(only.built.map((asset) => asset.assetId)).toEqual(['char.fixture_named']);
    expect(only.recordsFound).toBe(6);
    expect(only.stale).toEqual([]);
    expect(only.drift).toEqual([]);
  });

  it('says so when --only names a record the pack does not have', () => {
    const report = runCli(args({ only: 'char.ghost' }));
    expect(report.problems).toEqual([`${join(root, 'pack')}: no char record with id "char.ghost"`]);
    expect(exitCodeOf(report)).toBe(1);
  });

  it('gives one error when --only names a record that has no prefab', () => {
    // A pack may hold a character before anyone has authored its body, so the ordinary
    // scan *skips* it (asserted above). A caller who named it asked about it specifically,
    // and "0 built, 0 errors" is not an answer. One error, and it says what is missing.
    const report = runCli(args({ only: 'char.fixture_no_prefab' }));
    expect(report.skipped).toEqual([]);
    expect(report.issues).toHaveLength(1);
    expect(report.issues[0]).toMatchObject({ record: 'char.fixture_no_prefab', path: 'prefab' });
    expect(report.issues[0]?.message).toMatch(/no prefab block/);
    expect(report.problems).toEqual([]);
    expect(exitCodeOf(report)).toBe(1);
  });

  it('does not let a prefab that is present but not an object through as a skip', () => {
    // The `--only` rule above is about *absence*. A `prefab: "roger body"` is a typo that
    // has to be named, whether or not anyone asked for the record by name.
    const soloRoot = mkdtempSync(join(tmpdir(), 'charpipe-prefab-string-'));
    writePack(join(soloRoot, 'pack'), [
      record('char.fixture_prefab_is_a_string', 'roger body' as unknown as Prefab),
    ]);
    const report = runCli(args({ pack: join(soloRoot, 'pack'), out: join(soloRoot, 'assets') }));
    expect(report.skipped).toEqual([]);
    expect(report.issues.map((issue) => [issue.path, issue.message])).toEqual([
      ['prefab', 'must be an object, got a string'],
    ]);
    expect(exitCodeOf(report)).toBe(1);
    rmSync(soloRoot, { recursive: true, force: true });
  });
});

describe('check mode', () => {
  // Its own asset root *and* the clean pack: drift and staleness are about what is on
  // disk, and drift carries an exit code of its own that a pack full of validation errors
  // would mask. Both are functions: the describe body runs during collection, before
  // `beforeAll` has made the temp directory.
  const outRoot = (): string => join(cleanRoot, 'check-assets');
  const pack = (): string => join(cleanRoot, 'pack');
  const build = (): RunReport => runCli(args({ pack: pack(), out: outRoot() }));
  const check = (overrides: Partial<Args> = {}): Args =>
    args({ pack: pack(), out: outRoot(), check: true, ...overrides });
  /** Which files the run says moved, relative to `--out`, sorted. */
  const drifted = (report: RunReport): string[] =>
    report.drift.map((entry) => entry.file).sort((left, right) => left.localeCompare(right));

  function committed(assetId: string): string {
    return assetPaths(outRoot(), assetId).glb;
  }

  function ghost(dir: string): string {
    return join(dir, 'characters', 'retired');
  }
  function plantGhostAsset(): void {
    const ghostDir = ghost(outRoot());
    mkdirSync(ghostDir, { recursive: true });
    writeFileSync(join(ghostDir, 'retired_body_base.glb'), 'stale');
    writeFileSync(join(ghostDir, 'retired_binder.json'), '{}\n');
  }
  function removeGhostAsset(): void {
    rmSync(ghost(outRoot()), { recursive: true, force: true });
  }
  const ghostFiles = [
    join('characters', 'retired', 'retired_binder.json'),
    join('characters', 'retired', 'retired_body_base.glb'),
  ];

  it('reports no drift against files the same tool just wrote', () => {
    build();
    const report = runCli(check());
    expect(report.mode).toBe('check');
    expect(drifted(report)).toEqual([]);
    expect(report.stale).toEqual([]);
    expect(report.issues).toEqual([]);
    expect(exitCodeOf(report)).toBe(0);
  });

  it('fails on a hand-edited glb and writes nothing back', () => {
    build();
    const glbPath = committed('char.fixture_named');
    const tampered = Buffer.concat([readFileSync(glbPath), Buffer.from([0x00])]);
    writeFileSync(glbPath, tampered);
    const report = runCli(check());
    expect(drifted(report)).toEqual([join('characters', 'fixture_named', 'fixture_named_body_base.glb')]);
    // `06_designer_converter.md:90-91`: drift is exit 2, so a gate can tell "run the
    // generator" from "the content is invalid" (1) without parsing the message.
    expect(exitCodeOf(report)).toBe(2);
    // Check mode reports; it never repairs. Overwriting here would hide the edit that
    // the run was supposed to catch.
    expect(readFileSync(glbPath)).toEqual(tampered);
    writeFileSync(glbPath, tampered.subarray(0, tampered.length - 1));
  });

  it('names the record and both hashes for a drifted file', () => {
    build();
    const glbPath = committed('char.fixture_named');
    const clean = new Uint8Array(readFileSync(glbPath));
    // A byte-level tamper the framing still tolerates, so the only thing that can catch it
    // is the hash — which is exactly the failure `06:91` wants reported by number.
    const tampered = Buffer.concat([clean, Buffer.from([0x00])]);
    writeFileSync(glbPath, tampered);
    const drift = runCli(check()).drift;
    writeFileSync(glbPath, clean);
    // One entry, and it carries the four things a gate needs: which record, which file,
    // what is committed, and what this run rebuilt (`06:91`).
    expect(drift).toHaveLength(1);
    expect(drift[0]).toMatchObject({
      assetId: 'char.fixture_named',
      file: join('characters', 'fixture_named', 'fixture_named_body_base.glb'),
      committed: hashOf(new Uint8Array(tampered)),
      rebuilt: hashOf(clean),
    });
  });

  it('spells a file that is simply missing as missing', () => {
    build();
    const glbPath = committed('char.fixture_named');
    rmSync(glbPath);
    const drift = runCli(check()).drift;
    expect(drift).toHaveLength(1);
    // "There is no file here" and "there is a file of zeroes here" are different things to
    // find, so a null hash must never print as a hash.
    expect(drift[0]?.committed).toBeNull();
    expect(formatDrift(drift[0]!)).toContain('<missing>');
    expect(exitCodeOf(runCli(check()))).toBe(2);
    build();
  });

  it('names a committed asset no record produces any more', () => {
    build();
    plantGhostAsset();
    const report = runCli(check());
    expect(report.stale.sort()).toEqual(ghostFiles);
    // In check mode this is drift the next build would clear, not a pack error — which is
    // why it exits 2 rather than 1.
    expect(report.problems).toEqual([]);
    expect(exitCodeOf(report)).toBe(2);
    removeGhostAsset();
  });

  it('calls that same file a pack problem in a build run, which cannot delete it', () => {
    build();
    plantGhostAsset();
    const report = runCli(args({ pack: pack(), out: outRoot() }));
    expect(report.problems.join('\n')).toMatch(/retired_body_base\.glb: committed asset no char record produces/);
    expect(exitCodeOf(report)).toBe(1);
    removeGhostAsset();
  });

  it('does not call untouched files stale for a single-record run', () => {
    build();
    const report = runCli(check({ only: 'char.fixture_named' }));
    expect(report.stale).toEqual([]);
    expect(drifted(report)).toEqual([]);
    expect(exitCodeOf(report)).toBe(0);
  });

  it('reports the single-record run that a hand-edited file spoiled', () => {
    build();
    writeFileSync(committed('char.fixture_generic'), 'nonsense');
    const report = runCli(check({ only: 'char.fixture_generic' }));
    expect(exitCodeOf(report)).toBe(2);
    expect(drifted(report)).toEqual([
      join('characters', 'fixture_generic', 'fixture_generic_body_base.glb'),
    ]);
    build();
  });
});

describe('the emitted pair, straight off the CLI', () => {
  it('survives its own re-read: container, feature ban, and sidecar agreement', () => {
    runCli(args({}));
    for (const assetId of ['char.fixture_named', 'char.fixture_generic']) {
      const paths = assetPaths(join(root, 'assets'), assetId);
      const glb = new Uint8Array(readFileSync(paths.glb));
      const doc = readGlb(glb).json as unknown as GltfRoot;
      expect(doc.scenes[0]?.name).toBe(assetId.replace(/^char\./, ''));
      const output = finishAsset(
        buildAsset({
          assetId,
          fileBase: assetId.replace(/^char\./, ''),
          sourceRecords: [assetId],
          prefab: assetId === 'char.fixture_named' ? NAMED_PREFAB : GENERIC_PREFAB,
        }),
        join(root, 'assets'),
      );
      expect(output.glb).toEqual(glb);
      expect(checkAssetPair(output)).toEqual([]);
    }
  });

  it('reports a pair whose sidecar no longer matches its glb', () => {
    const output = finishAsset(
      buildAsset({
        assetId: 'char.fixture_named',
        fileBase: 'fixture_named',
        sourceRecords: ['char.fixture_named'],
        prefab: NAMED_PREFAB,
      }),
      join(root, 'assets'),
    );
    // Flip a byte inside the BIN chunk: the framing stays readable, so what the check
    // catches is exactly what it exists for - the sidecar no longer describes these bytes.
    const corrupt = new Uint8Array(output.glb);
    const last = corrupt.length - 1;
    corrupt[last] = (corrupt[last] ?? 0) ^ 0xff;
    const issues = checkAssetPair({ ...output, glb: corrupt });
    expect(issues).toHaveLength(1);
    expect(issues[0]).toMatchObject({ record: 'char.fixture_named', path: 'pair' });
    expect(issues[0]?.message).toMatch(/is not the hash of these glb bytes/);
  });
});

describe('formatReport', () => {
  it('prints the ids, the paths, the shared bodies and every error', () => {
    const report = runCli(args({}));
    const text = formatReport(report);
    expect(text).toContain(`charpipe build — pack ${join(root, 'pack')}`);
    expect(text).toContain('6 char record(s): 2 built, 1 without a prefab, 1 sharing a body');
    expect(text).toContain('char.fixture_named → characters/fixture_named/fixture_named_body_base.glb');
    expect(text).toContain("char.fixture_generic_twin shares char.fixture_generic's body");
    expect(text).toMatch(/ERROR char\.fixture_bad_socket:attachments\[0]\.socket: .*got "side"/);
    expect(text).toMatch(/ERROR char\.fixture_duplicate_slot:slots: slot "skin" is declared more than once/);
    expect(text).toMatch(/\d+ validation error\(s\), 0 pack problem\(s\)/);
    expect(text).not.toContain('— OK');
    // One line per complaint. The summary line is a count, and a designer who counts the
    // `ERROR` lines above it has to arrive at the same number — otherwise the count is
    // decorative and the only reliable reading of a report is a grep.
    const errorLines = text.split('\n').filter((line) => line.trimStart().startsWith('ERROR '));
    expect(errorLines).toHaveLength(report.issues.length + report.problems.length);
  });

  it('marks a check run with drift as DRIFT rather than written', () => {
    runCli(args({ out: join(root, 'drift-assets') }));
    const glbPath = assetPaths(join(root, 'drift-assets'), 'char.fixture_named').glb;
    writeFileSync(glbPath, 'hand edited');
    const report = runCli(args({ out: join(root, 'drift-assets'), check: true }));
    // The line has to carry the file, the record, and both numbers (`06:91`) — a gate reads
    // the two hashes to decide whether the tree is behind the generator or ahead of it.
    expect(formatReport(report)).toMatch(
      /DRIFT characters\/fixture_named\/fixture_named_body_base\.glb — char\.fixture_named: committed [0-9a-f]{64} rebuilt [0-9a-f]{64}/,
    );
  });

  it('counts drift in the summary only for a check run', () => {
    // The clean pack, because a run that also has validation errors exits 1 whatever the
    // drift says, and this is about the drift half of the summary.
    const pack = join(cleanRoot, 'pack');
    const clean = join(root, 'summary-assets');
    runCli(args({ pack, out: clean }));
    writeFileSync(assetPaths(clean, 'char.fixture_named').glb, 'hand edited');
    const check = runCli(args({ pack, out: clean, check: true }));
    expect(formatReport(check)).toMatch(/1 file\(s\) drifted, 0 stale — exit 2/);
    // The same difference in build mode is the run doing its job, so it is not a failure.
    const built = runCli(args({ pack, out: clean }));
    expect(built.drift).not.toEqual([]);
    expect(formatReport(built)).toMatch(/WRITTEN characters\/fixture_named\//);
    expect(formatReport(built)).not.toMatch(/drifted/);
    expect(exitCodeOf(built)).toBe(0);
  });

  it('keeps the json report loadable for scripts', () => {
    const report = runCli(args({}));
    expect(Object.keys(JSON.parse(JSON.stringify(report)) as Record<string, unknown>).sort()).toEqual([
      'built',
      'drift',
      'issues',
      'mode',
      'outRoot',
      'packRoot',
      'problems',
      'recordsFound',
      'schemaDir',
      'shared',
      'skipped',
      'stale',
      // CRWD-002: the divergent-generic-body line moved from `issues` to here, so a script reading the
      // report still gets one array per severity rather than one array meaning two things.
      'warnings',
    ]);
  });

  it('reduces that report to the four scalars `06:90` fixes for `--json`', () => {
    const summary = jsonSummary(runCli(args({})));
    expect(summary).toMatchObject({
      mode: 'build',
      built: 2,
      skipped: 1,
      exit: 1,
      recordsFound: 6,
    });
    // Scalars, because a harness that has to walk an array to learn how much work happened
    // is a harness that will get it wrong. `built: 0` and "every record was skipped" are
    // different results, and the two numbers say which one happened.
    for (const key of ['triangles', 'bytes', 'nodes'] as const) {
      expect(summary[key]).toBeTypeOf('number');
      expect(summary[key]).toBeGreaterThan(0);
    }
    // And the detail a failure needs: per-asset numbers, drift with both hashes, messages.
    expect(summary.assets).toHaveLength(2);
    expect(summary.skippedRecords).toEqual([{ id: 'char.fixture_no_prefab', file: join('characters', 'roster.json') }]);
    expect(summary.issues).toEqual(expect.arrayContaining([expect.objectContaining({ record: 'char.fixture_bad_socket' })]));
    expect(summary.problems).toEqual([]);
    expect(summary.stale).toEqual([]);
  });
});

/** Every generated file under `dir`, relative to it, sorted. */
function generated(dir: string): string[] {
  if (!existsSync(dir)) return [];
  return readdirSync(dir, { withFileTypes: true })
    .flatMap((entry) =>
      entry.isDirectory()
        ? generated(join(dir, entry.name)).map((file) => join(entry.name, file))
        : [entry.name],
    )
    .sort((left, right) => left.localeCompare(right));
}

/**
 * The same records with the authoring order turned inside out: the file's records reversed,
 * and inside every prefab each list reversed and each object's keys re-inserted backwards.
 * `06_designer_converter.md:88` forbids anything that "changes between two runs of the same
 * inputs", and the usual way to pass that by accident is a builder that emits in the order it
 * happened to read things — which stays green until a designer drags one slot to the top of a
 * list and the node indices of every other character on the team move with it.
 */
function authoringOrderReversed(records: CharacterRecord[]): CharacterRecord[] {
  const flipped = (value: unknown): unknown => {
    if (Array.isArray(value)) return [...value].reverse();
    if (value !== null && typeof value === 'object') {
      return Object.fromEntries(Object.entries(value as Record<string, unknown>).reverse());
    }
    return value;
  };
  return [...records].reverse().map((rec) => {
    const raw = rec as unknown as Record<string, unknown>;
    return { ...raw, prefab: flipped(raw.prefab as Prefab) as Prefab } as unknown as CharacterRecord;
  });
}

describe('byte-for-byte determinism', () => {
  /** The two routes `06:142-196` defines, including the pair that shares one body. */
  const routes = (): CharacterRecord[] => [
    record('char.fixture_named', NAMED_PREFAB),
    record('char.fixture_generic', GENERIC_PREFAB),
    record('char.fixture_generic_twin', GENERIC_TWIN_PREFAB),
  ];

  // Both builds of a pair have to survive until the comparison is over, so they are removed
  // once the describe block is, not once one test is.
  const tempBases: string[] = [];

  afterAll(() => {
    for (const dir of tempBases.splice(0)) rmSync(dir, { recursive: true, force: true });
  });

  function buildPack(
    records: CharacterRecord[],
    tag: string,
    indent: number = 2,
  ): { pack: string; out: string; roster: string } {
    const base = mkdtempSync(join(tmpdir(), `charpipe-determinism-${tag}-`));
    tempBases.push(base);
    const pack = join(base, 'pack');
    const roster = writePack(join(pack, 'characters'), records, indent);
    const out = join(base, 'assets');
    const report = runCli(args({ pack, out }));
    // The pack has to be clean, or "identical" is comparing two failures.
    expect(report.issues).toEqual([]);
    expect(report.problems).toEqual([]);
    expect(exitCodeOf(report)).toBe(0);
    return { pack, out, roster };
  }

  function bytesOf(root: { pack: string; out: string }, file: string): Buffer {
    const bytes = readFileSync(join(root.out, file));
    // And no produced file may name the directory it happened to be written into: two build
    // roots, or two checkouts on two machines, must not disagree over a string.
    expect(bytes.includes(root.out)).toBe(false);
    expect(bytes.includes(root.pack)).toBe(false);
    return bytes;
  }

  function expectSameBytes(first: { pack: string; out: string }, second: { pack: string; out: string }): void {
    expect(generated(second.out)).toEqual(generated(first.out));
    expect(generated(first.out).length).toBeGreaterThan(0);
    for (const file of generated(first.out)) {
      // Byte-for-byte, not "the same shape": a name-keyed summary can hide a reordered
      // `nodes`, `skins`, `attachments` or `extensionsUsed` that a loader will feel.
      expect(bytesOf(second, file)).toEqual(bytesOf(first, file));
    }
  }

  it('writes the same bytes into an output directory it has never seen', () => {
    expectSameBytes(buildPack(routes(), 'first'), buildPack(routes(), 'second'));
  });

  it('does not let the order a designer authored things reach the bytes', () => {
    expectSameBytes(buildPack(routes(), 'authored'), buildPack(authoringOrderReversed(routes()), 'scrambled'));
  });

  it('is unmoved by the whitespace of the file the record was read from', () => {
    // `CHRP-002.md:49` asks for this case by name, and it is the one a designer can introduce
    // by saving: a formatter rewrites the JSON, the bytes on disk change, and every committed
    // `.glb` would otherwise read as drifted.
    const indented = buildPack(routes(), 'indented');
    const compact = buildPack(routes(), 'compact', 0);
    // The two inputs really are different bytes, or the comparison proves nothing.
    expect(readFileSync(compact.roster)).not.toEqual(readFileSync(indented.roster));
    expectSameBytes(indented, compact);
  });
});

describe('the on-disk rejection and skip fixtures', () => {
  // The fixtures are a packet deliverable, and a fixture nothing runs is a fixture that
  // quietly stops meaning what its directory name claims. Each is swept through the same
  // entry point a designer uses, so a pack that stops being rejected fails the suite.
  const fixtureDir = join(dirname(fileURLToPath(import.meta.url)), '..', 'fixtures');
  const packsIn = (group: string): string[] =>
    readdirSync(join(fixtureDir, group), { withFileTypes: true })
      .filter((entry) => entry.isDirectory())
      .map((entry) => join(fixtureDir, group, entry.name))
      .sort((left, right) => left.localeCompare(right));

  /**
   * A fixture pack through the same entry point a designer uses, into an output directory of
   * its own. The temp tree is registered here and removed in `afterEach` — which runs after
   * the test body has already read it — so "this pack wrote nothing" stays checkable without
   * one leftover directory per fixture.
   */
  const tempTrees: string[] = [];
  function runPack(pack: string, only: string | null = null): { report: RunReport; out: string } {
    const base = mkdtempSync(join(tmpdir(), 'charpipe-fixture-'));
    tempTrees.push(base);
    const out = join(base, 'assets');
    return { report: runCli(args({ pack, out, only })), out };
  }

  afterEach(() => {
    for (const dir of tempTrees.splice(0)) rmSync(dir, { recursive: true, force: true });
  });

  it('has enough fixtures to be worth sweeping', () => {
    expect(packsIn('failing').length).toBeGreaterThanOrEqual(14);
    expect(packsIn('skipped')).toEqual([join(fixtureDir, 'skipped', 'no_prefab')]);
    // `generic_body_divergent` used to sit in `failing`. CRWD-002 (D-761, CR-5-5) made a second generic
    // body something the converter reports and builds, so it earned its own group.
    expect(packsIn('warns')).toEqual([join(fixtureDir, 'warns', 'generic_body_divergent')]);
  });

  for (const pack of packsIn('failing')) {
    const defect = basename(pack);
    it(`rejects ${defect} with exactly one error and writes nothing`, () => {
      const { report, out } = runPack(pack);
      // One defect, one message — `06_designer_converter.md:91`'s `file:path: message` per
      // failure, and the same rule the content pipeline holds itself to. A pack-level
      // `problems` entry instead of a
      // per-record `issues` entry would mean the whole pack was refused, not this one
      // character, and the designer would get no line to work from.
      const ids = readCharRecords(pack, []).map((entry) => entry.record.id).sort();
      expect(report.recordsFound).toBe(ids.length);
      expect(report.problems).toEqual([]);
      expect(report.issues).toHaveLength(1);
      expect(ids).toContain(report.issues[0]?.record);
      expect(report.issues[0]?.message.length).toBeGreaterThan(0);
      // Each pack is named after the single defect it carries. The one pack that needed a pair to mean
      // anything (`generic_body_divergent`) became a `warns` fixture once CRWD-002 stopped refusing a
      // second generic body, so every pack swept here is a one-record pack.
      expect(ids).toEqual([`char.${defect}`]);
      // And the rejection is surgical: exactly the one defective record fails to build, while every
      // healthy record in the same pack still produces its pair (a defect in one character must not hold
      // the roster hostage). In a one-record pack that reads as "nothing was written", next line.
      expect(report.built.length).toBe(ids.length - 1);
      expect(report.shared).toEqual([]);
      expect(report.skipped).toEqual([]);
      if (report.built.length === 0) expect(existsSync(out)).toBe(false);
      expect(exitCodeOf(report)).toBe(1);
    });
  }

  for (const pack of packsIn('warns')) {
    const defect = basename(pack);
    it(`builds ${defect} and says out loud what it spent`, () => {
      const { report, out } = runPack(pack);
      const ids = readCharRecords(pack, []).map((entry) => entry.record.id).sort();
      expect(report.recordsFound).toBe(ids.length);
      expect(report.problems).toEqual([]);
      // Not an error. 06:81's one-generic-body rule became a report under D-761 / CR-5-5: the crowd is
      // three authored student bodies, so a divergent generic base is allowed to ship and the line naming
      // the shared body is the audit trail — not a non-zero exit.
      expect(report.issues).toEqual([]);
      expect(report.warnings).toHaveLength(1);
      expect(report.warnings[0]?.record).toBe('char.b_divergent_generic');
      expect(report.warnings[0]?.message).toMatch(/second generic \.glb/);
      // Both bodies are spent — the shared one and the divergent one — and the report says so.
      expect(report.built).toHaveLength(2);
      expect(report.shared).toEqual([]);
      expect(report.skipped).toEqual([]);
      expect(existsSync(out)).toBe(true);
      expect(exitCodeOf(report)).toBe(0);
      expect(formatReport(report)).toMatch(/1 warning\(s\)/);
    });
  }

  it('skips a record whose prefab was never authored, quietly', () => {
    const { report, out } = runPack(join(fixtureDir, 'skipped', 'no_prefab'));
    expect(report.recordsFound).toBe(1);
    expect(report.skipped).toEqual([{ id: 'char.no_prefab_yet', file: 'char.json' }]);
    // Quietly: a pack is allowed to hold a character before anyone has authored its body,
    // and refusing to build the rest of the roster over it would hold the line hostage.
    expect(report.issues).toEqual([]);
    expect(report.problems).toEqual([]);
    expect(report.built).toEqual([]);
    expect(existsSync(out)).toBe(false);
    expect(exitCodeOf(report)).toBe(0);
  });

  it('gives one error when that same skipped record is asked for by name', () => {
    const { report } = runPack(join(fixtureDir, 'skipped', 'no_prefab'), 'char.no_prefab_yet');
    // `--only` is a question about one record. Answering it with "0 built, 0 errors" would
    // let a designer believe a character shipped when nothing was authored for it.
    expect(report.skipped).toEqual([]);
    expect(report.issues).toHaveLength(1);
    expect(report.issues[0]?.record).toBe('char.no_prefab_yet');
    expect(report.issues[0]?.message).toMatch(/no prefab block/);
    expect(report.problems).toEqual([]);
    expect(exitCodeOf(report)).toBe(1);
  });
});
