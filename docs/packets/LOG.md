# Packet delivery log

**What this file is.** The running narrative that `PACKETS.md` used to carry: per-packet gate
measurements, the workflow decisions taken mid-wave, and the history of which gates were allowed to
skip. It moved here in the docs cleanup after CHRP-004 merged, because `PACKETS.md` had grown to 501
lines of prose around a 25-row status table and could no longer be read as a tracker.

**Rules that did not change.** Every claim below was measured on the branch named in its own
paragraph — never asserted, never back-filled. Where a paragraph contradicts an earlier one, the
later one wins and says so; that is how `assets:validate` went from loud skip to checked gate, and
how `docker:build` and `e2e` left the skip ledger.

**How to read the wording.** "this packet", "this branch" and "this PR" refer to the packet named at
the start of each paragraph, not to whatever change is in review right now.

**Where the rest of the detail lives.** Each packet's own objective, owned paths, deviations and
findings are in [`docs/packets/<PACKET-ID>.md`](./README.md). This file is the measurement record.
Current status of every packet is in [`PACKETS.md`](../../PACKETS.md); what all of it adds up to in
the running game is in [`docs/STATE_OF_THE_GAME.md`](../STATE_OF_THE_GAME.md).

---

## Workflow decisions taken during the waves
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

---

## Gate measurements, packet by packet

The rows in the PACKETS.md gate table are the summary. These are the paragraphs that say what each number was measured against, on which branch.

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

The DEPLOY-001 row was measured on `task/DEPLOY-001-container-and-manifests`: the same 803 unit tests
(39 files) and 39 integration tests (6 files), `eslint .` clean, every typecheck project and
`tsconfig.tests.json` clean, `content:validate` at the same 10 files / 227 records / 0 errors / 13 ledgered
warnings, `pnpm build` at byte-identical chunk hashes to SMOKE-001's (`rapier-tMBXwmGl.js` 4,336.73 kB,
`index-BABwwBF5.js` 822.60 kB — which is what makes the immutable-tag rule in `overlays/prod` worth
following), and **7 Playwright tests green in 8.5s** against `vite preview`, re-run here specifically to
prove the packaging did not disturb boot. **The `docker` column stops being a skip for the first time:**
`pnpm docker:build` builds `rbr2-web:ci` and asserts the container runs as `uid=101`; 93 MiB. Past the gate
row the image was run and probed — `/healthz` 200 `ok`, `index.html` `no-cache`, assets `immutable` with
exactly one `Cache-Control`, `rapier-*.js` gzip at 1,645,191 of 4,336,735 B, deep link 200 `text/html`,
missing asset 404, dotfile 403, `40/40/80` body limits, `server_tokens off` — and **Chrome 159 loaded it
with 0 CSP violations and a DOM byte-identical to `vite preview` of the same `dist`**, which is the claim
that matters: the container serves the page the smoke gate already vouches for. Manifests render 5
resources per overlay and pass `kubeconform --strict` at 5 valid / 0 invalid. `assets` keeps its skip
(ART-001). **Nothing was applied to a cluster**: no CD job was added (07:489), and the registry,
ingressClass and TLS-issuer questions at the top of `deploy/README.md` belong to the operator. The two
findings worth reading before approving are in `docs/packets/DEPLOY-001.md` — F-1, where `style-src
'self'` would have silently stripped the HUD's runtime styling in production, and F-5, where running the
ConfigMap drift check in the same command as the generator is a guaranteed false pass.

The CHAR-002 row was measured on `task/CHAR-002-prefab-parameter-schema`: 822 unit tests (39 files —
`tools/content-validate` now contributes 113 across three suites, up 19 from this packet's 17 schema and 2
pack cases; `pack.test.ts` is at 47, `schemas.test.ts` at 48), 39 integration tests (6 files, untouched),
`eslint .` clean, every typecheck project and `tsconfig.tests.json` clean, and `pnpm build` emitting the same
`rapier-tMBXwmGl.js` (4,336.73 kB) and `index-BABwwBF5.js` (822.60 kB) DEPLOY-001 recorded — this packet adds
a schema and a record, no code to the bundle. The content column is a fifth real pass: **10 files, 243
records, 0 errors and the same 13 ledgered warnings**, 7 schemas loaded, and still no "no content schema
registered" warning for the `char.` prefix. The warning count being *unchanged* is the load-bearing half: a
new content block that named a reference nothing declares would have made it 14. `assets` keeps its loud skip
(ART-001); `docker:build` and `e2e` stay skip-gated here because nothing under `deploy/**`, `apps/**` or the
loop moved and nothing renders — `prefab` is data no code reads until CHRP-001 lands. Five of this packet's
own acceptance numbers had gone stale while it sat queued (schema files 5→7, unit baseline 584→803,
integration 24 tests/4 files→39/6, content 7 files and 1 warning→10 files and 13, app chunk 797.75 kB→822.60
kB); each is reconciled against the row that moved it in `docs/packets/CHAR-002.md` rather than quietly
re-worded here.

The CHAR-003 row was measured on `task/CHAR-003-roger-named-tier-prefab`: 829 unit tests (39 files —
`tools/content-validate` now contributes **120** across three suites, up 7 from this packet's `pack.test.ts`
cases, which take that file to 54; `schemas.test.ts` 48 and `validate.test.ts` 18 untouched), 39 integration
tests (6 files, untouched), `eslint .` clean, every typecheck project and `tsconfig.tests.json` clean, and
`pnpm build` emitting the same `rapier-tMBXwmGl.js` (4,336.73 kB) and `index-BABwwBF5.js` (822.60 kB) as
DEPLOY-001 and CHAR-002 — which is the point: this packet edits one record's numbers and adds assertions, so
nothing entered the bundle. Two files in `git diff --name-only`, one of them a test (the packet's own `tools/**`
no-touch line contradicts its acceptance criteria; finding F-2 resolves it in favour of the assertion). The
content column is a sixth real pass: **10 files, 242 records, 0 errors and the same 13 ledgered warnings**, 7
schemas. The record count is one below CHAR-002's 243 and that is this packet's doing — `recordsIn` counts
nested objects, so each `prefab.slots[]` entry is a "record" in that summary line, and this packet removed the
eighth, unused `hair` slot (finding F-4); `kindCounts` is still `char: 1` and the file list is unchanged. Two
of this packet's acceptance numbers were stale when it was claimed (content 7 files and 1 warning → 10 files
and 13, integration 24 tests/4 files → 39/6). `assets` keeps its loud skip (ART-001);
`docker:build` and `e2e` stay skip-gated here because nothing under `deploy/**`, `apps/**` or the loop moved and
Roger still renders as primitives — the prefab is data no code reads until CHRP-001 lands, and the silhouette
test that would justify a browser run belongs to DSGN-001.

