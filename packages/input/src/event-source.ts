/**
 * The browser seam for {@link KeyboardMouseInput} — the only place in `@rbr2/input` that names a DOM type.
 *
 * Two things live here, and the split is the point:
 *
 *   - **Field readers.** A handler takes `unknown`, reads the fields it needs by name, and coerces what is
 *     missing to a neutral. No `instanceof KeyboardEvent`, no `window.KeyboardEvent`: the project's unit
 *     tests run in `node` (`vitest.config.ts:17`) and dispatch a plain `Event` with the fields stamped on,
 *     so duck-typing here is what makes the adapter testable at all rather than only behind a DOM shim. It
 *     is also what lets a browser hand us a synthetic event — an automation stub, a `KeyboardEvent` from an
 *     `InputEvent` — without the adapter refusing it.
 *   - **The wheel's unit.** `normalizeWheelDelta` is the one place the browser's measurement is allowed to
 *     reach gameplay, and it normalises `deltaMode` to CSS pixels instead of reporting the raw number.
 *
 * `window` and `document` appear behind `typeof` guards only. A module-scope reference to either would throw
 * at import time in `node`, and `@rbr2/input` is in the `node`-environment vitest project.
 */

/** What `attach()` accepts. `window` and `document` both satisfy it; so does a bare test target. */
export type EventListenerTarget = EventTarget;

/** The listener signature, widened to `Event` so a stamped plain `Event` is a legal argument. */
export type EventListenerFn = (event: Event) => void;

/**
 * One registered listener, kept so `detach()` can remove exactly what `attach()` added.
 *
 * `options` exists for one reason: `wheel` must be registered `{ passive: false }`. A passive wheel
 * listener cannot call `preventDefault`, and D-730 wants the wheel for camera distance; registering it
 * passive "because most scroll listeners are" would make the cancel a silent no-op that only a browser
 * would notice.
 */
export interface EventListenerSpec {
  readonly type: string;
  readonly fn: EventListenerFn;
  readonly options?: boolean | AddEventListenerOptions;
}

// --- the event fields this package reads ----------------------------------------------------------

/**
 * The keyboard fields read by {@link readCode} / {@link readModifierChord}.
 *
 * `code` is the physical key (`"KeyW"`), never `key` — the reason is in `./bindings`' header, and the
 * consequence here is that a missing `code` reads as `""`, which binds to nothing.
 */
export interface KeyboardEventLike {
  readonly code?: string;
  readonly repeat?: boolean;
  readonly ctrlKey?: boolean;
  readonly shiftKey?: boolean;
  readonly altKey?: boolean;
  readonly metaKey?: boolean;
  readonly target?: unknown;
  readonly defaultPrevented?: boolean;
  preventDefault?: () => void;
}

/** A button transition: `button` is the index that changed, `buttons` the mask after it. */
export interface PointerEventLike extends KeyboardEventLike {
  readonly button?: number;
  readonly buttons?: number;
}

/** A pointer move: locked sessions report `movementX/Y`, unlocked ones are diffed from `clientX/Y`. */
export interface MouseMoveEventLike extends PointerEventLike {
  readonly clientX?: number;
  readonly clientY?: number;
  readonly movementX?: number;
  readonly movementY?: number;
}

/** The wheel, with the unit its deltas arrive in — see {@link normalizeWheelDelta}. */
export interface WheelEventLike extends MouseMoveEventLike {
  readonly deltaX?: number;
  readonly deltaY?: number;
  readonly deltaZ?: number;
  readonly deltaMode?: number;
}

/** Anything a `preventDefault` may be attempted on. */
export interface CancellableEvent {
  readonly defaultPrevented?: boolean;
  preventDefault?: () => void;
}

/** The three ways a target can be "something the player is typing into" (`03_CODE_MAP.md:297`). */
export interface EditableTargetLike {
  readonly tagName?: string;
  readonly isContentEditable?: boolean;
}

