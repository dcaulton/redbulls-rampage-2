/**
 * `PrefabState` and the one reducer behind every control (DSGN-001).
 *
 * This module is the whole editable model of the character designer, and it is deliberately pure:
 * no DOM, no fetch, no `ajv`. `docs/ws2/06_designer_converter.md:31` asks for exactly this — "one
 * pure `PrefabState` reducer behind all controls, so unit tests never need the DOM" — and it is what
 * lets the four control groups be thin projections in `forms.ts` instead of four copies of the same
 * rules.
 *
 * Four rules the rest of the app inherits from here:
 *
 * 1. **Nothing is dropped quietly.** A control cannot store a value the pipeline would reject, and
 *    a value it had to clamp leaves a `ClampNotice` on its JSON pointer so the UI can say what it
 *    did (packet acceptance: "clamping explains every rejected value instead of dropping it"). The
 *    notices are *not* validation — `schema.ts` owns that — they are the record of a refused edit.
 * 2. **Closed vocabularies come from `@rbr2/shared`.** `packages/shared/src/renderer.ts:50-83`
 *    declares itself "the canonical home for these names" and names the designer as a consumer, so
 *    the nine slot names, four pieces and four morph targets are imported, never restated. The two
 *    vocabularies `@rbr2/shared` does not carry — `part` and `socket` — are restated here and pinned
 *    against the schema by `schema.test.ts`.
 * 3. **`null` means "the key is absent".** `char.schema.json` forbids `variation` on a named prefab
 *    and forbids `outfits` on a generic one, so the state cannot hold an empty array where a missing
 *    key is required. `io.ts:prefabToJson` is the only thing that turns `null` back into "no key".
 * 4. **A refused edit is not a warning.** Every guard below (skin is not removable, an outfit in use
 *    cannot be deleted, `skin` never varies) exists because the schema or `charpipe` would reject the
 *    result later; refusing here, with the reason, is cheaper than a red gate there.
 */

import {
  CHARACTER_ATTACHMENT_PIECES,
  CHARACTER_MORPH_TARGETS,
  CHARACTER_SLOT_NAMES,
  clampMorphInfluence,
  type CharacterAttachmentPiece,
  type CharacterMorphTarget,
  type CharacterSlotName,
} from "@rbr2/shared";

// ---------------------------------------------------------------------------
// Vocabularies
// ---------------------------------------------------------------------------

/** The closed material-slot vocabulary, imported from its canonical home (`@rbr2/shared`). */
export const SLOT_NAMES = CHARACTER_SLOT_NAMES;
/** The four pieces canon puts on a character. */
export const PIECE_NAMES = CHARACTER_ATTACHMENT_PIECES;
/** The four morph targets, in the order the converter bakes them. */
export const MORPH_TARGETS = CHARACTER_MORPH_TARGETS;

/** The rigid node a piece hangs from — `char.schema.json` `prefabAttachment.part`. */
export const ATTACH_PARTS = ["head", "torso"] as const;
/** Where on that node a piece sits — `char.schema.json` `prefabAttachment.socket`. */
export const ATTACH_SOCKETS = ["top", "back", "front"] as const;
/** The two contexts 02:60-68 and 03:32 name — `char.schema.json` `prefabOutfit.wornWhen`. */
export const WORN_WHEN = ["default", "kitchen"] as const;

export type AttachPart = (typeof ATTACH_PARTS)[number];
export type AttachSocket = (typeof ATTACH_SOCKETS)[number];
export type WornWhen = (typeof WORN_WHEN)[number];
export type Tier = "named" | "generic";

/** `char.schema.json` pins both of these to a single value; they are constants, not menus. */
export const PREFAB_VERSION = 1;
export const RIG_NAME = "biped_v1";

/**
 * Schema ceilings the controls enforce before `ajv` does, so the designer refuses at the control.
 * `MAX_ATTACHMENTS` is `char.schema.json:455`; `MAX_VARIANTS` and the two range windows are
 * `prefabVariation` (char.schema.json:373-412).
 */
export const MAX_ATTACHMENTS = 12;
export const MAX_VARIANTS = 16;
export const HEIGHT_SCALE_WINDOW: readonly [number, number] = [0.85, 1.15];
export const GIRTH_WINDOW: readonly [number, number] = [0, 0.15];

/** The fourteen body measurements, in the key order `char.schema.json` and `io.ts` both emit. */
export const PROPORTION_KEYS = [
  "heightMetres",
  "shoulderWidthMetres",
  "hipWidthMetres",
  "torsoHeightMetres",
  "torsoDepthMetres",
  "headRadiusMetres",
  "armUpperMetres",
  "armLowerMetres",
  "armRadiusMetres",
  "legUpperMetres",
  "legLowerMetres",
  "legRadiusMetres",
  "footLengthMetres",
  "bellyMetres",
] as const;

export type ProportionKey = (typeof PROPORTION_KEYS)[number];

/** charpipe refuses any primitive dimension at or below this (`builder.ts:122`). */
export const MIN_PROPORTION = 0.01;
/** charpipe's hard body-height window (`builder.ts:120` `HEIGHT_RANGE`). */
export const HEIGHT_MIN = 0.6;
export const HEIGHT_MAX = 2.4;

const RADIUS_KEYS: readonly ProportionKey[] = ["armRadiusMetres", "legRadiusMetres"];
const WIDTH_KEYS: readonly ProportionKey[] = ["shoulderWidthMetres", "hipWidthMetres"];

/**
 * The ceiling for one measurement — **a UI affordance, not canon**.
 *
 * `char.schema.json` says only `exclusiveMinimum: 0` (or `minimum: 0` for `bellyMetres`), and a
 * range input needs a maximum; inventing fourteen of them would be inventing content. So every
 * ceiling is the smallest number already decided elsewhere: `heightMetres` takes charpipe's hard
 * window (`HEIGHT_RANGE`), `bellyMetres` takes the generic menu's own girth ceiling
 * (`docs/ws2/05_parameter_schema.md:384` — 0.15 m), widths and radii get 0.6 m, and every other
 * length gets 1.2 m as "no limb is longer than the torso stack it hangs from". The floor is
 * charpipe's `MIN_DIMENSION_METRES`, and 0 for `bellyMetres`, which `char.schema.json` allows as a
 * flat constitution.
 *
 * The numeric box beside each slider is **not** limited to this window — the reducer clamps it and
 * `ajv` then judges the result, so an out-of-range number is refused with a reason rather than
 * silently accepted. `schema.test.ts` asserts these keys match the schema's property list exactly,
 * so the table cannot drift from the schema in either direction.
 */
