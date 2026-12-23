# Workflow 4 — decisions D-740 … D-755

Decisions this wave introduces, the canonical rules it re-asserts, and the three questions the
human still owns. Every packet cites these by id; a packet that needs a decision not listed here
files it in its PR body under "Notes / open questions" (08:388) rather than inventing one.

Numbering: the previous band is Wave 3's **D-720 … D-739** (`../ws3/00_decisions.md`); this band
runs **contiguous from D-740**. Nothing here re-numbers a Wave 3 decision or amends a spec —
where a spec needs a change, that is a request in `02_change_requests.md`, never an edit to
`docs/context/**` (08:417).

---

## 1. The loop: prompt, prank, score

### D-740 — The interaction prompt has one publisher, and it is a system, not the HUD

`interaction.prompted` is published by `game-core`'s interaction system (`INT-001`) on the shared
bus. The HUD keeps being a consumer that renders `prompt` verbatim and expires it on
`HUD_PROMPT_TTL_MS`; the shell (`apps/web`) only constructs the system and passes it the player and
the content records. No second publisher may exist: `INT-001` owns the "is there something to
press" question for the same reason `PLY-002` owns the character controller — the loop's inputs
come from one place or the last writer wins.

*Why:* 07:149 lists `interaction.prompted` and `prank.triggered` as key event groups but names no
producer, and the HUD has been the only consumer since ARCH-001; the integration test's hand-rolled emit
(`test/hud-mirrors-game-events.test.ts:388`) was a stand-in for exactly this system.

### D-741 — Reach is a radius around the player and a facing test, both in `game-core`

An interactable becomes the prompt target when (a) its content record's prop is where the entity is,
(b) the horizontal distance from the player capsule to the prop's placement is within **1.8 m**,
and (c) the player's facing dot the direction to the prop is **≥ 0.35**. No raycast, no physics
overlap query, no per-frame allocation: the candidate set is the handful of prop entities in the
active zone whose records are `interactable: true`, carry a `requiredVerb`, and whose
`hooks.on_interact` names a prank the executor has registered. In the shipped hallway pack that is
exactly **one** prop — `prop.fire_alarm.basic` (`hooks.on_interact: "prank.fire_alarm"`). The pack's
other eleven interactables name `prank.locker_open`, `zone.enter('…')` or `audio.*`, and each is
logged once at boot as `interaction.hook_unavailable: <prop id> → <hook>` and never prompted: a gap
reported out loud, not a prompt that does nothing. The constants live in
`packages/game-core/src/interaction/tuning.ts` and are the only place a number like 1.8 appears.

*Why:* a radius+facing test is testable without a physics world, works on the mock backend, and is
the same shape the canon's "walk up to a thing and press E" assumes. A raycast would make the
prompt depend on collider coverage that `WRLD-001` only ever claimed for props, not players.

### D-742 — The prompt's copy is authored content, and its identity is the prop

`interaction.prompted.payload` carries `contentId` = the prop record id (`prop.fire_alarm.basic`),
`targetId` = the placed entity id, and `prompt` = `` `${requiredVerb} — ${displayName}` `` built from
the record's own `requiredVerb` and `displayName` — `"E"` and `"Fire Alarm Pull Station"` for the
hallway's station (`packages/content/json/props/hallway_north_1.json`). Props live in their zone's
pack file, not in a per-prop file; prompts have no string literals in code beyond the separator.
When two interactables are in reach, the nearer wins, and an exact tie is broken by record id order
so the answer is deterministic. Which prank the prop starts is the record's `hooks.on_interact`
(D-745), never a node name or a tag.

### D-743 — `interact` starts a prank, and a refusal is visible, never an exception

The `interact` edge (`InputAction`, `packages/shared/src/input.ts:18`) on an edge-triggered latch
calls the active target's prank through `PrankExecutor.start(prankId, { position, propId, verb })`:
`position` is the interacting prop's position, `propId` its record id and `verb` its `requiredVerb` —
the fields the executor already reads (`packages/game-core/src/pranks/executor.ts:91-115`). `start()`
is synchronous and returns `PrankStartResult`; `{ ok: false, refusal }` carries one of
`already_active`, `wrong_verb`, `not_in_range`, `zone_not_allowed`, `cooldown`, and that result is
rendered as a HUD-safe notice and logged once — none of the five throws and none silently returns.
An unregistered prank id is a different failure and is covered by D-745.

### D-744 — A prank's visible effect is the renderer's VFX ledger, at the prop

