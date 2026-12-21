# Workflow 3 — Make it playable: see me, keep me in the room, give me a real school

Planning directory for the third build workflow. Read `00_decisions.md` first: every D-7xx
referenced by a packet is defined there. Then `01_sequence.md` for the build order and the
gates. Packet bodies live in `../packets/` as always — this directory holds the plan, the
decisions and the verification contract, not the work orders.

- **Date**: 2026-12-18.
- **Specs**: `docs/context/01_GAME_DESIGN.md` (D-numbers), `02_WORLD.md` (D-2xx),
  `03_CORE_LOOP.md` (D-3xx), `04_CAMERA.md` (**D-401…D-455 — the centre of this workflow**),
  `06_ART_DIRECTION.md` (D-6xx), `07_TECH_ARCHITECTURE.md` (D-7xx),
  `09_ACCEPTANCE_AND_RISKS.md`.
- **Wave 2** (`../ws2/`) delivered the character pipeline. Its own §09 "Known gaps" is the
  reason this wave exists: "No `assets/` files are committed yet. Until a glb exists, no
  character renders." Two glbs now exist; still nothing renders. This wave fixes that.

---

## 1. What "minimally playable" means here

**PAL-1 … PAL-5** — the only acceptance this workflow is judged on. A reviewer with a
keyboard and one browser tab can:

| # | Gate | Canonical |
|---|---|---|
| PAL-1 | **See me.** Roger is on screen as a character, not a capsule, from the moment the boot screen clears. | D-405, D-604 |
| PAL-2 | **Move me, watch me.** WASD walks; the character turns to face where it walks; the wheel zooms; the left mouse button orbits the view around the character. Nothing else moves the camera. | D-401, D-402, D-403 |
| PAL-3 | **Keep me in the room.** Walking into a wall stops the player. The camera pulls in instead of clipping through the wall. The player cannot reach a neighbour zone through a gap, a rail or a stairwell. | D-204, D-211, D-431, D-434, D-443 |
| PAL-4 | **A real school, from content.** The visible geometry and the colliders come from `packages/content/json`, not from a hand-written stub, and every shipped zone has prop records that contain it. | CONTENT-001, D-204 |
| PAL-5 | **Two characters, no pipeline debt.** A second content-driven character (`char.generic_hall_monitor`) stands in the same zone, drawn from the already-committed glb, through the same descriptor path as Roger. | 06 'Characters', D-720 |

Everything in `../packets/` with a Wave 3 status exists to satisfy one of those five lines.
A packet that serves none of them is not in this wave.

---

## 2. What the audit says is actually in the way

Three structural blockers, each confirmed against the tree on 2026-12-18 (line numbers drift;
the file names will not).

**2.1 — Nothing collides with anything.**
`RapierPhysicsWorld.createCharacter` (`packages/physics-rapier/src/rapier-physics.ts`) builds a
`KinematicCharacterController`; the zone geometry in
`packages/render-three/src/hallway-stub.ts` is `Mesh` + `MeshStandardMaterial` and is never
handed to physics; `apps/web/src/boot.ts` creates exactly one body — the player capsule
(`physics.world.createCharacter(PLAYER_ENTITY_ID, PLAYER_CHARACTER)`). There is no containment in
the product at all: the player free-falls (SMOKE-001 finding F-1, asserted in
`e2e/smoke.spec.ts:147-215`). Rapier's `applyMovementIntent` drives `setLinvel` directly, so even
the capsule's own motion is velocity control with no ground contact — D-412's "one physics body"
is currently a capsule falling through a floor it can see but not touch.

