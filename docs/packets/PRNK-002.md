# PRNK-002 — the prank executor in the world: `boot()` builds it, and the prompt finally has something to press

**Status**: implemented; committed and pushed on `task/PRNK-002-executor-and-prompt-in-boot`; the PR body is handed over in
chat because this box has no `gh` and no `GITHUB_TOKEN` (AGENTS §1). See *Verification record* for what was measured and
*Definition of done* for what was not run.
**Human owner**: Dan
**Source**: `docs/ws4/01_sequence.md` §"order 2 — `PRNK-002`: the prank executor in the world" (lines 65–84)
**Depends on**: `PRNK-001` — `packages/game-core/src/pranks/executor.ts`, merged · `INT-001` — `packages/game-core/src/interaction/`, merged as **PR #53** at `cb99178`. This branch is cut from `main` at `cb99178`, so both dependencies are in its base. `PACKETS.md` row 1 still read "IN PROGRESS — PR not opened", which is stale next to that merge; the row is corrected in this
PR's docs commit and declared as a deviation there and in Notes, rather than changed silently.
**Blocks**: `SCI-001` (row 3) — see Deliverable 3. This packet pays points through a shell-side bridge so the award is real; the overlay's `score:` slot stays `n/a` because the score *system* is still SCI-001's.
**Satisfies**: ALIVE-1's middle; **D-743**, **D-744**, **D-745**.
**Written**: at completion, not at pickup. `PACKETS.md:272-275` states the convention (a packet file is written immediately before pickup); this packet was picked up and implemented before its file existed, so this is a record of what was built and measured, not a specification that preceded it. The break is stated rather than papered over.

