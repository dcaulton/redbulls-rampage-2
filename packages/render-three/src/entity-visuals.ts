/**
 * Primitive descriptors to Three.js meshes, with shared GPU resources (RNDR-001a).
 *
 * `RenderEntity` (07 "Renderer abstraction") describes an entity as a primitive plus
 * a transform — never a Three.js class. This file is where that description becomes a
 * `Mesh`, and it decides how many geometries and materials a scene can hold.
 *
 * Sharing rules, because 06 budgets draw calls, shader programs and resident memory:
 *   - One unit `BoxGeometry` / `SphereGeometry` per adapter for the whole scene;
 *     per-entity size is applied through `Object3D.scale`.
 *   - Capsules get a real `CapsuleGeometry` per `(radius, height)` pair, because
 *     scaling a capsule non-uniformly distorts its caps. A school has a handful of
 *     character sizes, not thousands.
 *   - One `MeshStandardMaterial` per hex colour. The cartoon direction (06: "flat
 *     colours, simple materials, baked lighting") makes a diffuse PBR material per
 *     colour the right primitive, and one shader program covers them all.
 *
 * Caches are per adapter instance rather than module globals on purpose: tests and the
 * dev page boot and dispose adapters repeatedly, and a disposed geometry carried across
 * adapters would be re-uploaded on the next frame.
 */

import {
  BoxGeometry,
  CapsuleGeometry,
  Mesh,
  MeshStandardMaterial,
  SphereGeometry,
  type BufferGeometry,
  type Object3D,
} from "three";
import type { RenderEntity, RenderPrimitive, Transform } from "@rbr2/shared";

import type { ResourceLedger } from "./resources";

/** Neutral grey for entities that omit `color` — visible, unbranded, no art implied. */
export const DEFAULT_ENTITY_COLOR = 0xb8c2cc;

/** 06 "flat colours, simple materials": no metalness, diffuse-only look. */
export const ENTITY_MATERIAL_STYLE = { roughness: 0.85, metalness: 0 } as const;

/**
 * The size a primitive applies to its shared unit geometry.
 *
 * Deliberately not part of the cache key: every box in the scene draws one unit
 * `BoxGeometry`, and the entity's dimensions are a per-mesh `Object3D.scale`. Caching
 * size with the geometry would make the second box wear the first box's dimensions.
 * Capsules are the exception — their scale is 1 because their geometry is exact.
 */
export function primitiveScaleOf(primitive: RenderPrimitive): readonly [number, number, number] {
  switch (primitive.kind) {
    case "box":
      return [primitive.size.x, primitive.size.y, primitive.size.z];
    case "sphere":
      // The unit sphere has diameter 1, so the scale is the diameter.
      return [primitive.radius * 2, primitive.radius * 2, primitive.radius * 2];
    case "capsule":
    case "mesh":
      return [1, 1, 1];
  }
}

/**
 * Three's `CapsuleGeometry(radius, length, …)` takes `length` as the cylindrical
 * middle, so total tip-to-tip height is `length + 2 * radius`. `RenderPrimitive`
 * capsule carries `height`, read here as that total — which matches the physics side's
 * total of `2 * halfHeight + 2 * radius` (`packages/shared/src/physics.ts` and Rapier's
 * `ColliderDesc.capsule`), so a character's visual and collider agree.
 */
export function capsuleMiddleLength(radius: number, height: number): number {
  return Math.max(0, height - 2 * radius);
}

/**
 * Cache key and change-detection identity for a primitive. Two descriptors with the
 * same key share one geometry, and an unchanged key means an update call must not
 * touch `mesh.geometry`.
 */
export function primitiveKeyOf(primitive: RenderPrimitive): string {
  switch (primitive.kind) {
    case "box":
      return "box:unit";
    case "sphere":
      return "sphere:unit";
    case "capsule":
      return `capsule:${primitive.radius}:${primitive.height}`;
    case "mesh":
      return `mesh:stub:${primitive.meshId}`;
  }
}

/**
 * A `{ kind: "mesh", meshId }` descriptor renders as a unit box until an asset loader
 * exists. Nothing in Wave 1 emits one — the content packages only produce
 * box/sphere/capsule — so this is a forward-compatible branch, not a stub of delivered
 * scope. Real glTF loading is an asset-pipeline (Art/Content) deliverable.
 */
export const MESH_STUB_NOTE =
  "mesh primitives render as a placeholder box until a glTF loader lands";

export class VisualResources {
  private readonly geometries = new Map<string, BufferGeometry>();
  private readonly materials = new Map<number, MeshStandardMaterial>();

