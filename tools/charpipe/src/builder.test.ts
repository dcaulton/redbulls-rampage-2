/**
 * Prefab → hierarchy, and the validation families (CHRP-001).
 *
 * The first `describe` reproduces the packet's unit list almost line for line: the 16
 * base nodes in order, the four `attach_*` sockets, two morph-target meshes at indices
 * from 0, and a material per declared slot. What the packet leaves open — which node
 * wears which slot, how tall a foot is — is asserted only for *stability*, never for a
 * specific number, because those are DSGN-002's dials and pinning them here would turn
 * a silhouette tweak into a failing test for the wrong reason.
 */

import { describe, expect, it } from 'vitest';
import {
  ATTACH_PIECES,
  BASE_NODE_NAMES,
  BUDGET,
  MORPH_TARGETS,
  buildAsset,
  checkAttachmentResolution,
  checkBuiltAsset,
  checkRecordUniqueness,
  deriveHeights,
  genericBaseKey,
  hexToLinearRgba,
  slotForPart,
  type BuiltAsset,
} from './builder.ts';
import {
  BAD_SOCKET_PREFAB,
  DUPLICATE_SLOT_PREFAB,
  GENERIC_PREFAB,
  GENERIC_TWIN_PREFAB,
  NAMED_PREFAB,
  genericAsset,
  namedAsset,
} from './fixtures.ts';

const named = buildAsset({
  assetId: 'char.fixture_named',
  fileBase: 'fixture_named',
  sourceRecords: ['char.fixture_named'],
  prefab: NAMED_PREFAB,
});

const generic = buildAsset({
  assetId: 'char.fixture_generic',
  fileBase: 'fixture_generic',
  sourceRecords: ['char.fixture_generic'],
  prefab: GENERIC_PREFAB,
});

describe('buildAsset: the shape 06_designer_converter.md:63-70 fixes', () => {
  it('emits the 16 base nodes in the documented order, then all four attach sockets', () => {
    const names = named.nodes.map((node) => node.name);
    expect(names.slice(0, BASE_NODE_NAMES.length)).toEqual([...BASE_NODE_NAMES]);
    // 06:69 — every asset carries all four sockets; a piece the record does not wear is
    // still a node, it just carries no mesh.
    expect(names.slice(BASE_NODE_NAMES.length)).toEqual(ATTACH_PIECES.map((piece) => `attach_${piece}`));
    expect(named.nodes.length).toBe(BASE_NODE_NAMES.length + ATTACH_PIECES.length);
  });

  it('gives the sidecar only the pieces the record declares', () => {
    expect(named.attachments.map((attachment) => attachment.piece)).toEqual(
      (NAMED_PREFAB.attachments ?? []).map((attachment) => attachment.piece),
    );
    expect(named.attachments.map((attachment) => attachment.node)).toEqual(['attach_cap', 'attach_apron']);
  });

  it('hangs every node off an earlier one, with root alone parentless', () => {
    const emitted = new Set<string>();
    for (const node of named.nodes) {
      if (node.name === 'root') {
        expect(node.parent).toBeNull();
        expect(node.part).toBeNull();
      } else {
        expect(node.parent, node.name).not.toBeNull();
        expect(emitted.has(node.parent as string), `${node.name} hangs off ${String(node.parent)}`).toBe(true);
      }
      emitted.add(node.name);
    }
    expect(named.nodes[0]?.name).toBe('root');
  });

  it('gives one material per declared slot, in the order the record lists them', () => {
    expect(named.materials.map((material) => material.name)).toEqual(NAMED_PREFAB.slots.map((slot) => slot.name));
    expect(named.materials.length).toBeLessThanOrEqual(BUDGET.slots);
  });

  it('carries the four morph targets on exactly two meshes, at the indices 06:71-76 fixes', () => {
    const meshes = named.nodes.filter((node) => (node.mesh?.morphTargets.length ?? 0) > 0);
    expect(meshes.map((node) => node.name).sort()).toEqual(['head', 'torso']);
    const emitted = meshes.flatMap((node) =>
      (node.mesh?.morphTargets ?? []).map((target) => ({ part: node.name, target: target.name, index: target.index })),
    );
    expect(emitted).toHaveLength(BUDGET.morphTargets);
    for (const expected of MORPH_TARGETS) {
      expect(emitted, `${expected.part}.${expected.target}`).toContainEqual({
        part: expected.part,
        target: expected.target,
        index: expected.index,
      });
    }
    // Index-stable per mesh: torso and head each start at 0, so the renderer may write
    // morphTargetInfluences[0] on either without a manifest.
    for (const node of meshes) {
      expect((node.mesh?.morphTargets ?? []).map((target) => target.index)).toEqual([0, 1]);
      expect(node.mesh?.weights).toEqual([0, 0]);
    }
  });

  it('offsets rather than scales: each target carries one vector per vertex', () => {
    const torso = named.nodes.find((node) => node.name === 'torso')?.mesh;
    expect(torso).toBeDefined();
    // glTF morph targets are per-vertex POSITION deltas, so a target that does not match
    // the primitive's vertex count would desynchronise every influence. `positions` is
    // already one entry per vertex (a box carries four per face for flat normals), which
    // is the count a target has to match.
    const vertexCount = torso?.geometry.positions.length ?? 0;
    expect(vertexCount).toBeGreaterThan(0);
    for (const target of torso?.morphTargets ?? []) expect(target.offsets).toHaveLength(vertexCount);
  });

  it('stands the rig on y=0 with the crown at least as high as declared', () => {
    expect(named.bounds.min[1]).toBe(0);
    expect(named.bounds.max[1]).toBeGreaterThanOrEqual(NAMED_PREFAB.proportions.heightMetres);
  });

  it('stays inside the triangle, node and slot budgets', () => {
    expect(named.triangles).toBeGreaterThan(0);
    expect(named.triangles).toBeLessThanOrEqual(BUDGET.namedTriangles);
    expect(generic.triangles).toBeLessThanOrEqual(BUDGET.genericTriangles);
    expect(named.nodes.length).toBeLessThanOrEqual(BUDGET.nodes);
  });

  it('passes the built-asset family for both tiers', () => {
    expect(checkBuiltAsset(named)).toEqual([]);
    expect(checkBuiltAsset(generic)).toEqual([]);
  });

  it('starts every generic piece hidden — 06:189 shares one bare body', () => {
    expect(generic.attachments.length).toBeGreaterThan(0);
    for (const attachment of generic.attachments) expect(attachment.defaultVisible).toBe(false);
  });
});

