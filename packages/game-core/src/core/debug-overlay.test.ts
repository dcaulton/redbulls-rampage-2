/**
 * Overlay formatting (CORE-001) — the pure half of "the overlay shows what the build knows".
 *
 * 07_TECH_ARCHITECTURE.md "Debug overlay showing" names seven things the line must report,
 * and 09:42 #15 makes a subset of them an acceptance line. Two failure modes are expensive
 * here and invisible in review, so both are pinned: a formatter that *drops* the segment for
 * a system that does not exist yet (a developer cannot tell "no heat system" from "broken
 * overlay"), and a formatter that interpolates an object — `SaveStatus` is four fields, and
 * `${status}` would print `[object Object]` where 07 wants one diagnosis.
 *
 * The head segment is pinned byte-for-byte because `apps/web/src/boot.test.ts` (GRND-001b)
 * asserts `startsWith("webgpu/high  ticks 3")`; CORE-001b swaps that hand-rolled string for
 * this function, and those assertions have to stay green.
 */

import type { AuthorityState, SaveStatus } from "@rbr2/shared";
import { describe, expect, it } from "vitest";
import { SIM_STEP_HZ } from "../index";
import {
  DEFAULT_OVERLAY_STEP_MS,
  debugOverlayIdentity,
  formatDebugOverlay,
  formatDebugOverlayError,
  type DebugOverlayInput,
} from "./debug-overlay";

/** The step rate the loop defaults to, expressed the way the overlay prints it. */
const STEP_MS = 1000 / SIM_STEP_HZ;

const overlayInput = (overrides: Partial<DebugOverlayInput> = {}): DebugOverlayInput => ({
  backend: "webgpu",
  qualityTier: "high",
  ticks: 3,
  frames: 5,
  fps: 59.9,
  frameMs: 16.7,
  fixedStepMs: STEP_MS,
  listeners: 4,
  ...overrides,
});

const saveStatus = (overrides: Partial<SaveStatus> = {}): SaveStatus => ({
  available: true,
  lastWrittenAt: "2026-01-02T00:00:00.000Z",
  lastError: null,
  bytesUsed: 512,
  ...overrides,
});

/** Position of a field, so the assertions can state the order fields must appear in. */
const at = (line: string, text: string): number => line.indexOf(text);

describe("formatDebugOverlay: head (GRND-001b compatibility)", () => {
  it("leads with the exact text boot.test.ts asserts against", () => {
    expect(formatDebugOverlay(overlayInput()).startsWith("webgpu/high  ticks 3")).toBe(true);
  });

  it("keeps step, listeners, frame time and frame count in the head's order", () => {
    const head = `webgpu/high  ticks 3  fps 59.9  step ${STEP_MS.toFixed(1)}ms  listeners 4  frame 16.7ms  frames 5`;
    expect(formatDebugOverlay(overlayInput()).startsWith(head)).toBe(true);
  });

  it("derives the default step from the loop's own rate constant", () => {
    expect(DEFAULT_OVERLAY_STEP_MS).toBe(1000 / SIM_STEP_HZ);
    expect(formatDebugOverlay(overlayInput({ fixedStepMs: DEFAULT_OVERLAY_STEP_MS }))).toContain("step 16.7ms");
    expect(formatDebugOverlay(overlayInput({ fixedStepMs: 1000 / 30 }))).toContain("step 33.3ms");
  });

  it("falls back to none/none when the renderer has not reported an identity", () => {
    expect(debugOverlayIdentity()).toBe("none/none");
    expect(debugOverlayIdentity(null, "low")).toBe("none/low");
    expect(debugOverlayIdentity("webgl2", null)).toBe("webgl2/none");
    const line = formatDebugOverlay(overlayInput({ backend: null, qualityTier: null }));
    expect(line.startsWith("none/none  ticks 3")).toBe(true);
  });
});

