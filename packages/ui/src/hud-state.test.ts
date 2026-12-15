/**
 * UI-001 — HUD state.
 *
 * The clock is injected and advanced by hand: expiry is the part of a HUD that misfires silently
 * in production, and a test that waits in real time would be both slow and flaky.
 *
 * Payloads are emitted through `FakeBus` typed exactly as `GameEventMap` declares them, so drift
 * between what the HUD expects and what the bus carries is a compile error here rather than a
 * blank HUD at runtime.
 */

import { describe, expect, it } from "vitest";
import type { ContentId, HeatLevel, PrankId, PrankStage, ZoneId } from "@rbr2/shared";
import {
  HUD_MAX_POPUPS,
  HUD_POPUP_TTL_MS,
  HUD_PROMPT_TTL_MS,
  HUD_SUBTITLE_TTL_MS,
} from "./hud-copy";
import { createHudState, type HudStateOptions } from "./hud-state";
import { FakeBus } from "./__tests__/hud-test-doubles";

function setup(overrides: Partial<HudStateOptions> = {}) {
  let clock = 1000;
  const warnings: string[] = [];
  const bus = new FakeBus();
  const state = createHudState({
    bus,
    now: () => clock,
    warn: (message) => warnings.push(message),
    ...overrides,
  });
  return {
    bus,
    state,
    warnings,
    advance: (ms: number) => {
      clock += ms;
    },
  };
}

const heatChanged = (from: HeatLevel, to: HeatLevel) => ({ from, to, reason: "prank.butt_bomb" });
const scoreAwarded = (points: number, total: number) => ({ points, total, reason: "prank.react" });
const prankTriggered = (prankId: PrankId, stage: PrankStage) => ({
  prankId,
  stage,
  actorId: "entity.roger",
  position: { x: 0, y: 0, z: 0 },
});
const prompted = (prompt: string) => ({
  entityId: "entity.roger",
  targetId: "prop.fire_alarm",
  contentId: "prop.fire_alarm" as ContentId,
  prompt,
});
const bustedFinished = (heatCleared: boolean) => ({
  respawnZoneId: "zone.main_hall" as ZoneId,
  heatCleared,
});

describe("the initial snapshot", () => {
  it("is a clean HUD: no events have arrived, so nothing is claimed", () => {
    const { state } = setup();
    const snap = state.snapshot();
    expect(snap.heat).toEqual({ level: 0, capped: false });
    expect(snap.score).toBe(0);
    expect(snap.prompt).toBeNull();
    expect(snap.popups).toEqual([]);
    expect(snap.notifications).toEqual([]);
    expect(snap.subtitle).toBeNull();
    expect(snap.cutscene).toBeNull();
    expect(snap.paused).toBe(false);
    expect(state.revision()).toBe(0);
  });

  it("subscribes to exactly the nine events the packet names", () => {
    const { bus } = setup();
    expect(bus.listenerCount()).toBe(9);
  });
});

describe("heat (D-302)", () => {
  it("follows heat.changed without re-deriving the level", () => {
    const { bus, state } = setup();
    bus.emit("heat.changed", heatChanged(0, 2));
    expect(state.snapshot().heat).toEqual({ level: 2, capped: false });
    expect(state.revision()).toBe(1);
  });

  it("shows the cap marker from heat.capped", () => {
    const { bus, state } = setup();
    bus.emit("heat.changed", heatChanged(3, 3));
    bus.emit("heat.capped", { level: 3, reason: "noise ceiling" });
    expect(state.snapshot().heat).toEqual({ level: 3, capped: true });
  });

  it("clears the cap marker when the level moves again", () => {
    const { bus, state } = setup();
    bus.emit("heat.capped", { level: 3, reason: "noise ceiling" });
    bus.emit("heat.changed", heatChanged(3, 2));
    expect(state.snapshot().heat).toEqual({ level: 2, capped: false });
  });

  it("refuses a level outside 0-3 instead of drawing a fourth pip", () => {
    const { bus, state, warnings } = setup();
    bus.emit("heat.changed", heatChanged(0, 7 as unknown as HeatLevel));
    expect(state.snapshot().heat.level).toBe(0);
    expect(state.revision()).toBe(0);
    expect(warnings).toHaveLength(1);
    expect(warnings[0]).toContain("0-3");
  });
});

