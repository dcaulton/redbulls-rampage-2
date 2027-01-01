/**
 * LOOP-001 — the one debug-panel control that walks the loop: alarm, authority, BUSTED.
 *
 * `docs/ws8/01_sequence.md:116-121` asks for a single button that "ensures the player is in the boot zone, pulls the
 * fire-alarm prank, advances to the Suspicious / Alerted authority cue and emits the catch / BUSTED signal", and says
 * what it is for: *"the alarm happened and the screen never changed"* is a bug no single subsystem's test can see —
 * the alarm's tests watch the lamp (`test/fire-alarm-visible-effect.test.ts`), the authority's watch the chip
 * (`test/prank-authority-link.test.ts`), the cutscene's watch the manager (`test/catch-starts-busted-cutscene.test.ts`).
 * What is missing was never a capability: `debugFirePrank` (`boot.ts:2725`), the AUTH-004/AUTH-005 pair
 * `debugAuthorityState` / `debugForceAuthorityState` (`boot.ts:2759`, `boot.ts:2760`) and the
 * `busted.started → cutscene.pause_catch` trigger CUT-002 wired into the booted app all exist. What does not exist is
 * a caller that walks them in order inside one running game and prints what each one answered. That is this file: a
 * harness, not a system.
 *
 * It is a caller of seams, never a second owner of a rule. The alarm's gates stay in
 * `packages/game-core/src/pranks/fire-alarm.ts`, the authority vocabulary stays in `renderer-setup.ts`'s `AUTHORITY_FORCE_STATES`, the cutscene id and
 * the replayable-watched store stay in `cutscene-trigger.ts` and `packages/cutscene/src/manager.ts`. It reads the same
 * surfaces the screen reads — `authorityReport` (`boot.ts:2161`) through `debugAuthorityState`,
 * `handle.cutscene.current`, `handle.cutscene.simulationPaused` — rather than private state, because the exit gate is
 * about what the player and the developer are shown.
 *
 * Three adjudications a reader should not have to guess at:
 *
 * - **The seat is a pose, not a range-gate workaround.** Step one reports the pose `boot()` resolved and seats the
 *   capsule there. It is *not* there to satisfy the alarm's `not_in_range` gate: that gate (`executor.ts:371-379`)
 *   asks whether the caller handed over the prop id the definition names — a proximity test was never what it did
 *   — and `debugFirePrank` always supplies `definition.requiredProps[0]`, so that gate cannot refuse through this
 *   door. Where Roger stands decides zone membership for `prankAuthorityLink` (`boot.ts:2138`) and what the
 *   developer sees, which is why it is still seated.
 * - **Frames are driven through the game's own fixed loop.** {@link driveUntil} calls `FixedLoop.pump(fixedStepMs)`
 *   on `handle.loop`, the deterministic step every `test/**` rig drives with (`runUntil` in
 *   `test/prank-authority-link.test.ts`). The harness never starts, stops or replaces the loop and owns no frame
 *   source: `pump` is the only thing that advances the world, so a browser's rAF driver running alongside changes
 *   nothing, and a second driver would be a second owner of time.
 * - **The catch is emitted, not manufactured.** The slice publishes `busted.started` and never calls
 *   `CatchTargetSystem.catchTarget` or builds an authority machine. That is the spec's own wording ("emits the catch /
 *   BUSTED signal"), and it leaves the "nothing in `apps/` constructs an authority" gap CUT-003 recorded
 *   (`docs/packets/LOG.md`) where it belongs — a debug button is not the place to decide where real catches come from.
 *
 * `pause_catch` is then driven to the end of its authored timeline rather than cut short at the first card: the
 * timeline's last step is `resumeGame` (`packages/content/json/cutscenes/pause_catch.json:14`), so running it out
 * proves the hand-back as well as the hand-off, and leaves the world playable — which is the difference between a
 * control that can be pressed twice and one that cannot.
 *
 * Purity: no DOM, no bus of its own, no `@rbr2/game-core` import, no shared contract change. It asks each system
 * through a seam `boot.ts` already publishes, reads back what it said, and hands the line to the panel to print.
 */
