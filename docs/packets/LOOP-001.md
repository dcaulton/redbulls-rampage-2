# TASK PACKET: LOOP-001 — Debug vertical slice path

**Status: DELIVERED.** The brief below is as issued; the
[completion record](#completion-record--loop-001-delivered) is what was built, measured and left open.

## Packet ID
LOOP-001

## Workstream
Stream A

## Objective
One debug button runs alarm → authority cue → BUSTED in order.

## Owned files / paths
- `apps/web/src/debug-slice.ts` (new)
- `apps/web/src/debug-panel.ts` (one button only)
- `apps/web/src/boot.ts` (one wiring site if needed)
- `docs/packets/LOOP-001.md`
- `PACKETS.md` (this row)

## No-touch files / paths
- Production prank/authority logic beyond calling existing seams
- `packages/shared/**`
- Stream B files

## Context docs to read
- `docs/ws8/01_sequence.md` (LOOP-001 section)
- `docs/packets/AUTH-005.md`, `PRNK-006.md`, `CUT-003.md`

## Canon references
- D-901, D-905

## Contracts consumed
- Debug fire, AUTH-005 cue, CUT-003 trigger

## Contracts produced or changed
- Shell-local harness. No shared change.

## Content IDs touched
- None.

## Exit gate
Button produces flash, authority cue, and BUSTED cutscene in order.

## Falsifier
Button runs and one stage does not occur.

---


# Completion record — LOOP-001 delivered

Branch `task/LOOP-001-debug-vertical-slice`, cut from **`origin/main` at `bbb2cf5`** (CUT-003's merge, PR #92 — the
three packets this one consumes, `AUTH-005` #90, `PRNK-006` #91 and `CUT-003` #92, are all in that base, so nothing here
stacks on an unmerged branch and the PR base is plain `main`). Code at **`32c7bb0`** — 6 files, **+1134/−10**. This
checkout's *local* `main` ref still lags at `54681ce`, so every diff below is taken against `bbb2cf5`.

## Deliverable

| File | ± | What it is |
| --- | --- | --- |
| `apps/web/src/debug-slice.ts` | +363 new | The harness. `runAlarmAuthorityBustedSlice(handle)` walks five stages — `spawn`, `alarm`+`cue`, `authority`, `busted`+`cutscene`, `resume` — each one live seam plus one read-back, and returns the stages in order, where it stopped, the frames it drove, and a `→`-joined line. `debugSliceSummary(handle)` is that line, which is what `main.ts` wires. Six exported constants (`DEBUG_SLICE_BUSTED_PAYLOAD`, `_REASON`, `_DURATION_MS`, `DEBUG_SLICE_AUTHORITY_STATE`, `DEBUG_SLICE_ALARM_RUNG`, `DEBUG_SLICE_MAX_FRAMES`) so the tests assert the harness's words instead of retyping them |
| `apps/web/src/debug-panel.ts` | +37/−0 | One optional control-seam (`runSlice?(): string`) and one row (`addSliceRow`, mounted after the authority row): label `loop → busted`, a single `run` button, no field — the slice takes nothing. The outcome span prints the harness's sentence verbatim |
| `apps/web/src/main.ts` | +5/−0 | `runSlice: (): string => debugSliceSummary(handle)` inside `debugPanelControlsFor`, beside the two seams it is shaped like. Nothing is ordered or decided here |
| `apps/web/src/boot.ts` | +14/−1 | `GameHandle.spawnPlacement: SpawnPlacement` — the interface field, its doc block, the one wiring site in the returned handle, and the type on the existing `boot-spawn` import. `boot()` already resolved this pose and kept only its sentence for the `spawn:` report line; the harness needed the value |
| `apps/web/src/debug-panel.test.ts` | +119/−9 | The panel's fake gains `runSlice` (plus a `noSlice` mount and a `withoutSliceSeam` view); three new cases; the file's row inventory moves 4 → 5 |
| `test/debug-loop-slice.test.ts` | +596 new | The exit gate: one booted game, eight cases, the button clicked through `debugSliceSummary` — the same function the row calls |

`git diff --name-only bbb2cf5...HEAD` lists exactly those six paths. Zero bytes moved on `packages/shared/**`,
`packages/game-core/**`, `packages/cutscene/**`, `packages/render-three/**`, `apps/web/src/cutscene-trigger.ts`,
`apps/web/src/prank-authority-link.ts`, `apps/web/src/fire-alarm-wiring.ts`, `apps/web/src/boot-spawn.ts`,
`apps/web/src/cutscene-screen.ts`, `apps/web/src/styles.css`, `apps/web/index.html`, `content/**` and `docs/context/**`.

## Exit gate — as met

The gate as issued: *"the button produces the flash, an authority cue, and the BUSTED cutscene, in that order, without
further input."* All four clauses are asserted by one case in `test/debug-loop-slice.test.ts` — *"walks the alarm, the
cue, the catch and the way back from one click"* (`:339`) — against one `boot()`ed app after ten frames of ordinary
simulation, with **one** call to `debugSliceSummary` and no other input after it:

- **the flash** — the `prank.effect` wash layer is read through `prankEffectFlashState`, the same surface
  `test/fire-alarm-visible-effect.test.ts` reads, and it is the alarm's own colour for `FIRE_ALARM_FLASH_EFFECT_ID`;
- **an authority cue** — `handle.debugAuthorityState()` reports the `suspicious` rung the alarm bought, *before* stage
  three forces anything, which is the order clause a naive test would get wrong;
- **the BUSTED cutscene** — `handle.cutscene.current === PAUSE_CATCH` with `simulationPaused === true`, reached by
  emitting `busted.started` on the game's own bus, never by `cutscene.request()`;
- **in that order** — the rig records each of the four event names in arrival order on one bus, and the assertion
  compares that timeline as an ordered sequence, so alarm → cue → busted is measured, not four independent facts;
- **without further input** — the beat is then driven out on its authored timeline (`pause_catch`'s last step is
  `resumeGame`) to `current === null && !simulationPaused`, with no `skip()` call in that case.

## Falsifier — as covered

*"The button runs and one of the three stages does not occur."* The harness reports a stage that did not occur as a
stop, in words, and five of the eight cases are the failure branches: `:449` presses twice into the alarm's cooldown and
gets `stoppedAt: "alarm"` with a three-clause line; `:472` removes the trigger's listener and gets *"refused:
busted.started reached no listener"* rather than a cutscene that silently never started; `:516` withholds the alarm's
claim and gets the `cue stalled` line naming which wall it hit; `:533` drives a handle with no loop and gets `no_loop`
instead of a hang; `:545` ships a beat that never retires and gets it out through the manager's own `skip()`, labelled
as such on the line. `:492` covers the older-build case where a seam is absent entirely.

## Design decisions

- **L-1 — a caller of seams, never a second owner of a rule.** `debug-slice.ts` imports no `@rbr2/game-core`, owns no
  bus, no DOM and no frame source, and reads only surfaces the screen already reads (`debugAuthorityState`,
  `cutscene.current`, `cutscene.simulationPaused`). Every stage is a call into something `boot.ts` already publishes.
- **L-2 — the catch is emitted, not manufactured.** The slice publishes `busted.started`; it never constructs an
  authority machine and never calls a catch system. That is the spec's own wording ("emits the catch / BUSTED signal"),
  and it deliberately leaves CUT-003's F-1 — nothing in `apps/**` constructs an authority — where it belongs: a debug
  button is not where the origin of a real catch gets decided. Because `emit` returns nothing, the stage reports
  `handle.bus.listenerCount("busted.started")` beside it, so the wave's known gap prints as a fact instead of looking
  like a cutscene that failed.
- **L-3 — the forced cue is `chase`, and it lands last.** `chase` is the one authority state the shell paints into the
  world as well as on the chip (`applyAuthorityWorldCue`), which is what "advanced to the cue" means to someone watching
  the screen; it is already a word the panel's authority row offers, so the slice adds no state a developer cannot ask
  for by hand. Forcing it *after* reading the alarm's own claim is what lets stage one report the alarm's `suspicious`
  rung rather than stage three's leftover — `authorityReport`'s precedence is panel-force > alarm > machine. Forced,
  never transitioned: D-803 / CR-7-1 forbid a debug click making a chase happen.
- **L-4 — frames come from the game's own loop.** `driveUntil` calls `handle.loop.pump(handle.loop.fixedStepMs)` — the
  same pair `test/prank-authority-link.test.ts`'s `runUntil` drives with — under a 600-frame budget
  (`DEBUG_SLICE_MAX_FRAMES`, ten seconds at 60 Hz). A budget, not a timeout: a stage that never answers is the only
  failure mode worth bounding, and a build that hits the ceiling has a broken seam, not a slow one. A handle with no
  loop is a `no_loop` stall in words rather than a hang.
- **L-5 — the beat is run out, not skipped at the first card.** `pause_catch`'s authored timeline ends in `resumeGame`,
  so driving to the end proves the hand-back as well as the hand-off and leaves the world playable — the difference
  between a control that can be pressed twice and one that cannot. `skip()` survives only as the exit for a build that
  never gets there, and the printed line says which build took it.
- **L-6 — `boot.ts` publishes the pose instead of the harness re-resolving one.** The brief allowed "one wiring site if
  needed"; what was needed is `SpawnPlacement`, the value PLY-008's resolver produced while `boot()` kept only its
  sentence. A second resolver would be a second chance to disagree with the pack and with the `spawn:` report line. The
  field is required — every handle this shell returns has one — and nothing else in the repo hand-builds a `GameHandle`:
  typecheck over 16 projects plus `tsconfig.tests.json` is exit 0 on a six-file diff.
- **L-7 — the panel keeps its rule of importing nothing.** It is given one optional callable, not a list of seams to
  orchestrate, and it prints whatever sentence comes back. A build with no `runSlice` gets a row that says
  `loop slice not wired` at mount and `loop: no slice wired on this build` on click — the absent-seam idiom the authority
  pair already uses, so a missing harness never looks like a slice that failed.

## As-built deviations from the issued path list

1. **`apps/web/src/main.ts` (not in the issued list)** — the panel's controls are composed in `debugPanelControlsFor`,
   which lives in `main.ts`, not in `boot.ts`. The brief's "boot.ts (one wiring site if needed)" assumed the wiring sat
   in boot; it does not, and boot's handle has no reason to know the panel exists.
2. **`test/debug-loop-slice.test.ts` (new, 596 lines, 8 cases)** — the packet issued no test path, but its exit gate is
   an ordering property across three subsystems and its falsifier is only visible from a single caller. It runs under
   `pnpm test:integration` with no config edit (`vitest.integration.config.ts` already includes `test/**/*.test.ts`).
3. **`apps/web/src/debug-panel.test.ts` (+119/−9)** — the panel gained its fifth row, so this file's row inventory and
   its four-row expectations had to move; the rest of the additions are the three cases and the fake's `runSlice`. No
   existing case was removed or re-worded beyond those counts.
4. **`boot.ts` is +14/−1 across three sites, not one** — interface field, its doc block, the wiring site, plus a `type`
   on an existing import. Declared rather than folded in, because "one wiring site" was the allowance.
5. **No `e2e/smoke.spec.ts` case was added.** The packet issued no e2e path, and the button's value is a developer
   reading one line in a browser; the Playwright suite passes (25 cases across the two invocations below) and proves the
   boot path the harness rides on, not the click. Browser evidence is owed by a human — see the DoD.

## Verification record

Read off this branch's tree at `32c7bb0`. Captures went to `/tmp` per AGENTS §4; the quoted lines are the evidence, the
paths are not.

| Gate | Command | Result that was observed |
| --- | --- | --- |
| Unit — the panel's own file | `pnpm exec vitest run --config vitest.config.ts apps/web/src/debug-panel.test.ts` | **pass** — 1 file / **43 tests** (40 inherited + this row's 3), exit 0 |
| Unit — full | `pnpm test` | **pass** — `Test Files 100 passed (100)`, `Tests 2424 passed (2424)` (CUT-003's 100 / 2,421 plus 3 in one file), exit 0 |
| Integration — the new file | `pnpm exec vitest run --config vitest.integration.config.ts test/debug-loop-slice.test.ts` | **pass** — 1 file / **8 tests**, exit 0 |
| Integration — full | `pnpm test:integration` | **pass** — `Test Files 27 passed (27)`, `Tests 180 passed (180)` (CUT-003's 26 / 172 plus this row's 1 file / 8 tests); the alarm, authority-link, catch→BUSTED and pause-catch files this row leans on all pass inside it, unedited |
| e2e — boot + gameplay smoke | `pnpm exec playwright test e2e/smoke.spec.ts` | **pass** — `8 passed (16.5s)`, exit 0 |
| e2e — the rest of the browser suite | `pnpm exec playwright test e2e/visual-smoke.spec.ts e2e/character-assets.spec.ts e2e/designer-smoke.spec.ts` | **pass** — `17 passed (1.7m)`, exit 0 |
| Lint | `pnpm lint` | **pass** — exit 0 |
| Typecheck — workspaces + tests | `pnpm typecheck` | **pass** — exit 0 (16 workspace projects, then `tsconfig.tests.json`) |
| Content | `pnpm content:validate` | **pass** — 16 files / 528 records / **0 errors** / 3 warnings, exit 0; the three are the inherited `vfx.steam_burst`, `vfx.stink_cloud` and `item.bottle_rocket` ones, and no content file is in this diff |
| Assets | `pnpm assets:validate` | **pass** — 1 manifest / 5 entries / 0 errors / 0 warnings, exit 0 |
| Build | `pnpm build` | **pass** — `✓ built in 5.11s`, exit 0; the pre-existing ">500 kB chunk" warning is untouched |
| Container build | `pnpm docker:build` | **not run** — no packaging file is in the diff |
| `docs/packets/LOG.md` | — | **not written** — see F-2 |

## Findings

**F-1 — the slice proves the seam and still cannot prove the browser. (product gap, inherited from CUT-003 F-1)**
The harness emits `busted.started` because nothing in `apps/**` constructs an authority machine, so the button answers
"do the alarm, the cue and the trigger compose in one running game?" and does **not** answer "can a player be caught?".
The printed line carries `→ N trigger(s)` precisely so the dormant case stays visible rather than implied. CUT-003's F-1
stands unchanged, and the route it lands on (`apps/web/src/boot.ts`, a shared surface) still needs a change request.

**F-2 — the delivery log is still unwritten. (docs)**
CUT-003's Notes 9 records that `docs/packets/LOG.md` stopped being kept somewhere around Wave 7 and that Wave 8's merged
rows are absent from it. This row added no entry: the file was not issued to the packet, and whether the convention is
still live is CUT-003's open question — this row would rather leave it untouched than half-write it.

**F-3 — the panel row is now the only place the sequence is knowable. (handover)**
`loop → busted` prints a sentence whose clause names are produced in `debug-slice.ts` (`spawn`, `alarm`, `cue`,
`authority`, `busted`, `cutscene`, `resume`, plus the `… stalled` variants). If a stage is renamed there,
`test/debug-loop-slice.test.ts:434` asserts the clause order and `debug-panel.test.ts` asserts the printed line — both
will say so. Whoever restyles the panel should leave that row's outcome span intact: the line is long by design, and the
line **is** the deliverable.

## Definition of done


- [x] lint — `pnpm lint` exit 0.
- [x] typecheck — `pnpm typecheck` exit 0 (16 projects + `tsconfig.tests.json`).
- [x] tests added and passing — 3 new panel cases (40 → 43) and 8 new integration cases in one new file; full unit
  **100 files / 2,424**, full integration **27 files / 180**, both exit 0.
- [x] content validation passes where content changed — no content file changed; `pnpm content:validate` exit 0 anyway.
- [x] assets validation passes where assets changed — no asset changed; `pnpm assets:validate` exit 0 anyway.
- [x] build passes — `pnpm build` exit 0 (`✓ built in 5.11s`).
- [ ] container build passes where packaging changed — **not run**: no packaging file in the diff.
- [x] Playwright smoke passes where boot changed — `e2e/smoke.spec.ts` **8 passed**, the rest of the browser suite
  **17 passed**, both exit 0. `boot.ts` changed only by publishing a value it had already resolved.
- [x] debug labels / inspector hooks for new interactables and entities — n/a: no new interactable or entity; the new
  surface **is** the debug hook, and it answers in words on a build that has no harness.
- [x] docs updated — this record plus the `PACKETS.md` row. No `docs/context/**` file needed changing and none was
  touched; no canon invented (`D-901`, `D-905` and `D-803`/CR-7-1 are cited, not restated).
- [ ] smoke screenshot / video attached — **owed by a human**: an agent cannot attach images or clips (08:178). What to
  look for: open the panel, press `run` on the `loop → busted` row, and watch the hallway flash, the authority cue
  change, and the BUSTED card go up and come down by itself while the row prints one `→`-joined line whose last clause
  is `frames driven: N`. If the cutscene had to be skipped out of, the line says so — that difference is the one worth
  reading.
- [x] no-touch paths untouched — `packages/shared/**`, `packages/game-core/**`, `packages/cutscene/**`,
  `apps/web/src/cutscene-trigger.ts`, `apps/web/src/prank-authority-link.ts`, `apps/web/src/styles.css`, `content/**`:
  all zero.
- [x] no new canon invented — one shell-local harness, one optional panel seam, one published field on a shell-owned
  interface. No new event, no contract change, no shared type.
