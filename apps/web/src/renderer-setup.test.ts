import { describe, expect, it } from "vitest";
import type { ActiveZone, RenderEntity, RendererCapability, Transform } from "@rbr2/shared";
import {
  createCrowdSystem,
  createPatrolRouteSystem,
  crowdIdPrefixFor,
  type CrowdMember,
  type PatrolRouteSnapshot,
} from "@rbr2/game-core";
import {
  ADJACENT_ZONE_WEIGHT,
  adjacentZoneIdsOf,
  authorityEntityLabel,
  authorityStateCue,
  bootActiveZones,
  CHARACTER_FALLBACK_CAPSULE,
  characterFeetY,
  CHARACTER_ROLE_SLOT_COLORS,
  characterRoleSlots,
  characterRoleVisualState,
  characterVisualLine,
  createRendererAdapter,
  crowdAssetIdFor,
  crowdBodiesFor,
  crowdCharacterEntities,
  crowdCueState,
  crowdHeightScaleRangeFor,
  CROWD_PRESENCE_BOB_LIFT_METRES,
  CROWD_PRESENCE_BOB_STRIDE_METRES,
  crowdPresenceBobMetres,
  crowdPresenceLine,
  crowdPresencePhaseRadians,
  crowdPresenceVerdict,
  crowdStanceFor,
  DEFAULT_BOOT_ZONE_ID,
  defaultCharacterAssetSource,
  hallwayFallbackStub,
  isAuthorityForceState,
  patrolAuthorityFor,
  patrolBlockForActiveZone,
  patrolBlockOf,
  patrolCharacterRenderEntity,
  placedCharacterEntities,
  planPropEntities,
  playerCameraFraming,
  playerCharacterAssetId,
  playerCharacterRenderEntity,
  playerRenderEntity,
  writeAuthorityCue,
  writeCrowdCue,
  zonePropSourceFromRecords,
  type CharacterRole,
  type CharacterVisualNote,
  type CrowdCueFacts,
  type CrowdPresenceFacts,
} from "./renderer-setup";

/**
 * The shell's two remaining camera jobs (RNDR-004).
 *
 * `playerCameraFraming` is what `apps/web` still puts in `RenderFrame.camera`, and `createRendererAdapter` is
 * where boot's camera decisions reach the rig. Both sit on the seam where a second source of camera truth
 * would reappear: the retired `DEFAULT_CHASE_CAMERA` literal lived in this file and re-sent distance, yaw,
 * pitch and FOV every frame, which is how a player's orbit got undone by the next frame's numbers.
 *
 * `@rbr2/render-three` is deliberately not imported here — an apps/web test that pulls in the render
 * package's internals is the boundary violation this file exists to catch. So the framing assertions are
 * relational (what changes when the preset changes, what survives a boot-time override) and the absolute
 * numbers live in `packages/render-three`'s own tests, next to the table they come from.
 */
const capability: RendererCapability = {
  backend: "webgl2",
  qualityTier: "high",
  reason: "test",
  webgpu: { adapterPresent: false },
  webgl2: { available: true },
};

/** No GL: the loader only has to exist for the backend to be taken at construction, not at `init()`. */
const loaders = {
  webgl2: async () => ({
    backend: "webgl2" as const,
    resize: () => {},
    render: () => {},
    info: () => ({ drawCalls: null, triangles: null }),
    dispose: () => {},
  }),
};

function playerAt(x: number, y: number, z: number): Transform {
  return { position: { x, y, z }, rotation: { x: 0, y: 0, z: 0, w: 1 } };
}

/**
 * The rig's state and authority, read the way the debug overlay reads it: `cameraRigSnapshot()` is the read
 * side RNDR-004 put on the adapter so ownership is observable from outside the package. It is not on
 * `IRenderer` yet, and putting it there is a contract change rather than this packet's call — hence a local
 * structural type instead of the package's `CameraRigSnapshot`, which this file may not import.
 */
interface RigView {
  readonly state: {
    readonly target: { readonly x: number; readonly y: number; readonly z: number };
    readonly distance: number;
    readonly fieldOfViewDeg: number;
    readonly pitch: number;
    readonly presetId?: string;
  };
  readonly authority: string;
}

function cameraOf(adapter: unknown): RigView {
  return (adapter as unknown as { cameraRigSnapshot(): RigView }).cameraRigSnapshot();
}

/**
 * The active-zone list boot hands `IRenderer.setActiveZones` (RNDR-011, WS8 amendment).
 *
 * The defect: `zone-roots.ts` reads weight 0 as "resident but invisible", so the hallway the player is
 * looking at from the courtyard contributed no pixels while its walls still stopped them. The fix is a
 * weight rule in the shell — a zone the boot zone's own `connections` name is next door and rides at
 * {@link ADJACENT_ZONE_WEIGHT} — which is why the assertions below are about the list `bootActiveZones`
 * returns and not about `zone-roots`' behaviour: the render half ("weight > 0 ⇒ the root is visible") is
 * already pinned in `packages/render-three/src/zone-roots.test.ts`.
 *
 * Adjacency is read the way `packages/content/schemas/zone.schema.json` requires it (`connections[].toZoneId`,
 * explicit and bidirectional), so these fixtures author edges rather than names: a pair of zone ids nothing
 * in `apps/web` has ever heard of has to behave identically, and one test below exists to make that claim
 * rather than to restate the shipped pack. The shipped pair's weights are pinned against the real pack in
 * `test/boot-content.test.ts`.
 */
describe("bootActiveZones — the zone next door is visible (RNDR-011)", () => {
  /** One authored connection: the schema's `{ toZoneId, position }` item; the position is irrelevant here. */
  function edge(toZoneId: string): Record<string, unknown> {
    return { toZoneId, position: { x: 0, y: 0, z: 10 } };
  }

  /**
   * Three zones joined in a line: courtyard ↔ hallway ↔ gym, each edge written on both sides the way
   * `packages/content`'s validator requires. Pack order puts the hallway first, which is what `@rbr2/content`
   * hands the shell for the shipped pair (ascending file names), so these expectations also pin that a boot
   * zone is not displaced by whichever record came first.
   */
  const LINE = [
    {
      id: "zone.hallway_north_1",
      connections: [edge("zone.north_entrance"), edge("zone.gym")],
    },
    { id: "zone.north_entrance", connections: [edge("zone.hallway_north_1")] },
    { id: "zone.gym", connections: [edge("zone.hallway_north_1")] },
  ];

  it("gives the connected hallway a non-zero weight when the courtyard is the boot zone", () => {
    const zones = bootActiveZones(LINE, "zone.north_entrance");

    // The packet's exit gate, spelled out: from the courtyard, the hallway is not at weight 0.
    const hallway = zones.find((zone) => zone.zoneId === "zone.hallway_north_1");
    expect(hallway?.weight).toBeGreaterThan(0);
    // And the whole list, so a new entry or a reordered one names itself: the player's zone leads, its
    // neighbour rides with it, and the gym — two doors away, not joined to the courtyard — stays at zero.
    // Weight 0 there is the general rule `01_sequence.md` asks `zone-roots` to keep for distant zones.
    expect(zones).toEqual([
      { zoneId: "zone.north_entrance", weight: 1 },
      { zoneId: "zone.hallway_north_1", weight: ADJACENT_ZONE_WEIGHT },
      { zoneId: "zone.gym", weight: 0 },
    ]);
  });

  it("keeps the player's zone the first weight-1 entry, which is what the crowd and patrol read", () => {
    // `crowdBlockForActiveZone`, `patrolBlockForActiveZone` and boot's two overlay labels all ask "which
    // zone is the player in" with `find((zone) => zone.weight === 1)`. Now that a neighbour rides at the
    // same weight, that question is only answerable while the player's zone leads — and the pack lists the
    // hallway first, so a `map` over pack order would have seeded the crowd from the corridor.
    const zones = bootActiveZones(LINE, "zone.north_entrance");

    expect(zones[0]?.zoneId).toBe("zone.north_entrance");
    expect(zones.find((zone) => zone.weight === 1)?.zoneId).toBe("zone.north_entrance");
    // Two zones at 1, in this order: the reader that picks the first one still picks the courtyard. What
    // each of those readers then does with the real pack is pinned in `test/crowd-boot-render.test.ts` and
    // `test/patrol-boot-render.test.ts`.
    expect(zones.filter((zone) => zone.weight === 1).map((zone) => zone.zoneId)).toEqual([
      "zone.north_entrance",
      "zone.hallway_north_1",
    ]);
  });

  it("reads adjacency off the record instead of off a zone name the shell knows", () => {
    // Two ids no file in `apps/web` mentions. If the rule were a courtyard/hallway literal, the boiler room
    // would ride at 0 here and the observation deck would ride at 1.
    const pack = [
      { id: "zone.greenhouse", connections: [edge("zone.boiler_room")] },
      {
        id: "zone.boiler_room",
        connections: [edge("zone.greenhouse"), edge("zone.observation_deck")],
      },
      { id: "zone.observation_deck", connections: [edge("zone.boiler_room")] },
    ];

    expect(bootActiveZones(pack, "zone.greenhouse")).toEqual([
      { zoneId: "zone.greenhouse", weight: 1 },
      { zoneId: "zone.boiler_room", weight: ADJACENT_ZONE_WEIGHT },
      { zoneId: "zone.observation_deck", weight: 0 },
    ]);
  });

  it("obeys a save the same way: the saved zone leads and both its neighbours become visible", () => {
    // Walking into the hallway and coming back is not a different rule. The edges are the pack's, which is
    // why the courtyard and the gym ride at 1 here without anything naming them from the shell.
    expect(bootActiveZones(LINE, "zone.hallway_north_1")).toEqual([
      { zoneId: "zone.hallway_north_1", weight: 1 },
      { zoneId: "zone.north_entrance", weight: ADJACENT_ZONE_WEIGHT },
      { zoneId: "zone.gym", weight: ADJACENT_ZONE_WEIGHT },
    ]);
  });

  it("drops a connection to a zone this pack does not ship", () => {
    // `ZoneRoots.load` has no stub for an id the pack never offered; listing one buys a warning and no
    // pixels, and a phantom entry could outrank the player's zone for the weight-1 readers.
    const zones = bootActiveZones(
      [{ id: "zone.north_entrance", connections: [edge("zone.vanished")] }, { id: "zone.gym" }],
      "zone.north_entrance",
    );

    expect(zones.map((zone) => zone.zoneId)).toEqual(["zone.north_entrance", "zone.gym"]);
    expect(zones[1]?.weight).toBe(0);
  });

  it("refuses a malformed connections block without losing the boot zone", () => {
    // A zone record is a JSON file. None of these may throw, and a neighbour's shape is not grounds to
    // renegotiate the boot zone's own weight.
    const malformed: Record<string, unknown>[] = [
      { id: "zone.north_entrance" },
      { id: "zone.north_entrance", connections: "zone.hallway_north_1" },
      { id: "zone.north_entrance", connections: [] },
      { id: "zone.north_entrance", connections: [null, 7, "zone.hallway_north_1"] },
      { id: "zone.north_entrance", connections: [{}] },
      { id: "zone.north_entrance", connections: [{ toZoneId: 42 }] },
      { id: "zone.north_entrance", connections: [{ toZoneId: "hallway" }] },
      // A self-edge is the same hazard as a duplicate entry: `ZoneRoots` calls a zone listed twice a shell
      // bug and settles it by taking the loudest weight.
      { id: "zone.north_entrance", connections: [edge("zone.north_entrance")] },
    ];

    for (const record of malformed) {
      expect(bootActiveZones([record], "zone.north_entrance")).toEqual([
        { zoneId: "zone.north_entrance", weight: 1 },
      ]);
    }
  });

  it("lists a zone once even when its record states the same neighbour twice", () => {
    const pack = [
      {
        id: "zone.north_entrance",
        connections: [edge("zone.hallway_north_1"), edge("zone.hallway_north_1")],
      },
      { id: "zone.hallway_north_1", connections: [edge("zone.north_entrance")] },
    ];

    expect(bootActiveZones(pack, "zone.north_entrance")).toEqual([
      { zoneId: "zone.north_entrance", weight: 1 },
      { zoneId: "zone.hallway_north_1", weight: ADJACENT_ZONE_WEIGHT },
    ]);
  });

  it("keeps the fallbacks bootActiveZones already owned", () => {
    // No usable zone: the labelled hallway stub, one entry at weight 1 — RNDR-011 adds neighbours only to
    // zones a pack actually shipped. A pack of one lonely zone cannot gain one either.
    expect(bootActiveZones([], undefined)).toEqual([{ zoneId: DEFAULT_BOOT_ZONE_ID, weight: 1 }]);
    expect(bootActiveZones([{ id: "zone.lonely" }], undefined)).toEqual([
      { zoneId: "zone.lonely", weight: 1 },
    ]);
    // With no save and no resolver, the first pack zone still owns the frame — and it still leads, so the
    // courtyard that hangs off it rides behind it rather than in front.
    expect(bootActiveZones(LINE, undefined).map((zone) => zone.zoneId)).toEqual([
      "zone.hallway_north_1",
      "zone.north_entrance",
      "zone.gym",
    ]);
  });

  it("answers nothing for a zone the pack does not carry", () => {
    // The helper is exported for its own contract: an unknown id, or no id at all, is no neighbours.
    expect(adjacentZoneIdsOf(LINE, "zone.nowhere")).toEqual([]);
    expect(adjacentZoneIdsOf(LINE, undefined)).toEqual([]);
    expect(adjacentZoneIdsOf(LINE, "zone.north_entrance")).toEqual(["zone.hallway_north_1"]);
  });
});

