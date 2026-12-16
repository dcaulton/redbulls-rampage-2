/**
 * The cutscene manager — the pause/skip state machine (CUT-001).
 *
 * D-315 is the requirement: "Cutscenes pause the game and can be skipped immediately." 03:268-270
 * describes the mechanism — "cutscene manager enters a paused state; input for skip is available
 * from frame one", "on skip or end: resume previous sandbox state" — and 07:567 sets the bar: "a
 * custom cutscene timeline can pause, play two steps, skip, and resume." This file implements
 * `ICutsceneController` and owns two things and only two: **whether a cutscene is running**, and
 * **whether the simulation may run**.
 *
 * What it deliberately is not:
 *
 *   - Not the thing that stops the world. It exposes `simulationPaused`; the host's tick gate reads
 *     it (`pause-gate.ts`) and decides not to tick the systems it registered. A cutscene reaching
 *     into physics or heat would break 07:382 ("cutscenes never directly mutate
 *     authority/prank/state") and the package boundary anyway.
 *   - Not a trigger. 02:461's trigger for `cutscene.class_bored` is an open "Ask" in canon, so
 *     nothing here decides when a cutscene starts: a host calls `request()`, or any system emits
 *     `cutscene.requested` and the manager answers.
 *   - Not a save writer. "Watched" cutscenes gate repeats (03:200, 09:129), and
 *     `SaveEnvelope.watchedCutscenes` exists, but the save service is Game Core's. So watched state
 *     goes through the `CutsceneWatchedStore` port, in-memory unless the host supplies one.
 *   - Not a renderer. A `bark` step emits the typed `audio.bark` event; every other visual step is
 *     reported to `onStep` and otherwise does nothing. XWR-5 and XWR-6 ask Audio and UI for the
 *     consumers. Stubbing behaviour into their packages would be the wrong kind of helpful.
 *
 * Skip is live from the moment `request()` returns — before any `advance()` has run at all
 * (`CUTSCENE_SKIP_AVAILABLE_FROM_FRAME` in `index.ts` is this, as a constant). The packet's Note 10
 * covers why no "mid-cutscene only" gate exists: canon asks for immediate skip four times over
 * (03:262, 03:268, 06:134, 07:377).
 */

import type {
  BarkId,
  CharacterId,
  CutsceneDefinition,
  CutsceneId,
  CutsceneState,
  CutsceneStep,
  EventBus,
  ICutsceneController,
  Unsubscribe,
} from "@rbr2/shared";

import { createInMemoryCutsceneWatchedStore } from "./watched";
import type { CutsceneWatchedStore } from "./watched";

export type { CutsceneWatchedStore } from "./watched";
export { createInMemoryCutsceneWatchedStore } from "./watched";

/**
 * Handed to `onStep` for every step the timeline applies. The manager applies nothing visual itself;
 * this is the seam a host (or a test) uses to see `panel` / `setCamera` / `anim` / fade steps, which
 * have no consumer on `main` yet.
 */
export interface CutsceneStepInfo {
  readonly cutsceneId: CutsceneId;
  /** Index into `definition.steps`. */
  readonly stepIndex: number;
  readonly step: CutsceneStep;
  readonly definition: CutsceneDefinition;
  /** Total steps, so a host can render progress without holding the definition. */
  readonly stepCount: number;
}

export interface CutsceneManagerOptions {
  readonly bus: EventBus;
  /** Parsed by `parseCutsceneTimeline`; the manager never reads JSON or the content pack itself. */
  readonly definitions: readonly CutsceneDefinition[];
  /**
   * Which cutscenes the player has already seen. Supplying nothing gives an in-memory store, which
   * is what a game with no save adapter (or a unit test) wants. See packet Note 8 and XWR-3.
   */
  readonly watched?: CutsceneWatchedStore;
  /**
   * Allow a request for a cutscene already in the watched store. Default `false` — refusing the replay
   * is what "cutscenes are infrequent and do not repeat" (03:200, D-119) means operationally. Set true
   * to replay on demand (debug overlay, QA).
   */
  readonly replayWatched?: boolean;
  readonly onStep?: (info: CutsceneStepInfo) => void;
  /** Where refused requests and unhandled states go. Defaults to `console.warn`. */
  readonly warn?: (message: string) => void;
}

