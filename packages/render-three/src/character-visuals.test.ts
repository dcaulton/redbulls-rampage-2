/**
 * RNDR-005 — the character visual rig's placement maths.
 *
 * The rig is the whole of D-735's renderer half: a named anchor in the open scene graph, character
 * visuals parented to it and placed relative to it. What it is *not* is a camera child — that would be
 * the one-line version, and `character-visuals.ts`'s header records why it is forbidden (a camera child
 * has no place in a `Raycaster` target list). These tests are the fence for that distinction: the anchor
 * is an ordinary scene child, so it is found by name, walked by `traverseVisible`, and measured in the
 * scene's own units.
 *
 * Vectors are compared with `toEqual` on `.toArray()` or on plain literals rather than against `Vector3`
 * instances: `@rbr2/shared`'s `Vector3` is a plain-data triple and `three`'s is a class, so a cross-type
 * `toEqual` fails on prototypes (the `THREE-001` note in `render-three.test.ts`, D-647).
 */

import { describe, expect, it } from "vitest";
import {
  BoxGeometry,
  Group,
  Mesh,
  MeshStandardMaterial,
  Object3D,
  PerspectiveCamera,
  Scene,
} from "three";
import type { Transform } from "@rbr2/shared";

import { CHARACTER_VISUAL_ANCHOR_NAME, CharacterVisualRig } from "./character-visuals";
import { ResourceLedger } from "./resources";

const NO_ROT = { x: 0, y: 0, z: 0, w: 1 };
/** A quarter turn about Y — enough to tell a copied quaternion from a recomputed one. */
const QUARTER_Y = { x: 0, y: Math.SQRT1_2, z: 0, w: Math.SQRT1_2 };

function world(x: number, y: number, z: number, rotation = NO_ROT): Transform {
  return { position: { x, y, z }, rotation };
}

/** A camera whose world matrix is up to date, so `position` is a real world translation. */
function cameraAt(x: number, y: number, z: number): PerspectiveCamera {
  const camera = new PerspectiveCamera(60, 1, 0.1, 100);
  camera.position.set(x, y, z);
  camera.updateMatrixWorld(true);
  return camera;
}

/** A mounted rig in a scene with a camera in it — the shape `render-three.ts` builds. */
function mounted(): { rig: CharacterVisualRig; scene: Scene; camera: PerspectiveCamera } {
  const scene = new Scene();
  const camera = cameraAt(0, 0, 0);
  scene.add(camera);
  const rig = new CharacterVisualRig();
  rig.mount(scene);
  return { rig, scene, camera };
}

describe("CharacterVisualRig — the anchor is a scene child, not a camera child", () => {
  it("mounts as a named Group hanging off the scene", () => {
    const { rig, scene, camera } = mounted();

    expect(rig.anchor).toBeInstanceOf(Group);
    expect(rig.anchor.name).toBe(CHARACTER_VISUAL_ANCHOR_NAME);
    expect(rig.anchor.parent).toBe(scene);
    // Found by name, the way an inspector or a scene-graph diff finds it.
    expect(scene.getObjectByName(CHARACTER_VISUAL_ANCHOR_NAME)).toBe(rig.anchor);
    // ...and it is not riding the camera, which is the rule the whole module exists to enforce.
    expect(camera.getObjectByName(CHARACTER_VISUAL_ANCHOR_NAME)).toBeUndefined();
    expect(camera.children).toEqual([]);

    // The ordinary walks reach it — those are the scene query and the budget walk.
    const reached: Object3D[] = [];
    scene.traverseVisible((node) => {
      reached.push(node);
    });
    expect(reached).toContain(rig.anchor);
  });

  it("mounts once: a second call leaves one anchor, in the same place, with its children", () => {
    const { rig, scene } = mounted();
    const instance = new Object3D();
    rig.anchor.add(instance);
    const childrenBefore = scene.children.slice();

    rig.mount(scene);

    expect(scene.children).toEqual(childrenBefore);
    expect(rig.anchor.children).toEqual([instance]);
    expect(rig.anchor.parent).toBe(scene);
  });

  it("answers `owns` from the graph, and is not fooled by a node of the same name", () => {
    const { rig, scene } = mounted();
    // A node someone else named after the anchor: the graph, not the name, decides.
    const squatter = new Object3D();
    squatter.name = CHARACTER_VISUAL_ANCHOR_NAME;
    scene.add(squatter);
    const foreign = new Object3D();
    scene.add(foreign);
    const instance = new Object3D();
    rig.anchor.add(instance);

    expect(rig.owns(instance)).toBe(true);
    expect(rig.owns(squatter)).toBe(false);
    expect(rig.owns(foreign)).toBe(false);
    // The anchor itself is not one of its own instances.
    expect(rig.owns(rig.anchor)).toBe(false);
    expect(rig.instanceCount).toBe(1);
  });

  it("counts the instances hanging off the anchor", () => {
    const { rig } = mounted();
    expect(rig.instanceCount).toBe(0);
    rig.anchor.add(new Object3D());
    rig.anchor.add(new Object3D());
    expect(rig.instanceCount).toBe(2);
  });

  it("reports its position in the scene's units, and null while unmounted", () => {
    const bare = new CharacterVisualRig();
    // Unmounted means "there is no anchor in this scene" — the report says so rather than an origin.
    expect(bare.anchorPosition()).toBeNull();

    const { rig } = mounted();
    rig.followCamera(cameraAt(1, 2, 3));
    expect(rig.anchorPosition()).toEqual({ x: 1, y: 2, z: 3 });
    // A plain serializable triple, which is what the overlay and a JSON report need.
    expect(JSON.parse(JSON.stringify(rig.anchorPosition() ?? {}))).toEqual({ x: 1, y: 2, z: 3 });

    bare.mount(new Scene());
    bare.followCamera(cameraAt(7, 8, 9));
    expect(bare.anchorPosition()).toEqual({ x: 7, y: 8, z: 9 });
  });
});


