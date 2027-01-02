/**
 * ENVD-001: the per-`kind` visual layer, measured rather than asserted in prose.
 *
 * `docs/packets/ENVD-001.md`'s exit-gate table numbers its verification rows V-1 … V-8; seven of them are
 * this file, and the eighth (the budget arithmetic) lives beside the histograms it moves, in
 * `../budgets.test.ts`. The mapping, so a reviewer can walk the table without guessing which file holds
 * which claim:
 *
 *  - **V-1** every shipped `kind` resolves, and the registry's key set *equals* the shipped list.
 *  - **V-2** each `kind` emits exactly the documented part names, in the documented count, on every aspect
 *    ratio WRLD-004 measures a tag against.
 *  - **V-3** a `kind` the registry has never heard of renders its tag's parts untouched — the list
 *    `NO_PROP_KIND_VISUALS` would have produced, which here is `partsForTag`'s own output.
 *  - **V-4** three records sharing one unknown `kind` produce one `prop-visuals:<kind>` entry, verbatim.
 *  - **V-5** the recolour only ever names real `PROP_PALETTE` slots, says nothing about `generic`/`null`/
 *    unknown, and separates `pa_speaker` from `fire_alarm` by colour where the tag palette could not.
 *  - **V-6** every dressing, on three synthetic aspect ratios *and* the shipped pack's real record sizes,
 *    passes `partStaysInBounds`; a built batch reports `outOfBounds === []`.
 *  - **V-7** `generic` resolves and adds nothing — no part, no recolour, and deliberately no census entry.
 *
 * The `kind` and size tables below are written by hand, not read from the pack, because
 * `packages/render-three` may not import `@rbr2/content` (ESLint `SHARED_ONLY`) — the same reason
 * `budgets.test.ts` hand-writes its tag histogram. `test/boot-content.test.ts` reads the records
 * themselves against the same part-count table, so a Content change that outgrows this census moves the
 * integration test, and the pair of files is what makes "all ten kinds are dressed" a checkable sentence.
 */
import { readFileSync } from "node:fs";

import { describe, expect, it } from "vitest";

import {
  buildPropGeometry,
  type Extent,
  parseZonePropRecord,
  partStaysInBounds,
  partsForRecord,
  partsForTag,
  PROPART_COUNT_BY_TAG,
  type ZonePropRecord,
} from "../prop-geometry";
import { PROP_PALETTE, type PropPaletteSlot } from "../prop-palette";
import {
  KIND_PALETTE_SLOTS,
  paletteRemapForKind,
  PROP_KIND_ACCENTS,
  PROP_KIND_REMAP,
  type PropVisualKind,
} from "./kind-palette";
import {
  dressingsForKind,
  dressingAlongWidth,
  isRegisteredKind,
  placeDressing,
  PROP_KIND_DRESSINGS,
  PROP_KIND_GRAMMAR,
  PROP_KIND_PART_COUNT,
  PROP_KIND_VISUAL_NAMES,
  type PropDressingSpec,
  REGISTERED_PROP_KINDS,
  SHIPPED_PROP_KINDS,
  unknownKindVisualLabel,
  UNBUILT_SCHEMA_KINDS,
} from "./prop-dressing";

/**
 * Registry lookups that fail loudly instead of reading `undefined`.
 *
 * The tables are keyed loosely on purpose — `PROP_KIND_PART_COUNT` is derived from the registry and read with
 * whatever a record's `kind` field happens to carry — so a test that indexed them directly would silently
 * count a typo as zero parts. These three are the difference between a census that quietly stops counting and
 * one that names the entry that went missing.
 */
function dressingsOf(kind: string): readonly PropDressingSpec[] {
  const dressings = PROP_KIND_DRESSINGS[kind];
  if (dressings === undefined) throw new Error(`PROP_KIND_DRESSINGS has no entry for "${kind}"`);
  return dressings;
}

