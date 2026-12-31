# Wave 8 sequence

Build order within each stream. An agent claims the lowest-numbered unmerged packet in its stream
whose "needs" is satisfied. Two agents may run simultaneously if they are in different streams and
obey the parallel rules in `README.md` §3.

| Stream | # | Packet | Needs | Owns (primary) | Exit gate |
|--------|---|--------|-------|----------------|-----------|
| A | 1 | `AUTH-005` | — | `packages/game-core/src/authorities/` (feedback only), `apps/web/src/authority-feedback.ts` (new) | Suspicion/chase produces a visible world cue; LOS break is signalled |
| A | 2 | `PRNK-006` | `AUTH-005` | `apps/web/src/prank-authority-link.ts` (new), boot call site | Alarm fire produces a visible authority reaction beyond heat |
| A | 3 | `CUT-003` | — | `apps/web/src/cutscene-trigger.ts`, `apps/web/src/cutscene-screen.ts` | Catch reliably starts BUSTED; resume is labelled |
| A | 4 | `LOOP-001` | `AUTH-005`, `PRNK-006`, `CUT-003` | `apps/web/src/debug-slice.ts` (new), panel button | One debug action runs the slice path to BUSTED |
| B | 1 | `CRWD-005` | — | `apps/web/src/renderer-setup.ts` (crowd branch only), `packages/render-three/src/` (crowd visual only) | Non-zero crowd has a motion or density cue |
| B | 2 | `RNDR-009` | — | `packages/render-three/src/` (lighting/material), `apps/web/src/styles.css` (if needed) | Hallway no longer reads as flat unlit boxes |
| B | 3 | `CHAR-005` | — | `packages/render-three/src/gltf-character.ts` or animation module, renderer-setup stance path | Stance or simple anim state is visible on glTF |
| B | 4 | `AMB-001` | — | `packages/audio/src/`, `apps/web/src/audio-setup.ts` | Ambient bed or looping cue is audible in the zone |

## Parallel safety

- Stream A packets must not edit `packages/render-three/**`, `packages/audio/**`, or the crowd/character
  draw branches in `renderer-setup.ts`.
- Stream B packets must not edit `packages/game-core/src/authorities/**`,
  `packages/game-core/src/pranks/**`, `apps/web/src/cutscene-*.ts`, or
  `apps/web/src/prank-authority-link.ts`.
- `boot.ts` and `debug-panel.ts`: only the packet that names them in its owned list may edit them,
  and only at the named call site. If both streams need a boot change in the same window, the second
  files CR-8-1 and waits.
- No packet edits `packages/shared/**`.

## Overflow (optional, claim only after stream is done)

| Packet | Stream | Owns | What it adds |
|--------|--------|------|--------------|
| `AUTH-006` | A | authority tuning constants | Expose suspicion radius / chase speed as debug-panel sliders |
| `RNDR-010` | B | prop dressing pass | One additional visual pass on lockers or the alarm prop |

---

## AUTH-005 — Suspicion and chase feedback

**Objective.** Make the authority's reaction to the player readable in the world.

**Current state.** Wave 7 (`AUTH-004`) made state forceable and visible in the panel. The world still
shows little difference between patrol and chase beyond the panel.

**What to build.**
- New `apps/web/src/authority-feedback.ts` that reads `patrol.snapshot()` (and any existing
  suspicion/LOS signal) and produces a simple cue: coloured marker, state label in the world, or
  speed change on the entity.
- If a line-of-sight or occlusion query already exists, use it to show a "hidden" or "in sight"
  cue. If it does not, file CR-8-2 rather than inventing a physics query in this packet.
- Do not change how suspicion accrues. Only surface it.

**No-touch.** `packages/render-three/**`, `packages/audio/**`, content JSON, `packages/shared/**`.

**Exit gate.** Forcing chase (or raising suspicion via existing means) changes a world cue. A test
covers the cue selection without a browser.

**Falsifier.** Patrol and chase look identical outside the panel.

---

## PRNK-006 — Alarm triggers visible authority reaction

**Objective.** Firing the fire alarm produces a visible authority reaction, not only a heat change
and a flash.

**Current state.** `PRNK-005` added a named flash. Heat rises. The authority does not visibly react.

**What to build.**
- New `apps/web/src/prank-authority-link.ts` that, on the alarm's effect stage (or the existing
  heat-raised event), requests the authority feedback cue from `AUTH-005` (or emits the event
  `AUTH-005` already listens for).
- One boot call site. Do not edit the prank executor.

**No-touch.** `packages/game-core/src/pranks/**`, `packages/render-three/**`, content JSON.

**Exit gate.** Panel-fired alarm produces both the flash and an authority cue. Test asserts the link.

**Falsifier.** Alarm fires, heat rises, authority appearance unchanged.

---

## CUT-003 — Reliable catch → BUSTED

