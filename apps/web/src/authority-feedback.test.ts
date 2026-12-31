/**
 * AUTH-005 — cue *selection*, which is the packet's exit gate ("forcing chase or raising suspicion changes a
 * world cue. Test covers cue selection"). Everything here is the pure layer: no renderer, no DOM, no boot. The
 * boot-level half of the claim — that a forced state actually reaches the scene — is
 * `boot.test.ts`'s "changes the world cue, and reverts it" case.
 */
import { describe, expect, it } from "vitest";
import type { AuthorityState, EntityId, QueryFilter, RayHit, RenderEntity, Vector3 } from "@rbr2/shared";
import { authorityStateCue } from "./renderer-setup";
import {
  applyAuthorityWorldCue,
  authoritySightOrigin,
  authoritySightSignal,
  authorityStateMarkerColour,
  authorityWorldCue,
  authorityWorldCueEntities,
  AUTHORITY_SIGHT_BEACON_ENTITY_ID,
  AUTHORITY_SIGHT_BEACON_HEIGHT_M,
  AUTHORITY_SIGHT_HIDDEN_COLOUR,
  AUTHORITY_SIGHT_IN_SIGHT_COLOUR,
  AUTHORITY_SIGHT_ORIGIN_HEIGHT_M,
  AUTHORITY_STATE_MARKER_ENTITY_ID,
  AUTHORITY_STATE_MARKER_LIFT_M,
  AUTHORITY_STATE_MARKER_SIZE_M,
  AUTHORITY_STATE_MARKER_THICKNESS_M,
  cssColourToNumber,
  resolveAuthorityWorldCueFacts,
  type AuthorityWorldCueInput,
} from "./authority-feedback";

const ANCHOR: Vector3 = { x: 4, y: 0.02, z: -7 };

/** The facts for one state, with the sight question answered up front so selection stays pure. */
function factsFor(
  state: AuthorityState | "idle" | null,
  overrides: Partial<AuthorityWorldCueInput> & { sight?: "in_sight" | "hidden" | "unknown" } = {},
) {
  return {
    state,
    forced: false,
    anchor: ANCHOR,
    authorityEntityId: "char.generic_hall_monitor" as EntityId,
    playerPosition: { x: 4, y: 0.9, z: 2 } as Vector3,
    playerEntityId: "char.player" as EntityId,
    sight: overrides.sight ?? ("in_sight" as const),
    ...overrides,
  };
}

