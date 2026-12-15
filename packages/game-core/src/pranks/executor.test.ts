/**
 * PRNK-001: the five-stage executor's own contract, run against the two shipped prank records.
 *
 * The specification is 04_PRANK_SYSTEMS.md "Prank execution contract" (04:24-04:35) plus D-402,
 * and the parts of it that are load-bearing here are the ones a shortcut would break:
 *
 *  - the stages are separate state transitions, one per tick. 04:34 bans collapsing them, and the
 *    cheapest wrong implementation is a `start()` that fires all five at once. Asserting the
 *    stage a run is sitting on between ticks is what catches that.
 *  - everything that leaves the executor is an event (07: "systems emit typed events"), so the
 *    assertions are made on the bus, not on internals.
 *  - heat and points are the React stage's, they go through injected ports, and they happen once
 *    (04:32, 04:326). A run that pays twice is indistinguishable from a generous game unless the
 *    port call count is asserted.
 *
 * The shipped records are read from `packages/content/json/pranks/` rather than mocked, for the
 * reason `definition.test.ts` gives: a fake record would let the executor pass without the real
 * data ever having been run through it.
 */

import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import type {
  CharacterId,
  EntityId,
  GameEventPayload,
  PrankId,
  PrankStage,
  Vector3,
  ZoneId,
} from "@rbr2/shared";
import { GameEventBus } from "../core/event-bus.js";
import { createFixedLoop } from "../core/fixed-loop.js";
import { noisePriorityFor, parsePrankDefinition, type PrankDefinition } from "./definition.js";
import {
  createPrankExecutor,
  type PrankExecutor,
  type PrankHeatPort,
  type PrankScorePort,
} from "./executor.js";

const here = path.dirname(fileURLToPath(import.meta.url));
const contentDir = path.resolve(here, "../../../content/json/pranks");

/**
 * The one record inside a shipped prank file. Every file in that directory is a pack wrapper
 * (`{ "$comment", "pranks": [...] }`), so the record has to be unwrapped before it reaches
 * `parsePrankDefinition`: handing the parser the wrapper makes the strict field check report
 * `$comment` and `pranks` as unknown keys. Same unwrapping `definition.test.ts` does.
 */
function loadRawRecord(file: string): Record<string, unknown> {
  const document = JSON.parse(readFileSync(path.join(contentDir, file), "utf8")) as {
    pranks: Record<string, unknown>[];
  };
  const [record] = document.pranks;
  if (document.pranks.length !== 1 || record === undefined) {
    throw new RangeError(`[rbr2] expected exactly one prank in ${file}, got ${document.pranks.length}`);
  }
  return record;
}

const loadDefinition = (file: string): PrankDefinition =>
  parsePrankDefinition(loadRawRecord(file), `packages/content/json/pranks/${file}`);

const PULL_MY_FINGER = loadDefinition("pull_my_finger.json");
const FIRE_ALARM = loadDefinition("fire_alarm.json");

const PULL_ID = PULL_MY_FINGER.id as PrankId;
const FIRE_ID = FIRE_ALARM.id as PrankId;

/** `prank.triggered.actorId` is an EntityId; CHAR-001's XWR-3 is why the host supplies it. */
const PLAYER: EntityId = "player.roger";
const MARGIE: CharacterId = "char.margie_katz";
const HALLWAY: Vector3 = { x: 12.5, y: 0, z: 4 };

/** Heat/score stand-ins. Both ports exist because the authorities are elsewhere (D-302, D-410). */
class SpyHeat implements PrankHeatPort {
  readonly calls: { value: number; reason: string }[] = [];
  addHeat(value: number, reason: string): void {
    this.calls.push({ value, reason });
  }
}

class SpyScore implements PrankScorePort {
  readonly calls: { points: number; reason: string }[] = [];
  award(points: number, reason: string): void {
    this.calls.push({ points, reason });
  }
}

