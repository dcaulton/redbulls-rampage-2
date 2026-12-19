# Workflow 3 — Sequence, gates, verification

One packet per branch, in this order. Each sub-wave ends with a gate that is a command plus one
manual check — if the gate is not green the next sub-wave does not start, because every later
packet's tests depend on the previous sub-wave's geometry being real.

Decision references (D-72x) are in `00_decisions.md`; PAL references in `README.md` §1.

---

## 1. Dependency graph

```mermaid
graph TD
  W2["Wave 2 done:<br/>charpipe glbs + binders,<br/>CharacterAssetLibrary, glTF path"]
  A004["ARCH-004<br/>shared: CameraCommand +<br/>raycastScene? + physics read-back"]
  W002["WRLD-002<br/>boot loads content pack"]
  W001["WRLD-001<br/>prop records to fixed colliders"]
  W003["WRLD-003<br/>stair / rail / gap containment"]
  I001["INP-001<br/>IInput keyboard + mouse adapter"]
  P002["PLY-002<br/>character controller:<br/>grounded, collider movement"]
  P004["PLY-004<br/>actions to MovementIntent,<br/>camera-yaw basis, facing"]
  R004["RNDR-004<br/>presets + occlusion + follow spring"]
  P003["PLY-003<br/>orbit + zoom input"]
  W004["WRLD-004<br/>content geometry replaces hallway stub"]
  W005["WRLD-005<br/>serve assets/characters"]
  R005["RNDR-005<br/>characters ride the camera rig"]
  P005["PLY-005<br/>roger + hall monitor from content"]
  R006["RNDR-006<br/>visual smoke e2e (PAL gate)"]

  W2 --> A004
  A004 --> W002 --> W001 --> W003 --> I001 --> P002 --> P004 --> R004 --> P003 --> W004
  W004 --> W005 --> R005 --> P005 --> R006
```

`ARCH-004` is first because it is the only packet that touches `packages/shared`, and the template
makes that an architecture packet with human approval (`docs/packets/TEMPLATE.md:46`, D-738).
`INP-001` sits at the end of 3A rather than the front: it is independent of the collider work, and
landing it after `WRLD-003` means the first time anyone presses `W` in a dev session there is a
floor under them — which is the difference between a debuggable first test and a capsule falling
into the void.

Linear on purpose: D-721 rejected parallelising this wave because the packets share three files
(`boot.ts`, `render-three.ts`, `north_entrance.json`), and parallel branches there produce merge
conflicts in exactly the lines that encode the decisions.

---

## 2. Sub-wave 3A — the world says no, and the keyboard means something

| Order | Packet | Owner | Delivers | PAL |
|---|---|---|---|---|
| 1 | `ARCH-004` | Architecture (shared) | `IRenderer.raycastScene?` (optional) and `sendCameraCommand(command)`; the new `CameraCommand` union (`yaw` / `pitch` / `zoom` / `setPreset`); `CameraState` gains `presetId`, `shoulderOffset`, `headHeight`, `followStiffness` (all optional); `IPhysics` gains `status` / `getTransform` / `getVelocity`, closing GRND-001b's open request (D-739); `MockRenderer` records camera commands | PAL-2, PAL-3 |
| 2 | `WRLD-002` | Architecture (shell) + Content | `SHIPPED_ZONES` / `SHIPPED_PROPS` / `SHIPPED_CHARACTERS`; a boot content stage; renderer zones from the pack; the hallway stub demoted to fallback with an overlay notice | PAL-4 |
| 3 | `WRLD-001` | Physics + Architecture | prop records to `RigidBodyDesc { kind: "fixed" }`; `semanticTag` carried through; body count readable on the overlay | PAL-3, PAL-4 |
| 4 | `WRLD-003` | Content + Physics | containment props for `zone.north_entrance` (floor slab, wall runs, rail, stair flights, sealed connection gaps) plus the validator rules that keep them honest | PAL-3 |
| 5 | `INP-001` | Input + Architecture (shell) | `@rbr2/input` implements `IInput`: keyboard bindings from `DEFAULT_BINDINGS`, `beginTick` edges, pointer/wheel forwarded as raw deltas; attached in boot and visible on the overlay | PAL-2 |

**Why this order.** Nothing else in the wave can be tested without bodies to test against, and
`WRLD-001`'s mapping is worthless if the boot path still cannot see a prop record. `WRLD-003` goes
before `INP-001` because the first keystroke should meet a floor. `INP-001` ends the sub-wave because
it is the only 3A packet with no dependency on geometry — it can slip right without moving anything.

**Exit gate 3A.**

```bash
pnpm content:validate                          # pack including the new containment props
pnpm test packages/physics-rapier packages/content packages/input
pnpm test:integration                          # test/boot-rapier-physics.test.ts: bodyCount > 1
pnpm lint && pnpm typecheck
```

