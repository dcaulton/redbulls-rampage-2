# State of the game

Measured on `main` at `fcce371` (CHRP-004's merge, 2026-12-18). Every verdict below has a file and
line you can open. This is what the running page contains, scored against what the canon says v0.1
must contain — not an opinion about what should have been done.

> **Amended for INP-001, now merged** (PR #38, `30ed8ff`, 2026-12-20 — it closed sub-wave 3A). The input rows
> are the only ones refreshed: v0.1 scorecard row 3, the `boot()` composition table, "What closing the gap
> takes" step 3, and the two places that said no input adapter exists. Everything else still measures
> `fcce371` and is now stale in the world's favour — `WRLD-001`/`WRLD-002`/`WRLD-003` have merged collision and
> containment work that this page has not absorbed. Re-measuring those rows is a docs packet, not a side
> effect. What *was* re-measured is the gate battery: `PACKETS.md` "Baseline to beat" now carries `30ed8ff`
> itself, nine gates, not `fcce371`.

## The short version

Thirty PRs in one week built an engine, a content pipeline, a model converter, a designer tool and
20,143 lines of tests. **`pnpm dev` runs none of the gameplay**, because nothing in `apps/web`
constructs it. The game page is still the boot harness ARCH-001 created, and before `INP-001` the last commit
to touch `apps/web/src` was CUT-001 on 2026-12-15 — fifteen merges back. `INP-001` (PR #38, 2026-12-20) is the
change since: the harness now owns a real keyboard/mouse adapter instead of a stub, and it still runs no
gameplay.

The parts are good. They are not assembled.

## What you actually see, and why

| On screen | What it is | Why |
| --- | --- | --- |
| A pale blue capsule | Roger: a Rapier character capsule drawn as a `RenderEntity` primitive | `apps/web/src/renderer-setup.ts:75-86` re-describes a `capsule` primitive every frame; `render-three/src/entity-visuals.ts:38` paints primitives `0xb8c2cc`. |
| It slides away and never stops | Free fall, and the chase camera follows it | `boot.ts:497` creates **one** body — the player. Nothing creates a floor. The hallway is render-only by design: `render-three/src/hallway-stub.ts:20-22`, "geometry-only… real hallway content… is CONTENT-002's deliverable". Asserted in `e2e/smoke.spec.ts:147-215`, not guessed. |
| A grey hallway with no lockers or props | `buildHallwayStub`: floor, two walls, a ceiling, emissive light strips | RNDR-001a's "empty hallway floor" deliverable. CONTENT-002 authored the real blockout as JSON and no code loads it. |
| A notebook HUD reading heat 0 / score 0 | `mountHud` (UI-001) consuming the event bus | It is honest: heat never rises because nothing calls `heat.addHeat()`, and score is 0 because **no score system exists** (SMOKE-001 F-3). |
| A debug panel: fps, ticks, backend, save status | `formatDebugOverlay` | `score`, `authorities` and `contentErrors` print `n/a` by design — reserved for systems never wired in. |
| Nothing else | — | No NPCs, buses, students, time of day, interactables or audio. Keys and mouse now reach an adapter (INP-001) and the overlay will show them, but no system consumes the actions yet, so no key moves anything on screen. |

`?debug=0` hides the panel, `?renderer=webgl2` forces a backend, `?quality=low|medium|high` pins a
tier ([dev-flags.ts](../apps/web/src/dev-flags.ts)).

## v0.1 scorecard

09_ACCEPTANCE_AND_RISKS.md:35-50 defines v0.1 as sixteen features. Against trunk:

| # | v0.1 feature | Verdict | What is missing |
| --- | --- | --- | --- |
| 1 | Boots in Chromium, WebGPU preferred, WebGL2 fallback | **Done** | — |
| 2 | Spawn at the north entrance, 7:50 AM, buses, students, PA context | **Not started** | Spawns at the upright origin (`rapier-physics.ts:211`: "`CharacterDesc` carries no spawn transform"). `zone.hallway_north_1` exists as JSON, unread. No clock, no NPCs. |
| 3 | Roger can move (run, jump) + a vault stub | **Input done, movement not** | INP-001 ships the real adapter: 7 of 14 actions bound, `beginTick()` on the fixed loop, parity with `MockInput` gated in `test/input-mock-parity.test.ts`. Still nothing: `applyMovementIntent` has no caller — that is `PLY-004` (3B), and `vault` is bound to `ShiftLeft` with no consumer. |
| 4 | One streamed hallway with lockers, fire alarm, bottle-rocket locker, mop bucket, PA speaker | **Data only** | CONTENT-002's records gate in CI; the renderer draws the stub instead. No streaming: one hardcoded zone (`renderer-setup.ts:35-44`). |
| 5 | One teacher authority: patrol → suspicious → chase → catch → BUSTED → return | **Built, unwired** | `game-core/src/authorities/` is complete and tested; never registered on the loop; no NPC entity is created. |
| 6 | Heat 0-3 with 180 s cooldown fed by two pranks | **Half** | `core/heat.ts` ticks and decays correctly. Nothing raises heat, because pranks never run. |
| 7 | `prank.pull_my_finger` full five-stage flow | **Built, unwired** | `pranks/executor.ts` + its record; nothing constructs the executor. |
| 8 | `prank.fire_alarm` full flow + heat + score | **Built, unwired** | Same, and the score half has no system at all. |
| 9 | Score awards points for both pranks | **Not started** | Only the `score.awarded` / `score.summary` event names exist. |
| 10 | Notebook HUD: heat, score, prompt, pause, skip | **Done, starved** | Mounted and live (`boot.ts:282-298`); three of its five readouts have no producer. |
| 11 | `cutscene.class_bored` plays, pauses the sim, skips | **Done, unreachable** | Manager + pause gate work. Nothing in the world emits `cutscene.requested`. |
| 12 | Versioned save envelope, settings persist | **Done** | — |
| 13 | BUSTED ~30 s, skippable, partial reset, respawn | **Not started** | Two event names, no implementation. |
| 14 | Content JSON validates with cross-reference checks | **Done, with debt** | Gated by `pnpm content:validate`; 13 dangling `cue.` / `vfx.` / `bark.` references are an accepted ledger. |
| 15 | Debug overlay: backend, fps, zone, heat, score, content errors | **Half** | All six fields render; score, authorities and content errors print `n/a` for want of a producer. |
| 16 | Container builds; k8s deploys to redbulls-rampage.dcaulton.dev | **Half** | Image builds and serves clean; nothing pushed or applied. Registry, ingress class and TLS issuer open ([deploy/README.md](../deploy/README.md)). D-909: not shipped until live. |

**Tally: 4 done, 5 half, 7 not started** — as amended for INP-001, which moved row 3 out of not started; the
snapshot at `fcce371` scored 4/4/8. Both waves delivered every module they scoped. The wiring step is not in
either wave's plan.

## What `boot()` actually composes

The composition root's own ledger ([apps/web/src/boot.ts](../apps/web/src/boot.ts)):

| Registered by `boot()` | Never constructed anywhere |
| --- | --- |
| Event bus (one instance; everything shares it) | `createPrankExecutor` (PRNK-001) |
| Save service + localStorage adapter | The authority state machine (CORE-002) |
| Heat system (on the loop) | A score system — does not exist |
| HUD (`mountHud` + `createDomSurface`) | Anything from `@rbr2/audio` |
| Renderer (hallway stub + one capsule) | `CharacterAssetLibrary`, so no `.glb` is ever fetched |
| Physics world — **one** body: the player | An interaction system — does not exist |
| Cutscene manager + simulation pause gate | A gamepad input backend — INP-001 is keyboard/mouse |
| Keyboard/mouse adapter (INP-001): 7 of 14 actions bound, 9 listeners | Zone streaming, VFX, BUSTED |
| Fixed loop ticking **three** systems: input, physics, heat | — |

The two world rows are the two this page has not re-measured since `WRLD-001`–`WRLD-003`; the input rows are
INP-001's. The loop's `input` system is deliberately **outside** the cutscene pause gate: `beginTick()`
retires edges and zeroes the per-tick `look`/wheel deltas, so gating it would hold the last pre-cutscene
frame's keys open for the whole timeline (`apps/web/src/boot.ts:649-661`).

`@rbr2/content` is imported by `apps/web` for exactly one constant, `SHIPPED_CUTSCENES`
([main.ts:1](../apps/web/src/main.ts)). That is the entire content pipeline's presence in the game.

## `WRLD-001`, the packet everyone is waiting for

`boot.ts:575`, `boot.test.ts:714,717` and `renderer-setup.ts:71` all defer world and streaming
behaviour to **WRLD-001**. No such packet exists: it is in neither wave's table, neither plan
directory, and no canon doc. Every "we'll wire it when WRLD-001 lands" comment is a placeholder for
work nobody has scoped — which is precisely the gap this page describes.

## The arithmetic

| | |
| --- | --- |
| Product TypeScript | 22,238 lines |
| Test TypeScript | 20,143 lines (1,137 unit + 39 integration + 7 browser assertions) |
| Content JSON | 1,289 lines / 316 records — **none of it reaches the browser** |
| Model assets | 2 `.glb` + 2 binders + 1 manifest, 68,831 bytes — **served at `/assets/characters/**` since `WRLD-005`, still never fetched at runtime** |
| Merges that touched the game page | 6 of 30, all of them in Wave 1 |

## What closing the gap takes

In dependency order, and each one a packet rather than a project:

1. **Collide the world.** Turn CONTENT-001/002's zone geometry into static bodies through
   `IPhysics.createBody`, and spawn the player from content instead of the origin. Until this lands no
   other gameplay change is observable, and every browser test has to annotate free fall.
2. **Load the content pack at boot.** One loader call, a `RenderEntity` per prop, the zone's real
   blockout instead of `buildHallwayStub`. This is the change that stops the page looking empty.
3. **Own `packages/input`.** ~~Keyboard → `DEFAULT_BINDINGS` action ids → `applyMovementIntent`.~~ **Half
   done by INP-001:** the keyboard/mouse half exists — table, adapter, boot lifecycle, `MockInput` parity.
   The `applyMovementIntent` half is still open and is `PLY-004`; until it lands, parkour cannot be judged
   for feel (D-104) because nothing reads the actions.
4. **Spawn and drive one teacher.** Register CORE-002's state machine on the loop with one NPC entity.
   This is 09 row 5, and the first consumer that needs heat and score events to exist.
5. **Fire a prank.** Build `createPrankExecutor` in boot, bind it to an `interact` prompt, let it emit
   heat and score. That one wire lights up rows 6, 7, 8, 9 and half of 15 at once.
6. **Draw Roger as Roger.** Put `assets/characters/` behind a Vite `publicDir` (or a bundled URL) and
   hand it to `CharacterAssetLibrary` so the glb path gets its first consumer.
7. **Score, then BUSTED, then the cutscene trigger** — rows 9, 13 and 11, in that order.
8. **Deploy** — row 16: the three open operator values, and D-909's "shipped means live".

Items 1-3 are what stand between this repository and "a game you can play for ten seconds".

## How to keep this page honest

Any packet that changes what runs should update the scorecard row it moves, in its own PR. If a row
improves and this file does not say so, the packet's no-touch checklist is incomplete.
