# deploy/

Container and cluster artifacts for RBR2. Landed by **DEPLOY-001** (07:440-489, 09:140-142, D-708, D-909).

```
deploy/
  docker/Dockerfile        multi-stage: node+pnpm build → unprivileged nginx (07:447-454)
  docker/nginx.conf        static serving, gzip, /healthz, cache policy, security headers
  k8s/base/                namespace, deployment, service, ingress, configmap (07:472-487)
  k8s/overlays/prod/       the environment behind redbulls-rampage.dcaulton.dev
  k8s/overlays/local/      a throwaway kind/minikube cluster, no registry or DNS needed
  k8s/gen-configmap.mjs    regenerates base/configmap-nginx.yaml from docker/nginx.conf
```

## Nothing here applies itself

There is **no deploy job in CI** and no push step. `pnpm docker:build` builds the image and asserts on
it; it does not upload it. A human applies these manifests. That is deliberate for a first deployment on
a self-hosted cluster whose ingress class is still unknown (below) — automating a path that has never
been walked once is how a cluster ends up with a broken Ingress at 1am. A CD job is a follow-up packet,
not a leftover of this one.

## Three values this packet could not decide

07:489 leaves these open ("deployment-environment details, not game architecture blockers"). Each is a
named assumption with exactly one place to change it, rather than a silent guess:

| Open question | Assumed here | Change it in |
| --- | --- | --- |
| Container registry | `docker.io/dcaulton/*` — the one registry this workstation is already authenticated to (`~/.docker/config.json`) | `k8s/base/kustomization.yaml` → `images: newName` |
| Ingress class | `nginx` | `k8s/base/ingress.yaml` → `ingressClassName`; confirm with `kubectl get ingressclasses` |
| TLS issuer | none wired; the `cert-manager.io/cluster-issuer` annotation is present but commented out | uncomment it in `k8s/base/ingress.yaml`, then add HSTS (note at that file's end) |

If the cluster cannot pull anonymously from Docker Hub, this is yours to wire too:

```bash
kubectl -n redbulls-rampage create secret docker-registry regcred \
  --docker-server=docker.io --docker-username=<user> --docker-password=<token>
```
…then add `imagePullSecrets: [{name: regcred}]` to the pod spec. It is absent from the base because
declaring a Secret that does not exist fails every pod with `ImagePullBackOff` — louder and more
misleading than the missing-credential error you would actually want.

## Build and verify locally

```bash
pnpm build && pnpm docker:build        # rbr2-web:ci, plus the gate's own assertions
docker run -d --name rbr2 -p 8080:8080 rbr2-web:ci
curl -fsS localhost:8080/healthz                                    # -> ok
curl -sI localhost:8080/ | grep -i cache-control                    # -> no-cache
curl -sI localhost:8080/assets/$(ls apps/web/dist/assets | grep '^index-.*\.js$' | head -1) \
  | grep -i cache-control                                           # -> public, max-age=31536000, immutable
curl -s -o /dev/null -w '%{http_code}\n' localhost:8080/deep/link   # -> 200 (SPA fallback)
curl -s -o /dev/null -w '%{http_code}\n' localhost:8080/assets/nope.js  # -> 404, not the fallback
docker exec rbr2 id                                                 # -> uid=101(nginx)
docker rm -f rbr2
```

On a Flatpak-sandboxed shell (this project's dev box) prefix the docker commands with
`flatpak-spawn --host` and keep build contexts under the real home directory — the host runtime cannot
see the sandbox's private `/tmp`.

## Deploy

```bash
# 1. build and push with an immutable SHA tag (07:461 — never :latest)
pnpm build && pnpm docker:build
docker tag rbr2-web:ci docker.io/dcaulton/redbulls-rampage:$(git rev-parse --short HEAD)
docker push docker.io/dcaulton/redbulls-rampage:$(git rev-parse --short HEAD)

# 2. point the overlay at exactly that tag, then apply
cd deploy/k8s/overlays/prod
kustomize edit set image rbr2-web=docker.io/dcaulton/redbulls-rampage:$(git rev-parse --short HEAD)
kustomize build . | kubectl apply -f -
kubectl -n redbulls-rampage rollout status deployment/rbr2-web

# 3. prove it (09:142, D-909)
curl -fsS https://redbulls-rampage.dcaulton.dev/healthz
```

Commit the tag change `kustomize edit set image` makes. The overlay in git is then the only record of
what is live, which is what a rollback reads.

Rollback is `kubectl -n redbulls-rampage rollout undo deployment/rbr2-web`, or re-apply the overlay at
the previous SHA. Because `maxUnavailable: 0` means both new replicas must pass the `/healthz` readiness
probe before an old one retires, a bad image stalls at one unreplaced replica rather than emptying the
service.

## Changing the nginx config

`deploy/docker/nginx.conf` is the single source of truth. The cluster mounts the ConfigMap over the
image's copy, so regenerate and apply together:

```bash
node deploy/k8s/gen-configmap.mjs          # rewrite base/configmap-nginx.yaml
node deploy/k8s/gen-configmap.mjs --check  # drift check, usable in CI
kubectl -n redbulls-rampage apply -f deploy/k8s/base/configmap-nginx.yaml
kubectl -n redbulls-rampage rollout restart deployment/rbr2-web   # REQUIRED
```

The restart is not ceremony. A ConfigMap volume update lands in the mounted file, but nginx keeps
serving whatever it already parsed; editing the ConfigMap without a rollout is the one change in this
directory that can look applied while not being.

## Verified on this machine, and what was not

Verified against the built image (`rbr2-web:verify`, same Dockerfile and config as `rbr2-web:ci`):
container serves as `uid=101(nginx)`; `/healthz` → 200 `ok`; `/` and `/index.html` → `no-cache`;
`/assets/*` → one `Cache-Control: public, max-age=31536000, immutable`; the Rapier chunk → gzip; deep
link → 200 HTML; missing asset → 404; `/.git/config` → 403; `nginx -t` clean. Chrome 159 loaded the page
from the container with **0 CSP violations**, and its rendered DOM was byte-identical to the same build
served by `vite preview` (the server the e2e gate certifies), so the container is not serving a subtly
different app. Both overlays render with `kustomize build` and pass `kubeconform --strict` at 5/5.

Not verified, and it needs your cluster: that the Ingress class name is right, that a certificate is
issued, that the registry is reachable from the nodes, and that the URL actually serves. 09:140-142 is
only closed when `https://redbulls-rampage.dcaulton.dev/healthz` answers.

## Deliberately absent

- **No HSTS.** TLS termination is unverified and `dcaulton.dev` is a parent domain with other services
  under it. Browsers cache HSTS; a wrong choice here is not fixable from the server side.
- **No CD job** (above), no cert-manager manifests, no NetworkPolicy, no PodDisruptionBudget. The
  namespace already enforces `pod-security.kubernetes.io/enforce: restricted`.
- **No sourcemap suppression.** The build ships `sourcemaps: true`, so `*.js.map` is public. Fine for an
  internal pre-release build; if that changes it is a Vite build flag, not an nginx rule.
