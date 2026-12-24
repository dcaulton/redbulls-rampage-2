/**
 * SCI-001: the smallest score system, run against the record that pays it.
 *
 * The specification is **D-746** (`docs/ws4/00_decisions.md:89-98`) and the row's exit gate
 * (`docs/ws4/01_sequence.md:96-98`): "one successful `prank.fire_alarm` awards exactly the record's
 * `points` once; a rejection awards zero; a second success after the cooldown awards again; the
 * overlay's `score:` segment reads the real number in `boot.test.ts`" — that last clause belongs to
 * `apps/web/src/boot.test.ts`; this file carries the other three.
 *
 * The executor is the real one and the record is the real one, read from
 * `packages/content/json/pranks/fire_alarm.json` the way `executor.test.ts` reads it, for the same
 * reason that file gives: a hand-built fixture would let a score system pass without the shipped
 * `points.base` ever having been paid. The points are read out of the parsed definition and pinned
 * against the number in the pack, so a content change moves this test instead of sliding under it.
 *
 * The executor's own contract — one award per run, at the React stage — is PRNK-001's, pinned in
 * `executor.test.ts`. Pinned here is the seam D-746 is about: that the award lands in an accumulator
 * and reaches the bus in the payload `packages/ui` mirrors, once per success, zero per refusal.
 */

import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import type { EntityId, GameEventPayload, PrankId, Vector3, ZoneId } from "@rbr2/shared";
import { GameEventBus } from "../core/event-bus.js";
import { parsePrankDefinition, type PrankDefinition } from "../pranks/definition.js";
import { createPrankExecutor, type PrankExecutor, type PrankHeatPort } from "../pranks/executor.js";
import { createScoreSystem, type ScoreSystem } from "./score.js";

const here = path.dirname(fileURLToPath(import.meta.url));
const contentDir = path.resolve(here, "../../../content/json/pranks");

/** Unwrapped exactly as `executor.test.ts:53-62` does — the pack files are `{ pranks: [...] }` wrappers. */
function loadDefinition(file: string): PrankDefinition {
  const document = JSON.parse(readFileSync(path.join(contentDir, file), "utf8")) as {
    pranks: Record<string, unknown>[];
  };
  const [record] = document.pranks;
  if (document.pranks.length !== 1 || record === undefined) {
    throw new RangeError(`[rbr2] expected exactly one prank in ${file}, got ${document.pranks.length}`);
  }
  return parsePrankDefinition(record, `packages/content/json/pranks/${file}`);
}

const FIRE_ALARM = loadDefinition("fire_alarm.json");
const FIRE_ID = FIRE_ALARM.id as PrankId;

/** `fire_alarm.json:10` — the prop the alarm requires, and the second half of the cooldown key. */
const ALARM_PROP = "prop.fire_alarm.basic";
/** `fire_alarm.json:14` — `{ "base": 150 }`. Read from the record, and pinned to 150 below. */
const POINTS = FIRE_ALARM.points.base;
/** `fire_alarm.json:15` — 30 s per prop (04:154), keyed `prankId + propId`. */
const COOLDOWN_SECONDS = FIRE_ALARM.cooldownSeconds;

const ALARM_POSITION: Vector3 = { x: 0, y: 1.4, z: 6.5 };
const ROGER: EntityId = "player.roger";

/** Heat is not this packet's subject; the executor requires the port, so it gets a mute one. */
class MuteHeat implements PrankHeatPort {
  addHeat(): void {
    /* the ladder is `core/heat.ts`'s, and PRNK-002 pinned the wiring */
  }
}

type Award = GameEventPayload<"score.awarded">;

interface Harness {
  readonly bus: GameEventBus;
  readonly score: ScoreSystem;
  readonly executor: PrankExecutor;
  readonly awards: Award[];
  readonly summaries: unknown[];
  readonly beats: string[];
  /** Starts the alarm prank the way the prompt path does; returns the refusal name, or null. */
  startOnly(overrides?: { verb?: string; propId?: string }): string | null;
  /** Starts it and runs it to the end; returns the refusal name, or null. */
  perform(overrides?: { verb?: string; propId?: string }): string | null;
  drain(): void;
}

