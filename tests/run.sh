#!/bin/bash
# Runs the simulations against ../build/claude-tab (run ../build.sh first).
# Needs Node.js; installs jsdom into tests/node_modules on first run.
set -uo pipefail
T="$(cd "$(dirname "$0")" && pwd)"
B="$(cd "$T/.." && pwd)/build"
[ -d "$T/node_modules/jsdom" ] || (cd "$T" && npm install --silent)

run() { echo "== $1"; (cd "$T" && node "${@:2}") 2>&1 | grep -E "^(PASS|FAIL|\?)"; }
run "panel rebind + getCurrent"     sim-rebind.js       "$B/claude-tab/vivaldi-panel-rebind.js"
run "dictation fix"                 sim-voice.js        "$B/claude-tab"
run "Android: open Claude tab directly" sim-android-open.js "$B/claude-tab"
run "link without tabId"            sim-tab-direct.js   "$B/claude-tab"
run "login patches"                 sim-auth-patch.js   "$B/claude-tab"
run "timing trace"                  sim-trace.js        "$B/claude-tab"
run "no self-rebind"                sim-tab-rebind.js   "$B/claude-tab"
run "features fast copy"            sim-fast-store.js   "$B/claude-tab"
