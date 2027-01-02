/**
 * ENVD-001: per-`kind` detail parts — the half of a prop's visual identity a recolour cannot carry.
 *
 * `prop-geometry.ts` (WRLD-004) chooses a prop's parts from its `semanticTag`, and that split is
 * deliberate: two doors are one shape because they are one *thing*. But the shipped pack's `kind`
 * field says more than its tag does — `prop.pa_speaker.*` and `prop.fire_alarm.basic` are both
 * `equipment`, and a corridor with four speakers and one fire alarm currently renders five of the
 * same grey box. `kind-palette.ts` answers that in one dimension (colour). This file answers the
 * other: a `kind` may author a few extra boxes, placed proportionally to the record's own extent so
 * one entry serves a 0.20 m speaker and a 0.40 m one.
 *
 * Three rules, all checked in `prop-visuals.test.ts`:
 *
 * 1. **Additive only.** A dressing is appended after the tag's parts. Nothing is re-coloured, moved
 *    or removed, so every `prop-geometry.test.ts` assertion about the base grammar still holds, and
 *    a `kind` this registry does not know renders exactly as it did before this file existed.
 * 2. **Bounds are a contract.** The record's AABB is also its collider's frame
 *    (`apps/web/src/world-colliders.ts` builds every prop collider from the same bounds). Every part
 *    *proportion of the record's extent*, and the registry is measured against the shipped pack and
 *    three test aspect ratios the way WRLD-004 measured its own — a part that would cross the record
 *    falls to `report.outOfBounds` and says so.
 * 3. **Coplanar faces are avoided, not z-fought.** Every dressing is flush with the record's own
 *    forward plane and never more forward than it, which is what keeps acceptance 3 true by
 *    construction. A base part is only allowed to share that plane where the two occupy *disjoint*
 *    bands of it: `equipment`'s face band and `furniture`'s top slab both reach the record's plane
 *    (`partsForTag`), so the speaker's cone, the alarm's gong and the bucket's bail take
 *    vertical bands those leave empty. The locker's reveals and the notice-board's cards instead sit in
 *    front of faces the base grammar deliberately insets — the locker carcass by 0.03 m and its doors by
 *    0.05 m, a sign's board by `min(0.3 × thick, 0.02 m)` — so they are the nearest surface on the
 *    record rather than a seam competing with one. `prop-visuals.test.ts` measures the claim.
 *
 * This file deliberately does **not** import `../prop-geometry`: that module's `PartSpec` is bound
 * to `@rbr2/content`'s record type and to its own extent arithmetic. A dressing spec is a plain
 * function of {@link PropExtentShape} so it can be measured on a synthetic extent, and
 * `prop-geometry.ts` adapts the two. The dependency runs one way, into `./kind-palette`, which owns
 * the colour half.
 */

import { PROP_PALETTE, type PropPaletteSlot } from "../prop-palette";
import {
  PROP_KIND_ACCENTS,
  type PropKindAccent,
  type PropVisualKind,
} from "./kind-palette";

/**
 * The extent facts a dressing needs, in the same shape `prop-geometry.ts`'s `Extent` reports.
 *
 * Declared here rather than imported so a dressing can be measured against a hand-written extent;
 * `extentOf()`'s return type is structurally assignable to it.
 */
export interface PropExtentShape {
  /** Record extent on x / y / z, in metres. */
  readonly fx: number;
  readonly fy: number;
  readonly fz: number;
  /** True when x is the thinner horizontal axis, so `along` runs on z. */
  readonly thinX: boolean;
  /** Extent along the wall / facing direction. */
  readonly along: number;
  /** Extent across it — the thin one. */
  readonly thick: number;
}

/**
 * Where a dressing sits along the facing axis, and how wide it is, as fractions of `along`.
 *
 * `offset` is the part's centre as a fraction of `along`, measured from the record's centre, and is
 * required to lie within `(-0.5, 0.5)`. `width` is its extent along that axis; when it is omitted the
 * part gets half the room the record leaves it (see {@link dressingAlongWidth}), so an in-bounds
 * placement is the default rather than something each entry has to arrange.
 */
export interface DressingAlong {
  /** Centre position as a fraction of `along`, measured from the record's centre. */
  readonly offset: number;
  /** Width as a fraction of `along`. Defaults to `(0.5 - |offset|) * along`. */
  readonly width?: number;
}

