# TASK PACKET: CHAR-005 — Stance or simple animation on glTF

## Packet ID
CHAR-005

## Workstream
Stream B

## Objective
Player and authority glTF show a readable stance or simple animation state.

## Owned files / paths
- `packages/render-three/src/gltf-character.ts` or the animation module
- `apps/web/src/renderer-setup.ts` (stance/anim call site only)
- `docs/packets/CHAR-005.md`
- `PACKETS.md` (this row)

## No-touch files / paths
- `assets/characters/**`
- Stream A files
- `packages/content/**`
- `packages/shared/**`

## Context docs to read
- `docs/ws8/01_sequence.md` (CHAR-005 section)
- `docs/packets/VIS-001.md`
- `docs/context/02_CHARACTERS.md`

## Canon references
- D-804 (prior wave), D-904

## Contracts consumed
- Existing stance on render entity
- Character asset source

## Contracts produced or changed
- None in shared.

## Content IDs touched
- Reads existing character records. No edits.

## Exit gate
Stance or movement change produces a visible difference on the glTF.

## Falsifier
Stance changes in data; drawn mesh identical.

## Where the line sat before this row

`PLY-007` already carried the stance across the seam: `boot.ts` reads `lastIntent()?.crouch`, re-describes it onto the
player's `RenderEntity` (`boot.ts:2877` → `apps/web/src/renderer-setup.ts:164`, `:283`), `entity-visuals.ts:194` records
it, `placeTransform` hands it to `CharacterLocomotion.apply` (`render-three.ts:1238`), and `stepGait` bends the body to
`tuning.crouchPose`. `animation.test.ts`'s S-1…S-6 prove every one of those hops **in angles**.

