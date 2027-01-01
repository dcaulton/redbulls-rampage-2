/**
 * Tests for RNDR-009's zone-scoped lighting: the budget arithmetic that keeps the scene
 * inside 06's per-backend dynamic-light ceiling, the bounds-derived placement rule, and the
 * fade that pairs a zone's fixtures with its streaming weight.
 *
 * `zone-roots.test.ts` covers the lifecycle half (install, budget accounting, free on
 * unload); this file is about where a fixture goes and how hard it shines.
 */

import { describe, expect, it } from "vitest";
import { Box3, Group, PointLight, Vector3 } from "three";
import type { QualityTier } from "@rbr2/shared";

import { BACKEND_BUDGET_LIMITS } from "./budgets";
import {
  addZoneLights,
  applyZoneLightWeight,
  countZoneLights,
  planZoneLights,
  SCENE_LIGHT_COUNT,
  ZONE_LIGHT_BASE_INTENSITY,
  ZONE_LIGHT_HEADROOM,
  ZONE_LIGHT_ROOT_NAME,
  ZONE_LIGHT_TUNING,
  zoneLightBudget,
  zoneSpanOf,
  type ZoneLightPlacement,
} from "./zone-lighting";

/** A corridor: `length` along x, `width` across z, floor plane at y = 0, ceiling at `height`. */
function corridor(length: number, width = 4, height = 3.4): Box3 {
  return new Box3(
    new Vector3(-length / 2, 0, -width / 2),
    new Vector3(length / 2, height, width / 2),
  );
}

/** The same corridor running along z, to prove the placement rule follows the long axis. */
function crossCorridor(length: number, width = 4, height = 3.4): Box3 {
  return new Box3(
    new Vector3(-width / 2, 0, -length / 2),
    new Vector3(width / 2, height, length / 2),
  );
}

function plan(bounds: Box3, qualityTier: QualityTier, maxLights = 99): ZoneLightPlacement[] {
  return planZoneLights(bounds, { qualityTier, maxLights });
}

/** A zone root carrying `placements` — what `ZoneRoots` hands a zone after loading it. */
function litZoneRoot(zoneId = "zone.a", placements = plan(corridor(24), "low")): Group {
  const root = new Group();
  if (!addZoneLights(zoneId, root, placements)) throw new Error("expected fixtures under the zone");
  return root;
}

function lightsUnder(root: Group): PointLight[] {
  const lights: PointLight[] = [];
  root.traverse((object) => {
    if (object instanceof PointLight) lights.push(object);
  });
  return lights;
}

describe("zoneLightBudget", () => {
  it("leaves the WebGL2 ceiling with the scene's own lights and the headroom unpaid", () => {
    // 06/07 give WebGL2 5 dynamic lights. Two belong to the scene, one is held back, so the
    // whole scene — however many corridors are resident — gets two fixtures. The tier cannot
    // buy more of a resource the backend does not have.
    expect(zoneLightBudget("webgl2", "low")).toBe(2);
    expect(zoneLightBudget("webgl2", "medium")).toBe(2);
    expect(zoneLightBudget("webgl2", "high")).toBe(2);
  });

  it("lets the tier decide on WebGPU, where the ceiling is not the binding term", () => {
    expect(zoneLightBudget("webgpu", "low")).toBe(3);
    expect(zoneLightBudget("webgpu", "medium")).toBe(4);
    expect(zoneLightBudget("webgpu", "high")).toBe(5);
  });

  it("never lets scene lights plus fixtures plus headroom exceed the backend ceiling", () => {
    for (const backend of ["webgpu", "webgl2"] as const) {
      for (const tier of ["low", "medium", "high"] as const) {
        const spent = SCENE_LIGHT_COUNT + zoneLightBudget(backend, tier) + ZONE_LIGHT_HEADROOM;
        expect(spent).toBeLessThanOrEqual(BACKEND_BUDGET_LIMITS[backend].dynamicLights);
      }
    }
  });

  it("answers a count that can never be negative", () => {
    for (const backend of ["webgpu", "webgl2"] as const) {
      for (const tier of ["low", "medium", "high"] as const) {
        expect(zoneLightBudget(backend, tier)).toBeGreaterThanOrEqual(0);
      }
    }
  });
});

describe("zoneSpanOf", () => {
  it("calls the longer horizontal dimension the along axis", () => {
    const span = zoneSpanOf(corridor(24, 4));
    expect(span?.alongAxis).toBe("x");
    expect(span?.spanAlongMetres).toBeCloseTo(24, 6);
    expect(span?.spanAcrossMetres).toBeCloseTo(4, 6);
    expect(span?.minY).toBe(0);
    expect(span?.maxY).toBeCloseTo(3.4, 6);
  });

  it("rotates with the corridor", () => {
    const span = zoneSpanOf(crossCorridor(24, 4));
    expect(span?.alongAxis).toBe("z");
    expect(span?.spanAlongMetres).toBeCloseTo(24, 6);
    expect(span?.spanAcrossMetres).toBeCloseTo(4, 6);
  });

  it("refuses an empty bounds, which is what a zone with no geometry looks like", () => {
    expect(zoneSpanOf(new Box3())).toBeNull();
  });
});

