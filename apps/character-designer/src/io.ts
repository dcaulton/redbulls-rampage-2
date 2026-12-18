/**
 * The designer's only outside world (DSGN-001): three read-only GETs, and a browser download.
 *
 * `packages/content/json/**` is read-only for this packet, and `@rbr2/content`'s exports map
 * publishes only `.` and `./package.json`, so a character record cannot even be `import`ed.
 * `vite.config.ts` therefore serves the pack over `/__rbr2__/…`, GET-only and read-only, and this
 * module is the client half of that contract. The route prefix is restated here as a string rather
 * than imported from the config on purpose — the config must not pull `ajv` and this module into its
 * own module graph — and `io.test.ts` pins the two copies together so they cannot drift.
 *
 * Saving is `downloadJson`: a `Blob` and an `<a download>`. The file lands in the browser's downloads
 * folder and a human decides whether it belongs in the pack, which is what keeps this tool's output
 * reviewable by the same `pnpm content:validate` gate that reviews a hand edit.
 *
 * Parsing is deliberately tolerant and never throws. Pack records are hand-authored; a designer that
 * refuses to open one is worse than one that shows it and lists what it could not honour. Legibility
 * rules are "keep what is legible, say what was dropped", and anything the model has no control for
 * rides along in `PrefabState.extras` so load-then-save is lossless.
 */

import type { CharacterAttachmentPiece, CharacterMorphTarget, CharacterSlotName } from "@rbr2/shared";
import genericBasePreset from "../presets/generic_base.json";
import namedStarterPreset from "../presets/named_starter.json";
import {
  ATTACH_PARTS,
  ATTACH_SOCKETS,
  GIRTH_WINDOW,
  HEIGHT_SCALE_WINDOW,
  MAX_VARIANTS,
  MORPH_TARGETS,
  PIECE_NAMES,
  PROPORTION_KEYS,
  SLOT_NAMES,
  WORN_WHEN,
  defaultVariation,
  emptyState,
  type AttachmentRow,
  type OutfitRow,
  type PrefabState,
  type ProportionKey,
  type SlotRow,
  type Tier,
  type VariationMenu,
} from "./state";

// ---------------------------------------------------------------------------
// Routes
// ---------------------------------------------------------------------------

/** Restated from `vite.config.ts` `ROUTE`. `io.test.ts` asserts the two copies match. */
export const PACK_ROUTE = "/__rbr2__/";

/** `char.schema.json`, compiled at boot by `schema.ts`. */
export const SCHEMA_URL = `${PACK_ROUTE}char.schema.json`;

/** `{ "files": ["roger.json", …] }` — names only, so opening the tool costs one small request. */
export const CHARACTER_LIST_URL = `${PACK_ROUTE}characters`;

/** One pack file. The server answers 400 for anything not shaped like `[a-z0-9_]+.json`. */
export function characterUrl(file: string): string {
  return `${PACK_ROUTE}characters/${encodeURIComponent(file)}`;
}

/** A character record, still un-narrowed — the designer only ever replaces its `prefab`. */
export type CharRecord = Record<string, unknown>;

export interface PackFile {
  readonly file: string;
  readonly records: readonly CharRecord[];
  readonly problems: readonly string[];
}

async function getJson(url: string): Promise<unknown> {
  const response = await fetch(url, { cache: "no-store" });
  const text = await response.text();
  if (!response.ok) {
    const reason = readErrorReason(text);
    throw new Error(`${url} → HTTP ${String(response.status)}${reason === null ? "" : `: ${reason}`}`);
  }
  return JSON.parse(text) as unknown;
}

function readErrorReason(text: string): string | null {
  try {
    const parsed = JSON.parse(text) as { error?: unknown };
    return typeof parsed.error === "string" ? parsed.error : null;
  } catch {
    return null;
  }
}

export async function fetchSchema(): Promise<unknown> {
  return getJson(SCHEMA_URL);
}

export async function fetchCharacterFiles(): Promise<string[]> {
  const raw = await getJson(CHARACTER_LIST_URL);
  const files = (raw as { files?: unknown }).files;
  return Array.isArray(files) ? files.filter((file): file is string => typeof file === "string") : [];
}

/**
 * Fetch and unpack one pack file.
 *
 * Pack files are envelopes, not records: `packages/content/json/characters/roger.json` is
 * `{ "characters": [ … ] }` and `generic_students.json` holds a whole class, so one file can yield
 * many characters. Both shapes are accepted, plus a bare record and a bare array, because the
 * designer should open a hand-edited file rather than refuse it.
 */
