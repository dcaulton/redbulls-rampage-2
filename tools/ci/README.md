# CI gates

Wired by `.github/workflows/ci.yml` (runs on every PR to `main` and every push
to `main`). Every gate in `08_AGENT_WORKFLOW.md:453` is present here as either a
real command or a **loud skip**.

## Skip policy

`08_AGENT_WORKFLOW.md:453` allows the CI skeleton to ship gates that skip —
"some allowed to skip with reasons" — but a silent `exit 0` is how a green
pipeline starts lying. So:

- `tools/ci/skip-gate.mjs` is the **only** place allowed to green-light a gate
  that did not run. It prints `SKIPPED — not a pass`, the reason, the owning
  packet, and appends a record to `artifacts/gate-skips.json`.
- The workflow renders that file into the run summary, so a PR that merged with
  four skipped gates says so on its face.
- `RBR2_NO_SKIPS=1` turns every skip into a failure. It is `0` for PRs and
  should be `1` for release tags (owned by `DEPLOY-001`).

## Gate inventory

| Gate | Command | Needs | Status today |
| --- | --- | --- | --- |
| Lint | `pnpm lint` | eslint 9 flat config + import-boundary rules | runs |
| Typecheck | `pnpm typecheck` | `pnpm -r typecheck` + `tsconfig.tests.json` | runs |
| Unit | `pnpm test` | `vitest.config.ts` | runs |
| Integration | `pnpm test:integration` | `vitest.integration.config.ts` | runs |
| Content validation | `pnpm content:validate` | `packages/content/json/**` | runs (since CONTENT-001) |
| Asset manifest | `pnpm assets:validate` | `assets/manifest.json` | skip → ART-001 |
| Build | `pnpm build` | `apps/web` | runs |
| Container | `pnpm docker:build` | `deploy/Dockerfile` | skip → DEPLOY-001 |
| Browser smoke | `pnpm test:e2e` | built `apps/web/dist` + Chrome/SwiftShader | runs (since SMOKE-001) |

### e2e

`pnpm test:e2e` runs `playwright test` against the **built** `apps/web/dist`, served by
`vite preview` (`playwright.config.ts`, `e2e/smoke.spec.ts`). SMOKE-001 landed it and deleted the
`e2e` / `test:e2e` entries from `skip-gate.mjs`; they must not come back. A gate that runs and is
recorded as skipped is precisely the lie this directory exists to prevent.

Two properties are load-bearing:

- **`?renderer=webgl2` is authoritative.** `apps/web/src/dev-flags.ts` treats it as a demand, not a
  preference: if WebGL2 cannot be provided, boot shows the 07:399 error screen and the gate goes red
  rather than quietly testing a backend nobody asked for (08:446 names the WebGL2 fallback as the
  thing that must pass). Chrome therefore runs with `--use-gl=angle --use-angle=swiftshader
  --enable-unsafe-swiftshader --ignore-gpu-blocklist`; `--enable-unsafe-swiftshader` became mandatory
  in Chrome M137, so a driver update can turn this gate red without anything in the repo changing.
- **The browser is the host's Chrome** (`channel: "chrome"`), so the gate never downloads a Playwright
  browser. `RBR2_E2E_CHANNEL=` (empty) selects Playwright's own Chromium instead, which then needs
  `npx playwright install --with-deps chromium`. `RBR2_E2E_PORT` moves the preview server off 4173.

One worker, no retries: the tick-rate and freeze assertions are timing assertions, and two browsers on
one CPU make them lie. Video is off because Playwright renders it with a bundled ffmpeg binary — the
same download this gate avoids — so failures carry a trace (`pnpm exec playwright show-trace
artifacts/playwright/<test>/trace.zip`) and a screenshot instead. The workflow uploads
`artifacts/playwright*`.

What the browser still cannot drive — walking Roger, pulling a prank, because boot's loop registers
only physics and heat — is a **coverage gap** recorded in `docs/packets/SMOKE-001.md` and annotated on
the run itself, not a skipped gate.

### perf

No frame-time budget harness exists. Measuring the empty driver loop would
produce a number with no meaning, so nothing is asserted. No Wave 1 packet owns
this; it belongs on the backlog behind the slice.

### assets

`assets/` does not exist — no art pipeline, no manifests. The validator CLI is
real and unit-tested; it just has nothing to read yet. Owner: ART-001 (unowned
art packet) plus CONTENT-001 for content-side id rules.

### docker:build

`tools/ci/docker-build.sh` builds `deploy/Dockerfile` only if it exists; until
the Deployment workstream lands `deploy/**` it skips with a reason. Once it
exists the gate also requires `apps/web/dist`, so it must run after `pnpm build`
(the workflow already orders it that way).

## Local usage

```bash
pnpm lint && pnpm typecheck && pnpm test && pnpm test:integration && pnpm build
pnpm content:validate && pnpm assets:validate && pnpm docker:build && pnpm test:e2e

# `test:e2e` needs a build to preview, so order it after `pnpm build` — the Playwright
# webServer runs `vite preview`, which refuses to start on an empty `apps/web/dist`.

# Prove the gates are not skipping quietly before a release:
RBR2_NO_SKIPS=1 pnpm docker:build   # exits 1 while deploy/** has not landed
```

`artifacts/` is gitignored; `gate-skips.json` is uploaded as a workflow artifact
rather than committed.
