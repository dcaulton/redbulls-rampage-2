# Workflow 6 — decisions

Eight decisions, `D-768` … `D-775`. They are recorded here in the order the sequence executes them,
which is the order of the wave's argument: the keycap is not a verb (`D-768`), the manifest's zone is
the first thing a player can check (`D-769`), a spawn point is a plan location and the capsule is what
makes it standable (`D-770`), the outside is a named placeholder and not a diorama (`D-771`), the panel
is a setting (`D-772`), an agent's scratch never enters the tree (`D-773`), prose is corrected against a
line and not against a feeling (`D-774`), and the whole wave is judged by one minute of play (`D-775`).

Every decision names its own falsifier. A falsifier that fires means the recorded rule is wrong, not
that the packet needs an exception. Line numbers are read on `main` at `7bb7db7`.

---

## D-768 — A keycap is not a verb, and the alarm stops being asked to prove it

**The problem.** `PRNK-002`'s finding **F-1** (`PACKETS.md:438`) says the shipped fire-alarm pair cannot
run, and it is right, and the shape of the bug is a category error rather than a typo:

- the prop schema's `requiredVerb` is an **enum of keycaps**, `["E", "F", "G", "Q"]`
  (`packages/content/schemas/prop.schema.json:59`), and the fire-alarm prop carries
  `"requiredVerb": "E"` (`packages/content/json/props/hallway_north_1.json:196`);
- the prank schema's `triggerVerb` is a **verb**, and the fire-alarm prank carries
  `"triggerVerb": "pull"` (`packages/content/json/pranks/fire_alarm.json:9`), which is 04:48's vocabulary;
