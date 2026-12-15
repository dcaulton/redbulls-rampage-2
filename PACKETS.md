# Packet tracker

Working index for the Wave 1 packet sequence in
[`docs/context/08_AGENT_WORKFLOW.md`](docs/context/08_AGENT_WORKFLOW.md)
(lines 391-410). Context docs are read-only for agents (08 line 417), so
this file is the mutable execution state that lives outside them.

**Current packet:** `CHAR-001` — Roger placeholder model data: the first character record, its schema, and
the one-player rule. Worked on `task/CHAR-001-roger-placeholder-model` as a single packet.
`packages/content/json` gained its first character: `characters/roger.json` — one record, `char.roger`,
debug label `ROGER`, orangutan, grade 10, `playerCharacter: true`, `modelStage: "placeholder"`, a
0.35 m × 0.6 half-height capsule at 1.8 kg (mirroring `PLAYER_CAPSULE` and boot's `CharacterDesc`, so no
fourth copy of those numbers), nine movements, five interaction verbs, two outfits, and 33 name-keyed
animation clips standing in for 02:82-91's ten need-lines. `packages/content/schemas` gained its fifth
schema, `char.schema.json` (19 fields, 11 required, enums only where canon closes a set), and
`packages/content/src/index.ts` flipped the `character` kind's `schema: null` to that filename — the file is
named for the `char.` **prefix**, not the kind, because `schemas.ts` / `validate.ts` match coverage by
prefix; a `character.schema.json` would never match. `tools/content-validate` gained one pack rule (at most
one record may set `playerCharacter: true`, 02 D-201 — the second claim names the first), and the character
kind joined the shipped-file, debug-label (30 labels) and schema-coverage (five schemas, four covered kinds)
assertions. `pnpm content:validate` exits 0 over 7 files with 0 errors and the same single allowed warning
CONTENT-002 left (`item.bottle_rocket`); the `no content schema registered for prefix "char."` warning can no
longer fire. 584 unit and 24 integration tests green, lint and every typecheck project clean, `pnpm build`
unchanged from the CORE-002 / CONTENT-001 / CONTENT-002 chunks (`apps/web` reads no content). **Three
Content / Map-owned paths were borrowed under 08:82 and need sign-off:** the new schema file, the registry
row's `schema` field, and `packages/content/src/index.test.ts`'s coverage invariants. Not done: nothing loads
the record — XWR-1 asks Architecture/Ground to read `char.roger.stance` instead of `PLAYER_CAPSULE`, XWR-2
asks Renderer for the `modelStage`-driven placeholder and the 06:195 silhouette test, XWR-3 reports that the
engine's driven body is `player.roger` while the content id is `char.roger` (reported, not renamed).
CCR-1…CCR-3 ask the context docs for the schema-naming-by-prefix rule, the two roster columns the record
needs, and a doc home for the clip names. Packet file: [`docs/packets/CHAR-001.md`](docs/packets/CHAR-001.md).

**Previous packets:** `CONTENT-002` — merged in PR #11 (`1e43a5c`); `CONTENT-001` — merged in PR #10 (`31a3efd`); `CORE-002` — merged in PR #9 (`88895b1`); `RNDR-001b` — merged in PR #8 (`e2eaabd`); `RNDR-001a` — merged in PR #7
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
| 2 | ARCH-002 | ~~Shared interfaces v0~~ → **re-scoped**: CI on GitHub, PR template, packet template, this tracker | ARCH-001 | **IN PROGRESS** (`task/ARCH-002-workflow`) |
| 3 | GRND-001 | Rapier WASM adapter stub + character capsule + WebGL2 smoke boot | ARCH-002 | PACKET DRAFTED — awaiting approval |
| 4 | RNDR-001 | render-three adapter stub: WebGPU/WebGL2 detection, camera, empty hallway floor stub | ARCH-002 | **MERGED** (RNDR-001a PR #7 `7676f2a`, RNDR-001b PR #8 `e2eaabd`) |
| 5 | CORE-001 | Fixed loop, event bus implementation, heat system, save adapter stub, debug overlay | ARCH-002 | **MERGED** (CORE-001a PR #5 `6ce13b1`, CORE-001b PR #6 `4319ce2`) |
| 6 | CORE-002 | Authority state machine stub: patrol → suspicious → chase → catch → BUSTED stub → return | CORE-001 | **IN PROGRESS** (`task/CORE-002-authority-state-machine`) |
| 7 | CONTENT-001 | Content schemas + validator CLI + north entrance zone data + debug labels | ARCH-002 | QUEUED |
| 8 | CONTENT-002 | Hallway zone blockout data: lockers, fire alarm, bottle rocket locker, mop bucket, PA speaker | CONTENT-001 | QUEUED |
| 9 | CHAR-001 | Roger placeholder model data + movement animation stubs | CONTENT-001, CORE-001 | QUEUED |
| 10 | PRNK-001 | Five-stage prank executor + prank.pull_my_finger + prank.fire_alarm stubs | CORE-001 | IN PROGRESS (`task/PRNK-001-five-stage-prank-executor`) |
| 11 | UI-001 | Notebook/graffiti HUD shell: heat, score, prompt, pause, skip stub | ARCH-002 | QUEUED |
| 12 | CUT-001 | Custom lightweight cutscene manager + cutscene.class_bored stub | CORE-001 | QUEUED |
| 13 | DEPLOY-001 | Dockerfile + nginx + k8s base with ingress redbulls-rampage.dcaulton.dev | ARCH-001 | QUEUED |
| 14 | SMOKE-001 | Playwright smoke: boot in WebGL2, spawn, move, trigger a prank stub | GRND-001, RNDR-001, CORE-002, PRNK-001, UI-001 | QUEUED |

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


Skips are recorded with reasons in `artifacts/gate-skips.json` (08 line 453);
the workflow renders them into every run summary so a skip can never be read as
a pass. `RBR2_NO_SKIPS=1` turns any skip red — set it for release tags.

Verified locally at `9bbd52d`: all nine gate commands exit 0 with the four skips
loud, and `RBR2_NO_SKIPS=1 pnpm test:e2e` / `pnpm docker:build` both exit 1.
**Gap found:** only `tools/ci/skip-gate.mjs` writes the ledger, so the run
summary lists the `docker:build` and `e2e` skips; the two Tooling validators
print `SKIPPED` + owner without recording. Wiring them in touches
`tools/content-validate/**` and `tools/asset-manifest/**` (Tooling-owned), so it
is filed as a request, not done here.
