# TASK PACKET: CRWD-005 — Crowd visual presence

## Packet ID
CRWD-005

## Workstream
Stream B (presence and presentation)

## Objective
A non-zero crowd is visible as more than a count.

## Owned files / paths
- `apps/web/src/renderer-setup.ts` (crowd draw branch only)
- `packages/render-three/src/` (crowd visual helper only, if needed)
- `docs/packets/CRWD-005.md`
- `PACKETS.md` (this row)

## No-touch files / paths
- `packages/game-core/src/crowd/**` (read snapshot only)
- `packages/game-core/src/authorities/**`
- `packages/game-core/src/pranks/**`
- Stream A files (`authority-feedback.ts`, `prank-authority-link.ts`, `cutscene-*.ts`, `debug-slice.ts`)
- `packages/shared/**`

## Context docs to read
- `docs/ws8/01_sequence.md` (CRWD-005 section)
- `docs/ws8/00_decisions.md` (D-904)
- `docs/packets/CRWD-004.md`

## Canon references
- D-904, D-902

## Contracts consumed
- `crowd.snapshot()`

## Contracts produced or changed
- None in shared.

## Content IDs touched
- None.

## Exit gate
live > 0 produces a visual difference from live === 0.

## Falsifier
Panel count and world appearance disagree.

---

## Verification record (2027-01-01; node and pnpm from `~/.local/share/pnpm/bin` — every command below is the repo's own
script or the binary inside it with the repo's own config, and each row claims exactly what it measured)

Branch `task/CRWD-005-crowd-visual-presence`, cut from **`origin/main` at `c874d84`** — LOOP-001's merge, PR **#93**,
and `origin/main`'s tip at cut time. `git merge-base origin/main HEAD` = **`c874d84f8bb30dca1850376b9a0c3faf39fe43bd`**
= `origin/main`, so the PR base is plain **`main`** and nothing here stacks on an unmerged branch. The cue ships in
**`e020062`**; **`b18d1c7`** is the branch's second commit and is **comment-only** — `git diff -U0` over both files moves
no line that is not a `*` or `//` line — re-pointing this row's rationale comments at the checks that actually hold, the
same correction `AUTH-005`'s `77d342c` (`docs/packets/AUTH-005.md:60`) had to make on its own branch. These records and the
tracker row follow in the docs commit. `git diff --numstat origin/main...HEAD` moves exactly three code paths plus the two
docs paths the records add: `apps/web/src/renderer-setup.ts` (**+110/−6**), `apps/web/src/renderer-setup.test.ts`
(**+146/−3**), `test/crowd-boot-render.test.ts` (**+129/−8**). `test/**` is not on this packet's owned list —
**DEV-1** below. Nothing under `packages/game-core/src/crowd/**`, `packages/game-core/src/authorities/**`,
`packages/game-core/src/pranks/**`, `packages/shared/**` or `packages/render-three/src/**` moved, and none of the Stream
A files the no-touch list names moved; the content and asset gates below are the independent check on that.

The packet's "Contracts produced or changed: **none in shared**" clause holds strictly. The five exports this row adds —
`CROWD_PRESENCE_BOB_LIFT_METRES`, `CROWD_PRESENCE_BOB_STRIDE_METRES`, `CROWD_PRESENCE_BOB_STAGGER_RADIANS`,
`crowdPresencePhaseRadians`, `crowdPresenceBobMetres` — are all in `apps/web/src/renderer-setup.ts`, and the contract
the cue rides is the `RenderEntity.transform` that already exists. `packages/shared/src/renderer.ts` is untouched: the
scale channel this cue does **not** use is filed there as request **R-1** in the PR, not implemented here.

