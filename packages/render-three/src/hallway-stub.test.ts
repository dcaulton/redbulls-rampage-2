import { describe, expect, it, vi } from "vitest";
import { BoxGeometry, type Group, Mesh, type MeshStandardMaterial } from "three";

import {
  buildHallwayMainStub,
  HALLWAY_DIMENSIONS,
  HALLWAY_MAIN_ZONE,
  HALLWAY_MAIN_ZONE_LITERAL,
  HALLWAY_PALETTE,
  HALLWAY_STUB_RENDERABLES,
  isHallwayMainZone,
} from "./hallway-stub";
import { countLights, countRenderables, disposeSubtree, ResourceLedger } from "./resources";

function mesh(root: Group, name: string): Mesh {
  const found = root.getObjectByName(name);
  if (!(found instanceof Mesh)) throw new Error(`expected a mesh named ${name}`);
  return found;
}

function box(target: Mesh): BoxGeometry {
  if (!(target.geometry instanceof BoxGeometry)) throw new Error("expected a BoxGeometry blockout piece");
  return target.geometry;
}

function boxHeight(target: Mesh): number {
  return box(target).parameters.height;
}

function boxDepth(target: Mesh): number {
  return box(target).parameters.depth;
}

function material(target: Mesh): MeshStandardMaterial {
  return target.material as MeshStandardMaterial;
}

describe("hallway zone identifiers", () => {
  it("accepts both the typed form and the spelling the content docs use", () => {
    expect(HALLWAY_MAIN_ZONE).toBe("zone.hallway.main");
    expect(HALLWAY_MAIN_ZONE_LITERAL).toBe("hallway.main");
    expect(isHallwayMainZone(HALLWAY_MAIN_ZONE)).toBe(true);
    expect(isHallwayMainZone(HALLWAY_MAIN_ZONE_LITERAL)).toBe(true);
  });

  it("rejects other zones", () => {
    expect(isHallwayMainZone("zone.classroom.101")).toBe(false);
    expect(isHallwayMainZone("hallway")).toBe(false);
  });
});

describe("buildHallwayMainStub", () => {
  it("builds the blockout pieces the renderable budget is stated as", () => {
    const { root } = buildHallwayMainStub();
    expect(root.children).toHaveLength(HALLWAY_STUB_RENDERABLES);
    for (const name of [
      "hallway.floor",
      "hallway.ceiling",
      "hallway.wall.south",
      "hallway.wall.north",
      "hallway.end.west",
      "hallway.end.east",
      "hallway.light.0",
      "hallway.light.3",
    ]) {
      expect(root.getObjectByName(name)).toBeDefined();
    }
  });

  it("keeps y = 0 the canonical floor plane the camera rig assumes", () => {
    const { root } = buildHallwayMainStub();
    const floor = mesh(root, "hallway.floor");
    expect(floor.position.y + boxHeight(floor) / 2).toBeCloseTo(0, 6);
    expect(boxDepth(floor)).toBe(HALLWAY_DIMENSIONS.width);
  });

  it("closes the corridor at ceiling height and caps both ends", () => {
    const { root } = buildHallwayMainStub();
    const { height, length, width, floorThickness } = HALLWAY_DIMENSIONS;

    const ceiling = mesh(root, "hallway.ceiling");
    expect(ceiling.position.y - boxHeight(ceiling) / 2).toBeCloseTo(height, 6);

    expect(mesh(root, "hallway.wall.south").position.z).toBeCloseTo(-width / 2, 6);
    expect(mesh(root, "hallway.wall.north").position.z).toBeCloseTo(width / 2, 6);
    expect(mesh(root, "hallway.wall.south").position.y).toBeCloseTo(height / 2, 6);

    expect(mesh(root, "hallway.end.west").position.x).toBeCloseTo(-length / 2, 6);
    expect(mesh(root, "hallway.end.east").position.x).toBeCloseTo(length / 2, 6);
    expect(boxHeight(mesh(root, "hallway.end.west"))).toBeCloseTo(height, 6);
    expect(boxHeight(mesh(root, "hallway.floor"))).toBe(floorThickness);
  });

  it("glows with emissive strips instead of dynamic lights", () => {
    const { root } = buildHallwayMainStub();
    const { height } = HALLWAY_DIMENSIONS;
    expect(countLights(root)).toBe(0);

    for (let index = 0; index < 4; index += 1) {
      const strip = mesh(root, `hallway.light.${index}`);
      expect(material(strip).emissive.getHex()).toBe(HALLWAY_PALETTE.lightStrip);
      expect(material(strip).emissiveIntensity).toBeGreaterThan(0);
      expect(strip.position.y).toBeCloseTo(height - 0.05, 6);
      expect(Math.abs(strip.position.x)).toBeLessThan(HALLWAY_DIMENSIONS.length / 2);
    }
    expect(mesh(root, "hallway.light.0").position.x).toBeLessThan(mesh(root, "hallway.light.3").position.x);
  });

  it("paints the blockout with the documented palette", () => {
    const { root } = buildHallwayMainStub();
    expect(material(mesh(root, "hallway.floor")).color.getHex()).toBe(HALLWAY_PALETTE.floor);
    expect(material(mesh(root, "hallway.ceiling")).color.getHex()).toBe(HALLWAY_PALETTE.ceiling);
    expect(material(mesh(root, "hallway.wall.north")).color.getHex()).toBe(HALLWAY_PALETTE.wall);
  });

  it("reports the renderable count the budget check reads", () => {
    const { root } = buildHallwayMainStub();
    expect(countRenderables(root)).toBe(HALLWAY_STUB_RENDERABLES);
  });

  it("owns every resource it builds, so streaming out frees the whole zone", () => {
    const { root } = buildHallwayMainStub();
    const ledger = new ResourceLedger();
    const spies = root.children.flatMap((child) =>
      child instanceof Mesh
        ? [vi.spyOn(child.geometry, "dispose"), vi.spyOn(child.material as MeshStandardMaterial, "dispose")]
        : [],
    );
    expect(spies).toHaveLength(HALLWAY_STUB_RENDERABLES * 2);

    disposeSubtree(root, ledger);

    expect(ledger.sharedCount).toBe(0);
    expect(root.children).toHaveLength(0);
    for (const spy of spies) expect(spy).toHaveBeenCalledTimes(1);
  });
});