export function proportionMax(key: ProportionKey): number {
  if (key === "heightMetres") return HEIGHT_MAX;
  if (key === "bellyMetres") return 0.15;
  if (WIDTH_KEYS.includes(key) || RADIUS_KEYS.includes(key)) return 0.6;
  return 1.2;
}

export interface ProportionControl {
  readonly key: ProportionKey;
  readonly label: string;
  readonly min: number;
  readonly max: number;
  readonly step: number;
}

export const PROPORTION_CONTROLS: readonly ProportionControl[] = PROPORTION_KEYS.map((key) => ({
  key,
  label: key.replace(/Metres$/, "").replace(/^([a-z])/, (_, first: string) => first.toUpperCase()),
  min: key === "bellyMetres" ? 0 : MIN_PROPORTION,
  max: proportionMax(key),
  step: 0.005,
}));

/**
 * `docs/ws2/05_parameter_schema.md:27-29`, and the window charpipe enforces at
 * `tools/charpipe/src/builder.ts:121` (`HEIGHT_CONSISTENCY_WINDOW = 0.1`): `heightMetres` must sit
 * inside `legUpper + legLower + torsoHeight + 2 * headRadius` ±10%. `torsoDepthMetres` is front-back
 * only and takes no part in the sum.
 */
export const HEIGHT_CONSISTENCY_WINDOW = 0.1;

/**
 * Three of the four keys of the ±10% sum — `headRadiusMetres` counts twice, so `heightConsistency`
 * adds it once more itself. Named here so the readout and its test share one list.
 */
export const HEIGHT_SUM_KEYS: readonly ProportionKey[] = [
  "legUpperMetres",
  "legLowerMetres",
  "torsoHeightMetres",
  "headRadiusMetres",
];


// ---------------------------------------------------------------------------
// State
// ---------------------------------------------------------------------------

export interface SlotRow {
  readonly name: CharacterSlotName;
  readonly color: string;
  readonly roughness?: number;
  readonly metalness?: number;
}

export interface AttachmentRow {
  readonly piece: CharacterAttachmentPiece;
  readonly part: AttachPart;
  readonly socket: AttachSocket;
  readonly slot: CharacterSlotName;
  readonly visible: boolean;
}

export interface OutfitRow {
  readonly name: string;
  readonly wornWhen: WornWhen;
  readonly pieces: readonly CharacterAttachmentPiece[];
}

export interface VariationMenu {
  readonly heightScaleRange: readonly [number, number];
  readonly girthRange: readonly [number, number];
  /** Slots a variant may recolour. `skin` is absent from that vocabulary on purpose. */
  readonly varySlots: readonly CharacterSlotName[];
  readonly attachSets: readonly (readonly CharacterAttachmentPiece[])[];
  readonly maxVariants: number;
}

export type MorphWeights = Readonly<Record<CharacterMorphTarget, number>>;

/** Why a control's edit was refused or moved. Never validation — `schema.ts` owns that. */
export interface ClampNotice {
  /** JSON pointer into the prefab, in `ajv`'s shape: `/proportions/armUpperMetres`. */
  readonly pointer: string;
  readonly detail: string;
}

/**
 * The editable body. Every control group in the app is a projection of one field of this object,
 * which is why the reducer is the only place a rule can live.
 */
export interface PrefabState {
  readonly version: 1;
  readonly tier: Tier;
  readonly rig: "biped_v1";
  readonly proportions: Readonly<Record<ProportionKey, number>>;
  readonly slots: readonly SlotRow[];
  /** `null` renders as "no `morphs` key" — the generic tier inherits the shared body's zeros. */
  readonly morphs: MorphWeights | null;
  readonly attachments: readonly AttachmentRow[];
  /** `null` renders as "no `outfits` key" — forbidden on the generic tier. */
  readonly outfits: readonly OutfitRow[] | null;
  /** `null` renders as "no `variation` key" — forbidden on the named tier. */
  readonly variation: VariationMenu | null;
  /**
   * Prefab keys the designer does not model, kept verbatim.
   *
   * `char.schema.json` closes the prefab with `additionalProperties: false`, so a key here is
   * already a schema failure — but the designer must not *delete* what it cannot edit: load-then-save
   * has to come back lossless, and the schema check then says in red why the file will not convert.
   * Every reducer carries it along untouched in its `...state` spread.
   */
  readonly extras: Readonly<Record<string, unknown>>;
  readonly notices: readonly ClampNotice[];
}


// ---------------------------------------------------------------------------
// Construction
// ---------------------------------------------------------------------------

const ZEROED_MORPHS: MorphWeights = { squash: 0, stretch: 0, blink: 0, mouth_open: 0 };

/** The variation defaults, copied from `docs/ws2/05_parameter_schema.md:47-54`. */
export function defaultVariation(): VariationMenu {
  return {
    heightScaleRange: [0.85, 1.15],
    girthRange: [0, 0.15],
    varySlots: ["jersey", "jumpsuit", "shoe"],
    attachSets: [["hair"], ["cap"], ["cap", "backpack"]],
    maxVariants: 6,
  };
}

/**
 * A body nobody has designed yet — legal for the tier it opens on, so "New" never drops the designer
 * into a screen full of schema errors. The proportions and palette are Roger's shipped numbers
 * (`packages/content/json/characters/roger.json`), because a starting body should be one that
 * already converts; the packet's own presets (`presets/*.json`) are the richer starting points.
 */
