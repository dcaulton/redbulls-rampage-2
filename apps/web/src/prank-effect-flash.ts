/**
 * PRNK-005 — the one visible effect `prank.fire_alarm` produces, and the layer it is painted on.
 *
 * The packet's rule (`docs/ws7/01_sequence.md:134-145`) is a limit, not a menu: of a full-screen flash, a subtitle or
 * toast, and a highlight on the prop entity, "pick one, do not do all" — and name whatever is picked in a constant.
 * The three were scored against the wave's own ask, which is in its title (`docs/ws7/README.md:1`: make the
 * foundation observable) and in its gap table (`docs/ws7/README.md:29`: the prank payoff today is "executor, two
 * records, heat/score wiring, alarm blink"):
 *
 * - **prop highlight** is out because the shell has no way to ask for one. `PrankDefinition.effectSteps`
 *   (`packages/game-core/src/pranks/definition.ts:120`) carries ids, not looks, and this alarm's only `vfx.` step is
 *   `vfx.steam_burst`, which `prank-wiring.ts:242` already forwards to the renderer as a world-space cue. A per-prop
 *   emissive or scale modifier exists in neither that record nor `IRenderer` (`packages/shared/src/renderer.ts:327`),
 *   so inventing one is a shared-contract change — Architecture's to make (D-813), not a shell's to fake.
 * - **subtitle** is out because the words belong to the UI package (`docs/context/07_TECH_ARCHITECTURE.md:52` files
 *   "subtitles" under `ui/`), and because the alarm's record has nothing to say: `fire_alarm.json` authors a display
 *   name, step ids and a heat delta, and no line of copy. Writing "Fire alarm pulled" here would be the shell
 *   inventing content.
 * - **flash** is what ships: a bounded, full-frame wash the shell owns end to end, keyed by a named effect id this
 *   module and the alarm's wiring agree on, so the same layer serves the next prank that wants one.
 *
 * **The effect is named.** `FIRE_ALARM_FLASH_EFFECT_ID` is the id this module shows when the fire alarm's effect
 * stage runs, and it is the id a test asserts. The order's falsifier — "the alarm fires and nothing appears to
 * happen beyond numeric overlay changes" — is only closable if something on screen answers to a name, so a human can
 * point at one line of code and say which effect that is.
 *
 * **This module draws; it never decides when.** The window's length and its start/end belong to
 * `fire-alarm-wiring.ts`, which already owns the alarm's clock, the prop lamp and the sustained bell, and is pumped
 * with boot's game-time delta so a cutscene or a pause stops this wash on the same frame it stops the bell
 * (`fire-alarm-wiring.ts:20-23` explains why the clock is fed in rather than read). A port that timed itself would
 * be a second clock for one alarm.
 *
 * **Nothing is registered.** No `FixedLoopSystem`, no event subscription, no handle field, no `packages/shared/**`
 * type. The layer arrives through `BootOptions.prankEffectRoot` the way AUTH-004's chip arrived through
 * `BootOptions.authorityCueRoot`, which keeps the pin `fire-alarm-wiring.ts:17` points at intact — `boot.test.ts:889`
 * asserts the fixed loop holds exactly eight systems, and a ninth would fail a test this packet does not own.
 */

/**
 * The fire alarm's flash, as a named effect.
 *
 * It follows the effect-id shape the pack already uses for the alarm's other stages — `cue.fire_bell_loop` and
 * `vfx.steam_burst` in `packages/content/json/pranks/fire_alarm.json` — under a namespace this packet owns
 * (`prank_effect`) rather than one that would collide with the pack's `cue.` / `vfx.` ids. The id, not a colour or a
 * boolean, is what crosses between the alarm's wiring and this layer: a caller says *which effect* it wants and this
 * module decides what that looks like.
 */
export const FIRE_ALARM_FLASH_EFFECT_ID = "prank_effect.fire_alarm_flash";