Manual: `pnpm dev`, open `http://localhost:5173/?debug=1`, read the overlay's physics segment —
`bodies` must be at least the boot zone's collider-prop count (today it is `1`: the player only) —
and the `content-loaded` line must name the zone **and** a prop count and must not contain
`content package not yet loaded`. Then hold `W`: nothing walks yet (`PLY-004` is 3B), but the
overlay's input segment must show a non-zero `move` vector — the canonical action name, since
`DEFAULT_BINDINGS`' four direction keys collapse into `ActionValueMap.move`. The capsule may still
drift downward — the grounded state is `PLY-002`'s deliverable, and 3A does not pretend otherwise.

---

## 3. Sub-wave 3B — the player stands up and the camera behaves

| Order | Packet | Owner | Delivers | PAL |
|---|---|---|---|---|
| 6 | `PLY-002` | Physics | the character controller actually uses the colliders (`computeColliderMovement` → `setNextKinematicTranslation`); grounded state, step-up, slope limit; jump only from grounded | PAL-2, PAL-3 |
| 7 | `PLY-004` | Game core + Architecture (shell) | a player movement system: `IInput` actions + camera yaw → world-space `MovementIntent` → `applyMovementIntent`, registered on the fixed loop; character yaw follows movement, damped | PAL-2 |
| 8 | `RNDR-004` | Render | `over_shoulder` default with `shoulderOffset` + `headHeight`; 5-ray occlusion through `raycastScene` with pull-in; render-side follow spring; `?cam=` plus `settings.cameraPreset` | PAL-2, PAL-3 |
| 9 | `PLY-003` | Render + Input | LMB drag and pointer-lock drag send `yaw` / `pitch`; wheel sends `zoom` inside the preset clamp; nothing else sends camera commands | PAL-2 |
| 10 | `WRLD-004` | Content + Render | visible north-entrance geometry built from prop records; `hallway-stub` no longer the default render path; budget report inside `BACKEND_BUDGET_LIMITS` | PAL-4 |

**Why this order.** `PLY-002` first: a floating capsule makes every framing decision untestable, and
its grounded state is what the camera's head height and the jump gate assume. `PLY-004` next because
it is the first packet that makes the game *respond* — with a grounded controller under it, its
manual check is "he walks", not "a vector was produced". `RNDR-004` before `PLY-003` so the orbit
has a preset and a clamp to be measured against rather than a bare `yaw` accumulator. `WRLD-004`
last in the sub-wave because it is the packet most likely to surface a budget or geometry problem,
and by then the camera that has to look at it is already finished.

**Exit gate 3B — the first genuinely playable build.**

```bash
pnpm test packages/game-core packages/physics-rapier packages/render-three packages/input
pnpm test:integration && pnpm lint && pnpm typecheck
pnpm test:e2e                                  # existing smoke tests still pass, unchanged
```

Manual (the PAL-2 / PAL-3 walk, at `?debug=1`): hold `W` — he walks, and stops at the north wall
with player `Y` constant; circle the wall — it never passes between camera and player, the arm
shortens instead; scroll — distance clamps inside the preset; drag with the left button — yaw and
pitch change and the view never rolls; hold `W` while dragging — the character keeps walking the way
the camera is looking; press `Space` on the floor and again mid-air — one jump, then nothing.

---

## 4. Sub-wave 3C — Roger is on screen, and a test can see it

| Order | Packet | Owner | Delivers | PAL |
|---|---|---|---|---|
| 11 | `WRLD-005` | Content + Architecture | `assets/characters/` synced into `apps/web/public/assets/characters/`; `assets:validate` covers the served tree and the manifest ↔ record id tie | PAL-1, PAL-5 |
| 12 | `RNDR-005` | Render | character visuals as children of the camera rig (D-405); a `deps.characterAssetSource` seam in boot; capsule fallback named on the overlay | PAL-1 |
| 13 | `PLY-005` | Content + Render | `char.roger` bound to the player entity; `char.generic_hall_monitor` placed from content as a second entity through the same path | PAL-1, PAL-5 |
| 14 | `RNDR-006` | Testing | e2e visual smoke: character mounted, non-background pixels in the frame-centre box, wall-stop position assertion, orbit/zoom assertion, fallback named on the overlay | PAL-1…PAL-5 |
| 15 | `CUT-002` | Cutscene | `cutscene.pause_catch` — the BUSTED overlay with the camera parked; the pause gate already freezes physics and heat, this adds the camera park | PAL-2 (the view stops, it does not drift) |

**Why this order.** `WRLD-005` first: everything downstream fetches those bytes, and a 404
discovered at packet 13 costs a day. `RNDR-005` before `PLY-005` so a content record only ever
lands on a path already proven with a hand-built descriptor. `RNDR-006` dead last of the gated
chain — it is the only packet whose default state is failure, since it asserts a *visible* entity, and
writing it earlier only yields a skipped test. `CUT-002` is row 15 and deliberately sits outside the
§1 dependency graph: nothing in Wave 3 consumes it, it gates no other packet, and it is the one
packet allowed to lag its sub-wave's exit gate without stalling the wave.

**Exit gate 3C — the wave gate.**

```bash
pnpm test && pnpm test:integration && pnpm test:e2e
pnpm content:validate && pnpm assets:validate
pnpm lint && pnpm typecheck && pnpm build
```