| Gate | Command as run | Result |
| --- | --- | --- |
| Focused unit | `pnpm exec vitest run --config vitest.config.ts apps/web/src/renderer-setup.test.ts apps/web/src/boot.test.ts` | **2 files / 223 passed**, exit **0** — `renderer-setup.test.ts` **107** (the file's 101 on `origin/main` plus this row's **6**) · `boot.test.ts` **116** green with **zero assertions edited** |
| Full unit project | `pnpm exec vitest run --config vitest.config.ts` (the repo's `test` script, called on its binary because this terminal swallows a script's exit status) | **100 files / 2,430 passed**, exit **0** — LOOP-001's 100 / 2,424 plus this row's **+6**, in no new file and with no other case moved |
| Focused integration | `pnpm exec vitest run --config vitest.integration.config.ts test/crowd-boot-render.test.ts` | **1 file / 10 passed** — CRWD-001's 4 + CRWD-003's 2 + CRWD-004's 2 + this row's **2** |
| Full integration | `pnpm exec vitest run --config vitest.integration.config.ts` (the repo's `test:integration` script) | **27 files / 182 passed** — LOOP-001's 27 / 180 plus this row's 2 |
| **Mutation check** | `position.y` in `crowdCharacterEntities` temporarily reverted to the bare `lanePosition.y`, both suites re-run, then restored and re-verified | unit **3 failed / 104 passed** — `places a student at its lane position rather than on the authored polyline` (CRWD-002's, adapted by this row), `sends the renderer more than a count for a live crowd…`, `presents only: the members, the bodies and the labels come back untouched` — and integration **2 failed / 8 passed**, both `the crowd is drawn, not just counted` cases. Nothing unrelated moved: the cue's rule is pinned, and the pin is on the rule |
| Lint | `pnpm lint` → `eslint .` | exit **0**, no output |
| Typecheck, all projects + root test project | `pnpm typecheck` → `pnpm -r typecheck && pnpm typecheck:root` | exit **0** — 16 projects plus `tsconfig.tests.json`, the project that compiles `test/crowd-boot-render.test.ts` and would have caught a wrong import path into `apps/web`. The first run against this tree reported `129` with `apps/web` / `apps/character-designer` `Failed` on **zero TS diagnostics** — terminal turnover (SIGHUP) caught the batch mid-flight, the same failure `VIS-001`'s row records — and the number above is a clean re-run of the same command on the final tree, detached from this terminal with `setsid` so no hangup can reach it: every project printing `Done`, `pnpm -r typecheck` exit **0** and `pnpm typecheck:root` exit **0**, **0** `error TS` lines in its log |
| Content validation | `pnpm content:validate` | exit **0** — 16 files / **528 records** / 0 errors / **3 warnings**, the inherited trio (`vfx.steam_burst`, `vfx.stink_cloud`, `item.bottle_rocket`); no content record moved |
| Asset manifest | `pnpm assets:validate` | exit **0** — 1 manifest / 5 entries / 0 errors / 0 warnings |
| Web build | `pnpm build` → `pnpm assets:sync && pnpm --filter @rbr2/web build` | exit **0**, `✓ built in 3.22s`, after `asset sync: 11 file(s), 172099 byte(s)` into `apps/web/public/assets/characters` |
| Playwright browser suite | `pnpm test:e2e` → `playwright test` | **26 passed (2.0 m)**, exit **0** — every case boots the page whose crowd draw this row changed, and nothing regressed; **no spec asserts the crowd's pixels**: **F-3** |
| `pnpm docker:build` | — | **not run** — no `docker` daemon here, `deploy/**` untouched |


## What shipped

**One cue, on one axis** — `apps/web/src/renderer-setup.ts` (+110/−6 across the branch's two code commits: +103/−6 for
the cue in `e020062`, +7/−0 of rationale comments in `b18d1c7`), placed between `crowdStanceFor` and
`crowdCharacterEntities` so a reader meets the rule before the loop that applies it:

- `CROWD_PRESENCE_BOB_LIFT_METRES = 0.045` — the bound, in metres, and the reason in its own doc line: a lift past a
  knee is a different animation, and a lift under a centimetre is invisible at chase distance. Every case that needs
  the bound imports this constant instead of repeating it.
- `CROWD_PRESENCE_BOB_STRIDE_METRES = 0.9` — the stride the phase runs over: a step length, owned by the draw.
  Deliberately **not** `CROWD_WALK_SPEED_MPS` times one fixed step (`1.2 m/s` against `boot.ts:2814`'s step is two
  centimetres a tick), because that product is a tick counter in metres' clothing and a presentation cycle must not
  change when the tick rate does.
- `CROWD_PRESENCE_BOB_STAGGER_RADIANS = π(3 − √5)` — the golden angle. A rational fraction of a turn repeats: a third
  of a turn per student is a marching file, the opposite of the claim this row exists to make.
- `crowdPresencePhaseRadians(member)` — metres travelled over the stride, times 2π, plus the per-`index` stagger.
  "Metres travelled" is `position · (sin yaw, cos yaw)`: the member's own facing is the route direction while it is
  walking (CRWD-002's `lanePosition` derivation walks the polyline then offsets *across* it), and the projection
  rather than a raw axis is what stops a return leg freezing a student at whatever height the outward leg left it at.
- `crowdPresenceBobMetres(member)` — `LIFT × (1 − cos phase) / 2`, always inside `[0, LIFT]`. A raised cosine, not a
  sine, because a route waypoint is a ground point and the asset's feet are built to stand on one: this cue lifts off
  the floor and returns to it rather than burying half the crowd under it.
- `crowdCharacterEntities` now draws `y` as `lanePosition.y + crowdPresenceBobMetres(member)`. `x`, `z` and the yaw
  quaternion are untouched, and the dealt-mesh, authored-`assetId`-mesh and labelled-capsule branches all read the
  same transform, so the fallback crowd carries the cue too.

**Why the transform, and not the three other channels.** The owned-path list offers
`packages/render-three/src/` ("crowd visual helper only, if needed"), so the alternatives were checked at the renderer
before being rejected, and the checks are recorded in the code's own section comment. Colour has no route to a glTF
body: `packages/render-three/src/entity-visuals.ts:348-354` documents that `RenderEntity.color` is *ignored* for glb
entities and that slot tint waits for `RenderEntity.visualState`'s `slots`, and `gltf-character.ts:21-24` says the
same from the importer's side — a per-instance tint means cloning materials, which breaks the one-material-set rule
that makes a crowd affordable. `debugLabel` is a dev-build affordance (`render-three.ts:1077`), not a colour. Scale
does not exist on a descriptor at all: `packages/shared/src/renderer.ts:191-221` gives `RenderEntity` a primitive, a
transform, a `color`, a `visible`, a label, a `visualState` and a `stance` — no scale — which is the same reason
`CrowdMember.heightScale` is still unread here. Visibility and removal are the wrong verbs, because not drawing a
live crowd *is* this packet's falsifier and removal belongs to retirement (`crowd-system.ts`'s `removed`, read at
`boot.ts:2901-2906`). `transform` is the one field the character path writes unconditionally: `applyTransform`
(`entity-visuals.ts:399-403`) copies every descriptor's position and quaternion onto its node and, in its own words,
"never reads it back". The bob is also the first option the sequence offers
(`docs/ws8/01_sequence.md:140`, "a subtle bob, a coloured marker, or a …"); the second is blocked above, and a real
walk cycle is `CHAR-005`'s row, still unplanned in `PACKETS.md`.

**Why a pure function, and not ANIM-001's phase.** ANIM-001's gait maths does exist — but at
`packages/render-three/src/animation/gait.ts`, not in `game-core`, and its rule is "the gait phase advances by
`2π · distance / stride`" (`:11-12`) held in a state the *caller* owns and re-supplies, whose walk phase is "the only
accumulator — wrapped into `[0, 2π)` every frame" (`:13-14`). It consumes a pose stream and drives a `biped_v1` rig
through `CharacterJointRig`; both are exported at `packages/render-three/src/index.ts:345,353` and neither has a
caller in the shipped boot loop — `boot.ts` builds no pose stream. Reusing it would mean inventing per-member render
state in `apps/web`, in a loop that may draw the crowd any number of times per tick, so the crowd would walk by being
looked at. Rebuilding the phase from the two fields a `CrowdMember` already publishes costs one dot product, keeps
D-904's rule that a presentation packet changes only what is drawn (`docs/ws8/00_decisions.md:25`), and makes the
answer depend on nothing but the member.

**What did not ship: a separate presence entity.** The sketch allowed "a presence cue on crowd entities *or* a
distinct crowd presence visual". A second entity per student was rejected because it needs its own lifecycle —
`boot.ts`'s crowd loop retires by id (`crowd.<id>`, built from `snapshot().members`), so a parallel set of ids has to
be added, updated and retired a second time, forever, and any drift between the two sets is a ghost student. It also
buys nothing: the two things a presence entity could carry that a student body cannot — a body that is not a student,
and colour — are exactly the two channels the checks above found unavailable on a glTF rig. The packet's exit gate is
a difference between `live > 0` and `live === 0`, and that difference now lives on the entities the crowd already
owns, which means the retirement path CRWD-003 added cannot leave it behind.

**What did not ship: calling ANIM-001.** Importing the existing gait maths was the obvious move, and it was available
— `@rbr2/render-three`'s root export is one of the grants `eslint.config.js:90-99` gives `apps/web`, and `stepGait`
rides that root. The refusal is a design one, argued above: that phase is caller-owned accumulator state driving a
`biped_v1` rig off a pose stream, and `apps/web` has none of those things for the crowd. The same reasoning keeps the
cue off `CrowdMember.waypointIndex` (`packages/game-core/src/crowd/crowd-system.ts:90-91`), which is a *leg* counter
— every student on the same leg of the same route would bob in lockstep, the marching-file mistake again — and off
the idea of a per-student odometer, since the member's published fields (`:75-135`) carry no distance travelled and
adding one would be a `packages/game-core/src/crowd/**` change this packet's no-touch list, and D-904, both forbid.
The two rejections worth re-litigating are recorded in the code comment, where a reader will meet them.
## Cases added, and what each exists to catch

`apps/web/src/renderer-setup.test.ts` **+6** in one new describe (`the crowd's presence cue (CRWD-005)`), plus one
adapted assertion:

| Case | Exists to catch |
| --- | --- |
| `sends the renderer more than a count for a live crowd, and nothing at all for none` | the exit gate and the falsifier in one case: descriptors drawn off their `lanePosition` heights for a six-member live crowd, and `[]` for none — a crowd-less zone cannot disagree with a panel that counts nobody |
| `rides the vertical alone, so the student is still drawn where the sim says it is` | the cue creeping onto an axis that carries position truth: `x` and `z` stay exact `lanePosition` pass-throughs, `rotation.y` stays the system's yaw quaternion, and every `y` sits inside `[lane, lane + LIFT]` |
| `is a bob, not a jump, and never sinks a student through the floor it stands on` | the shape going wrong in either direction: the constant inside `(0, 0.2)` m, the sampled cycle starting on the floor, peaking at exactly `LIFT`, never negative, closing on itself after one stride |
| `is a pure function of the member, so a draw loop cannot walk the crowd by redrawing it` | state creeping in: standing at the route head answers `0`, asking twice answers twice the same, and travel is read along the member's facing — a student facing −z that has reached z = −0.45 is at its peak |
| `staggers the crowd instead of marching it, on the opening batch the player actually sees` | the rational-stagger mistake and the first-tick freeze: six members at the same route point must produce six distinct lifts spanning more than half the range |
| `presents only: the members, the bodies and the labels come back untouched` | the cue leaking into the sim or into a second channel: the input array is byte-identical after the call, no `visualState` appears, `debugLabel` and `meshId` are unchanged, and the capsule fallback carries the identical `y` values |

Adapted: CRWD-002's `places a student at its lane position rather than on the authored polyline` asserted `y` equal to
`lanePosition.y`. It now asserts `y` **equal to `lanePosition.y + crowdPresenceBobMetres(member)`**, with the `z`
lanes, the deal and the polyline-difference assertion untouched — the weaker reading (a bound) would let a cue that
never fires pass for a cue. **DEV-2**.

`test/crowd-boot-render.test.ts` **+2** in one new describe (`the crowd is drawn, not just counted (CRWD-005)`):

| Case | Exists to catch |
| --- | --- |
| `puts the presence cue on every student a live crowd drew, and on nothing in a crowd-less zone` | the rule living only in the unit lane: over a real boot of the shipped pack, every live member's last drawn descriptor equals lane height plus `crowdPresenceBobMetres(member)`, is bounded by the constant, keeps `x`/`z` exact, and the batch is not one flat height — then a crowd-less boot draws zero crowd descriptors and its chip still wears CRWD-004's grey |
| `moves a student's drawn height from frame to frame while it walks` | a cue that is really a static hat: one student on the fabricated stage, drawn across 40 frames, answers more than two distinct heights spanning at least 0.8 of one lift |

**DEV-3** is the one shipped assertion this row weakened, and it is worth reading twice: CRWD-001's
`the first drawn student is the sim's member, at its lane position, wearing its dealt body` used to compare
`transform.position` to `lanePosition` wholesale. It now pins `x` and `z` exactly and `y` as
`lanePosition.y ≤ y ≤ lanePosition.y + CROWD_PRESENCE_BOB_LIFT_METRES`, with the exact rule moved to the new
integration case above. The mutation-check row in the gate table is the evidence that the pair, taken together, is
still as tight as the assertion it replaces.

## Deviations from the packet, and why

1. **`test/crowd-boot-render.test.ts` is outside the packet's owned list.** The packet's exit gate is a *panel and
   world agree* claim, and CRWD-004 established that in this repo that seam lives in that integration lane — a file
   `test/**` CRWD-001 created and CRWD-003/CRWD-004 both extended under the same reading of "the world side". The
   unit lane can only prove the rule exists; only that lane proves the **shipped boot loop** applies it, which is the
   difference the falsifier is about. Nothing under `packages/**` moved, so the packet's no-touch clause is intact.
2. **One shipped assertion amended, not deleted** — CRWD-002's `y` equality, restated as
   `lanePosition.y + crowdPresenceBobMetres(member)` (DEV-2 above). Any packet that changes where a student is drawn
   must touch an assertion that says where a student is drawn; the alternative was a green suite over a rule that
   contradicts its own test.
3. **One shipped assertion widened** — CRWD-001's wholesale `transform.position` equality is now exact on `x`/`z` and
   bounded on `y` (DEV-3 above). The exact rule it used to carry is asserted, in full, by the new integration case,
   for every member rather than the first; the mutation-check row is the evidence the pair bites.

## Findings

- **F-1 — the repo now holds two walk-phase formulae, and D-904's boundary is why.**
  `crowdPresencePhaseRadians` and `packages/render-three/src/animation/gait.ts:11-12` both turn "metres over a
  stride" into a phase, and nothing ties them together, so they will drift. They were not joined here because
  ANIM-001's is caller-owned accumulator state for a rig path the crowd does not have — see *What did not ship* above.
  A question for Architecture, not a change this row can make: does presentation maths that a rig path and a crowd
  path both want get a shared presentation module, or does each surface keep its own copy? `docs/context/**` and
  `packages/shared/**` are both outside this row's owned paths, so the question is filed and not answered.
- **F-2 — colour and scale are both dead ends on the shipped character path.** A glb body ignores `RenderEntity.color`
  outright (`entity-visuals.ts:348-354`, with slot tint waiting on `visualState.slots`), and `RenderEntity` carries no
  scale field at all (`packages/shared/src/renderer.ts:191-221`) — which is also why `CrowdMember.heightScale` is
  still unread. A later crowd packet that wants either needs the field `gltf-character.ts:21-24` names as its
  prerequisite, and `packages/shared` is Architecture-owned — an ask, not an edit. This row used neither.
- **F-3 — no e2e case asserts the crowd in pixels.** `e2e/visual-smoke.spec.ts` proves the canvas paints characters,
  and 26 green cases prove the changed draw path boots; none counts crowd pixels per zone. That is the honest gap
  between this row's evidence and "visible to a player", and it belongs to whoever owns the visual e2e lane: a
  per-zone pixel budget is a new kind of assertion, and a moving cue makes a naive pixel count flaky.
- **F-4 — the integration cases deliberately share the implementation's formula, so they also bound it in absolute
  numbers.** Stating the rule (`lane + crowdPresenceBobMetres(member)`) is what lets a case be exact for every member
  instead of eyeballed; the anti-tautology work is done by the sibling assertions that share no code with the
  implementation — `x`/`z` equal to the sim's numbers, every `y` inside `[lane, lane + 0.045]`, the batch spanning
  more than `0.004` m of height, zero descriptors for a crowd-less zone. The mutation row is the check that the
  combination detects the cue's absence.
- **F-5 — the cue is root motion on a body nothing animates yet.** It moves the position of a cloned template body,
  and there is no clip for it to compose with: `packages/render-three/src` contains no `AnimationMixer` and no clip
  call, and ANIM-001/002's `stepGait` / `CharacterJointRig` (`index.ts:345,353`) have no caller in `boot.ts`. Every
  bound in these tests is therefore on this row's term alone. The composition — this bob riding an authored walk —
  becomes a live question the day `CHAR-005` gives the crowd clips, and that row owns answering it.
- **F-6 — nothing here can outlive a crowd member.** The draw array is rebuilt from `snapshot().members` every frame
  and `boot.ts` retires by id, so a bob has no lifecycle of its own; CRWD-003's retirement test stays green with no
  change, which is the payoff for not shipping a second entity (see *What did not ship* above).

**Definition of done.** Nothing in the list above is ticked here: that list is the author's, and each clause now has a
row in this record. It is visibly different from a crowd-less zone (`live > 0` draws a crowd off its lane heights and
spread across at least 0.004 m; `live === 0` draws zero descriptors and CRWD-004's grey chip, in both the unit lane
and the shipped boot loop). Nothing in the cue can outlive a crowd member, because the draw array is rebuilt from
`snapshot().members` each frame and retirement is by id (F-6). The sim's numbers are the ones a student is drawn at —
`x`, `z` and the yaw quaternion are exact pass-throughs in both lanes, and nothing under
`packages/game-core/src/crowd/**` moved. Panel and world still agree for one crowd state at a time: CRWD-004's chip
pair is untouched and green, and the cue is keyed to the same `snapshot().live` the chip counts. `pnpm docker:build`
is the one gate not run, for want of a daemon. **PR opened against `main`, review approved, merged by the packet
author** are not agent work.

**Handover.** The presence rule is `crowdPresenceBobMetres` and it is read in exactly one place,
`crowdCharacterEntities`'s `transform.position.y`; a later packet that wants the crowd to run, scatter, or take the
paper-cut look starts at the section comment in `apps/web/src/renderer-setup.ts` that says which channels are open
(transform) and which are blocked (colour, scale) and why. The numbers worth keeping are the two in the constants —
a lift under a knee, a stride near a metre — because the tests read the bound from the constant and the eye reads it
from the world. Two follow-ups are worth a packet each, neither owned here: a crowd-pixel budget in
`e2e/visual-smoke.spec.ts` (F-3), and Architecture's call on where presentation maths is allowed to live (F-1).
Wave 8's other Stream B rows — `RNDR-009`, `CHAR-005`, `AMB-001` — are what reaches this body next, and only `CHAR-005`
moves the crowd's own motion, which is where F-5's composition note lands. Worth naming for the next planning pass:
`PACKETS.md` carries **no crowd-reaction row at all**. CRWD-004 shipped `crowdReactionPanelModel` as a panel half with
no packet owning a world half, and any row that writes one is writing into the cue this row just put on the crowd.

