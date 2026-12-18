# Packet tracker

Working index for the Wave 1 packet sequence in
[`docs/context/08_AGENT_WORKFLOW.md`](docs/context/08_AGENT_WORKFLOW.md)
(lines 391-410). Context docs are read-only for agents (08 line 417), so
this file is the mutable execution state that lives outside them.

**Current packet:** `CHRP-004` — **IN REVIEW** as `task/CHRP-004-mobile-readiness-constants` (branched from trunk at
`066fea7`, DSGN-002's merge; the PR still has to be opened from a box with `gh` — write-up, five deviations, five
findings and the Wave 2 close-out in [`docs/packets/CHRP-004.md`](docs/packets/CHRP-004.md)).
`CHARACTER_TIER_BUDGET` is one row per quality tier (`high | medium | low`, the key `QUALITY_DPR_CAP` already owns)
with the six fields the packet names: the two desktop rows cite 06:394's 24 / 16, and the mobile row is a **Q7
proposal** that carries `proposal: true` so nobody mistakes it for canon. This is Wave 2's last unclaimed row, so
with it **Wave 2 is complete at v0.1 scope**. Two things the row is *not*: mobile support (09:14 / D-908 — nothing
here runs, and two guard tests exist to keep it that way), and a renderer policy — the caps are data for the
workstream that spawns NPCs, because 07:190 does not let the renderer decide cast size. It borrows one Renderer path
(08:82) and this PR is where that sign-off is asked for; `packages/render-three/src/index.ts` was deliberately left
alone, which is what makes "not in the web bundle" structural rather than a tree-shaking hope.

**Reconciled by CHRP-004 from `git log` (not asserted):** `ARCH-003` — PR #27 (`60475d3`, trunk); `DSGN-001` —
PR #28 (`1b0a0b0`); `DSGN-002` — PR #29 (`066fea7`, trunk). The paragraph this replaces had all three still IN
REVIEW two and three merges after they landed, and ARCH-003's "must not be self-merged" condition is discharged:
a human merged it. Its findings F-1–F-3 stand as written — including F-3, the slot/morph vocabularies that now
exist in three places with nothing in CI comparing them.

**Reconciled by ARCH-003 from `git log` (not asserted):** `CHAR-004` — PR #24
(`8f428d9`); `CHRP-003` — PR #25 (`862dd07`); `RNDR-002` — PR #26 (`b9bd011`, trunk). The paragraph this replaces
had CHAR-004 still reading IN REVIEW two merges after it landed; its own row and gate numbers are unchanged and
still correct, and `docs/packets/RNDR-002.md` carries its delivery note (it recorded `46 files / 1050 tests`,
`6/39` integration, `7/7` e2e, `gltf-loader` 47.05 kB, app chunk 831.84 kB — the baseline ARCH-003 is measured
against).

Batch B and C are complete and Batch D/E have run: `CHAR-003` PR #21 (`8f94818`), `CHRP-001` PR #22 (`fd3148f`),
`CHRP-002` PR #23 (`ddae2b5`). `CHAR-002` (PR #20, `b357b7b`) is what made W2-2–W2-4 and W2-6 claimable —
`definitions.prefab` and its six companion definitions exist, `char.roger` carries a named-tier prefab, and the two
cross-array rules JSON Schema cannot state live in `pack.test.ts`.

