/**
 * Kind-keyed prop palette (ENVD-001).
 *
 * D-750's second sentence: "The palette is keyed by `kind` so the hall reads as a school." WRLD-004's
 * `PROP_PALETTE` is keyed by *role* — `equipment`, `doorPanel`, `signPlate` — which is the right key for a
 * blockout and the wrong key for a corridor, because the pack contains three different `equipment` records
 * (four PA speakers, one fire alarm, one water fountain), two different `door` records (three classroom doors
 * and the janitor closet) and two different `furniture` records (a bench and the mop bucket). Each pair today
 * renders as the same boxes in the same colours, and no amount of primitive grammar fixes that: the shape is
 * already right, the colour is saying "equipment".
 *
 * So this file is a **recolor table, not a palette**. A kind names the base slots it wants and what hex to wear
 * there; `paletteRemapForKind` turns that into a `baseHex → kindHex` map, and `partsForRecord` in
 * `../prop-geometry.ts` looks each base part's colour up in it before the mesh is built. Three consequences of a
 * remap over a second palette:
 *
 *   - `prop-palette.ts` does not change, so WRLD-004's look is inherited rather than re-lit, and its
 *     `PropMaterialCache` still hands out one material per hex;
 *   - a kind cannot invent a colour for a part that does not exist — a slot it names has to be a `PROP_PALETTE`
 *     slot, which the type enforces and `prop-visuals.test.ts` re-checks at runtime;
 *   - a kind with nothing to say (`generic`, `door`, `locker`, `stairwell`) contributes an empty map, which is a
 *     documented answer rather than a missing entry.
 *
 * Dressing parts — the extras in `prop-dressing.ts` — belong to no base grammar, so they take their colours from
 * `PROP_KIND_ACCENTS` below instead of from a remap.
 *
 * The hexes follow `prop-palette.ts`'s vocabulary (flat `#RRGGBB` ints, diffuse, metalness 0) and 06's hallway
 * note: "cool neutrals, black/yellow lockers/signage, graffiti/notebook accents"
 * (`docs/context/06_AUDIO_AND_VISUAL_STYLE.md:209`).
 */

import { PROP_PALETTE, type PropPaletteSlot } from "../prop-palette";

/** The `kind` values the shipped content packs actually use — `prop-dressing.ts` holds the dressing half. */
export type PropVisualKind =
  | "locker"
  | "door"
  | "storage"
  | "notice_board"
  | "pa_speaker"
  | "fire_alarm"
  | "stairwell"
  | "vehicle"
  | "bus_stop"
  | "generic";

/**
 * The base slots each kind recolors, and to what.
 *
 * Four kinds name nothing: `locker`'s teal and `door`'s wood already read as themselves, `stairwell` carries two
 * tones of its own, and `generic` is the "my tag is my shape" case (ED-6). The six that do are the pairs the tag
 * palette cannot tell apart, plus the two 06 asks for in words.
 */
export const PROP_KIND_REMAP: Readonly<Record<PropVisualKind, Partial<Record<PropPaletteSlot, number>>>> = {
  /** Safety red on the housing, so the pull station is not a grey wall box beside the PA speaker's grey. */
  fire_alarm: { equipment: 0xa3251f },
  /** Dark housing, pale horn: the speaker reads as pointing at you, which is what a PA is for. */
  pa_speaker: { equipment: 0x3d4450, equipmentFace: 0xcfd6df },
  /** Painted metal rather than the classroom's wood — the janitor's door is not a classroom's door. */
  storage: { doorPanel: 0x7f8895 },
  /** Cork and paper rather than the shared sign yellow; the yellow moves to the pinned cards. */
  notice_board: { signPlate: 0x8a5a33 },
  /** The mop bucket is galvanised steel on a dark frame, not the bench's warm wood. */
  vehicle: { furniture: 0xdfe4ea, furnitureBase: 0x4a5260 },
  /** 06:209's black/yellow for the north entrance's banner, which the flat green decoration was not. */
  bus_stop: { decoration: 0x1f242c },
  locker: {},
  door: {},
  stairwell: {},
  generic: {},
};

/** The colours only dressing parts wear.
 *
 * These are deliberately *not* `PROP_PALETTE` slots: a locker's shadow gap is not a thing any other prop in the
 * school wears, and promoting it into the base palette would let a future tag grammar reach for it and start
 * naming locker seams on a staircase.
 */
