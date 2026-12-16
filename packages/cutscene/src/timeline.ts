/**
 * The cutscene timeline parser (CUT-001).
 *
 * 07 "Cutscene architecture — custom lightweight" defines a cutscene as "a JSON timeline of steps",
 * and 07:414 names the "cutscene timeline parser" as a unit-tested component. This file is that
 * boundary: it turns an untrusted JSON object into the `CutsceneDefinition` shape declared in
 * `@rbr2/shared/src/cutscene.ts`, and it validates rather than trusts. A record with a typo in a
 * step `type`, a `wait` with no `ms`, or a `panel` with no `asset` is not a cutscene that looks
 * slightly wrong at runtime — it is a parse error with a name attached, because a silently skipped
 * step is indistinguishable from an authored beat that never fires.
 *
 * Same discipline PRNK-001 applied in `game-core/src/pranks/definition.ts`: every field checked,
 * unknown keys rejected by name, and `packages/content/schemas/cutscene.schema.json` is this file's
 * JSON-Schema mirror. Two layers on purpose — the validator catches a bad pack in CI, this catches a
 * bad record that reached a running game.
 *
 * Per-step payloads are deliberately not modelled as one union type. `@rbr2/shared` keeps
 * `CutsceneStep` loose and says why ("the cutscene package validates step payloads"), so the loose
 * type stays at the contract boundary and the strictness lives here, where a failure becomes a
 * message.
 */

import {
  contentIdPrefixOf,
  type CharacterId,
  type CutsceneDefinition,
  type CutsceneId,
  type CutsceneStep,
  type CutsceneStepType,
} from "@rbr2/shared";

/**
 * The nine step types, verbatim from `@rbr2/shared`'s `CutsceneStepType`, so an unknown `type` can be
 * rejected against a named set rather than against a type that has evaporated at runtime.
 */
export const CUTSCENE_STEP_TYPES: readonly CutsceneStepType[] = Object.freeze([
  "pauseGame",
  "resumeGame",
  "setCamera",
  "panel",
  "bark",
  "anim",
  "wait",
  "fadeOut",
  "fadeIn",
] as const satisfies readonly CutsceneStepType[]);

/**
 * What each step type needs, and what it may additionally carry.
 *
 * `ms` is required only for `wait`, the one step whose whole purpose is to occupy time. For the
 * others it is optional and unused by the runtime: 07:363-371's example gives `fadeOut` an `ms` and
 * `panel` none, so a panel's duration comes from the `wait` that follows it. A step carrying no
 * duration is instantaneous — the manager applies it and moves on inside the same `advance`.
 *
 * `pauseGame` / `resumeGame` take no payload and, per packet Note 4, do not themselves move the
 * simulation gate; they are authored data a host can observe.
 */
const STEP_PAYLOAD_RULES: Readonly<
  Record<
    CutsceneStepType,
    { readonly required: readonly string[]; readonly optional: readonly string[] }
  >
> = Object.freeze({
  pauseGame: { required: [], optional: [] },
  resumeGame: { required: [], optional: [] },
  setCamera: { required: ["preset"], optional: [] },
  panel: { required: ["asset"], optional: ["ms"] },
  bark: { required: ["speaker", "barkId"], optional: ["ms"] },
  anim: { required: ["actor", "clip"], optional: ["ms"] },
  wait: { required: ["ms"], optional: [] },
  fadeOut: { required: [], optional: ["ms"] },
  fadeIn: { required: [], optional: ["ms"] },
});

/**
 * Keys a cutscene record may carry. `$comment` is allowed and ignored because every record file in
 * `packages/content/json/` uses that convention for its canon provenance note, and this parser is
 * handed the record object itself.
 */
const DEFINITION_KEYS: readonly string[] = Object.freeze(["id", "cast", "steps", "$comment"]);

/** The content-id prefix every cutscene record must carry (`@rbr2/shared/src/ids.ts`). */
export const CUTSCENE_ID_PREFIX = "cutscene.";

/** The prefix a cast member, a `bark` speaker or an `anim` actor must carry. */
export const CHARACTER_ID_PREFIX = "char.";

/**
 * Raised for every rejected record and every rejected step. The message names the offending id (or
 * the fact that there was none) so a pack failure points at a file, the way the content validator's
 * messages do.
 */
export class CutsceneParseError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "CutsceneParseError";
  }
}

export function isCutsceneStepType(value: string): value is CutsceneStepType {
  return (CUTSCENE_STEP_TYPES as readonly string[]).includes(value);
}

