# `apps/character-designer` — dev-only character tool

`@rbr2/character-designer` (DSGN-001 / DSGN-002). It exists so a character's body can be designed
against **the renderer that will draw it** rather than against a description of one: you edit a `prefab`,
and `@rbr2/render-three` builds the silhouette in 3D in the same page.

It is a developer tool. It is **not** in the deploy image, `pnpm build` at the repo root never builds it,
and `@rbr2/web` must never import it (07:25). If you find yourself wanting to link it from the game's
front page, that is a product decision — raise it, do not wire it.

```bash
pnpm --filter @rbr2/character-designer dev      # http://localhost:5174
pnpm --filter @rbr2/character-designer typecheck
pnpm --filter @rbr2/character-designer build    # exists for CI parity; not part of any deploy
```

## Files

| File | Lines | Role |
| --- | --- | --- |
| `src/state.ts` | 1,127 | The editor state machine: the record under edit, every legal mutation of a `prefab`, undo, and the dirty/clean contract |
| `src/main.ts` | 1,081 | DOM: the record list, the field panel, the silhouette/3D viewport, the save/download buttons |
| `src/preview.ts` | 766 | Drives the real renderer: request a preview build, feed the model to the glTF character path, frame the camera on the model's AABB |
| `src/io.ts` | 578 | Fetches and validates records through the dev routes; save is a **download**, never a write into the pack |
| `src/silhouette.ts` | 205 | The 2D black-silhouette view (the DSGN-001 readability check) |
| `src/schema.ts` | 105 | Client-side `ajv` check against `char.schema.json` before a build is attempted |
| `src/{state,io,preview,silhouette,dev-route}.test.ts` | 997 | Tests, including the route contract |
| `vite.config.ts` | 417 | The dev-server routes described below |

## The dev-server routes

The designer reads and writes character records through middleware that only exists when a Vite server is
running, because the alternative — importing `@rbr2/content`'s JSON with an `import` statement — would be
a deep cross-package import its exports map does not publish, and writing files from a browser is
exactly what this tool refuses to do.

| Route | Server | Returns |
| --- | --- | --- |
| `GET /__rbr2__/char.schema.json` | dev + preview | `packages/content/schemas/char.schema.json` |
| `GET /__rbr2__/characters` | dev + preview | The char records in `packages/content/json/characters/` |
| `GET /__rbr2__/characters/<id>` | dev + preview | One record |
| `POST /__rbr2__/character-preview/build` | **dev only** | Runs `tools/charpipe` in the dev server (`server.ssrLoadModule`) and returns `{ assetId, glb (base64), binder, bounds, nodes, triangles, materials }`, or a 4xx/5xx with `problems[]` |

Two details that are easy to break:

- `charpipe` is loaded with `server.ssrLoadModule`, **not** `import()` — its barrel re-exports `.js`
  specifiers that plain `import()` from the dev server cannot resolve.
- `checkAssetPair` runs on every preview build. If the container and its sidecar disagree, the panel says
  so instead of drawing half a body, because that specific failure means the pipeline is buggy rather than
  the prefab.

## Why the preview does not use the committed `.glb` files

The designer **converts the prefab on request**, so what you see is what the current `charpipe` would
emit for the record in front of you — not whatever was last committed to `assets/characters/`. The
committed files are the CI-verified artefacts of the same converter. Neither path is reachable from
`@rbr2/web`, which is why the game still draws Roger as a capsule; see
[docs/STATE_OF_THE_GAME.md](../../docs/STATE_OF_THE_GAME.md).
