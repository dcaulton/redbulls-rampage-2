/**
 * PRNK-006 — the authority's half of a pulled alarm, wired in the shell.
 *
 * `docs/ws8/01_sequence.md:63-80` asks that a fired `prank.fire_alarm` produce "a visible authority reaction, not
 * only a heat change and a flash", out of seams that already exist and that no file this packet owns is allowed to
 * change. The seam map, one row per half of the sentence:
 *
 * | The half                                   | Where it already lives |
 * | ------------------------------------------ | ---------------------- |
 * | the moment the alarm's effect lands        | `prank.effect` on the boot bus, filtered the way `fire-alarm-wiring.ts` filters it |
 * | how long the reaction should hold          | `FIRE_ALARM_LAMP_SECONDS` — D-764's authored ten-second ring |
 * | how loud the noise was                     | `events.ts:61`'s `noisePriority`, and D-306 puts fire alarms at the top of it |
 * | the rung a heard noise climbs to           | `authorities/state-machine.ts`'s ladder — `setState("suspicious")` at `:448` |
 * | what the shell reports an authority as     | `boot.ts`'s reported-state resolver, the seam AUTH-004 added for the debug override |
 * | what that report draws                     | `authority-feedback.ts` (AUTH-005): the corner chip, the world cue, the `authorities:` segment |
 *
 * What is here is the middle of that table and nothing else: a rule table from prank id to reported state, one live
 * window per rule, and the bus filter that opens it. `boot.ts` consults it where it already decides what state to
 * report, so the reaction arrives on every surface that already reports an authority — the corner chip, the DEV
 * panel's authority row, the `authorities:` overlay segment, the patrol entity's debug label, and AUTH-005's floor
 * disc — instead of on a sixth surface that would disagree with the five that exist.
 *
 * **Why `suspicious`, and not `chase`.** D-305 (`docs/context/03_CORE_LOOP.md:11`) is that a fire alarm "is
 * immediately detected as an event, but authorities cannot identify Roger as the source". `suspicious` is exactly
 * that rung: game-core's machine takes it when attention accrues without a confirmed source, and it is the highest
 * rung an unplaced noise can honestly claim. `chase` would put a caught-the-prankster implication on the screen
 * that canon refuses the alarm, and it is the rung whose own event (`authority.chase`) carries a `targetId` this
 * shell has no authority to name.
 *
 * **Why the link reports a state rather than publishing one.** The sequence offers "raise the authority state, or
 * emit the event AUTH-005 already listens for", and the second branch is the one that breaks. The machine's own
 * publish is `authority.suspicious` (`state-machine.ts:449`); AUTH-005 listens for no event at all — it paints what
 * `boot.ts` hands it each frame — and the state machine behind that publish is still not constructed by this shell
 * (`docs/ws7/02_change_requests.md` CR-7-1). A shell-published machine event would be indistinguishable from the
 * real thing to every consumer of that bus, present and future. So this is AUTH-004's containment, one notch out:
 * the shell widens *its own report*, and `PatrolRouteSnapshot.state` — the field the machine owns, the one suspicion
 * timers, pursuit and the BUSTED cutscene read — stays the system's. `docs/ws8/00_decisions.md` D-904: a
 * presentation packet changes what is drawn, reads an existing event, and leaves heat, score and authority state
 * alone.
 *
 * **Why the window is fed rather than timed.** `FireAlarmWiring`'s reason, unchanged: a reaction timed off
 * `performance.now()` would run out under a cutscene that is holding the bell. Boot pumps this with the same
 * simulation-gated delta it gives the ring, so the monitor is as worked up as the alarm is loud, the two cool off on
 * the same frame, and a paused game freezes both.
 *
 * **Why a table.** The sequence's owned paths name exactly one reaction rule and its falsifier is a second prank
 * firing "with no authority readout" — `prank.wet_floor` and `prank.confetti` have no authority reaction authored,
 * and inventing one would be a balance decision the sequence did not make. The table is where that decision is
 * written down rather than inferred, so adding a rung later is one line and a test, not a new mechanism.
 */
import type { AuthorityState, EventBus } from "@rbr2/shared";
import { FIRE_ALARM_LAMP_SECONDS, FIRE_ALARM_PRANK_ID } from "./fire-alarm-wiring";

