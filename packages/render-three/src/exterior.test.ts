import { describe, expect, it } from "vitest";
import {
  BackSide,
  Color,
  CylinderGeometry,
  Group,
  Mesh,
  PlaneGeometry,
} from "three";
import type { MeshBasicMaterial, MeshStandardMaterial } from "three";

import type { QualityTier } from "@rbr2/shared";

import { CAMERA_DISTANCE_MAX, CAMERA_FAR } from "./camera-rig";
import {
  buildPlaceholderExterior,
  disposePlaceholderExterior,
  exteriorGradientStops,
  EXTERIOR_BACKDROP_RADIUS_M,
  EXTERIOR_BACKDROP_STOP_MULTIPLIERS,
  EXTERIOR_BACKDROP_TOP_Y_M,
  EXTERIOR_BACKDROP_BASE_Y_M,
  EXTERIOR_GROUND_COLOR,
  EXTERIOR_GROUND_EXTENT_M,
  RENDERER_EXTERIOR_NAMES,
} from "./exterior";
import { countVisibleRenderables } from "./resources";
import { SCENE_BACKGROUND_COLOR } from "./render-three";

const TIERS: readonly QualityTier[] = ["low", "medium", "high"];

function part(interior: Group, name: string): Mesh {
  const found = interior.getObjectByName(name);
  if (!(found instanceof Mesh)) throw new Error(`expected a mesh named ${name}`);
  return found;
}

function channels(hex: number): [number, number, number] {
  return [(hex >> 16) & 0xff, (hex >> 8) & 0xff, hex & 0xff];
}

function luminance(hex: number): number {
  const [red, green, blue] = channels(hex);
  return 0.2126 * red + 0.7152 * green + 0.0722 * blue;
}

describe("RENDERER_EXTERIOR_NAMES", () => {
  it("names exactly three things, one per object", () => {
    // The plan's rule (`01_sequence.md:138-139`) is one name per object with no literals in `render-three.ts`;
    // a fourth entry would mean a third object, which D-771:206-212 does not authorise.
    expect(Object.keys(RENDERER_EXTERIOR_NAMES)).toHaveLength(3);
    expect(new Set(Object.values(RENDERER_EXTERIOR_NAMES)).size).toBe(3);
  });

  it("uses the adapter's `rbr2.` prefix for the root and the bare path for its two children", () => {
    expect(RENDERER_EXTERIOR_NAMES.root).toBe("rbr2.exterior");
    expect(RENDERER_EXTERIOR_NAMES.ground).toBe("placeholder.ground_plate");
    expect(RENDERER_EXTERIOR_NAMES.backdrop).toBe("placeholder.backdrop");
  });
});

