/**
 * Runtime schema validation for the designer (DSGN-001).
 *
 * The schema is not imported and not copied. `packages/content/schemas/char.schema.json` arrives
 * over the read-only `/__rbr2__/char.schema.json` route (`vite.config.ts`) and is compiled here at
 * startup, so the designer validates against the same bytes `pnpm content:validate` and
 * `tools/charpipe` use — a copied schema is a second source of truth, which is exactly what CCR-1
 * exists to prevent.
 *
 * What gets validated is the prefab, not the record: the designer owns `prefab` and must not be
 * able to break `id`/`displayName`/`tags` (06_designer_converter: the designer edits a prefab, it
 * does not author characters). So the compiled validator is the `#/definitions/prefab` sub-schema,
 * lifted to the root. Sibling keywords of `$ref` are ignored in draft-07, which is what makes the
 * lift safe: the definitions come along, the record-level `required` list does not.
 *
 * ajv options mirror `tools/content-validate/src/schemas.ts` — `allErrors: true` so a half-typed
 * form reports every problem at once rather than one per keystroke — with `strict: false`
 * deliberately different: this app consumes a schema it does not own, and a stricter mode would
 * let a schema author's legitimate keyword crash the designer at boot. The repo gate is where
 * schema hygiene is enforced.
 */

import Ajv, { type ErrorObject, type ValidateFunction } from "ajv";

/** One schema failure, already located by JSON pointer so the UI can attach it to a control. */
export interface SchemaIssue {
  /** JSON pointer into the prefab, e.g. `/slots/2/color`. `""` is the prefab itself. */
  readonly pointer: string;
  /** ajv's own wording, e.g. "must match pattern \"^#[0-9a-fA-F]{6}$\"". */
  readonly message: string;
  /** The keyword that failed, e.g. `pattern` — the UI groups by it to avoid ten lines per field. */
  readonly keyword: string;
}

export interface SchemaCheck {
  readonly ok: boolean;
  readonly issues: readonly SchemaIssue[];
  /** Set when the schema could not be compiled at all — a boot problem, not a data problem. */
  readonly fatal?: string;
}

export interface PrefabValidator {
  readonly check: (prefab: unknown) => SchemaCheck;
  /** The `definitions.prefab.proportions.properties` keys, for the drift check against shared. */
  readonly proportionKeys: readonly string[];
}

/** Lift `#/definitions/prefab` to the root so a bare prefab can be validated on its own. */
function prefabSubSchema(schema: Record<string, unknown>): Record<string, unknown> {
  return {
    $schema: schema["$schema"],
    definitions: schema["definitions"],
    $ref: "#/definitions/prefab",
  };
}

/**
 * Compile the fetched `char.schema.json` into a prefab validator.
 *
 * Never throws: a schema that will not compile comes back as a validator whose every `check` is a
 * fatal, because the designer must still open and show the form (with a loud banner) rather than
 * white-screen on a repo-wide content problem it did not cause.
 */
export function compileCharSchema(rawSchema: unknown): PrefabValidator {
  let validate: ValidateFunction | null = null;
  let fatal: string | undefined;
  try {
    if (typeof rawSchema !== "object" || rawSchema === null) throw new Error("schema is not an object");
    const ajv = new Ajv({ allErrors: true, strict: false });
    validate = ajv.compile(prefabSubSchema(rawSchema as Record<string, unknown>)) as ValidateFunction;
  } catch (error) {
    fatal = error instanceof Error ? error.message : String(error);
  }

  return {
    check(prefab: unknown): SchemaCheck {
      if (validate === null) return { ok: false, issues: [], fatal: `char.schema.json did not compile: ${fatal ?? "unknown"}` };
      const valid = validate(prefab) as boolean;
      return { ok: valid, issues: valid ? [] : issuesOf(validate.errors) };
    },
    proportionKeys: proportionKeysOf(rawSchema),
  };
}

/** ajv instance paths are already JSON pointers, which is the key `ClampNotice` uses too. */
function issuesOf(errors: ErrorObject[] | null | undefined): SchemaIssue[] {
  return (errors ?? []).map((error) => ({
    pointer: error.instancePath,
    message: error.message ?? "schema violation",
    keyword: error.keyword,
  }));
}

/**
 * The proportions block's property names, read out of the schema.
 *
 * `schema.test.ts` asserts these are exactly `@rbr2/shared`'s `PROPORTION_KEYS`. That assertion is
 * the whole reason this function exists: the reducer iterates the shared list, so if a fifth metre
 * is added to the schema and not to shared, the designer would silently drop it from the form.
 */
function proportionKeysOf(rawSchema: unknown): string[] {
  const schema = rawSchema as { definitions?: { prefab?: { properties?: { proportions?: { properties?: Record<string, unknown> } } } } };
  const props = schema?.definitions?.prefab?.properties?.proportions?.properties;
  return props === undefined ? [] : Object.keys(props).sort();
}