**Merged since this file was last reconciled (read from `git log`, not asserted):** `DEPLOY-001` — PR #18
(`9ffe79d`). Wave 1's last "not built" row is now built: `deploy/docker/Dockerfile`,
`deploy/docker/nginx.conf`, `deploy/k8s/base` + `overlays/{prod,local}` and the `docker:build` gate all exist
on `main`, and the image was watched serving the app to Chrome 159 with 0 CSP violations and a DOM
byte-identical to `vite preview`. What it is *not* is deployed: no CD job was added (07:489), and three
values only the operator can confirm — the registry the cluster can pull, the ingress class, the TLS issuer —
remain open at the top of [`deploy/README.md`](deploy/README.md). Findings, including the CSP rule that would
have silently stripped the HUD's styling in production, are in
[`docs/packets/DEPLOY-001.md`](docs/packets/DEPLOY-001.md). Also merged: `SMOKE-001`'s close-out (PR #17) and
the Wave 2 plan (`plan/WS2-character-pipeline`, PR #19), which is where the table below came from.

**Merged since, written up in their own files:** `SMOKE-001` (PR #16, `f9430bc`) made
08:446 ("Playwright smoke passes on WebGL2 fallback") a fact instead of a skip record: `pnpm test:e2e` now runs
7 Playwright tests against `vite preview` over the built `apps/web/dist`, on the host's Chrome with ANGLE
SwiftShader, one worker and no retries, and `e2e` / `test:e2e` are gone from `tools/ci/skip-gate.mjs` for good.
What the harness rationale, the two flag discoveries,
findings **F-1** (the shipped zone blockout carries no colliders, so the world holds exactly one body and Roger
free-falls through the floor), **F-2** (the page had no icon; Chrome's `/favicon.ico` 404 read as a broken boot,
fixed with an inline `data:,` link) and **F-3** (no score system exists, so the HUD score stays 0), and the
deliberate coverage gaps — no walking Roger, no pulling a prank, because `packages/input` is a two-const stub and
boot's loop registers only physics, heat and the cutscene gate — are all written up in
[`docs/packets/SMOKE-001.md`](docs/packets/SMOKE-001.md) and annotated on the run itself rather than recorded as
skips. Post-merge the gate was re-run on `main` and CI run #33 is green on the merge commit.

**Recently merged, written up in their own files:** `CUT-001` (PR #15, `c3b9074`) — the manager, the pause
gate and `cutscene.class_bored`, closing UI-001's unconnected `onSkipRequest`; `UI-001` (PR #14, `26dd31d`)
— the notebook HUD as real DOM behind `createDomSurface`; `PRNK-001` (PR #13, `0dac915`) — the five-stage
executor and its two prank records, whose open hands are filed as XWR-1 (no score system, so `points.base`
stays provisional), XWR-2 (nothing in `apps/web` constructs `createPrankExecutor`, so no prank fires in the
running game) and XWR-3 (no active-zone feed until WRLD-001), along with the eight `cue.` / `vfx.` / `bark.`
ids those records name and no record declares — 13 warnings that `pack.test.ts` carries as a named debt
ledger. Those three packets never updated this file, so they have no gate rows: nobody measured them on a
branch this tool could reach, and SMOKE-001 did not re-measure merged history to invent numbers for them.

**Previous packets:** `CHAR-002` — merged in PR #20 (`b357b7b`); the Wave 2 plan — merged in PR #19;
`DEPLOY-001` — merged in PR #18 (`9ffe79d`); SMOKE-001's close-out — merged in PR #17; `SMOKE-001` — merged
in PR #16 (`f9430bc`); `CUT-001` — merged in PR #15 (`c3b9074`); `UI-001` — merged in PR #14 (`26dd31d`); `PRNK-001` — merged in PR #13 (`0dac915`); `CHAR-001` — merged in PR #12 (`0aa29d8`); `CONTENT-002` — merged in PR #11 (`1e43a5c`); `CONTENT-001` — merged in PR #10 (`31a3efd`); `CORE-002` — merged in PR #9 (`88895b1`); `RNDR-001b` — merged in PR #8 (`e2eaabd`); `RNDR-001a` — merged in PR #7
(`7676f2a`); `CORE-001` — CORE-001b merged in PR #6 (`4319ce2`), CORE-001a merged in PR #5
(`6ce13b1`); `GRND-001b` — merged in PR #4 (`d835c0f`); `GRND-001` — merged in PR #3
(`4cc26a1`); `ARCH-002` — merged in PR #2 (`ac9ef90`); `ARCH-001` — merged in PR #1
(`932a3c7`). The twelve merged `task/*` branches that were still sitting on origin were deleted at SMOKE-001's
close-out (08:207), each one first confirmed an ancestor of `main` so nothing unmerged could go. The local
copies were kept for archaeology, which is why `git branch --list 'task/*'` now lists sixteen of them; drop
them with `git branch -D` whenever the human wants the noise gone. Three merged branches are back on origin
and owed the same treatment — `task/CHAR-002-prefab-parameter-schema`,
`task/DEPLOY-001-container-and-manifests` and `plan/WS2-character-pipeline` — plus this packet's own once its
PR merges.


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
| 13 | DEPLOY-001 | Dockerfile + nginx + k8s base with ingress redbulls-rampage.dcaulton.dev | ARCH-001 | **MERGED** (PR #18, `9ffe79d`; built and schema-validated locally, never applied to a cluster) |
| 14 | SMOKE-001 | Playwright smoke: boot in WebGL2, spawn, move, trigger a prank stub | GRND-001, RNDR-001, CORE-002, PRNK-001, UI-001 | **MERGED** (PR #16, `f9430bc`) |

Statuses above were reconciled with `git log` by SMOKE-001 at the human's request, because nine rows had
never been flipped: PRNK-001, UI-001 and CUT-001 merged without touching this table, and ARCH-002, GRND-001,
CORE-002, CONTENT-001, CONTENT-002 and CHAR-001 were still reading IN PROGRESS / QUEUED / DRAFTED long after
their PRs merged. Order and dependencies are untouched — that part stays the human's (08:410).

## Wave 2 — Character visual pipeline (WS2)

Proposed sequence for the character visual pipeline, planned in
[`docs/ws2/`](docs/ws2/README.md) and filed as packet skeletons in
`docs/packets/`. **Added at the human's request as planning input; sequencing after that stays the human's
(08:410).** Each packet is claimed by opening its own PR (08:415). **Every row below has now run: Wave 2 is complete
at v0.1 scope.** Batches A–F all landed — W2-1 (`CHAR-002`, PR #20), W2-2 (`CHAR-003`, PR #21), W2-4
(`CHRP-001`, PR #22), W2-5 (`CHRP-002`, PR #23), W2-3 (`CHAR-004`, PR #24), W2-8 (`CHRP-003`, PR #25 — committed
`.glb`s, `assets:validate` checked rather than skipping), W2-9 (`RNDR-002`, PR #26 — the renderer's glb path),
W2-0 (`ARCH-003`, PR #27), W2-6 (`DSGN-001`, PR #28), W2-7 (`DSGN-002`, PR #29) and W2-10 (`CHRP-004`, the row now
IN REVIEW at the bottom of this table). ARCH-003 was sequenced *ahead* of `RNDR-002` and landed after it, which is
legal here only because the field is optional (`docs/packets/ARCH-003.md` F-2 records what that ordering left for
the Renderer workstream); `DSGN-002` was stacked on `DSGN-001`'s branch while the app it extends was unmerged, and
both are trunk now. What Wave 2 leaves behind is post-v0.1 behaviour, not v0.1 code: the mobile deck
(`docs/ws2/mobile.md` M1–M8, all proposals), re-keying `CHARACTER_INSTANCE_CEILING` onto the new tier table
(`docs/packets/CHRP-004.md` F-2), the permanent designer browser test both designer packets declined (root
`playwright.config.ts` is outside either of their scopes), and XWR-4's unowned `packages/input`.

| # | Packet | Title | Workstream | Depends on | Status |
| --- | --- | --- | --- | --- | --- |
| W2-0 | ARCH-003 | `RenderEntity.visualState`: the shared channel for character look (closes XWR-1) | **Architecture / App Boot** | — | **MERGED** (PR #27, `60475d3`. Sequenced ahead of RNDR-002, landed after it — see above; its do-not-self-merge condition is discharged) |
| W2-1 | CHAR-002 | `prefab` parameter schema v1 (`definitions.prefab`) + optional `prefab` on the char record | Characters / Models | — | **MERGED** (PR #20, `b357b7b`) |
| W2-2 | CHAR-003 | Roger named-tier prefab, every number cited to a 06 line | Characters / Models | CHAR-002 | **MERGED** (PR #21, `8f94818`) |
| W2-3 | CHAR-004 | Generic tier: shared base + closed variation menu (4 records, 2 files) | Characters / Models | CHAR-002 | **MERGED** (PR #24, `8f428d9`) |
| W2-4 | CHRP-001 | `tools/charpipe` core: prefab → 16-node rigid mesh → `.glb` + binder sidecar | Characters / Models | CHAR-002 | **MERGED** (PR #22, `fd3148f`) |
| W2-5 | CHRP-002 | Converter strictness, determinism, `char:build` / `char:check` | Characters / Models | CHRP-001 + CHAR-003/004 | **MERGED** (PR #23, `ddae2b5`; `char:build`/`char:check` still awaiting XWR-5) |
| W2-6 | DSGN-001 | Designer v1a: four controls, JSON I/O, silhouette preview | Characters / Models | CHAR-002 | **MERGED** (PR #28, `1b0a0b0`; write-up, three findings and gate row in `docs/packets/DSGN-001.md`) |
| W2-7 | DSGN-002 | Designer v1b: live glTF preview through the renderer | Characters / Models | DSGN-001, CHRP-002, XWR-3 signature | **MERGED** (PR #29, `066fea7`; was stacked on DSGN-001's branch, now trunk. Five deviations, five findings and two unmet acceptance items in `docs/packets/DSGN-002.md` — including the Browser bullet it never verified) |
| W2-8 | CHRP-003 | Committed assets + manifest + real `assets:validate` | Characters / Models | CHRP-002 | **MERGED** (PR #25, `862dd07`; 2 assets committed, `assets:validate` now checked rather than a loud skip) |
| W2-9 | RNDR-002 | Renderer glTF path: mesh → glb, cache, attachments, morph defaults | **Renderer** (XWR-approved) | CHRP-003, CHAR-003 | **MERGED** (PR #26, `b9bd011`; delivery note in `docs/packets/RNDR-002.md`, gate row below) |
| W2-10 | CHRP-004 | Mobile-readiness constants + post-v0.1 runtime deck | Characters / Models | RNDR-002 | **IN REVIEW** (`task/CHRP-004-mobile-readiness-constants`, branched from `066fea7`; PR still has to be opened from a box with `gh`. Borrowed Renderer path awaiting sign-off; five deviations and five findings in `docs/packets/CHRP-004.md`. Wave 2's last row — nothing left QUEUED) |

**Parallel batches.** A0 (independent, no shared files, start any time): ARCH-003 ∥ CHAR-002. B (four agents, no shared
files): CHAR-003, CHAR-004, CHRP-001, DSGN-001. C: CHRP-002. D: CHRP-003 ∥ DSGN-002. E: RNDR-002. F: CHRP-004.
**Critical path:** `CHAR-002 → CHAR-003 → CHRP-001 → CHRP-002 → CHRP-003 → RNDR-002 → CHRP-004`. ARCH-003 is off the
critical path and blocks nothing: `visualState` is optional, so a late ARCH-003 never breaks RNDR-002.

**Decisions behind the table** are recorded in [`docs/ws2/00_decisions.md`](docs/ws2/00_decisions.md): Q1–Q4
ratified by the human (Q3 by CHAR-001's precedent), Q5–Q15 accepted as documented defaults (Q14: `RNDR-002` stays
inside Wave 2; Q15: XWR-1 lands as `ARCH-003`). No packet is blocked on an open question.

**Gates this wave must keep.** `pnpm content:validate` stays at 0 errors; `char:build`/`char:check` are added to the
harness only through XWR-5; `tools/ci/skip-gate.mjs` is untouched until XWR-2 is approved; `docs/context/**` is never
edited (CCR-1…CCR-4 are filed in PR bodies instead); `packages/shared/**` is written by exactly one packet in this
wave, ARCH-003 (W2-0), which *is* the D-811 architecture approval for XWR-1 — no other packet may open it.

**What Wave 2 deliberately does not contain** (see `docs/ws2/01_sequence.md`): the remaining P0 cast records, skeletal
animation or clip assets, LOD generation, and `json/barks/**`.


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
| DEPLOY-001 | pass | pass | pass | pass | pass | pass | skip | **pass** (builds, never pushes) | pass |
| CHAR-002 | pass | pass | pass | pass | pass | **pass** | skip | skip | skip |
| CHAR-003 | pass | pass | pass | pass | pass | **pass** | skip | skip | skip |
| CHAR-004 | pass | pass | pass | pass | pass | **pass** | skip | skip | skip |
| CHRP-003 | pass | pass | pass | pass | pass | **pass** | **pass** (checked — 1 manifest, 2 entries) | skip | skip |
| RNDR-002 | pass | pass | **pass** (46 files / 1050 tests) | pass | pass (78 modules; `gltf-loader` 47.05 kB split out, app 831.84 kB) | **pass** | **pass** (1 manifest, 2 entries) | skip | **pass** (7/7) |
| ARCH-003 | pass | pass | **pass** (47 files / 1067 tests) | pass (6 files / 39 tests) | pass (chunks byte-identical to RNDR-002's row) | **pass** (12 files / 316 records / 0 errors / 13 warnings) | **pass** (1 manifest, 2 entries) | skip | **pass** (7/7) |
| DSGN-001 | pass | pass (16 projects + `tsconfig.tests.json`) | **pass** (50 files / 1093 tests; the designer 3 files / 26 tests) | pass (6 files / 39 tests) | pass (`apps/web` byte-identical to ARCH-003's row; the designer's own build is 156 modules / 181.52 kB) | **pass** (12 files / 316 records / 0 errors / 13 warnings) | **pass** (1 manifest, 2 entries) | skip (no docker daemon on this box) | **pass** (7/7) |
| DSGN-002 | pass | pass (16 projects + `tsconfig.tests.json`) | **pass** (52 files / 1122 tests; the designer 5 files / 55 tests) | pass (6 files / 39 tests) | pass (`apps/web` byte-identical to DSGN-001's row; the designer's own build is 180 modules with `three.webgpu` 744.41 kB split out) | **pass** (12 files / 316 records / 0 errors / 13 warnings) | **pass** (1 manifest, 2 entries) | not run (no docker daemon on this box) | pass (7/7, unchanged — drives `apps/web`, not the designer) |
| CHRP-004 | pass | pass (16 projects + `tsconfig.tests.json`) | **pass** (53 files / 1137 tests; `character-budget.test.ts` 15) | pass (6 files / 39 tests, unchanged — n/a per packet) | pass (chunks and 78 modules byte-identical to DSGN-002's row — the module is not in the bundle) | **pass** (12 files / 316 records / 0 errors / 13 warnings) | **pass** (1 manifest, 2 entries — read by the new test) | not run (no docker daemon; n/a per packet) | pass (7/7, unchanged; n/a per packet) |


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
