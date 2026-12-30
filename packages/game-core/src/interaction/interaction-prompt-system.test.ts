/**
 * INT-001: the interaction prompt authority — one system that decides what the prompt says, publishes
 * `interaction.prompted`, and turns one `interact` press into one prank-start request.
 *
 * What is being pinned, and why each assertion earns its place:
 *
 *  - **D-741** — the target is the *nearest* eligible, front-facing, in-reach candidate, and exactly one prompt
 *    is active. The interesting failure this catches is a second prompt source or a nearest-of-all-props rule:
 *    eleven of the hallway's twelve interactables have no prank in this build, so "nearest" without the hook gate
 *    prompts locked lockers and classroom doors.
 *  - **D-742** — the copy is `` `${requiredVerb} — ${displayName}` `` from the record, and the payload is the
 *    event map's four fields. Pinned against the shipped string, not a re-derived one.
 *  - **D-743** as amended by **D-768** — a press with an active target hands the start port the prop's record id
 *    and its placement, and **no verb**. D-743's "the prompt target's `propId` and `requiredVerb` are passed to
 *    `PrankExecutor.start()`" is superseded on the `requiredVerb` half by D-768, "A keycap is not a verb": the
 *    keycap belongs to the copy, not to the request, and handing it over as `verb` is what made the shipped
 *    fire-alarm pair answer `wrong_verb` (`PACKETS.md` F-1). A press with none does *nothing*. The no-op is
 *    asserted as loudly as the success, because a build that "helpfully" falls back to the nearest prop
 *    regardless of range passes every success assertion.
 *  - **D-745** — the prompt asks only "does the registry resolve this hook"; the executor's gates are asserted
 *    as *passed through* (a `cooldown` refusal appears in the snapshot and is not retried), never pre-checked.
 *  - Publication cadence: `packages/ui/src/hud-state.ts` re-stamps its 5000 ms TTL on every event, so a prompt
 *    re-sent every tick pins the chip open at 60 Hz. The publish-count assertions are the only place that rule
 *    is checkable without a browser.
 *
 * Candidates and prank ids are read out of `packages/content/json/` rather than hand-built, for the reason
 * `executor.test.ts` gives: a fixture could be internally consistent while the shipped records disagree with it.
 * The `E — Fire Alarm Pull Station` assertion is therefore about the content pack as much as about this system.
 * Positions are the records' own placements, so the reach and facing cases are the ones the hallway actually
 * produces. Synthetic candidates appear only where the pack cannot express a case (two hook-eligible props in
 * reach of each other, and a placed entity whose id differs from its record id).
 */

import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import type { EntityId, GameEventPayload, PrankId, Vector3 } from "@rbr2/shared";
import { GameEventBus } from "../core/event-bus.js";
import { createFixedLoop, type FixedLoopSystem } from "../core/fixed-loop.js";
import type { PrankStartResult } from "../pranks/executor.js";
import {
  createInteractionPromptSystem,
  INTERACTION_PROMPT_ACTION,
  INTERACTION_PROMPT_SEPARATOR,
  InteractionPromptSystem,
  prankIdForHook,
  promptTextFor,
  type InteractionPromptedPayload,
  type InteractionStartRequest,
  type PrankInteractable,
  type PrankRegistry,
} from "./interaction-prompt-system.js";
import { INTERACT_FACING_MIN_DOT, INTERACT_REACH_M } from "./tuning.js";

const here = path.dirname(fileURLToPath(import.meta.url));
const contentDir = path.resolve(here, "../../../content/json");

const PLAYER: EntityId = "char.player";

/** One metre off the west wall, level with `prop.fire_alarm.basic`'s placement (`x -1.9, z 39.7`) — 0.9 m away. */
const AT_FIRE_ALARM: Vector3 = { x: -1.0, y: 0, z: 39.7 };
/** 0.90 m from the bottle-rocket locker and 3.81 m from the fire alarm: the "0.9 m away, still no prompt" case. */
const BETWEEN_LOCKER_AND_ALARM: Vector3 = { x: -1.0, y: 0, z: 36.0 };
/** Along the wall, so `facingCosine` is 1 for anything mounted on the west wall from these poses. */
const FACE_WEST: Vector3 = { x: -1, y: 0, z: 0 };
const FACE_EAST: Vector3 = { x: 1, y: 0, z: 0 };

/** **D-742**'s copy for the one prop in this hallway with a prank this build can start, pinned verbatim. */
const FIRE_ALARM_PROMPT = `E${INTERACTION_PROMPT_SEPARATOR}Fire Alarm Pull Station`;

interface PropRecord {
  id: string;
  displayName: string;
  position: Vector3;
  interactable?: boolean;
  requiredVerb?: string;
  hooks?: Record<string, string>;
}

function loadJson<T>(relative: string): T {
  return JSON.parse(readFileSync(path.join(contentDir, relative), "utf8")) as T;
}

/**
 * The candidate list `apps/web`'s `boot()` will hand over, built the way the packet says to build it: the pack's
 * records filtered to `interactable === true`, so the six locker banks, the bulletin board and the trophy case are
 * never candidates. Twelve is **D-741**'s own count for this hallway — if content moves it, that assertion says so
 * before the prompt tests start quietly meaning something else.
 */
function hallwayCandidates(): PrankInteractable[] {
  return propPack().filter((record) => record.interactable === true).map(toCandidate);
}

function propPack(): PropRecord[] {
  return loadJson<{ props: PropRecord[] }>("props/hallway_north_1.json").props;
}

function toCandidate(record: PropRecord): PrankInteractable {
  return {
    id: record.id,
    kind: "prop",
    position: record.position,
    displayName: record.displayName,
    propId: record.id,
    hookRef: record.hooks?.on_interact,
    requiredVerb: record.requiredVerb,
  };
}

