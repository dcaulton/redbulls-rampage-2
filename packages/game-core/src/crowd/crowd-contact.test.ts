/**
 * CRWD-003: crowd contact — bodies, push-only-the-member, one bump port (**D-762** / **D-763**).
 *
 * `docs/ws5/01_sequence.md:166-186`'s order-6 exit gate, item by item, plus the clauses of **D-762** the gate assumes:
 *
 *   1. capsules sized from `char.generic_student*`'s authored `stance` and scaled by the member's assigned height, so
 *      tall and short students have different horizontal reach — `crowdCapsuleFor`, and the JSON half reads those
 *      numbers out of the shipped pack rather than repeating a literal;
 *   2. a player who moves further in one tick than a body is wide cannot pass through a student — the pair test is
 *      against the swept capsule, so contact is found from the segment travelled, not from the tick's endpoints;
 *   3. a resolved contact displaces the member and nothing else — every pose the system is handed is frozen, the player
 *      pose is read once per tick whatever the member count, and the player's own state is identical after contact;
 *   4. the displacement is bounded by one body-width — the deepest overlap there is (an axis lying on the travel
 *      segment) pushes by exactly `r_member + r_player + epsilon`, which is the bound itself;
 *   5. resolution happens in the sim state, not as Rapier crowd bodies — the half provable here is the static half: no
 *      `applyImpulse`, no `ColliderDesc`, no `@rbr2/physics` in `crowd/`. The other half is in
 *      `test/crowd-boot-render.test.ts`: `crowdCount === 1`, and a Rapier hash that does not move when a student is
 *      shouldered along;
 *   6. a pushed member's authored `route` positions and lane offsets are unchanged and only its `contactOffsetMetres`
 *      moves — the differential stage near the end runs one seed with the player in the corridor and out of it;
 *   7. a single contact episode produces exactly one bump event, and recovery does not oscillate — held contact barks
 *      once, the glide home refuses every candidate that would re-enter the player, and the offset is monotone.
 *
 * The gate's "visible in boot with N students walking into and around the player" is the browser gate; its provable
 * half lives in `test/crowd-boot-render.test.ts` (a player capsule stood in the crowd's path, the overlay's bump count
 * incremented, and `playerContactCount === 1`).
 *
 * Stage conventions, because a contact test is only as good as its numbers. The route runs north (+z) and is long
 * enough that nobody arrives during a test. The walk speed is the shipped `CROWD_WALK_SPEED_MPS` at a 1/60 s tick — 2 cm
 * a step, a third of a body — so members move in small measured increments. `arrivalWindowSeconds: 0` releases the whole
 * batch on the first tick so geometry, not the release schedule, decides what touches. The fixture stance is
 * `0.40 / 0.55` and deliberately **not** `CROWD_STANCE_FALLBACK`'s `0.35 / 0.50`: a test that passed by falling back
 * would still be green, and one written against the fallback cannot tell a wired stance from no stance at all.
 */

import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import type { Vector3 } from "@rbr2/shared";
import {
  createCrowdSystem,
  crowdIdPrefixFor,
  type CrowdBump,
  type CrowdMember,
  type CrowdPlayerPose,
  type CrowdPlayerSource,
  type CrowdSystem,
} from "./crowd-system.js";
import {
  CROWD_STANCE_FALLBACK,
  crowdCapsuleFor,
  crowdCapsuleSweep,
  crowdColliderShape,
  crowdPairGap,
  crowdPairSeparation,
  type CrowdCapsule,
  type CrowdStance,
  type SweptCrowdCapsule,
} from "./contact.js";
import {
  CROWD_CONTACT_EPSILON_METRES,
  CROWD_CONTACT_RELEASE_METRES,
  CROWD_CONTACT_RECOVERY_METRES_PER_SECOND,
  CROWD_WALK_SPEED_MPS,
  crowdVariantSeedFor,
} from "./tuning.js";

const here = path.dirname(fileURLToPath(import.meta.url));

/** Neither the fallback nor a shipped record: see the header for why that matters. */
const STANCE: CrowdStance = { capsuleRadiusMetres: 0.4, capsuleHalfHeightMetres: 0.55 };
/** Roger's authored stance (`char.roger`), which is also `PLAYER_CAPSULE` — the pair's other half. */
const PLAYER: CrowdStance = { capsuleRadiusMetres: 0.35, capsuleHalfHeightMetres: 0.6 };
/** Member and player standing beside each other touch at this ground-plane axis distance. */
const TOUCH_METRES = STANCE.capsuleRadiusMetres + PLAYER.capsuleRadiusMetres;
/** One body-width plus the margin: the largest push the rule is allowed to produce. */
const BODY_WIDTH_METRES = TOUCH_METRES + CROWD_CONTACT_EPSILON_METRES;

const TICK_SECONDS = 1 / 60;
/** 2 cm — a third of a body, so a member moves in small measured increments. */
const WALK_PER_TICK = CROWD_WALK_SPEED_MPS * TICK_SECONDS;
/** A long, straight, northbound corridor: no arrival and no turns, so only contact moves a member. */
const ROUTE: readonly Vector3[] = [
  { x: 0, y: 0, z: 0 },
  { x: 0, y: 0, z: 400 },
];
/** The first member's lane: `CROWD_LANE_PATTERN[0]` is the shared centre lane, so its offset is zero. */
const LANE_X = 0;
/** Far enough east that nothing is in contact, and still a short step from the corridor. */
const OFF_STAGE_X = 25;

const zero = (): Vector3 => ({ x: 0, y: 0, z: 0 });
/** A member capsule at rest at `(x, 0, 0)`, sized by the fixture stance at `scale`. */
function memberCapsule(x: number, scale = 1, y = 0): CrowdCapsule {
  return crowdCapsuleFor(STANCE, scale, { x, y, z: 0 });
}
/** A capsule that did not travel: `from` and `to` coincide, which is the instant case. */
function atRest(capsule: CrowdCapsule): SweptCrowdCapsule {
  return crowdCapsuleSweep(capsule, capsule.base);
}
/** The player's capsule stood at a ground point. */
function playerCapsule(x: number, z: number, y = 0): CrowdCapsule {
  return crowdCapsuleFor(PLAYER, 1, { x, y, z });
}
const magnitude = (vector: Vector3): number => Math.hypot(vector.x, vector.z);
const finite = (vector: Vector3): boolean => [vector.x, vector.y, vector.z].every((value) => Number.isFinite(value));

