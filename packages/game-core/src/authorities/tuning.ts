/**
 * Authority tuning table (CORE-002).
 *
 * D-307 fixes the *states* — patrol → suspicious → chase → catch → BUSTED → return — and
 * says nothing about when one hands over to the next. 03_CORE_LOOP.md:112-118 is explicit
 * about the gap: "Transition conditions and timers per state", "Can suspicion decay back to
 * patrol if Roger is unreachable?", "Can chase end in escape and return to patrol?",
 * "TODO: escape timer values". So every number in `DEFAULT_AUTHORITY_TUNING` is a **stub
 * placeholder with a provenance comment**, and each authority can override the lot at
 * construction. A later balance packet edits this table; it does not hunt for literals.
 *
 * The numbers that *are* canon get named for it: `BUSTED_SEQUENCE_SECONDS` (03:151 "Length
 * target: 30 seconds") and the 0-3 heat band the perception scalers read (D-302).
 *
 * `resolveTuning` validates rather than trusts: a negative `loseInterestSeconds` would end
 * every chase instantly and a `suspicionThreshold` above 1 would make an authority
 * permanently calm, and both are one typo away.
 */

import type { HeatLevel } from "@rbr2/shared";

/**
 * The BUSTED sequence length. 03:151 states 30 seconds for the sequence this stub stands in
 * for; D-315's immediate skip is `AuthorityStateMachine.skipBusted`, not a shorter number.
 */
export const BUSTED_SEQUENCE_SECONDS = 30;

export interface AuthorityTuning {
  /** Walking pace along the patrol route. Stub value — no canon speed exists yet. */
  readonly patrolSpeedMps: number;
  /** Pace while investigating a noise or a last-seen spot: purposeful, not sprinting. */
  readonly investigateSpeedMps: number;
  /** Pace while chasing (D-307's `chase`). Must beat Roger's run speed to ever catch him; that balance is CHAR-001/GRND's. */
  readonly chaseSpeedMps: number;
  /** How close counts as having reached a waypoint. Guards the `return` → `patrol` handback. */
  readonly waypointToleranceMps: number;
  /** Base sight radius. Occlusion does not exist yet (Notes 9), so sight is a radius. */
  readonly sightRadiusMps: number;
  /** Fractional sight bonus per heat level — 03:70's "heat modulates authority behavior". */
  readonly sightHeatBonusPerLevel: number;
  /**
   * The horizontal field of view an authority actually sees through, in **degrees** — AUTH-003's one cone number.
   *
   * `docs/ws5/01_sequence.md:197` asks for exactly one number here, and this is it: `70°` in
   * {@link DEFAULT_AUTHORITY_TUNING}, turned into a half-angle by {@link sightConeHalfAngleRadians} and read by nothing
   * else. `sightRadiusMps` above bounds *how far*; this bounds *which direction*.
   *
   * Degrees, because every angle a human reads in this project is degrees — `yawDegrees` in content records, the
   * `cone: 70°` on the overlay — and radians here would have the panel convert a number nobody authored.
   */
  readonly fovDegrees: number;
  /** A `prank.effect` inside this radius is heard; outside it, nothing is (D-306). */
  readonly noiseRadiusMps: number;
  /** `suspicion01` at which patrol becomes suspicious. In (0, 1]. */
  readonly suspicionThreshold: number;
  /** Suspicion per second of having the target in sight. */
  readonly suspicionSightGainPerSecond: number;
  /** Fractional suspicion-gain bonus per heat level (03:70). */
  readonly suspicionHeatBonusPerLevel: number;
  /** Suspicion for *seeing* a prank go off — 03:310's "sees Roger pranking". Sized so one witnessed prank crosses the threshold. */
  readonly suspicionWitnessBonus: number;
  /** Suspicion for hearing any noise event, before priority (D-306). */
  readonly suspicionNoiseBase: number;
  /** Extra suspicion per unit of `prank.effect.noisePriority`. PRNK packets own that scale. */
  readonly suspicionNoisePerPriority: number;
  /** Suspicion shed per second with nothing in sight — the answer to "can suspicion decay". */
  readonly suspicionDecayPerSecond: number;
  /** Seconds without sight before a chase gives up (03:141 "lose track if... sightline is broken for long enough"). */
  readonly loseInterestSeconds: number;
  /** Distance at which the authority has Roger — D-307's `catch`. */
  readonly catchRadiusMps: number;
  /** D-311 / 03:151: how long the BUSTED stub runs when it is not skipped. */
  readonly bustedSequenceSeconds: number;
}

