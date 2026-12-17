/**
 * The `.glb` writer: framing, key order, determinism, and the negative half of the
 * file contract (CHRP-001).
 *
 * The reader under test is charpipe's own — the packet asks for the JSON chunk to
 * "round-trip through the package's own reader", and `char:check` has to read a
 * committed file back with the same code it wrote it with, or a drift report would be
 * a diff between two different parsers.
 */

import { createHash } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { buildAsset } from './builder.ts';
import { NAMED_PREFAB } from './fixtures.ts';
import {
  CHUNK_BIN,
  CHUNK_JSON,
  GLB_MAGIC,
  GLB_VERSION,
  assertFeatureFree,
  buildGltfRoot,
  emitGlb,
  readGlb,
  stableStringify,
  writeGlb,
  type GltfRoot,
} from './gltf.ts';

const asset = buildAsset({
  assetId: 'char.fixture_named',
  fileBase: 'fixture_named',
  sourceRecords: ['char.fixture_named'],
  prefab: NAMED_PREFAB,
});

const glb = emitGlb(asset);
const parsed = readGlb(glb);
const root = parsed.json as unknown as GltfRoot;

/** Vector3s an accessor points at, read straight out of the BIN chunk. */
function readVec3s(accessorIndex: number): Float32Array {
  const accessor = root.accessors[accessorIndex];
  const view = accessor === undefined ? undefined : root.bufferViews[accessor.bufferView];
  if (accessor === undefined || view === undefined) throw new Error(`accessor ${String(accessorIndex)} is missing`);
  const byteOffset = parsed.bin.byteOffset + view.byteOffset + (accessor.byteOffset ?? 0);
  return new Float32Array(parsed.bin.buffer, byteOffset, accessor.count * 3);
}

function u32(at: number): number {
  return new DataView(glb.buffer, glb.byteOffset, glb.byteLength).getUint32(at, true);
}

describe('the GLB container', () => {
  it('frames the two chunks the spec requires, each on a 4-byte boundary', () => {
    expect(u32(0)).toBe(GLB_MAGIC);
    expect(u32(4)).toBe(GLB_VERSION);
    expect(u32(8)).toBe(glb.length);
    const jsonLength = u32(12);
    expect(u32(16)).toBe(CHUNK_JSON);
    expect(jsonLength % 4).toBe(0);
    const binHeader = 20 + jsonLength;
    expect(u32(binHeader + 4)).toBe(CHUNK_BIN);
    expect(u32(binHeader) % 4).toBe(0);
    expect(20 + jsonLength + 8 + u32(binHeader)).toBe(glb.length);
  });

  it('round-trips its JSON chunk through its own reader', () => {
    expect(root.asset.version).toBe('2.0');
    expect(root.nodes.length).toBe(asset.nodes.length);
    expect(root.materials.map((material) => material.name)).toEqual(asset.materials.map((m) => m.name));
    expect(root.buffers[0]?.byteLength).toBe(parsed.bin.length);
  });

  it('carries one scene whose only entry is the root node', () => {
    expect(root.scene).toBe(0);
    expect(root.scenes).toHaveLength(1);
    expect(root.scenes[0]?.nodes).toEqual([0]);
    expect(root.nodes[0]?.name).toBe('root');
    expect(root.nodes[0]?.children).toContain(1);
  });

  it('emits nodes in the binder-visible order, with the builder translations verbatim', () => {
    expect(root.nodes.map((node) => node.name)).toEqual(asset.nodes.map((node) => node.name));
    for (const [index, node] of asset.nodes.entries()) {
      expect(root.nodes[index]?.translation).toEqual(node.translation);
    }
  });

  it('rejects a file that is not one it wrote', () => {
    expect(() => readGlb(new Uint8Array(4))).toThrow(/glb is only 4 bytes/);
    const corrupt = new Uint8Array(glb);
    corrupt[0] = 0x00;
    expect(() => readGlb(corrupt)).toThrow(/glb magic/);
    const short = new Uint8Array(glb);
    const header = new DataView(short.buffer);
    header.setUint32(8, short.length - 1, true);
    expect(() => readGlb(short)).toThrow(/header declares/);
  });
});