function partCountOf(kind: string): number {
  const count = PROP_KIND_PART_COUNT[kind];
  if (count === undefined) throw new Error(`PROP_KIND_PART_COUNT has no entry for "${kind}"`);
  return count;
}

function namesOf(kind: string): readonly string[] {
  const names = PROP_KIND_VISUAL_NAMES[kind as PropVisualKind];
  if (names === undefined) throw new Error(`PROP_KIND_VISUAL_NAMES has no entry for "${kind}"`);
  return names;
}

/**
 * The `semanticTag` each shipped `kind` arrives on.
 *
 * Not redundant with the registry: it is the pairing the whole design rests on — `pa_speaker` and
 * `fire_alarm` are both `equipment`, which is exactly why a recolour is needed to tell them apart.
 */
const KIND_TAGS: Readonly<Record<PropVisualKind, string>> = {
  locker: "locker",
  door: "door",
  storage: "door",
  notice_board: "sign",
  pa_speaker: "equipment",
  fire_alarm: "equipment",
  stairwell: "stair",
  vehicle: "furniture",
  bus_stop: "decoration",
  planter: "decoration",
  shrub: "decoration",
  bench: "decoration",
  bollard: "decoration",
  generic: "wall",
};

/** One record, standing on the floor and centred on x/z — what `extentOf` wants to read. */
function rawRecord(
  kind: string | null,
  semanticTag: string,
  fx: number,
  fy: number,
  fz: number,
  id: string,
): Record<string, unknown> {
  return {
    id,
    zoneId: "zone.hallway_north_1",
    kind,
    semanticTag,
    position: { x: 0, y: 0, z: 0 },
    bounds: { min: { x: -fx / 2, y: 0, z: -fz / 2 }, max: { x: fx / 2, y: fy, z: fz / 2 } },
    orientation: { yawRadians: 0 },
  };
}

function record(
  kind: string | null,
  semanticTag: string,
  fx: number,
  fy: number,
  fz: number,
  id = "prop.test.1",
): ZonePropRecord {
  const parsed = parseZonePropRecord(rawRecord(kind, semanticTag, fx, fy, fz, id));
  if (parsed.ok === false) throw new Error(`test record was rejected: ${parsed.reason}`);
  return parsed.record;
}

/**
 * `extentOf` is module-private, so the tests rebuild the same numbers.
 *
 * Deliberately a copy of `prop-geometry.ts`'s one rule (`thinX = fx <= fz`) rather than a looser shape: if
 * that rule changes, every dressing bounds check here is supposed to go red until the table is re-measured
 * against it.
 */
function extentOfSizes(fx: number, fy: number, fz: number): Extent {
  const thinX = fx <= fz;
  return { fx, fy, fz, thinX, along: thinX ? fz : fx, thick: thinX ? fx : fz };
}

/**
 * The three aspect ratios `prop-geometry.test.ts` measures every tag against, as `fx/fy/fz` in metres:
 * thin along x, thin along z, and a cube.
 */
const ASPECT_SIZES: readonly (readonly [number, number, number])[] = [
  [0.2, 2.1, 2.0],
  [2.0, 2.1, 0.2],
  [0.5, 1.0, 0.5],
];

/**
 * The shipped pack's real record sizes per `kind` — the smallest and the largest extent it ships.
 *
 * Hand-transcribed from `packages/content/json/props/{north_entrance,hallway_north_1}.json`. Extremes are
 * the pair worth measuring because they are the two ways a proportional dressing fails: on the small record
 * `minThickness` floors a part outward, on the large one a fraction of `along` is several metres.
 */
