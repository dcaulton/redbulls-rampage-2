/**
 * The `semanticTag` vocabulary contract between content and physics (WRLD-001, D-723, D-724).
 *
 * The list of collider classes exists three times on purpose:
 *
 *   - `packages/content/schemas/prop.schema.json`  — what a record is allowed to say
 *   - `tools/content-validate/src/prop-semantics.ts` — what the cross-field gate treats as blocking
 *   - `apps/web/src/world-colliders.ts`            — what actually gets a collider built for it
 *
 * It cannot exist once. `packages/content` is deliberately behaviour-free — 03 D-005 keeps content
 * data-only so `tools/content-validate` can run without bundling Three into a CLI — so neither the
 * enum nor a shared predicate can live beside the data. The three copies are therefore pinned in a
 * chain rather than a triangle: `tools/content-validate/src/prop-semantics.test.ts` pins the gate's
 * copy to the schema, and this file pins the runtime's copy to the same schema. Both read the schema
 * as data, because that is the only route available — a root test may import neither `tools/**`
 * internals nor `@rbr2/content-validate` (`eslint.config.js:196-247`), which is why the lists here
 * are derived from the enum instead of imported from the tool that also restates it. Two equal sets
 * transitively mean three, and this file is the half that decides whether a prop stops the player.
 *
 * What a mismatch would cost, concretely: a tag in the schema but not in the web list is a wall that
 * validates green and ships as paint — the exact mistake D-724 was written about, and the one nobody
 * would notice until a player walked through a corridor wall.
 *
 * This lives under `test/` rather than beside either module because it is the only place allowed to
 * import across the boundary. `apps/web`'s eslint `boundaries/elements` config classifies every other
 * file in the app by layer and forbids reaching sideways into `tools/` — the reason
 * `apps/web/src/world-colliders.ts` header says the lists are "duplicated, not imported".
 */
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { BLOCKABLE_SEMANTIC_TAGS as WEB_BLOCKABLE } from "../apps/web/src/world-colliders.ts";

const SCHEMA_PATH = fileURLToPath(new URL("../packages/content/schemas/prop.schema.json", import.meta.url));
const propSchema = JSON.parse(readFileSync(SCHEMA_PATH, "utf8")) as {
  required: readonly string[];
  properties: { semanticTag: { enum: readonly string[] } };
};
const SCHEMA_TAGS = propSchema.properties.semanticTag.enum;

/** The classes D-723 settles as never-blocking: paint, sensor, and unclassified. */
const NEVER_BLOCKING = ["decoration", "trigger", "generic"];

/**
 * The schema's blockers, derived rather than imported: the content gate's own copy of this list is
 * pinned to the enum by `tools/content-validate/src/prop-semantics.test.ts:62`, which spells the ten
 * out. Deriving it here is what keeps this file the two-point pin a root test is allowed to be.
 */
const SCHEMA_BLOCKABLE = SCHEMA_TAGS.filter((tag) => !NEVER_BLOCKING.includes(tag));

describe("the three copies of the collider-class list agree", () => {
  it("asks `apps/web` for exactly the classes the schema admits as blockers", () => {
    // The cheap check first, because it is the one that names the symptom: a tag the web mapping does
    // not know is a prop that gets no collider. Object.freeze means a caller cannot push onto it.
    expect(WEB_BLOCKABLE).toHaveLength(SCHEMA_BLOCKABLE.length);
    expect([...WEB_BLOCKABLE].sort()).toEqual([...SCHEMA_BLOCKABLE].sort());
  });

  it("has every blocking tag in the schema's enum, so a blocker can never be illegal content", () => {
    // Read as a one-way containment on purpose: every blocker is an admitted tag, and this stays true
    // for a non-blocking tag the schema adds later for some other system. That asymmetry is the whole
    // design — `test/prop-collider-physics.test.ts` shows what a tag outside the list means to the
    // runtime, and this is what would make it a data error instead.
    const schemaSet = new Set(SCHEMA_TAGS);
    for (const tag of WEB_BLOCKABLE) {
      expect(schemaSet.has(tag), `"${tag}" is in the web list but not the schema enum`).toBe(true);
      expect(
        SCHEMA_TAGS.filter((candidate) => candidate === tag),
        `"${tag}" appears in the enum more than once`,
      ).toHaveLength(1);
    }
  });

  it("keeps the tag the content gate calls blocking exactly the tag the runtime builds a body for", () => {
    // This is the pair that matters: `validate.ts` errors when one of these arrives without bounds, and
    // `collidersFromPropRecords` throws when one does. The gate's half of that agreement is the list
    // `prop-semantics.test.ts:62` pins to the enum; the loop is the runtime's half. They can only
    // disagree by one of the two pins going red — which is the whole point of pinning a chain.
    for (const tag of SCHEMA_TAGS) {
      const gateSaysBlocking = SCHEMA_BLOCKABLE.includes(tag);
      const runtimeSaysBlocking = (WEB_BLOCKABLE as readonly string[]).includes(tag);
      expect(runtimeSaysBlocking, `"${tag}": gate says ${String(gateSaysBlocking)}`).toBe(gateSaysBlocking);
    }
  });

  it("still leaves exactly the three never-blocking classes outside both lists", () => {
    // If a fourth value ends up here, the schema gained a class and nobody decided what it does: the
    // runtime would skip it silently. That is a decision to make, not a default to fall into.
    const unlisted = SCHEMA_TAGS.filter((tag) => !(WEB_BLOCKABLE as readonly string[]).includes(tag));
    expect(unlisted.sort()).toEqual([...NEVER_BLOCKING].sort());
  });

  it("keeps `semanticTag` required, which is what makes a missing tag impossible here", () => {
    // The runtime treats an untagged record as "skipped, not guessed". That branch is only dead code
    // while the schema keeps the field required — flip this line and it becomes live, and the fallback
    // recorded in `docs/packets/WRLD-001.md` Notes 2 is the thing to revisit.
    expect(propSchema.required).toContain("semanticTag");
  });
});
