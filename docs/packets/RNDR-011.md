# TASK PACKET: RNDR-011 — Hallway visible from courtyard

## Packet ID
RNDR-011

## Workstream
WS8 Amendment — Stream A

## Objective
The hallway the player can see from the courtyard contributes pixels.

## Owned files / paths
- `packages/render-three/src/zone-roots.ts` (only if the weight rule itself must change; prefer shell)
- `apps/web/src/renderer-setup.ts` or `apps/web/src/boot.ts` (active-zone weight list)
- `docs/packets/RNDR-011.md`
- `PACKETS.md` (this row)

## No-touch files / paths
- `packages/content/json/**` (file CR-8A-2 if a field is required)
- `packages/shared/**`
- Stream B files (prop JSON, audio, character tint)

## Context docs to read
- `docs/ws8-amend/01_sequence.md` (RNDR-011 section)
- `docs/ws8-amend/00_decisions.md` (D-A01)
- `packages/render-three/src/zone-roots.ts` (weight 0 = invisible)

## Canon references
- D-A01, 07 content loading

## Contracts consumed
- `setActiveZones({ zoneId, weight })`

## Contracts produced or changed
- None in shared.

## Content IDs touched
- Reads `zone.north_entrance` and `zone.hallway_north_1`. No edits.

## Exit gate
From the courtyard the hallway is visible. Test asserts hallway weight > 0 when boot zone is courtyard.

## Falsifier
Hallway remains weight 0 and contributes no pixels.
