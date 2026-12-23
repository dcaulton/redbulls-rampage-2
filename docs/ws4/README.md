# Workflow 4 — Make it alive: a crowd, a prank on screen, a hall monitor, and a school that moves

Planning directory for the fourth build workflow. Read `00_decisions.md` first: every D-74x/75x
referenced by a packet is defined there. Then `01_sequence.md` for the build order and the gates.
Packet bodies live in `../packets/` as always — this directory holds the plan, the decisions and the
verification contract, not the work orders.

- **Date**: 2026-12-23.
- **Specs**: `docs/context/01_CANON_WORLD.md` (the school and its canon), `02_CHARACTERS.md`
  (D-2xx, characters), `03_CORE_LOOP.md` (D-3xx, heat and authorities), `04_PRANKS_AND_STUNTS.md`
  (D-4xx, pranks and score), `05_CONTENT_AND_SCHOOL_MAP.md` (D-5xx, zones and crowds),
  `06_AUDIO_AND_VISUAL_STYLE.md` (D-6xx, characters, VFX, audio), `07_TECH_ARCHITECTURE.md`
  (D-7xx, packages and the event bus), `08_AGENT_WORKFLOW.md`, `09_ACCEPTANCE_AND_RISKS.md`.
- **Wave 3** (`../ws3/`) ended with Roger on screen and contained. Its own §6 handoff names the
  first three items of this wave: the prank executor with nothing to aim at, crowd movement with
  `crowd` content that stays unanimated data, and audio. Wave 4 picks those up and does not
  re-open containment or the camera.