/**
 * A source file with its comment lines removed. The "no Rapier crowd bodies" gate is about what the code calls, and
 * `contact.ts` spends its header naming the solver vocabulary it deliberately does *not* use — scanning prose would
 * fail the very gate the prose documents.
 */
function codeOf(...segments: string[]): string {
  return readFileSync(path.resolve(here, ...segments), "utf8")
    .split("\n")
    .filter((line) => !/^\s*(?:\/\/|\*|\/\*)/.test(line))
    .join("\n");
}

describe("crowdCapsuleFor — D-762's sizing rule, and D2's uniform scale", () => {
  it("is a uniform stance × heightScale scale, not a squash", () => {
    const at = (scale: number): CrowdCapsule => crowdCapsuleFor(STANCE, scale, zero());

    // Both dimensions, the same factor: a 0.85 student is a smaller person rather than a flattened one.
    for (const scale of [0.85, 0.9, 1, 1.05]) {
      expect(at(scale).radiusMetres).toBeCloseTo(STANCE.capsuleRadiusMetres * scale, 12);
      expect(at(scale).halfHeightMetres).toBeCloseTo(STANCE.capsuleHalfHeightMetres * scale, 12);
    }

    // The tell for D2 specifically: the width-to-height ratio is scale-invariant. Scaling only the half-height — the
    // reading this rule rejects — keeps every student's reach the same and moves this ratio.
    const girth = (capsule: CrowdCapsule): number => capsule.radiusMetres / capsule.halfHeightMetres;
    expect(girth(at(0.85))).toBeCloseTo(girth(at(1)), 12);
    expect(girth(at(1.05))).toBeCloseTo(girth(at(1)), 12);

    // It is the stance that is scaled, not a constant in disguise: Roger's stance gives Roger's body.
    expect(crowdCapsuleFor(PLAYER, 1, zero()).radiusMetres).toBeCloseTo(PLAYER.capsuleRadiusMetres, 12);
  });

  it("makes a taller student stop an approach further out than a shorter one", () => {
    // The exit gate's "tall and short students have different horizontal reach", in the shipped menu's own factors.
    const tall = crowdCapsuleFor(STANCE, 1.05, zero());
    const short = crowdCapsuleFor(STANCE, 0.85, zero());
    expect(tall.radiusMetres).toBeGreaterThan(short.radiusMetres);
    expect(tall.radiusMetres - short.radiusMetres).toBeCloseTo(0.2 * STANCE.capsuleRadiusMetres, 12);

    // And the reach is lived rather than merely stored: a player standing 0.73 m east is inside the tall variant and
    // clear of the short one. The pair test reads the scaled radius, so the height menu is contact-relevant.
    const east = 0.73;
    expect(crowdPairGap(tall, atRest(playerCapsule(east, 0)))).toBeLessThan(0);
    expect(crowdPairGap(short, atRest(playerCapsule(east, 0)))).toBeGreaterThan(0);
  });

  it("sizes the shipped bodies off the shipped pack", () => {
    // The gate names `char.generic_student*`, so the numbers are read out of the pack the crowd is drawn from rather
    // than asserted against a copy of it.
    const pack = JSON.parse(
      readFileSync(path.resolve(here, "../../../content/json/characters/generic_students.json"), "utf8"),
    ) as { characters: { id: string; stance?: Record<string, number> }[] };
    const students = pack.characters.filter((record) => record.id.startsWith("char.generic_student"));
    expect(students.length).toBeGreaterThan(0);

    for (const record of students) {
      const stance = record.stance as unknown as CrowdStance;
      expect(stance.capsuleRadiusMetres).toBeGreaterThan(0);
      expect(stance.capsuleHalfHeightMetres).toBeGreaterThan(0);
      const scaled = crowdCapsuleFor(stance, 1.05, zero());
      expect(scaled.radiusMetres).toBeCloseTo(stance.capsuleRadiusMetres * 1.05, 12);
      expect(scaled.halfHeightMetres).toBeCloseTo(stance.capsuleHalfHeightMetres * 1.05, 12);
    }

    // The fallback is a shipped student's own numbers rather than an invented body — so a pack whose stance cannot be
    // read still gets "the authored crowd", and boot's fallback path is this object rather than a copy of it.
    expect(CROWD_STANCE_FALLBACK).toEqual({
      capsuleRadiusMetres: students[0]!.stance!.capsuleRadiusMetres,
      capsuleHalfHeightMetres: students[0]!.stance!.capsuleHalfHeightMetres,
    });
  });

  it("degrades to a body someone can bump into rather than to nothing", () => {
    // Both inputs come from outside the sim — a pack and a seed-dealt height — and a zero-radius capsule could never be
    // contacted, which would delete a member from the contact set silently.
    const brokenStance = { capsuleRadiusMetres: 0, capsuleHalfHeightMetres: Number.NaN } as unknown as CrowdStance;
    expect(crowdCapsuleFor(brokenStance, 1, zero()).radiusMetres).toBe(CROWD_STANCE_FALLBACK.capsuleRadiusMetres);
    expect(crowdCapsuleFor(brokenStance, 1, zero()).halfHeightMetres).toBe(
      CROWD_STANCE_FALLBACK.capsuleHalfHeightMetres,
    );

    for (const scale of [0, -1, Number.NaN, Number.POSITIVE_INFINITY]) {
      expect(crowdCapsuleFor(STANCE, scale, zero()).radiusMetres).toBe(STANCE.capsuleRadiusMetres);
      expect(crowdCapsuleFor(STANCE, scale, zero()).halfHeightMetres).toBe(STANCE.capsuleHalfHeightMetres);
    }

    // The base is copied, not adopted: a caller that reuses its own route point cannot have the capsule move under it.
    const origin = { x: 1, y: 2, z: 3 };
    expect(crowdCapsuleFor(STANCE, 1, origin).base).toEqual(origin);
    expect(crowdCapsuleFor(STANCE, 1, origin).base).not.toBe(origin);
  });
});

describe("crowdColliderShape — the descriptor AUTH-003 is meant to reuse", () => {
  it("is the shared capsule arm, with no new kind and no second formula", () => {
    const capsule = memberCapsule(0, 1.05);
    // `packages/shared`'s `{ kind: "capsule"; halfHeight; radius }` arm (`physics.ts:26-29`), which `addBody` and
    // `queryShape` already accept: D-762's "the same colliderDesc factories" needs no shared edit and no new kind.
    expect(crowdColliderShape(capsule)).toEqual({
      kind: "capsule",
      halfHeight: capsule.halfHeightMetres,
      radius: capsule.radiusMetres,
    });
    // One rule, one set of numbers — the monitor's body cannot drift from a student's because there is nothing to drift.
    const short = crowdColliderShape(memberCapsule(0, 0.85));
    if (short.kind !== "capsule") throw new Error(`expected a capsule descriptor, got ${short.kind}`);
    expect(short.radius).toBeCloseTo(STANCE.capsuleRadiusMetres * 0.85, 12);
  });
});