export function emptyState(tier: Tier = "named"): PrefabState {
  return {
    version: PREFAB_VERSION,
    tier,
    rig: RIG_NAME,
    proportions: {
      heightMetres: 1.7,
      shoulderWidthMetres: 0.44,
      hipWidthMetres: 0.34,
      torsoHeightMetres: 0.56,
      torsoDepthMetres: 0.26,
      headRadiusMetres: 0.21,
      armUpperMetres: 0.34,
      armLowerMetres: 0.3,
      armRadiusMetres: 0.07,
      legUpperMetres: 0.42,
      legLowerMetres: 0.3,
      legRadiusMetres: 0.07,
      footLengthMetres: 0.24,
      bellyMetres: 0,
    },
    slots: [
      { name: "skin", color: "#9C6B45" },
      { name: "hair", color: "#4F4F4F" },
      { name: "jersey", color: "#E64100" },
      { name: "cap", color: "#151515" },
      { name: "shoe", color: "#202020" },
    ],
    morphs: tier === "named" ? { ...ZEROED_MORPHS } : null,
    attachments: [{ piece: "cap", part: "head", socket: "top", slot: "cap", visible: tier === "named" }],
    outfits: tier === "named" ? [{ name: "default_school", wornWhen: "default", pieces: ["cap"] }] : null,
    variation: tier === "generic" ? defaultVariation() : null,
    extras: {},
    notices: [],
  };
}

// ---------------------------------------------------------------------------
// Clamping
// ---------------------------------------------------------------------------

/** A control value before the reducer decides what to do with it. */
export type RawValue = string | number;

function toNumber(raw: RawValue): number | null {
  if (typeof raw === "number") return Number.isFinite(raw) ? raw : null;
  const trimmed = raw.trim();
  if (trimmed === "") return null;
  const value = Number(trimmed);
  return Number.isFinite(value) ? value : null;
}

export interface Clamped {
  readonly value: number;
  /** What was refused, or `null` when the raw value went through untouched. */
  readonly refusal: string | null;
}

/**
 * Clamp into `[min, max]` and *say* what moved — the packet's "clamping explains every rejected
 * value instead of dropping it". `exclusiveMin` is how `char.schema.json` writes "&gt; 0": that floor
 * is not representable on a slider, so the reducer holds the line at the floor and reports it in
 * exactly those words.
 */
export function clampNumber(
  raw: RawValue,
  options: { readonly min: number; readonly max: number; readonly exclusiveMin?: boolean },
): Clamped {
  const { min, max, exclusiveMin = false } = options;
  const parsed = toNumber(raw);
  if (parsed === null) return { value: min, refusal: "was not a number — held at the floor instead" };
  if (exclusiveMin && parsed <= min) return { value: min, refusal: `must be greater than ${String(min)}, so it stayed there` };
  if (parsed < min) return { value: min, refusal: `below the floor of ${String(min)} — clamped up` };
  if (parsed > max) return { value: max, refusal: `above the ceiling of ${String(max)} — clamped down` };
  return { value: parsed, refusal: null };
}

/** Prefab floats are authored to millimetres; this stops a slider exporting 0.30000000000000004. */
function rounded(value: number): number {
  return Math.round(value * 1e6) / 1e6;
}

function replaceAt<T>(items: readonly T[], index: number, update: (item: T) => T): T[] {
  return items.map((item, at) => (at === index ? update(item) : item));
}

function notice(state: PrefabState, pointer: string, detail: string | null): readonly ClampNotice[] {
  const others = state.notices.filter((existing) => existing.pointer !== pointer);
  return detail === null ? others : [...others, { pointer, detail }];
}

function refuse(state: PrefabState, pointer: string, detail: string): PrefabState {
  return { ...state, notices: notice(state, pointer, detail) };
}

/**
 * A starting colour for a slot the designer has just added. Every value is copied from a shipped
 * record (`roger.json` for the wardrobe, `generic_students.json` for hair) — the designer invents no
 * palette of its own.
 */
export function defaultSlotColor(name: CharacterSlotName): string {
  switch (name) {
    case "skin":
      return "#9C6B45";
    case "hair":
      return "#4F4F4F";
    case "eye":
      return "#1B1B1B";
    case "jersey":
      return "#E64100";
    case "jumpsuit":
      return "#E64100";
    case "cap":
      return "#151515";
    case "shoe":
      return "#202020";
    case "apron":
      return "#F2F0EA";
    case "backpack":
      return "#2C4A7A";
  }
}


// ---------------------------------------------------------------------------
// Actions
// ---------------------------------------------------------------------------

/**
 * Every edit the UI can make. There is deliberately no `patch_state` escape hatch: if the designer
 * needs to do something not on this list, the list grows and the rule governing it gets written
 * down next to the case that implements it.
 */
export type PrefabAction =
  | { type: "load_prefab"; state: PrefabState }
  | { type: "set_tier"; tier: Tier }
  // 1 proportions · 3 morphs
  | { type: "set_proportion"; key: ProportionKey; raw: RawValue }
  | { type: "set_morph"; target: CharacterMorphTarget; raw: RawValue }
  | { type: "reset_morphs" }
  // 2 colour / material blocks
  | { type: "add_slot"; name: CharacterSlotName }
  | { type: "remove_slot"; index: number }
  | { type: "set_slot_color"; index: number; color: string }
  | { type: "set_slot_number"; index: number; field: "roughness" | "metalness"; raw: RawValue }
  | { type: "clear_slot_number"; index: number; field: "roughness" | "metalness" }
  // 4 outfit pieces — the attachment catalogue
  | { type: "add_attachment"; piece: CharacterAttachmentPiece; part: AttachPart; socket: AttachSocket; slot: CharacterSlotName }
  | { type: "remove_attachment"; index: number }
  | { type: "set_attachment"; index: number; field: "part" | "socket"; value: string }
  | { type: "set_attachment_slot"; index: number; slot: string }
  | { type: "toggle_attachment"; index: number }
  // 4 outfit pieces — the wardrobe
  | { type: "add_outfit"; name: string; wornWhen: WornWhen }
  | { type: "remove_outfit"; index: number }
  | { type: "rename_outfit"; index: number; name: string }
  | { type: "set_outfit_worn_when"; index: number; wornWhen: WornWhen }
  | { type: "toggle_outfit_piece"; index: number; piece: CharacterAttachmentPiece }
  // the generic variation menu
  | { type: "set_variation_range"; field: "heightScaleRange" | "girthRange"; which: 0 | 1; raw: RawValue }
  | { type: "toggle_vary_slot"; slot: CharacterSlotName }
  | { type: "toggle_attach_set_piece"; setIndex: number; piece: CharacterAttachmentPiece }
  | { type: "add_attach_set" }
  | { type: "remove_attach_set"; setIndex: number }
  | { type: "set_max_variants"; raw: RawValue };

