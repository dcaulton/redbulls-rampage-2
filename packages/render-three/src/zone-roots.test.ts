import { describe, expect, it, vi } from "vitest";
import { BoxGeometry, Group, Mesh, MeshStandardMaterial, PointLight, type BufferGeometry } from "three";
import type { ActiveZone, ZoneId } from "@rbr2/shared";

import {
  applyZoneWeight,
  HIDDEN_WEIGHT,
  OPAQUE_WEIGHT,
  ZoneRoots,
  type ZoneRootsOptions,
  type ZoneStub,
} from "./zone-roots";
import { ResourceLedger } from "./resources";

const A = "zone.a" as ZoneId;
const B = "zone.b" as ZoneId;
const C = "zone.c" as ZoneId;

function zone(zoneId: ZoneId, weight = 1): ActiveZone {
  return { zoneId, weight };
}

function makeStub(): ZoneStub {
  const root = new Group();
  root.add(new Mesh(new BoxGeometry(1, 1, 1), new MeshStandardMaterial()));
  root.add(new Mesh(new BoxGeometry(1, 1, 1), new MeshStandardMaterial()));
  return { root };
}

/**
 * A `length`-metre corridor along x. `ZoneRoots` plans fixtures from the bounds of whatever a
 * stub builder produced, so the test stubs decide how many a zone asks for.
 */
function makeCorridorStub(length = 24): ZoneStub {
  const root = new Group();
  const floor = new Mesh(new BoxGeometry(length, 0.1, 4), new MeshStandardMaterial());
  const ceiling = new Mesh(new BoxGeometry(length, 0.1, 4), new MeshStandardMaterial());
  ceiling.position.y = 3.4;
  root.add(floor, ceiling);
  return { root };
}

interface Harness {
  roots: ZoneRoots;
  parent: Group;
  ledger: ResourceLedger;
  warnings: string[];
  builds: ZoneId[];
}

function harness(
  known: readonly ZoneId[] = [A, B],
  options: ZoneRootsOptions = {},
  stub: () => ZoneStub = makeStub,
): Harness {
  const parent = new Group();
  const ledger = new ResourceLedger();
  const warnings: string[] = [];
  const builds: ZoneId[] = [];
  const roots = new ZoneRoots(
    parent,
    (zoneId) => {
      if (!known.includes(zoneId)) return null;
      builds.push(zoneId);
      return stub();
    },
    ledger,
    (message) => warnings.push(message),
    options,
  );
  return { roots, parent, ledger, warnings, builds };
}

function lightsUnder(root: Group): PointLight[] {
  const lights: PointLight[] = [];
  root.traverse((object) => {
    if (object instanceof PointLight) lights.push(object);
  });
  return lights;
}

function zoneGroup(h: Harness, index = 0): Group {
  const child = h.parent.children[index];
  if (!(child instanceof Group)) throw new Error("expected a zone group");
  return child;
}

function resident(h: Harness, index = 0): Group {
  const root = h.roots.roots()[index];
  if (!(root instanceof Group)) throw new Error("expected a resident zone group");
  return root;
}

function materialOf(root: Group): MeshStandardMaterial {
  const child = root.children[0];
  if (!(child instanceof Mesh)) throw new Error("expected a mesh child");
  return child.material as MeshStandardMaterial;
}

function geometryOf(root: Group): BufferGeometry {
  const child = root.children[0];
  if (!(child instanceof Mesh)) throw new Error("expected a mesh child");
  return child.geometry;
}

