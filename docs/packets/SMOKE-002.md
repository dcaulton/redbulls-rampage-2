# TASK PACKET: SMOKE-002 — the browser smoke gate measures the simulation, not the runner

## Packet ID
SMOKE-002

## Workstream
Quality / CI — the same lane as SMOKE-001, which built the gate this packet repairs. No package, no
shared contract, no content.

## Status / wave position
Unplanned. Opened by ARCH-004's CI run, which went red on `e2e/smoke.spec.ts` — "Roger is simulated by
real Rapier: gravity integrates on the fixed step" — while ARCH-004 itself touched nothing the loop,
Rapier, or the boot sequence can see. Branched from `main`, not stacked on `ARCH-004`: nothing in it
depends on that contract change. See the sequencing note at the bottom.

## Objective
Make the browser smoke gate's physics and loop assertions independent of the machine that runs them.
Three of the seven tests sized a *simulation* window with a wall-clock sleep and then asserted a
distance, which is really an assertion about the runner's frame rate: `createFixedLoop` grants a frame
at most `maxStepsPerFrame` (5) fixed steps and drops the rest of the backlog, so ticks per second is
`min(60, 5 × fps)` and a software-GL runner legitimately simulates in slow motion. On a CI runner 300 ms
of sleep bought **nine** fixed steps and 0.32 m of fall instead of the 18 steps and 1.10 m this box
produces at 1× — that gap is the red run, with Rapier integrating gravity correctly the whole time.

## Owned files / paths
- `e2e/smoke.spec.ts` — the three timing-shaped tests, plus the tick-gated helpers they now share
  (`advanceTicks`, `waitForTicks`, `readClock`, `readPlayer`, `velocityGain`, `fallDistance`,
  `expectFell`) and the restated `GRAVITY_Y` / `FIXED_STEP_S` / `MAX_STEPS_PER_FRAME` constants.
- `docs/packets/SMOKE-002.md`, `docs/packets/LOG.md`, `PACKETS.md`

## No-touch files / paths
- `playwright.config.ts` — the harness and its SwiftShader flag set are not at fault; the assertions
  were. Untouched on purpose.
- `packages/**`, including `packages/game-core/src/core/fixed-loop.ts` — the 5-step backlog cap is
  canon behaviour (03_CORE_LOOP.md "max ~5 steps per frame"), not a bug to "fix" to make a test greener.
- `apps/**` — the app boots as shipped and needed nothing.
- `.github/**` — no workflow change; the gate's command is unchanged.
- `docs/context/**` — read-only for agents (08:417).
- `tools/**`, `assets/**`, and `e2e/**` beyond the one spec.

## Context docs to read
- Required: 03_CORE_LOOP.md (accumulator, the step cap, dropped backlog as a visible hitch),
  07_TECH_ARCHITECTURE.md (the fixed loop, D-708, cutscene pause), 08_AGENT_WORKFLOW.md (08:446, and
  08:453 on what a red gate must say), 09_ACCEPTANCE_AND_RISKS.md
- Also: `docs/packets/SMOKE-001.md` — this gate's own packet, whose close-out already recorded one
  wall-clock race in this file and fixed it by polling `ticks`.

## Canon references
- D-708 (variable-rate render, fixed-rate simulation); 03_CORE_LOOP.md "max ~5 steps per frame"
- 08:446 ("Playwright smoke passes on WebGL2 fallback") — kept true, not loosened
- 07:238 (sim time frozen while a cutscene plays); 07:389 (debug overlay identity)
- SMOKE-001 F-1 (the one-body world the capsule free-falls through) — still asserted, still annotated

## Contracts consumed
- `window.__rbr2__`, read structurally as always: `loop.stats` (`FixedLoopStats`),
  `physics.world.status/getTransform/getVelocity`, `cutscene.*`, `heat.addHeat`, `bus.on`
- `DEFAULT_GRAVITY` and `DEFAULT_FIXED_STEP_HZ` — restated as constants in the spec, because `e2e/**`
  is not admitted past the composition root's boundary
- `RapierPhysics.getVelocity`, the adapter's linear-velocity read-back (it becomes contract surface
  when `ARCH-004` lands, so nothing here waits on that)

## Contracts produced or changed
- None. No `packages/shared/**` change, so this packet needs no architecture approval.
- New convention, inside one file: **a simulation window in a browser test is measured in fixed steps,
  never in wall clock.** `main` had five `page.waitForTimeout` calls in the three timing-shaped tests;
  **none remain.** Every window that needed simulation time now asks the loop for it (`waitForTicks`), and
  the one measurement that is genuinely about wall time — how long a window took — is reported, not
  asserted.

