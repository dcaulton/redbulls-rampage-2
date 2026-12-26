# Workflow 5 — decisions

**Authority.** A decision written here is binding on every Wave 5 packet. If a packet cannot honour
one, the packet stops and the decision is amended in this file first (the WS3/WS4 convention). Every
decision names the file and line it was decided from, because a decision with no citation is a
preference.

Numbering continues from WS4 (`../ws4/00_decisions.md` ends at D-755), so Wave 5 starts at **D-756**.

---

## 1. The tool and the legs

### D-756 — Wave 5 is measured on seven felt lines, each with a witness and a proxy

`README.md` §2 defines `ALIVE-6` … `ALIVE-12`. The rule that makes them different from Wave 4's
`ALIVE-1…5` is not the wording, it is the pairing: **every line has a thing a person does and a thing
a gate asserts**, and both go in the packet's verification table. A packet that can only name the
witness has not shipped; a packet that can only name the proxy has shipped something nobody can feel.
This is WS4's D-755 (a gate not run is reported as not run) generalised from gates to acceptance.

### D-757 — "360° yaw" names two surfaces, and both are made explicit

The phrase arrived twice and means two different things:

- **The designer turntable is already 360° and will stop being implicit.** `preview.ts:671` seeds
  `yaw = 0.6`, `preview.ts:686` adds pointer translation with no clamp and `preview.ts:720` spins
  when nobody drags, feeding `previewCamera` at `preview.ts:724`. `DSGN-003` adds the three things a
  tool needs around that: a numeric readout in degrees, a **reset to 0°** control and step buttons —
  so "270°" is a number a designer can type and a test can assert.
- **Roger's facing is continuous on the circle, not damped through the seam.** `PLY-006` writes the
  facing as the signed shortest-arc angle from the current heading to the wish direction, limited by
  the tuning table's turn rate, so a reversal takes time and a ±π crossing takes none. The seam is a
  test: wish at `+3.14` then `-3.14` rad must produce a continuous rotation, not a 2π swing.

*Why:* the turntable part already exists and shipping "360°" as if it were new would be a lie; the
seam part is the real bug a naive `sin/cos` facing produces on the first reversal.

### D-758 — Crouch is posture and speed this wave, never a collider change

`stance.capsuleHalfHeightMetres` is authored per record (`generic_students.json`, `roger.json`) and
`IPhysics` states have no crouch method; the movement system emits a `MovementIntent` and nothing
else (D-725). Therefore `PLY-006`'s crouch is: the authored crouch speed, the crouch action's hold
value and a pose flag the renderer reads. **The capsule keeps its authored height.** Changing a
capsule mid-game is a request on an Architecture-owned interface and is filed as CR-5-2, *not*
implemented: a squeezed capsule with an unsqueezed body is a bug a reviewer would ship by accident.

*Why:* "crouching under a locker gap" is the one reason to crouch, and this wave does not yet have a
locker gap the collision system can honour. Posture and speed are honest now; the collider is later.

### D-759 — Run is a band of the same gait integrator, not a second animation set

`packages/render-three/src/animation/gait.ts` already derives phase from travelled metres and drives
eleven joints from a pose (`GaitPose`). `ANIM-002` adds **bands**, not clips: one table keyed by speed
selects stride amplitude, cadence, arm swing and forward lean, and a crouch band lowers the hips and
shortens the stride. There is no `AnimationMixer`, no clip asset and no new `.glb` — WS4 D-751 is
re-asserted, not replaced, and the idle state gains a second, slower breath so a stopped crowd is not
frozen in one sine.

*Why:* WS2 **D3** ships a rigid hierarchy with no tracks; the cheapest way to make run read is to keep
the same joints and change the numbers.

### D-760 — The soundtrack is synthesised in `@rbr2/audio`; it is never licensed bytes

`AUDIO_ASSET_BASE_URL` defaults to `/assets/audio` and no such directory exists (WS4 Q2). Adding a
music bed as bytes means: an encoder in the build, a licence to prove, an `assets/audio/manifest.json`
row and a sync verb — four new failure modes for one thing. So the score is **generated at runtime**:
`packages/audio/src/music/` schedules oscillator and filtered-noise voices from a tempo/root table,
on the already-built 48 kHz graph, into a `music` gain bus that ducks under `audio.sfx`. Ambience is
the same machinery with a different table. Nothing is downloaded, nothing is licensed, and `pnpm
assets:validate` stays untouched.

