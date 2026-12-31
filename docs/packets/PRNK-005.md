# TASK PACKET: PRNK-005 — Visible prank effect

## Packet ID
PRNK-005

## Workstream
Architecture (`apps/web`)

## Objective
Make `prank.fire_alarm` produce a visible, named effect that does not require reading logs. The
debug panel fire button and the in-game prompt must share the effect.

## Owned files / paths
- `apps/web/src/fire-alarm-wiring.ts` and/or `apps/web/src/prank-wiring.ts`
- A small new module under `apps/web/src/` if a clean split is clearer
- Debug panel fire button (extends DEV-001)
- `docs/packets/PRNK-005.md`
- `PACKETS.md` (this row)

## No-touch files / paths
- `packages/game-core/src/pranks/**`
- `packages/shared/**`
- `packages/content/json/pranks/**` (do not add effect-step ids)

## Context docs to read
- Required: `docs/ws7/01_sequence.md` (PRNK-005 section)
- Also: `docs/context/04_PRANKS_AND_STUNTS.md`, `docs/packets/DEV-001.md`

## Canon references
- D-305, D-306 (alarm is detected, source unknown)
- D-802 (no new start path)

## Contracts consumed
- Prank executor effect-stage signal (existing)
- Existing fire-alarm blink wiring

## Contracts produced or changed
- One named effect constant and its trigger. No shared-contract change.

## Content IDs touched
- Consumes `prank.fire_alarm`. Does not author new records.

## Design notes
See `docs/ws7/01_sequence.md` PRNK-005 section. Pick one effect (flash, subtitle, or prop highlight).
Do not implement all three.

## Exit gate
Panel fire produces the effect. A test asserts the effect is requested on the alarm's effect stage.

## Falsifier
Heat/score change and nothing else on screen does.
Heat/score change and nothing else on screen does.

## Verification record (2026-12-30; node v24.22.1 under `~/.local/share/fnm`, `pnpm` on PATH — every command below is
the repo's own script or the binary inside it, and that is exactly what each row claims)

Branch `task/PRNK-005-visible-prank-effect`, cut from **`origin/main` at `2435180`** — AUTH-004's merge, PR **#85**,
`origin/main`'s tip at cut time, so nothing here stacks on an unmerged branch and the PR base is plain **`main`**. Code
is at **`1c255ef`** (7 files, +1,038/−11), the branch's only code commit, with these records and the tracker row in the
docs commit on top of it. `git show --stat 1c255ef` moves three new files (`prank-effect-flash.ts` 214 lines,
`prank-effect-flash.test.ts` 177, `test/fire-alarm-visible-effect.test.ts` 354) and four edited ones
(`fire-alarm-wiring.ts` +87, `fire-alarm-wiring.test.ts` +159, `main.ts` +33, `boot.ts` +25). `boot.ts`, `main.ts` and
`test/**` are not on this packet's owned list — that is **F-1**, declared below.

| Gate | Command as run | Result |
| --- | --- | --- |
| Focused unit | `pnpm vitest run --config vitest.config.ts apps/web/src/prank-effect-flash.test.ts apps/web/src/fire-alarm-wiring.test.ts apps/web/src/boot.test.ts` | **3 files / 161 passed**, exit **0** (`prank-effect-flash.test.ts` **11** new · `fire-alarm-wiring.test.ts` **43**, of which 6 new · `boot.test.ts` **107** green with **zero assertions edited**) |
| Full unit project | `pnpm test` → `vitest run --config vitest.config.ts` | **98 files / 2,350 passed**, exit **0** — AUTH-004's 97 / 2,333 plus this row's **+1 file / +17 tests**, no other case moved |
| Focused integration | `pnpm vitest run --config vitest.integration.config.ts test/fire-alarm-visible-effect.test.ts test/fire-alarm-blink.test.ts` | **2 files / 8 passed**, exit **0** (PRNK-005's 4, plus PRNK-003's 4 in the blink file, untouched) |
| Full integration | `pnpm test:integration` → `vitest run --config vitest.integration.config.ts` | **24 files / 161 passed**, exit **0** — AUTH-004's 23 / 157 plus this row's 4 |
| Lint | `pnpm lint` → `eslint .` | exit **0** |
| Typecheck, all projects + root test project | `pnpm typecheck` → `pnpm -r typecheck && pnpm typecheck:root` | exit **0** |
| Content validation | `pnpm content:validate` | exit **0** — 16 files / **528 records** / 0 errors / **3 warnings**, the inherited trio (`vfx.steam_burst`, `vfx.stink_cloud`, `item.bottle_rocket`); no content record moved |
| Asset manifest | `pnpm assets:validate` | exit **0** — 1 manifest / 5 entries / 0 errors / 0 warnings |
| Web build | `pnpm build` → `pnpm assets:sync && pnpm --filter @rbr2/web build` | exit **0**, `✓ built in 7.13s` |
| Playwright browser suite | `pnpm test:e2e` → `playwright test` | **26 passed (2.1 m)**, exit **0** — the layer mounts on every booting page and nothing regressed, but **no spec asserts the wash**: **F-6** |