function propRecord(id: string): PropRecord {
  const found = propPack().find((record) => record.id === id);
  if (found === undefined) throw new RangeError(`[rbr2] no prop record ${id} in hallway_north_1.json`);
  return found;
}

/** The pranks this build can start: the shipped records' own ids, unwrapped from their pack files. */
function shippedPrankIds(): PrankId[] {
  return readdirSync(path.join(contentDir, "pranks"))
    .filter((file) => file.endsWith(".json"))
    .flatMap((file) => loadJson<{ pranks: { id: string }[] }>(`pranks/${file}`).pranks)
    .map((record) => record.id as PrankId);
}

const SHIPPED_PRANK_IDS = shippedPrankIds();

function registryWith(...ids: PrankId[]): PrankRegistry {
  const known = new Set<string>(ids);
  return { definition: (prankId: PrankId) => (known.has(prankId) ? { id: prankId } : undefined) };
}

/**
 * A candidate the shipped pack does not contain, used only for what the hallway cannot express: two
 * hook-eligible props within one another's reach (the nearest rule needs a contest), and a placed entity whose id
 * differs from its record id — the six `prop.locker.bank_*` share a mesh in real content but not a record.
 */
function fakeProp(input: {
  id: string;
  z: number;
  x?: number;
  propId?: string;
  hookRef?: string;
  verb?: string;
  displayName?: string;
}): PrankInteractable {
  return {
    id: input.id,
    kind: "prop",
    position: { x: input.x ?? -1.9, y: 0, z: input.z },
    displayName: input.displayName ?? "Test Prop",
    propId: input.propId ?? input.id,
    hookRef: input.hookRef ?? "prank.fire_alarm",
    requiredVerb: input.verb ?? "E",
  };
}

interface HarnessOptions {
  readonly candidates?: readonly PrankInteractable[];
  readonly player?: Vector3 | null;
  readonly facing?: Vector3 | null;
  /** `null` means "no registry port", which is **not** the same as an empty one — see D-745's gate. */
  readonly registry?: PrankRegistry | null;
  readonly startResult?: PrankStartResult;
  readonly startThrows?: boolean;
  readonly withoutStartPort?: boolean;
  readonly bus?: GameEventBus;
}

/**
 * A system wired to mutable ports, so a test says `move(...)`/`turn(...)`/`offer(...)` rather than rebuilding one.
 *
 * Both publishers are attached by default — the `publish` sink for assertions, and a caller-supplied bus when the
 * test is about the event map — because {@link InteractionPromptSystemOptions} allows both, and a test that has to
 * choose would leave "does the bus actually get it?" unasked. Default candidate set and registry are the shipped
 * ones, so the common case under test is the real hallway.
 */
function harness(options: HarnessOptions = {}): {
  system: InteractionPromptSystem;
  prompts: InteractionPromptedPayload[];
  warnings: string[];
  starts: { prankId: PrankId; request: InteractionStartRequest }[];
  move(position: Vector3 | null): void;
  turn(facing: Vector3 | null): void;
  offer(candidates: readonly PrankInteractable[]): void;
  ticks(count?: number): void;
  press(): void;
} {
  const prompts: InteractionPromptedPayload[] = [];
  const warnings: string[] = [];
  const starts: { prankId: PrankId; request: InteractionStartRequest }[] = [];
  let pose: Vector3 | null = options.player ?? null;
  // `undefined` means "the test does not care, give it the default"; `null` means "the port has no basis this tick"
  // — the pre-pointer-lock case, which is the whole reason `??` may not be used here.
  let facingValue: Vector3 | null = options.facing === undefined ? FACE_WEST : options.facing;
  let candidates: readonly PrankInteractable[] = options.candidates ?? hallwayCandidates();
  let pressPending = false;
  const registry = options.registry === null ? undefined : (options.registry ?? registryWith(...SHIPPED_PRANK_IDS));

  const system = createInteractionPromptSystem({
    entityId: PLAYER,
    bus: options.bus,
    publish: (payload) => {
      prompts.push(payload);
    },
    warn: (message) => {
      warnings.push(message);
    },
    interactables: () => candidates,
    player: { position: () => pose },
    facing: { facing: () => facingValue },
    registry,
    input: { pressed: (action) => action === INTERACTION_PROMPT_ACTION && pressPending },
    startPrank: options.withoutStartPort
      ? undefined
      : {
          start: (prankId, request) => {
            if (options.startThrows === true) throw new Error("executor disposed");
            starts.push({ prankId, request });
            return options.startResult;
          },
        },
  });

  return {
    system,
    prompts,
    warnings,
    starts,
    move: (position) => {
      pose = position;
    },
    turn: (facing) => {
      facingValue = facing;
    },
    offer: (next) => {
      candidates = next;
    },
    ticks: (count = 1) => {
      for (let index = 0; index < count; index += 1) system.tick(1 / 60);
    },
    press: () => {
      pressPending = true;
      system.tick(1 / 60);
      pressPending = false;
    },
  };
}

/** The payload a test expects to have been published last, narrowed once instead of at every assertion. */
function lastPrompt(prompts: readonly InteractionPromptedPayload[]): InteractionPromptedPayload {
  const payload = prompts[prompts.length - 1];
  if (payload === undefined) throw new RangeError("[rbr2] no interaction.prompted payload was published");
  return payload;
}

