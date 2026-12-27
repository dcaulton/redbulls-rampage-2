/**
 * @rbr2/content — JSON content data, schemas and the declared pack layout
 * (ARCH-001 stub, CONTENT-001 pack).
 *
 * 07_TECH_ARCHITECTURE.md ("Content architecture") is the spec:
 *   packages/content/
 *     json/     — the shipped content pack (checked in; D-706)
 *     schemas/  — draft-07 JSON Schemas, one per record kind
 *
 * This package holds **data and constants**, not behaviour: the CLI that enforces them
 * is `tools/content-validate`, and the eslint boundary admits only `@rbr2/shared` to the
 * CLI's own sources (`tools` … `src`) — which is why that CLI reads the schema files off
 * disk instead of importing them (CONTENT-001 packet note 1). The only things imported here
 * are this package's own shipped JSON records (CUT-001's `SHIPPED_CUTSCENES` below), so a
 * browser boot can name this package and pull in data — never a schema validator.
 *
 * Convention this package declares (CONTENT-001): a file inside a pack directory wraps
 * its records under a key equal to the plural of the record kind (`{ "props": [ … ] }`),
 * because the validator's walker collects "any array of objects carrying an `id`" exactly
 * as ARCH-001 wrote it. A record's content ID prefix must match its kind: `prop.*` records
 * live under `props/` and are checked by `prop.schema.json`. The schema file is named after
 * the **prefix**, because that is what the CLI matches on (`schemaKindForPrefix`): `char.*`
 * records live under `characters/` and are checked by `char.schema.json` (CHAR-001), the one
 * kind whose stem and prefix are not the same word.
 *
 * The content ID grammar lives in `@rbr2/shared` (`CONTENT_ID_PREFIXES`,
 * `contentIdPrefixOf`); content ids are stable strings — "changing IDs is a breaking
 * content change" (07).
 */

import shippedCutscenes from "../json/cutscenes/class_bored.json";
// CUT-002: the second cutscene record, added after `class_bored` because that is the ascending file-name
// order the pack is walked in. Only this one is *reachable* in the shipped game — apps/web's
// cutscene-trigger.ts asks for it when `busted.started` arrives — which is why 03:200's "cutscenes do not
// repeat" gate is load-bearing here and is the rule `test/cutscene-pause-catch.test.ts` leans on.
import pauseCatchCutscene from "../json/cutscenes/pause_catch.json";
// WRLD-002 (D-733): the records the composition root hands `boot()`. Listed one file at a time, in
// the ascending file-name order `tools/content-validate` walks the pack in (`schemas.ts:55` sorts),
// so the three accessors below have a defined order rather than whatever `readdir` returned at
// build time. A new zone/prop/character file reaches the runtime only once it is listed here, and
// `test/boot-content.test.ts` fails if this list and `json/` ever disagree.
import genericAuthorities from "../json/characters/generic_authorities.json";
import genericStudents from "../json/characters/generic_students.json";
import roger from "../json/characters/roger.json";
import hallwayNorth1Props from "../json/props/hallway_north_1.json";
import northEntranceProps from "../json/props/north_entrance.json";
import hallwayNorth1Zones from "../json/zones/hallway_north_1.json";
import northEntranceZones from "../json/zones/north_entrance.json";
// PRNK-002 (D-745): the prank records `boot()` registers with the executor. Added last, in the same
// chronological order the rest of this import block grew in, and listed one file at a time like the
// zone/prop/character pack above — `tools/content-validate` walks `json/pranks/` in ascending file name.
import fireAlarmPrank from "../json/pranks/fire_alarm.json";
import pullMyFingerPrank from "../json/pranks/pull_my_finger.json";
// BARK-001 (D-753): the audio content records the prank pack already names, and BARK-002 (D-763) added a
// second barks file — the apology a bumped student says. One document per file, in ascending file name the
// way `tools/content-validate` walks each directory, and each document wraps several records under its
// kind's plural key.
import contactReactions from "../json/barks/contact_reactions.json";
import prankReactions from "../json/barks/prank_reactions.json";
import prankEffects from "../json/cues/prank_effects.json";

export const CONTENT_PACKAGE = "@rbr2/content";

