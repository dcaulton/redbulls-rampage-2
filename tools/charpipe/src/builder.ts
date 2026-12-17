/**
 * Prefab → rigid part hierarchy (CHRP-001).
 *
 * This is where a `prefab` block becomes geometry. `docs/ws2/06_designer_converter.md:63-70`
 * fixes the shape of the thing: a closed part set emitted in a fixed order, box /
 * capsule / sphere only, Y-up metres, +Z forward, origin between the feet at
 * `y = 0`, and `attach_*` nodes always authored because "visibility is runtime
 * state and is never baked away". Q5 (`docs/ws2/00_decisions.md`) is why there is
 * no skeleton here: the rig is rigid, so a wearable is a child node, not a skin
 * weight.
 *
 * ## How the parts are placed
 *
 * The fourteen proportion keys are joint-to-joint measurements
 * (`char.schema.json:235-269`), so the hierarchy is derived rather than invented:
 * the soles sit on the floor, the ankle is one foot-height up, each limb node
 * hangs from its top joint at `(0, -length, 0)`, and the head is placed so the
 * crown lands on `heightMetres` exactly. The slack between the declared height
 * and `feet + legs + torso + head` is the **neck gap** — negative means the head
 * sphere sinks into the shoulder line, which is right for an orangutan and wrong
 * for a giraffe, so it is bounded rather than hidden.
 *
 * ## What is a placeholder
 *
 * No document in `docs/context/**` gives a socket offset in metres, a foot height,
 * or a morph amplitude. Those are derived from the declared keys where a declared
 * key exists (foot length is `footLengthMetres`, foot height comes off
 * `legRadiusMetres`) and are otherwise fixed multipliers recorded at each use site
 * for DSGN-002 to iterate on. They are silhouette decisions, not lore, and the
 * packet files the rig vocabulary as CCR-2.
 */

import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import Ajv, { type ErrorObject, type ValidateFunction } from 'ajv';
import {
  assertSound,
  boxGeometry,
  boundsOf,
  capsuleGeometry,
  offsetsFromDisplacement,
  quantise,
  scaleOffsets,
  sphereGeometry,
  totalTriangles,
  translateGeometry,
  type Bounds,
  type Geometry,
  type Vec3,
} from './geometry.ts';

export const RIG_NAME = 'biped_v1';
export const GENERATOR = '@rbr2/charpipe';

/** Emission order, exactly as `06_designer_converter.md:64-65` lists it. */
export const BASE_NODE_NAMES = [
  'root',
  'hips',
  'torso',
  'head',
  'arm_upper_l',
  'arm_upper_r',
  'arm_lower_l',
  'arm_lower_r',
  'hand_l',
  'hand_r',
  'leg_upper_l',
  'leg_upper_r',
  'leg_lower_l',
  'leg_lower_r',
  'foot_l',
  'foot_r',
] as const;

/** `06:65`'s attachment node vocabulary. Authored for every asset, `:69`. */
export const ATTACH_PIECES = ['cap', 'hair', 'apron', 'backpack'] as const;

export const BASE_NODE_COUNT = BASE_NODE_NAMES.length;

/** `char.schema.json:274` — the closed material-slot vocabulary. */
export const SLOT_NAMES = [
  'skin',
  'hair',
  'eye',
  'jersey',
  'jumpsuit',
  'cap',
  'shoe',
  'apron',
  'backpack',
] as const;

/** `char.schema.json:333` — the three sockets a piece may sit on. */
export const SOCKET_NAMES = ['top', 'back', 'front'] as const;

/** `char.schema.json:323` — the four wearable pieces canon puts on characters. */
export const ATTACH_PARTS = ['head', 'torso'] as const;

/**
 * The four morph targets and their index on their own node
 * (`06_designer_converter.md:71-76`): index-stable at zero per node, so the
 * renderer can write `morphTargetInfluences[0]` without consulting a manifest.
 */
export const MORPH_TARGETS = [
  { part: 'torso', target: 'squash', index: 0 },
  { part: 'torso', target: 'stretch', index: 1 },
  { part: 'head', target: 'blink', index: 0 },
  { part: 'head', target: 'mouth_open', index: 1 },
] as const;

export const BUDGET = {
  namedTriangles: 1500,
  genericTriangles: 1000,
  nodes: 24,
  slots: SLOT_NAMES.length,
  morphTargets: 4,
} as const;

/** `06_designer_converter.md:82-83`'s geometry family. */
export const HEIGHT_RANGE = { min: 0.6, max: 2.4 } as const;
export const HEIGHT_CONSISTENCY_WINDOW = 0.1;
export const MIN_DIMENSION_METRES = 0.01;

/** Derived sizes with no declared key. Each one is a DSGN-002 dial, not canon. */
const FOOT_HEIGHT_FROM_LEG_RADIUS = 2;
const FOOT_WIDTH_FROM_LEG_RADIUS = 2.2;
const FOOT_MIN_HEIGHT_METRES = 0.03;
const FOOT_FORWARD_OFFSET = 0.15;
const HIP_BOX_FROM_TORSO_HEIGHT = 0.22;
const HAND_RADIUS_FROM_ARM = 1.25;
const LOWER_LIMB_TAPER = 0.9;

export type SlotName = (typeof SLOT_NAMES)[number];
export type AttachPiece = (typeof ATTACH_PIECES)[number];

export interface PrefabProportions {
  heightMetres: number;
  shoulderWidthMetres: number;
  hipWidthMetres: number;
  torsoHeightMetres: number;
  torsoDepthMetres: number;
  headRadiusMetres: number;
  armUpperMetres: number;
  armLowerMetres: number;
  armRadiusMetres: number;
  legUpperMetres: number;
  legLowerMetres: number;
  legRadiusMetres: number;
  footLengthMetres: number;
  bellyMetres: number;
}

