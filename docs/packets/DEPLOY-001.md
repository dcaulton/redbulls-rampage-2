# TASK PACKET: DEPLOY-001 — Container image and Kubernetes manifests

## Packet ID
DEPLOY-001

## Workstream
Deployment — the last row of the Wave 1 table, and the first artifact in this repo that is allowed to
serve a human being.

## Objective
Turn 09:140-142 and D-708's deployment clause into something that can be applied: a container that
builds from `pnpm build` output and serves it unprivileged, plus a rendered, schema-valid k8s surface
whose ingress answers to `redbulls-rampage.dcaulton.dev`. Also retire the last architectural skip in
CI: `docker:build` has been a skip record since ARCH-001 wired it, and a gate that skips is a gate that
has never been wrong about anything.

## Owned files / paths
- `deploy/docker/Dockerfile` (created) — two-stage node+pnpm build → `nginxinc/nginx-unprivileged`,
  non-root, read-only fs, `GIT_SHA` build arg (07:447-454)
- `deploy/docker/nginx.conf` (created) — SPA fallback, gzip, `/healthz`, cache policy, security headers
- `.dockerignore` (created) — deliberately excludes `node_modules/` and **`dist/`**, see F-6
- `deploy/k8s/base/{namespace,deployment,service,ingress,kustomization}.yaml` (created, 07:472-487)
- `deploy/k8s/base/configmap-nginx.yaml` (generated — see "Changing the nginx config" in `deploy/README.md`)
- `deploy/k8s/gen-configmap.mjs` (created) — ConfigMap generator + `--check` drift mode
- `deploy/k8s/overlays/prod/kustomization.yaml`, `overlays/local/{kustomization,ingress-local,deployment-local}.yaml` (created)
- `deploy/README.md` (created) — the apply/rollback/runbook, and the three undecided values
- `tools/ci/docker-build.sh` (rewritten) — builds for real and asserts on the artifact
- `package.json` — `docker:build` unchanged in name; the script it points at changed meaning
- `tools/ci/skip-gate.mjs` — Architecture-owned; loses its `docker:build` entry
- `tools/ci/README.md` — skip policy note, gate row, `#docker:build` section
- `docs/packets/DEPLOY-001.md`, `PACKETS.md`

## No-touch files / paths
- `packages/**`, `apps/web/src/**` — nothing in the game needed to change to be deployable, and nothing
  was changed to make the packaging easier.
- `docs/context/**` — read-only for agents (08:417). Two documentation corrections are filed as CCRs at
  the bottom instead of being applied here.
- `eslint.config.js` — `deploy/k8s/gen-configmap.mjs` trips its `no-console` rule and its Node-globals
  block, both scoped to `tools/ci/**/*.mjs`. The fix is inside my own file (`import process from
  "node:process"`, `process.stdout/stderr.write`, matching the validator CLIs), not in widening a ruleset
  Architecture owns. See F-4.
- `playwright.config.ts`, `e2e/**` — the smoke gate is SMOKE-001's; this packet only reads its verdict.

## Context docs to read
- Required: 07_TECH_ARCHITECTURE.md 440-500 (Build and Deployment, monorepo layout, environments),
  09_ACCEPTANCE_AND_RISKS.md 130-150 (Wave 1 deploy criteria, the risk register),
  08_AGENT_WORKFLOW.md (453 skip rules, 410 sequencing, 417 read-only context)
- Also: 07:131-160 (boot sequence — what `/healthz` is standing in for), 07:399 (the error screen a bad
  deploy would show)

## Canon references
- 07:443 (the `deploy/` layout this packet implements, including `docker/` and `k8s/base/`),
  07:447-454 (Dockerfile contract), 07:455-462 (nginx serving contract), 07:461 (immutable tags),
  07:465-470 (environments), 07:472-487 (namespace/deployment/service/ingress contract),
  07:489 (the three values 07 explicitly leaves open)
- 09:140-142 (Wave 1 deploy acceptance: image builds, serves, ingress named), D-708, D-909
- 08:453 (a skipping gate must report why — the rule this packet shrinks rather than adds to)

## Contracts consumed
- `apps/web/dist` — the only input. The image copies it; it does not rebuild it in CI's place.
- Vite build output shape: content-hashed `assets/*` + unhashed `index.html`. The entire cache policy is
  written against that split, so a Vite `build.assetsDir` or hashing change is a breaking change for
  `deploy/docker/nginx.conf`, not a cosmetic one.
