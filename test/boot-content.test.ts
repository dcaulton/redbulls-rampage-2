/**
 * WRLD-002: `boot()` consumes a content pack.
 *
 * The packet's acceptance lines, in order:
 *  - `setActiveZones` receives every zone the pack ships, with nothing named by `apps/web` (RNDR-011 moved
 *    the zone the player stands in to the head of that list and left the tail in pack order, so the
 *    "nothing names a zone" half is the part that still holds verbatim — see the ordering assertions);
 *  - the zone the save names is the one boot weights, when the pack contains it;
 *  - every prop record reaches the render path exactly once — as its zone's prop geometry since WRLD-004
 *    **D7**, as a global box only when the record names no zone (see the split assertions below);
 *  - a pack that supplies nothing falls back to the pre-WRLD-002 zone, and the overlay says so;
 *  - boot never throws on either path.
 *
 * Why this lives in the integration project (`vitest.integration.config.ts`) rather than next to
 * `boot.ts`: it imports `@rbr2/content` — the real shipped pack — and `@rbr2/testing`'s
 * MockRenderer, and the structural rule is that only this project may import the testing package.
 * The zone and prop assertions read the pack itself rather than a copy of its contents, so a
 * Content record added tomorrow moves the expectation and the code together; a hard-coded zone
 * list here would be the exact thing this packet exists to delete.
 *
 * Physics is the real Rapier binding (`createPhysics` is deliberately not passed): the body count is
 * only evidence while it is the real one. WRLD-001 landed that change — props with a blockable
 * `semanticTag` are bodies now — so the counts below are derived from the pack rather than hard-coded,
 * which is the same rule that keeps the zone and prop assertions honest.
 */
import { afterEach, describe, expect, it } from "vitest";
import { SHIPPED_CHARACTERS, SHIPPED_PROPS, SHIPPED_ZONES } from "@rbr2/content";
import type { ActiveZone, SaveEnvelope } from "@rbr2/shared";
import { SAVE_STORAGE_KEY, type StorageLike } from "@rbr2/game-core";
import { MockRenderer } from "@rbr2/testing";
import {
  boot,
  PLAYER_ENTITY_ID,
  type BootOptions,
  type GameHandle,
} from "../apps/web/src/boot";
// The fallback boot's zone id — named by the composition root, so this test quotes it rather than the
// corridor's own string (`zone.hallway.main`, the hand-authored scene's id, is not the pack's hallway).
import { DEFAULT_BOOT_ZONE_ID } from "../apps/web/src/renderer-setup";
import { BLOCKABLE_SEMANTIC_TAGS } from "../apps/web/src/world-colliders";
import type { CapabilityProbe } from "../apps/web/src/capability";

/**
 * The zone prop stub builder boot builds per mount and hands `createRenderer` (WRLD-004 **D7**).
 *
 * Read off boot's own seam rather than named out of `@rbr2/render-three`: a root integration test may name
 * `@rbr2/shared`, `@rbr2/testing`, `@rbr2/game-core`, `@rbr2/cutscene`, `@rbr2/content`, `@rbr2/ui` and
 * `@rbr2/input`, and the render package is deliberately not on that list (eslint.config.js). The rig only
 * needs the argument the composition root declared for the builder it captures.
 */
type ZonePropStubBuilder = Parameters<NonNullable<BootOptions["createRenderer"]>>[1];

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

/** The shipped pack, as `main.ts` hands it to `boot()` — same three exports, same order. */
const SHIPPED: Pack = {
  zones: SHIPPED_ZONES,
  props: SHIPPED_PROPS,
  characters: SHIPPED_CHARACTERS,
};

/**
 * How many shipped prop records are declared blockable (D-723), so how many bodies `boot()` should
 * add to the player capsule. Read from the pack and the shell's own blockable set rather than typed as
 * a literal: when Content tags another prop, this number and the assertion move together, and the
 * disagreement that matters — a tag in the schema the mapping does not honour — is pinned by
 * `test/content-physics-contract.test.ts`, not by a constant here.
 */
