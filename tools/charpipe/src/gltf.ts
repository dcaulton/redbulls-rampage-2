/**
 * glTF 2.0 binary writer (CHRP-001).
 *
 * `docs/packets/CHRP-001.md:51` states the file contract: one scene, one root at
 * `y = 0`, metres, Y-up, +Z forward, `pbrMetallicRoughness.baseColorFactor` per
 * slot, and no textures, animations, extensions or skins. The writer upholds the
 * negative half of that by construction — nothing here can emit a `textures`
 * array — and `assertFeatureFree` re-checks the finished document so a future
 * edit that adds one fails a test rather than shipping.
 *
 * The tool never imports Three.js (`07:25`): it writes bytes, it does not render.
 *
 * ## Determinism
 *
 * `06:87-88` lists the knobs: no timestamps, fixed `asset.generator`, closed
 * vocabulary insertion order, floats quantised to 1e-4, sorted JSON keys. The
 * writer contributes the last three: `stableStringify` sorts every object key, so
 * the JSON chunk does not depend on the order fields were written in, and every
 * number that reaches the binary chunk has already been through `quantise` in
 * `geometry.ts`. The header records no clock, so the same input produces the same
 * bytes and therefore the same sha256 in the sidecar.
 */

import { GENERATOR, type BuiltAsset, type RigNode } from './builder.ts';
import { triangleCount, type Vec3 } from './geometry.ts';

export const GLB_MAGIC = 0x4654_6c67; // "glTF"
export const GLB_VERSION = 2;
export const CHUNK_JSON = 0x4e4f_534a; // "JSON"
export const CHUNK_BIN = 0x004e_4942; // "BIN\0"

/** glTF accessor component types. */
const COMPONENT_UNSIGNED_SHORT = 5123;
const COMPONENT_UNSIGNED_INT = 5125;
const COMPONENT_FLOAT = 5126;

/** glTF bufferView targets. */
const TARGET_ARRAY_BUFFER = 34962;
const TARGET_ELEMENT_ARRAY_BUFFER = 34963;

export interface GltfAccessor {
  bufferView: number;
  byteOffset: number;
  componentType: number;
  count: number;
  type: 'SCALAR' | 'VEC3';
  min?: number[];
  max?: number[];
}

export interface GltfBufferView {
  buffer: number;
  byteOffset: number;
  byteLength: number;
  target: number;
}

export interface GltfMaterial {
  name: string;
  pbrMetallicRoughness: {
    baseColorFactor: [number, number, number, number];
    metallicFactor: number;
    roughnessFactor: number;
  };
}

export interface GltfPrimitive {
  attributes: Record<string, number>;
  indices: number;
  material: number;
  targets?: Record<string, number>[];
}

export interface GltfMesh {
  name: string;
  primitives: GltfPrimitive[];
  extras: { targetNames: string[] };
}

export interface GltfNode {
  name: string;
  translation: Vec3;
  children?: number[];
  mesh?: number;
  weights?: number[];
}

export interface GltfRoot {
  asset: { version: '2.0'; generator: string };
  scene: number;
  scenes: { name: string; nodes: number[] }[];
  nodes: GltfNode[];
  meshes: GltfMesh[];
  materials: GltfMaterial[];
  accessors: GltfAccessor[];
  bufferViews: GltfBufferView[];
  buffers: { byteLength: number }[];
}

/**
 * JSON.stringify with every object key sorted.
 *
 * `06:88` asks for sorted keys. Object key order in this file comes from literal
 * field order, which is stable for a given source file, but `Map`-built objects
 * and future refactors would not be — sorting makes determinism a property of the
 * output rather than of the code shape. Array order is deliberately left alone:
 * node, mesh and accessor order is the contract.
 */
export function stableStringify(value: unknown): string {
  if (value === null || typeof value !== 'object') return JSON.stringify(value);
  if (Array.isArray(value)) return `[${value.map((item) => stableStringify(item)).join(',')}]`;
  const entries = Object.entries(value as Record<string, unknown>)
    .filter(([, item]) => item !== undefined)
    .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
  return `{${entries.map(([key, item]) => `${JSON.stringify(key)}:${stableStringify(item)}`).join(',')}}`;
}

