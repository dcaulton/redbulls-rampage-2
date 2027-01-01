/**
 * Zone-scoped lighting (RNDR-009).
 *
 * The defect this closes: `ThreeRenderer` installed the scene's only two lights — one hemisphere fill and one
 * directional key — and every zone was lit by exactly those. A hallway therefore received the same irradiance on
 * every surface it showed, which is what "flat unlit boxes" describes: not dark, just *even*. The blockout's ceiling
 * strips (`hallway-stub.ts`) were emissive surfaces that cast nothing, so the brightest things in the corridor were
 * the only things in it that did not receive light.
 *
 * The rule this file owns is that a zone's lights belong to the zone. They are planned from the shape the zone's own
 * geometry occupies, installed under that zone's root by `zone-roots.ts`, faded with its streaming weight, and freed
 * with it. `hallway-stub.ts`'s header used to say lights are scene-level "so the per-zone light count stays at
 * zero"; that invariant is what RNDR-009 replaces, and the replacement is bounded rather than open-ended —
 * {@link zoneLightBudget} keeps the whole scene inside 06's per-backend dynamic-light ceiling.
 *
 * Two deliberate refusals:
 *
 *   - **No content coupling.** Placement comes from the built subtree's bounding box, not from prop records, so a
 *     content-fed zone, the blockout fallback and a two-mesh test stub all get fixtures on the same rule, and no
 *     content pack can be asked to carry lighting intent it was never authored to carry.
 *   - **No shadow casting.** 06:88 "baked lighting" and 07's one-shadow-casting-light fallback budget are unchanged
 *     by this packet; `castShadow` stays `false` on every light installed here, and `renderer.shadowMap.enabled`
 *     stays off in both backends.
 */

import { Group, PointLight, type Box3, type Object3D } from "three";
import type { QualityTier, RendererBackend } from "@rbr2/shared";

import { BACKEND_BUDGET_LIMITS } from "./budgets";

/** Prefix of the scene-graph names this file creates: `rbr2.zone-lights:<zoneId>[:<index>]`. */
export const ZONE_LIGHT_ROOT_NAME = "rbr2.zone-lights";

/**
 * The lights `ThreeRenderer` puts in the scene itself, counted here so the budget arithmetic below is expressible
 * without importing the adapter (which would be a cycle — `render-three.ts` imports this file).
 */
export const SCENE_LIGHT_COUNT = 2;

/**
 * Slots held back from 06's dynamic-light ceiling rather than spent on zone fixtures.
 *
 * One, deliberately: `checkBudget` trips at `used > limit`, so spending the ceiling exactly would leave the scene
 * one light away from a budget warning every time something else asks for a light (a future content-authored lamp is
 * the obvious candidate). The headroom is what keeps "at budget" and "over budget" from being adjacent.
 */
export const ZONE_LIGHT_HEADROOM = 1;

/** How one quality tier lays fixtures out and how hard it drives them. */
export interface ZoneLightTierTuning {
  /** The most lights one zone may install at this tier, before the backend budget clamps it further. */
  readonly maxLights: number;
  /** Metres of corridor one fixture covers; the span divided by this is how many a zone asks for. */
  readonly spacingMetres: number;
  /** How far below the zone's highest point a fixture hangs. */
  readonly mountInsetMetres: number;
  /** Illuminance the fixture is tuned to deliver on the floor directly beneath it. */
  readonly floorIlluminance: number;
  /** Upper bound on a fixture's cutoff distance, so a huge zone does not ask for an infinitely reaching light. */
  readonly maxReachMetres: number;
  /** Warm-white, in the family of the blockout's `HALLWAY_PALETTE.lightStrip`. */
  readonly color: number;
}

/**
 * Tuning per tier.
 *
 * The tiers differ in fixture *count* first, because that is the term that costs a program variant and a longer
 * per-fragment loop on the WebGL2 path; reach and illuminance stay close enough that a `low` device shows the same
 * pools, just fewer of them. That is what makes the packet's exit gate ("observable under the same quality tier")
 * true of the shipped page, which boots at `low` on this machine and in CI.
 */
