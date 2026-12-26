/**
 * The dev-only character designer, v1a (DSGN-001).
 *
 * What this app is allowed to be is narrow on purpose (`docs/ws2/06_designer_converter.md`): load a
 * character record's `prefab`, edit it through controls bound to one reducer, read its silhouette, and
 * hand back JSON as a browser download. It is not the game (`pnpm build` builds `@rbr2/web`), it does
 * not write to `packages/content/json/**`, it does not import `@rbr2/render-three`, and it does not own
 * the rules it enforces — those live in `char.schema.json`, `@rbr2/shared`, and `charpipe`.
 *
 * The wiring is three thin pieces:
 *
 * - `io.ts` fetches the schema, the pack list, and one record over the read-only `/__rbr2__/` routes;
 * - `state.ts:prefabReducer` is the only way anything changes, so every rule has one home and refused
 *   edits arrive as `notices` that this file is responsible for showing;
 * - `schema.ts` re-validates the serialized prefab after every edit, which is what keeps the form
 *   honest: the reducer's clamps are not the last word, `ajv` is.
 *
 * A document comes in three ways — a pack record over `/__rbr2__/`, one of this app's presets or a blank
 * body, or a file the human picks with the file input — and `?record=roger` opens a pack record straight
 * from the URL, which is the dev flag of 04:446. It goes back out one way only: a JSON download.
 *
 * Re-rendering is deliberately coarse. Numeric controls resync themselves from state after every edit,
 * so a value the reducer clamped snaps back visibly instead of lying in its box, and the form is
 * rebuilt only when the *shape* of the prefab changes — the tier, a block appearing or vanishing, a row
 * added — because rebuilding mid-drag would drop the pointer.
 */

import { type CharacterAttachmentPiece, type CharacterSlotName } from "@rbr2/shared";
import {
  PRESETS,
  downloadJson,
  fetchCharacterFiles,
  fetchCharacterFile,
  fetchSchema,
  prefabToJson,
  recordLabel,
  recordWithPrefab,
  serializeRecord,
  stateFromPrefab,
  stateFromRecord,
  type CharRecord,
  type PackFile,
  type Preset,
} from "./io";
import { drawSilhouette, type SilhouetteDrawing } from "./silhouette";
import { compileCharSchema, type SchemaCheck } from "./schema";
import {
  ATTACH_PARTS,
  ATTACH_SOCKETS,
  GIRTH_WINDOW,
  HEIGHT_SCALE_WINDOW,
  MAX_ATTACHMENTS,
  MAX_VARIANTS,
  MORPH_TARGETS,
  PIECE_NAMES,
  PROPORTION_CONTROLS,
  PROPORTION_KEYS,
  SLOT_NAMES,
  WORN_WHEN,
  emptyState,
  heightConsistency,
  nodeEstimate,
  prefabReducer,
  type AttachPart,
  type AttachSocket,
  type PrefabAction,
  type PrefabState,
  type AttachmentRow,
  type Tier,
  type WornWhen,
} from "./state";
import { createDiagnostics, type DiagnosticsSnapshot } from "./diagnostics";
import {
  PREVIEW_POSE_IDS,
  mountCharacterPreview,
  previewBuildFetcher,
  type PreviewEdit,
  type PreviewPanel,
  type PreviewPoseId,
} from "./preview";

// ---------------------------------------------------------------------------
// What the app is holding
// ---------------------------------------------------------------------------

/** Where the document on screen came from, which decides what "save" can honestly produce. */
type Source =
  | { readonly kind: "pack"; readonly file: string; readonly pack: PackFile; readonly index: number }
  /** Picked with the file input. It is not in the pack, so its own identity fields are the real ones. */
  | { readonly kind: "disk"; readonly file: string; readonly record: CharRecord }
  | { readonly kind: "preset"; readonly preset: Preset }
  | { readonly kind: "blank"; readonly tier: Tier };

const model = {
  validator: compileCharSchema(null), // fatal until the schema arrives; the form still opens
  state: emptyState("named"),
  problems: [] as string[],
  source: { kind: "blank", tier: "named" } as Source,
  packFiles: [] as string[],
  dirty: false,
  bootError: null as string | null,
};

/**
 * The four readings the panel carries (DSGN-003): `schema` and `record` belong to this page, `binder`
 * and `frames` to the preview mount, and the mount is handed this same object so the status line and
 * the panel speak about one page.
 *
 * D-766's rule is that a blank page must name the stage that died, so nothing is filled in "just in
 * case": a stage stays `pending` until work reaches it, and the panel prints that word rather than an
 * `ok` nobody earned.
 */
const diagnostics = createDiagnostics();

/** What `window.__designer` exposes to the Playwright gate (ALIVE-6) and to a human in the console. */
interface DesignerGlobal {
  readonly diagnostics: DiagnosticsSnapshot;
  readonly turntable: { readonly yawDegrees: number; readonly spinning: boolean };
  readonly pose: { readonly id: PreviewPoseId | null; readonly applied: boolean };
}

declare global {
  interface Window {
    /** Written on every painted frame, once the preview has mounted; absent before that. */
    __designer?: DesignerGlobal;
  }
}

function sourceTitle(source: Source): string {
  if (source.kind === "pack") {
    return `${source.file} · ${recordLabel(source.pack.records[source.index] ?? {}, source.index)}`;
  }
  if (source.kind === "disk") return `${source.file} · from disk`;
  return source.kind === "preset" ? `preset ${source.preset.name}` : `blank ${source.tier} body`;
}

/**
 * What a save will contain. For a pack record that is the file's own object with only `prefab`
 * replaced. For a preset or a blank body the identity fields are placeholders, and the status bar says
 * so: the designer edits a prefab, it does not author characters, so a human has to name a new one.
 */
function recordToSave(): { readonly record: CharRecord; readonly inventedIdentity: boolean } {
  if (model.source.kind === "pack") {
    return { record: model.source.pack.records[model.source.index] ?? {}, inventedIdentity: false };
  }
  // A file the human chose keeps the identity it arrived with — nothing had to be invented for it.
  if (model.source.kind === "disk") return { record: model.source.record, inventedIdentity: false };
  const slug = model.source.kind === "preset" ? model.source.preset.name : `new_${model.source.tier}`;
  return { record: { id: slug, displayName: slug.replace(/[_-]/g, " "), tags: [model.state.tier] }, inventedIdentity: true };
}

// ---------------------------------------------------------------------------
// DOM helpers
// ---------------------------------------------------------------------------

function el<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  out: { text?: string; className?: string; attrs?: Record<string, string> } = {},
): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  if (out.text !== undefined) node.textContent = out.text;
  if (out.className !== undefined) node.className = out.className;
  for (const [key, value] of Object.entries(out.attrs ?? {})) node.setAttribute(key, value);
  return node;
}

function button(label: string, onPress: () => void, attrs: Record<string, string> = {}): HTMLButtonElement {
  const node = el("button", { text: label, attrs: { type: "button", ...attrs } });
  node.addEventListener("click", onPress);
  return node;
}

function choice(catalogue: readonly string[]): HTMLOptionElement[] {
  return catalogue.map((value) => el("option", { text: value, attrs: { value } }));
}