export const DEFAULT_AUTHORITY_TUNING: Readonly<AuthorityTuning> = Object.freeze({
  patrolSpeedMps: 1.2,
  investigateSpeedMps: 1.6,
  chaseSpeedMps: 2.6,
  waypointToleranceMps: 0.5,
  sightRadiusMps: 12,
  sightHeatBonusPerLevel: 0.25,
  // AUTH-003: a hallway monitor that can see 12 m in a 70° arc, not 12 m in every direction. Not derived from a real
  // human binocular field (200°+); it is the game-facing cone the sequence asks for — narrow enough that backing off a
  // monitor's shoulder is a way to break sight, wide enough that walking at one is not.
  fovDegrees: 70,
  noiseRadiusMps: 18,
  suspicionThreshold: 0.6,
  suspicionSightGainPerSecond: 0.5,
  suspicionHeatBonusPerLevel: 0.25,
  // Deliberately clear of the threshold with margin, not equal to it: a tick of decay runs
  // before the threshold is judged, so a bonus that only just reached 0.6 could be nudged
  // under it by the very tick that was supposed to escalate.
  suspicionWitnessBonus: 0.75,
  suspicionNoiseBase: 0.2,
  suspicionNoisePerPriority: 0.05,
  suspicionDecayPerSecond: 0.2,
  loseInterestSeconds: 6,
  catchRadiusMps: 1.5,
  bustedSequenceSeconds: BUSTED_SEQUENCE_SECONDS,
});

type TuningKey = keyof AuthorityTuning;

const TUNING_KEYS = Object.keys(DEFAULT_AUTHORITY_TUNING) as TuningKey[];

/** Radii, speeds and timers: zero means "can never happen", which is a bug, not a setting. */
const MUST_BE_POSITIVE: readonly TuningKey[] = [
  "patrolSpeedMps",
  "investigateSpeedMps",
  "chaseSpeedMps",
  "waypointToleranceMps",
  "sightRadiusMps",
  // A zero field of view means an authority can never see anything, which is the same class of bug as a zero sight
  // radius: a mechanic switched off by a typo. Full circle is legal (see AT_MOST_360) and means "radius-only".
  "fovDegrees",
  "noiseRadiusMps",
  "suspicionThreshold",
  "loseInterestSeconds",
  "catchRadiusMps",
  "bustedSequenceSeconds",
];

/** Rates and bonuses: zero disables the mechanic on purpose, negative reverses it by accident. */
const MAY_BE_ZERO: readonly TuningKey[] = [
  "sightHeatBonusPerLevel",
  "suspicionSightGainPerSecond",
  "suspicionHeatBonusPerLevel",
  "suspicionWitnessBonus",
  "suspicionNoiseBase",
  "suspicionNoisePerPriority",
  "suspicionDecayPerSecond",
];

/** `suspicionThreshold` is the one key with an upper bound: `suspicion01` tops out at 1. */
const AT_MOST_ONE: readonly TuningKey[] = ["suspicionThreshold"];

/**
 * `fovDegrees`'s ceiling (AUTH-003): a cone cannot be wider than a full turn.
 *
 * 360° is *accepted* rather than clamped because it is the honest way to ask for the old behaviour — a 360° cone is
 * every direction, so the cone test degenerates to {@link sightRadiusFor} and the authority sees exactly as far, and
 * in everything, as it did before the cone existed. Above a turn the number stops describing an arc: 400° and 360°
 * would select the same set of directions, which is a typo (a stray `0`, degrees handed in where radians were meant)
 * pretending to be a setting.
 */
const AT_MOST_360: readonly TuningKey[] = ["fovDegrees"];

/** Suspicion is a 0..1 accumulator; this is the clamp every mutation of it passes through. */
export const clampSuspicion = (value: number): number => {
  // `NaN` means nothing ever fed the accumulator, so it reads as no attention. An infinite
  // value can only come from arithmetic that overflowed, and the safe reading of that is "as
  // interested as it gets", not "calm" — clamping it to 0 would let a bug cool an authority.
  if (Number.isNaN(value)) return 0;
  if (value <= 0) return 0;
  if (value >= 1) return 1;
  return value;
};

/** Anything that is not a usable heat level reads as calm, not as a very large number. */
const heatBand = (heat: HeatLevel | number): number =>
  Number.isFinite(heat) ? Math.min(3, Math.max(0, heat)) : 0;

/**
 * Sight radius at a heat level (D-302, 03:70: heat "modulates authority behavior and
 * response intensity"). With the default bonus, level 3 sees 1.75x as far as level 0 — the
 * reason a Wanted Roger cannot outwalk a hallway monitor the way a calm one can.
 */
export function sightRadiusFor(
  heat: HeatLevel | number = 0,
  tuning: Readonly<AuthorityTuning> = DEFAULT_AUTHORITY_TUNING,
): number {
  return tuning.sightRadiusMps * (1 + tuning.sightHeatBonusPerLevel * heatBand(heat));
}

