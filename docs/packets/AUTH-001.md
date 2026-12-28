# AUTH-001 — one hall monitor, on the loop and on the overlay

**Status**: **implemented, gated and committed** on `task/AUTH-001-hall-monitor-patrol-route` — every gate re-run on the final
tree (see *Gate results*): unit **81 files / 1,804 tests** · integration **20 files / 131 tests** · typecheck, lint, content,
assets and build all exit **0** · e2e in *Gate results*. The push and the PR are recorded in *Hand-off* — this box has no `gh`
CLI and no `GITHUB_TOKEN`, so AGENTS §1's compare link and finished body are handed over rather than a PR claimed.
**Human owner**: Dan
**Source**: `docs/ws4/01_sequence.md` §"order 6 — `AUTH-001`: one hall monitor, on the loop and on the overlay"
(lines 145–162)
**Depends on**: CRWD-001 — `packages/game-core/src/crowd/crowd-system.ts`, the route-follower shape this row copies, and its
**SC-8** (a system that authors nothing stays registered and inert), whose census effect on `systemCount()` this row inherits a
second time · CORE-002 — `packages/game-core/src/authorities/state-machine.ts` (the decision engine this row deliberately does
**not** instantiate) and `authorities/movement.ts` (`moveToward`, `distanceBetween`, `isFiniteVector` — the waypoint maths this
row reuses rather than re-writes) · PLY-005 — `placedCharacterEntities` (`apps/web/src/renderer-setup.ts`), which already drew
`char.generic_hall_monitor` as a static body at its record's `placement` · PLY-004 — `wrapRadians` and the `atan2(x, z)` facing
convention, so the authority's yaw is comparable with Roger's and the crowd's · CONTENT —
`packages/content/json/characters/generic_authorities.json`, the record the monitor wears.
**Blocks**: AUTH-002 / AUTH-003 (identification, the grab, escalation) — `GameHandle.patrol` is the seam they replace, and
`snapshot().position` is already the shape `state-machine.ts`'s `startPosition` takes. Sub-wave 4B's exit ("one hall monitor
patrolling") reads this row.
**Satisfies**: **ALIVE-3**; **D-747** (the route is content, the machine is not told how to walk it) and **D-748** (the
authority is kinematic and render-only in this wave); re-asserts D-304 / D-305 / D-307.
**Written**: **at completion, not at pickup** — a break in the convention `PACKETS.md:283` records for PRNK-002 and which this
header states rather than hides. The spec half below (Objective, Owned paths, decisions, Stop conditions) was fixed before the
code was cut and is quoted from `01_sequence.md:145-162` and the comments committed with it; the *Verification record* is
measured after the fact.

**Branch**: `task/AUTH-001-hall-monitor-patrol-route`, cut from `origin/main` at `e751e70` (row 5's merge, PR #57).

**Owned paths** (`01_sequence.md:150-156`): `packages/game-core/src/authorities/route.ts` (the route follower) ·
`packages/game-core/src/index.ts` · `packages/content/schemas/zone.schema.json` and
`packages/content/json/zones/hallway_north_1.json` (the `patrol` block, D-747 — a content-schema change with
`pnpm content:validate` as its gate) · `apps/web/src/boot.ts` · `apps/web/src/renderer-setup.ts` (one authority entity) · "one
overlay segment" (the `authorities:` slot) · `packages/game-core/src/authorities/route.test.ts` (new).
Six additions the row's list omits and the row's own exit gates require, declared here rather than folded in later:
**DEV-1** `apps/web/src/boot.test.ts` — the loop census pin moves `systemCount()` **7 → 8**, and the inert-patrol boot report is
asserted here · **DEV-2** `test/patrol-boot-render.test.ts` — the row's `test:integration` clause ("the `authorities:` segment
names the entity and state") has to live in a `test/` file, and `test/**` is not on the list · **DEV-3**
`test/crowd-boot-render.test.ts` — CRWD-001's integration file pins the same loop census · **DEV-4**
`test/character-binding-boot.test.ts` — PLY-005's "every placed record stands on the point its own record states" loop is about
the same entity this row moves every frame, and says so now · **DEV-5** `tools/content-validate/src/pack.test.ts` — the pack
census (`recordCount` **455 → 458**: the `patrol` object and its two waypoints) and the "no non-character record references a
`char.generic_*`" ban, which this row is the first packet entitled to cross · **DEV-6** `apps/web/src/renderer-setup.test.ts` —
the unit half of the four new shell readers, plus one helper's parameter re-typed to `ActiveZone["zoneId"]` so the new cases
compile.

**Stop conditions** (D-748's scope and `01_sequence.md:275`, "AUTH-001 patrols but cannot catch", read as bans): instantiating
`createAuthorityStateMachine`, or any escalation past `patrol` — no `suspicious`, no `chase`, no `catch`, no BUSTED · a physics
body, collider, blocking volume or push for the authority · the monitor reacting to Roger, to the player or to the crowd · a new
`packages/shared/**` type, event or `RenderFrame` field — including an `AuthorityState` member (**F-3**) · a second rendered
entity for the same authority ("exactly one authority entity", D-748) · a route, waypoint, speed or wait spelled in
`apps/web/src/boot.ts` or `packages/game-core/**` (D-747) · locomotion *animation* (ANIM-001's row owns joints; this row
produces positions and yaw) · patrol state in the save file, the HUD, or the `?debug=1` panel beyond the one `authorities:`
segment and boot's one `patrol:` report line · a second zone's `patrol` block.

---

## Objective

`char.generic_hall_monitor` stops being a body standing on its record's `placement` and becomes the same body walking the route
its zone record names. A fixed-loop route follower in `@rbr2/game-core` walks the authored polyline, turns around at its ends,
and waits for the authored seconds; `apps/web` draws it as **one** entity keyed by the authority record's own `char.*` id, and
the `?debug=1` overlay's `authorities:` slot — printed `authorities: none` since the formatter was written — prints the entity
and what it is doing.

## Background

Five facts, all read off `main` at `e751e70` before the design was fixed.

1. **The record exists and stands still.** `packages/content/json/characters/generic_authorities.json` carries
   `char.generic_hall_monitor` with `placement: { zoneId: zone.hallway_north_1, position: { 1.25, 0, 22.5 }, … }`, and
   `placedCharacterEntities` draws it there every boot. PLY-005's integration file asserts that position, so the monitor is the
   one character in the shipped pack this row is about to move.
2. **Nothing in the hallway says "patrol".** `packages/content/json/zones/hallway_north_1.json` authored `crowd` (CRWD-001) and
   nothing else; `zone.schema.json` is `additionalProperties: false`, so a `patrol` block is a content-schema change — which is
   exactly why D-747 books `pnpm content:validate` as its gate.
3. **The decision engine is built and unwired.** `packages/game-core/src/authorities/state-machine.ts` (CORE-002) is unit- and
   integration-tested and instantiated by nothing. Its chain — `suspicious` → `chase` → `catch` → BUSTED → `return` — is named
   out of this wave by `01_sequence.md:275`. The row's words "route follower wired into boot" therefore mean the *walking* half,
   not that machine.
4. **The contract has no word for standing still.** `@rbr2/shared`'s `AuthorityState` is
   `"patrol" | "suspicious" | "chase" | "return"`, and `packages/shared/**` is Architecture-owned (D-813). There is no `idle` to
   report, and inventing one is not this row's to do (**F-3**).
5. **The sibling already solved the wiring shape.** CRWD-001's SC-8 keeps a system registered when the pack authored nothing —
   inert, not absent — so `systemCount()` does not depend on pack contents and a zone transition is `setActive`, not a rebuild.
   `boot.ts`'s crowd block is copied structurally, and `movement.ts`'s `moveToward` / `distanceBetween` are the same reach test
   `return` will use.

## Decisions, taken before the code

**SC-1 — the system is `createPatrolRouteSystem(options)`, a `FixedLoopSystem`, and it owns all patrol state.**
`@rbr2/game-core` does not read content records (PRNK-002 DEV-1's boundary, CRWD-001 SC-1's precedent), so `options` is plain
values — `{ entityId, waypoints, speedMps, waitSeconds?, active? }` — and the shell's `patrolBlockOf` /
`patrolBlockForActiveZone` (`apps/web/src/renderer-setup.ts`) are the only code in the repo that reads a zone's `patrol` block.
There is no `PATROL_ROUTE` constant anywhere: the hallway's waypoints, its `speedMps: 1.2` and its `waitSeconds: 4` exist once,
in the record. That is what D-747 exists to prevent.

**SC-2 — the wait is an `activity`, not an `AuthorityState`.** The exit gate asks the machine to "report `patrol` while it moves
and `idle` while it waits". `state` stays `"patrol"` — the only member of the Architecture-owned union that is true of a monitor
walking its route (**F-3**) — and a second axis, `activity: "walking" | "idle"`, carries the movement phase the gate is actually
timing. `state-machine.ts:9-16` set that precedent for a behaviour the union cannot name. The overlay therefore prints
`authorities: char.generic_hall_monitor walking` / `… idle`; **F-5** flags the row's `patrol`-for-`walking` wording rather than
silently renaming it.

**SC-3 — one authority, one entity, keyed by the record's id.** The per-frame write reuses the id `placedCharacterEntities`
already mounted: no `patrol.*` namespace, no second body (D-748's "exactly one authority entity"). `patrolAuthorityFor` is what
makes that id safe — a block naming a record the pack does not carry, or naming the player's own record, patrols nobody rather
than drawing an asset nothing declares (D-731, PLY-005's one-subject-one-entity rule).

**SC-4 — always registered, inert when unauthored (CRWD-001 SC-8).** A zone with no `patrol` block, a block naming nobody, and a
block whose route cannot be walked all produce the same thing: a registered system with `live: false`, `speedMps: 0` and no
entity. One wiring path, and `systemCount()` stays **8** whatever the pack authors (DEV-1, DEV-3).

**SC-5 — the schema requires the three things that make a route walkable.** `patrol` requires `authorityCharacterId` (the
`char.*` grammar of `char.schema.json`'s `characterId`), `waypoints` (`minItems: 2`, `vector3` refs) and `speedMps`
(`exclusiveMinimum: 0`); `waitSeconds` (`minimum: 0`) is optional. A patrol with no authored speed patrols nobody, so unlike
`crowd`'s speed there is no shell default to fall back on. The validator's existing cross-reference pass resolves the id value
against the character records, so no new field registry was needed: the id resolves or `content:validate` reports it.

**SC-6 — malformed content is inert, never fatal, never `NaN` (D-724's split).** `content:validate` refuses a bad block; the
shell refuses to walk anybody and says so once, on the boot report: `patrol: none authored for <zone> — no authority patrols`,
or, when the block names a record the pack does not carry, `patrol: <zone> names <id>, which the pack does not carry as a
non-player character record — no authority patrols`. That second line names a pack fault the validator cannot see — a waypoint
list is not an id reference — so the shell, which does look the record up, is the only place that can.

## Deliverables

- **`packages/game-core/src/authorities/route.ts`** (new, 292 lines) — `createPatrolRouteSystem(options)`: the shuttle walker.
  `update(dt)` advances along the current leg by `speedMps * dt`, folds a turn-around at an end into the `waitSeconds` hold and
  the reversed leg in the same tick, faces the direction of travel with `atan2(x, z)` (PLY-004) wrapped to ±π, and refuses
  everything that is not walkable at construction: fewer than two waypoints, a non-finite value, a zero-length leg, a
  non-positive speed, an id that is not a single `char.*`/`ply.*` id. Its export block names `state` `"patrol"` verbatim and
  says why the `activity` axis exists (SC-2). A route with no wait turns on arrival and is still a cycle;
  `restore(snapshot)` is the save seam, and a mid-leg restore resumes from the restored position, not from the route head.
- **`packages/game-core/src/index.ts`** (+16) — the system plus `PatrolActivity` / `PatrolDirection` / `PatrolRouteSnapshot` /
  `PatrolRouteSystem` / `PatrolRouteSystemOptions`, in a commented block that says `state-machine.ts` stays a later wave's
  wiring and `GameHandle.patrol` is the seam it will replace.
- **`packages/content/schemas/zone.schema.json`** (+29) — the `patrol` block (SC-5).
- **`packages/content/json/zones/hallway_north_1.json`** — the authored route: `authorityCharacterId:
  char.generic_hall_monitor`, waypoints `(1.25, 0, 14)` → `(1.25, 0, 52)`, `speedMps: 1.2`, `waitSeconds: 4` — 38 m a leg at
  1.2 m/s, just over 31 s a leg, down the corridor the record's own `placement` (z 22.5) already sat in.
- **`apps/web/src/renderer-setup.ts`** (+139) — `patrolBlockOf` (the repo's only reader of a zone's `patrol` block; numbers out,
  record references never), `patrolBlockForActiveZone`, `patrolAuthorityFor` (SC-3's guard), `patrolCharacterRenderEntity` (the
  one entity, under the record's id, in the `characters` kind, with the pack's own `modelSrc`).
- **`apps/web/src/boot.ts`** (+118) — the `patrol` source resolution, `patrolCharacterRenderEntity` pushed into the mount list,
  the always-registered `patrol` system (SC-4), `GameHandle.patrol` (`live() / snapshot() / setActive() / restore()` — the crowd
  handle's shape), the per-frame `renderer.character.setTransform` write, and boot's `patrol: …` report line (SC-6).
- **The one overlay segment** — `authorities: char.generic_hall_monitor walking` / `… idle`, taken from the system's own snapshot
  every frame; a boot zone that authored nothing keeps CONTENT's `authorities: none`.
- **Tests**: `packages/game-core/src/authorities/route.test.ts` (new, 18 tests) · `test/patrol-boot-render.test.ts` (new, 4 tests)
  · DEV-1 / DEV-3 / DEV-4 / DEV-5 / DEV-6 as declared above.

## Acceptance tests

The row's exit gates (`01_sequence.md:157-161`) and the shared criteria, each with where it runs.

1. **`pnpm test` / `pnpm test:integration` green** — *Gate results* — plus `pnpm content:validate`, which is D-747's own gate for
   the schema change; `tools/content-validate/src/pack.test.ts` is where the pack's shape is pinned (DEV-5).
2. **It follows the authored waypoints in order at the authored speed** — `route.test.ts` measures a leg against `speedMps`
   directly, and `test/patrol-boot-render.test.ts` drives the **shipped** route: after four frames of a known time delta the
   monitor is `4 × 0.016 × 1.2` m down the hallway from waypoint `(1.25, 0, 14)`, facing `+z`, and is the only entity in the
   `characters` kind that moved.
3. **It reports `patrol` while it moves and `idle` while it waits** — `route.test.ts` asserts `state` never leaves `"patrol"`
   across a whole cycle; the integration file asserts the handle's `activity` flips to `"idle"` after the authored
   `waitSeconds` and back to `"walking"` on the leg home; and `authorities: char.patroller walking` is matched out of the real
   `formatDebugOverlay` string, not out of a field.
4. **There is exactly one authority entity** — the integration file asserts the patrol entity is one entry in
   `renderer.character`'s kinds, that its id is the record's own `char.*` id, that the id is mounted once
   (`placedCharacterEntities` no longer draws it statically), and that no `patrol.*`/`authority.*` namespace was invented.
5. **`?debug=1` prints the authority and its state** — asserted as text in `boot.test.ts` (the inert line) and both integration
   files; the *manual* clause is in *Not run*.
6. **Shared criteria**: determinism — `route.test.ts` boots twice and byte-compares a 40-frame transcript, and `restore()` is
   asserted to resume mid-leg rather than from the route head · no `NaN` — every position read in the integration tests passes a
   `Number.isFinite` filter, and a malformed block yields an inert system, never a `NaN` body (SC-6) · perf — one transform write
   per authority per frame (one authority in the pack), no physics body (D-748).

## Findings

**F-1 — the shipped route cannot be observed turning around in a test.** 38 m at 1.2 m/s is 31.7 s a leg — about 2,000
fixed-loop steps to the first end, and the authored wait is 4 s more. `route.test.ts` therefore tests the hold-and-turn on routes
it builds, and `test/patrol-boot-render.test.ts` drives the **shipped authority record** across a fabricated 1.2 m stage leg
(`zone.patrol_stage`) for the walk → wait → walk-back clause, while the shipped 38 m route is asserted for position, facing and
speed only. The gate is met by a route with the same fields, not the shipped numbers; watching the actual corridor end to end is
seconds of wall clock and belongs to the manual `?debug=1` pass, not to the suite.

**F-2 — `char.generic_hall_monitor` ships no `.glb`.** Its `modelSrc` (`characters/generic/hall_monitor.glb`) is not in the
two-entry `assets/manifest.json` — the same gap CRWD-001's F-2 recorded for the crowd — so the authority renders as
`ThreeRenderer`'s debug fallback box. Machine evidence is the entity's id, kind and transform. **A visible confirmation of the
monitor walking the corridor still belongs to a human.**

**F-3 — `@rbr2/shared` has no `idle` authority state (D-813), and `return` has no machine either.** SC-2's `activity` axis is
this row's workaround. The ask to Architecture is the one `state-machine.ts`'s Notes 1 already opened: `AuthorityState` is a
decision union that the simulation half of the project also has to describe. Widening it — or giving systems a second reported
axis in the contract — would let `snapshot().state` carry the phase and this row's `activity` fold away.

**F-4 — PLY-005's placement assertion and this row describe the same entity from opposite sides.**
`test/character-binding-boot.test.ts` asserted that every placed record stands on the point its own record states; an authority
that patrols has a placement it walks away from. The loop now asks the zone records who patrols and checks that entity on the
route head instead (DEV-4) — the content decides which expectation applies, no new expectation was invented, and every other
placed record (Roger included) is still asserted statically.

**F-5 — the row's word for the moving state is `patrol`; the panel prints `walking`.** Taking the row literally would have put a
moving/standing distinction into `AuthorityState`, which is Architecture's to widen (F-3). Flagged, not decided (08:388): if
`patrol` is the word wanted on the panel, it is one line in `boot.ts`'s `authorities:` segment once the contract carries the
member — and until then `walking` is the honest word for what the snapshot knows.

**F-6 — the pack census counts authored objects, so a `patrol` block is three records (DEV-5).** `recordCount` moves **455 →
458**: the block and its two waypoints. The pin's comment says a future `patrol` block moves it again. The same edit turned
pack.test.ts's blanket "no non-character record may reference a `char.generic_*` id" ban into a per-path allowlist with exactly
one entry — `zones/hallway_north_1.json`, through `zones[].patrol.authorityCharacterId` — because a ban with no exception channel
is how a row like this one ends up with a second character record invented to dodge it.

**F-7 — the boot zone in `boot.test.ts` authors no `patrol` block, and that is the inert path's evidence (DEV-1).** The boot
report line `patrol: none authored for <zone> — no authority patrols` and `handle.patrol.live() === false` are asserted on the
real boot path, and `systemCount()` is pinned at 8 there and in CRWD-001's integration file (DEV-3), so the inert registration is
proven on shipped wiring and the walking path on shipped content.

## Notes / open questions

- **`PACKETS.md` rows 4 and 5 are stale** — both cells still say "PR not opened" while `git log` on `main` shows row 5 merged as
  PR #57 and row 4 as PR #56. Left untouched here (AGENTS §1: no "while I was here" edits); reported for the tracker's owner.
- **AUTH-002's seam is already the right shape.** `GameHandle.patrol` exposes `snapshot()` with `position`, `headingRadians`,
  `activity` and `speedMps`; `state-machine.ts` takes a `startPosition` and `movement.ts`'s `distanceBetween` is the reach test
  `return` will use. Nothing here needs to move for that row to start.
- **`patrol.setActive` is wired and uncalled.** Boot hands `bootZones` to `renderer.setActiveZones` and never re-runs the split,
  so nothing calls a per-zone enable today — zone transitions are later waves' (CRWD-001's F-2 is the same gap for the renderer).
  SC-4 exists so the day they arrive, it is one call, not a rebuild.
- **This packet was written after its code**, which its header records (the PRNK-002 precedent).
- **The `?debug=1` manual clause has no evidence** — no display on this box, and screenshots cannot be attached by an agent
  (AGENTS §2). What the human should see: the monitor moving down the north hallway, the panel's `authorities:` line reading
  `char.generic_hall_monitor walking`, and that line changing to `idle` at each end.

---

## Implementation and verification record

*Written after the code. Every number below was read off a log this box produced; nothing here is inferred from a test name.*

### What shipped

`packages/game-core/src/authorities/route.ts` is the walker, `apps/web/src/boot.ts` registers it always and hands it what
`renderer-setup.ts` read out of `zone.hallway_north_1.json`, and the monitor's one entity — the same `char.generic_hall_monitor`
PLY-005 mounted — is written every frame and named on the `authorities:` segment. Content's `patrol` block is the route's only
home (D-747); nothing in game-core or `apps/web` knows the hallway's coordinates.

### Gate results

| Gate | Command | Observed |
| --- | --- | --- |
| Unit suite | `pnpm test` | **81 files / 1,804 tests passed** (from row 5's 80 / 1,764: the new file is `route.test.ts`, 18 of its own, the rest of the +40 being the cases added to `boot.test.ts` and `renderer-setup.test.ts`) — exit 0 |
| Integration suite | `pnpm test:integration` | **20 files / 131 tests passed** (from 19 / 127: +`test/patrol-boot-render.test.ts`, 4 tests) — exit 0 |
| Focused integration | `pnpm exec vitest run --config vitest.integration.config.ts test/patrol-boot-render.test.ts test/crowd-boot-render.test.ts test/character-binding-boot.test.ts` | **3 files / 15 tests passed** (patrol 4 · crowd 4 · character-binding 7) — exit 0 |
| Pack pins | `pnpm exec vitest run --config vitest.config.ts tools/content-validate/src/pack.test.ts` | **68 tests passed** — exit 0; `recordCount` 458, one `char.generic_*` referrer allowed by path |
| Content | `pnpm content:validate` | **13 files / 458 records / 0 errors / 13 warnings** — exit 0; warning count unchanged, so `authorityCharacterId` resolves rather than dangling |
| Assets | `pnpm assets:validate` | **1 manifest / 2 entries / 0 errors / 0 warnings** — exit 0 (untouched by this row, re-run on the final tree) |
| Typecheck | `pnpm typecheck` | exit 0 |
| Lint | `pnpm lint` | exit 0 |
| Build | `pnpm build` | exit 0 |
| e2e | `pnpm test:e2e` | **21 passed (1.8 m)** — exit 0, re-run detached on the committed tree, including `character-assets.spec.ts:181` ("every committed character file answers at the app's own base url, byte for byte"), which lists `char.generic_hall_monitor` — the boot that now moves the monitor every frame does not disturb what it serves |
| `?debug=1`, by hand | — | **not run** — no display on this box, and an agent cannot attach a screenshot (AGENTS §2). *Not run*, not "pass". |

Three intermediate runs are in the history of this branch and are worth recording because they are where the design got corrected
rather than confirmed: the pack census failed when the `patrol` block landed (458 vs 455, and the generic-referrer ban named
`zones/hallway_north_1.json`) — DEV-5 and **F-6**; `test/character-binding-boot.test.ts` failed on the monitor's `z` — **F-4**,
and the fix was to teach the loop about patrol authorities, not to move the expectation; and the first pass at
`test/patrol-boot-render.test.ts` asserted the wait on a route whose `waitSeconds` the test itself had to guard before doing
arithmetic on it, which is the F-1 measurement problem showing up as a type error.

### Not run / still open

- The manual `?debug=1` observation (row's exit gate 5, second half) — *not run*, and the human's to do (**F-2**'s visible
  confirmation too, since the monitor has no `.glb`).
- No catch, no bust, no identification: `AUTH-001` patrols and reports. That is AUTH-002's row, and the Stop conditions above are
  what kept this one out of it.

### Hand-off

Branch `task/AUTH-001-hall-monitor-patrol-route`, cut from `main` at `e751e70` and pushed to `origin`. The code is three
commits — `8ab804f` (`packages/game-core`), `9d160e3` (`packages/content` and the pack pins), `eb71996` (`apps/web` and
`test/`) — and this file with the tracker row is the fourth (`c734cc2`), with a fifth correcting the gate table to the
numbers the final tree produced. All five are on `origin`. **No PR was opened from this box**: there is no `gh` CLI
and no `GITHUB_TOKEN` in its environment (AGENTS §1's named gap), so the compare link and the finished body are handed over here
rather than a PR being claimed.

Compare: <https://github.com/dcaulton/repos/redbulls-rampage-2/compare/main...task/AUTH-001-hall-monitor-patrol-route?expand=1>
Title: `AUTH-001: one hall monitor, on the loop and on the overlay`. The body is the template, filled — in the reply that
accompanies this commit.






---

## Tracker-state correction — `CLEAN-001`

*Added 2026-12-27 by [`CLEAN-001`](CLEAN-001.md), the off-wave cleanup packet whose owned-paths list includes the finding records of the Wave 4 packets with stale tracker state. Nothing above this line is rewritten: the prose above is the record of what the box that wrote it could see.*

Its findings list a row-pair still claiming "pr not opened". That was true at authoring time — this machine has no `gh` CLI and no `GITHUB_TOKEN` (AGENTS §1), so the branch was pushed and the compare link plus the filled PR body were handed over for a human to open. The PR was then opened and merged outside this box, and nothing came back to update the claim. The fact, read off `git log --merges --first-parent origin/main`: **merged as PR #58 (`165d990`, 2026-12-25)**. [`PACKETS.md`](../../PACKETS.md) carries it in this packet's row, and `CLEAN-001` added the rule that keeps it from drifting again — *row status is written by the merge, not by the branch that wrote the row*.
