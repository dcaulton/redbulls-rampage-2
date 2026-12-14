/**
 * The authority state machine (CORE-002).
 *
 * D-307 locks six states — **patrol → suspicious → chase → catch → BUSTED → return** — and
 * 03:296 makes one authority running that chain end-to-end the core loop's acceptance line.
 * This is that chain, stubbed but real: it runs on the fixed tick, it reads and writes the
 * one event bus, and it clears heat when it catches Roger.
 *
 * **Six states, four names.** `@rbr2/shared`'s `AuthorityState` is
 * `"patrol" | "suspicious" | "chase" | "return"`, and `packages/shared` is Architecture-owned
 * (D-813), so `authority.stateChanged` only ever carries those four. `catch` and `BUSTED` are
 * therefore modelled as a second axis — `phase` — and reach the rest of the game through the
 * events the contract already has: `authority.caught` for the catch, `busted.started` and
 * `busted.finished` for the sequence. A consumer that only reads `state` sees an authority
 * that stays in `chase` while it escorts Roger away, which is the honest four-valued answer.
 * The packet (Notes 1) asks Architecture to widen the union so `phase` can be deleted.
 *
 * **What it reads.** `player.moved` (the only per-frame position feed the contract has) and
 * `prank.effect` (noise, with D-306's `noisePriority`). Heat is *read*, not subscribed: the
 * injected `HeatSystem`'s level scales sight and suspicion gain, because 03:70 defines heat
 * as the thing that "modulates authority behavior and response intensity".
 *
 * **What it refuses to invent.** A noise never produces a chase (D-304/D-305: authorities
 * cannot attribute a fart or an alarm to Roger), so noise buys an *investigation point*, not
 * a target. BUSTED outcome selection (D-310/D-311 chores), the partial reset (D-312), zone
 * transitions as an escape (D-308 — no entity id on `zone.entered`; Notes 6) and occlusion
 * (Notes 9) are all deliberately absent. Movement is kinematic waypoint walking.
 *
 * **No canon ids.** `authorityId`, `targetId` and `homeZoneId` come from the caller, so this
 * file does not get to decide which authority exists (Notes 7).
 */

import type {
  AuthorityState,
  CharacterId,
  EntityId,
  EventBus,
  GameEventName,
  GameEventPayload,
  Unsubscribe,
  Vector3,
  ZoneId,
} from "@rbr2/shared";
import type { HeatSystem } from "../core/heat";
import type { FixedLoopSystem } from "../core/fixed-loop";
import { copyVector, distanceBetween, moveToward, nearestWaypoint } from "./movement";
import {
  clampSuspicion,
  noiseSuspicionFor,
  resolveTuning,
  sightRadiusFor,
  suspicionRateFor,
  type AuthorityTuning,
} from "./tuning";

/**
 * Where the authority is in D-307's chain, including the two stages `AuthorityState` cannot
 * name. `catch` is momentary — the tick that catches Roger sets it, publishes
 * `authority.caught`, and falls straight into `busted`.
 */
export type AuthorityPhase = "active" | "catch" | "busted";

/** Everything a host can show about one authority: overlay, HUD, or a debug render label. */
export interface AuthorityStatus {
  readonly authorityId: CharacterId;
  /** The character id, ready to print. 07:394 wants authority states on the overlay; a label is what makes them attributable to someone. */
  readonly debugLabel: string;
  readonly state: AuthorityState;
  readonly phase: AuthorityPhase;
  readonly position: Readonly<Vector3>;
  /** Attention accumulator in [0, 1] — the field `authority.suspicious` publishes. */
  readonly suspicion01: number;
  /** Route index being walked (patrol/return) — enough to tell "on route" from "off route". */
  readonly waypointIndex: number;
  /** Simulated seconds of BUSTED left; 0 outside the sequence. */
  readonly bustedSecondsLeft: number;
  /** The entity this authority guards against, as configured. */
  readonly targetId: EntityId;
  /** Whether the target is inside the (heat-scaled) sight radius right now. */
  readonly targetInSight: boolean;
  readonly lastSeenPosition: Readonly<Vector3> | null;
  /** Why `authority.lost` last fired, for the overlay's "why did it give up" glance. */
  readonly lastLostReason: string | null;
}

