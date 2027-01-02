/**
 * DEV-001: the parkable debug panel — the shell-local half of the debug surface.
 *
 * Two exports, both DOM-only and dependency-free (this module imports nothing, so it type-checks and
 * unit-tests without a renderer, a physics world, or a package alias):
 *
 * 1. {@link writeDebugOverlay} — the one way `boot.ts` puts a line of overlay text on screen. It writes
 *    `#debug-text` when `attachDebugPanel` has made room for it and falls back to the root's own
 *    `textContent` when it has not, which is what lets `boot.test.ts`'s fake debug roots (some of which
 *    are bare `{ textContent }` objects) keep passing untouched. The panel's status lines are rendered
 *    *below* the overlay text rather than concatenated into it so `boot.test.ts`'s exact-string
 *    assertions on `textContent` stay true.
 * 2. {@link attachDebugPanel} — builds a drag-by-its-handle, parkable panel inside the existing
 *    `#debug-root`, with the three debug controls DEV-001 names (heat, score, fire-alarm prank) and a
 *    status line. Every control calls through {@link DebugPanelControls} into a system `boot.ts` owns;
 *    the panel never mutates sim state itself and never starts a prank on its own authority (D-804).
 *
 * **Visibility is not this module's business.** DEV-001's acceptance test says the panel must not
 * override the debug overlay's visibility. `#debug-root`'s `hidden` is owned by
 * `settings.showDebugOverlay` and the Backquote toggle in `boot.ts`/`main.ts`, so this module touches
 * neither `hidden` nor `display` — hiding the root hides the panel with it.
 *
 * **The parked position persists in `localStorage`.** DEV-001 names the key
 * (`docs/ws7/01_sequence.md:40-42`), and the panel is developer chrome rather than player state: it rides
 * {@link DEBUG_PANEL_POSITION_KEY} through {@link DebugPanelStorage}'s two methods, so a reload puts the
 * panel back where it was left without touching the save envelope, and clearing site storage is the
 * plain way to reset it. Only `{x, y}` is kept — every control re-reads a live system value, so a
 * remembered heat or score number would be a number pretending to be what `HeatSystem` holds.
 *
 * **Headless-safe.** Vitest's `apps/web` unit project runs in the `node` environment, so `document` and
 * `window` are reached only through {@link DebugPanelDocument}/{@link DebugPanelWindow} — either a real
 * global or a hand-built fake passed in by a test. A root without `createElement`/`querySelector` (a
 * `boot.test.ts`-style fake) is a no-op, and so is a root that already carries a panel.
 */

/**
 * Where the panel's top-left corner sits, in CSS pixels from the viewport's top-left edge. Absolute,
 * because {@link attachDebugPanel} parks a `position: fixed` root by writing that element's own
 * `left`/`top` — the applied number and the on-screen number are then the same number, which is what makes
 * the clamp in {@link clampToViewport} expressible without knowing where the stylesheet put the panel.
 */
export interface DebugPanelPosition {
  readonly x: number;
  readonly y: number;
}

/**
 * The two `Storage` methods the panel needs. `window.localStorage` satisfies it structurally and a test
 * hands over a `Map`-backed fake; `removeItem` is not required, because nothing here un-parks a panel
 * except a newer park.
 */
export interface DebugPanelStorage {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
}

/**
 * The key the parked position lives under — the one DEV-001 names in `docs/ws7/01_sequence.md:41`, spelled
 * once here. Flat and `rbr2.`-prefixed (D-776's flat-key discipline for anything persisted) so it cannot
 * collide with another key, and read by no code but this panel. The position is the only thing kept; the
 * header says why that is `localStorage` and not the save envelope.
 */
export const DEBUG_PANEL_POSITION_KEY = "rbr2.debugPanel.position";

/**
 * The parked position out of whatever that key holds, or `undefined` for "park nowhere special" — which is
 * what leaves a first-run panel at the stylesheet's 8px inset instead of jammed into a corner.
 *
 * Every unparseable input lands on that same `undefined`: a truncated JSON blob, a hand-edited pair with a
 * string where a number should be, a `NaN`, an array, a bare `"null"`. A debug tool that fails to open
 * because its own stored numbers went bad is worse than one that opens in the default place, so the reader
 * is total and the caller never has to guard it.
 */
export function debugPanelPositionFrom(raw: string | null): DebugPanelPosition | undefined {
  if (raw === null) return undefined;
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return undefined;
  }
  if (typeof parsed !== "object" || parsed === null) return undefined;
  const { x, y } = parsed as Record<string, unknown>;
  if (typeof x !== "number" || !Number.isFinite(x)) return undefined;
  if (typeof y !== "number" || !Number.isFinite(y)) return undefined;
  return { x, y };
}

/**
 * The page's `localStorage`, when there is one that behaves like storage.
 *
 * Read off `globalThis` rather than a bare global, and checked structurally rather than by `instanceof`,
 * because this module also runs under Vitest's `node` environment where there is no `window` at all: with
 * no storage the panel still drags and parks for the session and simply forgets on reload, which is the
 * right degradation for a tool whose whole job is reading the running game.
 */
function debugPanelStorageOf(): DebugPanelStorage | undefined {
  const candidate = (globalThis as Record<string, unknown>).localStorage;
  if (typeof candidate !== "object" || candidate === null) return undefined;
  const storage = candidate as Partial<DebugPanelStorage>;
  return typeof storage.getItem === "function" && typeof storage.setItem === "function"
    ? (storage as DebugPanelStorage)
    : undefined;
}