describe("prankIdForHook — D-745's one hook parser", () => {
  it("resolves a bare prank record id", () => {
    expect(prankIdForHook("prank.fire_alarm")).toBe("prank.fire_alarm");
    expect(prankIdForHook("prank.pull_my_finger")).toBe("prank.pull_my_finger");
    // Whether this build registers it is the registry's business, not the parser's.
    expect(prankIdForHook("prank.locker_open")).toBe("prank.locker_open");
  });

  it("resolves nothing that is not a bare id", () => {
    const notBarePrankIds: (string | undefined)[] = [
      undefined,
      "",
      "   ",
      // A call expression: D-745 owns the resolver that would run it, and running it from a prompt is the bug.
      "zone.enter('zone.classroom_104')",
      "audio.broadcast_announcement",
      "prank",
      "prank.",
      ".fire_alarm",
      "prankfire_alarm",
      "prank.fire alarm",
      // The parser is exact on purpose: a host that emits one of these has a content or serialisation bug, and
      // silently accepting it would prompt a prop whose hook no resolver can run either.
      "prank.fire_alarm; prank.pull_my_finger",
      "PROP.FIRE_ALARM",
    ];
    for (const hook of notBarePrankIds) {
      expect(prankIdForHook(hook), `hook ${JSON.stringify(hook)}`).toBeNull();
    }
  });

  it("tolerates whitespace and an empty argument list, and nothing else", () => {
    // The two softnesses are deliberate, and they are the cheap direction to be soft in: a prop record with a stray
    // trailing space, or an author writing `prank.fire_alarm()` for consistency with `zone.enter(...)`, should not
    // silently lose its prompt. Both name a record the resolver can run; neither is a judgement call about which
    // prank to start.
    expect(prankIdForHook("prank.fire_alarm ")).toBe("prank.fire_alarm");
    expect(prankIdForHook(" prank.fire_alarm")).toBe("prank.fire_alarm");
    expect(prankIdForHook("prank.fire_alarm()")).toBe("prank.fire_alarm");
    expect(prankIdForHook("\tprank.pull_my_finger()  ")).toBe("prank.pull_my_finger");
  });

  it("agrees with the shipped hallway about which of its hooks name a prank", () => {
    const offered = hallwayCandidates().map((candidate) => candidate.hookRef);
    expect(offered.filter((hook) => prankIdForHook(hook) !== null).sort()).toEqual([
      "prank.fire_alarm",
      "prank.locker_open",
      "prank.locker_open",
      "prank.locker_open",
    ]);
  });
});

describe("promptTextFor — D-742's copy", () => {
  it("is the record's own keycap and display name joined by the em dash", () => {
    const alarm = propRecord("prop.fire_alarm.basic");
    expect(alarm.requiredVerb).toBe("E");
    expect(alarm.displayName).toBe("Fire Alarm Pull Station");
    expect(promptTextFor(alarm.requiredVerb ?? "", alarm.displayName)).toBe(FIRE_ALARM_PROMPT);
    expect(promptTextFor("Q", "Water Fountain")).toBe(`Q${INTERACTION_PROMPT_SEPARATOR}Water Fountain`);
  });

  it("authors a keycap on every shipped interactable, because nothing here invents one", () => {
    // `promptTextFor` has no default keycap — the rule lives in the content pack, so the pack has to hold it.
    const missing = hallwayCandidates()
      .filter((candidate) => candidate.requiredVerb === undefined || candidate.requiredVerb.trim() === "")
      .map((candidate) => candidate.id);
    expect(missing).toEqual([]);
  });
});

describe("a system that has never ticked", () => {
  it("reports nothing, whether built through the factory or the class", () => {
    const fresh = createInteractionPromptSystem({ entityId: PLAYER });
    const snap = fresh.snapshot();
    expect(snap.blocked).toBe("no_candidates");
    expect(snap.targetId).toBeNull();
    expect(snap.prompt).toBeNull();
    expect(snap.rangeM).toBe(INTERACT_REACH_M);
    expect(snap.facingActive).toBe(false);
    expect(snap.promptsPublished).toBe(0);
    expect(snap.startRequests).toBe(0);
    expect(snap.interact).toEqual({
      pressed: false,
      acted: false,
      skipped: null,
      targetId: null,
      prankId: null,
      verb: null,
      request: null,
      refusalReason: null,
    });
    const direct = new InteractionPromptSystem({ entityId: PLAYER });
    expect(direct).toBeInstanceOf(InteractionPromptSystem);
    expect(direct.snapshot()).toEqual(snap);
  });
});