describe("playerCameraFraming", () => {
  it("contributes the player's position as the target", () => {
    expect(playerCameraFraming(playerAt(12.5, 0.9, -7.25)).target).toEqual({
      x: 12.5,
      y: 0.9,
      z: -7.25,
    });
  });

  it("does not hand the render package the player's own vector", () => {
    // The frame travels into the render package, which stores it and lerps toward it. A borrowed object would
    // let the rig's follow spring write through into the player's position — sim state, which render may not
    // touch (D-732).
    const player = playerAt(0, 0, 0);
    expect(playerCameraFraming(player).target).not.toBe(player.position);
  });

  it("varies the framing with the preset instead of sending one literal every frame", () => {
    // The retired `DEFAULT_CHASE_CAMERA` was `{ distance: 6, yaw: 0, pitch: -0.25, fieldOfViewDeg: 60 }` for
    // every framing, so the tell that a shell has stopped owning camera numbers is that its frame actually
    // changes with the preset. Asserted as an ordering rather than against the package's table: the ordering
    // (nearest to widest) is the shell's responsibility — that it passes the choice through rather than over
    // it — and the absolute numbers are pinned in `packages/render-three`, beside the table they come from.
    const player = playerAt(0, 0, 0);
    const presetOrder = ["close", "over_shoulder", "classic", "wide"] as const;
    const framings = presetOrder.map((presetId) => playerCameraFraming(player, presetId));
    for (const [index, frame] of framings.entries()) {
      expect(frame.presetId).toBe(presetOrder[index]);
    }
    const distances = framings.map((frame) => frame.distance);
    expect(distances).toEqual([...distances].sort((a, b) => a - b));
    expect(new Set(distances).size).toBe(distances.length);
    expect(new Set(framings.map((frame) => frame.fieldOfViewDeg)).size).toBe(framings.length);
    expect(new Set(framings.map((frame) => frame.pitch)).size).toBe(framings.length);
  });

  it("defaults to the shipped framing when boot resolved nothing", () => {
    const player = playerAt(1, 2, 3);
    expect(playerCameraFraming(player).presetId).toBe("over_shoulder");
    expect(playerCameraFraming(player)).toEqual(playerCameraFraming(player, "over_shoulder"));
  });

  it("sends a yaw whose inertness comes from the rig's framing claim, not from the value", () => {
    // `CameraState` requires a yaw, so the per-frame state cannot simply omit one. What makes it harmless is
    // that `boot.ts` always hands the rig an initial framing first, which moves the resolved mode to one where
    // a later `setCameraState` reads only the target — asserted on the adapter below. What this pins is that
    // the frame never smuggles a per-preset yaw, which would fight the player's own orbit.
    const yaws = (["close", "classic", "over_shoulder", "wide"] as const).map(
      (presetId) => playerCameraFraming(playerAt(0, 0, 0), presetId).yaw,
    );
    expect(new Set(yaws).size).toBe(1);
    const [yaw = Number.NaN] = yaws;
    expect(Number.isFinite(yaw)).toBe(true);
    expect(Math.abs(yaw)).toBeLessThanOrEqual(Math.PI);
  });

  it("keeps the rig in boot's framing when the pump sends the preset the rig came up in", () => {
    // The coupling that makes `?cam=wide` survive frame one. `boot.ts` starts the pump with the preset it
    // resolved, so the per-frame state carries the same label the rig was constructed with, and the rig takes
    // only the target off it. The retired literal broke exactly this by always sending the shipped framing's
    // numbers, which is what made orbit input feel dead.
    const adapter = createRendererAdapter(capability, loaders, {
      initialCameraFraming: { presetId: "wide" },
    });
    const before = cameraOf(adapter).state.distance;
    adapter.setCameraState(playerCameraFraming(playerAt(4, 0, -2), "wide"));
    const state = cameraOf(adapter).state;
    expect(state.distance).toBe(before);
    expect(state.target).toEqual({ x: 4, y: 0, z: -2 });
  });

  it("moves the rig when the pump is built with a different preset — the hazard boot threads around", () => {
    // Stated as behaviour rather than wished away: the per-frame state carries a `presetId`, and in `shell`
    // mode the rig honours a changed label as a framing claim. A pump started with a preset other than the
    // rig's therefore re-frames the camera on frame one — the class of bug the retired shell literal lived
    // in, and the reason `boot.ts` passes the resolved preset into `startFrameLoop`. It gets a test because
    // nothing in the types stops a future caller from passing the wrong one.
    const adapter = createRendererAdapter(capability, loaders, {
      initialCameraFraming: { presetId: "wide" },
    });
    const before = cameraOf(adapter).state.distance;
    adapter.setCameraState(playerCameraFraming(playerAt(4, 0, -2), "over_shoulder"));
    const shipped = createRendererAdapter(capability, loaders, {
      initialCameraFraming: { presetId: "over_shoulder" },
    });
    expect(cameraOf(adapter).state.distance).toBe(cameraOf(shipped).state.distance);
    expect(cameraOf(adapter).state.distance).not.toBe(before);
  });
});

describe("createRendererAdapter", () => {
  it("comes up with the package's own default framing when boot has no opinion", () => {
    // A bare adapter is what a test, or a shell that never chose a framing, gets. Which numbers that default
    // is belongs to `packages/render-three` and is pinned there; what this seam owns is that the shell put no
    // preset label on it — the label is a framing claim, and a shell that never chose one must not make one.
    const state = cameraOf(createRendererAdapter(capability, loaders)).state;
    expect(state.presetId).toBeUndefined();
    expect(state.distance).toBeGreaterThan(0);
    expect(state.fieldOfViewDeg).toBeGreaterThan(0);
  });

  it("resolves to `renderer` until something claims framing, and to `shell` once boot has", () => {
    // `"auto"` is not a fourth behaviour: it is the frame driving framing (`renderer`, the pre-RNDR-004
    // contract every older caller depends on) until a command or a boot-time framing claims it, and the rig
    // taking only targets from then on. The second half is why `boot.ts` always passes a resolved framing —
    // `?cam=` and the save are not cosmetic, they are what makes frame one honour the choice.
    expect(cameraOf(createRendererAdapter(capability, loaders)).authority).toBe("renderer");
    expect(
      cameraOf(
        createRendererAdapter(capability, loaders, {
          initialCameraFraming: { presetId: "over_shoulder" },
        }),
      ).authority,
    ).toBe("shell");
  });

  it("forwards the initial framing boot resolved, override and all", () => {
    // The `?cam=close:9` shape: the distance is the flag's, and everything the flag did not name stays the
    // preset's — otherwise `close` at 9 m would be a different camera rather than the same one further out.
    const overridden = cameraOf(
      createRendererAdapter(capability, loaders, {
        initialCameraFraming: { presetId: "close", distance: 9 },
      }),
    ).state;
    const presetOnly = cameraOf(
      createRendererAdapter(capability, loaders, { initialCameraFraming: { presetId: "close" } }),
    ).state;
    expect(overridden.presetId).toBe("close");
    expect(overridden.distance).toBe(9);
    expect(overridden.fieldOfViewDeg).toBe(presetOnly.fieldOfViewDeg);
    expect(presetOnly.distance).not.toBe(9);
  });

  it("forwards a framing authority the shell declares", () => {
    // `"auto"` is the package default and resolves per the test above; these are the modes a shell can pin.
    // `"none"` is worth naming because it is the one a frame cannot disturb at all — the mode to reach for if
    // the frame pump ever became the bug rather than the input.
    for (const cameraAuthority of ["shell", "renderer", "none"] as const) {
      expect(
        cameraOf(createRendererAdapter(capability, loaders, { cameraAuthority })).authority,
      ).toBe(cameraAuthority);
    }
  });

  it("forwards the easing step length without changing the framing", () => {
    const stepped = cameraOf(createRendererAdapter(capability, loaders, { cameraStepMs: 33 })).state;
    const bare = cameraOf(createRendererAdapter(capability, loaders)).state;
    expect(stepped.distance).toBe(bare.distance);
    expect(stepped.presetId).toBeUndefined();
  });

  it("omits the options boot did not supply instead of inventing them", () => {
    // `{ cameraAuthority: undefined }` would hand the package a value its own default has to interpret. The
    // shell's job here is to stay out of the way so the default stays visibly the package's.
    const snapshot = cameraOf(createRendererAdapter(capability, loaders, { warn: () => {} }));
    expect(snapshot.authority).toBe("renderer");
    expect(snapshot.state.presetId).toBeUndefined();
  });

  it("keeps the backend-loader injection this file exists for", () => {
    // Pre-existing behaviour the camera options must not disturb: the vitest projects run in `node`, where
    // `DEFAULT_BACKEND_LOADERS` cannot produce a context.
    const adapter = createRendererAdapter(capability, loaders);
    expect(adapter.backend).toBe("webgl2");
    expect(adapter.qualityTier).toBe("high");
  });

  it("accepts a zone prop stub builder alongside the camera options and reports its totals", () => {
    // WRLD-004: boot hands this seam two things at once — the builder that draws the zones, and the source the
    // stats line reads. A forward that drops the second leaves the overlay reporting an empty geometry table for
    // a scene that is visibly full, so the pair is asserted through the adapter rather than on the options bag.
    const source = zonePropSourceFromRecords([
      propRecord("prop.wall.north_01", "zone.hallway_north_1"),
      propRecord("prop.locker.north_01", "zone.north_entrance"),
    ]);
    const adapter = createRendererAdapter(capability, loaders, {
      zonePropStubBuilder: source,
      initialCameraFraming: { presetId: "wide" },
    });
    expect(adapter.backend).toBe("webgl2");
    expect(cameraOf(adapter).state.presetId).toBe("wide");
    // Nothing has streamed in yet, so the adapter has asked the builder for no zone and reports an empty table.
    expect(propGeometryOf(adapter).props).toBe(0);
    // Building a zone through the builder boot holds is what the adapter reports afterwards — the same object,
    // not a copy made at construction.
    expect(source("zone.north_entrance")).not.toBeNull();
    expect(propGeometryOf(adapter).props).toBe(1);
  });
});

/**
 * WRLD-004 — the shell's half of "the zones draw themselves".
 *
 * Three helpers, one per decision: `zonePropSourceFromRecords` (the render-side builder fed by the validated
 * pack), `hallwayFallbackStub` (the labelled fallback, reachable only from the no-content boot path), and
 * `planPropEntities`' split, which is what stops a content-covered zone from receiving both its zone geometry and
 * a global grey box.
 */

/** A record shaped like `packages/content/json/props/*.json` after validation. */
function propRecord(id: string, zoneId: string): Record<string, unknown> {
  return {
    id,
    zoneId,
    kind: "generic",
    semanticTag: "wall",
    position: { x: 0, y: 0, z: -6 },
    bounds: { min: { x: -1, y: 0, z: -6.1 }, max: { x: 1, y: 3, z: -5.9 } },
  };
}

/** The prop-geometry totals the dev overlay reads — off the adapter, not off a second builder. */
function propGeometryOf(adapter: unknown): { readonly zones: number; readonly props: number } {
  return (
    adapter as unknown as {
      stats: { propGeometry: { readonly zones: number; readonly props: number } };
    }
  ).stats.propGeometry;
}

describe("zonePropSourceFromRecords", () => {
  it("is a callable builder that names the zones it holds records for", () => {
    const source = zonePropSourceFromRecords([
      propRecord("prop.wall.north_01", "zone.hallway_north_1"),
      propRecord("prop.door.north_entrance_main", "zone.north_entrance"),
    ]);
    expect(typeof source).toBe("function");
    // The set boot plans against: it is built from the records, so it is known before a single zone streams.
    expect([...source.source.propZoneIds].sort()).toEqual([
      "zone.hallway_north_1",
      "zone.north_entrance",
    ]);
    expect(source("zone.hallway_north_1")).not.toBeNull();
    expect(source("zone.hallway.main")).toBeNull();
  });

  it("routes the render package's warnings to the sink boot supplies", () => {
    // A zone whose records are all unusable warns rather than inventing geometry. The shell owns where that
    // report goes — the dev overlay and console boot wired, not a console.error the package chose alone.
    const warnings: string[] = [];
    const source = zonePropSourceFromRecords(
      [{ id: "prop.wall.no_bounds", zoneId: "zone.hallway_north_1" }],
      { warn: (message) => warnings.push(message) },
    );
    expect(source("zone.hallway_north_1")).toBeNull();
    expect(warnings.join("\n")).toContain("zone.hallway_north_1");
  });
});

describe("hallwayFallbackStub", () => {
  it("answers for the hallway zone and for nothing else", () => {
    // D8: the blockout stays available as the labelled fallback for a pack with no usable zone. What it must not
    // do is grow into a default for zones it has never heard of — that is the silent fallback D-723 killed.
    const stub = hallwayFallbackStub("zone.hallway.main");
    expect(stub).not.toBeNull();
    expect(stub?.root.children.length).toBeGreaterThan(0);
    expect(hallwayFallbackStub("zone.north_entrance")).toBeNull();
    expect(hallwayFallbackStub("zone.hallway_north_1")).toBeNull();
  });
});