describe('determinism, the clause 06:86 makes testable', () => {
  it('emits the same bytes twice for the same prefab', () => {
    const again = emitGlb(
      buildAsset({
        assetId: 'char.fixture_named',
        fileBase: 'fixture_named',
        sourceRecords: ['char.fixture_named'],
        prefab: NAMED_PREFAB,
      }),
    );
    expect(again.length).toBe(glb.length);
    const hashOf = (bytes: Uint8Array): string => createHash('sha256').update(bytes).digest('hex');
    expect(hashOf(again)).toBe(hashOf(glb));
  });

  it('sorts object keys and leaves array order alone', () => {
    expect(stableStringify({ b: 1, a: { d: 1, c: 2 } })).toBe('{"a":{"c":2,"d":1},"b":1}');
    // Node, mesh and accessor indices are the contract, so arrays must not be reordered.
    expect(stableStringify([3, 1, 2])).toBe('[3,1,2]');
    expect(stableStringify({ a: 1, b: undefined })).toBe('{"a":1}');
  });

  it('keys the JSON chunk in sorted order on disk', () => {
    const keys = Object.keys(root);
    expect(keys).toEqual([...keys].sort());
  });

  it('writes no float that is not the quantised one', () => {
    const first = asset.nodes.find((node) => node.mesh !== null);
    const positions = first?.mesh?.geometry.positions ?? [];
    const accessor = root.meshes[0]?.primitives[0]?.attributes.POSITION;
    expect(accessor).toBeDefined();
    const read = readVec3s(accessor ?? 0);
    for (const [index, position] of positions.entries()) {
      for (const axis of [0, 1, 2] as const) {
        expect(read[index * 3 + axis]).toBeCloseTo(position[axis], 5);
      }
    }
  });
});

