# Workflow 5 — sequence, gates and handoff

**This file is authoritative for build order.** When `README.md` §3 and this file disagree, this file
wins (D-756: a felt line comes first, and nothing earlier waits on something later).

Ten packets, four sub-waves and one cleanup. Every packet is its own `task/<PACKET-ID>-<slug>` branch
off the newest `main`, one PR per packet, packet paperwork in `../packets/<PACKET-ID>.md` (08:199,
`.github/pull_request_template.md`), and nothing else in the diff. The plan you are reading ships as
its own docs-only PR (`plan/WS5-feel-alive` — the Wave 2, 3 and 4 plans used `plan/`; this carries no
packet ID, so it is not a `task/` branch).

---

## 1. The one principle, plus the two stop conditions

**Visible wins, and feeling is visible.** A sub-wave is done when a player who has never read this
directory can *feel* the thing it bought in one `pnpm dev` sitting. That is why the designer is order 1
(a blank tool blocks every later authoring loop), why run/crouch precede collisions (you cannot feel a
bump at walking speed) and why the cone precedes the conditional heat hook (a condition with no cone
can never be false).

Two **stop conditions** are not risks and not TODO comments. A packet that meets one stops and says so
in the same message:

1. **`PLY-006` cannot start until CR-5-1 lands.** `packages/shared/src/input.ts:5` has no `run` and no
   `crouch`, and `@rbr2/shared` is Architecture-owned (08:84, 08:417). If the request is refused, the
   order-2 entry shrinks to a designer-only preview and ALIVE-7 is renegotiated *before* the branch
   exists, not after.
