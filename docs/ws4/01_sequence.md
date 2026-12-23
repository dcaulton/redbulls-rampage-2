# Workflow 4 — sequence, gates and handoff

**This file is authoritative for build order.** When the wave table in `README.md` and this file
disagree, this file wins (D-754: the visible win comes first — no earlier sub-wave waits on a later
one).

Nine packets, four branches-worth of dependencies, three sub-waves. Every packet is its own
`task/<PACKET-ID>-<slug>` branch off the newest `main`, one PR per packet, packet paperwork in
`docs/packets/<PACKET-ID>.md` (08:199, `.github/pull_request_template.md`), and nothing else in the
diff. The planning you are reading ships as its own docs-only PR (`plan/WS4-make-it-alive` — the Wave 2
and 3 plans used `plan/`, and this one carries no packet ID, so it is not a `task/` branch).

---

## 1. The one principle

**Visible wins.** A sub-wave is done when a player who has never read this directory can *see* the
thing it bought, in the running app, at `pnpm dev`. Nothing in 4B is allowed to be a prerequisite
for 4A, nothing in 4C for 4B. This is why the first packet is the prompt and not the crowd: a
hallway of six beautifully animated students with no way to press anything is still a diorama.

Three corollaries the packets are written against:

1. **One packet, one visible change.** `INT-001` shows a prompt. `PRNK-002` shows a prank. A PR
   that shows two things cannot be reviewed against ALIVE-1 in a single pass.
2. **The mock adapters carry the unit tests; the browser carries the smoke.** `MockRenderer`,
   `MockPhysics`, `MockAudio` and the vite dev page are the acceptance surface the canon already
   ships. A packet that only proves itself in a headless container has not proved itself (D-755).
   Unit tests are **colocated** (`vitest.config.ts:37-42` includes `packages/*/src/**/*.test.ts`,
   `apps/*/src/**/*.test.ts`, `tools/*/src/**/*.test.ts` and excludes `test/**`); the root `test/`
   directory is the *integration* project's only home. A "new unit test" written into `test/` runs
   nowhere — every test path named below respects that.
3. **Every gate is a command with a real transcript.** No "looks fine". A gate that could not run is
   `not run` plus the reason.

---

## 2. Sub-wave 4A — the loop you can see (orders 1–3)

### order 1 — `INT-001`: the interaction prompt authority

- **Objective:** the HUD's prompt stops being a hand-emitted test fixture and becomes what a player
  sees when they stand in front of an interactable. One system in `@rbr2/game-core` owns the
  "nearest usable thing" question, publishes `interaction.prompted`, and consumes the `interact`
  edge. Nothing else in the app may publish that event. Of the hallway pack's twelve `interactable`
  props, exactly one names a prank this build registers — `prop.fire_alarm.basic` →
  `prank.fire_alarm`; the rest name `prank.locker_open`, `zone.enter('…')` or `audio.*` and are
  logged once as `interaction.hook_unavailable` instead of being prompted (D-741).
- **Owned paths:** `packages/game-core/src/interaction/**` (new), `packages/game-core/src/index.ts`
  (export), `packages/game-core/src/interaction/interaction-prompt.test.ts` (new), `apps/web/src/boot.ts`
  (construct it, pass the placed prop entities and the executor's `definition()` in, and add it to
  `loopSystems` at `boot.ts:1264-1270`), `packages/game-core/src/core/debug-overlay.ts` (one segment,
  `interact:` or reuse the existing `input:` segment — decided in the packet).
- **Satisfies:** ALIVE-1's first half; D-740, D-741, D-742.
- **Why order 1:** every other packet in 4A needs a target and an edge. `PRNK-002` cannot call
  `start()` without a caller, and the score cannot award without a prank.
- **Exit gate:** `pnpm test` — the new unit suite constructs the system against `MockRenderer`-free
  plain data, stands a player 1.0 m from `prop.fire_alarm.basic`, ticks, and asserts exactly one
  `interaction.prompted` for it with the authored `prompt` (`E — Fire Alarm Pull Station`); walks
  the player to 3.0 m and asserts no event; emits the `interact` edge and asserts the *prank start*
  callback fires once with `{ propId, verb: "E" }`; and a stand-in prop whose hook names an
  unregistered prank produces no prompt and one `hook_unavailable` log. Plus `test:integration`:
  HUD chip text equals the authored prompt.

### order 2 — `PRNK-002`: the prank executor in the world

