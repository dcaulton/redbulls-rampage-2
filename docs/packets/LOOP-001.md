# TASK PACKET: LOOP-001 — Debug vertical slice path

## Packet ID
LOOP-001

## Workstream
Stream A

## Objective
One debug button runs alarm → authority cue → BUSTED in order.

## Owned files / paths
- `apps/web/src/debug-slice.ts` (new)
- `apps/web/src/debug-panel.ts` (one button only)
- `apps/web/src/boot.ts` (one wiring site if needed)
- `docs/packets/LOOP-001.md`
- `PACKETS.md` (this row)

## No-touch files / paths
- Production prank/authority logic beyond calling existing seams
- `packages/shared/**`
- Stream B files

## Context docs to read
- `docs/ws8/01_sequence.md` (LOOP-001 section)
- `docs/packets/AUTH-005.md`, `PRNK-006.md`, `CUT-003.md`

## Canon references
- D-901, D-905

## Contracts consumed
- Debug fire, AUTH-005 cue, CUT-003 trigger

## Contracts produced or changed
- Shell-local harness. No shared change.

## Content IDs touched
- None.

## Exit gate
Button produces flash, authority cue, and BUSTED cutscene in order.

## Falsifier
Button runs and one stage does not occur.
