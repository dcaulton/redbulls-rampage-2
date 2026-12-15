/**
 * UI-001 — the DOM port the HUD renders through.
 *
 * Why a port and not `HTMLElement` directly: 07:21-24 requires every unit test to run headless
 * in `node`, the root vitest config is `environment: "node"`, and jsdom is not a dependency
 * (`package.json` is Architecture's). So the renderer talks to `HudNode` / `HudSurface`, and
 * `createDomSurface` is the one file in the package allowed to touch `document`. This is the
 * same discipline `apps/web` uses for storage, loop drivers and the clock.
 *
 * The port is deliberately tiny: enough to set an attribute, swap a class, replace text, and
 * wire a click. Anything larger (layout, transitions, focus management) belongs to the skin in
 * `hud-styles.ts`, which ART-001 owns.
 */

import type { Unsubscribe } from "@rbr2/shared";

/** One element the HUD owns. */
export interface HudNode {
  setAttribute(name: string, value: string): void;
  removeAttribute(name: string): void;
  addClass(name: string): void;
  removeClass(name: string): void;
  /** Replaces all text content. The HUD never writes markup, so nothing here is HTML. */
  setTextContent(text: string): void;
  appendChild(child: HudNode): void;
  removeChild(child: HudNode): void;
  /** Only interactive widgets use this (07:435). */
  onClick(handler: () => void): Unsubscribe;
}

/** The host the HUD mounts into. */
export interface HudSurface {
  create(tag: string, className?: string): HudNode;
  /** Attach the HUD root. Called once by `mountHud`. */
  attach(root: HudNode): void;
  detach(root: HudNode): void;
  /** Install the skin. Must be idempotent — `id` is `HUD_STYLE_ID`. */
  injectStyles(css: string, id: string): void;
}

class DomHudNode implements HudNode {
  readonly element: HTMLElement;

  constructor(element: HTMLElement) {
    this.element = element;
  }

  setAttribute(name: string, value: string): void {
    this.element.setAttribute(name, value);
  }

  removeAttribute(name: string): void {
    this.element.removeAttribute(name);
  }

  addClass(name: string): void {
    this.element.classList.add(name);
  }

  removeClass(name: string): void {
    this.element.classList.remove(name);
  }

  setTextContent(text: string): void {
    this.element.textContent = text;
  }

  appendChild(child: HudNode): void {
    this.element.appendChild(domNodeOf(child).element);
  }

  removeChild(child: HudNode): void {
    this.element.removeChild(domNodeOf(child).element);
  }

  onClick(handler: () => void): Unsubscribe {
    const listener = (event: Event) => {
      // A HUD button is never a link; the default would be a form submit on the canvas page.
      event.preventDefault();
      handler();
    };
    this.element.addEventListener("click", listener);
    return () => this.element.removeEventListener("click", listener);
  }
}

/**
 * Options so a host can keep the skin out of `<head>` — the dev tools mount two HUDs side by
 * side in one document and must not inject the stylesheet twice under two ids.
 */
export interface DomSurfaceOptions {
  /** Element the skin is appended to. Defaults to `root.ownerDocument.head`. */
  readonly styleHost?: HTMLElement;
  /** Pass false where the host already ships the CSS itself. */
  readonly injectStyles?: boolean;
}

export function createDomSurface(root: HTMLElement, options: DomSurfaceOptions = {}): HudSurface {
  const doc = root.ownerDocument;
  const styleHost = options.styleHost ?? doc.head;
  const wantsStyles = options.injectStyles !== false;

  return {
    create(tag: string, className?: string): HudNode {
      const element = doc.createElement(tag);
      if (className !== undefined && className !== "") {
        element.className = className;
      }
      return new DomHudNode(element);
    },

    attach(node: HudNode): void {
      root.appendChild(domNodeOf(node).element);
    },

    detach(node: HudNode): void {
      const element = domNodeOf(node).element;
      if (element.parentNode === root) {
        root.removeChild(element);
      }
    },

    injectStyles(css: string, id: string): void {
      if (!wantsStyles) return;
      if (doc.getElementById(id) !== null) return;
      const style = doc.createElement("style");
      style.id = id;
      style.textContent = css;
      styleHost.appendChild(style);
    },
  };
}

/**
 * A foreign `HudNode` (a host's own double mounted into the real surface) is a wiring mistake
 * worth a loud failure: silently skipping it would leave HUD widgets missing at runtime with
 * nothing in the console explaining why.
 */
function domNodeOf(node: HudNode): DomHudNode {
  if (node instanceof DomHudNode) return node;
  throw new TypeError(
    "@rbr2/ui: node was not created by createDomSurface — a HudNode must come from the surface that mounts it.",
  );
}
