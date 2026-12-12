import { describe, expect, it } from "vitest";
import type { QualityTier, RendererBackend } from "@rbr2/shared";
import { identityOf, startDriverLoop, type DriverLoop } from "./boot";
import { placeholderNoticeText, PlaceholderRenderer } from "./placeholder-renderer";
import { TemporaryEventBus } from "./temporary-event-bus";

/**
 * Debug-overlay contract (ARCH-001).
 *
 * 09_ACCEPTANCE_AND_RISKS.md "Boot and renderer" requires the overlay to show the
 * selected backend and quality tier. That criterion is easy to ship without,
 * because the shell's canvas is intentionally blank — so it is pinned here.
 *
 * The unit project runs in `node` (vitest.config.ts), so the DOM is a structural
 * stand-in and the frame clock is injected through DriverLoopOptions rather than
 * pulling a browser environment into the suite. fixedStepMs is an exact integer so
 * tick counts never depend on float rounding of 1000/60.
 */

interface TextRoot {
  textContent: string;
}

interface Harness {
  readonly loop: DriverLoop;
  readonly overlay: TextRoot;
}

function harness(backend: RendererBackend, qualityTier: QualityTier): Harness {
  const overlay: TextRoot = { textContent: "" };
  const frames: Array<(t: number) => void> = [];

  const loop = startDriverLoop({
    bus: new TemporaryEventBus(),
    renderer: new PlaceholderRenderer(backend, qualityTier),
    debugRoot: overlay as TextRoot as HTMLElement,
    backend,
    qualityTier,
    fixedStepMs: 16,
    now: () => 0,
    requestFrame: (cb) => {
      frames.push(cb);
      return frames.length;
    },
    cancelFrame: () => {
      frames.length = 0;
    },
  });

  return { loop, overlay };
}

describe("driver-loop debug overlay", () => {
  it("leads with the selected backend and quality tier", () => {
    const { loop, overlay } = harness("webgl2", "low");
    loop.pump(16);

    expect(overlay.textContent.startsWith("webgl2/low")).toBe(true);
    expect(overlay.textContent).toContain("ticks 1");
    expect(overlay.textContent).toContain("step 16.0ms");
    expect(overlay.textContent).toContain("listeners 0");
    loop.stop();
  });

  it("keeps the identity stable while the counters advance", () => {
    const { loop, overlay } = harness("webgpu", "high");
    loop.pump(16);
    const first = overlay.textContent;
    loop.pump(32);

    expect(overlay.textContent.startsWith("webgpu/high  ticks 3")).toBe(true);
    expect(overlay.textContent).not.toBe(first);
    loop.stop();
  });

  it("reports the same identity string the boot record uses", () => {
    const { loop, overlay } = harness("webgpu", "medium");
    loop.pump(16);

    expect(overlay.textContent.startsWith(`${identityOf("webgpu", "medium")}  `)).toBe(true);
    loop.stop();
  });
});

describe("placeholder renderer notice", () => {
  it("names the backend, the stub, and the packet that unblocks a scene", () => {
    const notice = placeholderNoticeText("webgl2", "low");

    expect(notice).toContain("webgl2/low");
    expect(notice).toContain("placeholder");
    expect(notice).toContain("RNDR-001");
  });
});
