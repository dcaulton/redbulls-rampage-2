/**
 * UI-001 — HUD copy rules and widget timings.
 *
 * Everything here is a *formatting* rule, not content. The HUD has no authored source for
 * human-readable prank names (Note 3 of `docs/packets/UI-001.md`: `score.awarded.reason` is a
 * free-form string and `prank.triggered` carries only a `PrankId`), so labels are derived from
 * ids. When Content adds `displayName` to the prank record, `prankLabelFor` is the single place
 * that switches over.
 *
 * The timings are HUD-owned because nothing else can own them: the bus has no
 * "prompt dismissed" / "popup finished" event (Note 7). They are all overridable per mount.
 */

import type { CharacterId, HeatLevel, PrankId } from "@rbr2/shared";

/** How long a `+50` score popup stays up (06:130 "floating text"). */
export const HUD_POPUP_TTL_MS = 1400;

/** How long a prank callout stays up (06:131 "small callout"). */
export const HUD_NOTIFICATION_TTL_MS = 2600;

/** How long an interaction prompt stays up with no cancel event (Note 7). */
export const HUD_PROMPT_TTL_MS = 5000;

/** How long a subtitle line stays up (06:132 "subtitle text (bottom center)"). */
export const HUD_SUBTITLE_TTL_MS = 4000;

/** At most this many score popups on screen; the oldest is dropped first. */
export const HUD_MAX_POPUPS = 6;

/** At most this many callouts on screen. */
export const HUD_MAX_NOTIFICATIONS = 3;

/**
 * Heat is 0-3 (D-302), so the meter is three marks: level 0 shows none filled and level 3
 * shows all three. A fourth "MAX" state is text, not a pip — see `heatLabel`.
 */
export const HEAT_PIP_COUNT = 3;

/**
 * One label per D-302 level. The label is why `data-heat` is not the only signal: 06:140's
 * legibility rule means heat level must survive a colour-blind or greyscale screen.
 */
const HEAT_LABELS: readonly [string, string, string, string] = ["COOL", "WARM", "HOT", "MAX"];

export function heatLabel(level: HeatLevel): string {
  return HEAT_LABELS[level];
}

/** `+50`, `+120`, `-25`. Score events are authoritative, so no running-total maths here. */
export function scoreText(total: number): string {
  return String(Math.round(total));
}

export function scorePopupText(points: number): string {
  const rounded = Math.round(points);
  return rounded < 0 ? `-${Math.abs(rounded)}` : `+${rounded}`;
}

/**
 * `prank.butt_bomb` → `BUTT BOMB`, `prank.fire_alarm` → `FIRE ALARM`.
 *
 * Ids are the only stable handle the HUD has (07: "Content IDs are stable strings"), so the
 * derivation is prefix-strip + word-split. An id with no prefix is used as-is, which keeps the
 * HUD from throwing on a payload from a package that has not adopted the prefix yet.
 */
export function prankLabelFor(prankId: PrankId): string {
  return humanize(prankId, "prank.");
}

/** `char.roger` → `ROGER` — the speaker tag on a subtitle line (06:132). */
export function speakerLabel(speaker: CharacterId): string {
  return humanize(speaker, "char.");
}

/** Subtitle line format: `ROGER: I hate Mondays.` */
export function subtitleText(speaker: CharacterId | null, text: string): string {
  return speaker === null ? text : `${speakerLabel(speaker)}: ${text}`;
}

/** The pause panel heading (07:255 "Sim is frozen"; the panel itself is UI-001's). */
export const PAUSE_TITLE = "PAUSED";

/** The resume button label; the `pause` action toggles it too (07:255 keeps input live). */
export const PAUSE_RESUME_LABEL = "Resume";

/** The skip button label shown during a cutscene (09:105, D-315). */
export const SKIP_LABEL = "Skip";

/** Heading above the skip button, so the affordance reads as cutscene-scoped (D-316). */
export const CUTSCENE_TITLE = "CUTSCENE";

/** Screen-reader-ish label for the heat meter; also the greyscale fallback text. */
export function heatAriaLabel(level: HeatLevel): string {
  return `Heat ${level} of ${HEAT_PIP_COUNT}: ${heatLabel(level)}`;
}

function humanize(id: string, prefix: string): string {
  const local = id.startsWith(prefix) ? id.slice(prefix.length) : id;
  return local
    .split(/[._-]+/)
    .filter((part) => part.length > 0)
    .join(" ")
    .toUpperCase();
}
