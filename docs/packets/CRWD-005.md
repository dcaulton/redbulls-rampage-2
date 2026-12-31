# TASK PACKET: CRWD-005 — Crowd visual presence

## Packet ID
CRWD-005

## Workstream
Stream B (presence and presentation)

## Objective
A non-zero crowd is visible as more than a count.

## Owned files / paths
- `apps/web/src/renderer-setup.ts` (crowd draw branch only)
- `packages/render-three/src/` (crowd visual helper only, if needed)
- `docs/packets/CRWD-005.md`
- `PACKETS.md` (this row)

## No-touch files / paths
- `packages/game-core/src/crowd/**` (read snapshot only)
- `packages/game-core/src/authorities/**`
- `packages/game-core/src/pranks/**`
- Stream A files (`authority-feedback.ts`, `prank-authority-link.ts`, `cutscene-*.ts`, `debug-slice.ts`)
- `packages/shared/**`

## Context docs to read
- `docs/ws8/01_sequence.md` (CRWD-005 section)
- `docs/ws8/00_decisions.md` (D-904)
- `docs/packets/CRWD-004.md`

## Canon references
- D-904, D-902

## Contracts consumed
- `crowd.snapshot()`

## Contracts produced or changed
- None in shared.

## Content IDs touched
- None.

## Exit gate
live > 0 produces a visual difference from live === 0.

## Falsifier
Panel count and world appearance disagree.
