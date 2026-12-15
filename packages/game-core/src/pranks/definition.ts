/**
 * Prank definitions — the data half of the prank framework (PRNK-001).
 *
 * D-401 is the shape: "Pranks are hybrid implementations: data-authored definitions plus
 * code hooks for complex sequences." The definitions live in the content pack
 * (`packages/content/json/pranks/*.json`, shape locked by `prank.schema.json`); this file is
 * the engine-side boundary that turns one of those JSON objects into a `PrankDefinition` the
 * executor can run, and it validates rather than trusts — the same discipline
 * `authorities/tuning.ts` applies to its tuning table, because a definition with a typo in
 * `flow` or a zero `cooldownSeconds` is indistinguishable from a designed prank.
 *
 * Every field is a transcription of 04's "Prank data schema v0.3" (04:40-73) and the two
 * canonical definitions this packet ships (04:77-100 Pull My Finger, 04:145-159 Fire Alarm).
 * Where 04's own example values disagree with the content-id grammar in
 * `@rbr2/shared/src/ids.ts` (`audio.sfx.*` for a `cue.` prefix, `barks.*` for a `bark.` one),
 * the grammar wins and the divergence is filed as CCR-1 against 04 — a future cross-reference
 * pass (07:298-301 "Audio cue IDs exist in asset manifest", "Bark IDs exist") can only be
 * written against the grammar.
 */

import { contentIdPrefixOf, type PrankId, type PrankStage, type PropId, type ZoneId } from "@rbr2/shared";

/**
 * The five stages, in the one order canon allows. 04:24 fixes the sequence and 04:71 fixes
 * the membership: "flow is fixed for v0.1; do not add new stages without a decision record."
 * `PrankStage` itself is `@rbr2/shared`'s (events.ts, "Canon: D-401"), which is why the union
 * is not restated here.
 */
export const PRANK_STAGES: readonly PrankStage[] = Object.freeze(
  ["interact", "setup", "trigger", "effect", "react"] as const satisfies readonly PrankStage[],
);

/**
 * D-409: "Prank severity uses a simple tier system (low/medium/high) for now. Numeric heat
 * deltas can be layered later." The tier is the severity; heat and noise are read off it.
 */
export const PRANK_TIERS: readonly ["low", "medium", "high"] = Object.freeze([
  "low",
  "medium",
  "high",
] as const);
export type PrankTierName = (typeof PRANK_TIERS)[number];

/**
 * The D-306 noise scale, owned here — `authorities/tuning.ts:53` says so out loud ("PRNK
 * packets own that scale") and the authority side only multiplies the number it receives on
 * `prank.effect.noisePriority` by `suspicionNoisePerPriority`.
 *
 * D-306 fixes an ordering, not integers: "bottle rockets and fire alarms highest; crashes and
 * farts next; band noise and floor waxer lowest". D-409 already splits every prank into
 * exactly those three bands, so the priority is the tier's rank — high 3 (fire alarm, bottle
 * rocket), medium 2 (crop dust and the crash class), low 1 (band noise, floor waxer, a finger
 * pulled in a hallway). One table instead of two that can disagree; the absolute scale stays
 * tunable because `suspicionNoisePerPriority` is the knob that converts it into suspicion.
 */
export const PRANK_NOISE_PRIORITY: Readonly<Record<PrankTierName, number>> = Object.freeze({
  low: 1,
  medium: 2,
  high: 3,
});

/**
 * Heat per tier, in D-302 accumulator units (heat is 0-3, one level every 60 simulated
 * seconds). Used only for a record that omits `heat` — 04:69 makes the number optional ("may
 * be authored in data") and D-409 defers the numeric layer, but `addHeat` still needs a
 * number to add.
 *
 * Only one rung is canon: 04:52 authors the fire alarm at `delta: 2`. The two below it are
 * this packet's unratified ladder — a quarter level for a low prank (15 simulated seconds of
 * heat) and half for a medium — flagged in the packet's Notes 4 and CCR-1 rather than
 * presented as balance. Fire Alarm is the only shipped record that authors its own number;
 * Pull My Finger omits `heat` and resolves through this table at 0.25.
 */
