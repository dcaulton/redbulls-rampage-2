/**
 * UI-001 — mounting and patching.
 *
 * The patch tests are the reason this file exists. `hud-render.test.ts` proves the tree is right;
 * these prove it stays right *without being rebuilt* — that a heat change reuses the meter's
 * nodes, that a popup creates one node and removes exactly one, and that the pause button keeps
 * its click listener through every patch until it is actually destroyed. A HUD that threw away
 * nodes on each change would pass every other test here and still drop the player's focus
 * mid-click (07:255).
 */

import { describe, expect, it } from "vitest";
import type { InputAction } from "@rbr2/shared";
import { HUD_CSS, HUD_HIDDEN_CLASS, HUD_STYLE_ID, mountHud, type HudHandle } from "./index";
import { FakeBus, type FakeNode, FakeSurface } from "./__tests__/hud-test-doubles";

function setup() {
  let clock = 1000;
  const bus = new FakeBus();
  const surface = new FakeSurface();
  const pauses: boolean[] = [];
  const skips: string[] = [];
  const hud: HudHandle = mountHud({
    bus,
    surface,
    now: () => clock,
    onPauseChange: (paused) => pauses.push(paused),
    onSkipRequest: (cutsceneId) => skips.push(cutsceneId),
  });
  return {
    bus,
    surface,
    hud,
    pauses,
    skips,
    root: () => surface.root(),
    node: (key: string) => {
      const found = hud.nodeFor(key);
      if (found === undefined) throw new Error(`no mounted node for key "${key}"`);
      return found as FakeNode;
    },
    advance: (ms: number) => {
      clock += ms;
    },
  };
}

describe("mount", () => {
  it("attaches the root it built, once", () => {
    const { surface, root } = setup();
    expect(surface.detachCount).toBe(0);
    expect(surface.attached).toBe(surface.created[0]);
    expect(root().classList.has("rbr2-hud")).toBe(true);
  });

  it("injects the skin once under the shared style id", () => {
    const { surface } = setup();
    expect(surface.styleSheets).toHaveLength(1);
    expect(surface.styleSheets[0]?.id).toBe(HUD_STYLE_ID);
    expect(surface.styleSheets[0]?.css).toBe(HUD_CSS);
  });

  it("skips the skin when the host ships it", () => {
    const surface = new FakeSurface();
    mountHud({ bus: new FakeBus(), surface, styles: false });
    expect(surface.styleSheets).toEqual([]);
  });

  it("builds the tree once and patches afterwards", () => {
    const { bus, hud } = setup();
    expect(hud.renderCount()).toBe(1);
    bus.emit("heat.changed", { from: 0, to: 1, reason: "prank.butt_bomb" });
    expect(hud.renderCount()).toBe(2);
  });
});

describe("patching", () => {
  it("reuses the heat nodes when the level changes", () => {
    const { bus, hud, node } = setup();
    const heat = node("heat");
    bus.emit("heat.changed", { from: 0, to: 3, reason: "prank.fire_alarm" });
    expect(node("heat")).toBe(heat);
    expect(heat.removedCount).toBe(0);
    expect(heat.attributes.get("data-heat")).toBe("3");
    expect(heat.attributes.get("aria-label")).toBe("Heat 3 of 3: MAX");
    expect(hud.renderCount()).toBe(2);
  });

  it("fills and unfills pips by class, without creating or removing any node", () => {
    const { bus, node, surface } = setup();
    const created = surface.created.length;
    const filled = () => [0, 1, 2].filter((index) => node(`pip:${index}`).classList.has("is-filled"));
    bus.emit("heat.changed", { from: 0, to: 2, reason: "prank.butt_bomb" });
    expect(filled()).toEqual([0, 1]);
    bus.emit("heat.changed", { from: 2, to: 0, reason: "cooldown" });
    expect(filled()).toEqual([]);
    expect(surface.created.length).toBe(created);
  });

  it("creates one node per popup and removes exactly the one that expired", () => {
    const { bus, hud, advance, node, surface } = setup();
    const created = surface.created.length;
    bus.emit("score.awarded", { points: 50, reason: "prank.react", total: 50 });
    expect(surface.created.length).toBe(created + 1);
    const first = node("popup:1");

    advance(700);
    bus.emit("score.awarded", { points: 20, reason: "stunt.kickflip", total: 70 });
    expect(first.removedCount).toBe(0);

    advance(701);
    hud.frame();
    expect(first.removedCount).toBe(1);
    expect(node("popup:2").removedCount).toBe(0);
  });

  it("keeps a hidden panel's button, and its listener, alive across patches", () => {
    const { bus, hud, node } = setup();
    const button = node("resume-button");
    expect(node("pause").classList.has(HUD_HIDDEN_CLASS)).toBe(true);
    bus.emit("heat.changed", { from: 0, to: 1, reason: "prank.butt_bomb" });
    bus.emit("score.awarded", { points: 50, reason: "prank.react", total: 50 });
    expect(node("resume-button")).toBe(button);
    expect(button.clickHandlers).toHaveLength(1);
    button.click();
    expect(hud.snapshot().paused).toBe(true);
  });

  it("toggles the hidden class and aria-hidden together", () => {
    const { hud, node } = setup();
    expect(node("pause").attributes.get("aria-hidden")).toBe("true");
    hud.setPaused(true);
    expect(node("pause").classList.has(HUD_HIDDEN_CLASS)).toBe(false);
    expect(node("pause").attributes.get("aria-hidden")).toBeUndefined();
  });

  it("does not touch attributes it did not set", () => {
    const { bus, node } = setup();
    const heat = node("heat");
    heat.setAttribute("data-testid", "heat-widget");
    bus.emit("heat.changed", { from: 0, to: 1, reason: "prank.butt_bomb" });
    expect(heat.attributes.get("data-testid")).toBe("heat-widget");
  });
});

