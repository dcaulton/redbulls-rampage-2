/**
 * Content JSON validation (ARCH-001 scaffold).
 *
 * 07_TECH_ARCHITECTURE.md "Content loading" makes content a data pipeline with
 * stable IDs: "Content IDs are stable strings; changing IDs is a breaking content
 * change." The ID grammar lives in @rbr2/shared (ids.ts) and is reused here rather
 * than re-invented, so content files and runtime types cannot drift into two
 * different rule sets.
 *
 * Scope note: this is the scaffolding ARCH-001 delivers so the `content:validate`
 * gate exists and runs. Per-record JSON Schemas are owned by CONTENT-001
 * (07 ownership: `tools/content-validate/**`), which is why ajv is declared but
 * not yet driven from here.
 */

import { CONTENT_ID_PREFIXES, contentIdPrefixOf } from "@rbr2/shared";
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative, sep } from "node:path";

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
}

export const errorsOf = (report: ValidationReport): ValidationIssue[] =>
  report.issues.filter((issue) => issue.severity === "error");

export const warningsOf = (report: ValidationReport): ValidationIssue[] =>
  report.issues.filter((issue) => issue.severity === "warning");

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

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

export function validateContentRoot(root: string): ValidationReport {
  if (!existsSync(root) || !statSync(root).isDirectory()) {
    return {
      root,
      skipped: true,
      skipReason: `${root} does not exist yet — no content JSON to validate (owner: CONTENT-001).`,
      files: [],
      recordCount: 0,
      issues: [],
    };
  }

  const files = discoverJsonFiles(root);
  const issues: ValidationIssue[] = [];
  const seenIds = new Map<string, string>();
  const allIds = new Set<string>();
  let recordCount = 0;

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

  // Pass 1: collect ids so pass 2 can tell whether a reference resolves.
  for (const [file, value] of parsed) {
    for (const record of recordsIn(value)) {
      recordCount += 1;
      const id = record.id;
      if (typeof id !== "string") continue;
      if (contentIdPrefixOf(id) === null) {
        issues.push({
          file,
          id,
          severity: "error",
          message: `id "${id}" has no known content prefix (expected one of ${CONTENT_ID_PREFIXES.join(", ")})`,
        });
        continue;
      }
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
      }
    }
  }

  // Pass 2: namespaced references must resolve, or the pack breaks at load time.
  for (const [file, value] of parsed) {
    for (const record of recordsIn(value)) {
      const selfId = typeof record.id === "string" ? record.id : null;
      for (const [field, entry] of Object.entries(record)) {
        const candidates =
          typeof entry === "string"
            ? [entry]
            : Array.isArray(entry)
              ? entry.filter((item): item is string => typeof item === "string")
              : [];
        for (const candidate of candidates) {
          if (candidate === selfId || contentIdPrefixOf(candidate) === null) continue;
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

  return { root, skipped: false, skipReason: null, files, recordCount, issues };
}

export function formatReport(report: ValidationReport): string {
  if (report.skipped) {
    return `content:validate SKIPPED (not a pass): ${report.skipReason ?? "no reason given"}`;
  }
  const errors = errorsOf(report);
  const warnings = warningsOf(report);
  const lines = [
    `content:validate: ${report.files.length} file(s), ${report.recordCount} record(s), ${errors.length} error(s), ${warnings.length} warning(s)`,
    ...report.issues.map(
      (issue) =>
        `  ${issue.severity.toUpperCase()} ${issue.file}${issue.id ? ` [${issue.id}]` : ""}: ${issue.message}`,
    ),
  ];
  if (errors.length === 0) lines.push("  (per-record schema validation pending CONTENT-001)");
  return lines.join("\n");
}
