/**
 * INP-001 integration: `KeyboardMouseInput` and `MockInput` are the same seam.
 *
 * The packet's headline acceptance test: one scripted key/mouse sequence, two drivers. The real adapter
 * hears DOM events; `MockInput` hears its own scripting API; both are then read through the same `IInput`
 * surface at the same tick boundaries and their traces must be identical. If they ever diverge, every
 * game-core test written against `MockInput`'s edge semantics (`packages/testing/src/mock-input.ts`) has
 * silently stopped meaning anything about what ships.
 *
 * Why this file is in `test/` and not in `packages/input/src/`: the comparison needs both `@rbr2/input` and
 * `@rbr2/testing` named in one file. A package's `src` tree may import only `@rbr2/shared`
 * (`eslint.config.js`), and `@rbr2/testing` is importable only from this project
 * (`vitest.integration.config.ts` — "the only place allowed to import @rbr2/testing"). Nowhere else in the
 * repo can both sides exist, so the adapter's own behaviour stays in `packages/input/src/keyboard-mouse.test.ts`
 * and the parity gate lives here. This directory's README already says an assertion that needs two packages
 * belongs here rather than in a package's own suite; this is that rule with a hard edge to it.
 *
 * `look` is excluded from the trace, and only `look`: `MockInput` has no pointer device, so its `look` is a
 * value someone sets rather than a delta that accrues since the last boundary. Comparing the two would
 * compare a vector against an integral. `move` is the other vector and is fully comparable, so it is in
 * there — including the fact that both implementations clamp a two-key diagonal, by two different routes.
 *
 * Environment is `node`, so the "DOM" is a plain `EventTarget` and the events are plain `Event`s with their
 * fields stamped on — the same shape `packages/input`'s own seam produces, read back by the adapter's field
 * readers. No jsdom, no `PointerEvent`, no `HTMLElement`.
 */
import { ALL_INPUT_ACTIONS, type InputAction, type Vector3 } from "@rbr2/shared";
import { createKeyboardMouseInput } from "@rbr2/input";
import { MockInput } from "@rbr2/testing";
import { describe, expect, it } from "vitest";

/**
 * Stamps the fields the adapter's readers look for onto a plain `Event`.
 *
 * Deliberately not imported from `packages/input/src/event-source.ts`: that module is private to the
 * package — `packages/input/src/index.ts` does not re-export it, so naming it from here would be the deep
 * import this project exists to avoid. The adapter reads every field off the object duck-typed
 * (`packages/input/src/event-source.ts`'s readers), which is what makes a stamped `Event` legal here.
 */
function withFields(event: Event, fields: Record<string, unknown>): Event {
  return Object.assign(event, fields);
}

const keyInit = (code: string): Record<string, unknown> => ({
  code,
  repeat: false,
  ctrlKey: false,
  shiftKey: false,
  altKey: false,
  metaKey: false,
});

const keyDown = (target: EventTarget, code: string): void => {
  target.dispatchEvent(withFields(new Event("keydown", { cancelable: true }), keyInit(code)));
};
const keyUp = (target: EventTarget, code: string): void => {
  target.dispatchEvent(withFields(new Event("keyup", { cancelable: true }), keyInit(code)));
};
/** `button` names the button that changed, `buttons` is the mask after the change — both are stamped. */
const mouseButton = (target: EventTarget, type: "mousedown" | "mouseup", button: number): void => {
  target.dispatchEvent(
    withFields(new Event(type, { cancelable: true }), {
      button,
      buttons: type === "mousedown" ? 1 << button : 0,
    }),
  );
};
const mouseMove = (target: EventTarget, clientX: number, clientY: number): void => {
  target.dispatchEvent(withFields(new Event("mousemove", { cancelable: true }), { clientX, clientY }));
};

/**
 * Rounds a vector component for trace comparison.
 *
 * The two implementations reach the same diagonal by different arithmetic routes, and a parity test that
 * failed on the last mantissa bit would be a trap rather than a gate. The axes and their signs are the
 * contract; the float path to `0.7071067811865476` is not.
 */
const r = (n: number): number => Math.round(n * 1e6) / 1e6;

/** One side of the comparison, described in terms a script can use for either implementation. */
interface Driver {
  press(code: string): void;
  release(code: string): void;
  pressButton(button: number): void;
  releaseButton(button: number): void;
  lookBy(delta: Vector3): void;
  held(action: InputAction): boolean;
  pressed(action: InputAction): boolean;
  released(action: InputAction): boolean;
  move(): Vector3;
  /** The tick boundary. `run` replaces this with a step that reads first, so scripts stay declarative. */
  boundary(): void;
}