export interface AuthorityStateMachineOptions {
  /** Which authority this machine is. Owned by the caller — see Notes 7. */
  readonly authorityId: CharacterId;
  /** The entity to notice, chase and catch (Roger in play). */
  readonly targetId: EntityId;
  /** Reported as `busted.finished.respawnZoneId`; 03:44's nearest-punishment-hallway is a later packet (Notes 5). */
  readonly homeZoneId: ZoneId;
  /** Patrol loop, at least one waypoint, cycled in order. */
  readonly patrolRoute: readonly Vector3[];
  readonly bus?: EventBus;
  /** Read for perception and cleared on catch (D-312 / 03:176). Optional: headless worlds have none. */
  readonly heat?: HeatSystem;
  readonly tuning?: Partial<AuthorityTuning>;
  /** Route index to start on. Default 0. */
  readonly startWaypoint?: number;
  /** Where to start. Default: on `patrolRoute[startWaypoint]`. */
  readonly startPosition?: Vector3;
}

export interface AuthorityStateMachine extends FixedLoopSystem {
  /** `authority:<id>` — what `fixed-loop` prints when a tick throws. */
  readonly name: string;
  readonly authorityId: CharacterId;
  readonly state: AuthorityState;
  readonly phase: AuthorityPhase;
  readonly position: Readonly<Vector3>;
  readonly suspicion01: number;
  readonly bustedSecondsLeft: number;
  status(): AuthorityStatus;
  /**
   * D-315: BUSTED "can be skipped immediately". Ends the sequence now, publishes
   * `busted.finished` and starts `return`. A no-op outside the sequence, so a UI can wire the
   * skip key from frame one without tracking whether it is valid.
   */
  skipBusted(): void;
  /** Detach from the bus. Idempotent; `tick` goes inert. The composition root owns this call. */
  dispose(): void;
  /** Advance by the **fixed** step in seconds (D-708). Anything not a positive finite number is ignored. */
  tick(deltaSeconds: number): void;
}

const isFiniteVector3 = (v: Vector3 | undefined): v is Vector3 =>
  v !== undefined && Number.isFinite(v.x) && Number.isFinite(v.y) && Number.isFinite(v.z);

class Authority implements AuthorityStateMachine {
  readonly name: string;
  readonly authorityId: CharacterId;
  private readonly targetId: EntityId;
  private readonly homeZoneId: ZoneId;
  private readonly bus?: EventBus;
  private readonly heat?: HeatSystem;
  private readonly tuning: Readonly<AuthorityTuning>;
  private readonly route: readonly Vector3[];

  private waypoint: number;
  private location: Vector3;
  /** Where a noise (or a last sighting) sent the authority; null once satisfied. */
  private investigatePoint: Vector3 | null = null;
  /** The target's most recent *seen* position, which is what a chase walks to. */
  private lastSeen: Vector3 | null = null;
  /** The target's latest reported position, seen or not, straight off `player.moved`. */
  private latestReport: Vector3 | null = null;
  private suspicion = 0;
  private current: AuthorityState = "patrol";
  private currentPhase: AuthorityPhase = "active";
  private outOfSightSeconds = 0;
  private bustedRemaining = 0;
  /** The fixed step this system was last ticked with, in seconds (D-708). */
  private step = 0;
  private lastLostReason: string | null = null;
  private unsubscribes: Unsubscribe[] = [];
  private detached = false;

  constructor(options: AuthorityStateMachineOptions, tuning: Readonly<AuthorityTuning>) {
    this.authorityId = options.authorityId;
    this.name = `authority:${options.authorityId}`;
    this.targetId = options.targetId;
    this.homeZoneId = options.homeZoneId;
    this.bus = options.bus;
    this.heat = options.heat;
    this.tuning = tuning;
    this.route = options.patrolRoute.map(copyVector);
    this.waypoint = options.startWaypoint ?? 0;
    const start = options.startPosition ?? options.patrolRoute[this.waypoint];
    this.location = copyVector(start ?? { x: 0, y: 0, z: 0 });

    if (this.bus) {
      this.unsubscribes.push(this.bus.on("player.moved", this.onPlayerMoved));
      this.unsubscribes.push(this.bus.on("prank.effect", this.onPrankEffect));
    }
  }

