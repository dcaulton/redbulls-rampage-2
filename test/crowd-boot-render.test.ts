/**
 * CRWD-001: the crowd reaches the screen.
 *
 * `packages/game-core/src/crowd/crowd.test.ts` proves the simulation — D-749's release schedule, the polyline
 * walker, retirement and re-admission — against a system object. Nothing there proves the half this packet is
 * about: that a student's position ever becomes an entity descriptor, that a retirement ever becomes a
 * `removeEntity`, and that the `crowd:` panel row agrees with what the renderer was handed. Those are the
 * assertions below, in the order a frame does them.
 *
 * Why this lives in the integration project (`vitest.integration.config.ts`) rather than next to `boot.ts`: it
 * imports `@rbr2/content` — the real shipped pack, whose two crowd blocks are the only authored crowd in the
 * repository — and `@rbr2/testing`'s MockRenderer, and only this project may import the testing package. It also
 * follows `test/boot-content.test.ts`'s rule that expectations are read off the pack rather than typed as
 * literals: the zone id, the target count and the character the students wear are all *derived* here, so Content
 * moving moves the expectation with it. The one literal crowd in this file is the fabricated stage, which this
 * file owns.
 *
 * The fabricated stage exists because of arithmetic, not taste: `zone.hallway_north_1`'s route is 34 m and
 * `CROWD_WALK_SPEED_MPS` is 1.2, so a shipped student takes ~28 s — 1 700 driven frames — to walk off the end of
 * it. A 2.4 m two-point route retires in 120 ticks, which is what makes SC-4's despawn, and the re-admission a
 * tick after it, observable here instead of asserted on trust.
 */
import { afterEach, describe, expect, it } from "vitest";
import { SHIPPED_CHARACTERS, SHIPPED_PROPS, SHIPPED_ZONES } from "@rbr2/content";
import {
  CROWD_CONTACT_EPSILON_METRES,
  crowdArrivalTimesSeconds,
  type CrowdPriority,
  SAVE_STORAGE_KEY,
  type StorageLike,
} from "@rbr2/game-core";
import type { SaveEnvelope } from "@rbr2/shared";
import { MockRenderer } from "@rbr2/testing";
import { boot, PLAYER_CHARACTER, type BootOptions, type GameHandle } from "../apps/web/src/boot";
import type { CapabilityProbe } from "../apps/web/src/capability";
import {
  CROWD_PRESENCE_BOB_LIFT_METRES,
  crowdPresenceBobMetres,
} from "../apps/web/src/renderer-setup";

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

/**
 * A one-student stage: `targetCount: 1` on a two-point, 2.4 m route at the default 1.2 m/s.
 *
 * `priority: "boot"` releases it at `t = 0` (D-749's immediate fill), which makes the arithmetic exact: 2.4 m ÷
 * 1.2 m/s = 2 s = 120 ticks to the terminal waypoint, retirement on the tick after that, re-admission one tick
 * after that. `arrivalWindowSeconds: 0` is belt-and-braces for the same reason — with one student the schedule is
 * a single `t = 0` either way.
 */
const ONE_STUDENT: Pack = {
  zones: [
    {
      id: "zone.crowd_stage",
      displayName: "Crowd Stage",
      crowd: {
        targetCount: 1,
        arrivalWindowSeconds: 0,
        priority: "boot",
        routes: [
          { x: 0, y: 0, z: 0 },
          { x: 0, y: 0, z: 2.4 },
        ],
      },
    },
  ],
  props: [],
  characters: [],
};

/**
 * The same stage with no crowd block — SC-8's inert path.
 *
 * Absent rather than `targetCount: 0`, because those are different readings of a record: the schema makes the
 * whole block optional, and a zone that never mentioned a crowd is the common case, not an edge case.
 */
const NO_CROWD: Pack = {
  zones: [{ id: "zone.crowd_stage", displayName: "Quiet Stage" }],
  props: [],
  characters: [],
};

/**
 * A chip element stand-in: `writeCrowdCue` paints `style.background`/`style.color` as well as text, so the rig's
 * fake needs both fields to survive the paint (`main.ts` hands boot a real `div`).
 */
interface CueChip {
  textContent: string;
  readonly style: { background: string; color: string };
}

