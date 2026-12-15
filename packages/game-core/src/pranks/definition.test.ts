/**
 * PRNK-001 — the prank definition parser.
 *
 * Canon refs:
 *   04:9      — "Each prank is a named, authored interaction with fixed setup, trigger,
 *                effect, and reaction stages."
 *   04:71     — "flow is fixed for v0.1; do not add new stages without a decision record."
 *   04:69-73  — heat maps back to the tier, points must be defined, authorityIdentifiable
 *                must be set.
 *   D-409     — severity is a three-value tier (low/medium/high); numeric heat deltas are
 *                layered on top rather than replacing it.
 *
 * Two things are pinned here: the shipped records still parse (content and parser cannot
 * drift silently — 07 "Content loading"), and every rejection that would otherwise surface
 * as a prank misbehaving mid-flow surfaces at load with the file named.
 */

import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

import { describe, expect, it } from "vitest";

import {
  HEAT_DELTA_BY_TIER,
  PRANK_NOISE_PRIORITY,
  PRANK_STAGES,
  ZONE_MATCHER_PATTERN,
  heatDeltaFor,
  isZoneMatcher,
  noisePriorityFor,
  parsePrankDefinition,
  zoneAllowsPrank,
  zoneListAllows,
  type PrankDefinition,
  type PrankTierName,
} from "./definition.js";

/** Anchored to this file rather than `process.cwd()`, which `pnpm test` runs from the repo root. */
const PRANK_JSON_DIR = resolve(
  dirname(fileURLToPath(import.meta.url)),
  "../../../content/json/pranks",
);

/**
 * A shipped record, parsed from disk instead of copied into this file. If content gains a
 * field the parser rejects, or a value stops matching the canon citation, this fails.
 */
function shippedDefinition(file: string): PrankDefinition {
  const document = JSON.parse(readFileSync(resolve(PRANK_JSON_DIR, file), "utf8")) as {
    pranks: Record<string, unknown>[];
  };
  const [record] = document.pranks;
  if (document.pranks.length !== 1 || record === undefined) {
    throw new Error(`expected exactly one prank in ${file}`);
  }
  return parsePrankDefinition(record, `packages/content/json/pranks/${file}`);
}

/** A valid record built from 04:77-100, for field-by-field mutation in the tests below. */
function baseRecord(over: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    id: "prank.pull_my_finger",
    displayName: "Pull My Finger",
    tier: "low",
    flow: ["interact", "setup", "trigger", "effect", "react"],
    triggerVerb: "offer_finger",
    requiredProps: [],
    allowedZones: [],
    authorityIdentifiable: true,
    points: { base: 25, bonus: ["unwatched"] },
    cooldownSeconds: 0,
    setupSteps: ["extend_finger", "wiggle_finger"],
    effectSteps: ["cue.cartoon_fart", "vfx.stink_cloud"],
    reactSteps: ["bark.student_laugh"],
    npcReactionIds: ["bark.student_laugh"],
    audioCueIds: ["cue.cartoon_fart"],
    animationIds: ["roger.finger_pull", "npc.jump_back"],
    failureModes: ["target_walks_away"],
    notes: "04:77-100",
    ...over,
  };
}

const parse = (over: Record<string, unknown> = {}): PrankDefinition =>
  parsePrankDefinition(baseRecord(over), "test:prank");

/**
 * Asserts the parser rejects the record and that the message is the kind a designer can act
 * on: it names the source and the offending value. The parser throws RangeError (the same
 * contract authorities/tuning.ts uses), so a bad record cannot be mistaken for a bug in the
 * caller.
 */
function expectRejection(run: () => unknown, ...fragments: string[]): string {
  let message: string | undefined;
  try {
    run();
  } catch (error) {
    expect(error).toBeInstanceOf(RangeError);
    message = (error as RangeError).message;
  }
  if (message === undefined) throw new Error("expected a RangeError, but nothing was thrown");
  for (const fragment of fragments) {
    expect(message).toContain(fragment);
  }
  return message;
}