/** Append-only binary buffer; every section is aligned to a 4-byte boundary. */
class BinaryBuffer {
  private readonly parts: Uint8Array[] = [];
  private byteLength = 0;

  private align(): void {
    const remainder = this.byteLength % 4;
    if (remainder !== 0) {
      const padding = new Uint8Array(4 - remainder);
      this.parts.push(padding);
      this.byteLength += padding.length;
    }
  }

  float32(values: readonly number[]): { byteOffset: number; byteLength: number } {
    this.align();
    const byteOffset = this.byteLength;
    const bytes = new Uint8Array(new Float32Array(values).buffer);
    this.parts.push(bytes);
    this.byteLength += bytes.length;
    return { byteOffset, byteLength: bytes.length };
  }

  indices(values: readonly number[]): { byteOffset: number; byteLength: number; componentType: number } {
    this.align();
    const byteOffset = this.byteLength;
    const wide = values.some((value) => value > 0xff_ff);
    const bytes = new Uint8Array(
      wide ? new Uint32Array(values).buffer : new Uint16Array(values).buffer,
    );
    this.parts.push(bytes);
    this.byteLength += bytes.length;
    return { byteOffset, byteLength: bytes.length, componentType: wide ? COMPONENT_UNSIGNED_INT : COMPONENT_UNSIGNED_SHORT };
  }

  get size(): number {
    return this.byteLength;
  }

  toBytes(): Uint8Array {
    const out = new Uint8Array(this.byteLength);
    let cursor = 0;
    for (const part of this.parts) {
      out.set(part, cursor);
      cursor += part.length;
    }
    return out;
  }
}

function minMax(values: readonly number[]): { min: number[]; max: number[] } {
  const min = [Infinity, Infinity, Infinity];
  const max = [-Infinity, -Infinity, -Infinity];
  for (let index = 0; index + 2 < values.length; index += 3) {
    for (let axis = 0; axis < 3; axis += 1) {
      const value = values[index + axis] ?? 0;
      if (value < (min[axis] ?? Infinity)) min[axis] = value;
      if (value > (max[axis] ?? -Infinity)) max[axis] = value;
    }
  }
  return { min, max };
}

function flatten(vectors: readonly Vec3[]): number[] {
  const out: number[] = [];
  for (const vector of vectors) out.push(vector[0], vector[1], vector[2]);
  return out;
}

/**
 * The glTF document and its binary chunk for one built asset.
 *
 * Node order is `asset.nodes` order verbatim — that list is already the fixed
 * emission order from `builder.ts`, and glTF node indices are what the binder
 * sidecar's `nodes[]` list refers to, so reordering here would break the contract
 * the renderer reads. Meshes are numbered in the same pass, over only the nodes
 * that carry geometry, so mesh indices are stable across runs.
 */