import { PLAYER_ENTITY_ID, type GameHandle } from "./boot";
import { describeSpawnPlacement } from "./boot-spawn";
import { PAUSE_CATCH } from "./cutscene-trigger";
import { FIRE_ALARM_PRANK_ID } from "./fire-alarm-wiring";

/** The busted timer the payload carries: 03:151's 30 s, the number game-core's own catch publishes. */
export const DEBUG_SLICE_BUSTED_DURATION_MS = 30_000;

/** The reason string {@link DEBUG_SLICE_BUSTED_PAYLOAD} carries, matching that same production publisher. */
export const DEBUG_SLICE_BUSTED_REASON = "caught";

/**
 * The event payload the slice publishes, in the shape `shared/events.ts` requires of `busted.started`
 * (`packages/shared/src/events.ts:76`: `{ reason, durationMs }`).
 *
 * Both fields are required, so the slice states them rather than casting a partial away, and the values are the ones
 * `CatchTargetSystem.publishBustedEvent` uses on a real catch (`BUSTED_SEQUENCE_SECONDS = 30`,
 * `packages/game-core/src/authorities/tuning.ts:26`) rather than a placeholder a future consumer might design against.
 * The trigger reads neither — `cutscene-trigger.ts:61` takes the beat on the event alone — and saying so here keeps a
 * reader from looking for a reason branch that is deliberately absent.
 */
export const DEBUG_SLICE_BUSTED_PAYLOAD = Object.freeze({
  reason: DEBUG_SLICE_BUSTED_REASON,
  durationMs: DEBUG_SLICE_BUSTED_DURATION_MS,
});

/**
 * The cue the slice asks the shell to report.
 *
 * `chase` rather than `suspicious`, because the authority beat of this loop, as the shell shows it, is "somebody in
 * charge noticed and is coming" — and `chase` is the one state the shell paints into the world as well as on the chip
 * (`applyAuthorityWorldCue` at `boot.ts:2982`), which is what "advanced to the cue" means to someone
 * looking at the screen rather than at a test. It is also a word the panel's authority row already offers, so the
 * slice adds no state a developer cannot ask for by hand. It lands *last*: an alarm's own claim sits under the panel's
 * in `authorityReport`'s precedence, which is what lets stage two report the alarm's cue rather than the leftover of
 * stage three. Forced, never transitioned — D-803 forbids a debug click making a chase happen, and nothing in this
 * shell can (`docs/ws7/02_change_requests.md` CR-7-1).
 */
export const DEBUG_SLICE_AUTHORITY_STATE = "chase";

/**
 * The rung an alarm's claim puts the reported authority on — the surface stage one is checked against.
 *
 * `prank-authority-link.ts` holds `suspicious` for as long as the bell rings, and `debugAuthorityState` is the
 * sentence all four authority surfaces agree with (`boot.ts:2759`). Matching the rung rather than the whole sentence
 * keeps this file out of the wording, which `boot.ts` owns; a zone whose pack authored no monitor answers
 * `none (no authority on screen)` and stops the slice at stage two, beside the reason for it.
 */
export const DEBUG_SLICE_ALARM_RUNG = "suspicious";

/**
 * The ceiling on driven frames — ten seconds of game time at the default 60 Hz step.
 *
 * A budget, not a timeout: the slice runs inside a click handler, and the one failure mode worth bounding is a stage
 * that never answers. What it waits for is a `suspicious` claim (lands on the `prank.effect` publish, so usually zero
 * frames) and `pause_catch`'s 3.2 s of authored waits (`packages/content/json/cutscenes/pause_catch.json:11-13`,
 * ≈192 frames at this step), so a build that reaches the ceiling has a broken seam rather than a slow one.
 */
export const DEBUG_SLICE_MAX_FRAMES = 600;

/** The stage a slice stopped at; `null` on {@link DebugSliceResult.stoppedAt} means it ran to the end. */
export type DebugSliceStop = "alarm" | "authority" | "busted" | "restore";

/** One thing the slice did, in the words of the surface it used. */
export interface DebugSliceStage {
  /** `spawn`, `alarm`, `cue`, `authority`, `busted`, `cutscene`, `resume`, or `<stage> stalled`. */
  readonly stage: string;
  /** What the live seam answered, verbatim apart from {@link oneLine} keeping the separator clear. */
  readonly outcome: string;
}