/** The only `document` field this package reads. */
export interface PointerLockDocumentLike {
  readonly pointerLockElement?: unknown;
}

// --- constants ------------------------------------------------------------------------------------

/** `WheelEvent.deltaMode` for pixels — Chromium's default for a mouse wheel. */
export const WHEEL_MODE_PIXEL = 0;
/** `WheelEvent.deltaMode` for lines — Firefox's default for a mouse wheel. */
export const WHEEL_MODE_LINE = 1;
/** `WheelEvent.deltaMode` for pages — a trackpad page fling. */
export const WHEEL_MODE_PAGE = 2;

/**
 * Pixels to charge a line of `deltaMode: LINE`, and a page of `deltaMode: PAGE`.
 *
 * Roughly Chromium's own `kWheelDelta` (100 px a notch ÷ ~2.5 lines a notch) and a conservative page value.
 * The exact numbers are a judgement, and the judgement is stated rather than hidden: a consumer must see
 * about the same magnitude for one physical notch whether Chromium reported `100` pixels or Firefox reported
 * `3` lines. `PLY-003`'s preset scales the result; nothing in this package does.
 */
export const WHEEL_LINE_PIXELS = 40;
/** See {@link WHEEL_LINE_PIXELS}. */
export const WHEEL_PAGE_PIXELS = 800;

/**
 * One tick's accumulated wheel motion, in CSS pixels, sign preserved.
 *
 * `y` is the axis a mouse wheel turns (`deltaY`); `x` is a horizontal trackpad swipe; `z` is rare and
 * passed through rather than dropped. All three are sums since the last tick boundary.
 *
 * This is deliberately **not** an `InputAction`: `ActionValueMap` has no `zoom` key, and D-737 did not add
 * one — `02_ARCHITECTURE.md:1437` lists the action set as frozen for all of v0, so a wheel-driven zoom can
 * only be a concrete-class accessor that a camera task reads through the `inputAdapter instanceof` narrow.
 * Adding `zoom` to the action set is an Architecture-owned change to the frozen set, and the request is
 * logged in `docs/packets/INP-001.md`, not made here.
 */
export interface WheelDeltaSample {
  readonly x: number;
  readonly y: number;
  readonly z: number;
}

/** A wheel with nothing on it — what `wheelDelta()` reports before any wheel event has been seen. */
export const ZERO_WHEEL: WheelDeltaSample = { x: 0, y: 0, z: 0 };

/** `MouseEvent.button` for the left button — the button the default orbit binding uses (D-730). */
export const LEFT_MOUSE_BUTTON = 0;
/** `MouseEvent.buttons` bit for the left button held down.
 */
export const LEFT_BUTTON_MASK = 1;

/** The modifier flags that make a chord, in canonical order. */
export const DEFAULT_MODIFIER_CODES = ["ControlLeft", "ShiftLeft", "AltLeft", "MetaLeft"] as const;

const asString = (value: unknown, fallback = ""): string => (typeof value === "string" ? value : fallback);

const asNumber = (value: unknown, fallback = 0): number =>
  typeof value === "number" && Number.isFinite(value) ? value : fallback;

const fieldsOf = (source: unknown): Record<string, unknown> =>
  typeof source === "object" && source !== null ? (source as Record<string, unknown>) : {};

/**
 * The physical key an event reports, or `""`.
 *
 * Not an `instanceof KeyboardEvent` check: a stamped plain `Event` has to work, and an event with no `code`
 * is not an error worth throwing over — it binds to nothing and is ignored.
 */
export function readCode(event: unknown): string {
  return asString(fieldsOf(event)["code"]);
}

/** A coordinate, or 0 when the object does not carry one (a stray `Event` with no fields stamped). */
export function readAxis(value: unknown): number {
  return asNumber(value);
}

