/**
 * The cutscene screen (CUT-002) — boot-owned DOM for what a timeline has on screen.
 *
 * Three elements, three tokens from the shipped `cutscene.pause_catch` timeline:
 *
 *   - `#cutscene-overlay` draws the card `panel busted` asks for. 07 already settles what that card *is*
 *     ("the full-screen BUSTED state overlay, with the heat gauge emptying"), and it is not the HUD's
 *     `#ui-root` business to know a cutscene exists: `hud-pipeline.ts` writes DOM from inside the
 *     renderer's transform, and if it read cutscene state it would be the only place in the render side
 *     that does. The asset it draws arrives on the shot rather than read off the `panel` step:
 *     `packages/cutscene/src/shot.ts` is already the shell's answer to "which panel is up", and a second
 *     copy of that rule is how a card and its asset start disagreeing mid-beat.
 *   - `#cutscene-fade` carries `fadeOut`/`fadeIn`, which are the reason this module is step-driven at
 *     all. Neither step carries a duration the render loop could interpolate against — `timeline.ts`
 *     parses `ms`, and nothing reads it — so the pair paints as two instantaneous states, which is what
 *     the timeline means: the card appears through a dip rather than a pop.
 *   - `#input-veil` is what makes the packet's `setCamera` step survive the rest of boot. The loop
 *     rebuilds the camera from scratch every frame, and `camera-gestures.ts` (P8) only suppresses mouse
 *     gestures while the simulation is held; `heat.freeze` decays every tick (03:142 — only
 *     `heat.freezetime` is frozen), and `heat.busted` ends a street BUSTED at zero — so without a held
 *     veil the card would be an eight-second countdown to the run ending, with a rig the player can drag
 *     off the close-up mid-beat. Holding it for the duration of the shot is the narrowest thing that
 *     answers both, and it is released on the same frame the shot is.
 *
 * The DOM is reached through an element port so boot, not this module, decides which nodes are the
 * screen's, and so the tests here run without jsdom — `apps/web` has never had DOM in a test, and
 * inventing a fake element tree is not worth the fake.
 */

import type { CutsceneShot } from "@rbr2/cutscene";
import type { CutsceneStep } from "@rbr2/shared";

/** The class that makes one of these three elements visible (index.html owns what it means). */
const VISIBLE_CLASS = "is-visible";

/** The class that hands the window's clicks to the veil instead of the canvas. */
const POINTER_SINK_CLASS = "is-pointer-sink";

export interface CutsceneScreenElement {
  readonly classList: {
    add(...names: string[]): void;
    remove(...names: string[]): void;
  };
  readonly style: { opacity: string };
  textContent: string | null;
  setAttribute(name: string, value: string): void;
}

export interface CutsceneScreenHost {
  /** The card `panel` brings up. */
  readonly overlay: CutsceneScreenElement;
  /** The full-screen dim `fadeOut`/`fadeIn` drive. */
  readonly fade: CutsceneScreenElement;
  /** The transparent sink that swallows clicks and wheel-zoom while a shot is up. */
  readonly veil: CutsceneScreenElement;
}

export interface CutsceneScreen {
  /**
   * React to the step the manager just applied. Must run **before `sync`, and before the renderer
   * composites the frame this step belongs to** — a step and the thing it put on screen have to reach
   * the same frame or the cutscene stutters one frame per step.
   */
  applyStep(step: CutsceneStep): void;
  /** Every frame: keeps the input veil honest and takes everything down when the shot is gone. */
  sync(shot: CutsceneShot | null): void;
  dispose(): void;
}

/** The card's text: a panel asset slug is a label, uppercased, with its separators as spaces. */
function cardLabelFor(panelAsset: string): string {
  return panelAsset.replace(/[_-]+/g, " ").toUpperCase();
}

export function createCutsceneScreen(host: CutsceneScreenHost): CutsceneScreen {
  let dimmed = false;
  let disposed = false;

  function paint(shot: CutsceneShot | null): void {
    // The card's asset comes from the shot, not from this module: `createCutsceneShotTracker`
    // (packages/cutscene/src/shot.ts) is already the shell's one answer to "which panel is up", and a second
    // copy of the "a `panel` holds until the step that replaces it" rule is how a card and a panel asset
    // begin disagreeing mid-beat.
    const panelAsset = shot?.panelAsset ?? null;
    if (panelAsset !== null) {
      host.overlay.textContent = cardLabelFor(panelAsset);
      host.overlay.setAttribute("data-panel-asset", panelAsset);
      host.overlay.classList.add(VISIBLE_CLASS);
    } else {
      host.overlay.classList.remove(VISIBLE_CLASS);
    }
    host.fade.style.opacity = dimmed ? "1" : "0";
    // Up for exactly as long as a shot is: while the beat owns the screen the player cannot skip it, and
    // heat keeps decaying under a paused sim (03:142 — only `heat.freezetime` is frozen), so a live wheel
    // over a BUSTED card lets the player scroll the countdown the beat is holding for them. Note this is
    // deliberately *not* the park's rule: a bare `setCamera` hands the camera back to the player mid-shot
    // (`cutscene-camera-park.ts`) while the screen stays the cutscene's, so the veil outlives that
    // hand-back on purpose. Two readers of the preset token would be how the pointer and camera fall out.
    if (shot !== null) host.veil.classList.add(VISIBLE_CLASS, POINTER_SINK_CLASS);
    else host.veil.classList.remove(VISIBLE_CLASS, POINTER_SINK_CLASS);
  }

  function release(): void {
    dimmed = false;
  }

  return Object.freeze({
    applyStep(step: CutsceneStep): void {
      if (disposed) return;
      switch (step.type) {
        case "fadeOut":
          dimmed = true;
          break;
        case "fadeIn":
          dimmed = false;
          break;
        case "resumeGame":
          // The timeline is handing the screen back. The tracker retires the shot on this same step, which
          // takes the card and the veil down with it; `dimmed` is the one thing here that is this module's
          // own state, and a fade left switched on would be a dark screen over live gameplay.
          release();
          break;
        // `panel` is deliberately unread: {@link CutsceneScreen.sync} paints the card from the shot, and the
        // shot is the tracker's answer rather than a second copy of the same rule. `setCamera` is unread for
        // a different reason — the veil's rule is about whose shot is up, not about which framing is
        // showing, and `cutscene-camera-park.ts` is the shell's only reader of that token. A second reader
        // is how the pointer and the camera end up disagreeing mid-beat.
        default:
          // `wait`/`emit`/`lockPlayer`/`unlockPlayer`/`show`/`hide`/`bark` change nothing on this screen.
          break;
      }
    },

    sync(shot: CutsceneShot | null): void {
      if (disposed) return;
      // A shot that is gone was not released by its own timeline — skipped, aborted, or retired after
      // `finished`. Either way the screen goes back to the player on this frame.
      if (shot === null) release();
      paint(shot);
    },

    dispose(): void {
      disposed = true;
      release();
      paint(null);
    },
  });
}