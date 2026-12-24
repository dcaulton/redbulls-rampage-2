/**
 * INT-001: the candidate scan behind the prompt — which prop the `interact` edge belongs to.
 *
 * Canon: **D-741** (`docs/ws4/00_decisions.md`), verbatim: "An interactable becomes the prompt target when
 * (a) its content record's prop is where the entity is, (b) the horizontal distance from the player capsule to
 * the prop's placement is within **1.8 m**, and (c) the player's facing dot the direction to the prop is
 * **≥ 0.35**. No raycast, no physics overlap query, no per-frame allocation." Plus **D-742**'s tie-break: "When
 * two interactables are in reach, the nearer wins, and an exact tie is broken by record id order so the answer
 * is deterministic." The two numbers are `tuning.ts`'s, not this file's; what is here is the shape of the two
 * comparisons and the tie-break, and nothing else.
 *
 * ## The veto is a filter, not a report
 *
 * D-741's three clauses state the conditions under which a prop *becomes the target*, so
 * {@link chooseInteractionTarget} filters by them and returns the nearest of what survives. Two consequences
 * worth writing down, because both were once the other way round in this file:
 *
 *  - a prop the player is not facing does not win and then get refused — a locker at the edge of vision does
 *    not stand between Roger and the alarm he is looking at; and
 *  - "nothing is the target" is a normal answer. The caller's debug question ("then why is nothing prompting?")
 *    is answered by {@link nearestInteractable}: the same scan without the filter, whose `inRange` /
 *    `notFacing` readings name the clause that failed.
 *
 * ## What this file refuses to know
 *
 * D-741 also narrows *which props are candidates at all*: "the handful of prop entities in the active zone
 * whose records are `interactable: true`, carry a `requiredVerb`, and whose `hooks.on_interact` names a prank
 * the executor has registered", and **D-745** repeats it ("The prompt offers an interaction only when
 * `executor.definition(...)` resolves the prop's `hooks.on_interact`"). Resolving a hook needs the registry,
 * which is `interaction-prompt-system.ts`'s port — so that filter runs there, upstream of a scan. A hook naming
 * `zone.enter('zone.classroom_104')` or `audio.broadcast_announcement` never reaches either function here, and
 * this file never parses one: {@link Interactable.hookRef} travels verbatim from the prop record and is unread
 * here, because a second place that guesses what a hook means is a second answer to D-745.
 *
 * Candidates arrive fully built from `apps/web`, which reads the placed prop entities and their content records;
 * game-core imports neither `@rbr2/content` nor the renderer (`eslint.config.js`).
 */

import type { Vector3 } from "@rbr2/shared";
import { INTERACT_FACING_MIN_DOT, INTERACT_REACH_M } from "./tuning.js";

/**
 * What kind of thing an interactable is, in the interaction system's own words.
 *
 * A local vocabulary, not the content record's `kind`: that field is the rendering/collider vocabulary (the
 * fire alarm and a water fountain are both `device`), and neither reading is "can the player act on this".
 * Today every shipped candidate is a `"prop"`; the other two members exist because the packet's `interact`-edge
 * contract talks about "the active target", and an NPC or a zone feature should not need the scan edited for.
 */
export type InteractableKind = "prop" | "npc" | "zone_feature";

/**
 * One thing in the world the `interact` action could be about — one placed prop entity, described by data the
 * composition root read off its content record.
 *
 * The two identity fields are **D-742**'s pair and are not interchangeable: `id` is the **placed entity id**
 * (`interaction.prompted`'s `targetId`) and `propId` is the **prop record id** (`contentId`, and the `propId`
 * `PrankExecutor.start` takes, D-743). The hallway pack has six `prop.locker.bank_*` records sharing one mesh,
 * so a candidate carrying only one of the two would either prompt an entity by its record's name or hand the
 * executor an entity id where it wants a record id.
 *
 * `displayName` and `requiredVerb` are the record's own fields, read verbatim: D-742's copy rule is
 * `` `${requiredVerb} — ${displayName}` `` and `packages/ui/src/hud-state.ts` renders the result verbatim, so
 * neither string has any other source.
 */