export interface PrefabSlot {
  name: SlotName;
  color: string;
  roughness?: number;
  metalness?: number;
}

export interface PrefabMorphs {
  squash: number;
  stretch: number;
  blink: number;
  mouth_open: number;
}

export interface PrefabAttachment {
  piece: AttachPiece;
  part: string;
  socket: string;
  slot: SlotName;
  visible: boolean;
}

export interface PrefabOutfit {
  name: string;
  wornWhen: string;
  pieces: string[];
}

export interface Prefab {
  version: number;
  tier: 'named' | 'generic';
  rig: string;
  proportions: PrefabProportions;
  slots: PrefabSlot[];
  morphs?: PrefabMorphs;
  attachments?: PrefabAttachment[];
  outfits?: PrefabOutfit[];
  variation?: unknown;
}

export interface CharacterRecord {
  id: string;
  prefab?: unknown;
  [key: string]: unknown;
}

export interface MorphTargetSpec {
  /** `squash` / `stretch` / `blink` / `mouth_open`. */
  name: string;
  /** Index on this mesh only, starting at 0 (`06:71-76`). */
  index: number;
  offsets: Vec3[];
}

export interface MeshSpec {
  name: string;
  geometry: Geometry;
  materialIndex: number;
  /** Ordered by `index`; 2 for torso and head, none elsewhere. */
  morphTargets: MorphTargetSpec[];
  /** Parallel to `morphTargets`; from `prefab.morphs`, or zeros. */
  weights: number[];
}

export interface RigNode {
  name: string;
  /** The contract part name; null only for `root`, which carries no geometry. */
  part: string | null;
  parent: string | null;
  /** Parent space, metres. */
  translation: Vec3;
  mesh: MeshSpec | null;
}

export interface MaterialSpec {
  /** The declared slot name — the glTF material name and the tint handle. */
  name: string;
  /** Linear-space RGBA; see `hexToLinearRgba` for why this is not the hex value. */
  baseColorFactor: [number, number, number, number];
  metallicFactor: number;
  roughnessFactor: number;
}

export interface BinderAttachment {
  piece: string;
  node: string;
  defaultVisible: boolean;
}

export interface BuiltAsset {
  assetId: string;
  /** Stem for the two output files: `<fileBase>_body_base.glb`, `<fileBase>_binder.json`. */
  fileBase: string;
  rig: string;
  tier: 'named' | 'generic';
  sourceRecords: string[];
  /** Emission order: `BASE_NODE_NAMES`, then `attach_*` in `ATTACH_PIECES` order. */
  nodes: RigNode[];
  materials: MaterialSpec[];
  bounds: Bounds;
  triangles: number;
  attachments: BinderAttachment[];
}

/**
 * sRGB hex → linear RGBA.
 *
 * `char.schema.json:284-288` states the colour is "the form … glTF's
 * baseColorFactor both accept without a conversion step". That is not true of
 * `entity-visuals.ts`: Three.js reads a hex literal as sRGB and converts it on
 * the way in, while glTF defines `baseColorFactor` as linear. Passing the sRGB
 * numbers straight through would bake Roger's `#E64100` jersey roughly 40%
 * darker than the primitive he has to match today, so the conversion happens here
 * and the schema's claim is filed as a finding in the PR body.
 */
export function hexToLinearRgba(hex: string): [number, number, number, number] {
  const match = /^#?([0-9A-Fa-f]{6})$/.exec(hex);
  if (match === null) throw new Error(`color must be #RRGGBB, got "${hex}"`);
  const digits = match[1] ?? '';
  const channels: [number, number, number] = [
    Number.parseInt(digits.slice(0, 2), 16) / 255,
    Number.parseInt(digits.slice(2, 4), 16) / 255,
    Number.parseInt(digits.slice(4, 6), 16) / 255,
  ];
  const linear = channels.map((channel) =>
    quantise(channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4, 1e-6),
  );
  const [r = 0, g = 0, b = 0] = linear;
  return [r, g, b, 1];
}

/**
 * Which slot a body part draws from, out of the slots the record declares.
 *
 * The schema names the slots but never says which node wears which, so this is the
 * converter's coverage table: a jersey sleeves the arms, a jumpsuit covers the
 * body below the neck, shoes take the feet, and anything uncovered is skin.
 * Priority is fixed (outermost garment first) so two declared garments resolve the
 * same way on every machine. Silhouette-placeholder, DSGN-002's to iterate.
 */
const BODY_COVERAGE: Readonly<Record<string, readonly string[]>> = {
  torso: ['jumpsuit', 'jersey', 'apron'],
  arm_upper_l: ['jumpsuit', 'jersey'],
  arm_upper_r: ['jumpsuit', 'jersey'],
  arm_lower_l: ['jumpsuit', 'jersey'],
  arm_lower_r: ['jumpsuit', 'jersey'],
  hips: ['jumpsuit'],
  leg_upper_l: ['jumpsuit'],
  leg_upper_r: ['jumpsuit'],
  leg_lower_l: ['jumpsuit'],
  leg_lower_r: ['jumpsuit'],
  foot_l: ['shoe'],
  foot_r: ['shoe'],
};

export function slotForPart(part: string, declared: readonly string[]): string {
  for (const candidate of BODY_COVERAGE[part] ?? []) {
    if (declared.includes(candidate)) return candidate;
  }
  return 'skin';
}

/**
 * Where a socket sits, in its parent node's space. `char.schema.json:331-335`
 * gives the three names and no offsets, so these are derived from the declared
 * torso depth and head radius: `back` and `front` hang just off the surface they
 * lie against, `top` sits on the crown or the shoulder line. The box is centred
 * on the socket, so a piece straddles it rather than growing away from it.
 */
