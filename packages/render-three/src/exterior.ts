/**
 * RNDR-008 — the placeholder exterior: one named backdrop and one named ground plate (D-771).
 *
 * **The gap this closes** (`docs/ws6/00_decisions.md:190-197`). `05_CONTENT_AND_SCHOOL_MAP.md:364` draws the
 * v0.1 boundary in one clause a reviewer can hold the tree against — *"keep placeholder skybox/backdrop"* —
 * and the tree had half of it: `SCENE_BACKGROUND_COLOR = 0x1b2130` (`render-three.ts:145`, which is the line
 * D-771 cites as `:144` at its own tree) is assigned to `scene.background` (`:487`, D-771's `:453`), so "the
 * outside" was a flat colour behind whatever geometry a zone left
 * adjacent to the facade. D-771:199-202 is why that is a defect rather than a look: a flat colour "is the one
 * thing that cannot be *checked* — `0x1b2130` is indistinguishable from 'the backdrop did not build'". The
 * zone's own bounds stop at `z −24` behind a 2.8 m perimeter wall, and the chase rig pulls up to
 * `CAMERA_DISTANCE_MAX = 12` m (`camera-rig.ts:124`), so there is a lot of frame that belongs to no object.
 *
 * **The rule**: every pixel outside a zone's authored geometry is produced by something a test can name.
 *
 * So there are exactly two objects — **a gradient backdrop and a ground plate** — which D-771:208-212 specify
 * as a set: the backdrop is "a large inward-facing surface behind and around the school's perimeter", the
 * ground is "one flat plate under the north facade and the lobby's perimeter, extending to the backdrop". No
 * facade, sky texture, stars, weather, trees, time of day, parallax (`:221-224`), and no diorama — that is
 * `README.md` §5 Q4's question, flagged for the human, and `01_sequence.md:147-148` says a packet that builds
 * one "has left its owned paths".
 *
 * **`SCENE_BACKGROUND_COLOR` is demoted, not deleted** (D-771:215-217). It stays on `scene.background` as the
 * **last resort** — what the frame shows above the backdrop's rim, or if the builder ever failed — and stops
 * being the whole visible outside. It is also this file's *seed*: the backdrop's two stops are multiples of
 * it, so the demotion is arithmetic, not a new palette. Renaming the constant is a separate decision and is
 * flagged in `RNDR-008.md`, not made here.
 *
 * Both objects are **render-only**, and the mechanism is worth stating exactly: `collectSceneQueryTargets`
 * (`render-three.ts:1586`) collects *every visible mesh* it is handed, with no `userData` test at all —
 * so what keeps the plate out of a scene query is not a missing record, it is that `raycastScene` walks
 * `[zoneRoot, entityRoot]` and this module hangs off `rbr2.exterior` instead (`render-three.ts:904-921`). The
 * false-condition guarded here is this packet's own — a 200 m placeholder answering a downward probe as if it
 * were level geometry — and it sits beside TRUE-4's proxy (`docs/ws6/README.md:59`), which asks that the
 * backdrop be *a named placeholder* and `SCENE_BACKGROUND_COLOR` "remain only as the fallback". Both are
 * enforced by an attachment point, and `exterior.test.ts` pins that the built subtree carries no `userData` of
 * its own so it cannot become a query answer by some later packet moving it.
 */
import {
  BackSide,
  BufferAttribute,
  Color,
  CylinderGeometry,
  Group,
  Mesh,
  MeshBasicMaterial,
  MeshStandardMaterial,
  PlaneGeometry,
} from "three";
import type { QualityTier } from "@rbr2/shared";

import { SCENE_BACKGROUND_COLOR } from "./render-three";

/**
 * The two objects' names, exported so no `render-three.ts` call site carries a string literal (the plan's
 * wording: `docs/ws6/01_sequence.md:138-139` — "names a test can assert on (`RENDERER_EXTERIOR_NAMES`,
 * exported, one per object, no string literals scattered in `render-three.ts`)").
 *
 * These are the *only* spellings. `renderer.sceneGraph().getObjectByName(RENDERER_EXTERIOR_NAMES.ground)`
 * is what makes D-771's falsifier checkable ("a flat colour behind whatever geometry the zone happens to
 * leave adjacent to the facade" — `docs/ws6/00_decisions.md:193-194`) instead of eyeballed: an object with a
 * name can be asked whether it exists, how many draw calls it costs, and whether the camera can see it.
 */
