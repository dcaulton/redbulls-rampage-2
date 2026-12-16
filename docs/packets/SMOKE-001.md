# TASK PACKET: SMOKE-001 — Playwright browser smoke on the WebGL2 fallback

## Packet ID
SMOKE-001

## Workstream
Quality / CI — the first gate that runs the shipped artifact in a real browser.

## Objective
Make 08:446 ("Playwright smoke passes on WebGL2 fallback") a fact instead of a skip record. Every
test in this repo before this packet drove `MockRenderer` and `MockPhysics` under `node`; nothing had
ever built a Rapier world from WASM or handed a GL driver a shader. This packet stands up the harness
and the first seven assertions over the built `apps/web/dist`.

## Owned files / paths
- `playwright.config.ts` (created)
- `e2e/smoke.spec.ts` (created)
- `package.json` — `test:e2e` stops calling the skip gate, `e2e:report` added, `@playwright/test` added
- `tsconfig.tests.json` — `e2e/**` and `playwright.config.ts` join the typecheck project
- `tools/ci/skip-gate.mjs` — Architecture-owned; drops the two retired entries
- `tools/ci/README.md` — the `#e2e` section rewritten
- `.github/workflows/ci.yml` — gate renamed, a Chrome-presence probe that falls back to Playwright
  Chromium, Playwright artifacts uploaded, and the stale "skips loudly until CONTENT-001" label on the
  content-validation step corrected (that gate has been real since PR #10; the label was the last thing in
  the workflow still claiming otherwise)
- `apps/web/index.html` — one `<link rel="icon">` line, see finding F-2
- `docs/packets/SMOKE-001.md`, `PACKETS.md`

## No-touch files / paths
- `packages/**` — no package needed a change, and none was made.
- `docs/context/**` — read-only for agents (08:417); CCRs are filed at the bottom instead.
- `apps/web/src/**` — the app was booted exactly as shipped and needed no change to pass.

## Context docs to read
- Required: 07_TECH_ARCHITECTURE.md (Boot sequence, Renderer abstraction, Testing, Cutscenes),
  08_AGENT_WORKFLOW.md (the Wave 1 line, skip rules at 08:453), 09_ACCEPTANCE_AND_RISKS.md
- Also: 06_UX_AND_PRESENTATION.md (heat must not be colour-only), 01/02 for the slice wording

## Canon references
- 08:446 (the acceptance line this packet answers), 08:453 (a skipping gate must report why),
  08:435-441 (the vertical slice: spawn, HUD heat/score, cutscene freezes, skip immediately)
- 07:131 step 4 (a save outranks `?debug=`), 07:238 (sim frozen during a cutscene), 07:389 (debug
  overlay identity), 07:399 (the fatal error screen), 07:435 (HUD mounts in `#ui-root`)
- D-704 (boot record), D-708 (fixed loop), and D-816 note 5 (`#stub-notice` retired by RNDR-001b)

## Contracts consumed
- `window.__rbr2__` — the boot record `apps/web/src/main.ts:176` publishes. Read *structurally* in the
  spec (`BootReport` / `PhysicsStatus` / `FixedLoopStats` re-declared locally), because no eslint rule
  admits `e2e/**` to `apps/web` internals. Nothing is imported from the app.
- `IPhysics.world.status() / getTransform()`, `DEFAULT_GRAVITY`, `DEFAULT_FIXED_STEP_HZ`
- `FixedLoopSystem` stats, `HeatSystem.addHeat`, `CutsceneManager.request/skip/simulationPaused`,
  `mountHud`'s `renderCount()`, `GameEventBus.on`

## Contracts produced or changed
- New gate: `pnpm test:e2e` runs `playwright test`. `tools/ci/skip-gate.mjs` lost its `e2e` and
  `test:e2e` entries — a gate that runs must never be routable through the skip ledger again.
