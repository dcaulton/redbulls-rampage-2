/**
 * `RenderEntity.visualState` — ARCH-003, the field CHAR-002, CHAR-004 and
 * RNDR-002 each separately filed as XWR-1: the one place a character's
 * presentation (morph influences, worn pieces, per-slot tint, generic variant)
 * travels from game code to the renderer without either side reaching into the
 * other's objects.
 *
 * Two things have to hold here, and the first is what makes the change safe to
 * land over shipped callers:
 *   - **Additive.** A `RenderEntity` without `visualState` — every literal the
 *     repo already builds in `apps/web`, `render-three` and `testing` — keeps
 *     compiling, keeps the same key set, and keeps the same JSON.
 *   - **Exact.** The three vocabularies are the lists
 *     `docs/ws2/05_parameter_schema.md` and `char.schema.json` declare, in their
 *     order, because charpipe bakes morph targets positionally and names the glTF
 *     materials after the slot list.
 *
 * The vocabularies are transcribed, not read from the schema: `@rbr2/shared`
 * imports nothing (07 "Dependency rule"), so the schema enum and these tuples are
 * deliberately two lists kept honest by charpipe's tests rather than by a
 * cross-package import. This file is the TypeScript-side half of that pin.
 */
import { describe, expect, it } from "vitest";
import {
  CHARACTER_ATTACHMENT_PIECES,
  CHARACTER_MORPH_TARGETS,
  CHARACTER_SLOT_NAMES,
  clampMorphInfluence,
  IDENTITY_TRANSFORM,
  isCharacterSlotName,
  type CharacterSlotName,
  type CharacterVisualState,
  type RenderEntity,
} from "./index";

// Compile-time assertions, checked by `tsc --noEmit` and never at runtime — which
// is the point: the shapes below must be constructible with no casts, and the
// three after them must stay impossible.
const bareEntity: RenderEntity = {
  entityId: "entity.npc_roger_a",
  primitive: { kind: "capsule", radius: 0.35, height: 1.7 },
  transform: IDENTITY_TRANSFORM,
  color: 0xe64100,
  debugLabel: "Roger",
};

/** All nine slots at once — the shape a full recolour has to accept untouched. */
const nineSlotTint: Required<CharacterVisualState>["slots"] = {
  skin: 0x8c5a33,
  hair: 0x151515,
  eye: 0x202020,
  jersey: 0xe64100,
  jumpsuit: 0xe64100,
  cap: 0x151515,
  shoe: 0x202020,
  apron: 0xf2f0ea,
  backpack: 0x2c4a7a,
};

const fullVisualState: CharacterVisualState = {
  morphs: { squash: 0.4, stretch: 0, blink: 1, mouth_open: 0.25 },
  attachments: ["cap", "backpack"],
  slots: nineSlotTint,
  variantIndex: 3,
};

const dressedEntity: RenderEntity = {
  entityId: "entity.npc_roger_a",
  primitive: { kind: "mesh", meshId: "char.roger" },
  transform: IDENTITY_TRANSFORM,
  color: 0xe64100,
  visualState: fullVisualState,
};

// Rule 2 of the contract: the field is ignored on a non-mesh primitive, never an
// error, so a placeholder capsule carrying look state still renders. The type
// therefore must not couple `visualState` to a primitive kind.
const placeholderWithLook: RenderEntity = {
  entityId: "entity.npc_roger_placeholder",
  primitive: { kind: "capsule", radius: 0.35, height: 1.7 },
  transform: IDENTITY_TRANSFORM,
  visualState: { attachments: [] },
};

// @ts-expect-error "cape" is not one of the nine closed material slots (char.schema.json `prefabSlotName`).
const capeSlot: CharacterSlotName = "cape";
// @ts-expect-error a fifth morph target is a converter and renderer change (07 Q5), not a key to invent.
const fifthMorph: CharacterVisualState = { morphs: { chin_up: 1 } };
// @ts-expect-error `attachments` names wearable pieces, not material slots — nothing wears a shoe.
const shoeAsPiece: CharacterVisualState = { attachments: ["shoe"] };

describe("CHARACTER_SLOT_NAMES", () => {
  it("is the nine-slot vocabulary in the schema's order", () => {
    // docs/ws2/05_parameter_schema.md "Closed vocabularies" and char.schema.json's
    // `prefabSlotName` enum. Order is load-bearing — it is the order charpipe
    // emits materials in — so it is asserted as a sequence, not as a set.
    expect([...CHARACTER_SLOT_NAMES]).toEqual([
      "skin",
      "hair",
      "eye",
      "jersey",
      "jumpsuit",
      "cap",
      "shoe",
      "apron",
      "backpack",
    ]);
  });

  it("keeps `skin` and carries no duplicates", () => {
    // 05:15 — `slots` "must contain skin": the body under the wardrobe always has
    // a slot to tint, so a consumer may rely on the name existing.
    expect(CHARACTER_SLOT_NAMES).toContain("skin");
    expect(new Set(CHARACTER_SLOT_NAMES).size).toBe(CHARACTER_SLOT_NAMES.length);
  });
});

