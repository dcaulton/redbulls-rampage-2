/**
 * Renderer adapter contract.
 *
 * Verbatim shape from 07_TECH_ARCHITECTURE.md "Renderer abstraction — IRenderer".
 *
 * Rules enforced by this file:
 *   - game-core never touches Three.js objects: entities are plain descriptors.
 *   - VFX cues reference content IDs, never Three.js classes.
 *   - The renderer owns quality-tier degradation and must not change gameplay.
 */

import type { EntityId, VfxId, ZoneId } from "./ids";
import type { Transform, Vector3 } from "./geometry";
import type { QualityTier, RendererBackend } from "./events";

export interface RendererOptions {
  /** Force a backend rather than auto-detecting. Used by tests and the debug overlay. */
  readonly forceBackend?: RendererBackend;
  readonly qualityTier?: QualityTier;
  /** Called with progress while capability detection / init runs. */
  readonly onStatus?: (message: string) => void;
}

export interface ActiveZone {
  readonly zoneId: ZoneId;
  /** 0..1 stream blend weight; 1 = fully loaded and visible. */
  readonly weight: number;
}

export type RenderPrimitive =
  | { readonly kind: "box"; readonly size: Vector3 }
  | { readonly kind: "sphere"; readonly radius: number }
  | { readonly kind: "capsule"; readonly radius: number; readonly height: number }
  | { readonly kind: "mesh"; readonly meshId: string };

/**
 * The closed material-slot vocabulary of a `biped_v1` character body.
 *
 * Transcribed in order from `docs/ws2/05_parameter_schema.md` ("Closed
 * vocabularies") and the `prefabSlotName` enum in
 * `packages/content/schemas/char.schema.json`. This is the TypeScript half of
 * that pair and the canonical home for these names: the same nine strings are a
 * glTF material name (charpipe), a colour block (the designer) and a tint key
 * (below), so a tenth name is a change to three components rather than a
 * keystroke — which is why the set is closed here exactly as it is closed there.
 *
 * 06:104 — "flat colours, simple materials": a slot's look is a base colour
 * factor over the renderer's `ENTITY_MATERIAL_STYLE` defaults, never a texture.
 */
export const CHARACTER_SLOT_NAMES = [
  "skin",
  "hair",
  "eye",
  "jersey",
  "jumpsuit",
  "cap",
  "shoe",
  "apron",
  "backpack",
] as const;

export type CharacterSlotName = (typeof CHARACTER_SLOT_NAMES)[number];

/**
 * The four pieces canon actually puts on a character: 02:66's cap and
 * kitchen-only apron (D-203), 03:32's carried backpack, and 06:189's generic
 * hair. Worn-or-not is a runtime visibility fact, never baked geometry — which is
 * what makes 06:195's black-silhouette test ("cap on, apron off") checkable
 * rather than prose.
 */
export const CHARACTER_ATTACHMENT_PIECES = ["cap", "hair", "apron", "backpack"] as const;

export type CharacterAttachmentPiece = (typeof CHARACTER_ATTACHMENT_PIECES)[number];

/**
 * Exactly four morph targets, in the order the converter bakes them into the glb.
 * The count is a budget, not a taste call: 06:375-400 sizes both quality tiers
 * around four targets, and a fifth is a change to the converter and the renderer
 * (docs/ws2 §07 Q5), never a content edit.
 */
export const CHARACTER_MORPH_TARGETS = ["squash", "stretch", "blink", "mouth_open"] as const;

export type CharacterMorphTarget = (typeof CHARACTER_MORPH_TARGETS)[number];

/**
 * How a character is *presented*: morph influences, worn pieces, per-slot tint,
 * and which generic variant is on show.
 *
 * This is the 07:192-197 split — "render entities are described by shared render
 * descriptors, not Three.js classes"; "the renderer owns quality-tier
 * degradation but must not change gameplay" — made explicit as a type. Rules, all
 * of them binding on consumers:
 *   1. Presentation only. No consumer writes back into it, and no gameplay system
 *      reads look out of it.
 *   2. Meaningful for `kind: "mesh"` only. On a box / sphere / capsule it is
 *      ignored, never an error, so the placeholder capsule keeps rendering.
 *   3. Omission is the default everywhere. There is deliberately no
 *      `DEFAULT_VISUAL_STATE` constant: a shared mutable default would be state
 *      owned by nobody, waiting to be mutated by whoever touched it first.
 *
 * It carries no pose. Ragdoll is a physics fact (D-412 / 04:18), never a render
 * state.
 */