describe('accessors, targets and materials', () => {
  it('gives POSITION the min/max glTF requires and NORMAL none', () => {
    const primitive = root.meshes[0]?.primitives[0];
    expect(primitive).toBeDefined();
    const position = root.accessors[primitive?.attributes.POSITION ?? -1];
    const normal = root.accessors[primitive?.attributes.NORMAL ?? -1];
    expect(position?.min).toHaveLength(3);
    expect(position?.max).toHaveLength(3);
    expect(normal?.min).toBeUndefined();
    expect(position?.componentType).toBe(5126); // FLOAT
    expect(normal?.componentType).toBe(5126);
    const indexAccessor = root.accessors[primitive?.indices ?? -1];
    expect(indexAccessor?.type).toBe('SCALAR');
  });

  it('bounds the POSITION accessor to the geometry it points at', () => {
    const positions = asset.nodes.find((node) => node.mesh !== null)?.mesh?.geometry.positions ?? [];
    const accessorIndex = root.meshes[0]?.primitives[0]?.attributes.POSITION ?? -1;
    const accessor = root.accessors[accessorIndex];
    const read = readVec3s(accessorIndex);
    const low: [number, number, number] = [Infinity, Infinity, Infinity];
    const high: [number, number, number] = [-Infinity, -Infinity, -Infinity];
    for (const position of positions) {
      for (const axis of [0, 1, 2] as const) {
        low[axis] = Math.min(low[axis], position[axis]);
        high[axis] = Math.max(high[axis], position[axis]);
      }
    }
    for (const axis of [0, 1, 2] as const) {
      expect(accessor?.min?.[axis]).toBeCloseTo(low[axis], 5);
      expect(accessor?.max?.[axis]).toBeCloseTo(high[axis], 5);
    }
    expect(read).toHaveLength(positions.length * 3);
  });

  it('carries the four morph targets as POSITION offsets sized to their primitive', () => {
    const morphed = root.meshes.filter((mesh) => (mesh.primitives[0]?.targets?.length ?? 0) > 0);
    expect(morphed.map((mesh) => mesh.name).sort()).toEqual(['head', 'torso']);
    const torso = morphed.find((mesh) => mesh.name === 'torso');
    const targets = torso?.primitives[0]?.targets ?? [];
    expect(targets).toHaveLength(2);
    // A target is a per-vertex POSITION delta, so its count has to match the primitive's,
    // or every influence desynchronises from the geometry it deforms.
    const positionCount = root.accessors[torso?.primitives[0]?.attributes.POSITION ?? -1]?.count;
    for (const target of targets) {
      expect(Object.keys(target)).toEqual(['POSITION']);
      const targetIndex = target.POSITION;
      if (targetIndex === undefined) throw new Error('a morph target lost its POSITION accessor');
      expect(root.accessors[targetIndex]?.count).toBe(positionCount);
      expect(root.accessors[targetIndex]?.min).toHaveLength(3);
    }
  });

  it('lists the target names in the mesh extras Three.js reads', () => {
    const { root: built } = buildGltfRoot(asset);
    expect(built.meshes.find((mesh) => mesh.name === 'torso')?.extras).toEqual({ targetNames: ['squash', 'stretch'] });
    expect(built.meshes.find((mesh) => mesh.name === 'head')?.extras).toEqual({ targetNames: ['blink', 'mouth_open'] });
  });

  it('gives a morphed node weights parallel to its targets, and nothing elsewhere', () => {
    const { root: built } = buildGltfRoot(asset);
    expect(built.nodes.find((node) => node.name === 'hips')?.weights).toBeUndefined();
    expect(built.nodes.find((node) => node.name === 'head')?.weights).toEqual([0, 0]);
  });

  it('ships flat PBR materials with no textures of any kind', () => {
    for (const [index, material] of root.materials.entries()) {
      const raw = material as unknown as Record<string, unknown>;
      expect(raw['emissiveTexture']).toBeUndefined();
      expect(raw['normalTexture']).toBeUndefined();
      expect(raw['occlusionTexture']).toBeUndefined();
      expect(raw['alphaMode']).toBeUndefined();
      expect(material.pbrMetallicRoughness.metallicFactor).toBe(0);
      expect(material.pbrMetallicRoughness.baseColorFactor).toHaveLength(4);
      // Linear, not sRGB: a designer writes a hex code and the renderer gets a factor it
      // can upload raw. Linear is always below the code above the sRGB knee.
      const slot = NAMED_PREFAB.slots[index];
      const srgbRed = Number.parseInt((slot?.color ?? '#000000').slice(1, 3), 16) / 255;
      expect((material.pbrMetallicRoughness.baseColorFactor[0] ?? 0) < srgbRed).toBe(true);
    }
  });
});

describe('assertFeatureFree: the negative half of 06:57-58', () => {
  const withExtra = (key: string, value: unknown): unknown => ({ ...buildGltfRoot(asset).root, [key]: value });

  for (const key of [
    'textures',
    'images',
    'samplers',
    'animations',
    'skins',
    'extensionsUsed',
    'extensionsRequired',
    'cameras',
  ]) {
    it(`rejects a document carrying "${key}"`, () => {
      expect(() => assertFeatureFree(withExtra(key, [{}]))).toThrow(new RegExp(`glb may not carry "${key}"`));
    });
  }

  it('rejects a buffer with an external uri, which would stop the glb being self-contained', () => {
    expect(() => assertFeatureFree(withExtra('buffers', [{ byteLength: 4, uri: 'body.bin' }]))).toThrow(/"uri"/);
  });

  it('accepts the document this writer actually makes', () => {
    expect(() => assertFeatureFree(buildGltfRoot(asset).root)).not.toThrow();
  });

  it('refuses to write when the triangle count the asset claims is not the count it carries', () => {
    expect(() => emitGlb({ ...asset, triangles: asset.triangles + 1 })).toThrow(/claims .* triangles, glTF carries/);
  });

  it('frames whatever it is handed, so the container does not depend on the builder', () => {
    const { root: minimal } = buildGltfRoot(asset);
    const bytes = writeGlb(minimal, new Uint8Array(0));
    expect(readGlb(bytes).json).toEqual(JSON.parse(stableStringify(minimal)));
  });
});