export function buildGltfRoot(asset: BuiltAsset): { root: GltfRoot; bin: Uint8Array } {
  const buffer = new BinaryBuffer();
  const accessors: GltfAccessor[] = [];
  const bufferViews: GltfBufferView[] = [];
  const meshes: GltfMesh[] = [];
  const meshIndexOf = new Map<string, number>();

  const addView = (placement: { byteOffset: number; byteLength: number }, elementArray: boolean): number => {
    bufferViews.push({
      buffer: 0,
      byteOffset: placement.byteOffset,
      byteLength: placement.byteLength,
      target: elementArray ? TARGET_ELEMENT_ARRAY_BUFFER : TARGET_ARRAY_BUFFER,
    });
    return bufferViews.length - 1;
  };

  const addVec3 = (values: readonly number[], count: number, withBounds: boolean): number => {
    const view = addView(buffer.float32(values), false);
    accessors.push({
      bufferView: view,
      byteOffset: 0,
      componentType: COMPONENT_FLOAT,
      count,
      type: 'VEC3',
      ...(withBounds ? minMax(values) : {}),
    });
    return accessors.length - 1;
  };

  for (const node of asset.nodes) {
    const spec = node.mesh;
    if (spec === null) continue;
    const positions = flatten(spec.geometry.positions);
    const normals = flatten(spec.geometry.normals);
    const positionAccessor = addVec3(positions, spec.geometry.positions.length, true);
    const normalAccessor = addVec3(normals, spec.geometry.normals.length, false);
    const indexPlacement = buffer.indices(spec.geometry.indices);
    const indexView = addView(indexPlacement, true);
    const indexAccessor = accessors.length;
    accessors.push({
      bufferView: indexView,
      byteOffset: 0,
      componentType: indexPlacement.componentType,
      count: spec.geometry.indices.length,
      type: 'SCALAR',
    });
    // Morph targets are POSITION offsets only in v1 — no normal or tangent
    // targets, which is the trade-off Q5 records (`06:75`).
    const targets = spec.morphTargets.map((target) => {
      const offsets = flatten(target.offsets);
      return { POSITION: addVec3(offsets, target.offsets.length, true) };
    });
    meshes.push({
      name: spec.name,
      primitives: [
        {
          attributes: { POSITION: positionAccessor, NORMAL: normalAccessor },
          indices: indexAccessor,
          material: spec.materialIndex,
          ...(targets.length > 0 ? { targets } : {}),
        },
      ],
      // `extras.targetNames` is the reading Three.js' GLTFLoader uses. The binder
      // stays the authority (RNDR-002 must not re-derive names from node names),
      // but a preview that only has the glb can still label its sliders.
      extras: { targetNames: spec.morphTargets.map((target) => target.name) },
    });
    meshIndexOf.set(spec.name, meshes.length - 1);
  }

  const childIndices = new Map<string, number[]>();
  asset.nodes.forEach((node, index) => {
    if (node.parent === null) return;
    const siblings = childIndices.get(node.parent);
    if (siblings === undefined) childIndices.set(node.parent, [index]);
    else siblings.push(index);
  });

  const nodes: GltfNode[] = asset.nodes.map((node: RigNode) => {
    const gltfNode: GltfNode = { name: node.name, translation: node.translation };
    const children = childIndices.get(node.name);
    if (children !== undefined && children.length > 0) gltfNode.children = [...children];
    if (node.mesh !== null) {
      const meshIndex = meshIndexOf.get(node.mesh.name);
      if (meshIndex === undefined) throw new Error(`no mesh emitted for node "${node.name}"`);
      gltfNode.mesh = meshIndex;
      if (node.mesh.weights.length > 0) gltfNode.weights = [...node.mesh.weights];
    }
    return gltfNode;
  });

  const root: GltfRoot = {
    asset: { version: '2.0', generator: GENERATOR },
    scene: 0,
    // Exactly one scene whose only entry is node 0 — the contract's "one scene,
    // one root" (`docs/packets/CHRP-001.md:51`).
    scenes: [{ name: asset.fileBase, nodes: [0] }],
    nodes,
    meshes,
    materials: asset.materials.map((material) => ({
      name: material.name,
      pbrMetallicRoughness: {
        baseColorFactor: material.baseColorFactor,
        metallicFactor: material.metallicFactor,
        roughnessFactor: material.roughnessFactor,
      },
    })),
    accessors,
    bufferViews,
    // No `uri`: the bytes are this file's own BIN chunk, not a sidecar file.
    buffers: [{ byteLength: buffer.size }],
  };
  return { root, bin: buffer.toBytes() };
}

/** Pad a chunk to the 4-byte boundary glTF requires. */
function pad(bytes: Uint8Array, fill: number): Uint8Array {
  const remainder = bytes.length % 4;
  if (remainder === 0) return bytes;
  const out = new Uint8Array(bytes.length + (4 - remainder));
  out.set(bytes);
  out.fill(fill, bytes.length);
  return out;
}

/** Frame a glTF document and its binary chunk as a `.glb`. */
export function writeGlb(root: GltfRoot, bin: Uint8Array): Uint8Array {
  const jsonBytes = new TextEncoder().encode(stableStringify(root));
  const jsonChunk = pad(jsonBytes, 0x20); // JSON chunks pad with spaces
  const binChunk = pad(bin, 0x00); // binary chunks pad with zeros
  const totalLength = 12 + 8 + jsonChunk.length + 8 + binChunk.length;

  const out = new Uint8Array(totalLength);
  const view = new DataView(out.buffer);
  view.setUint32(0, GLB_MAGIC, true);
  view.setUint32(4, GLB_VERSION, true);
  view.setUint32(8, totalLength, true);
  view.setUint32(12, jsonChunk.length, true);
  view.setUint32(16, CHUNK_JSON, true);
  out.set(jsonChunk, 20);
  const binHeader = 20 + jsonChunk.length;
  view.setUint32(binHeader, binChunk.length, true);
  view.setUint32(binHeader + 4, CHUNK_BIN, true);
  out.set(binChunk, binHeader + 8);
  return out;
}

