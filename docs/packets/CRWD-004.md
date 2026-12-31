# TASK PACKET: CRWD-004 — Legible crowd presence

## Packet ID
CRWD-004

## Workstream
Architecture (`apps/web`)

## Objective
Make crowd presence legible: the panel reports why the count is what it is, and a non-zero count
corresponds to at least one visible entity.

## Owned files / paths
- `apps/web/src/renderer-setup.ts` (presence cue or entity-path fix)
- Debug panel crowd line (extends DEV-001)
- `docs/packets/CRWD-004.md`
- `PACKETS.md` (this row)

## No-touch files / paths
- `packages/content/json/**` (no new crowd members)
- `packages/game-core/src/crowd/**` unless a one-line read-only helper is unavoidable
- `packages/shared/**`

## Context docs to read
- Required: `docs/ws7/01_sequence.md` (CRWD-004 section)
- Also: `docs/packets/DEV-001.md`

## Canon references
- D-803 (readability before polish)

## Contracts consumed
- `handle.crowd.snapshot()` (`target`, `live`, `members`)

## Contracts produced or changed
- None in shared. Panel text format is shell-local.

## Content IDs touched
- None.

## Design notes
See `docs/ws7/01_sequence.md` CRWD-004 section. Distinguish "none authored", "waiting", and "K of N".

## Exit gate
Panel text matches `snapshot().live`. When `live > 0`, a crowd entity exists.

## Falsifier
Panel count and rendered entities disagree.

---

## Verification record (2026-12-31; node v24.22.1, `pnpm` 12.29.0 on PATH from `~/.local/share/pnpm/bin` — every command
below is the repo's own script or the binary inside it, and each row claims exactly what it measured)

Branch `task/CRWD-004-legible-crowd`, cut from **`origin/main` at `6e56547`** — PRNK-005's merge, PR **#86**, and
`origin/main`'s tip at cut time. `git merge-base origin/main HEAD` = **`6e565477da4ed74ac6f1515a999c4317d3243d10`** =
`origin/main`, so the PR base is plain **`main`** and nothing here stacks on an unmerged branch. Code is at
**`250106c`** (5 files, +628/−45), the branch's **only** code commit, with these records and the tracker row in the docs
commit on top of it. `git diff --name-status origin/main...HEAD` at code-commit time moves exactly those five files:
`apps/web/src/renderer-setup.ts` (+165/−1), `apps/web/src/renderer-setup.test.ts` (+224/−0, **purely additive** — zero
removed lines), `apps/web/src/boot.ts` (+112/−27, across three surfaces), `apps/web/src/main.ts` (+57/−12),
`test/crowd-boot-render.test.ts` (+70/−5). `boot.ts`, `main.ts` and `test/**` are not on this packet's owned list —
that is **DEV-1**, declared below. No file under `packages/content/json/**`, `packages/game-core/src/crowd/**` or
`packages/shared/**` moved, which is what the packet's three no-touch clauses asked for and the content/assets gates
above confirm. The packet's "Contracts produced or changed: **none in shared**" clause holds in the strong reading: the
one contract this row adds, `GameHandle.debugCrowdStatus()`, sits on `GameHandle`, and `GameHandle` is declared at
`apps/web/src/boot.ts:166` — the shell's own type, not `packages/shared/**`.