/**
 * How long the wash holds: **300 ms** of game time.
 *
 * Nothing in the pack authors it — `fire_alarm.json` carries a step list and a heat delta, and a grep of
 * `packages/content/json` for `duration` returns nothing (the same gap `fire-alarm-wiring.ts:57-60` records for the
 * ten-second ring). So it is stated here, next to the thing it times, and it is short on purpose: the alarm's *state*
 * is the ten-second ring, and a wash that lasted that long would be a screen tint rather than an "oh no" moment. The
 * value is a `flashDurationMs` option on the wiring for exactly the reason `durationMs` is one there — the day a pack
 * grows a duration field, the caller passes it and neither module changes.
 */
export const FIRE_ALARM_FLASH_MS = 300;

/** Fully opaque at peak. The layer's `opacity` is the only property that decides whether the player sees it. */
export const PRANK_EFFECT_FLASH_PEAK_OPACITY = "1";

/** Fully transparent at rest — which is also how the layer starts up, so a boot that never alarms shows nothing. */
export const PRANK_EFFECT_FLASH_DARK_OPACITY = "0";

/** Marks the element this module paints, so a mount that runs twice reuses the layer instead of stacking a second one. */
export const PRANK_EFFECT_FLASH_LAYER_ATTRIBUTE = "prankEffectFlashLayer";

/** The dataset key the currently-showing effect id lives under; empty string means the layer is dark. */
export const PRANK_EFFECT_FLASH_EFFECT_KEY = "prankEffectId";

/**
 * What each named effect looks like. One table, so the id stays the only thing a caller has to know.
 *
 * The alarm's wash is the warm white of an incandescent hallway at full tilt rather than the alarm's own red: the
 * prop lamp is already red and blinking at 1 Hz (`fire-alarm-wiring.ts:53-62`), and a red wash over a red lamp reads
 * as one bigger red thing. A warm wash over the whole frame reads as the room reacting.
 */
export const PRANK_EFFECT_FLASH_COLOURS: Readonly<Record<string, string>> = {
  [FIRE_ALARM_FLASH_EFFECT_ID]: "#fff3e0",
};

/** The colour for an effect the table does not know — neutral, so an unstyled id still shows rather than silently not. */
export const PRANK_EFFECT_FLASH_FALLBACK_COLOUR = "#f8fafc";

/** The wash colour for a named effect, falling back to the neutral one rather than to nothing. */
export function prankEffectFlashColour(effectId: string): string {
  return PRANK_EFFECT_FLASH_COLOURS[effectId] ?? PRANK_EFFECT_FLASH_FALLBACK_COLOUR;
}

/** The subset of an element's inline style this module writes. `HTMLElement` satisfies it; a fake can too. */
export interface PrankEffectFlashStyle {
  background: string;
  opacity: string;
  position: string;
  inset: string;
  pointerEvents: string;
  zIndex: string;
}

/** The subset of an element this module paints — style plus the dataset slot the effect id is reported under. */
export interface PrankEffectFlashLayer {
  readonly style: PrankEffectFlashStyle;
  dataset: Record<string, string | undefined>;
}

/**
 * Give a DOM node the shape of a flash layer: full-frame, above the world, click-through, dark.
 *
 * Placement is here rather than in `main.ts` so the three facts that make the effect *visible and harmless* — it
 * covers the viewport, it paints over the world, and it swallows no input — live in the file a test can reach.
 * `index.html` and `styles.css` are touched by neither this file nor `main.ts` — `main.ts:92-97`'s `mountAuthorityCue`
 * note is the precedent for a shell element that lives in code rather than in the markup. The
 * z-index sits under AUTH-004's chip (75) and `#interaction-prompt` (80) on purpose: the flash is the room, not the
 * chrome, and a wash that hid DEV-001's panel would cost the panel its reason for existing.
 */
export function stylePrankEffectFlashLayer(layer: PrankEffectFlashLayer): void {
  layer.style.position = "fixed";
  layer.style.inset = "0";
  layer.style.pointerEvents = "none";
  layer.style.zIndex = "60";
  layer.style.background = PRANK_EFFECT_FLASH_FALLBACK_COLOUR;
  layer.style.opacity = PRANK_EFFECT_FLASH_DARK_OPACITY;
}