export interface DebugSliceResult {
  /** True only when every stage answered and the game came back out of the cutscene on its own seam. */
  readonly ok: boolean;
  /** Where it stopped, or `null` when it did not stop. */
  readonly stoppedAt: DebugSliceStop | null;
  /** Every stage reached, in the order it was reached — a stopped slice still lists what ran. */
  readonly stages: readonly DebugSliceStage[];
  /** How many fixed steps the slice drove in total. */
  readonly framesDriven: number;
  /** The stages as one `→`-joined line — what the panel row prints. */
  readonly summary: string;
}

/** The loop the slice drives: `handle.loop`, which is `null` on a handle that never started one. */
type SliceLoop = NonNullable<GameHandle["loop"]>;

/** A seam the handle does not carry: an older build has no such row, and that is answered rather than thrown. */
function missing(seam: string): string {
  return `refused: ${seam}_missing`;
}

/** Two decimals — the rounding `boot.ts`'s report lines and the overlay use for world positions. */
function fmt(value: number): string {
  return value.toFixed(2);
}

/** The verdict line keeps `→` for its own stage separator, so a stage's wording cannot fake one. */
function oneLine(text: string): string {
  return text.replaceAll("→", ";");
}

/** The stage list read the way it is meant to be read: one line a developer can point at. */
function summarise(stages: readonly DebugSliceStage[], framesDriven: number): string {
  const body = stages.map((stage) => `${stage.stage}: ${oneLine(stage.outcome)}`).join(" → ");
  return `${body} → frames driven: ${String(framesDriven)}`;
}

/** Stages, frame count and stop assembled in one place, so no exit path words them differently. */
function result(stages: DebugSliceStage[], frames: number, stoppedAt: DebugSliceStop | null): DebugSliceResult {
  return { ok: stoppedAt === null, stoppedAt, stages, framesDriven: frames, summary: summarise(stages, frames) };
}

/** The state the authority surfaces are reporting, in `boot.ts`'s words, or the refusal of a handle without the seam. */
function reportedAuthority(handle: GameHandle): string {
  return handle.debugAuthorityState?.() ?? missing("debugAuthorityState");
}

/** Whether the capsule is standing where the boot placement put it, to a centimetre. */
function atPlacement(
  position: { readonly x: number; readonly y: number; readonly z: number },
  placement: NonNullable<GameHandle["spawnPlacement"]>,
): boolean {
  return (
    Math.abs(position.x - placement.x) < 0.01 &&
    Math.abs(position.y - placement.y) < 0.01 &&
    Math.abs(position.z - placement.z) < 0.01
  );
}
/**
 * The spec's "ensures the player is in the boot zone": report the pose `boot()` resolved, and seat the capsule there.
 *
 * The pose is read through {@link GameHandle.spawnPlacement} — the one value `boot()` computed (`boot.ts:1384`) and
 * never published until this packet — and printed with {@link describeSpawnPlacement}, the same wording the boot
 * report and `PLY-008`'s tests use, so the button cannot disagree with the startup line about where it started the
 * player. Nothing is invented here, and nothing is teleported that boot was not already willing to teleport.
 *
 * Never refuses: a handle with no placement to offer says so and steps past, and a `no_zone` boot
 * (`placement.applied === false`) is left exactly where `createCharacter` put the capsule — `boot-spawn.ts:69`'s
 * deliberate case, which a debug button has no business overruling.
 */
function seatAtBootZone(handle: GameHandle): string {
  const placement = handle.spawnPlacement;
  if (placement === undefined) return `${missing("spawnPlacement")} — the capsule stays wherever it is`;
  const pose = describeSpawnPlacement(placement);
  const zone = placement.zoneId ?? "no boot zone";
  if (!placement.applied) return `${zone} · ${pose}`;
  const live = handle.physics.world.getTransform(PLAYER_ENTITY_ID).position;
  if (atPlacement(live, placement)) return `${zone} · ${pose} · Roger was already there`;
  handle.physics.world.setKinematicTarget(PLAYER_ENTITY_ID, placement.transform);
  return `${zone} · ${pose} · Roger moved from (${fmt(live.x)}, ${fmt(live.z)})`;
}