What none of them could prove is this packet's falsifier, because the rigs make angles insufficient. The committed
`biped_v1` chains are rigid node chains — `gltf-character.ts:778-788` reads authored node translations straight off the
file and nothing scales or translates them, and no clip of any kind is shipped (`02_CHARACTERS.md:196` states the rule;
`gltf-character.ts:859` is the code's version of it). Bending eleven joints leaves the crown of the head at the height
the asset was modelled at, so a crouched roger was a hunch, not a shorter body, and `02_CHARACTERS.md:220`'s "crouch
reads as a bend, not a size change" was true of the game only in the weak sense that nothing else changed either.

## What shipped

Presentation-side, inside the packet's "or the animation module" clause. Three files, no contract, no asset, no sim:

- **`packages/render-three/src/animation/tuning.ts` (+26)** — `crouchSilhouetteYScale: 0.72`, with the note that carries
  the why (rigid chains, no clips, and AD-10's ban on the alternative: a dropped pelvis is both an authored-geometry
  change and the pose `PLY-007`/`ANIM-002` are tuned without). `0.72 ×` roger's built 1.755 m is a 1.26 m crown — under
  a hallway doorframe rather than hunched inside it.
- **`packages/render-three/src/animation/locomotion.ts` (+52)** — exported `stanceSilhouetteYScale(stanceBlend, tuning)`:
  `1` standing, the tuned figure at a saturated crouch, linear in between, clamped to `[0, 1]`, and answering `NaN` with
  "standing" like every other guard in the file. Per-instance `baseScaleY` is captured in `entryFor`, on the frame the
  rig is first bound — before the driver has ever written the channel — so the multiplier composes with whatever the
  loader or a caller's authored height already put on the instance. The write itself is one line after `applyPose`:
  `root.scale.y = baseScaleY * stanceSilhouetteYScale(entry.gait.stanceBlend, tuning)`.
- **`packages/render-three/src/animation/animation.test.ts` (+389/−3)** — the nine `C-*` gates below.

Two properties are load-bearing and both are gated rather than asserted in prose. **Standing is exactly ×1**, so every
transform the renderer produced before this row is bit-identical after it (`C-5`, `C-6`, and the pre-existing S-5/S-6
still passing). **Only `scale.y` is ever written**: `scale.x`/`scale.z` keep the value they arrived with, because
scaling width is the bug (a crouched body with pinch-shoulders), not a detail (`C-2`, `C-4`, `C-7`).

The cue is labelled for what it is — a silhouette scale on the instance, not a crouch clip. `docs/context/02`'s "no
runtime limb retargeting" line still holds; this scales an object, not a rig.

## Cases added, and what each exists to catch

| Gate | Exists to catch |
| --- | --- |
| `C-1` | The packet's falsifier: two bodies, one clock, one identical world transform, differing only in the stance argument. The crouched drawing reads the authored `CROUCH` pitches joint by joint (through `semanticPitches`, so the signs come from `joints.ts` and not from a fixture), **and** every joint sits > 0.05 rad from the standing body's — three degrees on screen, the visible gap rather than the authored number, which is why the forearm's `elbowFlexRad` bookkeeping cannot hide in it — **and** its root `scale.y` is below the standing root's exact `1`, with every quaternion finite and `stats().animated` 2. A renderer that kept the angles and dropped the height fails the third line; a driver that bent nothing fails the first two. |
| `C-2` | The shortening itself, measured as world-space spread between the lowest and highest joint rather than as `scale.y` restated: the crouched body is at least a fifth shorter and not flat on the floor (0.35× floor — a body that vanished would read as a bug, not a stance), and `scale.x`/`scale.z` are exactly `1`, because scaling width is the bug (a crouched body with pinch-shoulders), not a detail. |
| `C-3` | The silhouette and the pose being one eased blend: over 300 frames the drawn `scale.y` equals `stanceSilhouetteYScale(state.stanceBlend)` to 12 decimals — the same blend `stepGait` runs on a state object in lockstep, with the harness's frame-0 delta matching the driver's — never sinking faster than the frame before, arriving on the tuned figure with no overshoot. The guard against a crouch that snaps to height while the bend eases in. |
| `C-4` | Collateral damage, in both directions. Bone positions still equal the authored offsets one for one — WS4 AD-10 stays honoured, no pelvis compensation, no dropped hip — and the instance transform is still the renderer's: `placeVisual` owns position and facing, and the driver took only the vertical scale. |
| `C-5` | `baseScaleY`: bodies that arrive at `scale.y` 1.5 and 1.0 stand at `[1, 1.5, 1]` and `[1, 1, 1]` (a standing body keeps its pre-CHAR-005 transform bit for bit), crouch to their own fraction of their own height, and ignore a third party that writes `scale.y = 4` behind the driver's back — the authored scale is read once, at bind, so CRWD-003's per-member heights survive the stance instead of being flattened to 1. |
| `C-6` | The no-stance path: `apply` called with two arguments, as every pre-`PLY-007` caller does, keeps the drawing — height exactly `[1, 1, 1]` and all eleven quaternions identical to a body explicitly told to stand, compared component by component (`angleTo` returns a few ten-millionths of a radian for two identical quaternions, so an exact-zero test here would be testing `acos`). |
| `C-7` | Props and placeholder boxes: an unrigged `hallway.crate` answers `false` for four crouch frames and keeps its authored non-uniform `[1, 3, 1]` — a character's crouch must never become a squash of the furniture, and `CharacterJointRig.bind` answering `null` is the only guard the height channel needs. |
| `C-8` | `stanceSilhouetteYScale` on the interval — endpoints, midpoint, out-of-range clamps, `NaN`, and a custom tuning — which is the only channel in this file that can make a character invisible if it answers wrong. |
| `C-9` | The seam this packet consumes and does not own: a real `ThreeRenderer`, two entities, one authored with `stance: "crouch"` in its `RenderEntity` and one without, driven only through the renderer's own `update()`. The crouched entity's placed object reaches ×0.72, its sibling stays at 1, `stats().animated` is 2. Everything above this row could pass with the renderer still dropping the field; this is the one that cannot. |

## Deviations from the packet, and why

`git diff --name-only main...HEAD` for this row returns five files: three code, two paperwork.

- The packet's owned path for the behaviour is `packages/render-three/src/gltf-character.ts` **"or the animation
  module"** — and the animation module is what changed: `animation/tuning.ts` and `animation/locomotion.ts`.
  `gltf-character.ts` is an empty diff on purpose: it builds the node chain from authored translations
  (`gltf-character.ts:778-788`) and scaling or offsetting anything there would be an asset decision wearing a
  renderer's clothes. `animation/index.ts` did not need the new symbol either — `locomotion.ts` is already
  re-exported whole, which is how `stanceSilhouetteYScale` reaches the test file.
- `animation/animation.test.ts` is not named on the packet line. It is where every other stance gate in this package
  already lives (`S-1`…`S-6`), and the packet's DoD asks for tests that answer its own falsifier.
- `apps/web/src/renderer-setup.ts` is owned "stance/anim call site only" and was **not** edited, because the seam
  already carries the field: `playerRenderEntity(…, stance)` (`renderer-setup.ts:161-179`) and
  `playerCharacterRenderEntity` (`:283`, `:300`) re-describe it every frame from `boot.ts:2881`, which reads
  `playerMovement.lastIntent()?.crouch`. Nothing in this row's diff is needed for the shipped page to answer a crouch,
  and `C-9` is the gate that says so rather than a sentence saying so.
- The visible cue is a **silhouette scale**, not a clip or a per-joint crouch. Three constraints meet here: the packet
  forbids touching `assets/characters/**` (and `02_CHARACTERS.md:196` forbids shipping clips), WS4 **AD-10** rules out
  the alternative of dropping a pelvis (`ply_crouch_pose` was removed as sim-side compensation, and `02_CHARACTERS.md:220`
  is explicit that the pose carries no hip offset), and the exit gate still demands a difference a viewer can see.
  Scaling the instance root in `y` is the one channel that satisfies all three. It is named and commented as what it
  is, so the day a rig ships with a real crouch clip, the line to delete is one assignment and one tuning field.
- The test file reaches two private windows — `ThreeRenderer`'s `locomotion`/`entities` (the same cast
  `render-three.test.ts` V-4/V-5/V-9 already use) and `CharacterLocomotion`'s private `nonRigs` set. The second is not
  cosmetic: the renderer classifies every created object the frame it is created, and `C-9`'s fixture is a bare
  `Object3D` whose rig nodes arrive afterwards, so the driver has already decided it is not a rig. The test asserts
  that the stale verdict exists (`the fixture is classed before its rig arrives`) and then lifts exactly that verdict,
  so a future renderer that re-checks classification cannot keep passing this gate by accident.