*Why:* 06's audio rules are about the graph, the buses and the 48 kHz floor, not about file formats;
a synthesiser satisfies them with zero asset debt, and the moment recorded music exists it lands in
the same bus table without code change.

---

## 2. The crowd and the bodies

### D-761 — The crowd is lanes, three bodies and a seed; twins are the seed twice

Two facts decide this:

- **Lanes are sim-side.** A zone's `crowd` block authors one polyline, not a fan of routes (WS4
  D-749). Walking "two to three wide" is therefore a lateral offset per member, `±laneHalfWidth`, with
  the middle lane shared — three lanes, assigned round-robin, and never two members in the same lane
  on the same segment. No schema field, no validator change: the width is a tuning constant.
- **Variety is authored, not tinted.** `InstanceBinding` carries only `attachments` and `morphs`
  (`packages/render-three/src/gltf-character.ts:284-287`); the visual rig "owns no geometry and no materials"
  (`packages/render-three/src/character-visuals.ts:119`); slot colours come from the binder at build time. There is no
  per-instance recolour to reach for. So `CRWD-002` ships **three student records and three bodies**
  (`char.generic_student_a|b|c`, prefab variants through the existing `charpipe` pipeline, one `.glb`
  each) and assigns them with a **deterministic seed per zone and member index**, so a reload is the
  same crowd. Twins are two adjacent members resolving to the same variant **and** the same height
  scale, which is what makes a sibling pair read at a glance.

*Why:* `generic_students.json` already declares `maxVariants: 12` and a `heightScaleRange` topping at
1.05 (02:34 makes the crowd teens, not adults). Three bodies is the smallest number that reads as
"people" without tripling 06:386's budget; twins prove the seed mechanism without a fourth asset.

### D-762 — Crowd and monitor get bodies sized by `stance`, and a bump is a callback, not an impulse

WS4 D-748/D-749 made the crowd and the monitor render-only because "a solid patrol that cannot catch
anyone is a promise the wave cannot keep". Wave 5 narrows that reversal to exactly the contact
question:

- every crowd member and the monitor get a **capsule collider** whose radius/half-height come from
  their content record's `stance` — so a 1.68 m student and the monitor's authored body resolve
  differently against a 0.4 m Roger;
- contact is resolved in the fixed loop by pushing the *light* body, never by `applyImpulse`: no
  ragdoll, no toppling, no prop knock-over;
- one `onBump(memberId, position, speed)` port is published to the composition root, which is the only
  thing that can turn it into a bark (D-763).

**Catching stays out** (`AUTH-002` is still unbooked) and so does pathfinding: a member that hits
Roger keeps walking its lane, and Roger is who yields. A monitor that *can* be bumped but *cannot*
arrest is still weaker than the ceiling — but it is no longer a lie, because the bump is honest and
the arrest is visibly absent.

### D-763 — Barks are triggered by events the tree already has; no shared event is added

`packages/shared/src/events.ts:92-94` already carries `audio.bark`, `audio.sfx` and `audio.music`.
The executor already publishes `prank.reacted` (`events.ts:62`) but only when it has a target NPC
(`prank-audio-wiring.ts:25-28` refuses a reaction with no `targetId`), and the crowd is not a target.
So `BARK-002` adds **no** event type. It adds a `BarkDirector` in `game-core` with three trigger
sources:

| Trigger | Source | Bark |
|---|---|---|
| prank reaction | `prank.effect` position matched against nearby crowd members by the director | `bark.student_panic` |
| contact | `CRWD-003`'s bump port (D-762) | `bark.student_apologize` (new record) |
| debug | a key bound in dev only, naming a speaker and a bark id | whatever the table says |

Each source resolves through `SHIPPED_BARKS` and calls `IAudio.playBark` exactly once with the
record's `speaker`; a missing asset stays WS4 D-752's single log line and resolved promise.

*Why:* adding `crowd.bumped` to a shared file would be a cross-workstream request for one boolean, and
the port already exists in the packet that needs it.

### D-764 — The fire alarm is a lamp, a loop and a gate

