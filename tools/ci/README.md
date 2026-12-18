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
  **Correction from DEPLOY-001:** that packet landed the container gate but deliberately did not add a
  release-tag workflow, so nothing in CI sets `RBR2_NO_SKIPS=1` yet — the flag is honoured by the gates and
  driven by humans (`RBR2_NO_SKIPS=1 pnpm docker:build`). Wiring the tag trigger is still open; see
  `deploy/README.md` "no CD job".

## Gate inventory

| Gate | Command | Needs | Status today |
| --- | --- | --- | --- |
| Lint | `pnpm lint` | eslint 9 flat config + import-boundary rules | runs |
| Typecheck | `pnpm typecheck` | `pnpm -r typecheck` + `tsconfig.tests.json` | runs |
| Unit | `pnpm test` | `vitest.config.ts` | runs |
| Integration | `pnpm test:integration` | `vitest.integration.config.ts` | runs |
| Content validation | `pnpm content:validate` | `packages/content/json/**` | runs (since CONTENT-001) |
| Asset manifest | `pnpm assets:validate` | `assets/characters/manifest.json` | runs (since CHRP-003; used to skip → ART-001) |
| Build | `pnpm build` | `apps/web` | runs |
| Container | `pnpm docker:build` | `deploy/docker/Dockerfile` + a container runtime | runs (since DEPLOY-001) |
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

Superseded by CHRP-003. `assets/` now exists — `assets/characters/manifest.json` plus `roger` and
`generic_hall_monitor`, each a `_body_base.glb` and a `_binder.json`, 64,844 bytes and 968 triangles in
total — and `pnpm assets:validate` runs the real validator against them (1 manifest, 2 entries, 0 errors).
The root script calls `@rbr2/asset-manifest` directly, so the gate has not passed through this file since
the assets landed; the `.glb` files themselves are produced by `tools/charpipe` and compared by its
`--check` mode, which has no root script yet (XWR-5).

What is still open here: `SKIP_REASONS.assets` in `skip-gate.mjs` is stale — it still claims
"assets/ does not exist", and nothing invokes that key any more. Deleting the entry is a follow-up commit;
leaving a skip reason that describes a state the repo no longer has is the kind of claim this file is
supposed to keep honest. All five content character records do resolve to a committed body — `charpipe`
dedupes identical prefabs, so `generic_principal`, `generic_student` and `generic_teacher` build *into*
`char.generic_hall_monitor` — which means four of the five characters currently look identical. Distinct
generics, VFX and audio media are still unowned (ART-001 plus CONTENT-001 for content-side id rules).

### docker:build

`pnpm docker:build` builds `deploy/docker/Dockerfile` (07:443) as `rbr2-web:ci` and then asserts on the
artifact rather than trusting exit code 0: the runtime user is not root (07:450), and `index.html`,
`assets/`, the nginx config and its `/healthz` location are actually present inside the image. It must
run after `pnpm build`, because the image copies `apps/web/dist` (the workflow already orders it).

DEPLOY-001 wired this and deleted the `docker:build` entry from `skip-gate.mjs`; like `e2e`, it must not
come back. A container that was never built being reported as "skipped" and then reaching a cluster is a
worse failure than a red PR.

One legitimate skip remains: a machine with no container runtime at all (`docker` absent, and no host
runtime reachable through `flatpak-spawn`). It prints why. `RBR2_NO_SKIPS=1` turns it into a failure.

Knobs:

- `RBR2_DOCKER_IMAGE` — tag to build, default `rbr2-web:ci`.
- `RBR2_DOCKER_CMD` — the runtime invocation. This project's dev box is a Flatpak-sandboxed shell whose
  container runtime lives on the host, which the script auto-detects; set it explicitly to
  `flatpak-spawn --host docker` to force it. Caveat worth knowing before the confusing error: a
  host-spawned runtime sees the host filesystem, so a build context under the sandbox's private `/tmp`
  does not exist for it. Contexts under the real home directory are shared.

What this gate does **not** do: push, or apply anything to a cluster. `deploy/**` is applied by a human
— see `deploy/README.md`.

## Local usage

```bash
pnpm lint && pnpm typecheck && pnpm test && pnpm test:integration && pnpm build
pnpm content:validate && pnpm assets:validate && pnpm docker:build && pnpm test:e2e

# `test:e2e` needs a build to preview, so order it after `pnpm build` — the Playwright
# webServer runs `vite preview`, which refuses to start on an empty `apps/web/dist`.

# Prove the gates are not skipping quietly before a release. After DEPLOY-001 the only gate left that
# can skip is `assets:validate` (ART-001) and `perf`; docker:build now fails rather than skipping if
# this machine has no container runtime:
RBR2_NO_SKIPS=1 pnpm docker:build
```

`artifacts/` is gitignored; `gate-skips.json` is uploaded as a workflow artifact
rather than committed.