describe("interaction", () => {
  it("the resume button publishes a pause request, both ways round", () => {
    const { pauses, node } = setup();
    node("resume-button").click();
    expect(pauses).toEqual([true]);
    expect(node("pause").classList.has(HUD_HIDDEN_CLASS)).toBe(false);
    node("resume-button").click();
    expect(pauses).toEqual([true, false]);
  });

  it("the skip button asks for the running cutscene and nothing else", () => {
    const { bus, node, skips } = setup();
    node("skip-button").click();
    expect(skips).toEqual([]);
    bus.emit("cutscene.started", { cutsceneId: "cutscene.monday_opening" });
    node("skip-button").click();
    expect(skips).toEqual(["cutscene.monday_opening"]);
  });

  it("routes an input action through the same path as a click", () => {
    const { hud, pauses } = setup();
    const action: InputAction = "pause";
    hud.receiveAction(action);
    expect(pauses).toEqual([true]);
  });
});

describe("dispose", () => {
  it("detaches the root and drops both the subscriptions and the click listeners", () => {
    const { bus, hud, surface, node } = setup();
    const button = node("resume-button");
    hud.dispose();
    expect(surface.detachCount).toBe(1);
    expect(surface.attached).toBeNull();
    expect(bus.listenerCount()).toBe(0);
    expect(button.clickHandlers).toHaveLength(0);
  });

  it("stops rendering after disposal, so a late event cannot resurrect the HUD", () => {
    const { bus, hud, surface } = setup();
    hud.dispose();
    const created = surface.created.length;
    bus.emit("heat.changed", { from: 0, to: 3, reason: "prank.fire_alarm" });
    hud.setPaused(true);
    expect(surface.created.length).toBe(created);
    expect(hud.renderCount()).toBe(1);
  });
});

describe("the skin (06:140, D-608)", () => {
  /**
   * The numbers below are the legibility floor, not a style preference. ART-001 is expected to
   * rewrite `HUD_CSS` wholesale; these assertions are the contract that rewrite has to keep, and
   * they are deliberately assertions about the CSS text rather than computed styles, because the
   * package has no DOM to compute against (07:21-24).
   */
  const fontSizes = [...HUD_CSS.matchAll(/font-size:\s*(\d+)px/g)].map((m) => Number(m[1]));

  it("carries a font size for every text-bearing widget", () => {
    expect(fontSizes.length).toBeGreaterThanOrEqual(9);
  });

  it("keeps every one of them legible at 1280x720", () => {
    expect(Math.min(...fontSizes)).toBeGreaterThanOrEqual(18);
  });

  it("stays inside the black / yellow palette — no third accent for heat", () => {
    expect(HUD_CSS).not.toMatch(/\b(red|crimson|tomato|#f00|#ff0000)\b/i);
    expect(HUD_CSS).toMatch(/#ffd400/);
    expect(HUD_CSS).toMatch(/#14120f/);
  });

  it("makes the whole overlay pointer-transparent except the buttons (07:435)", () => {
    expect(HUD_CSS).toMatch(/\.rbr2-hud\s*\{[^}]*pointer-events:\s*none/);
    expect(HUD_CSS).toMatch(/\.rbr2-hud__button\s*\{[^}]*pointer-events:\s*auto/);
  });

  it("covers every widget key the renderer emits with a rule", () => {
    const hud = mountHud({ bus: new FakeBus(), surface: new FakeSurface() });
    const classNames = new Set<string>();
    const collect = (node: FakeNode): void => {
      node.classList.forEach((name) => classNames.add(name));
      node.children.forEach(collect);
    };
    collect(hud.root as FakeNode);
    for (const name of classNames) {
      if (name === HUD_HIDDEN_CLASS) continue;
      expect(HUD_CSS).toContain(`.${name}`);
    }
  });
});
