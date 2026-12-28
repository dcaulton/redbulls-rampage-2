/**
 * PRNK-003 — the fire-alarm lamp, measured as prop state rather than described as an effect.
 *
 * D-764 (`docs/ws5/00_decisions.md`) says the alarm is the pull station's own prop painted red at 1 Hz, not a VFX
 * ledger marker, and every assertion below is a consequence of that choice rather than a preference:
 *
 * - **The phase is a function of the ms handed in.** The class holds no clock, so these tests drive it with instants
 *   (0, 500, 1000 …) and the blink lands on the authored half-period boundaries. A paused game feeds the same instant
 *   twice and gets the same phase — that is the property the bell relies on to stay in step.
 * - **Borrowing is reversible.** Each case captures the material each mesh arrived wearing and demands it back
 *   reference-equal after the alarm ends, after `dispose()`, and for the mesh that was never painted. A red prop left
 *   standing in `hallway.north_1` after the prank is over is the failure mode this file exists to catch.
 * - **Arming without a prop is not an error.** Zones stream; an alarm pulled at the far end of the hallway should
 *   start flashing when its zone arrives. So the empty case warns *once* and still paints later.
 *
 * The prop is a hand-built `Group` of `Mesh`es tagged with `userData.propRecordId`, which is the tag
 * `prop-geometry.ts:951` stamps on every part it builds for a record — the same tag `findParts` searches for. It is
 * built here rather than through `buildPropGeometry` so the case does not depend on the pack's dressing, and
 * `propRecordId` is overridable in the constructor for the same reason.
 */
import { describe, expect, it } from "vitest";
import { BoxGeometry, Group, Mesh, MeshStandardMaterial, type Material } from "three";

import {
  FIRE_ALARM_LAMP_BLINK_HZ,
  FIRE_ALARM_LAMP_COLOR,
  FIRE_ALARM_LAMP_HALF_PERIOD_MS,
  FIRE_ALARM_PROP_RECORD_ID,
  FireAlarmLamp,
} from "./fire-alarm-lamp";

/** The alarm's parts plus one decoy from another prop, under one root — what a streamed zone looks like. */
interface PropRig {
  readonly root: Group;
  /** The parts of `prop.fire_alarm.basic`, in the order they were built. */
  readonly parts: Mesh[];
  /** A mesh belonging to a different record, which must never wear the lamp's material. */
  readonly decoy: Mesh;
  /** The material each mesh was constructed wearing. */
  readonly originals: Map<Mesh, Material>;
}

function makeProp(alarmParts = 2): PropRig {
  const root = new Group();
  root.name = "zone:hallway.north_1";
  const originals = new Map<Mesh, Material>();
  const parts: Mesh[] = [];
  for (let index = 0; index < alarmParts; index += 1) {
    const material = new MeshStandardMaterial({ color: 0xa3251f });
    material.name = `pack.housing.${String(index)}`;
    const mesh = new Mesh(new BoxGeometry(0.2, 0.2, 0.1), material);
    mesh.name = `prop.fire_alarm.basic.part${String(index)}`;
    mesh.userData.propRecordId = FIRE_ALARM_PROP_RECORD_ID;
    originals.set(mesh, material);
    parts.push(mesh);
    root.add(mesh);
  }
  const decoyMaterial = new MeshStandardMaterial({ color: 0x445566 });
  decoyMaterial.name = "pack.locker";
  const decoy = new Mesh(new BoxGeometry(0.4, 1.8, 0.4), decoyMaterial);
  decoy.name = "prop.locker.basic.part0";
  decoy.userData.propRecordId = "prop.locker.basic";
  originals.set(decoy, decoyMaterial);
  root.add(decoy);
  return { root, parts, decoy, originals };
}

/** The lamp, its warnings, and a root list the case can mutate as zones arrive and leave. */
function lampRig(prop: PropRig | null): { lamp: FireAlarmLamp; warnings: string[]; roots: Group[] } {
  const warnings: string[] = [];
  const roots: Group[] = prop === null ? [] : [prop.root];
  return {
    lamp: new FireAlarmLamp(() => roots, { warn: (message) => warnings.push(message) }),
    warnings,
    roots,
  };
}

/** Every part back wearing what it arrived in. */
const allRestored = (prop: PropRig): boolean =>
  prop.parts.every((part) => part.material === prop.originals.get(part));

