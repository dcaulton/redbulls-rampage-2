# Packet tracker

Working index for the packet sequence in [`docs/context/08_AGENT_WORKFLOW.md`](docs/context/08_AGENT_WORKFLOW.md).
Context docs are read-only for agents (08:417), so this file is the mutable execution state that
lives outside them.

Everything else a newcomer needs starts at [`README.md`](README.md). The architecture map is
[`docs/ARCHITECTURE.md`](docs/ARCHITECTURE.md), the honest "what actually runs" scorecard is
[`docs/STATE_OF_THE_GAME.md`](docs/STATE_OF_THE_GAME.md), and every command is in
[`docs/RUNNING.md`](docs/RUNNING.md).

## Current packet

**None — between waves.** Wave 1 (14 rows) and Wave 2 (11 rows) are both **complete**: every row
below is `MERGED`, and the last one, `CHRP-004`, landed as PR #30 (`fcce371`). No packet is
`IN PROGRESS`, `QUEUED` or `BLOCKED`.

The next move is a human one: **plan Wave 3**. The inputs are already written —
[What the game actually runs](docs/STATE_OF_THE_GAME.md) scores all 16 canon v0.1 features
(09:35-50) against trunk and lists what is missing, and
[Debt carried forward](#debt-carried-forward) is the ledger of open requests. Roughly: the engine and
its parts are built and tested, and almost none of them are wired into the running game.

## How to tell what is happening right now

| Signal | What it tells you |
| --- | --- |
| `PACKETS.md` "Current packet" (this file) | Authoritative status, updated in the same PR as the work. |
| `git branch --show-current` | `task/<PACKET-ID>-<slug>` = in progress. `main` = between packets. |
| `gh pr list` / `gh pr view` | A packet is finished when its PR is merged; one PR per packet (08:415). |
| `git log --oneline --first-parent` | Merge subject names the branch; commit subjects carry `[<PACKET-ID>]`. |
| First lines of an agent reply | Agents state the packet ID before anything else. |

Statuses: `MERGED` → `IN PROGRESS` → `QUEUED` → `BLOCKED`.

Commit SHAs in the tables are the **merge commit on `main`**, read from
`git log --first-parent --merges`. Earlier revisions of this file mixed two conventions — some rows
quoted the merge commit, some quoted the branch head that was merged — which is why `RNDR-001a` used
to read `7676f2a` where `git log` says `55376a1`. Normalised here; nothing else about the ordering,
the dependencies or the PR numbers changed.

## Wave 1 — engine skeleton (complete)

Order and dependencies were the proposal in 08:394-408. The human re-sequences after each merge
(08:410).

| # | Packet | Title | Status |
| --- | --- | --- | --- |
| 1 | ARCH-001 | Monorepo scaffold, Vite boot, renderer selection stub, CI skeleton | **MERGED** — PR #1, `932a3c7` |
| 2 | ARCH-002 | ~~Shared interfaces v0~~ → re-scoped: CI on GitHub, PR template, packet template, this tracker | **MERGED** — PR #2, `ac9ef90` |
| 3 | GRND-001 | Rapier WASM adapter + character capsule + WebGL2 smoke boot | **MERGED** — PR #3 `4cc26a1`, GRND-001b PR #4 `d835c0f` |
| 4 | RNDR-001 | render-three adapter: WebGPU/WebGL2 detection, camera, hallway floor stub | **MERGED** — RNDR-001a PR #7 `55376a1`, RNDR-001b PR #8 `610a11e` |
| 5 | CORE-001 | Fixed loop, event bus, heat system, save adapter, debug overlay | **MERGED** — CORE-001a PR #5 `6ce13b1`, CORE-001b PR #6 `4319ce2` |
| 6 | CORE-002 | Authority state machine stub: patrol → suspicious → chase → catch → BUSTED → return | **MERGED** — PR #9, `88895b1` |
| 7 | CONTENT-001 | Content schemas + validator CLI + north entrance zone data + debug labels | **MERGED** — PR #10, `31a3efd` |
| 8 | CONTENT-002 | Hallway zone blockout data: lockers, fire alarm, bottle rocket locker, mop bucket, PA speaker | **MERGED** — PR #11, `1e43a5c` |
| 9 | CHAR-001 | Roger placeholder model data + movement animation stubs | **MERGED** — PR #12, `0aa29d8` |
| 10 | PRNK-001 | Five-stage prank executor + `prank.pull_my_finger` / `prank.fire_alarm` | **MERGED** — PR #13, `0dac915` |
| 11 | UI-001 | Notebook/graffiti HUD shell: heat, score, prompt, pause, skip | **MERGED** — PR #14, `26dd31d` |
| 12 | CUT-001 | Cutscene manager + pause gate + `cutscene.class_bored` | **MERGED** — PR #15, `c3b9074` |
| 13 | DEPLOY-001 | Dockerfile + nginx + k8s base for redbulls-rampage.dcaulton.dev | **MERGED** — PR #18, `9ffe79d` (built and schema-validated locally; never applied to a cluster) |
| 14 | SMOKE-001 | Playwright smoke: boot on WebGL2, spawn, HUD, cutscene pause | **MERGED** — PR #16 `f9430bc`, close-out PR #17 `144f852` |

Wave 1's rows were reconciled from `git log` at SMOKE-001's close-out: nine of them had never been
flipped after their PRs merged. The delivery prose for each — gate numbers, findings, what each
packet declined to do and why — is in [`docs/packets/LOG.md`](docs/packets/LOG.md) and in the
packet's own file under [`docs/packets/`](docs/packets/README.md).

## Wave 2 — character visual pipeline (complete)

Planned in [`docs/ws2/README.md`](docs/ws2/README.md), ratified in
[`docs/ws2/00_decisions.md`](docs/ws2/00_decisions.md), executed as ten packets plus one
Architecture packet. Critical path was
`CHAR-002 → CHAR-003 → CHRP-001 → CHRP-002 → CHRP-003 → RNDR-002 → CHRP-004`; `ARCH-003` ran off the
critical path and blocked nothing because `visualState` is optional.

| # | Packet | Title | Workstream | Status |
| --- | --- | --- | --- | --- |
| W2-0 | ARCH-003 | `RenderEntity.visualState` + the slot/attachment/morph vocabularies | Architecture | **MERGED** — PR #27, `60475d3` |
| W2-1 | CHAR-002 | `prefab` parameter schema v1 + optional `prefab` on the char record | Characters | **MERGED** — PR #20, `b357b7b` |
| W2-2 | CHAR-003 | Roger named-tier prefab, every number cited to a 06 line | Characters | **MERGED** — PR #21, `8f94818` |
| W2-3 | CHAR-004 | Generic tier: shared base + closed variation menu (4 records) | Characters | **MERGED** — PR #24, `8f428d9` |
| W2-4 | CHRP-001 | `tools/charpipe`: prefab → 16-node rigid mesh → `.glb` + binder sidecar | Characters | **MERGED** — PR #22, `fd3148f` |
| W2-5 | CHRP-002 | Converter strictness, determinism, CLI | Characters | **MERGED** — PR #23, `ddae2b5` (root `char:build`/`char:check` still unwired — see Debt) |
| W2-6 | DSGN-001 | Designer v1a: four controls, JSON I/O, silhouette preview | Characters | **MERGED** — PR #28, `1b0a0b0` |
| W2-7 | DSGN-002 | Designer v1b: live glTF preview through the renderer | Characters | **MERGED** — PR #29, `066fea7` (never painted in a browser — see Debt) |
| W2-8 | CHRP-003 | Committed assets + manifest + real `assets:validate` | Characters | **MERGED** — PR #25, `862dd07` |
| W2-9 | RNDR-002 | Renderer glTF path: glb load, cache, attachments, morph defaults | Renderer | **MERGED** — PR #26, `b9bd011` |
| W2-10 | CHRP-004 | Mobile-readiness constants + post-v0.1 character-runtime deck | Characters | **MERGED** — PR #30, `fcce371` (deliberately inert: no runtime consumer, no package-root export, not in the bundle) |

**Non-packet branches merged in the same window:** the Wave 2 plan itself
(`plan/WS2-character-pipeline`, PR #19, `fc9dce3`) and SMOKE-001's close-out (PR #17, `144f852`).

## Gate state on `main`

One row per packet, measured on that packet's branch. This is a delivery record, not a live status:
the numbers that matter *today* are the baseline below.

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
| CHRP-003 | pass | pass | pass | pass | pass | **pass** | **pass** (checked: 1 manifest, 2 entries) | skip | skip |
| RNDR-002 | pass | pass | **pass** (46 files / 1050 tests) | pass | pass (78 modules; `gltf-loader` 47.05 kB, app 831.84 kB) | **pass** | **pass** | skip | **pass** (7/7) |
| ARCH-003 | pass | pass | **pass** (47 files / 1067 tests) | pass (6 / 39) | pass (byte-identical to RNDR-002) | **pass** (12 files / 316 records / 0 errors / 13 warnings) | **pass** | skip | **pass** (7/7) |
| DSGN-001 | pass | pass (16 projects + tests config) | **pass** (50 / 1093; designer 3 / 26) | pass (6 / 39) | pass (`apps/web` byte-identical; designer 156 modules / 181.52 kB) | **pass** | **pass** | skip (no daemon) | **pass** (7/7) |
| DSGN-002 | pass | pass (16 + tests config) | **pass** (52 / 1122; designer 5 / 55) | pass (6 / 39) | pass (`apps/web` byte-identical; designer 180 modules, `three.webgpu` 744.41 kB split out) | **pass** | **pass** | not run (no daemon) | pass (7/7) |
| CHRP-004 | pass | pass (16 + tests config) | **pass** (53 / 1137; `character-budget` 15) | pass (6 / 39, unchanged) | pass (byte-identical to DSGN-002 — the module is not in the bundle) | **pass** | **pass** | not run (no daemon) | pass (7/7) |

`PRNK-001`, `UI-001` and `CUT-001` never had rows: they merged without measuring on a branch this
tool could reach, and SMOKE-001 declined to back-fill numbers for merged history. What is known about
them is in their own packet files. The long paragraphs behind every row above — what each number was
measured against, and which acceptance figures had gone stale when the packet was claimed — are in
[`docs/packets/LOG.md`](docs/packets/LOG.md).

## Baseline to beat

A new branch starts here. If a number drops without the row explaining why, that is a regression.
Measured on `fcce371` (CHRP-004's merge) and recorded in the CHRP-004 row above.

| Gate | Command | On trunk |
| --- | --- | --- |
| Lint | `pnpm lint` | clean |
| Typecheck | `pnpm typecheck` | 16 workspace projects + `tsconfig.tests.json`, clean |
| Unit | `pnpm test` | 53 files / 1137 tests |
| Integration | `pnpm test:integration` | 6 files / 39 tests |
| Content | `pnpm content:validate` | 12 files / 316 records / 0 errors / 13 warnings (a named debt ledger, not tolerance) |
| Assets | `pnpm assets:validate` | 1 manifest / 2 entries / 0 errors |
| Build | `pnpm build` | 78 modules → `rapier-*.js` 4,336.73 kB, `index-*.js` 831.84 kB, `gltf-loader-*.js` 47.05 kB, `index-*.css` 1.21 kB |
| Container | `pnpm docker:build` | not re-measured lately; no docker daemon on the current box |
| Browser smoke | `pnpm test:e2e` | 7/7 against `vite preview` of `apps/web/dist` |

Gates still allowed to skip, and only with a printed reason: `perf` and `assets`
(`tools/ci/skip-gate.mjs`). `e2e` and `docker:build` were deleted from that ledger by SMOKE-001 and
DEPLOY-001 because both now run. See [`tools/ci/README.md`](tools/ci/README.md).

## Debt carried forward

Nothing here blocks a merge. All of it is Wave 3 planning input. The first group is the one that
matters: it is the difference between "the tests pass" and "there is a game".

### 1. Built but never wired into the running game

Each of these is a delivered, tested module with **zero consumers in `apps/web`**. Per-feature
evidence and the 09 row each one belongs to are in
[`docs/STATE_OF_THE_GAME.md`](docs/STATE_OF_THE_GAME.md).

| Module | What exists | What is missing |
| --- | --- | --- |
| Input (WS12) | `packages/input/src/index.ts` — 22 lines: `DEFAULT_BINDINGS` and a package name | The whole package: keyboard → action mapping, and an owner (WS2's XWR-4). Boot records `input-initialised: not implemented`, so Roger cannot be moved. |
| World collision (WS3) | `IPhysics.createBody` / `raycast` / `queryShape`, fully implemented in Rapier | Nobody calls them. Boot creates exactly one body and the hallway blockout is render-only geometry, so the player free-falls through the floor — asserted and annotated at `e2e/smoke.spec.ts:147-215`. |
| Content pack (WS7) | 12 JSON files, 316 records, a validator gate, `@rbr2/content` | `apps/web` imports `@rbr2/content` for exactly one constant (`SHIPPED_CUTSCENES`). No zone, prop, flag or character record reaches the browser. |
| Pranks (WS6) | Five-stage executor + 2 prank records, 56 tests | `apps/web` never constructs `createPrankExecutor`, so no prank ever fires. |
| Authorities / NPCs (WS5) | CORE-002 state machine + movement + tuning, integration-tested | Never registered on the fixed loop; no NPC entity is ever created. |
| Score (WS6) | `score.awarded` / `score.summary` event names, `points.base` on prank records | No score system exists. HUD score is permanently 0; the overlay prints `score: n/a`. |
| Audio (WS9) | `packages/audio/src/index.ts` — 18 lines | The whole workstream; zero consumers. |
| Character models (WS8/WS2) | `CharacterAssetLibrary`, `httpCharacterAssetSource`, `bindCharacter`, 2 committed `.glb`s + binders | No runtime consumer, and `assets/**` is in no Vite `publicDir`, so the browser cannot fetch a `.glb`. Roger renders as the physics capsule. |
| Interaction (WS6) | `interaction.prompted` event, HUD prompt slot, `interact` binding | No interaction system module exists. |
| BUSTED sequence (WS6) | `busted.started` / `busted.finished` event names | No implementation. |
| Zone streaming (WS1/WS7) | `setActiveZones`, zone roots, blend weights | One zone, hardcoded to `zone.hallway.main`; nothing feeds an active-zone list. |

### 2. Tooling and CI

- **XWR-2 (Tooling):** `assets/characters/` exists and `assets:validate` really validates, yet
  `tools/ci/skip-gate.mjs` still carries an `assets` skip record naming a directory that now exists,
  and the CI step title still promises a skip.
- **XWR-5 (Architecture):** no root `char:build` / `char:check`. Until they exist, charpipe is only
  reachable through `pnpm --filter @rbr2/charpipe start -- …`.
- **Phantom gate:** `tools/dev-fixtures/src/index.ts:5` promises that
  `tools/ci/forbid-dev-fixtures.mjs` fails the build if `dist/` references dev fixtures. **That file
  does not exist.** Write it or fix the comment (Testing/Tooling-owned).
- **The designer has never been painted in a browser.** DSGN-001 handed that test to DSGN-002, which
  did not land it either; `playwright.config.ts` drives `apps/web` only. No screenshot of the live
  glTF preview exists anywhere.
- Root `pnpm build` filters `@rbr2/web` only, so the designer bundle has no CI coverage.
  `pnpm build:designer` exists now for humans; it is still not a gate.

### 3. Renderer and character vocabulary

- Two character-budget tables on two keys: `CHARACTER_INSTANCE_CEILING` (per backend, RNDR-002) and
  `CHARACTER_TIER_BUDGET` (per quality tier, CHRP-004). One has to be retired or re-keyed, or a
  consumer will have to reconcile them at runtime.
- Slot / attachment / morph vocabularies live in three places — `packages/shared`, the `char` JSON
  schema, and `gltf-character.ts`'s binder — with nothing in CI comparing them (ARCH-003 F-3).
- `drawDistanceMetres` and `updateHz` in `CHARACTER_TIER_BUDGET` have no canon value at any tier
  (CHRP-004 F-4, folded into CCR-2).
- The mobile row of `CHARACTER_TIER_BUDGET` is a proposal (`proposal: true`), and the mobile deck asks
  for both a 25 m named-character immunity and an 18 m mobile draw distance (CHRP-004 F-3).
  Unresolved, and it must be resolved before M2 in [`docs/ws2/mobile.md`](docs/ws2/mobile.md).
- `isMobile` has no producer, and `packages/input` has no owner (XWR-4).

### 4. Change requests the human owns

`docs/context/**` is read-only for agents, so these live in PR bodies until a human applies them:
CCR-1 (prefab block + charpipe, in 07), CCR-2 (character rig vocabulary + a mobile perf column, in
06), CCR-3 (prefab tier column, in 02), CCR-4 (give `apps/character-designer/**`, `tools/charpipe/**`
and `assets/characters/**` a home in 08's ownership row), CCR-5 (a dev-only tool may pay the
`three.webgpu` bundle cost). Details: [`docs/ws2/07_mobile_risks_crs.md`](docs/ws2/07_mobile_risks_crs.md).

Naming hazard: `CCR-n` and `XWR-n` ids are per-wave, so `XWR-1` means "`visualState`" in the Wave 2
plan and "no score system" in PRNK-001's notes. Always cite one with its packet or wave attached.

### 5. Deploy

The image builds and serves to a real Chrome with zero CSP violations, and nothing was ever pushed
or applied. Three values only the operator can supply are still open at the top of
[`deploy/README.md`](deploy/README.md): the registry the cluster can pull, the ingress class, the TLS
issuer. D-909 says v0.1 is not *shipped* until it is live at redbulls-rampage.dcaulton.dev. It is not.

### 6. Housekeeping

Local `task/*` branches from merged PRs are still on disk (and a few on origin). They are kept for
archaeology; `git branch -D` them whenever the noise is unwelcome. `artifacts/` is gitignored and
holds gate skip records, JUnit XML and Playwright reports — read current skips from
`tools/ci/skip-gate.mjs`, never from `artifacts/gate-skips.json`.

## Where the history lives

[`docs/packets/LOG.md`](docs/packets/LOG.md) holds what this file used to: the per-packet gate
narratives, the workflow decisions taken mid-wave, and the record of which gates were allowed to skip
and when that stopped. It moved out on 2026-12-18 because the tracker had grown past 500 lines of
prose and stopped reading as a status board. **Nothing was deleted in the move.**
