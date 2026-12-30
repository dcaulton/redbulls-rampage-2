/**
 * The binding table (`INP-001`, D-737).
 *
 * `DEFAULT_BINDINGS`' keys were never `InputAction` names: `move_forward` / `move_left` / `move_back` /
 * `move_right` are four halves of the one canonical `move` vector (`packages/shared/src/input.ts:50-65`).
 * D-737 puts that collapse here, in this package, so the vocabulary only exists once — the adapter emits
 * actions, `PLY-004` consumes actions, and nobody between the two has to know what `KeyW` is.
 *
 * So a binding here is **action → physical sources**, where a source names one control (`KeyboardEvent.code`,
 * a `MouseEvent.button` index, or a wheel axis) and, for the analogue half, which end of the vector it
 * pushes (`axis` + `sign`). Four rules, all of them the packet's:
 *
 *   - **Nothing is invented.** Every code in {@link DEFAULT_BINDINGS} is one of the twelve this package has
 *     ever named: the scaffold's nine, plus `KeyC` and `KeyV`, which **CR-5-1** added, one each, for
 *     `crouch` and `vault`, plus `` ` `` (`KeyboardEvent.code` `"Backquote"`), which **CORE-003** / **D-772**
 *     added for `debug` — the twelfth code, and the first one since the scaffold that a packet outside this
 *     workstream asked for. {@link LEGACY_ACTION_BINDINGS} below still keeps the original nine verbatim,
 *     which is what makes that growth auditable rather than a quiet edit — the legacy row's
 *     `vault: ["ShiftLeft"]` is precisely the binding CR-5-1 moved.
 *   - **`climb`, `throw`, `aim`, `ride`, `hop`, `skip` stay unbound.** `debug` was the seventh of these until
 *     **CORE-003** (**D-772**) made the debug overlay a player setting that needed a key; the six named here
 *     are the ones no shipped system and no dev setting reads. An unbound action reports
 *     inactive (`false` / a zero vector), never `undefined` — that is the difference between "the player
 *     never pressed it" and "this build has no key for it".
 *   - **The wheel has no action.** `ActionValueMap` has no `zoom` key and D-737 deliberately does not add
 *     one, so `wheelAxis` is a legal source kind that no shipped binding uses; the wheel leaves this
 *     package through `KeyboardMouseInput.wheelDelta()` instead. `look` *is* an action, and its binding
 *     declares the left button as its orbit source.
 *   - **Resolution is code, the table is data.** Designers edit {@link DEFAULT_BINDINGS};
 *     {@link resolveBindings} builds the lookup indexes, and the boot overlay's binding count reads the
 *     resolved table rather than a literal.
 */

import type { InputAction, Vector3 } from "@rbr2/shared";
import { ALL_INPUT_ACTIONS } from "@rbr2/shared";

/** What kind of physical control an {@link InputBindingSource} names. */
export type InputBindingKind = "key" | "mouseButton" | "wheelAxis";

/**
 * One physical control wired to one action.
 *
 * `code` is a `KeyboardEvent.code` for a `key` source (`"KeyW"`, never `"w"` — layout must not move an
 * action), a `MouseEvent.button` index as a string for a mouse button (`"0"` is left), or a wheel axis
 * (`"deltaY"`, `"deltaX"`).
 *
 * `axis` says which half of an analogue action this source pushes and `sign` which way along it, in the
 * contract's own frame (`packages/shared/src/input.ts:46`: `move` is a wish direction, and 07's world
 * axes put forward at −Z):
 *   - `"z"` with `-1` is forward (`KeyW`), `"z"` with `+1` is back (`KeyS`).
 *   - `"x"` with `+1` is right (`KeyD`), `"x"` with `-1` is left (`KeyA`).
 *   - `axis` absent means a digital action: the source is either down or not, and there is no vector.
 *
 * The consequence the packet insists on is that `W` + `D` is `x > 0, z < 0` — asserted explicitly in
 * `bindings.test.ts`, because the sign convention is exactly the kind of thing two files get wrong in
 * opposite directions.
 */
export interface InputBindingSource {
  readonly kind: InputBindingKind;
  readonly code: string;
  readonly axis?: "x" | "z";
  readonly sign?: 1 | -1;
}

/** Action → the controls that fire it. An action with no entry (or an empty list) is unbound. */
export type InputBindings = Partial<Record<InputAction, readonly InputBindingSource[]>>;

