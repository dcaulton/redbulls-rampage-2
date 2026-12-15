/**
 * @rbr2/ui — notebook/graffiti HUD, menus, pause, subtitles, heat/score widgets.
 *
 * ARCH-001 created this stub; UI-001 delivers the DOM HUD (docs/packets/UI-001.md).
 * Rule (07): the HUD must be readable at 1280x720 — see `HUD_MIN_VIEWPORT` and the type sizes in
 * `hud-styles.ts`, which `hud-mount.test.ts` pins.
 *
 * Boundary (07 "Dependency rule"): this package imports `@rbr2/shared` and nothing else. It reads
 * the game through the event bus and writes to the DOM through `HudSurface`; it never imports a
 * game system, and no game system imports it.
 */

export const UI_PACKAGE = "@rbr2/ui";

/** Minimum HUD legibility target from the UI acceptance notes (06:140). */
export const HUD_MIN_VIEWPORT = { width: 1280, height: 720 } as const;

export {
  CUTSCENE_TITLE,
  HEAT_PIP_COUNT,
  HUD_MAX_NOTIFICATIONS,
  HUD_MAX_POPUPS,
  HUD_NOTIFICATION_TTL_MS,
  HUD_POPUP_TTL_MS,
  HUD_PROMPT_TTL_MS,
  HUD_SUBTITLE_TTL_MS,
  PAUSE_RESUME_LABEL,
  PAUSE_TITLE,
  SKIP_LABEL,
  heatAriaLabel,
  heatLabel,
  prankLabelFor,
  scorePopupText,
  scoreText,
  speakerLabel,
  subtitleText,
} from "./hud-copy";

export {
  createDomSurface,
  type DomSurfaceOptions,
  type HudNode,
  type HudSurface,
} from "./dom-surface";

export { buildHudTree, type HudElementSpec, type HudWidgetKey } from "./hud-render";

export {
  HUD_HIDDEN_CLASS,
  mountHud,
  type HudHandle,
  type HudMountOptions,
  type HudStylesOption,
} from "./hud-mount";

export {
  createHudState,
  type HudCutsceneEntry,
  type HudPromptEntry,
  type HudSnapshot,
  type HudState,
  type HudStateOptions,
  type HudSubtitleEntry,
  type HudSubtitleRequest,
  type HudTransientEntry,
} from "./hud-state";

export { HUD_CSS, HUD_STYLE_ID } from "./hud-styles";