/**
 * The panel's whole view of the game: callables `main.ts` supplies, each forwarding to a system `boot.ts`
 * owns. Nothing in here is panel-private state, which is what keeps the panel a thin front-end — and what
 * lets a unit test watch exactly what a click asked for.
 *
 * `heat` and `score` are read as well as written because the panel must never show a number it invented:
 * each row's live readout and each click's confirmation come back from the system, so `heat → 2.00` is a
 * fact about `HeatSystem` rather than a restatement of what was typed.
 */
export interface DebugPanelControls {
  /** Current heat accumulator (`HeatSystem.value`, the 0-3 continuous number). */
  heat(): number;
  /** Write a heat value through the authoritative path (`clearHeat` then `addHeat`), never by adding a negative. */
  setHeat(value: number): void;
  /** `HeatSystem.clearHeat` — D-310's BUSTED reset, driven by hand. */
  clearHeat(): void;
  /** Current score total (`ScoreSystem.value()`). */
  score(): number;
  /** `ScoreSystem.award(points, "debug.set")` — negatives land, zero and non-finite are ignored. */
  awardScore(points: number): void;
  /** The registered prank ids, read off the executor, so a new content pack adds an option by itself. */
  prankIds(): readonly string[];
  /**
   * Ask the real executor to start `prankId` and get a one-line verdict back — `fired prank.fire_alarm
   * (+150 pts)` or `refused: not_in_range (prank.fire_alarm)`. The panel prints it verbatim and adds no
   * rule of its own, so a refused prank never looks like it ran.
   */
  firePrank(prankId: string): string;
  /**
   * The authority states the panel may force, read off the shell (`AUTHORITY_FORCE_STATES` in `boot.ts`), so the
   * vocabulary stays the shell's and the panel cannot offer a state it would have to refuse. Optional, and
   * deliberately so: this module imports nothing — it is the one DOM surface that unit-tests without a renderer,
   * a physics world or a package alias — so the states arrive as plain strings rather than as a type shared with
   * game-core. Omitted, the authority row explains itself instead of offering buttons that could only answer
   * `refused`. AUTH-004.
   */
  authorityStates?(): readonly string[];
  /**
   * The state the screen is currently reporting, in words: `chase (forced) · char.generic_hall_monitor · route
   * walking`. Printed verbatim, never reformatted — the panel has no idea what an authority state is.
   */
  authorityState?(): string;
  /**
   * Ask the shell to report the authority in `state` and get a one-line verdict back — `forced chase · …` or
   * `refused: no authority on screen (chase)`. Printed verbatim, exactly as {@link firePrank}'s verdict is, so a
   * refused force never looks like it happened. AUTH-004.
   */
  forceAuthorityState?(state: string): string;
  /**
   * Run the whole debug vertical slice — seat in the boot zone, fire the alarm, read the cue the alarm moved, force
   * the visible cue, emit the catch, watch the BUSTED beat and come back — and get every stage's verdict back as one
   * line (LOOP-001).
   *
   * One callable rather than a list of seams for the panel to orchestrate, for the same reason {@link firePrank} and
   * {@link forceAuthorityState} are one callable each: this module imports nothing and decides nothing, so the order
   * the stages run in, what each one asks and what each one refused all belong to `apps/web/src/debug-slice.ts` and
   * arrive here already worded. Optional like the authority pair: a build whose shell has no harness gets a row that
   * says so instead of a button that could only answer a refusal.
   */
  runSlice?(): string;
  /**
   * The cutscene ids the shell can play, read off the cutscene manager (`CutsceneManager.list()`), so the row
   * names the beat a developer is allowed to start — `cutscene.pause_catch` on the screen, not in a source file
   * (D-A05). Plain strings for {@link authorityStates}' reason: this module imports nothing, so no branded
   * `CutsceneId` crosses into it. Optional like the other seams: a handle from before CUT-004 gets a row that
   * says so instead of a button that could only answer a refusal.
   */
  cutsceneIds?(): readonly string[];
  /**
   * Ask the cutscene manager to play `cutsceneId` and get a one-line verdict back — `playing cutscene.pause_catch
   * · simulation paused until it ends or is skipped` or `refused: already playing (cutscene.pause_catch)`. Printed
   * verbatim, exactly as {@link firePrank}'s and {@link forceAuthorityState}'s verdicts are, so a beat the manager
   * declined never looks like it ran. The refusal rules are the manager's (`packages/cutscene/src/manager.ts`);
   * `apps/web/src/cutscene-trigger.ts` words them and this row only prints them. CUT-004.
   */
  playCutscene?(cutsceneId: string): string;
  /** The status readout's content, one entry per line — `main.ts` reads patrol/crowd off the handle. */
  statusLines?(): readonly string[];
  /**
   * Where the parked position persists. Omitted, the panel uses the page's own `localStorage` and, where
   * there is none, drags for the session and forgets; a test supplies a fake to see exactly what was parked.
   */
  storage?: DebugPanelStorage;
}

/** The element {@link writeDebugOverlay} writes to once the panel has made room for the live text. */
export const DEBUG_PANEL_TEXT_ID = "debug-text";

/**
 * The one overlay-text writer (DEV-001 contract: `writeDebugOverlay(root, text): void`).
 *
 * `#debug-text` first, the root's own `textContent` second. The fallback is not laziness:
 * {@link attachDebugPanel} moves the boot-written text into `#debug-text`, and until it has run — or
 * where it never runs, as in every `boot.test.ts` fake root — the root's `textContent` is the only thing
 * on screen. Keeping both paths means boot's per-frame write still reaches the screen in production and
 * the existing tests keep their exact-string assertions, without either one knowing about the other.
 */
export function writeDebugOverlay(root: HTMLElement, text: string): void {
  const target = textTargetFor(root);
  if (target !== null) {
    target.textContent = text;
    return;
  }
  root.textContent = text;
}

