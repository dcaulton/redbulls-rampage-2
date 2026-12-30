/**
 * The binding table (`INP-001`, D-737).
 *
 * Two jobs. The first is the canonical-name rule: `DEFAULT_BINDINGS`' keys were `move_forward` / `move_left`
 * / `move_back` / `move_right` in the scaffold — four halves of the one canonical `move` vector — and a
 * `Record<string, ...>` would have let those names keep typing. Here the type is
 * `Partial<Record<InputAction, ...>>`, so a non-action key is a compile error, and these tests pin the set
 * that survived the collapse plus the sources behind each one.
 *
 * The second job is the read side the adapter is built on: sums, cancellation, clamping, the sign convention,
 * and what an unbound action answers. `vectorFor` is where "the player is holding W and D" becomes one
 * length-1 vector, so it is tested as arithmetic rather than trusted.
 */
import { describe, expect, it } from "vitest";
import { ALL_INPUT_ACTIONS, type InputAction } from "@rbr2/shared";
import {
  actionsForCode,
  boundActionCount,
  bindingSourceCount,
  DEFAULT_BINDINGS,
  isSampledAction,
  keySourceKey,
  LEGACY_ACTION_BINDINGS,
  mouseButtonSourceKey,
  resolveBindings,
  SAMPLED_ACTIONS,
  sourceKey,
  unboundActions,
  vectorForAction,
  type InputBindings,
} from "./bindings";

const table = resolveBindings(DEFAULT_BINDINGS);
const down = (codes: readonly string[]) => new Set(codes.map((code) => keySourceKey(code)));

describe("the default table speaks canonical action names", () => {
  it("keys every entry with an InputAction, so the scaffold's move_forward cannot survive", () => {
    for (const key of Object.keys(DEFAULT_BINDINGS)) {
      expect(ALL_INPUT_ACTIONS, `"${key}" is not a canonical action`).toContain(key as InputAction);
    }
    expect(Object.keys(LEGACY_ACTION_BINDINGS)).toContain("move_forward");
    expect(DEFAULT_BINDINGS).not.toHaveProperty("move_forward");
    expect(DEFAULT_BINDINGS).not.toHaveProperty("move_left");
  });

  it("collapses the scaffold's four move halves into one action with eight sources", () => {
    expect(table.boundActions).toEqual([
      "move",
      "look",
      "jump",
      "run",
      "crouch",
      "vault",
      "interact",
      "prank",
      "pause",
      // CORE-003 / D-772: `debug` left the unbound set for `` ` ``, and keeps `ALL_INPUT_ACTIONS`' slot at
      // the end of the list — the order is the canonical one, not the table's declaration order.
      "debug",
    ]);
    expect(table.sourcesFor("move").map((source) => source.code)).toEqual([
      "KeyW",
      "KeyS",
      "KeyA",
      "KeyD",
      "ArrowUp",
      "ArrowDown",
      "ArrowLeft",
      "ArrowRight",
    ]);
    expect(boundActionCount(DEFAULT_BINDINGS)).toBe(10);
    expect(bindingSourceCount(DEFAULT_BINDINGS)).toBe(17);
  });

  it("reports the six actions it binds nothing to instead of inventing a key for them", () => {
    expect(table.unboundActions).toEqual(unboundActions(DEFAULT_BINDINGS));
    // CORE-003 / D-772 took `debug` out of this list: it is the one action that used to sit here and now has
    // `` ` ``. The six left are the ones neither a shipped system nor a player setting reads.
    expect(table.unboundActions).toEqual(["climb", "throw", "aim", "ride", "hop", "skip"]);
    for (const action of table.unboundActions) expect(table.sourcesFor(action)).toEqual([]);
  });

  it("gives the mouse exactly one declaration, as look's orbit source and nothing else", () => {
    // The same mouse must not also be a named boolean action (D-403: the mouse means the camera). `look`'s
    // *value* is pointer translation; this entry is the gate, and it is in the table so "what does the mouse
    // do?" answers from one place.
    expect(table.sourcesFor("look")).toEqual([{ kind: "mouseButton", code: "0" }]);
    expect(table.actionsFor(mouseButtonSourceKey(0))).toEqual(["look"]);
    expect(table.actionsForButton(2)).toEqual([]);
    expect(table.sourceCount).toBe(17);
  });

  it("carries the wheel as a legal source kind that no shipped binding uses", () => {
    // D-737: `ActionValueMap` has no `zoom`, so the wheel has no action and leaves through
    // `KeyboardMouseInput.wheelDelta()`. The kind exists for a later packet; inventing a wheel action here is
    // the mistake this assertion exists to catch.
    const wheel: InputBindings = { debug: [{ kind: "wheelAxis", code: "deltaY" }] };
    expect(resolveBindings(wheel).actionsFor(sourceKey("wheelAxis", "deltaY"))).toEqual(["debug"]);
    for (const source of table.bindings.move ?? []) expect(source.kind).not.toBe("wheelAxis");
  });
});

