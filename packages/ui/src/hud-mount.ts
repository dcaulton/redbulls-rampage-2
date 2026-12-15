/**
 * UI-001 — snapshot to DOM: build once, patch on change.
 *
 * `hud-state.ts` decides what is true, `hud-render.ts` decides what that looks like, and this
 * file is the only place that owns nodes. It builds the tree from the first snapshot and patches
 * afterwards: HUD state changes a dozen times a second during a prank, and rebuilding the tree
 * would drop focus from the pause button mid-click and make the widgets flicker.
 *
 * Two deliberate limits:
 *
 * - **Keyed, but not reordered.** Children are matched by `key` and appended when new, which is
 *   what the two list widgets need — they are append-only and drop from the front, so a key match
 *   is already in DOM order. `HudNode` has no `insertBefore` on purpose; a HUD that needed
 *   reordering would want a real diffing library instead of this one.
 * - **Buttons are wired at creation and unwired at destruction.** `hidden` in a spec is a class,
 *   not a removal, so the pause and skip buttons are created once and their listeners live exactly
 *   as long as their nodes (07:255 needs the resume button live while the game is paused).
 */

import type { InputAction } from "@rbr2/shared";
import type { HudNode, HudSurface } from "./dom-surface";
import { buildHudTree, type HudElementSpec } from "./hud-render";
import {
  createHudState,
  type HudSnapshot,
  type HudState,
  type HudStateOptions,
  type HudSubtitleRequest,
} from "./hud-state";
import { HUD_CSS, HUD_STYLE_ID } from "./hud-styles";

/** Class the skin hides with; `hidden` on a spec is translated into this by `normalize`. */
export const HUD_HIDDEN_CLASS = "is-hidden";

export type HudStylesOption = false | { readonly css?: string; readonly id?: string };

export interface HudMountOptions extends Omit<HudStateOptions, "onChange"> {
  /** The host the HUD renders into — `createDomSurface(...)` in production (Note 5). */
  readonly surface: HudSurface;
  /** Pass false where the host ships `HUD_CSS` itself. */
  readonly styles?: HudStylesOption;
}

export interface HudHandle extends HudState {
  /** The `.rbr2-hud` node. Attached on mount, detached on dispose. */
  readonly root: HudNode;
  /** Look up a widget by its `HudWidgetKey` — the seam boot tests and the dev overlay use. */
  readonly nodeFor: (key: string) => HudNode | undefined;
  /** How many times the tree has been built or patched. */
  readonly renderCount: () => number;
}

interface Mounted {
  node: HudNode;
  spec: HudElementSpec;
  children: Mounted[];
  /** Click-listener removers, run when this node is destroyed. */
  teardown: (() => void)[];
}

