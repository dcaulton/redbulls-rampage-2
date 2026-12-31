/**
 * AUTH-001: the authored patrol reaches the screen.
 *
 * `packages/game-core/src/authorities/route.test.ts` proves the follower — the authored polyline in order, the
 * authored speed, the turnaround with leftover metres carried into the return leg, the wait, and the inert cases.
 * Nothing there proves the half this packet is about: that the boot zone's `patrol` block becomes one moving
 * entity carrying the character record's own id, that the `?debug=1` panel's `authorities:` row says what the
 * system is doing, and that the shell never mints a second body for the same authority. Those are the assertions
 * below, in the order a frame does them.
 *
 * Why this lives in the integration project (`vitest.integration.config.ts`) rather than next to `boot.ts`: it
 * imports `@rbr2/content` — `zone.hallway_north_1`'s `patrol` block is the only authored patrol in the repository
 * — and `@rbr2/testing`'s MockRenderer, and only this project may import the testing package. Like
 * `test/crowd-boot-render.test.ts`, every shipped expectation is *derived* from the pack (the authority id, the
 * waypoints, the speed, the wait, the static placement), so Content moving moves the expectation with it. The one
 * literal patrol here is the fabricated stage, which this file owns.
 *
 * The fabricated stage exists for the same arithmetic reason the crowd's did. `zone.hallway_north_1`'s leg is
 * 38 m at 1.2 m/s — 31.7 s, some 1 900 driven frames, to reach the far end — so the turnaround and the authored
 * 4 s wait are unobservable at that scale. A 1.2 m leg at the same speed walks off in exactly 60 ticks and then
 * stands still for 240 more, which makes the `walking` → `idle` → `walking` sequence the exit gate asks for a
 * thing a test can watch happen rather than reason about.
 */
import { afterEach, describe, expect, it } from "vitest";
import { SHIPPED_CHARACTERS, SHIPPED_PROPS, SHIPPED_ZONES } from "@rbr2/content";
import { SAVE_STORAGE_KEY, type StorageLike } from "@rbr2/game-core";
import type { SaveEnvelope } from "@rbr2/shared";
import { MockRenderer } from "@rbr2/testing";
import { boot, type BootOptions, type GameHandle } from "../apps/web/src/boot";
import type { CapabilityProbe } from "../apps/web/src/capability";
import { authorityStateCue, patrolBlockOf } from "../apps/web/src/renderer-setup";

/** A content record as `main.ts` hands it to `boot()` — unvalidated data, deliberately. */
type ContentRecord = Record<string, unknown>;

interface Pack {
  readonly zones: readonly ContentRecord[];
  readonly props: readonly ContentRecord[];
  readonly characters: readonly ContentRecord[];
}

/** The shipped pack, as `main.ts` hands it — same three exports, same order. */
const SHIPPED: Pack = {
  zones: SHIPPED_ZONES,
  props: SHIPPED_PROPS,
  characters: SHIPPED_CHARACTERS,
};

/** The default fixed step (DEFAULT_FIXED_STEP_HZ = 60) in milliseconds; one tick per driven frame. */
const STEP_MS = 1000 / 60;

/** No WebGPU, a WebGL2 context that always exists, 8 cores → tier "medium". */
const WEBGL2_PROBE: CapabilityProbe = {
  gpu: undefined,
  createWebGL2Context: () => ({}),
  devicePixelRatio: 1,
  hardwareConcurrency: 8,
};

/** The fabricated stage's authority — a `char.*` record, because D-731 allows no other kind of body. */
const STAGE_AUTHORITY_ID = "char.patrol_authority";

/**
 * A one-authority stage: a 1.2 m two-waypoint leg at 1.2 m/s with a 4 s wait, and the authority also *placed*
 * nine metres along, off the leg's head.
 *
 * The numbers are exact by design: 1.2 m ÷ 1.2 m/s = 1 s = 60 ticks to the far waypoint, then `waitSeconds` ×
 * 60 = 240 ticks of `idle`, then the return leg. The `placement` is here for the falsifier in the last test:
 * PLY-005 mounts the record at `z = 9`, so if the per-frame patrol write were missing the entity would be seen
 * standing there rather than on the route.
 */