/**
 * The keyboard/mouse defaults. The codes were the scaffold's nine, and CR-5-1 grew that set to eleven by
 * adding `KeyC` and `KeyV` — see the header's "nothing is invented" rule for what changed and why.
 *
 * `look` carries the left mouse button because that is the orbit source D-730 grants the mouse, and
 * because declaring it here is what lets the overlay's binding count and the unbound set answer "what
 * does the mouse do?" from one table. Its *value* is not the button — it is the pointer translation the
 * adapter accumulates while that button is held (or while the document holds a pointer lock).
 *
 * `run` takes `ShiftLeft` and `vault` moves to `KeyV`, which is the migration CR-5-1 wrote down: the shift
 * key was already bound, to an action nothing in `packages` or `apps` reads, and one physical control must
 * not be two actions at once (`bindings.test.ts` now asserts that of the whole table). `crouch` takes
 * `KeyC`. Both new actions are digital sources — no `axis`, no `sign` — so `vectorFor` answers `null` for
 * them and they reach a system as a held level, never as a wish vector.
 *
 * `debug` takes `` ` `` (`"Backquote"`), the key **CORE-003** / **D-772** gave the debug overlay when the
 * panel became a player setting (`save.settings.showDebugOverlay`) instead of a flag only. It is digital for
 * the same reason, and it is the one row in this table no simulation system reads: `apps/web/src/boot.ts`
 * samples the press edge on the fixed loop and persists the setting, which is also why the action was legal
 * in `ActionValueMap` long before it had a key.
 */
export const DEFAULT_BINDINGS: InputBindings = {
  move: [
    { kind: "key", code: "KeyW", axis: "z", sign: -1 },
    { kind: "key", code: "KeyS", axis: "z", sign: 1 },
    { kind: "key", code: "KeyA", axis: "x", sign: -1 },
    { kind: "key", code: "KeyD", axis: "x", sign: 1 },
    { kind: "key", code: "ArrowUp", axis: "z", sign: -1 },
    { kind: "key", code: "ArrowDown", axis: "z", sign: 1 },
    { kind: "key", code: "ArrowLeft", axis: "x", sign: -1 },
    { kind: "key", code: "ArrowRight", axis: "x", sign: 1 },
  ],
  jump: [{ kind: "key", code: "Space" }],
  run: [{ kind: "key", code: "ShiftLeft" }],
  crouch: [{ kind: "key", code: "KeyC" }],
  interact: [{ kind: "key", code: "KeyE" }],
  prank: [{ kind: "key", code: "KeyF" }],
  vault: [{ kind: "key", code: "KeyV" }],
  pause: [{ kind: "key", code: "Escape" }],
  // CORE-003 / D-772: the debug overlay's key, and the only binding here whose consumer is the composition
  // root rather than a system — `boot.ts` reads the press edge and writes the save setting.
  debug: [{ kind: "key", code: "Backquote" }],
  look: [{ kind: "mouseButton", code: "0" }],
};

/**
 * The scaffold's original table, verbatim, kept as the migration note the packet asks for.
 *
 * It is exported so a test (and anything written against those nine action names) can see exactly what
 * changed. It is **not** what the adapter uses: four of the nine are one analogue action's four halves,
 * and the scaffold's `as const` arrays of bare strings carry no axis or sign.
 *
 * CR-5-1 left every row of this object untouched on purpose. Its `vault: ["ShiftLeft"]` is now a statement
 * about 2026's scaffold rather than about this build — `DEFAULT_BINDINGS` binds `vault` to `KeyV` and gives
 * `ShiftLeft` to `run` — and deleting or "correcting" the row would erase the only in-repo record of which
 * key moved.
 */
export const LEGACY_ACTION_BINDINGS = {
  move_forward: ["KeyW"],
  move_left: ["KeyA"],
  move_back: ["KeyS"],
  move_right: ["KeyD"],
  jump: ["Space"],
  interact: ["KeyE"],
  prank: ["KeyF"],
  vault: ["ShiftLeft"],
  pause: ["Escape"],
} as const;

