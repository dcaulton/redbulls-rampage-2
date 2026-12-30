/**
 * The adapter (`INP-001`).
 *
 * Node, `EventTarget`, plain `Event`s with stamped fields — `vitest.config.ts` runs a `node` environment
 * and the repo has no jsdom, which is the reason `./event-source` exists. Everything here is the adapter's
 * own behaviour. The `MockInput` parity gate is deliberately *not* here: `@rbr2/testing` may only be
 * imported by the integration project (`eslint.config.js`, `vitest.integration.config.ts`), so that
 * comparison lives in `test/input-mock-parity.test.ts` — the one file in the repo that may name both sides.
 */
import { ALL_INPUT_ACTIONS } from "@rbr2/shared";
import { describe, expect, it } from "vitest";
import {
  makeEditableTarget,
  makeFocusEvent,
  makeKeyEvent,
  makeMouseButtonEvent,
  makeMoveEvent,
  makePointerLockEvent,
  makeWheelEvent,
  withEventFields,
  ZERO_WHEEL,
} from "./event-source";
import { createKeyboardMouseInput, type KeyboardMouseInput } from "./keyboard-mouse";

/** A target with an adapter already listening to it, which is every case but the lifecycle ones. */
const rig = (overrides: Parameters<typeof createKeyboardMouseInput>[0] = {}): {
  target: EventTarget;
  input: KeyboardMouseInput;
} => {
  const target = new EventTarget();
  const input = createKeyboardMouseInput({ target, ...overrides });
  input.attach();
  return { target, input };
};

/** How many listeners one `attach()` installs — see `keyboard-mouse.ts`'s `listenerSpecs`. */
const LISTENERS = 9;

/**
 * The factories' own `init` shapes, so a test cannot invent a field the seam does not read.
 *
 * Every factory builds its `Event` with `cancelable: true` (see `./event-source`), which is why `cancelable`
 * is not one of these fields: a test that needed a non-cancelable event would have to build the `Event` itself.
 */
type KeyInit = NonNullable<Parameters<typeof makeKeyEvent>[2]>;
type MoveInit = NonNullable<Parameters<typeof makeMoveEvent>[0]>;
type WheelInit = NonNullable<Parameters<typeof makeWheelEvent>[0]>;

const keyDown = (target: EventTarget, code: string, init: KeyInit = {}): void => {
  target.dispatchEvent(makeKeyEvent("keydown", code, init));
};
const keyUp = (target: EventTarget, code: string, init: KeyInit = {}): void => {
  target.dispatchEvent(makeKeyEvent("keyup", code, init));
};
/**
 * A press that carries where the cursor was.
 *
 * `makeMouseButtonEvent` does not stamp coordinates because the readers do not need them, but the adapter
 * measures an unlocked drag from the press position, and in a browser a `mousedown` always has them. Left at
 * (0,0) the anchor would be a corner of the viewport and the first `mousemove` would report a jump across it.
 */
const mouseDown = (
  target: EventTarget,
  button: number,
  at: { readonly x: number; readonly y: number } = { x: 0, y: 0 },
): void => {
  void target.dispatchEvent(
    withEventFields(makeMouseButtonEvent("mousedown", button), { clientX: at.x, clientY: at.y }),
  );
};
const mouseUp = (target: EventTarget, button: number): void => {
  void target.dispatchEvent(makeMouseButtonEvent("mouseup", button));
};
const moved = (target: EventTarget, init: MoveInit): void => {
  void target.dispatchEvent(makeMoveEvent(init));
};
const wheel = (target: EventTarget, init: WheelInit): void => {
  void target.dispatchEvent(makeWheelEvent(init));
};