const SHORT_LEG: Pack = {
  zones: [
    {
      id: "zone.patrol_stage",
      displayName: "Patrol Stage",
      patrol: {
        authorityCharacterId: STAGE_AUTHORITY_ID,
        waypoints: [
          { x: 0, y: 0, z: 0 },
          { x: 0, y: 0, z: 1.2 },
        ],
        speedMps: 1.2,
        waitSeconds: 4,
      },
    },
  ],
  props: [],
  characters: [
    {
      id: STAGE_AUTHORITY_ID,
      displayName: "Hall Monitor",
      placement: { zoneId: "zone.patrol_stage", position: { x: 0, y: 0, z: 9 }, yawRadians: 0 },
    },
  ],
};

/**
 * The same stage with no `patrol` block — the inert path.
 *
 * Absent rather than an empty block, because those are different readings of a record: the schema makes the whole
 * block optional, and a zone that never mentioned a patrol is the common case, not an edge case.
 */
const NO_PATROL: Pack = {
  zones: [{ id: "zone.patrol_stage", displayName: "Quiet Stage" }],
  props: [],
  characters: SHORT_LEG.characters,
};

interface Rig {
  readonly handle: GameHandle;
  readonly renderer: MockRenderer;
  readonly overlay: { textContent: string };
  /** The corner chip `paintAuthorityCue` writes every rendered frame (AUTH-004). */
  readonly chip: CueChip;
  /** Drive exactly one animation frame — one fixed tick at this step. */
  frame(): void;
}

/**
 * The corner chip's element — the div `main.ts` owns in the browser, stood in for by its `node` twin.
 *
 * AUTH-004's writer assigns `textContent` and two colours and touches nothing else, so this is the whole surface a
 * test can read off the chip, and no DOM is needed to read it. Handing every boot a chip also keeps the per-frame
 * paint honest in the AUTH-001 cases: a writer that threw on an empty zone would throw here, in every test.
 */
function cueChip(): { textContent: string; style: { background: string; color: string } } {
  return { textContent: "", style: { background: "", color: "" } };
}

type CueChip = ReturnType<typeof cueChip>;

const booted: GameHandle[] = [];

afterEach(() => {
  for (const handle of booted.splice(0)) handle.dispose();
});

/**
 * A save file whose progress names a zone, on an in-memory `StorageLike` (game-core's own seam).
 *
 * WRLD-006 (D-769) picks the boot zone `save → manifest → fresh_session spawn → pack order`, and the shipped pack's
 * fresh-boot answer is `zone.north_entrance`, which populates no patrol — so the weight-1 zone this file's patrol
 * claims read off used to be a coincidence of pack order. The rig asks for the patrol's zone the only way the shell
 * offers: the save rung of the same resolver, not a second code path. Every container field `parseStoredEnvelope`
 * checks is present — a thin envelope reads back as a corrupt save and the test would assert the wrong thing.
 */