/**
 * One authored detail box.
 *
 * Every dimension is a fraction of the record's own extent rather than a metre value, so
 * "stays inside the record's bounds" holds for every extent and not only for the shipped ones. The
 * proportionality has a cost — a dressing on a 0.10 m notice board is only a few millimetres proud —
 * and {@link PropDressingSpec.minThickness} is the ratio floor that keeps such a part readable
 * without ever being allowed to breach the record.
 */
export interface PropDressingSpec {
  /** The geometry layer names the mesh `"<record-id>:<name>"` and reports `<record-id>/<name>`. */
  readonly name: string;
  /**
   * The base palette slot this dressing belongs to. When `accent` is absent the dressing wears that
   * slot's colour *after the `kind`'s remap*, which is how `prop.storage`'s louvres stay in the family
   * of the door they are on. When `accent` is present this records which base part the dressing
   * relates to, and remains the fallback if the accent is ever dropped.
   */
  readonly slot: PropPaletteSlot;
  /**
   * A dedicated accent instead of a recoloured base slot. Used where the base slot's own hue would
   * disappear into the part it sits on (a pale cone on a pale speaker face).
   */
  readonly accent?: PropKindAccent;
  /** Position and width along the facing axis, in fractions of `along`. */
  readonly along: DressingAlong;
  /**
   * Occupied vertical band as fractions of `fy`, measured from the record's centre. Must lie within
   * [-0.5, 0.5], and the band chosen is always one the tag's own grammar leaves empty — that is what
   * keeps a dressing out of trouble with a base part's face.
   */
  readonly vertical: readonly [lo: number, hi: number];
  /** Size across the thin axis as a fraction of `thick`, reaching the record's forward plane. */
  readonly thickness: number;
  /** Floor on that fraction, so a proportionally slender part does not vanish. */
  readonly minThickness?: number;
}

/**
 * The width a {@link DressingAlong} gets when it does not state one: half the room left to it.
 *
 * A dressing centred at `offset * along` may be at most `(1 - 2 * |offset|) * along` wide before it
 * crosses the record; the derived default is half of that, `(0.5 - |offset|) * along`, so a part that
 * sits near the end of a run is automatically a stub and a part at its centre is automatically a band
 * across half of it. Entries that want a specific look — a locker reveal, a door plate — state `width`.
 */
export function dressingAlongWidth(along: DressingAlong): number {
  return along.width ?? 0.5 - Math.abs(along.offset);
}

/**
 * Every `kind` that gets detail parts, and what it gets.
 *
 * The registry covers the fourteen `kind`s the shipped packs use (census asserted in
 * `prop-visuals.test.ts`) empty entries at the end, which are answers rather than gaps:
 *
 *   - `bus_stop` gets nothing. The `decoration` grammar hands the record one box filling its entire AABB
 *     (the `decoration` case), so a second box on that record is either coplanar with it or inside
 *     it. A 6.00 x 0.20 x 3.00 banner therefore carries its identity in colour alone, and
 *     `bus_stop`'s remap in `kind-palette.ts` is what carries it. See the packet's Findings for the
 *     deviation from D2, which asked for two parts.
 *   - `generic` gets nothing. Twenty-eight shipped records — every wall and every floor slab — are
 *     `generic`, and the `wall` / `floor` grammars fill their AABB the same way. Dressing them would buy
 *     nothing a slab can show and would cost a part per record across the whole scene.
 *   - `planter`, `shrub`, `bench` and `bollard` get nothing, for the `bus_stop` reason and by
 *     VIS-003's own design. All four arrive on `decoration` (D-723: dressing is not a collider), so each
 *     is one box filling its record and a fifth part would be coplanar with it. The courtyard therefore
 *     reads the way the pack already reads a building: by *stacking records*. A planter is a timber record
 *     with a green record standing in it, a bench is a seat record with a backrest record behind it, and a
 *     bollard is one short post in `kind-palette.ts`'s painted steel. Each is still one part per record —
 *     nine new records, nine new draw calls — which is the cheap half of a set-dressing pass.
 *
 * `door` and `storage` are separate entries although both are `semanticTag: "door"` and share a
 * silhouette: `storage` is the janitor's closet (0.50 m thick, one leaf), `door` a classroom doorway
 * (0.15 m thick). The louvres say "service room" at a glance.
 */