describe("score (06:130)", () => {
  it("adopts the bus total rather than adding up points itself", () => {
    const { bus, state } = setup();
    bus.emit("score.awarded", scoreAwarded(50, 1250));
    expect(state.snapshot().score).toBe(1250);
  });

  it("raises a signed popup next to the readout", () => {
    const { bus, state } = setup();
    bus.emit("score.awarded", scoreAwarded(-25, 475));
    expect(state.snapshot().popups.map((entry) => entry.text)).toEqual(["-25"]);
  });

  it("raises no popup for a zero-point event but still updates the total", () => {
    const { bus, state } = setup();
    bus.emit("score.awarded", scoreAwarded(0, 900));
    expect(state.snapshot().popups).toEqual([]);
    expect(state.snapshot().score).toBe(900);
  });

  it("refuses a non-finite total instead of printing NaN", () => {
    const { bus, state, warnings } = setup();
    bus.emit("score.awarded", scoreAwarded(50, Number.NaN));
    expect(state.snapshot().score).toBe(0);
    expect(warnings).toHaveLength(1);
  });

  it("keeps the popup list short and drops the oldest first", () => {
    const { bus, state } = setup();
    for (let index = 1; index <= HUD_MAX_POPUPS + 2; index += 1) {
      bus.emit("score.awarded", scoreAwarded(index * 10, index * 10));
    }
    const texts = state.snapshot().popups.map((entry) => entry.text);
    expect(texts).toHaveLength(HUD_MAX_POPUPS);
    expect(texts[0]).toBe("+30");
  });
});

describe("prank callouts (06:131)", () => {
  it("waits for the react stage, because D-401 fires an event per stage", () => {
    const { bus, state } = setup();
    for (const stage of ["interact", "setup", "trigger", "effect"] as PrankStage[]) {
      bus.emit("prank.triggered", prankTriggered("prank.butt_bomb", stage));
    }
    expect(state.snapshot().notifications).toEqual([]);
    bus.emit("prank.triggered", prankTriggered("prank.butt_bomb", "react"));
    expect(state.snapshot().notifications.map((entry) => entry.text)).toEqual(["BUTT BOMB"]);
  });

  it("does not stack a second copy of a callout that is still on screen", () => {
    const { bus, state } = setup();
    bus.emit("prank.triggered", prankTriggered("prank.fire_alarm", "react"));
    bus.emit("prank.triggered", prankTriggered("prank.fire_alarm", "react"));
    expect(state.snapshot().notifications).toHaveLength(1);
  });
});

describe("the interaction prompt (09:37 #10)", () => {
  it("shows the authored prompt with the target it belongs to", () => {
    const { bus, state } = setup();
    bus.emit("interaction.prompted", prompted("E — Pull the fire alarm"));
    const prompt = state.snapshot().prompt;
    expect(prompt?.text).toBe("E — Pull the fire alarm");
    expect(prompt?.targetId).toBe("prop.fire_alarm");
  });

  it("replaces an older prompt rather than stacking two offers", () => {
    const { bus, state } = setup();
    bus.emit("interaction.prompted", prompted("E — Pull the fire alarm"));
    bus.emit("interaction.prompted", prompted("E — Kick the mop bucket"));
    expect(state.snapshot().prompt?.text).toBe("E — Kick the mop bucket");
  });

  it("expires the prompt on its own clock, because nothing cancels it (Note 7)", () => {
    const { bus, state, advance } = setup();
    bus.emit("interaction.prompted", prompted("E — Pull the fire alarm"));
    advance(HUD_PROMPT_TTL_MS - 1);
    state.frame();
    expect(state.snapshot().prompt).not.toBeNull();
    advance(2);
    state.frame();
    expect(state.snapshot().prompt).toBeNull();
  });
});