const BLOCKABLE_SHIPPED_PROPS = SHIPPED_PROPS.filter((record) =>
  BLOCKABLE_SEMANTIC_TAGS.includes(String(record.semanticTag)),
).length;

/**
 * The shipped records that name a zone, and the ones that do not (WRLD-004 **D7**).
 *
 * This is the same question `boot()` asks — `groupPropRecordsByZone` buckets on a non-empty string `zoneId`,
 * and a record it will not bucket is the only kind the global box path still draws. Written out here against
 * the pack rather than read off the function under test, so the expectation moves when Content moves instead
 * of restating today's implementation. Every shipped record supplies usable bounds, which the dedicated
 * "cannot place" test below pins separately; that is what lets `props placed` here be the full record count.
 */
const ZONE_FED_PROPS = SHIPPED_PROPS.filter(
  (record) => typeof record.zoneId === "string" && record.zoneId !== "",
);
const UNZONED_PROPS = SHIPPED_PROPS.filter((record) => !ZONE_FED_PROPS.includes(record));

/**
 * The shipped records PLY-005 stands in the scene — a `placement`, and no claim on the player.
 *
 * Derived from the pack for the same reason the prop lists around it are: a character placed tomorrow widens
 * the render-entity identity pinned in the test below, rather than requiring a number to be edited here. The
 * player's own record is excluded because its entity is keyed `PLAYER_ENTITY_ID`, not by content id.
 */
const PLACED_SHIPPED_CHARACTER_IDS = new Set(
  SHIPPED_CHARACTERS.filter(
    (record) => record.playerCharacter !== true && record.placement !== undefined,
  ).map((record) => String(record.id)),
);

/** The zones the stub builder should claim, in first-seen pack order. */
const PROP_ZONE_IDS = [...new Set(ZONE_FED_PROPS.map((record) => String(record.zoneId)))];
/**
 * The colour slots a zone's prop batch can reach: the 17 flat slots in
 * `packages/render-three/src/prop-palette.ts` plus the 14 ENVD-001 is allowed to introduce
 * (`KIND_PALETTE_SLOTS` in `packages/render-three/src/props/kind-palette.ts`, counted there from the kind
 * recolour and the dressing accents rather than typed in).
 *
 * Written as one number here because this project may not import `@rbr2/render-three`. The invariant the
 * integration test keeps is unchanged — a zone's material batch must stay inside the palette so every
 * material belongs to one zone root, and a cross-zone fade cannot travel through a material two zone roots
 * hold in common — but since ENVD-001 the palette is two layers deep, so the bound is 31, not 17. `props/
 * prop-visuals.test.ts` pins `KIND_PALETTE_SLOTS === 14` against the tables it is counted from; the day
 * either table grows, both numbers move with it.
 */
const PALETTE_SLOTS = 17 + 14;

/** A one-zone pack whose prop has a ground anchor that is *not* its bounds centre. */
const ONE_ZONE: Pack = {
  zones: [{ id: "zone.test_stage", displayName: "Test stage" }],
  props: [
    {
      id: "prop.door.test_centre",
      debugLabel: "TEST DOOR",
      // `position` is a ground anchor; `bounds` are the volume. Placing the mesh at `position`
      // buries it: the centre is x 0 / y 1.3, the anchor says x 2 / y 0.
      position: { x: 2, y: 0, z: -8 },
      bounds: { min: { x: -1, y: 0, z: -8 }, max: { x: 1, y: 2.6, z: -7 } },
    },
  ],
  characters: [],
};

/** What a pack with nothing in it looks like — the fallback's trigger. */
const EMPTY: Pack = { zones: [], props: [], characters: [] };

/**
 * A save file whose progress names a zone, on an in-memory `StorageLike` (game-core's own seam).
 *
 * Every container field `parseStoredEnvelope` checks is present: that validator refuses a payload
 * missing one rather than repairing it, so a thin envelope would read back as a corrupt save and the
 * test would be asserting the wrong thing.
 */
