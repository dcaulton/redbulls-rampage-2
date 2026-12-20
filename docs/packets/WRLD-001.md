# TASK PACKET: WRLD-001 — Prop records become fixed physics colliders (and props get a `semanticTag`)

## Packet ID

WRLD-001

## Workstream

Gameplay/world wiring (`apps/web` composition root) plus one Content schema change it cannot avoid.
Wave 3, sub-wave 3A, order 3. **Depends on `WRLD-002`** (props must arrive through boot before
anything can build bodies from them).

## Status / wave position

**IMPLEMENTED — ready for review, not merged.** Branch `task/WRLD-001-prop-colliders`, based on
`origin/main` at `7b8f376` (the `WRLD-002` merge; the packet was drafted against `e82eb3c`, and both
`ARCH-004` #33 and `WRLD-002` #35 have landed since). Per-gate numbers are in **Verification on the
branch** at the foot of this file. Four things are open: Content's sign-off on the `prop.schema.json`
borrow, the paths this packet had to touch that its owned list does not name — `e2e/**` among them, which
its own No-touch list forbids (finding 5), the
`?debug=1` screenshot an agent cannot attach (its text evidence is recorded), and human approval. The
"walk north into the locker bank" half of the manual line was not walked by a human either — the
raycast tests in `test/prop-collider-physics.test.ts` are the substitute evidence, named as such below.

## Objective

The world has no colliders. `apps/web/src/boot.ts` calls `physics.world.createCharacter(...)`
(`:497`) and never calls `createBody` once, so the player capsule is the only body in the simulation
and everything else — the six `north_entrance` props, the `hallway_north_1` locker banks — is paint.
After this packet, every prop record that is declared blockable becomes a fixed cuboid body whose id
is the content id and whose `semanticTag` is the record's, so `IPhysics.raycast` and the character
controller have something to stop against (D-204, D-723).

## The content-schema change this packet cannot dodge

`packages/content/schemas/prop.schema.json` requires `id, displayName, debugLabel, kind, zoneId,
floor, position, interactable` and allows `bounds`, `yawRadians`, `tags`. It has **no `semanticTag`**
— `grep semanticTag packages/content/schemas/*.json` finds nothing. D-734 says the record's
`semanticTag` is what reaches `RigidBodyDesc.semanticTag`, and D-724 needs a semantic-tag-aware
validator rule, so the field has to exist before either rule can be written. This packet adds it:

- `prop.schema.json` gains **required** `semanticTag`, an enum: `wall`, `floor`, `stair`, `rail`,
  `door`, `locker`, `furniture`, `glass`, `sign`, `equipment`, `decoration`, `trigger`, `generic`.
- Every existing record in `packages/content/json/props/` (`north_entrance.json`, 6 props, and
  `hallway_north_1.json`) is tagged in the same PR. Untagged props must be `decoration` — the default
  that *never* collides, so a forgotten tag fails visibly as "no collider" rather than silently as
  "invisible wall".
- A prop whose `semanticTag` is blockable must carry `bounds`; the validator rejects a blockable prop
  without them. `bounds` are already absolute world AABBs (see the `$comment` in
  `north_entrance.json`), so no new geometry maths.
- `kind` stays the canon gameplay category (`door`, `locker`, `stairwell`, …) and is **not** reused as
  the collider class: `kind: "stairwell"` can be a `stair` collider or a `decoration` set piece, and
  conflating the two is how a decorative staircase starts blocking the player.

## Owned files / paths

- `packages/content/schemas/prop.schema.json` — the `semanticTag` enum (Content-owned: declared
  borrow below).
- `packages/content/json/props/*.json` — tags on existing records only; no new records, no moves.
- `tools/content-validate/` — the blockable-needs-bounds rule.
- `apps/web/src/world-colliders.ts` + `apps/web/src/world-colliders.test.ts` — **new**: a pure
  `collidersFromPropRecords(records) → { id, RigidBodyDesc }[]`, unit-testable in node with no DOM.
- `apps/web/src/boot.ts` — call it after `physics.world.init` and before the loop starts; one overlay
  line.
- `docs/packets/WRLD-001.md`, `PACKETS.md`.

### Declared borrows (not owned, touched with reason)

| Path | Owner | Why |
| --- | --- | --- |
| `packages/content/schemas/prop.schema.json`, `packages/content/json/props/*.json` | Content | The tag field is the blocker for D-723/D-724/D-734 and lives in content. Taken as a declared borrow with the Content owner's sign-off rather than left as an unfixed gap in this wave. Records keep their ids (D-734). |
| `apps/web/src/boot.ts` | Architecture (shell) | Composition root; the mapping lives in the shell because D-723 assigns derivation to it. |

## No-touch files / paths

`packages/shared/**` (`RigidBodyDesc.semanticTag` already exists at
`packages/shared/src/physics.ts:39`, and `QueryFilter.onlySemanticTags` at `:61` — **no shared
change**), `packages/physics-rapier/**` (the adapter already stores `semanticTag`, drives
`QueryFilter` filtering at `rapier-physics.ts:616-628`, and turns `semanticTag === "trigger"` into a
sensor at `:252`), `packages/game-core/**`, `packages/render-three/**`, `packages/input/**`,
`packages/ui/**`, `packages/cutscene/**`, `packages/content/json/zones/**`,
`packages/content/json/characters/**`, `packages/content/src/index.ts` (that is `WRLD-002`'s),
`assets/**`, `deploy/**`, `docs/context/**`, `e2e/**`.

## Context docs to read

- Required: `docs/context/07_TECH_ARCHITECTURE.md` ("Content architecture", physics boundary),
  `docs/context/05_CONTENT_AND_SCHOOL_MAP.md` (prop taxonomy, the north-entrance and hallway cards),
  `docs/context/08_AGENT_WORKFLOW.md`.
- Also: `docs/ws3/README.md` §2.1, `docs/ws3/00_decisions.md` **D-723, D-724, D-734**, and
  `docs/packets/WRLD-002.md` (the accessor this consumes).

## Canon references

D-204 (colliders come from content extents); D-211 (no invisible walls — enforcement is the
validator's); D-040 (nothing hard-coded); 05's prop taxonomy and the north-entrance card. Wave
3-local: D-723, D-724, D-734.

## Contracts consumed

`IPhysics.createBody(id, RigidBodyDesc)` / `removeBody(id)`
(`packages/shared/src/physics.ts:87-88`), `RigidBodyDesc { kind: "fixed", transform, collider,
semanticTag }`, `ColliderShape` cuboid (`:26-40`), `PhysicsStatus.bodyCount` (overlay). Content side:
`prop` records' `position`, `yawRadians`, `bounds` (absolute world AABB).

## Contracts produced or changed

- `prop.schema.json` gains required `semanticTag` (enum above). **This is a content-schema change:
  per 07, content-schema changes are breaking and need the Content owner's sign-off**, which the
  declared borrow above records. Existing records are updated in the same PR, so `content:validate`
  stays green and no shipped record is deleted or renamed (D-734).
- New shell-internal function `collidersFromPropRecords()` — not exported outside `apps/web`.
- No `packages/shared` change.

## Content IDs touched

All records in `packages/content/json/props/north_entrance.json` (6, including
`prop.door.north_entrance_main`) and `packages/content/json/props/hallway_north_1.json`. Only the new
`semanticTag` field is added to each; ids, positions and bounds do not move.

## Deliverable

The schema field plus tagged records, the validator rule, the pure mapping module, its wiring into
boot between `physics.world.init` and `loop.start()`, overlay line `colliders: N of M props`
(read from `physicsStatus.bodyCount`, which already feeds the physics line at `boot.ts:498-501`), and
this file with measured gates.

## Acceptance tests

- **Unit (`apps/web/world-colliders.test.ts`, node, no DOM):** a blockable record yields one
  `{ id: <content id>, kind: "fixed", collider: { kind: "cuboid" } }` whose half-extents are half the
  record's `bounds` span and whose position is the **bounds centre**, not the record's `position` —
  the door record sits at `y 0` with bounds spanning `y 0…2.6`, so a body placed at `position` would
  bury itself in the slab; a `decoration` record yields nothing; a `trigger` record yields nothing
  here; a `bounds`-less blockable record throws with the record id in the message.
- **Unit (`@rbr2/content` validator):** a record with an unknown `semanticTag` fails; a `wall` without
  `bounds` fails; the shipped pack passes.
- **Integration (`packages/physics-rapier`, node):** build a `RapierPhysics` world, `createBody` the
  real `north_entrance` wall/locker records, step, then `raycast` horizontally at torso height: it
  hits the expected content id, and the same ray with
  `QueryFilter { onlySemanticTags: ["glass"] }` hits nothing. This is the test that says *contained*,
  not the test that says *a body exists*.
- **Integration (`apps/web` boot):** boot creates the same number of bodies as the collider list plus
  the player capsule, and a second boot call does not duplicate bodies (id-keyed).
- **Content validation:** `pnpm content:validate` green with the record count unchanged.
- **Manual/smoke:** `pnpm dev` at `?debug=1`: overlay shows `bodies` ≥ the prop count and
  `colliders: N of M props`; walking north into the locker bank stops the capsule instead of passing
  through. **The player may still sink through the floor in this build** — there is no floor slab
  until `WRLD-003` and no grounded controller until `PLY-002`; say so in the PR body rather than
  inventing a floor here. Attach one screenshot.

## Definition of done

Full list in `docs/packets/TEMPLATE.md:60-73`. Specific bars: lint, typecheck, unit, build,
`pnpm content:validate`, `pnpm test:integration`, `pnpm test:e2e` unchanged at 7/7; the two declared
borrows acknowledged in the PR body; no-touch compliance.

Measured on the branch by running each command in turn (raw transcripts went to `/tmp/fg_*.log` and
`/tmp/f2_*.log`, which are ephemeral — the numbers below are the record, and the persistent evidence is
the PNG in `artifacts/WRLD-001/`, gitignored per `.gitignore:15`):

- [x] Lint passes — `pnpm lint` exit `0`, no output
- [x] Typecheck passes in strict mode — `pnpm -r typecheck` 16 projects `Done`, then
      `tsc --noEmit -p tsconfig.tests.json` with no errors
- [x] Unit tests added and passing for new logic — **56 files / 1,231 tests** (+2 files / +34 tests over
      WRLD-002's 54 / 1,197, none removed: 19 in the new `apps/web/src/world-colliders.test.ts`, 7 in the
      new `tools/content-validate/src/prop-semantics.test.ts`, +6 in `content-validate`'s
      `validate.test.ts` (18→24), +2 in `schemas.test.ts` (48→50))
- [x] Integration tests added and passing — **9 files / 63 tests** (+2 files / +16 tests over WRLD-002's
      7 / 47): 11 in `test/prop-collider-physics.test.ts` (real Rapier, real boot, real records) and 5 in
      `test/content-physics-contract.test.ts`
- [x] Content validation passes after the schema and record change — `pnpm content:validate`: 12 files /
      **316 records, unchanged** / **0 errors** / 13 warnings (the same thirteen ledgered ones);
      `pnpm assets:validate` also run as a sanity gate: 1 manifest / 2 entries / 0 errors / 0 warnings
- [x] Build passes — `pnpm build` `✓ built in 3.44s`; `index` **866.14 kB raw / 229.53 kB gzip**
      (WRLD-002 recorded 862.67 / 228.48 — **+3.47 kB raw / +1.05 kB gzip**, which is the mapping module,
      not new pack bytes), `three.webgpu` 744.41, `rapier` 4,336.73, `gltf-loader` 47.05, `index.css` 1.21
- [x] Playwright smoke passes — `pnpm test:e2e` **7 passed (9.8s)**, but **not "unchanged"**: three
      frozen assertions encoded the collider-less world and had to move with it (finding 5)
- [ ] Container build — n/a per 08 §9.1: `deploy/**` and build config untouched
- [ ] Manual `?debug=1` check — evidence gathered, screenshot must be attached by a human: real Chrome
      (channel `chrome`, the SwiftShader switches from `playwright.config.ts`) against `vite preview` over
      `apps/web/dist` at `?renderer=webgl2&debug=1`, 28 ticks in, zero page errors, PNG at
      `artifacts/WRLD-001/wrld001_debug_overlay.png`, overlay verbatim:
      `webgl2/medium ticks 28 fps 62 step 16.7ms listeners 10 frame 16.1ms frames 28 physics: rapier ·
      bodies 26 · 60 Hz zone: none heat: 0/0.00 score: n/a authorities: none content: zones 2 / props 26 /
      chars 5 save: ok · empty colliders: 25 of 26 props`. **Half the line was not done by a human:**
      nobody walked the capsule north into the locker bank. The lateral torso-height raycast in
      `test/prop-collider-physics.test.ts` is the substitute, and it is a weaker claim — it proves the
      geometry blocks, not that the controller feels it (the grounded controller is `PLY-002`).
- [x] Debug labels exist for every new body — each collider body is keyed by its content id (so a ray hit
      and `getTransform(id)` name the record), the overlay prints `colliders: 25 of 26 props`, and boot
      logs `prop-colliders: 25 of 26 props are fixed bodies, 1 tagged non-blocking (D-723)`
- [x] Docs updated — this file, `PACKETS.md`, `docs/packets/LOG.md`; no `docs/context/**` change is
      needed (the enum this packet adds to the schema is already what D-723/D-724 describe)
- [ ] No-touch compliance — **not met as written.** `e2e/**` is on this packet's No-touch list and
      `e2e/smoke.spec.ts` changed; the packet cannot be green without it (finding 5). Six more paths the
      owned list does not name also changed or were created: `apps/web/src/renderer-setup.ts` (overlay
      segment), `test/boot-content.test.ts` (it pins boot's body count and reads that overlay tail),
      `test/tooling-gates.test.ts` (one of its gate fixtures is a prop record, which now requires a
      `semanticTag`), the two new root tests `test/prop-collider-physics.test.ts` and
      `test/content-physics-contract.test.ts`, plus `docs/packets/LOG.md` (the measurement record, which
      WRLD-002 owned explicitly and this packet's list omits). Everything the No-touch list does name is
      otherwise untouched, including `packages/shared/**`, `packages/physics-rapier/**`,
      `packages/game-core/**`, `packages/render-three/**`, `packages/content/json/zones/**`,
      `packages/content/src/index.ts`, `assets/**`, `deploy/**` and `docs/context/**`
- [x] No invented canon — `git --no-pager diff --name-only origin/main...HEAD -- docs/context/` is empty;
      the enum is D-723's class list plus D-724's three non-blocking values, and nothing hard-codes a prop
      id or a world layout
- [ ] Human approval — plus Content's sign-off on the required-`semanticTag` schema borrow, which the
      Deliverable notes is a breaking content-schema change

## Verification on the branch

Evidence, not intention:

| Acceptance | What was run | Result |
| --- | --- | --- |
| A blockable record yields one fixed cuboid whose half-extents are half the `bounds` span, positioned at the **bounds centre** | `apps/web/src/world-colliders.test.ts` (19 tests, node, no DOM) | pass — `places the body at the bounds centre, not at the record's ground anchor` separates the two, `takes half-extents from the bounds span` does the sizing, and `keeps colliders axis-aligned: yawRadians is read by the renderer and ignored here` pins the yaw rule |
| `decoration` yields nothing; `trigger` yields nothing here | same file, plus `test/prop-collider-physics.test.ts` over real Rapier | pass — the shipped `prop.bus_stop.north_01` stays paint; a synthetic `trigger` record entering at the boot seam produces a **sensor**, which is why it never reaches this mapping (finding 3) |
| A `bounds`-less blockable record throws, naming the id | same file | pass — the message carries the offending content id; boot's composition root catches it, prints `prop-colliders: no bodies created — …` and boots with zero prop colliders rather than bricking the page (finding 4) |
| Unknown `semanticTag` fails; a blockable without `bounds` fails; the shipped pack passes | `tools/content-validate/src/prop-semantics.test.ts` (7 tests) + `validate.test.ts` / `schemas.test.ts` | pass; the pack is still 12 files / 316 records / 0 errors |
| The packet's lateral line: a torso-height ray hits the expected content id, and the same ray with `QueryFilter { onlySemanticTags: ["glass"] }` hits nothing | `test/prop-collider-physics.test.ts` "stopped a lateral query at torso height on the record it was aimed at" | pass — north into `prop.door.north_entrance_main` and west into `prop.locker.bank_hallway_north_1_west_1` each return their content id; both rays filtered to `["glass"]` return `null` |
| A body stands where the record says, in the real world | same file, "centred the trophy case's body on its bounds, not on the record's `position`" and "put a box there that stops a query dead centre and answers nothing beside it" | pass — `prop.trophy_case.hallway_north_1` answers a centred downward probe and `getTransform` equals the bounds centre; 2 m east answers nothing at all, because there is still no floor to hit |
| Boot creates one body per collider plus the player capsule, and a second call does not duplicate | "built one body for every blockable prop, plus the player capsule" and "replaces the set instead of doubling it, and leaves no prop without a body", plus `world-colliders.test.ts` "is idempotent: installing the same pack twice leaves one body per prop" | pass — `status().bodyCount` is **26** (capsule + 25), and re-installing the same plan leaves it at 26 because bodies are keyed by content id |
| Physics follows authoring granularity, not asset granularity | "kept two runs of one locker bank as two obstacles, gap and all" | pass — `…_west_1` and `…_west_2` are two bodies with the authored seam between them, and `prop.locker.hallway_north_1_a` sits in that seam as a third |
| The overlay reports the coverage | e2e "boots the real app to a started loop with a correct debug overlay" + the Chrome probe above | `physics: rapier · bodies 26 · 60 Hz` and its own segment `colliders: 25 of 26 props`; WRLD-002's `content:` and `save:` segments still survive (finding 5) |
| Runtime and content gate read the same vocabulary as the schema | `test/content-physics-contract.test.ts` (5 tests) | pass — the runtime's blockable set is exactly the schema's ten blockers, the gate's blocking predicate matches the runtime's, and `decoration` / `trigger` / `generic` stay outside both |
| Every prop stays where the pack put it under gravity | "kept every prop where the pack put it once the loop had been running" | pass — 10 further fixed ticks move nothing; a prop that had become dynamic would sink out of the corridor |
| A floor under the player, so the capsule stops falling | — | **not met, and not this packet's.** Nothing ships under the player: `floor` is in the enum and no shipped record uses it. The e2e free-fall annotation now names the missing slab instead of missing colliders, and points at WRLD-003 (finding 2) |
| All gates green | the commands in Definition of done, run in order on the branch | lint / typecheck / unit / integration / content:validate / assets:validate / build / e2e all exit `0` |
Findings worth a reviewer's time:

1. **The blockable-tag list is written down three times, and two tests pin the copies together.**
   `packages/content` is behaviour-free (D-005), so no helper beside the records may own the rule; eslint's
   boundaries stop root tests reaching into `tools/**` and tools reaching into `apps/**`, so the three-way
   check cannot be a triangle. `tools/content-validate/src/prop-semantics.ts` holds the gate's copy,
   `apps/web/src/world-colliders.ts` the runtime's, and `test/content-physics-contract.test.ts` asserts
   both against the schema's enum at runtime (`import contentPackage from
   "packages/content/src/content-package.json"` — the one legal edge left). Adding a tag means editing
   three files and two pins; the pins fail loudly and name the file to edit.
2. **`decoration` is the only shipped record that skips a collider.** Tag census of the 26 shipped props:
   locker 9, equipment 6, door 4, sign 3, furniture 2, stair 1, decoration 1 — 25 bodies, and
   `prop.bus_stop.north_01` stays paint. That single record is why D-724's rule is about the *tag*: its
   6 × 0.2 × 3 m shelter reads as a low platform to any geometry-only heuristic and would otherwise have
   become an invisible step in the plaza.
3. **`trigger` is deliberately absent from the runtime list.** `packages/physics-rapier` already turns
   `semanticTag: "trigger"` into a sensor (`rapier-physics.ts:252`); mapping it to a fixed collider here
   would have silently un-sensored it. The case is covered by a synthetic `trigger` record entering at the
   boot seam — the shipped pack has none, and adding content is not this packet's call.
4. **A bounds-less blocker does not brick the game, which deviates from the packet's word "throws".** The
   mapping throws with the content id in the message (unit-pinned: `throws, naming the record, when a
   blockable tag has no bounds`); `boot()` catches at the composition root, prints `prop-colliders: no
   bodies created — …; this pack should have been refused by content:validate (D-724)` and continues with
   the capsule alone. `content:validate` owns the case; a hard stop at boot turns a content typo into a
   black page for every player.
5. **Six paths outside the owned list had to move, one of them onto the No-touch list, and the packet
   cannot be green without them.** (a) `apps/web/src/renderer-setup.ts` — WRLD-002 substituted the whole
   overlay tail from the `content:`
   segment onward, so bolting a `colliders:` segment onto that would have erased `save: ok · empty`; it was
   generalised from `withContentSegment(...)` to `withOverlaySegment(overlay, prefix, segment)`, one
   targeted replace per segment. (b) `e2e/smoke.spec.ts` — three frozen assertions encoded "no colliders
   yet": `bodyCount: 1` → `26`, `bodies 1` → `bodies 26`, the new `colliders: 25 of 26 props`, plus the
   free-fall annotation, whose diagnosis was wrong once props blocked — `e2e/**` is on this packet's
   No-touch list, and this is the one genuine violation rather than an unlisted borrow. (c) The rest are
   paths the owned list simply forgot: `test/boot-content.test.ts` pinned boot's body count (the capsule
   alone) and reads the overlay tail, so it had to move with them, and `test/tooling-gates.test.ts` moved
   because one of its gate fixtures is a prop record, which now requires a `semanticTag`.
   `test/prop-collider-physics.test.ts` and
   `test/content-physics-contract.test.ts` are the new root-level integration evidence the acceptance table
   demands and `test/**` is nowhere in the packet's paths, and `docs/packets/LOG.md` is the measurement
   record AGENTS.md §3 requires (WRLD-002 listed it as owned; this packet's drafting did not). All six are
   listed here as deviations, not folded in silently.
6. **Stairs are one cuboid each, doors are closed bodies, and neither needed the yaw the renderer reads.**
   Every shipped prop authors `yawRadians` 0 or null, and colliders are axis-aligned, so the rotation
   follow-up the packet predicted did not bind. `keeps colliders axis-aligned: yawRadians is read by the
   renderer and ignored here` pins the mismatch so that the day a rotated wall is authored it shows up as a
   red test rather than a player clipping through a corner.


## Scope budget

5 hours. The mapping maths is small; the record tagging and the "is this prop meant to block?"
decisions are the work, and they belong to the Content owner's review.

## Notes / open questions

- Stair *flights* are one cuboid each in this wave (D-723's accepted cost). If `WRLD-003` finds a
  flight cannot be walked with a box, that is a rotation-on-`yawRadians` follow-up, not a licence to
  add triangle meshes to physics here.
- Doors: `prop.door.north_entrance_main` gets a collider as a closed door (`kind: "fixed"`). Opening
  and removing bodies is `removeBody` and belongs to whatever later packet gives doors a state — do
  not build door logic here.
- If the Content owner rejects `semanticTag` as a required field, the fallback is the same enum as an
  optional field defaulting to `decoration`, and the validator rule flips to "warn". Either way this
  packet must not infer blocking from `kind`.