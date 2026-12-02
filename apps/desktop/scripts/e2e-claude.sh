#!/bin/sh
# The end-to-end run with a real agent through the whole stack: the app (GTK,
# under xvfb-run on a machine without a display) → angel-native → the compiled
# sidecar → oar's Claude adapter → the `claude` CLI. Screenshots and the data
# directory are left in $OUT (default: a temporary directory).
#   AGENT=claude MODEL=haiku sh scripts/e2e-claude.sh
set -e
cd "$(dirname "$0")/.."
OUT=${OUT:-$(mktemp -d)}
mkdir -p "$OUT/data" "$OUT/shots" "$OUT/proj"
( cd "$OUT/proj" && git init -q && printf 'def greet(name):\n    return "hi " + name\n' > greet.py && git add . \
  && git -c user.name=e2e -c user.email=e2e@example.invalid commit -qm init )
export ANGEL_DATA_DIR="$OUT/data" ANGEL_E2E_SHOTS="$OUT/shots" ANGEL_E2E_CWD="$OUT/proj"
export ANGEL_E2E_AGENT=${AGENT:-claude} ANGEL_E2E_MODEL=${MODEL:-haiku}
export ANGEL_E2E_PROMPT=${PROMPT:-'Use the Bash tool to run `ls -la`, then use the Edit tool to add a one-line docstring to greet() in greet.py. Then reply with one short sentence.'}
if [ -n "$DISPLAY" ] || [ "$(uname)" != Linux ]; then
  nsh test App.test.tsx --target "${TARGET:-$(uname | tr A-Z a-z | sed s/darwin/macos/)}"
else
  GTK_A11Y=none NO_AT_BRIDGE=1 xvfb-run -a -s "-screen 0 1400x900x24" dbus-run-session -- nsh test App.test.tsx --target linux
fi
echo "screenshots: $OUT/shots  data: $OUT/data  project: $OUT/proj"
( cd "$OUT/proj" && git diff --stat )
