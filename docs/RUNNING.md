# Running this repo

Every command, what it proves, and what it costs. The CI job in
[`.github/workflows/ci.yml`](../.github/workflows/ci.yml) runs the same `pnpm` scripts, so local and
CI never diverge (D-809).

## Requirements

| | |
| --- | --- |
| Node | 24.x — `.nvmrc` and `.tool-versions` both pin **24.22.1**; `engines` requires `>=24` |
| pnpm | `>=12` (`packageManager: pnpm@12.29.0`); the workspace globs `apps/*`, `packages/*`, `tools/*` |
| Optional | Docker for `docker:build`; Chrome (or Playwright's Chromium) for `test:e2e` |

`pnpm install` then `pnpm -r typecheck` is the fastest way to prove the workspace links resolved.

## The daily loop

```bash
pnpm dev                  # apps/web  -> http://localhost:5173  (vite dev, HMR)
pnpm dev:designer         # character designer -> http://localhost:5174
pnpm lint                 # eslint . (incl. the import-boundary rules)
pnpm typecheck            # every workspace project + tsconfig.tests.json
pnpm test                 # vitest "unit": packages/apps/tools src/**/*.test.ts
pnpm test:integration     # vitest "integration": test/**/*.test.ts
```

Unit tests run in `node` — no browser, no GPU, no WASM — which is why every adapter seam in `boot()`
is injectable ([apps/web/README.md](../apps/web/README.md)).

## The apps

| App | Dev | Preview | Built by root `pnpm build`? |
| --- | --- | --- | --- |
| `apps/web` | `pnpm dev` :5173 | `pnpm preview` :4173 | **Yes** — `pnpm build` is `pnpm --filter @rbr2/web build` |
| `apps/character-designer` | `pnpm dev:designer` :5174 | `pnpm preview:designer` :4174 | No. `pnpm build:designer` runs it on request; it has no CI coverage |

`apps/web/vite.config.ts` sets COOP/COEP headers on the dev server because WebGPU needs a secure
context; `localhost` qualifies, LAN access does not unless you enable https.

## URL flags (dev page only)

Parsed in [apps/web/src/dev-flags.ts](../apps/web/src/dev-flags.ts). An unparseable value never
changes behaviour — it prints a note and falls back to "not requested".

| Flag | Effect |
| --- | --- |
| `?renderer=webgpu` / `webgl2` / `auto` | Authoritative backend request. Boot **refuses to substitute** and shows the 07:399 error screen if the machine cannot run it. `auto` = ignore memory, use detection. |
| `?quality=high` / `medium` / `low` / `auto` | Pins a quality tier and persists it to the save. `auto` = ignore the saved preference. |
| `?debug=0` / `1` | Default for the debug panel, but a saved `settings.showDebugOverlay` wins in both directions. It is a **default, never a live override** — the in-page key below is the only thing that changes the panel once a save has recorded a value (CORE-003, D-772). |
| `?cam=over_shoulder` / `classic` / `close` / `wide`, `?cam=wide:9`, or a bare `?cam=6` | Boots the camera rig framed as that preset (RNDR-004, D-726). `preset:distance` — and a bare distance, which keeps the shipped `over_shoulder` — also sets the arm length, clamped to 0.5–40 m. `?cam=pitch:…` — the spelling this packet's first draft used — is **not** accepted: pitch travels with the preset now, so it only prints a note. `?cam=` itself is new on `RNDR-004`; `main` had no camera flag at all. The boot line reports the winner and what chose it (`camera-framing: close — ?cam=`). The middle row of the rule, `settings.cameraPreset`, is read but not yet writable: `SaveSettings` declares no such field (RNDR-004 finding **F-1**). |

The debug panel is the one flag with an in-game counterpart: the **backtick** key (`` ` ``, `KeyboardEvent.code`
`Backquote`) toggles it — on the fixed loop, during a cutscene included, one toggle per physical press however long
the key is held. The press writes `settings.showDebugOverlay`, so the choice survives a reload and outranks the flag
in both directions. The panel reports which of the two is showing: `debug: on (save)` once a player has decided,
`debug: off (?debug=, unrecorded)` while the build is still answering for it (CORE-003, D-772).

## CI gates

Baselines re-measured by `CLEAN-003` on `a8b2cc4` (2026-12-30), one `pnpm <gate>` per row. `docker:build`
was **not run** on this box — no Docker daemon — and keeps the row it had.

| Command | Proves | Baseline on trunk |
| --- | --- | --- |
| `pnpm lint` | Style **and** the import-boundary rules | clean |
| `pnpm typecheck` | 16 workspace projects + the root test config | clean |
| `pnpm test` | 96 files / 2,282 unit tests | green |
| `pnpm test:integration` | 23 files / 153 cross-package tests | green |
| `pnpm content:validate` | The shipped pack validates: 16 files, 528 records, 0 errors | 3 warnings — `vfx.steam_burst`, `vfx.stink_cloud`, `item.bottle_rocket`, all unresolved content references |
| `pnpm assets:validate` | `assets/**/manifest.json` ids and paths resolve | 1 manifest, 5 entries, 0 errors, 0 warnings |
| `pnpm build` | The web bundle: 146 modules, ~4.3 MB of it Rapier WASM | `rapier-*` 4,336.73 kB, `index-*` 1,051.13 kB, `gltf-loader-*` 47.05 kB |
| `pnpm docker:build` | The nginx image builds and runs as uid 101 | needs a Docker daemon |
| `pnpm test:e2e` | 26 Playwright smoke tests against `vite preview` of the built app | 26/26 in ~2.1 min |

Only two gates may still skip, and only loudly: `perf` and `assets`
([tools/ci/README.md](../tools/ci/README.md)). `RBR2_NO_SKIPS=1 <gate>` turns any permitted skip red —
use it before a release tag.

## Tools

| Command | What it does |
| --- | --- |
| `pnpm content:validate` | `tools/content-validate` over `packages/content/json` |
| `pnpm assets:validate` | `tools/asset-manifest` over `assets/` |
| `pnpm --filter @rbr2/charpipe start -- --check --json` | Rebuild every asset **in memory** and hash-compare with what is committed under `assets/`; writes nothing. Measured: `recordsFound: 5, built: 2, triangles: 968, bytes: 64844, exit: 0`. **No root `char:build` / `char:check` exists yet** — that is XWR-5, which is why the converter is invoked like this |
| `pnpm --filter @rbr2/charpipe start -- --pack packages/content/json --out /tmp/charout --json` | Rebuild every `.glb` into a scratch directory. Flags: `[--pack <dir>] [--schema-dir <dir>] [--out <dir>] [--only\|--record <char.id>] [--json] [--check]` |
| `node tools/ci/skip-gate.mjs <name>` | The only thing allowed to green-light an unrun gate; always prints a reason |

`--check` is the character gate worth wiring: it is the only thing that would notice a committed `.glb` that
no longer matches its prefab, and today neither CI nor a root script runs it. `SKIP_REASONS.assets` in
`skip-gate.mjs` still claims `assets/` does not exist — stale since CHRP-003, and the entry is dead code
because `pnpm assets:validate` calls the tool directly. Deleting it is a follow-up commit.

Before comparing generated models with the committed ones, run charpipe into a temp directory — never
over `assets/` ([assets/README.md](../assets/README.md)).

## Browser smoke

```bash
pnpm build && pnpm test:e2e
```

Order matters: Playwright's `webServer` runs `vite preview`, which refuses to start over an empty
`apps/web/dist`. One worker, no retries, ANGLE/SwiftShader flags so WebGL2 exists on a machine with no
GPU — `--enable-unsafe-swiftshader` is required on Chrome 137+, and without it the app boots to the
error screen and the gate measures nothing.

| Env var | Default | Purpose |
| --- | --- | --- |
| `RBR2_E2E_PORT` | `4173` | Preview port the spec drives |
| `RBR2_E2E_CHANNEL` | `chrome` | `chrome` uses the host browser; unset uses Playwright's own Chromium |

Reports land in `artifacts/playwright-report` (`pnpm e2e:report`).

## Container

`pnpm docker:build` (→ `tools/ci/docker-build.sh`) builds `rbr2-web:ci` and asserts uid 101. It skips
with a reason on a box with no container runtime, and `RBR2_NO_SKIPS=1` makes that red. Nothing here
pushes or deploys — [deploy/README.md](../deploy/README.md) covers the manifests and the three values
still missing.

## Troubleshooting

| Symptom | Cause |
| --- | --- |
| "Cannot start" with a Rapier/WASM message | Physics is not optional: a WASM load failure is a fatal boot by design (07:399) |
| WebGL2 unavailable / black canvas | The GPU was blocked. Dev page: try `?renderer=webgl2`. CI: the SwiftShader flags above |
| `pnpm test:e2e` fails instantly | `pnpm build` did not run, so `vite preview` had nothing to serve |
| A gate passes when you did not expect it | Check `tools/ci/skip-gate.mjs` — a skip prints a reason and is **not** a pass |
| `assets:validate` finds no manifests | `assets/` was deleted or regenerated into the wrong layout |