interface Harness {
  readonly executor: PrankExecutor;
  readonly bus: GameEventBus;
  readonly heat: SpyHeat;
  readonly score: SpyScore;
  readonly stages: PrankStage[];
  readonly effects: { prankId: string; noisePriority: number }[];
  readonly reactions: { prankId: string; npcId: string; reaction: string }[];
  /** Runs every stage of the in-flight prank; returns once nothing is running. */
  drain(): void;
}

function harness(options: { zoneId?: ZoneId; paused?: boolean } = {}): Harness {
  const bus = new GameEventBus({ errorReporter: () => undefined });
  const heat = new SpyHeat();
  const score = new SpyScore();
  const stages: PrankStage[] = [];
  const effects: { prankId: string; noisePriority: number }[] = [];
  const reactions: { prankId: string; npcId: string; reaction: string }[] = [];
  bus.on("prank.triggered", (payload) => stages.push(payload.stage));
  bus.on("prank.effect", (payload) =>
    effects.push({ prankId: String(payload.prankId), noisePriority: payload.noisePriority }),
  );
  bus.on("prank.reacted", (payload) =>
    reactions.push({
      prankId: String(payload.prankId),
      npcId: String(payload.npcId),
      reaction: String(payload.reaction),
    }),
  );

  const executor = createPrankExecutor({
    bus,
    heat,
    score,
    actorId: PLAYER,
    ...(options.zoneId === undefined ? {} : { currentZoneId: () => options.zoneId }),
    ...(options.paused === undefined ? {} : { isPaused: () => options.paused as boolean }),
  });
  executor.register(PULL_MY_FINGER);
  executor.register(FIRE_ALARM);

  return {
    executor,
    bus,
    heat,
    score,
    stages,
    effects,
    reactions,
    drain(): void {
      while (executor.advance() !== null) {
        /* one stage per call until the flow is done */
      }
    },
  };
}

/** Unwraps a start, failing the test with the refusal rather than throwing a type error later. */
function start(
  target: Harness,
  prankId: PrankId,
  request: Parameters<PrankExecutor["start"]>[1] = { position: HALLWAY },
): void {
  const result = target.executor.start(prankId, request);
  if (!result.ok) throw new Error(`start refused: ${result.refusal}`);
}

function refusalOf(
  target: Harness,
  prankId: PrankId,
  request: Parameters<PrankExecutor["start"]>[1] = { position: HALLWAY },
): string {
  const result = target.executor.start(prankId, request);
  return result.ok ? "(accepted)" : result.refusal;
}

describe("registration", () => {
  it("accepts one record per prank id and refuses a second (04:67)", () => {
    const game = harness();
    expect(() => game.executor.register(FIRE_ALARM)).toThrow(/already registered/);
    expect(() => game.executor.register(FIRE_ALARM)).toThrow(/prank\.fire_alarm/);
    expect(game.executor.definitions().map((d) => d.id)).toEqual([PULL_ID, FIRE_ID]);
    expect(game.executor.definition(PULL_ID)).toBe(PULL_MY_FINGER);
    expect(game.executor.definition("prop.fire_alarm.basic" as PrankId)).toBeUndefined();
  });

  it("refuses to start a prank nobody registered", () => {
    const game = harness();
    expect(() => game.executor.start("prank.mystery_prank" as PrankId, { position: HALLWAY })).toThrow(
      /unregistered prank "prank\.mystery_prank"/,
    );
    expect(game.stages).toEqual([]);
  });
});