describe("shipped records", () => {
  it("parses Pull My Finger (04:77-100)", () => {
    const definition = shippedDefinition("pull_my_finger.json");

    expect(definition.id).toBe("prank.pull_my_finger");
    expect(definition.displayName).toBe("Pull My Finger");
    expect(definition.tier).toBe("low");
    // The verb in 04:82 is "(offer finger)" — a verb the player performs, distinct from the
    // generic interact that opens the flow.
    expect(definition.triggerVerb).toBe("offer_finger");
    // 04:84 "No prop required" — empty rather than absent, so the executor's prop gate is
    // skipped instead of demanding a prop nobody authored.
    expect(definition.requiredProps).toEqual([]);
    // 04:83 "Anywhere in the school" — an empty allow-list is how "anywhere" is encoded.
    expect(definition.allowedZones).toEqual([]);
    // 04:85 "Yes if watched" — the victim can trace it back, which is why the bonus id exists.
    expect(definition.authorityIdentifiable).toBe(true);
    expect(definition.points).toEqual({ base: 25, bonus: ["unwatched"] });
    // 04:89 "Cooldown: none" — zero means no cooldown, and the per-target variant is deferred.
    expect(definition.cooldownSeconds).toBe(0);
    // 04:87 gives a tier and no number, so the delta is derived, never invented here.
    expect(definition.heat).toEqual({ tier: "low", delta: HEAT_DELTA_BY_TIER.low });
    expect(definition.setupSteps).toEqual(["extend_finger", "wiggle_finger"]);
    expect(definition.reactSteps).toEqual(["bark.student_laugh"]);
    // 04:86's per-NPC reactions (Mario angry, Fat Freddy laughing) cannot be expressed by a
    // flat per-prank list — CCR-2 in docs/packets/PRNK-001.md.
    expect(definition.npcReactionIds).toEqual(["bark.student_laugh"]);
    expect(definition.failureModes).toEqual(["target_walks_away"]);
    expect(definition.notes).toContain("04:77-100");
  });

  it("parses Fire Alarm (04:145-159)", () => {
    const definition = shippedDefinition("fire_alarm.json");

    expect(definition.id).toBe("prank.fire_alarm");
    expect(definition.tier).toBe("high");
    expect(definition.triggerVerb).toBe("pull");
    // 04:148 "Prop: fire alarm handle" — already declared in json/props/hallway_north_1.json,
    // whose hooks.on_interact points back at this prank.
    expect(definition.requiredProps).toEqual(["prop.fire_alarm.basic"]);
    expect(definition.points).toEqual({ base: 150, bonus: ["escape_unidentified"] });
    expect(definition.cooldownSeconds).toBe(30); // 04:154, keyed per prop by the executor
    expect(definition.authorityIdentifiable).toBe(false); // 04:157 "No direct ID of Roger"
    expect(definition.failureModes).toEqual(["not_in_range", "already_active"]);
    expect(definition.audioCueIds).toContain("cue.fire_bell_loop");
  });

  it("carries the authored heat number instead of the tier default (04:52, 04:152)", () => {
    // Fire Alarm is the one numeric delta in canon, and it is deliberately off the tier
    // ladder (HEAT_DELTA_BY_TIER.high is 1): an authored number must survive parsing.
    const definition = shippedDefinition("fire_alarm.json");
    expect(definition.heat).toEqual({ tier: "high", delta: 2 });
    expect(definition.heat.delta).not.toBe(HEAT_DELTA_BY_TIER.high);
  });

  it("freezes every definition and shares the canon stage list", () => {
    for (const file of ["pull_my_finger.json", "fire_alarm.json"]) {
      const definition = shippedDefinition(file);
      // 04:71 fixes the flow, so the parser hands back the frozen canon array rather than a
      // per-record copy a caller could mutate into a sixth stage.
      expect(definition.flow).toBe(PRANK_STAGES);
      expect(Object.isFrozen(definition)).toBe(true);
      expect(Object.isFrozen(definition.points)).toBe(true);
      expect(Object.isFrozen(definition.allowedZones)).toBe(true);
    }
  });
});

