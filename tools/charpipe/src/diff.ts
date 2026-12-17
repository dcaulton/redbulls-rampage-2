/**
 * sha256 and drift (CHRP-002).
 *
 * `char:check` has exactly one job: rebuild in memory, hash, compare with what is
 * committed, and *name what moved* — `06:91` ("`2` `char:check` drift (names the
 * record and both hashes)"). Everything in this module serves that sentence, and
 * nothing in it writes a file: a check that could repair is a check that will
 * eventually hide the edit it was meant to catch.
 *
 * Hashes rather than bytes, because that is the contract the sidecar already keeps
 * (`binder.ts`'s `sha256` is the sibling `.glb`'s hash, so `char:check` can compare
 * one small file per asset) and because a drift report has to print something a human
 * can paste into a commit message. The builder is deterministic — sorted keys, no
 * clock, `asset.generator` fixed, vertices quantised to `QUANTISE_STEP` — so a
 * difference is always a real difference, never float noise. That is also why nothing
 * here pins a hash in a test: a golden hash would break on the first legal silhouette
 * tweak and teach people to regenerate it rather than read it.
 */

import { existsSync, readFileSync } from 'node:fs';
import { relative } from 'node:path';
// One sha256 helper per package. It was born in `binder.ts` because that is where
// CHRP-001 needed it; re-exporting it keeps the sidecar's hash and the drift report's
// hashes guaranteed to be the same function of the same bytes.
import { sha256Hex } from './binder.ts';

export { sha256Hex };

/** Either half of an asset pair: glb bytes or sidecar text. */
export type Payload = Uint8Array | string;

/** sha256 of bytes or of a string's UTF-8 encoding, lowercase hex. */
export function hashOf(payload: Payload): string {
  return sha256Hex(typeof payload === 'string' ? new TextEncoder().encode(payload) : payload);
}

/** sha256 of a file on disk, or null when it is not there — "missing" is a drift too. */
export function hashFile(path: string): string | null {
  if (!existsSync(path)) return null;
  return hashOf(new Uint8Array(readFileSync(path)));
}

/** One committed file that disagrees with what this run rebuilt. */
export interface Drift {
  /** The asset the file belongs to — `06:91`'s "names the record". */
  assetId: string;
  /** Path relative to `--out`, so the report reads the same on every machine. */
  file: string;
  /** Hash on disk, or null when the file does not exist yet. */
  committed: string | null;
  /** Hash of the bytes this run would have written. */
  rebuilt: string;
}

/**
 * Compare one produced file against its committed twin.
 *
 * Returns null when they match — the common case, and the only one that lets a check
 * run exit 0. The path is made relative to `outRoot` here rather than at print time
 * so a drift entry can never be shown with a machine-specific absolute path.
 */
export function driftOf(entry: {
  assetId: string;
  outRoot: string;
  path: string;
  payload: Payload;
}): Drift | null {
  const rebuilt = hashOf(entry.payload);
  const committed = hashFile(entry.path);
  if (committed !== null && committed === rebuilt) return null;
  return { assetId: entry.assetId, file: relative(entry.outRoot, entry.path), committed, rebuilt };
}

/**
 * The line `char:check` prints for one drifted file: the file, the record, both hashes.
 *
 * `committed null` is spelled out rather than printed as `null`, because "there is no
 * file at this path" and "there is a file full of zeroes" are different things to find
 * in a working tree.
 */
export function formatDrift(drift: Drift): string {
  const committed = drift.committed ?? '<missing>';
  return `${drift.file} — ${drift.assetId}: committed ${committed} rebuilt ${drift.rebuilt}`;
}