export async function fetchCharacterFile(file: string): Promise<PackFile> {
  return parsePackFile(file, await getJson(characterUrl(file)));
}

export function parsePackFile(file: string, raw: unknown): PackFile {
  const problems: string[] = [];
  if (Array.isArray(raw)) return { file, records: raw.filter(isRecord), problems };
  if (!isRecord(raw)) return { file, records: [], problems: [`${file}: expected a JSON object`] };
  const wrapped = raw["characters"];
  if (Array.isArray(wrapped)) {
    const kept = wrapped.filter(isRecord);
    if (kept.length !== wrapped.length) {
      problems.push(`${file}: ${String(wrapped.length - kept.length)} non-object entries under \`characters\` were skipped`);
    }
    return { file, records: kept, problems };
  }
  if (wrapped !== undefined) problems.push(`${file}: \`characters\` is not an array — the object was read as a single record`);
  return { file, records: [raw], problems };
}

function isRecord(value: unknown): value is CharRecord {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/** What the top bar offers per record: its content id, its name, and a fallback index label. */
export function recordLabel(record: CharRecord, index: number): string {
  const id = typeof record["id"] === "string" ? record["id"] : `record ${String(index + 1)}`;
  const name = typeof record["displayName"] === "string" ? ` — ${record["displayName"]}` : "";
  return `${id}${name}`;
}

// ---------------------------------------------------------------------------
// Presets
// ---------------------------------------------------------------------------

export interface Preset {
  readonly name: string;
  readonly blurb: string;
  readonly prefab: unknown;
}

/**
 * Starting bodies, kept as `presets/*.json` rather than built in code so they stay readable,
 * diffable content a designer can edit without touching a `.ts`. They are imported rather than
 * fetched — unlike the pack, they are this app's own files, so a static import keeps `vite build`
 * self-contained. `schema.test.ts` validates both against `char.schema.json`.
 */
export const PRESETS: readonly Preset[] = [
  {
    name: "named_starter",
    blurb: "named body, four catalogue pieces, two outfits",
    prefab: namedStarterPreset,
  },
  {
    name: "generic_base",
    blurb: "generic authority body with the variation menu",
    prefab: genericBasePreset,
  },
];

// ---------------------------------------------------------------------------
// Loading: pack record → PrefabState
// ---------------------------------------------------------------------------

export interface ParsedPrefab {
  readonly state: PrefabState;
  /** Everything the reader could not honour, in the words the UI prints. Never fatal. */
  readonly problems: readonly string[];
}

/** Keys a control can reach. Anything else in a prefab is carried in `extras`, not deleted. */
const KNOWN_PREFAB_KEYS: readonly string[] = ["version", "tier", "rig", "proportions", "slots", "morphs", "attachments", "outfits", "variation"];

/** The record's `prefab`, or a fresh body when it has none (`prefab` is optional forever). */
export function stateFromRecord(record: CharRecord): ParsedPrefab {
  const raw = record["prefab"];
  if (raw === undefined || raw === null) {
    return {
      state: emptyState("named"),
      problems: ["this record has no `prefab` yet — the form opened on a blank body, and saving will add one"],
    };
  }
  return stateFromPrefab(raw);
}

/**
 * Tolerant reader for a prefab. The rule throughout is "keep what is legible, say what was dropped":
 * a bad entry is reported against its JSON pointer rather than thrown, because opening a
 * half-authored record is more useful to a designer than an error screen.
 */
export function stateFromPrefab(raw: unknown): ParsedPrefab {
  const problems: string[] = [];
  if (!isRecord(raw)) {
    return { state: emptyState("named"), problems: ["`prefab` is not an object — the form opened on a blank body"] };
  }

  const tier: Tier = raw["tier"] === "generic" ? "generic" : "named";
  if (raw["tier"] !== "generic" && raw["tier"] !== "named") {
    problems.push(`\`tier\` is ${jsonSnippet(raw["tier"])}, not "named" or "generic" — the form opened as named`);
  }
  if (raw["version"] !== 1) problems.push(`\`version\` is ${jsonSnippet(raw["version"])} — the only prefab version is 1, and that is what will be written`);
  if (raw["rig"] !== undefined && raw["rig"] !== "biped_v1") problems.push(`\`rig\` is ${jsonSnippet(raw["rig"])} — \`biped_v1\` is the only rig charpipe knows`);

  const base = emptyState(tier);
  const extras: Record<string, unknown> = {};
  for (const key of Object.keys(raw)) {
    if (!KNOWN_PREFAB_KEYS.includes(key)) extras[key] = raw[key];
  }

  const variation = raw["variation"] === undefined || raw["variation"] === null ? null : readVariation(raw["variation"], problems);
  const outfits = raw["outfits"] === undefined || raw["outfits"] === null ? null : readOutfits(raw["outfits"], problems);
  if (tier === "named" && variation !== null) problems.push("`variation` is present on a named prefab — it will not validate (char.schema.json:475)");
  if (tier === "generic" && outfits !== null) problems.push("`outfits` is present on a generic prefab — it will not validate (char.schema.json:497)");
  if (tier === "generic" && raw["morphs"] !== undefined && raw["morphs"] !== null) {
    problems.push("`morphs` is present on a generic prefab — a generic body inherits the shared zeros (char.schema.json:511-519)");
  }
  if (Object.keys(extras).length > 0) {
    problems.push(`kept verbatim, because no control can reach them: ${Object.keys(extras).map((key) => `\`${key}\``).join(", ")}`);
  }

  return {
    state: {
      version: 1,
      tier,
      rig: "biped_v1",
      proportions: readProportions(raw["proportions"], base, problems),
      slots: readSlots(raw["slots"], problems),
      morphs: raw["morphs"] === undefined || raw["morphs"] === null ? null : readMorphs(raw["morphs"], problems),
      attachments: readAttachments(raw["attachments"], problems),
      outfits,
      variation,
      extras,
      notices: [],
    },
    problems,
  };
}

function jsonSnippet(value: unknown): string {
  if (value === undefined) return "absent";
  const text = JSON.stringify(value) ?? "undefined";
  return text.length > 40 ? `${text.slice(0, 40)}…` : text;
}

function readProportions(raw: unknown, base: PrefabState, problems: string[]): PrefabState["proportions"] {
  if (!isRecord(raw)) {
    if (raw !== undefined) problems.push("`proportions` is not an object — the fourteen measurements opened at their defaults");
    return base.proportions;
  }
  const next: Record<ProportionKey, number> = { ...base.proportions };
  for (const key of PROPORTION_KEYS) {
    const value = raw[key];
    if (typeof value === "number" && Number.isFinite(value)) {
      next[key] = value;
    } else if (value !== undefined) {
      problems.push(`/proportions/${key} is ${jsonSnippet(value)}, not a number — held at ${String(base.proportions[key])}`);
    }
  }
  for (const key of Object.keys(raw)) {
    if (!(PROPORTION_KEYS as readonly string[]).includes(key)) problems.push(`/proportions/${key} is not a measurement the schema defines — dropped`);
  }
  return next;
}

function readSlots(raw: unknown, problems: string[]): SlotRow[] {
  if (!Array.isArray(raw)) {
    if (raw !== undefined) problems.push("`slots` is not an array — the form opened with the five default slots");
    return emptyState("named").slots.map((row) => ({ ...row }));
  }
  const rows: SlotRow[] = [];
  raw.forEach((entry, at) => {
    const pointer = `/slots/${String(at)}`;
    if (!isRecord(entry)) return void problems.push(`${pointer} is ${jsonSnippet(entry)}, not a slot object — dropped`);
    const name = entry["name"];
    if (typeof name !== "string" || !isSlotName(name)) return void problems.push(`${pointer}/name is ${jsonSnippet(name)}, outside the closed slot vocabulary — dropped`);
    if (rows.some((row) => row.name === name)) {
      return void problems.push(`${pointer}/name repeats \`${name}\` — only one slot may carry a name; the later copy was dropped`);
    }
    const colour = typeof entry["color"] === "string" && COLOR_PATTERN.test(entry["color"]) ? entry["color"] : null;
    if (colour === null) problems.push(`${pointer}/color is ${jsonSnippet(entry["color"])}, not #rrggbb — held at the default tone until it is picked`);
    const roughness = unitAt(entry["roughness"]);
    const metalness = unitAt(entry["metalness"]);
    rows.push({
      name,
      color: colour ?? "#9C6B45",
      ...(roughness === null ? {} : { roughness }),
      ...(metalness === null ? {} : { metalness }),
    });
  });
  // `skin` is the body's own material — charpipe has nothing to paint the torso with without it.
  if (!rows.some((row) => row.name === "skin")) {
    rows.unshift({ name: "skin", color: "#9C6B45" });
    problems.push("`slots` carried no `skin` — one was added, since it is the body material and no control may remove it");
  }
  return rows;
}

