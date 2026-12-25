/**
 * PLY-005: the content pack decides who is on screen and where they stand.
 *
 * The packet's acceptance lines, in order:
 *  - the player renders as the asset of the record the pack marks `playerCharacter` — nothing in `apps/web`
 *    names `char.roger` (acceptance 1 / 3);
 *  - every character record carrying a `placement` reaches `IRenderer` as its own asset, at the ground point
 *    and yaw its record states (acceptance 4);
 *  - a placed character adds no physics body, so the overlay's body count is unchanged (acceptance 5);
 *  - the characters that reached the renderer are counted on the boot report (acceptance 8);
 *  - a claim outside `char.*`, and a malformed `placement`, reach the fallback paths rather than being
 *    repaired into something that renders (D-735).
 *
 * Why the integration project: this reads the shipped pack (`@rbr2/content`) and `@rbr2/testing`'s
 * MockRenderer, and only this project may import the testing package (ARCH-001). Like `boot-content.test.ts`,
 * every expectation is derived from the records rather than copied out of them — a Content record added
 * tomorrow has to move the expectation and the code together, which is the point of the packet. A hard-coded
 * character id in here would be the thing this packet exists to delete. (The flag-following half of the
 * binding is pinned at the boot seam in `apps/web/src/boot.test.ts`, and the readers' half in
 * `renderer-setup.test.ts`.)
 *
 * Physics is the real Rapier binding (`createPhysics` is not passed) for the same reason it is there: the
 * body count is only evidence while it is the real one.
 */
import { afterEach, describe, expect, it } from "vitest";
import { SHIPPED_CHARACTERS, SHIPPED_PROPS, SHIPPED_ZONES } from "@rbr2/content";
import type { RenderEntity } from "@rbr2/shared";
import { MockRenderer } from "@rbr2/testing";
import { boot, PLAYER_ENTITY_ID, type GameHandle } from "../apps/web/src/boot";
import type { CapabilityProbe } from "../apps/web/src/capability";
import { BLOCKABLE_SEMANTIC_TAGS } from "../apps/web/src/world-colliders";

/** The default fixed step (DEFAULT_FIXED_STEP_HZ = 60) in milliseconds. */
const STEP_MS = 1000 / 60;

/** No WebGPU, a WebGL2 context that always exists, 8 cores → tier "medium". */
const WEBGL2_PROBE: CapabilityProbe = {
  gpu: undefined,
  createWebGL2Context: () => ({}),
  devicePixelRatio: 1,
  hardwareConcurrency: 8,
};

interface Pack {
  readonly zones: readonly Record<string, unknown>[];
  readonly props: readonly Record<string, unknown>[];
  readonly characters: readonly Record<string, unknown>[];
}

/** The shipped pack, as `main.ts` hands it to `boot()`. */
const SHIPPED: Pack = {
  zones: SHIPPED_ZONES,
  props: SHIPPED_PROPS,
  characters: SHIPPED_CHARACTERS,
};

/**
 * A pack of the harness's own: one claim, one placement, one record that is neither.
 *
 * The synthetic half exists because the shipped pack cannot express the negative cases — a claim naming a
 * non-`char.*` id, a placement with a string coordinate. Zones stay the shipped ones so every boot here takes
 * the labelled path rather than the fallback.
 */
const SYNTHETIC_CHARACTERS: readonly Record<string, unknown>[] = [
  { id: "char.test_cast", displayName: "Test Cast" },
  { id: "char.test_player", displayName: "Test Player", playerCharacter: true },
  {
    id: "char.test_local",
    displayName: "Test Local",
    placement: {
      zoneId: "zone.north_entrance",
      position: { x: 2.5, y: 0, z: -6.25 },
      yawRadians: 1.75,
    },
  },
];

/** How many shipped prop records become collider bodies (D-723), so the expected body count is derived. */
const BLOCKABLE_SHIPPED_PROPS = SHIPPED_PROPS.filter((record) =>
  BLOCKABLE_SEMANTIC_TAGS.includes(String(record.semanticTag)),
).length;

