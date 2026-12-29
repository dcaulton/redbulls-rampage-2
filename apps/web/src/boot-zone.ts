import type { ZoneId } from "@rbr2/shared";

/**
 * Boot-zone resolution (WRLD-006, D-769).
 *
 * `packages/content/json/manifest.json` says `"bootZoneId": "zone.north_entrance"`, the pack's
 * `fresh_session` spawn point says the same thing from the other end, and until this module existed
 * nothing read either: `boot()` handed {@link bootActiveZones} the **save's** zone, and a first run —
 * which has no save — weighted whichever zone `@rbr2/content` happened to concatenate first, which is
 * the hallway (`packages/content/src/index.ts` lists `hallway_north_1` before `north_entrance` because
 * that is ascending file-name order). A new school opened in a corridor while two content records
 * described an arrival at the north doors.
 *
 * D-769's order, and the only place it is written down:
 *
 * ```text
 * saved progress.currentZoneId        (continuity — the player was there)
 *   ?? manifest.bootZoneId            (the school's claim)
 *     ?? zone owning fresh_session    (03 D-301 — where a new game starts is content's fact)
 *       ?? first zone in pack order   (the old accident, promoted to a named last resort)
 * ```
 *
 * Two rules make this a resolver rather than a chain of `??` operators:
 *
 * 1. **A candidate must be a zone this pack ships.** That check is load-bearing, not tidiness:
 *    {@link bootActiveZones} already answers an unknown zone by quietly weighting the first pack zone
 *    instead, so a resolver that forwarded `zone.nowhere` would produce D-769's named falsifier — "a
 *    save pointing at `nowhere` boots the gym with no line explaining why". Rejecting here is what
 *    keeps the reason on the line.
 * 2. **Nothing throws.** A save is untrusted input and a content record is a JSON file, so every
 *    malformed value falls through *with a named reason* — the read-time tolerance D-723 applies to a
 *    corrupt flag or a stale save. Silence is the only failure mode this module has, so `reasons` is
 *    part of the return value rather than a debug nicety: `describeBootZone` prints it.
 *
 * **The manifest branch is unreachable on today's `main`, and that is deliberate.**
 * `@rbr2/content` exports zones, props, characters, pranks, barks and cues — not its own manifest
 * (`packages/content/src/index.ts`), and `content:validate` is the manifest's only reader. Parsing
 * `json/manifest.json` from the shell would make `apps/web` a second, validator-shaped reader of a pack
 * file, so the input stays unfed and **CR-6-1** (Content: export a manifest summary) is what would feed
 * it. Until then {@link BootZoneInputs.manifestBootZoneId} is absent,
 * {@link BootZoneDecision.manifestReachable} is `false`, the line prints {@link MANIFEST_UNREACHABLE_NOTE},
 * and `manifest` stays a `source` the tests cover and boot cannot reach. TRUE-1 holds either way because
 * the `fresh_session` step is content's own answer, and the manifest's value is its echo.
 *
 * Purity: no DOM, no storage, no renderer, no physics, no `Date`, no module state. It reads plain
 * records and returns a plain object — which is why the four sources are unit-testable at all, and why
 * `bootActiveZones` keeps its signature: this module decides *which* zone, that one decides the weights.
 */

/** Which of D-769's four steps chose. Printed, so it is part of the observable contract. */
export type BootZoneSource = "save" | "manifest" | "fresh_session" | "fallback";

export interface BootZoneInputs {
  /**
   * `save.current().progress.currentZoneId` — the zone the save says the player was standing in.
   *
   * `unknown` on purpose: a save file is whatever was last in `localStorage`, and this module's job
   * includes the malformed half of that. `boot()` passes a `ZoneId | undefined`; a test may pass a
   * number, and nothing here may throw on it.
   */
  readonly savedZoneId?: unknown;
  /**
   * The pack manifest's `bootZoneId`, if anything can read it. **Absent means "no manifest reached the
   * shell"** — CR-6-1's hole, and the one input whose absence is itself a reported fact
   * ({@link BootZoneDecision.manifestReachable}) rather than a silent step.
   */
  readonly manifestBootZoneId?: unknown;
  /**
   * The pack's zone ids in pack order — `packZoneIds(contentZones)` from `./renderer-setup`. Membership
   * for every candidate and the order that breaks a `fresh_session` tie; deduplicated and filtered here
   * as well, so a caller that hands raw ids cannot smuggle a malformed one into `setActiveZones`.
   */
  readonly zoneIds?: readonly string[];
  /**
   * The raw zone records, read for exactly one thing: which zone holds a `spawnPoints[]` entry whose
   * `use` is {@link FRESH_SESSION_USE}. Nothing else on a record is consulted, and a malformed record
   * costs a reason, not a throw.
   */
  readonly zoneRecords?: readonly Record<string, unknown>[];
}

