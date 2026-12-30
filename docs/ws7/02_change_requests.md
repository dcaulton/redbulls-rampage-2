# Wave 7 change requests

Edits this wave wants and may not make itself. A packet that needs one of these files the request
rather than editing the file. None of these block `DEV-001`.

## CR-7-1 — Authority state force method

`AUTH-004` may need a way to force the authority state machine into `patrol`, `suspicious`, or
`chase` for debug use. If that method does not already exist on the machine in
`packages/game-core/src/authorities/`, the packet files this request rather than adding a public
force API that other systems might call.

Preferred resolution (in order):
1. Emit an event the machine already listens for, from `apps/web`.
2. Add a debug-only method on `GameHandle` in `apps/web` that the panel calls.
3. Only if both are impossible, request a package-local method in game-core that is not part of the
   shared contract.

Owner: Architecture / game-core if a package edit is required. Otherwise the packet closes it inside
`apps/web`.

## CR-7-2 — Overlay text child

`DEV-001` introduces `#debug-text` as the place the overlay line is written when the panel is
upgraded. Any later packet that writes to `debugRoot.textContent` directly will wipe the controls.
All overlay writes must go through `writeDebugOverlay` (or an equivalent that prefers the child).
`DEV-001` itself makes the change in `boot.ts`. This request is for any other writer discovered
later.

## CR-7-3 — Visual fallback labelling

`VIS-001` wants the debug panel to say when the capsule path was taken. If the character visual
report already exposes this (RNDR-005's `chars:` segment), the packet reads it. If it does not, the
packet files this request rather than reaching into `packages/render-three`.
