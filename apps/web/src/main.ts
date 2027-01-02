import {
  SHIPPED_BARKS,
  SHIPPED_CUES,
  SHIPPED_CUTSCENES,
  SHIPPED_ZONES,
  SHIPPED_PROPS,
  SHIPPED_CHARACTERS,
  SHIPPED_PRANKS,
} from "@rbr2/content";
import { createDomSurface } from "@rbr2/ui";
import { boot, type GameHandle } from "./boot";
import { attachDebugPanel, type DebugPanelControls } from "./debug-panel";
import { debugSliceSummary } from "./debug-slice";
import { debugPlayCutscene } from "./cutscene-trigger";
import { formatDevFlags, parseDevFlags } from "./dev-flags";
import { fatalNoticeFor } from "./fatal-screen";
import { PRANK_EFFECT_FLASH_LAYER_ATTRIBUTE, stylePrankEffectFlashLayer } from "./prank-effect-flash";
import type { QualityTier } from "@rbr2/shared";

/**
 * Composition root.
 *
 * apps/web is the only place that knows which concrete adapters exist
 * (07: "apps/web wires together: renderer backend selection, audio
 * user-gesture gate, save adapter selection").
 */

interface DomRefs {
  readonly canvas: HTMLCanvasElement;
  readonly uiRoot: HTMLElement;
  readonly debugRoot: HTMLElement;
  readonly rendererNotice: HTMLElement;
  readonly bootScreen: HTMLElement;
  readonly bootStatus: HTMLElement;
  readonly errorScreen: HTMLElement;
  readonly errorDetail: HTMLElement;
  readonly errorDiags: HTMLUListElement;
  readonly cutsceneOverlay: HTMLElement;
  readonly cutsceneFade: HTMLElement;
  readonly inputVeil: HTMLElement;
}

function requireDom(): DomRefs {
  const get = <T extends HTMLElement>(id: string): T => {
    const el = document.getElementById(id);
    if (!el) throw new Error(`Missing required element #${id}`);
    return el as T;
  };
  return {
    canvas: get<HTMLCanvasElement>("game-canvas"),
    uiRoot: get("ui-root"),
    debugRoot: get("debug-root"),
    // The element's id/class are Architecture's (`stub-notice`, from ARCH-001's placeholder
    // banner — D-816 note 3 keeps index.html and styles.css theirs). RNDR-001b only fills its
    // content, which D-816 note 5 makes ours; the rename to a renderer-shaped name is PR feedback
    // for Architecture, not a change to slip in here.
    rendererNotice: get("stub-notice"),
    bootScreen: get("boot-screen"),
    bootStatus: get("boot-status"),
    errorScreen: get("error-screen"),
    errorDetail: get("error-detail"),
    errorDiags: get("error-diags"),
    // CUT-002 — the three layers `cutscene-screen.ts` paints. boot's own deps make all three optional,
    // and that optionality is for the headless harness (`boot.test.ts` has no document); the shipped page
    // is a different case. Here they are required: markup that lost `#input-veil` would play the
    // `setCamera close` shot with the wheel and the orbit still live, and markup that lost the card would
    // play a BUSTED beat with nothing on screen — both silent, neither one anything the player reports
    // before the next packet. A missing node is a fatal boot line naming the id instead.
    cutsceneOverlay: get("cutscene-overlay"),
    cutsceneFade: get("cutscene-fade"),
    inputVeil: get("input-veil"),
  };
}

/**
 * The save-error line under the one-line overlay.
 *
 * `index.html` is Architecture-owned and untouched by this packet, so it has no element
 * for the second line `formatDebugOverlayError` produces. The shell creates one as a
 * child of `#debug-root` instead: the panel's `hidden` flag then governs both lines
 * together, and a later ARCH packet can lift it into the markup without touching boot.
 */
function mountSaveErrorLine(debugRoot: HTMLElement): HTMLElement {
  const existing = debugRoot.querySelector("#debug-error");
  if (existing instanceof HTMLElement) return existing;
  const line = document.createElement("p");
  line.id = "debug-error";
  line.className = "debug-error";
  line.textContent = "none";
  debugRoot.appendChild(line);
  return line;
}