export const PROP_KIND_ACCENTS = {
  /** Near-black seam between locker leaves — 06:209's black accent on a cool-neutral bank. */
  lockerGap: 0x1b3b42,
  /** Paper white and note yellow: 06's "paper whites" and its yellow signage accent. */
  cardPaper: 0xf3f0e6,
  cardFlyer: 0xf2c14e,
  /** The cone in front of the (already pale) face band, one step brighter so it separates from it. */
  speakerCone: 0xe6ebf1,
  /** The gong / pull-stroke plate in front of the red housing. */
  alarmGong: 0xe8503f,
  /** The bucket's bail, one step darker than its own recoloured base. */
  bucketBail: 0x39404b,
  /** Handrail against the stair's two grey tones. */
  stairRail: 0x2b303a,
  /**
   * The banner stripe on the blacked-out bus-stop panel.
   *
   * Reserved: `bus_stop`'s dressing list is empty (`prop-dressing.ts` explains why a 0.20 m record cannot
   * hold a stripe), so nothing wears this hex yet. It is the colour the deferred stripe is supposed to
   * arrive in, and it is deliberately the same yellow as `PROP_PALETTE.signPlate` so bringing that
   * dressing back cannot add a colour to a zone's material batch.
   */
  bannerYellow: 0xf2c14e,
} as const;

export type PropKindAccent = keyof typeof PROP_KIND_ACCENTS;

/**
 * How many colours this layer can put into a zone's material cache that `PROP_PALETTE` does not already
 * own — the census `test/boot-content.test.ts` quotes when it bounds a zone's material count.
 *
 * Up to ENVD-001 every prop part wore a base slot, so "a zone holds at most 17 materials" was both true
 * and the reason a cross-zone fade cannot travel through a material two zone roots share. Kind colouring
 * breaks the first half on purpose — D-750 keys the palette by `kind` — and a guard that asserted 17
 * would then only be a fact about WRLD-004. The claim worth keeping is that a zone's materials are bounded
 * by the palette plus every colour this file is *allowed* to introduce, so a runaway kind still trips it.
 * Counted from the two tables rather than typed in, so it moves with the palette instead of drifting.
 */
export const KIND_PALETTE_SLOTS: number = (() => {
  const base = new Set<number>(Object.values(PROP_PALETTE));
  const extra = new Set<number>();
  for (const slots of Object.values(PROP_KIND_REMAP)) {
    const hexes: readonly (number | undefined)[] = Object.values(slots);
    for (const hex of hexes) {
      if (hex !== undefined && !base.has(hex)) extra.add(hex);
    }
  }
  for (const hex of Object.values(PROP_KIND_ACCENTS)) {
    if (!base.has(hex)) extra.add(hex);
  }
  return extra.size;
})();

/** The base slots one kind recolors — the census `prop-visuals.test.ts` reads. */
export function paletteSlotsForKind(kind: PropVisualKind): readonly string[] {
  return Object.keys(PROP_KIND_REMAP[kind]);
}

const EMPTY_REMAP: ReadonlyMap<number, number> = new Map<number, number>();

/** The remap cache: one `Map` per kind, built on first use and shared for the process. */
const remapCache = new Map<string, ReadonlyMap<number, number>>();

/**
 * `baseHex → kindHex` for one kind, in the shape `buildPropGeometry` applies.
 *
 * Keyed by hex rather than slot because that is what a `PartSpec` carries: the base grammar resolves its slot
 * names to hexes inside `partsForTag`, and this file is not going to reach back in and change that. The base
 * hexes are distinct across `PROP_PALETTE` (asserted in `prop-visuals.test.ts`), so a hex identifies its slot
 * unambiguously and a remap can never colour two different roles by accident.
 *
 * `null` (a record with no `kind`) and any unregistered kind get the empty map, which is the fallback the row's
 * exit gate describes: no dressing, no recolor, and the census in `report.unknownKinds` says so.
 */
export function paletteRemapForKind(kind: string | null): ReadonlyMap<number, number> {
  if (kind === null) return EMPTY_REMAP;
  const cached = remapCache.get(kind);
  if (cached) return cached;
  const overrides = (PROP_KIND_REMAP as Readonly<Record<string, Partial<Record<PropPaletteSlot, number>>>>)[kind];
  const remap = new Map<number, number>();
  if (overrides !== undefined) {
    for (const [slot, hex] of Object.entries(overrides)) {
      const base = PROP_PALETTE[slot as PropPaletteSlot];
      if (base !== undefined && base !== hex) remap.set(base, hex);
    }
  }
  remapCache.set(kind, remap);
  return remap;
}

