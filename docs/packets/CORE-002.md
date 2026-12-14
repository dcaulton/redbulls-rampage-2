# TASK PACKET: CORE-002 — Authority state machine stub: patrol → suspicious → chase → catch → BUSTED stub → return

**Status: drafted by the agent executing it, on the human's instruction to take
CORE-002 next (08:410 — the human picked the packet by name, not its path list; see
"Workstream" for what that implies about `authorities/**`).**

This file is the packet as it was executed. The "Definition of done" and "Finished
state" sections describe the branch `task/CORE-002-authority-state-machine`; the
finished-state text lands in the same PR as the code.

## Packet ID

CORE-002 (Wave 1 order 6). Depends on: CORE-001 — merged as PR #5 (`6ce13b1`, core
modules) and PR #6 (`4319ce2`, `apps/web` wiring). It also lands after RNDR-001a /
RNDR-001b (PRs #7, #8) only because those merged first; there is no dependency.

Unblocks: SMOKE-001, whose slice line (08:437) requires "one teacher authority patrols,
becomes suspicious of a prank, chases, catches, plays a skippable ~30-second BUSTED stub,
clears heat, respawns Roger".

## Workstream

Game Core (08 workstream 4) per 08:400, which names CORE-002 as a Game Core packet.

**That collides with two other tables, and the collision is resolved here rather than
silently.** 08:71 gives workstream 5 (Authorities / NPC Behavior) ownership of
`packages/game-core/src/authorities/**` and `packages/game-core/src/characters/**`, and
07:541 repeats it. 08:82 is the rule that settles it: the scope table "is a default, not
a license to edit", and *the packet explicitly lists which paths it owns for that task*.
The human assigned CORE-002 by name, so this packet owns
`packages/game-core/src/authorities/**` for this one task. It creates **one** module set
(a state-machine stub) and deliberately does not grow into NPC behaviour work: no
`characters/**`, no Mario anger, no Lunch Lady trigger, no Mrs. Fortuna specifics
(02:210, 02:349) — those are workstream 5's, and the machine takes its character id as a
parameter precisely so it does not pick a canon authority for them.

## Objective

Make the authority loop real enough to drive the vertical slice: one authority that
patrols a waypoint route, accumulates suspicion from noise and witnessed pranks,
investigates, chases the player entity it can see, catches it inside a radius, runs a
30-second BUSTED stub that clears heat and can be skipped, then returns to its post.
Everything is game-core code with node-testable maths, so the packet is
machine-verifiable without a GPU, a browser, or a level.

## Owned files / paths

Game Core (in scope by 08:400 plus the overlap ruling above):

- `packages/game-core/src/authorities/**` — **new directory**: `tuning.ts`,
  `movement.ts`, `state-machine.ts`, plus `*.test.ts` beside each
- `packages/game-core/src/index.ts` — root exports for the new surface
- `packages/game-core/package.json` — no new dependencies expected

Tests and tracker bookkeeping:

- `test/authority-state-machine.test.ts` — new root integration test (precedent:
  CORE-001b's `test/core-loop-and-save.test.ts`)
- `docs/packets/CORE-002.md` — this file
- `PACKETS.md` — tracker rule ("updated in the same PR as the work"): the "Current
  packet" block, the `Status` cells of rows 4/5/6 (statuses only; the **order** column is
  untouched per 08:410), and one gate-state row

## No-touch files / paths

- `docs/context/**` (08:417)
- `packages/shared/**` — Architecture-owned (D-813). **This packet needs a change there
  and does not make it**: `AuthorityState` (`events.ts:31`) is
  `"patrol" | "suspicious" | "chase" | "return"` and cannot express D-307's `catch` or
  `BUSTED`. See Notes 1.
- `apps/web/**` — Architecture-owned. Nothing here is wired into the composition root;
  the debug overlay's `authorities:` segment (07:394) already accepts
  `readonly AuthorityState[]` from CORE-001's formatter and keeps printing
  `authorities: none` until an Architecture packet registers an authority in `boot.ts`
  (Notes 8).
- `packages/game-core/src/core/**` — CORE-001's modules; read from their own files, not
  edited
- `packages/game-core/src/pranks/**`, `.../stunts/**`, `.../challenges/**`,
  `.../busted/**` (Prank framework, 08:72 — PRNK packets own the real BUSTED manager;
  this packet creates none of those directories)
- `packages/game-core/src/characters/**` (workstream 5)
- `packages/render-three/**`, `packages/physics-rapier/**`, `packages/ui/**`,
  `packages/audio/**`, `packages/input/**`, `packages/cutscene/**`,
  `packages/content/**`, `packages/testing/**`, `tools/**`, `deploy/**`,
  `eslint.config.js`, `vitest*.config.ts`, `tsconfig*.json`, `.github/**`, `tools/ci/**`

## Context docs to read

- Required (08:356 "Authorities / NPCs" mapping): `00_PROJECT_BRIEF.md`,
  `01_CANON_WORLD.md`, `02_CHARACTERS.md` (authority roster 23-36, Mrs. Fortuna
  349-370), `03_CORE_LOOP.md` (authority state machine 98-118, heat model 64-96, chase
  and escape 120-144, BUSTED 146-180, acceptance 290-310), `08_AGENT_WORKFLOW.md`
  (workstream table 66-82, overlap rule 82, shared interface rule 84-89, DoD 166-183,
  Wave 1 391-410)
- Also read, because CORE-002 consumes and publishes them:
  `07_TECH_ARCHITECTURE.md` (game-core surface 85-94, event groups 146-161, debug
  overlay 384-402, testing layers 406-419, package ownership 536-544)

## Canon references

- **D-307** — the six states, in order: patrol → suspicious → chase → catch → BUSTED →
  return. This packet's whole shape.
- **D-302 / D-303** — heat is 0-3 and is "aggregate attention that modulates authority
  behavior and response intensity" (03:70); it never bypasses the endgame gate. Heat
  enters this machine only as a perception modifier.
- **D-304 / D-305** — crop-dust farts and fire alarms are detected as events but the
  source cannot be attributed to Roger. Therefore noise makes an authority
  **investigate a place**, never **chase Roger**.
- **D-306** — noise priority ordering (rockets/alarms > crashes/farts > band/waxer). The
  machine consumes the `noisePriority` number PRNK packets publish; it authors no table.
- **D-308** — escape by breaking line of sight, changing zones, hiding. Modelled as the
  lose-interest timer; zone-break escape is blocked on a missing event (Notes 6).
- **D-310 / D-311** — BUSTED outcome is context-selected and the first outcomes are
  mid-level chores. Outcome selection is **out of scope** (Notes 4); the stub runs an
  untitled 30-second sequence.
- **D-312 / 03:176-180** — after BUSTED, heat clears to 0, a partial reset applies, and
  Roger respawns nearest the punishment hallway. This packet does the heat clear and
  reports a respawn zone; the partial reset stays a later packet (Notes 5).
- **D-315** — BUSTED framing is skippable immediately → `skipBusted()`.
- 03:151 — "Length target: 30 seconds" → `BUSTED_SEQUENCE_SECONDS = 30`.
- 03:112-118 — the explicit TODO list of transition conditions and timers this packet
  has to stub.
- 07:394 — the debug overlay must show "Active authority states".

## Contracts consumed

- `@rbr2/shared`: `AuthorityState`, `CharacterId`, `EntityId`, `ZoneId`, `Vector3`,
  `Transform`, `EventBus`, `GameEventMap` (`player.moved`, `prank.effect`, `authority.*`,
  `busted.*`), `HeatLevel`
- `@rbr2/game-core` (same package, CORE-001): `FixedLoopSystem` (`./core/fixed-loop`),
  `HeatSystem` (`./core/heat`) — imported from their own modules, never through the barrel
  (CORE-001a Notes 10 load-order trap)
- Nothing from three, Rapier, or the DOM (07:72)

## Contracts produced or changed

Produced, in `@rbr2/game-core` only:

- `createAuthorityStateMachine(options)`, `AuthorityStateMachine`,
  `AuthorityStateMachineOptions`
- `AuthorityPhase = "active" | "catch" | "busted"` — the two D-307 states the shared union
  cannot name, carried beside `state` rather than inside it
- `AuthorityStatus` — id, `debugLabel`, state, phase, position, `suspicion01`, waypoint,
  BUSTED seconds left, current target, last `lost` reason: what the overlay, HUD and a
  future render entity read
- `AuthorityTuning` plus the default table; every threshold is overridable per authority
- Pure helpers `sightRadiusFor`, `suspicionRateFor`, `noiseSuspicionFor`,
  `distanceBetween`, `moveToward`, `nearestWaypoint`

Consumed-but-insufficient (filed, not edited — Notes 1 and 6):

- `AuthorityState` cannot express `catch` / `BUSTED` → request to Architecture to widen
  the union, or to rule that the six-state chain is a game-core concern and the contract
  stays four-valued.
- `zone.entered` / `zone.exited` carry `{ zoneId }` with no `entityId`, so a zone change —
  one of D-308's escape methods — is not attributable to the player and is not modelled.

**No `packages/shared` file is edited by this packet.**

## Content IDs touched

None. No character, zone, prop, bark, item or cutscene id is invented here (Notes 7):
`authorityId`, `targetId` and `homeZoneId` are constructor arguments, so the composition
root names them and this module stays canon-neutral. Test files use fixture ids
(`char.test.hall_monitor`, `player.roger`, `zone.new_hallway`) that are never exported.

## Deliverable

- **Code** — `packages/game-core/src/authorities/`:
  - `tuning.ts`: `AuthorityTuning` (13 named thresholds), `DEFAULT_AUTHORITY_TUNING`,
    `sightRadiusFor(heat)`, `suspicionRateFor(heat)`, `noiseSuspicionFor(priority)`,
    `resolveTuning(partial)` with validation.
  - `movement.ts`: `distanceBetween`, `moveToward` (arrives exactly, never overshoots),
    `nearestWaypoint`.
  - `state-machine.ts`: `createAuthorityStateMachine` — a `FixedLoopSystem`
    (`name = "authority:<id>"`) that subscribes to `player.moved` and `prank.effect` on
    the injected bus, reads the injected `HeatSystem` for perception, moves kinematically
    along the injected route, and publishes `authority.stateChanged`,
    `authority.suspicious`, `authority.chase`, `authority.caught`, `authority.lost`,
    `busted.started`, `busted.finished`. Exposes `status()` for the overlay/HUD,
    `skipBusted()` for the D-315 skip seam and `dispose()` to detach its listeners.
- **Barrel** — the names above exported from `packages/game-core/src/index.ts`.
- **Tests** — `movement.test.ts`, `tuning.test.ts`, `state-machine.test.ts` beside the
  modules; `test/authority-state-machine.test.ts` on the integration project.
- **Docs** — this file, `PACKETS.md` bookkeeping, and the change requests in Notes. No
  `docs/context/*` edit.
- **Debug labels** — `AuthorityStatus.debugLabel` is the authority's character id, so the
  07:394 overlay line and any future render-entity label come from one field. No renderer
  entity is created here (Notes 8).
- No assets, no content JSON, no `apps/web` change.

### Behaviour the code implements (the stub, precisely)

| From | To | Condition | Bus |
| --- | --- | --- | --- |
| patrol | suspicious | `suspicion01 >= suspicionThreshold` | `stateChanged`, `authority.suspicious` |
| suspicious | chase | target inside `sightRadiusFor(heat)` | `stateChanged`, `authority.chase` |
| suspicious | patrol | suspicion decayed to 0 at the investigated point | `authority.lost`, `stateChanged` |
| chase | phase `catch` → `busted`; state stays `chase` | distance ≤ `catchRadiusMps` | `authority.caught`, `busted.started`, `heat.clearHeat` |
| chase | return | `loseInterestSeconds` without sight | `authority.lost`, `stateChanged` |
| phase `busted` | return | 30 s of simulated time, or `skipBusted()` | `busted.finished` |
| return | patrol | arrived back at the nearest route waypoint | `stateChanged` |

Suspicion is a `0..1` accumulator. In sight it rises at `suspicionSightGainPerSecond`; a
`prank.effect` inside the sight radius adds `suspicionWitnessBonus` (that is "sees Roger
pranking", 03:310); a `prank.effect` inside `noiseRadiusMps` but out of sight adds
`noiseSuspicionBase + noiseSuspicionPerPriority * noisePriority` and moves the
*investigation point* to the noise position — never a chase, because D-304/D-305 say the
source cannot be attributed. Both sight range and suspicion gain scale with heat
(`1 + sightHeatBonusPerLevel * heat`; D-302's "modulates authority behavior"). In a tick
with no gain, suspicion decays at `suspicionDecayPerSecond`.

## Acceptance tests

- **Unit** — `movement.test.ts`: `distanceBetween` (3-4-5 triangle, symmetry, identity);
  `moveToward` (stops exactly on the target, never overshoots a short step, zero-distance
  step returns a copy, non-finite input returns the original); `nearestWaypoint` (nearest
  of several, first index wins a tie, single-waypoint route).
  `tuning.test.ts`: heat scales the sight radius and the suspicion rate monotonically and
  does not scale what should not scale; `noiseSuspicionFor` is monotonic in priority and
  stays in `0..1`; `resolveTuning` rejects non-positive or negative overrides with
  `RangeError`; the defaults are the shipped constants.
  `state-machine.test.ts`: starts `patrol` at waypoint 0 and walks the route, advancing at
  `waypointToleranceMps`; noise inside the noise radius raises suspicion and sets an
  investigation point but **cannot** start a chase (D-304/D-305); a witnessed prank does
  cross the threshold; `patrol → suspicious` emits `stateChanged` + `authority.suspicious`
  with `suspicion01` in range and walks toward the noise; sight while suspicious → `chase`
  + `authority.chase` carrying `targetId`; a target that stays out of sight for
  `loseInterestSeconds` → `authority.lost` then `return` then `patrol`; suspicion cooling
  to 0 → `authority.lost` + back to `patrol`; catch radius → `authority.caught`, phase
  `catch` then `busted`, one `busted.started` with `durationMs === 30000`, one `clearHeat`;
  `authority.stateChanged` never carries a value outside the four-state union; the
  sequence advances on simulated time only (fake wall-clock advances nothing);
  `skipBusted()` finishes it immediately and a second skip is a no-op; `busted.finished`
  reports the injected `homeZoneId` and `heatCleared: true`, then `return` walks back and
  `patrol` resumes with suspicion reset; heat 3 sees further than heat 0 on identical
  geometry; no bus / no heat system does not throw; `dispose()` returns
  `bus.listenerCount()` to its pre-construction value; `NaN`, zero, negative and infinite
  ticks are ignored; `name` is `authority:<id>`; movement events for an entity other than
  `targetId` are ignored.
- **Integration** — `test/authority-state-machine.test.ts`: one `GameEventBus`, one
  `createFixedLoop`, the real `createHeatSystem` and the authority, advanced by `pump()`:
  the full D-307 chain (noise → suspicious → chase → catch → BUSTED → return → patrol)
  measured in tick counts, heat cleared mid-sequence, `busted.finished` after 30 simulated
  seconds; the escape branch (chase → lost → return → patrol); `formatDebugOverlay`
  printing `authorities: chase 1` for the 07:394 line; and 30 Hz vs 60 Hz catching and
  busting at the same simulated time (D-708).
- **Content validation**: n/a — no `packages/content/**` change; the gate still runs.
- **Manual/smoke**: no evidence attached, because nothing reaches the browser (`apps/web`
  is no-touch; Notes 8). The integration test is the executable substitute, and SMOKE-001
  remains the browser gate for 08:437's slice line.

## Definition of done checklist

See "Finished state" at the foot of this file — filled in with the implementation commit,
which is how CORE-001a recorded the same thing.

## Scope budget

2 hours. One package, one new directory, one integration test. Declared split line had it
overrun: **CORE-002a** = the three modules + unit tests, **CORE-002b** = root integration
test + wiring request. It did not overrun, so it ships as one packet.

## Notes / open questions

1. **`AuthorityState` is four-valued; D-307 is six. Cross-workstream request — filed, not
   applied.** `packages/shared/src/events.ts:31` ships
   `"patrol" | "suspicious" | "chase" | "return"`, so `catch` and `BUSTED` have no name in
   the contract. The machine models all six: catch and BUSTED live in `AuthorityPhase` and
   reach the bus through `authority.caught`, `busted.started` and `busted.finished`, while
   `authority.stateChanged` stays inside the shipped union so no consumer receives a value
   its type forbids. Two acceptable resolutions, both the human's to pick: widen
   `AuthorityState` to
   `"patrol" | "suspicious" | "chase" | "catch" | "busted" | "return"` in an Architecture
   packet (CORE-002 then deletes `AuthorityPhase`), or rule the six-state chain a game-core
   detail and keep the contract four-valued.
   - Requested change: `packages/shared/src/events.ts` — `export type AuthorityState = …`
   - Owning workstream: Architecture · Blocking: **no** — this packet completes without it
   - Proposed owning packet: ARCH-003 (already proposed under `PACKETS.md` "Decisions")
2. **Every threshold in `tuning.ts` is a stub placeholder and says so at its own line.**
   03:112-118 defers exactly these ("Transition conditions and timers per state", "Can
   suspicion decay back to patrol if Roger is unreachable?", "Can chase end in escape and
   return to patrol?", "TODO: escape timer values"), and 03:72's heat-behaviour table is
   headed "needs implementation confirmation". They are named constants with a provenance
   comment each, overridable per authority, so a later balance packet edits a table instead
   of hunting magic numbers. A context change request to write the tuned numbers into 03
   belongs to whoever tunes them, not to this packet.
3. **Rulings on 03:112-118, stated so they can be overruled.** Suspicion does decay back to
   `patrol`. A chase does end in escape: after `loseInterestSeconds` without sight the
   authority emits `authority.lost` and returns. A catch always leads to BUSTED, which is
   03:117's own stated assumption ("Assume BUSTED for now") — no squirm-free mechanic here.
   `authority.lost` fires from both give-up paths (chase escape, and suspicion cooling while
   investigating) with distinct `reason` strings, because a developer reading the overlay
   otherwise cannot tell "gave up" from "still looking".
4. **BUSTED outcome selection is not here.** D-310 and 03:157-166 map catch context to a
   chore (peel potatoes / clean graffiti / take out garbage / help teachers). That is the
   BUSTED manager's job — 08:72, `packages/game-core/src/busted/**`, a PRNK packet. This
   stub runs a duration-only sequence and publishes the two events, so the manager can
   replace the phase without touching a single transition.
5. **The partial reset (D-312) is not here.** No prop reset, no collectible loss, no respawn
   placement. `busted.finished.respawnZoneId` is the injected `homeZoneId`: 03:44's
   "hallway nearest the area where Roger performed his punishment" needs a zone graph and a
   punishment area this packet has no right to invent.
6. **Zone-break escape is unimplementable today and is not faked.** D-308 and 03:142 make a
   zone transition a first-class escape, but `GameEventMap["zone.entered"]` is
   `{ zoneId: ZoneId }` with no `entityId`, so the machine cannot tell whether *Roger*
   changed zones or an unrelated entity streamed. Requested: an entity-scoped
   `zone.entered` / `zone.exited`, or a `player.zoneChanged`. Owning workstream:
   Architecture · Blocking: **no** — escape works through distance and time. Until then
   hiding in a classroom and the walk-in cooler (D-309) are unmodelled too: both are zone or
   prop conditions.
7. **No canon id is invented and no canon authority is picked.** 02:29 and 02:349 make Mrs.
   Fortuna the "Must" hallway authority, and it is tempting to hard-code her. The roster is
   workstream 5's and ids are content decisions, so the machine takes `authorityId` /
   `targetId` / `homeZoneId` from its caller and the tests pass fixture ids. Consequence
   worth naming: nothing here knows Mrs. Fortuna exists, so nothing here can be wrong about
   her.
8. **Nothing runs in the browser yet, and that is the boundary, not an oversight.**
   Registering an authority in `apps/web/src/boot.ts`, stepping it on the fixed loop and
   feeding `formatDebugOverlay({ authorities })` is an Architecture-owned change; the
   formatter half already shipped in CORE-001 (the `authorities:` segment prints `patrol 1`,
   `chase 1` or `none`).
   - Requested change: an Architecture packet (or a grant here) for authority wiring —
     construct one authority in `boot()`, `loop.addSystem(authority)`, pass
     `authorities: [authority.status().state]` into the overlay input, and dispose it with
     the handle.
   - Owning workstream: Architecture · Blocking: **no** for CORE-002; **yes** for the
     07:394 / 08:442 overlay acceptance line in the browser and for SMOKE-001 ever seeing an
     authority on screen.
9. **Stub movement is kinematic, not physically simulated.** The authority integrates a
   position along waypoints with plain `Vector3` maths; it has no collider, cannot be blocked
   by a wall, and sight is a radius with a heat bonus rather than occlusion. Real authority
   movement belongs with the Physics packet's character controller plus CONTENT-002's
   hallway nav data; occlusion belongs with zone geometry.
10. **The BUSTED timer runs on simulated time, so a host that pauses the loop pauses the
    sequence.** Deliberate — it is what makes "30 seconds" (03:151) testable and identical at
    30 and 60 Hz — but it hands the Cutscene packet a decision: if BUSTED holds the
    simulation (D-315 says cutscenes pause the game) the sequence freezes with it, and
    `skipBusted()` still works because the skip is not on the tick path.
11. **Detection is deterministic; the doc's "detection probability" is not implemented.**
    03:96 makes line of sight "intentionally unreliable" and lets Roger reduce detection
    probability by walking away. This stub expresses that through radii and the
    lose-interest timer rather than a dice roll, so the machine stays reproducible in tests
    and the overlay explains itself. Randomised detection is a tuning decision 03 does not
    fix; it is flagged rather than invented.
12. **One authority, one route, one target — by design.** 08:400's title is "one teacher".
    Multiple authorities, zone-restricted rosters (03:118 "Which authorities can enter which
    states in which zones"), Mario's anger meter (D-204/02:139) and the Lunch Lady trigger
    (D-207) are workstream 5 behaviour packets. The machine is per-authority and
    allocation-free enough to run several, but nothing here aggregates them.

## Finished state

_To be written by the implementation commit._





