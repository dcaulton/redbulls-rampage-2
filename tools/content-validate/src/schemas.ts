/**
 * Content schema registry (CONTENT-001).
 *
 * Loads `packages/content/schemas/*.schema.json` (07 "Content architecture": "JSON files
 * in the repo, validated against schemas") and exposes them by record kind. The files are
 * data, read off disk, because eslint.config.js admits only `@rbr2/shared` to
 * the tool packages' sources — importing the `@rbr2/content` package here would be a boundary
 * violation, and copying the schema objects into this CLI would put content shapes in two
 * places (packet note 1).
 *
 * Draft-07 via ajv, `allErrors: true` so one bad record reports every field at once, and
 * `strict: true` left on deliberately: a mistyped keyword in a schema file (or a `required`
 * entry no `properties` block defines) must fail the gate here instead of silently
 * weakening a schema.
 *
 * The file stem IS the record kind: `prop.schema.json` has
 * `$id: "rbr2://content/schema/prop"` and covers records whose content ID prefix is
 * `prop.`. That single naming rule is what keeps 05's record kinds, the schema files, and
 * `@rbr2/shared`'s `CONTENT_ID_PREFIXES` from drifting apart.
 */

import { existsSync, readdirSync, readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import Ajv, { type ErrorObject, type ValidateFunction } from "ajv";
import { contentIdPrefixOf } from "@rbr2/shared";

/** Every schema's `$id` is this prefix plus its kind (mirrors `CONTENT_SCHEMA_ID_PREFIX`). */
export const SCHEMA_ID_PREFIX = "rbr2://content/schema/";

/** Schema kind covering `manifest.json`, which is a document rather than a content record. */
export const MANIFEST_SCHEMA_KIND = "manifest";

export interface ContentSchemaSet {
  readonly schemaDir: string;
  /** False when the directory is absent — the caller must then warn, not silently pass. */
  readonly loaded: boolean;
  readonly files: readonly string[];
  /** Kind (schema file stem) → compiled validator. Kinds are content ID prefixes + "manifest". */
  readonly byKind: ReadonlyMap<string, ValidateFunction>;
  /** Schema files that failed to load or compile — the caller turns these into errors. */
  readonly problems: readonly string[];
}

/**
 * Default schema directory. Anchored to this file's location rather than `process.cwd()`
 * for the same reason `cli.ts` anchors its default root: `pnpm content:validate` runs from
 * `tools/content-validate`, so a cwd-relative default would look in `tools/content-validate/`.
 */
export function repoDefaultSchemaDir(): string {
  const repoRoot = resolve(dirname(fileURLToPath(import.meta.url)), "../../..");
  return join(repoRoot, "packages/content/schemas");
}

export function loadContentSchemas(schemaDir: string): ContentSchemaSet {
  const files = existsSync(schemaDir)
    ? readdirSync(schemaDir)
        .filter((file) => file.endsWith(".schema.json"))
        .sort()
    : [];

  const ajv = new Ajv({ allErrors: true, strict: true });
  const byKind = new Map<string, ValidateFunction>();
  const problems: string[] = [];

  for (const file of files) {
    const kind = file.slice(0, -".schema.json".length);
    const expectedId = `${SCHEMA_ID_PREFIX}${kind}`;

    let parsed: unknown;
    try {
      parsed = JSON.parse(readFileSync(join(schemaDir, file), "utf8")) as unknown;
    } catch (error) {
      problems.push(`${file}: invalid JSON: ${error instanceof Error ? error.message : String(error)}`);
      continue;
    }

    const declaredId = (parsed as { $id?: unknown }).$id;
    if (typeof declaredId !== "string" || declaredId !== expectedId) {
      problems.push(`${file}: $id must be "${expectedId}" so the kind is derivable from the file name`);
      continue;
    }

    let validate: ValidateFunction;
    try {
      // `compile` (not `addSchema`) so a strict-mode complaint is thrown here and attributed to
      // the right file — `addSchema` defers compilation, and the error would surface later.
      validate = ajv.compile(parsed as object) as ValidateFunction;
    } catch (error) {
      problems.push(`${file}: schema failed to compile: ${error instanceof Error ? error.message : String(error)}`);
      continue;
    }

    byKind.set(kind, validate);
  }

  return { schemaDir, loaded: files.length > 0, files, byKind, problems };
}

/**
 * `@rbr2/shared` writes prefixes with the trailing dot (`"prop."`); schema kinds are the
 * dotless stems of the schema files. This is the one translation between the two.
 */
export function schemaKindForPrefix(prefix: string): string {
  return prefix.endsWith(".") ? prefix.slice(0, -1) : prefix;
}

/** The schema covering a content record, chosen by its `@rbr2/shared` ID prefix. */
export function schemaForContentId(
  set: ContentSchemaSet,
  id: string,
): { readonly kind: string; readonly validate: ValidateFunction } | null {
  const prefix = contentIdPrefixOf(id);
  if (prefix === null) return null;
  const kind = schemaKindForPrefix(prefix);
  const validate = set.byKind.get(kind);
  return validate === undefined ? null : { kind, validate };
}

export function manifestSchema(set: ContentSchemaSet): ValidateFunction | null {
  return set.byKind.get(MANIFEST_SCHEMA_KIND) ?? null;
}

/**
 * ajv's `/bounds/min` instance path becomes the dotted `bounds.min` this CLI already uses
 * for `fieldPath`, so a schema failure and a semantic failure read the same way.
 */
export function schemaErrorFieldPath(instancePath: string | undefined): string {
  if (instancePath === undefined || instancePath === "") return "";
  return instancePath
    .split("/")
    .filter((segment) => segment !== "")
    .map((segment) => (/^\d+$/.test(segment) ? `[${segment}]` : `.${segment}`))
    .join("")
    .replace(/^\./, "");
}

/** Human-readable, stable-ordered list of ajv failures for one record. */
export function formatSchemaErrors(errors: ErrorObject[] | null | undefined): string[] {
  return (errors ?? []).map((error) => {
    const at = schemaErrorFieldPath(error.instancePath);
    // ajv reports a `required` failure against the containing object and names the missing
    // field in `params`, so the useful path is parent + child: `connections[0].toZoneId`.
    const missing = (error.params as { missingProperty?: unknown } | undefined)?.missingProperty;
    const field = typeof missing !== "string" ? at : at === "" ? missing : `${at}.${missing}`;
    const expected = error.message ?? "schema violation";
    return field === "" ? expected : `${field}: ${expected}`;
  });
}
