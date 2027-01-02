/**
 * Which room a zone's tags mean (AMB-001, D-904).
 *
 * Two things are under test here, and the second is the one that could silently rot:
 *  1. the selection table — a tag list in, one recipe out, with the named `ambience:` vocabulary beating the
 *     fallback vocabularies, and a hallway beating a doorway, because the pack's own records carry both kinds of tag
 *     (`zone.hallway_north_1` → `hallway, primary_route, locker_bank, patrol_route`; `zone.north_entrance` →
 *     `entrance, exterior, morning_arrival`);
 *  2. the claim that AUD-002's hallway was *kept*, not rewritten. `hallwayBedRecipe()` re-expresses
 *     `music/ambience.ts` as data, and the only proof that counts is that both generate the same notes for every bar
 *     of a loop. If somebody later "tidies" one of them, this is the test that says which one moved.
 *
 * Nothing here builds a graph — `audio-adapter.test.ts` covers what the adapter does with a recipe. This file is
 * about the vocabulary, which is the part a designer edits through JSON and never sees a type checker.
 */

import { describe, expect, it } from "vitest";
import { AMBIENCE_TABLE, ambienceBarForLoop } from "./ambience";
import {
  AMBIENCE_TAG_PREFIX,
  ENTRANCE_AMBIENCE,
  ENTRANCE_AMBIENCE_RECIPE_ID,
  ENTRANCE_ZONE_TAGS,
  HALLWAY_AMBIENCE,
  HALLWAY_AMBIENCE_RECIPE_ID,
  HALLWAY_ZONE_TAGS,
  OUTDOOR_AMBIENCE,
  OUTDOOR_AMBIENCE_RECIPE_ID,
  OUTDOOR_ZONE_TAGS,
  SCHOOL_DEFAULT_AMBIENCE_RECIPE,
  ZONE_AMBIENCE_RECIPES,
  ambienceRecipeForZoneTags,
  hallwayBedRecipe,
  zoneAmbienceBarFor,
  zoneAmbienceTableFor,
  type ZoneAmbienceRecipe,
} from "./zone-ambience";

/** The room a tag list resolves to, spelled so the assertion reads like the rule. */
const roomFor = (tags: readonly unknown[] | null | undefined): ZoneAmbienceRecipe => ambienceRecipeForZoneTags(tags);

describe("the ambience: vocabulary", () => {
  it("names each of the three rooms and gets that room", () => {
    expect(roomFor([`${AMBIENCE_TAG_PREFIX}hallway`])).toBe(HALLWAY_AMBIENCE);
    expect(roomFor([`${AMBIENCE_TAG_PREFIX}entrance`])).toBe(ENTRANCE_AMBIENCE);
    expect(roomFor([`${AMBIENCE_TAG_PREFIX}outdoor`])).toBe(OUTDOOR_AMBIENCE);
  });

  it("reads a tag whatever case and padding the JSON happens to hold", () => {
    expect(roomFor(["AMBIENCE:Hallway"])).toBe(HALLWAY_AMBIENCE);
    expect(roomFor(["  ambience:outdoor  "])).toBe(OUTDOOR_AMBIENCE);
  });

  it("maps every entry of the recipe table to itself, so the table and the map cannot drift apart", () => {
    for (const [suffix, recipe] of Object.entries(ZONE_AMBIENCE_RECIPES)) {
      expect(roomFor([`${AMBIENCE_TAG_PREFIX}${suffix}`])).toBe(recipe);
    }
  });

  it("treats an unknown recipe name as a typo, not an error — the zone falls back and stays audible", () => {
    // A designer who writes `ambience:courtyard` before a courtyard room exists must not get a silent quad.
    expect(roomFor([`${AMBIENCE_TAG_PREFIX}courtyard`])).toBe(SCHOOL_DEFAULT_AMBIENCE_RECIPE);
    expect(roomFor([AMBIENCE_TAG_PREFIX])).toBe(SCHOOL_DEFAULT_AMBIENCE_RECIPE); // prefix, no name
    expect(roomFor([`${AMBIENCE_TAG_PREFIX}   `])).toBe(SCHOOL_DEFAULT_AMBIENCE_RECIPE);
  });

  it("lets the named room win over a fallback tag that would have picked another one", () => {
    // The pack's hallway is also a `primary_route`; if a designer tags it `ambience:outdoor`, they mean the yard.
    expect(roomFor(["ambience:outdoor", ...HALLWAY_ZONE_TAGS])).toBe(OUTDOOR_AMBIENCE);
  });
});