**Objective.** When the authority catches the player, the BUSTED cutscene starts and the resume path
is clear.

**Current state.** Cutscene manager, pause gate, and `pause_catch` trigger exist. The path from
catch to cutscene is not always obvious or reliable in play.

**What to build.**
- In `apps/web/src/cutscene-trigger.ts` (and screen if needed), ensure a catch (or the existing
  `busted.started` event) starts `cutscene.pause_catch`.
- Add a short on-screen label or use the existing cutscene card so the player knows the sim is
  paused and how to skip/resume.
- Do not rewrite the cutscene timeline format.

**No-touch.** `packages/game-core/src/authorities/**` (consume the event; do not change accrual),
`packages/render-three/**`.

**Exit gate.** A test (or debug force) that emits the catch/BUSTED signal results in the cutscene
becoming active. Resume returns to play.

**Falsifier.** Catch occurs (or is forced) and no cutscene starts.

---

## LOOP-001 — Debug vertical slice path

**Objective.** One debug action exercises spawn → alarm → authority reaction → catch → BUSTED.

**Current state.** Individual controls exist (heat, prank fire, authority force). No single path
runs the slice.

**What to build.**
- New `apps/web/src/debug-slice.ts` with one function that, in order: ensures the player is in the
  boot zone, fires the alarm (via the existing debug fire), requests the authority chase cue, then
  emits the catch/BUSTED signal that `CUT-003` consumes.
- One button on the debug panel: "Run slice".
- This is a debug harness, not new gameplay rules.

**No-touch.** Production prank/authority logic beyond calling existing seams. `packages/shared/**`.

**Exit gate.** The button produces the flash, an authority cue, and the BUSTED cutscene, in that
order, without further input.

**Falsifier.** The button runs and one of the three stages does not occur.

---

## CRWD-005 — Crowd visual presence

**Objective.** A non-zero crowd is visible as more than a count.

**Current state.** `CRWD-004` made the count match entities. Entities may still read as static
capsules or simple meshes.

**What to build.**
- In the crowd draw path only, add a simple presence cue: a subtle bob, a coloured marker, or a
  density label when `snapshot().live > 0`.
- Do not change spawn logic or add members.

**No-touch.** `packages/game-core/src/crowd/**` (read snapshot only), Stream A files, content JSON.

**Exit gate.** With live > 0, a visual difference from the zero-crowd case is observable. Test or
panel note confirms it.

**Falsifier.** Panel says crowd: N and the world looks identical to crowd: 0.

---

## RNDR-009 — Hallway lighting and material pass

**Objective.** The hallway no longer reads as flat unlit boxes.

**Current state.** Zone geometry and prop dressing exist. Lighting is minimal.

**What to build.**
- In `packages/render-three`, add or tune a small set of lights or material parameters for the
  active zone (emissive strips already exist in the stub; extend or replace for the content-driven
  hallway).
- Keep the change data-driven or behind a single setup function. Do not hard-code a new zone.

**No-touch.** Stream A files, `packages/game-core/**`, content JSON (no new records).

**Exit gate.** A before/after note in the packet (or a debug flag) shows the lighting change. No
gameplay system changes.

**Falsifier.** The hallway looks identical to the pre-packet build under the same quality tier.

---

## CHAR-005 — Stance or simple animation on glTF

**Objective.** Player and authority glTF show a readable stance or simple animation state.

**Current state.** `VIS-001` prefers glTF. Stance is carried on the render entity but may not be
visible.

**What to build.**
- In the character visual path, ensure the existing stance (stand/crouch) or a simple idle/walk
  state changes the drawn result (morph, material, or a minimal animation clip already in the
  asset).
- Do not author new glTF. If the asset has no clip, a material or scale cue is acceptable and must
  be labelled in the packet.

**No-touch.** `assets/characters/**`, Stream A files, content JSON.

**Exit gate.** Changing stance (or moving) produces a visible difference on the glTF. Test covers
the selection.

**Falsifier.** Stance changes in data and the drawn mesh is identical.

---

## AMB-001 — Ambient school bed

**Objective.** The active zone has a minimal ambient audio bed or looping cue.

**Current state.** Audio package, buses, and some prank cues exist. No zone ambient.

**What to build.**
- In `packages/audio` and `apps/web/src/audio-setup.ts`, start a low-level ambient bed (or a
  looping cue already in the pack) when the boot zone is active, and stop it on dispose or zone
  change.
- Use an existing asset if one is suitable; otherwise a short generated or placeholder tone is
  acceptable if named and documented. Do not add new content records unless CR-8-3 is granted.

**No-touch.** Stream A files, `packages/render-three/**`, prank executor.

**Exit gate.** Booting into the hallway produces audible ambient (or a documented silent fallback
with a panel note). Test covers start/stop.

**Falsifier.** Zone is active and the audio context has no ambient source.
