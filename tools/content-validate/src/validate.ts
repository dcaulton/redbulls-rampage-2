/**
 * Content JSON validation (ARCH-001 scaffold, turned into a gate by CONTENT-001).
 *
 * 07_TECH_ARCHITECTURE.md "Content loading" makes content a data pipeline with
 * stable IDs: "Content IDs are stable strings; changing IDs is a breaking content
 * change." The ID grammar lives in @rbr2/shared (ids.ts) and is reused here rather
 * than re-invented, so content files and runtime types cannot drift into two
 * different rule sets.
 *
 * ARCH-001 delivered the scaffold (id grammar, de-duplication, cross-reference
 * warnings) and deferred per-record schemas to CONTENT-001, which is what this file
 * now does: every record is validated against its draft-07 schema (schemas.ts), and
 * the pack is checked as a pack —
 *   - a manifest at the root, whose `bootZoneId` names a declared zone
 *     (07 "Boot sequence": "Load initial content pack and spawn zone (north entrance)"),
 *   - at most one `fresh_session` spawn point pack-wide (03 D-301: a new session
 *     starts at the north entrance, never at two places),
 *   - at most one character record claiming `playerCharacter` pack-wide (02 D-201: Roger
 *     Clapsaddle is the player character, so a second claim is two records wanting the same body),
 *   - every prop attached to a zone that exists,
 *   - zone connections bidirectional once both ends are declared (05: "Zone-to-zone
 *     connections are explicit and bidirectional"),
 *   - every declared zone owned by exactly one manifest pack (07: "A content manifest
 *     lists packs"),
 *   - blockout geometry: every prop's bounds inside its own zone's bounds, and no two props
 *     in one zone claiming the same volume (CONTENT-002 — the hallway's locker banks only
 *     work as authored partitioning if nothing else is authored into the same cubic metres),
 *   - every prop whose `semanticTag` blocks movement declaring `bounds` to build a collider from
 *     (WRLD-001 — D-724 puts this rule here rather than in the runtime that would otherwise drop it).
 *
 * A namespaced reference into content that has not shipped yet stays a *warning*
 * (ARCH-001), which is what let CONTENT-001 land an edge into `zone.hallway_north_1` a
 * packet early and lets CONTENT-002 reference `item.bottle_rocket` before CORE-005 writes
 * item records. The rules above are errors because each one breaks the boot sequence or a
 * blockout rather than one future record.
 */

import { CONTENT_ID_PREFIXES, contentIdPrefixOf } from "@rbr2/shared";
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative, sep } from "node:path";
import { isBlockableSemanticTag } from "./prop-semantics.ts";
import {
  formatSchemaErrors,
  loadContentSchemas,
  manifestSchema,
  repoDefaultSchemaDir,
  schemaForContentId,
  schemaKindForPrefix,
} from "./schemas.ts";

export interface ValidationIssue {
  readonly file: string;
  readonly id: string | null;
  readonly message: string;
  readonly severity: "error" | "warning";
}

export interface ValidationReport {
  readonly root: string;
  readonly skipped: boolean;
  readonly skipReason: string | null;
  readonly files: readonly string[];
  readonly recordCount: number;
  readonly issues: readonly ValidationIssue[];
  /** Schema directory consulted (absolute), and the `*.schema.json` files loaded from it. */
  readonly schemaDir: string;
  readonly schemaFiles: readonly string[];
  /** Whether the pack root carries `manifest.json` (07: "A content manifest lists packs"). */
  readonly manifestFound: boolean;
  /** Declared records per content prefix, e.g. `{ "zone.": 1, "prop.": 6 }`. */
  readonly kindCounts: Readonly<Record<string, number>>;
  /** Prefixes the pack uses for which no schema is registered (packet note 7). */
  readonly uncoveredPrefixes: readonly string[];
}

export interface ContentValidateOptions {
  /** Defaults to `packages/content/schemas` in this checkout (see `repoDefaultSchemaDir`). */
  readonly schemaDir?: string;
}

