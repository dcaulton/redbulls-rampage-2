import type {
  EventBus,
  GameEventName,
  GameEventListener,
  GameEventPayload,
  Unsubscribe,
} from "@rbr2/shared";

export interface RecordedEvent<K extends GameEventName = GameEventName> {
  readonly name: K;
  readonly payload: GameEventPayload<K>;
  readonly at: number;
}

/**
 * Event bus for tests: real `EventBus` semantics plus a recording log and
 * throw-on-unexpected-listener-error behaviour.
 *
 * The production bus is owned by Game Core (CORE-001). This double exists so
 * cross-system event assertions are possible before that packet lands, and so
 * listener-ordering / unsubscribe-leak rules are pinned by tests rather than
 * assumed (07 acceptance: "no cross-system deep calls").
 */
export class TestEventBus implements EventBus {
  private readonly listeners = new Map<GameEventName, Set<GameEventListener<never>>>();
  private readonly log: RecordedEvent[] = [];
  private clock = 0;

  /** Every emit in order, oldest first. */
  get events(): readonly RecordedEvent[] {
    return this.log;
  }

  of<K extends GameEventName>(name: K): readonly GameEventPayload<K>[] {
    return this.log.filter((e) => e.name === name).map((e) => e.payload as GameEventPayload<K>);
  }

  count(name?: GameEventName): number {
    if (!name) return this.log.length;
    return this.log.filter((e) => e.name === name).length;
  }

  /** Drop the recording log without touching subscriptions. */
  clearLog(): void {
    this.log.length = 0;
    this.clock = 0;
  }

  on<K extends GameEventName>(name: K, listener: GameEventListener<K>): Unsubscribe {
    const set = this.listeners.get(name) ?? new Set<GameEventListener<never>>();
    set.add(listener as GameEventListener<never>);
    this.listeners.set(name, set);
    return () => {
      this.listeners.get(name)?.delete(listener as GameEventListener<never>);
    };
  }

  once<K extends GameEventName>(name: K, listener: GameEventListener<K>): Unsubscribe {
    const wrapped: GameEventListener<K> = (payload) => {
      off();
      listener(payload);
    };
    const off = this.on(name, wrapped);
    return off;
  }

  emit<K extends GameEventName>(name: K, payload: GameEventPayload<K>): void {
    this.log.push({ name, payload, at: this.clock++ });
    const set = this.listeners.get(name);
    if (!set) return;
    for (const listener of [...set]) {
      (listener as (p: GameEventPayload<K>) => void)(payload);
    }
  }

  off<K extends GameEventName>(name: K, listener?: GameEventListener<K>): void {
    if (!listener) {
      this.listeners.delete(name);
      return;
    }
    this.listeners.get(name)?.delete(listener as GameEventListener<never>);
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

  /** Assert helper: throws if any listener is still subscribed (leak check). */
  assertNoListeners(): void {
    const total = this.listenerCount();
    if (total !== 0) {
      throw new Error(`TestEventBus: ${total} listener(s) still subscribed — subscription leak`);
    }
  }
}
