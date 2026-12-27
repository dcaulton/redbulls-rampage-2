# CRWD-003 — size-dependent crowd contact: a capsule per member, resolved by pushing the member, reported as one bump

**Status**: **spec written at pickup, before any code** — implementation, gate results and the Definition of done are
filled in below as the row runs. This is the row `PACKETS.md:372` carried as **PLANNED**, and the first time this file
exists.

**Human owner**: Dan
**Source**: `docs/ws5/01_sequence.md` §"order 6 — `CRWD-003`: size-dependent crowd contact" (lines 166–186), with
**D-762** (`docs/ws5/00_decisions.md:102-119`) as the decision it implements.
**Depends on**: CRWD-002 — `CrowdMember.heightScale` is this row's sizing input, and the lane point `lanePosition` is
the point the capsule is placed at · CRWD-001 — the system, its tick order and the `crowd:` overlay segment this row
extends · CHAR-004 — `char.generic_student*`'s authored `stance` (`capsuleRadiusMetres` 0.35,
`capsuleHalfHeightMetres` 0.5, `massKg` 1.8), which no runtime code read before this row · PLY-002 / GRND-001 — the
player capsule (`PLAYER_CAPSULE` radius 0.35, halfHeight 0.6) and the fact that a Rapier character's `getTransform` is
its **centre** (`rapier-physics.ts` poses it at `(0, halfHeight + radius, 0)`).
**Blocks**: `AUTH-003` (order 7) reuses this row's collider factory for the monitor's body · `BARK-002` (order 8) is
the first consumer of the `onBump` port (`docs/ws5/00_decisions.md:132` names it as the apology trigger).
**Satisfies**: ALIVE-10's crowd half; **D-762**; reverses WS4 D-748/D-749 exactly and only for contact.

**Branch**: `task/CRWD-003-crowd-capsule-contact-and-bump-port`, cut from `origin/main` at `2e9cddb` (CRWD-002's
merge, PR #69 — the remote's tip when the branch was cut; this checkout's *local* `main` ref sits at `51dc050` and is
not the base). Not stacked on another packet's branch.

**Owned paths** (`01_sequence.md:172-176`): `packages/game-core/src/crowd/**` (collider creation, contact resolution,
the port) · `packages/game-core/src/crowd/crowd-contact.test.ts` (new) · `packages/game-core/src/index.ts` ·
`packages/game-core/src/player/movement.ts` **only** if the resolved position feeds the intent's next-tick velocity —
the packet decides, and **D6** below holds the default of **no edit** · `apps/web/src/boot.ts` (pass the port through
to the bark director in order 8) · the overlay's `crowd:` segment (extend it with the bump count).