describe("crowdPairSeparation / crowdPairGap — the pair test", () => {
  it("is not contact when the pair is a body apart, nor when it is exactly touching", () => {
    const member = memberCapsule(0);
    expect(crowdPairGap(member, atRest(playerCapsule(TOUCH_METRES + 0.3, 0)))).toBeCloseTo(0.3, 12);
    expect(crowdPairSeparation(member, atRest(playerCapsule(TOUCH_METRES + 0.3, 0)))).toBeNull();

    // The boundary is strict (`gap >= 0` is "no push"), so a pair that has just been separated to touch needs nothing —
    // which is what stops the next tick silently re-opening the contact it has just closed.
    expect(crowdPairGap(member, atRest(playerCapsule(TOUCH_METRES, 0)))).toBeCloseTo(0, 12);
    expect(crowdPairSeparation(member, atRest(playerCapsule(TOUCH_METRES, 0)))).toBeNull();
  });

  it("pushes out along the line between the axes, to just outside touching", () => {
    const member = memberCapsule(0);
    const player = atRest(playerCapsule(0.5, 0));
    const overlap = TOUCH_METRES - 0.5;
    const push = crowdPairSeparation(member, player)!;
    expect(finite(push)).toBe(true);
    // Away from the player — she is west of him, so the push is west — and flat: nothing lifts off the ground plane.
    expect(push.x).toBeCloseTo(-overlap - CROWD_CONTACT_EPSILON_METRES, 12);
    expect(push.z).toBeCloseTo(0, 12);
    expect(push.y).toBe(0);

    // Applying it ends the overlap and leaves the pair `epsilon` apart, which is what makes the next tick quiet.
    const moved = memberCapsule(member.base.x + push.x);
    expect(crowdPairGap(moved, player)).toBeCloseTo(CROWD_CONTACT_EPSILON_METRES, 9);
    expect(crowdPairSeparation(moved, player)).toBeNull();
  });

  it("is bounded by one body-width however deep the overlap is", () => {
    // The deepest overlap the geometry allows is the member's axis lying on the player's travel segment, so the bound
    // `r_member + r_player + epsilon` is not a clamp but the size of the worst case — the exit gate's "no shove across
    // the corridor". Both probes below are that deep, by different routes, and push the same distance.
    const member = memberCapsule(0);
    const acrossTheCorridor = crowdCapsuleSweep(playerCapsule(0, -2), playerCapsule(0, 2).base);
    const headOn = crowdCapsuleSweep(playerCapsule(0.35, 0), playerCapsule(0, 0).base);

    const shove = crowdPairSeparation(member, acrossTheCorridor, { fallbackNormal: { x: -1, z: 0 } })!;
    expect(finite(shove)).toBe(true);
    expect(magnitude(shove)).toBeCloseTo(BODY_WIDTH_METRES, 9);
    expect(shove.x).toBeCloseTo(-BODY_WIDTH_METRES, 9);
    expect(shove.z).toBeCloseTo(0, 9);
    expect(shove.y).toBe(0);

    for (const player of [headOn, acrossTheCorridor, atRest(playerCapsule(0.01, 0))]) {
      const push = crowdPairSeparation(member, player, { fallbackNormal: { x: 1, z: 0 } });
      if (push !== null) expect(magnitude(push)).toBeLessThanOrEqual(BODY_WIDTH_METRES + 1e-9);
    }
    // An ordinary overlap is pushed by its own depth rather than reaching for the maximum.
    expect(magnitude(crowdPairSeparation(member, atRest(playerCapsule(0.5, 0)))!)).toBeLessThan(BODY_WIDTH_METRES);
  });

  it("takes the caller's normal when the axes coincide, and a perpendicular of travel otherwise", () => {
    const member = memberCapsule(0);
    // A player who ran straight over her: the outward normal has nothing to inherit from the geometry, so the caller's
    // fallback decides — which is how the sim keeps a co-axial pair reproducible rather than arbitrary.
    const run = crowdCapsuleSweep(playerCapsule(0, 1), playerCapsule(0, -1).base);
    expect(crowdPairSeparation(member, run, { fallbackNormal: { x: 0, z: -1 } })!.z).toBeCloseTo(
      -BODY_WIDTH_METRES,
      9,
    );
    // With no fallback the perpendicular of travel takes it: a player running due north pushes her east.
    expect(crowdPairSeparation(member, run)!.x).toBeCloseTo(BODY_WIDTH_METRES, 9);
    // And when even the travel has no direction, the +x basis keeps the push finite and non-zero rather than null.
    const lastResort = crowdPairSeparation(member, atRest(playerCapsule(0, 0)), { fallbackNormal: { x: 0, z: 0 } })!;
    expect(finite(lastResort)).toBe(true);
    expect(magnitude(lastResort)).toBeCloseTo(BODY_WIDTH_METRES, 9);
  });

  it("catches a player who crosses a body inside one tick", () => {
    // The tunnelling case the gate names. Roger covers 0.087 m at a run in one 1/60 s tick and more on a larger
    // `maxSubsteps` delta; both of this player's tick *endpoints* are five metres from her, so a pair test written
    // against an instant would report no contact on every tick of the pass. The segment is what finds it.
    const lateral = 0.36;
    const member = memberCapsule(lateral);
    const from = playerCapsule(0, -5);
    const to = playerCapsule(0, 5);
    for (const instant of [from, to]) {
      expect(crowdPairGap(member, atRest(instant))).toBeGreaterThan(4);
      expect(crowdPairSeparation(member, atRest(instant))).toBeNull();
    }

    const swept = crowdCapsuleSweep(to, from.base);
    expect(crowdPairGap(member, swept)).toBeLessThan(0);
    const push = crowdPairSeparation(member, swept)!;
    expect(finite(push)).toBe(true);
    // The push answers the deepest point of the pass — the middle of the segment — not the endpoints it started from.
    expect(magnitude(push)).toBeCloseTo(TOUCH_METRES - lateral + CROWD_CONTACT_EPSILON_METRES, 9);
    expect(push.x).toBeCloseTo(TOUCH_METRES - lateral + CROWD_CONTACT_EPSILON_METRES, 9);

    // Dead centre is the same finding, and reaches the bound.
    expect(
      magnitude(crowdPairSeparation(memberCapsule(0), crowdCapsuleSweep(to, from.base))!),
    ).toBeCloseTo(BODY_WIDTH_METRES, 9);
  });

  it("is not contact when the vertical spans miss, and the gap says so", () => {
    // A student on the stairs above him: the volumes cannot meet, so she is never shoved sideways for his benefit — and
    // the signed gap reports `+Infinity` rather than "far apart", which is what keeps the system's release rule honest.
    const memberHeight = 2 * STANCE.capsuleRadiusMetres + 2 * STANCE.capsuleHalfHeightMetres;
    const member = memberCapsule(0);
    const below = atRest(playerCapsule(0, 0, memberHeight));
    expect(crowdPairGap(member, below)).toBe(Number.POSITIVE_INFINITY);
    expect(crowdPairSeparation(member, below)).toBeNull();

    // Co-axial, and still nothing: this is the case a large finite stand-in would get wrong by shoving her east.
    expect(crowdPairSeparation(memberCapsule(0), atRest(playerCapsule(0, 0, memberHeight)))).toBeNull();

    // One centimetre of span overlap is enough to be contact — the cheap solid-span test errs toward contacting on a
    // staircase, which is the safe direction for a rule whose whole job is "do not walk through people".
    expect(crowdPairGap(memberCapsule(0), atRest(playerCapsule(0, 0, memberHeight - 0.01)))).toBeLessThan(0);
  });

  it("signs the gap so a release is a distance rather than a tick", () => {
    const member = memberCapsule(0);
    expect(crowdPairGap(member, atRest(playerCapsule(0.4, 0)))).toBeLessThan(0); // overlapping
    expect(crowdPairGap(member, atRest(playerCapsule(TOUCH_METRES, 0)))).toBeCloseTo(0, 12); // touching
    expect(crowdPairGap(member, atRest(playerCapsule(TOUCH_METRES + 0.01, 0)))).toBeCloseTo(0.01, 12); // apart
    // The release distance the system reads to end an episode sits between the two thresholds it has to tell apart:
    // wider than the separation margin (a pushed pair is `epsilon` apart, not released) and narrower than a body.
    expect(CROWD_CONTACT_RELEASE_METRES).toBeGreaterThan(CROWD_CONTACT_EPSILON_METRES);
    expect(CROWD_CONTACT_RELEASE_METRES).toBeLessThan(TOUCH_METRES);
  });

  it("keeps its own epsilon away from the caller's", () => {
    // A test may probe the boundary with its own margin; omitting it must land on the shipped constant, or the pair
    // maths here and the pair maths in the sim become two rules under one name.
    const member = memberCapsule(0);
    const player = atRest(playerCapsule(TOUCH_METRES - 0.01, 0));
    const shipped = crowdPairSeparation(member, player)!;
    expect(magnitude(shipped)).toBeCloseTo(0.01 + CROWD_CONTACT_EPSILON_METRES, 12);
    const wider = crowdPairSeparation(member, player, { epsilonMetres: 0.05 })!;
    expect(magnitude(wider) - magnitude(shipped)).toBeCloseTo(0.05 - CROWD_CONTACT_EPSILON_METRES, 12);
    // A nonsense margin is ignored rather than honoured: a negative one would separate the pair *into* an overlap.
    expect(magnitude(crowdPairSeparation(member, player, { epsilonMetres: -5 })!)).toBeCloseTo(magnitude(shipped), 12);
    expect(magnitude(crowdPairSeparation(member, player, { epsilonMetres: Number.NaN })!)).toBeCloseTo(
      magnitude(shipped),
      12,
    );
  });
});