## What shipped

- `apps/web/src/prank-effect-flash.ts` (new, 214 lines) — the effect and the layer it is painted on, and nothing else.
  `FIRE_ALARM_FLASH_EFFECT_ID = "prank_effect.fire_alarm_flash"` and `FIRE_ALARM_FLASH_MS = 300` are the two names the
  packet asks for; `PRANK_EFFECT_FLASH_COLOURS` keys a colour per effect id with
  `PRANK_EFFECT_FLASH_FALLBACK_COLOUR = "#f8fafc"` behind `prankEffectFlashColour(effectId)`, so a second prank naming
  itself gets a wash without anyone editing this file. `stylePrankEffectFlashLayer` puts the sheet up (fixed, inset 0,
  z-index 60, `pointer-events: none`, opacity 0), `showPrankEffectFlash` / `hidePrankEffectFlash` move it between
  `PRANK_EFFECT_FLASH_PEAK_OPACITY` and `PRANK_EFFECT_FLASH_DARK_OPACITY` and stamp `dataset.prankEffectId`, and
  `prankEffectFlashState` reads the layer back — which is how a test asserts a wash rather than a call.
  `createPrankEffectFlashPort(layer, { report })` is the seam handed to the wiring: it wraps every DOM touch, so a
  layer that throws is **reported** through `reportDegradation` rather than thrown into the frame loop.
- `apps/web/src/fire-alarm-wiring.ts` (+87) — the ring gains a third member, and this file owns **when** it is up:
  `FireAlarmWiringOptions.flash` / `.flashDurationMs` (default `FIRE_ALARM_FLASH_MS`), `FireAlarmStatus.flashing` /
  `.flashRequests` for the panel and the tests, `requestFlash()` called from `start()` beside the lamp and the bell,
  `endFlash()` from the flash boundary in `update(deltaMs)`, from `finish()` and from `dispose()`. The window advances
  on the shell's game-time delta, never a wall clock — a 300 ms wash timed off `performance.now()` would expire under a
  cutscene that is still holding the bell. A pull landing inside a live wash **extends the window** from that pull
  rather than raising a second one, and does not count again, because `start()` is already reached twice for one pull.
- `apps/web/src/boot.ts` (+25) — `BootOptions.prankEffectRoot?: HTMLElement`, and `boot()` builds the port **only when
  a root arrives**, then passes it as `subscribeFireAlarm({ flash })`. No element means no port, and the alarm keeps
  its lamp, its bell and its heat gate exactly as before — which is what lets the unit project keep booting in
  `environment: "node"`.
- `apps/web/src/main.ts` (+33) — `mountPrankEffectFlashLayer()`: idempotent by the `data-prank-effect-flash-layer`
  marker, `aria-hidden`, appended **before** `boot()` for `mountAuthorityCue`'s reason (an alarm pulled on the opening
  beat must have something to paint on), and handed over as `prankEffectRoot`. `index.html` and `styles.css` untouched.

**The exit gate is decided by there being one route, not by a test that hopes.** The panel's fire button
(`debug-panel.ts` → `DebugPanelControls.firePrank` → `main.ts` → `handle.debugFirePrank`) and the in-game prompt
(`InteractionPromptSystem` → the `interact` edge → `prank-wiring.ts` → `PrankExecutor.start`) both end at the same
`prank.effect` publish, and `FireAlarmWiring` is the only listener that flashes.
`test/fire-alarm-visible-effect.test.ts` then asserts the outcome, not the plumbing: the same effect id, on the same
element, from both doors.
element, from both doors.

## Cases added, and what each exists to catch

- `apps/web/src/prank-effect-flash.test.ts` (11, in four nested describes) — the effect's name is a sentence a person
  can say and a constant a later packet can swap; an effect the colour table has never heard still raises a wash, in the
  fallback colour, **and keeps its own name** on the layer, so a new prank is visible before it is styled; the alarm
  gets its own colour rather than the fallback; the layer is laid as a click-through sheet over the whole viewport and
  dark to start — a wash that ate clicks or shipped lit would break the app on boot; `show` raises peak opacity and
  names the effect, `hide` puts it down and survives being asked twice, and `prankEffectFlashState` reads back both
  directions; the port drives the layer end to end; **a layer whose setter throws is reported, not thrown**, because
  the caller is the frame loop; and a port built with no `report` stays quiet instead of crashing on its own error path.