function saveInZone(zoneId: string): StorageLike {
  // `SaveEnvelope.progress.currentZoneId` is a `` `zone.${string}` `` template type (ARCH-004);
  // content record ids arrive as plain strings, so this boundary is where the widening is admitted.
  const currentZoneId = zoneId as `zone.${string}`;
  const envelope: SaveEnvelope = {
    version: 1,
    createdAt: "2026-01-01T00:00:00.000Z",
    updatedAt: "2026-01-02T00:00:00.000Z",
    settings: { showDebugOverlay: true },
    progress: { currentZoneId, flags: {} },
    lockerStash: {},
    watchedCutscenes: [],
    challengeScores: {},
    sandboxState: {},
  };
  const items = new Map<string, string>([[SAVE_STORAGE_KEY, JSON.stringify(envelope)]]);
  return {
    getItem: (key: string): string | null => items.get(key) ?? null,
    setItem: (key: string, value: string): void => {
      items.set(key, value);
    },
    removeItem: (key: string): void => {
      items.delete(key);
    },
  };
}

interface Rig {
  readonly handle: GameHandle;
  readonly renderer: MockRenderer;
  /**
   * The zone prop stub builder boot built for this mount and handed `createRenderer` (WRLD-004 **D7**).
   * `MockRenderer` never calls it — it has no zone roots to build — so the zone half of the split is asserted
   * by driving this builder the way `ZoneRoots` would, which is also the only way to see the geometry the
   * renderer would have been handed without a GPU.
   */
  readonly propSource: ZonePropStubBuilder;
  readonly overlay: { textContent: string };
  /** Drive N animation frames, one fixed tick each. */
  run(frames: number): void;
  stop(): void;
}

const booted: GameHandle[] = [];

afterEach(() => {
  for (const handle of booted.splice(0)) handle.dispose();
});

