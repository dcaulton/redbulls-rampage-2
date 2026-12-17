/**
 * sha256 and drift (CHRP-002): what `char:check` compares and what it prints.
 *
 * `06:91` asks for exit `2` and a report that "names the record and both hashes", so the
 * shape of a `Drift` is contract, not implementation detail. Nothing here pins a whole
 * hash of a real asset: the builder is deterministic, but a golden hash would break on
 * the first legal silhouette tweak and teach people to regenerate it instead of reading
 * it. These tests pin the *arithmetic* (sha256 of a known input) and the *reporting*.
 */

import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { afterEach, describe, expect, it } from 'vitest';
import { sha256Hex } from './binder.ts';
import { driftOf, formatDrift, hashFile, hashOf } from './diff.ts';

/** The published sha256 of the three bytes `abc` — a fixed point, not a golden output. */
const SHA256_OF_ABC = 'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad';

const tempRoots: string[] = [];

function tempRoot(): string {
  const dir = mkdtempSync(join(tmpdir(), 'charpipe-diff-'));
  tempRoots.push(dir);
  return dir;
}

// Hashes are about the bytes a file held while the test was reading it, so the tree can go
// as soon as the assertions are done with it.
afterEach(() => {
  for (const dir of tempRoots.splice(0)) rmSync(dir, { recursive: true, force: true });
});

describe('hashOf / hashFile', () => {
  it('is sha256, over bytes or text, and agrees with the sidecar helper', () => {
    expect(hashOf('abc')).toBe(SHA256_OF_ABC);
    // The sidecar hashes the .glb's bytes with `binder.ts`'s helper; the drift report
    // hashes the same file with this one. Same function, or a check run lies.
    expect(hashOf(new TextEncoder().encode('abc'))).toBe(sha256Hex(new TextEncoder().encode('abc')));
    expect(hashOf(new Uint8Array([97, 98, 99]))).toBe(SHA256_OF_ABC);
    expect(hashOf('abd')).not.toBe(SHA256_OF_ABC);
  });

  it('hashes a file, and reports a missing one as null rather than as a zero hash', () => {
    const dir = tempRoot();
    const path = join(dir, 'body.glb');
    writeFileSync(path, 'glb bytes');
    expect(hashFile(path)).toBe(hashOf('glb bytes'));
    expect(hashFile(join(dir, 'nope.glb'))).toBeNull();
  });
});

describe('driftOf', () => {
  it('says nothing when the committed file matches what this run rebuilt', () => {
    const dir = tempRoot();
    const path = join(dir, 'characters', 'fixture_named', 'fixture_named_body_base.glb');
    mkdirSync(join(dir, 'characters', 'fixture_named'), { recursive: true });
    writeFileSync(path, 'rebuilt bytes');
    expect(
      driftOf({ assetId: 'char.fixture_named', outRoot: dir, path, payload: 'rebuilt bytes' }),
    ).toBeNull();
  });

  it('names the record, the file relative to --out, and both hashes when it moved', () => {
    const dir = tempRoot();
    const path = join(dir, 'characters', 'fixture_named', 'fixture_named_body_base.glb');
    mkdirSync(join(dir, 'characters', 'fixture_named'), { recursive: true });
    writeFileSync(path, 'hand edited');
    const drift = driftOf({
      assetId: 'char.fixture_named',
      outRoot: dir,
      path,
      payload: 'rebuilt bytes',
    });
    expect(drift).toEqual({
      assetId: 'char.fixture_named',
      file: join('characters', 'fixture_named', 'fixture_named_body_base.glb'),
      committed: hashOf('hand edited'),
      rebuilt: hashOf('rebuilt bytes'),
    });
    // Paths are relative so a report does not carry a machine's home directory into CI.
    expect(drift?.file).not.toContain(dir);
  });

  it('spells out a file that is not there at all', () => {
    const dir = tempRoot();
    const path = join(dir, 'missing.glb');
    expect(existsSync(path)).toBe(false);
    const drift = driftOf({ assetId: 'char.a', outRoot: dir, path, payload: 'x' });
    expect(drift?.committed).toBeNull();
    expect(drift?.rebuilt).toBe(hashOf('x'));
  });
});

describe('formatDrift', () => {
  it('prints the file, the record and both hashes on one line', () => {
    const dir = tempRoot();
    const path = join(dir, 'a.glb');
    writeFileSync(path, 'hand edited');
    const line = formatDrift(
      driftOf({ assetId: 'char.fixture_named', outRoot: dir, path, payload: 'rebuilt bytes' })!,
    );
    expect(line).toBe(
      `a.glb — char.fixture_named: committed ${hashOf('hand edited')} rebuilt ${hashOf('rebuilt bytes')}`,
    );
  });

  it('says <missing> rather than null for a file that never existed', () => {
    const dir = tempRoot();
    const line = formatDrift(
      driftOf({ assetId: 'char.a', outRoot: dir, path: join(dir, 'gone.glb'), payload: 'x' })!,
    );
    expect(line).toContain('committed <missing>');
    expect(line).not.toContain('null');
  });
});

describe('hashFile over binary', () => {
  it('does not fold bytes through a string encoding', () => {
    const dir = tempRoot();
    const path = join(dir, 'body.glb');
    const bytes = new Uint8Array([0, 1, 2, 250, 251, 252, 253, 254, 255]);
    writeFileSync(path, bytes);
    expect(hashFile(path)).toBe(hashOf(new Uint8Array(readFileSync(path))));
    expect(hashFile(path)).not.toBe(hashOf(''));
  });
});