describe("heat (D-302, D-409)", () => {
  it("derives the delta from the tier when the record omits heat", () => {
    for (const tier of ["low", "medium", "high"] as const satisfies readonly PrankTierName[]) {
      expect(parse({ tier }).heat).toEqual({ tier, delta: HEAT_DELTA_BY_TIER[tier] });
    }
    // The ladder is monotonic — a heavier prank cannot cost less heat.
    expect(HEAT_DELTA_BY_TIER.low).toBeLessThan(HEAT_DELTA_BY_TIER.medium);
    expect(HEAT_DELTA_BY_TIER.medium).toBeLessThan(HEAT_DELTA_BY_TIER.high);
  });

  it("refuses a delta that cannot raise heat", () => {
    expectRejection(() => parse({ heat: { tier: "low", delta: 0 } }), "heat.delta", "positive");
    expectRejection(() => parse({ heat: { tier: "low", delta: -1 } }), "heat.delta");
    expectRejection(() => parse({ heat: { tier: "low", delta: Number.NaN } }), "heat.delta");
  });

  it("requires the heat tier to be the record's tier (04:69)", () => {
    expectRejection(
      () => parse({ tier: "high", heat: { tier: "low", delta: 0.25 } }),
      "heat.tier",
      "map back to the tier",
    );
  });

  it("rejects a malformed heat block and a stray key inside it", () => {
    expectRejection(() => parse({ heat: "high" }), "heat");
    // A block with a tier and no number is the same half-finished claim as one with a number and no
    // tier, and the message has to name the field that is missing — `heat.delta`, not the block.
    expectRejection(() => parse({ heat: { tier: "low" } }), "heat.delta", "finite number");
    expectRejection(() => parse({ heat: { tier: "low", delta: 1, unit: "minutes" } }), "unit");
  });
});

describe("tier and flow", () => {
  it("accepts only the three D-409 tiers", () => {
    for (const tier of ["low", "medium", "high"] as const) {
      expect(parse({ tier }).tier).toBe(tier);
    }
    // "moderate" is a heat-tier word, not a prank-severity word; conflating them is how the
    // two vocabularies drift apart.
    expectRejection(() => parse({ tier: "moderate" }), "tier", "low, medium, high");
    expectRejection(() => parse({ tier: 3 }), "tier");
    expectRejection(() => parse({ tier: undefined }), "tier");
  });

  it("accepts only the five canon stages, in canon order", () => {
    expect(parse().flow).toEqual(["interact", "setup", "trigger", "effect", "react"]);
    // Swapping setup and trigger is the plausible typo; it changes when a prop is consumed.
    expectRejection(
      () => parse({ flow: ["interact", "trigger", "setup", "effect", "react"] }),
      "flow",
      "five canon stages in order",
    );
    expectRejection(
      () => parse({ flow: ["interact", "setup", "trigger", "effect"] }),
      "five canon stages in order",
    );
    expectRejection(
      () => parse({ flow: ["interact", "setup", "trigger", "effect", "react", "cleanup"] }),
      "five canon stages in order",
    );
    expectRejection(() => parse({ flow: "interact setup trigger effect react" }), "flow");
  });
});

describe("content id references", () => {
  it("requires a namespaced prank id", () => {
    // 04:67 — ids are namespaced; an unnamespaced id cannot be cross-referenced by the
    // validator, the save file, or the debug overlay.
    expectRejection(() => parse({ id: "pull_my_finger" }), "pull_my_finger", "prank.");
    expectRejection(() => parse({ id: "prop.pull_my_finger" }), "prank.");
    expect(parse({ id: "prank.hallway.fire_alarm" }).id).toBe("prank.hallway.fire_alarm");
  });

  it("requires required props to be prop ids", () => {
    expect(parse({ requiredProps: ["prop.fire_alarm.basic"] }).requiredProps).toEqual([
      "prop.fire_alarm.basic",
    ]);
    // "fire alarm handle" is how 04:148's prose would leak into content. It can never
    // resolve against a prop registry, so it fails at load rather than at pull time.
    expectRejection(() => parse({ requiredProps: ["fire alarm handle"] }), "requiredProps", "prop.");
    expectRejection(() => parse({ requiredProps: ["prop.fire_alarm.basic", "cue.alarm_ring"] }), "cue.alarm_ring");
    expectRejection(() => parse({ requiredProps: "prop.fire_alarm.basic" }), "requiredProps");
  });

  it("rejects a reference array that lists the same id twice", () => {
    // A duplicated cue would be played twice by anything that walks the list, and the debug
    // overlay would show two entries for one authored beat.
    expectRejection(
      () => parse({ audioCueIds: ["cue.cartoon_fart", "cue.cartoon_fart"] }),
      "audioCueIds",
      "twice",
    );
  });

  it("defaults the optional reference arrays and notes", () => {
    const record = baseRecord();
    for (const field of [
      "requiredProps",
      "allowedZones",
      "setupSteps",
      "effectSteps",
      "reactSteps",
      "npcReactionIds",
      "audioCueIds",
      "animationIds",
      "failureModes",
      "notes",
    ]) {
      delete record[field];
    }
    const definition = parsePrankDefinition(record, "test:.sparse");
    expect(definition.requiredProps).toEqual([]);
    expect(definition.allowedZones).toEqual([]);
    expect(definition.setupSteps).toEqual([]);
    expect(definition.npcReactionIds).toEqual([]);
    expect(definition.failureModes).toEqual([]);
    // Empty rather than undefined: consumers join/iterate it without a presence check.
    expect(definition.notes).toBe("");
  });
});

