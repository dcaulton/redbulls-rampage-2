# TASK PACKET: CHAR-006 — Role colour and fidelity-open draw path

## Packet ID
CHAR-006

## Workstream
WS8 Amendment — Stream B

## Objective
Player, monitor, and students are visually distinct. Draw path accepts any served glTF.

## Owned files / paths
- Character draw / material path in `packages/render-three` and/or `apps/web/src/renderer-setup.ts`
- `docs/packets/CHAR-006.md`
- `PACKETS.md` (this row)

## No-touch files / paths
- `assets/characters/**` (tint in code; do not replace glTF)
- Stream A files
- `packages/content/json/characters/**` (file CR-8A-3 if a field is required)
- `packages/shared/**`

## Context docs to read
- `docs/ws8-amend/01_sequence.md` (CHAR-006 section)
- `docs/ws8-amend/00_decisions.md` (D-A03)
- `docs/packets/VIS-001.md`

## Canon references
- D-A03, D-804

## Contracts consumed
- Character asset source, existing role or id

## Contracts produced or changed
- None in shared. Tint map is package-local.

## Content IDs touched
- Reads existing character ids. No record edits.

## Exit gate
Three roles visually distinct. Loader has no poly-count filter.

## Falsifier
All bodies share one material, or loader rejects higher-poly glTF.
