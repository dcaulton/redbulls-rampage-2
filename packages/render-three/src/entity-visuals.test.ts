import { describe, expect, it, vi } from "vitest";
import type { RenderEntity, RenderPrimitive, Transform } from "@rbr2/shared";

import {
  applyEntityDescriptor,
  applyTransform,
  capsuleMiddleLength,
  createEntityMesh,
  DEFAULT_ENTITY_COLOR,
  ENTITY_MATERIAL_STYLE,
  keysOf,
  primitiveKeyOf,
  primitiveScaleOf,
  VisualResources,
} from "./entity-visuals";
import { ResourceLedger } from "./resources";

const NO_ROT = { x: 0, y: 0, z: 0, w: 1 };

function transform(x = 0): Transform {
  return { position: { x, y: 0, z: 0 }, rotation: { ...NO_ROT } };
}

function entityWith(overrides: Partial<RenderEntity> = {}): RenderEntity {
  return {
    entityId: "entity.roger",
    primitive: { kind: "box", size: { x: 1, y: 2, z: 3 } },
    transform: transform(),
    ...overrides,
  };
}

function cache(): { ledger: ResourceLedger; visuals: VisualResources } {
  const ledger = new ResourceLedger();
  return { ledger, visuals: new VisualResources(ledger) };
}

const BOX = { kind: "box", size: { x: 1, y: 1, z: 1 } } satisfies RenderPrimitive;

describe("capsuleMiddleLength", () => {
  it("reads RenderPrimitive height as tip-to-tip, matching the physics capsule", () => {
    expect(capsuleMiddleLength(0.5, 2)).toBeCloseTo(1, 6);
    expect(capsuleMiddleLength(0.4, 0.8)).toBe(0);
  });

  it("never returns a negative middle for a squat descriptor", () => {
    expect(capsuleMiddleLength(1, 0.5)).toBe(0);
  });
});

describe("primitiveKeyOf / primitiveScaleOf", () => {
  it("keys every box to one unit geometry while keeping per-entity size", () => {
    const small = { kind: "box", size: { x: 0.5, y: 0.5, z: 0.5 } } satisfies RenderPrimitive;
    const big = { kind: "box", size: { x: 4, y: 8, z: 2 } } satisfies RenderPrimitive;
    expect(primitiveKeyOf(small)).toBe(primitiveKeyOf(big));
    expect(primitiveScaleOf(small)).toEqual([0.5, 0.5, 0.5]);
    expect(primitiveScaleOf(big)).toEqual([4, 8, 2]);
  });

  it("keys every sphere to one unit geometry and scales by diameter", () => {
    expect(primitiveKeyOf({ kind: "sphere", radius: 0.3 })).toBe(primitiveKeyOf({ kind: "sphere", radius: 9 }));
    expect(primitiveScaleOf({ kind: "sphere", radius: 0.5 })).toEqual([1, 1, 1]);
  });

  it("keys capsules by exact shape, since their scale must stay 1", () => {
    const a = { kind: "capsule", radius: 0.4, height: 1.8 } satisfies RenderPrimitive;
    const b = { kind: "capsule", radius: 0.5, height: 1.8 } satisfies RenderPrimitive;
    expect(primitiveKeyOf(a)).not.toBe(primitiveKeyOf(b));
    expect(primitiveKeyOf(a)).toBe(primitiveKeyOf({ kind: "capsule", radius: 0.4, height: 1.8 }));
    expect(primitiveScaleOf(a)).toEqual([1, 1, 1]);
  });

  it("keys mesh stubs by mesh id", () => {
    expect(primitiveKeyOf({ kind: "mesh", meshId: "prop.locker" })).toBe(
      primitiveKeyOf({ kind: "mesh", meshId: "prop.locker" }),
    );
    expect(primitiveKeyOf({ kind: "mesh", meshId: "prop.locker" })).not.toBe(
      primitiveKeyOf({ kind: "mesh", meshId: "prop.bin" }),
    );
  });
});

describe("VisualResources", () => {
  it("shares one geometry across every box and sphere, and never across kinds", () => {
    const { visuals } = cache();
    const small = { kind: "box", size: { x: 1, y: 1, z: 1 } } satisfies RenderPrimitive;
    const big = { kind: "box", size: { x: 10, y: 1, z: 1 } } satisfies RenderPrimitive;
    expect(visuals.geometryFor(small)).toBe(visuals.geometryFor(big));
    expect(visuals.geometryFor({ kind: "sphere", radius: 1 })).not.toBe(visuals.geometryFor(small));
    expect(visuals.sharedGeometryCount).toBe(2);
  });

  it("allocates one geometry per capsule shape", () => {
    const { visuals } = cache();
    visuals.geometryFor({ kind: "capsule", radius: 0.4, height: 1.8 });
    visuals.geometryFor({ kind: "capsule", radius: 0.4, height: 1.8 });
    visuals.geometryFor({ kind: "capsule", radius: 0.5, height: 1.8 });
    expect(visuals.sharedGeometryCount).toBe(2);
  });

  it("shares one material per colour, defaulting to the neutral grey", () => {
    const { visuals } = cache();
    expect(visuals.materialFor(undefined)).toBe(visuals.materialFor(DEFAULT_ENTITY_COLOR));
    expect(visuals.materialFor(0xff0000)).toBe(visuals.materialFor(0xff0000));
    expect(visuals.materialFor(0x00ff00)).not.toBe(visuals.materialFor(0xff0000));
    expect(visuals.sharedMaterialCount).toBe(3);
  });

  it("uses the flat cartoon material style", () => {
    const { visuals } = cache();
    const material = visuals.materialFor(0x336699);
    expect(material.roughness).toBe(ENTITY_MATERIAL_STYLE.roughness);
    expect(material.metalness).toBe(ENTITY_MATERIAL_STYLE.metalness);
    expect(material.color.getHex()).toBe(0x336699);
  });

  it("adopts every cached resource with the ledger", () => {
    const { ledger, visuals } = cache();
    const geometry = visuals.geometryFor(BOX);
    const material = visuals.materialFor(0x123456);
    expect(ledger.owns(geometry)).toBe(true);
    expect(ledger.owns(material)).toBe(true);
    expect(ledger.sharedCount).toBe(2);
  });

  it("clears cache references without disposing, leaving release() to free them", () => {
    const { ledger, visuals } = cache();
    const geometry = visuals.geometryFor(BOX);
    const dispose = vi.spyOn(geometry, "dispose");
    visuals.clear();
    expect(dispose).not.toHaveBeenCalled();
    expect(visuals.sharedGeometryCount).toBe(0);
    expect(visuals.sharedMaterialCount).toBe(0);
    expect(ledger.sharedCount).toBe(1);
    ledger.release();
    expect(dispose).toHaveBeenCalledTimes(1);
  });
});