/**
 * The authority chip — the state word in the top-right corner, on the colour that means it (AUTH-004, D-803).
 *
 * Built here rather than added to `index.html`/`styles.css` because those two are Architecture-owned (D-815: a
 * web-app PR touches neither), and this is precisely the piece of chrome a shell is meant to own: a developer
 * readout no gameplay system reads. `mountSaveErrorLine` above is the same trick for the same reason.
 *
 * The element carries only placement; {@link writeAuthorityCue} in `renderer-setup.ts` owns the text and the
 * colours, so the state→colour table lives once, next to the patrol readout that feeds it. `pointer-events: none`
 * because it sits over the play space and must never eat a click meant for the canvas; `aria-live="polite"` so a
 * screen reader hears the state *change* — safe because the writer leaves the DOM alone when the fact has not
 * changed, which is what keeps this an announcement rather than a per-frame shout. z-index 75 puts it under
 * `#interaction-prompt` (80) and the modals, above the world.
 */
function mountAuthorityCue(): HTMLElement {
  const existing = document.getElementById("authority-cue");
  if (existing !== null) return existing;
  const chip = document.createElement("div");
  chip.id = "authority-cue";
  chip.setAttribute("aria-live", "polite");
  Object.assign(chip.style, {
    position: "fixed",
    top: "0",
    right: "0",
    padding: "4px 8px",
    font: "600 12px/1.4 ui-monospace, SFMono-Regular, Menlo, monospace",
    borderBottomLeftRadius: "6px",
    zIndex: "75",
    pointerEvents: "none",
  });
  document.body.appendChild(chip);
  return chip;
}

/**
 * The crowd presence chip — "are the crowd the panel counts actually being drawn?" (CRWD-004).
 *
 * Built here for {@link mountAuthorityCue}'s reason: `index.html` and `styles.css` are Architecture's (that
 * function's note is the precedent), and a developer readout no gameplay system reads is exactly the chrome a
 * shell owns. It sits directly under the authority chip rather than in a new corner, because the two are read as
 * one pair — a state word and a presence claim — and two chips in the same corner stack into one readout.
 *
 * The element carries only placement; {@link writeCrowdCue} in `renderer-setup.ts` owns the text and the colours,
 * so the "drawn / not drawn / waiting / none" table lives once, beside the crowd line that feeds it.
 * `pointer-events: none` for the authority chip's reason. `aria-hidden` rather than `aria-live`, the way
 * PRNK-005's flash layer is: the writer refreshes the count every rendered frame, so announcing it would be a
 * per-frame shout rather than the change-announcement AUTH-004's chip gets from leaving the DOM alone.
 */
function mountCrowdCue(): HTMLElement {
  const existing = document.getElementById("crowd-cue");
  if (existing !== null) return existing;
  const chip = document.createElement("div");
  chip.id = "crowd-cue";
  chip.setAttribute("aria-hidden", "true");
  Object.assign(chip.style, {
    position: "fixed",
    top: "28px",
    right: "0",
    padding: "4px 8px",
    font: "600 12px/1.4 ui-monospace, SFMono-Regular, Menlo, monospace",
    borderBottomLeftRadius: "6px",
    zIndex: "74",
    pointerEvents: "none",
  });
  document.body.appendChild(chip);
  return chip;
}

/**
 * The screen flash — the fire alarm's one visible effect (PRNK-005, `docs/ws7/01_sequence.md:134-145`).
 *
 * Built here for `mountAuthorityCue`'s reason, stated twice now because it is how this app gains chrome: `index.html`
 * and `styles.css` are Architecture's (that function's note is the precedent), and a prank effect is exactly the
 * piece of chrome a shell is meant to own. The element carries only the marker and whatever
 * `stylePrankEffectFlashLayer` gives it — the colour, the timing and the effect's name all live in
 * `prank-effect-flash.ts` and `fire-alarm-wiring.ts`, so a second prank that wants a wash needs no mount of its own.
 *
 * It is `aria-hidden` rather than `aria-live`: a full-frame wash is atmosphere, and a screen reader announcing
 * "flash" on every pulled alarm would be noise where AUTH-004's chip announces a fact. `pointer-events: none` and
 * z-index 60 are that module's decision for the same reason.
 */