- `apps/web/src/fire-alarm-wiring.test.ts` (+6, now 43) — the wash rises on the pull and comes down on the **shipped
  300 ms** window, so retuning `FIRE_ALARM_FLASH_MS` has to be a deliberate edit; a pull that reaches `start` twice
  costs **one** wash; the wash comes down when the ring ends early or the alarm is silenced mid-ring; the wiring still
  rings with no flash layer at all and claims no wash it had nowhere to paint (`flashing` false, `flashRequests` 0); the
  named wash rises for the one `prank.effect` event **both** fire routes publish and not for another prank's; and
  `detach()` puts the wash down with the subscription, so a boot teardown cannot strand a lit frame.
- `test/fire-alarm-visible-effect.test.ts` (new, 4) — pulling the station in a booted hallway paints the named wash
  across the frame; the wash holds for its window and then stays down for the rest of the ten-second ring, because a
  flash that rode the whole ring is a different and worse effect; **the debug panel's own seam raises the same named wash
  on the same element**, with no frame driven between the call and the assertion since `debugFirePrank` drains the run
  inside itself; and a boot handed no layer still alarms — lamp, bell and heat unchanged — which is the regression this
  packet could have introduced, and the reason `prankEffectRoot` is optional.

## Findings

- **F-1 (deviation, declared)**: this packet's owned list names the alarm/prank wiring, "a small new module under
  `apps/web/src/`", the panel's fire button and the two docs paths. The diff also touches `apps/web/src/boot.ts`,
  `apps/web/src/main.ts` and a new file under `test/`. The exit gate is that the panel button and the in-game prompt
  produce **the same** effect, and the only place a shared DOM layer can be mounted and handed to both routes is
  `main.ts` → `BootOptions` → `boot()`; the "small new module" clause is what `prank-effect-flash.ts` satisfies, and the
  new integration file is the only rig that boots both doors. `debug-panel.ts` was **not** touched — DEV-001's `fire`
  button already routes through `handle.debugFirePrank`, and a second button would have created the second effect path
  the sequence forbids (`docs/ws7/01_sequence.md:143-144`). No file under `packages/shared/**`,
  `packages/game-core/src/pranks/**` or `packages/content/json/pranks/**` moved, and neither `index.html` nor
  `styles.css` did.
- **F-2 (citation corrected, flagged not decided — 08:388)**: this packet's Canon list is D-305 / D-306 / D-802, and
  `docs/ws7/00_decisions.md:31` reads **D-804 — "Existing glTF is the visual path when present"**, which is `VIS-001`'s
  decision, not this row's. The effect choice therefore carries no decision number, so every comment in the new code
  cites `docs/ws7/01_sequence.md:134-145` (the "pick one, do not do all" block) or D-813 (shared-interface ownership)
  rather than D-804. Flagged so the wave's decision list is not later read as endorsing the flash.
- **F-3**: the flash's length is the shell's, not content's. `docs/ws7/01_sequence.md:138` sets the band at 200–400 ms
  and `FIRE_ALARM_FLASH_MS = 300` sits in it; a grep of `packages/content/json` finds no duration field on any prank
  record, so the number lives in the named constant with `FireAlarmWiringOptions.flashDurationMs` as the per-caller
  override. Letting content author effect timing is a `packages/shared/**` record change — Architecture's (D-813) — and
  this row deliberately did not open it.
- **F-4**: the wash is a bounded effect keyed to the alarm, not a per-prank system. `prank-effect-flash.ts` is generic
  (colour by effect id, one mounted layer, `show(id)` / `hide()`), but its only caller is `FireAlarmWiring`. Another
  prank that wants a wash needs a seam in its own wiring — most plausibly `prank-wiring.ts`, PRNK-004's file — and that
  shape is that owner's call, not this row's.
- **F-5**: nothing is registered. No `FixedLoopSystem`, no new bus subscription, no handle field, no shared type; the
  flash rides the pump PRNK-003 already owns. `boot.test.ts`'s 107 cases are green with zero assertions edited, which is
  the check that the fixed loop still holds the same systems.
- **F-6 (open — this is the packet's own clause)**: the browser suite passes 26/26 with the layer mounted on every
  booting page, but **no Playwright spec asserts the wash**, so "visible, and not something you read out of a log" is
  carried by jsdom-level assertions rather than by eyes. Screenshots and video cannot be attached by an agent (08:178).
  The pass that closes it: load the page with `?debug=1`, press the panel's `fire` button, and watch the frame wash for
  ~300 ms while the prop blinks and the bell holds; then walk to the station and pull it for real.
- **F-7**: `handle.debugFirePrank` answers with a sentence (`fired prank.fire_alarm …`) that the panel prints verbatim.
  The integration case asserts that sentence contains `fired <prankId>` **before** it asserts the wash, so a future
  refusal cannot masquerade as a passing flash — but the seam's wording stays DEV-001's to change, and this case moves
  with it.