/** The pack's records that claim to be the player — at most one, enforced by `tools/content-validate`. */
function playerClaims(characters: readonly Record<string, unknown>[]): Record<string, unknown>[] {
  return characters.filter((record) => record.playerCharacter === true);
}

/**
 * The records PLY-005 stands: a `placement` and no claim on the player.
 *
 * The block is typed loosely on purpose. `char.schema.json` and the validator own what a valid placement is;
 * this file only needs the coordinates to compare against, and re-declaring the schema's shape here would let
 * the two drift.
 */
function placedRecords(
  characters: readonly Record<string, unknown>[],
): Array<{ id: string; position: { x: number; y: number; z: number }; yawRadians: number }> {
  const placed: Array<{
    id: string;
    position: { x: number; y: number; z: number };
    yawRadians: number;
  }> = [];
  for (const record of characters) {
    if (record.playerCharacter === true || record.placement === undefined) continue;
    const placement = record.placement as {
      position: { x: number; y: number; z: number };
      yawRadians: number;
    };
    placed.push({ id: String(record.id), position: placement.position, yawRadians: placement.yawRadians });
  }
  return placed;
}

interface Rig {
  readonly handle: GameHandle;
  readonly renderer: MockRenderer;
  /** Drive `frames` animation frames, one fixed tick each. */
  run(frames: number): void;
  stop(): void;
}

const booted: GameHandle[] = [];

afterEach(() => {
  for (const handle of booted.splice(0)) handle.dispose();
});

async function bootPack(pack: Pack): Promise<Rig> {
  const renderer = new MockRenderer("webgl2", "medium");

  const handle = await boot({
    canvas: {} as unknown as HTMLCanvasElement,
    overlayRoot: {} as unknown as HTMLElement,
    debugRoot: { textContent: "" } as unknown as HTMLElement,
    capabilityProbe: WEBGL2_PROBE,
    createRenderer: () => renderer,
    storage: null,
    contentZones: pack.zones,
    contentProps: pack.props,
    contentCharacters: pack.characters,
  });
  booted.push(handle);

  let clockMs = 0;
  let pending: ((t: number) => void) | null = null;
  const stop = handle.start({
    fixedStepMs: STEP_MS,
    now: () => clockMs,
    requestFrame: (cb) => {
      pending = cb;
      return 1;
    },
    cancelFrame: () => {
      pending = null;
    },
  });

  const run = (frames: number): void => {
    for (let i = 0; i < frames; i += 1) {
      const frame = pending;
      if (!frame) throw new Error("driver loop stopped requesting frames");
      clockMs += STEP_MS;
      frame(clockMs);
    }
  };

  return { handle, renderer, run, stop };
}

/** What the renderer was last told about each entity — `createOrUpdateEntity` is called on every change. */
function latestEntities(renderer: MockRenderer): Map<string, RenderEntity> {
  const byId = new Map<string, RenderEntity>();
  for (const entity of renderer.calls.entities) byId.set(entity.entityId as string, entity);
  return byId;
}

/** The asset an entity draws, or `null` when it draws a primitive instead of an asset. */
function meshIdOf(entity: RenderEntity | undefined): string | null {
  return entity !== undefined && entity.primitive.kind === "mesh" ? entity.primitive.meshId : null;
}

/**
 * The assets worn by the entities keyed by a content `char.*` id, deduplicated and sorted.
 *
 * The player's entity is keyed by `PLAYER_ENTITY_ID`, not a content id (decision P5-2), so it never lands in
 * this list — which is what makes it usable as the NPC set.
 */
function characterAssetsOnScreen(entities: Map<string, RenderEntity>): string[] {
  const worn: string[] = [];
  for (const [entityId, entity] of entities) {
    if (!entityId.startsWith("char.")) continue;
    const meshId = meshIdOf(entity);
    if (meshId !== null && !worn.includes(meshId)) worn.push(meshId);
  }
  return worn.sort();
}