**Deliberately untouched, though the brief or the workflow mentions them:** `packages/shared/**` (no contract change —
`RenderEntity.stance` and `CharacterStance` already exist), `packages/sim/**` and `packages/game-core/**` (the stance
decision is PLY-007's and unchanged), `packages/content/**`, `assets/characters/**` and its schemas (no clip, no pose
table, no new record), `docs/context/**` (never edited), and `docs/packets/LOG.md` — following the precedent RNDR-009
recorded, where the recent wave-8 rows each shipped as a packet file plus a tracker row without opening a new
`LOG.md` section.

## Verification record (2027-01-01 — `node v24.24.0` unpacked to `/tmp/node24`, `pnpm` 12.29.0 from `~/.local/share/pnpm/bin`)

Every row is a repository script line or the root `vitest` config invoked directly on the packet's own paths, run on
this branch's tree with the working tree otherwise clean. Shell captures on this box remain unreliable, so each gate
below was redirected to `/tmp` and read back; the counts quoted are the ones in those captures.

| Gate | Command | Result |
| --- | --- | --- |
| Focused unit — the packet's file | `vitest run --config vitest.config.ts packages/render-three/src/animation/animation.test.ts` | **39 passed / 39 total**, 0 failures — the file's standing cases plus this row's nine `C-*`; no pre-existing assertion edited |
| Focused package | `vitest run --config vitest.config.ts packages/render-three` | **22 files / 531 tests**, 0 failures — RNDR-009's 22 / 522 plus this row's nine, nothing else moved |
| Full unit | `pnpm test` (`vitest run --config vitest.config.ts`) | exit **0** — **101 files / 2,477 tests / 0 failures** — RNDR-009's 101 / 2,468 plus nine, no other case changed count |
| Integration | `pnpm test:integration` | **27 files / 182 tests**, exit **0** — the same 27 files RNDR-009 left; this row adds no integration case, and `patrol-boot-render` / `crowd-boot-render` / `character-binding-boot` are unchanged |
| Lint | `pnpm lint` | exit **0**, no findings (a targeted `eslint` over the three touched files, run first, also exit 0) |
| Typecheck | `pnpm typecheck` | exit **0** — all **16** workspace projects report `Done`, then the root `tsconfig.tests.json` pass; `tsc --noEmit -p packages/render-three/tsconfig.json` had already exited 0 on the same source |
| Content | `pnpm content:validate` | exit **0** — 16 files / 528 records / **0 errors** / 3 warnings, the same three `vfx.steam_burst`, `vfx.stink_cloud` and `item.bottle_rocket` references every wave-8 row carries |
| Assets | `pnpm assets:validate` | exit **0** — 1 manifest / 5 entries / 0 errors / 0 warnings; no asset was rewritten (`git status --porcelain` stayed clean after `assets:sync` inside `pnpm build`) |
| Build | `pnpm build` | exit **0** — sync moved 11 files / 172,099 bytes into `apps/web/public/assets/characters`, `✓ 152 modules transformed`, `✓ built in 5.27s` |
| Browser e2e | `pnpm test:e2e` (`playwright test`) | **26 passed**, exit **0** — `audio-gate` 1, `character-assets` 4, `designer-smoke` 3, `smoke` 8, `visual-smoke` 10, including the four cases that sample the canvas: a frame that contains a character in pixels, the missing-model fallback losing exactly those pixels and naming itself, and the orbit / pitch / zoom / idle frame deltas |
| Container | `pnpm docker:build` | **not run** — no `docker` CLI on this box (the same limitation the wave's other rows record), and this row touches neither `deploy/**` nor build config |

## Is the crouch visible on the page?

Half of this is proven and half of it is not, and the split is worth stating precisely.

**Proven:** the shipped page already routes the stance to the renderer — `boot.ts:2881` reads
`playerMovement.lastIntent()?.crouch`, `renderer-setup.ts:161-179` / `:283` re-describe it onto the player's
`RenderEntity` every frame, and `C-9` drives a real `ThreeRenderer` through nothing but its own `update()` to show
that an entity authored with `stance: "crouch"` ends up with a placed object at `scale.y` ×0.72 while its standing
sibling stays at 1. Nothing in this row's diff is needed for the shipped page to answer a held crouch key, and
nothing in this row's diff changes what a standing body looks like: standing is a multiply by exactly 1 (`C-5`, `C-6`),
and the ten `visual-smoke` pixel cases pass unchanged.

**Not proven:** whether `0.72` reads as *crouching* rather than *shrinking* at the shipped camera distance, and whether
the pose fold plus the shorter silhouette lands the intent `02_CHARACTERS.md` describes in joint angles. That is a
human looking at one frame with the crouch key held. The knobs are the exported
`LOCOMOTION_TUNING.crouchSilhouetteYScale` and `crouchPose`, and no re-architecture is hiding behind either answer.
An agent cannot attach that frame (AGENTS §2) — this row's smoke evidence is the machine-checkable pair above, and the
screenshot is owed by whoever reads it.

## Findings
- **Only the player can crouch today.** Nothing outside `game-core`'s movement intent writes `stance` onto a
  `RenderEntity`: the authority visuals in `boot.ts` and the crowd in `renderer-setup.ts` never set the field, so they
  draw standing, and `C-9`'s untouched sibling entity is the honest picture of them. The renderer no longer cares who
  asks; making a monitor duck when the alarm fires is an AI/content decision (which system owns an NPC stance, and
  whether an `AuthorityState` implies one), not a presentation one. Flagged, not decided here.
- **`CharacterLocomotion` caches "not a rig" forever.** `nonRigs` is a `WeakSet` written the first frame an object
  fails `CharacterJointRig.bind`, and nothing re-checks it. That is safe today because the renderer *recreates* an
  entity's object when its visual upgrades (placeholder → glTF in `entity-visuals.ts`), so a rig never arrives on an
  object already under review. Any future in-place rig upgrade — or a hook hanging joint nodes off an object the driver
  has already classified — would silently keep that body unanimated *and* unscaleable. A `rigged()`/invalidation
  method on the driver is the fix; it is outside this packet's owned paths.
- **The driver now owns `scale.y` on a rigged instance.** `baseScaleY` is read once, at bind, which is what keeps
  CRWD-003's per-member heights intact (`C-5`) — and it also means anything that later wants to stretch a character
  (stretch-on-land, a size power, a crowd "lean") must compose through `stanceSilhouetteYScale` rather than writing
  `scale.y` behind the driver's back, or it is overwritten every frame. `C-5`'s last three lines are that rule as a
  test.
- **Crowd members share the one `CharacterLocomotion`.** If a crowd stance is ever wired, no renderer change is needed
  and `C-5` is already the per-member-height gate; the open question is whether a stance belongs on the crowd member
  record, which is content-schema ground and therefore somebody else's packet.
- **`0.72` is a first cut.** It was picked against the defect (a crouch indistinguishable from a hunch at gameplay
  camera distance), not against an art brief: `02_CHARACTERS.md` states crouch intent in joint angles and carries no
  silhouette figure. `0.72 ×` roger's built 1.755 m is a 1.26 m crown, which is the intuition behind the number — under
  a hallway doorframe rather than hunched inside it. The knob is one exported tuning field.
- **Nobody has eyeballed it.** No human has watched the crouch in a browser on this branch, and an agent cannot attach
  a screenshot or a clip (AGENTS §2). `pnpm test:e2e`'s `visual-smoke` cases passing says the frame did not regress;
  `C-1`, `C-2` and `C-9` say the drawing changed the way the packet asked. The pixel judgement is still owed by
  whoever reads this row.


