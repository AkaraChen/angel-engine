#!/bin/sh
# UI tests headless on this machine: the runner links ext/angel-native, which
# spawns the compiled sidecar with oar's scripted runtime (no agent CLI needed).
# Build the sidecar first: `bun run --filter @angel-engine/server build`.
set -e
cd "$(dirname "$0")/.."
work=$(mktemp -d)
mkdir -p "$work/data" "$work/cwd"
ANGEL_DATA_DIR="$work/data" ANGEL_E2E_CWD="$work/cwd" ANGEL_SERVER_ARGS=--scripted-runtime \
  nsh test "$@"