export const RENDERER_EXTERIOR_NAMES = {
  /**
   * The Group both objects are built under, and the name a screenshot review or an inspector searches for.
   *
   * It carries the adapter's `rbr2.` prefix because it is a direct child of `rbr2.scene`, sibling of
   * `rbr2.zones` and `rbr2.characters` — `render-three.ts` mounts this group rather than wrapping it in a root
   * of its own, so there is exactly one name per object (`01_sequence.md:138-139`).
   */
  root: "rbr2.exterior",
  /** The flat ground plate: D-771's "one flat plate under the north facade and the lobby's perimeter". */
  ground: "placeholder.ground_plate",
  /** The inward-facing cylinder: D-771's "a large inward-facing surface behind and around the perimeter". */
  backdrop: "placeholder.backdrop",
} as const;

export type ExteriorObjectName = (typeof RENDERER_EXTERIOR_NAMES)[keyof typeof RENDERER_EXTERIOR_NAMES];

/**
 * The backdrop: a `CylinderGeometry` of this radius, open-ended, drawn from the inside (`BackSide`), centred on
 * **the camera** rather than on the world — `ThreeRenderer.render` re-centres the exterior group before every
 * draw, and the invariant below is the reason it has to.
 *
 * 80 m is far-plane arithmetic, not a feeling. `CAMERA_FAR = 120` m (`camera-rig.ts:30`) and the chase rig parks
 * the eye up to `CAMERA_DISTANCE_MAX = 12` m behind its target (`camera-rig.ts:124`), so the wall in front of the
 * frame has to satisfy **`radius + CAMERA_DISTANCE_MAX < CAMERA_FAR`** — 92 < 120 — which `exterior.test.ts`
 * pins, because a backdrop outside the frustum draws nothing and no unit test that owns no camera would notice.
 *
 * It follows the eye because the strip a player walks is ~170 m of `05`'s Rodeo Drive: a wall centred on the
 * origin wide enough to enclose that is by definition wider than the frustum, and one narrow enough to fit the
 * frustum the player can walk out of. Following the eye is what makes 80 m serve both ends — and it is why
 * nothing on this plate can ever be measured against a facade, which is `CONTENT-003`'s ground, not this one.
 */
export const EXTERIOR_BACKDROP_RADIUS_M = 80;
/**
 * The cylinder's lower rim — the horizon itself.
 *
 * It is at `y 0` and not slung below the plate for looks: the cylinder is built with one height segment, so
 * its only vertex rows are its two rims, and vertex-coloured shading can only be authored *at* a row. The
 * first cut of this constant was `-0.27 * R` at the 300 m radius this file then carried, which put the horizon
 * stop 81 m under the plate and left the
 * pixels a player actually sees as a 40 % blend toward the zenith stop — a gradient whose lighter stop is
 * nowhere in the frame. `exterior.test.ts` now pins a vertex onto `y 0` so that cannot come back.
 *
 * Nothing needs painting below it: from eye height the whole region under the horizon is the plate, which
 * reaches to 100 m from the eye and so past this wall's 80 m (`EXTERIOR_GROUND_EXTENT_M`) before the wall ends.
 */
export const EXTERIOR_BACKDROP_BASE_Y_M = 0;
/** The cylinder's upper rim; above it the frame shows `SCENE_BACKGROUND_COLOR`, which is the last resort. */
export const EXTERIOR_BACKDROP_TOP_Y_M = 0.4 * EXTERIOR_BACKDROP_RADIUS_M;
/**
 * Where the two gradient stops sit in world Y.
 *
 * The horizon stop is at `y = 0`, not at the cylinder's base: seen from a metre or so above a flat plane,
 * the horizon *is* the level of the ground, so pinning the lighter stop to `y 0` is what keeps the gradient
 * reading as "distance" from every camera height the chase rig can reach. The zenith stop is the rim.
 */
export const EXTERIOR_BACKDROP_HORIZON_Y_M = 0;
export const EXTERIOR_BACKDROP_ZENITH_Y_M = EXTERIOR_BACKDROP_TOP_Y_M;

/**
 * How much brighter each stop is than the void it is derived from, per quality tier.
 *
 * D-771:209-210 asks for "a two-stop vertical gradient derived from `SCENE_BACKGROUND_COLOR` at the low tier
 * and a softer horizon at the high tier (the existing `qualityTier` seam)". `SCENE_BACKGROUND_COLOR` is the
 * **seed**, so every multiplier below is `>= 1` and the low tier is the flattest pair — the seam is the
 * horizon's softness, which is the one thing a weak device can afford to lose.
 *
 * The multipliers are a proposal, not art direction. `00_visual_style.md`'s palette tables carry no exterior
 * entries yet (`05:193` keeps that call for the art pack), so these are the wave's placeholder colours and
 * `RNDR-008.md` flags them for review.
 */
