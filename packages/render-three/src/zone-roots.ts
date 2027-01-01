/**
 * Zone scene-graph roots (RNDR-001a).
 *
 * `IRenderer.setActiveZones` takes `{ zoneId, weight }[]` where weight is the "stream
 * blend weight, 1 = fully loaded and visible". Canon 07 "Content loading" requires
 * zone streaming; the two meet here.
 *
 * Rules this file owns:
 *   - A zone appears in the scene graph only while the shell lists it. Content for a
 *     zone the player is not near must not be resident (07: "Zone streaming loads
 *     only referenced content for a zone").
 *   - Leaving the list is an unload: the subtree is detached and its non-shared GPU
 *     resources are freed. Cross-fade is expressible — the shell lists both zones with
 *     partial weights.
 *   - Partial weight fades the zone's own materials, so a 0.5 blend reads as a
 *     half-present corridor rather than a pop. Weight 0 keeps the subtree resident but
 *     invisible (the zone is still "active", it just contributes no pixels).
 *   - A zone's dynamic lights belong to the zone (RNDR-009). They are planned from the
 *     bounds of the stub that was just built, installed under that stub's root, faded with
 *     the same weight as its materials, and freed with the subtree. {@link ZoneRootsOptions}
 *     caps how many the scene as a whole may hold, so streaming corridors in cannot push the
 *     adapter past 06's per-backend dynamic-light ceiling.
 */

import { Box3, type Group, type Material, type Object3D } from "three";
import type { ActiveZone, QualityTier, RendererBackend, ZoneId } from "@rbr2/shared";

import { countRenderables, disposeSubtree, type ResourceLedger } from "./resources";
import {
  addZoneLights,
  applyZoneLightWeight,
  countZoneLights,
  planZoneLights,
  zoneLightBudget,
} from "./zone-lighting";

export interface ZoneStub {
  readonly root: Group;
}

/**
 * Builds the scene graph for one zone. Returning `null` means "no stub for this zone
 * yet", which is the normal state for every zone before CONTENT-002 delivers its
 * blockout data — it is not an error, and the adapter must keep working without it.
 */
export type ZoneStubBuilder = (zoneId: ZoneId) => ZoneStub | null;

interface ZoneEntry {
  root: Group;
  weight: number;
}

/**
 * How much dynamic lighting a scene may hand out (RNDR-009).
 *
 * `maxZoneLights` is the total across every resident zone, already net of the scene's own
 * lights and of the headroom {@link zoneLightBudget} holds back. Left unset, `ZoneRoots`
 * derives it from the backend and tier the adapter was constructed with; a caller that
 * passes neither gets `"webgl2"` + `"low"` — the tightest pairing, and the one this repo's
 * tests and CI boot at.
 */
export interface ZoneRootsOptions {
  readonly qualityTier?: QualityTier;
  readonly backend?: RendererBackend;
  /** Overrides the backend/tier arithmetic; wins over both when given. `0` installs no lights. */
  readonly maxZoneLights?: number;
}

export const HIDDEN_WEIGHT = 0;
/** Weights at or above this render fully opaque (guards float noise at 1.0). */
export const OPAQUE_WEIGHT = 1 - 1e-6;

export class ZoneRoots {
  private readonly entries = new Map<ZoneId, ZoneEntry>();
  private readonly qualityTier: QualityTier;
  private readonly maxZoneLights: number;
  /** Fixtures installed under resident zones right now — the renderer's budget input. */
  private zoneLightsInstalled = 0;

  constructor(
    private readonly parent: Object3D,
    private readonly build: ZoneStubBuilder,
    private readonly ledger: ResourceLedger,
    private readonly warn: (message: string) => void = () => {},
    options: ZoneRootsOptions = {},
  ) {
    this.qualityTier = options.qualityTier ?? "low";
    this.maxZoneLights =
      options.maxZoneLights ?? zoneLightBudget(options.backend ?? "webgl2", this.qualityTier);
  }

  /**
   * Dynamic lights the resident zones are holding right now — the number the light budget in
   * {@link ZoneRootsOptions} is spent against, and the number that has to fit inside 06's
   * ceiling alongside the adapter's two scene lights (`render-three.ts`).
   *
   * It is not what `stats.dynamicLights` reports: that counts the whole scene graph with
   * `countLights`, so it already includes these fixtures plus the scene's own two. This
   * counter exists because the budget has to be enforced while zones stream, and the scene
   * graph is only re-counted once per frame.
   */
  get zoneLights(): number {
    return this.zoneLightsInstalled;
  }

  /** Zone ids currently resident, in the order they were first activated. */
  activeIds(): ZoneId[] {
    return [...this.entries.keys()];
  }

  weightOf(zoneId: ZoneId): number | undefined {
    return this.entries.get(zoneId)?.weight;
  }

  roots(): Group[] {
    return [...this.entries.values()].map((entry) => entry.root);
  }

  /** Renderables across every resident zone — the per-zone draw-call budget input. */
  drawCalls(): number {
    let total = 0;
    for (const entry of this.entries.values()) {
      total += countRenderables(entry.root);
    }
    return total;
  }

