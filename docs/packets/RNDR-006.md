# TASK PACKET: RNDR-006 — Visual smoke: the rendered frame proves a character is on screen, gestures move the rig, and a wall stops Roger

## Packet ID

RNDR-006 — this file. Row 14 of [`../../PACKETS.md`](../../PACKETS.md)
("Camera + input validation: visual smoke tests for orbit/zoom/character-visible, with measured
thresholds rather than screenshot diffs", wave 3). Claimed off `main` at `2f24843` (PLY-005's merge,
PR #49) onto branch `task/RNDR-006-visual-smoke-e2e`.

## Workstream

WS3 — Render / Visuals. Wave 3's "Camera + input validation" row: this packet adds no gameplay, no
flow, and no content. It adds one **gate file** and the measurement record that makes its thresholds
defensible.

## Objective

`pnpm test:e2e` grows a third spec that looks at the **rendered frame** and at **real gestures**, so
the things row 13's spec can only assert structurally are asserted visibly: a booted page shows a
character rather than a fallback capsule, dragging the canvas swings the rig by the amount the
gesture module's own constants predict, the wheel dollies the camera and stops at the rig's limits, an
idle rig holds its framing, and Roger walking north into the authored perimeter wall is stopped by
the **collider**, not by a bounds clamp.

Per R4 and `docs/ws3/01_sequence.md:290-300` there is **no screenshot diff in this packet at all**.
The frame is asserted with counted pixel statistics taken through a canvas probe, and every floor is
stated next to the number a SwiftShader box actually produced, so that a future threshold change is a
decision with a diff rather than a fudge to make red go green.

## Owned files / paths

- `e2e/visual-smoke.spec.ts` — created. The whole deliverable.
- `e2e/README.md` — updated: the spec table, how to run it, the WebGPU flag, and the stale
  "Roger cannot be walked" coverage note (declared deviation **DEV-1**).
- `docs/packets/RNDR-006.md` — this file.
- `docs/packets/README.md`, `docs/packets/LOG.md`, `PACKETS.md` — row 14's paperwork (AGENTS §3).

### Explicitly not owned, and not touched

- `playwright.config.ts` — the WebGPU case brings its own browser launch with
  `--enable-unsafe-webgpu` instead of changing the shared `CHROME_ARGS`. Adding it globally would
  flip the **auto** backend for every unpinned navigation, and
  [`e2e/character-assets.spec.ts:171`](../../e2e/character-assets.spec.ts) navigates `page.goto("/")`
  with no `?renderer=` pin. See R6-7.
- `apps/web/**` and `packages/**` — no production or package code changed, no new debug seam added,
  no existing seam loosened. Two numeric constants the spec needs are **restated** with a citation
  (R6-8), which is the convention [`e2e/smoke.spec.ts:58-61`](../../e2e/smoke.spec.ts) already sets
  for `FIXED_STEP_SECONDS` and `PLAYER_SPAWN`.

## No-touch files / paths

- `packages/shared/**` — Architecture-owned (08:265). Nothing here needs it.
- `docs/context/**` — read-only for agents (08:417); anything wanted there is a change request below.
- `apps/web/src/**`, `packages/**`, `assets/characters/**`, `packages/content/json/**` — read-only
  inputs to this packet.
- `test/**`, `e2e/smoke.spec.ts`, `e2e/character-assets.spec.ts`, `tools/ci/**`,
  `.github/pull_request_template.md`.

## Context docs

- `docs/context/07_TECH_ARCHITECTURE.md` — the boot pipeline, the fixed loop, the debug overlay's
  field list (07:389), the backend refusal screen (07:399).
- `docs/context/08_AGENT_WORKFLOW.md` — packet discipline (08:93, 08:162), branch/PR rules
  (08:199, 08:215, 08:223), evidence rules (08:178, 08:446).
- `docs/context/06_ART_VISUALS.md:290-300` — why literal-pixel assertions and golden screenshots are
  banned, and what to assert instead.
- `docs/ws3/01_sequence.md` — R1–R4 (the camera/input readiness rules), PAL-1/2/3, and RNDR-006's
  scope line; `docs/ws3/02_interfaces.md` and `docs/ws3/03_packetplan.md` for the packet's position
  between RNDR-004 (framing) and RNDR-007 (the input follow-up).
- Prior packets: [RNDR-005](RNDR-005.md) (the asset-source seam, the fallback vocabulary),
  [PLY-005](PLY-005.md) (row 13's reconciliation of the character gate, F-8's binding rule),
  [SMOKE-001](SMOKE-001.md) (this directory's first gate and its coverage gap).


## Canon refs

- **D-701 / D-702** — WebGPU first, WebGL2 fallback, both real. RNDR-006 re-asserts the fallback boots
  and paints, and separately re-asserts the WebGPU path reaches `reached: loop-started` (R4).
- **D-735** — an unreachable character asset draws the descriptor **and names itself**. RNDR-006
  asserts the naming is legible **in pixels**, not only in a report.
- **D-726** — `?cam=` is the dev handle on the rig's initial framing; the rig owns clamping.
- **D-716** — the boot report's degradations; one `character-visuals:<assetId>` per fallback
  (`apps/web/src/boot.ts:1030-1037`).
- **PAL-1** — "a character asset source that stops being served degrades to a hallway of grey
  capsules" was named as a risk. Row 13 proved the *naming* half; this packet proves the *you can see
  it* half, both ways round.
- **PAL-3** — "a bounds clamp reappearing in game-core or boot": the north-wall assertion is written so
  that a position clamp, a collider-less prop, or an accidental teleport back to a spawn point all
  redden it.
- **R1–R4** (`docs/ws3/01_sequence.md`) — gesture deltas match authored sensitivity within a stated
  tolerance, zoom respects clamps, an idle camera does not drift, pixel probe over screenshot diff, and
  measured numbers recorded because SwiftShader is deterministic but not predictable.
- **08:446** — the Playwright gate must pass on the WebGL2 fallback. **08:178** — evidence is attached,
  and an agent cannot attach screenshots, so the recorded numbers *are* the evidence.

## Contracts consumed

Every seam below was read off `main` at `2f24843` and then measured live in the built page (probe
rounds 1–3; `/tmp/rndr006-probe.json`, `/tmp/rndr006-probe2.json`, `/tmp/rndr006-webgpu.json`).

| Seam | Defined at | What this packet reads |
| --- | --- | --- |
| `window.__rbr2__` | `apps/web/src/boot.ts` (debug handle) | `loop.stats.ticks`, `report()`, `renderer.getCameraState()`, `renderer.characterVisualReport()`, `physics.world.getTransform("player.roger")`, `physics.world.setTransform()` — and **nothing body-shaped**, which is **F-6** |
| `boot.report()` | `apps/web/src/boot.ts:1144` | `reached`, `backend`, `qualityTier`, `errors[]`, `messages[]` (incl. `character-visuals:<assetId>`) |
| `renderer.characterVisualReport()` | `packages/render-three/src/character-visuals.ts:104-111` | `source`, `placement`, `instances`, `rigInstanceCount`, and `fallbacks[]` of `{entityId, assetId, reason, detail}`. There is **no** `rigs`, `fallbackAssetIds` or `assetRequests` field — the first draft of the spec asserted one of those shapes and every read of it was `undefined` |
| `renderer.getCameraState()` | `packages/render-three/src/camera-rig.ts` | `yaw`, `pitch`, `distance`, `fieldOfViewDeg`, read before/after every gesture |
| `physics.world.setTransform` | `packages/physics-rapier` | the only deterministic way to place the player under real gravity (precedent: `e2e/smoke.spec.ts:406-422`) |
| Overlay `chars:` segment | `apps/web/src/boot.ts:1046-1056` | `chars: N rigs · M instances [ · K fallbacks (<first assetId>: <detail> [ +P more])]` — asserted as text against that exact template |
| Gesture gains | `apps/web/src/camera-gestures.ts:74-92` | `CAMERA_ORBIT_RADIANS_PER_PIXEL`, `CAMERA_PITCH_RADIANS_PER_PIXEL`, `CAMERA_ZOOM_METERS_PER_WHEEL_PIXEL` — read **in the page** by importing the app's own module, so there is one source of truth |
| Rig clamps | `packages/render-three/src/camera-rig.ts:121-124,144` | `CAMERA_PITCH_MIN/MAX = -0.15 / 1.15`, `CAMERA_DISTANCE_MIN/MAX = 2.5 / 12`, preset `over_shoulder = { distance: 3.6, pitch: 0.12, fov: 62 }` |
| Player capsule | `packages/physics-rapier/src/backend.ts:25` | `PLAYER_CAPSULE = { radius: 0.35, halfHeight: 0.6 }` — **restated** in the spec (R6-8). It cannot be cross-checked against the live body; **F-6** says why and what guards it instead |
| North wall | `packages/content/json/props/north_entrance.json`, record `prop.wall.north_entrance_perimeter_north` | `bounds.min.z = -24`, `bounds.max.z = -23.8` — read from disk by the spec, never typed in |
| Asset urls | `packages/render-three/src/character-assets.ts` (`characterAssetPaths`) | the two `_body_base.glb` urls whose aborted route produces the fallback |

## Contracts produced or changed

**None.** No interface, event, content id or url is introduced or altered, and nothing in
`packages/shared/**` is touched — so no architecture packet and no shared-interface approval is needed.
The deliverable is one test file plus documentation.

## Content IDs touched

Read-only, never written: `char.roger` and `char.generic_hall_monitor` (fallback naming),
`prop.wall.north_entrance_perimeter_north` (the wall-stop assertion), `zone.north_entrance` (the pack
whose props the collider install covers).

## Predecessor state (measured, `main` at `2f24843`)

- `pnpm test:e2e` is **11 tests in 2 files**. `e2e/character-assets.spec.ts` (row 13) already proves the
  five served urls answer with the committed bytes, that `characterVisualReport()` says
  `2 rigs · 2 instances · 0 fallbacks`, that the panel prints those words, and that an aborted
  `/assets/characters/**` names both bound assets. **Not one of them looks at a pixel.**
- `apps/web/src/camera-gestures.ts` ships and is wired into `main.ts`, and has unit tests only. No e2e
  test has ever moved the camera with a mouse.
- The seams the packet needs all answer in the built page: `renderer.getCameraState()`,
  `renderer.characterVisualReport()`, `physics.world.getTransform()/setTransform()`, `loop.stats.ticks`.
  `physics.world.getBody()` does **not** — it was listed in the table above before it was tried (F-6).
- `docs/context/06_ART_VISUALS.md:290-300` bans asserting literal pixel values and golden screenshots;
  R4 asks for a counted pixel probe plus recorded numbers.
- **Pointer lock is the trap.** The shell calls `requestPointerLock()` on `pointerdown`
  (`camera-gestures.ts`). Measured in headless Chrome with no override (probe round 2): the lock *is*
  granted (`document.pointerLockElement === #game-canvas`), but the adapter's `pointerlockchange`
  handler never runs (`pointerLocked: false`, `pointerLockChanges: 0`), so the adapter stays on its
  client-translation path while Chromium freezes `clientX` under lock. A 200 px drag produced
  **yaw delta 0.0**. Probe round 1 saw the same: no yaw, no pitch, no zoom change from gestures at all.
- With `requestPointerLock` overridden to reject (the app's own documented fallback: "left-drag still
  orbits", `camera-gestures.ts:25`), the same drag is exact: 100 px of translation →
  `deltaYaw = 0.4363323 rad` = 100 × 0.25°/px, and the reverse drag returns yaw to `-1.2e-16`.
- Clamps measured by dragging and wheeling past both ends: pitch saturates at `+1.15` / `-0.15`, distance
  at `12` / `2.5` — identical to `camera-rig.ts:121-124`.
- Wall geometry read from the content pack the app loads: `prop.wall.north_entrance_perimeter_north` bounds
  `z ∈ [-24, -23.8]` at `x ∈ [-36, -2]`; walking north from `z = -18` with `KeyW` held stops at
  `z = -23.4479` and stays there for 600+ ticks (`x` drift `-0.0035`). The `0.35` in that arithmetic is the
  shipped constant, not a live read (**F-6**).
- Fallback measured two ways: aborting `**/assets/characters/**.glb` gives `loop-started`, a ticking
  loop, `instances: 0`, two `fallbacks`, and the segment
  `chars: 0 rigs · 0 instances · 2 fallbacks (char.generic_hall_monitor: … +1 more)`. Aborting only
  `**/assets/characters/manifest.json` gives **`2 rigs · 2 instances` and zero fallbacks** — the
  renderer's default layout takes over, so the manifest is the wrong lever (R6-6).
- Pixel statistics measured in a `240×360` frame-centre box on the served page: warm (non-background)
  pixels `10 826`, distinct colours `265`. Same box on the `.glb`-aborted page: warm `0`, distinct `533`.
  A box 200 px above centre measured `549` warm and `202` distinct — the ceiling light is in it, which is
  why the control is a ceiling on the *character* box and not a flatness claim (F-4).
- WebGPU measured under `--enable-unsafe-webgpu`: `reached: loop-started`, `backend: "webgpu"`, no fatal.
  Under the repo's stock `CHROME_ARGS`: `reached: "capabilities"`, `fatal: true`,
  `No graphics adapter available — this browser or device is not supported.`

## Design decisions

### R6-1 — a counted pixel probe, in-page, with the measured number beside every floor

No `toHaveScreenshot`, no hash, no diff (`06_ART_VISUALS.md:290-300`, R4). The spec pulls
`canvas.toDataURL()` out of the page, decodes it on a 2D canvas **in the same page**, and counts three
statistics over a named box: **warm pixels** (a colour ≥ 32 away from *every* colour found in a 5×5
corner sample — the frame's own background, so no background rgb is hard-coded), **distinct colours**,
and the **modal colour's share**. Floors sit near half of what was measured, and the measured number is
printed with the assertion so a red run shows its measurement rather than only its threshold:

| Statistic | Measured (`240×360` centre box) | Floor in the spec |
| --- | --- | --- |
| warm (non-background) pixels | 10 826 | ≥ 3 000 |
| distinct colours | 265 | ≥ 120 |
| modal colour share | 49.8 % | ≥ 20 % |
| warm pixels, background control box above centre | 549 | ≤ 1 500 |
| distinct colours, background control box | 202 | ≤ 400 |

**Why a control box:** R4's "above a floor against a known flat background" needs a reference, and
asserting "the hallway is uniform" is a claim about art. Measuring a box the player is *not* standing in,
in the same frame, makes the floor self-calibrating: if the art changes, both numbers move, and the
control's ceiling catches it before the character floor becomes meaningless.

### R6-2 — the character-visible oracle is differential, not a magic number

A threshold alone cannot tell "the character is on screen" from "the hallway is busy". So the pixel claim
is made **twice at the same geometry, with the asset source as the only variable**: the served page must
clear the warm floor (measured 10 826) and the `.glb`-aborted page must fall **below** it (measured 0 —
grey descriptors are not warm). That pair is what makes PAL-1's grey-capsule regression impossible to
miss; either half alone is weak. Both pages also assert the report halves (`instances ≥ 2` vs
`instances = 0` with both names), so a pixel shift and a binding change cannot cancel each other out.

### R6-3 — gestures are measured with pointer lock refused, and that is declared

Every gesture test installs an init script that makes `requestPointerLock()` reject — the app's own
supported no-lock path (`camera-gestures.ts:25`: "left-drag still orbits"). This is not a shortcut around
a hard assertion: measured evidence (Predecessor state) says that under a *real* lock in this browser the
adapter never learns it is locked, so no mouse movement moves the rig. An assertion written against the
locked path would be asserting a bug (F-1), not the camera. The locked path stays covered by
`camera-gestures.test.ts`; RNDR-006 covers the rig-and-pixels path and flags the lock finding instead of
papering over it.

### R6-4 — deltas are asserted against the authored sensitivity, near-exactly

Rather than "yaw changed materially", the spec derives the expected delta from the gains declared in
`apps/web/src/camera-gestures.ts:74-92` (`0.25°/px` orbit and pitch, `0.005 m` per wheel pixel) and
asserts the measured delta equals `translation × gain` to `1e-6`. Measured agreement was exact to the
displayed digits (100 px → `0.4363323 rad`, predicted `0.43633231`). The three extra checks that stop the
arithmetic being tautological: the reverse drag returns yaw to the start, the pitch and distance clamps
land on `camera-rig.ts:121-124`'s values read through the live rig, and one wheel notch — 100 wheel units,
the unit `@rbr2/input` normalises at `WHEEL_LINE_PIXELS = 40` — moves the rig by `100 × 0.005 = 0.5 m` in the
direction the sign convention in `camera-gestures.ts:82-92` predicts. R1's "within a stated tolerance" is met
with a tolerance of `1e-6` rad / `1e-6` m rather than a fudge band, and the tolerance itself is a constant in
the spec with a comment.

**The clamps have to be reached in notches, never in one scroll.** `MAX_GESTURE_PIXELS_PER_TICK`
(`camera-gestures.ts:96`) is `1200`, and the surplus inside a tick is dropped rather than queued. Measured on
the built page: a single `wheel(0, 3000)` event from the near clamp travelled `6.0` m and settled at `8.5` —
exactly `1200 × 0.005`, the cap, and not the rig's `12` m limit. So the clamp legs scroll in `600` px notches
with six ticks of the loop between them: every notch fits inside one tick, and no two notches share a tick,
which is what makes the assertion `distance === 12` instead of `distance === 8.5` (**F-7**).

### R6-5 — the wall-stop assertion is derived from content, and names its arithmetic

The spec reads `packages/content/json/props/north_entrance.json` in Node, selects the record by id, and
computes `expectedStop = bounds.max.z + PLAYER_CAPSULE.radius` (`-23.8 + 0.35 = -23.45`). The measured
rest was `z = -23.4479` — Rapier keeps its ~2 mm contact gap — so the tolerance is ±0.05 m around the
**derived** number. Three further claims stop it being a single-number check: the player never crossed
`bounds.max.z` in any sampled tick, its `x` stayed within ±0.15 of the centreline (it did not slide round
the wall's end at `x = -2`), and the last four samples agree to 1e-3 — it **stopped**, rather than slowed.
A bounds clamp reintroduced in `game-core`/`boot` (PAL-3) would stop Roger on a round number far from
`-23.45`; a prop with no collider would let him walk to `-24` and out of the level.

### R6-6 — the fallback lever is the `.glb` route, not the manifest route

Measured: blocking `manifest.json` yields `2 rigs · 2 instances · 0 fallbacks` (the renderer's default
deterministic layout takes over — `boot.ts:214`'s optional `characterAssetSource`), so a test built on
that route would assert a degradation that never happens. Blocking `**/assets/characters/**.glb` produces
the real D-735 one. The assertion then has three parts: the page still reaches `loop-started` and keeps
ticking (no fatal screen); `characterVisualReport().fallbacks` names **both** bound asset ids with a
non-empty `reason` and `detail`; and the overlay segment matches boot's own template
(`apps/web/src/boot.ts:1046-1056`) — `chars: 0 rigs · 0 instances · 2 fallbacks (` plus the **first**
asset id, because that template prints only the first name and `+1 more`.

### R6-7 — WebGPU runs in its own browser process, and says so when it cannot run

`--enable-unsafe-webgpu` is not in the shared `CHROME_ARGS` and this packet does not add it (see
"Explicitly not owned"). The WebGPU case launches its own Chrome with the repo's software-GL args plus
that flag, asks the page for `navigator.gpu.requestAdapter()`, and `test.skip()`s with the probe's own JSON
as the annotation when there is no adapter. Two rules came out of getting this wrong here (**F-8**). The API
lives on `Navigator`: an earlier draft read `globalThis.gpu`, which is `undefined` on every page, so the case
skipped itself on the one machine that had been booting `webgpu` under these exact flags for two hours. And
the origin is **not** the condition — measured with the same args, an adapter answers on `about:blank` and from
the app origin alike; the case navigates to `/` first only so the error collector below it belongs to the
WebGPU page's boot and nothing else. A probe that *breaks* (a thrown `requestAdapter`, a failed navigation)
fails the gate rather than skipping it: "this browser has no WebGPU" and "this gate broke" are different
results and must never print the same one. A genuine skip is **not** a pass and is recorded as "not run"
wherever this packet reports gates (AGENTS §2).

What the gate then asks is what the loop did, and "it stopped" is an allowed answer. This machine's software
WebGPU boots the app — `loop-started`, `backend: webgpu`, `qualityTier: low` — presents a handful of frames
(3 and 7 in two runs), and stops the loop there while the page throws `createBuffer … too large for the
implementation when mappedAtCreation == true` (**F-9**). Demanding `MIN_SETTLED_TICKS` at that point would
gate on the rasteriser rather than on the app; accepting the stall without a word would gate on nothing,
because from the boot record alone a dead WebGPU loop and a live one are indistinguishable — which is exactly
how this stall read as a working backend for two hours. So the case branches on the page's own behaviour: a
loop that reaches `MIN_SETTLED_TICKS` inside `LOOP_PROGRESS_BUDGET_MS` has to be silent, and a loop that
stalls has to have said why in GPU terms, with an annotation on the run saying that a green A10 here is not
evidence that the WebGPU backend renders. A10 therefore boots with `MIN_BOOTED_TICKS` instead of the default
settled wait — otherwise the stall times out inside `bootPinned`, in a helper that has no idea what a WebGPU
loop owes anyone, and the case that exists to explain the stall never runs.

### R6-8 — two restated constants, both labelled, neither readable

`PLAYER_CAPSULE = { radius: 0.35, halfHeight: 0.6 }` (`packages/physics-rapier/src/backend.ts:25`) and
`FIXED_STEP_SECONDS = 1/60` are restated in the spec with their source lines. The plan was to cross-check the
capsule radius against the live body through the handle. That was probed rather than assumed (**F-6**): the
built page answers `physics.world.getBody is not a function`, and everything body-shaped the handle really
does have comes back without geometry — `requireBody("player.roger")` returns a wrapper whose prototype is
plain `Object.prototype`, `requireCharacterController` gives `{move, dispose}`, `colliderDescFor` answers
`null` and `getBodyColliderRecords` answers `[]`. The record carrying `collider.shape` is private to
`RapierPhysicsWorld` (`rapier-physics.ts:43-52`). So there is nothing to read from an e2e test, and what
guards the constant instead is the wall case itself: A9 judges the rest position to ±0.05 m of
`bounds.max.z + 0.35`, so a capsule that changes by 5 cm or more moves the derived stop out of its window and
reddens this gate. That is a behavioural guard — weaker than a read, and stated as such here rather than
claimed as one. The gesture gains are cited, and where a number is needed the live rig's own clamps are
asserted as well (R6-4), so the spec cannot silently agree with a changed constant.

## Deliverable

- `e2e/visual-smoke.spec.ts` — ten tests (table below), each named so `--grep` can run one, with the
  measured value printed next to every threshold in the assertion message.
- No production code, no package code, no config, no content, no asset changes.
- `docs/packets/RNDR-006.md` — this file, including the verification record with the real numbers.
- `e2e/README.md` — the new spec's rows in the assertion table, the `--grep` recipe, the WebGPU flag
  note, and the corrected "what this gate does not cover" section.
- `PACKETS.md` row 14 and `docs/packets/LOG.md` gate entry. (`docs/packets/README.md`'s wave-3 row was on this
  list at planning time; the file has no Wave 3 section at all — see note 7 — so nothing was added there.)

## Acceptance tests

All run under `pnpm test:e2e` (built app, host Chrome, software GL, `?renderer=webgl2&quality=low&debug=1`).
"Measured" is this machine: Chrome on Linux + SwiftShader, `apps/web/dist` built from `2f24843`.

| # | Test | Asserts | Measured | Threshold |
| --- | --- | --- | --- | --- |
| A1 | webgl2 boot reaches the loop and paints | `reached === "loop-started"`, `backend === "webgl2"`, `qualityTier === "low"`, `errors: []`, canvas box `1280×720`, `ticks ≥ 240` | as listed | exact strings; 240 ticks ≈ 4 s of sim |
| A2 | a served frame carries a character the background does not | warm pixels, distinct colours, modal share in the `240×360` centre box, plus the background control box's ceilings (R6-1) | warm `10 826`, distinct `265`, modal `49.8 %`, control warm `549`, control distinct `202` | warm ≥ 3 000, distinct ≥ 120, modal ≥ 20 %, control warm ≤ 1 500, control distinct ≤ 400 |
| A3 | pulling the asset source away takes the character out of the frame | same geometry on a page whose `.glb` urls abort: warm **below** A2's floor, `instances === 0`, two named fallbacks, boot still `loop-started` and still ticking | warm `0`, distinct `533`, instances `0`, `char.roger` + `char.generic_hall_monitor` | warm < 3 000, `instances === 0`, 2 fallbacks |
| A4 | the named fallback is legible on the debug overlay | segment matches boot's `chars:` template with `0 rigs · 0 instances · 2 fallbacks (` and the first asset id; `report().messages` carries a `character-visuals:` line per id | segment quoted in R6-6 | literal substrings of `boot.ts:1046-1056` |
| A5 | a left-drag swings the rig by the authored amount | `Δyaw === -Δx × gain` to 1e-6 in both directions; reverse drag returns yaw to the start | 100 px → `0.4363323 rad`; return `≈ 0` | `1e-6` rad |
| A6 | a vertical drag tilts the rig and the clamp holds | `Δpitch === Δy × gain` to 1e-6; a long drag saturates at the rig's own `CAMERA_PITCH_MIN/MAX` | `+1.15`, `-0.15` | `1e-6` rad; clamp ±0.01 |
| A7 | the wheel dollies the rig and the distance limits hold | one notch → `Δdistance === deltaY × gain` to 1e-6; repeated notches saturate at `2.5` / `12` | `2.5`, `12` | `1e-6` m; clamp ±0.01 |
| A8 | an idle rig holds its framing | two `getCameraState()` reads ~120 ticks apart agree | identical values (zero drift) | `1e-6` rad / `1e-6` m |
| A9 | walking north, a wall — not a bounds clamp — stops Roger | R6-5's derived stop, no penetration, no side-slide, settled tail | `z = -23.4479` by tick 120, unchanged to tick 720 | ±0.05 m of `-23.45`; `x` ±0.15; tail 1e-3 |
| A10 | the WebGPU path reaches the loop when an adapter exists, and a stalled loop has to say why | own browser process + `--enable-unsafe-webgpu`: `reached === "loop-started"`, `backend === "webgpu"`, `qualityTier === "low"`; skipped with the probe's own JSON when `navigator.gpu.requestAdapter()` is null, red when the probe itself breaks (**F-8**). Then R6-7's loop branch: advanced → `errors === []`; stalled → a GPU-shaped page error is required, plus an annotation on the run (**F-9**) | adapter present; `loop-started` / `webgpu` / `low`; loop stalled at 3–7 ticks → stall branch taken and annotated (31.0 s) | exact strings; `MIN_SETTLED_TICKS` inside `LOOP_PROGRESS_BUDGET_MS` on the advance branch only |

No unit or integration test is added, and no content validation is affected: this packet changes no
module, schema, or record. `pnpm test`, `pnpm test:integration` and `pnpm content:validate` are re-run as
regression gates only.

**Falsification checks actually observed** (on the throwaway harness under the gitignored
`artifacts/probe/`, never committed):

- A5/A6/A7 collapse to zero delta when pointer lock is *not* refused — the measurement that forced R6-3.
- A3 passes on an ordinary page if the manifest is used as the lever instead of the `.glb` urls, which is
  exactly why it also asserts `instances === 0` (R6-6).
- A9 fails if the teleport is replaced by the spawn point (`z ≈ 1.49`) and fails if the walk direction is
  flipped, so it cannot pass by never moving.
- A10 is not vacuous: the same page failed this case twice before it was written honestly — first inside
  `bootPinned`'s 60 s `waitTicks`, then on the 240-tick assertion once the boot wait was relaxed. Both were
  the same software-WebGPU stall (**F-9**); the branch is what turns that measured stall into a stated result
  instead of a red or a lie. The stall branch has been taken on every run on this machine (3 ticks and 7 ticks
  in two runs); the advance branch has never been taken here, because nothing on this box has a real adapter.

## Verification record

Written against the branch's final state; the gate outputs are the real ones, and anything that did not
run says **not run**. All eight ran in sequence — `apps/web/dist` built by the first gate, the e2e gate against
`vite preview` on `RBR2_E2E_PORT=4173`, host Chrome 143 + SwiftShader, HEAD `2f24843` plus this packet's diff.
Full transcript kept off-tree at `/tmp/gates.txt`.

| Gate | Command | Result |
| --- | --- | --- |
| Build | `pnpm build` | **PASS** — `apps/web` 101 modules transformed, built in 2.71 s |
| Lint | `pnpm lint` | **PASS** — 0 errors, 0 warnings |
| Typecheck | `pnpm typecheck` | **PASS** — every package plus `tsconfig.tests.json` |
| Unit | `pnpm test` | **PASS** — 598 tests across 43 files, 0 failed |
| Integration | `pnpm test:integration` | **PASS** — 22 tests, 0 failed |
| Content validation | `pnpm content:validate` | **PASS** — 12 files, 446 records, 0 errors, 13 warnings (pre-existing; this packet touches no content) |
| Asset validation | `pnpm assets:validate` | **PASS** — 1 manifest, 2 entries, 0 errors, 0 warnings |
| Playwright e2e | `pnpm build && RBR2_E2E_PORT=4173 pnpm test:e2e` | **PASS** — 21 passed in 1.8 m, 0 failed, **0 skipped**: 4 `character-assets` + 7 `smoke` + 10 `visual-smoke` |

Two of those ticks need a word rather than a tick:

- **A9 north wall** passed in 10.7 s resting at the wall-derived stop, asserted as `bounds.max.z + 0.35` ±0.05 m
  with the radius **restated from `packages/physics-rapier/src/backend.ts:25`** — the live capsule geometry is
  not readable from an e2e test (**F-6**), so the window is R6-8's behavioural guard, not a read of the body.
- **A10 WebGPU** passed in 31.7 s **by its stall branch**, and that green is not evidence that WebGPU renders on
  this machine. The adapter answered, the app booted as `webgpu` / `low`, the loop stopped after single-digit
  ticks, the page threw the `createBuffer` error, and the run carries the annotation that says all of it
  (**F-9**). The advance branch — 240 ticks and a silent page — has never been taken here, because no adapter
  on this box is a real one.

The only changes to the tree after that run were prose in this file and one comment line in
`e2e/visual-smoke.spec.ts`; `pnpm lint` and `pnpm typecheck` were re-run against the final tree and both passed
(`/tmp/final_check.txt`).

**Flagged, not decided** (AGENTS §2): the software-WebGPU stall (**F-9**) is not this packet's to fix, and the
boot handle never saw it — a page reporting `loop-started` / `backend: webgpu` was at that moment throwing a GPU
allocation error. **RNDR-007** should surface WebGPU device/allocator failures through `boot.report().errors`
(or a `loop-stalled` / `gpu-failed` reach state) so a WebGPU boot that dies like this reports itself instead of
being inferred from a stalled clock by a test.

### Measured numbers this packet is standing on

Recorded from the built page (`vite preview --host 127.0.0.1`, port `4175`) on Chrome/Linux +
SwiftShader. Scratch harness: `artifacts/probe/` (gitignored — a probe harness, not a gate). Evidence
files: `/tmp/rndr006-probe.json` (round 1), `/tmp/rndr006-probe2.json` + `/tmp/r6-probe2.log`
(`6 passed`), `/tmp/rndr006-webgpu.json` (WebGPU with `--enable-unsafe-webgpu`).

| Measurement | Value | Used by |
| --- | --- | --- |
| boot `reached` / `backend` / `qualityTier` | `loop-started` / `webgl2` / `low` | A1 |
| canvas box at a `1280×720` viewport | `1280×720` | A1, pixel geometry |
| `over_shoulder` framing at boot | `yaw 0`, `pitch 0.12`, `distance 3.6`, `fov 62` | A5–A8 baselines |
| 100 px ordinary drag → yaw | `0.4363323 rad` (predicted `100 × 0.25°`) | A5 |
| reverse 100 px drag → yaw | `-1.2e-16` (back to the start) | A5 |
| pitch saturation | `+1.15` / `-0.15` | A6 |
| distance saturation | `12` / `2.5` | A7 |
| idle drift over 120 ticks | `0` on yaw, pitch, distance | A8 |
| real pointer lock, headless Chrome | lock granted, `pointerLockChanges: 0`, `Δyaw 0` | R6-3, F-1 |
| north wall bounds (`prop.wall.north_entrance_perimeter_north`) | `z ∈ [-24, -23.8]`, `x ∈ [-36, -2]` | A9 |
| player capsule radius (live body) | `0.35` | A9 |
| walk-north rest position | `z = -23.44791…`, `x = -0.0035` | A9 |
| centre box `240×360`, served page | warm `5 986` (`dy 0`) / `10 826` (`dy +60`), distinct `230` / `265` | A2 |
| same box, `.glb` aborted | warm `0`, distinct `533` | A3 |
| box 200 px above centre | warm `549`, distinct `202` | A2's control |
| fallback overlay segment | `chars: 0 rigs · 0 instances · 2 fallbacks (char.generic_hall_monitor: … +1 more)` | A4 |
| `characterVisualReport()` when aborted | `instances 0`; fallbacks `char.roger`, `char.generic_hall_monitor` | A3, A4 |
| manifest-only abort | `2 rigs · 2 instances · 0 fallbacks` | R6-6 |
| WebGPU + `--enable-unsafe-webgpu`, boot record | `loop-started`, `webgpu`, `low`, `report().errors: []` | A10 |
| WebGPU + `--enable-unsafe-webgpu`, the loop | **3–7 ticks** presented, then frozen (`lastFrameMs` `42.8` ms across a sampled minute); the page throws `createBuffer … too large for the implementation when mappedAtCreation == true` | A10's stall branch, **F-9** |
| live capsule radius through the debug handle | not readable — `requireBody` answers a wrapper on `Object.prototype`, `colliderDescFor("player.roger")` → `null`, `getBodyColliderRecords("player.roger")` → `[]` | R6-8, **F-6** |
| WebGPU with stock `CHROME_ARGS` | `reached: capabilities`, fatal, "No graphics adapter available" | R6-7 |

### As-built deviations and findings

Declared as found; the PR body repeats them.

| ID | What | Why it is not a silent edit | Where it goes next |
| --- | --- | --- | --- |
| **DEV-1** — `e2e/README.md` edited beyond "add a row" | Its "What this gate does **not** cover" opens "Roger cannot be walked … because boot's loop registers only physics and heat — there is no input adapter … to drive." That stopped being true when Wave 3 wired input into the loop; this packet's north-wall case presses `KeyW` in a real browser and walks him into a wall. Leaving it would leave the file actively wrong | The file is in this packet's owned paths precisely so the note can be corrected in the commit that contradicts it. The prank half of the sentence stays — nothing here pulls a prank | closed here |
| **DEV-2** — the spec aborts requests the test did not issue | A3/A4 route `**/assets/characters/**.glb` | It is the only way to make the fallback half of A2/A3 differential (R6-2), and it is the technique row 13's last test already uses, including its console-filtering caveat (`e2e/README.md` fragility note 3) | closed here |
| **F-1** — pointer lock is granted but unreadable by the input adapter in headless Chrome | `document.pointerLockElement` becomes `#game-canvas`, yet the adapter's `pointerlockchange` handler never fires (`pointerLocked: false`, `pointerLockChanges: 0`), so the adapter keeps the client-translation path while Chromium freezes client coords — every gesture reads as zero motion. Reproduced in both probe rounds | Fixing it means editing `apps/web/src/camera-gestures.ts`, which is not an owned path; asserting the locked path as-is would assert a bug rather than the camera (R6-3) | **RNDR-007 or an input follow-up packet** — Notes 1 |
| **F-2** — the built page's `boot.report()` has no `characterAssetSource` key | `apps/web/src/boot.ts:611` sets it only when deps supply one, so the ` · no asset source` half of the overlay template is unreachable from a built page | This packet does not claim that half; row 13's spec covers the aborted-tree case through the report instead | flagged |
| **F-3** — the manifest is not the asset source | Aborting `manifest.json` changes nothing observable (`2 rigs · 2 instances · 0 fallbacks`); the renderer's default deterministic layout reproduces the same urls | Documented behaviour (`boot.ts:214`), but a trap for anyone writing a fallback test — recorded so the next author does not re-derive it (R6-6) | flagged |
| **F-4** — there is no truly flat box in this frame | The region 200 px above centre measured `549` warm pixels and `202` distinct colours (ceiling lighting) | R4's "known flat background" is therefore a **ceiling on a control box**, not "this box is one colour". An art pass that adds set-dressing up there must revisit the ceiling deliberately, not by raising a floor | flagged |
| **F-5** — Rapier rests the capsule ~2 mm off the collider face | `z = -23.4479` against the geometric `-23.45` | A9 asserts a ±0.05 m window around the *derived* number instead of the geometric one, and says so in its assertion message | flagged |
| **F-6** — the live capsule geometry cannot be read from the debug handle | `physics.world.getBody("player.roger")` answers `getBody is not a function`: `packages/physics-rapier/src/rapier-physics.ts:346` returns `this.bodies.get(id)?.handle.translation()` — a `Vector`, not a body. Probed the alternatives on the live page rather than assuming: `requireBody("player.roger")` and `requireCharacterController("player.roger")` **do** answer, but as bare wrappers — the body handle's prototype is plain `Object.prototype` (no `numColliders`, no `collider`), the controller's prototype is `{constructor, move, dispose}` — and the shape accessors come back empty: `getBodyColliderRecords("player.roger")` → `[]`, `colliderDescFor("player.roger")` → `null`, `getBodyShape` absent. The record holding `collider.shape` (`rapier-physics.ts:43-52`) is private, as is the Rapier module itself | The packet's plan to cross-read the capsule radius is therefore impossible **from an e2e test without editing a package this row does not own**. The radius is restated with its source line, and the wall case is the guard (R6-8): the assertion is a ±0.05 m window around `bounds.max.z + 0.35`, which a 0.25 or 0.45 capsule would fail. If a live read is ever wanted, the owner is a follow-up packet adding a collider-shape read to the physics adapter's public surface — deliberately not done here | **flagged** — candidate for a physics-surface packet |
| **F-7** — gesture pixels beyond `MAX_GESTURE_PIXELS_PER_TICK` are dropped, not queued | `packages/camera-gestures/src/camera-gestures.ts:96` caps at `1200` px per tick. Measured on the built page: `wheel(0, 3000)` from the near clamp moved the rig `6.0 m` — `1200 × 0.005` — and stopped at `8.5 m`, not the `12 m` clamp | Not a bug and not asserted (the cap belongs to `apps/web`, not this row), but it decides how a clamp test must be written: one oversized scroll measures the cap and reads as a broken clamp. A9/A7 scroll in notches with ticks between (R6-4) | flagged |
| **F-8** — a WebGPU probe written against `globalThis` is always empty | The first draft probed `globalThis.gpu`; the API is `navigator.gpu`, so the value was `undefined` on every page and A10 skipped on the one machine that had booted `webgpu` under the same flags for two hours — beside a probe harness reporting `adapter_present: true`, which made it look like a machine limitation rather than a typo | Fixed in the spec (R6-7) by probing `navigator.gpu` through `probeAdapter`, and by separating "no adapter" (skip) from "the probe broke" (red), which is what let the mistake hide as a clean skip | closed here |
| **F-9** — software WebGPU boots the app and then stops the loop, quietly | Measured on this machine (Chrome 143 + `--enable-unsafe-webgpu` + SwiftShader): `navigator.gpu.requestAdapter()` answers an adapter, boot reaches `reached: "loop-started"` with `backend: "webgpu"`, **single-digit ticks** are presented (3 in one run, 7 in another), and the loop then stops dead — `lastFrameMs` frozen at `42.8` ms across a sampled minute. The page throws `Failed to execute 'createBuffer' on 'GPUDevice': createBuffer failed, size (288) is too large for the implementation when mappedAtCreation == true` plus `Instance dropped in popErrorScope` — allocations made by three.js' WebGPU backend (`three.webgpu.js`), refused by Dawn on SwiftShader; this repo's own code never passes `mappedAtCreation`. **`report().errors` stays empty throughout** | A10 cannot demand `MIN_SETTLED_TICKS` here without gating on the rasteriser, and it cannot accept the stall in silence — from the boot report alone, a dead WebGPU loop and a live one are identical, which is how this stall read as “the app booted under WebGPU all day”. So A10 asserts the report triple and then branches: a loop that advances must be quiet, a loop that stalls must have said why in GPU terms, and the stall is annotated into the run so a green A10 never reads as “WebGPU renders here” | **RNDR-007** — the app should surface a WebGPU device/allocator failure through `boot.report().errors` (and check whether the `mappedAtCreation` allocation can be avoided), so a stalled backend is reported rather than inferred |

### Definition of done, as this row measured it

- [x] All acceptance tests for this packet pass, and the commands used are recorded above — ten `visual-smoke`
      tests green in the run above, with the measured numbers beside every threshold.
- [x] `pnpm lint`, `pnpm typecheck`, `pnpm test`, `pnpm test:integration`, `pnpm content:validate`,
      `pnpm assets:validate` and `pnpm build` pass from the repository root — all **PASS**; lint and typecheck
      were re-run after the last edits to this file and to the spec's comments.
- [x] `pnpm test:e2e` passes with this spec included — 21 tests, 0 failed, 0 skipped.
- [ ] Visible or behavioural changes have smoke evidence attached — the counted pixel statistics, the
      Playwright run and this file's measured-numbers table are the evidence an agent can attach; **a
      screenshot or a video remains for the human pass** (AGENTS §2: an agent cannot attach either).
- [x] No production, package, config, content or asset file is modified; `packages/shared/**` and
      `playwright.config.ts` are empty diffs — checked with `git diff --name-only main...HEAD`.
- [x] Every divergence from this packet's own plan is declared above as **DEV-1…DEV-2**, and every
      knowingly-open thread is numbered **F-1…F-9** rather than dropped.
- [x] No `docs/context/**` file is modified by an agent.
- [ ] The branch is pushed and the PR is open against `main` — the branch is pushed; **the PR itself cannot be
      opened from this machine** (no `gh` CLI, no `GITHUB_TOKEN`), so the compare link and the finished PR body
      are handed over in the same message, as AGENTS §1 requires.

## Scope budget

One e2e file, one README correction, and the packet paperwork; target under 500 changed lines of test
code. Of the 4-hour row estimate, roughly 100 minutes went on probing (three rounds under the gitignored
`artifacts/probe/`, which is where F-1 surfaced), 50 on the spec, the rest on this file and the tracker.

## Notes / open questions (flagged, not decided)

1. **F-1 needs an owner.** Should the input adapter listen for `pointerlockchange` on `document` (where it
   fires) rather than on its target element, and should it fall back to `movementX/movementY` when it is
   locked but starved of deltas? Both are behaviour changes in `apps/web/src/camera-gestures.ts`;
   RNDR-007 is the natural owner. Until then the gesture half of this gate runs on the app's no-lock path
   — a real supported mode, but not the one a player will usually be in.
2. **`?quality=low` is asserted, not proven visible.** A1 asserts the tier the report claims. R4 warns
   against assuming quality settings change pixels, and this packet measured nothing that separates `low`
   from `high` in the frame. "Quality actually does something" needs its own differential pixel test.
3. **`docs/packets/RNDR-004.md` does not exist** although `PACKETS.md` and `01_sequence.md` refer to
   RNDR-004's measured numbers; its record lives in `LOG.md`. Every number in this file is therefore this
   packet's own measurement. Flagged so the tracker's file list can be corrected by whoever owns it.
4. **WebGPU evidence is conditional on the machine, in both directions.** A10 skips, with the probe's own JSON
   as the annotation, where `navigator.gpu.requestAdapter()` answers null. Where an adapter exists the gate
   branches on the loop (R6-7): a machine with a real adapter has to produce a silent 240-tick loop, this one
   produces an annotated stall (**F-9**). Neither green is by itself evidence that WebGPU renders, so the run
   log has to be read for the annotation. This packet deliberately does not enable WebGPU globally (R6-7).
5. **The overlay's `+1 more` truncation** means a three-fallback page names only the first asset. Fine for
   D-735 today (the report carries them all), but A4's overlay assertion needs revisiting if the pack grows
   and someone expects the panel to list every fallback.
6. **`PACKETS.md` row 13 is stale, and this packet does not own it.** Row 13 still reads "IMPLEMENTED and
   locally green … the PR is **not opened**"; PLY-005 has since merged as PR #49 (`2f24843`) — the very commit
   this branch is cut from. Row 14 is the only tracker row in this packet's owned paths, so row 13 is flagged
   here for whoever picks it up rather than edited across rows, following PLY-005's note 8.
7. **`docs/packets/README.md` has no Wave 3 section, and this packet does not add one.** Its deliverable line
   asked for a "wave-3 table row", but the file's wave tables stop at Wave 2 / `RNDR-002` (PR #26): `RNDR-004`,
   `PLY-003`, `PLY-004`, `WRLD-004`, `WRLD-005`, `RNDR-005` and `PLY-005` are missing from it too. A Wave 3 table
   holding one row would read as "wave 3 is this packet", so the file is left alone and the gap is flagged for
   whoever owns the tracker. `PACKETS.md` row 14 and `LOG.md` carry this row's status.