describe("planZoneLights", () => {
  it("installs nothing when there is no budget", () => {
    expect(plan(corridor(24), "high", 0)).toEqual([]);
  });

  it("runs fixtures down the middle of a corridor rather than clustering one end", () => {
    const placements = plan(corridor(24), "high");
    expect(placements.length).toBeGreaterThan(1);
    const along = placements.map((placement) => placement.position[0]);
    // Evenly spaced...
    const steps = along.slice(1).map((value, index) => value - (along[index] ?? 0));
    for (const step of steps) expect(step).toBeCloseTo(steps[0] ?? 0, 6);
    // ...centred on the zone...
    expect((along[0] ?? 0) + (along[along.length - 1] ?? 0)).toBeCloseTo(0, 6);
    // ...and not embedded in an end cap, which is why the rule uses bucket centres.
    for (const x of along) expect(Math.abs(x)).toBeLessThan(11);
    // Across the corridor they all sit on the centre line.
    for (const placement of placements) expect(placement.position[2]).toBeCloseTo(0, 6);
  });

  it("turns the run with the zone instead of always marching along x", () => {
    const placements = plan(crossCorridor(24), "high");
    expect(placements.length).toBeGreaterThan(1);
    for (const placement of placements) expect(placement.position[0]).toBeCloseTo(0, 6);
    const along = placements.map((placement) => placement.position[2]);
    expect(Math.min(...along)).toBeLessThan(0);
    expect(Math.max(...along)).toBeGreaterThan(0);
  });

  it("hangs fixtures below the ceiling rather than inside it", () => {
    const [placement] = plan(corridor(24, 4, 3.4), "high");
    if (!placement) throw new Error("expected a fixture");
    expect(placement.position[1]).toBeCloseTo(3.4 - ZONE_LIGHT_TUNING.high.mountInsetMetres, 6);
  });

  it("puts a fixture at mid-height in a zone too short to inset", () => {
    // A 0.6 m-tall stub: hanging 0.45 m below its top would put the lamp 0.15 m underground.
    const [placement] = plan(corridor(8, 4, 0.6), "high");
    if (!placement) throw new Error("expected a fixture");
    expect(placement.position[1]).toBeCloseTo(0.3, 6);
  });

  it("asks for fewer fixtures as the tier gets cheaper, and spaces them wider", () => {
    const bounds = corridor(40);
    expect(plan(bounds, "high", 5).length).toBeGreaterThan(plan(bounds, "low", 5).length);
    expect(ZONE_LIGHT_TUNING.low.spacingMetres).toBeGreaterThan(ZONE_LIGHT_TUNING.high.spacingMetres);
  });

  it("never exceeds the caller's remaining budget", () => {
    for (const maxLights of [1, 2, 3]) {
      expect(plan(corridor(40), "high", maxLights)).toHaveLength(maxLights);
    }
  });

  it("installs at least one fixture for a zone that has geometry", () => {
    // A 2 m store cupboard: `round(2 / 6.5)` is 0, and a room with no light of its own is the
    // flat box this packet exists to remove.
    const placements = plan(corridor(2, 2, 3), "high", 5);
    expect(placements).toHaveLength(1);
    expect(placements[0]?.position[0]).toBeCloseTo(0, 6);
  });

  it("solves intensity for the floor beneath the fixture, so a taller zone needs a harder bulb", () => {
    const short = plan(corridor(12, 4, 3.4), "high")[0];
    const tall = plan(corridor(12, 4, 8), "high")[0];
    if (!short || !tall) throw new Error("expected one fixture each");
    expect(tall.intensity).toBeGreaterThan(short.intensity);
    // The square is the inverse-square law: three.js physical units with `decay = 2` deliver
    // `intensity / d²` on the floor directly below, so this is a target-illuminance solve.
    const tuning = ZONE_LIGHT_TUNING.high;
    const mountHeight = tall.position[1];
    expect(tall.intensity).toBeCloseTo(tuning.floorIlluminance * mountHeight * mountHeight, 3);
  });

  it("reaches far enough to close the seams between fixtures, and no further than the tier allows", () => {
    for (const tier of ["low", "medium", "high"] as const) {
      const tuning = ZONE_LIGHT_TUNING[tier];
      for (const placement of plan(corridor(40), tier, 5)) {
        expect(placement.reachMetres).toBeGreaterThanOrEqual(tuning.spacingMetres);
        expect(placement.reachMetres).toBeLessThanOrEqual(tuning.maxReachMetres);
      }
    }
  });

  it("keeps one colour down a corridor", () => {
    const colors = new Set(plan(corridor(40), "medium", 4).map((placement) => placement.color));
    expect([...colors]).toEqual([ZONE_LIGHT_TUNING.medium.color]);
  });
});