const describe = (value: unknown): string => {
  if (value === null) return "null";
  if (Array.isArray(value)) return "an array";
  return typeof value === "string" ? `the string "${value}"` : typeof value;
};

const asRecord = (value: unknown, what: string): Record<string, unknown> => {
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    throw new CutsceneParseError(`${what} must be an object, got ${describe(value)}`);
  }
  return value as Record<string, unknown>;
};

const requireNonEmptyString = (
  holder: Record<string, unknown>,
  key: string,
  what: string,
): string => {
  const raw = holder[key];
  if (typeof raw !== "string" || raw.trim() === "") {
    throw new CutsceneParseError(
      `${what}: "${key}" must be a non-empty string, got ${describe(raw)}`,
    );
  }
  return raw;
};

const requireCharId = (
  holder: Record<string, unknown>,
  key: string,
  what: string,
): string => {
  const raw = requireNonEmptyString(holder, key, what);
  if (!raw.startsWith(CHARACTER_ID_PREFIX)) {
    throw new CutsceneParseError(
      `${what}: "${key}" must be a char.* content id (07:302 "Cutscene cast IDs exist"), got "${raw}"`,
    );
  }
  return raw;
};

const parseMs = (holder: Record<string, unknown>, what: string): number => {
  const raw = holder["ms"];
  if (typeof raw !== "number" || !Number.isFinite(raw) || raw <= 0) {
    throw new CutsceneParseError(
      `${what}: "ms" must be a positive finite number, got ${describe(raw)}`,
    );
  }
  return raw;
};

/** Reject any key the step type neither requires nor allows, naming it. */
const rejectUnknownStepKeys = (
  holder: Record<string, unknown>,
  allowed: readonly string[],
  what: string,
): void => {
  for (const key of Object.keys(holder)) {
    if (key === "type" || allowed.includes(key) || key === "$comment") continue;
    throw new CutsceneParseError(`${what}: unknown step field "${key}"`);
  }
};

/**
 * The accumulator while a step is being validated: `CutsceneStep` with the `readonly` taken back off,
 * plus an index signature for the payload keys that arrive from `STEP_PAYLOAD_RULES` and so are not
 * statically visible. `parseCutsceneStep` is the only writer, and `Object.freeze` is what turns the
 * draft back into the contract on the way out.
 */
type CutsceneStepDraft = { -readonly [K in keyof CutsceneStep]: CutsceneStep[K] } & Record<
  string,
  unknown
>;

/**
 * One step, validated against its type's rules, returned frozen so a running timeline cannot be
 * mutated by something still holding the definition.
 *
 * `barkId` is checked as a string and not as a `bark.*` id on purpose: 07:366's own example uses
 * `"voice.beulah.roger_shout"`, which is not a `bark.` content id, so enforcing the grammar here
 * would reject the architecture doc's sample. That divergence belongs to PRNK-001's CCR-1 (04's id
 * spellings vs the shared grammar), not to this parser.
 */
export function parseCutsceneStep(
  input: unknown,
  index: number,
  cutsceneId: string,
): CutsceneStep {
  const what = `cutscene "${cutsceneId}" step ${index}`;
  const holder = asRecord(input, what);
  const rawType = holder["type"];
  if (typeof rawType !== "string" || !isCutsceneStepType(rawType)) {
    throw new CutsceneParseError(
      `${what}: "type" must be one of ${CUTSCENE_STEP_TYPES.join(", ")}, got ${describe(rawType)}`,
    );
  }
  const rules = STEP_PAYLOAD_RULES[rawType];
  rejectUnknownStepKeys(holder, [...rules.required, ...rules.optional], what);

  // Built as a draft rather than a loose record cast at the end: the payload keys arrive from
  // `STEP_PAYLOAD_RULES`, so the compiler cannot see them, but it can still check `type` and the
  // frozen result against `CutsceneStep` here instead of being told.
  const step: CutsceneStepDraft = { type: rawType };
  for (const key of rules.required) {
    // `ms` is the one required field that is a number rather than a label — `wait` is the step whose
    // whole payload is a duration — so it goes through `parseMs` and not the string check. Read the
    // loop below for the optional case, which shares that helper for the same reason.
    if (key === "ms") {
      step[key] = parseMs(holder, what);
      continue;
    }
    // `speaker` and `actor` are the two payload fields canon types as characters (07:366-368); the
    // rest are labels a renderer or audio adapter resolves later.
    step[key] =
      key === "speaker" || key === "actor"
        ? requireCharId(holder, key, what)
        : requireNonEmptyString(holder, key, what);
  }
  for (const key of rules.optional) {
    if (holder[key] === undefined) continue;
    step[key] = key === "ms" ? parseMs(holder, what) : requireNonEmptyString(holder, key, what);
  }
  return Object.freeze(step);
}