/**
 * Half of an authority's field of view, in **radians** — the one port {@link AuthorityTuning.fovDegrees} is read
 * through, and AUTH-003's answer to "the cone is one number and is never re-derived elsewhere".
 *
 * A half-angle rather than the full angle because that is the shape the test wants: a target is in the cone when the
 * horizontal angle between the facing and the offset to the target is at most half the field. Halving here means the
 * division happens once per call site rather than once per comparison.
 *
 * The degrees→radians conversion is the only arithmetic here. A non-finite or out-of-range value cannot reach this
 * function through {@link resolveTuning} — {@link AT_MOST_360} and {@link MUST_BE_POSITIVE} refuse it — but a caller can
 * hand a bare object, so an unusable number answers as a full turn rather than throwing: a degenerate tuning must not
 * make an authority blind (nobody would see the bug) nor crash a tick (it is one authority's sight, not the world).
 */
export function sightConeHalfAngleRadians(
  tuning: Pick<AuthorityTuning, "fovDegrees"> = DEFAULT_AUTHORITY_TUNING,
): number {
  const degrees = tuning?.fovDegrees;
  if (!Number.isFinite(degrees) || (degrees as number) <= 0) return Math.PI;
  return (Math.min(360, degrees as number) * Math.PI) / 360;
}

/** Suspicion per simulated second of eye contact, at a heat level (03:70 again). */
export function suspicionRateFor(
  heat: HeatLevel | number = 0,
  tuning: Readonly<AuthorityTuning> = DEFAULT_AUTHORITY_TUNING,
): number {
  return tuning.suspicionSightGainPerSecond * (1 + tuning.suspicionHeatBonusPerLevel * heatBand(heat));
}

/**
 * Suspicion for one noise event, from its `noisePriority` (D-306's ordering: rockets and
 * fire alarms highest, crashes and farts next, band noise and the floor waxer lowest). The
 * machine consumes the number PRNK packets publish and authors no prank table; a missing or
 * nonsensical priority is the quietest sound in the building, not the loudest.
 */
export function noiseSuspicionFor(
  noisePriority: number,
  tuning: Readonly<AuthorityTuning> = DEFAULT_AUTHORITY_TUNING,
): number {
  const priority = Number.isFinite(noisePriority) ? Math.max(0, noisePriority) : 0;
  return clampSuspicion(tuning.suspicionNoiseBase + tuning.suspicionNoisePerPriority * priority);
}

/**
 * Merge overrides over the defaults and validate the result.
 *
 * Unknown keys are rejected rather than ignored: `{ suspisionThreshold: 0.2 }` — one missing
 * `s` — would otherwise look applied, and an authority that keeps behaving exactly as before
 * is the hardest bug to find in a tuning table.
 */
export function resolveTuning(overrides: Partial<AuthorityTuning> = {}): Readonly<AuthorityTuning> {
  const given = overrides as Record<string, unknown>;
  for (const key of Object.keys(given)) {
    if (!TUNING_KEYS.includes(key as TuningKey)) {
      throw new RangeError(
        `[rbr2] unknown authority tuning key "${key}"; known keys: ${TUNING_KEYS.join(", ")}`,
      );
    }
  }
  const merged: Record<string, unknown> = { ...DEFAULT_AUTHORITY_TUNING };
  for (const key of TUNING_KEYS) {
    const value = given[key];
    if (value !== undefined) merged[key] = value;
  }
  for (const key of TUNING_KEYS) {
    assertTuningValue(key, merged[key]);
  }
  return Object.freeze(merged as unknown as AuthorityTuning);
}

function assertTuningValue(key: TuningKey, raw: unknown): void {
  const value = typeof raw === "number" ? raw : Number.NaN;
  if (!Number.isFinite(value)) {
    throw new RangeError(
      `[rbr2] authority tuning "${key}" must be a finite number, got ${String(raw)}`,
    );
  }
  if (MUST_BE_POSITIVE.includes(key) && value <= 0) {
    throw new RangeError(`[rbr2] authority tuning "${key}" must be positive, got ${value}`);
  }
  if (MAY_BE_ZERO.includes(key) && value < 0) {
    throw new RangeError(`[rbr2] authority tuning "${key}" must not be negative, got ${value}`);
  }
  if (AT_MOST_ONE.includes(key) && value > 1) {
    throw new RangeError(`[rbr2] authority tuning "${key}" must not exceed 1, got ${value}`);
  }
  if (AT_MOST_360.includes(key) && value > 360) {
    throw new RangeError(`[rbr2] authority tuning "${key}" must not exceed 360, got ${value}`);
  }
  // A field added to the table without being classified would be the one field nobody
  // validates. That is loud here rather than a silent hole in every authority built later.
  if (!MUST_BE_POSITIVE.includes(key) && !MAY_BE_ZERO.includes(key)) {
    throw new RangeError(`[rbr2] authority tuning "${key}" is not classified as validatable`);
  }
}