export function socketOffset(part: string, socket: string, p: PrefabProportions): Vec3 {
  const halfDepth = (p.torsoDepthMetres + p.bellyMetres) / 2;
  if (part === 'head') {
    const r = p.headRadiusMetres;
    if (socket === 'top') return [0, r * 0.75, 0];
    if (socket === 'back') return [0, 0, -r * 0.85];
    return [0, -r * 0.15, r * 0.85];
  }
  const h = p.torsoHeightMetres;
  if (socket === 'top') return [0, h + 0.02, 0];
  if (socket === 'back') return [0, h * 0.5, -(halfDepth + 0.08)];
  return [0, h * 0.45, halfDepth + 0.03];
}

/**
 * Size of a wearable's box, keyed by piece. Chunky by design: 06:195 wants the
 * silhouette to read at a distance, so a cap is a lid and a backpack is a slab.
 */
export function attachmentSize(piece: string, p: PrefabProportions): Vec3 {
  const r = p.headRadiusMetres;
  const h = p.torsoHeightMetres;
  const torsoWidth = p.shoulderWidthMetres + p.bellyMetres;
  if (piece === 'cap') return [r * 1.9, r * 0.55, r * 1.95];
  if (piece === 'hair') return [r * 2.05, r * 0.6, r * 2.05];
  if (piece === 'apron') return [torsoWidth * 0.8, h * 0.8, 0.05];
  return [torsoWidth * 0.72, h * 0.62, 0.16];
}

/** The node a piece hangs from when the record does not say (the schema always says). */
export const DEFAULT_ATTACH_PART: Readonly<Record<string, string>> = {
  cap: 'head',
  hair: 'head',
  apron: 'torso',
  backpack: 'torso',
};

export function byName(nodes: readonly RigNode[], name: string): RigNode {
  const found = nodes.find((node) => node.name === name);
  if (found === undefined) throw new Error(`no node named "${name}"`);
  return found;
}

/**
 * World-space translation of every node, accumulated along the parent chain.
 *
 * The gltf writer needs node translations, not world positions — glTF nodes are
 * already a hierarchy — but bounds do not: an AABB has to be measured in one
 * space. This is also the walk the tests use to ask where a joint actually landed.
 */
export function worldTranslations(nodes: readonly RigNode[]): Map<string, Vec3> {
  const seenNames = new Set<string>();
  const out = new Map<string, Vec3>();
  const resolve = (node: RigNode, stack: Set<string>): Vec3 => {
    const cached = out.get(node.name);
    if (cached !== undefined) return cached;
    if (stack.has(node.name)) throw new Error(`node "${node.name}" is inside a parent cycle`);
    stack.add(node.name);
    const parent: Vec3 =
      node.parent === null ? [0, 0, 0] : resolve(byName(nodes, node.parent), stack);
    const world: Vec3 = [
      parent[0] + node.translation[0],
      parent[1] + node.translation[1],
      parent[2] + node.translation[2],
    ];
    out.set(node.name, world);
    return world;
  };
  for (const node of nodes) {
    if (seenNames.has(node.name)) throw new Error(`duplicate node name "${node.name}"`);
    seenNames.add(node.name);
    resolve(node, new Set());
  }
  return out;
}

export interface AssetInput {
  assetId: string;
  fileBase: string;
  sourceRecords: string[];
  prefab: Prefab;
}

function clamp01(value: number): number {
  return value < 0 ? 0 : value > 1 ? 1 : value;
}

/**
 * Amplitudes for the torso pair. A landing squash that costs a quarter of the
 * torso's height and gives back 12% of girth is a guess at 06:195's "chunky": Q5
 * fixed the count and the names, not the curve, so these are DSGN-002's dials.
 * They stay per-vertex offsets, so no node is ever scaled at runtime (`06:75`).
 */
const SQUASH_SCALE: Vec3 = [0.12, -0.25, 0.12];
const STRETCH_SCALE: Vec3 = [-0.1, 0.22, -0.1];

function blinkOffsets(geometry: Geometry, headRadius: number): Vec3[] {
  return offsetsFromDisplacement(geometry, (position) => {
    const band = Math.exp(-(((position[1] - 0.15 * headRadius) / (0.32 * headRadius)) ** 2));
    return [0, -0.16 * headRadius * band, 0];
  });
}

function mouthOpenOffsets(geometry: Geometry, headRadius: number): Vec3[] {
  return offsetsFromDisplacement(geometry, (position) => {
    const jaw = clamp01((0.12 * headRadius - position[1]) / (1.1 * headRadius));
    const front = clamp01((position[2] + 0.1 * headRadius) / (0.9 * headRadius));
    return [0, -0.4 * headRadius * jaw * front, 0];
  });
}

export interface DerivedHeights {
  footWidth: number;
  footHeight: number;
  hipBoxHeight: number;
  /** World Y of the hip line, soles on the floor. */
  hipY: number;
  /** Declared height minus the measured parts; negative sinks the head into the shoulders. */
  neckGap: number;
}

/**
 * The heights a prefab does not state but the rig needs.
 *
 * No proportion key gives a foot height, so it comes off `legRadiusMetres` and is
 * capped by the foot's own width — a foot cannot be taller than it is wide without
 * reading as a stilt. `hipY` follows from it because the sole is the floor:
 * `feet + lower leg + upper leg`. `neckGap` is what is left of the declared height
 * once the measured parts are stacked; it is the only slack in the assembly, which
 * is why the ±10% consistency rule can be checked without inventing a second rule.
 */
