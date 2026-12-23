import { describe, expect, it } from "vitest";
import type { RendererCapability, Transform } from "@rbr2/shared";
import {
  characterFeetY,
  createRendererAdapter,
  defaultCharacterAssetSource,
  hallwayFallbackStub,
  placedCharacterEntities,
  planPropEntities,
  playerCameraFraming,
  playerCharacterAssetId,
  playerCharacterRenderEntity,
  zonePropSourceFromRecords,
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



