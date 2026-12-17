/**
 * Binder sidecar (CHRP-001).
 *
 * The sidecar is the half of the deliverable `RNDR-002` and `DSGN-002` actually
 * read. It exists because a `.glb` cannot carry this repo's semantics: glTF has
 * materials but no *slots* (the tint handles a renderer writes when a designer
 * changes a hex), no *parts* (which node is `torso`, so a squash influence lands
 * on the right mesh), and no wardrobe (which `attach_*` node is a cap, and whether
 * it starts on). The packet makes the shape a contract
 * (`docs/packets/CHRP-001.md:42`), and `08`'s note for this packet is blunt about
 * why it is repeated rather than inferred: "`RNDR-002` reads `slots`, `morphs` and
 * `attachments` from it and must never re-derive them from node names."
 *
 * `sha256` is the hash of the `.glb` written beside this file. It is what lets a
 * consumer prove the pair came from one run rather than one file having been
 * hand-edited, and it is what CHRP-002's `char:check` will compare.
 */

import { createHash } from 'node:crypto';
import { GENERATOR, MORPH_TARGETS, type BuiltAsset } from './builder.ts';
import { stableStringify } from './gltf.ts';
import type { Bounds, Vec3 } from './geometry.ts';

export interface BinderNode {
  name: string;
  /** Null only for `root`, which is a frame, not a part. */
  part: string | null;
}

export interface BinderSlot {
  slot: string;
  /** Index into the glb's `materials[]` — the renderer's tint handle. */
  materialIndex: number;
}

export interface BinderMorph {
  part: string;
  target: string;
  /** Index within that part's own mesh, never a global index. */
  index: number;
  /** The prefab's declared default influence. */
  defaultWeight: number;
}

export interface BinderAttachment {
  piece: string;
  node: string;
  defaultVisible: boolean;
}

export interface BinderSidecar {
  schemaVersion: 1;
  assetId: string;
  /** Every `char.*` record id folded into this asset — one per file in v1. */
  sourceRecords: string[];
  rig: string;
  tier: 'named' | 'generic';
  nodes: BinderNode[];
  slots: BinderSlot[];
  morphs: BinderMorph[];
  attachments: BinderAttachment[];
  bounds: Bounds;
  triangles: number;
  /** sha256 of the sibling `.glb`, lowercase hex. */
  sha256: string;
  generatedBy: string;
}

export function sha256Hex(bytes: Uint8Array): string {
  return createHash('sha256').update(bytes).digest('hex');
}

/**
 * Assemble the sidecar for one built asset and its finished glb bytes.
 *
 * Every list is emitted in the builder's fixed order, never in `Map` order, so the
 * JSON is stable. `slots` walks the asset's materials because that array *is* the
 * glb's `materials[]` — the index equality is the entire point of the entry.
 *
 * `morphs` re-reads the contract table instead of trusting the mesh: a target that
 * arrived at an index the contract does not fix for it is a builder bug, and it is
 * better to die here than to publish a sidecar that teaches the renderer to write
 * `morphTargetInfluences[0]` on the wrong face.
 */
export function buildBinder(asset: BuiltAsset, glb: Uint8Array): BinderSidecar {
  const morphs: BinderMorph[] = [];
  for (const node of asset.nodes) {
    if (node.mesh === null || node.mesh.morphTargets.length === 0) continue;
    const expected = MORPH_TARGETS.filter((entry) => entry.part === node.part);
    for (const target of node.mesh.morphTargets) {
      const declaration = expected.find((entry) => entry.index === target.index);
      if (declaration === undefined || declaration.target !== target.name) {
        throw new Error(
          `${node.name}: target "${target.name}" at index ${String(target.index)} is not what the contract fixes`,
        );
      }
      morphs.push({
        part: node.part as string,
        target: target.name,
        index: target.index,
        defaultWeight: node.mesh.weights[target.index] ?? 0,
      });
    }
  }

  return {
    schemaVersion: 1,
    assetId: asset.assetId,
    sourceRecords: [...asset.sourceRecords],
    rig: asset.rig,
    tier: asset.tier,
    nodes: asset.nodes.map((node) => ({ name: node.name, part: node.part })),
    slots: asset.materials.map((material, materialIndex) => ({ slot: material.name, materialIndex })),
    morphs,
    attachments: asset.attachments.map((attachment) => ({ ...attachment })),
    bounds: {
      min: [asset.bounds.min[0], asset.bounds.min[1], asset.bounds.min[2]] as Vec3,
      max: [asset.bounds.max[0], asset.bounds.max[1], asset.bounds.max[2]] as Vec3,
    },
    triangles: asset.triangles,
    sha256: sha256Hex(glb),
    generatedBy: GENERATOR,
  };
}

/**
 * Serialise the sidecar. Object keys are sorted, the same rule the glb's JSON chunk
 * follows, but array order is not: the lists above are the contract, and a consumer
 * that walks `nodes[]` is walking the glb's node indices.
 */
export function writeBinder(binder: BinderSidecar): string {
  return `${stableStringify(binder)}\n`;
}

/**
 * Cross-check a sidecar against the glb it claims to describe.
 *
 * This is the check CHRP-002's `char:check` runs on committed pairs, and it guards
 * the failure mode a two-file contract invites: each file regenerated at a different
 * time. Node names, material count and every morph index have to agree, or the pair
 * is stale and the renderer would index a target that is not there.
 */
export function checkBinderAgainstGltf(
  binder: BinderSidecar,
  glbJson: Record<string, unknown>,
  glb: Uint8Array,
): string[] {
  const problems: string[] = [];
  if (binder.sha256 !== sha256Hex(glb)) {
    problems.push(`${binder.assetId}: sidecar sha256 ${binder.sha256} is not the hash of these glb bytes`);
  }
  const nodes = (glbJson.nodes ?? []) as { name?: string; mesh?: number }[];
  if (nodes.length !== binder.nodes.length) {
    problems.push(
      `${binder.assetId}: glb carries ${String(nodes.length)} nodes, sidecar lists ${String(binder.nodes.length)}`,
    );
  } else {
    for (const [index, entry] of binder.nodes.entries()) {
      const node = nodes[index];
      if (node === undefined || node.name !== entry.name) {
        problems.push(
          `${binder.assetId}: node ${String(index)} is "${String(node?.name)}" in the glb but "${entry.name}" in the sidecar`,
        );
      }
    }
  }
  const materials = (glbJson.materials ?? []) as unknown[];
  if (materials.length !== binder.slots.length) {
    problems.push(
      `${binder.assetId}: glb has ${String(materials.length)} materials, sidecar lists ${String(binder.slots.length)} slots`,
    );
  }
  const meshes = (glbJson.meshes ?? []) as { primitives?: { targets?: unknown[] }[] }[];
  for (const morph of binder.morphs) {
    const nodeIndex = nodes.findIndex((node) => node.name === morph.part);
    const meshIndex = nodeIndex === -1 ? undefined : nodes[nodeIndex]?.mesh;
    const targets = meshIndex === undefined ? undefined : meshes[meshIndex]?.primitives?.[0]?.targets;
    if (targets === undefined || targets.length <= morph.index) {
      problems.push(
        `${binder.assetId}: sidecar claims target "${morph.target}" at index ${String(morph.index)} on "${morph.part}", ` +
          `which the glb carries ${String(targets?.length ?? 0)} of`,
      );
    }
  }
  return problems;
}