const COLOR_PATTERN = /^#[0-9a-fA-F]{6}$/;

/** A 0..1 material scalar, or null for "absent" — which is what lets charpipe bake its default. */
function unitAt(value: unknown): number | null {
  return typeof value === "number" && Number.isFinite(value) ? Math.min(1, Math.max(0, value)) : null;
}

function isSlotName(value: string): value is CharacterSlotName {
  return (SLOT_NAMES as readonly string[]).includes(value);
}

function readMorphs(raw: unknown, problems: string[]): PrefabState["morphs"] {
  if (!isRecord(raw)) {
    problems.push("`morphs` is not an object — the four targets opened at zero");
    return { squash: 0, stretch: 0, blink: 0, mouth_open: 0 };
  }
  const next: Record<CharacterMorphTarget, number> = { squash: 0, stretch: 0, blink: 0, mouth_open: 0 };
  for (const target of MORPH_TARGETS) {
    const value = raw[target];
    if (typeof value === "number" && Number.isFinite(value)) {
      next[target] = Math.min(1, Math.max(0, value));
    } else if (value !== undefined) {
      problems.push(`/morphs/${target} is ${jsonSnippet(value)}, not a number — held at 0`);
    }
  }
  for (const key of Object.keys(raw)) {
    if (!(MORPH_TARGETS as readonly string[]).includes(key)) problems.push(`/morphs/${key} is not a baked morph target — dropped`);
  }
  return next;
}

