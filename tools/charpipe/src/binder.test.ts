/**
 * The binder sidecar: the half of the deliverable `RNDR-002` and `DSGN-002` read
 * (CHRP-001).
 *
 * Most of these tests are *mirrors* — sidecar list against glb list — because the
 * sidecar's whole value is that a consumer never has to guess. `docs/packets/CHRP-001.md`
 * is explicit that `RNDR-002` reads `slots`, `morphs` and `attachments` from this file
 * and must never re-derive them from node names, so every index in here has to be the
 * index the glb actually uses.
 */

import { createHash } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { buildBinder, checkBinderAgainstGltf, sha256Hex, writeBinder, type BinderSidecar } from './binder.ts';
import { GENERATOR, MORPH_TARGETS, buildAsset, type Prefab } from './builder.ts';
import { GENERIC_PREFAB, NAMED_PREFAB } from './fixtures.ts';
import { emitGlb, readGlb, stableStringify, type GltfRoot } from './gltf.ts';

const namedAsset = buildAsset({
  assetId: 'char.fixture_named',
  fileBase: 'fixture_named',
  sourceRecords: ['char.fixture_named'],
  prefab: NAMED_PREFAB,
});
const glb = emitGlb(namedAsset);
const glbJson = readGlb(glb).json;
const binder = buildBinder(namedAsset, glb);

describe('the sidecar document', () => {
  it('describes itself, its records and the tool that made it', () => {
    expect(binder.schemaVersion).toBe(1);
    expect(binder.assetId).toBe('char.fixture_named');
    expect(binder.sourceRecords).toEqual(['char.fixture_named']);
    expect(binder.rig).toBe('biped_v1');
    expect(binder.tier).toBe('named');
    expect(binder.generatedBy).toBe(GENERATOR);
    expect(binder.triangles).toBe(namedAsset.triangles);
    expect(binder.bounds).toEqual(namedAsset.bounds);
  });

  it('hashes the sibling glb, which is how a consumer proves the pair came from one run', () => {
    expect(binder.sha256).toBe(createHash('sha256').update(glb).digest('hex'));
    expect(binder.sha256).toBe(sha256Hex(glb));
    expect(binder.sha256).toMatch(/^[0-9a-f]{64}$/);
  });

  it('mirrors the glb node list, name and part, index for index', () => {
    const glbNodes = (glbJson.nodes ?? []) as { name: string }[];
    expect(binder.nodes.map((entry) => entry.name)).toEqual(glbNodes.map((node) => node.name));
    expect(binder.nodes.map((entry) => entry.part)).toEqual(namedAsset.nodes.map((node) => node.part));
    expect(binder.nodes[0]).toEqual({ name: 'root', part: null });
  });

  it('points every slot at the material index the glb actually uses', () => {
    const materials = (glbJson.materials ?? []) as { name: string }[];
    expect(binder.slots).toHaveLength(materials.length);
    for (const [index, entry] of binder.slots.entries()) {
      expect(entry.materialIndex).toBe(index);
      expect(materials[entry.materialIndex]?.name).toBe(entry.slot);
    }
  });

  it('fixes each morph to its part, its index and the prefab default influence', () => {
    const expressiveMorphs: NonNullable<Prefab['morphs']> = {
      squash: 0.25,
      stretch: 0,
      blink: 0.5,
      mouth_open: 0,
    };
    const expressive: Prefab = { ...NAMED_PREFAB, morphs: expressiveMorphs };
    const expressiveAsset = buildAsset({
      assetId: 'char.fixture_expressive',
      fileBase: 'fixture_expressive',
      sourceRecords: ['char.fixture_expressive'],
      prefab: expressive,
    });
    const morphs = buildBinder(expressiveAsset, emitGlb(expressiveAsset)).morphs;
    expect(morphs).toHaveLength(MORPH_TARGETS.length);
    for (const expected of MORPH_TARGETS) {
      expect(morphs).toContainEqual({
        part: expected.part,
        target: expected.target,
        index: expected.index,
        defaultWeight: expressiveMorphs[expected.target as keyof typeof expressiveMorphs] ?? 0,
      });
    }
  });

  it('lists the wardrobe the record declared, with the visibility it starts at', () => {
    expect(binder.attachments).toEqual([
      { piece: 'cap', node: 'attach_cap', defaultVisible: true },
      { piece: 'apron', node: 'attach_apron', defaultVisible: false },
    ]);
  });

  it('refuses to publish a target the contract does not fix at that index', () => {
    // A renderer reading this sidecar would write morphTargetInfluences[0] for `stretch`
    // and get a squash, so dying here is the cheaper failure.
    const tampered = structuredClone(namedAsset);
    const targets = tampered.nodes.find((node) => node.name === 'torso')?.mesh?.morphTargets;
    const first = targets?.[0];
    const second = targets?.[1];
    if (first === undefined || second === undefined) throw new Error('fixture lost its torso targets');
    [first.name, second.name] = [second.name, first.name];
    expect(() => buildBinder(tampered, glb)).toThrow(/is not what the contract fixes/);
  });
});

