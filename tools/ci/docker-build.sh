#!/usr/bin/env bash
# docker:build gate (ARCH-001).
#
# 07_TECH_ARCHITECTURE.md specifies `deploy/Dockerfile` (nginx static + gzip) and
# `deploy/nginx.conf`. That directory is deploy workstream territory and does not
# exist yet, so this gate wires the command and skips with a reason (08 line 453)
# instead of pretending the image built.
set -euo pipefail

cd "$(dirname "$0")/../.."

if [[ "${RBR2_NO_SKIPS:-0}" == "1" && ! -f deploy/Dockerfile ]]; then
  echo "GATE docker:build: FAILED — RBR2_NO_SKIPS=1 but deploy/Dockerfile is missing." >&2
  exit 1
fi

if [[ ! -f deploy/Dockerfile ]]; then
  node tools/ci/skip-gate.mjs docker:build "docker build -t rbr2-web:ci ."
  exit 0
fi

if ! command -v docker >/dev/null 2>&1; then
  node tools/ci/skip-gate.mjs docker:build "docker build -t rbr2-web:ci ."
  echo "  detail: the docker CLI is not available in this runner." >&2
  exit 0
fi

# The image is static-file only, so the web bundle must exist first.
if [[ ! -d apps/web/dist ]]; then
  echo "docker:build: apps/web/dist missing — run pnpm build first." >&2
  exit 1
fi

echo "docker:build: building rbr2-web:ci from deploy/Dockerfile"
docker build --file deploy/Dockerfile --tag rbr2-web:ci .
echo "docker:build: PASS"
