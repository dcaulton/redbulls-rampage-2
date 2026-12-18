import { describe, expect, it } from "vitest";
import {
  HEIGHT_MAX,
  MAX_VARIANTS,
  PIECE_NAMES,
  emptyState,
  heightConsistency,
  prefabReducer,
} from "./state";
import type { AttachmentRow, PrefabState, SlotRow } from "./state";

/**
 * The reducer behind every control (`docs/ws2/04:318-333`, `06:31`). Two rules do most of the work and
 * both are easy to regress: an out-of-window number is clamped *and* announced, and an edit the schema
 * would refuse is refused here rather than shipped to `content:validate` for the designer to discover.
 */

function slotAt(state: PrefabState, index: number): SlotRow {
  const slot = state.slots[index];
  if (slot === undefined) throw new Error(`the starter body has no slot at ${String(index)}`);
  return slot;
}

function attachmentAt(state: PrefabState, index: number): AttachmentRow {
  const row = state.attachments[index];
  if (row === undefined) throw new Error(`the starter body has no attachment at ${String(index)}`);
  return row;
}

/** A catalogue piece the starter body has no slot for, which is what the undeclared-slot rule needs. */
function undeclaredPiece(state: PrefabState): (typeof PIECE_NAMES)[number] {
  const declared = new Set(state.slots.map((slot) => slot.name));
  const piece = PIECE_NAMES.find((name) => !declared.has(name));
  if (piece === undefined) throw new Error("the starter body declares every piece — the fixture stopped being the fixture");
  return piece;
}

/** The row an `add_attachment` just appended. */
function lastAttachment(state: PrefabState): AttachmentRow {
  const row = state.attachments[state.attachments.length - 1];
  if (row === undefined) throw new Error("no attachment was added");
  return row;
}

describe("numbers outside the schema window (04:318-325)", () => {
  it("clamps a proportion to the ceiling and refuses it in the same breath", () => {
    const state = prefabReducer(emptyState("named"), { type: "set_proportion", key: "heightMetres", raw: "9" });
    expect(state.proportions.heightMetres).toBe(HEIGHT_MAX);
    expect(state.notices.some((entry) => entry.pointer === "/proportions/heightMetres")).toBe(true);
  });

  it("leaves a number inside the window alone and says nothing", () => {
    const state = prefabReducer(emptyState("named"), { type: "set_proportion", key: "heightMetres", raw: "1.74" });
    expect(state.proportions.heightMetres).toBe(1.74);
    expect(state.notices).toHaveLength(0);
  });

  it("keeps an optional material number inside [0,1]", () => {
    const over = prefabReducer(emptyState("named"), { type: "set_slot_number", index: 0, field: "roughness", raw: "1.4" });
    expect(slotAt(over, 0).roughness).toBe(1);
    expect(over.notices.some((entry) => entry.pointer === "/slots[0]/roughness")).toBe(true);
  });

  it("deletes an optional number rather than writing the pipeline default into the prefab", () => {
    const start = emptyState("named");
    const typed = prefabReducer(start, { type: "set_slot_number", index: 0, field: "roughness", raw: "0.42" });
    expect(slotAt(typed, 0).roughness).toBe(0.42);
    const cleared = prefabReducer(typed, { type: "clear_slot_number", index: 0, field: "roughness" });
    // char.schema.json:289-299 — absent means "charpipe bakes ENTITY_MATERIAL_STYLE's default".
    expect(Object.hasOwn(slotAt(cleared, 0), "roughness")).toBe(false);
    expect(slotAt(cleared, 0).metalness).toBe(slotAt(start, 0).metalness);
  });
});