export interface CutsceneManager extends ICutsceneController {
  /**
   * The freeze flag the host's tick gate reads. True from the instant `request()` is accepted until
   * the instant `cutscene.skipped` / `cutscene.finished` is emitted — deliberately *not* derived from
   * `state`, because `skipping` and `finished` are bookkeeping tails that must not hold the world.
   */
  readonly simulationPaused: boolean;
  /** Index of the step currently in effect, or -1 when nothing is playing. */
  readonly stepIndex: number;
  /** Whether a definition exists for this id. */
  readonly has: (cutsceneId: CutsceneId) => boolean;
  /** Every registered cutscene id, in definition order. */
  readonly list: () => readonly CutsceneId[];
  readonly watched: () => readonly CutsceneId[];
}

/** Prefix for the manager's own refusals, so a warning names its source package. */
const LOG_LABEL = "@rbr2/cutscene";

class CutsceneRuntime implements CutsceneManager {
  private readonly bus: EventBus;
  private readonly definitions: ReadonlyMap<CutsceneId, CutsceneDefinition>;
  private readonly watchedStore: CutsceneWatchedStore;
  private readonly replayWatched: boolean;
  private readonly onStep: ((info: CutsceneStepInfo) => void) | undefined;
  private readonly warn: (message: string) => void;
  private readonly subscriptions: Unsubscribe[] = [];

  private currentState: CutsceneState = "idle";
  private currentId: CutsceneId | null = null;
  private definition: CutsceneDefinition | null = null;
  private stepCursor = 0;
  /** Ms spent on the step at `stepCursor`. */
  private stepElapsedMs = 0;
  private paused = false;
  /**
   * True only while this object is the one emitting `cutscene.requested`. The manager listens to that
   * event so a trigger system can start a cutscene (XWR-4's emitter), and without this flag its own
   * emit would re-enter `begin()` from inside `request()` and start the cutscene twice.
   */
  private selfEmitting = false;
  private disposed = false;

  constructor(options: CutsceneManagerOptions) {
    this.bus = options.bus;
    // In-memory unless the host supplies a save-backed store (XWR-3): repeats are suppressed for the
    // session, and the manager never touches a save file itself.
    this.watchedStore = options.watched ?? createInMemoryCutsceneWatchedStore();
    this.replayWatched = options.replayWatched ?? false;
    this.onStep = options.onStep;
    this.warn =
      options.warn ?? ((message: string) => console.warn(`[${LOG_LABEL}] ${message}`));

    // Definition order is preserved for `list()`; last one wins on a duplicate id, which the parser
    // already rejects, so this is a guard against a hand-built array rather than a load path.
    const byId = new Map<CutsceneId, CutsceneDefinition>();
    for (const definition of options.definitions) {
      if (byId.has(definition.id)) {
        this.warn(`duplicate cutscene definition "${definition.id}" — the later one is in use`);
      }
      byId.set(definition.id, definition);
    }
    this.definitions = byId;

    // 07:156 lists `cutscene.requested` as an inbound event and the other three as outbound, which
    // is exactly the split here: anything may ask, only this object decides.
    this.subscriptions.push(
      this.bus.on("cutscene.requested", (payload) => {
        if (this.selfEmitting || this.disposed) return;
        if (!this.beginFromBus(payload.cutsceneId)) {
          this.warn(`ignored cutscene.requested for "${payload.cutsceneId}"`);
        }
      }),
    );
  }

  get state(): CutsceneState {
    return this.currentState;
  }

  get current(): CutsceneId | null {
    return this.currentId;
  }

  get simulationPaused(): boolean {
    return this.paused;
  }

  get stepIndex(): number {
    return this.currentState === "playing" && this.definition !== null
      ? Math.min(this.stepCursor, this.definition.steps.length - 1)
      : -1;
  }