function mountPrankEffectFlashLayer(): HTMLElement {
  const existing = document.querySelector(`[${PRANK_EFFECT_FLASH_LAYER_ATTRIBUTE}]`);
  if (existing instanceof HTMLElement) return existing;
  const layer = document.createElement("div");
  layer.id = "prank-effect-flash";
  layer.dataset[PRANK_EFFECT_FLASH_LAYER_ATTRIBUTE] = "";
  layer.setAttribute("aria-hidden", "true");
  stylePrankEffectFlashLayer(layer);
  document.body.appendChild(layer);
  return layer;
}

/**
 * Dev-only boot flags (`?renderer=`, `?quality=`, `?debug=`) are parsed in dev-flags.ts, which
 * a test can reach; `main.ts` runs `main()` on import, so nothing defined here can be.
 */

function showFatal(dom: DomRefs, error: unknown): void {
  dom.bootScreen.hidden = true;
  dom.errorScreen.hidden = false;

  // The copy — including the 07:399 "do not pretend the game is running" wording —
  // is decided in fatal-screen.ts so it is unit-testable without a DOM.
  const notice = fatalNoticeFor(error);
  dom.errorDetail.textContent = notice.detail;
  dom.errorDiags.replaceChildren(
    ...notice.diagnostics.map((text) => {
      const li = document.createElement("li");
      li.textContent = text;
      return li;
    }),
  );

  console.error("[rbr2] fatal boot error", error);
}

function mountResizeHandler(canvas: HTMLCanvasElement, handle: GameHandle): () => void {
  const apply = (): void => {
    const dpr = Math.min(globalThis.devicePixelRatio || 1, 2);
    const width = canvas.clientWidth;
    const height = canvas.clientHeight;
    canvas.width = Math.max(1, Math.floor(width * dpr));
    canvas.height = Math.max(1, Math.floor(height * dpr));
    // Through the handle, not `handle.renderer`: the handle remembers the surface, so a
    // renderer rebuilt after a device loss (boot.ts, D-714) comes up at the size the window
    // already is instead of at whatever size a fresh adapter defaults to.
    handle.resize(width, height, dpr);
  };
  apply();
  globalThis.addEventListener("resize", apply);
  return () => globalThis.removeEventListener("resize", apply);
}

/** The `reason` tag every heat write from the panel is logged with — the audit trail, as for the toggle. */
const HEAT_WRITE_REASON = "debug.panel";

/** The `reason` tag every score award from the panel is logged with. */
const SCORE_WRITE_REASON = "debug.panel";

/**
 * DEV-001: the debug panel's whole view of the game, built from a booted handle.
 *
 * Every control forwards to something `boot.ts` already owns, which is the point: the panel does not keep
 * its own heat number, it moves `HeatSystem`. `setHeat` therefore clears before adding, because `addHeat` is
 * the only public way to move the accumulator and a typed value has to land *on* that number rather than
 * beside it. Score keeps the sign the panel typed — `award` already decides what a number means (a negative
 * lands, zero is a no-op), so the shell adds no filter of its own.
 *
 * The prank row forwards to {@link GameHandle.debugFirePrank}, the one debug-only seam into the executor, and
 * forwards its one-line verdict *unchanged*: `boot.ts` owns translating a `PrankStartResult` into printable
 * text, so no executor type crosses into the panel and a refusal reaches the row already worded. When the
 * handle carries no such seam the row reports `refused: not_wired (…)` rather than pretending a prank ran.
 *
 * No `storage` is handed over: the panel reads `globalThis.localStorage` itself, because the parked position
 * is dev chrome and not save state — it lives under `rbr2.debugPanel.position`, outside the save envelope.
 *
 * Exported and separate from `main()` for the same reason `dev-flags.ts` and `fatal-screen.ts` exist:
 * `main.ts` runs `main()` on import, so a helper defined inside it is unreachable from a test.
 */