export const PROP_KIND_DRESSINGS: Readonly<Record<string, readonly PropDressingSpec[]>> = {
  locker: [
    {
      // Three leaves at centres -0.3 / 0 / +0.3 of `along`, each `along * 0.3` wide (the `locker` case's
      // `fronts`), tile the face with no gap between them — which is why nine lockers read as one teal
      // slab. Two narrow dark reveals on the leaf boundaries break the bank back into lockers. The base
      // grammar insets everything it puts on a locker (carcass 0.03 m, doors 0.05 m), so the record's own
      // forward plane is empty and these are the nearest thing on the record rather than a seam hiding
      // behind it.
      name: "reveal-a",
      slot: "locker",
      accent: "lockerGap",
      along: { offset: -0.15, width: 0.04 },
      vertical: [-0.46, 0.46],
      thickness: 0.1,
      // A shallow locker record still gets a reveal you can see: the floor is a fraction of its own
      // thickness, so it can never breach the record it is drawn on.
      minThickness: 0.16,
    },
    {
      name: "reveal-b",
      slot: "locker",
      accent: "lockerGap",
      along: { offset: 0.15, width: 0.04 },
      vertical: [-0.46, 0.46],
      thickness: 0.1,
      minThickness: 0.16,
    },
  ],
  door: [
    {
      // The leaf is `along * 0.42` wide centred at `along * -0.21` (the `door` case), so its closing edge
      // is near the record's centre. A plate there — `thick * 0.9` deep, so its face is proud of both the
      // leaf (0.70) and the frame (0.55) — supplies the one thing a flat doorway lacks: a side that
      // opens. `door`'s remap is empty, so this wears `doorFrame`'s grey against `doorPanel`'s wood.
      name: "handle",
      slot: "doorFrame",
      along: { offset: -0.05, width: 0.07 },
      vertical: [-0.1, -0.01],
      thickness: 0.9,
    },
  ],
  storage: [
    {
      // `storage` gets the louvres and nothing else — the packet's part pin for this kind is one, and the
      // closet does not need the classroom doors' handle plate to stop reading as one of them. Louvres
      // across the lower leaf, centred on the leaf rather than on the record. `doorFrame`'s grey rather
      // than `doorPanel`, because `storage`'s remap paints `doorPanel` a pale metal and slats the same
      // colour as the door they are cut into would say nothing.
      name: "louvre",
      slot: "doorFrame",
      along: { offset: -0.21, width: 0.2 },
      vertical: [-0.38, -0.3],
      thickness: 0.95,
    },
  ],
  notice_board: [
    {
      // The board is proud of its backing plate but stops short of the record's own forward plane (the
      // `sign` case's `boardThick`), and that step is exactly where paper belongs: these fill the outer
      // tenth of it, so they read as notices pinned over cork rather than as a second board bolted to
      // the first. Two of them, because one reads as a scuff.
      name: "card",
      slot: "signPlate",
      accent: "cardPaper",
      along: { offset: -0.25 },
      vertical: [0.04, 0.24],
      // The board's own face is only `min(0.3 × thick, 0.02 m)` behind the record's plane, so on a thin
      // notice board a proportional card would be a millimetre of paper. The floor keeps it a card.
      thickness: 0.1,
      minThickness: 0.22,
    },
    {
      name: "flyer",
      slot: "signPlate",
      accent: "cardFlyer",
      along: { offset: 0.15 },
      vertical: [-0.26, -0.06],
      thickness: 0.1,
      minThickness: 0.22,
    },
  ],
  pa_speaker: [
    {
      // `equipment`'s face band owns `fy * [0.00, 0.30]` (the `equipment` case's `face`); the quarter
      // it is the empty band, and a cone there makes a speaker a horn rather than a wall plate. Its
      // forward face is coplanar with the face band's, but the two occupy disjoint vertical bands, so
      // there is no pair of overlapping faces to flicker.
      name: "cone",
      slot: "equipmentFace",
      accent: "speakerCone",
      along: { offset: 0 },
      vertical: [-0.34, -0.12],
      thickness: 0.25,
    },
  ],
  fire_alarm: [
    {
      // The same band as the speaker's cone, and that is the honest answer: at silhouette level a pull
      // station *is* a wall box with something on its face. Colour does the separating (0xa3251f against
      // the speaker's 0x3d4450); the gong gives it a second read at three metres.
      name: "gong",
      slot: "equipmentFace",
      accent: "alarmGong",
      along: { offset: 0 },
      vertical: [-0.34, -0.12],
      thickness: 0.25,
    },
  ],
  vehicle: [
    {
      // `furniture`'s apron owns `fy * [0.08, 0.20]` at `thick * 0.5` deep and its top slab owns
      // `fy * [0.20, 0.50]` at the record's full thickness (the `furniture` case), so the apron's band is
      // the one stretch of this face with room in front of it. A bar flush with the record's plane there
      // reads as the bucket's bail across the front of the pail; in the empty volume under the apron it
      // would have been a wire in a box.
      name: "bail",
      slot: "furnitureBase",
      accent: "bucketBail",
      along: { offset: 0 },
      vertical: [0.09, 0.19],
      thickness: 0.4,
    },
  ],
  stairwell: [
    {
      // A handrail cannot slope in an axis-aligned grammar, so the stair gets the thing a stair really
      // does have at its bottom: a newel standing over the lowest tread, the one slice of the run where
      // `fy * [-0.30, 0.10]` is empty volume (tread 0's top is at `fy * -0.375`, in the `stair` case's
      // tread loop). Its forward face shares the record's plane with the treads' faces
      // without any pair of them overlapping.
      name: "newel",
      slot: "signPost",
      accent: "stairRail",
      along: { offset: -0.42 },
      vertical: [-0.3, 0.1],
      thickness: 0.16,
    },
  ],
  bus_stop: [],
  planter: [],
  shrub: [],
  bench: [],
  bollard: [],
  generic: [],
};

