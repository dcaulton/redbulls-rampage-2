/**
 * CUT-002 — the cutscene screen: the DOM half of `panel busted`, of `fadeOut`/`fadeIn`, and of what keeps
 * `setCamera close` clickable-free.
 *
 * These are the three tokens the shipped timeline uses, and each is checked where it stops being a step
 * and becomes something on screen. The card is the packet's visible deliverable, so its text and its
 * `data-panel-asset` are asserted rather than a boolean — "an overlay appeared" is not evidence that the
 * card is the one a player reads (08:178). The fade is checked as two states because that is all the
 * content asks for: `timeline.ts` parses `ms` and nothing interpolates it, so a test expecting a ramp
 * would be testing a feature nobody wrote.
 *
 * The veil is the DOM-level half of holding a shot: a `pointer-events` sink over the page for exactly as
 * long as a shot is up, so a click during the beat reaches neither the canvas's pointer-lock request nor
 * the UI the beat has stopped. Both ends are asserted: held for the shot, gone with the shot. The release
 * matters because a veil that
 * outlives the beat eats the player's clicks, and nothing else owns `pointer-events` on the canvas.
 *
 * CUT-003's cases are the card's second sentence. The word alone told a player what happened, not that the
 * world is being held or that Skip is the way out, so the card now carries `CARD_HINT_LINES` under every
 * panel asset — which is why the label assertions go through `cardText`: the word is still the thing under
 * test, and the hint is asserted as copy exactly once. The `white-space` case exists because the hint is
 * authored as lines and nothing in `apps/web/src/styles.css` asks for them to be honoured; the module writes
 * it, so a card that stopped honouring it would fail here rather than read as a wall of text in a browser.
 */

import { describe, expect, it } from "vitest";
import {
  CARD_HINT_LINES,
  createCutsceneScreen,
  type CutsceneScreen,
  type CutsceneScreenElement,
} from "./cutscene-screen";

/**
 * A shot, taken off the screen's own `sync` instead of imported from `@rbr2/cutscene` — this project's tests
 * may not name another package (`no-restricted-imports`), and a record the screen cannot accept is precisely
 * what these tests should fail on.
 */
type Shot = NonNullable<Parameters<CutsceneScreen["sync"]>[0]>;

const VISIBLE = "is-visible";
const SINK = "is-pointer-sink";

/**
 * A card's whole text as of CUT-003: the word the `panel` step asked for, then the hint, one line each. The
 * assertions below read as `cardText("BUSTED")` so the word under test stays the thing being looked at; the
 * literal copy of the hint is asserted once, on its own.
 */
function cardText(word: string): string {
  return [word, ...CARD_HINT_LINES].join("\n");
}

class FakeElement implements CutsceneScreenElement {
  readonly classes = new Set<string>();
  /** `whiteSpace` is the card's (CUT-003); the fake starts it where a `<div>`'s stylesheet leaves it. */
  readonly style = { opacity: "0", whiteSpace: "normal" };
  readonly attributes = new Map<string, string>();
  textContent: string | null = null;

  readonly classList = {
    add: (...names: string[]): void => {
      for (const name of names) this.classes.add(name);
    },
    remove: (...names: string[]): void => {
      for (const name of names) this.classes.delete(name);
    },
  };

  setAttribute(name: string, value: string): void {
    this.attributes.set(name, value);
  }

  get visible(): boolean {
    return this.classes.has(VISIBLE);
  }

  get sinksPointers(): boolean {
    return this.classes.has(SINK);
  }
}

class FakeScreen {
  readonly overlay = new FakeElement();
  readonly fade = new FakeElement();
  readonly veil = new FakeElement();
  readonly screen: CutsceneScreen = createCutsceneScreen({
    overlay: this.overlay,
    fade: this.fade,
    veil: this.veil,
  });
}

function shot(panelAsset: string | null): Shot {
  return {
    cutsceneId: "cutscene.pause_catch" as Shot["cutsceneId"],
    stepIndex: 2,
    cameraPreset: "close",
    panelAsset,
  };
}