/**
 * Which modifiers were held, in {@link DEFAULT_MODIFIER_CODES} order, or `null` for an unmodified key.
 *
 * A binding with `modifiers` set matches only this exact set — `Ctrl+Shift+R` must not fire a binding
 * written for `Ctrl+R`. Returning `null` rather than `[]` for the plain case is what lets the adapter ask
 * "is this chord the browser's?" in one comparison.
 */
export function readModifierChord(event: unknown): string[] | null {
  const raw = fieldsOf(event);
  const held: string[] = [];
  if (raw["ctrlKey"] === true) held.push("ControlLeft");
  if (raw["shiftKey"] === true) held.push("ShiftLeft");
  if (raw["altKey"] === true) held.push("AltLeft");
  if (raw["metaKey"] === true) held.push("MetaLeft");
  return held.length === 0 ? null : held;
}

/**
 * Whether a target is something the player is typing into.
 *
 * The three forms are the packet's list exactly — `input`, `textarea`, `contenteditable` — and the check
 * happens before *any* state change and before any `preventDefault`, because the debug overlay is DOM and
 * will be focused. A `<select>` is not on the list; adding one here would invent a rule nobody ratified.
 *
 * `contenteditable="false"` reports `isContentEditable === false` in every engine once an ancestor does not
 * make it editable, so the duck-typed field is sufficient and `getAttribute` is not needed.
 */
export function isTextEntryTarget(target: unknown): boolean {
  const raw = fieldsOf(target);
  const tag = asString(raw["tagName"]).toLowerCase();
  if (tag === "input" || tag === "textarea") return true;
  return raw["isContentEditable"] === true;
}

/**
 * The binding code for a button transition — `"0"`, `"1"`, `"2"` — or `null` for a button this package does
 * not model.
 *
 * The codes are the `MouseEvent.button` **index as a string**, because that is the spelling
 * `./bindings`' `DEFAULT_BINDINGS` declares (`{ kind: "mouseButton", code: "0" }` for the left orbit button)
 * and `mouseButtonSourceKey` indexes. A reader that invented `Mouse0` would look equivalent and bind nothing.
 *
 * `button` names the button that changed; `buttons` is the mask after the change, and is the field a
 * synthetic or engineered event is most likely to carry correctly. Reading `button` first and falling back
 * to a single-bit mask is what keeps both right. A right-click (`button: 2`) is a code a binding may claim
 * later; a side button beyond index 2 reads as unbound rather than guessing.
 */
export function mouseButtonCode(event: unknown): string | null {
  const raw = fieldsOf(event);
  const button = typeof raw["button"] === "number" ? (raw["button"] as number) : null;
  if (button !== null && button >= 0 && button <= 2) return String(button);
  const mask = asNumber(raw["buttons"], -1);
  if (mask === 1) return "0";
  if (mask === 2) return "2";
  if (mask === 4) return "1";
  return null;
}

/**
 * The event's own target, or `undefined` — the field the text-entry guard is judged on.
 *
 * Returned as `unknown` on purpose: {@link isTextEntryTarget} duck-types it, and a target that is a real
 * `HTMLElement` satisfies the same three checks. Nothing here needs `HTMLElement` to be nameable.
 */
export function readTarget(event: unknown): unknown {
  return fieldsOf(event)["target"];
}

/** Whether this `keydown` is the browser repeating a held key rather than a fresh press. */
export function readAutoRepeat(event: unknown): boolean {
  return fieldsOf(event)["repeat"] === true;
}

/**
 * Cancel an event's default, reporting whether anything was cancelled.
 *
 * `preventDefault` is called only when the object actually has it, and only when the event is still
 * cancelable — a listener attached to the wrong phase gets `false` back rather than a console warning, and
 * the adapter uses the return value to decide whether the matching key-up also owes a cancel.
 */
