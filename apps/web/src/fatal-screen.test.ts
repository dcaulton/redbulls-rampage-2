import { describe, expect, it } from "vitest";
import { PhysicsStartupError } from "./boot";
import { RendererUnavailableError } from "./capability";
import { fatalNoticeFor } from "./fatal-screen";

/**
 * The fatal boot screen's copy (07:399 and 09 "Boot and renderer").
 *
 * The criterion is what a player reads — "a clear error screen… the app does not
 * pretend to run" — so it is asserted as text rather than through a DOM the node unit
 * project does not have. `main.ts` only maps these strings onto #error-screen.
 */

describe("fatal screen: Rapier WASM failure (07:399)", () => {
  const notice = fatalNoticeFor(
    new PhysicsStartupError("rapier", new Error("failed to answer wasm function")),
  );
  const allText = [notice.detail, ...notice.diagnostics].join("\n");

  it("says the game cannot run rather than reporting a partial one", () => {
    expect(notice.detail).toContain("cannot run without it");
    expect(notice.detail).toContain("rapier");
  });

  it("names the physics engine and carries the loader's own message", () => {
    expect(notice.diagnostics).toContain("Physics backend: rapier");
    expect(allText).toContain("failed to answer wasm function");
  });

  it("explains the WASM-specific causes a developer would check first", () => {
    expect(allText).toContain("WebAssembly");
    expect(allText).toContain("wasm-unsafe-eval");
    expect(allText).toContain("bundle");
  });
});

describe("fatal screen: no renderer backend", () => {
  const notice = fatalNoticeFor(
    new RendererUnavailableError({
      webgpu: { adapterPresent: false, error: "navigator.gpu is undefined" },
      webgl2: { available: false, error: "getContext('webgl2') returned null" },
    }),
  );

  it("still reports both backend probes and what to try", () => {
    expect(notice.detail).toContain("neither WebGPU nor WebGL2");
    expect(notice.diagnostics).toContain("WebGPU: navigator.gpu is undefined");
    expect(notice.diagnostics).toContain("WebGL2: getContext('webgl2') returned null");
    expect(notice.diagnostics.at(-1)).toContain("hardware acceleration");
  });
});

describe("fatal screen: anything else", () => {
  it("falls back to the error message with no diagnostics", () => {
    const notice = fatalNoticeFor(new Error("Missing required element #game-canvas"));

    expect(notice.detail).toBe("Missing required element #game-canvas");
    expect(notice.diagnostics).toEqual([]);
  });

  it("stringifies a thrown non-error", () => {
    expect(fatalNoticeFor("offline").detail).toBe("offline");
  });
});