/** The panel's text slot inside `root`, or `null` when no panel made one (or `root` is a bare fake). */
function textTargetFor(root: HTMLElement): { textContent: string | null } | null {
  const candidate = root as { querySelector?: (selector: string) => unknown };
  if (typeof candidate.querySelector !== "function") return null;
  const found = candidate.querySelector(`#${DEBUG_PANEL_TEXT_ID}`);
  return typeof found === "object" && found !== null ? (found as { textContent: string | null }) : null;
}

/**
 * The classes `styles.css` styles, kept here so this file and the sheet agree in one place. `.debug-root`
 * — the panel itself, from `index.html` — is deliberately not among them: this module never restyles the
 * container, it fills it.
 */
const HANDLE_CLASS = "debug-handle";
const TEXT_CLASS = "debug-text";
const ROW_CLASS = "debug-row";
const LABEL_CLASS = "debug-label";
const CONTROLS_CLASS = "debug-controls";
const OUTCOME_CLASS = "debug-outcome";
const FIELD_CLASS = "debug-field";
const SELECT_CLASS = "debug-select";
const BUTTON_CLASS = "debug-button";
const STATUS_CLASS = "debug-status";
const NOTE_CLASS = "debug-note";

/** How often the status readout re-reads the systems, in ms — a readout, not a per-frame log. */
const STATUS_REFRESH_MS = 400;

/** How far inside the viewport a park must land, in CSS pixels. */
const PANEL_EDGE_MARGIN_PX = 8;

/** How wide a heat or score field is, in characters. */
const FIELD_SIZE = 7;

/**
 * The heat accumulator's legal range — `HEAT_MAX_VALUE` (`core/heat.ts`) and its floor, spelled out rather
 * than imported so the panel stays a DOM module with no game-core dependency. This is only a clamp on what a
 * click is allowed to ask for; `main.ts` clamps again on the way in, and `HeatSystem.addHeat` owns the cap
 * the accumulator itself enforces.
 */
const HEAT_MIN = 0;
const HEAT_MAX = 3;

/**
 * Mount the parkable panel into `#debug-root` (DEV-001's contract: two arguments, returns `void`).
 *
 * The root **is** the panel — see `.debug-root` in `styles.css` — and this fills it in order: the drag
 * handle, then the live overlay text in its own `#debug-text` (adopted if a caller made one, created
 * otherwise, so {@link writeDebugOverlay}'s contract holds), then one row per control DEV-001 names (heat:
 * number field + `set` + `clear`; score: number field + `award`; prank: select + `fire`), then the status
 * readout. A persistence note rides the text slot so it appears once per boot rather than once per frame.
 *
 * Three things this deliberately does not do, all of them DEV-001's "Changes to existing logic" list: it
 * does not touch `root.hidden` (Backquote in `boot.ts` and the loop hook in `main.ts` own whether the panel
 * is visible), it does not write `root.style.display` (the sheet's `[hidden]` rule owns that), and it does
 * not restyle the root beyond the `left`/`top` that parks it. Moving the panel by the root's own `left`/
 * `top` is also what survives boot's per-frame text rewrite: `writeDebugOverlay` replaces the text slot's
 * contents, never the container's inline style.
 *
 * Two guards make this safe to call from anywhere. A root that is not DOM-like — no `createElement` and no
 * `appendChild`, which is every `boot.test.ts` fake — returns without touching the page, and a root that
 * already carries `#debug-text` returns too, so `main.ts`'s retry path can attach after every successful
 * boot without stacking rows or drag listeners.
 */
export function attachDebugPanel(root: HTMLElement, controls: DebugPanelControls): void {
  const doc = debugPanelDocumentOf(root);
  if (doc === null) return;
  if (root.querySelector(`#${DEBUG_PANEL_TEXT_ID}`) !== null) return;

  const storage = controls.storage ?? debugPanelStorageOf();
  const text = ensureTextSlot(root, doc);
  addPersistenceNote(text, doc, storage !== undefined);

  // The handle is the panel's title bar and the only part of it that starts a drag. `insertBefore` puts it
  // above the overlay text because `ensureTextSlot` has by now re-homed whatever the root already held —
  // including `main.ts`'s `#debug-error`, which stays a sibling rather than being folded into the panel.
  const handle = doc.createElement("div");
  handle.className = HANDLE_CLASS;
  handle.textContent = "debug · drag to park";
  root.insertBefore(handle, text);

  addControlRows(root, doc, controls);
  const status = addStatusLine(root, doc);

  // The parked position is applied once, on attach, and then only by the drag. A panel that was never
  // parked is left exactly where the stylesheet put it — no inline style written for the default case.
  const parked = debugPanelPositionFrom(storage?.getItem(DEBUG_PANEL_POSITION_KEY) ?? null);
  startDrag(handle, root, parked, storage);
  startStatusRefresh(status, controls);
}

/**
 * The root's overlay-text slot: adopt `#debug-text` if one exists, otherwise make one and move the root's
 * loose text into it. Moving rather than clearing is what keeps a line boot wrote before the panel mounted
 * from vanishing under the panel.
 *
 * Element children are re-appended rather than discarded, and that is not a nicety: `main.ts` mounts the
 * save-error line `#debug-error` into this same root *before* calling `boot()`, and boot keeps writing to
 * that exact node through the `debugErrorRoot` dep it was handed. Clearing the root without putting the
 * element back would leave boot writing into a detached node — a save error that is logged nowhere on
 * screen and prints nothing, which is the silent failure this whole function exists to avoid.
 */