describe("the tag fallbacks", () => {
  it("reads a corridor's own tags as the hallway", () => {
    // The literal tags of `zone.hallway_north_1` — the record that has no `ambience:` tag on purpose.
    expect(roomFor(["hallway", "primary_route", "locker_bank", "patrol_route"])).toBe(HALLWAY_AMBIENCE);
    for (const tag of HALLWAY_ZONE_TAGS) {
      expect(roomFor([tag])).toBe(HALLWAY_AMBIENCE);
    }
  });

  it("reads a threshold's own tags as the entrance", () => {
    for (const tag of ENTRANCE_ZONE_TAGS) {
      expect(roomFor([tag])).toBe(ENTRANCE_AMBIENCE);
    }
  });

  it("reads an outdoors tag as the yard", () => {
    for (const tag of OUTDOOR_ZONE_TAGS) {
      expect(roomFor([tag])).toBe(OUTDOOR_AMBIENCE);
    }
  });

  it("checks the corridor before the doorway, and the doorway before the yard", () => {
    // `north_entrance.json` really does carry `entrance` *and* `exterior`: the doorway must beat the outdoors it
    // opens onto. And a hallway tagged `entrance` (the doors at its end) is still a hallway, not a threshold.
    expect(roomFor(["entrance", "exterior", "morning_arrival"])).toBe(ENTRANCE_AMBIENCE);
    expect(roomFor(["hallway", "entrance"])).toBe(HALLWAY_AMBIENCE);
    expect(roomFor(["hallway", "exterior"])).toBe(HALLWAY_AMBIENCE);
    expect(roomFor(["locker_bank", "street"])).toBe(HALLWAY_AMBIENCE);
  });

  it("gives the school default to a zone with nothing to say", () => {
    expect(roomFor([])).toBe(SCHOOL_DEFAULT_AMBIENCE_RECIPE);
    expect(roomFor(null)).toBe(SCHOOL_DEFAULT_AMBIENCE_RECIPE);
    expect(roomFor(undefined)).toBe(SCHOOL_DEFAULT_AMBIENCE_RECIPE);
    // And the default is the room tonight's pack actually boots in: an arrival at the north doors.
    expect(SCHOOL_DEFAULT_AMBIENCE_RECIPE).toBe(ENTRANCE_AMBIENCE);
    expect(roomFor(["arrival", "boot"])).toBe(SCHOOL_DEFAULT_AMBIENCE_RECIPE);
  });

  it("shrugs off a tag list only a JSON file could produce, and still hands back a room", () => {
    const malformed: readonly (readonly unknown[])[] = [
      [null, undefined, NaN],
      [42, true, false],
      [{ tag: "hallway" }, ["hallway"]],
      ["", " ", "hallway-ish", "not_a_hallway"],
      [[]],
    ];
    for (const tags of malformed) {
      expect(() => roomFor(tags)).not.toThrow();
      expect(Object.keys(ZONE_AMBIENCE_RECIPES)).toContain(roomFor(tags).id);
    }
    // A non-array `tags` field — a string, an object, a number — is the same "nothing to say" case, not a crash.
    expect(roomFor("hallway" as unknown as readonly unknown[])).toBe(SCHOOL_DEFAULT_AMBIENCE_RECIPE);
    expect(roomFor({ tags: ["hallway"] } as unknown as readonly unknown[])).toBe(SCHOOL_DEFAULT_AMBIENCE_RECIPE);
  });
});

describe("the three rooms", () => {
  it("are three different rooms, not one room with three names", () => {
    const shape = (recipe: ZoneAmbienceRecipe): string =>
      JSON.stringify({
        rootMidi: recipe.rootMidi,
        layers: recipe.layers.map((layer) => [layer.kind, layer.gain, layer.filterHz ?? null, layer.octaves ?? 0]),
      });
    const shapes = [HALLWAY_AMBIENCE, ENTRANCE_AMBIENCE, OUTDOOR_AMBIENCE].map(shape);
    expect(new Set(shapes).size).toBe(3);
    // And they differ where the rooms differ physically: the yard has no drone, because an open car park has nothing
    // to resonate; both indoor rooms do.
    expect(OUTDOOR_AMBIENCE.layers.every((layer) => layer.kind !== "drone")).toBe(true);
    expect(HALLWAY_AMBIENCE.layers.some((layer) => layer.kind === "drone")).toBe(true);
    expect(ENTRANCE_AMBIENCE.layers.some((layer) => layer.kind === "drone")).toBe(true);
    // The doorway's floor is the corridor's drone an octave lower and quieter: same instrument, less of it, because
    // the doors are open.
    const droneOf = (recipe: ZoneAmbienceRecipe): { readonly octaves: number; readonly gain: number } => {
      const layer = recipe.layers.find((candidate) => candidate.kind === "drone");
      if (layer === undefined) throw new Error(`${recipe.id} has no drone layer`);
      return { octaves: layer.octaves ?? 0, gain: layer.gain };
    };
    expect(droneOf(ENTRANCE_AMBIENCE).octaves).toBeLessThan(droneOf(HALLWAY_AMBIENCE).octaves);
    expect(droneOf(ENTRANCE_AMBIENCE).gain).toBeLessThan(droneOf(HALLWAY_AMBIENCE).gain);
  });

  it("each carry a name worth printing and an id worth tagging", () => {
    for (const recipe of [HALLWAY_AMBIENCE, ENTRANCE_AMBIENCE, OUTDOOR_AMBIENCE]) {
      expect(recipe.name.trim().length).toBeGreaterThan(0);
      expect(recipe.name).not.toBe(recipe.id); // a panel should read "the north doors", not "entrance"
      expect(ZONE_AMBIENCE_RECIPES[recipe.id]).toBe(recipe);
    }
    expect(ENTRANCE_AMBIENCE_RECIPE_ID).toBe(ENTRANCE_AMBIENCE.id);
    expect(HALLWAY_AMBIENCE_RECIPE_ID).toBe(HALLWAY_AMBIENCE.id);
    expect(OUTDOOR_AMBIENCE_RECIPE_ID).toBe(OUTDOOR_AMBIENCE.id);
  });

  it("hands the same object back every time, so a re-ask can be recognised as the same room", () => {
    // The adapter's `sameRoom` check compares recipe ids; recipes coming from a lookup must not be rebuilt per call.
    expect(roomFor(["hallway"])).toBe(roomFor(["corridor", "whatever"]));
    expect(hallwayBedRecipe()).not.toBe(HALLWAY_AMBIENCE); // a fresh copy for anyone who wants to mutate one
    expect(hallwayBedRecipe()).toEqual(HALLWAY_AMBIENCE);
    expect(ZONE_AMBIENCE_RECIPES.hallway).toBe(HALLWAY_AMBIENCE);
  });
});