## Content IDs touched
- `cutscene.class_bored` — driven, not edited.

## Deliverable
`e2e/smoke.spec.ts` with tick-gated windows and a closed-form oracle for integration, this packet file,
the tracker row, and the measurement record in `LOG.md`.

## Acceptance tests
- Unit: n/a — this packet changes the browser layer only.
- Integration: n/a — `node` cannot drive the loop's `requestAnimationFrame`.
- Content validation: unchanged, still exits 0.
- Manual/smoke:
  1. `pnpm build && pnpm test:e2e` — three consecutive clean runs on an unloaded box.
  2. A temporary CPU-throttled harness (`Emulation.setCPUThrottlingRate`, the gate's own Chrome flag
     set, thrown away afterwards — a diagnostic, not a committed fixture) that first reproduces the CI
     failure with the *old* assertion, then runs the *new* oracles at 1×/4×/8×/16×/32×. Supplemented by a
     second starvation harness with no emulation at all — the same page raster-starved at 3840×2160 —
     because the throttle knob turned out to be a noisy proxy (F-6).
  3. The real gate pinned to one core (`taskset -c 0 pnpm test:e2e`) as a CI-runner proxy.

## Verification record

Measured on `task/SMOKE-002-ci-deterministic-smoke` (branched from `main` at `296762d`) with this diff
applied, on the dev box — 16 cores, SwiftShader (llvmpipe) for WebGL. `RBR2_NO_SKIPS` unset.

### Gate battery — `/tmp/gates_final3.log`, every stage exit 0

| Gate | Command | Result |
| --- | --- | --- |
| Lint | `pnpm lint` | exit 0, **0 warnings** — and it did not start there: an earlier battery was red on `no-console` at the sim-rate line this packet adds (`e2e/smoke.spec.ts:329`). Fixed inside the spec with `console.warn`, which `eslint.config.js:113` allows, rather than widening the Architecture-owned ruleset — the call DEPLOY-001 made at its own F-4 |
| Typecheck | `pnpm typecheck` | exit 0 — every package plus the root `tsconfig.tests.json` |
| Build | `pnpm build` | exit 0, `✓ built in 4.97s` — five chunks at the same hashes as CHRP-004 / ARCH-003 / RNDR-002 (`rapier-tMBXwmGl.js` 4,336.73 kB, `index-BYwpi_4x.js` 831.84 kB, `gltf-loader-BDh1kgPu.js` 47.05 kB, `three.webgpu-DwerPy5y.js` 744.41 kB, `index-DsvRwXOX.css` 1.21 kB) |
| Unit | `pnpm test` | exit 0 — **1137 passed / 53 files** |
| Integration | `pnpm test:integration` | exit 0 — **39 passed / 6 files** |
| Content | `pnpm content:validate` | exit 0 — 12 files / 316 records / 0 errors / 13 warnings, the ledgered `cue.*` / `bark.*` / `item.*` warnings unchanged |
| Assets | `pnpm assets:validate` | exit 0 — 1 manifest, 2 entries, 0 errors, 0 warnings |
| Browser smoke | `pnpm test:e2e` ×3 back to back | exit 0, **7 passed** every run — 8.9 s, 6.1 s, 9.2 s |
| CI-runner proxy | `taskset -c 0 pnpm test:e2e` | exit 0 — **7 passed** in 16.6 s with 15 of the 16 cores hidden |
| Loop window under starvation | `/tmp/loopfix2.log` | exit 0 ×7 — the timing tests twice under the real gate, twice pinned to one core, once on two cores, plus the diagnostic copies at CDP 8× and 32× and at 3840×2160 |
| Container | `pnpm docker:build` | **not run** — no docker daemon here, `deploy/**` untouched |

### Starvation harness A — CDP `Emulation.setCPUThrottlingRate`

A throwaway spec (temp dir, temp `playwright.config.ts`, the gate's own Chrome flags, the gate's own
`vite preview`) that runs, on one page load per rate, both windows side by side: the shipped one
(`waitForTimeout(300)` then measure) and the tick-gated one (`advanceTicks(20)` then measure). Raw JSON as
emitted (`fall` is metres the capsule covers in the window; `old_passes` is the wall of the assertion CI
ran, `fall > 0.5 m`; `Δv` is the 20-step velocity gain, whose closed form at `GRAVITY_Y = −24` is −8.00000):

