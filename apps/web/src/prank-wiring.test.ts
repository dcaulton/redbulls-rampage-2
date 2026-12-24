/**
 * PRNK-002 — the shell-side adapters that put a prank in the world, tested against the mock ports `boot()`
 * already has, exactly as the sequence row asks (`docs/ws4/01_sequence.md:76`).
 *
 * Why these are unit tests and not only the integration half: every function here is a *mapping* from one
 * package's shape to another's, and each one has a wrong answer that the integration test cannot see because
 * `boot()` happens to feed it the good case. `prankRegistryFor` returning `null` instead of `undefined` is the
 * clearest: the prompt system's eligibility line is `registry.definition(prankId) !== undefined`
 * (`packages/game-core/src/interaction/interaction-prompt-system.ts:636`), so `null` would prompt at every hooked
 * prop, and the shipped pack has exactly one hooked prop, so a boot-level test would not notice until the pack
 * grew. Same for the facing basis's signs (a camera-basis vector reads fine while the player walks straight at a
 * prop and fails the moment he walks past it), and for `interactInputPort`'s first-read adoption (a phantom press
 * on spawn fires one prank per boot, which is one assert per boot, not per tick).
 *
 * The pack is read **off disk** with `node:fs` rather than imported: `@rbr2/content` is not a dependency of this
 * package's tests and `eslint.config.js` keeps `apps/web/src/**` on production imports, so reading
 * `packages/content/json/pranks/*.json` is the only way to assert the loader against the records that actually
 * ship — the same reasoning INT-001's suite records for the prop pack
 * (`packages/game-core/src/interaction/interaction-prompt-system.test.ts:45-53`). No prank id is asserted here
 * except where a pack record's own id is the fact under test.
 */
import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { GameEventBus, INTERACTION_PROMPT_ACTION, parsePrankDefinition } from "@rbr2/game-core";
import type { InteractionPromptSnapshot, PrankDefinition } from "@rbr2/game-core";
import type { EntityId, InputAction, PrankId, Vector3 } from "@rbr2/shared";
import {
  createPrankScoreBridge,
  interactInputPort,
  interactOverlaySegment,
  loadShippedPrankDefinitions,
  playerFacingFromYaw,
  prankEffectVfxCues,
  prankRegistryFor,
  promptCandidatesFromPropRecords,
} from "./prank-wiring";
import type { PrankDefinitionLookup } from "./prank-wiring";

const here = path.dirname(fileURLToPath(import.meta.url));
const prankDir = path.resolve(here, "../../../packages/content/json/pranks");

/** Every shipped prank record, in sorted-file order — a third record joins these tests without an edit. */
const shippedPrankRecords = (): Record<string, unknown>[] =>
  readdirSync(prankDir)
    .filter((file) => file.endsWith(".json"))
    .sort()
    .flatMap((file) => {
      const pack = JSON.parse(readFileSync(path.join(prankDir, file), "utf8")) as {
        pranks: Record<string, unknown>[];
      };
      return pack.pranks;
    });

const recordWithId = (records: readonly Record<string, unknown>[], id: string): Record<string, unknown> => {
  const found = records.find((record) => record.id === id);
  if (found === undefined) throw new Error(`${id} is not in the shipped pack — this test's fixture moved`);
  return found;
};

const ALARM_ID = "prank.fire_alarm" as PrankId;
const ALARM_POSITION: Vector3 = { x: 0, y: 1.4, z: -7.5 };

/** Collects `reports` so the "boot continues, visibly" half of D-733 is assertable per call. */
const reporter = (): { messages: string[]; report: (message: string) => void } => {
  const messages: string[] = [];
  return { messages, report: (message: string) => void messages.push(message) };
};