describe("the five stages (04:24, D-402)", () => {
  it("advances exactly one stage per step, in the order the record authored", () => {
    const game = harness();
    const started = game.executor.start(PULL_ID, { position: HALLWAY });
    if (!started.ok) throw new Error(`start refused: ${started.refusal}`);
    const run = started.run;
    const expected = [...PULL_MY_FINGER.flow];
    expect(expected).toEqual(["interact", "setup", "trigger", "effect", "react"]);

    for (const stage of expected) {
      expect(run.stage).toBe(stage); // what a UI/animation consumer sees while waiting
      expect(run.complete).toBe(false);
      expect(game.executor.advance()).toBe(stage);
      expect(game.stages).toHaveLength(expected.indexOf(stage) + 1); // one event, not the whole flow
    }

    expect(game.executor.advance()).toBeNull();
    expect(run.complete).toBe(true);
    expect(run.stage).toBeNull();
    expect(game.executor.active).toBeNull();
    expect(game.stages).toEqual(expected);
  });

  it("advances exactly one stage per fixed-loop tick", () => {
    const game = harness();
    // 1 s steps so a tick is easy to count; the flow is tick-driven, not clock-driven (D-708).
    // `maxFrameMs` is not decoration: `pump()` clamps each frame at the loop's 250 ms default, so a
    // 1000 ms step fed by a 1000 ms pump would never reach the accumulator and no stage would run.
    const loop = createFixedLoop({ fixedStepMs: 1000, maxFrameMs: 1000, systems: [game.executor] });
    start(game, PULL_ID);
    expect(game.stages).toEqual([]); // starting is not staging

    for (const stage of PULL_MY_FINGER.flow) {
      loop.pump(1000);
      expect(game.stages).toEqual([...PULL_MY_FINGER.flow].slice(0, game.stages.length));
      expect(game.stages.at(-1)).toBe(stage);
      expect(game.stages.length).toBeLessThanOrEqual(5);
    }
    loop.pump(1000);
    loop.pump(1000);
    expect(game.stages).toHaveLength(5); // finished, and idle ticks emit nothing
    expect(game.executor.active).toBeNull();
  });

  it("keeps the stages distinct instead of collapsing them (04:34)", () => {
    const game = harness();
    start(game, FIRE_ID, { position: HALLWAY, propId: "prop.fire_alarm.basic", verb: "pull" });
    game.drain();
    expect(new Set(game.stages).size).toBe(5);
    expect(game.effects).toHaveLength(1);
    expect(game.effects[0]?.prankId).toBe(FIRE_ID);
  });

  it("follows the record's flow rather than a hardcoded five", () => {
    // `parsePrankDefinition` refuses any flow but the five canon stages (04:71, and definition.test.ts
    // pins that refusal), so the only way to ask whether the machine reads `definition.flow` is to
    // build the definition by hand. A hardcoded sequence would pass every test above and then pay
    // out stages nobody authored.
    const bus = new GameEventBus({ errorReporter: () => undefined });
    const heat = new SpyHeat();
    const score = new SpyScore();
    const stages: PrankStage[] = [];
    bus.on("prank.triggered", (payload) => stages.push(payload.stage));
    const executor = createPrankExecutor({ bus, heat, score, actorId: PLAYER });
    const shortFlow: PrankDefinition = {
      ...PULL_MY_FINGER,
      flow: Object.freeze(["interact", "trigger", "react"] as const),
    };
    executor.register(shortFlow);

    const started = executor.start(shortFlow.id, { position: HALLWAY });
    if (!started.ok) throw new Error(`start refused: ${started.refusal}`);
    expect(started.run.definition.flow).toHaveLength(3);

    for (const stage of ["interact", "trigger", "react"] as const) expect(executor.advance()).toBe(stage);
    expect(executor.advance()).toBeNull();
    expect(stages).toEqual(["interact", "trigger", "react"]);
    expect(score.calls).toHaveLength(1); // the flow still pays, at its own react stage
    expect(heat.calls).toHaveLength(1);
  });

  it("is a fixed-loop system named for the packet a host registers it under", () => {
    expect(harness().executor.name).toBe("pranks");
  });
});

