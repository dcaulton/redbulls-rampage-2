/**
 * The production event bus (CORE-001).
 *
 * The semantics pinned here are the ones `packages/testing`'s `TestEventBus` already
 * implies and the ones a later game system cannot recover by reading the contract: the
 * contract in `@rbr2/shared` says only `on`/`once`/`emit`/`off`/`clear`/`listenerCount`,
 * so whether a listener that throws kills the frame, whether re-subscribing mid-emit
 * fires in that emit, and whether `listenerCount()` keeps counting a name whose
 * listeners all left are all unpinned — and all three decide how a leak or a silent
 * stall in a Wave 2 system shows up in the debug overlay.
 *
 * Real event names from `GameEventMap` are used rather than invented ones: the payload
 * types come from `@rbr2/shared` and the bus must not need a cast to accept them.
 */

import type { GameEventName } from "@rbr2/shared";
import { describe, expect, it, vi } from "vitest";
import { GameEventBus, type ListenerErrorHandler } from "./event-bus";

interface Reported {
  name: GameEventName;
  error: unknown;
  listenerCount: number;
}

/** Bus wired so nothing reaches `console` and every listener failure is inspectable. */
const harness = (): { bus: GameEventBus; reported: Reported[] } => {
  const reported: Reported[] = [];
  // Typed as the exported handler type on purpose: the shape the bus promises to call is
  // part of this file's coverage, not just the report contents.
  const onListenerError: ListenerErrorHandler = (info) => {
    reported.push(info);
  };
  const bus = new GameEventBus({ onListenerError, errorReporter: () => undefined });
  return { bus, reported };
};

describe("GameEventBus: subscribing", () => {
  it("detaches on the unsubscribe handle `on` returns", () => {
    const { bus } = harness();
    const seen: number[] = [];
    const off = bus.on("zone.entered", ({ zoneId }) => seen.push(zoneId.length));

    bus.emit("zone.entered", { zoneId: "zone.midtown" });
    expect(seen).toHaveLength(1);

    off();
    bus.emit("zone.entered", { zoneId: "zone.midtown" });
    expect(seen).toHaveLength(1);
    expect(bus.listenerCount("zone.entered")).toBe(0);
  });

  it("registers the same function once for the same event", () => {
    const { bus } = harness();
    const listener = vi.fn();
    bus.on("heat.changed", listener);
    bus.on("heat.changed", listener);

    expect(bus.listenerCount("heat.changed")).toBe(1);
    bus.emit("heat.changed", { from: 0, to: 1, reason: "prank" });
    expect(listener).toHaveBeenCalledTimes(1);
  });

  it("keeps the same function separate across two event names", () => {
    const { bus } = harness();
    const listener = vi.fn();
    bus.on("zone.entered", listener);
    bus.on("zone.exited", listener);

    expect(bus.listenerCount("zone.entered")).toBe(1);
    expect(bus.listenerCount("zone.exited")).toBe(1);
    expect(bus.listenerCount()).toBe(2);
  });

  it("fires `once` exactly once and removes it before the listener runs", () => {
    const { bus } = harness();
    const seen: string[] = [];
    bus.once("audio.bark", ({ barkId }) => {
      seen.push(barkId);
      // The wrapper has already detached, so a listener that inspects its own
      // registration during the emit sees the truth rather than a stale count.
      expect(bus.listenerCount("audio.bark")).toBe(0);
    });

    bus.emit("audio.bark", { barkId: "bark.0", speaker: "char.guard" });
    bus.emit("audio.bark", { barkId: "bark.1", speaker: "char.guard" });

    expect(seen).toEqual(["bark.0"]);
  });

  it("never fires a `once` whose handle was dropped before the emit", () => {
    const { bus } = harness();
    const listener = vi.fn();
    bus.once("cutscene.started", listener)();

    bus.emit("cutscene.started", { cutsceneId: "cutscene.busted" });

    expect(listener).not.toHaveBeenCalled();
    expect(bus.listenerCount()).toBe(0);
  });
});

