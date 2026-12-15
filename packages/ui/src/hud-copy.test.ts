/**
 * UI-001 — copy rules.
 *
 * These are the only strings in `@rbr2/ui` that are not fixed panel labels, and they exist
 * because nothing on the bus carries a human-readable prank name (packet Note 3 / CCR-1). The
 * tests pin the derivation so that when Content adds `displayName`, the switch is a deliberate
 * edit here rather than a silent visual change in-game.
 */

import { describe, expect, it } from "vitest";
import type { HeatLevel } from "@rbr2/shared";
import {
  HEAT_PIP_COUNT,
  HUD_MAX_NOTIFICATIONS,
  HUD_MAX_POPUPS,
  HUD_NOTIFICATION_TTL_MS,
  HUD_POPUP_TTL_MS,
  HUD_PROMPT_TTL_MS,
  HUD_SUBTITLE_TTL_MS,
  heatAriaLabel,
  heatLabel,
  prankLabelFor,
  scorePopupText,
  scoreText,
  speakerLabel,
  subtitleText,
} from "./hud-copy";

describe("prankLabelFor (06:131 callout text, derived from the id)", () => {
  it("turns a namespaced id into marker caps", () => {
    expect(prankLabelFor("prank.butt_bomb")).toBe("BUTT BOMB");
    expect(prankLabelFor("prank.fire_alarm")).toBe("FIRE ALARM");
  });

  it("handles separators other than underscore without leaving punctuation behind", () => {
    expect(prankLabelFor("prank.hall-hooky")).toBe("HALL HOOKY");
    expect(prankLabelFor("prank.mop.bucket")).toBe("MOP BUCKET");
  });

  it("accepts an id that has not adopted the prefix yet instead of throwing", () => {
    expect(prankLabelFor("cafeteria_lunch" as `prank.${string}`)).toBe("CAFETERIA LUNCH");
  });

  it("never emits the `prank.` prefix into the callout", () => {
    for (const id of ["prank.air_horn", "prank.lawn_mower"] as const) {
      expect(prankLabelFor(id)).not.toContain("PRANK");
      expect(prankLabelFor(id)).not.toContain(".");
    }
  });
});

describe("score text (06:130)", () => {
  it("signs popups so a penalty cannot be misread as a gain", () => {
    expect(scorePopupText(50)).toBe("+50");
    expect(scorePopupText(-25)).toBe("-25");
    expect(scorePopupText(0)).toBe("+0");
  });

  it("rounds, because points are integers in content but arrive as numbers", () => {
    expect(scorePopupText(12.4)).toBe("+12");
    expect(scorePopupText(-7.6)).toBe("-8");
  });

  it("prints the running total unsigned — the readout is not a delta", () => {
    expect(scoreText(1250)).toBe("1250");
    expect(scoreText(0)).toBe("0");
  });
});

describe("heat labels (D-302)", () => {
  it("has a distinct word for each of the four levels", () => {
    const labels = ([0, 1, 2, 3] as HeatLevel[]).map(heatLabel);
    expect(new Set(labels).size).toBe(4);
    expect(labels).toEqual(["COOL", "WARM", "HOT", "MAX"]);
  });

  it("states the level in words and number, so the meter is not colour-only (06:140)", () => {
    expect(heatAriaLabel(2)).toContain("2");
    expect(heatAriaLabel(2)).toContain("HOT");
  });

  it("has one pip per step above zero", () => {
    expect(HEAT_PIP_COUNT).toBe(3);
  });
});

describe("subtitle formatting (06:132)", () => {
  it("tags the speaker without leaking the content id", () => {
    expect(subtitleText("char.roger", "I hate Mondays.")).toBe("ROGER: I hate Mondays.");
    expect(speakerLabel("char.bella_hornet")).toBe("BELLA HORNET");
  });

  it("falls back to bare text when no speaker is known", () => {
    expect(subtitleText(null, "Somewhere, a hornet is angry.")).toBe("Somewhere, a hornet is angry.");
  });
});

describe("widget timings", () => {
  it("are all positive durations", () => {
    for (const ms of [
      HUD_POPUP_TTL_MS,
      HUD_NOTIFICATION_TTL_MS,
      HUD_PROMPT_TTL_MS,
      HUD_SUBTITLE_TTL_MS,
    ]) {
      expect(ms).toBeGreaterThan(0);
    }
  });

  it("keep the lists short enough to read at 1280x720 (06:140)", () => {
    expect(HUD_MAX_POPUPS).toBeLessThanOrEqual(8);
    expect(HUD_MAX_NOTIFICATIONS).toBeLessThanOrEqual(4);
  });

  it("keeps a callout on screen at least as long as its popup", () => {
    expect(HUD_NOTIFICATION_TTL_MS).toBeGreaterThanOrEqual(HUD_POPUP_TTL_MS);
  });
});
