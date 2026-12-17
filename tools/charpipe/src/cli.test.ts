/**
 * The CLI: pack discovery, argument handling, the build/check split, and the shape of
 * the report (`charpipe --help`, CHRP-001 acceptance 8/9).
 *
 * These run against a throwaway pack in a temp directory rather than
 * `packages/content/json`, because the interesting cases — a record with no prefab, a
 * prefab that fails validation, a committed `.glb` no record produces — are exactly what
 * the real pack must not contain.
 */

import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  BINDER_SUFFIX,
  GLB_SUFFIX,
  assetPaths,
  charRecordsIn,
  checkAssetPair,
  exitCodeOf,
  finishAsset,
  formatReport,
  parseArgs,
  readCharRecords,
  runCli,
  type Args,
  type RunReport,
} from './cli.ts';
import { buildAsset, type CharacterRecord, type Prefab } from './builder.ts';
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

function writePack(root: string, records: CharacterRecord[]): void {
  mkdirSync(join(root, 'characters'), { recursive: true });
  // charpipe never reads the envelope key - it walks for arrays of objects carrying an
  // `id` - so this wrapper key is deliberately unlike the real pack's.
  writeFileSync(
    join(root, 'characters', 'roster.json'),
    `${JSON.stringify({ schema_version: 1, roster: { items: records } }, null, 2)}\n`,
  );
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
    expect(report.issues.map((issue) => issue.record).sort()).toEqual([
      'char.fixture_bad_socket',
      'char.fixture_bad_socket',
      'char.fixture_duplicate_slot',
    ]);
  });

  it('names the socket a record attached to and the slot name it duplicated', () => {
    const report = runCli(args({}));
    const messages = report.issues.map((issue) => issue.message).join('\n');
    // Both halves: ajv for the vocabulary, and charpipe's own resolution pass for the
    // node it would have had to emit.
    expect(messages).toMatch(/"side" is not a socket/);
    expect(messages).toMatch(/slot "skin" is declared more than once/);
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
    expect(again.changed).toEqual([]);
    expect(again.stale).toEqual([]);
    expect(again.built).toHaveLength(2);
  });

  it('reports nothing as stale while only one record was rebuilt', () => {
    runCli(args({}));
    const only = runCli(args({ only: 'char.fixture_named' }));
    expect(only.built.map((asset) => asset.assetId)).toEqual(['char.fixture_named']);
    expect(only.recordsFound).toBe(6);
    expect(only.stale).toEqual([]);
    expect(only.changed).toEqual([]);
  });

  it('says so when --only names a record the pack does not have', () => {
    const report = runCli(args({ only: 'char.ghost' }));
    expect(report.problems).toEqual([`${join(root, 'pack')}: no char record with id "char.ghost"`]);
    expect(exitCodeOf(report)).toBe(1);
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
    expect(report.changed).toEqual([]);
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
    expect(report.changed).toEqual([join('characters', 'fixture_named', 'fixture_named_body_base.glb')]);
    // `06_designer_converter.md:90-91`: drift is exit 2, so a gate can tell "run the
    // generator" from "the content is invalid" (1) without parsing the message.
    expect(exitCodeOf(report)).toBe(2);
    // Check mode reports; it never repairs. Overwriting here would hide the edit that
    // the run was supposed to catch.
    expect(readFileSync(glbPath)).toEqual(tampered);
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
    expect(report.changed).toEqual([]);
    expect(exitCodeOf(report)).toBe(0);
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
    expect(text).toMatch(/ERROR char\.fixture_bad_socket.*"side" is not a socket/);
    expect(text).toMatch(/ERROR char\.fixture_duplicate_slot:slots: slot "skin" is declared more than once/);
    expect(text).toMatch(/\d+ validation error\(s\), 0 pack problem\(s\)/);
    expect(text).not.toContain('— OK');
  });

  it('marks a check run with drift as DRIFT rather than written', () => {
    runCli(args({ out: join(root, 'drift-assets') }));
    const glbPath = assetPaths(join(root, 'drift-assets'), 'char.fixture_named').glb;
    writeFileSync(glbPath, 'hand edited');
    const report = runCli(args({ out: join(root, 'drift-assets'), check: true }));
    expect(formatReport(report)).toMatch(/DRIFT — would be rewritten: characters/);
  });

  it('keeps the json report loadable for scripts', () => {
    const report = runCli(args({}));
    expect(Object.keys(JSON.parse(JSON.stringify(report)) as Record<string, unknown>).sort()).toEqual([
      'built',
      'changed',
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
    ]);
  });
});
