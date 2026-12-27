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
  sightConeHalfAngleRadians,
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
  /** Whether the target is inside the (heat-scaled) sight radius right now — AUTH-002's test, unchanged. */
  readonly targetInSight: boolean;
  /** AUTH-003 — the direction this authority is facing, `atan2(x, z)`, or `null` when nothing has pointed it. */
  readonly facingRadians: number | null;
  /** AUTH-003 — bearing from the authority to the target, `atan2(x, z)`, or `null` with no target report. */
  readonly targetBearingRadians: number | null;
  /** AUTH-003 — how far the target sits off the facing, radians in `[0, π]`, or `null` when either is unknown. */
  readonly targetOffFacingRadians: number | null;
  /** AUTH-003 — `fovDegrees / 2` in radians: the half-angle this authority sees through. */
  readonly coneHalfAngleRadians: number;
  /** AUTH-003 — the same answer {@link AuthorityStateMachine.inSightCone} gives from the current state. */
  readonly targetInSightCone: boolean;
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
   * **AUTH-003** — which way this authority is facing, PLY-004's `atan2(x, z)`, or `null` when nothing has ever
   * pointed it. The machine turns itself as it walks; {@link AuthorityStateMachine.setFacing} is the other way in.
   */
  readonly facingRadians: number | null;
  /**
   * **AUTH-003** — point the authority: the facing input **CR-5-2** asked for, on the machine rather than on a new
   * interface.
   *
   * A host whose authority is walked elsewhere — `apps/web` walks the boot monitor with `PatrolRouteSystem`, not with
   * this machine's `walkTo` — hands in `PatrolRouteSnapshot.yawRadians` each fixed tick so the cone points the way the
   * body does. `null` says "nothing points me", which leaves {@link AuthorityStateMachine.inSightCone} with no
   * direction to answer from; a non-finite heading is ignored rather than trusted.
   */
  setFacing(yawRadians: number | null): void;
  /**
   * **AUTH-003** — the cone question: is `target` inside *this* authority's field of view right now?
   *
   * Apex at the authority's own position, half-angle `fovDegrees / 2`, and AUTH-002's heat-scaled radius underneath —
   * the cone sits **on top of** the radius test, so it only ever takes away what the radius allowed, never adds.
   *
   * **A question, not a new gate on the tick.** `tick`, `tickSuspicious`, `tickChase` and the prank handler keep
   * asking AUTH-002's radius question, because `docs/ws5/01_sequence.md:202` gates this packet on "the existing radius
   * test still reports the old answers for the suspicion tick". The cone is what a *consumer* asks — the overlay's
   * `cone:` readout, and `PRNK-003`'s "heat only rises where a monitor can actually see it" condition (order 8), which
   * is the reason `docs/ws5/01_sequence.md:199` calls this cone the smallest condition that can be false.
   *
   * With no facing on record the answer is `false`: an authority that has never turned has no direction to claim, and
   * `false` is the one answer that cannot report a mechanic working when it is not. A target standing exactly on the
   * apex has no bearing and is in every direction at once, so it answers `true`.
   */
  inSightCone(target: Vector3): boolean;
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

/**
 * The signed turn from `fromYaw` to `toYaw`, both `atan2(x, z)`, folded into `(-π, π]` — AUTH-003's one piece of
 * angle arithmetic, and the reason the cone test cannot wrap.
 *
 * `yawB` minus `yawA` is already the turn between two headings — the atan2 of a bearing and the atan2 of another differ
 * by the angle between them — but the raw difference of two `(-π, π]` values straddles the seam: facing `-3.0` and
 * looking at `+3.0` is a turn of 0.28 rad, not 6.0. `remainder` puts it back on the correct side, which is what keeps
 * a monitor standing behind Roger from reading the wall beside him as in-view.
 */
const signedTurnRadians = (fromYaw: number, toYaw: number): number => {
  const delta = toYaw - fromYaw;
  const twoPi = Math.PI * 2;
  const wrapped = delta - twoPi * Math.round(delta / twoPi);
  return wrapped;
};

