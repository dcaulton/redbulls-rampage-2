# ANIM-001 — procedural locomotion on the rig: legs from the speed actually travelled, torso into the turn, head after the heading

**Status**: spec written at pickup; implementation and gate results appended below as they happen.
**Human owner**: Dan
**Source**: `docs/ws4/01_sequence.md` §"order 5 — `ANIM-001`: procedural locomotion on the rig" (lines 126–143)
**Depends on**: `CRWD-001` — merged as **PR #56** at `add6f6a`; its crowd entities are the moving bodies this row animates (`packages/game-core/src/crowd/crowd-system.ts`) · `RNDR-002` — `packages/render-three/src/gltf-character.ts`, whose binder sidecar names the nodes and whose `CharacterAssetLibrary.createInstance` produces the per-entity clone · `RNDR-001a` — `packages/render-three/src/pose-buffer.ts`, the interpolated pose this row reads motion from.
**Blocks**: ALIVE-4, which nothing else in the wave satisfies, and with it `01_sequence.md:106`'s sub-wave 4B claim.
**Satisfies**: ALIVE-4 (`docs/ws4/README.md:35`); **D-751** (`../ws4/00_decisions.md:165-173`); WS2 **D3** (the rigid hierarchy *is* the animation system); cites open change request **CR-4-7** (`../ws4/02_change_requests.md:144-157`) — D-751 is its working text.
**Written**: at pickup, before any code — `PACKETS.md`'s spec-first convention, as `SCI-001` and `CRWD-001` did it.

