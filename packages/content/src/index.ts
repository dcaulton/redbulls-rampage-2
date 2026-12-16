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
    kind: "bark",
    dir: `${CONTENT_JSON_DIR}/barks`,
    recordKey: "barks",
    prefix: "bark",
    schema: null,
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
 * The shipped cutscene records, as the pack holds them (CUT-001).
 *
 * Raw records, not parsed timelines: the timeline grammar and its parser belong to
 * `@rbr2/cutscene` (`packages/cutscene/src/timeline.ts`), and this package stays behaviour-free
 * (07 "Content architecture"). The composition root passes these to `boot()`, which hands them to
 * the cutscene runtime; `cutscene.schema.json` is what the shape pass checks them against here.
 *
 * Frozen, like everything else this package exports — a cutscene the runtime has already read must
 * not be editable by whatever it is passed to.
 */
export const SHIPPED_CUTSCENES: readonly Record<string, unknown>[] = Object.freeze([
  shippedCutscenes,
]);