/**
 * The actions whose value is a *sampled pointer translation* rather than a level or a vector.
 *
 * Exactly one today, and the packet's own pointer section names it: `look` is the axis-free analogue
 * D-730 grants the mouse — raw pixel translation accumulated since the last fixed tick, published by
 * {@link KeyboardMouseInput.beginTick}, with no sensitivity, smoothing, or acceleration applied here. It
 * cannot be derived from the binding table (the left button it names is the *orbit source*, not the
 * value), so the adapter needs to know which actions are sampled before it can decide whether a
 * `mousedown` sets a level or merely opens the orbit gate. `zoom` is deliberately absent: `ActionValueMap`
 * has no such key (D-737), so the wheel is sampled into {@link KeyboardMouseInput.wheelDelta} instead.
 */
export const SAMPLED_ACTIONS: readonly InputAction[] = ["look"];

/** Whether an action's value comes from the pointer accumulator (see {@link SAMPLED_ACTIONS}). */
export const isSampledAction = (action: InputAction): boolean => SAMPLED_ACTIONS.includes(action);

/** The stable index key for one physical control — what an adapter keeps in its "down" set. */
export const sourceKey = (kind: InputBindingKind, code: string): string => `${kind}:${code}`;

/** The key for a `KeyboardEvent.code`. */
export const keySourceKey = (code: string): string => sourceKey("key", code);

/** The key for a `MouseEvent.button` index. */
export const mouseButtonSourceKey = (button: number): string => sourceKey("mouseButton", String(button));

/** The zero vector every inactive analogue reports — `ActionValueMap` has no room for `undefined`. */
const ZERO: Vector3 = { x: 0, y: 0, z: 0 };

/**
 * A resolved binding table: the same data, indexed.
 *
 * The adapter needs three lookups per event (code → actions, actions → sources, sources → vector) and
 * the overlay needs two totals; doing them with `Object.entries` scans on every keystroke would be
 * harmless but unkind, and doing them ad hoc in the adapter is how the count on the overlay and the
 * count in the adapter start disagree.
 */
export interface ResolvedBindings {
  /** The table this was built from, unchanged. */
  readonly bindings: InputBindings;
  /** Every action in `ALL_INPUT_ACTIONS` order, bound or not — the set `value()` answers for. */
  readonly actions: readonly InputAction[];
  /** The actions with at least one source, in `ALL_INPUT_ACTIONS` order. */
  readonly boundActions: readonly InputAction[];
  /** The actions with no source — reported, never guessed at. */
  readonly unboundActions: readonly InputAction[];
  /** How many actions are bound: the boot overlay's `N actions`. */
  readonly boundActionCount: number;
  /** How many physical controls the table names across all actions: the overlay's `N sources`. */
  readonly sourceCount: number;

  /** The sources declared for an action; empty for an unbound one. */
  sourcesFor(action: InputAction): readonly InputBindingSource[];
  /** The actions one physical control fires, in declaration order (a code can fire several). */
  actionsFor(key: string): readonly InputAction[];
  /** {@link actionsFor} spelled with a `KeyboardEvent.code`. */
  actionsForCode(code: string): readonly InputAction[];
  /** {@link actionsFor} spelled with a `MouseEvent.button` index. */
  actionsForButton(button: number): readonly InputAction[];
  /** Whether the action's sources carry a vector half at all (`move` yes, `jump` no). */
  isVectorial(action: InputAction): boolean;
  /**
   * The action's analogue value given the controls currently down, or `null` when the action has no
   * vector shape. Zero-and-not-null means "bound, nothing pressed" — the distinction the caller uses to
   * decide between a zero vector and a boolean.
   */
  vectorFor(action: InputAction, activeSources: ReadonlySet<string>): Vector3 | null;
}

/**
 * Index a binding table.
 *
 * Keys absent from the table are treated as unbound rather than rejected: the table is designer data,
 * and a designer deleting a key is making a statement, not writing a type error.
 */