function readAttachments(raw: unknown, problems: string[]): AttachmentRow[] {
  if (raw === undefined) return [];
  if (!Array.isArray(raw)) {
    problems.push("`attachments` is not an array — the catalogue opened empty");
    return [];
  }
  const rows: AttachmentRow[] = [];
  raw.forEach((entry, at) => {
    const pointer = `/attachments/${String(at)}`;
    if (!isRecord(entry)) return void problems.push(`${pointer} is ${jsonSnippet(entry)}, not an attachment — dropped`);
    const piece = vocab(entry["piece"], PIECE_NAMES);
    if (piece === null) return void problems.push(`${pointer}/piece is ${jsonSnippet(entry["piece"])}, outside the four pieces — dropped`);
    const part = vocab(entry["part"], ATTACH_PARTS);
    if (part === null) return void problems.push(`${pointer}/part is ${jsonSnippet(entry["part"])}, not head or torso — dropped`);
    const socket = vocab(entry["socket"], ATTACH_SOCKETS);
    if (socket === null) return void problems.push(`${pointer}/socket is ${jsonSnippet(entry["socket"])}, not top, back or front — dropped`);
    const slot = entry["slot"];
    if (typeof slot !== "string" || !isSlotName(slot)) {
      return void problems.push(`${pointer}/slot is ${jsonSnippet(slot)}, outside the slot vocabulary — dropped; declare the slot first if it should exist`);
    }
    rows.push({ piece, part, socket, slot, visible: entry["visible"] === true });
  });
  return rows;
}

function readOutfits(raw: unknown, problems: string[]): OutfitRow[] {
  if (!Array.isArray(raw)) {
    problems.push("`outfits` is not an array — the wardrobe opened empty, and a named record needs one");
    return [];
  }
  const rows: OutfitRow[] = [];
  raw.forEach((entry, at) => {
    const pointer = `/outfits/${String(at)}`;
    if (!isRecord(entry)) return void problems.push(`${pointer} is ${jsonSnippet(entry)}, not an outfit — dropped`);
    const name = entry["name"];
    if (typeof name !== "string" || !OUTFIT_NAME_PATTERN.test(name)) {
      return void problems.push(`${pointer}/name is ${jsonSnippet(name)}, not lower_snake_case — dropped`);
    }
    if (rows.some((row) => row.name === name)) return void problems.push(`${pointer}/name repeats \`${name}\` — the later outfit was dropped`);
    const wornWhen = vocab(entry["wornWhen"], WORN_WHEN);
    if (wornWhen === null) return void problems.push(`${pointer}/wornWhen is ${jsonSnippet(entry["wornWhen"])}, not default or kitchen — dropped`);
    const listed = Array.isArray(entry["pieces"]) ? entry["pieces"] : [];
    const pieces = listed.filter(isPiece);
    if (pieces.length !== listed.length) {
      problems.push(`${pointer}/pieces held ${String(listed.length - pieces.length)} name(s) outside the catalogue — dropped from this outfit`);
    }
    if (pieces.length === 0) problems.push(`${pointer}/pieces is empty — every outfit must wear at least one piece (char.schema.json:358-360)`);
    rows.push({ name, wornWhen, pieces });
  });
  if (!rows.some((row) => row.wornWhen === "default")) problems.push('no outfit is `wornWhen: "default"` — a named record must name exactly one (char.schema.json:479-487)');
  return rows;
}

