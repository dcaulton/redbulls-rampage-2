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
import {
  CHARACTER_SLOT_NAMES,
  type CharacterSlotName,
  type CharacterStance,
  type RenderEntity,
  type RenderPrimitive,
  type Transform,
} from "@rbr2/shared";

import { CHARACTER_ASSET_ID_PREFIX, type CharacterSlotColor } from "./gltf-character";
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
 * What a `{ kind: "mesh", meshId }` descriptor renders as when no character asset backs
 * it: a unit box for a mesh id that is not a character's, and
 * {@link characterPlaceholderGeometry}'s stance for a `char.*` one (PLY-005 decision P5-4).
 * Since RNDR-002 a `char.*` id normally resolves to the committed glb, so
 * this is now the *fallback* rather than the whole story — but it stays reachable on
 * purpose. 07:190 ("degradation is visual only") and the packet's "an unknown `meshId`
 * must still draw something visible" both mean an absent, unreadable or unconfigured
 * asset must produce a visible body, never an invisible entity and never a broken frame.
 */
export const MESH_STUB_NOTE =
  "mesh primitives render as a placeholder box until a glTF loader lands";

/**
 * The stance a `char.*` descriptor draws before its committed asset replaces it (PLY-005, decision P5-4).
 *
 * GRND-001's default player capsule, which is what the two capsule senders in the repo are spelled from —
 * `apps/web`'s `PLAYER_CAPSULE` (radius 0.35, halfHeight 0.6) and the `RenderPrimitive` capsule a pre-binding
 * player sends (`renderer-setup.ts`'s `playerRenderEntity`, same numbers through `capsuleMiddleLength`).
 * Written here as a stance plus the cylindrical middle Three wants, so the shape and its height cannot be
 * adjusted independently and stop matching.
 */
export const CHARACTER_PLACEHOLDER_STANCE = { radius: 0.35, middleLength: 1.2 } as const;

/**
 * Tip-to-tip height of {@link CHARACTER_PLACEHOLDER_STANCE} — 1.9 m, the same total `capsuleMiddleLength`
 * keeps a `kind: "capsule"` descriptor at for `height: 2 * (0.6 + 0.35)`.
 */
export const CHARACTER_PLACEHOLDER_HEIGHT =
  CHARACTER_PLACEHOLDER_STANCE.middleLength + 2 * CHARACTER_PLACEHOLDER_STANCE.radius;

/**
 * How far {@link characterPlaceholderGeometry} lifts its vertices — `radius + middle / 2`, which for this
 * stance is 0.95 m, the exact distance {@link "character-visuals.ts"}'s report calls `lift` and the distance
 * Rapier's capsule centre sits above the floor it rests on.
 */
export const CHARACTER_PLACEHOLDER_LIFT =
  CHARACTER_PLACEHOLDER_STANCE.radius + CHARACTER_PLACEHOLDER_STANCE.middleLength / 2;

/**
 * The placeholder stance as a geometry standing **on** the origin of the transform it is given.
 *
 * Three builds `CapsuleGeometry` centred on its own origin, so an unlifted capsule at a character's ground
 * point would bury half of itself in the floor. The lift is baked into the vertices, not into the node, which
 * is the whole decision: `render-three.ts`'s per-frame `placeTransform` keeps writing the record's own position
 * onto the node, the same numbers `gltf-character.ts`'s `attachInstance` puts on a loaded rig (no lift anywhere
 * in either path), and a placeholder therefore swaps for its asset without a visible hop. The cache is shared
 * and node transforms are the only thing that ever differ — a per-node offset would mean a per-node geometry,
 * and the stance is the same for every character that has no model yet.
 */
export function characterPlaceholderGeometry(): BufferGeometry {
  const geometry = new CapsuleGeometry(
    CHARACTER_PLACEHOLDER_STANCE.radius,
    CHARACTER_PLACEHOLDER_STANCE.middleLength,
    8,
    16,
  );
  geometry.translate(0, CHARACTER_PLACEHOLDER_LIFT, 0);
  return geometry;
}

/**
 * Which committed character asset a descriptor names, or `null` when it does not name one.
 *
 * The `char.` namespace is the entire test, because `RenderPrimitive` carries no asset flag
 * and `packages/shared/**` is XWR-1's to change, not this packet's. Anything else arriving
 * as `kind: "mesh"` — `prop.locker`, a mistyped id — keeps the placeholder box permanently,
 * which is the honest visible answer until a prop pipeline exists.
 */