// ---------------------------------------------------------------------------
// The reducer
// ---------------------------------------------------------------------------

/**
 * The one reducer behind every control (`docs/ws2/06:31`). It never mutates, never throws, and
 * never refuses an edit silently: a refused edit comes back as the same state plus a `ClampNotice`
 * naming the JSON pointer the control is bound to.
 */
export function prefabReducer(state: PrefabState, action: PrefabAction): PrefabState {
  switch (action.type) {
    case "load_prefab":
      // Loading is the only way a state arrives; its notices belong to the document it came from.
      return { ...action.state, notices: [] };
    case "set_tier":
      return switchTier(state, action.tier);
    case "set_proportion":
    case "set_morph":
    case "reset_morphs":
      return reduceBody(state, action);
    case "add_slot":
    case "remove_slot":
    case "set_slot_color":
    case "set_slot_number":
    case "clear_slot_number":
      return reduceSlots(state, action);
    case "add_attachment":
    case "remove_attachment":
    case "set_attachment":
    case "set_attachment_slot":
    case "toggle_attachment":
    case "add_outfit":
    case "remove_outfit":
    case "rename_outfit":
    case "set_outfit_worn_when":
    case "toggle_outfit_piece":
      return reduceWardrobe(state, action);
    case "set_variation_range":
    case "toggle_vary_slot":
    case "toggle_attach_set_piece":
    case "add_attach_set":
    case "remove_attach_set":
    case "set_max_variants":
      return reduceVariation(state, action);
  }
}


// ---------------------------------------------------------------------------
// 1 proportions · 3 morphs
// ---------------------------------------------------------------------------

function reduceBody(
  state: PrefabState,
  action: Extract<PrefabAction, { type: "set_proportion" } | { type: "set_morph" } | { type: "reset_morphs" }>,
): PrefabState {
  switch (action.type) {
    case "set_proportion": {
      const key = action.key;
      // `bellyMetres` is the only key the schema lets be 0 — "0 is a legal flat constitution"
      // (char.schema.json:265-269). The rest are `exclusiveMinimum: 0`, and charpipe separately
      // refuses any primitive dimension at or below MIN_PROPORTION, which is why the floor sits on
      // the floor rather than an epsilon above it.
      const floor = key === "heightMetres" ? HEIGHT_MIN : key === "bellyMetres" ? 0 : MIN_PROPORTION;
      const clamped = clampNumber(action.raw, {
        min: floor,
        max: proportionMax(key),
        exclusiveMin: key !== "bellyMetres",
      });
      return {
        ...state,
        proportions: { ...state.proportions, [key]: rounded(clamped.value) },
        notices: notice(state, `/proportions/${key}`, clamped.refusal),
      };
    }
    case "set_morph": {
      const pointer = `/morphs/${action.target}`;
      // 05:66 — a generic record's morphs are "omitted or all-zero": the shared body carries the
      // same four targets for every generic character, so this control is not the designer's to move.
      if (state.morphs === null) {
        return refuse(state, pointer, "a generic record inherits the shared body's zeroed morphs (05:66)");
      }
      const parsed = typeof action.raw === "number" ? action.raw : Number(action.raw);
      if (!Number.isFinite(parsed)) return refuse(state, pointer, "was not a number — left unchanged");
      // `clampMorphInfluence` is @rbr2/shared's own clamp (renderer.ts:158), so designer and
      // renderer fold an out-of-range influence identically.
      const value = clampMorphInfluence(parsed);
      return {
        ...state,
        morphs: { ...state.morphs, [action.target]: rounded(value) },
        notices: notice(
          state,
          pointer,
          value === parsed ? null : `${String(parsed)} is outside 0..1 — clamped to ${String(value)}`,
        ),
      };
    }
    case "reset_morphs":
      if (state.morphs === null) return refuse(state, "/morphs", "a generic record has no morph block to reset");
      return {
        ...state,
        morphs: { ...ZEROED_MORPHS },
        notices: state.notices.filter((entry) => !entry.pointer.startsWith("/morphs")),
      };
  }
}

// ---------------------------------------------------------------------------
// 2 colour / material blocks
// ---------------------------------------------------------------------------

