/**
 * UI-001 — HUD state: the bus in, a plain snapshot out.
 *
 * This is the only module in the package that touches `EventBus`, and the only place that
 * decides *when* a HUD element is visible. `hud-render.ts` turns the snapshot into a tree and
 * `hud-mount.ts` patches nodes; neither can change what is shown.
 *
 * Two rules the rest of the file exists to keep:
 *
 * 1. **The HUD never owns game state.** Heat and score arrive as `heat.changed` /
 *    `score.awarded` and are copied verbatim; a malformed payload is refused rather than
 *    coerced, because inventing a heat level would put a wrong number in front of the player
 *    (07:187: systems never call systems — and a consumer does not silently correct its
 *    producer either).
 * 2. **The HUD never claims more than it did.** Pause and skip are requests published through
 *    ports (packet Notes 1 and 2). `setPaused` is the host telling the HUD the truth and fires no
 *    callback; `togglePause` is a player asking, and does.
 */

import type {
  CharacterId,
  ContentId,
  CutsceneId,
  EntityId,
  EventBus,
  GameEventName,
  GameEventPayload,
  HeatLevel,
  InputAction,
  Unsubscribe,
} from "@rbr2/shared";
import {
  HUD_MAX_NOTIFICATIONS,
  HUD_MAX_POPUPS,
  HUD_NOTIFICATION_TTL_MS,
  HUD_POPUP_TTL_MS,
  HUD_PROMPT_TTL_MS,
  HUD_SUBTITLE_TTL_MS,
  prankLabelFor,
  scorePopupText,
} from "./hud-copy";

/** A transient line — a `+50` popup or a prank callout. */
export interface HudTransientEntry {
  /** Monotonic; doubles as the render key. */
  readonly key: number;
  readonly text: string;
  readonly expiresAtMs: number;
}

export interface HudPromptEntry {
  readonly targetId: EntityId;
  readonly contentId: ContentId;
  readonly text: string;
  readonly expiresAtMs: number;
}

export interface HudSubtitleEntry {
  readonly speaker: CharacterId | null;
  readonly text: string;
  readonly expiresAtMs: number;
}

export interface HudCutsceneEntry {
  readonly cutsceneId: CutsceneId;
}

/** Everything the HUD is showing. Plain data on purpose: tests and the debug overlay read it. */
export interface HudSnapshot {
  readonly heat: { readonly level: HeatLevel; readonly capped: boolean };
  readonly score: number;
  readonly prompt: HudPromptEntry | null;
  readonly popups: readonly HudTransientEntry[];
  readonly notifications: readonly HudTransientEntry[];
  readonly subtitle: HudSubtitleEntry | null;
  readonly cutscene: HudCutsceneEntry | null;
  readonly paused: boolean;
}

export interface HudSubtitleRequest {
  readonly text: string;
  readonly speaker?: CharacterId | null;
  /** Overrides the package default TTL for this line (long dialogue, quoted cutscene text). */
  readonly ttlMs?: number;
}

export interface HudStateOptions {
  readonly bus: EventBus;
  /** Milliseconds. Defaults to `performance.now()` where present, else `Date.now()`. */
  readonly now?: () => number;
  /** Called after every accepted change; `hud-mount.ts` uses it to re-render. */
  readonly onChange?: () => void;
  /** A pause the HUD asked for (button or `pause` action). Not called by `setPaused`. */
  readonly onPauseChange?: (paused: boolean) => void;
  /** A skip the HUD asked for, with the cutscene it applies to (D-315). */
  readonly onSkipRequest?: (cutsceneId: CutsceneId) => void;
  readonly popupTtlMs?: number;
  readonly notificationTtlMs?: number;
  readonly promptTtlMs?: number;
  readonly subtitleTtlMs?: number;
  /** Where refused payloads go. Defaults to `console.warn`. */
  readonly warn?: (message: string) => void;
}

export interface HudState {
  readonly snapshot: () => HudSnapshot;
  /** Bumps on every accepted change — the mount layer's "may I skip this frame" check. */
  readonly revision: () => number;
  /** Drop expired entries. Hosts call this once per rendered frame, like the debug overlay. */
  readonly frame: (nowMs?: number) => void;
  readonly togglePause: () => void;
  readonly setPaused: (paused: boolean) => void;
  readonly showSubtitle: (request: HudSubtitleRequest) => void;
  readonly requestSkip: () => void;
  /** Route an `InputAction` in; only `pause` and `skip` are HUD actions (07 input action set). */
  readonly receiveAction: (action: InputAction) => void;
  readonly dispose: () => void;
}

