/**
 * Renderer adapter contract.
 *
 * Verbatim shape from 07_TECH_ARCHITECTURE.md "Renderer abstraction — IRenderer".
 *
 * Rules enforced by this file:
 *   - game-core never touches Three.js objects: entities are plain descriptors.
 *   - VFX cues reference content IDs, never Three.js classes.
 *   - The renderer owns quality-tier degradation and must not change gameplay.
 *
 * The camera-control half is an addition, not a transcription: `CameraCommand`, `sendCameraCommand`
 * and the optional `raycastScene` come from Wave 3 (D-726…D-730, packet `ARCH-004`), because 07 lists
 * no camera-command channel — `setCameraState` was the whole surface, which is why nothing in the tree
 * can orbit the camera yet.
 */

import type { EntityId, VfxId, ZoneId } from "./ids";
import type { Transform, Vector3 } from "./geometry";
import type { QualityTier, RendererBackend } from "./events";
// The scene query reuses the physics ray's types rather than minting a second hit shape (D-728): one
// question, one answer type. `physics.ts` imports only `ids` and `geometry`, so this adds no cycle.
import type { QueryFilter, RayHit } from "./physics";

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

/**
 * The two body postures a rigged character can hold (`PLY-007`).
 *
 * A stance is presentation: the joint angles it selects are Render's
 * (`render-three/src/animation/gait.ts`), and the collision capsule is deliberately untouched — a crouched
 * capsule is `CR-5-2`, deferred by D-758. Two members only, and `stand` is the default rather than a third
 * state: "in between the two" is the pose blend's business (its time constant lives in `LOCOMOTION_TUNING`),
 * not something this union should name.
 */
export const CHARACTER_STANCES = ["stand", "crouch"] as const;

export type CharacterStance = (typeof CHARACTER_STANCES)[number];

/** True for the two stance names; every other string — near-misses included — is false. */
export function isCharacterStance(value: string): value is CharacterStance {
  return (CHARACTER_STANCES as readonly string[]).includes(value);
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
  /**
   * Body posture for a rigged character; omitted means `"stand"` (`PLY-007`).
   *
   * Presentation-only and optional forever, exactly like {@link RenderEntity.visualState}: a descriptor
   * that says nothing draws the standing rig it always drew, and every caller that builds a bare
   * descriptor keeps compiling. This is the channel by which a held `crouch` key reaches the joints — the
   * decision is made once by the movement system (`MovementIntent.crouch`) and re-described here, rather
   * than the renderer reading a keyboard it has never been given. Ignored for objects with no rig: a
   * placeholder box has no knees to bend.
   */
  readonly stance?: CharacterStance;
}

export interface VfxCue {
  readonly vfxId: VfxId;
  readonly position: Vector3;
  readonly attachTo?: EntityId;
  readonly scale?: number;
}

/**
 * The four camera framings Wave 3 ships, in D-726's order.
 *
 * The *names* are contract; the *values* (distance, pitch, shoulder offset, head height) are named
 * data in `packages/render-three/src/camera-rig.ts`, because framing is presentation and the renderer
 * owns presentation (07 "Renderer abstraction"). Two callers already carry this closed union — the
 * `setPreset` variant below and `settings.cameraPreset` in the v1 save envelope (D-726) — which is why
 * the set lives here rather than in the renderer (D-727, D-738): a name two packages must agree on is
 * a shared name.
 */
export const CAMERA_PRESET_IDS = ["over_shoulder", "classic", "close", "wide"] as const;

export type CameraPresetId = (typeof CAMERA_PRESET_IDS)[number];

/** True for exactly the four preset names; every other string — near-misses included — is false. */
export function isCameraPresetId(value: string): value is CameraPresetId {
  return (CAMERA_PRESET_IDS as readonly string[]).includes(value);
}

/**
 * One camera-control intent, as the input layer means it (D-730).
 *
 * Deltas, not absolute values: `apps/web` captures pointer and wheel events and translates them, the
 * renderer applies them to the rig it owns and keeps the clamps. That split is why this is a command
 * union instead of a second `CameraState` — a state would require the caller to know the current
 * clamp, and D-730 gives the clamp to the renderer ("the renderer stays policy-free and keeps only
 * the clamps").
 *
 * There is no `roll` variant because the rig refuses to roll (D-731): the type cannot offer what the
 * camera is not allowed to do.
 */
export type CameraCommand =
  | { readonly kind: "yaw"; readonly deltaYaw: number }
  | { readonly kind: "pitch"; readonly deltaPitch: number }
  | { readonly kind: "zoom"; readonly deltaDistance: number }
  | { readonly kind: "setPreset"; readonly presetId: CameraPresetId };