export interface ReadGlb {
  json: Record<string, unknown>;
  bin: Uint8Array;
}

/**
 * Parse a `.glb` far enough to compare and re-hash it.
 *
 * `char:check` has to read a committed file back to report a drift, and the
 * packet's round-trip acceptance test ("the glb's JSON chunk round-trips through
 * the package's own reader") needs the same reader. Deliberately minimal: charpipe
 * is a writer, not an importer, and `06:99` forbids importing an external glb.
 */
export function readGlb(bytes: Uint8Array): ReadGlb {
  if (bytes.length < 20) throw new Error(`glb is only ${String(bytes.length)} bytes`);
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const magic = view.getUint32(0, true);
  if (magic !== GLB_MAGIC) throw new Error(`glb magic is 0x${magic.toString(16)}, expected "glTF"`);
  const version = view.getUint32(4, true);
  if (version !== GLB_VERSION) throw new Error(`glb version ${String(version)} is not 2`);
  const declaredLength = view.getUint32(8, true);
  if (declaredLength !== bytes.length) {
    throw new Error(`glb header declares ${String(declaredLength)} bytes, file is ${String(bytes.length)}`);
  }
  const jsonLength = view.getUint32(12, true);
  const jsonType = view.getUint32(16, true);
  if (jsonType !== CHUNK_JSON) throw new Error(`first chunk is 0x${jsonType.toString(16)}, expected JSON`);
  const json = JSON.parse(new TextDecoder().decode(bytes.subarray(20, 20 + jsonLength))) as Record<string, unknown>;

  const binHeader = 20 + jsonLength;
  // Annotated, not inferred: `new Uint8Array(0)` alone pins the variable to
  // `Uint8Array<ArrayBuffer>`, and the `subarray` below hands back the ArrayBufferLike
  // variant, which TS will not let narrow.
  let bin: Uint8Array = new Uint8Array(0);
  if (binHeader < bytes.length) {
    const binLength = view.getUint32(binHeader, true);
    const binType = view.getUint32(binHeader + 4, true);
    if (binType !== CHUNK_BIN) throw new Error(`second chunk is 0x${binType.toString(16)}, expected BIN`);
    bin = bytes.subarray(binHeader + 8, binHeader + 8 + binLength);
  }
  return { json, bin };
}

/**
 * The negative half of the file contract, asserted rather than assumed.
 *
 * Nothing in this writer can produce a texture, an animation or a skin, but "the
 * tool is the sole producer of `.glb`" is only worth something if the guarantee
 * survives the next person to edit it. A textual sweep suffices: none of these
 * keys appears anywhere else in a document this writer makes.
 */
const FORBIDDEN_KEYS: readonly string[] = [
  'textures',
  'images',
  'samplers',
  'animations',
  'skins',
  'extensionsUsed',
  'extensionsRequired',
  'uri',
  'cameras',
];

export function assertFeatureFree(root: unknown): void {
  const text = stableStringify(root);
  for (const key of FORBIDDEN_KEYS) {
    if (text.includes(`"${key}"`)) {
      throw new Error(`glb may not carry "${key}" — v1 is untextured, unanimated and extension-free (06:57-58)`);
    }
  }
}

/** Build, check and frame one asset. This is what the CLI writes to disk. */
export function emitGlb(asset: BuiltAsset): Uint8Array {
  const { root, bin } = buildGltfRoot(asset);
  assertFeatureFree(root);
  const triangles = asset.nodes.reduce(
    (sum, node) => sum + (node.mesh === null ? 0 : triangleCount(node.mesh.geometry)),
    0,
  );
  if (triangles !== asset.triangles) {
    throw new Error(
      `${asset.assetId}: asset claims ${String(asset.triangles)} triangles, glTF carries ${String(triangles)}`,
    );
  }
  return writeGlb(root, bin);
}