| Rate | fps | ticks the 300 ms sleep bought | wall ms | old: fall | old passes? | new: Δv | pos. error vs discrete sum |
| --- | --- | --- | --- | --- | --- | --- | --- |
| 1× | 56.1 | 18 | 303 | 1.0950 m | yes | −8.00003 | 0.0500 m |
| 4× | 39.6 | 17 | 303 | 0.9775 m | yes | −8.00002 | 0.0500 m |
| 8× | **1.4** | **5** | 739 | **0.0875 m** | **no** | −8.00001 | 0.0500 m |
| 16× | 18.6 | 22 | 323 | 1.7783 m | yes | −8.00003 | 0.0500 m |

The 8× row is the CI failure, reproduced on the same machine: the sleep bought 5 fixed steps instead of
18, the distance band rejected physics that its own velocity reading says is exact (0.4 ppm off closed
form), and the tick-gated assertion on the same page in the same run stayed green. The position error is
flat at 0.05 m — one step's worth of ambiguity, independent of frame rate — which is why F-3 puts the
strict test on velocity and leaves position as a band.

Same harness, whole spec (both timing tests only, `--grep`), old assertions vs shipped assertions:

| Rate | old spec | shipped spec |
| --- | --- | --- |
| 1× / 4× / 16× / 32× | passed | passed |
| 8× | **failed (exit 1)** — passed on rerun | passed |

That 8× single-failure-plus-rerun is the honest characterisation of the old gate: a flake whose frequency
rises as the machine slows, which is what CI had been showing. (`retries: 0` in `playwright.config.ts` is
why it shows as red rather than as a retry.)

### Starvation harness B — raster load, no throttle knob

Same page at 3840×2160 (`deviceScaleFactor: 2`, ~16.6 M pixels through SwiftShader): 9.96 fps, 79.2 ms
mean frames, no emulation involved. The 300 ms sleep bought **18** ticks where 60 were asked for. The
tick-gated window of 31 steps measured `Δv = −12.39997` against a closed form of −12.40000 (2.4 ppm) and a
fall of 15.4225 m against the discrete 31-step sum of 15.50000 m — 0.0775 m, inside the one-step
`|vy|·dt` band the shipped assertion allows (which at that velocity is 0.21 m).

### The loop window: three floors that failed, then a window that does not care

The first drafts kept the loop test's one-second wall-clock window and argued about its floor. The table
below is that window measured on this box; the last row is three runs of *identical* code, which is the
whole argument.

| Condition (old wall-clock window) | ticks in the window | frames | ticks/s |
| --- | --- | --- | --- |
| unloaded, 16 cores | 59 / 59 | 59 / 34 | 58.8 / 58.1 |
| raster-starved, 3840×2160, no emulation | 50 | 17 | 49.9 |
| CDP throttle 32× | 32 | 9 | 30.5 |
| pinned to one core, `taskset -c 0` (three runs) | **42 / 35 / 20** | 12 / 8 / — | 42.0 / 33.5 / 20.0 |

Floors tried against it, and how each died:

| Candidate floor | Died at |
| --- | --- |
| `> 30` (as shipped on `main`) | CI: 35 ticks here would pass, the runner's ~30 did not — the red this packet exists for |
| `min(60·s, 5·frames) − 5` | 32× throttle: 83 against `>= 85` |
| `floor(0.8 × min(60·s, 5·frames)) − 5` | one-core run 2: 42 against `>= 43` (runs 1 and 3 had passed it) |
| `20 × seconds` | one-core run 3: 20 against `>= 21` |

The final test drops the wall-clock window: `waitForTicks(before + WINDOW_TICKS)` with
`WINDOW_TICKS = 60`, and asserts `ticks ≥ 60`, `frames > 0`, `ticks ≤ 5 × frames`, `lastFrameMs > 0`,
`stepHz = 60`. Re-measured across the same starvations (`--grep 'fixed loop'`, and the diag copy for the
throttled/pixel rows):

