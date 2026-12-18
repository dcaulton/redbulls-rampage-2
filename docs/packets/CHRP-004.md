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
- [x] Lint passes — `eslint .` clean, package-boundary rule included
- [x] Typecheck passes — 16 workspace projects + root `tsconfig.tests.json`
- [x] Unit tests added and passing — `character-budget.test.ts`, 15 tests over three groups
- [x] Integration tests — **n/a per the packet**, and unchanged at 6 files / 39 tests. Nothing cross-package to
  integrate: the module has no caller (`mobile.md` says why)
- [x] Content validation passes (unchanged) — 12 files, 316 records, 0 errors, 13 warnings
- [x] Build passes, **chunk set unchanged** — five asset chunks byte-identical to the ARCH-003 / RNDR-002 /
  DSGN-002 row, still 78 modules. The module is not in the web bundle, and two tests exist to keep that true
- [x] Container build — **n/a per the packet**; `pnpm docker:build` not run (no docker daemon on this box),
  `deploy/**` untouched
- [x] Playwright smoke — **n/a per the packet**; ran green anyway at 7/7 unchanged because the harness runs it,
  and it drives `apps/web`, which cannot see this module
- [x] Debug labels — n/a, nothing renders
- [x] Docs updated — this packet, the `PACKETS.md` row, and the `docs/ws2/mobile.md` rewrite; CCR-2 restated in
  the PR body with a concrete payload for the first time
- [x] Smoke screenshot/video — n/a: no visible change, and *no test asserts a behaviour that does not exist*
- [x] No-touch paths untouched — `packages/render-three/**` gained exactly the two named files; `index.ts` was
  **not** touched (see Deviation 5)
- [x] No new canon invented — the mobile row is `proposal: true`, and two desktop-row fields turned out to be
  proposals too (F-3, F-4); that is declared, not smoothed over

## Scope budget
1 h. One constants module, one test, one doc rewrite.

## Notes / open questions
- **Dependencies.** RNDR-002 (Batch F, post-v0.1). Nothing blocks on it.
- **XWR-4** — touch-to-action mapping plus the `isMobile` capability flag in `packages/input` (unowned stub today). Filed, not applied.
- **CCR-2** — 06's performance table gains a mobile column marked proposal.
- If a human later wants real mobile support, the split happens **inside `charpipe`** (generated reduced assets), never as a hand-made asset set.

## What landed (on `task/CHRP-004-mobile-readiness-constants`, branched from trunk at `066fea7`)

- **`packages/render-three/src/character-budget.ts`** (borrowed path; Renderer sign-off requested in the PR).
  `CharacterQualityTier` is `keyof typeof QUALITY_DPR_CAP`, so the table's three rows are exhaustive by
  construction — widen the DPR table and this file stops compiling rather than drifting.
  `CHARACTER_TIER_BUDGET: Record<CharacterQualityTier, CharacterTierBudget>` carries the six fields the packet
  names, with each row's provenance in the comment above it (06:394 for the two desktop instance caps,
  `07_mobile_risks_crs.md:20-25` for the mobile row). `attachmentPieces` is *derived*: the desktop rows are
  `CHARACTER_ATTACHMENT_PIECES` itself, the mobile row is that array filtered to cap/hair — so a fifth attachment
  piece cannot join the vocabulary without the mobile row being looked at.
  `characterTierBudget(tier, capability)` is the only rule in the file, and it is documented in full: the mobile
  row is reachable **only** when `capability.isMobile === true`, and it returns rows from the table by identity,
  never a copy.
- **`packages/render-three/src/character-budget.test.ts`** — 15 tests in three groups. *Table*: tier set equals
  `QUALITY_DPR_CAP`'s; 24/16 on the desktop rows; equality with `CHARACTER_INSTANCE_CEILING`; `proposal` true only
  on mobile, with mobile's cap strictly under the WebGL2 ceiling; `morphTargets` asserted with `toBe(false)` so a
  string cannot pass; attachment subsets stay inside the closed vocabulary; monotone draw distance and update rate;
  `maxDistinctAssets` compared against the **actual** `assets/characters/manifest.json` read from disk.
  *Resolution*: row identity, mobile-only reachability of `low`, the desktop-`low` case, and the no-invented-clamp
  case. *Guards*: the two boundary assertions below.