> **Corrected by PLY-002 (2026-12-20), because two sentences above were wrong where they were written.**
> `createCharacter` built a **dynamic** capsule, and there was no `KinematicCharacterController` anywhere in
> `packages/physics-rapier` — the controller this audit expected to find is the one PLY-002 added
> (`packages/physics-rapier/src/character-controller.ts`: one controller for the world, its figures read off
> `RapierPhysics.characterTuning`). `applyMovementIntent` no longer writes `setLinvel` either: it resolves the
> wish through `computeColliderMovement` → `setNextKinematicTranslation`, and grounded/velocity state lives on
> the adapter's `CharacterMotion`. What the paragraph got right is the reason it was written: F-1's free-fall
> is real history, ended by `WRLD-003`'s authored floors and closed by PLY-002's controller —
> `test/boot-rapier-physics.test.ts` now asserts fall-then-rest. See
> [`docs/packets/PLY-002.md`](../packets/PLY-002.md) findings P-1 and P-2.

**2.2 — The shipped framing has a sign bug, and nothing drives it.**
The two files that own the default view disagree about the sign of `pitch` and have never met in one
test. `apps/web/src/renderer-setup.ts:51-56` ships `DEFAULT_CHASE_CAMERA` with `pitch: -0.25`;
`packages/render-three/src/camera-rig.ts:10-15` documents the opposite convention ("positive looks
down at the scene from above") and `orbitPosition` (`:49-58`) computes `y = target.y + distance *
sin(pitch)`. At `distance: 6` that puts the eye below the level and `Math.max(y, MIN_CAMERA_HEIGHT)`
(`:29`) parks it 0.25 m above the floor plane, aimed *up* at the player's waist. The adapter's own
`DEFAULT_CAMERA_STATE` (`:36-42`) is `distance: 6, pitch: 0.25` — the positive value the rig wants —
and is never what the running game uses. `RNDR-004`'s Deliverable 0 exists to observe this before
anything is rewritten. `apps/web/src/renderer-setup.ts` re-describes the player transform into
`CameraState.target` every frame and initialises `yaw: 0`.
Beyond that the camera is inert: `grep` finds no `wheel`, `pointerdown` or `mousemove` handler in
`packages/render-three` or `apps/web`. `IRenderer` (`packages/shared/src/renderer.ts:224-241`)
offers exactly one camera surface — `setCameraState(state)` — and nothing calls it with a changed
yaw: `apps/web` pushes the whole frame's `CameraState` in, and `renderer-setup.ts` builds it with
`yaw: 0`. There is no camera *command* channel to send an orbit or a zoom through (`CameraCommand`
does not exist in the tree), and no ray method on `IRenderer` for the renderer's own scene
geometry (`IPhysics` has `raycast`, which is a different world). There is no follow spring (D-420),
no occlusion raycast (D-431) — the tree contains no camera-collision code of any kind, and no
head height for the orbit target (D-410). `CameraState` in `packages/shared/src/renderer.ts`
is five fields (`target`, `distance`, `yaw`, `pitch`, `fieldOfViewDeg`) with no preset, collision or
follow-stiffness field, and ARCHITECTURE §6 recorded why.

> **Corrected by `RNDR-004` on 2026-12-21 — superseded, kept because packets were drafted against it.** The camera half
> of that "there is none of it" no longer holds, and a packet that reads the paragraph as current goes looking for code
> that has since arrived. `CameraState` has carried the four optional D-727 fields since `ARCH-004`, and
> `packages/render-three` now owns the rest: `camera-rig.ts` is the preset table (`CAMERA_PRESETS`,
> `DEFAULT_CAMERA_PRESET_ID`, `cameraFrameFor`) plus the yaw wrap and the pitch/distance clamps, `camera-follow.ts` is
> the head-height follow spring (D-420), `occlusion.ts` is the arm clamp plus D-410's head height
> (`PLAYER_CAMERA_TARGET_OFFSET_Y`), and `camera-history.ts` is the newest-wins framing history the boot seam feeds. In
> `apps/web`, `DEFAULT_CHASE_CAMERA` is gone: `boot.ts` composes per-frame framings with `cameraFrameFor` through
> `renderer-setup.ts`, `dev-flags.ts` parses `?cam=` and `boot-camera.ts` resolves `?cam=` > saved preset > shipped
> default, so the framing boot picks reaches the renderer's camera instead of being overwritten by the next frame.
> What is still missing is the input side — nothing in `apps/web` sends a `CameraCommand` (`PLY-003`, order 9) — and
> there is still no scene for `raycastScene` to probe (`WRLD-004`, order 10). Gates and findings:
> `docs/packets/RNDR-004.md`.

**2.2b — And nothing drives the player either.**
`packages/input/src/index.ts` is 22 lines: `DEFAULT_BINDINGS` and a package name. It implements no
`IInput`, registers no listeners, and its own header records that no packet has ever owned it
("raised as change request CR-1 during scaffolding"). `packages/game-core/src/authorities/movement.ts`
is *waypoint maths for authorities* (CORE-002), not player movement — there is no player movement
system anywhere in the tree, and `IPhysics.applyMovementIntent` has no caller outside its own
implementation and tests. The read-back half of that contract is also missing: `IPhysics`
(`packages/shared/src/physics.ts:81-101`) has no `getTransform` / `getVelocity` / `status`, so
`apps/web/src/boot.ts:113-129` widens the interface locally — a workaround its own comment says was
"raised as" GRND-001b's change request and is still open (`docs/packets/CORE-001.md:362-364`). A
movement system inside `game-core` cannot import `@rbr2/physics-rapier` to read where the player
ended up, so that open request is a Wave 3 prerequisite, not a tidy-up: `ARCH-004` pays it.
`boot.ts` registers two systems on the fixed loop, heat and the cutscene
pause gate. This is why PAL-2 is the wave's longest pole rather than a tweak: the keyboard has
never been connected to anything.

**2.3 — The content pack is not the game's input.**
`apps/web/src/boot.ts` builds its renderer zones from a hard-coded `bootActiveZones(...)` (`:360`);
the only content the shell feeds anywhere is `SHIPPED_CUTSCENES` (through `main.ts`). The shipped
pack is small: `packages/content/json/manifest.json` declares two packs
(`core` → `zone.north_entrance`, `hallway` → `zone.hallway_north_1`) with `bootZoneId`
`zone.north_entrance`, those two zone records are the only ones in `json/zones/`, and they carry
bounds, connections and spawn points but **no geometry** — containment props simply do not exist yet,
and `packages/content/json/props/` holds two files whose records are interactables, not world
structure. And the character pipeline stops one file short of the screen: two glbs and two binders are
committed under `assets/characters/` (`char.roger`, `char.generic_hall_monitor`),
`httpCharacterAssetSource` is exported by `@rbr2/render-three`, and nothing in `apps/web` references
either.

---

## 3. The wave, at a glance

Three sub-waves, in this order, for the reason in **D-721**: the camera's quality depends on
walls existing, and both depend on the content pack being live. See `01_sequence.md` for build
order within each sub-wave.

| Sub-wave | Packets (build order per `01_sequence.md`, which is authoritative) | Satisfies |
|---|---|---|
| **3A — World + input** (orders 1–5) | `ARCH-004` the shared contract changes (camera command + optional scene ray + the physics read-back trio) · `WRLD-002` boot loads the content pack · `WRLD-001` collider bodies from prop records · `WRLD-003` containment props for the two shipped zones plus the validator rules · `INP-001` `@rbr2/input` becomes a real action layer | PAL-2, PAL-3, PAL-4 |
| **3B — Camera + player** (orders 6–10) | `PLY-002` grounded character controller (character-controller movement against the content colliders, step-up, slope limit) · `PLY-004` the first player movement system: actions + camera yaw → `MovementIntent`, plus facing · `RNDR-004` the renderer owns the camera — preset table, yaw/pitch/distance clamps, `raycastScene` occlusion pull-in, render-side follow spring, `?cam=` · `PLY-003` the orbit/zoom input half that sends those commands · `WRLD-004` north-entrance geometry built from prop records, so the hallway stub stops being the render path | PAL-2, PAL-3, PAL-4 |
| **3C — Handoff + proof** (orders 11–15) | `WRLD-005` serve `assets/characters/` from `publicDir` + the manifest ↔ record id tie · `RNDR-005` character visuals as children of the camera rig, with the capsule demoted to a named fallback · `PLY-005` `char.roger` on the player and `char.generic_hall_monitor` placed from content · `RNDR-006` the e2e visual smoke that fails if Roger vanishes · `CUT-002` the BUSTED overlay with the camera parked (order 15, the only packet allowed to lag) | PAL-1, PAL-2, PAL-5 |

`01_sequence.md` §§2–4 fix the order and the per-sub-wave exit gates; this table only shows which PAL
line each sub-wave buys. Where the two have ever disagreed, the sequence wins — see the
"Cross-document reconciliation at plan check-in" section of `00_decisions.md`.

**Not in Wave 3.** Pranks (`PRNK-001`), audio (`D-710`), NPC pathfinding and crowd movement
(`D-440`, `D-455` — `crowd` content stays data, validated but unanimated), the six canon zones that
have no zone record at all yet (`02:240` order), the minimap (`UI-003`), cel-shading (`D-712`), prop
*mesh* assets (`prop.schema.json` has `additionalProperties: false` and **no model or asset field of
any kind**, so Wave 3 prop geometry derives from `semanticTag` primitives; a `modelRef` field would be
a content-schema change and the schema is not Wave 3's to edit), and any second
`north_entrance`-sized zone.

---

## 4. Files in this directory

| File | Content |
|---|---|
| `README.md` | This file — the definition of playable, the blockers, the wave map. |
| `00_decisions.md` | **D-720 … D-739.** Canonical decisions this wave adds, and the D-4xx / D-2xx rules it re-asserts. |
| `01_sequence.md` | Sub-wave build order, per-sub-wave exit gates, verification commands, risks, handoff list. |
| `02_change_requests.md` | The three Architecture-owned asks `INP-001` left open at the close of 3A — one context change, one packet-text amendment, one confirmation — each with its evidence and proposed text. |

The packets are the work orders and carry their own acceptance tests; this directory decides
*what good looks like* and *in which order*, and it is the place a dispute gets settled.

---

## 5. Canonical decisions this wave honours (not invented here)

- **D-405** — *the player capsule is the render body; characters ride the camera rig; game-core
  never touches Three.js.* Wave 3 renders the *same* entity it simulates. `RNDR-005` attaches
  character visuals as children of the camera rig; it does not create a parallel visual-entity
  system.
- **D-204 / D-211** — *colliders come from content AABB extents, not hand-placed volumes; no
  invisible walls that contradict an open rail or a stair opening.* `WRLD-001` + `WRLD-003`.
- **D-401 / D-402 / D-403** — *over-the-shoulder default; wheel = zoom only; the mouse orbits
  the character, never the movement.* `RNDR-004` + `PLY-003`.
- **D-431 / D-434 / D-443** — *occluders are character bodies plus level collision; a blocked
  ray pulls the camera to the hit point; a short clear distance shortens the arm instead of
  teleporting the camera.* `RNDR-004`, against the new `raycastScene`.
- **D-420** — *the follow spring damps; it never lags.* Spring state stays render-side;
  `CameraState.target` remains the player's authoritative position — the contract field never
  becomes a smoothed lie.
- **D-708 / D-715** — *the sim is authoritative and ticks before render; the renderer is
  interpolating or idle, never blocked.* New gameplay systems register as fixed-loop systems
  (movement already is); nothing new runs from the frame callback except render-side work.
- **D-1006** — *unparseable state loads defaults.* Applies to `settings.cameraPreset` and to a
  character whose glb fails to load: the capsule stays on screen, the game boots.
- **D-412** — *one physics body, one set of colliders.* `PLY-002` may change how Rapier moves
  the character internally; it may not add a second body.
- **07 'Dependency rule'** — only `@rbr2/shared` is importable everywhere; only
  `@rbr2/render-three` imports `three`; `@rbr2/content` depends on nothing and must not learn
  that physics or render types exist.

