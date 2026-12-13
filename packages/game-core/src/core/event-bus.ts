/**
 * Production event bus (CORE-001).
 *
 * The contract is `EventBus` in `@rbr2/shared`; 07_TECH_ARCHITECTURE.md "Event bus"
 * makes the implementation Game Core's job, which is why `apps/web` carried a
 * placeholder until this file existed (`temporary-event-bus.ts`, deleted by this
 * packet — its own comment asked for it).
 *
 * Semantics deliberately match `@rbr2/testing`'s `TestEventBus` wherever the contract
 * is silent, so a test double cannot pass a system the production bus would break:
 * listeners are a `Set` (registering the same function twice registers it once), and
 * dispatch iterates a snapshot so unsubscribing mid-emit cannot skip the listener
 * after it. One rule exists here and not in the double because production needs it and
 * tests do not: **a throwing listener must not take the tick down with it** — see
 * 07_TECH_ARCHITECTURE.md "Error handling" ("One system throwing must not take down
 * the frame").
 */

import type {
  EventBus,
  GameEventName,
  GameEventListener,
  GameEventPayload,
  Unsubscribe,
} from "@rbr2/shared";

/** Reported when a listener throws. The emit always continues regardless. */
export type ListenerErrorHandler = (info: {
  name: GameEventName;
  error: unknown;
  listenerCount: number;
}) => void;

export interface GameEventBusOptions {
  readonly onListenerError?: ListenerErrorHandler;
  /**
   * Prefix used when the default reporter logs. Kept injectable so tests can assert
   * the report happened without spying on `console`.
   */
  readonly errorReporter?: (message: string, error: unknown) => void;
}

const defaultErrorReporter = (message: string, error: unknown): void => {
  console.error(message, error);
};

type AnyListener = (payload: never) => void;

export class GameEventBus implements EventBus {
  private readonly listeners = new Map<GameEventName, Set<AnyListener>>();
  private readonly onListenerError: ListenerErrorHandler;
  private readonly errorReporter: (message: string, error: unknown) => void;

  constructor(options: GameEventBusOptions = {}) {
    this.onListenerError =
      options.onListenerError ??
      (({ name, error, listenerCount }): void => {
        this.errorReporter(
          `[rbr2] event listener for "${name}" threw; ${listenerCount - 1} listener(s) for that event may not have run this emit`,
          error,
        );
      });
    this.errorReporter = options.errorReporter ?? defaultErrorReporter;
  }

  on<K extends GameEventName>(name: K, listener: GameEventListener<K>): Unsubscribe {
    const set = this.listeners.get(name) ?? new Set<AnyListener>();
    set.add(listener as unknown as AnyListener);
    this.listeners.set(name, set);
    return () => {
      this.off(name, listener);
    };
  }

  once<K extends GameEventName>(name: K, listener: GameEventListener<K>): Unsubscribe {
    const off = this.on(name, ((payload: GameEventPayload<K>): void => {
      off();
      listener(payload);
    }) as GameEventListener<K>);
    return off;
  }

  /**
   * Fire every listener registered for `name`.
   *
   * The snapshot (`[...set]`) is load-bearing: a listener that unsubscribes itself or
   * another must not shift the iteration and silently skip a listener for the same
   * event. Listeners added during an emit are *not* called by that emit — re-entrant
   * subscription firing itself would make one event cascade unbounded.
   */
  emit<K extends GameEventName>(name: K, payload: GameEventPayload<K>): void {
    const set = this.listeners.get(name);
    if (!set || set.size === 0) return;
    const snapshot = [...set];
    for (const listener of snapshot) {
      try {
        (listener as unknown as GameEventListener<K>)(payload);
      } catch (error) {
        this.onListenerError({ name, error, listenerCount: snapshot.length });
      }
    }
  }

  off<K extends GameEventName>(name: K, listener?: GameEventListener<K>): void {
    if (!listener) {
      this.listeners.delete(name);
      return;
    }
    const set = this.listeners.get(name);
    if (!set) return;
    set.delete(listener as unknown as AnyListener);
    // Drop emptied keys so `listenerCount()` does not keep counting dead event names
    // and the debug overlay's listener line stays a real leak signal (07:389).
    if (set.size === 0) this.listeners.delete(name);
  }

  clear(): void {
    this.listeners.clear();
  }

  listenerCount(name?: GameEventName): number {
    if (name) return this.listeners.get(name)?.size ?? 0;
    let total = 0;
    for (const set of this.listeners.values()) total += set.size;
    return total;
  }

  /** Event names that currently have at least one listener — for overlay diagnostics. */
  subscribedEvents(): GameEventName[] {
    return [...this.listeners.keys()];
  }
}