describe("expiry (frame)", () => {
  it("drops a score popup once its lifetime ends and reports the change", () => {
    const { bus, state, advance } = setup();
    bus.emit("score.awarded", scoreAwarded(50, 50));
    advance(HUD_POPUP_TTL_MS + 1);
    const before = state.revision();
    state.frame();
    expect(state.snapshot().popups).toEqual([]);
    expect(state.revision()).toBe(before + 1);
  });

  it("leaves a live popup alone and does not bump the revision", () => {
    const { bus, state } = setup();
    bus.emit("score.awarded", scoreAwarded(50, 50));
    const before = state.revision();
    state.frame();
    expect(state.snapshot().popups).toHaveLength(1);
    expect(state.revision()).toBe(before);
  });
});

describe("the cutscene skip affordance (D-315, D-316, 09:105)", () => {
  it("appears on cutscene.started and clears on skipped or finished", () => {
    const { bus, state } = setup();
    bus.emit("cutscene.started", { cutsceneId: "cutscene.monday_opening" });
    expect(state.snapshot().cutscene?.cutsceneId).toBe("cutscene.monday_opening");
    bus.emit("cutscene.skipped", { cutsceneId: "cutscene.monday_opening" });
    expect(state.snapshot().cutscene).toBeNull();

    bus.emit("cutscene.started", { cutsceneId: "cutscene.roger_thinks" });
    bus.emit("cutscene.finished", { cutsceneId: "cutscene.roger_thinks" });
    expect(state.snapshot().cutscene).toBeNull();
  });

  it("clears prompts and popups when a cutscene takes the screen", () => {
    const { bus, state } = setup();
    bus.emit("interaction.prompted", prompted("E — Pull the fire alarm"));
    bus.emit("score.awarded", scoreAwarded(50, 50));
    bus.emit("cutscene.started", { cutsceneId: "cutscene.monday_opening" });
    expect(state.snapshot().prompt).toBeNull();
    expect(state.snapshot().popups).toEqual([]);
  });

  it("publishes a skip request only while a cutscene is running", () => {
    const skipped: string[] = [];
    const bare = setup({ onSkipRequest: (id) => skipped.push(id) });
    bare.state.requestSkip();
    expect(skipped).toEqual([]);

    const { bus, state } = setup({ onSkipRequest: (id) => skipped.push(id) });
    bus.emit("cutscene.started", { cutsceneId: "cutscene.monday_opening" });
    state.requestSkip();
    expect(skipped).toEqual(["cutscene.monday_opening"]);
  });

  it("leaves the affordance up after asking — the bus decides if it worked (Note 2)", () => {
    const { bus, state } = setup({ onSkipRequest: () => undefined });
    bus.emit("cutscene.started", { cutsceneId: "cutscene.monday_opening" });
    state.requestSkip();
    expect(state.snapshot().cutscene).not.toBeNull();
    bus.emit("cutscene.skipped", { cutsceneId: "cutscene.monday_opening" });
    expect(state.snapshot().cutscene).toBeNull();
  });

  it("warns when a finish names a different cutscene than the running one", () => {
    const { bus, state, warnings } = setup();
    bus.emit("cutscene.started", { cutsceneId: "cutscene.monday_opening" });
    bus.emit("cutscene.finished", { cutsceneId: "cutscene.some_other" });
    expect(state.snapshot().cutscene).toBeNull();
    expect(warnings).toHaveLength(1);
  });
});