/**
 * A player the test drives by hand: exactly one pose per tick, frozen so a system that wrote to it would throw rather
 * than corrupt the pose the next pair test reads, and keeping every pose it handed out so the test can check afterwards
 * that nobody wrote to it either.
 */
interface FakePlayer {
  readonly source: CrowdPlayerSource;
  /** How many times the system called `pose()` — one per tick is the promise. */
  reads(): number;
  /** The ground point of the pose last handed out, or `null` when the player is despawned. */
  standing(): Vector3 | null;
  stand(x: number, z: number, y?: number): void;
  /** North by `metres` from where he stands, keeping his east offset — the lockstep walk of the held-contact tests. */
  stepNorth(metres: number): void;
  /** Hand out `null` from here on: the player left the zone, and the sim has no body to test against. */
  despawn(): void;
  /** Every pose handed out, with the numbers it was built from: `untouched()` compares the two. */
  handedOut(): readonly CrowdPlayerPose[];
  untouched(): boolean;
}

function fakePlayer(x = OFF_STAGE_X, z = 0, y = 0): FakePlayer {
  let standing: Vector3 | null = { x, y, z };
  let readCount = 0;
  const poses: { readonly pose: CrowdPlayerPose; readonly echo: CrowdPlayerPose }[] = [];
  return {
    source: {
      pose(): CrowdPlayerPose | null {
        readCount += 1;
        if (standing === null) return null;
        // Frozen: `apps/web`'s `CrowdPlayerPose` is a fresh object every tick and the sim must not edit it.
        const pose = Object.freeze({
          groundPoint: Object.freeze({ ...standing }),
          radiusMetres: PLAYER.capsuleRadiusMetres,
          halfHeightMetres: PLAYER.capsuleHalfHeightMetres,
        });
        poses.push({ pose, echo: structuredClone(pose) });
        return pose;
      },
    },
    reads: () => readCount,
    standing: () => (standing === null ? null : { ...standing }),
    stand(nextX: number, nextZ: number, nextY = 0) {
      standing = { x: nextX, y: nextY, z: nextZ };
    },
    stepNorth(metres: number) {
      if (standing === null) return;
      standing = { ...standing, z: standing.z + metres };
    },
    despawn() {
      standing = null;
    },
    handedOut: () => poses.map((entry) => entry.pose),
    untouched: () =>
      poses.every(
        ({ pose, echo }) =>
          pose.groundPoint.x === echo.groundPoint.x &&
          pose.groundPoint.y === echo.groundPoint.y &&
          pose.groundPoint.z === echo.groundPoint.z &&
          pose.radiusMetres === echo.radiusMetres &&
          pose.halfHeightMetres === echo.halfHeightMetres,
      ),
  };
}

interface StageOptions {
  readonly targetCount?: number;
  readonly crowdStance?: CrowdStance;
  readonly route?: readonly Vector3[];
  /** `null` builds a system with no player at all — the half of the seam that must invent nothing. */
  readonly player?: FakePlayer | null;
  readonly variantPool?: readonly string[];
}