- the interaction prompt hands the executor the record's `requiredVerb` as `request.verb`
  (`packages/game-core/src/interaction/interaction-prompt-system.ts:152-153`, `:356-360`; that is
  **D-743**'s rule, quoted at `:34`), and the executor refuses any supplied verb that is not the
  definition's `triggerVerb` (`packages/game-core/src/pranks/executor.ts:365-369`).

So the executor is doing the right thing twice: the keycap `E` is not the verb `pull`, and it says so
with `wrong_verb`. The prompt is the thing that lied — not the prop, not the prank, not the executor.

**The evidence that settles it.** The executor's own guard already treats an **absent** verb as legal,
in its own words: *"An absent verb is not a refusal: `triggerVerb` is canon (04:48) but only a caller
that resolves input into a verb can supply one, and the executor must not invent input"*
(`executor.ts:365-368`). The shipped prompt resolves a **key press** into an interaction; it does not
resolve input into a verb, and it has no business owning 04:48's vocabulary.

**The decision.**

`requiredVerb` stays a keycap and stays in the prop pack. `triggerVerb` stays a verb and stays in the
prank pack. The only legitimate author of `request.verb` is a caller that has resolved *input* into a
verb; the interaction prompt is not one, so it stops writing the field. The HUD copy does not move: the
chip still reads `E — Fire Alarm Pull Station` (`D-742`, `promptTextFor` at
`interaction-prompt-system.ts:309`), because the keycap is exactly what a chip is for. The snapshot
still reports the keycap for the same reason. The executor keeps refusing a *supplied* verb that
disagrees, and the fixture that pins `"pull"` keeps pinning it.

Consequences, stated as consequences so nobody has to infer them:

- **No content edit.** The alarm's prop file and prank file are correct today. There is no `"pull"`
  migration, no new `requiredVerb` value, no fourth copy of the verb.
- **No schema edit.** `prop.schema.json`'s enum stays four keycaps.
- **No shared edit.** `PrankStartRequest.verb` is already optional at its own call boundary.
- **`D-743` is superseded**, by this decision, recorded in `docs/packets/PRNK-004.md` with the quote
  above as its reason: the prompt carries `propId` + `position` (`:34`, `:139-141`) and no verb.
- **F-1 at `PACKETS.md:438` is closed** by packet `PRNK-004`'s paperwork, not by a content change.

**Rejected alternatives, each rejected for a reason the repo already recorded.**

1. *Migrate the prop to `"pull"`.* Lawful for one file and ruinous for the vocabulary: the enum is the
   keycap set the HUD reads verbatim (07:131 / D-742), so `pull` would become a keycap and every prop
   would need a verb-shaped key. Rejected.
2. *Migrate the prank to `"E"`.* Makes 04:48's `triggerVerb` depend on the keyboard, which is exactly
   what the executor's comment says it must not do. Rejected.
3. *Give the prop a `triggerVerb` copy.* Two records for one flow, a validator rule to keep them equal,
   and a drift bug waiting for the first person who edits one. Rejected.
4. *A keycap→verb table inside the executor.* Puts `KeyboardEvent.code` knowledge into the pranks
   subsystem, which D-737 put in `packages/input` precisely so it would not be anywhere else. Rejected.

**Falsifier.** Press `E` at the alarm after `PRNK-004` and read `wrong_verb` in the prompt snapshot:
the rule is wrong, and F-1 was a content bug after all.

---

## D-769 — The manifest's zone is the school's claim, and the claim is what boots

**The problem.** `packages/content/json/manifest.json:3` says `"bootZoneId": "zone.north_entrance"`.
The validator accepts the string (the manifest schema, read in `packages/content/src/validate.ts`), the
overlay never mentions it, and the game does not read it: `boot()` builds the zone list and hands
`bootActiveZones` the **save's** zone (`apps/web/src/boot.ts:887`);
`packages/render-three/src/renderer-setup.ts` awards weight 1 to a matching saved zone (its own doc
says so) and `:98-101` describes the frame that follows. A first run has no saved zone, so the first
element of `SHIPPED_ZONES` wins — the hallway, because `packages/content/src/index.ts:247-250`
concatenates the hallway's pack before the entrance's. A new school opens in the hallway while
`manifest.json` and `README.md` both describe an arrival at the north doors.

**The evidence that settles it.** Three independent records already say where a new session starts: the
manifest (`bootZoneId`), the zone pack's `fresh_session` spawn (schema
`packages/content/schemas/zone.schema.json:48-49` — *"At most one zone across the whole pack may claim
fresh_session (03 D-301)"*, claimed by `north_entrance` at
`packages/content/json/zones/north_entrance.json:20-27`), and the save (`progress.currentZoneId`,
written by the save adapter and printed by boot's `save-loaded` line). Only the save is read. And a
`DEFAULT_BOOT_ZONE_ID` already exists in the renderer-setup seam as a literal that sources nothing from
the pack.

**The decision.** One resolver, four inputs, one order, written where it can be unit-tested:

```
saved progress.currentZoneId        (continuity — the player was there)
  ?? manifest.bootZoneId            (the school's claim)
    ?? zone owning fresh_session    (03 D-301 — where a new game starts is content's fact)
      ?? first zone in pack order   (the current accident, promoted to a named last resort)
```

The resolver lives in `apps/web`, returns the chosen zone **and its source**, and the source is printed
the way boot already prints `camera-framing` and `content`:
`boot-zone: zone.north_entrance (manifest bootZoneId)`, `(save)`, `(fresh_session spawn)`,
`(fallback: pack order)`. Unknown or malformed inputs fall through rather than throw — the read-time
tolerance D-723 applies to a corrupt flag or a stale save — and each fall-through is a named reason on
that line, never silence. `bootActiveZones` is unchanged: it is handed the resolved zone id, gives it
weight 1 and the rest 0, and membership is still every shipped zone (proximity streaming belongs to
`WRLD-004`). This is the only trace of a blocking-shaped dependency in the wave, and it is not blocking: the pack does
not export its manifest (`packages/content/src/index.ts` exports the zones, props, characters, pranks,
barks and cues — no manifest record), so the resolver's manifest branch is fed by **CR-6-1** (Content:
expose the manifest's `bootZoneId`). Until that lands, `WRLD-006` ships the save → `fresh_session` →
pack-order chain, prints `(manifest: not reachable)` on the same line, and adds the manifest step —
same module, same tests, one more case — as soon as the request is granted. A first run still lands at
the north doors either way, because `fresh_session` is content's answer and the manifest's is content's
echo. A `bootZoneId` naming a zone the pack does not ship resolves to the fresh-session zone, with the
mismatch on the `boot-zone` line — a manifest that points at nothing is content's bug and boot's
footnote, not boot's exception.

**Falsifier.** A first run (storage cleared) whose first frame and overlay line still name the hallway:
the resolver did not reach the render path.

---

## D-770 — A spawn point is a plan location; the capsule is what makes it standable

**The problem.** `north_entrance`'s `fresh_session` spawn is `north_doors`,
`{ "x": 0, "y": 0, "z": -6 }`, `yawRadians: 0`, tags `["arrival", "boot"]`
(`packages/content/json/zones/north_entrance.json:20-27`). Nothing consumes it: `boot()` calls
`physics.world.createCharacter(PLAYER_ENTITY_ID, PLAYER_CHARACTER)` (`apps/web/src/boot.ts:1090`, with
`PLAYER_CHARACTER` at `:535-537`) and never places the body, so the authored arrival is prose on a
record that physics has already shipped a verb for.

**The evidence that settles it.** Two facts pin the arithmetic. `PLAYER_CAPSULE` is
`{ radius: 0.35, halfHeight: 0.6 }` (`packages/physics-rapier/src/backend.ts:25`), and the smoke test
rests Roger at `AUTHORED_FLOOR_TOP_Y + PLAYER_CAPSULE.halfHeight + PLAYER_CAPSULE.radius`
(`e2e/smoke.spec.ts:204-205`: `0.2 + 0.6 + 0.35 = 1.15`, asserted `toBeCloseTo(PLAYER_REST_Y, 2)` at
`:574`), so the character's transform origin is the capsule's **centre** and "standing on the floor" is
a derivation, not a magic number. `setKinematicTarget` is the mechanism, and the physics package
already documents its character case: *"clears velocity and grounding when a character is teleported"*
/ *"treats setKinematicTarget as an immediate teleport for a character"*
(`packages/physics-rapier/src/rapier-physics-adapter.test.ts:888`, `:900`;
`packages/shared/src/physics.ts:106`).

**The decision.**

A spawn record's `position` is a **plan** coordinate: `x` and `z` are canonical, `y` is **not read** —
the `0` in the content means "the floor", and the floor's top is content's fact, not a constant in
`apps/web`. `yawRadians` is canonical, and its convention is already written down — *"Every
`yawRadians` in this pack … means '0 faces +Z'"* (`apps/web/src/renderer-setup.ts:203`) — which at the
north doors is *into* the school (`north_entrance.json:2`). Placement happens once, after
`createCharacter` and before the first tick:

```
y = floorTopOf(zone) + PLAYER_CAPSULE.halfHeight + PLAYER_CAPSULE.radius
```

where `floorTopOf` is content's floor fact (both shipped zones carry `floor.slabs`, `WRLD-003`), not
`1.15` typed anywhere. `Transform.rotation` is a `Quaternion` (`packages/shared/src/geometry.ts:26-29`),
so the yaw becomes `{ x: 0, y: sin(yaw/2), z: 0, w: cos(yaw/2) }` — a two-line helper inside the
placement module, because the shared package has no yaw-to-quaternion function and this wave does not
quietly add one to someone else's file (it is a CR candidate, not a blocker; see
`02_change_requests.md`).

