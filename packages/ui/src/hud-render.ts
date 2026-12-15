/**
 * UI-001 — `HudSnapshot` to an element tree.
 *
 * Pure: no bus, no DOM, no clock. `hud-mount.ts` owns turning this into nodes, and
 * `hud-render.test.ts` can therefore assert the whole visual contract of the HUD — which widget
 * is hidden when, which `data-heat` a level produces, that heat level is never colour-only —
 * with nothing but plain objects.
 *
 * The tree shape is stable except for the two bounded list widgets (popups, notifications),
 * which is what lets the mount layer patch by key instead of rebuilding. Every node carries a
 * `key` for that reason; list entries carry their state-layer key.
 */

import {
  CUTSCENE_TITLE,
  HEAT_PIP_COUNT,
  PAUSE_RESUME_LABEL,
  PAUSE_TITLE,
  SKIP_LABEL,
  heatAriaLabel,
  heatLabel,
  scoreText,
  subtitleText,
} from "./hud-copy";
import type { HudSnapshot } from "./hud-state";

/** Stable identity for the widgets the mount layer has to find (buttons) or patch (lists). */
export type HudWidgetKey =
  | "root"
  | "heat"
  | "heat-label"
  | "pip"
  | "score"
  | "score-label"
  | "score-total"
  | "popups"
  | "notifications"
  | "prompt"
  | "prompt-text"
  | "subtitle"
  | "subtitle-text"
  | "pause"
  | "pause-title"
  | "resume-button"
  | "skip"
  | "skip-title"
  | "skip-button";

export interface HudElementSpec {
  tag: string;
  /** Space-separated class list; the skin in `hud-styles.ts` is the only thing that reads it. */
  className: string;
  key: HudWidgetKey | string;
  attrs?: Readonly<Record<string, string>>;
  text?: string;
  hidden?: boolean;
  children?: readonly HudElementSpec[];
}

export function buildHudTree(snapshot: HudSnapshot): HudElementSpec {
  return {
    tag: "div",
    className: "rbr2-hud",
    key: "root",
    attrs: {
      "data-heat": String(snapshot.heat.level),
      "data-paused": String(snapshot.paused),
      "data-cutscene": snapshot.cutscene === null ? "" : snapshot.cutscene.cutsceneId,
    },
    children: [
      heatWidget(snapshot),
      scoreWidget(snapshot),
      {
        tag: "div",
        className: "rbr2-hud__popups",
        key: "popups",
        children: snapshot.popups.map((entry) => ({
          tag: "div",
          className: "rbr2-hud__popup",
          key: `popup:${entry.key}`,
          text: entry.text,
        })),
      },
      {
        tag: "div",
        className: "rbr2-hud__notifications",
        key: "notifications",
        children: snapshot.notifications.map((entry) => ({
          tag: "div",
          className: "rbr2-hud__notification",
          key: `notification:${entry.key}`,
          text: entry.text,
        })),
      },
      promptWidget(snapshot),
      subtitleWidget(snapshot),
      pauseWidget(snapshot),
      skipWidget(snapshot),
    ],
  };
}

function heatWidget(snapshot: HudSnapshot): HudElementSpec {
  const { level, capped } = snapshot.heat;
  const pips = [];
  for (let index = 0; index < HEAT_PIP_COUNT; index += 1) {
    pips.push({
      tag: "span",
      // Level 0 fills nothing, level 3 fills all three (D-302). The label says the same thing in
      // words, so the meter still reads in greyscale (06:140).
      className: index < level ? "rbr2-hud__pip is-filled" : "rbr2-hud__pip",
      key: `pip:${index}`,
    });
  }
  return {
    tag: "div",
    className: capped ? "rbr2-hud__heat rbr2-hud__card is-capped" : "rbr2-hud__heat rbr2-hud__card",
    key: "heat",
    attrs: {
      "data-heat": String(level),
      "data-capped": String(capped),
      "aria-label": heatAriaLabel(level),
    },
    children: [
      { tag: "span", className: "rbr2-hud__heat__label", key: "heat-label", text: heatLabel(level) },
      { tag: "span", className: "rbr2-hud__pips", key: "pip", children: pips },
    ],
  };
}

function scoreWidget(snapshot: HudSnapshot): HudElementSpec {
  return {
    tag: "div",
    className: "rbr2-hud__score rbr2-hud__card",
    key: "score",
    attrs: { "data-score": String(snapshot.score) },
    children: [
      { tag: "span", className: "rbr2-hud__score__label", key: "score-label", text: "SCORE" },
      {
        tag: "span",
        className: "rbr2-hud__score__total",
        key: "score-total",
        text: scoreText(snapshot.score),
      },
    ],
  };
}

function promptWidget(snapshot: HudSnapshot): HudElementSpec {
  return {
    tag: "div",
    className: "rbr2-hud__prompt",
    key: "prompt",
    hidden: snapshot.prompt === null,
    children: [
      {
        tag: "span",
        className: "rbr2-hud__prompt__text",
        key: "prompt-text",
        // `interaction.prompted.prompt` is authored copy; the HUD shows it verbatim.
        text: snapshot.prompt === null ? "" : snapshot.prompt.text,
      },
    ],
  };
}

function subtitleWidget(snapshot: HudSnapshot): HudElementSpec {
  return {
    tag: "div",
    className: "rbr2-hud__subtitle",
    key: "subtitle",
    hidden: snapshot.subtitle === null,
    children: [
      {
        tag: "span",
        className: "rbr2-hud__subtitle__text",
        key: "subtitle-text",
        text:
          snapshot.subtitle === null ? "" : subtitleText(snapshot.subtitle.speaker, snapshot.subtitle.text),
      },
    ],
  };
}

function pauseWidget(snapshot: HudSnapshot): HudElementSpec {
  return {
    tag: "div",
    className: "rbr2-hud__pause rbr2-hud__card",
    key: "pause",
    hidden: !snapshot.paused,
    attrs: { role: "group", "aria-label": PAUSE_TITLE },
    children: [
      { tag: "div", className: "rbr2-hud__pause__title", key: "pause-title", text: PAUSE_TITLE },
      {
        tag: "button",
        className: "rbr2-hud__button rbr2-hud__button--resume",
        key: "resume-button",
        attrs: { type: "button", "data-hud-action": "resume" },
        text: PAUSE_RESUME_LABEL,
      },
    ],
  };
}

function skipWidget(snapshot: HudSnapshot): HudElementSpec {
  return {
    tag: "div",
    className: "rbr2-hud__skip rbr2-hud__card",
    key: "skip",
    // D-316 makes skip a mid-cutscene affordance. The HUD cannot see beat boundaries, so this is
    // "a cutscene is running" and CUT-001 owns the narrower rule (packet Note 2).
    hidden: snapshot.cutscene === null,
    children: [
      { tag: "div", className: "rbr2-hud__skip__title", key: "skip-title", text: CUTSCENE_TITLE },
      {
        tag: "button",
        className: "rbr2-hud__button rbr2-hud__button--skip",
        key: "skip-button",
        attrs: { type: "button", "data-hud-action": "skip" },
        text: SKIP_LABEL,
      },
    ],
  };
}

