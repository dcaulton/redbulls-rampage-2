/**
 * Asset/naming manifest checks (ARCH-001 scaffold).
 *
 * 07_TECH_ARCHITECTURE.md gives this tool its job ("asset-manifest/ — CLI to check
 * asset/naming manifests") and 06 requires every VFX/SFX/bark hook to carry an ID
 * that resolves to a manifest entry. `assets/characters/` landed with CHRP-003, so the
 * gate checks a real tree now; where a root is still absent (ART-001's vfx/cue/bark half)
 * it skips with a reason rather than silently passing.
 *
 * Interim contract — ART-001 + CONTENT-001 own the final manifest schema:
 *   assets/**\/manifest.json  { "assets": [ { "id": "char.roger",
 *                                            "path": "roger/roger_body_base.glb" } ] }
 * `@rbr2/shared` is deliberately not imported here: this package declares no runtime
 * dependencies, and ID prefix rules stay in one place.
 */

import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { dirname, join, relative, sep } from "node:path";

export interface ManifestIssue {
  readonly file: string;
  readonly entryId: string | null;
  readonly message: string;
  readonly severity: "error" | "warning";
}

export interface ManifestReport {
  readonly root: string;
  readonly skipped: boolean;
  readonly skipReason: string | null;
  readonly manifests: readonly string[];
  readonly entryCount: number;
  readonly issues: readonly ManifestIssue[];
}

export const errorsOf = (report: ManifestReport): ManifestIssue[] =>
  report.issues.filter((issue) => issue.severity === "error");

/**
 * The namespaces a manifest entry may claim. `char.` was added by CHRP-003: the committed
 * `.glb` files are assets like any other. One entry can stand for several `char.*` records,
 * because CHAR-004's generic tier shares a single body (06:193's shared skeletons) —
 * `tools/charpipe/src/validate.ts:192-204`
 * names that asset after the lowest content id sharing it, and the sidecar's `sourceRecords`,
 * not the manifest, is what lists the records.
 */
const ID_PATTERN = /^(vfx|cue|bark|prop|item|char)\.[a-z0-9]+(_[a-z0-9]+)*$/;

function findManifests(root: string): string[] {
  const out: string[] = [];
  const walk = (dir: string): void => {
    for (const entry of readdirSync(dir).sort()) {
      if (entry === "node_modules" || entry.startsWith(".")) continue;
      const full = join(dir, entry);
      if (statSync(full).isDirectory()) walk(full);
      else if (entry === "manifest.json") out.push(relative(root, full).split(sep).join("/"));
    }
  };
  if (existsSync(root) && statSync(root).isDirectory()) walk(root);
  return out;
}

export function validateManifestRoot(root: string): ManifestReport {
  if (!existsSync(root) || !statSync(root).isDirectory()) {
    return {
      root,
      skipped: true,
      skipReason: `${root}/ does not exist yet — no asset manifests to check (owner: ART-001).`,
      manifests: [],
      entryCount: 0,
      issues: [],
    };
  }

  const manifests = findManifests(root);
  const issues: ManifestIssue[] = [];
  const globalIds = new Map<string, string>();
  const globalPaths = new Map<string, string>();
  let entryCount = 0;

  if (manifests.length === 0) {
    issues.push({
      file: root,
      entryId: null,
      severity: "warning",
      message: "no manifest.json files found; every asset ID referenced by content would be unresolvable",
    });
  }

  for (const file of manifests) {
    let parsed: unknown;
    try {
      parsed = JSON.parse(readFileSync(join(root, file), "utf8")) as unknown;
    } catch (error) {
      issues.push({
        file,
        entryId: null,
        severity: "error",
        message: `invalid JSON: ${error instanceof Error ? error.message : String(error)}`,
      });
      continue;
    }

    const body = parsed as { assets?: unknown };
    if (typeof body !== "object" || body === null || !Array.isArray(body.assets)) {
      issues.push({ file, entryId: null, severity: "error", message: 'expected an object with an "assets" array' });
      continue;
    }

    const manifestDir = dirname(join(root, file));
    for (const [index, raw] of body.assets.entries()) {
      entryCount += 1;
      const entry = raw as { id?: unknown; path?: unknown };
      const label = typeof entry?.id === "string" ? entry.id : null;
      if (typeof entry?.id !== "string" || typeof entry?.path !== "string") {
        issues.push({ file, entryId: label, severity: "error", message: `assets[${index}] needs string "id" and "path"` });
        continue;
      }
      if (!ID_PATTERN.test(entry.id)) {
        issues.push({
          file,
          entryId: entry.id,
          severity: "error",
          message: `id "${entry.id}" must be prefixed vfx./cue./bark./prop./item./char. and use snake_case`,
        });
      }
      for (const [map, key, what] of [
        [globalIds, entry.id, "id"],
        [globalPaths, entry.path, "path"],
      ] as const) {
        const first = map.get(key);
        if (first !== undefined) {
          issues.push({ file, entryId: entry.id, severity: "error", message: `duplicate ${what} "${key}" (also in ${first})` });
        } else {
          map.set(key, file);
        }
      }
      if (!existsSync(join(manifestDir, entry.path))) {
        issues.push({ file, entryId: entry.id, severity: "error", message: `path "${entry.path}" does not exist next to ${file}` });
      }
    }
  }

  return { root, skipped: false, skipReason: null, manifests, entryCount, issues };
}

export function formatReport(report: ManifestReport): string {
  if (report.skipped) return `assets:validate SKIPPED (not a pass): ${report.skipReason ?? "no reason given"}`;
  const errors = errorsOf(report);
  const lines = [
    `assets:validate: ${report.manifests.length} manifest(s), ${report.entryCount} entry(s), ${errors.length} error(s), ${report.issues.length - errors.length} warning(s)`,
    ...report.issues.map(
      (issue) =>
        `  ${issue.severity.toUpperCase()} ${issue.file}${issue.entryId ? ` [${issue.entryId}]` : ""}: ${issue.message}`,
    ),
  ];
  if (errors.length === 0) lines.push("  (final manifest schema is owned by ART-001 + CONTENT-001)");
  return lines.join("\n");
}