  get state(): AuthorityState {
    return this.current;
  }

  get phase(): AuthorityPhase {
    return this.currentPhase;
  }

  get position(): Readonly<Vector3> {
    return this.location;
  }

  get suspicion01(): number {
    return this.suspicion;
  }

  get bustedSecondsLeft(): number {
    return this.bustedRemaining;
  }

  status(): AuthorityStatus {
    return {
      authorityId: this.authorityId,
      debugLabel: this.authorityId,
      state: this.current,
      phase: this.currentPhase,
      position: copyVector(this.location),
      suspicion01: this.suspicion,
      waypointIndex: this.waypoint,
      bustedSecondsLeft: this.bustedRemaining,
      targetId: this.targetId,
      targetInSight: this.inSight(),
      lastSeenPosition: this.lastSeen === null ? null : copyVector(this.lastSeen),
      lastLostReason: this.lastLostReason,
    };
  }

  skipBusted(): void {
    if (this.currentPhase !== "busted") return;
    this.finishBusted();
  }

  dispose(): void {
    if (this.detached) return;
    this.detached = true;
    for (const unsubscribe of this.unsubscribes) unsubscribe();
    this.unsubscribes = [];
  }

  tick(deltaSeconds: number): void {
    if (this.detached) return;
    if (!Number.isFinite(deltaSeconds) || deltaSeconds <= 0) return;
    this.step = deltaSeconds;

    // The sequence owns the authority: perception, suspicion and movement all stand down
    // while it is escorting Roger (03:149-155), and `skipBusted` stays reachable.
    if (this.currentPhase === "busted") {
      this.bustedRemaining -= deltaSeconds;
      if (this.bustedRemaining <= 0) this.finishBusted();
      return;
    }

    const heat = this.heat?.level ?? 0;
    if (this.inSight(heat)) {
      if (this.latestReport !== null) this.lastSeen = copyVector(this.latestReport);
      this.outOfSightSeconds = 0;
      this.suspicion = clampSuspicion(
        this.suspicion + suspicionRateFor(heat, this.tuning) * deltaSeconds,
      );
    } else {
      this.outOfSightSeconds += deltaSeconds;
      // 03:115's open question, answered yes: attention fades with nothing to see.
      this.suspicion = clampSuspicion(
        this.suspicion - this.tuning.suspicionDecayPerSecond * deltaSeconds,
      );
    }

    switch (this.current) {
      case "patrol":
        this.tickPatrol();
        break;
      case "suspicious":
        this.tickSuspicious();
        break;
      case "chase":
        this.tickChase();
        break;
      case "return":
        this.tickReturn();
        break;
    }
  }

  /** The sight test at a heat level, shared by the tick, `status()` and the prank handler. */
  private inSight(heat: number = this.heat?.level ?? 0): boolean {
    if (this.latestReport === null) return false;
    return distanceBetween(this.location, this.latestReport) <= sightRadiusFor(heat, this.tuning);
  }

  private onPlayerMoved = ({ entityId, transform }: GameEventPayload<"player.moved">): void => {
    if (this.detached || entityId !== this.targetId) return;
    if (!isFiniteVector3(transform.position)) return;
    this.latestReport = copyVector(transform.position);
  };

