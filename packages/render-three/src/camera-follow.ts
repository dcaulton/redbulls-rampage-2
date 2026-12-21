/**
 * Render-side follow spring (D-432, RNDR-004 Deliverable 5).
 *
 * The camera's focus trails the player instead of sitting on it, which is what lets the player see where
 * they are going rather than the back of their own head, and what makes a turn readable. It is a pure
 * module — no Three objects, no clock — for the same reason `pose-buffer.ts` and `vfx-ledger.ts` are: it
 * is the only part of the camera with behaviour in it, and behaviour is what needs pinning.
 *
 * Two properties the packet asks for, and how this delivers them:
 *
 *  - **Lag is bounded** (`maxLagMetres`), not merely "smooth". The occlusion pull-in measures its arm
 *    from the follow target, so an unbounded spring lets a long walk put the *focus* metres from the
 *    player and the pull-in then fights the spring for the same number. With the bound, the geometry the
 *    occlusion clamp assumes is true whenever the player's position is finite.
 *  - **A teleport re-seats rather than sweeping.** {@link FollowSpring.reset} snaps the focus to a
 *    position, and the caller invokes it on respawn and on any discontinuity it can see. A spring that
 *    swept across the schoolhouse looking for a player who had just moved two zones' worth of metres
 *    would be a worse camera than a hard cut.
 *
 * What it deliberately is *not*: a lead predictor. The focus trails, and never runs ahead of the player
 * by more than `maxAdvanceMetres` — a small allowance so a smoothing filter can sit slightly in front of
 * an accelerating player without being pinned behind them — because a lead camera swings on every change
 * of direction, and D-432's complaint about the old camera was exactly that it moved *with* the player
 * instead of after them.
 */

import type { QualityTier, Vector3 } from "@rbr2/shared";

/** One tier's follow tuning. All distances are metres; rates are per second of real time. */
export interface FollowTuning {
  /**
   * Smoothing rate for the exponential's decay — the reciprocal of its time constant. 12 gives an 83 ms
   * time constant, so the focus is ~95% of the way to a new position in roughly 150 ms: a turn keeps up,
   * a footstep does not yank the view.
   */
  readonly omegaPerSecond: number;
  /** How far behind the player the focus may fall. The invariant the occlusion clamp relies on. */
  readonly maxLagMetres: number;
  /** How far in front of the player the focus may sit. Small on purpose — see the module note. */
  readonly maxAdvanceMetres: number;
  /** Distances below this count as arrived, so a settled camera stops moving instead of dithering. */
  readonly settleEpsilonMetres: number;
}

/**
 * Per-tier follow tuning (06 "Quality tiers").
 *
 * Lower tiers trail *more* while smoothing *less* often: a smaller rate means fewer downstream
 * recomputations (the occlusion probe, and in `RNDR-005` the rig attachment), which is the direction 06
 * allows a tier to give ground in. The lag bound does *not* shrink with quality, because lag is a
 * legibility feature rather than a fidelity one — a low-tier player still needs to see round a corner.
 */
export const FOLLOW_TUNING: Record<QualityTier, FollowTuning> = {
  low: {
    omegaPerSecond: 8,
    maxLagMetres: 1.5,
    maxAdvanceMetres: 0.3,
    settleEpsilonMetres: 0.02,
  },
  medium: {
    omegaPerSecond: 10,
    maxLagMetres: 1,
    maxAdvanceMetres: 0.25,
    settleEpsilonMetres: 0.02,
  },
  high: {
    omegaPerSecond: 12,
    maxLagMetres: 0.75,
    maxAdvanceMetres: 0.25,
    settleEpsilonMetres: 0.02,
  },
};

/**
 * The blend factor for one step of an exponential follow.
 *
 * `1 − e^(−ω·dt)` is frame-rate independent, which is the whole reason this is a function of elapsed time
 * rather than a constant lerp factor: a fixed 0.2 per frame gives a different camera at 30 fps than at
 * 120, and 06 makes frame rate the thing that varies between machines. Non-positive or non-finite elapsed
 * time answers 0 — "no time passed, nothing moved" — rather than a default blend, so a stutter cannot
 * fling the focus forward.
 */
export function exponentialFollowAlpha(tuning: FollowTuning, elapsedMs: number): number {
  if (!Number.isFinite(elapsedMs) || elapsedMs <= 0) return 0;
  const alpha = 1 - Math.exp(-(tuning.omegaPerSecond * elapsedMs) / 1000);
  return alpha < 0 ? 0 : alpha > 1 ? 1 : alpha;
}

/** What one spring step did, so a caller can log or assert the lag it ended up with. */
export interface FollowStep {
  /** The focus to frame. This is what becomes `CameraState.target`. */
  readonly focus: Vector3;
  /** Metres from the focus to the player after this step. */
  readonly lagMetres: number;
  /** Whether the step was allowed to run — false for a caller that moved the player without telling the spring. */
  readonly advanced: boolean;
  /** True when the focus sat at the player's position because the input was unusable. */
  readonly snappedToPlayer: boolean;
}

/**
 * Moves `focus` one blend toward `playerPosition`, then clamps the result's distance from the player.
 *
 * The clamp is applied *after* the blend, to the offset from the player, because that is the pair the
 * invariant is stated in: `|focus − player| ≤ max(maxLagMetres, maxAdvanceMetres)`. Clamping the blend
 * step instead would bound how fast the focus moves, which is a different and less useful promise — it
 * would still let a long walk accumulate an arbitrary gap.
 */
