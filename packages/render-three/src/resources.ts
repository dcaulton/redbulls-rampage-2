/**
 * GPU-resource ownership (RNDR-001a).
 *
 * Canon 06 "Performance budgets" caps draw calls, resident memory and shader
 * programs, and 06:88 asks for "simple materials, pooled VFX". In Three.js terms
 * that means sharing geometry and materials across entities, which in turn creates a
 * disposal hazard: tearing down one entity must not `dispose()` a `BufferGeometry`
 * that two hundred other meshes still reference (the next frame then re-uploads it,
 * or renders nothing).
 *
 * The rule encoded here: a resource the caches created is owned by the cache
 * (`ResourceLedger`) and is only freed at adapter `dispose()`; anything else was
 * created by a zone stub for itself and dies with its subtree.
 */

import { Light, Mesh, Points, Line, Sprite, type BufferGeometry, type Material, type Object3D, type Texture } from "three";

type SharedResource = BufferGeometry | Material | Texture;

export class ResourceLedger {
  private readonly owned = new Set<SharedResource>();

  /** Register a resource the adapter as a whole owns; returns it for inline use. */
  adopt<T extends SharedResource>(resource: T): T {
    this.owned.add(resource);
    return resource;
  }

  owns(resource: SharedResource): boolean {
    return this.owned.has(resource);
  }

  get sharedCount(): number {
    return this.owned.size;
  }

  /** Free everything adopted. Called once, from adapter `dispose()`. */
  release(): void {
    for (const resource of this.owned) {
      resource.dispose();
    }
    this.owned.clear();
  }

  /**
   * Free one adopted resource now, rather than at adapter `dispose()`.
   *
   * RNDR-002 needs this: a character asset is cached per adapter, and
   * `disposeCharacterAsset()` promises to give the bytes back while the adapter keeps
   * running (a designer preview rebuilding the same asset ten times cannot wait for
   * teardown). Un-adoption is part of the job — a released resource left in the ledger
   * would be `dispose()`d a second time at teardown.
   *
   * Returns `false` when the ledger never owned it, which means the resource belongs to
   * someone else (a zone stub, another cache) and must not be freed from here.
   */
  releaseResource(resource: SharedResource): boolean {
    if (!this.owned.delete(resource)) return false;
    resource.dispose();
    return true;
  }
}

function disposeMaterial(material: Material | Material[], ledger: ResourceLedger): void {
  if (Array.isArray(material)) {
    for (const single of material) {
      if (!ledger.owns(single)) single.dispose();
    }
    return;
  }
  if (!ledger.owns(material)) material.dispose();
}

/**
 * Detach `root` from its parent and free every resource inside it that the ledger
 * does not own. Shared geometry/material survives; a zone's own materials do not.
 */
export function disposeSubtree(root: Object3D, ledger: ResourceLedger): void {
  root.parent?.remove(root);
  root.traverse((object) => {
    if (object instanceof Mesh || object instanceof Points || object instanceof Line || object instanceof Sprite) {
      if (!ledger.owns(object.geometry)) object.geometry.dispose();
      disposeMaterial(object.material, ledger);
    }
  });
  root.clear();
}

/** What three will submit a draw call for. A `Group`/`Object3D` node is structure, not geometry. */
function isRenderable(object: Object3D): boolean {
  return object instanceof Mesh || object instanceof Points || object instanceof Line || object instanceof Sprite;
}

/**
 * Renderable instances in a subtree — the draw-call proxy.
 *
 * Three batches nothing on its own here (no instancing, no merged geometry yet), so
 * one renderable is one draw call for budget purposes. It over-counts a batched
 * future, which is the safe direction for a budget check.
 */
export function countRenderables(root: Object3D): number {
  let count = 0;
  root.traverse((object) => {
    if (isRenderable(object)) count += 1;
  });
  return count;
}

/**
 * Renderables a subtree would actually submit: hidden nodes, and everything under a
 * hidden node, are skipped.
 *
 * `countRenderables` deliberately over-counts, which is the safe direction for a ceiling
 * check. This is the other half of the pair, and RNDR-002 needs it because a character
 * instance is a hierarchy whose attachment pieces the binder switches off — an apron that
 * is not visible is not a draw call, and counting it would make a crowd of generics look
 * twice as expensive as the GPU sees them (06:877: "15 draw calls, not 300").
 *
 * The root is counted when it is itself a renderable, so a lone `Mesh` scores 1 here and 1
 * with `countRenderables`; the two functions only ever differ about hidden nodes.
 */
export function countVisibleRenderables(root: Object3D): number {
  if (!root.visible) return 0;
  let count = isRenderable(root) ? 1 : 0;
  const visit = (object: Object3D): void => {
    for (const child of object.children) {
      if (!child.visible) continue;
      if (isRenderable(child)) count += 1;
      visit(child);
    }
  };
  visit(root);
  return count;
}

/** Dynamic lights in a subtree, against 06's per-backend light budget. */
export function countLights(root: Object3D): number {
  let count = 0;
  root.traverse((object) => {
    if (object instanceof Light) count += 1;
  });
  return count;
}