export interface Interactable {
  /** The placed entity's id — `interaction.prompted`'s `targetId`. Not a content id, and not a mesh name. */
  readonly id: string;
  readonly kind: InteractableKind;
  /** The prop's placement, world-space metres: the endpoint **D-741**(b) measures the reach to. */
  readonly position: Vector3;
  /** The record's `displayName` — the second half of **D-742**'s copy. */
  readonly displayName: string;
  /** The prop record's content id (`prop.fire_alarm.basic`) — **D-742**'s `contentId`, **D-743**'s `propId`. */
  readonly propId?: string;
  /** The record's `hooks.on_interact`, verbatim. Unread here — see the header for who parses it. */
  readonly hookRef?: string;
  /** The record's `requiredVerb` (`"E"` on every shipped prop) — the first half of **D-742**'s copy. */
  readonly requiredVerb?: string;
}

/** One candidate with **D-741**'s two readings applied, so no caller recomputes either. */
export interface InteractionTarget {
  readonly interactable: Interactable;
  /** **D-741**(b): horizontal metres from the player to the placement; `y` plays no part. */
  readonly distanceM: number;
  /** The reach `inRange` was measured against — {@link INTERACT_REACH_M} unless an option moved it. */
  readonly rangeM: number;
  /** `distanceM <= rangeM`. */
  readonly inRange: boolean;
  /**
   * **D-741**(c): the cosine between {@link TargetingOptions.facing} and the direction to the prop, or `null`
   * when the host passed no facing to measure against. Shown beside {@link notFacing} in the planned `interact:`
   * overlay segment, `0.21` against a floor of `0.35` is the difference between "the threshold is wrong"
   * and "the camera was somewhere else".
   */
  readonly facingDot: number | null;
  /** `facingDot < facingMinDot` — the clause that refused this candidate. Never set on a `null` basis. */
  readonly notFacing: boolean;
}

/** Options for one scan. Every field has the shipped default, so a bare call is **D-741** unmodified. */
export interface TargetingOptions {
  /** Reach limit; defaults to {@link INTERACT_REACH_M}. */
  readonly rangeM?: number;
  /** Facing cosine floor; defaults to {@link INTERACT_FACING_MIN_DOT}. */
  readonly facingMinDot?: number;
  /**
   * The player's facing: a unit vector on the horizontal plane, the basis **D-741**(c) dots against.
   *
   * In `apps/web` this is the character's facing, which follows the camera yaw (`apps/web/src/boot.ts` derives
   * its movement basis from that yaw) — the capsule and the eye are one player, and D-741(c) asks about "the
   * player's facing". Omit it and {@link InteractionTarget.notFacing} is never set: with no basis there is
   * nothing to be off-axis against, and refusing every candidate would read as a game that cannot be prompted
   * at all rather than as a headless harness that did not supply a camera.
   */
  readonly facing?: Vector3;
}

/**
 * The thing the `interact` edge belongs to this instant: the **nearest** candidate that passes both
 * **D-741**(b) and (c), with **D-742**'s deterministic tie-break. `null` when nothing passes — the common
 * case, not an error, and why the caller keeps a debug snapshot.
 *
 * Nearest of the survivors, with no second pass: reach is a radius around the player, so once a candidate is
 * in reach nothing farther could beat it, and everything still standing already passed both tests. One pass,
 * one distance and one dot per candidate, no allocation beyond the result returned — D-741's cost clause
 * ("No raycast, no physics overlap query, no per-frame allocation") is satisfied by there being nothing else
 * in the loop.
 */
export function chooseInteractionTarget(
  candidates: readonly Interactable[],
  playerPosition: Vector3,
  options: TargetingOptions = {},
): InteractionTarget | null {
  const rangeM = options.rangeM ?? INTERACT_REACH_M;
  const minDot = options.facingMinDot ?? INTERACT_FACING_MIN_DOT;
  let winner: InteractionTarget | null = null;
  for (const candidate of candidates) {
    const target = evaluate(candidate, playerPosition, rangeM, minDot, options.facing);
    if (!target.inRange || target.notFacing) continue;
    if (winner === null || winsOver(target, winner)) winner = target;
  }
  return winner;
}

