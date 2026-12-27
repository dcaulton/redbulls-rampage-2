/**
 * Strict validation (CHRP-002): the single place that decides whether a record may be
 * built, plus the two rules invisible from inside one record (`06:81`'s shared generic
 * body, `06:64-65`'s closed node vocabulary) and the emitted-document checks (`06:83`, `06:85`).
 *
 * This file asserts the rules one at a time. The pack-level form of the same contract —
 * one defect per fixture file, exactly one message per file — is `cli.test.ts`'s sweep
 * over `fixtures/failing/`, and it exists because "each rejection yields exactly one
 * error" is only testable against a whole run.
 */

import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { beforeAll, describe, expect, it } from 'vitest';
import {
  RIG_NAME,
  buildAsset,
  loadPrefabChecker,
  type BuiltAsset,
  type CharacterRecord,
  type Issue,
  type Prefab,
  type PrefabChecker,
} from './builder.ts';
import { emitGlb, readGlb } from './gltf.ts';
import {
  BAD_SOCKET_PREFAB,
  DUPLICATE_SLOT_PREFAB,
  GENERIC_PREFAB,
  GENERIC_TWIN_PREFAB,
  NAMED_PREFAB,
} from './fixtures.ts';
import {
  CLOSED_NODE_NAMES,
  checkBuiltAssetRules,
  checkEmittedFeatures,
  checkNodeVocabulary,
  inspectRecord,
  resolveGenericBases,
  type Candidate,
  type Verdict,
} from './validate.ts';

const repoRoot = resolve(dirname(fileURLToPath(import.meta.url)), '../../..');

let checker: PrefabChecker | null = null;

beforeAll(() => {
  const loaded = loadPrefabChecker(resolve(repoRoot, 'packages/content/schemas'));
  expect(loaded.problems).toEqual([]);
  checker = loaded.checker;
  expect(checker).not.toBeNull();
});

/** One record through the gate. `undefined` stands in for "no `prefab` key at all". */
function verdict(prefab: unknown, requested = false, id = 'char.under_test'): Verdict {
  const record: CharacterRecord = prefab === undefined ? { id } : { id, prefab };
  return inspectRecord({ file: 'roster.json', record }, checker, { requested });
}

/** The messages a rejection produced — empty when the record was allowed through. */
function issuesFor(prefab: unknown, requested = false): Issue[] {
  const result = verdict(prefab, requested);
  return result.kind === 'invalid' ? result.issues : [];
}

function convertible(prefab: Prefab, id = 'char.under_test'): Prefab {
  const result = inspectRecord(
    { file: 'roster.json', record: { id, prefab } },
    checker,
    { requested: false },
  );
  if (result.kind !== 'convertible') throw new Error(`expected convertible, got ${result.kind}`);
  return result.prefab;
}

function candidate(id: string, prefab: Prefab): Candidate {
  return { record: { id, prefab }, prefab: convertible(prefab, id) };
}

describe('inspectRecord: a record without a body is a skip, not a failure', () => {
  it('skips a record whose prefab was never authored', () => {
    expect(verdict(undefined)).toEqual({ kind: 'skip' });
    // A pack that carries the placeholder rather than omitting the key means the same
    // thing, and treating it as an error would fail a pack for being early, not wrong.
    expect(verdict(null)).toEqual({ kind: 'skip' });
  });

  it('refuses to be silent when --record names a bodyless record', () => {
    for (const prefab of [undefined, null]) {
      const result = verdict(prefab, true);
      expect(result.kind).toBe('invalid');
      const issues = result.kind === 'invalid' ? result.issues : [];
      expect(issues).toHaveLength(1);
      expect(issues[0]).toMatchObject({ record: 'char.under_test', path: 'prefab' });
      expect(issues[0]?.message).toMatch(/was asked for by name but carries no prefab block/);
    }
  });

  it('rejects a prefab that is present but not an object, and says what it found', () => {
    const cases: [unknown, string][] = [
      ['roger body', 'a string'],
      [[], 'an array'],
      [42, 'a number'],
    ];
    for (const [prefab, shape] of cases) {
      const result = verdict(prefab);
      expect(result.kind).toBe('invalid');
      const issues = result.kind === 'invalid' ? result.issues : [];
      expect(issues).toHaveLength(1);
      expect(issues[0]?.message).toBe(`must be an object, got ${shape}`);
    }
  });
});