Manual, the five PAL lines in one session at `?debug=1`: Roger is on screen at the first frame as
a biped, not a capsule · `W`/`A`/`S`/`D` walk and he turns to face the walk · the wheel zooms and
LMB orbits and nothing else moves the camera · walking into the north wall stops him and the
camera pulls in · the hall monitor stands where content says, and the overlay names both as
loaded character assets rather than fallback capsules.

---

## 5. Verification map

Which command proves which gate. A packet may not claim a PAL line its own acceptance tests do not
reach.

| Gate | Command / surface | Falsified by |
|---|---|---|
| PAL-1 see me | `pnpm test:e2e` (`RNDR-006` character-mounted + pixel probe) | removing the asset source, or the fallback engaging silently |
| PAL-2 move/watch | `pnpm test packages/input packages/game-core` (keys → intent, intent → camera-yaw basis) + `pnpm test:e2e` (orbit / zoom yaw-pitch-distance) + `PLY-004` facing tests | the movement basis reading pitch or roll; a second, undocumented path that sends `CameraCommand`s |
| PAL-3 in the room | `pnpm test:integration` (body count, walk-into-wall stops the player) + physics collider tests + `RNDR-006` wall-stop position | a bounds clamp reappearing in game-core or boot; a `decoration` prop turning solid |
| PAL-4 from content | `pnpm content:validate` + `boot.test.ts` content-stage assertions + zone-roots tests | boot falling back to the stub without saying so |
| PAL-5 second character | `PLY-005` tests (two entity ids, two asset ids) + `assets:validate` | the second character reusing the player's asset or being hand-placed in code |

Cross-cutting, run at the wave gate and in CI: `pnpm lint` (import-boundary rules: only
`@rbr2/shared` everywhere, `three` only in `render-three`, `@rbr2/content` imports nothing),
`pnpm typecheck`, `pnpm build`.

**R1 — "Colliders exist" is not "the player is contained".** `WRLD-001` can be green while the
player still walks through everything, because Rapier's `applyMovementIntent` writes velocity
directly and only `PLY-002` moves the character through the controller. Guard: `WRLD-001`'s
acceptance includes a `raycast` / `queryShape` hit against a created wall, and the walk-into-wall
test belongs to `PLY-002` in `test/boot-rapier-physics.test.ts`. Two different tests on purpose;
neither may mark the other done.

**R2 — Occlusion turning into camera tunnelling.** A naive "camera to the hit point" pull lets a
fast yaw swing put the camera inside the wall it just avoided. Guard: D-729's minimum arm, plus
`RNDR-004`'s test that swings yaw 180° in one frame against a wall 0.4 m away and asserts the
camera never ends up on the far side of a collider.

**R3 — Content geometry exploding the budget.** `WRLD-004` replaces a dozen stub boxes with dozens
of prop meshes; `packages/render-three/src/budgets.ts` has limits the stub never approached.
Guard: `WRLD-004` runs `checkBudget` / `formatBudgetViolations` in its own test and must land
inside `BACKEND_BUDGET_LIMITS`; if it cannot, the packet reduces authored props rather than raising
a limit — raising a limit is not Wave 3's to do.

**R4 — The pixel probe becoming a flaky screenshot diff.** Guard: `RNDR-006` asserts a *distinct
colour count inside the frame-centre box above a floor* against a known flat background, never a
pixel-exact image; it pins `?renderer=webgl2&quality=low` (D-736) and separately re-asserts the
WebGPU path reaches `reached: "loop-started"`, so the pinning cannot hide a regression there.

**R5 — Two owners in one file.** `boot.ts` is touched by `WRLD-002`, `PLY-002`, `PLY-004`,
`RNDR-005` and `PLY-005`. Guard: the linear order in §1, and each packet's diff restricted to its
own numbered stage in `boot.ts`'s existing comment structure (content stage, renderer mount,
physics stage, loop systems, frame callback).

---

## 6. Handed to Wave 4 (explicitly not done here)

1. `PRNK-001` — the prank executor exists in `packages/game-core/src/pranks/` with nothing to aim
   it at; it needs the interactable prompt path in UI and `interactable` semantic tags on props.
2. Crowd movement and NPC pathfinding (`D-440`, `D-455`): `crowd` zone content stays validated
   data after Wave 3; `PLY-005` places one static hall monitor and no more.
3. The cafeteria and the remaining canon zones (`02:240` order): `json/zones/` holds only
   `zone.north_entrance` and `zone.hallway_north_1` today, so every other zone in `05`'s list still
   needs a record, a zone pack, and the containment props `WRLD-003` establishes the rule for.
   Inter-floor travel (the glass walkway in particular) waits for a `floor 2` zone record to arrive
   at.
4. Prop *meshes*: `prop.schema.json` has `additionalProperties: false` and no model or asset field,
   so Wave 3 geometry derives from `semanticTag` primitives. A `modelRef` needs a schema change and
   its own packet.
5. `UI-003` minimap, `D-712` cel-shading, `D-710` audio, a save envelope version bump, and shader
   parity work across backends.


