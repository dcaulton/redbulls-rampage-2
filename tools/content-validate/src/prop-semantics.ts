/**
 * Prop `semanticTag` semantics (WRLD-001).
 *
 * `packages/content/schemas/prop.schema.json` owns the enum as data. This is the same thirteen
 * values as code so the pack gate can ask "does this tag block movement?" — a question a
 * draft-07 `enum` cannot answer on its own (D-724's rule is cross-field: blockable implies
 * `bounds` is present).
 *
 * The duplication is deliberate and it is tested in a chain: this package's own
 * `prop-semantics.test.ts` pins these two lists to the schema's enum, and
 * `test/content-physics-contract.test.ts` pins `apps/web`'s third copy of the blockable set
 * (`apps/web/src/world-colliders.ts`) to the same enum. The two never import each other — a root test
 * may not reach into `tools/**` and a tool may import nothing but `@rbr2/shared`, so the schema is the
 * one artefact both are allowed to read, and it is what they meet on. A single shared constant is not
 * available: `eslint.config.js` admits only `@rbr2/shared` to a tool package's imports, and
 * `packages/shared/**` is no-touch here because `RigidBodyDesc.semanticTag` is already a plain
 * `string` with no enum of its own (07 keeps content semantics out of the physics contract). This
 * is the same trade `RapierPhysics` makes when it restates `MockPhysics`' body-limit number.
 */

/** Every value `prop.schema.json` admits for a prop's `semanticTag`, in the schema's order. */
export const PROP_SEMANTIC_TAGS = [
  "wall",
  "floor",
  "stair",
  "rail",
  "door",
  "locker",
  "furniture",
  "glass",
  "sign",
  "equipment",
  "decoration",
  "trigger",
  "generic",
] as const;

export type PropSemanticTag = (typeof PROP_SEMANTIC_TAGS)[number];

/**
 * The tags that block movement — D-723's list, in its order.
 *
 * Everything in {@link PROP_SEMANTIC_TAGS} that is not here never becomes a body: `decoration` is
 * visual only, `trigger` belongs to a future trigger-volume list (the physics adapter turns it into
 * a sensor, not a blocker), and `generic` is the unclassified tag, which the pack gate tolerates
 * and the collider mapping does not block for.
 */
export const BLOCKABLE_PROP_SEMANTIC_TAGS = [
  "wall",
  "floor",
  "stair",
  "rail",
  "door",
  "locker",
  "furniture",
  "glass",
  "sign",
  "equipment",
] as const satisfies readonly PropSemanticTag[];

const BLOCKABLE: ReadonlySet<string> = new Set<string>(BLOCKABLE_PROP_SEMANTIC_TAGS);

/** All thirteen admitted tags as a set, for "is this a tag the schema would accept?" checks. */
export const PROP_SEMANTIC_TAG_SET: ReadonlySet<string> = new Set<string>(PROP_SEMANTIC_TAGS);

/**
 * Does this record's `semanticTag` mean the prop blocks movement?
 *
 * Takes `unknown` because it is called on raw JSON. A missing or unadmitted tag answers `false`
 * here and is reported by the schema pass, which owns required-and-enum; this function is not a
 * second validator, it is the branch the blockable-needs-bounds rule takes.
 */
export function isBlockableSemanticTag(tag: unknown): boolean {
  return typeof tag === "string" && BLOCKABLE.has(tag);
}
