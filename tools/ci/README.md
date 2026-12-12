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
| Content validation | `pnpm content:validate` | `packages/content/json/**` | skip → CONTENT-001 |
| Asset manifest | `pnpm assets:validate` | `assets/manifest.json` | skip → ART-001 |
| Build | `pnpm build` | `apps/web` | runs |
| Container | `pnpm docker:build` | `deploy/Dockerfile` | skip → DEPLOY-001 |
| Browser smoke | `pnpm test:e2e` | Playwright + drivable loop | skip → SMOKE-001, CORE-002 |

### e2e

Playwright is not a dependency yet and `apps/web` has no gameplay to drive;
ARCH-001 shipped the boot shell only. Owner: **SMOKE-001** (Wave 1 order 14),
which needs GRND-001, RNDR-001, CORE-002, PRNK-001 and UI-001 first. The smoke
target is the vertical slice in `08_AGENT_WORKFLOW.md:431-445`, and 08:444/08:63
leave "which scenario is the CI gate" as an open workflow TODO.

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

# Prove the gates are not skipping quietly before a release:
RBR2_NO_SKIPS=1 pnpm test:e2e
```

`artifacts/` is gitignored; `gate-skips.json` is uploaded as a workflow artifact
rather than committed.