`prank.fire_alarm` authors `heat.delta: 2`, `cooldownSeconds: 30` and `effectSteps`
`["cue.alarm_ring", "cue.fire_bell_loop", "vfx.steam_burst"]` (`fire_alarm.json:13-21`). Three
things are wrong or missing: the pull does not *look* like an alarm (a four-second marker is not a
fire alarm), the loop cue is played without a loop flag and never stopped
(`prank-audio-wiring.ts:35-39` builds no `loop` option), and heat is unconditional. `PRNK-003` fixes
each with the smallest honest mechanism:

- **lamp:** a render-side prop state on the alarm silhouette (10.0 s, red, blink at 1 Hz, no
  `ResourceLedger` slot — it costs no pooled marker);
- **loop:** `PlayOptions` gains `loop` plus a returned handle so the composition root can stop
  `cue.fire_bell_loop` at exactly 10.0 s;
- **gate:** heat is published through a `WitnessedHeatPort` decorator in the composition root that
  asks the monitor's cone (D-765) whether the alarm is witnessed; unwitnessed means delta 0 and no
  `heat.changed` event.

*Why:* the executor's heat delta is canon data (04:52/04:148) and must not be edited; the condition
belongs to the only thing that knows where the monitor is looking.

---

## 3. Ordering, honesty and cleanup

### D-765 — The sight test becomes a cone, and the cone is the condition

`state-machine.ts:271-274`'s `inSight` is a **radius**: `distanceBetween(location, latestReport) <=
sightRadiusFor(heat)`. It has no field of view, so "the monitor sees the alarm" is today the same
question as "the monitor is within 12 m of it". `AUTH-003` adds `inSightCone(target)` — radius **and**
`fovDegrees` from the tuning table, measured from the monitor's facing — and `PRNK-003` consumes it.
The radius test stays the fallback for the state machine's suspicion tick, so no existing behaviour
changes; the cone is additive and tested on both sides of its edge.

*Why:* a conditional hook on a condition that is always true is decoration; the cone is the smallest
thing that makes ALIVE-12's witness line meaningful. "Heat always on for now" was the WS4 default;
this is the packet that ends it, provisionally, until Q1 is answered.

### D-766 — The designer must prove it paints

`apps/character-designer` is a second Vite app with read-only `/__rbr2__/` routes and an Ajv validator
(WS4 audit). A blank page has no cause an agent can guess at: a thrown import, a rejected record
fetch, a refused WebGL context and a canvas that was never `attach`ed all look identical. `DSGN-003`
therefore ships **evidence before it ships a fix**: a status panel printing schema load, record fetch,
binder parse and first-frame count, and a Playwright assertion that `frames > 0`. A page that renders
nothing is a red gate, never a nuisance. That assertion needs a harness the repo does not have yet —
`playwright.config.ts` boots `apps/web`'s preview and nothing else — so the packet adds the designer's
own `webServer` entry on port 4174 and its own spec under `e2e/`, which is why both are in its owned
paths rather than borrowed from RNDR-006's.

*Why:* the "manual: it looks fine" habit is the exact tenderness this fixes; the number `frames` is
what makes ALIVE-6 a gate.

### D-767 — Cleanup is a packet with a diff

`CLEAN-001` deletes, with a normal template, the debt every merged WS4 packet's Findings left behind:
`createPrankScoreBridge` and its `PrankScoreBridge` interface in `apps/web/src/prank-wiring.ts`
(superseded by `SCI-001`, unreferenced, with four tests), the seven `PACKETS.md` rows that still say
`IN REVIEW` and "PR not opened" although PRs #55–#61 are merged in `main` (`SCI-001` through
`BARK-001`), the tracker's own `## Current packet` block — which still opens with `PLY-003` from Wave 3
while `main` is six merges further on — and the phantom `forbid-dev-fixtures` gate — the comment at
`tools/dev-fixtures/src/index.ts:5` promises `tools/ci/forbid-dev-fixtures.mjs`, which does not exist.
No packet may absorb a cleanup in its own diff (08:223) — "while I was here" is how a review loses the
thread.

---

## 4. Canonical rules this wave does not re-decide