/**
 * The rung a pulled fire alarm claims: attention without an identified source, which is D-305 said in the
 * state-machine's own vocabulary. Exported so the integration test and the packet's evidence can name the rung
 * rather than retype it.
 */
export const FIRE_ALARM_AUTHORITY_STATE: AuthorityState = "suspicious";

/**
 * How long the claim holds, in ms: `FIRE_ALARM_LAMP_SECONDS` expressed in the unit the loop pumps in. Not a new
 * number — the reaction and the ring are one authored duration read twice, so the cue cannot outlast the bell.
 */
export const FIRE_ALARM_AUTHORITY_REACTION_MS = FIRE_ALARM_LAMP_SECONDS * 1000;

/** One prank's authority reaction: what to report, and for how long. */
export interface PrankAuthorityReactionRule {
  /** The prank whose `prank.effect` opens the window. Compared as a string: the link never needs a `PrankId`. */
  readonly prankId: string;
  /** The state the shell reports for the authority on screen while the window is open. */
  readonly state: AuthorityState;
  /** How long the window stays open, in game-time ms. */
  readonly durationMs: number;
}

/**
 * Every authority reaction the shell is allowed to claim. Only the fire alarm has one: D-305 gives it the loudest,
 * most unplaceable noise in the game, and the other pranks were never given one. A `prank.effect` whose id is not
 * listed here is counted and ignored — that is the packet's falsifier written as data.
 */
export const PRANK_AUTHORITY_REACTION_RULES: readonly PrankAuthorityReactionRule[] = Object.freeze([
  Object.freeze({
    prankId: FIRE_ALARM_PRANK_ID,
    state: FIRE_ALARM_AUTHORITY_STATE,
    durationMs: FIRE_ALARM_AUTHORITY_REACTION_MS,
  }),
] satisfies readonly PrankAuthorityReactionRule[]);

/** The rule a fired prank claims, or `null` when the shell is meant to stay out of it. */
export function prankAuthorityReactionRule(prankId: string): PrankAuthorityReactionRule | null {
  for (const rule of PRANK_AUTHORITY_REACTION_RULES) {
    if (rule.prankId === prankId) return rule;
  }
  return null;
}

/** The open window, as the shell reports it. `elapsedMs` never exceeds `durationMs`. */
export interface PrankAuthorityReaction {
  readonly prankId: string;
  readonly state: AuthorityState;
  readonly elapsedMs: number;
  readonly remainingMs: number;
}

export interface PrankAuthorityLinkStatus {
  /** The open window, or `null` when the shell reports what the system reports. */
  readonly reaction: PrankAuthorityReaction | null;
  /** How many pranks opened a window. A re-pull inside an open one restarts it and does not count here. */
  readonly reacts: number;
  /** How many of those landed on a window that was already open, and restarted it instead of stacking. */
  readonly extensions: number;
  /** How many `prank.effect` publishes this listener saw, reacted to or not. */
  readonly effectsSeen: number;
  /** How many of them matched no rule — the second-prank-with-no-readout case, counted rather than silent. */
  readonly unmatchedEffects: number;
  /** The loudest `noisePriority` seen since boot, from `events.ts:61`. Kept for the event-line report. */
  readonly loudestNoisePriority: number | null;
}

export interface PrankAuthorityLinkOptions {
  /** Test seam, in the same shape as `FireAlarmWiringOptions.durationMs`: replaces every rule's duration. */
  readonly durationMs?: number;
  /** Receives the event-line report. Boot hands in `devReport`. */
  readonly report?: (message: string) => void;
}

/**
 * The rule table, the window, and the clock it is fed.
 *
 * Deliberately inert on its own: it opens, ages and closes a window, and answers "what should the shell say the
 * authority on screen is doing". It owns no renderer, no DOM node and no gameplay system, and it is disposable as a
 * unit — which is what lets `boot.ts` hold it in the same `const` as the alarm's wiring and throw it away with it.
 */
export class PrankAuthorityLink {
  private readonly durationOverrideMs: number | null;
  private readonly report: (message: string) => void;

  private prankId = "";
  private state: AuthorityState | null = null;
  private elapsedMs = 0;
  private durationMs = 0;
  private reacts = 0;
  private extensions = 0;
  private effectsSeen = 0;
  private unmatchedEffects = 0;
  private loudestNoisePriority: number | null = null;
  private disposed = false;