export function deriveHeights(p: PrefabProportions): DerivedHeights {
  const footWidth = p.legRadiusMetres * FOOT_WIDTH_FROM_LEG_RADIUS;
  const footHeight = Math.max(
    FOOT_MIN_HEIGHT_METRES,
    Math.min(footWidth, p.legRadiusMetres * FOOT_HEIGHT_FROM_LEG_RADIUS),
  );
  const hipBoxHeight = Math.min(
    p.torsoHeightMetres,
    Math.max(MIN_DIMENSION_METRES, p.torsoHeightMetres * HIP_BOX_FROM_TORSO_HEIGHT),
  );
  const hipY = footHeight + p.legLowerMetres + p.legUpperMetres;
  return {
    footWidth,
    footHeight,
    hipBoxHeight,
    hipY,
    neckGap:
      p.heightMetres -
      (footHeight + p.legUpperMetres + p.legLowerMetres + p.torsoHeightMetres + 2 * p.headRadiusMetres),
  };
}

/**
 * Turn one validated prefab into the part hierarchy, its materials and its bounds.
 *
 * The hierarchy carries translations only — no rotations, no scales — which is
 * what lets bounds be measured by adding a node's world translation to its local
 * vertices. If a future rig rotates a node, bounds must be recomputed in that pass.
 */
