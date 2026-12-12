import type {
  EventBus,
  GameEventName,
  GameEventListener,
  GameEventPayload,
  Unsubscribe,
} from "@rbr2/shared";

/**
 * Minimal in-memory event bus.
 *
 * The canonical implementation is owned by Game Core (07: game-core owns "Event
 * bus implementation") and arrives with CORE-001. It lives here, in
 * architecture-owned territory, only so the boot sequence and driver loop are
 * runnable before that packet exists. CORE-001 replaces this import site; the
 * contract in @rbr2/shared does not change.
 */
export class TemporaryEventBus implements EventBus {
  private readonly listeners = new Map<GameEventName, Set<GameEventListener<never>>>();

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
}