function reduceSlots(
  state: PrefabState,
  action: Extract<
    PrefabAction,
    | { type: "add_slot" }
    | { type: "remove_slot" }
    | { type: "set_slot_color" }
    | { type: "set_slot_number" }
    | { type: "clear_slot_number" }
  >,
): PrefabState {
  switch (action.type) {
    case "add_slot": {
      const pointer = "/slots";
      if (state.slots.some((slot) => slot.name === action.name)) {
        return refuse(state, pointer, `"${action.name}" is already declared — slot names are unique (char.schema.json:440)`);
      }
      if (state.slots.length >= SLOT_NAMES.length) {
        return refuse(state, pointer, `all ${String(SLOT_NAMES.length)} names are declared; the vocabulary is closed (char.schema.json:274)`);
      }
      return {
        ...state,
        slots: [...state.slots, { name: action.name, color: defaultSlotColor(action.name) }],
        notices: notice(state, pointer, null),
      };
    }
    case "remove_slot": {
      const slot = state.slots[action.index];
      if (slot === undefined) return refuse(state, "/slots", "no slot at that index");
      const pointer = `/slots[${String(action.index)}]`;
      // char.schema.json:442-446 puts `contains: { name: "skin" }` on `slots`, and the reason is
      // stated there: the one surface the variation menu may not recolour, and the surface
      // 06:195's silhouette test reads.
      if (slot.name === "skin") return refuse(state, pointer, "every prefab must declare a `skin` slot (char.schema.json:442-446)");
      const user = state.attachments.find((attachment) => attachment.slot === slot.name);
      if (user !== undefined) {
        return refuse(state, pointer, `piece "${user.piece}" still draws its colour from it — move that piece to another slot first`);
      }
      if (state.variation !== null && state.variation.varySlots.includes(slot.name)) {
        return refuse(state, pointer, "the variation menu still recolours it — take it off `varySlots` first");
      }
      return {
        ...state,
        slots: state.slots.filter((_, index) => index !== action.index),
        notices: notice(state, pointer, null),
      };
    }
    case "set_slot_color": {
      const pointer = `/slots[${String(action.index)}]/color`;
      const color = action.color.trim();
      // The schema's own pattern (char.schema.json:286), because `<input type="color">` always
      // answers `#rrggbb` but a pasted value arrives through this same action.
      if (!/^#[0-9A-Fa-f]{6}$/.test(color)) {
        return refuse(state, pointer, `"${color}" is not a six-digit #RRGGBB (char.schema.json:286) — left unchanged`);
      }
      return {
        ...state,
        slots: replaceAt(state.slots, action.index, (slot) => ({ ...slot, color: color.toUpperCase() })),
        notices: notice(state, pointer, null),
      };
    }
    case "set_slot_number": {
      const pointer = `/slots[${String(action.index)}]/${action.field}`;
      const clamped = clampNumber(action.raw, { min: 0, max: 1 });
      return {
        ...state,
        slots: replaceAt(state.slots, action.index, (slot) => ({ ...slot, [action.field]: rounded(clamped.value) })),
        notices: notice(state, pointer, clamped.refusal),
      };
    }
    case "clear_slot_number": {
      const pointer = `/slots[${String(action.index)}]/${action.field}`;
      return {
        ...state,
        // Deleting the key is the point: charpipe then bakes ENTITY_MATERIAL_STYLE's default
        // (0.85 / 0, char.schema.json:289-299), so the prefab declines to state an opinion instead
        // of writing "0.85" into every slot of every record.
        slots: replaceAt(state.slots, action.index, (slot) => ({
          name: slot.name,
          color: slot.color,
          ...(action.field === "roughness" || slot.roughness === undefined ? {} : { roughness: slot.roughness }),
          ...(action.field === "metalness" || slot.metalness === undefined ? {} : { metalness: slot.metalness }),
        })),
        notices: notice(state, pointer, null),
      };
    }
  }
}

// ---------------------------------------------------------------------------
// 4 outfit pieces — the attachment catalogue
// ---------------------------------------------------------------------------

function reduceWardrobe(
  state: PrefabState,
  action: Extract<
    PrefabAction,
    | { type: "add_attachment" }
    | { type: "remove_attachment" }
    | { type: "set_attachment" }
    | { type: "set_attachment_slot" }
    | { type: "toggle_attachment" }
    | { type: "add_outfit" }
    | { type: "remove_outfit" }
    | { type: "rename_outfit" }
    | { type: "set_outfit_worn_when" }
    | { type: "toggle_outfit_piece" }
  >,
): PrefabState {
  switch (action.type) {
    case "add_attachment": {
      const pointer = "/attachments";
      if (state.attachments.some((row) => row.piece === action.piece)) {
        return refuse(
          state,
          pointer,
          `"${action.piece}" is already in the catalogue — the converter emits one \`attach_${action.piece}\` node per piece, so a piece appears once`,
        );
      }
      if (state.attachments.length >= MAX_ATTACHMENTS) {
        return refuse(state, pointer, `the catalogue is capped at ${String(MAX_ATTACHMENTS)} pieces (char.schema.json:455)`);
      }
      if (!state.slots.some((slot) => slot.name === action.slot)) {
        return refuse(state, pointer, `slot "${action.slot}" is not declared on this body (char.schema.json:336-338)`);
      }
      return {
        ...state,
        attachments: [
          ...state.attachments,
          // On the generic tier the row is a catalogue entry, never a wardrobe entry:
          // char.schema.json:500-509 refuses any `visible: true`, so the tier decides this, not the user.
          { piece: action.piece, part: action.part, socket: action.socket, slot: action.slot, visible: state.tier === "named" },
        ],
        notices: notice(state, pointer, null),
      };
    }
    case "remove_attachment": {
      const row = state.attachments[action.index];
      if (row === undefined) return refuse(state, "/attachments", "no piece at that index");
      const pointer = `/attachments[${String(action.index)}]`;
      const wearer = (state.outfits ?? []).find((outfit) => outfit.pieces.includes(row.piece));
      if (wearer !== undefined) {
        return refuse(state, pointer, `the outfit "${wearer.name}" still wears it — take it off that outfit first`);
      }
      return {
        ...state,
        attachments: state.attachments.filter((_, at) => at !== action.index),
        notices: notice(state, pointer, null),
      };
    }
    case "set_attachment": {
      const pointer = `/attachments[${String(action.index)}]/${action.field}`;
      const allowed = action.field === "part" ? ATTACH_PARTS : ATTACH_SOCKETS;
      if (!(allowed as readonly string[]).includes(action.value)) {
        return refuse(state, pointer, `"${action.value}" is outside the closed ${action.field} vocabulary (${allowed.join(" / ")})`);
      }
      return {
        ...state,
        attachments: replaceAt(state.attachments, action.index, (row) => ({ ...row, [action.field]: action.value }) as AttachmentRow),
        notices: notice(state, pointer, null),
      };
    }
    case "set_attachment_slot": {
      const pointer = `/attachments[${String(action.index)}]/slot`;
      if (!state.slots.some((slot) => slot.name === action.slot)) {
        return refuse(state, pointer, `"${action.slot}" is not a slot this body declares (char.schema.json:336-338)`);
      }
      return {
        ...state,
        attachments: replaceAt(state.attachments, action.index, (row) => ({ ...row, slot: action.slot }) as AttachmentRow),
        notices: notice(state, pointer, null),
      };
    }
    case "toggle_attachment": {
      const row = state.attachments[action.index];
      if (row === undefined) return refuse(state, "/attachments", "no piece at that index");
      const pointer = `/attachments[${String(action.index)}]/visible`;
      // 05:66 and char.schema.json:500-509: "On the generic tier every entry is false — a catalogue
      // of what that skeleton could wear, not what it wears."
      if (state.tier === "generic") {
        return refuse(state, pointer, "a generic record's pieces are a catalogue and all start hidden (char.schema.json:500-509)");
      }
      return {
        ...state,
        attachments: replaceAt(state.attachments, action.index, (entry) => ({ ...entry, visible: !entry.visible })),
        notices: notice(state, pointer, null),
      };
    }
    case "add_outfit":
    case "remove_outfit":
    case "rename_outfit":
    case "set_outfit_worn_when":
    case "toggle_outfit_piece":
      return reduceOutfits(state, action);
  }
}