export function preventEventDefault(event: unknown): boolean {
  const raw = fieldsOf(event);
  if (typeof raw["preventDefault"] !== "function") return false;
  // A non-cancelable event accepts the call and ignores it, so asking first is what keeps the return value
  // meaning "it was cancelled" rather than "we tried". The adapter uses `true` to decide that the matching
  // key-up also owes a cancel, and a phantom `true` there would suppress a key-up default for nothing.
  if (raw["cancelable"] === false) return false;
  if (raw["defaultPrevented"] === true) return false;
  (raw["preventDefault"] as () => void)();
  return true;
}

/**
 * The cursor position an event reports, as the anchor for the next unlocked-drag diff.
 *
 * Missing coordinates read as `0`, which is what the DOM itself reports for a synthetic `Event` with no
 * geometry stamped on — so an anchor taken from such an event measures the following move from the origin,
 * which is exactly what the node tests expect when they stamp explicit `clientX/Y` on the moves.
 */
export function readClientPoint(event: unknown): { readonly x: number; readonly y: number } {
  const raw = fieldsOf(event);
  return { x: asNumber(raw["clientX"]), y: asNumber(raw["clientY"]) };
}

/**
 * The lock state a `pointerlockchange` reports, or `null` when the event does not say.
 *
 * The real event carries no flag — you read `document.pointerLockElement` — so a node test has to stamp its
 * own `pointerLockElement` field for the locked path to be exercisable at all. Returning `null` when the
 * field is absent is what lets the adapter fall back to {@link isDocumentPointerLocked} against a real
 * browser, where the event genuinely does not know the answer.
 */
export function readPointerLockState(event: unknown): boolean | null {
  const raw = fieldsOf(event);
  if (!("pointerLockElement" in raw)) return null;
  const element = raw["pointerLockElement"];
  return element !== null && element !== undefined;
}

/**
 * A pointer translation in CSS pixels, or `null` when the event cannot yield one.
 *
 * Two sources, picked by lock state, because they are not interchangeable. Under a pointer lock the cursor
 * is confined and `movementX/Y` is the browser's own per-event translation — canonical, and the only reading
 * that works when the cursor never moves in page coordinates. Unlocked, the drag has to be measured from
 * consecutive `clientX/Y`, because the first `movementX` after a button goes down is measured from wherever
 * the cursor happened to be rather than from where the drag started, and reports a jump across the screen.
 *
 * `last` is the previous anchor, or `null` for the first sample after a button went down or a lock changed —
 * which is why the unlocked branch returns `null` rather than inventing a delta of zero from nothing.
 */
export function pointerTranslation(
  event: unknown,
  locked: boolean,
  last: { readonly x: number; readonly y: number } | null,
): { x: number; y: number } | null {
  const raw = fieldsOf(event);
  if (locked) {
    const x = asNumber(raw["movementX"]);
    const y = asNumber(raw["movementY"]);
    return x === 0 && y === 0 ? null : { x, y };
  }
  const x = asNumber(raw["clientX"]);
  const y = asNumber(raw["clientY"]);
  if (last === null) return null;
  const dx = x - last.x;
  const dy = y - last.y;
  return dx === 0 && dy === 0 ? null : { x: dx, y: dy };
}

/**
 * The wheel as CSS pixels, sign preserved, `deltaMode` resolved.
 *
 * Pixel mode is the only unit in which "raw delta" means anything comparable across browsers, so line and
 * page modes are multiplied out — see {@link WHEEL_LINE_PIXELS} for the numbers and why they are stated
 * rather than hidden. An unknown `deltaMode` is treated as pixels, which is the browser default.
 *
 * Nothing here scales by sensitivity, clamps, or converts to a zoom step. D-730: the adapter reports raw
 * deltas and the camera preset owns what a notch is worth.
 */
