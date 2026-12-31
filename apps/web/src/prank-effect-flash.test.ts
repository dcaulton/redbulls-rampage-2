/**
 * PRNK-005 — the one visible prank effect, tested as a thing with a name rather than as a div.
 *
 * Two decisions carry this file. The first is that a screen flash is only testable because it is *named*: the test
 * asks for `prank_effect.fire_alarm_flash` and asks whether that name is what came back, which is the same question
 * a human debugging a build asks over a shoulder ("did the alarm's flash fire, or something else?"). A test that
 * only checked `opacity > 0` could not tell the alarm's wash from a future blackout's. The second is that nothing
 * here is pinned to a number the renderer might want to retune: the alarm's colour is asserted to differ from the
 * fallback colour, and the layer's stacking to sit under the debug chip, rather than transcribed out of the module.
 *
 * There is no browser here — the unit project runs in `environment: "node"` (AUTH-004's reason in
 * `renderer-setup.test.ts`) — so the layer is a two-property fake: everything this module writes is a `style`
 * property or a `dataset` key, and both are visible without a document. That is also what makes a detached layer
 * testable, which is the failure the port exists for.
 */
import { describe, expect, it } from "vitest";
import {
  FIRE_ALARM_FLASH_EFFECT_ID,
  PRANK_EFFECT_FLASH_DARK_OPACITY,
  PRANK_EFFECT_FLASH_EFFECT_KEY,
  PRANK_EFFECT_FLASH_FALLBACK_COLOUR,
  PRANK_EFFECT_FLASH_PEAK_OPACITY,
  createPrankEffectFlashPort,
  hidePrankEffectFlash,
  prankEffectFlashColour,
  prankEffectFlashState,
  showPrankEffectFlash,
  stylePrankEffectFlashLayer,
  type PrankEffectFlashLayer,
  type PrankEffectFlashStyle,
} from "./prank-effect-flash";

// --- the fake layer ------------------------------------------------------------------------------ //

/** The six properties the module is allowed to touch, all of them strings a browser would accept. */
function styleStub(): PrankEffectFlashStyle {
  return { background: "", opacity: "", position: "", inset: "", pointerEvents: "", zIndex: "" };
}

/** Everything `prank-effect-flash.ts` asks of an element: two property bags, nothing else. */
class Layer implements PrankEffectFlashLayer {
  readonly style = styleStub();
  readonly dataset: Record<string, string | undefined> = {};
}

/** A layer whose every write throws — an element yanked out of the document under a running flash. */
function brokenLayer(): PrankEffectFlashLayer {
  const detonate = (): never => {
    throw new Error("the layer is not in the document");
  };
  return {
    style: new Proxy({} as PrankEffectFlashStyle, { set: detonate, get: detonate }),
    dataset: new Proxy({} as Record<string, string | undefined>, { set: detonate }),
  };
}