describe("zone matchers (04:150 'Hallways')", () => {
  it("accepts an exact zone id or one trailing wildcard", () => {
    expect(isZoneMatcher("zone.hallway_north_1")).toBe(true);
    expect(isZoneMatcher("zone.hallway*")).toBe(true);
    expect(isZoneMatcher("zone.wc*")).toBe(true);
    expect(isZoneMatcher("zone.hallway.north_1")).toBe(true);
    expect(ZONE_MATCHER_PATTERN.test("zone.hallway*")).toBe(true);
  });

  it("rejects anything that would match outside the zone graph", () => {
    // 07 owns the zone graph and adjacency, so a prank's reach is expressed against zone ids.
    // A bare or leading wildcard would silently widen a prank to zones nobody declared, and an
    // interior wildcard is a matcher language nothing in the runtime implements.
    expect(isZoneMatcher("*")).toBe(false);
    expect(isZoneMatcher("hallway*")).toBe(false); // 04:56's own example — CCR-1
    expect(isZoneMatcher("zone.*")).toBe(false);
    expect(isZoneMatcher("zone.hallway**")).toBe(false);
    expect(isZoneMatcher("zone.hallway*_*1")).toBe(false);
    expect(isZoneMatcher("zone.hallway_north_1*extra")).toBe(false);
    expect(isZoneMatcher("zone.")).toBe(false);
    expect(isZoneMatcher("")).toBe(false);
  });

  it("rejects a malformed matcher while parsing a record", () => {
    // Catching it here means the executor never has to guess what "hallway*" meant.
    expectRejection(() => parse({ allowedZones: ["hallway*"] }), "allowedZones", "hallway*");
    expectRejection(() => parse({ allowedZones: ["zone.hallway", "*"] }), "allowedZones");
    expect(parse({ allowedZones: ["zone.hallway*", "zone.classroom_104"] }).allowedZones).toEqual([
      "zone.hallway*",
      "zone.classroom_104",
    ]);
  });

  it("treats an empty allow-list as anywhere (04:83)", () => {
    const definition = parse({ allowedZones: [] });
    expect(zoneAllowsPrank(definition, "zone.cafeteria")).toBe(true);
    // "Anywhere in the school" is not one zone id, so a host that has not resolved a zone yet
    // must still be able to pull it.
    expect(zoneAllowsPrank(definition, undefined)).toBe(true);
    expect(zoneListAllows(definition.allowedZones, undefined)).toBe(true);
  });

  it("matches an exact entry exactly", () => {
    const definition = parse({ allowedZones: ["zone.hallway_north_1"] });
    expect(zoneAllowsPrank(definition, "zone.hallway_north_1")).toBe(true);
    expect(zoneAllowsPrank(definition, "zone.classroom_104")).toBe(false);
    // Exact means exact: a longer id that starts with the same text is a different zone.
    expect(zoneAllowsPrank(definition, "zone.hallway_north_10")).toBe(false);
  });

  it("matches a trailing wildcard against every zone sharing the prefix", () => {
    const definition = parse({ allowedZones: ["zone.hallway*"] });
    expect(zoneAllowsPrank(definition, "zone.hallway_north_1")).toBe(true);
    expect(zoneAllowsPrank(definition, "zone.hallway_north_2")).toBe(true);
    expect(zoneAllowsPrank(definition, "zone.classroom_104")).toBe(false);
    expect(zoneAllowsPrank(definition, "zone.wc_corridor")).toBe(false);
  });

  it("allows a prank when any entry in a mixed list matches", () => {
    const definition = parse({ allowedZones: ["zone.classroom_104", "zone.hallway*"] });
    expect(zoneAllowsPrank(definition, "zone.classroom_104")).toBe(true);
    expect(zoneAllowsPrank(definition, "zone.hallway_west_short")).toBe(true);
    expect(zoneAllowsPrank(definition, "zone.courtyard")).toBe(false);
  });

  it("lets a host without a zone graph still run a patterned prank", () => {
    // The executor's gate is lenient on purpose: no runtime component publishes the active
    // zone yet (WRLD-001 owns that), and refusing here would make Fire Alarm unstartable in
    // every zone for a missing integration rather than a content rule. Hosts that do know the
    // active zone get the strict helper.
    const definition = parse({ allowedZones: ["zone.hallway*"] });
    expect(zoneAllowsPrank(definition, undefined)).toBe(true);
    expect(zoneListAllows(definition.allowedZones, undefined)).toBe(false);
  });
});