describe("prompt selection — D-741's gates, in pose → hook → reach/facing order", () => {
  it("prompts the fire alarm a player is standing at, in the record's own words", () => {
    const world = harness({ player: AT_FIRE_ALARM });
    world.ticks();
    const snap = world.system.snapshot();
    expect(snap.blocked).toBe("none");
    expect(snap.prompt).toBe(FIRE_ALARM_PROMPT);
    expect(snap.targetId).toBe("prop.fire_alarm.basic");
    expect(snap.nearestTargetId).toBe("prop.fire_alarm.basic");
    expect(snap.distanceM).toBeCloseTo(0.9, 5);
    expect(snap.rangeM).toBe(INTERACT_REACH_M);
    expect(snap.facingDot).toBeCloseTo(1, 5);
    expect(snap.facingActive).toBe(true);
    expect(snap.portError).toBeNull();
    // Twelve interactables offered; the hook gate, not distance, is what leaves eleven of them out here.
    expect(snap.candidateCount).toBe(12);
    expect(snap.eligibleCount).toBe(1);

    const payload = lastPrompt(world.prompts);
    expect(payload.entityId).toBe(PLAYER);
    expect(payload.targetId).toBe("prop.fire_alarm.basic");
    // **D-742**'s `contentId` is the prop's *record* id, which for a one-placement prop is its entity id.
    expect(payload.contentId).toBe("prop.fire_alarm.basic");
    expect(payload.prompt).toBe(FIRE_ALARM_PROMPT);
  });

  it("publishes once, then holds the prompt for as long as the player stands there", () => {
    const world = harness({ player: AT_FIRE_ALARM });
    world.ticks(10);
    expect(world.prompts).toHaveLength(1);
    expect(world.system.snapshot().promptsPublished).toBe(1);
    expect(world.system.snapshot().prompt).toBe(FIRE_ALARM_PROMPT);
  });

  it("clears the prompt exactly once when the player walks away, carrying the ids of the prop being left", () => {
    const world = harness({ player: AT_FIRE_ALARM });
    world.ticks();
    // Far down the hall: the nearest prop is 4.75 m away, so the next tick has no target.
    world.move({ x: -1.0, y: 0, z: 20.0 });
    world.ticks();
    const cleared = lastPrompt(world.prompts);
    // There is no `interaction.cleared` in the event map (**CR-4-1**), so the empty state rides the same event
    // with the ids of the chip to clear — otherwise the HUD can only "clear whatever happens to be up".
    expect(cleared).toEqual({
      entityId: PLAYER,
      targetId: "prop.fire_alarm.basic",
      contentId: "prop.fire_alarm.basic",
      prompt: "",
    });
    const snap = world.system.snapshot();
    expect(snap.prompt).toBeNull();
    expect(snap.targetId).toBeNull();
    expect(snap.blocked).toBe("out_of_range");
    // And then silence: the empty state is not re-asserted at loop rate either.
    world.ticks(5);
    expect(world.prompts).toHaveLength(2);
  });

  it("publishes nothing while there is no player pose to measure from", () => {
    const world = harness({ player: null });
    world.ticks(3);
    expect(world.prompts).toEqual([]);
    expect(world.system.snapshot().blocked).toBe("no_pose");
  });

  it("publishes nothing when the host offers no candidates", () => {
    const world = harness({ player: AT_FIRE_ALARM, candidates: [] });
    world.ticks();
    expect(world.prompts).toEqual([]);
    const snap = world.system.snapshot();
    expect(snap.blocked).toBe("no_candidates");
    expect(snap.candidateCount).toBe(0);
    expect(snap.nearestTargetId).toBeNull();
  });

  it("publishes nothing when there is no registry to ask", () => {
    // "I do not know what can start" is not "anything can start": no registry port means no prompt at all,
    // rather than a prompt on every prop and a refusal on every press.
    const world = harness({ player: AT_FIRE_ALARM, registry: null });
    world.ticks();
    expect(world.prompts).toEqual([]);
    const snap = world.system.snapshot();
    expect(snap.blocked).toBe("no_eligible_hook");
    expect(snap.candidateCount).toBe(12);
    expect(snap.eligibleCount).toBe(0);
    expect(world.warnings.some((line) => line.includes("not registered in this build"))).toBe(true);
  });

  it("reaches the prompt at the reach margin and refuses it one centimetre past", () => {
    // Against `INTERACT_REACH_M` rather than a number copied into the test, so retuning reach moves the fixture.
    const inside = harness({
      player: { x: -1.9 - (INTERACT_REACH_M - 0.05), y: 0, z: 39.7 },
      facing: FACE_EAST,
    });
    inside.ticks();
    expect(inside.system.snapshot().prompt).toBe(FIRE_ALARM_PROMPT);

    const outside = harness({
      player: { x: -1.9 - (INTERACT_REACH_M + 0.05), y: 0, z: 39.7 },
      facing: FACE_EAST,
    });
    outside.ticks();
    expect(outside.prompts).toEqual([]);
    const snap = outside.system.snapshot();
    expect(snap.blocked).toBe("out_of_range");
    expect(snap.distanceM).toBeGreaterThan(INTERACT_REACH_M);
  });

  it("refuses an in-range prop behind the player, at the facing gate and not before it", () => {
    const away = harness({ player: AT_FIRE_ALARM, facing: FACE_EAST });
    away.ticks();
    expect(away.prompts).toEqual([]);
    const snap = away.system.snapshot();
    expect(snap.blocked).toBe("not_facing");
    expect(snap.distanceM).toBeLessThan(INTERACT_REACH_M);
    expect(snap.facingDot).toBeCloseTo(-1, 5);

    // Grazing: exactly `INTERACT_FACING_MIN_DOT` passes, a hair under it does not — the gate is inclusive.
    const grazing = (cosine: number): Vector3 => ({ x: -cosine, y: 0, z: Math.sqrt(1 - cosine * cosine) });
    const justIn = harness({ player: AT_FIRE_ALARM, facing: grazing(INTERACT_FACING_MIN_DOT) });
    justIn.ticks();
    expect(justIn.system.snapshot().prompt).toBe(FIRE_ALARM_PROMPT);
    const justOut = harness({ player: AT_FIRE_ALARM, facing: grazing(INTERACT_FACING_MIN_DOT - 0.01) });
    justOut.ticks();
    expect(justOut.system.snapshot().blocked).toBe("not_facing");
  });

  it("switches the facing clause off when the facing port has no basis", () => {
    const world = harness({ player: AT_FIRE_ALARM, facing: null });
    world.ticks();
    const snap = world.system.snapshot();
    expect(snap.facingActive).toBe(false);
    expect(snap.facingDot).toBeNull();
    expect(snap.prompt).toBe(FIRE_ALARM_PROMPT);
  });
});