export interface CharacterVisualState {
  /**
   * 0..1 per target; an omitted target keeps the binder's initial weight.
   *
   * Names only — the *placement* is the binder's. charpipe bakes these index-stably
   * per node (`06:71-76`, its `MORPH_TARGETS`): `squash`/`stretch` are indices 0/1 on
   * `torso`, `blink`/`mouth_open` are 0/1 on `head`, which is what lets the renderer
   * write `morphTargetInfluences[0]` without consulting a manifest. This record
   * deliberately does not restate that mapping: it says how much, the binder says
   * where, and duplicating the pair is how the two drift apart.
   */
  readonly morphs?: Partial<Record<CharacterMorphTarget, number>>;
  /**
   * Replaces the visible set — a replace, not a delta. Omitted keeps
   * `binder.attachments[].defaultVisible`; `[]` is legal and means "wears
   * nothing" (02:66: the apron exists for the kitchen, not for the hallway).
   *
   * `[]` is runtime state, not a variant choice, and the pack side says so back:
   * `variation.attachSets` (char.schema.json:394-406) requires `minItems: 1` on
   * every combination — "an empty combination is not allowed — 'wears nothing' is
   * the record wearing no attachments, not a menu entry."
   */
  readonly attachments?: readonly CharacterAttachmentPiece[];
  /**
   * 0xRRGGBB per slot. An unnamed slot keeps the binder's authored colour and
   * never falls back to `RenderEntity.color`, which would repaint a nine-slot
   * character with one tint (06:142 authors characters as colour blocks).
   *
   * All nine names are addressable here, which is wider than content's own tint
   * menu on purpose: `variation.varySlots` (char.schema.json:387-393) is an
   * eight-name subset that omits `skin` because the shared base keeps one skin
   * and every varying slot costs the renderer a material clone. That bound governs
   * what a *record* may declare, not what a runtime tint may ask for — but a
   * renderer may not assume it will ever be asked to recolour `skin`.
   */
  readonly slots?: Partial<Record<CharacterSlotName, number>>;
  /**
   * 0..maxVariants-1. Informational in v1 — it carries no look of its own; the
   * bounds and the wardrobe come from the pack's `variation` block (06:189, Q6),
   * and the renderer uses it to pick a bounded material-clone set.
   */
  readonly variantIndex?: number;
}

/** True for the nine names the pipeline knows; every other string is false. */
export function isCharacterSlotName(value: string): value is CharacterSlotName {
  return (CHARACTER_SLOT_NAMES as readonly string[]).includes(value);
}

/**
 * Clamp one morph influence into 0..1, with NaN folding to 0 rather than
 * poisoning a morph-influence buffer with NaN that never leaves. One
 * implementation so the renderer and the designer clamp identically.
 */
export function clampMorphInfluence(value: number): number {
  if (Number.isNaN(value)) return 0;
  if (value < 0) return 0;
  if (value > 1) return 1;
  return value;
}

export interface RenderEntity {
  readonly entityId: EntityId;
  readonly primitive: RenderPrimitive;
  readonly transform: Transform;
  /**
   * Hex color, 0xRRGGBB. The coarse tint: it paints primitives, and it is what a
   * character slot falls back to when the binder authors no colour for it.
   * `visualState.slots` wins over this, per slot.
   */
  readonly color?: number;
  readonly visible?: boolean;
  /** Debug label rendered in dev builds for interactables/entities. */
  readonly debugLabel?: string;
  /**
   * Presentation-only character look (07:192-197). Optional, and optional
   * forever: every caller that builds a bare descriptor keeps compiling and
   * behaves identically. Ignored for non-`mesh` primitives.
   */
  readonly visualState?: CharacterVisualState;
}

export interface VfxCue {
  readonly vfxId: VfxId;
  readonly position: Vector3;
  readonly attachTo?: EntityId;
  readonly scale?: number;
}

export interface CameraState {
  /** Third-person hybrid orbit. Canon: orbit input responds (09 acceptance). */
  readonly target: Vector3;
  readonly distance: number;
  readonly yaw: number;
  readonly pitch: number;
  readonly fieldOfViewDeg: number;
}

export interface RenderFrame {
  /** Simulation tick the frame is interpolated against. */
  readonly tick: number;
  /** Interpolation alpha in [0,1) between tick-1 and tick. */
  readonly alpha: number;
  readonly camera: CameraState;
}

export interface RendererCapability {
  readonly backend: RendererBackend;
  readonly qualityTier: QualityTier;
  readonly reason: string;
  readonly webgpu: {
    readonly adapterPresent: boolean;
    readonly error?: string;
  };
  readonly webgl2: {
    readonly available: boolean;
    readonly error?: string;
  };
}

export interface IRenderer {
  readonly backend: RendererBackend;
  readonly qualityTier: QualityTier;

  init(canvas: HTMLCanvasElement, options: RendererOptions): Promise<void>;
  resize(width: number, height: number, dpr: number): void;
  setActiveZones(zones: readonly ActiveZone[]): Promise<void>;
  update(frame: RenderFrame): void;
  render(frame: RenderFrame): void;

  createOrUpdateEntity(entity: RenderEntity): void;
  removeEntity(entityId: EntityId): void;
  spawnVfx(cue: VfxCue): void;
  setCameraState(state: CameraState): void;
  dispose(): void;

  onDeviceLost?: (handler: () => void) => void;
}
