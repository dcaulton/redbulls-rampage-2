# Wave 7 decisions

These are the decisions an implementing agent may rely on. They are not canon; a conflict with a
context doc is a change request, not a silent override.

## D-801 — The debug panel is a development tool, not a HUD

The overlay exists so a developer can see and drive the systems that are already wired. It is not a
player-facing surface. It may overlap the HUD, it may be moved, and it may contain controls that
change sim state. It must never be required for a player to understand the game.

**Cost:** the panel grows pointer events and a drag handle. The existing text-only contract in
`formatDebugOverlay` (`packages/game-core/src/core/debug-overlay.ts`) stays; the shell owns
presentation and controls.

## D-802 — Controls drive existing seams; they do not invent new start paths

Heat and score are already on `GameHandle` for test use (`apps/web/src/boot.ts`). The prank
executor's production start path remains the interaction prompt (D-743). A debug-only fire method on
the handle is acceptable because it lives in `apps/web` and is not a second production entry point.
Authority state forcing, if added, goes through a method the state machine already exposes or through
an event it already listens to. No new cross-package call is introduced. No edit to
`packages/shared`.

## D-803 — Readability before polish

`AUTH-004` and `CRWD-004` make state visible. They do not make the chase feel good or the crowd look
dense. Those are later waves. The exit gate for each is "a developer can tell what the system is
doing without reading source."

## D-804 — Existing glTF is the visual path when present

`VIS-001` does not author new models. It makes the renderer prefer the glTF descriptor over the
capsule when `playerCharacterAssetId` (or the equivalent for the authority) resolves and the asset
source can serve it. The capsule remains the fallback and is labelled as such in the debug panel.

## D-805 — One wave, five packets, no hidden dependencies

The five packets can be implemented in the order in `01_sequence.md`. `DEV-001` is first because the
other four are easier to verify once the panel can drive and display state. `AUTH-004`, `PRNK-005`,
and `CRWD-004` depend on `DEV-001` only for the panel surface they extend. `VIS-001` has no dependency
and may run in parallel.
