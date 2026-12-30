# CORE-003 — the debug panel gets a key, and the save keeps the answer

**Decision:** `D-772` (`docs/ws6/00_decisions.md:232-277`) · **Wave 6, order 5** (`docs/ws6/01_sequence.md:155-183`)
**Branch:** `task/CORE-003-overlay-setting`, cut from **`main` at `2434d12`** (= `origin/main` at cut time — PR #80,
RNDR-008's merge, so nothing here stacks on an unmerged branch) · code commit **`fd6bf30`** (9 files, +493/−22)
**Spec source:** `packages/shared/src/save.ts:17` — the `settings.showDebugOverlay` field that was already there —
and the sentence `docs/RUNNING.md:50` that already stated the precedence rule.

## Objective

Before this packet the debug overlay was reachable from the URL and nowhere else: `debug` has been in the canonical
action set since `D-737` and deliberately unbound, so a player in a served build had no way to turn the panel on or
off at all (`docs/ws6/README.md:30`). The packet binds that canonical action to `` ` `` (`KeyboardEvent.code`
`"Backquote"`), samples its press edge on the fixed loop, and writes every toggle through
`save.updateSettings({ showDebugOverlay }, "debug.toggle")` — so the saved setting outranks `?debug=` in **both**
directions, the flag is only the first-run default, and the overlay names which of the two decided its state
(`01_sequence.md:161-172`).

## Where the line sits today

Three facts made this a small packet, and all three predate it: the field exists (`save.ts:17`, no shared edit
needed — `D-772:242-245`), the precedence rule exists (`resolveShowDebugOverlay`, exported from `boot.ts`, plus
`RUNNING.md:50`'s sentence), and the action exists (`ActionValueMap` has carried `debug` since `D-737`, which is why
binding it required no type change). What existed nowhere was the binding, the edge, the write, and a single writer
of `#debug-root.hidden` — `main.ts` decided visibility after boot returned, from a shell that had never read a
keypress, and nothing ever re-read it.

## What changed

### `packages/input/src/bindings.ts` — the twelfth code

`DEFAULT_BINDINGS` gains one row, `debug: [{ kind: "key", code: "Backquote" }]` (`:109`), carrying a comment that
says who consumes it: this is the only binding in the table whose reader is the composition root rather than a game
system. `LEGACY_ACTION_BINDINGS` is **untouched**, which is the file's own auditability rule — the legacy nine stay
verbatim so growth is a diff rather than an edit (`D-772:259-262`).

The module doc follows the change, because the file's rules are stated as counts: the codes it has ever named go
**eleven → twelve**, and the deliberately-unbound list loses `debug`, going from seven actions to six (`climb`,
`throw`, `aim`, `ride`, `hop`, `skip`). It is also the first code since the scaffold's nine and CR-5-1's two that a
packet **outside** the input workstream asked for, which the doc now says out loud rather than leaving as a surprise
for whoever reads the table next.

### `packages/input/src/bindings.test.ts`

`actionsForCode("Backquote") → ["debug"]` is asserted both inside the existing one-control-per-action pass over the
table (`:110`) and in a new test, *"adds Backquote for debug, a twelfth code and still one control per action
(CORE-003 / D-772)"* (`:206-214`), which pins `sourcesFor("debug")`, the reverse lookup, and — the part that keeps it
honest for the movement code — `vectorFor("debug", …) === null`: `debug` is digital, so it must never arrive at a
system as a wish vector. The table's unbound-action test is reworded from seven to six; no other assertion in the
file was edited. The file is **17 tests**, up one.

### `packages/input/src/keyboard-mouse.test.ts`

One new test in the held-key `describe`: *"gives the debug key one press per physical press, so auto-repeat cannot
spam the toggle"*. A real browser fires a `keydown` with `repeat: true` roughly every 30 ms while a key is held; the
adapter's `#seenDown` latch (`packages/input/src/keyboard-mouse.ts`) swallows them, and this test walks twenty
pumped ticks over a down, four repeats and an up expecting **one** `pressed()` edge, then presses again and expects a
second one — proving the latch is per-press and not a one-shot. It is in this package's suite rather than `apps/web`'s
because the latch is the adapter's behaviour; the boot rig below only checks that a held key does not strobe the
panel. The file's own unbound-actions test is likewise reworded seven → six. **28 tests**, up one.

`packages/input/README.md` gains a `debug` row in its action table (control, and the note that its consumer is
`apps/web`, not this package), moves `debug` out of the unbound row, and updates the bound-count example the boot
overlay prints — `7 of 14 actions bound on 14 sources` → **`10 of 16 actions bound on 17 sources`**, which is what
the overlay actually says now (the sentence's point is that the number is read off the table, so the sentence has to
track it).

### `apps/web/src/boot.ts` — one resolution, one writer, one segment

- **`BootOptions.showDebugDefault?: boolean`** (`:514`). `?debug=` is handed in by the shell as a *default*, not as
  state. It is an option rather than something `boot()` parses itself because `boot()` has to stay bootable in
  vitest's `node` project, where there is no `location.search`; reading the URL is the shell's job. It defaults to
  `true` at the resolution site, matching the flag's own shipped default, so a host that passes nothing gets the
  behaviour `main.ts` has always had.
- **The resolution moves inside boot**, to the line after the save-loaded stage (`:697`):
  `resolveShowDebugOverlay(save.current().settings.showDebugOverlay, deps.showDebugDefault ?? true)`, and
  `deps.debugRoot.hidden` is set from it. Two details are load-bearing. It reads the **envelope**, never
  `debugRoot.hidden`, so a host that mounted the panel differently — a test, a hot reload, `main.ts`'s pre-boot
  placeholder — cannot decide the game's state by accident. And it happens *after* the load stage, which is the whole
  reason the decision could not stay where it was: `main.ts` resolved the same pair before it had any way to see a
  keypress, and after boot returned there was nobody left to re-resolve it.
- **`toggleDebugOverlay()`** (`:709`) does three things in one call: flip the flag, mirror it into the DOM, write
  `save.updateSettings({ showDebugOverlay }, "debug.toggle")`. The reason string is the audit trail `D-772` names. It
  goes through the save adapter and not through a `config.debug` event because this is shell state, and `D-708` keeps
  `game.core` as the simulation's logger.
- **The sample point** (`:1902`): `if (input.pressed("debug")) toggleDebugOverlay();` inside the fixed loop's
  `inputSystem`, **before** `input.beginTick()`. Every other gesture in that system reads the edge the *previous*
  boundary armed and this one clears, so reading `pressed()` after the reset is reading a value that is always false.
  It sits **outside** the cutscene / device-loss guard on purpose: panel visibility is shell state, not simulated
  state, and reading input advances nothing in the world — freezing the simulation must not swallow a key whose entire
  job is to let someone see what the frozen simulation is holding. Auto-repeat needs no guard here because the
  adapter's latch already reduced a held key to one edge.
- **The overlay segment** (`:2168`): `withOverlaySegment(overlayText, "debug:", debugOverlaySegment(…))`, inserted
  **ahead of** `audio:` and `input:` for the reason `interact:` gives two lines above it — INP-001's assertion reads
  its own segment to the end of the line, so anything the shell appends has to land in front of it. The wording is
  `D-772:256-257`'s, verbatim: `debug: on (save)`, `debug: off (save)`, `debug: on (?debug=, unrecorded)`,
  `debug: off (?debug=, unrecorded)`. `debugOverlaySegment(savedSetting, visible)` is exported (`:2485`) and takes the
  saved value from the **live** envelope rather than a boot-time snapshot, so a write from any other path moves the
  label the way the `save:` segment already does.
- The state the segment prints is the same variable the toggle writes. It is not re-derived, so the panel and its own
  label cannot disagree.

### `apps/web/src/main.ts` — the shell stops writing

The post-boot `dom.debugRoot.hidden = !resolveShowDebugOverlay(…)` block is **deleted**, and `showDebugDefault:
flags.showDebugDefault` is passed in instead. `dom.debugRoot.hidden = true` before boot stays — the panel must not
flash during boot — with a comment saying the decision now belongs to `boot()`. Without this the shell would re-resolve
visibility on every load and overwrite whatever the player pressed: two writers, last one wins, and `D-772`'s
falsifier (`:275-276`) would have come back sideways as "toggle it *on*, reload, it is off again". Declared as
**DEV-1**: the file is not in `01_sequence.md:27`'s owned-paths row.

### `docs/RUNNING.md` and the flag's meaning

`?debug=`'s table row already said the right thing (`:50`); what it did not say is that the panel has an in-game
counterpart at all. A paragraph now follows the table: `` ` `` (`` ` ``, `KeyboardEvent.code` `Backquote`) toggles the
panel, on the fixed loop, during a cutscene included, one toggle per physical press however long the key is held; the
press writes `settings.showDebugOverlay`, so the choice survives a reload and outranks the flag in both directions;
and the panel reports which of the two is showing. The flag's row is untouched — `CLEAN-003` restates the flags
together (`01_sequence.md:197`), and the sentence `RUNNING.md:50` implied is now explicit in prose above it.