describe("authority world cue selection", () => {
  const STATES: (AuthorityState | "idle")[] = ["patrol", "suspicious", "chase", "return", "idle"];

  it("gives every state its own colour", () => {
    // The packet's falsifier: "patrol and chase look identical outside the panel". One colour per state is the
    // assertion that pins the falsifier out, before anything reaches a screen.
    const colours = STATES.map((state) => authorityWorldCue(factsFor(state))!.markerColour);
    expect(new Set(colours).size).toBe(STATES.length);
    expect(new Set(STATES.map((state) => authorityWorldCue(factsFor(state))!.markerSizeM)).size).toBe(
      STATES.length,
    );
  });

  it("keeps the escalation monotone: a hotter state is a wider disc", () => {
    const widthOf = (state: AuthorityState | "idle"): number =>
      authorityWorldCue(factsFor(state))!.markerSizeM;
    expect(widthOf("patrol")).toBeLessThan(widthOf("suspicious"));
    expect(widthOf("suspicious")).toBeLessThan(widthOf("chase"));
    expect(AUTHORITY_STATE_MARKER_SIZE_M.chase).toBe(
      Math.max(...STATES.map((state) => AUTHORITY_STATE_MARKER_SIZE_M[state])),
    );
  });

  it("paints the chip's own colour rather than a second palette", () => {
    // One statement of "green calm, amber curious, red hot" (D-903): the world cue is AUTH-004's chip colour
    // read through, so the two surfaces cannot drift into disagreeing about what `chase` looks like.
    for (const state of STATES) {
      expect(authorityStateMarkerColour(state)).toBe(
        cssColourToNumber(authorityStateCue(state).foreground),
      );
      expect(authorityWorldCue(factsFor(state))!.markerColour).toBe(
        authorityStateMarkerColour(state),
      );
    }
  });

  it("answers a forced state with the same cue the system's own state would get", () => {
    // D-803's shape: the override changes what is *reported*, not what the state is. A forced `chase` must look
    // exactly like a real chase would — a different, fainter cue for panel-chosen states would let a developer
    // read the world as "nothing is happening" while the panel says the monitor is hot.
    const forced = authorityWorldCue(factsFor("chase", { forced: true }))!;
    const reported = authorityWorldCue(factsFor("chase"))!;
    expect(forced.markerColour).toBe(reported.markerColour);
    expect(forced.markerSizeM).toBe(reported.markerSizeM);
    expect(forced.forced).toBe(true);
    expect(reported.forced).toBe(false);
  });

  it("raises suspicion by changing the cue, not by adding a second one", () => {
    // The exit gate read the other way: going from patrol to suspicious changes what is on the floor, and the
    // number of entities the frame hands the renderer stays where it was.
    const patrol = authorityWorldCueEntities(factsFor("patrol"));
    const suspicious = authorityWorldCueEntities(factsFor("suspicious"));
    expect(patrol).toHaveLength(2);
    expect(suspicious).toHaveLength(2);
    expect(suspicious[0]!.color).not.toBe(patrol[0]!.color);
    expect(suspicious[0]!.entityId).toBe(patrol[0]!.entityId);
  });

  it("draws nothing when there is no authority, and nothing when there is no body", () => {
    // `state: null` is AUTH-004's "no authority on screen" and `anchor: null` is "a route with no body to draw";
    // both must be loud absences rather than a green tile parked at the origin pretending a monitor is calm.
    expect(authorityWorldCue(factsFor(null))).toBeNull();
    expect(authorityWorldCueEntities(factsFor(null))).toEqual([]);
    expect(authorityWorldCue(factsFor("patrol", { anchor: null }))).toBeNull();
    expect(authorityWorldCueEntities(factsFor("chase", { anchor: null }))).toEqual([]);
  });
});