describe("strictness (a typo is not a design choice)", () => {
  it("requires every scalar the executor reads without a default", () => {
    for (const field of ["displayName", "triggerVerb", "cooldownSeconds", "authorityIdentifiable"]) {
      const record = baseRecord();
      delete record[field];
      expectRejection(() => parsePrankDefinition(record, "test:missing"), "test:missing", field);
    }
    // 04:73 makes authorityIdentifiable a required decision ("default false for pranks like
    // farts/alarms" is a default for the *value*, not permission to omit the field).
    expectRejection(() => parse({ authorityIdentifiable: "yes" }), "authorityIdentifiable", "boolean");
    expectRejection(() => parse({ authorityIdentifiable: 1 }), "authorityIdentifiable");
  });

  it("requires a points block with a non-negative numeric base (04:70)", () => {
    expectRejection(() => parse({ points: undefined }), "points");
    expectRejection(() => parse({ points: 25 }), "points");
    expectRejection(() => parse({ points: { base: -25 } }), "points.base", "negative");
    expectRejection(() => parse({ points: { base: "25" } }), "points.base");
    expectRejection(() => parse({ points: { base: 25, bonus: "unwatched" } }), "points.bonus");
    expectRejection(() => parse({ points: { base: 25, multiplier: 2 } }), "multiplier");
    // base 0 is legal: a prank can be worth nothing and still exist (a prop demonstration).
    expect(parse({ points: { base: 0 } }).points.base).toBe(0);
  });

  it("refuses a negative cooldown", () => {
    expectRejection(() => parse({ cooldownSeconds: -1 }), "cooldownSeconds", "negative");
    expectRejection(() => parse({ cooldownSeconds: "none" }), "cooldownSeconds");
    // 04:89's "none" is 0, which the executor reads as "no cooldown at all".
    expect(parse({ cooldownSeconds: 0 }).cooldownSeconds).toBe(0);
  });

  it("refuses an unknown key instead of ignoring it", () => {
    // "cooldown": 30 next to an absent "cooldownSeconds" would otherwise load as cooldown 0.
    const message = expectRejection(() => parse({ cooldown: 30 }), "unknown key", "cooldown");
    expect(message).toContain("cooldownSeconds"); // the message lists the keys it does know
  });

  it("names the source in every rejection so the fix is not a search", () => {
    const record = baseRecord({ tier: "godly" });
    const message = expectRejection(
      () => parsePrankDefinition(record, "packages/content/json/pranks/bad.json"),
      "packages/content/json/pranks/bad.json",
      "godly",
    );
    expect(message).toContain("tier");
    // The default source still identifies what was handed in when no file name exists.
    expectRejection(() => parsePrankDefinition(baseRecord({ tier: "godly" })), "inline definition");
    expectRejection(() => parsePrankDefinition([baseRecord()], "test:array"), "array");
    expectRejection(() => parsePrankDefinition("prank.pull_my_finger", "test:string"), "string");
    expectRejection(() => parsePrankDefinition(null, "test:null"), "null");
  });
});

describe("tier-derived numbers the loop consumes", () => {
  it("maps the tier to a monotonic noise priority (D-306)", () => {
    for (const tier of ["low", "medium", "high"] as const) {
      expect(noisePriorityFor(parse({ tier }))).toBe(PRANK_NOISE_PRIORITY[tier]);
    }
    expect(PRANK_NOISE_PRIORITY.low).toBeLessThan(PRANK_NOISE_PRIORITY.medium);
    expect(PRANK_NOISE_PRIORITY.medium).toBeLessThan(PRANK_NOISE_PRIORITY.high);
    // D-306 puts fire alarms at the top of the noise scale and a hallway fart below them.
    expect(noisePriorityFor(shippedDefinition("fire_alarm.json"))).toBeGreaterThan(
      noisePriorityFor(shippedDefinition("pull_my_finger.json")),
    );
  });

  it("hands the executor the resolved heat delta, authored or derived", () => {
    expect(heatDeltaFor(parse({ tier: "medium" }))).toBe(HEAT_DELTA_BY_TIER.medium);
    expect(heatDeltaFor(shippedDefinition("fire_alarm.json"))).toBe(2);
  });
});