describe("busted (09 #13)", () => {
  it("clears the transient widgets so the next attempt starts clean", () => {
    const { bus, state } = setup();
    bus.emit("interaction.prompted", prompted("E — Pull the fire alarm"));
    bus.emit("score.awarded", scoreAwarded(50, 50));
    bus.emit("prank.triggered", prankTriggered("prank.butt_bomb", "react"));
    bus.emit("busted.finished", bustedFinished(true));
    const snap = state.snapshot();
    expect(snap.prompt).toBeNull();
    expect(snap.popups).toEqual([]);
    expect(snap.notifications).toEqual([]);
  });

  it("zeroes heat only when the payload says heat was cleared", () => {
    const kept = setup();
    kept.bus.emit("heat.changed", heatChanged(0, 3));
    kept.bus.emit("busted.finished", bustedFinished(false));
    expect(kept.state.snapshot().heat.level).toBe(3);

    const cleared = setup();
    cleared.bus.emit("heat.changed", heatChanged(0, 3));
    cleared.bus.emit("busted.finished", bustedFinished(true));
    expect(cleared.state.snapshot().heat).toEqual({ level: 0, capped: false });
  });
});

describe("pause (07:255, packet Note 1)", () => {
  it("toggling publishes a request; the host owns the loop", () => {
    const requests: boolean[] = [];
    const { state } = setup({ onPauseChange: (paused) => requests.push(paused) });
    state.togglePause();
    state.togglePause();
    expect(requests).toEqual([true, false]);
    expect(state.snapshot().paused).toBe(false);
  });

  it("setPaused reflects the host's truth without asking again", () => {
    const requests: boolean[] = [];
    const { state } = setup({ onPauseChange: (paused) => requests.push(paused) });
    state.setPaused(true);
    expect(state.snapshot().paused).toBe(true);
    expect(requests).toEqual([]);
  });

  it("ignores a redundant setPaused, so replaying host state cannot force a repaint", () => {
    const { state } = setup();
    state.setPaused(true);
    const after = state.revision();
    state.setPaused(true);
    expect(state.revision()).toBe(after);
  });

  it("takes the `pause` input action and no other", () => {
    const requests: boolean[] = [];
    const { state } = setup({ onPauseChange: (paused) => requests.push(paused) });
    state.receiveAction("interact");
    state.receiveAction("jump");
    expect(requests).toEqual([]);
    state.receiveAction("pause");
    expect(requests).toEqual([true]);
  });
});

describe("subtitles (06:132, packet Note 4)", () => {
  it("shows a line until it expires, since nothing clears one", () => {
    const { state, advance } = setup();
    state.showSubtitle({ text: "I hate Mondays.", speaker: "char.roger" });
    expect(state.snapshot().subtitle?.text).toBe("I hate Mondays.");
    advance(HUD_SUBTITLE_TTL_MS + 1);
    state.frame();
    expect(state.snapshot().subtitle).toBeNull();
  });

  it("honours a per-line override for long dialogue", () => {
    const { state, advance } = setup();
    state.showSubtitle({ text: "A very long cutscene line.", ttlMs: 90_000 });
    advance(HUD_SUBTITLE_TTL_MS + 1);
    state.frame();
    expect(state.snapshot().subtitle?.text).toBe("A very long cutscene line.");
  });

  it("refuses whitespace, which would render an empty bar", () => {
    const { state } = setup();
    state.showSubtitle({ text: "   " });
    expect(state.snapshot().subtitle).toBeNull();
  });
});

describe("dispose", () => {
  it("unsubscribes every listener, so a stale HUD cannot keep repainting", () => {
    const { bus, state } = setup();
    expect(bus.listenerCount()).toBe(9);
    state.dispose();
    expect(bus.listenerCount()).toBe(0);
  });

  it("stops reporting changes and survives being called twice", () => {
    const { bus, state } = setup();
    state.dispose();
    const atDispose = state.revision();
    bus.emit("heat.changed", heatChanged(0, 3));
    state.dispose();
    expect(state.revision()).toBe(atDispose);
  });
});



