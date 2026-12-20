# `test/` — cross-package wiring, in `node`

Seven files. This is the **integration** project: `vitest run --config vitest.integration.config.ts`
(`pnpm test:integration`), which includes only `test/**/*.test.ts` and is the only place in the repo allowed
to import [`@rbr2/testing`](../packages/testing/) — the eslint boundaries make deep imports of another
package's internals illegal, so what you can assert from here is exactly "does the public surface of package
A drive package B".

Environment is `node`: no DOM, no GPU, no `requestAnimationFrame`. Tests therefore drive the app through
[`boot(overrides)`](../apps/web/README.md) with fake adapters and manual frame pumps — same composition root
the browser runs, different seams (see
[ARCHITECTURE.md → the seams](../docs/ARCHITECTURE.md#the-seams--how-you-test-a-game-in-node)). The real
Rapier package *is* used here (WASM works in node); real `three` is not.

| File | What it holds up |
| --- | --- |
| [authority-state-machine.test.ts](authority-state-machine.test.ts) | The D-307 authority chain driven over the real fixed loop, frame-rate independence, and the debug-overlay line that reports it |
| [boot-rapier-physics.test.ts](boot-rapier-physics.test.ts) | `boot` wired to **real** Rapier — capsule spawn, gravity on the fixed step, grounded state |
| [core-loop-and-save.test.ts](core-loop-and-save.test.ts) | `boot` plus the fixed loop over mock adapters: tick accounting, pause gate, save/load round-trip |
| [cutscene-pauses-and-skips.test.ts](cutscene-pauses-and-skips.test.ts) | A shipped cutscene definition through the real composition root: sim freezes, skip resumes, watched record persists |
| [hud-mirrors-game-events.test.ts](hud-mirrors-game-events.test.ts) | UI-001: HUD state is derived from bus events, not polled from game objects |
| [input-mock-parity.test.ts](input-mock-parity.test.ts) | `KeyboardMouseInput` and `MockInput` driven by one scripted key/mouse sequence at the same tick boundaries: identical `pressed`/`released`/held/vector traces, identical blind spot — and the only place the two may be named together, since `@rbr2/input`'s own suite may not import `@rbr2/testing` |
| [tooling-gates.test.ts](tooling-gates.test.ts) | The gate CLIs themselves: root-script wiring, exit codes, parseable `--json`, and that a skipped gate *says* `SKIPPED` |

## Conventions

- Name the file after the wiring it proves, not the package it touches — `core-loop-and-save`, not
  `game-core`.
- Cite the canon line in assertions (`07:131`, `06:88`) the way the unit suites do.
- Build the world with `@rbr2/testing` fakes and override only what the test is about; a test that
  constructs its own loop instead of `boot` is testing a copy of the game.
- Timing assertions must pump frames explicitly. Nothing here may depend on wall-clock time — one worker,
  no retries, and CI is a shared CPU.
- If an assertion needs two *packages* but no app, it still belongs here rather than in a package's own
  suite.

Run one file: `pnpm test:integration test/authority-state-machine.test.ts`.
