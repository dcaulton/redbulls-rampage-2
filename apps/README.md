# `apps/`

Two applications, and they are not the same kind of thing.

| App | Package | What it is | Shipped? |
| --- | --- | --- | --- |
| [`web/`](web/README.md) | `@rbr2/web` | The game: the composition root that builds the renderer, physics world, loop, HUD, save and cutscene manager and wires them together | Yes — this is the deploy image |
| [`character-designer/`](character-designer/README.md) | `@rbr2/character-designer` | A dev-only tool for editing a character's `prefab` and watching the real renderer build it | **No** — `pnpm build` never builds it, and it is not in the container |

There is deliberately no third kind here. `apps/` is where concrete adapters are allowed to meet; the
rule that `packages/*` may import only `@rbr2/shared` exists so that all of this composition lives in
one file (`web/src/boot.ts`) and nowhere else. See [docs/ARCHITECTURE.md](../docs/ARCHITECTURE.md).

## Commands (from the repo root)

```bash
pnpm dev          # vite dev server for @rbr2/web (the game)
pnpm build        # tsc --noEmit && vite build → apps/web/dist
pnpm preview      # serve apps/web/dist
pnpm --filter @rbr2/character-designer dev   # the designer, on its own port
```

Both apps also carry `typecheck`, which `pnpm typecheck` runs across the workspace via `pnpm -r`.

## Rules that apply to both

- **Apps never import each other.** The designer imports `@rbr2/render-three` and `@rbr2/charpipe`
  (dev-only); it does not import `@rbr2/web`, and `@rbr2/web` must never import the designer. That
  separation is the only reason the designer can hold a full editor UI without costing the game a
  kilobyte.
- **Apps own the DOM.** `packages/*` stay DOM-free; anything that touches `document`, `navigator`,
  `localStorage` or `requestAnimationFrame` lives here so the packages stay testable in `node`.
- Test files inside `apps/**` may import `@rbr2/testing`; production code in `apps/` may not.

## Where the truth lives

- Runtime behaviour, honest state: [docs/STATE_OF_THE_GAME.md](../docs/STATE_OF_THE_GAME.md)
- Structure and seams: [docs/ARCHITECTURE.md](../docs/ARCHITECTURE.md)
- Commands and URL flags: [docs/RUNNING.md](../docs/RUNNING.md)
