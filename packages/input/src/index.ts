/**
 * `@rbr2/input` — the keyboard/mouse implementation of the `IInput` contract, the binding table it reads, and
 * the browser seam it listens through (`INP-001`).
 *
 * The surface is deliberately three things:
 *
 *   - **The adapter** — {@link KeyboardMouseInput} / {@link createKeyboardMouseInput} with its option and
 *     stats types. `apps/web/src/boot.ts` constructs it, attaches it, calls `beginTick()` once per fixed tick
 *     from the loop, detaches it on teardown, and reads the binding counts for the boot overlay; `PLY-003`
 *     adds the camera gesture by reading {@link KeyboardMouseInput.wheelDelta} off the concrete class.
 *   - **The table** — {@link DEFAULT_BINDINGS} and {@link resolveBindings} plus the lookup helpers, so a host
 *     can prove what it bound (the packet's evidence rule) and a later packet can rebind actions without
 *     touching the adapter.
 *   - **{@link WheelDeltaSample}** — because the wheel is *not* an action (D-737: `ActionValueMap` has no
 *     `zoom` key and this packet does not add one), the wheel sample is part of the public surface. There is
 *     no action for a game system to read it through.
 *
 * Two things are deliberately absent:
 *
 *   - The `IInput` contract is not re-exported. It is `@rbr2/shared/src/input.ts`, and a second name for the
 *     same interface is how two incompatible input layers get written.
 *   - The browser seam (`./event-source`) is not exported, nor is `./bindings`' `LEGACY_ACTION_BINDINGS`.
 *     `event-source`'s field readers, listener specs and `make*Event` factories exist so this package's own
 *     tests can drive the listeners with no DOM; a game system that reached for `normalizeWheelDelta` had
 *     bypassed the adapter, which is the dependency direction 07 forbids.
 */

export {
  actionsForCode,
  boundActionCount,
  bindingSourceCount,
  DEFAULT_BINDINGS,
  isSampledAction,
  keySourceKey,
  mouseButtonSourceKey,
  resolveBindings,
  SAMPLED_ACTIONS,
  sourceKey,
  unboundActions,
  vectorForAction,
  type InputBindingKind,
  type InputBindingSource,
  type InputBindings,
  type ResolvedBindings,
} from "./bindings";

export {
  createKeyboardMouseInput,
  KeyboardMouseInput,
  type KeyboardInputStats,
  type KeyboardMouseInputOptions,
  type WheelDeltaSample,
} from "./keyboard-mouse";