export const HEAT_DELTA_BY_TIER: Readonly<Record<PrankTierName, number>> = Object.freeze({
  low: 0.25,
  medium: 0.5,
  high: 1,
});

/** `heat.tier` + `heat.delta` — 04:52's pair. `delta` is in D-302 accumulator units. */
export interface PrankHeatCost {
  readonly tier: PrankTierName;
  readonly delta: number;
}

/** `points.base` + the bonus ids 04:53 lists. Bonus *conditions* are not evaluated yet (Notes 5). */
export interface PrankPoints {
  readonly base: number;
  readonly bonus: readonly string[];
}

/**
 * One prank definition, post-validation. Field names and shapes are 04:43-63's; nothing here
 * is new vocabulary.
 *
 * `heat` is always resolved after parsing: a record that omits it gets `HEAT_DELTA_BY_TIER`
 * and keeps its tier, which is why the field is not optional in this type even though it is
 * optional in the schema.
 */
export interface PrankDefinition {
  readonly id: PrankId;
  readonly displayName: string;
  readonly tier: PrankTierName;
  /** Always exactly `PRANK_STAGES`; kept per-record because 04's data shape carries it. */
  readonly flow: readonly PrankStage[];
  readonly triggerVerb: string;
  readonly requiredProps: readonly PropId[];
  /**
   * 04:150's zone scope — either an exact `zone.*` id or a `zone.*` id plus one trailing `*`
   * ("every hallway"). Empty means "anywhere" (04:83). They are patterns rather than plain
   * `ZoneId`s because glob scope is canon for this field (04:56's example is `hallway.*`), and
   * the validator's cross-reference pass leaves a non-id string alone rather than warning.
   * `ZONE_MATCHER_PATTERN` is the grammar; `parsePrankDefinition` enforces it on the way in.
   */
  readonly allowedZones: readonly string[];
  readonly authorityIdentifiable: boolean;
  readonly heat: PrankHeatCost;
  readonly points: PrankPoints;
  readonly setupSteps: readonly string[];
  readonly effectSteps: readonly string[];
  readonly reactSteps: readonly string[];
  readonly npcReactionIds: readonly string[];
  readonly audioCueIds: readonly string[];
  readonly animationIds: readonly string[];
  readonly failureModes: readonly string[];
  readonly cooldownSeconds: number;
  readonly notes: string;
}

/** The `prank.effect.noisePriority` a tier produces (D-306, `PRANK_NOISE_PRIORITY`). */
export function noisePriorityFor(definition: PrankDefinition): number {
  return PRANK_NOISE_PRIORITY[definition.tier];
}

/** Heat one completed prank adds, in D-302 accumulator units (04's React stage: "heat rises"). */
export function heatDeltaFor(definition: PrankDefinition): number {
  return definition.heat.delta;
}

/**
 * The grammar of an `allowedZones` entry: an exact `zone.*` id, or one with a single trailing
 * `*` meaning "every zone that starts with this".
 *
 * Glob scope is canon for this field — 04:150 scopes Fire Alarm to "Hallways" and 04:56's own
 * schema example is a glob — but the `zone.` namespace stays mandatory, because every id in the
 * pack is namespaced (D-813) and 04:56's unnamespaced `hallway.*` is filed as CCR-1 in
 * `docs/packets/PRNK-001.md`. Only a trailing star is admitted: a leading or interior wildcard
 * (`*`, `zone.*`, `zone.hallway*_*1`) is a matcher language nothing in the runtime implements,
 * and it would let one prank silently reach zones nobody has declared in the zone graph (07
 * "Zone graph, adjacency").
 */
export const ZONE_MATCHER_PATTERN =
  /^zone\.[a-z0-9]+(?:_[a-z0-9]+)*(?:\.[a-z0-9]+(?:_[a-z0-9]+)*)*\*?$/;

