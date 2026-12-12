/**
 * @rbr2/content — JSON content and schemas. Content is data, not code (07).
 *
 * ARCH-001 created this stub; GRND-001 lands the zone and layout records.
 */

export const CONTENT_PACKAGE = "@rbr2/content";

/** Directories the content validator walks. */
export const CONTENT_DIRS = [
  "zones",
  "pranks",
  "npcs",
  "props",
  "challenges",
  "cutscenes",
  "audio",
] as const;
