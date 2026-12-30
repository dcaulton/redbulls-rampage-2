# TASK PACKET: PRNK-005 — Visible prank effect

## Packet ID
PRNK-005

## Workstream
Architecture (`apps/web`)

## Objective
Make `prank.fire_alarm` produce a visible, named effect that does not require reading logs. The
debug panel fire button and the in-game prompt must share the effect.

## Owned files / paths
- `apps/web/src/fire-alarm-wiring.ts` and/or `apps/web/src/prank-wiring.ts`
- A small new module under `apps/web/src/` if a clean split is clearer
- Debug panel fire button (extends DEV-001)
- `docs/packets/PRNK-005.md`
- `PACKETS.md` (this row)

## No-touch files / paths
- `packages/game-core/src/pranks/**`
- `packages/shared/**`
- `packages/content/json/pranks/**` (do not add effect-step ids)

## Context docs to read
- Required: `docs/ws7/01_sequence.md` (PRNK-005 section)
- Also: `docs/context/04_PRANKS_AND_STUNTS.md`, `docs/packets/DEV-001.md`

## Canon references
- D-305, D-306 (alarm is detected, source unknown)
- D-802 (no new start path)

## Contracts consumed
- Prank executor effect-stage signal (existing)
- Existing fire-alarm blink wiring

## Contracts produced or changed
- One named effect constant and its trigger. No shared-contract change.

## Content IDs touched
- Consumes `prank.fire_alarm`. Does not author new records.

## Design notes
See `docs/ws7/01_sequence.md` PRNK-005 section. Pick one effect (flash, subtitle, or prop highlight).
Do not implement all three.

## Exit gate
Panel fire produces the effect. A test asserts the effect is requested on the alarm's effect stage.

## Falsifier
Heat/score change and nothing else on screen does.
