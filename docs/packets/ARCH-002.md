# TASK PACKET: ARCH-002 — Workflow completeness: CI on GitHub, PR + packet templates, tracker

## Packet ID

ARCH-002 (Wave 1 order 2). **Re-scoped from** "Shared interfaces v0 (IRenderer,
IPhysics, IAudio, event bus types) + Rapier/tooling stubs" — see
*Notes / open questions*.

## Workstream

Architecture / App Boot (08:67 — `apps/web/**`, `packages/shared/**`,
`deploy/**`, CI config, `tsconfig.base.json`, workspace files).

## Objective

Close the ARCH-001 acceptance items that never landed: CI gates that actually
run on GitHub, the PR template, and the packet template file. Without the first
one, "main is green" only means "green on one laptop".

## Owned files / paths

- `.github/**` (created: `workflows/ci.yml`, `pull_request_template.md`)
- `docs/packets/**` (created: `TEMPLATE.md`, `ARCH-002.md`, `GRND-001.md`)
- `PACKETS.md` (created at repo root — execution-state tracker)
- `tools/ci/**` (`README.md` created; `skip-gate.mjs` skip-owner strings corrected)

## No-touch files / paths

- `docs/context/**` (08:417)
- `packages/**`, `apps/**`, `test/**`, `tools/content-validate/**`,
  `tools/asset-manifest/**`, `tools/dev-fixtures/**`
- `package.json`, `pnpm-workspace.yaml`, `tsconfig*.json`, `eslint.config.js`,
  `vitest*.config.ts` — untouched, so no lockfile or config churn in this PR

## Context docs to read

- Required: `08_AGENT_WORKFLOW.md` (packet template 91-160, PR flow 185-215,
  Wave 1 table 391-410, handoff/acceptance 451-456)
- Lead/architecture also: `07_TECH_ARCHITECTURE.md`

## Canon references

- D-805 (structured packet template), D-812 (per-packet context doc list),
  D-815 (serial execution / parked packets)
- 08:204 "CI runs all gates", 08:203 PR template fields, 08:207 delete the task
  branch after merge, 08:415 one PR per packet

## Contracts consumed

- None at runtime. Consumes root `package.json` script names as the gate
  inventory: `lint`, `typecheck`, `test`, `test:integration`, `content:validate`,
  `assets:validate`, `build`, `docker:build`, `test:e2e`.

## Contracts produced or changed

- None in `packages/shared`. No interface touched.
- Process contract: every packet is written to `docs/packets/<ID>.md` before
  work starts, and `PACKETS.md` carries the current-packet pointer.

## Content IDs touched

- None.

## Deliverable

- `.github/workflows/ci.yml` — PR + push-to-main, pnpm cache from
  `packageManager`, Node from `.nvmrc`, all nine gates, skip summary rendered
  into the run summary, `artifacts/gate-skips.json` uploaded as an artifact.
- `.github/pull_request_template.md` — the eight fields from 08:203 plus the
  fourteen DoD items from 08:166-183 as a checklist.
- `docs/packets/TEMPLATE.md` — locked template mirrored from 08:91-160.
- `docs/packets/ARCH-002.md`, `docs/packets/GRND-001.md`.
- `PACKETS.md` — the 14-packet Wave 1 table with live status.
- `tools/ci/README.md` — gate inventory + skip policy + owners.
- `tools/ci/skip-gate.mjs` — skip owners corrected to real packet IDs
  (`ARCH-004` → `SMOKE-001`; invented `ARCH-005` → unowned; `docker:build`
  owner recorded as `DEPLOY-001`).

## Acceptance tests

- Unit: existing suite stays green. `test/tooling-gates.test.ts` still asserts
  the content/asset gates skip loudly (its `/CONTENT-001|ART-001/` assertion
  comes from `tools/*/src`, untouched here).
- Integration: unchanged.
- Content validation: repo default invocation, expected loud skip.
- Manual/smoke: no visible change (no `apps/web` edits). CI's own run on this PR
  is the evidence. Locally: `pnpm docker:build` and `pnpm test:e2e` must print
  `SKIPPED — not a pass` with an owner, and
  `RBR2_NO_SKIPS=1 pnpm test:e2e` must exit 1.

## Definition of done checklist

- [x] Lint passes
- [x] Typecheck passes
- [x] Unit tests added and passing (no new runtime logic to cover)
- [x] Integration tests added and passing (n/a)
- [x] Content validation passes (skips loudly, by design)
- [x] Build passes
- [x] Container build passes (skips loudly; `deploy/**` not touched)
- [x] Playwright smoke passes (n/a — no visible change; gate skips loudly)
- [n/a] Debug labels (no new interactables/entities)
- [x] Docs updated (context docs via change request only — see below)
- [n/a] Smoke screenshot/video (no visible change)
- [x] No-touch paths untouched
- [x] No new canon invented

## Scope budget

~40 minutes. No TypeScript surface changed, so no lockfile churn.

## Notes / open questions

- **Why ARCH-002 is not "Shared interfaces v0".** ARCH-001 already shipped it:
  `packages/shared` is 944 lines containing `IRenderer`, `IPhysics`, `IAudio`,
  `IInput`, `EventBus` + `GameEventMap`, and the id/geometry/save/cutscene/boot
  types, and the `physics-rapier` + tooling stubs resolve. Re-running ARCH-002
  as titled would produce a PR that only says "already done". The human
  re-sequenced toward gameplay, which is their call under 08:410.
- **Deferred, still owed:** adapter conformance kit (mock and real
  `IRenderer`/`IPhysics` implementations passing one shared suite), interface
  version stamping with a breaking-change guard, import-boundary tests.
  Suggested home: `ARCH-003`, slotted after GRND-001, since GRND-001 and
  RNDR-001 are the first real implementations able to exercise it.
- **Context change request (no doc edited here).** `skip-gate.mjs` used to name
  owners `ARCH-004` / `ARCH-005`, which do not exist in the Wave 1 table. Also
  `packages/cutscene/src/index.ts:4` says `CUTS-001` where 08:406 says `CUT-001`,
  and `packages/content/src/index.ts:4` says "GRND-001 lands the zone and layout
  records" where 08:401-402 assign that to CONTENT-001/002. Both files belong to
  other workstreams, so this packet did not edit them (08:418); each owner fixes
  their own ID comment in their first packet.
- **Gap found here.** Only `tools/ci/skip-gate.mjs` appends to
  `artifacts/gate-skips.json`, so the workflow summary reports the `docker:build`
  and `e2e` skips but not the content/asset validators', which print
  `SKIPPED (not a pass)` + owner in their own output. Wiring those two in means
  editing `tools/content-validate/**` and `tools/asset-manifest/**` —
  Tooling-owned, so this packet files the request instead of fixing it (08:418).
- **Open question.** Does `PACKETS.md` stay the tracking source, or do GitHub
  Issues mirror packets? 08:68 leaves this unresolved.
- **Housekeeping owed.** `task/ARCH-001-boot` still exists on origin; 08:207 says
  delete after merge. Not deleted here — it should go once this PR lands.

