# TASK PACKET: AUTH-004 — Readable authority state

## Packet ID
AUTH-004

## Workstream
Architecture (`apps/web`) with a possible game-core request

## Objective
Make the authority's current state visible on screen and forceable from the debug panel, without
changing how suspicion accrues in normal play.

## Owned files / paths
- `apps/web/src/renderer-setup.ts` (state cue)
- `apps/web/src/boot.ts` (debug force path, if needed)
- Debug panel control strip (extends the surface DEV-001 created)
- `docs/packets/AUTH-004.md`
- `PACKETS.md` (this row)

## No-touch files / paths
- `packages/shared/**`
- `packages/content/**`
- Production transition logic in `packages/game-core/src/authorities/state-machine.ts` (file CR-7-1
  instead of editing it)

## Context docs to read
- Required: `docs/ws7/01_sequence.md` (AUTH-004 section), `docs/ws7/00_decisions.md` (D-803)
- Also: `docs/context/03_CORE_LOOP.md` (authority loop), `docs/packets/DEV-001.md`

## Canon references
- D-307 (state machine), D-803 (readability before polish)

## Contracts consumed
- `handle.patrol.snapshot()` (`live`, `state`, `position`, `entityId`)

## Contracts produced or changed
- None in `packages/shared`. A debug-only force method on the handle is allowed.

## Content IDs touched
- None.

## Design notes
See `docs/ws7/01_sequence.md` AUTH-004 section. Prefer a DOM label or existing renderer marker. Prefer
an existing event or a handle method over a new public API on the state machine.

## Exit gate
Forcing "chase" from the panel updates the on-screen cue. A test covers the force path without a
browser.

## Falsifier
Forcing chase produces no visible difference outside the overlay text.
