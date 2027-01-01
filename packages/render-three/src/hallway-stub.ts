/**
 * The `hallway.main` blockout stub (RNDR-001a deliverable: "empty hallway floor").
 *
 * Two things about the identifier, because the canon and the types disagree:
 *   - 05_CONTENT_AND_SCHOOL_MAP.md writes the hallway zone as `"zone": "hallway.main"`
 *     (six content records), with no `zone.` prefix.
 *   - `packages/shared/src/ids.ts` types `ZoneId` as `` `zone.${string}` ``, so a bare
 *     `"hallway.main"` is not a `ZoneId`.
 * The adapter therefore matches either spelling: `HALLWAY_MAIN_ZONE` is the
 * type-correct form the shell can pass through `ActiveZone`, and
 * `HALLWAY_MAIN_ZONE_LITERAL` is what the content docs actually write, accepted through
 * `isHallwayMainZone()`. Which one becomes canonical is a content-schema decision
 * (CONTENT-001/002 plus Architecture own `shared/ids`), not something this package
 * should settle unilaterally — so it accepts both and says so.
 *
 * The blockout itself is geometry-only: floor, two walls, a ceiling, and ceiling light
 * strips as emissive surfaces. It installs **no** dynamic light of its own, and neither does
 * any other stub: since RNDR-009 the fixtures a corridor is lit by are planned from the bounds
 * of whatever subtree was just built and installed by `ZoneRoots` (`zone-lighting.ts`), so a
 * blockout room and a content-fed room are lit by one rule instead of two. It uses no
 * textures, so the WebGL2 fallback path (D-714) is exercised without an asset pipeline. What
 * has changed since this file was written (**WRLD-004**
 * **D8**): shipped zones are no longer this builder's job. `zone.north_entrance` and
 * `zone.hallway_north_1` draw content-fed geometry built from their prop records by
 * `zonePropStubBuilder` (`prop-geometry.ts`), which `apps/web` installs as
 * `ThreeRendererOptions.zoneStubFor`; `apps/web`'s `hallwayFallbackStub` wraps it with
 * this blockout so it is reached only when a pack yields no usable zone at all. That is
 * the role this header always claimed ("fallback stub") — the builder itself is unchanged,
 * including `HALLWAY_STUB_RENDERABLES = 10`.
 */

import { BoxGeometry, Color, Group, Mesh, MeshStandardMaterial } from "three";
import type { ZoneId } from "@rbr2/shared";

import type { ZoneStub } from "./zone-roots";

export const HALLWAY_MAIN_ZONE = "zone.hallway.main" satisfies ZoneId;
/** Exactly as written in 05_CONTENT_AND_SCHOOL_MAP.md content records. */
export const HALLWAY_MAIN_ZONE_LITERAL = "hallway.main";

/** Zone id as `ActiveZone` may carry it, in either spelling. */
export function isHallwayMainZone(zoneId: string): boolean {
  return zoneId === HALLWAY_MAIN_ZONE || zoneId === HALLWAY_MAIN_ZONE_LITERAL;
}

/**
 * Blockout metrics: a 24 x 4 m run with a 3.4 m ceiling. Chosen for the cartoon
 * readability rule in 06 ("chunky silhouettes, bold color blocking") and small enough
 * that the WebGL2 draw-call budget is not in question; CONTENT-002 owns the real plan.
 */
export const HALLWAY_DIMENSIONS = {
  length: 24,
  width: 4,
  height: 3.4,
  /** Slab thickness; the top face sits at y = 0 so y = 0 is the canonical floor plane. */
  floorThickness: 0.2,
} as const;

export const HALLWAY_PALETTE = {
  floor: 0x8a94a6,
  wall: 0xc8d2e0,
  ceiling: 0x6f7a8c,
  lightStrip: 0xfff2cc,
} as const;

/** One box mesh with its own material, positioned by its centre. */
function slab(
  size: readonly [number, number, number],
  centre: readonly [number, number, number],
  color: number,
  options: { emissive?: boolean } = {},
): Mesh {
  const [sx, sy, sz] = size;
  const [cx, cy, cz] = centre;
  const geometry = new BoxGeometry(sx, sy, sz);
  const material = options.emissive
    ? new MeshStandardMaterial({ color, emissive: new Color(color), emissiveIntensity: 1.2, roughness: 1 })
    : new MeshStandardMaterial({ color, roughness: 0.95, metalness: 0 });
  const mesh = new Mesh(geometry, material);
  mesh.position.set(cx, cy, cz);
  return mesh;
}

/**
 * Builds the hallway blockout. Every mesh owns its geometry and material, so
 * `disposeSubtree` frees the whole zone when it streams out — nothing here is
 * registered with the adapter's shared `ResourceLedger`.
 */
export function buildHallwayMainStub(): ZoneStub {
  const group = new Group();
  const { length, width, height, floorThickness } = HALLWAY_DIMENSIONS;
  const halfWidth = width / 2;

  group.name = `zone:${HALLWAY_MAIN_ZONE}`;

  // Floor slab: top surface at y = 0, matching MIN_CAMERA_HEIGHT's floor assumption.
  const floor = slab([length, floorThickness, width], [0, -floorThickness / 2, 0], HALLWAY_PALETTE.floor);
  floor.name = "hallway.floor";
  group.add(floor);

  const ceiling = slab([length, floorThickness, width], [0, height + floorThickness / 2, 0], HALLWAY_PALETTE.ceiling);
  ceiling.name = "hallway.ceiling";
  group.add(ceiling);

  for (const side of [-1, 1] as const) {
    const wall = slab([length, height, floorThickness], [0, height / 2, side * halfWidth], HALLWAY_PALETTE.wall);
    wall.name = `hallway.wall.${side < 0 ? "south" : "north"}`;
    group.add(wall);
  }

  // End caps keep the corridor from showing the void when the camera looks down it.
  for (const side of [-1, 1] as const) {
    const cap = slab([floorThickness, height, width], [side * (length / 2), height / 2, 0], HALLWAY_PALETTE.wall);
    cap.name = `hallway.end.${side < 0 ? "west" : "east"}`;
    group.add(cap);
  }

  // Four ceiling strips, emissive rather than lit: 06 wants baked-looking lighting and
  // a WebGL2 budget of one shadow-casting light, so glow is a material property here.
  const stripCount = 4;
  for (let index = 0; index < stripCount; index += 1) {
    const along = -length / 2 + (length / stripCount) * (index + 0.5);
    const strip = slab([0.6, 0.06, width * 0.55], [along, height - 0.05, 0], HALLWAY_PALETTE.lightStrip, {
      emissive: true,
    });
    strip.name = `hallway.light.${index}`;
    group.add(strip);
  }

  return { root: group };
}

/**
 * Renderables the hallway stub contributes: floor, ceiling, two walls, two end caps,
 * four light strips. Asserted against `countRenderables` in the suite, so a change to
 * the blockout cannot silently move the draw-call count the budget check uses.
 */
export const HALLWAY_STUB_RENDERABLES = 10;