- **Objective:** `createPrankExecutor` is constructed by `boot()`, registered with
  `SHIPPED_PRANKS`, and wired to four sinks: heat, VFX request list, HUD callout (the executor's
  `notice`/`react` beats) and the score port. Pressing E on the fire alarm runs the five stages and
  the hallway shows a marker at the alarm.
- **Owned paths:** `packages/content/src/index.ts` (`SHIPPED_PRANKS` export, D-745),
  `packages/game-core/src/pranks/**` (only the *composition* file, the executor internals are
  CORE-002's and already green), `packages/game-core/src/index.ts`, `packages/render-three/src/vfx-ledger.ts`
  (receive cues — likely a one-line `accept`), `apps/web/src/boot.ts` (register + wire sinks),
  `apps/web/src/renderer-setup.ts` (prop entity lookup for the target),
  `apps/web/src/prank-wiring.test.ts` (new, unit — constructed against the mock ports `boot()`
  already has), `test/prank-executor-boot.test.ts` (new, integration: one assertion that
  `prank.effect` reaches the VFX request).
- **Satisfies:** ALIVE-1's middle; D-743, D-744, D-745.
- **Exit gate:** `pnpm test` — executor starts on `prank.fire_alarm` from the prompt target,
  observes stages `interact → setup → trigger → effect → react` in order, exactly one VFX cue id is
  emitted at the `effect` stage with the *alarm's* position, heat rises by at least the record's
  delta, and a second `start()` inside the 30 s cooldown produces the visible refusal path and no
  exception. Manual: `pnpm dev`, walk to the alarm, see the marker.

### order 3 — `SCI-001`: the smallest score system

- **Objective:** the executor's `award` has a consumer. A `ScoreSystem` in `game-core` adds the
  record's points once per successful prank and publishes the score event the HUD already renders;
  the overlay stops printing `score: null`.
- **Owned paths:** `packages/game-core/src/score/**` (new, ~80 lines with tests),
  `packages/game-core/src/index.ts`, `apps/web/src/boot.ts` (construct, wire the port, pass to the
  overlay formatter), `packages/game-core/src/score/score.test.ts` (new, colocated like every unit
  suite — `test/` is integration-only).
- **Satisfies:** ALIVE-1's last third; D-746, D-409 re-asserted.
- **Exit gate:** `pnpm test` — one successful `prank.fire_alarm` awards exactly the record's
  `points` once; a rejection awards zero; a second success after the cooldown awards again; the
  overlay's `score:` segment reads the real number in `boot.test.ts`.
- **Sub-wave 4A exit (manual, one sitting):** walk into the hallway, see `E — Fire Alarm Pull
Station`, press it,
  watch the marker, watch heat move, see the callout, see the score. If any of those five is
  missing, 4A is not done regardless of greens.

---

## 3. Sub-wave 4B — characters that move (orders 4–7)

### order 4 — `CRWD-001`: the crowd spawner and route follower

- **Objective:** the zone's `crowd` block becomes six walking students. A fixed-loop crowd system
  fills the hallway to `targetCount` along the authored polyline, each student turning to face its
  next waypoint and despawning at the end; the renderer draws them with the existing character
  pipeline and the overlay says `crowd: 6 of 6`.
- **Owned paths:** `packages/game-core/src/crowd/**` (new), `apps/web/src/boot.ts` (add the system to
  `loopSystems`), `apps/web/src/renderer-setup.ts` (a `crowdCharacterEntities` builder, same shape as
  `placedCharacterEntities` at `renderer-setup.ts:285`), `packages/game-core/src/crowd/crowd.test.ts`
  (new), one overlay segment (`crowd:`).
- **Satisfies:** ALIVE-2; D-749; 05:59 re-asserted.
- **Exit gate:** `pnpm test` — a zone record with `targetCount: 6`, one three-waypoint polyline and
  `600 s` boots with two walkers live at `t = 0`, six live by mid-window, each at the authored speed
  along the polyline (position assertions, not "moved a bit"), and each removed at the terminal
  waypoint. A zone with `targetCount: 0` produces zero entities and no overlay segment.
  `test:integration`: the render frame carries the crowd entities and the overlay line matches the
  count.

### order 5 — `ANIM-001`: procedural locomotion on the rig

- **Objective:** every character *looks* like it is walking. The renderer derives planar speed and
  heading from the pose it already interpolates and rotates the binder's joints: legs swing, arms
  counter-swing, the torso leans into acceleration and turn, the head tracks its target. Idle is a
  small breathing loop. No new asset, no mixer.
- **Owned paths:** `packages/render-three/src/animation/**` (new: tuning table, phase integrator,
  joint application), `packages/render-three/src/character-visuals.ts` (the call site —
  `CharacterVisualRig.attachInstance` is where an instance joins the scene, and `character-rig.ts`
  does **not** exist; that name was wrong in the first draft of this file),
  `packages/render-three/src/gltf-character.ts` only if the animator needs the binder's node list,
  `packages/render-three/src/index.ts`, `packages/render-three/src/animation/animation.test.ts`
  (new, pure math — no WebGL).
- **Satisfies:** ALIVE-4; D-751; WS2 **D3**.
- **Exit gate:** `pnpm test` — a character translating 1.0 m in 1 s gets a leg amplitude inside the
  tuning table's band and a phase that advances monotonically; a stationary one decays to idle;
  a heading change of 90° over 0.2 s produces a torso lean of the tuned sign; no NaN at zero speed
  (the divide-by-speed bug this packet exists to avoid). Manual: nose to the screen, see legs.

### order 6 — `AUTH-001`: one hall monitor, on the loop and on the overlay

- **Objective:** `char.generic_hall_monitor` walks the route its zone record names, the state
  machine (built by CORE-002 and integration-tested) is instantiated in `boot`, its `idle`/`patrol`
  states drive the walk, and the overlay's `authorities:` slot stops printing `null`.
- **Owned paths:** `packages/game-core/src/authorities/route.ts` (the route follower — `movement.ts`'s
  `moveToward`/`distanceBetween` and `state-machine.ts` are reused, not rewritten),
  `packages/game-core/src/index.ts`, `packages/content/schemas/zone.schema.json` and
  `packages/content/json/zones/hallway_north_1.json` (the `patrol` block, D-747 — a content schema
  change with `pnpm content:validate` as its gate), `apps/web/src/boot.ts`,
  `apps/web/src/renderer-setup.ts` (one authority entity), overlay segment,
  `packages/game-core/src/authorities/route.test.ts` (new).
- **Satisfies:** ALIVE-3; D-747, D-748; D-304/D-305/D-307 re-asserted.
- **Exit gate:** `pnpm test` — the monitor follows the authored waypoints in order at the authored
  speed, reverses at the loop's end, and the machine reports `patrol` while it moves and `idle`
  while it waits. `pnpm content:validate` — the hallway zone still validates with the new block and
  the other zones are untouched. `test:integration` — the `authorities:` segment names the entity
  and state.

### order 7 — `ENVD-001`: dressing silhouettes per `kind`

- **Objective:** props stop being anonymous boxes. Each `kind` in the hallway pack draws a
  silhouette — locker door leaves with gaps, door frame and leaf, notice board with pinned cards,
  PA speaker cone on a bracket, desk top and legs — from primitives, with a kind-keyed palette that
  reads as a school corridor in one screenshot.
- **Owned paths:** `packages/render-three/src/props/**` (new: one builder per kind),
  `packages/render-three/src/zone-roots.ts` (call site), `packages/render-three/src/index.ts`,
  `packages/render-three/src/props/prop-visuals.test.ts` (new, geometry-only — vertex counts/slot
  names per kind), `apps/web/src/renderer-setup.ts` only if the prop stub builder needs a kind table.
- **Satisfies:** ALIVE-5's dressing half; D-750; 06:225-238 ("VFX rules"), 06:140 (the contrast floor).
- **Exit gate:** `pnpm test` — every `kind` in the shipped hallway pack resolves to a builder and
  each builder emits the documented slot set; an unknown kind falls back to the one-box blockout and
  reports `prop-visuals:<kind>` once. Manual: the hallway shows lockers, doors, board and PA speaker.
  (The screenshot is attached by the human — 08:178; the agent states what is missing.)

**Sub-wave 4B exit:** six students walking, one hall monitor patrolling, legs swinging, the hallway
legible at a glance — in one `pnpm dev` sitting.

---

## 4. Sub-wave 4C — sound, honestly (orders 8–9)

### order 8 — `AUD-001`: the audio engine and the gesture gate

- **Objective:** `@rbr2/audio` becomes a real `IAudio`. Buses from `AUDIO_BUSES` get their own
  `GainNode`, master volume exists, `playBark`/`playCue` load and start buffers on the bus the
  record names, and the context stays suspended until the first pointer/keydown anywhere in the
  page. `boot()`'s `audio-gate: not implemented` line is replaced by the gate's real answer
  (`audio-gate: suspended, awaiting gesture` → `audio-gate: running`).
- **Owned paths:** `packages/audio/src/**` (the implementation plus tests),
  `apps/web/src/boot.ts` (construct the real adapter, install the one-shot gesture listener,
  report the gate), `apps/web/src/audio-setup.ts` (new: the gesture wiring, kept out of `boot.ts`
  so it is testable, mirroring `renderer-setup.ts`), `packages/audio/src/audio-adapter.test.ts`
  (new, colocated — with a fake `AudioContext`), `apps/web/src/audio-gate.test.ts` (new).
- **Satisfies:** ALIVE-5's audio half; D-752.
- **Exit gate:** `pnpm test` — with a fake `AudioContext` injected, the adapter reports `suspended`
  before a gesture and `running` after one pointer event; a second gesture does not re-create the
  context; `playCue` for an unknown id resolves, logs once and never rejects; stop/volume calls are
  idempotent. Manual: after the first click the context runs and there is no autoplay warning.

### order 9 — `BARK-001`: bark and cue records, one dispatcher

- **Objective:** the ids the prank records already name become real. `bark.*` and `cue.*` records
  land with their schemas and are exported as `SHIPPED_BARKS`/`SHIPPED_CUES`; one dispatcher
  subscribes to the executor's reaction beats and calls `playBark`/`playCue`; the content
  validator's warnings about unknown `bark.`/`cue.` ids drop to zero, and a bark pointing at an
  unloaded asset still plays as D-752's logged silence.
- **Owned paths:** `packages/content/json/barks/*.json` (new — two students' panic and laugh lines,
  a monitor shout, a PA cue), `packages/content/json/cues/*.json` (new — the cue ids the pranks
  name), `packages/content/schemas/bark.schema.json`, `cue.schema.json` (new),
  `packages/content/src/index.ts` (exports + registration), `packages/content/json/manifest.json`
  only if D-752's manifest-kind decision needs a row, `packages/game-core/src/audio-dispatch/**`
  (new dispatcher), `apps/web/src/boot.ts` (wire it),
  `packages/game-core/src/audio-dispatch/dispatch.test.ts` (new, colocated), and the
  validator's fixture for the two records.
- **Satisfies:** ALIVE-5's audio half with real content; D-753; **Q1/Q2 defaults**.
- **Exit gate:** `pnpm content:validate` — barks and cues validate, prank cross-references resolve,
  zero warnings for `bark.`/`cue.` ids. `pnpm test` — a successful `prank.pull_my_finger` produces
  exactly one `playBark` for `bark.student_laugh` and one `playCue` for `cue.cartoon_fart` through
  a `MockAudio` spy, in beat order; a prank whose bark is missing still succeeds with one log line.
  Manual: the first click unlocks audio; the cue plays if bytes exist and the console is quiet when
  they do not.

**Sub-wave 4C exit:** a complete traversal of ALIVE-1 with sound — and an honest silence when the
asset set is empty. Both are acceptable; the line between them is a recorded fact, not a feeling.

## 5. Gate matrix

Per-packet gates are above. This is the wave-level set a reviewer can run once, in one shell, and
expect to hold after order 9. Every row is a command whose real output goes in the final packet's
verification record and the PR body; a row that cannot run here is **not run** with the reason.

---

| # | Command | Proves | Where it can fail on this machine |
|---|---|---|---|
| G1 | `pnpm typecheck` | every package, plus `tsconfig.tests.json` | — |
| G2 | `pnpm lint` | the repo's own rules (no `three` outside render-three, no `any`) | — |
| G3 | `pnpm test` | unit suites, including all nine packets' new tests | — |
| G4 | `pnpm test:integration` | the shell: prompt, overlay segments, score, crowd count, authority state | — |
| G5 | `pnpm content:validate` | zones (with `patrol`), pranks (resolved ids), barks, cues | — |
| G6 | `pnpm assets:validate` | the manifest, including `assets/audio/manifest.json` if it lands | **not run** if Q2's path is unsettled |
| G7 | `pnpm build` | production bundle, audio adapter included | — |
| G8 | `pnpm test:e2e` | the browser: press E, see the prompt and the VFX marker, see the score | **may be not run** if Playwright's browsers are not downloadable offline — say so |
| G9 | `pnpm docker:build` | the container image still builds | **not run** when Docker is absent |
| G10 | manual `pnpm dev` | ALIVE-1 … ALIVE-5 in one sitting | human-attested; the agent records what it saw and flags screenshots as missing |

The wave is "done" when G1–G5 and G7 are green **and** the G10 sitting shows all five. G8/G9 being
red or absent does not stop a PR from shipping; it stops the claim that it is *verified*.

---

## 6. Handoff

### From Wave 3 into this one

`../ws3/01_sequence.md` §6 named these open ends; this wave is their plan of record.

| WS3 handoff item | Where it lands |
|---|---|
| "The prank executor exists and nothing calls it" | orders 1–2 (`INT-001`, `PRNK-002`) |
| "Crowd content validates and nobody animates it" | order 4 (`CRWD-001`) |
| "Audio is a stub and the gate is a promise" | orders 8–9 (`AUD-001`, `BARK-001`) |
| "The hall monitor is content, not a patrol" | order 6 (`AUTH-001`) |
| "Characters are pose-buffer statues" | order 5 (`ANIM-001`) |

### Out of Wave 4 into Wave 5

1. **Zone traversal** — the save's zone never changes at runtime; the north entrance's 12-student
   `boot` crowd is authored and unplayed. `WRLD` packet.
2. **Catch and BUSTED** — `AUTH-001` patrols but cannot catch; identification, the grab, respawn and
   the `busted` cutscene are one packet and it is not in this wave (D-748).
3. **Crowd physics** — push, collision and pathfinding around props (Q3's open half).
4. **Prop meshes** — `modelRef` is unused; every silhouette in `ENVD-001` is a primitive (D-750).
5. **Real barks** — the records exist, the bytes do not; the voice-lab question (Q1) is the
   unblocking decision, not the dispatcher.
6. **Score beyond the chip** — persistence, multipliers and BUSTED penalties wait for a canon
   decision; `SCI-001` deliberately stops at "a number that only goes up".

---

## 7. Risks that can sink the wave (and the mitigation each packet carries)

| Risk | Why it bites | Mitigation in the plan |
|---|---|---|
| **Prompt regressions the HUD cannot see** | `HUD_PROMPT_TTL_MS` is the only cancel; a prompt that lingers after walking away looks broken | `INT-001` re-emits only on target change and re-emits the empty state on leaving; the `interaction.cleared` request in `02_change_requests.md` is filed, with TTL as the documented fallback |
| **Crowd jitter or teleporting** | route interpolation is where every crowd system dies | D-749: straight segments, fixed speed, terminal-waypoint despawn; position assertions in `pnpm test` |
| **Animation NaN at zero speed** | the divide-by-speed bug | the exit gate names it explicitly |
| **Audio autoplay warnings in CI e2e** | a suspended context and a Playwright page have no gesture | the gate is a *user* event; the e2e test clicks first and asserts `running` second, and audio is never required for an ALIVE line |
| **Missing bark bytes argued as broken** | D-752 makes silence a success | `BARK-001`'s PR body states plainly which ids have bytes and which do not, in a table |
| **Content schema change breaks other zones** | `patrol` is a new block | the block is optional, `pnpm content:validate` runs on every zone, old records validate unchanged |
| **A packet grows a second visible change** | the PR template's one-packet rule | D-754's first corollary and the out-of-scope list in each packet body |
| **Shell integration in this environment** | `gh` and tokens are absent, so an agent cannot open a PR | AGENTS §1's known gap: push the branch, hand over the compare link and the filled body |

---

## 8. Packet status board

`PACKETS.md` is the tracker of record, and no Wave 4 packet ID was reserved there before this plan.
Merging this plan writes the nine rows below into it, each pointing back at `../packets/`; this
table is the booking that file repeats.

| Order | Packet | Sub-wave | ALIVE | Docs |
|---|---|---|---|---|
| 1 | `INT-001` | 4A | 1 | `../packets/INT-001.md` |
| 2 | `PRNK-002` | 4A | 1 | `../packets/PRNK-002.md` |
| 3 | `SCI-001` | 4A | 1 | `../packets/SCI-001.md` |
| 4 | `CRWD-001` | 4B | 2 | `../packets/CRWD-001.md` |
| 5 | `ANIM-001` | 4B | 4 | `../packets/ANIM-001.md` |
| 6 | `AUTH-001` | 4B | 3 | `../packets/AUTH-001.md` |
| 7 | `ENVD-001` | 4B | 5 | `../packets/ENVD-001.md` |
| 8 | `AUD-001` | 4C | 5 | `../packets/AUD-001.md` |
| 9 | `BARK-001` | 4C | 5 | `../packets/BARK-001.md` |

A new packet in this wave needs a row here, a decision id if it adds one, and an ALIVE line it
serves. A packet with none of the three is not Wave 4's.

