# Workflow 3 — Decisions (D-720 … D-736)

New canonical decisions for this wave, in the numbering band Waves 1–2 left open (`D-719` and
below are taken; `D-8xx` is Wave 2's character band). Each decision has one line of rule, one
line of why, and one line of what it now costs — a decision nobody pays for is a preference.
Disputes about a packet resolve here, then in `docs/context/04_CAMERA.md` / `02_WORLD.md`, in
that order.

---

## Scope and order

**D-720 — Playable is a keyboard test, not a feature list.**
*Rule:* Wave 3 ships PAL-1…PAL-5 (`README.md` §1) and nothing else is allowed to grow inside it.
*Why:* Wave 2 proved the risk in this repo is pipelines that reach a green unit test and never
reach a screen. *Cost:* every Wave 3 packet names the PAL line it serves, and `RNDR-006` (an e2e
that would fail if Roger vanished) is mandatory, not optional polish.

**D-721 — Order: world → camera → character.**
*Rule:* 3A before 3B before 3C; within 3B, occlusion before orbit.
*Why:* every camera option is only correct once walls exist to occlude and to stop the player,
and the preset work rewrites the same pointer handlers the orbit work touches — the other way
round rewrites `render-three.ts` twice.
*Cost:* 3A is the least visible sub-wave and needs its own exit gate (`01_sequence.md` §2) so it
cannot become "two weeks, nothing to show".

**D-722 — One zone gets built: the north entrance, not the cafeteria.**
*Rule:* Wave 3 completes `zone.north_entrance` as content, plus containment-only neighbours. The
cafeteria stays authored data with no runtime presence.
*Why:* `02:240` puts the north entrance and corridor spine first, and PAL-3/PAL-4 are about
containment, which a hallway with rails and a stair tests better than a room of tables.
*Cost:* the cafeteria-style scene a reviewer may picture is Wave 4's. The prop vocabulary authored
here is shared, so nothing is thrown away.

---

## Physics and containment

**D-723 — Colliders are derived from prop records by the composition root.**
*Rule:* `apps/web` maps each prop record whose `semanticTag` is blockable — the enum `WRLD-001` adds
to `prop.schema.json` (`wall`, `floor`, `stair`, `rail`, `door`, `locker`, `furniture`, `glass`,
`sign`, `equipment`) — to `RigidBodyDesc { kind: "fixed", collider: { kind: "cuboid", halfExtents },
semanticTag }`. `bounds` in the shipped pack are **absolute world AABBs**, so `halfExtents` are half
the span and the body position is the bounds **centre**, which is not the record's `position`:
`position` is a ground point and the centre is mid-height (the north-entrance door record sits at
`y 0` with bounds spanning `y 0…2.6`). `@rbr2/content` never mentions physics;
`@rbr2/physics-rapier` never reads JSON.
*Why:* D-204 requires colliders come from content extents, and the package-boundary test is what
keeps that honest. *Cost:* props are axis-aligned boxes in Wave 3 — `yawRadians` is read by the
renderer and ignored by the collider mapping, so a rotated bookshelf collides as its bounding box,
and a bookshelf and a pillar share one shape language.

**D-724 — `"decoration"` never collides; `"trigger"` is not a blocker.**
*Rule:* `decoration` props are visual only. `trigger` props go on the future trigger-volume list,
not the collider list. The `semanticTag` is the only thing that decides whether a prop blocks
movement — `kind` (canon gameplay category) never does, because a `kind: "stairwell"` set piece can
be scenery while a `kind: "generic"` crate is a blocker. A prop with a blockable tag and no `bounds`
is a `content:validate` error, not something the runtime quietly filters.
*Why:* D-211's "no invisible walls" is a *content* rule, so enforcement belongs where a designer
sees it (`content:validate`), not in a runtime that silently drops their intent.
*Cost:* the validator gains a semantic-tag-aware rule (`WRLD-001` adds the tag, `WRLD-003` adds the
rules) and the content pack is fixed in the same commit that lands them.

**D-725 — Nobody outside physics writes a player position.**
*Rule:* no system, in `packages/game-core` or `apps/web`, computes or clamps the player's
coordinates. The new movement system (§D-737's consumer) reads actions, builds a world-space
`MovementIntent`, and hands it to `IPhysicsWorld.applyMovementIntent`; where the character ends up
is `physics.readTransform`'s answer, read back once per tick. Any bounds test in game-core or boot
is a bug to be deleted on sight.
*Why:* there is nothing to delete today — `packages/game-core/src/authorities/movement.ts` is
CORE-002's waypoint maths for *authorities*, and no player movement exists — so the rule is stated
as the constraint on the code being written. A rectangle clamp would be D-211's invisible wall, and
it would silently defeat every collider test written after it.
*Cost:* movement is tested against a fake world that can *refuse* a move (`PLY-002`), because
game-core's guarantee becomes "I asked", not "I placed".

---

## Camera

**D-726 — The shipped default is `over_shoulder`; the other three presets are data.**
*Rule:* camera presets are named data in `packages/render-three/src/camera-rig.ts` —
`over_shoulder` (default), `classic`, `close`, `wide` — with `shoulderOffset` and `headHeight` as
preset fields. `?cam=<name>` selects one and the choice round-trips through
`settings.cameraPreset` in the existing v1 save envelope (additive optional field, no version
bump).
*Why:* D-401 and D-402 are the spec; D-406 forbids a settings menu and D-407 allows a dev-only
switch. *Cost:* `CameraState` grows optional fields (D-727) and `docs/ARCHITECTURE.md`'s
debug-handle section has to document `?cam=`.

**D-727 — `CameraState` grows four optional fields; nothing camera-like moves into game-core.**
*Rule:* `CameraState` gains `presetId?: CameraPresetId`, `shoulderOffset?: Vector3`,
`headHeight?: number`, `followStiffness?: number`. Preset *selection*, occlusion *resolution* and
the follow spring all live render-side. `packages/shared` stays types-only.
*Why:* ARCHITECTURE §6 deferred camera collision because `IRenderer` had no ray method — the fix
is the missing method (D-728), not a new per-frame vector through the composition root, which
would turn `boot.ts` into a camera system. `presetId` belongs to the set for the same reason
`CameraPresetId` does (D-738): `CameraCommand.setPreset` and `settings.cameraPreset` already carry
that closed union, so a renderer asked "which preset are you in?" would otherwise answer with a
number that is nowhere on the contract.
*Cost:* that type is a contract; a later packet wanting a fifth field edits the same place rather
than routing around it. All four are optional, which is what keeps `MockRenderer`, both apps and
every existing `CameraState` literal compiling untouched (`ARCH-004`'s acceptance bar).

**D-728 — `IRenderer` gains an optional `raycastScene`.**
*Rule:* `raycastScene?(origin, dir, maxDistance, filter?) → RayHit | null` joins `IRenderer`
(`packages/shared/src/renderer.ts`) as an **optional** method, mirroring the shape of
`IPhysics.raycast` (`packages/shared/src/physics.ts:94`) and reusing `RayHit` / `QueryFilter`. The
Three.js implementation raycasts the scene graph the renderer itself built. A renderer that does not
implement it is a renderer with no camera occlusion: `RNDR-004` must then run the preset at full arm
and print `occlusion: unavailable` on the debug overlay rather than guess.
*Why:* the renderer owns the scene graph, so the renderer answers scene questions — this is the
deferral ARCHITECTURE §6 recorded, now paid. It is optional for the same reason `onDeviceLost?`
is: `packages/testing`'s `MockRenderer` and every hand-rolled fake should not have to fake a scene
graph to keep compiling, and "no ray capability" is a real, reportable state rather than an error.
*Cost:* the camera test needs a stub raycaster instead of a hand-fed wall list, and the occlusion
tests must cover the "renderer cannot ray" branch as well as the "wall is close" branch.

**D-729 — Occlusion policy: any hit is a block, distance decides the arm.**
*Rule:* the camera casts 5 rays (target plus four shoulder-offset samples). A hit on a character
body or a zone collider shortens the arm to `hit.distance − 0.25`, floored at `0.6 m`; the camera
never passes through an occluder and never renders through one. The filter excludes `trigger`,
`nav`, `crowd_spawn` and `decoration`.
*Why:* D-431 / D-434 / D-443 in one sentence; the exclusions are what stop a crowd marker from
pushing the camera into a wall. *Cost:* five raycasts per rendered frame is real work, so
`RNDR-004` carries a profiled budget (≤ 0.05 ms/frame) and drops to one ray on the `low` tier.

**D-730 — The mouse orbits; the wheel zooms; nothing else moves the camera.**
*Rule:* left-button drag (and pointer-lock drag) changes yaw and pitch; the wheel changes distance
within the preset's clamp; the character's facing follows yaw, never the mouse. The events are
captured in `apps/web`'s input layer and translated into `CameraCommand`s — the renderer stays
policy-free and keeps only the clamps.
*Why:* D-402 and D-403, verbatim. *Cost:* this is net-new plumbing, not a re-bind. Nothing in the
tree drives the camera today (README §2.2): `CameraCommand` does not exist, `IRenderer` has no
camera-command channel at all, and `setCameraState` is fed a state whose yaw is never changed. So
`ARCH-004` creates the `CameraCommand` union (`yaw` / `pitch` / `zoom` / `setPreset`) and a required
`sendCameraCommand(command)` on `IRenderer`, `PLY-003` produces the commands, and `RNDR-004` is the
only place that interprets them.

**D-731 — Movement basis is camera yaw, with no pitch and no roll.**
*Rule:* `MovementIntent.wishDirection` stays a **world-space** vector; the player movement system
built by `PLY-004` computes it from the camera-yaw basis it is handed. `packages/input` keeps
emitting actions and raw mouse deltas and stays camera-agnostic.
*Why:* 07's dependency rule plus D-403's "mouse controls the camera only" — if input applied the
basis, input would own a camera opinion.
*Cost:* game-core needs camera yaw as *data*, read back from the renderer by the composition root
once per tick (`PLY-004`). It is a pull, never a push into the sim, and it is the only new
sim-side input in Wave 3.

**D-732 — The follow spring is render-side and damps toward the player.**
*Rule:* a critically-damped spring on the orbit target, stiffness from the preset
(`followStiffness`), evaluated in `IRenderer.update(frame)` from `frame.tick` / `frame.alpha`.
`CameraState.target` remains the player's authoritative position.
*Why:* D-420 ("damps, never lags") plus D-715 (render interpolates): a pre-smoothed *target*
passed in from boot would put render state inside the sim contract and make the e2e camera
assertions timing-dependent.
*Cost:* the renderer keeps per-entity spring state, so `removeEntity` must clear it — that leak is
a `RNDR-004` test, not a TODO.

---

## Content as the game's input

**D-733 — Boot loads the content pack; the hand-built zone becomes the fallback.**
*Rule:* `@rbr2/content` exports typed pack accessors (`SHIPPED_ZONES`, `SHIPPED_PROPS`,
`SHIPPED_CHARACTERS`) the same way it already exports `SHIPPED_CUTSCENES`, and `boot()` takes
zone/prop/character records through `deps` instead of calling `bootActiveZones()`.
`buildHallwayMainStub()` stays exactly where it is and is used only when the pack yields no zone
for the save's `currentZoneId` — and then it says so on the debug overlay.
*Why:* CONTENT-001's premise is that content is the game's input. A boot path that can never see
content is how a pack full of records produces an empty hallway.
*Cost:* `boot.ts` gains a content stage and `boot.test.ts` gains the "pack missing → stub +
notice" case; the `content-loaded` line stops lying about the pack not being loaded.

**D-734 — Content ids are the runtime ids, all the way down.**
*Rule:* a prop record's `prop.*` id is its physics body id **and** its render entity id; a
character record's `char.*` id is its render entity id and its asset id (`assets/characters/<stem>/`);
the `semanticTag` on the record is what reaches `RigidBodyDesc.semanticTag`. No second namespace.
*Why:* PAL-3 and PAL-5 are both "prove the plumbing is real" gates, and a mapping table between
content ids and runtime ids is exactly the place a fake pass is born.
*Cost:* content ids can never be renamed without a migration ("changing IDs is a breaking content
change", 07) — accepted; and both `assets/characters/manifest.json` and the character records must
stay in step, which `WRLD-005` asserts with a test rather than by eye.

**D-735 — Characters ride the camera rig; the capsule is the fallback, not the player.**
*Rule:* a character visual is a child of the camera-rig node for its entity, positioned at the
interpolated player position minus the rig's own translation, so it stays in frame by
construction (D-405). When a glb or binder is missing, fails to parse, or crosses the instance
ceiling, the primitive descriptor renders instead and the debug overlay names the entity.
*Why:* D-405 chose this so the character is always readable; a world-space second entity would
put the player's own visibility back at the mercy of occlusion and of the animation clock.
*Cost:* the glb tree has to be *served* (D-736), and `apps/web` grows one asset-source seam
(`deps.characterAssetSource`) so a test can drive both the success and the fallback path.

**D-736 — Character assets are served from `publicDir`; the e2e camera gate runs WebGL2.**
*Rule:* the committed `assets/characters/` tree is copied into `apps/web/public/assets/characters/`
by a small script owned by `WRLD-005` (no symlink, because CI checkouts differ), and
`httpCharacterAssetSource({ baseUrl: "/assets/characters" })` is the only production source. e2e
camera and visual assertions pin `?renderer=webgl2&quality=low` so a driver difference cannot flip
the gate; the WebGPU path stays covered by the boot/loop tests that already exist.
*Why:* Wave 2's whole gap was "the bytes exist and nothing fetches them"; a second gap of "the
bytes exist and the dev server does not serve them" is unacceptable. Fixing the tier for the
camera gate keeps `RNDR-006` about gameplay visibility rather than GPU vendors.
*Cost:* one more asset directory in the build, one `predev`-style sync step to keep it honest, and
a `RNDR-006` test that must also assert the WebGPU boot path still reaches
`reached: "loop-started"` so the pinning cannot hide a regression there.

---

## Input and contracts (added while drafting the packets)

**D-737 — `@rbr2/input` becomes the only place a DOM event is read, and it emits actions.**
*Rule:* `packages/input` (workstream 12, `08:78` — owned by no packet until now) gains a keyboard
and mouse adapter implementing `IInput` (`packages/shared/src/input.ts:69-83`) against the
`DEFAULT_BINDINGS` already in the file: WASD and arrow keys, `Space` jump, `E` interact, `F` prank,
`Shift` vault, `Escape` pause. Held state is polled with `held(action)` and press/release edges are
resolved in `beginTick()`. Pointer movement is reported through the **canonical `look` action**, whose
value type is already a pixel-delta `Vector3` (`packages/shared/src/input.ts:50-65`) — the camera
handler in `apps/web` reads `value("look")` once per tick and turns it into `CameraCommand`s
(D-730). The wheel has no action in `ALL_INPUT_ACTIONS`, and `ARCH-004` deliberately does not add one
(adding a key to `ActionValueMap` would break every hand-written action map in the repo for a
non-gameplay concern), so the adapter exposes the wheel through a concrete-class accessor
(`wheelDelta()`), and the camera handler is the only consumer. Systems keep consuming actions, never
key codes (07).
*Why:* PAL-2 is impossible without this, and every alternative is worse: keyboard listeners in
`boot.ts` would make the composition root an input driver and leave the mapping untestable, and
`packages/testing`'s `MockInput` already proves the seam game-core wants. Game-core's movement system
takes `IInput` as an injected port, so `PLY-004`'s tests script keys with `MockInput` and never touch
a DOM.
*Cost:* this is the first packet in the Input workstream, so `packages/input/**` joins
`ADMITTED_ROOT_EXPORTS` / the workspace import lists the same way `@rbr2/cutscene` did, and the
`CR-1` note in the package header is retired. `DEFAULT_BINDINGS`' keys are not `InputAction` names
(`move_forward` / `move_left` / `move_back` / `move_right` collapse into the one `move` vector), so
the adapter owns that collapse and the tests assert it. Pointer-lock is a browser permission surface,
so the mouse half is tested with synthetic events, not a real lock.

**D-738 — Every `packages/shared` change Wave 3 needs ships as one Architecture packet.**
*Rule:* `IRenderer`'s additions — the optional `raycastScene` (D-728), the new
`sendCameraCommand(command)` with its new `CameraCommand` union (D-730), the optional `CameraState`
fields (D-727) — and `IPhysics`'s read-back trio (D-739) are one packet, `ARCH-004`, landed before
any packet that consumes any of them. All additive: nothing is renamed or removed, so no save or
replay format changes.
*Why:* the packet template makes a `packages/shared` change "architecture packet + human approval"
(`docs/packets/TEMPLATE.md:46`). Splitting it would ask for that approval three times for one
subsystem and let `PLY-003`, `RNDR-004` and `PLY-004` drift on the same type.
*Cost:* `ARCH-004` sits at the head of the critical path and needs a human sign-off before
implementation starts; `packages/testing`'s `MockRenderer` gains `sendCameraCommand` (recording the
commands it receives, which is what `PLY-003`'s tests will read) in the same PR.

**D-739 — `IPhysics` grows the read-back trio, closing GRND-001b's open request.**
*Rule:* `IPhysics` (`packages/shared/src/physics.ts:81-101`) gains `status(): PhysicsStatus`,
`getTransform(id): Transform` and `getVelocity(id): Vector3`. Both shipped adapters already answer
all three (`RapierPhysics.status` / `.getTransform` at
`packages/physics-rapier/src/rapier-physics.ts:191` and `:286`, plus `MockPhysics`), so this is
catching an interface up to its implementations, not new behaviour. `apps/web`'s local widening —
`export type PhysicsWorld = IPhysics & { … }` at `apps/web/src/boot.ts:125-129`, whose own comment
says the members are "deliberately absent from `IPhysics`" and defers the shared edit to GRND-001b —
collapses to a one-line alias in the same PR.
*Why:* `PLY-004`'s movement system lives in `packages/game-core`, and 07's boundary rules mean
`game-core` may not import `@rbr2/physics-rapier` to find out where its character ended up. Without
the trio on the interface there is no legal way for the system that *asks* to read what *happened*,
which is the half of D-725 that makes "I asked, not I placed" testable at all. The request has been
open since GRND-001b (`docs/packets/CORE-001.md:362-364`); Wave 3 is the first wave that cannot work
around it.
*Cost:* every hand-rolled physics double in the repo gains three methods (`ARCH-004` owns that
ripple); `PhysicsStatus`'s doc-comment (`packages/shared/src/physics.ts:102`, "Helper for debug
overlay and tests") and `boot.ts:116-118`, which reads that comment as "not contract", both have to
be rewritten, since it is now contract.
*Rejected alternative:* keep the boot-local intersection and pass `PhysicsWorld` into game-core —
that puts an `apps/web` type in the middle of the simulation layer, which is the dependency
inversion the whole architecture exists to prevent.


---

## Corrections made to this file while drafting packets

Three decisions were written against a wrong reading of the tree or of each other and have been
rewritten in place. They are recorded here rather than silently edited, because packet acceptance
criteria were drafted from the first version.

1. **D-725** previously asserted a "hallway-bounds clamp" inside
   `packages/game-core/src/authorities/movement.ts`. There is no such clamp: that file is CORE-002's
   waypoint maths for *authorities*, and the tree contains **no player movement system at all** —
   `@rbr2/input` implements no `IInput`, and `applyMovementIntent` has no caller. D-725 is now a
   rule about the code being written, and the work that gap requires is a new packet, `INP-001`,
   plus `PLY-004`'s movement system.
2. **D-730** previously said "`PLY-003` asserts the old mouse-look binding is *gone*". There is no
   mouse-look binding: no pointer or wheel handler exists in `packages/render-three` or `apps/web`,
   and `CameraCommand` does not exist in the tree at all. `PLY-003` therefore *adds* orbit and zoom,
   and depends on `ARCH-004` for the commands it needs.
3. **D-727** said "three optional fields" and omitted `presetId`, while `ARCH-004`,
   `01_sequence.md` §2 row 1 and `RNDR-004` were all drafted against four. Settled at four
   (2026-12-19, before this plan was committed) because `ARCH-004` is the packet that edits
   `packages/shared` and its contract section is unambiguous. `RNDR-004` Notes 6 carried this as an
   open question and is now answered; if the architecture owner reverses it at `ARCH-004` approval
   time, `CameraState` drops `presetId`, `cameraFrameFor` keeps the id private to `render-three`,
   and preset identity lives only in `CameraCommand.setPreset` — nothing else in the wave moves.

No other decision changed. The wave's shape — world, then camera, then characters — was not
affected, and PAL-2 got bigger rather than smaller.

---

## Cross-document reconciliation at plan check-in (2026-12-19)

The packets were rewritten after `README.md` and `PACKETS.md` were first drafted, and the three
stopped agreeing about which packet does what. `01_sequence.md`'s order tables and the packet files
in `docs/packets/` are authoritative; the following was corrected in the plan docs themselves, here
rather than deferred to an implementation PR, because an implementer who reads the wrong document
first builds the wrong packet.

1. **`README.md` §3's sub-wave 3B/3C rows** described the pre-rewrite split — `RNDR-004` as "prop
   records become `RenderEntity` props" and the occlusion ray under `RNDR-005`. They now match
   `01_sequence.md` §§2-4: `RNDR-004` is presets + clamps + occlusion + follow spring, `RNDR-005` is
   characters under the camera rig, and `RNDR-005`/`PLY-005`/`RNDR-006` are 3C, not 3B.
2. **`README.md` §2.2's two camera claims about `main`** were wrong. `DEFAULT_CAMERA_STATE` is
   `distance: 6, pitch: 0.25` (`packages/render-three/src/camera-rig.ts:36-42`), not "7.2 / 0.30";
   and `cameraCollisionClear` does not exist anywhere in the tree (grep: no match in any `.ts` file),
   so occlusion starts from zero rather than from dead code. §2.2 now names the real defect — the
   `-0.25` in `apps/web/src/renderer-setup.ts`'s `DEFAULT_CHASE_CAMERA` fighting the rig's documented
   positive-pitch-looks-down convention.
3. **`PACKETS.md`'s Wave 3 table** listed three packets as drafted-elsewhere or "not yet written" when
   they are drafted (`RNDR-004` and `PLY-004` as "not yet written", `PLY-002` as "written after W3-0/1/2
   land"), carried the stale titles `RNDR-004` ("prop records → `RenderEntity`"),
   `RNDR-005`/`PLY-005`/`RNDR-006`/`WRLD-004`/`WRLD-005`, quoted "D-702…D-739" for a band that
   starts at D-720, and described `INP-001` and `RNDR-004` as running alongside the critical path —
   which D-721 rejects outright. Rebuilt to the `01_sequence.md` orders.
4. **`WRLD-003.md`'s Workstream section** said "sub-wave 3B, order 7" while its own Status said 3A
   order 4, which is what the sequence says. The Workstream line was the stale one.
5. **`CUT-002` had no row in `01_sequence.md`** despite appearing in the wave map and the tracker. It
   is now 3C order 15, explicitly off the §1 dependency graph, because it gates nothing and is the
   one Wave 3 packet allowed to lag its sub-wave's exit gate.
6. **`01_sequence.md`'s section numbering** skipped §6; the Wave 4 handoff list is §6.
7. **Flagged, not decided:** the pre-rewrite plan gave `WRLD-004` **zone transitions in both directions**
   and the **`player.transform` handoff** from shell to game-core. Neither appears in any Wave 3 row or in
   the §6 Wave 4 handoff list of `01_sequence.md`, and no Wave 3 packet changes `bootActiveZones`
   (`apps/web/src/renderer-setup.ts:38-44`), which still hands the renderer exactly one zone at weight 1. So
   as planned the wave never moves the player across a zone boundary — which may be intentional (3C's gate is
   one character in one zone) or an omission. This check-in records the gap rather than closing it: the wave
   owner either names the packet that owns them or writes the non-goal down. The `PACKETS.md` Wave 3 table
   carries the same flag.