export function debugPanelControlsFor(handle: GameHandle): DebugPanelControls {
  return {
    heat: () => handle.heat.value,
    setHeat: (value: number) => {
      handle.heat.clearHeat(HEAT_WRITE_REASON);
      // `addHeat` of a negative is what `clearHeat` already does better, and D-310's reset emits its own
      // event; a "set to 0" therefore means "clear", not "add the negative of nothing".
      if (value > 0) handle.heat.addHeat(value, HEAT_WRITE_REASON);
    },
    clearHeat: () => {
      handle.heat.clearHeat(HEAT_WRITE_REASON);
    },
    score: () => handle.score.value(),
    awardScore: (points: number) => {
      handle.score.award(points, SCORE_WRITE_REASON);
    },
    prankIds: () => (handle.debugPrankDefinitions?.() ?? []).map((definition) => definition.id),
    firePrank: (prankId: string): string => {
      const fire = handle.debugFirePrank;
      // A build whose boot returned a handle without the debug seam cannot start a prank; the row says so in
      // the same shape as every other refusal instead of reporting a run that never started.
      if (fire === undefined) return `refused: not_wired (${prankId})`;
      return fire(prankId);
    },
    // AUTH-004 (D-803): the authority row forwards the handle's debug seam, and — exactly as `firePrank` does —
    // each of the three answers for a missing seam in the row's own words instead of throwing: `main.ts` cannot
    // know whether the boot that produced this handle was built with it. Nothing is decided here — the state list,
    // the current readout and the verdict all come from `boot.ts`, so the panel and the corner chip can never
    // disagree about what state the game is in.
    authorityStates: () => handle.debugAuthorityStates?.() ?? [],
    authorityState: () => handle.debugAuthorityState?.() ?? "authority not reported",
    forceAuthorityState: (state: string): string =>
      handle.debugForceAuthorityState?.(state) ?? `refused: not_wired (${state})`,
    // LOOP-001: the whole slice forwarded, exactly as `firePrank` and `forceAuthorityState` forward theirs. Nothing
    // is decided or ordered here — the stages, what each one asks and what each one refused all come back worded from
    // `debug-slice.ts`, so the panel row and the overlay can never disagree about how far the loop actually got.
    runSlice: (): string => debugSliceSummary(handle),
    // CUT-004 (D-A05): the cutscene row, forwarded the same way `firePrank` forwards its seam. The id list is the
    // manager's own `list()` rather than a name written here, so `cutscene.pause_catch` appears on the panel because
    // the pack authored it, and the verdict comes from `cutscene-trigger.ts` — which asks `request()` and words the
    // manager's answer. No refusal rule, no replay bookkeeping, no second trigger path lives in this file.
    cutsceneIds: () => handle.cutscene.list(),
    playCutscene: (cutsceneId: string): string => debugPlayCutscene(handle.cutscene, cutsceneId),
    statusLines: () => [
      `heat ${handle.heat.value} (${handle.heat.level})`,
      `score ${handle.score.value()}`,
      `patrol ${handle.patrol.live ? handle.patrol.state : "none"}`,
      // The full authority readout, refreshed on the panel's own poll rather than on click — the chip is the
      // at-a-glance version, this is the one that names the body and which leg of the route it is on.
      `authority ${handle.debugAuthorityState?.() ?? "not reported"}`,
      // CRWD-004: boot's words, not a second formatting of `crowd.snapshot()` beside them. The row used to print
      // `crowd 0 of 0 · 0 bodies · 0 bumps` for a zone that authored nobody and `crowd 0 of 6 · …` for one whose
      // students had not arrived, which asked the reader to tell "never" from "not yet" out of two integers. It
      // now says `crowd: none authored for zone.x`, `crowd: 0 of 6 (waiting)` or `crowd: 2 of 6 · 3 bodies` — the
      // same `crowdPresenceLine` the `crowd:` overlay segment prints, so the two readouts cannot drift, and the
      // count in it stays `snapshot().live` rather than becoming a panel-side tally.
      `crowd: ${handle.debugCrowdStatus()}`,
    ],
  };
}