export function buildAsset(input: AssetInput): BuiltAsset {
  const prefab = input.prefab;
  const p = prefab.proportions;
  const declaredSlots = prefab.slots.map((slot) => slot.name);
  const slotIndex = new Map<string, number>(declaredSlots.map((name, index) => [name, index]));
  const materialIndex = (slot: string): number => {
    const index = slotIndex.get(slot);
    if (index === undefined) throw new Error(`${input.assetId}: slot "${slot}" is used but not declared`);
    return index;
  };

  const materials: MaterialSpec[] = prefab.slots.map((slot) => ({
    name: slot.name,
    baseColorFactor: hexToLinearRgba(slot.color),
    metallicFactor: slot.metalness ?? 0,
    // 0.85 is ENTITY_MATERIAL_STYLE in packages/render-three today
    // (char.schema.json:289-294), so an un-opinionated prefab matches the primitives.
    roughnessFactor: slot.roughness ?? 0.85,
  }));

  // Derived sizes. Everything traces to a declared key except the multipliers
  // declared at the top of this file; `deriveHeights` is shared with validation so
  // the two can never disagree about where the hip line landed.
  const { footWidth, footHeight, hipBoxHeight, hipY, neckGap } = deriveHeights(p);

  const torsoHeight = p.torsoHeightMetres;
  const headRadius = p.headRadiusMetres;
  const torsoGeometry = translateGeometry(
    boxGeometry(p.shoulderWidthMetres + p.bellyMetres, torsoHeight, p.torsoDepthMetres + p.bellyMetres),
    [0, torsoHeight / 2, 0],
  );
  const headGeometry = sphereGeometry(headRadius);
  const handRadius = p.armRadiusMetres * HAND_RADIUS_FROM_ARM;

  const weightOf = (target: string): number => {
    const morphs = prefab.morphs as Record<string, number> | undefined;
    return morphs?.[target] ?? 0;
  };

  const mesh = (
    name: string,
    geometry: Geometry,
    slot: string,
    morphTargets: MorphTargetSpec[] = [],
  ): MeshSpec => {
    assertSound(geometry, name);
    for (const target of morphTargets) {
      if (target.offsets.length !== geometry.positions.length) {
        throw new Error(`${name}: target "${target.name}" has ${String(target.offsets.length)} offsets`);
      }
    }
    return {
      name,
      geometry,
      materialIndex: materialIndex(slot),
      morphTargets,
      weights: morphTargets.map((target) => weightOf(target.name)),
    };
  };

  const node = (
    name: string,
    parent: string | null,
    translation: Vec3,
    part: string | null = name,
    geometryMesh: MeshSpec | null = null,
  ): RigNode => ({ name, part, parent, translation, mesh: geometryMesh });

  const torsoPivot: Vec3 = [0, torsoHeight / 2, 0];
  const shoulderHalf = (p.shoulderWidthMetres + p.bellyMetres) / 2;
  const hipHalf = (p.hipWidthMetres + p.bellyMetres) / 2;
  // Limbs hang just inside the shoulder/hip line so the caps stay within the
  // declared outer-to-outer widths the schema documents (char.schema.json:241-242).
  const armX = shoulderHalf - p.armRadiusMetres * 0.5;
  const legX = hipHalf - p.legRadiusMetres * 0.5;
  // +Z forward, right-handed: the body's left side is +X. `_l` is always +X so a
  // mirrored pair is a sign flip rather than a second branch.
  const sides: readonly { suffix: string; sign: number }[] = [
    { suffix: 'l', sign: 1 },
    { suffix: 'r', sign: -1 },
  ];

  const nodes: RigNode[] = [
    // The root carries no geometry: it is the y = 0 anchor between the feet.
    node('root', null, [0, 0, 0], null),
    node(
      'hips',
      'root',
      [0, hipY, 0],
      'hips',
      mesh(
        'hips',
        boxGeometry(p.hipWidthMetres + p.bellyMetres, hipBoxHeight, p.torsoDepthMetres + p.bellyMetres),
        slotForPart('hips', declaredSlots),
      ),
    ),
    node(
      'torso',
      'hips',
      [0, 0, 0],
      'torso',
      mesh('torso', torsoGeometry, slotForPart('torso', declaredSlots), [
        { name: 'squash', index: 0, offsets: scaleOffsets(torsoGeometry, torsoPivot, SQUASH_SCALE) },
        { name: 'stretch', index: 1, offsets: scaleOffsets(torsoGeometry, torsoPivot, STRETCH_SCALE) },
      ]),
    ),
    node(
      'head',
      'torso',
      [0, torsoHeight + neckGap + headRadius, 0],
      'head',
      mesh('head', headGeometry, 'skin', [
        { name: 'blink', index: 0, offsets: blinkOffsets(headGeometry, headRadius) },
        { name: 'mouth_open', index: 1, offsets: mouthOpenOffsets(headGeometry, headRadius) },
      ]),
    ),
  ];

  // Limb pairs are emitted segment by segment, left before right, so the node
  // order matches `06:64-65`'s list literally.
  for (const side of sides) {
    nodes.push(
      node(
        `arm_upper_${side.suffix}`,
        'torso',
        [side.sign * armX, torsoHeight - p.armRadiusMetres, 0],
        `arm_upper_${side.suffix}`,
        mesh(
          `arm_upper_${side.suffix}`,
          capsuleGeometry(p.armRadiusMetres, p.armUpperMetres),
          slotForPart(`arm_upper_${side.suffix}`, declaredSlots),
        ),
      ),
    );
  }
  for (const side of sides) {
    nodes.push(
      node(
        `arm_lower_${side.suffix}`,
        `arm_upper_${side.suffix}`,
        [0, -p.armUpperMetres, 0],
        `arm_lower_${side.suffix}`,
        mesh(
          `arm_lower_${side.suffix}`,
          capsuleGeometry(p.armRadiusMetres * LOWER_LIMB_TAPER, p.armLowerMetres),
          slotForPart(`arm_lower_${side.suffix}`, declaredSlots),
        ),
      ),
    );
  }
  for (const side of sides) {
    const geometry = translateGeometry(sphereGeometry(handRadius), [0, -handRadius * 0.5, 0]);
    nodes.push(
      node(
        `hand_${side.suffix}`,
        `arm_lower_${side.suffix}`,
        [0, -p.armLowerMetres, 0],
        `hand_${side.suffix}`,
        mesh(`hand_${side.suffix}`, geometry, slotForPart(`hand_${side.suffix}`, declaredSlots)),
      ),
    );
  }
  for (const side of sides) {
    nodes.push(
      node(
        `leg_upper_${side.suffix}`,
        'hips',
        [side.sign * legX, 0, 0],
        `leg_upper_${side.suffix}`,
        mesh(
          `leg_upper_${side.suffix}`,
          capsuleGeometry(p.legRadiusMetres, p.legUpperMetres),
          slotForPart(`leg_upper_${side.suffix}`, declaredSlots),
        ),
      ),
    );
  }
  for (const side of sides) {
    nodes.push(
      node(
        `leg_lower_${side.suffix}`,
        `leg_upper_${side.suffix}`,
        [0, -p.legUpperMetres, 0],
        `leg_lower_${side.suffix}`,
        mesh(
          `leg_lower_${side.suffix}`,
          capsuleGeometry(p.legRadiusMetres * LOWER_LIMB_TAPER, p.legLowerMetres),
          slotForPart(`leg_lower_${side.suffix}`, declaredSlots),
        ),
      ),
    );
  }
  for (const side of sides) {
    const geometry = translateGeometry(boxGeometry(footWidth, footHeight, p.footLengthMetres), [
      0,
      -footHeight / 2,
      p.footLengthMetres * FOOT_FORWARD_OFFSET,
    ]);
    nodes.push(
      node(
        `foot_${side.suffix}`,
        `leg_lower_${side.suffix}`,
        [0, -p.legLowerMetres, 0],
        `foot_${side.suffix}`,
        mesh(`foot_${side.suffix}`, geometry, slotForPart(`foot_${side.suffix}`, declaredSlots)),
      ),
    );
  }

  /**
   * The four `attach_*` sockets, authored for every asset (`06:69`): a piece the
   * record does not wear is still a node, it just carries no mesh, so a runtime
   * that puts a hat on later is parenting, not re-converting. Only the pieces the
   * record actually declares get geometry and a sidecar entry.
   */
  const declaredPieces = new Map<string, PrefabAttachment>();
  for (const attachment of prefab.attachments ?? []) {
    if (!declaredPieces.has(attachment.piece)) declaredPieces.set(attachment.piece, attachment);
  }
  const attachments: BinderAttachment[] = [];
  for (const piece of ATTACH_PIECES) {
    const name = `attach_${piece}`;
    const entry = declaredPieces.get(piece);
    const part = entry?.part ?? DEFAULT_ATTACH_PART[piece] ?? 'torso';
    const socket = entry?.socket ?? 'top';
    const size = attachmentSize(piece, p);
    nodes.push(
      node(
        name,
        part,
        socketOffset(part, socket, p),
        name,
        entry === undefined ? null : mesh(name, boxGeometry(size[0], size[1], size[2]), entry.slot),
      ),
    );
    if (entry !== undefined) attachments.push({ piece, node: name, defaultVisible: entry.visible });
  }

  const world = worldTranslations(nodes);
  const meshGeometries: Geometry[] = [];
  const meshTranslations: Vec3[] = [];
  for (const nodeSpec of nodes) {
    if (nodeSpec.mesh === null) continue;
    meshGeometries.push(nodeSpec.mesh.geometry);
    meshTranslations.push(world.get(nodeSpec.name) ?? [0, 0, 0]);
  }

  return {
    assetId: input.assetId,
    fileBase: input.fileBase,
    rig: prefab.rig,
    tier: prefab.tier,
    sourceRecords: [...input.sourceRecords],
    nodes,
    materials,
    // The asset's AABB, worn pieces included: bounds describe the file, not the
    // current wardrobe, so an unworn backpack cannot move a collider.
    bounds: boundsOf(meshGeometries, meshTranslations),
    triangles: totalTriangles(meshGeometries),
    attachments,
  };
}

/* -------------------------------------------------------------------------- *
 * Validation — `06_designer_converter.md:78-88`. Every family is an error.    *
 * -------------------------------------------------------------------------- */

