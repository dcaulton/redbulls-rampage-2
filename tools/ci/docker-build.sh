#!/usr/bin/env bash
# docker:build gate (wired by ARCH-001, made real by DEPLOY-001).
#
# ARCH-001 wired this gate to skip while deploy/ did not exist. `deploy/docker/Dockerfile` has now
# landed, so the gate builds the image and asserts three things about it rather than trusting that
# `docker build` exiting 0 meant something: the build actually happened, the thing that serves traffic
# is not root (07:450), and the static bundle really is inside the image (07:458).
#
# ARCH-001's note here claimed 07 specifies `deploy/Dockerfile`. It does not — 07:443 specifies
# `deploy/docker/Dockerfile`, and 07:472 puts the manifests under deploy/k8s/base. The gate probes the
# canon path now. If this line ever disagrees with 07, 07 wins; do not move the spec to match the gate.
#
# 08:453 still governs the only remaining skip: a machine with no container runtime at all. That skip
# reports why, and RBR2_NO_SKIPS=1 turns it red for release builds (tools/ci/README.md#skip-policy).
set -euo pipefail

cd "$(dirname "$0")/../.."

DOCKERFILE=deploy/docker/Dockerfile
IMAGE_TAG=${RBR2_DOCKER_IMAGE:-rbr2-web:ci}
BUILD_ARGS=(--build-arg "GIT_SHA=${GITHUB_SHA:-$(git rev-parse --short HEAD 2>/dev/null || echo unknown)}")

if [[ ! -f "$DOCKERFILE" ]]; then
  # The Dockerfile is gone but this gate is not. skip-gate.mjs no longer carries a docker:build entry
  # (DEPLOY-001 removed it), so this prints "no implementation wired / unowned" — which is the honest
  # description of a repo whose Dockerfile went missing, and should read as alarming.
  node tools/ci/skip-gate.mjs docker:build "docker build --file $DOCKERFILE --tag $IMAGE_TAG ."
  exit 0
fi

# RBR2_DOCKER_CMD names the runtime invocation. It exists because the workstation this project is
# developed on runs its shell inside a Flatpak sandbox, where the container runtime is on the host
# rather than in the sandbox:
#
#   RBR2_DOCKER_CMD='flatpak-spawn --host docker' pnpm docker:build
#
# The auto-detection below normally finds that on its own. Note for anyone hitting a confusing
# "context not found": a host-spawned runtime sees the host filesystem, so a build context inside the
# sandbox's private /tmp does not exist for it. $PWD under the real home directory is shared; /tmp is
# not. That failure names a path, not a Dockerfile, which is how to recognise it.
DOCKER_CMD=${RBR2_DOCKER_CMD:-}
if [[ -z "$DOCKER_CMD" ]]; then
  if command -v docker >/dev/null 2>&1; then
    DOCKER_CMD=docker
  elif command -v flatpak-spawn >/dev/null 2>&1 && flatpak-spawn --host docker version >/dev/null 2>&1; then
    DOCKER_CMD='flatpak-spawn --host docker'
    echo "docker:build: no docker in this environment; using the host runtime via flatpak-spawn."
  elif [[ "${RBR2_NO_SKIPS:-0}" == "1" ]]; then
    echo "docker:build: FAILED — RBR2_NO_SKIPS=1 but no container runtime was found." >&2
    exit 1
  else
    node tools/ci/skip-gate.mjs docker:build "docker build --file $DOCKERFILE --tag $IMAGE_TAG ."
    echo "  detail: no docker CLI, and no host runtime reachable through flatpak-spawn." >&2
    exit 0
  fi
fi

# The image is static files only, so the bundle must exist before the build. Deliberately an error
# and not a skip: someone ordered the gates wrong, and that is not the gate's problem to paper over.
if [[ ! -d apps/web/dist ]]; then
  echo "docker:build: apps/web/dist missing — run pnpm build first." >&2
  exit 1
fi

echo "docker:build: building $IMAGE_TAG from $DOCKERFILE"
# shellcheck disable=SC2086  # DOCKER_CMD is a command word list by design ("flatpak-spawn --host docker")
$DOCKER_CMD build --file "$DOCKERFILE" "${BUILD_ARGS[@]}" --tag "$IMAGE_TAG" .

# --- assertions on the artifact, because `docker build` succeeding is not the same as shipping -----
RUNTIME_USER=$($DOCKER_CMD image inspect "$IMAGE_TAG" --format '{{.Config.User}}')
case "$RUNTIME_USER" in
  "" | "0" | "root" | "0:0")
    echo "docker:build: FAILED — image runs as '$RUNTIME_USER'. 07:450 requires unprivileged nginx." >&2
    exit 1
    ;;
esac

# The two files that make this image the app rather than a stock nginx. If a .dockerignore rule or a
# stage rename ever drops the bundle, this catches it here instead of at the first HTTP request.
# shellcheck disable=SC2086
$DOCKER_CMD run --rm --entrypoint sh "$IMAGE_TAG" -ec '
  test -f /usr/share/nginx/html/index.html || { echo "index.html missing from image" >&2; exit 1; }
  test -d /usr/share/nginx/html/assets     || { echo "hashed assets missing from image" >&2; exit 1; }
  test -f /etc/nginx/conf.d/default.conf   || { echo "nginx.conf missing from image" >&2; exit 1; }
  grep -q "healthz" /etc/nginx/conf.d/default.conf || { echo "/healthz location missing" >&2; exit 1; }
'

SIZE=$($DOCKER_CMD image inspect "$IMAGE_TAG" --format '{{.Size}}')
echo "docker:build: PASS — $IMAGE_TAG, user=$RUNTIME_USER, $((SIZE / 1024 / 1024)) MiB uncompressed"

