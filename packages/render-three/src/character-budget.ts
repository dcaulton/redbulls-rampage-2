/**
 * Character tier budgets (CHRP-004) — "mobile is reduced functionality" as data, and
 * nothing else.
 *
 * **Nothing here runs.** 09:14 (D-908) excludes mobile from v0.1, and Q7
 * (`docs/ws2/00_decisions.md:15`) settled what this workstream may ship instead: the
 * constraints and constants, never a mobile runtime. No file under `apps/**` imports this
 * module, no backend reads it, and `character-budget.test.ts` asserts both of those
 * claims rather than trusting them. The mobile numbers are a **proposal** (Q7), marked as
 * such on their row, and must never be cited as canon.
 *
 * What it is: one row per quality tier so the packet that eventually switches on
 * `qualityTier` reads one table instead of minting its own numbers. The tier key is taken
 * from `QUALITY_DPR_CAP` (`quality.ts:8`) — `high | medium | low` — which is what makes
 * the three rows exhaustive: widen the DPR table and this one stops compiling.
 *
 * Tier → backend: `high` carries the WebGPU column, `medium` the WebGL2 fallback column
 * (CHRP-004 "Contracts produced"). The two desktop rows are therefore 06:394's character
 * columns (24 / 16 animated NPCs per zone), and the mobile row shrinks from them (8, per
 * `docs/ws2/07_mobile_risks_crs.md:22`).
 *
 * Two rules this table obeys:
 *
 * 1. **It does not restate the neighbouring budgets.** `BACKEND_BUDGET_LIMITS`
 *    (`budgets.ts:35`) owns draw calls, dynamic lights and VFX instances;
 *    `QUALITY_DPR_CAP` owns pixel ratio — M6 is `cappedDevicePixelRatio("low", dpr)`
 *    (`quality.ts:15`), not a DPR value copied into this file. `maxDistinctAssets` is the
 *    count CHRP-003 actually committed, not an aspiration; the test reads the manifest.
 *
 *    `maxCharacterInstancesPerZone` does duplicate `CHARACTER_INSTANCE_CEILING`
 *    (`gltf-character.ts:47`), whose own header calls itself the minimum needed to keep
 *    the budget loud until CHRP-004's table existed. It is copied rather than imported for
 *    one concrete reason: `gltf-character.ts` sits on the Three.js-facing side of this
 *    package and imports `./resources` for real (`gltf-character.ts:34` →
 *    `resources.ts:16`), so importing its constant would drag the adapter's whole
 *    dependency graph into a file meant to be inert data. The equality of the two numbers
 *    is pinned by test instead, and retiring the older constant is a Renderer decision —
 *    `docs/packets/CHRP-004.md` F-2.
 *
 * 2. **Degradation is visual only (07:190).** `updateHz` is a render-side recompute rate
 *    for pose / morph / attachment state; the simulation itself stays at 06:394's 60 Hz
 *    fixed on every tier, including mobile. `maxCharacterInstancesPerZone` and
 *    `attachmentPieces` are the honest exception — hiding an apron is visual, but capping
 *    how many authorities exist changes what the player can be seen by. That is why this
 *    module exports no enforcement: the caps are data for the workstream that spawns NPCs
 *    to consume, and the renderer must not start deciding cast size on its own. See
 *    `docs/packets/CHRP-004.md` F-1.
 */

import { CHARACTER_ATTACHMENT_PIECES, type CharacterAttachmentPiece } from "@rbr2/shared";

import { type QUALITY_DPR_CAP } from "./quality";

/** The tier key the whole quality system already uses (`quality.ts:8`). */
export type CharacterQualityTier = keyof typeof QUALITY_DPR_CAP;

/**
 * What a device must be able to say before the mobile row is reachable. Both fields are
 * aspirational: `packages/input` is an unowned two-const stub (`packages/input/src/index.ts`)
 * with no touch mapping and no `isMobile` flag — that is XWR-4, filed and not applied.
 */
export interface CharacterCapability {
  readonly isMobile?: boolean;
}