describe("the resolved index", () => {
  it("answers source -> actions, which is what a keyup uses to know what to re-derive", () => {
    expect(table.actionsFor(sourceKey("key", "KeyW"))).toEqual(["move"]);
    expect(table.actionsForCode("KeyW")).toEqual(["move"]);
    expect(table.actionsForCode("Space")).toEqual(["jump"]);
    expect(table.actionsForCode("Escape")).toEqual(["pause"]);
    // CORE-003 / D-772: the debug key resolves like any other bound code — one code, one action.
    expect(table.actionsForCode("Backquote")).toEqual(["debug"]);
    expect(table.actionsForCode("F13")).toEqual([]);
    expect(table.actionsForCode("")).toEqual([]);
    expect(actionsForCode("KeyE")).toEqual(["interact"]);
  });

  it("uses 07's world axes, where W is -Z and D is +X", () => {
    expect(table.vectorFor("move", down(["KeyW"]))).toEqual({ x: 0, y: 0, z: -1 });
    expect(table.vectorFor("move", down(["KeyS"]))).toEqual({ x: 0, y: 0, z: 1 });
    expect(table.vectorFor("move", down(["KeyD"]))).toEqual({ x: 1, y: 0, z: 0 });
    expect(table.vectorFor("move", down(["KeyA"]))).toEqual({ x: -1, y: 0, z: 0 });
    expect(vectorForAction("move", down(["ArrowUp"]))).toEqual({ x: 0, y: 0, z: -1 });
  });

  it("sums the sources that are down, so opposing keys cancel rather than fight", () => {
    expect(table.vectorFor("move", down(["KeyW", "KeyS"]))).toEqual({ x: 0, y: 0, z: 0 });
    expect(table.vectorFor("move", down(["KeyA", "KeyD"]))).toEqual({ x: 0, y: 0, z: 0 });
    expect(table.vectorFor("move", down(["KeyW", "KeyS", "KeyA", "KeyD"]))).toEqual({ x: 0, y: 0, z: 0 });
    // The arrow keys and the letter keys are the same action's sources, so they cancel across the pair too.
    expect(table.vectorFor("move", down(["KeyW", "ArrowDown"]))).toEqual({ x: 0, y: 0, z: 0 });
    // A source outside the table contributes nothing and does not throw.
    expect(table.vectorFor("move", new Set(["key:KeyQ"]))).toEqual({ x: 0, y: 0, z: 0 });
  });

  it("clamps a diagonal to length 1, so a diagonal cannot out-run a straight line", () => {
    const diagonal = table.vectorFor("move", down(["KeyW", "KeyD"]))!;
    expect(Math.hypot(diagonal.x, diagonal.y, diagonal.z)).toBeCloseTo(1, 10);
    expect(diagonal.x).toBeCloseTo(Math.SQRT1_2, 10);
    expect(diagonal.z).toBeCloseTo(-Math.SQRT1_2, 10);

    // Three keys is where summing (rather than "last key wins") shows: `A` cancels `D` and the result is a
    // clean forward, not a diagonal that drifted because of press order.
    const three = table.vectorFor("move", down(["KeyW", "KeyD", "KeyA"]))!;
    expect(three).toEqual({ x: 0, y: 0, z: -1 });

    const backLeft = table.vectorFor("move", down(["KeyS", "KeyA"]))!;
    expect(Math.hypot(backLeft.x, backLeft.y, backLeft.z)).toBeCloseTo(1, 10);
    expect(backLeft.x).toBeCloseTo(-Math.SQRT1_2, 10);
    expect(backLeft.z).toBeCloseTo(Math.SQRT1_2, 10);
  });

  it("keeps sampled actions out of the vector maths entirely", () => {
    expect(SAMPLED_ACTIONS).toEqual(["look"]);
    expect(isSampledAction("look")).toBe(true);
    expect(isSampledAction("move")).toBe(false);
    // `look` has a source and no axis half, so it has no vector shape: `null`, not a zero vector. The adapter
    // reads that as "the mousedown opened a gate; it did not set a value".
    expect(table.isVectorial("look")).toBe(false);
    expect(table.vectorFor("look", new Set([mouseButtonSourceKey(0)]))).toBeNull();
    expect(table.isVectorial("jump")).toBe(false);
    expect(table.vectorFor("jump", down(["Space"]))).toBeNull();
    expect(table.isVectorial("move")).toBe(true);
  });

  it("treats a missing entry as unbound rather than a malformed table", () => {
    // The reduced rig the packet asks for: bind `move` alone and everything else reports inactive.
    const reduced = resolveBindings({ move: DEFAULT_BINDINGS.move });
    expect(reduced.boundActions).toEqual(["move"]);
    expect(reduced.sourcesFor("jump")).toEqual([]);
    expect(reduced.actionsForCode("Space")).toEqual([]);
    expect(reduced.vectorFor("move", down(["KeyW"]))).toEqual({ x: 0, y: 0, z: -1 });
    expect(resolveBindings().boundActionCount).toBe(table.boundActionCount);
  });

  it("is a pure read: resolving twice from one table gives the same totals", () => {
    const again = resolveBindings(DEFAULT_BINDINGS);
    expect(again.boundActionCount).toBe(table.boundActionCount);
    expect(again.sourceCount).toBe(table.sourceCount);
    expect(again.unboundActions).toEqual(table.unboundActions);
    expect(again.bindings).toBe(DEFAULT_BINDINGS);
    expect(Object.keys(LEGACY_ACTION_BINDINGS)).toHaveLength(9);
  });
});