export const EXTERIOR_BACKDROP_STOP_MULTIPLIERS: Record<QualityTier, ExteriorGradientStops> = {
  low: { zenith: 1.34, horizon: 2.05 },
  medium: { zenith: 1.42, horizon: 2.4 },
  high: { zenith: 1.5, horizon: 2.75 },
};

export interface ExteriorGradientStops {
  /** Multiplier on the seed at the cylinder's rim (the darker stop, overhead). */
  readonly zenith: number;
  /** Multiplier on the seed at `y 0` (the lighter stop, at distance). */
  readonly horizon: number;
}

export interface ExteriorStops {
  readonly zenithHex: number;
  readonly horizonHex: number;
}

/**
 * The two gradient stops for a tier, derived from `SCENE_BACKGROUND_COLOR` by scaling each sRGB channel.
 *
 * Scaling happens **per hex digit**, not in a `Color`: a `Color` is stored in three's linear working space
 * once `ColorManagement` is on (three r182), so multiplying it and writing the result back would make this
 * function's output depend on the colour-management mode. Scaling the sRGB hex is arithmetic on the authored
 * value, which is what makes the e2e oracle able to recompute these numbers from the same two exports.
 *
 * Both stops are clamped to `0xff` per channel, so no tier can produce a wrapped (magenta) pixel.
 */
export function exteriorGradientStops(qualityTier: QualityTier): ExteriorStops {
  const multipliers = EXTERIOR_BACKDROP_STOP_MULTIPLIERS[qualityTier] ?? EXTERIOR_BACKDROP_STOP_MULTIPLIERS.low;
  return {
    zenithHex: scaleRgbHex(SCENE_BACKGROUND_COLOR, multipliers.zenith),
    horizonHex: scaleRgbHex(SCENE_BACKGROUND_COLOR, multipliers.horizon),
  };
}

function scaleRgbHex(hex: number, factor: number): number {
  const scale = (channel: number) => Math.min(0xff, Math.round(channel * factor));
  const red = scale((hex >> 16) & 0xff);
  const green = scale((hex >> 8) & 0xff);
  const blue = scale(hex & 0xff);
  return (red << 16) | (green << 8) | blue;
}

/**
 * The ground plate's tone: D-771's "a neutral tone a later wave's art direction can replace" (`:212`).
 *
 * This one hex is **not** derived from the seed. The plate is the object that must be tellable apart from the
 * sky it meets — the horizon is only a horizon if the two surfaces disagree — and it is the surface the wave
 * expects to be replaced first, so it gets its own constant rather than a multiplier.
 */
export const EXTERIOR_GROUND_COLOR = 0x2b3340;

/**
 * The plate's extent in metres, square and centred on the camera with the rest of the exterior.
 *
 * D-771:211-212 asks for one plate "under the north facade and the lobby's perimeter, extending to the
 * backdrop". The rule the number has to satisfy is `extent / 2 > EXTERIOR_BACKDROP_RADIUS_M` — 100 > 80 — so the
 * plate always reaches past the wall and **the wall is the thing that ends the frame**, never the plate. Pointing
 * the other way round (a plate wider than the wall) is how you get the artefact D-771:222-223 forbids: the hard
 * edge of a plate meeting the sky. Here the far edge sits behind the wall from any eye at the centre, and the
 * frustum closes over the rest. It is one quad, so the extent costs nothing; the number exists to be argued with
 * and to be asserted on, not to be tuned.
 */
export const EXTERIOR_GROUND_EXTENT_M = 200;

export interface PlaceholderExterior {
  readonly root: Group;
  readonly ground: Mesh;
  readonly backdrop: Mesh;
}

/**
 * Build the placeholder exterior: the plate and the cylinder, named, under one group.
 *
 * `qualityTier` is passed in rather than read here because the renderer owns the tier (`ThreeRendererOptions
 * .qualityTier`); the alternative — a second copy of the tier default living in this module — is the drift D
 * -771's own "built from its own constants and nothing else" is written to prevent.
 *
 * Neither object is geometry anything else can mistake for level content. `raycastScene()` walks
 * `[zoneRoot, entityRoot]` only (`render-three.ts:904-921`) and this subtree hangs off `rbr2.exterior`, which
 * is the whole reason the plate can be 200 m across, riding with the camera, without becoming the floor of the
 * game: the
 * false-condition — a placeholder answering a downward scene query as though it were authored geometry — is
 * enforced by where the object is hung, and
 * `exterior.test.ts` pins that the builder sets no `userData` on anything, so a later packet that moves the
 * root cannot silently hand physics' ray casts a surface authored a metre under the player's feet.
 */