| Condition (final tick-gated window) | fixed steps | frames | wall | reported rate |
| --- | --- | --- | --- | --- |
| unloaded, 16 cores (×2) | 63 / 65 | 54 / 33 | 1.01 s / 1.03 s | 62.6 / 63.2 ticks/s — 0.96× / 0.95× slow motion |
| pinned to two cores | 64 | 40 | 1.02 s | 62.6 ticks/s — 0.96× |
| pinned to one core (×2) | 62 / 63 | 13 / 13 | 2.00 s / 1.62 s | 30.9 / 39.0 ticks/s — 1.94× / 1.54× |
| CDP throttle 8× / 32× | 62 / 72 | 63 / 19 | 1.03 s / 2.05 s | 60.0 / 35.2 ticks/s |
| raster 3840×2160, no emulation | 64 | 31 | 1.31 s | 49.0 ticks/s — 1.23× |

Seven runs across five starvation profiles, every one clearing both bounds; the tightest is 62 steps
through 13 frames — 4.8 steps per frame against the cap of 5, which is the loop behaving exactly as
03_CORE_LOOP.md specifies rather than a margin waiting to fail. The slow-motion figure is printed by the
test itself (finding F-1) so that a runner drifting into quarter-real-time shows up in a report instead of
in a green row.

### What the CI failure actually was

The CI window bought about **nine fixed steps**. That is not a guess about frame rate; it is the shipped
threshold inverted: with `GRAVITY_Y = −24` and `dt = 1/60`, `n` steps from rest cover
`24·dt²·n(n+1)/2` metres, and CI's measured 0.32017 m is that expression at `n = 9` (0.300 m) — nine steps
in a 300 ms sleep, i.e. ~30 ticks/s. The neighbouring CI assertion independently put the loop at 35 ticks
in a one-second window, which is exactly `5 × 7`: seven rendered frames a second, the loop pinned to its
five-steps-per-frame cap. Read the other way, the old `> 0.5 m` floor is a demand for **twelve** steps in a
300 ms window — at the cap, at least eight rendered fps from a software-GL runner. It was a frame-rate
assertion wearing a physics label, and Rapier was integrating gravity correctly at every one of those
steps; the spec's own message ("Rapier is not integrating gravity correctly") was wrong.

## Definition of done checklist

- [x] Lint passes — exit 0, 0 warnings, after the `no-console` catch on this diff's own sim-rate line
      (fixed with `console.warn` inside the spec; `eslint.config.js` untouched)
- [x] Typecheck passes — exit 0
- [x] Unit tests added and passing — n/a, no unit scope; the suite still passes (1137 tests / 53 files)
- [x] Integration tests added and passing — n/a; the suite still passes (39 / 6)
- [x] Content validation passes — unchanged, exit 0
- [x] Build passes — exit 0
- [ ] Container build passes — **not run**: no docker daemon on this box, `deploy/**` untouched
- [x] Playwright smoke passes — this packet: three clean runs (8.9 s, 6.1 s, 9.2 s), a one-core run at
      16.6 s, and the two timing tests green seven more times under starvation — one core, two cores, CDP 8×
      and 32×, 4K raster (`/tmp/loopfix2.log`, exit 0 ×7)
- [x] Debug labels for new interactables — n/a, no new entities
- [x] Docs updated — this file, `PACKETS.md`, `docs/packets/LOG.md`
- [ ] Smoke screenshot attached — the gate writes `smoke-boot.png` into its own report
      (`artifacts/playwright-report`); an agent cannot attach files to a PR body, so a human should paste
      it from the run
- [x] No-touch paths untouched — `git diff --name-only main...HEAD` is `e2e/smoke.spec.ts` plus the three
      doc files under owned paths
- [x] No new canon invented — no `docs/context/**` edit, no CCR

## Scope budget
Planned 1h. The findings F-1…F-6 above are what the measuring produced; read them before re-tuning any
threshold in this file. The wall-clock-to-tick rewrite of the three timing-shaped tests is the whole diff;
the rest is the evidence that the thresholds are now the loop's, not the machine's. The loop test cost more
than its share of that hour: three floors went red on this box before the window came off the wall clock
entirely (F-5).

## Notes / open questions

**Findings.**

- **F-1 — the gate can no longer tell you the game ran in real time, and that is by design.** With the
  5-step cap and the 250 ms frame clamp, a 7 fps machine simulates at roughly 8× slow motion, and the
  loop already counts the shortfall in `stats.backlogDrops` / `stats.droppedTicks` (both on the debug
  overlay since CORE-001). This packet deliberately does not assert "wall clock ≈ sim time", because on
  a GPU-less runner that is false and honest. The rate is not lost, though: the loop test prints what its
  window cost (`N ticks/s, M× slow motion`), so a runner drifting into quarter-real-time appears in a report
  instead of becoming a gate. Whether the project wants a *perf* gate for that
  property — real GPU, or a fixed frame driver — is a human call, not a smoke-gate call.