/**
 * The same scan with **D-741**'s filter switched off: the nearest candidate of any kind, with its readings.
 *
 * This exists for one question, asked from the debug overlay and from a failing test: *why is nothing
 * prompting?* `chooseInteractionTarget` answering `null` is not an answer; `nearestInteractable` answering
 * `distanceM: 4.2, rangeM: 1.8` is. It is also what the planned `interact:` overlay segment will print, since
 * printing only a successful target would leave the interesting case blank.
 *
 * It does not filter, so a candidate it reports may be one the prompt system refused for another reason (an
 * unregistered hook, say) — which is why the system reports its eligible count alongside it.
 */
export function nearestInteractable(
  candidates: readonly Interactable[],
  playerPosition: Vector3,
  options: TargetingOptions = {},
): InteractionTarget | null {
  const rangeM = options.rangeM ?? INTERACT_REACH_M;
  const minDot = options.facingMinDot ?? INTERACT_FACING_MIN_DOT;
  let nearest: InteractionTarget | null = null;
  for (const candidate of candidates) {
    const target = evaluate(candidate, playerPosition, rangeM, minDot, options.facing);
    if (nearest === null || winsOver(target, nearest)) nearest = target;
  }
  return nearest;
}

/**
 * One candidate's readings against one threshold set — the only place the arithmetic lives, so the filtered
 * scan and the diagnostic scan cannot drift into measuring different things.
 */
function evaluate(
  candidate: Interactable,
  playerPosition: Vector3,
  rangeM: number,
  minDot: number,
  facing: Vector3 | undefined,
): InteractionTarget {
  const distanceM = horizontalDistance(playerPosition, candidate.position);
  const dot = facingCosine(facing, playerPosition, candidate.position);
  return {
    interactable: candidate,
    distanceM,
    rangeM,
    inRange: distanceM <= rangeM,
    facingDot: dot,
    // A missing basis is not a failure — see TargetingOptions.facing for why refusing everything would lie.
    notFacing: dot !== null && dot < minDot,
  };
}

/**
 * **D-741**(b)'s distance: `x`/`z` only.
 *
 * Vertical distance is excluded because the shipped interactables are wall- and eye-height-mounted —
 * `prop.fire_alarm.basic` sits well above the capsule — and a player standing directly beneath the alarm they
 * are looking at is, in the fiction, at the alarm. The same reasoning is why {@link Interactable.position} is
 * the prop's placement rather than a bounds centre: bounds carry the mount and the drop to the floor, so a
 * centre-based distance puts eye-height props out of reach of the player standing under them.
 */
function horizontalDistance(from: Vector3, to: Vector3): number {
  const dx = to.x - from.x;
  const dz = to.z - from.z;
  return Math.sqrt(dx * dx + dz * dz);
}

/**
 * **D-741**(c)'s cosine, or `null` when there is nothing to measure against.
 *
 * Deliberately unclamped: the only use is the comparison against {@link INTERACT_FACING_MIN_DOT}, and clamping
 * to `[-1, 1]` would cost two `Math` calls per candidate for a number nobody takes an arc-cosine of.
 */
function facingCosine(facing: Vector3 | undefined, from: Vector3, to: Vector3): number | null {
  if (facing === undefined) return null;
  const facingLength = Math.sqrt(facing.x * facing.x + facing.z * facing.z);
  if (facingLength === 0) return null; // a zero vector is "no basis", not "facing nowhere in particular"
  const dx = to.x - from.x;
  const dz = to.z - from.z;
  const planar = Math.sqrt(dx * dx + dz * dz);
  // Standing on the prop: the direction is undefined, and "the player is at it" is not the failure D-741(c) is.
  if (planar === 0) return 1;
  return (facing.x * dx + facing.z * dz) / (facingLength * planar);
}

/**
 * **D-742**'s ordering: nearer wins, and an exact tie is broken by **record id** order.
 *
 * The record id (`propId`), not the entity id, because D-742 says "record id" — and for the six
 * `prop.locker.bank_*` props that share one mesh, ordering by entity id would make the winner depend on the
 * order `apps/web` happened to iterate the placed entities in. Falls back to the entity id for a candidate with
 * no record, and only compares ids when the distances are exactly equal.
 */
function winsOver(candidate: InteractionTarget, current: InteractionTarget): boolean {
  if (candidate.distanceM !== current.distanceM) return candidate.distanceM < current.distanceM;
  return recordIdOf(candidate.interactable) < recordIdOf(current.interactable);
}

function recordIdOf(interactable: Interactable): string {
  return interactable.propId ?? interactable.id;
}