- **`docs/ws2/mobile.md`** — rewritten. The M1–M8 deck stays (it is the packet's other deliverable) and gains a
  *Table field* column, so whoever implements M2 knows which number it is implementing. Above it: the table as
  prose, per-field provenance, and the two things the table deliberately does not do. Below it: the four open
  items, because the implementer is the one who has to resolve them.
- **Nothing else.** `packages/render-three/src/index.ts` is untouched, no `apps/**` file changed, no
  `packages/shared/**` change, no content or asset touched, no CI or tooling change.

## Deviations from the packet's letter

1. **The packet never says what `low` means on a desktop; this had to decide.** `QUALITY_DPR_CAP.low` already means
   "pixel ratio 1" (`quality.ts:8`), which a desktop player may legitimately pick. If `low` also selected the
   mobile row, a desktop quality setting would thin the authority cast — a gameplay change, which 07:190 forbids
   the renderer from making. So `characterTierBudget("low", {})` returns the **`medium` (WebGL2) row**, citing
   06:401 ("do not let the WebGL2 fallback path degrade below playable"), and the mobile row needs
   `isMobile: true`. That implements the packet's acceptance line exactly, plus the fallback the line silently
   requires. It is one `if` and one test; if the human reads it the other way, both are cheap to flip.
2. **`maxDistinctAssets` does not shrink.** The packet presents it as a per-tier number; the honest answer is there
   is nothing to cut — the generic tier is already one shared body plus toggles (`07_mobile_risks_crs.md:13`), and
   CHRP-003 committed exactly two assets. All three rows carry `2`, held in a named local
   (`SHIPPED_CHARACTER_ASSETS`) rather than as a free-floating hope, and a test reads the manifest so a third
   committed asset fails loudly instead of silently outranking the table.
3. **24 and 16 are copied, not imported from `CHARACTER_INSTANCE_CEILING`.** That constant's own header
   (`gltf-character.ts:41-45`) says it exists only until this table does, so copying looks lazy — but
   `gltf-character.ts` imports `./resources` for real (`resources.ts:16` imports `three` as values), so importing
   its constant would pull Three.js into a file whose entire purpose is to be inert data with no caller. Equality
   is pinned by test instead, and retiring or re-keying the older constant is a Renderer decision (F-2).
4. **`proposal: false` on the desktop rows overstates how much of them is canon.** `drawDistanceMetres` (40/32) and
   `updateHz` (60/60) have no line in 06 at any tier — they come from the plan docs. The flag is therefore a
   statement about the **device class of the row** (is this the proposal row?), not a per-field claim; field-level
   provenance lives in the `mobile.md` table, which marks the draw-distance row "a proposal at **every** tier".
   Splitting the flag per field was rejected as ceremony nobody reads; hiding the gap would not have been honest.
   See F-3 and F-4.
5. **The table is not exported from the package root.** Line 48 says nothing in `apps/**` may import it, and
   `packages/render-three/src/index.ts` is explicitly not an owned path (line 19). Leaving it unexported makes the
   bundle claim structural instead of a hope about tree-shaking, and a guard asserts `index.ts` does not mention
   the module. The cost: until a Renderer packet adds the export, this table has no consumer at all.

## Findings

- **F-1 — M3's cap is not the kind of degradation 07:190 authorises.** "Hide the apron" and "spawn 8 authorities
  instead of 16" sit in the same table, but only the first is presentation: cast size decides what the player can be
  seen by. That is why this module ships data and zero enforcement, and why `maxCharacterInstancesPerZone` is *for*
  the workstream that spawns NPCs. Somebody still has to own that decision on the simulation side, and today nobody
  does — `packages/game-core`'s authority state machine has no notion of a budget. Flagging it here because a
  packet named "mobile-readiness" is the wrong place to quietly hand a gameplay knob to the renderer.
- **F-2 — the renderer now has two character-budget tables.** `CHARACTER_INSTANCE_CEILING`
  (`gltf-character.ts:47`) is keyed by `RendererBackend`; this one is keyed by quality tier. Its comment anticipated
  this module and called itself the interim minimum, so the intended end state is one table — but
  `gltf-character.ts` is not an owned path here, so the interim is pinned by a test instead of deleted. A Renderer
  packet should either re-key that constant onto `CHARACTER_TIER_BUDGET` or say why the two keys must stay separate
  (backend and tier are *not* the same axis: a WebGPU desktop can run on `medium`).
- **F-3 — the plan's own M2 numbers cannot both be true.** `07_mobile_risks_crs.md:21` requires named characters
  never culled inside 25 m *and* an 18 m mobile draw distance. A 25 m immunity inside an 18 m world is not a rule,
  it is a contradiction. `docs/ws2/mobile.md` records it, and a test asserts the clash
  (`low.drawDistanceMetres < 25`) so it stays a named debt rather than looking designed. Resolving it is M2's job,
  not this packet's — the fix could be an immunity floor above the tier radius, or dropping the immunity claim on
  mobile.
- **F-4 — two fields have no canon line at any tier.** `drawDistanceMetres` and `updateHz` come from the plan docs,
  not from 06, so the packet's framing (desktop rows cite 06:394; only the mobile row is a proposal) is not quite
  true of those two columns. CCR-2 needs to carry them, or a later packet should delete them; a number no one can
  cite is how arbitrary values become load-bearing.
- **F-5 — the capability object has no producer.** `isMobile` is XWR-4's to deliver and `packages/input` still has
  no owner, so every real call site would pass `{}` and never reach the mobile row. That is the correct posture for
  D-908 — mobile is unreachable on purpose — but it also means the resolution rule has only ever been exercised by
  this packet's own tests. Nobody should read the green suite as evidence that a device could be detected.

## Verification (measured on this branch, after the final edit)

| Gate | Command | Result |
| --- | --- | --- |
| Lint | `pnpm lint` | pass — `eslint .` clean, package-boundary rule included. One `consistent-type-imports` error on the new module was fixed in place (`QUALITY_DPR_CAP` is used only in `keyof typeof`) |
| Typecheck | `pnpm typecheck` | pass — 16 workspace projects + root `tsconfig.tests.json` |
| Unit | `pnpm test` | pass — **53 files / 1137 tests**; DSGN-002's row was 52 / 1122, and the +1 file / +15 tests is exactly this packet's file |
| Integration | `pnpm test:integration` | pass — 6 files / 39 tests, **unchanged**; n/a per the packet (nothing cross-package to integrate) |
| Build | `pnpm build` | pass — **byte-identical chunk set** to the ARCH-003 / RNDR-002 / DSGN-001 / DSGN-002 row: `rapier-tMBXwmGl.js` 4,336.73 kB, `index-BYwpi_4x.js` 831.84 kB, `gltf-loader-BDh1kgPu.js` 47.05 kB, `three.webgpu-DwerPy5y.js` 744.41 kB, `index-DsvRwXOX.css` 1.21 kB, **78 modules transformed** (unchanged). This is the packet's real acceptance proof: an inert module that adds nothing to the bundle |
| Content | `pnpm content:validate` | pass — 12 files, 316 records, 0 errors, 13 warnings (the same ledgered 13; nothing here touches content) |
| Assets | `pnpm assets:validate` | pass — 1 manifest, 2 entries — and read by the new test as the source for `maxDistinctAssets` |
| Container | `pnpm docker:build` | **not run** — no docker daemon on this box; n/a per the packet, `deploy/**` untouched |
| Browser smoke | `pnpm test:e2e` | pass — 7/7 unchanged; n/a per the packet ("nothing implements the behaviours"), and it drives `apps/web`, which cannot reach this module |
| Guard | the two boundary tests in `character-budget.test.ts` | pass — a recursive walk of `apps/**` (asserted non-empty so it cannot pass vacuously) finds no reference to `character-budget`; `packages/render-three/src/index.ts` does not re-export it |

No screenshot or video: there is no visible change to photograph, and inventing a browser assertion for a table no
runtime reads would be exactly the "test asserts a behaviour that does not exist" the packet's Deliverable forbids.

## Not done (acceptance this packet did not meet)

- **The guard is not ARCH-003's import-boundary kit.** The packet asked for the guard "same style as ARCH-003's
  deferred kit". That kit still does not exist — ARCH-003 deferred it — so this packet built its own: a filesystem
  scan of `apps/**` plus a package-root re-export check, living in the render-three unit project. It catches the
  failure mode the bullet cares about (a composition root starting to read the table), but it is string matching
  over sources rather than a module-graph check, and it protects one package rather than the repo. Whoever builds
  the deferred kit should absorb both assertions.
- **Nothing consumes the table.** Deliberate, and required by the packet (lines 41 and 48), but it means no
  measurement proves a tier actually reduces anything: no renderer path reads a cap. The tests prove the table is
  self-consistent and unreferenced, which is all this packet can honestly claim.
- **No mobile device, no playtest, no canonical mobile column.** Q7 keeps the mobile row a proposal and this packet
  changes nothing about that status.

## Cross-workstream requests

- **Renderer sign-off (08:82) — the ask in this PR.** Two new files under `packages/render-three/src/`:
  `character-budget.ts` and `character-budget.test.ts`. No existing file in that package was edited.
- **Renderer follow-up (non-blocking, new).** Retire or re-key `CHARACTER_INSTANCE_CEILING` onto
  `CHARACTER_TIER_BUDGET` (F-2). Not attempted here: `gltf-character.ts` is a no-touch path for this packet.
- **XWR-4 — unchanged, still open.** An owner for `packages/input`, touch → action-id mapping, and the `isMobile`
  capability flag this table is written to receive (F-5). Blocks nothing today.
- No `packages/shared/**` request; nothing here needs a shared type.

## Context change requests (filed here, never edited into context docs; D-807)

- **CCR-2 (filed by CHAR-002, `07_mobile_risks_crs.md:70`) — it finally has a payload.** The three-row table in
  `docs/ws2/mobile.md` is ready to drop beside 06:375-394's performance table as a third column marked **proposal**.
  It also needs two rows 06 has never carried, because this packet had to take them from plan docs instead:
  **per-tier draw distance** and **character update rate** (F-4).
- No new CCR. `docs/context/**` untouched.