2. **`PRNK-003`'s conditional heat cannot start until `AUTH-003`'s cone lands.** `state-machine.ts:271-274`
   tests a radius only. If `CORE-002`'s owners refuse the `inSightCone` addition (CR-5-3), heat stays
   unconditional (WS4's default), the lamp and the loop still land, and ALIVE-12 is adjusted in the
   packet, not quietly.

Three corollaries, unchanged from WS4:

1. **One packet, one visible change.** `PLY-006` shows run and crouch; `CRWD-002` shows lanes and
   bodies. A diff that shows both cannot be reviewed against one witness.
2. **The mock adapters carry the unit tests; the browser carries the smoke.** Unit tests are
   colocated (`vitest.config.ts` includes `packages/*/src/**/*.test.ts` and `apps/*/src/**/*.test.ts`,
   excludes `test/**`); `test/` is the integration project's only home.
3. **A gate that did not run is `not run` plus a reason.** This machine has no `node`/`pnpm` and no
   `gh`/`GITHUB_TOKEN`; every packet written here inherits that report (WS4 D-755).

---

## 2. Sub-wave 5A — the tool and the legs (orders 1–3)

### order 1 — `DSGN-003`: the designer paints, and the turntable becomes a control

- **Objective:** `apps/character-designer` opens to a painted canvas and a status panel that says why
  if it does not; its 360° turntable gains a degree readout, a reset and ±15° steps; the preview can be
  held in walk, run or crouch so an authored pose can be checked before the game has it. The blank page
  is diagnosed first and fixed only once the panel names the cause.
- **Owned paths:** `apps/character-designer/src/preview.ts` (readout, reset, step, pose hold),
  `apps/character-designer/src/main.ts` (the status panel and the evidence line), a new
  `apps/character-designer/src/diagnostics.ts` and its colocated test,
  `apps/character-designer/src/preview.test.ts` only if `previewCamera`'s yaw contract is asserted there
  (pure math, no WebGL), `apps/character-designer/package.json` only if the dev port needs pinning,
  `playwright.config.ts` (a second `webServer` on the designer's own preview port and a spec-level
  `baseURL`, because the root config today drives `apps/web` and one server only) and the new
  `e2e/designer-smoke.spec.ts` (plus `e2e/README.md`'s counts once the spec exists).
- **Satisfies:** ALIVE-6; D-757, D-766.
- **Why order 1:** every later authoring loop (student variants, bark ids, the alarm lamp) is checked
  in this tool; a tool that paints nothing makes every later packet unverifiable by eye.
- **Exit gate:** `pnpm --filter @rbr2/character-designer typecheck` and `... build` exit 0; `pnpm test`
  — the yaw readout is `((yaw * 180 / π) % 360 + 360) % 360`, reset returns 0°, ±15° steps land on
  exact values, a held pose id survives two frames; with both apps built, `pnpm test:e2e` — the game
  spec's cases stay green and the new designer spec loads `http://127.0.0.1:4174`, finds a canvas with
  non-zero size and `frames > 0` after one animation frame. **Reproduction protocol:** if the page is
  still blank, the PR body states the panel's four readings and the console's first error; a fix with
  no reproduction is not this packet's fix.

### order 2 — `PLY-006`: run and crouch are actions, facing is continuous

- **Objective:** Roger can run and crouch. `run` and `crouch` are read off `IInput`'s held levels,
  `PLAYER_MOVE_TUNING` gains authored run/crouch speeds and a turn rate, the facing is written as a
  shortest-arc continuous angle, and the emitted `MovementIntent` still carries exactly one intent per
  tick — including a zero-wish one while crouched and still.
- **Owned paths:** `packages/game-core/src/player/movement.ts`, `packages/game-core/src/player/tuning.ts`,
  `packages/game-core/src/player/movement.test.ts` (existing suite extended),
  `apps/web/src/boot.ts` only if the crouch flag must reach the renderer through an existing port,
  `packages/input/src/bindings.ts` as the CR-5-1 follow-through (the request itself is filed in
  `02_change_requests.md`).
- **Satisfies:** ALIVE-7's speed half; D-757, D-758; D-725/D-731 re-asserted.
- **Why order 2:** `ANIM-002` needs a speed signal to band, and no later packet needs a crouch collider
  (D-758 forbids one this wave).
- **Exit gate:** `pnpm test` — holding run reaches the authored run speed in the authored time; holding
  crouch halves the wish but never zeroes it; a reversal from `+π-ε` to `-π+ε` produces a rotation
  delta below π (the seam assertion); a tick with no held action emits the silent intent; speed is
  never NaN at rest. `pnpm typecheck`, `pnpm lint`. Manual: run down the hallway without sliding.

### order 3 — `ANIM-002`: run bands and a crouch posture on the same integrator

- **Objective:** the gait table gains speed bands so walking, running and crouching read differently —
  stride, cadence, arm swing, forward lean and hip height — and idle gets a second, slower breath. No
  clip, no mixer, no new `.glb` (WS4 D-751).
- **Owned paths:** `packages/render-three/src/animation/**` (bands, crouch pose, idle breath),
  `packages/render-three/src/animation/gait.test.ts` (extended),
  `packages/render-three/src/character-visuals.ts` if the call site needs the crouch flag,
  `packages/render-three/src/index.ts`.
- **Satisfies:** ALIVE-7's silhouette half; D-759; 06:193.
- **Why order 3:** it needs order 2's speeds and flags; on its own it would band a constant.
- **Exit gate:** `pnpm test` — a body at walk speed gets band `walk`, at run speed band `run`, at crouch
  band `crouch`, each with amplitudes inside the tuning table's documented ranges; phase is monotonic
  in travelled metres in all three; the crouch band's hip pitch has the tuned sign and a smaller
  stride; zero speed decays to the idle breath and never divides by zero.

**Sub-wave 5A exit (manual, one sitting):** open the designer, see a painted character and a degree
readout; then in `pnpm dev`, walk, run and crouch the hallway and see three different silhouettes.

---

## 3. Sub-wave 5B — the room gets a soundtrack and a shape (orders 4–5)

### order 4 — `AUD-002`: a synthesised score, an ambience, and one director

- **Objective:** after the first gesture the graph plays a music bed and a hallway ambience generated
  in `@rbr2/audio` — no asset bytes, no licence — and a `MusicDirector` ducks music under
  `audio.sfx` cues and restores it, with one mute path. The boot line
  `audio-gate: running` gains a second fact: `music: playing (tempo 92, key Dm)`.
- **Owned paths:** `packages/audio/src/music/**` (new: voices, tables, scheduler), `packages/audio/src/index.ts`,
  `packages/audio/src/audio-adapter.ts` (the `music` bus gain and a duck target),
  `packages/audio/src/music/*.test.ts` (new, fake `AudioContext`),
  `packages/game-core/src/audio-director/**` (new: the director that maps `audio.music` / `audio.sfx`
  events to the adapter, and a `duck()`),
  `packages/game-core/src/index.ts`, `apps/web/src/boot.ts` (construct with the real adapter and the
  gesture gate it already has).
- **Satisfies:** ALIVE-8; D-760; 06 audio and bus rules.
- **Why order 4:** `BARK-002` needs a bed to duck under, and the director is the thing that proves a
  bark is audible in context rather than in isolation.
- **Exit gate:** `pnpm test` — with a fake `AudioContext`, nothing is scheduled before the gesture and
  one bar is scheduled after it; `duck({ bus: "music", gain: 0.25 })` sets exactly that gain and
  `restore()` returns it on the same tick; `mute(true)` zeroes the master and `mute(true)` twice is
  idempotent; stopping the director cancels every scheduled source and schedules nothing after;
  no call throws when an oscillator is missing from the fake. `pnpm build`. Manual: click, hear a bed;
  trigger a prank cue, hear the bed step back.

### order 5 — `CRWD-002`: lanes, three bodies, deterministic variants, twins

- **Objective:** the crowd walks two to three abreast on lanes it does not leave, drawn as three
  authored student bodies (`char.generic_student_a|b|c`) assigned by a stable seed, with one adjacent
  twin pair per zone. The overlay reads `crowd: 6 of 6 · 3 bodies`.
- **Owned paths:** `packages/game-core/src/crowd/**` (lane offset, variant seed, twin pairing),
  `packages/game-core/src/crowd/crowd.test.ts` (extended), `packages/content/json/characters/generic_students.json`
  plus two new sibling records `char.generic_student_b|_c` authored beside it (three records, one `biped_v1`
  rig, content-validated), `packages/content/json/manifest.json` (the three bodies are separate `.glb`s),
  `packages/content/src/index.ts` export, `tools/charpipe/**` only if a prefab variant needs a knob the
  schema already has, `assets/characters/**` (three `.glb`s + manifest entries),
  `apps/web/src/renderer-setup.ts` (`crowdAssetIdFor` becomes a per-member lookup),
  `apps/web/src/boot.ts` (one overlay segment), `packages/game-core/src/core/debug-overlay.ts`.
- **Satisfies:** ALIVE-9; D-761; 02:34, 06:193, 06:386, 05:59 re-asserted.
- **Why order 5:** `CRWD-003` needs a body with a size per member, and `AUTH-003` is a collision
  sibling; this packet is the one that gives the sim a *who*.
- **Exit gate:** `pnpm test` — six members over one three-waypoint polyline get lanes
  `[0, +1, -1, 0, +1, -1]` and never two in the same lane on one segment; the variant seed for zone
  `hallway_north_1` returns the same three ids across two constructions; the twin pair is adjacent and
  shares one variant id and one height scale; a `targetCount` of 1 produces lane 0 and no twin.
  `pnpm content:validate` — three records, one rig, `heightScaleRange` inside the record's authored
  `[0.85, 1.05]`. `pnpm assets:validate` — three bodies resolve. Manual: six students, two or three
  wide, twins beside each other.

---

## 4. Sub-wave 5C — bodies that touch (orders 6–8)

### order 6 — `CRWD-003`: size-dependent crowd contact

- **Objective:** every crowd member gets a capsule collider sized from its content `stance` and from
  the variant's height scale, contact with Roger resolves by pushing the member out of the player
  capsule on the next fixed tick, and one `onBump` port fires per contact episode with the member id,
  position and approach speed. No impulse, no ragdoll, no pathfinding.
- **Owned paths:** `packages/game-core/src/crowd/**` (collider creation, contact resolution, the port),
  `packages/game-core/src/crowd/crowd-contact.test.ts` (new), `packages/game-core/src/index.ts`,
  `packages/game-core/src/player/movement.ts` **only** if the resolved position feeds the intent's
  next-tick velocity (the packet decides; default is no edit), `apps/web/src/boot.ts` (pass the port
  through to the bark director in order 8), the overlay's `crowd:` segment (add `bumps: n`).
- **Satisfies:** ALIVE-10's crowd half; D-762; reverses WS4 D-748/D-749 exactly and only for contact.
- **Why order 6:** order 8's apology bark needs a contact; order 7's monitor body reuses the collider
  factory this packet writes.
- **Exit gate:** `pnpm test` — a 1.68 m member (radius 0.35) and a 1.2 m variant (scaled radius) stop
  Roger at different distances from the same approach; after resolution the capsules do not
  interpenetrate beyond an authored epsilon; one approach produces exactly one `onBump`; a member
  walking away produces none; a member that is standing still still resolves (no tunneling through a
  static body at run speed); resolution is idempotent on a second tick with no input.
  Manual: walk into a student, be stopped, see the number in the overlay rise once.

### order 7 — `AUTH-003`: the monitor's body and the sight cone

- **Objective:** the monitor gets the same sized body as `CRWD-003` (its own authored `stance`) so it
  cannot be walked through, and the state machine gains `inSightCone(target)` — radius plus a
  `fovDegrees` field from the tuning table, measured from the monitor's facing — as a public method
  with the existing radius test unchanged underneath.
- **Owned paths:** `packages/game-core/src/authorities/route.ts` (body), `packages/game-core/src/authorities/tuning.ts`
  (`fovDegrees`, one number), `packages/game-core/src/authorities/state-machine.ts` (**the cone only** —
  CR-5-3 is the request to its owners; if refused this order shrinks to the body), the state-machine
  suite extended, `apps/web/src/renderer-setup.ts` if the body needs a different descriptor,
  `apps/web/src/boot.ts` (wire the collider), overlay `authorities:` segment (add `cone: 70°`).
- **Satisfies:** ALIVE-10's monitor half and ALIVE-12's condition; D-765.
- **Why order 7:** `PRNK-003` may not ship a condition that can never be false, and the cone is the
  smallest true one.
- **Exit gate:** `pnpm test` — a target 5 m in front of the monitor's facing is `inSightCone === true`;
  the same point 5 m behind is `false`; 20 m in front is `false`; the existing radius test still
  reports the old answers for the suspicion tick (no regression in the old suite); contact with the
  monitor resolves like order 6's crowd and produces its own bump. `pnpm typecheck`, `pnpm lint`.

### order 8 — `BARK-002`: bark triggers, and the apology record

- **Objective:** one `BarkDirector` turns three sources into `IAudio.playBark` calls — a prank's
  reaction for the nearest crowd member, `CRWD-003`'s bump for an apology, a dev-only key for any
  shipped bark on any speaker — and `bark.student_apologize` lands as a record. No new shared event
  (`audio.bark` already exists at `events.ts:92`).
- **Owned paths:** `packages/game-core/src/audio-dispatch/**` (the director and its trigger table),
  `packages/game-core/src/audio-dispatch/bark-director.test.ts` (new), `packages/game-core/src/index.ts`,
  `packages/content/json/barks/*.json` (the apology record plus any missing reaction record the
  director table names), `packages/content/schemas/bark.schema.json` only if a new field is unavoidable,
  `packages/content/src/index.ts` export, `apps/web/src/boot.ts` (wire the port, the dev key),
  the overlay's `barks:` segment.
- **Satisfies:** ALIVE-11; D-763; WS4 D-752/D-753 re-asserted.
- **Why order 8:** it consumes orders 6 and 7's ports and cannot invent them; and it precedes the
  prank packet because the prank's reaction bark is one of its three sources.
- **Exit gate:** `pnpm content:validate` — the new bark validates and its `cueId` resolves. `pnpm test`
  — one bump produces exactly one `playBark("bark.student_apologize", speaker)` with the member's id;
  one `prank.effect` inside 4 m of two members produces one call for the nearest; a bark with no asset
  produces one log line and resolves (no throw); the dev key is inert in production mode (the bind
  exists only under `import.meta.env.DEV`). Manual: bump a student and hear silence with one log, or a
  clip if bytes ever land.

**Sub-wave 5C exit:** walk the hallway, bump two students and the monitor: the bodies stop you, the
overlay counts bumps, the monitor's cone line appears, and the console shows exactly one bark attempt
per contact.

---

## 5. Sub-wave 5D — the prank the whole school hears (order 9)

### order 9 — `PRNK-003`: the alarm is a lamp, a loop and a gate

- **Objective:** pulling `prop.fire_alarm.basic` turns the alarm lamp red and blinking for exactly
  10.0 s, plays `cue.fire_bell_loop` as a loop and stops it with the lamp, and moves heat by the
  record's `2` **only** when a monitor is inside its sight cone — the overlay says which. Cooldown,
  flow, points and the existing marker are unchanged.
- **Owned paths:** `packages/render-three/src/vfx-ledger.ts` or `packages/render-three/src/props/**`
  (the lamp state on the alarm prop — one of the two, decided in the packet by which file already owns
  the prop's silhouette), `packages/audio/src/audio-adapter.ts` (the `loop` flag and audio voice handle
  **implemented**; the interface addition itself is CR-5-4 filed on `packages/shared/src/audio.ts`),
  `apps/web/src/prank-audio-wiring.ts` (loop + stop), `apps/web/src/boot.ts` (the `WitnessedHeatPort`
  decorator and the 10 s timer), a new `apps/web/src/fire-alarm-wiring.test.ts` and
  `test/fire-alarm-blink.test.ts` (integration: one `prank.effect` → one lamp state),
  `packages/game-core/src/pranks/**` **not** edited (CORE-002 owns the executor; the decorator lives in
  the composition root).
- **Satisfies:** ALIVE-12; D-764, D-765; Q1's provisional default.
- **Why order 9:** it consumes the cone from order 7 and the loop/stop machinery the adapter gains
  here is exactly what order 8 wanted to duck; last because it is the composite witness. CR-5-4 is not
  a stop condition: if the `loop` addition is refused, the lamp, the timer and the witnessed heat still
  land and the bell plays one-shot exactly as it does today, with ALIVE-12's loop half rewritten in the
  packet before the branch exists.
- **Exit gate:** `pnpm test` — with a fake clock, the lamp is on at `t = 0+` and off at `t = 10.0 s`,
  blinking at 1 Hz in between; `playCue("cue.fire_bell_loop", { loop: true })` returns a handle whose
  `stop()` zeroes the source at 10.0 s; heat delta is `2` with a monitor cone hit and `0` with a miss
  (and one `heat.changed` in the first case, none in the second); a second pull inside 30 s still
  refuses and does not restart the lamp. `pnpm build`. Manual: pull, watch ten seconds of red, hear the
  bell loop end with the light, and read the overlay's seen/unseen line.

---

## 6. Cleanup (order 10, off-wave)

### order 10 — `CLEAN-001`: the debt with a diff

- **Objective:** delete what merged WS4 packets left behind, with no behaviour change:
  `createPrankScoreBridge` and its `PrankScoreBridge` interface in `apps/web/src/prank-wiring.ts`
  (superseded by `SCI-001`, unreferenced, with four tests for it), the seven `PACKETS.md` rows
  (`SCI-001` through `BARK-001`) that still claim `IN REVIEW` and "PR not opened" although PRs
  #55–#61 are merged in `main`, the tracker's `## Current packet` block, which still opens with `PLY-003`
  (Wave 3) six merges behind `main`, and the phantom `forbid-dev-fixtures` gate —
  `tools/dev-fixtures/src/index.ts:5` promises `tools/ci/forbid-dev-fixtures.mjs` and no such file
  exists, so the comment is either honoured or struck. Re-run every gate so the diff is proven inert.
- **Owned paths:** `apps/web/src/prank-wiring.ts` and `apps/web/src/prank-wiring.test.ts` (the helper,
  its interface and its four unit tests), `PACKETS.md`, `tools/dev-fixtures/src/index.ts` (the comment
  line), `tools/ci/**` only if the packet chooses to write the script rather than strike the promise,
  and the finding records in
  `docs/packets/{SCI-001,CRWD-001,ANIM-001,AUTH-001,ENVD-001,AUD-001,BARK-001}.md`
  (a Findings line struck through with a link to this packet).
- **Satisfies:** no ALIVE line — it is an off-wave packet, booked here because it must not ride in
  another packet's diff (08:223).
- **Exit gate:** `pnpm lint`, `pnpm typecheck`, `pnpm test`, `pnpm build` all exit 0 with a diff that
  removes only the named items; `grep -rn createPrankScoreBridge --include=*.ts apps packages` returns
  nothing, the `## Current packet` block names `BARK-001` (#61, the newest merge) or is retired, and
  `tools/ci/forbid-dev-fixtures.mjs` either exists or is named nowhere.

---

## 7. Gate matrix

Per-packet gates are above. This is the wave-level set a reviewer can run once, in one shell, and
expect to hold after order 10. Every row's real output goes in the last packet's verification record
and the PR body; a row that cannot run here is **not run** with the reason.

| # | Command | Proves | Where it can fail on this machine |
|---|---|---|---|
| G1 | `pnpm typecheck` | every package plus `tsconfig.tests.json`, including both apps | **not run today** — no `node`/`pnpm` on `PATH` |
| G2 | `pnpm lint` | the repo's rules (no `three` outside render-three, no `any`) | **not run today** — no toolchain |
| G3 | `pnpm test` | the unit suites, including every suite this wave adds | **not run today** — no toolchain |
| G4 | `pnpm test:integration` | overlay segments: crowd, bodies, bumps, cone, alarm seen/unseen | **not run today** — no toolchain |
| G5 | `pnpm content:validate` | three student records, the apology bark, cue references resolve | **not run today** — no toolchain |
| G6 | `pnpm assets:validate` | three student bodies and their manifest entries | **not run today** — no toolchain, and no `.glb`s until `CRWD-002` builds them |
| G7 | `pnpm build` | production bundle including the music director | **not run today** — no toolchain |
| G8 | `pnpm --filter @rbr2/character-designer build` + `pnpm test:e2e` | the designer paints, the alarm blinks | **not run today** — no toolchain; offline Playwright browsers are a second unknown |
| G9 | `pnpm docker:build` | the container image still builds | **not run** — Docker absent |
| G10 | manual `pnpm dev` | ALIVE-6 … ALIVE-12 in one sitting | human-attested; the agent records what it saw and flags screenshots as missing (08:178) |

The wave is "done" when G1–G5 and G7 are green **and** the G10 sitting shows all seven. G6/G8/G9
being red or absent does not stop a PR from shipping; it stops the claim that it is *verified*.

---

## 8. Handoff

### From Wave 4 into this one

`../ws4/01_sequence.md` §6 named six open ends; Wave 5 answers three of them and explicitly declines
the other three.

| WS4 handoff item | Where it lands (or why not) |
|---|---|
| "Zone traversal — the save's zone never changes" | not this wave; `WRLD-*` |
| "Catch and BUSTED — `AUTH-001` patrols but cannot catch" | not this wave; `AUTH-003` gives the monitor a body, not an arrest; `AUTH-002` stays unbooked |
| "Crowd physics — push, collision and pathfinding" | orders 6–7 (`CRWD-003`, `AUTH-003`) — **contact only, no pathfinding** |
| "Prop meshes — `modelRef` is unused" | not this wave; every silhouette is still a primitive (WS4 D-750) |
| "Real barks — the records exist, the bytes do not" | order 8 (`BARK-002`) moves the *trigger*; the bytes stay WS4 Q1's |
| "Score beyond the chip" | not this wave; a canon decision |

### Out of Wave 5, into Wave 6 or later

1. **Catch and BUSTED** (`AUTH-002`) — the cone now exists, so a chase can finally be honest.
2. **Pathfinding** — lanes are straight; a collision-aware route is a navigation packet.
3. **Crouch collider** (CR-5-2) — capsule height is still authored, and a locker gap still does not
   need it.
4. **Recorded voices** — the `mumble-voice-lab` question, still unanswered.
5. **A fourth student body / twin pair as different people** (Q3) — pending the human's read.
6. **Music themes per zone** — one table ships; a second is content, not code.

---

## 9. Risks that can sink the wave (and the mitigation each packet carries)

| Risk | Why it bites | Mitigation in the plan |
|---|---|---|
| **A fix nobody can reproduce** | the designer blank page has four plausible causes and no stack | D-766's panel ships before the fix; the PR records the readings and names the cause |
| **A condition that is always true** | heat gated on a radius every monitor already satisfies | the cone lands first (`AUTH-003`) and the gate is asserted on both sides of its edge |
| **Collisions that tunnel at run speed** | order 2 makes this wave faster than WS4 ever was | the exit gate names a static body and a run-speed approach explicitly |
| **Crowd variety that is a tint** | there is no per-instance material in the tree | D-761 ships three authored bodies, and the twin test is seed-based, not colour-based |
| **A soundtrack nobody can duck** | a music bed at full gain makes every cue inaudible | `AUD-002` ships the director before any bark exists, and its gate asserts the duck gain |
| **A loop that never stops** | `cue.fire_bell_loop` currently plays once and is gone | the adapter's handle is stopped by the same timer that ends the lamp; the gate asserts both at 10.0 s |
| **A shared request treated as a permission** | `PLY-006` and `AUTH-003` both need owned interfaces | §1's stop conditions: no branch until CR-5-1/CR-5-3 land |
| **A cleanup smuggled into a feature** | 08:223 | `CLEAN-001` is its own bookend at order 10 |
| **A packet grows a second visible change** | the template's one-packet rule | each order above names **one** witness |
| **The shell cannot run gates** | no `node`/`pnpm`, no `gh` | D-755 report; branch pushed, compare link and filled body handed over (AGENTS §1) |

---

## 10. Packet status board

`PACKETS.md` is the tracker of record. This plan adds a **Wave 5** section with ten `PLANNED` rows —
no ID is claimed as `OPEN` until its branch exists, `IN REVIEW` when it is pushed, and a row moves to
`MERGED` only when its PR merges. Merge of a packet updates that row; merge of this plan does not.

| Order | Packet | Sub-wave | ALIVE | Docs |
|---|---|---|---|---|
| 1 | `DSGN-003` | 5A | 6 | `../packets/DSGN-003.md` |
| 2 | `PLY-006` | 5A | 7 | `../packets/PLY-006.md` |
| 3 | `ANIM-002` | 5A | 7 | `../packets/ANIM-002.md` |
| 4 | `AUD-002` | 5B | 8 | `../packets/AUD-002.md` |
| 5 | `CRWD-002` | 5B | 9 | `../packets/CRWD-002.md` |
| 6 | `CRWD-003` | 5C | 10 | `../packets/CRWD-003.md` |
| 7 | `AUTH-003` | 5C | 10 | `../packets/AUTH-003.md` |
| 8 | `BARK-002` | 5C | 11 | `../packets/BARK-002.md` |
| 9 | `PRNK-003` | 5D | 12 | `../packets/PRNK-003.md` |
| 10 | `CLEAN-001` | cleanup | — | `../packets/CLEAN-001.md` |

A new packet in this wave needs a row here, a decision id if it adds one, and an ALIVE line it serves.
A packet with none of the three is off-wave and must say so in its own body.