The only visible sink for `prank.effect` in this wave is the renderer: `PRNK-002` passes the
record's `vfx` ids on the `effect` stage into the frame's VFX request list, and `@rbr2/render-three`
draws the pooled stand-in markers it already has (`packages/render-three/src/vfx-ledger.ts:56`),
expiring them after `VFX_TTL_TICKS` and dropping at budget with the ledger's own accounting. The
entries carry no `attachTo` honouring yet: the marker stands at the prop's position. That limitation
is written into the packet and the PR body rather than papered over with a fake attach.

### D-745 — Prank content is registered, and an unregistered prank cannot fire

`@rbr2/content` gains `SHIPPED_PRANKS` (the two validated records) alongside the existing
`SHIPPED_ZONES`/`PROPS`/`CHARACTERS`/`CUTSCENES` exports, and `boot()` registers every record with
`executor.register(record)` — which throws on a duplicate id, because one record per prank id is a
canon rule (04:67). The prompt offers an interaction only when `executor.definition(...)` resolves the
prop's `hooks.on_interact`; `start()` on an id that was never registered throws `RangeError`
(`executor.ts:352-356`), so that authoring error is caught by `INT-001`'s unit test and the content
validator's cross-reference pass, not by a player. No prank id is hard-coded in a system, and adding
a third prank is a JSON file plus a row in the export — not a code change.

### D-746 — The score is a sink with one writer, and the HUD is the only display

