# TASK PACKET: PRNK-006 — Alarm triggers visible authority reaction

## Packet ID
PRNK-006

## Workstream
Stream A

## Objective
Firing the fire alarm produces a visible authority reaction in addition to heat and the flash.

## Owned files / paths
- `apps/web/src/prank-authority-link.ts` (new)
- `apps/web/src/boot.ts` (one call site)
- `docs/packets/PRNK-006.md`
- `PACKETS.md` (this row)

## No-touch files / paths
- `packages/game-core/src/pranks/**`
- `packages/render-three/**`
- `packages/shared/**`
- Stream B files

## Context docs to read
- `docs/ws8/01_sequence.md` (PRNK-006 section)
- `docs/packets/AUTH-005.md`
- `docs/packets/PRNK-005.md`

## Canon references
- D-305, D-306, D-902

## Contracts consumed
- Alarm effect stage or `heat.changed`
- AUTH-005 feedback seam

## Contracts produced or changed
- Shell-local link. No shared change.

## Content IDs touched
- Consumes `prank.fire_alarm`. No new records.

## Exit gate
Panel-fired alarm produces flash and authority cue. Test asserts the link.

## Falsifier
Alarm fires, authority appearance unchanged.
