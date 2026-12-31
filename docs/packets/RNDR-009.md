# TASK PACKET: RNDR-009 — Hallway lighting and material pass

## Packet ID
RNDR-009

## Workstream
Stream B

## Objective
The hallway no longer reads as flat unlit boxes.

## Owned files / paths
- `packages/render-three/src/` (lighting/material setup)
- `apps/web/src/styles.css` (only if a debug toggle is required)
- `docs/packets/RNDR-009.md`
- `PACKETS.md` (this row)

## No-touch files / paths
- Stream A files
- `packages/game-core/**`
- `packages/content/**`
- `packages/shared/**`

## Context docs to read
- `docs/ws8/01_sequence.md` (RNDR-009 section)
- `docs/context/06_AUDIO_AND_VISUAL_STYLE.md`

## Canon references
- D-904, D-901

## Contracts consumed
- Existing zone/prop render path

## Contracts produced or changed
- None in shared.

## Content IDs touched
- None.

## Exit gate
Lighting/material change is observable under the same quality tier. No gameplay change.

## Falsifier
Hallway looks identical to pre-packet build.