/** The one pack manifest, at the content root (07 "Content architecture"). */
export const MANIFEST_FILE_NAME = "manifest.json";

export const errorsOf = (report: ValidationReport): ValidationIssue[] =>
  report.issues.filter((issue) => issue.severity === "error");

export const warningsOf = (report: ValidationReport): ValidationIssue[] =>
  report.issues.filter((issue) => issue.severity === "warning");

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

const isRecordArray = (value: unknown): value is Record<string, unknown>[] =>
  Array.isArray(value) && value.every(isRecord);

const stringsIn = (value: unknown): string[] =>
  Array.isArray(value) ? value.filter((item): item is string => typeof item === "string") : [];

/**
 * Every string a value carries, at any depth. Pass 4 reads references out of nested blocks —
 * `npcReactionIds` maps priorities to arrays of character ids, which `stringsIn` (arrays of
 * strings only) cannot see, so a nested reference could go unchecked (PRNK-001).
 */
const stringsBeneath = (value: unknown): string[] => {
  if (typeof value === "string") return [value];
  if (Array.isArray(value)) return value.flatMap(stringsBeneath);
  if (isRecord(value)) return Object.values(value).flatMap(stringsBeneath);
  return [];
};

/**
 * Fields pass 4 skips. `hooks` values are free-form hook targets ("prank.locker_open",
 * "zone.enter('zone.classroom_104')"), which 05:273-279 defines as an escape hatch no content pack
 * will ever resolve against a record — same reason `recordsIn` refuses to traverse them.
 */
const REFERENCE_UNCHECKED_FIELDS: ReadonlySet<string> = new Set(["hooks"]);

/**
 * Does this field value hold sub-records rather than leaf values?
 *
 * `recordsIn` walks these and pass 4 then scans each record it finds, so scanning the container
 * too re-reports every reference a child makes — attributed to the container's field with no
 * record id. That is what a naive `stringsBeneath` sweep did to `props.json`'s document node
 * (`field "props" references "prank.locker_open"` — a hook target the prop record correctly
 * refuses to check, re-appearing as a phantom). Skipping containers keeps references attributed
 * to the record that actually makes them.
 */
const holdsRecords = (value: unknown): boolean =>
  (Array.isArray(value) && value.some(isRecord))
  || (isRecord(value) && typeof value.id === "string");

/** One `{x,y,z}` with three finite numbers, or null. */
function vec3Of(value: unknown): Vec3 | null {
  if (!isRecord(value)) return null;
  const { x, y, z } = value;
  if (typeof x !== "number" || typeof y !== "number" || typeof z !== "number") return null;
  return Number.isFinite(x) && Number.isFinite(y) && Number.isFinite(z) ? { x, y, z } : null;
}

/** A record's `bounds` as an axis-aligned box, or null if absent, malformed or inverted. */
function boundsOf(record: Record<string, unknown>): Aabb | null {
  if (!isRecord(record.bounds)) return null;
  const min = vec3Of(record.bounds.min);
  const max = vec3Of(record.bounds.max);
  if (min === null || max === null) return null;
  return min.x <= max.x && min.y <= max.y && min.z <= max.z ? { min, max } : null;
}

/** Inclusive containment: a boundary point is inside, which is what shared walls need. */
function vecWithin(point: Vec3, box: Aabb): boolean {
  return (
    point.x >= box.min.x && point.x <= box.max.x
      && point.y >= box.min.y && point.y <= box.max.y
      && point.z >= box.min.z && point.z <= box.max.z
  );
}

/** Zero-volume slabs are allowed (a wall-mounted pull station may be flat on one axis). */
function boxWithin(inner: Aabb, outer: Aabb): boolean {
  return vecWithin(inner.min, outer) && vecWithin(inner.max, outer);
}

/** Strict overlap: touching faces (the hallway's abutting locker-bank runs) do not count. */
function boxesOverlap(left: Aabb, right: Aabb): boolean {
  return (
    left.min.x < right.max.x && right.min.x < left.max.x
      && left.min.y < right.max.y && right.min.y < left.max.y
      && left.min.z < right.max.z && right.min.z < left.max.z
  );
}