**Branch**: `task/PRNK-002-executor-and-prompt-in-boot`, cut from `main` at `cb99178` (INT-001's merge).

**Owned paths** (`01_sequence.md:71-78`): `packages/content/src/index.ts` · `packages/game-core/src/pranks/**` *(composition only — executor internals are CORE-002's/PRNK-001's)* · `packages/game-core/src/index.ts` · `packages/render-three/src/vfx-ledger.ts` · `apps/web/src/boot.ts` · `apps/web/src/renderer-setup.ts` · `apps/web/src/prank-wiring.test.ts` (new) · `test/prank-executor-boot.test.ts` (new)

**Stop conditions** (the row's, unchanged): a prank that awards twice, a prank that advances during a cutscene, a new overlay segment, a new event, a VFX particle system.

---

## Objective

`createPrankExecutor` is constructed by `boot()`, registered with `SHIPPED_PRANKS`, and wired to its four sinks — heat, the VFX request list, the HUD callout and the score port — so that pressing `E` on the fire alarm walks the five stages and the hallway shows a marker at the alarm. Alongside it `INT-001`'s `InteractionPromptSystem` is constructed and put on the fixed loop: it was built to be the only thing that answers "is there something to press", and nothing on `main` built it.

## Background

Three facts made this the packet that makes Wave 4's row 1 visible.

- **The executor existed and nothing called it.** `docs/ws3/01_sequence.md` §6 handed that sentence to this wave, and `01_sequence.md:55` names it as the reason `INT-001` runs first.
- **The prompt system had nothing to prompt for.** `INT-001`'s Notes 1 and its tracker row both record that `@rbr2/content` exported no prank records and `boot()` constructed no `PrankExecutor`, so a wired shell there would have drawn a prompt that cannot act — the defect **D-741**'s candidate rule exists to prevent.
- **The content seam was one export deep.** `packages/content/src/index.ts` exported `SHIPPED_ZONES`, `SHIPPED_PROPS`, `SHIPPED_CHARACTERS` and `SHIPPED_CUTSCENES` — and no prank export at all, which is the state INT-001's own log paragraph measured (`docs/packets/LOG.md:1402-1403`). The pack had shipped the records — `packages/content/json/pranks/{fire_alarm,pull_my_finger}.json`, both parsed by `parsePrankDefinition`, both counted by `content:validate` as `pranks: 2`.

Observed on this machine, and load-bearing for the tests: `prop.fire_alarm.basic` carries `interactable: true`, `requiredVerb: "E"` and `hooks.on_interact: "prank.fire_alarm"`, while `prank.fire_alarm` carries `triggerVerb: "pull"`, `requiredProps: ["prop.fire_alarm.basic"]`, `allowedZones: ["zone.hallway*"]`, `cooldownSeconds: 30`, `heatDelta: 2`, `points: { base: 150 }`, and an `effectSteps` list with exactly one `vfx.*` entry (`vfx.steam_burst`). That pair is pinned by V-9 below — and it is also the source of finding **F-1**.

**Deviations from the owned set, declared here and in the PR body:**

- **DEV-1** — `apps/web/src/prank-wiring.ts` (new, 360 lines). The row lists its test but not the module that test covers; the reasons are Deliverable 5.
- **DEV-2** — `test/boot-content.test.ts`, two assertions: the overlay's `content:` census gains a `/ pranks N` term, which is what this packet's boot stage writes into that line. That rig injects zones, props and characters and no prank records, so its honest reading is `pranks 0`; the shipped pair is covered where the registry is — `test/prank-executor-boot.test.ts` asserts boot's own `pranks: 2 registered / 1 prompt candidates …` report line for a rig that does pass `SHIPPED_PRANKS`, rather than widening this rig to do it twice. A shared harness three integration files share; `INT-001` set the precedent of naming it rather than editing every other file's expectations.
- **DEV-3** — `apps/web/src/main.ts`, two lines: import `SHIPPED_PRANKS`, pass it as `BootOptions.contentPranks`. In nobody's owned set. The alternative was `boot()` importing `@rbr2/content` directly, which breaks how every other content pack arrives — boot takes records through `BootOptions`, and `main.ts` is where `@rbr2/content` is read.
- **`apps/web/src/boot.test.ts`** is not counted as a deviation: it is `boot()`'s own test, and two of its own census assertions move — `handle.loop.systemCount()` `4 → 6` (input, movement, physics, heat, prompt, executor) and the overlay's `listeners 2 → 3`, the third being this packet's VFX sink subscribing to `prank.effect` (`boot.ts:1179`; the count the panel prints is `bus.listenerCount()` at `boot.ts:1374`). No overlay *format* assertion changed.
- **Owned and deliberately untouched**: `packages/game-core/src/pranks/**`, `packages/game-core/src/index.ts` (PRNK-001's and green — the composition this row allowed there had to happen shell-side instead, Deliverable 5); `packages/render-three/src/vfx-ledger.ts`, `apps/web/src/renderer-setup.ts` (the renderer already exposes `spawnVfx(cue)` — "places a pooled VFX marker, or drops it when the VFX budget is already full" — so **D-744** needed no receiver change and no second particle system).

## Deliverable 1 — `SHIPPED_PRANKS`, and a registry that reports what it refused

`packages/content/src/index.ts` carries the real records — 25 lines in `SHIPPED_ZONES`' own shape: two `import … from "../json/pranks/*.json"` lines listed one file at a time in the ascending file-name order `tools/content-validate` walks the pack in, spread through the module's existing `packRecords(document, recordKey)` read under the `"pranks"` key, and `Object.freeze`'d like the rest of the surface. Raw records, not parsed definitions: the grammar and its parser are `@rbr2/game-core`'s (`packages/game-core/src/pranks/definition.ts`) and this package stays behaviour-free (07 "Content architecture") — the same split `SHIPPED_CUTSCENES` already keeps. `prank-ids.json` stays what `PLY-005` documented it as — the id list the grammar validates against, not a prank registry.

`loadShippedPrankDefinitions` is boot's parse stage, and the loop beside it in `boot()` is the register stage. Each record goes through `parsePrankDefinition` — which throws, naming the record as `source` (`definition.ts:331`) — and then `PrankExecutor.register`, which throws a `RangeError` for a second record carrying an id already registered (`executor.ts:333-341`); each sits in its own `try`, so a refusal becomes one `prank-registry:` line in the boot report and is dropped, and the rest still register. That is the rule the prop colliders and the cutscene-line stages are already held to, and it is the only way **D-745**'s "registered" test can mean anything: a pack with one bad record has to come up with the good ones, and the author has to be able to read which is which. Boot's census line prints both halves — `pranks: N registered / M prompt candidates from K props` — because "the prank does nothing" is a content question before it is a code question.

`GameHandle.prankRegistry` is `prankRegistryFor(prankExecutor)`: a one-method view whose `definition()` answers a hit with `{}` and a miss with `undefined`, not the stage/cooldown table. "Is `prank.locker_open` in this build" is the only question the shell is allowed to answer about a prank, and handing the prompt system the stages, the cooldown and the heat cost is what invites a second gatekeeper. `undefined` rather than `null` matters: the system's eligibility line is `registry.definition(prankId) !== undefined` (`interaction-prompt-system.ts:636`), so a `null` would answer "registered" for every hook.

## Deliverable 2 — the prompt system on the loop, and the input seam in front of it

`createInteractionPromptSystem({ startPrank, facing, interact })` is built at boot's props stage — after the props, because its candidates come from those records; before the loop, because it is a loop system. It is the sixth gated system on `FixedLoop`, registered after physics and before the executor:

- **after `physicsSystem`** — **D-741**'s reach gate measures against the capsule's transform, and the step is what moves it; a prompt decided against last tick's position is a tick of phantom reach.
- **before the executor** — the prompt's `startPrank` calls `prankExecutor.start` directly, so a qualifying press is registered before the executor's own pass and the stage timers start this tick, not the next.
- **both behind `simulationGate`** — a cutscene holds prompt and executor shut together, which is what keeps a cooldown honest while sim time is frozen (07:238).

`boot().loop.systems` is `6` now: input (ungated, unchanged), movement, physics, heat, prompt, executor.

Two ports in `prank-wiring.ts` are the shell half of **D-743**/**D-742**, and neither is trivial. `interactInputPort` is the only consumer of the raw `interact` press in `apps/web`, and the only place boot names `INTERACTION_PROMPT_ACTION`. "Exactly one `PrankExecutor.start` per press" is a statement about a *press*, and the input package's `isActionDown` reports a whole hold — so edge detection is the seam's job, and it must adopt a key that was already down when the seam attached, or a key held across boot would never be answered for. It never calls `IInput.pressed()`: a second press log would be a second authority over the same edge. `playerFacingFromYaw` answers the system's `degreesFrom / radiansFrom / dot` request from `PlayerMovementSystem.getFacingYaw()` — the character's facing, never the camera's (**D-741**); one unit test pins the case that matters, a camera a quarter turn off while Roger still faces down-range.

`promptCandidatesFromPropRecords` hands the system the fields its own doc-comment names (`id`, `position`, `interactable`, `requiredVerb`, `displayName`, `hooks.on_interact`) plus `propId` — the content-record id the executor's `targeting.prop_id` matcher compares against, which is not the entity id — and nothing else. It drops everything that can never resolve: a record that is not `interactable`, carries no `hooks.on_interact`, or has no position (the record's `position`, else the centre of its `bounds` — the same geometry `collidersFromPropRecords` builds a body from, which is why the prompt's reach and the collider the player walks up to agree). The other half of **D-745** — a hook naming a prank this build never registered — is answered at the gate rather than in the mapper, by `prankRegistryFor(prankExecutor)` as the system's `registry` port, so `prank.locker_open` reads as `candidateCount: 1 / eligibleCount: 0` with the hook named in `hookReport` rather than as a prompt that then refuses. The hook is a free-form `string` and `PrankId` is branded; the cast is the one this repo already makes twice (`boot.ts`'s cutscene-line cast to `LineRef`, `cues.ts` to `AudioCueId`) and is annotated at the line.

## Deliverable 3 — the score port, and exactly how far it is allowed to reach

The row lists the score port as one of the four sinks, and **D-746** is written against ignoring it: SCI-001 owns a `ScoreSystem`, and this packet is not allowed to pre-empt it. `createPrankScoreBridge` is the compromise — a `PrankScorePort` that turns each award into the existing `score.awarded` event on the bus, which `packages/ui`'s score box and its `+points` popup already mirror. The packet therefore *pays* the record's `points.base`, and does not pretend to own scoring:

- it publishes **only** `score.awarded`, and `total` is its own running counter, not a shared accumulator;
- it does **not** publish `score.summary` — the breakdown is SCI-001's aggregate;
- `GameHandle.scoreTally` exposes that counter (mirroring PRNK-001's `heatTally`) so the award is observable where a score system is not;
- the debug overlay's `score:` slot stays `n/a` and `debugOverlay.score` stays `null`. `boot.test.ts` pins the exact string and `test/boot-content.test.ts` asserts the segment is *not* there: filling it is SCI-001's exit gate (`01_sequence.md:98` — "the overlay's `score:` segment reads the real number in `boot.test.ts`"), so a PRNK-002 test asserting a real number would let row 2 look like row 3.

The fourth sink, the HUD callout, needed no code. `packages/ui/src/hud-state.ts` already subscribes to `prank.triggered` and prints `prankLabelFor(prankId)` (UI-001's note 3), and boot has always mounted the HUD with the bus — so once the executor is constructed and publishing, the callout is live. A second callout path out of boot would have been a second owner of the same event.

## Deliverable 4 — the effect's pixels, from the record, through the one VFX surface

**D-744** is "one surface for gameplay-triggered effect pixels". `prankEffectVfxCues(definition, position)` reads the *registered definition's* own `effectSteps` and keeps the `vfx.*` entries — `fire_alarm.json`'s steam burst — turning each into a `VfxCue` at the position the start request carried, which is the prop's placement, not the player's. The audio cues in the same list (`cue.alarm_ring`, `cue.fire_bell_loop`) are not VFX and draw nothing, so exactly one cue leaves for the renderer per effect stage; `boot.ts` subscribes to `prank.effect` once and forwards each cue to the renderer's existing `spawnVfx`.

Two refusals to keep. It does not name a VFX id in boot: `prank.effect`'s payload carries `prankId`, `position` and `noisePriority` and no VFX id, so the mapping reads the registry rather than a boot-side table a second prank would fall through. And it does not draw for the *stage* — `spawnVfx` is reached only from the `prank.effect` event, which is why the out-of-range, behind-the-player, cooldown and wrong-verb refusals produce zero cues, and why a held `E` cannot fill the renderer's pool with steam: the executor's per-`prop` cooldown answers that with `PrankRefusal`, and boot adds no throttle of its own.

## Deliverable 5 — why the adapters live in `apps/web/src/prank-wiring.ts`

The row's owned set offers `packages/game-core/src/pranks/**` "(only the composition file)" and `packages/game-core/src/index.ts`, which is where a composition helper would normally go — `packages/game-core/src/crowd/boot-composition.ts` is the precedent: pure mapping from foreign records into core types, beside the subsystem it feeds.

The blocker is `@rbr2/content`. Boot composition needs the record shapes — `PrankDefinition` from `parsePrankDefinition`, and the prop record for candidates — and no `game-core` module may import `@rbr2/content`. That is the dependency rule `eslint.config.js` enforces per package, and the reason boot's port is deliberately `contentProps: readonly Record<string, unknown>[]`. A composition file inside `game-core` would therefore have had to re-declare the shapes it is adapting, which is the copy the D-733 rule exists to prevent. `apps/web/src/prank-wiring.ts` sits where `zone-spawn.ts`, `cutscene-boot-composition.ts`, `audio-boot.ts`, `renderer-setup.ts` and `debug-overlay.ts` already sit: the shell's boot-composition layer, typed against both sides, importing neither `three` nor Rapier, tested in the unit project beside it.

The row's other two suggestions turned out to be no-ops: `vfx-ledger.ts` needs no `accept` (`spawnVfx` is the surface **D-744** already blessed), and `renderer-setup.ts` needs no prop-entity lookup, because the position travels on the start request instead of being fetched back out of the renderer.

**Overlay.** The row's stop condition says *no new overlay segment*, and none was added: the prompt's readings ride the existing line as one more field, `interact`. `interactOverlaySegment` (`prank-wiring.ts:312-326`) joins it from `InteractionPromptSystem.snapshot()` and nothing else — a target reads `interact: prop.fire_alarm.basic "E — Fire Alarm Pull Station" d0.94/1.80 dot0.99`, and no target reads the *reason*: `interact: none (no_candidates)`, `interact: none (out_of_range nearest=prop.locker.a)`, `interact: none (no_eligible_hook nearest=… hook(interaction.hook_unavailable: …))`. Both shapes are pinned in `apps/web/src/prank-wiring.test.ts:515/533/544/548`, and the prompted shape again end-to-end in `test/prank-executor-boot.test.ts:418`, which is INT-001's smoke step ("confirm reach and facing … via the interaction system's debug snapshot") made automated. Refusals are deliberately *not* on the line: `snapshot().interact` holds only the last tick's press, so a `cooldown` refusal would flash one frame in 60 — it is readable through `__rbr2__`'s handle, and D-743 wants a refusal in the HUD, not a debug line. `heatMeter` still reads `heat: 0/0.00` off `HeatSystem.getHeat()`, `score:` still reads `n/a`, and no `heatValue` / `score` field is filled.

---

## Verification record

Filled at delivery, on the tree this PR carries. Branch `task/PRNK-002-executor-and-prompt-in-boot`, cut from `main` at
`cb99178` (`INT-001`, PR #53). Node 24 / pnpm 12.29 on this box; the logs named below are under `/tmp/` here. Nothing
below is a projection — each row names either a log or a test line.

### Gates, measured on the final tree

| Gate | Command | Measured |
| --- | --- | --- |
| Lint | `pnpm lint` | **exit 0**, no diagnostics (`/tmp/f_lint.log`) |
| Typecheck | `pnpm typecheck` | **exit 0** (`/tmp/f_tc.log`) |
| Unit | `pnpm test` | **exit 0** — **77 files / 1,718 tests** (`/tmp/f_unit.log`) |
| Integration | `pnpm test:integration` | **exit 0** — **18 files / 123 tests** (`/tmp/f_int2.log`) |
| Content | `pnpm content:validate` | **exit 0** — 13 files / 455 records / **0 errors** / 13 warnings, `pranks: 2` (`/tmp/f_content.log`) |
| Assets | `pnpm assets:validate` | **exit 0** — 1 manifest / 2 entries / 0 errors / 0 warnings (`/tmp/f_assets.log`) |
| Build | `pnpm build` | **exit 0** — `✓ built in 4.71 s`, same chunk-size advisory `main` prints (`/tmp/f_build.log`) |
| e2e | `pnpm test:e2e` | **exit 0** — **21 passed (1.7 m)** (`/tmp/f_e2e.log`) |
| Container | `pnpm docker:build` | **not run here** — same gap WRLD-005 N1 recorded; CI's job is the evidence |

The battery was **re-run against the committed tree** (`c0fa3b2` + `93f0293`, clean working tree) at 16:07–16:10Z and came
back the same: `@rbr2/web` and `@rbr2/character-designer` typecheck 0 each, full `pnpm typecheck` 0, unit 1,718, integration
123, content 0, assets 0, build 0, e2e 21 passed (`/tmp/prnk2_gates.log`). `pnpm lint` exit 0 was measured minutes earlier
on the identical code tree (`/tmp/g_lt.log`); the only edits between that run and the commit were markdown.

Every census move is explained, which is the only reason the numbers are worth printing:

- **unit 1,690 → 1,718 (+28)**: `apps/web/src/prank-wiring.test.ts` is the only new unit file and it holds 28 `it`
  blocks. The two edited test files change assertions, not counts. The 1,690 baseline is INT-001's own row figure; this
  branch's base contains it.
- **integration 113 → 123 (+10), 17 → 18 files**: one new file, `test/prank-executor-boot.test.ts`, 10 tests. INT-001's
  **F-3** — "gate **G4**'s `shell: prompt` cell has never been filled: no file in `test/` imports the new system" — is
  filled by it: the file boots and reads `handle.interaction.snapshot()` (`:382`) and the real `interaction.prompted`
  stream off the bus (`:405`).
- **content 13 / 455 / 0 errors / 13 warnings — unchanged from INT-001**: PRNK-002 adds no record. The 13 warnings are
  the inherited reference ledger (`cue.*`, `bark.*`, `vfx.stink_cloud`, `item.bottle_rocket` — ids referenced by records
  no content file declares), which is AUD-001/BARK-001's ledger, not this diff's. `vfx.steam_burst`, the cue this packet
  actually draws, is *not* among them.
- **`boot.test.ts` census**: `handle.loop.systemCount()` **4 → 6** (`boot.test.ts:689`), panel `listeners` **2 → 3**
  (`:839`), and `score: n/a` (`:904`) untouched and still green.
- **e2e 21/21** says nothing regressed in the browser. It says nothing about the new feature: no spec walks to the alarm
  (see *Manual* below).

### The row's exit gate, clause by clause (`01_sequence.md:80-84`)

| V | The clause | Where it is asserted | What was observed |
| --- | --- | --- | --- |
| V-1 | "executor starts on `prank.fire_alarm` from the prompt target" | `test/prank-executor-boot.test.ts:503` | one `keydown KeyE` on a rig 1.1 m from the alarm, facing it: the press becomes a `start`, and `prank.triggered` carries `prank.fire_alarm` |
| V-2 | "observes stages `interact → setup → trigger → effect → react` in order" | same test, stage capture | the five stages arrive in that order, once each; no stage repeats and none is skipped |
| V-3 | "exactly one VFX cue id is emitted at the `effect` stage with the *alarm's* position" | same test, cue capture + `MockRenderer` draw list | exactly one `vfx.steam_burst`, at the prop's record position (not the player's), and it is the renderer's `spawnVfx` that receives it |
| V-4 | "heat rises by at least the record's delta" | same test's heat capture (`:506` before the press, `:567` after the stages) | `handle.heat.level` is strictly higher after the run than before it — boot's port really is `HeatSystem.addHeat`, passed unwrapped (`executor.ts:270`). **The *amount* is not asserted here**: the record's `heatDelta: 2` is pinned one layer down, at `packages/game-core/src/pranks/executor.test.ts:443`. See **F-4** |
| V-5 | "a second `start()` inside the 30 s cooldown produces the visible refusal path and no exception" | same test's cooldown half | second press → `PrankRefusal` on the cooldown, no second `prank.triggered`, no extra `score.awarded`, no throw, loop still ticking |
| V-6 | "Manual: `pnpm dev`, walk to the alarm, see the marker" | **not run by an agent** — see *Manual evidence owed* below | automated as far as a headless rig can: the prompt, its overlay line and the `MockRenderer` draw are asserted; the visible marker is owed |

### Beyond the row's five clauses — what else the suites pin

| V | Claim | Where it is asserted |
| --- | --- | --- |
| V-7 | Every shipped prank record reaches the registry, and the boot report prints the census (`pranks: 2 registered / 1 prompt candidates from 1 props`) | `test/prank-executor-boot.test.ts:297` |
| V-8 | A record the registry refuses (duplicate id) and a record the grammar refuses (bad field) each produce one named `prank-registry:` line, are *not* registered, and leave the good records registered | `:320` and `:348` |
| V-9 | **The shipped pair, pinned as observed**: `prop.fire_alarm.basic` is `interactable: true`, `requiredVerb: "E"`, `hooks.on_interact: "prank.fire_alarm"`; `prank.fire_alarm` is `triggerVerb: "pull"`, `requiredProps: ["prop.fire_alarm.basic"]`, `allowedZones: ["zone.hallway*"]`, `cooldownSeconds: 30`, `heatDelta: 2`, `points.base: 150`, one `vfx.*` entry in `effectSteps`. The two verb fields disagree, and the test records the consequence rather than hiding it: forwarding the prop's `"E"` answers `wrong_verb` | `:620`, plus the record-derived fixtures every other test in the file builds on |
| V-10 | The prompt system and the executor are both behind the simulation gate: while a cutscene plays, no prompt, no press consumed, no stage advance | `:587` |
| V-11 | Prompt gating: the hooked prop in front prompts with the record's own copy/reach/facing (`:378`); the same prop *behind* the player refuses and consumes the press as a recorded no-op (`:424`); a hook naming a prank this build never registered offers nothing (`:451`); a prop with no `interact` hook, and one out of reach, are ignored (`:481`) | `:378` `:424` `:451` `:481` |
| V-12 | Score boundary: the bridge publishes `score.awarded` and nothing else — no `score.summary`, no second score event, a zero/non-finite award is dropped — while the overlay's `score:` stays `n/a` | `apps/web/src/prank-wiring.test.ts:72` `:91` `:107` `:129`, `apps/web/src/boot.test.ts:904`, `test/boot-content.test.ts` overlay-segment assertion |
| V-13 | No new overlay segment: `interact` rides the existing line, and both shapes are pinned — `interact: prop.fire_alarm.basic "E — Fire Alarm Pull Station" d0.94/1.80 dot0.99` and the three `interact: none (…)` reasons with `nearest=` / `hook=` | `apps/web/src/prank-wiring.test.ts:515` `:533` `:544` `:548`, and end-to-end at `test/prank-executor-boot.test.ts:418` |
| V-14 | Loop census and order: 6 fixed-loop systems, prompt after physics and before the executor, both gated (`boot.ts:1222-1223`) | `apps/web/src/boot.test.ts:689` and the order assertions beside it |
| V-15 | The registry view answers only "is this prank in this build": defined for a registered id, `undefined` (never `null`) for an unknown one, and it hands out no stages or cooldown | `apps/web/src/prank-wiring.test.ts:157` `:173` |
| V-16 | The input seam reads exactly the `interact` action, adopts a key already held instead of inventing a press, and passes one rising edge per press | `apps/web/src/prank-wiring.test.ts:250` `:260` `:273` `:288` |
| V-17 | Facing is the character's basis, never the camera's, and stays unit-length and horizontal all the way round | `apps/web/src/prank-wiring.test.ts:303` `:314` `:322` |
| V-18 | Stop conditions held: no new event, no `packages/shared/**` edit, no new overlay segment, no particle system, no second score owner, and no `game-core` module imports `@rbr2/content` (`prank-wiring.ts:26` records the eslint rule that keeps it that way) | `pnpm lint` boundary rules + `git diff --name-only` (below) |

### Manual evidence owed (an agent cannot attach it)

The row's Manual line — `pnpm dev`, walk to the alarm, see the marker — was **not** run: there is no display, no
browser session and no way to attach a screenshot or clip from this box (AGENTS §2). What a human needs to look at:

1. `pnpm dev`, `?debug=1`, stand 1.1 m from `prop.fire_alarm.basic` facing down-range → the overlay carries
   `interact: prop.fire_alarm.basic "E — Fire Alarm Pull Station" d…/1.80 dot…`, and the HUD prompt chip shows the copy.
2. Press `E` → the marker appears at the alarm (the `vfx.steam_burst` draw), the HUD prints the prank callout from
   `prank.triggered`, `+150` pops from `score.awarded`, and the heat meter rises.
3. Turn 180° and press `E` → nothing draws, the prompt line reads `interact: none (…)` with a reason.
4. Press `E` again inside 30 s → nothing draws (the cooldown refusal). Note this is where **F-1** bites: with the shipped
   records the *first* press already answers `wrong_verb`, so steps 2 and 4 may both show refusal copy until Content
   resolves the verb pair.

The VFX draw, the callout and the award are asserted against `MockRenderer` and the real bus in
`test/prank-executor-boot.test.ts`; **the visible marker itself has no automated assertion** — no e2e spec names the
alarm, and `e2e/**` is outside this packet's owned paths. That is the gap a clip closes, and the reason the row's
`e2e 21/21` must not be read as "the prank is visible in the browser".

### Gates not run, and why

- `pnpm docker:build` — not run here (the container gap WRLD-005 recorded as N1). The row's owned paths include neither
  `deploy/**` nor build config, so CI's container job is the evidence.
- `pnpm test:headed`, and any real-browser session of the alarm — no display and no browser session on this box. See
  *Manual evidence owed* above.

### Diff shape, as delivered

`git diff --numstat cb99178` on the delivered tree is **11 files** — 8 code files plus `docs/packets/PRNK-002.md`,
`docs/packets/LOG.md` and `PACKETS.md`:

| File | Lines | What it is |
| --- | --- | --- |
| `apps/web/src/prank-wiring.ts` | **new, 361** | **DEV-1** — registry view, candidate mapper, input port, facing port, overlay segment, score bridge, VFX cue mapper |
| `apps/web/src/prank-wiring.test.ts` | **new, 551** | 28 `it()` cases for the seven seams above |
| `test/prank-executor-boot.test.ts` | **new, 646** | 10 `it()` boot-level integration tests on the real bus and `MockRenderer` |
| `apps/web/src/boot.ts` | **+226 / −2** | owned path — the two systems, the four sinks, one overlay field; no rules of its own |
| `apps/web/src/boot.test.ts` | **+12 / −9** | the two census assertions (`:689`, `:839`) and the interact-line shape; no overlay *format* assertion changed |
| `apps/web/src/main.ts` | **+4 / −1** | **DEV-3** — import `SHIPPED_PRANKS`, pass it as `BootOptions.contentPranks` |
| `packages/content/src/index.ts` | **+25 / −0** | owned path — `SHIPPED_PRANKS`, raw records |
| `test/boot-content.test.ts` | **+6 / −2** | **DEV-2** — the overlay's `content:` census gains the `/ pranks N` term |
| `docs/packets/PRNK-002.md` | **new** | this file |
| `docs/packets/LOG.md` | **+75 / −0** | the Wave 4 log entry for this packet |
| `PACKETS.md` | **+10 / −9** | row 1 merged, row 2 delivered, three carried-debt rows corrected — declared below |

- **Three of the eleven are measured deltas, not new code.** `apps/web/src/boot.test.ts`, `apps/web/src/main.ts` and
  `test/boot-content.test.ts` changed because the *census* moved — six loop systems, the `interact` overlay line, the
  `/ pranks 2` term — or, for `main.ts`, because production has to hand `boot()` the records. `main.ts` is **DEV-3**,
  declared in *How it works*; the packet's original file list omitted it and the `PACKETS.md` row now lists it.
- **`packages/content/json/**` is untouched.** `SHIPPED_PRANKS` reads records Content already ships; the **F-1** verb
  mismatch is reported and left to Content, not patched from the shell.

No `packages/shared/**`, no `packages/game-core/**`, no `packages/renderer/**`, no `packages/physics/**`, no
`packages/ui/**`, no `packages/input/**`, no `e2e/**`, no `docs/context/**`, no new overlay segment, no new event.

### Commit and PR hygiene

- **Three commits.** `c0fa3b2` `feat(web): wire the prank executor and interaction prompt into boot [PRNK-002]` carries the
  eight code files; `93f0293` `docs(PRNK-002): record verification, gaps and tracker state [PRNK-002]` carries this document,
  the `docs/packets/LOG.md` entry and the `PACKETS.md` rows; the third, `docs(PRNK-002): record the post-commit gate re-run
  [PRNK-002]`, adds only the re-run paragraph under *Gates, measured on the final tree*.
- **No PR exists yet, and this document does not claim one.** `gh` is not installed on this box and there is no
  `GITHUB_TOKEN`, so the branch is pushed and the finished PR body is handed over in chat for a human to open (AGENTS §1).
  If the push had failed, this bullet would say so instead.
- **Four `PACKETS.md` edits, all declared** — `INT-001`'s row (another packet's) plus the three *Debt carried forward §1*
  rows. See the tracker-drift bullet under *Notes (at delivery)* for what each said before.

## Findings and follow-ups

Raised, not fixed — none of these is decided from this packet (08:388).

- **F-1 — as shipped, the player cannot trigger the fire alarm, and the cause is a content mismatch, not boot.**
  `prop.fire_alarm.basic` carries `requiredVerb: "E"` (`packages/content/json/props/hallway_north_1.json`; the verb the
  HUD prints, 05:177) while `prank.fire_alarm` carries `triggerVerb: "pull"` (04:48, `fire_alarm.json`). The prompt system
  forwards the **prop's** verb into the request (`interaction-prompt-system.ts:749`) and the executor compares it with the
  **definition's** (`executor.ts:407`) — so walking up to the shipped alarm and pressing `E` answers `wrong_verb` and
  nothing happens. Every success-path test in `test/prank-executor-boot.test.ts` therefore runs on a fixture that rewrites
  the prop's verb to the record's (`:182`, with `ALARM_VERB = "pull"` at `:81`); the pair *as shipped* is pinned at `:620`,
  where the assertion is that the press answers `wrong_verb` (`:640`) with no VFX (`:644`). `packages/content/json/**` is
  not an owned path here, and choosing which of the two fields is canonical is not this packet's call. **Until they agree,
  `01_sequence.md:83`'s "`pranks fire end-to-end`" cannot close for row 5, and V-1 … V-5 are boot-level evidence, not
  "the alarm works in the browser".**
- **F-2 — of the three prank ids the shipped props hook, only one has a record.** `hallway_north_1.json` hooks
  `prank.fire_alarm` once and `prank.locker_open` twice; `prank.pull_my_finger` ships a record **no** prop hooks.
  `SHIPPED_PRANKS` registers 2, the pack hooks 3 distinct ids, exactly 1 resolves. The registry view turns each miss into
  `candidateCount: 1 / eligibleCount: 0` with the hook named in `hookReport` (V-11) — the behaviour **D-745** asked for —
  but it means "1 prompt candidates from 1 props" is the entire prank-bearing surface of the shipped pack. The ledger is
  Content's.
- **F-3 — under the registry gate a non-prank hook can never prompt, and the pack ships more than one kind of them.**
  `hooks.on_interact` is free-form: `hallway_north_1.json` carries `zone.enter('zone.classroom_104')` and
  `audio.broadcast_announcement`, `north_entrance.json` carries `pa.play_morning_announcement`. PRNK-002's rule — no
  registered prank, no prompt — is what this packet asked for and what INT-001's snapshot semantics expect, so today those
  props offer no prompt and `E` beside them is a recorded no-op. If Wave 4 wants "Press E to enter 104", the hook grammar
  needs a non-prank branch and `promptCandidatesFromPropRecords` must say which kind of hook it is holding. Flagged for
  Architecture and Content ahead of row 5 or any HUD prompt-copy packet.
- **F-4 — the heat clause is asserted as "it moved", not "by the record's delta".** The row's clause is "heat rises by at
  least the record's delta"; `test/prank-executor-boot.test.ts:567` asserts `heat.level > heatBefore`. The exact per-record
  delta is pinned one layer down, in PRNK-001's suite (`packages/game-core/src/pranks/executor.test.ts:443` compares
  `heat.calls` with the record's own delta), so the number is not unpinned repo-wide — but if boot ever passed a constant
  instead of `fire_alarm.heatDelta: 2`, this file stays green. A follow-up should difference the two readings against the
  record, or spy on the `addHeat` argument.
- **F-5 — INT-001's F-2 ask is only partly closed here.** It asked for the `interaction.prompted` storm "bounded by an
  assertion at **≤ 2 events** through the real bus into the **real HUD reducer**", in a file named
  `test/integration/interaction-boot.test.ts`. This packet fills the boot-rig half — `test/prank-executor-boot.test.ts:405`
  reads the real bus and asserts one publisher at ≤ one publish per tick — but it does not mount `packages/ui`'s reducer,
  the file is not the one INT-001 named, and the bound is per-tick (≤ 60 over the settle window), not ≤ 2 in total. The
  storm itself remains open on INT-001's ledger, and the row's `shell: prompt` cell is now filled either way.

## Definition of done

- [x] `SHIPPED_PRANKS` ships the pack's two prank records through `@rbr2/content` — `packages/content/src/index.ts`, with
  the census printed by `test/boot-content.test.ts` (`pranks: 2 registered`).
- [x] Boot registers every shipped prank, and a hook naming a prank this build never registered reads as `hookReport` /
  `no_eligible_hook`, never as a prompt that then refuses (V-7, V-11).
- [x] One press of the `interact` action, in reach and facing, becomes exactly one `PrankExecutor.start()` for the hooked
  prank on the hooked prop, carrying the prop's record id, the verb and the prop's position (V-1; shipped-verb caveat is
  **F-1**).
- [x] The record drives the outcome: stages in order, `vfx.steam_burst` at the alarm, the record's points paid, the
  record's heat paid — `score.awarded = { points: 150, reason: "prank.fire_alarm", total: 150 }` (V-2, V-3, V-4, V-11).
- [x] Out-of-reach, facing-refused, unregistered-hook, cooldown and wrong-verb refusals produce no VFX, no second
  `prank.triggered` and no award (V-5, V-11).
- [x] Prompt and executor both behind the simulation gate — a cutscene holds them shut together (V-10).
- [x] The overlay's `interact` readings exist, add no new segment, and leave `heatValue` / `score` unfilled (V-12, V-13;
  `boot.test.ts:904` still asserts `score: n/a`).
- [ ] **Manual — `pnpm dev`, walk to the alarm, see the marker: not run.** No display and no browser session on this box,
  and an agent cannot attach a screenshot or clip (AGENTS §2). Automated as far as `MockRenderer` and the real bus reach;
  the visual evidence is owed by whoever runs the row's manual step.
- [x] Repo gates green on the delivered tree, with every census move explained: `lint` 0, `typecheck` 0, `test` 0 (77 files
  / 1,718), `test:integration` 0 (18 files / 123), `content:validate` 0 (13 files / 455 records / 0 errors / 13 warnings,
  `pranks: 2`), `assets:validate` 0 (1 manifest / 2 entries / 0 errors / 0 warnings), `build` 0, `test:e2e` 0 (21 passed).
- [x] No-touch compliance: **11 files** — the row's owned paths (`packages/content/src/index.ts`, `apps/web/src/boot.ts`,
  `apps/web/src/prank-wiring.test.ts`, `test/prank-executor-boot.test.ts`), the three declared deviations (**DEV-1**
  `apps/web/src/prank-wiring.ts`, **DEV-2** `test/boot-content.test.ts`, **DEV-3** `apps/web/src/main.ts`), `boot()`'s own
  `boot.test.ts`, and the three trackers. No `packages/shared/**`, no `packages/game-core/**`, no `packages/render-three/**`,
  no `packages/renderer/**`, no `packages/ui/**`, no `packages/input/**`, no `e2e/**`, no `docs/context/**`, no
  `packages/content/json/**`.
- [x] Branch `task/PRNK-002-executor-and-prompt-in-boot` cut from the newest `main` after `INT-001` merged (`cb99178`,
  PR #53) — the packet this row stacks on.
- [x] Commit hygiene: conventional commit, subject suffixed `[PRNK-002]`, branch named `task/<PACKET-ID>-<slug>`.
- [ ] `pnpm docker:build` — **not run here** (the container gap WRLD-005 recorded as N1); CI's container job is the evidence.

## Notes (at delivery)

- **Packet timing, stated plainly.** This packet was written *after* the implementation and *before* the PR, not before
  pickup. Its surface map and five deliverables held up; three details about the base were wrong and are corrected inline
  above — the "`SHIPPED_PRANKS` was declared but empty" claim, the `boot.ts:1270` overlay-listener line (it is `:1179`, and
  the panel's count comes from `:1374`), and the `loadRecords(prankSchema, …)` loading call (the module loads through
  `packRecords`, never through a prank schema). No code was added or removed to make the prose true; only the prose moved.
- **The status line at the top claimed a push before there was a commit.** When this file was first written,
  `task/PRNK-002-executor-and-prompt-in-boot` existed as a branch name pointing at `cb99178` and carried **zero** commits — the
  work sat in the working tree — so "committed and pushed" was false at the moment it was typed. It is true only from the
  commit that carries this sentence onward, which is exactly the ordering AGENTS §1 wants: branch, commit, run the gates, push,
  then hand the finished PR body over in chat because `gh` is not installed on this box and there is no `GITHUB_TOKEN`.
  **No PR exists yet** and nothing here claims one; if the push had failed, this bullet would say so.
- **Tracker drift corrected in this branch's docs commit — four edits, all declared.** `PACKETS.md`'s `INT-001` row still read
  *"PR #53 is open … nothing is merged yet"* two merges after `INT-001` landed in `main` as `cb99178`; it now reads MERGED, with
  a pointer that its two deferred shell items landed here and that its **F-2** ask is only half answered. The PRNK-002 row moved
  from "PLANNED" to delivered-in-PR with its gate measurements. And three rows of *Debt carried forward §1* were stale next to
  this merge — *Pranks (WS6)* ("`apps/web` never constructs `createPrankExecutor`"), *Interaction (WS6)* ("Nothing on `main`
  answers 'is there something to press'"), and *Score (WS6)* ("HUD score is permanently 0") — each now records what this packet
  changed and what still keeps it open (`F-1`, `F-2`, `F-3`, and `SCI-001`'s overlay slot). `INT-001`'s row is another packet's;
  the precedent for correcting it in the PR rather than silently is WRLD-004's row-42 correction
  (`docs/packets/LOG.md:348-350`).
- **`score:` stays `n/a`.** PRNK-002 pays scores; it does not display them. `SCI-001` owns the number in the overlay
  (`01_sequence.md:98`), and the bridge's running counter is observable through `GameHandle.scoreTally`, which is what the
  tests read. Filling the overlay slot here would have made row 2 look like row 3.
- **Why `apps/web/src/prank-wiring.ts` exists:** so no `game-core` module has to import `@rbr2/content` — the rule
  `eslint.config.js` enforces per package, and the reason `boot()`'s prop port is `contentProps: readonly Record<string,
  unknown>[]`. Shell-side boot composition already lives in that directory (`zone-spawn.ts`,
  `cutscene-boot-composition.ts`, `audio-boot.ts`, `renderer-setup.ts`, `debug-overlay.ts`). The row's alternative — a
  composition file under `packages/game-core/src/pranks/**` — would have had to re-declare the record shapes it adapts,
  which is the copy **D-733** exists to prevent.
- **Nothing under `packages/game-core/**` changed**, including the two files this packet leans on hardest
  (`interaction/interaction-prompt-system.ts`, `pranks/executor.ts`). Of the two files INT-001 expected a wiring packet to
  touch, only `boot.ts` moved: `renderer-setup.ts` needed no change, because the burst's position travels on the start
  request instead of being fetched back out of the renderer.
- **`prank.effect` now has two consumers in boot** — the VFX sink and the overlay's heat-impact segment. Neither publishes
  anything, and `interaction.prompted` stays single-publisher (**F-5**).