interface Rig {
  readonly handle: GameHandle;
  readonly renderer: MockRenderer;
  readonly overlay: { textContent: string };
  /** The `#crowd-cue` chip `main.ts` would mount (CRWD-004) — the renderer-side reading of the same facts. */
  readonly crowdCue: CueChip;
  /** Drive exactly one animation frame — one fixed tick at this step. */
  frame(): void;
}

const booted: GameHandle[] = [];

afterEach(() => {
  for (const handle of booted.splice(0)) handle.dispose();
});

/**
 * A save file whose progress names a zone, on an in-memory `StorageLike` (game-core's own seam).
 *
 * WRLD-006 (D-769) picks the boot zone `save → manifest → fresh_session spawn → pack order`, and the shipped pack's
 * fresh-boot answer is `zone.north_entrance`, whose crowd arrives all at once (`priority: "boot"`). The stagger
 * claim below is about the *other* shipped crowd block, so the rig asks for that zone the only way the shell offers:
 * the save rung of the same resolver. Every container field `parseStoredEnvelope` checks is present — a thin
 * envelope reads back as a corrupt save and the test would assert the wrong thing.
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
 * The shipped zone whose crowd is released on a schedule rather than all at boot — the crowd this file's stagger
 * claim is about. Derived off the records like the rest of the shipped expectations here: `priority` is what
 * `crowdArrivalTimesSeconds` reads to decide whether anyone waits.
 */
function staggeredCrowdZone(): string {
  for (const record of SHIPPED_ZONES) {
    const crowd = record.crowd;
    if (typeof crowd !== "object" || crowd === null) continue;
    if (String((crowd as Record<string, unknown>).priority) !== "boot") return String(record.id);
  }
  throw new Error("no shipped zone populates a crowd released on a schedule");
}

/**
 * Boot a pack onto the fake renderer and take the frames under this file's own clock.
 *
 * Same shape as `boot-content.test.ts`'s rig, one frame at a time rather than a batch: the retirement assertion
 * needs to know which frame a `removeEntity` landed on, and a `run(n)` that hides the frames cannot answer that.
 * `savedZoneId` is WRLD-006's save rung — where to stand when the pack's own fresh-session answer is not the zone
 * under test.
 */