- `nginxinc/nginx-unprivileged`'s contract: listens on 8080, runs as uid 101, `pid` in `/tmp`.

## Contracts produced or changed
- New artifact: `rbr2-web:<tag>`. `RBR2_DOCKER_IMAGE` and `RBR2_DOCKER_CMD` are the gate's knobs.
- New gate behaviour: `pnpm docker:build` fails (not skips) when the image is root, when `apps/web/dist`
  is missing, or when the bundle is not inside the image. `tools/ci/skip-gate.mjs` lost its last
  container entry; `docker:build` must not reappear there.
- New invariant: `deploy/docker/nginx.conf` is law, `base/configmap-nginx.yaml` is generated.
  `node deploy/k8s/gen-configmap.mjs --check` is the drift gate, ready to wire into CI by whoever wants it.
- New namespace contract: `redbulls-rampage` carries `pod-security.kubernetes.io/enforce: restricted`.
  Every securityContext field in `deployment.yaml` exists because that policy would otherwise evict the pod.
## Deliverable
`deploy/` as described above, the rewritten `docker:build` gate, this packet file, and the tracker
update. No game code changed. No CI deploy job exists — see `deploy/README.md#nothing-here-applies-itself`
for why that is deliberate rather than unfinished.

## Acceptance tests
- Container: `pnpm docker:build` → PASS, `rbr2-web:ci`, `user=101`, 93 MiB uncompressed. The gate's own
  assertions (non-root user; `index.html`, `assets/`, the nginx config and its `/healthz` location present
  inside the image) are what make that line mean more than "docker exited 0".
- Served behaviour, against the running container on `:18080`: `/healthz` → `200 ok` with
  `Cache-Control: no-store`; `/` and `/index.html` → `no-cache`; `/assets/index-*.js` → exactly **one**
  `Cache-Control: public, max-age=31536000, immutable`; the Rapier chunk → `Content-Encoding: gzip`;
  `/some/deep/link?renderer=webgl2` → `200 text/html`; `/assets/nope-DEADBEEF.js` → `404` (the SPA
  fallback correctly does **not** swallow missing assets); `/.git/config` → `403`; `id` inside the
  container → `uid=101(nginx)`; `nginx -t` clean.
- Browser, the only test that could catch a header policy that breaks the app: Chrome 159 loaded the page
  from the container. **0 CSP violations** after F-1. Its dumped DOM was byte-identical (7,568 bytes) to
  the same build served by `vite preview` — the server the e2e gate certifies — so the container is not
  quietly serving a different app.
- Manifests: `kustomize build overlays/prod` and `overlays/local` both exit 0; `kubeconform -strict
  -schema-location default` reports **5 resources, Valid: 5, Invalid: 0, Errors: 0** for each. Rendered
  prod carries `replicas: 2`, the SHA-tagged image, `runAsNonRoot: true`, `readOnlyRootFilesystem: true`,
  the ConfigMap mount, `ingressClassName` and the FQDN.
- ConfigMap drift: `node deploy/k8s/gen-configmap.mjs --check` exits 0.

## Definition of done checklist
- [x] Lint passes — `deploy/k8s/*.mjs` included
- [x] Typecheck passes — unchanged; no TypeScript added
- [x] Unit tests — n/a. The artifacts are declarative; the tests that matter are the gate's assertions on
      the image and schema validation of the manifests, both run above.
- [x] Integration tests — n/a
- [x] Content validation passes — unchanged
- [x] Build passes
- [x] **Container build passes — for the first time, as a real gate and not a skip record**
- [x] Playwright smoke unaffected — the app was untouched; the container/DOM comparison above stands in
      for re-running it
- [x] Debug labels — n/a, no new entities
- [x] Docs updated — this file, `PACKETS.md`, `tools/ci/README.md`, `deploy/README.md`
- [x] No-touch paths untouched
- [x] No new canon invented — the three values 07:489 leaves open are stated as assumptions, not decisions

## Scope budget
Planned 3h, took ~5h. The overage is environment discovery: this workspace's shell is a Flatpak sandbox
whose container runtime lives on the host, which cost one wrong diagnosis (F-6) before the real cause
surfaced. The artifacts were not the hard part; establishing what "verified" can mean here was.

## Notes / open questions