export interface CameraState {
  /** Third-person hybrid orbit. Canon: orbit input responds (09 acceptance). */
  readonly target: Vector3;
  readonly distance: number;
  readonly yaw: number;
  readonly pitch: number;
  readonly fieldOfViewDeg: number;
  /**
   * The preset the last `setPreset` command asked for (D-727).
   *
   * A record of what was *requested*, not of what is currently true: `yaw` / `pitch` / `zoom` deltas
   * move the numbers without clearing it, because "has the player diverged from the preset?" is
   * preset policy, and preset policy is `RNDR-004`'s. Absent means nothing has been asked for, which
   * is every caller that predates this field.
   */
  readonly presetId?: CameraPresetId;
  /**
   * Over-shoulder offset from `target`, in metres (D-726).
   *
   * Frame: yaw-relative, not pitch-relative — `x` is horizontal-right of the direction `yaw` looks,
   * `y` is world-up, `z` is forward along the look direction. Yaw-relative is what keeps the shoulder
   * fixed while the player pitches up and down, and yaw is already the axis the character's facing
   * follows (D-730). `RNDR-004` is the first reader (its five-ray occlusion samples around this
   * offset, D-729); declaring the frame here is what stops that packet picking a different one
   * silently.
   */
  readonly shoulderOffset?: Vector3;
  /**
   * Eye height above `target`, in metres (D-410). `RNDR-004` is the first reader.
   */
  readonly headHeight?: number;
  /**
   * Follow-spring stiffness, `0..1`: `1` is a hard lock to the target, lower values lag more (D-420).
   * The spring itself, its settle time and its clamps are render-side (`RNDR-004`); this is the knob.
   */
  readonly followStiffness?: number;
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
  /**
   * Applies one camera-control intent to the renderer's own rig (D-730).
   *
   * Required, unlike {@link IRenderer.raycastScene} below: a renderer that cannot take a command
   * cannot be orbited, and `PLY-003`'s rule — "LMB drag sends yaw/pitch, the wheel sends zoom,
   * nothing else sends camera commands" — is only assertable against a surface every renderer has.
   *
   * Two duties fall on an implementation, both of them D-730's half of the split: validate before
   * mutating (a non-finite delta is dropped, not clamped into a plausible-looking value), and own the
   * clamps. Roll is not reachable through this method at all — the rig refuses it (D-731).
   */
  sendCameraCommand(command: CameraCommand): void;
  /**
   * Nearest scene-graph hit from `origin` along `dir` within `maxDistance`, or `null` (D-728).
   *
   * **Optional, and the absence is the answer.** A renderer that does not implement this has no camera
   * occlusion, and the caller must then run the preset at full arm and report `occlusion: unavailable`
   * rather than guess (D-728) — which is why this is a method-optional rather than a method that
   * throws: `packages/testing`'s doubles and every hand-rolled fake should not have to build a scene
   * graph to satisfy the contract, exactly as with `onDeviceLost?` below.
   *
   * Same signature and same `RayHit` as `IPhysics.raycast` (`physics.ts:93`) on purpose: the physics
   * world answers questions about bodies, the renderer answers questions about the geometry it built,
   * and minting a second hit type for the second question is how the two drift apart.
   */
  raycastScene?(
    origin: Vector3,
    dir: Vector3,
    maxDistance: number,
    filter?: QueryFilter,
  ): RayHit | null;
  /**
   * The camera this renderer is framing right now, or `null` when it has no camera to report (D-731).
   *
   * **Optional, and the absence is the answer** — the same rule as {@link IRenderer.raycastScene} above.
   * `MockRenderer`, `boot.test.ts`'s hand-rolled double and every other fake must keep compiling without
   * growing a rig, so a caller may not assume this method exists; it checks, and it degrades loudly.
   *
   * This is the read half of the camera contract, and until now the contract had none. D-731 requires the
   * movement basis to be *camera* yaw, and D-730 gives the renderer ownership of the camera — so the
   * composition root must hand game-core a number it read back, not one it kept a copy of. With no read
   * path the only remaining sources were a second copy of the pose inside `game-core`, or screen-relative
   * mapping that is not D-731 at all; `docs/packets/PLY-004.md` Notes 1 refused both and asked for this
   * promotion instead, and the architecture owner approved it on 2026-12-20 (the same request
   * `docs/packets/RNDR-004.md` Notes 2 filed, which asked that it be answered before `PLY-004` merged).
   *
   * It answers with `CameraState` rather than the `CameraRigSnapshot` `PLY-004` Notes 1(a) named — approved
   * with that shape on purpose. `currentCameraState()` already returns `CameraState`, which carries the
   * `yaw`/`pitch`/`distance` that note asks for plus `fieldOfViewDeg` and `target`; a second camera type
   * would be a second spelling of one number, which is the exact failure `RNDR-004` is chartered to remove.
   *
   * Additive and optional, so D-738's promise for this wave holds — nothing renamed, `sendCameraCommand`
   * stays the only *write* path, and the state answered here is the one the rig already holds rather than a
   * second copy of it.
   *
   * A movement consumer reads `yaw` and nothing else: D-731 keeps pitch and roll out of the movement basis,
   * so reading `pitch` here is off-contract even though the field is sitting right there.
   */
  getCameraState?(): CameraState | null;
  dispose(): void;

  onDeviceLost?: (handler: () => void) => void;
}