describe("prank score bridge", () => {
  it("publishes the existing score.awarded payload, with a running total", () => {
    const bus = new GameEventBus();
    const seen: { points: number; reason: string; total: number }[] = [];
    bus.on("score.awarded", (payload) => void seen.push(payload));

    const bridge = createPrankScoreBridge(bus);
    bridge.award(150, "prank.fire_alarm");
    bridge.award(60, "prank.pull_my_finger");

    // The payload is `GameEventMap["score.awarded"]` (`packages/shared/src/events.ts:67`) field-for-field: no new
    // event, no extra key, because `packages/ui`'s score box mirrors that shape and `packages/shared/**` is
    // Architecture-owned (consumed, not extended). `total` is the ledger, not the award.
    expect(seen).toEqual([
      { points: 150, reason: "prank.fire_alarm", total: 150 },
      { points: 60, reason: "prank.pull_my_finger", total: 210 },
    ]);
    expect(bridge.total).toBe(210);
  });

  it("invents no second score event", () => {
    const bus = new GameEventBus();
    const summaries: unknown[] = [];
    const awards: unknown[] = [];
    bus.on("score.summary", (payload) => void summaries.push(payload));
    bus.on("score.awarded", (payload) => void awards.push(payload));

    const bridge = createPrankScoreBridge(bus);
    bridge.award(150, "prank.fire_alarm");

    // SCI-001 owns the summary (and the score system behind it). A shell that emitted one would be a second
    // publisher of a score aggregate before that aggregate exists.
    expect(awards).toHaveLength(1);
    expect(summaries).toEqual([]);
  });

  it("drops a zero or non-finite award instead of publishing a score that did not happen", () => {
    const bus = new GameEventBus();
    const seen: unknown[] = [];
    bus.on("score.awarded", (payload) => void seen.push(payload));
    const observed: [number, number][] = [];

    const bridge = createPrankScoreBridge(bus, (points, total) => void observed.push([points, total]));
    bridge.award(0, "prank.free");
    bridge.award(Number.NaN, "prank.broken");
    bridge.award(Number.POSITIVE_INFINITY, "prank.broken");

    expect(seen).toEqual([]);
    expect(observed).toEqual([]);
    expect(bridge.total).toBe(0);

    // A negative award does land: no shipped record authors one, and a future penalty is legitimate score
    // movement, so the filter is "did nothing happen", not "was the number pleasant".
    bridge.award(-30, "penalty.test");
    expect(seen).toHaveLength(1);
    expect(bridge.total).toBe(-30);
  });

  it("hands the shell's own observer the same total the event carries", () => {
    const bus = new GameEventBus();
    const eventTotals: number[] = [];
    bus.on("score.awarded", (payload) => void eventTotals.push(payload.total));
    const observed: [number, number][] = [];

    const bridge = createPrankScoreBridge(bus, (points, total) => void observed.push([points, total]));
    bridge.award(150, "prank.fire_alarm");
    bridge.award(150, "prank.fire_alarm");

    // A callback rather than a bus subscription on purpose: boot reads this for its own tally without becoming a
    // second listener to an event it emitted a moment earlier.
    expect(observed).toEqual([
      [150, 150],
      [150, 300],
    ]);
    expect(eventTotals).toEqual([150, 300]);
  });
});

describe("prank registry view (INT-001's one-question port)", () => {
  const lookup = (calls: PrankId[]): PrankDefinitionLookup => ({
    definition: (prankId) => {
      calls.push(prankId);
      return prankId === ALARM_ID ? ({ id: ALARM_ID } as unknown as PrankDefinition) : undefined;
    },
  });

  it("answers registered with a defined value, and unregistered with undefined — never null", () => {
    const calls: PrankId[] = [];
    const registry = prankRegistryFor(lookup(calls));

    // The exact expression the prompt system runs (`interaction-prompt-system.ts:636`). A `null` here is defined,
    // so it would answer "this build can start it" for every hook and prompt at all twelve hooked hallway props —
    // D-741's dead-prompt defect, arriving from the shell instead of from the system.
    const registered = registry.definition(ALARM_ID);
    const unregistered = registry.definition("prank.locker_open" as PrankId);

    expect(registered !== undefined).toBe(true);
    expect(unregistered).toBeUndefined();
    expect(unregistered).not.toBeNull();
    expect(calls).toEqual([ALARM_ID, "prank.locker_open" as PrankId]);
  });

  it("reduces a definition to nothing, so the prompt cannot read its stages", () => {
    const registry = prankRegistryFor(lookup([]));
    const answer = registry.definition(ALARM_ID);

    // D-745: the prompt asks "registered, yes or no". Handing it `heat`, `cooldownSeconds` or `flow` is what
    // invites a second gatekeeper in the prompt path, which is the thing D-745 exists to keep single-owned.
    expect(answer).toEqual({});
    expect(Object.keys(answer as object)).toEqual([]);
  });
});