**Findings, ordered by how much they would have hurt.**

- **F-1 — the first CSP broke the app, and my reasoning for it was wrong.** I wrote `style-src 'self'`
  believing CSP governs inline `<style>` elements and `style` attributes, and that JS assigning
  `element.style` sits outside it. It does not: CSP folds `CSSStyleDeclaration` into
  `style-src`/`style-src-attr`. Chrome said so against the running container — *"Applying inline style
  violates the following Content Security Policy directive 'style-src 'self''… The action has been
  blocked"*, sourced from `assets/index-*.js`, the app's own bundle. Every runtime-sized HUD panel would
  have lost its styling in production while the deployment looked perfectly healthy. Fixed with
  `'unsafe-inline'`; tightening to hashes or a nonce needs a build-time manifest of style sites, which
  nothing owns. That is a real loosening of the policy and is written as such in the config header.
- **F-2 — `expires 1y;` plus `add_header Cache-Control` emitted two `Cache-Control` headers on every
  asset.** Legal, invisible, and exactly the contradictory pair that makes an intermediary cache pick
  arbitrarily. Measured: header count 2 → 1 after dropping `expires`.
- **F-3 — the retired gate's own comment cited a path that is not in the canon.**
  `tools/ci/docker-build.sh` said "07 specifies `deploy/Dockerfile`". 07:443 says
  `deploy/docker/Dockerfile`, with manifests in `deploy/k8s/base` (07:472). Built at the canon path and
  rewrote the comment rather than moving the file to match a stale note.
- **F-4 — lint caught a config question I had walked past.** `deploy/k8s/gen-configmap.mjs` failed with 8
  `no-undef` errors: eslint.config.js declares Node globals and lifts `no-console` for
  `tools/ci/**/*.mjs` only. The tempting fix was to widen that Architecture-owned ruleset to `deploy/**`.
  The honest one was inside my own file — `import process from "node:process"`, plus
  `process.stdout/stderr.write` — which is also what the validator CLIs already do. Config untouched.

- **F-5 — the ConfigMap drift check can lie, and I made it lie.** My first checks were
  `gen-configmap && gen-configmap --check` in one command: that regenerates and then compares the file
  against itself, so it is guaranteed green while the committed file is stale. It was — the committed
  ConfigMap predated the CSP fix and would have deployed the broken policy from F-1 while every check
  said IN SYNC. `--check` only means something run alone. Whoever wires this into CI must give it its own
  step; `deploy/README.md` says so explicitly.
- **F-6 — two filesystem traps that will bite whoever writes the CD job.** This workspace's shell is a
  Flatpak sandbox: a host-spawned runtime cannot see the sandbox's private `/tmp` (every
  `-v /tmp/x:/x` came back empty), and `docker run -v $HOME/…:/d` mounted a directory the container could
  not read. I first blamed SELinux and was wrong (`getenforce` → `Disabled`); the cause is the home mount
  not permitting daemon traversal. What works today is streaming the tree in on stdin —
  `tar -C deploy -cf - k8s | docker run -i … 'tar -xf - && kustomize build'` — which is how every
  kustomize/kubeconform number below was produced. A runner outside the sandbox will not need this.
- **F-7 — kustomize's `images:` transformer rejects `pullPolicy` in the version bundled by
  `alpine/k8s:1.31.9`** (`invalid Kustomization: json: unknown field "pullPolicy"`). `overlays/local`
  sets `imagePullPolicy` with a patch instead, which works on any version. Recorded so nobody
  "simplifies" it back into the transformer.
- **F-8 — the skip ledger is local, append-only state, so it reads as status when it is only history.**
  `artifacts/gate-skips.json` (gitignored — `artifacts/` is `.gitignore:15`, and `git ls-files artifacts/`
  returns nothing) still carries five `docker:build` skip records dated 2026-12-13 even though that entry is
  gone from `tools/ci/skip-gate.mjs` and the gate now builds. Anyone asking "is the image built in CI?" by
  grepping the ledger gets the wrong answer. Nothing pruned here: it is untracked local state and `tools/ci`
  owns the format. `tools/ci/README.md` points at the script as the live set.