export const ZONE_LIGHT_TUNING: Readonly<Record<QualityTier, ZoneLightTierTuning>> = {
  high: {
    maxLights: 5,
    spacingMetres: 6.5,
    mountInsetMetres: 0.45,
    floorIlluminance: 2.1,
    maxReachMetres: 14,
    color: 0xffe4bd,
  },
  medium: {
    maxLights: 4,
    spacingMetres: 8,
    mountInsetMetres: 0.45,
    floorIlluminance: 2,
    maxReachMetres: 13,
    color: 0xffe4bd,
  },
  low: {
    maxLights: 3,
    spacingMetres: 10.5,
    mountInsetMetres: 0.45,
    floorIlluminance: 1.9,
    maxReachMetres: 12,
    color: 0xffe4bd,
  },
};

/**
 * How many zone fixtures the whole scene may install, given the backend and tier already chosen.
 *
 * The backend ceiling is the binding constraint on WebGL2: 5 total, minus {@link SCENE_LIGHT_COUNT}, minus
 * {@link ZONE_LIGHT_HEADROOM}, leaves 2. The tier cap only binds on WebGPU, where the ceiling is 10.
 */
export function zoneLightBudget(backend: RendererBackend, qualityTier: QualityTier): number {
  const ceiling = BACKEND_BUDGET_LIMITS[backend].dynamicLights - SCENE_LIGHT_COUNT - ZONE_LIGHT_HEADROOM;
  return Math.max(0, Math.min(ceiling, ZONE_LIGHT_TUNING[qualityTier].maxLights));
}

/** One fixture: where it hangs, how hard it shines, and how far it reaches. */
export interface ZoneLightPlacement {
  readonly position: readonly [number, number, number];
  readonly intensity: number;
  /** `PointLight.distance` — the cutoff beyond which the fixture contributes nothing. */
  readonly reachMetres: number;
  readonly color: number;
}

/** The division of labour between the two horizontal dimensions: long axis gets fixtures, short one the centre. */
export interface ZoneSpan {
  readonly spanAlongMetres: number;
  readonly spanAcrossMetres: number;
  readonly alongAxis: "x" | "z";
  readonly minY: number;
  readonly maxY: number;
}

/**
 * The corridor a subtree occupies, reduced to what fixture placement needs.
 *
 * Kept as its own function so the "which axis is long" rule is testable on a box rather than only through a scene
 * graph, and so a caller that already knows its extents (a future content-authored zone) can feed them in directly.
 */
export function zoneSpanOf(bounds: Box3): ZoneSpan | null {
  if (bounds.isEmpty()) return null;
  const spanX = bounds.max.x - bounds.min.x;
  const spanZ = bounds.max.z - bounds.min.z;
  if (!Number.isFinite(spanX) || !Number.isFinite(spanZ)) return null;
  const alongAxis: "x" | "z" = spanX >= spanZ ? "x" : "z";
  const along = alongAxis === "x" ? spanX : spanZ;
  const across = alongAxis === "x" ? spanZ : spanX;
  if (along <= 0 || !Number.isFinite(bounds.max.y) || !Number.isFinite(bounds.min.y)) return null;
  return { spanAlongMetres: along, spanAcrossMetres: across, alongAxis, minY: bounds.min.y, maxY: bounds.max.y };
}

/**
 * Where a zone's fixtures go, in world space, derived from the space its geometry occupies.
 *
 * The three rules worth stating, because the tests state them back:
 *
 *   - fixtures are spaced evenly along the zone's **long** axis and centred across it, so a corridor gets a run of
 *     pools down its middle rather than one bright end;
 *   - a fixture hangs `mountInsetMetres` below the zone's highest point, or at the mid-height of a zone too short to
 *     inset — a 40 cm room does not get a lamp through its floor;
 *   - intensity is solved for a target illuminance on the floor beneath the fixture, so a tall atrium needs a harder
 *     bulb than a 3.4 m corridor and a one-metre test stub gets a candle. With three.js' physical units
 *     (`decay = 2`) irradiance at distance `d` is `intensity / d²`, hence the square.
 *
 * `maxLights` is the caller's remaining budget: it is never exceeded, and `0` answers `[]`.
 */