export function characterAssetIdOf(primitive: RenderPrimitive): string | null {
  if (primitive.kind !== "mesh") return null;
  return primitive.meshId.startsWith(CHARACTER_ASSET_ID_PREFIX) ? primitive.meshId : null;
}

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
      // A `char.*` id is a character that has not finished loading (or has no asset on disk), and it draws the
      // default player stance standing on its ground point — decision P5-4. Anything else arriving as a mesh —
      // `prop.locker`, a mistyped id — keeps the unit box permanently, which is the honest visible answer until
      // a prop pipeline exists.
      if (characterAssetIdOf(primitive) !== null) {
        return ledger.adopt(characterPlaceholderGeometry());
      }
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
 * The posture a descriptor asked for, or `"stand"` (`PLY-007`).
 *
 * Only the exact word `"crouch"` bends anything: an absent, `null`, or misspelt stance is the stance every
 * descriptor written before this field has, so a renderer never has to know the difference between "not
 * told" and "told wrong".
 */
export function stanceOf(entity: RenderEntity): CharacterStance {
  return entity.stance === "crouch" ? "crouch" : "stand";
}

/**
 * The colour form `CharacterVisualState.slots` documents in `packages/shared/src/renderer.ts`: a 24-bit
 * `0xRRGGBB` integer, which is what three's `Color.setHex` consumes.
 *
 * Stated as a bound rather than trusted, because `slots` is typed `Partial<Record<CharacterSlotName, number>>`
 * and a type is not a check at runtime: `0x1_000_000`, `-1`, `NaN` and a string all survive a cast, and
 * `setHex` of the first three produces a colour nobody authored.
 */
export const CHARACTER_SLOT_COLOR_MAX = 0xffffff;

/** The slot names the shared contract recognises, as a lookup. */
const KNOWN_SLOT_NAMES = new Set<string>(CHARACTER_SLOT_NAMES);

/** One `slots` entry's value as a colour three can be given, or `undefined` when it is not one. */
function slotColorOf(value: unknown): number | undefined {
  if (typeof value !== "number") return undefined;
  if (!Number.isInteger(value) || value < 0 || value > CHARACTER_SLOT_COLOR_MAX) return undefined;
  return value;
}

/**
 * A descriptor's `visualState.slots` as {@link CharacterSlotColor}, or `undefined` when it carries none.
 *
 * CHAR-006's reader, and a reader rather than a cast: the map is authored in JSON and reaches this package
 * from a descriptor, so an invented slot (`"shirt"`) and an unparseable colour (`"#ff0000"`) both survive a
 * type check and neither means anything to a character binder. Those entries are dropped; a body whose
 * remaining map is empty is `undefined`, which is the "no tint" answer, not an empty tint; and nothing here
 * throws, because a wrong colour in a descriptor is a look that did not arrive, not a reason to stop drawing
 * the body it belongs to.
 */
export function characterSlotColorOf(
  slots: Readonly<Record<string, unknown>> | undefined,
): CharacterSlotColor | undefined {
  if (slots === undefined) return undefined;
  let tint: CharacterSlotColor | undefined;
  for (const [name, value] of Object.entries(slots)) {
    if (KNOWN_SLOT_NAMES.has(name) === false) continue;
    const color = slotColorOf(value);
    if (color === undefined) continue;
    (tint ??= {})[name as CharacterSlotName] = color;
  }
  return tint;
}

/**
 * The per-slot tint the latest descriptor asks for, `undefined` when it asks for none (`CHAR-006`).
 *
 * Read next to {@link stanceOf} for the same reason: `applyEntityVisual` returns early for a character
 * instance, so this is refreshed by `ThreeRenderer.createOrUpdateEntity` rather than there. Unlike the
 * stance it is *only* meaningful for such an instance — a placeholder box has one material and takes
 * `RenderEntity.color` whole, so a primitive descriptor's slots are carried harmlessly and unread.
 */