/**
 * One cutscene record — an element of a `packages/content/json/cutscenes/*.json` file's `cutscenes`
 * array — into a `CutsceneDefinition`.
 */
export function parseCutsceneDefinition(input: unknown): CutsceneDefinition {
  const holder = asRecord(input, "cutscene definition");
  for (const key of Object.keys(holder)) {
    if (!DEFINITION_KEYS.includes(key)) {
      throw new CutsceneParseError(`cutscene definition: unknown field "${key}"`);
    }
  }

  const rawId = holder["id"];
  if (typeof rawId !== "string" || rawId.trim() === "") {
    throw new CutsceneParseError(
      `cutscene definition: "id" must be a non-empty string, got ${describe(rawId)}`,
    );
  }
  const prefix = contentIdPrefixOf(rawId);
  if (prefix !== null && prefix !== CUTSCENE_ID_PREFIX) {
    throw new CutsceneParseError(
      `cutscene definition: "id" "${rawId}" carries the "${prefix}" prefix; cutscene records must use "${CUTSCENE_ID_PREFIX}"`,
    );
  }
  if (prefix === null || rawId.length <= CUTSCENE_ID_PREFIX.length) {
    throw new CutsceneParseError(
      `cutscene definition: "id" "${rawId}" is not a well-formed ${CUTSCENE_ID_PREFIX}* content id`,
    );
  }
  const id = rawId as CutsceneId;

  const rawCast = holder["cast"];
  if (!Array.isArray(rawCast)) {
    throw new CutsceneParseError(
      `cutscene "${id}": "cast" must be an array, got ${describe(rawCast)}`,
    );
  }
  const cast = rawCast.map((member, at) => {
    if (typeof member !== "string" || !member.startsWith(CHARACTER_ID_PREFIX)) {
      throw new CutsceneParseError(
        `cutscene "${id}": cast[${at}] must be a char.* content id (07:302), got ${describe(member)}`,
      );
    }
    return member as CharacterId;
  });

  const rawSteps = holder["steps"];
  if (!Array.isArray(rawSteps) || rawSteps.length === 0) {
    throw new CutsceneParseError(
      `cutscene "${id}": "steps" must be a non-empty array, got ${describe(rawSteps)}`,
    );
  }

  return Object.freeze({
    id,
    cast: Object.freeze(cast),
    steps: Object.freeze(rawSteps.map((step, index) => parseCutsceneStep(step, index, id))),
  });
}

/**
 * A pack file, a bare array of records, or a single record, into definitions.
 *
 * Accepting all three is not loose input handling: `packages/content/json/<kind>/<file>.json` wraps
 * its records in a key named after the kind's `recordKey` (`CONTENT_RECORD_KINDS` in
 * `packages/content/src/index.ts`), and a caller that has already unpacked a pack should not have to
 * re-wrap it. What is *not* accepted is two records claiming the same id — 07 "Content loading" makes
 * content ids stable and unique, and a duplicate would otherwise be resolved silently by array order.
 */
export function parseCutsceneTimeline(input: unknown): readonly CutsceneDefinition[] {
  const seen = new Map<string, number>();
  const definitions = extractRecords(input).map((record, at) => {
    const definition = parseCutsceneDefinition(record);
    const previous = seen.get(definition.id);
    if (previous !== undefined) {
      throw new CutsceneParseError(
        `duplicate cutscene id "${definition.id}" (entries ${previous} and ${at}); content ids must be unique`,
      );
    }
    seen.set(definition.id, at);
    return definition;
  });
  return Object.freeze(definitions);
}

const extractRecords = (input: unknown): readonly unknown[] => {
  if (Array.isArray(input)) return input;
  const holder = asRecord(input, "cutscene pack file");
  const inner = holder["cutscenes"];
  if (inner === undefined) {
    // Not a pack wrapper: treat the object itself as one record, which is what a caller holding a
    // single already-unwrapped definition would pass.
    return [holder];
  }
  if (!Array.isArray(inner)) {
    throw new CutsceneParseError(
      `cutscene pack file: "cutscenes" must be an array, got ${describe(inner)}`,
    );
  }
  return inner;
};


