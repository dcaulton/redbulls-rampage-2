import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { PACK_ROUTE, PRESETS, prefabToJson, recordWithPrefab, serializeRecord, stateFromPrefab, stateFromRecord } from "./io";
import type { CharRecord } from "./io";
import { prefabReducer } from "./state";

/**
 * The app's side of the read-only content routes (`docs/ws2/04:434-440`): it reads prefabs over
 * `/__rbr2__/` and nothing else, and writes only through a download.
 */

/** The middleware's own prefix, read out of the vite config rather than repeated here. */
const viteConfig = readFileSync(fileURLToPath(new URL("../vite.config.ts", import.meta.url)), "utf8");
const middlewareRoute = /const ROUTE = "([^"]+)"/u.exec(viteConfig)?.[1];
/** Every path the config answers under that prefix. */
const servedRoutes = [...viteConfig.matchAll(/pathname === `\$\{ROUTE\}([^`]*)`/gu)].map((match) => match[1] ?? "");

describe("one fact, two files: the design-time prefix (04:434-440)", () => {
  it("io.ts and vite.config.ts still agree on /__rbr2__/", () => {
    // The prefix is written down twice in this repo on purpose (a vite plugin cannot import the config
    // it is inside), so this is the pin: rename it in one file and this test is the redirect.
    expect(middlewareRoute).toBeDefined();
    expect(PACK_ROUTE).toBe(middlewareRoute);
  });

  it("fetches nothing the middleware does not answer", () => {
    expect(servedRoutes.length).toBeGreaterThan(0);
    for (const path of ["char.schema.json", "characters"]) {
      expect(servedRoutes, `${path} is fetched by io.ts but the middleware never matches it`).toContain(path);
    }
    // The per-file route is a prefix test rather than an equality test (vite.config.ts:73-74).
    expect(servedRoutes.some((route) => route.startsWith("characters"))).toBe(true);
  });
});

describe("load → save loses nothing (04:457)", () => {
  for (const preset of PRESETS) {
    it(`writes ${preset.name} back the same twice`, () => {
      // A designer that edits nothing must not receive a mutated prefab, and a second pass proves the
      // writer and reader agree on every field the form can reach.
      const once = prefabToJson(stateFromPrefab(preset.prefab).state);
      const twice = prefabToJson(stateFromPrefab(once).state);
      expect(twice).toStrictEqual(once);
    });

    it(`reads ${preset.name} without discarding anything`, () => {
      const parsed = stateFromPrefab(preset.prefab);
      expect(parsed.problems).toStrictEqual([]);
    });
  }

  it("keeps a prefab key the designer has no control for", () => {
    // `prefab` is `additionalProperties: false` in the schema, so an unknown key is a bug in the record
    // — but the designer is not the tool that gets to delete a designer's work.
    const authored = { ...(PRESETS[0]?.prefab as Record<string, unknown>), studio_note: "not a field yet" };
    const json = prefabToJson(stateFromPrefab(authored).state);
    expect(json["studio_note"]).toBe("not a field yet");
  });

  it("opens a record with no prefab at all and says so", () => {
    // `prefab` stays optional for all of v1a (char.schema.json:121-124, 06:22-27).
    const parsed = stateFromRecord({ id: "someone", displayName: "Someone", tags: ["npc"] });
    expect(parsed.state).toBeDefined();
    expect(parsed.problems.some((problem) => problem.includes("no `prefab`"))).toBe(true);
  });
});

/**
 * The packet's integration acceptance, run inside this app rather than in `test/**`: loading
 * `char.roger` out of the pack, editing one measurement, saving, and re-loading has to come back the
 * same document. `test/**` is outside this packet's owned paths, and the behaviour under test is
 * entirely this app's own reader and writer, so the test lives beside them.
 *
 * The pack file is read from disk, never fetched — the designer's only write is a browser download,
 * so nothing here can touch `packages/content/json/**`.
 */
function rogerFromPack(): CharRecord {
  const pack = readFileSync(fileURLToPath(new URL("../../../packages/content/json/characters/roger.json", import.meta.url)), "utf8");
  const envelope = JSON.parse(pack) as { characters?: unknown };
  const first = Array.isArray(envelope.characters) ? envelope.characters[0] : undefined;
  if (typeof first !== "object" || first === null || Array.isArray(first)) {
    throw new Error("roger.json stopped being an envelope of character records — this test's fixture moved");
  }
  return first as CharRecord;
}

describe("char.roger through one designer round trip (the packet's integration acceptance)", () => {
  it("opens clean, moves one arm, and re-loads a byte-identical document", () => {
    const pack = rogerFromPack();

    const opened = stateFromRecord(pack);
    // The pack's own named record must not arrive needing an explanation.
    expect(opened.problems).toStrictEqual([]);

    const edited = prefabReducer(opened.state, { type: "set_proportion", key: "armUpperMetres", raw: "0.61" });
    expect(edited.notices).toStrictEqual([]);
    const saved = recordWithPrefab(pack, edited);

    // Only the `prefab` block moves: the record's own key order, and every block no control reaches.
    expect(Object.keys(saved)).toStrictEqual(Object.keys(pack));
    expect(saved["stance"]).toStrictEqual(pack["stance"]);
    expect(saved["animationClips"]).toStrictEqual(pack["animationClips"]);
    expect(saved["outfits"]).toStrictEqual(pack["outfits"]);
    const proportions = (saved["prefab"] as { proportions: Record<string, number> }).proportions;
    expect(proportions["armUpperMetres"]).toBe(0.61);
    expect(proportions["heightMetres"]).toBe((pack["prefab"] as { proportions: Record<string, number> }).proportions["heightMetres"]);

    // Re-loading what the designer wrote is a fixed point, which is what "the same document" means.
    const again = stateFromRecord(saved);
    expect(again.problems).toStrictEqual([]);
    expect(serializeRecord(recordWithPrefab(saved, again.state))).toBe(serializeRecord(saved));
  });
});