/** How many detail parts each `kind` contributes. Read from the registry, never written by hand. */
export const PROP_KIND_PART_COUNT: Readonly<Record<string, number>> = Object.fromEntries(
  Object.entries(PROP_KIND_DRESSINGS).map(([kind, dressings]) => [kind, dressings.length]),
);

/** Every `kind` the registry has an answer for — including the entries whose answer is "no parts". */
export const REGISTERED_PROP_KINDS: readonly string[] = Object.keys(PROP_KIND_DRESSINGS);

const NO_DRESSINGS: readonly PropDressingSpec[] = [];

/**
 * The detail parts a record's `kind` asks for.
 *
 * Unknown and missing kinds get an empty list rather than a complaint: ENVD-001 is additive, so a kind
 * nobody has dressed must render exactly as it did before it. The census the packet's exit gate wants
 * lives in `report.unknownKinds`, which `prop-geometry.ts` accumulates from the records themselves
 * rather than from this file's opinion about which kinds exist.
 */
export function dressingsForKind(kind: string | null): readonly PropDressingSpec[] {
  if (kind === null) return NO_DRESSINGS;
  return PROP_KIND_DRESSINGS[kind] ?? NO_DRESSINGS;
}

/** A dressing resolved against one record's extent — the numbers `prop-geometry.ts` turns into a box. */
export interface PlacedDressing {
  /** Offset from the record's bounds centre, on the axis it belongs to. */
  readonly dx: number;
  readonly dy: number;
  readonly dz: number;
  /** Box size, matching `BoxGeometry`'s argument order. */
  readonly sx: number;
  readonly sy: number;
  readonly sz: number;
  /** Final material hex: the dressing's accent, or its slot's colour after the `kind`'s remap. */
  readonly color: number;
}

/**
 * Resolve one dressing against one record's extent.
 *
 * `remap` is {@link module} `./kind-palette`'s `paletteRemapForKind(kind)` result, applied to the
 * dressing's base slot when it names no accent. It is passed in rather than looked up here so this file
 * never has to reach for the record's `kind`, and so the same call site that recolours the base parts
 * recolours the dressings — one seam, one colour decision.
 */
export function placeDressing(
  dressing: PropDressingSpec,
  e: PropExtentShape,
  remap: ReadonlyMap<number, number>,
): PlacedDressing {
  const alongSize = dressingAlongWidth(dressing.along) * e.along;
  const alongOffset = dressing.along.offset * e.along;
  const [lo, hi] = dressing.vertical;
  const thickness = Math.max(dressing.thickness, dressing.minThickness ?? 0) * e.thick;
  const base = PROP_PALETTE[dressing.slot];
  const color =
    dressing.accent === undefined ? (remap.get(base) ?? base) : PROP_KIND_ACCENTS[dressing.accent];

  // The thin-axis offset and size are written out twice rather than spread conditionally because the
  // dressing reaches the record's forward plane: `across()` in `prop-geometry.ts` centres its part on
  // the thin axis, a dressing is flush with one face of it. Both branches carry all six numbers so the
  // return type stays one type.
  if (e.thinX) {
    return {
      dx: e.thick / 2 - thickness / 2,
      dy: ((lo + hi) / 2) * e.fy,
      dz: alongOffset,
      sx: thickness,
      sy: (hi - lo) * e.fy,
      sz: alongSize,
      color,
    };
  }
  return {
    dx: alongOffset,
    dy: ((lo + hi) / 2) * e.fy,
    dz: e.thick / 2 - thickness / 2,
    sx: alongSize,
    sy: (hi - lo) * e.fy,
    sz: thickness,
    color,
  };
}

