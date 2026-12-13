#!/bin/bash
# Builds the tab variant (Claude opens directly as a tab on Vivaldi Android:
# one Claude tab per page, timing badge with measurements, silent sign-in off,
# disk login copy on, in-memory copy of the slow "features" read).
# Usage: build-tab.sh POPUP_RESIZE_DIR OUTPUT_DIR
#   POPUP_RESIZE_DIR is popup/build-popup.sh output (it already has the
#   dictation fix and the BJe / lastWindow patches).
set -euo pipefail
HERE="$(cd "$(dirname "$0")" && pwd)"
SRC="${1%/}"; OUT="${2%/}"
[ -f "$SRC/vivaldi-voice-fix.js" ] || { echo "Not a build-popup.sh folder: $SRC" >&2; exit 1; }

rm -rf "$OUT"; cp -R "$SRC" "$OUT"
rm -f "$OUT/popup.html" "$OUT/popup-open.js"
cp "$HERE/vivaldi-trace.js" "$HERE/vivaldi-fast-store.js" "$HERE/vivaldi-android-open.js" "$HERE/tab-direct.js" "$OUT/"

python3 -I - "$OUT" <<'EOF'
import sys, json, glob, os, re
out = sys.argv[1]

def patch_re(pattern, what, fn):
    files = glob.glob(os.path.join(out, "assets", pattern[0]))
    assert len(files) == 1, (what, files)
    s = open(files[0]).read()
    found = list(re.finditer(pattern[1], s))
    assert len(found) == 1, "%s: expected exactly 1 match, found %d" % (what, len(found))
    m = found[0]
    open(files[0], "w").write(s[:m.start()] + fn(m) + s[m.end():])

p = os.path.join(out, "service-worker-loader.js"); s = open(p).read()
assert "vivaldi-android-open.js" not in s
open(p, "w").write("import './vivaldi-trace.js';\nimport './vivaldi-fast-store.js';\nimport './vivaldi-android-open.js';\n" + s)

p = os.path.join(out, "sidepanel.html"); s = open(p).read()
assert s.count("<head>") == 1
s = s.replace("<head>", '<head>\n    <link rel="preconnect" href="https://claude.ai">\n    <link rel="dns-prefetch" href="https://claude.ai">', 1)
old = '<script src="/vivaldi-panel-rebind.js"></script>'
assert s.count(old) == 1
s = s.replace(old, '<script src="/vivaldi-trace.js"></script>\n    <script src="/vivaldi-fast-store.js"></script>\n    <script src="/tab-direct.js"></script>\n    ' + old, 1)
open(p, "w").write(s)

boots = glob.glob(os.path.join(out, "assets", "boot-*.js")); assert len(boots) == 1
p = boots[0]; s = open(p).read()
old = '{let e="check_failed";try{if(window.top!==window)'
assert s.count(old) == 1, "BJe start: expected 1 match, found %d" % s.count(old)
s = s.replace(old, '{await globalThis.__vivaldiTabReady;let e="check_failed";try{if(window.top!==window)', 1)
open(p, "w").write(s)

# Android: the worker picks the Claude tab per page; a Claude tab never rebinds itself.
p = os.path.join(out, "vivaldi-panel-rebind.js"); s = open(p).read()
old = '  if (params.get("mode") === "window" || params.has("mcpPermissionOnly") || params.has("popup")) return;'
assert s.count(old) == 1
s = s.replace(old, old + '\n  if (globalThis.__vivaldiTabBuild && globalThis.__vivaldiAndroid) return; // one Claude tab per page', 1)
open(p, "w").write(s)

# Android: silent sign-in (launchWebAuthFlow, waits up to 35 s) fails at once.
patch_re(("earlyRequests-*.js", r'([\w$]+)=\(\)=>([\w$]+)\("cic_ext_silent_reauth",!0\)'), "silent sign-in gate",
         lambda m: '%s=()=>!globalThis.__vivaldiAndroid&&%s("cic_ext_silent_reauth",!0)' % (m.group(1), m.group(2)))
# Android: keep a disk copy of the refresh token (the extension's own feature, behind a flag).
er = glob.glob(os.path.join(out, "assets", "earlyRequests-*.js")); assert len(er) == 1
flag = re.findall(r'([\w$]+)="cic_ext_disk_refresh_token"', open(er[0]).read()); assert len(flag) == 1, flag
patch_re(("earlyRequests-*.js", r'=async\(\)=>\{(?=await [\w$]+\(\)\.catch\(\(\)=>\{\}\);const e=[\w$]+\(' + re.escape(flag[0]) + r',void 0\);return"boolean"==typeof e\?e:void 0\})'),
         "disk refresh token gate", lambda m: m.group(0) + 'if(globalThis.__vivaldiAndroid)return!0;')

p = os.path.join(out, "manifest.json"); m = json.load(open(p))
m.get("action", {}).pop("default_popup", None)
m["version_name"] = m["version"] + "-vivaldi-android"
json.dump(m, open(p, "w"), indent=2, ensure_ascii=False)
print("built", m["version_name"])
EOF
