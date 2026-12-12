/**
 * Stable identifier types for entities and content records.
 *
 * Canon (07_TECH_ARCHITECTURE.md, Content loading):
 *   "Content IDs are stable strings; changing IDs is a breaking content change."
 *
 * The template-literal brands make a typo like `zone.hallway_north` assignable
 * only where a ZoneId is expected, without forcing runtime validation costs.
 */

export type EntityId = string;

export type ZoneId = `zone.${string}`;
export type PrankId = `prank.${string}`;
export type StuntId = `stunt.${string}`;
export type PropId = `prop.${string}`;
export type ChallengeId = `challenge.${string}`;
export type CharacterId = `char.${string}`;
export type BarkId = `bark.${string}`;
export type CutsceneId = `cutscene.${string}`;
export type AudioCueId = `cue.${string}`;
export type VfxId = `vfx.${string}`;
export type WorldFlagId = `flag.${string}`;
export type ItemId = `item.${string}`;

/** Any namespaced content identifier. */
export type ContentId =
  | ZoneId
  | PrankId
  | StuntId
  | PropId
  | ChallengeId
  | CharacterId
  | BarkId
  | CutsceneId
  | AudioCueId
  | VfxId
  | WorldFlagId
  | ItemId;

/** Prefixes used by content validators when checking cross-references. */
export const CONTENT_ID_PREFIXES = [
  "zone.",
  "prank.",
  "stunt.",
  "prop.",
  "challenge.",
  "char.",
  "bark.",
  "cutscene.",
  "cue.",
  "vfx.",
  "flag.",
  "item.",
] as const;

export type ContentIdPrefix = (typeof CONTENT_ID_PREFIXES)[number];

export function contentIdPrefixOf(id: string): ContentIdPrefix | null {
  for (const prefix of CONTENT_ID_PREFIXES) {
    if (id.startsWith(prefix)) return prefix;
  }
  return null;
}