const fmtVec = (point: Vec3): string => `(${point.x}, ${point.y}, ${point.z})`;

const fmtBox = (box: Aabb): string => `${fmtVec(box.min)}..${fmtVec(box.max)}`;

/** A record that declared a well-formed content id, kept so pack checks can read its shape. */
interface DeclaredRecord {
  readonly file: string;
  readonly id: string;
  readonly record: Record<string, unknown>;
}

/** A `{x, y, z}` triple that parsed as three finite numbers. */
interface Vec3 {
  readonly x: number;
  readonly y: number;
  readonly z: number;
}

/** An axis-aligned box from a record's `bounds`, with `min <= max` on every axis. */
interface Aabb {
  readonly min: Vec3;
  readonly max: Vec3;
}

/**
 * Every record a document declares: top level, array elements, or map values.
 *
 * `hooks` blocks are not traversed. Their values are free-form hook targets — "prank.locker_open",
 * "zone.enter('zone.classroom_104')" — which 05:273-279 defines as an escape hatch that the schema
 * must not constrain, and which prop.schema.json:53 records as deliberately not reference-checked.
 * Traversing them made every hook string look like a cross-reference to a record that no content
 * pack will ever declare (CONTENT-002 found this while wiring the hallway's locker and alarm hooks).
 */
function recordsIn(value: unknown): Record<string, unknown>[] {
  if (Array.isArray(value)) return value.flatMap(recordsIn);
  if (!isRecord(value)) return [];
  const nested = Object.entries(value)
    .filter(
      ([key, entry]) =>
        key !== "hooks"
        && (Array.isArray(entry) || (isRecord(entry) && typeof entry.id !== "string")),
    )
    .map(([, entry]) => entry);
  return [value, ...nested.flatMap(recordsIn)];
}

/**
 * A string only counts as a cross-reference when it is a well-formed content id — the prefix
 * grammar in ids.ts plus the `[a-z0-9]+(_[a-z0-9]+)*` segment pattern every record schema uses.
 * "zone.enter('zone.classroom_104')" starts with a known prefix but is an expression, and
 * flagging it would be a false positive by construction.
 */
const CONTENT_ID_PATTERN = new RegExp(
  `^(?:${CONTENT_ID_PREFIXES.map((prefix) => prefix.replace(".", "\\.")).join("|")})`
  + "[a-z0-9]+(?:_[a-z0-9]+)*(?:\\.[a-z0-9]+(?:_[a-z0-9]+)*)*$",
);

const isContentId = (value: string): boolean => CONTENT_ID_PATTERN.test(value);

export function discoverJsonFiles(root: string): string[] {
  const out: string[] = [];
  const walk = (dir: string): void => {
    for (const entry of readdirSync(dir).sort()) {
      if (entry === "node_modules" || entry.startsWith(".")) continue;
      const full = join(dir, entry);
      if (statSync(full).isDirectory()) walk(full);
      else if (entry.endsWith(".json")) out.push(relative(root, full).split(sep).join("/"));
    }
  };
  if (existsSync(root) && statSync(root).isDirectory()) walk(root);
  return out;
}