export function normalizeWheelDelta(event: unknown): WheelDeltaSample {
  const raw = fieldsOf(event);
  const scale =
    raw["deltaMode"] === WHEEL_MODE_LINE
      ? WHEEL_LINE_PIXELS
      : raw["deltaMode"] === WHEEL_MODE_PAGE
        ? WHEEL_PAGE_PIXELS
        : 1;
  return {
    x: asNumber(raw["deltaX"]) * scale,
    y: asNumber(raw["deltaY"]) * scale,
    z: asNumber(raw["deltaZ"]) * scale,
  };
}

/**
 * Whether the browser currently holds a pointer lock.
 *
 * D-730 lets the mouse orbit either by dragging a bound button or inside a pointer lock; this package must
 * serve both without ever requesting the lock itself (`PLY-003` owns requesting it on the canvas). Headless
 * `node` has no `document`, so the answer there is "no lock" — which is also what the node tests exercise,
 * since headless node cannot grant one. Those tests drive the locked path through
 * {@link makePointerLockEvent}, which carries its own `pointerLockElement` field.
 */
export function isDocumentPointerLocked(): boolean {
  const globals = globalThis as { document?: PointerLockDocumentLike };
  if (typeof globals.document === "undefined") return false;
  const element = globals.document.pointerLockElement;
  return element !== null && element !== undefined;
}

/**
 * The target to listen on when `attach()` was handed none: `window`, then `document`, then nothing.
 *
 * Guarded with `typeof` because this module is imported by node tests — a bare `window` reference would be a
 * `ReferenceError` at import time, and the package would stop being unit-testable. Returning `null` rather
 * than throwing is what lets a headless boot construct the adapter and stay unattached.
 */
export function defaultEventTarget(): EventListenerTarget | null {
  const globals = globalThis as { window?: EventListenerTarget | null; document?: EventListenerTarget | null };
  if (typeof globals.window !== "undefined" && globals.window !== null) return globals.window;
  if (typeof globals.document !== "undefined" && globals.document !== null) return globals.document;
  return null;
}

/**
 * Register a set of listeners and return the specs to remove them with.
 *
 * `addEventListener` lives inside this file and `removeEventListener` lives in {@link unbindEventListeners},
 * which is what keeps "the two always match" true by construction: the specs returned here are the ones
 * handed back there, including their `options` (a removal must repeat the capture flag or it silently does
 * nothing).
 */
export function bindEventListeners(
  target: EventListenerTarget | null,
  listeners: Iterable<EventListenerSpec>,
): EventListenerSpec[] {
  if (target === null) return [];
  const specs: EventListenerSpec[] = [];
  for (const spec of listeners) {
    target.addEventListener(spec.type, spec.fn, spec.options);
    specs.push(spec);
  }
  return specs;
}

/**
 * Remove exactly what a prior {@link bindEventListeners} registered, and report how many came off — the
 * number `detach()` returns, and the number a teardown test asserts so "dispose unsubscribed the input" is a
 * counted fact rather than an assumption.
 */
export function unbindEventListeners(
  target: EventListenerTarget | null,
  specs: Iterable<EventListenerSpec>,
): number {
  if (target === null) return 0;
  let removed = 0;
  for (const { type, fn, options } of specs) {
    target.removeEventListener(type, fn, options);
    removed += 1;
  }
  return removed;
}

// --- test-side helpers ---------------------------------------------------------------------------

/**
 * Stamp fields onto a plain `Event` so the `read*` helpers can see them.
 *
 * `Object.defineProperty` rather than assignment because some `Event` fields are prototype accessors; an own
 * property shadows them without tripping a readonly setter. This is the entire reason the readers are
 * duck-typed: it lets a `node` test drive the adapter with no DOM, and a real `KeyboardEvent` satisfies the
 * same readers unchanged.
 */
export function withEventFields<T extends Event>(event: T, values: Record<string, unknown>): T {
  for (const [key, value] of Object.entries(values)) {
    Object.defineProperty(event, key, { value, enumerable: true, configurable: true, writable: true });
  }
  return event;
}