/**
 * The records a zone claims as its patrol authority, mapped to the first waypoint of that zone's authored route.
 *
 * Read off the zone records rather than named here (AUTH-001's `patrol.authorityCharacterId`). A record in this
 * set is still *placed* by PLY-005 — it gets the same mount, under the same id, wearing the same asset — but
 * `boot.ts` overwrites its transform every frame from the patrol snapshot, so the point on screen is the route's,
 * not the `placement`'s. What the authority does along the route is pinned in `test/patrol-boot-render.test.ts`;
 * this file only has to stop claiming a placed record never moves.
 */
function patrolAuthorities(
  zones: readonly Record<string, unknown>[],
): Map<string, { x: number; y: number; z: number }> {
  const claimed = new Map<string, { x: number; y: number; z: number }>();
  for (const zone of zones) {
    const patrol = zone.patrol as Record<string, unknown> | undefined;
    const authorityId = patrol?.authorityCharacterId;
    const waypoints = patrol?.waypoints as Array<{ x: number; y: number; z: number }> | undefined;
    if (typeof authorityId !== "string" || !Array.isArray(waypoints) || waypoints.length === 0) continue;
    const head = waypoints[0]!;
    claimed.set(authorityId, { x: head.x, y: head.y, z: head.z });
  }
  return claimed;
}

