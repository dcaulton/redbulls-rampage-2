/**
 * INT-001: the two numbers **D-741** fixes for "can Roger act on this thing right now?".
 *
 * `docs/ws4/00_decisions.md` D-741 is titled "Reach is a radius around the player and a facing test, **both
 * in `game-core`**", and its two thresholds are the whole rule:
 *
 *  - (b) "the **horizontal** distance from the player capsule to the prop's placement is within **1.8 m**", and
 *  - (c) "the player's facing dot the direction to the prop is **≥ 0.35**".
 *
 * They live here rather than beside the maths in `targeting.ts` for the reason the decision gives: they are
 * tuning, not the rule. `targeting.ts` states which point is measured from and which cosine is taken; this
 * file states where the dial is set. A reviewer who wants 2.2 m changes one line here and nothing else, and
 * the planned `interact:` overlay segment will read the same constants back, so the number printed beside a
 * distance is always the number that was applied.
 *
 * Both are single global values, not per-prop ones. No shipped prop record carries a reach or a facing
 * threshold of its own (`packages/content/schemas/prop.schema.json` authors `interactable`, `requiredVerb`
 * and `hooks`, and nothing else in this vocabulary), so a per-candidate override would be a field no content
 * can fill — which is why `targeting.ts` applies these two and leaves the authored-override seam alone.
 *
 * D-741 also fixes the cost of answering: "No raycast, no physics overlap query, no per-frame allocation."
 * Two comparisons over a handful of candidates is the intended shape of this code, and both constants exist
 * to keep that shape from being replaced by a spatial query that would read as more correct.
 */

/**
 * D-741(b): how far the player may be from a prop's placement, in metres, measured on the **horizontal**
 * plane — `x`/`z` only. Wall-mounted things sit above the capsule (`prop.fire_alarm.basic` is anchored at
 * eye height), so a 3D distance would refuse a player standing directly under the alarm they are facing.
 */
export const INTERACT_REACH_M = 1.8;

/**
 * D-741(c): the minimum cosine between the player's facing and the direction from player to prop.
 *
 * `0.35` is a ~69° half-angle: the prop has to be broadly in front, not merely on the front hemisphere. It is
 * a cosine rather than an angle so `targeting.ts` can dot two vectors and compare, with no trig in the tick.
 */
export const INTERACT_FACING_MIN_DOT = 0.35;