/**
 * A numeric control, bound to a getter rather than to a snapshot.
 *
 * After every edit the app calls `resync()`, which reads the reducer's answer back out of state — so a
 * value the reducer clamped, refused, or rounded snaps the box to what will actually be written. The
 * pointer is the control's address in the prefab: a `ClampNotice` or an `ajv` error is matched against
 * it to put a red mark on the control that caused it, which is why `ClampNotice.pointer` is kept in the
 * same shape `ajv` writes.
 */
function numberControl(input: {
  readonly label: string;
  readonly pointer: string;
  readonly min: number;
  readonly max: number;
  readonly step: number;
  readonly get: () => number | undefined;
  readonly set: (raw: string) => void;
  readonly disabled?: () => boolean;
}): HTMLLabelElement {
  const { label, pointer, min, max, step, get, set } = input;
  const row = el("label", { className: "row", attrs: { "data-pointer": pointer } });
  row.append(el("span", { text: label }));
  const box = el("input", { attrs: { type: "number", min: String(min), max: String(max), step: String(step) } });
  const dial = el("input", { attrs: { type: "range", min: String(min), max: String(max), step: String(step) } });
  const readout = el("output");
  row.append(box, dial, readout);
  const show = (): void => {
    const value = get();
    // An absent optional key — a slot's `roughness` or `metalness` — shows as an empty box, never as a
    // plausible default: `prefabToJson` omits the key, and the renderer keeps its own 0.85/0.35.
    box.value = value === undefined ? "" : String(value);
    dial.value = value === undefined ? String(min) : String(value);
    dial.disabled = value === undefined || input.disabled?.() === true;
    readout.textContent = value === undefined ? "not set" : value.toFixed(3);
    flag(row, pointer);
    if (input.disabled !== undefined) {
      box.disabled = input.disabled();
    }
  };
  box.addEventListener("input", () => {
    readout.textContent = box.value;
    set(box.value);
  });
  dial.addEventListener("input", () => set(dial.value));
  resyncers.push(show);
  show();
  return row;
}

/** A labelled `<select>` whose selection is read back out of state on every resync. */
function picker(input: {
  readonly label: string;
  readonly pointer: string;
  readonly values: readonly string[];
  readonly get: () => string;
  readonly set: (value: string) => void;
  readonly disabled?: () => boolean;
}): HTMLLabelElement {
  const row = el("label", { className: "pick", attrs: { "data-pointer": input.pointer } });
  row.append(el("span", { text: input.label }));
  const menu = el("select");
  menu.append(...choice(input.values));
  row.append(menu);
  const show = (): void => {
    menu.value = input.get();
    if (input.disabled !== undefined) menu.disabled = input.disabled();
    flag(row, input.pointer);
  };
  menu.addEventListener("change", () => input.set(menu.value));
  resyncers.push(show);
  show();
  return row;
}

/** A colour well. `input[type=color]` only speaks lowercase `#rrggbb`, which is the schema's pattern. */
function colourWell(input: { readonly pointer: string; readonly get: () => string; readonly set: (value: string) => void }): HTMLInputElement {
  const well = el("input", { attrs: { type: "color" } });
  const show = (): void => {
    const value = input.get();
    // `state.ts` stores the upper-case hex the schema's pattern asks for, and `input[type=color]` only
    // speaks lower case. Matching case-sensitively here made every stored colour read back as black.
    well.value = /^#[0-9a-f]{6}$/i.test(value) ? value.toLowerCase() : "#000000";
    well.title = value;
    flag(well, input.pointer);
  };
  well.addEventListener("input", () => input.set(well.value));
  resyncers.push(show);
  show();
  return well;
}

/** A pressed/unpressed chip — `visible`, `varySlots`, outfit pieces, attach-set pieces. */
function chip(input: {
  readonly label: string;
  readonly pointer: string;
  readonly get: () => boolean;
  readonly press: () => void;
  readonly disabled?: () => boolean;
}): HTMLButtonElement {
  const node = button(input.label, () => input.press(), { "aria-pressed": "false" });
  const show = (): void => {
    node.setAttribute("aria-pressed", String(input.get()));
    node.disabled = input.disabled?.() ?? false;
    flag(node, input.pointer);
  };
  resyncers.push(show);
  show();
  return node;
}

function chipRow(items: readonly HTMLButtonElement[]): HTMLDivElement {
  const row = el("div", { className: "chips" });
  row.append(...items);
  return row;
}

// ---------------------------------------------------------------------------
// Re-render policy
// ---------------------------------------------------------------------------

/** Every control registers a reader here; `resync()` asks the reducer's state what it now holds. */
const resyncers: Array<() => void> = [];

let flaggedBySchema = new Set<string>();
let flaggedByNotice = new Set<string>();
let lastCheck: SchemaCheck = { ok: true, issues: [] };

function flag(node: HTMLElement, pointer: string): void {
  node.classList.toggle("flagged", flaggedBySchema.has(pointer) || flaggedByNotice.has(pointer));
}

/**
 * Whether the *shape* of the prefab changed — as opposed to a value inside a control that already
 * exists. Numeric controls resync themselves, so a rebuild is only needed when blocks appear or vanish
 * (the tier, `morphs`/`outfits`/`variation` presence) or a row is added or removed; rebuilding during a
 * slider drag would drop the drag.
 */
function shapeKey(state: PrefabState): string {
  return JSON.stringify([
    state.tier,
    state.morphs === null,
    state.outfits === null,
    state.variation === null,
    state.slots.map((slot) => slot.name),
    state.attachments.map((row) => row.piece),
    state.outfits?.length ?? -1,
    state.variation?.attachSets.length ?? -1,
    Object.keys(state.extras),
  ]);
}

function dispatch(action: PrefabAction): void {
  const before = shapeKey(model.state);
  model.state = prefabReducer(model.state, action);
  model.dirty = true;
  if (shapeKey(model.state) !== before) renderForm();
  else {
    resync();
    renderDerived();
  }
}

function resync(): void {
  for (const show of resyncers) show();
}

// ---------------------------------------------------------------------------
// The shell
// ---------------------------------------------------------------------------

interface Shell {
  readonly root: HTMLElement;
  readonly sourceSelect: HTMLSelectElement;
  readonly recordSelect: HTMLSelectElement;
  readonly diskInput: HTMLInputElement;
  readonly formCol: HTMLElement;
  readonly identityBody: HTMLElement;
  readonly previewBox: HTMLElement;
  /** Where the 3D preview puts its canvas (DSGN-002). */
  readonly previewHost: HTMLElement;
  readonly previewStats: HTMLElement;
  /** Turntable buttons and pose chips, built once the preview mount exists (DSGN-003). */
  readonly previewControls: HTMLElement;
  /** The four stage readings from `diagnostics.ts`, in panel order (DSGN-003). */
  readonly diagnosticsBox: HTMLElement;
  readonly readoutBox: HTMLElement;
  readonly problemList: HTMLUListElement;
  readonly noticeList: HTMLUListElement;
  readonly issueList: HTMLUListElement;
  readonly statusText: HTMLElement;
  /** The one-line stage summary the status bar carries, under `statusText`. */
  readonly evidenceText: HTMLElement;
}