describe("edits the schema would refuse (04:326-333)", () => {
  it("refuses a piece whose slot the body does not declare", () => {
    const start = emptyState("named");
    const piece = undeclaredPiece(start);
    const refused = prefabReducer(start, { type: "add_attachment", piece, part: "torso", socket: "back", slot: piece });
    expect(refused.attachments).toHaveLength(start.attachments.length);
    expect(refused.notices.some((entry) => entry.pointer === "/attachments" && entry.detail.includes("not declared"))).toBe(true);
  });

  it("refuses a piece already in the catalogue, because the converter emits one node per piece", () => {
    const start = emptyState("named");
    const existing = attachmentAt(start, 0);
    const refused = prefabReducer(start, { type: "add_attachment", piece: existing.piece, part: existing.part, socket: existing.socket, slot: existing.slot });
    expect(refused.attachments).toHaveLength(start.attachments.length);
    expect(refused.notices.some((entry) => entry.detail.includes("already in the catalogue"))).toBe(true);
  });

  it("refuses to remove a piece an outfit is still wearing", () => {
    const start = emptyState("named");
    const wornIndex = start.attachments.findIndex((row) => (start.outfits ?? []).some((outfit) => outfit.pieces.includes(row.piece)));
    if (wornIndex === -1) throw new Error("the starter body wears nothing — the fixture stopped being the fixture");
    const refused = prefabReducer(start, { type: "remove_attachment", index: wornIndex });
    expect(refused.attachments).toHaveLength(start.attachments.length);
    expect(refused.notices.some((entry) => entry.detail.includes("still wears it"))).toBe(true);
  });

  it("caps the variation menu rather than shipping a prefab over maxVariants", () => {
    const state = prefabReducer(emptyState("generic"), { type: "set_max_variants", raw: String(MAX_VARIANTS + 40) });
    if (state.variation === null) throw new Error("a generic body arrived without a variation menu");
    expect(state.variation.maxVariants).toBe(MAX_VARIANTS);
  });
});

describe("what the tier decides, not the user (04:329-333)", () => {
  it("carries a new piece as catalogue-only on a generic body", () => {
    const generic = emptyState("generic");
    const piece = undeclaredPiece(generic);
    const withSlot = prefabReducer(generic, { type: "add_slot", name: piece });
    const withPiece = prefabReducer(withSlot, { type: "add_attachment", piece, part: "torso", socket: "back", slot: piece });
    // char.schema.json:500-509 refuses `visible: true` anywhere on a generic body, so the tier — not
    // the designer — sets this field, and no control offers it.
    expect(lastAttachment(withPiece).visible).toBe(false);
  });

  it("carries the same piece as worn clothing on a named body", () => {
    const named = emptyState("named");
    const piece = undeclaredPiece(named);
    const withSlot = prefabReducer(named, { type: "add_slot", name: piece });
    const withPiece = prefabReducer(withSlot, { type: "add_attachment", piece, part: "torso", socket: "back", slot: piece });
    expect(lastAttachment(withPiece).visible).toBe(true);
  });
});

describe("the height cross-check the schema cannot express (char.schema.json:240-252)", () => {
  it("passes a height that agrees with the body's own stack", () => {
    const base = emptyState("named");
    const expected = heightConsistency(base.proportions).expected;
    const state = prefabReducer(base, { type: "set_proportion", key: "heightMetres", raw: String(expected) });
    expect(heightConsistency(state.proportions).withinWindow).toBe(true);
  });

  it("flags a height the proportions cannot add up to, without touching the number", () => {
    const base = emptyState("named");
    const expected = heightConsistency(base.proportions).expected;
    const state = prefabReducer(base, { type: "set_proportion", key: "heightMetres", raw: String(expected + 0.5) });
    expect(heightConsistency(state.proportions).withinWindow).toBe(false);
    // It is the proportions that are wrong here, so the designer's number stays and the panel says so.
    expect(state.proportions.heightMetres).toBeCloseTo(expected + 0.5, 2);
  });
});

describe("colour", () => {
  it("stores the hex the schema wants, upper case", () => {
    const state = prefabReducer(emptyState("named"), { type: "set_slot_color", index: 0, color: "#abcdef" });
    expect(slotAt(state, 0).color).toBe("#ABCDEF");
  });
});