  constructor(options: PrankAuthorityLinkOptions = {}) {
    const durationMs = options.durationMs;
    this.durationOverrideMs =
      durationMs !== undefined && Number.isFinite(durationMs) && durationMs > 0 ? durationMs : null;
    this.report = options.report ?? (() => {});
  }

  /**
   * A prank's effect landed.
   *
   * Every `prank.effect` goes in, matched or not, so the counters describe the traffic rather than the verdict. A
   * re-pull inside an open window restarts it and counts as an extension, not a fresh reaction: one alarm, one
   * monitor, however many times the panel button was clicked.
   */
  react(prankId: string, noisePriority?: number): void {
    if (this.disposed) return;
    this.effectsSeen += 1;
    const priority = noisePriority;
    if (priority !== undefined && Number.isFinite(priority)) {
      this.loudestNoisePriority =
        this.loudestNoisePriority === null ? priority : Math.max(this.loudestNoisePriority, priority);
    }
    const rule = prankAuthorityReactionRule(prankId);
    if (rule === null) {
      this.unmatchedEffects += 1;
      return;
    }
    const extending = this.state !== null;
    if (extending) {
      this.extensions += 1;
    } else {
      this.reacts += 1;
    }
    this.prankId = rule.prankId;
    this.state = rule.state;
    this.durationMs = this.durationOverrideMs ?? rule.durationMs;
    this.elapsedMs = 0;
    this.report(
      `${extending ? "alarm again" : "authority reacts"}: ${rule.prankId} → reported ${rule.state} ` +
        `for ${String(this.durationMs / 1000)}s — reported only, the machine's state is unchanged`,
    );
  }

  /** The open window, or `null`. The shell reads it once per reported authority per frame. */
  get reaction(): PrankAuthorityReaction | null {
    const state = this.state;
    if (state === null) return null;
    return {
      prankId: this.prankId,
      state,
      elapsedMs: this.elapsedMs,
      remainingMs: Math.max(0, this.durationMs - this.elapsedMs),
    };
  }

  get status(): PrankAuthorityLinkStatus {
    return {
      reaction: this.reaction,
      reacts: this.reacts,
      extensions: this.extensions,
      effectsSeen: this.effectsSeen,
      unmatchedEffects: this.unmatchedEffects,
      loudestNoisePriority: this.loudestNoisePriority,
    };
  }

  /**
   * Ages the window in game-time ms, fed by boot's simulation-gated frame delta.
   *
   * Non-finite or non-positive deltas are ignored for the reason `FireAlarmWiring.update` gives: the caller is
   * saying "no game time passed", and a window that expired on a paused frame would be a cue that drifts.
   */
  update(deltaMs: number): void {
    if (this.disposed || this.state === null) return;
    if (!Number.isFinite(deltaMs) || deltaMs <= 0) return;
    this.elapsedMs += deltaMs;
    if (this.elapsedMs >= this.durationMs) {
      this.elapsedMs = 0;
      this.state = null;
    }
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.state = null;
    this.elapsedMs = 0;
  }
}

export interface PrankAuthorityLinkHandle {
  readonly link: PrankAuthorityLink;
  dispose(): void;
}

/**
 * Subscribes the link to the bus.
 *
 * One listener on `prank.effect`, filtered by the rule table, so the flash, the bell, the lamp and the monitor all
 * answer the same publish. The filter is the `prankId`, never the zone: by the time the effect is on the bus the
 * executor has already judged the run, so a second zone check here would be a second, possibly disagreeing answer
 * to a question game-core has settled (`fire-alarm-wiring.ts:651-652`).
 */
export function subscribePrankAuthorityLink(
  options: PrankAuthorityLinkOptions & { readonly bus: EventBus },
): PrankAuthorityLinkHandle {
  const link = new PrankAuthorityLink(options);
  const unsubscribe = options.bus.on("prank.effect", (payload) => {
    link.react(payload.prankId, payload.noisePriority);
  });
  let disposed = false;
  return {
    link,
    dispose(): void {
      if (disposed) return;
      disposed = true;
      unsubscribe();
      link.dispose();
    },
  };
}