export function buildPlaceholderExterior(qualityTier: QualityTier): PlaceholderExterior {
  const stops = exteriorGradientStops(qualityTier);

  const ground = new Mesh(
    new PlaneGeometry(EXTERIOR_GROUND_EXTENT_M, EXTERIOR_GROUND_EXTENT_M, 1, 1),
    new MeshStandardMaterial({ color: EXTERIOR_GROUND_COLOR, roughness: 1, metalness: 0 }),
  );
  ground.name = RENDERER_EXTERIOR_NAMES.ground;
  // The geometry is authored in the XY plane; `rotateX(-PI/2)` (not the mesh's rotation) keeps the mesh's own
  // transform identity, so `localToWorld` on the plate means what it says and nothing downstream has to undo
  // a rotation to reason about the surface.
  ground.geometry.rotateX(-Math.PI / 2);
  ground.position.set(0, 0, 0);
  ground.receiveShadow = false;

  const backdrop = new Mesh(
    new CylinderGeometry(
      EXTERIOR_BACKDROP_RADIUS_M,
      EXTERIOR_BACKDROP_RADIUS_M,
      EXTERIOR_BACKDROP_TOP_Y_M - EXTERIOR_BACKDROP_BASE_Y_M,
      EXTERIOR_BACKDROP_SEGMENTS,
      1,
      true,
    ),
    new MeshBasicMaterial({ vertexColors: true, side: BackSide, fog: false }),
  );
  backdrop.name = RENDERER_EXTERIOR_NAMES.backdrop;
  backdrop.position.set(0, (EXTERIOR_BACKDROP_TOP_Y_M + EXTERIOR_BACKDROP_BASE_Y_M) / 2, 0);
  paintBackdropGradient(backdrop.geometry, stops, backdrop.position.y);

  const root = new Group();
  root.name = RENDERER_EXTERIOR_NAMES.root;
  root.add(ground, backdrop);

  return { root, ground, backdrop };
}

/** The cylinder's vertical segment count — low enough to be free, high enough that no facet catches the eye. */
export const EXTERIOR_BACKDROP_SEGMENTS = 48;

/**
 * Write the two-stop gradient into the cylinder's vertex colours.
 *
 * Vertex colours, not a texture: a texture would be a new asset, and D-771:214-215 forbids one ("no content
 * JSON, no schema, no props, no new asset"). The vertex attribute exists purely to paint the wall.
 *
 * `Color` is constructed with its default sRGB handling — **not** `setHex(hex, LinearSRGBColorSpace)` as
 * `zone-roots.ts:80-96` does for the zone tints. That idiom is right for colours authored to be seen through
 * the pipeline; here the hexes are derived arithmetic whose exact output the e2e oracle recomputes, so the
 * framebuffer value must match them, and the default sRGB-in route is what makes that true.
 */
function paintBackdropGradient(geometry: CylinderGeometry, stops: ExteriorStops, offsetY: number): void {
  const position = geometry.getAttribute("position");
  const colors = new Float32Array(position.count * 3);
  const zenith = new Color(stops.zenithHex);
  const horizon = new Color(stops.horizonHex);
  const span = EXTERIOR_BACKDROP_ZENITH_Y_M - EXTERIOR_BACKDROP_HORIZON_Y_M;
  const mixed = new Color();
  for (let vertex = 0; vertex < position.count; vertex += 1) {
    // Cylinder vertices are local and the mesh is offset to the cylinder's midpoint, so local y spans
    // [-height/2, +height/2] and the horizon latitude is `localY == -offsetY`. Both endpoints of the span are
    // rim rows, which is the only reason the two authored stops survive into the frame unblended.
    const localY = position.getY(vertex);
    const worldY = localY + offsetY;
    const t = span === 0 ? 0 : (worldY - EXTERIOR_BACKDROP_HORIZON_Y_M) / span;
    mixed.copy(horizon).lerp(zenith, Math.min(1, Math.max(0, t)));
    colors[vertex * 3] = mixed.r;
    colors[vertex * 3 + 1] = mixed.g;
    colors[vertex * 3 + 2] = mixed.b;
  }
  geometry.setAttribute("color", new BufferAttribute(colors, 3));
}

/** Detach and release both objects. Idempotent: safe to call on an exterior already disposed. */
export function disposePlaceholderExterior(interior: PlaceholderExterior | null): void {
  if (!interior) {
    return;
  }
  interior.root.removeFromParent();
  for (const mesh of [interior.ground, interior.backdrop]) {
    mesh.geometry.dispose();
    const material = mesh.material;
    if (Array.isArray(material)) {
      for (const entry of material) {
        entry.dispose();
      }
    } else {
      material.dispose();
    }
  }
}