function ensureTextSlot(root: HTMLElement, doc: DebugPanelDocument): HTMLElement {
  const existing = root.querySelector(`#${DEBUG_PANEL_TEXT_ID}`);
  if (existing !== null) return existing as HTMLElement;
  const carried = carriedText(root);
  const carriedElements = elementChildren(root);
  const text = doc.createElement("pre");
  text.id = DEBUG_PANEL_TEXT_ID;
  text.className = TEXT_CLASS;
  text.textContent = carried;
  resetChildren(root);
  root.appendChild(text);
  for (const element of carriedElements) root.appendChild(element);
  return text;
}

/**
 * The root's own text, ignoring what its child elements hold — `textContent` would fold `#debug-error`'s
 * `none` into the overlay line the panel carries. Falls back to `textContent` for a fake root that models
 * children without `childNodes`, since for such a root the two are the same thing.
 */
function carriedText(root: HTMLElement): string {
  const nodes = (root as unknown as { childNodes?: ArrayLike<unknown> }).childNodes;
  if (nodes === undefined) return root.textContent ?? "";
  let carried = "";
  for (const node of Array.from(nodes)) {
    const asText = node as { nodeType?: number; textContent?: string | null };
    if (asText.nodeType === NODE_TYPE_TEXT && typeof asText.textContent === "string") {
      carried += asText.textContent;
    }
  }
  return carried;
}

/** `Node.TEXT_NODE`. Spelled as a constant so the fake nodes in tests need only the two fields read here. */
const NODE_TYPE_TEXT = 3;

/** The root's element children, so {@link ensureTextSlot} can hand them back after emptying the root. */
function elementChildren(root: HTMLElement): HTMLElement[] {
  const nodes = (root as unknown as { childNodes?: ArrayLike<unknown> }).childNodes;
  if (nodes !== undefined) {
    return Array.from(nodes).filter(
      (node) => (node as { nodeType?: number }).nodeType === NODE_TYPE_ELEMENT,
    ) as HTMLElement[];
  }
  const found = (root as unknown as { children?: ArrayLike<unknown> }).children;
  return found === undefined ? [] : (Array.from(found) as HTMLElement[]);
}

/** `Node.ELEMENT_NODE`. */
const NODE_TYPE_ELEMENT = 1;

/**
 * Say, once, where the panel's state actually persists. It rides the overlay text rather than a status
 * line so it appears exactly once per text slot, and it is appended to `text` — the same node
 * `boot.ts` rewrites every frame — because DEV-001's persistence is a fact about this panel, not a
 * simulated state the status readout should pretend to be polling. Boot's next write replaces it, which
 * is the honest outcome: the overlay belongs to boot, and `attachDebugPanel` runs once per boot.
 */
/**
 * Say, once, where the parked position is kept. It rides the overlay text rather than the status readout so
 * it appears once per panel rather than looking like polled sim state, and it is appended to `text` — the
 * node `boot.ts` rewrites every frame — because DEV-001's persistence is a fact about this panel, not a
 * state the readout should pretend to be watching. Boot's next write replaces it, which is the honest
 * outcome: the overlay line belongs to boot, and `attachDebugPanel` runs once per boot.
 */
function addPersistenceNote(text: HTMLElement, doc: DebugPanelDocument, stored: boolean): void {
  const note = doc.createElement("span");
  note.className = NOTE_CLASS;
  note.textContent = stored
    ? `\nposition → ${DEBUG_PANEL_POSITION_KEY} (restored on load)`
    : `\nposition not remembered: this page has no ${DEBUG_PANEL_POSITION_KEY} storage`;
  text.appendChild(note);
}

/** The status readout at the bottom of the panel: one line per entry {@link DebugPanelControls.statusLines} returns. */
function addStatusLine(panel: HTMLElement, doc: DebugPanelDocument): HTMLElement {
  const status = doc.createElement("pre");
  status.className = STATUS_CLASS;
  status.textContent = "patrol · crowd: awaiting first read";
  panel.appendChild(status);
  return status;
}

/** One labelled row of the control strip: a label, the control {@link addRow} returns room for, and a result span. */
interface DebugPanelRowParts {
  readonly row: HTMLElement;
  /** Where the row's control goes. */
  readonly controls: HTMLElement;
  /** Where the row writes what its last action reported. */
  readonly outcome: HTMLElement;
}

function addRow(panel: HTMLElement, doc: DebugPanelDocument, label: string): DebugPanelRowParts {
  const row = doc.createElement("div");
  row.className = ROW_CLASS;
  const name = doc.createElement("span");
  name.className = LABEL_CLASS;
  name.textContent = label;
  row.appendChild(name);
  const controls = doc.createElement("span");
  controls.className = CONTROLS_CLASS;
  row.appendChild(controls);
  const outcome = doc.createElement("span");
  outcome.className = OUTCOME_CLASS;
  row.appendChild(outcome);
  panel.appendChild(row);
  return { row, controls, outcome };
}

/** A panel button whose one action answers with a sentence, printed into the row's outcome span. */
function addButton(
  controlsSlot: HTMLElement,
  doc: DebugPanelDocument,
  label: string,
  outcome: HTMLElement,
  action: () => string,
): HTMLElement {
  const button = doc.createElement("button");
  // Set as an attribute, not `button.type`: the DOM puts that property behind `HTMLButtonElement`, and this
  // module only ever holds `HTMLElement` — the attribute is what the browser reads anyway.
  button.setAttribute("type", "button");
  button.className = BUTTON_CLASS;
  button.textContent = label;
  button.addEventListener("click", () => {
    outcome.textContent = action();
  });
  controlsSlot.appendChild(button);
  return button;
}

