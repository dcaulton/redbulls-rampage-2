# TASK PACKET: RNDR-004 — The renderer owns the camera: presets, clamps, occlusion, follow

## Packet ID

RNDR-004

## Workstream

Render (`packages/render-three`), with a declared borrow in the shell (`apps/web`). Wave 3B,
`docs/ws3/01_sequence.md` §3 order **8** — after `ARCH-004` (1) and `PLY-004` (7), before `PLY-003` (9)
and `WRLD-004` (10). Serves **PAL-2** ("the wheel zooms; the left mouse button orbits the view around the
character") and **PAL-3** ("the camera pulls in instead of clipping through the wall").

**Cannot start before `ARCH-004` merges** — its own Status section says so, and everything below consumes
the types it adds. `PLY-003` cannot start before *this* packet merges: D-730 makes the renderer the only
place that interprets camera commands, so the gestures need something to talk to.

## Status / wave position

- **In review — implemented on `task/RNDR-004-camera-ownership`, not merged.** The `ARCH-004` blocker every
  deliverable here depended on closed on 2026-12-20 when PR #33 merged as `1f54d74`, adding `CameraCommand`,
  `CameraPresetId`, `isCameraPresetId`, `raycastScene?`, the optional `CameraState` fields and the
  `sendCameraCommand` plumbing this packet fills with numbers. Work then ran against `main` at `4d81f56`
  (`PLY-004`'s merge); gates, deviations and findings are in the verification record near the end of this file.
- **Notes 2 is answered.** `currentCameraState()` was promoted — `IRenderer.getCameraState?()` is in the shared
  contract and `ThreeRenderer` implements it (the amendment `PLY-004` carried).
- **Sequenced at order 8** of `docs/ws3/01_sequence.md` §3, between `PLY-004` (7) and `PLY-003` (9). Both
  edges are load-bearing: `PLY-004`'s Notes 1 must be answered before this packet starts, and `PLY-003`'s
  gestures have nothing to talk to until this packet lands.
- **Deliverable 0 gates the rest of the packet**: no code changes until the shipped framing has been
  reproduced and the observed diagnosis recorded, because this packet's central claim (the camera is under
  the floor looking up) is arithmetic, not an observation, and it is the wave's headline complaint.
- **One open request to the architecture owner** (Notes 2): promote `currentCameraState()` to
  `IRenderer.getCameraState?()`. Refusal is survivable — `PLY-004` picks one of its two fallbacks — but the
  question must be answered, not left to an implementer to resolve mid-PR.
- **Bookkeeping settled at plan check-in, 2026-12-19** (Notes 6): D-727 now lists the same **four**
  optional `CameraState` fields as `ARCH-004` and `01_sequence.md` §2 row 1 — `presetId`,
  `shoulderOffset`, `headHeight`, `followStiffness` — and the correction is recorded in
  `docs/ws3/00_decisions.md`. If the architecture owner reverses it at `ARCH-004` approval time,
  `CameraState` drops `presetId`, `cameraFrameFor` keeps the id private to this package, and preset
  identity lives only in `CameraCommand.setPreset` — nothing else here moves.

## Objective

Make `packages/render-three` the single owner of the orbit pose. Today the shell recomputes a whole
`CameraState` every rendered frame and pushes it in, the rig applies whatever angles arrive, and the one
clamp it has is a world-space floor. This packet moves the camera *numbers* into named presets in the
render package, puts the yaw/pitch/distance clamps inside the rig, makes `sendCameraCommand` (from
`ARCH-004`) actually move the pose instead of being overwritten 16 ms later, shortens the arm against
scene occlusion, and damps the target with a render-side spring. It also fixes the shipped framing, which
is currently wrong by a sign: the default chase camera puts the eye on the floor looking *up* at the
player.

## Grounding — what the source actually does (read 2026-12-18, before drafting)

- **The shipped camera is under the floor, looking up.** `apps/web/src/renderer-setup.ts:46-56` ships
  `DEFAULT_CHASE_CAMERA` with `pitch: -0.25` and a comment asserting "negative pitch because Three's camera
  looks down the -Z axis". The rig documents the opposite and implements it: `camera-rig.ts:10-15` says
  "positive looks down at the scene from above", and `orbitPosition` (`:51-58`) computes
  `y = target.y + distance * sin(pitch)`. With the target at the capsule centre (`boot.ts:650` →
  `player.position`, `y ≈ 0.95`) and `distance: 6`, that is `0.95 − 6·sin(0.25) ≈ −0.52`, then
  `Math.max(y, MIN_CAMERA_HEIGHT)` where `MIN_CAMERA_HEIGHT = 0.25` (`:29`) parks the eye **0.25 m above
  the floor plane** at a 6 m radius, aimed up at the player's waist. This is a convention disagreement
  between two files that have never met in one test.
- **One clamp, and it is the wrong kind.** `camera-rig.ts` has no pitch bounds, no distance bounds, no yaw
  wrap and no preset table — the only guard is that world-`y` floor. The suite pins the *rig* (positive
  pitch raises the eye, `camera-rig.test.ts:47-51`) and pins the guard with a synthetic `pitch: −π/2`
  (`:59-62`), but nothing anywhere feeds the **shipped** `DEFAULT_CHASE_CAMERA` numbers through the rig —
  which is how a sign error has been living in the default view.
- **`ARCH-004` will land clamps that do not exist to clamp.** Its acceptance bar says
  `sendCameraCommand({kind:"yaw"})` "clamps at the rig's limit", `pitch` "clamps and never introduces
  roll", `zoom` "clamps inside the current distance bounds" (`docs/packets/ARCH-004.md:118-121`) — while
  its own file list states "Preset behaviour, occlusion policy and the follow spring are `RNDR-004`'s, not
  this packet's" (`:42-43`). The bounds have to be *invented* by `ARCH-004` or *handed* to it. Notes 3
  settles who writes which constant.
- **Per-frame push currently beats commands, by design.** `boot.ts:648-652` builds
  `{tick, alpha, camera: playerCameraState(player)}` every rendered frame; `render-three.ts:492-499`
  documents `setCameraState` as "authoritative for anything driven by the loop — last writer wins, per
  frame"; `render-three.test.ts:466-472` pins it ("lets the frame's camera win, per frame"). An orbit
  command sent between two frames is erased by the next one. Changing who owns the angles is this packet's
  central decision, not a detail (Deliverable 2).
- **A camera read-back already exists, off-contract.** `render-three.ts:611-614` is
  `currentCameraState(): CameraState` — "for tests and the overlay" — on the concrete class. It is not on
  `IRenderer`, and `ARCH-004`'s additive list does not add it. That is the gap `PLY-004` Notes 1 flags for
  D-731, and promoting this method is the cheap fix (Notes 2). `MockRenderer` records camera states into
  `calls.camera` (`packages/testing/src/mock-renderer.ts:100-102`) and answers nothing back.
- **The wave plan's own audit section was wrong about the camera, and was fixed before this packet
  was filed.** `docs/ws3/README.md` §2.2 used to say `DEFAULT_CAMERA_STATE` is "distance 7.2, pitch
  0.30" (it is `distance: 6, pitch: 0.25`, `camera-rig.ts:36-42`) and that "`cameraCollisionClear`
  exists in `camera-rig.ts` and has no caller" (grep: the symbol exists nowhere in the tree), and its
  3B summary row handed the occlusion ray to `RNDR-005`. All three were corrected at plan check-in
  (2026-12-19) and recorded in `docs/ws3/00_decisions.md`. Occlusion starts from zero, not from dead
  code, and it belongs here — Deliverable 9 is a re-verification, not a rewrite.
- **No camera assertion exists anywhere outside the render package.** `e2e/` and `test/` contain no
  `camera` / `yaw` / `pitch` / `orbit` reference at all. `apps/web/src/renderer-setup.test.ts` does not
  exist, though that file is where the wrong `-0.25` has been sitting.
- **The budget table has no ray dimension.** `BACKEND_BUDGET_LIMITS` (`budgets.ts:35-38`) is
  `drawCalls` / `dynamicLights` / `vfxInstances`. D-729's budget is a *profiled* one (≤ 0.05 ms/frame)
  plus "drops to one ray on the `low` tier", so the deterministic assertion here is a **ray count** through
  a counting stub, not a stopwatch (Deliverable 4).
- **Presets are entirely absent.** `?cam=`, `settings.cameraPreset`, `CameraPresetId` and any preset table
  appear only in `docs/` — no code, and no save-envelope key (`save.ts:69` ships `settings: {}`). So
  D-726's round-trip is net-new **data**, not net-new machinery: `boot.ts:341` already persists a dev-flag
  choice through `save.updateSettings({ qualityTier: requestedTier }, "boot.quality.flag")`, and
  `main.ts:160-169` flushes pending saves on unload. D-1006 ("unparseable state loads defaults") is the rule
  that governs a bad `?cam=` value.

## Owned files / paths

- `packages/render-three/src/camera-rig.ts` — clamp bounds, the pose-ownership rule, occlusion-aware arm,
  spring state. `orbitPosition` / `applyCameraState` keep their signatures and their purity; the clamp goes
  **inside** them, because a clamp a caller can forget is not a clamp.
- `packages/render-three/src/camera-presets.ts` — **create**: `CameraPreset`, `CAMERA_PRESETS`,
  `resolvePreset`.
- `packages/render-three/src/camera-occlusion.ts` — **create**: a pure function over an injected ray port,
  no `three` import, no scene knowledge.
- `packages/render-three/src/render-three.ts` — `sendCameraCommand` interpretation, the occlusion call
  site, the follow spring evaluated in `update(frame)`, spring state cleared in `removeEntity` /
  `setActiveZones`.
- `packages/render-three/src/camera-rig.test.ts`, `camera-presets.test.ts` (**create**),
  `camera-occlusion.test.ts` (**create**), `render-three.test.ts` (its two existing camera cases).
- `packages/render-three/src/index.ts` — barrel block for the new modules.
- `apps/web/src/renderer-setup.ts` — `DEFAULT_CHASE_CAMERA` deleted; `playerCameraState` becomes
  `playerCameraTarget` (target + preset name, no orbit numbers).
- `apps/web/src/renderer-setup.test.ts` — **create** (it does not exist today).
- `docs/packets/RNDR-004.md`.

### Declared borrows (not owned, touched with reason)

| Path | Owner | Why |
| --- | --- | --- |
| `apps/web/src/boot.ts` | Architecture (shell) | Two stages, both small, neither new: the frame callback stops manufacturing orbit numbers (`:650`), and the resolved preset is persisted with `save.updateSettings({ cameraPreset }, "boot.cam.flag")` beside the existing `?quality=` write (`:341`). The preset name is resolved once and handed in; the camera-yaw thunk for `PLY-004` is wired **only** if the Notes 2 amendment lands. Five other packets touch this file (01_sequence R5) — these two call sites are this packet's whole diff. |
| `apps/web/src/dev-flags.ts` | Architecture (shell) | `?cam=` is parsed beside `?renderer=` / `?quality=` / `?debug=` (`dev-flags.ts:70`), extending its existing "unrecognised value → note, keep the default" posture (`:136`) rather than adding a second URL-parsing path. |
| `packages/testing/src/mock-renderer.ts` | Testing | `ARCH-004` already borrows it for `sendCameraCommand`; this packet adds only what `getCameraState?()` needs if that amendment lands. |
| `docs/ARCHITECTURE.md` §6 debug-handle section | Architecture | D-726's named cost: `?cam=` gets documented where the dev surface is documented. |
| `docs/ws3/README.md` §2.2 + §3 row | Wave plan | Re-verify only. The three stale camera claims this packet disproves — including the 3B row that hands the occlusion ray to `RNDR-005` — were corrected at plan check-in (2026-12-19) and recorded in `docs/ws3/00_decisions.md`; this packet touches them again only if implementation disproves one (Deliverable 9). |

## No-touch files / paths

- `packages/shared/**` — every field this packet needs is already in `ARCH-004`'s approved set
  (`CameraCommand`, `CameraPresetId`, `raycastScene?`, `presetId` / `shoulderOffset` / `headHeight` /
  `followStiffness`). The one extra it wants (`getCameraState?`) is a **request**, not an edit — Notes 2
  carries the rule (`docs/packets/TEMPLATE.md:46`, D-738).
- `packages/game-core/**` — `PLY-004`'s. Nothing camera-shaped moves into the sim (D-727).
- `packages/input/**` — `INP-001`'s, and it stays camera-agnostic (D-731 / D-737). The wheel remains behind
  `INP-001`'s concrete `wheelDelta()` accessor; this packet never learns what a DOM event is.
- `packages/physics-rapier/**`, `packages/content/**` — the renderer has no physics handle and must not
  want one (Notes 7).
- `e2e/**` — `RNDR-006` (order 14) owns every visual and orbit gate; putting a pixel assertion here too
  would give the flakiest surface in the repo two owners.
- `docs/context/**` (read-only, 08:417), `packages/ui/**`, `packages/cutscene/**`, `assets/**`, `tools/**`.

## Context docs to read

- Required: `docs/context/04_CAMERA.md` — the D-4xx band, especially D-401 (over-the-shoulder default),
  D-402 (wheel = zoom only), D-403 (the mouse orbits, never moves), D-410 (head height), D-420 (spring
  damps, never lags), D-431 / D-434 / D-443 (occlusion and the short-arm rule);
  `docs/context/07_TECH_ARCHITECTURE.md` (renderer boundary, debug overlay, budgets); `08_AGENT_WORKFLOW`.
- Also: `docs/ws3/00_decisions.md` **D-726, D-727, D-728, D-729, D-730, D-731, D-732, D-736, D-1006**,
  `docs/ws3/01_sequence.md` §3 (order 8 and "why this order"), exit gate 3B, risk **R2**;
  `docs/packets/ARCH-004.md` (its file list explicitly hands preset behaviour, occlusion policy and the
  follow spring to this packet); `docs/packets/PLY-004.md` Notes 1 (the yaw read-back);
  `docs/ARCHITECTURE.md` §6. `PLY-003`, the packet that will send these commands, is still a slot —
  `01_sequence.md` §3 row 9 is its specification, and there is no `docs/packets/PLY-003.md` to read yet.
  *(Reconciled 2026-12-21 by that packet itself: the file exists, and* `task/PLY-003-camera-orbit-input` *is cut
  from this packet's merge at `fd88551`. Its gesture module — `apps/web/src/camera-gestures.ts` — sent the first
  `CameraCommand`s the renderer has had from a player rather than a test fixture, and the loop's command stream
  is pinned tick by tick in `apps/web/src/boot.test.ts`. Re-reconciled the same day by `WRLD-004`:* `PLY-003`
  *has since merged — PR #44 at `30c1d3e` — so the sender these commands waited for is in trunk, not on a
  branch.)*

## Canon references

D-401 / D-402 / D-403 (framing; zoom-only wheel; the mouse orbits the character), D-406 / D-407 (no
settings menu — a dev-only switch is what `?cam=` is), D-410 (head height for the orbit target), D-412
(one body, one collider set: the occlusion ray is a query, never a body), D-420 (the spring damps, never
lags), D-431 / D-434 / D-443 (occluders are level collision plus character bodies; a blocked ray pulls the
camera toward the hit point; a short clear distance shortens the arm instead of teleporting the camera),
D-708 / D-715 (nothing camera-shaped enters the fixed loop), D-726 … D-732 (this wave's camera decisions),
D-1006 (an unparseable preset loads the default). **No new canon**: every number this packet adds is
labelled non-canon, and the four preset *names* are D-726's, not invented here.

## Contracts consumed

From `@rbr2/shared`, all of them `ARCH-004`'s: `CameraCommand`, `CameraPresetId`, `isCameraPresetId`,
`IRenderer.sendCameraCommand`, `IRenderer.raycastScene?`, and the optional `CameraState` fields
`presetId` / `shoulderOffset` / `headHeight` / `followStiffness`. `RayHit` and `QueryFilter` are reused
from `packages/shared/src/physics.ts` per D-728 — no second hit type. Plus the existing `CameraState`,
`RenderFrame`, `IRenderer`, `ActiveZone`, `Vector3`, and `BACKEND_BUDGET_LIMITS` / `checkBudget` /
`formatBudgetViolations` from `packages/render-three/src/budgets.ts`.
**If `ARCH-004` has not merged, this packet has nothing to consume** — the dependency shows up as a type
error rather than a comment, which is the point of putting it here.

## Contracts produced or changed

- **Nothing in `packages/shared`.**
- New `@rbr2/render-three` public surface (barrel-exported, renderer-local, **not** a contract):
  `CameraPreset`, `CAMERA_PRESETS`, `resolvePreset(id): CameraPreset`,
  `cameraFrameFor(target, presetId): CameraState`, `CAMERA_ARM_MIN_METRES`,
  `resolveCameraArm(pose, rayPort, tier)`.
- `ThreeRenderer.currentCameraState()` stays on the concrete class but starts returning the **resolved**
  pose (post-clamp, post-occlusion) instead of the last state it was handed. That is a behaviour change to
  a test-visible accessor — `render-three.test.ts:461` and `:470` both read it — so it is named in the PR
  description, not slipped through.
- `apps/web`'s `playerCameraState(transform)` becomes `playerCameraTarget(transform)`, returning
  `{ target, presetId }` and, deliberately, **no orbit numbers at all**. Because `RenderFrame.camera` must
  stay a valid `CameraState`, the shell fills nothing itself: `@rbr2/render-three` exports
  `cameraFrameFor(target, presetId): CameraState`, which builds the frame-facing state **from the preset
  table** (single source of truth, inside the render package) and `boot.ts` calls it. A shell-side helper
  that re-emitted `distance` / `yaw` / `pitch` would recreate exactly the second copy of the numbers that
  let `-0.25` contradict the rig.
- One amendment **requested**, not made: `IRenderer.getCameraState?(): CameraState | null`, promoting the
  accessor that already exists (`render-three.ts:611-614`) so `PLY-004`'s `cameraYaw` thunk has a legal
  source under D-731. Notes 2.

## Content IDs touched

None authored. This packet reads no content records: occlusion asks the scene graph it built, and the
`QueryFilter` exclusions D-729 names (`trigger`, `nav`, `crowd_spawn`, `decoration`) are applied to scene
object tags, which `WRLD-001` / `WRLD-003` put there (Notes 7 covers what happens before they do).

## Deliverable

**Build order is 0 → 1 → 2 → 4 → 3 → 5 → 6 → 7 → 8 → 9.** D-721 (`docs/ws3/00_decisions.md:19-25`) orders
sub-wave 3B as "occlusion before orbit", and since `01_sequence.md` §3 folded both halves into this single
packet, the rule can only be honoured *inside* it: the arm resolver (4) lands before the commands that move
the eye (3), so risk R2's tunnelling guard exists before orbit does. The numbering below is grouped by
concern, not by landing order.

0. **Reproduce before touching anything.** Boot at `?debug=1&renderer=webgl2&quality=low`, take a still of
   the shipped framing, and check it against the arithmetic in Grounding (eye at `y = 0.25`, aimed up at
   the capsule centre). This is the first packet in the wave to change what a human can see, and the
   wave's "nothing is framed" complaint has at least four candidate causes: the pitch sign, a target at the
   capsule centre, `CAMERA_NEAR` / `CAMERA_FAR` (0.1 / 120, never exercised with real geometry in scene),
   and the zone not being built at all because boot still renders the hallway stub. **If the still does not
   match the predicted under-floor look-up, record what it does show and correct this packet's Grounding**
   — do not implement against a diagnosis you did not observe.
1. `camera-presets.ts` — `CameraPreset = { distance, pitch, fieldOfViewDeg, shoulderOffset, headHeight,
   followStiffness, minDistance, maxDistance, minPitch, maxPitch }` and `CAMERA_PRESETS` covering exactly
   the four D-726 names, `over_shoulder` first. `over_shoulder.pitch` is **positive** (the rig's convention:
   positive looks down). Every value is commented **"non-canon — D-726 fixes the name and the default, not
   the number"**; nothing here is invented except where it is not: D-729's arm floor (`0.6 m`) is pulled out
   as `CAMERA_ARM_MIN_METRES`, and the four offset samples are D-729's "target plus four shoulder-offset
   samples". `resolvePreset(id)` returns `over_shoulder` **and warns** for anything `isCameraPresetId`
   rejects — D-1006 says a bad `?cam=` boots the game framed, not black.
2. **The pose-ownership rule** (the core change, in `render-three.ts` plus `camera-rig.ts`): until the
   first `sendCameraCommand` of the renderer's life, an incoming `CameraState` keeps winning exactly as it
   does today — `render-three.test.ts:466-472` ("lets the frame's camera win, per frame") passes
   **unedited**, which is the compatibility proof for `apps/character-designer`'s turntable: it builds the
   real adapter (`preview.ts:27`), drives the camera purely through `CameraState` (`frameFor`,
   `:126-142`), asserts on the resulting geometry (`preview.test.ts:274-282`), and never sends a
   `CameraCommand` — so a rig that starts owning the pose on the first command must leave it untouched.
   After the first command, the rig owns `yaw` / `pitch` / `distance`; `setCameraState` and
   `RenderFrame.camera` keep owning `target` (D-732: it "remains the player's authoritative position") and
   may still change the pose by carrying a different `presetId`. A new sibling test pins both halves.
3. **Clamps inside the rig**: `yaw` unbounded but wrapped to `(−π, π]`; `pitch` clamped to the preset's
   `[minPitch, maxPitch]`, neither bound reaching ±π/2, and `camera.up` left at world +Y in every branch
   (D-730's "the view never rolls"); `distance` clamped to the preset's `[minDistance, maxDistance]`; a
   non-finite delta drops the command rather than clamping `NaN` into the pose; `setPreset` applies the
   preset's own distance and pitch first, exactly as `ARCH-004`'s acceptance bar requires
   (`ARCH-004.md:120`) — whether it should then *keep* a zoom the user had already applied (re-clamping
   into the new preset's range instead of snapping) is deliberately **not** decided here, because
   `ARCH-004`'s test pins the snap; changing that is a change request against that test, not a quiet edit.
4. **Occlusion (`camera-occlusion.ts`, D-729)** — `resolveCameraArm(pose, rayPort, tier)` where `rayPort`
   is the injected structural `{ raycastScene?(origin, dir, maxDistance, filter?): RayHit | null }`. Five
   samples (`target` plus four `shoulderOffset`-derived points) at `medium` / `high`, **one** ray at `low`,
   **zero** when the port is absent. Arm = `max(minHit.distance − 0.25, CAMERA_ARM_MIN_METRES)`; the eye
   never crosses the target and the `lookAt` target never moves (D-434: the arm shortens, the camera does
   not teleport). When `raycastScene` is absent the arm runs full **and the overlay says
   `occlusion: unavailable`** — `ARCH-004` plumbs the field, this packet feeds it the truth; running
   full-arm in silence is the failure mode that hides a whole feature (D-728).
5. **Follow spring (D-732)** — critically damped, `followStiffness` taken from the active preset,
   evaluated in `update(frame)` from `frame.tick` / `frame.alpha` (the packet rule: frame-rate independent
   or the test cannot pin it). `CameraState.target` is stored raw and never pre-smoothed on the way in.
   Spring state is keyed per followed entity and **cleared in `removeEntity` and `setActiveZones`** —
   D-732 names that leak as a test in *this* packet, not a TODO.
6. **Camera-ray accounting** — the per-frame ray count is exposed on the renderer's existing
   diagnostics/budget readout beside `currentCameraState()`, and asserted as a **count** (5 / 1 / 0). D-729's
   `≤ 0.05 ms/frame` is profiled by hand once, with the number pasted into the PR. `BACKEND_BUDGET_LIMITS`
   is **not** extended: adding a fourth dimension to a canon-derived table (`budgets.ts:4-22` derives the
   three from 06's budget columns; `BudgetLimits` at `:27-31` fixes them) is a change request —
   Notes 4 says where to file it.
7. **`apps/web` stops being a camera.** `DEFAULT_CHASE_CAMERA` and its wrong-pitch comment are deleted;
   `playerCameraTarget(transform)` returns `{ target, presetId }`; `boot.ts:650` composes the frame with
   `cameraFrameFor(target, presetId)` from `@rbr2/render-three`, so no orbit number is ever typed in the
   shell again. The preset name resolves once, at boot, in `dev-flags.ts` beside the existing
   `?renderer=` / `?quality=` / `?debug=` reads: `?cam=` (dev-only, D-407) → `settings.cameraPreset` (the
   additive v1 save-envelope field D-726 names) → `over_shoulder`, with D-1006's default-on-unparseable
   applied at each hop — `dev-flags.ts:136` already has the "unrecognised value → note + default" posture to
   extend rather than reinvent. The resolved preset is then written back through the save service that is
   already wired: `save.updateSettings({ cameraPreset: resolved }, "boot.cam.flag")`, sitting beside the
   `?quality=` write at `boot.ts:341` and flushed by the existing unload handler (`main.ts:167`), so
   D-726's round-trip costs one call and no new save machinery.
8. Document `?cam=` in `docs/ARCHITECTURE.md`'s debug-handle section — the only out-of-package doc edit
   this packet makes uninvited, because D-726 lists it as the decision's stated cost. Anything further is a
   change request.
9. **Re-verify the plan docs against the tree as found, and correct any drift in this PR.** The three
   stale camera claims this packet originally carried as a documentation deliverable — §2.2's numbers for
   `DEFAULT_CAMERA_STATE`, §2.2's claim that `cameraCollisionClear` exists in `camera-rig.ts`, and the
   sub-wave-3B row that assigns "occlusion ray" to `RNDR-005` — were fixed in `docs/ws3/README.md` at
   plan check-in (2026-12-19) and recorded in the "Cross-document reconciliation at plan check-in"
   section of `docs/ws3/00_decisions.md`. What is left is the check: re-read §2.2 and the 3B row against
   the tree at implementation `HEAD`; if a claim has been re-introduced, or this packet's Deliverable 0
   observation contradicts §2.2 as it now stands, correct it in this PR the same way — recorded, not
   silently rewritten, because other packets were drafted against this text. `01_sequence.md` §3's order
   table and D-728 / D-729 are authoritative: occlusion, the preset table and the follow spring are this
   packet's; `RNDR-005` (order 12) is character visuals under the rig.

## Acceptance tests

- **Unit — presets** (`camera-presets.test.ts`, new): all four D-726 names exist and `over_shoulder` is
  first / default; every preset has `pitch > 0` (the sign convention is now *asserted*, which is what was
  missing when `-0.25` shipped); `minDistance < distance < maxDistance` and
  `minPitch < pitch < maxPitch` for every entry, so the table cannot ship internally contradictory;
  `resolvePreset("wide")` returns `wide` while `resolvePreset("wid")` returns `over_shoulder` **and warns**
  (D-1006 — and warned, not silent, so a typo in a URL is findable).
- **Unit — clamps** (`camera-rig.test.ts`): a new case feeds the **shipped** numbers through the rig —
  `over_shoulder`'s distance and pitch at `target.y ≈ 0.95` — and asserts the eye is **above** the target's
  head, which nothing does today; the existing guard case at `:59-62` (`pitch: −π/2`,
  `expect(eye.y).toBe(MIN_CAMERA_HEIGHT)`) **changes meaning** once pitch clamps land, since `−π/2` is
  outside every preset's `minPitch` and the eye never reaches the floor guard — it is repointed to assert
  the pitch clamp, and the world-floor guard keeps a synthetic case of its own (Notes 8); yaw wraps at `π`
  and `−π`; pitch clamps at both bounds with `camera.up.y === 1` asserted in both branches; distance clamps
  at both bounds; `sendCameraCommand({ kind: "zoom", deltaDistance: NaN })` leaves the pose byte-identical;
  a 1000-command yaw spin stays finite and inside the wrap.
- **Unit — occlusion** (`camera-occlusion.test.ts`, new, counting stub port): a hit at 1.2 m gives an arm of
  `0.95 m` (1.2 − 0.25); a hit at 0.4 m gives exactly `CAMERA_ARM_MIN_METRES`, never a negative arm; no hit
  leaves the arm exactly at the preset distance; `tier: "low"` issues **1** ray, `medium` / `high` issue
  **5**, an absent port issues **0** and reports `unavailable`; a hit *behind* the target is ignored; the
  port receives a `QueryFilter` carrying D-729's exclusions; **risk R2** — yaw swung 180° in a single frame
  with a wall 0.4 m away never leaves the eye on the far side of the hit point.
- **Unit — spring** (`render-three.test.ts`): a target that jumps 5 m produces a monotone approach with no
  overshoot past `ε`; at the table's highest `followStiffness` the eye is within `0.05 m` of the target
  after `≤ 0.5 s` of simulated frames (D-420's "damps, never lags"); the result is identical for 60 Hz and
  30 Hz frame stepping; `removeEntity` clears the spring entry, proved by re-adding the same id and seeing a
  fresh start rather than inherited velocity (D-732's leak).
- **Unit — ownership** (`render-three.test.ts`): before any command, `update(frame)` carrying a different
  `camera` still reframes — the existing case at `:466` passes **unedited**, which is the
  character-designer compatibility proof; after one `{ kind: "yaw" }` command, the next 10 frames of
  `setCameraState` with `yaw: 0` do **not** reset the pose, while the `target` inside those same states
  still moves the camera (D-732's half of the split, in one assertion pair).
- **Adapter** (`render-three.test.ts`, the existing mocked-`three` harness): after `setPreset("close")`,
  `currentCameraState()` reports the close preset's distance and the object3D's position reflects the new
  pose; a box placed between target and eye pulls the eye in **and** the ray count grows by the sample
  count, not by entity count (the shape of D-729's cost, asserted rather than hoped).
- **`apps/web`** (`renderer-setup.test.ts`, **new file — the package has no camera test today**):
  `DEFAULT_CHASE_CAMERA` is no longer exported; `playerCameraTarget(t)` returns exactly the keys `target`
  and `presetId` — the *absence* of `distance` / `yaw` / `pitch` keys is the regression guard, because a
  second copy of the numbers is precisely what let `-0.25` contradict `+0.25` unnoticed; preset resolution
  is `?cam=` > save > default, and each of the three inputs, when unparseable, falls through to the next
  instead of throwing (D-1006).
- **Unit — the single source of the numbers** (`camera-presets.test.ts`): `cameraFrameFor(target, "close")`
  and `cameraFrameFor(target, "wide")` differ in exactly the fields the two presets differ in, and their
  orbit values equal the table's entries — asserted by reading `CAMERA_PRESETS`, not by restating literals,
  so editing a preset cannot leave a stale copy of the same literal inside the test.
- **Integration** (`test/boot-*.test.ts`, boot + real adapter + stub backend): the preset chosen at boot
  arrives at `currentCameraState()`; `?cam=close` and `?cam=wide` produce different camera positions.
  Nothing in `test/` or `e2e/` asserts camera geometry today, so this is the first — it is a **wiring**
  assertion and must not be reported as the PAL-2/3 gate.
- **Cross-package**: no contract assertion beyond "it compiles" — this packet changes no shared type (Notes
  2 is a request, not an edit). `pnpm -w run verify` stays green with `packages/shared` untouched.
- **Visual / manual (exit gate 3B's camera lines)**: scroll zooms clamp inside the preset and never roll the
  horizon; `?cam=close` and `?cam=wide` are visibly different on the first frame; `?cam=nonsense` boots
  framed, not black, and warns once; walking into the north wall shortens the arm instead of pushing the
  camera through it; the default chase view frames the player from **above and behind** (the before/after
  still from Deliverable 0 belongs in the PR — this is the one line of the wave's "nothing framed" complaint
  this packet can close). **The drag-to-orbit line is not checkable here**: `PLY-003` (order 9) sends the
  commands and lands after this packet — say that in the PR rather than claiming the gate.

## Definition of done checklist

- [x] `pnpm --filter @rbr2/render-three test` and `pnpm --filter @redbulls-rampage/web test` green — the
      latter currently has **no camera coverage at all**, so "green" here also means the new test file
      exists and fails if anyone re-adds a `distance` key to the shell.
      **Green, measured as the parts** — there is no `pnpm` on this machine (Debt 6), so the root project was invoked
      with a path filter, which collects the same files: `@rbr2/render-three` **15 files / 325 tests** and
      `@redbulls-rampage/web` **6 files / 111 tests**, both exit 0. The shell's camera coverage it asks for exists —
      `boot-camera.test.ts` (11), `dev-flags.test.ts` (8), `renderer-setup.test.ts` (14) — and
      `renderer-setup.test.ts` is the file that fails if a `distance` key comes back to the shell's own table.
- [x] `pnpm -w run verify` green with **`packages/shared/` unchanged in the diff** — the first thing a
      reviewer should check on this packet, because the pull of "just add the four optional fields" is strong
      and the fix is to wait two PRs, not to widen a public interface unilaterally (Notes 2).
      **Not run as named — there is no `verify` aggregate in root `package.json`** (Debt 6); every part of it was run
      on the final tree and is green in the table below. The half that this bullet is actually about holds:
      `packages/shared/` is unchanged both in the commits and in the working tree
      (`git diff --name-only main -- packages/shared` is empty).
- [x] `render-three.test.ts:466` ("lets the frame's camera win, per frame") passes **unedited** — the proof
      the character-designer turntable still works. If it had to change, the compatibility argument is void,
      and with it `ARCH-004`'s no-behaviour-change promise.
      **Passes unedited.** The named test is untouched — `git diff main -- packages/render-three/src/render-three.test.ts`
      is a single hunk at `:533`, and the test sits at `:471` now only because additions above it moved the line number
      this bullet cites. The one test in that file that *was* edited is the differently-named "is overridden by the next
      frame's camera, and says so", which moved to being pinned under `cameraAuthority: "renderer"` and gained a partner
      test that a command's framing survives ten following frames while their `target` keeps carrying the eye.
- [x] `DEFAULT_CHASE_CAMERA` exists nowhere in the tree, and no orbit number lives outside
      `packages/render-three` (a `pitch:` grep under `apps/` must come back empty).
      **Ticked with two measurements recorded, because the bullet as written is stricter than the tree allows.** The
      *constant* is gone: no definition of `DEFAULT_CHASE_CAMERA` remains anywhere, and no orbit number originates in
      `apps/` — `apps/web` now gets every framing from `cameraFrameFor` via `playerCameraFraming`. Two caveats a reviewer
      should not have to rediscover: (a) the `pitch:` grep is **not** empty — `apps/character-designer/src/preview.ts:142`
      still sends its turntable's pitch, and "The character-designer camera" is on this packet's *deliberately left out*
      list below, so moving it is not this PR's to make; (b) the retired name survives as prose in four files, one of
      which — `packages/game-core/src/player/tuning.ts:11` — still cites it as the source of a tuning number. That is
      finding **F-7**, not a claim that the tree is clean of the string.
- [ ] The before/after still from Deliverable 0 is in the PR description, with the observed diagnosis
      recorded even where it contradicts this packet's arithmetic.
      **Not attached — finding F-6.** Two capture attempts on this machine wrote no image files, so the observation half
      of Deliverable 0 is unmeasured here and the tick stays off. What was measured instead: the arithmetic re-checked
      against `main` at `4d81f56` (it stands), and `test/boot-camera-framing.test.ts` (6 tests) showing a resolved
      framing reaching `currentCameraState()` and surviving the frame pump — the behaviour the stills were meant to
      show. Attaching media is a human step (08:178).
- [ ] The overlay reports occlusion truthfully in all three states (five rays, one ray, port absent) — read
      the overlay, not the code: D-728's "not silently run with the feature absent".
      **Cannot be ticked as written — finding F-4.** There is no camera segment on the panel to read. The read side is
      shipped and honest (`CameraRigSnapshot`, exported at `index.ts:82`, read the way an overlay would read it at
      `renderer-setup.test.ts:59`), and all three occlusion states are pinned in code — `occlusion.test.ts`, 27 tests,
      including "treats a renderer with no scene ray as a clear corridor" — but `packages/game-core/**`, where the panel
      is formatted, is this packet's no-touch list. The segment is a change request to the overlay owner.
- [x] Deliverable 9's re-verification done: `docs/ws3/README.md` §2.2 and the 3B row still match the tree
      as this packet found it (both were corrected at plan check-in, 2026-12-19), any drift is fixed in
      this PR with a recorded correction, and `?cam=` documented where D-726 says it must be.
      **Done in this PR.** `docs/ws3/README.md` §2.2 carries a dated correction naming the four camera modules that have
      arrived, the `DEFAULT_CHASE_CAMERA` deletion, and the two gaps still open (no `CameraCommand` sender, no scene for
      `raycastScene` to probe); `docs/RUNNING.md`'s URL-flag table now documents `?cam=` — values, the `preset:distance`
      form, the retired `pitch:` spelling, and the fact that the saved-preset tier is read but not yet writable.
- [x] No `e2e/` change: exit gate 3B's "drag-to-orbit orbit, zoom, occlusion pull-in and preset switching
      visibly work" stays `PLY-003` (order 9) + `RNDR-006` (order 14), the only packets allowed to close it.
      **Held, and re-measured.** `git diff --name-only main` lists no path under `e2e/`; the gate was still run against
      the final build — **7 / 7 pass in 13.9 s**, exit 0, no assertion, bound or case changed.

## Verification record

Branch `task/RNDR-004-camera-ownership`, cut from `main` at `4d81f56` (the merge of `PLY-004`'s PR #42 — newer than the
`941333c` this packet was drafted against, so everything the packet asserts about `main` was re-measured before code).
Node 24.22.1 on this machine; there is no `pnpm` and no `docker` (Debt 5 and 6), so every aggregate script below was run
as its parts.

### Gate results — final tree, 2026-12-21

| Gate | Command actually run | Result |
| --- | --- | --- |
| Full unit | `npx vitest run --config vitest.config.ts` | **exit 0 — 66 files / 1,442 tests pass** (the root project's include globs cover `packages/*`, `apps/*` and `tools/*` in one pass) |
| Camera suites | same config, `boot.test.ts boot-camera.test.ts dev-flags.test.ts renderer-setup.test.ts camera-rig.test.ts camera-follow.test.ts occlusion.test.ts camera-history.test.ts render-three.test.ts` | **exit 0 — 9 files / 245 tests pass** (`render-three` 63, `boot` 53, `camera-rig` 39, `occlusion` 27, `camera-follow` 17, `renderer-setup` 14, `camera-history` 13, `boot-camera` 11, `dev-flags` 8). `occlusion.test.ts` and `camera-follow.test.ts` are new here: the follow spring and the occlusion clamp now have direct coverage of their own contracts, not only adapter-level behaviour |
| Package suites (DoD item 1) | `npx vitest run --config vitest.config.ts packages/render-three`, then the same with `apps/web` | **exit 0** — `@rbr2/render-three` **15 files / 325 tests**, `@redbulls-rampage/web` **6 files / 111 tests**. `pnpm --filter … test` cannot run here (no `pnpm`), so the same root project was invoked with a path filter, which collects the same files the package script would |
| Integration | `npx vitest run --config vitest.integration.config.ts` | **exit 0 — 13 files / 83 tests pass**, incl. the new `test/boot-camera-framing.test.ts` (6 tests: shipped framing, requested preset reaches `currentCameraState()`, `?cam=close` ≠ `?cam=wide`, a boot distance survives the frame pump, distance-only keeps the shipped preset, retired/unparseable spellings change nothing) |
| Lint | `npx eslint .` | **exit 0**, no warnings |
| Typecheck (render-three) | `(cd packages/render-three && npx tsc --noEmit -p tsconfig.json)` | **exit 0** |
| Typecheck (web) | `(cd apps/web && npx tsc --noEmit -p tsconfig.json)` | **exit 0** |
| Typecheck (root tests) | `npx tsc --noEmit -p tsconfig.tests.json` | **exit 0** |
| Build | `(cd apps/web && npx vite build)` | **exit 0** — `✓ 97 modules transformed`, `✓ built in 1.91s`; `index` 906.11 kB raw / 239.60 kB gzip, `rapier` 4,336.73 kB raw / 1,645.19 kB gzip; the >500 kB chunk warning is pre-existing (Rapier WASM chunk), not introduced here |
| e2e | `npx playwright test` (host Chrome + SwiftShader WebGL2) | **exit 0 — 7 / 7 pass in 13.8 s** (re-run on the final tree at 13:51 against a fresh `vite build`; the earlier run on the pre-docs tree was 13.9 s), no assertion, bound or case changed. Recorded caveat: the config's `webServer` command is `pnpm --filter @rbr2/web exec vite preview …`, and a bare run on this machine dies with `Process from config.webServer was not able to start. Exit code: 127` (no `pnpm`, Debt 6). The gate was run by starting the server the config itself names — `npx vite preview --port 4173 --strictPort --host 127.0.0.1` over the same `apps/web/dist`, verified `HTTP 200` — and letting `reuseExistingServer` (true off CI) adopt it. Same artifact, same port, same flags; only the process supervisor differs. A machine with `pnpm` should see the plain command go green |
| `content:validate` | `(cd tools/content-validate && node --experimental-strip-types src/cli.ts)` | **exit 0 — 12 file(s), 446 record(s), 0 error(s), 13 warning(s)**, the same thirteen warnings trunk carries |
| `assets:validate` | `(cd tools/asset-manifest && node --experimental-strip-types src/cli.ts)` | **exit 0 — 1 manifest(s), 2 entry(s), 0 error(s), 0 warning(s)** |
| Container | `pnpm docker:build` | **not run** — no `docker` CLI on this machine (Debt 5). Carried unmeasured, as the merges before it did. |
| `pnpm -w run verify` | — | **not run as named** — no `verify` aggregate exists in root `package.json` (Debt 6); its parts are the ten rows above, all green. |

`packages/shared/` is unchanged: `git diff --name-only main...HEAD | grep '^packages/shared/'` is empty, in the commit
and in the working tree. The four optional `CameraState` fields this packet consumed arrived with `ARCH-004`, so the
pull Notes 2 warns about never had to be resisted — it was already paid for upstream.

### What actually shipped, deliverable by deliverable

| Deliverable | Where it landed | State |
| --- | --- | --- |
| 0 — pre-flight reproduction | nothing in the tree | **not collected.** Two Playwright capture attempts produced no images in this environment (finding **F-6**). The arithmetic diagnosis was re-measured against `main` at `4d81f56` and stands; the observation half of the gate was not run, and the tick is left off rather than described away. |
| 1 — preset table | `camera-rig.ts`: `CameraPresetFrame`, `CAMERA_PRESETS`, `DEFAULT_CAMERA_PRESET_ID`, `cameraFrameFor` | shipped; the row shape is not the packet's — deviation **D-1** |
| 2 — authority + target/angle split | `render-three.ts`: options `cameraAuthority` (`:185`) and `initialCameraFraming` (`:176`), `framingMode()` (`:1023`), `setCameraState` (target + preset only while the rig holds the framing, `:625`), `sendCameraCommand` (`:660`); `camera-history.ts`: `CameraStateHistory.fromFrame` / `.applyCommand` | shipped |
| 3 — clamps | `camera-rig.ts`: `wrapYaw`, `clampCameraPitch`, `clampCameraDistance`, `applyCameraCommand`, `orbitPosition` (world floor only) | shipped; clamps are rig-global, not per-preset — deviation **D-2** |
| 4 — occlusion | `occlusion.ts`: `probeOcclusion` (`:150`), `OcclusionClamp` (`:226`), `approachArmScale` (`:184`), `OCCLUSION_TUNING` (`:72`), `cameraTargetFor` (`:120`); driven in the resolve step at `render-three.ts:992`, with the adapter's own `raycastScene` as the port (`:300`) | shipped; **one** probe ray at every tier rather than D-729's 5/1/0, and the arm eases an arm **scale** rather than snapping to `hit.distance − 0.25` — deviation **D-3**. The probe carries no collider filter, so D-729's `trigger` / `nav` / `crowd_spawn` / `decoration` exclusions are not enforceable from this side — finding **F-3**. Direct coverage: `occlusion.test.ts` (**27 tests**) pins the aim raise, hit-shortening that stops `probePadding` short of the wanted eye, the floor the arm may never pass, the shortened eye landing on the arm between target and wanted eye, release always slower than pull-in at every tier, a pull-in that finishes inside D-1023's window, `reset()` dropping an inherited pull-in, a renderer that cannot answer for the scene reading as a clear corridor, the padding-swallowed-arm branch answering "clear" instead of a negative arm, and an occluder that never clearing parking the arm on its floor |
| 5 — follow spring | `camera-follow.ts`: `FollowTuning` (`:30`), `FOLLOW_TUNING` (`:53`), `exponentialFollowAlpha` (`:83`), `followTargetFor` (`:109`), `CameraFollowSpring` (`:163`), held by the adapter at `render-three.ts:294`/`:348`; `occlusion.ts`'s `PLAYER_CAMERA_TARGET_OFFSET_Y` (`:117` — 1.2 m, D-410's head-height aim, derived from `PLAYER_CAPSULE` rather than invented) | shipped; a frame-rate-independent exponential (α = 1 − e^(−ω·dt)) with lag/advance bounds and a discontinuity refusal, keyed per **quality tier** rather than `followStiffness` per preset — deviation **D-4**. The module note at `camera-follow.ts:48-51` still says the lag bound "does *not* shrink with quality" while the table's shrinks (1.5 / 1.0 / 0.75 m) — finding **F-5**, unresolved. Direct coverage: `camera-follow.test.ts` (**17 tests**) pins elapsed time that cannot be trusted moving nothing, one frame and several landing the same place, an absurd gap closing rather than overshooting, lag held inside each tier's bound across a 240-frame walk at every tier, the bound binding (a spring pinned to the player would fail it), a teleport being refused rather than swept, `reset()` re-seating (and refusing a reset it cannot trust), the focus settling behind a stopped player, and advance staying below lag everywhere |
| 6 — boot seam | `apps/web`: `boot-camera.ts` (`resolveCameraFraming`, `savedCameraPreset`, `describeCameraFraming`), `dev-flags.ts` (`?cam=`), `render-three.ts` (`RenderOptions.initialCameraFraming` → `initialFramingState`, applied at `:339`), `camera-history.ts` (`CameraStateHistory`) | shipped for the two live tiers of the priority chain (`?cam=` then the shipped default), and the winning decision is printed once on the boot log via `boot.ts:442`; **`settings.cameraPreset` is inert** — `SaveSettings` (`packages/shared/src/save.ts:17` area) does not declare the field, so the middle tier can never win today — finding **F-1** |
| 7 — `cameraFrameFor` + delete `DEFAULT_CHASE_CAMERA` | `camera-rig.ts` `cameraFrameFor` (`:187`, warns and falls back to the shipped preset for an unknown id), `apps/web/src/renderer-setup.ts` `playerCameraFraming` (`:109`, a two-line delegation), called at `boot.ts:960` | shipped; `DEFAULT_CHASE_CAMERA` is gone and no orbit number *originates* in `apps/` — but `RenderFrame.camera` is still a complete `CameraState` with `distance` / `yaw` / `pitch` / `fieldOfViewDeg`, because `ARCH-004` froze that shape and the character-designer turntable depends on it. Ownership is therefore enforced by `framingMode()`, not by the type — deviation **D-5** |
| 8 — debug overlay | read side only: `camera-rig.ts` `CameraRigSnapshot` (`:352` — state, `followMode` / `followModeApplied`, `authority`, `targetSource`, `followLagMetres`, `elapsedMs`, `occlusionBlocked` / `occlusionHitEntityId` / `occlusionArmScale`, `history` windowed to `CAMERA_SNAPSHOT_HISTORY_LIMIT` = 8), produced by `ThreeRenderer.cameraRigSnapshot()` (`render-three.ts:874`) beside `currentCameraState()` (`:838`) / `getCameraState()` (`:857`) | **not shipped as a visible segment.** The read side exists, is exported from the barrel (`index.ts:82`) and is exercised the way an overlay would exercise it (`renderer-setup.test.ts:59` reads `cameraRigSnapshot()`); nothing renders it. `packages/game-core/src/core/debug-overlay.ts` — the formatter the panel is built from — carries no camera, preset, follow or occlusion field, and `boot.ts:842`'s `formatDebugOverlay({…})` input passes none. There is no `apps/web/src/ui/debug-overlay.ts`, and the `describeAuthorityMode` / `formatCameraRig` symbols an earlier draft of this row cited do not exist — corrected here rather than left to rot. `packages/game-core/**` is no-touch for this packet (§No-touch), so the missing segment is a **change request to the overlay owner**: finding **F-4** |
| 9 — Wave-3 docs re-verification | `docs/ws3/README.md` §2.2 dated correction, `docs/RUNNING.md` URL-flag table | shipped in this PR |

### Deviations and findings

The deviation register in the plan section above is the **pre-flight** one (what was decided before any
code was written, all seven ticked). This is the **as-built** register: where the shipped code and D-729's
letter part company, and what this packet knowingly leaves for someone else. Both lists are numbered
because earlier drafts of this record used bare `D-1`…`D-5` and "finding 5" without saying which list they
belonged to; the lists are now named — `D-n` pre-flight, `DEV-n` as-built, `F-n` finding — and every
cross-reference in this record points at a row that exists here.

| As-built deviation | D-729 said | shipped | why it is acceptable |
| --- | --- | --- | --- |
| **DEV-1** — preset row shape | "`camera-presets.ts` — the 4 presets as data `{id, distance, pitchDeg, fovDeg, followStiffness}`" | `CameraPresetFrame` (`camera-rig.ts:143-148`) carries `{distance, pitch (radians), fieldOfViewDeg}` only — `over_shoulder` 3.6 / 0.12 / 62, `classic` 6 / 0.25 / 60, `close` 3.2 / 0.18 / 58, `wide` 9 / 0.35 / 66 | The distance/pitch/FOV half of D-726's four rows is frozen by a shared contract test, so a fifth field would be presentation-only. `followStiffness` is genuinely dropped — see **DEV-4**. `yaw` is not in the row because yaw is never preset-owned (the entity's facing drives it; `camera-history.test.ts` pins a preset switch leaving it alone). A preset that ever needs its own yaw adds the field here, not a fifth table |
| **DEV-2** — clamps are rig-global | "each preset carries its own `pitchMin`/`pitchMax`/`distanceMin`/`distanceMax` (D-726)" | one pair for the whole rig: pitch −0.15…1.15 rad, distance 2.5…12 m (`camera-rig.ts:121-124`) | All four presets sit comfortably inside one envelope (max pitch 0.35, distance 3.2…9), so per-preset windows would be four copies of the same answer, and the clamp is what keeps the camera out of the ground and out of the sky — a rig property. **If** a fifth preset wants a window of its own, the bound moves into the row and `clampCameraPitch` / `clampCameraDistance` take the preset |
| **DEV-3** — occlusion is one ray and eases | "ray count by tier: 5 / 1 / 0 … the camera clamps to `hit.distance − 0.25`" | **one** probe ray (`probeOcclusion`, `occlusion.ts:150`) at **every** tier, and the clamp eases an arm **scale** (`approachArmScale` → `OcclusionClamp`) instead of jumping to the hit | This is `D-1023`, the newer decision (2026-12-09), taken verbatim: a single capsule-centre ray plus easing, "the camera never pops". A snapped clamp is exactly what D-1023 was written to stop; `occlusion.ts:59-63` says so. The tier axis was kept for the **rates** (high pulls in over 0.10 s and releases over 0.30 s, low 0.18 / 0.45) rather than for the ray count, which keeps `applyQualityTier` live without paying for five rays. **The cost:** one ray aimed at the capsule centre can pass beside a narrow post the 5-ray fan would catch. D-1023's other four rows (dead zone, pull-in time, no target movement, occlusion state in the overlay) are untouched — and the dead-zone row is the honest reason there is no stickiness constant here: the hysteresis lives in the easing, which never re-crosses a boundary inside one frame |
| **DEV-4** — follow tuning is per tier | "`FOLLOW_TUNING` keyed per **preset** (`followStiffness`)" | `FOLLOW_TUNING` (`camera-follow.ts:53`) keyed per **quality tier**, with a lag bound that *does* shrink with tier (1.5 / 1.0 / 0.75 m) | D-1023 re-tuned the spring "per quality tier, not per preset" (its deviation table, third row), and `applyQualityTier` (`render-three.ts:716`) is the only seam that can change it at runtime. Four identical rows would imply a dial that does not exist. This is also the packet's own open question ("follow stiffness per preset (D-726) vs per quality tier (D-1023)") — decided here for the tuning, while **the two documents still disagree**; that is **F-5** |
| **DEV-5** — the frame still carries the whole orbit | "extend `RenderFrame` with optional `cameraFollow`" (D-1023) / the shell sends `{target, presetId}` (D-729) | `RenderFrame.camera` is still a complete `CameraState` with `distance` / `yaw` / `pitch` / `fieldOfViewDeg`; `cameraFrameFor` (`camera-rig.ts:187`) builds it, `playerCameraFraming` (`apps/web/src/renderer-setup.ts:109`) is a two-line delegation, and `framingMode()` decides whose copy wins | `ARCH-004` added those fields to `RenderFrame` in a release explicitly promised to change no behaviour, and the character-designer turntable is a real consumer of a shell-supplied yaw. Deleting the fields would break that freeze and the WGLD-001 tests. What RNDR-004 could honestly deliver — and did — was moving the **source** of every orbit number into `render-three`, which is what deleting `DEFAULT_CHASE_CAMERA` (Deliverable 7) means. If D-1023's `cameraFollow` field is still wanted, it is a shared-contract change request, not a unilateral edit |
| **DEV-6** — module layout | `camera-presets.ts`, `camera-follow.ts`, `camera-occlusion.ts` | `camera-rig.ts`, `camera-follow.ts`, `occlusion.ts`, plus `camera-history.ts` | Four files, two renames, one addition. `camera-history.ts` is its own module because "which `CameraState` do commands accumulate against" is a different question from "where does the eye sit"; `CameraStateHistory` (window `CAMERA_HISTORY_WINDOW_MS` = 250 ms) carries the accumulator D-729's commands need, and the name dropped "orbit" because the accumulator is mode-neutral. Presets live in `camera-rig.ts` beside the clamps and `DEFAULT_CAMERA_PRESET_ID` because a framing row, its envelope and its fallback are one decision |
| **DEV-7** — naming | "`apps/web/src/renderer-setup.ts` exports `playerCameraTarget()`" | `playerCameraFraming()` | One function, one name change. It returns the framing the shell puts in the frame (a `CameraState`), not the follow target — the target is the spring's business (`cameraTargetFor`, `occlusion.ts:120`). Calling it `…Target` would have reinstated the exact confusion this packet exists to end: two owners for one focus point |

| Finding | What is knowingly not done here | Who owns it |
| --- | --- | --- |
| **F-1** — the middle boot tier is inert | `resolveCameraFraming({url, settings})` reads `settings.cameraPreset`, and `boot-camera.test.ts` pins that a saved `classic` beats the shipped default — but `SaveSettings` (`packages/shared/src/save.ts:17-24`) does not declare `cameraPreset`, so nothing can save it and the tier can never win in the real app. `packages/shared/src/renderer.ts:207` even comments as though the field were part of the v1 envelope. Inert, not wrong | Architecture (save schema). Flagged, not decided — 08:388 |
| **F-2** — no sender for camera commands | `CameraCommand` ("orbit", "zoom", "set_preset", "reset") has a complete receiving side — reducer, clamps, history, the three `authority` modes — and no input path sends one. No packet in `PACKETS.md` owns an input-side camera command; the orbit number a player can change today comes from the turntable (WGLD-001) or not at all | Architecture (packet assignment) |
| **F-3** — the probe has no collider filter | D-729 requires excluding `trigger` / `nav` / `crowd_spawn` / `decoration` colliders. `probeOcclusion` asks the renderer's own `raycastScene` and takes whatever answers: the port carries no layer concept, and this package does not own the collider taxonomy. The only related test covers the no-port case ("treats a renderer with no scene ray as a clear corridor") | whoever builds the first real world scene; the filter belongs at the port boundary |
| **F-4** — the overlay has no camera segment | Deliverable 8's visible panel does not exist. The read side ships and is truthful — `CameraRigSnapshot` (`camera-rig.ts:352`) carries `authority`, `targetSource`, `followMode` / `followModeApplied`, `followLagMetres`, `elapsedMs`, `occlusionBlocked` / `occlusionHitEntityId` / `occlusionArmScale` and the windowed `history`, produced by `ThreeRenderer.cameraRigSnapshot()` (`render-three.ts:874`), exported at `index.ts:82` and read the way an overlay would read it (`renderer-setup.test.ts:59`) — but `packages/game-core/src/core/debug-overlay.ts` (181 lines) contains no camera, preset, follow or occlusion field, and `boot.ts:842`'s `formatDebugOverlay({…})` input passes none. `packages/game-core/**` is on this packet's no-touch list, so the segment is a change request, not an edit here. Consequence: DoD item 6 ("the overlay reports occlusion truthfully in all three states") cannot be ticked from the panel, and is not | the debug-overlay owner (`game-core`) |
| **F-5** — the follow lag bound contradicts its own module note | `camera-follow.ts:48-51` states "The lag bound does *not* shrink with quality, because lag is a legibility feature rather than a fidelity one"; the table nine lines below shrinks it by tier — `maxLagMetres` 1.5 / 1.0 / 0.75 (`:56`, `:62`, `:68`) — and `camera-follow.test.ts:208-209` pins that ordering as an assertion. One of the two is wrong and this packet cannot say which, because D-726 (per-preset `followStiffness`) and D-1023 (per-tier re-tune) still disagree — see **DEV-4**. The numbers stay as shipped (they are what the tests and the running game use) and the comment is left standing rather than quietly rewritten to match the code | Architecture — which of D-726 / D-1023 governs tier-scaling of lag. Flagged, not decided (08:388) |
| **F-6** — Deliverable 0's before/after stills were not collected | Two capture attempts on this machine produced no image files, so the observation half of the pre-flight gate ("the shipped camera is under the floor, looking up") is unmeasured here. What was measured instead: the arithmetic re-checked against `main` at `4d81f56` (Grounding, Notes 6 — it stands), and `test/boot-camera-framing.test.ts`'s six assertions that a resolved framing reaches `currentCameraState()` and survives the frame pump. The stills are still owed, and an agent cannot attach media (08:178) | whoever runs the gate next with a browser that will write a screenshot |
| **F-7** — the retired constant is still cited as a tuning source | `DEFAULT_CHASE_CAMERA` no longer exists anywhere as a definition, but `packages/game-core/src/player/tuning.ts:11` still sources its `walkSpeedMps` scale from "the 6 m camera distance in `DEFAULT_CHASE_CAMERA`" — a citation that now lands on a deleted symbol. The remaining mentions in `apps/web/src/renderer-setup.ts:93`, `camera-rig.ts:174` and `render-three.ts:847` are deliberate history in files this packet owns and stay | the `game-core` player-tuning owner: re-source the citation to `CAMERA_PRESETS.classic` (`camera-rig.ts`) in a follow-up packet |

## Scope budget

**Estimate: 9–12 hours** — the largest packet in 3B: three new modules with three new suites, a
behaviour change to an existing accessor, a boot-time preset-resolution path, and the Deliverable 0
observation that gates the rest. The observation is capped at 45 minutes: if reconciling the two
pitch numbers takes longer than that, the diagnosis in Notes 6 is wrong, and that is a finding to
raise with the architecture owner rather than time to spend quietly. If the packet outgrows the
estimate, `PLY-003` (order 9) already depends on it and slips first — split it before that happens.

Deliberately left out — file a change request.

- A **camera-preset switch in any UI surface**: D-406 allows no settings menu, and Wave 3 contains no UI
  packet at all — the only chrome this wave ships is the debug overlay. `?cam=` is the entire preset
  surface this wave gets (Notes 9).
- **D-729's ray budget as a fourth `BACKEND_BUDGET_LIMITS` dimension** — it would park a non-canon number in
  a canon-derived table and change `checkBudget` semantics for every backend (Notes 4).
- **Per-tier preset variants** (a different framing on `low`): D-729 budgets the *rays*, not the framing.
- **The character-designer camera** (`apps/character-designer/src/preview.ts`) — this packet must not break
  it; moving it onto presets is a designer-tool packet.
- **Snap-to-behind / key-bound / double-click-to-reset orbit** — no canon for it, and `PLY-003` already
  owns the gestures that would trigger it.
- **Speed-reactive FOV**: D-423's "focal length tightens with speed" belongs to the `player_animator`
  contract and to `RNDR-005` (order 12) if anyone wants to spend it there.

## Notes / open questions

1. **The pitch sign is a live bug with a test that hides it, and source alone cannot settle it.** Two files
   disagree about a sign and the only test that touches the value asserts the buggy outcome
   (`camera-rig.test.ts` expects `MIN_CAMERA_HEIGHT`, which is what a camera below the player's feet
   produces). Deliverable 0 exists because of this: the packet is a diagnosis as much as a refactor, and
   "nothing is framed" is the wave's opening complaint. If the observed still contradicts the arithmetic
   here, this packet's Grounding section is what changes — not the observation.
2. **`getCameraState?()` is requested, not taken — and it needs an answer before `PLY-004` merges.**
   `PLY-004` Notes 1 says plainly that D-731's camera-relative movement is "unimplementable as written"
   because `render-three`'s existing `currentCameraState()` is not on `IRenderer`, and offers two fallbacks
   it dislikes: mirror yaw into `game-core` (a second copy of the pose — the same mistake as `-0.25`) or
   keep screen-relative mapping (which is not D-731). Promoting the accessor is the third option, and it is
   *additive and optional*, the exact shape `ARCH-004` argued for. **This packet does not edit
   `packages/shared` regardless**: it files the request in its PR and waits for the architecture-owner
   sign-off (08:370 — "interface changes need architecture sign-off"). `PLY-004` merges at order 7 and this
   packet at order 8, so the answer exists before this packet starts. A reviewer wanting to unblock it
   should read `PLY-004` Notes 1 first.
3. **The `ARCH-004` boundary, one sentence each.** `ARCH-004` owns the shared vocabulary (`CameraCommand`,
   `CameraPresetId`, the optional `CameraState` fields) and the plumbing (the `sendCameraCommand` switch,
   `applyCameraState`'s clamped branch, the `raycastScene` field). **This** packet owns every *number* those
   types carry: the preset table, the clamp bounds, the occlusion policy, the spring constants. If
   `ARCH-004` finds it cannot clamp without a bound, it must **parameterise** — `minDistance` / `maxDistance`
   on `CameraPreset` exist for exactly that — rather than invent constants the renderer then has to
   reconcile against a second set. Two sources of camera truth is the failure mode this packet is structured
   to avoid; the pitch bug is that failure mode already, in the wild.
4. **D-729's budget is not assertable in this repo's terms, so a proxy is asserted and labelled as one.**
   `BACKEND_BUDGET_LIMITS` (`budgets.ts:35-38`) has three canon-derived dimensions and its header says the
   numbers come from 06's budget columns and may not be invented. `≤ 0.05 ms/frame` is a stopwatch claim and
   this suite has no clock. The deterministic substitute is **rays per frame, bounded by sample count rather
   than scene size** — which is the actual scaling risk. A `maxCameraRaysPerFrame` dimension is a change
   request against `budgets.ts`, not an edit inside this packet.
5. **Four presets, two of which this packet cannot verify.** `over_shoulder` and `close` are testable here.
   `shoulder` depends on `shoulderOffset`, which `PLY-004` consumes through the `player_animator` contract
   that lands in `RNDR-005` (order 12) — until then the offset is applied and nothing proves it reads
   correctly. `wide` depends on D-726's "wider FOV for the boss arenas" with no boss zone built (`WRLD-004`
   is order 10 and explicitly does not build its boss variant). Both rows ship with values and a comment,
   not a screenshot: claim two verified framings in the PR, not four.
6. **Why `CameraPresetId` rather than `CameraState.cameraPreset?: string`.** `ARCH-004`'s contract section
   is explicit: the preset identifier is shared and closed so the save envelope, `CameraCommand.setPreset`,
   `CameraState` and this package's table agree on the four names without a runtime validation layer inside
   the renderer. A bare `string` there would scatter bare comparisons across three packages; a union
   declared *inside* `render-three` would hide a type every consumer needs. D-728's "additive optional
   fields in a public interface" is the shape, and `ARCH-004` is what makes it legal here: `CameraState` is
   five required fields today (`renderer.ts:193-200`), so `presetId?` / `shoulderOffset?` / `headHeight?` /
   `followStiffness?` are its **first** optional fields, and `MockRenderer`
   (`mock-renderer.ts:100-102`) plus both apps pass the record straight through. The bookkeeping
   question this bullet used to leave open is closed: D-727 was corrected on 2026-12-19 to the same
   **four** optional fields `ARCH-004` adds, `presetId?` included, and the correction is recorded in
   `docs/ws3/00_decisions.md`. If the architecture owner reverses that at `ARCH-004` approval time, the
   cost stays small and local: `CameraState` drops `presetId`, `cameraFrameFor` keeps the id private to
   the render package, and preset identity lives only in `CameraCommand.setPreset` — nothing else here
   moves.
7. **Occlusion is a port, and it may legitimately be empty for this whole wave.** D-728 assigns the concrete
   `raycastScene` to "the world packet that owns `querySpace`" — `WRLD-004` at order 10, *after* this packet.
   Hence the optional field, hence the loud overlay line when the port is absent, hence ray **counts** as
   the acceptance shape rather than pixels. And hence the boundary that must not be crossed to make the test
   easier: `render-three` never reaches into `physics-rapier`. The render-side scene is built from
   `packages/content` templates with **decorative** collision deliberately not identical to the physics
   colliders; reconciling them is a change request against `WRLD-001` / `WRLD-003`, not a shortcut available
   here.
8. **`MIN_CAMERA_HEIGHT` stays; its name stops implying it is *the* floor rule.** It remains the
   last-resort world-space guard, and its test ("refuses to place the eye under the hallway floor",
   `camera-rig.test.ts:59-62`) is legitimate — it just exercises the guard with a synthetic `pitch: −π/2`
   that the shipped preset never produces. After this packet the *operative* floor rules are the pitch and
   distance clamps plus occlusion, so the test is renamed to say which guard it is, the guard is kept (a
   preset with a pathological `minPitch` is exactly what it catches), and it is **not** folded into the
   clamp logic: one is a fact about the world, the other is a design choice, and merging them is how a
   future preset that legitimately looks downward gets rejected by a number with nothing to say about it.
9. **`?cam=` is dev-only, and that is what keeps it legal.** D-406 permits no settings menu and D-407 permits
   no graphics-quality UI; the preset switch survives only because nothing in `packages/ui` can reach it. It
   joins the `?renderer=` / `?quality=` / `?debug=` family, which is parsed in
   `apps/web/src/dev-flags.ts:70` and surfaced through `main.ts:71` — that file already turns an
   unrecognised value into a note plus a default (`:136`) rather than a throw, which is D-1006 already
   implemented one file over. If a future `packages/ui` packet ever grows a camera panel, that is a
   wave-owner decision, not this packet's.
10. **The spring is render-side and its numbers are not canon.** D-420 fixes the role ("damps, never lags")
    and D-732 fixes the ownership ("render-side spring, `game-core` untouched", spring state cleared on
    despawn). Stiffness values and the per-preset tuning are non-canon engineering numbers, commented as such
    so a later pass can tune them without re-opening a decision. The one part that *is* pinned is the
    frame-rate independence: the spring advances from `frame.tick` / `frame.alpha`, never from
    `performance.now()`, or the 30 Hz / 60 Hz equality test cannot exist.