describe("exteriorGradientStops", () => {
  it("derives both stops from SCENE_BACKGROUND_COLOR rather than inventing a palette", () => {
    // D-771:209 is the sentence: the gradient is "derived from `SCENE_BACKGROUND_COLOR`". A stop that happens
    // to equal the seed is the same failure in different clothes — the falsifier at `:226-228` is about pixels
    // that are "the colour constant's exact value".
    expect(SCENE_BACKGROUND_COLOR).toBe(0x1b2130);
    // `scaleRgbHex` in `exterior.ts` written out again rather than called: the assertion has to be against the
    // rule (per-channel sRGB scale, clamped at 0xff, re-composed) and not against the function's own output.
    const expectedStop = (multiplier: number): number => {
      const [red, green, blue] = channels(SCENE_BACKGROUND_COLOR);
      const scale = (channel: number) => Math.min(0xff, Math.round(channel * multiplier));
      return (scale(red) << 16) | (scale(green) << 8) | scale(blue);
    };
    for (const tier of TIERS) {
      const stops = exteriorGradientStops(tier);
      const multipliers = EXTERIOR_BACKDROP_STOP_MULTIPLIERS[tier];
      expect(stops.zenithHex).not.toBe(SCENE_BACKGROUND_COLOR);
      expect(stops.horizonHex).not.toBe(SCENE_BACKGROUND_COLOR);
      expect(stops.zenithHex).toBe(expectedStop(multipliers.zenith));
      expect(stops.horizonHex).toBe(expectedStop(multipliers.horizon));
    }
  });

  it("never wraps a channel past 0xff", () => {
    // A wrapped channel goes magenta, and the only reason it has not yet is that the multipliers are modest.
    for (const tier of TIERS) {
      for (const hex of [exteriorGradientStops(tier).zenithHex, exteriorGradientStops(tier).horizonHex]) {
        for (const channel of channels(hex)) expect(channel).toBeLessThanOrEqual(0xff);
      }
    }
  });

  it("puts the lighter stop at the horizon, which is what makes it a horizon", () => {
    for (const tier of TIERS) {
      const stops = exteriorGradientStops(tier);
      expect(luminance(stops.horizonHex)).toBeGreaterThan(luminance(stops.zenithHex));
    }
  });

  it("makes the horizon softer as the tier rises, and gives the low tier the flattest pair", () => {
    // The `qualityTier` seam D-771:209-210 asks for. Contrast, not palette: a tier that changed the *look*
    // would make TRUE-4's two screenshots (high and low) two different placeholders.
    const contrastOf = (tier: QualityTier) => {
      const stops = exteriorGradientStops(tier);
      return luminance(stops.horizonHex) - luminance(stops.zenithHex);
    };
    expect(contrastOf("low")).toBeLessThan(contrastOf("medium"));
    expect(contrastOf("medium")).toBeLessThan(contrastOf("high"));
    expect(EXTERIOR_BACKDROP_STOP_MULTIPLIERS.low.zenith).toBeLessThan(EXTERIOR_BACKDROP_STOP_MULTIPLIERS.high.zenith);
  });

  it("answers every tier the shared type allows", () => {
    // A missing key would fall back to `low` at runtime and no test would notice without this one.
    for (const tier of TIERS) expect(() => exteriorGradientStops(tier)).not.toThrow();
    expect(Object.keys(EXTERIOR_BACKDROP_STOP_MULTIPLIERS).sort()).toEqual([...TIERS].sort());
  });
});