const HEAT_LEVELS: readonly HeatLevel[] = [0, 1, 2, 3];

export function createHudState(options: HudStateOptions): HudState {
  const now = options.now ?? defaultClock;
  const popupTtlMs = options.popupTtlMs ?? HUD_POPUP_TTL_MS;
  const notificationTtlMs = options.notificationTtlMs ?? HUD_NOTIFICATION_TTL_MS;
  const promptTtlMs = options.promptTtlMs ?? HUD_PROMPT_TTL_MS;
  const subtitleTtlMs = options.subtitleTtlMs ?? HUD_SUBTITLE_TTL_MS;
  const warn = options.warn ?? ((message: string) => console.warn(message));

  let heat = { level: 0 as HeatLevel, capped: false };
  let score = 0;
  let prompt: HudPromptEntry | null = null;
  let popups: readonly HudTransientEntry[] = [];
  let notifications: readonly HudTransientEntry[] = [];
  let subtitle: HudSubtitleEntry | null = null;
  let cutscene: HudCutsceneEntry | null = null;
  let paused = false;
  let revision = 0;
  let nextKey = 1;
  let disposed = false;

  const subscriptions: Unsubscribe[] = [];
  function subscribe<K extends GameEventName>(
    name: K,
    handler: (payload: GameEventPayload<K>) => void,
  ): void {
    subscriptions.push(options.bus.on(name, handler));
  }

  function touch(): void {
    if (disposed) return;
    revision += 1;
    options.onChange?.();
  }

  function pushBounded(
    list: readonly HudTransientEntry[],
    entry: HudTransientEntry,
    max: number,
  ): readonly HudTransientEntry[] {
    const next = [...list, entry];
    return next.length > max ? next.slice(next.length - max) : next;
  }

  // --- heat (D-302) ----------------------------------------------------------------------

  subscribe("heat.changed", (payload) => {
    if (!isHeatLevel(payload.to)) {
      warn(`hud: ignored heat.changed with out-of-range level ${String(payload.to)} (D-302 is 0-3)`);
      return;
    }
    // A new level clears the cap marker: `heat.capped` means "a push past your level was
    // refused", and that goes stale the moment the level moves.
    heat = { level: payload.to, capped: false };
    touch();
  });

  subscribe("heat.capped", (payload) => {
    if (!isHeatLevel(payload.level)) {
      warn(`hud: ignored heat.capped with out-of-range level ${String(payload.level)}`);
      return;
    }
    heat = { level: payload.level, capped: true };
    touch();
  });

  // --- score (06:130 readout + popup) ----------------------------------------------------

  subscribe("score.awarded", (payload) => {
    if (typeof payload.total !== "number" || !Number.isFinite(payload.total)) {
      warn(`hud: ignored score.awarded with non-finite total ${String(payload.total)}`);
      return;
    }
    score = payload.total;
    const points =
      typeof payload.points === "number" && Number.isFinite(payload.points)
        ? Math.round(payload.points)
        : 0;
    if (points !== 0) {
      popups = pushBounded(
        popups,
        { key: nextKey++, text: scorePopupText(points), expiresAtMs: now() + popupTtlMs },
        HUD_MAX_POPUPS,
      );
    }
    touch();
  });

  // --- prank callout (06:131) ------------------------------------------------------------

  subscribe("prank.triggered", (payload) => {
    // D-401 runs five stages and the executor emits one event per stage, so all but `react`
    // would be noise. `react` is the payoff beat — "CROP DUSTED", not "setup".
    if (payload.stage !== "react") return;
    const text = prankLabelFor(payload.prankId);
    const last = notifications[notifications.length - 1];
    if (last !== undefined && last.text === text && last.expiresAtMs > now()) return;
    notifications = pushBounded(
      notifications,
      { key: nextKey++, text, expiresAtMs: now() + notificationTtlMs },
      HUD_MAX_NOTIFICATIONS,
    );
    touch();
  });

    // --- interaction prompt (09:37 #10, 06:129) --------------------------------------------

  subscribe("interaction.prompted", (payload) => {
    // `prompt` is authored copy — `E` to pull the fire alarm — so it is shown verbatim and the
    // HUD never decorates it. There is no cancel event, hence the TTL (Note 7).
    prompt = {
      targetId: payload.targetId,
      contentId: payload.contentId,
      text: payload.prompt,
      expiresAtMs: now() + promptTtlMs,
    };
    touch();
  });

  // --- cutscene skip affordance (D-315, D-316, 09:105) -----------------------------------

  subscribe("cutscene.started", (payload) => {
    cutscene = { cutsceneId: payload.cutsceneId };
    // A cutscene takes the screen: prompts and popups from before it are no longer relevant.
    prompt = null;
    popups = [];
    touch();
  });

  subscribe("cutscene.skipped", (payload) => clearCutscene(payload.cutsceneId, "skipped"));
  subscribe("cutscene.finished", (payload) => clearCutscene(payload.cutsceneId, "finished"));

  function clearCutscene(cutsceneId: CutsceneId, how: "skipped" | "finished"): void {
    if (cutscene === null) return;
    if (cutscene.cutsceneId !== cutsceneId) {
      warn(`hud: ${how} cutscene ${cutsceneId} does not match the running one ${cutscene.cutsceneId}`);
    }
    cutscene = null;
    touch();
  }

  // --- busted (09 #13) ------------------------------------------------------------------

  subscribe("busted.finished", (payload) => {
    // Transient praise and half-finished prompts must not survive a restart of the attempt.
    prompt = null;
    popups = [];
    notifications = [];
    subtitle = null;
    if (payload.heatCleared) {
      // `heatCleared` is the payload saying heat went to zero; the `heat.changed` that follows
      // re-states it, so this is only a guard against a bust that clears heat silently.
      heat = { level: 0, capped: false };
    }
    touch();
  });

  // --- pause / skip / subtitle ----------------------------------------------------------

  function applyPause(next: boolean, requested: boolean): void {
    if (paused === next) return;
    paused = next;
    if (requested) options.onPauseChange?.(next);
    touch();
  }

  function showSubtitle(request: HudSubtitleRequest): void {
    if (request.text.trim() === "") return;
    subtitle = {
      speaker: request.speaker ?? null,
      text: request.text,
      expiresAtMs: now() + (request.ttlMs ?? subtitleTtlMs),
    };
    touch();
  }

  function requestSkip(): void {
    // Skip outside a cutscene is a normal keypress, not a bug — nothing to warn about.
    if (cutscene === null) return;
    options.onSkipRequest?.(cutscene.cutsceneId);
    // The HUD does not clear the cutscene itself: that would be the HUD deciding its own request
    // worked. `cutscene.skipped` clears it (packet Note 2).
  }

  function receiveAction(action: InputAction): void {
    if (action === "pause") {
      applyPause(!paused, true);
    } else if (action === "skip") {
      requestSkip();
    }
  }

  function frame(nowMs: number = now()): void {
    let changed = false;
    const kept = <T extends { expiresAtMs: number }>(current: readonly T[]): readonly T[] => {
      const fresh = current.filter((entry) => entry.expiresAtMs > nowMs);
      if (fresh.length !== current.length) changed = true;
      return fresh;
    };
    popups = kept(popups);
    notifications = kept(notifications);
    if (prompt !== null && prompt.expiresAtMs <= nowMs) {
      prompt = null;
      changed = true;
    }
    if (subtitle !== null && subtitle.expiresAtMs <= nowMs) {
      subtitle = null;
      changed = true;
    }
    if (changed) touch();
  }

  function dispose(): void {
    if (disposed) return;
    disposed = true;
    for (const unsubscribe of subscriptions.splice(0, subscriptions.length)) {
      unsubscribe();
    }
  }

  return {
    snapshot: () => ({ heat, score, prompt, popups, notifications, subtitle, cutscene, paused }),
    revision: () => revision,
    frame,
    togglePause: () => applyPause(!paused, true),
    setPaused: (next) => applyPause(next, false),
    showSubtitle,
    requestSkip,
    receiveAction,
    dispose,
  };
}

function isHeatLevel(value: unknown): value is HeatLevel {
  return HEAT_LEVELS.includes(value as HeatLevel);
}

/** `performance.now()` in a browser, `Date.now()` anywhere else. Both are milliseconds. */
function defaultClock(): number {
  const perf = (globalThis as { performance?: { now?: () => number } }).performance;
  if (perf !== undefined && typeof perf.now === "function") return perf.now();
  return Date.now();
}