async function main(): Promise<void> {
  const dom = requireDom();
  const flags = parseDevFlags(location.search);
  // The line exists before boot so `boot()` can already print the save status it is
  // about to read. The panel itself stays hidden until boot resolves `settings.showDebugOverlay` against the
  // `?debug=` default — CORE-003 moved that decision into `boot()`, where the loaded envelope can outrank the flag.
  const saveErrorLine = mountSaveErrorLine(dom.debugRoot);
  dom.debugRoot.hidden = true;
  // AUTH-004: the corner chip exists before boot for the same reason the save-error line does — boot paints it from
  // the first rendered frame, and an element created after `boot()` resolved would leave the opening beats blank.
  const authorityCue = mountAuthorityCue();
  // PRNK-005: the flash layer exists before boot for the same reason — an alarm pulled on the opening beat must have
  // something to paint on, and a layer appended after `boot()` resolved would let the first ring flash nothing.
  const prankEffectLayer = mountPrankEffectFlashLayer();
  // CRWD-004: the crowd chip exists before boot for the same reason — the first rendered frame already has a
  // crowd to make a presence claim about, and a chip appended after `boot()` resolved would leave the release
  // schedule unwatched from the only seat that can see it.
  const crowdCue = mountCrowdCue();

  try {
    const handle = await boot({
      canvas: dom.canvas,
      overlayRoot: dom.uiRoot,
      // The HUD's host (07:435 `#ui-root`). `overlayRoot` above stays as ARCH-001's generic slot;
      // from UI-001 the same element is wrapped in a `HudSurface` port, which is the only way the
      // HUD reaches the DOM — `packages/ui` never touches `document` itself, which is what lets its
      // tests run in `node` (UI-001 Note 5). The HUD's per-frame expiry runs inside boot's frame
      // pump (`boot.ts`, `onFrame`), so the shell only supplies the host.
      hudSurface: createDomSurface(dom.uiRoot),
      // CUT-001: the shipped cutscene records — 07 "Boot sequence" step 1 ("Load content") as far as
      // the shell goes. `boot()` hands them to the cutscene runtime's parser, which reports and drops
      // anything it cannot read rather than letting one bad timeline stop the sim from coming up.
      cutsceneDefinitions: SHIPPED_CUTSCENES,
      // CUT-002: the layer the timeline paints — the card `panel busted` asks for, the dim `fadeOut`
      // switches on, and the veil that holds the pointer down for the length of the shot. `boot()` builds
      // `cutscene-screen.ts` from these three and nothing else; the module never reaches for `document`.
      cutsceneOverlay: dom.cutsceneOverlay,
      cutsceneFade: dom.cutsceneFade,
      inputVeil: dom.inputVeil,
      contentZones: SHIPPED_ZONES,
      contentProps: SHIPPED_PROPS,
      contentCharacters: SHIPPED_CHARACTERS,
      // PRNK-002 (D-745): the pack's prank records, handed over as raw records like the four above; `boot()` parses
      // each with `parsePrankDefinition` and registers what survives.
      contentPranks: SHIPPED_PRANKS,
      // BARK-001 (D-753): the sounds those prank records name. They are not parsed — a bark or cue record is already
      // an address (`assetId ?? id`) plus mix intent (`bus`), so `boot()` hands them straight to the prank audio
      // dispatcher, which reads them by id when the executor publishes an effect or reaction beat.
      contentBarks: SHIPPED_BARKS,
      contentCues: SHIPPED_CUES,
      debugRoot: dom.debugRoot,
      debugErrorRoot: saveErrorLine,
      // AUTH-004 (D-803): the element boot paints the authority state onto, every rendered frame.
      authorityCueRoot: authorityCue,
      // PRNK-005: the layer the fire alarm's named screen flash is painted on. `boot()` builds the port and
      // hands it to the alarm's wiring, so the debug panel's fire button and the in-game prompt light the same element
      // through the same code path — the packet's exit gate, decided by there being only one path to take.
      prankEffectRoot: prankEffectLayer,
      // CRWD-004: the element boot paints the crowd presence chip on every rendered frame — the pair to the
      // `crowd:` status row above, and the only readout that answers "is it drawing them?" from the render path
      // rather than from the sim.
      crowdCueRoot: crowdCue,
      rendererNoticeRoot: dom.rendererNotice,
      ...(flags.forceBackend !== undefined ? { forceBackend: flags.forceBackend } : {}),
      ...(flags.requestedQualityTier !== undefined
        ? { requestedQualityTier: flags.requestedQualityTier }
        : {}),
      ...(flags.qualityAuto ? { qualityAuto: true } : {}),
      // RNDR-004: `?cam=` reaches the rig as its initial framing, through boot's priority chain
      // (flag > saved > `over_shoulder`) rather than straight into the adapter — a flag that bypassed the
      // chain would also have to be un-rememberable, and `?quality=` already showed why that is wrong.
      ...(flags.requestedCameraFraming !== undefined
        ? { requestedCameraFraming: flags.requestedCameraFraming }
        : {}),
      // CORE-003: `?debug=` is the *default* for the debug panel, not its state. `boot()` resolves it against
      // `settings.showDebugOverlay` once the envelope is loaded — the saved setting wins in both directions — and
      // owns `#debug-root`'s visibility from that point on, including the Backquote toggle. The shell stops here so
      // there is exactly one writer of that attribute after boot.
      showDebugDefault: flags.showDebugDefault,
    });

    const unbindResize = mountResizeHandler(dom.canvas, handle);
    // DEV-001: the parkable panel, mounted into the same `#debug-root` boot writes its overlay line to.
    // Here rather than inside `boot()` because it is shell chrome that needs the finished handle — heat,
    // score, the executor's registered records, the save service — and `boot()` must stay free of panel
    // markup. Visibility remains boot's decision alone: the panel never touches `debugRoot.hidden`, so
    // Backquote still hides the controls together with the overlay line they sit beside.
    attachDebugPanel(dom.debugRoot, debugPanelControlsFor(handle));
    dom.bootScreen.hidden = true;

    // `#renderer-notice` belongs to boot now — it carries the D-714 device-loss story and stays
    // hidden unless the renderer has something to say. ARCH-001's placeholder notice retires with
    // this line: a canvas that paints nothing is no longer the expected state. What the shell
    // still prints is the flag record, because a flag that was typed and then ignored has to read
    // as a mistake rather than as a success.
    if (flags.notes.length > 0) {
      console.warn("[rbr2] boot flags", formatDevFlags(flags));
    }

    const stop = handle.start();
    globalThis.addEventListener("beforeunload", () => {
      stop();
      unbindResize();
      // 03_CORE_LOOP.md "Save system": pending saves flush on tab close. `flush()`
      // returns a promise a `beforeunload` handler cannot await, but the localStorage
      // adapter's `setItem` runs synchronously inside it, so the bytes are in storage by
      // the time this handler returns — nothing to await, and nothing to lose.
      void handle.save.flush();
      handle.dispose();
    });

    // Recorded at startup per D-704; the debug overlay and any telemetry read this.
    // Line-scoped exception: no-console exists to catch leftover debug logging, and
    // this one is a spec'd boot record, not debug noise. Do not widen it.
    // eslint-disable-next-line no-console -- D-704: boot record is read by overlay/telemetry
    console.info("[rbr2] boot complete", handle.report);
    globalThis.__rbr2__ = handle;
  } catch (error) {
    showFatal(dom, error);
  }
}

declare global {
  var __rbr2__: GameHandle | undefined;
}

void main();

export type { QualityTier };