  has = (cutsceneId: CutsceneId): boolean => this.definitions.has(cutsceneId);

  list = (): readonly CutsceneId[] => Object.freeze([...this.definitions.keys()]);

  watched = (): readonly CutsceneId[] => this.watchedStore.list();

  /**
   * Ask for a cutscene by id. False — and no event, no state change — for an unknown id, a watched
   * cutscene when replays are off, or a cutscene already running. A refusal never interrupts the
   * cutscene in progress.
   */
  request = (cutsceneId: CutsceneId): boolean => {
    if (this.disposed) return false;
    // A skip or a natural end releases the world at the event, but the state that records it
    // (`skipping` / `finished`) is bookkeeping that lives until the next frame retires it (Note 12).
    // A host chaining cutscenes straight out of `cutscene.skipped` must not be refused by its own
    // bookkeeping, so the tail retires here too — only `playing` still owns the machine.
    if (this.currentState !== "playing") this.retire();
    const refusal = this.refusalFor(cutsceneId);
    if (refusal !== null) {
      this.warn(refusal);
      return false;
    }
    const definition = this.definitions.get(cutsceneId) as CutsceneDefinition;
    // The order is 07:156's: the request is a fact on the bus before it is a fact in this object.
    this.selfEmitting = true;
    try {
      this.bus.emit("cutscene.requested", { cutsceneId });
    } finally {
      this.selfEmitting = false;
    }
    this.begin(definition);
    return true;
  };

  /**
   * D-315: "skipped immediately". Live from frame one — including before the first `advance()`, where
   * the timeline is untouched and skipping means "never played it" rather than "played half of it".
   */
  skip = (): void => {
    if (this.disposed) return;
    if (this.currentState !== "playing" || this.currentId === null) {
      // Idle has nothing to skip; the tail states already skipped or finished. Silently ignoring a
      // stray skip keypress is right — the HUD only shows the control while something is playing.
      return;
    }
    const cutsceneId = this.currentId;
    this.currentState = "skipping";
    // The freeze lifts at the event, not at the bookkeeping retirement (packet Note 12).
    this.paused = false;
    this.watchedStore.mark(cutsceneId);
    this.bus.emit("cutscene.skipped", { cutsceneId });
  };
  /**
   * Drive the timeline. The host calls this once per frame with the frame's real elapsed time
   * (`ICutsceneController` says "called from the app driver while playing"), which is what keeps a
   * 30 fps tab and a 60 fps tab showing the same cutscene for the same wall-clock duration — the
   * D-708 split in reverse: simulation is fixed-step, presentation time is not.
   *
   * A step with no `ms` is instantaneous and is applied together with whatever else is due, so a
   * `panel` followed by a `wait` shows the panel for exactly the wait. When the last step's duration
   * elapses the cutscene finishes: `cutscene.finished`, watched, and the simulation released.
   */
  advance = (deltaMs: number): void => {
    if (this.disposed) return;
    // A tail state retires here rather than on a timer: the next frame after a skip or a finish, the
    // manager is idle again. Nothing in canon asks for the tails to be observable for longer, and a
    // host that wants to chain cutscenes can call `request()` directly out of either.
    if (this.currentState === "skipping" || this.currentState === "finished") {
      this.retire();
      return;
    }
    if (this.currentState !== "playing" || this.definition === null) return;

    const definition = this.definition;
    this.stepElapsedMs += Number.isFinite(deltaMs) && deltaMs > 0 ? deltaMs : 0;

    for (;;) {
      const step = definition.steps[this.stepCursor];
      if (step === undefined) break;
      const durationMs = step.ms ?? 0;
      if (this.stepElapsedMs < durationMs) break;
      this.stepElapsedMs -= durationMs;
      this.stepCursor += 1;
      this.applyStep(definition, this.stepCursor - 1, step);
      // A step's observer is host code, and host code is allowed to skip or dispose mid-timeline. Stop
      // rather than keep playing — or, worse, emit `cutscene.finished` on top of a skip.
      if (this.currentState !== "playing") break;
    }

    if (this.currentState === "playing" && this.stepCursor >= definition.steps.length) {
      const cutsceneId = this.currentId as CutsceneId;
      this.currentState = "finished";
      this.paused = false;
      this.watchedStore.mark(cutsceneId);
      this.bus.emit("cutscene.finished", { cutsceneId });
    }
  };