describe("action state from the keyboard", () => {
  it("reports nothing before attach(), then reads the keys on the target it was given", () => {
    const target = new EventTarget();
    const input = createKeyboardMouseInput();
    expect(input.isAttached()).toBe(false);
    keyDown(target, "KeyW");
    expect(input.held("move")).toBe(false);

    input.attach(target);
    expect(input.isAttached()).toBe(true);
    keyDown(target, "KeyW");
    expect(input.held("move")).toBe(true);
    expect(input.value("move")).toEqual({ x: 0, y: 0, z: -1 });
    expect(input.stats.boundKeyEvents).toBe(1);
  });

  it("presses once while the key stays down across three ticks, and releases once on the tick it comes up", () => {
    const { target, input } = rig();
    keyDown(target, "Space");
    // The window in which a press is visible is the interval it went down in: `beginTick()` retires this
    // state into the past, which is exactly what `MockInput.beginTick()` does (mock-input.ts:54-60). The
    // fixed loop therefore reads edges and only then calls `beginTick()` — see `apps/web/src/boot.ts`.
    expect(input.pressed("jump")).toBe(true);
    input.beginTick();
    expect(input.pressed("jump")).toBe(false);
    input.beginTick();
    expect(input.held("jump")).toBe(true);
    expect(input.pressed("jump")).toBe(false);
    input.beginTick();
    expect(input.pressed("jump")).toBe(false);

    keyUp(target, "Space");
    expect(input.released("jump")).toBe(true);
    expect(input.held("jump")).toBe(false);
    input.beginTick();
    expect(input.released("jump")).toBe(false);
    input.beginTick();
    expect(input.released("jump")).toBe(false);
  });

  it("yields one press and one release for a press that straddles a tick boundary", () => {
    const { target, input } = rig();
    keyDown(target, "Space");
    expect([input.pressed("jump"), input.released("jump")]).toEqual([true, false]);
    input.beginTick();
    keyUp(target, "Space");
    expect([input.pressed("jump"), input.released("jump")]).toEqual([false, true]);
    input.beginTick();
    expect([input.pressed("jump"), input.released("jump")]).toEqual([false, false]);
  });

  it("sees nothing at all for a key that goes down and up inside one interval", () => {
    // There is one previous/current pair per action, so an action that opened and closed between two
    // boundaries never entered the past snapshot and reports no edge. `MockInput` behaves identically
    // (mock-input.ts:78-84) — that equality is asserted in `test/input-mock-parity.test.ts`, since only the
    // integration project may import `@rbr2/testing` — which is why this is stated rather than fixed: the
    // packet's reference implementation is the contract, and a 60 Hz DOM event stream only loses a sub-frame
    // tap that a 60 Hz simulation could not have stepped in the first place. See the PR's open questions.
    const { target, input } = rig();
    keyDown(target, "Space");
    keyUp(target, "Space");
    expect([input.held("jump"), input.pressed("jump"), input.released("jump")]).toEqual([
      false, false, false,
    ]);
  });

  it("treats the browser's auto-repeat as a key still being down, not as another press", () => {
    const { target, input } = rig();
    keyDown(target, "Space");
    input.beginTick();
    keyDown(target, "Space", { repeat: true });
    expect(input.stats.autoRepeatIgnored).toBe(1);
    expect(input.held("jump")).toBe(true);
    input.beginTick();
    expect(input.pressed("jump")).toBe(false);
    // The repeat still keeps `previous` warm, so the retirement above does not manufacture a release.
    input.beginTick();
    expect(input.released("jump")).toBe(false);
  });

  it("gives the debug key one press per physical press, so auto-repeat cannot spam the toggle", () => {
    // CORE-003 / D-772: one physical press of `` ` `` is one change of `save.settings.showDebugOverlay`. The
    // test above owns the general auto-repeat rule; this is the same claim on the key `apps/web/src/boot.ts`
    // toggles from, because a toggle is the first consumer where a stray edge is visible to the player — the
    // panel would flicker on and off under a held key. Reading the edge *before* `beginTick()` is the loop's
    // order (`boot.ts`'s input system), so a press is visible in the interval it arrived in.
    const { target, input } = rig();
    keyDown(target, "Backquote");
    expect(input.held("debug")).toBe(true);
    expect(input.pressed("debug")).toBe(true);
    expect(input.released("debug")).toBe(false);
    input.beginTick();
    expect(input.pressed("debug")).toBe(false);

    for (const repeat of [1, 2, 3, 4]) {
      keyDown(target, "Backquote", { repeat: true });
      expect(input.held("debug"), `auto-repeat ${String(repeat)} is still a held key`).toBe(true);
      expect(input.pressed("debug"), `auto-repeat ${String(repeat)} is not another press`).toBe(false);
      input.beginTick();
    }
    expect(input.stats.autoRepeatIgnored).toBe(4);

    // The second toggle needs the key to have come up *and* the pair to have crossed a tick boundary: `pressed` is
    // `current && !previous`, and `previous` only moves at `beginTick()`, so a release and re-press inside one
    // interval is the sub-frame tap the test above already says reports no edge.
    keyUp(target, "Backquote");
    expect(input.released("debug")).toBe(true);
    expect(input.held("debug")).toBe(false);
    input.beginTick();
    keyDown(target, "Backquote");
    expect(input.pressed("debug"), "a fresh press after a keyup is a press").toBe(true);
  });

  it("cancels the default of a bound key, and of its release, and never of an unbound key", () => {
    const { target, input } = rig();
    const space = makeKeyEvent("keydown", "Space", {});
    target.dispatchEvent(space);
    expect(space.defaultPrevented).toBe(true);
    const spaceUp = makeKeyEvent("keyup", "Space", {});
    target.dispatchEvent(spaceUp);
    // The release owes the same cancel: `Space` scrolls a page on key-up in some engines, and a jump that
    // swallowed the press must not leave the scroll behind.
    expect(spaceUp.defaultPrevented).toBe(true);

    const unbound = makeKeyEvent("keydown", "KeyQ", {});
    target.dispatchEvent(unbound);
    expect(unbound.defaultPrevented).toBe(false);
    const unboundUp = makeKeyEvent("keyup", "KeyQ", {});
    target.dispatchEvent(unboundUp);
    expect(unboundUp.defaultPrevented).toBe(false);

    // CORE-003 / D-772: `` ` `` is a bound key now, so it owes the same cancel — in Chrome it opens the
    // quick-find bar, so a panel toggle that left the default in place would also move the page's caret.
    const backquote = makeKeyEvent("keydown", "Backquote", {});
    target.dispatchEvent(backquote);
    expect(backquote.defaultPrevented).toBe(true);
    expect(input.held("debug")).toBe(true);
    expect(input.stats.preventDefaults).toBe(3);
  });

  it("keeps a system modifier chord working, and does not let the bare key press through with it", () => {
    const { target, input } = rig();
    // `E` is bound to `interact`, and `Cmd+E` is the browser closing a tab. Cancelling it would make the
    // game the kind of page people close, so the whole event is passed through untouched.
    const cmdE = makeKeyEvent("keydown", "KeyE", {metaKey: true });
    target.dispatchEvent(cmdE);
    expect(cmdE.defaultPrevented).toBe(false);
    expect(input.held("interact")).toBe(false);
    expect(input.pressed("interact")).toBe(false);

    const devtools = makeKeyEvent("keydown", "KeyI", {ctrlKey: true, shiftKey: true });
    target.dispatchEvent(devtools);
    expect(devtools.defaultPrevented).toBe(false);
    expect(input.stats.chordPassThroughs).toBe(1);
    // `KeyI` is unbound, so whichever guard caught it first is the one that counts it — that
    // distinction is the point of the overlay row, not bookkeeping.
    expect(input.stats.unboundKeyEvents).toBe(1);
  });

  it("ignores a keystroke aimed at something the player is typing into", () => {
    const { target, input } = rig();
    // The debug overlay is DOM, and a chat box is coming in 3B; a bound key that moves the world while the
    // caret is blinking in a text field is the bug this guard exists for.
    for (const kind of ["input", "textarea", "contenteditable"] as const) {
      const event = makeKeyEvent("keydown", "KeyW", {target: makeEditableTarget(kind) });
      target.dispatchEvent(event);
      expect(event.defaultPrevented).toBe(false);
    }
    expect(input.held("move")).toBe(false);
    expect(input.stats.textEntryIgnores).toBe(3);
    expect(input.stats.boundKeyEvents).toBe(0);
  });

  it("sums opposing keys to a stop and clamps a diagonal, through the real listeners", () => {
    const { target, input } = rig();
    keyDown(target, "KeyW");
    keyDown(target, "KeyD");
    // Compared as in `./bindings.test.ts`: the clamp divides by a hypotenuse, and the last bit of a float is
    // not a shared convention worth failing a keyboard test over.
    const diagonal = input.value("move");
    expect(Math.hypot(diagonal.x, diagonal.y, diagonal.z)).toBeCloseTo(1, 10);
    expect(diagonal.x).toBeCloseTo(Math.SQRT1_2, 10);
    expect(diagonal.z).toBeCloseTo(-Math.SQRT1_2, 10);
    keyUp(target, "KeyW");
    expect(input.value("move")).toEqual({ x: 1, y: 0, z: 0 });
    keyDown(target, "KeyA");
    expect(input.held("move")).toBe(false);
    expect(input.value("move")).toEqual({ x: 0, y: 0, z: 0 });
    // Arrow keys are aliases of the same action, so they take part in the same sum rather than being a
    // second vocabulary a consumer would have to know about.
    keyDown(target, "ArrowRight");
    expect(input.value("move")).toEqual({ x: 1, y: 0, z: 0 });
  });

  it("reports the six unbound actions as inactive rather than undefined", () => {
    const { target, input } = rig();
    // `KeyQ` rather than the scaffold-era `KeyC`: CR-5-1 bound `KeyC` to `crouch`, so it is no longer
    // evidence of anything. These four are the codes this build genuinely has no action for.
    for (const code of ["KeyG", "KeyH", "Digit1", "KeyQ"]) {
      keyDown(target, code);
    }
    for (const action of ["climb", "throw", "aim", "ride", "hop", "skip"] as const) {
      expect(input.held(action)).toBe(false);
      expect(input.pressed(action)).toBe(false);
    }
    // CORE-003 / D-772 took `debug` out of this list — it answers `` ` `` now, so an unbound key must not make
    // it read inactive either. Its own held/press behaviour is the two tests that name it.
    expect(input.held("debug")).toBe(false);
    expect(input.value("aim")).toBe(false);
    expect(input.value("move")).toEqual({ x: 0, y: 0, z: 0 });
    expect(input.stats.unboundKeyEvents).toBe(4);
  });
});