describe("GameEventBus: unsubscribing", () => {
  it("drops every listener for a name when `off` gets no listener", () => {
    const { bus } = harness();
    const a = vi.fn();
    const b = vi.fn();
    bus.on("zone.entered", a);
    bus.on("zone.entered", b);
    bus.on("zone.exited", b);

    bus.off("zone.entered");

    expect(bus.listenerCount("zone.entered")).toBe(0);
    // The other event's registration is untouched — `off(name)` is scoped to that name.
    expect(bus.listenerCount("zone.exited")).toBe(1);

    bus.emit("zone.entered", { zoneId: "zone.midtown" });
    expect(a).not.toHaveBeenCalled();
    expect(b).not.toHaveBeenCalled();
  });

  it("drops one listener of several and reports whether it was registered", () => {
    const { bus } = harness();
    const keep = vi.fn();
    const drop = vi.fn();
    bus.on("zone.entered", keep);
    bus.on("zone.entered", drop);

    bus.off("zone.entered", drop);

    expect(bus.listenerCount("zone.entered")).toBe(1);
    bus.emit("zone.entered", { zoneId: "zone.midtown" });
    expect(keep).toHaveBeenCalledTimes(1);
    expect(drop).not.toHaveBeenCalled();
  });

  it("forgets an event name entirely once its last listener leaves", () => {
    const { bus } = harness();
    const off = bus.on("zone.entered", () => undefined);
    expect(bus.subscribedEvents()).toEqual(["zone.entered"]);

    off();

    // A dead name left in the map would make the overlay's `listeners` count a leak
    // signal that never returns to zero, which is the only use it has.
    expect(bus.subscribedEvents()).toEqual([]);
    expect(bus.listenerCount()).toBe(0);
  });

  it("clears every event", () => {
    const { bus } = harness();
    bus.on("zone.entered", () => undefined);
    bus.on("heat.changed", () => undefined);
    bus.once("score.awarded", () => undefined);

    bus.clear();

    expect(bus.listenerCount()).toBe(0);
    expect(bus.subscribedEvents()).toEqual([]);
  });

  it("tolerates removing something that was never registered", () => {
    const { bus } = harness();
    expect(() => {
      bus.off("zone.entered");
      bus.off("zone.entered", () => undefined);
      bus.clear();
      bus.emit("zone.entered", { zoneId: "zone.midtown" });
    }).not.toThrow();
  });
});

describe("GameEventBus: listenerCount for the overlay and leak tests", () => {
  it("totals across names and reads a single name", () => {
    const { bus } = harness();
    bus.on("zone.entered", () => undefined);
    bus.on("zone.entered", () => undefined);
    bus.on("heat.changed", () => undefined);

    expect(bus.listenerCount()).toBe(3);
    expect(bus.listenerCount("zone.entered")).toBe(2);
    expect(bus.listenerCount("heat.changed")).toBe(1);
    expect(bus.listenerCount("score.awarded")).toBe(0);
  });
});