const SHIPPED_SIZES: readonly {
  kind: PropVisualKind;
  tag: string;
  id: string;
  size: readonly [number, number, number];
}[] = [
  { kind: "locker", tag: "locker", id: "prop.locker.hallway_north_1_a", size: [0.5, 1.9, 1.0] },
  { kind: "locker", tag: "locker", id: "prop.locker.bank_hallway_north_1_west_4", size: [0.5, 1.9, 11.5] },
  { kind: "door", tag: "door", id: "prop.door.classroom_104", size: [0.15, 2.1, 2.0] },
  { kind: "door", tag: "door", id: "prop.door.north_entrance_main", size: [3.2, 2.6, 0.4] },
  { kind: "storage", tag: "door", id: "prop.storage.janitor_closet_1", size: [0.5, 2.1, 2.0] },
  { kind: "notice_board", tag: "sign", id: "prop.notice_board.hallway_north_1", size: [0.1, 1.2, 2.0] },
  { kind: "notice_board", tag: "sign", id: "prop.notice_board.north_01", size: [0.4, 1.2, 1.6] },
  { kind: "pa_speaker", tag: "equipment", id: "prop.pa_speaker.hallway_north_01", size: [0.2, 0.3, 0.3] },
  { kind: "pa_speaker", tag: "equipment", id: "prop.pa_speaker.north_01", size: [0.4, 0.4, 0.4] },
  { kind: "fire_alarm", tag: "equipment", id: "prop.fire_alarm.basic", size: [0.2, 0.4, 0.4] },
  { kind: "stairwell", tag: "stair", id: "prop.stairwell.north_1", size: [1.0, 3.4, 2.0] },
  { kind: "vehicle", tag: "furniture", id: "prop.vehicle.mop_bucket_hallway_01", size: [0.6, 0.85, 0.6] },
  { kind: "bus_stop", tag: "decoration", id: "prop.bus_stop.north_01", size: [6.0, 0.2, 3.0] },
  // VIS-003's courtyard pack: the pair of each shape at its ends, plus the hedge's and the backrest's
  // extremes — a planter and a bollard are the smallest records the entrance now ships.
  { kind: "planter", tag: "decoration", id: "prop.planter.north_west", size: [1.4, 0.6, 1.4] },
  { kind: "shrub", tag: "decoration", id: "prop.shrub.north_west", size: [1.0, 0.8, 1.0] },
  { kind: "shrub", tag: "decoration", id: "prop.shrub.hedge_west", size: [1.2, 0.9, 8.0] },
  { kind: "bench", tag: "decoration", id: "prop.bench.north_east", size: [1.8, 0.45, 0.7] },
  { kind: "bench", tag: "decoration", id: "prop.bench.north_east_back", size: [1.8, 0.45, 0.1] },
  { kind: "bollard", tag: "decoration", id: "prop.bollard.north_west", size: [0.2, 0.9, 0.2] },
  { kind: "generic", tag: "wall", id: "prop.wall.north_entrance_perimeter_east", size: [0.2, 2.8, 33.8] },
  { kind: "generic", tag: "floor", id: "prop.floor.hallway_north_1_slab_west", size: [0.15, 0.2, 0.6] },
];

/** Every extent a dressing is measured on: the three aspect ratios and every shipped record size. */
const ALL_EXTENTS: readonly Extent[] = [
  ...ASPECT_SIZES.map(([fx, fy, fz]) => extentOfSizes(fx, fy, fz)),
  ...SHIPPED_SIZES.map(({ size: [fx, fy, fz] }) => extentOfSizes(fx, fy, fz)),
];