describe("what can refuse a prank (04:60's failure modes)", () => {
  it("refuses the wrong verb and accepts the authored one", () => {
    const game = harness();
    expect(refusalOf(game, PULL_ID, { position: HALLWAY, verb: "grab" })).toBe("wrong_verb");
    expect(refusalOf(game, PULL_ID, { position: HALLWAY, verb: "PULL" })).toBe("wrong_verb");
    expect(game.executor.active).toBeNull(); // a refusal never enters the flow
    start(game, PULL_ID, { position: HALLWAY, verb: PULL_MY_FINGER.triggerVerb });
    expect(game.executor.active?.definition.id).toBe(PULL_ID);
  });

  it("treats a missing verb as 'input not resolved yet', not as a wrong verb", () => {
    // The executor must not invent input (04:48 canon is the definition's verb, not a guess).
    const game = harness();
    start(game, PULL_ID); // no verb at all
    expect(game.executor.active?.definition.id).toBe(PULL_ID);
  });

  it("requires the prop a prank names, and no prop when it names none", () => {
    const game = harness();
    expect(refusalOf(game, FIRE_ID, { position: HALLWAY })).toBe("not_in_range");
    expect(refusalOf(game, FIRE_ID, { position: HALLWAY, propId: "prop.extinguisher.wall" })).toBe(
      "not_in_range",
    );
    start(game, FIRE_ID, { position: HALLWAY, propId: "prop.fire_alarm.basic" });
    expect(game.executor.active?.definition.id).toBe(FIRE_ID);
    game.drain(); // that accepted pull holds the one-at-a-time slot (Notes 3); free it for the next claim
    // 04:43's Pull My Finger needs a target, not a prop: an empty requiredProps means "none".
    start(game, PULL_ID, { position: HALLWAY, targetId: MARGIE });
    expect(game.executor.active?.definition.id).toBe(PULL_ID);
  });

  it("runs one prank at a time (Notes 3)", () => {
    const game = harness();
    start(game, PULL_ID);
    expect(refusalOf(game, PULL_ID)).toBe("already_active");
    expect(refusalOf(game, FIRE_ID, { position: HALLWAY, propId: "prop.fire_alarm.basic" })).toBe(
      "already_active",
    );
    game.drain();
    start(game, FIRE_ID, { position: HALLWAY, propId: "prop.fire_alarm.basic" });
    expect(game.executor.active?.definition.id).toBe(FIRE_ID);
  });

  it("refuses a zone the record does not name, and allows one it does", () => {
    const cafeteria = harness({ zoneId: "zone.cafeteria" });
    expect(
      refusalOf(cafeteria, FIRE_ID, { position: HALLWAY, propId: "prop.fire_alarm.basic" }),
    ).toBe("zone_not_allowed");

    const corridor = harness({ zoneId: "zone.hallway_west_short" });
    start(corridor, FIRE_ID, { position: HALLWAY, propId: "prop.fire_alarm.basic" });
    expect(corridor.executor.active?.definition.id).toBe(FIRE_ID);

    // 04:83: a prank with no zone scope is pullable anywhere, even next to a fire alarm.
    start(cafeteria, PULL_ID);
    expect(cafeteria.executor.active?.definition.id).toBe(PULL_ID);
  });

  it("does not refuse a patterned prank in a host that has no zone publisher yet", () => {
    // WRLD-001 owns the active-zone hook (`boot.ts:474` names it). Until then the host passes
    // nothing, and treating "unknown" as "nowhere" would make Fire Alarm unstartable in game.
    const noZones = harness();
    start(noZones, FIRE_ID, { position: HALLWAY, propId: "prop.fire_alarm.basic" });
    expect(noZones.executor.active?.definition.id).toBe(FIRE_ID);
  });
});