  private onPrankEffect = ({ position, noisePriority }: GameEventPayload<"prank.effect">): void => {
    if (this.detached || this.currentPhase !== "active") return;
    if (!isFiniteVector3(position)) return;
    const distance = distanceBetween(this.location, position);
    if (distance <= sightRadiusFor(this.heat?.level ?? 0, this.tuning)) {
      // Seen happening: the only route to attribution (D-304/D-305), and 03:310's "sees Roger
      // pranking". `suspicionWitnessBonus` clears the threshold with margin, so one look is
      // enough on the next tick and a bystander's noise, on its own, is not.
      this.suspicion = clampSuspicion(this.suspicion + this.tuning.suspicionWitnessBonus);
      if (this.investigatePoint === null) this.investigatePoint = copyVector(position);
      return;
    }
    if (distance <= this.tuning.noiseRadiusMps) {
      // Heard only, so it buys a place to look and never a target (D-304/D-305/D-306).
      this.suspicion = clampSuspicion(
        this.suspicion + noiseSuspicionFor(noisePriority, this.tuning),
      );
      this.investigatePoint = copyVector(position);
    }
  };

  /** Walk the loop and watch. Suspicion accrues in `tick`; this only judges it. */
  private tickPatrol(): void {
    if (this.suspicion >= this.tuning.suspicionThreshold) {
      if (this.investigatePoint === null) {
        this.investigatePoint = copyVector(this.lastSeen ?? this.latestReport ?? this.location);
      }
      this.setState("suspicious");
      this.publish("authority.suspicious", {
        authorityId: this.authorityId,
        position: copyVector(this.location),
        suspicion01: this.suspicion,
      });
      return;
    }
    this.walkTo(this.route[this.waypoint] ?? this.location, this.tuning.patrolSpeedMps);
    this.advanceWaypoint(1);
  }

  /** Walk to whatever got its attention; escalate on eye contact, cool off to patrol. */
  private tickSuspicious(): void {
    if (this.inSight()) {
      this.outOfSightSeconds = 0;
      this.setState("chase");
      this.publish("authority.chase", {
        authorityId: this.authorityId,
        position: copyVector(this.location),
        targetId: this.targetId,
      });
      return;
    }
    const destination = this.investigatePoint ?? this.lastSeen;
    if (this.suspicion <= 0 || destination === null) {
      // It looked, saw nothing, and lost interest — 03:115's decay question, answered yes.
      this.lostInterest(destination === null ? "nothing left to investigate" : "suspicion cooled off while investigating");
      this.setState("patrol");
      return;
    }
    this.walkTo(destination, this.tuning.investigateSpeedMps);
    if (distanceBetween(this.location, destination) <= this.tuning.waypointToleranceMps) {
      // Standing at the noise with nothing in sight: suspicion now only drains.
      this.investigatePoint = null;
    }
  }

  /** Close the distance, catch inside the radius, or give up and go back. */
  private tickChase(): void {
    // It runs at the last place it actually saw Roger, not at his live coordinates: once he is
    // out of sight the authority has nothing legitimate to steer by, and pointing it at
    // `latestReport` would let a stale `player.moved` guide it through the building.
    const destination = this.lastSeen ?? this.latestReport;
    if (destination !== null) this.walkTo(destination, this.tuning.chaseSpeedMps);
    const visible = this.inSight() ? this.latestReport : null;
    if (visible !== null && distanceBetween(this.location, visible) <= this.tuning.catchRadiusMps) {
      this.catchTarget();
      return;
    }
    if (this.outOfSightSeconds >= this.tuning.loseInterestSeconds) {
      // D-308's "break line of sight" escape, measured as time out of sight. Zone changes and
      // hiding are not modelled — Notes 6 and 9.
      this.lostInterest(`no sight of ${this.targetId} for ${this.tuning.loseInterestSeconds}s`);
      this.beginReturn();
    }
  }

  /** Walk back onto the route, then resume the loop from where it rejoined. */
  private tickReturn(): void {
    const anchor = this.route[this.waypoint];
    if (anchor === undefined) {
      this.setState("patrol");
      return;
    }
    this.walkTo(anchor, this.tuning.investigateSpeedMps);
    if (distanceBetween(this.location, anchor) > this.tuning.waypointToleranceMps) return;
    this.setState("patrol");
  }