describe("CharacterVisualRig.followCamera — translation only", () => {
  it("moves the anchor onto the camera and leaves rotation and scale identity", () => {
    const { rig, scene } = mounted();
    const camera = cameraAt(0, 0, 0);
    rig.followCamera(camera);

    // A pitched, yawed, rolled lens: three non-zero components give all three at once.
    camera.position.set(5, 6, 7);
    camera.rotation.set(-0.6, 2.1, 0.4);
    camera.updateMatrixWorld(true);
    rig.followCamera(camera);
    scene.updateMatrixWorld(true);

    const anchor = rig.anchor;
    expect(anchor.position.toArray()).toEqual([5, 6, 7]);
    // Identity orientation and scale is what makes `world - anchor` the whole inverse, and it is why the
    // anchor cannot rotate an entity's own orientation the way a camera child would.
    expect(anchor.quaternion.toArray()).toEqual([0, 0, 0, 1]);
    expect(anchor.scale.toArray()).toEqual([1, 1, 1]);
    expect(anchor.matrixWorld.elements).toEqual([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 5, 6, 7, 1]);
  });

  it("follows the camera's own position, which is its world position while it has no parent", () => {
    const { rig } = mounted();
    // `render-three.ts` adds the camera straight to the scene, so `position` *is* the world translation.
    // A parented camera is the documented limit of that shortcut: the anchor takes the local value, and
    // this test pins it so a future camera reparenting is a decision rather than a silent drift.
    const parent = new Group();
    parent.position.set(10, 20, 30);
    const camera = new PerspectiveCamera(60, 1, 0.1, 100);
    camera.position.set(1, 2, 3);
    parent.add(camera);
    parent.updateMatrixWorld(true);

    rig.followCamera(camera);

    expect(rig.anchor.position.toArray()).toEqual([1, 2, 3]);
  });
});