function buildShell(): Shell {
  const mount = document.getElementById("designer-root") ?? document.body;
  mount.replaceChildren();

  const sourceSelect = el("select", { attrs: { "aria-label": "Document to open" } });
  const recordSelect = el("select", { attrs: { "aria-label": "Record inside that file" } });
  // 04:446 asks for a record to come in from disk as well as from the pack. The file is read here and
  // never written back — `save()` hands it over as a download, which is the only write this tool has.
  const diskInput = el("input", { attrs: { type: "file", accept: ".json,application/json", "aria-label": "Load a character record JSON from disk" } });
  diskInput.addEventListener("change", () => void openFromDisk(diskInput.files?.[0] ?? null));
  const openButton = button("Open", () => void openSelected());
  const downloadButton = button("Download JSON", save, { title: "Saves to your browser's downloads folder — this tool never writes into packages/content/json" });
  const reloadButton = button("Re-fetch", () => void openSelected(), { title: "Re-read the pack file from the read-only route, discarding unsaved edits" });

  const topbar = el("div", { className: "topbar" });
  topbar.append(
    el("h1", { text: "Character designer · v1a" }),
    sourceSelect,
    openButton,
    recordSelect,
    diskInput,
    downloadButton,
    reloadButton,
    el("span", { className: "hint", text: "dev tool · reads packages/content/json read-only · saves a download" }),
  );

  const identityBody = el("div");
  const identityCol = el("div", { className: "col" });
  identityCol.append(identityBody);

  const formCol = el("div", { className: "col" });

  const previewBox = el("div", { className: "silhouette" });
  // DSGN-002: the third column's headline is the body as `render-three` will actually draw it.
  const previewHost = el("div", { className: "preview3d" });
  // DSGN-003: readouts and controls sit under the canvas, not over it — the canvas is what a drag
  // lands on, and a button floating on a WebGL surface eats the pointer.
  const previewControls = el("div", { className: "preview-controls" });
  const previewStats = el("div", { className: "preview-stats" });
  const diagnosticsBox = el("ul", { className: "diagnostics" });
  const readoutBox = el("div", { className: "readouts" });
  const problemList = el("ul", { className: "errors" });
  const noticeList = el("ul", { className: "errors" });
  const issueList = el("ul", { className: "errors" });

  const panel = (title: string, list: HTMLUListElement): HTMLFieldSetElement => {
    const box = el("fieldset");
    box.append(el("legend", { text: title }), list);
    return box;
  };

  const previewCol = el("div", { className: "col" });
  previewCol.append(
    el("h2", { text: "The body, in three dimensions" }),
    note("Built by the same `charpipe` pipeline the game loads, drawn by the same renderer adapter `apps/web` uses. Drag on it to look around; it turns by itself when you do not. This is the shape the prefab produces, not a picture of it."),
    previewHost,
    previewControls,
    previewStats,
    panel("Why this page looks like this", diagnosticsBox),
    el("h2", { text: "The body, as the game sees it" }),
    note("The black silhouette. The reference is the 1.8 m frame the renderer draws a player at, so the drawing and the silhouette share one authority."),
    previewBox,
    readoutBox,
    panel("Refused edits", noticeList),
    panel("Loaded with problems", problemList),
    panel("Schema says", issueList),
  );

  const statusText = el("span", { className: "ok", text: "starting…" });
  const evidenceText = el("span", { className: "evidence", text: "" });
  const statusbar = el("div", { className: "statusbar" });
  statusbar.append(statusText, evidenceText);

  const columns = el("div", { className: "columns" });
  columns.append(identityCol, formCol, previewCol);

  const frame = el("div", { className: "designer" });
  frame.append(topbar, columns, statusbar);
  mount.append(frame);

  return { root: mount, sourceSelect, recordSelect, diskInput, formCol, identityBody, previewBox, previewHost, previewStats, previewControls, diagnosticsBox, readoutBox, problemList, noticeList, issueList, statusText, evidenceText };
}

const shell = buildShell();

// ---------------------------------------------------------------------------
// Loading
// ---------------------------------------------------------------------------

function say(detail: string, bad = false): void {
  shell.statusText.className = bad ? "bad" : "ok";
  shell.statusText.textContent = detail;
}