interface Stage {
  readonly system: CrowdSystem;
  readonly player: FakePlayer | null;
  readonly bumps: CrowdBump[];
  readonly barks: number[];
  ticks(): number;
  tick(count?: number): void;
  member(index?: number): CrowdMember;
}

/**
 * A crowd walking a long straight corridor, with a hand-driven player beside it. The stance is the fixture's, so every
 * number a test asserts is one the test can see; `variantPool` is opt-in because the contact tests need neither bodies
 * nor the twins that follow from a pool of three.
 */
function stage(options: StageOptions = {}): Stage {
  const player = options.player === null ? null : (options.player ?? fakePlayer());
  const bumps: CrowdBump[] = [];
  const barks: number[] = [];
  let tickCount = 0;
  const system = createCrowdSystem({
    targetCount: options.targetCount ?? 1,
    arrivalWindowSeconds: 0,
    priority: "boot",
    route: options.route ?? ROUTE,
    idPrefix: crowdIdPrefixFor("zone.contact_stage"),
    crowdStance: options.crowdStance ?? STANCE,
    ...(options.variantPool === undefined ? {} : { variantPool: options.variantPool }),
    variantSeed: crowdVariantSeedFor("zone.contact_stage"),
    ...(player === null ? {} : { player: player.source }),
    onBump: (bump) => {
      bumps.push(bump);
    },
  });
  return {
    system,
    player,
    bumps,
    barks,
    ticks: () => tickCount,
    tick(count = 1) {
      for (let index = 0; index < count; index += 1) {
        system.tick(TICK_SECONDS);
        tickCount += 1;
        if (system.snapshot().bumped.length > 0) barks.push(tickCount);
      }
    },
    member: (index = 0) => system.snapshot().members[index]!,
  };
}

/** The distance across the corridor between a member's lane and the player, read off their own lane positions. */
function acrossCorridor(member: CrowdMember, playerGround: Vector3 | null): number {
  if (playerGround === null) return Number.POSITIVE_INFINITY;
  return Math.hypot(member.lanePosition.x - playerGround.x, member.lanePosition.z - playerGround.z);
}

/** Stand the player inside a member's reach, beside her, and open the episode. */
function stepInBeside(rig: Stage, eastOffset = 0.3): void {
  const here = rig.member().lanePosition;
  rig.player!.stand(here.x + eastOffset, here.z);
  rig.tick();
}

describe("one bump per contact episode (D-763)", () => {
  it("shoulders a student along for a second and barks exactly once", () => {
    const rig = stage();
    rig.tick(2); // the player is off-stage east; she is walking her lane
    const before = rig.member();
    expect(before.contactOffsetMetres).toBe(0);
    expect(before.inContact).toBe(false);

    stepInBeside(rig);
    expect(rig.bumps).toHaveLength(1);
    expect(rig.system.snapshot().bumpCount).toBe(1);

    // Then walk with her at her own pace for a second. The pair is inside reach on every one of those ticks and the push
    // leaves only `epsilon` of daylight between them — well under the release distance — so the episode holds.
    const offsets: number[] = [];
    const still: number[] = [];
    const across: number[] = [];
    for (let step = 0; step < 60; step += 1) {
      rig.player!.stepNorth(WALK_PER_TICK);
      rig.tick();
      const member = rig.member();
      offsets.push(member.contactOffsetMetres);
      across.push(acrossCorridor(member, rig.player!.standing()));
      if (!member.inContact) still.push(step);
      // Gate 6, checked on every tick of the shove: the authored route and the lane never feel the contact.
      expect(member.position.x).toBe(0);
      expect(member.position.y).toBe(0);
      expect(member.laneOffsetMetres).toBe(0);
    }

    expect(rig.bumps).toHaveLength(1);
    expect(rig.barks).toEqual([3]); // one entry per barking tick, and only the tick the episode opened on
    expect(rig.system.snapshot().bumpCount).toBe(1);
    expect(still).toEqual([]);

    // One push and then flat. A recovery that ignored the player would show as a glide to zero; a recovery that re-entered
    // him and got pushed out again — the sawtooth the exit gate names — would show as offsets that breathe.
    expect(Math.min(...offsets)).toBeCloseTo(offsets[0]!, 12);
    expect(Math.max(...offsets)).toBeCloseTo(offsets[0]!, 12);
    expect(offsets[0]!).toBeGreaterThan(0);
    expect(offsets[0]!).toBeLessThanOrEqual(BODY_WIDTH_METRES + 1e-9); // gate 4: bounded by a body-width

    // Held inside the release band, which is why the episode never closes while he walks with her.
    expect(Math.max(...across)).toBeLessThan(TOUCH_METRES + CROWD_CONTACT_RELEASE_METRES);
    // And she has kept walking her route at the shipped pace throughout.
    expect(rig.member().position.z).toBeCloseTo(63 * WALK_PER_TICK, 9);
  });

  it("names the member, her ground point, and the closing speed between them", () => {
    const rig = stage();
    rig.tick(2);
    const player = rig.player!;
    // Due north of her in her own lane, walking south at the crowd's own pace: a head-on meeting, so the closing speed is
    // two walkers coming together rather than a teleport in from off-stage.
    player.stand(LANE_X, rig.member().lanePosition.z + 3);
    for (let step = 0; step < 200 && rig.bumps.length === 0; step += 1) {
      player.stepNorth(-WALK_PER_TICK);
      rig.tick();
    }
    expect(rig.bumps).toHaveLength(1);
    const bump = rig.bumps[0]!;
    expect(bump.memberId).toBe(rig.member().id);

    // The published ground point is where she stands on the tick the episode opened — route position plus lane shift, with
    // no contact offset in it yet, because it is the position the push is applied *to*.
    const landed = rig.member();
    expect(bump.position).toEqual({
      x: landed.position.x + landed.laneOffsetMetres,
      y: 0,
      z: landed.position.z,
    });
    expect(bump.position).not.toBe(landed.position); // a copy: a consumer cannot reach into the member's state
    // Both of them covering the shipped walk speed toward the other, measured on the ground plane per tick.
    expect(bump.speedMps).toBeCloseTo(2 * CROWD_WALK_SPEED_MPS, 9);

    // A body with no previous tick has no measured closing speed: the player stands on the first waypoint and a student is
    // admitted into him. She is contacted, and nothing about the meeting is measurable.
    const parked = stage();
    parked.player!.stand(LANE_X, 0);
    parked.tick(2);
    expect(parked.bumps).toHaveLength(1);
    expect(parked.bumps[0]!.speedMps).toBe(0);
    expect(parked.member().inContact).toBe(true);
  });

  it("closes an episode at the release distance, so the next touch is a new bump", () => {
    const rig = stage();
    rig.tick(2);
    stepInBeside(rig);
    for (let step = 0; step < 30; step += 1) {
      rig.player!.stepNorth(WALK_PER_TICK);
      rig.tick();
    }
    expect(rig.bumps).toHaveLength(1);
    expect(rig.member().inContact).toBe(true);

    // He steps out — three metres east, many times the release distance — and keeps walking with her.
    for (let step = 0; step < 30; step += 1) {
      rig.player!.stand(rig.member().lanePosition.x + 3, rig.member().lanePosition.z);
      rig.tick();
    }
    expect(rig.member().inContact).toBe(false);
    expect(rig.bumps).toHaveLength(1); // leaving her alone is not a bump

    // He steps back in. Same student, new episode: one more bump, and no more than one.
    stepInBeside(rig);
    expect(rig.bumps).toHaveLength(2);
    expect(rig.barks).toHaveLength(2);
    expect(rig.member().inContact).toBe(true);
    for (let step = 0; step < 20; step += 1) {
      rig.player!.stepNorth(WALK_PER_TICK);
      rig.tick();
    }
    expect(rig.bumps).toHaveLength(2);
    expect(rig.system.snapshot().bumpCount).toBe(2);
  });
});