describe("the two gaits CR-5-1 added reach the adapter as held levels", () => {
  it("reports ShiftLeft as run and KeyC as crouch, each released on its own keyup", () => {
    const { target, input } = rig();
    keyDown(target, "ShiftLeft");
    expect(input.held("run")).toBe(true);
    // A gait is a level, not a wish: holding Shift must not make Roger want to walk anywhere.
    expect(input.held("move")).toBe(false);
    expect(input.value("move")).toEqual({ x: 0, y: 0, z: 0 });
    input.beginTick();
    keyUp(target, "ShiftLeft");
    expect(input.held("run")).toBe(false);
    expect(input.released("run")).toBe(true);

    keyDown(target, "KeyC");
    expect(input.held("crouch")).toBe(true);
    expect(input.held("run")).toBe(false);
  });

  it("leaves Shift out of the system-chord guard, so Shift+W is a run and a walk", () => {
    // The reason `SYSTEM_MODIFIERS` excludes `Shift` (see its comment): with `run` on the shift key, a
    // suppressed chord would mean the player cannot run forwards at all.
    const { target, input } = rig();
    keyDown(target, "ShiftLeft");
    keyDown(target, "KeyW", { shiftKey: true });
    expect(input.held("run")).toBe(true);
    expect(input.value("move")).toEqual({ x: 0, y: 0, z: -1 });
    expect(input.stats.chordPassThroughs).toBe(0);
  });

  it("answers KeyV for vault, which is what keeps Shift the property of one action", () => {
    const { target, input } = rig();
    keyDown(target, "KeyV");
    expect(input.held("vault")).toBe(true);
    expect(input.held("run")).toBe(false);
  });
});