describe("the dressing registry's census (ENVD-001 V-1)", () => {
  it("answers every shipped kind, and exactly those kinds", () => {
    // The registry's key set *is* the shipped list: no builder exists for a kind the packs do not use, and
    // no shipped kind is missing from it.
    expect([...REGISTERED_PROP_KINDS].sort()).toEqual([...SHIPPED_PROP_KINDS].sort());
    for (const kind of SHIPPED_PROP_KINDS) {
      // "resolves non-null": `bus_stop` and `generic` resolve too — to a list that is empty on purpose.
      expect(PROP_KIND_DRESSINGS[kind], kind).toBeDefined();
      expect(dressingsForKind(kind), kind).toBeInstanceOf(Array);
      expect(isRegisteredKind(kind), kind).toBe(true);
    }
    // Legal in the schema, unbuilt: these take the unknown path, not a silent `undefined`.
    for (const kind of UNBUILT_SCHEMA_KINDS) {
      expect(isRegisteredKind(kind), kind).toBe(false);
      expect(dressingsForKind(kind), kind).toEqual([]);
    }
    expect(SHIPPED_PROP_KINDS).toHaveLength(14);
    expect(UNBUILT_SCHEMA_KINDS).toHaveLength(5);
  });

  it("emits the documented part names at the documented count, on every aspect ratio (V-2)", () => {
    for (const kind of SHIPPED_PROP_KINDS) {
      const names = dressingsOf(kind).map((dressing) => dressing.name);
      // The hand-written table is the claim, the registry is the fact; V-2 is the difference between them.
      expect(names, kind).toEqual([...namesOf(kind)]);
      expect(partCountOf(kind), kind).toBe(names.length);
      expect(PROP_KIND_GRAMMAR[kind].length, kind).toBeGreaterThan(0);

      for (const [fx, fy, fz] of ASPECT_SIZES) {
        const tag = KIND_TAGS[kind];
        const built = record(kind, tag, fx, fy, fz);
        const base = partsForTag(built);
        const parts = partsForRecord(built);
        expect(parts, `${kind} at ${String(fx)}×${String(fy)}×${String(fz)}`).toHaveLength(
          base.length + names.length,
        );
        // The names are stable and carry the tag they were appended to, so a report line still says which
        // record shape produced it.
        expect(parts.slice(base.length).map((part) => part.name), kind).toEqual(
          names.map((name) => `${tag}_${name}`),
        );
      }
    }
  });

  it("keeps every dressing inside its own along-band and vertical band", () => {
    for (const kind of SHIPPED_PROP_KINDS) {
      for (const dressing of dressingsOf(kind)) {
        const label = `${kind}.${dressing.name}`;
        const { offset, width } = dressing.along;
        expect(Math.abs(offset), label).toBeLessThan(0.5);
        // The derived default is half the room the record leaves, so an unstated width cannot breach it.
        expect(Math.abs(offset) + (width ?? dressingAlongWidth(dressing.along)) / 2, label).toBeLessThanOrEqual(
          0.5 + 1e-12,
        );
        const [lo, hi] = dressing.vertical;
        expect(lo, label).toBeGreaterThanOrEqual(-0.5);
        expect(hi, label).toBeLessThanOrEqual(0.5);
        expect(hi, label).toBeGreaterThan(lo);
        expect(dressing.thickness, label).toBeGreaterThan(0);
        expect(dressing.thickness, label).toBeLessThanOrEqual(1);
      }
    }
  });
});