describe("the player seam (D-762: the sim resolves it, the shell only describes the player)", () => {
  it("invents no contact when the system was given no player at all", () => {
    const rig = stage({ targetCount: 6, player: null });
    rig.tick(120);
    expect(rig.bumps).toEqual([]);
    expect(rig.system.snapshot().bumpCount).toBe(0);
    expect(rig.system.snapshot().members.length).toBeGreaterThan(1); // the crowd ran; only the player was missing
    for (const member of rig.system.snapshot().members) {
      expect(member.inContact).toBe(false);
      // `contactOffsetMetres` is the published field a push moves (`crowd-system.ts:124-132`): it stays at zero, and the
      // point the shell draws is therefore the lane point and nothing else.
      expect(member.contactOffsetMetres).toBe(0);
      expect(finite(member.lanePosition)).toBe(true);
    }
  });

  it("treats a malformed player pose as no player rather than as a body at the origin", () => {
    // `apps/web`'s source already refuses to hand out a non-finite transform, and the sim does not take that on faith: a
    // NaN pose must not become "a player at the origin" (which would shove half the corridor) nor poison a member's
    // state. It must not latch either — a pose nobody can place is dropped before it is recorded as this tick's position,
    // so one bad frame costs one tick rather than the rest of the run.
    const player = fakePlayer();
    const rig = stage({ targetCount: 1, player });
    rig.tick(2);
    player.stand(Number.NaN, Number.NaN, Number.NaN);
    rig.tick(3);
    expect(rig.bumps).toEqual([]);
    for (const member of rig.system.snapshot().members) {
      expect(member.inContact).toBe(false);
      expect(member.contactOffsetMetres).toBe(0);
      expect(finite(member.position)).toBe(true);
      expect(finite(member.lanePosition)).toBe(true);
    }
    // And the crowd recovers when the pose comes back finite: the seam is per-tick, not a latch. He arrives from the last
    // pose the sim could place, so his body is swept the width of the corridor — which is what reaches her.
    player.stand(LANE_X + 0.3, rig.member().position.z);
    rig.tick(1);
    expect(rig.bumps).toHaveLength(1);
    expect(rig.member().inContact).toBe(true);
    expect(rig.member().contactOffsetMetres).toBeGreaterThan(0);
    expect(finite(rig.member().lanePosition)).toBe(true);
  });

  it("reads the player once a tick, whatever the crowd size, and never edits a pose", () => {
    const player = fakePlayer();
    const rig = stage({ targetCount: 6, player, variantPool: ["char.a", "char.b", "char.c"] });
    rig.tick(2);
    stepInBeside(rig);
    for (let step = 0; step < 20; step += 1) {
      player.stepNorth(WALK_PER_TICK);
      rig.tick();
    }
    expect(player.reads()).toBe(rig.ticks());
    expect(player.handedOut().length).toBe(rig.ticks());
    expect(player.untouched()).toBe(true);
    // Bodies and heights are the crowd's own; contact did not touch them.
    for (const member of rig.system.snapshot().members) {
      expect(member.bodyAssetId).toBeTruthy();
      expect(member.heightScale).toBeGreaterThan(0);
    }
  });
});