describe("createEntityMesh", () => {
  it("names, sizes and places the mesh from the descriptor", () => {
    const { visuals } = cache();
    const mesh = createEntityMesh(entityWith({ entityId: "entity.crate", transform: transform(7) }), visuals);
    expect(mesh.name).toBe("entity:entity.crate");
    expect(mesh.scale.toArray()).toEqual([1, 2, 3]);
    expect(mesh.position.x).toBe(7);
    expect(mesh.visible).toBe(true);
  });

  it("honours an explicit invisible descriptor", () => {
    const { visuals } = cache();
    expect(createEntityMesh(entityWith({ visible: false }), visuals).visible).toBe(false);
  });

  it("gives two boxes of different sizes the same geometry and their own scale", () => {
    const { visuals } = cache();
    const small = createEntityMesh(
      entityWith({ entityId: "entity.small", primitive: { kind: "box", size: { x: 1, y: 1, z: 1 } } }),
      visuals,
    );
    const big = createEntityMesh(
      entityWith({ entityId: "entity.big", primitive: { kind: "box", size: { x: 4, y: 8, z: 2 } } }),
      visuals,
    );
    expect(big.geometry).toBe(small.geometry);
    expect(small.scale.toArray()).toEqual([1, 1, 1]);
    expect(big.scale.toArray()).toEqual([4, 8, 2]);
  });
});

describe("applyTransform", () => {
  it("copies a shared transform onto a scene node", () => {
    const { visuals } = cache();
    const mesh = createEntityMesh(entityWith(), visuals);
    applyTransform(mesh, { position: { x: 1, y: 2, z: 3 }, rotation: { x: 0, y: 1, z: 0, w: 0 } });
    expect(mesh.position.toArray()).toEqual([1, 2, 3]);
    expect(mesh.quaternion.toArray()).toEqual([0, 1, 0, 0]);
  });
});

describe("applyEntityDescriptor", () => {
  const RED = entityWith({ color: 0x112233 });

  it("leaves geometry and material untouched when nothing changed", () => {
    const { visuals } = cache();
    const mesh = createEntityMesh(RED, visuals);
    const geometry = mesh.geometry;
    const material = mesh.material;
    const next = applyEntityDescriptor(mesh, entityWith({ color: 0x112233, transform: transform(9) }), visuals, keysOf(RED));
    expect(mesh.geometry).toBe(geometry);
    expect(mesh.material).toBe(material);
    expect(next).toEqual(keysOf(RED));
  });

  it("swaps to the shared material when the colour changes", () => {
    const { visuals } = cache();
    const mesh = createEntityMesh(RED, visuals);
    applyEntityDescriptor(mesh, entityWith({ color: 0x445566 }), visuals, keysOf(RED));
    expect(mesh.material).toBe(visuals.materialFor(0x445566));
  });

  it("swaps geometry when the primitive shape changes", () => {
    const { visuals } = cache();
    const mesh = createEntityMesh(RED, visuals);
    const boxGeometry = mesh.geometry;
    const capsule = { kind: "capsule", radius: 0.4, height: 1.8 } satisfies RenderPrimitive;
    applyEntityDescriptor(mesh, entityWith({ primitive: capsule }), visuals, keysOf(RED));
    expect(mesh.geometry).not.toBe(boxGeometry);
    expect(mesh.geometry).toBe(visuals.geometryFor(capsule));
    expect(mesh.scale.toArray()).toEqual([1, 1, 1]);
  });

  it("re-sizes a box whose shape key did not change", () => {
    const { visuals } = cache();
    const mesh = createEntityMesh(RED, visuals);
    const geometry = mesh.geometry;
    applyEntityDescriptor(
      mesh,
      entityWith({ primitive: { kind: "box", size: { x: 2, y: 2, z: 2 } } }),
      visuals,
      keysOf(RED),
    );
    expect(mesh.geometry).toBe(geometry);
    expect(mesh.scale.toArray()).toEqual([2, 2, 2]);
  });

  it("applies visibility changes", () => {
    const { visuals } = cache();
    const mesh = createEntityMesh(RED, visuals);
    const previous = keysOf(RED);
    applyEntityDescriptor(mesh, entityWith({ visible: false }), visuals, previous);
    expect(mesh.visible).toBe(false);
    applyEntityDescriptor(mesh, RED, visuals, previous);
    expect(mesh.visible).toBe(true);
  });
});