- **F-2 — the wall-clock couplings were a latent flake from the day this gate was written.** SMOKE-001's
  close-out records a single `ticks` read losing its race "on this test's third run" and fixes it by
  polling; three more windows in the same file were the same bug class and stayed invisible until CI
  hardware ran slower than the dev box. Any new browser assertion that sleeps before asserting a
  simulation value should be written in ticks from the start.
- **F-3 — velocity, not position, is the exact oracle.** Measured: over 20 fixed steps `Δvy` matched
  `gravity × dt × n` to 1 ppm at every throttle rate tried, including a run at 1.4 fps. Position carries
  a one-step boundary ambiguity (`|vy| · dt`, up to 0.2 m once the capsule is moving), and the discrete
  step sum differs from continuous `½gt²` by 0.1 m at 20 steps — so a distance assertion has to be a
  band, and a band is where flake comes from. Position is still asserted, as the band, because a world
  whose body integrates velocity and never moves is broken.
- **F-4 — this Rapier build shows no usable linear damping on the capsule.**
  `packages/physics-rapier/src/rapier-physics-adapter.test.ts:521` attributes slack in a bound to
  "Rapier's default 0.01 linear damping"; the browser measurement shows 4 ppm of velocity error over 20
  steps, which is not what 0.01 damping looks like. No damping tolerance is booked in the spec. Flagged
  for Physics (PLY-002 owns the adapter's read-backs) rather than settled here.
- **F-5 — the loop's per-frame budget is a ceiling, not a floor, and every floor drawn under it turned
  out to be a frame-rate assertion.** The fixed-loop test originally demanded a flat `> 30` ticks from a
  one-second wall-clock window; that measured 35 on the CI runner against 60 here. Three replacements were
  tried and measured, in order:
  1. `ticks ≥ min(60·s, 5·frames) − 5` — red at 32× CPU throttle, 83 delivered against a 90 floor.
  2. `ticks ≥ floor(0.8 × min(60·s, 5·frames)) − 5` — passed every throttled run, then went red on the
     one-core proxy with the *same code* twice green before it: 42 delivered against a floor of 43.
  3. `ticks ≥ 20 × seconds` (a third of real time) — passed at 32× throttle (30.5 ticks/s), then went red
     on a second one-core run: 20 delivered against a floor of 21.

  The reason all three fail is that tick throughput below the cap is a property of the machine: a fixed
  step is a real Rapier `world.step()`, and one core shared by Chrome, SwiftShader and the preview server
  delivered 42, 35 and 20 ticks in identical one-second windows on three runs of identical code. So the
  window itself moved onto the loop's counter — `waitForTicks(before + 60)` — and the test asserts only
  what is exact at any frame rate: sixty fixed steps arrived, at least one frame rendered alongside them,
  and `ticks ≤ 5 × frames`, which is the spiral-of-death cap stated as an identity (sixty steps cannot
  arrive in fewer than twelve frames). What that gives up is stated in the test: the sim *rate* is now
  printed (`N ticks/s, M× slow motion`) and not policed, and a loop that stepped once per rendered frame
  at 60 fps would look healthy here — it is caught the moment fps falls under twelve, where the cap binds.
- **F-6 — CDP CPU throttling is a noisy proxy for a starved runner; pixel load is a faithful one.**
  `Emulation.setCPUThrottlingRate` on the gate's own Chrome produced non-monotonic frame rates — 56 fps
  at 1×, 1.4 fps at 8×, 18.6 fps at 16× — so "the old assertion fails at 8×" is a flake rate, not a
  reproduction: the same throttled command passed on a rerun. Rendering the same scene at 3840×2160
  through SwiftShader starves the loop deterministically (9.96 fps, ~79 ms frames — the neighbourhood
  the CI failure implies). If a throttled smoke project is ever added to `playwright.config.ts`, starve
  it by pixels and `deviceScaleFactor`, not by this knob.

**Sequencing — this packet is what un-blocks ARCH-004's PR.** `task/ARCH-004-camera-contract` is green
on every gate locally and red on this smoke test in CI. Neither branch touches the other's files, so
merge SMOKE-002 first and ARCH-004 goes green on a trivial rebase; landing ARCH-004 first leaves its CI
red on a failure it did not cause.

**Not done here, deliberately.**
- No committed throttled-CPU fixture. It wants a CDP seam in `playwright.config.ts` and a second
  Playwright project, which is a Tooling/CI decision about how slow the gate is allowed to get. The
  harness behind the numbers in `LOG.md` is described well enough to rebuild in ten minutes.
- No retry added. `retries: 0` is SMOKE-001's rule and this packet keeps it: the fix is the assertion,
  not the re-roll.

**CCR for the context docs.** None. 03_CORE_LOOP.md describes the step cap correctly; it was the tests
that had stopped reading it.


## Handover — opening the PR

This box has no `gh` CLI and no `GITHUB_TOKEN`, so the agent pushes the branch and stops there.

- Branch: `task/SMOKE-002-ci-deterministic-smoke` — a single commit on `main` at `296762d`, pushed to
  `origin`. (`git rev-parse HEAD` on the branch is the hash; it is not quoted here because amending this
  packet to quote it would change it.)
- Compare link: <https://github.com/dcaulton/redbulls-rampage-2/compare/main...task/SMOKE-002-ci-deterministic-smoke?expand=1>
- Title: `SMOKE-002: browser smoke measures the fixed loop, not the runner's frame rate`
- Body: paste the block below. The `smoke-boot.png` in `artifacts/playwright-report/` from the last
  `pnpm test:e2e` is the screenshot this packet cannot attach.

```markdown
## Packet ID

`SMOKE-002` — packet file: `docs/packets/SMOKE-002.md`

## Objective

`ARCH-004`'s PR CI went red on `e2e/smoke.spec.ts > Gravity integrates on the fixed step`
(`Expected: > 0.5`, `Received: -0.32017`) with no physics change in that diff. The assertion was a
frame-rate test wearing a physics label: `createFixedLoop` grants a frame at most
`MAX_STEPS_PER_FRAME = 5` fixed steps and drops the backlog, so a wall-clock sleep buys
`min(60·s, 5·frames)` steps and silently demanded ≥ 8 rendered fps from a SwiftShader runner. This packet
makes the smoke gate measure the simulation instead of the machine, and changes no production behaviour.

## Owned paths

- `e2e/smoke.spec.ts`
- `docs/packets/SMOKE-002.md`
- `docs/packets/LOG.md`
- `PACKETS.md`

## No-touch confirmation

- [x] No file outside the packet's owned paths was modified (`git diff --name-only main...HEAD` reviewed —
      the four paths above, nothing else; `playwright.config.ts`, `.github/**`, `packages/**` and
      `apps/**` untouched).
- [x] `docs/context/**` untouched — context changes go through the section below.
- Cross-workstream edits (must be empty unless human pre-approved): none

## Context change requests

- none — `03_CORE_LOOP.md` describes the per-frame step cap correctly; it was the tests that had stopped
  reading it.

## Cross-workstream / shared-interface requests

- none — no `packages/shared/**` change. One heads-up for Architecture: `MAX_STEPS_PER_FRAME` is now a
  literal inside the spec (the spec held the only live import of it in the repo, and `ARCH-004` replaces
  that import with `stepRenderFrame`). If `ARCH-004` would rather the constant were re-exported from
  `game-core`'s public surface for test use, that is a one-line follow-up.

## Acceptance tests run

| Gate | Command | Result |
| --- | --- | --- |
| Lint | `pnpm lint` | pass — exit 0, 0 warnings (after this diff's own `no-console` catch: the sim-rate line was a `console.log`; fixed with `console.warn` in the spec, `eslint.config.js` untouched) |
| Typecheck | `pnpm typecheck` | pass — exit 0 |
| Unit | `pnpm test` | pass — exit 0, 1137 tests / 53 files (no new unit scope) |
| Integration | `pnpm test:integration` | pass — exit 0, 39 tests / 6 files (no new integration scope) |
| Content validation | `pnpm content:validate` | pass — exit 0, 12 files / 316 records / 0 errors / 13 warnings, unchanged |
| Asset manifest | `pnpm assets:validate` | pass — exit 0, 1 manifest / 2 entries / 0 errors / 0 warnings |
| Build | `pnpm build` | pass — exit 0, five chunks at the same hashes as `main` (no app code in the diff) |
| Container | `pnpm docker:build` | not run — no docker daemon on the dev box, `deploy/**` untouched |
| Browser smoke | `pnpm test:e2e` | pass — 7/7 three consecutive runs (8.9 s, 6.1 s, 9.2 s); 7/7 pinned to one core with `taskset -c 0` (16.6 s); timing tests green a further 7× under starvation (one core, two cores, CDP 8× and 32×, 4K raster) |

## Smoke evidence

No visible change: the diff is test-only and `pnpm build` emits byte-identical chunks, so there is nothing
new to screenshot. The gate's own screenshot for the run is `smoke-boot.png` inside
`artifacts/playwright-report/` — an agent cannot attach files to a PR body, so a human should paste it.
Textual evidence from this run: the loop window reported
`65 fixed steps over 20 frames in 1.39 s — 46.7 ticks/s, 1.29× slow motion` pinned to one core, and
`63 steps over 54 frames in 1.01 s — 62.6 ticks/s, 0.96×` unloaded.

## Definition of done (all fourteen — 08:166-183)

- [x] Lint passes
- [x] Typecheck passes in strict mode
- [x] Unit tests are added and passing for new logic — n/a, no new unit logic; suite green (1137/53)
- [x] Integration tests are added and passing where the packet touches cross-system behavior — n/a; suite
      green (39/6)
- [x] Content validation passes if JSON content, schemas, or content IDs changed — unchanged, exit 0
- [x] Build (`pnpm build`) passes
- [ ] Container build passes if `deploy/**` or build config changed — **not run**: no docker daemon on the
      dev box; nothing under `deploy/**` or build config is in this diff
- [x] Playwright smoke passes if the packet affects boot, renderer selection, game loop, or gameplay — the
      whole point of the packet; see the gate table above
- [x] Debug labels exist for any new interactable, entity, zone hook, or content record — n/a, no new
      entities
- [x] Docs: needed context-doc changes noted here; no `docs/context/*` edits
- [ ] Smoke evidence attached for any visible change — no visible change; the gate's own `smoke-boot.png`
      is available for a human to attach
- [x] No-touch compliance
- [x] No invented canon
- [x] Commit and PR hygiene: conventional commits, this template filled, packet ID linked

## Notes / open questions

- **What changed in the tests.** Windows open and close on `loop.stats.ticks` (`advanceTicks` /
  `waitForTicks`), never on `page.waitForTimeout` — no wall-clock simulation window remains in the file.
  Gravity is asserted against a closed-form velocity oracle (`Δvy = GRAVITY_Y · dt · n`, measured −8.00001
  against −8.00000 for 20 steps at throttle 1×/4×/8×/16×), with fall distance kept as a bounded one-step
  slack band. The loop-budget test waits for `WINDOW_TICKS = 60` fixed steps instead of sleeping a second,
  then asserts `ticks ≥ 60`, `frames > 0`, `ticks ≤ 5 × frames` (the spiral-of-death cap as an identity),
  `lastFrameMs > 0` and `stepHz = 60`.
- **What that gives up, stated plainly.** The sim *rate* is now logged (`N ticks/s, M× slow motion`) and not
  asserted: a loop that stepped exactly once per rendered frame would pass above twelve fps, where the cap
  stops binding. Three earlier floors — the exact ceiling, `0.8 × ceiling − 5`, and `20 × seconds` — all went
  red on this box, two of them on a single core running code that had passed twice before. Tick throughput
  below the cap is a property of the machine; policing it in a smoke gate re-creates the bug this packet
  fixes. A perf gate for real-time drift is a separate packet with a real GPU or a fixed frame driver
  (finding F-1).
- **The diagnosis, in one line.** Rapier was integrating gravity correctly at every step; CI's −0.32017 m is
  exactly nine steps' worth of fall, and the neighbouring assertion's 35 ticks in a one-second window is
  exactly `5 × 7` — a seven-fps runner pinned to the per-frame cap.
- **Throttled fixtures are deliberately not committed.** CDP `Emulation.setCPUThrottlingRate` proved a noisy
  proxy (1.4 fps and 29.8 fps from the same command on reruns — F-6); a 3840×2160 raster load starves the
  loop reproducibly (9.96 fps). Adding either to `playwright.config.ts` is a Tooling/CI call about how slow
  this gate may get.
- **Sequencing.** `task/ARCH-004-camera-contract` (`d16647b`) is green on every gate locally and red in CI on
  the assertion this packet replaces. Neither branch touches the other's files — merging this first turns
  `ARCH-004` green on a trivial rebase.
```