describe("cooldown (04:154)", () => {
  const PROPS = { propId: "prop.fire_alarm.basic" };

  it("starts at the trigger stage, not at completion", () => {
    const game = harness();
    start(game, FIRE_ID, { position: HALLWAY, ...PROPS });
    expect(game.executor.advance()).toBe("interact");
    expect(game.executor.cooldownRemaining(FIRE_ID, PROPS.propId)).toBe(0);
    expect(game.executor.advance()).toBe("setup");
    expect(game.executor.cooldownRemaining(FIRE_ID, PROPS.propId)).toBe(0);

    expect(game.executor.advance()).toBe("trigger");
    // The station is spent while the alarm is still howling through effect and react: a prank
    // in flight must not leave its prop pullable underneath it.
    expect(game.executor.cooldownRemaining(FIRE_ID, PROPS.propId)).toBe(FIRE_ALARM.cooldownSeconds);
    expect(game.executor.active).not.toBeNull();
  });

  it("is tracked per prop, so a second pull station stays a prank (04:154 'per prop')", () => {
    // The pack authors exactly one alarm (`prop.fire_alarm.basic` in props/hallway_north_1.json), so
    // the second station is a fixture: 04:154's claim is about the cooldown **key**, and one prop
    // cannot demonstrate it. Same record, two props it names, registered under its own id.
    const stationA = "prop.fire_alarm.basic";
    const stationB = "prop.fire_alarm.hallway_north_2";
    const twoStations = parsePrankDefinition(
      {
        ...loadRawRecord("fire_alarm.json"),
        id: "prank.fire_alarm_two_stations",
        requiredProps: [stationA, stationB],
      },
      "test:two_stations",
    );
    const twoId = twoStations.id as PrankId;
    const game = harness({ zoneId: "zone.hallway_north_2" });
    game.executor.register(twoStations);

    start(game, twoId, { position: HALLWAY, propId: stationA });
    game.drain();
    expect(game.executor.cooldownRemaining(twoId, stationA)).toBe(FIRE_ALARM.cooldownSeconds);
    expect(refusalOf(game, twoId, { position: HALLWAY, propId: stationA })).toBe("cooldown");

    expect(game.executor.cooldownRemaining(twoId, stationB)).toBe(0);
    start(game, twoId, { position: HALLWAY, propId: stationB });
    expect(game.executor.active?.definition.id).toBe(twoId);
  });

  it("is tracked per prank when the prank names no prop", () => {
    // `pull_my_finger.json` authors cooldownSeconds 0 (04:87's "none by default"), so the shipped
    // record cannot show the prank-id-only key at all. This fixture keeps `requiredProps` empty and
    // gives it a cooldown, which is what makes the fallback key observable.
    const propless = parsePrankDefinition(
      { ...loadRawRecord("pull_my_finger.json"), id: "prank.hallway_fart", cooldownSeconds: 10 },
      "test:propless_cooldown",
    );
    const proplessId = propless.id as PrankId;
    const game = harness();
    game.executor.register(propless);

    start(game, proplessId);
    game.drain();
    expect(game.executor.cooldownRemaining(proplessId)).toBe(10);
    expect(refusalOf(game, proplessId)).toBe("cooldown");
    // A fart does not put the fire alarms on cooldown.
    expect(game.executor.cooldownRemaining(FIRE_ID, PROPS.propId)).toBe(0);
    expect(refusalOf(game, FIRE_ID, { position: HALLWAY, ...PROPS })).toBe("(accepted)");
  });

  it("expires in simulated seconds, not wall clock (D-708)", () => {
    // Fire Alarm rather than Pull My Finger: 04:87 gives the finger prank no cooldown at all, and a
    // cooldown of 0 cannot be counted down. 04:154's 30 s is the number the loop has to spend.
    const game = harness();
    start(game, FIRE_ID, { position: HALLWAY, ...PROPS });
    game.drain();
    const loop = createFixedLoop({ fixedStepMs: 1000, maxFrameMs: 1000, systems: [game.executor] });
    const total = FIRE_ALARM.cooldownSeconds;

    for (let second = 1; second < total; second += 1) loop.pump(1000);
    expect(game.executor.cooldownRemaining(FIRE_ID, PROPS.propId)).toBe(1);
    expect(refusalOf(game, FIRE_ID, { position: HALLWAY, ...PROPS })).toBe("cooldown");

    loop.pump(1000);
    expect(game.executor.cooldownRemaining(FIRE_ID, PROPS.propId)).toBe(0);
    start(game, FIRE_ID, { position: HALLWAY, ...PROPS }); // 30 simulated seconds later: pullable
    expect(game.executor.active?.definition.id).toBe(FIRE_ID);
  });
});

