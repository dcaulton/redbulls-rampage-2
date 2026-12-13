# TASK PACKET: CORE-001 — Fixed loop, event bus implementation, heat system, save adapter stub, debug overlay

**Status: drafted by the agent executing it, on the human's instruction to take
CORE-001 next (08:410 says the human re-sequences; the human picked this packet by
name, not its path list — see "Owned files / paths" for what that implies).**

**Status: both halves of the split this packet's own "Scope budget" section pre-authorises
are complete — CORE-001a (game-core modules + unit tests) on `task/CORE-001-core-loop`,
merged in PR #5 (`6ce13b1`); CORE-001b (apps/web swap + root integration test + lint
exception) on `task/CORE-001b-web-boot`.**

CORE-001a landed inside `packages/game-core/src/core/**`: deliverables 1-5 — `event-bus.ts`,
`fixed-loop.ts`, `heat.ts`, `debug-overlay.ts` and the save adapter (`save/errors.ts`,
`save/local-save-store.ts`, `save/migrations.ts`, `save/save-service.ts`) — each with its
unit suite beside it. 19 bus, 27 loop, 19 heat, 20 overlay and 18 save-service tests join
the 41 that already covered the store and the migrations: 144 unit tests in
`@rbr2/game-core`. `formatDebugOverlay` / `DebugOverlayInput` joined the root exports, and
the fixed-rate constants moved to `core/sim-step.ts` (Notes 10).

