#!/bin/sh
# Builds the image for amd64 and arm64 and pushes it to GitHub Container Registry.
# Usage: tools/publish-image.sh [version]     e.g. tools/publish-image.sh 0.1.0
#
# Needs a GitHub token that may write packages:
#   gh auth refresh -s write:packages
#   gh auth token | docker login ghcr.io -u <your-github-user> --password-stdin
set -eu

IMAGE="${IMAGE:-ghcr.io/p4xx07/pokecollection}"
VERSION="${1:-}"
cd "$(dirname "$0")/.."

set -- -t "$IMAGE:latest"
[ -n "$VERSION" ] && set -- "$@" -t "$IMAGE:$VERSION"

docker buildx build \
  --platform linux/amd64,linux/arm64 \
  --label "org.opencontainers.image.source=https://github.com/p4xx07/pokecollection" \
  "$@" --push .