export function validateContentRoot(root: string, options: ContentValidateOptions = {}): ValidationReport {
  const schemaDir = options.schemaDir ?? repoDefaultSchemaDir();

  if (!existsSync(root) || !statSync(root).isDirectory()) {
    return {
      root,
      skipped: true,
      skipReason: `${root} does not exist yet — no content JSON to validate (owner: CONTENT-001).`,
      files: [],
      recordCount: 0,
      issues: [],
      schemaDir,
      schemaFiles: [],
      manifestFound: false,
      kindCounts: {},
      uncoveredPrefixes: [],
    };
  }

  const files = discoverJsonFiles(root);
  const issues: ValidationIssue[] = [];
  const seenIds = new Map<string, string>();
  const allIds = new Set<string>();
  const declared = new Map<string, DeclaredRecord>();
  const kindCounts = new Map<string, number>();
  const usedPrefixes = new Set<string>();
  let recordCount = 0;
  /** Records carrying a well-formed content id — what makes a pack worth a manifest. */
  let declaredCount = 0;

  const parsed = new Map<string, unknown>();
  for (const file of files) {
    try {
      parsed.set(file, JSON.parse(readFileSync(join(root, file), "utf8")) as unknown);
    } catch (error) {
      issues.push({
        file,
        id: null,
        severity: "error",
        message: `invalid JSON: ${error instanceof Error ? error.message : String(error)}`,
      });
    }
  }

  // Pass 1: collect declared records so later passes can resolve references and check the pack.
  for (const [file, value] of parsed) {
    for (const record of recordsIn(value)) {
      recordCount += 1;
      const id = record.id;
      if (typeof id !== "string") continue;
      const prefix = contentIdPrefixOf(id);
      if (prefix === null) {
        issues.push({
          file,
          id,
          severity: "error",
          message: `id "${id}" has no known content prefix (expected one of ${CONTENT_ID_PREFIXES.join(", ")})`,
        });
        continue;
      }
      usedPrefixes.add(prefix);
      declaredCount += 1;
      if (id.endsWith(".") || id.includes(" ") || id !== id.trim()) {
        issues.push({
          file,
          id,
          severity: "error",
          message: `id "${id}" has stray whitespace or an empty suffix`,
        });
      }
      const first = seenIds.get(id);
      if (first !== undefined) {
        issues.push({
          file,
          id,
          severity: "error",
          message: `duplicate id "${id}" (also declared in ${first})`,
        });
      } else {
        seenIds.set(id, file);
        allIds.add(id);
        declared.set(id, { file, id, record });
        kindCounts.set(prefix, (kindCounts.get(prefix) ?? 0) + 1);
      }
    }
  }

  const manifestFile = files.includes(MANIFEST_FILE_NAME) ? MANIFEST_FILE_NAME : null;
  const manifest = manifestFile === null ? undefined : parsed.get(manifestFile);

  // Pass 2 (CONTENT-001): per-record JSON Schema conformance, then the pack as a whole.
  const schemas = loadContentSchemas(schemaDir);
  for (const problem of schemas.problems) {
    issues.push({ file: schemaDir, id: null, severity: "error", message: `content schema ${problem}` });
  }
  if (declaredCount > 0 && !schemas.loaded) {
    issues.push({
      file: schemaDir,
      id: null,
      severity: "warning",
      message: `no *.schema.json found in ${schemaDir} — records were checked only for id grammar and cross-references`,
    });
  }
  const uncoveredPrefixes: string[] = [];
  if (declaredCount > 0) {
    for (const prefix of usedPrefixes) {
      if (schemas.byKind.has(schemaKindForPrefix(prefix))) continue;
      uncoveredPrefixes.push(prefix);
      issues.push({
        file: root,
        id: null,
        severity: "warning",
        message: `no content schema registered for prefix "${prefix}" — records with that prefix were not shape-checked`,
      });
    }
  }
  for (const [file, value] of parsed) {
    for (const record of recordsIn(value)) {
      const schemaRecordId = record.id;
      if (typeof schemaRecordId !== "string") continue;
      const hit = schemaForContentId(schemas, schemaRecordId);
      if (hit === null || hit.validate(record)) continue;
      for (const detail of formatSchemaErrors(hit.validate.errors)) {
        issues.push({
          file,
          id: schemaRecordId,
          severity: "error",
          message: `does not satisfy ${hit.kind}.schema.json: ${detail}`,
        });
      }
    }
  }

  // Pass 3 (CONTENT-001): pack semantics.
  const coveredRefs = new Set<string>();
  const coverKey = (file: string, field: string, candidate: string): string =>
    `${file}\u0000${field}\u0000${candidate}`;

  if (declaredCount > 0 && manifestFile === null) {
    issues.push({
      file: root,
      id: null,
      severity: "error",
      message: `pack declares ${declaredCount} record(s) but has no ${MANIFEST_FILE_NAME} (07: "A content manifest lists packs")`,
    });
  }

  const manifestValidator = manifestSchema(schemas);
  if (manifestFile !== null && manifest !== undefined) {
    if (manifestValidator === null) {
      issues.push({
        file: manifestFile,
        id: null,
        severity: "error",
        message: `${MANIFEST_FILE_NAME} found but manifest.schema.json is not loaded from ${schemaDir}`,
      });
    } else if (!manifestValidator(manifest)) {
      for (const detail of formatSchemaErrors(manifestValidator.errors)) {
        issues.push({
          file: manifestFile,
          id: null,
          severity: "error",
          message: `manifest does not satisfy manifest.schema.json: ${detail}`,
        });
      }
    }
  }

  const zones = [...declared.values()].filter((entry) => contentIdPrefixOf(entry.id) === "zone.");
  const props = [...declared.values()].filter((entry) => contentIdPrefixOf(entry.id) === "prop.");

  const bootZoneId = isRecord(manifest) && typeof manifest.bootZoneId === "string" ? manifest.bootZoneId : null;
  if (bootZoneId !== null) {
    coveredRefs.add(coverKey(MANIFEST_FILE_NAME, "bootZoneId", bootZoneId));
    if (!allIds.has(bootZoneId)) {
      issues.push({
        file: manifestFile ?? MANIFEST_FILE_NAME,
        id: bootZoneId,
        severity: "error",
        message: `bootZoneId "${bootZoneId}" names no declared zone — the boot sequence would have nowhere to spawn (07 "Boot sequence")`,
      });
    }
  }

  // 03 D-301: a new session starts at the north entrance, so exactly one spawn point in the
  // pack may claim it — two claims make "where does Roger start?" ambiguous.
  const freshSessions: { readonly file: string; readonly zoneId: string; readonly name: string }[] = [];
  for (const zone of zones) {
    for (const spawn of isRecordArray(zone.record.spawnPoints) ? zone.record.spawnPoints : []) {
      if (spawn.use === "fresh_session") {
        freshSessions.push({
          file: zone.file,
          zoneId: zone.id,
          name: typeof spawn.name === "string" ? spawn.name : "(unnamed)",
        });
      }
    }
  }
  const firstFreshSession = freshSessions[0];
  if (firstFreshSession !== undefined) {
    for (const claim of freshSessions.slice(1)) {
      issues.push({
        file: claim.file,
        id: claim.zoneId,
        severity: "error",
        message:
          `spawn point "${claim.name}" also claims use "fresh_session"; exactly one is allowed pack-wide, already ` +
          `claimed by "${firstFreshSession.name}" in ${firstFreshSession.zoneId} (${firstFreshSession.file})`,
      });
    }
  }

  // 02 D-201 fixes who the player is — "Roger Clapsaddle is the player character" — and like D-301's
  // single spawn point it becomes a pack-wide count rather than a per-record rule: the schema can say
  // `playerCharacter` is a boolean, only the pack can notice that two records both claim the body the
  // boot sequence drives. Second and later claims are the error, so the message names the first.
  const playerClaims = [...declared.values()].filter(
    (entry) => contentIdPrefixOf(entry.id) === "char." && entry.record.playerCharacter === true,
  );
  const firstPlayer = playerClaims[0];
  if (firstPlayer !== undefined) {
    for (const claim of playerClaims.slice(1)) {
      issues.push({
        file: claim.file,
        id: claim.id,
        severity: "error",
        message:
          `playerCharacter is true; exactly one character record may be the player pack-wide, already claimed ` +
          `by ${firstPlayer.id} (${firstPlayer.file}) (02 D-201)`,
      });
    }
  }

  // A prop with no zone would be loaded into no active zone at all, so this is an error
  // rather than the generic dangling-reference warning.
  for (const prop of props) {
    const zoneId = typeof prop.record.zoneId === "string" ? prop.record.zoneId : null;
    if (zoneId === null) continue; // the schema pass reports a missing or ill-shaped zoneId
    coveredRefs.add(coverKey(prop.file, "zoneId", zoneId));
    if (!allIds.has(zoneId)) {
      issues.push({ file: prop.file, id: prop.id, severity: "error", message: `zoneId "${zoneId}" names no declared zone` });
    }
  }

  // WRLD-001 (D-724): a prop whose `semanticTag` blocks movement has to say how big it is. `bounds`
  // are the only extents a collider can be derived from (D-204), and the derivation lives in the
  // composition root (`apps/web/src/world-colliders.ts`), which is nowhere a designer can see. So
  // the missing-extents case is an error here rather than a body the runtime quietly never makes —
  // D-211's "no invisible walls" is a content rule, and this is the half of it that is enforceable.
  // Tags outside the blockable set are exempt: `decoration`, `trigger` and `generic` never become
  // bodies, so they never need extents. A missing or unadmitted tag is the schema pass's to report.
  for (const prop of props) {
    const tag = prop.record.semanticTag;
    if (!isBlockableSemanticTag(tag)) continue;
    if (boundsOf(prop.record) !== null) continue;
    issues.push({
      file: prop.file,
      id: prop.id,
      severity: "error",
      message:
        `semanticTag "${String(tag)}" blocks movement but the record carries no usable bounds — ` +
        "a fixed collider cannot be derived from nothing (D-204, D-724; WRLD-001)",
    });
  }

  for (const zone of zones) {
    for (const connection of isRecordArray(zone.record.connections) ? zone.record.connections : []) {
      const target = typeof connection.toZoneId === "string" ? connection.toZoneId : null;
      if (target === null || target === zone.id) continue; // self-edges are trivially bidirectional
      if (!allIds.has(target)) continue; // pending pack: pass 4 keeps the warning for it
      coveredRefs.add(coverKey(zone.file, "toZoneId", target));
      const targetConnections = declared.get(target)?.record.connections;
      const back = (isRecordArray(targetConnections) ? targetConnections : []).some(
        (candidate) => candidate.toZoneId === zone.id,
      );
      if (!back) {
        issues.push({
          file: zone.file,
          id: zone.id,
          severity: "error",
          message: `connects to "${target}", which declares no connection back (05: zone connections are explicit and bidirectional)`,
        });
      }
    }
  }

  const packs = isRecord(manifest) && isRecordArray(manifest.packs) ? manifest.packs : [];
  const packOwner = new Map<string, string>();
  for (const pack of packs) {
    const packName = typeof pack.name === "string" ? pack.name : "(unnamed pack)";
    for (const zoneId of stringsIn(pack.zones)) {
      coveredRefs.add(coverKey(MANIFEST_FILE_NAME, "zones", zoneId));
      if (!allIds.has(zoneId)) {
        issues.push({
          file: manifestFile ?? MANIFEST_FILE_NAME,
          id: zoneId,
          severity: "error",
          message: `pack "${packName}" lists zone "${zoneId}", which no content record declares`,
        });
        continue;
      }
      const owner = packOwner.get(zoneId);
      if (owner !== undefined && owner !== packName) {
        issues.push({
          file: manifestFile ?? MANIFEST_FILE_NAME,
          id: zoneId,
          severity: "error",
          message: `zone "${zoneId}" is claimed by both pack "${owner}" and pack "${packName}" — a zone has one owning pack`,
        });
      } else {
        packOwner.set(zoneId, owner ?? packName);
      }
    }
  }
  if (manifestFile !== null) {
    for (const zone of zones) {
      if (packOwner.has(zone.id)) continue;
      issues.push({
        file: zone.file,
        id: zone.id,
        severity: "error",
        message: `zone is listed in no manifest pack — nothing would load it (07: "A content manifest lists packs")`,
      });
    }
  }
  // Pass 3b (CONTENT-002): blockout geometry. Streaming loads a zone by its bounds (07 "Zone
  // streaming"), so a prop authored outside its own zone's box is authored into space that never
  // loads with it, and two props claiming one volume describe a blockout that cannot be built -
  // in this pack's case a locker bank that runs straight through the selected locker in it.
  // Both are errors rather than warnings: a dangling id has an obvious "not written yet" reading,
  // while two overlapping prop boxes are simply a contradiction an author has to resolve now.
  // Records whose bounds the schema pass already rejected are skipped, not double-reported.
  const zoneBoxes = new Map<string, Aabb>();
  for (const zone of zones) {
    const box = boundsOf(zone.record);
    if (box !== null) zoneBoxes.set(zone.id, box);
  }

  for (const zone of zones) {
    const box = zoneBoxes.get(zone.id);
    if (box === undefined) continue;
    const anchor = vec3Of(zone.record.anchor);
    if (anchor !== null && !vecWithin(anchor, box)) {
      issues.push({
        file: zone.file,
        id: zone.id,
        severity: "error",
        message: `anchor ${fmtVec(anchor)} is outside its own bounds ${fmtBox(box)}`,
      });
    }
    for (const spawn of isRecordArray(zone.record.spawnPoints) ? zone.record.spawnPoints : []) {
      const position = vec3Of(spawn.position);
      const name = typeof spawn.name === "string" ? spawn.name : "(unnamed)";
      if (position !== null && !vecWithin(position, box)) {
        issues.push({
          file: zone.file,
          id: zone.id,
          severity: "error",
          message: `spawn point "${name}" at ${fmtVec(position)} is outside bounds ${fmtBox(box)}`,
        });
      }
    }
    for (const connection of isRecordArray(zone.record.connections) ? zone.record.connections : []) {
      const position = vec3Of(connection.position);
      const target = typeof connection.toZoneId === "string" ? connection.toZoneId : "(unknown zone)";
      if (position !== null && !vecWithin(position, box)) {
        issues.push({
          file: zone.file,
          id: zone.id,
          severity: "error",
          message: `connection to "${target}" at ${fmtVec(position)} is outside bounds ${fmtBox(box)} `
            + "(a doorway sits on the boundary between two zones; boundary points count as inside)",
        });
      }
    }
  }

  for (const prop of props) {
    const box = boundsOf(prop.record);
    if (box === null) continue;
    const zoneId = typeof prop.record.zoneId === "string" ? prop.record.zoneId : null;
    const zoneBox = zoneId === null ? undefined : zoneBoxes.get(zoneId);
    if (zoneBox === undefined) continue; // a missing/unknown zoneId is reported above
    if (!boxWithin(box, zoneBox)) {
      issues.push({
        file: prop.file,
        id: prop.id,
        severity: "error",
        message: `bounds ${fmtBox(box)} are not inside ${zoneId}'s bounds ${fmtBox(zoneBox)} — `
          + "a prop outside its zone's box is never loaded with the zone that owns it",
      });
    }
    const position = vec3Of(prop.record.position);
    if (position !== null && !vecWithin(position, zoneBox)) {
      issues.push({
        file: prop.file,
        id: prop.id,
        severity: "error",
        message: `position ${fmtVec(position)} is outside ${zoneId}'s bounds ${fmtBox(zoneBox)}`,
      });
    }
  }

  const boxedProps = props
    .map((prop) => ({ prop, zoneId: prop.record.zoneId, box: boundsOf(prop.record) }))
    .filter(
      (entry): entry is { prop: DeclaredRecord; zoneId: string; box: Aabb } =>
        typeof entry.zoneId === "string" && entry.box !== null && zoneBoxes.has(entry.zoneId),
    );
  for (let left = 0; left < boxedProps.length; left += 1) {
    for (let right = left + 1; right < boxedProps.length; right += 1) {
      const a = boxedProps[left];
      const b = boxedProps[right];
      if (a === undefined || b === undefined || a.zoneId !== b.zoneId) continue;
      if (!boxesOverlap(a.box, b.box)) continue;
      issues.push({
        file: b.prop.file,
        id: b.prop.id,
        severity: "error",
        message:
          `bounds ${fmtBox(b.box)} overlap ${a.prop.id}'s bounds ${fmtBox(a.box)} in ${a.zoneId} — `
          + "one volume cannot hold two props; partition the blockout (touching faces are allowed)",
      });
    }
  }

  // Pass 4: namespaced references must resolve, or the pack breaks at load time. PRNK-001 widened
  // this from "top-level strings and string arrays whose prefix @rbr2/shared knows" to "every
  // string a record carries that is a well-formed content id": a prank's `npcReactionIds` points at
  // character records from inside a nested map, and a reference the walk could not see is a
  // reference that silently passes.
  const reportedRefs = new Set<string>();
  for (const [file, value] of parsed) {
    for (const record of recordsIn(value)) {
      const selfId = typeof record.id === "string" ? record.id : null;
      for (const [field, entry] of Object.entries(record)) {
        if (REFERENCE_UNCHECKED_FIELDS.has(field) || holdsRecords(entry)) continue;
        for (const candidate of stringsBeneath(entry)) {
          if (candidate === selfId) continue;
          // Not every string that contains a prefix is a reference: hook expressions like
          // "zone.enter('zone.classroom_104')" are not ids, and flagging one is a false positive
          // by construction (CONTENT-002). The whole string has to be one, which also waves through
          // zone *patterns* (`zone.*`, `zone.hallway*`) — those are matcher inputs, not record ids.
          if (!isContentId(candidate)) continue;
          if (coveredRefs.has(coverKey(file, field, candidate))) continue;
          // One warning per (record, field, target): `reactSteps` lists canon's reaction lines, and
          // two of fire_alarm's share `bark.student_panic` (04:146). Repeating the id in one field
          // is a content choice; four identical warnings would bury the refs that matter.
          const reportedKey = `${file}\u0000${selfId ?? ""}\u0000${field}\u0000${candidate}`;
          if (reportedRefs.has(reportedKey)) continue;
          reportedRefs.add(reportedKey);
          if (!allIds.has(candidate)) {
            issues.push({
              file,
              id: selfId,
              severity: "warning",
              message: `field "${field}" references "${candidate}" which no content record declares`,
            });
          }
        }
      }
    }
  }

  return {
    root,
    skipped: false,
    skipReason: null,
    files,
    recordCount,
    issues,
    schemaDir,
    schemaFiles: [...schemas.files],
    manifestFound: manifestFile !== null,
    kindCounts: Object.fromEntries([...kindCounts.entries()].sort(([left], [right]) => left.localeCompare(right))),
    uncoveredPrefixes: [...uncoveredPrefixes].sort(),
  };
}

export function formatReport(report: ValidationReport): string {
  if (report.skipped) {
    return `content:validate SKIPPED (not a pass): ${report.skipReason ?? "no reason given"}`;
  }
  const errors = errorsOf(report);
  const warnings = warningsOf(report);
  const kindSummary = Object.entries(report.kindCounts)
    .map(([prefix, count]) => `${prefix.replace(/\.$/, "")}${count === 1 ? "" : "s"}: ${count}`)
    .join(", ");
  const lines = [
    `content:validate: ${report.files.length} file(s), ${report.recordCount} record(s), ${errors.length} error(s), ${warnings.length} warning(s)`,
    `  kinds — ${kindSummary === "" ? "none" : kindSummary}; manifest: ${report.manifestFound ? "yes" : "MISSING"}; ${report.schemaFiles.length} schema(s) from ${report.schemaDir}`,
    ...report.issues.map(
      (issue) =>
        `  ${issue.severity.toUpperCase()} ${issue.file}${issue.id ? ` [${issue.id}]` : ""}: ${issue.message}`,
    ),
  ];
  if (report.uncoveredPrefixes.length > 0) {
    lines.push(`  (no schema registered for: ${report.uncoveredPrefixes.join(", ")})`);
  }
  return lines.join("\n");
}