/**
 * An `input` or a `select`. The DOM puts `value` behind `HTMLInputElement`/`HTMLSelectElement`, and this
 * module builds elements through a structural `Document` that can only promise `HTMLElement`, so the one
 * member that matters is named here instead of re-cast at every use. `addNumberField` and the prank select
 * are the only value-bearing elements built, and both narrow at creation.
 */
type ValueWidget = HTMLElement & { value: string };

/**
 * A number field seeded from the live system value. There is no "last typed value" to restore (the panel
 * persists only its position — see the header): a field that came back with a stale number next to a row
 * reading the live one would be two numbers, and the row is the one that tells the truth.
 */
function addNumberField(controlsSlot: HTMLElement, doc: DebugPanelDocument, live: string): ValueWidget {
  const field = doc.createElement("input");
  field.className = FIELD_CLASS;
  field.setAttribute("type", "number");
  field.setAttribute("step", "any");
  field.setAttribute("size", String(FIELD_SIZE));
  const widget = field as unknown as ValueWidget;
  widget.value = live;
  controlsSlot.appendChild(field);
  return widget;
}

/** What a number field holds, or `null` for "the player has not typed a usable number". */
function fieldValue(field: ValueWidget): number | null {
  const raw = Number(field.value.trim());
  return Number.isFinite(raw) ? raw : null;
}

/**
 * The control strip: the three controls DEV-001 names, one row each, in the order the packet lists them
 * (heat, score, prank). Every handler calls straight into a `controls` callable and then re-reads the value
 * it changed, so what a row prints is what the system answered rather than what the panel hoped for. That is
 * also why `set` on an accumulator sitting at `0.4` reads back `heat → 2.00`: the control clears then adds,
 * so the accumulator lands on the typed number instead of drifting past it.
 */
function addControlRows(panel: HTMLElement, doc: DebugPanelDocument, controls: DebugPanelControls): void {
  addHeatRow(panel, doc, controls);
  addScoreRow(panel, doc, controls);
  addPrankRow(panel, doc, controls);
  addAuthorityRow(panel, doc, controls);
  addCutsceneRow(panel, doc, controls);
  addSliceRow(panel, doc, controls);
}

/**
 * Heat: a number field, `set`, and `clear`.
 *
 * `set` is an absolute write because `main.ts` implements it as `clearHeat()` followed by `addHeat(value)`:
 * `addHeat` is the authoritative accumulator and `clearHeat` the authoritative reset, so a "set" built by
 * adding a negative would drive the accumulator below the floor the clamps and the `HeatLevel` thresholds
 * assume. The field is clamped to {@link HEAT_MIN}..{@link HEAT_MAX} before it is sent, and when the clamp
 * bites the row says both numbers — what was asked for and what the accumulator ended at — because a debug
 * tool that silently rewrote a request is harder to trust than one that argues out loud.
 */
function addHeatRow(panel: HTMLElement, doc: DebugPanelDocument, controls: DebugPanelControls): void {
  const slotRow = addRow(panel, doc, "heat");
  const field = addNumberField(slotRow.controls, doc, controls.heat().toFixed(2));
  slotRow.outcome.textContent = `live ${controls.heat().toFixed(2)}`;
  const report = (): string => `heat → ${controls.heat().toFixed(2)}`;
  addButton(slotRow.controls, doc, "set", slotRow.outcome, () => {
    const asked = fieldValue(field);
    if (asked === null) return "heat: not a number";
    const target = Math.min(HEAT_MAX, Math.max(HEAT_MIN, asked));
    controls.setHeat(target);
    return target === asked ? report() : `${report()} (clamped from ${String(asked)})`;
  });
  addButton(slotRow.controls, doc, "clear", slotRow.outcome, () => {
    controls.clearHeat();
    return report();
  });
}

/**
 * Score: a number field and `award`, which is `ScoreSystem.award` — so negatives land as penalties and zero
 * or non-finite values are ignored by the system that owns the total. The row prints the total *after* the
 * award rather than the number that was typed, which is how a `+0` says "nothing happened" by itself.
 */
function addScoreRow(panel: HTMLElement, doc: DebugPanelDocument, controls: DebugPanelControls): void {
  const slotRow = addRow(panel, doc, "score");
  const field = addNumberField(slotRow.controls, doc, String(controls.score()));
  slotRow.outcome.textContent = `live ${String(controls.score())}`;
  addButton(slotRow.controls, doc, "award", slotRow.outcome, () => {
    const points = fieldValue(field);
    if (points === null) return "score: not a number";
    controls.awardScore(points);
    return `score → ${String(controls.score())}`;
  });
}

/**
 * Prank: a select of the **registered** ids and a `fire` button that asks the real executor to start one.
 *
 * The id list comes from {@link DebugPanelControls.prankIds}, which `main.ts` reads off the executor's own
 * `definition()` answers — so a new prank in a content pack appears here without a shell edit, and the panel
 * cannot offer an id the executor has never heard of. That is why the row is a select and not a free-text
 * field: DEV-001's scope is the fire alarm, and a registered list keeps it that way without hard-coding the
 * id in the shell. The packet's falsifier — "the panel's prank button starts a prank that isn't in the
 * registry" — fails at the sentence before that one: no path here accepts an id the registry did not publish.
 *
 * `fire` prints the executor's verdict verbatim: `fired prank.fire_alarm (+150 pts)`, or
 * `refused: not_in_range (prank.fire_alarm)`. D-804's "the outcome is reported, not swallowed" is why the
 * verdict is the control's return type: a refused prank has to look refused, and a panel that assumed `ok`
 * would be a panel lying about the sim.
 */