/** One failure, printed by the CLI as `file:path: message`. */
export interface Issue {
  record: string;
  path: string;
  message: string;
}

export interface PrefabChecker {
  test(prefab: unknown): boolean;
  /** Formatted ajv failures from the most recent `test`. */
  errors(): { path: string; message: string }[];
}

export interface PrefabCheckerLoad {
  checker: PrefabChecker | null;
  /** Schema files that could not be read or compiled — the caller must fail, not skip. */
  problems: string[];
}

/** The one `$ref` charpipe is allowed to validate against (`char.schema.json:415`). */
export const PREFAB_REF = 'rbr2://content/schema/char#/definitions/prefab';

function readSchemaFile(schemaDir: string, file: string, problems: string[]): unknown | null {
  const path = join(schemaDir, file);
  if (!existsSync(path)) {
    problems.push(`${path}: not found`);
    return null;
  }
  try {
    return JSON.parse(readFileSync(path, 'utf8')) as unknown;
  } catch (error) {
    problems.push(`${path}: invalid JSON: ${error instanceof Error ? error.message : String(error)}`);
    return null;
  }
}

/**
 * Compile `definitions.prefab` off disk.
 *
 * The packet is explicit that the tool "must not keep a copy" of the schema
 * (`docs/packets/CHRP-001.md:37`), so this reads the same file
 * `tools/content-validate` reads and points a wrapper schema at one definition.
 * `strict: true` stays on for the reason `schemas.ts:10-14` gives: a mistyped
 * keyword must fail the gate here rather than silently weaken a schema.
 *
 * A missing or unreadable schema file is a hard failure for the caller. Silently
 * skipping the schema pass would let a bad prefab reach a committed `.glb`.
 */
export function loadPrefabChecker(schemaDir: string): PrefabCheckerLoad {
  const problems: string[] = [];
  const charSchema = readSchemaFile(schemaDir, 'char.schema.json', problems);
  if (charSchema === null) return { checker: null, problems };

  const ajv = new Ajv({ allErrors: true, strict: true });
  let validate: ValidateFunction;
  try {
    ajv.addSchema(charSchema as object);
    validate = ajv.compile({
      $schema: 'http://json-schema.org/draft-07/schema#',
      $ref: PREFAB_REF,
    }) as ValidateFunction;
  } catch (error) {
    problems.push(
      `${PREFAB_REF}: schema failed to compile: ${error instanceof Error ? error.message : String(error)}`,
    );
    return { checker: null, problems };
  }

  return {
    checker: {
      test: (prefab: unknown) => validate(prefab) as boolean,
      errors: () =>
        (validate.errors ?? []).map((error: ErrorObject) => {
          const at = (error.instancePath ?? '')
            .split('/')
            .filter((segment) => segment !== '')
            .map((segment) => (/^\d+$/.test(segment) ? `[${segment}]` : `.${segment}`))
            .join('')
            .replace(/^\./, '');
          const missing = (error.params as { missingProperty?: unknown } | undefined)?.missingProperty;
          const path = typeof missing === 'string' ? (at === '' ? missing : `${at}.${missing}`) : at;
          return { path, message: error.message ?? 'schema violation' };
        }),
    },
    problems,
  };
}

const PROPORTION_KEYS: readonly (keyof PrefabProportions)[] = [
  'heightMetres',
  'shoulderWidthMetres',
  'hipWidthMetres',
  'torsoHeightMetres',
  'torsoDepthMetres',
  'headRadiusMetres',
  'armUpperMetres',
  'armLowerMetres',
  'armRadiusMetres',
  'legUpperMetres',
  'legLowerMetres',
  'legRadiusMetres',
  'footLengthMetres',
  'bellyMetres',
];

const MORPH_KEYS: readonly string[] = ['squash', 'stretch', 'blink', 'mouth_open'];

function isFiniteNumber(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value);
}

function uniqueClash<T>(items: readonly T[], key: (item: T) => string): T[] {
  const seen = new Set<string>();
  const clashes: T[] = [];
  for (const item of items) {
    const k = key(item);
    if (seen.has(k)) clashes.push(item);
    seen.add(k);
  }
  return clashes;
}

/**
 * Families 1, 2 and 3 for one record: schema, tier, geometry. Uniqueness (5) is
 * `checkRecordUniqueness` and budgets (4) are `checkBuiltAsset`, because those
 * need the whole pack or the built asset in hand.
 *
 * A record with no `prefab` is not an error — it is not convertible yet, and the
 * CLI counts it under `skipped`. That is what lets the pack gain a character
 * before anyone has authored its body.
 */