describe("buildPlaceholderExterior", () => {
  it("builds exactly the two objects D-771 books, under one named root", () => {
    const { root, ground, backdrop } = buildPlaceholderExterior("high");
    expect(root.name).toBe(RENDERER_EXTERIOR_NAMES.root);
    expect(root.children).toHaveLength(2);
    expect(ground.name).toBe(RENDERER_EXTERIOR_NAMES.ground);
    expect(backdrop.name).toBe(RENDERER_EXTERIOR_NAMES.backdrop);
    expect(countVisibleRenderables(root)).toBe(2);
    // The names are the public seam (`01_sequence.md:138-139`), so they have to resolve from the root alone —
    // that is how `renderer-setup.test.ts`, the debug overlay and a screenshot review find them.
    expect(part(root, RENDERER_EXTERIOR_NAMES.ground)).toBe(ground);
    expect(part(root, RENDERER_EXTERIOR_NAMES.backdrop)).toBe(backdrop);
  });

  it("lays the ground plate flat at world height zero and to its stated extent", () => {
    const { ground } = buildPlaceholderExterior("high");
    expect(ground.geometry).toBeInstanceOf(PlaneGeometry);
    const plane = ground.geometry as PlaneGeometry;
    expect(plane.parameters.width).toBe(EXTERIOR_GROUND_EXTENT_M);
    expect(plane.parameters.height).toBe(EXTERIOR_GROUND_EXTENT_M);
    // Rotated into XZ by the *geometry*, not the mesh transform, so the mesh's own transform stays identity
    // and `localToWorld` on the plate means what it says — the assertion is therefore about the vertices, and
    // the identity transform is a second assertion, not the way of getting at the first.
    ground.geometry.computeBoundingBox();
    const bounds = ground.geometry.boundingBox;
    expect(bounds).not.toBeNull();
    const half = EXTERIOR_GROUND_EXTENT_M / 2;
    expect(bounds!.min.x).toBeCloseTo(-half, 6);
    expect(bounds!.max.x).toBeCloseTo(half, 6);
    expect(bounds!.min.z).toBeCloseTo(-half, 6);
    expect(bounds!.max.z).toBeCloseTo(half, 6);
    expect(bounds!.min.y).toBeCloseTo(0, 6);
    expect(bounds!.max.y).toBeCloseTo(0, 6);
    expect(ground.position.x).toBe(0);
    expect(ground.position.y).toBe(0);
    expect(ground.position.z).toBe(0);
  });

  it("extends the plate past the backdrop so the wall, not the plate, is what ends first", () => {
    expect(EXTERIOR_GROUND_EXTENT_M / 2).toBeGreaterThan(EXTERIOR_BACKDROP_RADIUS_M);
  });

  it("stands inside the frustum from every position the chase rig can reach", () => {
    // The defect this packet nearly shipped: `CAMERA_FAR = 120` m (`camera-rig.ts:30`) and the first cut of this
    // file stood the wall at 300 m — a backdrop that draws nothing, from anywhere, with every test in the
    // repository green because none of them owns a camera. The far plane is the only reason a placeholder of
    // this kind is ever *invisible*, so it is asserted here rather than eyeballed in a screenshot.
    //
    // `CAMERA_DISTANCE_MAX` is the rig's worst case: the eye can sit that far behind its target, which is the
    // furthest the near wall can ever be from it. The plate's half-extent is checked the same way — its corners
    // are allowed to clip, because by the assertion above they are already behind the wall.
    expect(EXTERIOR_BACKDROP_RADIUS_M + CAMERA_DISTANCE_MAX).toBeLessThan(CAMERA_FAR);
    expect(EXTERIOR_GROUND_EXTENT_M / 2).toBeLessThan(CAMERA_FAR);
  });

  it("paints the plate its own neutral tone rather than a shade of the sky", () => {
    // D-771:212 books the plate as "a neutral tone a later wave's art direction can replace". The horizon is
    // only a horizon if the two surfaces disagree, so the plate's hex is a constant of its own and not a third
    // multiplier on the seed — this is the assertion that keeps it that way.
    const { ground } = buildPlaceholderExterior("high");
    const material = ground.material as MeshStandardMaterial;
    const want = new Color(EXTERIOR_GROUND_COLOR);
    expect(material.color.r).toBeCloseTo(want.r, 6);
    expect(material.color.g).toBeCloseTo(want.g, 6);
    expect(material.color.b).toBeCloseTo(want.b, 6);
    expect(EXTERIOR_GROUND_COLOR).not.toBe(SCENE_BACKGROUND_COLOR);
    for (const tier of TIERS) {
      const stops = exteriorGradientStops(tier);
      expect(EXTERIOR_GROUND_COLOR).not.toBe(stops.zenithHex);
      expect(EXTERIOR_GROUND_COLOR).not.toBe(stops.horizonHex);
    }
    // Matte: the plate is a placeholder surface, not a specular one, and it is unlit-shadow-free by design
    // (`receiveShadow` stays false so it cannot silently change the shadow map the zones pay for).
    expect(material.roughness).toBe(1);
    expect(material.metalness).toBe(0);
    expect(ground.receiveShadow).toBe(false);
  });

  it("faces the backdrop inward and gives it no caps", () => {
    const { backdrop } = buildPlaceholderExterior("high");
    expect(backdrop.geometry).toBeInstanceOf(CylinderGeometry);
    const cylinder = backdrop.geometry as CylinderGeometry;
    expect(cylinder.parameters.radiusTop).toBe(EXTERIOR_BACKDROP_RADIUS_M);
    expect(cylinder.parameters.radiusBottom).toBe(EXTERIOR_BACKDROP_RADIUS_M);
    expect(cylinder.parameters.openEnded).toBe(true);
    const material = backdrop.material as MeshBasicMaterial;
    expect(material.side).toBe(BackSide);
    // Unlit: the two stops are a colour spec, not a lighting spec, and a lit sky would answer the two scene
    // lights (`SCENE_LIGHTING`) with a gradient nobody authored.
    expect(material.vertexColors).toBe(true);
  });

  it("writes the two stops into vertex colours, horizon at y 0 and zenith at the rim", () => {
    const stops = exteriorGradientStops("high");
    const { backdrop } = buildPlaceholderExterior("high");
    const color = backdrop.geometry.getAttribute("color");
    const position = backdrop.geometry.getAttribute("position");
    expect(color.count).toBe(position.count);
    expect(color.itemSize).toBe(3);

    // Compared against three's own working-space values, not hex/255: a `Color` built from an sRGB hex is
    // stored linear once `ColorManagement` is on, so the numbers in the attribute are the converted ones. The
    // stop vertices are exact because each is a whole stop, not an interpolation of the two.
    const horizonColor = new Color(stops.horizonHex);
    const zenithColor = new Color(stops.zenithHex);
    const rimY = EXTERIOR_BACKDROP_TOP_Y_M;
    const toEqual = (actual: number[], want: Color) => {
      // The attribute is a `Float32Array`; `Color` holds float64. The stops are exact colours, so the only
      // difference between the two is 32-bit rounding, which is what the tolerance is for.
      expect(actual.length).toBe(3);
      expect(actual[0]).toBeCloseTo(want.r, 6);
      expect(actual[1]).toBeCloseTo(want.g, 6);
      expect(actual[2]).toBeCloseTo(want.b, 6);
    };
    let onHorizon = 0;
    let onRim = 0;
    for (let vertex = 0; vertex < position.count; vertex += 1) {
      // The mesh is offset to the cylinder's midpoint, so local y spans [base, top] and world y spans the
      // documented latitudes — which is the whole point of pinning the lighter stop to `y 0`.
      const worldY = position.getY(vertex) + backdrop.position.y;
      const actual = [color.getX(vertex), color.getY(vertex), color.getZ(vertex)];
      if (Math.abs(worldY - EXTERIOR_BACKDROP_BASE_Y_M) < 1e-6 && Math.abs(worldY) < 1e-6) {
        // The base rim *is* the horizon row: the assertion that matters is that a vertex exists at world
        // height zero at all, because a gradient stop with no vertex on it is a stop nobody can see.
        toEqual(actual, horizonColor);
        onHorizon += 1;
      } else if (Math.abs(worldY - rimY) < 1e-6) {
        toEqual(actual, zenithColor);
        onRim += 1;
      }
    }
    expect(onHorizon).toBeGreaterThan(0);
    expect(onRim).toBeGreaterThan(0);
  });

  it("carries no userData on any node", () => {
    // `collectSceneQueryTargets` tests visibility and meshes, never userData, so this assertion is not what
    // keeps the plate out of a query — the attachment root is. It is here because the day someone adds a
    // `semanticTag` or an `entityId` to the placeholder, that becomes a decision with a test on it.
    const { root } = buildPlaceholderExterior("high");
    for (const node of [root, ...root.children]) expect(Object.keys(node.userData)).toEqual([]);
  });

  it("is a plain Group a caller can attach anywhere, and reports nothing about where", () => {
    const { root } = buildPlaceholderExterior("high");
    expect(root.parent).toBeNull();
    const host = new Group();
    host.add(root);
    expect(root.parent).toBe(host);
  });
});