describe("cutscene screen (CUT-002)", () => {
  it("starts with nothing on screen", () => {
    const rig = new FakeScreen();
    rig.screen.sync(null);
    expect(rig.overlay.visible).toBe(false);
    expect(rig.fade.style.opacity).toBe("0");
    expect(rig.veil.sinksPointers).toBe(false);
  });

  it("draws the BUSTED card the `panel` step asks for, as text a player can read", () => {
    const rig = new FakeScreen();
    rig.screen.applyStep({ type: "panel", asset: "busted" });
    rig.screen.sync(shot("busted"));

    expect(rig.overlay.visible).toBe(true);
    expect(rig.overlay.textContent).toBe(cardText("BUSTED"));
    expect(rig.overlay.attributes.get("data-panel-asset")).toBe("busted");
  });

  it("labels any panel asset it is given, without a table of cutscene-specific strings", () => {
    const rig = new FakeScreen();
    rig.screen.applyStep({ type: "panel", asset: "panel_class_bored_01" });
    rig.screen.sync(shot("panel_class_bored_01"));
    expect(rig.overlay.textContent).toBe(cardText("PANEL CLASS BORED 01"));
  });

  it("says the world is held and how to get it back — the resume path CUT-003 is for", () => {
    // The copy itself is the contract a player reads, so it is asserted here rather than reached through
    // `cardText`: the word is `@rbr2/ui`'s Skip button's business, and "paused" is the fact the card owes.
    expect(CARD_HINT_LINES).toEqual(["SIM PAUSED", "SKIP TO RESUME"]);

    const busted = new FakeScreen();
    busted.screen.applyStep({ type: "panel", asset: "busted" });
    busted.screen.sync(shot("busted"));
    const bored = new FakeScreen();
    bored.screen.applyStep({ type: "panel", asset: "panel_class_bored_01" });
    bored.screen.sync(shot("panel_class_bored_01"));

    // The same two lines under both cards: this is not a table of per-beat strings, so no beat can be the one
    // that quietly stops telling the player how to get the world back.
    expect((busted.overlay.textContent ?? "").split("\n").slice(1)).toEqual([...CARD_HINT_LINES]);
    expect((bored.overlay.textContent ?? "").split("\n").slice(1)).toEqual([...CARD_HINT_LINES]);
  });

  it("keeps the hint on its own lines, which is the only thing pre-line is for", () => {
    const rig = new FakeScreen();
    rig.screen.applyStep({ type: "panel", asset: "busted" });
    rig.screen.sync(shot("busted"));
    // A `<div>` with no `white-space` in its rule collapses the newlines into spaces, and the card becomes one
    // 6rem sentence. `styles.css` is RNDR-009's path this wave, so the module writes it.
    expect(rig.overlay.style.whiteSpace).toBe("pre-line");

    rig.screen.sync(null);
    expect(rig.overlay.style.whiteSpace).toBe("normal");
  });

  it("takes the card down with the shot, because no step in the timeline took it down", () => {
    const rig = new FakeScreen();
    rig.screen.applyStep({ type: "panel", asset: "busted" });
    rig.screen.sync(shot("busted"));
    // Skipped or retired: the tracker is empty, and the card has to go on the same frame.
    rig.screen.sync(null);
    expect(rig.overlay.visible).toBe(false);
    expect(rig.veil.sinksPointers).toBe(false);
    expect(rig.fade.style.opacity).toBe("0");
  });

  it("paints the fade as the two states the content asks for", () => {
    const rig = new FakeScreen();
    rig.screen.applyStep({ type: "fadeOut", ms: 400 });
    rig.screen.sync(shot("busted"));
    expect(rig.fade.style.opacity).toBe("1");

    rig.screen.applyStep({ type: "fadeIn", ms: 400 });
    rig.screen.sync(shot("busted"));
    expect(rig.fade.style.opacity).toBe("0");
  });

  it("holds the veil for exactly as long as the shot is up", () => {
    const rig = new FakeScreen();
    rig.screen.applyStep({ type: "setCamera", preset: "close" });
    rig.screen.sync(shot(null));
    expect(rig.veil.visible).toBe(true);
    expect(rig.veil.sinksPointers).toBe(true);

    // A bare `setCamera` hands the *camera* back to the player mid-shot (`cutscene-camera-park.ts`), but
    // the screen still belongs to a beat the player cannot skip and whose card is up — so the veil stays,
    // and the two rules disagree on purpose.
    rig.screen.applyStep({ type: "setCamera" });
    rig.screen.sync(shot("busted"));
    expect(rig.veil.sinksPointers).toBe(true);
    expect(rig.overlay.visible).toBe(true);

    rig.screen.sync(null);
    expect(rig.veil.sinksPointers).toBe(false);
  });

  it("drops its own fade on `resumeGame`, and the shot going null with it takes the rest", () => {
    const rig = new FakeScreen();
    rig.screen.applyStep({ type: "panel", asset: "busted" });
    rig.screen.applyStep({ type: "fadeOut", ms: 400 });
    rig.screen.applyStep({ type: "setCamera", preset: "close" });
    rig.screen.sync(shot("busted"));
    expect(rig.fade.style.opacity).toBe("1");

    // `resumeGame` is the tracker's own cue to retire the shot (`packages/cutscene/src/shot.ts`), so the
    // frame after it the screen is handed `null`. The dim is the only thing here that is the screen's own
    // state, and it must not survive into live gameplay as a dark screen.
    rig.screen.applyStep({ type: "resumeGame" });
    rig.screen.sync(null);
    expect(rig.fade.style.opacity).toBe("0");
    expect(rig.overlay.visible).toBe(false);
    expect(rig.veil.sinksPointers).toBe(false);
  });

  it("goes dark on dispose and stops listening to steps afterwards", () => {
    const rig = new FakeScreen();
    rig.screen.applyStep({ type: "setCamera", preset: "close" });
    rig.screen.sync(shot(null));
    expect(rig.veil.sinksPointers).toBe(true);

    rig.screen.dispose();
    expect(rig.veil.sinksPointers).toBe(false);
    expect(rig.overlay.visible).toBe(false);

    rig.screen.applyStep({ type: "panel", asset: "busted" });
    rig.screen.sync(shot("busted"));
    expect(rig.overlay.visible).toBe(false);
  });
});