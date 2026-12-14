import { describe, expect, it, vi } from "vitest";

import {
  DEFAULT_BACKEND_LOADERS,
  readRenderStats,
  registerContextLostListener,
  registerRendererDeviceLostHook,
  type CanvasEventTargetLike,
} from "./three-backends";

/** The only DOM surface these helpers touch. */
class FakeCanvas implements CanvasEventTargetLike {
  readonly listeners = new Map<string, Array<(event: unknown) => void>>();

  addEventListener(type: string, listener: (event: unknown) => void): void {
    this.listeners.set(type, [...(this.listeners.get(type) ?? []), listener]);
  }

  removeEventListener(type: string, listener: (event: unknown) => void): void {
    this.listeners.set(
      type,
      (this.listeners.get(type) ?? []).filter((candidate) => candidate !== listener),
    );
  }

  count(type: string): number {
    return (this.listeners.get(type) ?? []).length;
  }

  emit(type: string, event: unknown = {}): void {
    for (const listener of this.listeners.get(type) ?? []) listener(event);
  }
}

describe("readRenderStats", () => {
  it("reads the legacy WebGLRenderer Info shape", () => {
    const stats = readRenderStats({ info: { render: { calls: 3, triangles: 9 } } });
    expect(stats).toEqual({ drawCalls: 3, triangles: 9 });
  });

  it("prefers the per-frame counter the common Renderer reports", () => {
    const stats = readRenderStats({
      info: { render: { calls: 500, frameCalls: 4, drawCalls: 6, triangles: 12 } },
    });
    expect(stats).toEqual({ drawCalls: 6, triangles: 12 });
  });

  it("falls back to frameCalls before the cumulative total", () => {
    expect(readRenderStats({ info: { render: { calls: 500, frameCalls: 4 } } }).drawCalls).toBe(4);
  });

  it("reports null rather than guessing when a backend says nothing", () => {
    expect(readRenderStats({})).toEqual({ drawCalls: null, triangles: null });
    expect(readRenderStats({ info: {} })).toEqual({ drawCalls: null, triangles: null });
    expect(readRenderStats(undefined)).toEqual({ drawCalls: null, triangles: null });
    expect(readRenderStats(null)).toEqual({ drawCalls: null, triangles: null });
  });

  it("ignores non-finite counters", () => {
    expect(readRenderStats({ info: { render: { calls: Number.NaN, triangles: Number.POSITIVE_INFINITY } } })).toEqual({
      drawCalls: null,
      triangles: null,
    });
  });
});

describe("registerContextLostListener", () => {
  it("listens for context loss on the canvas before anything else", () => {
    const canvas = new FakeCanvas();
    const handler = vi.fn();
    const unsubscribe = registerContextLostListener(canvas, handler);
    expect(canvas.count("webglcontextlost")).toBe(1);
    canvas.emit("webglcontextlost", { preventDefault: () => {} });
    expect(handler).toHaveBeenCalledTimes(1);
    expect(unsubscribe).toBeTypeOf("function");
  });

  it("cancels the default so the context can be restored", () => {
    const canvas = new FakeCanvas();
    registerContextLostListener(canvas, () => {});
    const preventDefault = vi.fn();
    canvas.emit("webglcontextlost", { preventDefault });
    expect(preventDefault).toHaveBeenCalledTimes(1);
  });

  it("tolerates an event with no preventDefault", () => {
    const canvas = new FakeCanvas();
    const handler = vi.fn();
    registerContextLostListener(canvas, handler);
    expect(() => canvas.emit("webglcontextlost", undefined)).not.toThrow();
    expect(handler).toHaveBeenCalledTimes(1);
  });

  it("stops listening after unsubscribe", () => {
    const canvas = new FakeCanvas();
    const handler = vi.fn();
    registerContextLostListener(canvas, handler)();
    expect(canvas.count("webglcontextlost")).toBe(0);
    canvas.emit("webglcontextlost", {});
    expect(handler).not.toHaveBeenCalled();
  });
});

describe("registerRendererDeviceLostHook", () => {
  it("wraps the renderer hook and chains to the original handler", () => {
    const original = vi.fn();
    const renderer = { onDeviceLost: original };
    const handler = vi.fn();

    const unsubscribe = registerRendererDeviceLostHook(renderer, handler);
    expect(renderer.onDeviceLost).not.toBe(original);
    renderer.onDeviceLost({ reason: "device-lost" });

    expect(handler).toHaveBeenCalledTimes(1);
    expect(original).toHaveBeenCalledWith({ reason: "device-lost" });

    unsubscribe();
    expect(renderer.onDeviceLost).toBe(original);
  });

  it("is a no-op for a renderer without the hook", () => {
    const unsubscribe = registerRendererDeviceLostHook({ info: {} }, () => {});
    expect(unsubscribe).toBeTypeOf("function");
    expect(() => unsubscribe()).not.toThrow();
  });

  it("is a no-op for a non-object", () => {
    expect(() => registerRendererDeviceLostHook(undefined, () => {})()).not.toThrow();
    expect(() => registerRendererDeviceLostHook("nope", () => {})()).not.toThrow();
  });
});

describe("DEFAULT_BACKEND_LOADERS", () => {
  it("ships a loader for both backends, and nothing else", () => {
    expect(Object.keys(DEFAULT_BACKEND_LOADERS).sort()).toEqual(["webgl2", "webgpu"]);
    expect(DEFAULT_BACKEND_LOADERS.webgpu).toBeTypeOf("function");
    expect(DEFAULT_BACKEND_LOADERS.webgl2).toBeTypeOf("function");
  });
});