const OUTFIT_NAME_PATTERN = /^[a-z][a-z0-9_]*$/;

function vocab<T extends string>(value: unknown, list: readonly T[]): T | null {
  return typeof value === "string" && (list as readonly string[]).includes(value) ? (value as T) : null;
}

function isPiece(value: unknown): value is CharacterAttachmentPiece {
  return typeof value === "string" && (PIECE_NAMES as readonly string[]).includes(value);
}

function readVariation(raw: unknown, problems: string[]): VariationMenu {
  const fallback = defaultVariation();
  if (!isRecord(raw)) {
    problems.push("`variation` is not an object — the menu opened at the defaults from docs/ws2/05");
    return fallback;
  }
  return {
    heightScaleRange: readRange(raw["heightScaleRange"], HEIGHT_SCALE_WINDOW, "heightScaleRange", problems, fallback.heightScaleRange),
    girthRange: readRange(raw["girthRange"], GIRTH_WINDOW, "girthRange", problems, fallback.girthRange),
    varySlots: readVarySlots(raw["varySlots"], problems),
    attachSets: readAttachSets(raw["attachSets"], problems, fallback.attachSets),
    maxVariants: readMaxVariants(raw["maxVariants"], problems, fallback.maxVariants),
  };
}

function readRange(
  value: unknown,
  window: readonly [number, number],
  field: string,
  problems: string[],
  fallback: readonly [number, number],
): readonly [number, number] {
  if (!Array.isArray(value) || typeof value[0] !== "number" || typeof value[1] !== "number") {
    problems.push(`/variation/${field} is ${jsonSnippet(value)}, not a [low, high] pair — held at ${JSON.stringify(fallback)}`);
    return fallback;
  }
  const low = inside(value[0], window);
  const high = inside(value[1], window);
  if (low !== value[0] || high !== value[1]) problems.push(`/variation/${field} left the ${JSON.stringify(window)} window — pulled inside it`);
  return low <= high ? [low, high] : [high, low];
}

function inside(value: number, window: readonly [number, number]): number {
  return Math.min(window[1], Math.max(window[0], value));
}

function readVarySlots(raw: unknown, problems: string[]): CharacterSlotName[] {
  if (raw === undefined) return [];
  if (!Array.isArray(raw)) {
    problems.push("`variation/varySlots` is not an array — no slot will vary");
    return [];
  }
  const kept = raw.filter((name): name is CharacterSlotName => typeof name === "string" && isSlotName(name));
  if (kept.length !== raw.length) problems.push("`variation/varySlots` held names outside the slot vocabulary — dropped");
  return kept.filter((name) => name !== "skin");
}

function readAttachSets(
  raw: unknown,
  problems: string[],
  fallback: readonly (readonly CharacterAttachmentPiece[])[],
): readonly (readonly CharacterAttachmentPiece[])[] {
  if (!Array.isArray(raw)) {
    problems.push("`variation/attachSets` is not an array — the menu opened with the three defaults from docs/ws2/05");
    return fallback;
  }
  const sets: (readonly CharacterAttachmentPiece[])[] = [];
  raw.forEach((entry, at) => {
    const pointer = `/variation/attachSets/${String(at)}`;
    if (!Array.isArray(entry)) return void problems.push(`${pointer} is ${jsonSnippet(entry)}, not a list of pieces — dropped`);
    const pieces = entry.filter(isPiece);
    if (pieces.length === 0) return void problems.push(`${pointer} holds no known piece — dropped; every set must wear at least one`);
    // Canonical piece order, so `["cap","backpack"]` and `["backpack","cap"]` are read as one set.
    const sorted = PIECE_NAMES.filter((piece) => pieces.includes(piece));
    if (sets.some((existing) => samePieces(existing, sorted))) return void problems.push(`${pointer} duplicates an earlier set — dropped`);
    sets.push(sorted);
  });
  if (sets.length === 0) {
    problems.push("`variation/attachSets` held nothing usable — the three defaults from docs/ws2/05 were restored");
    return fallback;
  }
  return sets;
}

function samePieces(a: readonly CharacterAttachmentPiece[], b: readonly CharacterAttachmentPiece[]): boolean {
  return a.length === b.length && a.every((piece, at) => piece === b[at]);
}