describe('writeBinder', () => {
  it('is byte-stable across calls and serialises sorted keys with a trailing newline', () => {
    const text = writeBinder(binder);
    expect(text).toBe(writeBinder(buildBinder(namedAsset, glb)));
    expect(text.endsWith('\n')).toBe(true);
    expect(text).toBe(`${stableStringify(binder)}\n`);
    const keys = Object.keys(JSON.parse(text) as Record<string, unknown>);
    expect(keys).toEqual([...keys].sort());
  });

  it('survives a JSON round-trip unchanged', () => {
    expect(JSON.parse(writeBinder(binder)) as BinderSidecar).toEqual(binder);
  });

  it('keeps array order, because nodes[] is the glb node index list', () => {
    const nodes = (JSON.parse(writeBinder(binder)) as { nodes: { name: string }[] }).nodes;
    expect(nodes.map((entry) => entry.name)).toEqual(binder.nodes.map((entry) => entry.name));
    expect(nodes[0]?.name).toBe('root');
  });
});

describe('checkBinderAgainstGltf: the drift guard on a two-file contract', () => {
  // The sha256 has to stay honest for these to be about content rather than about hash.
  const fresh = (json: Record<string, unknown>): string[] =>
    checkBinderAgainstGltf({ ...binder, sha256: sha256Hex(glb) }, json, glb);

  it('accepts a pair that came out of the same run', () => {
    expect(checkBinderAgainstGltf(binder, glbJson, glb)).toEqual([]);
  });

  it('catches a glb regenerated after the sidecar', () => {
    const drifted = new Uint8Array(glb);
    const last = drifted.length - 1;
    drifted[last] = (drifted[last] ?? 0) ^ 0xff;
    const problems = checkBinderAgainstGltf(binder, glbJson, drifted);
    expect(problems).toHaveLength(1);
    expect(problems[0]).toMatch(/sidecar sha256 .* is not the hash of these glb bytes/);
  });

  it('catches a node the sidecar no longer names', () => {
    const json = structuredClone(glbJson) as unknown as GltfRoot;
    const hips = json.nodes.find((node) => node.name === 'hips');
    if (hips === undefined) throw new Error('fixture lost its hips');
    hips.name = 'hips_v2';
    const problems = fresh(json as unknown as Record<string, unknown>);
    expect(problems.join('\n')).toMatch(/node \d+ is "hips_v2" in the glb but "hips" in the sidecar/);
  });

  it('catches a material list the slots no longer describe', () => {
    const json = structuredClone(glbJson) as unknown as GltfRoot;
    expect(json.materials.pop()).toBeDefined();
    const problems = fresh(json as unknown as Record<string, unknown>);
    expect(problems.join('\n')).toMatch(/glb has 4 materials, sidecar lists 5 slots/);
  });

  it('catches a morph target the glb does not carry', () => {
    const json = structuredClone(glbJson) as unknown as GltfRoot;
    const primitive = json.meshes.find((mesh) => mesh.name === 'torso')?.primitives[0];
    if (primitive === undefined) throw new Error('fixture lost its torso primitive');
    primitive.targets = (primitive.targets ?? []).slice(0, 1);
    const problems = fresh(json as unknown as Record<string, unknown>);
    expect(problems.join('\n')).toMatch(/target "stretch" at index 1 on "torso", which the glb carries 1 of/);
  });

  it('names every problem at once, so one run reports the whole mess', () => {
    const problems = checkBinderAgainstGltf(
      { ...binder, sha256: '0'.repeat(64) },
      { nodes: [], materials: [], meshes: [] },
      new Uint8Array(0),
    );
    expect(problems.length).toBeGreaterThanOrEqual(4);
  });

  it('works for a generic body shared by several records', () => {
    const shared = buildAsset({
      assetId: 'char.fixture_generic',
      fileBase: 'fixture_generic',
      sourceRecords: ['char.fixture_generic', 'char.fixture_generic_twin'],
      prefab: GENERIC_PREFAB,
    });
    const sharedGlb = emitGlb(shared);
    const sharedBinder = buildBinder(shared, sharedGlb);
    expect(sharedBinder.sourceRecords).toEqual(['char.fixture_generic', 'char.fixture_generic_twin']);
    expect(checkBinderAgainstGltf(sharedBinder, readGlb(sharedGlb).json, sharedGlb)).toEqual([]);
  });
});