function addPrankRow(panel: HTMLElement, doc: DebugPanelDocument, controls: DebugPanelControls): void {
  const slotRow = addRow(panel, doc, "prank");
  const ids = controls.prankIds();
  const select = doc.createElement("select") as unknown as ValueWidget;
  select.className = SELECT_CLASS;
  for (const id of ids) {
    const option = doc.createElement("option");
    // The attribute, not `option.value` — see `addButton` for why this module stays on attributes.
    option.setAttribute("value", id);
    option.textContent = id;
    select.appendChild(option);
  }
  slotRow.controls.appendChild(select);
  if (ids.length > 0) select.value = ids[0] ?? "";
  const fire = addButton(slotRow.controls, doc, "fire", slotRow.outcome, () => {
    const prankId = select.value;
    if (prankId === "") return "prank: nothing selected";
    return controls.firePrank(prankId);
  });
  slotRow.outcome.textContent =
    ids.length > 0 ? `${String(ids.length)} registered` : "no prank definitions registered";
  // Nothing to fire with is a disabled button, not a button that reports success: the pack failed to load or
  // the executor registered nothing, and a click could only answer `not_registered`.
  if (ids.length === 0) fire.setAttribute("disabled", "disabled");
}

/**
 * Authority: one button per forceable state, and the state the shell reports right now (AUTH-004).
 *
 * The state list comes from {@link DebugPanelControls.authorityStates} rather than from a list written here, for
 * the prank row's reason with a second name on it: the panel has no business deciding what an authority can be,
 * and a trio hard-coded in the shell would still be offering buttons on the day the shared `AuthorityState` union
 * grows, each one answered by a `refused`. With no seam at all — a handle from before AUTH-004 — the row prints
 * `authority not reported` and offers nothing, the same rule as an empty prank registry: never a control that
 * could only answer a refusal.
 *
 * The button prints the shell's verdict verbatim. Note what it is a verdict *about*: forcing changes what the
 * shell reports, not what `AuthorityStateMachine` holds (see the seam's doc in `boot.ts`), so the row reads like
 * the readout it is rather than like a switch that moved the monitor.
 */
function addAuthorityRow(panel: HTMLElement, doc: DebugPanelDocument, controls: DebugPanelControls): void {
  const slotRow = addRow(panel, doc, "authority");
  const states = controls.authorityStates?.() ?? [];
  for (const state of states) {
    addButton(slotRow.controls, doc, state, slotRow.outcome, () =>
      controls.forceAuthorityState === undefined
        ? "authority: no seam on this build"
        : controls.forceAuthorityState(state),
    );
  }
  slotRow.outcome.textContent = controls.authorityState?.() ?? "authority not reported";
}

/**
 * The one row that is not a single-seam control: the button that runs the whole debug vertical slice and prints what
 * came back (LOOP-001).
 *
 * The slice is the reason a panel of single-seam rows is not enough. Each row proves its own seam answers, and the
 * loop's bug is the one no single seam can show: a click that fires the alarm, another that puts the world in `chase`
 * and a `busted.started` that opens the cutscene can all be green in the same session while the sequence never
 * actually runs — the alarm's claim is shadowed by the state the previous click forced. This row asks for the whole
 * thing at once and prints every stage's verdict, so the stage that did not occur is on the screen rather than a guess.
 *
 * The label is the sequence and not the packet id: `LOOP` alone reads like a loop control to anyone who has not read
 * `docs/ws8/01_sequence.md`. One button, no field, because the slice takes nothing. The row's outcome span is the only
 * channel it has, so it prints the harness's sentence verbatim — `refused:` word, frame counts and all — including the
 * one difference that matters at a glance: whether the cutscene retired on its own timeline or was skipped out of. See
 * `apps/web/src/debug-slice.ts` for the stages and `DebugPanelControls.runSlice` for why they arrive already worded.
 */
function addSliceRow(panel: HTMLElement, doc: DebugPanelDocument, controls: DebugPanelControls): void {
  const slotRow = addRow(panel, doc, "loop → busted");
  addButton(slotRow.controls, doc, "run", slotRow.outcome, () =>
    controls.runSlice === undefined ? "loop: no slice wired on this build" : controls.runSlice(),
  );
  slotRow.outcome.textContent = controls.runSlice === undefined ? "loop slice not wired" : "ready";
}

/**
 * Cutscene: a select of the **registered** ids and a `play` button that asks the cutscene manager to start one
 * (CUT-004, D-A05).
 *
 * This is the prank row's shape on purpose, because it is the same problem: the row must name a thing the game can
 * actually do without the shell knowing the thing. The ids come from {@link DebugPanelControls.cutsceneIds}, which
 * `main.ts` reads off `CutsceneManager.list()`, so a beat a content pack adds appears here by itself and the row
 * cannot offer an id the manager would answer `not_registered` for. That is why it is a select rather than a button
 * labelled with a hard-coded id: D-A05's bar is "triggerable in a way a developer can find without reading source",
 * and the string `cutscene.pause_catch` being *on the panel* is what clears it — muscle memory cannot find a row
 * that is not there, and the loop row's `run` button reaches the same beat only after four other stages.
 *
 * `play` prints {@link DebugPanelControls.playCutscene}'s verdict verbatim, so a beat the manager declined — one
 * already playing, in principle one already watched — reads as a refusal rather than as a run. The panel keeps no
 * rule of its own here: it does not know what "watched" means, and {@link addPrankRow}'s empty-list rule is the only
 * refusal this row makes, because a button with nothing to select could only ever answer `not_registered`.
 */