describe("the mouse is a camera control, gated by the binding table", () => {
  it("opens the look gate on the bound orbit button and reports pointer motion, not the button", () => {
    const { target, input } = rig();
    mouseDown(target, 0, { x: 40, y: 30 });
    // The press opens the gate; it is not itself a look value. `look`'s number is pointer motion (D-737), and
    // a button state leaking into it would make the mouse mean something other than the camera (D-402/D-403).
    expect(input.held("look")).toBe(false);
    expect(input.stats.activeSources).toBe(1);
    moved(target, { clientX: 40, clientY: 30 });
    // The press position is the anchor, so the cursor back where the drag began is still no motion at all.
    expect(input.value("look")).toEqual({ x: 0, y: 0, z: 0 });
    moved(target, { clientX: 46, clientY: 27 });
    expect(input.held("look")).toBe(true);
    // `+X` right, `+Y` down (D-737): dragging right is positive, dragging up is negative.
    expect(input.value("look")).toEqual({ x: 6, y: -3, z: 0 });
  });

  it("accumulates motion for the tick, and the next beginTick leaves it empty rather than doubled", () => {
    const { target, input } = rig();
    mouseDown(target, 0);
    moved(target, { clientX: 0, clientY: 0 });
    moved(target, { clientX: 4, clientY: 2 });
    moved(target, { clientX: 9, clientY: 2 });
    expect(input.value("look")).toEqual({ x: 9, y: 2, z: 0 });
    input.beginTick();
    // A per-tick delta, not a running total: the camera integrates what it is handed, so a running total
    // would read as accelerating while the mouse sat still.
    expect(input.value("look")).toEqual({ x: 0, y: 0, z: 0 });
    expect(input.held("look")).toBe(false);
    expect(input.released("look")).toBe(true);
    input.beginTick();
    expect(input.released("look")).toBe(false);
  });

  it("takes movementX/Y under a pointer lock, with the lock alone opening the gate", () => {
    const { target, input } = rig();
    target.dispatchEvent(makePointerLockEvent(true));
    expect(input.stats.pointerLocked).toBe(true);
    // No orbit button is down: `PLY-003` requests the lock on the canvas, and a locked pointer means the page
    // has already given up the cursor, so its motion is the camera's.
    moved(target, { movementX: -12, movementY: 5, clientX: 500, clientY: 500 });
    expect(input.value("look")).toEqual({ x: -12, y: 5, z: 0 });

    target.dispatchEvent(makePointerLockEvent(false));
    expect(input.stats.pointerLocked).toBe(false);
    expect(input.stats.pointerLockChanges).toBe(2);
    // Gate shut again, and the two coordinate systems never mix: the anchor was discarded at the lock
    // boundary, and the sample after the unlock is refused outright rather than measured against the last
    // locked position — which would have read as the cursor crossing the whole viewport in one tick.
    moved(target, { movementX: 99, movementY: 0, clientX: 10, clientY: 10 });
    expect(input.value("look")).toEqual({ x: -12, y: 5, z: 0 });
    // `held` stays true until the next boundary, and that is the honest reading: `look` is the motion accrued
    // since the last `beginTick()`, not a live contact sensor, and the motion that opened the gate happened.
    expect(input.held("look")).toBe(true);
    input.beginTick();
    expect(input.held("look")).toBe(false);
    expect(input.released("look")).toBe(true);
  });

  it("leaves an unbound mouse button to the page", () => {
    const { target, input } = rig();
    mouseDown(target, 2);
    mouseDown(target, 1);
    expect(input.stats.activeSources).toBe(0);
    moved(target, { clientX: 0, clientY: 0 });
    moved(target, { clientX: 80, clientY: 80 });
    expect(input.held("look")).toBe(false);
    expect(input.value("look")).toEqual({ x: 0, y: 0, z: 0 });
  });

  it("closes the look gate when the orbit button comes up, and gives the cursor back to the page", () => {
    const { target, input } = rig();
    mouseDown(target, 0, { x: 10, y: 10 });
    moved(target, { clientX: 14, clientY: 10 });
    expect(input.value("look")).toEqual({ x: 4, y: 0, z: 0 });
    input.beginTick(); // one tick's worth of look, spent
    expect(input.held("look")).toBe(false);
    // That boundary's release belongs to the motion running out, not to the button: `look` is accrued motion,
    // not contact (D-737).
    expect(input.released("look")).toBe(true);

    mouseUp(target, 0);
    expect(input.stats.activeSources).toBe(0);
    moved(target, { clientX: 90, clientY: 60 });
    // The gate is shut, so the cursor's motion belongs to the page again: nothing accrues. And the release of
    // the button is not an action edge of its own — no binding names a mouse button as an action (D-402/D-403).
    expect(input.value("look")).toEqual({ x: 0, y: 0, z: 0 });
    expect(input.held("look")).toBe(false);
    expect(input.pressed("look")).toBe(false);
    input.beginTick();
    expect(input.released("look")).toBe(false);
  });
});