describe("the hook gate — D-745's one question, asked before any measurement", () => {
  it("refuses the nearer locked locker instead of prompting it, and says why", () => {
    const world = harness({ player: BETWEEN_LOCKER_AND_ALARM });
    world.ticks();
    expect(world.prompts).toEqual([]);
    const snap = world.system.snapshot();
    // The interesting "why is there no prompt": the thing 0.90 m away is a locker whose hook this build has no
    // prank for. The diagnostic reports *that* prop; the block reason describes the one the player could use.
    expect(snap.nearestTargetId).toBe("prop.locker.bottle_rocket_cache_a");
    expect(snap.distanceM).toBeCloseTo(0.901, 2);
    expect(snap.candidateCount).toBe(12);
    expect(snap.eligibleCount).toBe(1);
    expect(snap.blocked).toBe("out_of_range");
    expect(snap.hookReport).toContain("interaction.hook_unavailable");
    // D-741's line shape is `interaction.hook_unavailable: <prop id> → <hook>`; the reason follows the arrow.
    expect(world.warnings.join("\n")).toContain(
      'interaction.hook_unavailable: prop.locker.bottle_rocket_cache_a → "prank.locker_open"' +
        " — is not registered in this build",
    );
  });

  it("reports every unusable hook once, ever", () => {
    const world = harness({ player: BETWEEN_LOCKER_AND_ALARM });
    world.ticks(5);
    // Eleven of the twelve, split the way a fix has to be read: eight hooks that name no prank (a content
    // problem) and three that name a prank this build does not register (a build problem).
    expect(world.warnings).toHaveLength(11);
    expect(world.warnings.filter((line) => line.includes("resolves to no prank"))).toHaveLength(8);
    expect(world.warnings.filter((line) => line.includes("not registered in this build"))).toHaveLength(3);
    world.ticks(5);
    expect(world.warnings).toHaveLength(11);
  });

  it("never lets an ineligible prop win the scan, even when it is the nearer one", () => {
    const locked = fakeProp({
      id: "prop.locker.nearer",
      z: 39.7,
      hookRef: "prank.locker_open",
      displayName: "Locked Locker",
    });
    const usable = fakeProp({ id: "prop.fire_alarm.farther", z: 40.6, displayName: "Fire Alarm Pull Station" });
    const world = harness({ candidates: [locked, usable], player: AT_FIRE_ALARM });
    world.ticks();
    const snap = world.system.snapshot();
    expect(snap.nearestTargetId).toBe("prop.locker.nearer");
    expect(snap.eligibleCount).toBe(1);
    expect(snap.targetId).toBe("prop.fire_alarm.farther");
    expect(snap.prompt).toBe(FIRE_ALARM_PROMPT);
    expect(lastPrompt(world.prompts).targetId).toBe("prop.fire_alarm.farther");
  });

  it("takes the nearer of two hook-eligible props", () => {
    const nearer = fakeProp({ id: "prop.fire_alarm.nearer", z: 39.0, displayName: "Nearer Alarm" });
    const farther = fakeProp({ id: "prop.fire_alarm.farther", z: 40.6, displayName: "Farther Alarm" });
    // Offered far-first so the rule, not the offer order, decides.
    const world = harness({ candidates: [farther, nearer], player: AT_FIRE_ALARM });
    world.ticks();
    const snap = world.system.snapshot();
    expect(snap.targetId).toBe("prop.fire_alarm.nearer");
    expect(snap.distanceM).toBeCloseTo(1.14, 2);
  });

  it("breaks an exact distance tie by record id, whichever order the host offers the props in", () => {
    // The six `prop.locker.bank_*` are one mesh placed six times, so a tie is a real shape in this content: the
    // winner must not depend on the order the host happened to iterate its entity list.
    const first = fakeProp({
      id: "entity.alarm.placement_a",
      propId: "prop.fire_alarm.a_first",
      z: 39.7,
      displayName: "First Alarm",
    });
    const second = fakeProp({
      id: "entity.alarm.placement_b",
      propId: "prop.fire_alarm.b_second",
      z: 39.7,
      displayName: "Second Alarm",
    });
    const forward = harness({ candidates: [first, second], player: AT_FIRE_ALARM });
    forward.ticks();
    const reversed = harness({ candidates: [second, first], player: AT_FIRE_ALARM });
    reversed.ticks();
    expect(forward.system.snapshot().targetId).toBe("entity.alarm.placement_a");
    expect(reversed.system.snapshot().targetId).toBe("entity.alarm.placement_a");
  });

  it("refuses a prop whose hook resolves but that carries no keycap of its own", () => {
    // The copy leads with the record's keycap and nothing else, so there is no copy to publish — and publishing
    // `" — Fire Alarm"` would be the UI inventing a fallback through the back door. Since **D-768** this is the
    // only use a keycap is put to here: it never reaches the start request.
    const mute: PrankInteractable = { ...fakeProp({ id: "prop.fire_alarm.no_verb", z: 39.7 }), requiredVerb: undefined };
    const world = harness({ candidates: [mute], player: AT_FIRE_ALARM });
    world.ticks();
    expect(world.prompts).toEqual([]);
    expect(world.system.snapshot().blocked).toBe("no_copy");
  });
});