interface Drive {
  /** `null` when the condition held — including on the zeroth frame, which is the common case for the surfaces that answer on the publish itself. */
  readonly stall: "no_loop" | "frame_budget" | null;
  readonly frames: number;
}

/**
 * Drive the game's own loop, one fixed step at a time, until the stage's surface answers or the budget runs out.
 *
 * `loop.pump(loop.fixedStepMs)` rather than a literal step, because the step the game is running on is the only step
 * whose frame counts mean anything to the reader of this line; `runUntil` in `test/prank-authority-link.test.ts:250`
 * drives the same pair. The condition is checked before the first pump — the flash, the authority claim and the
 * `busted.started` listener all land synchronously — and `no_loop` is a stall rather than a refusal: every seam
 * answered, the world simply is not moving, and no timeline can start in a game that has had no frame.
 */
function driveUntil(loop: SliceLoop | null, budgetLeft: number, ready: () => boolean): Drive {
  if (loop === null) return { stall: "no_loop", frames: 0 };
  let frames = 0;
  while (!ready()) {
    if (frames >= budgetLeft) return { stall: "frame_budget", frames };
    loop.pump(loop.fixedStepMs);
    frames += 1;
  }
  return { stall: null, frames };
}

/**
 * Run the slice: seat the player, pull the alarm, read the cue the alarm moved, force the visible cue, get caught,
 * come back.
 *
 * Every stage is one live seam and one read-back, and the return value is those read-backs in order. Nothing here
 * makes the game do anything a developer could not do by clicking the panel's own rows in this order — which is the
 * point of the control, and the reason it is allowed to exist at all.
 */