describe("planPropEntities — the WRLD-004 zone split", () => {
  const records = [
    propRecord("prop.wall.north_01", "zone.hallway_north_1"),
    propRecord("prop.door.north_entrance_main", "zone.north_entrance"),
    propRecord("prop.bench.uncovered_park", "zone.park_lot"),
  ];

  it("leaves every record in the global list when no zone is content-covered", () => {
    // The fallback boot, and any adapter built without a builder: the pre-WRLD-004 behaviour, unchanged.
    const plan = planPropEntities(records);
    expect(plan.entities.map((entity) => entity.entityId)).toEqual([
      "prop.wall.north_01",
      "prop.door.north_entrance_main",
      "prop.bench.uncovered_park",
    ]);
    expect(plan.zoneOwned).toEqual([]);
    expect(plan.unusable).toEqual([]);
  });

  it("moves a content-covered zone's props out of the global list and into the zone path", () => {
    const plan = planPropEntities(records, new Set(["zone.hallway_north_1", "zone.north_entrance"]));
    expect(plan.entities.map((entity) => entity.entityId)).toEqual(["prop.bench.uncovered_park"]);
    // Kept as planned entities rather than id strings so the count that reaches the overlay is the same object
    // that would have been sent to the renderer — boot adds the two lengths and reports the sum.
    expect(plan.zoneOwned.map((entity) => entity.entityId)).toEqual([
      "prop.wall.north_01",
      "prop.door.north_entrance_main",
    ]);
    // The double-draw D7 exists to prevent: a prop is drawn by exactly one of the two paths.
    const globalIds = plan.entities.map((entity) => entity.entityId);
    expect(plan.zoneOwned.filter((entity) => globalIds.includes(entity.entityId))).toEqual([]);
    // And neither half may drop a record: the totals have to add up to the records handed in.
    expect(plan.entities.length + plan.zoneOwned.length + plan.unusable.length).toBe(records.length);
  });

  it("keeps a record that names no zone on the global path", () => {
    // Refused upstream by `content:validate`, reachable by a caller that bypasses it. No zone means no zone can
    // own the record, so it keeps today's box rather than silently becoming nobody's prop.
    const orphan = { ...propRecord("prop.bench.no_zone", "zone.gone"), zoneId: "" };
    const plan = planPropEntities([orphan], new Set(["zone.hallway_north_1"]));
    expect(plan.entities.map((entity) => entity.entityId)).toEqual(["prop.bench.no_zone"]);
    expect(plan.zoneOwned).toEqual([]);
    expect(plan.unusable).toEqual([]);
  });

  it("reports a record it cannot build instead of drawing it twice or dropping it", () => {
    // No usable `bounds` is decided before the split: the record reaches neither path, so the boot line's
    // `props placed` stays `records − unusable` and the unplaced id is the only evidence it existed.
    const broken = { id: "prop.locker.no_bounds", zoneId: "zone.hallway_north_1", kind: "generic" };
    const plan = planPropEntities([broken], new Set(["zone.hallway_north_1"]));
    expect(plan.entities).toEqual([]);
    expect(plan.zoneOwned).toEqual([]);
    expect(plan.unusable).toEqual(["prop.locker.no_bounds"]);
  });
});

/**
 * The RNDR-005 read side, seen the way `boot.ts`'s overlay sees it: through a structural cast. The rule at the
 * top of this file still holds — no `@rbr2/render-three` types here — so the report's fields are restated
 * rather than named, and what the cases assert is what the shell is responsible for: that the options it sets
 * are the options the renderer answers with.
 */
interface CharacterVisualView {
  readonly placement: string;
  readonly source: boolean;
  readonly instances: number;
  readonly rigInstanceCount: number;
  readonly anchor: { readonly x: number; readonly y: number; readonly z: number } | null;
  readonly fallbacks: readonly {
    readonly entityId: string | null;
    readonly assetId: string;
    readonly reason: string;
    readonly detail: string;
  }[];
}

function characterVisualsOf(adapter: unknown): CharacterVisualView {
  return (adapter as unknown as { characterVisualReport(): CharacterVisualView }).characterVisualReport();
}

describe("character visuals at the renderer seam (RNDR-005)", () => {
  it("puts the game's characters on the camera rig without being asked", () => {
    // R5-4: D-735 is a rule about the game's characters, and this function is the only place in the repository
    // allowed to set the placement. The renderer's own default stays `"world"` (asserted in the render
    // package), so the shell asking is the only thing that puts a character on the rig.
    const visuals = characterVisualsOf(createRendererAdapter(capability, loaders));

    expect(visuals.placement).toBe("camera-rig");
    // The game always has an asset source — either the caller's or the served tree — so the renderer never
    // classifies a character as `no-source` on the shipped path.
    expect(visuals.source).toBe(true);
    expect(visuals.rigInstanceCount).toBe(0);
    expect(visuals.anchor).not.toBeNull();
  });

  it("forwards a caller-supplied asset source: its answer is the one the report names", async () => {
    // The forwarding assertion that needs no network. This source answers `null`, which the renderer
    // classifies `missing`; the default source would have answered a failed fetch, which classifies `load`.
    // So the reason names whose source the renderer is holding, not merely that some source arrived.
    const adapter = createRendererAdapter(capability, loaders, {
      characterAssetSource: { fetchCharacter: async () => null },
    });
    adapter.createOrUpdateEntity({
      entityId: "entity.npc_roger_a",
      primitive: { kind: "mesh", meshId: "char.roger" },
      transform: playerAt(0, 0, 0),
    });
    await new Promise((resolve) => setTimeout(resolve, 0));

    const visuals = characterVisualsOf(adapter);
    expect(visuals.placement).toBe("camera-rig");
    expect(visuals.fallbacks).toHaveLength(1);
    expect(visuals.fallbacks[0]).toMatchObject({
      entityId: "entity.npc_roger_a",
      assetId: "char.roger",
      reason: "missing",
    });
    // The instance never reached the rig, and the character still draws as its box — the degradation is
    // visible, which is what makes the report worth reading.
    expect(visuals.rigInstanceCount).toBe(0);
  });

  it("asks the served asset tree for characters when the caller supplies nothing", async () => {
    // D-736: the game's characters come from the committed tree `pnpm assets:sync` lays at
    // `/assets/characters`. Asserted as the url one asset asks for — the layout is the source's own contract,
    // and a second constant here could only agree with itself.
    const urls: string[] = [];
    const fetchImpl = async (input: RequestInfo | URL): Promise<Response> => {
      urls.push(String(input));
      return new Response("{}", { status: 404, statusText: "not laid" });
    };
    const source = defaultCharacterAssetSource({ fetchImpl });

    // The served layout, read off the url one asset actually asks for: the body glb under the committed
    // CHRP-003 tree. A 404 is "no bytes served" — the source answers `null`, which is what the renderer turns
    // into a `missing` fallback rather than a throw. What this pins is that the game's default source points
    // at `/assets/characters`, which is where `pnpm assets:sync` lays the committed tree.
    await expect(source.fetchCharacter("char.roger")).resolves.toBeNull();
    expect(urls).toEqual(["/assets/characters/roger/roger_body_base.glb"]);
  });
});

/**
 * PLY-005 — the pack decides who is on screen and where.
 *
 * These readers are the whole of the shell's character knowledge, so the assertions here are the falsifiers
 * PAL-5 named: the player's asset id is *found* by a flag rather than written down, an NPC's asset id is its
 * own record's id, and an NPC's position is the record's numbers with nothing added. `char.roger` appears below
 * as fixture data only — every test would still pass if Content renamed him or swapped which record carries
 * `playerCharacter`, which is precisely what no pre-PLY-005 test could say.
 */
describe("character binding from content records (PLY-005)", () => {
  /** The pack's player, as a record: a `char.*` id and the flag, nothing else. */
  const PLAYER_RECORD = { id: "char.roger", displayName: "Roger Alvarez", playerCharacter: true };
  /** A cast record with no `placement` — a face in the pack, not someone standing in the hall. */
  const CAST_RECORD = { id: "char.bullies_1", displayName: "Bully 1" };
  /** A placed NPC: its own asset id, a ground point, and a yaw. */
  const PLACED_RECORD = {
    id: "char.generic_hall_monitor",
    displayName: "Hall Monitor",
    placement: {
      zoneId: "zone.hallway_north_1",
      position: { x: 1.25, y: 0, z: 22.5 },
      yawRadians: -1.5708,
    },
  };
  const PACK = [CAST_RECORD, PLAYER_RECORD, PLACED_RECORD];

  describe("playerCharacterAssetId", () => {
    it("finds the player by the flag rather than by a name", () => {
      expect(playerCharacterAssetId(PACK)).toBe("char.roger");
    });

    it("follows the flag when the pack moves it", () => {
      // Acceptance test 4, with no browser and no server: the same reader, `playerCharacter` on another id.
      // A different asset answer is the only possible answer, because nothing here is keyed on which id the
      // pack chose to mark.
      const moved = [
        { ...PLAYER_RECORD, playerCharacter: false },
        { ...PLACED_RECORD, playerCharacter: true },
      ];
      expect(playerCharacterAssetId(moved)).toBe("char.generic_hall_monitor");
    });

    it("answers null when nothing claims the player", () => {
      // D-735: null is the capsule path, and it is reached by no record, never by a guess at one.
      expect(playerCharacterAssetId([CAST_RECORD, PLACED_RECORD])).toBeNull();
      expect(playerCharacterAssetId([])).toBeNull();
      expect(playerCharacterAssetId(undefined)).toBeNull();
    });

    it("skips a claim from outside the char. namespace", () => {
      // The renderer's character predicate keys on the `char.` prefix (`entity-visuals.ts`'s
      // `characterAssetIdOf`), so a mesh id from anywhere else can never load an asset. A record that is not a
      // character cannot be worn, and the next claimant is the answer.
      const claimed = [{ id: "prop.locker", playerCharacter: true }, PLAYER_RECORD];
      expect(playerCharacterAssetId(claimed)).toBe("char.roger");
    });
  });

  describe("characterFeetY and playerCharacterRenderEntity", () => {
    it("drops the physics body's centre to the ground point the assets are authored from", () => {
      // `PLAYER_CAPSULE` is radius 0.35 / halfHeight 0.6, so Rapier's centre rides 0.95 above the floor and a
      // `tools/charpipe` asset's lowest vertex is 0 — the two conventions this exists to reconcile (P5-3).
      expect(characterFeetY(0.95)).toBeCloseTo(0, 6);
      expect(characterFeetY(3.45)).toBeCloseTo(2.5, 6);
    });

    it("keeps the player's entity id and changes only what the body is drawn as", () => {
      const body = playerAt(2, 0.95, -4);
      const entity = playerCharacterRenderEntity("entity.roger", "char.roger", body);

      // The same subject the physics body, the camera framing and `e2e/smoke.spec.ts` all read — RNDR-005
      // R5-4's split, where the renderer's character predicate looks at the descriptor and never at the id.
      expect(entity.entityId).toBe("entity.roger");
      expect(entity.primitive).toEqual({ kind: "mesh", meshId: "char.roger" });
      expect(entity.transform.position).toEqual({ x: 2, y: 0, z: -4 });
      // The body's orientation, unchanged: a yaw is a yaw, and no offset is invented here.
      expect(entity.transform.rotation).toEqual(body.rotation);
      expect(entity.debugLabel).toBe("entity.roger");
    });

    it("leaves the body's own transform untouched", () => {
      // The frame hands the raw body transform both to `playerCameraFraming` and to this function; a visual
      // that mutated its input would move the lens by 0.95 m (acceptance test 9).
      const body = playerAt(0, 0.95, 12);
      const before = structuredClone(body);
      playerCharacterRenderEntity("entity.roger", "char.roger", body);
      expect(body).toEqual(before);
    });
  });

  describe("placedCharacterEntities", () => {
    it("places exactly the records that say where they stand", () => {
      // The player is not one of them — its entity is the simulation's subject and comes from the loop in
      // `boot.ts` every frame — and a cast record with no block places nothing.
      const entities = placedCharacterEntities(PACK);
      expect(entities.map((entity) => entity.entityId)).toEqual(["char.generic_hall_monitor"]);
    });

    it("draws each NPC as its own record's asset, never as the player's", () => {
      const entities = placedCharacterEntities(PACK);
      expect(entities[0]?.primitive).toEqual({ kind: "mesh", meshId: "char.generic_hall_monitor" });
      // PAL-5's named falsifier, stated as the output this function cannot produce: one asset id per record,
      // read from the record — a second character can be pointed at nothing but its own bytes.
      const meshIds = placedCharacterEntities([PLAYER_RECORD, PLACED_RECORD]).map((entity) =>
        entity.primitive.kind === "mesh" ? entity.primitive.meshId : null,
      );
      expect(meshIds).toEqual(["char.generic_hall_monitor"]);
    });

    it("sends the record's ground point unchanged", () => {
      const [entity] = placedCharacterEntities([PLACED_RECORD]);
      // No body height, no load-time measurement, no halfHeight: the feet convention is the asset's already.
      expect(entity?.transform.position).toEqual({ x: 1.25, y: 0, z: 22.5 });
    });

    it("turns the record's yaw into a rotation about +Y with no offset", () => {
      const [entity] = placedCharacterEntities([PLACED_RECORD]);
      const yaw = -1.5708;
      expect(entity?.transform.rotation.x).toBeCloseTo(0, 9);
      expect(entity?.transform.rotation.z).toBeCloseTo(0, 9);
      expect(entity?.transform.rotation.y).toBeCloseTo(Math.sin(yaw / 2), 9);
      expect(entity?.transform.rotation.w).toBeCloseTo(Math.cos(yaw / 2), 9);
      // A unit quaternion, because `Transform.rotation` is consumed as one.
      const q = entity?.transform.rotation ?? { x: 0, y: 0, z: 0, w: 0 };
      expect(Math.hypot(q.x, q.y, q.z, q.w)).toBeCloseTo(1, 9);
    });

    it("labels the entity with the record's display name", () => {
      // The overlay and `?debuglabels=1` read this, and a content id is the worse label for a person.
      const [entity] = placedCharacterEntities([PLACED_RECORD]);
      expect(entity?.debugLabel).toBe("Hall Monitor");
      const unnamed = placedCharacterEntities([{ id: "char.silent", placement: PLACED_RECORD.placement }]);
      expect(unnamed[0]?.debugLabel).toBe("char.silent");
    });

    it("places nothing for a block that is not shaped like the schema's", () => {
      // `tools/content-validate`'s schema pass is what refuses these; the reader's duty is to invent no
      // position a record never stated — partial coordinates, a string yaw, a missing zone, a non-object.
      const malformed = [
        { id: "char.a", placement: { zoneId: "zone.x", position: { x: 1 }, yawRadians: 0 } },
        { id: "char.b", placement: { position: { x: 1, y: 0, z: 2 }, yawRadians: "0" } },
        { id: "char.c", placement: { position: { x: 1, y: 0, z: 2 } } },
        { id: "char.d", placement: { zoneId: "zone.x", position: { x: 1, y: 0, z: 2 } } },
        { id: "char.e", placement: "in the corner" },
        { id: "char.f" },
      ];
      expect(placedCharacterEntities(malformed)).toEqual([]);
    });

    it("ignores a player claim even when that record is also placed", () => {
      // The one case where a record carries both: the flag wins, because the subject cannot have two entities.
      const both = { ...PLACED_RECORD, playerCharacter: true };
      expect(placedCharacterEntities([both])).toEqual([]);
      expect(playerCharacterAssetId([both])).toBe("char.generic_hall_monitor");
    });
  });
});