// ---------------------------------------------------------------------------
// 4 outfit pieces — the wardrobe
// ---------------------------------------------------------------------------

const OUTFIT_NAME_PATTERN = /^[a-z][a-z0-9_]*$/;

function reduceOutfits(
  state: PrefabState,
  action: Extract<
    PrefabAction,
    | { type: "add_outfit" }
    | { type: "remove_outfit" }
    | { type: "rename_outfit" }
    | { type: "set_outfit_worn_when" }
    | { type: "toggle_outfit_piece" }
  >,
): PrefabState {
  // `outfits: null` is the generic tier, where the schema refuses the key outright
  // (char.schema.json:497). Every outfit control is hidden there; this is the same rule twice.
  if (state.outfits === null) {
    return refuse(state, "/outfits", "a generic record has no wardrobe — the schema forbids `outfits` on the generic tier (char.schema.json:497)");
  }
  const outfits = state.outfits;
  switch (action.type) {
    case "add_outfit": {
      const pointer = "/outfits";
      const name = action.name.trim();
      if (!OUTFIT_NAME_PATTERN.test(name)) {
        return refuse(state, pointer, `"${name}" is not lower_snake (char.schema.json:352)`);
      }
      if (outfits.some((outfit) => outfit.name === name)) {
        return refuse(state, pointer, `an outfit named "${name}" already exists`);
      }
      // char.schema.json:358-365 — "Exactly one outfit of a named record is `default`."
      if (action.wornWhen === "default" && outfits.some((outfit) => outfit.wornWhen === "default")) {
        return refuse(state, pointer, "this record already has a `default` outfit — a second one fails char.schema.json:482-486");
      }
      const wearable = declaredPieces(state);
      if (wearable.length === 0) {
        return refuse(state, pointer, "no piece is in the catalogue, and every outfit must wear at least one (char.schema.json:360)");
      }
      return {
        ...state,
        outfits: [...outfits, { name, wornWhen: action.wornWhen, pieces: [wearable[0]!] }],
        notices: notice(state, pointer, null),
      };
    }
    case "remove_outfit": {
      const outfit = outfits[action.index];
      if (outfit === undefined) return refuse(state, "/outfits", "no outfit at that index");
      const pointer = `/outfits[${String(action.index)}]`;
      if (outfits.length <= 1) {
        return refuse(state, pointer, "a named record must carry at least one outfit (char.schema.json:481)");
      }
      if (outfit.wornWhen === "default" && outfits.filter((entry) => entry.wornWhen === "default").length === 1) {
        return refuse(state, pointer, "this is the record's only `default` outfit (char.schema.json:482-486)");
      }
      return {
        ...state,
        outfits: outfits.filter((_, at) => at !== action.index),
        notices: notice(state, pointer, null),
      };
    }
    case "rename_outfit": {
      const pointer = `/outfits[${String(action.index)}]/name`;
      const name = action.name.trim();
      if (!OUTFIT_NAME_PATTERN.test(name)) {
        return refuse(state, pointer, `"${name}" is not lower_snake, the same grammar as a clip key (char.schema.json:352)`);
      }
      if (outfits.some((outfit, at) => outfit.name === name && at !== action.index)) {
        return refuse(state, pointer, `another outfit is already named "${name}"`);
      }
      return {
        ...state,
        outfits: replaceAt(outfits, action.index, (entry) => ({ ...entry, name })),
        notices: notice(state, pointer, null),
      };
    }
    case "set_outfit_worn_when": {
      const outfit = outfits[action.index];
      if (outfit === undefined) return refuse(state, "/outfits", "no outfit at that index");
      const pointer = `/outfits[${String(action.index)}]/wornWhen`;
      if (outfit.wornWhen === "default" && action.wornWhen !== "default" && outfits.filter((entry) => entry.wornWhen === "default").length === 1) {
        return refuse(state, pointer, "this is the record's only `default` outfit (char.schema.json:482-486)");
      }
      if (action.wornWhen === "default" && outfits.some((entry, at) => entry.wornWhen === "default" && at !== action.index)) {
        return refuse(state, pointer, "another outfit already holds `default` — exactly one may (char.schema.json:482-486)");
      }
      return {
        ...state,
        outfits: replaceAt(outfits, action.index, (entry) => ({ ...entry, wornWhen: action.wornWhen })),
        notices: notice(state, pointer, null),
      };
    }
    case "toggle_outfit_piece": {
      const outfit = outfits[action.index];
      if (outfit === undefined) return refuse(state, "/outfits", "no outfit at that index");
      const pointer = `/outfits[${String(action.index)}]/pieces`;
      if (!declaredPieces(state).includes(action.piece)) {
        return refuse(state, pointer, `"${action.piece}" is not in the attachment catalogue (char.schema.json:363)`);
      }
      const has = outfit.pieces.includes(action.piece);
      if (!has) {
        return {
          ...state,
          outfits: replaceAt(outfits, action.index, (entry) => ({ ...entry, pieces: [...entry.pieces, action.piece] })),
          notices: notice(state, pointer, null),
        };
      }
      if (outfit.pieces.length <= 1) {
        return refuse(state, pointer, "every outfit wears at least one piece (char.schema.json:358-360)");
      }
      return {
        ...state,
        outfits: replaceAt(outfits, action.index, (entry) => ({ ...entry, pieces: entry.pieces.filter((piece) => piece !== action.piece) })),
        notices: notice(state, pointer, null),
      };
    }
  }
}