describe("CharacterVisualRig.place / .placeVisual — rig-relative placement", () => {
  it("subtracts the anchor from a world transform and copies the orientation through", () => {
    const { rig } = mounted();
    rig.followCamera(cameraAt(1, 2, 3));
    const node = new Object3D();

    rig.place(node, world(4, 6, 8, QUARTER_Y));

    expect(node.position.toArray()).toEqual([3, 4, 5]);
    // The anchor contributes no rotation, so the world orientation *is* the local one — copied verbatim,
    // not composed with anything.
    expect(node.quaternion.toArray()).toEqual([QUARTER_Y.x, QUARTER_Y.y, QUARTER_Y.z, QUARTER_Y.w]);
  });

  it("is an identity subtraction before the camera has moved anywhere", () => {
    const { rig } = mounted();
    const node = new Object3D();

    rig.place(node, world(4, 6, 8, QUARTER_Y));

    expect(node.position.toArray()).toEqual([4, 6, 8]);
  });

  it("places a rig child relative to the anchor and a foreign node in world", () => {
    const { rig, scene } = mounted();
    rig.followCamera(cameraAt(1, 2, 3));
    const entityRoot = new Group();
    entityRoot.name = "rbr2.entities";
    scene.add(entityRoot);
    const rigChild = new Object3D();
    rig.anchor.add(rigChild);
    // A descriptor fallback the rig does not own keeps its world placement: the rig never moves what is
    // not hanging off it, which is the other half of "the zone queries and budget walk keep working".
    const foreignChild = new Object3D();
    entityRoot.add(foreignChild);

    rig.placeVisual(rigChild, world(3, 4, 5));
    rig.placeVisual(foreignChild, world(3, 4, 5, QUARTER_Y));

    expect(rigChild.position.toArray()).toEqual([2, 2, 2]);
    expect(foreignChild.position.toArray()).toEqual([3, 4, 5]);
    expect(foreignChild.quaternion.toArray()).toEqual([
      QUARTER_Y.x,
      QUARTER_Y.y,
      QUARTER_Y.z,
      QUARTER_Y.w,
    ]);
  });

  it("leaves both kinds of node where it was when there is no pose to place it by", () => {
    const { rig } = mounted();
    rig.followCamera(cameraAt(1, 2, 3));
    const rigChild = new Object3D();
    rigChild.position.set(9, 9, 9);
    rig.anchor.add(rigChild);
    const foreign = new Object3D();
    foreign.position.set(-4, -5, -6);

    rig.placeVisual(rigChild, undefined);
    rig.placeVisual(foreign, undefined);

    // The same answer `placeTransform` has always given for an entity with no pose: an unplaced entity
    // draws at its construction transform rather than teleporting to the anchor.
    expect(rigChild.position.toArray()).toEqual([9, 9, 9]);
    expect(foreign.position.toArray()).toEqual([-4, -5, -6]);
  });

  it("refuses to write a non-finite pose onto either kind of node", () => {
    const { rig } = mounted();
    rig.followCamera(cameraAt(1, 2, 3));
    const rigChild = new Object3D();
    rigChild.position.set(2, 2, 2);
    rig.anchor.add(rigChild);
    const foreign = new Object3D();
    foreign.position.set(-4, -5, -6);
    foreign.quaternion.set(0, 0, 0, 1);

    const bad = [
      world(Number.NaN, 2, 3),
      world(1, Number.POSITIVE_INFINITY, 3),
      world(1, 2, Number.NaN),
    ];
    for (const pose of bad) {
      rig.placeVisual(rigChild, pose);
      rig.placeVisual(foreign, pose);
    }

    // For a world node a NaN pose is one box drawn in the wrong place; for a rig child the same NaN is a
    // local offset off an anchor that moves every frame, which reads as a character sliding backwards as
    // the camera advances. Skipping the sample keeps the last pose the node did have.
    expect(rigChild.position.toArray()).toEqual([2, 2, 2]);
    expect(foreign.position.toArray()).toEqual([-4, -5, -6]);
    expect(rig.anchor.position.toArray()).toEqual([1, 2, 3]);
  });
});

describe("CharacterVisualRig.attachInstance — the swap that changes the parent", () => {
  it("hangs the instance off the anchor at the placeholder's world transform", () => {
    const { rig, scene } = mounted();
    rig.followCamera(cameraAt(1, 2, 3));
    const entityRoot = new Group();
    entityRoot.name = "rbr2.entities";
    scene.add(entityRoot);
    // The placeholder's local transform *is* a world transform, because `rbr2.entities` sits at the
    // origin — which is exactly why this cannot go through `swapVisualObject`.
    const placeholder = new Object3D();
    placeholder.position.set(3, 4, 5);
    entityRoot.add(placeholder);
    const instance = new Object3D();

    rig.attachInstance(instance, placeholder);

    expect(instance.parent).toBe(rig.anchor);
    expect(instance.position.toArray()).toEqual([2, 2, 2]);
    expect(rig.owns(instance)).toBe(true);
    expect(rig.instanceCount).toBe(1);
    // The box it replaced is out of the graph, so nothing draws twice on the frame of the swap.
    expect(placeholder.parent).toBeNull();
    expect(entityRoot.children).toEqual([]);
    expect(scene.getObjectByName("rbr2.entities")).toBeDefined();
  });

  it("carries visibility and the debug label, and never invents a label", () => {
    const { rig } = mounted();
    const labelled = new Object3D();
    labelled.userData.debugLabel = { text: "char.roger", severity: "info" };
    const hidden = new Object3D();
    hidden.visible = false;

    const withLabel = new Object3D();
    rig.attachInstance(withLabel, labelled);
    const withoutLabel = new Object3D();
    rig.attachInstance(withoutLabel, hidden);

    // Visibility and the label carry across, which is what keeps the swap invisible to everything that
    // reads the graph by entity id — the overlay, an inspector, a test.
    expect(withLabel.userData.debugLabel).toEqual({ text: "char.roger", severity: "info" });
    expect(withLabel.visible).toBe(true);
    expect(withoutLabel.visible).toBe(false);
    expect(withoutLabel.userData.debugLabel).toBeUndefined();
  });

  it("holds the world transform across a camera move, re-placing against the new anchor", () => {
    const { rig } = mounted();
    rig.followCamera(cameraAt(0, 0, 0));
    const placeholder = new Object3D();
    placeholder.position.set(3, 4, 5);
    new Group().add(placeholder);
    const instance = new Object3D();
    rig.attachInstance(instance, placeholder);
    const sampled = world(3, 4, 5);

    // One camera step later: the local position changes, the world position does not.
    rig.followCamera(cameraAt(1, 0, 0));
    rig.placeVisual(instance, sampled);

    expect(instance.position.toArray()).toEqual([2, 4, 5]);
    expect(rig.worldTransformOf(instance)).toEqual(sampled);
  });
});

