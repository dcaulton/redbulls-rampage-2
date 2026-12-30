# CLEAN-003 — the prose with a diff: the truth documents catch up with the merged wave

**Decisions:** `D-773` (`docs/ws6/00_decisions.md:280-316`) · `D-774` (`docs/ws6/00_decisions.md:318-350`)
**Wave 6, order 6** (`docs/ws6/01_sequence.md:185-215`; owned paths at `:28`)
**Branch:** `task/CLEAN-003-truth-cleanup`, cut from **`main` at `a8b2cc4`** — PR #81, `CORE-003`'s merge, and
`origin/main`'s tip at cut time, so nothing here stacks on an unmerged branch.
**Owned paths:** `README.md`, `docs/RUNNING.md`, `docs/STATE_OF_THE_GAME.md`, `AGENTS.md`, `PACKETS.md`.
**This file is a completion record**, written after the prose it describes.

## Objective

Every sentence the previous editions of the truth documents asserted about the first minute describes a build that
Wave 6 changed: the README sold a free-fall through decorative geometry (`WRLD-003` ended that),
`STATE_OF_THE_GAME` named `WRLD-005` as the boot zone (`WRLD-006` replaced that resolution), counted fourteen
actions (`INP-001` + `CORE-003` made sixteen), and promised an exterior that does not exist (`D-771` forbids the
promise), while `docs/RUNNING.md`'s CI table sat two waves behind at 53 files / 1,137 unit tests (`CORE-003`'s
finding). `D-774`'s rule is that such prose is corrected **against a line**, and `D-773`'s that the evidence for
doing it stays in `/tmp`. No behaviour changes here.

## What changed

- **`AGENTS.md` §4 — Scratch files stay out of the tree**: the four lines `D-773` specifies, with the falsifier (a
  PR that adds `tmp/`, a `.log`, a `notes.md` or a `docs/**/*.txt` capture) and the note that this is agent
  operation, not canon — `docs/context/**` is untouched.
- **`README.md`**: the first-load paragraph loses "free-falling" and "decorative geometry" and says only what
  shipped — eyes open at the north doors on the lobby floor facing into the school, the alarm answers `E`, the panel
  is yours — with no diorama (`D-771`), no camera that faces with you (`D-770`) and no sky. The fire-alarm line is
  softened to what the tests prove. `grep -n "free-fall" README.md` returns nothing.
- **`docs/RUNNING.md`**: the debug-overlay row sits beside the other flags (`CORE-003` ticked it; this restates it),
  and the CI table moves from `53 files / 1,137 unit tests` to this tree's measured totals.
- **`docs/STATE_OF_THE_GAME.md`**: re-cut against the merged tree — boot zone from `WRLD-006` not `WRLD-005`; the
  spawn stated as authored content with the pack's own convention line
  (`packages/content/json/zones/north_entrance.json:2`) and `apps/web/src/renderer-setup.ts:203`; the exterior as
  `RNDR-008`'s two named placeholder objects and nothing else (`D-771`); sixteen actions with ten bound on seventeen
  sources; `PRNK-004`'s prompt described as it now runs (`{ propId, position }`, no verb); `boot.ts` at 2,543 lines
  with 1,286 carrying a comment marker (51%), named as the grep metric it is. Two claims here are **new findings,
  flagged not decided**: the prank zone gate is inert on the page (`SaveService.setCurrentZone` — not `recordZone`;
  `save-service.ts:167-170` — has no caller outside its own tests, and `zoneAllowsPrank` answers `true` for
  `undefined`, `pranks/definition.ts:197`), and the walk from the spawn to the pull station crosses a zone boundary
  no test covers.
- **`PACKETS.md`**: the five Wave 6 rows move from "committed and pushed, PR not opened" to the merges that actually
  happened (#76 `d301bfb`, #78 `92f5b45`, #79 `90b4043`, #80 `2434d12`, #81 `a8b2cc4`); `D-743` is recorded as
  superseded by `D-768` here and in `PRNK-004`'s row — it has no row of its own — and `F-1` is closed by
  `PRNK-004`'s paperwork rather than a content migration.

- **`apps/web/src/prank-wiring.ts:18-19,150` and `apps/web/src/prank-wiring.test.ts:301`**: the three stale `D-743`
  comments this row names. **Comment-only** — no behaviour, no assertion, no expectation changed. They are in scope
  because this row names them, which is why they were corrected here rather than folded into another packet's diff
  (08:223).

## Gate results — full eight-gate run on the final tree

| Gate | Command | Result |
| --- | --- | --- |
| lint | `pnpm lint` | **exit 0**, no diagnostics |
| typecheck | `pnpm typecheck` | **exit 0**, 15 projects |
| unit | `pnpm test` | **96 files / 2,282 tests**, 0 failed |
| integration | `pnpm test:integration` | **23 files / 153 tests**, 0 failed |
| e2e | `pnpm test:e2e` | **26 passed in 2.0 m**, `e2e/**` an empty diff — one attempt died on a Playwright trace-write `ENOENT` during `browserContext.close` (`e2e/smoke.spec.ts:712`); targeted rerun 2/2, full rerun 26/26 |
| content | `pnpm content:validate` | **16 files / 528 records / 0 errors / 3 warnings** (inherited ledger) |
| assets | `pnpm assets:validate` | **1 manifest / 5 entries / 0 errors** |
| build | `pnpm build` | **exit 0**, only the pre-existing large-chunk warnings |
| docker | `pnpm docker:build` | **not run** — no daemon on this box, `deploy/**` untouched |

`D-774`'s falsifier — a corrected paragraph a reviewer cannot check line by line — was worked the other way: every
figure and citation in these documents was re-opened in the tree before it was written, and the captures stayed in
`/tmp` per `D-773` / `AGENTS.md` §4.

## Definition of done

- [x] `README.md`'s free-fall and decorative-geometry claims gone, checked by grep.
- [x] `docs/RUNNING.md` overlay row present; CI table on this run's numbers.
- [x] `docs/STATE_OF_THE_GAME.md` rows re-read against code; the `WRLD-005` boot zone, the fourteen actions, the
      exterior promise and the `D-743` verb claim are gone.
- [x] `AGENTS.md` §4 present.
- [x] `PACKETS.md` wave rows current; `D-743` superseded; `F-1` closed.
- [x] Eight gates run on the final tree, with the e2e flake named rather than smoothed.
- [ ] **TRUE-1…TRUE-6**: no human has watched the page, so the whole-minute re-walk this packet's exit gate asks for
      is **outstanding**. Everything asserted here is line-by-line, not eyes-on.
- [x] Branch pushed; PR body written. **PR not opened by the agent** — no `gh` CLI and no `GITHUB_TOKEN` here
      (AGENTS §1), so the compare link and the body are the hand-over.
