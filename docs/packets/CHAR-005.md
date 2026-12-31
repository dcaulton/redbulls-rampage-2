# TASK PACKET: CHAR-005 — Stance or simple animation on glTF

## Packet ID
CHAR-005

## Workstream
Stream B

## Objective
Player and authority glTF show a readable stance or simple animation state.

## Owned files / paths
- `packages/render-three/src/gltf-character.ts` or the animation module
- `apps/web/src/renderer-setup.ts` (stance/anim call site only)
- `docs/packets/CHAR-005.md`
- `PACKETS.md` (this row)

## No-touch files / paths
- `assets/characters/**`
- Stream A files
- `packages/content/**`
- `packages/shared/**`

## Context docs to read
- `docs/ws8/01_sequence.md` (CHAR-005 section)
- `docs/packets/VIS-001.md`
- `docs/context/02_CHARACTERS.md`

## Canon references
- D-804 (prior wave), D-904

## Contracts consumed
- Existing stance on render entity
- Character asset source

## Contracts produced or changed
- None in shared.

## Content IDs touched
- Reads existing character records. No edits.

## Exit gate
Stance or movement change produces a visible difference on the glTF.

## Falsifier
Stance changes in data; drawn mesh identical.