function addCutsceneRow(panel: HTMLElement, doc: DebugPanelDocument, controls: DebugPanelControls): void {
  const slotRow = addRow(panel, doc, "cutscene");
  const ids = controls.cutsceneIds?.() ?? [];
  const select = doc.createElement("select") as unknown as ValueWidget;
  select.className = SELECT_CLASS;
  for (const id of ids) {
    const option = doc.createElement("option");
    // The attribute, not `option.value` — see `addButton` for why this module stays on attributes.
    option.setAttribute("value", id);
    option.textContent = id;
    select.appendChild(option);
  }
  slotRow.controls.appendChild(select);
  if (ids.length > 0) select.value = ids[0] ?? "";
  const play = addButton(slotRow.controls, doc, "play", slotRow.outcome, () => {
    if (controls.playCutscene === undefined) return "cutscene: no seam wired on this build";
    const cutsceneId = select.value;
    if (cutsceneId === "") return "cutscene: nothing selected";
    return controls.playCutscene(cutsceneId);
  });
  slotRow.outcome.textContent =
    controls.cutsceneIds === undefined
      ? "cutscene not wired"
      : ids.length > 0
        ? `${String(ids.length)} registered`
        : "no cutscene definitions registered";
  // Nothing to play with is a disabled button, not a button that reports success: the shell handed over a handle
  // without a cutscene seam, or the pack registered no beat, and a click could only answer a refusal.
  if (ids.length === 0) play.setAttribute("disabled", "disabled");
}

/**
 * Drag the panel by its handle and park it where it stops.
 *
 * Only the handle answers `mousedown` — DEV-001's "drag by its title bar" — while `mousemove`/`mouseup` ride
 * the window, so a fast drag that outruns a thin handle keeps following the cursor and one `mouseup` anywhere
 * ends it. The position is applied as the root's own `left`/`top`, which is what survives boot rewriting the
 * overlay text inside the same element: {@link writeDebugOverlay} replaces the text slot's contents, never the
 * container's inline style.
 *
 * The park is persisted on `mouseup`, not on every `mousemove` — a drag is one write, not a hundred — and a
 * pointer move that never saw the handle pressed is ignored outright, so a panel nobody grabbed stays put.
 */
function startDrag(
  handle: HTMLElement,
  panel: HTMLElement,
  initial: DebugPanelPosition | undefined,
  storage: DebugPanelStorage | undefined,
): void {
  const win = debugPanelWindowOf();
  // The extent is measured at every use, never snapshotted here. DEV-001's browser smoke in real Chrome is
  // what found the difference: a `position: fixed` root with `width: auto` is shrink-to-fit, so parking it
  // near the right edge narrows it (480px → 384px) and the narrower lines wrap it taller (374px → 504px),
  // and at mount the status readout has not been polled yet. A snapshot taken on this line measured 376x205
  // against a settled panel, `clampAxis` then subtracted a height the panel no longer had, and one drag
  // toward the bottom-right parked the body at y 506 in a 720px viewport — ~290px of panel below the fold.
  const extentNow = (): DebugPanelExtent => panelExtent(panel);
  // `left`/`top` are the two properties a `position: fixed` root is parked by, written through
  // `setProperty` because that is the one `CSSStyleDeclaration` member both a browser and this module's
  // structural test fake are certain to have; `style.left = …` would lean on a property setter.
  const park = (position: DebugPanelPosition): void => {
    panel.style.setProperty("left", `${String(position.x)}px`);
    panel.style.setProperty("top", `${String(position.y)}px`);
  };
  // A panel parked on a wider monitor, or under a hand-edited key, comes back inside the viewport: a debug
  // tool whose handle is off-screen cannot be un-parked. An un-parked panel is left at the stylesheet's
  // inset with no inline style written for it, which keeps the default park owned by `styles.css`.
  let position: DebugPanelPosition | undefined =
    initial === undefined ? undefined : clampToViewport(initial, extentNow(), win);
  if (position !== undefined) park(position);

  if (win === null || typeof handle.addEventListener !== "function") return;

  let drag: { pointerX: number; pointerY: number; originX: number; originY: number } | null = null;
  handle.addEventListener("mousedown", (event: DebugPanelPointerEvent) => {
    // The park the panel already holds is the origin; with no park, layout says where it sits, because the
    // stylesheet's inset is not a number this module knows or duplicates.
    const origin = position ?? currentExtent(panel);
    drag = { pointerX: event.clientX, pointerY: event.clientY, originX: origin.x, originY: origin.y };
    event.preventDefault?.();
  });
  win.addEventListener("mousemove", (event: DebugPanelPointerEvent) => {
    if (drag === null) return;
    position = clampToViewport(
      {
        x: drag.originX + (event.clientX - drag.pointerX),
        y: drag.originY + (event.clientY - drag.pointerY),
      },
      extentNow(),
      win,
    );
    park(position);
  });
  win.addEventListener("mouseup", () => {
    if (drag === null) return;
    drag = null;
    if (position !== undefined) storage?.setItem(DEBUG_PANEL_POSITION_KEY, JSON.stringify(position));
  });
  // A window that got narrower can leave a parked panel hanging off the right edge; re-clamp rather than let
  // the handle slip out of reach. The park is not rewritten here — the next drag stores the corrected spot.
  win.addEventListener("resize", () => {
    if (position === undefined) return;
    position = clampToViewport(position, extentNow(), win);
    park(position);
  });
}

/** Where the panel sits and how big it is, read off layout; a headless fake with no layout reports zeros. */
interface DebugPanelExtent {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
}

function panelExtent(panel: HTMLElement): DebugPanelExtent {
  if (typeof panel.getBoundingClientRect !== "function") return { x: 0, y: 0, width: 0, height: 0 };
  const rect = panel.getBoundingClientRect();
  return {
    x: numberOr(rect.left, 0),
    y: numberOr(rect.top, 0),
    width: numberOr(rect.width, 0),
    height: numberOr(rect.height, 0),
  };
}