function readMaxVariants(raw: unknown, problems: string[], fallback: number): number {
  if (typeof raw !== "number" || !Number.isFinite(raw)) {
    problems.push(`/variation/maxVariants is ${jsonSnippet(raw)}, not a number — held at ${String(fallback)}`);
    return fallback;
  }
  const whole = Math.min(MAX_VARIANTS, Math.max(1, Math.round(raw)));
  if (whole !== raw) problems.push(`/variation/maxVariants is ${String(raw)} — held to a whole number inside 1..${String(MAX_VARIANTS)}`);
  return whole;
}

// ---------------------------------------------------------------------------
// Saving: PrefabState → JSON → browser download
// ---------------------------------------------------------------------------

/**
 * The prefab the file will contain, in the key order `char.schema.json` declares.
 *
 * Two rules the shape of `PrefabState` exists to make easy:
 *
 * - `null` means "no key". `morphs`, `outfits` and `variation` are emitted only when present,
 *   because the schema forbids each of them on one of the two tiers — writing an empty array to say
 *   "none" is the mistake this avoids (char.schema.json:475, :497, :511-519).
 * - a slot with no `roughness`/`metalness` stays without them, so charpipe bakes
 *   `ENTITY_MATERIAL_STYLE`'s defaults instead of a value the designer never chose.
 */
export function prefabToJson(state: PrefabState): Record<string, unknown> {
  const json: Record<string, unknown> = {
    version: state.version,
    tier: state.tier,
    rig: state.rig,
    proportions: Object.fromEntries(PROPORTION_KEYS.map((key) => [key, state.proportions[key]])),
    slots: state.slots.map((slot) => ({
      name: slot.name,
      color: slot.color,
      ...(slot.roughness === undefined ? {} : { roughness: slot.roughness }),
      ...(slot.metalness === undefined ? {} : { metalness: slot.metalness }),
    })),
    attachments: state.attachments.map((row) => ({
      piece: row.piece,
      part: row.part,
      socket: row.socket,
      slot: row.slot,
      visible: row.visible,
    })),
  };
  const morphs = state.morphs;
  if (morphs !== null) json["morphs"] = Object.fromEntries(MORPH_TARGETS.map((target) => [target, morphs[target]]));
  if (state.outfits !== null) {
    json["outfits"] = state.outfits.map((outfit) => ({ name: outfit.name, wornWhen: outfit.wornWhen, pieces: [...outfit.pieces] }));
  }
  if (state.variation !== null) {
    json["variation"] = {
      heightScaleRange: [...state.variation.heightScaleRange],
      girthRange: [...state.variation.girthRange],
      varySlots: [...state.variation.varySlots],
      attachSets: state.variation.attachSets.map((set) => [...set]),
      maxVariants: state.variation.maxVariants,
    };
  }
  // Unmodelled keys ride along last, so a load-then-save cycle is lossless even for a key that will
  // not validate. The schema check is what tells the designer about them.
  return { ...json, ...state.extras };
}

/**
 * The whole record with its `prefab` swapped — every other key (`id`, `displayName`, `tags`, the
 * 05 record fields the designer has no control for) untouched and in place. Spreading the record
 * first is what preserves the pack's key order, so the diff a human reviews is one block.
 */
export function recordWithPrefab(record: CharRecord, state: PrefabState): CharRecord {
  return { ...record, prefab: prefabToJson(state) };
}

/** Two-space indent and a trailing newline, which is how every file in the pack is written. */
export function serializeRecord(record: CharRecord): string {
  return `${JSON.stringify(record, null, 2)}\n`;
}

/** A preset as reducer state, through the same tolerant reader a pack record goes through. */
export function presetState(prefab: unknown): ParsedPrefab {
  return stateFromPrefab(prefab);
}

/**
 * Hand the file to the browser. The designer has no filesystem and must not acquire one: this is the
 * entire save path, and moving the download into `packages/content/json/characters/` stays a human
 * decision (06_designer_converter: "Save is a browser download, never a write into the pack").
 */
export function downloadJson(filename: string, text: string): void {
  const url = URL.createObjectURL(new Blob([text], { type: "application/json" }));
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = filename;
  document.body.append(anchor);
  anchor.click();
  anchor.remove();
  // Releasing the object URL immediately can cancel the download in some browsers; the task queue is
  // enough for the click to have taken the blob by then.
  setTimeout(() => URL.revokeObjectURL(url), 0);
}
