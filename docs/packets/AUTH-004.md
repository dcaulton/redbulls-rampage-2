# TASK PACKET: AUTH-004 — Readable authority state

## Packet ID
AUTH-004

## Workstream
Architecture (`apps/web`) with a possible game-core request

## Objective
Make the authority's current state visible on screen and forceable from the debug panel, without
changing how suspicion accrues in normal play.

## Owned files / paths
- `apps/web/src/renderer-setup.ts` (state cue)
- `apps/web/src/boot.ts` (debug force path, if needed)
- Debug panel control strip (extends the surface DEV-001 created)
- `docs/packets/AUTH-004.md`
- `PACKETS.md` (this row)

## No-touch files / paths
- `packages/shared/**`
- `packages/content/**`
- Production transition logic in `packages/game-core/src/authorities/state-machine.ts` (file CR-7-1
  instead of editing it)

## Context docs to read
- Required: `docs/ws7/01_sequence.md` (AUTH-004 section), `docs/ws7/00_decisions.md` (D-803)
- Also: `docs/context/03_CORE_LOOP.md` (authority loop), `docs/packets/DEV-001.md`

## Canon references
- D-307 (state machine), D-803 (readability before polish)

## Contracts consumed
- `handle.patrol.snapshot()` (`live`, `state`, `position`, `entityId`)

## Contracts produced or changed
- None in `packages/shared`. A debug-only force method on the handle is allowed.

## Content IDs touched
- None.

## Design notes
See `docs/ws7/01_sequence.md` AUTH-004 section. Prefer a DOM label or existing renderer marker. Prefer
an existing event or a handle method over a new public API on the state machine.

## Exit gate
Forcing "chase" from the panel updates the on-screen cue. A test covers the force path without a
browser.

## Falsifier
Forcing chase produces no visible difference outside the overlay text.

## Verification record (2026-12-30; node v24.22.1 under `~/.local/share/fnm`; **no `pnpm` on this box**, so every
gate below is the underlying binary run directly, and that is exactly what each row claims)

Branch `task/AUTH-004-readable-authority-state`, cut from **`origin/main` at `676d72a`** — DEV-001's merge, PR #84,
because this packet extends the panel that PR landed. Code is at **`73d8daf`** (7 files, +837/−8), the branch's only code
commit, with these records and the tracker row in the docs commit on top of it.
`git diff --name-only 676d72a 73d8daf` — the code commit alone — moves **7 files**:
the four source files the order names (`renderer-setup.ts`, `boot.ts`, `main.ts`, `debug-panel.ts`), their two
`apps/web` test files, and `test/patrol-boot-render.test.ts` — the last is the deviation, and it is **F-1**.

| Gate | Command as run | Result |
| --- | --- | --- |
| Focused unit | `node_modules/vitest/vitest.mjs run --config vitest.config.ts apps/web/src/boot.test.ts apps/web/src/debug-panel.test.ts apps/web/src/renderer-setup.test.ts` | **3 files / 221 passed** (`boot.test.ts` 107 green with **zero assertions edited** · `renderer-setup.test.ts` 74 · `debug-panel.test.ts` 40) |
| Full unit project | `node_modules/vitest/vitest.mjs run --config vitest.config.ts` | **97 files / 2,333 passed** — DEV-001's 97 / 2,317 plus this row's **+16**, no other case moved |
| Focused integration | `node_modules/vitest/vitest.mjs run --config vitest.integration.config.ts test/patrol-boot-render.test.ts` | **1 file / 8 passed** (AUTH-001's 4 + AUTH-004's 4) |
| Full integration | `node_modules/vitest/vitest.mjs run --config vitest.integration.config.ts` | **23 files / 157 passed** — DEV-001's 23 / 153 plus this row's 4 |
| Typecheck, `apps/web` | `node_modules/typescript/bin/tsc --noEmit -p apps/web/tsconfig.json` | exit **0** |
| Typecheck, root test project | `node_modules/typescript/bin/tsc --noEmit -p tsconfig.tests.json` | exit **0** |
| Lint | `node_modules/eslint/bin/eslint.js .` — the repo's whole `lint` script | exit **0** |
| Content / assets validation | — | **not run**: no content record and no manifest row moved |
| Build / container | — | **not run**: `build` is fronted by `assets:sync`, which starts a server on this box; no `docker` CLI; `deploy/**` untouched |
| Playwright smoke | — | **not run**: no browser runner on this box — **F-4** |

The exit gate's sentence — a developer must tell every state apart on screen — is carried by the
`patrol` / `suspicious` / `chase` / `return` / `idle` / none table in `renderer-setup.ts` (green calm, amber curious,
red hot, blue walk-back, grey machine-idle, zinc empty) and by the forced marker riding on the **word** rather than on
the colour, so a forced state is still the state it mimics. It has **not been eyeballed in a browser** — **F-4**.

## What shipped

- `renderer-setup.ts` (+124) — `AUTHORITY_FORCE_STATES` / `AuthorityForceState` / `isAuthorityForceState`, the
  `AuthorityStateCue` table, `authorityStateCue(state | "idle" | null)`, `authorityEntityLabel(base, state)`, and
  `writeAuthorityCue(root, { state, forced })`. One table for the chip, the render label and the panel.