Which spawn point is used is the resolver's, by the same order D-769 set: the **boot zone's**
`fresh_session` point. If that zone has none, the zone's first spawn point; if it has none at all, the
pose is the identity and the `spawn` line says `spawn: none in <zone> … at identity` — a zone with no
spawn is content's bug and boot's footnote, the mirror of D-769's last sentence. The `after_busted` and
`checkpoint` uses are **not** consumed here: respawn is still a save-level zone move, and
`hallway_north_1`'s `hallway_nearest_punishment` (`:27-33`) keeps its unused record until WS7 books it.

The camera is **not** placed with the yaw this wave: `CameraInitialFraming` carries `presetId`,
`fieldOfViewDeg` and `distance` and no rotation (`packages/render-three/src/camera-history.ts:112-119`),
and `cameraFrameFor` frames from a position and a preset (`camera-rig.ts:187-199`). Roger's own
`Transform.rotation` is the claim (`TRUE-2`'s witness is *he faces into the school*); the camera's
initial yaw is a render-three contract extension — **CR-6-2** — and until that is granted the packet
does not pretend it has one.

**Falsifier.** `e2e/smoke.spec.ts`'s settle assertion drifts off `PLAYER_REST_Y` after placement (the
capsule extents or `floorTopOf` are wrong), or Roger's XZ is not the authored `(0, -6)`.