export function followTargetFor(
  playerPosition: Vector3,
  focus: Vector3,
  tuning: FollowTuning,
  alpha: number,
): Vector3 {
  const blend = alpha < 0 ? 0 : alpha > 1 ? 1 : alpha;
  const target = {
    x: focus.x + (playerPosition.x - focus.x) * blend,
    y: focus.y + (playerPosition.y - focus.y) * blend,
    z: focus.z + (playerPosition.z - focus.z) * blend,
  };
  const offset = {
    x: target.x - playerPosition.x,
    y: target.y - playerPosition.y,
    z: target.z - playerPosition.z,
  };
  const distance = Math.hypot(offset.x, offset.y, offset.z);
  if (!Number.isFinite(distance) || distance === 0) return target;
  // "Ahead" means the offset points the way the player moved since the last step. A player who has not
  // moved has no direction of travel, and the small advance allowance covers that rather than pinning the
  // focus behind a camera that cannot tell which way is behind.
  const travel = {
    x: playerPosition.x - focus.x,
    y: playerPosition.y - focus.y,
    z: playerPosition.z - focus.z,
  };
  const ahead = offset.x * travel.x + offset.y * travel.y + offset.z * travel.z >= 0;
  const bound = ahead ? tuning.maxAdvanceMetres : tuning.maxLagMetres;
  if (distance <= bound) return target;
  const scale = bound / distance;
  return {
    x: playerPosition.x + offset.x * scale,
    y: playerPosition.y + offset.y * scale,
    z: playerPosition.z + offset.z * scale,
  };
}


/**
 * One adapter's follow spring.
 *
 * The class holds the focus between frames and nothing else: no clock, no Three camera, no idea what a
 * tick is. Callers pass elapsed real time in, which the render adapter takes from the frame gap rather
 * than the tick — a tick is simulation time and stops during a cutscene (CUT-001), and a camera that
 * kept its last pose through a pause while the wall clock moved on would snap when the pause ended.
 *
 * **A discontinuity reports instead of following.** {@link CameraFollowSpring.step} refuses to advance
 * when the player has moved further in one step than the lag bound allows, and says so. That is the only
 * way to tell "the player walked into a wall and the spring overshot" apart from "respawn moved the
 * player two zones' worth of metres", and D-432's fix for the old hard-attached camera is not supposed to
 * become a new kind of snap. On refusal the focus is left exactly where it was; the caller decides whether
 * to {@link CameraFollowSpring.reset} (a teleport it knows about) or to report (a jump it does not).
 */
export class CameraFollowSpring {
  private focus: Vector3;
  /** Where the player was at the last accepted step — the reference the discontinuity rule measures from. */
  private lastPlayer: Vector3 | null = null;
  private refusals = 0;

  constructor(
    private readonly tuning: FollowTuning = FOLLOW_TUNING.high,
    initialFocus: Vector3 = { x: 0, y: 0, z: 0 },
  ) {
    this.focus = { ...initialFocus };
  }

  /** The focus as of the last accepted step. */
  get currentFocus(): Vector3 {
    return this.focus;
  }

  /** Metres from focus to player as of the last step, or 0 before the first one. */
  get lagMetres(): number {
    return this.lastPlayer === null ? 0 : distance(this.focus, this.lastPlayer);
  }

  /** Whether the spring has ever seen a usable player position. */
  get engaged(): boolean {
    return this.lastPlayer !== null;
  }

  /** Steps refused for a discontinuity — nonzero means something moved the player without a `reset`. */
  get refusedSteps(): number {
    return this.refusals;
  }

  /** The tuning in force, exposed for the overlay's camera segment. */
  get tuningInUse(): FollowTuning {
    return this.tuning;
  }

  /** Advances the spring by `elapsedMs` and answers the focus to frame. See the class note. */
  step(playerPosition: Vector3, elapsedMs: number): FollowStep {
    if (!isFiniteVec(playerPosition)) {
      // Not "the player is at the origin": the position is currently not knowable, and the least-wrong
      // camera is the one already framed. Reported through `advanced` so a caller can log it.
      return {
        focus: this.focus,
        lagMetres: this.lagMetres,
        advanced: false,
        snappedToPlayer: false,
      };
    }
    if (this.lastPlayer === null) {
      this.lastPlayer = { ...playerPosition };
      this.focus = { ...playerPosition };
      return { focus: this.focus, lagMetres: 0, advanced: true, snappedToPlayer: true };
    }
    const displacement = distance(playerPosition, this.lastPlayer);
    this.lastPlayer = { ...playerPosition };
    if (displacement > this.tuning.maxLagMetres) {
      this.refusals += 1;
      return {
        focus: this.focus,
        lagMetres: distance(this.focus, playerPosition),
        advanced: false,
        snappedToPlayer: false,
      };
    }
    this.focus = followTargetFor(
      playerPosition,
      this.focus,
      this.tuning,
      exponentialFollowAlpha(this.tuning, elapsedMs),
    );
    return {
      focus: this.focus,
      lagMetres: distance(this.focus, playerPosition),
      advanced: true,
      snappedToPlayer: false,
    };
  }

  /**
   * Snaps the focus to a position and accepts it as the new reference.
   *
   * The re-reference matters as much as the snap: without it the step after a respawn would be measured
   * against the pre-respawn position and refused, leaving the camera framed on where the player used to be.
   */
  reset(position: Vector3): void {
    if (!isFiniteVec(position)) return;
    this.focus = { ...position };
    this.lastPlayer = { ...position };
  }
}

function distance(a: Vector3, b: Vector3): number {
  return Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z);
}

function isFiniteVec(value: Vector3 | null | undefined): value is Vector3 {
  return (
    value !== null &&
    value !== undefined &&
    Number.isFinite(value.x) &&
    Number.isFinite(value.y) &&
    Number.isFinite(value.z)
  );
}