| Gate | Command as run | Result |
| --- | --- | --- |
| Focused unit | `vitest run --config vitest.config.ts apps/web/src/renderer-setup.test.ts apps/web/src/boot.test.ts` | **2 files / 201 passed**, exit **0** — `renderer-setup.test.ts` **94** (AUTH-004's 74 plus this row's **20**) · `boot.test.ts` **107** green with **zero assertions edited** |
| Full unit project | `pnpm test` → `vitest run --config vitest.config.ts` | **98 files / 2,370 passed**, exit **0** — PRNK-005's 98 / 2,350 plus this row's **+20 tests**, in no new file and with no other case moved |
| Focused integration | `vitest run --config vitest.integration.config.ts test/crowd-boot-render.test.ts` | **1 file / 8 passed**, exit **0** — CRWD-001's 4 + CRWD-003's 2 + this row's **2** |
| Full integration | `pnpm test:integration` → `vitest run --config vitest.integration.config.ts` | **24 files / 163 passed**, exit **0** — PRNK-005's 24 / 161 plus this row's 2 |
| Lint | `pnpm lint` → `eslint .` | exit **0**, no output |
| Typecheck, all projects + root test project | `pnpm typecheck` → `pnpm -r typecheck && pnpm typecheck:root` | exit **0** — 16 projects, plus `tsconfig.tests.json`, which is the project that compiles `test/crowd-boot-render.test.ts` and would have caught a missing `GameHandle.debugCrowdStatus` on a fake handle |
| Content validation | `pnpm content:validate` | exit **0** — 16 files / **528 records** / 0 errors / **3 warnings**, the inherited trio (`vfx.steam_burst`, `vfx.stink_cloud`, `item.bottle_rocket`); no content record moved |
| Asset manifest | `pnpm assets:validate` | exit **0** — 1 manifest / 5 entries / 0 errors / 0 warnings |
| Web build | `pnpm build` → `pnpm assets:sync && pnpm --filter @rbr2/web build` | exit **0**, `✓ built in 5.86s` |
| Playwright browser suite | `pnpm test:e2e` → `playwright test` | **26 passed (1.9 m)**, exit **0** — `mountCrowdCue()` runs on every booting page and nothing regressed, but **no spec asserts the chip**: **F-4** |
| `pnpm docker:build` | — | **not run** — no `docker` daemon here, `deploy/**` untouched |

## What shipped

**One rule, one wording** — `apps/web/src/renderer-setup.ts` (+165/−1), placed after `crowdCharacterEntities` and before
the authority readers, so the crowd's surfaces are read in the order they are painted:

- `CrowdPresenceVerdict` = `"none-authored" | "waiting" | "present"` — the packet's three answers, and only three.
- `CrowdPresenceFacts` — `authored`, `zoneId`, `live`, `target`, plus the optional `distinctBodyCount` / `bumpCount` the
  CRWD-002 and CRWD-003 suffixes read. The four numbers are `CrowdSystem#snapshot()`'s fields passed through untouched:
  the line is never allowed to count, only to word. `authored` and `zoneId` come from the source `boot.ts` resolved,
  because the snapshot cannot carry them — its `target` reads `0` both for "this zone authors no crowd" and for "this
  zone authored nobody".
- `crowdPresenceVerdict(facts)` — counted members outrank the reason a zone is empty, so `live > 0` is `present` first;
  `!authored || target <= 0` is `none-authored`; anything else is `waiting`.
- `crowdPresenceLine(facts)` — the single string every readout prints: `none authored for zone.hallway_north_1`,
  `0 of 6 (waiting)`, `2 of 6 · 3 bodies · 1 bumps`. CRWD-002's bodies and CRWD-003's bumps suffixes moved here
  verbatim, still suppressed at zero, with bodies additionally gated on `present` because a crowd of nothing is wearing
  nothing.
- `CrowdCueState` = `"present" | "missing" | "waiting" | "none"`, `CrowdCueFacts` = `{ presence, drawnCount }` and
  `crowdCueState(facts)` — **the cross-check itself**: a `present` verdict with zero drawn is `"missing"`, the state that
  cannot happen and says so in red, naming the count it is contradicted by (`crowd ×0 of 4`).
- `CROWD_CUE_COLOURS` (green `#79d996` / red `#c2361f` / amber `#f6c344` / grey `#2a2a2a`) and
  `writeCrowdCue(root, facts)` — structurally `writeAuthorityCue`: state, then text, then the same two style properties
  in the same camelCase house style (`style.color`, `style.background`), writing a root it is handed rather than owning
  one.

**The three surfaces, one fact set** — `apps/web/src/boot.ts` (+112/−27):

- `crowdAuthored = crowdSource !== null` (line 1849): "authored" is answered by the block the boot resolved, never by
  `snapshot().target`, which is what keeps *no crowd authored* distinct from *crowd authored but nobody arrived*. The
  boot-line at 1832 still separates those two in prose.
- `crowdPresenceFacts()` (1869) is the one builder feeding all three readouts; `crowdDrawnCount` (1860, written at 2685)
  is `crowdEntities.length` — the length of the very array the `createOrUpdateEntity` loop above it iterates, so the
  renderer-side evidence is the descriptor list the frame was handed, not a second opinion from the sim.
- The `crowd:` overlay segment (2369) is now **unconditional** through `withOverlaySegment`, printing
  `crowd: ${crowdPresenceLine(...)}`: `none authored` is a fact about the stage, not an absence to hide.
