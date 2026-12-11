#!/bin/bash
# Builds the tab variant (Claude opens directly as a tab on Vivaldi Android).
# Usage: build-tab.sh POPUP_RESIZE_DIR OUTPUT_DIR
#   POPUP_RESIZE_DIR is popup/build-popup.sh output (it already has the
#   dictation fix and the BJe / lastWindow patches).
set -euo pipefail
HERE="$(cd "$(dirname "$0")" && pwd)"
SRC="${1%/}"; OUT="${2%/}"
[ -f "$SRC/vivaldi-voice-fix.js" ] || { echo "Not a build-popup.sh folder: $SRC" >&2; exit 1; }

rm -rf "$OUT"; cp -R "$SRC" "$OUT"
rm -f "$OUT/popup.html" "$OUT/popup-open.js"
cp "$HERE/vivaldi-android-open.js" "$HERE/tab-direct.js" "$OUT/"

python3 -I - "$OUT" <<'EOF'
import sys, json, glob, os
out = sys.argv[1]

p = os.path.join(out, "service-worker-loader.js"); s = open(p).read()
assert "vivaldi-android-open.js" not in s
open(p, "w").write("import './vivaldi-android-open.js';\n" + s)

p = os.path.join(out, "sidepanel.html"); s = open(p).read()
assert s.count("<head>") == 1
s = s.replace("<head>", '<head>\n    <link rel="preconnect" href="https://claude.ai">\n    <link rel="dns-prefetch" href="https://claude.ai">', 1)
old = '<script src="/vivaldi-panel-rebind.js"></script>'
assert s.count(old) == 1
s = s.replace(old, '<script src="/tab-direct.js"></script>\n    ' + old, 1)
open(p, "w").write(s)

boots = glob.glob(os.path.join(out, "assets", "boot-*.js")); assert len(boots) == 1
p = boots[0]; s = open(p).read()
old = '{let e="check_failed";try{if(window.top!==window)'
assert s.count(old) == 1, "BJe start: expected 1 match, found %d" % s.count(old)
s = s.replace(old, '{await globalThis.__vivaldiTabReady;let e="check_failed";try{if(window.top!==window)', 1)
open(p, "w").write(s)

p = os.path.join(out, "manifest.json"); m = json.load(open(p))
m.get("action", {}).pop("default_popup", None)
m["version_name"] = m["version"] + "-vivaldi-tab-p8"
json.dump(m, open(p, "w"), indent=2, ensure_ascii=False)
print("built", m["version_name"])
EOF