describe("shipped prank loader (the grammar's own gate, with D-733 reporting)", () => {
  it("parses every shipped record and reports nothing", () => {
    const records = shippedPrankRecords();
    const { messages, report } = reporter();

    const definitions = loadShippedPrankDefinitions(records, report);

    expect(definitions).toHaveLength(records.length);
    expect(definitions.map((definition) => definition.id)).toEqual(records.map((record) => record.id as PrankId));
    expect(messages).toEqual([]);
  });

  it("refuses a record the grammar rejects, names it, and registers the rest", () => {
    const records = shippedPrankRecords();
    const alarm = recordWithId(records, "prank.fire_alarm");
    // `tier` is a closed enum in the grammar; this is the smallest way to make a record contradict 04.
    const broken = { ...alarm, id: "prank.test_bad_tier", tier: "mythic" };
    const { messages, report } = reporter();

    const definitions = loadShippedPrankDefinitions([...records, broken], report);

    expect(definitions.map((definition) => definition.id)).toEqual(records.map((record) => record.id as PrankId));
    expect(messages).toHaveLength(1);
    expect(messages[0]).toMatch(/^prank-registry: prank\.test_bad_tier refused — /u);
  });

  it("names a record that has no id, so a malformed file still identifies itself", () => {
    const { messages, report } = reporter();

    expect(loadShippedPrankDefinitions([{ tier: "high" }], report)).toEqual([]);
    expect(messages).toHaveLength(1);
    expect(messages[0]).toContain("<record with no id>");
  });

  it("survives a record that is not an object at all", () => {
    const { messages, report } = reporter();

    expect(loadShippedPrankDefinitions(["not a record", null], report)).toEqual([]);
    expect(messages).toHaveLength(2);
  });
});

describe("interact input port (one seam, one press)", () => {
  /**
   * The seam `boot()` actually hands over: `BootHandle.input`, whose edge is already retired by
   * `FixedLoop.step()`'s `beginTick()` before any system reads (`packages/game-core/src/core/fixed-loop.ts:442`).
   * `edgeRetired` models that state: `pressed()` answers false for a press the seam has already consumed.
   */
  const fakeInput = (state: { held: boolean; pressed: boolean; edgeRetired?: boolean | undefined }): {
    port: ReturnType<typeof interactInputPort>;
    asked: InputAction[];
  } => {
    const asked: InputAction[] = [];
    const port = interactInputPort({
      pressed: (action: InputAction) => {
        asked.push(action);
        return state.pressed && state.edgeRetired !== true;
      },
      held: (action: InputAction) => {
        asked.push(action);
        return state.held;
      },
    });
    return { port, asked };
  };

  it("reads exactly the `interact` action, and nothing else", () => {
    const { port, asked } = fakeInput({ held: false, pressed: false });
    port.pressed(INTERACTION_PROMPT_ACTION);

    // One seam, one action (D-745). The port is written so a caller cannot steer it with the action it passes: the
    // port interface has a single method and no action parameter, and both reads inside it — the latch's `held`
    // and the seam's `pressed` — ask for the same frozen constant.
    expect(asked).toEqual([INTERACTION_PROMPT_ACTION, INTERACTION_PROMPT_ACTION]);
  });

  it("adopts a key that was already down instead of reporting a press", () => {
    const { port } = fakeInput({ held: true, pressed: false });

    // The first read of a port that opens mid-hold is an adopt, not a press: a phantom press would fire one prank
    // per boot off whatever the player was holding when the page loaded, which no per-tick assert would catch.
    expect(port.pressed(INTERACTION_PROMPT_ACTION)).toBe(false);

    // And the hold itself never reaches the prompt, however long it lasts — INT-001's seam takes a press, because
    // `held` would re-fire the prank every tick the key is down (cooldown would mask it, wrongly).
    expect(port.pressed(INTERACTION_PROMPT_ACTION)).toBe(false);
    expect(port.pressed(INTERACTION_PROMPT_ACTION)).toBe(false);
  });

  it("takes the seam's own rising edge off held() when the adapter's edge has already been retired", () => {
    const state = { held: true, pressed: false, edgeRetired: true };
    const { port } = fakeInput(state);

    expect(port.pressed(INTERACTION_PROMPT_ACTION)).toBe(false); // adopt
    state.held = false;
    expect(port.pressed(INTERACTION_PROMPT_ACTION)).toBe(false); // release, so the next press is eligible
    state.held = true;

    // This is the branch that makes a key pressed *during* a tick read as one press. Without the `held`-based
    // latch the port would answer false forever once `input.pressed` was retired, and `interact` would be dead.
    expect(port.pressed(INTERACTION_PROMPT_ACTION)).toBe(true);
    expect(port.pressed(INTERACTION_PROMPT_ACTION)).toBe(false); // one press, one press
  });

  it("passes the adapter's own edge through, once", () => {
    const state = { held: true, pressed: true, edgeRetired: false };
    const { port } = fakeInput(state);

    // When `beginTick()` has not run yet — a host that reads before stepping, as the loop's own first tick does —
    // the seam's `pressed()` is authoritative and must not be swallowed by the latch.
    expect(port.pressed(INTERACTION_PROMPT_ACTION)).toBe(true);
    state.pressed = false;
    expect(port.pressed(INTERACTION_PROMPT_ACTION)).toBe(false);
  });
});

