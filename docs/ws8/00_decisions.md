# Wave 8 decisions

These are the decisions an implementing agent may rely on. They are not canon; a conflict with a
context doc is a change request, not a silent override.

## D-901 — One hallway, one loop

Wave 8 makes the north-entrance → hallway → fire-alarm → notice → chase → catch → BUSTED path
readable and playable. It does not expand the map, add pranks, or author new models. Success is a
developer (or player) who can follow that path without reading source.

## D-902 — Two streams, no shared writes

Stream A owns authority/prank/cutscene reaction logic and the boot call sites that wire it.
Stream B owns renderer presentation, character visual state, and ambient audio. A packet may not
edit a file owned by the other stream. Shared files (`boot.ts`, `debug-panel.ts`) are single-writer
at a time; the second agent files a change request or waits.

## D-903 — Readability of state before polish of motion

`AUTH-005` and `PRNK-006` make the authority's reaction to the player and to the alarm visible.
They do not require a full animation state machine or pathfinding rewrite. A coloured cue, a state
label, or a simple speed change is enough if it is unambiguous.

## D-904 — Presentation packets do not change simulation

`CRWD-005`, `RNDR-009`, `CHAR-005`, and `AMB-001` may change what is drawn or heard. They may not
change heat, score, authority state, or prank flow. If a presentation packet needs a new read from
the sim, it reads an existing snapshot or event.

## D-905 — Overflow is optional

The overflow packets in `01_sequence.md` exist so a finished agent has more work. They are not
required for the wave's exit. An agent claims one only after its stream's four packets are pushed.

## D-906 — Existing seams are the integration points

Wave 7 left a parkable panel, a forceable authority state, a named alarm flash, a crowd snapshot,
and a glTF-preferring draw path. Wave 8 packets consume those. They do not replace them.