describe("recovery (D-763: the pushed member returns to its lane without oscillating)", () => {
  /** Open an episode, hold the contact for `holdTicks`, and report the offset it produced. */
  function pushed(rig: Stage, holdTicks = 2): number {
    rig.tick(2);
    stepInBeside(rig);
    for (let step = 0; step < holdTicks; step += 1) {
      rig.player!.stepNorth(WALK_PER_TICK);
      rig.tick();
    }
    return rig.member().contactOffsetMetres;
  }

  it("refuses every glide candidate that would put a member back inside the player", () => {
    const rig = stage();
    const offset = pushed(rig, 2);
    expect(offset).toBeGreaterThan(0);

    // He keeps walking with her. Every tick the glide proposes a step back towards her lane, and every one of those
    // candidates is inside him, so the offset holds — this is the refusal, not a coincidence of timing.
    const offsets: number[] = [];
    for (let step = 0; step < 40; step += 1) {
      rig.player!.stepNorth(WALK_PER_TICK);
      rig.tick();
      offsets.push(rig.member().contactOffsetMetres);
      expect(rig.member().inContact).toBe(true);
    }
    expect(Math.max(...offsets)).toBeCloseTo(offset, 12);
    expect(Math.min(...offsets)).toBeCloseTo(offset, 12);

    // The refusal stated in the pair maths rather than in a trace: where she stands now clears him, and where her lane
    // says she should stand does not — which is precisely the candidate the glide turned down.
    const member = rig.member();
    const standing = rig.player!.standing()!;
    const player = atRest(playerCapsule(standing.x, standing.z));
    const shoved = crowdCapsuleFor(STANCE, member.heightScale, {
      x: member.lanePosition.x,
      y: 0,
      z: member.lanePosition.z,
    });
    const home = crowdCapsuleFor(STANCE, member.heightScale, {
      x: member.position.x + member.laneOffsetMetres,
      y: 0,
      z: member.position.z,
    });
    expect(crowdPairGap(shoved, player)).toBeGreaterThanOrEqual(0);
    expect(crowdPairGap(home, player)).toBeLessThan(0);
    expect(rig.bumps).toHaveLength(1);
  });

  it("glides her home at the published rate once he has left her alone", () => {
    const rig = stage();
    pushed(rig, 2);
    const perTick = CROWD_CONTACT_RECOVERY_METRES_PER_SECOND * TICK_SECONDS;

    // He steps five metres east and stands there. The episode does not close on that first tick — a swept capsule covers
    // where he stood at the start of the tick as well as where he ends it, so the stride out of the corridor still
    // reaches her — and the loop below spends that tick before any offset is measured.
    rig.player!.stand(rig.member().lanePosition.x + 5, rig.member().position.z);
    for (let guard = 0; guard < 10 && rig.member().inContact; guard += 1) rig.tick();
    expect(rig.member().inContact).toBe(false);

    const offsets: number[] = [rig.member().contactOffsetMetres];
    for (let step = 0; step < 200; step += 1) {
      rig.tick();
      offsets.push(rig.member().contactOffsetMetres);
    }

    // One step of the published rate per tick, never upwards, never past the lane.
    const start = offsets[0]!;
    expect(start).toBeGreaterThan(0);
    for (let step = 1; step < offsets.length; step += 1) {
      const from = offsets[step - 1]!;
      expect(offsets[step]!).toBeLessThanOrEqual(from);
      expect(from - offsets[step]!).toBeCloseTo(Math.min(from, perTick), 12);
    }
    expect(offsets[Math.ceil(start / perTick)]).toBe(0);
    expect(offsets[offsets.length - 1]).toBe(0);
    expect(rig.bumps).toHaveLength(1); // and a release, however clean, is not a bump
  });

  it("glides rather than snapping when the player despawns mid-episode", () => {
    const rig = stage();
    const offset = pushed(rig, 2);

    rig.player!.despawn();
    rig.tick(2);
    const gliding = rig.member().contactOffsetMetres;
    expect(gliding).toBeLessThan(offset); // she is on her way home
    expect(gliding).toBeGreaterThan(0); // and it is a glide, not a snap back to the authored lane
    expect(rig.member().inContact).toBe(false); // a player who is gone is not a body to be inside
    expect(rig.bumps).toHaveLength(1);

    rig.tick(200);
    expect(rig.member().contactOffsetMetres).toBe(0);
    // Back at the authored lane point: this student's lane is `CROWD_LANE_PATTERN[0]`, the centre lane with a zero
    // offset, so with the push gone the point the shell draws is exactly the route point CRWD-001's corridor test reads.
    expect(rig.member().lanePosition).toEqual(rig.member().position);
  });

  it("leaves a member's ids, route, lane, body and height untouched through a shove", () => {
    const pool = ["char.a", "char.b", "char.c"];
    const shovedRig = stage({ targetCount: 6, variantPool: pool });
    const cleanRig = stage({ targetCount: 6, variantPool: pool });
    shovedRig.tick(2);
    cleanRig.tick(2);

    // The differential: one corridor with the player shouldering students along it, one without, one seed. Anything the
    // contact leaked into — the route, the lane, the bodies, the ids — shows up here as a difference.
    shovedRig.player!.stand(
      shovedRig.member(1).lanePosition.x + 0.2,
      shovedRig.member(1).lanePosition.z,
    );
    for (let step = 0; step < 90; step += 1) {
      shovedRig.player!.stepNorth(WALK_PER_TICK);
      shovedRig.tick();
      cleanRig.tick();
    }

    expect(shovedRig.bumps.length).toBeGreaterThan(0);
    expect(shovedRig.system.entityIds()).toEqual(cleanRig.system.entityIds());
    const shoved = shovedRig.system.snapshot();
    const clean = cleanRig.system.snapshot();
    expect(shoved.members.length).toBe(clean.members.length);
    shoved.members.forEach((hit, index) => {
      const kept = clean.members[index]!;
      expect(hit.id).toBe(kept.id);
      expect(hit.position).toEqual(kept.position); // gate 6: the authored route never felt it
      expect(hit.lane).toBe(kept.lane);
      expect(hit.laneOffsetMetres).toBe(kept.laneOffsetMetres);
      expect(hit.yawRadians).toBe(kept.yawRadians);
      expect(hit.bodyAssetId).toBe(kept.bodyAssetId);
      expect(hit.heightScale).toBe(kept.heightScale);
      expect(hit.twinId).toBe(kept.twinId);
      // …and the only thing that may differ is the offset, which is what moves the rendered `lanePosition`.
      if (hit.contactOffsetMetres > 0) {
        expect(hit.lanePosition).not.toEqual(kept.lanePosition);
      } else {
        expect(hit.lanePosition).toEqual(kept.lanePosition);
      }
    });
    expect(shoved.members.some((member) => member.contactOffsetMetres > 0)).toBe(true);
    expect(clean.members.every((member) => member.contactOffsetMetres === 0)).toBe(true);
  });
});

/** Open exactly one episode and hold it, so a test sees one bump and no more. */
function oneEpisode(rig: Stage, holdTicks = 3): void {
  rig.tick(2);
  stepInBeside(rig);
  for (let step = 0; step < holdTicks; step += 1) {
    rig.player!.stepNorth(WALK_PER_TICK);
    rig.tick();
  }
}

/** Release the student, let her glide home, then walk back into her: a second episode, one bump. */
function anotherEpisode(rig: Stage): void {
  rig.player!.stand(rig.member().lanePosition.x + 5, rig.member().position.z);
  rig.tick(60);
  stepInBeside(rig);
  rig.player!.stepNorth(WALK_PER_TICK);
  rig.tick();
}