describe("the unknown-kind path (ENVD-001 V-3, V-4)", () => {
  it("renders an unknown kind as its tag, with nothing recoloured", () => {
    for (const kind of UNBUILT_SCHEMA_KINDS) {
      const built = record(kind, "equipment", 0.4, 0.4, 0.4, `prop.test.${kind}`);
      // This is the `NO_PROP_KIND_VISUALS` comparison: no dressing appended, no base slot recoloured, so
      // the dressed list is *the same list* the tag grammar returns.
      expect([...partsForRecord(built)], kind).toEqual([...partsForTag(built)]);
      expect(paletteRemapForKind(kind), kind).toEqual(new Map());
      expect(partsForRecord(built), kind).toHaveLength(PROPART_COUNT_BY_TAG.equipment);
    }
    // For a tag the grammar does not model either, the fallback is literally the one box WRLD-004 draws.
    const unmodelled = record("food_source", "bannister", 0.2, 1.0, 0.2, "prop.test.bannister");
    expect(partsForRecord(unmodelled).map((part) => part.name)).toEqual(["body"]);
    expect(partsForRecord(unmodelled)[0]?.color).toBe(PROP_PALETTE.generic);
  });

  it("reports one labelled entry for three records sharing one unknown kind", () => {
    // Raw records, not parsed ones: `buildPropGeometry` validates its input, and a `ZonePropRecord` is not
    // the shape it accepts (`boundsMin`/`boundsMax` rather than `bounds`) — feeding it parsed records would
    // have this test assert the unplaceable path while looking like it asserted the unknown-kind path.
    const records = [0, 1, 2].map((n) =>
      rawRecord("roof_interaction", "equipment", 0.4, 0.4, 0.4, `prop.test.roof.${String(n)}`),
    );
    const built = buildPropGeometry(records, { zoneId: "zone.hallway_north_1" });
    try {
      // Once, not three times — and in the packet's own words, not a bare kind string.
      expect(built.report.unknownKinds).toEqual([unknownKindVisualLabel("roof_interaction")]);
      expect(built.report.unknownKinds).toEqual(["prop-visuals:roof_interaction"]);
      expect(built.report.props).toBe(3);
      expect(built.report.parts).toBe(3 * PROPART_COUNT_BY_TAG.equipment);
      // Undressed, and sharing what it shares: nine parts come out of three records, but only three
      // distinct sizes, so the geometry cache holds one box per part *shape* rather than one per mesh —
      // and the unknown kind adds neither a part nor a resident geometry, which is what "renders exactly
      // as it did before ENVD-001" means once it is in the report.
      expect(built.report.geometries).toBe(PROPART_COUNT_BY_TAG.equipment);
      expect(built.report.outOfBounds).toEqual([]);
    } finally {
      built.dispose();
    }
  });

  it("says nothing about a record with no kind at all", () => {
    const noKind = record(null, "equipment", 0.4, 0.4, 0.4, "prop.test.nokind");
    expect([...partsForRecord(noKind)]).toEqual([...partsForTag(noKind)]);
    const built = buildPropGeometry([
      rawRecord(null, "equipment", 0.4, 0.4, 0.4, "prop.test.nokind"),
    ]);
    try {
      // Placed, and silent: a record with no `kind` is WRLD-004's, not a gap in this registry.
      expect(built.report.props).toBe(1);
      expect(built.report.unknownKinds).toEqual([]);
    } finally {
      built.dispose();
    }
  });
});

