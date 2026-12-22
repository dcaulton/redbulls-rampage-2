/**
 * Character visual placement: world (RNDR-002) or camera-rig relative (RNDR-005).
 *
 * RNDR-002 hangs every entity visual, `char.*` ones included, off `rbr2.entities` and stamps it with
 * the sampled world transform. That is right for a world entity and wrong for the one entity the chase
 * camera exists to follow: `orbitPosition` (`camera-rig.ts:205`) parks the eye at
 * `target + direction * distance` and `MIN_CAMERA_HEIGHT` (`:48`) floors it a metre above ground, so at
 * the shipped `distance: 5.2` the player's own body sits between the lens and everything it is meant to
 * be looking at. The fix is not to move the character — every gameplay read of its position, and every
 * world-space asset pivot, assumes the transform it was given — it is to parent the visual under an
 * anchor that translates with the camera and store the visual's position *relative to that anchor*.
 * World and local sum back to the sampled transform, so what the eye sees is unchanged and what the
 * occlusion probe sees loses the body.
 *
 * Three rules keep that sum honest:
 *  - the anchor tracks camera translation **only**; rotation and scale stay identity, so world − anchor
 *    is an exact subtraction and no inverse rotation is needed;
 *  - the anchor is a scene child, not a child of the camera. `camera.add(mesh)` would be the one-line
 *    version of this and is precisely what D-728 forbids: a camera child has no place in a
 *    `Raycaster` target list, so it would either be silently un-queryable (a second source of truth
 *    about what occludes) or queried from a node riding in front of the camera (the jitter boundary);
 *  - the anchor is not in the roots `raycastScene()` walks (`render-three.ts:734`) — the boundary is
 *    "zone and entity visuals only", and a body glued to the lens must not shorten the occlusion arm.
 *    It *is* in `sceneRenderables()`'s sum: its draw calls are real and the budget has to see them.
 *
 * Keeping the maths in one module is what makes it testable without a GPU and keeps
 * `render-three.ts:1085`'s single placement helper from learning two inconsistent conventions.
 */

import { Group } from "three";
import type { Object3D, Scene } from "three";

import type { EntityId, Transform, Vector3 } from "@rbr2/shared";

import { applyTransform } from "./entity-visuals";

/**
 * The scene node rig-parented character visuals hang off. Named, and named `rbr2.*`, because it is
 * scene furniture: the visual report is the only place that reads it, and an inspector that finds it
 * should be able to tell what it is.
 */
export const CHARACTER_VISUAL_ANCHOR_NAME = "rbr2.camera-rig";

/**
 * Where a `char.*` visual is hung — the `ThreeRendererOptions.characterVisualPlacement` values.
 *
 * `"world"` is RNDR-002's behaviour and stays the default: `apps/character-designer` (D-734) drives a
 * preview character in a fixed, non-chase framing, and its harness reads
 * `renderer.sceneGraph().children` directly (`apps/character-designer/src/preview-runner.ts:122`), so
 * changing the default would move that app's scene graph from under it. `"camera-rig"` is
 * `apps/web`'s chase-camera answer.
 */
export type CharacterVisualPlacement = "world" | "camera-rig";

/**
 * Why a `char.*` entity is drawing its primitive descriptor instead of its model.
 *
 * Categories, not sentences: `boot.ts`'s D-716 report and the overlay's `chars:` segment key off these,
 * and a reason that reads differently every run cannot be deduplicated against. {@link
 * CharacterVisualFallback.detail} carries the adapter's own wording for a human to read.
 *
 *  - `"no-source"` — the adapter has no `CharacterAssetSource`, so nothing was ever asked for.
 *  - `"missing"`   — the source answered "not here" (no committed model/sidecar for that asset id).
 *  - `"binder"`    — the model or its sidecar arrived and failed validation.
 *  - `"load"`      — everything else: a fetch that failed, a cache that lost the asset mid-flight.
 */
export type CharacterVisualFallbackReason = "no-source" | "missing" | "binder" | "load";

