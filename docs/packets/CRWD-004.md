# TASK PACKET: CRWD-004 — Legible crowd presence

## Packet ID
CRWD-004

## Workstream
Architecture (`apps/web`)

## Objective
Make crowd presence legible: the panel reports why the count is what it is, and a non-zero count
corresponds to at least one visible entity.

## Owned files / paths
- `apps/web/src/renderer-setup.ts` (presence cue or entity-path fix)
- Debug panel crowd line (extends DEV-001)
- `docs/packets/CRWD-004.md`
- `PACKETS.md` (this row)

## No-touch files / paths
- `packages/content/json/**` (no new crowd members)
- `packages/game-core/src/crowd/**` unless a one-line read-only helper is unavoidable
- `packages/shared/**`

## Context docs to read
- Required: `docs/ws7/01_sequence.md` (CRWD-004 section)
- Also: `docs/packets/DEV-001.md`

## Canon references
- D-803 (readability before polish)

## Contracts consumed
- `handle.crowd.snapshot()` (`target`, `live`, `members`)

## Contracts produced or changed
- None in shared. Panel text format is shell-local.

## Content IDs touched
- None.

## Design notes
See `docs/ws7/01_sequence.md` CRWD-004 section. Distinguish "none authored", "waiting", and "K of N".

## Exit gate
Panel text matches `snapshot().live`. When `live > 0`, a crowd entity exists.

## Falsifier
Panel count and rendered entities disagree.