describe("authority line-of-sight signal", () => {
  const origin = authoritySightOrigin(ANCHOR);
  const player: Vector3 = { x: 4, y: 0.9, z: 2 };
  const distance = Math.hypot(player.x - origin.x, player.y - origin.y, player.z - origin.z);

  it("reads a ray that hits nothing as the authority seeing Roger", () => {
    const asked: { maxDistance: number; filter: QueryFilter | undefined }[] = [];
    const query = {
      raycast: (
        from: Vector3,
        _direction: Vector3,
        maxDistance: number,
        filter?: QueryFilter,
      ): RayHit | null => {
        asked.push({ maxDistance, filter });
        expect(from).toEqual(origin);
        return null;
      },
    };
    expect(
      authoritySightSignal(query, origin, player, [
        "char.generic_hall_monitor" as EntityId,
        "char.player" as EntityId,
      ]),
    ).toBe("in_sight");
    // The ray is exactly as long as the gap — a wall 30 m past Roger must not count as occluding him — and both
    // bodies are excluded, or the monitor occludes itself and answers `hidden` for the rest of the session.
    expect(asked[0]!.maxDistance).toBeCloseTo(distance, 9);
    expect(asked[0]!.filter?.excludeEntityIds).toEqual(["char.generic_hall_monitor", "char.player"]);
  });

  it("reads a ray stopped by something else as Roger being out of sight", () => {
    const query = {
      raycast: (): RayHit | null => ({
        entityId: "prop.crate_stack" as EntityId,
        point: { x: 4, y: 1.1, z: -2 },
        normal: { x: 0, y: 0, z: 1 },
        distance: 5,
      }),
    };
    expect(authoritySightSignal(query, origin, player)).toBe("hidden");
    const blocked = authorityWorldCue({ ...factsFor("chase"), sight: "hidden" })!;
    const seeing = authorityWorldCue({ ...factsFor("chase"), sight: "in_sight" })!;
    expect(blocked.beaconColour).toBe(AUTHORITY_SIGHT_HIDDEN_COLOUR);
    expect(seeing.beaconColour).toBe(AUTHORITY_SIGHT_IN_SIGHT_COLOUR);
    // The beacon answers the sight line alone, so the state's own cue is untouched by either answer.
    expect(blocked.markerColour).toBe(seeing.markerColour);
    expect(blocked.beaconSizeM!).toBeLessThan(seeing.beaconSizeM!);
  });

  it("answers unknown — and draws no beacon — rather than guessing", () => {
    // `hidden` would tell the player "you are behind something" when the truth is "this shell could not tell".
    const throws = {
      raycast: (): RayHit => {
        throw new Error("no scene yet");
      },
    };
    expect(authoritySightSignal(undefined, origin, player)).toBe("unknown");
    expect(authoritySightSignal(null, origin, player)).toBe("unknown");
    expect(authoritySightSignal(throws, origin, player)).toBe("unknown");
    // A missing endpoint, and the two points on top of one another: a zero-length ray answers nothing.
    expect(authoritySightSignal({ raycast: () => null }, origin, null)).toBe("unknown");
    expect(authoritySightSignal({ raycast: () => null }, origin, origin)).toBe("unknown");

    const cue = authorityWorldCue({ ...factsFor("chase"), sight: "unknown" })!;
    expect(cue.beaconColour).toBeNull();
    expect(cue.beaconSizeM).toBeNull();
    // The state disc survives: what is unknown is the sight line, not whether the monitor is hot.
    expect(authorityWorldCueEntities({ ...factsFor("chase"), sight: "unknown" })).toHaveLength(1);
  });

  it("asks from the monitor's chest rather than its ground point", () => {
    // `snapshot().position` is a ground point (`route.ts:74`); a ray from the floor would spend its whole length
    // grazing the floor collider.
    expect(origin).toEqual({
      x: ANCHOR.x,
      y: ANCHOR.y + AUTHORITY_SIGHT_ORIGIN_HEIGHT_M,
      z: ANCHOR.z,
    });
  });

  it("resolves the signal into the facts the pure layer reads", () => {
    const input: AuthorityWorldCueInput = {
      state: "chase",
      forced: false,
      anchor: ANCHOR,
      authorityEntityId: "char.generic_hall_monitor" as EntityId,
      playerPosition: player,
      playerEntityId: "char.player" as EntityId,
    };
    expect(resolveAuthorityWorldCueFacts(input, { raycast: () => null }).sight).toBe("in_sight");
    expect(resolveAuthorityWorldCueFacts(input).sight).toBe("unknown");
    expect(resolveAuthorityWorldCueFacts(input, null).sight).toBe("unknown");
    // Asking the question never loses the facts it was asked alongside.
    expect(resolveAuthorityWorldCueFacts(input, { raycast: () => null }).state).toBe("chase");
  });
});

describe("authority world cue entities", () => {
  it("lays the disc on the floor under the monitor and floats the beacon over its head", () => {
    const [disc, beacon] = authorityWorldCueEntities(factsFor("chase"));
    expect(disc!.entityId).toBe(AUTHORITY_STATE_MARKER_ENTITY_ID);
    expect(disc!.primitive).toEqual({
      kind: "box",
      size: {
        x: AUTHORITY_STATE_MARKER_SIZE_M.chase,
        y: AUTHORITY_STATE_MARKER_THICKNESS_M,
        z: AUTHORITY_STATE_MARKER_SIZE_M.chase,
      },
    });
    // Built boxes are centred on their own transform — the same convention the renderer applies to a capsule at
    // `renderer-setup.ts:913-921` — so the disc is lifted by half its thickness rather than sunk into the floor.
    expect(disc!.transform.position).toEqual({
      x: ANCHOR.x,
      y: ANCHOR.y + AUTHORITY_STATE_MARKER_LIFT_M,
      z: ANCHOR.z,
    });
    expect(beacon!.entityId).toBe(AUTHORITY_SIGHT_BEACON_ENTITY_ID);
    expect(beacon!.transform.position.y).toBeCloseTo(ANCHOR.y + AUTHORITY_SIGHT_BEACON_HEIGHT_M, 9);
    expect(beacon!.color).toBe(AUTHORITY_SIGHT_IN_SIGHT_COLOUR);
    expect(disc!.color).toBe(authorityStateMarkerColour("chase"));
  });

  it("names the state in the debug label, and says so when the panel chose it", () => {
    // `render-three` cannot draw in-world text (D-903), so the label is the only place the *word* survives — and
    // `forced` is the difference between "a monitor is chasing Roger" and "someone left the debug panel on red".
    const [disc] = authorityWorldCueEntities(factsFor("suspicious", { forced: true }));
    expect(disc!.debugLabel).toContain("suspicious");
    expect(disc!.debugLabel).toContain("forced");
    const [calm] = authorityWorldCueEntities(factsFor("patrol"));
    expect(calm!.debugLabel).toContain("patrol");
    expect(calm!.debugLabel).not.toContain("forced");
  });

  it("keeps to the fx namespace so nothing can mistake the cue for a second authority", () => {
    // The boot render rig's "exactly one authority entity" guard (`test/patrol-boot-render.test.ts`) is a
    // standing assertion this packet must not break. A presentation-only id is why it survives: the cue is not a
    // second monitor, and nothing about it is body-shaped in `char.*`, `patrol.*`, `authority.*` or `prop.*`.
    for (const state of ["patrol", "suspicious", "chase", "return", "idle"] as const) {
      for (const entity of authorityWorldCueEntities(factsFor(state))) {
        expect(entity.entityId).toMatch(/^fx\.authority_/);
        expect(entity.entityId).not.toMatch(/^(char|patrol|authority|prop|sfx|cam)\./);
      }
    }
  });
});