describe("CHARACTER_ATTACHMENT_PIECES", () => {
  it("is the four wearable pieces in the schema's order", () => {
    expect([...CHARACTER_ATTACHMENT_PIECES]).toEqual(["cap", "hair", "apron", "backpack"]);
  });

  it("names only pieces that also have a material slot", () => {
    // char.schema.json's `prefabAttachment.slot` $refs `prefabSlotName`: a worn
    // piece draws its colour from a slot of the same name. A piece outside the
    // slot list would be geometry nothing can tint.
    for (const piece of CHARACTER_ATTACHMENT_PIECES) {
      expect(isCharacterSlotName(piece)).toBe(true);
    }
  });
});

describe("CHARACTER_MORPH_TARGETS", () => {
  it("is exactly the four targets, in the order the converter bakes them", () => {
    // 06:375-400 budgets both quality tiers around four targets, and charpipe
    // writes influences by target index — so a reorder is a re-bake, not a rename.
    expect([...CHARACTER_MORPH_TARGETS]).toEqual(["squash", "stretch", "blink", "mouth_open"]);
  });
});

describe("isCharacterSlotName", () => {
  it("accepts every name the vocabulary declares", () => {
    for (const name of CHARACTER_SLOT_NAMES) expect(isCharacterSlotName(name)).toBe(true);
  });

  it("rejects near-misses instead of coercing them", () => {
    for (const value of ["cape", "", "SKIN", "skin ", " skin", "jersey_", "back pack"]) {
      expect(isCharacterSlotName(value)).toBe(false);
    }
  });

  it("narrows an untrusted string to a slot key", () => {
    // The predicate exists so a caller that read names out of JSON can index a
    // `Record<CharacterSlotName, …>` without a cast.
    const trusted: CharacterSlotName[] = ["skin", "cape", "apron"].filter(isCharacterSlotName);
    expect(trusted).toEqual(["skin", "apron"]);
  });
});

describe("clampMorphInfluence", () => {
  it("folds out-of-range influences into the closed interval", () => {
    expect(clampMorphInfluence(-1)).toBe(0);
    expect(clampMorphInfluence(2)).toBe(1);
    expect(clampMorphInfluence(-Infinity)).toBe(0);
    expect(clampMorphInfluence(Infinity)).toBe(1);
  });

  it("folds NaN to 0 instead of poisoning a morph buffer", () => {
    // NaN is the one value clamping alone cannot handle: Math.min/max would
    // propagate it, and a NaN morph influence never leaves the mesh.
    expect(clampMorphInfluence(NaN)).toBe(0);
  });

  it("leaves in-range values alone, boundaries included", () => {
    for (const value of [0, 0.001, 0.5, 0.999, 1]) {
      expect(clampMorphInfluence(value)).toBe(value);
      expect(clampMorphInfluence(clampMorphInfluence(value))).toBe(value);
    }
  });
});

describe("RenderEntity.visualState", () => {
  it("adds nothing to an entity that does not use it", () => {
    // The regression that matters: every caller predating this packet builds
    // literals like `bareEntity`, so the key must be absent rather than present
    // and undefined — that is what keeps a debug-overlay key dump and a save
    // round-trip looking exactly as they did before.
    expect(bareEntity.visualState).toBeUndefined();
    expect("visualState" in bareEntity).toBe(false);
    expect(Object.keys(bareEntity).sort()).toEqual([
      "color",
      "debugLabel",
      "entityId",
      "primitive",
      "transform",
    ]);
    expect(JSON.parse(JSON.stringify(bareEntity))).toEqual(bareEntity);
  });

  it("carries a fully specified state through JSON unchanged", () => {
    // RenderEntity crosses the adapter boundary as plain data (07:192-197:
    // descriptors, not Three.js classes), so the new field must survive the
    // structured clone a save or a debug overlay performs.
    expect(JSON.parse(JSON.stringify(dressedEntity))).toEqual(dressedEntity);
    expect(dressedEntity.visualState).toBe(fullVisualState);
  });

  it("keeps `attachments: []` distinct from omitting attachments", () => {
    // Rule 4: `attachments` replaces the visible set. `[]` is the legal "wears
    // nothing"; omission means "keep the binder's defaultVisible". Collapsing the
    // two would strip a character's cap the first time an empty outfit came
    // through (02:66 keeps the apron kitchen-only, so empty sets are normal).
    const wearsNothing: CharacterVisualState = { attachments: [] };
    const unspecified: CharacterVisualState = {};
    expect(wearsNothing.attachments).toEqual([]);
    expect(unspecified.attachments).toBeUndefined();
  });

  it("takes all nine slot colours without a cast", () => {
    expect(Object.keys(nineSlotTint)).toHaveLength(CHARACTER_SLOT_NAMES.length);
  });

  it("stays legal on a placeholder capsule", () => {
    // Rule 2: sendable to any primitive, meaningful only to `kind: "mesh"`. Both
    // facts are compile-time ones; the assertion only pins that both entities
    // exist as written.
    expect(placeholderWithLook.primitive.kind).toBe("capsule");
    expect(placeholderWithLook.visualState).toEqual({ attachments: [] });
  });

  it("keeps rejecting names the schema never declared", () => {
    // These values exist only so the three `@ts-expect-error` pins above stay
    // pinned: TypeScript accepting any of them is the failure this line reports.
    expect([capeSlot, fifthMorph, shoeAsPiece]).toHaveLength(3);
  });
});


