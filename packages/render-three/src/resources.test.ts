import { describe, expect, it, vi } from "vitest";
import {
  BoxGeometry,
  Group,
  Mesh,
  MeshStandardMaterial,
  Object3D,
  PointLight,
  type BufferGeometry,
  type Material,
} from "three";

import { countLights, countRenderables, disposeSubtree, ResourceLedger } from "./resources";

function trackedMesh(geometry: BufferGeometry, material: Material, name = "mesh"): Mesh<BufferGeometry, Material> {
  const mesh = new Mesh(geometry, material);
  mesh.name = name;
  vi.spyOn(geometry, "dispose");
  vi.spyOn(material, "dispose");
  return mesh;
}

describe("ResourceLedger", () => {
  it("adopts resources and reports ownership", () => {
    const ledger = new ResourceLedger();
    const geometry = new BoxGeometry(1, 1, 1);
    expect(ledger.adopt(geometry)).toBe(geometry);
    expect(ledger.owns(geometry)).toBe(true);
    expect(ledger.owns(new BoxGeometry(1, 1, 1))).toBe(false);
    expect(ledger.sharedCount).toBe(1);
  });

  it("disposes each adopted resource exactly once on release", () => {
    const ledger = new ResourceLedger();
    const geometry = ledger.adopt(new BoxGeometry(1, 1, 1));
    const material = ledger.adopt(new MeshStandardMaterial());
    const geometryDispose = vi.spyOn(geometry, "dispose");
    const materialDispose = vi.spyOn(material, "dispose");

    ledger.release();

    expect(geometryDispose).toHaveBeenCalledTimes(1);
    expect(materialDispose).toHaveBeenCalledTimes(1);
    expect(ledger.sharedCount).toBe(0);
  });

  it("is idempotent enough for a second release call", () => {
    const ledger = new ResourceLedger();
    const geometry = ledger.adopt(new BoxGeometry(1, 1, 1));
    const dispose = vi.spyOn(geometry, "dispose");
    ledger.release();
    ledger.release();
    expect(dispose).toHaveBeenCalledTimes(1);
  });
});

describe("countRenderables", () => {
  it("counts renderables through nested groups and ignores plain nodes and lights", () => {
    const root = new Group();
    const inner = new Group();
    const geometry = new BoxGeometry(1, 1, 1);
    const material = new MeshStandardMaterial();
    inner.add(new Mesh(geometry, material));
    inner.add(new Object3D());
    root.add(inner, new Mesh(geometry, material), new PointLight(), new Object3D());
    expect(countRenderables(root)).toBe(2);
  });

  it("counts nothing for an empty subtree", () => {
    expect(countRenderables(new Group())).toBe(0);
  });
});

describe("countLights", () => {
  it("counts every light in the subtree only", () => {
    const root = new Group();
    const inner = new Group();
    inner.add(new PointLight(), new Mesh(new BoxGeometry(1, 1, 1), new MeshStandardMaterial()));
    root.add(inner, new PointLight());
    expect(countLights(root)).toBe(2);
  });
});

describe("disposeSubtree", () => {
  it("frees resources the ledger does not own", () => {
    const ledger = new ResourceLedger();
    const mesh = trackedMesh(new BoxGeometry(1, 1, 1), new MeshStandardMaterial(), "zone.own");
    const root = new Group();
    root.add(mesh);

    disposeSubtree(root, ledger);

    expect(mesh.geometry.dispose).toHaveBeenCalledTimes(1);
    expect(mesh.material.dispose).toHaveBeenCalledTimes(1);
    expect(root.children).toHaveLength(0);
  });

  it("leaves shared geometry and material alone", () => {
    const ledger = new ResourceLedger();
    const sharedGeometry = ledger.adopt(new BoxGeometry(1, 1, 1));
    const sharedMaterial = ledger.adopt(new MeshStandardMaterial());
    const mesh = trackedMesh(sharedGeometry, sharedMaterial, "entity.shared");
    const root = new Group();
    root.add(mesh);

    disposeSubtree(root, ledger);

    expect(sharedGeometry.dispose).not.toHaveBeenCalled();
    expect(sharedMaterial.dispose).not.toHaveBeenCalled();
  });

  it("handles a mix of shared and zone-owned resources in one subtree", () => {
    const ledger = new ResourceLedger();
    const sharedGeometry = ledger.adopt(new BoxGeometry(1, 1, 1));
    const shared = trackedMesh(sharedGeometry, ledger.adopt(new MeshStandardMaterial()), "shared");
    const own = trackedMesh(new BoxGeometry(1, 1, 1), new MeshStandardMaterial(), "own");
    const root = new Group();
    root.add(shared, own);

    disposeSubtree(root, ledger);

    expect(sharedGeometry.dispose).not.toHaveBeenCalled();
    expect(shared.material.dispose).not.toHaveBeenCalled();
    expect(own.geometry.dispose).toHaveBeenCalledTimes(1);
    expect(own.material.dispose).toHaveBeenCalledTimes(1);
  });

  it("detaches the root from its parent", () => {
    const ledger = new ResourceLedger();
    const parent = new Group();
    const root = new Group();
    parent.add(root);
    disposeSubtree(root, ledger);
    expect(parent.children).toHaveLength(0);
  });

  it("disposes every material of a multi-material mesh", () => {
    const ledger = new ResourceLedger();
    const geometry = new BoxGeometry(1, 1, 1);
    vi.spyOn(geometry, "dispose");
    const first = new MeshStandardMaterial();
    const second = new MeshStandardMaterial();
    vi.spyOn(first, "dispose");
    vi.spyOn(second, "dispose");
    const mesh = new Mesh(geometry, [first, second]);
    const root = new Group();
    root.add(mesh);

    disposeSubtree(root, ledger);

    expect(first.dispose).toHaveBeenCalledTimes(1);
    expect(second.dispose).toHaveBeenCalledTimes(1);
    expect(geometry.dispose).toHaveBeenCalledTimes(1);
  });
});