describe("applying the authority world cue", () => {
  it("writes the disc and the beacon for a hot state, then removes both when the authority leaves", () => {
    const renderer = fakeRenderer();
    expect(applyAuthorityWorldCue({ renderer, physics: { raycast: () => null } }, factsFor("chase"))).toBe(2);
    expect(renderer.writes.map((entity) => entity.entityId)).toEqual([
      AUTHORITY_STATE_MARKER_ENTITY_ID,
      AUTHORITY_SIGHT_BEACON_ENTITY_ID,
    ]);
    expect(renderer.removals).toEqual([]);

    expect(applyAuthorityWorldCue({ renderer }, factsFor(null))).toBe(0);
    expect(renderer.removals).toEqual([
      AUTHORITY_STATE_MARKER_ENTITY_ID,
      AUTHORITY_SIGHT_BEACON_ENTITY_ID,
    ]);
  });

  it("reverts the world when the panel drops a chase back to patrol", () => {
    // AUTH-004's "reverts on its own" argument, in the world rather than on the chip: the same id is rewritten
    // with the calm cue, and nothing hot is left stranded under the monitor.
    const renderer = fakeRenderer();
    applyAuthorityWorldCue({ renderer, physics: { raycast: () => null } }, factsFor("chase"));
    const first = renderer.writes[0]!;
    renderer.writes.length = 0;
    applyAuthorityWorldCue({ renderer, physics: { raycast: () => null } }, factsFor("patrol"));
    const second = renderer.writes[0]!;
    expect(second.entityId).toBe(first.entityId);
    expect(second.color).toBe(authorityStateMarkerColour("patrol"));
    expect(second.color).not.toBe(first.color);
    expect(second.primitive).not.toEqual(first.primitive);
    expect(renderer.removals).toEqual([]);
  });

  it("withholds the beacon, and still removes its id, when physics cannot answer", () => {
    // The state disc is not held hostage by the sight line; and the beacon's absence is issued rather than
    // remembered, so a cue drawn while physics *could* answer does not outlive the answer.
    const renderer = fakeRenderer();
    expect(applyAuthorityWorldCue({ renderer }, factsFor("chase"))).toBe(1);
    expect(renderer.writes.map((entity) => entity.entityId)).toEqual([
      AUTHORITY_STATE_MARKER_ENTITY_ID,
    ]);
    expect(renderer.removals).toEqual([AUTHORITY_SIGHT_BEACON_ENTITY_ID]);
  });
});

interface FakeRenderer {
  readonly writes: RenderEntity[];
  readonly removals: EntityId[];
  createOrUpdateEntity(entity: RenderEntity): void;
  removeEntity(entityId: EntityId): void;
}

function fakeRenderer(): FakeRenderer {
  return {
    writes: [],
    removals: [],
    createOrUpdateEntity(entity) {
      this.writes.push(entity);
    },
    removeEntity(entityId) {
      this.removals.push(entityId);
    },
  };
}