/** Is `value` a legal `allowedZones` entry? See {@linkcode ZONE_MATCHER_PATTERN}. */
export function isZoneMatcher(value: string): boolean {
  return ZONE_MATCHER_PATTERN.test(value);
}

/**
 * The strict zone rule: may this prank be pulled in `zoneId`, given `allowedZones`?
 *
 * An empty list is 04:83's "Anywhere". A trailing `*` matches on prefix — otherwise
 * `pranks/fire_alarm.json`'s `"zone.hallway*"` would be unstartable in every hallway — and
 * anything else must match exactly, so `zone.hallway_north_1` does not also admit
 * `zone.hallway_north_10`. An unknown zone is refused, which is what a caller that has a zone
 * concept but has not resolved one (player in a transition, zone graph still streaming) wants.
 */
export function zoneListAllows(
  allowedZones: readonly string[],
  zoneId: ZoneId | undefined,
): boolean {
  if (allowedZones.length === 0) return true;
  if (zoneId === undefined) return false;
  return allowedZones.some((pattern) =>
    pattern.endsWith("*") ? zoneId.startsWith(pattern.slice(0, -1)) : pattern === zoneId,
  );
}

/**
 * The lenient zone gate the executor uses: same rules as {@linkcode zoneListAllows}, except an
 * unknown zone does not refuse the prank.
 *
 * `zoneId` is optional because no runtime component publishes the active zone yet — WRLD-001
 * owns that (`apps/web/src/boot.ts:474` names it as "the zone hook WRLD-001 will call"). A host
 * that has not wired it should still get the pranks it shipped (04:40 makes Pull My Finger the
 * MVP slice): refusing a patterned prank for a missing integration would read as broken content,
 * and the refusal reason is not on screen. The zone rule is enforced where it is cheap and
 * total instead — `parsePrankDefinition` checks the pattern's grammar, and the content validator
 * checks it against the zones the pack declares. A host that does know the active zone either
 * passes it here or calls {@linkcode zoneListAllows} for the strict answer.
 */
export function zoneAllowsPrank(
  definition: PrankDefinition,
  zoneId: ZoneId | undefined,
): boolean {
  if (zoneId === undefined) return true;
  return zoneListAllows(definition.allowedZones, zoneId);
}

/** The fields `prank.schema.json` admits. An unlisted key is a typo, never something to ignore. */
const DEFINITION_FIELDS: readonly string[] = [
  "id",
  "displayName",
  "tier",
  "flow",
  "triggerVerb",
  "requiredProps",
  "allowedZones",
  "authorityIdentifiable",
  "heat",
  "points",
  "setupSteps",
  "effectSteps",
  "reactSteps",
  "npcReactionIds",
  "audioCueIds",
  "animationIds",
  "failureModes",
  "cooldownSeconds",
  "notes",
];

// Declared as a `function`, not a `const` arrow, on purpose. TypeScript only lets a call to a
// never-returning function end a control-flow branch when the *declaration* carries an explicit
// type annotation — `const fail = (m: string): never => …` is a const without one, so it does not
// count, and `if (typeof v !== "string") fail(…)` below would leave `v` as `unknown` on the next
// line. Every reader in this file relies on that narrowing, which is why this is a declaration.
function fail(message: string): never {
  throw new RangeError(`[rbr2] ${message}`);
}

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

const label = (field: string): string => `prank definition field "${field}"`;

function readRecord(value: unknown, source: string): Record<string, unknown> {
  if (!isRecord(value)) fail(`${source}: expected an object, got ${Array.isArray(value) ? "an array" : typeof value}`);
  return value;
}

function readString(value: unknown, field: string): string {
  if (typeof value !== "string" || value.trim() === "") {
    fail(`${label(field)} must be a non-empty string, got ${JSON.stringify(value) ?? typeof value}`);
  }
  return value;
}

function readBoolean(value: unknown, field: string): boolean {
  if (typeof value !== "boolean") fail(`${label(field)} must be a boolean, got ${JSON.stringify(value) ?? typeof value}`);
  return value;
}