describe('checkBuiltAsset: the budget is a gate, not a warning', () => {
  const report = (mutate: (asset: BuiltAsset) => void): string => {
    const copy = structuredClone(named);
    mutate(copy);
    return checkBuiltAsset(copy)
      .map((issue) => issue.message)
      .join('\n');
  };

  it('reports a triangle count over the tier cap', () => {
    expect(report((asset) => (asset.triangles = BUDGET.namedTriangles + 1))).toMatch(
      /exceeds the named cap of 1500/,
    );
  });

  it('reports a foot floating off the floor', () => {
    expect(report((asset) => (asset.bounds = { min: [0, 0.05, 0], max: asset.bounds.max }))).toMatch(
      /must stand between its feet on y=0/,
    );
  });

  it('reports a morph target moved off its fixed index', () => {
    // Swapping the two names leaves `squash` sitting at index 1, which the renderer would
    // apply as a stretch. 06:71-76 fixes the index, so the check has to notice.
    const reported = report((asset) => {
      const targets = asset.nodes.find((node) => node.name === 'torso')?.mesh?.morphTargets;
      if (targets === undefined || targets.length < 2) throw new Error('fixture lost its torso targets');
      const swap = targets[0]!.name;
      targets[0]!.name = targets[1]!.name;
      targets[1]!.name = swap;
    });
    expect(reported).toMatch(/torso must carry target "squash" at index 0/);
  });

  it('reports a morph influence outside the 06:76 range', () => {
    const reported = report((asset) => {
      const mesh = asset.nodes.find((node) => node.name === 'torso')?.mesh;
      if (mesh === undefined || mesh === null) throw new Error('fixture lost its torso');
      mesh.weights[0] = 1.5;
    });
    expect(reported).toMatch(/influence 1\.5 on "squash" is outside \[0, 1\]/);
  });

  it('reports a child emitted before the parent it names', () => {
    const reported = report((asset) => {
      const index = asset.nodes.findIndex((node) => node.name === 'torso');
      const [torso] = asset.nodes.splice(index, 1);
      if (torso === undefined) throw new Error('fixture lost its torso');
      asset.nodes.unshift(torso);
    });
    // The check walks emission order and only knows what it has seen, so a node whose
    // parent comes later reads as a missing parent. Either wording is a failure, and both
    // mean the same thing to glTFLoader: a child pointing at a node that is not there yet.
    expect(reported).toMatch(/node "torso" names parent "hips", which does not exist/);
  });

  it('reports two materials sharing one name', () => {
    const reported = report((asset) => {
      const first = asset.materials[0];
      const second = asset.materials[1];
      if (first === undefined || second === undefined) throw new Error('fixture lost its materials');
      second.name = first.name;
    });
    expect(reported).toMatch(/material "skin" would be emitted twice/);
  });
});

describe('deriveHeights: the sizes a prefab does not state', () => {
  const p = NAMED_PREFAB.proportions;

  it('keeps the foot no taller than it is wide', () => {
    const { footWidth, footHeight } = deriveHeights(p);
    expect(footHeight).toBeLessThanOrEqual(footWidth);
    expect(footHeight).toBeGreaterThan(0);
  });

  it('puts the hip line at sole + lower leg + upper leg', () => {
    const { footHeight, hipY } = deriveHeights(p);
    expect(hipY).toBeCloseTo(footHeight + p.legLowerMetres + p.legUpperMetres, 10);
  });

  it('leaves no neck gap for the fixture, whose height is the part sum plus the sole', () => {
    expect(deriveHeights(p).neckGap).toBeCloseTo(0, 10);
  });

  it('reports a negative neck gap when the declared height falls short of the parts', () => {
    expect(deriveHeights({ ...p, heightMetres: p.heightMetres - 0.3 }).neckGap).toBeLessThan(0);
  });
});

