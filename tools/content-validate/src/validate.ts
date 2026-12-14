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
 *   - every prop attached to a zone that exists,
 *   - zone connections bidirectional once both ends are declared (05: "Zone-to-zone
 *     connections are explicit and bidirectional"),
 *   - every declared zone owned by exactly one manifest pack (07: "A content manifest
 *     lists packs").
 *
 * A namespaced reference into content that has not shipped yet stays a *warning*
 * (ARCH-001), which is what lets CONTENT-002 land an edge into `zone.hallway_north_1`
 * before that zone's record exists. The four rules above are errors because each one
 * breaks the boot sequence rather than one future zone.
 */

import { CONTENT_ID_PREFIXES, contentIdPrefixOf } from "@rbr2/shared";
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative, sep } from "node:path";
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

/** A record that declared a well-formed content id, kept so pack checks can read its shape. */
interface DeclaredRecord {
  readonly file: string;
  readonly id: string;
  readonly record: Record<string, unknown>;
}

/** Every record a document declares: top level, array elements, or map values. */
function recordsIn(value: unknown): Record<string, unknown>[] {
  if (Array.isArray(value)) return value.flatMap(recordsIn);
  if (!isRecord(value)) return [];
  const nested = Object.values(value).filter(
    (entry) => Array.isArray(entry) || (isRecord(entry) && typeof entry.id !== "string"),
  );
  return [value, ...nested.flatMap(recordsIn)];
}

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

  // Pass 4: namespaced references must resolve, or the pack breaks at load time. References
  for (const [file, value] of parsed) {
    for (const record of recordsIn(value)) {
      const selfId = typeof record.id === "string" ? record.id : null;
      for (const [field, entry] of Object.entries(record)) {
        const candidates = typeof entry === "string" ? [entry] : stringsIn(entry);
        for (const candidate of candidates) {
          if (candidate === selfId || contentIdPrefixOf(candidate) === null) continue;
          if (coveredRefs.has(coverKey(file, field, candidate))) continue;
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