/**
 * AUTH-001 — the four reads that hold D-747's split at the seam.
 *
 * The zone record owns the route, the speed, the wait and which authority walks it; game-core's route system
 * owns the walking; these four functions are the whole of what `apps/web` is allowed to know about it. So every
 * test here is a question about *reading*, never about moving: does the shell carry the record's own numbers,
 * and when a record states nothing usable, does it invent nobody?
 *
 * The refusal cases matter more than the happy path. `tools/content-validate` is what rejects a malformed block
 * (D-724), but the shell runs on records as they arrive on disk, and the alternative to a `null` here is a
 * fabricated default — a speed the record never stated, an entity id no character file declares (D-731), or the
 * player patrolling twice.
 */
describe("authority patrol reads (AUTH-001)", () => {
  /** The shipped shapes restated as a fabricated record: a 12 m leg at 1.2 m/s with a 4 s wait. */
  const PATROL_ZONE: Record<string, unknown> = {
    id: "zone.hallway_north_1",
    patrol: {
      authorityCharacterId: "char.generic_hall_monitor",
      waypoints: [
        { x: 1.25, y: 0, z: 14 },
        { x: 1.25, y: 0, z: 26 },
      ],
      speedMps: 1.2,
      waitSeconds: 4,
    },
  };

  const MONITOR_RECORD: Record<string, unknown> = {
    id: "char.generic_hall_monitor",
    displayName: "Hall Monitor",
  };

  /** An `ActiveZone` as `bootActiveZones` makes one — `weight: 1` is its mark for "the player is standing in". */
  function activeZone(zoneId: ActiveZone["zoneId"], weight: number): ActiveZone {
    return { zoneId, weight };
  }

  /** A snapshot from the real system rather than a hand-built one, which could drift from the contract. */
  function patrolSnapshotAt(secondsWalked: number): PatrolRouteSnapshot {
    const patrol = createPatrolRouteSystem({
      entityId: "char.generic_hall_monitor",
      waypoints: [
        { x: 1.25, y: 0, z: 14 },
        { x: 1.25, y: 0, z: 26 },
      ],
      speedMps: 1.2,
    });
    patrol.tick(secondsWalked);
    return patrol.snapshot();
  }

  describe("patrolBlockOf", () => {
    it("carries the record's own numbers, in the record's own order", () => {
      const block = patrolBlockOf(PATROL_ZONE);
      expect(block?.authorityCharacterId).toBe("char.generic_hall_monitor");
      expect(block?.speedMps).toBe(1.2);
      expect(block?.waitSeconds).toBe(4);
      // Point for point, in order: no re-ordering, no closing the loop by repeating the first point the record
      // never repeated, no midpoint between two points the record never named.
      expect(block?.waypoints).toEqual([
        { x: 1.25, y: 0, z: 14 },
        { x: 1.25, y: 0, z: 26 },
      ]);
    });

    it("leaves a wait the record never states as null, not as a default", () => {
      // `waitSeconds` is optional in `zone.schema.json`, and "turn around on arrival" is `route.ts`'s reading, so
      // the default belongs to game-core. Restating it here would put a shell number in front of a system rule.
      const unstated = { ...PATROL_ZONE, patrol: { ...(PATROL_ZONE.patrol as object), waitSeconds: null } };
      expect(patrolBlockOf(unstated)?.waitSeconds).toBeNull();
      expect(patrolBlockOf(PATROL_ZONE)?.waitSeconds).toBe(4);
    });

    it("keeps a one-point leg rather than inventing a second waypoint", () => {
      // Fewer than two usable points is inertness, and inertness is the system's `live` flag. This reader's duty
      // is to hand over what the record stated; padding the leg to two points would move a patrol.
      const onePoint = {
        ...PATROL_ZONE,
        patrol: { ...(PATROL_ZONE.patrol as object), waypoints: [{ x: 1, y: 0, z: 3 }] },
      };
      expect(patrolBlockOf(onePoint)?.waypoints).toEqual([{ x: 1, y: 0, z: 3 }]);
    });

    it("drops a malformed waypoint instead of clamping it into the route", () => {
      // The crowd's `usableRoute` rule applied to content read off disk: dropping can shorten a leg, clamping
      // would move a point to somewhere the record never stated.
      const ragged = {
        ...PATROL_ZONE,
        patrol: {
          ...(PATROL_ZONE.patrol as object),
          waypoints: [
            { x: 1.25, y: 0, z: 14 },
            { x: Number.NaN, y: 0, z: 20 },
            "in the corner",
            null,
            { x: 1.25, y: 0, z: 26 },
          ],
        },
      };
      expect(patrolBlockOf(ragged)?.waypoints).toEqual([
        { x: 1.25, y: 0, z: 14 },
        { x: 1.25, y: 0, z: 26 },
      ]);
    });

    it("reads nobody from a block that cannot describe a walk", () => {
      // One null per case: an absent block (the common zone), an authority that is not a `char.*` record
      // (D-731), a speed no clock could keep, a negative wait, a `waypoints` that is not a list, and a block
      // that is not an object. Each is a content fault `content:validate` refuses; the shell's half of D-724 is
      // to be incapable of inventing the walk anyway.
      const refusals: Record<string, unknown>[] = [
        { id: "zone.quiet" },
        {
          id: "zone.naughty",
          patrol: { ...(PATROL_ZONE.patrol as object), authorityCharacterId: "npc.hall_monitor" },
        },
        { id: "zone.stopped", patrol: { ...(PATROL_ZONE.patrol as object), speedMps: 0 } },
        { id: "zone.backwards", patrol: { ...(PATROL_ZONE.patrol as object), speedMps: -1.2 } },
        { id: "zone.nan", patrol: { ...(PATROL_ZONE.patrol as object), speedMps: Number.NaN } },
        { id: "zone.past", patrol: { ...(PATROL_ZONE.patrol as object), waitSeconds: -4 } },
        { id: "zone.shape", patrol: { ...(PATROL_ZONE.patrol as object), waypoints: { x: 1, y: 0, z: 2 } } },
        { id: "zone.word", patrol: "up the hall and back" },
      ];
      for (const record of refusals) {
        expect([record.id, patrolBlockOf(record)]).toEqual([record.id, null]);
      }
      expect(patrolBlockOf(undefined)).toBeNull();
    });
  });

  describe("patrolBlockForActiveZone", () => {
    it("takes the block of the zone the player is standing in", () => {
      const found = patrolBlockForActiveZone(
        [activeZone("zone.cafeteria", 0), activeZone("zone.hallway_north_1", 1)],
        [{ id: "zone.cafeteria", patrol: { ...(PATROL_ZONE.patrol as object), speedMps: 9 } }, PATROL_ZONE],
      );
      // The weight-1 zone wins even though another active zone authored a block: the ride-along zones at weight
      // 0 are deliberately unpopulated, the same reading `crowdBlockForActiveZone` makes.
      expect(found?.zoneId).toBe("zone.hallway_north_1");
      expect(found?.block.speedMps).toBe(1.2);
    });

    it("answers null when the active zone populates no block", () => {
      expect(
        patrolBlockForActiveZone(
          [activeZone("zone.hallway_north_1", 1)],
          [{ id: "zone.hallway_north_1", displayName: "North Hall" }],
        ),
      ).toBeNull();
    });

    it("takes the only active zone when none carries a weight", () => {
      // `bootActiveZones` leaves every weight at 0 in edge cases; `bootCrowd` falls back to the first active zone
      // rather than booting no crowd, and a zone is one patrol or zero, so a wrong pick cannot populate two.
      const found = patrolBlockForActiveZone([activeZone("zone.hallway_north_1", 0)], [PATROL_ZONE]);
      expect(found?.zoneId).toBe("zone.hallway_north_1");
    });

    it("answers null when there is no active zone at all", () => {
      expect(patrolBlockForActiveZone([], [PATROL_ZONE])).toBeNull();
    });
  });

  describe("patrolAuthorityFor", () => {
    it("resolves the record the block names, and wears its asset", () => {
      // A lookup, not a tag search (unlike `crowdAssetIdFor`): the block already named the authority, and D-734
      // makes the record's id the entity id, so `assetId` is that id rather than an art asset's.
      expect(patrolAuthorityFor([MONITOR_RECORD], "char.generic_hall_monitor")).toEqual({
        assetId: "char.generic_hall_monitor",
        debugLabel: "Hall Monitor",
      });
    });

    it("labels an unnamed record with its own id", () => {
      expect(patrolAuthorityFor([{ id: "char.silent" }], "char.silent")?.debugLabel).toBe("char.silent");
    });

    it("refuses an id the pack does not carry, and a missing pack", () => {
      // The block describes nobody, so `boot.ts` leaves the walk unmade and says so on its boot line rather than
      // drawing an asset no character file declares.
      expect(patrolAuthorityFor([MONITOR_RECORD], "char.vice_principal")).toBeNull();
      expect(patrolAuthorityFor([], "char.generic_hall_monitor")).toBeNull();
      expect(patrolAuthorityFor(undefined, "char.generic_hall_monitor")).toBeNull();
    });

    it("refuses the player, because one subject gets one entity", () => {
      // The `placedCharacterEntities` rule restated: the player is drawn under `PLAYER_ENTITY_ID`, so patrolling
      // the same record under its own id would put Roger on screen twice.
      const roger = { id: "char.roger", displayName: "Roger Alvarez", playerCharacter: true };
      expect(patrolAuthorityFor([roger], "char.roger")).toBeNull();
    });
  });

  describe("patrolCharacterRenderEntity", () => {
    it("describes one entity under the record's id, at the snapshot's ground point", () => {
      const snapshot = patrolSnapshotAt(2);
      const entity = patrolCharacterRenderEntity(snapshot, {
        assetId: "char.generic_hall_monitor",
        debugLabel: "Hall Monitor",
      });
      // D-748's "exactly one authority entity": the key is the record's id, so the per-frame write moves the
      // character `placedCharacterEntities` mounted rather than adding a body beside it. No `patrol.*` namespace
      // is minted here the way `crowdCharacterEntities` mints `crowd.*` ids — that would be a second entity.
      expect(entity.entityId).toBe("char.generic_hall_monitor");
      expect(entity.primitive).toEqual({ kind: "mesh", meshId: "char.generic_hall_monitor" });
      // Positions pass through unchanged: a waypoint is a ground point, so there is no body height for the shell
      // to subtract and no magic number in `apps/web` (the crowd's reason, CRWD-001 D4).
      expect(entity.transform.position).toEqual({
        x: snapshot.position.x,
        y: snapshot.position.y,
        z: snapshot.position.z,
      });
      expect(entity.debugLabel).toBe("Hall Monitor");
    });

    it("labels with the entity id when the record states no name, and turns the yaw about +Y", () => {
      const snapshot = patrolSnapshotAt(0);
      const entity = patrolCharacterRenderEntity(snapshot, { assetId: "char.generic_hall_monitor" });
      expect(entity.debugLabel).toBe("char.generic_hall_monitor");
      // The yaw is the system's, expressed as a quaternion about +Y — the same convention the crowd's and
      // Roger's use, so all three are comparable in one debug frame.
      const q = entity.transform.rotation;
      expect([q.x, q.z]).toEqual([0, 0]);
      expect(q.y).toBeCloseTo(Math.sin(snapshot.yawRadians / 2), 9);
      expect(q.w).toBeCloseTo(Math.cos(snapshot.yawRadians / 2), 9);
    });

    it("copies the position rather than sharing the snapshot's", () => {
      // The descriptor outlives the frame it was built in, because the adapter interpolates between the pair it
      // is handed. An aliased `snapshot.position` would let the next tick move a visual already handed over.
      const snapshot = patrolSnapshotAt(1);
      const entity = patrolCharacterRenderEntity(snapshot, { assetId: "char.generic_hall_monitor" });
      expect(entity.transform.position).not.toBe(snapshot.position);
    });

    // --- VIS-001: the same body when the deployment does not serve its bytes ------------------------- //

    it("draws the named fallback capsule when the asset source does not serve the body", () => {
      // `assetId: null` is the *deployment's* answer, not the pack's: `patrolAuthorityFor` always names a record,
      // and only the boot-level probe gets to say its bytes are absent. D-735's rule is that the missing thing
      // stays visible as the thing it is — so this is the shared shape, not a silent stand-in and not nothing.
      const snapshot = patrolSnapshotAt(2);
      const entity = patrolCharacterRenderEntity(snapshot, {
        assetId: null,
        debugLabel: "Hall Monitor",
      });
      expect(entity.primitive).toEqual(CHARACTER_FALLBACK_CAPSULE);
      // The label is what makes it legible as a placeholder for a specific character rather than anonymous
      // geometry, so it survives the route change with the id.
      expect(entity.debugLabel).toBe("Hall Monitor");
      // One authority, one entity (D-748): the fallback is the same entity id the mesh route uses, so switching
      // routes on a live route re-describes the existing body instead of minting a second monitor.
      expect(entity.entityId).toBe(snapshot.entityId);
    });

    it("stands the fallback on the route's ground point, and leaves the glTF route alone", () => {
      // The two routes differ in one coordinate, for a documented reason: `render-three` centres a built capsule
      // on its transform, while a glTF hangs its whole body *below* its transform (decision P5-3). So the capsule
      // needs half its height added to `y` — read off the shape actually drawn, not a magic number — and the mesh
      // route must keep the raw ground point or every monitor floats.
      const snapshot = patrolSnapshotAt(1);
      const worn = patrolCharacterRenderEntity(snapshot, { assetId: "char.generic_hall_monitor" });
      const placeholder = patrolCharacterRenderEntity(snapshot, { assetId: null });
      expect(worn.transform.position.y).toBeCloseTo(snapshot.position.y, 9);
      expect(placeholder.transform.position.y).toBeCloseTo(
        snapshot.position.y + CHARACTER_FALLBACK_CAPSULE.height / 2,
        9,
      );
      // Same frame, same snapshot: only `y` moved. A fallback that also slid the body along the leg would put this
      // file's arithmetic into conflict with `test/patrol-boot-render.test.ts`, where the newest descriptor is
      // asserted equal to the snapshot's position.
      expect(placeholder.transform.position.x).toBe(worn.transform.position.x);
      expect(placeholder.transform.position.z).toBe(worn.transform.position.z);
      // And the turn is the same quaternion on both routes: the placeholder is the same body facing the same way.
      expect(placeholder.transform.rotation).toEqual(worn.transform.rotation);
    });

    it("hands the player and the authority the same fallback shape", () => {
      // The reason `CHARACTER_FALLBACK_CAPSULE` exists: `playerRenderEntity`'s capsule and an unserved authority
      // are one statement of "there is no body to wear". If they drift, a deployment missing half the tree shows
      // two different placeholders and a developer cannot tell a missing file from a different bug.
      const transform: Transform = {
        position: { x: 1, y: 2, z: 3 },
        rotation: { x: 0, y: 0, z: 0, w: 1 },
      };
      expect(playerRenderEntity("player", transform).primitive).toEqual(CHARACTER_FALLBACK_CAPSULE);
      expect(playerRenderEntity("player", transform).primitive).toEqual(
        patrolCharacterRenderEntity(patrolSnapshotAt(0), { assetId: null }).primitive,
      );
    });
  });
});

