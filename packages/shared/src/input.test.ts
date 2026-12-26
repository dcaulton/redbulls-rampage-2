/**
 * The action contract (`INP-001` inherited it from the scaffold; Wave 5's **CR-5-1** widened it).
 *
 * `InputAction`, `ALL_INPUT_ACTIONS` and `ActionValueMap` are three spellings of one set, and nothing in
 * TypeScript keeps them in step: the union is a type, the list is a value that the binding resolver
 * (`packages/input/src/bindings.ts`), the adapter, `MockInput` and the boot overlay all iterate, and the
 * map is the shape each name answers with. CR-5-1 grew all three by `run` and `crouch`, which is exactly
 * when a drift became possible — a name in the union but not the list is an action `held()` can never
 * report and an overlay can never count, and a name in the list but not the map is a compile error in
 * whichever adapter tries to publish it.
 *
 * So the lockstep is pinned twice over. At compile time `EVERY_ACTION` is a `Record<InputAction, true>`,
 * which cannot be written unless the enumeration agrees with the union in both directions — that is what
 * `pnpm typecheck` reads here. At runtime the record's keys must match the frozen array's contents, which
 * is the half a compiler never sees because it does not read array literals as types.
 */
import { describe, expect, it } from "vitest";
import { ALL_INPUT_ACTIONS, type ActionValue, type InputAction } from "./index";

// Compile-time assertions, in the ids.test.ts manner: checked by `tsc --noEmit`, not at runtime, which is
// the point — a wrong shape should fail the build rather than a test.
const runLevel: ActionValue<"run"> = true;
const crouchLevel: ActionValue<"crouch"> = true;
// @ts-expect-error a gait is a held level; it is never a wish vector the mover could sum with `move`.
const gaitIsNotVectorial: ActionValue<"run"> = { x: 0, y: 0, z: 0 };
// @ts-expect-error `sprint` is the word CR-5-1 deliberately did *not* add — the action is `run`, and the
// old phrasing in `game-core/src/player/tuning.ts` is a comment, not a contract.
const sprintIsNotAnAction: InputAction = "sprint";

/** The enumeration the compiler checks this against: adding a union member without a row is a type error. */
const EVERY_ACTION: Record<InputAction, true> = {
  move: true,
  look: true,
  jump: true,
  run: true,
  crouch: true,
  climb: true,
  vault: true,
  interact: true,
  prank: true,
  throw: true,
  aim: true,
  ride: true,
  hop: true,
  skip: true,
  pause: true,
  debug: true,
};

describe("the action set is one set, not three", () => {
  it("enumerates every name the union admits", () => {
    expect([...ALL_INPUT_ACTIONS].sort()).toEqual(Object.keys(EVERY_ACTION).sort());
    expect(ALL_INPUT_ACTIONS).toHaveLength(16);
  });

  it("names each action once, because the resolver pushes into a list it assumes is unique", () => {
    expect(new Set(ALL_INPUT_ACTIONS).size).toBe(ALL_INPUT_ACTIONS.length);
  });

  it("is frozen, since four packages iterate it and a splice would be silent", () => {
    expect(Object.isFrozen(ALL_INPUT_ACTIONS)).toBe(true);
  });

  it("places CR-5-1's two gaits with the other locomotion levels", () => {
    // Ordered rather than appended: `ALL_INPUT_ACTIONS` is the order `ResolvedBindings.boundActions` and
    // `unboundActions` report in, and the boot overlay prints action rows in it. A gait belongs beside
    // `jump`, not after `debug`, because that order is a reading of the contract, not a changelog.
    expect([...ALL_INPUT_ACTIONS].slice(0, 6)).toEqual([
      "move",
      "look",
      "jump",
      "run",
      "crouch",
      "climb",
    ]);
  });

  it("types both gaits as levels, which is what makes a run a hold rather than a press", () => {
    const levels: boolean[] = [runLevel, crouchLevel];
    expect(levels).toEqual([true, true]);
    expect(typeof gaitIsNotVectorial).toBe("object");
    expect(sprintIsNotAnAction).toBe("sprint");
  });
});