describe("prank effect screen flash (PRNK-005)", () => {
  describe("the effect's name", () => {
    it("gives the alarm's flash a name a person can say out loud", () => {
      // The packet's exit gate is "the visible effect is named". Pinning the string is the point: a bus event, a
      // debug-panel row and a test then all mean the same thing when they say it, and a rename has to be on purpose.
      expect(FIRE_ALARM_FLASH_EFFECT_ID).toBe("prank_effect.fire_alarm_flash");
      // The bus event it is fired by is a different namespace, and keeping them apart is what lets a listener tell
      // "a fire alarm went off" from "the thing that makes a fire alarm visible" — the second is what this paints.
      expect(FIRE_ALARM_FLASH_EFFECT_ID).not.toBe("prank.fire_alarm");
    });

    it("raises a colour for a name the table has never heard of", () => {
      // A second prank can ask for a wash before anyone authors its colour. Being invisible until someone edits a
      // table would be the worst way to discover that, so the fallback is a colour, not a skip.
      const unknown = prankEffectFlashColour("prank_effect.some_future_thing");
      expect(unknown).toBe(PRANK_EFFECT_FLASH_FALLBACK_COLOUR);
      expect(unknown).toMatch(/^#[0-9a-f]{6}$/i);
    });

    it("gives the alarm its own colour rather than the fallback", () => {
      // Relational on purpose: the alarm's wash is tuned against the room, the fallback is a neutral. Pinning either
      // hex would tax a retune that changes nothing about how the effect behaves.
      expect(prankEffectFlashColour(FIRE_ALARM_FLASH_EFFECT_ID)).not.toBe(PRANK_EFFECT_FLASH_FALLBACK_COLOUR);
    });

  describe("stylePrankEffectFlashLayer", () => {
    it("lays a click-through sheet over the whole viewport, dark to start", () => {
      const layer = new Layer();
      stylePrankEffectFlashLayer(layer);
      // Fixed and full-frame: a wash that scrolled with a camera or inset from the edges would read as a texture on
      // the wall rather than the room going white.
      expect(layer.style.position).toBe("fixed");
      expect(layer.style.inset).toBe("0");
      // It is not allowed to eat input. A layer that captured clicks would make every prank that triggers through
      // the prompt unusable for as long as it hung around, which is the one way this module can break the game.
      expect(layer.style.pointerEvents).toBe("none");
      expect(layer.style.opacity).toBe("0");
      // Under AUTH-004's chip (75) and the interaction prompt (80): the flash is atmosphere, and an element that
      // tells the player what to press or who is chasing them has to survive it.
      expect(Number(layer.style.zIndex)).toBeLessThan(75);
    });
  });

  describe("show / hide", () => {
    it("raises the named effect at peak opacity", () => {
      const layer = new Layer();
      stylePrankEffectFlashLayer(layer);
      showPrankEffectFlash(layer, FIRE_ALARM_FLASH_EFFECT_ID);
      // The name is what a screenshot and a debugger can both read back off the running page.
      expect(layer.dataset[PRANK_EFFECT_FLASH_EFFECT_KEY]).toBe(FIRE_ALARM_FLASH_EFFECT_ID);
      expect(layer.style.background).toBe(prankEffectFlashColour(FIRE_ALARM_FLASH_EFFECT_ID));
      expect(layer.style.opacity).toBe(PRANK_EFFECT_FLASH_PEAK_OPACITY);
    });

    it("names the effect it is showing when the name is not in the table", () => {
      const layer = new Layer();
      stylePrankEffectFlashLayer(layer);
      showPrankEffectFlash(layer, "prank_effect.blackout");
      expect(layer.dataset[PRANK_EFFECT_FLASH_EFFECT_KEY]).toBe("prank_effect.blackout");
      expect(layer.style.background).toBe(PRANK_EFFECT_FLASH_FALLBACK_COLOUR);
    });

    it("puts the layer back down, and does not mind being asked twice", () => {
      const layer = new Layer();
      stylePrankEffectFlashLayer(layer);
      showPrankEffectFlash(layer, FIRE_ALARM_FLASH_EFFECT_ID);
      hidePrankEffectFlash(layer);
      expect(layer.style.opacity).toBe(PRANK_EFFECT_FLASH_DARK_OPACITY);
      // The name goes with the wash: a layer that still claimed to be flashing after it stopped would send whoever
      // debugging a build looking for an effect that had already ended.
      expect(layer.dataset[PRANK_EFFECT_FLASH_EFFECT_KEY]).toBe("");
      expect(() => hidePrankEffectFlash(layer)).not.toThrow();
      expect(layer.style.opacity).toBe(PRANK_EFFECT_FLASH_DARK_OPACITY);
    });

    it("reads back what the layer currently is, in both directions", () => {
      const layer = new Layer();
      stylePrankEffectFlashLayer(layer);
      expect(prankEffectFlashState(layer)).toEqual({ lit: false, effectId: "" });
      showPrankEffectFlash(layer, FIRE_ALARM_FLASH_EFFECT_ID);
      const shown = prankEffectFlashState(layer);
      expect(shown.effectId).toBe(FIRE_ALARM_FLASH_EFFECT_ID);
      expect(shown.lit).toBe(true);
      hidePrankEffectFlash(layer);
      expect(prankEffectFlashState(layer)).toEqual({ lit: false, effectId: "" });
    });
  });

  describe("createPrankEffectFlashPort", () => {
    it("drives the layer through the port the alarm's wiring is handed", () => {
      const layer = new Layer();
      const port = createPrankEffectFlashPort(layer);
      port.show(FIRE_ALARM_FLASH_EFFECT_ID);
      expect(prankEffectFlashState(layer).effectId).toBe(FIRE_ALARM_FLASH_EFFECT_ID);
      port.hide();
      expect(prankEffectFlashState(layer).effectId).toBe("");
      expect(prankEffectFlashState(layer).lit).toBe(false);
    });

    it("reports a layer that throws instead of throwing through the alarm", () => {
      // The bus listener that opens a flash runs for every prank in the game. A layer detached from the document has
      // to cost a line on the boot log, not the lamp, the bell and the heat gate that share its publish — D-752.
      const failures: string[] = [];
      const port = createPrankEffectFlashPort(brokenLayer(), { report: (message) => failures.push(message) });
      expect(() => port.show(FIRE_ALARM_FLASH_EFFECT_ID)).not.toThrow();
      expect(() => port.hide()).not.toThrow();
      expect(failures).toHaveLength(2);
      // Both say what they failed on, because "a flash did not happen" is only useful with a name attached to it.
      expect(failures[0]).toContain(FIRE_ALARM_FLASH_EFFECT_ID);
      expect(failures[1]).toContain("flash");
    });

    it("stays quiet when no one asked to be told", () => {
      const port = createPrankEffectFlashPort(brokenLayer());
      expect(() => port.show(FIRE_ALARM_FLASH_EFFECT_ID)).not.toThrow();
      expect(() => port.hide()).not.toThrow();
    });
  });
});

  });