export function resolveBindings(bindings: InputBindings = DEFAULT_BINDINGS): ResolvedBindings {
  const sourcesByAction = new Map<InputAction, readonly InputBindingSource[]>();
  const actionsByKey = new Map<string, InputAction[]>();
  const boundActions: InputAction[] = [];
  const unboundActions: InputAction[] = [];
  let sourceCount = 0;

  for (const action of ALL_INPUT_ACTIONS) {
    const sources = bindings[action] ?? [];
    sourcesByAction.set(action, sources);
    if (sources.length === 0) {
      unboundActions.push(action);
      continue;
    }
    boundActions.push(action);
    sourceCount += sources.length;
    for (const source of sources) {
      const key = sourceKey(source.kind, source.code);
      const actions = actionsByKey.get(key);
      if (actions === undefined) actionsByKey.set(key, [action]);
      else if (!actions.includes(action)) actions.push(action);
    }
  }

  const sourcesFor = (action: InputAction): readonly InputBindingSource[] =>
    sourcesByAction.get(action) ?? [];

  return {
    bindings,
    actions: ALL_INPUT_ACTIONS,
    boundActions,
    unboundActions,
    boundActionCount: boundActions.length,
    sourceCount,
    sourcesFor,
    actionsFor: (key: string): readonly InputAction[] => actionsByKey.get(key) ?? [],
    actionsForCode: (code: string): readonly InputAction[] =>
      code === "" ? [] : actionsByKey.get(keySourceKey(code)) ?? [],
    actionsForButton: (button: number): readonly InputAction[] =>
      actionsByKey.get(mouseButtonSourceKey(button)) ?? [],
    isVectorial: (action: InputAction): boolean =>
      sourcesFor(action).some((source) => source.axis !== undefined),
    vectorFor: (action: InputAction, activeSources: ReadonlySet<string>): Vector3 | null => {
      let x = 0;
      let z = 0;
      let vectorial = false;
      for (const source of sourcesFor(action)) {
        if (source.axis === undefined) continue;
        vectorial = true;
        // Source-level, not action-level: `move` is one action with eight controls behind it, so "is
        // `move` held" cannot tell W+D from W alone. Summing the *down* sources is what makes opposite
        // pairs cancel to zero instead of running in whichever order the table lists them.
        if (!activeSources.has(sourceKey(source.kind, source.code))) continue;
        const push = source.sign ?? 1;
        if (source.axis === "x") x += push;
        else z += push;
      }
      if (!vectorial) return null;
      return clampToUnitLength({ x, y: 0, z });
    },
  };
}

/**
 * `ActionValueMap`'s one documented rule for an analogue: `move` has length ≤ 1
 * (`packages/shared/src/input.ts:46`).
 *
 * So a diagonal is scaled, not passed through at length √2: `W`+`D` is `(0.707, 0, -0.707)`. This
 * matches `packages/testing`'s `MockInput.setMoveAxis` (the semantics reference this packet must not
 * contradict) rather than a componentwise clamp, which would let a diagonal out-run a straight line —
 * and run speed by direction is `PLY-004`'s tuning call, not the input layer's.
 */
function clampToUnitLength(vector: Vector3): Vector3 {
  const length = Math.hypot(vector.x, vector.z);
  if (length <= 1) return vector;
  const scale = 1 / length;
  return { x: vector.x * scale, y: 0, z: vector.z * scale };
}


/** How many actions a table binds at all — {@link ResolvedBindings.boundActionCount} spelled as a call. */
export function boundActionCount(bindings: InputBindings = DEFAULT_BINDINGS): number {
  return resolveBindings(bindings).boundActionCount;
}

/** Every physical control in a table, across all actions. */
export function bindingSourceCount(bindings: InputBindings = DEFAULT_BINDINGS): number {
  return resolveBindings(bindings).sourceCount;
}

/** The actions a table binds nothing to — {@link ResolvedBindings.unboundActions} as a call. */
export function unboundActions(bindings: InputBindings = DEFAULT_BINDINGS): readonly InputAction[] {
  return resolveBindings(bindings).unboundActions;
}

/**
 * The actions a given `KeyboardEvent.code` fires, in declaration order.
 *
 * Exported because the debug overlay and `PLY-004`'s tests both want to ask "what does this key do?", and
 * reading the live table is the supported answer.
 */
export function actionsForCode(
  code: string,
  bindings: InputBindings = DEFAULT_BINDINGS,
): readonly InputAction[] {
  return resolveBindings(bindings).actionsForCode(code);
}

/**
 * The `move`-shaped value for an action given the controls that are down.
 *
 * A convenience wrapper over {@link ResolvedBindings.vectorFor} for one-off callers (tests, the overlay);
 * anything on the event path should hold a resolved table.
 */
export function vectorForAction(
  action: InputAction,
  activeSources: ReadonlySet<string>,
  bindings: InputBindings = DEFAULT_BINDINGS,
): Vector3 {
  return resolveBindings(bindings).vectorFor(action, activeSources) ?? { ...ZERO };
}