function harness(options: { zoneId?: ZoneId | undefined } = {}): Harness {
  const bus = new GameEventBus({ errorReporter: () => undefined });
  const awards: Award[] = [];
  const summaries: unknown[] = [];
  /** One ordered stream: the stages and the award, in the order the bus saw them. */
  const beats: string[] = [];
  bus.on("score.awarded", (payload) => {
    awards.push(payload);
    beats.push("award");
  });
  bus.on("score.summary", (payload) => summaries.push(payload));
  bus.on("prank.triggered", (payload) => beats.push(`stage:${payload.stage}`));

  // The system under test *is* the executor's score port, so it has to be the object the executor
  // holds — not a parallel copy of it — and it has to exist before the first award is emitted.
  const score = createScoreSystem({ bus });
  const executor = createPrankExecutor({
    bus,
    heat: new MuteHeat(),
    score,
    actorId: ROGER,
    ...(options.zoneId === undefined ? {} : { currentZoneId: () => options.zoneId }),
  });
  executor.register(FIRE_ALARM);

  const request = (overrides: { verb?: string; propId?: string } = {}) => ({
    position: ALARM_POSITION,
    propId: overrides.propId ?? ALARM_PROP,
    // The record's own verb (`fire_alarm.json:9` — `"pull"`). PRNK-002's finding F-1 is that the shipped
    // *prop* record says `"E"`; that pair lives in the shell's prompt path, not here, and naming the
    // definition's verb keeps this file about scoring rather than about the mismatch.
    verb: overrides.verb ?? FIRE_ALARM.triggerVerb,
  });

  return {
    bus,
    score,
    executor,
    awards,
    summaries,
    beats,
    startOnly(overrides = {}): string | null {
      const result = executor.start(FIRE_ID, request(overrides));
      return result.ok ? null : result.refusal;
    },
    perform(overrides = {}): string | null {
      const refusal = this.startOnly(overrides);
      if (refusal !== null) return refusal;
      this.drain();
      return null;
    },
    drain(): void {
      executor.finishActive();
    },
  };
}

describe("the record this suite pays out of", () => {
  it("is the shipped alarm: 150 base points, 30 s per prop", () => {
    // If the pack changes, every total below changes with it — deliberately, and from one place.
    expect(POINTS).toBe(150);
    expect(COOLDOWN_SECONDS).toBe(30);
  });
});

describe("exit gate V-1: one successful prank, exactly the record's points, once", () => {
  it("pays 150 into a total that started at zero, and publishes one event", () => {
    const game = harness();
    expect(game.score.value()).toBe(0); // nothing published at construction, either
    expect(game.awards).toEqual([]);
    expect(game.perform()).toBeNull();

    expect(game.score.value()).toBe(POINTS);
    // Field-for-field `GameEventMap["score.awarded"]` (`packages/shared/src/events.ts:67`): the delta,
    // the prank id `executor.ts:272` passes as `reason`, and the accumulator's new value as `total`.
    expect(game.awards).toEqual([{ points: POINTS, reason: "prank.fire_alarm", total: POINTS }]);
  });

  it("pays at the payoff beat, not at the first stage", () => {
    const game = harness();
    expect(game.startOnly()).toBeNull();
    // One stage at a time: nothing is owed until the React stage calls `score.award` (`executor.ts:272`).
    for (const stage of ["interact", "setup", "trigger", "effect"]) {
      expect(game.executor.advance()).toBe(stage);
      expect(game.awards).toHaveLength(0);
      expect(game.score.value()).toBe(0);
    }
    expect(game.executor.advance()).toBe("react");
    expect(game.beats).toEqual([
      "stage:interact",
      "stage:setup",
      "stage:trigger",
      "stage:effect",
      "stage:react",
      "award",
    ]);
  });
});

describe("exit gate V-2: a rejection awards zero", () => {
  it("refuses the gates the executor owns without touching the total", () => {
    const cases: readonly { readonly name: string; readonly overrides: { verb?: string; propId?: string } }[] = [
      { name: "wrong_verb", overrides: { verb: "E" } },
      { name: "not_in_range", overrides: { propId: "prop.locker.basic" } },
    ];
    for (const testCase of cases) {
      const game = harness();
      expect(game.perform(testCase.overrides)).toBe(testCase.name);
      expect(game.score.value()).toBe(0);
      expect(game.awards).toEqual([]);
    }
  });

  it("refuses a prank the zone forbids, and a second start over an in-flight one", () => {
    const elsewhere = harness({ zoneId: "zone.north_entrance" });
    expect(elsewhere.perform()).toBe("zone_not_allowed");
    expect(elsewhere.score.value()).toBe(0);
    expect(elsewhere.awards).toEqual([]);

    const overlapping = harness();
    expect(overlapping.startOnly()).toBeNull();
    expect(overlapping.startOnly()).toBe("already_active");
    overlapping.drain();
    // One run, one award: the refused second start paid nothing of its own.
    expect(overlapping.awards).toHaveLength(1);
  });

  it("refuses an unregistered prank by throwing, before any score exists", () => {
    const game = harness();
    expect(() => game.executor.start("prank.mystery_prank" as PrankId, { position: ALARM_POSITION })).toThrow(
      /unregistered prank/,
    );
    expect(game.score.value()).toBe(0);
    expect(game.awards).toEqual([]);
  });
});

