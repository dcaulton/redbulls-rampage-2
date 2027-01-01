# WS8 Amendment decisions

## D-A01 — Visibility before polish

A zone the player can walk toward must contribute pixels. Weight 0 meaning "resident but invisible"
is acceptable for a zone that is not adjacent; it is not acceptable for the hallway whose door the
player is looking at.

## D-A02 — Courtyard must read as outside

The boot zone is the north entrance courtyard. Props that read as interior bookcases or bare floor
slabs are a content fault for this zone. A small number of green or entrance props is in scope.

## D-A03 — Distinguishable bodies now, higher fidelity later

Characters must be distinguishable by role (player, monitor, student) with colour or material.
The draw path must not hard-code vertex counts, poly budgets, or "low poly only." A higher-fidelity
glTF that the asset source can serve must render through the same path.

## D-A04 — Ambient stays

`AMB-001` remains in this wave. It is not blocked by the visual packets and may run in parallel
with them once its owned files are free.

## D-A05 — Cutscenes are not abandoned

`cutscene.pause_catch` must be triggerable in a way a developer can find without reading source,
and the card must say the sim is paused and how to resume. This amendment does not author new
cutscene records.

## D-A06 — CHAR-005 deferred

Stance and simple animation on glTF wait until bodies have colour and the hallway is visible.
