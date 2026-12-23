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
 * The veil is the one that saves the beat from the rest of boot. `heat.freeze` decays every tick (03:142
 * — only `heat.freezetime` is frozen) and `heat.busted` ends a street BUSTED at zero, so a card that
 * leaves the wheel live turns a 2.4-second beat into an eight-second countdown the player scrolls through.
 * Both ends are asserted: held for the shot, gone with the shot. The release matters because a veil that
 * outlives the beat eats the player's clicks, and nothing else owns `pointer-events` on the canvas.
 */

import { describe, expect, it } from "vitest";
import { createCutsceneScreen, type CutsceneScreen, type CutsceneScreenElement } from "./cutscene-screen";

/**
 * A shot, taken off the screen's own `sync` instead of imported from `@rbr2/cutscene` — this project's tests
 * may not name another package (`no-restricted-imports`), and a record the screen cannot accept is precisely
 * what these tests should fail on.
 */
type Shot = NonNullable<Parameters<CutsceneScreen["sync"]>[0]>;

const VISIBLE = "is-visible";
const SINK = "is-pointer-sink";

class FakeElement implements CutsceneScreenElement {
  readonly classes = new Set<string>();
  readonly style = { opacity: "0" };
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
    expect(rig.overlay.textContent).toBe("BUSTED");
    expect(rig.overlay.attributes.get("data-panel-asset")).toBe("busted");
  });

  it("labels any panel asset it is given, without a table of cutscene-specific strings", () => {
    const rig = new FakeScreen();
    rig.screen.applyStep({ type: "panel", asset: "panel_class_bored_01" });
    rig.screen.sync(shot("panel_class_bored_01"));
    expect(rig.overlay.textContent).toBe("PANEL CLASS BORED 01");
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