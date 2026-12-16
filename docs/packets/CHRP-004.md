# TASK PACKET: CHRP-004 — mobile-readiness constants and the post-v0.1 runtime deck

## Packet ID
CHRP-004

## Workstream
Characters / Models (08:74). Borrows one Renderer path under 08:82 (`packages/render-three/src/character-budget.ts`), which needs Renderer sign-off in the PR.

## Objective
Land the "mobile is reduced functionality" rule as code plus prose, without shipping mobile: one budget table the quality tier can switch on, and an explicit deck of behaviours later packets must implement or stub. 09:14 excludes mobile from v0.1, so nothing here runs.

## Owned files / paths
- `packages/render-three/src/character-budget.ts`, `packages/render-three/src/character-budget.test.ts` (borrowed path)
- `docs/ws2/mobile.md`
- `docs/packets/CHRP-004.md`, `PACKETS.md`

## No-touch files / paths
- `packages/input/**` (unowned today — XWR-4), `packages/ui/**`, `apps/**`, `packages/content/**`, `assets/**`
- `packages/render-three/src/*` other than the two new files, `tools/**`, `docs/context/**`

## Context docs to read
- Required: `09_ACCEPTANCE_AND_RISKS.md` (09:14 D-908 scope guardrails; 09:76-78 movement baselines)
- Required: `06_AUDIO_AND_VISUAL_STYLE.md` (06:88 baked lighting, 06:375-400 budgets and 06:394 NPC/voice caps)
- Required: `07_TECH_ARCHITECTURE.md` (07:190 visual-only degradation, 07:225 input actions, 07:425 manual perf checks)
- Planning input: `docs/ws2/07_mobile_risks_crs.md`, `docs/ws2/mobile.md`, `docs/ws2/00_decisions.md` (Q7)

## Canon references
- D-908 (09:14) — mobile is excluded from v0.1; this packet may not imply otherwise
- 06:394 — 24 / 16 NPCs and 24 / 16 voices are the desktop columns the mobile row shrinks from
- 07:190 — degradation is visual only; a mobile row can never change simulation outcomes
- Q7 (decided) — the mobile column is a **proposal**, kept out of canon until playtested

## Contracts consumed
- `qualityTier` / `QUALITY_DPR_CAP` (`quality.ts`) for the tier key the table keys on
- `BudgetLimits` / `BACKEND_BUDGET_LIMITS` (`budgets.ts`) — this table sits beside them and must not restate them
- `DEFAULT_BINDINGS` action ids (`packages/input/src/index.ts`) as the vocabulary touch will map to

## Contracts produced or changed
- **`CHARACTER_TIER_BUDGET`** — one record per tier with `maxCharacterInstancesPerZone`, `maxDistinctAssets`, `drawDistanceMetres`, `morphTargets`, `attachmentPieces`, `updateHz`; WebGPU/WebGL2 rows cite 06:394, the mobile row is marked proposal.
- **Behaviour deck** (`docs/ws2/mobile.md`): M1 touch → action ids, M2 draw distance and cull order, M3 instance caps, M4 morphs off, M5 attachments cap/hair only, M6 DPR 1 and baked lighting, M7 UI reachability, M8 audio voices.
- No `packages/shared/**` change; no runtime reads the table.

## Content IDs touched
- None.

## Deliverable
- The constants module, its test, the rewritten mobile deck, and a sentence in `PACKETS.md` that Wave 2 is complete at v0.1 scope when this lands.
- Nothing in `apps/**` imports the table, and no test asserts a runtime behaviour that does not exist.

## Acceptance tests
- **Unit.** The table has exactly three rows keyed by `high | medium | low`; WebGPU and WebGL2 instance caps equal 06:394's 24/16; every mobile row value carries a `proposal: true` marker; looking up `low` returns the mobile row only when the capability object says so; `morphTargets: false` is a literal, not a string.
- **Guard.** No file under `apps/**` imports `character-budget.ts` (import-boundary assertion, same style as ARCH-003's deferred kit).
- **Regression.** `lint`, typecheck, `pnpm test`, and `pnpm build` chunk sizes unchanged — the module is not in the web bundle.
- **Manual/smoke: none** — nothing implements the behaviours.

## Definition of done checklist
- [ ] Lint passes
- [ ] Typecheck passes
- [ ] Unit tests added and passing
- [ ] Integration tests — n/a
- [ ] Content validation passes (unchanged)
- [ ] Build passes (chunk set unchanged)
- [ ] Container build passes — n/a
- [ ] Playwright smoke passes — n/a
- [ ] Debug labels added — n/a
- [ ] Docs updated (packet + tracker + `docs/ws2/mobile.md`; CCR-2 in the body)
- [ ] Smoke screenshot/video — n/a
- [ ] No-touch paths untouched
- [ ] No new canon invented — the mobile column is explicitly a proposal, never cited as canon

## Scope budget
1 h. One constants module, one test, one doc rewrite.

## Notes / open questions
- **Dependencies.** RNDR-002 (Batch F, post-v0.1). Nothing blocks on it.
- **XWR-4** — touch-to-action mapping plus the `isMobile` capability flag in `packages/input` (unowned stub today). Filed, not applied.
- **CCR-2** — 06's performance table gains a mobile column marked proposal.
- If a human later wants real mobile support, the split happens **inside `charpipe`** (generated reduced assets), never as a hand-made asset set.