describe("exit gate V-3: a second success after the cooldown awards again", () => {
  it("refuses inside the window, then pays again, and the total accumulates instead of resetting", () => {
    const game = harness();
    expect(game.perform()).toBeNull();
    expect(game.score.value()).toBe(POINTS);
    expect(game.executor.cooldownRemaining(FIRE_ID, ALARM_PROP)).toBeGreaterThan(0);

    // Inside the window the executor is the one that says no, so the score never sees a call.
    expect(game.perform()).toBe("cooldown");
    expect(game.awards).toHaveLength(1);
    expect(game.score.value()).toBe(POINTS);

    // Cooldowns burn down on `tick`, in simulated seconds (D-708) — not on the wall clock. `tick` also
    // advances a stage, and with nothing in flight it must advance nothing and pay nothing.
    game.executor.tick(COOLDOWN_SECONDS);
    expect(game.executor.cooldownRemaining(FIRE_ID, ALARM_PROP)).toBe(0);
    expect(game.awards).toHaveLength(1);

    expect(game.perform()).toBeNull();
    expect(game.score.value()).toBe(POINTS * 2);
    expect(game.awards.map((award) => award.points)).toEqual([POINTS, POINTS]);
    // `total` is the accumulator, which is the field `hud-state.ts:194` copies into the score chip.
    expect(game.awards.map((award) => award.total)).toEqual([POINTS, POINTS * 2]);
  });

  it("burns the window down in simulated time, not in one call's arithmetic", () => {
    const game = harness();
    expect(game.perform()).toBeNull();
    // Half the window in quarter-second ticks is how a real run ages; the prank is still refused.
    for (let elapsed = 0; elapsed < COOLDOWN_SECONDS / 2; elapsed += 0.25) {
      game.executor.tick(0.25);
    }
    expect(game.perform()).toBe("cooldown");
    expect(game.score.value()).toBe(POINTS);
    for (let remaining = 0; remaining < COOLDOWN_SECONDS / 2; remaining += 0.25) {
      game.executor.tick(0.25);
    }
    expect(game.perform()).toBeNull();
    expect(game.score.value()).toBe(POINTS * 2);
  });
});

describe("the lines D-746 draws", () => {
  it("invents no second score event: `score.summary` has no publisher here", () => {
    // SD-2. The payload exists in `packages/shared` and has no consumer; publishing it would be a
    // second aggregate nobody reads, against a stop condition written to catch exactly that.
    const game = harness();
    expect(game.perform()).toBeNull();
    game.score.add(50, "test.stunt");
    expect(game.summaries).toEqual([]);
    expect(game.awards).toHaveLength(2);
  });

  it("accumulates through both names, because there is one implementation", () => {
    // `award` is `PrankScorePort`'s name (what the executor calls), `add` is D-746's name (what a host
    // or a test calls). Two bodies would be two chances to disagree about the total.
    const game = harness();
    game.score.add(40, "test.stunt_a");
    game.score.award(60, "test.stunt_b");
    expect(game.score.value()).toBe(100);
    expect(game.awards.map((award) => award.total)).toEqual([40, 100]);
    expect(game.awards.map((award) => award.reason)).toEqual(["test.stunt_a", "test.stunt_b"]);
  });

  it("publishes nothing for a score system built without a bus, and still accumulates", () => {
    // `ScoreSystemOptions.bus` is optional on `HeatSystemOptions`' shape (`heat.ts:67-72`): a host that
    // only wants a number gets one, and does not throw for wanting it.
    const quiet = createScoreSystem();
    quiet.award(POINTS, "prank.fire_alarm");
    expect(quiet.value()).toBe(POINTS);
  });
});

describe("an award that did not happen", () => {
  it("refuses zero and non-finite points with no event and no total change", () => {
    const game = harness();
    for (const points of [0, Number.NaN, Number.POSITIVE_INFINITY, Number.NEGATIVE_INFINITY]) {
      game.score.add(points, "test.nothing");
      expect(game.score.value()).toBe(0);
    }
    expect(game.awards).toEqual([]);

    // And once there is a total, a bad call still cannot poison it with `NaN`.
    expect(game.perform()).toBeNull();
    game.score.add(Number.NaN, "test.nothing");
    expect(game.score.value()).toBe(POINTS);
    expect(game.awards).toHaveLength(1);
  });

  it("honours a negative award, and clamps the accumulator at no floor nobody authored", () => {
    // SD-5: no shipped record authors a penalty, D-746 defers BUSTED score changes to a packet whose
    // authority can catch someone, and PRNK-002's bridge settled the same way (`prank-wiring.test.ts:122`).
    const game = harness();
    expect(game.perform()).toBeNull();
    game.score.add(-POINTS, "test.penalty");
    expect(game.score.value()).toBe(0);
    expect(game.awards.at(-1)).toEqual({ points: -POINTS, reason: "test.penalty", total: 0 });
    game.score.add(-25, "test.penalty");
    expect(game.score.value()).toBe(-25);
    expect(game.awards).toHaveLength(3);
  });
});