- **F-9 — my own first commit did not do what its message said, and the second one fixes it.** Commit
  `1d4cf87` claimed "Retired skip-gate entries: `docker:build`/`deferred_until_ci_runtime` and
  `deploy:apply`/`no_ci_runtime`". Only half-true: the diff added the explanatory comment above `SKIP_REASONS`
  and never removed the `"docker:build"` key from it (`git show --stat` shows `9 +++++++++`, zero
  deletions), so the file contradicted itself for one commit. And there was never a `deploy:apply` entry —
  neither in `SKIP_REASONS` nor in the pre-DEPLOY-001 `docker-build.sh` (`git show 144f852:tools/ci/docker-build.sh`
  has no such string). The follow-up commit deletes the real entry, leaving `perf` and `assets`. Recorded
  here rather than quietly amended, because a force-push over a branch a reviewer may have fetched is worse
  than a wrong bullet in a message, and because the lesson is the one 08:453 is already about: the *record*
  of what a gate did has to be as careful as the gate.

**Not verified, and only your cluster can.** 09:140-142 is *not* closed by this branch. Schema-valid
manifests and a container that serves correctly on `:18080` are the most this machine can prove. Still
open, and 07:489 deliberately left them open: (1) which registry the cluster can pull from — assumed
`docker.io/dcaulton/*`, the only credential in `~/.docker/config.json`; (2) `kubectl get ingressclasses`
— base says `nginx`; (3) whether a ClusterIssuer exists and its name — the annotation is present and
commented out, and HSTS deliberately waits for that answer, because a wrong HSTS on a parent domain is
browser-cached and not fixable server-side.

**CCR for the context docs (08:417 — reported, not applied).** 07:443-469's `deploy/` tree lists
`docker/Dockerfile`, `docker/nginx.conf`, `k8s/base/`, `k8s/overlays/`. This packet adds
`k8s/gen-configmap.mjs` and `deploy/README.md`, both load-bearing — the ConfigMap is generated, and the
three open values need one place to be written down. If that tree is meant to be exhaustive, add them; if
illustrative, no change. Second: 07:455-462 specifies nginx serving and cache policy but says nothing
about security headers, which turned out to be the part capable of breaking the app (F-1). A line there
would save the next packet the rediscovery.

**Deliberate non-scope.** No CD job, no push step, no cert-manager manifests, no NetworkPolicy, no PDB,
and no `.dockerignore` exception for host-built `dist/` — that shortcut is how an image ends up serving a
bundle nothing built. Rationale in `deploy/README.md#deliberately-absent`.

## Close-out
Branch `task/DEPLOY-001-container-and-manifests`, measured on its head: `pnpm lint` clean (after F-4),
`pnpm typecheck` clean across all projects plus `tsconfig.tests.json`, **803 unit tests (39 files)** and
**39 integration tests (6 files)** passing, `pnpm content:validate` at 10 files / 227 records / **0
errors** / 13 warnings (the pre-existing PRNK-001 debt, untouched here), `pnpm build` emitting the same
chunk hashes as prior packets (`rapier-tMBXwmGl.js` 4,336.73 kB, `index-BABwwBF5.js` 822.60 kB —
byte-stable hashes are what make the immutable-tag rule worth following), and
`node deploy/k8s/gen-configmap.mjs --check` exiting 0 run standalone (F-5).

`pnpm docker:build` → **PASS: `rbr2-web:ci`, `user=101`, 93 MiB uncompressed**. Verified inside the baked
image, not just the source: `unsafe-inline` present in all three CSP headers, and `expires 1y` present
only inside the comment explaining why the directive is absent. Manifests: `overlays/prod` and
`overlays/local` each render **5 resources** and pass `kubeconform --strict` at **5 valid / 0 invalid /
0 errors**.

Browser: `pnpm test:e2e` → **7 passed** (~8.5 s) against `vite preview` of the same `dist` the image
copies, and Chrome 159 loading the container's own output on `:18080` reported **0 CSP violations** with a
dumped DOM byte-identical to the `vite preview` DOM — that comparison is how F-1 and F-2 were caught rather
than shipped.

Commit accounting: the numbers above were measured on `1d4cf87`. `43a947c` (finding F-9) and `8d44e9b`
(tracker) change only `tools/ci/skip-gate.mjs`, `tools/ci/README.md` and these two docs — no manifests, no
Dockerfile, no nginx config — and `pnpm lint`, `node deploy/k8s/gen-configmap.mjs --check` and
`RBR2_NO_SKIPS=1 pnpm docker:build` (PASS, `user=101`, 93 MiB) were re-run green on the pushed head.

