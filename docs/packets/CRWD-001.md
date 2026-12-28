# CRWD-001 — the zone's `crowd` block becomes students walking the hallway

**Status**: **implemented, gated, committed and pushed** on `task/CRWD-001-crowd-spawner-route-follower` — spec first
(see *Written*), every gate re-run on the final tree (see *Gate results*): unit **79 files / 1,749 tests** · integration
**19 files / 127 tests** · e2e **21 / 21** · typecheck, lint, content, assets and build all exit **0**. **PR not opened** —
this box has no `gh` CLI and no `GITHUB_TOKEN`; the compare link and the finished body are handed over in *Hand-off*
(AGENTS §1).
**Human owner**: Dan
**Source**: `docs/ws4/01_sequence.md` §"order 4 — `CRWD-001`: the crowd spawner and route follower" (lines 108–124)
**Depends on**: WRLD-002 / CONTENT — `packages/content/json/zones/hallway_north_1.json`, whose `crowd` block is this row's whole input · PLY-005 — `placedCharacterEntities` (`apps/web/src/renderer-setup.ts:285`), the shape `crowdCharacterEntities` copies · RNDR-002 — `packages/render-three/src/gltf-character.ts`, the pipeline a `mesh` entity with a `char.*` id reaches · CORE-002 — `packages/game-core/src/authorities/movement.ts` (`moveToward`, `distanceBetween`), the waypoint maths this row reuses rather than re-writes · PLY-004 — `wrapRadians` and the `atan2(x, z)` facing convention (`player/movement.ts:243-254`).
**Blocks**: sub-wave 4B's other three rows — ANIM-001 has nothing to animate until characters move, and AUTH-001 (order 6) is the same route-follower shape with a different body. 4B's exit ("characters that move") reads this row first.
**Satisfies**: **ALIVE-2**; **D-749** (`docs/ws4/00_decisions.md:127-145`); 05:59 re-asserted ("Ambient crowd" as an interaction of the shipped zones).
**Written**: at pickup, before any code — the order `PACKETS.md:272-276` restored in SCI-001. The decisions below are decisions taken in advance, and *Verification record* reports measurements against a spec fixed before the first line was written.