describe("CharacterVisualRig.worldTransformOf — reading a pose back out of the graph", () => {
  it("adds the anchor back for a rig child and reads a foreign node as its own local transform", () => {
    const { rig } = mounted();
    rig.followCamera(cameraAt(1, 2, 3));
    const rigChild = new Object3D();
    rigChild.position.set(2, 2, 2);
    rig.anchor.add(rigChild);
    // `rbr2.entities` and `rbr2.zones` are never moved, so a node under one *is* its own local transform.
    const foreign = new Object3D();
    foreign.position.set(-1, -2, -3);
    foreign.quaternion.set(0, Math.SQRT1_2, 0, Math.SQRT1_2);

    expect(rig.worldTransformOf(rigChild)).toEqual(world(3, 4, 5));
    expect(rig.worldTransformOf(foreign)).toEqual(world(-1, -2, -3, QUARTER_Y));
  });

  it("round-trips `place`, which is what makes the anchor's offset recoverable", () => {
    const { rig } = mounted();
    rig.followCamera(cameraAt(-4, 8, -12));
    const node = new Object3D();
    rig.anchor.add(node);
    const sampled = world(6, 1, 9, QUARTER_Y);

    rig.place(node, sampled);

    expect(rig.worldTransformOf(node)).toEqual(sampled);
    // The pose is read from `position`/`quaternion` rather than `matrixWorld`, so this stays true without
    // an `updateMatrixWorld()` — the callers run outside the render loop, where world matrices are stale.
    // This node's world matrix is still the identity it was constructed with.
    expect(node.matrixWorld.elements[12]).toBe(0);
    expect(node.matrixWorld.elements[13]).toBe(0);
  });
});

describe("CharacterVisualRig.clear — detaching without disposing", () => {
  it("detaches every instance, leaves the anchor in the scene, and frees nothing the ledger owns", () => {
    const { rig, scene } = mounted();
    const ledger = new ResourceLedger();
    const disposed: string[] = [];
    const geometry = new BoxGeometry(1, 1, 1);
    const material = new MeshStandardMaterial();
    geometry.dispose = () => {
      disposed.push("geometry");
    };
    material.dispose = () => {
      disposed.push("material");
    };
    ledger.adopt(geometry);
    ledger.adopt(material);
    const first = new Mesh(geometry, material);
    const second = new Object3D();
    rig.anchor.add(first);
    rig.anchor.add(second);
    const sceneChildren = scene.children.slice();

    rig.clear();

    expect(rig.anchor.children).toEqual([]);
    expect(rig.instanceCount).toBe(0);
    expect(first.parent).toBeNull();
    // Nothing was freed: the geometry and material are the caches', and the same asset is about to be
    // instanced again by the next zone load. Freeing here would re-upload them on the next frame.
    expect(disposed).toEqual([]);
    expect(ledger.owns(geometry)).toBe(true);
    expect(ledger.owns(material)).toBe(true);
    // The anchor itself stays mounted — `clear` empties it, it does not unmake it.
    expect(scene.children).toEqual(sceneChildren);
    expect(scene.getObjectByName(CHARACTER_VISUAL_ANCHOR_NAME)).toBe(rig.anchor);
    ledger.release();
  });
});