  /**
   * Reconcile the scene graph with the shell's active-zone list.
   *
   * Synchronous behind an `async` signature because `IRenderer.setActiveZones` is
   * async in the contract: streaming content is expected to await asset loads. The
   * 001a blockout has nothing to await.
   */
  async setActiveZones(zones: readonly ActiveZone[]): Promise<void> {
    const wanted = new Map<ZoneId, number>();
    for (const zone of zones) {
      const existing = wanted.get(zone.zoneId);
      if (existing !== undefined) {
        // Listing a zone twice is a shell bug; the loudest weight wins so the zone
        // never renders at a weight neither caller asked for.
        this.warn(`duplicate active zone ${zone.zoneId}; using weight ${Math.max(existing, zone.weight)}`);
        wanted.set(zone.zoneId, Math.max(existing, zone.weight));
        continue;
      }
      wanted.set(zone.zoneId, zone.weight);
    }

    for (const zoneId of [...this.entries.keys()]) {
      if (!wanted.has(zoneId)) this.unload(zoneId);
    }

    for (const [zoneId, weight] of wanted) {
      const entry = this.entries.get(zoneId) ?? this.load(zoneId);
      if (!entry) continue;
      entry.weight = weight;
      applyZoneWeight(entry.root, weight);
      // A light is not a material — `applyZoneWeight`'s traverse cannot reach it, so the
      // fixtures fade on the same weight here rather than staying at full power over a
      // half-loaded corridor (RNDR-009).
      applyZoneLightWeight(entry.root, weight);
    }
  }

  private load(zoneId: ZoneId): ZoneEntry | undefined {
    const stub = this.build(zoneId);
    if (!stub) {
      this.warn(`no scene stub for zone ${zoneId}; nothing rendered for it`);
      return undefined;
    }
    stub.root.name = `zone:${zoneId}`;
    this.lightZone(zoneId, stub.root);
    this.parent.add(stub.root);
    const entry: ZoneEntry = { root: stub.root, weight: 1 };
    this.entries.set(zoneId, entry);
    return entry;
  }

  /**
   * Fixtures for a freshly built zone, planned from the bounds of what the builder made.
   *
   * Budgeted across the scene rather than per zone: the third corridor to stream in gets
   * what the first two did not spend, and a zone that arrives to a spent budget gets none.
   * It still renders — lit only by the scene's two lights, the pre-RNDR-009 look — so
   * streaming loses nothing and nothing warns.
   *
   * Bounds come from the built subtree instead of from content records on purpose: geometry
   * is where a zone's shape actually lives once it exists, so the blockout, a content-fed
   * zone and a two-mesh test stub are all lit by one rule, and no content pack is asked to
   * carry lighting intent it was not authored to carry.
   *
   * Runs before the root joins the scene graph: `Box3.setFromObject` reads world matrices,
   * and a zone root is always positioned at the origin (`ZoneRoots` never offsets it), so
   * the answer is the same either way and doing it here keeps the subtree immutable by the
   * time anything can see it.
   */
  private lightZone(zoneId: ZoneId, root: Group): void {
    const remaining = this.maxZoneLights - this.zoneLightsInstalled;
    if (remaining <= 0) return;
    const bounds = new Box3().setFromObject(root);
    const placements = planZoneLights(bounds, { qualityTier: this.qualityTier, maxLights: remaining });
    if (addZoneLights(zoneId, root, placements) === null) return;
    this.zoneLightsInstalled += countZoneLights(root);
  }

  private unload(zoneId: ZoneId): void {
    const entry = this.entries.get(zoneId);
    if (!entry) return;
    // Counted back out before the subtree is torn down, which is what lets the next zone
    // stream in claim these slots.
    this.zoneLightsInstalled = Math.max(0, this.zoneLightsInstalled - countZoneLights(entry.root));
    disposeSubtree(entry.root, this.ledger);
    this.entries.delete(zoneId);
  }

  dispose(): void {
    for (const zoneId of [...this.entries.keys()]) this.unload(zoneId);
  }
}

/**
 * Visibility plus material fade for one zone subtree.
 *
 * Only materials inside the zone are touched, and every zone stub builds its own
 * materials (shared cached materials belong to entities, and entities are not
 * zone-scoped in `RenderEntity`), so mutating them cannot bleed into another zone.
 */
export function applyZoneWeight(root: Group, weight: number): void {
  root.visible = weight > HIDDEN_WEIGHT;
  if (weight >= OPAQUE_WEIGHT) {
    forEachMaterial(root, (material) => {
      material.opacity = 1;
      material.transparent = false;
      material.depthWrite = true;
    });
    return;
  }
  const opacity = Math.max(0, Math.min(1, weight));
  forEachMaterial(root, (material) => {
    material.opacity = opacity;
    material.transparent = true;
    // A half-faded zone must not write depth, or its transparent surfaces occlude the
    // zone fading in behind them.
    material.depthWrite = false;
  });
}

function forEachMaterial(root: Object3D, visit: (material: Material) => void): void {
  root.traverse((object) => {
    const holder = object as Object3D & { material?: Material | Material[] };
    const material = holder.material;
    if (!material) return;
    if (Array.isArray(material)) {
      for (const single of material) visit(single);
      return;
    }
    visit(material);
  });
}