**Branch**: `task/CRWD-001-crowd-spawner-route-follower`, cut from `main` at `e9bbae3` (SCI-001's merge, PR #55).

**Owned paths** (`01_sequence.md:114-117`): `packages/game-core/src/crowd/**` (new) · `apps/web/src/boot.ts` (add the system to `loopSystems`) · `apps/web/src/renderer-setup.ts` (a `crowdCharacterEntities` builder, same shape as `placedCharacterEntities`) · `packages/game-core/src/crowd/crowd.test.ts` (new, colocated — `vitest.config.ts` keeps `test/**` integration-only) · "one overlay segment (`crowd:`)". Five additions the row's list omits and the row's own exit gate requires are declared up front rather than folded in later: **DEV-1** `packages/game-core/src/index.ts` (the barrel every game-core name crosses on) · **DEV-2** `test/crowd-boot-render.test.ts` (the row's `test:integration` clause — "the render frame carries the crowd entities and the overlay line matches the count" — has to live in a `test/` file, and `test/**` is not on the list) · **DEV-3** `apps/web/src/boot.test.ts`, which this row's loop registration moves the census pins of · **DEV-4** `test/boot-content.test.ts`, whose render-entity census has to learn a fourth kind of
entity · **DEV-5** `e2e/character-assets.spec.ts` and `e2e/visual-smoke.spec.ts`, five browser cases that counted character
fallbacks per bound record and now have to count them per entity.

**Stop conditions** (D-749's scope and `01_sequence.md:279-283`, read as bans): a physics body, collider or push for a crowd member · navigation around props, obstacle avoidance, or any pathfinding (routes are straight segments) · player collision or the crowd reacting to Roger · a new `packages/shared/**` type, event or `RenderFrame` field · a `crowd` slot inside game-core's `formatDebugOverlay` (`packages/game-core/src/core/**` is not this row's) · a new content field or any edit to `packages/content/**` (the crowd block is read as authored; a speed field would be a schema change) · any character asset under `assets/**` (the box fallback is the honest degradation, and its absence is a finding) · locomotion *animation* (ANIM-001's row: this row produces positions and yaw, not joint swings) · a crowd on the north entrance's 12 · crowd state in the save file or the HUD.

---

## Objective

The `crowd` block on the live zone stops being data nothing reads. A fixed-loop crowd system in `@rbr2/game-core` fills `zone.hallway_north_1` to `targetCount: 6` with student entities that walk the authored three-waypoint polyline, turn to face their next waypoint and leave at its end; `apps/web` draws each one through the character pipeline it already has, and the `?debug=1` overlay prints `crowd: <live> of <target>`.

## Background

Four facts, all read off `main` at `e9bbae3` before the design was fixed.

1. **The block exists and nothing consumes it.** `packages/content/json/zones/hallway_north_1.json` authors
   `crowd: { targetCount: 6, arrivalWindowSeconds: 600, priority: "normal", routes: [ {0,0,14}, {0,0,30}, {0,0,48} ] }`
   — one polyline, three waypoints, 34 m of hallway running +Z. A repo-wide grep for `targetCount` / `arrivalWindowSeconds`
   in `*.ts` returns **nothing**: the field has never been read by code, and `zone.schema.json`'s `crowd` object
   (`additionalProperties: false`, `required: ["targetCount"]`) is the only place it is described.
   `zone.north_entrance` asks 12 over 300 s with `priority: "boot"`, and `bootActiveZones` (`renderer-setup.ts:83-95`)
   makes `packZoneIds[0]` — the hallway — the weight-1 zone, so **the live crowd is 6**.
2. **The route and the schedule are already decided, in prose.** D-749 gives the algorithm: the first **two** students
   start at t = 0, the rest are "staggered evenly across `arrivalWindowSeconds / targetCount`", each walks the polyline
   linearly at constant authored speed, turns to face the next waypoint, despawns at the last waypoint, and respawns at
   the first only while the zone is active and the target is unmet; `priority: "boot"` fills immediately, `normal` staggers.
3. **The renderer needs no new seam.** `IRenderer.createOrUpdateEntity` / `removeEntity` are on the contract
   (`packages/shared/src/renderer.ts:308-309`), the boot frame pump already re-describes a live entity every frame
   (`boot.ts:1552-1556`), `placedCharacterEntities` is the copyable entity shape, and 06:386's animated-NPC cap
   (24 WebGPU / 16 WebGL2) is what makes a shared-body crowd affordable (`gltf-character.ts:10-15`).
4. **Two things the row's wording assumes do not exist**: a number to walk at (**F-1**), and a student `.glb`
   (**F-2**). Both are findings with a named owner, not things this row invents a substitute for.

## Decisions, taken before the code

**SC-1 — the system is `createCrowdSystem(options)`, a `FixedLoopSystem`, and it owns all crowd state.** `@rbr2/game-core`
has never read a content record (`prank-wiring.ts:24-28` states the boundary PRNK-002 DEV-1 recorded), so the split is the
one that packet used: the *system* lives in `packages/game-core/src/crowd/` and knows numbers, waypoints and seconds; the
*shell* reads the zone record and hands it numbers. `options` is therefore `{ targetCount, arrivalWindowSeconds, priority,
route, speedMps?, idPrefix? }` — plain values, no `Record<string, unknown>`, no `@rbr2/content` import. `tick(deltaSeconds)`
advances every member; `snapshot()` answers `{ target, live, elapsedSeconds, members }`. It publishes **no events**: D-749
makes the crowd render-only, `packages/shared/src/events.ts` has no crowd channel, and inventing one is a shared-contract
change this row does not own. It touches no bus, no physics world and no save.

**SC-2 — the stagger is over `arrivalWindowSeconds / targetCount` seconds, not across the whole window.** D-749's sentence
— "staggered evenly across `arrivalWindowSeconds / targetCount`" — names the *span* as 100 s for this zone, and that is the
reading that lets the row's own exit gate pass. The alternative reading (the remaining students spread over all 600 s, one
every 100 s) cannot produce "six live by mid-window": a student walks the 34 m polyline in 28.3 s at the speed in SC-4, so
a student released at t = 100 is gone by t = 128 and the hallway's concurrent population is bounded by how many generations
overlap. Spreading six releases 100 s apart with a 28 s lifespan never yields more than two live at once, at any speed
compatible with a walking human — the clause is only satisfiable under the span reading, so the span reading is taken, and
the arithmetic is recorded here (and asserted in `crowd.test.ts`) rather than assumed. Concretely for the shipped zone:
students 1–2 at t = 0, then one at t = 33.3 s, 66.7 s, 100 s — the 100 s span divided into `targetCount − 2 = 4` equal gaps.

**SC-3 — `priority` decides the first frame, not the walk.** `"boot"` releases every student at t = 0 (D-749: "boot fills
immediately"), so the north entrance's 12 would be twelve on the first tick. `"normal"` uses SC-2's stagger. `priority` is
absent-able in the schema, and an omitted `priority` is read as `"normal"` — the conservative reading, since `"boot"` means
"materialise the crowd before the player can see it arrive".

**SC-4 — speed is a game-core tuning default, because the schema has nowhere to put it.** `zone.schema.json`'s `crowd`
object is `additionalProperties: false` with exactly four properties and none of them is a speed; `movementSet: ["walk",
"run"]` on `char.generic_student` is a name list, not a number; and no canon document states a student walking speed (grep
for `m/s` / "walk speed" across `02_CHARACTERS.md`, `03_CORE_LOOP.md`, `05_CONTENT_AND_SCHOOL_MAP.md`: no hit). So
`packages/game-core/src/crowd/tuning.ts` owns `CROWD_WALK_SPEED_MPS = 1.2` — a human walking pace, deliberately below
`PLAYER_MOVE_TUNING.walkSpeedMps` (3.2) so Roger overtakes the crowd, which is what "a hallway of students" means playably —
and `createCrowdSystem` takes `speedMps` as an override exactly as `resolveTuning` does for authorities
(`authorities/tuning.ts:176`). The exit gate's "the authored speed" is then *the speed the system was authored with*, read
by the test from the same constant rather than retyped. This is **F-1**: the number belongs in content, and adding it is a
schema change (`packages/content/**` is a stop condition here).

**SC-5 — despawn leaves a one-tick hole, so the shell can see the removal.** D-749 wants "despawns at the polyline's last
waypoint — then respawns at the first waypoint only if the zone is still active and the target is still unmet". If a member
that reached the end reappeared in the same tick, `live` would never change, the overlay would never move, and the shell
would never call `renderer.removeEntity` — two of the things the exit gate asks to see. So the end of a lap is two ticks:
the tick that arrives at the last waypoint retires the member (it leaves `snapshot().members`, and the shell removes its
entity), and the next tick's spawn pass re-admits it at waypoint 1 while the target is unmet. The population is therefore
`min(target, released)` with at most one member blinking per lap, which is invisible at 60 Hz and assertable at the tick
level. `active` is a flag on options (default `true`) so a zone teardown can stop respawns without deleting the system.

**SC-6 — entity ids are minted, asset ids are read from content.** A content `char.*` id is a *unique* entity id
(D-734, `placedCharacterEntities`), and six students share one record, so the shell cannot key six entities by one id.
Members are keyed `crowd.<zone suffix>.<index>` — `crowd.hallway_north_1.0` … `.5` — which keeps them out of the `char.*`
namespace `test/character-binding-boot.test.ts:188-196` treats as the NPC set, and makes a draw-call dump readable. The
**asset** id is not a literal in `apps/web`: `boot.ts:1547-1551` goes out of its way so that "no character name in this file
picks it", and a crowd builder that hardcoded `char.generic_student` would break that rule. The record carries the answer —
`char.generic_student` is the only shipped character tagged `crowd` (`generic_students.json`: `["generic","student",
"crowd"]`) — so `crowdAssetIdFor(contentCharacters)` selects on the tag, in pack order, first match, and
`crowdCharacterEntities` takes the id as a parameter. A pack with no crowd-tagged record yields `null`, and the shell says
so on the boot line rather than guessing a body.

**SC-7 — the entity is a character mesh, feet on the authored ground, yaw from the segment.** Same shape as
`placedCharacterEntities` (`renderer-setup.ts:295-303`): `primitive: { kind: "mesh", meshId: <asset id> }`, position
transcribed from the polyline (the route's authored `y` is `0` and the committed bodies stand on `y = 0`, decision P5-3),
`rotation` the `yawQuaternion(yaw)` the placed builder already uses, `debugLabel` the member id. Yaw is
`Math.atan2(d.x, d.z)` — PLY-004's `+Z→+X` convention (`player/movement.ts:243-249`) — recomputed when a member takes its
next segment and turned instantly rather than damped: D-749 says "turning to face the next waypoint", and ANIM-001 (order 5)
is the row that owns smoothing; a second, unowned turn-rate constant here would be a number ANIM-001 then has to fight.

**SC-8 — `crowd:` is a shell segment, suppressed at zero target.** `formatDebugOverlay`'s slot list is game-core `core/`'s
and this row does not own it, so the segment goes in the way `colliders:` and `interact:` did —
`withOverlaySegment(overlayText, "crowd:", …)` ahead of the `input:` tail, per the "a new segment must not eat the tail"
rule `boot.ts:1432-1434` records. The line is `crowd: <live> of <target>`. It is **suppressed when the zone asks for no
crowd** (`targetCount` absent or 0): the exit gate's second clause is "a zone with `targetCount: 0` produces zero entities
and no overlay segment", and unlike `interact:` an absent crowd has nothing to answer — printing `crowd: 0 of 0` would claim
a crowd block had been read when the pack has none.

**SC-9 — it joins the loop last, behind the cutscene gate.** `gatedSystems` (`boot.ts:1217-1241`) ends with the prank
executor; the crowd goes after it. Crowd members are simulation (they advance with simulated seconds, so a cutscene must
freeze them — a hallway that keeps walking through a timeline is the D-739 failure in miniature), and unlike the prompt
system they consume nothing, so nothing in the ordering depends on them and nothing they read depends on the order.
`boot.test.ts:690`'s census pin therefore moves **6 → 7**, which is DEV-3's reason for existing: a loop registration that
*did not* move the count would mean the system was never registered.

**SC-10 — `crowd` goes on `GameHandle`, not on `RenderFrame`.** `GameHandle` is declared in `apps/web/src/boot.ts:116` —
this row's own file — and `heat` / `score` / `interaction` are on it for exactly this reason: a test needs the system the
composition root actually built, not a re-derivation. `RenderFrame` is `packages/shared` and carries only
`{tick, alpha, camera}`; crowd entities travel as `RenderEntity` calls, which is the channel the renderer already has.

## Deliverables

**D1 — `packages/game-core/src/crowd/tuning.ts` (new).** `CROWD_WALK_SPEED_MPS` (SC-4) and
`crowdArrivalTimesSeconds({ targetCount, arrivalWindowSeconds, priority })`, the schedule SC-2/SC-3 describe, exported so
the test and the shell read the same arithmetic instead of restating it. `targetCount: 0` returns `[]`; a count of 1 or 2
returns the t = 0 batch with no stagger; a `boot` priority returns `targetCount` zeroes; an absent `arrivalWindowSeconds`
(the schema allows it) falls back to no stagger, because a release schedule with no window is "all of them, now".

**D2 — `packages/game-core/src/crowd/crowd-system.ts` (new).** `interface CrowdMember { id, index, position, yawRadians,
waypointIndex, lap }`, `interface CrowdSnapshot { target, live, elapsedSeconds, members }`, `interface CrowdSystem extends
FixedLoopSystem { snapshot(); entityIds(); }` and `createCrowdSystem(options)`. Movement is CORE-002's `moveToward` along
`route[i] → route[i+1]` with the leftover budget consumed by the next segment in the same tick, so a member advances
`speedMps × deltaSeconds` *along the polyline* rather than teleporting to a segment endpoint; yaw is SC-7's
`atan2(d.x, d.z)`; `isFiniteVector` guards the inputs, and a route with fewer than two waypoints yields a system that ticks
and spawns nothing rather than a member with no direction to face.

**D3 — `apps/web/src/renderer-setup.ts` gains three readers and one builder.** `crowdBlockOf(zoneRecord)` (defensive:
`targetCount` only if it is a non-negative finite number, `routes` only as finite `{x,y,z}` triples, `priority` only the two
schema strings — the `characterIdOf`/`placementOf` house style), `crowdRouteFor(activeZoneRecords)` picking the block off the
zone boot actually activated, `crowdAssetIdFor(contentCharacters)` selecting the `crowd`-tagged record (SC-6), and
`crowdCharacterEntities(members, { assetId, … })` producing one `RenderEntity` per member in the shape SC-7 states.

**D4 — `boot.ts` builds, registers, feeds and reports.** One construction from the active zone's block (a zone with no
block → `targetCount: 0` → an inert system, not a missing one); `simulationGate.gate(crowd)` appended to `gatedSystems`
(SC-9); inside the frame pump's `if (!recovering)` block, after the player entity, a per-frame diff — `createOrUpdateEntity`
for every member in `snapshot().members`, `removeEntity` for every crowd entity id the system no longer reports — so a
despawn reaches the renderer without the shell keeping a second set of who-is-alive; the `crowd:` segment (SC-8); and
`crowd` on `GameHandle` (SC-10).

**D5 — the tests the exit gate names.** `packages/game-core/src/crowd/crowd.test.ts` (unit, colocated) and
`test/crowd-boot-render.test.ts` (integration: the real `boot()` on the shipped zone records, `MockRenderer`, positions on
the render side and the overlay line on the panel side).

## Acceptance tests

The row's exit gate is `01_sequence.md:119-124`, clause by clause. Every number below is *read from the shipped record* or
from `crowd/tuning.ts` in the test itself — no distance, count or second is retyped from this file.

| Clause | Where | What it pins |
| --- | --- | --- |
| "a zone record with `targetCount: 6`, one three-waypoint polyline and `600 s`" | `crowd.test.ts` schedule block | the shipped record's own numbers drive the system; the release schedule is `[0, 0, 33.3, 66.7, 100]` under SC-2 |
| "boots with two walkers live at t = 0" | `crowd.test.ts` + `test/crowd-boot-render.test.ts` | after the first tick `live === 2`, both at `routes[0]`, and exactly two crowd entities have reached the renderer |
| "six live by mid-window" | `crowd.test.ts` | at t = 300 s `live === 6`; at t = 100 s (end of the release span) it is already 6 |
| "each at the authored speed along the polyline (position assertions, not 'moved a bit')" | `crowd.test.ts` | after N ticks a member's arc-length distance from `routes[0]` is `speedMps × N × step` to within one tick's travel, measured **along** the polyline (segment-aware helper), and `snapshot().members` positions equal the expected point |
| "each removed at the terminal waypoint" | `crowd.test.ts` + `test/crowd-boot-render.test.ts` | a member never appears beyond the polyline's end; the tick it arrives its id leaves `entityIds()`; the integration test asserts the id reaches `MockRenderer.calls.removed` |
| "A zone with `targetCount: 0` produces zero entities and no overlay segment" | `crowd.test.ts` (empty schedule) + `apps/web/src/boot.test.ts` | a boot whose active zone has no `crowd` block pumps frames with no `crowd.` entity on the renderer and no `crowd:` in the panel |
| "the render frame carries the crowd entities and the overlay line matches the count" | `test/crowd-boot-render.test.ts` | entity mesh ids are the crowd-tagged record's id, positions are finite and on the route, and the panel's `crowd: <live> of 6` number equals the member count the renderer was last given |
| `priority: "boot"` (D-749) | `crowd.test.ts` | a 12-target `boot` zone releases twelve at t = 0 — the north entrance's shape, asserted as data, not put in the live zone |

## Findings

- **F-1 — there is no authored speed, and the row's exit gate asks for one.** The crowd block's schema is
  `additionalProperties: false` over `{ targetCount, arrivalWindowSeconds, routes, priority }`
  (`packages/content/schemas/zone.schema.json`), the character record offers `movementSet: ["walk","run"]` with no number,
  and no canon doc states an ambient-student pace. SC-4 puts `1.2 m/s` in `crowd/tuning.ts` and reads it through an option,
  which is the only honest place left inside this row's owned paths. The right home is the record: a
  `speedMetresPerSecond` on the crowd block (or a speeded `movementSet`, which is where that field was always heading).
  **For Content + Architecture** — either is a schema change plus a validator change, and neither is CRWD-001's to make.
  Until it lands, tuning is the source and the zone's six students walk at a number a programmer chose.
- **F-2 — `char.generic_student` has no committed `.glb`, so the crowd draws the named box fallback.**
  `assets/characters/manifest.json` lists two assets (`char.roger`, `char.generic_hall_monitor`); `characterAssetPaths`
  resolves `char.generic_student` to `generic_student/generic_student_body_base.glb`, and `httpCharacterAssetSource` maps a
  404 to `null` (`gltf-character.ts:229-236`) — the "asset is not deployed" path 07:190 calls normal degradation. The bytes
  exist in principle: CHAR-004 records that charpipe emits **one glb per `rig`**, that all four generics are `biped_v1` with
  byte-identical `proportions`/`slots`, and that "lowest id of the four … owns the shared `.glb`", and
  `httpCharacterAssetSource` takes a `paths` override precisely so "a manifest-driven caller can supply its own"
  (`gltf-character.ts:225-226`). Two fixes, neither in this row's paths: deploy the shared body under `generic_student/`
  (assets pipeline / CHRP), or resolve generic records to their rig's asset through that override (a `renderer-setup`
  decision that needs Architecture's blessing, because it decides what "one asset per rig" means at runtime). What ships
  here is the *correct entity* — `meshId` is the record the pack tags as the crowd — so the fix is one file of bytes or one
  resolver, not a rewire. The integration test asserts the mesh id and the transform, which are true either way, and does
  **not** claim a body was drawn.
- **F-3 — the row's own schedule clause is only satisfiable under one reading of D-749.** SC-2 gives the arithmetic; the
  short form is that with a 600 s window, a 34 m route and a walking human, "six live by mid-window" is impossible if the
  six arrivals are spread across the window. This row implements the span reading and pins the consequence in a test. If
  Architecture meant the window-spread reading, then "six live by mid-window" has to come out of the exit gate and
  `arrivalWindowSeconds` has to stop meaning "the hallway is never full until the window has run" — flagged, not decided.
- **F-4 — the row's owned-path list has no integration test file and no barrel.** `01_sequence.md:114-117` names
  `packages/game-core/src/crowd/**`, `boot.ts`, `renderer-setup.ts`, `crowd.test.ts` and "one overlay segment", while
  `:123-124` requires a `test:integration` assertion — and `vitest.config.ts` keeps `test/**` out of the unit run, so that
  clause cannot be met from a colocated file. Same for `packages/game-core/src/index.ts`, the only way a name leaves
  `@rbr2/game-core` (SCI-001's D2 says so in terms). Both are claimed as DEV-1/DEV-2 above rather than done silently.

## Notes / open questions

- **N-1 — the question `01_sequence.md:282-283` asks, answered only as far as this row is allowed to.** Six render-only
  students on one three-waypoint polyline is what "alive" means here: no avoidance, no push, no reaction to Roger. They walk
  *through* the locker-line props, because `hallway_north_1`'s route is the corridor centreline at `x = 0` and no shipped prop
  sits on it — a route-authoring accident waiting to happen rather than a solved problem. Blocking or pushing Roger is a
  physics packet (the row's own `:279-281` says so), and this row leaves the door open: the crowd positions are the sim's, so
  that packet can add colliders without disturbing the schedule.
- **N-2 — what ANIM-001 should read.** `CrowdMember` carries `position`, `yawRadians`, `waypointIndex` and `lap`, and the
  shell re-describes the entity every frame, so the animator has both the pose and the heading it wants. This row does not
  use `alpha`: the player capsule is pushed at raw tick position today (`boot.ts:1546-1556`), and interpolating the crowd
  alone would make six students smoother than the player. If a packet turns on interpolation it should do all characters at
  once — noted for ANIM-001, not decided here.
- **N-3 — the north entrance's 12 are untouched.** `zone.north_entrance` (12 over 300 s, `priority: "boot"`) is not the
  weight-1 zone, so the live crowd is the hallway's 6, and SC-3's `boot` path is tested as data. Making the entrance live is
  a WRLD packet, as `docs/ws4/00_decisions.md:275-278` insists — and when it happens, 12 crowd + 1 placed monitor + Roger is
  14 skinned instances against the 16 WebGL2 cap (06:386): inside it once, with no room for a second crowd. Worth a number
  before that zone goes live.
- **N-4 — the crowd is per zone, and boot holds one.** The system is built for the zone `bootActiveZones` weights at 1, and
  nothing re-seats it when the player moves between zones, because nothing can yet — `boot()` builds one zone's world and a
  zone transition is not a shipped path (SCI-001's N-3, the save-system gap, is the same hole from the other side). A
  `setZone` that rebuilds the system from the new block is the shape to reach for when transitions land; `active: false`
  (SC-5) is the seam that makes that non-destructive.
- **N-5 — variants.** If a later packet gives crowd members different bodies, `crowdCharacterEntities` takes one asset id
  today and would need it per-member; `CrowdMember.index` is the stable key to hang a variation draw off. Flagged because
  `char.generic_student`'s `variation` block is explicitly "a runtime draw" (CHAR-004) and nothing has drawn one.

## Implementation and verification record

Written after the code, against the spec above. Measurements first, then the four places the build moved away from the
design, then the findings the build added.

**Status**: implemented, gated, committed and pushed to `task/CRWD-001-crowd-spawner-route-follower`; **PR not opened** —
this box has no `gh` CLI and no `GITHUB_TOKEN`, so the compare link and the finished PR body are handed over by hand
(AGENTS §1), as row 3 (`SCI-001`) did.

### What shipped

| File | Lines | What it is |
| --- | --- | --- |
| `packages/game-core/src/crowd/tuning.ts` | 110 (new) | `CROWD_WALK_SPEED_MPS = 1.2` and `crowdArrivalTimesSeconds(…)`, SC-2/SC-3's schedule (D1) |
| `packages/game-core/src/crowd/crowd-system.ts` | 305 (new) | `createCrowdSystem`, the arrival pass, `moveToward` route follower, two-tick retirement/re-admission (D2) |
| `packages/game-core/src/crowd/crowd.test.ts` | 417 (new) | 17 tests over the shipped record's own numbers |
| `packages/game-core/src/index.ts` | +23 | **DEV-1** — 11 crowd names through the barrel |
| `apps/web/src/renderer-setup.ts` | +156 | `crowdBlockOf`, `crowdBlockForActiveZone`, `crowdAssetIdFor`, `crowdCharacterEntities` (D3) |
| `apps/web/src/boot.ts` | +117 | one construction, `simulationGate.gate(crowd)`, per-frame re-describe + removals, `crowd:` segment, `GameHandle.crowd` (D4) |
| `test/crowd-boot-render.test.ts` | 347 (new) | **DEV-2** — 4 integration tests: entities, stagger + panel, retirement/re-admission, no-crowd inertness |
| `apps/web/src/boot.test.ts` | +13/−2 | **DEV-3** — the 6 → 7 census pin, `handle.crowd` composed and registered |
| `test/boot-content.test.ts` | +9/−4 | **DEV-4** — the prop/player/character render-entity census widens to `crowd.` ids (see *Deviations*) |
| `e2e/character-assets.spec.ts` | +84/−15 | **DEV-5** — three browser cases that assumed the page binds only placed and player characters (see *Deviations*) |
| `e2e/visual-smoke.spec.ts` | +76/−13 | **DEV-5** — the two fallback cases whose per-record counts the crowd makes per-entity (see *Deviations*) |

`packages/shared/**`, `packages/content/**`, `assets/**` and `packages/render-three/**` are untouched, which is what the
stop conditions promised: no new shared type, no new content field, no bytes, no renderer change. The whole renderer side
is `createOrUpdateEntity` / `removeEntity`, the two calls that were already on the contract.

**DEV-4 — `test/boot-content.test.ts` (+9/−4).** The census there asserts every render entity is a prop, the player, or a
character Content places. A crowd student is a fourth kind of render entity and this row's own exit gate puts them on
screen, so the census widens by one `startsWith("crowd.")` clause. The claim the file protects — a crowd entity smuggles
no collider in — is untouched and still asserted by the body count below it.

**DEV-5 — `e2e/character-assets.spec.ts` (+84/−15), `e2e/visual-smoke.spec.ts` (+76/−13).** Neither file is on the row's
owned-paths list, and neither was red before this row. Five browser cases went red *because the build is correct*: each
one counted fallbacks per bound **record**, on a page that used to bind exactly the placed and player characters. This row
binds the crowd-tagged record once per live student, and `char.generic_student` ships no bundle (**F-2**), so a healthy
boot now reports `chars: 2 rigs · 2 instances · 2 fallbacks` where it reported none, and with the character tree
unreachable it reports four fallback entries across three asset ids rather than two across two. The shape of each
assertion changed; its strictness did not.

| Case | Was | Now |
| --- | --- | --- |
| `character-assets` — names its character visuals, at the pinned tier | panel text `not.toContain("fallback")` | the **distinct** fallback asset ids equal `crowdTaggedCharacterIds()` (read off the pack), polled, and every fallback's entity id matches `/^crowd\./` |
| `character-assets` — fetches its own characters, builds from served bytes | `expect(fallbacks).toEqual([])` | the same byte-length oracle over the bound records **plus** the crowd record's two urls, and the same crowd-only fallback rule |
| `character-assets` — unreachable tree names every bound character | one fallback per bound id; panel count `= boundCharacterIds().length` | distinct asset ids = bound ∪ crowd; each entry's own `reason`/`detail` still non-empty; the panel's count and its `+N more` checked against each other rather than against a pack-derived constant |
| `visual-smoke` — cannot fetch the models, loses those pixels | `assetIds == bound`, `reasons == bound.map(() => "load")` | distinct asset ids = bound ∪ crowd, at least one entry per named asset, every entry's `reason == "load"` and `detail` non-empty |
| `visual-smoke` — the fallback is named on screen | panel count derived from `boundCharacterIds().length` | the count read from the report and the panel segment fetched in **one** poll turn (`readNamedPair`), so a student admitted between two reads cannot masquerade as a miscounting panel |

Each file gains one reader, `crowdTaggedCharacterIds()`, mirroring `crowdAssetIdFor` in `renderer-setup.ts` by reading the
pack's `tags` from Node the way `boundCharacterIds()` already reads `playerCharacter`/`placement`; it is a mirror and not
an import because `e2e/**` stays outside the composition root's boundary. Two properties to hold the reviewer to: no
assertion was deleted, and none became a tautology — every one of these cases still goes red if a **placed or player**
character loses its bytes, which is the failure those files exist to catch. What changed hands is only the crowd's own box
fallback, which is named, counted and asserted rather than waved through.

### Gate results, on the final tree

| Gate | Command | Result |
| --- | --- | --- |
| Focused unit | `pnpm exec vitest run packages/game-core/src/crowd/crowd.test.ts` | **17 / 17 passed** |
| Focused unit (web) | `pnpm exec vitest run apps/web/src/boot.test.ts` | **81 / 81 passed** |
| Focused integration | `pnpm exec vitest run --config vitest.integration.config.ts test/crowd-boot-render.test.ts` | **4 / 4 passed** (91 ms) |
| Unit suite | `pnpm test` | **79 files / 1,749 tests passed** — +1 file / **+17** over row 3's 78 / 1,732, the whole delta `crowd.test.ts`'s 17 tests; `boot.test.ts` stays at 81, **DEV-3** changing one of its tests rather than adding one |
| Integration suite | `pnpm test:integration` | **19 files / 127 tests passed** — +1 file / **+4** over row 3's 18 / 123, all of it `test/crowd-boot-render.test.ts` |
| Typecheck | `pnpm typecheck` | exit **0**, no `error TS` lines |
| Lint | `pnpm lint` | exit **0**, no output |
| Content | `pnpm content:validate` | exit **0** — the inherited ledger (13 files / 455 records / 0 errors / 13 warnings); this packet reads the crowd block, it adds no record |
| Assets | `pnpm assets:validate` | exit **0** — 1 manifest / 2 assets, unchanged |
| Build | `pnpm build` | exit **0** (vite bundle green on the final `apps/web` + `packages` tree; re-run once the composition settled — the two `e2e/**` specs **DEV-5** changes are not in the bundle graph, and the typecheck above covers them) |
| e2e | `pnpm test:e2e` | **21 / 21 passed** (1.7 min, headless Chromium) on the final tree — after **DEV-5**. The five cases this row moved are inside that count; each was seen red against the shipped build before its assertion was reshaped, and none was deleted |
| Docker | `pnpm docker:build` | **not run** — no `docker` CLI on this machine, and `deploy/**` is untouched |
| Manual overlay check | walk the hallway with `?debug=1`, watch `crowd: n of 6` climb | **not run, not attached** — no display and no clip from this box; this is the row's one clause no agent can tick |

Three numbers worth reading twice. The unit count is **+17 for +1 file** — `crowd.test.ts` is the only new unit file,
`boot.test.ts` holds at 81 with **DEV-3** moving one existing pin, and nothing this row wrote replaces an older test; 17
wide tests carry a far larger assertion count, which is the point of naming behaviour rather than fields. The integration
count is **+4 for +1 file**, and the shipped-zone population it asserts is **not** six on frame one — the hallway's
`priority: "normal"` releases two students at t = 0 and the shell draws exactly those two, which is the exit gate's own
"boots with two walkers live at t = 0" clause rather than a shortfall. The e2e count is **21 / 21 for zero new cases**, and
that is the number a reviewer should be suspicious of: **DEV-5** rewrote the shape of five existing cases without adding a
single one, which is exactly what gate movement looks like when a build starts doing something its old expectations could
not express. The before/after table for those five is in *Deviations*.

### Not run, and what stands in for it

- **`pnpm docker:build`** — not run. There is no `docker` CLI on this box, `deploy/**` is untouched, and no clause of this
  row's exit gate names the image.
- **The manual overlay walk-through** — not run, and nothing attached. This box has no display, so nobody watched
  `crowd: n of 6` climb on a real screen, and an agent can attach neither a screenshot nor a clip (08:178 asks for files
  with visible changes; this is the row's one clause no agent can tick, and it is left unticked on purpose). What stands
  in for it, and what a human should still confirm by eye: **DEV-2**'s integration tests boot the real app and assert the
  panel's own string (`crowd: 2 of 6` on the boot frame, and the count against D-749's arrival schedule), and
  `e2e/visual-smoke.spec.ts` reads the live `crowd:` segment off the page under Playwright.
- **A headed e2e run** — the 21 / 21 above is the project's default headless Chromium; nothing was run with a visible
  browser.
- **The `crowd:` overlay under a real frame-rate ramp** (long session, many arrivals and retirements) — the integration and
  e2e evidence covers one arrival lap and one retirement; multi-lap drift over minutes is unmeasured. It is a watch item,
  not a gate clause.

### Hand-off

- Branch `task/CRWD-001-crowd-spawner-route-follower`, cut from `main` at `e9bbae3` (SCI-001's merge, PR #55), pushed to
  `origin`.
- Two commits, in this order: the code at `be8fc20`, then this record plus the `PACKETS.md` row — the shape row 3
  (`SCI-001`) used.
- **PR not opened.** This box has no `gh` CLI and no `GITHUB_TOKEN` (AGENTS §1), so the compare link and the finished body
  are handed over by hand:
  `https://github.com/dcaulton/redbulls-rampage-2/compare/main...task/CRWD-001-crowd-spawner-route-follower?expand=1`
- **Three findings need an owner's decision before 4B's next row reads them**: **F-1** (nothing authors a walking speed,
  so `1.2 m/s` lives in `crowd/tuning.ts` when its right home is the zone's crowd block — a schema plus validator change,
  Content + Architecture), **F-2** (`char.generic_student` has no committed bundle, so the hallway is box-shaped until
  either the bytes are deployed or Architecture blesses resolving a generic record to its rig's asset), and **F-3** (the
  exit gate's "six live by mid-window" only holds under the span reading of D-749's arrival schedule). None is fixed here;
  all three are flagged, not decided (08:388).









---

## Tracker-state correction — `CLEAN-001`

*Added 2026-12-27 by [`CLEAN-001`](CLEAN-001.md), the off-wave cleanup packet whose owned-paths list includes the finding records of the Wave 4 packets with stale tracker state. Nothing above this line is rewritten: the prose above is the record of what the box that wrote it could see.*

Its header and its verification record both still say **pr not opened**. That was true at authoring time — this machine has no `gh` CLI and no `GITHUB_TOKEN` (AGENTS §1), so the branch was pushed and the compare link plus the filled PR body were handed over for a human to open. The PR was then opened and merged outside this box, and nothing came back to update the claim. The fact, read off `git log --merges --first-parent origin/main`: **merged as PR #56 (`add6f6a`, 2026-12-24)**. [`PACKETS.md`](../../PACKETS.md) carries it in this packet's row, and `CLEAN-001` added the rule that keeps it from drifting again — *row status is written by the merge, not by the branch that wrote the row*.
