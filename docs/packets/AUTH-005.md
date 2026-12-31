# TASK PACKET: AUTH-005 — Suspicion and chase feedback

## Packet ID
AUTH-005

## Workstream
Stream A (gameplay loop) — Architecture / game-core

## Objective
Make the authority's suspicion and chase states readable in the world, not only in the debug panel.

## Owned files / paths
- `apps/web/src/authority-feedback.ts` (new)
- `apps/web/src/boot.ts` (one call site only)
- `docs/packets/AUTH-005.md`
- `PACKETS.md` (this row)

## No-touch files / paths
- `packages/render-three/**`
- `packages/audio/**`
- `packages/shared/**`
- `packages/content/**`
- Stream B files (`renderer-setup.ts` crowd/character branches, `gltf-character.ts`)

## Context docs to read
- `docs/ws8/01_sequence.md` (AUTH-005 section)
- `docs/ws8/00_decisions.md` (D-903)
- `docs/packets/AUTH-004.md`

## Canon references
- D-307, D-303, D-903

## Contracts consumed
- `handle.patrol.snapshot()`
- Existing authority events if present

## Contracts produced or changed
- Shell-local feedback cue. No shared contract change (file CR-8-4 if one is required).

## Content IDs touched
- None.

## Exit gate
Forcing chase or raising suspicion changes a world cue. Test covers cue selection.

## Falsifier
Patrol and chase look identical outside the panel.
