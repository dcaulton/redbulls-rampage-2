import type { QualityTier } from "@rbr2/shared";

/**
 * Boot-time quality-tier selection (RNDR-001b).
 *
 * `QualityTierPreset` is computed by the Renderer *from* a tier (07 "Renderer
 * abstraction" — `setQualityTier`), so choosing the tier is `apps/web`'s job, and the
 * rule for choosing it is "respect what the player asked for". `SaveSettings.qualityTier`
 * already exists in the save contract (`packages/shared/src/save.ts`), so a preference
 * chosen once should survive a reload — which is what makes this a three-way decision
 * rather than one URL parameter:
 *
 *   1. `?quality=high|medium|low` — this boot only, and it wins. A dev flag that a stale
 *      save could override is a flag that cannot be trusted.
 *   2. `SaveEnvelope.settings.qualityTier` — remembered preference, unless it says
 *      `"auto"`, which means "decide from the hardware".
 *   3. What `detectRenderer` measured (`recommendedQualityTier`).
 *
 * `?quality=auto` sits between 1 and 2: it does not pick a tier, it releases the saved
 * one. `main.ts` persists a concrete `?quality=` through `save.updateSettings`, so a tier
 * tried once with a flag becomes the preference until the player changes it again — the
 * dev page is the only settings UI until UI-001, and a flag with no way to make it stick
 * means every reload loses the tier being tested.
 */

/** What a save may remember: a tier, or `"auto"` = decide from the hardware. */
export type QualityPreference = QualityTier | "auto";

export type QualitySource = "url" | "save" | "detected";

export interface QualityInputs {
  /** `?quality=high|medium|low`. Wins over everything else. */
  readonly urlTier?: QualityTier;
  /** `?quality=auto`: ignore the remembered preference for this boot. */
  readonly urlAuto?: boolean;
  /** `SaveEnvelope.settings.qualityTier`, when the player (or an earlier flag) set one. */
  readonly savedTier?: QualityPreference;
  /** `detectRenderer`'s `recommendedQualityTier`. */
  readonly detected: QualityTier;
}

export interface QualityDecision {
  readonly qualityTier: QualityTier;
  /** Which input decided, because "why is this page low quality?" is a real question. */
  readonly source: QualitySource;
}

const SOURCE_LABEL: Record<QualitySource, string> = {
  url: "?quality=",
  save: "the saved setting",
  detected: "device detection",
};

export function resolveQualityTier(inputs: QualityInputs): QualityDecision {
  if (inputs.urlTier !== undefined) {
    return { qualityTier: inputs.urlTier, source: "url" };
  }
  if (!inputs.urlAuto && inputs.savedTier !== undefined && inputs.savedTier !== "auto") {
    return { qualityTier: inputs.savedTier, source: "save" };
  }
  return { qualityTier: inputs.detected, source: "detected" };
}

/**
 * The boot-log line for a decision. Names the overriding source whenever the tier differs
 * from what the hardware would have gotten, because "the device probe said high and I got
 * low" is otherwise invisible.
 */
export function describeQuality(decision: QualityDecision, detected: QualityTier): string {
  const differs = decision.source !== "detected" && decision.qualityTier !== detected;
  return (
    `quality ${decision.qualityTier} from ${SOURCE_LABEL[decision.source]}` +
    `${differs ? ` (device detection said ${detected})` : ""}`
  );
}