---

## D-771 — The outside is one named placeholder, not a diorama

**The problem.** 05 draws the v0.1 boundary in words a reviewer can hold the code against: *do not
render the outside world for v0.1; keep a placeholder skybox/backdrop.* The tree has half of that. The
renderer defines `SCENE_BACKGROUND_COLOR = 0x1b2130`
(`packages/render-three/src/render-three.ts:144`) and assigns it to the scene (`:453`), so "the
outside" is a flat colour behind whatever geometry the zone happens to leave adjacent to the facade.
There is no backdrop object, no ground, and nothing a test or the overlay can point at and call the
placeholder. `WRLD-003` gave the lobby a floor and a perimeter; past the perimeter, the school is the
colour of the sky by accident.

**The evidence that settles it.** Three facts, read together: the canon says *placeholder*, not
*nothing*; a real colour is already shipped (so the void is deliberate enough to name); and a flat
colour is the one thing that cannot be *checked* — `0x1b2130` is indistinguishable from "the backdrop
did not build". Empty space that looks intentional is worse than empty space that is labelled.

**The decision.**

The Renderer ships **one named placeholder exterior**, built from its own constants and nothing else:

- a **backdrop**: a large inward-facing surface behind and around the school's perimeter, with a
  two-stop vertical gradient derived from `SCENE_BACKGROUND_COLOR` at the low tier and a softer
  horizon at the high tier (the existing `qualityTier` seam);
- a **ground**: one flat plate under the north facade and the lobby's perimeter, extending to the
  backdrop, in a neutral tone a later wave's art direction can replace.

Both are procedural, both live inside the adapter, and neither touches the pack: **no content JSON, no
schema, no props, no new asset**. `SCENE_BACKGROUND_COLOR` is demoted to the **last resort** — what the
scene shows before the backdrop exists or if building it ever fails (it is built synchronously from
constants, so the honest fallback is a boot-screen state, not an exception path). The objects are
**named**, so a test, the overlay or a screenshot review can point at them: a placeholder with an
identity is a placeholder; a colour is a mood.

What this deliberately is **not**, in 05's own spirit: an exterior façade, sky textures, stars,
weather, trees, a time of day, or parallax. The *diorama* — a modelled outside a player can read as a
school from the doors — is not booked here and is flagged for the human (`README.md` §5): it is Wave
7's if anyone assigns it, and it will need art direction this wave is not allowed to invent.

**Falsifier.** Turn north at the doors and see a flat, unedged `0x1b2130` rectangle filling the frame
past the facade, or a screenshot whose backdrop pixels are the colour constant's exact value with no
horizon anywhere: the placeholder did not build.

---

## D-772 — The panel is a setting, and it belongs to a key a player owns

**The problem.** `docs/RUNNING.md:50` documents a rule the code honours: a saved
`settings.showDebugOverlay` wins over `?debug=` in both directions, and `?debug=` is only the default
for a save that never recorded the setting. `boot.ts`'s `resolveShowDebugOverlay` (`:2385-2387`, doc at
`:2376-2382`) implements it, `main.ts:189-196` mounts the panel hidden from it, and `dev-flags.ts:47-48`
supplies the dev default. What no player can do is **change it**: the overlay is shown or hidden by a
URL flag at boot and then never again, because the `debug` action has been in the canonical action set
since `D-737` and is **deliberately unbound** (`packages/input/src/bindings.ts:19`).