async function bootPack(
  pack: Pack,
  options: { readonly savedZoneId?: string } = {},
): Promise<Rig> {
  const overlay = { textContent: "" };
  const renderer = new MockRenderer("webgl2", "medium");
  // Captured rather than constructed here: whose zones the builder claims is boot's decision, so the rig has
  // to read it off the argument the composition root actually passed.
  let propSource: ZonePropStubBuilder | undefined;

  const handle = await boot({
    canvas: {} as unknown as HTMLCanvasElement,
    overlayRoot: {} as unknown as HTMLElement,
    debugRoot: overlay as unknown as HTMLElement,
    capabilityProbe: WEBGL2_PROBE,
    createRenderer: (_capability, propStubSource) => {
      propSource = propStubSource;
      return renderer;
    },
    // No storage unless `savedZoneId` is given: without a save, which zone gets weight 1 is decided
    // by the pack's ordering alone.
    ...(options.savedZoneId === undefined ? {} : { storage: saveInZone(options.savedZoneId) }),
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

  const builder = propSource;
  if (builder === undefined) throw new Error("boot mounted a renderer with no zone prop stub builder");
  return { handle, renderer, propSource: builder, overlay, run, stop };
}

/** What the last `setActiveZones` call was handed. */
function activeZones(renderer: MockRenderer): readonly ActiveZone[] {
  return renderer.calls.setActiveZones.at(-1) ?? [];
}

/** Every zone id the pack ships, deduplicated, in the order `@rbr2/content` concatenated them. */
const PACK_ZONE_ORDER = [...new Set(SHIPPED_ZONES.map((record) => String(record.id)))];

/**
 * The zone ids a shipped zone record connects to, read off `connections[].toZoneId`.
 *
 * The point of reading it here instead of naming the hallway is RNDR-011's exit gate: the visible neighbour
 * is content's fact, so if Content moves the doors the expectation moves with it and the code has to follow.
 */
function connectedZoneIds(zoneId: string): string[] {
  const record = SHIPPED_ZONES.find((candidate) => String(candidate.id) === zoneId);
  const connections = record?.connections;
  if (!Array.isArray(connections)) return [];
  return (connections as unknown[])
    .filter((entry) => typeof entry === "object" && entry !== null)
    .map((entry) => String((entry as Record<string, unknown>).toZoneId));
}

/** Prop entity ids the renderer was handed, deduplicated and in first-seen order. */
function propEntities(renderer: MockRenderer): string[] {
  const seen: string[] = [];
  for (const entity of renderer.calls.entities) {
    const id = entity.entityId as string;
    if (id.startsWith("prop.") && !seen.includes(id)) seen.push(id);
  }
  return seen;
}

/** The overlay's `content:` segment, whatever else is on the line. */
function contentSegment(overlay: { textContent: string }): string {
  const part = overlay.textContent.split("  ").find((segment) => segment.startsWith("content:"));
  return (part ?? "").trim();
}

describe("WRLD-002 — boot consumes the shipped content pack", () => {
  it("hands setActiveZones every zone the pack ships, with the player's zone at the head", async () => {
    const rig = await bootPack(SHIPPED);

    const zones = activeZones(rig.renderer);
    const declared = zones.map((zone) => String(zone.zoneId));
    expect(rig.renderer.calls.setActiveZones.length).toBe(1);
    // Every zone the pack ships is declared, each exactly once — sorted, because RNDR-011 put the player's
    // zone at the head of the list and the pack's own order behind it. The next assertion is what keeps
    // "nothing in apps/web names or sorts a zone" true: drop the leader and the tail is still pack order.
    expect([...declared].sort()).toEqual([...PACK_ZONE_ORDER].sort());
    expect(declared.slice(1)).toEqual(PACK_ZONE_ORDER.filter((id) => id !== declared[0]));
    // One zone carries the player, and it is the entry at the head. Neighbours ride at weight 1 beside it
    // (RNDR-011: a zone the player can see into is not invisible), which is why "which zone is the player
    // in" is answered by the FIRST weight-1 entry — a rule the crowd seed, the patrol route and the
    // overlay's zone label all lean on.
    expect(zones[0]?.weight).toBe(1);
    expect(zones.filter((zone) => zone.weight === 1)[0]?.zoneId).toBe(zones[0]?.zoneId);
    // RNDR-011's exit gate, against the shipped pack: the zones the boot zone's own `connections` name are
    // not at weight 0. `packages/content/json/zones/north_entrance.json` is where that edge lives.
    const neighbours = connectedZoneIds(String(zones[0]?.zoneId));
    expect(neighbours.length).toBeGreaterThan(0);
    for (const zone of zones.filter((zone) => neighbours.includes(String(zone.zoneId)))) {
      expect(zone.weight).toBeGreaterThan(0);
    }
    expect(zones.every((zone) => String(zone.zoneId).startsWith("zone."))).toBe(true);
  });

  it("weights the zone the save names, heads the list with it, and leaves the tail in pack order", async () => {
    const saved = String(SHIPPED_ZONES[1]?.id);
    const rig = await bootPack(SHIPPED, { savedZoneId: saved });

    const zones = activeZones(rig.renderer);
    const declared = zones.map((zone) => String(zone.zoneId));
    // The save picks which zone the player stands in — not the set the renderer is told about, and not the
    // sequence behind the leader.
    expect(declared[0]).toBe(saved);
    expect(zones[0]?.weight).toBe(1);
    expect(declared.slice(1)).toEqual(PACK_ZONE_ORDER.filter((id) => id !== saved));
  });

  it("renders each shipped prop once — through its zone, not also as a global box — and one body per blockable record", async () => {
    const rig = await bootPack(SHIPPED);
    rig.run(1);

    // WRLD-004 **D7**: a record that names a zone is built into that zone's own root, so the only records
    // still entitled to a global box are the ones naming no zone — none, in the shipped pack. A prop listed
    // by `propEntities` that is also zone-fed is the double-draw the packet forbids: a grey AABB sitting
    // inside the wall the zone already drew.
    expect(propEntities(rig.renderer)).toEqual(UNZONED_PROPS.map((record) => String(record.id)));
    expect(
      propEntities(rig.renderer).filter((id) =>
        ZONE_FED_PROPS.some((record) => String(record.id) === id),
      ),
    ).toEqual([]);
    // The identity, spelled out so a regression names itself: what the global path drew, plus every zone-fed
    // record, is the pack — each exactly once.
    expect(propEntities(rig.renderer).length + ZONE_FED_PROPS.length).toBe(SHIPPED_PROPS.length);

    // And the boot log prints both halves rather than one blurred number.
    const loaded =
      rig.handle.report.messages.find((message) => message.startsWith("content-loaded:")) ?? "";
    expect(loaded).toContain(`${String(SHIPPED_PROPS.length)}/${String(SHIPPED_PROPS.length)} props placed`);
    expect(loaded).toContain(
      `(${String(UNZONED_PROPS.length)} global + ${String(ZONE_FED_PROPS.length)} zone)`,
    );

    // Every render entity is a prop, the player, a character Content places (PLY-005), or a student the crowd sim
    // owns (CRWD-001): colliders are bodies, not render entities, so the two lists stay distinguishable
    // (`propEntities` reads renderer calls only, never the world). PLY-005 widened this from "prop or player" — a
    // placed character is a third kind of render entity, and the body count below is what shows it brought no
    // collider with it. CRWD-001 adds the fourth kind on the same terms: crowd entities arrive under the sim's own
    // `crowd.` prefix — never `prop.`, never a placed character id — and the body count below is what shows they
    // brought no colliders either. What the students themselves must look like is
    // `test/crowd-boot-render.test.ts`'s business, not this census's.
    expect(
      rig.renderer.calls.entities.every(
        (entity) =>
          (entity.entityId as string).startsWith("prop.") ||
          (entity.entityId as string).startsWith("crowd.") ||
          entity.entityId === PLAYER_ENTITY_ID ||
          PLACED_SHIPPED_CHARACTER_IDS.has(entity.entityId as string),
      ),
    ).toBe(true);
    // WRLD-001: the capsule plus one fixed body per blockable record. The records not counted are the
    // `decoration` ones — the bus stop in WRLD-001, and the nine courtyard planters, shrubs, bench halves
    // and bollards in VIS-003, which is 1 → 10 while the blockable 51 stays 51 (D-A02 keeps dressing out of
    // the collider plan, so paint stays paint). That count is deliberately unchanged by WRLD-004: the split
    // is a render-path decision, and the physics side never learned about it, which is what this line still
    // proves.
    expect(BLOCKABLE_SHIPPED_PROPS).toBe(SHIPPED_PROPS.length - 10);
    expect(rig.handle.physics.world.status().bodyCount).toBe(1 + BLOCKABLE_SHIPPED_PROPS);
    expect(rig.overlay.textContent).toContain(
      `colliders: ${String(BLOCKABLE_SHIPPED_PROPS)} of ${String(SHIPPED_PROPS.length)} props`,
    );
  });

  it("hands the renderer a builder claiming the pack's prop zones, and each one builds geometry", async () => {
    // The other half of **D7**, at the seam `MockRenderer` cannot show: the builder boot constructed for the
    // mount. Its claimed zones are exactly the zones the pack gives props to — the same set the entity split
    // above was computed from, which is the point — and each claimed zone really yields parts, not an empty
    // root. A zone the pack says nothing about builds nothing: with content loaded there is no hand-written
    // corridor to fall back on (**D8**), and acceptance 10 wants that absence reported, not papered over.
    const rig = await bootPack(SHIPPED);

    expect([...rig.propSource.source.propZoneIds]).toEqual(PROP_ZONE_IDS);
    // Both shipped zones carry props, so a builder that quietly claimed one of them would show up here.
    // Sorted because the two orders are unrelated: props arrive in pack order, zones in theirs.
    expect([...PROP_ZONE_IDS].sort()).toEqual(
      [...new Set(SHIPPED_ZONES.map((record) => String(record.id)))].sort(),
    );

    for (const zoneId of PROP_ZONE_IDS) {
      const recordCount = ZONE_FED_PROPS.filter((record) => String(record.zoneId) === zoneId).length;
      // The pack's record ids arrive as plain strings; the stub-builder seam takes the
      // `` `zone.${string}` `` template (ARCH-004), so this is the same widening `saveInZone` admits.
      const stub = rig.propSource(zoneId as `zone.${string}`);
      expect(stub, zoneId).not.toBeNull();
      const report = rig.propSource.source.reportFor(zoneId);
      expect(report?.zones, zoneId).toBe(1);
      expect(report?.parts ?? 0, zoneId).toBeGreaterThan(0);
      // Every record the zone holds either modelled or was named — nothing is silently dropped.
      expect((report?.props ?? 0) + (report?.unplaceable.length ?? 0), zoneId).toBe(recordCount);
    }
    expect(rig.propSource.source.builtZoneIds).toEqual(PROP_ZONE_IDS);
    expect(rig.propSource("zone.a_zone_nobody_shipped")).toBeNull();
  });

  it("reports the shipped pack's geometry in exact numbers, with nothing dropped quietly", async () => {
    // The packet's acceptance 4 as arithmetic. Every expectation is either read off the pack or written
    // out as a sum, so Content moving moves the test instead of moving the goalposts: `byTag` is what the
    // records actually carry, and 187 is that histogram times the grammar's part table — `floor` 14×2 +
    // `wall` 12×1 + `locker` 9×6 + `equipment` 6×3 + `door` 4×3 + `sign` 3×2 + `furniture` 2×4 +
    // `stair` 1×4 + `decoration` 10×1, which is WRLD-004's 152 — plus ENVD-001's 35 dressing parts, whose
    // own histogram is `locker` 9×2 + `door` 3×1 + `notice_board` 3×2 + `pa_speaker` 4×1 + `storage` 1×1 +
    // `fire_alarm` 1×1 + `vehicle` 1×1 + `stairwell` 1×1, with `bus_stop`, `generic` (28 records) and the
    // nine courtyard records VIS-003 adds (D-A02) adding nothing. The two tables themselves are pinned
    // against the shipped constants in `packages/render-three/src/budgets.test.ts`; this project may not
    // import `@rbr2/render-three`, so neither can be multiplied out here, and the pair of files is what
    // makes "61 props produced 187 zone parts" a checkable sentence rather than a screenshot.
    const rig = await bootPack(SHIPPED);
    // `totalReport()` aggregates the zones the builder was actually asked for, so ask for all of them.
    const stubs = PROP_ZONE_IDS.map((zoneId) => rig.propSource(zoneId as `zone.${string}`));
    expect(stubs.every((stub) => stub !== null)).toBe(true);

    const totals = rig.propSource.source.totalReport();
    expect(totals.zones).toBe(PROP_ZONE_IDS.length);
    expect(totals.props).toBe(ZONE_FED_PROPS.length);
    expect(totals.parts).toBe(187);
    expect(totals.unplaceable).toEqual([]);
    expect(totals.unknownTags).toEqual([]);
    expect(totals.outOfBounds).toEqual([]);
    expect(totals.triggers).toEqual([]);
    expect(totals.byTag).toEqual({
      // 1 → 10 in VIS-003: the bus-stop pad plus the forecourt's planters, shrubs, bench and bollards, all
      // `decoration`, which is the tag D-723 keeps out of the collider plan.
      decoration: 10,
      door: 4,
      equipment: 6,
      floor: 14,
      furniture: 2,
      locker: 9,
      sign: 3,
      stair: 1,
      wall: 12,
    });
    // Yaw is reported, never applied per part: two records ask for it, and both are the notice boards.
    expect(totals.yawRequested).toEqual(
      SHIPPED_PROPS.filter((record) => Number(record.yawRadians ?? 0) !== 0)
        .map((record) => String(record.id))
        .sort(),
    );
    expect(totals.yawRequested).toHaveLength(2);
    // And the budget sentence: 187 prop draw calls against the WebGL2 ceiling of 450 — under half of it even
    // with the blockout's stub and the characters on top (205 of 450, `budgets.test.ts`), with the characters
    // and lights still to come. An inequality, because the ceiling belongs to `@rbr2/render-three`; the
    // arithmetic against the real limit object is the budgets test's job.
    expect(totals.parts).toBeLessThan(450);
    // Acceptance 3 counted rather than assumed: the 187 parts are drawn from a shared geometry cache — 122
    // distinct boxes, not one `BoxGeometry` per mesh — and no zone's material batch is bigger than the
    // palette, which is why a cross-zone fade cannot travel through a material two zone roots hold in common.
    // ENVD-001 moved both numbers and neither bound: dressing parts go through the same size-keyed cache, and
    // a recoloured prop costs one more material in its own zone (17 flat slots in `prop-palette.ts` plus the
    // 14 ENVD-001 may introduce, `PALETTE_SLOTS` above). VIS-003 moves both again: nine courtyard records add
    // nine parts and six new sizes to that cache — the two planters, two bench seats, two bollards and one
    // hedge shrub are each other's twins, the other three shrubs each measure their own footprint.
    expect(totals.geometries).toBe(122);
    expect(totals.geometries).toBeLessThan(totals.parts);
    const materialsPerZone = PROP_ZONE_IDS.map(
      (zoneId) => rig.propSource.source.reportFor(zoneId)?.materials ?? 0,
    );
    expect(materialsPerZone.every((count) => count > 0 && count <= PALETTE_SLOTS)).toBe(true);
  });

  it("names the pack on the overlay without eating the segments that follow it", async () => {
    const rig = await bootPack(SHIPPED);
    rig.run(1);

    // PRNK-002 grew the pack line by one term — `pranks`. This rig injects zones, props and characters and no
    // prank records, so the honest reading here is zero. The shipped pair is covered where the registry is:
    // `test/prank-executor-boot.test.ts` asserts boot's own `pranks: 2 registered / 1 prompt candidates …` report
    // line for a rig that does pass `SHIPPED_PRANKS`, rather than widening this rig to do it twice.
    expect(contentSegment(rig.overlay)).toBe(
      `content: zones ${String(SHIPPED_ZONES.length)} / props ${String(SHIPPED_PROPS.length)} / chars ${String(SHIPPED_CHARACTERS.length)} / pranks 0`,
    );
    // The regression guard: the first draft substituted the *tail* of the line, so everything
    // after `content:` disappeared with it — including `save:`, whose "no storage was injected"
    // reading is game-core's, not the shell's (`storage` is deliberately absent from this rig).
    expect(rig.overlay.textContent).toContain("save: unavailable");
    expect(rig.overlay.textContent).toContain("physics: rapier");
    expect(rig.handle.report.messages.some((m) => m.startsWith("content-loaded: zone."))).toBe(
      true,
    );
    expect(rig.handle.report.messages.some((m) => m.includes("content pack:"))).toBe(true);
  });

  it("places a prop at its bounds centre, not at its ground anchor", async () => {
    const rig = await bootPack(ONE_ZONE);
    rig.run(1);

    const entity = rig.renderer.calls.entities.find(
      (candidate) => candidate.entityId === "prop.door.test_centre",
    );
    expect(entity).toBeDefined();
    expect(entity?.primitive).toEqual({ kind: "box", size: { x: 2, y: 2.6, z: 1 } });
    expect(entity?.transform.position).toEqual({ x: 0, y: 1.3, z: -7.5 });
  });

  it("reports a prop it cannot place instead of inventing a box", async () => {
    const rig = await bootPack({
      zones: ONE_ZONE.zones,
      characters: [],
      props: [
        ONE_ZONE.props[0] as Record<string, unknown>,
        // No bounds at all, and a record with no volume in the x axis: both are Content findings,
        // and the packet's rule is "do not synthesise defaults in the shell to paper over it".
        { id: "prop.decoration.test_nobounds", position: { x: 0, y: 0, z: 0 } },
        {
          id: "prop.wall.test_flat",
          position: { x: 0, y: 0, z: 0 },
          bounds: { min: { x: 0, y: 0, z: 0 }, max: { x: 0, y: 2, z: 1 } },
        },
      ],
    });
    rig.run(1);

    expect(propEntities(rig.renderer)).toEqual(["prop.door.test_centre"]);
    expect(contentSegment(rig.overlay)).toBe(
      "content: zones 1 / props 3 / chars 0 / pranks 0 · 2 props unplaceable",
    );
    const loaded = rig.handle.report.messages.find((m) => m.startsWith("content-loaded:"));
    expect(loaded).toContain("1/3 props placed");
    expect(loaded).toContain("prop.decoration.test_nobounds");
    expect(loaded).toContain("prop.wall.test_flat");
  });
});

describe("WRLD-002 — a pack that supplies nothing", () => {
  it("boots the pre-WRLD-002 zone and labels it, on the line and in the boot log", async () => {
    const rig = await bootPack(EMPTY);
    rig.run(1);

    const zones = activeZones(rig.renderer);
    expect(zones).toHaveLength(1);
    expect(zones[0]?.weight).toBe(1);
    expect(String(zones[0]?.zoneId)).toMatch(/^zone\./);
    expect(contentSegment(rig.overlay)).toBe("content: FALLBACK stub");
    expect(rig.overlay.textContent).toContain("save: unavailable");
    expect(
      rig.handle.report.messages.some((m) => m.startsWith("content-loaded: FALLBACK:")),
    ).toBe(true);
    // Nothing to place and nothing blockable, so the player capsule is the world's only body — the
    // fallback path creates no colliders (WRLD-001), and no `colliders:` segment either.
    expect(propEntities(rig.renderer)).toEqual([]);
    expect(rig.handle.physics.world.status().bodyCount).toBe(1);
    expect(rig.overlay.textContent).not.toContain("colliders:");
  });

  it("still hands the renderer a builder, and the only zone it builds is the fallback's", async () => {
    // **D8** at the pack seam. With no content the zone on screen is the hand-drawn corridor, so that is the
    // one zone allowed prop geometry — from `FALLBACK_PROP_GEOMETRY`, not from the pack, which is why the
    // builder claims no prop zone of its own. The second line is the half that matters on a *loaded* boot and
    // is checked here because this is the boot that owns the fallback: a zone nothing describes builds
    // nothing, rather than quietly borrowing the hallway.
    const rig = await bootPack(EMPTY);
    rig.run(1);

    // The zone on screen and the zone allowed prop geometry are the same one — the corridor boot fell back to.
    expect(String(activeZones(rig.renderer)[0]?.zoneId)).toBe(DEFAULT_BOOT_ZONE_ID);
    expect([...rig.propSource.source.propZoneIds]).toEqual([]);
    expect(rig.propSource(DEFAULT_BOOT_ZONE_ID)).not.toBeNull();
    expect(rig.propSource("zone.north_entrance")).toBeNull();
  });

  it("reaches the loop on both paths — a content failure never kills boot", async () => {
    const loaded = await bootPack(SHIPPED);
    const fallback = await bootPack(EMPTY);

    expect(loaded.handle.report.reached).toBe("loop-started");
    expect(fallback.handle.report.reached).toBe("loop-started");
    expect(loaded.handle.report.fatal).toBeUndefined();
    expect(fallback.handle.report.fatal).toBeUndefined();
    expect(loaded.handle.report.physicsWasmLoaded).toBe(true);
    expect(fallback.handle.report.physicsWasmLoaded).toBe(true);
  });
});