function message(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

/** The open menu: the pack's own files, this app's presets, and two blank bodies. */
function fillSourceMenu(): void {
  const pack = el("optgroup", { attrs: { label: "pack · packages/content/json/characters" } });
  pack.append(...model.packFiles.map((file) => el("option", { text: file, attrs: { value: `pack:${file}` } })));
  const presets = el("optgroup", { attrs: { label: "preset · apps/character-designer/presets" } });
  presets.append(...PRESETS.map((preset) => el("option", { text: `${preset.name} — ${preset.blurb}`, attrs: { value: `preset:${preset.name}` } })));
  const blanks = el("optgroup", { attrs: { label: "blank" } });
  blanks.append(
    el("option", { text: "named body, no wardrobe", attrs: { value: "blank:named" } }),
    el("option", { text: "generic body, variation menu", attrs: { value: "blank:generic" } }),
  );
  shell.sourceSelect.replaceChildren(pack, presets, blanks);
}

async function boot(): Promise<void> {
  say("reading char.schema.json over /__rbr2__/…");
  diagnostics.start("schema", "reading char.schema.json over /__rbr2__/");
  try {
    model.validator = compileCharSchema(await fetchSchema());
    model.packFiles = await fetchCharacterFiles();
    const drift = schemaDrift();
    if (drift !== null) model.problems = [drift];
    // Only after Ajv compiled it: a schema that merely downloaded is not a schema this page can trust.
    diagnostics.pass(
      "schema",
      `char.schema.json compiled · ${String(model.packFiles.length)} pack file(s)${drift === null ? "" : " · drift"}`,
    );
  } catch (error) {
    model.bootError = `the read-only content routes did not answer: ${message(error)} — start the dev server with \`pnpm --filter @rbr2/character-designer dev\``;
    diagnostics.fail("schema", `the read-only content routes did not answer: ${message(error)}`);
  }
  fillSourceMenu();
  shell.sourceSelect.value = model.packFiles[0] !== undefined ? `pack:${model.packFiles[0]}` : `preset:${PRESETS[0]?.name ?? ""}`;
  const asked = recordFromUrl();
  if (asked === null) {
    await openSelected();
    return;
  }
  shell.sourceSelect.value = `pack:${asked}`;
  if (shell.sourceSelect.value === "") {
    // Not just a status line: `renderDerived()` rewrites the status bar from `sourceTitle`, so a name
    // that does not exist has to be said where the render cannot erase it.
    model.problems = [`?record=${asked}: the pack has no file by that name — the open menu lists what there is`];
    diagnostics.fail("record", `?record=${asked}: the pack has no file by that name`);
    renderForm();
    return;
  }
  await openSelected();
}

/**
 * `?record=roger` is the dev flag of 04:446. A vite dev server gives the page no way to read a CLI
 * flag, so the document to open arrives in the URL instead — which also makes a given body a link
 * someone can paste. `roger`, `roger.json` and a full route path all name the same file.
 */
function recordFromUrl(): string | null {
  const asked = new URLSearchParams(window.location.search).get("record");
  if (asked === null || asked === "") return null;
  if (asked.includes("/")) return asked;
  return asked.endsWith(".json") ? asked : `${asked}.json`;
}

/**
 * Open the record the human chose with the file input (04:446: "Load a record JSON from disk").
 *
 * The file never gets written back, so the only risk here is a file that is not a record: it is reported
 * in the status bar rather than left to the schema, which would describe a `undefined` prefab.
 */
async function openFromDisk(file: File | null): Promise<void> {
  if (file === null) return;
  say(`reading ${file.name}…`);
  diagnostics.start("record", `reading ${file.name} from disk`);
  try {
    const raw: unknown = JSON.parse(await file.text());
    if (typeof raw !== "object" || raw === null || Array.isArray(raw)) throw new Error("the file is not a JSON object");
    const record = raw as CharRecord;
    const parsed = stateFromRecord(record);
    adopt({ kind: "disk", file: file.name, record }, parsed.state, parsed.problems);
    // There is no "record inside that file" to choose when the file is one record.
    shell.recordSelect.replaceChildren();
    shell.recordSelect.disabled = true;
  } catch (error) {
    say(`${file.name} could not be opened: ${message(error)}`, true);
    diagnostics.fail("record", `${file.name} could not be opened: ${message(error)}`);
  }
}

/**
 * The one comparison that keeps the form honest about the schema it fetched: if `char.schema.json`
 * gains a fifth measurement and `@rbr2/shared`/`state.ts` do not, the controls would silently stop
 * showing it and the prefab would save without it.
 */
function schemaDrift(): string | null {
  const schemaKeys = [...model.validator.proportionKeys].sort();
  const appKeys: readonly string[] = [...PROPORTION_KEYS].sort();
  const missing = schemaKeys.filter((key) => !appKeys.includes(key));
  const extra = appKeys.filter((key) => !schemaKeys.includes(key));
  if (missing.length === 0 && extra.length === 0) return null;
  return [
    "the fetched schema and this build's controls disagree about `proportions` — trust the schema, not this form",
    missing.length === 0 ? null : `schema knows, controls do not: ${missing.join(", ")}`,
    extra.length === 0 ? null : `controls offer, schema forbids: ${extra.join(", ")}`,
  ]
    .filter((line): line is string => line !== null)
    .join(" · ");
}

async function openSelected(): Promise<void> {
  const [kind, ...rest] = shell.sourceSelect.value.split(":");
  const name = rest.join(":");
  const previousRecord = Number.parseInt(shell.recordSelect.value, 10);
  say(`opening ${name}…`);
  diagnostics.start("record", `opening ${kind}:${name}`);
  try {
    if (kind === "pack") {
      const pack = await fetchCharacterFile(name);
      const index = Number.isNaN(previousRecord) ? 0 : Math.min(previousRecord, Math.max(0, pack.records.length - 1));
      applyPack(pack, index);
      return;
    }
    if (kind === "preset") {
      const preset = PRESETS.find((entry) => entry.name === name);
      if (preset === undefined) throw new Error(`no preset named ${name}`);
      const parsed = stateFromPrefab(preset.prefab);
      adopt({ kind: "preset", preset }, parsed.state, [
        `${preset.name} is a preset, not a pack record — a download from here carries placeholder identity fields`,
        ...parsed.problems,
      ]);
      return;
    }
    const tier: Tier = name === "generic" ? "generic" : "named";
    adopt({ kind: "blank", tier }, emptyState(tier), []);
  } catch (error) {
    model.problems = [`could not open ${name}: ${message(error)}`];
    say(`could not open ${name}`, true);
    // `start()`, then failure: the panel keeps printing this until a later open actually passes the
    // stage, which is the retry contract `diagnostics.ts` documents.
    diagnostics.fail("record", `could not open ${name}: ${message(error)}`);
    renderDerived();
  }
}

/**
 * One record of a pack file becomes the document. The file itself stays read-only; a save only ever
 * replaces its `prefab`.
 */
function applyPack(pack: PackFile, index: number): void {
  const parsed = stateFromRecord(pack.records[index] ?? {});
  const source: Source = { kind: "pack", file: pack.file, pack, index };
  adopt(source, parsed.state, [...pack.problems, ...parsed.problems]);
  shell.recordSelect.replaceChildren(...pack.records.map((entry, at) => el("option", { text: recordLabel(entry, at), attrs: { value: String(at) } })));
  shell.recordSelect.value = String(index);
  shell.recordSelect.disabled = pack.records.length < 2;
}

function adopt(source: Source, state: PrefabState, problems: readonly string[]): void {
  model.source = source;
  model.problems = [...problems];
  model.state = prefabReducer(model.state, { type: "load_prefab", state });
  model.dirty = false;
  // The stage answers with what is actually on screen, not with "the fetch returned": a pack with
  // problems still opened, and the problems are listed under their own heading.
  diagnostics.pass("record", sourceTitle(source));
  renderForm();
}

// ---------------------------------------------------------------------------
// Saving
// ---------------------------------------------------------------------------

/**
 * The whole write path: rebuild a full character record with the edited prefab in it, serialize it, and
 * hand the bytes to the browser.
 *
 * The confirm on a failing prefab is deliberate. The designer does not veto an export the way
 * `pnpm content:validate` would — a human carries the file to that gate, and that round trip is the
 * safety model, not this tool's own approval.
 */
function save(): void {
  const { record, inventedIdentity } = recordToSave();
  if (!lastCheck.ok && !window.confirm(`This prefab does not satisfy char.schema.json (${String(lastCheck.issues.length)} issue(s)). Download it anyway?`)) {
    return;
  }
  const name = model.source.kind === "pack" || model.source.kind === "disk" ? model.source.file : `${String(record["id"] ?? "character")}.json`;
  downloadJson(name, serializeRecord(recordWithPrefab(record, model.state)));
  model.dirty = false;
  if (inventedIdentity) {
    model.problems = [
      `${name} downloaded with placeholder identity fields — \`id\`, \`displayName\` and \`tags\` are a human's to settle before it joins the pack`,
    ];
  }
  say(`downloaded ${name} · nothing was written into the pack`, inventedIdentity);
  renderDerived();
}

// ---------------------------------------------------------------------------
// Everything derived from state
// ---------------------------------------------------------------------------

function fillList(list: HTMLUListElement, items: readonly string[]): void {
  list.replaceChildren(...items.map((item) => el("li", { text: item })));
  list.parentElement?.toggleAttribute("hidden", items.length === 0);
}

function renderDerived(): void {
  lastCheck = model.validator.check(prefabToJson(model.state));
  flaggedBySchema = new Set(lastCheck.issues.map((issue) => issue.pointer));
  flaggedByNotice = new Set(model.state.notices.map((notice) => notice.pointer));
  resync();
  const drawing = drawSilhouette(model.state);

  const body = heightConsistency(model.state.proportions);
  const estimate = nodeEstimate(model.state);
  const variation = model.state.variation;
  fillList(shell.noticeList, model.state.notices.map((notice) => `${notice.pointer} — ${notice.detail}`));
  fillList(
    shell.problemList,
    [...model.problems, ...(model.bootError === null ? [] : [model.bootError])],
  );
  fillList(shell.issueList, lastCheck.fatal === undefined ? lastCheck.issues.map((issue) => `${issue.pointer === "" ? "(prefab)" : issue.pointer} — ${issue.message}`) : [lastCheck.fatal]);

  shell.readoutBox.replaceChildren(
    readout("Height typed", `${model.state.proportions.heightMetres.toFixed(3)} m`),
    readout("Limb stack expects", `${body.expected.toFixed(3)} m`),
    readout("Off by", `${(body.delta >= 0 ? "+" : "") + body.delta.toFixed(3)} m · ${(body.fraction * 100).toFixed(1)}%`, body.withinWindow ? "ok" : "bad"),
    readout("As drawn", `${drawing.drawnHeight.toFixed(3)} m`),
    readout("Nodes", `${String(estimate.nodes)} / ${String(estimate.budget)}`, estimate.nodes > estimate.budget ? "bad" : "ok"),
    readout("Materials", String(estimate.materials)),
    readout("Attachments", `${String(model.state.attachments.length)} / ${String(MAX_ATTACHMENTS)}`, model.state.attachments.length > MAX_ATTACHMENTS ? "bad" : "ok"),
    readout("Outfits", String(model.state.outfits?.length ?? "absent")),
    readout("Variants", variation === null ? "absent" : `${String(variation.maxVariants)} / ${String(MAX_VARIANTS)}`),
    readout("Unmodelled keys kept", Object.keys(model.state.extras).length === 0 ? "none" : Object.keys(model.state.extras).join(", "), Object.keys(model.state.extras).length === 0 ? "ok" : "bad"),
  );

  shell.statusText.className = lastCheck.ok ? "ok" : "bad";
  shell.statusText.textContent = `${sourceTitle(model.source)} · ${model.state.tier} · ${model.dirty ? "unsaved" : "saved"} · schema ${lastCheck.ok ? "passes" : `fails (${String(lastCheck.issues.length)})`}`;
  renderDiagnostics();
  renderPreview(drawing);
  renderPreview3d();
}

// ---------------------------------------------------------------------------
// The 3D preview (DSGN-002)
// ---------------------------------------------------------------------------

/**
 * The preview panel, or null until the first derived render creates it.
 *
 * It is created lazily rather than beside `buildShell()` because mounting starts a renderer, and a
 * renderer that cannot get a canvas context must not be able to take the form down with it: the
 * failure is caught, reported in the third column, and the page keeps working.
 */
let preview: PreviewPanel | null = null;
let previewFailure: string | null = null;
/** The turntable and pose controls, built the first time the mount succeeds (DSGN-003). */
let previewControls: PreviewControls | null = null;

/** What the panel should be showing right now: the document on screen, plus what the schema says. */
function previewEdit(): PreviewEdit {
  const id = recordToSave().record["id"];
  return {
    characterId: typeof id === "string" && id !== "" ? id : "uncharacter",
    prefab: prefabToJson(model.state),
    valid: lastCheck.ok,
    problems: lastCheck.issues.map(
      (issue) => `${issue.pointer === "" ? "(prefab)" : issue.pointer} — ${issue.message}`,
    ),
  };
}

// ---------------------------------------------------------------------------
// The evidence panel (DSGN-003)
// ---------------------------------------------------------------------------

/**
 * Re-draw the four readings in place.
 *
 * The rows are kept rather than replaced: this runs inside the preview's frame callback, and handing
 * `replaceChildren` a fresh set of `li`s sixty times a second would churn the DOM for text that changes
 * once. `pending` is printed, never skipped - a stage the page has not reached is not evidence for it.
 */
function renderDiagnostics(): void {
  const readings = diagnostics.readings();
  readings.forEach((reading, index) => {
    const row = shell.diagnosticsBox.children[index] ?? el("li");
    row.textContent = `${reading.stage} — ${reading.state} · ${reading.detail}`;
    row.className = reading.state === "failed" ? "bad" : "";
    if (row.parentElement === null) shell.diagnosticsBox.append(row);
  });
  shell.evidenceText.textContent = diagnostics.line();
}

/**
 * What `window.__designer` carries: the merged snapshot plus the two controls' state, so the Playwright
 * gate can assert a turn and a pose through the same numbers a human reads on screen.
 */
function publishDesigner(): void {
  if (preview === null) return;
  const stats = preview.stats();
  window.__designer = {
    diagnostics: diagnostics.snapshot(),
    turntable: { yawDegrees: stats.yawDegrees, spinning: preview.turntable.spinning() },
    pose: { id: stats.pose, applied: stats.poseApplied },
  };
}

// ---------------------------------------------------------------------------
// The turntable and the pose chips (DSGN-003)
// ---------------------------------------------------------------------------

const POSE_LABELS: Readonly<Record<PreviewPoseId, string>> = { walk: "Walk", run: "Run", crouch: "Crouch" };

interface PreviewControls {
  /** The readout under the canvas: whole degrees, because a turntable is a pose and not a gauge. */
  readonly degrees: HTMLOutputElement;
  readonly spin: HTMLButtonElement;
  readonly poseChips: ReadonlyMap<PreviewPoseId, HTMLButtonElement>;
  /** Re-read the panel, which is the one authority the buttons and the frame loop agree on. */
  readonly sync: () => void;
}

/**
 * Build the controls once, when the mount first exists.
 *
 * Every reader asks the panel for its current value rather than remembering one: the canvas can turn
 * without a button - a drag, the idle spin - and a control that cached the angle it last set would
 * then show a number the screen does not agree with.
 */
function buildPreviewControls(panel: PreviewPanel): PreviewControls {
  const degrees = el("output", { className: "tt-degrees", text: "0°" });
  const spin = button("Auto-spin", () => panel.turntable.spin(!panel.turntable.spinning()), {
    "aria-pressed": "true",
    // Debug hook for `e2e/designer-smoke.spec.ts` (ALIVE-6): a gate that finds a control by its label
    // has to pin the label, and `−15°` is spelled with U+2212 — a selector no one can retype reliably.
    "data-spin": "",
  });
  const view = el("div", { className: "tt" });
  view.append(
    el("span", { className: "tt-label", text: "View" }),
    button("−15°", () => panel.turntable.step(-1), { "data-step": "-1" }),
    button("Reset", () => panel.turntable.reset(), { "data-reset": "" }),
    button("+15°", () => panel.turntable.step(1), { "data-step": "1" }),
    degrees,
    spin,
  );

  const poseChips = new Map<PreviewPoseId, HTMLButtonElement>();
  const poses = el("div", { className: "poses" });
  poses.append(el("span", { className: "tt-label", text: "Pose" }));
  for (const id of PREVIEW_POSE_IDS) {
    // A chip is a toggle: a held pose clicked again releases back to rest, which is the only way out of
    // a hold and the thing an A/B comparison needs at the end of it.
    const chip = button(
      POSE_LABELS[id],
      () => {
        if (panel.poses.id() === id) panel.poses.release();
        else panel.poses.hold(id);
      },
      { "data-pose": id },
    );
    poseChips.set(id, chip);
    poses.append(chip);
  }
  shell.previewControls.replaceChildren(view, poses);

  const sync = (): void => {
    degrees.textContent = `${String(Math.round(panel.turntable.degrees()))}°`;
    spin.setAttribute("aria-pressed", String(panel.turntable.spinning()));
    for (const [id, chip] of poseChips) chip.setAttribute("aria-pressed", String(panel.poses.id() === id));
  };
  sync();
  return { degrees, spin, poseChips, sync };
}

/**
 * Hand the settled document to the panel. A document the schema refuses is still handed over — the
 * panel reads the refusal out under the canvas instead of building a model of a broken prefab,
 * which is the honest half of "keep showing the last good model, and say so".
 */
function renderPreview3d(): void {
  if (preview === null && previewFailure === null) {
    try {
      preview = mountCharacterPreview({
        host: shell.previewHost,
        build: previewBuildFetcher(),
        diagnostics,
        // Per painted frame: the readings only this mount owns, the controls it drives, and the global
        // the gate reads. The mount calls this after `render()`, so `stats()` describes the frame shown.
        onFrame: () => {
          renderDiagnostics();
          previewControls?.sync();
          publishDesigner();
        },
      });
      previewControls = buildPreviewControls(preview);
    } catch (cause) {
      previewFailure = message(cause);
      shell.previewHost.replaceChildren(
        el("p", { className: "bad", text: `The 3D preview could not start: ${previewFailure}` }),
      );
      renderDiagnostics();
      return;
    }
  }
  if (preview === null) return;
  preview.show(previewEdit());
  const stats = preview.stats();
  shell.previewStats.replaceChildren(
    readout("Backend", stats.backend),
    readout("Model", stats.displayedAssetId ?? "none yet"),
    // The count the leak guard is judged by: however fast the form is typed in, one character
    // asset is resident at most. Two would mean the previous one was never released.
    readout("Resident assets", String(stats.residentAssets), stats.residentAssets <= 1 ? "ok" : "bad"),
    readout("Draw items", String(stats.instances)),
    readout("Builds / loads", `${String(stats.builds)} / ${String(stats.loads)}`),
    // ALIVE-6, on screen: a preview that has not painted is a red gate, not a cosmetic delay.
    readout("Frames", String(stats.frames), stats.frames > 0 ? "ok" : "bad"),
    readout("View", `${String(Math.round(stats.yawDegrees))}°`),
    readout("Pose", stats.pose === null ? "rest" : stats.poseApplied ? stats.pose : `${stats.pose} · no rig`, stats.pose === null || stats.poseApplied ? "ok" : "bad"),
  );
}

function readout(label: string, value: string, tone: "ok" | "bad" = "ok"): HTMLDivElement {
  const box = el("div", { className: "ro" });
  box.append(el("span", { text: label }), el("b", { text: value, className: tone }));
  return box;
}

/**
 * The drawing is rebuilt from state as an SVG string — three groups, so the stylesheet can draw the
 * catalogue pieces over the body, and the guides over both.
 */
function renderPreview(drawing: SilhouetteDrawing): void {
  shell.previewBox.innerHTML = `<svg viewBox="${drawing.viewBox}" preserveAspectRatio="xMidYMax meet" role="img" aria-label="Front view of the body being edited, drawn from its proportions">
<g class="body">${drawing.body.join("")}</g>
<g class="catalogue">${drawing.catalogued.join("")}</g>
<g class="guides">${drawing.guides.join("")}</g>
</svg>`;
}

// ---------------------------------------------------------------------------
// The form
// ---------------------------------------------------------------------------

/**
 * Rebuild both editable columns.
 *
 * Called only when the shape of the prefab changed (`dispatch`) or a new document was loaded (`adopt`).
 * Every control re-registers its reader in `resyncers`, which is why that list is emptied first: a
 * stale reader would keep pointing at a detached node and pin the old state in memory.
 */
function renderForm(): void {
  resyncers.length = 0;
  shell.identityBody.replaceChildren(...identityColumn());
  shell.formCol.replaceChildren(...formSections());
  renderDerived();
}

function section(title: string, body: readonly Node[]): HTMLFieldSetElement {
  const box = el("fieldset");
  box.append(el("legend", { text: title }), ...body);
  return box;
}

function note(text: string): HTMLParagraphElement {
  return el("p", { text, className: "hint" });
}

/** A block the schema forbids on this tier — said out loud instead of left as a silently missing panel. */
function absence(text: string): HTMLParagraphElement {
  return el("p", { text, className: "none" });
}

function keyList(keys: readonly string[]): HTMLUListElement {
  const list = el("ul", { className: "errors" });
  list.append(...keys.map((key) => el("li", { text: key })));
  return list;
}

function labelledRow(label: string, ...controls: Node[]): HTMLDivElement {
  const row = el("div", { className: "row" });
  row.append(el("span", { text: label }), ...controls);
  return row;
}

/**
 * A free-text name (an outfit's). It resyncs from state like every other control, but skips itself while
 * it has the caret — rewriting `value` mid-typing would fight the designer.
 */
function textControl(input: { readonly label: string; readonly pointer: string; readonly get: () => string; readonly set: (value: string) => void }): HTMLLabelElement {
  const row = el("label", { className: "row", attrs: { "data-pointer": input.pointer } });
  row.append(el("span", { text: input.label }));
  const box = el("input", { attrs: { type: "text" } });
  row.append(box);
  const show = (): void => {
    if (document.activeElement !== box) box.value = input.get();
    flag(row, input.pointer);
  };
  box.addEventListener("change", () => input.set(box.value));
  resyncers.push(show);
  show();
  return row;
}

// ---------------------------------------------------------------------------
// Column one: what the document is
// ---------------------------------------------------------------------------

function identityColumn(): Node[] {
  const tier = picker({
    label: "tier",
    pointer: "/tier",
    values: ["named", "generic"],
    get: () => model.state.tier,
    set: (value) => dispatch({ type: "set_tier", tier: value === "generic" ? "generic" : "named" }),
  });
  const pinned = el("dl", { className: "identity" });
  pinned.append(el("dt", { text: "version" }), el("dd", { text: String(model.state.version) }), el("dt", { text: "rig" }), el("dd", { text: model.state.rig }));

  const identity = el("dl", { className: "identity" });
  const record = model.source.kind === "pack" ? model.source.pack.records[model.source.index] ?? {} : recordToSave().record;
  for (const key of ["id", "displayName", "tags"]) {
    identity.append(el("dt", { text: key }), el("dd", { text: JSON.stringify(record[key] ?? null) }));
  }

  const extras = Object.keys(model.state.extras).sort();
  return [
    tier,
    note("The tier is not cosmetic: a named prefab must carry `outfits` and must not carry `variation`; a generic one is the other way round. Switching it rewrites whatever the new tier forbids, and every change it makes is listed under Refused edits."),
    note("`version` and `rig` are each pinned to one value by the schema, so they are shown, not offered."),
    pinned,
    el("h2", { text: "Identity (read-only)" }),
    note("This tool edits a `prefab`. Everything else in the record — identity, stats, inventory — comes along untouched and comes back out in the download."),
    identity,
    extras.length === 0
      ? el("h2", { text: "Keys with no control" })
      : section(`Keys with no control (${String(extras.length)})`, [
          note("Carried verbatim so a save cannot delete what the form cannot edit. The prefab is closed with `additionalProperties: false`, so each of these is also a schema failure to settle by hand."),
          keyList(extras),
        ]),
  ];
}

// ---------------------------------------------------------------------------
// Column two: the body
// ---------------------------------------------------------------------------

function formSections(): Node[] {
  return [proportionsSection(), morphsSection(), slotsSection(), attachmentsSection(), outfitsSection(), variationSection()];
}

/**
 * All fourteen measurements, on both tiers.
 *
 * There is no `heightScale` row here on purpose: `heightScale` exists only inside the generic
 * `variation` menu, as the range the variants are drawn from, so it gets a `heightScaleRange` control
 * in that section. Inventing a `proportions.heightScaleMetres` row is exactly what the prefab's
 * `additionalProperties: false` would refuse.
 */
function proportionsSection(): HTMLFieldSetElement {
  const rows = PROPORTION_CONTROLS.map((control) =>
    numberControl({
      label: control.label,
      pointer: `/proportions/${control.key}`,
      min: control.min,
      max: control.max,
      step: control.step,
      get: () => model.state.proportions[control.key],
      set: (raw) => dispatch({ type: "set_proportion", key: control.key, raw }),
    }),
  );
  return section("Proportions", [
    note("Sliders run between the ceilings already decided elsewhere — charpipe's minimum dimension, and for `heightMetres` its 0.5-2.4 m window. The number box is not capped to the slider: type past it and the reducer clamps the value, marks the row, and names the window it used. `heightMetres` is never clamped against the limb sum — that is charpipe's conversion-time rule, not the authoring one — so the mismatch is a readout instead."),
    ...rows,
  ]);
}

function morphsSection(): HTMLFieldSetElement | HTMLParagraphElement {
  if (model.state.morphs === null) {
    return absence("No `morphs` block. A generic body inherits the shared body's zeroed weights and the schema gives it nowhere to put them; switch the tier to named to edit them.");
  }
  const sliders = MORPH_TARGETS.map((target) =>
    numberControl({
      label: target,
      pointer: `/morphs/${target}`,
      min: 0,
      max: 1,
      step: 0.01,
      get: () => model.state.morphs?.[target],
      set: (raw) => dispatch({ type: "set_morph", target, raw }),
    }),
  );
  return section("Morphs", [
    note("Influence per baked morph target, 0-1. The converter bakes these into the shared body at export, so the preview shows the first-order effect — a squash flattens and broadens, a lift does the opposite — rather than the mesh's real falloff."),
    ...sliders,
    labelledRow("", button("Set all to zero", () => dispatch({ type: "reset_morphs" }))),
  ]);
}

function slotsSection(): HTMLFieldSetElement {
  const declared = new Set(model.state.slots.map((slot) => slot.name));
  const rows = model.state.slots.flatMap((slot, index): Node[] => [
    labelledRow(slot.name, button("Remove", () => dispatch({ type: "remove_slot", index }))),
    labelledRow(
      "colour",
      colourWell({
        pointer: `/slots[${String(index)}]/color`,
        get: () => model.state.slots[index]?.color ?? slot.color,
        set: (value) => dispatch({ type: "set_slot_color", index, color: value }),
      }),
    ),
    slotNumber(index, "roughness"),
    slotNumber(index, "metalness"),
  ]);
  const undeclared = SLOT_NAMES.filter((name) => !declared.has(name));
  return section(`Slots (${String(model.state.slots.length)} of ${String(SLOT_NAMES.length)} declared)`, [
    note("A slot is a named surface a piece or a variation takes colour from; only these names exist. `skin` cannot be removed — the variation menu may not recolour it, and it is the surface the silhouette test reads."),
    ...rows,
    undeclared.length === 0
      ? absence("Every name is declared; the vocabulary is closed.")
      : addRow("Declare a slot", undeclared, (name) => dispatch({ type: "add_slot", name: name as CharacterSlotName }), "Declare"),
  ]);
}

function slotNumber(index: number, field: "roughness" | "metalness"): HTMLLabelElement {
  return numberControl({
    label: field,
    pointer: `/slots[${String(index)}]/${field}`,
    min: 0,
    max: 1,
    step: 0.01,
    get: () => model.state.slots[index]?.[field],
    // An empty box means "the file never said", which is not the same state as 0 — charpipe then keeps
    // its own default, and writing 0.85 into every slot of every record is not an improvement.
    set: (raw) => dispatch(raw.trim() === "" ? { type: "clear_slot_number", index, field } : { type: "set_slot_number", index, field, raw }),
  });
}

/** The one way to name a thing the reducer has to validate: a menu of what is still available. */
function addRow(label: string, values: readonly string[], add: (value: string) => void, action: string): HTMLDivElement {
  const menu = el("select");
  menu.append(...values.map((value) => el("option", { text: value, attrs: { value } })));
  const row = labelledRow(label, menu, button(action, () => add(menu.value)));
  resyncers.push(() => {
    if (!values.includes(menu.value)) menu.value = values[0] ?? "";
  });
  return row;
}

// ---------------------------------------------------------------------------
// 4 outfit pieces — the catalogue and the wardrobe
// ---------------------------------------------------------------------------

/**
 * Where a piece hangs and which slot it colours, when attaching one the designer has never seen.
 *
 * Both are guesses the designer may overrule. `slot` is deliberately only a *preference*: the reducer
 * refuses an undeclared slot and says "declare the slot first", which teaches the dependency instead of
 * quietly borrowing `skin` and printing an apron in body colour. There are only four pieces, and each
 * has an obvious home: two hang off the head, two off the torso, front or back.
 */
const DEFAULT_ATTACHMENT: Record<string, { readonly part: AttachPart; readonly socket: AttachSocket; readonly slot: string }> = {
  cap: { part: "head", socket: "top", slot: "cap" },
  hair: { part: "head", socket: "top", slot: "hair" },
  apron: { part: "torso", socket: "front", slot: "apron" },
  backpack: { part: "torso", socket: "back", slot: "backpack" },
};

const FALLBACK_ATTACHMENT = { part: "torso", socket: "front", slot: "skin" } as const;

function attachmentsSection(): HTMLFieldSetElement {
  const attached = new Set(model.state.attachments.map((row) => row.piece));
  const rows = model.state.attachments.flatMap((row, index): Node[] => {
    const live = (): AttachmentRow | undefined => model.state.attachments[index];
    const toggler = el("input", { attrs: { type: "checkbox" } });
    toggler.addEventListener("change", () => dispatch({ type: "toggle_attachment", index }));
    resyncers.push(() => {
      toggler.checked = live()?.visible ?? row.visible;
    });
    const at = `/attachments[${String(index)}]`;
    return [
      labelledRow(row.piece, toggler, el("span", { text: "visible", className: "hint" }), button("Remove", () => dispatch({ type: "remove_attachment", index }))),
      picker({ label: "part", pointer: `${at}/part`, values: ATTACH_PARTS, get: () => live()?.part ?? row.part, set: (value) => dispatch({ type: "set_attachment", index, field: "part", value }) }),
      picker({ label: "socket", pointer: `${at}/socket`, values: ATTACH_SOCKETS, get: () => live()?.socket ?? row.socket, set: (value) => dispatch({ type: "set_attachment", index, field: "socket", value }) }),
      picker({ label: "slot", pointer: `${at}/slot`, values: model.state.slots.map((slot) => slot.name), get: () => live()?.slot ?? "", set: (value) => dispatch({ type: "set_attachment_slot", index, slot: value }) }),
    ];
  });
  const available = PIECE_NAMES.filter((piece) => !attached.has(piece));
  return section(`Attachments (${String(model.state.attachments.length)} of ${String(MAX_ATTACHMENTS)})`, [
    note("A piece the body has room for, and which body part it hangs off. `slot` is where its colour comes from, so the menu lists only slots this prefab declares; the reducer refuses a piece an outfit still wants."),
    ...rows,
    available.length === 0
      ? absence(`All ${String(PIECE_NAMES.length)} pieces are attached.`)
      : addRow(
          "Attach a piece",
          available,
          (piece) => {
            const guess = DEFAULT_ATTACHMENT[piece] ?? FALLBACK_ATTACHMENT;
            dispatch({ type: "add_attachment", piece: piece as CharacterAttachmentPiece, part: guess.part, socket: guess.socket, slot: guess.slot as CharacterSlotName });
          },
          "Attach",
        ),
  ]);
}

function outfitsSection(): HTMLFieldSetElement | HTMLParagraphElement {
  if (model.state.outfits === null) {
    return absence("No `outfits` block. Only a named prefab carries one — the schema gives a generic body the variation menu instead and refuses both on one prefab. Switch the tier to named to edit outfits.");
  }
  const rows = model.state.outfits.flatMap((outfit, index): Node[] => {
    const at = `/outfits[${String(index)}]`;
    return [
      labelledRow(`outfit ${String(index)}`, button("Remove", () => dispatch({ type: "remove_outfit", index }))),
      textControl({ label: "name", pointer: `${at}/name`, get: () => model.state.outfits?.[index]?.name ?? outfit.name, set: (name) => dispatch({ type: "rename_outfit", index, name }) }),
      picker({ label: "wornWhen", pointer: `${at}/wornWhen`, values: WORN_WHEN, get: () => model.state.outfits?.[index]?.wornWhen ?? outfit.wornWhen, set: (value) => dispatch({ type: "set_outfit_worn_when", index, wornWhen: value as WornWhen }) }),
      toggleChips(`${at}/pieces`, PIECE_NAMES, (piece) => model.state.outfits?.[index]?.pieces.includes(piece as CharacterAttachmentPiece) ?? false, (piece) => dispatch({ type: "toggle_outfit_piece", index, piece: piece as CharacterAttachmentPiece })),
    ];
  });
  const name = el("input", { attrs: { type: "text", placeholder: "alternate_school" } });
  const when = el("select");
  when.append(...WORN_WHEN.map((value) => el("option", { text: value, attrs: { value } })));
  return section(`Outfits (${String(model.state.outfits.length)})`, [
    note("An outfit is a named set of attached pieces plus when the character wears it. A piece cannot join an outfit it is not attached to, and the last outfit of a named prefab cannot go — the schema requires at least one."),
    ...rows,
    labelledRow("Add an outfit", name, when, button("Add", () => dispatch({ type: "add_outfit", name: name.value, wornWhen: (when.value ?? "kitchen") as WornWhen }))),
  ]);
}

// ---------------------------------------------------------------------------
// 5 generic variation
// ---------------------------------------------------------------------------

function variationSection(): HTMLFieldSetElement | HTMLParagraphElement {
  const menu = model.state.variation;
  if (menu === null) {
    return absence("No `variation` menu. Only a generic prefab carries one; a named character is one body the designer typed, not a draw from a range. Switch the tier to generic to edit it.");
  }
  const bounds = (field: "heightScaleRange" | "girthRange"): readonly [number, number] => (field === "heightScaleRange" ? HEIGHT_SCALE_WINDOW : GIRTH_WINDOW);
  const range = (field: "heightScaleRange" | "girthRange", label: string): Node[] => {
    const [min, max] = bounds(field);
    const end = (which: 0 | 1, word: string): HTMLLabelElement =>
      numberControl({
        label: `${label} ${word}`,
        pointer: `/variation/${field}/${String(which)}`,
        min,
        max,
        step: 0.01,
        get: () => model.state.variation?.[field][which] ?? menu[field][which],
        set: (raw) => dispatch({ type: "set_variation_range", field, which, raw }),
      });
    return [end(0, "floor"), end(1, "ceiling")];
  };
  const sets = menu.attachSets.flatMap((_pieces, setIndex): Node[] => [
    labelledRow(`set ${String(setIndex)}`, button("Remove set", () => dispatch({ type: "remove_attach_set", setIndex }))),
    toggleChips(`/variation/attachSets[${String(setIndex)}]`, PIECE_NAMES, (piece) => model.state.variation?.attachSets[setIndex]?.includes(piece as CharacterAttachmentPiece) ?? false, (piece) => dispatch({ type: "toggle_attach_set_piece", setIndex, piece: piece as CharacterAttachmentPiece })),
  ]);
  return section("Variation menu", [
    note("What the engine may draw per instance. Both windows belong to `06:31`, not to this tool — the sliders stop where it stops, so a value that cannot survive a season does not look editable."),
    ...range("heightScaleRange", "heightScale"),
    ...range("girthRange", "girth"),
    el("h3", { text: "Slots a variant may recolour" }),
    toggleChips("/variation/varySlots", SLOT_NAMES.filter((name) => name !== "skin"), (name) => model.state.variation?.varySlots.includes(name as CharacterSlotName) ?? false, (name) => dispatch({ type: "toggle_vary_slot", slot: name as CharacterSlotName })),
    note("`skin` is not offered: the schema forbids a variation from recolouring it, because the silhouette test reads that surface."),
    numberControl({ label: "maxVariants", pointer: "/variation/maxVariants", min: 1, max: MAX_VARIANTS, step: 1, get: () => model.state.variation?.maxVariants ?? menu.maxVariants, set: (raw) => dispatch({ type: "set_max_variants", raw }) }),
    el("h3", { text: "Attachment sets a variant may wear" }),
    ...sets,
    labelledRow("", button("Add an empty set", () => dispatch({ type: "add_attach_set" }))),
  ]);
}

/**
 * A row of pressable chips over a closed vocabulary — outfit `pieces`, `varySlots`, an attach set.
 *
 * `isOn` reads live state instead of a snapshot taken here: a chip's reader runs after every edit, and
 * a Set captured at build time would keep showing yesterday's membership when an edit elsewhere — the
 * reducer's tier rewrite, say — changed it.
 */
function toggleChips(pointer: string, values: readonly string[], isOn: (value: string) => boolean, toggle: (value: string) => void): HTMLDivElement {
  return chipRow(values.map((value) => chip({ label: value, pointer, get: () => isOn(value), press: () => toggle(value) })));
}

// ---------------------------------------------------------------------------
// Wiring
// ---------------------------------------------------------------------------

shell.recordSelect.addEventListener("change", () => {
  if (model.source.kind === "pack") applyPack(model.source.pack, Number.parseInt(shell.recordSelect.value, 10) || 0);
});

// Nothing here writes to disk and a download is easy to forget mid-edit, so leaving costs a prompt.
window.addEventListener("beforeunload", (event) => {
  if (model.dirty) event.preventDefault();
});

void boot();