- **Baseline**: `main` at `1ef0e30` (PR #51, `CUT-002` merged, 2026-12-23). The live boot zone of
  that tree is `zone.hallway_north_1`, because `bootActiveZones` gives weight 1 to the first zone in
  the pack (`apps/web/src/renderer-setup.ts:83-95`, and `SHIPPED_ZONES` lists the hallway pack
  first, `packages/content/src/index.ts:222-225`) whenever the save names no zone.

---

## 1. What "alive" means here

**ALIVE-1 … ALIVE-5** — the only acceptance this workflow is judged on. A reviewer with a keyboard
and one browser tab can:

| # | Gate | Canonical | What proves it |
|---|---|---|---|
| ALIVE-1 | **A prank you can see and score.** Standing in front of the hallway fire alarm, the HUD offers `E — Fire Alarm Pull Station`; pressing it runs the five stages; a marker appears at the alarm; heat rises; the HUD calls the prank out on the `react` beat; the score popup shows the points. Every value comes from `json/pranks/*.json`. | 04:7-16 (D-401/D-406/D-409/D-410), 09:105-113 | `INT-001` + `PRNK-002` + `SCI-001` |
| ALIVE-2 | **A hallway with a crowd.** Six student NPCs are in the north hallway at boot, walking the one authored three-waypoint polyline and facing where they walk; each despawns at the end of the polyline; the overlay says `crowd: 6 of 6`. | 05:59 (north entrance's ambient crowd), D-749 | `CRWD-001` |
| ALIVE-3 | **The hall monitor patrols.** `char.generic_hall_monitor` is on screen walking the route its zone record names, follows Roger with its gaze, and its state is named on the overlay. | 03:10-13 (D-304/D-305/D-307), 09:32 | `AUTH-001` |
| ALIVE-4 | **Characters that move like characters.** Roger and every NPC play a procedural walk and idle — legs swing from the speed actually travelled, the torso leans into the turn, the head tracks the heading — on the same rig the glb already carries. No clip asset, no `AnimationMixer`. | 06:151-167, 06:88, WS2 **D3** | `ANIM-001` |
| ALIVE-5 | **It is audible and it is dressed.** The audio graph unlocks on the first gesture; a prank's cue and bark ids are dispatched through `IAudio` and a missing asset is a logged silence, never a throw; the hallway's lockers, boards and speakers read as lockers, boards and speakers rather than anonymous boxes. | 06:298-323 (voice and bark plan), 06:225-238 (VFX rules), 06:246 (palette) | `AUD-001` + `BARK-001` + `ENVD-001` |

Everything in `../packets/` with a Wave 4 status exists to satisfy one of those five lines. A packet
that serves none of them is not in this wave.

---

## 2. What the audit says is actually in the way

Five gaps, each confirmed against the tree on 2026-12-23. Line numbers drift; the file names do not.

**2.1 — The prompt contract exists at both ends and has no middle.**
`interaction.prompted` is declared with its payload in `packages/shared/src/events.ts:53`; the HUD
consumes it, shows `prompt` verbatim and expires it after `HUD_PROMPT_TTL_MS`
(`packages/ui/src/hud-state.ts:228-240`); and the integration test hand-emits it because no producer
exists (`test/hud-mirrors-game-events.test.ts:22-24, 388`). The `interact` action has been in
`InputAction` since `ARCH-001` (`packages/shared/src/input.ts:18`) and is bound and sampled by
`INP-001`'s adapter, but nothing reads it: no module in `packages/game-core` and nothing in
`apps/web` names an interactable, and `boot.ts` prints `authorities: null, score: null` in a block
whose own comment reserves those two slots for this wave (`apps/web/src/boot.ts:1186-1189`).
A prank cannot start because there is nobody to ask.

**2.2 — The prank data is live and nothing constructs the executor.**
`json/pranks/fire_alarm.json` and `json/pranks/pull_my_finger.json` are validated records carrying
five-stage flows, heat, points, `requiredProps`, `npcReactionIds`, `audioCueIds` and `animationIds`
— and the ids they name (`cue.*`, `vfx.*`, `bark.*`) own no record anywhere, which the content
validator reports as warnings rather than errors. `createPrankExecutor` is exported from
`@rbr2/game-core` and has no caller (`docs/STATE_OF_THE_GAME.md:73`), `SHIPPED_PRANKS` is not
exported by `@rbr2/content` (only cutscenes, zones, props and characters are,
`packages/content/src/index.ts:190-243`), and there is no score system, so the executor's
`PrankScorePort` has nothing to hand points to. The renderer's VFX ledger would draw a cue marker
(`packages/render-three/src/vfx-ledger.ts:56`) but receives zero cues today.

**2.3 — Crowd content is data, not a system.**
`zone.hallway_north_1` carries `crowd: { targetCount: 6, arrivalWindowSeconds: 600, priority:
"normal", routes: [{...z:14}, {...z:30}, {...z:48}] }` (`json/zones/hallway_north_1.json:35-44`) —
one polyline of three waypoints, not a list of routes — and `zone.north_entrance` carries the
12-student `"boot"` version; `zone.schema.json` validates both. `packages/**` contains no crowd
type, no spawner and no follower (`grep -rn CrowdSystem packages` is empty; the word `crowd` appears
only in renderer comments), and the only placed characters are render-only entities `boot.ts`
constructs from content — the hall monitor stands still because no system ever moves it.

**2.4 — The characters are statues.**
`placedCharacterEntities` (`apps/web/src/renderer-setup.ts`) creates render-only NPC entities, and
`PoseBuffer` interpolates a transform and nothing else (`packages/render-three/src/pose-buffer.ts:118`).
The glb's node names are the closed binder vocabulary — `hips`, `torso`, `head`, `arm_upper_l/r`,
`arm_lower_l/r`, `leg_upper_l/r`, `foot_l/r` plus the four `attach_*` nodes
(`apps/web/public/assets/characters/generic_hall_monitor/..._binder.json`) — so a procedural pass
has real joints to rotate, while clip playback has nothing to play: WS2 **D3** fixed v1 as a rigid
part hierarchy with no animation tracks, and `tools/content-validate` asserts the 33
`animationClips` entries are name-keyed metadata only.

**2.5 — The audio package is 18 lines and the gate says so at boot.**
`packages/audio/src/index.ts` is a package name plus `AUDIO_BUSES`; `IAudio`
(`packages/shared/src/audio.ts:42`) and `MockAudio` exist; `boot()` records `audio-gate: not
implemented; deferred to first user gesture` (`apps/web/src/boot.ts:488-489`). The asset-manifest
convention already accepts `bark.`/`cue.` ids (`tools/asset-manifest/src/manifest.ts:44`), but no
`assets/audio/**/manifest.json` exists, `assets:sync`/`assets:link` mirror exactly one subtree —
`assets/characters` (`tools/asset-manifest/src/sync.ts:1-12`) — and no `.ogg`/`.mp3`/`.wav` file is
committed anywhere, so there are no bytes to decode at any path. The barks the prank records name
(`bark.student_panic`, `bark.student_laugh`) have neither a content record nor a schema to hold one.

---

## 3. The wave, at a glance

Three sub-waves, in this order: the loop that makes a prank *visible* has to exist before anything
is worth animating, and animation has to exist before barks are worth hearing. See
`01_sequence.md` for the build order within each sub-wave; that file is authoritative.

| Sub-wave | Packets (build order per `01_sequence.md`) | Satisfies |
|---|---|---|
| **4A — The loop you can see** (orders 1–3) | `INT-001` the interaction prompt authority (nearest interactable, `interaction.prompted`, `interact` edge → prank start) · `PRNK-002` the executor in the world (content registration, VFX sink, heat, callout) · `SCI-001` the smallest score system (executor's points become `score.awarded`) | ALIVE-1 |
| **4B — Characters that move** (orders 4–7) | `CRWD-001` the crowd spawner/follower (zone `crowd` → walking student entities, despawn, overlay count) · `ANIM-001` procedural locomotion on the rig's own nodes · `AUTH-001` one authority entity, its patrol route from content, on the loop and on the overlay · `ENVD-001` per-`kind` prop silhouettes so dressing reads | ALIVE-2, ALIVE-3, ALIVE-4, ALIVE-5 (dressing) |
| **4C — Sound, honestly** (orders 8–9) | `AUD-001` `@rbr2/audio` implements `IAudio` (buses, gain, the gesture gate) and boot prints the gate's real answer · `BARK-001` `bark.*` / `cue.*` records plus the dispatch that turns a prank's ids into `playBark` / `playCue` calls, silent and logged while assets are missing | ALIVE-5 (audio) |

`01_sequence.md` §§2–4 fix the order and the per-sub-wave exit gates; this table only shows which
ALIVE line each sub-wave buys. Where the two have ever disagreed, the sequence wins — see
**D-754**.

**Not in Wave 4.** Zone streaming and traversal (the save's `currentZoneId` never changes because
nothing calls `setCurrentZone` across a boundary), the cafeteria and every canon zone without a
record, prop *mesh* assets (`prop.schema.json` has no model field; `ENVD-001` stays primitive),
BUSTED catch-and-respawn (`AUTH-001` stops at `chase` because identification, respawn and a
`busted` cutscene are their own packets), crowd pathfinding around colliders and crowd-vs-player
collision (render-only this wave, D-748/D-749), cel-shading, the minimap, and any new character
model.

---

## 4. Files in this directory

| File | Content |
|---|---|
| `README.md` | This file — the definition of alive, the blockers, the wave map. |
| `00_decisions.md` | **D-740 … D-755.** Canonical decisions this wave adds, the D-1xx/D-2xx/D-3xx/D-6xx rules it re-asserts, and the three questions the human still owns with the defaults the plan is wired to. |
| `01_sequence.md` | Sub-wave build order, per-sub-wave exit gates, verification commands, risks, handoff list. |
| `02_change_requests.md` | The shared-interface, context and content asks this wave files rather than edits, each with evidence and proposed text. |

The packets are the work orders and carry their own acceptance tests; this directory decides
*what good looks like* and *in which order*, and it is the place a dispute gets settled.

---

## 5. Canonical decisions this wave honours (not invented here)

- **D-401 / D-406 / D-409 / D-410** — *prank flow, targeting, severity tiers and points belong to
  the data.* `PRNK-002` registers records and wires ports; it does not author a prank, a tier or a
  number. `SCI-001` is a sink, not a scoring design.
- **07:27, 07:102, 07:141-142** — *the simulation runs at a fixed timestep and rendering
  interpolates between steps.* Crowd and authority motion are fixed-loop systems; `ANIM-001` is
  render-side and reads the pose the interpolator already produced.
- **05:59** — *the school's crowds are zones' ambient population, not a system's invention.* The
  three-waypoint polyline in the zone record's `crowd` block is the path this wave follows (straight
  segments, no pathfinding).
- **D-304 / D-305 / D-307** — *suspicion escalates from noise and sight; catch and BUSTED are
  phases beside the shared state union.* `AUTH-001` drives the existing machine; it does not
  invent a new state.
- **07 'Package dependency rules'** — only `@rbr2/shared` is importable everywhere; only
  `@rbr2/render-three` imports `three`; `@rbr2/content` depends on nothing.
- **08:417** — `docs/context/**` is read-only for agents. Everything this wave wants changed in
  the specs goes through `02_change_requests.md` and the PR body.