/** A cancelable `keydown`/`keyup` carrying a physical `code`, optional auto-repeat and modifier flags. */
export function makeKeyEvent(
  type: "keydown" | "keyup",
  code: string,
  init: {
    readonly repeat?: boolean;
    readonly target?: unknown;
    readonly ctrlKey?: boolean;
    readonly shiftKey?: boolean;
    readonly altKey?: boolean;
    readonly metaKey?: boolean;
  } = {},
): Event {
  return withEventFields(new Event(type, { bubbles: true, cancelable: true }), {
    code,
    repeat: init.repeat ?? false,
    ctrlKey: init.ctrlKey ?? false,
    shiftKey: init.shiftKey ?? false,
    altKey: init.altKey ?? false,
    metaKey: init.metaKey ?? false,
    ...(init.target === undefined ? {} : { target: init.target }),
  });
}

/** A `mousedown`/`mouseup` for a button index, `held` deciding whether it joins or leaves the mask. */
export function makeMouseButtonEvent(type: "mousedown" | "mouseup", button = LEFT_MOUSE_BUTTON, held = type === "mousedown"): Event {
  return withEventFields(new Event(type, { bubbles: true, cancelable: true }), {
    button,
    buttons: held ? 1 << button : 0,
  });
}

/** A `mousemove` carrying both coordinate systems, so a test can drive the locked and unlocked paths alike. */
export function makeMoveEvent(init: {
  readonly clientX?: number;
  readonly clientY?: number;
  readonly movementX?: number;
  readonly movementY?: number;
  readonly buttons?: number;
  readonly target?: unknown;
} = {}): Event {
  return withEventFields(new Event("mousemove", { bubbles: true, cancelable: true }), {
    clientX: init.clientX ?? 0,
    clientY: init.clientY ?? 0,
    movementX: init.movementX ?? 0,
    movementY: init.movementY ?? 0,
    buttons: init.buttons ?? 0,
    ...(init.target === undefined ? {} : { target: init.target }),
  });
}

/** A `wheel` in a chosen `deltaMode`, defaulting to pixels. */
export function makeWheelEvent(
  init: { readonly deltaX?: number; readonly deltaY?: number; readonly deltaZ?: number; readonly deltaMode?: number; readonly target?: unknown } = {},
): Event {
  return withEventFields(new Event("wheel", { bubbles: true, cancelable: true }), {
    deltaX: init.deltaX ?? 0,
    deltaY: init.deltaY ?? 0,
    deltaZ: init.deltaZ ?? 0,
    deltaMode: init.deltaMode ?? WHEEL_MODE_PIXEL,
    ...(init.target === undefined ? {} : { target: init.target }),
  });
}

/**
 * A `pointerlockchange` that declares the resulting lock state.
 *
 * The real event carries no flag — you read `document.pointerLockElement` — so {@link
 * isDocumentPointerLocked} would answer "no" in headless node no matter what was dispatched. That is a
 * deliberate seam rather than a cheat: the adapter's lock-dependent branch is what needs covering, and the
 * node answer for the real DOM read is already covered by its own test.
 */
export function makePointerLockEvent(locked: boolean): Event {
  return withEventFields(new Event("pointerlockchange", { bubbles: true }), {
    pointerLockElement: locked ? { tagName: "CANVAS" } : null,
  });
}

/** A focus-loss event — `blur`, or `visibilitychange` for a hidden tab. */
export function makeFocusEvent(type: "blur" | "visibilitychange" = "blur"): Event {
  return new Event(type, { bubbles: type === "visibilitychange" });
}

/** A fake focus target that reads as "the player is typing here". */
export function makeEditableTarget(tagOrKind: "input" | "textarea" | "contenteditable" | "canvas" = "input"): EditableTargetLike {
  if (tagOrKind === "contenteditable") return { tagName: "DIV", isContentEditable: true };
  return { tagName: tagOrKind.toUpperCase(), isContentEditable: false };
}