describe("publication — one payload per change, no re-assert at loop rate", () => {
  it("publishes the event map's four fields, to the bus and to the sink alike", () => {
    const bus = new GameEventBus();
    const viaBus: GameEventPayload<"interaction.prompted">[] = [];
    bus.on("interaction.prompted", (payload) => {
      viaBus.push(payload);
    });
    const world = harness({ player: AT_FIRE_ALARM, bus });
    world.ticks();
    // Nothing extra rides on it: the HUD reducer reads `payload.prompt` verbatim, and widening the payload is
    // Architecture's event-map change, not this system's.
    expect(Object.keys(lastPrompt(world.prompts)).sort()).toEqual(["contentId", "entityId", "prompt", "targetId"]);
    expect(viaBus).toEqual([
      expect.objectContaining({
        entityId: PLAYER,
        targetId: "prop.fire_alarm.basic",
        contentId: "prop.fire_alarm.basic",
        prompt: FIRE_ALARM_PROMPT,
      }),
    ]);
  });

  it("holds one prompt for five seconds of standing still, because the HUD re-stamps its TTL per event", () => {
    const world = harness({ player: AT_FIRE_ALARM });
    world.ticks(1);
    // 300 ticks at the 60 Hz fixed step is the whole `HUD_PROMPT_TTL_MS` window. Re-asserting here would pin the
    // chip open forever and re-drive its entry animation at loop rate.
    world.ticks(300);
    expect(world.prompts).toHaveLength(1);
    expect(world.system.snapshot().promptsPublished).toBe(1);
  });

  it("republishes when the target changes, and when only its copy changes", () => {
    const west = fakeProp({ id: "entity.alarm.west", z: 39.7, displayName: "West Alarm" });
    const east = fakeProp({ id: "entity.alarm.east", z: 41.0, displayName: "East Alarm" });
    const world = harness({ candidates: [west, east], player: AT_FIRE_ALARM });
    world.ticks();
    expect(world.prompts).toHaveLength(1);
    world.move({ x: -1.0, y: 0, z: 42.0 });
    world.ticks();
    expect(world.prompts).toHaveLength(2);
    expect(lastPrompt(world.prompts).targetId).toBe("entity.alarm.east");
    // The change key is (target, copy), so a prop renamed under the player updates instead of going stale.
    world.offer([{ ...east, displayName: "Renamed Alarm" }]);
    world.ticks();
    expect(world.prompts).toHaveLength(3);
    expect(lastPrompt(world.prompts).prompt).toBe(`E${INTERACTION_PROMPT_SEPARATOR}Renamed Alarm`);
  });
});

describe("the interact press — D-743's two halves, D-768's request shape", () => {
  it("hands the prop's own record id and position to the start port — and no verb", () => {
    const world = harness({ player: AT_FIRE_ALARM });
    world.ticks();
    world.press();
    expect(world.starts).toHaveLength(1);
    expect(world.starts[0]?.prankId).toBe("prank.fire_alarm");
    const request = world.starts[0]?.request;
    expect(request).toEqual({
      propId: "prop.fire_alarm.basic",
      position: propRecord("prop.fire_alarm.basic").position,
    });
    // **D-768** — "A keycap is not a verb". `prop.fire_alarm.basic` authors the keycap `E`;
    // `prank.fire_alarm` authors `triggerVerb: "pull"`. Handing the keycap over as `verb` is what made the
    // shipped pair answer `wrong_verb` (`PACKETS.md` F-1), so the request carries no verb at all and the
    // executor's guard (`pranks/executor.ts:365-367`, "an absent verb is not a refusal") takes its absent branch.
    // `toEqual` above would pass on `verb: undefined`, so the key set is asserted directly.
    expect(request).not.toHaveProperty("verb");
    expect(Object.keys(request ?? {}).sort()).toEqual(["position", "propId"]);
    const snap = world.system.snapshot();
    // The keycap still reaches the player — the copy is unchanged, and the debug snapshot still names the key.
    expect(snap.prompt).toBe(FIRE_ALARM_PROMPT);
    expect(snap.interact.verb).toBe("E");
    expect(snap.interact.pressed).toBe(true);
    expect(snap.interact.acted).toBe(true);
    expect(snap.interact.skipped).toBeNull();
    expect(snap.interact.targetId).toBe("prop.fire_alarm.basic");
    expect(snap.interact.prankId).toBe("prank.fire_alarm");
    expect(snap.interact.refusalReason).toBeNull();
    expect(snap.startRequests).toBe(1);
    expect(snap.lastStartError).toBeNull();
  });

  it("sends no verb for a prop whose keycap is not the prank's verb either", () => {
    // The general case behind the shipped alarm, with the two vocabularies pushed as far apart as the pack's own
    // field will go: a `Q` keycap on a prop hooked to a prank whose `triggerVerb` is `pull`. Before **D-768** the
    // request would have read `verb: "Q"` and the executor's guard would refuse a press at a prop the player is
    // standing at doing exactly what the chip told them to do.
    const odd = fakeProp({ id: "prop.fire_alarm.q_key", z: 39.7, verb: "Q", displayName: "Fire Alarm Pull Station" });
    // 0.90 m east of it, facing west — the same pose the shipped alarm is tested at, so only the keycap differs.
    const world = harness({ candidates: [odd], player: AT_FIRE_ALARM });
    world.ticks();
    expect(world.system.snapshot().prompt).toBe(`Q${INTERACTION_PROMPT_SEPARATOR}Fire Alarm Pull Station`);
    world.press();
    expect(world.starts).toHaveLength(1);
    expect(world.starts[0]?.request).toEqual({
      propId: "prop.fire_alarm.q_key",
      position: { x: -1.9, y: 0, z: 39.7 },
    });
    const interact = world.system.snapshot().interact;
    expect(interact.verb).toBe("Q");
    expect(interact.request).not.toHaveProperty("verb");
    expect(interact.refusalReason).toBeNull();
  });

  it("consumes one press as one request, however many ticks follow", () => {
    const world = harness({ player: AT_FIRE_ALARM });
    world.ticks();
    world.press();
    world.ticks(5);
    expect(world.starts).toHaveLength(1);
    expect(world.system.snapshot().startRequests).toBe(1);
    // Holding the key is not a press: only the edge counts, which is **D-740**'s repeat-fire guard at this seam.
    expect(world.system.snapshot().interact.pressed).toBe(false);
  });

  it("does nothing when no target is active, even with a prop 0.90 m away", () => {
    // The half of **D-743** that a build can silently fail: falling back to "nearest prop regardless of range"
    // still satisfies every success assertion above, and prompts a locker the player cannot open.
    const world = harness({ player: BETWEEN_LOCKER_AND_ALARM });
    world.ticks();
    world.press();
    expect(world.starts).toEqual([]);
    const snap = world.system.snapshot();
    expect(snap.interact.pressed).toBe(true);
    expect(snap.interact.acted).toBe(false);
    expect(snap.interact.skipped).toBe("no_target");
    expect(snap.interact.request).toBeNull();
    expect(snap.interact.targetId).toBeNull();
    expect(snap.startRequests).toBe(0);
    expect(snap.nearestTargetId).toBe("prop.locker.bottle_rocket_cache_a");
  });

  it("acts on the prop the prompt published, not on the nearest prop", () => {
    const locked = fakeProp({
      id: "prop.locker.nearer",
      z: 39.7,
      hookRef: "prank.locker_open",
      displayName: "Locked Locker",
    });
    // A placed entity distinct from its record — the shape the six `prop.locker.bank_*` share in real content —
    // so `targetId`, `contentId` and the request's `propId` are three different strings here.
    const usable = fakeProp({
      id: "entity.alarm.hall_n_08",
      propId: "prop.fire_alarm.basic",
      z: 40.6,
      displayName: "Fire Alarm Pull Station",
    });
    const world = harness({ candidates: [locked, usable], player: AT_FIRE_ALARM });
    world.ticks();
    world.press();
    expect(world.system.snapshot().nearestTargetId).toBe("prop.locker.nearer");
    expect(lastPrompt(world.prompts).targetId).toBe("entity.alarm.hall_n_08");
    expect(lastPrompt(world.prompts).contentId).toBe("prop.fire_alarm.basic");
    expect(world.starts).toHaveLength(1);
    expect(world.starts[0]?.prankId).toBe("prank.fire_alarm");
    expect(world.starts[0]?.request.propId).toBe("prop.fire_alarm.basic");
    expect(world.starts[0]?.request.position).toEqual({ x: -1.9, y: 0, z: 40.6 });
  });

  it("records the executor's refusal, and neither retries it nor second-guesses it", () => {
    const world = harness({
      player: AT_FIRE_ALARM,
      startResult: { ok: false, refusal: "cooldown", prankId: "prank.fire_alarm" },
    });
    world.ticks();
    world.press();
    const snap = world.system.snapshot();
    // **D-745**: the executor owns the cooldown, so the press did its job and the refusal is passed through
    // verbatim rather than retried until it turns into a yes.
    expect(snap.interact.acted).toBe(true);
    expect(snap.interact.refusalReason).toBe("cooldown");
    expect(snap.lastStartError).toBeNull();
    world.ticks(5);
    expect(world.starts).toHaveLength(1);
  });

  it("starts nothing when the host wired no way to start", () => {
    const world = harness({ player: AT_FIRE_ALARM, withoutStartPort: true });
    world.ticks();
    world.press();
    const interact = world.system.snapshot().interact;
    expect(interact.skipped).toBe("no_start_port");
    expect(interact.acted).toBe(false);
    // The prompt was still live — the wiring is what is missing, and the snapshot says so.
    expect(interact.targetId).toBe("prop.fire_alarm.basic");
  });

  it("keeps a start port that throws inside the tick, and says which press consumed it", () => {
    const world = harness({ player: AT_FIRE_ALARM, startThrows: true });
    world.ticks();
    expect(() => world.press()).not.toThrow();
    const snap = world.system.snapshot();
    expect(snap.interact.pressed).toBe(true);
    expect(snap.interact.acted).toBe(false);
    // Distinct from `no_target`: the request reached the port, and it is the port that failed.
    expect(snap.interact.skipped).toBe("start_failed");
    expect(snap.interact.request?.propId).toBe("prop.fire_alarm.basic");
    expect(snap.startRequests).toBe(1);
    expect(snap.lastStartError).toContain("prank.fire_alarm");
    expect(snap.lastStartError).toContain("threw");
    // One throw does not make the system stop answering presses.
    world.press();
    expect(world.system.snapshot().startRequests).toBe(2);
  });
});