/** Content pack root, relative to the repo root (the `content:validate` default). */
export const CONTENT_JSON_DIR = "packages/content/json";

/** Draft-07 schema files, one per record kind. */
export const CONTENT_SCHEMA_DIR = "packages/content/schemas";

/** Each schema's JSON Schema `$id` is this prefix plus its record kind. */
export const CONTENT_SCHEMA_ID_PREFIX = "rbr2://content/schema/";

/** `manifest.schema.json` pins `schemaVersion` to this; bump only with a pack migration. */
export const CONTENT_PACK_SCHEMA_VERSION = 1;

/** The single manifest at the pack root (07: "A content manifest lists packs"). */
export const CONTENT_MANIFEST_FILE = "manifest.json";

/** One declared kind of content record. */
export interface ContentRecordKind {
  /** Record-kind stem: the schema file stem and the schema `$id` suffix. */
  readonly kind: string;
  /** Directory holding this kind's files, relative to the repo root. */
  readonly dir: string;
  /** Key the records are wrapped under inside each file. */
  readonly recordKey: string;
  /** Content ID prefix every record of this kind must carry (`@rbr2/shared` grammar). */
  readonly prefix: string;
  /**
   * Schema file name — the record's content-ID prefix plus `.schema.json` — or null while the kind
   * is authored but not yet schema-covered.
   */
  readonly schema: string | null;
}

/**
 * The declared pack layout. Directories are not created until they hold data — the
 * validator loud-skips while the pack root is missing (CONTENT-001) — and the package
 * test asserts that nothing exists on disk under `json/` that is not declared here.
 * `schema: null` kinds are reported by the CLI as "no content schema registered", never
 * as a pass (packet note 7).
 */
export const CONTENT_RECORD_KINDS: readonly ContentRecordKind[] = Object.freeze([
  Object.freeze({
    kind: "zone",
    dir: `${CONTENT_JSON_DIR}/zones`,
    recordKey: "zones",
    prefix: "zone",
    schema: "zone.schema.json",
  }),
  Object.freeze({
    kind: "prop",
    dir: `${CONTENT_JSON_DIR}/props`,
    recordKey: "props",
    prefix: "prop",
    schema: "prop.schema.json",
  }),
  Object.freeze({
    kind: "flag",
    dir: `${CONTENT_JSON_DIR}/world_flags`,
    recordKey: "flags",
    prefix: "flag",
    schema: "flag.schema.json",
  }),
  Object.freeze({
    kind: "prank",
    dir: `${CONTENT_JSON_DIR}/pranks`,
    recordKey: "pranks",
    prefix: "prank",
    // PRNK-001 authored the first shape: 04 "Prank Definitions" is a field-by-field spec and
    // pranks/definition.ts's parser is its TypeScript mirror. The schema file is named for the
    // content-ID prefix, which is how tools/content-validate resolves a record to its schema.
    schema: "prank.schema.json",
  }),
  Object.freeze({
    kind: "stunt",
    dir: `${CONTENT_JSON_DIR}/stunts`,
    recordKey: "stunts",
    prefix: "stunt",
    schema: null,
  }),
  Object.freeze({
    kind: "challenge",
    dir: `${CONTENT_JSON_DIR}/challenges`,
    recordKey: "challenges",
    prefix: "challenge",
    schema: null,
  }),
  Object.freeze({
    kind: "character",
    dir: `${CONTENT_JSON_DIR}/characters`,
    recordKey: "characters",
    prefix: "char",
    schema: "char.schema.json",
  }),
  Object.freeze({
    kind: "cutscene",
    dir: `${CONTENT_JSON_DIR}/cutscenes`,
    recordKey: "cutscenes",
    prefix: "cutscene",
    // CUT-001 authored both halves: the record grammar lives in
    // packages/cutscene/src/timeline.ts and this schema is its JSON-Schema mirror, so the pack's
    // shape pass can check a timeline before anything at runtime tries to parse it.
    schema: "cutscene.schema.json",
  }),
  Object.freeze({
    kind: "bark",
    dir: `${CONTENT_JSON_DIR}/barks`,
    recordKey: "barks",
    prefix: "bark",
    // BARK-001 (D-753): barks became data rather than a list of ids a prank record references into
    // nothing. A bark is authored copy plus the character who says it; its id is also the audio id
    // `IAudio.playBark` is asked for, which is what makes the record and the recording the same address.
    schema: "bark.schema.json",
  }),
  Object.freeze({
    kind: "cue",
    dir: `${CONTENT_JSON_DIR}/cues`,
    recordKey: "cues",
    prefix: "cue",
    // BARK-001 (D-753): the `cue.*` ids the prank pack's `audioCueIds` / `effectSteps` have named since
    // PRNK-001. Declared here as well as on disk because `CONTENT_DIRS` is what the package test compares
    // the pack's directories against — an undeclared directory fails that test.
    schema: "cue.schema.json",
  }),
]);

