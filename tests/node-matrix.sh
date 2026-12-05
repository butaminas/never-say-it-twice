#!/usr/bin/env bash
# Runs the plugin's unit tests on every Node version we test against, in Docker (alpine + git).
#
#   tests/node-matrix.sh              22.0.0 22 23 24 25 26
#   tests/node-matrix.sh 22 26        only these
#
# Supported: 22, 24, 26 (maintained lines). 23 and 25 are end-of-life: tested, not supported.
set -uo pipefail
REPO="$(cd "$(dirname "$0")/.." && pwd)"
VERSIONS=("$@"); [ ${#VERSIONS[@]} -gt 0 ] || VERSIONS=(22.0.0 22 23 24 25 26)
command -v docker >/dev/null && docker info >/dev/null 2>&1 || { echo "Docker is not running."; exit 2; }

status=0
for v in "${VERSIONS[@]}"; do
  img="nsit-node:$v"
  if ! docker image inspect "$img" >/dev/null 2>&1; then
    printf 'FROM node:%s-alpine\nRUN apk add --no-cache git\nRUN git config --global user.name test && git config --global user.email test@example.invalid\n' "$v" \
      | docker build -q -t "$img" - >/dev/null || { echo "node $v: could not build the image"; status=1; continue; }
  fi
  out="$(docker run --rm -v "$REPO:/repo:ro" -w /repo "$img" sh -c 'node --version; node --test tests/unit/*.test.mjs' 2>&1)"
  rc=$?
  ver="$(printf '%s\n' "$out" | head -1)"
  summary="$(printf '%s\n' "$out" | grep -E '^(ℹ|#) (pass|fail) ' | tr '\n' ' ')"
  if [ $rc -eq 0 ]; then echo "PASS  node $v ($ver)  $summary"; else echo "FAIL  node $v ($ver)  $summary"; printf '%s\n' "$out" | grep -E '^✖' | head -10; status=1; fi
done
exit $status