`SCI-001` adds the smallest possible score: a number that starts at zero, rises by the points the
executor's react stage reports (`executor.ts:272` already calls `score.award(definition.points.base,
definition.id)`), and is published on the shared bus as the existing `score.awarded` payload
(`{ points, reason, total }`, `packages/shared/src/events.ts:67`). It lives in `game-core` beside
heat, exposes `value()`/`add()` for tests, and adds no storage, no persistence and no per-prank
multipliers — `points.bonus` stays unpaid, as the records themselves say. The HUD already renders the
score chip; it gets a producer, not a redesign. BUSTED-triggered score changes are out of scope until
`AUTH-001` can actually catch anyone.
---

## 2. The world: crowd, authority, dressing

### D-747 — The patrol route is content; the machine is not told how to walk it

An authority's route comes from the zone record, not from a constant in code. `AUTH-001` adds a
`patrol` block to the zone schema and the one hallway record it needs — waypoints in zone space,
a speed and a wait — and `zone.hallway_north_1.json` gains the hall monitor's two-way loop along
the north corridor. The state machine receives the route as data and walks it in `idle`/`patrol`;
it does not know about doors, lockers or the player's spawn. If the human decides to keep the
schema untouched, the packet falls back to a route in its own content file and says so in the PR
body — but the default is a schema field, because a route baked into TypeScript is a second source
of world truth and `WRLD-002` already ruled those out for zones.

*Why:* zones carry the world's layout as data (`json/zones/*.json`, 05), and CORE-002's machine is a
decision engine, not a route. A content-owned route is also validated by the same
`zone.schema.json` gate as the rest of the zone.

### D-748 — The authority is kinematic and render-only in this wave

`AUTH-001` registers exactly one authority entity — `char.generic_hall_monitor` at the zone's
authority placement — and moves it on the fixed loop at the route's authored speed. It has **no
Rapier body**, no collision with the player and no push, because a solid patrol that cannot catch
anyone is a promise the wave cannot keep. The renderer draws it like any character; the overlay
names its state (`authorities: 1 patrol · …`). A collider and the catch sequence are `AUTH-002`'s
problem and are flagged as such, not faked here.

### D-749 — The crowd is spawned up to target, walks authored routes, and despawns

`CRWD-001` reads the active zone's `crowd` block and fills it to `targetCount` with student
entities walking the authored `routes` polyline — the schema's `routes` is one array of waypoints
(`zone.schema.json:54-64`), not a list of routes. To make the hallway alive on the first frame:

- the first **two** students start at `t = 0` and walk from the polyline's first waypoint;
- the rest start staggered evenly across `arrivalWindowSeconds / targetCount`, so the hallway fills
  rather than popping;
- each walks the polyline linearly (straight segments between waypoints, constant authored speed),
  turning to face the next waypoint, and **despawns at the polyline's last waypoint** — then
  respawns at the first waypoint only if the zone is still active and the target is still unmet;
- `priority` is read and the schema's two values are honoured: `boot` fills immediately, `normal`
  uses the stagger.

They are render-only: no physics body, no player collision, no interaction. The overlay reports
`crowd: <live> of <target>`. Crowd *navigation around props* is explicitly not built — routes are
straight lines, and a prop in the way is a route-authoring bug the validator cannot see yet (a risk
in `01_sequence.md`).

### D-750 — Dressing is per-`kind` primitives; no model, no new schema field

`ENVD-001` gives each prop `kind` a silhouette built from primitives in `@rbr2/render-three`:
locker rows become door leaves with gaps, doors get a frame and a leaf, notice boards a face with
pinned cards, the PA speaker a cone on a bracket, desks a top and four legs plus a stash. The
palette is keyed by `kind` so the hall reads as a school, and 06's contrast rules (the `#RRGGBB`
vocabulary and the legibility floor) are honoured. `modelRef` stays unused; this is still a
blockout, just a legible one, and whether a silhouette gets a highlight affordance comes from the
record's `interaction` — the prompt (D-742) is the actual affordance.

*Why:* assets are not in this wave (WS2 **D3** and the manifest have no prop meshes) and a schema
change would need a content validator update and a new asset pipeline for one hallway. Primitives
are the honest blockout the canon already calls for.

---

## 3. Motion and sound

### D-751 — Animation is procedural and render-side, on the rig's own nodes

`ANIM-001` rotates the binder's nodes from the motion the pose already carries: leg swing and
counter-swing from planar speed, torso pitch from acceleration and turn rate, head yaw from the
delta between heading and camera for the player and between heading and gaze target for NPCs, arm
swing opposite the legs. Amplitudes and frequencies are one tuning table; `blink`/`mouth_open`
morphs are named hooks that stay closed until a packet that owns them lands. There is no
`AnimationMixer`, no clip asset and no new glb: WS2 **D3**'s rigid hierarchy is the whole animation
system this wave has, and it reads as walking because the joints are real.

### D-752 — Audio unlocks on the first gesture, and missing sounds are silent

`AUD-001` implements `IAudio` in `@rbr2/audio` over the browser's WebAudio graph, one `GainNode`
per bus from `AUDIO_BUSES`, and a context that stays suspended until the first user gesture
(pointer/keydown) — the gate `boot.ts` already records as deferred. Boot then prints the gate's
real answer. The rule for a missing asset is: `playBark`/`playCue` for an id the manifest cannot
resolve **logs once** through `reportDegradation`, resolves to a completed promise and never
throws. That is the honest silence a school with no recorded audio deserves; the moment bytes land
under the existing manifest shape, the same call plays them.

### D-753 — Barks and cues are records, and dispatch is one place

`BARK-001` adds `json/barks/*.json` and `json/cues/*.json` with their schemas, exports
`SHIPPED_BARKS`/`SHIPPED_CUES`, and wires the prank executor's `npcReactionIds` and `audioCueIds`
into a single dispatcher that calls `playBark`/`playCue`. The prank records start resolving their
ids instead of warning about them; a bark that names a missing record is the D-752 silence. Barks
are authored copy with a speaker (an NPC entity id) and a cue id; the dispatcher is the only code
that turns a content id into an audio call.

---

## 4. Ordering and honesty

### D-754 — Visible wins first: 4A before 4B before 4C, no exceptions

If any packet in a later sub-wave would be required for an earlier one to be *visible*, the plan is
wrong and the later packet moves up or the earlier one shrinks. Concretely: no crowd animation is
allowed to be a prerequisite for the prompt (4A), no bark is a prerequisite for a prank being
watchable (4A), and no dressing is a prerequisite for the crowd being countable (4B). This is the
canon's "make it visible" rule stated as a sequencing constraint, and it is why `01_sequence.md`
puts the interaction system in front of the crowd: a hallway with six statues still fails ALIVE-1.

### D-755 — A gate that was not run is reported as not run

Every packet's Definition of Done names the commands it can and cannot run on this machine. The
`docker`-bound gates (container smoke) and the screenshot/video evidence (08:178, which an agent
cannot attach) are listed as **not run** with the reason, in the packet body and in the PR body.
"Pass" is reserved for output observed in this tree.

---

## 5. Canonical rules this wave does not re-decide

| Rule | Where | What it pins here |
|---|---|---|
| **D-401 / D-406 / D-409 / D-410** | `04_PRANKS_AND_STUNTS.md:7-16`, `09_ACCEPTANCE_AND_RISKS.md:34-36` | Prank flow, targeting, severity tier, heat deltas and points come from JSON; `PRNK-002`/`SCI-001` only carry them. |
| **07:27, 07:102, 07:141-142** | `07_TECH_ARCHITECTURE.md` | Fixed loop ticks before render; render interpolates; a system never reads another system's private state. |
| **05:59** | `05_CONTENT_AND_SCHOOL_MAP.md` | The crowd is a zone's authored ambient population — counts and routes are zone records, not a new system; routes are straight segments. |
| **D-304/D-305/D-307** | `03_CORE_LOOP.md` | Suspicion from noise and sight, catch/BUSTED beside the shared union; `AUTH-001` drives the existing machine. |
| **WS3 D-726 / D-732** | `../ws3/00_decisions.md:81,150` | Default framing is data and the follow spring is render-side, damping toward a sim-owned pose — the same read-only rule lets `ANIM-001` derive motion without owning it. Nothing in 4B touches the camera. |
| **WS2 D3** | `../ws2/README.md` | Character glb v1 is a rigid hierarchy with no animation tracks — `ANIM-001`'s starting point. |
| **07 'Package dependency rules' (07:68-80)** | `07_TECH_ARCHITECTURE.md` | `@rbr2/shared` is importable everywhere; `three` only in `@rbr2/render-three`; `@rbr2/content` depends on nothing. |
| **06:225-238 'VFX rules'** | `06_AUDIO_AND_VISUAL_STYLE.md` | Markers are pooled, short-lived and readable, and they live inside the ledger's budget — never unaccounted for. |
| **06:140** | `06_AUDIO_AND_VISUAL_STYLE.md` | The notebook skin never costs heat, score or the interaction prompt its contrast; the prompt is a promise, not decoration. |
| **08:417** | `08_AGENT_WORKFLOW.md` | `docs/context/**` is read-only for agents; spec changes are requests. |

---

## 6. What the human still owns (defaults the plan is wired to)

Three questions came out of the audit that this plan cannot answer from the tree alone. Each has a
**provisional default** the packets are written against; any of them can be overruled before the
packet that depends on it starts. They are flagged, not decided, per 08:388.

### Q1 — What is the `mumble-voice-lab` interface?

Nothing in this repository names `mumble-voice-lab`: no package, no script, no manifest entry, no
comment. It is either an offline tool that produces clips or a service with an HTTP interface, and
the two imply different work orders.

- **Provisional default (D-752/D-753):** barks are **offline-produced assets**, committed under the
  existing manifest shape as `bark.*` files and decoded by `@rbr2/audio` from the Vite public dir.
  No network service, no runtime integration, no credentials.
- **What changes if it is a service:** `AUD-001` gains a streaming/caching client and a failure
  path that is *not* a silent log (a dead service must degrade visibly), and the voice lab gets a
  workstream row. That is a bigger packet; say so before 4C starts.
- **Question:** does the lab export files into `apps/web/public/assets/audio/`, or does it serve
  them at runtime?

### Q2 — How do bark clips reach the browser?

The tree has no `assets/audio/` directory and no audio bytes at all: the manifest convention is
per-tree (`assets/**/manifest.json` with `{ id, path }` entries, and an id pattern that already knows
`bark.`/`cue.`), while `assets:sync` / `assets:link` mirror exactly one committed subtree,
`assets/characters`. The audit's default extends that same shape to audio.

- **Provisional default (D-752):** clips are static files under `apps/web/public/assets/audio/`
  (OGG preferred, MP3 accepted), listed in an `assets/audio/manifest.json` that validates under the
  existing convention with no new schema field, served by Vite in dev and the static host in prod;
  `IAudio` decodes with WebAudio. No streaming, no codec negotiation. Sync-verb coverage for that
  tree is CR-4-3.
- **Question:** is that path acceptable, or does audio need a CDN with signed URLs (which would
  change `IAudio`'s failure path and how the audio tree is laid out)?

### Q3 — How big is the crowd, and does it navigate?

The hallway record asks for 6 students over 600 s; the north-entrance record asks for 12 over 300 s
with `priority: "boot"`. The live boot zone is the hallway (README §baseline), so the plan targets
6 first. Two things it does **not** assume:

- **Size:** if the human wants the north entrance's 12 during this pass, `CRWD-001` must read
  `priority` and a separate `WRLD` packet must make the north entrance the live zone — not just a
  bigger number. The plan defaults to **6 in the live zone**, 12 left as content for a later zone
  packet.
- **Navigation:** routes are straight segments with no obstacle avoidance and no player collision
  (D-748/D-749). If the crowd must *push* Roger or walk around lockers, that is a physics-owned
  packet and neither `CRWD-001` nor `AUTH-001` can absorb it without shrinking the rest of 4B.
- **Question:** is 6 render-only students walking the one authored three-waypoint polyline
  acceptable for "alive", or does the crowd need to block the player this wave?

