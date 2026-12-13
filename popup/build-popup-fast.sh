#!/bin/bash
# Builds the fast popup variant on top of build-popup.sh output.
# Usage: build-popup-fast.sh POPUP_DIR OUTPUT_DIR
set -euo pipefail
HERE="$(cd "$(dirname "$0")" && pwd)"
SRC="${1%/}"; OUT="${2%/}"
[ -f "$SRC/popup-size.js" ] || { echo "Not a build-popup.sh folder: $SRC" >&2; exit 1; }

rm -rf "$OUT"; cp -R "$SRC" "$OUT"
cp "$HERE/popup-direct.js" "$HERE/popup-timing.js" "$OUT/"

python3 -I - "$OUT" <<'EOF'
import sys, json, glob, os
out = sys.argv[1]

# sidepanel.html: connect to claude.ai early; tab lookup runs first; timing badge.
p = os.path.join(out, "sidepanel.html"); s = open(p).read()
head = '<head>'
assert s.count(head) == 1
s = s.replace(head, head + '\n    <link rel="preconnect" href="https://claude.ai">\n    <link rel="dns-prefetch" href="https://claude.ai">', 1)
old = '<script src="/vivaldi-panel-rebind.js"></script>'
assert s.count(old) == 1
s = s.replace(old, '<script src="/popup-direct.js"></script>\n    ' + old, 1)
old = '<script src="/popup-size.js"></script>'
assert s.count(old) == 1
s = s.replace(old, old + '\n    <script src="/popup-timing.js"></script>', 1)
open(p, "w").write(s)

# BJe: wait for the tab lookup before the first check.
boots = glob.glob(os.path.join(out, "assets", "boot-*.js")); assert len(boots) == 1
p = boots[0]; s = open(p).read()
old = '{let e="check_failed";try{if(window.top!==window)'
assert s.count(old) == 1, "BJe start: expected 1 match, found %d" % s.count(old)
s = s.replace(old, '{await globalThis.__vivaldiTabReady;let e="check_failed";try{if(window.top!==window)', 1)
open(p, "w").write(s)

p = os.path.join(out, "manifest.json"); m = json.load(open(p))
m["action"]["default_popup"] = "sidepanel.html"  # no query string: Vivaldi Android will not open it
m["version_name"] = m["version"] + "-vivaldi-popup-fast"
json.dump(m, open(p, "w"), indent=2, ensure_ascii=False)
print("built", m["version_name"])
EOF