// --- VIS-001: what the shell says it decided for the subjects it draws ------------------------------ //

describe("characterVisualLine (VIS-001)", () => {
  const note = (over: Partial<CharacterVisualNote>): CharacterVisualNote => ({
    entityId: "player",
    assetId: "char.roger",
    route: "gltf",
    ...over,
  });

  it("names the body a glTF route is wearing", () => {
    // The quiet case has to print too: `draws:` is how a developer tells "this deployment serves Roger" apart
    // from "this boot never asked", and a segment that appears only on failure cannot make that distinction.
    expect(characterVisualLine([note({})])).toBe("player glTF");
  });

  it("separates the pack's fault from the deployment's", () => {
    // Two kinds of capsule, and they send a developer to different places. `no character record` is PLY-005's
    // content question — nothing in the pack binds the subject. `… not served` is D-736's tree question — the
    // record binds a body whose bytes the source does not have. Naming the asset is what makes the second one
    // actionable rather than a mystery capsule.
    expect(characterVisualLine([note({ route: "capsule", fallback: "asset-not-served" })])).toBe(
      "player capsule (char.roger not served)",
    );
    expect(
      characterVisualLine([note({ route: "capsule", assetId: null, fallback: "binding-missing" })]),
    ).toBe("player capsule (no character record)");
  });

  it("prints one clause per subject, in the order they were decided", () => {
    // The shell decides two subjects per frame — the player and the boot zone's authority — and the authority's
    // note is keyed by the record's own id (D-734), so the line says *who* is standing there as a placeholder
    // rather than reporting a count. `crowd:` owns the students, and this line never speaks for them.
    expect(
      characterVisualLine([
        note({}),
        note({
          entityId: "char.generic_hall_monitor",
          assetId: "char.generic_hall_monitor",
          route: "capsule",
          fallback: "asset-not-served",
        }),
      ]),
    ).toBe("player glTF · char.generic_hall_monitor capsule (char.generic_hall_monitor not served)");
  });

  it("prints nothing when the shell decided nothing", () => {
    // A content-less boot binds no subject and authors no patrol, so `draws:` has to be able to stay absent
    // rather than print a placeholder about placeholders.
    expect(characterVisualLine([])).toBe("");
  });
});

// --- CRWD-002: the crowd's bodies and lanes at the renderer seam ------------------------------------ //

/**
 * The live members of a fabricated crowd, one tick into a 20 m leg pointing +X.
 *
 * The heading is chosen, not arbitrary: game-core's `laneShifted` shifts by `(cos yaw, −sin yaw)`, so walking +X
 * puts the lanes on z and the assertions below read real metres instead of a rotated guess. Everything else is the
 * system's own — shipped lane pattern, shipped dealing — because what this seam is tested for is that the shell
 * draws what the system reported. A fixture that hand-rolled `CrowdMember` literals would have tested this file's
 * arithmetic instead of the contract between the two packages.
 */
function crowdMembersAt(
  targetCount: number,
  variantPool: readonly string[],
  variantSeed = 7,
): readonly CrowdMember[] {
  const crowd = createCrowdSystem({
    targetCount,
    arrivalWindowSeconds: 0,
    priority: "boot",
    route: [
      { x: 0, y: 0, z: 0 },
      { x: 20, y: 0, z: 0 },
    ],
    idPrefix: crowdIdPrefixFor("zone.renderer_stage"),
    variantPool,
    variantSeed,
  });
  crowd.tick(1 / 60);
  return crowd.snapshot().members;
}

describe("the contact stance at the renderer seam (CRWD-003)", () => {
  it("reads the capsule the sim's contact pairs are built from, off the first crowd record that authors one", () => {
    const pack = [
      // Not crowd-tagged, and it authors a stance: the tag is the gate, so a hero's body never sizes a student.
      {
        id: "char.athena_park",
        tags: ["hero"],
        stance: { capsuleRadiusMetres: 0.4, capsuleHalfHeightMetres: 0.8 },
      },
      {
        id: "char.generic_student_c",
        tags: ["generic", "student", "crowd"],
        // `massKg` is authored here and deliberately not read: D-762's resolution is a position write, not a solver.
        stance: { capsuleRadiusMetres: 0.35, capsuleHalfHeightMetres: 0.5, massKg: 62 },
      },
      // A second crowd stance, unused: the first match is the answer, same rule as the height menu above.
      { id: "char.generic_student_a", tags: ["crowd"], stance: { capsuleRadiusMetres: 0.5, capsuleHalfHeightMetres: 0.6 } },
    ];

    // Field names verbatim off `char.schema.json`, no unit conversion, no third copy of the numbers.
    expect(crowdStanceFor(pack)).toEqual({ capsuleRadiusMetres: 0.35, capsuleHalfHeightMetres: 0.5 });

    // The pool is searched rather than its head taken, so a stance authored further down still reaches the sim.
    expect(
      crowdStanceFor([
        { id: "char.plain", tags: ["crowd"] },
        { id: "char.stanced", tags: ["crowd"], stance: { capsuleRadiusMetres: 0.3, capsuleHalfHeightMetres: 0.55 } },
      ]),
    ).toEqual({ capsuleRadiusMetres: 0.3, capsuleHalfHeightMetres: 0.55 });
  });

  it("degrades to null — game-core's labelled fallback — rather than a zero-radius student nobody can bump into", () => {
    expect(crowdStanceFor(undefined)).toBeNull();
    expect(crowdStanceFor([])).toBeNull();
    // A crowd record that authors nothing.
    expect(crowdStanceFor([{ id: "char.solo", tags: ["crowd"] }])).toBeNull();
    // A stance of the wrong shape, and a stance of a size that is not a body.
    expect(crowdStanceFor([{ id: "char.wrong", tags: ["crowd"], stance: { capsuleRadiusMetres: "0.35" } }])).toBeNull();
    expect(
      crowdStanceFor([{ id: "char.flat", tags: ["crowd"], stance: { capsuleRadiusMetres: 0, capsuleHalfHeightMetres: 0.5 } }]),
    ).toBeNull();
    // A stance on a record that is not a character cannot reach the sim either.
    expect(
      crowdStanceFor([{ id: "prop.box", tags: ["crowd"], stance: { capsuleRadiusMetres: 0.4, capsuleHalfHeightMetres: 0.4 } }]),
    ).toBeNull();
  });
});

describe("crowd bodies and lanes at the renderer seam (CRWD-002)", () => {
  it("reads the whole crowd-tagged pool off the pack, in pack order, with its height menu", () => {
    const pack = [
      { id: "char.athena_park", tags: ["hero", "crowd-adjacent"], prefab: {} },
      {
        id: "char.generic_student_c",
        tags: ["generic", "student", "crowd"],
        prefab: { variation: { heightScaleRange: [0.9, 1.0] } },
      },
      // Second in the pack, so second in the pool: the dealing walks this order, and a sorted copy of the pool
      // would be a different crowd on the same seed.
      {
        id: "char.generic_student_a",
        tags: ["generic", "student", "crowd"],
        prefab: { variation: { heightScaleRange: [0.85, 1.05] } },
      },
      // Tagged `crowd` and not a character: `characterIdOf` is the gate, so a prop cannot join the pool.
      { id: "prop.crowd_barrier", tags: ["crowd"], prefab: {} },
    ];

    expect(crowdBodiesFor(pack)).toEqual(["char.generic_student_c", "char.generic_student_a"]);
    // The pool's head is what CRWD-001's single-asset wiring still sees, so the old call keeps its meaning.
    expect(crowdAssetIdFor(pack)).toBe("char.generic_student_c");
    // The height menu comes off the first crowd record that authors one — content's ruling, not a literal here.
    expect(crowdHeightScaleRangeFor(pack)).toEqual([0.9, 1.0]);

    // And the degradations stay readable rather than throwing: no records, no records at all, no menu.
    expect(crowdBodiesFor([])).toEqual([]);
    expect(crowdAssetIdFor(undefined)).toBeNull();
    expect(crowdHeightScaleRangeFor(undefined)).toBeNull();
    expect(crowdHeightScaleRangeFor([{ id: "char.solo", tags: ["crowd"] }])).toBeNull();
  });

  it("places a student at its lane position rather than on the authored polyline", () => {
    const members = crowdMembersAt(3, ["char.a", "char.b", "char.c"]);
    const entities = crowdCharacterEntities(members, { assetId: null });

    // Keyed and ordered by the sim, one descriptor per member — unchanged from CRWD-001.
    expect(entities.map((entity) => entity.entityId)).toEqual(members.map((member) => member.id));
    expect(members.map((member) => member.lane)).toEqual([0, 1, -1]);

    // The six-member pattern's first three: centre, then one each side, at `lane × 0.45 m` (D-761). Walking +X,
    // `laneShifted` puts `+1` toward −z, so the crowd is three abreast across z.
    expect(entities.map((entity) => entity.transform.position.z)).toEqual([0, -0.45, 0.45]);
    // Every member is drawn at its `lanePosition` on the two axes that carry position truth, and the unshifted
    // polyline is left to the tests that read it. CRWD-005's DEV-3: `y` is no longer a pass-through — the presence
    // cue rides it, and `the crowd's presence cue (CRWD-005)` below owns that claim instead of this one.
    expect(entities.map((entity) => entity.transform.position.x)).toEqual(
      members.map((member) => member.lanePosition.x),
    );
    expect(entities.map((entity) => entity.transform.position.y)).toEqual(
      members.map((member) => member.lanePosition.y + crowdPresenceBobMetres(member)),
    );
    expect(members.map((member) => member.position.z)).toEqual([0, 0, 0]);
    // The yaw, and so the facing, is still the system's (CRWD-001 D4): the lane moves a body, not its heading.
    expect(entities.map((entity) => entity.transform.rotation.y)).toEqual(
      members.map((member) => Math.sin(member.yawRadians / 2)),
    );
  });

  it("draws each student in the body the seed dealt it, and keeps both labelled fallbacks", () => {
    const pool = ["char.generic_student_a", "char.generic_student_b", "char.generic_student_c"];
    const members = crowdMembersAt(6, pool);
    const entities = crowdCharacterEntities(members, { assetId: pool[0] ?? null });

    // One mesh per member, and the mesh is *that member's* dealt body — the fix for the CRWD-001 shape, where one
    // `assetId` decided all six and the whole crowd wore a single student.
    expect(entities.map((entity) => entity.primitive)).toEqual(
      members.map((member) => ({ kind: "mesh", meshId: member.bodyAssetId })),
    );
    // The shell neither invents variety nor collapses the system's: what the seed dealt is what gets drawn.
    expect(new Set(members.map((member) => member.bodyAssetId)).size).toBe(pool.length);
    expect(new Set(entities.map((entity) => JSON.stringify(entity.primitive))).size).toBe(pool.length);

    // Fallback one: a member the sim gave no body to — a system built with an empty pool — wears the pack's head.
    const unassigned = crowdMembersAt(2, []);
    expect(unassigned.map((member) => member.bodyAssetId)).toEqual([null, null]);
    expect(crowdCharacterEntities(unassigned, { assetId: pool[0] ?? null })[0]?.primitive).toEqual({
      kind: "mesh",
      meshId: "char.generic_student_a",
    });
    // Fallback two: nothing dealt and nothing authored is the labelled capsule, not a guessed id (D-735).
    expect(crowdCharacterEntities(unassigned, { assetId: null })[0]?.primitive?.kind).toBe("capsule");
    // Lanes and bodies are independent decisions: a bodyless crowd still walks three abreast.
    expect(
      crowdCharacterEntities(unassigned, { assetId: null }).map((entity) => entity.transform.position.z),
    ).toEqual([0, -0.45]);
  });
});