describe("host port failures are reported, not allowed to quarantine the system", () => {
  it("reports a pose port that throws, without publishing or escaping the tick", () => {
    const system = createInteractionPromptSystem({
      entityId: PLAYER,
      publish: () => {},
      player: {
        position: () => {
          throw new Error("capsule torn down");
        },
      },
      interactables: () => hallwayCandidates(),
      registry: registryWith(...SHIPPED_PRANK_IDS),
    });
    expect(() => system.tick(1 / 60)).not.toThrow();
    const snap = system.snapshot();
    expect(snap.blocked).toBe("no_pose");
    expect(snap.portError).toContain("player.position threw");
    expect(snap.portError).toContain("capsule torn down");
    expect(snap.promptsPublished).toBe(0);
  });

  it("reports a candidates port that throws as no candidates rather than as an empty hall", () => {
    const system = createInteractionPromptSystem({
      entityId: PLAYER,
      publish: () => {},
      player: { position: () => AT_FIRE_ALARM },
      interactables: () => {
        throw new Error("scene unloaded");
      },
      facing: { facing: () => FACE_WEST },
      registry: registryWith(...SHIPPED_PRANK_IDS),
    });
    expect(() => system.tick(1 / 60)).not.toThrow();
    const snap = system.snapshot();
    // `no_candidates` and `no_eligible_hook` are different bugs — one is the host forgetting the props, the other
    // is content or `SHIPPED_PRANKS` — so a fault may not collapse them.
    expect(snap.blocked).toBe("no_candidates");
    expect(snap.candidateCount).toBe(0);
    expect(snap.portError).toContain("the interactables port threw");
    expect(snap.portError).toContain("scene unloaded");
  });

  it("reads a throwing input port as no press, never as a held-down key", () => {
    const system = createInteractionPromptSystem({
      entityId: PLAYER,
      publish: () => {},
      player: { position: () => AT_FIRE_ALARM },
      interactables: () => hallwayCandidates(),
      facing: { facing: () => FACE_WEST },
      registry: registryWith(...SHIPPED_PRANK_IDS),
      input: {
        pressed: () => {
          throw new Error("input source detached");
        },
      },
      startPrank: {
        start: () => {
          throw new Error("start must not be reached");
        },
      },
    });
    expect(() => system.tick(1 / 60)).not.toThrow();
    const snap = system.snapshot();
    // The prompt itself is unaffected: a lost input source is the input layer's problem, and the player should
    // still see what they would act on if the input came back.
    expect(snap.prompt).toBe(FIRE_ALARM_PROMPT);
    expect(snap.interact.pressed).toBe(false);
    expect(snap.startRequests).toBe(0);
    expect(snap.portError).toContain("the input port threw");
  });

  it("treats a non-finite pose as no pose, and records that it was junk rather than far away", () => {
    const world = harness({ player: { x: Number.NaN, y: 0, z: 39.7 } });
    world.ticks();
    expect(world.prompts).toEqual([]);
    const snap = world.system.snapshot();
    expect(snap.blocked).toBe("no_pose");
    expect(snap.portError).toContain("non-finite");
  });

  it("blames a registry that throws instead of prompting props it cannot start", () => {
    const world = harness({
      player: AT_FIRE_ALARM,
      // One candidate, so the fault names the hook that was asked about rather than whichever the pack happens
      // to list first — the hallway offers `prank.locker_open` before `prank.fire_alarm`.
      candidates: [fakeProp({ id: "prop.fire_alarm.basic", z: 39.7 })],
      registry: {
        definition: () => {
          throw new Error("executor disposed");
        },
      },
    });
    world.ticks();
    expect(world.prompts).toEqual([]);
    const snap = world.system.snapshot();
    expect(snap.blocked).toBe("no_eligible_hook");
    expect(snap.eligibleCount).toBe(0);
    expect(snap.portError).toContain("registry.definition(prank.fire_alarm) threw");
  });

  it("swallows a warn port that throws and keeps the prompt working", () => {
    const system = createInteractionPromptSystem({
      entityId: PLAYER,
      publish: () => {},
      warn: () => {
        throw new Error("log sink closed");
      },
      interactables: () => [fakeProp({ id: "prop.locker.unregistered", z: 39.7, hookRef: "prank.locker_open" })],
      player: { position: () => AT_FIRE_ALARM },
      facing: { facing: () => FACE_WEST },
      registry: registryWith(...SHIPPED_PRANK_IDS),
    });
    expect(() => system.tick(1 / 60)).not.toThrow();
    expect(system.snapshot().portError).toContain("the warn port threw");
    expect(system.snapshot().blocked).toBe("no_eligible_hook");
  });

  it("counts a publish through a throwing sink as published, so the next tick is not a re-assert", () => {
    const system = createInteractionPromptSystem({
      entityId: PLAYER,
      publish: () => {
        throw new Error("hud detached");
      },
      interactables: () => hallwayCandidates(),
      player: { position: () => AT_FIRE_ALARM },
      facing: { facing: () => FACE_WEST },
      registry: registryWith(...SHIPPED_PRANK_IDS),
    });
    system.tick(1 / 60);
    system.tick(1 / 60);
    // `active` is set before the sinks run: retrying a failed publish would be a per-tick re-assert, which is the
    // one cadence the HUD's TTL cannot survive. The failure is in `portError` instead.
    expect(system.snapshot().promptsPublished).toBe(1);
    expect(system.snapshot().portError).toContain("the publish sink threw");
  });

  it("reads a missing candidates port as no candidates rather than as a fault", () => {
    const system = createInteractionPromptSystem({ entityId: PLAYER, player: { position: () => AT_FIRE_ALARM } });
    system.tick(1 / 60);
    const snap = system.snapshot();
    expect(snap.blocked).toBe("no_candidates");
    expect(snap.portError).toBeNull();
  });
});