describe("the kind recolour (ENVD-001 V-5)", () => {
  const baseSlots = new Set<number>(Object.values(PROP_PALETTE));

  it("only ever names a real PROP_PALETTE slot, and only within its own census", () => {
    const introduced = new Set<number>();
    for (const kind of SHIPPED_PROP_KINDS) {
      const remap = paletteRemapForKind(kind);
      for (const [from, to] of remap) {
        // A kind cannot invent a colour for a part that does not exist: the key has to be a base slot.
        expect(baseSlots.has(from), `${kind} from ${from.toString(16)}`).toBe(true);
        expect(to === from, `${kind} ${from.toString(16)} → ${to.toString(16)}`).toBe(false);
        introduced.add(to);
      }
    }
    // The bound `boot-content.test.ts` uses: every colour this layer may add, counted from the tables.
    expect(introduced.size).toBeLessThanOrEqual(KIND_PALETTE_SLOTS);
    expect(KIND_PALETTE_SLOTS).toBe(14);
    expect(baseSlots.size).toBe(17);
    // Nine of the fourteen kinds have something to say; five answer "nothing", which is a decision (ED-6,
    // and VIS-003's hedge, which arrives on the green it wants).
    const speaking = SHIPPED_PROP_KINDS.filter((kind) => paletteRemapForKind(kind).size > 0);
    expect(speaking.sort()).toEqual(
      [
        "bench",
        "bollard",
        "bus_stop",
        "fire_alarm",
        "notice_board",
        "pa_speaker",
        "planter",
        "storage",
        "vehicle",
      ].sort(),
    );
  });

  it("says nothing for generic, for the kinds already in their own colour, and for null", () => {
    for (const kind of ["generic", "locker", "door", "stairwell", "shrub", ...UNBUILT_SCHEMA_KINDS]) {
      expect(paletteRemapForKind(kind), kind).toEqual(new Map());
    }
    expect(paletteRemapForKind(null)).toEqual(new Map());
  });

  it("keys the remap by kind and keeps the accents out of the base palette", () => {
    // The recolor table is addressed by `kind`, one entry per shipped kind — no entry for a kind the
    // packs do not use, which is what makes `paletteRemapForKind` safe to call with any string.
    expect(Object.keys(PROP_KIND_REMAP).sort()).toEqual([...SHIPPED_PROP_KINDS].sort());
    const slotNames = new Set<string>(Object.keys(PROP_PALETTE) as PropPaletteSlot[]);
    for (const [kind, slots] of Object.entries(PROP_KIND_REMAP)) {
      for (const slot of Object.keys(slots)) {
        // The type already enforces this; the runtime check is here because the map is read as hexes.
        expect(slotNames.has(slot), `${kind}.${slot}`).toBe(true);
      }
    }
    // Dressing colours are deliberately *not* base slots, or a future tag grammar could start naming
    // locker seams on a staircase. The two exceptions are the note-yellow `cardFlyer` and the reserved
    // `bannerYellow`, both aliased to the signage yellow already in the pack — so neither can add a colour
    // to a zone's material batch, and the deferred `bus_stop` stripe arrives colour-neutral too.
    const baseColours = new Set<number>(Object.values(PROP_PALETTE));
    const aliased = Object.entries(PROP_KIND_ACCENTS).filter(([, hex]) => baseColours.has(hex));
    expect(aliased.map(([name]) => name).sort()).toEqual(["bannerYellow", "cardFlyer"]);
    for (const [, hex] of aliased) expect(hex).toBe(PROP_PALETTE.signPlate);
  });

  it("separates the pairs the tag palette could not", () => {
    // Two `equipment` records, three PA speakers and a fire alarm among them, previously identical.
    const speaker = partsForRecord(record("pa_speaker", "equipment", 0.4, 0.4, 0.4, "prop.test.pa"));
    const alarm = partsForRecord(record("fire_alarm", "equipment", 0.4, 0.4, 0.4, "prop.test.alarm"));
    const plain = partsForTag(record(null, "equipment", 0.4, 0.4, 0.4, "prop.test.plain"));
    expect(speaker.map((part) => part.color)).not.toEqual(alarm.map((part) => part.color));
    for (const [kind, colours] of [
      ["pa_speaker", speaker],
      ["fire_alarm", alarm],
    ] as const) {
      // Recolour only: the base silhouette and its part names are WRLD-004's, untouched by ENVD-001, and
      // the kind's own detail parts are appended after them under the tag they were dressed onto.
      expect(colours.slice(0, plain.length).map((part) => part.name), kind).toEqual(
        plain.map((part) => part.name),
      );
      expect(colours.slice(plain.length).map((part) => part.name), kind).toEqual(
        PROP_KIND_VISUAL_NAMES[kind].map((name) => `equipment_${name}`),
      );
      // Every base part moved, so no part of either still wears the shared `equipment` grey.
      expect(colours.every((part) => part.color !== PROP_PALETTE.equipment), kind).toBe(true);
    }
    // Two `door` records: the classroom's wood against the janitor's painted metal.
    const closet = partsForRecord(record("storage", "door", 0.5, 2.1, 2.0, "prop.test.closet"));
    const classroom = partsForTag(record(null, "door", 0.5, 2.1, 2.0, "prop.test.class"));
    expect(closet.map((part) => part.color)).not.toEqual(classroom.map((part) => part.color));
    // The banner, which the flat green `decoration` box was not.
    const banner = partsForRecord(record("bus_stop", "decoration", 6.0, 0.2, 3.0, "prop.test.banner"));
    expect(banner).toHaveLength(1);
    expect(banner[0]?.color).not.toBe(PROP_PALETTE.decoration);
  });
});

