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
 *   - `#input-veil` is the DOM-level half of holding a shot. The rig is already safe: boot's input system
 *     drops the camera gesture while `cutscene.simulationPaused` (`boot.ts`). The page is not —
 *     `attachPointerLockRequest` is a left-click listener on the canvas that no sim gate reaches, so a click
 *     thrown at a frozen world during the beat would take pointer lock, and pointerdown keeps routing to UI
 *     whose systems are not ticking. The veil is a `pointer-events` sink over the page for exactly as long as
 *     a shot is up, released on the same frame the shot is. It swallows pointer events only, never keyboard,
 *     and the HUD sits deliberately *above* it (`.ui-root { z-index: 55 }`) so Skip stays clickable — F-1.
 *
 * The DOM is reached through an element port so boot, not this module, decides which nodes are the
 * screen's, and so the tests here run without jsdom — `apps/web` has never had DOM in a test, and
 * inventing a fake element tree is not worth the fake.
 *
 * CUT-003 adds the other half of the card. The word says what happened; it does not say what the machine is
 * doing about it or what the player can do next. Canon is that a cutscene holds the world and is skipped
 * straight out of (D-315, 03's BUSTED beat), and the control that honours it is the HUD's Skip button — in
 * `.ui-root`, which `apps/web/src/styles.css:52` stacks at z-index 55, deliberately *above* the veil (50) and
 * the card (40) so it stays clickable mid-beat; `e2e/smoke.spec.ts:779` is that button's gate. The shell could
 * not add a word to the button without editing `packages/ui`, and the veil swallows everything under it, so the
 * card is where the shell says the rest: the world is held, and Skip gives it back. `data-panel-asset` keeps
 * carrying the bare asset, so keying a stylesheet on an asset still works exactly as CUT-002 left it.
 *
 * The hint is the card's own text rather than a second element, because this module's host is three nodes
 * `index.html` already declares and boot already hands over — inventing a fourth would be a boot change
 * (`boot.ts` is not this packet's to edit). It is the same `textContent` on every card on purpose: holding the
 * simulation is true of every beat the shell ships, and `cardTextFor` is a join, not a table of per-beat
 * strings, so a beat that ever stops holding the world needs a rule here rather than another string.
 */

import type { CutsceneShot } from "@rbr2/cutscene";
import type { CutsceneStep } from "@rbr2/shared";

/** The class that makes one of these three elements visible (index.html owns what it means). */
const VISIBLE_CLASS = "is-visible";

/** The class that hands the window's clicks to the veil instead of the canvas. */
const POINTER_SINK_CLASS = "is-pointer-sink";

/**
 * The two lines under every card (CUT-003): what the beat is doing to the world, and how to get it back.
 *
 * Authored as separate lines because that is how they read on a card a player glances at once, and short
 * because the card's font is `700 clamp(2rem, 9vw, 6rem)/1` at `apps/web/src/styles.css:298` — a stylesheet this
 * packet does not own. At that size the widest of these, `SKIP TO RESUME`, is about 0.9 of the viewport's
 * width at every clamp stop (the `9vw` middle term scales with it), so the hint cannot push the card past the
 * window, and three lines reach roughly 0.4 of its height at 720p. Sizing the hint *below* the word is
 * `styles.css`'s call and is filed as a follow-up rather than guessed at from here.
 */
export const CARD_HINT_LINES: readonly string[] = Object.freeze(["SIM PAUSED", "SKIP TO RESUME"]);

/** What the card's `white-space` has to be for the hint's line breaks to be breaks. */
const CARD_WHITE_SPACE = "pre-line";

/** What it goes back to with the card down: prose rules, which is what nothing in particular is claimed about. */
const DEFAULT_WHITE_SPACE = "normal";

export interface CutsceneScreenElement {
  readonly classList: {
    add(...names: string[]): void;
    remove(...names: string[]): void;
  };
  /**
   * The two members this module paints. `opacity` is the fade's whole contract; `whiteSpace` (CUT-003) is the
   * card's, and is optional because a host node that carries only opacity is still a valid host — the module
   * writes it, never reads it, and a host that cannot carry it loses the hint's line breaks and nothing else.
   * A real `HTMLElement` carries both.
   */
  readonly style: { opacity: string; whiteSpace?: string };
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

/**
 * Everything the card says (CUT-003): the word the `panel` step asked for, then the hint. A join rather than a
 * lookup — the label rule stays `cardLabelFor`'s, and the hint is the same for every beat the shell ships
 * because every one of them holds the simulation.
 */
function cardTextFor(panelAsset: string): string {
  return [cardLabelFor(panelAsset), ...CARD_HINT_LINES].join("\n");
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
      host.overlay.textContent = cardTextFor(panelAsset);
      host.overlay.setAttribute("data-panel-asset", panelAsset);
      // The hint is authored as lines, and `index.html`'s card is a bare `<div>` whose stylesheet rule
      // (`styles.css:292`) declares no `white-space` — left alone, the newlines collapse to spaces and the
      // card reads as one sentence wrapped at 6rem. Written here rather than in the stylesheet because
      // `styles.css` belongs to RNDR-009 this wave; `CARD_HINT_LINES` documents the layout budget.
      host.overlay.style.whiteSpace = CARD_WHITE_SPACE;
      host.overlay.classList.add(VISIBLE_CLASS);
    } else {
      host.overlay.style.whiteSpace = DEFAULT_WHITE_SPACE;
      host.overlay.classList.remove(VISIBLE_CLASS);
    }
    host.fade.style.opacity = dimmed ? "1" : "0";
    // Up for exactly as long as a shot is: while the beat owns the screen, nothing under it takes a click —
    // not the canvas's pointer-lock request, not UI whose systems the beat has stopped. Note this is
    // deliberately *not* the park's rule: a bare `setCamera`
    // hands the camera back to the player mid-shot (`cutscene-camera-park.ts`) while the screen stays the
    // cutscene's, so the veil outlives that hand-back on purpose. Two readers of the preset token would be
    // how the pointer and camera fall out.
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