/** The horizontal bearing from `from` to `to`, `atan2(x, z)` — the same convention as a heading. */
const bearingRadians = (from: Vector3, to: Vector3): number => Math.atan2(to.x - from.x, to.z - from.z);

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
  /**
   * **AUTH-003** — which way this authority faces, `atan2(x, z)`, or `null` while nothing has pointed it: no walk has
   * happened and no host has called {@link setFacing}. `null` is deliberately not `0`, because `0` is a real heading
   * (`+z`) and an unturned monitor is not pointing at `+z`.
   */
  private facing: number | null = null;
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
      // AUTH-003: the numbers behind the yes/no, so the panel can show *why* a monitor says it has not seen Roger
      // rather than only that it has not. `targetBearingRadians` / `targetOffFacingRadians` are `null` rather than a
      // made-up angle when there is no target or no facing to measure from.
      facingRadians: this.facing,
      targetBearingRadians:
        this.latestReport === null || !isFiniteVector3(this.location)
          ? null
          : bearingRadians(this.location, this.latestReport),
      targetOffFacingRadians:
        this.facing === null || this.latestReport === null || !isFiniteVector3(this.location)
          ? null
          : Math.abs(signedTurnRadians(this.facing, bearingRadians(this.location, this.latestReport))),
      coneHalfAngleRadians: sightConeHalfAngleRadians(this.tuning),
      targetInSightCone: this.latestReport !== null && this.inSightCone(this.latestReport),
      lastSeenPosition: this.lastSeen === null ? null : copyVector(this.lastSeen),
      lastLostReason: this.lastLostReason,
    };
  }

  get facingRadians(): number | null {
    return this.facing;
  }

  setFacing(yawRadians: number | null): void {
    // `null` is the host saying "nothing points me", which is a state worth recording rather than the last heading
    // kept by accident. Anything else has to be a usable angle before it is allowed to steer the cone — a NaN
    // handed in from a snapshot whose route produced nothing would otherwise turn an authority blind in a direction
    // nobody authored, and read as good play.
    if (yawRadians === null) {
      this.facing = null;
      return;
    }
    if (!Number.isFinite(yawRadians)) return;
    this.facing = yawRadians;
  }

  inSightCone(target: Vector3): boolean {
    if (this.facing === null) return false;
    return this.seenThroughCone(target, this.facing, this.heat?.level ?? 0);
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
    // AUTH-003 keeps the *perception* of the tick exactly as AUTH-002 wrote it: the radius decides whether
    // suspicion accrues, whether a `suspicious` authority makes eye contact, and whether a chase can land a
    // catch. The cone is a **query** (`inSightCone`), not a new gate on these three call sites —
    // `docs/ws5/01_sequence.md:202` requires "the existing radius test still reports the old answers for the
    // suspicion tick", and gating perception here is precisely what changes those answers. See the packet's
    // scope note for what the cone does drive.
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

  /** The sight test at a heat level, shared by `status()` and the prank handler. AUTH-002's, radius only. */
  private inSight(heat: number = this.heat?.level ?? 0): boolean {
    if (this.latestReport === null) return false;
    return distanceBetween(this.location, this.latestReport) <= sightRadiusFor(heat, this.tuning);
  }

  /**
   * **AUTH-003** — the cone, with AUTH-002's radius underneath it.
   *
   * Both halves are ground-plane measures: the radius term is `distanceBetween`, which includes `y`, because that is
   * the test this machine has always run and the cone packet is not a re-balance of it. The angle term ignores `y` —
   * an authority on the floor above still does not see through the ceiling, and Notes 9 has occlusion unbuilt for
   * both kinds, so a height-aware cone would be a third mechanic nobody asked for.
   */
  private seenThroughCone(target: Vector3, facing: number, heat: number): boolean {
    if (!this.facesTarget(target, facing)) return false;
    return distanceBetween(this.location, target) <= sightRadiusFor(heat, this.tuning);
  }

  /**
   * The angle half alone: is `target` within `fovDegrees / 2` of `facing`?
   *
   * Inclusive at the boundary — a target exactly on the edge of the arc is seen, the same reading as the `<=` on the
   * radius, so one convention governs both halves of the test. A target on the apex has no bearing at all and is in
   * every direction at once, so it answers `true` and lets the radius judge it; `atan2(0, 0)` would otherwise hand
   * this test a heading of `0` and put a monitor's cone wherever `+z` happens to be.
   */
  private facesTarget(target: Vector3, facing: number): boolean {
    if (!isFiniteVector3(target) || !Number.isFinite(facing)) return false;
    if (target.x === this.location.x && target.z === this.location.z) return true;
    const off = signedTurnRadians(facing, bearingRadians(this.location, target));
    return Math.abs(off) <= sightConeHalfAngleRadians(this.tuning);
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
    const next = moveToward(this.location, destination, speed * this.step);
    // AUTH-003: walking is turning — a monitor faces where it is walking, in the same `atan2(x, z)` the route system's
    // `yawRadians` and PLY-004's yaw use, so a facing is comparable whichever system produced it. A step with no
    // length — arrived at the destination, or a tick that moved nothing — keeps the heading it last had, which is
    // where it was already looking. Standing still is not the same as spinning to `+z`.
    const dx = next.x - this.location.x;
    const dz = next.z - this.location.z;
    if (dx !== 0 || dz !== 0) this.facing = Math.atan2(dx, dz);
    this.location = next;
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
