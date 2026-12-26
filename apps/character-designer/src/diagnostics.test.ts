/**
 * DSGN-003 — the four readings a blank designer page owes its author (D-766).
 *
 * Nothing here touches a browser or a GPU: `diagnostics.ts` is state, and the mount is the only
 * caller that knows a frame was painted. What is pinned is the honesty rule — an unasked stage is
 * `pending`, never `ok` — plus the frame counter the ALIVE-6 Playwright gate reads as
 * `__designer.diagnostics.frames > 0`.
 */
import { describe, expect, it } from "vitest";

import { createDiagnostics, DIAGNOSTIC_STAGES, evidenceLine, type DiagnosticsSnapshot } from "./diagnostics";

describe("createDiagnostics", () => {
  it("starts with every stage unasked and no frame painted", () => {
    const diagnostics = createDiagnostics();
    const readings = diagnostics.readings();

    expect(readings.map((reading) => reading.stage)).toEqual(["schema", "record", "binder", "frames"]);
    expect(readings.slice(0, 3).every((reading) => reading.state === "pending")).toBe(true);
    // The frame reading is the gate's number, not a stage someone can pass.
    expect(readings[3]).toEqual({ stage: "frames", state: "pending", detail: "no frame painted yet" });
  });

  it("keeps the panel order the module declares, whatever order the caller reports in", () => {
    const diagnostics = createDiagnostics();
    diagnostics.pass("binder", "model loaded");
    diagnostics.pass("schema", "schema compiled");
    diagnostics.pass("record", "record read");

    expect(diagnostics.readings().map((reading) => reading.stage)).toEqual([...DIAGNOSTIC_STAGES, "frames"]);
  });

  it("marks a stage in flight without claiming either outcome", () => {
    const diagnostics = createDiagnostics();
    diagnostics.start("record", "fetching char.roger");

    const record = diagnostics.readings()[1];
    expect(record?.state).toBe("pending");
    expect(record?.detail).toBe("fetching char.roger");
  });

  it("records a pass with the caller's own detail", () => {
    const diagnostics = createDiagnostics();
    diagnostics.pass("schema", "char.schema.json compiled");

    expect(diagnostics.readings()[0]).toEqual({ stage: "schema", state: "ok", detail: "char.schema.json compiled" });
  });
});

describe("a failed reading", () => {
  it("stays failed through a retry that is only in flight", () => {
    const diagnostics = createDiagnostics();
    diagnostics.fail("record", "HTTP 404 for char.lost");
    diagnostics.start("record", "retrying…");

    // The panel has to keep telling the operator what the last real answer was.
    expect(diagnostics.readings()[1]).toEqual({ stage: "record", state: "failed", detail: "HTTP 404 for char.lost" });
  });

  it("clears only when something actually passes that stage", () => {
    const diagnostics = createDiagnostics();
    diagnostics.fail("record", "HTTP 404 for char.lost");
    diagnostics.pass("record", "char.roger read");

    expect(diagnostics.readings()[1]?.state).toBe("ok");
  });

  it("never bleeds into a stage that was not involved", () => {
    const diagnostics = createDiagnostics();
    diagnostics.fail("binder", "WebGL2 context refused");

    const [schema, record] = diagnostics.readings();
    expect(schema?.state).toBe("pending");
    expect(record?.state).toBe("pending");
  });
});

describe("the frame counter", () => {
  it("turns the reading ok once a frame has been painted", () => {
    const diagnostics = createDiagnostics();
    diagnostics.setFrames(1);

    expect(diagnostics.readings()[3]).toEqual({ stage: "frames", state: "ok", detail: "1 frame(s) painted" });
  });

  it("counts frames, not mount attempts, so a re-mount drops the reading back to pending", () => {
    const diagnostics = createDiagnostics();
    diagnostics.setFrames(120);
    diagnostics.setFrames(0);

    expect(diagnostics.snapshot().frames).toBe(0);
    expect(diagnostics.readings()[3]?.state).toBe("pending");
  });

  it("reads a nonsense count as zero rather than as a painted frame", () => {
    const diagnostics = createDiagnostics();
    diagnostics.setFrames(Number.NaN);
    expect(diagnostics.snapshot().frames).toBe(0);

    diagnostics.setFrames(-3);
    expect(diagnostics.snapshot().frames).toBe(0);

    diagnostics.setFrames(2.7);
    expect(diagnostics.snapshot().frames).toBe(2);
  });
});

describe("snapshot()", () => {
  it("is a plain copy the page can publish and stringify", () => {
    const diagnostics = createDiagnostics();
    diagnostics.pass("schema", "compiled");
    diagnostics.setFrames(9);

    const snapshot = diagnostics.snapshot();
    expect(JSON.parse(JSON.stringify(snapshot))).toEqual(snapshot);

    // Mutating what a reader got back must not reach the live readings.
    (snapshot as { frames: number }).frames = 0;
    expect(diagnostics.snapshot().frames).toBe(9);
  });

  it("names the three stages as keys, so `__designer.diagnostics.schema.state` always resolves", () => {
    const snapshot: DiagnosticsSnapshot = createDiagnostics().snapshot();
    expect(Object.keys(snapshot).sort()).toEqual(["binder", "frames", "record", "schema"]);
    expect(snapshot.schema.stage).toBe("schema");
    expect(snapshot.record.stage).toBe("record");
    expect(snapshot.binder.stage).toBe("binder");
  });
});

describe("evidenceLine", () => {
  it("prints every stage, including the ones nobody asked about", () => {
    expect(createDiagnostics().line()).toBe("schema pending · record pending · binder pending · frames none");
  });

  it("reads out the settled state in panel order", () => {
    const diagnostics = createDiagnostics();
    diagnostics.pass("schema", "compiled");
    diagnostics.fail("record", "HTTP 404");
    diagnostics.setFrames(37);

    expect(diagnostics.line()).toBe("schema ok · record failed · binder pending · frames 37");
  });

  it("is the same sentence as the snapshot it is handed, so the bar and the global cannot disagree", () => {
    const diagnostics = createDiagnostics();
    diagnostics.pass("binder", "model loaded");
    diagnostics.setFrames(3);
    expect(evidenceLine(diagnostics.snapshot())).toBe(diagnostics.line());
  });
});