// ---------------------------------------------------------------------------
// The generic variation menu
// ---------------------------------------------------------------------------

function reduceVariation(
  state: PrefabState,
  action: Extract<
    PrefabAction,
    | { type: "set_variation_range" }
    | { type: "toggle_vary_slot" }
    | { type: "toggle_attach_set_piece" }
    | { type: "add_attach_set" }
    | { type: "remove_attach_set" }
    | { type: "set_max_variants" }
  >,
): PrefabState {
  // `variation: null` is the named tier, where the schema refuses the key (char.schema.json:475).
  if (state.variation === null) {
    return refuse(
      state,
      "/variation",
      "a named character is not assembled from a menu — the schema forbids `variation` here (char.schema.json:475)",
    );
  }
  const variation = state.variation;
  switch (action.type) {
    case "set_variation_range": {
      const pointer = `/variation/${action.field}/${String(action.which)}`;
      const window = action.field === "heightScaleRange" ? HEIGHT_SCALE_WINDOW : GIRTH_WINDOW;
      const clamped = clampNumber(action.raw, { min: window[0], max: window[1] });
      const pair = [...variation[action.field]] as [number, number];
      pair[action.which] = rounded(clamped.value);
      // A range whose floor is above its ceiling is legal JSON and nonsense; `uniqueItems` does not
      // catch it, and the draw at load time would invert.
      if (pair[0] > pair[1]) {
        return refuse(state, pointer, `the floor (${String(pair[0])}) cannot sit above the ceiling (${String(pair[1])}) — left unchanged`);
      }
      return {
        ...state,
        variation: { ...variation, [action.field]: pair },
        notices: notice(state, pointer, clamped.refusal),
      };
    }
    case "toggle_vary_slot": {
      const pointer = "/variation/varySlots";
      // The vocabulary itself excludes `skin` (char.schema.json:387-392): one skin per shared
      // skeleton, because RNDR-002 clones a material per varying slot.
      if (action.slot === "skin") {
        return refuse(state, pointer, "`skin` is outside the vary vocabulary on purpose — one skin per shared skeleton (char.schema.json:387-392)");
      }
      if (variation.varySlots.includes(action.slot)) {
        return {
          ...state,
          variation: { ...variation, varySlots: variation.varySlots.filter((slot) => slot !== action.slot) },
          notices: notice(state, pointer, null),
        };
      }
      if (!state.slots.some((slot) => slot.name === action.slot)) {
        return refuse(state, pointer, `slot "${action.slot}" is not declared on this body`);
      }
      return {
        ...state,
        variation: { ...variation, varySlots: [...variation.varySlots, action.slot] },
        notices: notice(state, pointer, null),
      };
    }
    case "set_max_variants": {
      const pointer = "/variation/maxVariants";
      const clamped = clampNumber(action.raw, { min: 1, max: MAX_VARIANTS });
      return {
        ...state,
        variation: { ...variation, maxVariants: Math.round(clamped.value) },
        notices: notice(state, pointer, clamped.refusal),
      };
    }
    default:
      return reduceAttachSets(state, variation, action);
  }
}

function reduceAttachSets(
  state: PrefabState,
  variation: VariationMenu,
  action: Extract<PrefabAction, { type: "toggle_attach_set_piece" } | { type: "add_attach_set" } | { type: "remove_attach_set" }>,
): PrefabState {
  switch (action.type) {
    case "toggle_attach_set_piece": {
      const pointer = `/variation/attachSets[${String(action.setIndex)}]`;
      const set = variation.attachSets[action.setIndex];
      if (set === undefined) return refuse(state, pointer, "no attach set at that index");
      if (!declaredPieces(state).includes(action.piece)) {
        return refuse(state, pointer, `"${action.piece}" is not in the attachment catalogue — the menu only offers pieces the body declares`);
      }
      if (set.includes(action.piece)) {
        // char.schema.json:399-404 gives an inner list `minItems: 1`: "wears nothing" is the record
        // wearing no attachments, not a menu entry.
        if (set.length <= 1) {
          return refuse(state, pointer, "an attach set lists what a variant wears; an empty set is not a wardrobe (char.schema.json:399-404)");
        }
        return {
          ...state,
          variation: {
            ...variation,
            attachSets: replaceAt(variation.attachSets, action.setIndex, (entry) => entry.filter((piece) => piece !== action.piece)),
          },
          notices: notice(state, pointer, null),
        };
      }
      if (set.length >= PIECE_NAMES.length) {
        return refuse(state, pointer, `that set already lists all ${String(PIECE_NAMES.length)} pieces (char.schema.json:401)`);
      }
      return {
        ...state,
        variation: {
          ...variation,
          attachSets: replaceAt(variation.attachSets, action.setIndex, (entry) => sortedPieces([...entry, action.piece])),
        },
        notices: notice(state, pointer, null),
      };
    }
    case "add_attach_set": {
      const pointer = "/variation/attachSets";
      const wearable = declaredPieces(state);
      if (wearable.length === 0) {
        return refuse(state, pointer, "no piece is in the attachment catalogue, and every set must list at least one");
      }
      const next: readonly CharacterAttachmentPiece[] = [wearable[0]!];
      if (variation.attachSets.some((entry) => sameSet(entry, next))) {
        return refuse(state, pointer, "that combination is already on the menu (`attachSets` is `uniqueItems`, char.schema.json:397)");
      }
      return {
        ...state,
        variation: { ...variation, attachSets: [...variation.attachSets, next] },
        notices: notice(state, pointer, null),
      };
    }
    case "remove_attach_set": {
      const pointer = "/variation/attachSets";
      if (variation.attachSets[action.setIndex] === undefined) return refuse(state, pointer, "no attach set at that index");
      if (variation.attachSets.length <= 1) {
        return refuse(state, pointer, "the menu must offer at least one combination (char.schema.json:395-396)");
      }
      return {
        ...state,
        variation: { ...variation, attachSets: variation.attachSets.filter((_, at) => at !== action.setIndex) },
        notices: notice(state, pointer, null),
      };
    }
  }
}