describe("the crowd's presence cue (CRWD-005)", () => {
  /**
   * The exit gate, both halves at once.
   *
   * `crowd.snapshot().live > 0` has to reach the renderer as something the `live === 0` frame never sends, and the
   * packet's falsifier is the reverse: a panel that counts students over a world that draws the pre-packet shape.
   * That shape is known exactly — CRWD-001 and CRWD-002 drew every student at its `lanePosition`, which
   * `test/crowd-boot-render.test.ts` pinned on the first drawn student until this packet's DEV-3 — so the
   * assertion is "these descriptors are not that array
   * any more", read off the members rather than off a typed offset. The other half is the empty crowd: `boot.ts`
   * hands this function the live members, so `live === 0` is zero descriptors, and zero descriptors cannot carry
   * a cue the panel is not claiming.
   */
  it("sends the renderer more than a count for a live crowd, and nothing at all for none", () => {
    const pool = ["char.generic_student_a", "char.generic_student_b", "char.generic_student_c"];
    const members = crowdMembersAt(6, pool);
    const entities = crowdCharacterEntities(members, { assetId: pool[0] ?? null });

    expect(entities).toHaveLength(members.length);
    // A static crowd is the failure this row exists for: at least one student must be drawn off its lane height.
    expect(
      entities.some(
        (entity, position) => entity.transform.position.y !== members[position]?.lanePosition.y,
      ),
    ).toBe(true);
    // And the half the falsifier points at: no students, no presence, nothing for the panel to disagree with.
    expect(crowdCharacterEntities([], { assetId: pool[0] ?? null })).toEqual([]);
  });

  it("rides the vertical alone, so the student is still drawn where the sim says it is", () => {
    const members = crowdMembersAt(6, ["char.a", "char.b", "char.c"]);
    const entities = crowdCharacterEntities(members, { assetId: null });

    // The two axes that carry position truth are pass-throughs, exactly as CRWD-002 left them.
    expect(entities.map((entity) => entity.transform.position.x)).toEqual(
      members.map((member) => member.lanePosition.x),
    );
    expect(entities.map((entity) => entity.transform.position.z)).toEqual(
      members.map((member) => member.lanePosition.z),
    );
    // The facing is still the system's too: this cue is a lift, not a turn.
    expect(entities.map((entity) => entity.transform.rotation.y)).toEqual(
      members.map((member) => Math.sin(member.yawRadians / 2)),
    );
    // The cue is the whole of the difference, and it is bounded by the named constant — never a floating body.
    for (const [position, entity] of entities.entries()) {
      const lane = members[position]?.lanePosition;
      expect(entity.transform.position.y).toBeGreaterThanOrEqual(Number(lane?.y));
      expect(entity.transform.position.y).toBeLessThanOrEqual(
        Number(lane?.y) + CROWD_PRESENCE_BOB_LIFT_METRES,
      );
    }
  });

  it("is a bob, not a jump, and never sinks a student through the floor it stands on", () => {
    // A lift past a knee is a different animation; a lift under a centimetre is invisible at chase distance.
    expect(CROWD_PRESENCE_BOB_LIFT_METRES).toBeGreaterThan(0);
    expect(CROWD_PRESENCE_BOB_LIFT_METRES).toBeLessThan(0.2);

    // One student walking one stride at a time, sampled eighths of the way along it: the cue starts on the floor,
    // peaks at the named lift, and comes back to the floor, with no negative sample anywhere.
    const walking = { index: 0, yawRadians: Math.PI / 2, position: { x: 0, y: 0, z: 0 } };
    const samples = Array.from({ length: 9 }, (_, eighth) =>
      crowdPresenceBobMetres({
        ...walking,
        position: { x: (eighth * CROWD_PRESENCE_BOB_STRIDE_METRES) / 8, y: 0, z: 0 },
      }),
    );
    expect(samples[0]).toBeCloseTo(0, 12);
    expect(Math.max(...samples)).toBeCloseTo(CROWD_PRESENCE_BOB_LIFT_METRES, 6);
    expect(Math.min(...samples)).toBeGreaterThanOrEqual(0);
    // A full stride apart is the same point of the cycle: the cue tracks travel, so it cannot drift with time.
    expect(samples[8]).toBeCloseTo(samples[0] ?? 0, 12);
  });

  it("is a pure function of the member, so a draw loop cannot walk the crowd by redrawing it", () => {
    // ANIM-001's walk phase is an accumulator its caller owns (`packages/render-three/src/animation/gait.ts:13-14`).
    // This cue keeps no accumulator: standing at the route head answers zero, and asking twice answers twice the
    // same, which is what makes a frame callback that draws the crowd more than once per tick safe.
    const standing = { index: 0, yawRadians: 0, position: { x: 0, y: 0, z: 0 } };
    expect(crowdPresenceBobMetres(standing)).toBe(0);
    expect(crowdPresencePhaseRadians(standing)).toBe(0);
    expect(crowdPresenceBobMetres(standing)).toBe(crowdPresenceBobMetres(standing));
    // Travel is projected onto the member's own facing, not read off a coordinate: a student pointed down −z
    // (`yawRadians = π`) that has reached z = −0.45 has walked half a stride, wherever its x happens to be. Reading
    // the raw axis instead would leave a crowd frozen at whatever height the first leg's arithmetic left it.
    const facingDown = { ...standing, yawRadians: Math.PI };
    expect(crowdPresencePhaseRadians(facingDown)).toBeCloseTo(0, 12);
    const walkedBack = {
      ...facingDown,
      position: { x: 1.5, y: 0, z: -CROWD_PRESENCE_BOB_STRIDE_METRES / 2 },
    };
    expect(crowdPresenceBobMetres(walkedBack)).toBeCloseTo(CROWD_PRESENCE_BOB_LIFT_METRES, 12);
  });

  it("staggers the crowd instead of marching it, on the opening batch the player actually sees", () => {
    const members = crowdMembersAt(6, ["char.a", "char.b", "char.c"]);
    // Every member of this batch sits at the same route point one tick in, so the only variety available is the
    // per-index phase — and six students at one point still have to read as six students, not one object with six
    // copies of itself. A rational stagger would fail this; the golden angle does not.
    const bobs = members.map((member) => crowdPresenceBobMetres(member));
    expect(new Set(bobs).size).toBe(members.length);
    expect(Math.max(...bobs) - Math.min(...bobs)).toBeGreaterThan(CROWD_PRESENCE_BOB_LIFT_METRES / 2);
  });

  it("presents only: the members, the bodies and the labels come back untouched", () => {
    const pool = ["char.generic_student_a", "char.generic_student_b", "char.generic_student_c"];
    const members = crowdMembersAt(6, pool);
    const before = JSON.stringify(members);
    const entities = crowdCharacterEntities(members, { assetId: pool[0] ?? null });

    // No write-back into the snapshot. The sim's numbers are the panel's numbers (CRWD-004), and D-904 lets a
    // presentation packet change what is drawn and nothing else (`docs/ws8/00_decisions.md:25`); this function is
    // not a second position publisher.
    expect(JSON.stringify(members)).toBe(before);
    // CHAR-006 gives the crowd a look — a student tint on its own descriptor — and no fact. What used to be
    // asserted here was `"visualState" in entity === false`, which pinned the absence of a look rather than
    // the absence of a gameplay fact; the label, the dealt body and the untouched snapshot below are what keep
    // CRWD-005's "adds no fact anywhere else" true, and the tint's own value is pinned by CHAR-006's section.
    for (const [position, entity] of entities.entries()) {
      const member = members[position];
      expect(entity.debugLabel).toBe(member?.id);
      expect(entity.visualState?.slots).toEqual({ jersey: 0x8fa254 });
      expect(entity.primitive).toEqual({ kind: "mesh", meshId: member?.bodyAssetId });
    }
    // The labelled capsule fallback carries the same cue: a crowd whose assets were never served is still a crowd,
    // and the cue is not a property of a body the pack may or may not have shipped.
    const unassigned = crowdMembersAt(2, []);
    expect(unassigned.every((member) => member.bodyAssetId === null)).toBe(true);
    const fallback = crowdCharacterEntities(unassigned, { assetId: null });
    expect(fallback.every((entity) => entity.primitive.kind === "capsule")).toBe(true);
    expect(fallback.map((entity) => entity.transform.position.y)).toEqual(
      unassigned.map((member) => member.lanePosition.y + crowdPresenceBobMetres(member)),
    );
  });
});

/**
 * CHAR-006 — role colour at the shell's descriptor seam.
 *
 * The packet's exit gate is three roles a player can tell apart, and the shell is where a role is *decided*:
 * `render-three` has no notion of a hall monitor, it paints the slots a descriptor names. Two decisions live
 * here that the package cannot see:
 *
 * **The role is read off content, not off an id this file knows.** `placedCharacterRole` classifies a record by
 * the two pieces of evidence that exist in the pack — a `crowd` tag and a `playerCharacter` flag — and defaults
 * the rest to authority, because every placed record this pack ships apart from the crowd is the monitor. So
 * every case below uses a made-up id: if a test could only pass by naming `char.generic_hall_monitor`, the
 * colour would be keyed to a name.
 *
 * **The role travels in `visualState.slots`; `color` is the same role for the bodyless route.** A glTF body has
 * nine slots and `RenderEntity.color` is one hex, so the roles ride the per-slot map (07:192) and the labelled
 * fallback capsule — what a deployment without the served `.glb` tree draws — carries the same role coarsely.
 * Setting both for one subject is deliberate: an unserved asset tree must not flatten three roles into one grey.
 */