describe("GameEventBus: a throwing listener must not take the frame down", () => {
  it("reports the failure and still runs every later listener", () => {
    const { bus, reported } = harness();
    const order: string[] = [];
    bus.on("heat.changed", () => order.push("first"));
    bus.on("heat.changed", () => {
      throw new Error("authority system blew up");
    });
    bus.on("heat.changed", () => order.push("last"));

    expect(() => bus.emit("heat.changed", { from: 0, to: 1, reason: "prank" })).not.toThrow();

    // 07 "Error handling": one system throwing must not take down the frame. The bus is
    // the only place that rule can be enforced for event-driven systems, so it is
    // enforced here rather than at each `emit` call site.
    expect(order).toEqual(["first", "last"]);
    expect(reported).toHaveLength(1);
    expect(reported[0]?.name).toBe("heat.changed");
    expect(reported[0]?.listenerCount).toBe(3);
    expect((reported[0]?.error as Error).message).toBe("authority system blew up");
  });

  it("reports a non-Error throw unchanged", () => {
    const { bus, reported } = harness();
    bus.on("zone.entered", () => {
      throw "off by word";
    });

    bus.emit("zone.entered", { zoneId: "zone.midtown" });

    expect(reported[0]?.error).toBe("off by word");
  });

  it("reports through the default handler, which reaches the injected errorReporter", () => {
    const lines: [string, unknown][] = [];
    const bus = new GameEventBus({ errorReporter: (message, error) => lines.push([message, error]) });
    const error = new Error("bad listener");
    bus.on("score.awarded", () => {
      throw error;
    });

    bus.emit("score.awarded", { points: 10, reason: "prank", total: 10 });

    expect(lines).toHaveLength(1);
    expect(lines[0]?.[0]).toContain('"score.awarded"');
    // The count is the listeners still queued *behind* the thrower, not the ones that
    // already ran — with a lone listener, nothing else missed this emit.
    expect(lines[0]?.[0]).toContain("0 listener(s) for that event may not have run");
    expect(lines[0]?.[1]).toBe(error);
  });

  it("reaches console.error when the caller injects nothing at all", () => {
    const spy = vi.spyOn(console, "error").mockImplementation(() => undefined);
    try {
      const bus = new GameEventBus();
      bus.on("zone.exited", () => {
        throw new Error("no config");
      });
      bus.emit("zone.exited", { zoneId: "zone.midtown" });
      expect(spy).toHaveBeenCalledTimes(1);
      expect(String(spy.mock.calls[0]?.[0])).toContain('"zone.exited"');
    } finally {
      spy.mockRestore();
    }
  });
});

describe("GameEventBus: dispatch iterates a snapshot", () => {
  it("runs a listener that was unsubscribed mid-emit, so the next one is not skipped", () => {
    const { bus } = harness();
    const order: string[] = [];
    const offSecond = bus.on("zone.entered", () => {
      order.push("second");
      offSecond();
    });
    // Registered third on purpose: if dispatch iterated the live `Set` while the second
    // listener removed itself, the entry the iterator had not reached yet would shift
    // into the slot it just vacated and be skipped for this emit.
    bus.on("zone.entered", () => order.push("third"));

    bus.emit("zone.entered", { zoneId: "zone.midtown" });

    expect(order).toEqual(["second", "third"]);
  });

  it("does not run a listener that subscribed during the emit", () => {
    const { bus } = harness();
    const late = vi.fn();
    bus.on("zone.entered", () => {
      bus.on("zone.entered", late);
    });

    bus.emit("zone.entered", { zoneId: "zone.midtown" });
    expect(late).not.toHaveBeenCalled();

    // It joins the next emit — the subscription took effect, it just cannot re-entrantly
    // fire itself, which is what would let one event cascade unbounded.
    bus.emit("zone.entered", { zoneId: "zone.midtown" });
    expect(late).toHaveBeenCalledTimes(1);
  });

  it("passes the payload through by reference to every listener", () => {
    const { bus } = harness();
    const seen: unknown[] = [];
    const payload = { loaded: ["zone.midtown" as const], unloaded: [] as const };
    bus.on("zone.streamed", (value) => seen.push(value));
    bus.on("zone.streamed", (value) => seen.push(value));

    bus.emit("zone.streamed", payload);

    expect(seen[0]).toBe(payload);
    expect(seen[1]).toBe(payload);
  });

  it("is a no-op for an event nobody listens to", () => {
    const { bus, reported } = harness();
    expect(() => bus.emit("zone.entered", { zoneId: "zone.midtown" })).not.toThrow();
    expect(reported).toHaveLength(0);
    expect(bus.listenerCount("zone.entered")).toBe(0);
  });
});