The CHAR-004 column was measured on `task/CHAR-004-generic-tier-shared-base` with `main` at `ddae2b5` in the
same worktree — **this branch adds the four generic records; CHAR-003's Roger record is untouched.** Twelve
files in the shipped pack (10 on `main` plus these two), 316 counted nested records (`main`: 242), 0 errors, 13
warnings; the warning count is unchanged from the CHAR-003 row, which is what "this packet authored no dangling
reference" means here, and `kindCounts` reports `char: 5` (`main`: 1). Unit tests: 996 (45 files), the
load-bearing line being `tools/content-validate/src/pack.test.ts` at 59 — 54 on `main`, and the five-test delta
is exactly this packet's five new cases; five more shipped-pack cases were widened so the tier is read at all
(file list, `kindCounts`, the one-player/authority rule, the debug-label count 30 → 34, the prefab-coverage
loop). Integration 39/6 and both typecheck passes
unchanged; `pnpm build` emits the same two chunks under the same names. The record count is 242 → 316 and that
arithmetic is this packet's: `recordsIn` counts nested objects, and each generic prefab contributes 18 of them
(finding F-5). The
converter ran for measurement, not for committing: `rbr2-charpipe --pack packages/content/json --out /tmp/charout
--json` compiles 5 records into **2** assets (40 nodes, 968 triangles, 64,844 bytes), reporting the
teacher, student and principal each `shared` into `char.generic_hall_monitor`, the lowest generic id; that is
CHRP-001's one-body rule doing the work, now guarded from the pack side too. `assets` keeps its loud skip
(ART-001, and committing `.glb`s is CHRP-003's job), `char:build` / `char:check` still await XWR-5, and nothing
under `apps/**` moved — CHRP-001's landed, but no runtime code reads a `prefab` yet.

CHRP-003's row is the first with a **checked** `assets` column, and it supersedes that last sentence.
`pnpm assets:validate` is not wrapped by `tools/ci/skip-gate.mjs` at all — the loud skip is the
`@rbr2/asset-manifest` CLI's own line — so committing `assets/characters/` (2 `.glb`, 2 binders,
`manifest.json`; 64,844 bytes) turned it from `SKIPPED (not a pass): assets/ does not exist yet … (owner:
ART-001)` into `1 manifest(s), 2 entry(s), 0 error(s), 0 warning(s)` with no edit to CI or to the skip ledger.
Unit tests 996 → 1006, all ten new ones in `tools/asset-manifest/src/manifest.test.ts` (5 for the `char.`
namespace, 5 over the shipped tree). Integration 39/6, content 12/316/0/13 and the two build chunks are
unchanged; nothing bundles the binaries. Two things stay open behind it: the now-false `assets` record at
`tools/ci/skip-gate.mjs:41-45` and the CI step title that still promises a skip (**XWR-2**, the human's), and
the root `char:build` / `char:check` scripts (**XWR-5**), which is why the converter was measured through
`node --experimental-strip-types tools/charpipe/src/cli.ts` directly. The committed tree follows charpipe's
naming rather than the packet's — `assets/characters/<assetId minus char.>/<…>_body_base.glb` plus
`<…>_binder.json`, one directory per asset — because a shared base cannot be named after four records at once;
see `docs/packets/CHRP-003.md` F-1/F-2/F-5, filed as CCR-3 and CCR-4.

The RNDR-002 row is **transcribed from that packet's own delivery note** (`docs/packets/RNDR-002.md`, "Gates run on
this branch"), not re-measured by ARCH-003 — it is in this table because the row was missing while its merge was
already trunk, and because ARCH-003's build is the check on it: ARCH-003 re-ran `pnpm build` on top of `b9bd011` and
got the identical four chunk names, sizes and module count that note records. 46 files / 1050 tests is therefore the
first honest unit baseline for the renderer's glb path, and its e2e column is a real 7/7 rather than the skip every
Wave 2 content row above it carries.

The ARCH-003 row was measured on `task/ARCH-003-render-entity-visual-state` from `b9bd011`: 1067 unit tests (47
files — the 17 new ones are the whole of `packages/shared/src/renderer.test.ts`), 39 integration (6 files,
untouched), `eslint .` clean, every typecheck project and `tsconfig.tests.json` clean, and `pnpm build` emitting
`rapier-tMBXwmGl.js` 4,336.73 kB, `index-BYwpi_4x.js` 831.84 kB, `gltf-loader-BDh1kgPu.js` 47.05 kB and
`index-DsvRwXOX.css` 1.21 kB from 78 modules — byte-for-byte the RNDR-002 row. That is the acceptance test this
packet needed: `@rbr2/shared` sits in every import graph, so a runtime change here would move `index-*.js`, and the
identical hashes say the new vocabulary tuples and two helpers tree-shook away. `content` (12 files, 316 records, 0
errors, the same ledgered 13 warnings) and `assets` (1 manifest, 2 entries) are unchanged, and **`e2e` was run rather
than skipped** — 7/7 twice, 7.8 s then 8.2 s after these final edits — because a contract the renderer is about to
start consuming deserves proof that boot
survives it. `git status --short` at the end is two paths, both `packages/shared/src/`; `packages/render-three/**`,
`apps/**`, `packages/content/**`, `tools/**` and `assets/**` are untouched, so RNDR-002's duplicate slot lists stay
duplicate here (that collapse is now a Renderer/Characters follow-up, `docs/packets/ARCH-003.md` F-2/F-3).

The DSGN-001 row was measured on `task/DSGN-001-character-designer-v1a` from `60475d3`: 1093 unit tests (50 files — the
26 new ones are `apps/character-designer/src/{state,io,silhouette}.test.ts`), 39 integration (6 files, untouched),
`eslint .` clean, all 16 typecheck projects plus `tsconfig.tests.json` clean, and `pnpm build` emitting
`rapier-tMBXwmGl.js` 4,336.73 kB, `index-BYwpi_4x.js` 831.84 kB, `gltf-loader-BDh1kgPu.js` 47.05 kB and
`index-DsvRwXOX.css` 1.21 kB — byte-for-byte the ARCH-003 and RNDR-002 rows again, which is the point: root `pnpm build`
is `--filter @rbr2/web`, so a new workspace package that `apps/web` does not import must not move a byte of it, and it
did not. `content` (12 files, 316 records, 0 errors, the same ledgered 13 warnings) and `assets` (1 manifest, 2 entries)
are untouched because the pack and `assets/**` are no-touch for this packet — the designer reads
`packages/content/json/characters/` through three GET-only dev-server routes and writes only through a download.
**`e2e` was run rather than skipped** (7/7) even though `apps/web/**` is untouched, because this packet changes what
`pnpm install --frozen-lockfile` resolves; that install is CI's first step and the container's, and it passes.
`docker:build` stays a genuine skip: no docker daemon on this box, and no `deploy/**`, `Dockerfile` or `.dockerignore`
change. `git status --short` at the end is two paths — `apps/character-designer/` and the 13-line
`apps/character-designer` importer block in `pnpm-lock.yaml`. Nothing under `packages/**`, `tools/**`, `e2e/**`,
`docs/context/**` or `deploy/**` moved; `pnpm-workspace.yaml` needed no entry, since it already globs `apps/*`.

The DSGN-002 row was measured on `task/DSGN-002-live-gltf-preview`, **stacked on DSGN-001's head `a3ec149`** rather
than on `main` — the app it extends is still in review, so a `main`-based branch would have had to re-add it. 1122 unit
tests (52 files — the 29 new ones are `apps/character-designer/src/{preview,dev-route}.test.ts`), 39 integration
(6 files, untouched), `eslint .` clean, all 16 typecheck projects plus `tsconfig.tests.json` clean, and `pnpm build`
emitting ARCH-003's / RNDR-002's / DSGN-001's chunk names and sizes byte-for-byte again, on the same argument as
DSGN-001's row: root `pnpm build` is `--filter @rbr2/web`, and this packet adds a dev-server route and a renderer
dependency that `apps/web` never imports. What did move is the designer's own bundle — 156 modules → 180, one
181.52 kB chunk → `three.webgpu` 744.41 kB + `gltf-loader` 47.05 kB + `index-Cq36baFl.js` 966.15 kB — because the
preview renders through `render-three` (07:25) and CCR-5 asks 07 to say a dev-only tool may pay that. `content` and
`assets` are unchanged, and `pnpm install --frozen-lockfile` passes against the committed lockfile with the two new
workspace links (`@rbr2/render-three` as a dependency, `@rbr2/charpipe` as a devDependency). **Two of the packet's
acceptance bullets are unmet and are recorded as such rather than rounded up**: the Browser bullet (the preview on the
WebGL2 fallback path) has never been painted in a browser — `e2e`'s 7/7 drives `apps/web`, not this panel, and DSGN-001
handed the designer's first real browser test to this packet, which did not land it either — and there is no screenshot
or video. `docker:build` was not run (no daemon here). Its *Deviations* section declares the paths the packet did not
name (`vite.config.ts`, `index.html`, `package.json`, `pnpm-lock.yaml`, and the new `src/dev-route.test.ts`), its
*Findings* carries the route-prefix collision (F-2) that only an over-the-wire test can see, and `git diff --name-only
main...HEAD` on this branch also contains DSGN-001's whole app — that is the stack, not a second packet riding along.

The CHRP-004 row was measured on `task/CHRP-004-mobile-readiness-constants`: 1137 unit tests (53 files — the 15 new
ones are `packages/render-three/src/character-budget.test.ts`, on the borrowed path 08:82 whose sign-off this PR asks
for), 39 integration (6 files, untouched and n/a per the packet), `eslint .` clean, all 16 typecheck projects plus
`tsconfig.tests.json` clean, and `pnpm build` emitting the same five chunk names, the same sizes and the same 78
modules as ARCH-003 / RNDR-002 / DSGN-001 / DSGN-002 for the fifth packet running — which *is* this packet's
acceptance proof: a character budget table that nothing imports adds nothing to the bundle, and two guards (a walk
of `apps/**`, a package-root re-export check) are what keep that true instead of merely current. `content` and
`assets` are unchanged, `docker:build` was not run (no daemon here) and `e2e` is 7/7 unchanged — all three n/a per
the packet, which says outright that nothing here is implementable enough to drive a browser. Its *Findings* are the
useful part: the renderer now holds two character-budget tables on two different keys (F-2); the mobile plan asks at
once for a 25 m named-character immunity and an 18 m mobile draw distance (F-3, pinned as a named-debt test rather
than quietly fixed); and two of the six fields — draw distance and character update rate — have no canon line at
any tier, only plan docs (F-4, folded into CCR-2). The one decision a human may want to revisit is Deviation 1: what
`low` means on a desktop. This packet chose "desktop keeps the WebGL2 cast" over handing the mobile row to a quality
setting, because 07:190 will not let a renderer thin the authority cast.

The SMOKE-002 row was measured on `task/SMOKE-002-ci-deterministic-smoke` with `main` at `296762d`, and it
is the first row in this file whose subject is a gate rather than a feature. **The diff is three tests in
`e2e/smoke.spec.ts`, the helpers they share, and this paperwork** — no engine, no shell, no config. So
`pnpm build` emits the same five
chunks at the same sizes as CHRP-004 / ARCH-003 / RNDR-002 / DSGN-001 / DSGN-002 for the sixth packet
running (78 modules; `rapier-tMBXwmGl.js` 4,336.73 kB, `index-BYwpi_4x.js` 831.84 kB,
`gltf-loader-BDh1kgPu.js` 47.05 kB, `three.webgpu-DwerPy5y.js` 744.41 kB, `index-DsvRwXOX.css` 1.21 kB);
53 files / 1137 unit tests and 6 / 39 integration tests unchanged; content unchanged at 12 files / 316
records / 0 errors / 13 warnings; assets unchanged at 1 manifest / 2 entries; typecheck clean — and lint
went red once on this diff itself, the sim-rate line having been written as a `console.log` where
`eslint.config.js:113` allows only warn/error; the fix is `console.warn` inside the spec, not a wider
ruleset, which is the precedent DEPLOY-001 set at its own F-4; and the browser gate 7/7 four times over —
three consecutive runs (8.9 s, 6.1 s, 9.2 s) plus one
pinned to a single core with `taskset -c 0` (7/7 in 16.6 s), and the two timing tests green seven more times
under starvation (`/tmp/loopfix2.log`: one core, two cores, CDP 8× and 32×, 4K raster).
`docker:build` was not run (no daemon here) and
is n/a: `deploy/**` untouched.

What it fixed: ARCH-004's PR came back red on *Gravity integrates on the fixed step* with
`Expected: > 0.5 / Received: -0.32017` on a runner where nothing physics-facing had changed. That failure was
reproduced on this box by loading the *`main`* spec under CDP CPU throttling: at 8× the page rendered
**1.4 fps**, the test's 300 ms sleep bought **5 fixed steps**, the capsule fell **0.0875 m**, and the
assertion failed — same shape, same direction. Inverting the shipped threshold says what the assertion was
actually demanding: with `GRAVITY_Y = −24` and `dt = 1/60`, `n` steps from rest cover `24·dt²·n(n+1)/2`
metres, so `> 0.5 m` is a demand for **twelve** steps inside a 300 ms sleep (≥ 40 ticks/s), and because
`createFixedLoop` grants a frame at most `MAX_STEPS_PER_FRAME = 5` steps and drops the backlog, that is ≥ 8
*rendered fps* from a SwiftShader runner. CI's 0.32017 m is that expression at **nine** steps; its
neighbouring assertion, 35 ticks in a one-second window, is exactly `5 × 7` — a seven-fps runner pinned to
the cap. Rapier was integrating gravity correctly at every one of those steps; the spec's own failure message
("Rapier is not integrating gravity correctly") was the wrong diagnosis of a frame-rate assertion wearing a
physics label.

The replacement stops reading the wall clock. Windows open and close on `loop.stats.ticks` (`advanceTicks` /
`waitForTicks`); gravity is asserted against a closed-form velocity oracle (`Δvy = GRAVITY_Y · dt · n`,
measured −8.00001 against −8.00000 for 20 steps at throttle 1×/4×/8×/16× — 0.4 ppm, the same at 1.4 fps as at
56 fps); distance becomes a slack band between the discrete step sum and the continuous integral (`+ 0.6 m`,
which is what finding F-3's measured ambiguity requires rather than the ± 0.2 m the packet's own acceptance
line asked for). The loop test dropped its one-second wall-clock window too, and only after three floors
against that window went red: the exact ceiling at 32× throttle (83 against `>= 85`), `0.8 × ceiling − 5` on
a one-core run (42 against `>= 43`, two runs after it had passed twice), and `20 × seconds` on the next
one-core run (20 against `>= 21`) — the same core, running Chrome, SwiftShader and the preview server,
delivered 42, 35 and 20 ticks in identical windows of identical code (F-5). What ships instead is a window
the loop itself closes (`waitForTicks(+60)`) and two bounds that are exact at any frame rate: sixty fixed
steps arrived, at least one frame rendered alongside them, and `ticks ≤ 5 × frames` — the spiral-of-death
cap stated as an identity, which is the half the flat `> 30` never had. Two honest weakening notes ride
along: `MAX_STEPS_PER_FRAME` is now a test-local literal because ARCH-004 deletes that import with
`stepRenderFrame` and the spec held the only live reference in the repo (F-1), and the sim *rate* is printed
(`N ticks/s, M× slow motion`) rather than asserted, so a loop that stepped once per rendered frame would
still pass this test above twelve fps, where the cap stops binding.
throwaway starvation harnesses are the evidence and are deliberately **not** committed — CDP
`Emulation.setCPUThrottlingRate`, and the same page at 3840×2160 with no emulation at all (9.96 fps, where
the old sleep bought 18 of 60 requested ticks while the tick-gated window measured `Δv = −12.39997` against a
closed form of −12.40000). The throttle knob turned out to be a noisy proxy for a starved runner: the same
page at the same rate produced 1.4 fps once and 29.8 fps twice on reruns (F-6), which is why the pixel-load
harness exists.


---

## Which gates were allowed to skip, and when that stopped

Skips are recorded with reasons in `artifacts/gate-skips.json` (08 line 453);
the workflow renders them into every run summary so a skip can never be read as
a pass. `RBR2_NO_SKIPS=1` turns any skip red — set it for release tags.

Verified locally at `9bbd52d`: all nine gate commands exit 0 with the four skips
loud, and `RBR2_NO_SKIPS=1 pnpm test:e2e` / `pnpm docker:build` both exit 1.
**Superseded by SMOKE-001:** that ledger is three entries deep now — `perf`,
`assets`, `docker:build` — because `pnpm test:e2e` runs Playwright instead of
routing through the skipper, so `RBR2_NO_SKIPS=1 pnpm test:e2e` exits 0: there is
nothing left in it to skip.
**Superseded again by DEPLOY-001:** the live set is **two** — `perf` and `assets`.
`docker:build` has been deleted from `tools/ci/skip-gate.mjs`, and the sentence above this one is now a
historical note: `RBR2_NO_SKIPS=1 pnpm docker:build` **passes** (measured, not asserted). Note that
`artifacts/gate-skips.json` is append-only and still carries five retired `docker:build` records — current
skips must be read from `tools/ci/skip-gate.mjs`, never from whether the ledger mentions a gate — the
ledger is local, gitignored state (`artifacts/` is `.gitignore:15`), not a committed record.
**Gap found:** only `tools/ci/skip-gate.mjs` writes the ledger, so the run
summary lists the `docker:build` skip; the two Tooling validators
print `SKIPPED` + owner without recording. Wiring them in touches
`tools/content-validate/**` and `tools/asset-manifest/**` (Tooling-owned), so it
is filed as a request, not done here.
is filed as a request, not done here.

---

## WRLD-002 — boot now boots the content pack (branch `task/WRLD-002-boot-content`, not merged)

`apps/web` no longer decides what the world is. `BootOptions` gained `contentZones` / `contentProps` /
`contentCharacters`, `main.ts` is the single place that names `@rbr2/content`'s shipped
`SHIPPED_ZONES` / `SHIPPED_PROPS` / `SHIPPED_CHARACTERS`, and boot reports what it booted:
`content-loaded: zone.hallway_north_1, zone.north_entrance + player capsule; content pack: 2 zones,
26/26 props placed, 5 characters`. The hallway stub survives exactly as the packet asked — as a fallback
that says so (`content: FALLBACK stub`) — with one correction to the packet's
own wording: `buildHallwayMainStub()` lives in `packages/render-three/src/hallway-stub.ts`, which is
No-touch and unchanged. What got demoted is the shell's *zone choice*: `hallway.main` is only named as
the active zone when the pack yields nothing. `packages/content/src/index.ts` grew the accessors, in the
shape `packages/loader`'s `validateRecord` already accepts, so shell → loader → store consume one set of
records.

Things that only showed up while running it:

- **The debug overlay has no free line.** `formatDebugOverlay` (game-core, No-touch) owns the segment
  list, and its `content:` slot prints `contentErrors` — the validator's live count, which is CONTENT's
  and arrives as `null` → `none`. Boot substitutes the pack line into that slot instead of inventing a
  second line. The first attempt substituted everything *from* the segment onward and quietly deleted
  `save: ok · empty`; `apps/web/src/boot.test.ts` now asserts the tail survives, and a throwaway
  real-Chrome probe over `vite preview` is the second lock:
  `… physics: rapier · bodies 1 · 60 Hz zone: none heat: 0/0.00 score: n/a authorities: none content:
  zones 2 / props 26 / chars 5 save: ok · empty`.
- **Props are boxes from their own bounds, not bodies.** Render size comes from the AABB span and the
  position from the bounds centre, not the ground `position`; a prop with no usable AABB is counted
  unplaceable in `props N/M placed` rather than given a synthetic cube. The overlay's `bodies 1` is still
  honest — colliders are WRLD-001's.
- **One acceptance line is simply not met:** no shipped zone declares `semanticTag`, and authoring one to
  make a test pass is CONTENT's call. Flagged in the packet rather than quietly dropped.
- **The pack rides in the JS bundle now:** `index` chunk 834.55 → 862.67 kB raw (220.91 → 228.48 gzip).
  Whether pack bytes belong in the main chunk is WRLD-005's asset-serving question; flagged, not decided.

Gates on the branch: lint, typecheck, unit (**54 files / 1,197 tests**, +3 accessor cases), integration
(**7 files / 47 tests**, +1 file / +8 tests for the new `test/boot-content.test.ts`), `content:validate`
(12 files / 316 records / 0 errors / the same 13 ledgered warnings), build, e2e **7/7** — all exit `0`.
Two bars stay open for humans: the `?debug=1` screenshot (PNG at `/tmp/rbr2-debug-overlay.png`, agents
cannot attach files to a PR) and approval.

Two bars stay open for humans: the `?debug=1` screenshot (PNG at `/tmp/rbr2-debug-overlay.png`, agents
cannot attach files to a PR) and approval.

---

## WRLD-001 — props became colliders (branch `task/WRLD-001-prop-colliders`, not merged)

The pack WRLD-002 booted is now the thing that decides what the player can walk through.
`apps/web/src/world-colliders.ts` maps records → collider plans (tag decides, `bounds` sizes, bounds centre
places, yaw is deliberately ignored), `apps/web/src/boot.ts` installs them at the existing seam, and the
prop schema gained **required** `semanticTag` with D-723's thirteen values so the tag exists on every
record before it reaches the mapping. 25 of the 26 shipped props are fixed bodies; the bus stop is the one
`decoration` and stays paint. Boot's census is `bodies 26` — capsule plus 25 — and the overlay got its own
segment, `colliders: 25 of 26 props`.

Things that only showed up while running it:

- **The blockable vocabulary is unavoidably a copy of the schema's enum, three times over.**
  `packages/content` is behaviour-free (D-005), and the import boundaries let a root test see
  `apps/**` + `packages/**` but not `tools/**`, and let `tools/**` see `packages/**` but not `apps/**` —
  so the gate's list (`tools/content-validate/src/prop-semantics.ts`) and the runtime's list
  (`apps/web/src/world-colliders.ts`) cannot be one module. What makes the copies safe is
  `test/content-physics-contract.test.ts`: it imports `packages/content/src/content-package.json` directly
  — the schema, not a hand-written list — and asserts the runtime set equals the enum's blockers, the
  gate's predicate equals the runtime's, and `decoration` / `trigger` / `generic` are the only three
  outside both. `content-package.json` is no longer a build artifact nobody imports.
- **`trigger` is absent from the runtime list on purpose.** `rapier-physics.ts:252` already makes a
  `trigger` body a sensor; a fixed collider here would have un-sensored it. The pack has no trigger volume,
  so that line of the acceptance table is covered by a synthetic record through the boot seam rather than by
  authoring content this packet does not own.
- **A prop that should have blocked and did not is a thrown error, but not a dead game.** The mapping
  throws with the content id; `boot()` catches at the composition root, prints `prop-colliders: no bodies
  created — …; this pack should have been refused by content:validate (D-724)` and boots the capsule alone.
  Deviation from the packet's "throws" wording, deliberate: `content:validate` owns the case.
- **Downward probes were not enough.** Ten of the eleven integration cases centre a ray on a body, which
  cannot tell a solid cuboid from a shell. The added case fires *laterally* at torso height (`y = 1`) north
  into `prop.door.north_entrance_main` and west into the locker bank — the axis the player actually walks —
  and re-fires the same rays with `QueryFilter { onlySemanticTags: ["glass"] }`, which must return `null`,
  so the tags on the bodies are proven to be load-bearing and not decoration on a record.
- **Six paths outside the packet's owned list had to move, one onto its No-touch list.** Adding the overlay
  segment to `apps/web/src/renderer-setup.ts` meant generalising WRLD-002's whole-tail substitution
  (`withContentSegment` → `withOverlaySegment(overlay, prefix, segment)`) or it would have erased
  `save: ok · empty`; `e2e/smoke.spec.ts` — under the packet's own `e2e/**` No-touch entry — froze three
  assertions onto a collider-less world (`bodyCount: 1`, `bodies 1`, and a free-fall annotation blaming
  missing colliders when the missing thing is the floor slab). `test/boot-content.test.ts` pinned boot's
  body count and reads that overlay tail, and `test/tooling-gates.test.ts` carries a prop-record fixture that
  now needs a `semanticTag`; both moved. The two new root-level
  integration tests sit in a `test/**` the packet never claimed, and `docs/packets/LOG.md` (this paragraph)
  is not in WRLD-001's owned paths either. WRLD-002's own row already says `bodies 1` is honest "colliders
  are WRLD-001's" — that is the number this branch made false.
- **There is still no floor.** `floor` is in the enum and no shipped record uses it, so the capsule still
  free-falls; the e2e annotation now says so and points at WRLD-003. Nobody walked the capsule into a
  locker bank — the lateral raycast is the substitute evidence, and it proves geometry blocks, not that the
  controller feels it (`PLY-002`).

Gates on the branch, measured by running each command in turn: lint and typecheck exit `0`, unit **56 files
/ 1,231 tests** (+2 files / +34 tests over WRLD-002's 54 / 1,197), integration **9 files / 63 tests**
(11 in the new `test/prop-collider-physics.test.ts`, 5 in the new `test/content-physics-contract.test.ts`),
`content:validate` **12 files / 316 records / 0 errors / 13 warnings** (records and warnings unchanged),
`assets:validate` 1 / 2 / 0 / 0, build `✓ built in 2.28s` with `index` 862.67 → **866.14 kB** raw
(228.48 → **229.53 kB** gzip — +3.47 raw is the new module, not new pack bytes), e2e **7 passed (9.0s)**.
Real-Chrome probe over `vite preview` at `?renderer=webgl2&debug=1`: 28 ticks, zero page errors, PNG at
`artifacts/WRLD-001/wrld001_debug_overlay.png`. Bars left for humans: Content's sign-off on the required-tag
schema borrow, the two no-touch deviations, the screenshot attachment (agents cannot attach files to a PR),
and approval.

## WRLD-003 — the two contained zones got a floor and a perimeter (branch `task/WRLD-003-north-entrance-containment`, not merged)

There is ground under the player in both shipped zones now. `packages/content/json/props/north_entrance.json`
goes 6 → 15 records and `hallway_north_1.json` 20 → 37: **26 new `floor` and `wall` records**, every one tagged
`containment`, an absolute world AABB inside its own zone's bounds, and carrying a `debugLabel`. The shipped
pack is **52 props**; boot's census is `bodies 52` and the overlay's `colliders: 51 of 52 props` — the bus stop
is still the only paint. Both zone records are untouched, so the zone count stays at 2 exactly as the packet
asked, and no shell file changed: the packet's "if this packet finds itself editing `boot.ts`, it has drifted"
test passes trivially, because `apps/web/**` is not in the diff at all.

Containment stopped being a hope and became a validator rule in `tools/content-validate/src/validate.ts`:
`CONTAINMENT_REQUIRED_ZONE_IDS` enrols `zone.north_entrance` and `zone.hallway_north_1`; footprint probes
report a floor-coverage gap wherever a capsule would fall out of the level; perimeter probes report each
uncontained stretch of a zone's four edges; and a declared `connections[]` mouth has to be *built* — a `door`
leaving within `CONNECTION_MOUTH_RADIUS_M`, with floor on both sides. Enrolling a zone is now a deliberate edit
in two places, and `pack.test.ts` asserts that list against the manifest's declared zones so it cannot drift
silently.

What containment means at runtime is the new `test/zone-containment-physics.test.ts`: the real Rapier world
built from the shipped records, a **0.25 m** lattice over both footprints that has to find a `floor` record
under every free sample (the unsupported list is asserted **empty as a count**, never as a distance, because a
0.5 m seam is invisible to a 1 m probe and is precisely the hole the player falls through), fifteen boundary
probes — walls, front door, both classroom doors, the janitor closet, the trophy case, the notice board, the
water fountain, the fire-alarm recess, the stairwell end — that must never leave the union of the two rects,
checked **every one of 400 steps** rather than only at the end, and must come to rest within **0.15 m** of the
authored face of the record named as the stopper, with that record's body among the bodies filling the volume
the capsule finished in. All three spawns settle to `y 1.15`, and walking through a mouth arrives *inside* the
far zone's bounds rather than merely failing to escape.

Things that only showed up while running it:

- **Three smoke oracles were assertions that the world has no floor.** `e2e/smoke.spec.ts` is on this packet's
  No-touch list and still had to move. Its free-fall case dropped the *player* capsule from 12 m and read it
  falling for 1.2 s; with a slab at `y 0` the capsule lands after ~1.6 s, so the case was on its way to going
  green while asserting on a body at rest. It now drops a synthetic probe the shell creates (`smoke001.probe`,
  not a content record, so no zone rule or collider census is involved) and **re-arms** it to 40 m — via
  `setTransform`, which teleports and zeroes linear velocity — just before the cutscene case's resumed-fall
  window, because one 12 m drop does not outlive that window. The case asserts its own precondition (the probe
  is still above 35 m when the window opens) so no future slab can quietly turn the gravity assertion back into
  a tautology. `setTransform` was added to the structural `Rbr2Handle` type for it. The freeze/resume logic
  itself was never what was broken.
- **WRLD-001's trigger test was the same trap in another file.** `test/prop-collider-physics.test.ts` probed
  downward under a `trigger` volume and expected to hit nothing — a floor-less world restated as physics. It
  now asserts what it meant: the trigger is not what a downward probe finds, and a lateral ray at walking height
  through the trigger volume still finds nothing, so the doorway stays non-solid.
- **Containment is keyed to zone identity, so a fixture that borrows a real zone id inherits the world's
  rules.** `test/tooling-gates.test.ts`'s clean pack declared `zone.north_entrance`; the moment that zone
  needed a perimeter, a CLI-contract fixture about schema versioning and exit codes began failing geometry
  checks. Its zones are now `zone.tooling_gate_north` / `zone.tooling_gate_field`, which keeps the case about
  id grammar. A waiver so tooling fixtures can opt out of containment is the alternative this packet did not
  decide to build.
- **Floors stand on the datum, so spawns start inside their own slab.** Rule 1 keeps every blockable inside its
  zone's `bounds`, and `bounds.min.y` *is* the walking plane, so the only legal place for a slab is `y 0 → 0.2`
  and thickness grows upward; spawn points declare `y 0`, the plane rather than the top face, so the capsule
  starts 0.2 m into its own floor and Rapier lifts it to rest at `y 1.15`. It works, and the containment test
  pins that height at every spawn, but "spawn `y` is the plane" is a convention no document states — floor 2
  (3.2 m) and a real stair flight will need it written down before someone authors a spawn into a slab.
- **The perimeter rule reads stricter than it is.** The mouth exemption is measured along the edge's running
  axis (`CONNECTION_MOUTH_EXEMPTION_M = 2` m either side of the connection), so a parallel edge inherits the
  window: in a zone no wider than twice the exemption, a hole in the wall opposite a doorway passes. That is
  why the fixture's open-edge expectation is `['east', 'west']` rather than three edges. Flagged, not decided.
- **No `rail` and no new `stair`, and the packet's example ids named both.** The stairwell got
  `prop.floor.hallway_north_1_slab_stairwell` — a floor for the landing — and the flight is still WRLD-001's
  single stair cuboid. Once the slabs and perimeters are in, neither contained zone exposes a drop inside its
  own bounds, so there was no ledge to rail; whether the mezzanine behind the example id
  `prop.rail.north_entrance_mezzanine_edge` exists as geometry at all is Content's call, and this packet did not
  invent a level feature to satisfy an example.

Gates on the branch, measured by running each command in turn: lint and typecheck exit `0`, unit **56 files /
1,233 tests** (+2 tests over WRLD-001's 56 / 1,231, both in `tools/content-validate/src/pack.test.ts`),
integration **10 files / 66 tests** (+1 file / +3 tests, all three in `test/zone-containment-physics.test.ts`),
`content:validate` **12 files / 446 records / 0 errors / 13 warnings** with `props: 52, zones: 2` — those
thirteen warnings are WRLD-001's and WRLD-002's thirteen, unchanged, none of them a record added here — build
`✓ built in 1.86s` with `index` 866.14 → **877.65 kB** raw (229.53 → **230.90 kB** gzip; the +11.51 kB is
twenty-six more content records riding in the bundle, since this packet adds no runtime code), e2e **7 passed
(9.5s)**. Bars left for humans: Content's sign-off on both declared borrows (`packages/content/json/props/**`
and `tools/content-validate/`), the `?debug=1` four-direction walk with one screenshot per zone, the two

A second pass had to happen, because `pnpm test:e2e` went machine-dependent on this branch's world — not
physics-dependent (finding 7 in the packet file). Two windows in `e2e/smoke.spec.ts` were anchored to *when
the runner polled* rather than *how far the simulation had stepped*. The containment pair was sampling
Rapier's 44-step depenetration of a capsule that spawns inside its own new slab, so the same commit of the
same build read 1.79e-3 m of drift on one box and 1.35e-3 m on another against a `1e-3` m bound — green where
the window happened to open near tick 20, red near tick 17. And the cutscene case's resumed fall still guarded
on `PROBE_REARM_Y − 5`, a margin priced back when the probe started its drop at 12 m: at `−24 m/s²` the
window's own 30 steps spend 3.10 m of it, so 5 m bought about eight steps, and the second of three
consecutive runs opened 40.6 steps after the re-arm (≈10 of them outside the window) and failed as
`probe reached y=34.36 mid-window — it found the floor`. The suite now settles `CONTAINMENT_SETTLE_TICKS =
120` fixed steps — the same 2 s `test/zone-containment-physics.test.ts` asks for — before either read,
re-arms the probe immediately before the window it samples, and derives the airborne guard from the same
closed form the assertion uses (`MIN_AIRBORNE_Y = 12.70`, which allows `OUTSIDE_WINDOW_SLACK_TICKS = 60`
steps of Playwright round trips outside the sampled 30). No physics bound moved: `1e-3`,
`toBeCloseTo(PLAYER_REST_Y, 2)`, `|vy| < 0.05` and `expectFell`'s one-step slack are unchanged, and
`playwright.config.ts` still runs `workers: 1` with `retries: 0` — the repeats below are evidence, never
retries. The battery was then re-run on that tree: lint and typecheck exit `0`, unit **56 files / 1,233
tests**, integration **10 files / 66 tests**, `content:validate` **12 files / 446 records / 0 errors / 13
warnings**, build `✓ built in 4.64s` at the same chunk sizes as above, and `pnpm test:e2e` **7/7 three times
in a row** (13.5 s, 13.1 s, 12.4 s) — six consecutive green runs across the two batteries, against four green
and one red before the fix.

no-touch deviations, and approval.


## INP-001 — the keyboard finally reaches an `InputState` (PR #38, merged 2026-12-20 at `30ed8ff`)

`packages/input` was one `createInput()` returning a permanently empty state, and `boot()` called it under
`if (!deps.input)` and threw the result away. Both are gone. `DEFAULT_BINDINGS` binds **7 of the 14**
`ALL_INPUT_ACTIONS` on **14 sources** (WASD plus arrow aliases, `Space`, `KeyE`, `KeyF`, `ShiftLeft`,
`Escape`, left button), with the constructor asserting every code appears once;
`KeyboardMouseInput` implements `IInput` with a 3×3 vector table, per-tick `look` and wheel accumulators,
and `pressed`/`released` sets that only `beginTick()` retires; and `boot()` now owns the whole lifecycle —
construct, `attach(inputTarget ?? host.window)`, a fixed-loop system named `input` that calls `beginTick()`
before any consumer, `detach()` on dispose, and a live `GameHandle.input` the `?debug=1` overlay reads. The
overlay's key and button counts are derived from `input.stats().boundSources/listeners`, not typed in.
`packages/input` carries **3 files / 52 tests** and `apps/web/src/boot.test.ts` grew to **45 tests**; the
whole unit battery reads **59 files / 1,291 tests**.

The packet's `MockInput` parity check had nowhere legal to live, and that was the interesting part. The lint
boundary in `eslint.config.js` keeps `@rbr2/testing` importable only from the integration project, and the
only `@rbr2/input` unit test files are the forbidden target — so neither `packages/input`'s own tests nor
`test/` could hold both names on its own. `test/input-mock-parity.test.ts` is the file the boundary permits,
and it asserts two `IInput` implementations against one expectations matrix: **14 rows over 13 actions**,
where `look` is the exception on both axes because `MockInput` has no pointer device to feed it. That file
is also why `KeyboardInputTarget` grew `devicePixelContentBoxSize` — the dpr probe needs a box, and `jsdom`
has none. `move` is *not* an exception: the mock already clamped its vector, so the adapter's normalised
`±1` diagonal had to be compared rather than excused.

What running it turned up, in the packet's own findings:

- **The stub's contract could not be implemented as written.** "`up`/`right` unbound" and "no wheel
  subscriptions" are the two assertions that broke first — on the packet, not the code. `DEFAULT_BINDINGS`
  binds all four cardinal actions because a movement packet (`PLY-004`) without arrow keys is not shippable,
  and the adapter subscribes `wheel` because zoom is the `look` action's only non-pointer source.
- **The sub-frame acceptance line is unachievable by either implementation.** "Key down and up between two
  ticks yields exactly one `pressed` and one `released`" describes an event log neither side keeps: a press
  and release inside one interval is invisible to polling, and the parity test pins that both
  `MockInput.state().pressed` and the adapter's are **empty** for exactly that stimulus. It is reproduced as
  the strongest adjacent observable — held across an interval yields exactly one `pressed` and zero
  `released` until the next `beginTick()` — and the text is left for Architecture to amend (finding 1).
- **Wheel uses dominant-step-wins, not last-event-wins,** because the packet forbids accumulating past the
  bound in one tick: a step whose magnitude exceeds the running value replaces it, and the clamp applies
  afterwards, so a bound of `1` means the state never reads above `1`.
- **`state().getActions()` is the live edge set,** asserted by identity across calls and cleared only by
  `beginTick()`.
- **The `input` system is deliberately outside the cutscene gate** the physics system sits inside:
  `beginTick()` retires edges and zeroes the per-tick deltas, so gating it would leave the last pre-cutscene
  frame's keys pressed for the whole timeline while physics is paused (finding 5).
- **Two things are implemented and not headless-provable here:** the pointer-lock `movementX/Y` →
  dpr-normal-metre path, and the `blur`/`visibilitychange`/`pointerlockchange` listeners (jsdom dispatches
  none of them). `boot.test.ts` pins that attach installs **9** listeners and detach removes all of them,
  which is as far as the fake target goes; the manual `?debug=1` walk and the `movementX/Y` check are still
  owed by a human.

Gate battery on this tree: `pnpm lint` exit `0`, `pnpm typecheck` exit `0`, `pnpm test` **59 files / 1,291
tests**, `pnpm test:integration` **11 files / 68 tests** with parity **2/2**, `pnpm content:validate` **12
files / 446 records / 0 errors / 13 warnings**, `pnpm assets:validate` **1 / 2 / 0 errors**, `pnpm build`
`✓ built in 5.52s` with `index-*.js` **883.80 kB** raw / 232.04 kB gzip and `rapier-*.js` unchanged at
4,336.73 kB, `pnpm test:e2e` **7/7** against `vite preview` of `apps/web/dist`.

No-touch deviations, and approval. `test/**` is on this packet's No-touch list and moved anyway: the parity
gate cannot exist anywhere else, and this PR is where the `@rbr2/testing` borrow is formally requested — the
borrow is *test-side only*: `packages/input/package.json` is untouched and none of `packages/input`'s own
tests import `@rbr2/testing`. `apps/web/package.json` gains the `@rbr2/input` runtime dependency `boot()` now
imports, root `package.json` gains `@rbr2/input` so the integration project can name both implementations,
and `pnpm-lock.yaml` records those two lines. `eslint.config.js` grants `@rbr2/input` the same one-line
exception `test/` has — read its comment with finding 2. `packages/input/README.md` is new, `test/README.md`
records the parity file's purpose, `docs/STATE_OF_THE_GAME.md` took the input rows (with its own note that
only those rows are re-measured — the rest of the page still measures `fcce371`), and `PACKETS.md` took row 5
plus the `WRLD-003` row, which this branch found still reading `IN PROGRESS` after PR #37 merged it.
`docs/RUNNING.md` is deliberately not in the diff: the overlay's new readout is the `?debug=1` panel's own
text and belongs to the shell's docs, not that page. No `packages/shared/**` file and no
`docs/context/**` file changed; the two shared-adjacent asks are the `IInput` doc-strings (finding 3) and the
acceptance text (finding 1), both flagged, neither decided here.

**Merged 2026-12-20 as PR #38 (`30ed8ff`) — that closes sub-wave 3A.** A follow-up docs branch then measured
trunk itself for the first time since `fcce371`, six merges back. On `30ed8ff`, after
`pnpm install --frozen-lockfile`: `pnpm lint` and `pnpm typecheck` both exit `0` (16 workspace projects plus
`tsconfig.tests.json`), `pnpm test` **59 files / 1,291 tests**, `pnpm test:integration` **11 files / 68
tests**, `pnpm content:validate` **12 files / 446 records / 0 errors / 13 warnings**, `pnpm assets:validate`
**1 manifest / 2 entries / 0 errors**, `pnpm build` `✓ built in 2.81s` at **90 modules** with `index-*.js`
**887.37 kB** raw / 234.07 kB gzip and `rapier-*.js` unchanged at 4,336.73 kB, and `pnpm test:e2e` **7/7 in
10.4 s**. The command half of **Exit gate 3A** was run on top of it —
`pnpm test packages/physics-rapier packages/content packages/input` → **5 files / 109 tests**, with
`boot-rapier-physics.test.ts`'s `bodyCount > 1` case among the 68 integration tests. `pnpm docker:build` is the
one gate still unmeasured: this box has no `docker` CLI at all, so the row has now been carried unmeasured
across all six of those merges rather than quietly marked green. One correction rode along, and it is this
tracker's own words: `PAL-2` is **Exit gate 3B**, not "3A's exit gate" as `PACKETS.md`'s current-packet section
first called it (`01_sequence.md` line 101 puts the walk after `PLY-002`, `PLY-004`, `RNDR-004` and
`PLY-003`; the packet file's "PAL-2 starts here" was always right). And nothing merged away the open items —
the manual `?debug=1` walk, the `movementX/Y` path and finding 1 are still owed, by a human and by
Architecture respectively.

## PLY-004 — the first thing that makes Roger walk (PR #42, merged 2026-12-20 at `4d81f56`)

Before this branch a keypress reached an `InputState` and stopped there: `INP-001` had wired the keyboard, and
no system in the loop read it. `packages/game-core/src/player/movement.ts` is that system, and `boot.ts`
registers it on the fixed loop **before** `physics` — the order is a correctness call, not a preference: the
intent applies in the tick it was read, so PAL-2 is never a frame-latency argument. On every gated tick it
turns `IInput`'s `move` / `jump` edges plus the yaw **read back off the renderer** into one `MovementIntent`
and writes it to `world.applyMovementIntent(PLAYER_ENTITY_ID, …)` — zero-wish included, because the Rapier
adapter overwrites horizontal velocity rather than accumulating it, so "no key held" has to be *said*. Facing
follows the wish direction at `turnRatePerSecond` and is exposed as `GameHandle.playerMovement`
(`getFacingYaw()` / `lastIntent()`); a requested cutscene freezes facing, position and the intent stream.
`packages/game-core/src/player/tuning.ts` carries the only three numbers the system can emit — `walkSpeedMps`
**3.2**, `turnRatePerSecond` **12**, `airControl` **0.65** — each labelled **not canon** with its derivation
written down, frozen rather than merely `readonly`. `packages/game-core/src` reads **13 files / 295 tests**,
and nothing in it names Three, Rapier or `@rbr2/testing`.

The packet's own gate was Notes 1, and the architecture owner answered it **yes** on 2026-12-20 — but with
`CameraState`, not the `CameraRigSnapshot` the note named: `IRenderer.getCameraState?(): CameraState | null`,
optional and additive, promoting the `currentCameraState()` that already existed on the concrete class rather
than minting a second spelling of one number. Movement reads `yaw` and nothing else (reading the `pitch`
sitting beside it is off-contract under D-731), and falls back to yaw `0` with **one** `reportDegradation`
call when there is no camera to read — `reportDegradation` keys by reason, which is why the two fallback tests
assert one appearance rather than sixty a second. That amendment is also the whole reason four paths outside
the owned list moved, each declared in the packet's Verification V-1: `packages/shared/src/renderer.ts` and
its contract test, `packages/render-three/src/render-three.ts` (the delegating `getCameraState()` — the rig
itself untouched), `packages/testing/src/mock-renderer.ts` (`stagedCameraState`, which `RNDR-004:130` had
already forecast), and `test/zone-containment-physics.test.ts` for finding 4 below.

What running it turned up, in the packet's own findings:

- **The read-back shape was not the shape the note asked for** (finding 1) — approved as `CameraState`, and
  `renderer.test.ts`'s optional-member enumeration had to grow a line before the first optional `IRenderer`
  member since `ARCH-004` would typecheck (finding 5). `RNDR-004`'s next optional member hits the same wall.
- **`input.beginTick()` runs before every consumer in the same tick, so `pressed()` is never true
  downstream.** `boot.ts` assembles `loopSystems = [inputSystem, ...gatedSystems]` and `beginTick()` is what
  copies current into previous, so a keydown between frames reads `held = true, pressed = false` forever
  after. Measured through a real fixed loop. The shipped workaround is narrow: the system takes
  `pressed("jump")` **or** its own rising edge off `held("jump")`, and the first tick *adopts* an
  already-held key rather than firing, so holding `Space` through loading does not launch the character.
  **Flagged, not fixed** — moving `inputSystem` after the gated systems would also move `beginTick()` after
  `onFrame()`, which zeroes the wheel and `look` deltas `RNDR-004` reads there. That is an Architecture
  decision about the input phase (finding 2).
- **In the shipped build the yaw this system reads is `0`**, because nothing in `apps/web` yet turns `look`
  into a `CameraCommand` (`grep -rn sendCameraCommand apps/web` finds no caller). The wiring points at the
  real source, so the basis follows the camera the moment `PLY-003` lands — and it is why the integration
  suite *stages* a non-zero yaw for the turn case: a test that only ever drives yaw 0 passes happily with a
  world-relative basis, which is the exact bug worth having (finding 3).
- **A fixed-loop system that always emits invalidates any test that wrote the same port by hand** (finding 4).
  `WRLD-003`'s containment probes called `world.applyMovementIntent(...)` in their per-tick callback; the new
  system overwrote each probe's intent one step before the step consumed it, and two of three cases went red
  with no change to content, physics or geometry — stashing `boot.ts` alone turned them green, which is what
  proved the cause. The file now **presses keys** on the `EventTarget` boot's adapter listens to, which makes
  its own header claim literally true. Consequence stated plainly: the probes no longer choose a speed, so
  `desiredSpeedMps` 4.8 gave way to `walkSpeedMps` 3.2 and every tick budget grew 1.5× (`PROBE_TICKS`
  400 → 600, the stairwell probe 700 → 1,050); stop coordinates, zone bounds, the every-tick containment
  check, `SETTLE_TICKS` and the stopper-prop-id assertions are untouched. `bootWorld` pins that the renderer
  answers yaw 0, so a mock that grows a real camera turns these probes red instead of strafing them into the
  wrong wall.
- **`walkSpeedMps` has just become load-bearing for another packet's gate** (finding 6): any change request
  that retunes it must re-price `WRLD-003`'s tick budgets by the inverse ratio.
- **Facing and the wish direction differ by π, and that is right** (finding 7) — facing is where he looks,
  camera yaw is where the eye looks *from*; both are in the repo's +Z→+X convention. Whoever "fixes" it
  inverts the character for `PLY-005` / `RNDR-005`.

Gate battery on the branch tip: `pnpm lint` exit `0`, `pnpm typecheck` exit `0` (16 projects +
`tsconfig.tests.json`), `pnpm test` **60 files / 1,337 tests**, `pnpm test:integration` **12 files / 77
tests**, `pnpm content:validate` **12 / 446 / 0 errors / 13 warnings** (the pack is untouched),
`pnpm assets:validate` **1 manifest / 2 entries / 0 errors**, `pnpm build` `✓ built in 5.60 s` at
**93 modules** with `index-*.js` **893.41 kB** raw / 236.01 kB gzip and `rapier-*.js` unchanged at
4,336.73 kB, `pnpm test:e2e` **7 / 7 in 10.8 s** with no assertion, bound or case changed — the only change
under `e2e/` is the header comment Deliverable 7 asked for, which had gone stale twice over. Targeted runs on
top: movement unit **26 / 26**, movement integration **9 / 9**, zone containment **3 / 3**, boot **47 / 47**,
renderer contract **30 / 30**, `packages/game-core/src` **13 files / 295 tests**. The **container gate is the
ninth and was not run**: this box has no `docker` CLI at all, no `deploy/**` file and no build config moved,
so the row is carried unmeasured as it has been since `fcce371` rather than marked green. It is one of the two
Definition-of-done boxes left unticked; the other is the attached smoke media, and **nobody has watched Roger
walk yet** — `docs/STATE_OF_THE_GAME.md`'s movement rows, the manual `?debug=1` hold-`W` clip, and exit gate
3B's "hold `W` while dragging" line all wait on a human and on `PLY-003`'s orbit respectively.

**`main` was re-measured on this merge** (`4d81f56`; the branch tip `c0ddc3c` is byte-identical to it —
`git diff 4d81f56 c0ddc3c` is empty), and the "Baseline to beat" table now carries those figures: lint and
typecheck exit `0`, unit **60 / 1,337**, integration **12 / 77**, content **12 / 446 / 0 / 13**, assets
**1 / 2 / 0**, build `✓ 5.23 s` at 93 modules with `index` **893.41 kB** / 236.01 kB gzip, e2e **7 / 7 in
13.6 s**, container still **not run**. The `30ed8ff` figures `INP-001` set are retired.


## RNDR-004 — the renderer, not the shell, owns the camera (PR #43, merged 2026-12-21 at `fd88551`; the heading said "PR pending tooling" — reconciled by `PLY-003`, which is cut from that merge, and the PR itself had to be opened by hand because this box still has no `gh` and no token)

On `main` the shell owned the numbers: `DEFAULT_CHASE_CAMERA` was an `Omit<CameraState, "target">` literal in
`apps/web/src/renderer-setup.ts:93` (distance 6, pitch −0.25, yaw, FOV), `playerCameraState()` spread it over the
player's position, and `boot.ts:918` built every frame as `{ tick, alpha, camera: playerCameraState(player) }` — so
the shell handed the renderer a finished camera sixteen milliseconds at a time, and anything the rig held was
overwritten by the next one. That is the shape `01_sequence.md` §3, D-726 and D-730 exist to remove, and this branch
removes it: the preset table and its constructor — `CameraPresetFrame`, `CAMERA_PRESETS`,
`DEFAULT_CAMERA_PRESET_ID`, `cameraFrameFor` — live in `packages/render-three/src/camera-rig.ts` and are the only
ones in the repo; `camera-follow.ts` (new) runs the follow spring, its lag bound shrinking by quality tier
(1.5 / 1.0 / 0.75 m); `occlusion.ts` (new) aims a probe ray at the capsule head, asks the adapter's own
`raycastScene`, and eases an arm **scale** rather than snapping (D-1023 — deviation **DEV-3** against D-729's 5-ray
fan); `camera-history.ts` (new) is where a frame's `target` and a player's command meet, field by field, so a command
survives the next frame instead of losing to the shell's copy; and `cameraAuthority` now defaults to `"auto"`,
resolved by `framingMode()` (`render-three.ts:1023`) — the rig holds its own framing until a `CameraCommand` or the
boot-time `initialCameraFraming` claims it, which is what makes `?cam=close` and `?cam=wide` differ on frame one
rather than after the first orbit. `DEFAULT_CHASE_CAMERA` is deleted, and the `?cam=pitch:…` spelling this packet's
first draft allowed is refused by `parseCameraModePitch` — the grammar of the flag that carries pitch now lives in the
renderer, and `apps/web` gets a note rather than a guess.

**The diff's most important number is zero.** `git diff --name-only main...HEAD | grep '^packages/shared/'` is
empty. `CameraState` grows four optional fields in ARCH-004's own terms and those fields are *consumed* here as a
request against that contract, not written unilaterally; `e2e/**` is likewise empty, so exit gate 3B's
drag-to-orbit / zoom / occlusion / preset-switch line stays with `PLY-003` (order 9) and `RNDR-006` (order 14).
`apps/web` keeps no camera arithmetic: `playerCameraFraming` delegates to `cameraFrameFor`, boot passes
`initialCameraFraming` once instead of a full camera every frame, and `renderer-setup.test.ts` (14 tests) pins that
the framing varies with the preset rather than one literal arriving every frame, and that the framing boot resolved
is the framing the rig comes up in.

Gates, measured on the final tree by running each command (Node 24.22.1, no `pnpm`, so aggregates ran as parts —
Debt 6): unit **66 files / 1,442 tests** (+6 files / +105 tests over `PLY-004`'s 60 / 1,337 — `camera-follow`,
`occlusion`, `camera-history` in `packages/render-three`, `boot-camera`, `dev-flags`, `renderer-setup` in
`apps/web`) · integration **13 / 83**, the one new file being `test/boot-camera-framing.test.ts` (6 tests) ·
`npx eslint .` exit **0** with no warnings · typecheck of `@rbr2/render-three`, `@redbulls-rampage/web` and the
root test project all exit **0** · build exit **0** at `index` **906.11 kB** raw / 239.60 kB gzip in 1.91 s (the
+12.70 kB over `PLY-004` is this packet's camera modules; no content record changed) and `rapier` 4,336.73 kB
unchanged ·
`content:validate` **12 / 446 / 0 errors / 13 warnings**, the same thirteen as trunk · `assets:validate`
**1 / 2 / 0 errors** · e2e **7 / 7 in 13.9 s**, no assertion, bound or case touched. The container gate is the
ninth and is **not run** — no `docker` CLI here (Debt 5).

Seven findings are in the packet file; three are worth the trunk's attention. **F-4**: the `?debug=1` overlay got
**no camera segment**, so D-728's "not silently run with the feature absent" is met in code (`CameraRigSnapshot`,
`occlusion.test.ts`'s port-absent case) and *not* on the panel, because formatting the panel is
`packages/game-core/**` — this packet's no-touch list. That DoD box stays unticked and the segment is a change
request to the overlay owner. **F-1**: the middle tier of D-726's framing rule — `settings.cameraPreset` — is read
by code that can never see a value, because `SaveSettings` declares no camera field; the tier is inert, not broken,
and it is SAVE-001's to open. **F-6**: Deliverable 0's before/after stills were **never captured** — two Playwright
capture attempts wrote no image files on this box — so the observation half of the pre-flight gate is unmeasured
here; the arithmetic was re-checked against `main` at `4d81f56` instead and stands. Two more are small but real: the
follow module's comment contradicts the per-tier lag table it implements (**F-5**), and
`packages/game-core/src/player/tuning.ts:11` still cites `DEFAULT_CHASE_CAMERA` as the source of a tuning figure
(**F-7**) — a stale citation into a deleted constant, in a package this packet may not edit.

Still owed by a human: the `?cam=` boot lines and the pull-in watched by eye with `?debug=1` (with the stills that
DoD item 6 and the PR both want), and the PR itself — this machine has no `gh` and no `GITHUB_TOKEN`, so the branch
is pushed and the compare link plus the finished body are handed over rather than opened.

## PLY-003 — the pointer moves the camera, and nothing else does (PR #44, merged 2026-12-21 at `30c1d3e`; the heading said "branch `task/PLY-003-camera-orbit-input`, PR pending tooling" — reconciled by `WRLD-004`, which is cut from that merge, and the PR itself had to be opened by hand because this box still has no `gh` and no token)

**The player's mouse now steers the view**, and this is the whole sentence: left button down and drag sends
`yaw` and `pitch`, the wheel sends `zoom`, and no other path in the shell may send a camera command — a rule
`apps/web/src/boot.test.ts`'s `cameraCommands[]` rig now pins the exact command list per tick — an idle boot
sends none — because the half of this packet
that is easy to break is the "nothing else" half.

One new module, `apps/web/src/camera-gestures.ts`: `cameraGestureCommands()` is pure — a `GestureSample` in, a
`CameraCommand[]` out — and `attachPointerLockRequest()` is the shell's half of the pointer-lock contract that
INP-001:363 asked for by name. It hangs off the existing `input` fixed-loop system, taking one sample per tick
immediately before `beginTick()`; an idle player emits nothing at all, and the e2e cases that never touch the
mouse never enter this code.

**`packages/**` is an empty diff, and that is the finding.** The gesture scales and emits raw deltas; every
clamp stays in `camera-rig.ts`, where D-730 says camera behaviour belongs. The tempting alternative — a `zoom`
action key, a gesture type in `packages/shared` — is exactly what D-737 and D-725 forbid, and it is not here.
What is here instead is one deviation the packet argues rather than hides (**DEV-1**): a `mousedown` listener on
the canvas, which D-737's letter rules out outside `packages/input`, which INP-001:363 asks for by name, and
which asks the browser for a capability rather than feeding the sim. A change request is filed, not a
precedent set.

Gates: unit **67 files / 1 468 tests**, integration **14 / 87**, lint and every typecheck exit 0, build
907.61 kB raw / 240.06 kB gz, content and assets unchanged, **Playwright 7 / 7 in 12.2 s**. Two boxes stay
unticked and say why: no `docker` CLI for the container gate, and no browser on this box for the manual PAL-2
walk — and no e2e case orbits yet either, because that assertion is `RNDR-006`'s at order 14 (**F-5**).

The sharpest finding is not about this branch: **`CameraCommand` has no recenter** (**F-2**), so PAL-2's
"returns to follow pose after ~1.5 s" cannot be built from the game-code side at all. The packet files it as a
contract request to Architecture and refuses to invent a fifth variant or stuff a timestamp into a union.
[`PLY-003.md`](PLY-003.md) carries five deviations and seven findings, including the citation mess four Wave-3
packets share — four of them cite `D-40x` IDs that belong to pranks (**F-4**), a correction this branch notes
rather than makes.

**Reconciled 2026-12-21 by `WRLD-004`.** PR #44 was opened by hand from the compare link and merged into `main`
at `30c1d3e` (branch tip `c6cee44`), so Wave 3 row 9 reads `MERGED` and "Baseline to beat" measures this commit
instead of `4d81f56`. The merge closes no debt: the manual PAL-2 walk and its media are still owed (**F-5**), and
Architecture still owes the answers to Notes 1 (whether **D-737** means "listeners that feed the simulation") and
Notes 3 (a recenter the `CameraCommand` union can express, **F-2**).

## WRLD-004 — prop records draw a room now, and `hallway-stub` is only what it always was (PR #45, merged 2026-12-22 at `eb6f2b3`; the heading said "pushed; PR pending tooling" — reconciled by `WRLD-005`, which is cut from that merge, and the PR itself had to be opened by hand because this box still has no `gh` and no token)

**The north entrance stops being a hallway with a label on it.** Fifty-two prop records in the shipped pack become
**143 parts**, drawn as zone children under each zone's `zone:<zoneId>` root — `zone.north_entrance` and
`zone.hallway_north_1` in the shipped pack — from **97** distinct geometries and no more than **17** materials per zone
— every one of those four numbers asserted, none estimated.
`HALLWAY_STUB_LEVELS` is demoted to what it always was: the blockout for a zone with no content, and its
`HALLWAY_STUB_RENDERABLES = 10` and every existing assertion in `hallway-stub.test.ts` still pass, because its diff is
ten lines of header comment.

The seam is four names: `zonePropStubBuilder(records, opts?)` in `packages/render-three`, the
`ZonePropGeometrySource` it returns, `ThreeRendererOptions.propGeometrySource` on the renderer, and
`RendererStats.propGeometry` so the report is *visible* rather than merely asserted (**D10**). Boot's D7 split now keeps
`propEntities` for records that name no zone — **zero in this pack** — and hands zone-named records to per-zone builders;
the log line reads `52/52 props placed (0 global + 52 zone)`, which is the sentence that proves nothing draws twice.
Prop parts enter `ZoneRoots` through the blockout builder's per-zone counters, so `ZoneRoots.drawCalls()` counts 143 and
returns to **0** when the zone streams out — and `zone-roots.ts` itself is **not in the diff** (**DEV-2**).

Two things the trunk should know that this branch did not expect. First, **the pack is not the pack the packet
planned**: the props are `zone.north_entrance` 15 + `zone.hallway_north_1` 37, and `sub_basement` has **no prop records
at all** — the earlier draft's "39 + 13" described content that was never authored. Nothing in the render path is
zone-specific (the integration tests read the zone set from the pack), so the packet stands, but its V-3 table now
carries the real split. Related, and for Architecture: **the zone-id rule is written twice** — a schema pattern and a
TS template literal — with a hand-written cast at each call site as the only bridge (**W4-F1**).

Second, and sharper: **yaw reached the visual, and **D6** said it should not.** The packet's field name
(`rotation.yawDeg`) exists in neither the schema nor the pack; Content authors top-level `yawRadians` (**DEV-4**), and a
`sign` board authored thin-in-x with ±90° faces *along* the corridor — leaving it axis-aligned draws it into the wall.
So the builder applies yaw to the record's own group (**DEV-5**) while colliders stay axis-aligned AABBs
(`world-colliders.ts`, **D-723**), which is exactly the mismatch **D6** was written to prevent. `report.outOfBounds`
cannot see it either, because containment is measured in the record's local frame (**W4-F2**). The packet's **N2** is
corrected on this branch rather than quietly kept, and the call — swept colliders, or Content stops authoring yaw on
blockable tags — belongs to Architecture.

Budget, stated rather than implied: the shipped scene is **161 of 450** webgl2 renderables (36%) against 23% of 700 on
webgpu; the ×4 growth probe trips webgl2 with `{ dimension: "drawCalls", used: 590, limit: 450 }`, and `checkBudget`
returns that one violation and no other. No value in `BACKEND_BUDGET_LIMITS` moved (**N4**); the lever when content
grows is instancing or per-tag merging. Bundle: **+10.02 kB raw / +3.59 kB gz**, on `index` only — no new chunk, no new
asset, no new dependency.

Gates on the final tree: unit **68 files / 1 527 tests** (+1 file / +59 tests over the cut — `prop-geometry.test.ts`, 42
tests), integration **14 / 90** (+3, all in `test/boot-content.test.ts`), lint and every typecheck exit 0, build index
917.63 kB raw / 243.65 kB gz, content 12 / 446 / 0 errors / 13 warnings (inherited), assets 1 / 2 / 0 / 0, **e2e 7 / 7**
with `e2e/smoke.spec.ts` untouched. The box behaved as it has been behaving: in the re-run battery `pnpm build` came
back `129` (SIGHUP, before vite printed a chunk line) and `pnpm test:e2e` timed out waiting for its own preview server
while seven gates had just competed for the machine; both were re-run standalone and [`WRLD-004.md`](WRLD-004.md)'s V-1
says which log each row came from, per `PLY-003` **F-3**.

Six deviations and five findings are in the packet file. Five are API/design; the sixth, **DEV-6**, is an owned-paths
one and is the reason this entry is honest about the diff: the pre-implementation commit `7a37074` reconciled four
wave-3 trackers this packet's own no-touch list names — `docs/ARCHITECTURE.md`, `PLY-003.md`, `PLY-004.md`,
`RNDR-004.md` — because `PLY-003` merged between drafting and cutting and left false present-tense claims behind (row 9
said "IN REVIEW / the PR is not created"; `ARCHITECTURE.md:97` still described boot pushing camera state "while
`RNDR-004` is unclaimed"). Nothing under `docs/context/**` was touched, and the implementation commit does not depend on
that reconciliation — a reviewer can drop `7a37074` and the feature stands. One box stayed unticked on that branch: **the PR was not
opened** — no `gh`, no `GITHUB_TOKEN` (AGENTS §1, still unfixed) — so the compare link and the finished body were handed
over by hand, and it is since merged as PR #45 (`eb6f2b3`), which is where `WRLD-005` is cut from. And nobody has watched anyone walk into the north entrance (**N5**): the claim this branch
can support is "prop records become zone-scoped meshes inside the budget". The clip is owed by a human.

## WRLD-005 — the character bytes became reachable, and two trackers started telling the truth (PR #46, merged 2026-12-22 at `1c0b758`; the heading said "branch `task/WRLD-005-serve-character-assets`, pushed; PR handed over by hand, 2026-12-22" — reconciled by `RNDR-005`, which is cut from that merge, and the PR itself had to be opened by hand because this box still has no `gh` and no token)

Sub-wave 3C opens with the row that exists so the next four rows do not fail at 404 (`D-735`).

**The gap was reachability, not authorship.** `assets/characters/` has held 5 files / 68,831 bytes since `CHRP-003`
(`c223e7d`) and no HTTP server had ever been pointed at them; `STATE_OF_THE_GAME.md` said so in as many words — *never
fetched at runtime*. Nothing in `assets/**` needed to change, and nothing did: the committed tree is the only source of
truth in this diff, and the served copy is derived and ignored.

- **One module owns both spellings.** `tools/asset-manifest/src/sync.ts` exports the subtree segments and both root
  helpers, and the module's own test asserts `SERVED_ASSET_ROOT_REL == PUBLIC_DIR_REL + "/" + ASSET_ROOT_REL + "/" +
  ASSET_SUBTREE` — a typo in that constant is a tool that syncs perfectly into a directory nobody serves, and the
  assertion is the only thing standing between a green tool and a blank character.
- **Three verbs, one engine.** `assets:sync` copies (`D-736`: no symlink, because CI checkouts differ), `assets:link`
  lays hard links and refuses to fall back to a copy, `assets:check --fail-on-change` writes nothing and reports drift
  as an error. The destination is a mirror, never a second author: unchanged bytes keep their inode (a second run
  changes nothing down to mtimes), `prune()` deletes what the committed tree no longer has, `IGNORED_DEST_SEGMENTS`
  keeps `node_modules` and `.DS_Store` out of both trees and out of the drift report, and a missing source subtree
  fails loudly instead of reporting an empty success.
- **The sync runs where serving happens.** Root `pnpm dev` and `pnpm build` are prefixed with `pnpm assets:sync`, so CI,
  the container build (`RUN pnpm build`) and every developer laptop get it for free. CI lays the tree immediately after
  Install, before lint, then proves it with `assets:check` **and** `assets:validate apps/web/public` — the integration
  gate, the build, `vite preview` and the browser smoke all read that directory, and a step after them is too late.
- **Derived means ignored, twice.** `.gitignore` because `apps/web/public/` carries no committed file on any branch and
  committing the copy creates the second source of truth `D-736` exists to prevent; `.dockerignore` because the image
  lays the tree itself, so shipping the host copy would let a container serve bytes it never built — `.dockerignore`'s
  existing `dist/` rule, moved one stage earlier.
- **The served-tree gate needed no validator change.** `manifest.ts` takes a root and reports `manifests` **relative to
  that root**, so `pnpm assets:validate apps/web/public` yields 1 manifest / 2 entries / 0 errors with
  `manifests: ["assets/characters/manifest.json"]` — the url path, seen from the other end. That relative-path shape is
  what made this packet's first fresh-clone run red: the assertion was written off the committed root's output (**F-2**,
  and the test got fixed, not the report).
- **The tie is proved across both trees.** `test/character-assets-serve-consistency.test.ts` (9 tests) runs the **real
  CLI** into a temp public-shaped tree and never writes `apps/web/public`, so it is parallel-safe and green on a fresh
  clone: byte-for-byte equality of all 5 files, every manifest entry answerable at the url `httpCharacterAssetSource`
  will ask for, a sibling binder naming the same asset id, all 5 shipped `char.*` records covered **exactly once**
  through binder `sourceRecords` — `char.roger` alone on roger's body, the other four sharing the generic tier — the
  served copy validating as an asset root, a drifted served byte refused **and named**, the default destination pointed
  at the app's `publicDir`, and the wiring asserted from `package.json` and `ci.yml` themselves. The
  `<name>/<name>_body_base.glb` grammar is **re-derived locally** because `eslint.config.js`'s `test/**` import-boundary
  block does not allow `@rbr2/render-three`, and that allow-list is Architecture's to widen, not this packet's.

Gate measurements on the final tree, log named per row in [`WRLD-005.md`](WRLD-005.md)'s V-1 (per `PLY-003` **F-3**):
unit **69 files / 1 545 tests** (+1 file / +18 tests over the cut's 68 / 1 527 — `sync.test.ts`), integration
**15 / 99** (+1 file / +9 tests), lint and every typecheck exit 0, content 12 / 446 / 0 errors / the inherited 13
warnings, assets **1 / 2 / 0 errors** on the committed root **and** the served root, build index 917.63 kB raw /
243.65 kB gz — **identical in hash and size to `eb6f2b3`'s**, because the assets are copied rather than bundled — and
**e2e 7 / 7** with `e2e/smoke.spec.ts` untouched. The box misbehaved on cue twice (`unit_exit=129`, `e2e_exit=129`);
both re-ran standalone to the numbers above, and an earlier battery's `typecheck_exit=1` was a real bug rather than the
flake, so it stays in the record.

Then the finding worth handing to `RNDR-006`: `vite preview` answers `/assets/characters/roger/MISSING.glb` — a url for a
file that does not exist — with **200** and the SPA shell (**F-3**). Status is not an asset assertion; byte length or
content type is. The five real urls came back 200 at 228 / 32,448 / 1,848 / 32,396 / 1,911 bytes, and that is the shape
of check the first renderer-side packet has to make, in the browser, against the app's own base url — this packet proves
the bytes are served, not that anything fetches them: `httpCharacterAssetSource` still has no caller, and
`packages/render-three/**` was not touched. The container gate is the other open box: this box has no `docker` CLI, and
`deploy/**` is not this packet's to change (**N1**).

Two declarations, not discoveries. **DEV-1**: the packet file was written *after* the implementation rather than
immediately before pickup, so this entry is a measurement of a finished tree rather than a prediction of an intended one
— the grounding table was still read off `main` at `eb6f2b3` before the first edit. **DEV-4**: `PACKETS.md`'s Wave-3
status paragraph still said *"Nine Wave 3 packets are merged … and `WRLD-004` picked up on the branch that is rewriting
this sentence"*, and row 10 still said `WRLD-004`'s PR "is not opened" — both false since `eb6f2b3`, the commit this
branch is cut from, so row 10, that paragraph, row 11, this entry and the one Model-assets line of
`docs/STATE_OF_THE_GAME.md`'s arithmetic table are reconciled here in `WRLD-004` **DEV-6**'s shape, with `docs/context/**`
untouched. `docs/STATE_OF_THE_GAME.md` is stale in its own right, which is why only the one line moved.

## RNDR-005 — the character bytes finally got hung on something, and the overlay says when they did not (branch `task/RNDR-005-character-visual-camera-rig`, cut from `main` at `1c0b758` (`WRLD-005`'s merge), pushed at `570f873` (implementation) + `6c200ac` (these records); PR handed over by hand, 2026-12-22)

Sub-wave 3C's second row is the first one that has ever asked the running game to fetch a character.

**The gap was a host node, not a loader.** `loadCharacterAsset`, `characterAssetPaths` and
`httpCharacterAssetSource` all existed before this branch — row 11 proved the bytes are served, `RNDR-002` proved a
`.glb` can be parsed into a tier-bounded instance — and still no code path in `apps/web` pointed the renderer at
`/assets/characters/`, so every `char.*` descriptor took D-735's primitive fallback and did it silently. And where
the instance would *live* was undecided: `placeTransform` parented everything under `entityRoot`, which is world
space, and D-405's camera rig had no render-owned node for a character to ride.

- **One module answers "where do characters live".** `packages/render-three/src/character-visuals.ts` ships
  `CharacterVisualRig` (**DEV-1**: the packet named a factory, the class is what shipped, because placement has to
  re-seat every owned instance in one motion or the two sets desync) around the node `CHARACTER_VISUAL_ANCHOR_NAME`
  names `rbr2.camera-rig`. `index.ts` exports the anchor name and the report types only — the class stays
  module-internal, which is R5-4's rule read from the other side: nothing outside the adapter reparents a character.
- **The anchor is arithmetic, not a policy** (R5-2, R5-3). It tracks the camera's *translation* only, and
  `placeCharacterRig()` is the single step that re-reads the camera and re-seats every owned visual — one function,
  three call sites, one per route that moves the camera (`sendFrame`'s `sendCameraState` tail, `applyResolved` after
  a camera command settles, `reapplyCamera` for the `?cam=` boot pose). A character's **world** transform therefore
  stays equal to the sampled entity transform no matter where the camera is; local space is a convenience, never a
  second truth.
- **Placement is an opt-in, so the designer needed no edit** (R5-4). `ThreeRendererOptions.characterVisualPlacement`
  defaults to `"world"` — today's behaviour — and `apps/web/src/renderer-setup.ts` is the only caller in the
  repository that sets `"camera-rig"`. `apps/character-designer`'s preview subject *is* a `char.*` descriptor, so a
  renderer-wide default would have moved the tool's framing without anyone asking; flipping it is **N4**, a follow-up
  with an XWR-3 opt-out, not a silent line here.
- **The source seam is `apps/web`'s.** `CHARACTER_ASSET_BASE_URL` + `defaultCharacterAssetSource()` compose D-734's
  url layout through `characterAssetPaths` over the literal `CHARACTER_ASSET_BASE_URL`, which is
  `"/assets/characters"` (`renderer-setup.ts:159`) with no env override and no build-time rewriting of the base, and
  there is **no runtime `manifest.json` fetch** anywhere: the manifest is a build-time
  document, and row 11's consistency test is what ties its ids to the records.
- **The fallback did not change; it got a name.** D-735's descriptor visual, its `console.warn` and its instance
  counts are untouched. What is new is the ledger — `failedAssets` with reasons `no-source` / `missing` / `binder` /
  `load`, cleared on a later success or a release — re-derived at read time into `characterVisualReport()` (**DEV-3**:
  derived from the live records, so a removed or upgraded entity cannot double-report, and an asset nobody names any
  more still reports once with `entityId: null`). `apps/web` turns each new entry into exactly one
  `reportDegradation` and a `chars: N rig · N instance · N fallbacks (…)` overlay segment, with `source` and
  `placement` reported separately (**DEV-4**) so "no source", "source with world placement" and "not a ThreeRenderer"
  remain three different answers.
- **Budget accounting followed the graph** (R5-6): `sceneRenderables()` adds the rig anchor to its existing
  `zoneRoot + entityRoot + vfxRoot` sum,
  and that same number is both the stats snapshot and the `drawCalls` handed to `checkBudgets()` — moving characters
  out of `entityRoot` could otherwise have made a full scene report itself empty. Rig-attached visuals also stay out
  of the `raycastScene` mesh list, which is **N3**'s accepted cost: a character no longer occludes its own camera.

Gate measurements on the final tree, log named per row in [`RNDR-005.md`](RNDR-005.md)'s verification record: unit
**70 files / 1 581 tests** (+1 file / +36 tests over `1c0b758`'s 69 / 1 545 — the new `character-visuals.test.ts`
(18 direct tests) plus placement, budget and ledger cases in `gltf-character.test.ts` (+9 → 53), `boot.test.ts`
(+6 → 73) and `renderer-setup.test.ts` (+3 → 25); `render-three.test.ts` needed no change), integration **15 / 99 unchanged** — declared as **DEV-6**, since the planned
`test/character-visuals-boot.test.ts` was not created and boot-side coverage lives in the owned `boot.test.ts`, which
already boots the real composition root and asserts the exact `chars:` segments — lint and every typecheck exit 0,
build exit 0 in 5.21 s with only the pre-existing large-chunk warnings, content 12 / 446 / 0 errors / **the inherited
13 warnings**, assets **1 / 2 / 0 errors** with the served tree laid at 5 files / 68 831 B and no drift, and **e2e
10 passed** (7 → 10, the first new spec this suite has gained): `e2e/character-assets.spec.ts` reads the app's own
`CHARACTER_ASSET_BASE_URL` out of the built module and asks for **all five manifest-derived urls** — manifest 228 B,
the two bodies 32 448 / 32 396 B, the two binders 1 848 / 1 911 B — comparing each served body with the committed
file, the pinned boot (`?renderer=webgl2&quality=low&debug=1`) prints a `chars: N rigs · N instances` segment with no
fallback named and no console error, and a hand-sent `char.roger` drives the adapter's own report to
`source: true`, `placement: "camera-rig"`, `rigInstanceCount: 1` and zero fallbacks over exactly roger's two urls,
with the panel reading `chars: 1 rig · 1 instance`. WRLD-005's **F-3** is honoured throughout: the oracle is byte length, never
`response.ok()`, because the dev server answers an unknown asset url with 200 and the SPA shell.

What was **not** observed, stated as plainly as the numbers. Manual steps 3 and 4 — orbit with `Q`/`E`, drive with
`A`/`D`, watch a character hold its screen-relative offset — were never run, and **F-1** is explicit that this is not
a wiring gap: `boot.ts` attaches the input adapter, gates the movement system and registers it on the fixed loop, so
what is missing is a human watching a screen (pointer lock, a held key, an offset) rather than code. No browser test
walks the node graph or a moving camera to watch the anchor follow (**F-2**) and there are no pixels (**F-3**) —
shipped content still sends no `char.*` entity, so a booted page's honest counts are zeros until `PLY-005`'s row 13
binds one, and the node-graph and centre-box assertions are `RNDR-006`'s. `RNDR-002`'s outstanding screenshot is
still outstanding (**F-4**): an agent cannot attach images. `e2e/README.md`'s "what this gate does not cover" note is
still stale in SMOKE-001's words (**F-5**), and this branch added its three rows and corrected its test-count heading
(**DEV-7**) without retiring that sentence, because fixing another packet's finding is how an unowned edit lands in a
diff.

Two tracker reconciliations, declared as **DEV-8**: `PACKETS.md` row 11 and the Wave-3 status paragraph above it both
went false when `WRLD-005` merged as PR #46 (`1c0b758`) — the commit this branch is cut from — and this entry's own
heading above carries the same correction in `WRLD-005` **DEV-4**'s shape. Two blocks were deliberately *not* touched:
`PACKETS.md`'s "Gate state on `main`" table has had no row since `PLY-004`, and its "Baseline to beat" still measures
`30c1d3e`; moving either is the tracker's call packet by packet, so it is flagged here rather than decided, and
`docs/context/**` is untouched as always.

`30c1d3e`; moving either is the tracker's call packet by packet, so it is flagged here rather than decided, and
`docs/context/**` is untouched as always.

---

## PLY-005 — planning and design only: where an NPC's position lives, settled before any code (branch `task/PLY-005-content-bound-character-entities`, cut from `main` at `b1ca346` (`RNDR-005`'s merge, PR #47); `c4e8625` the packet file at pickup + `e298f3f` the design pass; **no code on this branch and no gate run on it**)

**This entry records zero measurements.** Nothing in this branch changes what a booted page does, so there is no gate to
report and no row added to `PACKETS.md`'s "Gate state on `main`" table; what the branch contains is one packet file and
its design pass, written in the two-commit shape `RNDR-005` used. It is the row-13 pickup that `RNDR-005`'s **F-3**
pointed at: shipped content still sends no `char.*` entity, which is the only reason a booted page's `chars:` counts
read zero, and row 13 is the row that ends that.

**What the design pass settled** — the five questions the packet file left open, each in
[`PLY-005.md`](./PLY-005.md) as **P5-1…P5-5** plus the e2e consequence **P5-8**:

- **Authorship.** Position goes on the character record, as an optional `placement { zoneId, position, yawRadians }` —
  not a `json/npcs/` kind (its only content would be a second namespace pointing back at a `char.` id, which is what
  D-734:234 exists to prevent) and not `zone.crowd` (a population, and 01_sequence.md:203 gives crowd to Wave 4). One
  record, one instance, so the validator can check the point against the named zone's bounds with no new cross-kind
  edge. This adds a shape `docs/context/04_content.md §5.1` does not list — cross-owner request **CR-5.1-a**, flagged
  not applied.
- **Identity.** The player render entity stays `player.roger` and `char.roger` goes in the descriptor's `meshId`,
  because the body id, the camera subject (`boot.ts:1173`) and `e2e/smoke.spec.ts:116` already key on the former and
  RNDR-005 **R5-4** already keys the character predicate on the latter. This retires row 13's "no id rename" line and
  keeps `04:273`'s sentence about roger, not about the entity.
- **Transforms are feet-based**, because charpipe hard-validates `bounds.min[1] === 0` — roger is authored 1.755 m
  from the floor and the physics capsule centre sits near y ≈ 0.95, so parenting the mesh to the body centre floated
  the model by exactly the gap RNDR-005 **F-3** says nobody measures. The player's feet come off the body centre with
  the same stance sum that built the collider; the authored NPC point passes through untouched; the camera is not
  moved, and that is testable — a moved camera moves the whole scene and the standing height would stop being
  measurable.
- **The fallback is fixed in geometry, not in the node**: a `char.` descriptor gets a placeholder capsule that stands
  on its transform, because `attachInstance` (`character-visuals.ts:202`) reads the placeholder's world transform to
  place the real instance, and lifting the node would survive the swap.
- **The monitor has no physics body**, per the packet's "no NPC physics" line; the `charpipe`-generated `physics`
  block is a rig description (`roger_binder.json` points at `armature` and drives no body) and stays untouched —
  editing generated files is a charpipe change.

**Counts this branch leaves alone, measured on `b1ca346`:** content **12 files / 446 records / 0 errors / 13
warnings** — a `placement` field adds no record, so the implementation is expected to keep that shape — and assets
**1 manifest / 2 entries / 0 errors**, both unchanged. `PACKETS.md`'s Wave-3 status paragraph and row 12 were
reconciled on this branch (twelve merged, 3C three rows in, thirteen of fifteen rows drafted): both went false when
`RNDR-005` merged as PR #47, the commit this branch is cut from, in the same shape `RNDR-005` **DEV-8** describes.

**Flagged, not fixed.** `docs/STATE_OF_THE_GAME.md:77` still lists "Renderer (hallway stub + one capsule)" against
`CharacterAssetLibrary`, "so no `.glb` is ever fetched" — that sentence stopped being true when `RNDR-005` merged, and
`:30`'s pale-blue capsule is still true of Roger himself. Neither is in this packet's owned paths, and AGENTS §1
forbids while-I-was-here edits, so it goes to a follow-up docs packet rather than into this diff. Likewise
`PLY-005`'s owned list names `e2e/character-assets.spec.ts` but no other row's e2e claim, and the implementation will
have to change that spec's "zero character rigs" expectations (**P5-8**) — the two numbers every honest character
count in the repo is waiting on are **2 rigs · 2 instances · 0 fallbacks**.

---

## PLY-005 — a content record is a character on screen: the player wears the record that claims him, and the hall monitor stands where its own record says (branch `task/PLY-005-character-binding`, cut from `main` at `d7ff4b0` — this packet's own docs PR #48, sitting on `RNDR-005`'s `b1ca346`; **pushed**, PR **handed over by hand**: no `gh` CLI and no `GITHUB_TOKEN` on this box, AGENTS §1)

The entry above is this packet's paperwork half; this is the code half. It is the branch that turns `04:273`'s sentence
about roger into a statement about a *record* rather than about a missing file: two shipped content records now drive
two figures on the page. The record with `playerCharacter: true` supplies the asset id the player's render entity wears;
the one record carrying a `placement` — `char.generic_hall_monitor` — draws itself at its own ground point. Nothing in
`apps/web` names either character any more.

**Gate measurements on the final tree**, log named per row in [`PLY-005.md`](./PLY-005.md)'s verification record: unit
**70 files / 1 613 tests** (**+32** over `b1ca346`'s 1 581 with **no new unit file**) · integration **16 / 106** (+1 file
/ +7 tests — the `test/character-binding-boot.test.ts` this packet planned, and the arrival `RNDR-005` **DEV-6**
predicted) · lint exit 0 with no diagnostics at all · typecheck every workspace plus the root test project, which now
also covers `e2e/**/*.ts` because `tsconfig.tests.json` includes it · build exit 0 · content **12 / 446 / 0 errors / 13
warnings** — the inherited thirteen, none added, and the record count unmoved exactly as the planning entry predicted a
`placement` would leave it · assets **1 / 2 / 0 errors** with the served tree unmoved at 5 files / 68 831 B under
`--fail-on-change` · **e2e 11 / 11**. `packages/shared/**` and `packages/physics-rapier/**` are empty diffs, and the
overlay's `bodies` and `colliders: NN of MM props` counts did not move, which is acceptance test 7 as a fact about the
diff rather than only about a test.

**What the mechanism is.** `char.schema.json` gained an optional top-level `placement { zoneId, position, yawRadians }`,
and `tools/content-validate` now errors twice over it — a `placement.zoneId` naming no declared zone, and a
`placement.position` outside that zone's `bounds` — on the reasoning that a character inside a wall is a content bug and
not a render tweak. `apps/web` got the whole derivation (`placementOf`, `characterIdOf`, `yawQuaternion`,
`characterFeetY`, `playerCharacterAssetId`, `playerCharacterRenderEntity`, `placedCharacterEntities`), and `boot.ts`
sends in the two stages `01_sequence.md` §5 R5 allows: the placed NPCs once inside `mountRenderer` (so a device-loss
re-mount re-reads the records), and the player's descriptor in the frame callback, where the body transform is
re-described *for that entity only* and the camera framing below still reads the raw centre. `packages/render-three`'s
character placeholder finally stands on its own transform: the standing capsule is 1.9 m of the default stance's
`0.35 / 1.2`, and since `attachInstance` reads the placeholder's world transform to place the real instance, fixing the
geometry rather than the node is what survives the asset swap — the metre of float `RNDR-005` **F-3** said nobody
measures is now measured in `entity-visuals.test.ts`.

**The e2e gate stopped describing a hand-built page.** `e2e/character-assets.spec.ts` no longer sends a character
descriptor at the renderer: the page boots, decides what to bind from its own content pack, and the assertions are about
what it did. A healthy boot now reads `chars: 2 rigs · 2 instances` — the overlay's `chars:` segment asserting non-zero
for the first time since the segment existed — and the served-file assertion is derived from the bound set rather than
from the manifest alone, so a fifth character record that nobody binds cannot slip through quietly. The fourth test blocks
`/assets/characters/**` and still expects both asset ids named, with a reason, at zero instances: the fallback stays
named when the page has no bytes to work with (PAL-1's named risk, watched cheaply).

**Trap worth recording for the next browser-facing packet.** That blocked-tree test failed for a while for a reason that
looks like a product bug and is not: Chromium reports an aborted subresource as a console error whose *text* is the
generic `Failed to load resource: net::ERR_FAILED`, with the actual url only in `message.location().url`. A filter written
against `message.text()` therefore cannot distinguish "the character tree was blocked" from any other network noise, and
the fallback assertion looks like a missing fallback. Filter blocked-request errors by location; filter genuine
`character:` diagnostics by text. `e2e/README.md` carries that rule as the third item in its fragility list.

**Deviation worth reading before approving.** `test/boot-content.test.ts` is not on this packet's owned paths and moved
anyway (**DEV-1**): its "every render entity is a prop or the player" predicate is true only while row 13 is undone, so it
would have gone red on success. Its body and collider numbers — the thing it exists to protect — are untouched. **DEV-2**
is the scope budget (1 394 insertions against a 600-line target, of which 1 013 are test lines and 364 are production,
schema and content); **DEV-4** is one extra `character-binding:` degradation line boot pushes when a pack has characters
and none claims the player, which the deliverables did not ask for and D-723's diagnosability wanted. Findings are
numbered **F-1…F-7** in the packet file; the two that matter are **F-1**, that nobody has looked at the running page yet
and an agent cannot attach a picture, and **F-7**, that `docs/context/04_content.md` §5.1 still does not list a
`placement` — **CR-5.1-a** is filed and uncollected, so this shape is schema-canonical before it is context-canonical.

**What this changes for `main`.** Sub-wave 3C's third row is done, and the assertion that makes 3C's exit gate mean
something — a shipped character on screen, drawn from bytes under the served url — is now true rather than pending. What
is still outstanding for the wave is `RNDR-006`'s pixels (the box in the frame centre, the wall stop, the orbit), the
`STATE_OF_THE_GAME.md` paragraph this row made wrong in two more places (**F-6**), and the human pass on a page where
somebody actually walks up to the hall monitor.
## RNDR-006 — the wave's only "is anything actually on screen" gate gets numbers beside it (branch `task/RNDR-006-visual-smoke-e2e`, cut from `main` at `2f24843` (`PLY-005`'s merge PR #49); **pushed**, PR **not opened** — this box has no `gh` CLI and no `GITHUB_TOKEN`, so the compare link and the finished body are handed over by hand)

Ten tests in one new file, `e2e/visual-smoke.spec.ts`, and no other code in the diff. This is the row `01_sequence.md`
§4 wrote because every earlier e2e gate asserted that state *changed* — ticks advanced, bodies settled, the overlay
printed a number — while nothing asserted that a player would **see** a character standing in the room.

**There are no golden screenshots here, and that was the design, not a shortcut.** A frame produced by SwiftShader is
not reproducible across a Chrome update, so the frame is judged by counted statistics in a fixed `240×360` centre box:
warm-pixel count (`≥ 3 000` against `10 826` measured), distinct-colour count (`≥ 120` against `265`) and modal-colour
share (`≥ 20 %` against `49.8 %`). The honest part is the **control box** 200 px above centre: it measured `549` warm
pixels and `202` distinct colours, so the gate asserts **ceilings on a region that should hold no character** rather
than pretending some region is flat (**F-4** — there is no truly flat box in this frame; `RNDR-004` R4's "known flat
background" is a ceiling, not a property).

**The character half is a differential, not a picture.** The same geometry is measured on a page whose
`**/assets/characters/**.glb` requests abort: it must **lose** the warm pixels (measured `0`) while keeping
`loop-started`, still ticking, `instances === 0` and both bound asset ids named with reasons — so "the assets went
away" and "the app broke" cannot print the same result (D-735's diagnosability rule, `06:310`). The manifest turned out
not to be the lever: aborting `manifest.json` changes nothing observable, because the renderer's default deterministic
layout reproduces the same urls (**F-3**), which is why the abort targets the model files and the assertion pins
`instances === 0`.

**The camera half asserts the authored gains to `1e-6`, on purpose, on the no-lock path.** Headless Chrome *grants*
`requestPointerLock` and then starves the shipped input adapter of deltas — `document.pointerLockElement` is the canvas
while the adapter's own `pointerlockchange` handler never fires — so every drag measures zero (**F-1**, addressed to
`RNDR-007`). `refusePointerLock()` drives the adapter's ordinary client-translation path instead, which is a real
supported mode of the shipped controller. The clamp legs scroll in 600-px notches with ticks between them because
`camera-gestures.ts:96` drops gesture pixels past `1200` per tick: one enormous wheel event measures **that cap**
(`6.0 m` of travel, stopping at `8.5`) and reads as a broken clamp (**F-7**).

**The wall half measures the wall, not a bounds clamp.** Roger is teleported to `z = -18` and walked north with `KeyW`;
the stop is derived from the north prop's own bounds (`packages/content/json/props/`) plus the capsule radius
(`packages/physics-rapier/src/backend.ts:25`) and he rests at **`-23.4479`** against the geometric `-23.45` — Rapier
settles him about 2 mm off the face (**F-5**) — unchanged across 600 further ticks, with no side-slide. The radius is
**restated with its source line because it cannot be read**: `requireBody("player.roger")` answers a wrapper whose
prototype is `Object.prototype`, `colliderDescFor` answers `null` and `getBodyColliderRecords` answers `[]`, and the
record holding `collider.shape` is private to `RapierPhysicsWorld` (**F-6**). A9 is therefore a **behavioural** guard —
a capsule that moved 5 cm would push the derived stop out of its ±0.05 m window — and the packet says that out loud
instead of calling it a read.


**The WebGPU half runs in its own browser process and is allowed to report that the machine cannot do the thing.**
`--enable-unsafe-webgpu` is deliberately not added to the shared `CHROME_ARGS`; the case launches its own Chrome, asks
`navigator.gpu.requestAdapter()` — the API is on `Navigator`, and an earlier draft probed `globalThis.gpu`, which is
`undefined` on every page, so that draft skipped itself on the one machine that had been booting `webgpu` under these
exact flags for two hours (**F-8**) — and skips with the probe's own JSON when there is no adapter, while a probe that
*throws* goes red, because "no WebGPU" and "this gate broke" must never print the same word. Then it watches the loop
and branches, which is the part worth reading twice: this box's software WebGPU boots the app (`loop-started`, `webgpu`,
`low`), presents **3 or 7 frames**, and stops the loop dead there while the page throws `createBuffer … too large for the
implementation when mappedAtCreation == true` from three.js' WebGPU backend, refused by Dawn on SwiftShader — and
`boot.report().errors` stays **empty** the whole time (**F-9**). Demanding the usual 240 ticks there would have gated on
the rasteriser; accepting the stall in silence would have gated on nothing, since a dead WebGPU loop and a live one look
identical from the boot record. So: a loop that advances has to be silent and reach the target, a loop that stalls has to
have said why in GPU terms, and the stall is annotated onto the run — **a green A10 on this machine is not evidence that
the WebGPU backend renders**, and `e2e/README.md`'s fifth fragility note says so where someone would otherwise "fix" it.

**Gate measurements on the final tree**, transcript in the packet file's verification record: build exit 0 (`101 modules
transformed`, `✓ built in 2.71 s`) · lint exit 0 with no diagnostics · typecheck every workspace plus the root test
project exit 0 · unit **43 files / 598 tests** · integration **22 tests** · content **12 / 446 / 0 errors / 13
warnings** — the inherited thirteen, none added, nothing here touches content · assets **1 / 2 / 0 errors** · **e2e
21 / 21 in 1.8 m, 0 failed, 0 skipped** (4 `character-assets` + 7 `smoke` + the 10 new `visual-smoke`; the WebGPU case
spent 31.7 s of it). No production, package, config, content or asset file is touched: the diff is one spec, one
README, and packet paperwork, with `packages/shared/**` and `playwright.config.ts` empty. `e2e/README.md` changed beyond
"add a row" (**DEV-1**) because its "what this gate does not cover" still claimed Roger cannot be walked by an e2e test —
this packet's own north-wall case walks him — and **DEV-2** is the request-abort technique the differential needs.

**What this changes for `main`.** Sub-wave 3C's exit gate stops being a claim: the box in the frame centre, the wall
stop and the orbit are now measured, and 3C's outstanding item list loses its pixels entry. Two things are still open
and both belong to `RNDR-007`: **F-1**, the pointer-lock path no e2e gate can currently reach, and **F-9**, a WebGPU
backend that dies mid-boot without telling `boot.report().errors` — a stalled GPU loop should be reported by the app,
not inferred from a frozen clock by a test. The screenshot/video pass is still a human's; an agent can attach counted
statistics, not a picture.

## CUT-002 — the BUSTED beat finally has somewhere to happen: `cutscene.pause_catch` plays with the camera parked (branch `task/CUT-002-pause-catch-camera-park`, cut from `main` at `4eb9bfb` (`RNDR-006`'s merge PR #50); **pushed**, PR **not opened** — this box has no `gh` CLI and no `GITHUB_TOKEN`, so the compare link and the finished body are handed over by hand)

`01_sequence.md` §4 put this row outside the §1 dependency graph and made it the only packet allowed to lag, which is why
it is cut from whatever `main` merged last rather than from a named predecessor. What it closes is the gap `CUT-001` left
standing in its own objective: the runtime was "complete and unreachable" — `cutscene.class_bored` parsed, paused and
skipped perfectly, and nothing in the shipped game ever asked for it. There was no consumer half to repair because nobody
had written one.

**One subscription is the whole trigger.** `subscribeBustedCutsceneTrigger` (`apps/web/src/cutscene-trigger.ts`) takes the
bus and the manager, holds no state, reads no payload, and calls `manager.request("cutscene.pause_catch")` from one
`busted.started` listener. Every refusal (`already watched`, `not registered`, `already playing`) stays the manager's, and
`CutsceneRuntime` refusing a second request while one is playing is what absorbs a busted during an intro, two busteds in
a second, and a busted during this very cutscene. There is deliberately **no phase guard in the app**:
`GameEventMap["busted.started"]` is `{ reason, durationMs }` (`packages/shared/src/events.ts:76`) — no phase field to
read — and `catchTarget()` (`packages/game-core/src/authorities/state-machine.ts:392`) is the only publisher in the repo,
so today a `busted.started` *is* the street catch of Roger. Whether a race-phase BUSTED should get the same beat is
Notes 2 / F-4, flagged and not decided.

**`packages/cutscene/src/shot.ts` is the one account of what the timeline has on screen** —
`{ cutsceneId, stepIndex, cameraPreset, panelAsset }`, hanging off `onStep` with the manager's own signature and no
adapter, because "a `setCamera` holds until the step that replaces it, and `resumeGame` ends the shot" is a fact about the
timeline grammar rather than about the shell — and both new consumers read that one answer instead of each other: `apps/web/src/cutscene-screen.ts` paints the
`#cutscene-fade` / `#cutscene-overlay` / `#input-veil` nodes the packet added to `index.html`, and
`apps/web/src/cutscene-camera-park.ts` decides what the camera owes. "The panel and the camera are out of step" is now a
bug the types refuse to write.

**The camera is parked by holding a claim, not by owning the camera.** Boot's `camera` fixed-loop system re-describes
`playerCameraFraming(player, cameraFraming.presetId)` every single frame, so a lone `setCamera close` would be true for
exactly one frame. The park sends `{ kind: "setPreset", presetId }` once when a shot names a preset, does nothing while
the same preset stays claimed, and on release puts the player's framing back — no preset table, no camera arithmetic,
every number it sends a delta against what the rig reported (D-730). D-714's mid-session renderer rebuild (new rig,
dropped claims, no error) is answered the same way: `refresh()` on the device-loss path re-asserts the live claim
(**F-5** / C2-11). Restore does not re-send the player's opening preset: the rig answers for its own clamps
(D-730), so a player who scrolled or dragged inside the 2.4 s keeps what the rig let them keep, given back as
rig-measured `pitch` / `zoom` deltas. When `getCameraState` is absent the park cannot diff, and it says so once —
preset-only restore plus one degradation report — because silently re-sending a preset would quietly eat a player's
framing (**C2-4**).

**The timeline steps at the head of the frame callback**, before pause sync, the camera and the composite, for the reason
`UI-001` gives for the HUD: a step that runs after the things it changes draws a frame late. `CUT-001` had
`cutscene.advance(frameMs)` at the **tail**; with a screen and a camera hung off its steps that costs the card the
previous frame's composite and puts the camera two frames behind, because `sendCameraCommand` lands on the rig at the
start of the *next* `renderer.update` (`packages/render-three/src/camera-history.ts`). So `advance()` now runs first and
the shot, the screen and the park are read off it (C2-2). `handle.dispose()` was re-ordered to match: trigger, shot
tracker, park and screen go down **before** the HUD, the cutscene manager and the renderer, because a leaked veil is a
page-wide dead click target that survives `main.ts`'s hot-reload re-boot and a leaked park is a camera the player cannot
get back (C2-10). The seventh case of the new integration gate is what proves the whole ordering: dispose and the screen
is blank, the veil is down, the camera is unclaimed, the bus has no listener left.

**The skip affordance is consumed, not re-owned.** `packages/ui` built and wired the HUD's skip button at creation
(`hud-mount.ts` → `state.requestSkip()`, D-315 / 09:105) and its diff here is empty; the escape hatch was already there.
What this packet owed it was *not to cover it* — the veil it introduces is a page-wide `pointer-events` sink, and the
`.ui-root { z-index: 55 }` rule is what keeps `.rbr2-hud__button--skip` above that sink. That is finding **F-1**, and the
existing e2e click is the only gate in the repo that can see it.

**`createReplayableCutsceneWatchedStore` (`packages/cutscene/src/watched.ts`) is an interpretation, and the packet says so
where the decision lives.** 03:200 / D-119's "cutscenes are infrequent and do not repeat" was written about story beats;
`pause_catch` is a state-entry beat that will happen again in any real run, so instead of widening the watched contract a
second time, a wrapper declares one id replayable: `class_bored` keeps refusing a second play, `pause_catch` plays every
time, and `list()` stays exactly what the backing store holds — the flag is an override on reads, never a lie in the
backing, and a save carrying `cutscene.class_bored` cannot resurrect a refusal (Notes 1 / Notes 6).

**F-1 is the finding this packet would otherwise have shipped.** The input veil is a full-screen element above the
canvas, and `apps/web/src/styles.css` had `.ui-root` absolutely positioned with `z-index: auto` — so the veil covered the
HUD too, and every cutscene click on Skip went into the veil. No unit test in the repo can see it (the DOM-shaped tests
use an element port, F-6), no integration test can see it; the pre-existing e2e case *"a real click on the HUD skip
button"* caught it first time. The fix is `.ui-root { z-index: 55 }` over the veil's `50`, and it gave `styles.css` its first deliberate
layering ladder — fade 30 / overlay 40 / veil 50 / `ui-root` 55 / boot·fatal 60 — with a comment naming what must never
move. `main` is not changed by the fix, because the veil is new on this branch.

**Gate measurements on the final tree**, transcript in the packet file's verification record: lint `eslint .` exit 0 with
no diagnostics · typecheck every workspace plus the root test project exit 0 · unit **75 files / 1,648 tests** (+5 files /
+35 tests over the cut's 70 / 1,613 — `shot.test.ts` 7, `watched.test.ts` 4, `cutscene-camera-park.test.ts` 11,
`cutscene-screen.test.ts` 8, `cutscene-trigger.test.ts` 5) · integration **17 files / 113 tests** (+1 file / +7, all seven
in `test/cutscene-pause-catch.test.ts`; `test/cutscene-pauses-and-skips.test.ts` also changed, for C2-9's id lookup)
· content **13 files / 455 records / 0 errors / 13 warnings** (`cutscenes: 2`; the thirteen are the inherited ledger, none
added, and `pause_catch.json` is the thirteenth file) · assets **1 / 2 / 0 errors** · build exit 0 (`106 modules
transformed`, `✓ built in 1.93 s`, `index` 929.33 kB raw / 247.45 kB gz) · **e2e 21 / 21 in 1.7 m, 0 failed, 0 skipped**
with `e2e/**` an empty diff. The container gate is **not run** — no `docker` CLI on this box, `deploy/**` untouched. Five
deviations (DEV-1 validator canaries, DEV-2 CUT-001's gate by id, DEV-3 the type-only `boot-camera.ts` narrowing, DEV-4
the two package indexes plus the `fadeIn` step-builder, DEV-5 the `?debug=1` bus-listener count `1 → 2`) and six findings
are recorded in [`CUT-002.md`](docs/packets/CUT-002.md).

**What this changes for `main`.** `CUT-001`'s runtime stops being a library: there is now one shipped timeline a running
page will start by itself, a screen for it, and a camera that gets borrowed and given back. The debt table's cutscene
line closes on the consumer half only — nothing in `apps/web` constructs game-core's authority state machine, so in
normal play nothing publishes `busted.started` yet (Debt §1, "Authorities / NPCs (WS5)"); the gates publish it by hand,
and the packet's Deferred section says which half is still owed. Three questions go up rather than down: whether
`pause_catch` replays at all (Notes 1), whether a race-phase BUSTED gets the same beat (F-4), and whether heat should
keep decaying through a beat when boot's simulation gate holds it with movement and physics (F-3). The screenshot/video pass is still a
human's: the close-up, the `BUSTED` card and the skip are exactly the things an agent cannot attach.


**A correction, recorded where it happened.** After the branch was pushed, the justification this packet had given its
own input veil — in `cutscene-screen.ts`, in the test beside it, and in the packet's C2-5 and F-3 — turned out to be
invented. It said heat keeps decaying under a cutscene card and cited `heat.freeze` / `heat.freezetime` at 03:142;
neither symbol exists in `packages/game-core`, and 03:142 is about zone-break escape. `apps/web/src/boot.ts` gates
`heat` with movement and physics while a cutscene holds the simulation, so the beat defers cooling rather than burning
it, and the veil's real job is the pointer that gesture gate does not cover: `attachPointerLockRequest` is a canvas
click no sim gate reaches. `cd8621c` restates C2-5, rewrites F-3 as the true observation, corrects this entry's
skip-affordance paragraph and the tracker row, and re-runs the whole gate set against the corrected tree with
unchanged results. Recorded rather than quietly amended: a rationale that never existed deserves the reader's attention.

## INT-001 — the "is there something to press" question gets an owner, and the half of the row that shows it waits for PRNK-002 (branch `task/INT-001-interaction-prompt`, cut from `main` at `57f10dd` (PR #52, the Wave 4 plan); **pushed**, PR **not opened** — this box has no `gh` CLI and no `GITHUB_TOKEN`, so the compare link and the finished body are handed over by hand, AGENTS §1)

**What is on the branch.** `packages/game-core/src/interaction/` — `tuning.ts` (39 lines), `targeting.ts` (245),
`interaction-prompt-system.ts` (965) and its 42-test file beside it — plus one export block in the package index
(26 names: 10 values, 16 types). Nothing else. The behaviour is the one D-740…D-745 describe: one `FixedLoopSystem`
answers "is there something to press", it is the only publisher of `interaction.prompted`, and it is the only thing
that turns an `interact` edge into one `PrankExecutor.start`. Three of its choices are worth stating because they are
where an implementation would normally go wrong. **Eligibility is gated before anything is measured**, in
hook → reach → facing order: given the twelve `interactable: true` records of `hallway_north_1.json` and the two prank
ids the pack ships, exactly **one** candidate is eligible, and the nearer `prank.locker_open` locker is refused while
`nearestTargetId` still names it — a nearest-of-all-props rule would prompt locked lockers and classroom doors, which
is what the fixture is there to catch. **Reach and facing are arithmetic against exported constants** (1.8 m
horizontal, dot ≥ 0.35) rather than a raycast or a physics overlap, so the module keeps `game-core`'s no-Rapier,
no-`three` boundary and one scan allocates nothing. **The copy is joined from the records** —
`` `${requiredVerb} — ${displayName}` `` — and asserted as the shipped string `E — Fire Alarm Pull Station` rather
than a fixture's.

**Gate measurements on the final tree**, each re-run detached with a recorded exit code after earlier foreground
attempts died with the terminal (exit 129, a launch artifact): lint `eslint .` exit 0 with no diagnostics · typecheck
every workspace plus the root test project exit 0, and `tsc -p packages/game-core/tsconfig.json --noEmit` exit 0 on
its own · unit **76 files / 1,690 tests** (+1 file / **+42 tests** over CUT-002's 75 / 1,648 — the whole delta is
`interaction-prompt-system.test.ts`; no existing test touched, skipped or renamed) · integration **17 files / 113
tests, unchanged** · content **13 files / 455 records / 0 errors / 13 warnings** (the inherited ledger, none added;
`packages/content/json/**` an empty diff) · assets **1 manifest / 2 entries / 0 errors / 0 warnings** · build exit 0 ·
**e2e 21 / 21 in 1.7 m, 0 failed, 0 skipped**, `e2e/**` an empty diff. The container gate is **not run** — no
`docker` CLI on this box, `deploy/**` untouched.

**The scope decision, recorded as DEV-1.** Two of this row's four bullets are shell work — construct the system in
`apps/web/src/boot.ts`, print it in a `?debug=1` `interact:` segment — and neither is implemented here, so no shell
file is touched and **nothing is visible to review on this PR**. The block is measured:
`packages/content/src/index.ts` exports `SHIPPED_ZONES` / `SHIPPED_PROPS` / `SHIPPED_CHARACTERS` /
`SHIPPED_CUTSCENES` and **not** `SHIPPED_PRANKS`, which D-745 assigns to PRNK-002, and
`grep -rn createPrankExecutor apps/web/src` is empty — `boot()` builds the loop, the bus, the player, the renderer and
the HUD, and no executor. The prank records themselves exist (`pranks: 2`) and `PrankExecutor` is complete, so what is
missing is exactly the two objects this system's `registry` and `startPrank` ports were shaped to receive. Wiring it
today would mean a prompt that appears over the fire alarm and does nothing when `E` goes down — the
locked-locker-prompting defect reintroduced from the other side, and the wave's first ALIVE-1 smoke written against a
toy start port instead of the real executor. The packet's *Deferred* section carries the paste-ready `boot()`
construction, the port-by-port mapping, the `interact:` segment format against `formatDebugOverlay`'s real shape, and
the two constraints on whoever pastes it: no "re-publish the prompt" timer, and no subscriber that re-emits
`interaction.prompted`.

**Three findings, and one correction to make before reading the row.** **F-2**: `packages/ui/src/hud-state.ts:228`
clears the prompt when `HUD_PROMPT_TTL_MS` lapses, which makes the TTL quietly a cancel key — a producer that
re-asserted the prompt at loop rate would pin the chip open, re-drive its entry animation at 60 Hz, and make "clears
within one tick of leaving the target" unsatisfiable in the browser no matter what the interaction system did. That is
why publication here is change-driven (one event for a standing player, over 1 tick or 300). Nothing in the repo
enforces that rule on a future producer, so the wiring packet is asked to assert ≤ 2 events through the real bus into
the real HUD reducer. **CR-4-1 stays a request, not a decision**: `interaction.cleared` is still absent from
`GameEventMap`, so clearing is the second `interaction.prompted` carrying `prompt: ""` beside the ids of the prop being
left — one publisher, no invented event, and a two-line body change if Architecture rules the other way. **F-3** is
the correction: the integration suite is **17 files / 113 tests**, exactly what CUT-002 recorded at this wave's
opening, and the "45 files / 734 tests" baseline this packet's own draft carried appears nowhere in `docs/ws4/**`,
`docs/packets/**` or `PACKETS.md`. Read gate **G4**'s `shell: prompt` cell against 17 / 113 — and note it has never
been filled: no file in `test/` imports the new system, so `test/hud-mirrors-game-events.test.ts` still hand-emits its
prompt and this row's integration half is owed with the wiring.

**What this changes for `main`.** Nothing a player can see, and that is DEV-1's point. The debt table's interaction
line stops reading "no interaction system module exists" and starts reading "the authority exists, nothing shipped
constructs it". Wave 4's first row stays open until PRNK-002 supplies `SHIPPED_PRANKS` and a constructed executor, at
which point the wiring, the overlay segment and the integration assertion land together. One question goes up rather
than down: whether D-741's camera-vs-capsule facing distinction needs its own assertion once a camera exists — this
system can tell that a facing vector arrived, not whose forward it was.

## PRNK-002 — the executor gets a caller, the prompt gets something to press, and the shipped records turn out not to agree with each other (branch `task/PRNK-002-executor-and-prompt-in-boot`, cut from `main` at `cb99178` (INT-001's merge); committed and **pushed**, PR body handed over by hand — this box has no `gh` CLI and no `GITHUB_TOKEN`, AGENTS §1)

**What is on the branch.** Eleven files: `apps/web/src/prank-wiring.ts` (new, 361) with 28 tests beside it (551),
`test/prank-executor-boot.test.ts` (new, 646, 10 boot-level integration tests), `apps/web/src/boot.ts` (+226/−2),
`apps/web/src/boot.test.ts` (+12/−9), `apps/web/src/main.ts` (+4/−1, DEV-3), `packages/content/src/index.ts` (+25),
`test/boot-content.test.ts` (+6/−2, DEV-2), and the three tracker files. **Nothing under `packages/game-core/**` moved** — not the executor, not the prompt system, not the
index — and neither did `packages/shared/**`, the renderer, the UI, the input package or `e2e/**`. INT-001's Deferred
section predicted the two missing objects precisely: they are now constructed in `boot()`, port by port, and its paste
sketch needed one change — the adapters live in `apps/web/src/prank-wiring.ts` rather than in a `game-core` composition
file, because boot composition needs `@rbr2/content` record shapes and no `game-core` module may import that package (the
per-package rule `eslint.config.js` enforces). The row's other two suggestions were no-ops: `vfx-ledger.ts` needed no
`accept` — `spawnVfx` is the surface D-744 already blessed — and `renderer-setup.ts` needed no prop lookup, because the
burst's position travels on the `PrankStartRequest` instead of being fetched back out of the renderer.

**The four sinks, and where each stops.** Heat goes to `HeatSystem.addHeat` unwrapped. The HUD callout needed no code:
`packages/ui/src/hud-state.ts` has subscribed to `prank.triggered` since UI-001, so constructing the executor switched the
callout on — a second callout path out of boot would have been a second owner of one event. The score port is
`createPrankScoreBridge`, which publishes **only** `score.awarded` (its own running counter as `total`, exposed as
`GameHandle.scoreTally`) and pointedly not `score.summary`; the `?debug=1` overlay's `score:` slot stays `n/a` and
`boot.test.ts:904` is left asserting exactly that, because filling it is SCI-001's exit gate (`01_sequence.md:98`) and a
PRNK-002 test that read a real number there would let row 2 look like row 3. The VFX sink is
`prankEffectVfxCues(definition, position)` reading the *registered definition's* own `effectSteps` for `vfx.*` entries:
`boot.ts` names no VFX id and draws nothing for a stage, so the audio entries in the same array draw nothing, and the
out-of-range, facing, cooldown and wrong-verb refusals produce zero cues because `spawnVfx` is only ever reached from
`prank.effect`. One overlay field is added — `interact`, joined from `InteractionPromptSystem.snapshot()` — and no new
segment, which is what keeps INT-001's format assertions where they were.

**Gate measurements on the final tree.** lint exit 0, no diagnostics · typecheck exit 0 (every workspace plus the root test
project) · unit **77 files / 1,718 tests** (+1 file / **+28** over INT-001's 76 / 1,690, the whole delta being
`prank-wiring.test.ts`; two census assertions in `boot.test.ts` moved, `loop.systemCount 4 → 6` and panel `listeners 2 → 3`)
· integration **18 files / 123 tests** (+1 file / **+10**, all of it `prank-executor-boot.test.ts`) · content **13 files /
455 records / 0 errors / 13 warnings, `pranks: 2`** — byte-for-byte INT-001's ledger, this packet adds no record, and
`vfx.steam_burst` is not among the 13 warnings · assets **1 manifest / 2 entries / 0 errors / 0 warnings** · build exit 0
(`✓ built in 4.71 s`, the same chunk-size advisory `main` prints) · **e2e 21 / 21 in 1.7 m, 0 failed, 0 skipped**, with
`e2e/**` an empty diff. **`docker:build` not run** — no `docker` CLI here, `deploy/**` untouched. The row's manual clause
("`pnpm dev`, walk to the alarm, see the marker") is **not run and not attached**: no display, no browser session, no clip.

**INT-001's two debts, as settled here.** Its **F-3** — "gate **G4**'s `shell: prompt` cell has never been filled: no file in
`test/` imports the new system" — is closed: the new integration file boots and asserts against
`handle.interaction.snapshot()` (`:382`) and the real `interaction.prompted` stream off the bus (`:405`). Its **F-2** ask —
the prompted storm bounded at **≤ 2 events through the real bus into the real HUD reducer** — is only *partly* answered, and
is recorded as this packet's **F-5** rather than claimed as done: the rig pins one publisher at ≤ one publish per tick, but it
does not mount `packages/ui`'s reducer, and the bound is per-tick (≤ 60 over the settle window), not ≤ 2 in total.
`interaction.prompted` still has exactly one publisher in the shipped build, and no second subscriber re-emits it — the two
constraints INT-001's Deferred section put on whoever pasted its sketch are both held.

**Five findings, and the first is the one to read.** **F-1: as shipped, the player cannot trigger the fire alarm.**
`prop.fire_alarm.basic` carries `requiredVerb: "E"` while `prank.fire_alarm` carries `triggerVerb: "pull"`; the prompt system
forwards the **prop's** verb into the request (`interaction-prompt-system.ts:749`) and the executor compares it against the
**definition's** (`executor.ts:407`), so the shipped combination answers `wrong_verb` and nothing draws. Every success-path
test in the new file therefore runs on a fixture that rewrites the prop's verb (`:182`), and the pair as shipped is pinned at
`:620`, where the assertion is the refusal (`:640`) and the empty renderer (`:644`). Reconciling the two canon fields is not
this packet's call and `packages/content/json/**` is not an owned path — but until it happens, `01_sequence.md:83`'s "pranks
fire end-to-end" cannot close for row 5, and this row's V-1…V-5 are boot-level evidence, not browser evidence. **F-2**: of the
three prank ids the shipped props hook — `prank.fire_alarm` once, `prank.locker_open` twice — only one has a record, and
`prank.pull_my_finger`'s record is hooked by nothing; D-745's registry gate turns each miss into `hookReport` rather than a
dead prompt, which is the right behaviour and the wrong ledger. **F-3**: under that same gate a non-prank hook —
`zone.enter('zone.classroom_104')`, `audio.broadcast_announcement`, `pa.play_morning_announcement` — can never prompt. That is
what this packet asked for and what INT-001's snapshot semantics expect, but "Press E to enter 104" needs a grammar decision
first. **F-4**: the heat clause is asserted as "it moved" (`:567`), not "by the record's delta"; the delta itself is pinned in
PRNK-001's suite (`executor.test.ts:443`). **F-5** is the INT-001 ask above.

**Tracker drift, corrected in this branch's docs commit.** `PACKETS.md`'s `INT-001` row still read "**IN PROGRESS** … PR **not
opened**" two merges after `INT-001` landed in `main` as `cb99178`; it now reads MERGED, and PRNK-002's row moves from PLANNED
to delivered-in-PR. Editing another packet's row is a deviation and is declared as one — the precedent is WRLD-004's row-42
correction, recorded rather than quietly amended.

**What this changes for `main`.** For the first time the hallway answers a keypress with a stage machine: one `interact` press,
in reach and facing, becomes exactly one `PrankExecutor.start`; the record's five stages run in order; its steam burst draws at
the alarm rather than at Roger; its 150 points publish as the event `packages/ui`'s score box has mirrored since UI-001; its
heat cost lands on the ladder. `boot().loop.systems` is **6** — input ungated, then movement, physics, heat, prompt, executor,
the last two behind the simulation gate so a cutscene holds prompt and executor shut together. The debt line that read "the
authority exists, nothing shipped constructs it" stops being true, and Wave 4's row 2 closes on everything except the visible
marker. Four things stay open and go up rather than down: the verb pair (F-1), the prank-hook and hook-grammar ledger (F-2,
F-3), the HUD-reducer half of INT-001's F-2 (F-5), and the screenshot, which is a human's.

## SCI-001 — the overlay's `score:` slot stops lying: one accumulator, one emitter, and a placeholder that had been pinned in two test files (branch `task/SCI-001-score-system-in-boot`, cut from `main` at `bad38c6` (PRNK-002's merge, PR #54); code at `a357b99` plus these records; committed and **pushed**, PR **not opened** — this box has no `gh` CLI and no `GITHUB_TOKEN`, so the compare link and the finished body are handed over by hand, AGENTS §1)

**This is the packet whose spec file came first.** `docs/packets/SCI-001.md` was written at pickup, before any code — the convention `PACKETS.md:272-276` states and PRNK-002 broke — so its six decisions (SD-1…SD-6) are dated before the diff, and the verification record at the end measures against them rather than describing what happened to get built. The row's own exit gate (`01_sequence.md:95-98`) is four clauses: one successful `prank.fire_alarm` awards exactly the record's `points` once, a rejection awards zero, a second success after the cooldown awards again, and `boot.test.ts` sees the real number in the overlay — each is named against a test in the packet's *Acceptance tests* table, and the third is `score.test.ts:220` ("refuses inside the window, then pays again, and the total accumulates instead of resetting").

**What shipped is 98 lines.** `packages/game-core/src/score/score.ts`: `ScoreSystem` (`:46`) is `value()`, `add(points, reason)` and `award(points, reason)`; `createScoreSystem(options)` (`:96`) over class `Score` (`:62`), which is heat's shape (`heat.ts:54 / :76 / :143`) with the same one-mutation-one-emit rule heat's private `apply` runs (`heat.ts:124-136`). `add` (`:80`) accumulates and emits `score.awarded` `{ points, reason, total }` in the same body; `award` (`:86`) calls `add`, so the name D-746 asks for and the name `PrankScorePort` declares (`executor.ts:62-64`) are one implementation and there is no second total to drift; the guard at `:81` refuses zero and non-finite points in the shape heat's `addHeat` uses (`heat.ts:104`). Exported through `packages/game-core/src/index.ts:106-109` — the barrel, no deep import, so `boot.test.ts`'s boundary census stays at zero. Boot constructs it at `boot.ts:440`, hands it to `createPrankExecutor` unwrapped at `:1100-1103` for the reason heat is unwrapped, publishes nothing itself, and prints `score: score.value()` at `:1405` where PRNK-002 left `score: null`. `loopSystems` (`:1281`) is untouched: score is **not** a fixed-loop system (SD-4), so `systemCount()` stays 6.

**Three things worth stopping on.** `score.summary` gets **no** publisher (F-1): its payload (`events.ts:68`) is a per-reason breakdown with no subscriber — `packages/ui` copies `score.awarded` verbatim (`hud-state.ts:189-194`) — and D-746 plus this row's stop conditions read "no new event", so the accumulator keeps no `pointsByReason` map at all; PRNK-002's Deliverable 3 clause "the breakdown is SCI-001's aggregate" is corrected by this row rather than obeyed, and if anyone wants that map it is a wider change than it looks. Second, negative awards land and the accumulator is unclamped (SD-5): no shipped record authors negative points, no authority can penalise yet, and inventing a floor would be inventing a rule. Third, `createPrankScoreBridge` is **superseded, not deleted** (SD-6): `boot.ts` stops importing it and it keeps its file and its four tests, because `apps/web/src/prank-wiring.ts` is PRNK-002's owned path; two live publishers of `score.awarded` for one prank is precisely the defect this row exists to prevent, so it could not stay wired. Its doc-comment (`prank-wiring.ts:56-64`) still describes itself as boot's score sink and still says the overlay prints `n/a`; both are now false, the comment was left whole instead of half-edited, and the deletion that removes it is filed as this packet's N-1.

**Two test files had to move, and both are declared deviations, not tidying.** `apps/web/src/boot.test.ts` (+31/−1, **DEV-1**) is the file the row's own exit gate names, and it held `expect(overlay).toContain("score: n/a")` at main's `:904` — PRNK-002 pinned the placeholder deliberately, "because filling it is SCI-001's exit gate" (`docs/packets/LOG.md:1455`). One cold expectation moves to `score: 0` (`:934`); one test is added (`:899-914`) that drives `handle.score` and reads the panel at `score: 0` → `score: 150` → `score: 175` plus one bus payload. Nothing else in that file was touched — the head-segment pins, the loop-count pin at `:690` and every other segment assertion are byte-identical. `test/prank-executor-boot.test.ts` (+13/−8, **DEV-2**) is another row's file, and PRNK-002 set the precedent for moving another row's assertion rather than leaving it red: its `:564` asserted `score: n/a` after a *paid* prank, which is the exact moment this row makes it fail. The edit is assertion-only (10 tests before, 10 after) and raises the bar — the panel must print `score: 150`, and `handle.score.value()` (`:569`) is now asserted against the record's own points, which is the upgrade PRNK-002's note said this row would bring.

**One correction to PRNK-002's entry above.** Its paragraph at `:1453-1454` says its bridge's running counter was "exposed as `GameHandle.scoreTally`". No such field exists on `GameHandle` — not on `main`, not after this row: main kept the bridge in a local (`git show main:apps/web/src/boot.ts` `:1082`) and passed it only as the executor's `score` port (`:1086`), so the tally was never readable from outside the bus. `boot.ts:1471`'s `score` is the first time it is. Recorded as **F-4** in [`SCI-001.md`](./SCI-001.md) so the tracker stops citing it.

**Gate measurements on the final tree.** Focused first: `score.test.ts` **13 passed**, `boot.test.ts` **81 passed**, `test/prank-executor-boot.test.ts` **10 passed**. Then `typecheck` exit 0 (root plus every workspace project) · `lint` exit 0 with no diagnostics · `unit` **78 files / 1,732 tests** (+1 file / **+14** over PRNK-002's 77 / 1,718 — the whole delta is `score.test.ts`, and boot's 80 → 81 is DEV-1's one added test) · `integration` **18 files / 123 tests**, unchanged — the two touched files were already collected, which is what two declared deviations should look like on a count · `validate-content` **13 files / 455 records / 0 errors / 13 warnings** · `validate-assets` **1 manifest / 2 entries / clean** · `build` exit 0 · `test:e2e` **21 passed** — all re-run detached on the final tree at `a357b99` with logs (`/tmp/sci001-gates.log`, `unit.log`, `integration.log`, `static.log`, `build.log`, `e2e.log`, `focused.log`). `pnpm docker:verify:build` **not run**: it is not one of this row's three exit-gate clauses, the tree is renderer-, asset- and dependency-invariant, and the wave's standing 210 s local-`docker`-daemon caveat (`PACKETS.md:149`) goes with it — the host has no `docker` binary. The overlay clause is met by assertions on the real panel output, not by a screenshot.

**What this changes for `main`.** The overlay's `score:` slot is filled. `score.awarded` goes from "somebody else's event" to exactly one emitter and one accumulator in the product tree — 4 emission sites in `packages/game-core`, 1 subscriber — and the placeholder `GameHandle.score = null` becomes the accumulator itself, so tests and the dev rig read the number the player sees instead of a tally a stand-in invented. The fixed loop is untouched at **6** systems: the score system is an event respondent, per the "not on the fixed loop" clause (`01_sequence.md:89`), and no interval or per-frame work was added. `packages/shared/**`, the renderer, the assets and the content schema are untouched, so there is no new event id for the Architecture-owned schema to absorb and nothing for RNDR/UI/AUDIO to react to. `score.summary` remains publishable-by-anyone and published-by-no-one, which is the one place the spec's "and the breakdown behind it" does not close; that is an `EventPayloadMap` decision, and it is filed up rather than decided here. Two things are left deliberately stale for their owners: `createPrankScoreBridge`, now dead code in a file that is not this row's (N-1), and the `reason` string a score row will eventually have to prettify (N-2). Wave 4A's scoreboard: row 1 **INT-001** merged (`b979d18`, PR #53), row 2 **PRNK-002** merged (`bad38c6`, PR #54) with its screenshot the one clause still owed, row 3 **SCI-001** off the critical path and in review — and because SCI-001 and PRNK-002 were the only two rows left that touched boot wiring at all, this was the last window in which a Wave 4A pickup could still have been taken clean off `main`.

## PLY-007 — crouch stops him and bends him: `crouchSpeedMps` 1.6 → 0, and the stance travels by name instead of being guessed from a speed (branch `task/PLY-007-crouch-stance-motionless-hold-and-bent-knees`, cut from **PLY-006's branch at `8140b9f`** because it rewrites lines that commit authored; code at **`89a5132`** plus these records; committed and **pushed**, PR **not opened** — no `gh` CLI and no `GITHUB_TOKEN` on this box, so the compare link and this body are the hand-over, AGENTS §1)

**This packet exists because PLY-006 obeyed its plan line.** `docs/ws5/01_sequence.md` told it that holding crouch
"halves the wish but never zeroes it", and so `crouchSpeedMps` shipped at 1.6 between two whole-number paces while
every joint in `apps/character-designer/src/preview.ts`'s `crouch` still sat unread after ANIM-001 had wired the rig
up. The reading this packet works to is the one the human asked for: `Crouch` is a posture — it stops him, it bends
him, it does not stop him turning. Both halves had to be done in a specific way. It is a **speed of 0 and not a
zeroed wish vector**, because `physics-rapier` writes horizontal velocity as `wishDirection × desiredSpeedMps`: the
speed halts the capsule outright, and leaving the wish alive is what keeps the facing damp following the keys, which
is the whole of "turn in place". And the posture is **carried, never inferred** — a crouched body and an idle body
are both speed 0, so `MotionEstimator` cannot tell them apart, hence `MovementIntent.crouch` → `boot.ts`'s read of
`lastIntent()?.crouch` (never `input.held`: the renderer has no keyboard, and two places deciding means they can
disagree) → `RenderEntity.stance` → `stepGait(…, stance)`, with only the easing in `GaitState.stanceBlend`. `S-2` is
the case that fails if anyone folds posture back into speed.

**Two findings worth carrying.** First, the assertion `S-5` exists for: `CharacterLocomotion.apply(root, transform)`
with no stance must reproduce the pre-PLY-007 pose **component for component**, including the breath of the idle
stride — a stance parameter that quietly biased the default would have moved every character in the game while
looking like a two-line change. Second, a real bug the first full typecheck caught: `S-5`'s quaternion compare
indexed a tuple under `noUncheckedIndexedAccess`, and once that was fixed with an `every` over the tuple and a
`?? Number.NaN`, `pnpm typecheck:root` ran for the first time and surfaced a second error at
`test/player-movement.test.ts:503` — `intent.crouch` is `boolean | undefined` precisely because the field is
optional by design, and the test fixture assigned it into a `boolean`. Both now say "not told means standing". A
third, quieter one: the new integration case first failed at 0.785 rad of turned facing, because its fixture held
`KeyW` while asking for a turn — a 45° wish steers the damp honestly. Releasing `W` is the fix; the physics was
right, and it is recorded so nobody "restores" the two-key hold.

**Deviations, declared not tidied.** `packages/shared/**` is Architecture-owned (08:84) and gained
`MovementIntent.crouch?`, `RenderEntity.stance?`, `CHARACTER_STANCES`/`CharacterStance`/`isCharacterStance` — both
fields optional so every descriptor and intent written before this packet compiles and behaves identically; this is
the presentation half of the `CR-5-2` shape **D-758** defers, and no adapter reads it, no capsule changes. `test/**`
is Quality's lane. Three of PLY-006's unit cases were re-pointed ("halves the wish…", "changes the one number it
names…", the selector case) rather than deleted, and PLY-006's exit gate ("a crouch which happens to zero the wish
can never be reached") is superseded on purpose. `isCharacterStance` has no caller yet — it follows `renderer.ts`'s
own `isCharacterSlotName`, and `stanceOf` compares the literal because its input is already typed; CLEAN-001's
dead-surface rule says adopt it or drop it, and that goes up rather than down.

**Gate measurements on the final tree.** Focused first: `animation.test.ts` **21 passed** (six new `S-1`…`S-6`),
`player/movement.test.ts` **36 passed**, `test/player-movement.test.ts` **13 passed**. Then `pnpm lint` exit 0 ·
`pnpm typecheck` exit 0 (16 projects + `tsconfig.tests.json`) · unit **87 files / 1,952 tests** · `pnpm
test:integration` **20 files / 136 tests** · `content:validate` 0 errors with the same 3 pre-existing warnings and
`assets:validate` 0 errors, both unchanged · `pnpm build` exit 0, 131 modules in 2.38 s, `index` 995.50 kB /
`three.webgpu` 744.41 kB / `rapier` 4,336.73 kB. **Not run**: `pnpm test:e2e` (no Chrome or Playwright browsers on
this box — CI must show it green, and no e2e case asserts a stance at all today) and `pnpm docker:build` (no docker
CLI; `deploy/**` and build config untouched). The screenshot/clip 08:178 wants for a visible change is a human's.

**What this changes for `main`.** `KeyC` stops meaning "walk quietly" and starts meaning "get down and stay put":
`PLAYER_MOVE_TUNING` has two paces instead of three, `MovementIntent` has six fields instead of five, and
`RenderEntity` can name a posture the rig knows how to draw. ANIM-001's walk and idle is provably unmoved, the
collision capsule is untouched, and `CR-5-2`/**D-758** stays deferred exactly as written — the pelvis does not
descend, so this is "down low", not "low enough to fit somewhere new". ANIM-002 should reuse
`LOCOMOTION_TUNING.crouchPose` rather than author a second crouch, and the designer's own copy of those angles is
the duplicate this port knowingly left behind.

## ANIM-002 — the gait gets rows instead of dials: four band rows, one hysteresis pair, and a stride blend that cannot break the phase (branch `task/ANIM-002-run-bands-and-crouch-posture`, cut from **`origin/main` at `6b4d475`** — PLY-007's merge, PR #66, because this row bands the posture that commit landed; the local `main` ref in this checkout is eight commits behind and is not the base; single feature commit plus this record; committed and **pushed**, PR **not opened** — no `gh` CLI and no `GITHUB_TOKEN` on this box, so the compare link and the finished body are the hand-over, AGENTS §1)

**The packet's own thresholds were the first thing that had to go.** `BD-2` proposed a run band entering at
2.4 m/s and exiting at 2.0. Read against the speeds order 2 actually authored — PLY-006's
`PLAYER_MOVE_TUNING.walkSpeedMps` 3.2 and `runSpeedMps` 5.6, with `PLAYER_CROWD_TUNING` walking the hallway at 1.2
— those numbers put Roger's *ordinary walk* past the enter threshold: he would have been animated out of the run
row the whole way down the hall, and every ANIM-001 V-gate would have been measuring a body no player ever sees.
What ships is **enter 4.4 / exit 3.6 m/s** — the window straddles the midpoint of the two authored paces, the exit
stays above the authored walk so a walk never flirts with the run row, and both stay above the crowd's 1.2 so
CRWD-001's bodies stay on the walk row for the reasons `F-5` records. This is deviation **PD-4**, and `A-0` is the
pin that fails if a retune on either side of the pairing breaks the bracket again. The blend itself mixes the rows'
**reciprocal strides** under a `bandBlendTauSeconds` 0.18-smoothed `runBlend` rather than lerping stride directly
(`BD-4`); mixing stride linearly would move the phase advance per metre at the seam, which is how a band change
turns into a step that stalls or slides backwards. `A-5`'s 600-frame up-and-back ramp is the case that would catch
it, and its foot-velocity clause is measured as forward phase/stride invariants because planar foot position is
`joints.ts`'s business, not the integrator's (**PD-5**).

**Two things this row found rather than settled.** The `crouch` row carries `hipPitchRad` 0.22, and PLY-007's
`crouchPose.hips.pitch` is 0.1 — the row's number came out of the plan's "hip height per band", the pose's out of
the designer. They cannot both be the pelvis, and because `towardsCrouch` (`gait.ts`) **replaces** the joint at a
saturated stance instead of mixing with it, it is the authored 0.1 that gets drawn; the row's 0.22 only ever shows
up mid-ease, where it peaks near 0.11 rad before settling back. `A-2` asserts exactly that curve and says in its
own comment that it is pinning existing behaviour, not endorsing it — that is finding **F-6**, next to **F-1**'s
crouch-kinematics question. The second is smaller but will bite the next person reading a gate: at a saturated
stance no band's leg swing is readable off a real crouched pose, so `A-1` and `A-2` read the crouch row's shape with
the row **dialled into the walk slot** (`rowAsWalk`) and leave its cadence to the real stance path in `A-3`. That
is **PD-7**, and it is why the amplitude gates and the cadence gates do not sample the same tuning object.

**Gate measurements on the final tree.** Focused first: `animation.test.ts` **30 passed** (the nine new
`A-0`…`A-8` on top of ANIM-001's `V-` and PLY-007's `S-`, neither of which moved). Then `pnpm lint` (`eslint .`)
exit 0 · `pnpm typecheck` exit 0 (16 projects + `tsconfig.tests.json`) · unit **87 files / 1,961 tests** (+9, all of
it this file) · `pnpm test:integration` **20 files / 136 tests**, unchanged — nothing here touches the sim ·
`content:validate` 15 files / 472 records / 0 errors with the same 3 pre-existing dangling-reference warnings and
`assets:validate` 1 manifest / 2 entries / 0 errors, both exit 0 · `pnpm build` exit 0 in 5.27 s, `index` 997.87 kB
against PLY-007's 995.50, `three.webgpu` 744.41 kB and `rapier` 4,336.73 kB untouched. **Not run**: `pnpm test:e2e`
(no Chrome or Playwright browsers on this box — CI must show it green, and no e2e case asserts a gait band today)
and `pnpm docker:build` (no docker CLI; `deploy/**` and build config untouched). The three-silhouette smoke
`01_sequence.md:108-109` asks for, and the clip 08:178 wants for a visible change, are a human's: cross 4.4 m/s,
ease back under 3.6, hold `Crouch`, stand still for ten seconds.

**What this changes for `main`.** `LOCOMOTION_TUNING.bands` is now the source of gait *shape* — stride, cadence,
amplitude, cruise lean and pelvis pitch per band — while the flat fields stay what ANIM-001's gates read, with
`A-0` pinning the two copies of the walk row against each other until **F-2**'s deduplication lands.
`CharacterLocomotion.apply()` takes a `CharacterStance` (an omitted one is `"stand"`, bit for bit, per `A-8`), and
`stats().bands` is the per-frame row tally ALIVE-7 wanted and `A-7` now reads. No content, no asset, no
`packages/shared/**` and no `packages/game-core/**` file changed: this row *reads* the authored speeds in a gate and
leaves them alone. Open for whoever owns the next pass: **CR-4-7** re-authoring the four rows (every gate reads its
ranges from the table, so the numbers move with it), **F-1**/**F-6** on how much of the crouch is the band's and how
much is PLY-007's pose, and **F-5**'s question of whether crowd bodies should ever reach the run band at all.

## AUD-002 — the soundtrack arrives as arithmetic: a 92 BPM D minor table, one pump off the context clock, and a duck that lands on the bed's own fader (branch `task/AUD-002-synthesised-score-ambience-music-director`, cut from **`origin/main` at `9dbec8d`** — ANIM-002's merge, PR #67, because this row sits on the seven-bus mixer AUD-001 landed there; the local `main` ref in this checkout sits at `51dc050` and is not the base; code at **`cab8cd6`** plus these records; committed and **pushed**, PR **not opened** — no `gh` CLI and no `GITHUB_TOKEN` on this box, so the compare link and the finished body are the hand-over, AGENTS §1)

**D-760 asked for a score with no bytes in it, and the graph had never had a clock to hang one on.** `packages/audio`
came out of AUD-001 with a mixer, a gesture gate and a never-throw rule, and no scheduler of any kind. The obvious
pump — `setInterval` off a bar length, which is what every WebAudio write-up does — would have made this row's own exit
gate unprovable: *"nothing is scheduled before the gesture and one bar after it"* is only a testable claim if the thing
doing the scheduling takes its time as an argument. So `MusicBed.pump(context.currentTime)` is the only clock, at most
one bar per turn (`MUSIC_MAX_BARS_PER_PUMP` 2 as the stalled-loop cap) and at most `MUSIC_LOOKAHEAD_BARS` 0.5 of a bar
ahead of the context, and the frame loop calls it. What that buys is the whole `music/scheduler.test.ts` file: twelve
pumps walk the four-bar loop and the assertion is *what is scheduled, and when*. What it costs is declared rather than
hidden — **N-4**/**F-3**: a hidden tab, a `gameplay_paused` cutscene or an FPS collapse stops the scheduling, and when
the half-bar lookahead runs out the bed goes **quiet rather than glitch**. That is the intended shape (a second clock
would be untestable), and nobody has heard it yet, because this box has no browser to listen in.

**The duck the exit gate quotes is not a shape that exists in this tree, and the row did not invent one to match.**
`01_sequence.md` words the request as `{ bus: "sfx", gain: 0.25, holdSec: 0.35 }`, but `bus` is a member of
`PlayOptions` in `packages/shared/src/audio.ts`, not of any duck — so `duckMusic()` takes depth and hold, the only two
things a duck can actually ask for, and the question is flagged as **N-7** instead of answered with a new field. Nor
does the duck move the `music` **bus** fader: a bed builds its own `GainNode` (`music/scheduler.ts:140`) and hangs it
off `BusGraph`'s node, so `duckMusic()` moves the layer and the authored `AUDIO_LEVELS.music` level stays exactly where
the mixer put it. That is **DEV-2**, `audio-buses.ts` stays untouched, and the split is asserted from both sides —
`scheduler.test.ts › takes the layer to a quarter of rest and leaves the authored bus fader alone` and the adapter's
matching case — because two of these cases were *written against the bus fader first and passed for the wrong reason*.
Reading did not catch that; running did. Overlapping requests extend the deepest single hold instead of nesting, so
three barks inside one bar duck the bed once, and a restore on an already-restored layer is a no-op rather than a
negative.

**Where the duck listens turned out to be a gap in someone else's row.** The director subscribes to exactly four
events, but `audio.sfx` has **no non-test emitter anywhere in the tree**: `apps/web/src/prank-audio-wiring.ts:91-111`
calls `playCue` / `playBark` directly and never emits the event. Rather than add an emit into a file this row does not
own, it ships two duck paths — the director's event path, and the adapter pulling its own bed back for the length of a
cue — because that pair is what makes ALIVE-8 true *today*, and flags the missing emitter as **N-2** for the lead to
place: BARK-001 gap, Wave-4 gap, or deliberate.

**Gate measurements on the final tree.** Re-measured on the committed tree rather than carried over from an earlier
draft: `pnpm lint` (`eslint .`) exit 0 · `pnpm typecheck` exit 0 (16 projects + `tsconfig.tests.json`) · unit **89
files / 2,020 tests** (+2 files / +59 tests: `music/scheduler.test.ts` 20 new, `audio-adapter.test.ts` 32 (+6),
`music-director.test.ts` 27 new, `boot.test.ts` 93) · `pnpm test:integration` **20 files / 136 tests**, unchanged —
audio has no integration seam to add one to (**F-6**) · `pnpm content:validate` **15 files / 472 records / 0 errors**
with the same three pre-existing dangling-reference warnings `main` carries, and `pnpm assets:validate` **1 manifest /
2 entries / 0 errors / 0 warnings**, both exit 0 and both identical to main: no `assets/audio/`, no audio row, which
*is* D-760's last clause · `pnpm build` exit
0, `index` **1,015.44 kB (gzip 275.40)** against ANIM-002's 997.87, `three.webgpu` and `rapier` untouched. **Not run**:
`pnpm test:e2e` and the human listen (no Chrome or Playwright browsers here — CI must show it, and the exit gate's
*sound* is a human's: first click brings bed and hallway up together, a prank key steps the bed back and returns it,
`AudioPanel` mute drops everything at once, `F1 → Copy report` contains `music: playing (tempo 92, key Dm)`) and
`pnpm docker:build` (no docker CLI; no deploy file touched). **One acceptance row is a gap, not a green line**: row 8's
*"nothing touches the network"* has no request-counter assertion (**F-5**) — `makeRig()`'s fetch fake is unreachable
from the cases — so it rests on a static grep that returns three lines, all of them prose in file headers.


**Deviations, declared not tidied — six, in the packet file.** **DEV-1** is the one a reviewer should look at first:
`packages/audio/src/webaudio-types.ts` is not on this row's owned paths and *was* edited — additive only, every new
member optional (`createOscillator?`, `createBiquadFilter?`, `createBuffer?`, three `AudioParam` ramps) so every fake
already in the suite still satisfies it, on the strength of that file's own header telling a later packet to declare
what it is missing as optional and degrade; the alternative was a quiet `any` cast at every node creation. **DEV-3** is
the second time this repo has paid for `eslint.config.js`'s `SHARED_ONLY` rule with a duplicated type: the director is
supposed to map events *to the adapter* and cannot import `@rbr2/audio`, so `MusicBedPort` declares the members it
needs and `boot.ts` hands it the real adapter — the `InteractionStartPort` pattern. **DEV-4**: the `music:` fact is its
own boot-report line, one frame after `audio-setup.ts` (not owned) writes `audio-gate: running`. **DEV-5**: the four
test files the Deliverable named are one 483-line `scheduler.test.ts` plus the adapter file's `the generated beds`
block — every acceptance row is asserted somewhere in those two, the layout is not what was promised, and splitting it
is a follow-up rather than a rewrite. **DEV-6**: the beds are built when the shell asks, not inside `unlock()`, with a
`pendingBedStarts` queue that replays a pre-gesture request when the gate opens — which keeps *"nothing is scheduled
before the gesture"* literally true for a shell that asks too early.

**Findings worth carrying.** **F-1**: the audio barrel exports `GainNodeLike` / `AudioContextLike` but not the four
synth node/type shapes, so a test inside the package must import them from `./webaudio-types` and anything outside the
package cannot type a host double at all — that cost two red typecheck rounds before it was found. **F-2**: there are
now **three** hand-built doubles of the same WebAudio surface (`audio-adapter.test.ts`'s `FakeContext`,
`music/scheduler.test.ts`'s rig, and `boot.test.ts`'s mirror, which is a mirror precisely because an app test may not
name `@rbr2/audio`); a shared fake module is a small follow-up packet, and until it exists every music case has to be
written twice — and it is also what would close **F-5** in one case per bed. **F-4**: `pendingBedStarts` is the
adapter's first *intent-before-the-graph-exists* memory; mute, separation and levels already replay theirs, and a third
one wants its own type rather than one more pair of booleans on a 970-line adapter.

**What this changes for `main`.** `@rbr2/audio` gains a music seam (`startMusicBed` / `startAmbienceBed` / `duckMusic`
/ `tickMusic` / `musicStatus` / `isMusicBedControls`) that is **additive on top of an unchanged `IAudio`** — `MockAudio`
and every existing caller compile untouched, and the composition root probes for the seam instead of assuming it.
`@rbr2/game-core` gains `MusicDirector` behind two structural ports and never names `@rbr2/audio`. The overlay has a
`music:` slot ahead of `input:` that goes quiet rather than claim a bed, and `GameHandle.music` puts the director on
the handle so `dispose()` releases it before the adapter it talks to. Nothing is fetched, decoded or licensed: no
`assets/**` byte, no manifest row, no `packages/shared/**` change, no content record. Open for the lead: **N-2**'s
missing `audio.sfx` emitter, **N-7**'s duck shape, **F-3**'s frame-loop clock under tab-blur, and whether tempo and key
should stay in code (**N-6**) or become a record.

## CRWD-002 — the crowd walks lanes it never re-derives, in three bodies it did not have, from a deal one zone seed controls (branch `task/CRWD-002-crowd-lanes-three-bodies-variants-twins`, cut from **`origin/main` at `24118da`** — AUD-002's merge, PR #68, the remote's tip when the branch was cut; this checkout's *local* `main` ref sits at `51dc050` and is not the base; code at **`32fdb9c`**, the branch's only code commit, plus these records; committed and **pushed**, PR **not opened** — no `gh` CLI and no `GITHUB_TOKEN` on this box, so the compare link and the finished body are the hand-over, AGENTS §1)

**Wave 5's largest spec, and the first element a wave spec names that this tree cannot finish.** Order 5 asks for four
things: lanes that stay put, three student records with three real bodies, a variant deal that is deterministic per zone and
per member, and twins as two adjacent members sharing one body and one height scale. Three of the four ship whole. The
fourth ships in the sim and stops at the sim: `heightScale` is dealt, bounded, snapshotted and asked for by the renderer,
and **no scale channel reaches the GPU**, because `packages/shared/**` is this packet's stop condition and inventing a
`RenderEntity` field is Architecture's call, not order 5's. That is **R1** / **F-2**, and the packet's Definition of done
leaves the "you can see it" box unticked rather than rounding up.

**Lanes arrived as a three-slot pattern, not a per-member plan.** `CROWD_LANE_PATTERN` `[0,+1,-1]` and
`CROWD_LANE_HALF_WIDTH_METRES` `0.45` in `crowd/tuning.ts`, folded by release slot, so six standing students take centre,
+0.45, −0.45, centre, +0.45, −0.45 — the shape D-761 drew, generalising to any count without a per-zone lane list (and the
zone gets no say: `zone.schema.json`'s `crowd` object stays `additionalProperties: false`, and lane count as authored content
is Note 1 for Architecture/Content). The restraint that mattered more than the shape: `position` **stays the authored route
point** and the sideways shift rides beside it as `laneOffsetMetres` / `lanePosition`, applied across the member's own
facing. The route follower, the two-tick retirement tests and every CRWD-001 assertion therefore see an unchanged member,
while boot, the renderer and the browser probe read `lanePosition`. Nothing re-chooses a lane: a member whose route bends
keeps its offset, which is a lane painted on the ground, not a decision.

**The variety D-761 asked for is a deal, and a deal needs a seed.** `crowdVariantSeedFor` is an FNV-1a-32 over the zone id;
`crowdVariantIndexFor` guarantees **exactly one rotation of the pool per block of three release slots**, which is what makes
"three bodies, deterministically" testable rather than merely likely; `crowdHeightScaleFor` steps each record's own authored
`heightScaleRange` `[0.85, 1.05]` in 20 cm parts rather than inventing a height. Two zone ids deal different sequences, the
same zone id deals the same sequence across two systems and two runs, and shrinking the pool to one record degrades to one
body without an error — visible as `CrowdSnapshot.distinctBodyCount`, not as a crash. What is *not* here is the pack-time
half of the design: `tools/content-validate/src/crowd.ts` was never written, so the seed lives in exactly one file and
nothing outside `game-core` can answer "what will this zone look like" — **F-1**, and with it the fact that a content edit
dropping the `crowd` tag off two records is invisible until someone reads the overlay.

**A twin turned out to be an index pair, not a relationship.** `crowdTwinStartIndex` opens **one** pair per zone, only when
the two lanes involved sit within half a lane width of each other, and the pair shares `bodyAssetId` and `heightScale` under
one `twinId`. Because identity is dealt at admission from the release slot, twins cannot drift apart when the crowd walks,
`targetCount: 1` yields no twin, and `targetCount: 2` in adjacent lanes yields exactly one. `crowd.test.ts` grows **17 → 34**
cases carrying those clauses.

**Three bodies meant three sets of bytes, and one of charpipe's own rules had to move first.** D-CHRP-1 makes two generic
bodies in one tier with one rig byte-identical *on pain of failure*, so CR-5-5's three bodies with three sets of proportions
could not be authored at all. **DEV-2** re-grades that rule to a **warning** for second-and-later generic bodies, leaves
"this record changed nothing" **failing**, and moves the fixture `fixtures/failing/generic_body_divergent/` →
`fixtures/warns/generic_body_divergent/` byte-identically — a category change with a category-consistent home, and the
`warns` census goes 15 → 16 while `failing` stays at 39. `tools/charpipe/**` is on this row's owned list, so the edit was
allowed; whether the *framing* is right is **F-3**, and it wants Architecture plus Content/Art rather than this row's opinion.
The bodies themselves are three charpipe builds — 32 448 + 32 460 + 32 460 = **97 368 B** of `.glb`, one binder each — and
the three records went into the **one** content file `generic_students.json` rather than three siblings, which is **DEV-6**
(it is why `packages/content/json/manifest.json` and `packages/content/src/index.ts` needed no edit at all) and **DEV-9**
(`01_sequence.md:143-150` and D-761 both say "two new sibling records"; the canon was not edited to match the delivery).
`char.generic_student` keeps its record and loses the `crowd` tag, so the pack still ships 06:191's four generic roles while
the crowd's pool is exactly three tagged bodies.

**Gate measurements on the final tree.** Focused first, each exit 0: `crowd.test.ts` **34**, `renderer-setup.test.ts` **58**,
`test/crowd-boot-render.test.ts` **4**. Then one sequence on this box's clock of 2026-12-26 (`node` v24.22.1 / `pnpm`
12.29.0): `pnpm typecheck` exit 0 · `pnpm lint` exit 0 · `pnpm test` **89 files / 2,040 tests** · `pnpm test:integration`
**20 files / 136 tests, unchanged** — no new file and no new case, because `crowd-boot-render` (4) and
`character-assets-serve-consistency` (9) were reshaped where they stand; that is **DEV-3** visible on a count, and AUD-002's
row above records the same 20 / 136 · `pnpm content:validate` **15 files / 526 records / 0 errors / 3 warnings**, and the same
validator re-run with `generic_students.json` restored to its single record reports **472 records, `chars: 5`** — so the whole
ledger movement is CR-5-5's three records (**472 → 526**, `chars: 5 → 8`) and the three warnings are the inherited ones ·
`pnpm assets:validate` **1 manifest / 5 entries / 0 errors / 0 warnings**, up from 1/2/0/0 (**DEV-7**) · `pnpm build` exit 0
· **`pnpm test:e2e` 25 / 25 in 1.9 min** with **no new browser case**: `character-assets.spec.ts` now demands **zero**
fallbacks on a healthy page — the tolerance CRWD-001 needed for its bundle-less record (**its F-2**) is closed rather than
inherited — and reads the live crowd's body set in the same `page.evaluate` as the character report, so a passing page cannot
have two different crowds. Unit growth was measured on both revisions with a static `it(` census: the counts move only in
`crowd.test.ts` **17 → 34**, `renderer-setup.test.ts` **55 → 58** and `tools/charpipe/src/cli.test.ts` **42 → 43**;
`character-budget.test.ts` (15), `manifest.test.ts` (24), `pack.test.ts` (68) and `charpipe/validate.test.ts` (20) were
widened in place. **Not run**: `pnpm assets:check` — the served-bytes check against the *built* bundle — the three new `.glb`
are fetched, byte- and binding-checked against the dev server instead; and the row's manual clause (six students walking three
lanes on a real screen) is not run and has no clip, so the overlay string is asserted by machine tests only.

**Deviations, declared not tidied — nine, in the packet file.** **DEV-1** `character-budget.ts`'s
`SHIPPED_CHARACTER_ASSETS` is a pinned count of the committed tree, so it moves 2 → 5 with it (and the equality test is what
keeps the two from drifting). **DEV-2** is the charpipe re-grade above. **DEV-3** is five gates' asset census *and* both
browser specs' shapes: the specs hard-coded CRWD-001's world — `fallbackCount === 1` on a healthy page, and a `CrowdProbe`
with no body field — so they were reshaped rather than added to. **DEV-4** the game-core barrel. **DEV-5** this file, the
`PACKETS.md` row and this entry. **DEV-6** two content registration files on the owned list that needed no edit. **DEV-7**
the character asset manifest 2 → 5. **DEV-8** three test files on nobody's path list moving with the code they cover.
**DEV-9** `docs/context/**` untouched while the delivered shape differs from its wording — filed as a wording fix for the
canon's owner rather than edited here.

**Findings worth carrying.** **F-1**: the seed has one home, so there is no pack-time answer and no second implementation to
drift — either write the designed validator copy or let the validator import the helper from `@rbr2/game-core`. **F-2** (as
**R1**): the dealt height reaches the snapshot and the entity request and no further; it is also the cheapest visible thing in
the wave, because three bodies already walk six lanes at 60 fps and one optional number on a shared type would make a tall kid
read next to a short one. **F-3**: D-761 and D-CHRP-1 now want opposite things and this row reconciled them with a warning
channel — Architecture and Content/Art should ratify or replace that. **F-4**: committed character bytes go roughly 2.5×
(97 368 B) with no byte rule for generic bodies, which is D-761's "three real bodies, not six" costing three times the bytes it
was priced at.

**What this changes for `main`.** `crowd.snapshot().members[]` gains six per-member fields — `lane`, `laneOffsetMetres`,
`lanePosition`, `bodyAssetId`, `heightScale`, `twinId` — plus `distinctBodyCount`, all fixed by release slot: **CRWD-003**
sizes a capsule from `heightScale` and **BARK-002** picks a member from the same snapshot, and neither needs new plumbing. The
overlay segment reads `crowd: 6 of 6 · 3 bodies`. A zone id is now a visual fact, not only a head count. `stance` is untouched
— all three new records carry CRWD-001's authored `[0.35, 0.6, 0.18]` capsule — which is exactly the seam CRWD-003 must keep
honest when it starts making size physical. Nothing in `packages/shared/**`, `docs/context/**` or the save file moved. Open for
the lead: **R1**'s scale channel, **F-1**'s pack-time check, **F-3**'s ruling on generic-body divergence, and whether lane
count should become an authored zone field.

## CRWD-003 — contact becomes geometry the solver never sees: a capsule per member, the student gets moved, the bump is counted once per approach (branch `task/CRWD-003-crowd-capsule-contact-and-bump-port`, cut from **`origin/main` at `2e9cddb`** — CRWD-002's merge, PR #69, the remote's tip when the branch was cut; this checkout's *local* `main` ref sits at `51dc050` and is not the base; code at **`c594d6a`**, the branch's only code commit, plus these records; committed and **pushed**, PR **not opened** — no `gh` CLI and no `GITHUB_TOKEN` on this box, so the compare link and the finished body are the hand-over, AGENTS §1)

**What shipped.** `packages/game-core/src/crowd/contact.ts` (322 lines, new) is the whole rule and nothing else. `crowdColliderShape(desc)` answers a `packages/shared` `ColliderShape` of kind `capsule` built from the record's `stance` × the member's `heightScale` — never `CharacterDesc.radius`, so AUTH-003's authority body cannot be sized off the wrong field. `crowdPairGap` is the signed clearance between two capsules, `crowdPairSeparation` the push that closes it along **world x/z only** (D-762: never Y, never a slope), and `crowdContactEpisodes` / `crowdContactBumps` hold the two stateful parts: an episode opens at contact and closes only past `CROWD_EPISODE_RELEASE_METRES` (0.05 m), so sitting at contact depth never re-fires `onBump`. `resolveCrowdContact` is the per-tick pass `crowd-system.ts` runs in D9's slot — after the walk, before the bookkeeping, in member-index order — with the return-to-lane step bounded by `CROWD_CONTACT_RECOVERY_METRES_PER_SECOND` (0.6 m/s), so a shoulder cannot teleport a kid six metres. The system gained three per-member fields (`contactOffsetMetres`, `contactDepthMetres`, `inContact`), `bumpCount` on the snapshot, the overlay's `· N bumps` suffix (omitted at zero), **required** `playerCollider` and optional `onBump`. `boot.ts` supplies the pose from the **physics capsule** — `getTransform`/`getVelocity` off `physics.world`, feet taken through the same `characterFeetY` that sized the body, because `handle.route` is the authored waypoint follower and is not Roger — and builds the player's collider term from `PLAYER_CHARACTER`, the pair that actually made Rapier's body. `apps/web/src/renderer-setup.ts` gained `crowdStanceFor()` beside `crowdBodiesFor`, because game-core stays content-blind and the record has to be read somewhere; `CROWD_STANCE_FALLBACK` (0.35 m / 0.5 m, labelled non-canon) covers a pack whose crowd records author nothing usable.

**What deliberately did not ship.** No `applyImpulse`, no `applyForce`, no `setLinvel`, no `wake`, no body and no collider added to the Rapier world — the grep of both sim files comes back empty, and an integration case asserts the world's body count stays at **one character** while a student is being shouldered. No ragdoll, no topple, no prop knock-over. `packages/game-core/src/player/movement.ts` untouched (D6's default: the resolved position does not feed the intent's next-tick velocity). `packages/shared/**` untouched.

**Gates, on this tree.** The new suite **33 passed** · the crowd package 2 files / **67** · the renderer seam 60 (`crowdStanceFor`'s two new cases) · unit project **90 files / 2,075 tests** · integration project **20 files / 138 tests** (`main` was 20 / 136; `test/crowd-boot-render.test.ts` went 4 → 6) · `eslint .` exit 0 · `tsc --noEmit` exit 0 for game-core, apps/web, `tsconfig.tests.json`, shared, content, testing. Not run and why: `content:validate` / `assets:validate` (no content record or manifest row moved), `pnpm build` (fronted by `assets:sync`, which starts a server on this box), `pnpm test:e2e` (no Chrome here) — and no clip of a student visibly sliding aside, which an agent cannot attach. The determinism claim was measured as well as asserted: a temporary boot witness drove the shipped pack for 300 fixed ticks twice, in separate processes, and printed byte-identical crowd ids and positions before it was removed.

**Deviations (each declared in `docs/packets/CRWD-003.md`).** **DEV-1** `test/crowd-boot-render.test.ts`, on CRWD-001's no-touch list: its fabricated stage's route starts at the origin, which is exactly where `createCharacter` puts Roger, so that stage is in contact from its first tick and `crowd: 1 of 1` had to learn the suffix — the expectation now derives the count from the system instead of typing it twice. **DEV-2** this paperwork. **DEV-3** `apps/web/src/renderer-setup.ts`, also on that list, 47 lines for `crowdStanceFor()`. **DEV-4** `crowd.test.ts`'s whole-line `crowd:` case widened. **DEV-5** the 15 `packages/shared/src/physics.ts` lines the packet expected to add are CRWD-002's `CharacterDesc.stance`, already on `main` — this row edits no shared file.

**Findings.** **F-1**: `playerCollider` is a required option whose *currency* nothing checks — boot builds it from `PLAYER_CHARACTER`, so a future change to Roger's capsule that forgets the field silently misjudges him. **F-2**: `CROWD_RADIUS_METRES` is now dead in production; D-748's note (2.68 m spacing against a ~0.70 m contact reach) says which number those older cases were really testing. **F-3**: all three shipped students author the *same* stance, and it happens to equal `CROWD_STANCE_FALLBACK`, so no shipped number yet proves a stance is read rather than defaulted — only the fabricated-stage cases prove the chain. **F-4**: the pose source is the physics body, not `route.snapshot()`; `characterFeetY` is what keeps the sim's "feet" and Rapier's from drifting. **F-5**: a pose moving faster than `recovery × dt` cannot separate inside one tick — the episode stays open and the push never stacks, which is safe, and nothing authored gets near it (Roger's fastest gait is 0.053 m per tick against 0.01 m per tick of recovery). **F-6**: smoke evidence is owed to a human — on `?debug=1`, walk Roger through `zone.hallway_north_1`'s students and watch the bump count climb once per approach, not once per tick.

**What this changes for `main`.** `crowd.snapshot()` gains `bumpCount` and per-member `inContact` / `contactDepthMetres` / `contactOffsetMetres`; the overlay's `crowd:` segment can end in `· N bumps`; `createCrowdSystem` now **requires** `playerCollider` and accepts `onBump`. **AUTH-003** (order 7) has its collider factory and needs only to pass an authority stance through the same call; **BARK-002** (order 8) is `onBump`'s first consumer and needs no new plumbing. A pack that authors stances can now change where Roger can walk without a single physics body appearing. Nothing in `packages/shared/**`, `docs/context/**` or the save file moved.

## AUTH-003 — the cone lands as a query on the machine; the monitor's body waits for its own slice (branch `task/AUTH-003-monitor-body-sight-cone`, cut from **`origin/main` at `b70e1f9`** — CRWD-003's merge, PR #70, the remote's tip and this checkout's `HEAD` at cut time; code at **`8a03ffb`**, plus these records; committed and **pushed**, PR **not opened** — no `gh` CLI and no `GITHUB_TOKEN` on this box, so the compare link and the finished body are the hand-over, AGENTS §1)

**What shipped (the cone half of order 7).** `packages/game-core/src/authorities/state-machine.ts` (+152) gained the facing and the cone: a `facingRadians: number | null` written by `setFacing(...)` (non-finite ignored, wrapped to `[-π, π]`) and by `walkTo(...)` through the step's own `atan2(dx, dz)` — PLY-004's convention, the one `PatrolRouteSnapshot.yawRadians` already carries — and `inSightCone(target, nowSeconds?)`, a public method answering `true` only when the target sits inside the heat-scaled radius **and** inside `fovDegrees / 2` of the facing. A machine with no facing sees nothing rather than guessing; an apex target keeps its last heading; the half-angle boundary is inclusive (the suite pins 35.0° in, 35.1° out at 8 m). `tuning.ts` (+53) holds the row's one new number — `fovDegrees` 70°, validator ceiling 360° with 360° *accepted* because it is the honest spelling of radius-only vision — read through a single exported port, `sightConeHalfAngleRadians`, so no second formula can open. `debug()` gained five cone fields so a future overlay item reads the machine's arithmetic instead of re-deriving degrees in the shell (D-748). **The load-bearing decision: the cone is a query, not a gate.** Nothing in the machine calls `inSightCone`; `inSight(...)` and the AUTH-002 suspicion path are untouched, which is what the order's "with the existing radius test unchanged underneath" buys, and it is why `PRNK-003` (order 9) will be the cone's first caller.

**Gates, on this tree (no `pnpm` on this box — binaries called directly).** Authorities suite `vitest run packages/game-core/src/authorities/`: **4 files / 105 tests passed** (`b70e1f9` was 83; **+22** — 17 cone cases, 5 tuning-table cases, the latter a declared DEV-1 since `fovDegrees` is gated in the tuning suite, not the cone suite). Full unit project `vitest run --project unit`: **90 files / 2,097 cases / 0 failures** — exactly `b70e1f9`'s 90 / 2,075 plus these 22, nothing else moved. `tsc --noEmit` exit 0 for `packages/game-core` and `tsconfig.tests.json`; `eslint packages/game-core/src/authorities/` exit 0. Not run and why: integration (this half adds no cross-system surface), content/assets (nothing moved), build (behind `assets:sync`'s server), e2e (no Chrome). The exit gate's front/behind/out-of-range/no-regression cases are run; **the monitor-bump clause is not** — it belongs to the body half.

**Not built — the body half, deliberately kept out of this diff.** The monitor's stance-sized capsule, the per-tick resolution against Roger and its own bump (`01_sequence.md:189-190, 204`) would have meant `route.ts`, `boot.ts` and a stance reader in one commit beside a suite that had just gone green; the packet file's *Not built* section leaves the design where CRWD-003 left the seam (`crowdColliderShape` + `crowdPairSeparation` + `crowdContactEpisodes`, `playerCollider`/`onBump` shape, nothing in the Rapier world).

**Findings.** **F-1** (flagged, not decided): **`boot.ts` has never instantiated `createAuthorityStateMachine`** — AUTH-002's escalation engine is game-core-and-tests only, so the cone has no runtime caller, `setFacing` has no live feed, and the overlay's `cone: 70°` item has no machine to read; this row refused to print a tuning constant as if it were a fact, and the `cone:` item should land with the boot wiring, reading `debug()`. Whether that instantiation is AUTH-002's unbooked debt or its own row is the lead's call. **F-2**: the facing maths already shipped with AUTH-001 (`PatrolRouteSnapshot.yawRadians`), so the body half and the overlay need no new angles. **F-3**: CR-5-3 is answered yes as C-1, but `PRNK-003`'s stop condition 2 is satisfied only when this branch is in `main`. **F-4**: 360° degenerates cleanly to `inSight`'s answer (node float-checked), so the widest legal field cannot leave a sliver of blindness.

**What this changes for `main`.** `AuthorityStateMachine` gains facing + `inSightCone` + five debug fields; `AuthorityTuning` gains `fovDegrees` (70°, one number, one port); `packages/game-core/src/index.ts` will re-export nothing new this half — the cone travels on the machine. No behaviour of the patrol or of perception changes: the cone is a method nobody calls yet. Nothing in `packages/shared/**`, `docs/context/**`, content, save or the event bus moved.


## BARK-002 — the crowd gets one throat for all three D-763 triggers; the debug key is the only one a production build never sees (branch `task/BARK-002-bark-director-triggers`, cut from **`origin/main` at `d001dff`** — AUTH-003's cone merge, PR #71, the remote's tip and this checkout's `HEAD` at cut time, so no reconciliation is owed; code at **`9bae5ca`**, the branch's only code commit, plus these records; committed and **pushed**, PR **not opened** — no `gh` CLI and no `GITHUB_TOKEN` on this box, so the compare link and the finished body are the hand-over, AGENTS §1)

**What shipped.** `packages/game-core/src/audio-dispatch/bark-director.ts` (312 lines, new) is one object holding D-763's whole trigger table: `BARK_TRIGGER_TABLE` (`bump → bark.student_apologize`, `prank_reaction → bark.student_panic`) and `BARK_REACTION_RADIUS_METRES = 4` — the exit gate's number, exported beside the table that names it rather than buried in a handler. The director's one bus subscription is its own: it takes a minimal `BarkDirectorBusPort` and listens to `prank.effect`, resolving the speaking student from a **members provider called at event time**, so "nearest inside 4 m" answers with the zone's actually-live snapshot (boundary inclusive — the suite pins 4.0 m in, 4.1 m out, and the nearer of two wins). CRWD-003's bump enters as a *constructed-in* port — `onCrowdBump(bump)` is the typed other end of `CrowdSystem.onBump(memberId, position, speed)` — and the third source is no the director's concern at all: `debugBark(barkId, authoredSpeaker)` answers whoever calls it, and only the composition root decides who may. The record supplies address and fallback throat; the event supplies the speaking member's id, with the cast at the port boundary being the exit gate's wording, not an oversight; a missing record is one report line and the authored play-as-named, and a throwing `playBark` is caught in place so one bad adapter call cannot take the listener down. `packages/content/json/barks/contact_reactions.json` is the pack's sixth bark — one wrapped document, `bark.student_apologize`, `speaker: char.generic_student` under the same allowlist claim BARK-001 filed for `prank_reactions.json`, `assetId` equal to the id (D-753). `boot.ts` is the wiring half: the director built with the live bus, `deps.contentBarks` and a provider over `crowd.snapshot().members`; the `crowd.onBump` listener CRWD-003 said order 8 would attach; `KeyB` behind `import.meta.env.DEV`, hosted on INP-001's `inputTarget` seam, ignoring autorepeat and chords; a quiet `barks:` overlay slot suppressed at zero; `GameHandle.barks` on the `music` pattern; dispose releasing bump listener and director **before** the adapter (UI-001's ordering rule).

**What deliberately did not ship.** No `crowd.bumped`, no shared event, no `packages/shared/**` edit — D-763 refuses the first and Architecture owns the last. No adoption of `audio.bark` — the channel still has no subscriber; the director calls `IAudio` directly the way BARK-001's dispatcher does. No ducking (AUD-002's beds already duck on the prank beats), no `tick()`, no positional panning (BARK-001's listener-stays-at-origin note still stands), no bark bytes (D-752's logged silence answers every call; the manifest did not move).

**Gates, on this tree.** The new suite **24 passed** · audio-dispatch + crowd + audio-director **4 files / 118** · `boot.test.ts` exit 0 with the bus-listener census **9 → 10** and three new cases: a bump driven through the *boot-wired* port plays `bark.student_apologize` through the fake adapter; `KeyB` calls `debugBark` and the listener is gone after dispose; with the bind erased the same `debugBark` still plays — the proof the director came up regardless, which is the row's inert-in-production clause at behaviour level · `pack.test.ts` **68** · `content:validate` exit 0 — **16 files / 528 records / 0 errors**, the 3 warnings the same pre-existing `vfx.steam_burst` / `vfx.stink_cloud` / `item.bottle_rocket` edges · `typecheck` exit 0 · `eslint .` exit 0 · full unit **91 files / 2,124 tests / 0 failed**, exactly `d001dff`'s 90 / 2,097 plus these +1 file / +27 cases. Not run and why: integration (the boot change is listener/lifecycle; the integration suite touches neither `onBump` nor barks — flagged, not decided), `pnpm build` (fronted by `assets:sync`'s server on this box, same house blocker as the CRWD-003/AUD-002 rows), `assets:validate` (no manifest row or byte moved), `docker:build` (nothing deploy-side), e2e (no Chrome here). No agent can attach a bark; the human's manual sitting is named in the packet.

**Deviations, declared not tidied — three, in the packet file.** **DEV-1** the row's owner column says "Content + Game core", but its own third trigger and CRWD-003's unwired port live in the composition root, so `boot.ts` / `boot.test.ts` are this row's — BARK-001's Modules line set the precedent. **DEV-2** `BootOptions.devBarkKey?: boolean`, one field nobody planned: `vi.stubEnv("DEV", …)` does not reach the env object `boot()` reads under vitest's SSR transform, and the production-inert clause has to be gateable in the suite that boots the real game; the option is the honest seam (`deps.devBarkKey ?? import.meta.env.DEV`), omitted outside tests. **DEV-3** this paperwork.


**Findings worth carrying.** **F-1**: the DEV-2 seam exists because `vi.stubEnv` mutates `process.env` / `import.meta.env` in a way vite's SSR transform baked elsewhere — what the suite can prove is *bind-off ⇒ key inert, director live*; what it cannot prove is vite's build-time erasure of the DEV branch, which only a real `pnpm build` can (this box cannot run it). The `barks:` slot and the bind are separate statements on purpose so the erasure can only ever remove the bind. **F-2**: whether any shipped prank's `prank.effect` position lands within 4 m of the hallway crowd is PRNK-003's geography — the panic clause is fully tested and may still be silent in play until row 9 puts an effect where the students walk. **F-3**: bump speakers are crowd entity ids, not `char.*` ids — the exit gate asks for "the member's id" and the director casts at the port boundary to honour it; if the audio adapter ever validates `speaker` against the character pack, this seam complains first. **F-4**: `crowd.bumped` stays refused — if a second consumer ever wants bumps, reopen D-763 rather than grow a second port-callback chain by accretion.

**What this changes for `main`.** `packages/game-core/src/index.ts` re-exports `createBarkDirector`, `BARK_TRIGGER_TABLE`, `BARK_REACTION_RADIUS_METRES` and the director's types; `boot.ts`'s bus-listener census moves **9 → 10** (the director's `prank.effect` is the tenth) and `GameHandle` gains `barks` (stats + dispose ownership) beside `music`; the `crowd.onBump` port CRWD-003 left hanging now has its first and only consumer; the content pack is **16 files / 528 records / 6 barks**, with `tools/content-validate`'s ledgers moved with it. Nothing in `packages/shared/**`, `docs/context/**`, `packages/audio/**` or the save file moved, and `audio.bark` remains a declared channel with no subscriber. Open for the lead: PRNK-003 is the director's first *live* geography, and whether the overlay's `barks:` slot should join the dev-panel item census with the cone item AUTH-003 deferred.


## PRNK-003 — the alarm becomes a lamp, a loop and a gate: red at 1 Hz for exactly ten seconds, the bell sustained behind a structural probe, and heat that moves only when a monitor is looking (branch `task/PRNK-003-fire-alarm-lamp-loop-gate`, cut from **`origin/main` at `e5091c5`** — BARK-002's merge, PR #72, the remote's tip and this checkout's `HEAD` at cut time, so no reconciliation is owed; this checkout's *local* `main` ref sits at `d001dff` and is not the base; code at **`c66e147`**, the branch's only code commit, plus these records; committed and **pushed**, PR **not opened** — no `gh` CLI and no `GITHUB_TOKEN` on this box, so the compare link and the finished body are the hand-over, AGENTS §1; the packet file is a completion record, written after the code exactly as [`PRNK-002.md`](./PRNK-002.md)'s header states of itself)

**What shipped — three seams, and the rule is a gate, not a re-implementation.** `packages/render-three/src/props/fire-alarm-lamp.ts` (new, 224) is **prop state, not a ledger effect** (D-764): the alarm's parts are found by the `userData.propRecordId` tag `prop-geometry.ts` stamps, their original materials remembered and handed back on the dark half-period, on stop and on `dispose()`, and the blink is 1 Hz at a 50 % duty measured against the adapter's own `cameraClockMs` — never wall time, so a game paused at `t = 6 s` is at `t = 6 s` when it resumes. Its one owned material is `0xff2a1a` on base *and* emissive, because the pack's two fire reds (`0xa3251f` housing, `0xe8503f` gong) are painted metal and a diffuse-only change under 06's lighting would make a lit lamp go *darker*. `packages/audio/src/audio-adapter.ts` (+101/−4) grows `AudioVoiceHandle` + `LoopingCuePlayer` + `isLoopingCuePlayer` and a `playLoopingCue` that shares `startVoice` with every one-shot — same unlock gate, same bus routing (the record's own `ambience` stays `ambience`), `source.loop = true`, and a loop that **never ducks the music beds** because an un-stopped ambience loop would hold the score down forever; `IAudio` and `PlayOptions` are untouched, so **CR-5-4 is not spent** and `packages/shared/**` shows no diff (`01_sequence.md:253-256` allows exactly this: a refused `loop` flag still ships lamp, timer and witnessed heat with a one-shot bell). `apps/web/src/prank-audio-wiring.ts` (+54/−9) closes **BARK-001's known gap 3**: it carries the record's `loop` flag on `CueRecord` and `PrankCuePlay` and, before playing anything, **offers** the cue to the host through the optional `PrankAudioWiringOptions.takeLoopingCue?` — a host that takes it gets no one-shot from this dispatcher, and a host that declines or throws keeps today's behaviour plus one report line naming the gap. New `apps/web/src/fire-alarm-wiring.ts` (595) holds the composition: the bell, held through `@rbr2/audio`'s `LoopingCuePlayer` when `prank-audio` offers it `FIRE_ALARM_BELL_CUE_ID`, and `createWitnessedHeatPort` — a `HeatSink` wrapped around the executor's own, so `game-core`'s `addHeat` is untouched and the **gate sits in front of** it — with the ring pumped from the shell's frame loop, `fireAlarm.update(cutscene.simulationPaused ? 0 : info.frameMs)`; **no `setTimeout`**, and **no new `FixedLoopSystem`** (`loop.systemCount()` stays 8; only the bus census moved, **10 → 11**). `apps/web/src/boot.ts` (+109/−1) wires it and brings the alarm's `prank.effect` listener and bell voice down beside `unsubscribePrankAudio()` and ahead of `audio.dispose()` — UI-001's rule, listeners before the adapter they call — which is also where the lamp goes dark.

**Gates measured on the final tree.** `PATH` on this box needs `~/.local/share/pnpm/bin` and fnm's `v24.22.1` bin directory added explicitly: the first battery reported **`exit 127`** for every workspace script, which is the missing toolchain `CRWD-003`'s and `AUTH-003`'s entries already record and not a code failure; the battery was re-run with `pnpm` 12.29.0 and every figure below is from that re-run. **unit 93 files / 2,181 tests / 0 failed** — row 8's 91 / 2,124 plus `apps/web/src/fire-alarm-wiring.test.ts` **37** and `packages/render-three/src/props/fire-alarm-lamp.test.ts` **10** as the two new files, `audio-adapter.test.ts` **+6** (32 → 38) and `prank-audio-wiring.test.ts` **+4** (19 → 23), with `boot.test.ts` holding at **96** cases and only its bus-census value moving; the arithmetic is exact (`2,124 + 37 + 10 + 6 + 4 = 2,181`). **integration 21 files / 142 tests** — one new file, `test/fire-alarm-blink.test.ts` (**4** cases), and net **0** new cases elsewhere: `test/prank-executor-boot.test.ts` keeps its **11** while DEV-2 moves assertions inside existing cases. This branch's inherited baseline is **138 / 20**, so the +2 above row 5's 136 is not this packet's and nobody has re-measured `main` since. `pnpm lint` (`eslint .`) **exit 0 with an empty log** · `pnpm typecheck` **exit 0** · root `tsc --noEmit` **exit 0** · `pnpm content:validate` **16 files / 528 records / 0 errors** with the same three pre-existing warnings `AUD-002`'s and `CRWD-002`'s entries record and **no content file touched** · `pnpm assets:validate` **1 manifest / 5 entries / 0 errors / 0 warnings**, byte-identical. Not run and why: **`pnpm test:e2e`** (no `chrome` on this box; CI owns it, and no claim is made for it — 08:178, 08:277) and `pnpm build`/`docker:build` (nothing deploy-side, and the same house blocker the CRWD-003/AUD-002/BARK-002 entries record). The exit gate's five clauses are each answered by named cases in the packet file's *The exit gate, clause by clause* section: `t = 0+` lit and `t = 10.0 s` dark, handle `stop()` at three lifetimes (including a `stop()` that lands **before the buffer resolves**, which cancels the voice on arrival so a late bell cannot leave a loop nobody holds a stop for), cone-hit `+2` against cone-miss `+0` at the same alarm and the same heat, exactly one `heat.changed` counted on the bus in both branches, and the 30 s cooldown refusing a second pull against the same real `heat.ts`.

**Deviation-driven test change — read this before re-adding PRNK-002's assertion.** `test/prank-executor-boot.test.ts` (+14/−3) asserted `expect(rig.handle.heat.level).toBeGreaterThan(heatBefore)` for the shipped alarm while the executor held `heat` bare. PRNK-003 moved the rule, and that rig's zone authors **no `patrol` block**, so D-765's answer to that pull is `+0`: the case now asserts `toBe(heatBefore)` on `level` **and** `value` plus `rig.segment("alarm:")` containing `+0 unseen`. This is the rule moving, not the wiring breaking — the `+2` half is asserted through the same boot composition with a monitor that *is* looking, in `test/fire-alarm-blink.test.ts`. The cooldown half still passes because the gate forwards an unwitnessed charge as `addHeat(0, …)`, which passes the cooldown check and arms the 30 s.

**Deviations, declared not tidied — four, in the packet file.** **DEV-1** `packages/render-three/src/render-three.ts` (+39/0) and that package's `index.ts` (+12/−1): the row names `props/**`, but a lamp with no clock has to be built, pumped and disposed by the adapter, and `IRenderer` is Architecture-owned with **no CR filed for a lamp**, so `boot()` reaches `setFireAlarmLamp` through a structural probe the way `audio-mix-hud.ts` probes the adapter's mix API, and a renderer without the seam says so once on the boot log rather than making a debug toggle look broken. **DEV-2** `test/prank-executor-boot.test.ts`, above. **DEV-3** `packages/audio/src/index.ts` (+8/−2): the seam must leave the barrel or `apps/web` cannot see it. **DEV-4** the two module suites (`audio-adapter.test.ts` +117/−1, the new `fire-alarm-lamp.test.ts`). Owned and deliberately untouched: `vfx-ledger.ts` (the row's other half of the "or"; D-764 says prop state, and PRNK-002's `vfx.steam_burst` stays the alarm's only ledger entry), `packages/shared/**`, `packages/game-core/**`, and every content file.

**Findings worth carrying.** **F-1** (flagged, not decided): **the cone is written twice.** `AUTH-003`'s `inSightCone` is the arithmetic this packet needed, and its commit `8a03ffb` is **not in `main`** — row 7 is cone-half IN REVIEW, body-half OPEN — so importing it would have stacked the alarm onto a row still taking its own PR. `monitorConeFor` and `monitorSeesFireAlarm` therefore carry a private replica of the same radius/half-angle maths (order 7's *tuning* — `sightRadiusFor`, `AuthorityTuning.fovDegrees` — is what it reads from `main`), and `fire-alarm-wiring.test.ts` re-asserts AUTH-003's 35.0°-in / 35.1°-out and `fovDegrees: 360` boundaries against it. When `8a03ffb` merges, the replica should go and this packet's cone cases should shrink to the witness's own guards; whether that is a follow-up packet or rides the merge is the lead's call, and nothing is booked for it. **F-2**: **CR-5-4 remains open and unspent** — the adapter seam plus the optional `takeLoopingCue?` host hook reach the behaviour, so a grant is a rename (`playLoopingCue` stays, `LoopingCuePlayer`/`AudioVoiceHandle`/`isLoopingCuePlayer` go) and a refusal unwinds nothing; the report line `prank-audio: cue.fire_bell_loop is authored to loop and nothing sustained it — played once` is that open question made legible, and it stops being reachable only if Architecture grants the field. **F-3**: "witnessed by any patrol unit" (`docs/12_aliveness_contract.md:305`) is read here as **`PatrolRouteSystem`'s route units**, so a `dev.authority_1` parked beside the alarm witnesses nothing and the tests **move the route monitor** instead of adding a fixture; if ALIVE-12 means any authority instance, D-765 needs a word from the doc owner. An `inactive` unit and a unit with no facing both answer *not looking*, asserted. **F-4**: `cue-index.ts:58` still parses the authored `loop: true` and `AudioAdapter.play` still ignores it, because `IAudio.playCue` cannot sustain a voice — the flag is honoured by *this packet's subscriber*, not by `playCue`, so the field stays decorative until CR-5-4 lands. **F-5**: this packet changed no effect **position**, so BARK-002's F-2 (does a shipped prank's `prank.effect` land within the 4 m reaction radius of the hallway crowd?) is untouched by row 9 — the alarm's lamp and bell are driven off the `takeLoopingCue` offer claiming `FIRE_ALARM_BELL_CUE_ID`, not off the event position, and the panic clause's geography still waits for a human sitting. **F-6**: `PACKETS.md:350-356`'s prose (ten booked, "two have branches", files written "immediately before pickup" with `PLY-006` named as the exception) is stale in three ways now; row 10 `CLEAN-001` exists to sweep exactly this (08:223, D-767), so this entry flags rather than repairs.

**What this changes for `main`.** `@rbr2/audio`'s barrel re-exports three new names (`isLoopingCuePlayer`, `LoopingCuePlayer`, `AudioVoiceHandle`); `@rbr2/render-three` gains `props/fire-alarm-lamp.ts` and its constants plus `ThreeRenderer.setFireAlarmLamp(active)` and `fireAlarmLampStatus`, pumped inside the existing `update(frame)` and disposed before the zone subtrees that hold the borrowed meshes; `apps/web`'s bus-listener census moves **10 → 11** (the fire-alarm wiring's `prank.effect` subscription) and the debug overlay gains a quiet `alarm:` slot — `alarm: +2 seen · monitor r12.0m · ringing`, suppressed until an alarm has actually been pulled — which is Q1's provisional default made visible; `PrankAudioWiringOptions` grows an optional `takeLoopingCue?`. Nothing in `packages/shared/**`, `packages/game-core/**`, `packages/content/**`, `docs/context/**` or the save file moved, no new dependency, no new `FixedLoopSystem`, and `vfx` stats still move only for PRNK-002's marker. Open for the lead: F-1's cone debt and its sequencing against `8a03ffb`, F-3's witness scope, and the manual sitting no agent can attach (blink readability at `camera_exposure_ev: 0.3` with bloom, the loop point, whether ten seconds of noise and light is worth `+2` once a monitor is watching).

## CLEAN-001 — the debt with a diff: a dead bridge, twenty stale status cells, and a phantom gate struck in its own file (branch `task/CLEAN-001-delete-the-orphaned-score-bridge-and-stale-packets-rows`, cut from **`origin/main` at `3b47d4c`** — PRNK-003's merge, PR #73, the remote's tip and this checkout's `HEAD` at cut time; this checkout's *local* `main` ref sits at `d001dff` (`AUTH-003`'s merge, PR #71 — six commits behind the remote's tip, nothing ahead of it) and is not the base; code at **`3b40037`**, the branch's only code commit, plus these records; committed and **pushed**, PR **not opened** — no `gh` CLI and no `GITHUB_TOKEN` on this box, so the compare link and the finished body are the hand-over, AGENTS §1; the packet file [`CLEAN-001.md`](./CLEAN-001.md) is a completion record, written after the code)

**What shipped — a deletion, and the tracker is the other half of the diff.** `apps/web/src/prank-wiring.ts` −36 (the `PrankScoreBridge` interface, the `createPrankScoreBridge` factory, and the `EventBus` / `GameEventBus` imports that existed only for it) and `prank-wiring.test.ts` −79 (its four tests): the wiring `SCI-001` superseded with the scored chain and nobody struck. Measured, not copied — the module **361 → 325 lines and 10 → 8 top-level exports**, its test file **551 → 472 lines and 28 → 24 tests**. `PACKETS.md` took **+86/−151**: **twenty status cells** whose "the PR is **not opened**" had been overtaken by merges — seventeen across Waves 4–5 (`SCI-001`…`BARK-002` = #55–#72) and three in Wave 3 (`PLY-005` #49 `2f24843`, `RNDR-006` #50 `4eb9bfb`, `CUT-002` #51 `1ef0e30`, every one a number the row *above* it already quotes as its own base) — each now carrying the PR number, merge sha and date read off `git log --merges --first-parent origin/main`, with the two stale wave headings and the Wave 4 sentence "rows 3, 4, 5 and 6 are implemented, pushed and awaiting their PRs" corrected in the same pass. The `## Current packet` block was **retired** (hunk **+26/−106** including the replacement ledger: it still opened with `PLY-003`, PR #44 of 2026-12-21 and **twenty-nine first-parent merges** behind `main`, and its five Wave 3 paragraphs (`PLY-003` #44, `RNDR-004` #43, `INP-001`, `PLY-002`, `PLY-004`) are left to git at `3b47d4c` and to their own packet files rather than relocated), and in its place is the rule this post-mortem produced: the rotting cell is the **status** cell, the diff shape is a branch fact that ages honestly, and **the merge rewrites the status cell — never the branch that wrote it**.

**Gates, re-run on the final tree (`3b40037` plus the docs commit on top).** `PATH` on this box needs `~/.local/share/pnpm/bin` and fnm's `v24.22.1` bin directory added explicitly — the first battery reported **`exit 127`** for every workspace script, which is the missing-toolchain blocker `CRWD-003`'s and `AUTH-003`'s entries already record, not a code failure; every figure below is from the re-run under `pnpm` 12.29.0. `pnpm lint` (`eslint .`) **exit 0, no diagnostics** · `pnpm typecheck` **exit 0** across every workspace plus root `tsc --noEmit -p tsconfig.tests.json` · `pnpm test` (project `unit`, `vitest.config.ts`) **exit 0 — 93 files / 2,177 tests, 0 failed** · `pnpm test:integration` **exit 0 — 21 files / 142 tests, 0 failed**, DEV-3's `boot.ts` audit probe (`test/prank-executor-boot.test.ts`) passing inside it at its 11 cases after the attribution fix · `pnpm content:validate` **exit 0 — 16 files / 528 records / 0 errors / 3 warnings** (the inherited `vfx.steam_burst` / `vfx.stink_cloud` / `item.bottle_rocket` ledger `PRNK-003`'s entry records; no content file is in this diff) · `pnpm assets:validate` **exit 0 — 1 manifest / 5 entries / 0 errors / 0 warnings** · `pnpm build` **exit 0**, producing `apps/web/dist/assets/index-GbTeEWDP.js` at SHA-256 `e521e6510ea5de9eddc693ed5973a683bd4da0081ca4328c12bc96855e5e5d0e` — the same filename and hash `SCI-001`'s and `PRNK-003`'s rows record, which is the A/B the packet's verification table relies on. Not run and why: **`pnpm test:e2e`** (no browser runner on this box; CI owns it, and no claim is made for it — 08:178, 08:277) and **`pnpm docker:build`** (no docker CLI here). An earlier draft of this entry and of `CLEAN-001.md`'s Definition of done claimed **unit 229 files / 2,225 tests**, **integration 111 files / 564 tests** and an `assets:check-char` gate; re-measured here they are **93 / 2,177** and **21 / 142**, and `assets:check-char` is not a script this repo has (`assets:check` is, and was not run) — the same copied-not-measured failure this row exists to fix, caught in its own paperwork and corrected rather than repeated. (The `PACKETS.md` row carried the correct figures throughout.) The row's own arithmetic checks: base `PRNK-003`'s **93 / 2,181** minus the four deleted bridge cases is exactly **2,177** at unchanged file count, and integration never moved at **21 / 142**.

**Inertness proven by artifact identity rather than argument.** Two clean builds, `origin/main` (`3b47d4c`) and this branch, with `dist/` deleted between them so nothing carried over: the asset tree is **byte-identical** — same file set, 55 identical content-hashes, same `index-GbTeEWDP.js`, SHA-256 `e521e6510ea5de9eddc693ed5973a683bd4da0081ca4328c12bc96855e5e5d0e` on both. The deleted symbol never reached a bundle: rollup had already dropped it. Worth recording how this was nearly wrong — the **first** A/B measured `dist/assets` *after* the second build had overwritten it and reported 57 identical files, an empty comparison dressed as evidence; the figures above are from the rerun that deleted `dist/` and hashed each tree separately.

**Deviations, declared not tidied — three, in the packet file.** **DEV-1** `apps/web/src/boot.ts` (+3/−3): its `SCI-001` comment described the bridge as still-live wiring next to the code that replaced it. **DEV-2** `test/prank-executor-boot.test.ts` (+2/−2): a test comment outside the row's owned paths asserted the bridge had survived; amended into the code commit because the sentence was only ever true of the tree before it. **DEV-3** `tools/dev-fixtures/src/index.ts` (+15/−10), outside the owned path: the phantom-gate strike plus the one sentence needed to keep the paragraph coherent, with **the real enforcement named** rather than the promise quietly deleted — `eslint.config.js:87-100`'s `no-restricted-imports` on `apps/web/src/**`, whose `ADMITTED_ROOT_EXPORTS` allow-list does not name `@rbr2/dev-fixtures`, and the pnpm dependency graph, which is why `pnpm build` is the boundary's real test. A struck promise with nothing in its place is how the phantom got written.

**Findings worth carrying.** **F-1** (flagged, not decided): the `## Current packet` block could only be retired, not refreshed — the sequence's remedy ("name the newest merge") *is* the drift mechanism, since `main` moved twelve merges past #61 in five days; the Wave 6 cleanup row should drop that option. **F-2**: **row status is written by the merge, not by the branch** — seven stale rows became seventeen, then twenty, because an agent writes what is true at authoring time, a human merges elsewhere and no gate obliges a return visit; making that a numbered step in `08_AGENT_WORKFLOW.md` §7 is a `docs/context/**` edit, so it is **a request to the doc owner** (08:54), not an edit made here. **F-3**: `docs/packets/README.md` still indexes only Waves 1–2 — 24 packets against **58 packet files** in the directory — so everything from Wave 3 on, including this entry's packet, is invisible to anyone who enters through the index; a `CLEAN-002` should rebuild it *from `PACKETS.md`* rather than from memory. **F-4**: a `dist/` grep for dev fixtures is the missing belt-and-braces check, but wiring it needs a step in `.github/workflows/ci.yml`, which is in no wave's owned paths → **cross-workstream request**, not a workaround (D-813). **F-5**: artifact-invisibility is the cheapest possible proof for a dead-code removal and worth adopting as the standard gate for the Wave 6 cleanup row.

**What this changes for `main`.** Nothing observable, which was the point: `@rbr2/web` loses two names no importer ever had, `PACKETS.md` stops describing a packet that is not in flight, and `tools/dev-fixtures`' header stops promising a CI gate that never existed. Wave 5 row 10 therefore stops at **"IMPLEMENTED — committed and pushed, PR not opened"** — the wording `CRWD-003` used in the same circumstance — because this branch wrote the cell and no merge has; whoever merges rewrites it from `git log`, per the rule written above.



## WRLD-006 — the boot zone is resolved instead of indexed: saved zone, manifest, the owner of `fresh_session`, pack order — in that order, and one line naming which one decided (branch `task/WRLD-006-boot-zone-from-manifest`, cut from **`main` at `f755f0b`** — the WS6 plan merge, PR #75, which is also `origin/main`'s tip at cut time, so no reconciliation is owed; code at **`cacdcb5`**, the branch's only code commit — 9 files, +1,084/−12 — plus these records; committed and **pushed**, PR **not opened** — no `gh` CLI and no `GITHUB_TOKEN` on this box, so the compare link and the finished body are the hand-over, AGENTS §1; the packet file [`WRLD-006.md`](./WRLD-006.md) is a completion record written after the code, which is its own **DEV-1**)

**What shipped.** `apps/web/src/boot-zone.ts` (277 lines, new): `resolveBootZone(input)` walking **D-769**'s four rungs in order — `progress.currentZoneId` from the save, `manifest.bootZoneId`, the zone whose records carry a `fresh_session` spawn, then the first zone in pack order the render seam can actually build — returning `{ zoneId, source, reasons }` from literal records with no I/O, never throwing, and naming every rejection rather than swallowing it (`save: the save names zone.vanished, which this pack does not ship`; `pack: no zone in pack order has renderable content`). `apps/web/src/boot.ts` (+17/−1) keeps exactly one `bootActiveZones` call site and pushes one `boot-zone:` note onto the boot report beside `camera-framing:` — a note and not a `BootStage`, because that union is closed and Architecture-owned, and `boot.ts:691`, `:799`, `:800` are the cited precedent in the code itself. Zone membership is now checked in the resolver instead of deferred, because `bootActiveZones` answers an unknown id by quietly weighting pack zone `[0]` — precisely the shape the row's falsifier forbids. Measured result: a fresh boot comes up in `zone.north_entrance`, and the north hallway is reachable only by a save that names it.

**Gates, as observed on the committed tree (2026-12-28).** `pnpm lint` exit 0 · `pnpm typecheck` exit 0 — deliberately re-run after the temporary evidence files were deleted, so the figures belong to the tree that is committed and not to a tree that carried scratch files · **unit 94 files / 2,209 tests** · **integration 22 files / 148 tests** · `pnpm build` exit 0 · `pnpm test:e2e` **25 passed**, twice in a row (1.9 m, then 2.0 m, exit 0 both times). The first full e2e run on this tree was **24 passed / 1 failed**, and the failure was **F-5** in a case this packet does not own, not the resolver — see **DEV-4**. The evidence lines are in the packet's Design section verbatim: the fresh boot naming `zone.north_entrance (fresh_session spawn) (manifest: not reachable)`, a save naming the hallway winning with `(save)`, a save naming `zone.vanished` falling through **with the rejection named on the line**, and an empty pack printing `none (fallback: pack order)`. A real `vite` dev server on :5173 (throwaway spec, deleted after the capture) carries exactly one such line per boot — with one caveat on the row's exit-gate wording, flagged as **F-3**: `boot()` does not `console.log` its report, so "observed in `pnpm dev`'s console" is only reachable as "on the dev page's boot report", which is where the panel and `__rbr2__.report.messages` read it from.

**The manifest rung is unfed, and says so.** `packages/content/src/index.ts` exports zones, props, characters, pranks, barks and cues plus `CONTENT_MANIFEST_FILE` — a **file name**, not the manifest record — so nothing in `@rbr2/content` can hand the shell a `bootZoneId`. Importing `json/manifest.json` from `apps/web` would have made the shell a second, validator-shaped reader of a pack file (03 **D-274**, **D-755** territory), which is the wrong fix in a packet whose owner is the shell. So the rung ships correct and unreachable: the line prints `(manifest: not reachable)`, `manifest` stays a covered enum member, `test/boot-zone-resolution.test.ts` asserts the missing export so the day `@rbr2/content` grows an accessor the assertion fails and tells the next packet to retire the footnote, and **CR-6-1** (`../ws6/02_change_requests.md`) is what feeds it. TRUE-1 does not wait on that: `manifest.json`'s `bootZoneId` and `north_entrance.json`'s `fresh_session` spawn already name the same zone, so the wave's first truth holds on the third rung.

**Deviations, declared not tidied — five, in [`WRLD-006.md`](./WRLD-006.md).** **DEV-1** the packet file is a completion record written after the code, following `PRNK-002` and `CLEAN-001`, which describe themselves the same way. **DEV-2** `test/boot-zone-resolution.test.ts` (219 lines, new) sits outside the row's owned paths because the exit gate demands a case that boots the **real** pack and asserts both halves — the resolved id *and* that `bootActiveZones` received it — and the three integration files that boot the real pack each own one seam's question (that file's header names them: `character-binding-boot.test.ts`'s seams, `crowd-boot-render.test.ts`, `patrol-boot-render.test.ts`); adding a fourth question to one of those would have buried it. **DEV-3** three of those files moved (+63/−3, +62/−2, +71/−4): each wrote a spawn into `hallway_main.json` specifically so patrol, crowd and character bindings would land in the zone boot picked, and once boot picked the doors instead, a patrol that never spawns, a crowd of zero and one unreachable entity tree followed — the fixes are of the kind those files already use, pinning the scenario's zone with `save.updateProgress({ currentZoneId })` before boot, as `test/character-load-matrix.test.ts:206` and `test/boot-sim-content.test.ts:312` already do. The alternative — moving content into the arrival zone from a shell packet — would have had Architecture editing `packages/content/json/**`, which is Content's. **DEV-4** `e2e/character-assets.spec.ts` +12/−2: its census assertion parsed the shell's `chars:` segment with a plural-only pattern, while `boot.ts:1925-1933`'s `counted()` prints `1 fallback` without the `s` and drops `+N more` at or below one; both forms are accepted now, with the singular form asserted not to carry ` more`. It rides in the code commit because the tree before this packet could only reach that branch by accident. **DEV-5** a first revision imported `StorageLike` from `@rbr2/shared`, which does not export it (game-core owns it, `packages/game-core/src/systems/save.ts`) and answered with 129 `typecheck` errors; corrected before commit, recorded because the wrong import reads as a behaviour problem until someone counts the errors.

**Findings worth carrying.** **F-1**: the boot zone was load-bearing in three test files beyond the ones the row named, and they fail *downstream* — an empty zone yields a patrol that never spawns or a crowd of zero, not a red zone assertion — so 6A.2 and 6A.3 should expect the same shape, and reading the `boot-zone:` line is the fast way through it. **F-2** — `test/character-binding-boot.test.ts` was passing vacuously: with boot in the corridor no bound character was in scope, so its fetch-interception route never fired for a real asset and the case asserted over an empty set; it now boots the zone that actually carries bound characters, names them, and fails if the route is never asked for an asset. **F-3** — CR-6-1's hole is measured rather than assumed: the manifest-named exports of `@rbr2/content` are exactly one name, `CONTENT_MANIFEST_FILE`, and that export is a string (the file's name). **F-4** — the browser gate *does* run on this box (`/opt/google/chrome/chrome` resolves under `RBR2_E2E_CHANNEL=chrome`), while several recent entries in this file state there is no Chrome here and hand the gate to CI; those entries are not this packet's path, so they are flagged rather than corrected here. **F-5**: the e2e failure was a latent parse bug rather than a behaviour regression, and a grep of `e2e/**` for the same `· N <noun> (` shape found only this one site; asserting on overlay copy by regex means reusing the builder's singular/plural rule at `boot.ts:1925-1933`, and the flake profile — passes alone, fails inside a full run — is what gave it away. **F-6**: this row's exit gate should read "the line present in `__rbr2__.report.messages` on a `pnpm dev` page", because `boot()` prints only to the boot report; as written it invites someone to add a `console.log` to satisfy a gate the report already meets. **F-7** (flagged): the debug overlay's `zone:` field (`packages/game-core/src/core/debug-overlay.ts:155`, fed by `input.zone`) still reads `none` on the fresh boot quoted above — game-core's loop state does not learn the boot zone from this packet, and a shell packet is not the place to decide whether it should.

**What this changes for `main`.** A first run boots at the north doors instead of the hallway, which is what **D-769** and **D-301** already said it should; the hallway stays reachable for any save that names it; and the first frame's provenance is printed rather than assumed. Row 2, `PLY-008`, consumes this resolver's output and should branch from this branch unless this row merges first. Row 1's status cell in `PACKETS.md` is written by this branch, not by a merge — so per `CLEAN-001`'s **F-2**, whoever merges rewrites it from `git log`.

## CONTENT-003 — booking only: the entrance the boot zone now shows is a sealed room, and the pack has no word for a tree (branch `plan/CONTENT-003-entrance-exterior-booking`)

**What this branch ships is a packet spec, a change request and a tracker row. No code, no content edit, and no gate was run, because there is nothing to run against.** `WRLD-006` merged (PR #76, `d301bfb`) and for the first time a fresh session opened at the north doors. What those doors turn out to open onto is a room: `packages/content/json/props/north_entrance.json` is 15 records — five perimeter walls closing all four sides of a 28 m × 34 m zone tagged `exterior`, four floor slabs, two notice boards, two PA speakers, one bus stop at `z −18`, and one front door standing free on the floor at `z −8`. The north wall at `z −24` closes the facade, so the bus stop sits six metres *inside* the building's own face and 03:33's rule — "The north entrance must feel like a lived-in school morning arrival, not an empty lobby" — is false on `main`, purely because of authored data. The complaint that reads as "no trees, bookcases instead of sidewalks" has a one-line cause: a grep of `packages/content/json/**` for `tree / grass / lawn / sidewalk / shrub / hedge / planter / bench` returns exactly one hit, a hallway prop's `displayName`. The pack contains no planting at all, and `packages/content/schemas/prop.schema.json`'s fifteen-value `kind` enum has no category to author it with.

**Two halves, and only one is free.** [`CONTENT-003.md`](./CONTENT-003.md) splits the work. **Part A** — facade with the doors in it, forecourt, bus loop outside the doors, notice boards on the facade, `bounds.min.z −24 → −34` for a real bus bay, and a new lot-edge rail — needs no schema, no canon and no renderer change: it is 05:58's own card, and it is the half that answers the complaint. **Part B** — six planting records, three new `kind` values, their palette and dressing — is deferred past v0.1 by **D-508** (05:14) and permitted by 05:364 only "unless assigned", so it is booked *behind the human's word* rather than taken. It is filed as **`CR-6-3`**, the wave's third request and the first filed after the wave began executing, because that enum's description cites 05:160's "Canon prop categories" and a schema that quietly grows past canon is the wrong place for content vocabulary to be invented.

**Two things the booking found that a naive diff would have broken, and neither is in the packet's owned paths.** The sealed north wall is **load-bearing for a browser gate**: `e2e/visual-smoke.spec.ts:1090-1160` reads `NORTH_WALL_ID = prop.wall.north_entrance_perimeter_north` out of the pack and asserts both that the spawn is south of that face and that a 5.5 m north walk stops at the face plus the capsule radius — with `WALK_START_Z = −18`, which is where the bus shelter stands. Opening the facade therefore has to move the blocker (the lot-edge rail), not delete the measurement. And prop arithmetic is pinned in four places that adding records moves: `packages/render-three/src/budgets.test.ts:157,208` (`propParts === 178`), `test/boot-content.test.ts:422-423,457` (`totals.parts === 178`, `totals.geometries === 116`), the kind→tag table at `props/prop-visuals.test.ts:106`, and the closed kind union at `props/kind-palette.ts:38-44`. All of them are named in the packet before any code, on `ENVD-001`'s declared-deviation precedent.

**Wave shape, stated so the row cannot be misread.** `CONTENT-003` is row 7 *added to* Wave 6's tracker table, not a resequence of it: the six booked packets keep their order and their TRUE-steps. `docs/ws6/01_sequence.md:146` already refuses trees for `RNDR-008` ("no facade, sky texture, stars, weather, trees, time of day, parallax, and no diorama"), so the wave's own exterior packet was never going to produce green things — and `CONTENT-003`'s forecourt slab now knowingly overlaps `RNDR-008`'s ground plate, with the packet's Notes 3 assigning that reconciliation to whichever of the two merges second. `docs/ws6/02_change_requests.md` gained the `CR-6-3` section and its renumbering; `docs/ws6/README.md`'s reading-order line and `PACKETS.md`'s Wave 6 CR parenthetical were corrected so neither keeps claiming the wave files two requests.

## PLY-008 — the zone WRLD-006 resolves is the place Roger now stands: authored `x`/`z`/`yaw`, authored `y` demoted to a datum, capsule centre derived from the floor under the spawn (branch `task/PLY-008-spawn-placement`)

**What shipped, and the one number that carries the packet.** [`PLY-008.md`](./PLY-008.md) and
`apps/web/src/boot-spawn.ts` (new — pure, no I/O, importing nothing but the shared types and
`@rbr2/physics-rapier`'s `PLAYER_CAPSULE`), plus about forty lines in `boot.ts`: the zone WRLD-006 resolves
is read for its `fresh_session` spawn, and one `setKinematicTarget(PLAYER_ENTITY_ID, transform)` lands
between `createCharacter` and `loop.start()` — after the collider exists, before the fixed loop's first tick,
so nothing integrates from the origin and nothing re-places him per frame. The authored record is
`north_doors` at `position [0, 0, −6]` with `yawRadians` absent, and **the `y` is not a physics input**: the
capsule centre is `floorTop + PLAYER_CAPSULE.halfHeight + PLAYER_CAPSULE.radius`, the two capsule numbers
read from the adapter that builds the collider rather than restated here, so the arithmetic cannot drift from
the thing `createCharacter` makes. `prop.floor.north_entrance_slab_south` carries the top under that point
(`bounds.max.y` 0.2 — the spawn record authors `y: 0`, which is a datum and not a position, exactly as
D-734/D-735 say a record's `y` is); the centre lands at **1.15**. Observed on a booted page, printed by the
page and asserted by `e2e/smoke.spec.ts`:

```
boot-zone: zone.north_entrance (fresh_session spawn) — north entrance, source: fresh_session owner
spawn: zone.north_entrance north_doors — (0, 1.15, -6) yaw 0 (the zone's fresh_session spawn, floor prop.floor.north_entrance_slab_south top 0.2)
```

**Two fallbacks, each named on the line and each asserted.** A zone with no `fresh_session` spawn point
takes its first usable authored spawn and says so (`the zone's first authored spawn (no fresh_session
spawn)`); a zone with no spawn point at all takes a standable default and keeps D-770's printed words
(`spawn: none in <id> … at identity`) beside a reason that says what was actually used. A spawn with no
floor record anywhere in its own zone gets the `y` datum 0 plus a printed reason. Floors are matched by
`zoneId` **and** XZ containment, and the unit suite carries the case "a higher floor authored in another zone
is not a candidate" so the rule reads as chosen rather than as an accident of a filter.

**The default had to be adjudicated because the two sentences that govern it disagree.**
`docs/ws6/00_decisions.md:170-172` (D-770) says a boot zone that authors no spawn point gets "the pose is
the identity"; `docs/ws6/01_sequence.md:84` says a missing spawn "never leaves Roger at the origin".
Literally identical translations put a 1.9 m capsule's centre at `y 0` — 0.95 m inside the ground slab, which
is not a standing pose, it is a buried one. A lead adjudicated in-session: **keep a standable default** —
plan `(0, 0)`, the zone's floor datum, identity yaw, centre `halfHeight + radius` — and keep D-770's printed
footing so the sentence this packet was told to print stays true. Filed as a context change request against
D-770; `docs/context/**` is not edited by a packet.

**Gates, as observed (2026-12-29).** `lint` · `--filter ./apps/web typecheck` · `typecheck:root` · `typecheck`
(whole repo) · `build` all exit 0; `content:validate` (*528 records, 0 errors, 3 warnings*) and
`assets:validate` (*5 entries, 0 errors*) are green on the committed tree even though this packet touches
neither; **unit 95 files / 2,242 tests**; **integration 23 files / 153 tests**; `pnpm exec playwright test
e2e/smoke.spec.ts` **7 passed**. The full browser gate is recorded rather than flattered: three full runs on
this branch came in **24 passed / 1 failed, 25 passed, 24 passed / 1 failed**, and the red every time is
`e2e/character-assets.spec.ts:586`. To keep that from becoming this packet's reputation, the case was run on
**`main` at `a1d0ca1` with the entire PLY-008 diff stashed and the bundle rebuilt**: it fails there too, at
the same line (`:669`), with the same panel segment — `chars: 0 rigs · 0 instances · 1 fallback`, expected
`>= 2`. Its poll waits until every bound record *has been* named a fallback, then re-reads the panel on one
later tick, and `characterOverlaySegment` (`apps/web/src/boot.ts:1949-1953`) prints what the renderer
degraded *that frame* — so a tick that happens not to hold both bound records lands under the floor. WRLD-006
logged this same case as its own first-run 24/1 and its **DEV-4** fixed only the parse's plural handling, not
the one-tick read. The repair is inside a spec this packet does not own, so it is named for a follow-up
packet and no assertion here was loosened to get a green.

**The strongest assertions added are negative ones.** `test/boot-spawn-placement.test.ts` boots the shipped
pack against real Rapier and reads the capsule out of the world rather than out of the helper: `x 0`, `z −6`
within a radius, the centre at `floorTop + halfHeight + radius`, and **not at `(0, 0, 0)`** — delete the
placement call and that is the line that fails loudest. `e2e/smoke.spec.ts`'s containment case pinned
`y ≈ 1.15` before this packet, and `y ≈ 1.15` is true anywhere on the main floor, so it could not tell the
front door from the middle of the lobby; it now pins the resting `x`/`z` against the authored spawn too, which
is D-301's claim — where a new game starts is content's fact — in the one browser test able to make it.
`boot.test.ts` asserts the ordering (exactly one placement, after `createCharacter`, before the first `step`)
and that a pack with no resolvable zone places nothing.

**One deviation, declared per 08:223.** `test/prop-collider-physics.test.ts` (+9/−2) is outside the owned
paths and is the only file outside them the diff touches. Its "an open gap in the entrance glazing does not
collide" case fires lateral rays across the lobby from the glazing wall's centre at the capsule-centre height
the player used to be *created* at. The boot zone has been `zone.north_entrance` since WRLD-006, and from
this packet Roger stands at that zone's authored arrival `(0, −6)` — on the line those rays travel. The ray
that used to cross an empty lobby reported `hits player`, which is a correct report about a map that now has a
body standing in it. Two rays moved 1 m east of the centre line so the gap probe measures the gap; the
centre-line ray was kept and turned into the assertion that the player is where the pack says he is. The
alternatives were moving Content's props or relocating the whole probe off the map's middle, and both were
larger edits to a case this packet does not own than the one it needed.

**What this changes for `main`.** WRLD-006's row said *"`PLY-008` consumes `bootZoneOf` to place Roger at
`floorTopOf(the boot zone)` + capsule half-height + radius"*; that handoff is now exercised instead of
described, and the `spawn:` line sits beside `boot-zone:` and `camera-framing:` as the sequence's exit gate
asked. Nothing else consumes the spawn: the camera still comes up at the fixed default azimuth because the
initial yaw is **CR-6-2** (D-770 against D-720), and the pack's `after_busted` / `checkpoint` spawn points
stay authored and unconsumed pending Q3. Branch `task/PLY-008-spawn-placement`, cut from **`main` at
`a1d0ca1`** (PR #77 — the tree that already carries WRLD-006, so this is not stacked on an unmerged branch);
pushed, and the PR is opened by hand from it (no `gh` CLI and no `GITHUB_TOKEN` on this box; AGENTS §1).

## PRNK-004 — the keycap stops being the verb: the prompt sends the prop, the executor decides the prank (branch `task/PRNK-004-prompt-verb`, cut from `main` at `92f5b45`, code `27afc3e`)

**The oldest live finding in the tracker was a wrong diagnosis, and the test that proved it was enforcing the
bug.** `PACKETS.md` recorded **F-1** as content disagreeing with itself — `prop.fire_alarm.basic`
(`requiredVerb: "E"`) versus `prank.fire_alarm` (`triggerVerb: "pull"`), refusing as `wrong_verb`. The records
were right. `InteractionPromptSystem.press()` was putting the prop's *keycap* into `PrankStartRequest.verb`,
so the prompt itself was the only thing asking the alarm to prove it knows how to be pulled. D-768 supersedes
that half of D-743; D-743's other half — an accepted press, never the nearest prop behind you — is untouched
and still asserted.

**The diff is one field and one request literal.** `InteractionStartRequest` loses `readonly verb: string` —
absent, not optional, because a field that exists gets refilled by the next person reading D-743 — and
`press()` builds `{ propId, position }`. `snapshot().interact.verb` still reports the keycap, re-documented as
HUD/debug copy with nothing comparing it to a `triggerVerb` any more, so D-742's chip is byte-identical and
`snapshot().request` remains the seam the tests pin. Nothing else moved: `executor.ts:365-368` already admitted
an absent verb, `packages/content/**` and the schemas were never touched (`prop.schema.json` still enumerates
`E F G Q`), and `packages/shared/**` was not touched — `PrankStartRequest` lives in game-core and its `verb?`
was already optional, so **CR-6-1's gate never bound this packet**, which is the sentence D-768's Consequences
predicted rather than assumed.

**A pinned refusal had to be flipped, and that is the evidence.** `test/prank-executor-boot.test.ts` asserted
`refusalReason: "wrong_verb"` for the shipped pair under a comment calling it intended behaviour, so a naive
fix would have had to break a green test; it now asserts `interact → setup → trigger → effect → react` and the
`vfx.fire_alarm_steam` call for a prop whose authored keycap is the real `"E"`. The unit suite adds the case
that makes the rule general rather than parochial: a prop keyed **`Q`** hooked to a `pull` prank, asserting the
two vocabularies are never joined — and because `toEqual` passes on a `verb: undefined` key, the absence is
pinned twice, by `not.toHaveProperty("verb")` and by `Object.keys(request).sort()`.

**Gates on the committed tree** (`PATH=$HOME/.local/share/pnpm/bin:$PATH`): `lint` · `typecheck` (shell and
root) · **unit 95 files / 2,243 tests** (PLY-008's 2,242 plus the new `Q`-keycap case) · **integration
23 files / 153 tests** (same count as `main`: a refusal case became a run case) · `build` (`✓ built in 2.52s`)
· `content:validate` (*528 records, 0 errors, 3 warnings* — the inherited three) · `assets:validate` (*5
entries, 0 errors*) · `pnpm exec playwright test` **24 passed / 1 failed**, the red once again
`e2e/character-assets.spec.ts:586`. That case's history is now three packets long: WRLD-006 logged it, PLY-008
ran it red on `main` at `a1d0ca1` with its own diff stashed and the bundle rebuilt, and on this tree it
*passed* in an earlier partial run of the same suite — a one-tick census read, named for a follow-up, with no
assertion loosened here and no claim that this packet's browser gate is green — and re-run **alone** on this
branch the same case is green (`pnpm exec playwright test e2e/character-assets.spec.ts:586` → `1 passed
(915ms)`), which is the one-tick read misbehaving under load rather than a second packet inheriting a
reputation. Container build **not run** (no
`deploy/**` or build-config file touched), and **TRUE-3 — press `E`, watch the alarm — is unrun**: no e2e spec
drives the interaction prompt, and writing one is PRNK-003's ground, not this packet's.

**What is owed after this.** Three comments still state D-743's superseded half —
`apps/web/src/prank-wiring.ts:18-19` and `:150`, and `apps/web/src/prank-wiring.test.ts:301` — none of them
load-bearing, all of them now describing a rule that no longer exists; they are `CLEAN-003`'s prose, named
rather than folded in (08:223). `docs/packets/PRNK-002.md:237` still records F-1 as "a content mismatch, not
boot", which D-768 adjudicated the other way and which that packet's own file should correct.
`InteractSnapshot.verb` holds a keycap under a verb-shaped name and may want renaming to `keycap`. **F-2** and
**F-3** stand untouched, and so does the oldest clause of all: nobody has watched the chip in a browser.
## RNDR-008 — the outside gets two named objects, and the first cut of them drew nothing (branch `task/RNDR-008-placeholder-exterior`, cut from `main` at `90b4043`, code `1d9856c`)

**A placeholder can be green and invisible, and that is this packet's finding.** The first cut stood exactly what
`D-771:206-212` describes — an origin-centred ground plate and an inward-facing cylinder behind and around it — at
a 300 m radius, and the renderer's far plane is `CAMERA_FAR = 120` (`camera-rig.ts:30`). A wall 300 m out is
outside the frustum from every position the chase rig can reach, so the gradient would have shipped drawing
nothing, and the plate's nearest visible edge would have been the far plane itself: the exact floating-edge
artefact `D-771:222-223` forbids. It passed `lint`, `typecheck`, 2,270 unit tests, 153 integration tests and the
build, because **no test in this repository owns a camera** — the whole render-three suite reaches `renderer.camera`
exactly once, to move it. Two facts chose the fix rather than a patch. `05`'s block is ~170 m of Rodeo Drive and
`05:364`'s facade 120 m wide, so a wall wide enough to stay behind the player anywhere on the block is by
definition wider than the frustum, and one narrow enough to fit the frustum is one the player walks out of — the
wall has to travel with the eye. And the invariant `EXTERIOR_BACKDROP_RADIUS_M + CAMERA_DISTANCE_MAX < CAMERA_FAR`
(80 + 12 < 120) is only a statement about the wall *in front of the frame* while the group is centred on the eye.
So `render()` re-centres `rbr2.exterior` on `camera.position.x/z` every frame and never its `y` — the plate is the
ground plane, and a plate that rode the camera's height would stop being the surface every other height in the
scene is measured against. `exterior.test.ts` pins the arithmetic against `camera-rig.ts`'s own exports, and
`render-three.test.ts` pins the follow against `renderer.camera` rather than a hand-placed camera, "so a change to
the chase rig cannot quietly outrun this". This is declared as **DEV-4**: `D-771` words both objects relative to
the facade, and a reviewer who meant that literally should say so — the way back is a larger `CAMERA_FAR` or an
actual skybox, and `camera-rig.ts` is not this packet's file.

**What was built is two meshes and no assets.** `packages/render-three/src/exterior.ts` exports
`buildPlaceholderExterior(tier)` → one plain `Group` named `rbr2.exterior` holding exactly
`placeholder.ground_plate` (a `PlaneGeometry` flattened in the *geometry*, 200 m across at `y 0`,
`MeshStandardMaterial` at `EXTERIOR_GROUND_COLOR 0x2b3340` with `roughness 1`, `metalness 0`, `receiveShadow false`
so it cannot quietly change a per-zone shadow map) and `placeholder.backdrop` (open-ended 48-segment cylinder, top
`y 32`, `BackSide`, `MeshBasicMaterial` with `fog: false` so a later fog packet has to opt the sky in
deliberately). The gradient is **vertex colours, not a texture** — `D-771:214-215` forbids an asset, and a texture
would have made the placeholder the first thing in the scene needing a pipeline. `exteriorGradientStops(tier)`
scales `SCENE_BACKGROUND_COLOR` per sRGB channel by `EXTERIOR_BACKDROP_STOP_MULTIPLIERS` (`1.34 / 2.05` low,
`1.42 / 2.4` medium, `1.5 / 2.75` high), clamping each channel at `0xff`; what rises with the tier is the
horizon's contrast, not the palette, so TRUE-4's two screenshots are of one placeholder. The first cut derived the
lower stop's height from the *cylinder's base*, which on the 300 m draft buried the horizon 81 m under the plate
and left the pixels a player sees a 40 % blend toward the zenith stop; `EXTERIOR_BACKDROP_BASE_Y_M` is now `0`, and
the build test walks every vertex and refuses to pass until a vertex exists at world `y 0`. The plate deliberately
does **not** match the sky it meets: the horizon is only a horizon if the two surfaces disagree, which is why the
ground gets its own constant instead of a fourth multiplier.

**It is a budget statement, and the game is what opts in.** `ThreeRendererOptions.placeholderExterior` is consumed
as `=== true` and **defaults off in the package** for the reason RNDR-005 gives for `characterVisualPlacement`:
`sceneRenderables()` is a budget proxy a dozen assertions pin to exact numbers and `preview-runner.ts:122` counts
`sceneGraph().children` positionally, so an always-on placeholder would have meant editing other workstreams' green
tests to admit two more draw calls — "how a real regression learns to hide". The root is added after the six
standing roots so a positional read is unchanged; `sceneRenderables()` adds
`countVisibleRenderables(this.exterior.root)`, so a lost placeholder fails a count rather than showing up only in
someone's screenshot; `raycastScene()`'s target list stays `[zoneRoot, entityRoot]`, which is the load-bearing
detail of mounting a 200 m plate, and the exterior additionally carries **no `userData` at any depth** — a test
walks the subtree, so the day a placeholder grows a `semanticTag` becomes a decision with a test on it rather than
a floor nobody knew they were standing on. The game opts in inside `createRendererAdapter`, on unless a caller
passes `placeholderExterior: false` (the only caller that asks today is the app test pinning the void state),
because the view being witnessed is the game's opening view; `apps/character-designer` keeps the void.
`SCENE_BACKGROUND_COLOR`'s assignment at `render-three.ts:487` stays and is documented as the last resort
`D-771:215-217` make it. Declared as **DEV-1** (`index.ts`), **DEV-2** (this row and `LOG.md`), **DEV-3**
(`renderer-setup.ts`, whose *test* the sequence names and whose file it does not).

**Gates on the committed tree** (`PATH=$HOME/.local/share/pnpm/bin:$PATH`): `lint` (`eslint .`) exit 0 ·
`typecheck` exit 0 across every workspace plus the root test project · **unit 96 files / 2,272 tests** (the cut's
95 files / 2,243 — PRNK-004's row — plus one new file and this packet's 29, 18 + 8 + 3, with no existing assertion
edited) · **integration 23 files / 153
tests** · `build` (`✓ built in 5.43s`) · **e2e 25 passed (2.0m)**, and notably `e2e/character-assets.spec.ts:586`,
the one-tick census read red across WRLD-006, PLY-008 and PRNK-004, *passed* here; no e2e assertion was loosened,
and `shell-open-world-harness.spec.ts`'s `exteriorOn ? 2 : 0` line is the mechanical half of the claim. Every
number above was re-measured **after** the camera-relative change, not carried over from before it. **TRUE-4 is
unwalked**: turning north at the doors and seeing plate, horizon and a defined edge is a human act, and an agent
attaches neither screenshot (08:178). What is owed after this: `CONTENT-003` inherits the constraint that the
placeholder plate is not world-aligned and owns the real ground under the doors; `EXTERIOR_GROUND_COLOR` and both
multiplier tables want art review, being tuned rather than canonical; and no automated TRUE-4 pixel proxy was
added — `e2e/helpers` can sample pixels, but building a north-view judge here would have been a second, larger
claim about what the placeholder is supposed to look like.


## CORE-003 — the panel gets the twelfth key this repository has named, and the save gets the answer (branch `task/CORE-003-overlay-setting`, cut from **`main` at `2434d12`** — PR #80, RNDR-008's merge, and `origin/main`'s tip at cut time, so nothing here stacks on an unmerged branch; code at **`fd6bf30`** (9 files, +493/−22), the branch's only code commit, plus these records; committed and **pushed**, PR **not opened** — no `gh` CLI and no `GITHUB_TOKEN` on this box, so the compare link and the finished body are the hand-over, AGENTS §1; the packet file [`CORE-003.md`](./CORE-003.md) is a completion record written after the code)

**The packet's size was decided before it started.** `settings.showDebugOverlay` has been a field in the saved
envelope since `packages/shared/src/save.ts:17`, the precedence rule has been a sentence at `docs/RUNNING.md:50` and a
function (`resolveShowDebugOverlay`) since the settings work, and `debug` has been a canonical action with no key
since `D-737` — so `D-772`'s "a binding, an edge and one write" was literally true, and **no file under
`packages/shared/**` was touched**. What shipped: `DEFAULT_BINDINGS` gains
`debug: [{ kind: "key", code: "Backquote" }]` as the twelfth code this repo has ever named (`LEGACY_ACTION_BINDINGS`
untouched, per the file's own audit rule), the unbound list dropping from seven actions to six; `boot()` resolves the
saved value against `?debug=` **after** the save-loaded stage and owns `#debug-root.hidden` from there on; one press of
`` ` `` on the fixed loop flips the flag, mirrors it into the DOM and writes
`save.updateSettings({ showDebugOverlay }, "debug.toggle")`; and the overlay grows a segment of `D-772:256-257`'s own
wording — `debug: on (save)` / `debug: off (save)` / `debug: on (?debug=, unrecorded)` — inserted ahead of `audio:` and
`input:` because INP-001's assertion reads its segment to end-of-line.

**The one change nobody asked for, and could not avoid.** `main.ts` used to decide the panel's visibility after
`boot()` returned (`dom.debugRoot.hidden = !resolveShowDebugOverlay(…)`), from a shell that could never see a keypress,
and nothing re-resolved it afterwards. `D-772:252-253` puts that authority in boot, so the shell's line is **deleted**
and `?debug=` arrives as `BootOptions.showDebugDefault` — a default, never a live override; boot cannot parse
`location.search` itself because it must stay bootable in the `node` vitest project. One writer per attribute is what
makes the falsifier mean something: with two writers, "toggle it off, reload, it is back" is replaced by "toggle it
**on**, reload, it is off", and both read as the save not working. The toggle's sample point is the other half of the
detail work — `input.pressed("debug")` read **before** `input.beginTick()`, outside the cutscene/device-loss guard,
because `pressed()` is the edge the previous boundary armed and this one clears, and because panel visibility is shell
state: freezing the simulation must not swallow the only key that lets someone watch the freeze.


**The finding worth reading is about the test, not the game.** `pressed()` is `current && !previous`
(`packages/input/src/keyboard-mouse.ts:296`), so a key whose down and up both land between two `beginTick()`s was never
held at a boundary and reports **no edge at all**. That is INP-001's deliberate boundary semantics and a real finger
cannot lose the race — 50–150 ms against a 16.7 ms fixed step — but `page.keyboard.press()` sends down and up
back-to-back, and the first full `pnpm test:e2e` on this branch failed `toBeHidden()` after 15 s with the panel still
counting ticks at 12–20 fps under eight workers. The test now holds the key across a boundary and releases it after,
which is what a press means in the world. It is the same class of trap as RNDR-008's far plane: a correct rule, a
harness that cannot see it, and a red run that looks like a product bug.

**Gates on the committed tree** (`PATH=$HOME/.local/share/pnpm/bin:$PATH`): `lint` (`eslint .`) exit 0 · `typecheck`
exit 0 across every workspace plus the root test project, which is what covers `e2e/` · **unit 96 files / 2,282 tests**
(the cut's 96 / 2,272 plus **+10 tests, no new file** — 8 in `boot.test.ts`'s new rig `describe` taking it to 107, one
`Backquote` test in `bindings.test.ts` (17), one auto-repeat-latch test in `keyboard-mouse.test.ts` (28); the only
existing assertions edited are the two seven-unbound → six-unbound rewordings) · **integration 23 files / 153 tests** · `build`
(`✓ built in 4.91s`) · **e2e 26 passed (1.9m)**, the cut's 25 plus the toggle-and-reload case `01_sequence.md:179`
asked for by name: it asserts the panel hidden, the segment reading `debug: off (save)`, and
`__rbr2__.save.current().settings.showDebugOverlay === false` in the page, then reloads, then boots a third time with
`?debug=1` to prove the recorded `false` outranks the flag in that direction too. Every gate but the unit total was
re-measured after the keyboard-timing change; the unit run predates it, and the only file changed afterwards is an
`e2e/` spec no unit project imports. **TRUE-5 is unwalked**: pressing `` ` ``,
watching the panel hide, reloading and typing `?debug=1` is a human act, and an agent attaches neither screenshot
(08:178) — the e2e case performs the same steps headlessly and leaves its trace under `artifacts/playwright/`.

**Deviations, five, all in the packet file.** `apps/web/src/main.ts` (**DEV-1**) and `e2e/smoke.spec.ts` (**DEV-2**) are
outside `docs/ws6/01_sequence.md:27`'s owned-paths row — the first because one-writer is unavoidable, the second because
the row's own exit gate demands a toggle-and-reload case and there is nowhere else to press a key in a real browser;
`boot.test.ts`, `keyboard-mouse.test.ts` and `packages/input/README.md` (**DEV-3**) sit beside the two files the row
does name; `BootOptions.showDebugDefault` (**DEV-4**) is a new field on `apps/web`'s own boot interface because the
plan never said who carries `?debug=`; and this row plus `LOG.md` (**DEV-5**) are the bookkeeping every merged packet
carries. **Flagged, not fixed, for `CLEAN-003`**: `docs/STATE_OF_THE_GAME.md:48` and `:80` still say "7 of 14 actions
bound, 9 listeners" when the table is now `10 of 16 actions bound on 17 sources`, and `docs/RUNNING.md`'s CI-gates
table still carries a `53 files / 1137 unit tests` baseline against the tree's 96 / 2,282.


## CLEAN-003 — the prose catches up with the merged wave: five rows moved to MERGED, four documents corrected against lines, and the three `D-743` comments this packet's own row named (branch `task/CLEAN-003-truth-cleanup`, cut from **`main` at `a8b2cc4`** — PR #81, `CORE-003`'s merge, and `origin/main`'s tip at cut time, so nothing here stacks on an unmerged branch; the docs commit plus these records; committed and **pushed**, PR **not opened** — no `gh` CLI and no `GITHUB_TOKEN` on this box, so the compare link and the finished body are the hand-over, AGENTS §1; the packet file [`CLEAN-003.md`](./CLEAN-003.md) is a completion record written after the prose it describes)

The flag `CORE-003` left at the bottom of this file is this packet's brief, and it is closed here: `PACKETS.md` had
five Wave 6 rows still saying "committed and pushed, PR not opened" for work that had since merged as #76 `d301bfb`,
#78 `92f5b45`, #79 `90b4043`, #80 `2434d12` and #81 `a8b2cc4`; `docs/RUNNING.md`'s CI-gates table still carried the
`53 files / 1137 unit tests` baseline; and `docs/STATE_OF_THE_GAME.md` still named `WRLD-005` as the boot zone,
counted fourteen input actions, promised the exterior `D-771` forbids, and kept `D-743`'s verb-matching rule alive in
prose that `PRNK-004` had already retired. `README.md`'s first-load paragraph lost its free-fall and
decorative-geometry claims per `D-774`, and `AGENTS.md` gained §4, `D-773`'s four lines on where an agent's scratch
may and may not land — every probe this pass used stayed in `/tmp`, so this file gained prose and no captures.

Two claims written into `STATE_OF_THE_GAME.md` are **findings, not decisions**, and both are new to this pass. The
prank zone gate is inert on the page: `allowedZones` is read only against `save.current().progress.currentZoneId`
(`apps/web/src/boot.ts:1424`), whose only writer is `SaveService.setCurrentZone`
(`packages/game-core/src/core/save/save-service.ts:167-170`) — **not** `recordZone`, which is what the previous
edition of that document asserted, and is the kind of citation `D-774` exists to catch — and that writer has no
caller outside its own tests, so `zoneAllowsPrank` receives `undefined` and answers `true`
(`packages/game-core/src/pranks/definition.ts:197`). Second, the shipped pull station is authored into
`zone.hallway_north_1` at `(-1.9, 0, 39.7)` (`packages/content/json/props/hallway_north_1.json:186-199`) while the
boot spawn sits at `z −6` in `zone.north_entrance`
(`packages/content/json/zones/north_entrance.json:20-27`), and no test walks the connection between them. Neither is
fixed here; both are flagged for whichever packet takes them.

**All eight gates re-run on the final tree**: lint exit 0 · typecheck exit 0 (15 projects) · unit **96 files /
2,282 tests** · integration **23 files / 153 tests** · **e2e 26 passed in 2.0 m** · content **16 files / 528 records
/ 0 errors / 3 warnings** · assets **1 manifest / 5 entries / 0 errors** · build exit 0 · `docker:build` **not run**
(no daemon, `deploy/**` untouched). The e2e row earns its footnote: the first attempt exited 1 on
`e2e/smoke.spec.ts:712` with a Playwright trace-write `ENOENT` during `browserContext.close` — no assertion failed —
and the targeted rerun (2/2) and the full rerun (26/26) are both green, so it is recorded as a tooling flake rather
than smoothed into a clean line. `e2e/**` is an **empty diff**, which is the exit gate's clause that a cleanup may
not change this wave's contract; `grep -n "free-fall" README.md` returns nothing, as its other clause demands. The
three `D-743` comments this row named went too — comment-only edits in `apps/web/src/prank-wiring.ts:18-19,150` and
`apps/web/src/prank-wiring.test.ts:301`, no assertion touched.

**What is not done.** `TRUE-1…TRUE-6` remain un-walked: no human has watched the page, so every claim in these
documents is line-by-line rather than eyes-on, and the whole-minute re-walk this packet's exit gate asks for is
outstanding. And `PACKETS.md` §1's debt ledger — "World collision (WS3)", "Content pack (WS7)", "Character models
(WS8/WS2)", "Zone streaming (WS1/WS7)" — still describes a pre-Wave-6 world (free-falling player, one constant
imported from `@rbr2/content`, Roger as a capsule, `zone.hallway.main` hardcoded). Those four rows are one follow-up
packet, not a widening of this diff (08:223): the wave's own rows are current, and the ledger is not.

## DEV-001 — the overlay becomes a panel you can move out of the way, and the wave's pixel gate immediately bills it for standing in one (branch `task/DEV-001-parkable-debug-panel`, cut from **`plan/ws7-tighten-subsystems-for-mvp` at `5965fd2`** — the Wave 7 planning commit, which PR **#83** has since merged into `main` as **`6cf2cfd`**, so the branch needs no rebase, its merge-base is an ancestor of `main`, and the PR base is plain **`main`** rather than the planning branch; code at **`8cbc64e`** (5 files, +1,822/−6), **`9bf2cf1`** (+14/−3) and **`51cc07b`** (+29/−4, the clamp fix below), plus these records; committed and **pushed**, PR **not opened** — no `gh` CLI and no `GITHUB_TOKEN` on this box, so the compare link and the finished body are the hand-over; the packet file [`DEV-001.md`](./DEV-001.md) is a completion record written after the code)

Wave 7's first row, and the row three others wait on. `apps/web/src/debug-panel.ts` (741 lines on the final tree) owns four
things now: `writeDebugOverlay`, the **only** writer `#debug-root` has — every `debugRoot.textContent = …` site in
`boot.ts` goes through it, which is how `boot.test.ts`'s 107 overlay assertions stayed green without one edit;
`attachDebugPanel`, which builds the handle, three control rows, a verdict line, four status lines and the
disclaimer out of `document.createElement`, because `apps/web/index.html` is ARCH-005's pending owned path;
`startDrag`, a handle-only `mousedown` with `mousemove`/`mouseup` riding the window so a fast drag keeps following the
cursor, clamping on all four edges, **one** storage write on `mouseup`, and a `resize`
listener that re-clamps the parked panel without rewriting storage; and `debugPanelPositionFrom` plus
`DEBUG_PANEL_POSITION_KEY = "rbr2.debugPanel.position"`, whose payload is **`{x, y}` and nothing else** — no heat, no
score, no selected prank, no status text. That limit is the packet's, and three tests hold it: a toggle, a failed
`fire` and a successful `fire` between them write the key **zero** times, and the save store's one key is
`SAVE_STORAGE_KEY = "rbr2.save.v1"` (`packages/game-core/src/core/save/local-save-store.ts:42`) — `grep -rn
"debugPanel" packages/` comes back empty, so this sits outside the save envelope on purpose.
Controls forward rather than imitate: `debugPanelControlsFor(handle)` in `main.ts` sends heat to `handle.heat`
(`setHeat` clears then adds, because `addHeat` is the only public way to move the accumulator and a typed `0`
therefore means "clear"), score to `handle.score` with the sign the panel typed, and status to heat + score +
`patrol` + `crowd.snapshot()`; the panel keeps no heat number of its own, so its row cannot drift from the HUD
chip's. The prank row reaches the **real executor** through two new **optional** `GameHandle` members,
`debugPrankDefinitions()` and `debugFirePrank()` — optional so every existing handle consumer keeps compiling and so
the button disables itself on a build without the seam. They answer in sentences (`fired prank.fire_alarm
(+150 pts)`, `refused: not_in_range (prank.fire_alarm)`, `refused: not_registered (…)`, `no prank registered`), take
`requiredProps[0]` and `triggerVerb` off the record rather than from the caller, and read Roger's live position from
`physics.world.getTransform(PLAYER_ENTITY_ID)` so the range gate judges where he actually stands — which is what
keeps this a debug seam and not a second prank start path (`D-743`). `finishActive()` drains the accepted run inside
the click, because a panel that only *started* a run would show nothing in its own readouts and has no fixed-loop
seam to advance it with; the production path, where the loop walks the stages, is untouched. `.debug-root` goes
`position: absolute` + `pointer-events: none` + no z-index → `position: fixed`, `z-index: 70` (above `.ui-root`'s
55), `max-width`/`max-height`/`overflow: auto`, `pointer-events: auto` — the last safe only because `#debug-root`
stays `hidden` unless CORE-003's `settings.showDebugOverlay` is on and `[hidden]` forces `display: none`. Visibility
stays CORE-003's: no second switch here, and a test pins that `attachDebugPanel` writes neither `hidden` nor
`display`.

**The finding is the reason to read this entry, and it belongs to `AUTH-004`/`PRNK-005`/`CRWD-004` as much as to this
row.** `e2e/visual-smoke.spec.ts` does not inspect the DOM; it counts **composited page pixels**
(`page.screenshot({ clip })`, a pixel warm when `red − blue > 40`) on a page it loads with `?debug=1`, and its boxes
are `CONTROL_BOX {x: 520, y: 0, w: 240, h: 200}` (must stay cool) and `CHARACTER_BOX {x: 520, y: 240, w: 240, h: 360}`
(must go warm) at 1280×720. Shell chrome therefore counts as frame content. The first code commit's
`max-width: min(42rem, …)` made the panel 672 px wide at an 8 px inset, so it reached x = 680 and laid amber overlay
text straight across `CONTROL_BOX`: `the frame the WebGL2 backend paints contains a character, in pixels` went from
green at the base to **"the control box holds 2 792 warm pixels — the floor would pass without Roger"** against a
1 500 ceiling, and the failing run's own screenshot shows the panel sitting in the box. A/B with a rebuild for each
side — base `5965fd2` (docs-only above `main`, so code-identical to `9505924`) **1 passed**, `8cbc64e` **1 failed** —
so this was this packet's regression, not a flaky renderer gate, and it is fixed in `apps/web` rather than in the
spec, which is not this packet's owned path and whose assertion is correct. `9bf2cf1` sets
`max-width: min(30rem, calc(100vw - 16px))`, ending the default park at x = 488, 32 px clear of both sampled boxes,
and puts the coordinates and the pixel rule into the `.debug-root` comment so widening the panel again is a
deliberate act against RNDR-006's gate. Two things follow and neither is decided here: a **dragged** panel can still be parked over a sampled box — the
smoke session's own +240/+200 drag parks a 480×390 panel over 74,464 of `CHARACTER_BOX`'s 86,400 pixels — and nothing
masks the chrome layer out of those gates — so the first future e2e case
that drags the panel and then measures pixels hits the same wall. Ownerless, flagged in the packet's *Notes*.

**The second defect is the one a browser caught and the fake DOM could not (`51cc07b`).** The scripted Chrome session
in `DEV-001.md`'s *An agent drove it in Chrome* section parked the panel by mouse at a real 1280×720 and found the
body off the bottom of the page: `startDrag` had measured the panel's extent **once** at drag start and subtracted
that stale box from the viewport on every `mousemove`. A `position: fixed` root with `width: auto` is shrink-to-fit,
so the same panel measures **480×374** at the default park and **384×504** once squeezed against the right edge — and
the extent captured at mount, before the status readout had been polled, measured **376×205**. The bottom-right drag
therefore parked the body at **y ≈ 506** in a 720 px viewport: handle visible, roughly 290 px of panel below the
fold, and `clampAxis` itself was innocent — the unit fake answers one constant rect for the life of a test, so a
stale extent and a live extent are the same object there. The fix moves measurement to the use site: `extentNow()`
wraps `panelExtent(panel)` and the restore
clamp, every `mousemove` and the `resize` handler each take a fresh box. The new parking test rewrites the fake's
`layout` mid-drag (240×160 → 200×400) and expects `left: 1072px / top: 312px`; pre-fix code answers `1032px / 552px`,
so it fails on the measurement. Panel tests 34 → **35**, unit suite 2,316 → **2,317**. Re-run in Chrome, the same
drag parks at **x 792, y 287.406** with the panel **480×425** — right edge 1272, bottom edge 712, in by 8 on both
axes, and clear of both sampled boxes. That session also confirmed the rest of the contract end to end: default park
8/8 with empty storage, a +240/+200 mouse drag landing at 248/208 and leaving exactly one key in the whole origin,
`rbr2.debugPanel.position`, the park back after a reload, Backquote closing and re-opening the
panel **in place**, heat `60` → `heat → 3.00 (clamped from 60)` (correct — `HEAT_MAX_VALUE = HEAT_MAX_LEVEL = 3`),
`award 250` → overlay `score: 250`, `fire` → `fired prank.fire_alarm (+150 pts)` → overlay `score: 400`, seventeen
phases `ok` and `pageErrors: []`. It is not a human: nobody has judged the layout or felt the drag.

**All gates re-run on the final tree**: the lint, typecheck, unit, integration and build rows plus e2e were re-run at
**`51cc07b`**, the clamp fix and the last commit that touches code; the earlier sweep ran at `bcb294f`, a docs-only
descendant of `9bf2cf1`. lint exit 0 · `pnpm typecheck`
(root — `pnpm -r typecheck` plus `typecheck:root` over `tsconfig.tests.json`) exit 0, `apps/web`'s own
`tsc --noEmit` likewise · unit **97 files / 2,317 tests** (+1 file / **+35** over `CLEAN-003`'s 96 / 2,282, the whole
delta being `apps/web/src/debug-panel.test.ts`; `boot.test.ts` **107** green, zero assertions edited) · integration
`pnpm test:integration` **23 files / 153 tests**, exit 0, with not one line of `test/**` touched here · content exit
0 at `bcb294f`, not re-run at `51cc07b` because this branch touches no content record and no asset manifest
(16 files / 528 records / 0 errors / the same 3 `vfx.*` / `item.bottle_rocket` warnings) · assets exit 0 (1
manifest / 5 entries / 0 errors) · root `pnpm build` (`assets:sync` + the web build) exit 0 with
`rbr2.debugPanel.position` surviving minification into `apps/web/dist/assets/index-*.js` · **e2e 26 passed
(2.1 m)**, the targeted `visual-smoke` spec green on its own
first (1 passed, 5.9 s) · `docker:build` **not run** (no daemon, `deploy/**` untouched). `git diff --name-only
main...HEAD` is the five `apps/web/src/**` files this packet owns, plus docs, plus the one `e2e/**` file the addendum
at the end of this entry names; **`packages/**` and `test/harness/boot.ts` are empty diffs.** The 35 new tests run in
the repo's `node` vitest environment, so
`debug-panel.test.ts` carries its own ~300-line fake DOM and the module speaks through attributes, `classList` and
`style.setProperty` rather than `className`/`cssText`/`dataset` — recorded as a deviation rather than switching the
repo to jsdom on a debug packet's authority.

**What is not done.** No human has used the panel. A machine has: the scripted Chrome session above grabbed the
handle with real mouse input, dragged, reloaded, closed and re-opened the panel with Backquote, typed heat and score
values, fired `prank.fire_alarm`, read the overlay's own line back, and saved five 1280×720 frames — but nobody has
*judged* those frames, felt whether the drag is pleasant, watched the HUD chip move while Roger stands beside the
pull station, or decided whether the panel is in the way during play, and the packet's falsifier is written in those
words. An agent cannot attach a PNG or a recording to a PR (08:178): the five `/tmp/dev001-shot-*.png` frames and the
`/tmp/dev001-browser-smoke2.txt` capture live on this box for a reviewer to open, and the gitignored
`artifacts/playwright/` tree that held the pre-fix failing `visual-smoke` run's `test-failed-1.png` and
`error-context.md` snapshot of the mounted panel has since been rewritten by the green runs that followed it. Also
open, in the packet's *Notes*: the frame-pixel coupling above wants an owner (an `e2e`
mask for the chrome layer, or a contract the neighbours can rely on); `debugFirePrank`'s finish-on-click means the
panel sees a prank's **verdict** but never its **stages**, which may be the wrong shape for `PRNK-005`; and the next
three Wave 7 rows inherit `DebugPanelControls`' shape with no registration API — their call to change, not this
row's.

**Addendum — the first CI run, and the one `e2e` file this branch then touched.** GitHub's e2e job came back
**1 failed / 25 passed (3.3 m)** on head `d384c09`, and the red was not the panel:
`e2e/character-assets.spec.ts:586` polls the page's *live* `renderer.characterVisualReport()` until it names both bound
records as fallbacks, then does its arithmetic on the panel's `chars:` line — a line boot writes **once per rendered
frame** from `renderOverlay` (`apps/web/src/boot.ts:2058-2243`). Two clocks, one read. Sampling that same page under
`Emulation.setCPUThrottlingRate` shows the written line trailing the live report by whole frames on this branch **and,
identically, on `main` at `6cf2cfd`, where this panel does not exist** — at 6× and at 20×: live 5 ids / 14 entries
against a panel line still reading `2 fallbacks` at `ticks 9`, `fps 4`. CI landed a frame earlier still: `1 fallback`
against a floor of 2. That floor is CRWD-002's (`32fdb9c`), and the block already carried WRLD-006's scar for the same
condition — a fix to the *parse* that left the single *read* in place. DEV-001 moved which element the line is written
into, never what it says or when it is written, so the race is not this packet's; the human approved fixing it here
anyway, as the declared deviation it is. `e2e/character-assets.spec.ts` now `expect.poll`s the segment until the count
it prints has reached both the bound-record floor and the assets that same tick's report names, then runs the same
arithmetic on the settled tick — no assertion loosened, no `apps/web` source touched. Gates on that tree: lint exit
**0** · `pnpm typecheck` exit **0** · unit **97 files / 2,317 tests** · integration **23 files / 153 tests** · root
`pnpm build` exit **0** with the park key still in the bundle · **e2e 26 passed (2.0 m)**, the formerly red case among
them at **623 ms**. What the product does not change is worth saying plainly: a debug line written once per frame still
describes the frame that wrote it, and any future case that compares it with a live read owes the same poll.

## AUTH-004 — the authority finally says what it thinks it is, and the button that changes the saying cannot change the thinking (branch `task/AUTH-004-readable-authority-state`, cut from **`origin/main` at `676d72a`** — DEV-001's merge, PR **#84**, because this packet extends the panel that PR landed, and `origin/main`'s tip at cut time, so nothing here stacks on an unmerged branch; code at **`73d8daf`** (7 files, +837/−8), the branch's only code commit, plus these records; committed and **pushed**, PR **not opened** — no `gh` CLI and no `GITHUB_TOKEN` on this box, so the compare link and the finished body are the hand-over, AGENTS §1; the packet file [`AUTH-004.md`](./AUTH-004.md) is a completion record written after the code)

Wave 7's second row, and the row `DEV-001` was built to host. The order's difficulty is a trap it states plainly
(`docs/ws7/01_sequence.md:205-225`): the shell can already *name* an authority — `PatrolRouteSystem` exports
`state: AuthorityState` and `live: boolean` — but it cannot *make* one, because the state machine that performs the
transitions has no boot instance (AUTH-003's **F-1**), and `escalate(state, points, elapsedSeconds)` takes a cumulative
`points` argument whose accrual rule lives nowhere in the repo. So the packet could ship three things: a report of what
the systems already say, a debug control that changes **the report only**, and no new transition path. The first is
honest. The third is the constraint, and it is what makes the second safe: forcing `chase` was made a fact about the
reading rather than a fact about the game, so the falsifier — "forcing chase produces no visible difference outside the
overlay text" — pushes against a design that never claimed the transition in the first place. The real one stays
CR-7-1's (`docs/ws7/02_change_requests.md`), and `packages/game-core/**` moves **zero bytes** on this branch.

The mechanism is one variable. `apps/web/src/boot.ts` keeps `authorityOverride: AuthorityForceState | null` inside the
`startGame` closure, read afresh at the top of every frame, and four surfaces read it: the corner chip, the panel's
`authority` row, the overlay's `authorities:` segment, and the authority entity's `debugLabel`. Nothing writes it except
`handle.debugForceAuthorityState(state)`, and because it is read per frame rather than latched, withdrawing it is a
report change with nothing to undo — no second position, no second mesh, no stashed state to restore. `null` is what a
game boots in and what "say what the systems say" costs: nothing. The word→colour table lives once, in
`apps/web/src/renderer-setup.ts` (`AUTHORITY_FORCE_STATES`, `authorityStateCue`, `writeAuthorityCue`,
`authorityEntityLabel`), because chip and panel disagreeing about the same authority is the exact failure this packet
exists to prevent, and two tables would have guaranteed it inside a week.

The guard is the interesting line. `isAuthorityForceState` admits `patrol`, `suspicious`, `chase` and refuses
everything else — including `return`, which is a real `AuthorityState` in `packages/shared`, which the cue table even
carries a colour for, and which nothing downstream claims until AUTH-002's ladder exists. "Can the shell draw it" and
"can the shell take it" are different questions, and a button that answers the first is a button that lies. Two refusals
are kept distinct for the same reason `debugFirePrank`'s are: `refused: not_an_authority_state (chace)` is a typo and
`refused: no authority on screen (chase)` is geography, and blending them sends a developer looking for the wrong thing.

**Deviation, declared — `test/patrol-boot-render.test.ts` is AUTH-001's file.** The exit gate asks a *live* authority
to react, and `boot.test.ts`'s default fixture authors no `patrol` block, so every case added there is stuck on the
refusals; a second bespoke patrol fixture would have duplicated the rig `patrol-boot-render.test.ts` already owns. Four
cases were appended and no AUTH-001 assertion edited; the rig gained a `CueChip` fake and
`boot({ authorityCueRoot: chip })`, which is what makes the chip readable in the same frame as the patrol snapshot.
Those four carry the gate: after a forced `chase` the chip reads `authority chase · forced` on chase's red, the panel
line carries `chase (forced)`, the overlay segment reads `… walking · forced chase` — while `patrol.snapshot().state` is
still `patrol`, the same monitor is still mid-leg with unchanged `waypointIndex`/`turns`/`speedMps` and a `position.z`
that kept advancing, and exactly one field of the render descriptor moved: `debugLabel` `Hall Monitor` → `Hall Monitor ·
chase`. That seam is the only one available today: `render-three` registers label strings but ships no sprite pipeline,
and `RenderEntity.color` is a built-primitive material rather than a glTF rig's, so neither a tint nor a model swap is
assertable in `apps/web` — an inspector reading `userData.debugLabel`, or a future label pipeline, is what a forced
state has to be visible on.

**Gates measured on this tree** — focused unit **3 files / 221 passed** (`boot.test.ts` **107** green with zero
assertions edited, `renderer-setup.test.ts` 74, `debug-panel.test.ts` 40) · full unit **97 files / 2,333 tests**
(DEV-001's 97 / 2,317 plus **+16**, exactly the 11 in `renderer-setup.test.ts` and the 5 in `debug-panel.test.ts`; no
other case moved) · focused integration `test/patrol-boot-render.test.ts` **1 file / 8 passed** (AUTH-001's 4 plus 4) ·
full integration **23 files / 157 tests** (DEV-001's 23 / 153 plus 4) · `apps/web` typecheck exit **0** · root
`tsconfig.tests.json` typecheck exit **0** · `eslint .` — the whole `lint` script — exit **0** · content, assets, build,
container and e2e **not run**: no content record or manifest row moved, `build` is fronted by `assets:sync`, which starts
a server on this box, there is no `docker` CLI and no browser runner, and `deploy/**` is untouched. As in every row since
CRWD-002, **`pnpm` is not installed here**: every gate above is vitest / tsc / eslint run directly out of
`node_modules`, and that is precisely what the numbers claim.

**Flagged, not decided (08:388)**: the chip element is built in `main.ts` (`mountAuthorityCue`) rather than in
`index.html`/`styles.css`, following `mountSaveErrorLine`'s precedent for the same D-815 reason — so this piece of chrome
is inline-styled, and if ARCH-005 moves shell markup into `index.html` it should travel with it (**F-2**). DEV-001's
`patrol …` status line was left alone and a fuller `authority …` line added beside it rather than folded into it;
merging the two is that row's owner's call (**F-5**). There is no "stop forcing" button, so a developer who forces
`chase` reloads to get the system's own answer back — a report needs no rollback, but a fourth `auto` button may still be
the right shape, and `DebugPanelControls`' shape is DEV-001's to change (**F-6**). And the packet's second clause — a
developer can tell every state apart **on screen** — is met by the table and the marker and carried by 20 new tests, and
has still never been looked at with eyes: no browser on this box (**F-4**). The human's `?debug=1` pass, forcing each of
the three and watching the corner, the row and the walking monitor, is what closes it.

## PRNK-005 — the fire alarm's visible named effect, on a branch, not opened (2026-12-30)

| Field | Value | Note |
| --- | --- | --- |
| Branch | `task/PRNK-005-visible-prank-effect` | AGENTS §1 |
| Cut from | **`origin/main` at `2435180`** — `Merge pull request #85 from dcaulton/task/AUTH-004-readable-authority-state`, which was `origin/main`'s tip at cut time (`git rev-parse origin/main` at cut), so **the PR base is plain `main`** and no prose has to explain a stack | AGENTS §1; the `AUTH-004` record below had to explain a branch-based stack, this one does not |
| Base verification | `git merge-base origin/main HEAD` = **`24351803d3eb3ee33285e0823969de93457dc84e`** = `origin/main`, and `git log --oneline origin/main..HEAD` is this row's two commits and nothing else | the check DEV-001 recorded as pending, in CLEAN-003's and AUTH-004's one-line form — **but measured against `origin/main`, because local `main` is stale here: `main` = `9505924`, `[origin/main: behind 16]`**, so `git diff --name-only main...HEAD` on this box lists 26 files (it walks back to `9505924`) and is **not** the PR's diff; the no-touch list below is `git diff --name-status origin/main...HEAD`, which is also what GitHub will show |
| Code commit | **`1c255ef`** `feat(web): give the fire alarm one visible named screen flash [PRNK-005]` | 7 files, +1,038/−11; the branch's **only** code commit |
| Docs commit | this record, [`PRNK-005.md`](docs/packets/PRNK-005.md) and the tracker row | AGENTS §3 |
| Remote | **pushed** — `git push -u origin task/PRNK-005-visible-prank-effect`, `[new branch]`, upstream set; `git status -sb` = `## task/PRNK-005-visible-prank-effect...origin/task/PRNK-005-visible-prank-effect`, clean | AGENTS §1 step 4 |
| PR | **not opened** — no `gh` CLI and no `GITHUB_TOKEN` on this box; the compare link and the finished body of §2 are the hand-over | AGENTS §1 "Known gap"; same for DEV-001 and AUTH-004 |
| Branch | **open, not merged** | agents never merge their own (08:426) |
| Worktree at ship | clean | |
| Gate battery | `lint`, `typecheck`, `test`, `test:integration`, `content:validate`, `assets:validate`, `build` and `test:e2e` — all eight repo scripts, run on the committed tree | the `AUTH-004` row could only claim lint/typecheck/unit/integration and marked the rest **not run**; this row ran the whole set, and it is the `e2e` row inside it that answers this packet's own clause — see **F-6** |
| Deviations from owned paths | **declared — F-1** — `apps/web/src/boot.ts`, `apps/web/src/main.ts`, new `test/fire-alarm-visible-effect.test.ts`; `debug-panel.ts` **not** touched | the packet's owned list names the alarm/prank wiring, a small new module, the panel's fire button and the two docs paths |

The Wave 7 row is the third of the wave's five, and the first of them that is not a panel feature: `DEV-001` made the
panel that can pull the alarm and `PRNK-003`/`PRNK-004` made the pull real — the executor, the `prank.effect` publish and
the ten-second ring that blinks `prop.fire_alarm_1` and offers `authority.return` — and the sequence left this row the
job of making the alarm **seen**: "Prank: pick one visual per prank. Heat/score move and nothing else does."
(`docs/ws7/01_sequence.md:128`). **The packet's exit gate is a shared one** — press the panel's `fire` button and pull the
in-game prompt and the *same* effect must appear — so the shape had to be one effect with one owner that both doors
already reach, not a second route bolted onto the panel.

The packet's Canon list ends with **D-802 "Debug panel is read-only except test triggers"**, and its Open questions are
unusually sharp: *"Which visual? No decision number; Architecture holds the choice"* and *"Where does the effect live:
`game-core` (as a system producing an effect record) or the web shell (rendering one)? If a new `FixedLoopSystem` is
required, stop and re-scope."* **Answered, and the answer is the web shell — and no system was registered.**
`packages/game-core` is renderer-agnostic and already produced the effect record; what was missing was a renderer. The
effect therefore lives entirely in `apps/web`, driven by the wiring that PRNK-003 already pumps from the shell's frame
loop, so `boot.ts`'s fixed-loop pin is untouched and `boot.test.ts`'s 107 cases are green with **zero assertions edited**
(**F-5**). The choice of effect — one named, full-frame flash rather than screen-shake, particle burst or an on-canvas
overlay — carries **no decision number**, which the packet itself flagged; it is recorded as the wave's unpinned choice
in [`PRNK-005.md`](docs/packets/PRNK-005.md), taken from the sequence's own menu at
`docs/ws7/01_sequence.md:134-145`, and it is **F-2**: see below for the decision this row's code cited by mistake.

### What the gates measured, on the committed tree

| Script, as the repo defines it | Result |
| --- | --- |
| `pnpm lint` → `eslint .` | exit **0** |
| `pnpm typecheck` → `pnpm -r typecheck && pnpm typecheck:root` | exit **0** |
| `pnpm test` → `vitest run --config vitest.config.ts` | **98 files / 2,350 passed** — AUTH-004's 97 / 2,333 plus **+1 file / +17 tests**, which is exactly the new `prank-effect-flash.test.ts` (11) and the 6 cases added to `fire-alarm-wiring.test.ts`; no other case moved |
| Focused unit: `pnpm vitest run --config vitest.config.ts apps/web/src/prank-effect-flash.test.ts apps/web/src/fire-alarm-wiring.test.ts apps/web/src/boot.test.ts` | **3 files / 161 passed** = 11 new + 43 (37 inherited from PRNK-003 + 6 new) + `boot.test.ts`'s **107 with zero assertions edited**, which is the check that no `FixedLoopSystem` was added |
| `pnpm test:integration` | **24 files / 161 passed** — AUTH-004's 23 / 157 plus this row's 4 |
| Focused integration: `test/fire-alarm-visible-effect.test.ts test/fire-alarm-blink.test.ts` | **2 files / 8 passed** — the new file's 4 and PRNK-003's 4 untouched |
| `pnpm content:validate` | exit **0** — 16 files / **528 records** / 0 errors / **3 warnings**, the inherited trio (`vfx.steam_burst`, `vfx.stink_cloud`, `item.bottle_rocket`); no content record moved |
| `pnpm assets:validate` | exit **0** — 1 manifest / 5 entries / 0 errors / 0 warnings |
| `pnpm build` → `pnpm assets:sync && pnpm --filter @rbr2/web build` | exit **0**, `✓ built in 7.13s` |
| `pnpm test:e2e` → `playwright test` | **26 passed (2.1 m)**, exit **0** — `main.ts`'s new mount runs on every booting page and nothing regressed, but **no spec asserts the wash**: **F-6** |
| `pnpm docker:build` | **not run** — no `docker` daemon here and `deploy/**` untouched |
| `git show --name-only 1c255ef` | the seven files of the shipped set — three new (`prank-effect-flash.ts`, its test, `test/fire-alarm-visible-effect.test.ts`) and four edited (`fire-alarm-wiring.ts`, its test, `boot.ts`, `main.ts`); `docs/packets/**` and `PACKETS.md` move only in the docs commit |

**What shipped, in one line each.** `apps/web/src/prank-effect-flash.ts` (new, 214 lines) is the effect and the layer:
`FIRE_ALARM_FLASH_EFFECT_ID` = `prank_effect.fire_alarm_flash`, `FIRE_ALARM_FLASH_MS` = 300, a colour table keyed by
effect id with a fallback so a prank nobody has styled is still visible, `stylePrankEffectFlashLayer` /
`showPrankEffectFlash` / `hidePrankEffectFlash` / `prankEffectFlashState` so a test reads a wash instead of a call count,
and `createPrankEffectFlashPort`, which turns a throwing layer into a `reportDegradation` rather than an exception inside
the frame loop. `apps/web/src/fire-alarm-wiring.ts` (+87) is the timing: `flash` / `flashDurationMs` options,
`flashing` / `flashRequests` on the status the panel and tests read, `requestFlash()` raised beside the lamp and the bell
in `start()`, and `endFlash()` at the flash boundary of the game-time `update(deltaMs)` and again at `finish()` and
`dispose()` — game-time on purpose, since a wash timed off a wall clock would expire under a cutscene that is still
holding the bell, and a second pull inside a live wash extends the window instead of stacking a second wash.
`apps/web/src/boot.ts` (+25) adds `BootOptions.prankEffectRoot?` and builds the port **only when a root arrives**, which
is what keeps `environment: "node"` boots and layerless alarms exactly as they were; `apps/web/src/main.ts` (+33) mounts
`#prank-effect-flash` before `boot()` so an alarm pulled on the opening beat has something to paint on. 11 + 6 unit cases
and 4 integration cases, and the integration file is where the packet's exit gate is actually decided: the panel's
`debugFirePrank` seam and the in-game prompt interaction raise **the same effect id on the same element**, and the
layerless boot still alarms with lamp, bell and heat intact.

### What this row leaves to whom

| Item | Status | Note |
| --- | --- | --- |
| Owned-path deviation | **declared — F-1** | `boot.ts`, `main.ts` and a new `test/` file are outside the packet's list. The exit gate demands one effect shared by two doors, and a shared DOM layer can only be mounted where the shell boots (`main.ts` → `BootOptions` → `boot()`); the packet's "small new module under `apps/web/src/`" is `prank-effect-flash.ts`. `debug-panel.ts` deliberately **not** touched — DEV-001's `fire` button already runs the executor through `handle.debugFirePrank`, and a second button would have created the second effect path the sequence forbids |
| `D-804` citation | **corrected in code, flagged here — F-2** | `docs/ws7/00_decisions.md:31` is D-804 "Existing glTF is the visual path when present", which is `VIS-001`'s. This row's code cited it in the flash's first-draft comments; the packet's own canon list is D-305 / D-306 / D-802, and the chosen effect is not glTF. Every comment in the shipped code now cites `docs/ws7/01_sequence.md:134-145` instead, and the flash carries **no** decision number — flagged so nobody later reads D-804 as endorsing it (08:388: flag, do not decide) |
| Who owns the flash's length | **the shell, for now — F-3** | `FIRE_ALARM_FLASH_MS = 300` sits in the sequence's 200–400 ms band (`docs/ws7/01_sequence.md:138`) with `FireAlarmWiringOptions.flashDurationMs` as the per-caller override, because `packages/content/json` carries no duration field on any prank record. Authoring effect timing from content is a `packages/shared/**` record change — Architecture's, D-813 — and this row did not open it |
| A second prank wanting a wash | **the seam exists; the second caller does not — F-4** | `prank-effect-flash.ts` is generic (colour by effect id, one mounted layer, `show(id)`/`hide()`), but its only caller is `FireAlarmWiring`. The next prank that wants one needs a seam in its own wiring — most plausibly `prank-wiring.ts`, PRNK-004's file — and that is that owner's call |
| New `FixedLoopSystem` | **none — F-5** | No system, no new bus subscription, no handle field, no shared type; the wash rides PRNK-003's pump. `boot.test.ts`'s 107 cases green with zero assertions edited is the evidence |
| Eyes on the flash | **open — F-6**, and it is the packet's own clause | 26/26 browser cases pass with the layer mounted on every booting page, and **not one asserts the wash**, so "visible, not something you read out of a log" rests on jsdom assertions. Screenshots and video are not attachable by an agent (08:178). The human pass: `?debug=1`, press `fire`, watch the frame wash ~300 ms while the prop blinks and the bell holds; then pull the station for real |
| Panel wording coupling | **watcher — F-7** | The integration case asserts `debugFirePrank`'s answer contains `fired <prankId>` before it asserts the wash, so a future refusal cannot pass as a flash; the seam's wording is still DEV-001's to change and this case moves with it |
| PR / review | **not opened** | no `gh`, no `GITHUB_TOKEN`; branch pushed, compare link and PR body handed over in the reply (AGENTS §1, §2) |
| `08 §9` daily log entry | not written | **not done** — the same omission the previous three records carry |

The Wave 7 cross-check the `AUTH-004` record asked for is now half-answerable from one branch: the alarm's effect exists
and the panel can raise it, but `CRWD-004` has not started, so "the flash and the crowd watched being raised in one
browser session" still waits on that row. Two things are worth saying plainly about what was decided here rather than
discovered: the effect is **bounded** — it goes down at 300 ms, at the end of the ring, and at teardown, because a wash
that rode the whole ten-second ring would be a different and worse effect, and the case that pins the 300 ms window is
pinned to the shipped constant so retuning it has to be a deliberate edit; and it is **one path by construction, not by
discipline** — both doors publish the same `prank.effect` event and exactly one listener flashes, so the exit gate cannot
drift later without someone deleting the wiring. What is genuinely open is the smallest and most annoying item on the
list: nobody has watched it happen. Every gate this box can run is green on the committed tree — ten green rows
above, the browser suite among them — yet the clause that makes this packet exist — a person sees the alarm go off — is
carried by assertions about a DOM element's opacity. The human's `?debug=1` pass is what closes **F-6**.

## CRWD-004 — the crowd finally says which kind of zero it is, and the chip refuses to vouch for the number the panel prints (branch `task/CRWD-004-legible-crowd`, cut from **`origin/main` at `6e56547`** — PRNK-005's merge, PR **#86**, and `origin/main`'s tip at cut time, so nothing here stacks on an unmerged branch and the PR base is plain **`main`**; code at **`250106c`** (5 files, +628/−45), the branch's only code commit, plus these records; committed and **pushed**, PR **not opened** — no `gh` CLI and no `GITHUB_TOKEN` on this box, so the compare link and the finished body are the hand-over, AGENTS §1; the packet file [`CRWD-004.md`](./CRWD-004.md) is a completion record written after the code)

| Field | Value | Note |
| --- | --- | --- |
| Branch | `task/CRWD-004-legible-crowd` | AGENTS §1 |
| Cut from | **`origin/main` at `6e56547`** — `Merge pull request #86 from dcaulton/task/PRNK-005-visible-prank-effect`, `origin/main`'s tip at cut time | PRNK-005's row said "`CRWD-004` has not started, so *the flash and the crowd watched being raised in one browser session* still waits on that row" — that dependency is now this row, and this row is the fourth of the wave's five |
| Base verification | `git merge-base origin/main HEAD` = **`6e565477da4ed74ac6f1515a999c4317d3243d10`** = `origin/main`, and `git log --oneline origin/main..HEAD` is this row's commits and nothing else | PRNK-005's caveat still holds and is worse here: **local `main` is stale at `9505924` (PR #82), `[origin/main: behind 19]`**, so `git diff --name-only main...HEAD` walks back to #82 and is **not** the PR's diff. The no-touch list below is `git diff --name-status origin/main...HEAD`, which is what GitHub shows |
| Code commit | **`250106c`** `feat(web): word the crowd's three zeroes apart, and prove the count is drawn [CRWD-004]` | 5 files, +628/−45; the branch's **only** code commit |
| Docs commit | this record, [`CRWD-004.md`](./CRWD-004.md) and the tracker row | AGENTS §3 |
| Remote | **pushed** — `git push -u origin task/CRWD-004-legible-crowd`; `git status -sb` shows the branch tracking its own remote branch, clean | AGENTS §1 step 4 |
| PR | **not opened** — no `gh` CLI, no `GITHUB_TOKEN`; compare link and finished body handed over | AGENTS §1 "Known gap"; same for DEV-001, AUTH-004 and PRNK-005 |
| Branch | **open, not merged** | agents never merge their own (08:426) |
| Gate battery | all eight repo scripts on the committed tree — `test`, `test:integration`, `lint`, `typecheck`, `content:validate`, `assets:validate`, `build`, `test:e2e`, plus the two focused lanes | PRNK-005's set, re-run here; `docker:build` **not run** (no daemon, `deploy/**` untouched) |
| Deviations from owned paths | **declared — DEV-1** — `apps/web/src/boot.ts`, `apps/web/src/main.ts`, `test/crowd-boot-render.test.ts`; `apps/web/src/debug-panel.ts` **not** touched | the packet's owned list names `renderer-setup.ts`, "the debug panel crowd line (extends DEV-001)" and the two docs paths |
| No-touch clauses | all three held: nothing in `packages/content/json/**`, `packages/game-core/src/crowd/**` or `packages/shared/**` moved | the content gate (528 records unchanged) and the assets gate are the machine check |

The wave's fourth row is the one the sequence describes in the fewest words — *"Make it obvious whether the crowd system
has spawned anyone, and why it might be empty"* (`docs/ws7/01_sequence.md:164-165`) — and those few words hid the actual
defect. The sequence's own diagnosis is the sharpest line in the section: *"A zero can mean 'no route authored', 'route
authored but not yet spawned', or 'spawned but not drawn'"* (`:170-171`). The crowd had spent three packets reporting
**two integers** and asking whoever read them to do the diagnosis. A zone that authored no `crowd` block, a zone whose
arrival window had not opened, and a zone with a full crowd standing in it all reached a developer as either nothing at
all — CRWD-001 deliberately suppressed the whole `crowd:` segment when the zone populated nobody, so a zone with no crowd
had no row — or `crowd 0 of 0`, the string that reads as "a spawner ran and found nobody", which is precisely what
CRWD-001's own comment said it must not imply. Two zeroes are different facts about different subsystems, and one pair of
numbers cannot tell them apart.

So the wording the sequence prescribed at `:175-177` is implemented literally — `crowd: none authored` (this row names
the zone as well, since a stage that is empty should say which), `crowd: 0 of 6 (waiting)`, `crowd: 2 of 6` — and the
packet's third reading, *"spawned but not drawn"*, is what the chip is for.

The fix is therefore **one rule and one wording**, and the interesting half is where each fact is allowed to come from.
`CrowdSystem#snapshot()` can never answer "was a crowd ever authored": its `target` is `0` for *nobody wanted* and `0`
for *nobody authored*, and it has no word for the zone. So `boot.ts` answers that from `crowdSource !== null` — the
block it resolved off the active zone record — and hands the verdict, not the raw pair, to the surfaces. The wording
lives in `apps/web/src/renderer-setup.ts`, which is where this repository keeps "what the shell says about what it drew"
(AUTH-004's authority table is the neighbour two functions down), and the overlay segment, the DEV panel's status row and
the new chip all print the one string. The packet's second clause — a non-zero count corresponding to a visible entity —
is the reason there is a chip at all: the row's `K` is `snapshot().live` **verbatim**, because a panel that quietly
substituted the renderer's tally for the sim's would be the same fault wearing a different coat, while the chip's claim
comes from `crowdDrawnCount`, the length of the very descriptor array the `createOrUpdateEntity` loop was built from. Two
surfaces, two sources, and `crowdCueState` is the function that refuses to let them agree silently: a `present` verdict
with nothing drawn is the red `missing` chip, and it prints `crowd ×0 of 4` so the size of the disagreement is on screen
rather than in a console.

### What the gates measured, on the committed tree

| Gate | Result | Note |
| --- | --- | --- |
| **full e2e** | **26 passed (1.9 m), exit 0** | the browser lane DEV-001 opened and AUTH-004 widened; **no crowd spec**, so the exit gate's second half (`docs/ws7/01_sequence.md:189-190`, "asserted in a test **or** observable in the panel") is met by the test alone and the browser half of that OR is what **F-4** leaves open |
| focused unit | **2 files / 201 passed, exit 0** | `renderer-setup.test.ts` **94** (AUTH-004's 74 + this row's **20**) and `boot.test.ts` **107**, the latter green with **zero assertions edited** |
| full unit | **98 files / 2,370 tests, exit 0** | PRNK-005's 98 / 2,350 plus **+20**, in no new file, no other case moved |
| focused integration | **1 file / 8, exit 0** | `test/crowd-boot-render.test.ts`: CRWD-001's 4 + CRWD-003's 2 + this row's 2 |
| full integration | **24 files / 163, exit 0** | PRNK-005's 24 / 161 plus 2 |
| `eslint .` | **exit 0** | no warning either |
| typecheck | **exit 0** | every workspace project's `tsc --noEmit` plus root `tsconfig.tests.json`, which is the project that compiles the new integration cases |
| `content:validate` | **exit 0** — 16 files, **528 records**, 0 errors, 3 warnings | the same three inherited `vfx.*` / `item.bottle_rocket` warnings; record count unmoved is the machine check on "no new crowd members" |
| `assets:validate` | **exit 0** — 1 manifest, 5 entries, 0 errors | untouched lane |
| web `build` | **exit 0** — `✓ built in 5.86s` | only the inherited 500 kB chunk warning |
| `docker:build` | **not run** | no daemon on this box, `deploy/**` untouched |

### What this row leaves to whom

| Left | To whom | Why |
| --- | --- | --- |
| The PR | the human — compare link and finished body handed over | no `gh`, no token (AGENTS §1), and agents never merge their own (08:426) |
| **F-4**, the human `?debug=1` watch of grey → amber → green | the human, in the same session PRNK-005 asked for | the browser suite passes with the chip mounted on every page and no spec asserting it; `#crowd-cue` is a new element nothing in `e2e/` looks at, so a regression that never mounts the chip is invisible there, and only a person can see the colour cross |
| **F-1**, `RendererHandle#countEntities(prefix)` | Architecture | a renderer read-back is a seam across Architecture-owned code, and D-813 says a missing seam becomes a packet, not a quiet reach into a foreign module; until then the chip is honestly labelled "what the shell handed the renderer" |
| **F-6**, the `waiting` chip is never rendered in a boot case | Architecture if a browser pass says it should | no fixture in `test/` boots a zone whose arrival window is still closed at the first painted frame, so amber lives only in unit cases; whether it is ever visible depends on where frame one lands inside the window |
| **F-5**, the crowd `members` array is unbounded | the crowd lane (CRWD-005) | the row string is fine (`distinctBodyCount`/`bumps`); the payload grows with the crowd and is copied every frame |
| **F-8**, the cue's two halves have different owners — the DOM node `main.ts` mounts, the text `renderer-setup.ts` writes | the panel lane, if it ever owns `apps/web/src/main.ts` | mount idempotency, `aria-hidden`, stacking and offset live in a file that does not know the cue exists; DEV-001's record already notes it owns `debug-panel.ts` / `main.ts` and has not taken the shell |
| **F-8**, the tracker's DEV-001 / AUTH-004 / PRNK-005 rows still read "PR **not opened**" while `origin/main` now carries merges **#84**, **#85** and **#86** | a CLEAN row — flagged, not fixed (08:388) | this row owns only its own tracker line; the three above it are someone else's paperwork, and AGENTS §2 says a finding gets flagged rather than folded into a diff that happens to notice it |
| `main` being 19 commits stale on this box | the human | PRNK-005 noticed 16; every row cut from `origin/main` since #82 is ahead of the local branch, and a PR base or a `main...HEAD` diff taken from `main` misleads |

This row's shape is unusual for a debug-surface packet: most of its care went into *not* letting the surfaces agree with
each other. AUTH-004 learned that lesson for the referee and this row inherited it — three surfaces that each call
`handle.crowd.snapshot()` and re-word it locally will be subtly different by next week, and the crowd's history proves the
readers cannot reconstruct the missing fact themselves. So there is one string, and it has an owner: `debugCrowdStatus()`
so the panel cannot improvise, `crowdPresenceLine()` so the chip cannot, and `crowdDrawnCount` so the chip at least
answers for something it can prove. The packet asked for legibility; what it got, plus the words, is a disagreement
detector — the crowd's `K` is the sim's, the chip's `N` is the renderer's, and the moment they part, the cue goes red and
says so out loud. **F-4** is the one clause this row cannot close from a terminal: the exit gate's OR
(`docs/ws7/01_sequence.md:189-190`) is satisfied by the integration assertion, so nothing here is *blocked*, but nobody
has stood in front of a browser and watched the crowd go grey → amber → green, and a debug surface nobody has read on the
screen it is meant for is a claim, not a fact.

## VIS-001 — the shell finally asks whether the bytes are there, and learns that "I don't know" is not "no" (branch `task/VIS-001-prefer-gltf-when-present`, cut from **`main` at `5ab330b`**, 2026-12-31)

| Field | Value | Note |
| --- | --- | --- |
| Branch | `task/VIS-001-prefer-gltf-when-present` | AGENTS §1 |
| Cut from | **`main` at `5ab330b`** — `Merge pull request #87 from dcaulton/task/CRWD-004-legible-crowd`, and `origin/main`'s tip at cut time | For the first row in four, `main` was **not** stale here: `git rev-parse HEAD main origin/main` printed the same SHA three times before the first commit, so CRWD-004's F-8 does not apply to this row |
| Base verification | `git merge-base main HEAD` = `5ab330b`; `git log --oneline main..HEAD` is this row's two commits and nothing else | PR base is plain `main`; nothing stacks on an unmerged branch |
| Code commit | **`c014732`** `feat(web): choose the character draw route at the boot seam [VIS-001]` | 4 files, +780/−18; the branch's **only** code commit |
| Docs commit | **`ba62142`** `docs(VIS-001): verification record, findings and the wave 7 row [VIS-001]` — [`VIS-001.md`](./VIS-001.md), the tracker row and the scorecard row; this log row lands one commit later on the same branch | AGENTS §3 |
| Remote | **pushed** — `git push -u origin task/VIS-001-prefer-gltf-when-present`, new branch, clean tree | AGENTS §1 step 4 |
| PR | **not opened** — no `gh` CLI, no `GITHUB_TOKEN`; compare link and finished body handed over | AGENTS §1 "Known gap"; same for DEV-001, AUTH-004, PRNK-005, CRWD-004 |
| Branch | **open, not merged** | agents never merge their own (08:426) |
| Gate battery | all eight repo scripts on the committed tree — `lint`, `typecheck`, `test`, `test:integration`, `content:validate`, `assets:validate`, `build`, `test:e2e` — plus the focused unit and integration pairs | `pnpm` **is** installed on this box (`~/.local/share/pnpm/bin`); an earlier note this session said it was not, and was wrong |
| Deviations from owned paths | **declared — DEV-1…DEV-4** — see the packet file; the moved non-owned file is `docs/STATE_OF_THE_GAME.md` | `draws:` is a new segment rather than an extension of `chars:`; RNDR-005's asset-source default moves from `createRendererAdapter` into `boot()` |
| No-touch clauses | all five held — nothing in `assets/characters/**`, `tools/charpipe/**`, `packages/content/json/characters/**`, `packages/shared/**` or `packages/render-three/**` appears in `git diff --name-only main...HEAD` | `packages/render-three` is where labels get collected but never drawn (F-5), which this row deliberately did not "fix" with a one-line read |

The packet is four lines long (`docs/packets/VIS-001.md`) and reads as the easiest row in Wave 7: *when a character
asset resolves, render the glTF; label the capsule as an explicit fallback; do not author new models.* Its falsifier is
equally short — a served `.glb`, an entity that is still a capsule, and a panel that says nothing about why. What made
it not-easy is that the sentence has no subject. *Who* resolves? Before this row, nobody in the shell did: `boot()`
handed `characterAssetSource` to the renderer, the renderer tried to fetch, and only after that failure did
`renderer-setup.ts` decide anything. The shell therefore could not have drawn a labelled fallback on the strength of
"the asset isn't there", because the only thing that knew that was already two layers downstream — and its answer
arrived as a `character-visuals:*` degradation record, which is a report about a body, not a choice of body.

So the row's real content is a **seam**, and the seam had one hazard worth more care than the whole feature: the
difference between *"the bytes are not served"* and *"nobody could tell me"*. A `characterAssetSource` that rejects —
which is every node test that never stubbed a `.glb`, every dev server started from a checkout with no built assets,
every wrong base url — looks exactly like a deployment with no characters if the code treats "the question failed" as
"the answer was no". Getting that backwards produces the packet's own falsifier with better manners: a capsule where a
served model should be, and a confident panel line saying the deployment shipped none. Three readings were therefore
made explicit rather than two: `served` → glTF, `absent` → labelled capsule plus the report, `unknown` → **stay on the
glTF route** and let the renderer's existing, more specific fallback answer speak for itself.

The shell asks about **two bodies and nobody else's** — the bound player, and the boot zone's patrol authority — because
those are the two it writes a frame for itself. That restriction is what keeps this row out of CRWD-005's way: the
crowd's bodies are decided inside the zone renderer, and a shell that started probing `crowd.*` ids would own a route it
cannot see the consequences of. Asking the source the *same object* the renderer loads from is the other half of the
seam being real: `boot()` resolves `characterAssetSource` once and passes that instance into `createRendererAdapter`, so
the probe and the loader share one cache. Two `httpCharacterAssetSource` builds on one base url would have meant two
GETs per body and, worse, a verdict the renderer might not reach.

What the decision is allowed to change is narrower than the decision itself. A patrol authority whose bytes are absent
still occupies its plan point, still carries its entity id, and is still the one authority the zone has — the fallback
swaps the primitive and nothing identity-bearing, which is D-748 stated at the place it is easiest to violate. The one
physical wrinkle is that the two routes do not share an origin convention: a glTF hangs its whole body *below* its
transform (P5-3), a built capsule is centred on its own. So `patrolCharacterRenderEntity` lifts the fallback by
`CHARACTER_FALLBACK_CAPSULE.height / 2`, read off the shape actually being drawn, and the glTF route keeps the ground
point untouched. The crowd's placeholder already made the same correction; now both say it with the same constant,
which is why `playerRenderEntity`'s inline capsule became `CHARACTER_FALLBACK_CAPSULE` instead of being copied.

Legibility got its own segment rather than a paragraph inside `chars:`. `chars:` is the renderer's ledger and exists
only when the renderer answers; VIS-001's choice is the shell's and has to survive a mock adapter or a disposed backend,
so `characterVisualLine(notes)` produces one wording used twice — the `draws:` overlay segment, placed ahead of
`audio:`/`input:` for INP-001's slice reason, and the `character-draw:<entityId>` degradation records. Two kinds of
"not there" stay two kinds in that string: `player no character record` is PLY-005's pack fault and the boot stage
already says it once in its `character-binding:` line, so `characterDrawNotes()` does not repeat it;
`char.srey capsule (char.srey not served)` is the deployment's, and is the sentence that has to appear.

| Gate, on the final tree | Result | Note |
| --- | --- | --- |
| `pnpm lint` | exit **0** | `eslint .` |
| `pnpm typecheck` | exit **0** | 16 workspace projects + `tsconfig.tests.json`; the first run's `packages/shared Failed 1` had **zero diagnostics** behind it — SIGHUP from terminal turnover, disproved by a direct `tsc --noEmit -p packages/shared/tsconfig.json` at exit 0 and a clean re-run |
| Focused unit | **2 files / 217 passed** | `renderer-setup.test.ts` 101 (94 inherited + 7) · `boot.test.ts` 116 (107 inherited green, zero assertions edited, + 9) |
| `pnpm test` | **98 files / 2,386 passed** | CRWD-004's 98 / 2,370 plus **+16**, no new file, no other case moved |
| Focused integration | **3 files / 23 passed** | patrol-boot-render, character-binding-boot, crowd-boot-render — the three that could notice a route change, all unmodified |
| `pnpm test:integration` | **24 files / 163 passed** | unchanged from CRWD-004's number |
| `pnpm content:validate` | exit **0** | 16 files / 528 records / 0 errors / 3 warnings, the inherited `vfx.*` / `item.bottle_rocket` trio |
| `pnpm assets:validate` | exit **0** | 1 manifest / 5 entries / 0 errors — nothing under `assets/characters/**` moved |
| `pnpm build` | exit **0** | `✓ built in 1.97s` |
| `pnpm test:e2e` | **26 passed (1.9 m)** | five specs, including "an unreachable character tree names every bound character instead of falling back silently", "a page that cannot fetch the character models loses those pixels, and keeps running" and "the fallback is named on screen, not merely counted" — the three most likely to notice a route chosen at a new seam |
| `pnpm docker:build` | **not run** | no daemon, `deploy/**` untouched |



| Item | Owner | Note |
| --- | --- | --- |
| The PR | the human — compare link and finished body handed over | no `gh`, no token (AGENTS §1), and agents never merge their own (08:426) |
| **F-4**, the human `?debug=1` watch of the `draws:` line | the human, in the same sessions CRWD-004's F-4 and PRNK-005's F-4 asked for | all 26 browser cases pass with the probe firing on every booting page, and **none of them reads `draws:`**. "Legible on the panel" currently rests on jsdom assertions, and screenshots are not attachable by an agent (08:178) |
| **F-5**, `debugLabel` has no sprite pipeline | Architecture / render lane | `packages/render-three/src/render-three.ts:1073` collects labels that nothing draws, so "labelled capsule" is a descriptor field plus the overlay sentence, not text in the scene. The packet's no-touch clause on `packages/render-three/**` is why this row flagged rather than fixed |
| **F-1**, the verdict cache is never invalidated | Architecture, if assets ever stop being static | fine under D-736 (a static served tree); if assets become hot-swappable a body stays a capsule after its `.glb` lands |
| **F-3**, crowd bodies are outside `draws:` by design | the crowd lane (CRWD-005) | a `crowd.*` body that stops being served is visible only through `chars:` and `character-visuals:*`. If CRWD-005 wants a shell-side route it needs its own seam — flagged, not decided (08:388) |
| **F-2**, `unknown` routes to the renderer's fallback | nobody — by design | a *broken* deployment (500s, wrong base url) surfaces through `character-visuals:*` rather than a `character-draw:` line; the two channels have to be read together to tell "absent" from "broken" |

This row is small, and the interesting thing about it is what it refused to conclude. The tempting implementation was
`assetSource.load(id)` returning null → capsule, which is one branch and passes every test that stubs a source; it is
also the implementation that turns a misconfigured base url into a hallway full of confident capsules. Keeping the
"could not ask" case on the glTF route costs nothing observable on a healthy deployment and buys the one thing the
falsifier actually forbids — a served model quietly rendered as a placeholder. The second refusal matters for the
wave's tidiness rather than its correctness: `draws:` is a *new* overlay segment, and a reviewer who prefers it folded
into `chars:` should say so, because the alternative is one segment with two owners — the renderer's ledger and the
shell's pre-render decision, agreeing by luck. The packet asked for a preference and a label; what it got, plus the
words, is a seam where the shell owns a choice it previously delegated, and a sentence that can tell you whether the
pack, the deployment, or the test harness is the one that has no character. **F-4** is the clause a terminal cannot
close: nobody has watched `draws: player glTF · char.<name> glTF` appear on a real panel and then watched the sentence —
not the count — change when the base url breaks.

## CUT-003 — the catch finally proves itself against a real machine, and the proof shows the machine was never wired into the game (branch `task/CUT-003-reliable-catch-busted`, cut from **`origin/main` at `b8d4fbc`** — PRNK-006's merge, PR **#91**, the remote's tip at cut time, so nothing here stacks on an unmerged branch and the PR base is plain **`main`**; this checkout's local `main` lags one merge behind at `54681ce`, `AUTH-005`'s merge PR #90; code at **`2b856da`** (4 files, +476/−10), the branch's only code commit, plus these records; committed and **pushed**, PR **not opened** — no `gh` CLI and no `GITHUB_TOKEN` on this box, so the compare link and the finished body are the hand-over, AGENTS §1; the packet file [`CUT-003.md`](./CUT-003.md) is a completion record written after the code)

| Field | Value | Note |
| --- | --- | --- |
| Branch | `task/CUT-003-reliable-catch-busted` | AGENTS §1 |
| Cut from | **`origin/main` at `b8d4fbc`** — `Merge pull request #91 from dcaulton/task/PRNK-006-alarm-authority-reaction`, the remote's tip at cut time | `git merge-base --is-ancestor origin/main HEAD` says yes and `git merge-base origin/main HEAD` equals `b8d4fbc`. This checkout's **local** `main` sits one merge behind at `54681ce` (`AUTH-005`, PR #90), so the seven-path diff is taken against `b8d4fbc` / `origin/main` — against the stale local ref it would also list `PRNK-006`'s `boot.ts`, `prank-authority-link.ts` and packet file, which this row did not touch |
| Code commit | **`2b856da`** `feat(web): carry the BUSTED card promise and prove the catch seam [CUT-003]` | 4 files, +476/−10; the branch's **only** code commit |
| Docs commit | these records — [`CUT-003.md`](./CUT-003.md) as a completion record, the tracker row, and this log row | AGENTS §3 |
| Remote | **pushed** — `git push -u origin task/CUT-003-reliable-catch-busted` | AGENTS §1 step 4 |
| PR | **not opened** — no `gh` CLI, no `GITHUB_TOKEN`; compare link and finished body handed over | AGENTS §1 "Known gap" |
| Wave position | row 3, after `AUTH-005` (row 1, PR #90) and `PRNK-006` (row 2, PR #91), both merged | Nothing here re-implements a neighbour: `git diff --quiet b8d4fbc HEAD -- apps/web/src/cutscene-trigger.ts` is empty and that file already carried `PAUSE_CATCH` (`:33`) and the `busted.started` subscription at the base — they are `CUT-002`'s, which is precisely why this row's deliverable is evidence rather than wiring. `git diff --name-only origin/main...HEAD` is exactly the seven paths in the packet record's no-touch table |
| This log file | at the base blob — `git show b8d4fbc:docs/packets/LOG.md` — `grep -c AUTH-005` and `grep -c PRNK-006` are both **0**, and the newest entry before this one is `## VIS-001` at line 2596 | Wave 8's two merged rows never landed here; this row writes the entry for itself and reconstructs neither (packet Notes 9) |
| Deviations from owned paths | **declared — DEV-1…DEV-4** | see the packet record; `docs/packets/LOG.md` joins the paperwork by repo convention, not by an issued Wave 8 file list |

The packet is a handful of lines, and on the day it was written it read as the cheapest row in the wave: *a catch requests
`cutscene.pause_catch`; the sim is paused for its whole run; Skip resumes it.* Every one of those three clauses already had a
line of code behind it — `cutscene-trigger.ts:33` names the beat and `:56` subscribes `busted.started` to it, `boot.ts:1444`
wires that subscription into the booted app, the manager's `simulationPaused` (`packages/cutscene/src/manager.ts:170`)
freezes the world through `createSimulationGate` (`boot.ts:2237`), and `cutscene-screen.ts:134-144` raises the card and drops
it. So the honest content of this row is not a feature. It is two things the packet asked for by name and the repository did
not have: a **card that carries its own promise** — the card is the only signal a player gets that the world stopped, and it
said `BUSTED` over nothing — and a **test that uses the real thing**, because the Exit gate is the sentence "a test drives
`catchTarget()` and asserts the cutscene starts before the next rendered frame", and every test in the tree before this one
drove the seam by hand.

The copy is a `busted` heading with `SIM PAUSED` stacked over `SKIP TO RESUME`, and the interesting half is *how a newline
survives getting there*. `textContent` was already what the card wrote, so the break is a `\n` in `CARD_HINT_LINES`
(`cutscene-screen.ts:64`) plus one symmetric inline write, `whiteSpace: "pre-line"` when the card shows and `"normal"` when it
hides (`:140`/`:143`), reached through a new optional `whiteSpace` member on the element port's `style` (`:83`). A CSS-only
fix was the obvious move and was rejected on the record: the card's rule `.cutscene-overlay` (`styles.css:292`) declares no
`white-space` and nothing above it does either — the three declarations in that region belong to the debug panel (`normal` at
`:97`, `pre-wrap` at `:127` and `:203`) — so the card starts at the CSS initial `normal`, where the newline collapses into one
long sentence at `700 clamp(2rem, 9vw, 6rem)/1`. The layer's own header comment (`styles.css:262-276`) already treats inline
writes by this module as the design ("`.cutscene-fade` opacity is set inline by the module"), and `styles.css` is exactly the
file DEV-001 had to reach outside its own list to move the panel for F-1. The rejected alternative, widening
`data-panel-asset` to `busted busted-card`, was rejected because that attribute is a hook tests pin to exactly `busted` in
three places, and because two classes is two owners for one card's identity.

The integration file is the row's substance: `test/catch-starts-busted-cutscene.test.ts`, **355 lines / 3 cases**, driving
`boot()` in jsdom with the real DOM and the real bus plus **one real `createAuthorityStateMachine()`** — no manager handle, so
the only way in is the seam. Its control case is the load-bearing one: nothing may self-request, and the proof has to be
structural rather than a timing gap, since the manager's `request()` is synchronous and an arrival-based assertion could be
beaten by scheduling — so the test asserts `listenerCount("busted.started") === 1`, that the single listener belongs to the
trigger subscription, and that the cutscene was **already `playing` before the next rendered frame**.

The catch case then lets the machine's own `tick()` walk patrol → investigate → chase → catch and emits the beat before the
next `renderFrame()`, with the payload still intact (`{ reason: "caught by char.test.hall_monitor", durationMs: 30_000 }`),
and the Skip case has to prove the machine's `idle` phase resumes the loop *rather than re-requesting the beat* —
`state "idle"`, `simulationPaused === false`, a hidden card and veil, and `pump(20)` yielding exactly 20 more fixed steps with
nothing buffered. That last clause is where CUT-002's F-1 lives: `boot.ts:2099`'s own comment says the BUSTED and end-of-shift
sequences "are not constructed by this shell", and the shell hands the manager a `clockRateHz` that does not pass through the
gate, so an early `resumeGame()` mid-beat could replay buffered steps. It is pinned here, in the one file that holds both sides
of the seam at once.

| Gate | Result | Note — measured on the code tree `2b856da` unless the note names a docs tree |
| --- | --- | --- |
| Focused unit | **2 files / 15 passed** | `cutscene-screen.test.ts` **10** (the 8 before this row plus its 2) · `cutscene-trigger.test.ts` **5**, unmodified |
| `pnpm test` | **100 files / 2,421 passed** | green on the code tree `2b856da` and green again on every docs tree since (`Duration 2.71s` at `75f8b1e`, `3.24s` at `3cffc19`, `6.43s` at `214df6a`, `2.93s` at `7e6ed4f`); the base tree was not re-measured, and the last number recorded in this file is VIS-001's 98 / 2,386 |
| Focused integration | **2 files / 10 passed** | `catch-starts-busted-cutscene.test.ts` **3** (new) · `cutscene-pause-catch.test.ts` **7**, CUT-002's, unmodified in case count |
| `pnpm test:integration` | **26 files / 172 passed** | green on the code tree and green again on every docs tree since (`4.38s` at `214df6a`, `2.15s` at `7e6ed4f`); this row's delta is the new file's 3; VIS-001 recorded 24 / 163 |
| `pnpm lint` | exit **0** | `eslint .`; exit 0 again at `214df6a` and at `7e6ed4f` |
| `pnpm typecheck` / `pnpm typecheck:root` | both exit **0** | the root project is the only place the new root-level test file is typechecked; exit 0 again at `214df6a` and at `7e6ed4f` |
| `pnpm content:validate` | exit **0** | 16 files / 528 records / 0 errors, the inherited `vfx.steam_burst` / `vfx.stink_cloud` / `item.bottle_rocket` warnings; `pause_catch` untouched, and its authored waits total **3.2 s** (`pause_catch.json:11-13`) |
| `pnpm assets:validate` | exit **0** | 1 manifest / 5 entries / 0 errors |
| `pnpm build` | exit **0** | `✓ built in 4.48s` on the code tree, `2.10s` at `214df6a`, `5.88s` at `7e6ed4f`; the inherited >500 kB chunk warning untouched |
| `e2e/smoke.spec.ts` | **8 passed** | green on the code tree (13.5s), re-run green at `75f8b1e` (20.6s), at `214df6a` (17.3s) and at `7e6ed4f` (14.3s), including `:779` "a cutscene freezes the simulation, and a real click on the HUD skip button resumes it" |
| `e2e/visual-smoke` + `character-assets` + `designer-smoke` | **17 passed (1.7m)** | green again at `214df6a` (1.7m) and at `7e6ed4f` (1.8m); the card's new copy sits under the veil those specs shoot |
| `pnpm test:e2e` → `playwright test` (the whole suite) | **26 passed (2.0m)**, exit **0** | taken at `7e6ed4f`; the only invocation in this row's evidence that reaches `e2e/audio-gate.spec.ts`, which the two focused Playwright rows above skip. Two earlier invocations of this same command on this same tree ran concurrently and one reported 2 `visual-smoke` failures, both `ENOENT` writing trace/screencast files into the shared `artifacts/playwright` directory during `context.close()`; both cases pass uncontended, and neither failure names product code — recorded rather than quietly kept |
| `pnpm docker:build` | **not run** | no `deploy/**` or build config in the diff |

| Item | Owner | Note |
| --- | --- | --- |
| **The blocker** — `createAuthorityStateMachine()` is constructed nowhere in product code | **a decision Stream A has to make before any row can take it** | `catchTarget()` (`state-machine.ts:522`, sole publisher of `busted.started` at `:530`, called only by the machine's own `tick()` at `:495`) has no production caller, so **no browser session can be caught**; `boot.ts:2099` says so, and every browser test fakes the cause (`e2e/smoke.spec.ts` uses `__RBR2_CUTSCENE__.request`, `e2e/chase-barks.spec.ts:107` hand-calls `catchTarget`). Both routes run through `apps/web/src/boot.ts`, a shared surface, and `cutscene-trigger.ts` is in no issued file list in `docs/ws8/01_sequence.md` — flagged, not decided (08:388) |
| `LOOP-001`, the only open row downstream that touches the seam | Stream A, before its gate is rewritten | `docs/ws8/01_sequence.md:116-121` specifies its button as the thing that **emits** the catch/BUSTED signal, so `LOOP-001` cannot also be the row that closes this |
| The clock disagreement | Stream A + content, via a change request | the beat carries 3.2 s of authored waits and the machine's clock is `BUSTED_SEQUENCE_SECONDS = 30` (`packages/game-core/src/authorities/tuning.ts:26`); `durationMs` crosses the seam with nothing reading it — `cutscene-trigger.ts` forwards it, the manager ignores it, and `BustedEffect.durationMs` is never read by `prank-authority-link.ts` or the debug rows |
| D-312's partial post-BUSTED reset | the loop wave | `north_entrance.json:209` clears the player's heat on the zone's catch hook, so the caught heat survives the card — but a browser never reaches the card, which is why this reads as a discrepancy and not a bug today |
| The PR | the human — compare link and finished body handed over | no `gh`, no token (AGENTS §1), and agents never merge their own (08:426) |

This row's value is a claim the repository could not previously make: the BUSTED seam works, end to end, against the real
authority machine, with the card and the freeze and the resume all asserted in one file. What it costs the wave is a sentence
nobody wanted to write — the seam is proven and still unreachable, because nothing in `apps/` builds an authority machine. A
green test suite and a browser where the player cannot be caught are both true at once, and the tests are the reason nobody
noticed: three specs drive the seam by hand and one browser spec asks the manager directly. Whoever resolves the blocker owns
`boot.ts` and owes a change request; this row deliberately did not, because a packet with four owned files that starts
constructing authorities in the shell would be a different packet wearing this one's number.