- `paintCrowdCue()` (1889) rides `renderOverlay` beside `paintAuthorityCue()` (2477), and no-ops without a root, so a
  `crowdCueRoot`-less boot (`environment: "node"`, and every existing test) is exactly as it was.
- `GameHandle.debugCrowdStatus(): string` (283, implemented at 2550) returns the line, so `main.ts` cannot word the
  crowd a second way; `BootOptions.crowdCueRoot?: HTMLElement` (528) is the mounted chip's seam.

**The shell** — `apps/web/src/main.ts` (+57/−12): `mountCrowdCue()` (140) creates `#crowd-cue` idempotently —
`aria-hidden` rather than `aria-live`, `pointer-events: none`, `top: 28px` under the authority chip at `top: 0`,
`zIndex: 74` under its `75` — because `index.html` and `styles.css` are ARCH-005's owned paths (D-815), and hands it to
`boot()` as `crowdCueRoot` (364). The panel's crowd status line (298) is now `` `crowd: ${handle.debugCrowdStatus()}` ``
rather than `main.ts` formatting `handle.crowd.snapshot()` beside it. `apps/web/src/debug-panel.ts` is **not** touched:
DEV-001's row prints whatever the shell hands it, and a second formatting site there is precisely the drift this packet
exists to delete.

**The exit gate** is decided in `test/crowd-boot-render.test.ts` (+70/−5), in a new `describe` for this packet: on a real
boot of the shipped crowd zone, the `crowd.*` descriptors sliced off the mock renderer's calls for one frame are counted
**from the writes themselves** and asserted equal to `snapshot().live`; the chip is asserted to print `crowd ×<live>` on
green `#79d996`; and `` `crowd: ${handle.debugCrowdStatus()}` `` is asserted to be **the overlay's own segment**,
character for character. A second case boots the no-crowd zone and asserts the chip wears grey `#2a2a2a` — never the
tripwire colour — while `debugCrowdStatus()` reads `none authored for zone.crowd_stage`.

## Cases added, and what each exists to catch

`apps/web/src/renderer-setup.test.ts` **+20** (AUTH-004's 74 unchanged; the file's diff has **zero removed lines**):

| Group (cases) | Exists to catch |
| --- | --- |
| `crowdPresenceVerdict` (2) — the three zeroes told apart (no block / a block wanting nobody / a block wanting a crowd not yet arrived), and a body standing in the zone reading as a crowd whatever the block asked for | the packet's premise: one string doing triple duty, and a reading that lets a stale `target` erase a crowd standing on screen |
| `crowdPresenceLine` (5) — each of the three forms, the `· N bodies` and `· N bumps` suffixes only while there are some to name, the count printed unchanged from the snapshot, and the zone named in the `none authored` form | `crowd 0 of 0` coming back; a zero counter reading as a fault; an empty readout that names nobody; a surface quietly substituting its own tally |
| `crowdCueState` (5) — the four states, `missing` only when `live > 0` with nothing drawn, `drawnCount: null` reading as zero drawn, and more drawn than live reading as the frame it is rather than a fault | the falsifier silently passing: a chip that echoes the sim could never report a crowd that is not being drawn |
| the cue's text (3) — `crowd ×N` while the crowd is on screen, `crowd ×0 of N` beside the count it cannot see when the cross-check trips, and the state's name instead of a number when there is nothing to count | the red chip being vague about the size of the disagreement; a zero printed where a state word belongs |
| `writeCrowdCue` (5) — text and both colours per state, red painted for the tripwire and red alone, the two quiet states on the quiet colours, a paint overwriting the previous claim, and a repeat paint not drifting | a cue that changes colour but not word (or the reverse), and a per-frame writer leaving stale state on a chip that outlives the crowd it described |

`test/crowd-boot-render.test.ts` **+2**, the two cases described above. The file's CRWD-001 case that asserted an
**absent** crowd row for a no-crowd zone moved to `crowd: none authored for zone.crowd_stage` — **DEV-2** below.

## Deviations from the packet