**Branch**: `task/ANIM-001-procedural-locomotion-on-the-rig`, cut from `main` at `add6f6a` (CRWD-001's merge, PR #56).

**Owned paths** (`01_sequence.md:132-138`): `packages/render-three/src/animation/**` (new: tuning table, phase integrator, joint application) · `packages/render-three/src/character-visuals.ts` (named as the call site) · `packages/render-three/src/gltf-character.ts` *only if* the animator needs the binder's node list · `packages/render-three/src/index.ts` · `packages/render-three/src/animation/animation.test.ts` (new, pure math — no WebGL).

**Planned deviation, declared before the code**: `packages/render-three/src/render-three.ts` is not on the row's list and is still going to be edited — two hunks, for the reason in **AD-6** — and will be listed as `DEV-1` under no-touch confirmation rather than slipped in. `character-visuals.ts` is on the list and may well go untouched; an owned file nobody needed to change is not a deviation.

**Stop conditions** (D-751's text read as bans): no `AnimationMixer`, no `.glb` with animation tracks, no `animationClips` playback, no clip asset of any kind · no morph target written (`blink`, `mouth_open`, `squash`, `stretch` stay at the binder's defaults — D-751 names the first two as hooks that stay closed until a packet owns them) · no edit under `packages/shared/**` (no new `RenderFrame` field, no new `RendererStats` field) · no `game-core` change (the sim publishes transforms; it does not get a gait) · no new overlay segment and no HUD change · nothing under `apps/web/**` · no camera work (D-726/D-732, and `00_decisions.md:224` names this row as the one that must not touch it) · no `modelRef`, no prop work (D-750) · no `packages/render-three/src/render-three.ts` change beyond the two hunks in AD-6.

---

## Objective

Every character on screen looks like it is walking instead of gliding. The renderer takes the pose it already interpolates, derives planar speed, acceleration and turn rate from it, and rotates the binder's own joints: legs alternate, arms counter-swing, the torso pitches into acceleration and rolls into the turn, the head leads the heading. A character that has stopped decays into a small breathing idle. No asset, no mixer, no new file under `assets/**`.

## Background

Five facts, each checked against the tree at `add6f6a`, that decide the shape of this row.

- **The rig is a rigid `biped_v1` chain with identity rest rotations.** `assets/characters/roger/roger_binder.json` declares `rig: "biped_v1"` and 16 body nodes plus 4 `attach_*`; the `.glb`'s node table is `root → hips → (torso, leg_upper_l, leg_upper_r)`, `torso → (head, arm_upper_l, arm_upper_r)`, each limb chained to its hand or foot, and **every node's rest rotation is `[0,0,0,1]`**. So a joint's local axis frame is the body's axis frame, and rotating a node about its local X is a pitch about the hip or shoulder it sits at — no parent-frame gymnastics, and no skinning to fight. WS2 D3's "rigid hierarchy" is exactly this.
- **The body faces local +Z and its left side is +X.** `attach_apron` is at `z +0.18` and `attach_backpack` at `z −0.23` (an apron is worn in front, a backpack behind), and `arm_upper_l` is at `x +0.185` while `arm_upper_r` is at `x −0.185`. Those two facts fix every sign in the tuning table, and they are asserted in the test file so a future re-export that mirrors the rig shows up as a red test rather than a crowd that walks backwards.
- **Motion has to be read off the sampled *world* pose, not off the node.** `CharacterVisualRig.place` (`character-visuals.ts:174`) stores a rig child's position as *world minus camera anchor*, and `apps/web` runs `characterVisualPlacement: "camera-rig"`. A node's `position` is therefore camera-relative in the shipped app: reading it would make standing still look like sprinting whenever the camera moves. `ThreeRenderer.placeTransform` (`render-three.ts:1223`) is the one place that already holds the sampled world transform for every entity, for both placements.
- **`update()` runs once per rendered frame, not once per sim tick.** `apps/web/src/boot.ts:1679-1685` builds the frame in the loop's `onFrame` hook and calls `renderer.update(frame)` then `renderer.render(frame)` there; the fixed ticks happen before it. So the correct clock for a *display-only* gait is wall-clock time between `update()` calls, clamped — not the tick count, which would tie leg frequency to the sim step (D-708) and freeze the legs the moment the sim stops stepping.
- **Nothing else writes a joint.** `placeTransform` stamps the instance *root* (`applyTransform`, or `CharacterVisualRig.place`); `applyInstanceBinding` (`gltf-character.ts:633`) writes attachment visibility and morph weights once per instance; no packet to date rotates a joint node. So this row has the joints to itself, and an absolute (not accumulating) write is enough to stay correct.

## Decisions, taken before the code

**AD-1 — the gait phase is driven by distance travelled, not by elapsed time.** `phase += 2π · Δd / strideLength`, so one full cycle is one stride: a faster student takes longer *and* faster steps instead of skating in place, and at zero speed the phase simply does not move. Amplitude, not phase, carries the speed signal. This is also why the row's named bug — the divide-by-speed NaN — has nowhere to come from: nothing in the module divides by speed.

**AD-2 — one frozen tuning table owns every constant, and the joint map lives in it.** D-751: "Amplitudes and frequencies are one tuning table." Frequencies, amplitudes, clamps, smoothing time-constants, the idle/walk blend window and the frame-time clamp all live in `animation/tuning.ts` as one frozen object; the gait function takes the table as a parameter so a test can dial a value and assert arithmetic rather than restate a constant. The same file maps the semantic joint roles to the `biped_v1` node names, because that mapping is a fact about the rig, not about gait math.

**AD-3 — gait math speaks in semantic joint angles; the signs live in one function.** Per joint the gait produces `{ pitch, yaw, roll }` where **pitch positive swings a limb forward** (toward the direction the body faces), **yaw positive turns toward the body's left**, **roll positive tips toward the body's left**. `joints.ts` is the only place that turns those into three's local euler components (`x = −pitch`, `y = yaw`, `z = −roll`, derived once from the two rig facts in Background and written down there). Left/right counter-swing is a phase offset of π, not a second table.

**AD-4 — joints are written absolutely from a captured rest pose.** `joints.ts` resolves the named nodes once per instance, stores each node's rest quaternion, and every frame writes `rest · Δ(angles)` — never multiplies onto whatever is already there. An accumulating Δ at 60 fps corkscrews a character within two seconds, and a walk cycle whose speed depends on how many times `render` was called is the same class of bug as the one this row exists to avoid.

**AD-5 — motion is estimated from the sampled world transform, with one estimator per instance.** Planar (x, z) displacement over frame time gives instantaneous speed; its smoothed derivative gives acceleration; the wrapped change of the displacement heading gives turn rate; the entity's own quaternion gives body heading (its +Z axis projected on the plane — the same `atan2(x, z)` convention `game-core`'s `facing()` uses, so a body `CRWD-001` turned to face its waypoint reads as turned here). Everything is exponentially smoothed with a per-signal time constant from the table, and every divide is by `dt` after a `dt > 0` guard. The estimator keeps its own previous position and heading; the first sample of an instance seeds them, so a spawn does not read as a 20 m/s teleport.


**AD-6 — the per-frame hook is `ThreeRenderer.update()` + `placeTransform()`, which is what the two-hunk deviation is.** The row names `character-visuals.ts` as the call site and `CharacterVisualRig.attachInstance` as where an instance joins the scene, but attaching is not stepping: the animation needs (a) a clock, (b) the sampled world pose, and (c) the one loop that already visits every entity visual each frame. `attachInstance` has none of the three; `placeTransform` has (b) and (c) and `update()` has (a). So `update()` gains one `startFrame()` call and `placeTransform()` gains one `apply()` call — two hunks, one statement each, both inside the per-frame path that already exists. Nothing else in `render-three.ts` changes: no new option, no field on any shared type, no new lifecycle call.

