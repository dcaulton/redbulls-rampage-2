/**
 * Test-only loader for `fixtures/prefabs.json`.
 *
 * The data lives outside `src/` because that is where CHRP-001 puts fixtures, but it is
 * read with `readFileSync` rather than imported: `tsconfig.json` sets `rootDir: "src"`,
 * and an `import … from '../fixtures/prefabs.json'` drags a file outside that root into
 * the program. Reading it keeps the type boundary explicit (one `as Prefab` per fixture)
 * and keeps the JSON editable by a designer without TypeScript in the loop.
 */

import { readFileSync } from 'node:fs';
import type { CharacterRecord, Prefab } from './builder.ts';

interface FixtureFile {
  named: Prefab;
  generic: Prefab;
  genericTwin: Prefab;
  badSocket: Prefab;
  duplicateSlot: Prefab;
}

const parsed = JSON.parse(
  readFileSync(new URL('../fixtures/prefabs.json', import.meta.url), 'utf8'),
) as FixtureFile;

/** A named record with a wardrobe — the route `06:142-196` gives one body and one `.glb`. */
export const NAMED_PREFAB: Prefab = parsed.named;
/** A generic record carrying the variation menu — the route that shares one body. */
export const GENERIC_PREFAB: Prefab = parsed.generic;
/** Same rig, proportions and slots as `GENERIC_PREFAB`; differs only in its menu. */
export const GENERIC_TWIN_PREFAB: Prefab = parsed.genericTwin;
/** Attachment on a socket the vocabulary does not have. */
export const BAD_SOCKET_PREFAB: Prefab = parsed.badSocket;
/** Two slots sharing the name `skin` with different colours. */
export const DUPLICATE_SLOT_PREFAB: Prefab = parsed.duplicateSlot;

export function record(id: string, prefab: Prefab): CharacterRecord {
  return { id, prefab };
}

export function namedAsset() {
  return record('char.fixture_named', NAMED_PREFAB);
}

export function genericAsset() {
  return record('char.fixture_generic', GENERIC_PREFAB);
}