// ---------------------------------------------------------------------------
// Shared helpers for the reducers above
// ---------------------------------------------------------------------------

/** The pieces this body has in its catalogue, in declaration order. */
export function declaredPieces(state: PrefabState): CharacterAttachmentPiece[] {
  const seen: CharacterAttachmentPiece[] = [];
  for (const row of state.attachments) if (!seen.includes(row.piece)) seen.push(row.piece);
  return seen;
}

/** Attach pieces in `PIECE_NAMES` order so two equivalent sets serialize identically. */
function sortedPieces(pieces: readonly CharacterAttachmentPiece[]): CharacterAttachmentPiece[] {
  return PIECE_NAMES.filter((piece) => pieces.includes(piece));
}

function sameSet(a: readonly CharacterAttachmentPiece[], b: readonly CharacterAttachmentPiece[]): boolean {
  return a.length === b.length && a.every((piece) => b.includes(piece));
}

// ---------------------------------------------------------------------------
// Tier switching
// ---------------------------------------------------------------------------

/**
 * Moving between 06:142-196's two production routes. The tier is not a display mode: it changes
 * which keys may exist at all, so switching rebuilds the two blocks the destination forbids or
 * demands and leaves a notice saying what it did — the alternative is a state that only fails
 * validation after the designer has walked away.
 */
function switchTier(state: PrefabState, tier: Tier): PrefabState {
  if (state.tier === tier) return state;
  const moved: ClampNotice[] = [];
  if (tier === "generic") {
    // char.schema.json:491-522 — the generic row: `variation` mandatory, `outfits` forbidden,
    // every attachment hidden, morphs only as the four zeros the shared body already carries.
    moved.push({ pointer: "/outfits", detail: "the generic tier has no wardrobe — the outfit list was dropped (char.schema.json:497)" });
    moved.push({ pointer: "/morphs", detail: "a generic record inherits the shared body's zeroed morphs (char.schema.json:511-519)" });
    if (state.attachments.some((row) => row.visible)) {
      moved.push({ pointer: "/attachments", detail: "every generic piece starts hidden — the catalogue lists what the skeleton could wear (char.schema.json:500-509)" });
    }
    return {
      ...state,
      tier,
      morphs: null,
      attachments: state.attachments.map((row) => ({ ...row, visible: false })),
      outfits: null,
      variation: state.variation ?? defaultVariation(),
      notices: moved,
    };
  }
  // named: `morphs`, `attachments` (≥1) and `outfits` (≥1, exactly one `default`) all become
  // mandatory and `variation` becomes forbidden (char.schema.json:468-490).
  moved.push({ pointer: "/variation", detail: "a named character is not assembled from a menu — the variation block was dropped (char.schema.json:475)" });
  const morphs: MorphWeights = state.morphs ?? { ...ZEROED_MORPHS };
  const pieces = declaredPieces(state);
  const outfits: OutfitRow[] =
    pieces.length === 0
      ? [{ name: "default_school", wornWhen: "default", pieces: [] }]
      : [{ name: "default_school", wornWhen: "default", pieces }];
  if (pieces.length === 0) {
    moved.push({ pointer: "/outfits", detail: "the default outfit is empty because the catalogue is — add a piece, or it fails char.schema.json:360" });
  }
  moved.push({ pointer: "/outfits", detail: "a named record needs a default outfit — one was created from the catalogue (char.schema.json:479-487)" });
  return { ...state, tier, morphs, outfits, variation: null, notices: moved };
}

// ---------------------------------------------------------------------------
// Derived readouts
// ---------------------------------------------------------------------------

export interface HeightCheck {
  /** `legUpper + legLower + torsoHeight + 2 * headRadius` — the sum 05:27-29 defines. */
  readonly expected: number;
  /** `heightMetres - expected`. */
  readonly delta: number;
  /** `|delta| / expected` — the fraction the ±10% window is measured against. */
  readonly fraction: number;
  readonly withinWindow: boolean;
}

/**
 * The one rule the schema cannot express, computed for the status bar rather than enforced by the
 * reducer: `heightMetres` must sit inside the limb-and-head stack ±10%
 * (`docs/ws2/05_parameter_schema.md:27-29`, `tools/charpipe/src/builder.ts:121`). A designer that
 * silently overwrote the height the user typed would be lying about the control, so the slider
 * still moves and the readout goes red instead.
 */
export function heightConsistency(proportions: PrefabState["proportions"]): HeightCheck {
  const expected = rounded(
    proportions.legUpperMetres + proportions.legLowerMetres + proportions.torsoHeightMetres + 2 * proportions.headRadiusMetres,
  );
  const delta = rounded(proportions.heightMetres - expected);
  const fraction = expected === 0 ? Number.POSITIVE_INFINITY : Math.abs(delta) / expected;
  return { expected, delta, fraction, withinWindow: fraction <= HEIGHT_CONSISTENCY_WINDOW };
}

/**
 * What `charpipe` will put in the binder for this body.
 *
 * It is **not** `16 + attachments`: `builder.ts:695-716` authors all four `attach_*` nodes for
 * every asset and gives only the declared pieces geometry (`06:69`), so the node count is a
 * constant 20 against the ≤ 24 cap (`BUDGET.nodes`). The readout says so because the intuitive
 * formula is wrong, and a designer that showed `16 + n` would imply headroom that does not exist.
 */
export const BASE_NODE_COUNT = 16;
export const ATTACH_NODE_COUNT = 4;
export const NODE_BUDGET = 24;

export interface NodeEstimate {
  readonly nodes: number;
  readonly budget: number;
  readonly materials: number;
}

export function nodeEstimate(state: PrefabState): NodeEstimate {
  return { nodes: BASE_NODE_COUNT + ATTACH_NODE_COUNT, budget: NODE_BUDGET, materials: state.slots.length };
}