describe("playerFacingFromYaw (the basis INT-001's facing gate measures against)", () => {
  const length = (vector: Vector3): number => Math.hypot(vector.x, vector.y, vector.z);

  it("is the character basis, not the camera basis", () => {
    // `movementBasisFor(yaw)` is `{ x: -sin(yaw), z: -cos(yaw) }` and is the camera rig's forward
    // (`apps/web/src/three-scene-adapter.ts`). It points away from where Roger stands, so measuring facing with it
    // makes the prompt active behind him and inactive in front of him — the sign is the whole test.
    expect(playerFacingFromYaw(0)).toEqual({ x: 0, y: 0, z: 1 });
    const quarterTurn = playerFacingFromYaw(Math.PI / 2);
    expect(quarterTurn.x).toBeCloseTo(1, 12);
    expect(quarterTurn.z).toBeCloseTo(0, 12);
    expect(quarterTurn.x).toBeGreaterThan(0);
  });

  it("stays unit length and horizontal all the way round", () => {
    for (const yaw of [0, 0.7, Math.PI / 2, Math.PI, 3.3 * Math.PI]) {
      const facing = playerFacingFromYaw(yaw);
      expect(facing.y).toBe(0); // a vertical component would make facing depend on how far below the prop he is
      expect(length(facing)).toBeCloseTo(1, 12);
    }
  });

  it("is the vector the facing gate dots against the offset to a prop", () => {
    // A prop on Roger's +Z axis is dead ahead at yaw 0 (dot 1), behind him at yaw π (dot -1) and quarter-off at
    // yaw π/2 (dot 0). The fire alarm pull station sits at z = -7.5 on the north wall
    // (`packages/content/json/props/hallway_north_1.json`), so it is dead ahead at yaw π — the reason the basis's
    // sign is the fact worth pinning, and the reason a camera-basis vector would flip every prompt in the game.
    const offset: Vector3 = { x: 0, y: 0, z: 1 };
    const dotAt = (yaw: number): number => {
      const facing = playerFacingFromYaw(yaw);
      return facing.x * offset.x + facing.z * offset.z;
    };

    // INT-001 deliberately leaves the facing *threshold* unset (`FACING_COS_MIN` is 0.707 ≈ ±45°, and its own
    // comment says "no canon number"). This asserts only the basis the dot is built from.
    expect(dotAt(0)).toBeCloseTo(1, 12);
    expect(dotAt(Math.PI)).toBeCloseTo(-1, 12);
    expect(dotAt(Math.PI / 2)).toBeCloseTo(0, 12);
  });
});