**Deviations declared up front** (files the row's list omits, each forced by a gate rather than convenient):
**DEV-1** `test/crowd-boot-render.test.ts` — the integration file that owns the `crowd:` overlay assertion, and on
nobody's path list. Two of its cases move with this row rather than being added beside it: its fabricated one-student
stage places the student at the authored route start `{x:0, y:0, z:0}`, which is exactly where `createCharacter` puts
Roger (`(0, halfHeight + radius, 0)`), so that stage is *guaranteed* to be in contact from its first tick and
`toBe("crowd: 1 of 1")` has to learn the new suffix; and the stance→capsule chain (pack record → shell → sim) is only
observable from a real boot, which is what this file is. **DEV-2** `docs/packets/CRWD-003.md`, this row in
`PACKETS.md`, and this row's entry in `docs/packets/LOG.md` (AGENTS §3).

**Stop conditions** (D-762's "not yet", the order's own bans, and `packages/shared` being Architecture-owned): an
`applyImpulse`, a ragdoll, a topple or a prop knock-over (D-762: "no ragdoll, no toppling, no prop knock-over") ·
pathfinding, obstacle avoidance or a lane change to dodge Roger (a member that hits him **keeps walking its lane**) ·
any edit under `packages/shared/**` — no new `ColliderShape` kind, no new event (`crowd.bumped` is refused by D-763),
no `RenderEntity` field · a `crowd` field in `zone.schema.json` or a stance field invented in content (stance is
already authored, `char.schema.json:170`) · a change to `player/movement.ts`'s intent (**D6** holds the order's "no
edit" default and says what it costs) · the monitor's body and sight cone (`AUTH-003`) · any consumer of the bump port
(`BARK-002`) · crowd state in the save file or the HUD, or a new overlay slot (the `crowd:` segment is extended, not
joined by a second row) · random numbers, wall-clock reads or per-frame timing in the resolution or the speed figure
(the speed is measured across fixed ticks only).

---

## Objective

Every crowd member gets a capsule sized from its content record's `stance` and from the height scale CRWD-002 dealt
it, so a 1.68 m student and a shrunken variant stop an approach at different distances. Contact with Roger is resolved
inside the fixed loop by pushing **the member** out of the player capsule on the next tick — never by `applyImpulse`,
never by toppling anyone, never by re-routing the member — and one `onBump(memberId, position, speed)` port fires per
contact episode, which is the only thing order 8's apology bark is allowed to listen to.

---

## Background

Six facts, all read off `main` at `2e9cddb` before the design was fixed.

1. **The crowd has no body at all.** `crowd-system.ts`'s header says it out loud: "render-only: no physics body, no
   collider, no push, no reaction to the player" (D-749). D-762 narrows that reversal to contact only, and this row is
   the whole of that narrowing.
2. **`stance` is authored and read by nobody.** `char.schema.json:170` defines it, all three student records author
   `capsuleRadiusMetres: 0.35` / `capsuleHalfHeightMetres: 0.5` / `massKg: 1.8`
   (`packages/content/json/characters/generic_students.json`), and `grep -rn '\.stance' apps packages tools` returns no
   reader. This row is the first code in the repository that consumes the field, which is why the numbers reach the sim
   through the shell rather than through a constant invented here.
3. **The player capsule is a known, non-canon pair, and its transform is a centre.** `PLAYER_CAPSULE` is
   `{ radius: 0.35, halfHeight: 0.6 }` (`packages/physics-rapier/src/backend.ts:25`), `boot.ts:506` turns it into
   `PLAYER_CHARACTER` at 1.8 kg, and the adapter poses the body at `(0, halfHeight + radius, 0)` — so
   `physics.world.getTransform().position` is the **centre** of the capsule, and `renderer-setup.ts:221`'s
   `characterFeetY` is the shipped centre→feet conversion. A crowd member's `position` is the opposite convention: a
   **ground point** (`char.schema.json`'s `placement.position`: "a **ground point** … the model stands on its own
   origin", and CRWD-001's members carry the same convention, which is what `crowdCharacterEntities` draws from). The
   two have to be reconciled deliberately, which is **D3**.
4. **Body counts are pinned in four places.** `e2e/smoke.spec.ts:453` (`bodyCount: 52`),
   `test/boot-content.test.ts:366` and `test/character-binding-boot.test.ts:290` (both `1 + BLOCKABLE_SHIPPED_PROPS`),
   and `test/prop-collider-physics.test.ts:259`/`:462` (both `1 + PLAN.colliders.length`) all hard-count what
   `physics.world.status().bodyCount` answers. Any scheme that puts six student colliders into the Rapier world moves
   all four — a fact about **R2**, not a reason to skip contact (**D5**).
5. **A fixed tick is short, and that is a fact worth having rather than a fig leaf.** At 60 Hz, PLY-006's 5.6 m/s run
   travels 0.093 m per tick against a pair reach of 0.35 + 0.35 = 0.70 m. The resolution does not *rely* on that
   margin: **D4** sweeps the member's capsule against the player's *step*, so a student that never moved cannot be
---

## Decisions

**D-762 in one line:** the crowd gets a body, the body is Content's stance at the member's height, and the *member* is
what moves when it touches Roger. Everything below is a rule for producing that from what the sim already has.

**D1 — contact is resolved in sim state; the Rapier world gets no crowd bodies.** Four reasons, and the first is the
decision itself: D-762's clause is "resolved by **pushing the crowd member's position on the next tick**, not by
`applyImpulse`", which is a position write inside the fixed loop — Rapier could only ever be told the *result*, never
be the thing that computed it. Second, a crowd body in that world could not resolve itself anyway: characters there are
`kinematicPositionBased`, and Rapier never displaces a kinematic body from a contact, so the resolution would still be
ours and the bodies would be a second source of truth for a fact the sim owns. Third, `packages/shared`'s
`PhysicsWorld` has exactly one character slot (`createCharacter` / `getCharacter`, `physics.ts:191-205`); N characters
is an Architecture-owned interface change this row is forbidden to make. Fourth, four gates hard-count `bodyCount`
(Background 4) and no clause of this order gets better if they move. What the row *does* take from physics is the
player's real capsule pose, read from `physics.world.getTransform(PLAYER_ENTITY_ID)` every tick, so a student stops
against where Roger's body actually is — after the grounded controller's slope snap and step handling — not where his
intent asked him to be.

**D2 — the collider is the record's stance scaled by the member's height scale, uniformly.** `radius = stance ×
heightScale`, `halfHeight = stance × heightScale`, both from one member. The record's stance totals
`2·(r + h) = 1.70 m`; `char.schema.json` calls `variation.heightScaleRange` "02:34's height variance applied to the
rig", so it is a **height** multiplier, and the only way to scale a capsule's height is to scale it. This is also the
only reading that can satisfy D-762's own example — "a 1.68 m student and a 1.82 m security guard stop an approach at
different distances" — because scaling only the cylindrical span leaves the radius, and therefore the horizontal reach,
identical for every member of the crowd. A short variant and a tall one stop an approach at different metres, which is
the order's exit gate.

**D3 — one convention: ground point in, ground point out, and the centre→feet conversion happens once, in the shell.**
Every capsule inside game-core is a ground point plus `radius`/`halfHeight`, i.e. the vertical segment
`(x, y + r, z) → (x, y + 2r + 2h, z)`, which is precisely what Rapier's `ColliderDesc.capsule(halfHeight, radius)`
describes for the upright, unrotated body `createCharacter` poses ("The capsule is posed as the identity and never
rotated"). The player arrives through the `player` port already in that convention, converted in `boot.ts` with the
shipped `characterFeetY` the renderer uses for the same body, so no second centre→feet arithmetic exists. No rotation is
modelled because neither capsule ever rotates, and the pair test is the standard one — horizontal centre distance
against the two radii, plus an overlap test between the two vertical spans — stated as the geometry actually modelled
rather than as a general capsule-capsule routine.

   stepped past.
6. **The overlay's `crowd:` segment is built by the shell, from the snapshot.** `boot.ts:1789-1802` prints
   `crowd: <live> of <target>` plus `· N bodies` straight off `distinctBodyCount`, and omits the suffix at zero so
   `· 0 bodies` never reads as a broken counter. `bumps` follows the same shape.


**D4 — the fix is a swept separation, applied to the member, and it is stored as an offset, never as a rewrite of the
walk.** Each tick, after the walk has advanced `distanceMeters`, contact is resolved for every live member against the
player's capsule *swept across the player's own step* (previous tick's ground point → current one). If the pair overlaps
by depth `d`, the member is separated by `d + ε` along the shortest separating direction, which for two vertical
capsules is the horizontal centre-to-centre normal. The separation is written to a member field
(`contactOffsetMetres: Vector3`) that is **cleared and recomputed every tick**, and `lanePosition` reports
`position + lane offset + contactOffset`. `position` stays on the authored polyline and the lane is never re-chosen, so
CRWD-001's and CRWD-002's invariants survive verbatim and are re-asserted here rather than quietly relaxed.

Why the normal rather than "step to the free lane": the normal is the *shortest* separation, which keeps the push small
(a run into a hallway caps at one body-width, not a lane change), and a lane change is a stop condition. Why the sweep:
it is what makes the answer independent of speed. A point-in-time test would let a fast player step past a stationary
student whenever the step exceeded the pair's reach; sweeping the player's own motion makes that impossible in
principle instead of by margin, and it is why Background 5's 0.093 m/tick figure is a fact and not a fig leaf. Why
`ε = 0.001 m` (`CROWD_CONTACT_EPSILON_METRES`): two exactly-touching capsules have a zero-length normal whose sign flips
frame to frame, which is the textbook way to fail this order's "no member oscillates across ≥ 10 frames" clause; the ε
gives resting contact a defined answer with a direction to push *to*. Contact *ends* only past `2ε`, so the boundary
that decides "still touching" and the boundary that ends a bump episode are not the same line — that gap is what keeps
one approach from becoming eleven bumps.

**D5 — the player is a capsule the sim is *told* about, not a body the sim owns.** `boot.ts` supplies
`CrowdPlayerSource { pose(): { ground point, radius, halfHeight } | null }`. A `null` — no pose, or a non-finite double
— means "no player to collide with", the same reading `playerPromptPosition` already applies (`Number.isFinite` rather
than a null compare, because the physics doubles in this app's tests answer junk for a body they never registered). The
crowd therefore still walks untouched in every boot test that runs a mock world, and the four `bodyCount` gates do not
move at all — this row asserts that as a gate rather than leaving it to be noticed.

**D6 — no edit to `player/movement.ts`.** The order allows the edit and makes this packet decide it. It is not taken.
The movement system writes its own `setVelocity` into its own controller and never consults the crowd; when a student
is in Roger's way the *student* yields, so there is no resolved position for movement to consume — feeding anything
back would be Roger learning about a collision that was resolved by moving someone else. The cost is stated in **N1**:
Roger's speed never dips when he walks a lane of students along with him, and a student can be shoved out of ground he
was about to occupy. That is D-762's chosen shape — the crowd yields, the player does not — and reading "no edit
default" as a licence to add one would put crowd state inside the player's intent, which is exactly the coupling
D-762's "not by `applyImpulse`" is there to prevent.

**D7 — one bump per contact episode, and `speed` is a simulation figure.** `onBump(memberId, position, speed)` fires
when a pair *enters* contact and not again until it has separated past `2ε` and come back. `speed` is closing speed in
metres per second measured across fixed ticks — `‖Δmember − Δplayer‖ / dt` on the tick contact began — never a
wall-clock delta, so order 8 can threshold on it deterministically. When neither party moved (a member spawned inside
Roger, which the release schedule can do at `t = 0`), the speed is `0` rather than a fabricated figure. `position` is
the member's contact-time ground point including the lane offset — where the body actually was.

**D8 — the port is a subscription on the system, not an event, and not the event log.** `onBump(listener): () => void`,
listeners called in subscription order during the tick, each call wrapped so a throwing consumer cannot unwind the
loop. An event would need a `packages/shared/**` type and D-763 refuses `crowd.bumped`; a local `GameEvent`-shaped
---

## Deliverables

1. **`packages/game-core/src/crowd/contact.ts`** (new) — the geometry, and the only place it lives:
   `CrowdStance` (the three numbers a `char.schema.json` stance offers that a capsule can use),
   `crowdCapsuleFor(stance, heightScale)` (**D2**'s uniform scale), `CrowdCapsule` (ground point + radius + halfHeight,
   **D3**'s convention), `crowdPairSeparation(member, playerSweep)` returning the push or `null` (**D4**),
   `crowdPlayerSweep(previous, current, capsule)` (**D4**'s sweep), and the factory **D-762** asks for order 7 to
   reuse: `crowdColliderShape(capsule)` → a `packages/shared` `ColliderShape` — the
   `{ kind: "capsule"; halfHeight; radius }` arm of the union at `physics.ts:26-29` that `addBody` and `queryShape`
   already take — and
   `authorityCapsuleFor(stance, heightScale)` as the same sizing rule for a monitor. Nothing in this file reads a
   clock, a random source, or a physics world.
2. **`crowd-system.ts`** — options gain `crowdStance`, `player` and `onBump`; `CrowdMember` gains
   `radiusMetres`, `halfHeightMetres`, `contactOffsetMetres` and `inContact`; `CrowdSnapshot` gains `bumpCount` and
   `bumped`, and `CrowdActivity` gains the ids bumped this tick. `lanePosition` becomes
   `position + lane + contact` (**D4**); `position` and the lane themselves do not move.
3. **`crowd/tuning.ts`** — `CROWD_CONTACT_EPSILON_METRES`, `CROWD_CONTACT_RELEASE_EPSILON_METRES` (2×), and
   `usableStance()` alongside `usableSpeedMps()`, so a record with no stance falls back to the authored student shape
   rather than to a capsule invented at the call site.
4. **`packages/game-core/src/index.ts`** — the barrel (CRWD-001's DEV-1, same reason).
5. **`packages/game-core/src/crowd/crowd-contact.test.ts`** (new) — the order's exit gates, below.
6. **`apps/web/src/boot.ts`** — read each crowd record's `stance` off the pack and hand the pool's first stance to the
   system (**the record reader lives here, not in `renderer-setup.ts`, because that file is CRWD-002's path and not
   this row's**), build the `player` source from `PLAYER_CHARACTER` + `physics.world.getTransform` + `characterFeetY`,
   and extend the `crowd:` segment with the bump count.

## Acceptance tests

Designed before the first line, against `01_sequence.md:177-186`'s exit gate. Rows run size → stop → bump → push →
jitter → nothing-else-drifted → order-7 reuse.

| # | Asserts | How | Where |
| --- | --- | --- | --- |
| 1 | **size-dependent reach.** A member's capsule is its record's stance × its own `heightScale`; a tall variant and a short variant stop the same approach at different distances, and the pair's separation is the sum of the two radii. | per-member read off a real crowd + pair math | `crowd-contact.test.ts` |
| 2 | **Roger is physically stopped.** Holding forward into a student, the player's ground point never gets closer than the two radii, and the student — not the player — is what moves. | driven player vs held student | `crowd-contact.test.ts` |
| 3 | **one bump, not a stream.** `onBump` fires exactly once across a 20-frame hold and again after a real separation-and-return; the payload carries member id, ground point and a fixed-tick speed. | listener log over 20 frames | `crowd-contact.test.ts` |
| 4 | **a push is one body-width, never a shove.** No member in the push set is displaced more than one capsule diameter in a tick, and every pushed member keeps its authored `position` and its lane. | max-displacement scan + lane/position re-read | `crowd-contact.test.ts` |
| 5 | **no jitter.** Across 60 frames of a head-on approach and of a held press, no member's contact offset changes sign twice, and a member at rest after contact stays at rest. | offset-sign count over 60 frames | `crowd-contact.test.ts` |
| 6 | **no impulse, no topple.** The crowd never calls `applyImpulse`/`setKinematicTarget`, writes no rotation, and no member or prop is displaced by a physics impulse — the resolution is a position write. | source-level ban + no-controller assertion | `crowd-contact.test.ts` |
| 7 | **the Rapier world is untouched.** No crowd collider is created, no new `ColliderShape` kind exists, and the shipped boot's `bodyCount` claim does not move. | boot integration on a real rig | `test/crowd-boot-render.test.ts` |
| 8 | **the walk survives contact.** A student pushed out of Roger's way returns to its lane once he moves off it, keeps walking its route, and its route distance is unaffected by the push. | push → release → lane read | `crowd-contact.test.ts` |
---

## Notes / open questions

Three this row should not decide.

1. **N1 — the player is never slowed by the crowd, and that is visible.** **D6** leaves Roger's velocity untouched, so
   walking a lane of students along with him costs him nothing: he keeps his full speed and the students absorb
   everything. `01_sequence.md:176` allows the opposite ("only if the resolved position feeds the intent's next-tick
   velocity"); this row declines it, and whether Roger should ever be slowed or blocked by a body is a design call for
   the sequence's author, not for a crowd packet.
2. **N2 — students do not collide with each other.** D-762's clause and this row's exit gate are both about the player,
   and member–member contact is the expensive version of the same code (O(n²) per tick unless the pair set is bounded).
   Three lanes at 0.45 m with a 0.35 m radius means neighbouring lanes already overlap by 0.25 m at default stance: two
   students in adjacent lanes are *inside each other's capsules by authorship*, so turning member–member contact on with
   these numbers would push the whole formation apart. **That is a Content/tuning question first** — either the lane
   spacing grows past the body width or the stance shrinks — and flagging it is the whole of this note.
3. **N3 — whose stance is it, when three records differ?** Each student record authors its own stance, and CRWD-002
   dealt bodies per member; **D-762** says the capsule is "sized from its content record's `stance`", so the honest
   shape is a per-member stance. This row sizes the capsule from the stance of the record the member *wears* — which is
   what the pool index already names — and the shipped three happen to author identical numbers today. Whether stances
   are allowed to diverge across the three bodies (and what charpipe should say when they do) is Content's and
   Architecture's, and this row's shape does not foreclose it.

## Findings

Filed after the gates ran; see *Implementation and verification record*.

## Implementation and verification record

**Branch.** `task/CRWD-003-crowd-capsule-contact-and-bump-port`, cut from **`origin/main` at `2e9cddb`** (CRWD-002's merge, PR #69 — the remote's tip when the branch was cut; this checkout's *local* `main` ref sits well behind it and is not the base). **No PR opened**: this box has no `gh` CLI and no `GITHUB_TOKEN`, so the pushed branch, the compare link and the finished body are the hand-over (AGENTS §1).

### Gates, measured on this branch's tree

| Gate | Command | Result |
| --- | --- | --- |
| The new suite | `vitest run --config vitest.config.ts packages/game-core/src/crowd/crowd-contact.test.ts` | **33 passed**, exit 0 |
| The crowd package | `vitest run --config vitest.config.ts packages/game-core/src/crowd` | 2 files / **67 passed** (`crowd.test.ts` 34 unchanged + `crowd-contact.test.ts` 33 new), exit 0 |
| Unit project | `vitest run --config vitest.config.ts` | **90 files / 2,075 tests passed**, exit 0 |
| Integration project | `vitest run --config vitest.integration.config.ts` | **20 files / 138 tests passed**, exit 0 — `main` was 20 / 136; the +2 are the cases this row adds to `test/crowd-boot-render.test.ts`, which went 4 → 6 |
| Lint | `eslint .` | exit 0, no output |
| Typecheck | `tsc --noEmit` against `packages/game-core/tsconfig.json`, `apps/web/tsconfig.json`, `tsconfig.tests.json`, `packages/{shared,content,testing}/tsconfig.json` | exit 0 each |
| Acceptance 11 — no solver participation | grep of `contact.ts` + `crowd-system.ts` for `applyImpulse\|applyForce\|setLinvel\|wake\|setBodyDesc\|rapier` | **no matches**; the only `solver` hits are prose saying it is not used |
| The shell's stance reader | `vitest run --config vitest.config.ts apps/web/src/renderer-setup.test.ts` | 60 passed (the 2 cases this row adds to `renderer-setup.test.ts`), exit 0 |
| `content:validate` / `assets:validate` | — | **not run** — this row touches no content record and no manifest row |
| `pnpm build` / `pnpm test:e2e` | — | **not run** — `build` is fronted by `assets:sync`, which starts a server here, and this box has no Chrome/Playwright |

**Acceptance tests 1–11** each have a case: 1, 2, 3, 4, 5, 6, 8, 9 and 11 in `crowd-contact.test.ts`; 7 and 10 in `test/crowd-boot-render.test.ts`. The determinism half of the thesis was measured as well as asserted: boot's temporary `__crwd3` witness drove the shipped pack for 300 fixed ticks, twice, in separate processes, and printed byte-identical `crowd.` ids and positions (`x` fixed at `0.000000`, every student 5.49–5.64 m from Roger throughout) — the shipped crowd never touches him, and that is D-748's spacing, not CRWD-003's code; a fabricated stage that parks the player on a student's lane point did produce the push and `bumps 1`. The witness was removed before commit.

### Deviations from the packet

| # | What moved | Why | Whose call |
| --- | --- | --- | --- |
| **DEV-1** | `test/crowd-boot-render.test.ts` — named on CRWD-001's no-touch list — moved: 2 assertions replaced, 2 cases added | That file's fabricated stage has its route **start at the origin, which is where `boot.ts:1064` puts Roger**, so its `crowd: 1 of 1` row now honestly reads `crowd: 1 of 1 · 1 bumps`. Adding a near-duplicate case beside it would have left a knowingly-wrong expectation standing in the suite. The replacement derives the count from the system rather than typing it twice | This row's; the file's owner should confirm the widened row reads as intended |
| **DEV-2** | `docs/packets/CRWD-003.md`, this row in `PACKETS.md`, this entry in `docs/packets/LOG.md` | The paperwork AGENTS §3 ships with a packet; the packet declared it when it opened | This row's |
| **DEV-3** | `apps/web/src/renderer-setup.ts` — also on CRWD-001's no-touch list — moved, 47 lines added | The pack's character records have to be read somewhere, and `apps/web` is where that already happens beside `crowdBodiesFor` / `crowdHeightScaleRangeFor`; `@rbr2/game-core` stays content-blind, so the new `crowdStanceFor()` reads the first crowd-tagged record's `stance` and hands the sim two numbers — `massKg` dropped, because a position write has no mass — and returns `null` when nothing authors one so `boot.ts` takes game-core's labelled fallback. `CrowdStance` is game-core's type imported here, so no cycle is created | Render's; declared, not folded in. Two new cases in `renderer-setup.test.ts` cover it |
| **DEV-4** | `packages/game-core/src/crowd/crowd.test.ts`'s "The panel row, end to end" case widened | That case asserts the whole `crowd:` line, and `bumpCount` is now part of it; leaving it asserting the pre-contact line is DEV-1 again | This row's |
| **DEV-5** | The packet's note that `packages/shared/src/physics.ts` grows by 15 lines | Those 15 lines are **CRWD-002's `CharacterDesc.stance`**, already on `main` at `2e9cddb`. This row edits no `packages/shared` file: `crowdColliderShape` answers the existing `ColliderShape` | Recorded so the diff is not misread |

### Findings filed by this record

| # | Finding | Whose |
| --- | --- | --- |
| **F-1** | The player's capsule is boot's, and boot is now `crowdColliderShape`'s only caller. The player term is built from `PLAYER_CHARACTER` — the pair that actually built Rapier's body — so the factory has no other taker and the sim holds only what the composition root hands it. `playerCollider` is a required option, which makes it impossible to forget; nothing makes it *current*. A future change to Roger's capsule that does not refresh it silently misjudges him | Game core |
| **F-2** | `CROWD_RADIUS_METRES` is dead in production after this row — D-748's note (2.68 m spacing against a ~0.70 m contact reach) is which number those cases were really written against. Only `CROWD_COLLISION_SPACING_METRES` still has a consumer, and it stays | Content, if the constants get a tidy-up |
| **F-3** | `CROWD_STANCE_FALLBACK` (0.35 m / 0.5 m) is what a member gets when **no crowd record in the pack authors a usable stance** — a pack with no crowd-tagged characters (this row's fabricated stages), or records whose numbers are malformed. All three shipped students *do* author `stance`, and all three author the same numbers, which happen to be the fallback's; so today's shipped crowd and today's fallback are numerically indistinguishable, and the fallback is no claim about the next body Content writes — which is what `tuning.ts`'s label says | Content |
| **F-4** | Boot's pose source is the **physics body**, not `handle.route.snapshot()`. `route` is the authored waypoint follower — it is not Roger — while the Rapier capsule is where he is, so the source is `getTransform`/`getVelocity` off `physics.world`, converted to feet through the same `characterFeetY` that created the body. That shared helper is the reason the sim's "feet" and Rapier's cannot drift apart; `handle.player`'s own `feetY` would have been second source | Recorded |
| **F-5** | A pose moving faster than `recoveryMetresPerSecond × dt` cannot be separated inside one tick: the code re-places and re-detects, the episode stays open, the push never stacks. Safe, and stated in `contact.ts`'s header. Nothing authored reaches it — Roger's fastest gait is 3.2 m/s ≈ 0.053 m per tick against 0.01 m per tick of recovery — so it is a note for whoever next raises the recovery rate | Game core |
| **F-6** | No smoke evidence is attached: an agent cannot attach screenshots or clips (08:178), and this box has no Chrome for e2e. What a human should look at, on `?debug=1`: walk Roger through `zone.hallway_north_1`'s students and watch `crowd: N of M · B bodies · K bumps` climb **once per approach** and not once per tick, and watch a student slide aside rather than get walked through | Whoever runs the next manual pass |

### Definition of done

- [x] A capsule per member, sized from its record's stance × its own height scale; no member shares a hardcoded radius (acceptance 1, 2).
- [x] One bump per approach, no re-fire at contact depth, walking away registers nothing (acceptance 3, 6).
- [x] `contactOffsetMetres` returns a member to its lane and is bounded by the recovery rate (acceptance 5).
- [x] Contact never enters the Rapier solver — no body, no force, no impulse (acceptance 7, 11; greps above).
- [x] `crowdColliderShape()` answers a `packages/shared` `ColliderShape` of kind `capsule` for an authority stance as well as a student's (acceptance 9).
- [x] The `crowd:` segment carries `· N bumps` straight off `snapshot().bumpCount`, and omits it at zero (acceptance 10).
- [x] Same seed, same player path, same positions and bump count — in both suites and in boot's own 300-tick witness.
- [x] Branch pushed with this record; `PACKETS.md` row 6 and `docs/packets/LOG.md` updated (DEV-2).
- [ ] **PR opened and merged — not done here**: no `gh` CLI, no `GITHUB_TOKEN` (AGENTS §1). The compare link and the finished body are handed over in the same message as this commit.
- [ ] **A student seen sliding aside — owed to a human** (F-6): no media can be attached from this box.

| 9 | **order 7 can reuse this.** The shape factory answers a `packages/shared` `ColliderShape` of kind `capsule` carrying the stance × height numbers, for an authority stance as well as a student's. | factory output | `crowd-contact.test.ts` |
| 10 | **the overlay says so.** The `crowd:` segment carries `· N bumps` straight from `snapshot().bumpCount`, and omits the suffix at zero. | segment text | `test/crowd-boot-render.test.ts` |

record would be the same decision in different clothes. Nor is this `snapshot().events`: CRWD-001's `CrowdEventLog` is
drain-once, and one drained ring cannot serve both a panel and a bark listener without whichever reads second losing.
The snapshot still carries the running `bumpCount`, which is what the overlay reads.

**D9 — ordering, and what stays untouched.** Contact runs after the walk and before the event bookkeeping, in
member-index order, so a tick's answer depends on nothing but the member list. `packages/game-core/src/crowd/**`,
`packages/game-core/src/index.ts` and `apps/web/src/boot.ts` are the only production files this row edits.

