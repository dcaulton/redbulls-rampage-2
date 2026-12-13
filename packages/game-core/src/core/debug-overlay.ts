/**
 * Debug overlay formatting (CORE-001).
 *
 * 07_TECH_ARCHITECTURE.md "Debug overlay showing" lists the seven things the overlay
 * must report — renderer backend/quality tier, FPS/frame time, active zone,
 * heat/score, active authority states, content validation errors, save status — and
 * 09:42 #15 turns a subset of them into an acceptance line. GRND-001b built the first
 * fragment by hand inside `apps/web/src/boot.ts`; this is the same text as a pure
 * function so game-core owns it and node tests can assert it without a DOM.
 *
 * Two rules shape the output.
 *
 * **The head segment stays byte-identical to GRND-001b's.** `boot.test.ts` asserts
 * `startsWith("webgpu/high  ticks 3")` and looks for `step 16.0ms` / `listeners 0`;
 * everything new is therefore appended after `listeners`, so CORE-001b can swap the
 * hand-rolled string for this call and keep those assertions green. The frame time
 * 07 asks for sits at the end of the head for the same reason rather than beside `fps`.
 *
 * **Unowned systems print, they do not vanish.** The overlay's whole purpose is telling
 * a developer what the running build actually knows, so an absent heat system prints
 * `heat: none` rather than nothing — an omitted segment is indistinguishable from a
 * broken formatter, and 07:389's checklist stops being checkable. Reserved fields print
 * `n/a` (`score`, until PRNK-001 ships an emitter).
 */

import type { AuthorityState, HeatLevel, QualityTier, RendererBackend, SaveStatus, ZoneId } from "@rbr2/shared";
import { SIM_STEP_HZ } from "./sim-step";

/**
 * The only implementation of the overlay's identity segment. GRND-001b grew a local copy in
 * `apps/web/src/boot.ts` while this module was being written; CORE-001b deleted it, so the
 * panel and any log line built from the same pair cannot drift apart. `apps/web` imports it
 * from here — the package-boundary rule in eslint forbids the reverse direction.
 */
export const debugOverlayIdentity = (
  backend?: RendererBackend | null,
  qualityTier?: QualityTier | null,
): string => `${backend ?? "none"}/${qualityTier ?? "none"}`;

/** The physics fragment GRND-001 fixed the wording of: backend, body count, step Hz. */
export interface DebugOverlayPhysics {
  readonly backend: string;
  readonly bodyCount: number;
  readonly stepHz: number;
}

export interface DebugOverlayInput {
  /* Head — every field belongs to a system this packet ships, so all are required. */
  readonly backend: RendererBackend | null;
  readonly qualityTier: QualityTier | null;
  /** Fixed ticks simulated so far (`FixedLoopStats.ticks`). */
  readonly ticks: number;
  /** Whole frames pumped so far (`FixedLoopStats.frames`) — how `fps` was sampled. */
  readonly frames: number;
  /** Rolling FPS as reported by `FixedFrameInfo.fps`. */
  readonly fps: number;
  /** Wall time of the last frame (`FixedLoopStats.lastFrameMs`). */
  readonly frameMs: number;
  /** Fixed simulation step (`FixedLoop.fixedStepMs`) — the rate ticks happen at. */
  readonly fixedStepMs: number;
  /** `EventBus.listenerCount()` across every event name; the leak counter. */
  readonly listeners: number;

  /* Diagnostics — not on 07:389's list, but they are the counters the loop already keeps. */
  readonly backlogDrops?: number;
  readonly droppedTicks?: number;

  /* 07:389's remaining fields. `undefined`/`null` means "that system does not exist yet". */
  readonly physics?: DebugOverlayPhysics | null;
  readonly zone?: ZoneId | null;
  readonly heat?: HeatLevel | null;
  /** Continuous accumulator beside the level; see `heatSegment`. */
  readonly heatValue?: number | null;
  /** Reserved: PRNK-001 owns score emitters, so this prints `n/a` until it lands. */
  readonly score?: number | null;
  /** One entry per authority currently in play, carrying its state. */
  readonly authorities?: readonly AuthorityState[] | null;
  /** Content validation error count — `tools/content-validate`'s live number. */
  readonly contentErrors?: number | null;
  readonly save?: SaveStatus | null;
}

const NONE = "none";
const NOT_AVAILABLE = "n/a";

const isMissing = (value: unknown): value is null | undefined => value === undefined || value === null;