/** One `kind`'s dressings resolved against one extent, ready for `partStaysInBounds`. */
function placedDressings(kind: PropVisualKind, e: Extent) {
  const remap = paletteRemapForKind(kind);
  return dressingsOf(kind).map((dressing) => {
    const placed = placeDressing(dressing, e, remap);
    return { dressing, placed, spec: { name: dressing.name, ...placed } };
  });
}

describe("dressing bounds (ENVD-001 V-6)", () => {
  it("keeps every dressing inside its record's AABB on every extent", () => {
    for (const kind of SHIPPED_PROP_KINDS) {
      for (const e of ALL_EXTENTS) {
        const size = `${String(e.fx)}×${String(e.fy)}×${String(e.fz)}`;
        for (const { dressing, spec } of placedDressings(kind, e)) {
          expect(partStaysInBounds(spec, e), `${kind}.${dressing.name} at ${size}`).toBe(true);
        }
      }
    }
  });

  it("never carries a part through the record's face or its top and bottom", () => {
    // `partStaysInBounds` checks all three axes; this states the two that matter to a dressing separately,
    // because a dressing's whole job is to sit proud of a face and the failure mode is punching through it.
    for (const kind of SHIPPED_PROP_KINDS) {
      for (const e of ALL_EXTENTS) {
        const label = `${kind} at ${String(e.fx)}×${String(e.fy)}×${String(e.fz)}`;
        for (const { dressing, placed } of placedDressings(kind, e)) {
          const proud = e.thinX
            ? Math.abs(placed.dx) + placed.sx / 2
            : Math.abs(placed.dz) + placed.sz / 2;
          expect(proud, `${kind}.${dressing.name} proud of ${label}`).toBeLessThanOrEqual(
            e.thick / 2 + 1e-9,
          );
          const tall = Math.abs(placed.dy) + placed.sy / 2;
          expect(tall, `${kind}.${dressing.name} vertical on ${label}`).toBeLessThanOrEqual(
            e.fy / 2 + 1e-9,
          );
        }
      }
    }
  });

  it("builds the shipped pack's record sizes with nothing out of bounds and nothing unknown", () => {
    const raw = SHIPPED_SIZES.map(({ kind, tag, id, size: [fx, fy, fz] }) =>
      rawRecord(kind, tag, fx, fy, fz, id),
    );
    const built = buildPropGeometry(raw, { zoneId: "zone.hallway_north_1" });
    try {
      expect(built.report.props).toBe(SHIPPED_SIZES.length);
      // The exit gate's sentence, on real content shapes rather than on synthetic ones.
      expect(built.report.outOfBounds).toEqual([]);
      expect(built.report.unknownKinds).toEqual([]);
      const expected = SHIPPED_SIZES.reduce(
        (total, { kind, tag, id, size: [fx, fy, fz] }) =>
          total + partsForRecord(record(kind, tag, fx, fy, fz, id)).length,
        0,
      );
      // 68: the twenty-one shipped extents at the counts in `PROPART_COUNT_BY_TAG` plus their dressings.
      expect(built.report.parts).toBe(expected);
      expect(expected).toBe(68);
      // One material per distinct hex, and the batch's own count is the census's bound: 17 base slots plus
      // every colour this layer is allowed to introduce. A runaway kind still trips this.
      const colours = new Set<number>();
      for (const { kind, tag, id, size: [fx, fy, fz] } of SHIPPED_SIZES) {
        for (const part of partsForRecord(record(kind, tag, fx, fy, fz, id))) colours.add(part.color);
      }
      expect(built.report.materials).toBe(colours.size);
      expect(colours.size).toBeLessThanOrEqual(Object.keys(PROP_PALETTE).length + KIND_PALETTE_SLOTS);
      // Geometry is shared per distinct size, so fifteen records cannot mean sixty-two boxes resident.
      expect(built.report.geometries).toBeLessThan(built.report.parts);
    } finally {
      built.dispose();
    }
  });
});

