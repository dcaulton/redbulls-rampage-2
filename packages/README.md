# `packages/` — the engine, by boundary

Nine real packages and two placeholders. Each is an npm workspace package with its own `package.json`,
`tsconfig.json`, `src/`, and tests living **beside** the code (`*.test.ts` inside `src/`). All of them run
in `node` under the root `vitest.config.ts` — no DOM, no GPU, no WASM — which only works because of the
seams in [apps/web](../apps/web/README.md).

## The rule that makes this possible

`packages/*/src` may import **`@rbr2/shared` and nothing else** from `@rbr2/*`. `packages/shared/src` may
import nothing at all. This is lint-enforced in
[eslint.config.js](../eslint.config.js); the whole layout depends on it, so "I just needed the renderer
types" is a change request, not an import. No relative imports across packages, either — import
`@rbr2/<name>`.

## The packages

| Package | src / test lines | What it owns | Reached from the game? |
| --- | --- | --- | --- |
| `shared` | 938 / 383 | Every cross-package interface and type: `events.ts` (`GameEventMap`), `renderer.ts`, `physics.ts`, `geometry.ts`, `ids.ts`, `save.ts`, `boot.ts`, `cutscene.ts`, `audio.ts`, `input.ts`. Architecture owns this package alone (D-811) | Yes, everywhere |
| `game-core` | 3,131 / 4,331 | Engine-agnostic gameplay: `core/` (`fixed-loop`, `event-bus`, `heat`, `sim-step`, `save/`, `debug-overlay`), `authorities/` (`state-machine`, `movement`, `tuning`), `pranks/` (`definition`, `executor`). 12 test files | Partially — loop, bus, heat, save, overlay. **The authority machine and prank executor are never constructed** |
| `render-three` | 3,424 / 3,188 | The only package allowed to import `three` (`^0.187.0`): WebGPU + WebGL2 backends, quality tiers, budgets, `hallway-stub`, `entity-visuals`, `camera-rig`, `zone-roots`, `vfx-ledger`, `pose-buffer`, `gltf-loader` / `gltf-character` / `character-budget` / `binder` consumption | Partially — backend, hallway, primitive entities. **The glTF character path is never called** |
| `physics-rapier` | 878 / 747 | Rapier (`@dimforge/rapier3d-compat@0.21.0`) behind `shared`'s `IPhysicsWorld`: capsule bodies, grounded state, raycast, shape query, per-body collider/channel filters | Yes — **one body**, the player capsule. No static colliders are created |
| `ui` | 1,591 / 915 | The HUD as pure state + render instructions (`hud-state`, `hud-render`, `hud-mount`, `hud-copy`, `hud-styles`) over a `DomSurface` the app supplies. Never touches `document` | Yes — but score, prank prompt and heat-capped popups have no producer |
| `cutscene` | 1,008 / 1,081 | Timeline playback, `pause-gate`, `watched` records, skip semantics. Takes definitions as data; never imports the content pack | Yes, and unreachable: nothing triggers a cutscene |
| `content` | 171 / 134 | The content pack: `json/**` (12 files, 316 records) + `schemas/*.schema.json` (7), plus the frozen record kinds and `SHIPPED_CUTSCENES` | One constant. Zones, props, world flags unused |
| `audio` | 18 / 0 | **Placeholder** (ARCH-001). Declares the bus names: `master`, `music`, `sfx`, `bark`, `redbulls`, `ui`, `ambience` | No |
| `input` | 22 / 0 | **Placeholder** (ARCH-001). Declares `DEFAULT_BINDINGS` (W/A/S/D, Space, E, F, Shift, Escape). Its own header says "no Wave 1 packet currently owns this package — raised as change request CR-1" | No |
| `testing` | 882 / 0 | Fakes: `mock-physics`, `mock-renderer`, `mock-input`, `mock-audio`, `test-event-bus`, `fixtures`. Importable **only** from test globs and the root `test/` project | Must never be |

Add a package by copying any existing one's `package.json` + `tsconfig.json` shape; `pnpm-workspace.yaml`
already globs `packages/*`. Then add the eslint edge you need **as a stated change request**, not as a
silent allowance.

## Test conventions

- Tests live beside the code they test (`packages/ui/src/hud-state.test.ts`,
  `packages/game-core/src/core/heat.test.ts`). `__tests__/` directories hold shared doubles only
  (`packages/ui/src/__tests__/hud-test-doubles.ts`).
- Assertions cite the canon line they satisfy (`07:131`, `06:88`) — these are gate assertions, not smoke
  tests, and the citation is how a reviewer checks the claim.
- Run one file from the root: `pnpm test packages/game-core/src/core/heat.test.ts` (the `test` script is
  `vitest run --config vitest.config.ts`, and Vitest treats the argument as a path filter).
- Two projects, deliberately split: `vitest.config.ts` runs `packages/*/src`, `apps/*/src`,
  `tools/*/src` in the `node` environment; `vitest.integration.config.ts` runs only `test/**` and is the
  only project allowed to import `@rbr2/testing`. Both write JUnit XML into `artifacts/`.
- Anything needing two packages working together belongs in the root [test/](../test/README.md) project,
  not in a package.