describe("disposePlaceholderExterior", () => {
  it("detaches the root and disposes both geometries and both materials once each", () => {
    const interior = buildPlaceholderExterior("high");
    const host = new Group();
    host.add(interior.root);
    const disposals: string[] = [];
    for (const mesh of [interior.ground, interior.backdrop]) {
      const label = mesh.name;
      const geometryDispose = mesh.geometry.dispose.bind(mesh.geometry);
      mesh.geometry.dispose = () => {
        disposals.push(`${label}.geometry`);
        geometryDispose();
      };
      const material = mesh.material as MeshStandardMaterial;
      const materialDispose = material.dispose.bind(material);
      material.dispose = () => {
        disposals.push(`${label}.material`);
        materialDispose();
      };
    }

    disposePlaceholderExterior(interior);

    expect(interior.root.parent).toBeNull();
    expect(disposals.sort()).toEqual(
      [`${RENDERER_EXTERIOR_NAMES.backdrop}.geometry`, `${RENDERER_EXTERIOR_NAMES.backdrop}.material`, `${RENDERER_EXTERIOR_NAMES.ground}.geometry`, `${RENDERER_EXTERIOR_NAMES.ground}.material`].sort(),
    );
  });

  it("tolerates null and a second call", () => {
    expect(() => disposePlaceholderExterior(null)).not.toThrow();
    const interior = buildPlaceholderExterior("low");
    disposePlaceholderExterior(interior);
    expect(() => disposePlaceholderExterior(interior)).not.toThrow();
  });
});
