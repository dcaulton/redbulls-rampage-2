# WS8 Amendment sequence

Claim order for two agents. An agent takes the lowest unmerged packet in its column whose needs
are met.

| Agent | # | Packet | Needs | Owns | Exit gate |
|-------|---|--------|-------|------|-----------|
| A | 1 | `RNDR-011` | — | `packages/render-three/src/zone-roots.ts` (weight rule), `apps/web/src/renderer-setup.ts` or `boot.ts` (which zones get non-zero weight) | From the courtyard the hallway geometry is visible |
| A | 2 | `CUT-004` | — | `apps/web/src/cutscene-trigger.ts` or `debug-panel.ts` (one control), `cutscene-screen.ts` if the card text needs a stronger line | A control or obvious cue starts pause_catch; card says paused and how to resume |
| B | 1 | `VIS-003` | — | `packages/content/json/props/north_entrance.json` (or a new dressing file the pack loads), prop visual kind if a new kind is required | Courtyard has at least three props that read as green or entrance (planter, tree, bench, or equivalent) |
| B | 2 | `CHAR-006` | — | character draw path in `packages/render-three` and/or `renderer-setup.ts` (tint or material per role) | Monitor, students, and player are visually distinct; path accepts any served glTF |
| B | 3 | `AMB-001` | — | `packages/audio/src/`, `apps/web/src/audio-setup.ts` | Ambient bed or looping cue audible in boot zone |

`CHAR-005` is not in this sequence. It remains in the original WS8 list as deferred.

---

## RNDR-011 — Hallway visible from courtyard

**Objective.** The hallway the player can see and walk toward contributes pixels.

**Current state.** Boot zone is `zone.north_entrance`. `bootActiveZones` gives weight 1 to the
current zone and weight 0 to others. `zone-roots.ts` treats weight 0 as "resident but invisible."
Collisions and interactions still work because they do not read render weight.

**What to build.**
- Change the weight rule so an adjacent zone (the hallway whose door is in the courtyard) is given
  a non-zero weight (1.0 is fine; a partial weight is acceptable if the fade is visible).
- Prefer doing this in the shell that builds the active-zone list, so `zone-roots` keeps its
  general "weight 0 = no pixels" rule for truly distant zones.
- Do not unload the hallway's colliders. Only the render weight changes.

**No-touch.** Content JSON (unless a zone adjacency field is required — file CR-8A-2 instead),
`packages/shared/**`, Stream B audio files.

**Exit gate.** Standing in the courtyard, the hallway walls/floor/props are visible through or
beyond the entrance door. A test asserts the active-zone list includes the hallway at weight > 0
when the boot zone is the courtyard.

**Falsifier.** Courtyard is weight 1, hallway is weight 0, and the hallway contributes no pixels.

---

## VIS-003 — Courtyard dressing

**Objective.** The north entrance courtyard reads as an outside school entrance, not a barren
interior.

**Current state.** `north_entrance` props are floors, walls, one door, bus stop, speakers, notice
boards, and nine `generic` pieces that read as bookcases or slabs. No greenery.

**What to build.**
- Add or retag a small set of props in the courtyard pack: at least one planter or tree, one bench
  or equivalent seating, and one additional entrance cue (sign, bollard, or second planter).
- If a new prop kind is required for the green pieces, add the kind and a simple visual in the
  prop dressing path. Do not author high-poly meshes.
- Leave a comment or note in the packet that these props may later be replaced by higher-fidelity
  glTF under the same ids.

**No-touch.** `packages/render-three/src/zone-roots.ts` (RNDR-011 owns weight), Stream A cutscene
files, `packages/shared/**`.

**Exit gate.** The courtyard pack contains at least three props whose kind or display name reads
as green or entrance. A content validation pass stays green. A human can point at them.

**Falsifier.** After the packet, the courtyard still has only floors, walls, and generic boxes.

---

## CHAR-006 — Role colour and fidelity-open draw path

**Objective.** Player, hall monitor, and students are visually distinct. The draw path does not
assume low-poly.

**Current state.** glTF bodies exist and are preferred when served. They share similar materials.
RNDR-009 changed lighting, not character colour.

**What to build.**
- Apply a per-role tint or material variant at draw time (or via a simple material override) so
  the monitor, the three student types, and the player are distinguishable.
- The path that loads the glTF must not reject or special-case on vertex count or a "low poly"
  flag. If the asset source serves a higher-poly glTF under the same id, it renders.
- Document in the packet which roles got which colour, and that a later Blender export can replace
  the current files without a code change.

**No-touch.** `assets/characters/**` (do not replace the glTF files in this packet; tint in code),
Stream A files, content JSON character records (file CR-8A-3 if a new field is required).

**Exit gate.** Three roles are visually distinct in a test or in the debug panel's character line.
A comment or test asserts the loader does not filter on poly count.

**Falsifier.** All bodies still share one material and the loader has a hard low-poly check.

---

## AMB-001 — Ambient school bed (kept)

**Objective.** The boot zone has a minimal ambient bed or looping cue.

**Current state.** Unchanged from the original WS8 brief. Audio package and buses exist; no zone
ambient.

**What to build.**
- Start a low-level ambient (existing cue or a named placeholder) when the boot zone is active;
  stop on dispose or zone change.
- Do not block on the visual packets.

**No-touch.** Stream A files, `packages/render-three/**`, content JSON unless CR-8A-4 is granted.

**Exit gate.** Booting into the courtyard produces audible ambient or a documented silent fallback
with a panel note. Test covers start/stop.

**Falsifier.** Zone active and no ambient source.

---

## CUT-004 — Obvious cutscene trigger

**Objective.** A developer can start `cutscene.pause_catch` without reading source, and the card
is unmistakable.

**Current state.** Trigger and card exist. LOOP-001 (debug slice) may not have landed. The card
text is easy to miss.

**What to build.**
- Add one debug-panel button or a clearly labelled in-world control that emits the existing
  BUSTED/catch signal (or calls the cutscene start directly).
- Strengthen the card line so it says the sim is paused and names the resume/skip action.
- Do not author a new cutscene record.

**No-touch.** `packages/render-three/**`, Stream B content files, `packages/shared/**`.

**Exit gate.** The control starts the cutscene. The card contains the words that indicate pause
and resume. A test covers the trigger.

**Falsifier.** No control exists, or the card appears with no indication the sim is paused.