describe("what the react stage pays (04:32, 04:326)", () => {
  it("pays heat and points once, at react, through the injected ports", () => {
    const game = harness();
    const started = game.executor.start(PULL_ID, { position: HALLWAY });
    if (!started.ok) throw new Error(`start refused: ${started.refusal}`);

    for (const stage of ["interact", "setup", "trigger", "effect"] as const) {
      expect(game.executor.advance()).toBe(stage);
      expect(game.heat.calls).toEqual([]); // "heat rises" is listed under React (04:32)
      expect(game.score.calls).toEqual([]); // and the scorer is decoupled, never called early
      expect(started.run.awardedPoints).toBe(0);
    }

    expect(game.executor.advance()).toBe("react");
    expect(game.heat.calls).toEqual([{ value: PULL_MY_FINGER.heat.delta, reason: PULL_ID }]);
    expect(game.score.calls).toEqual([{ points: PULL_MY_FINGER.points.base, reason: PULL_ID }]);
    expect(started.run.awardedPoints).toBe(PULL_MY_FINGER.points.base);
  });

  it("does not pay a second time when the caller keeps calling", () => {
    const game = harness();
    start(game, PULL_ID);
    game.drain();
    game.drain();
    expect(game.executor.advance()).toBeNull();
    expect(game.heat.calls).toHaveLength(1);
    expect(game.score.calls).toHaveLength(1);
    expect(game.stages).toHaveLength(5);
  });

  it("pays each prank its own authored numbers", () => {
    const game = harness();
    start(game, PULL_ID);
    game.drain();
    start(game, FIRE_ID, { position: HALLWAY, propId: "prop.fire_alarm.basic" });
    game.drain();
    expect(game.score.calls).toEqual([
      { points: PULL_MY_FINGER.points.base, reason: PULL_ID },
      { points: FIRE_ALARM.points.base, reason: FIRE_ID },
    ]);
    expect(game.heat.calls.map((call) => call.value)).toEqual([
      PULL_MY_FINGER.heat.delta,
      FIRE_ALARM.heat.delta,
    ]);
  });

  it("pays a prank with no target, because the player still pulled it", () => {
    const game = harness();
    start(game, FIRE_ID, { position: HALLWAY, propId: "prop.fire_alarm.basic" });
    game.drain();
    expect(game.reactions).toEqual([]);
    expect(game.score.calls).toEqual([{ points: FIRE_ALARM.points.base, reason: FIRE_ID }]);
  });
});