function readNumber(value: unknown, field: string): number {
  if (typeof value !== "number" || !Number.isFinite(value)) {
    fail(`${label(field)} must be a finite number, got ${JSON.stringify(value) ?? typeof value}`);
  }
  return value;
}

function readTier(value: unknown, field: string): PrankTierName {
  if (typeof value !== "string" || !(PRANK_TIERS as readonly string[]).includes(value)) {
    fail(`${label(field)} must be one of ${PRANK_TIERS.join(", ")} (D-409), got ${JSON.stringify(value) ?? typeof value}`);
  }
  return value as PrankTierName;
}

/** An optional array of non-empty, distinct tokens — step lists, bonus ids, failure modes. */
function readTokenArray(value: unknown, field: string): string[] {
  if (value === undefined) return [];
  if (!Array.isArray(value)) fail(`${label(field)} must be an array, got ${typeof value}`);
  const tokens = value.map((entry, index) => readString(entry, `${field}[${index}]`));
  const duplicate = tokens.find((token, index) => tokens.indexOf(token) !== index);
  if (duplicate !== undefined) fail(`${label(field)} lists "${duplicate}" twice`);
  return tokens;
}

/** An optional array of content ids of exactly one kind (04:49's `prop.*`, 04:50's zones). */
function readIdArray(value: unknown, field: string, prefix: string): string[] {
  const ids = readTokenArray(value, field);
  for (const id of ids) {
    if (contentIdPrefixOf(id) !== `${prefix}.`) {
      fail(`${label(field)} lists "${id}", which is not a "${prefix}." content id (D-813's grammar)`);
    }
  }
  return ids;
}

/**
 * `allowedZones` specifically: zone **matchers**, which `readIdArray` cannot check. That helper
 * only tests the prefix, so `readIdArray(..., "zone")` would wave through `zone.*`, `zone.a*b`
 * or `zone.HALLWAY*` — patterns that either mean nothing to `zoneListAllows` or reach zones
 * nobody declared. A prank's scope is a canon claim about the zone graph (07 "Zone graph,
 * adjacency"), so it is validated against `ZONE_MATCHER_PATTERN` at load, where the file name is
 * still in the message.
 */
function readZoneMatchers(value: unknown, field: string): string[] {
  const matchers = readTokenArray(value, field);
  for (const matcher of matchers) {
    if (!isZoneMatcher(matcher)) {
      fail(
        `${label(field)} lists "${matcher}", which is neither a zone.* id nor a zone.* prefix ` +
          'ending in "*" (04:150 scopes pranks to zones; only a trailing wildcard is a matcher)',
      );
    }
  }
  return matchers;
}

function rejectUnknownKeys(record: Record<string, unknown>, allowed: readonly string[], source: string): void {
  const unknown = Object.keys(record).filter((key) => !allowed.includes(key));
  if (unknown.length > 0) {
    fail(`${source} has unknown key(s) ${unknown.join(", ")}; known keys: ${allowed.join(", ")}`);
  }
}

/**
 * Turn one JSON object out of `packages/content/json/pranks/` into a runnable definition.
 *
 * Validation is strict on purpose, and the checks are the canon rules rather than generic
 * shape checks: the flow must be the five stages in canon's order (04:24, 04:71), the tier
 * must be one of three (D-409), `heat.tier` must map back to the record's tier (04:69),
 * `points` must exist (04:70), and every reference array must hold ids of the kind 04:49-50
 * names. A definition that fails here fails at load with the file named, not halfway through
 * a prank with a stage missing.
 *
 * The `source` string exists because these objects arrive from files: every message carries it
 * so the fix is not a search.
 */
