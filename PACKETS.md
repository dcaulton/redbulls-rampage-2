# Packet tracker

Working index for the Wave 1 packet sequence in
[`docs/context/08_AGENT_WORKFLOW.md`](docs/context/08_AGENT_WORKFLOW.md)
(lines 391-410). Context docs are read-only for agents (08 line 417), so
this file is the mutable execution state that lives outside them.

**Current packet:** `SMOKE-001` — the Playwright smoke gate: the built bundle in a real Chrome on software
WebGL2, which is the first time this repo's Rapier WASM has been loaded by anything other than a mock.
Worked on `task/SMOKE-001-playwright-smoke`, based on `main` at `c3b9074`. Two new files and one retired
skip. `playwright.config.ts` serves `apps/web/dist` through `vite preview` rather than the dev server — the
class of failure this gate exists for is bundling (inlined base64 WASM, chunk loading, minified property
access on `__rbr2__`) — names the machine's installed Chrome via `RBR2_E2E_CHANNEL` so the gate downloads no
browser, and hands Chrome ANGLE's SwiftShader behind `--enable-unsafe-swiftshader` because neither this box
nor a runner has a GPU; `?renderer=webgl2` is then an authoritative request, so a machine without WebGL2
goes red instead of silently testing a substitute backend. `e2e/smoke.spec.ts` runs **7 tests** on one
worker with no retries, and every assertion goes through a surface the app already ships — `__rbr2__`
(`apps/web/src/main.ts`), the DOM `index.html` ships, and the HUD nodes `packages/ui` builds: WebGL2 boot
against a real Rapier world; ticks and frames advancing separately at 60 Hz (D-708); Rapier integrating
gravity on the fixed step; the HUD patching real DOM from bus events once heat enters through the system;
the debug overlay's `webgl2/<tier>` + `physics: rapier` identity line; `?debug=0` off and an absent flag on;
`cutscene.class_bored` freezing the falling player exactly while a real click on the HUD's skip button
resumes it, the bus reading requested → started → skipped. 803 unit (39 files) and 39 integration (6 files)
tests green, lint and every typecheck project clean with `e2e/**` and `playwright.config.ts` now inside
`tsconfig.tests.json`, `pnpm content:validate` unchanged at 10 files / 227 records / 0 errors / the same 13
ledgered warnings, `pnpm build` emitting the same 4,336.73 kB `rapier-*.js` and an 822.60 kB app chunk (up
from PRNK-001's 797.75 kB — UI-001's and CUT-001's boot wiring, not this packet's). **`pnpm test:e2e` exits
0 on three consecutive clean runs (9.3s / 11.1s / 11.2s), and `e2e` has left the skip ledger.** The browser
caught three things no node test could: **F-2** the app requested `/favicon.ico`, `vite preview` answered
404 and Chrome logged it as a console error, which the strict console assertion turns red — `apps/web/
index.html` now carries an inline `data:,` link; **F-1** the real world holds exactly one body, the player
capsule, because the shipped zone blockout has no colliders, so Roger free-falls through the floor forever —
asserted as a finding and annotated on the run, not encoded as correct; **F-3** the HUD score stays at 0
because no score system exists (PRNK-001's XWR-1). Walking Roger and pulling a prank are not covered,
because `packages/input` is still a two-const stub and boot's loop registers only physics, heat and the
cutscene gate — that gap is annotated on the run and written up, which is not the same as skipped. Packet
file: [`docs/packets/SMOKE-001.md`](docs/packets/SMOKE-001.md).

**Recently merged, written up in their own files:** `CUT-001` (PR #15, `c3b9074`) — the manager, the pause
gate and `cutscene.class_bored`, closing UI-001's unconnected `onSkipRequest`; `UI-001` (PR #14, `26dd31d`)
— the notebook HUD as real DOM behind `createDomSurface`; `PRNK-001` (PR #13, `0dac915`) — the five-stage
executor and its two prank records, whose open hands are filed as XWR-1 (no score system, so `points.base`
stays provisional), XWR-2 (nothing in `apps/web` constructs `createPrankExecutor`, so no prank fires in the
running game) and XWR-3 (no active-zone feed until WRLD-001), along with the eight `cue.` / `vfx.` / `bark.`
ids those records name and no record declares — 13 warnings that `pack.test.ts` carries as a named debt
ledger. Those three packets never updated this file, so they have no gate rows: nobody measured them on a
branch this tool could reach, and SMOKE-001 did not re-measure merged history to invent numbers for them.

**Previous packets:** `CUT-001` — merged in PR #15 (`c3b9074`); `UI-001` — merged in PR #14 (`26dd31d`); `PRNK-001` — merged in PR #13 (`0dac915`); `CHAR-001` — merged in PR #12 (`0aa29d8`); `CONTENT-002` — merged in PR #11 (`1e43a5c`); `CONTENT-001` — merged in PR #10 (`31a3efd`); `CORE-002` — merged in PR #9 (`88895b1`); `RNDR-001b` — merged in PR #8 (`e2eaabd`); `RNDR-001a` — merged in PR #7
(`7676f2a`); `CORE-001` — CORE-001b merged in PR #6 (`4319ce2`), CORE-001a merged in PR #5
(`6ce13b1`); `GRND-001b` — merged in PR #4 (`d835c0f`); `GRND-001` — merged in PR #3
(`4cc26a1`); `ARCH-002` — merged in PR #2 (`ac9ef90`); `ARCH-001` — merged in PR #1
(`932a3c7`). Task branches for merged packets may still be on origin and should be deleted
(08:207).


## How to tell what is happening right now

| Signal | What it tells you |
| --- | --- |
| `PACKETS.md` "Current packet" (this file) | Authoritative status, updated in the same PR as the work. |
| `git branch --show-current` | `task/<PACKET-ID>-<slug>` = in progress. `main` = between packets. |
| `gh pr list` / `gh pr view` | A packet is finished when its PR is merged; one PR per packet (08 line 415). |
| `git log --oneline` subject | Conventional subject naming the packet, e.g. `feat: ... [ARCH-002]`. |
| First lines of an agent reply | Agents should state the packet ID before anything else. |

Statuses: `MERGED` → `IN PROGRESS` → `QUEUED` → `BLOCKED`.

## Wave 1 sequence

Order and dependencies are the proposal in 08 lines 394-408. The human
re-sequences after each merge (08 line 410) — changes to this table are
made by the human, not by the agent executing a packet.

| # | Packet | Title | Depends on | Status |
| --- | --- | --- | --- | --- |
| 1 | ARCH-001 | Monorepo scaffold, Vite boot, renderer selection stub, CI skeleton | — | **MERGED** (PR #1, `932a3c7`) |
| 2 | ARCH-002 | ~~Shared interfaces v0~~ → **re-scoped**: CI on GitHub, PR template, packet template, this tracker | ARCH-001 | **MERGED** (PR #2, `ac9ef90`) |
| 3 | GRND-001 | Rapier WASM adapter stub + character capsule + WebGL2 smoke boot | ARCH-002 | **MERGED** (PR #3 `4cc26a1`, GRND-001b PR #4 `d835c0f`) |
| 4 | RNDR-001 | render-three adapter stub: WebGPU/WebGL2 detection, camera, empty hallway floor stub | ARCH-002 | **MERGED** (RNDR-001a PR #7 `7676f2a`, RNDR-001b PR #8 `e2eaabd`) |
| 5 | CORE-001 | Fixed loop, event bus implementation, heat system, save adapter stub, debug overlay | ARCH-002 | **MERGED** (CORE-001a PR #5 `6ce13b1`, CORE-001b PR #6 `4319ce2`) |
| 6 | CORE-002 | Authority state machine stub: patrol → suspicious → chase → catch → BUSTED stub → return | CORE-001 | **MERGED** (PR #9, `88895b1`) |
| 7 | CONTENT-001 | Content schemas + validator CLI + north entrance zone data + debug labels | ARCH-002 | **MERGED** (PR #10, `31a3efd`) |
| 8 | CONTENT-002 | Hallway zone blockout data: lockers, fire alarm, bottle rocket locker, mop bucket, PA speaker | CONTENT-001 | **MERGED** (PR #11, `1e43a5c`) |
| 9 | CHAR-001 | Roger placeholder model data + movement animation stubs | CONTENT-001, CORE-001 | **MERGED** (PR #12, `0aa29d8`) |
| 10 | PRNK-001 | Five-stage prank executor + prank.pull_my_finger + prank.fire_alarm stubs | CORE-001 | **MERGED** (PR #13, `0dac915`) |
| 11 | UI-001 | Notebook/graffiti HUD shell: heat, score, prompt, pause, skip stub | ARCH-002 | **MERGED** (PR #14, `26dd31d`) |
| 12 | CUT-001 | Custom lightweight cutscene manager + cutscene.class_bored stub | CORE-001 | **MERGED** (PR #15, `c3b9074`) |
| 13 | DEPLOY-001 | Dockerfile + nginx + k8s base with ingress redbulls-rampage.dcaulton.dev | ARCH-001 | QUEUED |
| 14 | SMOKE-001 | Playwright smoke: boot in WebGL2, spawn, move, trigger a prank stub | GRND-001, RNDR-001, CORE-002, PRNK-001, UI-001 | **IN PROGRESS** (`task/SMOKE-001-playwright-smoke`) |

Statuses above were reconciled with `git log` by SMOKE-001 at the human's request, because nine rows had
never been flipped: PRNK-001, UI-001 and CUT-001 merged without touching this table, and ARCH-002, GRND-001,
CORE-002, CONTENT-001, CONTENT-002 and CHAR-001 were still reading IN PROGRESS / QUEUED / DRAFTED long after
their PRs merged. Order and dependencies are untouched — that part stays the human's (08:410).

## Decisions

- **ARCH-002 is not "Shared interfaces v0" (resolved by the human).** That
  scope shipped inside ARCH-001: `packages/shared` is 944 lines containing
  `IRenderer`, `IPhysics`, `IAudio`, `IInput`, `EventBus` + `GameEventMap`, and
  the id/geometry/save/cutscene/boot types, and the `physics-rapier` + tooling
  stubs already resolve. Re-running it would produce a PR that only says
  "already done". ARCH-002 now carries the workflow gaps that genuinely did not
  exist: no GitHub Actions file at all, no PR template, no packet template file,
  no execution-state tracker.
- **Deferred to a proposed `ARCH-003`** (slot after GRND-001): adapter
  conformance kit so mock and real `IRenderer`/`IPhysics` pass one shared suite,
  interface version stamping with a breaking-change guard, import-boundary
  tests. GRND-001 and RNDR-001 are the first packets able to exercise it, so the
  guard is more useful after them than before.
- **Debug overlay identity.** ARCH-001 shipped the overlay without the
  backend/quality identity required by
  `09_ACCEPTANCE_AND_RISKS.md`; fixed on the task branch before merge.
- **Packet ID drift, requested not applied.** Three files on `main` name packet
  IDs that do not exist in 08's Wave 1 table (`ARCH-004`, `ARCH-005` in
  `tools/ci/skip-gate.mjs` — fixed here since `tools/ci` is Architecture-owned —
  plus `CUTS-001` in `packages/cutscene/src/index.ts` and the GRND-001 claim in
  `packages/content/src/index.ts`, which are Cutscene- and Content-owned and
  therefore only reported, per 08 line 418).

## Gate state on main

| Packet | lint | typecheck | test | integration | build | content | assets | docker | e2e |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| ARCH-001 | pass | pass | pass | pass | pass | skip | skip | skip | skip |
| ARCH-002 | pass | pass | pass | pass | pass | skip | skip | skip | skip |
| GRND-001b | pass | pass | pass | pass | pass | skip | skip | skip | skip |
| CORE-001b | pass | pass | pass | pass | pass | skip | skip | skip | skip |
| CORE-002 | pass | pass | pass | pass | pass | skip | skip | skip | skip |
| CONTENT-001 | pass | pass | pass | pass | pass | **pass** | skip | skip | skip |
| CONTENT-002 | pass | pass | pass | pass | pass | **pass** | skip | skip | skip |
| CHAR-001 | pass | pass | pass | pass | pass | **pass** | skip | skip | skip |
| PRNK-001 | pass | pass | pass | pass | pass | **pass** | skip | skip | skip |
| SMOKE-001 | pass | pass | pass | pass | pass | **pass** | skip | skip | **pass** |


The GRND-001b row was measured on its branch head (`06a64b9`), not on `main`: 103
unit tests, 14 integration tests, and `pnpm build` emits a separate `rapier-*.js`
chunk (4,337 kB, 1,645 kB gzip) carrying the WASM. GRND-001 itself has no row — it
merged in PR #3 before this table carried one.

The CORE-001b row was measured on `task/CORE-001b-web-boot` before commit: 270 unit tests
(14 files, `apps/web/src/boot.test.ts` contributing 24 of them), 19 integration tests (3
files — the new `test/core-loop-and-save.test.ts` contributes 5), every typecheck project
clean, and a build unchanged from GRND-001b's: the same 4,337 kB `rapier-*.js` chunk plus
29 kB of app code.

The CORE-002 row was measured on `task/CORE-002-authority-state-machine`: 503 unit tests (27
files — `packages/game-core/src/authorities/` contributes 59 of them across three suites), 24
integration tests (4 files — the new `test/authority-state-machine.test.ts` contributes 5),
`eslint .` clean, every typecheck project and `tsconfig.tests.json` clean, and `pnpm build`
emitting the same chunks as RNDR-001b (4,336.73 kB `rapier-*.js`, 797.75 kB app chunk) because
`apps/web` does not import the new module yet. `docker:build` and `e2e` were not run locally and
stay skip-gated (DEPLOY-001 / SMOKE-001).

The CONTENT-001 row was measured on `task/CONTENT-001-content-schemas`: 559 unit tests (30 files —
`tools/content-validate` contributes 61 across three suites, `packages/content/src/index.test.ts` 10),
24 integration tests (4 files — `test/tooling-gates.test.ts` contributes 12 after its granted fixture
grew from one bare record to a whole pack fragment), `eslint .` clean, every typecheck project and
`tsconfig.tests.json` clean, and `pnpm build` emitting the same chunks as CORE-002 (4,336.73 kB
`rapier-*.js`, 797.75 kB app chunk) because `apps/web` reads no content. **The content column is a
pass rather than a skip for the first time:** `pnpm content:validate` exits 0 over the shipped pack —
4 files, 0 errors, 1 warning — and the warning is the packet's own pending edge into
`zone.hallway_north_1` (CONTENT-002 turns it into a record). `recordCount` in that output is ARCH-001's
object-node count, not a record count; per-kind truth is in `kindCounts` (flag 1, props 6, zone 1). The
assets gate is still a loud skip — no packet has produced media for `content/palettes` yet.

The CONTENT-002 row was measured on `task/CONTENT-002-hallway-blockout`: 570 unit tests (30 files —
`tools/content-validate` now contributes 72 across three suites, `packages/content/src/index.test.ts`
still 10), 24 integration tests (4 files, unchanged), `eslint .` clean, every typecheck project and
`tsconfig.tests.json` clean, and `pnpm build` emitting the same `rapier-*.js` (4,336.73 kB) and app
chunk (797.75 kB) as CORE-002 and CONTENT-001 — `apps/web` still reads no content. The content column
is a second real pass: `pnpm content:validate` exits 0 over the shipped pack — 6 files, 0 errors,
1 warning — and the warning changed identity: CONTENT-001's pending `zone.hallway_north_1` edge is now
a declared zone, and the one left is `item.bottle_rocket`, the bottle-rocket locker's payload. The
assets gate keeps its loud skip. `docker:build` and `e2e` were not run locally and stay skip-gated
(DEPLOY-001 / SMOKE-001).

The CHAR-001 row was measured on `task/CHAR-001-roger-placeholder-model`: 584 unit tests (30 files —
`tools/content-validate` now contributes 86 across three suites, up 14 from the character schema and pack
suites, `packages/content/src/index.test.ts` still 10), 24 integration tests (4 files, unchanged),
`eslint .` clean, every typecheck project and `tsconfig.tests.json` clean, and `pnpm build` emitting the
same `rapier-*.js` (4,336.73 kB) and app chunk (797.75 kB) as CORE-002, CONTENT-001 and CONTENT-002 —
`apps/web` still reads no content, so the new record ships as data nothing loads (XWR-1). The content
column is a third real pass: `pnpm content:validate` exits 0 over the shipped pack — **7 files**, 0 errors,
1 warning — with `kinds — char: 1, flag: 1, props: 26, zones: 2` and five schemas loaded; the warning is
still `item.bottle_rocket`, and the pack no longer carries the `char.` prefix's
"no content schema registered" warning, which is what the borrowed schema file buys. Three Content / Map
paths are borrowed and listed for sign-off in the packet's XWR preamble. The assets gate keeps its loud
skip. `docker:build` and `e2e` were not run locally and stay skip-gated (DEPLOY-001 / SMOKE-001).

The PRNK-001 row was measured on `task/PRNK-001-prank-executor`: 648 unit tests (32 files —
`packages/game-core/src/pranks/` contributes 56 across two new suites, `tools/content-validate` now 94
across three), 24 integration tests (4 files, unchanged), `eslint .` clean, every typecheck project and
`tsconfig.tests.json` clean, and `pnpm build` emitting the same `rapier-*.js` (4,336.73 kB) and app chunk
(797.75 kB) as CORE-002, CONTENT-001, CONTENT-002 and CHAR-001 — `apps/web` still does not import the
executor. The content column is a fourth real pass: `pnpm content:validate` exits 0 over **9 files**, 213
records, 0 errors and **13 warnings** — the count left 1 because this packet authored references to eight
`cue.` / `vfx.` / `bark.` ids no manifest defines, and `pack.test.ts` now carries those 13 as a named debt
ledger rather than a tolerance (Notes 4). **This branch's first CI run was red at typecheck, and the red
had been hiding a suite that had never run.** Eight errors: seven were one `const` arrow TypeScript would
not accept as a `never` return, so no `fail()` guard narrowed anything, and the eighth a zone hook typed
`string` where the gate wants `@rbr2/shared`'s `ZoneId`. Once `executor.test.ts` collected, five of its 27
cases failed on their own fixtures — `createFixedLoop`'s 250 ms frame clamp turned `pump(1000)` into zero
ticks, one case fed the parser a three-stage flow the parser exists to reject, one inherited the single
active-run slot from an earlier case, and two assumed pack content that does not exist (a second fire
alarm, a cooldown on the prank 04:87 gives none). No executor behaviour was wrong. Notes 12-13 carry the
write-up, including the packet's own prose naming API that never shipped. The assets gate keeps its loud
skip (ART-001); `docker:build` and `e2e` were not run locally and stay skip-gated (DEPLOY-001 /
SMOKE-001).

The SMOKE-001 row was measured on `task/SMOKE-001-playwright-smoke`: 803 unit tests (39 files) and 39
integration tests (6 files) unchanged — this packet adds no node test — `eslint .` clean, every typecheck
project clean with `e2e/**` and `playwright.config.ts` now inside `tsconfig.tests.json`, `pnpm
content:validate` at 10 files / 227 records / 0 errors / the same 13 ledgered warnings, and `pnpm build` at
4,336.73 kB `rapier-*.js` with an **822.60 kB** app chunk against PRNK-001's 797.75 kB. That growth is not
this branch's: it is UI-001's HUD and CUT-001's cutscene entering boot's import graph, which is exactly the
fact their missing rows should have recorded. **The e2e column is a pass for the first time:** 7 Playwright
tests against `vite preview` over `apps/web/dist`, on the host's Chrome with ANGLE SwiftShader, three
consecutive runs at 9.3s / 11.1s / 11.2s, one worker, no retries. One flake was found and fixed rather than
retried away: the `?debug=0` case read `loop.stats.ticks` once, and `bootGame` returns the moment `__rbr2__`
exists — on a loaded box, before the loop's first tick — so it polls now. `perf`, `assets` and `docker:build`
keep their loud skips; `e2e` has been deleted from `tools/ci/skip-gate.mjs`, because a gate that runs must
not keep a skip record. What the browser cannot drive yet — walking Roger, pulling a prank — is recorded as
findings F-1 to F-3 and as annotations on the run, not as a skip.


Skips are recorded with reasons in `artifacts/gate-skips.json` (08 line 453);
the workflow renders them into every run summary so a skip can never be read as
a pass. `RBR2_NO_SKIPS=1` turns any skip red — set it for release tags.

Verified locally at `9bbd52d`: all nine gate commands exit 0 with the four skips
loud, and `RBR2_NO_SKIPS=1 pnpm test:e2e` / `pnpm docker:build` both exit 1.
**Superseded by SMOKE-001:** that ledger is three entries deep now — `perf`,
`assets`, `docker:build` — because `pnpm test:e2e` runs Playwright instead of
routing through the skipper, so `RBR2_NO_SKIPS=1 pnpm test:e2e` exits 0: there is
nothing left in it to skip.
**Gap found:** only `tools/ci/skip-gate.mjs` writes the ledger, so the run
summary lists the `docker:build` skip; the two Tooling validators
print `SKIPPED` + owner without recording. Wiring them in touches
`tools/content-validate/**` and `tools/asset-manifest/**` (Tooling-owned), so it
is filed as a request, not done here.