/** Pack directories that may hold record files, in declaration order. */
export const CONTENT_DIRS: readonly string[] = Object.freeze(
  CONTENT_RECORD_KINDS.map((entry) => entry.dir),
);

/** Schema file names this package declares (the validator loads exactly these). */
export const CONTENT_SCHEMA_FILES: readonly string[] = Object.freeze([
  "manifest.schema.json",
  ...CONTENT_RECORD_KINDS.flatMap((entry) => (entry.schema === null ? [] : [entry.schema])),
]);

/**
 * The shipped cutscene records, as the pack holds them (CUT-001, CUT-002).
 *
 * Raw records, not parsed timelines: the timeline grammar and its parser belong to
 * `@rbr2/cutscene` (`packages/cutscene/src/timeline.ts`), and this package stays behaviour-free
 * (07 "Content architecture"). The composition root passes these to `boot()`, which hands them to
 * the cutscene runtime; `cutscene.schema.json` is what the shape pass checks them against here.
 *
 * Order is the order `CutsceneManager.list()` answers in, so it is the order a save's
 * `watchedCutscenes` reads back against (`docs/context/07_TECH_ARCHITECTURE.md:342`) — `class_bored`
 * first because it is the CUT-001 record the harness and `test/cutscene-pauses-and-skips.test.ts`
 * were built around, `pause_catch` (CUT-002) appended rather than inserted.
 *
 * Frozen, like everything else this package exports — a cutscene the runtime has already read must
 * not be editable by whatever it is passed to.
 */
export const SHIPPED_CUTSCENES: readonly Record<string, unknown>[] = Object.freeze([
  shippedCutscenes,
  pauseCatchCutscene,
]);

/**
 * Read one kind's records out of an imported pack file: the array held under that kind's
 * `recordKey` (`CONTENT_RECORD_KINDS[].recordKey` — `zones`, `props`, `characters`).
 *
 * This is the "narrow read helper" WRLD-002's Notes allow and no more: shape is
 * `pnpm content:validate`'s business, so nothing here validates, coerces or defaults a record.
 * A file whose record key is missing yields no records rather than throwing, because the shell has
 * to come up on a partial pack and name the gap on the overlay (D-733) instead of dying at import.
 */
const packRecords = (document: unknown, recordKey: string): readonly Record<string, unknown>[] => {
  const value = (document as Record<string, unknown> | null)?.[recordKey];
  return Array.isArray(value)
    ? value.filter((entry): entry is Record<string, unknown> => typeof entry === "object" && entry !== null)
    : [];
};

/**
 * The shipped zone records, as the pack holds them (WRLD-002, D-733).
 *
 * Raw records, not a parsed zone type: `@rbr2/content` stays behaviour-free (07 "Content
 * architecture") and `@rbr2/shared` has no zone-record grammar to parse into. The shell reads what
 * it needs — `id`, and nothing else yet (bounds→geometry is WRLD-004's).
 *
 * Order is ascending pack file name, matching how `tools/content-validate` walks the pack. Frozen,
 * like everything else this package exports: a pack the runtime has already read must not be
 * editable by whatever it is passed to.
 */
export const SHIPPED_ZONES: readonly Record<string, unknown>[] = Object.freeze([
  ...packRecords(hallwayNorth1Zones, "zones"),
  ...packRecords(northEntranceZones, "zones"),
]);

/**
 * The shipped prop records, as the pack holds them (WRLD-002, D-733). See {@link SHIPPED_ZONES} for
 * the raw-records, frozen, ascending-file-name rules.
 */