export function validateRecordPrefab(record: CharacterRecord, checker: PrefabChecker | null): Issue[] {
  const issues: Issue[] = [];
  const say = (path: string, message: string): void => {
    issues.push({ record: record.id, path, message });
  };
  if (record.prefab === undefined || record.prefab === null) return issues;

  // Family 1. Nothing below can be trusted until this passes, so it returns early.
  if (checker !== null) {
    if (!checker.test(record.prefab)) {
      for (const error of checker.errors()) say(error.path, `schema: ${error.message}`);
      return issues;
    }
  }
  const prefab = record.prefab as Prefab;
  const p = prefab.proportions;

  // Family 2: tier. Draft-07 states these as `if/then`, and ajv has already
  // checked them; these restatements exist so the message says what to fix.
  if (prefab.tier === 'named') {
    if ((prefab.attachments?.length ?? 0) < 1) say('attachments', 'a named record needs at least one attachment');
    const defaults = (prefab.outfits ?? []).filter((outfit) => outfit.wornWhen === 'default');
    if (defaults.length !== 1) {
      say(
        'outfits',
        `a named record needs exactly one outfit with wornWhen "default", found ${String(defaults.length)}`,
      );
    }
    if (prefab.variation !== undefined) say('variation', 'the named tier is not assembled from a menu');
    if (prefab.morphs === undefined) say('morphs', 'the named tier must state the four morph defaults');
    const declaredPieces = new Set<string>((prefab.attachments ?? []).map((attachment) => attachment.piece));
    for (const [index, outfit] of (prefab.outfits ?? []).entries()) {
      for (const piece of outfit.pieces) {
        if (!declaredPieces.has(piece)) {
          say(`outfits[${index}].pieces`, `outfit "${outfit.name}" wears "${piece}", which is not a declared piece`);
        }
      }
    }
  } else {
    if (prefab.outfits !== undefined) say('outfits', 'the generic tier has no wardrobe (06:189)');
    if (prefab.variation === undefined) say('variation', 'the generic tier is its variation menu, so it is required');
    for (const [index, attachment] of (prefab.attachments ?? []).entries()) {
      if (attachment.visible) say(`attachments[${index}].visible`, 'every generic catalogue piece starts hidden');
    }
    if (prefab.morphs !== undefined) {
      for (const key of MORPH_KEYS) {
        const weight = (prefab.morphs as unknown as Record<string, number>)[key];
        if (weight !== 0) say(`morphs.${key}`, 'the generic tier inherits the shared body’s zeroed targets');
      }
    }
  }

  // Family 3: geometry.
  for (const key of PROPORTION_KEYS) {
    const value = p[key];
    if (!isFiniteNumber(value)) {
      say(`proportions.${key}`, `must be a finite number, got ${String(value)}`);
      continue;
    }
    // `bellyMetres` is `minimum: 0` (char.schema.json:265-269) — 05:25 calls 0 "a legal
    // flat constitution", and CHAR-003 deliberately ships Roger's at 0 — while every
    // other proportion is `exclusiveMinimum: 0`. The comparison therefore differs by
    // key; sharing one `<=` would reject the one body the content actually ships.
    const minimum = key === 'bellyMetres' ? 0 : MIN_DIMENSION_METRES;
    if (value < minimum) {
      say(`proportions.${key}`, `must be at least ${String(minimum)} m, got ${String(value)}`);
    }
  }
  if (PROPORTION_KEYS.every((key) => isFiniteNumber(p[key]))) {
    const height = p.heightMetres;
    if (height < HEIGHT_RANGE.min || height > HEIGHT_RANGE.max) {
      say(
        'proportions.heightMetres',
        `must sit in [${String(HEIGHT_RANGE.min)}, ${String(HEIGHT_RANGE.max)}] m, got ${String(height)}`,
      );
    }
    const sum = p.legUpperMetres + p.legLowerMetres + p.torsoHeightMetres + 2 * p.headRadiusMetres;
    if (Math.abs(height - sum) > HEIGHT_CONSISTENCY_WINDOW * sum) {
      say(
        'proportions.heightMetres',
        `must sit inside legUpper+legLower+torsoHeight+2*headRadius +/-${String(HEIGHT_CONSISTENCY_WINDOW * 100)}%: ` +
          `${String(height)} against a part sum of ${String(Number(sum.toFixed(4)))}`,
      );
    }
    const { footHeight, neckGap } = deriveHeights(p);
    if (p.legLowerMetres <= footHeight) {
      say(
        'proportions.legLowerMetres',
        `must clear the derived foot height ${String(Number(footHeight.toFixed(4)))} m, got ${String(p.legLowerMetres)}`,
      );
    }
    // The head is a sphere placed so the crown lands on the declared height. If
    // the slack is most of a head either way, the parts no longer assemble into
    // the body the record describes, and no multiplier here should paper over it.
    if (Math.abs(neckGap) > 0.75 * p.headRadiusMetres) {
      say(
        'proportions.heightMetres',
        `leaves a ${neckGap < 0 ? 'negative ' : ''}neck gap of ${String(Number(neckGap.toFixed(4)))} m, ` +
          `more than three quarters of the ${String(p.headRadiusMetres)} m head radius`,
      );
    }
  }
  return issues;
}

/**
 * Attachment resolution, the tail of family 3. A piece whose `part` is not a node
 * or whose `socket` is not one of the three would otherwise build a node hanging
 * off nothing, or one silently dropped from the hierarchy.
 */
export function checkAttachmentResolution(record: CharacterRecord, prefab: Prefab): Issue[] {
  const issues: Issue[] = [];
  const say = (path: string, message: string): void => {
    issues.push({ record: record.id, path, message });
  };
  const declaredSlots = new Set(prefab.slots.map((slot) => slot.name));
  const baseNodes = new Set<string>(BASE_NODE_NAMES);
  for (const [index, attachment] of (prefab.attachments ?? []).entries()) {
    const at = `attachments[${index}]`;
    if (!ATTACH_PARTS.includes(attachment.part as (typeof ATTACH_PARTS)[number])) {
      say(`${at}.part`, `"${attachment.part}" is not a node a piece can hang from (${ATTACH_PARTS.join(', ')})`);
    } else if (!baseNodes.has(attachment.part)) {
      say(`${at}.part`, `"${attachment.part}" is not part of the ${RIG_NAME} hierarchy`);
    }
    if (!SOCKET_NAMES.includes(attachment.socket as (typeof SOCKET_NAMES)[number])) {
      say(`${at}.socket`, `"${attachment.socket}" is not a socket (${SOCKET_NAMES.join(', ')})`);
    }
    if (!declaredSlots.has(attachment.slot)) {
      say(`${at}.slot`, `slot "${attachment.slot}" is not among the record's declared slots`);
    }
  }
  return issues;
}

