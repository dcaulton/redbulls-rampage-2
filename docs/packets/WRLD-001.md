# TASK PACKET: WRLD-001 — Prop records become fixed physics colliders (and props get a `semanticTag`)

## Packet ID

WRLD-001

## Workstream

Gameplay/world wiring (`apps/web` composition root) plus one Content schema change it cannot avoid.
Wave 3, sub-wave 3A, order 3. **Depends on `WRLD-002`** (props must arrive through boot before
anything can build bodies from them).

## Status / wave position

**PLANNED — not started.** Written before implementation (08:93). Branch
`task/WRLD-001-prop-colliders`, based on `main` at `e82eb3c`.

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