/**
 * `heat: 2` — or `heat: 2/2.41` when the caller also supplies the continuous accumulator.
 *
 * The two fields answer different questions: the level is what the contract publishes on
 * `heat.changed` and what the HUD mirrors, while the accumulator is what tells a
 * developer whether the next prank crosses a boundary or a decay tick is about to.
 */
const heatSegment = (heat: HeatLevel, value?: number | null): string =>
  typeof value === "number" && Number.isFinite(value) ? `${heat}/${Math.max(0, value).toFixed(2)}` : `${heat}`;

/** Grouped so the line stays short however many authorities patrol: `patrol 2, chase 1`. */
const authoritySegment = (states: readonly AuthorityState[]): string => {
  if (states.length === 0) return NONE;
  const counts = new Map<AuthorityState, number>();
  for (const state of states) counts.set(state, (counts.get(state) ?? 0) + 1);
  return [...counts.entries()]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([state, count]) => `${state} ${count}`)
    .join(", ");
};

/**
 * One word where the word is the diagnosis: the overlay line has to survive being read at
 * 60 fps, so `lastError` is counted here and quoted by {@link formatDebugOverlayError}.
 * A `localStorage` quota message is long enough to wrap the line, and a wrapped line hides
 * the tick and fps numbers the overlay is being read for.
 */
const saveSegment = (status: SaveStatus): string => {
  if (!status.available) return "unavailable";
  if (status.lastError !== null) return "error";
  const parts = [status.lastWrittenAt === null ? "empty" : `wrote ${status.lastWrittenAt}`];
  if (status.bytesUsed > 0) parts.push(`${status.bytesUsed}b`);
  return `ok · ${parts.join(" · ")}`;
};

const num = (value: number | null | undefined, fallback: string): string =>
  typeof value === "number" && Number.isFinite(value) ? String(value) : fallback;

/**
 * Build the overlay's text. The result is one line for `textContent`; `main.ts` owns
 * whether it is shown at all (`settings.showDebugOverlay` / `?debug=`) and CORE-001b owns
 * calling it once per rendered frame.
 */
export function formatDebugOverlay(input: DebugOverlayInput): string {
  const head = [
    debugOverlayIdentity(input.backend, input.qualityTier),
    `  ticks ${input.ticks}`,
    `  fps ${input.fps}`,
    `  step ${input.fixedStepMs.toFixed(1)}ms`,
    `  listeners ${input.listeners}`,
    `  frame ${input.frameMs.toFixed(1)}ms`,
    `  frames ${input.frames}`,
  ];

  // Dropped backlog only earns its space when it has actually happened — 07 lists "frame
  // hitches" as something the overlay must make visible, and a permanent `hitches 0`
  // would push 07:389's own fields off the end of the line.
  const backlogDrops = input.backlogDrops ?? 0;
  if (backlogDrops > 0) head.push(`  hitches ${backlogDrops}/-${input.droppedTicks ?? 0}t`);

  const segments = [
    head.join(""),
    `physics: ${
      input.physics
        ? `${input.physics.backend} · bodies ${input.physics.bodyCount} · ${input.physics.stepHz} Hz`
        : NONE
    }`,
    `zone: ${isMissing(input.zone) ? NONE : String(input.zone)}`,
    `heat: ${isMissing(input.heat) ? NONE : heatSegment(input.heat, input.heatValue)}`,
    `score: ${isMissing(input.score) ? NOT_AVAILABLE : String(input.score)}`,
    `authorities: ${isMissing(input.authorities) ? NONE : authoritySegment(input.authorities)}`,
    `content: ${isMissing(input.contentErrors) ? NONE : `${num(input.contentErrors, NONE)} errors`}`,
    `save: ${isMissing(input.save) ? NONE : saveSegment(input.save)}`,
  ];

  return segments.join("  ");
}

/**
 * The full text of a save failure, for the panel beneath the line. Kept separate from
 * {@link saveSegment} so the line stays one word per diagnosis.
 */
export function formatDebugOverlayError(error: string | null): string {
  if (error === null || error.trim() === "") return NONE;
  return `last save error: ${error.trim()}`;
}

/**
 * The step to print when a caller has no loop to ask — D-708's rate read from the same
 * constant the loop defaults to, so the two cannot drift apart.
 */
export const DEFAULT_OVERLAY_STEP_MS = 1000 / SIM_STEP_HZ;