/** Where the panel sits right now — the origin for a first drag that has no stored park to continue from. */
function currentExtent(panel: HTMLElement): DebugPanelPosition {
  const { x, y } = panelExtent(panel);
  return { x, y };
}

/**
 * Keep `{x, y}` inside the viewport with {@link PANEL_EDGE_MARGIN_PX} to spare. The numbers are absolute
 * because {@link startDrag} parks the root by writing exactly these values, so the clamp is plain bounds
 * rather than arithmetic against wherever the stylesheet happened to put the panel.
 *
 * Returns the input untouched when nothing can be measured — no window, a zero viewport, a headless fake. A
 * panel with no measurable viewport is not a panel that should be moved under the user.
 */
function clampToViewport(
  origin: DebugPanelPosition,
  extent: DebugPanelExtent,
  win: DebugPanelWindow | null,
): DebugPanelPosition {
  if (win === null) return origin;
  const viewportWidth = numberOr(win.innerWidth, 0);
  const viewportHeight = numberOr(win.innerHeight, 0);
  if (!(viewportWidth > 0) || !(viewportHeight > 0)) return origin;
  return {
    x: clampAxis(origin.x, extent.width, viewportWidth),
    y: clampAxis(origin.y, extent.height, viewportHeight),
  };
}

/**
 * One axis of {@link clampToViewport}: the lowest legal park is one margin in from the near edge, the
 * highest is one margin short of the far edge — or the near edge itself if the panel is wider than the
 * viewport, which keeps the handle reachable instead of centring something that cannot fit.
 */
function clampAxis(value: number, extent: number, viewport: number): number {
  const highest = Math.max(PANEL_EDGE_MARGIN_PX, viewport - extent - PANEL_EDGE_MARGIN_PX);
  return Math.min(Math.max(value, PANEL_EDGE_MARGIN_PX), highest);
}

/** A layout or viewport number that may be missing or `NaN`, read as a usable number. */
function numberOr(value: unknown, fallback: number): number {
  return typeof value === "number" && Number.isFinite(value) ? value : fallback;
}

/**
 * The status readout. It polls {@link DebugPanelControls.statusLines} every {@link STATUS_REFRESH_MS} ms
 * and prints one line per entry, with the first render on attach so the panel is never blank before the
 * first tick. The timer is page-lifetime on purpose: {@link attachDebugPanel}'s DEV-001 contract returns
 * `void`, so there is no handle to un-attach through, and a stale readout that still looks current is the
 * worse failure. It is also the only reason the panel is not purely event-driven, and it never touches a
 * system — it only reads what `main.ts`'s closure reads.
 */
function startStatusRefresh(status: HTMLElement, controls: DebugPanelControls): void {
  const render = (): void => {
    const lines = controls.statusLines?.() ?? [];
    status.textContent = lines.length > 0 ? lines.join("\n") : "no status sources wired";
  };
  render();
  if (typeof controls.statusLines !== "function") return;
  const win = debugPanelWindowOf();
  if (win === null || typeof win.setInterval !== "function") return;
  win.setInterval(render, STATUS_REFRESH_MS);
}

/** The minimum the panel needs from a `Document`; a root that cannot supply it gets a no-op attach. */
export interface DebugPanelDocument {
  createElement(tagName: string): HTMLElement;
}

/** The minimum the panel needs from a `Window`: pointer events for the drag, a viewport to clamp to, a timer. */
export interface DebugPanelWindow {
  readonly innerWidth: number;
  readonly innerHeight: number;
  addEventListener(type: string, listener: (event: DebugPanelPointerEvent) => void): void;
  removeEventListener?(type: string, listener: (event: DebugPanelPointerEvent) => void): void;
  setInterval?(handler: () => void, ms: number): unknown;
  clearInterval?(handle: unknown): void;
}

/** The pointer fields a drag reads. Structural so a test can hand over a bare `{ clientX, clientY }`. */
export interface DebugPanelPointerEvent {
  readonly clientX: number;
  readonly clientY: number;
  preventDefault?(): void;
}

/**
 * A document the panel can build with: the root's own factory (a fake root that is also a factory), its
 * `ownerDocument`, or the real global `document`. Anything else — a bare `{ textContent }` object, which
 * is what several `boot.test.ts` fake debug roots are — returns `null` and {@link attachDebugPanel} does
 * nothing. `appendChild` is checked first: a node that cannot take a child cannot host a panel however
 * well it can make one.
 */
function debugPanelDocumentOf(root: HTMLElement): DebugPanelDocument | null {
  const candidate = root as unknown as Record<string, unknown>;
  if (typeof candidate.appendChild !== "function") return null;
  if (typeof candidate.createElement === "function") return candidate as unknown as DebugPanelDocument;
  for (const holder of [candidate.ownerDocument, (globalThis as Record<string, unknown>).document]) {
    if (typeof holder === "object" && holder !== null) {
      const doc = holder as Partial<DebugPanelDocument>;
      if (typeof doc.createElement === "function") return doc as DebugPanelDocument;
    }
  }
  return null;
}

/** Empty the root before re-adding the text slot: `replaceChildren` where it exists, `textContent` where not. */
function resetChildren(root: HTMLElement): void {
  const candidate = root as unknown as { replaceChildren?: (child?: unknown) => void };
  if (typeof candidate.replaceChildren === "function") {
    candidate.replaceChildren();
    return;
  }
  root.textContent = "";
}

/** The global `window`, or `null` — Vitest's `node` environment has none, and dragging and polling need one. */
function debugPanelWindowOf(): DebugPanelWindow | null {
  const candidate = (globalThis as Record<string, unknown>).window;
  return typeof candidate === "object" && candidate !== null ? (candidate as DebugPanelWindow) : null;
}