| ID | Deviation | Why it was this way |
| --- | --- | --- |
| **DEV-1** | Owned paths name `renderer-setup.ts`, the debug panel crowd line (extending DEV-001) and the two docs paths; the commit also moves `apps/web/src/boot.ts`, `apps/web/src/main.ts` and `test/crowd-boot-render.test.ts` | The packet's requirement is that the *same* wording appear in chip, panel row and overlay. Only `boot()`'s closure knows both facts the wording needs — `crowdSource` (was a crowd authored?) and the descriptor array (what was drawn?) — so the facts are built there and the wording lives in `renderer-setup.ts`. `main.ts` must mount the chip because `index.html`/`styles.css` are Architecture's (D-815), and it is also where DEV-001's status lines are assembled. `debug-panel.ts` deliberately **not** touched: its row prints the shell's string, and a second formatting site there is the drift this packet exists to delete |
| **DEV-2** | CRWD-001's integration expectation changed: `crowdSegment(rig.overlay)` was `""` for the no-crowd zone and is now `crowd: none authored for zone.crowd_stage` | That assertion asserted the absence this packet removes. CRWD-001's reasoning — "`crowd: 0 of 0` would imply a spawner had run and found the zone empty" — is honoured by printing a sentence instead of a count, not by hiding the row |
| **DEV-3** | One stray blank line removed in `renderer-setup.ts`, in the hunk anchored at `:530` (a double blank ahead of the `crowdCharacterEntities` doc block) | An artifact of where this section lands. Disclosed rather than folded in silently — it is the commit's only deletion in that file |
| **DEV-4** | `docs/packets/CRWD-004.md`, `docs/packets/LOG.md` and `PACKETS.md` move in a second commit | AGENTS §3 — the paperwork ships with the packet, and it cannot cite its own SHA, so the SHAs recorded above are the code commit plus "this commit" |

## Findings

| ID | Finding | Status |
| --- | --- | --- |
| **F-1** | The chip's renderer-side evidence is the shell's own bookkeeping, not the renderer's. `crowdDrawnCount` counts the descriptors `boot()` hands to `createOrUpdateEntity`; it cannot see what `@rbr2/render-three` did with them, so a renderer that silently dropped a `crowd.*` entity would still read green. Tightening it needs a read-back seam on `RendererHandle` — a `packages/shared/**` interface, Architecture's (D-813) | flagged, not decided |
| **F-2** | `crowdAuthored` is resolved once at boot and never re-derived. Correct while zones do not change at runtime (D-712); the day they do, `crowdPresenceFacts()` must read the *active* zone's block or `none authored` will name a stale stage | watcher |
| **F-3** | `debugCrowdStatus` is **required** on `GameHandle` where `debugAuthorityState` is optional — deliberate, since `handle.crowd` has been required since CRWD-001 — but it means every hand-built fake handle must supply it. `boot.test.ts`'s 107 cases are green with zero assertions edited, so none of them builds a bare handle | noted |
| **F-4** | **Eyes on the chip are still open, and it is this packet's own clause.** 26/26 browser cases pass with `mountCrowdCue()` running on every booting page, and no spec asserts the chip's text or colour, so "legible" rests on jsdom assertions. Screenshots and video are not attachable by an agent (08:178). Human pass: `?debug=1`, watch `crowd none` → `crowd waiting` → `crowd ×N` on green while `crowd: K of N` climbs towards the target | open |
| **F-5** | `main.ts`'s `debugPanelControlsFor` has no unit lane (DEV-001's shape — the panel's tests use their own fakes), so the panel row's exact text is pinned only by the integration equality against the overlay segment. A future `main.ts` edit that reformats the row — dropping the `crowd: ` prefix, say — moves the panel off the shared line without failing anything here | watcher |
| **F-6** | No boot-level case ever renders the amber `waiting` chip: no fixture in `test/` boots a zone whose arrival window is still closed at the first painted frame, so the reading that separates "the schedule owes you `N`" from "nobody was ever asked for" is pinned by unit cases only. Whether it is visible on a real screen depends on where the first rendered frame lands inside the arrival window — see **F-4**'s human pass | noted |
| **F-7** | The `08 §9` daily-log item the last four records left undone is **attempted here**: this packet adds a `CRWD-004` entry to `docs/packets/LOG.md`. Flagged rather than celebrated, because the citation does not resolve on this box — `docs/context/08_AGENT_WORKFLOW.md` contains no section 9 and no occurrence of "daily", "log entry" or "LOG.md" (`grep -n -i "^9\.\|daily\|log entry\|LOG.md" docs/context/08_AGENT_WORKFLOW.md`, no matches), so whether `docs/packets/LOG.md` is what `08 §9` asks for is somebody else's call | flagged (08:388) |