export function tintOf(entity: RenderEntity): CharacterSlotColor | undefined {
  return characterSlotColorOf(entity.visualState?.slots);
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

/**
 * What the adapter keeps per entity: the node in `entityRoot`, what it was built from, and
 * whether a committed character asset has taken it over yet.
 *
 * `object` is not always a `Mesh`, which is the whole reason RNDR-002 needed a record of
 * its own: a character is a hierarchy of meshes under a node, and the adapter's per-frame
 * work (`applyTransform`, debug labels, budget counting) is all `Object3D` work.
 */
export interface EntityVisual {
  /** The node in the graph: the placeholder box until the asset's instance replaces it. */
  object: Object3D;
  keys: DescriptorKeys;
  /** The character asset the descriptor names, or `null` for a primitive descriptor. */
  assetId: string | null;
  /** True when `object` is a character instance rather than a shared-cache mesh. */
  gltf: boolean;
  /**
   * The posture the latest descriptor asked for, `"stand"` when it named none (`PLY-007`).
   *
   * Kept on the visual because the gait needs it once per frame and the `Object3D` carries no game state.
   * `ThreeRenderer.createOrUpdateEntity` refreshes it on every re-describe; `applyEntityVisual` cannot, since
   * it returns early for a character instance — and a rigged player is exactly one of those.
   */
  stance: CharacterStance;
  /**
   * The per-slot tint the latest descriptor asked for, `undefined` when it named none (`CHAR-006`).
   *
   * Held on the visual for the same reason as `stance`, and for one more: an instance usually arrives
   * *after* the descriptor that asked for it — `ThreeRenderer.installCharacterInstances` runs in the
   * load's continuation — so the tint has to be sitting on the visual when the clone shows up.
   */
  tint: CharacterSlotColor | undefined;
}

/**
 * The `mesh` branch of entity construction: a `char.*` descriptor starts life as a
 * placeholder box and is upgraded by the adapter when its asset resolves.
 *
 * Starting with the box rather than waiting for the load is deliberate. The first frame an
 * entity exists must draw something (07:190), the load is asynchronous, and if the asset
 * never arrives the box is already the right answer.
 */
export function createEntityVisual(entity: RenderEntity, resources: VisualResources): EntityVisual {
  return {
    object: createEntityMesh(entity, resources),
    keys: keysOf(entity),
    assetId: characterAssetIdOf(entity.primitive),
    gltf: false,
    stance: stanceOf(entity),
    tint: tintOf(entity),
  };
}

/**
 * Restyles an existing visual, and leaves a character instance's surfaces alone.
 *
 * **Documented behaviour change (RNDR-002):** `RenderEntity.color` is ignored for glb
 * entities. An instance's materials are the asset's, shared by every entity that uses it,
 * and tinting one entity would mean cloning a material set per entity — precisely the cost
 * WS2 Q6's one-shared-generic-body rule exists to avoid.
 *
 * **CHAR-006 supersedes the last sentence of that note.** The field it was waiting for —
 * `RenderEntity.visualState.slots` — arrived, and the route it needs now exists: `tintOf` reads it into
 * `EntityVisual.tint` and `CharacterSlotTinter` paints a *named slot* with a per-instance material clone,
 * which is the narrowed version of the cost this note refused to pay: one clone per tinted slot per body,
 * not one material set per body, with the geometry still shared. What still holds is that this helper does
 * not do it — `applyEntityVisual` has no asset to look a slot name up in, so the adapter applies the tint
 * where it resolves the instance.
 *
 * Nor is an upgraded visual ever downgraded: changing `meshId` after the asset arrived would
 * need one asset's instance swapped for another's. `RenderEntity` describes one entity and an
 * NPC does not change species mid-frame; were it ever to happen, the honest failure is the
 * character already on screen rather than a blank node.
 */
export function applyEntityVisual(
  entity: RenderEntity,
  visual: EntityVisual,
  resources: VisualResources,
): DescriptorKeys {
  if (visual.gltf) {
    visual.object.visible = entity.visible ?? true;
    return visual.keys;
  }
  // A visual that is not a character instance is always the `Mesh` `createEntityMesh` built.
  return applyEntityDescriptor(visual.object as Mesh, entity, resources, visual.keys);
}

/**
 * Puts a character instance where its entity's placeholder box stood, then drops the box.
 *
 * Position, orientation, visibility and the debug label carry over so the swap is invisible
 * to everything that reads the graph by entity id — the debug-label requirement in the
 * packet's definition of done is satisfied here rather than by re-running the label pass.
 * `scale` deliberately does **not** carry over: the box's scale comes from the descriptor's
 * size, and a character's size comes from the file. Scaling a rig to a box's dimensions is
 * how a 1.75 m Roger ends up 1 m tall or 12 m tall depending on what `RenderEntity` said.
 */
export function swapVisualObject(parent: Object3D, previous: Object3D, next: Object3D): void {
  next.position.copy(previous.position);
  next.quaternion.copy(previous.quaternion);
  next.visible = previous.visible;
  const label = previous.userData.debugLabel;
  if (label !== undefined) next.userData.debugLabel = label;
  parent.remove(previous);
  parent.add(next);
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