export interface BootZoneDecision {
  /**
   * The zone to boot into, or `null` when the pack ships no usable zone at all — the labelled fallback
   * boot, where `bootActiveZones` keeps its own hallway default and `boot()` says `content: FALLBACK
   * stub`. `boot()` hands `zoneId ?? undefined` on purpose: `null` is "the pack answered nothing", which
   * is not an id and must not become one here.
   */
  readonly zoneId: ZoneId | null;
  /** Which step won, as an enum member rather than prose. */
  readonly source: BootZoneSource;
  /**
   * Every step that was reached and did **not** decide, each prefixed with the step's name and what it
   * was handed. The deciding step is not repeated — its name is already the label in
   * {@link describeBootZone} — so an empty list means "the first candidate was usable", which is the
   * common case. D-769: "each fall-through is a named reason on that line, never silence".
   */
  readonly reasons: readonly string[];
  /**
   * `false` when no manifest value was handed in at all — CR-6-1's hole, and not a fall-through: there
   * is no candidate to reject. {@link describeBootZone} prints {@link MANIFEST_UNREACHABLE_NOTE} whenever
   * this is `false`, so the line never implies the manifest was consulted and disagreed.
   */
  readonly manifestReachable: boolean;
}

/**
 * The `spawnPoints[].use` value naming where a new session starts.
 *
 * Spelled out rather than inlined because it is content's field, not the shell's:
 * `packages/content/schemas/zone.schema.json` enumerates `fresh_session | after_busted | checkpoint` and
 * notes "at most one zone across the whole pack may claim fresh_session (03 D-301)", which
 * `packages/content/json/zones/north_entrance.json` claims with the `north_doors` spawn. The other two
 * uses stay unconsumed here — respawn is still a save-level zone move (D-770, Q3).
 */
export const FRESH_SESSION_USE = "fresh_session";

/** D-769's literal: the parenthetical that says the manifest branch was never fed. */
export const MANIFEST_UNREACHABLE_NOTE = "(manifest: not reachable)";

/** The why behind {@link MANIFEST_UNREACHABLE_NOTE}, so the line explains itself rather than shrugging. */
export const MANIFEST_UNREACHABLE_REASON =
  "manifest: @rbr2/content exports no manifest record, so bootZoneId never reached the shell (CR-6-1 pending)";

/** D-769's own parentheticals, in one table so the printed line cannot drift from the decision doc. */
const SOURCE_LABEL: Record<BootZoneSource, string> = {
  save: "save",
  manifest: "manifest bootZoneId",
  fresh_session: "fresh_session spawn",
  fallback: "fallback: pack order",
};

/**
 * The same test `packZoneIds` applies: a zone id is a `zone.*` string, and there is no honest way to mint
 * a `ZoneId` (`` `zone.${string}` `` in `packages/shared/src/ids.ts`) without it.
 */
function isZoneId(value: unknown): value is ZoneId {
  return typeof value === "string" && value.startsWith("zone.");
}

/** A phrase good enough for a report line — `typeof null` is "object", so `null` is named first. */
function valueKind(value: unknown): string {
  if (value === null) return "null";
  if (Array.isArray(value)) return "an array";
  return typeof value === "string" ? `the string "${value}"` : `a ${typeof value}`;
}

/** Pack order, filtered to usable ids, deduplicated to first occurrence — the same rule as `packZoneIds`. */
function packOrder(zoneIds: readonly string[] | undefined): ZoneId[] {
  const ids: ZoneId[] = [];
  for (const id of zoneIds ?? []) {
    if (!isZoneId(id)) continue;
    if ((ids as string[]).includes(id)) continue;
    ids.push(id);
  }
  return ids;
}

/** Whether a zone record holds a spawn point that claims {@link FRESH_SESSION_USE}. */
function claimsFreshSession(record: Record<string, unknown>): boolean {
  const spawnPoints = record.spawnPoints;
  if (!Array.isArray(spawnPoints)) return false;
  return (spawnPoints as unknown[]).some(
    (entry) =>
      typeof entry === "object" &&
      entry !== null &&
      (entry as Record<string, unknown>).use === FRESH_SESSION_USE,
  );
}

/**
 * Resolves the zone `boot()` should come up in, in D-769's order, and what to say about it.
 *
 * Total by construction: every input is optional, every malformed value is rejected with a reason, and
 * the last step answers `null` rather than inventing an id. `boot()` calls it once per mount before
 * `bootActiveZones`; a renderer rebuild re-mounts to the same answer because nothing here is stateful.
 */
