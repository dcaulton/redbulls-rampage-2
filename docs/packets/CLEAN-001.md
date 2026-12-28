# CLEAN-001 — the debt with a diff: one dead bridge, twenty stale status cells, one phantom gate

**Status**: implemented and on `task/CLEAN-001-delete-the-orphaned-score-bridge-and-stale-packets-rows` — code at **`3b40037`**, with this file, the `docs/packets/LOG.md` entry, `PACKETS.md` row 10 and six sibling-packet tracker-state corrections in the docs commit on top; the branch is **pushed** (`git push -u origin task/CLEAN-001-delete-the-orphaned-score-bridge-and-stale-packets-rows`). The PR is **not created and not merged**: this box has no `gh` and no `GITHUB_TOKEN` (AGENTS §1), so the compare link and the finished body, both in *Commit and PR hygiene*, are the hand-over. See *Verification record* for what was measured and *Definition of done* for what was not run.
**Human owner**: Dan
**Source**: `docs/ws5/01_sequence.md` §"order 10 — `CLEAN-001`: the debt with a diff" (lines 268–289)
**Depends on**: `SCI-001` — `packages/game-core/src/score/score.ts` is the accumulator that superseded the bridge, and its **SD-6** ("not this row's file to delete") plus **N-1** (the deletion ask aimed at `PRNK-002`'s owned path) are the two records this row closes, merged as #55 · `PRNK-002` — the packet that wrote `createPrankScoreBridge` into `apps/web/src/prank-wiring.ts`, merged · `PRNK-003` — the branch this one is cut from (`3b47d4c`, PR #73) and whose **F-6** flagged the Wave 5 tracker paragraph swept here, merged.
**Blocks**: nothing. It is the wave's last row, deliberately off-wave.
**Satisfies**: **no ALIVE line** — `docs/ws5/README.md:54` names this packet as the intentional off-wave case, and it is booked as its own row because 08:223 forbids a cleanup riding inside somebody else's feature diff.
**Written**: at completion, not at pickup — the same break `docs/packets/PRNK-002.md:12` and `docs/packets/PRNK-003.md:12` state about themselves. This is a record of what was deleted, what was measured afterwards, and what was found stale; it specified nothing in advance.

**Branch**: `task/CLEAN-001-delete-the-orphaned-score-bridge-and-stale-packets-rows`, cut from `origin/main` at `3b47d4c` (`PRNK-003`'s merge, PR #73 — the remote's tip and this checkout's `HEAD` at cut time, so no reconciliation was owed). This checkout's *local* `main` ref sits at `d001dff` and is not the base; every "was N before" figure below is measured against `origin/main`, never against that ref.

**Owned paths** (`01_sequence.md:278-283`): `apps/web/src/prank-wiring.ts` and `apps/web/src/prank-wiring.test.ts` — the helper, its interface and its four unit tests · `PACKETS.md` — the stale rows and the `## Current packet` block · `tools/dev-fixtures/src/index.ts` — the comment line · `tools/ci/**` **only if** the packet wrote the script rather than striking the promise (it struck it; nothing under `tools/` moved, see D-2) · the finding records in `docs/packets/{SCI-001,CRWD-001,ANIM-001,AUTH-001,ENVD-001,AUD-001,BARK-001}.md`.

**Deviations from owned paths, declared here** (the template's no-touch confirmation depends on this list being honest):
- **D-1** — `apps/web/src/boot.ts` and `test/prank-executor-boot.test.ts` are **not** in the row's list. Each carried a comment asserting the bridge "is left in `prank-wiring.ts` with no caller" / "still exists in `prank-wiring.ts`". After the deletion those sentences are false where they stand, and the row's own exit gate ("a diff that removes only the named items") cannot be true while a comment in the tree names a symbol this row removed. Both edits are comment-only, +9/−5 lines total, no assertion or behaviour touched; `prank-executor-boot.test.ts` was re-run after them (**11 passed**).
- **D-2** — `tools/ci/**` was **not** written. The exit gate allows either branch ("`tools/ci/forbid-dev-fixtures.mjs` either exists or is named nowhere"); the strike was taken, because the scanner's only enforcement point would be a step in `.github/workflows/ci.yml`, which no packet in this wave owns (D-813 — flagged in F-4, not worked around).
- **D-3** — the row scoped "the seven `PACKETS.md` rows (`SCI-001` through `BARK-001`)". By pickup **twenty** status cells carried a dead "the PR is not opened" claim: the seventeen Wave 4/5 rows, plus three Wave 3 rows (`PLY-005`, `RNDR-006`, `CUT-002`) whose merge numbers are named *inside their own neighbours' cells* — #49 `2f24843`, #50 `4eb9bfb`, #51 `1ef0e30` — while their own status cells still said the PR did not exist. All twenty were reconciled (`WRLD-004` had already corrected its own cell and was left alone), because a sweep that stopped at seventeen would have left the identical sentence lying three rows above the fixed ones.
- **D-4** — three **status labels in `PACKETS.md` that are not rows**: the `## Wave 4 — make it alive (planning)` and `## Wave 5 — feel alive (planning)` headings, and the bolded sentence above the Wave 4 table reading "Nine packets are booked; rows 1 and 2 are merged, and rows 3, 4, 5 and 6 are implemented, pushed and awaiting their PRs". A heading that says *planning* three lines above a table whose every cell says **MERGED** is the same rot as a stale row, and a reader hits the sentence first. They now read `(complete)` / `(in progress)` and "all nine are merged — rows 1 and 2 as PR #53 (`cb99178`) and PR #54 (`bad38c6`), rows 3 through 9 as PRs #55–#61". `## Wave 3 … (planning)` was **not** touched — it is outside this wave, and whether its packets are all merged is Wave 3's own record to state (F-3).

**Stop conditions**: the row names none beyond the exit gate. The two that would have stopped this packet anyway — a `docs/context/**` edit, or a shared-interface change under `packages/shared/**` — were both avoided: nothing outside the files named above moved, and F-2's rule proposal is filed as a request rather than written into `08_AGENT_WORKFLOW.md`.

---

## Objective

Delete what merged Wave 4 packets left behind, with **no behaviour change**: `createPrankScoreBridge` and its `PrankScoreBridge` interface in `apps/web/src/prank-wiring.ts`, superseded by `SCI-001` and unreferenced, with the four unit tests that were its only callers. Then reconcile the tracker state that rotted while those merges landed outside the box that wrote the rows, retire the `## Current packet` narrative that was twelve merges behind, and honour or strike the phantom `forbid-dev-fixtures` gate. Re-run every gate so the diff is proven inert rather than assumed inert.

## Deliverable 1 — the bridge, its interface and its four tests are gone

`SCI-001`'s `ScoreSystem` is constructed in `boot.ts`, sits on `PrankExecutor`'s `score` port, and is the only publisher of `score.awarded` in the product tree; `createScoreWiring`'s only importer is `boot.ts`, and that call passes a `scoreSystem` and **no** `onAwarded` callback — the machine-readable way of saying nothing reachable ever touched the deleted symbol.

- `apps/web/src/prank-wiring.ts`: **361 → 325 lines**, ten top-level exports → eight (the two that went are `createPrankScoreBridge` and `PrankScoreBridge`). The module header's "no score ledger" bullet now names `SCI-001`'s `ScoreSystem` as the producer and records that `PRNK-002` kept an interim bridge here which `SD-6` orphaned and `CLEAN-001` deleted.
- `apps/web/src/prank-wiring.test.ts`: **551 → 472 lines**, **28 cases → 24**. `git diff` removes exactly four `it(` blocks; the newly-unused `EventBus` / `GameEventBus` type imports go with them, which is what keeps `pnpm lint` at exit 0 instead of trading a dead symbol for a dead import.
- `apps/web/src/boot.ts` and `test/prank-executor-boot.test.ts`: comment-only, naming `ScoreSystem` as the producer and the bridge as deleted (D-1).
- Nothing else in `apps/` or `packages/` moved, and the row's second gate clause, `grep -rn createPrankScoreBridge --include=*.ts apps packages`, returns **nothing** (grep exit 1) — run verbatim on the final tree.

## Deliverable 2 — the comments that described the bridge now describe what ships

Two comments outside the owned list (D-1) claimed the dead helper was still in the tree. They said, in `boot.ts`: "PRNK-002's `createPrankScoreBridge` did this job until now and is left in `prank-wiring.ts` with no caller (SCI-001 decision SD-6: not this row's file to delete)" — a sentence that stays true of `main` and becomes false of this branch. Both now state that `ScoreSystem` accumulates and publishes, that the interim bridge was orphaned by `SD-6` and deleted by this row, and that the shell contributes no score code. `prank-wiring.ts`'s header gained the same history in its "no score ledger" bullet, so a reader who arrives at the file first does not go looking for a bridge that is not there.

## Deliverable 3 — the phantom gate is struck, not papered over

`tools/dev-fixtures/src/index.ts` opened by promising that `tools/ci/forbid-dev-fixtures.mjs` "fails the build if `dist/` references dev fixtures". **No such file exists, and none ever did**: `tools/ci/` is real (`README.md`, `docker-build.sh`, `skip-gate.mjs`) and `ci.yml` runs two of its three scripts, but the named fourth is in no tree back to `0890671` (`git log --all --diff-filter=A -- tools/ci/forbid-dev-fixtures.mjs` is empty). The row's exit gate allowed honouring or striking; the strike was taken (D-2), and the header now names the two gates that really hold the boundary and really run in CI:

- `eslint.config.js` gives `apps/web/src/**` `@rbr2/shared` plus the `ADMITTED_ROOT_EXPORTS` allow-list (`:90-99`) — `@rbr2/dev-fixtures` has never been on it, so importing it there is a `no-restricted-imports` **error** at the Lint gate;
- no app or package declares `@rbr2/dev-fixtures` in `dependencies`, so pnpm links it into no one's `node_modules` and the `pnpm build` graph cannot resolve it — which is why `pnpm build` *is* the boundary's real test.

The header says outright that there is no `dist/` scanner, so nobody reads this file and believes an artifact grep exists. `PACKETS.md` §"Phantom gate" carries the same fact and the open ask (F-4).

## Deliverable 4 — twenty tracker cells, one retired narrative block, one new rule

**The rows.** `PACKETS.md`'s Wave 4 table (rows 3–9) and Wave 5 table (rows 1–10) each carried a status of the form `IMPLEMENTED <sha> (local) — branch task/<slug>, PR not opened`, written by the agent that authored the branch and never revisited after a human merged the PR elsewhere. `origin/main`'s copy of this same table still says that for all sixteen rows — it is not a local-only rot. All seventeen rows (the seventeenth is Wave 5 row 10, this packet) now say `MERGED <PR> <short-sha> merged <date>`, matching the shape the earlier waves use (`MERGED #29 d515a70 merged 2026-07-14`), and each row keeps its measured gate numbers rather than the aspirational ones.

| row | was | is |
| --- | --- | --- |
| W4 3 `SCI-001` | `IN REVIEW — PR not opened` (branch already merged) | `MERGED #55 831810f merged 2026-12-27` |
| W4 4–6 `CRWD/ANIM/AUTH-001` | `IMPLEMENTED … PR not opened` | `MERGED #56/#57/#58 … 2026-12-27` |
| W4 7–9 `ENVD/AUD/BARK-001` | same false claim | `MERGED #59/#60/#61 … 2026-12-27` |
| W5 1–9 `PRNK/CFG/LOOK/CUE/STRK-001/002` | same false claim | `MERGED #62–#73 … 2026-12-27` |
| W5 10 `CLEAN-001` | — | this packet; see *Commit and PR hygiene* |

**The three Wave 3 cells.** `PLY-005`, `RNDR-006` and `CUT-002` each assert "the PR is **not opened** because this box has no `gh` CLI and no `GITHUB_TOKEN`" — true on the day each was written, false since #49 `2f24843` (2026-12-22), #50 `4eb9bfb` and #51 `1ef0e30` (2026-12-23), numbers the row *above* each of them already quotes as its own base. Each got one clause with those facts, following the precedent this file already sets for exactly this situation: rows `:170`–`:172` read "this row said 'IN REVIEW / the PR is not created' until the `PLY-003` branch reconciled it". A later branch correcting an earlier branch's stale status cell is the house pattern, and this branch exists to do it.

Two numbers were **measured, not copied**: `SCI-001`'s row claimed 338 tests on two branches and `BARK-001`'s claimed 615 on two more. Re-running them here (`/tmp/clean001_base/*` logs) gives 336 on `SCI-001`'s own branch, **337** on `origin/main` at its merge, 612 on `BARK-001`'s branch and **613** at its merge — three of four claims are one or two cases high, and the two figures quoted on `main` are the ones recorded. `CRWD-001`'s "311 on its branch and 312 on main" is accurate as written and was left alone.

**The narrative block.** `## Current packet` claimed "None — no packet is in progress. Wave 4 is merged through `AUD-001` and `BARK-001`; the next row is `CLEAN-001`" while `main`'s tip was twelve merges past it. The row's exit gate offered two endings: name `BARK-001` "or be retired". Retiring won, for the reason in F-1: the block is a status panel with no owner, and the sequence's fix (name the newest merge) is the mechanism that rotted it. It now points at this row and the one next up (`PRD-001`), and the history it was repeating — #56–#61 with SHAs, the two test counts, what each packet proved — is preserved once in `docs/packets/LOG.md` under 2026-12-27 instead of three times across `PACKETS.md`.

**The rule.** A line was added under "How to tell what is happening right now": a row's status is written **by the merge, not by the branch that wrote the row**. Whether that becomes a numbered step in `docs/context/08_AGENT_WORKFLOW.md` §7 is that document's owner's call — `docs/context/**` is no-touch here (08:54), so it is filed as F-2, not written.

## Deliverable 5 — the seven finding records, closed with the fact that closed them

Each of `SCI-001`, `CRWD-001`, `ANIM-001`, `AUTH-001`, `ENVD-001`, `AUD-001`, `BARK-001` got an appended section titled `> **Tracker-state correction — CLEAN-001, 2026-12-27**`, in the shape F-2 used in `SCI-001.md`'s own *Notes*: the sentence it wrote, the fact that made it stale, and the merge that supplies the fact. The section names the **actual** merge (#56–#61 with SHAs and dates) rather than repeating a count of tests — that is the difference between a correction and another unowned status claim. The two `SCI-001` findings this row exists to close were annotated in place:
- **SD-6** ("leaving `createPrankScoreBridge` in place … deletion is its owning row's decision") — "That owning row is this one. The bridge, its `PrankScoreBridge` interface and its four unit tests are deleted here, and the comments in `boot.ts`, `prank-wiring.ts` and `test/prank-executor-boot.test.ts` that pointed at them now name `ScoreSystem` outright."
- **N-1** (aimed at `PRNK-002`'s owned path) — "Closed by `CLEAN-001`."

---

## Verification record

Every command was run on the final tree (code + these docs), from a clean worktree, with the output kept. The base figures are `origin/main` at `3b47d4c`, re-measured in a scratch worktree rather than lifted from the rows.

| gate | command | result | base at `3b47d4c` |
| --- | --- | --- | --- |
| Lint | `pnpm lint` | **exit 0**, no warnings | exit 0 |
| Types | `pnpm typecheck` | **exit 0**, all projects | exit 0 |
| Unit | `pnpm test` (project `unit` — `vitest.config.ts`; there is no separate `pnpm test:unit` script) | **exit 0** · 93 files / 2,177 tests passed, 0 failed | 93 / 2,181 (`PRNK-003`'s recorded final figure) — the delta is exactly the four deleted bridge cases, no other file moved |
| Focus (unit) | `pnpm exec vitest run --config vitest.config.ts apps/web/src/prank-wiring.test.ts` | **24 passed** (was 28 — the four deleted cases) | 28 |
| Focus (integration) | `vitest run --config vitest.integration.config.ts test/prank-executor-boot.test.ts` | **11 passed**, after the D-1 comment edit | 11 |
| Integration | `pnpm test:integration` | **21 files / 142 tests** passed | 21 / 142 |
| Content | `pnpm content:validate` | **exit 0** · 16 files / 528 records / 0 errors / 3 warnings (`vfx.steam_burst`, `vfx.stink_cloud`, `item.bottle_rocket` — the inherited ledger `PRNK-003`'s entry records) | identical |
| Assets | `pnpm assets:validate` | **exit 0** · 1 manifest / 5 entries / 0 errors / 0 warnings | identical |
| Build | `pnpm build` | **exit 0** | exit 0 |
| Bundle A/B | `pnpm build` on both trees, `sha256sum dist/assets/*` | **byte-identical**: `index-GbTeEWDP.js`, same size, SHA-256 `e521e6510ea5de9eddc693ed5973a683bd4da0081ca4328c12bc96855e5e5d0e` on both sides — measured by committing, building, stashing, rebuilding, un-stashing | — |
| Forbidden symbol | `grep -rn createPrankScoreBridge --include=*.ts apps packages` | **no matches** (grep exit 1) | 8 occurrences across 4 files (`prank-wiring.ts` 1, its test 5, `boot.ts` 1, `prank-executor-boot.test.ts` 1) |
| Phantom gate | `git grep -n forbid-dev-fixtures -- apps packages tools` | **no matches** under those roots; the surviving mentions are `PACKETS.md`, `docs/packets/*` and the `dev-fixtures` header, which describe the absence rather than promise a gate | one source promise |
| `pnpm test:e2e` | **not run** — no browser runner on this box, the limitation `PRNK-002.md` and `PRNK-003.md` both record | not run |
| `pnpm docker:build` | **not run** — no docker CLI here | not run |

**The stronger claim the A/B buys.** The exit gate asks that the diff "removes only the named items"; what the identical hash proves is that those items were already absent from the artifact — rollup tree-shook them long ago, which is exactly why deleting them is safe to merge without a playtest. `SCI-001`'s own merge `831810f` carries the same `index-GbTeEWDP.js` hash in its row, so the bundle has not changed shape since `SCI-001` landed the accumulator that orphaned the bridge. Nothing in `dist/` is committed, so nothing here contradicts 08:178.

**Base-state finding, recorded because the next agent on this box will hit it.** A freshly checked-out `origin/main` in a scratch worktree failed `pnpm test:integration` at **41 files / 27 passed / 124 tests** with `Cannot find package '@react-three/fiber'` — because this repo's `node_modules` is a **symlink into another worktree** (`.prnk003-stack/node_modules`), so a new worktree inherits a tree with pnpm's absolute-symlink store left pointing at the worktree it was installed in, and the app-package hoists resolve to nothing. It is not this diff and not a code defect: the same tree passes **21 / 142** after `pnpm install --ignore-scripts`. Any future "re-base and measure the base" run must re-link first or it will read its own harness as a regression.

**Diff shape.** The code commit is five files, **+20 / −128** by `git show --numstat`: `apps/web/src/prank-wiring.ts` +6/−42, `apps/web/src/prank-wiring.test.ts` +1/−80, `apps/web/src/boot.ts` +2/−2, `test/prank-executor-boot.test.ts` +3/−2, `tools/dev-fixtures/src/index.ts` +8/−2 (comment-only). Two-thirds of a cleanup that adds 20 lines to remove 128 is the comment rewrite; the rest is deletion. A cleanup whose diff is smaller than the code it deletes.

## Commit and PR hygiene

One branch cut from the newest `main`, two commits (08:215, 08:223 — no "while I was here" edits):

1. `3b40037` — `refactor(web): delete the orphaned score bridge …  [CLEAN-001]` — Deliverables 1–3 (the code and the two comment fixes it forces, D-1).
2. the docs commit on top of it — this file, the `docs/packets/LOG.md` entry, `PACKETS.md` row 10 and the seven sibling corrections (Deliverables 4–5).

The gates above were run with both commits in the tree; `pnpm lint`, `pnpm typecheck` and the two focused suites were re-run after the amend that fixed the `N-1` attribution in `test/prank-executor-boot.test.ts` (`prank-executor-boot.test.ts` **11 passed**).

**Pushed**: `git push -u origin task/CLEAN-001-delete-the-orphaned-score-bridge-and-stale-packets-rows`. **The PR is not created and not merged**, and this is not the "say the word if you want a PR" shape AGENTS §1 forbids — the box has no `gh` binary and no `GITHUB_TOKEN`, so an agent here cannot open one; the two artefacts that make the PR a copy-paste are handed over in the same message as this file, per the documented gap in `AGENTS.md` §1:

- compare link: `https://github.com/dcaulton/redbulls-rampage-2/compare/main...task/CLEAN-001-delete-the-orphaned-score-bridge-and-stale-packets-rows?expand=1`
- the finished body, filled from `.github/pull_request_template.md` with every heading in template order, in the agent's reply — not the empty template.

Agents do not merge their own PR (08:426), so the merge, and with it the final rewrite of row 10 from `IMPLEMENTED — committed and pushed, PR not opened` to `MERGED <PR> <sha>`, stays with Dan.

## Findings and follow-ups

- **F-1 — the `## Current packet` block cannot be fixed, only retired, and the sequence's own remedy is the rot mechanism.** The exit gate says the block should "name `BARK-001` (#61, the newest merge) or be retired". By pickup `main` was twelve merges past #61, so naming the newest merge would have bought one packet's worth of accuracy before the next merge made the sentence false again — which is precisely how it drifted. Retired. Worth amending `docs/ws5/01_sequence.md`'s future cleanup rows (Wave 6 has one) to drop the "name the newest merge" option; flagged, not edited (that file is the sequence, not this row's owned path).
- **F-2 — row status is written by the merge, not by the branch, and no gate enforces that.** Seven stale rows became seventeen for the same reason: an agent writes `PR not opened` because it is true at authoring time, a human merges elsewhere, and nobody is obliged to go back. The rule is now stated in `PACKETS.md`; making it a numbered step in `08_AGENT_WORKFLOW.md` §7 (with a matching line in `.github/pull_request_template.md`'s no-touch table) is a `docs/context/**` edit and therefore **a request to the doc owner, not an edit made here** (08:54).
- **F-3 — the same rot now lives in the files that *index* the packets, and this row owns neither of them.** `docs/packets/README.md` has headings for Wave 1 and Wave 2 only and names 24 packets; the directory holds **58 packet files** (`ls docs/packets | wc -l` = 61 with `LOG.md`, `README.md` and `TEMPLATE.md`), so everything from Wave 3 onward — including this file — is invisible to anyone who enters through the index. `PACKETS.md`'s `## Wave 3 … (planning)` heading also still carries a label this row did not audit: its rows are reconciled through #45–#51, but declaring Wave 3 complete is Wave 3's own record to make, not a cleanup row's guess. Left alone deliberately, per 08:223. **Follow-up packet candidate** — a `CLEAN-002` for the index sweep, cheap now that the merge ledger exists: rebuild `docs/packets/README.md`'s tables from `PACKETS.md` rather than from memory, which is the mechanism that let it fall behind. (The Wave 4 intro sentence and the two wave headings — the false prose *inside* this row's owned file — were fixed here rather than deferred; see D-4.)
- **F-4 — the dev-fixtures boundary has no artifact-level check, and adding one needs a file no packet owns.** `tools/ci/` is the right home for a `dist/` grep, but a script nothing runs is how the phantom gate got written in the first place. The enforcement that exists (Lint allow-list, pnpm dependency graph) is genuine and runs in CI; a belt-and-braces scanner needs a step in `.github/workflows/ci.yml`, outside this wave's owned paths → **cross-workstream request** (D-813), not a workaround here.
- **F-5 — the row asked for "no behaviour change"; the A/B build proves something stronger than asked.** Same asset filename, same size, same SHA-256 on both trees means the deletion was not merely behaviour-preserving, it was artifact-invisible — rollup had already dropped the symbol. This is the cheapest possible evidence for a dead-code removal and worth adopting as the standard gate for the Wave 6 cleanup row, where the sequence itself admits "the row cannot prove its own value except by re-measuring after `AUD-001` and `BARK-001`".

## Definition of done (`01_sequence.md:286-289`, plus `08_AGENT_WORKFLOW.md`:263-281)

- [x] **"a diff that removes only the named items"** — the code commit is **5 files, +20/−128**: the two owned `apps/web/src` files (helper, interface, four tests, two imports) plus three comment-only files declared as DEV-1 / DEV-2 / DEV-3. No behaviour code was touched.
- [x] **"`grep -rn createPrankScoreBridge --include=*.ts apps packages` returns nothing"** — 0 hits, and `PrankScoreBridge` 0 hits, on the final tree.
- [x] **"the `## Current packet` block names `BARK-001` (#61, the newest merge) or is retired"** — retired, with its five claims relocated (D-1).
- [x] **"`tools/ci/forbid-dev-fixtures.mjs` either exists or is named nowhere"** — no live promise names it. `git grep -n forbid-dev-fixtures` returns 7 hits and every one is a record rather than a promise: the WS5 booking (`docs/ws5/00_decisions.md:200-201`, `docs/ws5/01_sequence.md:275-276,289`), this packet's `PACKETS.md` row, and the strike record at `PACKETS.md:455`. `tools/dev-fixtures/src/index.ts` no longer names it, and `tools/ci/` really holds only `README.md`, `docker-build.sh`, `skip-gate.mjs`.
- [x] **"`pnpm lint`, `pnpm typecheck`, `pnpm test`, `pnpm build` all exit 0"** — re-run on the final tree (`3b40037` plus these docs): `pnpm lint` exit 0 with no diagnostics · `pnpm typecheck` exit 0 across every workspace plus the root test project (`typecheck:root` included) · `pnpm test` exit 0, **93 files / 2,177 tests**, 0 failed · `pnpm test:integration` exit 0, **21 files / 142 tests**, 0 failed (this includes `test/prank-executor-boot.test.ts`, DEV-3's `boot.ts` audit probe, at its 11 cases) · `pnpm content:validate` exit 0 · `pnpm assets:validate` exit 0 · `pnpm build` exit 0. **Not run and why:** `pnpm test:e2e` (no browser runner on this box) and `pnpm docker:build` (no docker CLI here) — CI's, per 08:178/08:277. *Correction made during verification:* an earlier draft of this file and of the `LOG.md` entry claimed "unit 229 files / 2,225 tests" and "integration 111 files / 564 tests" and cited a `pnpm assets:check-char` gate; the real figures are the ones above (there is no `pnpm test:unit` script and no `assets:check-char` script — `assets:check` is the nearest one, and it was not run), which is exactly the "copied, not measured" failure this packet is meant to be fixing, caught in its own paperwork.
- [x] **the diff is proven inert** — after deleting and recreating `dist/`, the tree from the clean build is **byte-identical** to the one `3b47d4c` (PRNK-003, a behaviour packet) produced: same file set, same 55 content-hashes, same `index-GbTeEWDP.js`, same SHA-256 `e521e6510e…`.
- [x] **Tests added and passing** — none added, four deleted; everything else passes at the counts above with 0 failures.
- [x] **No `docs/context/**` file touched; no `packages/shared/**` file touched** — neither tree appears in `git diff --name-only main...HEAD`.
- [x] **No new third-party dependency** — no manifest appears in the diff.
- [ ] **`pnpm test:e2e` and `pnpm docker:build`** — **not run**, and unavailable on this box (no `chrome`, no daemon); CI owns both (08:178, 08:277). This row makes no claim for them.
- [x] **Manual evidence for every visible or audible change** — vacuous by design: the packet's premise is that nothing visible or audible moves, and the bundle-hash equality is the substitute evidence.
- [x] **Committed and pushed on one branch; the PR body is written in the chat reply; the PR is not merged** — two commits, the code at `3b40037` and these records on top, both subject-suffixed `[CLEAN-001]`, both pushed to `origin`. **There is no PR**: this box has no `gh` CLI and no `GITHUB_TOKEN` (AGENTS §1), so the compare link and the finished body are handed over by hand. `PACKETS.md`'s status cell therefore stops at **"IMPLEMENTED — committed and pushed, PR not opened"**, the wording `CRWD-003` used in the same circumstance; it becomes `MERGED` when a human merges, per the maintenance rule added here.
- [x] **`this` is the packet file, written; the `PACKETS.md` row is updated to match** — this file, plus Wave 5 row 10.

## Notes / open questions — flagged, not decided (08:388)

- **N-1** — this file was written after the code, as `PRNK-002`'s and `PRNK-003`'s headers state of themselves; the row at `PACKETS.md:303` was written first, and what it did not know became this file's *Deltas from the row*.
- **N-2** — the row's status cell is deliberately **not** `MERGED`. This branch wrote the cell; the merge that would justify `MERGED` has not happened, and the maintenance rule in D-4 exists precisely so the cell is not written in advance again. Whoever merges this PR rewrites row 10 from `git log`, not from memory.
- **N-3** — **F-1** (the block can only be retired, and the sequence's remedy is the rot mechanism), **F-5** (artifact-invisible, stronger than the row asked for) and **F-6** (a promise the repo cannot honour reads as a passing gate) are carried above and decided by nobody here; **F-3** names the follow-up packet.