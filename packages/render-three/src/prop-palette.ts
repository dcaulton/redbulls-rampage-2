/**
 * Prop material palette (WRLD-004).
 *
 * One `MeshStandardMaterial` per hex, per zone batch. The sharing rule is the one
 * `entity-visuals.ts` already applies to entities (06 "flat colours, simple materials,
 * baked lighting"): shape variety comes from geometry, colour blocking comes from a
 * small named palette, and every surface is diffuse so one shader program covers the
 * whole school. `metalness` stays at 0 — a metalness > 0 pulls in an environment map
 * the scene does not have, and reads as grey mush under ambient-only lighting.
 *
 * The cache is **per zone batch, not per adapter**, and that is a correctness decision
 * rather than a memory one. `applyZoneWeight` (`zone-roots.ts:142-160`) cross-fades a
 * streaming zone by mutating the opacity of every material inside its subtree, and
 * `zone-roots.ts:138-140` states the precondition: *"every zone stub builds its own
 * materials ... so mutating them cannot bleed into another zone"*. A module-level or
 * adapter-level palette shared by two zones would make zone A's fade repaint zone B's
 * walls translucent. It is also why nothing here is `ledger.adopt()`ed: a ledger-owned
 * material is never freed by `disposeSubtree` (`resources.ts:64-72`), which would leak
 * one material per colour per zone every time a zone streamed out.
 */

import { MeshStandardMaterial } from "three";

/**
 * 06 "flat colours, simple materials": diffuse only, no environment response.
 *
 * RNDR-009 is the reason `roughness` is 0.78 rather than 0.92. Before this pass the only lights
 * in a scene were a hemisphere fill and a directional key, so a surface's whole job was to hold a
 * colour and nothing else moved across it; 0.92 was the flattest setting that still counted as a
 * standard material. Now zones carry their own fixtures, and a corridor at 0.92 scatters a
 * fixture's pool so widely that the pools blur together and the hallway reads evenly lit again —
 * the exact defect the packet exists to close. 0.78 keeps the surface matte and cartoon-legible
 * while giving a fixture a visible near/far response along a wall or a bank of lockers.
 * `metalness` is untouched at 0: that is the term that would imply an env map this scene lacks.
 */
export const PROP_MATERIAL_STYLE = { roughness: 0.78, metalness: 0 } as const;

/**
 * The palette, as named slots rather than bare hexes.
 *
 * Values are read from the hallway blockout's existing neutrals (`HALLWAY_PALETTE`) so a
 * content-built room and the labelled fallback stub do not clash on screen, and extended
 * with saturated hues for the things a school corridor is made of — lockers, doors,
 * signage — because 06's cartoon direction asks for "bold color blocking" and a room of
 * greys reads as unfinished rather than as blocked-out.
 */
export const PROP_PALETTE = {
  wall: 0xc8d2e0,
  floor: 0x8a94a6,
  /** The substrate under a floor record's slab — visible whenever `spanY` exceeds the slab. */
  floorSkirt: 0x6f7889,
  /** Two alternating tones so a staircase separates into steps instead of merging into a wedge. */
  stairLow: 0x77808f,
  stairHigh: 0x8e97a6,
  doorFrame: 0x59616e,
  doorPanel: 0x9c6b3f,
  locker: 0x2f7f8c,
  lockerDoor: 0x3b95a3,
  furniture: 0xb98a54,
  furnitureBase: 0x8c6639,
  signPlate: 0xf2c14e,
  signPost: 0x4c5563,
  equipment: 0x6b7280,
  equipmentFace: 0xd97706,
  /** `decoration` is one part at the flattest entry in the table — the packet's own rule. */
  decoration: 0x6fae6b,
  /** Unknown or unmodelled tag: visible, unbranded, no art implied. */
  generic: 0xb8c2cc,
} as const;

export type PropPaletteSlot = keyof typeof PROP_PALETTE;

/**
 * Materials for one zone batch, created on demand and freed when the batch is.
 *
 * `dispose()` exists for callers that throw a batch away without unmounting it. The
 * normal path does not call it: when a zone leaves `setActiveZones`, `ZoneRoots.unload`
 * hands the subtree to `disposeSubtree`, which frees every material the ledger does not
 * own — and these are deliberately not ledger-owned.
 */
export class PropMaterialCache {
  private readonly materials = new Map<number, MeshStandardMaterial>();

  /** The one material for a hex, created on first use. */
  materialFor(color: number): MeshStandardMaterial {
    const existing = this.materials.get(color);
    if (existing) return existing;
    const material = new MeshStandardMaterial({
      color,
      roughness: PROP_MATERIAL_STYLE.roughness,
      metalness: PROP_MATERIAL_STYLE.metalness,
    });
    this.materials.set(color, material);
    return material;
  }

  /** Distinct colours handed out — the material half of the budget report. */
  get size(): number {
    return this.materials.size;
  }

  /** Colours handed out, in creation order (stable, so tests can pin the palette). */
  colors(): number[] {
    return [...this.materials.keys()];
  }

  dispose(): void {
    for (const material of this.materials.values()) material.dispose();
    this.materials.clear();
  }
}