describe("prompt candidates from prop records (D-742's hook-gated offer)", () => {
  const alarmRecord = {
    id: "prop.fire_alarm.basic",
    interactable: true,
    displayName: "Fire Alarm Pull Station",
    position: ALARM_POSITION,
    requiredVerb: "E",
    hooks: { on_interact: "interaction.hook.prank_fire_alarm" },
  };

  it("offers only interactable props that carry an interact hook", () => {
    const { messages, report } = reporter();

    const candidates = promptCandidatesFromPropRecords(
      [
        alarmRecord,
        // Not a prompt at all: `interactable` absent, or present and false.
        { id: "prop.crate.stack", position: ALARM_POSITION },
        { id: "prop.crate.other", interactable: false, hooks: { on_interact: "interaction.hook.x" } },
        // Interactable, but the hook is on some other event — PRNK-001's records carry `on_use` on several props.
        { id: "prop.locker.a", interactable: true, position: ALARM_POSITION, hooks: { on_use: "prank.locker_open" } },
        { id: "prop.locker.b", interactable: true, position: ALARM_POSITION, hooks: null },
        // Junk, because these records come off disk through `JSON.parse`.
        "not a record",
        null,
        42,
      ],
      report,
    );

    // A silent skip is right here: a prop with no interact hook is not a prompt candidate, and reporting each of
    // the pack's forty-odd plain props would bury the one line that means something.
    expect(candidates.map((candidate) => candidate.id)).toEqual(["prop.fire_alarm.basic"]);
    expect(messages).toEqual([]);
  });

  it("carries the fields the start request is built from", () => {
    const [candidate] = promptCandidatesFromPropRecords([alarmRecord]);

    // `propId` and `requiredVerb` are the two fields D-743 says the executor matches (`wrong_verb` is a refusal
    // reason), and `hookRef` is what INT-001's `prankIdForHook` resolves. `id === propId` because the candidate is
    // the prop: `kind: "prop"` is what keeps the system's entity/prop split honest.
    expect(candidate).toEqual({
      id: "prop.fire_alarm.basic",
      kind: "prop",
      position: ALARM_POSITION,
      displayName: "Fire Alarm Pull Station",
      propId: "prop.fire_alarm.basic",
      hookRef: "interaction.hook.prank_fire_alarm",
      requiredVerb: "E",
    });
  });

  it("falls back to the bounds centre and to the id, and omits a verb the record does not carry", () => {
    const [candidate] = promptCandidatesFromPropRecords([
      {
        id: "prop.alarm.bounds_only",
        interactable: true,
        bounds: { min: { x: -1, y: 1, z: 2 }, max: { x: 3, y: 3, z: 6 } },
        requiredVerb: "",
        hooks: { on_interact: "interaction.hook.x" },
      },
    ]);

    // The pack places some props by bounds alone; taking the centre keeps the reach test measuring the prop rather
    // than the origin. An empty `requiredVerb` is left off rather than offered as `""`, because the executor
    // compares the verb it is handed against `definition.triggerVerb` and `""` would refuse every press.
    expect(candidate?.position).toEqual({ x: 1, y: 2, z: 4 });
    expect(candidate?.displayName).toBe("prop.alarm.bounds_only");
    expect(candidate).not.toHaveProperty("requiredVerb");
  });

  it("reports a promptable prop that is nowhere in the world", () => {
    const { messages, report } = reporter();
    const unplaced = { id: "prop.nowhere.test", interactable: true, hooks: { on_interact: "interaction.hook.x" } };

    expect(promptCandidatesFromPropRecords([unplaced], report)).toEqual([]);

    // Interactable, hooked, and no placement is a pack bug, not a design decision — and it is the one case where a
    // prop silently disappearing from the prompt would cost a whole prank with nothing on screen to explain it.
    expect(messages).toEqual([
      "prank-candidates: prop.nowhere.test is interactable with no position — not offered as a prompt target",
    ]);
  });
});