export const SHIPPED_PROPS: readonly Record<string, unknown>[] = Object.freeze([
  ...packRecords(hallwayNorth1Props, "props"),
  ...packRecords(northEntranceProps, "props"),
]);

/**
 * The shipped character records, as the pack holds them (WRLD-002, D-733). See {@link SHIPPED_ZONES}.
 *
 * Exported before anything places a character: `PLY-005` mounts them and `WRLD-005` makes their
 * `.glb` bytes fetchable. Until then the shell counts these and draws none, and says so on the
 * overlay rather than implying a content record became a body.
 */
export const SHIPPED_CHARACTERS: readonly Record<string, unknown>[] = Object.freeze([
  ...packRecords(genericAuthorities, "characters"),
  ...packRecords(genericStudents, "characters"),
  ...packRecords(roger, "characters"),
]);

/**
 * The shipped prank records, as the pack holds them (PRNK-002, D-745). See {@link SHIPPED_ZONES} for the
 * raw-records, frozen, ascending-file-name rules.
 *
 * Raw records, not parsed definitions, for the same reason {@link SHIPPED_CUTSCENES} are: the prank grammar
 * and its parser belong to `@rbr2/game-core` (`packages/game-core/src/pranks/definition.ts`, 04 "Prank
 * Definitions"), and this package stays behaviour-free (07 "Content architecture"). The composition root
 * passes these to `boot()`, which hands each record to `parsePrankDefinition` and registers what parses;
 * `prank.schema.json` is what the shape pass checks them against here.
 *
 * Why this export exists at all is D-745: "the prank registry must be built from shipped prank records, not
 * hard-coded ids". INT-001's prompt system asks a registry one question per prop hook, and until a page could
 * answer it from pack data there was nothing honest to wire — which is why that packet deferred its own shell
 * half (DEV-1) rather than hand the system a start port that only prints.
 */
export const SHIPPED_PRANKS: readonly Record<string, unknown>[] = Object.freeze([
  ...packRecords(fireAlarmPrank, "pranks"),
  ...packRecords(pullMyFingerPrank, "pranks"),
]);

/**
 * The shipped bark records, as the pack holds them (BARK-001, D-753). See {@link SHIPPED_ZONES} for the
 * raw-records, frozen, ascending-file-name rules.
 *
 * Raw records, not a parsed bark type, for the same reason as every accessor above: there is no bark
 * grammar to parse into. `@rbr2/audio`'s `IAudio.playBark(barkId, speaker, options?)` is the port these
 * fields feed — `id` is the `barkId`, `speaker` the `CharacterId`, and `text` authored copy the port has no
 * parameter for yet — and the dispatcher that reads them lives in the web app, because 07 keeps this package
 * behaviour-free.
 *
 * Why this export exists at all is D-753: until a bark was a record, a prank's `npcReactionIds` named
 * something no page could look up, and the one place allowed to turn a content id into an audio call had
 * nothing to look up. `bark.schema.json` is what the shape pass checks these against here.
 *
 * BARK-002 (D-763) adds the second file: `bark.student_apologize`, the line the `BarkDirector`'s contact
 * trigger asks for when `CRWD-003`'s bump port fires. Files stay in ascending name order, per the rule in
 * the import block above.
 */
export const SHIPPED_BARKS: readonly Record<string, unknown>[] = Object.freeze([
  ...packRecords(contactReactions, "barks"),
  ...packRecords(prankReactions, "barks"),
]);

/**
 * The shipped cue records, as the pack holds them (BARK-001, D-753). See {@link SHIPPED_ZONES} for the
 * raw-records, frozen, ascending-file-name rules.
 *
 * These are the ids the prank pack has referenced since PRNK-001 (`audioCueIds`, and the `cue.*` entries
 * inside `effectSteps` that PRNK-002's VFX mapper deliberately skipped as "audio, out of scope"). The
 * record's `bus` is the mixer strip `IAudio.playCue` routes through; the audio pack's own default is
 * `sfx`, and a cue with no record is that same default plus one logged line.
 */
export const SHIPPED_CUES: readonly Record<string, unknown>[] = Object.freeze(
  packRecords(prankEffects, "cues"),
);