describe("fixed-loop citizenship", () => {
  it("joins the loop, keeps its own port failures inside itself, and is never quarantined", () => {
    const system = createInteractionPromptSystem({
      entityId: PLAYER,
      bus: new GameEventBus(),
      player: {
        position: () => {
          throw new Error("capsule torn down");
        },
      },
      interactables: () => {
        throw new Error("scene unloaded");
      },
    });
    const asSystem: FixedLoopSystem = system;
    expect(asSystem.name).toBe("interaction-prompt");

    const quarantined: unknown[] = [];
    const loop = createFixedLoop({
      systems: [system],
      onSystemError: (info) => {
        quarantined.push(info.error);
      },
    });
    loop.pump(1000 / 60);
    // A quarantined prompt system means no way into any prank in the game, which is the worse failure — so the
    // system swallows its port faults and the loop never gets to report it.
    expect(quarantined).toEqual([]);
    expect(loop.stats.ticks).toBe(1);
    expect(loop.systemCount()).toBe(1);
    const snap = system.snapshot();
    expect(snap.blocked).toBe("no_pose");
    expect(snap.portError).toContain("player.position threw");
    expect(snap.promptsPublished).toBe(0);
  });

  it("publishes one prompt through a real bus while the loop drives it", () => {
    const bus = new GameEventBus();
    const seen: GameEventPayload<"interaction.prompted">[] = [];
    bus.on("interaction.prompted", (payload) => {
      seen.push(payload);
    });
    const system = createInteractionPromptSystem({
      entityId: PLAYER,
      bus,
      interactables: () => hallwayCandidates(),
      player: { position: () => AT_FIRE_ALARM },
      facing: { facing: () => FACE_WEST },
      registry: registryWith(...SHIPPED_PRANK_IDS),
    });
    const loop = createFixedLoop({ systems: [system] });
    loop.pump(1000 / 60);
    loop.pump(1000 / 60);
    expect(seen).toHaveLength(1);
    expect(seen[0]?.prompt).toBe(FIRE_ALARM_PROMPT);
    expect(system.snapshot().promptsPublished).toBe(1);
  });
});