**AD-7 — instance state is keyed on the `Object3D` in a `WeakMap`, which is what makes "no lifecycle hunks" true.** Registering per entity id would also require editing `removeEntity` and `dispose` to un-register, and `CRWD-001`'s crowd retires and refills ids all session. A `WeakMap<Object3D, entry>` needs no un-registration (a despawned instance's entry goes with it), survives the `installCharacterInstances` swap (a fresh clone is a fresh, correctly seeded entry), and makes an object that is not a biped a one-entry dead end rather than a leak. Non-rigged objects are remembered as such so resolution is not retried every frame for every prop in the scene.

**AD-8 — rig detection is by joint names, not by asset id.** A rig is live iff every name in the table's required set resolves under the object by name — the same `getObjectByName` convention `bindCharacter` uses (`gltf-character.ts:583`). This row deliberately does not read the `CharacterBinder`: the binder's job is attachments and morphs, so the row's "only if the animator needs the binder's node list" clause is answered "it does not", and that owned path goes untouched too. Consequence: a fallback **box** cannot animate (it has no joints), so `CRWD-001`'s asset gap shows through as a crowd that stands at rest pose while its positions advance — reported here as **F-2**.

**AD-9 — head tracking is heading-lead plus turn-lead; D-751's camera clause is a finding, not a silent choice.** ALIVE-4's words are "the head tracks the heading", so head yaw = clamp(heading error + `headTurnLeadGain` × turn rate, ±`headYawMax`): the head points where the body is going and leads it into a turn. D-751 also says the player's head yaw comes from "the delta between heading and camera"; under `over_shoulder` framing that delta is near zero by construction (the chase camera sits behind the player's heading, and `camera-follow.ts:128-137` makes the focus trail the direction of travel), so the heading term already carries it and no camera position is needed. Flagged as **F-1**: a real camera-relative glance, or an NPC gaze target (ALIVE-3 wants the monitor following Roger with its gaze), needs a look-target input on the driver and belongs to `AUTH-001`'s follow-up — not to this row inventing one.

**AD-10 — what this row does not do, on purpose: no hip bob, no foot placement, no morphs, no squash.** A vertical hip offset on a rigid rig with no IK drives feet through the floor, and no gate asks for it. `torso:squash` / `torso:stretch` / `head:blink` / `head:mouth_open` are morph hooks D-751 leaves closed. Both absences are named in the deliverables so the next packet inherits a decision rather than an accident.


## Deliverables

**D1 — `animation/tuning.ts` (new).** `LocomotionTuning` + the frozen `LOCOMOTION_TUNING`: stride length, the leg/arm/knee amplitude bands and the speed at which the swing is full, the torso lean gains and clamps for acceleration and turn, the head lead gain and yaw/pitch clamps, the idle breathing frequency and amplitudes, the idle→walk blend window, the three smoothing time constants, and the frame-time clamp. Plus `BipedJoint` (the semantic role union), `BIPED_V1_JOINT_NODES` (role → `biped_v1` node name) and `BIPED_V1_REQUIRED_JOINTS` (the set whose absence means "not a rig"). No behaviour.

**D2 — `animation/gait.ts` (new, Three-free).** `MotionEstimate` (speed, acceleration, turn rate, travel heading, body heading, planar distance this frame) and `LocomotionEstimator` (seed-on-first-sample, exponential smoothing, wrapped angle deltas, `dt > 0` guards); `GaitState` (walk phase, idle phase, current blend) and `stepGait(state, motion, dt, tuning)` returning a `GaitPose` keyed by `BipedJoint` with `{ pitch, yaw, roll }`. Pure functions over the plain shared `Vector3`/`Quaternion` types, like `pose-buffer.ts`, so the maths is unit-testable in `node` with no scene and no WebGL. Exports `wrapRadians`, `bodyHeadingOf` and `gaitBlendOf` because the tests name them.

**D3 — `animation/joints.ts` (new).** `CharacterJointRig.bind(root)`: resolve every required joint name under `root`, capture each rest quaternion, return `null` for an object that is not a biped. `applyPose(pose)`: absolute `rest · Δ` write, with the semantic→local sign table documented once. `resetPose()`: put every joint back on its rest quaternion.