describe("the bump port (D-763: one bump per episode, and the listener set is the sim's own)", () => {
  it("calls the listener the system was built with, without any method subscription", () => {
    const rig = stage(); // the stage's only wiring is `options.onBump`
    oneEpisode(rig);
    expect(rig.bumps.map((bump) => bump.memberId)).toEqual([rig.member().id]);
    expect(rig.bumps.every((bump) => Number.isFinite(bump.speedMps))).toBe(true);
  });

  it("reports the episode on the snapshot of the tick that opened it, and on no other", () => {
    const rig = stage();
    rig.tick(2);
    stepInBeside(rig);
    // `bumped` is the ids that barked on the tick just ticked, and `bumpCount` the cumulative total — the pair the shell
    // renders as `crowd: … · N bumps` without keeping a counter of its own.
    expect(rig.system.snapshot().bumped).toEqual([rig.member().id]);
    expect(rig.system.snapshot().bumpCount).toBe(1);
    rig.tick(); // the next tick of the same episode is quiet, and the cumulative count does not move
    expect(rig.system.snapshot().bumped).toEqual([]);
    expect(rig.system.snapshot().bumpCount).toBe(1);
  });

  it("calls method listeners in subscription order, once each, on every episode", () => {
    const rig = stage();
    const heard: string[] = [];
    const offFirst = rig.system.onBump((bump) => heard.push(`first:${bump.memberId}`));
    rig.system.onBump((bump) => heard.push(`second:${bump.memberId}`));

    oneEpisode(rig);
    expect(heard).toEqual([`first:${rig.member().id}`, `second:${rig.member().id}`]);
    anotherEpisode(rig);
    expect(heard).toHaveLength(4);
    expect(rig.bumps).toHaveLength(2); // the option listener is a subscriber of its own, and hears all of them

    offFirst();
    anotherEpisode(rig);
    expect(heard.filter((entry) => entry.startsWith("first:"))).toHaveLength(2);
    expect(heard.filter((entry) => entry.startsWith("second:"))).toHaveLength(3);
  });

  it("keeps a throwing listener from costing the sim a tick, a push, or a subscriber", () => {
    // A barker that throws is a `AUTH-003`/`BARK-002` bug, not a sim bug. The error is deliberately not caught and
    // re-reported here — there is no logging seam to report it to — so it must not be able to reach the fixed loop.
    const rig = stage();
    const heard: string[] = [];
    rig.system.onBump(() => {
      throw new Error("a barker that cannot bark");
    });
    rig.system.onBump((bump) => heard.push(bump.memberId));

    expect(() => oneEpisode(rig)).not.toThrow();
    expect(heard).toEqual([rig.member().id]);
    expect(rig.bumps).toHaveLength(1); // the option listener subscribed before the thrower still heard it
    expect(rig.system.snapshot().bumpCount).toBe(1);
    expect(rig.member().contactOffsetMetres).toBeGreaterThan(0); // the push landed regardless of who barked
  });

  it("removes exactly the listener that unsubscribed, and tolerates being told twice", () => {
    const rig = stage();
    const heard: number[] = [];
    const off = rig.system.onBump(() => {
      heard.push(1);
    });
    oneEpisode(rig);
    expect(heard).toEqual([1]);

    off();
    off(); // idempotent: a component's teardown and a host's teardown can both hold the same handle
    anotherEpisode(rig);
    expect(heard).toEqual([1]);
    expect(rig.bumps).toHaveLength(2);
    expect(rig.system.snapshot().bumpCount).toBe(2);
  });

  it("does not let a listener that unsubscribes mid-delivery skip its neighbours", () => {
    const rig = stage();
    const heard: string[] = [];
    let offSecond: () => void = () => {};
    offSecond = rig.system.onBump((bump) => {
      heard.push(`second:${bump.memberId}`);
      offSecond(); // a one-shot barker that tears itself down on the way out
    });
    rig.system.onBump((bump) => heard.push(`third:${bump.memberId}`));

    oneEpisode(rig);
    expect(heard).toEqual([`second:${rig.member().id}`, `third:${rig.member().id}`]);
    heard.length = 0;

    anotherEpisode(rig);
    expect(heard).toEqual([`third:${rig.member().id}`]);
  });

  it("keeps working after every listener has gone", () => {
    const rig = stage();
    const counts: string[] = [];
    const offs = [0, 1, 2].map((index) => rig.system.onBump(() => counts.push(`l${index}`)));
    oneEpisode(rig);
    expect(counts).toEqual(["l0", "l1", "l2"]);

    offs.forEach((off) => off());
    anotherEpisode(rig);
    expect(counts).toEqual(["l0", "l1", "l2"]); // nobody left to hear it
    expect(rig.bumps).toHaveLength(2); // and the built-in listener still works
    expect(rig.system.snapshot().bumpCount).toBe(2);
    expect(rig.member().contactOffsetMetres).toBeGreaterThan(0); // contact itself is unaffected by who is listening
  });
});

describe("resolution in the sim state, not as Rapier crowd bodies (gate 5, and gate 7's static half)", () => {
  // The dynamic half of this is `test/crowd-boot-render.test.ts`: one Rapier body with a live crowd in contact, and a
  // Rapier hash that does not move when a student is shoved. What is pinned here is that the vocabulary of a solver
  // never enters the crowd at all — the resolution is a position write, so nothing has a mass, a force, or a collider
  // of its own. `@rbr2/shared`'s `ColliderShape` *type* is the one physics-flavoured import `contact.ts` makes, and it
  // exists only to hand `AUTH-003` a descriptor sized by this row's rule.
  const simFiles = ["contact.ts", "crowd-system.ts"];
  const solverVocabulary = ["applyImpulse", "applyForce", "ColliderDesc", "createCollider", "@rbr2/physics"];
  const nondeterminism = ["Math.random", "Date.now", "performance.now"];

  for (const file of simFiles) {
    it(`keeps a solver, a collider factory and a physics import out of ${file}`, () => {
      const source = codeOf(file);
      for (const forbidden of solverVocabulary) expect(source).not.toContain(forbidden);
      // D-749's determinism clause still holds after CRWD-003: the outcome is a function of (member state, player
      // state, tick), so a contact must not read a clock or draw a number either.
      for (const forbidden of nondeterminism) expect(source).not.toContain(forbidden);
    });
  }

  it("keeps boot's player source a pose provider rather than a second contact solver", () => {
    // The shell's whole contribution is one ground point and two numbers a tick, plus one cumulative count read back
    // off the snapshot. The geometry it deliberately does not reach for is exported from game-core, so a future edit
    // that started resolving contact in the shell would be visible in this assertion rather than in a diff nobody read.
    const boot = codeOf("..", "..", "..", "..", "apps", "web", "src", "boot.ts");
    for (const forbidden of [
      "crowdCapsuleSweep",
      "crowdPairSeparation",
      "crowdPairGap",
      "crowdCapsuleFor",
      "crowdColliderShape",
      "applyImpulse",
    ]) {
      expect(boot).not.toContain(forbidden);
    }
    // The centre→ground conversion happens once, in the shell, using the shared renderer's own measurement off the same
    // `PLAYER_CHARACTER` numbers it hands the pose — one body, one conversion, no second capsule.
    expect(boot).toContain("characterFeetY");
    expect(boot).toContain("PLAYER_CHARACTER");
    expect(boot).toContain("crowd.snapshot()");
    expect(boot).toContain("bumpCount");
  });
});
