import { describe, expect, it, vi } from "vitest";
import type { BufferGeometry } from "three";
import type { RenderEntity, RenderPrimitive, Transform } from "@rbr2/shared";

import {
  applyEntityDescriptor,
  applyTransform,
  capsuleMiddleLength,
  CHARACTER_PLACEHOLDER_HEIGHT,
  CHARACTER_PLACEHOLDER_LIFT,
  CHARACTER_PLACEHOLDER_STANCE,
  characterPlaceholderGeometry,
  CHARACTER_SLOT_COLOR_MAX,
  characterSlotColorOf,
  createEntityMesh,
  DEFAULT_ENTITY_COLOR,
  ENTITY_MATERIAL_STYLE,
  keysOf,
  primitiveKeyOf,
  primitiveScaleOf,
  tintOf,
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

/**
 * The placeholder a `char.*` descriptor draws before its asset replaces it — PLY-005 decision P5-4.
 *
 * The claim under test is the one acceptance test 8 makes visible: the placeholder's **feet are at its
 * transform**, so the node keeps carrying the content record's ground point and the swap to a loaded rig
 * (`gltf-character.ts`'s `attachInstance`, which stamps the same pose with no lift) is not a jump. Height is
 * read off the vertices rather than a bounding box because "the lowest vertex is the ground" is the exact
 * convention `tools/charpipe` enforces of the assets this stands in for.
 */
describe("character placeholder stance", () => {
  const ROGER = { kind: "mesh", meshId: "char.roger" } satisfies RenderPrimitive;
  const MONITOR = { kind: "mesh", meshId: "char.generic_hall_monitor" } satisfies RenderPrimitive;
  const CRATE = { kind: "mesh", meshId: "prop.crate_stack" } satisfies RenderPrimitive;

  function ySpan(geometry: BufferGeometry): { lowest: number; highest: number } {
    const positions = geometry.getAttribute("position");
    const span = { lowest: Infinity, highest: -Infinity };
    for (let i = 0; i < positions.count; i += 1) {
      const y = positions.getY(i);
      span.lowest = Math.min(span.lowest, y);
      span.highest = Math.max(span.highest, y);
    }
    return span;
  }

  it("stands on the origin of its transform and is the default stance's 1.9 m tall", () => {
    const { ledger, visuals } = cache();
    const geometry = visuals.geometryFor(ROGER);
    const { lowest, highest } = ySpan(geometry);
    expect(geometry.type).toBe("CapsuleGeometry");
    expect(lowest).toBeCloseTo(0, 6);
    expect(highest).toBeCloseTo(CHARACTER_PLACEHOLDER_HEIGHT, 6);
    expect(CHARACTER_PLACEHOLDER_HEIGHT).toBeCloseTo(1.9, 6);
    expect(CHARACTER_PLACEHOLDER_LIFT).toBeCloseTo(0.95, 6);
    // Adopted by the ledger, because the cache is shared and entity churn must never free it.
    expect(ledger.owns(geometry)).toBe(true);
  });

  it("keeps the unit box straddling its origin for a mesh id that is not a character", () => {
    const { visuals } = cache();
    const { lowest, highest } = ySpan(visuals.geometryFor(CRATE));
    expect(lowest).toBeCloseTo(-0.5, 6);
    expect(highest).toBeCloseTo(0.5, 6);
  });

  it("builds the same stance for every character id, and one geometry per descriptor", () => {
    const { visuals } = cache();
    expect(ySpan(visuals.geometryFor(MONITOR))).toEqual(ySpan(visuals.geometryFor(ROGER)));
    // Repeated descriptors — what N entities of one character send every frame — reuse one geometry object.
    expect(visuals.geometryFor(ROGER)).toBe(visuals.geometryFor(ROGER));
  });

  it("is the geometry the stance constants describe", () => {
    const { lowest, highest } = ySpan(characterPlaceholderGeometry());
    expect(CHARACTER_PLACEHOLDER_STANCE).toEqual({ radius: 0.35, middleLength: 1.2 });
    expect(lowest).toBeCloseTo(0, 6);
    expect(highest).toBeCloseTo(
      CHARACTER_PLACEHOLDER_STANCE.middleLength + 2 * CHARACTER_PLACEHOLDER_STANCE.radius,
      6,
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

/**
 * `RenderEntity.visualState.slots` is typed `Partial<Record<CharacterSlotName, number>>` and reaches this
 * package through a descriptor the shell assembled, so the type is a promise nobody at the far end has kept:
 * a hex string from an author who read the field as CSS, a float from a lerp that never rounded, `0x1000000`
 * from one bit past the field, `-1` from a sentinel. `Color.setHex` accepts all of them and draws a colour no
 * one authored, which is why the reader states its bound rather than trusting the annotation (`CHAR-006`).
 */
describe("descriptor slot colours (CHAR-006)", () => {
  it("reads the 24-bit integers the contract documents, endpoints included", () => {
    expect(characterSlotColorOf({ jersey: 0xf2c230, jumpsuit: 0x2b3a67 })).toEqual({
      jersey: 0xf2c230,
      jumpsuit: 0x2b3a67,
    });
    expect(characterSlotColorOf({ skin: 0 })).toEqual({ skin: 0 });
    expect(characterSlotColorOf({ skin: CHARACTER_SLOT_COLOR_MAX })).toEqual({
      skin: CHARACTER_SLOT_COLOR_MAX,
    });
  });

  it("drops the values that are not colours and keeps the slots beside them", () => {
    expect(
      characterSlotColorOf({
        jersey: "#f2c230",
        jumpsuit: 0x2b3a67 + 0.5,
        backpack: -1,
        skin: CHARACTER_SLOT_COLOR_MAX + 1,
        hair: Number.NaN,
        cap: null,
        shoe: "0xf2c230",
        eye: true,
        apron: 0x8f_a2_54,
      }),
    ).toEqual({ apron: 0x8fa254 });
  });

  it("drops a slot name a character binder has no material for, instead of throwing", () => {
    // The sidecar pairs a tint with a material by slot name, so `"shirt"` has nothing to apply it to. Dropping
    // it is the whole error policy: a look that cannot arrive is not a reason to stop drawing the body that
    // carried it, and this is the negative case the packet's renderer gate asks for.
    expect(characterSlotColorOf({ shirt: 0xf2c230, jersey: 0xf2c230 })).toEqual({ jersey: 0xf2c230 });
    expect(characterSlotColorOf({ shirt: 0xf2c230 })).toBeUndefined();
    expect(characterSlotColorOf({})).toBeUndefined();
    expect(characterSlotColorOf(undefined)).toBeUndefined();
  });

  it("copies the map out of the descriptor rather than handing back the descriptor's own", () => {
    // The contract's first line on `CharacterVisualState` is that no consumer writes back into a state it was
    // given; the renderer is the consumer most likely to be tempted, so the reader's output is its own object.
    const entity = entityWith({ visualState: { slots: { jersey: 0xf2c230 } } });
    const tint = tintOf(entity);
    expect(tint).toEqual({ jersey: 0xf2c230 });
    expect(tint).not.toBe(entity.visualState?.slots);
    (entity.visualState?.slots as Record<string, number>).jersey = 0;
    expect(tint?.jersey).toBe(0xf2c230);
  });

  it("answers with no tint for a descriptor that never named a colour", () => {
    expect(tintOf(entityWith())).toBeUndefined();
    expect(tintOf(entityWith({ visualState: {} }))).toBeUndefined();
    // A stance-only state is the shape every descriptor written before CHAR-006 already sends.
    expect(tintOf(entityWith({ visualState: { morphs: { squash: 0.2 } } }))).toBeUndefined();
  });
});