describe("CR-5-1's gaits are held levels, and one control never fires two actions", () => {
  it("gives run and crouch one key each, digital rather than analogue", () => {
    expect(table.sourcesFor("run")).toEqual([{ kind: "key", code: "ShiftLeft" }]);
    expect(table.sourcesFor("crouch")).toEqual([{ kind: "key", code: "KeyC" }]);
    // Digital is the point, not a detail: a gait is a level a system reads, not a direction it walks in.
    // If either grew an `axis`, `vectorFor` would start answering with a vector and a held `Shift` would
    // push Roger sideways through the `move` sum (`packages/game-core` reads them as held booleans).
    expect(table.isVectorial("run")).toBe(false);
    expect(table.isVectorial("crouch")).toBe(false);
    expect(table.vectorFor("run", down(["ShiftLeft"]))).toBeNull();
    expect(table.vectorFor("crouch", down(["KeyC"]))).toBeNull();
  });

  it("moves vault to KeyV rather than doubling up on ShiftLeft", () => {
    expect(table.sourcesFor("vault")).toEqual([{ kind: "key", code: "KeyV" }]);
    expect(table.actionsForCode("ShiftLeft")).toEqual(["run"]);
    expect(table.actionsForCode("KeyV")).toEqual(["vault"]);
    expect(table.actionsForCode("KeyC")).toEqual(["crouch"]);
    // The migration note stays exactly what the scaffold wrote, which is what makes the move auditable.
    expect(LEGACY_ACTION_BINDINGS.vault).toEqual(["ShiftLeft"]);
  });

  it("adds Backquote for debug, a twelfth code and still one control per action (CORE-003 / D-772)", () => {
    // D-772's audit clause: the debug key is checkable in the same place as CR-5-1's tenth code (`KeyC`) and
    // eleventh (`KeyV`), and the table-wide "no control fires two actions" assertion below is what stops this
    // row doubling up. It is digital because its consumer reads a press edge, not a value — `boot.ts` toggles
    // the panel, no simulation system reads `ActionValueMap.debug`.
    expect(table.sourcesFor("debug")).toEqual([{ kind: "key", code: "Backquote" }]);
    expect(table.actionsForCode("Backquote")).toEqual(["debug"]);
    expect(table.isVectorial("debug")).toBe(false);
    expect(table.vectorFor("debug", down(["Backquote"]))).toBeNull();
    expect(isSampledAction("debug")).toBe(false);
  });

  it("binds no physical control to more than one action", () => {
    // The rule CR-5-1 states for itself — "the shift key is never two actions at once" — asserted over the
    // whole table rather than over `Shift`, because the binding that breaks it is the one not written yet.
    const seen = new Map<string, InputAction>();
    for (const action of ALL_INPUT_ACTIONS) {
      for (const source of table.sourcesFor(action)) {
        const key = sourceKey(source.kind, source.code);
        const previous = seen.get(key);
        expect(previous, `${key} is bound to both "${previous}" and "${action}"`).toBeUndefined();
        seen.set(key, action);
      }
    }
    expect(seen.size).toBe(table.sourceCount);
  });

  it("keeps both new actions out of SAMPLED_ACTIONS, so they stay levels and not pointer reads", () => {
    expect(isSampledAction("run")).toBe(false);
    expect(isSampledAction("crouch")).toBe(false);
    expect(SAMPLED_ACTIONS).toEqual(["look"]);
  });
});