/**
 * The registry in prose, in `PRO_GEOMETRY_GRAMMAR`'s house style: what each `kind` adds, in the order it
 * emits it. {@link PROP_KIND_VISUAL_NAMES} is this table made checkable; `prop-visuals.test.ts` V-2 fails
 * when the two disagree with what the builders actually place.
 */
export const PROP_KIND_GRAMMAR: Readonly<Record<PropVisualKind, string>> = {
  locker: "two dark reveals on the boundaries between the base grammar's three door leaves",
  door: "one handle plate proud of the leaf's closing edge",
  storage: "one louver band low on the closet's leaf",
  notice_board: "one paper card and one flyer pinned across the board face",
  pa_speaker: "one horn cone in the empty quarter below the equipment face band",
  fire_alarm: "one gong plate in that same band, with the recoloured housing doing the separating",
  vehicle: "one bail bar across the furniture apron band",
  stairwell: "one newel post standing over the lowest tread",
  bus_stop: "nothing — the decoration box fills the whole of a 0.20 m record, so colour carries the banner",
  planter: "nothing — the timber bed is its own record and the planting is the green record standing in it",
  shrub: "nothing — the decoration box is already 0x6fae6b, the green every hedge wants",
  bench: "nothing — a seat record and a backrest record, stacked; colour keeps the seat off its planter",
  bollard: "nothing — one short post, in the painted steel a sign post already wears",
  generic: "nothing — the record's tag is its silhouette, and this is a decision rather than a gap",
};

/**
 * The part names each `kind` emits, written out rather than read back from the registry.
 *
 * Derived from the registry the way `PROP_KIND_PART_COUNT` is, this table could never disagree with it,
 * and V-2 would be asserting that a file equals itself. Spelled by hand, it is the packet's "documented
 * slot set" the builders are measured against.
 */
export const PROP_KIND_VISUAL_NAMES: Readonly<Record<PropVisualKind, readonly string[]>> = {
  locker: ["reveal-a", "reveal-b"],
  door: ["handle"],
  storage: ["louvre"],
  notice_board: ["card", "flyer"],
  pa_speaker: ["cone"],
  fire_alarm: ["gong"],
  vehicle: ["bail"],
  stairwell: ["newel"],
  bus_stop: [],
  planter: [],
  shrub: [],
  bench: [],
  bollard: [],
  generic: [],
};

/** The `kind`s the two shipped packs actually use — V-1 checks the registry against exactly this list. */
export const SHIPPED_PROP_KINDS: readonly PropVisualKind[] = [
  "door",
  "bus_stop",
  "notice_board",
  "pa_speaker",
  "locker",
  "vehicle",
  "fire_alarm",
  "storage",
  "stairwell",
  "planter",
  "shrub",
  "bench",
  "bollard",
  "generic",
];

/**
 * Legal in `packages/content/schemas/prop.schema.json`, absent from the shipped packs.
 *
 * These are the kinds that will start appearing the day Content ships the basement or the roof. They take
 * the unknown-kind path — the base grammar renders them, and `report.unknownKinds` names them — so the
 * gap is a line on the overlay rather than a prop that quietly looks like its tag.
 */
export const UNBUILT_SCHEMA_KINDS: readonly string[] = [
  "food_source",
  "world_sign",
  "safe_zone",
  "bottle_rocket",
  "roof_interaction",
];

/** Does this `kind` have an entry — including the entries whose answer is "no parts"? */
export function isRegisteredKind(kind: string): boolean {
  return Object.prototype.hasOwnProperty.call(PROP_KIND_DRESSINGS, kind);
}

/**
 * The string the overlay prints for a `kind` this registry has never heard of.
 *
 * The one place ENVD-001's exit-gate label is spelled (`prop-visuals:<kind>`); `prop-geometry.ts` puts
 * its output in `report.unknownKinds` and `prop-visuals.test.ts` V-4 asserts the report equals it.
 */
export function unknownKindVisualLabel(kind: string): string {
  return `prop-visuals:${kind}`;
}