/** The scripted sequence, driven through whichever driver it is handed, as a list of trace lines. */
function run(driver: Driver): string[] {
  const out: string[] = [];
  let tick = 0;
  // The read happens while this interval's presses are still current and before the retire — the same window
  // a fixed-loop system gets, and the only place an edge is visible at all.
  const step = (): void => {
    for (const action of ALL_INPUT_ACTIONS) {
      if (action === "look") continue;
      const flags = `${driver.held(action) ? "H" : "-"}${driver.pressed(action) ? "P" : "-"}${
        driver.released(action) ? "R" : "-"
      }`;
      out.push(`t${tick} ${action} ${flags}`);
    }
    const v = driver.move();
    out.push(`t${tick} move (${r(v.x)},${r(v.y)},${r(v.z)})`);
    tick += 1;
    driver.boundary();
  };
  const d: Driver = { ...driver, boundary: step };

  d.press("KeyW"); //  t0 forward
  d.boundary();
  d.press("KeyD"); //  t1 diagonal
  d.boundary();
  d.press("Space"); // t2 jump
  d.boundary();
  d.release("Space"); // t3 land
  d.boundary();
  d.release("KeyW"); // t4 strafe only
  d.boundary();
  d.pressButton(0); // t5 orbit gate opens, then the pointer moves
  d.lookBy({ x: 12, y: -4, z: 0 });
  d.boundary();
  d.release("KeyD"); // t6 everything up
  d.releaseButton(0);
  d.boundary();
  d.boundary(); // t7 idle, and one boundary after that so a stale edge cannot hide in the last interval
  return out;
}

/** `move` is one action with four keys behind it, so the scripted side has to sum them like the table does. */
const MOCK_AXES: Record<string, readonly [number, number]> = {
  KeyW: [0, -1],
  KeyS: [0, 1],
  KeyA: [-1, 0],
  KeyD: [1, 0],
};

describe("KeyboardMouseInput against MockInput", () => {
  it("produces identical held/pressed/released traces for the same sequence", () => {
    const target = new EventTarget();
    const input = createKeyboardMouseInput({ target });
    input.attach();
    const mock = new MockInput();
    const down = new Set<string>();
    const sumMove = (): void => {
      let x = 0;
      let z = 0;
      for (const code of down) {
        const axis = MOCK_AXES[code];
        if (axis !== undefined) {
          x += axis[0];
          z += axis[1];
        }
      }
      // `setMoveAxis` clamps exactly as `ResolvedBindings.vectorFor` does, which is itself part of what this
      // test pins: the two clampings may never drift apart.
      mock.setMoveAxis(x, z);
    };
    const mockPress = (code: string, active: boolean): void => {
      if (MOCK_AXES[code] !== undefined) {
        if (active) down.add(code);
        else down.delete(code);
        sumMove();
        return;
      }
      if (code === "Space") {
        mock.setBoolean("jump", active);
        return;
      }
      throw new Error(`the parity driver knows nothing about ${code}`);
    };

    const dom: Driver = {
      press: (code) => keyDown(target, code),
      release: (code) => keyUp(target, code),
      pressButton: (button) => mouseButton(target, "mousedown", button),
      releaseButton: (button) => mouseButton(target, "mouseup", button),
      // The adapter is only ever handed pointer motion. Its anchor is the orbit press at (0,0), so one
      // sample at the delta's own coordinates is exactly that delta.
      lookBy: (delta) => mouseMove(target, delta.x, delta.y),
      held: (action) => input.held(action),
      pressed: (action) => input.pressed(action),
      released: (action) => input.released(action),
      move: () => input.value("move"),
      boundary: () => input.beginTick(),
    };
    const scripted: Driver = {
      press: (code) => mockPress(code, true),
      release: (code) => mockPress(code, false),
      // `MockInput` has no mouse, and the orbit button's only job is gating `look` — which is excluded
      // above, so the honest equivalent of pressing it here is nothing.
      pressButton: () => {},
      releaseButton: () => {},
      lookBy: (delta) => mock.setActive("look", delta),
      held: (action) => mock.held(action),
      pressed: (action) => mock.pressed(action),
      released: (action) => mock.released(action),
      move: () => mock.value("move"),
      boundary: () => mock.beginTick(),
    };

    const adapterTrace = run(dom);
    const mockTrace = run(scripted);
    expect(adapterTrace).toEqual(mockTrace);
    // A guard on the guard: two empty traces would pass the assertion above without comparing behaviour.
    const edges = adapterTrace.filter((line) => /[HP]/.test(line));
    expect(edges.length).toBeGreaterThan(6);
    expect(adapterTrace).toHaveLength(mockTrace.length);
    input.detach();
  });

  it("reports nothing at all for an action that opens and closes inside one interval, on both sides", () => {
    // One previous/current pair per action, so an action that opened and closed between two boundaries never
    // entered the past snapshot and reports no edge. The adapter and the double agree about the blind spot,
    // which is why INP-001 states it rather than fixing it: a 60 Hz DOM event stream only loses a sub-frame
    // tap that a 60 Hz simulation could not have stepped in the first place.
    const target = new EventTarget();
    const input = createKeyboardMouseInput({ target });
    input.attach();
    keyDown(target, "Space");
    keyUp(target, "Space");
    const adapter = [input.held("jump"), input.pressed("jump"), input.released("jump")];

    const mock = new MockInput();
    mock.setBoolean("jump", true);
    mock.setBoolean("jump", false);
    const scripted = [mock.held("jump"), mock.pressed("jump"), mock.released("jump")];

    expect(adapter).toEqual([false, false, false]);
    expect(adapter).toEqual(scripted);
    input.detach();
  });
});
