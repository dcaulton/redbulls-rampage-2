/**
 * UI-001 — the snapshot → tree contract.
 *
 * Everything the player can see is decided here, so this is where the canon checks live: D-302's
 * four heat levels and how they are drawn, 06:140's rule that a level must not be colour-only,
 * D-316's "skip is a cutscene affordance", and 07:255's pause panel.
 */

import { describe, expect, it } from "vitest";
import type { HeatLevel } from "@rbr2/shared";
import { buildHudTree, type HudElementSpec } from "./hud-render";
import type { HudSnapshot } from "./hud-state";

const BASE: HudSnapshot = {
  heat: { level: 0, capped: false },
  score: 0,
  prompt: null,
  popups: [],
  notifications: [],
  subtitle: null,
  cutscene: null,
  paused: false,
};

function tree(overrides: Partial<HudSnapshot> = {}): HudElementSpec {
  return buildHudTree({ ...BASE, ...overrides });
}

function walk(node: HudElementSpec): HudElementSpec[] {
  return [node, ...(node.children ?? []).flatMap(walk)];
}

function keys(node: HudElementSpec): string[] {
  return walk(node).map((entry) => String(entry.key));
}

function find(root: HudElementSpec, key: string): HudElementSpec {
  const found = walk(root).find((node) => String(node.key) === key);
  if (found === undefined) {
    throw new Error(`no node with key "${key}" in ${JSON.stringify(keys(root))}`);
  }
  return found;
}

describe("the HUD root", () => {
  it("is one overlay carrying the eight canonical widgets", () => {
    const root = buildHudTree(BASE);
    expect(root.tag).toBe("div");
    expect(root.className).toBe("rbr2-hud");
    expect((root.children ?? []).map((child) => String(child.key))).toEqual([
      "heat",
      "score",
      "popups",
      "notifications",
      "prompt",
      "subtitle",
      "pause",
      "skip",
    ]);
  });

  it("mirrors heat and pause onto the root for the skin and the dev overlay", () => {
    const root = tree({ heat: { level: 2, capped: false }, paused: true });
    expect(root.attrs?.["data-heat"]).toBe("2");
    expect(root.attrs?.["data-paused"]).toBe("true");
  });
});

describe("the heat meter (D-302)", () => {
  it.each([0, 1, 2, 3] as HeatLevel[])("fills %i pip(s) at level %i", (level) => {
    const built = tree({ heat: { level, capped: false } });
    const filled = (find(built, "pip").children ?? []).filter((pip) =>
      pip.className.split(" ").includes("is-filled"),
    );
    expect(filled).toHaveLength(level);
    expect(find(built, "heat").attrs?.["data-heat"]).toBe(String(level));
  });

  it("labels the level in words, so greyscale still reads (06:140)", () => {
    const heat = find(tree({ heat: { level: 3, capped: false } }), "heat");
    expect(heat.attrs?.["aria-label"]).toBe("Heat 3 of 3: MAX");
    expect(heat.children?.[0]?.text).toBe("MAX");
  });

  it("marks a capped meter with a class and an attribute rather than a new colour", () => {
    const heat = find(tree({ heat: { level: 3, capped: true } }), "heat");
    expect(heat.className).toContain("is-capped");
    expect(heat.attrs?.["data-capped"]).toBe("true");
  });
});

describe("the score readout", () => {
  it("carries the running total from the bus verbatim", () => {
    const built = tree({ score: 3120 });
    expect(find(built, "score").attrs?.["data-score"]).toBe("3120");
    expect(find(built, "score-total").text).toBe("3120");
    expect(find(built, "score-label").text).toBe("SCORE");
  });
});

describe("the transient lists", () => {
  it("render one node per entry, keyed by its state key so patches can reuse them", () => {
    const built = tree({
      popups: [
        { key: 7, text: "+50", expiresAtMs: 100 },
        { key: 8, text: "+120", expiresAtMs: 100 },
      ],
    });
    const popups = find(built, "popups");
    expect((popups.children ?? []).map((child) => String(child.key))).toEqual(["popup:7", "popup:8"]);
    expect((popups.children ?? []).map((child) => child.text)).toEqual(["+50", "+120"]);
  });

  it("keeps every key in the tree unique, which is what keyed patching assumes", () => {
    const all = keys(
      tree({
        popups: [{ key: 1, text: "+50", expiresAtMs: 1 }],
        notifications: [{ key: 2, text: "BUTT BOMB", expiresAtMs: 1 }],
      }),
    );
    expect(new Set(all).size).toBe(all.length);
  });
});

describe("the interaction prompt (09:37 #10)", () => {
  it("is hidden when nothing is offered", () => {
    expect(find(tree(), "prompt").hidden).toBe(true);
  });

  it("shows authored copy without editing it", () => {
    const built = tree({
      prompt: {
        targetId: "prop.fire_alarm",
        contentId: "prop.fire_alarm",
        text: "E — Pull the fire alarm",
        expiresAtMs: 10,
      },
    });
    expect(find(built, "prompt").hidden).toBe(false);
    expect(find(built, "prompt-text").text).toBe("E — Pull the fire alarm");
  });
});

describe("the subtitle stub (06:132)", () => {
  it("is hidden until something is said, then carries the speaker tag", () => {
    expect(find(tree(), "subtitle").hidden).toBe(true);
    const built = tree({
      subtitle: { speaker: "char.roger", text: "I hate Mondays.", expiresAtMs: 1 },
    });
    expect(find(built, "subtitle").hidden).toBe(false);
    expect(find(built, "subtitle-text").text).toBe("ROGER: I hate Mondays.");
  });
});

describe("the pause panel (07:255)", () => {
  it("is hidden while playing", () => {
    expect(find(tree(), "pause").hidden).toBe(true);
  });

  it("carries a real button while paused, so it is reachable by click and keyboard", () => {
    const built = tree({ paused: true });
    expect(find(built, "pause").hidden).toBe(false);
    const button = find(built, "resume-button");
    expect(button.tag).toBe("button");
    expect(button.attrs?.["data-hud-action"]).toBe("resume");
  });
});

describe("the cutscene skip affordance (D-315, D-316, 09:105)", () => {
  it("is absent outside a cutscene", () => {
    expect(find(tree(), "skip").hidden).toBe(true);
  });

  it("appears for the running cutscene and names the action it performs", () => {
    const built = tree({ cutscene: { cutsceneId: "cutscene.monday_opening" } });
    expect(find(built, "skip").hidden).toBe(false);
    expect(find(built, "skip-button").text).toBe("Skip");
    expect(find(built, "skip-button").attrs?.["data-hud-action"]).toBe("skip");
  });
});