**D4 — `animation/locomotion.ts` (new).** `CharacterLocomotion` — the adapter's driver: `startFrame(atMs)` computes and clamps `dt` once per `update()`; `apply(root, worldTransform)` resolves-or-reuses the instance entry, feeds the estimator, steps the gait and applies the pose; `stats()` reports `{ frames, animated, unrigged }` for this frame; `clear()` resets the frame counters. This is the only file in `animation/**` that touches `three`'s objects; `tuning.ts` and `gait.ts` do not.

**D5 — the two hunks in `render-three.ts` (declared deviation `DEV-1`).** A `private readonly locomotion = new CharacterLocomotion()`; `update()` calls `this.locomotion.startFrame()` beside `this.stepCamera(frame, true)`; `placeTransform()` hands the sampled transform and the node to `this.locomotion.apply(...)`. No other hunk in the file.

**D6 — `packages/render-three/src/index.ts`.** Export the tuning table and its type, the gait types and functions, `CharacterJointRig`, `CharacterLocomotion` and its stats type — so a reviewer, `apps/character-designer`'s preview and a later `AUTH-001`/`ENVD-001` can tune or drive it without a deep import.


## Acceptance tests

`packages/render-three/src/animation/animation.test.ts` — pure maths plus plain `three` scene objects (`Group`/`Object3D` named like the `biped_v1` nodes), so no WebGL and no canvas: `vitest.config.ts:19-23` picks the file up under `pnpm test`, and `test/**` stays integration-only.

| Exit-gate clause (`01_sequence.md:140-143`) | Test | What it pins |
| --- | --- | --- |
| "a character translating 1.0 m in 1 s gets a leg amplitude inside the tuning table's band" | V-1 | 60 steps of 1/60 s with `+z` travel 1.0 m total → `|leg_upper_l.pitch|` (and its partner's) inside `LOCOMOTION_TUNING.legSwingBand` |
| "and a phase that advances monotonically" | V-2 | the walk phase is strictly greater after every one of the 60 steps until the wrap, and one full cycle is exactly one stride's distance |
| "a stationary one decays to idle" | V-3 | the walk blend falls to 0, the leg angles settle inside the idle tolerance, and the idle breathing amplitude is the tuned one and still moving |
| "a heading change of 90° over 0.2 s produces a torso lean of the tuned sign" | V-4 | 12 steps of a 90° left turn: the torso's local +Y axis tips toward **+X** (the body's left — the sign fact pinned in Background), and the magnitude is the tuned clamp |
| "no NaN at zero speed" | V-5 | 120 frames of an unchanged transform, then 60 of a 180° in-place turn with zero displacement: every joint angle finite, and `apply` returns false only for non-rigs |
| sign table | V-6 | `applyPose` with `pitch = +0.3` on `leg_upper_l` points the thigh's local −Y toward **+Z** (forward); `roll = +0.3` on `torso` tips its +Y toward **+X** (left); `yaw = +0.3` on `head` points its +Z toward **+X** |
| rest pose is absolute | V-7 | 200 `applyPose` calls with one pose leave every joint at `rest · Δ`, and `resetPose()` returns every quaternion to its captured rest value |
| non-rigs are skipped | V-8 | a `Group` with no joint children resolves to no rig, is never retried, is counted `unrigged` once per frame, and gets no writes |
| the two `render-three.ts` hunks | V-9 | a `ThreeRenderer` on a fake backend, an entity whose node has `biped_v1` children, and five `update()` calls with advancing poses leave the `leg_upper_l` off its rest pose — the hook fires from the adapter's own loop, not only from a test harness |

Gate set for this row: `pnpm typecheck`, `pnpm lint`, `pnpm test`, `pnpm test:integration` (nothing here changes it, and `test/crowd-boot-render.test.ts` + `test/boot-content.test.ts` are the two that would notice a character transform that stopped being the sampled pose), `pnpm content:validate`, `pnpm assets:validate`, `pnpm build`, `pnpm test:e2e`. `pnpm docker:build` is not run (no docker CLI here; nothing under `deploy/**` is touched). Manual: `?debug=1`, walk Roger nose-to-the-screen and see the legs, per `01_sequence.md:143`.

## Verification record

_To be filled by the same branch after the gates run: the gate table with real output counts, the deviation list, findings, and the not-run list._

**D7 — `animation/animation.test.ts` (new).** Every exit-gate clause plus the sign table, the rest-pose absoluteness, the zero-speed NaN clause, the stationary decay to idle, the unrigged skip, and one test that drives a rigged node tree through a real `ThreeRenderer.update()` with a fake backend so the two hunks are covered by an assertion and not only by a screenshot.

