/**
 * DSGN-003 — the evidence panel: four readings that tell a blank page why it is blank.
 *
 * D-766 (`docs/ws5/00_decisions.md`): a blank designer page has no cause an agent can guess at — a
 * thrown import, a rejected record fetch, a refused WebGL context and a canvas nobody ever attached
 * all look identical. So the tool prints, in the order a page can fail:
 *
 *  - **schema** — did `char.schema.json` load over the read-only `/__rbr2__/` route, and did Ajv
 *    compile it? Without that, every "invalid" reading underneath is a lie.
 *  - **record** — did the document on screen come from somewhere? A pack fetch that 404s, a
 *    `?record=` name that is not in the pack and a file that is not a character record fail here.
 *  - **binder** — did the renderer parse the sidecar and load the model `charpipe` built? This is
 *    the reading that separates "the prefab is refused" from "the prefab is fine, the GPU is not".
 *  - **frames** — how many frames the preview loop has painted. `frames > 0` is ALIVE-6's proxy
 *    gate, published to the page as `__designer.diagnostics.frames`, and a page that renders
 *    nothing is a red gate rather than a nuisance.
 *
 * Two rules keep this module honest. It holds **state only** — no DOM, no renderer, no fetch — so
 * the transitions are asserted in `diagnostics.test.ts` in plain `node`, the same way `preview.ts`'s
 * controller is. And it never *guesses*: `start()` marks work as in flight, and only a caller that
 * actually saw the schema compile, the record parse or the model load may call `pass()`.
 *
 * A failed reading stays failed through a retry until a later attempt actually passes it, because the
 * interesting question on this panel is "what is the last thing that went wrong", not "what
 * happened first".
 */

/** The three stages work moves through; `frames` is a counter rather than a stage. */
export type DiagnosticStage = "schema" | "record" | "binder";

/** What a stage is doing right now. `pending` covers both "not started" and "started, unanswered". */
export type DiagnosticState = "pending" | "ok" | "failed";

/** The stage names, in the order the panel prints them. */
export const DIAGNOSTIC_STAGES: readonly DiagnosticStage[] = Object.freeze([
  "schema",
  "record",
  "binder",
]);

/** One line of the panel. `detail` is always a phrase a human can read without the code. */
export interface DiagnosticReading {
  readonly stage: DiagnosticStage | "frames";
  readonly state: DiagnosticState;
  readonly detail: string;
}

/** The shape published to `__designer.diagnostics` — and what the Playwright gate reads. */
export interface DiagnosticsSnapshot {
  readonly schema: DiagnosticReading;
  readonly record: DiagnosticReading;
  readonly binder: DiagnosticReading;
  /** Frames the preview has painted since it mounted. `> 0` is the gate. */
  readonly frames: number;
}

export interface Diagnostics {
  /** Work is about to start, or has started and has no answer yet. */
  start(stage: DiagnosticStage, detail: string): void;
  /** Work answered, and the answer is usable. */
  pass(stage: DiagnosticStage, detail: string): void;
  /** Work answered with a failure, in the caller's own words. Sticky until a later `pass`. */
  fail(stage: DiagnosticStage, detail: string): void;
  /** Adopt the preview's frame count; a mount that restarts may hand in a smaller number. */
  setFrames(count: number): void;
  /** All four readings in panel order, `frames` derived from the count. */
  readings(): readonly DiagnosticReading[];
  /** A plain copy, safe to hand to `window.__designer` and to `JSON.stringify`. */
  snapshot(): DiagnosticsSnapshot;
  /** The one-line summary the status bar carries. */
  line(): string;
}

/** Counts that are not usable numbers read as zero rather than as a lie. */
function counterOf(count: number): number {
  return Number.isFinite(count) && count > 0 ? Math.floor(count) : 0;
}

/**
 * What a stage that has never been asked about says. Deliberately not `ok`: a page that has not
 * loaded the schema yet has not proved anything, and an "ok" nobody earned is the tenderness D-766
 * exists to remove.
 */
function waiting(stage: DiagnosticStage): DiagnosticReading {
  return { stage, state: "pending", detail: "not attempted yet" };
}

/** The `frames` reading is derived rather than stored: the count is the fact, the state is a verdict. */
function framesReading(count: number): DiagnosticReading {
  const safe = counterOf(count);
  return {
    stage: "frames",
    state: safe > 0 ? "ok" : "pending",
    detail: safe > 0 ? `${String(safe)} frame(s) painted` : "no frame painted yet",
  };
}

/**
 * The status-bar line: every stage in order, its state in one word, then the frame count.
 *
 * `pending` is printed rather than skipped — a page that silently omits the half it was not asked
 * about reads as though it had passed, which is exactly the failure mode D-766 is about.
 */
export function evidenceLine(snapshot: DiagnosticsSnapshot): string {
  const stages: readonly DiagnosticReading[] = [snapshot.schema, snapshot.record, snapshot.binder];
  const readings = stages.map((reading) => `${reading.stage} ${reading.state}`);
  readings.push(`frames ${snapshot.frames > 0 ? String(snapshot.frames) : "none"}`);
  return readings.join(" · ");
}

/**
 * One panel's worth of readings, and the only thing the panel, the status line and
 * `window.__designer` each read out of.
 */
export function createDiagnostics(): Diagnostics {
  const readings = new Map<DiagnosticStage, DiagnosticReading>(
    DIAGNOSTIC_STAGES.map((stage) => [stage, waiting(stage)]),
  );
  let frames = 0;

  function set(stage: DiagnosticStage, state: DiagnosticState, detail: string): void {
    readings.set(stage, { stage, state, detail });
  }

  function read(stage: DiagnosticStage): DiagnosticReading {
    return readings.get(stage) ?? waiting(stage);
  }

  const diagnostics: Diagnostics = {
    start(stage, detail) {
      // A retry that has not answered yet never erases a failure: the panel goes on reporting the last
      // thing that actually went wrong until something actually passes. Only a stage that was already
      // `ok` (or never asked) moves to `pending` here.
      if (read(stage).state === "failed") return;
      set(stage, "pending", detail);
    },
    pass(stage, detail) {
      set(stage, "ok", detail);
    },
    fail(stage, detail) {
      set(stage, "failed", detail);
    },
    setFrames(count) {
      frames = counterOf(count);
    },
    readings() {
      return [...DIAGNOSTIC_STAGES.map(read), framesReading(frames)];
    },
    snapshot() {
      return { schema: read("schema"), record: read("record"), binder: read("binder"), frames };
    },
    line() {
      return evidenceLine(this.snapshot());
    },
  };
  return diagnostics;
}