/** What the layer is showing right now, read off the DOM rather than from a copy kept in memory. */
export interface PrankEffectFlashState {
  /** Whether the wash is up. True only at peak opacity. */
  readonly lit: boolean;
  /** The effect id on the layer, or `""` when it is dark. */
  readonly effectId: string;
}

/** Read the layer back. A test or a future overlay asks this instead of trusting a caller's word. */
export function prankEffectFlashState(layer: PrankEffectFlashLayer): PrankEffectFlashState {
  return {
    lit: layer.style.opacity === PRANK_EFFECT_FLASH_PEAK_OPACITY,
    effectId: layer.dataset[PRANK_EFFECT_FLASH_EFFECT_KEY] ?? "",
  };
}

/**
 * Raise the wash for a named effect.
 *
 * The colour is written with the opacity rather than after it so a repaint cannot land half-applied: a layer that
 * reached peak opacity in whatever colour the *previous* effect used is the kind of bug only visible in a browser,
 * and this module will never be eyeballed in one (PRNK-005 F-3).
 */
export function showPrankEffectFlash(layer: PrankEffectFlashLayer, effectId: string): void {
  layer.style.background = prankEffectFlashColour(effectId);
  layer.dataset[PRANK_EFFECT_FLASH_EFFECT_KEY] = effectId;
  layer.style.opacity = PRANK_EFFECT_FLASH_PEAK_OPACITY;
}

/** Drop the wash and forget which effect it was. Painting dark is idempotent, so an early `hide()` is harmless. */
export function hidePrankEffectFlash(layer: PrankEffectFlashLayer): void {
  layer.dataset[PRANK_EFFECT_FLASH_EFFECT_KEY] = "";
  layer.style.opacity = PRANK_EFFECT_FLASH_DARK_OPACITY;
}

/**
 * The seam the alarm's wiring holds: show a named effect, then hide it.
 *
 * Deliberately smaller than what a prank might want. Another visible effect Wave 7 might reach for — a subtitle, a
 * prop pulse, a tint — is served by widening this port or by adding a sibling module, and neither change may move
 * *when* it happens: that stays with the module that owns the prank's clock.
 */
export interface PrankEffectFlashPort {
  /** Raise the wash for `effectId` until the caller calls {@link PrankEffectFlashPort.hide}. */
  show(effectId: string): void;
  /** Put the wash down. */
  hide(): void;
}

/** An error's message, or its shape when it has none — so a report line never reads `undefined`. */
function errorText(error: unknown): string {
  return error instanceof Error && error.message !== "" ? error.message : String(error);
}

/**
 * Build the port over a layer, reporting rather than throwing.
 *
 * This is the discipline the rest of the directory runs on — `fire-alarm-wiring.ts:570-583` catches around a bell
 * voice it does not own, and `renderer-setup.ts:1157` paints the authority chip into an element the caller chose —
 * because the caller is a frame
 * loop. One throw out of a decorative layer would take the fixed loop down with it, and DEV-001's panel would then be
 * reporting a dead game instead of a broken wash. A layer that cannot be written is a wash that did not happen, said
 * out loud once, and the alarm keeps its lamp, its bell and its heat gate.
 */
export function createPrankEffectFlashPort(
  layer: PrankEffectFlashLayer,
  options: { readonly report?: (line: string) => void } = {},
): PrankEffectFlashPort {
  const report = options.report ?? ((): void => {});
  return {
    show(effectId: string): void {
      try {
        showPrankEffectFlash(layer, effectId);
      } catch (error) {
        report(`prank effect flash would not show (${effectId}): ${errorText(error)}`);
      }
    },
    hide(): void {
      try {
        hidePrankEffectFlash(layer);
      } catch (error) {
        report(`prank effect flash would not hide: ${errorText(error)}`);
      }
    },
  };
}

