## Summary

Docs-only amendment to Wave 8 after `RNDR-009` merged. Adds the packets that make the first minute
look like a school: hallway visible from the courtyard, courtyard dressing, role colour on
characters (with the draw path left open for higher-fidelity glTF later), an obvious cutscene
trigger, and the ambient bed kept from the original wave. `CHAR-005` is deferred.

## What changed

- `docs/ws8-amend/` — README, decisions (D-A01–D-A06), sequence, change requests
- `docs/packets/RNDR-011.md`, `VIS-003.md`, `CHAR-006.md`, `CUT-004.md` — pickup briefs
- `PACKETS.md` — amendment section with five PLANNED rows
- `docs/README.md` — link to the amendment

## Why

Weight 0 on the hallway makes it invisible while collisions still work. The courtyard pack has no
green or entrance props. Characters share materials. Cutscenes exist but are not obvious. Ambient
has not started. This amendment puts those on the board with exit gates a human can see.

## Test plan

- [ ] `git apply` clean on current `main` (post-`RNDR-009`)
- [ ] No code files in the diff
- [ ] `PACKETS.md` shows the amendment table
- [ ] Packet files exist for RNDR-011, VIS-003, CHAR-006, CUT-004