describe("role colours at the renderer seam (CHAR-006)", () => {
  /** The three hue families, spelled out here so a retune in `renderer-setup.ts` fails loudly. */
  const PLAYER_GOLD = 0xf2c230;
  const AUTHORITY_NAVY = 0x2f6fb0;
  const STUDENT_OLIVE = 0x8fa254;

  /** The shipped table's tightest pair is gold against olive; the diagonal of the colour cube is ~441. */
  const MIN_ROLE_DISTANCE = 100;

  const PLAYER_BODY: Transform = {
    position: { x: 0, y: 0.95, z: -4 },
    rotation: { x: 0, y: 0, z: 0, w: 1 },
  };

  function patrolSnapshotAt(secondsWalked: number): PatrolRouteSnapshot {
    const patrol = createPatrolRouteSystem({
      entityId: "char.generic_hall_monitor",
      waypoints: [
        { x: 1.25, y: 0, z: 14 },
        { x: 1.25, y: 0, z: 26 },
      ],
      speedMps: 1.2,
    });
    patrol.tick(secondsWalked);
    return patrol.snapshot();
  }

  /** The three subjects, each on the route that draws it when the assets are served. */
  function rolesWorn(): Record<CharacterRole, RenderEntity> {
    return {
      player: playerCharacterRenderEntity("entity.roger", "char.roger", PLAYER_BODY),
      authority: patrolCharacterRenderEntity(patrolSnapshotAt(1), {
        assetId: "char.generic_hall_monitor",
      }),
      student: crowdCharacterEntities(crowdMembersAt(1, ["char.generic_student_a"]), {
        assetId: "char.generic_student_a",
      })[0] as RenderEntity,
    };
  }

  /** Euclidean distance between two `0xRRGGBB` ints — how far apart two paints actually look. */
  function colourDistance(a: number, b: number): number {
    const channel = (hex: number, shift: number) => ((hex >> shift) & 0xff) / 255;
    return Math.hypot(
      255 * (channel(a, 16) - channel(b, 16)),
      255 * (channel(a, 8) - channel(b, 8)),
      255 * (channel(a, 0) - channel(b, 0)),
    );
  }
  it("tints each role's body through the slot map the glTF route reads", () => {
    const roles = rolesWorn();
    expect(roles.player.visualState?.slots).toEqual({
      jersey: PLAYER_GOLD,
      jumpsuit: 0x2b3a67,
      backpack: 0xa32b37,
    });
    expect(roles.authority.visualState?.slots).toEqual({ jersey: AUTHORITY_NAVY });
    expect(roles.student.visualState?.slots).toEqual({ jersey: STUDENT_OLIVE });
    // One slot for the crowd by design: `06:189` charges a material clone per varying slot, so a 48-body crowd
    // reads on one jersey rather than on three-slot clones nobody needs to tell a student from a monitor.
    expect(Object.keys(roles.student.visualState?.slots ?? {})).toEqual(["jersey"]);
  });

  it("keeps the three roles a distance apart rather than three nearby shades", () => {
    // "Visually distinct" is a claim about paint, so it is asserted about paint: this fails if a retune brings
    // two roles together, even while all three constants stay distinct numbers. Gold against olive is the
    // binding pair; navy is far from both.
    expect(colourDistance(PLAYER_GOLD, AUTHORITY_NAVY)).toBeGreaterThan(MIN_ROLE_DISTANCE);
    expect(colourDistance(AUTHORITY_NAVY, STUDENT_OLIVE)).toBeGreaterThan(MIN_ROLE_DISTANCE);
    expect(colourDistance(PLAYER_GOLD, STUDENT_OLIVE)).toBeGreaterThan(MIN_ROLE_DISTANCE);
    // And the distance asserted is the one the drawn descriptors actually carry, not only the table's.
    const roles = rolesWorn();
    const worn = [
      roles.player.visualState?.slots?.jersey ?? 0,
      roles.authority.visualState?.slots?.jersey ?? 0,
      roles.student.visualState?.slots?.jersey ?? 0,
    ];
    expect(new Set(worn).size).toBe(3);
    expect(colourDistance(worn[0] as number, worn[1] as number)).toBeGreaterThan(MIN_ROLE_DISTANCE);
    expect(colourDistance(worn[1] as number, worn[2] as number)).toBeGreaterThan(MIN_ROLE_DISTANCE);
    expect(colourDistance(worn[0] as number, worn[2] as number)).toBeGreaterThan(MIN_ROLE_DISTANCE);
  });

  it("paints the labelled fallback capsule with the same role, since visualState never reaches it", () => {
    // Every asset id null is the deployment D-735 describes: no served `.glb` tree, so `render-three` builds a
    // capsule and ignores `visualState` entirely (`entity-visuals.ts`'s capsule route). The role still reads.
    // The player's bodyless route is `playerRenderEntity` — `playerCharacterRenderEntity` only ever describes a
    // mesh, and `boot.ts` calls the capsule builder when `playerCharacterAssetId` came back null.
    const player = playerRenderEntity("entity.roger", PLAYER_BODY);
    const authority = patrolCharacterRenderEntity(patrolSnapshotAt(1), { assetId: null });
    const students = crowdCharacterEntities(crowdMembersAt(3, []), { assetId: null });

    expect(player.primitive).toEqual(CHARACTER_FALLBACK_CAPSULE);
    expect(player.color).toBe(PLAYER_GOLD);
    expect(authority.primitive).toEqual(CHARACTER_FALLBACK_CAPSULE);
    expect(authority.color).toBe(AUTHORITY_NAVY);
    expect(students.map((entity) => entity.color)).toEqual([
      STUDENT_OLIVE,
      STUDENT_OLIVE,
      STUDENT_OLIVE,
    ]);
  });
  it("classifies a placed record by its own content, using ids this file has never heard of", () => {
    const placed = (id: string, extra: Record<string, unknown> = {}) => ({
      id,
      displayName: `Placed ${id}`,
      placement: { zoneId: "zone.hallway_north_1", position: { x: 0, y: 0, z: 1 }, yawRadians: 0 },
      ...extra,
    });
    const entities = placedCharacterEntities([
      placed("char.body_in_the_crowd", { tags: ["crowd"] }),
      placed("char.someone_walking_a_leg"),
      placed("char.the_subject", { playerCharacter: true }),
    ]);

    expect(
      entities.map((entity) => [entity.entityId, entity.visualState?.slots?.jersey ?? null]),
    ).toEqual([
      ["char.body_in_the_crowd", STUDENT_OLIVE],
      ["char.someone_walking_a_leg", AUTHORITY_NAVY],
    ]);
    // The player claim places nothing: `placedCharacterEntities` skips that record before its role is ever
    // asked, so `placedCharacterRole`'s player branch is defensive and observable only through the player's
    // own route — which is the assertion on the next line, at the seam the player actually arrives by.
    expect(entities.some((entity) => entity.entityId === "char.the_subject")).toBe(false);
    expect(playerCharacterRenderEntity("entity.roger", "char.roger", PLAYER_BODY).visualState).toEqual(
      characterRoleVisualState("player"),
    );
  });

  it("copies the role table into each descriptor instead of sharing one mutable map", () => {
    // `CharacterVisualState`'s first rule: no consumer writes back into a state it was given. Descriptors are
    // rebuilt every frame, so handing out the table object itself would let one write set a role's colour for
    // the rest of the session.
    const options = { assetId: "char.generic_student_a" };
    const members = crowdMembersAt(1, ["char.generic_student_a"]);
    const first = crowdCharacterEntities(members, options)[0] as RenderEntity;
    const second = crowdCharacterEntities(members, options)[0] as RenderEntity;
    expect(first.visualState).not.toBe(second.visualState);
    expect(first.visualState?.slots).not.toBe(CHARACTER_ROLE_SLOT_COLORS.student);

    (first.visualState?.slots as Record<string, number>).jersey = 0x010203;
    expect(second.visualState?.slots?.jersey).toBe(STUDENT_OLIVE);
    expect(CHARACTER_ROLE_SLOT_COLORS.student.jersey).toBe(STUDENT_OLIVE);
    expect(characterRoleSlots("student")).toEqual({ jersey: STUDENT_OLIVE });
    expect(characterRoleVisualState("student")).toEqual({ slots: { jersey: STUDENT_OLIVE } });
  });

  it("decides a role without writing into the records, the crowd or the body it was handed", () => {
    const pool = ["char.generic_student_a", "char.generic_student_b"];
    const members = crowdMembersAt(4, pool);
    const beforeMembers = JSON.stringify(members);
    crowdCharacterEntities(members, { assetId: pool[0] ?? null });
    expect(JSON.stringify(members)).toBe(beforeMembers);

    const records = [
      {
        id: "char.body_in_the_crowd",
        tags: ["crowd"],
        placement: { zoneId: "zone.x", position: { x: 0, y: 0, z: 1 }, yawRadians: 0 },
      },
      {
        id: "char.someone_walking_a_leg",
        placement: { zoneId: "zone.x", position: { x: 1, y: 0, z: 1 }, yawRadians: 0 },
      },
    ];
    const beforeRecords = JSON.stringify(records);
    placedCharacterEntities(records);
    expect(JSON.stringify(records)).toBe(beforeRecords);

    const body: Transform = {
      position: { ...PLAYER_BODY.position },
      rotation: { ...PLAYER_BODY.rotation },
    };
    const beforeBody = JSON.stringify(body);
    playerCharacterRenderEntity("entity.roger", "char.roger", body);
    patrolCharacterRenderEntity(patrolSnapshotAt(1), { assetId: "char.generic_hall_monitor" });
    expect(JSON.stringify(body)).toBe(beforeBody);
  });
});

/**
 * RNDR-008 / D-771: the shell is the one caller that asks for the placeholder exterior, so the claim that the
 * game boots with an outside rather than a colour is checked here rather than in the package.
 *
 * The names are spelled out because this file may not import `@rbr2/render-three` (see the note at the top of
 * the camera section): the canonical spellings are pinned in `packages/render-three/src/exterior.ts`'s own
 * test, so a rename fails there first and this file fails second, with a message about a missing node.
 */
describe("placeholder exterior", () => {
  const EXTERIOR_ROOT = "rbr2.exterior";
  const EXTERIOR_PARTS = ["placeholder.ground_plate", "placeholder.backdrop"] as const;

  interface NodeView {
    readonly name: string;
    readonly children: readonly NodeView[];
    getObjectByName(name: string): NodeView | undefined;
  }

  function graphOf(adapter: unknown): NodeView {
    return (adapter as unknown as { sceneGraph(): NodeView }).sceneGraph();
  }

  function renderablesOf(adapter: unknown): number {
    return (adapter as unknown as { sceneRenderables(): number }).sceneRenderables();
  }

  it("is mounted once per adapter, as one root holding the two named objects", () => {
    const adapter = createRendererAdapter(capability, loaders);
    const graph = graphOf(adapter);
    const roots = graph.children.filter((child) => child.name === EXTERIOR_ROOT);
    expect(roots).toHaveLength(1);
    const parts = roots[0]?.children.map((child) => child.name).sort();
    expect(parts).toEqual([...EXTERIOR_PARTS].sort());
    // "Once per renderer" is a statement about the scene graph, not about the builder being called once: the
    // root is added in the constructor, so no zone load, frame, or prop batch can grow a second one.
    const second = createRendererAdapter(capability, loaders);
    expect(graphOf(second).children.filter((child) => child.name === EXTERIOR_ROOT)).toHaveLength(1);
  });

  it("costs the shell two draw calls, and the placeholder is what the budget sees", () => {
    expect(renderablesOf(createRendererAdapter(capability, loaders))).toBe(2);
    // The package's own default is off, which is what this adapter overrides: an adapter built without the
    // shell's decision is the void, and the two numbers being different is the whole point.
    const voided = createRendererAdapter(capability, loaders, { placeholderExterior: false });
    expect(renderablesOf(voided)).toBe(0);
    expect(graphOf(voided).getObjectByName(EXTERIOR_ROOT)).toBeUndefined();
  });

  it("goes away with `dispose()` and comes back on a rebuilt adapter", () => {
    const adapter = createRendererAdapter(capability, loaders);
    const graph = graphOf(adapter);
    const root = graph.getObjectByName(EXTERIOR_ROOT);
    expect(root).toBeDefined();
    (adapter as unknown as { dispose(): void }).dispose();
    expect(graph.getObjectByName(EXTERIOR_ROOT)).toBeUndefined();

    const rebuilt = createRendererAdapter(capability, loaders);
    const rebuiltRoot = graphOf(rebuilt).getObjectByName(EXTERIOR_ROOT);
    expect(rebuiltRoot).toBeDefined();
    expect(rebuiltRoot?.children).toHaveLength(2);
    expect(rebuiltRoot).not.toBe(root);
    expect(renderablesOf(rebuilt)).toBe(2);
  });
});

// --- AUTH-004: the authority state table and the chip it paints ------------------------------------ //

/**
 * AUTH-004 — the one table the corner chip and the debug panel both read.
 *
 * The state machine that decides `patrol → suspicious → chase` lives in game-core and this packet does not touch
 * it; what lives at this seam is the *wording and the colour* of a state, plus the guard on the three names a
 * developer may ask for. So these are tests about reading and naming, in two directions: does every state the
 * shared contract has own a colour, and does an unknown name keep its own word instead of being shown as the
 * nearest one? A table with a default-to-`patrol` branch would make a returning monitor look calm, which is the
 * opposite of what the chip is for.
 *
 * The colour assertions are relational — states differ from each other, and the chip matches the table — rather
 * than a transcription of hex values: retuning a colour is not a behaviour change, and a test that failed at every
 * retune would tax the one knob this packet owns. What *is* pinned is the contract between the two functions —
 * `writeAuthorityCue` paints what `authorityStateCue` says — because that is what keeps the chip and the panel row
 * from telling two stories about the same click.
 */
describe("authority state table and cue (AUTH-004)", () => {
  /** All `writeAuthorityCue` asks of an element: text, and the two colour properties it assigns. */
  class CueElement {
    textContent = "";
    readonly style: { background: string; color: string } = { background: "", color: "" };
  }

  describe("isAuthorityForceState", () => {
    it("accepts exactly the trio the panel is allowed to offer", () => {
      expect(["patrol", "suspicious", "chase"].filter(isAuthorityForceState)).toEqual([
        "patrol",
        "suspicious",
        "chase",
      ]);
    });

    it("refuses the states it can report but cannot take", () => {
      // `return` is a real `AuthorityState` with a colour of its own and `idle` is the route system's own word, so
      // neither is junk — which is the point: the guard is the *reportable* trio, not "is this a word about
      // authorities". A force is only honest while something downstream keeps claiming it, and a snapshot that
      // cannot say `return` cannot keep a forced `return` honest.
      const words = ["return", "idle", "", "PATROL", " chase", "attack", "forced"];
      expect(words.filter(isAuthorityForceState)).toEqual([]);
      // And the shapes a dev console hands back over an untyped seam stay refusals.
      const shapes: unknown[] = [0, 1, NaN, {}, [], null, undefined];
      expect(shapes.filter(isAuthorityForceState)).toEqual([]);
    });
  });

  describe("authorityStateCue", () => {
    it("raises a colour and a word of its own for every state the contract has", () => {
      const cues = (["patrol", "suspicious", "chase", "return", "idle"] as const).map((state) =>
        authorityStateCue(state),
      );
      expect(cues.map((cue) => cue.label)).toEqual(["patrol", "suspicious", "chase", "return", "idle"]);
      // Five states, five colours: the ladder readable as temperature at a glance, with `return` — the state most
      // likely to reach this seam when AUTH-002 lands — carrying its own rather than inheriting `patrol`'s calm.
      expect(new Set(cues.map((cue) => cue.background)).size).toBe(5);
    });

    it("gives no-authority-at-all its own word and its own colour", () => {
      // A zone that authored no patrol is not a monitor standing still, and the chip must not let the two look
      // alike: `idle` is a body off its route, `none` is no body at all.
      const none = authorityStateCue(null);
      expect(none.label).toBe("none");
      const colours = [
        none.background,
        authorityStateCue("idle").background,
        authorityStateCue("patrol").background,
      ];
      expect(new Set(colours).size).toBe(3);
    });

    it("keeps an unregistered state's own word, and falls back to grey rather than to calm", () => {
      // The table is keyed on the shared `AuthorityState`, so a state added there without a row here is the case
      // worth planning for. The label stays truthful — the chip says the word the system used — and the fallback is
      // `idle`'s grey, never `patrol`'s green, so an unregistered state can read only as "quiet, evidently", never
      // as "nothing is happening".
      const cue = authorityStateCue("flee" as never);
      expect(cue.label).toBe("flee");
      expect(cue.background).toBe(authorityStateCue("idle").background);
    });
  });

  describe("writeAuthorityCue", () => {
    it("paints the state word on the colour the table says", () => {
      const chip = new CueElement();
      writeAuthorityCue(chip as unknown as HTMLElement, { state: "chase", forced: false });
      expect(chip.textContent).toBe("authority chase");
      expect(chip.style.background).toBe(authorityStateCue("chase").background);
      expect(chip.style.color).toBe(authorityStateCue("chase").foreground);
    });

    it("says out loud when the word is the panel's rather than the system's", () => {
      // The reporting limit in the wording (D-803): a rehearsal must never be misread as a game state. The colour
      // deliberately does not change as well — the colour belongs to the state, and `· forced` is the single marker
      // that separates a report from a rehearsal, so one click does not move two things at once.
      const chip = new CueElement();
      writeAuthorityCue(chip as unknown as HTMLElement, { state: "chase", forced: true });
      expect(chip.textContent).toBe("authority chase · forced");
      expect(chip.style.background).toBe(authorityStateCue("chase").background);
    });

    it("overwrites the previous chip, so an empty zone cannot inherit the last zone's monitor", () => {
      // Paint runs per rendered frame on a root that outlives zone changes, so the stale-chip failure is real: the
      // alternative is a `chase` still glowing red after the player has walked into a zone with nobody in it.
      const chip = new CueElement();
      writeAuthorityCue(chip as unknown as HTMLElement, { state: "chase", forced: false });
      writeAuthorityCue(chip as unknown as HTMLElement, { state: null, forced: false });
      expect(chip.textContent).toBe("authority none");
      expect(chip.style.background).toBe(authorityStateCue(null).background);
      expect(chip.style.color).toBe(authorityStateCue(null).foreground);
    });

    it("drops the forced marker on the next paint, which is what makes a force reversible", () => {
      // Nothing here has to be undone: the override is a fact about the report, so the frame after it is withdrawn
      // reads as though the button was never pressed.
      const chip = new CueElement();
      writeAuthorityCue(chip as unknown as HTMLElement, { state: "suspicious", forced: true });
      writeAuthorityCue(chip as unknown as HTMLElement, { state: "suspicious", forced: false });
      expect(chip.textContent).toBe("authority suspicious");
    });
  });

  describe("authorityEntityLabel", () => {
    it("appends the forced state to the label the record was drawn with", () => {
      // `patrolAuthorityFor` supplies the base — the record's own `displayName`, AUTH-001's rule that a body is
      // labelled by its record — and this adds the developer's word to it, and nothing else.
      expect(authorityEntityLabel("Hall Monitor", "chase")).toBe("Hall Monitor · chase");
    });

    it("changes nothing at all while nobody has pressed a button", () => {
      // The default path byte-for-byte: on an untouched screen the override is null, so the per-frame descriptor
      // carries exactly the label AUTH-001 shipped. This one line is what makes the force additive.
      expect(authorityEntityLabel("Hall Monitor", null)).toBe("Hall Monitor");
    });
  });
});