describe('colour and slot mapping', () => {
  it('decodes sRGB hex into linear factors, black at 0 and white at 1', () => {
    expect(hexToLinearRgba('#000000').slice(0, 3)).toEqual([0, 0, 0]);
    const white = hexToLinearRgba('#ffffff');
    expect([white[0], white[1], white[2]]).toEqual([1, 1, 1]);
    // Linear space is below sRGB code above the knee, which is the difference between a
    // factor Three can upload raw and a hex string it cannot.
    expect((hexToLinearRgba('#808080')[0] as number) < 0x80 / 255).toBe(true);
    expect(hexToLinearRgba('#151515')[3]).toBe(1);
  });

  it('rejects a colour the prefab schema does not accept', () => {
    expect(() => hexToLinearRgba('white')).toThrow(/color must be #RRGGBB/);
    expect(() => hexToLinearRgba('#fff')).toThrow(/color must be #RRGGBB/);
  });

  it('gives every base part a declared slot by vocabulary match', () => {
    const declared = ['skin', 'jersey', 'shoe'];
    expect(slotForPart('head', declared)).toBe('skin');
    expect(slotForPart('hand_l', declared)).toBe('skin');
    expect(slotForPart('torso', declared)).toBe('jersey');
    expect(slotForPart('foot_l', declared)).toBe('shoe');
    // 06:64's fallback: nothing to match, so skin carries the body rather than a gap.
    expect(slotForPart('attach_cap', ['jumpsuit', 'skin'])).toBe('skin');
  });
});

describe('validation families 3 and 5', () => {
  it('accepts both fixtures, which is the precondition for every test below', () => {
    expect(checkRecordUniqueness(namedAsset(), NAMED_PREFAB)).toEqual([]);
    expect(checkAttachmentResolution(namedAsset(), NAMED_PREFAB)).toEqual([]);
    expect(checkRecordUniqueness(genericAsset(), GENERIC_PREFAB)).toEqual([]);
    expect(checkAttachmentResolution(genericAsset(), GENERIC_PREFAB)).toEqual([]);
  });

  it('names the attachment whose socket is not in the vocabulary', () => {
    const bad = { id: 'char.bad_socket', prefab: BAD_SOCKET_PREFAB };
    const issues = checkAttachmentResolution(bad, BAD_SOCKET_PREFAB);
    expect(issues).toHaveLength(1);
    expect(issues[0]?.path).toBe('attachments[0].socket');
    expect(issues[0]?.message).toMatch(/"side" is not a socket/);
  });

  it('catches two slots sharing a name, which char.schema.json:270 leaves to this layer', () => {
    const dupe = { id: 'char.duplicate_slot', prefab: DUPLICATE_SLOT_PREFAB };
    const issues = checkRecordUniqueness(dupe, DUPLICATE_SLOT_PREFAB);
    expect(issues.map((issue) => issue.message)).toContain('slot "skin" is declared more than once');
  });

  it('rejects a rig or prefab version charpipe cannot build', () => {
    const prefab = { ...NAMED_PREFAB, rig: 'quadruped_v1', version: 2 };
    const issues = checkRecordUniqueness({ id: 'char.wrong_rig', prefab }, prefab);
    expect(issues.map((issue) => issue.path).sort()).toEqual(['rig', 'version']);
  });
});

describe('genericBaseKey: what makes two records one body', () => {
  it('collapses two generics that share rig, proportions and slots', () => {
    expect(genericBaseKey(GENERIC_TWIN_PREFAB)).toBe(genericBaseKey(GENERIC_PREFAB));
  });

  it('ignores the variation menu, which belongs to the record, not the body', () => {
    expect(GENERIC_TWIN_PREFAB.variation).not.toEqual(GENERIC_PREFAB.variation);
  });

  it('separates bodies whose proportions differ by one millimetre', () => {
    const tweaked = {
      ...GENERIC_PREFAB,
      proportions: {
        ...GENERIC_PREFAB.proportions,
        legUpperMetres: GENERIC_PREFAB.proportions.legUpperMetres + 0.001,
      },
    };
    expect(genericBaseKey(tweaked)).not.toBe(genericBaseKey(GENERIC_PREFAB));
  });

  it('ignores slot order but not slot colour', () => {
    expect(genericBaseKey({ ...GENERIC_PREFAB, slots: [...GENERIC_PREFAB.slots].reverse() })).toBe(
      genericBaseKey(GENERIC_PREFAB),
    );
    const recoloured = {
      ...GENERIC_PREFAB,
      slots: GENERIC_PREFAB.slots.map((slot, index) => (index === 0 ? { ...slot, color: '#112233' } : slot)),
    };
    expect(genericBaseKey(recoloured)).not.toBe(genericBaseKey(GENERIC_PREFAB));
  });

  it('never puts a named body in the same bucket as a generic one', () => {
    expect(genericBaseKey(NAMED_PREFAB)).not.toBe(genericBaseKey(GENERIC_PREFAB));
  });
});
