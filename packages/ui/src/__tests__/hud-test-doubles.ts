/**
 * UI-001 test doubles — shared by the package's unit tests.
 *
 * Two fakes, both deliberate:
 *
 * - **`FakeBus`** implements the real `EventBus` contract rather than mocking it, so a test that
 *   emits `heat.changed` exercises the same listener bookkeeping (unsubscribe on dispose,
 *   per-name dispatch) that `@rbr2/testing`'s `TestEventBus` pins from the other side.
 *   `@rbr2/testing` cannot be imported here: a `packages/<name>/src` file may import
 *   `@rbr2/shared` only
 *   (07 "Dependency rule", enforced by `no-restricted-imports` in `eslint.config.js`), and the
 *   test files live inside `src`.
 * - **`FakeSurface` / `FakeNode`** implement the HUD's own DOM port, which is the point of having
 *   a port: unit tests run under `environment: "node"` (07:21-24) with no jsdom and still assert
 *   the tree the player would see — classes, attributes, text, and which widget got clicked.
 */

import type {
  EventBus,
  GameEventName,
  GameEventListener,
  GameEventPayload,
  Unsubscribe,
} from "@rbr2/shared";
import type { HudNode, HudSurface } from "../dom-surface";

export class FakeBus implements EventBus {
  private readonly listeners = new Map<GameEventName, Set<GameEventListener<never>>>();
  /** Every emit in call order, so a test can assert the HUD emitted nothing at all. */
  readonly emitted: { name: GameEventName; payload: unknown }[] = [];

  on<K extends GameEventName>(name: K, listener: GameEventListener<K>): Unsubscribe {
    let set = this.listeners.get(name);
    if (set === undefined) {
      set = new Set<GameEventListener<never>>();
      this.listeners.set(name, set);
    }
    set.add(listener as GameEventListener<never>);
    return () => {
      this.listeners.get(name)?.delete(listener as GameEventListener<never>);
    };
  }

  once<K extends GameEventName>(name: K, listener: GameEventListener<K>): Unsubscribe {
    const wrapped = (payload: GameEventPayload<K>) => {
      unsubscribe();
      listener(payload);
    };
    const unsubscribe = this.on(name, wrapped);
    return unsubscribe;
  }

  emit<K extends GameEventName>(name: K, payload: GameEventPayload<K>): void {
    this.emitted.push({ name, payload });
    const set = this.listeners.get(name);
    if (set === undefined) return;
    for (const listener of [...set]) {
      (listener as (value: GameEventPayload<K>) => void)(payload);
    }
  }

  off<K extends GameEventName>(name: K, listener?: GameEventListener<K>): void {
    if (listener === undefined) {
      this.listeners.delete(name);
      return;
    }
    this.listeners.get(name)?.delete(listener as GameEventListener<never>);
  }

  clear(): void {
    this.listeners.clear();
  }

  listenerCount(name?: GameEventName): number {
    if (name !== undefined) return this.listeners.get(name)?.size ?? 0;
    let total = 0;
    for (const set of this.listeners.values()) total += set.size;
    return total;
  }
}

export class FakeNode implements HudNode {
  readonly children: FakeNode[] = [];
  readonly attributes = new Map<string, string>();
  readonly classList = new Set<string>();
  readonly clickHandlers: (() => void)[] = [];
  text = "";
  /** Times this node was removed from a parent — catches needless patch churn. */
  removedCount = 0;

  constructor(
    readonly tag: string,
    className: string,
  ) {
    for (const name of classes(className)) this.classList.add(name);
  }

  setAttribute(name: string, value: string): void {
    this.attributes.set(name, value);
  }

  removeAttribute(name: string): void {
    this.attributes.delete(name);
  }

  addClass(name: string): void {
    this.classList.add(name);
  }

  removeClass(name: string): void {
    this.classList.delete(name);
  }

  setTextContent(text: string): void {
    this.text = text;
  }

  appendChild(child: HudNode): void {
    this.children.push(asFake(child));
  }

  removeChild(child: HudNode): void {
    const target = asFake(child);
    const index = this.children.indexOf(target);
    if (index >= 0) this.children.splice(index, 1);
    target.removedCount += 1;
  }

  onClick(handler: () => void): Unsubscribe {
    this.clickHandlers.push(handler);
    return () => {
      const index = this.clickHandlers.indexOf(handler);
      if (index >= 0) this.clickHandlers.splice(index, 1);
    };
  }

  /** Fire every click listener, as a browser would. */
  click(): void {
    for (const handler of [...this.clickHandlers]) handler();
  }

  /** First node depth-first whose class list contains `name`. */
  findByClass(name: string): FakeNode | undefined {
    if (this.classList.has(name)) return this;
    for (const child of this.children) {
      const found = child.findByClass(name);
      if (found !== undefined) return found;
    }
    return undefined;
  }

  /** All text in subtree order — "what does the HUD say right now". */
  texts(): string[] {
    const out = this.text === "" ? [] : [this.text];
    for (const child of this.children) out.push(...child.texts());
    return out;
  }

  /** Tree dump for failure output. */
  dump(indent = 0): string {
    const pad = " ".repeat(indent);
    const attrs = [...this.attributes.entries()].map(([k, v]) => `${k}="${v}"`).join(" ");
    const head = `${pad}<${this.tag} class="${[...this.classList].join(" ")}" ${attrs}>${this.text}`;
    return [head, ...this.children.map((child) => child.dump(indent + 2))].join("\n");
  }
}

export class FakeSurface implements HudSurface {
  readonly created: FakeNode[] = [];
  readonly styleSheets: { css: string; id: string }[] = [];
  attached: FakeNode | null = null;
  detachCount = 0;

  create(tag: string, className = ""): HudNode {
    const node = new FakeNode(tag, className);
    this.created.push(node);
    return node;
  }

  attach(root: HudNode): void {
    this.attached = asFake(root);
  }

  detach(root: HudNode): void {
    asFake(root).removedCount += 1;
    this.detachCount += 1;
    if (this.attached === asFake(root)) this.attached = null;
  }

  injectStyles(css: string, id: string): void {
    this.styleSheets.push({ css, id });
  }

  /** Convenience for tests: the attached root, failing loudly when nothing is mounted. */
  root(): FakeNode {
    if (this.attached === null) throw new Error("nothing is attached to this surface");
    return this.attached;
  }
}

function asFake(node: HudNode): FakeNode {
  if (node instanceof FakeNode) return node;
  throw new TypeError("test double received a node it did not create");
}

function classes(value: string): string[] {
  return value.split(/\s+/).filter((name) => name.length > 0);
}