async function bootPack(pack: Pack, savedZoneId?: string): Promise<Rig> {
  const overlay = { textContent: "" };
  // CRWD-004: `main.ts` mounts a `#crowd-cue` and hands it to `boot()`, so the rig does too — the chip is the
  // renderer-side reading, and a rig without it could not tell a crowd the sim holds from a crowd the renderer drew.
  const crowdCue: CueChip = { textContent: "", style: { background: "", color: "" } };
  const renderer = new MockRenderer("webgl2", "medium");

  const handle = await boot({
    canvas: {} as unknown as HTMLCanvasElement,
    overlayRoot: {} as unknown as HTMLElement,
    debugRoot: overlay as unknown as HTMLElement,
    crowdCueRoot: crowdCue as unknown as HTMLElement,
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
    crowdCue,
    frame(): void {
      const next = pending;
      if (!next) throw new Error("driver loop stopped requesting frames");
      clockMs += STEP_MS;
      next(clockMs);
    },
  };
}

/** Every crowd entity id the renderer has been shown, in first-seen order, deduplicated. */
function crowdEntityIds(renderer: MockRenderer): string[] {
  const seen: string[] = [];
  for (const entity of renderer.calls.entities) {
    const id = String(entity.entityId);
    if (id.startsWith("crowd.") && !seen.includes(id)) seen.push(id);
  }
  return seen;
}

/** Every crowd id the renderer has been told to drop, in call order, duplicates kept. */
function crowdRemovedIds(renderer: MockRenderer): string[] {
  return renderer.calls.removed.map((id) => String(id)).filter((id) => id.startsWith("crowd."));
}

/** The overlay's `crowd:` segment, or `""` when the panel prints none. */
function crowdSegment(overlay: { textContent: string }): string {
  const part = overlay.textContent.split("  ").find((segment) => segment.startsWith("crowd:"));
  return (part ?? "").trim();
}

/** The zone boot put the player in — `weight: 1` is how `bootActiveZones` marks its own decision. */
function bootZoneId(renderer: MockRenderer): string {
  const zones = renderer.calls.setActiveZones.at(-1) ?? [];
  const active = zones.find((zone) => zone.weight === 1) ?? zones[0];
  return String(active?.zoneId ?? "");
}

/** The boot zone's authored crowd block, read off the pack rather than off the code under test. */
function packCrowdBlock(zoneId: string): Record<string, unknown> {
  const record = SHIPPED_ZONES.find((candidate) => String(candidate.id) === zoneId);
  const crowd = record?.crowd;
  if (typeof crowd !== "object" || crowd === null) throw new Error(`${zoneId} authors no crowd block`);
  return crowd as Record<string, unknown>;
}

/** Every crowd-tagged character record the pack offers, in pack order — the pool the variants are dealt from. */
function crowdTaggedCharacterIds(characters: readonly ContentRecord[]): string[] {
  return characters
    .filter((candidate) => Array.isArray(candidate.tags) && (candidate.tags as unknown[]).includes("crowd"))
    .map((candidate) => String(candidate.id));
}

describe("CRWD-001 — boot draws the shipped crowd", () => {
  it("creates one entity per released student, keyed off the sim and wearing its dealt body", async () => {
    const rig = await bootPack(SHIPPED);
    rig.frame();

    // The prefix is derived, not typed: `crowdIdPrefixFor` mints it from the zone boot chose, and the zone boot
    // chose is what the renderer was told (`weight: 1`). A zone rename in Content moves this expectation with it.
    const zoneId = bootZoneId(rig.renderer);
    expect(zoneId.startsWith("zone.")).toBe(true);
    const prefix = `crowd.${zoneId.slice("zone.".length)}`;

    const ids = crowdEntityIds(rig.renderer);
    expect(ids.length).toBeGreaterThan(0);
    // SC-6: these are sim entities, not content entities. Six students share one character *record*, and D-734's
    // "`char.*` id is its entity id" is a rule about records — minting `char.generic_student` six times would put
    // six entities under one key, and would also drop the crowd into `character-binding-boot.test.ts`'s NPC census.
    expect(ids.every((id) => id.startsWith(`${prefix}.`))).toBe(true);
    expect(ids.every((id) => !id.startsWith("char."))).toBe(true);

    // CRWD-002: the body a student wears is the one the zone's seed dealt it, so the assertion reads the member
    // rather than assuming one id fits all. The pack's crowd-tagged records (CR-5-5's three, chosen by `tags` and
    // not by a hardcoded string — CRWD-001's decision D2) are the pool it came from.
    const pool = crowdTaggedCharacterIds(SHIPPED_CHARACTERS);
    expect(pool.length).toBeGreaterThan(0);
    const member = rig.handle.crowd.snapshot().members.find((candidate) => candidate.id === ids[0]);
    expect(member).toBeDefined();
    const first = rig.renderer.calls.entities.find((entity) => entity.entityId === ids[0]);
    expect(first?.primitive).toEqual({ kind: "mesh", meshId: member?.bodyAssetId });
    expect(pool).toContain(member?.bodyAssetId);

    // And the transform is the sim's `lanePosition` (D-761) on the two axes that carry position truth: the member's
    // point on the authored polyline, shifted sideways into its lane. Nothing else about it is the shell's — a route
    // waypoint is a ground point, so there is no body height for `apps/web` to subtract and no magic number here
    // (decision D4).
    //
    // DEV-3: `y` is the one axis this pin no longer reads, because CRWD-005's presence cue rides it. It stays the
    // sim's height plus a bounded lift, so the pin becomes a bound here and the exact rule — lane height plus the
    // shell's own cue, per student, through the shipped loop — is what `the crowd is drawn, not just counted`
    // (CRWD-005) below owns instead.
    expect(first?.transform.position.x).toBe(member?.lanePosition.x);
    expect(first?.transform.position.z).toBe(member?.lanePosition.z);
    if (member) {
      expect(Number(first?.transform.position.y)).toBeGreaterThanOrEqual(member.lanePosition.y);
      expect(Number(first?.transform.position.y)).toBeLessThanOrEqual(
        member.lanePosition.y + CROWD_PRESENCE_BOB_LIFT_METRES,
      );
    }
    // The opening batch stands in different lanes rather than inside one another, which is the complaint D-761
    // exists to settle. The axis the spread lands on is the route's business, so the check is on the lanes.
    const released = rig.handle.crowd.snapshot().members;
    expect(new Set(released.map((candidate) => candidate.lane)).size).toBeGreaterThan(1);
  });

  it("staggers the release, and prints the same number on the panel as the renderer is drawing", async () => {
    // WRLD-006 (D-769): a fresh boot now stands in `zone.north_entrance`, whose crowd arrives all at once. The rig
    // saves in the shipped zone that releases on a schedule — the stagger claim below is about that block, and the
    // resolver's own first rung is the only lever the shell offers for standing in a zone at boot.
    const rig = await bootPack(SHIPPED, staggeredCrowdZone());
    rig.frame();

    const zoneId = bootZoneId(rig.renderer);
    expect(zoneId).toBe(staggeredCrowdZone());
    const block = packCrowdBlock(zoneId);
    const target = Number(block.targetCount);
    expect(target).toBeGreaterThan(1);

    // D-749's arrival schedule as the shell sees it: one tick in, a zone whose priority is not `boot` holds only its
    // opening batch — the students whose release time is `t = 0`, and nobody else. The batch is derived from the
    // same schedule the system runs on rather than typed, so it stays Content-driven; the `2` is D-749's own clause
    // ("the first two students start at t = 0"), and a shell that dumped the whole target on frame one — or released
    // a single student — goes red here.
    const visible = crowdEntityIds(rig.renderer).length;
    expect(String(block.priority)).not.toBe("boot");
    const openingBatch = crowdArrivalTimesSeconds({
      targetCount: target,
      arrivalWindowSeconds:
        typeof block.arrivalWindowSeconds === "number" ? block.arrivalWindowSeconds : undefined,
      priority: block.priority as CrowdPriority,
    }).filter((time) => time === 0).length;
    expect(openingBatch).toBe(2);
    expect(visible).toBe(openingBatch);
    // The number the panel prints is the sim's own `live`, and the renderer has been shown exactly that many.
    const releasedSnapshot = rig.handle.crowd.snapshot();
    expect(releasedSnapshot.live).toBe(visible);
    // CRWD-002 adds the variety to the same row: `crowd: 6 of 6 · 3 bodies`. The count is the system's own
    // `distinctBodyCount` — bodies the live members are actually wearing, not the size of the pool — so a crowd
    // three-quarters released cannot claim more variety than the player can see.
    expect(releasedSnapshot.distinctBodyCount).toBeGreaterThan(0);
    expect(releasedSnapshot.distinctBodyCount).toBeLessThanOrEqual(
      crowdTaggedCharacterIds(SHIPPED_CHARACTERS).length,
    );
    expect(crowdSegment(rig.overlay)).toBe(
      `crowd: ${visible - crowdRemovedIds(rig.renderer).length} of ${target}` +
        ` · ${String(releasedSnapshot.distinctBodyCount)} bodies`,
    );

    // And the boot line reports what the pack asked for, once, on the stage that read it.
    const line = rig.handle.report.messages.find((message) => message.startsWith("crowd: ")) ?? "";
    expect(line).toContain(`${target} in ${zoneId}`);
    expect(line).toContain(`priority ${String(block.priority)}`);
    expect(line).toContain(`route ${(block.routes as readonly unknown[]).length} waypoints`);
    // The whole pool, named: this is the line that shows Content's three bodies reached the shell.
    expect(line).toContain(`bodies ${crowdTaggedCharacterIds(SHIPPED_CHARACTERS).join(", ")}`);
  });

  it("retires a student at the last waypoint, tells the renderer, and re-admits it a frame later", async () => {
    const rig = await bootPack(ONE_STUDENT);
    const student = "crowd.crowd_stage.0";

    // Frame by frame, because the claim is about ordering across two call logs. `lastDescriptorZ` is only ever the
    // last descriptor from a frame *before* the retirement: on the retirement frame itself the sim reports the
    // student gone, so whatever lands in that frame — nothing, or, if the loop ever caught up two ticks in one
    // frame, the fresh arrival — belongs to the second half of this assertion, not the first.
    let removalFrame = -1;
    let lastDescriptorZ = Number.NaN;
    let readmissionZ = Number.NaN;
    for (let frame = 0; frame < 200; frame += 1) {
      const calls = rig.renderer.calls;
      const from = calls.entities.length;
      // Scoped to the crowd's own ids, deliberately: "a removal landed this frame" stopped meaning "this student
      // retired" the moment the shell grew a second cue owner. AUTH-005's world cue sweeps its unused `fx.*` ids
      // on every rendered frame (idempotent per `render-three.ts:795`), so an unscoped counter here would report
      // the retirement on the frame the first marker was swept.
      const removedBefore = crowdRemovedIds(rig.renderer).length;
      rig.frame();
      const writes = calls.entities.slice(from).filter((entity) => String(entity.entityId) === student);
      const writeZ = writes.length > 0 ? Number(writes.at(-1)?.transform.position.z) : Number.NaN;
      if (crowdRemovedIds(rig.renderer).length > removedBefore) {
        removalFrame = frame;
        break;
      }
      if (!Number.isNaN(writeZ)) lastDescriptorZ = writeZ;
    }
    if (removalFrame >= 0) {
      for (let frame = removalFrame + 1; frame < 260 && Number.isNaN(readmissionZ); frame += 1) {
        const calls = rig.renderer.calls;
        const from = calls.entities.length;
        rig.frame();
        const writes = calls.entities.slice(from).filter((entity) => String(entity.entityId) === student);
        if (writes.length > 0) readmissionZ = Number(writes.at(-1)?.transform.position.z);
      }
    }

    // SC-4's despawn is a renderer event, not only a shorter member list: `snapshot().removed` is what reaches
    // `removeEntity`, and it lands once per retirement.
    expect(removalFrame).toBeGreaterThanOrEqual(0);
    expect(crowdRemovedIds(rig.renderer)).toEqual([student]);
    // The last thing drawn of a retiring student is itself, standing at the route's terminal waypoint — the
    // one-tick visibility gap `crowd-system.ts`'s tick order is built around. 2.4 is this stage's own route end.
    expect(lastDescriptorZ).toBeCloseTo(2.4, 6);
    // And the next descriptor the renderer is given for that id is a fresh arrival back at the head of the route
    // (z 0, plus the ticks it has walked since), not the body that just walked off the end.
    expect(readmissionZ).toBeGreaterThanOrEqual(0);
    expect(readmissionZ).toBeLessThan(0.5);

    // D-749's re-admission condition is "zone still active and target still unmet", and a lapping student is the
    // same release slot refilled: its lap counter says second lap, and the panel still reads one of one.
    const snapshot = rig.handle.crowd.snapshot();
    expect(snapshot.live).toBe(1);
    expect(snapshot.members.find((member) => member.id === student)?.lap).toBe(1);
    // CRWD-002's zero case: this fabricated stage authors no `characters` at all, so the system dealt no bodies
    // and the row keeps the suffix off rather than printing `· 0 bodies` — `crowd: 0 of 0`'s reason again. The
    // body drawn for such a student is the labelled capsule; `renderer-setup.test.ts` pins that shape.
    expect(snapshot.distinctBodyCount).toBe(0);
    // CRWD-003 (**DEV-1** — the one existing expectation that moves on the `crowd:` row, and why this case is the one
    // that changes rather than a new case being added beside it): this fabricated stage's route starts at the origin,
    // which is exactly where `createCharacter` puts Roger, so the student it parks there has been standing inside the
    // player's capsule since its first tick. Contact is live in a real boot now, so the row carries a bump count. The
    // number is read off the system rather than typed, because how many times a lapping body re-parks inside the
    // player is the contact rule's business and this case is about the retirement, not the arithmetic. Gate 10's
    // exact count is pinned in the block below, on a stage that drives the approach itself.
    expect(snapshot.bumpCount).toBeGreaterThanOrEqual(1);
    expect(crowdSegment(rig.overlay)).toBe(`crowd: 1 of 1 · ${String(snapshot.bumpCount)} bumps`);
  });

  it("holds nobody and names the reason, for a zone that authors no crowd", async () => {
    const rig = await bootPack(NO_CROWD);
    for (let frame = 0; frame < 30; frame += 1) rig.frame();

    // SC-8: the system is still there — `start()` registers eight systems either way (AUTH-001 adds `patrol`,
    // and it is registered inert too) — but the crowd is inert, so the renderer never sees a `crowd.` id.
    expect(crowdEntityIds(rig.renderer)).toEqual([]);
    expect(crowdRemovedIds(rig.renderer)).toEqual([]);
    expect(rig.handle.crowd.snapshot().target).toBe(0);
    expect(rig.handle.crowd.snapshot().live).toBe(0);
    expect(rig.handle.loop?.systemCount()).toBe(8);

    // CRWD-004 moves this expectation, and it is the row the packet exists for: an authored crowd of zero and no
    // authored crowd both used to print nothing at all, which read as a panel with no crowd row rather than as a
    // fact about the zone. Both surfaces now say the same sentence — `renderer-setup.ts` owns the wording, and the
    // chip's `crowd none` is the same verdict in five characters.
    expect(crowdSegment(rig.overlay)).toBe("crowd: none authored for zone.crowd_stage");
    expect(rig.crowdCue.textContent).toBe("crowd none");

    const line = rig.handle.report.messages.find((message) => message.startsWith("crowd:")) ?? "";
    expect(line).toContain("none authored");
    expect(line).toContain("zone.crowd_stage");
  });
});

describe("CRWD-003 — the bump counter reaches the panel, and the Rapier world never hears about it", () => {
  // Gates 7 and 10 of `docs/packets/CRWD-003.md`. `packages/game-core/src/crowd/crowd-contact.test.ts` proves the
  // rules against a system object with a hand-written pose; what only a real `boot()` can prove is that the
  // composition root hands the sim a pose at all. A `boot.ts` that never wired a player source would pass every
  // assertion in that file and still ship a crowd that walks straight through Roger.
  it("prints `· N bumps` off the snapshot once a student has been shouldered, and none before", async () => {
    const student = "crowd.crowd_stage.0";

    // The shipped crowd stands where Roger does not, so a frame in nobody has been touched and the suffix stays off
    // — `· 0 bodies`'s rule again, which is what keeps a counter that has never fired from reading as a fault.
    const shipped = await bootPack(SHIPPED);
    shipped.frame();
    expect(shipped.handle.crowd.snapshot().bumpCount).toBe(0);
    expect(crowdSegment(shipped.overlay)).not.toContain("bumps");

    // The fabricated stage parks its student on the player capsule on purpose — its route starts at the origin,
    // which is where `createCharacter` puts Roger — and one student inside Roger is one contact episode, not one
    // bump per tick of standing there (D-763).
    const rig = await bootPack(ONE_STUDENT);
    rig.frame();
    const first = rig.handle.crowd.snapshot();
    expect(first.bumped).toEqual([student]);
    expect(first.bumpCount).toBe(1);
    const pushed = first.members.find((member) => member.id === student);
    expect(pushed?.inContact).toBe(true);
    // Pushed to the separating distance and never past it: the two capsules' radii plus the epsilon, summed from
    // `PLAYER_CHARACTER` (boot's own capsule) and the member's published radius rather than typed. A shove would
    // read here as an offset larger than the reach, which is the failure mode D-762's push rule exists to stop.
    const reach = (pushed?.radiusMetres ?? 0) + PLAYER_CHARACTER.radius;
    expect(pushed?.contactOffsetMetres).toBeGreaterThan(reach - 0.05);
    expect(pushed?.contactOffsetMetres).toBeLessThanOrEqual(reach + CROWD_CONTACT_EPSILON_METRES);

    for (let frame = 0; frame < 4; frame += 1) rig.frame();
    expect(rig.handle.crowd.snapshot().bumpCount).toBe(1); // five ticks of one episode, one bump
    expect(crowdSegment(rig.overlay)).toBe("crowd: 1 of 1 · 1 bumps");
  });

  it("leaves the Rapier world's body count at one character while the crowd is in contact", async () => {
    // Gate 7, and the half of the packet's thesis only this file can check: the contact resolution is a sim position
    // write, so nothing in `apps/web` ever called `createCharacter`/`createBody` with a `crowd.` id. The shipped
    // counts belong to `boot-content.test.ts` and `prop-collider-physics.test.ts`; this is the "CRWD-003 moved them
    // not at all" assertion, read on a stage whose single student is in contact at the moment of reading.
    const rig = await bootPack(ONE_STUDENT);
    for (let frame = 0; frame < 5; frame += 1) rig.frame();
    expect(rig.handle.crowd.snapshot().live).toBe(1);
    expect(rig.handle.crowd.snapshot().bumpCount).toBe(1);
    expect(rig.handle.physics.world.status().bodyCount).toBe(1);
  });
});

describe("CRWD-004 — the crowd the panel counts is the crowd the renderer holds", () => {
  // The packet's exit gate, on a real boot. `packages/game-core` already proves `live` against its own member list;
  // what nothing proved until now is the other half of the sentence — that the number a student can read on screen
  // is the number of `crowd.*` descriptors the renderer was actually handed. The overlay prints the answer as a
  // sentence, the chip prints it as a count, and both are painted from one fact set in one pass.
  it("prints the live count on both surfaces, off the descriptors the last frame drew", async () => {
    const rig = await bootPack(SHIPPED, staggeredCrowdZone());

    // Counted from the writes themselves, not from the sim: a loop that drew half the crowd and still printed
    // `live` would pass an assertion taken from the snapshot, and this is the assertion the falsifier names.
    const before = rig.renderer.calls.entities.length;
    rig.frame();
    const drawn = rig.renderer.calls.entities
      .slice(before)
      .filter((entity) => String(entity.entityId).startsWith("crowd.")).length;

    const snapshot = rig.handle.crowd.snapshot();
    expect(snapshot.live).toBeGreaterThan(0);
    expect(drawn).toBe(snapshot.live);

    // The chip: the same number, reached the same way — `boot.ts` counts the descriptors it hands the renderer and
    // gives that count to `writeCrowdCue`.
    expect(rig.crowdCue.textContent).toBe(`crowd ×${String(snapshot.live)}`);
    expect(rig.crowdCue.style.background).toBe("#79d996");

    // The overlay row and the DEV panel row: one string, two surfaces. `main.ts` prints exactly what
    // `handle.debugCrowdStatus()` returns, so the two cannot drift without this line going red.
    expect(`crowd: ${rig.handle.debugCrowdStatus()}`).toBe(crowdSegment(rig.overlay));
    expect(crowdSegment(rig.overlay)).toContain(
      `${String(snapshot.live)} of ${String(snapshot.target)}`,
    );
  });

  it("keeps the chip quiet — never a present count — for a zone that authored nobody", async () => {
    const rig = await bootPack(NO_CROWD);
    for (let frame = 0; frame < 5; frame += 1) rig.frame();

    // The tripwire colour is the one this state must never wear: `missing` needs `live > 0` with nothing drawn, and
    // an inert zone has neither half. Grey is the chrome colour, and a crowd nobody authored is chrome.
    expect(rig.crowdCue.style.background).toBe("#2a2a2a");
    expect(rig.handle.debugCrowdStatus()).toBe("none authored for zone.crowd_stage");
  });
});

/**
 * CRWD-005: the crowd is *drawn*, not counted.
 *
 * `crowd.snapshot().live > 0` is the gate, which makes the two rows above — this file's CRWD-001 pin and CRWD-004's
 * cross-check — read a count and a list of ids, neither of which notices a crowd drawn as one flat, motionless row.
 * This block reads the descriptors' heights, which is where the presence cue lives, through the shipped loop over
 * the shipped pack: the same rule `apps/web`'s unit tests prove is the rule the game actually draws.
 *
 * The heights are asserted against `crowdPresenceBobMetres(member)` rather than a typed number, for the reason
 * `the students are drawn where the sim put them` gives for everything else in this file: the shell's rule is the
 * contract, and a literal here would move the wrong way when Content moves.
 */
describe("the crowd is drawn, not just counted (CRWD-005)", () => {
  /** One crowd descriptor as the recording renderer saved it, transform first. */
  type CrowdWrite = { id: string; x: number; y: number; z: number };

  /** The crowd descriptors handed to the renderer by the frames driven since `from`. */
  function crowdWritesSince(renderer: MockRenderer, from: number): CrowdWrite[] {
    return renderer.calls.entities
      .slice(from)
      .map((entity) => ({
        id: String(entity.entityId),
        x: Number(entity.transform.position.x),
        y: Number(entity.transform.position.y),
        z: Number(entity.transform.position.z),
      }))
      .filter((write) => write.id.startsWith("crowd."));
  }

  /**
   * The exit gate, one half each: a crowd that exists carries the cue, a crowd that does not carries nothing.
   *
   * The second half is the packet's falsifier read at world level — "a panel that counts students over a world that
   * draws nothing like a crowd". CRWD-004's cross-check already refuses `live > 0` with zero descriptors; what it
   * cannot see is `live > 0` with descriptors that are all identical and all flat. A crowd-less zone is therefore
   * not decoration: it is the frame that has to look exactly as empty as the panel says it is.
   */
  it("puts the presence cue on every student a live crowd drew, and on nothing in a crowd-less zone", async () => {
    const rig = await bootPack(SHIPPED, staggeredCrowdZone());
    // A few frames, because the cue is metres travelled: measured on the boot frame the whole crowd is at its
    // starting phase by definition, which is the one moment at which a static crowd and a live one look alike.
    const drawn = new Map<string, CrowdWrite>();
    for (let frame = 0; frame < 8; frame += 1) {
      const from = rig.renderer.calls.entities.length;
      rig.frame();
      for (const write of crowdWritesSince(rig.renderer, from)) drawn.set(write.id, write);
    }

    const snapshot = rig.handle.crowd.snapshot();
    expect(snapshot.live).toBeGreaterThan(0);
    expect(drawn.size).toBe(snapshot.live);

    const heights: number[] = [];
    for (const member of snapshot.members) {
      const write = drawn.get(member.id);
      expect(write).toBeDefined();
      // The cue, per student, read off the member: drawn at the sim's lane height plus the shell's own lift.
      expect(Number(write?.y.toFixed(9))).toBeCloseTo(
        Number((member.lanePosition.y + crowdPresenceBobMetres(member)).toFixed(9)),
        9,
      );
      // Bounded, and upwards only — a student may not be lifted out of the world or sunk through its floor.
      expect(Number(write?.y)).toBeGreaterThanOrEqual(member.lanePosition.y);
      expect(Number(write?.y)).toBeLessThanOrEqual(member.lanePosition.y + CROWD_PRESENCE_BOB_LIFT_METRES);
      // The two axes that carry position truth are still the sim's, to the last bit.
      expect(write?.x).toBe(member.lanePosition.x);
      expect(write?.z).toBe(member.lanePosition.z);
      heights.push(Number(write?.y));
    }
    // Two students in two lanes at the same route point, drawn at two heights. One flat row is the pre-packet shape
    // this row exists to end.
    expect(new Set(heights).size).toBeGreaterThan(1);

    // The other half: a zone that authored nobody has no students, no descriptors, and a panel that says so quietly.
    const empty = await bootPack(NO_CROWD);
    for (let frame = 0; frame < 8; frame += 1) empty.frame();
    expect(empty.handle.crowd.snapshot().live).toBe(0);
    expect(crowdEntityIds(empty.renderer)).toEqual([]);
    expect(empty.crowdCue.style.background).toBe("#2a2a2a"); // CRWD-004's `waiting`, not `present`, not the red trip
  });

  /**
   * The cue has to *move*, or it is a hat rather than a gait.
   *
   * One student on the fabricated 2.4 m stage, drawn frame by frame: its height rises and falls against its own
   * lane, which is the part of "reads as populated" a per-frame count can never show. The bound is the same
   * constant, so the range is not a licence to bounce — the spread is asserted as a fraction of one lift.
   */
  it("moves a student's drawn height from frame to frame while it walks", async () => {
    const rig = await bootPack(ONE_STUDENT);
    const student = "crowd.crowd_stage.0";
    const heights: number[] = [];
    for (let frame = 0; frame < 40; frame += 1) {
      const from = rig.renderer.calls.entities.length;
      rig.frame();
      const last = crowdWritesSince(rig.renderer, from).filter((write) => write.id === student).at(-1);
      if (last) heights.push(last.y);
    }

    expect(heights.length).toBeGreaterThan(10);
    expect(new Set(heights).size).toBeGreaterThan(2);
    expect(Math.max(...heights) - Math.min(...heights)).toBeGreaterThan(
      CROWD_PRESENCE_BOB_LIFT_METRES * 0.8,
    );
  });
});

