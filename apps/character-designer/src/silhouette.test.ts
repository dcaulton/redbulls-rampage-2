import { describe, expect, it } from "vitest";
import { PRESETS, stateFromPrefab } from "./io";
import { drawSilhouette } from "./silhouette";
import { emptyState, prefabReducer } from "./state";
import type { PrefabState } from "./state";

/**
 * The silhouette panel's contract, from `docs/ws2/04:343-346` and its acceptance line at 04:444: the
 * preview is "derived from prefab state only — same prefab, same bytes".
 *
 * `drawSilhouette` returns the element strings rather than a serialised document, so the bytes under
 * test are everything that would land between `<svg …>` and `</svg>`: the viewBox plus the body,
 * catalogue and guide markup in the order `main.ts` appends them. Nothing else is consulted — no
 * clock, no `Math.random`, no `Date.now` — which is what makes this assertable at all.
 */
function bytesOf(state: PrefabState): string {
  const drawing = drawSilhouette(state);
  return [drawing.viewBox, ...drawing.body, ...drawing.catalogued, ...drawing.guides].join("\n");
}

describe("silhouette: same prefab, same bytes (04:444)", () => {
  // The two fixtures are the presets the designer itself offers as starting bodies — the prefabs a
  // designer is most likely to sit on all afternoon, and one named and one generic, so both branches
  // of the wardrobe drawing are covered.
  for (const preset of PRESETS) {
    it(`renders ${preset.name} identically on every pass`, () => {
      const state = stateFromPrefab(preset.prefab).state;
      const first = bytesOf(state);
      expect(drawSilhouette(state).body.length).toBeGreaterThan(0);
      expect(bytesOf(state)).toBe(first);
      expect(bytesOf(stateFromPrefab(preset.prefab).state)).toBe(first);
    });
  }

  it("draws more markup for a body that wears a piece than for one that does not", () => {
    const state = stateFromPrefab(PRESETS[0]?.prefab).state;
    const worn = state.attachments.findIndex((row) => row.visible);
    if (worn === -1) throw new Error("the named preset wears nothing — the fixture stopped being the fixture");
    const bare = prefabReducer(state, { type: "toggle_attachment", index: worn });
    expect(drawSilhouette(bare).body).toHaveLength(drawSilhouette(state).body.length - 1);
    expect(drawSilhouette(bare).catalogued).toHaveLength(drawSilhouette(state).catalogued.length + 1);
    // The piece is still carried by the prefab, so it still appears — dashed, behind the body.
    expect(bytesOf(bare)).not.toBe(bytesOf(state));
  });

  it("follows the proportions rather than anything outside them", () => {
    const state = emptyState("named");
    const longerLegs = prefabReducer(state, {
      type: "set_proportion",
      key: "legLowerMetres",
      raw: String(state.proportions.legLowerMetres + 0.12),
    });
    expect(drawSilhouette(longerLegs).drawnHeight).toBeGreaterThan(drawSilhouette(state).drawnHeight);
    expect(bytesOf(longerLegs)).not.toBe(bytesOf(state));
  });
});