- `boot.ts` (+160) — one `authorityOverride` variable in the `startGame` closure, read fresh every frame; the
  `debugAuthorityStates` / `debugAuthorityState` / `debugForceAuthorityState` handle seam; the per-frame chip paint;
  the `· forced <state>` suffix on the overlay's `authorities:` segment; `authorityEntityLabel` on the authority
  entity's `debugLabel`.
- `main.ts` (+51) — `mountAuthorityCue()` (F-2) and the three `DebugPanelControls` forwarders plus the
  `authority …` status line, each answering a missing seam in its own words rather than throwing.
- `debug-panel.ts` (+48) — the `authority` row: `state` readout, one button per shell-offered state, one outcome line
  carrying the shell's verdict verbatim; and the `authority ${line}` status join.

## Cases added, and what each exists to catch

- `apps/web/src/renderer-setup.test.ts` (11, in four nested describes) — `isAuthorityForceState` accepts exactly the
  trio and refuses the states the table can *report* but the shell cannot take (`return`, `idle`); `authorityStateCue`
  raises a distinct colour and a word of its own for every state the contract has, gives no-authority-at-all its own
  word and colour, and keeps an unregistered state's own word while falling back to grey rather than to patrol's calm;
  `writeAuthorityCue` paints the word on the colour the table says, adds `· forced` to the word without touching the
  colour, overwrites the previous chip so an empty zone cannot inherit the last zone's monitor, and drops the marker on
  the next paint — which is what makes a force reversible; `authorityEntityLabel` appends the forced state to the label
  the record was drawn with and changes nothing while nobody has pressed a button.
- `apps/web/src/debug-panel.test.ts` (5 in a new `describe`, plus DEV-001's two mounting assertions extended from three
  rows to four) — the row offers the states the shell names and prints the state the shell reports; its buttons come
  from the shell's list, not from a trio written in the panel (a shell offering `return` gains a button with no panel
  edit); a click pushes the state it was told and prints the verdict it got; a `refused:` answer prints as a refusal
  rather than as a state taken; and a handle with no seam at all still gets the row, reading `authority not reported`
  with no button that could only be refused.
- `test/patrol-boot-render.test.ts` (4, **F-1**) — the trio plus `state · id · leg` on one line, and the chip on the
  same state's colour; **forcing `chase` moving the chip, the panel line and the overlay segment while the system's
  own `state` field stays `patrol`, the snapshot's position/leg/turns/speed are unchanged and still advancing, and
  exactly one field of the render descriptor moves** — `debugLabel` `Hall Monitor` → `Hall Monitor · chase` — with one
  authority entity and no `patrol.*` second body; the two refusals kept distinct (`not_an_authority_state (chace)` for
  a typo, and for `return`, versus `no authority on screen (chase)` for an empty zone); and the empty zone reporting
  `none` on chip, row and overlay with the record still at its PLY-005 placement.

## Findings

- **F-1 (deviation, declared)**: `test/patrol-boot-render.test.ts` is AUTH-001's file and is not in this packet's
  owned list. The order's exit gate is a *real* authority reacting to a force; `boot.test.ts`'s default fixture authors
  no `patrol` block, so nothing added there could get past the refusals, and a second bespoke patrol fixture would
  duplicate the rig this file already owns. The four cases are append-only — no AUTH-001 assertion was edited — and the
  rig gained a `CueChip` fake plus `boot({ authorityCueRoot: chip })` so the chip is readable in the same frame as the
  patrol snapshot.
- **F-2 (flagged, not decided — 08:388)**: `main.ts` builds the chip element (`mountAuthorityCue`) rather than
  `index.html`/`styles.css`, following `mountSaveErrorLine`'s precedent for the same reason (D-815: a web-app PR
  touches neither file). The cost is that this chrome is inline-styled and lives in TS; if ARCH-005 moves shell markup
  into `index.html`, this element should travel with it.
- **F-3**: forcing is a report, so the guard is the *reportable* trio rather than "is this a word about authorities".
  `return` — a real `AuthorityState` whose colour the cue table even carries — is therefore refused: nothing downstream
  claims that state until AUTH-002's ladder exists. Widening `AUTHORITY_FORCE_STATES` is then the only edit the panel
  needs, because its row is built from the shell's list rather than written out.
- **F-4**: the visible change has no smoke evidence. This packet is *about* something on screen, and the gates that
  could show it (`pnpm test:e2e`, any browser) are unavailable on this box. The chip's placement, font and z-index are
  asserted nowhere; a human browser pass is what closes the packet's second clause.
- **F-5**: `handle.patrol.state` already fed a `patrol …` status line from DEV-001 and was left alone. This row adds a
  fuller `authority …` line beside it instead of folding the two: `patrol …` answers "is there a route and what is it
  doing", `authority …` answers "who is the authority and what does the shell say it is". Merging them is DEV-001's
  owner's call, not this row's.
- **F-6**: the debug override has no undo. It is a report, so there is nothing to roll back, but there is also no
  "stop forcing" affordance — the panel offers only the three states, so a developer who forces `chase` reloads to get
  the system's own answer back. Whether the row wants a fourth `auto` button is a DEV-001 panel-shape question (that
  row already flags `DebugPanelControls`' shape as inherited by the next three Wave 7 packets), not a call to make here.
