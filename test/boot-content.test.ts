/**
 * WRLD-002: `boot()` consumes a content pack.
 *
 * The packet's acceptance lines, in order:
 *  - `setActiveZones` receives the pack's zones, in pack order (nothing in `apps/web` names a zone);
 *  - the zone the save names is the one boot weights, when the pack contains it;
 *  - one render entity per prop record;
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
import { boot, PLAYER_ENTITY_ID, type GameHandle } from "../apps/web/src/boot";
import { BLOCKABLE_SEMANTIC_TAGS } from "../apps/web/src/world-colliders";
import type { CapabilityProbe } from "../apps/web/src/capability";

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

  const handle = await boot({
    canvas: {} as unknown as HTMLCanvasElement,
    overlayRoot: {} as unknown as HTMLElement,
    debugRoot: overlay as unknown as HTMLElement,
    capabilityProbe: WEBGL2_PROBE,
    createRenderer: () => renderer,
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

  return { handle, renderer, overlay, run, stop };
}

/** What the last `setActiveZones` call was handed. */
function activeZones(renderer: MockRenderer): readonly ActiveZone[] {
  return renderer.calls.setActiveZones.at(-1) ?? [];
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
  it("hands setActiveZones the pack's zones, in pack order, with exactly one weighted", async () => {
    const rig = await bootPack(SHIPPED);

    const zones = activeZones(rig.renderer);
    expect(rig.renderer.calls.setActiveZones.length).toBe(1);
    expect(zones.map((zone) => String(zone.zoneId))).toEqual(
      SHIPPED_ZONES.map((record) => String(record.id)),
    );
    // The pack order, unchanged: apps/web sorts nothing, and a re-sort here would be the
    // hard-coded zone list this packet removes.
    expect(zones.map((zone) => String(zone.zoneId))).toEqual([
      ...new Set(SHIPPED_ZONES.map((record) => String(record.id))),
    ]);
    // One zone carries the player; the rest are declared at weight 0 so the renderer knows the
    // world is bigger than one room without loading all of it.
    expect(zones.filter((zone) => zone.weight === 1)).toHaveLength(1);
    expect(zones.filter((zone) => zone.weight === 0)).toHaveLength(SHIPPED_ZONES.length - 1);
    expect(zones.every((zone) => String(zone.zoneId).startsWith("zone."))).toBe(true);
  });

  it("weights the zone the save names, and keeps the pack's order", async () => {
    const saved = String(SHIPPED_ZONES[1]?.id);
    const rig = await bootPack(SHIPPED, { savedZoneId: saved });

    const zones = activeZones(rig.renderer);
    // Order is still the pack's — the save picks which zone the player stands in, not the sequence
    // the renderer is told about.
    expect(zones.map((zone) => String(zone.zoneId))).toEqual(
      SHIPPED_ZONES.map((record) => String(record.id)),
    );
    expect(zones.find((zone) => String(zone.zoneId) === saved)?.weight).toBe(1);
    const first = String(SHIPPED_ZONES[0]?.id);
    expect(zones.find((zone) => String(zone.zoneId) === first)?.weight).toBe(0);
  });

  it("creates one render entity per shipped prop record, and one body per blockable record", async () => {
    const rig = await bootPack(SHIPPED);
    rig.run(1);

    expect(propEntities(rig.renderer)).toEqual(SHIPPED_PROPS.map((record) => String(record.id)));
    // Every render entity is a prop or the player: colliders are bodies, not render entities, so the
    // two lists stay distinguishable (`propEntities` reads renderer calls only, never the world).
    expect(
      rig.renderer.calls.entities.every(
        (entity) =>
          (entity.entityId as string).startsWith("prop.") || entity.entityId === PLAYER_ENTITY_ID,
      ),
    ).toBe(true);
    // WRLD-001: the capsule plus one fixed body per blockable record. The one record that is not
    // counted here is the bus stop, tagged `decoration` — paint, and meant to stay paint (D-723).
    expect(BLOCKABLE_SHIPPED_PROPS).toBe(SHIPPED_PROPS.length - 1);
    expect(rig.handle.physics.world.status().bodyCount).toBe(1 + BLOCKABLE_SHIPPED_PROPS);
    expect(rig.overlay.textContent).toContain(
      `colliders: ${String(BLOCKABLE_SHIPPED_PROPS)} of ${String(SHIPPED_PROPS.length)} props`,
    );
  });

  it("names the pack on the overlay without eating the segments that follow it", async () => {
    const rig = await bootPack(SHIPPED);
    rig.run(1);

    expect(contentSegment(rig.overlay)).toBe(
      `content: zones ${String(SHIPPED_ZONES.length)} / props ${String(SHIPPED_PROPS.length)} / chars ${String(SHIPPED_CHARACTERS.length)}`,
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
      "content: zones 1 / props 3 / chars 0 · 2 props unplaceable",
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