- New env knobs: `RBR2_E2E_PORT`, and `RBR2_E2E_CHANNEL` where empty means Playwright's own Chromium.
- `apps/web/index.html` gained `<link rel="icon" href="data:,">` (F-2). No `packages/shared` change,
  so no architecture packet is required.

## Content IDs touched
- `cutscene.class_bored` — driven, not edited.

## Deliverable
`playwright.config.ts` (with the host-Chrome rationale and the SwiftShader flag set), `e2e/smoke.spec.ts`
(7 tests, each annotated where the slice's wording outruns what the page can drive), the CI artifact
upload, this packet file, and the tracker update. One production line changed: the favicon.

## Acceptance tests
- Unit: n/a — this packet *is* the test layer. Lint and `tsconfig.tests.json` must cover `e2e/`.
- Integration: n/a, deliberately — the `node` integration project cannot load WASM or GL, which is the
  whole reason this gate exists.
- Content validation: unchanged, still exits 0. `cutscene.class_bored` is driven here and validated there.
- Manual/smoke: `pnpm build && pnpm test:e2e` → 7 passed. The gate attaches its own screenshot
  (`smoke-boot.png`) plus the HTML report and per-failure traces under `artifacts/`.

## Definition of done checklist
- [x] Lint passes — `e2e/**` and `playwright.config.ts` are inside `eslint .`
- [x] Typecheck passes — `tsconfig.tests.json` collects `e2e/`
- [x] Unit tests added and passing — n/a, no unit scope
- [x] Integration tests added and passing — n/a
- [x] Content validation passes
- [x] Build passes
- [x] Container build passes — n/a, deploy untouched, stays skip-gated (DEPLOY-001)
- [x] Playwright smoke passes — 7/7, and it is the packet
- [x] Debug labels for new interactables — n/a, no new entities
- [x] Docs updated — this file, `PACKETS.md`, `tools/ci/README.md`
- [x] Smoke screenshot attached — produced by the gate itself
- [x] No-touch paths untouched
- [x] No new canon invented

## Scope budget
Planned 2h, took ~4h. The overage is all harness, none of it assertions: no browser binaries in this
workspace, and the two flag discoveries below.

## Notes / open questions

**Findings.** Three things this gate found that are not this packet's to fix:

- **F-1 — the real world has one body.** `boot.ts` creates the player character and nothing else; the
  `zone.hallway_north_1` blockout ships as content `apps/web` never loads into physics. Roger therefore
  free-falls through the floor forever. The gravity test asserts the fall and carries this as an `issue`
  annotation rather than encoding it as correct behaviour, because 08:435-436 ("Roger spawns at the north
  entrance", "one hallway zone streams") is not met by the world that actually exists. Owed by
  Map/Content. A smoke test is not allowed to invent a floor to make itself greener.
- **F-2 — the page had no icon.** Chrome auto-requests `/favicon.ico`, `vite preview` answers 404, and the
  strict console-error assertion reported a broken boot. Fixed here rather than by weakening the
  assertion; the `data:,` href is a placeholder standing where ART-001's branding will go.
- **F-3 — no score system.** The HUD shows `score: n/a` because nothing produces points. PRNK-001 XWR-1
  owns `points.base`; 08:440 stays half-covered until that lands.

**Two flag discoveries that shaped the harness.**

1. `?renderer=webgl2` is *authoritative* (`dev-flags.ts` rule 1): boot refuses to substitute a backend and
   shows the 07:399 error screen instead. That is what makes "passes on WebGL2" mean something — with no
   GPU the gate goes red rather than quietly testing a fallback nobody asked for. It also forces the
   SwiftShader flag set, and `--enable-unsafe-swiftshader` is mandatory on Chrome M137+.
2. `?debug=` **defaults to on** (`showDebugDefault: true`); `?debug=0` is the off switch. The first draft
   asserted the opposite and spent 15 seconds of `toBeHidden` polling learning that. The surviving test
   asserts both directions in one body so the pair cannot drift.

**Deliberate gaps, and why they are not skipped gates.**

- *No walking, no pranks.* `packages/input` is a two-constant stub, and boot's loop registers only physics
  and heat (`boot.ts:547`). With no input adapter and no prank executor in the running game, no key press
  can move Roger or start a prank. CORE-002 owns the drivable loop; the interaction work owns the trigger
  path. When those land this file grows a "spawn → walk → prank → heat rises" test and the `issue`
  annotations come off.
- *No pixel comparison.* Asserting rendered pixels against a software GL driver is a flake factory. The
  gate asserts a canvas with a non-zero backing store and the loop's frame counter, and leaves visual
  fidelity to human review.
- *One worker, zero retries.* Both the tick-rate and the freeze assertions are timing assertions; two
  browsers on one CPU make them lie, and a smoke test that needed a retry is a smoke test nobody trusts.
- *Video off.* Playwright renders video with its own ffmpeg binary — a download this workspace avoids by
  naming the host's Chrome. Traces carry the same timeline and more. The config documents how to re-enable
  it, including the install step CI would then need.

**One flake, fixed rather than retried.** The `?debug=0` case originally read `loop.stats.ticks` once to
prove the loop keeps running behind a panel that stopped painting. `bootGame` returns the moment
`window.__rbr2__` exists, which on a loaded machine is *before* the loop's first tick — so the read was a
race that lost on roughly one run in three. It now polls `ticks`. With retries at zero the only honest fix
was the poll; three clean consecutive runs followed (9.3s / 11.1s / 11.2s).

**CI.** `channel: "chrome"` rides the Google Chrome that has shipped in GitHub's `ubuntu-latest` image, which
is why the gate downloads no browser. `.github/workflows/ci.yml` now carries a "Browser for the smoke gate"
step that probes `google-chrome`: if it is there the step prints its version and the gate uses it; if it is
not, the step runs `playwright install --with-deps chromium` and exports `RBR2_E2E_CHANNEL=` (empty), which
`playwright.config.ts` reads as "use your own Chromium". A runner image that drops Chrome therefore changes
which browser the gate names, not whether the gate runs. The first CI run on this branch should still be read
for which branch of that probe it took.

**CCR for the context docs.** 08:446 says "spawn, move, trigger a prank stub"; the closest thing that
exists today is "boot, fall, freeze, skip". Either the Wave 1 table gains a drivable-slice line or 446 is
reworded. Per 08:417 this packet reports rather than edits.

**Close-out, after the merge.** PR #16 merged into `main` as `f9430bc` with both checks green. Three things
were settled by reading rather than by assuming:

1. **CI agrees with the local box.** The run on the merge commit
   ([#33](https://github.com/dcaulton/redbulls-rampage-2/actions/runs/49716968154)) completed `success` in
   1m34s, and `pnpm test:e2e` was re-run on `main` afterwards: 7 passed, 8.5s, exit 0.
2. **Its one annotation is not this packet's.** The single annotation on the run is GitHub's own warning
   that `actions/checkout@v4`, `actions/setup-node@v4`, `actions/upload-artifact@v4` and
   `pnpm/action-setup@v4` still target the deprecated Node 20 runner runtime. It is cosmetic today and
   eventually will not be; the version bump is a Tooling / Architecture change, not a reason to reopen this
   gate, so it is recorded here and left alone.
3. **The probe question from the CI note is still open, and stays open.** Which branch of the
   "Browser for the smoke gate" probe CI took — the runner's `google-chrome` or `playwright install
   chromium` — is not answerable from public run metadata: the job and its conclusion are visible, step
   output is not. The gate is known to have run and passed in CI; it has not been *observed* choosing a
   browser there. Read that step's output on the next CI run rather than trusting that `ubuntu-latest`
   still ships Chrome.

Bookkeeping closed with the packet: Wave 1 row 14 flipped to `MERGED`, the tracker's "Current packet" block
retired to the merged form, and the twelve merged `task/*` branches deleted from origin (08:207), each
confirmed an ancestor of `main` first.