| Rule | Where | What it pins here |
|---|---|---|
| **D-211 / 02:17** | `02_CHARACTERS.md` | Students are generic; named students are later. `CRWD-002`'s three variants are still `char.generic_student*`. |
| **06:193 "simple, shared skeletons"** | `06_AUDIO_AND_VISUAL_STYLE.md` | Variants differ in proportions and slots, never in rig: one `biped_v1` per body. |
| **06:386 (24 NPCs per zone)** | `06_AUDIO_AND_VISUAL_STYLE.md` | Three student bodies, not twelve; the instance budget is the constraint on variety. |
| **06 audio (48 kHz, buses, ducking)** | `06_AUDIO_AND_VISUAL_STYLE.md` | D-760's synthesiser runs on the same graph, same buses, same rate. |
| **07:27, 07:102, 07:141-142** | `07_TECH_ARCHITECTURE.md` | Systems tick before render; render interpolates; no system reads another's private state — the cone is a public method, the bump is a port. |
| **07:68-80 package rules** | `07_TECH_ARCHITECTURE.md` | `three` only in `@rbr2/render-three`; `game-core` imports no adapter. |
| **D-725 / D-731** | `../ws3/00_decisions.md`, `../ws4/00_decisions.md` | Physics is the only writer of a position; movement still emits exactly one intent, even when crouched. |
| **WS4 D-751 / D-752** | `../ws4/00_decisions.md` | No mixer, no clips; a missing asset is one log line and a resolved promise. |
| **WS4 D-755** | `../ws4/00_decisions.md` | A gate not run is reported as not run — this machine has no `node`, no `pnpm`, no `gh`. |
| **04:44-66, 04:145-159** | `04_PRANKS_AND_STUNTS.md` | Prank severity, heat delta and cooldown come from JSON; `PRNK-003` adds a witness condition, never a new delta. |
| **05:59** | `05_CONTENT_AND_SCHOOL_MAP.md` | The crowd is authored ambient population; lanes are a reading of one polyline, not a new route system. |
| **08:199, 08:215, 08:223, 08:417** | `08_AGENT_WORKFLOW.md` | One `task/` branch per packet; never commit to `main`; no "while I was here"; `docs/context/**` is read-only. |



---

## 5. What the human still owns (defaults the packets are wired to)

Each question has a **provisional default** the packets are written against and can be overruled
before the packet that depends on it starts. They are flagged, not decided (08:388).

### Q1 — Is heat witnessed or unconditional?

Canon has no witness rule for heat: 04 authors the delta and the executor applies it. The Wave 5 brief
said "heat always on for now"; D-764/D-765 make it conditional on the monitor's cone.

- **Provisional default:** witnessed only — `heat.delta: 2` when a monitor is inside its FOV and radius
  at the moment of the pull, `0` and no `heat.changed` otherwise. The overlay says `heat: +2 (seen)` or
  `heat: +0 (unseen)` so the rule is legible, not invisible.
- **What changes if "always on":** `PRNK-003` drops the decorator and keeps the lamp and the loop; the
  cone work still lands in `AUTH-003` because BUSTED will want it.
- **Question:** does an unwitnessed fire alarm still send authorities to investigate (04:159) — is the
  noise heard through the wall even when the lamp is not seen?

### Q2 — Do run and crouch live in `@rbr2/shared`?

`packages/shared/src/input.ts:5` names the action vocabulary and has neither `run` nor `crouch`;
`DEFAULT_BINDINGS` binds `vault` to `ShiftLeft` and nothing reads it. So `PLY-006` cannot start
without CR-5-1 (Architecture-owned).

- **Provisional default:** add `"run"` and `"crouch"` to the union and to `InputState`'s held levels;
  bind `run` to `ShiftLeft`, `crouch` to `KeyC`, and move `vault` to `KeyV` so the shift key is not two
  actions.
- **What changes if refused:** run/crouch stay designer-only previews (`ANIM-002` still lands) and
  ALIVE-7 shrinks to "Roger has gears you can see in the tool". That is a smaller wave, and the plan
  says so before order 2 starts.
- **Question:** is `Shift`-to-run the intended default, or is run the default gait with a modifier to
  walk (which changes the tuning table, not the actions)?

### Q3 — Three student bodies, or a fourth for twins?

D-761 ships three variants and defines twins as two members sharing one. A fourth body would make
twins a visibly matched *pair* of different people and cost one more 06:386 slot and one more `.glb`.

- **Provisional default:** three, because the sibling read comes from adjacency and repeated scale, and
  the crowd budget is the scarce resource.
- **Question:** is a twin pair that shares one body acceptable, or must twins look like a matched pair
  of different people?

### Q4 — Does the designer save into the repo?

`DSGN-001`'s save is a browser download; nothing may write `packages/content/json/**`. Wave 5 keeps
that. A designer round-trip that writes files is a service with auth, not a button.