export function resolveBootZone(inputs: BootZoneInputs = {}): BootZoneDecision {
  const ids = packOrder(inputs.zoneIds);
  const reasons: string[] = [];
  const manifestReachable = inputs.manifestBootZoneId !== undefined;
  if (!manifestReachable) reasons.push(MANIFEST_UNREACHABLE_REASON);

  // 1. Continuity: the zone the save says the player was in — but only if this pack ships it. Handing an
  //    unshipped id to `bootActiveZones` would let it substitute the first pack zone and lose the reason,
  //    which is exactly D-769's falsifier ("a save pointing at `nowhere` … with no line explaining why").
  const saved = inputs.savedZoneId;
  if (saved === undefined || saved === null) {
    reasons.push("save: nothing has recorded a zone yet");
  } else if (!isZoneId(saved)) {
    reasons.push(`save: progress.currentZoneId is ${valueKind(saved)}, not a zone id`);
  } else if (!(ids as string[]).includes(saved)) {
    reasons.push(`save: the save names ${saved}, which this pack does not ship`);
  } else {
    return { zoneId: saved, source: "save", reasons, manifestReachable };
  }

  // 2. The school's claim. Unreachable on today's `main` — see the module header — and `manifestReachable`
  //    keeps "the pack said nothing" distinct from "the pack said something unusable".
  const manifest = inputs.manifestBootZoneId;
  if (manifestReachable) {
    if (!isZoneId(manifest)) {
      reasons.push(`manifest: bootZoneId is ${valueKind(manifest)}, not a zone id`);
    } else if (!(ids as string[]).includes(manifest)) {
      // D-769's last sentence: a manifest that points at nothing is content's bug and boot's footnote, not
      // boot's exception — so the mismatch is reported and the fresh-session zone, the pack's other
      // witness, decides.
      reasons.push(`manifest: bootZoneId ${manifest} names a zone this pack does not ship`);
    } else {
      return { zoneId: manifest, source: "manifest", reasons, manifestReachable };
    }
  }

  // 3. Content's own answer: the zone whose spawn points claim `fresh_session` (03 D-301). Read off the
  //    records rather than from a constant, so a pack that moves the arrival moves the boot zone.
  const claimants: ZoneId[] = [];
  for (const record of inputs.zoneRecords ?? []) {
    if (typeof record !== "object" || record === null) continue;
    if (!claimsFreshSession(record)) continue;
    const id = record.id;
    if (!isZoneId(id)) {
      reasons.push(
        `fresh_session: a zone record claims ${FRESH_SESSION_USE} with ${valueKind(id)} as its id`,
      );
      continue;
    }
    if (!(ids as string[]).includes(id)) {
      reasons.push(`fresh_session: ${id} claims ${FRESH_SESSION_USE} but the pack lists no such zone`);
      continue;
    }
    if (!(claimants as string[]).includes(id)) claimants.push(id);
  }
  if (claimants.length > 1) {
    // The schema allows one claimant. Two is a content fault, and the honest answer is pack order plus a
    // line saying the pack broke the rule — not a `find()` whose winner depends on file read order.
    reasons.push(
      `fresh_session: ${String(claimants.length)} zones claim ${FRESH_SESSION_USE} ` +
        `(${claimants.join(", ")}) — the schema allows one, so pack order decided`,
    );
  }
  // Pack order, not record order: a caller may hand `zoneIds` in a different order than it hands records.
  const claimed = ids.find((id) => (claimants as string[]).includes(id));
  if (claimed !== undefined) {
    return { zoneId: claimed, source: "fresh_session", reasons, manifestReachable };
  }
  if (claimants.length === 0) {
    reasons.push(`fresh_session: no zone in this pack claims a ${FRESH_SESSION_USE} spawn point`);
  }

  // 4. The old accident, named. Pack order is what `boot()` reached for every time until now; here it is
  //    the last resort rather than the rule.
  const first = ids[0];
  if (first !== undefined) {
    return { zoneId: first, source: "fallback", reasons, manifestReachable };
  }
  reasons.push("pack: the pack ships no usable zone — boot's labelled fallback owns the frame");
  return { zoneId: null, source: "fallback", reasons, manifestReachable };
}

/**
 * The `boot-zone:` line's body: the chosen zone, the source that decided, and every reason a step was
 * reached and rejected.
 *
 * `boot-zone: zone.north_entrance (fresh_session spawn) (manifest: not reachable) — save: nothing has
 * recorded a zone yet` on today's first run, `boot-zone: zone.downtown (save)` on a save that still names
 * a shipped zone, `boot-zone: none (fallback: pack order) — pack: the pack ships no usable zone …` when
 * the pack has nothing to say. It is a report note, not a `BootStage`: `BootStage` is a closed union in
 * `@rbr2/shared`, and a note that advances no stage has no business moving `reached` — the same reason
 * `boot()` prints `camera-framing:` by hand.
 */
export function describeBootZone(decision: BootZoneDecision): string {
  const head = `${decision.zoneId ?? "none"} (${SOURCE_LABEL[decision.source]})`;
  const flag = decision.manifestReachable ? "" : ` ${MANIFEST_UNREACHABLE_NOTE}`;
  return decision.reasons.length === 0
    ? `${head}${flag}`
    : `${head}${flag} — ${decision.reasons.join("; ")}`;
}