describe("prank effect to vfx cues (D-744's publish-and-draw split)", () => {
  const alarmDefinition = (): PrankDefinition =>
    parsePrankDefinition(recordWithId(shippedPrankRecords(), "prank.fire_alarm"), "prank.fire_alarm");

  it("takes the cue id from the registered record, not from the event", () => {
    const { messages, report } = reporter();

    const cues = prankEffectVfxCues(alarmDefinition(), { prankId: "prank.fire_alarm", position: ALARM_POSITION }, report);

    // `prank.effect` carries only `{ prankId, position, noisePriority }` — there is no `vfxId` on it, so the id has
    // to come from the record. Only `vfx.steam_burst` qualifies: `cue.alarm_ring` and `cue.fire_bell_loop` are the
    // audio steps in the same array, and PRNK-002 authors no audio. Both ids are ones `content:validate`
    // cross-references, so the shell cannot invent a cue the renderer has no asset for.
    expect(cues).toEqual([{ vfxId: "vfx.steam_burst", position: ALARM_POSITION }]);
    expect(messages).toEqual([]);
  });

  it("draws at the executor's effect position", () => {
    const effectPosition: Vector3 = { x: 4.5, y: 1.4, z: -7.5 };
    const [cue] = prankEffectVfxCues(alarmDefinition(), { prankId: "prank.fire_alarm", position: effectPosition });

    // The prop's position, not Roger's: the start request carries the prop's placement, so the burst appears on
    // the wall he pulled rather than on his chest.
    expect(cue?.position).toBe(effectPosition);
  });

  it("reports a prank whose definition never registered, instead of drawing nothing quietly", () => {
    const { messages, report } = reporter();

    expect(prankEffectVfxCues(undefined, { prankId: "prank.ghost", position: ALARM_POSITION }, report)).toEqual([]);
    expect(messages).toEqual(["prank-vfx: prank.ghost is not registered — no effect cue to spawn"]);
  });

  it("reports a registered prank with no `vfx.*` step", () => {
    const { messages, report } = reporter();
    const audioOnly = { effectSteps: ["cue.alarm_ring"] } as unknown as PrankDefinition;

    expect(prankEffectVfxCues(audioOnly, { prankId: "prank.beep", position: ALARM_POSITION }, report)).toEqual([]);

    // A prank that fires with nothing on screen reads to a player as a dead keybind. The record is legal — the
    // grammar does not require a vfx step — so this is a report, not a refusal.
    expect(messages).toEqual(["prank-vfx: prank.beep has no vfx.* effect step — the prank fires with nothing on screen"]);
  });
});

describe("interact overlay segment (INT-001's smoke line, from the snapshot)", () => {
  const snapshot = (overrides: Partial<InteractionPromptSnapshot> = {}): InteractionPromptSnapshot => ({
    targetId: null,
    prompt: null,
    blocked: "no_candidates",
    nearestTargetId: null,
    distanceM: null,
    rangeM: 1.8,
    facingDot: null,
    facingActive: false,
    eligibleCount: 0,
    candidateCount: 0,
    hookReport: null,
    interact: {
      pressed: false,
      acted: false,
      skipped: null,
      targetId: null,
      prankId: null,
      verb: null,
      request: null,
      refusalReason: null,
    },
    lastStartError: null,
    portError: null,
    startRequests: 0,
    promptsPublished: 0,
    ...overrides,
  });

  it("names the prop, the copy, and what the two gates measured", () => {
    expect(
      interactOverlaySegment(
        snapshot({
          targetId: "prop.fire_alarm.basic" as EntityId,
          prompt: "E — Fire Alarm Pull Station",
          blocked: "none",
          distanceM: 0.94,
          rangeM: 1.8,
          facingDot: 0.993,
          facingActive: true,
        }),
      ),
    ).toBe('interact: prop.fire_alarm.basic "E — Fire Alarm Pull Station" d0.94/1.80 dot0.99');
  });

  it("drops the reach and facing terms when the snapshot has no measurement to show", () => {
    // `distanceM: null` is the no-pose case and `facingActive: false` is the veto firing — showing `d0.00/1.80` or
    // `dot0.00` for either would read as a measurement of zero rather than as the absence of one.
    expect(
      interactOverlaySegment(
        snapshot({ targetId: "prop.fire_alarm.basic" as EntityId, prompt: null, blocked: "none", facingDot: 0.4 }),
      ),
    ).toBe("interact: prop.fire_alarm.basic");
  });

  it("says why nothing is prompting, and names the nearest candidate", () => {
    // The distinction the smoke test needs: "no target in reach" against "the thing beside the player is one this
    // build cannot start". Without `nearest=` and `hook=` these two collapse into one indistinguishable line.
    expect(
      interactOverlaySegment(snapshot({ blocked: "out_of_range", nearestTargetId: "prop.locker.a" as EntityId })),
    ).toBe("interact: none (out_of_range nearest=prop.locker.a)");

    expect(
      interactOverlaySegment(
        snapshot({
          blocked: "no_eligible_hook",
          nearestTargetId: "prop.fire_alarm.basic" as EntityId,
          hookReport: "interaction.hook_unavailable: prop.fire_alarm.basic → prank.ghost — no definition",
        }),
      ),
    ).toBe(
      "interact: none (no_eligible_hook nearest=prop.fire_alarm.basic " +
        "hook(interaction.hook_unavailable: prop.fire_alarm.basic → prank.ghost — no definition))",
    );

    expect(interactOverlaySegment(snapshot())).toBe("interact: none (no_candidates)");
  });
});