export function runAlarmAuthorityBustedSlice(handle: GameHandle): DebugSliceResult {
  const stages: DebugSliceStage[] = [];
  const loop = handle.loop;
  let frames = 0;

  /** One wait, with the steps it spent folded into the running total. */
  const drive = (ready: () => boolean): Drive => {
    const driven = driveUntil(loop, DEBUG_SLICE_MAX_FRAMES - frames, ready);
    frames += driven.frames;
    return driven;
  };
  const released = (): boolean => handle.cutscene.current === null && !handle.cutscene.simulationPaused;

  // --- 0. the boot zone ------------------------------------------------------------------------------------ //
  // Reported and seated, and never a precondition that can refuse: see seatAtBootZone for why range is not this
  // stage's business. Printing it first is what makes every line below readable as a fact about a place.
  stages.push({ stage: "spawn", outcome: seatAtBootZone(handle) });

  // --- 1. the alarm ---------------------------------------------------------------------------------------- //
  // The panel's own `fire` button's seam, so the alarm's flash, its bell and its claim on the authority cue all
  // arrive by the one production path `test/fire-alarm-visible-effect.test.ts:316-340` proves is the only one.
  // `debugFirePrank` drains the run inside itself, so the wash is on the layer before the loop turns again, and a
  // refusal arrives already worded by `boot.ts` rather than paraphrased here.
  const alarm = handle.debugFirePrank?.(FIRE_ALARM_PRANK_ID) ?? missing("debugFirePrank");
  stages.push({ stage: "alarm", outcome: alarm });
  if (!alarm.startsWith("fired")) return result(stages, frames, "alarm");

  // What the alarm bought before anybody touched the authority row: `prankAuthorityLink` turns the alarm's
  // `prank.effect` into a claim on the publish itself, so this is the frame the flash went up on as well.
  const cueWait = drive(() => reportedAuthority(handle).includes(DEBUG_SLICE_ALARM_RUNG));
  const cue = reportedAuthority(handle);
  if (cueWait.stall !== null) {
    stages.push({ stage: "cue stalled", outcome: `${cue} — ${cueWait.stall} after ${String(cueWait.frames)} frames` });
    return result(stages, frames, "alarm");
  }
  stages.push({ stage: "cue", outcome: `${cue} (${String(cueWait.frames)} frames from the alarm)` });

  // --- 2. the authority cue -------------------------------------------------------------------------------- //
  const authority =
    handle.debugForceAuthorityState?.(DEBUG_SLICE_AUTHORITY_STATE) ?? missing("debugForceAuthorityState");
  stages.push({ stage: "authority", outcome: authority });
  if (!authority.startsWith("forced")) return result(stages, frames, "authority");

  // --- 3. the catch ---------------------------------------------------------------------------------------- //
  // The event, not the manager: `cutscene-trigger.ts` is as much under test here as the cutscene is, and asking
  // `request()` directly would answer its own question. `emit` returns nothing (`shared/events.ts:123`), so the
  // listener count read beside it is what separates "the trigger is wired" from "nobody was listening" — the second
  // is this wave's known gap, and it has to say so in words rather than look like a cutscene that failed to play.
  const triggerListeners = handle.bus.listenerCount("busted.started");
  if (triggerListeners === 0) {
    stages.push({
      stage: "busted",
      outcome: "refused: busted.started reached no listener — nothing in this build turns a catch into a cutscene",
    });
    return result(stages, frames, "busted");
  }
  handle.bus.emit("busted.started", DEBUG_SLICE_BUSTED_PAYLOAD);
  stages.push({
    stage: "busted",
    outcome: `busted.started (${DEBUG_SLICE_BUSTED_REASON}, ${String(DEBUG_SLICE_BUSTED_DURATION_MS)} ms) → ${String(
      triggerListeners,
    )} trigger(s)`,
  });

  const catchWait = drive(() => handle.cutscene.current === PAUSE_CATCH);
  if (catchWait.stall !== null) {
    stages.push({
      stage: "cutscene stalled",
      outcome: `${PAUSE_CATCH} never started (current: ${String(handle.cutscene.current)}) — ${catchWait.stall} after ${String(
        catchWait.frames,
      )} frames`,
    });
    return result(stages, frames, "busted");
  }
  stages.push({
    stage: "cutscene",
    outcome: `${PAUSE_CATCH} playing · simulation paused ${String(handle.cutscene.simulationPaused)} · started in ${String(
      catchWait.frames,
    )} frames`,
  });

  // --- 4. the way back ------------------------------------------------------------------------------------- //
  // Driven to the end of the authored timeline rather than cut short at the first card: `pause_catch`'s last step is
  // `resumeGame` (content `pause_catch.json:14`), so running it out proves the hand-back as well as the hand-off and
  // leaves the world playable. `skip()` is only the exit for a build that never gets there — the manager's own way
  // out (D-315, "Skip is live from frame one", `shared/cutscene.ts:53`) and the one the HUD's skip button uses, so a
  // slice that has to take it still says which build it took it from.
  const resumeWait = drive(released);
  if (resumeWait.stall === null) {
    stages.push({
      stage: "resume",
      outcome: `${PAUSE_CATCH} ran its authored timeline out and retired · simulation paused ${String(
        handle.cutscene.simulationPaused,
      )} · ${String(resumeWait.frames)} frames`,
    });
    return result(stages, frames, null);
  }
  handle.cutscene.skip();
  const afterSkip = drive(released);
  if (afterSkip.stall !== null) {
    stages.push({
      stage: "resume stalled",
      outcome: `${String(handle.cutscene.current)} still playing after skip() — ${afterSkip.stall} after ${String(
        afterSkip.frames,
      )} frames`,
    });
    return result(stages, frames, "restore");
  }
  stages.push({
    stage: "resume",
    outcome: `released by skip() after ${resumeWait.stall} · simulation paused ${String(
      handle.cutscene.simulationPaused,
    )} · ${String(resumeWait.frames + afterSkip.frames)} frames`,
  });
  return result(stages, frames, null);
}

/**
 * The slice as the one line the debug panel's outcome span prints verbatim.
 *
 * A function rather than the panel calling {@link runAlarmAuthorityBustedSlice} itself, so `debug-panel.ts` keeps its
 * rule of importing nothing — it is the one DOM surface that unit-tests without a renderer, a physics world or a
 * package alias (`debug-panel.ts:137`) — and a sentence rather than the result object because
 * {@link DebugSliceResult.summary} is built for exactly this consumer: the falsifier is "the button runs and one stage
 * does not occur", which is only visible if every stage is on the line.
 */
export function debugSliceSummary(handle: GameHandle): string {
  return runAlarmAuthorityBustedSlice(handle).summary;
}