describe("ZoneRoots", () => {
  it("brings a listed zone into the scene graph and counts its renderables", async () => {
    const h = harness();
    await h.roots.setActiveZones([zone(A)]);
    expect(h.roots.activeIds()).toEqual([A]);
    expect(h.parent.children).toHaveLength(1);
    expect(h.parent.children[0]?.name).toBe(`zone:${A}`);
    expect(h.roots.drawCalls()).toBe(2);
    expect(h.roots.weightOf(A)).toBe(1);
    expect(h.warnings).toEqual([]);
  });

  it("keeps zones resident in the order they were first activated", async () => {
    const h = harness();
    await h.roots.setActiveZones([zone(B), zone(A)]);
    expect(h.roots.activeIds()).toEqual([B, A]);
    await h.roots.setActiveZones([zone(B), zone(A)]);
    expect(h.roots.activeIds()).toEqual([B, A]);
  });

  it("does not rebuild content for a zone that stays listed", async () => {
    const h = harness();
    await h.roots.setActiveZones([zone(A)]);
    const before = resident(h);
    await h.roots.setActiveZones([zone(A, 0.5)]);
    expect(h.builds).toEqual([A]);
    expect(resident(h)).toBe(before);
  });

  it("unloads and frees a zone that leaves the list", async () => {
    const h = harness();
    await h.roots.setActiveZones([zone(A)]);
    const owned = geometryOf(zoneGroup(h, 0));
    const dispose = vi.spyOn(owned, "dispose");

    await h.roots.setActiveZones([]);

    expect(h.roots.activeIds()).toEqual([]);
    expect(h.roots.drawCalls()).toBe(0);
    expect(h.parent.children).toHaveLength(0);
    expect(dispose).toHaveBeenCalledTimes(1);
  });

  it("warns and renders nothing for a zone with no stub yet", async () => {
    const h = harness([A]);
    await h.roots.setActiveZones([zone(B)]);
    expect(h.parent.children).toHaveLength(0);
    expect(h.roots.activeIds()).toEqual([]);
    expect(h.warnings).toHaveLength(1);
    expect(h.warnings[0]).toContain(`no scene stub for zone ${B}`);
  });

  it("keeps working when a stubbed zone is listed alongside an unstubbed one", async () => {
    const h = harness([A]);
    await h.roots.setActiveZones([zone(A), zone(B)]);
    expect(h.roots.activeIds()).toEqual([A]);
    expect(h.warnings).toHaveLength(1);
  });

  it("takes the loudest weight when the shell lists a zone twice", async () => {
    const h = harness();
    await h.roots.setActiveZones([zone(A, 0.2), zone(A, 1)]);
    expect(h.warnings).toHaveLength(1);
    expect(h.warnings[0]).toContain(`duplicate active zone ${A}`);
    expect(h.roots.weightOf(A)).toBe(1);
    expect(resident(h).visible).toBe(true);
    expect(materialOf(resident(h)).transparent).toBe(false);
  });

  it("fades a cross-fading zone without hiding it", async () => {
    const h = harness();
    await h.roots.setActiveZones([zone(A, 0.5)]);
    expect(resident(h).visible).toBe(true);
    expect(h.roots.drawCalls()).toBe(2);
    const material = materialOf(resident(h));
    expect(material.opacity).toBeCloseTo(0.5, 6);
    expect(material.transparent).toBe(true);
    // A half-faded zone must not write depth, or it occludes the zone fading in.
    expect(material.depthWrite).toBe(false);
  });

  it("keeps a weight-0 zone resident but contributing no pixels", async () => {
    const h = harness();
    await h.roots.setActiveZones([zone(A, HIDDEN_WEIGHT)]);
    expect(h.roots.activeIds()).toEqual([A]);
    expect(resident(h).visible).toBe(false);
  });

  it("restores a faded zone to opaque once it finishes loading", async () => {
    const h = harness();
    await h.roots.setActiveZones([zone(A, 0.5)]);
    await h.roots.setActiveZones([zone(A, 1)]);
    expect(resident(h).visible).toBe(true);
    const material = materialOf(resident(h));
    expect(material.opacity).toBe(1);
    expect(material.transparent).toBe(false);
    expect(material.depthWrite).toBe(true);
  });

  it("unloads everything on dispose", async () => {
    const h = harness();
    await h.roots.setActiveZones([zone(A), zone(B)]);
    const first = geometryOf(zoneGroup(h, 0));
    const dispose = vi.spyOn(first, "dispose");
    h.roots.dispose();
    expect(h.roots.activeIds()).toEqual([]);
    expect(h.parent.children).toHaveLength(0);
    expect(dispose).toHaveBeenCalledTimes(1);
  });

  it("is safe to dispose twice", async () => {
    const h = harness();
    await h.roots.setActiveZones([zone(A)]);
    h.roots.dispose();
    expect(() => h.roots.dispose()).not.toThrow();
  });
});

describe("applyZoneWeight", () => {
  it("treats weights at or above the opaque threshold as fully loaded", () => {
    const stub = makeStub();
    applyZoneWeight(stub.root, OPAQUE_WEIGHT);
    expect(stub.root.visible).toBe(true);
    expect(materialOf(stub.root).opacity).toBe(1);
  });

  it("fades every material of a multi-material mesh", () => {
    const first = new MeshStandardMaterial();
    const second = new MeshStandardMaterial();
    const root = new Group();
    root.add(new Mesh(new BoxGeometry(1, 1, 1), [first, second]));
    applyZoneWeight(root, 0.25);
    expect(first.opacity).toBeCloseTo(0.25, 6);
    expect(second.opacity).toBeCloseTo(0.25, 6);
    expect(second.transparent).toBe(true);
  });

  it("clamps a nonsense weight to the visible range", () => {
    const stub = makeStub();
    applyZoneWeight(stub.root, 4);
    expect(materialOf(stub.root).opacity).toBe(1);
    applyZoneWeight(stub.root, -1);
    expect(stub.root.visible).toBe(false);
    expect(materialOf(stub.root).opacity).toBe(0);
  });

  it("ignores nodes that carry no material", () => {
    const root = new Group();
    root.add(new Group());
    expect(() => applyZoneWeight(root, 0.5)).not.toThrow();
  });
});