describe("fire-alarm lamp blink", () => {
  it("is one hertz at a fifty percent duty cycle", () => {
    // The two constants are the whole authored shape of "blinking red": D-764's 1 Hz, half-lit.
    expect(FIRE_ALARM_LAMP_BLINK_HZ).toBe(1);
    expect(FIRE_ALARM_LAMP_HALF_PERIOD_MS).toBe(500);

    const { lamp } = lampRig(makeProp());
    lamp.setBlinking(true);
    const phaseAt = (elapsedMs: number): boolean => {
      lamp.update(elapsedMs);
      return lamp.status.lit;
    };
    expect(phaseAt(0)).toBe(true);
    expect(phaseAt(499)).toBe(true);
    expect(phaseAt(500)).toBe(false);
    expect(phaseAt(999)).toBe(false);
    expect(phaseAt(1000)).toBe(true);
    expect(phaseAt(1500)).toBe(false);
  });

  it("paints the alarm's own parts and nothing else, and hands every material back", () => {
    const prop = makeProp();
    const { lamp } = lampRig(prop);

    lamp.setBlinking(true);
    lamp.update(0);
    expect(lamp.status).toEqual({ armed: true, lit: true, paintedMeshes: 2 });
    for (const part of prop.parts) {
      expect((part.material as Material).name).toBe("rbr2.fire-alarm-lamp");
    }
    // A locker from another record is not the alarm's silhouette to borrow.
    expect(prop.decoy.material).toBe(prop.originals.get(prop.decoy));

    lamp.setBlinking(false);
    expect(lamp.status).toEqual({ armed: false, lit: false, paintedMeshes: 0 });
    expect(allRestored(prop)).toBe(true);
  });

  it("holds the last phase for a game clock that is not advancing", () => {
    const prop = makeProp();
    const { lamp } = lampRig(prop);
    lamp.setBlinking(true);
    lamp.update(1200);
    expect(lamp.status.lit).toBe(true);
    lamp.update(1200);
    lamp.update(1200);
    expect(lamp.status.lit).toBe(true);
    expect(lamp.status.paintedMeshes).toBe(2);
  });

  it("does nothing at all until boot arms it", () => {
    const prop = makeProp();
    const { lamp } = lampRig(prop);
    lamp.update(0);
    lamp.update(500);
    expect(lamp.status).toEqual({ armed: false, lit: false, paintedMeshes: 0 });
    expect(allRestored(prop)).toBe(true);
  });

  it("treats re-arming an armed lamp as a no-op, which is what lets two owners toggle it", () => {
    const prop = makeProp();
    const { lamp } = lampRig(prop);
    lamp.setBlinking(true);
    lamp.update(0);
    const painted = prop.parts[0]!.material;
    lamp.setBlinking(true);
    lamp.update(0);
    expect(lamp.status.paintedMeshes).toBe(2);
    expect(prop.parts[0]!.material).toBe(painted);
  });
});

describe("fire-alarm lamp with the zone arriving late", () => {
  it("arms anyway, warns once, and paints as soon as the prop is in the graph", () => {
    const prop = makeProp();
    const { lamp, warnings, roots } = lampRig(null);

    lamp.setBlinking(true);
    lamp.update(0);
    expect(lamp.status.armed).toBe(true);
    expect(lamp.status.paintedMeshes).toBe(0);
    expect(warnings).toHaveLength(1);
    expect(warnings[0]).toContain(FIRE_ALARM_PROP_RECORD_ID);

    // The zone streams in mid-ring: the dark half-period borrows nothing, the next lit one finds the parts, and no
    // further warning is owed — the first one already named the record that was missing.
    roots.push(prop.root);
    lamp.update(500);
    expect(lamp.status.paintedMeshes).toBe(0);
    lamp.update(1000);
    expect(lamp.status.paintedMeshes).toBe(2);
    expect(warnings).toHaveLength(1);

    // And the parts go back when the ring ends, wherever their root came from.
    lamp.setBlinking(false);
    expect(allRestored(prop)).toBe(true);
  });

  it("skips a mesh wearing a material array rather than inventing which slot flashes", () => {
    const prop = makeProp(1);
    const part = prop.parts[0]!;
    const layered = [prop.originals.get(part)!, new MeshStandardMaterial()];
    part.material = layered;
    const { lamp } = lampRig(prop);

    lamp.setBlinking(true);
    lamp.update(0);
    expect(lamp.status.paintedMeshes).toBe(0);
    expect(part.material).toBe(layered);
  });
});

describe("fire-alarm lamp disposal", () => {
  it("returns borrowed materials and refuses to repaint afterwards", () => {
    const prop = makeProp();
    const { lamp } = lampRig(prop);
    lamp.setBlinking(true);
    lamp.update(0);
    expect(lamp.status.paintedMeshes).toBe(2);

    lamp.dispose();
    expect(allRestored(prop)).toBe(true);

    lamp.setBlinking(true);
    lamp.update(1000);
    expect(lamp.status).toEqual({ armed: false, lit: false, paintedMeshes: 0 });
    lamp.dispose();
  });

  it("allocates nothing for a game that never pulls the alarm", () => {
    const prop = makeProp();
    const { lamp } = lampRig(prop);
    lamp.update(0);
    lamp.update(500);
    lamp.dispose();
    // No ring, so no borrow, so nothing to hand back — and disposing an unused lamp stays quiet.
    expect(allRestored(prop)).toBe(true);
  });
});

describe("the lamp's own material", () => {
  it("is emissive as well as red, so the lit phase brightens instead of darkening", () => {
    const prop = makeProp(1);
    const { lamp } = lampRig(prop);
    lamp.setBlinking(true);
    lamp.update(0);

    const painted = prop.parts[0]!.material as MeshStandardMaterial;
    expect(painted.name).toBe("rbr2.fire-alarm-lamp");
    expect(painted.color.getHex()).toBe(FIRE_ALARM_LAMP_COLOR);
    // 06's baked lighting is a hemisphere plus one key: diffuse alone would make the "lit" phase the darker one.
    expect(painted.emissive.getHex()).toBe(FIRE_ALARM_LAMP_COLOR);
    expect(painted.emissiveIntensity).toBe(1);
  });
});