CORE-001b is deliverable 6 plus the packet's integration test. `boot()` now constructs the
one `GameEventBus`, `createLocalSaveStore` (behind `BootOptions.storage`), `createSaveService`
and `createHeatSystem`; the `save-loaded` stage is built from the adapter's own `status()`,
so a missing, refused or unavailable save each reports differently instead of the old "no
save adapter yet" line. `GameHandle.start()` builds `createFixedLoop` with exactly two
systems — the physics step and the heat system — and one `renderer.update` +
`renderer.render` + `formatDebugOverlay` pass runs per animation frame, which moved the
renderer off the tick path where GRND-001b had left it. `temporary-event-bus.ts` is deleted,
`resolveShowDebugOverlay` gives the loaded `settings.showDebugOverlay` precedence over the
`?debug=` default, and `main.ts` flushes a pending save on `beforeunload`. Test counts:
`apps/web/src/boot.test.ts` 11 → 24 cases, and `test/core-loop-and-save.test.ts` (the path
this packet's list named) adds 5 integration cases over `@rbr2/testing`'s doubles.
`apps/web/package.json` gained `@rbr2/game-core`, and `eslint.config.js` admits that root
export to `apps/web/src` through the same `ADMITTED_ROOT_EXPORTS` shape as GRND-001b's
physics grant.

**Two paths outside the packet's list changed, declared rather than edited silently.** Root
`package.json` gained `@rbr2/game-core` as a root devDependency: `test/core-loop-and-save.test.ts`
belongs to the root tests project, and pnpm links a workspace package only into a project
that declares it. `packages/game-core/src/core/debug-overlay.ts` changed by a comment only —
its note describing boot's duplicate `identityOf` as pending work described CORE-001b, which
has now deleted that copy.

The Definition-of-done checklist below describes the **finished packet**; the smoke box
stays unchecked because it needs a browser this environment does not have.

## Packet ID

CORE-001 (Wave 1 order 5). Depends on: ARCH-002 (merged, PR #2). Architecturally it
also lands after GRND-001 / GRND-001b (merged, PRs #3 and #4) because it takes over
the driver loop those packets left in `apps/web/src/boot.ts`.

## Workstream

Game Core (08 workstream 4: `packages/game-core/src/core/**` — loop, heat, score,
save, debug overlay).

**Two paths outside that scope are required to make the packet real, and are listed
as owned below rather than edited silently: `apps/web/**` (Architecture-owned) and
`eslint.config.js` (Architecture-owned).** `apps/web/src/temporary-event-bus.ts`
says in its own comment "CORE-001 replaces this import site", so the swap is
expected; the lint exception is the second such exception after GRND-001b's. If the
human wants the app-side wiring split into a separate Architecture packet instead,
say so at review — the game-core half stands alone.

## Objective

Replace the placeholder simulation plumbing with the real thing: one canonical
fixed-timestep loop, one production event bus, the heat model from D-302, a
localStorage save adapter behind the existing `ISaveStore` contract, and a debug
overlay that reports the fields 07 and 09 actually require. Everything here is
game-core code with node-testable maths, so this packet can be verified by machine
without a GPU or browser.

## Owned files / paths

Game Core (in scope by 08's workstream table):

- `packages/game-core/src/index.ts` (root exports)
- `packages/game-core/src/core/**` — new: `event-bus.ts`, `fixed-loop.ts`,
  `heat.ts`, `debug-overlay.ts`, `save/local-save-store.ts`, `save/migrations.ts`,
  `save/save-service.ts`, plus `*.test.ts` beside each
- `packages/game-core/package.json` (no new dependencies expected)

Flagged cross-workstream (Architecture-owned; needed so the packet is not a library
drop nobody calls):

- `apps/web/src/boot.ts`, `apps/web/src/boot.test.ts` — consume game-core's loop and
  bus; replace the "no save adapter yet" boot stage with a real save load; attach the
  heat system; build overlay input instead of a hand-rolled string
- `apps/web/src/main.ts` — honour `settings.showDebugOverlay` from the loaded save;
  flush pending saves on `beforeunload`
- `apps/web/src/temporary-event-bus.ts` — **delete** (its own comment asks for this)
- `apps/web/package.json` (add `@rbr2/game-core`), `pnpm-lock.yaml` (workspace link)
- `eslint.config.js` — admit the **root export** of `@rbr2/game-core` to
  `apps/web/src`, same shape as GRND-001b's physics exception
- `PACKETS.md` — tracker rule (its line 18): updated in the same PR as the work
- `test/core-loop-and-save.test.ts` — new root integration test

## No-touch files / paths

- `docs/context/**` (08:417)
- `packages/shared/**` — interfaces exist (`EventBus`, `GameEventMap`, `ISaveStore`,
  `SaveEnvelope`, `SAVE_VERSION`, `HeatLevel`, `AuthorityState`, `BootReport`). Any
  gap is a change request, not an edit (08:84). Note the GRND-001b request (a
  `PhysicsBinding` read-back accessor) is still open and this packet does **not**
  resolve it.
- `packages/game-core/src/authorities/**`, `.../characters/**` (Authorities/NPC
  workstream, CORE-002), `.../pranks/**`, `.../stunts/**`, `.../challenges/**`,
  `.../busted/**` (Prank framework, PRNK-001) — this packet creates **none** of those
  directories
- `packages/render-three/**` (RNDR-001), `packages/physics-rapier/**` (GRND-001),
  `packages/ui/**` (UI-001), `packages/audio/**`, `packages/input/**`,
  `packages/cutscene/**`, `packages/content/**`, `packages/testing/**`
  (Testing/Tooling), `tools/**`, `deploy/**`, `vitest*.config.ts`,
  `tsconfig*.json`, `apps/web/index.html`, `apps/web/src/styles.css`,
  `apps/web/src/capability.ts`, `apps/web/src/placeholder-renderer.ts`,
  `apps/web/src/fatal-screen.ts`
- `.github/**`, `tools/ci/**`

## Context docs to read

- Required: `03_CORE_LOOP.md` (heat model 64-96, D-302, save/persistence 196-202,
  acceptance 290-304), `07_TECH_ARCHITECTURE.md` (game loop 139-144, event bus
  146-161, save system 315-350, error handling / debug overlay 384-402, testing
  406-419, acceptance 557-574), `09_ACCEPTANCE_AND_RISKS.md` (#6 heat 33, #12 save
  39, #15 debug overlay 42)
- Also for this packet: `08_AGENT_WORKFLOW.md` (workstream table 66-82, shared
  interface rule 84-89, DoD 166-183, Wave 1 391-410)

## Canon references

- **D-302** — heat is a 0-3 scale, cools down over 180 seconds (03:8). Linear decay is
  the doc's own first-implementation instruction (03:69); the exact decay curve is
  marked TODO there.
- **D-307 / D-312** — authority states and post-BUSTED heat clear are named so the
  heat API exposes `clearHeat`; the state machine itself is CORE-002's.
- **D-316 / D-705** — sandbox progress persists; versioned save envelope, localStorage
  adapter first, migrations per version, debounced writes, graceful quota errors
  (07:315-350).
- **D-708** — fixed-timestep simulation at 60 Hz, 30 Hz fallback; rendering runs at a
  variable rate with interpolation between fixed steps (07:139-144).
- 07:146-161 — event groups, and the rule that payloads use shared types and content
  ids, never raw renderer/physics objects.
- 07:389-402 + 09:42 — the debug overlay's required fields.
- 07:569 — "Unit and integration tests exist for heat math, score math, content
  validation, cutscene parser, and save migration". **Score math is deliberately not
  in this packet**: the packet title in 08:399 does not list score, and 08:72 puts
  score emitters in the Prank framework. See Notes.

## Contracts consumed

From `@rbr2/shared`, unchanged: `EventBus`, `GameEventMap`, `GameEventName`,
`GameEventPayload`, `GameEventListener`, `Unsubscribe`, `HeatLevel`,
`AuthorityState`, `RendererBackend`, `QualityTier`, `ISaveStore`, `SaveEnvelope`,
`SaveSettings`, `SaveProgress`, `SaveStatus`, `SaveMigration`, `SAVE_VERSION`,
`emptySaveEnvelope`, `BootReport`, `BootStage`, `IPhysics`, `PhysicsStatus`,
`RenderFrame`, `CameraState`, `EntityId`, `ZoneId`.

## Contracts produced or changed

- **No `packages/shared` changes.** Everything produced is internal to
  `@rbr2/game-core` and typed against shared's contracts.
- New exports from `@rbr2/game-core`: `GameEventBus`; `createFixedLoop` with
  `FixedLoop` / `FixedLoopSystem` / `FixedLoopStats`; `createHeatSystem` with
  `HeatSystem` / `HEAT_MAX_LEVEL` / `HEAT_COOLDOWN_SECONDS` / `heatLevelFor`;
  `createLocalSaveStore`; `runSaveMigrations` / `SaveStoreError`; `createSaveService`
  with `SaveService`; `formatDebugOverlay` with `DebugOverlayInput`.
- Existing `SIM_STEP_HZ` / `SIM_STEP_FALLBACK_HZ` keep their values (60 / 30) and become
  the loop's default rate instead of sitting unused. Their definitions move to
  `core/sim-step.ts` and the barrel re-exports them, so the public surface of
  `@rbr2/game-core` does not change (Notes 10).
- No new events. Every event this packet emits (`heat.changed`, `heat.capped`,
  `save.requested`, `save.completed`, `save.failed`) already exists in `GameEventMap`.

## Content IDs touched

- None. No zone/prop/prank/cutscene/bark ids. The one storage key introduced,
  `rbr2.save.v1`, is an implementation detail of the localStorage adapter, not a
  content id.

## Deliverable

1. **`GameEventBus implements EventBus`** — production bus with the semantics
   `packages/testing`'s `TestEventBus` already pins: copy-on-iterate dispatch, `on` /
   `once` / `off` / `clear`, `listenerCount()` for the overlay and leak tests, plus
   one production-only rule: **a throwing listener must not abort the tick or the
   remaining listeners** (the bus takes an injected `onListenerError`; default reports
   through `console.error`).
2. **`createFixedLoop` — the canonical loop** (D-708), moved out of `apps/web` and
   generalised: accumulator, per-frame `maxStepsPerFrame` spiral-of-death guard with
   a counted `backlogDrops`, `maxFrameMs` clamp for tab-switch deltas, a registered
   `FixedLoopSystem[]` list ticked at exactly `fixedStepMs / 1000` seconds, one
   `onFrame` callback per animation frame for the variable-rate render, and
   `pump(deltaMs)` so node tests drive it without `requestAnimationFrame`. Apps/web
   keeps the camera state and the renderer calls — game-core must not know about them.
3. **`createHeatSystem` (D-302)** — float accumulator in `[0, 3]`, level mapping
   `min(3, ceil(value - ε))`, linear decay of `3 / 180` units per second so a full
   3-heat cools to level 0 in exactly 180 s, `addHeat(delta, reason)`, `clearHeat(reason)`
   (the D-312 hook CORE-002 will call), `heat.changed` on every level crossing and
   `heat.capped` when an add would exceed 3. It is a `FixedLoopSystem`, so decay runs
   off the fixed tick, never wall-clock.
4. **Save adapter (D-705)** — `createLocalSaveStore({ storage })` over a `StorageLike`
   seam (so node tests need no DOM), `load` / `save` / `clear` / `hasSave` / `status`,
   corrupt-JSON and quota failures recorded in `status().lastError` and reported as
   `null`/typed error rather than fake success, `runSaveMigrations` walking
   `SaveMigration[]` from the stored version to `SAVE_VERSION`, and a thin
   `createSaveService` that owns the debounced write and emits `save.requested` /
   `save.completed` / `save.failed`.
5. **`formatDebugOverlay`** — pure formatter covering every 07:389 field:
   backend/quality tier, FPS + frame time + tick/step, active zone, heat, score
   (reserved, prints `n/a` — PRNK-001 owns it), authority states, content-error count,
   save status. Unowned fields print as explicit `none`/`n/a` rather than being
   omitted, so a missing system is visible in the overlay.
6. **Boot wiring swap** — `boot()` builds `GameEventBus`, loads the save (stage 4
   records a real status instead of "no save adapter yet"), attaches the heat system
   to the loop, and drives the overlay through `formatDebugOverlay`;
   `temporary-event-bus.ts` deleted; `main.ts` honours `settings.showDebugOverlay`
   when no `?debug=` override is present and flushes a pending save on unload.
7. **Tests** — unit suites for all five modules (heat math, migration chain, bus
   semantics, loop timing, overlay formatting) plus one root integration test that
   boots the composition root with `@rbr2/testing` doubles and asserts the loop, bus,
   heat and save parts are genuinely wired.

## Acceptance tests

- **Unit — event bus:** `on` returns an unsubscribe that actually detaches; `once`
  fires exactly once; a duplicate identical listener registers once (`Set` semantics,
  inherited from the shipped doubles); `off(name)` drops all listeners for a name;
  `clear()` drops everything; `listenerCount()` totals and per-name; a listener that
  throws is reported through `onListenerError` and does not stop later listeners or
  the emit; unsubscribing during an emit does not skip the next listener
  (copy-on-iterate); subscribing during an emit does not fire in that emit.
- **Unit — fixed loop:** `pump(40)` at 16 ms steps exactly twice and leaves 8 ms in
  the accumulator, which completes on the next `pump(8)`; every system tick receives
  exactly `fixedStepMs / 1000` seconds — never the frame delta (D-708); a frame
  shorter than one tick steps nothing; `alpha` stays in `[0, 1)`; `onFrame` runs once
  per animation frame regardless of tick count; `maxStepsPerFrame` caps work per frame,
  counts `backlogDrops` and discards the excess backlog instead of spiralling;
  `maxFrameMs` clamps an absurd delta; `stop()` cancels the scheduled frame and no
  further ticks occur; systems tick in registration order; `addSystem` /
  `removeSystem` take effect from the next tick.
- **Unit — heat:** `addHeat(3)` reaches level 3 and emits `heat.changed 0→3`; an add
  beyond the cap clamps to 3 and emits `heat.capped`; 10 800 ticks at 60 Hz (= exactly
  180 s) cool a full 3 to level 0 and emit the `3→2`, `2→1`, `1→0` crossings; one tick
  does not drop level 3 to 2 (the reason the mapping is `ceil` — see Notes);
  `clearHeat()` jumps to 0 and emits one crossing; non-finite / zero deltas are no-ops;
  the system never reads wall-clock time.
- **Unit — save:** a round-tripped envelope is deep-equal to what was written; missing
  key → `load()` resolves `null`; corrupt JSON → `null` **and** `status().lastError`
  names the failure while the bad payload is left untouched (no silent destroy of the
  user's only save); a v0 payload runs the registered v0→v1 migration and lands on
  `SAVE_VERSION`; a chain of two migrations runs in order; an unknown gap in the chain
  raises `SaveStoreError` rather than half-migrating; a version above `SAVE_VERSION` is
  refused instead of downgraded; a quota-throwing storage surfaces as `SaveStoreError`
  and records `lastError` with bytes used; `hasSave()` and `status().available` behave
  with an unavailable storage object; `createSaveService` coalesces several
  `requestSave` calls inside the debounce window into one write and emits
  `save.requested` then `save.completed`, and emits `save.failed` (not a swallowed
  error) when the write rejects.
- **Unit — debug overlay:** output contains the identity, tick/fps/step, listeners and
  the physics line in GRND-001's format; heat, zone, authority, content-error and save
  segments appear with real values when supplied and as explicit `none`/`n/a` when
  their system does not exist yet; the first line stays identical to GRND-001b's so its
  assertions do not regress.
- **Unit — boot (apps/web):** the existing physics and placeholder-notice cases stay
  green; new cases assert the bus is game-core's, that `save-loaded:` reports the
  injected store's real status, and that the heat system is registered on the loop.
- **Integration:** `boot()` with `MockRenderer` + `MockPhysics` + a fake `StorageLike`
  → the save stage reads a real envelope written before boot; `handle.heat.addHeat(3.2,
  "test")` over the real bus yields `heat.changed 0→3` **and** `heat.capped`; pumping
  the real loop steps the mock physics exactly N times at the fixed dt while the
  overlay text advances; `handle.save.requestSave()` writes the envelope to the fake
  storage and emits `save.completed`.
- **Content validation:** n/a — no content JSON, no schemas, no content ids.
- **Asset manifest:** n/a — no assets.
- **Manual/smoke:** `pnpm dev` → the debug overlay shows backend/quality, FPS, step,
  listeners, physics, `heat: 0`, `zone: none`, `score: n/a`, `authorities: none`,
  `content: none`, `save: …`; `?debug=0` hides it. **Cannot be evidenced from this
  environment (no browser) — see Notes; this is the DoD item the human must rule on.**

## Definition of done checklist

- [x] Lint passes — `eslint .` over the whole repo is clean (that is what the `pnpm lint`
      gate runs; `pnpm` itself is unavailable in this environment, so the underlying binary
      was invoked directly)
- [x] Typecheck passes — `tsc --noEmit` for `@rbr2/game-core`, every other workspace
      package, the root tests project and `apps/web`
- [x] Unit tests added and passing — every module in deliverables 1-5 now has its suite:
      `event-bus.test.ts` (19), `fixed-loop.test.ts` (27), `heat.test.ts` (19),
      `debug-overlay.test.ts` (20), `save/save-service.test.ts` (18), on top of the 41
      already covering `save/local-save-store.test.ts` and `save/migrations.test.ts`.
      144 unit tests in game-core. CORE-001b then grew `apps/web/src/boot.test.ts` from 11
      cases to 24 — bus identity, the save stage's four storage states, the heat system on
      the loop, overlay content through `formatDebugOverlay`, and the physics-fatal path —
      for 270 unit tests repo-wide, all green.
- [x] Integration tests added and passing (loop + bus + heat + save through `boot()`) —
      `test/core-loop-and-save.test.ts`, 5 cases on the integration project: the stage order
      with `handle.loop` null before `start()`, mock physics stepped once per fixed tick at
      the fixed dt while every frame renders, heat decay published as `heat.changed 0→3` and
      `heat.capped` on the handle's own bus, the envelope written to the fake `StorageLike`
      with `save.completed`, and a corrupt save booting from defaults without touching the
      bad bytes. Integration project: 19 tests in 3 files, green.
- [x] Content validation passes (n/a — no content changed; gate still runs and skip-logs)
- [x] Build passes — `vite build` for `apps/web` succeeds (chunk-size warning only, no
      error); `vitest run` is 270/270 unit and the integration project is 19/19
- [ ] Container build passes (n/a — `deploy/**` untouched; gate skip-logs)
- [ ] Playwright smoke passes (n/a — the gate is still skip-gated and owned by
      SMOKE-001; the loop/overlay changes are covered by the node integration test)
- [x] Debug labels added for new entities — no new entities; the overlay gains the
      07:389 fields it was missing
- [x] Docs updated via change request only (no `docs/context/*` edits; this packet
      file and `PACKETS.md` only)
- [ ] Smoke screenshot attached — **cannot**: no browser in this environment
- [x] No-touch paths untouched (the two Architecture-owned paths are owned *by grant of
      this packet's path list* and are declared in the PR body)
- [x] No new canon invented — heat levels and decay come from D-302 and 03:69; the two
      implementation choices canon does not fix are listed in Notes

## Scope budget

3 hours — above the 1-2 hour default because it replaces plumbing across two
workstreams. Split line if it overruns: **CORE-001a** = game-core modules + unit tests
(self-contained), **CORE-001b** = apps/web swap + integration test + lint exception.
Both halves are committed separately so the split is cheap to review either way.

## Notes / open questions

1. **Level mapping is `ceil`, not `floor`, and that is a decision.** Canon gives four
   discrete levels and "fully cooled in 180 s" but never says how a continuous
   accumulator maps to them (03:69 defers the decay curve). With `floor`, decaying from
   3.0 drops to level 2 after a **single tick** (2.9997 floors to 2) — a Wanted state
   that lasts one frame is not the model. `min(3, ceil(value - ε))` holds a level until
   a full unit of heat is shed and reaches level 0 only when the accumulator actually
   hits 0, i.e. exactly 180 s. If the human wants `floor` instead, `heatLevelFor` is
   the single place to change.
2. **Fractional heat is an implementation choice, not canon.** D-302 fixes the 0-3
   scale; per-action deltas are explicitly deferred to content data (03:90, 04:69 —
   "numeric heat.delta may be authored in data but must map back to the tier system").
   This packet takes deltas as caller-supplied numbers and invents no prank heat table;
   the tier→delta mapping stays PRNK-001 / Content's call.
3. **Score is out, and something must pick it up.** 08:70 lists score under Game Core,
   08:399's CORE-001 title does not, and 08:72 puts "score emitters" in the Prank
   framework. The overlay reserves a `score:` segment printing `n/a`. **Needs a human
   ruling**, because 09:36 (#9) and 07:569 ("score math") both assume it exists by the
   vertical slice.
4. **Heat decay runs on the fixed tick, not `Date.now()`.** That makes the 180 s figure
   testable and pause-correct (07:143: cutscenes and UI pause simulation, so heat must
   pause with it). Consequence: heat cools with *simulated* time. Flagging in case real
   -time cooling behind a pause menu was intended.
5. **A corrupt save is never silently overwritten.** `load()` returns `null` and
   records the error while the bad payload stays in storage until something saves over
   it deliberately; `status()` exposes it for the overlay and a future UI. A save from a
   *newer* version is refused, not downgraded. "Wipe and start fresh" would be a
   one-line policy change — the human's call.
6. **Storage key `rbr2.save.v1` is invented** (canon does not name it). It is the only
   identifier this packet introduces outside the overlay, and it embeds the version so
   the eventual IndexedDB move can migrate by key.
7. **The loop no longer knows what a renderer is.** Apps/web keeps camera state and the
   `renderer.update` / `renderer.render` calls. Deliberate: 07:187 ("game-core never
   touches Three.js objects") is easier to keep true if the loop never sees a frame
   object, and it stops RNDR-001 from accidentally acquiring a game-core dependency.
8. **Two Architecture requests stay open**: the GRND-001b `PhysicsBinding` read-back
   accessor (still why `apps/web/src/boot.ts` widens the type locally — this packet
   inherits that workaround, it does not add a second one), and a new smaller one —
   `BootDependencies` still has no seam for save / bus / heat substitution, so those
   injection points stay on the composition root's own `BootOptions` as GRND-001b did
   for renderer and physics.
9. **`packages/testing` is untouched by design.** `TestEventBus` stays the test double
   even though a production `GameEventBus` now exists: 08:79 makes `packages/testing`
   Testing/Tooling-owned, and the double carries the recording log the integration
   tests need. The unit suite for `GameEventBus` asserts the same semantics the double
   pins, so the two cannot drift silently — that duplication is deliberate and is what
   ARCH-003's conformance kit is meant to replace.
10. **The barrel was a load-order trap and the overlay would have stepped in it.**
   `index.ts` re-exports every core module, so a core module that imports the step rate
   back from `../index` reads a binding the barrel has not evaluated yet — `fixed-loop.ts`
   did exactly that. It stayed harmless while the rate was only read inside a factory call,
   and stopped being harmless the moment `debug-overlay.ts` needed
   `DEFAULT_OVERLAY_STEP_MS = 1000 / SIM_STEP_HZ` at module scope, which would have
   published `NaN` as an exported constant. Both modules now read the rate from the leaf
   module `core/sim-step.ts`, the barrel re-exports it, and `debug-overlay.test.ts` pins the
   constant so a reintroduced cycle fails a test instead of shipping a blank overlay. No
   `packages/shared` type is involved: it names no step-rate constant, so the pair was born
   in game-core and stays there.