export function planZoneLights(
  bounds: Box3,
  options: { readonly qualityTier: QualityTier; readonly maxLights: number },
): ZoneLightPlacement[] {
  const tuning = ZONE_LIGHT_TUNING[options.qualityTier] ?? ZONE_LIGHT_TUNING.low;
  const budget = Math.floor(options.maxLights);
  if (!(budget > 0)) return [];
  const span = zoneSpanOf(bounds);
  if (!span) return [];

  const asked = Math.round(span.spanAlongMetres / tuning.spacingMetres);
  const count = Math.max(1, Math.min(budget, tuning.maxLights, asked));

  const height = span.maxY - span.minY;
  const mountY = span.maxY - Math.min(tuning.mountInsetMetres, Math.max(height * 0.5, 0));
  // How far the fixture hangs above the lowest thing in the zone — the plane its pool forms on.
  const mountHeight = Math.max(mountY - span.minY, 0.25);
  const intensity = tuning.floorIlluminance * mountHeight * mountHeight;
  // Reach must clear the spacing, or the run of fixtures leaves dark seams between their pools.
  const reachMetres = Math.min(tuning.maxReachMetres, Math.max(tuning.spacingMetres * 1.5, mountHeight * 4));

  const centreAcross =
    span.alongAxis === "x" ? (bounds.min.z + bounds.max.z) / 2 : (bounds.min.x + bounds.max.x) / 2;
  const alongMin = span.alongAxis === "x" ? bounds.min.x : bounds.min.z;
  const placements: ZoneLightPlacement[] = [];
  for (let index = 0; index < count; index += 1) {
    // Bucket centres, not endpoint-inclusive steps: the outermost fixture sits half a bucket in from the zone's
    // end, so none of them is embedded in an end cap.
    const along = alongMin + (span.spanAlongMetres * (index + 0.5)) / count;
    const position: readonly [number, number, number] =
      span.alongAxis === "x" ? [along, mountY, centreAcross] : [centreAcross, mountY, along];
    placements.push({ position, intensity, reachMetres, color: tuning.color });
  }
  return placements;
}

/** The `userData` key holding a fixture's unfaded intensity. */
export const ZONE_LIGHT_BASE_INTENSITY = "rbr2ZoneLightBaseIntensity";

/**
 * The scene-graph node holding a zone's fixtures, added under the zone's own root.
 *
 * Nothing is `ledger.adopt()`ed, for the same reason zone materials are not (`prop-palette.ts` header): a
 * ledger-owned resource is never freed by `disposeSubtree`, and a light that outlived its zone's unload would go on
 * lighting a corridor that is no longer resident. A `PointLight` owns no GPU resource, so there is nothing to free
 * beyond detaching it — which `disposeSubtree`'s `root.clear()` does.
 *
 * Returns `null` for no placements, having added nothing: a zone with no geometry gets no lights.
 */
export function addZoneLights(zoneId: string, root: Group, placements: readonly ZoneLightPlacement[]): Group | null {
  if (placements.length === 0) return null;
  const group = new Group();
  group.name = `${ZONE_LIGHT_ROOT_NAME}:${zoneId}`;
  for (const [index, placement] of placements.entries()) {
    const light = new PointLight(placement.color, placement.intensity, placement.reachMetres);
    light.name = `${ZONE_LIGHT_ROOT_NAME}:${zoneId}:${index}`;
    light.decay = 2;
    light.castShadow = false;
    light.position.set(placement.position[0], placement.position[1], placement.position[2]);
    // The planned intensity is the *unfaded* one; `applyZoneLightWeight` scales from here, so a zone fading in does
    // not lose its bulbs to the fade and get them back on the last frame.
    light.userData[ZONE_LIGHT_BASE_INTENSITY] = placement.intensity;
    group.add(light);
  }
  root.add(group);
  return group;
}

/**
 * Scales a zone's fixtures with its streaming weight, on the same 0…1 rule `applyZoneWeight` uses for materials.
 *
 * A light is not a material, so the traverse that fades a zone's surfaces cannot reach these: `Light` has no
 * `material`, and the opacity walk skips it silently. Leaving that as it was would make a half-loaded zone cast full
 * pools — a cross-fade in which the incoming corridor is dimmer than the light it throws.
 *
 * Exported for `zone-roots.ts` and for the test that wants to assert the pairing; anything else that walks a scene
 * graph looking for other zones' lights is reaching where it does not belong.
 */
export function applyZoneLightWeight(root: Object3D, weight: number): void {
  const factor = Math.max(0, Math.min(1, weight));
  root.traverse((object) => {
    if (!(object instanceof PointLight)) return;
    const base = object.userData[ZONE_LIGHT_BASE_INTENSITY];
    if (typeof base !== "number") return;
    object.intensity = base * factor;
  });
}

/** Fixtures this file installed under `root` — the count `ZoneRoots` charges against the light budget. */
export function countZoneLights(root: Object3D): number {
  let count = 0;
  root.traverse((object) => {
    if (object instanceof PointLight && typeof object.userData[ZONE_LIGHT_BASE_INTENSITY] === "number") {
      count += 1;
    }
  });
  return count;
}
