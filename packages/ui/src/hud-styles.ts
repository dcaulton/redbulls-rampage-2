/**
 * UI-001 — the notebook / graffiti skin (D-603, D-608, 06:94-104).
 *
 * It is CSS text rather than a `.css` file so that `apps/web/src/styles.css` (Architecture's)
 * and `content/images/**` (ART-001's) stay untouched; `createDomSurface` injects it once under
 * `HUD_STYLE_ID` and `mountHud` hands it over. ART-001 is expected to replace the whole thing —
 * the class names, the `data-*` hooks and this constant's name are the seam for that.
 *
 * Palette discipline (D-608: "black / yellow Hornet accents only"): paper, ink black, hornet
 * yellow. Heat escalation is drawn by thickening / darkening the marks, never by introducing a
 * red "danger" colour — that would be a third accent, and 06:110-114 puts the game's colour
 * story in black / yellow.
 *
 * Legibility (06:140: "All on-screen text must be high-contrast and legible at 1280x720"): ink
 * on paper is the base contrast pair, and every text-bearing widget declares a type size at or
 * above 18px, which `hud-mount.test.ts` pins. No binary font is fetched; the stack names
 * marker-ish faces if the host has them and falls back to a heavy system sans.
 *
 * Pointer transparency (07:435): `.rbr2-hud` is `pointer-events: none`; only
 * `.rbr2-hud__button` opts back in.
 */

/** Id of the injected `<style>` element; injection is idempotent on this id. */
export const HUD_STYLE_ID = "rbr2-hud-styles";

export const HUD_CSS = `
.rbr2-hud {
  position: fixed;
  inset: 0;
  z-index: 10;
  pointer-events: none;
  color: #14120f;
  font-family: "Permanent Marker", "Rock Salt", "Arial Black", Impact, system-ui, sans-serif;
  font-weight: 700;
  letter-spacing: 0.02em;
  -webkit-font-smoothing: antialiased;
}

.rbr2-hud .rbr2-hud__card {
  background: #f6efdd;
  border: 3px solid #14120f;
  box-shadow: 3px 4px 0 rgba(20, 18, 15, 0.35);
  padding: 8px 14px;
}

.rbr2-hud .rbr2-hud__heat {
  position: absolute;
  top: 18px;
  left: 18px;
  display: flex;
  align-items: center;
  gap: 10px;
  font-size: 20px;
  transform: rotate(-1.2deg);
}

.rbr2-hud .rbr2-hud__heat[data-heat="2"] { background: #ffe9a8; }
.rbr2-hud .rbr2-hud__heat[data-heat="3"] { background: #ffd400; }
.rbr2-hud .rbr2-hud__heat.is-capped { border-width: 5px; }

.rbr2-hud .rbr2-hud__heat__label { letter-spacing: 0.1em; }

.rbr2-hud .rbr2-hud__pips { display: flex; gap: 6px; }

.rbr2-hud .rbr2-hud__pip {
  width: 26px;
  height: 26px;
  border: 3px solid #14120f;
  background: transparent;
}

.rbr2-hud .rbr2-hud__pip.is-filled { background: #ffd400; }

/* D-608 keeps heat monochrome-plus-yellow: level 3 marks are solid ink, not a new hue. */
.rbr2-hud .rbr2-hud__heat[data-heat="3"] .rbr2-hud__pip.is-filled { background: #14120f; }

.rbr2-hud .rbr2-hud__score {
  position: absolute;
  top: 18px;
  right: 18px;
  font-size: 34px;
  line-height: 1;
  transform: rotate(1deg);
}

.rbr2-hud .rbr2-hud__score__label {
  display: block;
  font-size: 18px;
  letter-spacing: 0.14em;
}

/* Tabular figures keep the total from jittering sideways as digits change width. */
.rbr2-hud .rbr2-hud__score__total {
  display: block;
  font-variant-numeric: tabular-nums;
}

.rbr2-hud .rbr2-hud__popups {
  position: absolute;
  top: 38%;
  left: 0;
  right: 0;
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 4px;
  font-size: 30px;
}

.rbr2-hud .rbr2-hud__popup {
  color: #14120f;
  text-shadow: 0 0 8px #f6efdd, 2px 2px 0 #ffd400;
}

.rbr2-hud .rbr2-hud__notifications {
  position: absolute;
  top: 96px;
  left: 0;
  right: 0;
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 4px;
  font-size: 22px;
}

.rbr2-hud .rbr2-hud__notification {
  background: #14120f;
  color: #ffd400;
  padding: 4px 12px;
  transform: rotate(-0.6deg);
}

.rbr2-hud .rbr2-hud__prompt {
  position: absolute;
  bottom: 104px;
  left: 0;
  right: 0;
  display: flex;
  justify-content: center;
  font-size: 28px;
}

.rbr2-hud .rbr2-hud__prompt__text {
  background: #f6efdd;
  border-bottom: 4px solid #ffd400;
  padding: 4px 16px;
}

.rbr2-hud .rbr2-hud__subtitle {
  position: absolute;
  bottom: 40px;
  left: 0;
  right: 0;
  display: flex;
  justify-content: center;
  font-size: 24px;
}

.rbr2-hud .rbr2-hud__subtitle__text {
  background: rgba(20, 18, 15, 0.82);
  color: #f6efdd;
  padding: 4px 14px;
  max-width: 70%;
}

.rbr2-hud .rbr2-hud__pause {
  position: absolute;
  top: 0;
  bottom: 0;
  left: 0;
  right: 0;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 18px;
  background: rgba(246, 239, 221, 0.86);
}

.rbr2-hud .rbr2-hud__pause__title { font-size: 56px; transform: rotate(-2deg); }

.rbr2-hud .rbr2-hud__skip {
  position: absolute;
  right: 18px;
  bottom: 40px;
  display: flex;
  flex-direction: column;
  align-items: flex-end;
  gap: 6px;
  font-size: 18px;
}

.rbr2-hud .rbr2-hud__skip__title {
  letter-spacing: 0.14em;
  opacity: 0.75;
}

/* D-316: skipping is a mid-cutscene affordance, so the resume action stays the loud one. */
.rbr2-hud .rbr2-hud__button--resume { font-size: 28px; }

.rbr2-hud .rbr2-hud__button--skip {
  background: #f6efdd;
  font-size: 20px;
  padding: 6px 16px;
}

.rbr2-hud .rbr2-hud__button {
  pointer-events: auto;
  font: inherit;
  font-size: 24px;
  color: #14120f;
  background: #ffd400;
  border: 3px solid #14120f;
  box-shadow: 3px 4px 0 rgba(20, 18, 15, 0.5);
  padding: 8px 22px;
  cursor: pointer;
}

.rbr2-hud .rbr2-hud__button:focus-visible {
  outline: 4px solid #14120f;
  outline-offset: 3px;
}

.rbr2-hud .is-hidden { display: none; }
`;