  /**
   * D-307's `catch`, which `AuthorityState` has no name for: the state stays `chase`, the
   * phase carries the stage, so no consumer is handed a value its type forbids (Notes 1).
   */
  private catchTarget(): void {
    this.currentPhase = "catch";
    this.publish("authority.caught", {
      authorityId: this.authorityId,
      targetId: this.targetId,
      position: copyVector(this.location),
    });
    this.bustedRemaining = this.tuning.bustedSequenceSeconds;
    this.publish("busted.started", {
      reason: `caught by ${this.authorityId}`,
      durationMs: Math.round(this.tuning.bustedSequenceSeconds * 1000),
    });
    // D-312 / 03:176: getting caught wipes heat, so the next stretch starts calm.
    this.heat?.clearHeat(`caught by ${this.authorityId}`);
    this.currentPhase = "busted";
  }

  /** The end of the sequence, whether it ran its 30 seconds or was skipped (D-315). */
  private finishBusted(): void {
    this.bustedRemaining = 0;
    this.currentPhase = "active";
    this.publish("busted.finished", {
      respawnZoneId: this.homeZoneId,
      heatCleared: true,
    });
    // A clean slate: being escorted away is not a reason to keep chasing the same player
    // through a second stretch, and `return` must not re-escalate on the way back.
    this.suspicion = 0;
    this.investigatePoint = null;
    this.lastSeen = null;
    // The target keeps its identity — Roger is still the person it is looking for — but the
    // memory of where he was belongs to the stretch that just ended.
    this.latestReport = null;
    this.outOfSightSeconds = 0;
    this.beginReturn();
  }

  /** Rejoin the route at the nearest waypoint rather than rewinding to index 0 (D-307). */
  private beginReturn(): void {
    const nearest = nearestWaypoint(this.route, this.location);
    this.waypoint = nearest < 0 ? 0 : nearest;
    this.setState("return");
  }

  private lostInterest(reason: string): void {
    this.lastLostReason = reason;
    this.investigatePoint = null;
    this.suspicion = 0;
    this.outOfSightSeconds = 0;
    this.publish("authority.lost", {
      authorityId: this.authorityId,
      position: copyVector(this.location),
      reason,
    });
  }

  /** Publish the transition, and only ever inside the four values `AuthorityState` allows. */
  private setState(next: AuthorityState): void {
    if (this.current === next) return;
    const previous = this.current;
    this.current = next;
    this.publish("authority.stateChanged", {
      authorityId: this.authorityId,
      from: previous,
      to: next,
    });
  }

  /** Move at most `speed * step`, the step being the fixed tick this system was called with. */
  private walkTo(destination: Vector3, speed: number): void {
    if (!isFiniteVector3(destination)) return;
    this.location = moveToward(this.location, destination, speed * this.step);
  }

  /** Cycle forward through the route loop once the current waypoint is reached. */
  private advanceWaypoint(step: number): void {
    if (this.route.length === 0) return;
    const anchor = this.route[this.waypoint];
    if (anchor === undefined) return;
    if (distanceBetween(this.location, anchor) > this.tuning.waypointToleranceMps) return;
    this.waypoint = (this.waypoint + step + this.route.length) % this.route.length;
  }

  private publish<K extends GameEventName>(name: K, payload: GameEventPayload<K>): void {
    this.bus?.emit(name, payload);
  }
}

/**
 * Build one authority. Validation is upfront rather than per-tick: an empty route or a
 * start index off the end of it would otherwise surface as an authority that never moves.
 */
export function createAuthorityStateMachine(
  options: AuthorityStateMachineOptions,
): AuthorityStateMachine {
  if (!Array.isArray(options.patrolRoute) || options.patrolRoute.length === 0) {
    throw new RangeError(
      `[rbr2] authority "${options.authorityId}" needs a patrol route with at least one waypoint`,
    );
  }
  const start = options.startWaypoint ?? 0;
  if (!Number.isInteger(start) || start < 0 || start >= options.patrolRoute.length) {
    throw new RangeError(
      `[rbr2] authority "${options.authorityId}" startWaypoint ${String(options.startWaypoint)} is outside a route of ${options.patrolRoute.length}`,
    );
  }
  return new Authority(options, resolveTuning(options.tuning));
}
