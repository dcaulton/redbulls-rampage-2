/**
 * The prop `semanticTag` lists, pinned against the schema that owns them (WRLD-001, D-724).
 *
 * `prop-semantics.ts` restates `packages/content/schemas/prop.schema.json`'s enum as code because a
 * draft-07 enum cannot answer "does this tag block movement?" — the question D-724's cross-field rule
 * asks. That restatement is the part worth testing: a value added to the schema and not to the list
 * would make a prop blockable in data and paint in the runtime, silently.
 *
 * `test/content-physics-contract.test.ts` is the other half — it pins `apps/web`'s third copy of the
 * blockable set, which this file cannot import across the package boundary.
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import {
  BLOCKABLE_PROP_SEMANTIC_TAGS,
  PROP_SEMANTIC_TAGS,
  PROP_SEMANTIC_TAG_SET,
  isBlockableSemanticTag,
} from "./prop-semantics.ts";
import { repoDefaultSchemaDir } from "./schemas.ts";

/** Just the two `prop.schema.json` members this file is about. */
interface PropSchemaShape {
  required: readonly string[];
  properties: {
    kind: { enum: readonly string[] };
    semanticTag: { enum: readonly string[] };
  };
}

const propSchema = JSON.parse(
  readFileSync(join(repoDefaultSchemaDir(), "prop.schema.json"), "utf8"),
) as PropSchemaShape;
const schemaTags = propSchema.properties.semanticTag.enum;

describe("prop-semantics against prop.schema.json", () => {
  it("lists exactly the schema's collider classes, in the schema's order", () => {
    expect([...PROP_SEMANTIC_TAGS]).toEqual([...schemaTags]);
    expect([...PROP_SEMANTIC_TAG_SET].sort()).toEqual([...schemaTags].sort());
  });

  it("keeps `semanticTag` required in the schema, which is what makes the copy safe", () => {
    // If the field ever goes optional (`docs/packets/WRLD-001.md` Notes 2's fallback), this line goes
    // red and the runtime's "untagged is skipped, not guessed" branch has to be re-read.
    expect(propSchema.required).toContain("semanticTag");
  });

  it("splits the enum into blocking and non-blocking with nothing invented or lost", () => {
    const blocking = schemaTags.filter((tag) => isBlockableSemanticTag(tag));
    const nonBlocking = schemaTags.filter((tag) => !isBlockableSemanticTag(tag));

    // Every schema value is classified by the code, so there is no third answer hiding in the enum.
    expect([...blocking].sort()).toEqual([...BLOCKABLE_PROP_SEMANTIC_TAGS].sort());
    expect([...blocking, ...nonBlocking].sort()).toEqual([...schemaTags].sort());
    // D-723's ten, and D-723's three, spelled out so a quiet widening of either set is a decision.
    expect(blocking).toEqual([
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
    ]);
    expect(nonBlocking).toEqual(["decoration", "trigger", "generic"]);
  });

  it("is a different vocabulary from `kind`, so one cannot be read as the other", () => {
    // D-724's whole point: `kind` is the canon gameplay category, `semanticTag` the collider class.
    // The three overlapping strings are coincidence, and the categories the pack actually ships
    // (`stairwell`, `bus_stop`, `notice_board`, `pa_speaker`) have no collider-class name at all —
    // which is why a rule keyed on `kind` could not be written without inventing a mapping table.
    const kindEnum = propSchema.properties.kind.enum;
    expect(schemaTags.filter((tag) => kindEnum.includes(tag))).toEqual(["door", "locker", "generic"]);
    for (const kind of ["stairwell", "bus_stop", "notice_board", "pa_speaker", "storage"]) {
      expect(kindEnum).toContain(kind);
      expect(PROP_SEMANTIC_TAGS).not.toContain(kind);
    }
  });
});

describe("isBlockableSemanticTag", () => {
  it("says yes to the ten tags that stop the player", () => {
    for (const tag of BLOCKABLE_PROP_SEMANTIC_TAGS) {
      expect(isBlockableSemanticTag(tag), tag).toBe(true);
    }
  });

  it("says no to the tags that stay paint", () => {
    // `trigger` is the one worth naming: the physics adapter turns a `trigger` body into a Rapier
    // sensor (`rapier-physics.ts:252`), so treating it as a blocker here would put a collider where a
    // volume you walk through is meant to be.
    for (const tag of ["decoration", "trigger", "generic"]) {
      expect(isBlockableSemanticTag(tag), tag).toBe(false);
    }
  });

  it("says no to anything that is not an admitted tag, without throwing on raw JSON", () => {
    // It is called on `record.semanticTag` straight off a parsed JSON object, so `unknown` in and a
    // boolean out — the schema pass is what reports a missing or misspelt tag.
    for (const value of [undefined, null, "", 7, true, {}, [], "walls", "Wall", " door"]) {
      expect(isBlockableSemanticTag(value), String(value)).toBe(false);
    }
  });
});