  constructor(private readonly ledger: ResourceLedger) {}

  /**
   * The shared geometry for a primitive, cached by shape identity and adopted by the
   * ledger so entity churn never frees it.
   */
  geometryFor(primitive: RenderPrimitive): BufferGeometry {
    const key = primitiveKeyOf(primitive);
    const cached = this.geometries.get(key);
    if (cached) return cached;
    const geometry = buildSharedGeometry(primitive, this.ledger);
    this.geometries.set(key, geometry);
    return geometry;
  }

  /** The shared material for a hex colour, or the default grey when unset. */
  materialFor(color?: number): MeshStandardMaterial {
    const key = color ?? DEFAULT_ENTITY_COLOR;
    const cached = this.materials.get(key);
    if (cached) return cached;
    const material = this.ledger.adopt(
      new MeshStandardMaterial({
        color: key,
        roughness: ENTITY_MATERIAL_STYLE.roughness,
        metalness: ENTITY_MATERIAL_STYLE.metalness,
      }),
    );
    this.materials.set(key, material);
    return material;
  }

  get sharedGeometryCount(): number {
    return this.geometries.size;
  }

  get sharedMaterialCount(): number {
    return this.materials.size;
  }

  /**
   * Drops the cache references. The resources are freed by `ResourceLedger.release()`
   * during adapter dispose; freeing them here, while meshes still point at them, would
   * break the final frames of the teardown sequence.
   */
  clear(): void {
    this.geometries.clear();
    this.materials.clear();
  }
}

function buildSharedGeometry(primitive: RenderPrimitive, ledger: ResourceLedger): BufferGeometry {
  switch (primitive.kind) {
    case "box":
      return ledger.adopt(new BoxGeometry(1, 1, 1));
    case "sphere":
      return ledger.adopt(new SphereGeometry(0.5, 20, 14));
    case "capsule":
      // Capsules keep an exact geometry per (radius, height): scaling a capsule
      // non-uniformly would distort its caps.
      return ledger.adopt(
        new CapsuleGeometry(primitive.radius, capsuleMiddleLength(primitive.radius, primitive.height), 8, 16),
      );
    case "mesh":
      return ledger.adopt(new BoxGeometry(1, 1, 1));
  }
}

/** Builds the mesh for an entity, resolved through the shared caches. */
export function createEntityMesh(entity: RenderEntity, resources: VisualResources): Mesh {
  const mesh = new Mesh(resources.geometryFor(entity.primitive), resources.materialFor(entity.color));
  mesh.name = `entity:${entity.entityId}`;
  applyPrimitiveScale(mesh, entity.primitive);
  applyTransform(mesh, entity.transform);
  mesh.visible = entity.visible ?? true;
  return mesh;
}

export interface DescriptorKeys {
  readonly primitiveKey: string;
  readonly color: number;
}

export function keysOf(entity: RenderEntity): DescriptorKeys {
  return { primitiveKey: primitiveKeyOf(entity.primitive), color: entity.color ?? DEFAULT_ENTITY_COLOR };
}

/**
 * Applies a descriptor to an existing mesh, rebuilding nothing that did not change.
 *
 * `createOrUpdateEntity` may run for every entity every tick; reassigning
 * `mesh.geometry`/`mesh.material` each time would churn GPU uploads for no visual
 * change, so the previous keys come in and the new keys come back out.
 */
export function applyEntityDescriptor(
  mesh: Mesh,
  entity: RenderEntity,
  resources: VisualResources,
  previous: DescriptorKeys,
): DescriptorKeys {
  const next = keysOf(entity);
  if (next.primitiveKey !== previous.primitiveKey) {
    mesh.geometry = resources.geometryFor(entity.primitive);
  }
  if (next.color !== previous.color) {
    mesh.material = resources.materialFor(entity.color);
  }
  // The scale is re-applied unconditionally: it is a plain Object3D property, so this
  // costs nothing, and it is what lets a box change size under an unchanged shape key.
  applyPrimitiveScale(mesh, entity.primitive);
  mesh.visible = entity.visible ?? true;
  return next;
}

function applyPrimitiveScale(mesh: Mesh, primitive: RenderPrimitive): void {
  const [x = 1, y = 1, z = 1] = primitiveScaleOf(primitive);
  mesh.scale.set(x, y, z);
}

/** Copies a shared `Transform` onto a scene-graph node. Never reads it back. */
export function applyTransform(target: Object3D, transform: Transform): void {
  target.position.set(transform.position.x, transform.position.y, transform.position.z);
  target.quaternion.set(transform.rotation.x, transform.rotation.y, transform.rotation.z, transform.rotation.w);
}