/**
 * Family 5: uniqueness. `char.schema.json` puts `uniqueItems` on `slots`,
 * `outfits` and the arrays inside `variation`, but draft-07 compares whole objects,
 * so two slots sharing a name with different colours pass the schema and would
 * produce two glTF materials with the same name — a duplicate the renderer cannot
 * resolve by tinting.
 */
export function checkRecordUniqueness(record: CharacterRecord, prefab: Prefab): Issue[] {
  const issues: Issue[] = [];
  const say = (path: string, message: string): void => {
    issues.push({ record: record.id, path, message });
  };
  for (const slot of uniqueClash(prefab.slots, (item) => item.name)) {
    say('slots', `slot "${slot.name}" is declared more than once`);
  }
  for (const attachment of uniqueClash(prefab.attachments ?? [], (item) => item.piece)) {
    say('attachments', `piece "${attachment.piece}" is declared more than once`);
  }
  for (const outfit of uniqueClash(prefab.outfits ?? [], (item) => item.name)) {
    say('outfits', `outfit "${outfit.name}" is declared more than once`);
  }
  if (prefab.rig !== RIG_NAME) say('rig', `only "${RIG_NAME}" is a known rig`);
  if (prefab.version !== 1) say('version', `only prefab version 1 is understood, got ${String(prefab.version)}`);
  return issues;
}

/**
 * Family 4: budgets, measured on the built asset rather than the prefab, because
 * the prefab does not state a triangle count — the tessellation knobs do. Measuring
 * after the fact is the only way the cap means anything (`06:84-85`).
 *
 * The origin clause is here too: `06:68` puts the root between the feet at `y = 0`,
 * and the only honest proof is that the lowest vertex of the whole asset is on the
 * floor. Node parent order is checked in the same pass because both are properties
 * of the emitted hierarchy.
 */
export function checkBuiltAsset(asset: BuiltAsset): Issue[] {
  const issues: Issue[] = [];
  const say = (path: string, message: string): void => {
    issues.push({ record: asset.assetId, path, message });
  };
  const cap = asset.tier === 'named' ? BUDGET.namedTriangles : BUDGET.genericTriangles;
  if (asset.triangles > cap) {
    say('triangles', `${String(asset.triangles)} triangles exceeds the ${asset.tier} cap of ${String(cap)}`);
  }
  if (asset.nodes.length > BUDGET.nodes) {
    say('nodes', `${String(asset.nodes.length)} nodes exceeds the cap of ${String(BUDGET.nodes)}`);
  }
  if (asset.materials.length > BUDGET.slots) {
    say('slots', `${String(asset.materials.length)} slots exceeds the closed vocabulary of ${String(BUDGET.slots)}`);
  }
  for (const material of uniqueClash(asset.materials, (item) => item.name)) {
    say('slots', `material "${material.name}" would be emitted twice`);
  }

  const emitted = asset.nodes
    .filter((node) => node.mesh !== null)
    .flatMap((node) => {
      const spec = node.mesh as NonNullable<typeof node.mesh>;
      return spec.morphTargets.map((target) => ({
        node: node.name,
        name: target.name,
        index: target.index,
        weight: spec.weights[target.index] ?? 0,
      }));
    });
  if (emitted.length !== BUDGET.morphTargets) {
    say(
      'morphTargets',
      `${String(emitted.length)} morph targets emitted, exactly ${String(BUDGET.morphTargets)} required`,
    );
  }
  for (const expected of MORPH_TARGETS) {
    const found = emitted.find(
      (target) => target.node === expected.part && target.name === expected.target && target.index === expected.index,
    );
    if (found === undefined) {
      say(
        'morphTargets',
        `${expected.part} must carry target "${expected.target}" at index ${String(expected.index)} (06:71-76 fixes the index)`,
      );
    }
  }
  for (const target of emitted) {
    if (!(target.weight >= 0 && target.weight <= 1)) {
      say('morphs', `influence ${String(target.weight)} on "${target.name}" is outside [0, 1] (06:76)`);
    }
  }

  if (asset.bounds.min[1] !== 0) {
    say(
      'bounds.min',
      `lowest vertex is y=${String(asset.bounds.min[1])}; the rig must stand between its feet on y=0 (06:68)`,
    );
  }
  if (asset.bounds.max[1] - asset.bounds.min[1] < 0.1) {
    say('bounds', `asset is only ${String(asset.bounds.max[1] - asset.bounds.min[1])} m tall — degenerate`);
  }

  const seen = new Map<string, number>();
  for (const [index, node] of asset.nodes.entries()) {
    if (node.parent !== null) {
      const parentIndex = seen.get(node.parent);
      if (parentIndex === undefined) {
        say('nodes', `node "${node.name}" names parent "${node.parent}", which does not exist`);
      } else if (parentIndex > index) {
        say('nodes', `node "${node.name}" is emitted before its parent "${node.parent}"`);
      }
    }
    seen.set(node.name, index);
  }
  return issues;
}

/**
 * Identity of the shared generic body. One `.glb` serves every generic record, so
 * `06:81` makes any difference in `rig`, proportions or slots between them an
 * error. Key order is written out from `PROPORTION_KEYS` rather than trusting
 * `JSON.stringify`'s insertion order, so two records that differ only in key order
 * still compare equal.
 */
export function genericBaseKey(prefab: Prefab): string {
  const proportions = PROPORTION_KEYS.map((key) => `${key}=${String(prefab.proportions[key])}`).join(',');
  const slots = [...prefab.slots]
    .sort((a, b) => a.name.localeCompare(b.name))
    .map((slot) => `${slot.name}:${slot.color}:${String(slot.roughness ?? '')}:${String(slot.metalness ?? '')}`)
    .join(',');
  return `${prefab.rig}|${proportions}|${slots}`;
}