export interface CharacterTierBudget {
  /** Live character instances in one active zone. Desktop: 06:394. Mobile: proposal. */
  readonly maxCharacterInstancesPerZone: number;
  /**
   * Distinct `char.*` assets resident per active zone. Not a knob that shrinks: the
   * generic tier already collapses the cast into one shared body
   * (`docs/ws2/07_mobile_risks_crs.md:13`), so every tier carries the committed set.
   */
  readonly maxDistinctAssets: number;
  /** Cull radius for the active zone. Proposal at every tier — no 06 line names it. */
  readonly drawDistanceMetres: number;
  /** `false` means influences stay 0 and backends may drop the attributes (M4). */
  readonly morphTargets: boolean;
  /** Which binder attachments may be shown (M5). Always a subset of the closed vocabulary. */
  readonly attachmentPieces: readonly CharacterAttachmentPiece[];
  /**
   * Render-side recompute rate for pose / morph / attachment state, in Hz. Not the
   * simulation tick, which is 60 Hz fixed at every tier (06:394, and 07:190).
   */
  readonly updateHz: number;
  /** `true` = Q7 proposal, never canon. `false` = traceable to a 06 line. */
  readonly proposal: boolean;
}

/**
 * What is committed to `assets/characters/manifest.json`: `char.roger`, the shared authority body
 * `char.generic_hall_monitor`, and the three crowd bodies CRWD-002 (D-761, CR-5-5) authored as
 * `char.generic_student_a|b|c`. Every tier carries it because there is nothing to cut — the generic
 * tier is one shared body plus toggles, and the crowd's three bodies are what make it read as a crowd
 * rather than a clone line. A further committed asset must revisit this number, and
 * `character-budget.test.ts` is the thing that will complain when one appears.
 */
const SHIPPED_CHARACTER_ASSETS = 5;

/** The mobile attachment set (M5): cap and hair survive, apron and backpack do not. */
const MOBILE_ATTACHMENT_PIECES = CHARACTER_ATTACHMENT_PIECES.filter(
  (piece) => piece === "cap" || piece === "hair",
);

/**
 * One row per quality tier. Read it through `characterTierBudget`, which is the only thing
 * that knows how a tier and a device combine.
 */
export const CHARACTER_TIER_BUDGET: Record<CharacterQualityTier, CharacterTierBudget> = {
  // 06:394 — "Animated skinned NPCs per zone ≤ 24" (WebGPU column).
  high: {
    maxCharacterInstancesPerZone: 24,
    maxDistinctAssets: SHIPPED_CHARACTER_ASSETS,
    drawDistanceMetres: 40,
    morphTargets: true,
    attachmentPieces: CHARACTER_ATTACHMENT_PIECES,
    updateHz: 60,
    proposal: false,
  },
  // 06:394 — "Animated skinned NPCs per zone ≤ 16" (WebGL2 fallback column).
  medium: {
    maxCharacterInstancesPerZone: 16,
    maxDistinctAssets: SHIPPED_CHARACTER_ASSETS,
    drawDistanceMetres: 32,
    morphTargets: true,
    attachmentPieces: CHARACTER_ATTACHMENT_PIECES,
    updateHz: 60,
    proposal: false,
  },
  // The mobile row: `docs/ws2/07_mobile_risks_crs.md:20-25` (M2-M6), a proposal per Q7.
  low: {
    maxCharacterInstancesPerZone: 8,
    maxDistinctAssets: SHIPPED_CHARACTER_ASSETS,
    drawDistanceMetres: 18,
    morphTargets: false,
    attachmentPieces: MOBILE_ATTACHMENT_PIECES,
    updateHz: 30,
    proposal: true,
  },
};

/**
 * Resolve a tier plus what the device says about itself into one row.
 *
 * The one rule worth stating out loud: **`low` means different things on a phone and on a
 * desktop.** `QUALITY_DPR_CAP.low` already means "pixel ratio 1", which a desktop player
 * may legitimately pick on a 4K monitor; if that also dropped the cast to 8 authorities it
 * would change what the player has to dodge, and 07:190 forbids the renderer doing that.
 * So the mobile row is reachable only when the capability object actually claims a mobile
 * device, and a desktop `low` gets the WebGL2 column's cast — 06:401, "do not let the
 * WebGL2 fallback path degrade below playable".
 *
 * A device that claims mobile *and* asks for `high` or `medium` gets that row unchanged:
 * nothing in this corpus states a per-device clamp, and inventing one is XWR-4's job.
 *
 * Returns the row from `CHARACTER_TIER_BUDGET` itself — same object, never a copy — so
 * there is exactly one table in memory however often this is called.
 */
export function characterTierBudget(
  tier: CharacterQualityTier,
  capability: CharacterCapability = {},
): CharacterTierBudget {
  if (tier === "low" && capability.isMobile !== true) return CHARACTER_TIER_BUDGET.medium;
  return CHARACTER_TIER_BUDGET[tier];
}
