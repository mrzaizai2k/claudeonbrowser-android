#!/bin/bash
# Runs the simulations against the builds in ../build (run ../build.sh first).
# Needs Node.js; installs jsdom into tests/node_modules on first run.
set -uo pipefail
T="$(cd "$(dirname "$0")" && pwd)"
B="$(cd "$T/.." && pwd)/build"
[ -d "$T/node_modules/jsdom" ] || (cd "$T" && npm install --silent)

run() { echo "== $1"; (cd "$T" && node "${@:2}") 2>&1 | grep -E "^(PASS|FAIL|\?)"; }
run "panel rebind + getCurrent"   sim-rebind.js     "$B/claude-patched/vivaldi-panel-rebind.js"
run "popup size controls"         sim-size.js       "$B/claude-popup-resize/popup-size.js"
run "dictation fix"               sim-voice.js      "$B/claude-popup-resize"
run "direct open (p6 logic)"      sim-fast.js       "$B/claude-popup-fast"
run "direct open from plain path" sim-p7.js         "$B/claude-popup-fast"
if [ -d "$B/claude-float" ]; then
  run "float box"    sim-box.js          "$B/claude-float/float-box.js"
  run "float worker" sim-float-worker.js "$B/claude-float"
fi