function saveInZone(zoneId: string): StorageLike {
  // `SaveEnvelope.progress.currentZoneId` is a `` `zone.${string}` `` template type (ARCH-004); content record ids
  // arrive as plain strings, so this boundary is where the widening is admitted.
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

/**
 * The zone in this pack that populates a patrol — the zone this file's shipped claims are about.
 *
 * Derived from the records like every other shipped expectation here: a patrol that moves to another zone in Content
 * moves this with it, and a pack that populates none throws rather than letting the claims below go vacuous.
 */
function patrolZoneOf(pack: Pack): string {
  const record = pack.zones.find((candidate) => patrolBlockOf(candidate) !== null);
  if (record === undefined) throw new Error("no zone in this pack populates a patrol block");
  return String(record.id);
}

/**
 * Boot a pack onto the fake renderer and take the frames under this file's own clock.
 *
 * The same rig as `test/crowd-boot-render.test.ts`, one frame at a time rather than a batch: the `walking` →
 * `idle` claim is about which frame the activity flips on, and a `run(n)` that hides the frames cannot answer that.
 * `savedZoneId` is WRLD-006's save rung — where to stand when the pack's own fresh-session answer is not the zone
 * under test.
 */
async function bootPack(pack: Pack, savedZoneId?: string): Promise<Rig> {
  const overlay = { textContent: "" };
  const chip = cueChip();
  const renderer = new MockRenderer("webgl2", "medium");

  const handle = await boot({
    canvas: {} as unknown as HTMLCanvasElement,
    overlayRoot: {} as unknown as HTMLElement,
    debugRoot: overlay as unknown as HTMLElement,
    authorityCueRoot: chip as unknown as HTMLElement,
    capabilityProbe: WEBGL2_PROBE,
    createRenderer: () => renderer,
    ...(savedZoneId === undefined ? {} : { storage: saveInZone(savedZoneId) }),
    contentZones: pack.zones,
    contentProps: pack.props,
    contentCharacters: pack.characters,
  } satisfies BootOptions);
  booted.push(handle);

  let clockMs = 0;
  let pending: ((t: number) => void) | null = null;
  handle.start({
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

  return {
    handle,
    renderer,
    overlay,
    chip,
    frame(): void {
      const next = pending;
      if (!next) throw new Error("driver loop stopped requesting frames");
      clockMs += STEP_MS;
      next(clockMs);
    },
  };
}

/** Every entity id the renderer has been shown, in first-seen order, deduplicated. */
function entityIds(renderer: MockRenderer): string[] {
  const seen: string[] = [];
  for (const entity of renderer.calls.entities) {
    const id = String(entity.entityId);
    if (!seen.includes(id)) seen.push(id);
  }
  return seen;
}

/** Every descriptor the renderer has been given for one id, in call order (typed by `MockRenderer`'s log). */
function writesFor(renderer: MockRenderer, entityId: string) {
  return renderer.calls.entities.filter((entity) => String(entity.entityId) === entityId);
}

/** The overlay's `authorities:` segment, or `""` when the panel prints none. */
function authoritiesSegment(overlay: { textContent: string }): string {
  const part = overlay.textContent.split("  ").find((segment) => segment.startsWith("authorities:"));
  return (part ?? "").trim();
}

/** The zone boot put the player in — `weight: 1` is how `bootActiveZones` marks its own decision. */
function bootZoneId(renderer: MockRenderer): string {
  const zones = renderer.calls.setActiveZones.at(-1) ?? [];
  const active = zones.find((zone) => zone.weight === 1) ?? zones[0];
  return String(active?.zoneId ?? "");
}

/** The boot zone's authored patrol, read off the pack rather than off the code under test. */
function packPatrol(pack: Pack, zoneId: string): NonNullable<ReturnType<typeof patrolBlockOf>> {
  const record = pack.zones.find((candidate) => String(candidate.id) === zoneId);
  const block = patrolBlockOf(record);
  if (block === null) throw new Error(`${zoneId} authors no usable patrol block`);
  return block;
}

/** The record's static `placement.position` — the point the per-frame patrol write overrides every frame. */
function packPlacement(pack: Pack, characterId: string): { x: number; y: number; z: number } | null {
  const record = pack.characters.find((candidate) => String(candidate.id) === characterId);
  const placement = record?.placement as Record<string, unknown> | undefined;
  const position = placement?.position as { x: number; y: number; z: number } | undefined;
  return position === undefined ? null : { x: position.x, y: position.y, z: position.z };
}

describe("AUTH-001 — boot draws the shipped patrol", () => {
  it("draws the authority once, under its record's id, on the route rather than at its placement", async () => {
    // WRLD-006 (D-769): a fresh boot now stands in the pack's `fresh_session` arrival zone, which populates no
    // patrol, and only the weight-1 zone populates its authorities. The rig therefore saves in the zone that owns
    // the route — the resolver's own first rung, not a second code path.
    const rig = await bootPack(SHIPPED, patrolZoneOf(SHIPPED));
    rig.frame();

    // The zone is derived, not typed: `weight: 1` is how `bootActiveZones` marks the zone it chose, and the
    // `patrol` block is read off that zone's record. A zone rename, a new leg or a different authority in Content
    // moves every expectation below with it.
    const zoneId = bootZoneId(rig.renderer);
    expect(zoneId).toBe(patrolZoneOf(SHIPPED));
    const block = packPatrol(SHIPPED, zoneId);
    const authorityId = block.authorityCharacterId;
    const head = block.waypoints[0]!;

    // Exactly one authority entity (D-748), keyed by the record's own id (D-734). The falsifier this pins is a
    // second namespace: `crowdCharacterEntities` mints `crowd.<zone>.<n>` because six students share one record,
    // and an authority patrol is one body for one record — a `patrol.*` id here would be two monitors on screen.
    const ids = entityIds(rig.renderer);
    expect(ids.filter((id) => id === authorityId)).toHaveLength(1);
    expect(ids.filter((id) => id.startsWith("patrol.") || id.startsWith("authority."))).toEqual([]);

    const writes = writesFor(rig.renderer, authorityId);
    expect(writes.length).toBeGreaterThan(0);
    // It wears its own record, not a shell-chosen art id: `patrolAuthorityFor` resolves the block's id to the
    // character record, whose id is also its mesh key.
    expect(writes[0]!.primitive).toEqual({ kind: "mesh", meshId: authorityId });

    // Two writes tell the whole story. The first is the mount PLY-005 did once, at the record's `placement`; the
    // newest is the frame pump's, standing on the authored head of the leg eight and a half metres away. Had the
    // per-frame write been missing, the newest descriptor would still be sitting on the mount.
    const placement = packPlacement(SHIPPED, authorityId);
    expect(placement).not.toBeNull();
    expect(writes[0]!.transform.position.z).toBeCloseTo(placement!.z, 6);
    const newest = writes.at(-1)!;
    expect(Math.abs(newest.transform.position.z - head.z)).toBeLessThan(1); // one tick of walking is two centimetres
    expect(Math.abs(newest.transform.position.z - placement!.z)).toBeGreaterThan(5);

    // And the newest descriptor is the system's position, unchanged — no body height, no shell offset, no
    // interpolation of the shell's own.
    const snapshot = rig.handle.patrol.snapshot();
    expect(snapshot.entityId).toBe(authorityId);
    expect(writes.at(-1)!.transform.position).toEqual({
      x: snapshot.position.x,
      y: snapshot.position.y,
      z: snapshot.position.z,
    });
  });

  it("walks the authored leg at the authored speed, and the panel prints the system's own word", async () => {
    // Same fixture as the test above: the authored leg lives in one zone, and WRLD-006's fresh-boot answer is not
    // that zone, so the rig saves its way into it.
    const rig = await bootPack(SHIPPED, patrolZoneOf(SHIPPED));
    rig.frame();
    const zoneId = bootZoneId(rig.renderer);
    expect(zoneId).toBe(patrolZoneOf(SHIPPED));
    const block = packPatrol(SHIPPED, zoneId);
    const head = block.waypoints[0]!;

    // Drive one simulated second minus the frame already taken, then read the arithmetic: metres spent must be
    // speed × simulated seconds, which is the exit gate's "at the authored speed" as a number rather than a
    // screenshot. A shell that scaled the speed, or stepped the route by frames instead of seconds, fails here.
    for (let frame = 0; frame < 59; frame += 1) rig.frame();
    const snapshot = rig.handle.patrol.snapshot();
    expect(snapshot.live).toBe(true);
    expect(snapshot.activity).toBe("walking");
    expect(snapshot.speedMps).toBe(block.speedMps);
    expect(snapshot.position.z - head.z).toBeCloseTo(block.speedMps * snapshot.elapsedSeconds, 6);
    // Still heading for the second waypoint, still on the leg's constant `x`: the route is followed in order, and
    // nothing here has drifted sideways.
    expect(snapshot.waypointIndex).toBe(0);
    expect(snapshot.targetIndex).toBe(1);
    expect(snapshot.position.x).toBeCloseTo(head.x, 9);

    // The renderer's newest descriptor is the same point, so the overlay and the screen cannot disagree.
    const writes = writesFor(rig.renderer, block.authorityCharacterId);
    expect(Number(writes.at(-1)!.transform.position.z)).toBeCloseTo(snapshot.position.z, 9);

    // AUTH-001's exit gate 5: the `authorities:` row carries the id and the system's own `activity` word —
    // `walking` while it spends metres on the leg. It is not derived in the shell, and `state` is not what
    // distinguishes the two halves of the loop (D-748: escalation is AUTH-002's problem).
    expect(authoritiesSegment(rig.overlay)).toBe(`authorities: ${block.authorityCharacterId} walking`);

    // Said once on the stage that read the pack, in the pack's own numbers, the way `crowd:` reports a zone.
    const line = rig.handle.report.messages.find((message) => message.startsWith("patrol: ")) ?? "";
    expect(line).toContain(block.authorityCharacterId);
    expect(line).toContain(zoneId);
    expect(line).toContain(`route ${String(block.waypoints.length)} waypoints`);
    expect(line).toContain(`${String(block.speedMps)} m/s`);
    expect(line).toContain(`wait ${String(block.waitSeconds)}s`);
  });
});

describe("AUTH-001 — the authored wait shows on the panel", () => {
  it("walks a short leg, holds at its end for the authored wait, then walks it back", async () => {
    const rig = await bootPack(SHORT_LEG);
    const block = packPatrol(SHORT_LEG, "zone.patrol_stage");
    const legEnd = block.waypoints[1]!;
    const waitSeconds = block.waitSeconds;
    if (typeof waitSeconds !== "number") throw new Error("zone.patrol_stage authors no patrol.waitSeconds");
    const waitTicks = Math.round((waitSeconds * 1000) / STEP_MS); // 240 at 4 s and 60 Hz

    // Walk the leg. 1.2 m at 1.2 m/s is exactly 60 ticks, so `idle` has to arrive around tick 60 — not at tick
    // 20 (a shell stepping the route by frames) and not at tick 120 (a doubled step). `elapsedSeconds` is read
    // alongside so a slip in tick accounting shows up as time rather than as a silently tolerant assertion.
    let tick = 0;
    let idleTick = 0;
    while (tick < 90) {
      tick += 1;
      rig.frame();
      if (rig.handle.patrol.snapshot().activity === "idle") {
        idleTick = tick;
        break;
      }
    }
    expect(idleTick).toBeGreaterThan(55);
    expect(idleTick).toBeLessThan(66);
    // The simulated clock agrees: one second of route at 1.2 m/s. Read as a band because the frame pump's fixed
    // accumulator may hold the newest partial step back by one frame.
    const arrivedAfter = rig.handle.patrol.snapshot().elapsedSeconds;
    expect(arrivedAfter).toBeGreaterThanOrEqual(0.95);
    expect(arrivedAfter).toBeLessThan(1.05);

    // `idle` on the system is `idle` on the panel, holding the last waypoint rather than drifting past it.
    expect(authoritiesSegment(rig.overlay)).toBe(`authorities: ${STAGE_AUTHORITY_ID} idle`);
    const arriving = rig.handle.patrol.snapshot();
    expect(arriving.position.z).toBeCloseTo(legEnd.z, 9);
    expect(Number(writesFor(rig.renderer, STAGE_AUTHORITY_ID).at(-1)!.transform.position.z)).toBeCloseTo(legEnd.z, 6);

    // Thirty frames of wait move nothing: the body stands at the end of the leg, and the same descriptor id keeps
    // being rewritten in place — no second entity, no despawn-and-respawn flicker.
    const standing = arriving.position;
    for (let frame = 0; frame < 30; frame += 1) {
      tick += 1;
      rig.frame();
    }
    expect(rig.handle.patrol.snapshot().activity).toBe("idle");
    expect(rig.handle.patrol.snapshot().position).toEqual(standing);
    expect(entityIds(rig.renderer).filter((id) => id === STAGE_AUTHORITY_ID)).toHaveLength(1);

    // The wait is the authored one, measured in ticks between the two flips rather than in the system's own
    // remaining-seconds field, and then it walks the leg back out.
    let resumeTick = 0;
    while (tick < idleTick + waitTicks + 30) {
      tick += 1;
      rig.frame();
      if (rig.handle.patrol.snapshot().activity === "walking") {
        resumeTick = tick;
        break;
      }
    }
    expect(resumeTick - idleTick).toBeGreaterThanOrEqual(waitTicks - 3);
    expect(resumeTick - idleTick).toBeLessThanOrEqual(waitTicks + 6);

    const returning = rig.handle.patrol.snapshot();
    expect(returning.direction).toBe(-1);
    expect(returning.targetIndex).toBe(0);
    // The tick that spends the last of the wait only turns the body around; the metres come after it. So the walk
    // back has to be read a few frames later than the flip, not on the flip itself.
    expect(returning.position.z).toBeLessThanOrEqual(legEnd.z);
    for (let frame = 0; frame < 5; frame += 1) {
      tick += 1;
      rig.frame();
    }
    expect(rig.handle.patrol.snapshot().position.z).toBeLessThan(legEnd.z);
    expect(authoritiesSegment(rig.overlay)).toBe(`authorities: ${STAGE_AUTHORITY_ID} walking`);

    // The falsifier for "the per-frame write is what draws this authority": PLY-005 mounted the record nine metres
    // along, at `z = 9`. Had the frame pump never rewritten it, every read above would be sitting on the mount.
    const placement = packPlacement(SHORT_LEG, STAGE_AUTHORITY_ID);
    expect(placement).not.toBeNull();
    expect(Math.abs(legEnd.z - (placement?.z ?? 0))).toBeGreaterThan(5);
  });
});

describe("AUTH-001 — a zone that names no patrol draws nobody", () => {
  it("boots inert: no authority entity, an idle handle, and `authorities: none`", async () => {
    const rig = await bootPack(NO_PATROL);
    for (let frame = 0; frame < 10; frame += 1) rig.frame();

    expect(rig.handle.patrol.name).toBe("patrol");
    expect(rig.handle.patrol.live).toBe(false);
    // The inert snapshot is the same shape with nothing in it: the system ticks, counts its own seconds, and
    // walks nobody, because `patrol.waypoints` was never authored (`route.ts`'s `walkable` rule).
    expect(rig.handle.patrol.snapshot()).toMatchObject({
      live: false,
      entityId: "",
      position: { x: 0, y: 0, z: 0 },
      speedMps: 0,
      turns: 0,
    });
    expect(rig.handle.patrol.snapshot().elapsedSeconds).toBeGreaterThan(0);

    // The record is still mounted where PLY-005 put it, and it never leaves: with no `patrol` block the frame pump
    // writes nothing for it, so every descriptor this id gets is its placement, nine metres off the leg it would
    // otherwise walk. A `patrol.*` id appearing at all would be the shell inventing an authority.
    const placement = packPlacement(NO_PATROL, STAGE_AUTHORITY_ID);
    expect(placement).not.toBeNull();
    const writes = writesFor(rig.renderer, STAGE_AUTHORITY_ID);
    expect(writes.length).toBeGreaterThan(0);
    for (const write of writes) {
      expect(write.transform.position.z).toBeCloseTo(placement!.z, 6);
    }
    expect(entityIds(rig.renderer).filter((id) => id.startsWith("patrol."))).toEqual([]);

    // The panel says so in the slot AUTH-002 will take over, rather than printing an empty row.
    expect(authoritiesSegment(rig.overlay)).toBe("authorities: none");
    const line = rig.handle.report.messages.find((message) => message.startsWith("patrol: ")) ?? "";
    expect(line).toContain("none authored");
  });
});

// --- AUTH-004: the panel's force control moves the reports, not the game ---------------------------- //

/**
 * AUTH-004 — the claim the packet exists for, asserted where a patrol is actually alive.
 *
 * `apps/web/src/debug-panel.test.ts` proves the panel renders whatever states the shell offers and prints the
 * shell's verdict verbatim; `apps/web/src/renderer-setup.test.ts` proves the state table and the chip writer.
 * Neither can prove the half that matters: that pressing `chase` changes what the shell *reports* and nothing the
 * game reads. That needs the real `startGame` closure driving a real `PatrolRouteSystem` along a real leg, which
 * needs a pack — so it lives here, beside AUTH-001's patrol, and not in `boot.test.ts`, whose default fixture
 * authors no `patrol` block and therefore could only ever exercise the refusals.
 *
 * `SHORT_LEG` rather than the shipped pack, for the reason the wait test above gives: 1.2 m at 1.2 m/s is live and
 * mid-stride within ten frames. A monitor caught between waypoints is the body whose id, mesh and transform a
 * button labelled `chase` must be shown not to touch — one parked on a waypoint could have been put there by
 * either story.
 */
describe("AUTH-004 — what the shell reports about an authority", () => {
  it("offers the reportable trio and puts state, claimant and leg on one line", async () => {
    const rig = await bootPack(SHORT_LEG);
    rig.frame();

    // The offer is the shell's policy, not the pack's: the three states a patrol snapshot can carry today, in the
    // order the panel lists them. When AUTH-002 widens the *machine*, widening this trio is the only edit the
    // button row needs — which is why the row is built from this list instead of being written out in the panel.
    expect(rig.handle.debugAuthorityStates?.()).toEqual(["patrol", "suspicious", "chase"]);

    // One line, three facts, because the exit test is a developer telling the states apart at a glance: which state
    // is claimed, whether the machine or the panel claimed it, and which body on which leg the claim rides on. The
    // id and the activity word are the system's own vocabulary, not a paraphrase of it.
    const line = rig.handle.debugAuthorityState?.() ?? "";
    expect(line).toMatch(/^patrol · char\.patrol_authority · route (walking|idle)$/);
    // Unforced, so nothing on it is labelled a rehearsal — the marker only ever arrives with an override.
    expect(line).not.toContain("forced");

    // The corner chip says the same fact in fewer words, on the colour the shared table gives that state. One table
    // for both surfaces, so the chip and the panel row cannot drift apart.
    expect(rig.chip.textContent).toBe("authority patrol");
    expect(rig.chip.style.background).toBe(authorityStateCue("patrol").background);
    expect(rig.chip.style.color).toBe(authorityStateCue("patrol").foreground);
  });

  it("moves the reports, and only the reports, when the panel forces chase", async () => {
    const rig = await bootPack(SHORT_LEG);
    for (let frame = 0; frame < 10; frame += 1) rig.frame();

    // Ten ticks in, the monitor is mid-stride — walking, between the waypoints, not standing on one. Everything
    // below is read twice, before and after the click, so the diff is the click's and nobody else's.
    const before = rig.handle.patrol.snapshot();
    expect(before.activity).toBe("walking");
    const beforeWrite = writesFor(rig.renderer, STAGE_AUTHORITY_ID).at(-1)!;
    // Labelled by its record the way AUTH-001 draws it, with nothing appended.
    expect(String(beforeWrite.debugLabel)).toBe("Hall Monitor");
    expect(rig.chip.textContent).toBe("authority patrol");
    const overlayBefore = authoritiesSegment(rig.overlay);

    const verdict = rig.handle.debugForceAuthorityState?.("chase") ?? "";
    // A sentence in the row it belongs to, naming its own limit — `debugFirePrank`'s verdict convention, so the
    // boundary reads the same way from either row. "(no transition, no events)" is the promise made where a
    // developer will actually read it rather than in a document they will not.
    expect(verdict).toContain("forced chase");
    expect(verdict).toContain(STAGE_AUTHORITY_ID);
    expect(verdict).toContain("reporting only");

    rig.frame();

    // 1 · what the developer is shown: chip, panel line and overlay segment all moved, and all three say so.
    expect(rig.chip.textContent).toBe("authority chase · forced");
    expect(rig.chip.style.background).toBe(authorityStateCue("chase").background);
    expect(rig.handle.debugAuthorityState?.() ?? "").toContain("chase (forced)");
    expect(authoritiesSegment(rig.overlay)).toBe(`authorities: ${STAGE_AUTHORITY_ID} walking · forced chase`);
    expect(authoritiesSegment(rig.overlay)).not.toBe(overlayBefore);

    // 2 · what the game holds. `state` is precisely the field the chip now claims is `chase`, and it never moved —
    // the strongest containment read this seam can give. `route.ts` owns it, the ladder in
    // `packages/game-core/src/authorities/state-machine.ts` is what is meant to change it (AUTH-002), and a debug
    // button is neither.
    const after = rig.handle.patrol.snapshot();
    expect(after.state).toBe("patrol");
    expect(after.live).toBe(true);
    // Same body, same leg, same turn count, same authored speed — and still covering ground at it. "No chase
    // movement" is not observable as an absence, so it is asserted as the presence of the authored walk.
    expect(after.entityId).toBe(before.entityId);
    expect(after.activity).toBe(before.activity);
    expect(after.waypointIndex).toBe(before.waypointIndex);
    expect(after.targetIndex).toBe(before.targetIndex);
    expect(after.direction).toBe(before.direction);
    expect(after.turns).toBe(before.turns);
    expect(after.speedMps).toBe(before.speedMps);
    expect(after.position.z).toBeGreaterThan(before.position.z);

    // 3 · what the renderer was told: one authority entity (D-748), its own record as its mesh (D-734), the
    // snapshot's own point — and exactly one field changed, the debug label. `render-three` registers labels but
    // ships no sprite pipeline, and `RenderEntity.color` paints built primitives rather than a glTF rig's
    // materials, so the label is the seam an inspector or a future label pipeline reads. The tinted, doubled or
    // lunging monitor the packet's falsifier warns about fails here.
    expect(entityIds(rig.renderer).filter((id) => id === STAGE_AUTHORITY_ID)).toHaveLength(1);
    expect(entityIds(rig.renderer).filter((id) => id.startsWith("patrol."))).toEqual([]);
    const afterWrite = writesFor(rig.renderer, STAGE_AUTHORITY_ID).at(-1)!;
    expect(afterWrite.primitive).toEqual({ kind: "mesh", meshId: STAGE_AUTHORITY_ID });
    expect(afterWrite.transform.position).toEqual({
      x: after.position.x,
      y: after.position.y,
      z: after.position.z,
    });
    expect(String(afterWrite.debugLabel)).toBe("Hall Monitor · chase");
  });


  it("refuses a word outside the trio, and answers it before it looks at the zone", async () => {
    const rig = await bootPack(SHORT_LEG);
    rig.frame();
    const line = rig.handle.debugAuthorityState?.() ?? "";
    const chip = rig.chip.textContent;
    const snapshot = rig.handle.patrol.snapshot();

    // Two refusals because there are two fixes: retype the word, or go stand where there is an authority. One
    // blended `refused` would send a developer hunting for a typo when the street is simply empty — and it would
    // read the same for both, which is how `debugFirePrank`'s refusals were designed and why these match it.
    expect(rig.handle.debugForceAuthorityState?.("chace")).toBe("refused: not_an_authority_state (chace)");
    // `return` is the pointed one. It is a real `AuthorityState`, and the shell can even draw it — what it cannot
    // do is take it: nothing downstream claims that state yet, so a `return` button would report a ladder rung the
    // systems do not have. The guard is the reportable trio, not "is this a word about authorities".
    expect(rig.handle.debugForceAuthorityState?.("return")).toBe("refused: not_an_authority_state (return)");
    expect(rig.handle.debugForceAuthorityState?.("")).toBe("refused: not_an_authority_state ()");

    // A refusal is inert by construction — nothing is consulted, so nothing can have changed. Read the three
    // surfaces again rather than trusting the string.
    expect(rig.handle.debugAuthorityState?.() ?? "").toBe(line);
    expect(rig.chip.textContent).toBe(chip);
    expect(rig.handle.patrol.snapshot()).toEqual(snapshot);
  });

  it("offers the trio over an empty street and refuses to invent an authority", async () => {
    const rig = await bootPack(NO_PATROL);
    for (let frame = 0; frame < 10; frame += 1) rig.frame();

    // The offer never depends on content — which is exactly the trap: three live buttons over a zone that authored
    // nobody. The answer is the second kind of refusal, and it names itself.
    expect(rig.handle.debugAuthorityStates?.()).toEqual(["patrol", "suspicious", "chase"]);
    expect(rig.handle.debugAuthorityState?.() ?? "").toBe("none (no authority on screen)");
    expect(rig.handle.debugForceAuthorityState?.("chase")).toBe("refused: no authority on screen (chase)");

    // The chip is honest on the same frame: `none`, in its own colour, rather than the last state it happened to
    // be shown. A stale `chase` glowing over an empty hall is the failure a per-root `textContent` assignment
    // prevents, and it is worth an assertion because the root outlives every zone change.
    expect(rig.chip.textContent).toBe("authority none");
    expect(rig.chip.style.background).toBe(authorityStateCue(null).background);
    expect(authoritiesSegment(rig.overlay)).toBe("authorities: none");

    // And nothing on screen moved either: with no `patrol` block the record keeps the placement PLY-005 mounted it
    // at, nine metres off a route it never walks — the same read AUTH-001's inert test makes, now after a click.
    const placement = packPlacement(NO_PATROL, STAGE_AUTHORITY_ID);
    expect(placement).not.toBeNull();
    for (const write of writesFor(rig.renderer, STAGE_AUTHORITY_ID)) {
      expect(Number(write.transform.position.z)).toBeCloseTo(placement!.z, 6);
    }
    expect(entityIds(rig.renderer).filter((id) => id.startsWith("patrol."))).toEqual([]);
  });


});