**The evidence that settles it.** `showDebugOverlay` already exists as an optional boolean in the saved
settings (`packages/shared/src/save.ts:17`), so "the panel is remembered" needs **no shared change**;
the precedence rule already exists (`RUNNING.md:50`); the action already exists (`packages/input`). The
missing pieces are a binding, an edge, and one write.

**The decision.**

The overlay becomes a **player setting**: bind the canonical `debug` action to `` ` `` (`Backquote`) in
`DEFAULT_BINDINGS`, treat its down edge the way `boot.ts:1661` treats `KeyB` (a repeated key is
swallowed; one press is one toggle), and on the edge write
`save.updateSettings({ showDebugOverlay: !current })` and set `debugRoot.hidden` from what the save now
says — one press, one write, one state. `?debug=` keeps `RUNNING.md:50`'s meaning: the **default for a
save that never recorded the setting**, never a live override; an unparseable value changes nothing and
stays in the flag record as a mistake rather than a success (`dev-flags.ts`). The overlay's own line
names where the state came from, the way `boot-zone` does: `debug: on (save)`, `debug: off (save)`,
`debug: on (?debug=, unrecorded)`.

`` ` `` is the **twelfth** key code this repo has ever named, and that growth is why the bindings file's
own rules matter: `LEGACY_ACTION_BINDINGS` stays untouched, the new code appears once, and
`bindings.test.ts` gains `actionsForCode("Backquote") → ["debug"]` so the addition is auditable beside
CR-5-1's two codes.

**Rejected alternatives.**

1. *A URL-only path.* Unrememberable — the lesson `?quality=` taught before `RNDR-004` fixed it.
   Rejected.
2. *Reuse `KeyB`.* That is the dev-only debug bark (`boot.ts:1661`, gated by
   `deps.devBarkKey ?? import.meta.env.DEV`): absent from a production build, which is exactly the
   privilege a setting exists to remove. Rejected.
3. *`F1`.* Browsers own it. Rejected.
4. *A click target in the panel.* UI-owned, and invisible when the panel is hidden — the problem being
   fixed. Rejected.

**Falsifier.** Toggle the panel off, reload, and the panel is back with `?debug=` absent: the write did
not happen, or `resolveShowDebugOverlay` was never asked.

---

## D-773 — An agent's scratch never enters the tree

**The problem.** `AGENTS.md` has three sections, all about the packet's *deliverable*: branch and PR
(§1), the PR body (§2), and the paperwork (§3). Nothing in it says where an agent's working evidence
goes, and this machine makes the question urgent: shell output is often swallowed by the terminal,
so the reliable move is `… > /tmp/<name>.txt` and read it back. That is a **repo-shape** rule with a
blast radius — a plan that keeps its greps in `docs/ws6/` looks like documentation and is not, and a
packet that pastes a `/tmp` path into `docs/packets/` hands the reviewer a file that does not exist.

**The evidence that settles it.** Two observations, both this wave's own. First, the tree has no scratch
convention to inherit: no `tmp/`, no `*.log` rule, no line in `AGENTS.md` or canon 08 about command
output. Second, the waves that shipped honestly did it *by hand* — `CLEAN-001`'s findings were quotes,
not artifacts, and every line number in this directory came out of a `/tmp` read that no commit
contains. A practice that is already being followed silently is a rule that will be broken silently.

**The decision.** `AGENTS.md` gains **§4 — Scratch files stay out of the tree**, four lines long:

1. command output, greps, diffs and probes are written to `/tmp/<packet-or-wave>-<what>.txt`, never into
   `docs/`, never into the repo root, never into a packet's owned paths;
2. nothing under `docs/` is produced by a shell redirect, ever — a document is written, a probe is
   captured;
3. a `/tmp` file may be **quoted** in a PR (the excerpt, not the path as if it were a deliverable), and
   the quote names the command that produced it;