describe("content character records drive the rendered characters (PLY-005)", () => {
  it("renders the player as the asset of the record the pack marks", async () => {
    const rig = await bootPack(SHIPPED);
    rig.run(2);

    // Read off the pack, never written out here: this comparison fails if `apps/web` goes back to naming an
    // asset, because the value it compares against comes from the records.
    const [claim] = playerClaims(SHIPPED_CHARACTERS);
    expect(claim).toBeDefined();
    expect(meshIdOf(latestEntities(rig.renderer).get(PLAYER_ENTITY_ID))).toBe(String(claim!.id));
    rig.stop();
  });

  it("stands every placed record on the point its own record states, or on its route if a zone walks it", async () => {
    const rig = await bootPack(SHIPPED);
    rig.run(2);

    const entities = latestEntities(rig.renderer);
    const placed = placedRecords(SHIPPED_CHARACTERS);
    const patrolling = patrolAuthorities(SHIPPED_ZONES);
    // PAL-5's precondition: the pack carries a second character to place. An empty list here would make the
    // loop below vacuous, so the count is pinned first.
    expect(placed.length).toBeGreaterThan(0);

    for (const record of placed) {
      const entity = entities.get(record.id);
      expect(entity, `${record.id} should have been placed`).toBeDefined();
      // The record's own id is both the entity key and the asset (D-734). This is the line that fails if an
      // NPC is ever drawn with the player's asset.
      expect(meshIdOf(entity)).toBe(record.id);

      const routeHead = patrolling.get(record.id);
      if (routeHead !== undefined) {
        // AUTH-001: a zone claims this record as its patrol authority, so the frame pump has already rewritten the
        // mount by the time this is read — the body is a tick of walking off the route's first waypoint, and its
        // yaw faces down the leg rather than the `placement`'s. The route itself, the speed and the wait are
        // pinned in `test/patrol-boot-render.test.ts`; this branch exists so the two packets' claims about one
        // entity are both stated rather than silently contradicting each other.
        expect(entity!.transform.position.x).toBeCloseTo(routeHead.x, 6);
        expect(Math.abs(entity!.transform.position.z - routeHead.z)).toBeLessThan(1);
        continue;
      }

      // The position is a ground point and the committed assets already stand on `y = 0`, so the coordinates
      // are transcribed, not re-derived (decision P5-3).
      expect(entity!.transform.position).toEqual(record.position);
      const half = record.yawRadians / 2;
      expect(entity!.transform.rotation.x).toBeCloseTo(0, 6);
      expect(entity!.transform.rotation.y).toBeCloseTo(Math.sin(half), 6);
      expect(entity!.transform.rotation.z).toBeCloseTo(0, 6);
      expect(entity!.transform.rotation.w).toBeCloseTo(Math.cos(half), 6);
    }

    // Two characters on screen, two assets — the falsifier in PAL-5's own words.
    const playerAsset = String(playerClaims(SHIPPED_CHARACTERS)[0]!.id);
    const onScreen = new Set([...characterAssetsOnScreen(entities), playerAsset]);
    expect(onScreen).toEqual(new Set([playerAsset, ...placed.map((record) => record.id)]));
    expect(onScreen.size).toBe(placed.length + 1);
    rig.stop();
  });

  it("adds no physics body for a character the pack places", async () => {
    // Decision P5-5: placement, not a populated world. The count is the player capsule plus the blockable
    // props — exactly what it was before any character could be placed.
    const rig = await bootPack(SHIPPED);
    rig.run(3);

    expect(characterAssetsOnScreen(latestEntities(rig.renderer))).not.toHaveLength(0);
    expect(rig.handle.physics.world.status().bodyCount).toBe(1 + BLOCKABLE_SHIPPED_PROPS);
    rig.stop();
  });

  it("reports the pack's characters on the boot report", async () => {
    // Acceptance 8: what reached the renderer is stated, so a shortfall is visible without a GPU.
    const rig = await bootPack(SHIPPED);
    rig.run(1);

    const line =
      rig.handle.report.messages.find((message) => message.startsWith("content-loaded:")) ?? "";
    expect(line).toContain(`${SHIPPED_CHARACTERS.length} characters`);
    rig.stop();
  });

  it("follows a synthetic pack for both decisions", async () => {
    // The same two readers against records the harness owns: proof the behaviour belongs to the records and is
    // not a property of the shipped five.
    const rig = await bootPack({ zones: SHIPPED_ZONES, props: [], characters: SYNTHETIC_CHARACTERS });
    rig.run(2);

    const entities = latestEntities(rig.renderer);
    expect(meshIdOf(entities.get(PLAYER_ENTITY_ID))).toBe("char.test_player");
    const local = entities.get("char.test_local");
    expect(meshIdOf(local)).toBe("char.test_local");
    expect(local?.transform.position).toEqual({ x: 2.5, y: 0, z: -6.25 });
    // A record with neither a claim nor a placement stays off screen — the pack's rest is not a standee list.
    expect(entities.has("char.test_cast")).toBe(false);
    expect(characterAssetsOnScreen(entities)).toEqual(["char.test_local"]);
    rig.stop();
  });

  it("keeps the capsule when the claim names an id outside char.*", async () => {
    // A record can only wear its own asset, and a non-`char.*` id names no character (D-734). Falling back —
    // and saying so — beats binding an asset the pack never sanctioned.
    const rig = await bootPack({
      zones: SHIPPED_ZONES,
      props: [],
      characters: [{ id: "hero", displayName: "Hero", playerCharacter: true }],
    });
    rig.run(2);

    expect(latestEntities(rig.renderer).get(PLAYER_ENTITY_ID)?.primitive.kind).toBe("capsule");
    expect(
      rig.handle.report.messages.some((message) => message.startsWith("character-binding:")),
    ).toBe(true);
    rig.stop();
  });

  it("places nothing from a placement the reader cannot use", async () => {
    // The shape test in the shell is shallow by design — `content:validate` is what refuses a malformed block
    // — but a record that reaches the shell malformed must place nothing rather than place something arbitrary.
    const rig = await bootPack({
      zones: SHIPPED_ZONES,
      props: [],
      characters: [
        { id: "char.test_player", displayName: "Test Player", playerCharacter: true },
        {
          id: "char.test_broken",
          displayName: "Test Broken",
          placement: { zoneId: "zone.north_entrance", position: { x: "2.5", y: 0, z: 0 } },
        },
      ],
    });
    rig.run(2);

    const entities = latestEntities(rig.renderer);
    expect(entities.has("char.test_broken")).toBe(false);
    expect(characterAssetsOnScreen(entities)).toEqual([]);
    rig.stop();
  });
});