describe("formatDebugOverlay: the seven fields 07 lists", () => {
  it("shows backend/quality, fps/frame time, zone, heat/score, authorities, content and save together", () => {
    const line = formatDebugOverlay(
      overlayInput({
        physics: { backend: "rapier-wasm", bodyCount: 4, stepHz: 60 },
        zone: "zone.midtown",
        heat: 2,
        heatValue: 2.41,
        score: 12500,
        authorities: ["chase", "patrol", "chase"],
        contentErrors: 3,
        save: saveStatus(),
      }),
    );
    for (const text of [
      "webgpu/high",
      "fps 59.9",
      "frame 16.7ms",
      "physics: rapier-wasm · bodies 4 · 60 Hz",
      "zone: zone.midtown",
      "heat: 2/2.41",
      "score: 12500",
      "authorities: chase 2, patrol 1",
      "content: 3 errors",
      "save: ok · wrote 2026-01-02T00:00:00.000Z · 512b",
    ]) {
      expect(line).toContain(text);
    }
  });

  it("prints none or n/a for systems that do not exist yet instead of omitting them", () => {
    const line = formatDebugOverlay(overlayInput());
    for (const text of [
      "physics: none",
      "zone: none",
      "heat: none",
      "score: n/a",
      "authorities: none",
      "content: none",
      "save: none",
    ]) {
      expect(line).toContain(text);
    }
    expect(line).not.toContain("bodies");
  });

  it("groups authority states by count rather than listing one entry per npc", () => {
    const states: readonly AuthorityState[] = ["patrol", "chase", "patrol", "patrol", "return"];
    expect(formatDebugOverlay(overlayInput({ authorities: states }))).toContain(
      "authorities: chase 1, patrol 3, return 1",
    );
    expect(formatDebugOverlay(overlayInput({ authorities: [] }))).toContain("authorities: none");
  });

  it("shows the heat accumulator beside the level, and the level alone without it", () => {
    expect(formatDebugOverlay(overlayInput({ heat: 0, heatValue: 0 }))).toContain("heat: 0/0.00");
    expect(formatDebugOverlay(overlayInput({ heat: 3 }))).toContain("heat: 3  ");
    expect(formatDebugOverlay(overlayInput({ heat: 3, heatValue: 12.5 }))).toContain("heat: 3/12.50");
  });

  it("clamps a negative accumulator and ignores a non-finite one", () => {
    expect(formatDebugOverlay(overlayInput({ heat: 1, heatValue: -4 }))).toContain("heat: 1/0.00");
    expect(formatDebugOverlay(overlayInput({ heat: 1, heatValue: Number.NaN }))).toContain("heat: 1  ");
    expect(formatDebugOverlay(overlayInput({ heat: 1, heatValue: Number.POSITIVE_INFINITY }))).toContain("heat: 1  ");
  });

  it("treats a non-finite count as no data, not as the literal NaN", () => {
    expect(formatDebugOverlay(overlayInput({ contentErrors: Number.NaN }))).toContain("content: none");
    expect(formatDebugOverlay(overlayInput({ heatValue: Number.NaN }))).toContain("heat: none");
  });
});

describe("formatDebugOverlay: save status", () => {
  it("prints one diagnosis with the fields worth reading, never an interpolated object", () => {
    for (const status of [
      saveStatus(),
      saveStatus({ bytesUsed: 0 }),
      saveStatus({ lastWrittenAt: null, bytesUsed: 0 }),
      saveStatus({ lastError: "quota-exceeded: quota full" }),
      saveStatus({ available: false, lastWrittenAt: null, lastError: "unavailable: access denied", bytesUsed: 0 }),
    ]) {
      expect(formatDebugOverlay(overlayInput({ save: status }))).not.toContain("[object Object]");
    }
  });

  it("shows the write stamp and byte count for a healthy save, and drops a zero count", () => {
    expect(formatDebugOverlay(overlayInput({ save: saveStatus() }))).toContain(
      "save: ok · wrote 2026-01-02T00:00:00.000Z · 512b",
    );
    const zeroBytes = formatDebugOverlay(overlayInput({ save: saveStatus({ bytesUsed: 0 }) }));
    expect(zeroBytes).toContain("save: ok · wrote 2026-01-02T00:00:00.000Z");
    // The count drops out; it does not leave an empty separator or invent a zero.
    expect(zeroBytes).not.toContain("0b");
  });

  it("separates usable storage holding nothing from a save that exists", () => {
    expect(formatDebugOverlay(overlayInput({ save: saveStatus({ lastWrittenAt: null, bytesUsed: 0 }) }))).toContain(
      "save: ok · empty",
    );
  });

  it("keeps a quota message off the line and hands it to the panel helper instead", () => {
    const failing = saveStatus({ lastError: "quota-exceeded: quota full" });
    const line = formatDebugOverlay(overlayInput({ save: failing }));
    expect(line).toContain("save: error");
    expect(line).not.toContain("quota full");
    expect(formatDebugOverlayError(failing.lastError)).toBe("last save error: quota-exceeded: quota full");
  });

  it("reports unavailable storage even when it still carries timestamps", () => {
    const line = formatDebugOverlay(overlayInput({ save: saveStatus({ available: false }) }));
    expect(line).toContain("save: unavailable");
    expect(line).not.toContain("wrote");
  });
});

describe("formatDebugOverlay: diagnostics placement", () => {
  it("appends a backlog drop to the head so 07's fields keep their order", () => {
    const line = formatDebugOverlay(overlayInput({ backlogDrops: 3, droppedTicks: 12 }));
    expect(at(line, "ticks 3")).toBeLessThan(at(line, "hitches 3/-12t"));
    expect(at(line, "hitches 3/-12t")).toBeLessThan(at(line, "physics:"));
    expect(at(line, "physics:")).toBeLessThan(at(line, "save:"));
  });

  it("prints no hitch counter while nothing has been dropped", () => {
    expect(formatDebugOverlay(overlayInput())).not.toContain("hitches");
    expect(formatDebugOverlay(overlayInput({ backlogDrops: 0, droppedTicks: 0 }))).not.toContain("hitches");
  });

  it("zero-fills the tick count when a drop is reported without one", () => {
    expect(formatDebugOverlay(overlayInput({ backlogDrops: 1 }))).toContain("hitches 1/-0t");
  });
});

describe("formatDebugOverlayError", () => {
  it("prints none for a blank or absent error", () => {
    expect(formatDebugOverlayError(null)).toBe("none");
    expect(formatDebugOverlayError("   ")).toBe("none");
  });

  it("labels and trims a real one", () => {
    expect(formatDebugOverlayError("  corrupt: bad json  ")).toBe("last save error: corrupt: bad json");
  });
});