export function parsePrankDefinition(raw: unknown, source = "(inline definition)"): PrankDefinition {
  const record = readRecord(raw, source);
  rejectUnknownKeys(record, DEFINITION_FIELDS, source);
  const where = (field: string): string => `${source}:${field}`;

  const id = readString(record.id, where("id"));
  if (contentIdPrefixOf(id) !== "prank.") {
    fail(`prank definition ${source}: id "${id}" is not a "prank." content id (04:67 — ids must be namespaced)`);
  }

  const tier = readTier(record.tier, where("tier"));

  const flow = readTokenArray(record.flow, where("flow"));
  if (flow.length !== PRANK_STAGES.length || flow.some((stage, index) => stage !== PRANK_STAGES[index])) {
    fail(
      `prank definition ${where("flow")} must be the five canon stages in order ` +
        `[${PRANK_STAGES.join(", ")}] (04:24, 04:71), got [${flow.join(", ")}]`,
    );
  }

  let heat: PrankHeatCost;
  if (record.heat === undefined) {
    heat = Object.freeze({ tier, delta: HEAT_DELTA_BY_TIER[tier] });
  } else {
    const heatRecord = readRecord(record.heat, where("heat"));
    rejectUnknownKeys(heatRecord, ["tier", "delta"], `${source}:heat`);
    const heatTier = readTier(heatRecord.tier, where("heat.tier"));
    if (heatTier !== tier) {
      fail(
        `prank definition ${where("heat.tier")} is "${heatTier}" while the record's tier is "${tier}"; ` +
          "04:69 requires the numeric heat delta to map back to the tier system",
      );
    }
    const delta = readNumber(heatRecord.delta, where("heat.delta"));
    if (delta <= 0) {
      fail(`prank definition ${where("heat.delta")} must be positive, got ${delta} — a prank that cannot raise heat is not D-302's loop`);
    }
    heat = Object.freeze({ tier: heatTier, delta });
  }

  const pointsRecord = readRecord(record.points, where("points")); // 04:70: "points must be defined"
  rejectUnknownKeys(pointsRecord, ["base", "bonus"], `${source}:points`);
  const base = readNumber(pointsRecord.base, where("points.base"));
  if (base < 0) fail(`prank definition ${where("points.base")} must not be negative, got ${base}`);
  const points: PrankPoints = Object.freeze({
    base,
    bonus: Object.freeze(readTokenArray(pointsRecord.bonus, where("points.bonus"))),
  });

  const cooldownSeconds = readNumber(record.cooldownSeconds, where("cooldownSeconds"));
  if (cooldownSeconds < 0) {
    fail(`prank definition ${where("cooldownSeconds")} must not be negative, got ${cooldownSeconds}`);
  }

  const authorityIdentifiable = readBoolean(record.authorityIdentifiable, where("authorityIdentifiable"));

  return Object.freeze({
    id: id as PrankId,
    displayName: readString(record.displayName, where("displayName")),
    tier,
    // Equal to PRANK_STAGES — the comparison above is what lets the frozen canon list stand in.
    flow: PRANK_STAGES,
    triggerVerb: readString(record.triggerVerb, where("triggerVerb")),
    requiredProps: Object.freeze(readIdArray(record.requiredProps, where("requiredProps"), "prop") as PropId[]),
    allowedZones: Object.freeze(readZoneMatchers(record.allowedZones, where("allowedZones"))),
    // 04:73: "authorityIdentifiable must be set — default false for pranks like farts/alarms".
    // The schema makes the field required, so the default lives nowhere: an absent key is an error.
    authorityIdentifiable,
    heat,
    points,
    setupSteps: Object.freeze(readTokenArray(record.setupSteps, where("setupSteps"))),
    effectSteps: Object.freeze(readTokenArray(record.effectSteps, where("effectSteps"))),
    reactSteps: Object.freeze(readTokenArray(record.reactSteps, where("reactSteps"))),
    npcReactionIds: Object.freeze(readTokenArray(record.npcReactionIds, where("npcReactionIds"))),
    audioCueIds: Object.freeze(readTokenArray(record.audioCueIds, where("audioCueIds"))),
    animationIds: Object.freeze(readTokenArray(record.animationIds, where("animationIds"))),
    failureModes: Object.freeze(readTokenArray(record.failureModes, where("failureModes"))),
    cooldownSeconds,
    notes: record.notes === undefined ? "" : readString(record.notes, where("notes")),
  });
}