// --- CRWD-004: the crowd presence readout ---------------------------------------------------------- //

/**
 * The three states CRWD-004 exists to tell apart, as facts.
 *
 * `crowd: 0 of 0` was the whole complaint: one row that hid whether the active zone authored a `crowd` block at
 * all, whether the release schedule had delivered nobody yet, or whether the crowd was simply not being drawn.
 * These fixtures are those three sentences, and the assertions below are the words each one has to print — plus
 * the chip's answer to the fourth question the numbers could never answer on their own: `snapshot().live` says
 * there are members, so is the renderer being handed them?
 *
 * Nothing here boots the game: the verdict, the line and the chip are all pure tables, which is exactly why they
 * live in this file rather than behind a `boot()` rig. The shipped-pack reading of the same facts is in
 * `test/crowd-boot-render.test.ts`.
 */
describe("crowd presence readout (CRWD-004)", () => {
  /** A zone that authored no `crowd` block — the state `crowd: 0 of 0` used to wear as a crowd of zero. */
  const NONE_AUTHORED: CrowdPresenceFacts = {
    authored: false,
    zoneId: "zone.quiet_room",
    live: 0,
    target: 0,
    distinctBodyCount: 0,
    bumpCount: 0,
  };
  /** A block that asked for six and has delivered none — the schedule's zero, not the pack's. */
  const WAITING: CrowdPresenceFacts = { ...NONE_AUTHORED, authored: true, zoneId: "zone.north_entrance", target: 6 };
  /** Two of those six, in one body, having bumped once. */
  const PRESENT: CrowdPresenceFacts = { ...WAITING, live: 2, distinctBodyCount: 1, bumpCount: 1 };

  /** The chip, without a DOM — the same stub shape AUTH-004's `writeAuthorityCue` tests use. */
  class CrowdChip {
    textContent = "";
    readonly style: { background: string; color: string } = { background: "", color: "" };
  }
  const chip = (): HTMLElement => new CrowdChip() as unknown as HTMLElement;

  describe("crowdPresenceVerdict", () => {
    it("separates the three zeroes the two counts alone cannot tell apart", () => {
      // The heart of the packet, in three lines: the same `live: 0` reads as three different things depending on
      // whether a block asked for anybody and whether anybody turned up.
      expect(crowdPresenceVerdict(NONE_AUTHORED)).toBe("none-authored");
      expect(crowdPresenceVerdict(WAITING)).toBe("waiting");
      expect(crowdPresenceVerdict(PRESENT)).toBe("present");
    });

    it("reads a body standing in the zone as a crowd, whatever the block asked for", () => {
      // A zone whose block asks for nobody and whose schedule delivered somebody anyway is a content contradiction
      // `content:validate` refuses. Presence outranks it anyway: a student visible on screen is the fact a
      // readout has to carry, and `none authored` would send the developer looking for a crowd in the wrong zone.
      expect(crowdPresenceVerdict({ ...NONE_AUTHORED, live: 1 })).toBe("present");
    });
  });

  describe("crowdPresenceLine", () => {
    it("names the zone whose crowd is missing when the pack authored none", () => {
      // `for <zone>` is the whole difference between this and silence: the answer says which zone was checked, so
      // `crowd: none authored for zone.quiet_room` can be read as a fact about the pack rather than a broken row.
      expect(crowdPresenceLine(NONE_AUTHORED)).toBe("none authored for zone.quiet_room");
    });

    it("says waiting, with the number the schedule owes, while nobody has arrived", () => {
      // `0 of 6 (waiting)` where the shipped row printed nothing at all — a gate `crowdFrame.target > 0` closed
      // for exactly this state. The `(waiting)` is the schedule's, not the pack's, and only this branch can say it.
      expect(crowdPresenceLine(WAITING)).toBe("0 of 6 (waiting)");
    });

    it("states presence as K of N with nothing attached", () => {
      expect(crowdPresenceLine({ ...WAITING, live: 2 })).toBe("2 of 6");
    });

    it("appends the body and contact counts only while there are some to name", () => {
      // CRWD-002's and CRWD-003's rules, kept verbatim by the move: two bodies in a six-student crowd is a fact
      // worth the width, `· 0 bodies` on a labelled capsule fallback is not.
      expect(crowdPresenceLine({ ...WAITING, live: 2, distinctBodyCount: 1, bumpCount: 0 })).toBe("2 of 6 · 1 bodies");
      expect(crowdPresenceLine(PRESENT)).toBe("2 of 6 · 1 bodies · 1 bumps");
      expect(crowdPresenceLine({ ...WAITING, live: 6, distinctBodyCount: 3, bumpCount: 4 })).toBe(
        "6 of 6 · 3 bodies · 4 bumps",
      );
    });

    it("prints the count the snapshot carries, unchanged", () => {
      // The packet's second clause, stated as a property of the wording rather than of a boot rig: the `K` in
      // `K of N` is `snapshot().live` with no arithmetic, no filter and no second tally in between.
      for (const live of [0, 1, 3, 6]) {
        expect(crowdPresenceLine({ ...WAITING, live })).toBe(live === 0 ? "0 of 6 (waiting)" : `${live} of 6`);
      }
    });
  });




  describe("crowdCueState", () => {
    it("calls a crowd that is being drawn present", () => {
      expect(crowdCueState({ presence: PRESENT, drawnCount: 2 })).toBe("present");
    });

    it("calls the sim's count a fault when the render list came back empty", () => {
      // The acceptance test for the packet's cross-check clause: `snapshot().live > 0` alone is not evidence that
      // anything is on screen. `drawnCount` is counted off the array boot's `createOrUpdateEntity` loop walks, so
      // this is the one state the chip can reach that the counts in the line never could.
      expect(crowdCueState({ presence: PRESENT, drawnCount: 0 })).toBe("missing");
    });

    it("does not call an empty zone a fault", () => {
      // `drawnCount: 0` is the ordinary reading of a zone with no crowd, and the state table must not turn the
      // common case into an alarm: the tripwire needs a live member to contradict.
      expect(crowdCueState({ presence: NONE_AUTHORED, drawnCount: 0 })).toBe("none");
      expect(crowdCueState({ presence: WAITING, drawnCount: 0 })).toBe("waiting");
    });

    it("treats a frame that handed over nothing at all as nothing drawn", () => {
      // `null` is what boot has before its first rendered frame. It is not "zero members drawn", but for the chip
      // it still means "nothing of mine is on screen", and that is the only question the chip answers.
      expect(crowdCueState({ presence: PRESENT, drawnCount: null })).toBe("missing");
      expect(crowdCueState({ presence: WAITING, drawnCount: null })).toBe("waiting");
    });

    it("names more drawn than live as the frame it is — drawn, not a fault", () => {
      // A sim tick that retires members reaches the renderer a frame later, so the drawn count can lead by a frame
      // during a zone change. Flagging that would make every zone change blink red.
      expect(crowdCueState({ presence: { ...WAITING, live: 1 }, drawnCount: 2 })).toBe("present");
    });
  });

  describe("the cue's text", () => {
    /**
     * Paints onto a throwaway chip and reads the words back.
     *
     * `crowdCueLabel` is deliberately private in `renderer-setup.ts` — the chip is only ever written, never
     * assembled by hand — so its table is pinned through {@link writeCrowdCue}, which is the only caller.
     */
    const words = (facts: CrowdCueFacts): string => {
      const element = chip();
      writeCrowdCue(element, facts);
      return element.textContent ?? "";
    };

    it("counts the bodies on screen while the crowd is on screen", () => {
      // The count is the renderer's, not the sim's — the chip's whole purpose is that it can disagree with
      // `crowdPresenceLine`'s `K`, which is why it prints `drawnCount` and not `presence.live`.
      expect(words({ presence: PRESENT, drawnCount: 2 })).toBe("crowd ×2");
    });

    it("says the count it can see beside the count it cannot when the cross-check trips", () => {
      // `crowd ×0 of 2`: the two numbers a developer needs in one glance — nothing drawn, two claimed — printed
      // together rather than as an alarm someone has to decode.
      expect(words({ presence: PRESENT, drawnCount: 0 })).toBe("crowd ×0 of 2");
    });

    it("names the state instead of a number when there is nothing to count", () => {
      // `crowd ×0` for both would flatten "nobody asked for anybody" into "somebody asked and nobody came", which is
      // CRWD-004's complaint in chip form. A drawn count only means something for a crowd that could be drawn.
      expect(words({ presence: NONE_AUTHORED, drawnCount: 0 })).toBe("crowd none");
      expect(words({ presence: WAITING, drawnCount: 0 })).toBe("crowd waiting");
    });
  });

  describe("writeCrowdCue", () => {
    it("paints the drawn count in the chip's presence green", () => {
      const element = chip();
      writeCrowdCue(element, { presence: PRESENT, drawnCount: 2 });
      expect(element.textContent).toBe("crowd ×2");
      expect(element.style.background).toBe("#79d996");
      expect(element.style.color).toBe("#052012");
    });

    it("paints the tripwire red, and red alone", () => {
      // The four colours are a severity order rather than a palette: green only while entities were drawn, red only
      // when they should have been, amber for a schedule that has not delivered, grey for chrome. Pinning all four
      // is what stops a future edit letting an empty zone shout.
      const element = chip();
      writeCrowdCue(element, { presence: PRESENT, drawnCount: 0 });
      expect(element.textContent).toBe("crowd ×0 of 2");
      expect(element.style.background).toBe("#c2361f");
      expect(element.style.color).toBe("#fff2f0");
    });

    it("gives the two quiet states the quiet colours", () => {
      const none = chip();
      writeCrowdCue(none, { presence: NONE_AUTHORED, drawnCount: null });
      expect(none.textContent).toBe("crowd none");
      const waiting = chip();
      writeCrowdCue(waiting, { presence: WAITING, drawnCount: 0 });
      expect(waiting.textContent).toBe("crowd waiting");
      // Grey for a crowd nobody authored, amber for one that is due: one is a fact about the pack, the other about
      // the schedule, and neither is a fault — only the red case is allowed to stand out.
      expect(none.style.background).toBe("#2a2a2a");
      expect(none.style.color).toBe("#9a9a9a");
      expect(waiting.style.background).toBe("#f6c344");
      expect(waiting.style.color).toBe("#241a00");
    });

    it("overwrites the previous claim, because the chip outlives the crowd it described", () => {
      // Paint runs per rendered frame on a root that survives zone changes: a `crowd ×6` still glowing green after
      // the player walked into an empty zone is the stale-cue failure AUTH-004 names for the authority chip, and it
      // is what would make this readout untrustworthy in exactly the packet's case.
      const element = chip();
      writeCrowdCue(element, { presence: PRESENT, drawnCount: 6 });
      writeCrowdCue(element, { presence: NONE_AUTHORED, drawnCount: null });
      expect(element.textContent).toBe("crowd none");
      expect(element.style.background).toBe("#2a2a2a");
    });

    it("repeats the paint without drifting, so a per-frame writer stays idempotent", () => {
      // The writer runs every frame, not on change (unlike AUTH-004's, which leaves the DOM alone while the state
      // holds — the reason main.ts marks this chip `aria-hidden` instead of `aria-live`).
      const element = chip();
      const facts = { presence: WAITING, drawnCount: 0 };
      writeCrowdCue(element, facts);
      const painted = [element.textContent, element.style.background, element.style.color];
      writeCrowdCue(element, facts);
      expect([element.textContent, element.style.background, element.style.color]).toEqual(painted);
    });
  });
});