describe("the wheel leaves through its own accessor and nowhere else", () => {
  it("accumulates within a tick, normalises line mode, and resets at the boundary", () => {
    const { target, input } = rig();
    expect(input.wheelDelta()).toEqual(ZERO_WHEEL);
    wheel(target, { deltaY: 100 });
    wheel(target, { deltaY: -40 });
    expect(input.wheelDelta()).toEqual({ x: 0, y: 60, z: 0 });
    input.beginTick();
    expect(input.wheelDelta()).toEqual(ZERO_WHEEL);
    // Firefox reports a notch as three lines; the accessor must hand the camera a comparable number.
    wheel(target, { deltaY: 3, deltaMode: 1 });
    expect(input.wheelDelta()).toEqual({ x: 0, y: 120, z: 0 });
    expect(input.stats.wheelEvents).toBe(3);
  });

  it("is not an action, and cancels the scroll the page would otherwise take", () => {
    const { target, input } = rig();
    const event = makeWheelEvent({ deltaY: 120 });
    target.dispatchEvent(event);
    expect(event.defaultPrevented).toBe(true);
    // D-737's whole point: no `zoom` joins the action set, so `MockInput` and every game-core double are
    // untouched, and the only way out is the concrete-class accessor `PLY-003`'s camera handler reads.
    for (const action of ALL_INPUT_ACTIONS) {
      expect(input.held(action)).toBe(false);
    }
  });

  it("keeps the page scrollable for a host that asked for it, and still reports the delta", () => {
    const { target, input } = rig({ preventWheelScroll: false });
    const event = makeWheelEvent({ deltaY: 120 });
    target.dispatchEvent(event);
    expect(event.defaultPrevented).toBe(false);
    expect(input.wheelDelta().y).toBe(120);
  });

  it("leaves a wheel over a text field to that field", () => {
    const { target, input } = rig();
    const event = makeWheelEvent({
      deltaY: 120,
      target: makeEditableTarget("textarea"),
    });
    target.dispatchEvent(event);
    expect(event.defaultPrevented).toBe(false);
    expect(input.wheelDelta()).toEqual(ZERO_WHEEL);
  });
});

