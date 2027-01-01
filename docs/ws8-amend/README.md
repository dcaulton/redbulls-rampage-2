# WS8 Amendment — visible school, not just plumbing

This amendment is the plan of record for the remaining visual work on Wave 8 after `RNDR-009`
merged. It does not replace `../ws8/`; it adds packets and reorders the unfinished ones so the
next agent runs put pixels on screen.

Read this file, `00_decisions.md`, `01_sequence.md`, and `02_change_requests.md`. Pickup briefs are
in `../packets/`.

---

## 1. Why this amendment exists

After `RNDR-009` the tests are green and the hallway is still invisible from the courtyard, the
courtyard still reads as a barren interior, and characters still read as uncoloured capsules or
plain glTF. Ambient audio has not started. Cutscenes exist in content and code but are not obvious
in play.

The amendment keeps ambient audio and adds the visual packets that make the first minute look like
a school. It also leaves the asset path open for higher-fidelity glTF later: nothing in these
packets hard-codes a low-poly limit.

## 2. What this amendment ships

| Packet | What it makes true |
|--------|--------------------|
| `RNDR-011` | Adjacent hallway is visible from the courtyard (weight 0 no longer means "contributes no pixels" for the zone the player can see) |
| `VIS-003` | Courtyard has a small set of green / entrance props so it no longer reads as a library of generic boxes |
| `CHAR-006` | Player, authority, and crowd bodies have a per-role colour or material variant; the draw path accepts any glTF the asset source serves |
| `AMB-001` | Ambient bed or looping cue is audible in the boot zone (unchanged from original WS8 brief, kept) |
| `CUT-004` | A debug control or obvious in-world cue starts `cutscene.pause_catch` and the card is unmistakable |

`CHAR-005` (stance/anim on existing glTF) is deferred. Colour and presence come first. Stance can
follow once the bodies are distinguishable.

## 3. Parallel claim

Two agents may run if they take non-overlapping packets:

- Agent A: `RNDR-011` then `CUT-004`
- Agent B: `VIS-003` then `CHAR-006` then `AMB-001`

`RNDR-011` and `VIS-003` do not share files. `CHAR-006` may touch the character draw path;
`AMB-001` touches audio. If both need `boot.ts` in the same window, the second files CR-8A-1 and
waits.

## 4. Higher fidelity

`CHAR-006` and `VIS-003` must not assume the current generated low-poly bodies are permanent. The
asset source already serves whatever glTF is registered. A later packet may drop in higher-poly
Blender exports under the same ids without a renderer rewrite. These packets only require that the
current assets become distinguishable and that the courtyard has a few readable props.

## 5. Branch

Docs-only PR on `plan/WS8-amend-visible-school`. Implementation packets branch from newest `main`
after this amendment merges.