### Tests

- **`apps/web/src/boot.test.ts`** — eight tests in one new `describe` (the file goes to **107**), driven through the
  handle's clock seam with `KeyboardEvent`-shaped objects, since `node` has no `KeyboardEvent` (the pattern INP-001's
  tests in this file already use):
  - *shows a saved-on panel and hides it on the press, writing the setting through* — the panel is visible at boot from
    the save, one press hides it, and `save.current().settings.showDebugOverlay` reads `false` afterwards. Visibility
    alone would pass without the write, so the test asks for both.
  - *keeps a saved-off panel off in a default-on build until it is pressed* — the direction that a
    "`saved ?? default` with the default consulted last" bug would survive: `showDebugDefault: true`, a saved `false`,
    and the panel stays hidden.
  - *names the default as the source until a press records a setting* — the segment reads
    `debug: on (?debug=, unrecorded)` before anyone presses and `debug: off (save)` after.
  - *writes the toggle through the save adapter under the `debug.toggle` reason* — the reason string is asserted, not
    only the value, because the reason is the audit trail `D-772:252-253` asked for.
  - *shows the panel on a first run of a default-on build and says where that came from* — the no-save case.
  - *holds the key for twenty frames without repeating the toggle* — one flip, not twenty.
  - *toggles while a cutscene holds the simulation* — the guard question, answered with a test rather than a comment.
  - *stops toggling once the handle is disposed* — no listener left holding a closure over a dead handle.