describe('inspectRecord: the schema gate, and one error per rejection', () => {
  it('stops at the schema instead of cascading into the semantic rules', () => {
    // `badSocket` attaches to `side`, which the vocabulary does not have. Both family 1
    // (ajv) and family 2 (checkAttachmentResolution) could report it; the gate means the
    // designer reads the schema line, and reads it once.
    const result = verdict(BAD_SOCKET_PREFAB);
    expect(result.kind).toBe('invalid');
    const issues = result.kind === 'invalid' ? result.issues : [];
    expect(issues).toHaveLength(1);
    expect(issues[0]).toMatchObject({ record: 'char.under_test', path: 'attachments[0].socket' });
    expect(issues[0]?.message).toMatch(/must be equal to one of the allowed values/);
  });

  it('quotes the value a rejection is about', () => {
    // ajv's sentence is anonymous; the designer needs the bad value as much as the rule.
    const morph = { ...NAMED_PREFAB, morphs: { ...NAMED_PREFAB.morphs, blink: 4 } };
    const issues = issuesFor(morph);
    expect(issues).toHaveLength(1);
    expect(issues[0]?.path).toBe('morphs.blink');
    expect(issues[0]?.message).toMatch(/got 4$/);

    const wardrobe = NAMED_PREFAB.attachments ?? [];
    expect(wardrobe.length).toBeGreaterThan(0);
    const socket = {
      ...NAMED_PREFAB,
      // The attachment this prefab already has, with a socket the vocabulary does not have.
      // Rebuilding the list from scratch would trip the required-property rules as well, and
      // this test is about the value a single rejection quotes.
      attachments: [{ ...wardrobe[0], socket: 'wing' }],
    };
    const socketIssues = issuesFor(socket);
    expect(socketIssues).toHaveLength(1);
    expect(socketIssues[0]?.message).toMatch(/got "wing"$/);
  });

  it('stays quiet about the value when a whole block is missing', () => {
    const rigless = { ...NAMED_PREFAB } as Record<string, unknown>;
    delete rigless.rig;
    const issues = issuesFor(rigless);
    expect(issues).toHaveLength(1);
    expect(issues[0]?.message).toMatch(/required/);
    // Quoting here would print the entire prefab, which is not what is missing.
    expect(issues[0]?.message).not.toMatch(/got \{/);
  });

  it('reports a duplicated slot name once', () => {
    expect(issuesFor(DUPLICATE_SLOT_PREFAB)).toHaveLength(1);
  });

  it('passes a clean prefab through unchanged', () => {
    const result = verdict(NAMED_PREFAB);
    expect(result.kind).toBe('convertible');
    expect(result.kind === 'convertible' ? result.prefab : null).toBe(NAMED_PREFAB);
  });
});

describe('resolveGenericBases: the generic tier shares one body and says out loud when it does not (06:81)', () => {
  it('lets two records that agree share one asset', () => {
    const { issues, buildable } = resolveGenericBases([
      candidate('char.fixture_generic', GENERIC_PREFAB),
      candidate('char.fixture_generic_twin', GENERIC_TWIN_PREFAB),
    ]);
    expect(issues).toEqual([]);
    expect(buildable.map((entry) => entry.record.id)).toEqual([
      'char.fixture_generic',
      'char.fixture_generic_twin',
    ]);
  });

  it('reports a second generic body as a warning and ships it anyway (CRWD-002 / CR-5-5)', () => {
    const divergent = {
      ...GENERIC_PREFAB,
      proportions: { ...GENERIC_PREFAB.proportions, hipWidthMetres: 1.8 },
    };
    const { issues, warnings, buildable } = resolveGenericBases([
      candidate('char.zzz_generic', GENERIC_TWIN_PREFAB),
      candidate('char.aaa_generic', GENERIC_PREFAB),
      candidate('char.mmm_divergent', divergent),
    ]);
    // The refusal was CHRP-002's answer to a divergence nobody had authorised. D-761 and CR-5-5 authorise
    // three student bodies whose proportions differ on purpose, so the converter's job is now to say so out
    // loud and spend the second `.glb`: the audit trail is the line, not a non-zero exit.
    expect(issues).toEqual([]);
    expect(warnings).toHaveLength(1);
    expect(warnings[0]).toMatchObject({ record: 'char.mmm_divergent', path: 'proportions' });
    expect(warnings[0]?.message).toMatch(/owned by char\.aaa_generic/);
    expect(warnings[0]?.message).toMatch(/second generic \.glb/);
    // Lowest content id still owns the shared body, so the choice never depends on walk order, and every
    // record builds: agreement shares one asset, divergence costs a second one.
    expect(buildable.map((entry) => entry.record.id)).toEqual([
      'char.aaa_generic',
      'char.mmm_divergent',
      'char.zzz_generic',
    ]);
  });

  it('leaves named records free to disagree about everything', () => {
    const other = { ...NAMED_PREFAB, proportions: { ...NAMED_PREFAB.proportions, hipWidthMetres: 1.8 } };
    const { issues, buildable } = resolveGenericBases([
      candidate('char.first', NAMED_PREFAB),
      candidate('char.second', other),
    ]);
    expect(issues).toEqual([]);
    expect(buildable).toHaveLength(2);
  });
});

describe('checkNodeVocabulary: the closed set, asserted on the output', () => {
  function built(): BuiltAsset {
    return buildAsset({
      assetId: 'char.validate_fixture',
      fileBase: 'validate_fixture',
      sourceRecords: ['char.validate_fixture'],
      prefab: convertible(NAMED_PREFAB),
    });
  }

  it('emits exactly the base parts and the attach sockets, and nothing else', () => {
    expect(CLOSED_NODE_NAMES).toHaveLength(20);
    const asset = built();
    expect(asset.nodes.map((node) => node.name)).toEqual([...CLOSED_NODE_NAMES]);
    expect(checkNodeVocabulary(asset)).toEqual([]);
    expect(checkBuiltAssetRules(asset)).toEqual([]);
  });

  it('refuses a node outside the vocabulary', () => {
    const asset = built();
    const rogue: BuiltAsset = {
      ...asset,
      nodes: [...asset.nodes, { ...asset.nodes[0]!, name: 'attach_wings' }],
    };
    const issues = checkNodeVocabulary(rogue);
    expect(issues).toHaveLength(1);
    expect(issues[0]?.message).toMatch(/"attach_wings" is outside the closed/);
    expect(issues[0]?.message).toContain(RIG_NAME);
  });
});

describe('checkEmittedFeatures: 06:83 and 06:85 read off the finished document', () => {
  /** The parsed glTF JSON of a real build, fresh each time so a test can break it. */
  function emitted(): Record<string, unknown> {
    const asset = buildAsset({
      assetId: 'char.validate_fixture',
      fileBase: 'validate_fixture',
      sourceRecords: ['char.validate_fixture'],
      prefab: convertible(NAMED_PREFAB),
    });
    return structuredClone(readGlb(emitGlb(asset)).json) as unknown as Record<string, unknown>;
  }

  /** Index of the first accessor some primitive uses as POSITION, and one it does not. */
  function positionIndexes(doc: Record<string, unknown>): Set<number> {
    const used = new Set<number>();
    for (const mesh of (doc.meshes ?? []) as { primitives: { attributes: Record<string, number> }[] }[]) {
      for (const primitive of mesh.primitives) {
        if (typeof primitive.attributes.POSITION === 'number') used.add(primitive.attributes.POSITION);
      }
    }
    return used;
  }

  it('accepts the document the builder emits', () => {
    expect(checkEmittedFeatures('char.validate_fixture', emitted())).toEqual([]);
  });

  it('refuses a document that grew a texture or an animation by hand', () => {
    for (const key of ['textures', 'animations']) {
      const doc = emitted();
      doc[key] = [];
      const issues = checkEmittedFeatures('char.validate_fixture', doc);
      expect(issues).toHaveLength(1);
      expect(issues[0]).toMatchObject({ record: 'char.validate_fixture', path: 'features' });
      expect(issues[0]?.message).toMatch(new RegExp(`may not carry "${key}"`));
    }
  });

  it('requires bounds on a POSITION accessor', () => {
    const doc = emitted();
    const [position] = [...positionIndexes(doc)];
    const accessors = doc.accessors as Record<string, unknown>[];
    delete accessors[position!]?.min;
    const issues = checkEmittedFeatures('char.validate_fixture', doc);
    expect(issues).toHaveLength(1);
    expect(issues[0]?.path).toBe(`accessors[${String(position)}].min`);
    expect(issues[0]?.message).toMatch(/a POSITION accessor must carry "min"/);
  });

  it('leaves an accessor nothing references without bounds', () => {
    const doc = emitted();
    const used = positionIndexes(doc);
    const accessors = doc.accessors as Record<string, unknown>[];
    const other = accessors.findIndex((_, index) => !used.has(index));
    expect(other).toBeGreaterThan(-1);
    delete accessors[other]?.min;
    delete accessors[other]?.max;
    // glTF asks for bounds on positions; `gltf.test.ts`'s "NORMAL gets none" stays true.
    expect(checkEmittedFeatures('char.validate_fixture', doc)).toEqual([]);
  });

  it('refuses bounds that are not finite numbers', () => {
    for (const bound of [[null, null, null], []]) {
      const doc = emitted();
      const [position] = [...positionIndexes(doc)];
      (doc.accessors as Record<string, unknown>[])[position!]!.min = bound;
      const issues = checkEmittedFeatures('char.validate_fixture', doc);
      expect(issues).toHaveLength(1);
      expect(issues[0]?.message).toMatch(/must be a non-empty list of finite numbers — malformed geometry/);
    }
  });

  it('refuses bounds that do not match the accessor type', () => {
    const doc = emitted();
    const [position] = [...positionIndexes(doc)];
    const accessor = (doc.accessors as Record<string, unknown>[])[position!]!;
    accessor.min = [0, 0];
    const issues = checkEmittedFeatures('char.validate_fixture', doc);
    expect(issues).toHaveLength(1);
    expect(issues[0]?.message).toMatch(/lists 2 value\(s\) for a VEC3 accessor, which holds 3/);
  });

  it('refuses inverted bounds — the float-encoding defect class', () => {
    // A mis-encoded float (float64 bytes into a float32 slot) comes back as a pair in
    // the wrong order. Nothing downstream would notice; the geometry would just be wrong.
    const doc = emitted();
    const [position] = [...positionIndexes(doc)];
    const accessor = (doc.accessors as Record<string, unknown>[])[position!]!;
    accessor.min = [5, 0, 0];
    accessor.max = [0, 0, 0];
    const issues = checkEmittedFeatures('char.validate_fixture', doc);
    expect(issues).toHaveLength(1);
    expect(issues[0]?.path).toBe(`accessors[${String(position)}].min`);
    expect(issues[0]?.message).toMatch(/bounds are inverted at component 0: min 5 > max 0/);
  });
});