  /**
   * Detach from the bus and hand the world back. A manager disposed mid-cutscene must not leave the
   * simulation frozen for whoever inherits the loop, so the freeze is released without pretending the
   * cutscene played out: no `cutscene.finished`, no watched mark, no half-played timeline credited.
   */
  dispose = (): void => {
    if (this.disposed) return;
    this.disposed = true;
    for (const unsubscribe of this.subscriptions.splice(0)) unsubscribe();
    this.paused = false;
    this.currentState = "idle";
    this.currentId = null;
    this.definition = null;
    this.stepCursor = 0;
    this.stepElapsedMs = 0;
  };

  /** Null out the playhead and go idle. The freeze was already released by whoever entered the tail. */
  private retire(): void {
    this.currentState = "idle";
    this.currentId = null;
    this.definition = null;
    this.stepCursor = 0;
    this.stepElapsedMs = 0;
  }

  /** The reason a request is refused, or null to allow it. Central so `request` and the bus agree. */
  private refusalFor(cutsceneId: CutsceneId): string | null {
    if (this.currentState !== "idle") {
      return `cutscene "${this.currentId ?? "?"}" is ${this.currentState}; ignored "${cutsceneId}"`;
    }
    if (!this.definitions.has(cutsceneId)) {
      return `no cutscene definition for "${cutsceneId}" (${this.definitions.size} registered)`;
    }
    if (!this.replayWatched && this.watchedStore.list().includes(cutsceneId)) {
      return `cutscene "${cutsceneId}" was already watched; replay is disabled (03:200, D-119)`;
    }
    return null;
  }

  private beginFromBus(cutsceneId: CutsceneId): boolean {
    // Same rule as `request`: a listener that asks for the next cutscene from inside the previous
    // one's `cutscene.skipped` / `cutscene.finished` emit is chaining, not double-starting.
    if (this.currentState !== "playing") this.retire();
    const refusal = this.refusalFor(cutsceneId);
    if (refusal !== null) return false;
    this.begin(this.definitions.get(cutsceneId) as CutsceneDefinition);
    return true;
  }

  /**
   * Enter `playing` and freeze the simulation. Note what is *not* here: no `pauseGame` step is
   * required, consulted, or awaited. The freeze belongs to the state machine, because a timeline that
   * omits or skips past its `resumeGame` would otherwise strand the world (packet Note 4).
   */
  private begin(definition: CutsceneDefinition): void {
    this.currentState = "playing";
    this.currentId = definition.id;
    this.definition = definition;
    this.stepCursor = 0;
    this.stepElapsedMs = 0;
    this.paused = true;
    this.bus.emit("cutscene.started", { cutsceneId: definition.id });
  }

  private applyStep(
    definition: CutsceneDefinition,
    stepIndex: number,
    step: CutsceneStep,
  ): void {
    this.onStep?.({
      cutsceneId: definition.id,
      stepIndex,
      step,
      definition,
      stepCount: definition.steps.length,
    });

    // The one step type with an outbound contract already on the bus. `barkId` / `speaker` are
    // branded ids: the parser guaranteed `speaker` is a char.* id, and `barkId` is a loose label —
    // see `timeline.ts` on why the bark grammar is not enforced here.
    if (step.type === "bark" && step.barkId !== undefined && step.speaker !== undefined) {
      this.bus.emit("audio.bark", {
        barkId: step.barkId as BarkId,
        speaker: step.speaker as CharacterId,
      });
    }
  }
}

export function createCutsceneManager(options: CutsceneManagerOptions): CutsceneManager {
  return new CutsceneRuntime(options);
}

