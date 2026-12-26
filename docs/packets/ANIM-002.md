# ANIM-002 — run bands and a crouch posture on the same integrator: stride, cadence, arm swing, forward lean and hip height per band, plus a second slower idle breath

**Status**: **IN REVIEW** — spec written at pickup before the code. The code, the nine `A-0`…`A-8` gates, seven
deviations (`PD-1`…`PD-7`) and six findings (`F-1`…`F-6`) are in, every gate in the row's set that this box can run
has run, and the verification record at the end of this file carries the numbers. Branch pushed; **no PR opened** —
no `gh` CLI and no `GITHUB_TOKEN` here (AGENTS §1), so the compare link and the finished body are the hand-over.
**Human owner**: Dan
**Source**: `docs/ws5/01_sequence.md` §"order 3 — `ANIM-002`: run bands and a crouch posture on the same
integrator" (lines 92–106)
**Depends on**: `ANIM-001` — merged, `packages/render-three/src/animation/` (the gait integrator, the tuning
table and the sign table this row bands) · `PLY-006` — merged as **PR #65**, whose `PLAYER_MOVE_TUNING`
supplies the authored walk/run speeds the bands are keyed against and whose `MovementIntent` carries the
crouch action · `PLY-007` — merged as **PR #66** at `6b4d475`, whose `CharacterStance` plumbing
(`stance` → `CharacterLocomotion.apply` → `stepGait`) and authored `crouchPose` are the posture half.
**Blocks**: ALIVE-7's silhouette half, and with it `01_sequence.md:108-109`'s sub-wave 5A exit ("walk, run
and crouch the hallway and see three different silhouettes").
**Satisfies**: ALIVE-7 (`docs/ws5/README.md:46`); **D-759** (`../ws5/00_decisions.md:51-61`); re-asserts WS4
**D-751** rather than replacing it; cites open change request **CR-4-7** (art owns the numbers, as in ANIM-001).
**Written**: at pickup, before any code — `PACKETS.md`'s spec-first convention, as `ANIM-001` did it.

**Branch**: `task/ANIM-002-run-bands-and-crouch-posture`, cut from **`origin/main`** at `6b4d475` (PLY-007's merge,
PR #66). This checkout's local `main` ref is eight commits behind `origin/main` and is not the base — every
"what did this row touch" check is taken against `origin/main`.

**Owned paths** (`01_sequence.md:97-100`): `packages/render-three/src/animation/**` (bands, crouch pose,
idle breath) · `packages/render-three/src/animation/gait.test.ts` "(extended)" — see **planned deviation
PD-1**, the file ANIM-001 actually shipped is `animation.test.ts` ·
`packages/render-three/src/character-visuals.ts` "if the call site needs the crouch flag" — it does not, that
arrived with PLY-007 · `packages/render-three/src/index.ts`.

**Planned deviation, declared before the code (PD-1)**: the row's test path is written `animation/gait.test.ts
(extended)`. No such file exists; ANIM-001 shipped one colocated suite, `animation/animation.test.ts`, and
PLY-007 extended *that* file with its S-1…S-6. Splitting the gait tests into a second file is not this row's
call and would move ANIM-001's gates out from under its own record, so this row's gates extend
`animation.test.ts` and the path difference is recorded here rather than fixed silently.

**Stop conditions** (D-759 and D-758 read as bans): no `AnimationMixer`, no clip, no mixer, no `.glb`, no new
asset of any kind (`01_sequence.md:96`, WS4 D-751) · no capsule or collider change and no
`stance.capsuleHalfHeightMetres` read for anything visual — D-758 keeps the capsule at its authored height
this wave and files the squeeze as **CR-5-2**, not as code here · no edit under `packages/shared/**` (no new
`RenderEntity` field; the stance field PLY-007 already owns is consumed, not widened) · no `game-core` change
(the speeds are PLY-006's and already authored) · nothing under `apps/**` · no physics, no `MovementIntent`
change · no hip bob: no joint translation anywhere, per WS4 **AD-10** · no new debug-overlay segment and no
`RendererStats` field.

---

## Objective

Walking, running and crouching read as three different bodies. The gait table gains **speed bands**, so one
integrator picks a stride, a cadence, an arm swing, a forward lean and a pelvis pitch from how fast the body
is actually moving, and the `crouch` stance picks a shorter stride and a smaller swing than the walk does.
Idle gains a second, slower breath so a stopped crowd is not one sine. No clip, no mixer, no new `.glb`.

## Background

Five facts, each checked against the tree at `6b4d475`, that decide the shape of this row.

- **The wave already authored the speeds.** `packages/game-core/src/player/tuning.ts` ships
  `walkSpeedMps: 3.2`, `runSpeedMps: 5.6`, `crouchSpeedMps: 0`, and `PLAYER_CROWD_TUNING` walks the hallway at
  1.2 m/s. So the band boundary goes between 1.2/3.2 and 5.6, and `crouchSpeedMps: 0` is a *wish cap*, not a
  speed a body is measured at — D-758's crouch stops you accelerating, it does not stop you being pushed.
- **The crouch posture already exists and this row must not re-author it.** PLY-007 shipped
  `LOCOMOTION_TUNING.crouchPose` (all eleven joints, deep flexion) plus `stanceBlend` easing and the
  `towardsCrouch` mix, and its S-2 asserts a crouched body at zero speed is *bent and motionless*. A crouch
  that started striding again here would undo the correction PLY-007 exists for.
- **Phase is distance-driven, so a band is a stride length, and stride length is a property of the
  integrator.** `walkPhase += 2π · metres / stride` (AD-1). Swapping `stride` between bands mid-cycle changes
  what the metres already inside the current cycle were *worth*, which drops or rewinds part of a cycle —
  exactly the "monotonic in travelled metres" clause `01_sequence.md:104-105` asks for in all three bands.
- **There is no hip height in this repo's language.** `hips` is one of the eleven joint *angles*; AD-10 (the
  one that keeps the feet off the floor) forbids a vertical pelvis offset, and `joints.ts` can only write
  `rest · Δ` rotations. So "hip height" per band is pelvis *pitch*, and ALIVE-7's silhouette change is carried
  by stride length, cadence, amplitude and the two pitches. Flagged as **F-1** rather than quietly re-scoped.
- **The idle clause has one word in it: "slower".** ANIM-001's breath is 0.25 Hz on the torso; the head drift
  is 0.11 Hz but it is gated out at speed, so idle-on-the-spot really is one sine for the body. A second,
  slower breath therefore has to be on the body, at a lower rate, and it has to be somewhere ANIM-001's
  `idleBreathPitchRad` amplitude assertions do not already live — the pelvis is the only upright bone no
  ANIM-001 or PLY-007 idle assertion reads.

## Decisions, taken before the code

**BD-1 — a band is a row of the tuning table, keyed by speed, and the `walk` row *is* ANIM-001's table.**
`tuning.ts` gains `GaitBand` (`idle | walk | run | crouch`) and `GaitBandTuning` (stride length, leg swing
amplitude, knee flex, arm swing ratio, cruise forward lean, pelvis pitch) plus `bands`, one frozen row per
band. The `walk` row repeats `strideLengthMetres`, `legSwingAmplitudeRad`, `kneeFlexAmplitudeRad` and
`armSwingRatio` from the flat table, and a gate (A-0) asserts the four stay equal — so ANIM-001's V-1/V-2/V-4
still measure the walk they measured, and the only thing that changed for a walker is which row the numbers
came from. The flat fields stay, because `gait.ts`, `LocomotionEstimator` and four of ANIM-001's gates read
them; **F-2** proposes collapsing one into the other as follow-up.

**BD-2 — the run boundary is between the authored gaits, with hysteresis.** Enter at
`runBandEnterSpeedMetresPerSecond: 2.4`, exit at `runBandExitSpeedMetresPerSecond: 2.0`. That is 0.75× the
authored run speed and 1.3× the authored walk speed, so Roger's two authored gaits land in different bands
with room on both sides, and the 1.2 m/s crowd stays in the walk band. `gaitBandOf` takes the caller's
*previous* band, so a body hovering between 2.0 and 2.4 keeps the band it has rather than flipping every
frame and pumping its stride at the frame rate — the same reason ANIM-001's idle/walk window exists. The
memory lives in `GaitState.band`, per character, not in a module-level latch.

**BD-3 — the stance outranks the estimate, and the idle band uses ANIM-001's own idle speed.** `gaitBandOf`
checks them in that order: `crouch` because posture is told and speed is guessed (PLY-007's S-4: a knockback
slides a bent body along and the pose stream says "walking"); then `speed < idleBlendIdleSpeed` → `idle`,
reusing the existing tuned constant so the two speed-keyed mechanisms can never disagree about when a body has
stopped. `gaitBandOf` is an exported pure function taking `(speed, stance, wasRunning, tuning)` so the gate can
interrogate the boundary at the thresholds themselves, without owning a gait state.

**BD-4 — bands cross-fade, and the cross-fade is inside the phase integrator, not at the pose.** Stride length
is a property of the integrator, so mixing it at the pose would be too late: `stepGait` keeps a smoothed
`runBlend` (time constant `bandBlendTauSeconds`) and integrates
`phase += 2π × metres × mix(1/walkStride, 1/runStride)`. Because the mix is a per-frame lerp of the two
reciprocal strides, the coefficient stays within `[1/runStride, 1/walkStride]` — both positive — so the phase
advance is strictly positive whenever the body travelled, which is the "monotonic in travelled metres in all
three" clause holding *through* a band change rather than only inside one. The shape numbers (amplitude, knee,
arm ratio, lean, hip pitch) are lerped per frame, where a snap would be invisible anyway.

**BD-5 — the crouch band tunes the stride; PLY-007's authored pose stays the posture.** `bands.crouch` is a
shorter stride, a smaller swing, a smaller knee flex and a lower arm ratio than the walk row. The posture
itself — the deep flexion, the symmetrical fold, the `crouchBlendTauSeconds` ease, the fact that a crouched
body at zero speed is motionless — is PLY-007's and this row does not edit `crouchPose` by one degree. What
banding adds is the frames the stance cannot cover on its own: the mid-ease frames, and a crouched body being
slid along, where `towardsCrouch` has not saturated and the stride is still showing through.

**BD-6 — "hip height" is pelvis pitch, and the run band's cruise lean is the run's, not the walk's.**
`bands.run.hipPitchRad` pitches the pelvis forward over the longer stride; `bands.run.forwardLeanRad` is the
torso pitch the run holds at cruise. `walk.forwardLeanRad` stays **0**: ANIM-001's V-4 asserts a walking torso
at constant speed sits inside `idleBreathPitchRad`, so a cruise lean in the walk band is a retune of the walk
look — CR-4-7's (art's), not this row's. `crouch.forwardLeanRad` stays 0 because `crouchPose.torso` already
carries the authored hinge. **F-1** flags that this is pitch, not descended pelvis height.

**BD-7 — the second idle breath is a slower pelvis pitch, not a second sine on the chest.**
`idleSecondBreathHz: 0.1` against `idleBreathHz: 0.25` (2.5× slower), amplitude `idleSecondBreathPitchRad:
0.03`, gated by `1 − blend` exactly as the head drift is, so it vanishes under a stride. Two timescales on the
same bone would read as a limp, wobbling torso; chest at 0.25 Hz and pelvis at 0.1 Hz is a person shifting
their weight while they breathe. It also means a stopped crowd's idle has a rate no ANIM-001 assertion
measured, which is the point of the clause — V-3's `idleBreathPitchRad` amplitude assertion stays literally
true, and A-6 measures the new rate instead.

**BD-8 — what this row does not do, on purpose.** No clip, mixer or asset (D-759). No capsule change
(D-758; CR-5-2 stays a request). No pelvis *translation* (AD-10). No morph, no squash. No new plumbing: the
stance already reaches the gait through `CharacterLocomotion.apply` (PLY-007) and the run already reaches it
through the speed the estimator measures (PLY-006), so `character-visuals.ts` and `render-three.ts` go
untouched and the row's whole surface is the tuning table, one pure function, two `GaitState` fields and one
reported band.

## Deliverables

**D1 — `packages/render-three/src/animation/tuning.ts`.** `GaitBand` and `GaitBandTuning`; four fields on
`LocomotionTuning` (`runBandEnterSpeedMetresPerSecond`, `runBandExitSpeedMetresPerSecond`,
`bandBlendTauSeconds`, `bands`) and two for the second breath (`idleSecondBreathHz`,
`idleSecondBreathPitchRad`); the frozen `bands` record with one row per band, each row carrying the
`amplitudeRange` / `cadenceRange` the exit gate quotes and the `cadenceSampleSpeedMetresPerSecond` those
ranges are quoted at. No behaviour.

**D2 — `packages/render-three/src/animation/gait.ts`.** `gaitBandOf(speed, stance, wasRunning, tuning)`
(BD-2/BD-3, exported because the gate interrogates the boundary directly); `GaitState.band` and
`GaitState.runBlend`; `stepGait` resolving the band, easing `runBlend`, integrating the phase against the
**mixed reciprocal stride** (BD-4), and taking leg amplitude, knee flex, arm ratio, cruise forward lean and
pelvis pitch from the band shape; the second breath riding `hips.pitch` under the same `1 − blend` gate as the
head drift. Every angle still absolute, every phase advance still `2π × metres × (positive coefficient)`, and
`towardsCrouch` unchanged.

**D3 — `packages/render-three/src/animation/locomotion.ts`.** `LocomotionFrameStats` gains
`bands: Readonly<Record<GaitBand, number>>` — how many characters this frame's `apply()` calls put in each
band, summing to `animated`. The per-character band already lives in the per-instance `GaitState`; this is the
frame aggregate that lets a test assert the driver's behaviour without reaching into private state (ANIM-001
**F-4** asked for a public read surface; this is one, in animation's own stats type, not on `RendererStats`).

**D4 — `packages/render-three/src/index.ts`.** Export `gaitBandOf` and the `GaitBand` / `GaitBandTuning` types
beside the ANIM-001 names, so a reviewer, the designer preview and `AUTH`-era callers can read the band table
without a deep import.

**D5 — `packages/render-three/src/animation/animation.test.ts` (extended; see PD-1).** The gates below, in the
file's existing style — explicit frame clocks, hand-built `MotionEstimate`s, `bipedTree()` fixtures read back
through the same sign table the V-gates use.

## Acceptance tests

`packages/render-three/src/animation/animation.test.ts` — pure maths plus plain `three` scene objects, no
WebGL, picked up by `vitest.config.ts` under `pnpm test`.

| Exit-gate clause (`01_sequence.md:103-106`) | Test | What it pins |
| --- | --- | --- |
| (BD-1's own guard) | **A-0** | `bands.walk`'s stride, leg amplitude, knee flex and arm ratio equal the flat `strideLengthMetres` / `legSwingAmplitudeRad` / `kneeFlexAmplitudeRad` / `armSwingRatio`; thresholds sit strictly between the authored walk (3.2) and run (5.6) speeds, above the crowd's 1.2, with the exit below the enter |
| "a body at walk speed gets band `walk`, at run speed band `run`, at crouch band `crouch`" | **A-1** | `gaitBandOf`: 1.2 → `walk`, 5.6 → `run`, 0.5 crouched → `crouch`, 0.0 → `idle`; and at the thresholds themselves (2.39 stays out, 2.4 enters, 2.01 stays in, 2.0 exits). After 40 frames at each speed, `state.band` agrees with the table |
| "each with amplitudes inside the tuning table's documented ranges" | **A-1** | peak `\|leg_upper_l.pitch\|` over a cycle at each sampled speed inside that row's `bands[band].amplitudeRange` — `walk` at 1.2 m/s, `run` at 5.6, `crouch` at 0.5 |
| same clause, the cadence half (D-759's "cadence") | **A-2** | cycles per second measured at each band's `cadenceSampleSpeedMetresPerSecond` inside that row's `cadenceRange`; `strideLengthMetres` strictly `crouch < walk < run` |
| "the crouch band's hip pitch has the tuned sign and a smaller stride" | **A-2** | `hips` pitch, read back through the same sign table `joints.ts` uses, positive at the tuned value for a travelling crouched body and for a running body, and still 0 for a walking one at cruise |
| "phase is monotonic in travelled metres in all three" | **A-3** | 88 frames at 1.0 m/s in each of `walk` / `run` / `crouch`: unwrapped phase never decreases, and cycles completed match `metres / stride` to within one frame |
| (BD-2, BD-4) | **A-4** | a body parked at 2.2 m/s keeps the band it entered the hysteresis window with, in both directions, across 120 frames; and no single frame moves the leg amplitude by more than one `bandBlendTauSeconds` step toward the other band — bands cross-fade, they never snap |
| (BD-4 — the clause that makes banding safe) | **A-5** | a walk→run→walk speed sweep: the unwrapped phase never falls and loses nothing at the wrap, and across every seam the foot's planar velocity is never directed backwards against the body's travel — `Δphase × stride / 2π ≤ metres travelled`, in both bands |
| "zero speed decays to the idle breath and never divides by zero" | **A-6** | 300 frames at zero speed, zero travel: band `idle`, every joint finite, thigh on exactly 0, both breaths at their tuned amplitudes |
| (D-759 "a second, slower breath so a stopped crowd is not frozen in one sine") | **A-6** | upward zero-crossings counted over 3600 idle frames: the torso completes ≈ `idleBreathHz × 60 s` cycles, the pelvis ≈ `idleSecondBreathHz × 60 s`, and the table has `idleSecondBreathHz < idleBreathHz / 2` — two idle rates, measurably different, not one sine twice |
| (ALIVE-7's turn clause, and the driver seam) | **A-7** | through `CharacterLocomotion`: `stats().bands.run` counts the body the estimator has accelerated to run speed, `stats().bands.crouch` counts the body told it is crouching; a 30-frame in-place turn through `+π → −π` at run speed writes every joint finite with the root quaternion untouched, bit for bit |
| (no-regression on ANIM-001) | **A-8** | 120 frames at 1.0 m/s with `stance: "stand"` writes **exactly** the angles the pre-band gait wrote (`bands.walk` equals the flat table, `runBlend` is 0 at walk speed), and an omitted stance still equals an explicit `"stand"` |

Plus the suites already in the file, which must stay green: V-1…V-9b (ANIM-001) and S-1…S-6 (PLY-007). V-3 is
the one at risk — it asserts an idle torso swings within `idleBreathPitchRad`, which is why BD-7 puts the
second breath on the pelvis rather than a second sine on the chest.

Gate set for this row: `pnpm typecheck`, `pnpm lint`, `pnpm test`, `pnpm test:integration` (nothing here changes
it), `pnpm content:validate`, `pnpm assets:validate`, `pnpm build`, `pnpm test:e2e`. `pnpm docker:build` is not
run (no `docker` CLI here; nothing under `deploy/**` touched). Manual: `01_sequence.md:108-109` — `pnpm dev`,
walk, run and crouch the hallway and see three different silhouettes; ANIM-001's **F-3** still governs whether
the booted page can show any of that at all.

---

## Deviations from the packet as written

Declared before the code, as `08_AGENT_WORKFLOW.md` §2 asks for them:

- **PD-1 (path, declared in the header)**: the row's test path is `animation/gait.test.ts (extended)`; the file
  ANIM-001 shipped and PLY-007 extended is `animation/animation.test.ts`. This row's gates extend the latter.
- **PD-2 (owned path not touched)**: `packages/render-three/src/character-visuals.ts`, which the row lists "if
  the call site needs the crouch flag" — it does not; PLY-007 already threads the stance from `render-three.ts`
  into `CharacterLocomotion.apply`. `packages/render-three/src/index.ts` is touched, but only to export
  `gaitBandOf` and the two band types.
- **PD-3 (clause read literally)**: "hip height per band" is implemented as pelvis **pitch**
  (`bands[*].hipPitchRad`), not a descended pelvis. See **F-1** — a vertical offset has no representation in
  this rig's joint language and WS4 AD-10 forbids the only way to fake one.

Added while the gates were being written, and reported rather than smoothed over:

- **PD-4 (tuning differs from `BD-2`'s numbers)**: the shipped thresholds are **enter 4.4 / exit 3.6 m/s**, not
  the 2.4 / 2.0 `BD-2` wrote down. `PLY-006`/`PLY-007` authored the player's gaits in `PLAYER_MOVE_TUNING`
  (`packages/game-core/src/player/tuning.ts`: `walkSpeedMps` 3.2, `runSpeedMps` 5.6, `crouchSpeedMps` 0), and a
  2.0–2.4 window sits *below* the authored walk: Roger's ordinary walk would have been drawn from the run row,
  which is the opposite of ALIVE-7's "a body at walk speed gets band `walk`". The shipped pair brackets the
  authored run instead — exit 3.6 above the walk, enter 4.4 below the run, both far above the crowd's 1.2 and
  above the estimator's jitter floor — with `BD-2`'s shape intact (`exit < enter`, the caller's previous band
  decides inside the window, `walk` is the side it fails to). `tuning.ts`'s band block carries the arithmetic,
  and gate **A-0** pins both numbers against the two authored speeds and the crowd speed so a future re-author
  of either table trips the gate instead of silently moving the boundary under Roger's feet. These are this
  row's own values to pick (D-759), but they are the packet's figures changed, so they are called out in the PR.
- **PD-5 (`A-5`'s foot clause is measured one level down)**: the gate says "no foot's planar velocity is ever
  directed backwards". `stepGait` returns eleven joint angles; the foot roll-out that would produce a planar
  foot velocity is `joints.ts`'s, was ANIM-001's before this row, and is untouched by it. Shipped A-5 asserts
  the invariant that clause rests on, frame by frame, across a 600-frame ramp up through the run band and back
  down: the implied stride of every frame (`travelledMetres ÷ phase step`) stays inside
  `[bands.walk.strideLengthMetres, bands.run.strideLengthMetres]` — never zero, never negative, never outside
  the two rows `BD-4` allows to mix — the worst single-frame forward phase step stays strictly positive (no
  stall, no rewind, no reset, through five wraps of the phase), and the total cycles equal the sum of the
  frames' own strides to nine decimals. A backwards foot on this rig needs a negative phase step, which that
  rules out; the planar velocity itself is not measured, and if it is ever wanted it belongs to a `joints.ts`
  gate, not here.
- **PD-6 (`A-8`'s pelvis is bounded, not bit-exact)**: the no-regression gate compares every joint of every
  walking frame against a reconstruction of the pre-band gait to within 1e-12 **except** the pelvis, where the
  bound is `idleSecondBreathPitchRad × (1 − walkBlend)`. That is the delta `BD-7` intends: `D-2`'s second breath
  is applied under the same `1 − walk` gate as the head drift, and at 1.0 m/s the walk blend has not fully
  saturated, so a fraction of it still reaches the pelvis. `bands.walk.hipPitchRad` is pinned to 0 by **A-0**, so
  the bound isolates the breath and cannot be absorbing a band tilt.
- **PD-7 (band-row shape is read on a dialled tuning, cadence is not)**: `A-1`'s amplitude ranges and `A-2`'s
  per-band pelvis are measured with the row under test dialled into the `walk` slot (`rowAsWalk` in the test),
  because on the stance path `stepGait`'s `towardsCrouch` **replaces** the joints with PLY-007's authored
  `crouchPose` as the stance saturates — a saturated crouch thigh therefore equals `crouchPose.legUpperL.pitch`,
  not `bands.crouch.legSwingAmplitudeRad`, and a saturated crouch pelvis equals `crouchPose.hips.pitch` (0.1),
  not `bands.crouch.hipPitchRad` (0.22). That disagreement is **F-6**. What is *not* dialled: every cadence
  figure and the phase accounting, including the crouch row's (`A-3` drives a real gait with `stance = "crouch"`
  and integrates the real phase), the ordering comparisons (made on the tuning table itself), and `A-2`'s
  240-frame stance sweep, which walks the real path and pins both the saturating pelvis and the overshoot.

## Findings for the design docs

- **F-1 — ALIVE-7's "hip height" needs a decision about the rig, not about gait.** Three bands of pelvis
  *height* is the one silhouette term in D-759 that cannot be expressed as an angle. Either the art pass gives
  the pelvis a driven translation channel (which reopens AD-10 and ANIM-001's foot-plant math, since the foot
  roll-out is derived from the pelvis' travel), or ALIVE-7 should be read as "pelvis pitch per band", which is
  what this row shipped. Either way the clause and the ban on hip bob contradict each other in writing.
- **F-2 — `LOCOMOTION_TUNING` now holds the walk's shape twice** (flat fields and `bands.walk`), which is safe
  only because A-0 pins them equal. The clean end state is `bands.walk` as the single source and the flat
  fields gone, which means `gait.ts`'s phase/crouch code and four of ANIM-001's gates read the band row
  instead — a small refactor with no behavioural content, so it belongs to whichever row next opens the gait
  table rather than being smuggled in here.
- **F-3 — D-758's "crouch halves walk speed" has no authored number to halve.** `PLAYER_MOVE_TUNING.crouchSpeedMps`
  is 0, i.e. Roger cannot walk while crouched at all, so a crouch *band* can only ever be seen by a body that is
  being pushed, knocked or slid — which is exactly PLY-007's S-4 scenario. If the intended look is a crouch
  *shuffle*, the speed belongs to PLY-006's table (and therefore to `game-core`, which this row may not edit);
  if the intended look is a stationary crouch, this row's `bands.crouch` is tuning for a case that only knockback
  reaches. Flagged, not decided.
- **F-4 — CR-4-7 should carry the band numbers.** As in ANIM-001, these are placeholder animation values in
  code that art will re-author (`bands.*`, the two thresholds, the second breath). They live in the one file CR-4-7
  names, so it stays a single-place change.
- **F-5 — the hallway crowd never runs.** `PLAYER_CROWD_TUNING.walkSpeedMps` is 1.2, well under the run
  threshold, so the run band is visible in-game only on Roger. That is presumably deliberate; noting it because
  "walk, run and crouch the hallway and see three different silhouettes" is a Roger-only check.
- **F-6 — `bands.crouch.hipPitchRad` and PLY-007's `crouchPose.hips.pitch` disagree, and the disagreement is
  visible in the pose.** The row says a crouch pelvis tilts 0.22 rad; the authored stance pose says 0.1
  (`LOCOMOTION_TUNING.crouchPose.hips.pitch`), and `towardsCrouch` (`gait.ts`) **replaces** the stride's joints
  with the authored pose as the stance saturates rather than mixing with them. Measured on the shipped stance
  path (`A-2`, 240 frames at 0.5 m/s crouched): the pelvis rises through the ease, peaks at ≈0.112 rad — between
  the two figures, while the row's tilt is in and the authored bend has not fully taken over — then settles back
  to 0.1. So the row's pelvis is partly unreachable, and the row's leg amplitude is unreachable at saturation
  (see **PD-7**). Two ways out, neither of them this row's to pick: delete the unreachable fields and say the
  crouch's posture is entirely PLY-007's, or have `towardsCrouch` mix the band row with the authored pose instead
  of overwriting it. Both touch PLY-007's pose handling and S-5's assertions, and the second is F-1's question
  asked from the other side. `A-2` pins the overshoot as a fact of the shipped gait — upper-bounded at
  `crouchPose.hips.pitch × 1.25` — so when whichever fix lands, the gate notices. Flagged, not decided.

---

## Verification record

Written after the gates, with the commands and the output that came back. Everything below ran from the repo
root on `task/ANIM-002-run-bands-and-crouch-posture`, cut from `origin/main` at **`6b4d475`** (PR #66 — PLY-007's
merge, which is the crouch posture this row bands), with `node` 24 / `pnpm` 12 from `~/.local/share/pnpm/bin`. The
checkout's **local** `main` ref is eight commits behind `origin/main`, so every "what did this row touch" check
below is taken against `origin/main`, not the stale local one.

### What shipped

| File | What went in |
| --- | --- |
| `animation/tuning.ts` | `GaitBand`, `GaitBandTuning` (the six terms `BD-1` names, per row) and `LOCOMOTION_TUNING.bands` — four frozen rows — plus `runBandEnterSpeedMetresPerSecond`, `runBandExitSpeedMetresPerSecond`, `bandBlendTauSeconds`, `idleSecondBreathHz`, `idleSecondBreathPitchRad`. **PD-4** covers why the two thresholds are 4.4 / 3.6 and not `BD-2`'s 2.4 / 2.0. |
| `animation/gait.ts` | `gaitBandOf()` — stance first, then the idle window, then the run band, with `GaitState.band` as the hysteresis memory (`BD-2`, `BD-3`); the phase integrator mixes the rows' **reciprocal strides** under a smoothed `runBlend` (`BD-4`); the row shape terms lerp per frame; `BD-6`'s cruise lean and pelvis pitch; `BD-7`'s second breath on the pelvis under `1 − walk`; the `crouch` row feeding the `stanceBlend` ease that `towardsCrouch` then overrides at saturation (**F-6**). |
| `animation/locomotion.ts` | `apply()` takes the caller's `CharacterStance` and passes it as `stepGait`'s fifth argument; `LocomotionFrameStats.bands` is **D-3**'s readout — how many characters were drawn from each row this frame, counted once per character off `entry.gait.band` after the step. |
| `src/index.ts` | `gaitBandOf`, `GaitBand`, `GaitBandTuning` through the barrel, and nothing else (**PD-2**). |
| `animation/animation.test.ts` | the `ANIM-002 gates` block: A-0 … A-8, on `sampleBand` / `rowAsWalk` / `motionAt` helpers (**PD-7**). |

Nothing else in `packages/**`: `git status --short` after the last gate run lists exactly those five files modified,
plus the packet paperwork (`docs/packets/ANIM-002.md` new, this row in `PACKETS.md`, the delivery entry in
`docs/packets/LOG.md`) in the same commit. `character-visuals.ts` untouched (`PD-2`); `joints.ts`,
`render-three.ts`, `packages/shared/**` and `packages/game-core/**` untouched — this row reads
`PLAYER_MOVE_TUNING`'s authored speeds in a gate, it does not edit them.

### The table as shipped

| row | stride m | pelvis pitch rad | leg swing rad | knee flex rad | arm ratio | cruise lean rad |
| --- | --- | --- | --- | --- | --- | --- |
| `idle` | 1.4 | 0 | 0 | 0 | 0 | 0 |
| `walk` | 1.4 | 0 | 0.5 | 0.65 | 0.6 | 0 |
| `run` | 2.0 | 0.12 | 0.72 | 0.85 | 0.6 | 0.1 |
| `crouch` | 0.9 | 0.22 | 0.34 | 0.45 | 0.4 | 0 |

Thresholds **enter 4.4 / exit 3.6 m/s**, `bandBlendTauSeconds` **0.18**, second breath **0.1 Hz at 0.03 rad**
(the `BD-7` figures, unchanged). `A-0` pins the `walk` row equal to ANIM-001's flat table (1.4 / 0.5 / 0.65 /
0.6), pins the two breath fields non-zero, slower and smaller than `idleBreathHz` / `idleBreathPitchRad`, and
pins `exit < enter` with the enter below `PLAYER_MOVE_TUNING.runSpeedMps` (5.6) and the exit above its
`walkSpeedMps` (3.2), both above `PLAYER_CROWD_TUNING.walkSpeedMps` (1.2).

### Gate results

The nine `ANIM-002` gates are `it()` blocks in `animation.test.ts`; "focused" is that file run alone.

| Gate | What it actually asserts | Result |
| --- | --- | --- |
| **A-0** | `bands.walk` equal to the flat table field by field; thresholds bracket the authored gaits and the crowd; `exit < enter`; breath fields non-zero, slower and smaller than the first breath | **pass** |
| **A-1** | `gaitBandOf` at walk/run/idle speed and under `crouch` (stance outranks speed, `BD-3`); both thresholds inclusive and the window resolved by the caller's previous band; a real gait agrees with the pure function after 40 frames; each band's peak thigh inside that row's `amplitudeRange`; a saturated crouch thigh still equal to `crouchPose.legUpperL.pitch` (this row left PLY-007's pose alone) | **pass** (**PD-7**) |
| **A-2** | cadence in range per band **and** equal to `speed / row stride` to 6 decimals; stride and amplitude orderings `crouch < walk < run`; pelvis pitch equals the row's at cruise per band; on the real stance path the tilt stays positive for all 240 frames, saturates on PLY-007's authored 0.1 and peaks mid-ease at 0.110–0.115 (**F-6**) | **pass** |
| **A-3** | per band, after 400 settling frames: worst single-frame phase step strictly positive through five wraps, and the unwrapped total equal to `2π × metres / row stride` to 8 decimals; cycles-per-metre `crouch > walk` and `run < walk` | **pass** |
| **A-4** | through `CharacterLocomotion`: 90 approach frames uncounted, tally zeroed, then 30 frames parked at 4.0 m/s inside the 3.6–4.4 window — arriving from 5.6 it stays `run` (≥28 of 30, `walk` exactly 0) with the pelvis still past the walk row's tilt; arriving from 3.2 it stays `walk` (`run` exactly 0); largest single-frame pelvis move `< 0.2 rad`, thigh `< 0.6 rad` | **pass** |
| **A-5** | 600-frame continuous ramp up through the run band and back: implied stride per frame inside `[1.4, 2.0]`, worst forward step > 0, total cycles equal to the frames' own strides to 9 decimals, band `run` at the top and `walk` on arrival | **pass** (**PD-5**) |
| **A-6** | 300 frames at zero speed: band `idle`, all four leg joints exactly 0.0, phase frozen after the stop, no `NaN`; then 3600 standing frames counted by upward zero-crossing — torso at `idleBreathHz`, pelvis at `idleSecondBreathHz` (each ± one crossing, pelvis strictly fewer), torso peak within 5e-4 of `idleBreathPitchRad` and pelvis peak within 5e-4 of `idleSecondBreathPitchRad` | **pass** |
| **A-7** | driver tally is per-frame, not lifetime: 90 frames with one body running at 5.6 m/s and one crouching at 0.5 m/s tallies `{run: 1, crouch: 1, walk: 0, idle: 0}` with `animated: 2`; and after 40 settling frames, 30 frames of turn through the ±π seam keep `bands.run` at 1 every frame, every node quaternion finite, and the instance root bit-for-bit the caller's | **pass** |
| **A-8** | 120 frames at 1.0 / 1.2 / 3.2 m/s against a reconstruction of the pre-band gait: every joint within 1e-12, phase within 1e-12, pelvis within `idleSecondBreathPitchRad × (1 − walkBlend)` | **pass** (**PD-6**) |

| Repo gate | Command | Result |
| --- | --- | --- |
| Focused | `pnpm exec vitest run packages/render-three/src/animation/animation.test.ts` | **pass** — `Test Files 1 passed (1)`, `Tests 30 passed (30)` (21 pre-existing V-/S- gates + 9 new A- gates) |
| Unit | `pnpm test` | **pass** — `87 files / 1,961 tests` (+9 over `PLY-007`'s 87 / 1,952; the whole delta is `animation.test.ts`) |
| Integration | `pnpm test:integration` | **pass** — `20 files / 136 tests`, unchanged |
| Typecheck | `pnpm typecheck` | **pass** — 16 projects + `tsconfig.tests.json`, exit 0 |
| Lint | `pnpm lint` | **pass** — `eslint .` exit 0 |
| Build | `pnpm build` | **pass** — exit 0, `✓ built in 5.27 s`; `index` 997.87 kB (PLY-007 measured 995.50), `three.webgpu` 744.41 kB, `rapier` 4,336.73 kB — the >500 kB chunk warning is the pre-existing one |
| Content | `pnpm content:validate` | **pass** — 15 files / 472 records / 0 errors / 3 warnings, all inherited |
| Assets | `pnpm assets:validate` | **pass** — 1 manifest / 2 entries / 0 errors / 0 warnings |
| e2e | `pnpm test:e2e` | **not run** — no Chrome / Playwright browsers on this box; the row changes renderer behaviour, so CI must show it green |
| `docker:build` | `pnpm docker:build` | **not run** — no `docker` CLI here; `deploy/**` and the build config untouched |

### How three of the gates had to be written

- **A-4 and A-7 count inside a dark window.** `LocomotionEstimator` ramps its speed estimate up from a standing
  start, so a body driven from frame 0 genuinely spends its first frames in the `walk` band on the way to the run
  band. Both gates drive the approach uncounted (90 frames for A-4, 40 settling frames for A-7's seam clause), zero
  what they tally, and then count. A-4's counted window is 30 frames — half a second, far past the row's 0.18 s
  ease — so what survives is the hysteresis, not an ease that is still running.
- **A-6's breath counts are upward zero-crossings with a one-crossing tolerance.** The window's phase at both edges
  is arbitrary, so each count is `rate × 60 s ± 1` over a 3600-frame stand. The ratio (pelvis strictly fewer than
  torso) and both amplitudes (within 5e-4 of their tuned pitch) are asserted separately and tightly.
- **The crouch row's shape is read dialled** (`rowAsWalk`), for the reason `PD-7` gives. Cadence and phase — the
  parts of `BD-5` that survive the stance override — are read on the real stance path in A-3.

### Smoke

Not run, and nothing attached. There is no display, browser or Playwright browser on this box, and screenshots
of a moving biped are the evidence this row would need (`08` §178). What a human should look at, on Roger (F-5:
the hallway crowd never reaches the run band): cross 4.4 m/s and watch the stride break into the run row's
longer, faster, more-amplitudeed step; ease back below 3.6 m/s and watch it stay run until the threshold rather
than flip-flop; hold `Crouch` and watch the pelvis pitch to PLY-007's authored tilt with a small overshoot on the
way (F-6); stand still for ten seconds and watch the pelvis breathe at 0.1 Hz under the chest's 0.25 Hz.


