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
 */

import { type Group, type Material, type Object3D } from "three";
import type { ActiveZone, ZoneId } from "@rbr2/shared";

import { countRenderables, disposeSubtree, type ResourceLedger } from "./resources";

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

export const HIDDEN_WEIGHT = 0;
/** Weights at or above this render fully opaque (guards float noise at 1.0). */
export const OPAQUE_WEIGHT = 1 - 1e-6;

export class ZoneRoots {
  private readonly entries = new Map<ZoneId, ZoneEntry>();

  constructor(
    private readonly parent: Object3D,
    private readonly build: ZoneStubBuilder,
    private readonly ledger: ResourceLedger,
    private readonly warn: (message: string) => void = () => {},
  ) {}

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
    }
  }

  private load(zoneId: ZoneId): ZoneEntry | undefined {
    const stub = this.build(zoneId);
    if (!stub) {
      this.warn(`no scene stub for zone ${zoneId}; nothing rendered for it`);
      return undefined;
    }
    stub.root.name = `zone:${zoneId}`;
    this.parent.add(stub.root);
    const entry: ZoneEntry = { root: stub.root, weight: 1 };
    this.entries.set(zoneId, entry);
    return entry;
  }

  private unload(zoneId: ZoneId): void {
    const entry = this.entries.get(zoneId);
    if (!entry) return;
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

