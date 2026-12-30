# `@rbr2/input`

The keyboard/mouse implementation of `IInput` (`INP-001`). It turns DOM events into **action state**, and it
is the only package in the repo that is allowed to know what `KeyW` is: game systems read actions
(`packages/shared/src/input.ts`), never keys (07 "Input abstraction").

Depends on `@rbr2/shared` and nothing else — that is a lint-enforced boundary (`eslint.config.js`), and this
package has exactly one importer: `apps/web`.

## The binding table, as a designer sees it

`DEFAULT_BINDINGS` (`src/bindings.ts`) is data. Keys are `KeyboardEvent.code` values, never characters, so a
different keyboard layout does not move an action. Four keys collapse into the one canonical `move` vector.

| Action | Control | Notes |
| --- | --- | --- |
| `move` | `W` `A` `S` `D`, `↑` `←` `↓` `→` | One vector: `x` = `D` − `A`, `z` = `S` − `W`. A diagonal is clamped to length ≤ 1, so `W`+`D` is `(0.707, 0, −0.707)`, never `(1, 0, 1)`. Opposing keys cancel to zero — not double speed, not `NaN`. |
| `jump` | `Space` | |
| `interact` | `E` | |
| `prank` | `F` | |
| `vault` | `Left Shift` | |
| `pause` | `Escape` | Bound; its consumer is the pause surface, not this package. |
| `debug` | backtick (`Backquote`) | Bound; its consumer is the composition root, not this package. `apps/web`'s boot samples the edge in the fixed loop and toggles `settings.showDebugOverlay` (CORE-003). It is digital, so it is never a vector and never in a sampled window — the shell reads `pressed`, and the adapter's latch keeps browser auto-repeat from turning a held key into a strobing panel. |
| `look` | left mouse button (orbit), or the pointer while locked | The **button is the gate**, not the value. The value is the pointer translation accumulated since the last `beginTick()` — `+X` right, `+Y` down (D-737). |
| `climb` `throw` `aim` `ride` `hop` `skip` | — | Deliberately unbound. They report inactive (`false` / a zero vector), never `undefined`: "the player never pressed it" and "this build has no key for it" are different answers, and a game system must be able to tell them apart. |

The mouse does the camera and nothing else (D-402/D-403). The wheel is not an action at all — `ActionValueMap`
has no `zoom` key and D-737 declined to add one — so it leaves through
`KeyboardMouseInput.wheelDelta(): WheelDeltaSample` (a per-tick `deltaX`/`deltaY`, page-mode aware) rather
than through the action map.

Editing the table means editing `DEFAULT_BINDINGS` and running `pnpm test packages/input`; the resolution
indexes are built by `resolveBindings`, and `apps/web`'s boot overlay prints the resulting counts
(`10 of 16 actions bound on 17 sources` as of CORE-003's `Backquote` row) rather than a literal, so a wrong
edit shows up on screen.

## Who owns the lifecycle

**`apps/web` does, not this package** (`packages/shared/src/input.ts:80`: "`apps/web` owns lifecycle"). The
adapter is inert until someone attaches it, and never reaches for `window`/`document` at module scope:

```ts
const input = createKeyboardMouseInput();
input.attach(canvasOrWindow);       // 1. the host decides what it binds to
loop.addSystem({ name: "input", tick: () => input.beginTick() }); // 2. one call per fixed tick
// ...
input.detach();                     // 3. teardown
```

`beginTick()` is what makes `pressed`/`released` tick-stable: it retires the current state into the past, so
an action is "pressed" exactly once, in the interval it went down. It is driven from the fixed loop — never
from a `requestAnimationFrame` callback — so a system reading edges sees what a test scripted. `apps/web`
registers it **outside the cutscene's simulation gate**: a frozen simulation must not freeze the reading of
the player, or the actions held when the cutscene opened would stay open through it.

## Testing in `node`

The repo has no jsdom and this package does not add one. `attach(target?: EventTarget)` is the seam: pass a
plain `EventTarget` and dispatch plain `Event`s with the fields the adapter reads (`code`, `button`,
`buttons`, `clientX/Y`, `movementX/Y`, `deltaX/Y`, `deltaMode`). `src/event-source.ts` holds those readers,
the listener specs, and `makeKeyEvent`/`makeMouseButtonEvent`/`makeMoveEvent`/`makeWheelEvent` factories for
the package's own tests; it is **not exported** from the package index. With no target and no `window` the
adapter reports zero listeners and every action inactive, which is why `apps/web`'s boot tests can boot it in
node.

Edge semantics are `MockInput`'s (`packages/testing/src/mock-input.ts`). If the adapter and `MockInput` ever
disagree, `MockInput` is right and the adapter changes — and
[`test/input-mock-parity.test.ts`](../../test/input-mock-parity.test.ts) is the gate that catches it. It
lives in the integration project because that is the only project allowed to import `@rbr2/testing`
alongside this package.

## Known blind spot

An action that goes down **and** up inside one fixed interval produces no press and no release: there is one
previous/current pair per action, so a state that never survived a boundary never entered the snapshot.
`MockInput` behaves identically, and the parity test asserts the two are blind in the same place. At 60 Hz
this is a sub-frame tap a 60 Hz simulation could not have stepped anyway. Flagged in
[`docs/packets/INP-001.md`](../../docs/packets/INP-001.md) rather than fixed.
