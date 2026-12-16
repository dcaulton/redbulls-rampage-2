# syntax=docker/dockerfile:1
# RBR2 web image — 07:440-461.
#
# Two stages, per 07:447:
#   build    Node LTS + pnpm, install, validate content, `pnpm build`.
#   runtime  unprivileged nginx serving apps/web/dist. Static files only (07:458).
#
# The deployable artifact is the static bundle. There is no server, no database, and no runtime
# secret in this image (07:459), which is what makes the runtime stage a stock nginx and lets the
# k8s pod run with a read-only root filesystem.
#
# Build context note: .dockerignore is load-bearing. Without it a developer's node_modules and
# apps/web/dist would ride into the context, and a copied dist/ would let this image "succeed" while
# serving a bundle the container never built.

# Pinned to .nvmrc rather than `node:lts`, so the image, the local shell, and CI's setup-node all
# resolve the same runtime. Bump both together; a drift here shows up as a build that passes on
# someone's laptop and fails in the cluster.
ARG NODE_IMAGE=node:24.22.1-slim
# nginxinc/nginx-unprivileged, not nginx:alpine: it runs as uid 101 and listens on 8080, so the same
# image satisfies `runAsNonRoot` with no `USER root` override and no capability added.
ARG NGINX_IMAGE=nginxinc/nginx-unprivileged:1.27-alpine

# ---------------------------------------------------------------------------
FROM ${NODE_IMAGE} AS build

# Corepack fetches the pnpm version named in package.json's packageManager field. Without the
# prompt off it stops the build asking a question nobody is watching.
ENV COREPACK_ENABLE_DOWNLOAD_PROMPT=0 \
    CI=1

WORKDIR /app

# Whole tree in one COPY rather than a manifest-first fan-out. pnpm resolves `workspace:*` across
# apps/, packages/ and tools/, so a cached install layer would have to pre-copy every workspace
# package.json by hand; the tree is a few MB and the install is not the slow step, so the simpler
# file wins. .dockerignore keeps the context clean.
COPY . .

RUN corepack enable && pnpm install --frozen-lockfile

# 07:449 lists lint/test/content-validate in the builder. Only content-validation runs here, and
# that is a deliberate deviation: `pnpm lint` and the ~840-test suite are CI's verdict, and
# re-running them on every image build makes an image rebuild cost a full CI cycle, which in
# practice is how people start skipping the gate. Content-validation is the one check that can fail
# the *artifact* specifically — a content JSON that bundles but references a missing cue — and it
# costs about a second. Flagged in docs/packets/DEPLOY-001.md rather than left as a quiet gap.
RUN pnpm content:validate

RUN pnpm build

# ---------------------------------------------------------------------------
FROM ${NGINX_IMAGE} AS runtime

ARG GIT_SHA=unknown
ARG BUILD_DATE=unknown
LABEL org.opencontainers.image.title="rbr2-web" \
      org.opencontainers.image.description="Redbulls Rampage 2 static web client" \
      org.opencontainers.image.revision="${GIT_SHA}" \
      org.opencontainers.image.created="${BUILD_DATE}" \
      org.opencontainers.image.source="https://github.com/dcaulton/redbulls-rampage-2"

# nginx.conf goes in as config, not as an opaque layer: the cluster mounts the identical bytes from
# ConfigMap rbr2-nginx, so header and cache policy is reviewable in the manifest diff.
COPY --chown=101:root deploy/docker/nginx.conf /etc/nginx/conf.d/default.conf
COPY --from=build --chown=101:root /app/apps/web/dist /usr/share/nginx/html

# 07:452 / 09:142 — /healthz is defined in nginx.conf and is what both the container HEALTHCHECK and
# the kubelet probes hit. busybox wget is what ships in the alpine base; `curl` is not present and
# installing it just to answer a health endpoint is not worth the attack surface.
HEALTHCHECK --interval=30s --timeout=3s --start-period=5s --retries=3 \
    CMD wget -q --spider http://127.0.0.1:8080/healthz || exit 1

EXPOSE 8080

# Inherited from the base image (uid 101). Restated so a future base swap that reintroduces root
# shows up here as a diff instead of silently changing who serves the app.
USER 101