describe("ZoneRoots zone lighting (RNDR-009)", () => {
  /** Three fixtures is the number a 24 m corridor asks for at `high`, so the maths is visible. */
  const options: ZoneRootsOptions = { qualityTier: "high", backend: "webgpu", maxZoneLights: 3 };

  it("installs a corridor's fixtures under the zone's own root", async () => {
    const h = harness([A], options, makeCorridorStub);
    await h.roots.setActiveZones([zone(A)]);
    expect(lightsUnder(zoneGroup(h, 0))).toHaveLength(3);
    expect(h.roots.zoneLights).toBe(3);
    // Nothing hangs off `rbr2.zones` itself: a zone that leaves the scene has to take its own
    // lighting with it, and three.js only frees what `remove()` detached from a real parent.
    expect(h.parent.children.some((child) => child instanceof PointLight)).toBe(false);
  });

  it("spends one shared allowance across zones rather than one per zone", async () => {
    const h = harness([A, B, C], options, makeCorridorStub);
    await h.roots.setActiveZones([zone(A), zone(B), zone(C)]);
    // Every zone in the scene is built at load time, so the ceiling is a scene-wide number,
    // not a per-zone one — 06's dynamic-light budget counts everything the shader compiles for.
    expect(lightsUnder(zoneGroup(h, 0))).toHaveLength(3);
    expect(lightsUnder(zoneGroup(h, 1))).toHaveLength(0);
    expect(lightsUnder(zoneGroup(h, 2))).toHaveLength(0);
    expect(h.roots.zoneLights).toBe(3);
  });

  it("hands the freed fixtures to whichever zone loads next", async () => {
    const h = harness([A, B], options, makeCorridorStub);
    await h.roots.setActiveZones([zone(A)]);
    await h.roots.setActiveZones([zone(B)]);
    expect(h.parent.children).toHaveLength(1);
    expect(lightsUnder(zoneGroup(h, 0))).toHaveLength(3);
    expect(h.roots.zoneLights).toBe(3);
  });

  it("holds nothing once the last zone is gone, and re-lights a zone rebuilt from scratch", async () => {
    const h = harness([A, B], options, makeCorridorStub);
    await h.roots.setActiveZones([zone(A), zone(B)]);
    await h.roots.setActiveZones([]);
    expect(h.roots.zoneLights).toBe(0);
    await h.roots.setActiveZones([zone(B)]);
    expect(h.roots.zoneLights).toBe(3);
  });

  it("dims a zone's fixtures alongside its materials", async () => {
    const h = harness([A], options, makeCorridorStub);
    await h.roots.setActiveZones([zone(A, 1)]);
    const base = lightsUnder(zoneGroup(h, 0)).map((light) => light.intensity);
    await h.roots.setActiveZones([zone(A, 0.4)]);
    const faded = lightsUnder(zoneGroup(h, 0));
    expect(faded).toHaveLength(base.length);
    for (const [index, light] of faded.entries()) {
      expect(light.intensity).toBeCloseTo((base[index] ?? 0) * 0.4, 6);
    }
    // Same signal, one rule: the room's surfaces and the room's lamps travel together.
    expect(materialOf(resident(h)).opacity).toBeCloseTo(0.4, 6);
  });

  it("installs nothing at all when the allowance is set to zero", async () => {
    const h = harness([A], { ...options, maxZoneLights: 0 }, makeCorridorStub);
    await h.roots.setActiveZones([zone(A)]);
    expect(h.roots.zoneLights).toBe(0);
    expect(lightsUnder(zoneGroup(h, 0))).toHaveLength(0);
  });

  it("falls back to the tightest pairing on the table when the caller says nothing", async () => {
    // Option-less is the "nobody told me the backend or the tier" case. The default has to be
    // the smallest number in `zoneLightBudget`, because overflow is the failure mode this
    // package's whole budget table exists to avoid.
    const h = harness([A], {}, makeCorridorStub);
    await h.roots.setActiveZones([zone(A)]);
    expect(h.roots.zoneLights).toBe(2);
  });
});