/**
 * One `char.*` entity still drawing its descriptor, as {@link CharacterVisualReport} reports it.
 *
 * `entityId` is `null` for the case an entity-keyed record cannot express: an asset the renderer asked
 * for and failed on that no live entity is naming any more (it was never attached, or the entity that
 * asked for it has since gone). Dropping it would silently un-report a degradation, and D-709 says a
 * fallback nobody can see is a bug nobody will fix.
 */
export interface CharacterVisualFallback {
  readonly entityId: EntityId | null;
  /** The asset id the entity's descriptor named. */
  readonly assetId: string;
  readonly reason: CharacterVisualFallbackReason;
  /** Adapter wording, for the debug overlay and the boot degradation report. */
  readonly detail: string;
}

/**
 * How this adapter's character visuals are placed — the read-back Deliverable 5 asks for.
 *
 * D-709 ("a fallback that is invisible is a bug we won't see") means the question "is Roger's model
 * actually on screen, or is that a box?" has to be answerable by an assertion and by the overlay, not
 * only by a `console.warn` that nothing reads. It is a concrete method on `ThreeRenderer`, not a field
 * of `RendererStats`: `packages/shared` is Architecture-owned and no-touch, so growing the contract's
 * stats shape is a cross-workstream request rather than a renderer change.
 */
export interface CharacterVisualReport {
  /** Whether the adapter has a `CharacterAssetSource` at all. */
  readonly source: boolean;
  readonly placement: CharacterVisualPlacement;
  /** Character instances in the scene graph, whichever root they hang off. */
  readonly instances: number;
  /** ...of which those hanging off the camera-rig anchor. Zero under `"world"`. */
  readonly rigInstanceCount: number;
  /** Anchor world position, or `null` when the anchor was never mounted (`"world"` placement). */
  readonly anchor: Vector3 | null;
  /** Every `char.*` entity drawing a descriptor for an asset that failed, sorted by asset id then entity id. */
  readonly fallbacks: readonly CharacterVisualFallback[];
}

/** A world transform whose position is a set of usable numbers. */
function finiteTransform(transform: Transform | undefined): transform is Transform {
  if (!transform) return false;
  const { x, y, z } = transform.position;
  return Number.isFinite(x) && Number.isFinite(y) && Number.isFinite(z);
}

/**
 * The scene-level anchor rig-placed character visuals hang off, and the placement maths they need.
 *
 * Owns no geometry and no materials, so it takes no `ResourceLedger` slot — it is a `Group` and a pair
 * of vector subtractions. The renderer constructs it, mounts it when (and only when) the placement mode
 * asks for it, and clears it on dispose.
 */
export class CharacterVisualRig {
  /** The scene node rig instances are children of. Named {@link CHARACTER_VISUAL_ANCHOR_NAME}. */
  readonly anchor: Group;

  constructor() {
    this.anchor = new Group();
    this.anchor.name = CHARACTER_VISUAL_ANCHOR_NAME;
  }

  /**
   * Hangs the anchor off the scene. Idempotent: three's `Object3D.add` re-parents by removing from the
   * previous parent, so a second call would only detach and re-attach the same children.
   */
  mount(scene: Scene): void {
    if (this.anchor.parent !== scene) scene.add(this.anchor);
  }

  /** Character instances currently hanging off the anchor. */
  get instanceCount(): number {
    return this.anchor.children.length;
  }

  /**
   * Moves the anchor onto the camera's world translation, leaving rotation and scale identity.
   *
   * `camera.position` *is* its world position: `render-three.ts` adds the camera straight to the scene
   * (`:399`), so it has no parent to inherit a transform from. Should that ever change, copying
   * `worldPosition` instead of `position` is the one edit this needs.
   */
  followCamera(camera: Object3D): void {
    this.anchor.position.set(camera.position.x, camera.position.y, camera.position.z);
  }

  /**
   * Whether `node` hangs off the anchor.
   *
   * The answer is the graph's, not a bookkeeping set: the parent is the fact, and a second record of
   * which node lives where is a second source of truth that can disagree with the first.
   */
  owns(node: Object3D): boolean {
    return node.parent === this.anchor;
  }