- **`e2e/smoke.spec.ts`** — one new test, *"backquote toggles the debug panel, and the next page load obeys the save,
  not the flag"* (the suite goes to **26**). It boots `?renderer=webgl2`, waits for `debug: on (?debug=, unrecorded)`,
  holds `` ` `` across a tick boundary, and then asks for three separate things: the panel hidden, the segment reading
  `debug: off (save)`, and `__rbr2__.save.current().settings.showDebugOverlay === false` in the page's own save. It
  reloads — the panel stays hidden with no flag involved — and boots a third time with `?debug=1` to prove the
  recorded `false` outranks the flag in that direction too. `D-772`'s falsifier is the third boot. The file's global
  `__rbr2__` declaration gains a structural `save.current()` shape so the persistence assertion typechecks rather than
  being cast away.

## Boundaries — explicitly not done

- **No `packages/shared/**` edit.** `settings.showDebugOverlay` already existed at `save.ts:17`, which is what
  `D-772:242-245` calls "no shared change"; `ActionValueMap` already carried `debug`.
- `resolveShowDebugOverlay` keeps its precedence and stays the single expression of the rule; `dev-flags.ts` is
  untouched, so an unparseable `?debug=` still records a mistake rather than a success (`D-772:254-255`).
- `LEGACY_ACTION_BINDINGS` untouched. `KeyB` stays the dev-only debug bark (`boot.ts:1702-1712`, gated by
  `deps.devBarkKey ?? import.meta.env.DEV`) — `D-772`'s rejected alternative 2. `F1` (alternative 3) and a click
  target inside the panel (alternative 4) are not built.
- No settings screen, no key rebinding, no input-map UI, and no touch/gamepad binding for `debug`.
- No change to what a cutscene or a device-loss recovery does to anything except this one key.
- `docs/STATE_OF_THE_GAME.md`'s two "7 of 14 actions bound" rows are **not** corrected here — flagged in Notes for
  `CLEAN-003`, whose whole job is prose catching up with the code (`01_sequence.md:185-200`).

## Verification

`e2e` (26), integration (23 files), `lint`, `typecheck` and `build` were all run on the committed tree (`fd6bf30`)
**after** the e2e input-timing change described in Notes — none carried over from the run that failed. The **unit**
total predates that change: the only file touched afterwards is an `e2e/` spec that no unit project imports, and
`pnpm test` was not worth another wall-clock pass for a spec-only delta. Saying which is which is cheaper than
pretending. `PATH=$HOME/.local/share/pnpm/bin:$PATH`.

| Command | Result |
| --- | --- |
| `pnpm vitest run packages/input` | green — the packet's own exit gate; `bindings.test.ts` 17 tests (the `Backquote` row), `keyboard-mouse.test.ts` 28 (the auto-repeat latch case) |
| `pnpm vitest run apps/web/src/boot.test.ts` | green — 107 tests, 8 of them this packet's |
| `pnpm lint` (`eslint .`) | exit 0 |
| `pnpm typecheck` | exit 0 (every workspace + `tsconfig.tests.json`, which is what covers `e2e/`) |
| `pnpm test` | **96 files / 2,282 tests passed**, exit 0 — `main` at the cut (`2434d12`) was 96 / 2,272, so **+10 tests, no new file**; the only existing assertions edited are the two seven-unbound → six-unbound rewordings. Run before the final `e2e/`-only edit (see the note above) |
| `pnpm test:integration` | **23 files / 153 tests passed**, exit 0 |
| `pnpm test:e2e` | **26 passed (1.9m)**, exit 0 — the 25 at the cut plus this packet's toggle-and-reload case; `01_sequence.md:179` asked for exactly that case, not a reason |
| `pnpm build` | green — `✓ built in 4.91s`, exit 0 |
| TRUE-5 walked | **not by this agent** — pressing `` ` ``, watching the panel hide, reloading and typing `?debug=1` is a human act, and an agent attaches neither screenshot (08:178). The e2e test now performs those same steps headlessly, including the `?debug=1` outranking, and its Playwright trace is under `artifacts/playwright/` |


## Deviations

Five. All declared with the diff; none is a gate skipped.

- **DEV-1 — `apps/web/src/main.ts`** is not in `01_sequence.md:27`'s owned-paths row, which names
  `bindings.ts` + test, `boot.ts` and `docs/RUNNING.md`. `D-772:252-253` says boot "sets `debugRoot.hidden` from what
  the save now says", and the shell already had a line setting that attribute — the two cannot both stand, so the
  shell's post-boot write is gone and `?debug=` reaches boot as an option instead. One writer per attribute, and the
  falsifier at `D-772:275-276` only fails for the right reason if there is one.
- **DEV-2 — `e2e/smoke.spec.ts`** is not in the row either, while the row's own exit gate (`01_sequence.md:179`) asks
  for "a toggle-and-reload case **or** a named reason it could not be added". There is no other place in the suite to
  press a key in a real browser. The change is additive: one test, plus a structural `save.current()` shape on the
  file's global `__rbr2__` declaration.
- **DEV-3 — `apps/web/src/boot.test.ts`, `packages/input/src/keyboard-mouse.test.ts`, `packages/input/README.md`.**
  The row names `boot.ts` and `bindings.ts` + test. Boot's press edge is only observable at boot level in the app's own
  rig; the auto-repeat guarantee belongs to the adapter, so it is tested there; and the README's action table and its
  bound-count example are the documentation of the table this packet edited, which is the kind of stale-on-purpose
  detail `CLEAN-003` exists to punish.
- **DEV-4 — `BootOptions.showDebugDefault`.** The sequence says `?debug=` becomes "the default for a save that never
  recorded the setting" and never says who carries it. `boot()` cannot read `location.search` — it runs in the `node`
  vitest project — so the default arrives as an option on `apps/web`'s own boot interface. Nothing in
  `packages/shared` changed.
- **DEV-5 — `PACKETS.md` and `docs/packets/LOG.md`** are outside the owned paths: the row and the log entry every
  merged packet in `main` carries. Bookkeeping only, no code, no spec.

## Notes and open questions

- **The finding worth reading: a synthesised `press()` is not a keypress.** `pressed()` is
  `current && !previous` (`packages/input/src/keyboard-mouse.ts:296`), so a key whose down and up both land between
  two `beginTick()`s was never held at a boundary and reports **no edge at all**. That is INP-001's deliberate
  boundary semantics, not a defect — a human tap is 50–150 ms against a 16.7 ms fixed step and cannot lose that race.
  It still cost this packet a red run: the first full `pnpm test:e2e` failed `toBeHidden()` after 15 s with the panel
  still counting ticks at 12–20 fps, because `page.keyboard.press()` sends down and up back-to-back and the runner had
  eight workers on the machine. The test now holds the key across a boundary and releases it after, which is what a
  finger does. Flagging it for whoever writes the next keyboard-driven e2e case, and for `INP-001`'s owners: a
  testing hazard of an otherwise-correct edge model, invisible to a real-finger TRUE-5 walk.
- **The cutscene call is a product decision made inside the packet.** The toggle sits outside the cutscene /
  device-loss guard, on the reasoning in `boot.ts:1896-1901`'s comment: the panel is how you inspect a stuck
  cutscene, so freezing the key alongside the simulation removes the instrument at the moment someone needs it. A
  reviewer who wants a cutscene to own the whole screen should overrule it, and the boot rig's seventh test is the one
  that has to change.
- **Segment position is inherited, not designed.** `debug:` sits ahead of `audio:` and `input:` only because INP-001's
  assertion reads its segment to end-of-line. Whoever next reorders the overlay should re-derive the order rather than
  inherit this one.
- **Prose that is now wrong, flagged not fixed.** `docs/STATE_OF_THE_GAME.md:48` and `:80` still say "7 of 14 actions
  bound, 9 listeners" — true when INP-001 shipped, false now (`10 of 16 on 17 sources`). `docs/RUNNING.md`'s CI-gates
  table still carries a `53 files / 1137 unit tests` baseline (the tree is at 96 / 2,282). `docs/packets/INP-001.md:343`
  quotes the old overlay line too and stays, being its own wave's record. All of it is `CLEAN-003`'s bucket
  (`01_sequence.md:191-200`, `D-773`).
- **Nothing else reads `debug`.** `boot.ts` is the action's only consumer, which is how it sat legal-but-unbound in
  `ActionValueMap` for three waves. If a future HUD wants it, `held("debug")` answers and the latch does not make it
  sticky.
- **There is still no way to unset a saved choice from a URL.** `?debug=` is a default in both directions now, which is
  what `D-772` asked for; if someone later wants a "forget what I pressed" flag, that is a new flag with its own
  `RUNNING.md` row, not a second reading of this one.


## Written against

- `main` at **`2434d12`** — PR #80, RNDR-008's merge — was the base. This checkout's `HEAD` and `origin/main` both sat
  there at cut time, so nothing here stacks on an unmerged branch.
- Gate results in **Verification** are the committed tree `fd6bf30`. `e2e`, integration, `lint`, `typecheck` and
  `build` were run **after** the keyboard-timing change to `e2e/smoke.spec.ts`; the unit total predates it, and the only
  file changed afterwards is an `e2e/` spec that no unit project imports.
- **Three test files edited, none rewritten**: `bindings.test.ts` (one new test plus two seven-unbound → six-unbound
  rewordings), `keyboard-mouse.test.ts` (one new auto-repeat-latch test), `boot.test.ts` (one new `describe`, eight
  tests). No existing test deleted, skipped, or loosened; `LEGACY_ACTION_BINDINGS` and its `KeyB` cases untouched.
- **Five paths outside the planned owned set** in the code commit — `apps/web/src/main.ts` (DEV-1),
  `e2e/smoke.spec.ts` (DEV-2), `apps/web/src/boot.test.ts` + `packages/input/src/keyboard-mouse.test.ts` +
  `packages/input/README.md` (DEV-3) — plus `BootOptions.showDebugDefault` on `apps/web`'s boot interface (DEV-4).
- **No file under `packages/shared/**` touched**: `git diff --name-only main...HEAD | grep '^packages/shared'` is empty.
- **No change to `ActionValueMap`, `LEGACY_ACTION_BINDINGS`, `resolveShowDebugOverlay`, `DEFAULT_MAX_PRESSED_PER_TICK`,
  or any cutscene / device-loss behaviour** beyond where this toggle is sampled.
- `docs/context/**` untouched. The stale `docs/STATE_OF_THE_GAME.md` rows and `docs/RUNNING.md`'s test baseline are
  `CLEAN-003`'s under `D-773`, flagged in Notes rather than folded in here (08:223).
- `docs/packets/CORE-003.md` (this file), the `PACKETS.md` row and the `docs/packets/LOG.md` entry are the branch's
  docs commit (**DEV-5**).