export function mountHud(options: HudMountOptions): HudHandle {
  const { surface } = options;
  if (options.styles !== false) {
    surface.injectStyles(options.styles?.css ?? HUD_CSS, options.styles?.id ?? HUD_STYLE_ID);
  }

  const nodes = new Map<string, Mounted>();
  let rootMounted: Mounted | null = null;
  let renderCount = 0;
  let disposed = false;

  function render(snapshot: HudSnapshot): void {
    if (disposed) return;
    const tree = normalize(buildHudTree(snapshot));
    if (rootMounted === null) {
      rootMounted = createNode(tree);
      surface.attach(rootMounted.node);
    } else {
      patch(rootMounted, tree);
    }
    renderCount += 1;
  }

  // `state` is referenced inside `onChange` before the declaration finishes; that closure only
  // ever runs from a bus event or a `frame()`, both of which happen after construction.
  const state: HudState = createHudState({
    bus: options.bus,
    now: options.now,
    onPauseChange: options.onPauseChange,
    onSkipRequest: options.onSkipRequest,
    popupTtlMs: options.popupTtlMs,
    notificationTtlMs: options.notificationTtlMs,
    promptTtlMs: options.promptTtlMs,
    subtitleTtlMs: options.subtitleTtlMs,
    warn: options.warn,
    onChange: () => render(state.snapshot()),
  });
  render(state.snapshot());

  function createNode(spec: HudElementSpec): Mounted {
    const node = surface.create(spec.tag, spec.className);
    if (spec.attrs !== undefined) {
      for (const [name, value] of Object.entries(spec.attrs)) {
        node.setAttribute(name, value);
      }
    }
    if (spec.text !== undefined) node.setTextContent(spec.text);

    const mounted: Mounted = { node, spec, children: [], teardown: [] };
    if (spec.key === "resume-button") {
      mounted.teardown.push(node.onClick(() => state.togglePause()));
    } else if (spec.key === "skip-button") {
      mounted.teardown.push(node.onClick(() => state.requestSkip()));
    }
    nodes.set(String(spec.key), mounted);

    for (const child of spec.children ?? []) {
      const childMounted = createNode(child);
      node.appendChild(childMounted.node);
      mounted.children.push(childMounted);
    }
    return mounted;
  }

  function patch(mounted: Mounted, spec: HudElementSpec): void {
    setClasses(mounted.node, mounted.spec.className, spec.className);
    setAttributes(mounted.node, mounted.spec.attrs, spec.attrs);
    const nextText = spec.text ?? "";
    if ((mounted.spec.text ?? "") !== nextText) mounted.node.setTextContent(nextText);
    mounted.spec = spec;

    const incoming = spec.children ?? [];
    const remaining = [...mounted.children];
    const nextChildren: Mounted[] = [];
    for (const childSpec of incoming) {
      const index = remaining.findIndex((child) => String(child.spec.key) === String(childSpec.key));
      if (index >= 0) {
        const existing = remaining.splice(index, 1)[0];
        if (existing !== undefined) {
          patch(existing, childSpec);
          nextChildren.push(existing);
        }
      } else {
        const created = createNode(childSpec);
        mounted.node.appendChild(created.node);
        nextChildren.push(created);
      }
    }
    for (const orphan of remaining) {
      mounted.node.removeChild(orphan.node);
      destroy(orphan);
    }
    mounted.children = nextChildren;
  }

  function destroy(mounted: Mounted): void {
    nodes.delete(String(mounted.spec.key));
    for (const unsubscribe of mounted.teardown.splice(0, mounted.teardown.length)) {
      unsubscribe();
    }
    for (const child of mounted.children) destroy(child);
  }

  const handle: HudHandle = {
    get root(): HudNode {
      if (rootMounted === null) throw new Error("@rbr2/ui: HUD is not mounted");
      return rootMounted.node;
    },
    nodeFor: (key: string) => nodes.get(key)?.node,
    renderCount: () => renderCount,
    snapshot: () => state.snapshot(),
    revision: () => state.revision(),
    frame: (nowMs?: number) => state.frame(nowMs),
    togglePause: () => state.togglePause(),
    setPaused: (paused: boolean) => state.setPaused(paused),
    showSubtitle: (request: HudSubtitleRequest) => state.showSubtitle(request),
    requestSkip: () => state.requestSkip(),
    receiveAction: (action: InputAction) => state.receiveAction(action),
    dispose: () => {
      if (disposed) return;
      disposed = true;
      state.dispose();
      if (rootMounted !== null) {
        surface.detach(rootMounted.node);
        destroy(rootMounted);
        rootMounted = null;
      }
    },
  };
  return handle;
}

/**
 * Turn `hidden` into the class + ARIA pair the skin hides with, so the patcher only ever
 * compares two things it already compares: class lists and attribute maps.
 *
 * `aria-hidden` rather than `hidden`: the panels are positioned overlays, and a browser's
 * `hidden` attribute fights the skin's `display: flex` far more often than it helps.
 */
function normalize(spec: HudElementSpec): HudElementSpec {
  const className = spec.hidden ? `${spec.className} ${HUD_HIDDEN_CLASS}` : spec.className;
  const normalized: HudElementSpec = { tag: spec.tag, className, key: spec.key };
  const attrs = spec.hidden
    ? { ...(spec.attrs ?? {}), "aria-hidden": "true" }
    : spec.attrs;
  if (attrs !== undefined) normalized.attrs = attrs;
  if (spec.text !== undefined) normalized.text = spec.text;
  if (spec.children !== undefined) normalized.children = spec.children.map(normalize);
  return normalized;
}

function setClasses(node: HudNode, previous: string, next: string): void {
  if (previous === next) return;
  const before = new Set(classList(previous));
  const after = new Set(classList(next));
  for (const name of before) {
    if (!after.has(name)) node.removeClass(name);
  }
  for (const name of after) {
    if (!before.has(name)) node.addClass(name);
  }
}

function classList(value: string): string[] {
  return value.split(/\s+/).filter((name) => name.length > 0);
}

/**
 * Only attributes this layer set are ever removed. A host that decorates a HUD node itself (a
 * test id, an analytics tag) keeps its own attributes across a patch.
 */
function setAttributes(
  node: HudNode,
  previous: Readonly<Record<string, string>> | undefined,
  next: Readonly<Record<string, string>> | undefined,
): void {
  if (previous !== undefined) {
    for (const name of Object.keys(previous)) {
      if (next === undefined || !(name in next)) node.removeAttribute(name);
    }
  }
  if (next !== undefined) {
    for (const [name, value] of Object.entries(next)) {
      if (previous?.[name] !== value) node.setAttribute(name, value);
    }
  }
}