  /**
   * Places one rig child whose intended **world** transform is `world`.
   *
   * Position is world minus anchor (the anchor is unrotated and unscaled, so that subtraction is the
   * whole inverse); orientation is the world rotation untouched, because the anchor contributes no
   * rotation and three composes `worldQuat = parentWorldQuat · localQuat` with an identity parent.
   */
  place(node: Object3D, world: Transform): void {
    node.position.set(
      world.position.x - this.anchor.position.x,
      world.position.y - this.anchor.position.y,
      world.position.z - this.anchor.position.z,
    );
    // The anchor carries no rotation, so the world orientation *is* the local one — the same four numbers
    // `applyTransform` would have stamped on a world-parented node.
    node.quaternion.set(
      world.rotation.x,
      world.rotation.y,
      world.rotation.z,
      world.rotation.w,
    );
  }

  /**
   * Moves one character instance onto the anchor in place of the descriptor mesh it replaces.
   *
   * This is the rig's variant of `entity-visuals.ts:330`'s `swapVisualObject`, and the reason it is a
   * separate function is that `swapVisualObject` takes one parent: it copies the placeholder's *local*
   * transform onto the new node, which is exactly wrong here — the placeholder's local transform is a
   * world transform (`rbr2.entities` sits at the origin), and the instance needs a rig-relative one. So
   * the placeholder's world pose is read before it is detached, and the instance is placed from it.
   *
   * Visibility and the debug label carry across, which is what keeps the swap invisible to everything
   * that reads the graph by entity id — the overlay, an inspector, a test.
   */
  attachInstance(instance: Object3D, placeholder: Object3D): void {
    const world = this.worldTransformOf(placeholder);
    placeholder.removeFromParent();
    instance.visible = placeholder.visible;
    if (placeholder.userData.debugLabel !== undefined) {
      instance.userData.debugLabel = placeholder.userData.debugLabel;
    }
    this.anchor.add(instance);
    this.place(instance, world);
  }

  /**
   * The world transform of a node in this rig's graph.
   *
   * Two cases, both exact: a rig child is local + anchor (the anchor is identity-rotated), and a node
   * under an identity root — `rbr2.entities` and `rbr2.zones` are never moved — is its own local
   * transform. Which is why reading `position` beats `getWorldPosition` here: the latter needs
   * `updateMatrixWorld()` to have run, and the callers below (`placeTransform`, `debugLabels`) run
   * outside the render loop, where the graph's world matrices are one frame stale at best.
   */
  worldTransformOf(node: Object3D): Transform {
    const position = this.owns(node)
      ? {
          x: node.position.x + this.anchor.position.x,
          y: node.position.y + this.anchor.position.y,
          z: node.position.z + this.anchor.position.z,
        }
      : { x: node.position.x, y: node.position.y, z: node.position.z };
    const { x, y, z, w } = node.quaternion;
    return { position, rotation: { x, y, z, w } };
  }

  /**
   * Places a visual by whichever rule its parent implies: rig-relative for a rig child, world for
   * anything else.
   *
   * This is the whole reason the renderer can keep one placement helper (`placeTransform`) and one
   * entity loop: the branch lives here, keyed on the graph, so a visual can never be placed by the wrong
   * convention while it is hanging off the wrong root.
   *
   * The finite check is the rig's own addition — neither `PoseBuffer.sample` nor `applyTransform` screens
   * numbers today. For a world-parented visual a NaN pose is one box drawn in the wrong place; for a rig
   * child the same NaN is a local offset off an anchor that moves every frame, which is a character
   * sliding backwards across the screen as the camera advances. Skipping the sample leaves the visual at
   * the last pose it did have, which is the same answer `placeTransform` gives for an entity with no pose.
   */
  placeVisual(node: Object3D, world: Transform | undefined): void {
    if (!finiteTransform(world)) return;
    if (this.owns(node)) this.place(node, world);
    else applyTransform(node, world);
  }

  /** Detaches every instance. Called on dispose, when the assets they share are about to be freed. */
  clear(): void {
    this.anchor.clear();
  }

  /** The anchor's world position as a plain serializable vector, or `null` when unmounted. */
  anchorPosition(): Vector3 | null {
    if (this.anchor.parent === null) return null;
    const { x, y, z } = this.anchor.position;
    return { x, y, z };
  }
}

