# `tools/` — offline Node code, never in the bundle

Five workspace packages. They import `@rbr2/shared` and nothing else from `@rbr2/*` (lint-enforced), they
run under `node --experimental-strip-types` against TypeScript sources, and **none of them is reachable
from `apps/web`** — a tool that leaks into the game bundle is a bug.

| Tool | Package | Root script | What it checks or produces |
| --- | --- | --- | --- |
| [`charpipe/`](charpipe/) | `@rbr2/charpipe` | *(none — see below)* | `prefab` → 16-node rigid assembly → `.glb` + binder sidecar |
| [`content-validate/`](content-validate/) | `@rbr2/content-validate` | `pnpm content:validate` | Every file in `packages/content/json` against `packages/content/schemas`, plus cross-reference checks |
| [`asset-manifest/`](asset-manifest/) | `@rbr2/asset-manifest` | `pnpm assets:validate` | `assets/characters/manifest.json` — ids resolve, files exist, files are read back |
| [`ci/`](ci/README.md) | *(not a package)* | `pnpm docker:build` | `docker-build.sh`, `skip-gate.mjs`, and the gate conventions |
| [`dev-fixtures/`](dev-fixtures/) | `@rbr2/dev-fixtures` | *(none)* | One `src/index.ts` of fixtures. **Nothing imports it today** — listed as housekeeping debt |

## Running the gates directly

```bash
pnpm content:validate    # → 12 file(s), 316 record(s), 0 error(s), 13 warning(s)
pnpm assets:validate     # → 1 manifest(s), 2 entry(s), 0 error(s), 0 warning(s)

# The converter has no root script yet (debt XWR-5). Invoke it through the workspace filter:
pnpm --filter @rbr2/charpipe start -- --check --json     # rebuild in memory, hash-compare with assets/, write nothing
pnpm --filter @rbr2/charpipe start -- --only char.roger --out /tmp/out --json   # rebuild one record somewhere else
```

`charpipe --check` is currently the strongest character gate in the repo — 5 char records, 2 distinct
bodies, 968 triangles, 64,844 bytes, exit 0 — and it is not wired into CI or into a root script. Making it
one is a one-line `package.json` change plus a workflow step.

Flag set (`tools/charpipe/src/cli.ts:4-6`): `[--pack <dir>] [--schema-dir <dir>] [--out <dir>]
[--only|--record <char.id>] [--json] [--check]`. Defaults are the content pack and `assets/`, which is why
a bare `--check` is the useful invocation.

## Why `content:validate` prints 13 warnings

They are all the same shape: a prank or prop **references an id that no content record declares** —
`cue.fire_bell_loop`, `vfx.steam_burst`, `bark.student_panic`, `item.bottle_rocket`. The references are
correct as intent; the records for audio cues, VFX and items do not exist yet, because audio is still a
placeholder package and there is no item/VFX content kind. The validator reports them as warnings rather
than errors precisely so the pack stays green while those kinds are unauthored — but they are the honest
list of what the shipped pranks still cannot actually play.

## Conventions for a new tool

- Copy `tools/asset-manifest/` (the smallest): `package.json` with `typecheck` + `start`, `bin`,
  `tsconfig.json`, `src/cli.ts` parsing `argv` by hand, `src/index.ts` as the importable surface.
- Emit a machine-readable `--json` summary and a nonzero exit on findings, so the gate is usable from CI
  without parsing prose.
- Tests beside the source (`src/*.test.ts`) run in the root unit project; they get fixtures from the
  package itself, not from `@rbr2/testing`.
