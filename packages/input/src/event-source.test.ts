/**
 * The browser seam (`INP-001`).
 *
 * These run in the `node` vitest project (`vitest.config.ts:17`) with plain `Event`s that have their fields
 * stamped on. That is not a shortcut around a DOM test — it is the property under test: the readers duck-type,
 * so the adapter is exercisable without a browser, and a real `KeyboardEvent`/`WheelEvent` satisfies the same
 * readers. The `KeyboardEvent` cases below use the real class where `node` provides one, to prove the readers
 * are not reading only their own factories.
 */
import { describe, expect, it } from "vitest";
import {
  bindEventListeners,
  defaultEventTarget,
  isDocumentPointerLocked,
  isTextEntryTarget,
  LEFT_MOUSE_BUTTON,
  makeEditableTarget,
  makeKeyEvent,
  makeMoveEvent,
  makePointerLockEvent,
  makeWheelEvent,
  mouseButtonCode,
  normalizeWheelDelta,
  pointerTranslation,
  preventEventDefault,
  readAutoRepeat,
  readAxis,
  readClientPoint,
  readCode,
  readModifierChord,
  readPointerLockState,
  readTarget,
  unbindEventListeners,
  WHEEL_LINE_PIXELS,
  WHEEL_MODE_LINE,
  WHEEL_MODE_PAGE,
  WHEEL_PAGE_PIXELS,
  withEventFields,
  ZERO_WHEEL,
  type EventListenerSpec,
} from "./event-source";

describe("field readers", () => {
  it("reads the physical code, and reads nothing from an event that has none", () => {
    expect(readCode(makeKeyEvent("keydown", "KeyW"))).toBe("KeyW");
    expect(readCode(new Event("keydown"))).toBe("");
    expect(readCode(null)).toBe("");
    expect(readCode("KeyW")).toBe("");
    // A real `KeyboardEvent` — `node` ships one — needs no stamping: the reader is not reading its own factory.
    if (typeof KeyboardEvent !== "undefined") {
      expect(readCode(new KeyboardEvent("keydown", { code: "Space" }))).toBe("Space");
    }
  });

  it("coerces a missing coordinate to zero rather than NaN", () => {
    expect(readAxis(12.5)).toBe(12.5);
    expect(readAxis(undefined)).toBe(0);
    expect(readAxis("40")).toBe(0);
    expect(readAxis(Number.NaN)).toBe(0);
    expect(readClientPoint(makeMoveEvent({ clientX: 30, clientY: -4 }))).toEqual({ x: 30, y: -4 });
    expect(readClientPoint(new Event("mousemove"))).toEqual({ x: 0, y: 0 });
  });

  it("spells a modifier chord in one canonical order, and nothing as null", () => {
    expect(readModifierChord(makeKeyEvent("keydown", "KeyE"))).toBeNull();
    expect(readModifierChord(makeKeyEvent("keydown", "KeyE", { shiftKey: true }))).toEqual(["ShiftLeft"]);
    expect(readModifierChord(makeKeyEvent("keydown", "KeyE", { metaKey: true, ctrlKey: true }))).toEqual([
      "ControlLeft",
      "MetaLeft",
    ]);
  });

  it("separates a fresh press from the browser repeating a held key", () => {
    expect(readAutoRepeat(makeKeyEvent("keydown", "KeyW"))).toBe(false);
    expect(readAutoRepeat(makeKeyEvent("keydown", "KeyW", { repeat: true }))).toBe(true);
    // `repeat` is a getter on the real class, so a stamped plain Event is what a test has to use.
    expect(readAutoRepeat(new Event("keydown"))).toBe(false);
  });

  it("hands back the target the guard is judged on", () => {
    const target = makeEditableTarget("textarea");
    expect(readTarget(makeKeyEvent("keydown", "KeyW", { target }))).toBe(target);
    expect(readTarget(new Event("keydown"))).toBeNull();
    expect(readTarget(null)).toBeUndefined();
  });

  it("names the mouse button by the index the binding table uses", () => {
    // `"0"`, not `"Mouse0"`: `{ kind: "mouseButton", code: "0" }` is what `./bindings` declares, and a reader
    // that invented a prettier spelling would bind nothing and stay silent about it.
    expect(mouseButtonCode(withEventFields(new Event("mousedown"), { button: LEFT_MOUSE_BUTTON }))).toBe("0");
    expect(mouseButtonCode(withEventFields(new Event("mousedown"), { button: 2 }))).toBe("2");
    // A button the event does not name falls back to the single-bit mask, which is the field a synthetic
    // event most often carries.
    expect(mouseButtonCode(withEventFields(new Event("mouseup"), { buttons: 4 }))).toBe("1");
    expect(mouseButtonCode(withEventFields(new Event("mousedown"), { button: 4, buttons: 16 }))).toBeNull();
    expect(mouseButtonCode(new Event("mousemove"))).toBeNull();
  });
});

describe("the text-entry guard's target test", () => {
  it("recognises the three ways a target can be something the player is typing into", () => {
    for (const kind of ["input", "textarea", "contenteditable"] as const) {
      expect(isTextEntryTarget(makeEditableTarget(kind))).toBe(true);
    }
    expect(isTextEntryTarget(makeEditableTarget("canvas"))).toBe(false);
  });

  it("says no for an event that reached the window with no target at all", () => {
    expect(isTextEntryTarget(new Event("keydown").target)).toBe(false);
    expect(isTextEntryTarget(undefined)).toBe(false);
    expect(isTextEntryTarget({ tagName: "DIV" })).toBe(false);
    // `contenteditable="false"` reports the resolved flag, which is the only reason `getAttribute` is not
    // needed here — the duck-typed field is the engine's own answer.
    expect(isTextEntryTarget({ tagName: "DIV", isContentEditable: false })).toBe(false);
  });
});