4. a file whose only reader was the agent is a deviation on the next PR that touches it, listed under
   no-touch confirmation and deleted in the follow-up packet — not folded into the diff that finds it.

This is `AGENTS.md`, not `docs/context/**`: canon 08 is the workflow canon and already governs process
(08:199-223); scratch hygiene is agent operation, and the agent-facing list is the right home for it.
**No change request, no canon edit.** `CLEAN-003` writes the four lines, and `README.md` §6 is written to
obey them — every measurement in this directory lives in `/tmp` and appears here as a citation, not as a
file.

**Falsifier.** A PR diff that adds `tmp/`, a `.log`, a `notes.md`, or a `docs/**/*.txt` capture: the rule
was read and ignored.

---

## D-774 — A correction is a diff, and a claim with no line is deferred

**The problem.** `README.md:21-26` still sells the first load as *"the capsule is Roger … and it really is
free-falling"* through decorative geometry. `WRLD-003` put authored floor slabs under both shipped zones,
the smoke test now asserts Roger **rests** (`e2e/smoke.spec.ts:204-205`, `:574`), and `AGENTS.md` §3
requires a packet's paperwork to match what it shipped. So the README's first paragraph is true of a
build that no longer exists, and it is the paragraph every new reader reads first.

**The evidence that settles it.** The disproving line exists (`AUTHORED_FLOOR_TOP_Y` / `PLAYER_REST_Y`),
the target constants exist, and the precedent exists: `CLEAN-001` was a packet whose visible change was
a document corrected against what the tree had already shipped. What does **not** exist is any line
supporting free-fall, decorative geometry, or a fall-through hallway — so those words go, and they do
not get a quieter rewrite.

**The decision.** Prose that cites a number, a constant, a flag or a behaviour is corrected **against a
line**, in the packet that ships the line (or, for `CLEAN-003`, after the lines ship, off the sequence).
Three rules:

1. **Quote, then write.** The PR and the packet show the old paragraph beside the new one; a reviewer
   diff is the evidence, not a description of one.
2. **A claim with no backing line is deferred, not written.** The new first-load paragraph says only what
   this wave's packets shipped: you open your eyes at the north doors, on the lobby floor, facing into
   the school, the alarm answers `E`, the panel is yours. It does not promise a diorama (`D-771`), a
   camera that faces with you (`D-770`), or a sky.
3. **Numbers enter prose only when a test pins them.** `1.15` may appear because `PLAYER_REST_Y` pins
   it; nothing else from the boot log may.

`CLEAN-003` also corrects the *rows* this wave moved: the flag table in `docs/RUNNING.md` gains the
overlay key (`D-772`), `docs/STATE_OF_THE_GAME.md`'s rows for the world, the alarm and the panel are
re-read and corrected, and the `PACKETS.md` row for F-1 is closed by `PRNK-004`'s paperwork rather than
by this packet. The `STATE_OF_THE_GAME.md` link stays in the README — a reader who wants the long version
should still get it.

**Falsifier.** `grep -n "free-fall" README.md` after the wave still matches, or a README claim cites a
number no test pins.

---

## D-775 — The first minute is the wave's gate, packet by packet

**The problem.** A repair wave has a failure mode a growth wave does not: each packet can pass its own
gate while making an earlier witness unpassable. `PRNK-004` could start the alarm and, in the same week,
`PLY-008` could place Roger facing the wrong way at a door that no longer boots — every test green,
every claim re-broken. The wave needs a rule that binds the packets to each other *at merge time*, not
at the end of the wave.

**The evidence that settles it.** Wave 5's D-756 rule is the ancestor: a wave records what it could not
verify rather than guessing. Wave 6 needs the same discipline pointed forward instead of backward: the
five-step minute in `README.md` §2 is the thing a person actually does, and it is short enough to walk
after every packet.

**The decision.** The **first minute** — open your eyes at the north doors (`TRUE-1`), stand on the floor
facing in (`TRUE-2`), press `E` and watch the lamp (`TRUE-3`), turn north and see an edge (`TRUE-4`),
toggle the panel and reload (`TRUE-5`) — is re-walked after each packet lands, and every packet's
Definition of Done includes the steps that exist at its merge:

| Packet | Steps that must already pass at merge |
|---|---|
| `WRLD-006` | TRUE-1 (and the overlay line naming the source) |
| `PLY-008` | TRUE-1, TRUE-2 |
| `PRNK-004` | TRUE-1, TRUE-2, TRUE-3 |
| `RNDR-008` | TRUE-1…TRUE-4 |
| `CORE-003` | TRUE-1…TRUE-5 |
| `CLEAN-003` | TRUE-1…TRUE-6 (the prose is the last step that can be written) |

A packet that breaks an earlier step is **blocked** even if its own gate is green: green-and-broken is
the state this wave exists to leave. The rule is also why the order is fixed — each row is a prefix of
the next, so the table is checkable by counting, not by remembering.

**Falsifier.** A packet whose PR says "pass" while an earlier row of this table fails in the same sitting:
the wave's gate was a checklist, not a minute.

---

## 5. Canonical rules this wave reads and does not re-decide

These are not decisions; they are the laws the decisions above obey. A disagreement with any of them is
a change request (`02_change_requests.md`) or a flagged question — never an edit.

| Rule | Where it is written | This wave's use |
|---|---|---|
| A `requiredVerb` is a keycap (`E`/`F`/`G`/`Q`); a `triggerVerb` is a verb | `packages/content/schemas/prop.schema.json:59`, 04:48 | `D-768`: the prompt stops supplying a verb; nobody migrates a value |
| At most one zone packs-wide may own `fresh_session` | `packages/content/schemas/zone.schema.json:48-49`, 03 D-301 | `D-769`, `D-770`: the spawn belongs to content, and the manifest is a second witness, not a second opinion |
| Every `yawRadians` in the pack means *0 faces +Z* | `apps/web/src/renderer-setup.ts:203` | `D-770`: no new convention, and no degrees anywhere |
| Do not render the outside world for v0.1; keep a placeholder skybox/backdrop | `docs/context/05_CONTENT_AND_SCHOOL_MAP.md` | `D-771`: one named placeholder, explicitly not a diorama |
| Save settings load first; a flag is the default for a save that never recorded one | 07:131, `docs/RUNNING.md:50` | `D-772`: `?debug=` never overrides a recorded setting |
| 08 is the workflow canon: branch, PR body, paperwork, no merge by an agent | `docs/context/08_AGENT_WORKFLOW.md` (08:199-223, 08:417, 08:426) | All packets; `D-773` adds agent operation to `AGENTS.md`, not to 08 |
| The renderer contract owns framing; presets are data | 09, `RNDR-004` (`packages/render-three/src/camera-rig.ts:187-199`) | `D-770`: the camera's yaw is CR-6-2's, and this wave does not pretend |
| A gate that could not run is reported as not run | WS4 D-755, WS5 D-756 | Every packet's PR body; this plan's own PR |

---

## 6. What the human still owns

Four questions, none of them answered by this directory (08:388):

- **Q1 — the overlay key.** `` ` `` (`Backquote`) is this wave's choice because it is unbound, unowned
  by a browser and one keystroke from every hand. If the human prefers another twelfth code, `D-772`'s
  *rule* stands and only the literal moves in `CORE-003`.
- **Q2 — the camera after placement.** Roger faces into the school the moment he is placed, but the
  camera's initial yaw needs a render-three contract extension (`CR-6-2`). Grant it, defer it, or
  decline it: either way `PLY-008` ships the placement and records which of the three happened.
- **Q3 — does the save ever own a pose?** This wave keeps the save at zone level (`progress.currentZoneId`),
  which is what makes a spawn point canonical: every boot is the authored arrival, not a last position.
  A save-owned pose is a Wave 7 question, and it would change `D-770`, not correct it.
- **Q4 — is the diorama assigned?** `D-771` ships the placeholder and stops. If the human wants the
  modelled outside for v0.1, the wave that books it needs art direction that no packet here can invent.