describe("a recipe against the notes it generates", () => {
  it("reproduces AUD-002's hallway table exactly, so one key and one tempo still hold", () => {
    expect(zoneAmbienceTableFor(HALLWAY_AMBIENCE)).toEqual(AMBIENCE_TABLE);
  });

  it("generates note-for-note what music/ambience.ts generates, for every bar of a loop", () => {
    const generated = zoneAmbienceBarFor(hallwayBedRecipe());
    // Eight bars covers the four-bar rumble cycle twice, so a phase error cannot hide inside the first bar.
    for (let bar = 0; bar < 8; bar += 1) {
      expect(generated(AMBIENCE_TABLE, bar)).toEqual(ambienceBarForLoop(AMBIENCE_TABLE, bar));
    }
  });

  it("keeps the two new rooms inside the hallway's bar rather than inventing a metre", () => {
    for (const recipe of [ENTRANCE_AMBIENCE, OUTDOOR_AMBIENCE]) {
      const table = zoneAmbienceTableFor(recipe);
      expect(table.beatsPerBar).toBe(AMBIENCE_TABLE.beatsPerBar);
      expect(table.tempoBpm).toBe(AMBIENCE_TABLE.tempoBpm);
      expect(table.rootMidi).toBe(AMBIENCE_TABLE.rootMidi);
      expect(table.barDegrees).toEqual(AMBIENCE_TABLE.barDegrees);
    }
  });

  it("lands every note of every bar inside its bar, which is what keeps the scheduler's grid honest", () => {
    for (const recipe of [HALLWAY_AMBIENCE, ENTRANCE_AMBIENCE, OUTDOOR_AMBIENCE]) {
      const table = zoneAmbienceTableFor(recipe);
      const barFor = zoneAmbienceBarFor(recipe);
      for (let bar = 0; bar < 8; bar += 1) {
        const { bar: index, notes } = barFor(table, bar);
        expect(index).toBe(bar);
        expect(notes.length).toBeGreaterThan(0);
        for (const note of notes) {
          expect(note.startBeats).toBeGreaterThanOrEqual(0);
          expect(note.startBeats).toBeLessThan(table.beatsPerBar);
          expect(note.startBeats + note.durationBeats).toBeLessThanOrEqual(table.beatsPerBar);
          expect(note.gain).toBeGreaterThan(0);
          expect(note.gain).toBeLessThanOrEqual(1);
        }
      }
    }
  });

  it("puts an event layer only in the bars its `everyBars` asks for", () => {
    const table = zoneAmbienceTableFor(OUTDOOR_AMBIENCE);
    const barFor = zoneAmbienceBarFor(OUTDOOR_AMBIENCE);
    const trafficBars: number[] = [];
    for (let bar = 0; bar < 9; bar += 1) {
      if (barFor(table, bar).notes.some((note) => note.filterHz === 190)) trafficBars.push(bar);
    }
    // `everyBars: 3` across nine bars is bars 2, 5 and 8 — an event on a cycle, not a layer on every downbeat.
    expect(trafficBars).toEqual([2, 5, 8]);
  });

  it("survives a bar index a caller has no business passing, because beds get loops, not promises", () => {
    const table = zoneAmbienceTableFor(ENTRANCE_AMBIENCE);
    const barFor = zoneAmbienceBarFor(ENTRANCE_AMBIENCE);
    for (const barIndex of [-1, 0, 1.7, Number.MAX_SAFE_INTEGER]) {
      expect(() => barFor(table, barIndex)).not.toThrow();
      expect(barFor(table, barIndex).notes.length).toBeGreaterThan(0);
    }
  });
});