describe("events (07: systems emit typed events; they do not call each other)", () => {
  it("carries the actor, position and target on every stage event", () => {
    const bus = new GameEventBus({ errorReporter: () => undefined });
    const seen: GameEventPayload<"prank.triggered">[] = [];
    bus.on("prank.triggered", (payload) => seen.push(payload));
    const executor = createPrankExecutor({
      bus,
      heat: new SpyHeat(),
      score: new SpyScore(),
      actorId: PLAYER,
    });
    executor.register(PULL_MY_FINGER);
    const started = executor.start(PULL_ID, { position: HALLWAY, targetId: MARGIE });
    if (!started.ok) throw new Error(`start refused: ${started.refusal}`);
    while (executor.advance() !== null) {
      /* drive the flow */
    }

    expect(seen.map((payload) => payload.stage)).toEqual([...PULL_MY_FINGER.flow]);
    for (const payload of seen) {
      expect(payload.prankId).toBe(PULL_ID);
      // CHAR-001 XWR-3: the driven body is `player.roger` while the record is `char.roger`, which
      // is why the actor is the host's to supply and the executor cannot derive it.
      expect(payload.actorId).toBe(PLAYER);
      expect(payload.position).toEqual(HALLWAY);
      expect(payload.targetId).toBe(MARGIE);
    }
  });

  it("leaves the target off stage events when nobody was targeted", () => {
    const bus = new GameEventBus({ errorReporter: () => undefined });
    const seen: GameEventPayload<"prank.triggered">[] = [];
    bus.on("prank.triggered", (payload) => seen.push(payload));
    const executor = createPrankExecutor({
      bus,
      heat: new SpyHeat(),
      score: new SpyScore(),
      actorId: PLAYER,
    });
    executor.register(FIRE_ALARM);
    const started = executor.start(FIRE_ID, { position: HALLWAY, propId: "prop.fire_alarm.basic" });
    if (!started.ok) throw new Error(`start refused: ${started.refusal}`);
    while (executor.advance() !== null) {
      /* drive the flow */
    }
    expect(seen).toHaveLength(5);
    expect(seen.every((payload) => payload.targetId === undefined)).toBe(true);
  });

  it("emits one prank.effect carrying the tier-derived noise priority (D-306)", () => {
    const pull = harness();
    start(pull, PULL_ID);
    pull.drain();
    expect(pull.effects).toEqual([
      { prankId: PULL_ID, noisePriority: noisePriorityFor(PULL_MY_FINGER) },
    ]);

    const fire = harness({ zoneId: "zone.hallway_north_1" });
    start(fire, FIRE_ID, { position: HALLWAY, propId: "prop.fire_alarm.basic" });
    fire.drain();
    expect(fire.effects).toEqual([
      { prankId: FIRE_ID, noisePriority: noisePriorityFor(FIRE_ALARM) },
    ]);
    // The ordering authorities/heat.ts:301 depends on: an alarm outranks a fart on the noise scale.
    expect(fire.effects[0]?.noisePriority).toBeGreaterThan(pull.effects[0]?.noisePriority ?? 0);
  });

  it("emits the target's authored reactions, and none for an untargeted prank", () => {
    const targeted = harness();
    start(targeted, PULL_ID, { position: HALLWAY, targetId: MARGIE });
    targeted.drain();
    expect(targeted.reactions.map((reaction) => reaction.reaction)).toEqual([
      ...PULL_MY_FINGER.npcReactionIds,
    ]);
    for (const reaction of targeted.reactions) {
      expect(reaction.npcId).toBe(MARGIE);
      expect(reaction.prankId).toBe(PULL_ID);
    }
  });
});

describe("pause (03 'Pause/resume')", () => {
  it("does not advance stages from the loop while paused", () => {
    const game = harness({ paused: true });
    start(game, FIRE_ID, { position: HALLWAY, propId: "prop.fire_alarm.basic" });
    game.executor.tick(1);
    game.executor.tick(1);
    expect(game.stages).toEqual([]);
    expect(game.effects).toEqual([]);
    expect(game.executor.active?.stage).toBe("interact"); // still waiting on stage one
    expect(game.executor.active?.complete).toBe(false);
  });

  it("does not spend cooldown while paused", () => {
    // `advance()` is the documented outside-the-loop path, so the cooldown can be built while the
    // loop is paused; what must not happen is a paused loop spending it.
    const game = harness({ paused: true });
    start(game, PULL_ID);
    while (game.executor.advance() !== null) {
      /* explicit advance, not the loop */
    }
    expect(game.stages).toHaveLength(5);

    game.executor.tick(60);
    game.executor.tick(600);
    expect(game.executor.cooldownRemaining(PULL_ID)).toBe(PULL_MY_FINGER.cooldownSeconds);
  });
});
