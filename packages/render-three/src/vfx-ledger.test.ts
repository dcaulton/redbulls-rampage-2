import { describe, expect, it, vi } from "vitest";
import { Group, type Mesh, MeshBasicMaterial, SphereGeometry } from "three";
import type { VfxCue, VfxId } from "@rbr2/shared";

import { createPooledMarker, VFX_DEFAULT_SCALE, VFX_LIFETIME_TICKS, VfxLedger } from "./vfx-ledger";

const SMOKE = "vfx.smoke_bomb" satisfies VfxId;
const PEEL = "vfx.peel_banana" satisfies VfxId;

function cue(vfxId: VfxId = SMOKE, x = 0, overrides: Partial<VfxCue> = {}): VfxCue {
  return { vfxId, position: { x, y: 1, z: 0 }, ...overrides };
}

interface Rig {
  parent: Group;
  geometry: SphereGeometry;
  material: MeshBasicMaterial;
  markerFor: (cue: VfxCue) => Mesh;
  warnings: string[];
}

function rig(): Rig {
  const parent = new Group();
  const geometry = new SphereGeometry(0.5, 8, 6);
  const material = new MeshBasicMaterial();
  return {
    parent,
    geometry,
    material,
    markerFor: (markerCue) => createPooledMarker(markerCue, geometry, material),
    warnings: [],
  };
}

function ledgerFor(r: Rig, limit = 10, lifetimeTicks?: number): VfxLedger {
  return new VfxLedger(r.parent, r.markerFor, limit, (message) => r.warnings.push(message), lifetimeTicks);
}

describe("createPooledMarker", () => {
  it("places a marker named after the content id", () => {
    const { geometry, material } = rig();
    const marker = createPooledMarker(cue(SMOKE, 3), geometry, material);
    expect(marker.name).toBe(`vfx:${SMOKE}`);
    expect(marker.position.toArray()).toEqual([3, 1, 0]);
  });

  it("scales the default puff by the cue's scale, defaulting to 1", () => {
    const { geometry, material } = rig();
    expect(createPooledMarker(cue(), geometry, material).scale.x).toBe(VFX_DEFAULT_SCALE);
    expect(createPooledMarker(cue(SMOKE, 0, { scale: 2.5 }), geometry, material).scale.x).toBeCloseTo(
      VFX_DEFAULT_SCALE * 2.5,
      6,
    );
  });

  it("reuses the pooled geometry and material rather than allocating per cue", () => {
    const { geometry, material, markerFor } = rig();
    expect(markerFor(cue()).geometry).toBe(geometry);
    expect(markerFor(cue(PEEL)).material).toBe(material);
  });
});

describe("VfxLedger", () => {
  it("places a cue in the scene and records it against the spawn tick", () => {
    const r = rig();
    const ledger = ledgerFor(r);
    const record = ledger.spawn(cue(SMOKE, 2), 100);
    expect(record?.spawnedTick).toBe(100);
    expect(ledger.activeCount()).toBe(1);
    expect(ledger.active()).toEqual([record]);
    expect(r.parent.children).toHaveLength(1);
  });

  it("refuses to allocate anything once the budget is full", () => {
    const r = rig();
    const markerFor = vi.fn(r.markerFor);
    const ledger = new VfxLedger(r.parent, markerFor, 2, (message) => r.warnings.push(message));

    expect(ledger.spawn(cue(SMOKE), 0)).not.toBeNull();
    expect(ledger.spawn(cue(PEEL), 0)).not.toBeNull();
    expect(ledger.spawn(cue("vfx.tart"), 0)).toBeNull();

    expect(ledger.activeCount()).toBe(2);
    expect(ledger.droppedCount()).toBe(1);
    expect(markerFor).toHaveBeenCalledTimes(2);
    expect(r.parent.children).toHaveLength(2);
    expect(r.warnings).toHaveLength(1);
    expect(r.warnings[0]).toContain("VFX budget full (2 active");
  });

  it("expires cues at the default half-second lifetime", () => {
    const r = rig();
    const ledger = ledgerFor(r);
    ledger.spawn(cue(), 100);

    expect(ledger.age(100 + VFX_LIFETIME_TICKS - 1)).toBe(0);
    expect(ledger.activeCount()).toBe(1);
    expect(ledger.age(100 + VFX_LIFETIME_TICKS)).toBe(1);
    expect(ledger.activeCount()).toBe(0);
    expect(r.parent.children).toHaveLength(0);
  });

  it("ages only the cues that are old enough", () => {
    const r = rig();
    const ledger = ledgerFor(r, 10, 10);
    ledger.spawn(cue(SMOKE), 0);
    ledger.spawn(cue(PEEL), 5);
    expect(ledger.age(12)).toBe(1);
    expect(ledger.activeCount()).toBe(1);
    expect(ledger.age(15)).toBe(1);
    expect(ledger.activeCount()).toBe(0);
  });

  it("never frees the pooled marker resources when a cue expires", () => {
    const r = rig();
    const geometryDispose = vi.spyOn(r.geometry, "dispose");
    const materialDispose = vi.spyOn(r.material, "dispose");
    const ledger = ledgerFor(r, 10, 5);

    ledger.spawn(cue(), 0);
    ledger.age(5);
    ledger.clear();

    expect(geometryDispose).not.toHaveBeenCalled();
    expect(materialDispose).not.toHaveBeenCalled();
  });

  it("counts attached cues it cannot re-follow", () => {
    const r = rig();
    const ledger = ledgerFor(r);
    ledger.spawn(cue(SMOKE, 0, { attachTo: "entity.roger" }), 0);
    ledger.spawn(cue(PEEL, 1), 0);
    expect(ledger.activeCount()).toBe(2);
    expect(ledger.attachedCueCount()).toBe(1);
  });

  it("drops every cue on clear", () => {
    const r = rig();
    const ledger = ledgerFor(r);
    ledger.spawn(cue(SMOKE), 0);
    ledger.spawn(cue(PEEL), 1);
    ledger.clear();
    expect(ledger.activeCount()).toBe(0);
    expect(r.parent.children).toHaveLength(0);
    expect(() => ledger.clear()).not.toThrow();
  });

  it("counts drops without ever going negative on the budget", () => {
    const r = rig();
    const ledger = ledgerFor(r, 0);
    expect(ledger.spawn(cue(), 0)).toBeNull();
    expect(ledger.activeCount()).toBe(0);
    expect(ledger.droppedCount()).toBe(1);
  });
});
