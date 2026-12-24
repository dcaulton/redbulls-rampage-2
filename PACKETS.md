# Packet tracker

Working index for the packet sequence in [`docs/context/08_AGENT_WORKFLOW.md`](docs/context/08_AGENT_WORKFLOW.md).
Context docs are read-only for agents (08:417), so this file is the mutable execution state that
lives outside them.

Everything else a newcomer needs starts at [`README.md`](README.md). The architecture map is
[`docs/ARCHITECTURE.md`](docs/ARCHITECTURE.md), the honest "what actually runs" scorecard is
[`docs/STATE_OF_THE_GAME.md`](docs/STATE_OF_THE_GAME.md), and every command is in
[`docs/RUNNING.md`](docs/RUNNING.md).

## Current packet

**PLY-003 — `MERGED`** as PR #44 (`30c1d3e`, 2026-12-21) — **reconciled by the `WRLD-004` branch, which is cut
from that merge**; this row read `IN REVIEW`, and its "the PR is not opened" sentence was true on the machine that
wrote it (Wave 3, sub-wave **3B**, order **9**; see
[Wave 3](#wave-3--third-person-control--world-containment-planning)), on branch
`task/PLY-003-camera-orbit-input` cut from `main` at `fd88551` (branch tip `c6cee44`). **The PR was opened by
hand**: no `gh` CLI and no `GITHUB_TOKEN` here (AGENTS §1 — still unfixed as of `WRLD-004`), so the branch was
pushed and the compare link plus the finished PR body handed over, and the human opened #44 from that link. Input: **the player's pointer now
moves the camera.** A left-button drag — pointer locked or not — sends `yaw` and `pitch`; the wheel sends
`zoom`; and `boot.test.ts`'s `cameraCommands[]` rig pins the exact command array per tick, idle included, which is how the "nothing else" half is tested. Everything is in `apps/web`: one new module
(`apps/web/src/camera-gestures.ts` — a pure per-tick sample → `CameraCommand[]` translation plus the
pointer-lock request the shell was told to own), wired into the existing `input` fixed-loop system so the sample
is taken immediately before `beginTick()` and an idle player emits nothing at all. **`packages/**` is an empty
diff** — the gesture scales and emits, and `camera-rig.ts` keeps every clamp, which is D-730 honoured rather
than negotiated. All gates green on the final tree (unit 67 / 1 468, integration 14 / 87, e2e 7 / 7); the
container gate and the manual PAL-2 walk could not be run on this box.
[`PLY-003.md`](docs/packets/PLY-003.md) carries the record, **five deviations** (DEV-1: the one canvas
`mousedown` listener D-737's letter rules out and `INP-001`:363 asks for by name) and **seven findings**, of
which the sharpest is **F-2** — `CameraCommand` has no recenter variant, so PAL-2's ~1.5 s auto-recenter cannot
be built from this side and goes to Architecture as a request.

**RNDR-004 — `MERGED`** as PR #43 (`fd88551`, 2026-12-21) — reconciled by this branch, which is cut from that
merge; the paragraph below was written while it was still in review, including its "the PR does not exist yet"
sentence, which was true on this machine at the time (Wave 3, sub-wave **3B**, order **8**; see
[Wave 3](#wave-3--third-person-control--world-containment-planning)), on branch
`task/RNDR-004-camera-ownership` cut from `main` at `4d81f56`. Render: the renderer now *owns* the camera.
**The camera in the final tree**: `CAMERA_PRESETS` / `cameraFrameFor` in `packages/render-three/src/camera-rig.ts`
are the only preset table and framing constructor in the repo, `DEFAULT_CHASE_CAMERA` is deleted (on `main` it was an
`Omit<CameraState, "target">` literal in `apps/web/src/renderer-setup.ts:93`), and the `?cam=` grammar — new on this
branch; `main` had no camera flag at all — belongs to `parseCameraModeFlag` / `parseCameraModePitch`
(`camera-history.ts:165`, `:195`), so `apps/web/src/dev-flags.ts` only decides what an unrecognisable value gets,
which is a note and the default. `apps/web` keeps no camera arithmetic: `playerCameraFraming`
(`renderer-setup.ts:109`, replacing `playerCameraState`) is a two-line delegation to `cameraFrameFor`, and boot passes
`initialCameraFraming` once instead of a finished camera every frame. `cameraAuthority` now defaults to `"auto"` —
the rig answers for its own framing until a `CameraCommand` or the boot framing claims it, resolved by
`framingMode()` (`render-three.ts:1023`) — with the follow spring (`CameraFollowSpring`; the lag bound shrinks by
quality tier, 1.5 / 1.0 / 0.75 m — **F-5** says the module's comment disagrees) and the occlusion clamp
(`probeOcclusion` → an eased arm scale off the adapter's own `raycastScene`; one probe ray at every tier rather than
D-729's 5/1/0 fan — deviation **DEV-3**) running renderer-side. **`packages/shared/**` and `e2e/**` are empty
diffs**, which is the whole design: the four optional `CameraState` fields go to Architecture
as a request against ARCH-004 §2.3, and the drag-to-orbit exit gate stays with `PLY-003` + `RNDR-006`. All gates
measured green on the final tree — see the Wave 3 row 8 and [`RNDR-004.md`](docs/packets/RNDR-004.md), which carries
**seven findings**; two are DoD items that cannot be ticked as written: the `?debug=1` overlay gained **no camera
segment** (F-4, because `packages/game-core/**` is this packet's no-touch list) and the Deliverable 0 **before/after
stills were never captured** (F-6, two capture attempts on this box produced no image files).

**PLY-004 — `MERGED`** as PR #42 (`4d81f56`, 2026-12-20) — the newest merge, and the packet `RNDR-004` was cut from
`main` on top of (Wave 3, sub-wave **3B**, order **7**; see
[Wave 3](#wave-3--third-person-control--world-containment-planning)), on branch
`task/PLY-004-player-movement-system` cut from `main` at `e0ba531` (the merge of `PLY-002`'s PR #41 — newer
than the `e82eb3c` the packet was drafted against, and exactly the dependency its Notes 1 assumed had landed).
Game core + Architecture shell: `packages/game-core/src/player/{movement,tuning}.ts` are new, boot runs the
movement system **before** physics on the fixed loop, and `IInput` actions plus the **actual camera yaw** —
`renderer.getCameraState?.().yaw`, the read-back this packet's Notes 1 requested and the architecture owner
approved on 2026-12-20 — become the `MovementIntent` on every gated tick, zero-wish included. **Before this
branch no keypress moved Roger**; and nothing in `packages/game-core` names Three, Rapier or `@rbr2/testing`.

All eight measured gates were green on the branch, and `main` is that exact tree now: unit
**60 files / 1,337 tests** · integration **12 / 77** ·
`pnpm lint` · `pnpm typecheck` · `pnpm build` (index 893.41 kB raw / 236.01 kB gzip, rapier 4,336.73 kB) ·
`pnpm test:e2e` **7 / 7** · `content:validate` 12 files / 446 records / 0 errors / 13 warnings ·
`assets:validate` 1 manifest / 2 entries / 0 errors. The container gate is the ninth and is **not run** — this
machine has no `docker` CLI (`PACKETS.md` Debt §5), and no `deploy/**` or build config moved. Four paths
outside its owned list moved and all four are
declared in its Verification V-1: the approved `IRenderer.getCameraState?()` amendment in `packages/shared`
(plus its contract test), `packages/render-three` and `packages/testing`, and
`test/zone-containment-physics.test.ts`, which had to drive containment through the keyboard once the
movement system owned the intent port every tick (finding 4). Two findings need Architecture's attention:
`input.beginTick()` runs ahead of every consumer in the same tick, so `pressed()` is never true downstream
(finding 2 — the jump edge is worked around, not fixed), and nothing in `apps/web` yet turns `look` into a
`CameraCommand`, so the yaw reads 0 in the shipped build until `PLY-003` lands (finding 3). The manual
`?debug=1` hold-`W` clip is still owed by a human.

**PLY-002 — `MERGED`** as PR #41 (`e0ba531`, 2026-12-20): `applyMovementIntent`'s velocity write **is**
replaced by a real grounded character controller — one `KinematicCharacterController` for the world,
`computeColliderMovement` → `setNextKinematicTranslation`, adapter-owned grounded state, autostep, slope
limit, snap-to-ground, jump only from grounded — and `createCharacter` now builds a
`kinematicPositionBased` capsule where it used to build a dynamic one. `characterGrounded()` is the accessor
`PLY-004` reads. [`PLY-002.md`](docs/packets/PLY-002.md) carries the verification record and ten findings,
including the rule that held: `CharacterDesc` and `MovementIntent` gained **no** controller parameters — the
six tuning numbers are adapter-side and labelled non-canon. Its `e2e` record against the kinematic character:
7 / 7, and the previously red containment case 8 / 8 on a repeat after the P-10 probe-column fix, with no
bound widened; the manual walk-into-a-wall / rail / stair / jump check is still owed by a human.

**INP-001 — `MERGED`** as PR #38 (`30ed8ff`, 2026-12-20), which closes **sub-wave 3A**: all five of its
packets are in — `ARCH-004` #33 (`1f54d74`), `WRLD-002` #35 (`7b8f376`), `WRLD-001` #36 (`6d25b12`),
`WRLD-003` #37 (`d461c45`) and `INP-001` #38. **Exit gate 3A** (`01_sequence.md` §2) is green on `main` for
its command half: `pnpm content:validate` 12 files / 446 records / 0 errors, the
`pnpm test packages/physics-rapier packages/content packages/input` → **5 files / 109 tests**,
`pnpm test:integration` including `boot-rapier-physics.test.ts`'s `bodyCount > 1` case, and
`pnpm lint && pnpm typecheck`. Its manual half —
read the `?debug=1` overlay, then hold `W` and see a non-zero `move` vector under the canonical action name —
still needs a human's eyes, as do the pointer-lock `movementX/Y` path and the alt-tab check. Finding 1 also
stays open: the packet's own sub-frame press/release acceptance line is unachievable as written, and amending
it is Architecture's call, not a branch's.

One wording correction this branch carries, because it was wrong where it was written: this file's own
current-packet section called `PAL-2` "3A's exit gate". It is not. `PAL-2`'s walk — WASD walks, facing
follows, wheel zooms, left button orbits — is **Exit gate 3B** (`01_sequence.md` line 101, "the first
genuinely playable build") and needs `PLY-002`, `PLY-004`, `RNDR-004` and `PLY-003` on top of 3A. Gate 3A only
requires the overlay's input segment to show a `move` vector while the capsule may still drift.

**`main` is re-measured.** The `30ed8ff` figures `INP-001` set are retired; the "Baseline to beat" table at the
bottom now measures `4d81f56` — `PLY-004`'s merge — measured 2026-12-21 UTC. Eight gates green, the container
gate still carried unmeasured for want of a `docker` CLI. A new branch starts there. D-721 keeps the wave
serial, so `RNDR-004` (3B order 8) is picked up alone.

## How to tell what is happening right now

| Signal | What it tells you |
| --- | --- |
| `PACKETS.md` "Current packet" (this file) | Authoritative status, updated in the same PR as the work. |
| `git branch --show-current` | `task/<PACKET-ID>-<slug>` = in progress. `main` = between packets. |
| `gh pr list` / `gh pr view` | A packet is finished when its PR is merged; one PR per packet (08:415). |
| `git log --oneline --first-parent` | Merge subject names the branch; commit subjects carry `[<PACKET-ID>]`. |
| First lines of an agent reply | Agents state the packet ID before anything else. |

Statuses: `MERGED` → `IN PROGRESS` → `QUEUED` → `BLOCKED`.

Commit SHAs in the tables are the **merge commit on `main`**, read from
`git log --first-parent --merges`. Earlier revisions of this file mixed two conventions — some rows
quoted the merge commit, some quoted the branch head that was merged — which is why `RNDR-001a` used
to read `7676f2a` where `git log` says `55376a1`. Normalised here; nothing else about the ordering,
the dependencies or the PR numbers changed.

## Wave 1 — engine skeleton (complete)

Order and dependencies were the proposal in 08:394-408. The human re-sequences after each merge
(08:410).

| # | Packet | Title | Status |
| --- | --- | --- | --- |
| 1 | ARCH-001 | Monorepo scaffold, Vite boot, renderer selection stub, CI skeleton | **MERGED** — PR #1, `932a3c7` |
| 2 | ARCH-002 | ~~Shared interfaces v0~~ → re-scoped: CI on GitHub, PR template, packet template, this tracker | **MERGED** — PR #2, `ac9ef90` |
| 3 | GRND-001 | Rapier WASM adapter + character capsule + WebGL2 smoke boot | **MERGED** — PR #3 `4cc26a1`, GRND-001b PR #4 `d835c0f` |
| 4 | RNDR-001 | render-three adapter: WebGPU/WebGL2 detection, camera, hallway floor stub | **MERGED** — RNDR-001a PR #7 `55376a1`, RNDR-001b PR #8 `610a11e` |
| 5 | CORE-001 | Fixed loop, event bus, heat system, save adapter, debug overlay | **MERGED** — CORE-001a PR #5 `6ce13b1`, CORE-001b PR #6 `4319ce2` |
| 6 | CORE-002 | Authority state machine stub: patrol → suspicious → chase → catch → BUSTED → return | **MERGED** — PR #9, `88895b1` |
| 7 | CONTENT-001 | Content schemas + validator CLI + north entrance zone data + debug labels | **MERGED** — PR #10, `31a3efd` |
| 8 | CONTENT-002 | Hallway zone blockout data: lockers, fire alarm, bottle rocket locker, mop bucket, PA speaker | **MERGED** — PR #11, `1e43a5c` |
| 9 | CHAR-001 | Roger placeholder model data + movement animation stubs | **MERGED** — PR #12, `0aa29d8` |
| 10 | PRNK-001 | Five-stage prank executor + `prank.pull_my_finger` / `prank.fire_alarm` | **MERGED** — PR #13, `0dac915` |
| 11 | UI-001 | Notebook/graffiti HUD shell: heat, score, prompt, pause, skip | **MERGED** — PR #14, `26dd31d` |
| 12 | CUT-001 | Cutscene manager + pause gate + `cutscene.class_bored` | **MERGED** — PR #15, `c3b9074` |
| 13 | DEPLOY-001 | Dockerfile + nginx + k8s base for redbulls-rampage.dcaulton.dev | **MERGED** — PR #18, `9ffe79d` (built and schema-validated locally; never applied to a cluster) |
| 14 | SMOKE-001 | Playwright smoke: boot on WebGL2, spawn, HUD, cutscene pause | **MERGED** — PR #16 `f9430bc`, close-out PR #17 `144f852` |

Wave 1's rows were reconciled from `git log` at SMOKE-001's close-out: nine of them had never been
flipped after their PRs merged. The delivery prose for each — gate numbers, findings, what each
packet declined to do and why — is in [`docs/packets/LOG.md`](docs/packets/LOG.md) and in the
packet's own file under [`docs/packets/`](docs/packets/README.md).

## Wave 2 — character visual pipeline (complete)

Planned in [`docs/ws2/README.md`](docs/ws2/README.md), ratified in
[`docs/ws2/00_decisions.md`](docs/ws2/00_decisions.md), executed as ten packets plus one
Architecture packet. Critical path was
`CHAR-002 → CHAR-003 → CHRP-001 → CHRP-002 → CHRP-003 → RNDR-002 → CHRP-004`; `ARCH-003` ran off the
critical path and blocked nothing because `visualState` is optional.

| # | Packet | Title | Workstream | Status |
| --- | --- | --- | --- | --- |
| W2-0 | ARCH-003 | `RenderEntity.visualState` + the slot/attachment/morph vocabularies | Architecture | **MERGED** — PR #27, `60475d3` |
| W2-1 | CHAR-002 | `prefab` parameter schema v1 + optional `prefab` on the char record | Characters | **MERGED** — PR #20, `b357b7b` |
| W2-2 | CHAR-003 | Roger named-tier prefab, every number cited to a 06 line | Characters | **MERGED** — PR #21, `8f94818` |
| W2-3 | CHAR-004 | Generic tier: shared base + closed variation menu (4 records) | Characters | **MERGED** — PR #24, `8f428d9` |
| W2-4 | CHRP-001 | `tools/charpipe`: prefab → 16-node rigid mesh → `.glb` + binder sidecar | Characters | **MERGED** — PR #22, `fd3148f` |
| W2-5 | CHRP-002 | Converter strictness, determinism, CLI | Characters | **MERGED** — PR #23, `ddae2b5` (root `char:build`/`char:check` still unwired — see Debt) |
| W2-6 | DSGN-001 | Designer v1a: four controls, JSON I/O, silhouette preview | Characters | **MERGED** — PR #28, `1b0a0b0` |
| W2-7 | DSGN-002 | Designer v1b: live glTF preview through the renderer | Characters | **MERGED** — PR #29, `066fea7` (never painted in a browser — see Debt) |
| W2-8 | CHRP-003 | Committed assets + manifest + real `assets:validate` | Characters | **MERGED** — PR #25, `862dd07` |
| W2-9 | RNDR-002 | Renderer glTF path: glb load, cache, attachments, morph defaults | Renderer | **MERGED** — PR #26, `b9bd011` |
| W2-10 | CHRP-004 | Mobile-readiness constants + post-v0.1 character-runtime deck | Characters | **MERGED** — PR #30, `fcce371` (deliberately inert: no runtime consumer, no package-root export, not in the bundle) |

**Non-packet branches merged in the same window:** the Wave 2 plan itself
(`plan/WS2-character-pipeline`, PR #19, `fc9dce3`) and SMOKE-001's close-out (PR #17, `144f852`).

## Wave 3 — third-person control + world containment (planning)

Planned in [`docs/ws3/README.md`](docs/ws3/README.md), ratified in
[`docs/ws3/00_decisions.md`](docs/ws3/00_decisions.md) — Wave 3 opens **D-720…D-739**; the Architecture
band it extends stays D-702…D-719 — and sequenced in
[`docs/ws3/01_sequence.md`](docs/ws3/01_sequence.md). **Row numbers below are that file's build
orders**, and they are the only order that may be followed: D-721 rejects parallelising this wave,
because these packets share `apps/web/src/boot.ts`, `packages/render-three/src/render-three.ts` and
`packages/content/json/zones/north_entrance.json`. Sub-waves: **3A** 1–5 (world + input), **3B** 6–10
(camera + player), **3C** 11–15 (Roger on screen), each with its own exit gate in that file; `CUT-002`
is the only packet allowed to lag its sub-wave.

**Twelve Wave 3 packets are merged; sub-wave 3A and sub-wave 3B are both closed, and sub-wave 3C has two rows merged
and its third row implemented, measured and pushed.**
`RNDR-005` merged as PR #47 (`b1ca346`, 2026-12-22 — **row 12 and this very sentence said "IMPLEMENTED … the PR handed
over by hand" until the `PLY-005` docs branch reconciled them in PR #48**), following `WRLD-004` as PR #45
(`eb6f2b3`, 2026-12-22) and `WRLD-005` as PR #46 (`1c0b758`, 2026-12-22, which `RNDR-005` reconciled in its turn).
`PLY-005` — row 13, the row that ends the zero-character page — merged its **packet and design pass** as PR #48
(`d7ff4b0`, 2026-12-22: the packet file, the five answered questions, and row 12's reconciliation), and its
**implementation** rides `task/PLY-005-character-binding`, cut from `main` at that `d7ff4b0` — every gate measured
green on it (unit 70 / 1 613 · integration 16 / 106, the planned `test/character-binding-boot.test.ts` included · lint
· typecheck · build · content 12 / 446 / 0 errors / 13 warnings · assets and the served-tree check · **e2e 11 / 11**),
**pushed**, and the PR **handed over by hand** because this box still has no `gh` CLI and no `GITHUB_TOKEN`
(AGENTS §1). It is the first row here whose life ran across three branches: `task/PLY-005-content-bound-character-entities`
for the paperwork, this one for the code. `ARCH-004` landed
as PR #33 (`1f54d74`), `WRLD-002` as PR #35 (`7b8f376`), `WRLD-001` as PR #36 (`6d25b12`), `WRLD-003` as PR #37
(`d461c45`), `INP-001` as PR #38 (`30ed8ff`, all 2026-12-20), `PLY-002` as PR #41 (`e0ba531`, also
2026-12-20), `PLY-004` as PR #42 (`4d81f56`, also 2026-12-20), `RNDR-004` as PR #43 (`fd88551`, 2026-12-21) and
`PLY-003` as PR #44 (`30c1d3e`, 2026-12-21 — **`main` is re-measured on it, see "Baseline to beat"**, which is
what retires the `4d81f56` figures that section had carried since `PLY-004`). The other two — rows 14 and 15 —
are specified-but-undrafted slots, and neither is a claim about `main`.
Thirteen of the fifteen rows have a packet file: the twelve shipped ones plus
[`PLY-005.md`](docs/packets/PLY-005.md), which is the first written against `b1ca346` rather than `e82eb3c`; the
remaining two are fully specified in `01_sequence.md` §§2–4 and get their packet file written immediately before
pickup — the rule Wave 2 used. `ARCH-004` was the first thing to land, and everything `RNDR-004`, `PLY-003` and
`PLY-005` were blocked on it for is now in `packages/shared`.

| # | Packet | Title | Owner | Status |
| --- | --- | --- | --- | --- |
| 1 | ARCH-004 | `CameraCommand` + `sendCameraCommand`, optional `IRenderer.raycastScene`, the `IPhysics` read-back trio, four optional `CameraState` fields | Architecture (shared) | **MERGED** — PR #33, `1f54d74` (2026-12-19), from branch `task/ARCH-004-camera-contract`; gates green (unit 54 files / 1,194 tests · integration 6 / 39 · lint · typecheck · build · e2e 7 / 7 · content 12 / 316 / 0 errors); [`ARCH-004.md`](docs/packets/ARCH-004.md) has the verification record and six findings; its 08:417 approval bar is what gated that merge |
| 2 | WRLD-002 | Boot consumes the content pack instead of hard-coded world arrays; the hallway stub demoted to fallback | Architecture (shell) + Content | **MERGED** — PR #35, `7b8f376` (2026-12-19), from branch `task/WRLD-002-boot-content`; gates green (unit 54 files / 1,197 tests · integration 7 / 47 · lint · typecheck · build · e2e 7 / 7 · content 12 / 316 / 0 errors / 13 warnings); real-Chrome probe reads `content: zones 2 / props 26 / chars 5` off the `?debug=1` overlay with `save:` intact; [`WRLD-002.md`](docs/packets/WRLD-002.md) carries the verification record and five findings; its `semanticTag` acceptance line was not met on that branch — no schema declared the field then; `WRLD-001` (PR #36) added it |
| 3 | WRLD-001 | Prop records → fixed collider bodies; `semanticTag` carried through, added to the prop schema | Physics + Architecture | **MERGED** — PR #36, `6d25b12` (2026-12-19), from branch `task/WRLD-001-prop-colliders`; gates green (unit 56 files / 1,231 tests · integration 9 / 63 · lint · typecheck · build · e2e 7 / 7 · content 12 / 316 / 0 errors / 13 warnings · assets 1 / 2 / 0 errors); **25 of 26** shipped props are fixed bodies, `prop.bus_stop.north_01` stays paint as `decoration`, and a lateral torso-height raycast stops on the record it was aimed at; real-Chrome probe reads `bodies 26` and `colliders: 25 of 26 props` off the `?debug=1` overlay; [`WRLD-001.md`](docs/packets/WRLD-001.md) has the verification record and six findings; Content's sign-off on the required-`semanticTag` schema borrow was never recorded on this row and is still owed if it went uncollected; six paths outside its owned list changed — `e2e/smoke.spec.ts` among them, which its own No-touch list names |
| 4 | WRLD-003 | North-entrance and hallway containment props + the validator rules that keep them honest | Content + Physics | **MERGED** — PR #37, `d461c45` (2026-12-20), from branch `task/WRLD-003-north-entrance-containment`; **row reconciled by the `INP-001` branch, which found it still saying IN PROGRESS after the merge** — gates as recorded there (unit 56 files / 1,233 tests · integration 10 / 66 · lint · typecheck · build · e2e 7 / 7 **×6 consecutive** after finding 7 · content 12 / 446 / 0 errors / 13 warnings); **26 new `floor`/`wall` records** take the shipped pack **26 → 52 props** with both zone records untouched, so both contained zones now have floor coverage and a perimeter, and the `?debug=1` overlay reads `bodies 52` / `colliders: 51 of 52 props`; the new `test/zone-containment-physics.test.ts` walks the real capsule at every wall, door and case and checks containment **every tick**, then pins each stop to the authored face of the record that stopped it; [`WRLD-003.md`](docs/packets/WRLD-003.md) has the verification record and seven findings; **Content sign-off on both declared borrows is still owed if it went uncollected, and five paths outside its owned list moved — `e2e/smoke.spec.ts`, named by its own No-touch list, among them, because the authored floors ended the floor-less world three of its oracles were written against** |
| 5 | INP-001 | `@rbr2/input` implements `IInput`: bindings, `beginTick` edges, pointer/wheel as raw deltas | Input + Architecture (shell) | **MERGED** — PR #38, `30ed8ff` (2026-12-20), from branch `task/INP-001-input-action-layer`; gates green on the branch and **re-measured on `main` after the merge** (unit 59 files / 1,291 tests · integration 11 / 68 · lint · typecheck · build · e2e 7 / 7); `@rbr2/input` stopped being a stub: **7 of the 14** `ALL_INPUT_ACTIONS` bound on **14 sources** (WASD + arrow aliases, `Space`/`KeyE`/`KeyF`/`ShiftLeft`/`Escape`, left button as the `look` orbit gate), per-tick `look` and wheel deltas, `pressed`/`released` retired by `beginTick()`, 9 listeners including `blur`/`visibilitychange` so an alt-tab cannot leave a key down; boot owns construct/attach/tick/detach and its `input` fixed-loop system sits **outside** the cutscene gate on purpose; the `MockInput` parity gate is `test/input-mock-parity.test.ts` because nowhere else in the repo may `@rbr2/input` and `@rbr2/testing` be named together; [`INP-001.md`](docs/packets/INP-001.md) has the verification record and six findings; **its own sub-frame acceptance line is unachievable as written (finding 1) and needs Architecture to amend the text; the manual `?debug=1` keyboard check and the pointer-lock `movementX/Y` path still need a human; `test/**` is on its No-touch list and moved anyway, for that parity gate** |
| 6 | PLY-002 | Grounded character controller — step-up, slope limit, jump only from grounded — plus the five `physics-rapier` read-backs it owns | Physics | **MERGED** — PR #41, `e0ba531` (2026-12-20), from branch `task/PLY-002-grounded-character-controller`; **row reconciled by the `PLY-004` branch, which found it still saying IN PROGRESS after the merge** — gates as recorded on its branch (unit 59 files / 1,309 tests · `physics-rapier` adapter 62 · integration 11 / 68 · lint · typecheck · e2e 7 / 7, the previously red containment case **8 / 8** after the P-10 probe-column fix, no bound widened), with `build` listed there as not run (finding P-1: its DoD item 7 assumed an `e2e/smoke.spec.ts` re-point `WRLD-003` had already made) and the `test/boot-rapier-physics.test.ts` borrow uncollected (V-2); `packages/physics-rapier/src/character-controller.ts` is the new file — one `KinematicCharacterController` for the world, six adapter-side tuning numbers each labelled non-canon — and `rapier-types.ts` carries `RapierBody.character`; grounded state surfaces as the concrete-class accessors `characterGrounded` / `characterMotionCount` / `characterTuning`, never on `IPhysics` — which is exactly the accessor `PLY-004` consumes; [`PLY-002.md`](docs/packets/PLY-002.md) has the verification record and ten findings |
| 7 | PLY-004 | The first movement system: `IInput` actions + camera yaw → world-space `MovementIntent`; character facing | Game core + Architecture (shell) | **MERGED** — PR #42, `4d81f56` (2026-12-20), from branch `task/PLY-004-player-movement-system` cut from `main` at `e0ba531` (the merge of `PLY-002`'s PR #41, which is what its Notes 1 assumed had landed); **all eight measured gates green on the branch**: unit 60 files / 1,337 tests (new `packages/game-core/src/player/movement.test.ts`, 26) · integration 12 / 77 (new `test/player-movement.test.ts`, 9) · lint · typecheck · build (index 893.41 kB raw / 236.01 kB gz, rapier 4,336.73 kB) · e2e 7 / 7 · content 12 / 446 / 0 errors / 13 warnings · assets 1 / 2 / 0 errors; Notes 1 was answered **yes** by the architecture owner (2026-12-20) and taken as `IRenderer.getCameraState?(): CameraState \| null` rather than `CameraRigSnapshot`, so movement reads the shipped camera and falls back to yaw 0 with one degradation report when there is no camera to read; `packages/game-core/src/player/{movement,tuning}.ts` are the new files and all three tuning figures are labelled non-canon; **three paths on its own No-touch list moved for that amendment (`packages/shared/src/renderer.ts` + its contract test, `packages/render-three`, `packages/testing/src/mock-renderer.ts`) and a fourth moved because the movement system took ownership of the intent port every tick (`test/zone-containment-physics.test.ts`, finding 4) — all four declared in Verification V-1**; `packages/input/**` and `packages/physics-rapier/**` are empty diffs; [`PLY-004.md`](docs/packets/PLY-004.md) has the verification record and seven findings, including finding 2 (`input.beginTick()` runs before every consumer, so `pressed()` is never true downstream — needs an architecture decision) and finding 3 (nothing in `apps/web` yet sends a `CameraCommand`, so the shipped yaw reads 0 until `PLY-003` lands); the container gate was **not run** — no `docker` CLI on this box and nothing under `deploy/**` or build config moved — and the human `?debug=1` walk clip is still owed |
| 8 | RNDR-004 | The renderer owns the camera: preset table, yaw/pitch/distance clamps, occlusion clamp via `raycastScene`, render-side follow spring, `?cam=` | Render | **MERGED** — PR #43, `fd88551` (2026-12-21). Branch `task/RNDR-004-camera-ownership` cut from `main` at `4d81f56`, one commit (`0c996dc`); the PR had to be opened by hand because this machine has no `gh` CLI and no `GITHUB_TOKEN` (AGENTS §1) — **this row said "IN REVIEW / the PR is not created" until the `PLY-003` branch reconciled it**, since `PLY-003` is cut from that merge; **gates as measured on its final tree**: unit 66 files / 1,442 tests (+6 files / +105 tests over `PLY-004`'s 60 / 1,337 — three new files in `packages/render-three`, three in `apps/web`) · integration 13 / 83 (+1 file / +6 tests, all six in the new `test/boot-camera-framing.test.ts`) · lint `npx eslint .` clean, exit 0 · typecheck `@rbr2/render-three`, `@redbulls-rampage/web` and the root test project all exit 0 · build index 906.11 kB raw / 239.60 kB gz, rapier 4,336.73 kB · content 12 / 446 / 0 errors / 13 warnings · assets 1 / 2 / 0 errors · e2e 7 / 7 in 13.9 s; `CAMERA_PRESETS` in `packages/render-three` is now the only preset table and `DEFAULT_CHASE_CAMERA` is deleted, `apps/web` keeps no camera arithmetic (`playerCameraFraming` delegates to `cameraFrameFor`, and the `?cam=` grammar is `parseCameraModeFlag` / `parseCameraModePitch`, so the retired `pitch:` spelling only prints a note), and the renderer holds the framing — `cameraAuthority` defaults to `"auto"`, `framingMode()` resolves it, the follow spring's lag bound shrinks by quality tier (1.5 / 1.0 / 0.75 m) and `probeOcclusion` eases an arm scale off `raycastScene`; **`packages/shared/**` and `e2e/**` are empty diffs**, which is the point of the packet — the four optional `CameraState` fields go as a request against ARCH-004 §2.3, and the drag-to-orbit gate stays `PLY-003` + `RNDR-006`; [`RNDR-004.md`](docs/packets/RNDR-004.md) has the verification record and **seven findings**, of which two are honest DoD misses: the debug overlay gained **no camera segment** because `packages/game-core/**` is this packet's no-touch list (F-4), and the Deliverable 0 before/after stills were **never captured** (F-6); also recorded: the saved-preset tier is inert until SAVE-001 declares a camera field (F-1), the follow module's comment contradicts the per-tier lag table (F-5), and `packages/game-core/src/player/tuning.ts` still cites `DEFAULT_CHASE_CAMERA` as canon (F-7) |
| 9 | PLY-003 | LMB / pointer-lock drag sends `yaw` / `pitch`, wheel sends `zoom` inside the preset clamp; nothing else sends camera commands | Render + Input | **MERGED** — PR #44, `30c1d3e` (2026-12-21), from branch `task/PLY-003-camera-orbit-input` cut from `main` at `fd88551` (`RNDR-004`'s merge, the row above, so the orbit had a preset table and a clamp to be measured against before a gesture line existed), branch tip `c6cee44`; the PR had to be opened by hand because this machine has no `gh` CLI and no `GITHUB_TOKEN` (AGENTS §1) — **this row said "IN REVIEW / the PR is not created" until the `WRLD-004` branch reconciled it**, since `WRLD-004` is cut from that merge; **all gates measured on the final tree**: unit 67 files / 1,468 tests (+1 file / +26 tests over `fd88551`'s 66 / 1,442 — the new file is `apps/web/src/camera-gestures.test.ts`) · integration 14 / 87 (+1 file / +4 tests, all four in the new `test/camera-gesture-camera.test.ts`) · lint `npx eslint .` clean, exit 0 · typecheck `@redbulls-rampage/web`, every workspace and the root test project exit 0 · build index 907.61 kB raw / 240.06 kB gz (+1.50 kB / +0.46 kB over `fd88551`, for one 304-line module), rapier 4,336.73 kB unchanged · content 12 / 446 / 0 errors / 13 warnings · assets 1 / 2 / 0 errors · e2e 7 / 7 in 12.2 s; **`packages/**` is an empty diff, which is the point** — the whole feature is `apps/web/src/camera-gestures.ts` (`cameraGestureCommands`, a pure per-tick sample → command-list translation, plus `attachPointerLockRequest`) called from the existing `input` fixed-loop system, and it emits raw scaled deltas so `camera-rig.ts` keeps every clamp (**D-730**); `boot.test.ts`'s `cameraCommands[]` rig pins the exact command list the loop emits each tick, idle included, which is what row 9's "nothing else sends camera commands" means as a test; [`PLY-003.md`](docs/packets/PLY-003.md) carries the verification record, **five deviations** — DEV-1 is the one canvas `mousedown` listener that **D-737**'s letter rules out and `INP-001`:363 asks for by name — and **seven findings**, the two that matter being that `CameraCommand` has no recenter variant so PAL-2's ~1.5 s auto-recenter cannot be built from the game side (**F-2**, a shared-contract request), and that no e2e case orbits or zooms because that assertion is `RNDR-006`'s at order 14 (**F-5**); the container gate is **not run** (no `docker` CLI) and the manual PAL-2 walk is **not run** (no browser on this box), so its DoD smoke box stays unticked |
| 10 | WRLD-004 | Visible north-entrance geometry built from prop records; `hallway-stub` stops being the default render path; budget report inside `BACKEND_BUDGET_LIMITS` | Content + Render | **IMPLEMENTED and locally green** on branch `task/WRLD-004-north-entrance-geometry`, cut from `main` at `30c1d3e` (`PLY-003`'s merge, PR #44) — the implementation is one commit on top of the two packet-draft commits that wrote the trackers; **pushed**, and the PR is **not opened** because this box still has no `gh` CLI and no `GITHUB_TOKEN` (AGENTS §1), so the compare link plus the finished body are handed over by hand; **all gates measured on the final tree**: unit 68 files / 1,527 tests (+1 file / +59 tests over the cut's 67 / 1,468 — the new file is `packages/render-three/src/prop-geometry.test.ts`, 42 tests) · integration 14 / 90 (+3 tests, all three in the existing `test/boot-content.test.ts`, which is **DEV-3**) · lint `eslint .` exit 0 · typecheck every workspace plus the root test project exit 0 · build `index` 917.63 kB raw / 243.65 kB gz (**+10.02 kB raw / +3.59 kB gz over `30c1d3e`'s 907.61 / 240.06, on `index` alone** — no new chunk, no new asset, no new dependency), `three.webgpu` 744.41 kB / 208.85 kB gz and rapier 4,336.73 kB unchanged · content 12 / 446 / 0 errors / 13 warnings (the inherited 13; none added) · assets 1 / 2 / 0 errors · e2e 7 / 7 with `e2e/smoke.spec.ts` untouched — and the honest footnote this repo insists on: in the re-run battery `pnpm build` returned `129` (SIGHUP, before vite printed a chunk line) and `pnpm test:e2e` timed out on its own preview server, and both were re-run standalone to the numbers above, with the log named per row in V-1; **what shipped** is `zonePropStubBuilder` + `ZonePropGeometrySource` + `ThreeRendererOptions.propGeometrySource` + `RendererStats.propGeometry`, turning the pack's **52 prop records into 143 parts from 97 distinct geometries inside 17 palette slots per zone**, boot's D7 split so `propEntities` holds only zone-less records and the content line prints `52/52 props placed (0 global + 52 zone)`, and `ZoneRoots.drawCalls()` counting 143 and returning to **0** on stream-out while **`zone-roots.ts` stayed out of the diff** (**DEV-2**); the budget claim, measured: **161 of 450** webgl2 renderables (36%) against 23% of 700 on webgpu, the four-pack probe tripping webgl2 with `{ dimension: "drawCalls", used: 590, limit: 450 }`, and **no `BACKEND_BUDGET_LIMITS` value moved** (**N4**); the pack is `zone.north_entrance` 15 + `zone.hallway_north_1` **37** and `sub_basement` has **no prop records at all**, so this packet's planned `39 + 13` split is corrected in V-3 rather than repeated; [`WRLD-004.md`](docs/packets/WRLD-004.md) carries the verification record, **six deviations** — **DEV-5** is the one a reviewer must read: the builder applies Content's `yawRadians` to the visual while colliders stay axis-aligned AABBs, the exact mismatch **D6** exists to prevent, and **N2** is corrected on this branch instead of kept; **DEV-6** is the no-touch one, four wave-3 tracker files (`docs/ARCHITECTURE.md`, `PLY-003.md`, `PLY-004.md`, `RNDR-004.md`) reconciled by the pre-implementation commit `7a37074` and declared rather than folded in, droppable from the PR without touching the feature — plus **five findings** (`W4-F1`…`W4-F5`); one box stayed unticked when this row was written — the PR — and **it is since merged**: PR #45 as `eb6f2b3`
(2026-12-22), reconciled here by `WRLD-005`, which is cut from that merge. The other box is still open on purpose:
nobody has watched anyone walk into the north entrance (**N5**), so the human clip is still owed |
| 11 | WRLD-005 | `assets/characters/` served from `publicDir`; `assets:validate` covers the served tree and the manifest ↔ record id tie | Content + Architecture | **MERGED** — PR #46, `1c0b758` (2026-12-22), from branch `task/WRLD-005-serve-character-assets` cut from `main` at `eb6f2b3` (`WRLD-004`'s merge, PR #45) and pushed at `c92c1c6`; the PR had to be opened by hand because this box has no `gh` CLI and no `GITHUB_TOKEN` (AGENTS §1) — **this row said "IMPLEMENTED and locally green … the PR handed over as a compare link plus finished body" until the `RNDR-005` branch reconciled it**, since `RNDR-005` is cut from that merge; the packet file was written **after** the implementation, declared as **DEV-1**; **all gates measured on the final tree**: unit 69 files / 1,545 tests (+1 file / +18 tests over the cut's 68 / 1,527 — `tools/asset-manifest/src/sync.test.ts`) · integration 15 / 99 (+1 file / +9 tests — the new `test/character-assets-serve-consistency.test.ts`) · lint `eslint .` exit 0 · typecheck every workspace plus the root test project exit 0 · build `index` 917.63 kB raw / 243.65 kB gz, **identical in hash and size to `eb6f2b3`'s** — no bundle weight, because the assets are copied, not bundled — · content 12 / 446 / 0 errors / 13 warnings (the inherited 13; none added) · assets **1 / 2 / 0 errors on the committed root and the same 1 / 2 / 0 on the served root** (`pnpm assets:validate apps/web/public`, the served-tree gate row 11 asks for) · e2e **7 / 7** with `e2e/smoke.spec.ts` untouched; **what ships** is `tools/asset-manifest/src/sync.ts` — `assets:sync` / `assets:link` / `assets:check`, `D-736`'s copy-not-symlink rule as one engine behind three verbs — wired into root `pnpm dev` and `pnpm build` so nobody can forget it, with CI running sync → `assets:check` → served `assets:validate` immediately after Install because the integration gate, the build, `vite preview` and the browser smoke all read `apps/web/public`; the served copy stays **derived and ignored** in both `.gitignore` and `.dockerignore` (`apps/web/public/` carries no committed file on any branch, and committing the copy would create the second source of truth `D-736` exists to prevent; excluding it from the docker context keeps an image from serving bytes the container never built); `pnpm assets:sync` lays **5 files / 68,831 bytes** and `vite preview` answers all five urls with **200 at the committed byte lengths**, both `.glb`s among them at 32,448 / 32,396 B, so `D-735`'s "a 404 discovered at packet 13 costs a day" is closed before `RNDR-005` fetches anything — though `httpCharacterAssetSource` still has **no caller**, and nothing in `packages/render-three/**` changed; D-734's id tie is asserted across the two trees by *answers every manifest entry at the url the renderer will ask for*, *sibling binder naming the same asset id*, *covers every shipped character record exactly once through `sourceRecords`* (5 records → 2 assets: `char.roger` alone, the other four through the generic body) and *refuses a drifted served copy and names the file*; the honest footnotes: **the container gate was not run** (no `docker` CLI here) even though `.dockerignore` and the root build script are build config, so that DoD box stays unticked (**N1**); the fresh-clone simulation went red first on **this packet's own wrong expectation** — the validator reports `manifests` relative to the root it was given, so the served root says `assets/characters/manifest.json` (**F-2**, and the test was fixed, not the report); `vite preview` answers an **unknown** asset url with 200 and the SPA shell too, so `response.ok()` is not an asset assertion and the oracle must be byte length (**F-3**, aimed at `RNDR-006`); `assets:link` ships unused on purpose; three files outside its own packet file were reconciled and declared as **DEV-4** (`PACKETS.md` row 10 + this row + the wave-status paragraph above, this packet's `docs/packets/LOG.md` entry, and the one Model-assets line of `docs/STATE_OF_THE_GAME.md`'s arithmetic table); six findings and two boxes deliberately left unticked in [`WRLD-005.md`](docs/packets/WRLD-005.md); no new dependency |
| 12 | RNDR-005 | Character visuals as children of the camera rig (D-405); a `deps.characterAssetSource` seam in boot; capsule fallback named on the overlay | Render | **MERGED — PR #47, `b1ca346` (2026-12-22)** — implemented on branch `task/RNDR-005-character-visual-camera-rig`, cut from `main` at `1c0b758` (`WRLD-005`'s merge, PR #46, the row above) — the packet file was drafted first, at `fb7f948`, and implemented on top of itself; **pushed at `570f873` + `6c200ac`**, the PR **opened by hand** because this box has no `gh` CLI and no `GITHUB_TOKEN` (AGENTS §1), and **this cell reconciled by the `PLY-005` branch, which found it still saying IMPLEMENTED after the merge**; **all gates measured on the final tree**: unit 70 files / 1,581 tests (+1 file / +36 tests over `1c0b758`'s 69 / 1,545 — the new `packages/render-three/src/character-visuals.test.ts` with 18 direct tests, plus rig-placement, budget and ledger assertions in `packages/render-three/src/gltf-character.test.ts` (+9 → 53), `apps/web/src/boot.test.ts` (+6 → 73) and `apps/web/src/renderer-setup.test.ts` (+3 → 25); `render-three.test.ts` needed no change) · integration 15 / 99 **unchanged** — declared as **DEV-6**: the planned `test/character-visuals-boot.test.ts` was not created, boot-side coverage lives in `apps/web/src/boot.test.ts` instead, so `test/character-assets-serve-consistency.test.ts` is now provably redundant and was left alone · lint `eslint .` exit 0 · typecheck every workspace plus the root test project exit 0 · build exit 0, `✓ built in 5.21 s`, only the pre-existing large-chunk warnings · content 12 / 446 / 0 errors / 13 warnings (the inherited 13; none added) · assets **1 / 2 / 0 errors** and the served tree laid at 5 files / 68,831 B with no drift · **e2e 10 / 10** (the first new spec since `e2e/smoke.spec.ts` shipped) with the new `e2e/character-assets.spec.ts`: all five manifest-derived urls under the app's own `CHARACTER_ASSET_BASE_URL` answer as the committed files byte for byte (manifest 228 B, the two bodies 32,448 / 32,396 B, the two binders 1,848 / 1,911 B, `.glb` magic number checked), the boot pinned to `?renderer=webgl2&quality=low&debug=1` prints a `chars: N rigs · N instances` segment with no fallback named and no console error, and a hand-sent `char.roger` ends as `chars: 1 rig · 1 instance` on the panel with the adapter's own report answering `source: true`, `placement: "camera-rig"`, `rigInstanceCount: 1`, zero fallbacks, over **exactly** roger's two urls and nothing else — WRLD-005's **F-3** honoured: byte length (and byte equality) is the oracle, never `response.ok()`, because the dev server answers an unknown asset url with 200 and the SPA shell; **what ships** is `packages/render-three/src/character-visuals.ts` (`CharacterVisualRig` — per-entity asset load and one rebind per asset, the `source` / `placement` split the budget can never misread, and a failure ledger whose reasons are `no-source` / `missing` / `binder` / `load`), the render-owned `rbr2.camera-rig` anchor (`CHARACTER_VISUAL_ANCHOR_NAME` at `character-visuals.ts:42`, the `Group` at `:125`) — a **scene child** whose position tracks the camera's translation, deliberately not a child of `camera-rig.ts`'s camera — and exactly one placement step, `placeCharacterRig()`, called from all three paths that move the camera (`sendFrame`'s `sendCameraState` tail, `sendCameraCommand`'s spring settle, the `?cam=` boot pose) — character instances never enter `zoneRoot` and never join the `raycastScene` mesh list, `sceneRenderables()` adds the anchor to its existing `zoneRoot + entityRoot + vfxRoot` sum so `checkBudgets()` cannot go blind, `apps/web` supplies the source (`CHARACTER_ASSET_BASE_URL = "/assets/characters"` at `renderer-setup.ts:159`, D-734's url layout composed by `characterAssetPaths`, **no runtime `manifest.json` fetch**, no env override) and names every new ledger entry exactly once through `reportDegradation` plus a `chars: N rig · N instance · N fallbacks (…)` overlay segment that survives a swallowed content load; the honest footnotes: **manual steps 3 and 4 of the packet's own smoke list were not run**, and **F-1** is explicit that this is not a wiring gap — `boot.ts` attaches the input adapter, builds and gates the movement system and registers it on the fixed loop, so what is missing is a human watching a screen for pointer lock, a held key and a near-constant screen offset; nothing asserts `chars:` in a browser besides this packet's own third test, and no screenshots exist because an agent cannot attach them (**F-4**), while `e2e/README.md`'s "what this gate does **not** cover" note still says boot's loop registers only physics and heat with no input adapter to drive — which `INP-001`, `PLY-003` and `PLY-004` have since made only half true, and retiring it is SMOKE-001's claim to fix, not this diff's (**F-5**); no browser assertion walks the node graph or the camera (**F-2**) and there are no pixels (**F-3** — shipped content still sends no `char.*` entity, so a booted page's honest counts are zeros until row 13 binds one); two `PACKETS.md` reconciliations declared as **DEV-8** (row 11 above and the wave-status paragraph, both false since `1c0b758`) and one docs shape change as **DEV-7** (`e2e/README.md` grew three rows and its test-count heading, not the one row the packet allowed); five findings and three boxes deliberately left unticked in [`RNDR-005.md`](docs/packets/RNDR-005.md); no new dependency |
| 13 | PLY-005 | `char.roger` bound to the player entity; `char.generic_hall_monitor` placed from content through the same path | Content + Render | **IMPLEMENTED and locally green** on branch `task/PLY-005-character-binding`, cut from `main` at `d7ff4b0` (this packet's own docs PR #48, which sits on `b1ca346` — `RNDR-005`'s merge, the row above, since `01_sequence.md:128` puts that row first so a content record only lands on a path already proven with a hand-built descriptor); **pushed**, and the PR is **not opened** because this box has no `gh` CLI and no `GITHUB_TOKEN` (AGENTS §1), so the compare link plus the finished body are handed over by hand; **all gates measured on the final tree**: unit 70 files / 1 613 tests (**+32** over `b1ca346`'s 1 581 with **no new unit file** — `apps/web/src/renderer-setup.test.ts` +14, `apps/web/src/boot.test.ts` +7, `tools/content-validate/src/pack.test.ts` +7, `packages/render-three/src/entity-visuals.test.ts` +4) · integration **16 / 106** (+1 file / +7 tests — the new `test/character-binding-boot.test.ts`, exactly the spec this packet planned and the one `RNDR-005` **DEV-6** predicted) · lint `eslint .` exit 0 with no diagnostics · typecheck every workspace plus the root test project exit 0 (`tsconfig.tests.json` covers `e2e/**/*.ts`, so the rewritten spec is type-checked) · build exit 0 (`✓ built in 5.48 s` on the final tree), only the pre-existing large-chunk warnings · content 12 / 446 / **0 errors / 13 warnings** (the inherited 13; a `placement` is a field, not a record) · assets **1 / 2 / 0 errors** and the served tree unchanged at 5 files / 68 831 B with `assets:check --fail-on-change` not tripping · **e2e 11 / 11** — `e2e/character-assets.spec.ts` now asserts against what the page binds by itself: a healthy boot reads `chars: 2 rigs · 2 instances` and every bound asset id is asked for by the page, and with `/assets/characters/**` blocked both asset ids are still named, with a reason, at zero instances; **what ships** is `placement` on `char.schema.json` plus its two new validator errors (a `zoneId` naming no declared zone, a point outside that zone's `bounds`), `placedCharacterEntities` / `playerCharacterRenderEntity` / `playerCharacterAssetId` / `characterFeetY` in `apps/web`, and a standing character placeholder capsule in `packages/render-three` that no longer hangs a metre under its own transform; `char.roger` is not a string anywhere in `apps/web`'s production code, the hall monitor's position exists only in its own record, a placed NPC adds no physics body, and moving `playerCharacter: true` in a fixture moves which asset the player wears; `packages/shared/**` and `packages/physics-rapier/**` are empty diffs and the overlay's `bodies` / `colliders:` counts did not move; **`test/boot-content.test.ts` moved and is not on this packet's owned list — declared as DEV-1** — with DEV-2 the scope-budget overshoot (1 394 insertions, 1 013 of them test lines) and DEV-4 the extra `character-binding:` degradation line; [`PLY-005.md`](docs/packets/PLY-005.md) has the verification record, **five deviations DEV-1…DEV-5** and **seven findings F-1…F-7**, of which **F-1** is that nobody has looked at it yet (an agent cannot attach a screenshot) and **F-7** is that `docs/context/04_content.md` §5.1 still does not list `placement` — **CR-5.1-a**, filed and uncollected |

| 14 | RNDR-006 | e2e visual smoke: character mounted, non-background pixels in the frame-centre box, wall-stop position, orbit/zoom, fallback named | Testing | **IMPLEMENTED and locally green** on branch `task/RNDR-006-visual-smoke-e2e`, cut from `main` at `2f24843` (`PLY-005`'s merge PR #49 — the row above, because this row's pixels only mean something once a content record mounts a character); **pushed**, and the PR is **not opened** because this box has no `gh` CLI and no `GITHUB_TOKEN` (AGENTS §1), so the compare link plus the finished body are handed over by hand; **all eight gates measured on the final tree**: build exit 0 (`101 modules transformed`, `✓ built in 2.71 s`) · lint exit 0 with no diagnostics · typecheck every workspace plus the root test project exit 0 · unit **43 files / 598 tests** · integration **22 tests** · content **12 / 446 / 0 errors / 13 warnings** (the inherited thirteen; nothing here touches content) · assets **1 / 2 / 0 errors** · **e2e 21 / 21 in 1.8 m, 0 skipped** — 4 `character-assets` + 7 `smoke` + **10 new `visual-smoke`**; **what ships is one spec file**: the frame is judged by **counted pixel statistics** (warm-pixel count, distinct-colour count, modal share in the `240×360` centre box) with a **ceiling measured on a control box** above it instead of a golden screenshot, because no box in this frame is flat (**F-4**); the character half is a **differential** — the same geometry measured with `**/assets/characters/**.glb` aborted has to lose the warm pixels and keep `loop-started` with `instances === 0` and both asset ids named, so "the assets went away" and "the app broke" cannot print the same result, and the manifest is *not* the lever (**F-3**); the camera half asserts `Δyaw` / `Δpitch` / `Δdistance === pixels × gain` to `1e-6` with pointer lock **refused** on purpose — headless Chrome grants a lock the input adapter then cannot read, so every gesture would measure zero (**F-1**, handed to `RNDR-007`) — and reaches the rig's own `2.5` / `12` clamps in 600-px notches because `camera-gestures.ts:96` drops pixels past `1200` per tick (**F-7**); the wall half walks `KeyW` north from `z = -18` and rests at `bounds.max.z + 0.35` ±0.05 m (**`-23.4479`** against the geometric `-23.45` — Rapier settles 2 mm off the face, **F-5**), no side-slide, no creep over 600 further ticks; the WebGPU half runs in its own browser process with `--enable-unsafe-webgpu`, probes **`navigator.gpu`** (an early draft read `globalThis.gpu`, which is `undefined` on every page, and skipped on the one machine that had booted `webgpu` all afternoon — **F-8**), then **branches on what the loop does**: advanced → `MIN_SETTLED_TICKS` and a silent page, stalled → a GPU-shaped page error is *required* and the stall is annotated, because this box's software WebGPU boots `webgpu` / `low`, presents 3–7 frames and freezes on a Dawn `createBuffer … mappedAtCreation` refusal while `report().errors` stays empty (**F-9**) — so **a green A10 is not evidence that WebGPU renders here**, and demanding 240 ticks unconditionally would have gated on the rasteriser instead of on the app; the capsule radius is **restated from `packages/physics-rapier/src/backend.ts:25`** because the live geometry cannot be read from an e2e test (**F-6** — `requireBody` answers a wrapper on `Object.prototype`, `colliderDescFor` → `null`, `getBodyColliderRecords` → `[]`), which makes A9 a behavioural guard and says so rather than claiming a read; `e2e/README.md` gains the spec's assertion rows, five fragility notes, and the correction of its "Roger cannot be walked" claim (**DEV-1**; **DEV-2** is the request-abort technique itself); no production, package, config, content or asset file is touched and `packages/shared/**` + `playwright.config.ts` are empty diffs; [`RNDR-006.md`](docs/packets/RNDR-006.md) carries the verification record, **DEV-1…DEV-2** and **F-1…F-9**, of which **F-1** and **F-9** are addressed to `RNDR-007`, and the screenshot/video pass is still a human's |
| 15 | CUT-002 | `cutscene.pause_catch` — the BUSTED overlay with the camera parked | Cutscene | **IMPLEMENTED and locally green** on branch `task/CUT-002-pause-catch-camera-park`, cut from `main` at `4eb9bfb` (`RNDR-006`'s merge, PR #50 — the newest merge: `01_sequence.md` §4 keeps this row **outside the §1 dependency graph**, the only packet allowed to lag, so it took what `main` had most recently merged instead of a named predecessor); **pushed**, and the PR is **not opened** because this box has no `gh` CLI and no `GITHUB_TOKEN` (AGENTS §1), so the compare link plus the finished body are handed over by hand; **all eight gates measured on the final tree**: lint `eslint .` exit 0 with no diagnostics · typecheck every workspace plus the root test project exit 0 · unit **75 files / 1,648 tests** (+5 files / +35 tests over the cut's 70 / 1,613 — the new files are `packages/cutscene/src/shot.test.ts` 7, `packages/cutscene/src/watched.test.ts` 4, `apps/web/src/cutscene-camera-park.test.ts` 11, `apps/web/src/cutscene-screen.test.ts` 8, `apps/web/src/cutscene-trigger.test.ts` 5) · integration **17 / 113** (+1 file / +7 tests, all seven in the new `test/cutscene-pause-catch.test.ts`) · content **13 files / 455 records / 0 errors / 13 warnings** (`cutscenes: 2`; the thirteen are the inherited debt ledger, none added) · assets **1 / 2 / 0 errors** · build exit 0 (`106 modules transformed`, `✓ built in 1.93 s`, `index` 929.33 kB raw / 247.45 kB gz) · **e2e 21 / 21 in 1.7 m, 0 failed, 0 skipped** with `e2e/**` an empty diff; **what ships**: `busted.started` now reaches `cutscene.pause_catch` through `apps/web/src/cutscene-trigger.ts` — one subscription, no phase guard, every refusal left to the manager — which is the consumer half `CUT-001`'s own objective said was missing ("complete and unreachable"); `packages/cutscene/src/shot.ts` is the one account of what a timeline has on screen (`{ cutsceneId, stepIndex, cameraPreset, panelAsset }`, read off `onStep`) and it is read by two new shell consumers, `apps/web/src/cutscene-screen.ts` (`#cutscene-fade` / `#cutscene-overlay` / `#input-veil`, with the skip button's click and `Escape` **consumed**, which is the only thing that makes a long cutscene skippable) and `apps/web/src/cutscene-camera-park.ts` (holds a `setPreset close` claim against a loop that re-describes the player's framing every frame, keeps a wheel-and-drag player's own zoom/orbit as rig-measured deltas on restore, and degrades to preset-only with one report when `getCameraState` is absent); the timeline steps at the **head** of the frame callback so a step and what it draws reach the same frame; `packages/cutscene/src/watched.ts` adds `createReplayableCutsceneWatchedStore`, an **interpretation** of 03:200 / D-119 for a recurring-state beat (Notes 1 — Architecture's call, not this branch's); **five deviations** (DEV-1 the validator's shipped-pack canaries, DEV-2 CUT-001's integration gate now resolves its timeline by id, DEV-3 a type-only `presetId` narrowing in `RNDR-004`'s `boot-camera.ts`, DEV-4 the two package indexes plus the `fadeIn` step-builder, DEV-5 `boot.test.ts`'s `?debug=1` bus-listener count `1 → 2`) and **six findings**, the sharpest being **F-1**: the new full-screen veil silently ate every HUD click, because `.ui-root` was absolutely positioned with `z-index: auto`, and only the pre-existing browser smoke caught it — fixed with `.ui-root { z-index: 55 }` over the veil's `50`, giving styles.css its first deliberate layering ladder (fade 30 / overlay 40 / veil 50 / ui-root 55 / boot·fatal 60); `packages/shared/**`, `packages/render-three/**`, `packages/ui/**` and `e2e/**` are empty diffs; [`CUT-002.md`](docs/packets/CUT-002.md) carries the verification record; the container gate is **not run** (no `docker` CLI on this box, `deploy/**` untouched) and the screenshot/video pass is still a human's — and the honest limit: **nothing in `apps/web` publishes `busted.started` in normal play yet** (game-core's state machine does, at `packages/game-core/src/authorities/state-machine.ts:392`, and Debt §1 says it is never registered on the fixed loop), so this row closes the consumer half and leaves the publisher half where it was; **two follow-up commits after the first push (`a7595de`)** — `cd8621c` corrects the reason this row's input veil was given: the code comment, the test beside it, and the packet's C2-5 and F-3 all claimed heat keeps decaying under a `BUSTED` card and cited a `heat.freeze` / `heat.freezetime` distinction that exists nowhere in the repo or the context docs, whereas `apps/web/src/boot.ts` gates `heat` with movement and physics while `cutscene.simulationPaused`, so the beat **defers** cooling rather than burning it; C2-5 is restated on what the veil really covers — boot's gesture gate already drops the camera drag under that flag, and `attachPointerLockRequest` is a canvas click no sim gate reaches — and `523f003` records the correction and re-measures every gate on the corrected tree with unchanged results (lint · typecheck · build exit 0, `✓ built in 1.84 s` at the same `index` 929.33 kB raw / 247.45 kB gz, comment-only diff · unit 75 / 1,648 · integration 17 / 113 · content 13 / 455 / 0 errors / 13 warnings · assets 1 / 2 / 0 errors · **e2e 21 / 21 in 1.7 m**); **no behaviour changed in either commit** |

> **Flagged, not decided** (08:388): two deliverables the pre-rewrite plan gave to `WRLD-004` —
> **zone transitions in both directions** and the **`player.transform` handoff** from shell to game-core
> — appear in no Wave 3 row *and* in no Wave 4 handoff row of `01_sequence.md`. `bootActiveZones` still
> hands the renderer exactly one zone at weight 1 (`apps/web/src/renderer-setup.ts:38-44`), so no packet
> in this wave makes the game cross a zone boundary. Either name the packet that owns them or record
> them as an explicit Wave 3 non-goal; this tracker does not decide it.

## Wave 4 — make it alive (planning)

Planned in [`docs/ws4/README.md`](docs/ws4/README.md), ratified in
[`docs/ws4/00_decisions.md`](docs/ws4/00_decisions.md) — Wave 4 opens **D-740…D-755**, contiguous
after Wave 3's D-720…D-739 — and sequenced in
[`docs/ws4/01_sequence.md`](docs/ws4/01_sequence.md), whose §§2–4 are the only build order: **4A**
orders 1–3 (prompt → prank → score), **4B** 4–7 (crowd → animation → patrol → dressing), **4C** 8–9
(audio engine → bark/cue records). The wave is judged on ALIVE-1…ALIVE-5: one prank you can see and
score, six students walking the hallway's authored polyline, a patrolling hall monitor, procedural
walk/idle on the rig's own nodes, and an audio graph that is either audible or honestly silent. The
asks it files rather than edits — shared interfaces, content schema, context docs — are in
[`docs/ws4/02_change_requests.md`](docs/ws4/02_change_requests.md), and three questions
(`mumble-voice-lab`, bark delivery, crowd size/navigation) stay with the human, each with a
provisional default the packets are wired to. It was written against `1ef0e30` (PR #51, `CUT-002`
merged, 2026-12-23), whose live boot zone is `zone.hallway_north_1`, not the manifest's
`zone.north_entrance` (README §baseline).

**Nine packets are booked; rows 1 and 2 are merged and row 3 is implemented, pushed and awaiting its PR.** Exactly as
in Waves 2 and 3, a packet file is written immediately before pickup — `docs/packets/` now has
[`INT-001.md`](docs/packets/INT-001.md), [`PRNK-002.md`](docs/packets/PRNK-002.md) (written at completion rather than at
pickup, which its own header records and its Notes state as a break in the convention) and
[`SCI-001.md`](docs/packets/SCI-001.md), which is the first Wave 4A file written spec-first: its Objectives, Owned paths,
Boundary, Design decisions and Verification plan were committed at pickup and its Implementation, Verification record and
Findings filled afterwards, so the row's own file states whether a clause was met before or after the fact. No
`CRWD-001.md` … `BARK-001.md` yet; that absence is the state, not a gap. Rows 1–3 are sub-wave 4A, 4–7 are 4B, 8–9 are
4C.

| # | Packet | Title | Owner | Status |
| --- | --- | --- | --- | --- |
| 1 | INT-001 | Interaction prompt authority: nearest interactable, `interaction.prompted`, `interact` edge → prank start | Game core + Architecture (shell) | **MERGED** — branch `task/INT-001-interaction-prompt`, cut from `main` at `57f10dd` (PR #52); pushed as PR **#53** and **merged into `main` as `cb99178`**. Gates on the final tree: typecheck exit 0 · lint exit 0 · unit **76 files / 1,690 tests** (+1 file / **+42** over CUT-002's 75 / 1,648, the whole delta being `interaction-prompt-system.test.ts`) · integration **17 files / 113 tests, unchanged** — finding **F-3**: this wave's gate **G4** `shell: prompt` cell has never been filled by any suite, because no file in `test/` imports the new system · content **13 files / 455 records / 0 errors / 13 warnings** (the inherited ledger, none added) · assets **1 / 2 / 0 errors / 0 warnings** · build exit 0 · **e2e 21 / 21** (the browser gate says nothing regressed — no spec can assert a chip that nothing constructs). What shipped is `packages/game-core/src/interaction/` (`tuning.ts` 39 · `targeting.ts` 245 · `interaction-prompt-system.ts` 965, 26 names re-exported through the package index: 10 values, 16 types): D-741's three criteria applied in **hook → reach → facing** order with the eligibility gate before any measurement (12 pack candidates offered, 1 eligible, the nearer `prank.locker_open` locker refused and reported once), the wave's only `hookRef → PrankId` parse, D-742's `` `${requiredVerb} — ${displayName}` `` joined from the records, publication on **change only** (the HUD's `HUD_PROMPT_TTL_MS` is quietly a cancel key — finding **F-2**), and one `interact` edge consumed as exactly one `executor.start` or a recorded no-op (D-743). Clearing is a second `interaction.prompted` carrying `prompt: ""` because `interaction.cleared` does not exist — **CR-4-1** stays open. **The row's two shell items are deferred: DEV-1 / F-1** — `@rbr2/content` exports no `SHIPPED_PRANKS` and `boot()` constructs no `PrankExecutor`, so a wired shell here would render a prompt that cannot act (the defect D-741's candidate rule exists to prevent); the packet carries the paste-ready `boot()` wiring and the `interact:` overlay format for PRNK-002 to land with the registry. No shell file is touched, and nothing visible changes on this branch. **Both deferred items have since landed, on row 2's branch**: `@rbr2/content` now exports `SHIPPED_PRANKS`, `boot()` constructs both the prompt system and the executor (adapters in `apps/web/src/prank-wiring.ts`), and **F-3** is closed by `test/prank-executor-boot.test.ts` — while PRNK-002's **F-5** records that this row's **F-2** ask (≤ 2 `interaction.prompted` through the bus into the real HUD reducer) is only half answered. [`INT-001.md`](docs/packets/INT-001.md) has the verification record, the one deviation and three findings |
| 2 | PRNK-002 | Prank executor in the world: `SHIPPED_PRANKS` registration, VFX sink, heat port, HUD callout | Game core + Content | **MERGED** — branch `task/PRNK-002-executor-and-prompt-in-boot`, cut from `main` at `cb99178` (row 1's merge); opened as PR **#54** and **merged into `main` as `bad38c6`**. (This cell still read "in review, PR not opened" until `SCI-001`'s pass corrected it — the merge happened outside the box that wrote it, so no packet commit could have known; recorded here so the tracker and `git log` agree.) Gates on the final tree: lint exit 0 · typecheck exit 0 · unit **77 files / 1,718 tests** (+1 file / **+28** over row 1's 76 / 1,690, the whole delta being `apps/web/src/prank-wiring.test.ts`; two `boot.test.ts` census assertions move — `loop.systemCount 4 → 6`, panel `listeners 2 → 3`) · integration **18 files / 123 tests** (+1 file / **+10**, all of it `test/prank-executor-boot.test.ts`) — row 1's **F-3**, "no file in `test/` imports the new system", is closed: that file asserts `handle.interaction.snapshot()` and the real `interaction.prompted` stream · content **13 files / 455 records / 0 errors / 13 warnings, `pranks: 2`** — row 1's ledger unchanged, this packet adds no record · assets **1 / 2 / 0 errors / 0 warnings** · build exit 0 · **e2e 21 / 21** · `docker:build` **not run** (no `docker` CLI, `deploy/**` untouched) and the row's manual clause (walk to the alarm, see the marker) **not run and not attached** — no display, no clip. What shipped: `SHIPPED_PRANKS` in `packages/content/src/index.ts` (raw records — the grammar and its parser stay in game-core), `boot()` constructing `InteractionPromptSystem` **and** `PrankExecutor` with the executor's four sinks (heat unwrapped into `HeatSystem.addHeat`; the HUD callout, already live in `hud-state.ts`, needing no code; a `score.awarded`-only bridge whose `total` is its own counter; a record-driven `vfx.*` sink reached only from `prank.effect`), both systems behind `simulationGate` after physics, and one new overlay **field** (`interact`) with no new segment and `score:` still `n/a` — filling it is SCI-001's exit gate. The adapters live in `apps/web/src/prank-wiring.ts` rather than `packages/game-core/src/pranks/**` as this row suggested (**DEV-1**: boot composition needs `@rbr2/content` record shapes and no game-core module may import that package); `vfx-ledger.ts` and `renderer-setup.ts` needed nothing. **Nothing under `packages/game-core/**` or `packages/shared/**` moved.** Five findings and **F-1 is the one to read before row 5 closes**: `prop.fire_alarm.basic.requiredVerb` is `"E"` while `prank.fire_alarm.triggerVerb` is `"pull"`, the prompt system forwards the **prop's** verb (`interaction-prompt-system.ts:749`) and the executor compares the **definition's** (`executor.ts:407`) — so **the shipped pair answers `wrong_verb` and the alarm cannot be triggered in the browser**; every success-path test here runs on a fixture that rewrites the prop's verb, and the shipped combination is pinned as a refusal. **F-2**: of the three prank ids the shipped props hook (`fire_alarm` ×1, `locker_open` ×2) only one has a record, and `pull_my_finger`'s record has no hook. **F-3**: `zone.enter(...)` / `audio.*` / `pa.*` hooks can never prompt under D-745's registry gate — a grammar decision, not a bug. **F-4**: heat is asserted as "it moved", not "by the record's delta". **F-5**: row 1's **F-2** ask (≤ 2 `interaction.prompted` through the bus into the real HUD reducer) is only half landed — the bound here is one publish per tick, and the rig does not mount the reducer. [`PRNK-002.md`](docs/packets/PRNK-002.md) has the verification record, the V-1…V-18 gate table and the deviations |
| 3 | SCI-001 | The smallest score system: the executor's points once per prank, `score.awarded` | Game core | **IN REVIEW** — branch `task/SCI-001-score-system-in-boot`, cut from `main` at `bad38c6` (row 2's merge); code at `a357b99` plus these records, committed and **pushed**, PR **not opened** — this box has no `gh` CLI and no `GITHUB_TOKEN`, so the compare link and the finished body are handed over by hand (AGENTS §1). Gates on the final tree: focused **13 + 81 + 10 passed** (`score.test.ts`, `boot.test.ts`, `test/prank-executor-boot.test.ts`) · lint exit 0 · typecheck exit 0 · unit **78 files / 1,732 tests** (+1 file / **+14** over row 2's 77 / 1,718, the whole delta being `score.test.ts`; boot's own file 80 → 81 is DEV-1's one added test) · integration **18 files / 123 tests, unchanged** — the two test files this row touched were already collected, which is what two declared deviations should look like on a count · content **13 files / 455 records / 0 errors / 13 warnings** (inherited ledger, nothing added) · assets **1 / 2 / 0 errors / 0 warnings** · build exit 0 · **e2e 21 / 21** · `docker:verify:build` **not run** (no `docker` CLI, `deploy/**` untouched, and it is not one of this row's clauses). What shipped: `packages/game-core/src/score/score.ts` (98 lines) — `ScoreSystem` (`value()`, `add(points, reason)`, `award(points, reason)` delegating to `add` so one award is one mutation and one `score.awarded` carrying `{points, reason, total}`, zero/non-finite ignored, negatives allowed, accumulator unclamped, no loop step, no `dispose`) + `Score` (9 lines, the HotkeyRegistry idiom) + 6 index exports, and in `boot.ts` one construction (`:440`), the executor's `score` port swapped from the shell bridge to the real system (`:1103`), the handle's `score` going from `null` to the system (`:1471`) and the overlay's `score:` slot from `n/a` to the accumulator (`:1405`). The row's three exit-gate clauses: two met by assertion (one publisher — 4 `score.awarded` emit sites in `packages/game-core`, 1 subscriber; the overlay reads the real number, pinned cold at `boot.test.ts:934`, at 150 after a prank at `:909`, at 175 after a second award, and end-to-end in `test/prank-executor-boot.test.ts:568`), and "the score system is not on the fixed loop" proven by a pin this row did not touch (`boot.test.ts:690` still asserts 6; `boot.ts:1281`'s `loopSystems` never sees the score system — finding **F-3**). **DEV-1** `apps/web/src/boot.test.ts` (+31/−1, the file the exit gate names, which pinned `score: n/a` at main's `:904`) and **DEV-2** `test/prank-executor-boot.test.ts` (+13/−8, row 2's file, assertion-only, 10 tests before and after, raising the bar to `score: 150` + `handle.score.value()`) are the only paths outside the row's owned list; `apps/web/src/prank-wiring.ts` is **not** among them, so `createPrankScoreBridge` stays in the tree byte-identical, now with no caller (**N-1**, a deletion ask for `PRNK-002`). Findings: **F-1** `score.summary` gets no publisher — its payload is a per-reason breakdown no shipped code can produce, so shipping it here would have invented the shape Architecture owns (**CR-4-3** family, filed up); **F-2** boot's only score reference was the bridge, so the row had to land in the same commit as its wiring, and the reason string is now the raw prank id a score UI will have to prettify (**N-2**); **F-4** row 2's entry over-states its handle (no `GameHandle.scoreTally` exists on `main` or here) and this row's `score` is the first time the total is readable from outside the panel. [`SCI-001.md`](docs/packets/SCI-001.md) has the spec-first objectives, the D1–D6 decisions with `heat.ts`/`heat-system.ts` as the control, the V-1…V-10 gate table and the verification record; the human's debug-overlay check is the one clause no agent can tick |
| 4 | CRWD-001 | Crowd spawner and route follower: zone `crowd` → walking students, despawn, overlay count | Game core + Render | **PLANNED** — spec at `ws4/01_sequence.md` §3 order 4 |
| 5 | ANIM-001 | Procedural locomotion on the rig's own nodes — walk, idle, lean, head turn | Render | **PLANNED** — spec at `ws4/01_sequence.md` §3 order 5 |
| 6 | AUTH-001 | One authority entity on the loop: `patrol` block in the zone record, `idle`/`patrol` states, overlay | Game core + Content | **PLANNED** — spec at `ws4/01_sequence.md` §3 order 6 |
| 7 | ENVD-001 | Per-`kind` prop silhouettes so the hallway reads as a school | Render | **PLANNED** — spec at `ws4/01_sequence.md` §3 order 7 |
| 8 | AUD-001 | `@rbr2/audio` implements `IAudio`: buses, gain, the first-gesture unlock, a logged silence for missing ids | Audio + Architecture (shell) | **PLANNED** — spec at `ws4/01_sequence.md` §4 order 8 |
| 9 | BARK-001 | `bark.*` / `cue.*` records and the one dispatcher that turns a prank's ids into `playBark` / `playCue` | Content + Audio | **PLANNED** — spec at `ws4/01_sequence.md` §4 order 9 |

**What this retires from the handoff.** `docs/ws3/01_sequence.md` §6 left five things undone; Wave 4
picks up four of them: the prank executor nothing calls (rows 1–2), crowd content nobody animates
(row 4), the audio stub and its promised gate (rows 8–9), and the hall monitor that was content and
not a patrol (row 6). What it does **not** pick up stays Wave 5's: the cafeteria and every other canon
zone plus inter-floor travel, prop *meshes* (`prop.schema.json` has no model field; a `modelRef` is
its own packet), `UI-003`'s minimap / `D-712` cel-shading / a save-envelope version bump /
cross-backend shader parity, and — newly named rather than hidden — crowd physics, catch-and-BUSTED,
and the actual bark bytes, which are waiting on Q1/Q2, not on the dispatcher. The plan itself ships
as the docs-only branch `plan/WS4-make-it-alive` (the Wave 2 and 3 plans used `plan/`, not `task/`,
because a plan carries no packet ID).


## Off-wave packets (off the Wave 3 sequence)

Nothing here appears in `docs/ws3/01_sequence.md` or in 08's wave tables. Each row is a packet opened
because something between waves broke or surfaced, and each carries its own file under
[`docs/packets/`](docs/packets/).

| Packet | Title | Owner | Status |
| --- | --- | --- | --- |
| SMOKE-002 | Browser smoke measures the fixed loop, not the runner's frame rate | Quality / CI | **MERGED** — PR #34, `878d5a4` (2026-12-19), from `task/SMOKE-002-ci-deterministic-smoke`; it landed first, ahead of `ARCH-004` (PR #33) as its row asked, and `WRLD-003`'s finding 7 is the same lesson applied to a window's *start* rather than its length |

`SMOKE-002` exists because `ARCH-004`'s PR CI went red on
`e2e/smoke.spec.ts > Gravity integrates on the fixed step` (`Expected: > 0.5`, `Received: -0.32017`) with
no physics change anywhere in that diff. The assertion was a frame-rate test wearing a physics label: with
`createFixedLoop` granting a frame at most `MAX_STEPS_PER_FRAME = 5` fixed steps and dropping the backlog, a
300 ms wall-clock sleep buys `min(18, 5 × frames)` steps, so the old `> 0.5 m` floor silently demanded ≥ 8
rendered fps from a SwiftShader runner. The spec now opens and closes its windows on `loop.stats.ticks` and
tests gravity against a closed-form velocity oracle; the loop-budget test's own one-second wall-clock window
went the same way last, after three candidate floors went red on this box (42 against `>= 43`, then 20
against `>= 21`, both on a single core running identical code — F-5). The diagnosis, the reproduction under
two starvation harnesses, and the arithmetic are findings F-1…F-6 in the packet file.
`packages/game-core/**` is unchanged — Rapier was integrating gravity correctly the whole time.

## Gate state on `main`

One row per packet, measured on that packet's branch. This is a delivery record, not a live status:
the numbers that matter *today* are the baseline below.

| Packet | lint | typecheck | test | integration | build | content | assets | docker | e2e |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| ARCH-001 | pass | pass | pass | pass | pass | skip | skip | skip | skip |
| ARCH-002 | pass | pass | pass | pass | pass | skip | skip | skip | skip |
| GRND-001b | pass | pass | pass | pass | pass | skip | skip | skip | skip |
| CORE-001b | pass | pass | pass | pass | pass | skip | skip | skip | skip |
| CORE-002 | pass | pass | pass | pass | pass | skip | skip | skip | skip |
| CONTENT-001 | pass | pass | pass | pass | pass | **pass** | skip | skip | skip |
| CONTENT-002 | pass | pass | pass | pass | pass | **pass** | skip | skip | skip |
| CHAR-001 | pass | pass | pass | pass | pass | **pass** | skip | skip | skip |
| PRNK-001 | pass | pass | pass | pass | pass | **pass** | skip | skip | skip |
| SMOKE-001 | pass | pass | pass | pass | pass | **pass** | skip | skip | **pass** |
| DEPLOY-001 | pass | pass | pass | pass | pass | pass | skip | **pass** (builds, never pushes) | pass |
| CHAR-002 | pass | pass | pass | pass | pass | **pass** | skip | skip | skip |
| CHAR-003 | pass | pass | pass | pass | pass | **pass** | skip | skip | skip |
| CHAR-004 | pass | pass | pass | pass | pass | **pass** | skip | skip | skip |
| CHRP-003 | pass | pass | pass | pass | pass | **pass** | **pass** (checked: 1 manifest, 2 entries) | skip | skip |
| RNDR-002 | pass | pass | **pass** (46 files / 1050 tests) | pass | pass (78 modules; `gltf-loader` 47.05 kB, app 831.84 kB) | **pass** | **pass** | skip | **pass** (7/7) |
| ARCH-003 | pass | pass | **pass** (47 files / 1067 tests) | pass (6 / 39) | pass (byte-identical to RNDR-002) | **pass** (12 files / 316 records / 0 errors / 13 warnings) | **pass** | skip | **pass** (7/7) |
| DSGN-001 | pass | pass (16 projects + tests config) | **pass** (50 / 1093; designer 3 / 26) | pass (6 / 39) | pass (`apps/web` byte-identical; designer 156 modules / 181.52 kB) | **pass** | **pass** | skip (no daemon) | **pass** (7/7) |
| DSGN-002 | pass | pass (16 + tests config) | **pass** (52 / 1122; designer 5 / 55) | pass (6 / 39) | pass (`apps/web` byte-identical; designer 180 modules, `three.webgpu` 744.41 kB split out) | **pass** | **pass** | not run (no daemon) | pass (7/7) |
| CHRP-004 | pass | pass (16 + tests config) | **pass** (53 / 1137; `character-budget` 15) | pass (6 / 39, unchanged) | pass (byte-identical to DSGN-002 — the module is not in the bundle) | **pass** | **pass** | not run (no daemon) | pass (7/7) |
| SMOKE-002 | pass (0 warnings) | pass (16 + tests config) | pass (53 / 1137, unchanged) | pass (6 / 39, unchanged) | pass (78 modules; same five chunks and sizes as CHRP-004 — no app code in the diff) | pass (12 files / 316 records / 0 errors / 13 warnings, unchanged) | pass (1 manifest, 2 entries) | not run (no daemon) | **pass** (7/7 ×3; 7/7 pinned to one core; green at 8× and 32× CPU throttle and under 4K raster starvation) |
| WRLD-003 | pass (0 warnings) | pass (16 + tests config — `tsconfig.tests.json` covers `e2e/**/*.ts`, so the smoke spec is typechecked) | **pass** (56 files / 1,233 tests) | **pass** (10 files / 66 tests; the new `test/zone-containment-physics.test.ts`) | pass (`index` 877.65 kB raw / 230.90 kB gzip, `rapier` 4,336.73 kB; 4.64 s) | **pass** (12 files / 446 records / 0 errors / 13 warnings — `props: 52, zones: 2`) | pass (1 manifest / 2 entries / 0 errors — re-run on the final tip, outside the battery) | not run (no daemon; `deploy/**` untouched) | **pass** (7/7 on six consecutive runs after finding 7 anchored two windows to step counts; `retries: 0` held) |
| PLY-004 | pass (0 warnings) | pass (16 + tests config) | **pass** (60 files / 1,337 tests — new `packages/game-core/src/player/movement.test.ts`, 26) | **pass** (12 files / 77 tests — new `test/player-movement.test.ts`, 9) | pass (93 modules; `index` 893.41 kB raw / 236.01 kB gzip, `rapier` 4,336.73 kB, 5.60 s) | **pass** (12 files / 446 records / 0 errors / 13 warnings — unchanged pack) | pass (1 manifest / 2 entries / 0 errors) | **not run** (no `docker` CLI; `deploy/**` and build config untouched) | **pass** (7 / 7 in 10.8 s; no assertion, bound or case changed) |

`PRNK-001`, `UI-001` and `CUT-001` never had rows: they merged without measuring on a branch this
tool could reach, and SMOKE-001 declined to back-fill numbers for merged history. What is known about
them is in their own packet files. The long paragraphs behind every row above — what each number was
measured against, and which acceptance figures had gone stale when the packet was claimed — are in
[`docs/packets/LOG.md`](docs/packets/LOG.md).

## Baseline to beat

A new branch starts here. If a number drops without the row explaining why, that is a regression.
**Measured on `main` at `30c1d3e` (`PLY-003`'s merge) on 2026-12-21 UTC** — run from a clean
`task/WRLD-004-north-entrance-geometry` worktree at that commit, on `node v24.22.1` / `pnpm 12.29.0`, against the
`node_modules` the `PLY-003` battery had already installed (`pnpm install --frozen-lockfile` was not re-run on
this box, which is the one caveat this table carries). This retires the `4d81f56` figures `PLY-004`'s branch
recorded. Every row below is that single battery, run before a line of `WRLD-004` code existed.

| Gate | Command | On trunk |
| --- | --- | --- |
| Lint | `pnpm lint` | clean (exit `0`) |
| Typecheck | `pnpm typecheck` | 16 workspace projects + `tsconfig.tests.json`, clean (exit `0`) |
| Unit | `pnpm test` | **exit 0** — 67 files / 1,468 tests — `PLY-003`'s `apps/web/src/camera-gestures.test.ts` (18) is one of them |
| Integration | `pnpm test:integration` | **exit 0** — 14 files / 87 tests — `PLY-003`'s `test/camera-gesture-camera.test.ts` (4) is one of them; `test/zone-containment-physics.test.ts` still drives containment through the keyboard |
| Content | `pnpm content:validate` | 12 files / 446 records / 0 errors / 13 warnings (a named debt ledger, not tolerance) |
| Assets | `pnpm assets:validate` | 1 manifest / 2 entries / 0 errors |
| Build | `pnpm build` | **exit 0** → `index-*.js` 907.61 kB raw / 240.06 kB gzip, `rapier-*.js` 4,336.73 kB, `three.webgpu-*.js` 744.41 kB, `gltf-loader-*.js` 47.05 kB, `index-*.css` 1.21 kB, `✓ built in 2.94 s` (+14.20 kB raw / +4.05 kB gzip over `4d81f56` — `RNDR-004`'s camera rig and `PLY-003`'s gesture module, neither of which was in that figure) |
| Container | `pnpm docker:build` | **not run — unmeasured, not passing.** This box has no `docker` CLI at all (`command -v docker` returns nothing), so the row has been carried unmeasured since `fcce371` — across all nine Wave 3 merges now; the first machine with a daemon should close it |
| Browser smoke | `pnpm exec playwright test` | **exit 0 — 7 / 7 in 12.1 s** against `vite preview` of `apps/web/dist`, `retries: 0` held, no case, assertion or config touched. Tooling note for the next branch: this box is a pnpm-only install with **no `npm` and no `npx`** — the aggregates are `pnpm …`/`pnpm exec …`, and `playwright.config.ts:86` spawns `pnpm --filter @rbr2/web exec vite preview`, which resolves once `~/.local/share/pnpm/bin` is on `PATH` (it was missing from the shell, not from the machine, so `PLY-003`'s `/tmp` `pnpm`→`npx` shim is no longer needed) |

Gates still allowed to skip, and only with a printed reason: `perf` and `assets`
(`tools/ci/skip-gate.mjs`). `e2e` and `docker:build` were deleted from that ledger by SMOKE-001 and
DEPLOY-001 because both now run. See [`tools/ci/README.md`](tools/ci/README.md).

## Debt carried forward

Nothing here blocks a merge. All of it is Wave 3 planning input. The first group is the one that
matters: it is the difference between "the tests pass" and "there is a game".

### 1. Built but never wired into the running game

Each of these is a delivered, tested module with **zero consumers in `apps/web`**. Per-feature
evidence and the 09 row each one belongs to are in
[`docs/STATE_OF_THE_GAME.md`](docs/STATE_OF_THE_GAME.md).

| Module | What exists | What is missing |
| --- | --- | --- |
| Input (WS12) | `@rbr2/input`: `DEFAULT_BINDINGS`, `KeyboardMouseInput`, per-tick `beginTick` edges — 14 sources, 9 listeners. **Row reconciled by the `PLY-004` branch: this row's premise is gone.** | ~~keyboard → action mapping, and an owner~~ **CLOSED** by `INP-001` (PR #38, `30ed8ff`) — boot owns construct/attach/tick/detach and the `input` fixed-loop system sits outside the cutscene gate. What a keypress still lacks on `main` is the consumer: `PLY-004`'s movement system, on branch `task/PLY-004-player-movement-system`, is the first code that turns an action into a `MovementIntent`. Boot no longer records `input-initialised: not implemented`, and the `?debug=1` overlay's `move` vector now comes from `input.value("move")` off the real adapter (`boot.ts:785`); `PLY-004` added no overlay line of its own, so movement state itself is read from `GameHandle.playerMovement`. |
| World collision (WS3) | `IPhysics.createBody` / `raycast` / `queryShape`, fully implemented in Rapier | Nobody calls them. Boot creates exactly one body and the hallway blockout is render-only geometry, so the player free-falls through the floor — asserted and annotated at `e2e/smoke.spec.ts:147-215`. |
| Content pack (WS7) | 12 JSON files, 316 records, a validator gate, `@rbr2/content` | `apps/web` imports `@rbr2/content` for exactly one constant (`SHIPPED_CUTSCENES`). No zone, prop, flag or character record reaches the browser. |
| Pranks (WS6) | Five-stage executor + 2 prank records, 56 tests | ~~`apps/web` never constructs `createPrankExecutor`, so no prank ever fires.~~ **Wiring debt closed by `PRNK-002`** (branch `task/PRNK-002-executor-and-prompt-in-boot`): `boot()` registers the executor with its four sinks and `@rbr2/content` exports `SHIPPED_PRANKS`. What still stops a prank firing in the browser is content, not composition — finding **F-1**: `prop.fire_alarm.basic.requiredVerb` (`"E"`) and `prank.fire_alarm.triggerVerb` (`"pull"`) disagree, so the shipped pair answers `wrong_verb`. |
| Authorities / NPCs (WS5) | CORE-002 state machine + movement + tuning, integration-tested | Never registered on the fixed loop; no NPC entity is ever created. |
| Score (WS6) | `score.awarded` / `score.summary` event names, `points.base` on prank records | **A score system exists since `SCI-001`**: `packages/game-core/src/score/score.ts` owns the one accumulator and, in the product tree, the only `score.awarded` publisher — `boot.ts:440` constructs it, hands it to the executor at `:1103` and to `GameHandle` at `:1471`, and the `?debug=1` overlay prints the running total (`boot.ts:1405`, asserted at `boot.test.ts:905/909/914/934` and `test/prank-executor-boot.test.ts:568`). ~~No score system exists. HUD score is permanently 0; the overlay prints `score: n/a`.~~ Still open: nothing publishes `score.summary`, and its payload is a per-reason breakdown no shipped code can produce (`SCI-001` **F-1** — an `EventPayloadMap` ask for Architecture, not a row-3 edit); no streak or multiplier rules exist; an award's `reason` is the raw prank id a score UI will have to prettify (**N-2**); and the superseded `createPrankScoreBridge` (`apps/web/src/prank-wiring.ts`) is still in the tree with no caller (**N-1** — deletion ask for `PRNK-002`, whose owned path it is). |
| Audio (WS9) | `packages/audio/src/index.ts` — 18 lines | The whole workstream; zero consumers. |
| Character models (WS8/WS2) | `CharacterAssetLibrary`, `httpCharacterAssetSource`, `bindCharacter`, 2 committed `.glb`s + binders | No runtime consumer, and `assets/**` is in no Vite `publicDir`, so the browser cannot fetch a `.glb`. Roger renders as the physics capsule. |
| Interaction (WS6) | `interaction.prompted` event, HUD prompt slot, `interact` binding — plus `INT-001`'s authority (`packages/game-core/src/interaction/`, merged at `cb99178`) and `PRNK-002`'s boot wiring | **Wiring debt closed by `PRNK-002`**: `boot()` constructs `InteractionPromptSystem` behind the simulation gate after physics, it remains the only publisher of `interaction.prompted`, one `interact` edge becomes exactly one `PrankExecutor.start`, and the overlay carries an `interact` field. What is left is content and eyes, not composition: **F-1** (the shipped prop/prank verb pair refuses, so no prompt converts in the browser), **F-2** (two of the three prank ids the shipped props hook have no record; `pull_my_finger`'s record has no hook), **F-3** (`zone.enter(...)` / `audio.*` / `pa.*` hooks can never prompt under D-745's registry gate), and the fact that nobody has yet watched the chip in a browser — `PRNK-002`'s manual clause is unrun. |
| BUSTED sequence (WS6) | `busted.started` / `busted.finished` event names | No implementation. |
| Zone streaming (WS1/WS7) | `setActiveZones`, zone roots, blend weights | One zone, hardcoded to `zone.hallway.main`; nothing feeds an active-zone list. |

### 2. Tooling and CI

- **XWR-2 (Tooling):** `assets/characters/` exists and `assets:validate` really validates, yet
  `tools/ci/skip-gate.mjs` still carries an `assets` skip record naming a directory that now exists,
  and the CI step title still promises a skip.
- **XWR-5 (Architecture):** no root `char:build` / `char:check`. Until they exist, charpipe is only
  reachable through `pnpm --filter @rbr2/charpipe start -- …`.
- **Phantom gate:** `tools/dev-fixtures/src/index.ts:5` promises that
  `tools/ci/forbid-dev-fixtures.mjs` fails the build if `dist/` references dev fixtures. **That file
  does not exist.** Write it or fix the comment (Testing/Tooling-owned).
- **The designer has never been painted in a browser.** DSGN-001 handed that test to DSGN-002, which
  did not land it either; `playwright.config.ts` drives `apps/web` only. No screenshot of the live
  glTF preview exists anywhere.
- Root `pnpm build` filters `@rbr2/web` only, so the designer bundle has no CI coverage.
  `pnpm build:designer` exists now for humans; it is still not a gate.

### 3. Renderer and character vocabulary

- Two character-budget tables on two keys: `CHARACTER_INSTANCE_CEILING` (per backend, RNDR-002) and
  `CHARACTER_TIER_BUDGET` (per quality tier, CHRP-004). One has to be retired or re-keyed, or a
  consumer will have to reconcile them at runtime.
- Slot / attachment / morph vocabularies live in three places — `packages/shared`, the `char` JSON
  schema, and `gltf-character.ts`'s binder — with nothing in CI comparing them (ARCH-003 F-3).
- `drawDistanceMetres` and `updateHz` in `CHARACTER_TIER_BUDGET` have no canon value at any tier
  (CHRP-004 F-4, folded into CCR-2).
- The mobile row of `CHARACTER_TIER_BUDGET` is a proposal (`proposal: true`), and the mobile deck asks
  for both a 25 m named-character immunity and an 18 m mobile draw distance (CHRP-004 F-3).
  Unresolved, and it must be resolved before M2 in [`docs/ws2/mobile.md`](docs/ws2/mobile.md).
- `isMobile` has no producer, and `packages/input` has no owner (XWR-4).

### 4. Change requests the human owns

`docs/context/**` is read-only for agents, so these live in PR bodies until a human applies them:
CCR-1 (prefab block + charpipe, in 07), CCR-2 (character rig vocabulary + a mobile perf column, in
06), CCR-3 (prefab tier column, in 02), CCR-4 (give `apps/character-designer/**`, `tools/charpipe/**`
and `assets/characters/**` a home in 08's ownership row), CCR-5 (a dev-only tool may pay the
`three.webgpu` bundle cost). Details: [`docs/ws2/07_mobile_risks_crs.md`](docs/ws2/07_mobile_risks_crs.md).

Naming hazard: `CCR-n` and `XWR-n` ids are per-wave, so `XWR-1` means "`visualState`" in the Wave 2
plan and "no score system" in PRNK-001's notes. Always cite one with its packet or wave attached.

### 5. Deploy

The image builds and serves to a real Chrome with zero CSP violations, and nothing was ever pushed
or applied. Three values only the operator can supply are still open at the top of
[`deploy/README.md`](deploy/README.md): the registry the cluster can pull, the ingress class, the TLS
issuer. D-909 says v0.1 is not *shipped* until it is live at redbulls-rampage.dcaulton.dev. It is not.

### 6. Housekeeping

Local `task/*` branches from merged PRs are still on disk (and a few on origin). They are kept for
archaeology; `git branch -D` them whenever the noise is unwelcome. `artifacts/` is gitignored and
holds gate skip records, JUnit XML and Playwright reports — read current skips from
`tools/ci/skip-gate.mjs`, never from `artifacts/gate-skips.json`.

## Where the history lives

[`docs/packets/LOG.md`](docs/packets/LOG.md) holds what this file used to: the per-packet gate
narratives, the workflow decisions taken mid-wave, and the record of which gates were allowed to skip
and when that stopped. It moved out on 2026-12-18 because the tracker had grown past 500 lines of
prose and stopped reading as a status board. **Nothing was deleted in the move.**