describe("the wheel's unit", () => {
  it("passes pixel mode through with the sign intact", () => {
    expect(normalizeWheelDelta(makeWheelEvent({ deltaY: 100 }))).toEqual({ x: 0, y: 100, z: 0 });
    expect(normalizeWheelDelta(makeWheelEvent({ deltaY: -120, deltaX: 7 }))).toEqual({ x: 7, y: -120, z: 0 });
    expect(normalizeWheelDelta(makeWheelEvent())).toEqual(ZERO_WHEEL);
  });

  it("multiplies out line and page modes so one notch is a comparable magnitude in every engine", () => {
    // Chromium reports a notch as ~100 pixels, Firefox as ~3 lines. A consumer must see roughly the same
    // number from either, which is what lets PLY-003's preset be one value instead of a per-browser branch.
    expect(normalizeWheelDelta(makeWheelEvent({ deltaY: 3, deltaMode: WHEEL_MODE_LINE }))).toEqual({
      x: 0,
      y: 3 * WHEEL_LINE_PIXELS,
      z: 0,
    });
    expect(normalizeWheelDelta(makeWheelEvent({ deltaY: -1, deltaMode: WHEEL_MODE_PAGE }))).toEqual({
      x: 0,
      y: -WHEEL_PAGE_PIXELS,
      z: 0,
    });
    // An unknown mode is the browser default (pixels), not a guess at a scale.
    expect(normalizeWheelDelta(makeWheelEvent({ deltaY: 5, deltaMode: 7 })).y).toBe(5);
    // A horizontal trackpad swipe keeps its own axis instead of being folded into the wheel.
    expect(normalizeWheelDelta(makeWheelEvent({ deltaX: -30, deltaMode: WHEEL_MODE_LINE })).x).toBe(
      -30 * WHEEL_LINE_PIXELS,
    );
  });
});

describe("pointer translation", () => {
  it("reads movementX/Y under a pointer lock", () => {
    expect(pointerTranslation(makeMoveEvent({ movementX: 12, movementY: -3 }), true, null)).toEqual({
      x: 12,
      y: -3,
    });
    // No motion is no translation, so the accumulator is not written with a zero that reads as engagement.
    expect(pointerTranslation(makeMoveEvent({ movementX: 0, movementY: 0 }), true, null)).toBeNull();
  });

  it("diffs clientX/Y when unlocked, and refuses to invent the first sample", () => {
    expect(pointerTranslation(makeMoveEvent({ clientX: 40, clientY: 40 }), false, { x: 25, y: 30 })).toEqual({
      x: 15,
      y: 10,
    });
    // Without an anchor there is nothing to measure from: reporting the raw coordinate would be a jump across
    // the screen, and reporting zero would hide the fact that the anchor has not been established yet.
    expect(pointerTranslation(makeMoveEvent({ clientX: 40, clientY: 40 }), false, null)).toBeNull();
    expect(pointerTranslation(makeMoveEvent({ clientX: 25, clientY: 30 }), false, { x: 25, y: 30 })).toBeNull();
  });
});

describe("pointer lock and default cancellation", () => {
  it("asks the document, and answers no when there is no document", () => {
    expect(isDocumentPointerLocked()).toBe(false);
    // The real event carries no flag, so a synthetic one declares the state; absent the field, `null` means
    // "this event cannot answer" and the adapter falls back to the document read above.
    expect(readPointerLockState(makePointerLockEvent(true))).toBe(true);
    expect(readPointerLockState(makePointerLockEvent(false))).toBe(false);
    expect(readPointerLockState(new Event("pointerlockchange"))).toBeNull();
  });

  it("cancels a cancelable event once, and never claims a cancel it could not make", () => {
    const event = new Event("keydown", { cancelable: true });
    expect(preventEventDefault(event)).toBe(true);
    expect(event.defaultPrevented).toBe(true);
    expect(preventEventDefault(event)).toBe(false);

    const uncancelable = new Event("keydown", { cancelable: false });
    expect(preventEventDefault(uncancelable)).toBe(false);
    expect(uncancelable.defaultPrevented).toBe(false);

    expect(preventEventDefault({})).toBe(false);
    expect(preventEventDefault(null)).toBe(false);
  });
});

describe("listener registration", () => {
  it("registers a spec set on a bare EventTarget and removes exactly what it added", () => {
    const target = new EventTarget();
    const seen: string[] = [];
    const specs: EventListenerSpec[] = [
      { type: "keydown", fn: () => seen.push("keydown") },
      // `{ passive: false }` must survive to `removeEventListener` too: a removal that drops the capture flag
      // silently removes nothing, and the listener outlives `detach()`.
      { type: "wheel", fn: () => seen.push("wheel"), options: { passive: false } },
    ];
    expect(bindEventListeners(target, specs)).toHaveLength(2);
    target.dispatchEvent(new Event("keydown"));
    target.dispatchEvent(new Event("wheel"));
    expect(seen).toEqual(["keydown", "wheel"]);

    expect(unbindEventListeners(target, specs)).toBe(2);
    target.dispatchEvent(new Event("keydown"));
    expect(seen).toEqual(["keydown", "wheel"]);
    expect(unbindEventListeners(null, specs)).toBe(0);
    expect(bindEventListeners(null, specs)).toEqual([]);
  });

  it("finds no default target in a headless process, and reports it as nothing rather than a throw", () => {
    // A module-scope `window` would have made this package unimportable in `node`; a `null` here is what lets
    // `attach()` be a polite no-op instead of a crash at boot.
    expect(defaultEventTarget()).toBeNull();
  });
});