describe("generic is an answer, not a gap (ENVD-001 V-7, ED-6)", () => {
  it("resolves to the tag's own parts, uncoloured and undressed", () => {
    for (const tag of ["wall", "floor"]) {
      const built = record("generic", tag, 0.2, 2.8, 33.8, `prop.test.generic.${tag}`);
      expect([...partsForRecord(built)], tag).toEqual([...partsForTag(built)]);
      expect(paletteRemapForKind("generic"), tag).toEqual(new Map());
    }
    expect(PROP_KIND_DRESSINGS.generic).toEqual([]);
    expect(PROP_KIND_VISUAL_NAMES.generic).toEqual([]);
    expect(PROP_KIND_PART_COUNT.generic).toBe(0);
    // The prose entry is what makes the empty list a decision rather than an omission.
    expect(PROP_KIND_GRAMMAR.generic.length).toBeGreaterThan(0);
  });

  it("keeps 28 generic records out of the unknown census", () => {
    const raw = [
      rawRecord("generic", "wall", 0.2, 2.8, 33.8, "prop.test.generic.wall"),
      rawRecord("generic", "floor", 0.15, 0.2, 0.6, "prop.test.generic.floor"),
      rawRecord("bus_stop", "decoration", 6.0, 0.2, 3.0, "prop.test.busstop"),
      rawRecord("safe_zone", "equipment", 0.4, 0.4, 0.4, "prop.test.safe"),
    ];
    const built = buildPropGeometry(raw);
    try {
      // Only the genuinely missing kind is listed — the two empty-by-decision kinds are not.
      expect(built.report.unknownKinds).toEqual(["prop-visuals:safe_zone"]);
      expect(built.report.parts).toBe(1 + 2 + 1 + PROPART_COUNT_BY_TAG.equipment);
    } finally {
      built.dispose();
    }
  });

});

describe("one-way imports and one composition (ENVD-001 ED-8, D3)", () => {
  it("keeps the imports one-way and the composition in one place", () => {
    // ED-8: `props/**` takes values from `../prop-palette` and colour from nowhere else, and the dependency runs
    // *into* `./kind-palette` — never back out to `../prop-geometry`. ESLint's boundary rules police `@rbr2/*`
    // crossings and say nothing about a cycle inside one package, so the direction is asserted in source text.
    const importsOf = (file: string): string[] =>
      [...readFileSync(new URL(file, import.meta.url), "utf8").matchAll(/from "([^"]+)"/g)].flatMap(
        (match) => (match[1] === undefined ? [] : [match[1]]),
      );
    // `prop-dressing.ts` reads colour from `kind-palette.ts` and shape from nobody — it declares its own
    // `PropExtentShape`, so a dressing is measurable without a renderer or `prop-geometry.ts`'s `Extent`.
    expect(importsOf("./prop-dressing.ts")).toEqual(["../prop-palette", "./kind-palette"]);
    expect(importsOf("./kind-palette.ts")).toEqual(["../prop-palette"]);
    for (const file of ["./prop-dressing.ts", "./kind-palette.ts"]) {
      // Both files name `three` and `@rbr2/content` in prose, so the import list — not `toContain` — is what says
      // they are absent.
      expect(importsOf(file).filter((from) => from === "three" || from.startsWith("@rbr2/")), file).toEqual([]);
      // D3's last clause: the base grammar and the composition each have one home. A second concat beside them would
      // be the fifth thing to update when a kind is added, and it would keep passing its own tests while the scene
      // dressed nothing.
      const source = readFileSync(new URL(file, import.meta.url), "utf8");
      expect(source).not.toContain("function partsForTag");
      expect(source).not.toContain("function partsForRecord");
    }
    expect(importsOf("../prop-geometry.ts")).toContain("./props/prop-dressing");
    expect(importsOf("../prop-geometry.ts")).toContain("./props/kind-palette");
  });
});