describe("focus loss and lifecycle", () => {
  it("releases everything held when the window blurs, and publishes it as a release", () => {
    const { target, input } = rig();
    keyDown(target, "KeyW");
    keyDown(target, "Space");
    expect(input.stats.activeSources).toBe(2);
    input.beginTick();
    target.dispatchEvent(makeFocusEvent("blur"));
    expect(input.stats.activeSources).toBe(0);
    expect(input.stats.focusLosses).toBe(1);
    // Released, not silently zeroed: `previous` still carries the hold, so a consumer sees the key come up
    // rather than a character that stopped for no reason.
    expect(input.held("move")).toBe(false);
    expect(input.released("move")).toBe(true);
    expect(input.released("jump")).toBe(true);
    // The keys are down on the keyboard and up as far as the adapter is concerned. One interval cannot hold a
    // press, a release and a second press — `previous` still carries the hold until the boundary retires it —
    // so the fresh press is read after that boundary, which is the only honest reading after a focus loss.
    input.beginTick();
    keyDown(target, "KeyW");
    expect(input.pressed("move")).toBe(true);
  });

  it("treats a hidden tab the same way, in both directions", () => {
    const { target, input } = rig();
    keyDown(target, "KeyD");
    input.beginTick();
    target.dispatchEvent(makeFocusEvent("visibilitychange"));
    expect(input.held("move")).toBe(false);
    // Coming back visible hears another of these; releasing an empty set is a no-op, not a second release.
    target.dispatchEvent(makeFocusEvent("visibilitychange"));
    expect(input.stats.focusLosses).toBe(2);
    expect(input.released("move")).toBe(true);
  });

  it("attaches once, ignores a repeat attach, moves to a new target, and detaches for good", () => {
    const input = createKeyboardMouseInput();
    const first = new EventTarget();
    const second = new EventTarget();
    expect(input.stats.listeners).toBe(0);

    input.attach(first);
    expect(input.stats.listeners).toBe(LISTENERS);
    input.attach(first);
    // One listener set per target: a double attach would mean one keystroke and two jumps.
    expect(input.stats.listeners).toBe(LISTENERS);
    keyDown(first, "KeyW");
    expect(input.held("move")).toBe(true);

    input.attach(second);
    expect(input.isAttached()).toBe(true);
    // What was held across the move is released rather than trusted — a key that came up while nobody was
    // listening is not allowed to come back down on the new target.
    expect(input.held("move")).toBe(false);
    keyDown(first, "KeyW");
    expect(input.held("move")).toBe(false);
    keyDown(second, "KeyW");
    expect(input.held("move")).toBe(true);

    input.detach();
    expect(input.isAttached()).toBe(false);
    expect(input.stats.listeners).toBe(0);
    expect(input.held("move")).toBe(false);
    input.detach();
    keyDown(second, "KeyD");
    expect(input.held("move")).toBe(false);
    expect(input.stats.activeSources).toBe(0);
  });

  it("is inert, not broken, when a headless host gives it nowhere to attach", () => {
    const input = createKeyboardMouseInput();
    // `defaultEventTarget()` finds no `window`/`document` in `node`, and construction/disposal still work —
    // which is what lets a boot test build a real adapter without a browser.
    input.attach();
    expect(input.isAttached()).toBe(false);
    expect(input.stats.listeners).toBe(0);
    input.detach();
    input.beginTick();
    expect(input.stats.ticks).toBe(1);
    expect(input.value("move")).toEqual({ x: 0, y: 0, z: 0 });
  });

  it("counts one tick per beginTick, which is what boot asserts", () => {
    const { input } = rig();
    for (let i = 0; i < 5; i += 1) input.beginTick();
    expect(input.stats.ticks).toBe(5);
  });
});