describe("addZoneLights", () => {
  it("adds nothing and says so for a zone with no placements", () => {
    const root = new Group();
    expect(addZoneLights("zone.a", root, [])).toBeNull();
    expect(root.children).toHaveLength(0);
  });

  it("parents the fixtures under one named group inside the zone", () => {
    // Under the zone, not under `rbr2.zones`: a zone leaves the scene with its own root, and
    // three.js only removes what `remove()` actually detached.
    const root = new Group();
    const group = addZoneLights("zone.a", root, plan(corridor(24), "low"));
    expect(group?.name).toBe(`${ZONE_LIGHT_ROOT_NAME}:zone.a`);
    expect(root.children).toEqual([group]);
    expect(group?.children).toHaveLength(plan(corridor(24), "low").length);
  });

  it("names every fixture so an inspector can attribute it to its zone", () => {
    const root = new Group();
    const group = addZoneLights("zone.a", root, plan(corridor(24), "low"));
    expect(group?.children.map((child) => child.name)).toEqual([
      `${ZONE_LIGHT_ROOT_NAME}:zone.a:0`,
      `${ZONE_LIGHT_ROOT_NAME}:zone.a:1`,
    ]);
  });

  it("installs no shadow casters, with inverse-square falloff", () => {
    // 06:88 "baked lighting" and 07's one-shadow-casting-light rule are untouched by this
    // packet; a fixture that started casting would silently rewrite both.
    for (const light of lightsUnder(litZoneRoot())) {
      expect(light.castShadow).toBe(false);
      expect(light.decay).toBe(2);
    }
  });

  it("applies the planned position, colour, reach and base intensity", () => {
    const placements = plan(corridor(24), "high");
    const root = new Group();
    const group = addZoneLights("zone.a", root, placements);
    if (!group) throw new Error("expected a fixture group");
    for (const [index, light] of group.children.entries()) {
      const placement = placements[index];
      const [x, y, z] = placement?.position ?? [0, 0, 0];
      expect(light.position.x).toBeCloseTo(x, 6);
      expect(light.position.y).toBeCloseTo(y, 6);
      expect(light.position.z).toBeCloseTo(z, 6);
      if (light instanceof PointLight) {
        expect(light.distance).toBe(placement?.reachMetres);
        expect(light.color.getHex()).toBe(placement?.color);
        expect(light.userData[ZONE_LIGHT_BASE_INTENSITY]).toBe(placement?.intensity);
      }
    }
  });
});

describe("applyZoneLightWeight", () => {
  it("dims a zone's fixtures with its streaming weight", () => {
    const root = litZoneRoot("zone.a", plan(corridor(24), "high"));
    const lights = lightsUnder(root);
    const base = lights[0]?.userData[ZONE_LIGHT_BASE_INTENSITY] as number;
    applyZoneLightWeight(root, 0.5);
    for (const light of lights) expect(light.intensity).toBeCloseTo(base * 0.5, 6);
    applyZoneLightWeight(root, 1);
    for (const light of lights) expect(light.intensity).toBeCloseTo(base, 6);
  });

  it("extinguishes the fixtures of a weight-0 zone", () => {
    const root = litZoneRoot("zone.a", plan(corridor(24), "high"));
    applyZoneLightWeight(root, 0);
    for (const light of lightsUnder(root)) expect(light.intensity).toBe(0);
  });

  it("clamps a nonsense weight into the visible range", () => {
    const root = litZoneRoot("zone.a", plan(corridor(24), "high"));
    const base = lightsUnder(root)[0]?.userData[ZONE_LIGHT_BASE_INTENSITY] as number;
    applyZoneLightWeight(root, 4);
    expect(lightsUnder(root)[0]?.intensity).toBeCloseTo(base, 6);
    applyZoneLightWeight(root, -1);
    expect(lightsUnder(root)[0]?.intensity).toBe(0);
  });

  it("leaves a light it did not install alone", () => {
    // Someone else's lamp — a future content-authored fixture, a prop's own glow — is not this
    // zone's streaming state to overwrite. `countZoneLights` deliberately agrees with it.
    const root = new Group();
    const foreign = new PointLight(0xffffff, 7);
    foreign.name = "prop.lamp";
    root.add(foreign);
    applyZoneLightWeight(root, 0.25);
    expect(foreign.intensity).toBe(7);
    expect(countZoneLights(root)).toBe(0);
  });
});

describe("countZoneLights", () => {
  it("counts the fixtures under a subtree", () => {
    expect(countZoneLights(litZoneRoot("zone.a", plan(corridor(40), "high", 4)))).toBe(4);
  });

  it("counts nothing once the zone has been cleared", () => {
    const root = litZoneRoot("zone.a", plan(corridor(40), "high", 4));
    root.clear();
    expect(countZoneLights(root)).toBe(0);
  });
});
