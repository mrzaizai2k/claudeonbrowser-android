#!/bin/bash
# Builds the released extension: Claude opens directly as a tab on Vivaldi Android
# (one Claude tab per page, dictation fix, timing badge with measurements, silent
# sign-in off, disk login copy on, in-memory copy of the slow "features" read).
# Usage: build-tab.sh PATCHED_DIR OUTPUT_DIR
#   PATCHED_DIR is patch/patch.sh output. ../build.sh runs both steps.
set -euo pipefail
HERE="$(cd "$(dirname "$0")" && pwd)"
SRC="${1%/}"; OUT="${2%/}"
[ -f "$SRC/manifest.json" ] && grep -q vivaldi-sidepanel-patch.js "$SRC/service-worker-loader.js" \
  || { echo "Not a patched folder: $SRC" >&2; exit 1; }

rm -rf "$OUT"; cp -R "$SRC" "$OUT"
cp "$HERE/vivaldi-voice-fix.js" "$HERE/vivaldi-trace.js" "$HERE/vivaldi-fast-store.js" "$HERE/vivaldi-android-open.js" "$HERE/tab-direct.js" "$OUT/"

python3 -I - "$OUT" <<'EOF'
import sys, json, glob, os, re
out = sys.argv[1]
PANEL = '(new URLSearchParams(location.search).has("tabId")&&!new URLSearchParams(location.search).has("mode"))'

def patch_one(pattern, old, new, what):
    files = glob.glob(os.path.join(out, "assets", pattern))
    assert len(files) == 1, (what, files)
    s = open(files[0]).read()
    assert s.count(old) == 1, "%s: expected exactly 1 match, found %d" % (what, s.count(old))
    open(files[0], "w").write(s.replace(old, new, 1))

def patch_re(pattern, what, fn):
    files = glob.glob(os.path.join(out, "assets", pattern[0]))
    assert len(files) == 1, (what, files)
    s = open(files[0]).read()
    found = list(re.finditer(pattern[1], s))
    assert len(found) == 1, "%s: expected exactly 1 match, found %d" % (what, len(found))
    m = found[0]
    open(files[0], "w").write(s[:m.start()] + fn(m) + s[m.end():])

# The voice fix loads before vivaldi-sidepanel-patch.js so its onConnect wrapper
# sees the original sender.
p = os.path.join(out, "service-worker-loader.js"); s = open(p).read()
assert "vivaldi-android-open.js" not in s
open(p, "w").write("import './vivaldi-trace.js';\nimport './vivaldi-fast-store.js';\nimport './vivaldi-android-open.js';\nimport './vivaldi-voice-fix.js';\n" + s)

p = os.path.join(out, "sidepanel.html"); s = open(p).read()
assert s.count("<head>") == 1
s = s.replace("<head>", '<head>\n    <link rel="preconnect" href="https://claude.ai">\n    <link rel="dns-prefetch" href="https://claude.ai">', 1)
old = '<script src="/vivaldi-panel-rebind.js"></script>'
assert s.count(old) == 1
s = s.replace(old, '<script src="/vivaldi-trace.js"></script>\n    <script src="/vivaldi-fast-store.js"></script>\n    <script src="/tab-direct.js"></script>\n    ' + old, 1)
open(p, "w").write(s)

# Panel mode is always "side panel", without relying on the getCurrent override.
patch_one("boot-*.js", 'const t=await chrome.tabs.getCurrent();if(void 0===t)return{kind:"sidePanel"};',
          'const t=' + PANEL + '?void 0:await chrome.tabs.getCurrent();if(void 0===t)return{kind:"sidePanel"};', "side panel check")
# Wait for the tab lookup (tab-direct.js) before the first check.
patch_one("boot-*.js", '{let e="check_failed";try{if(window.top!==window)',
          '{await globalThis.__vivaldiTabReady;let e="check_failed";try{if(window.top!==window)', "BJe start")
# "Close own tab" helper must never close the user's page.
patch_one("lastWindow-*.js", 'void 0:(await chrome.tabs.getCurrent())?.id;',
          'void 0:' + PANEL + '?void 0:(await chrome.tabs.getCurrent())?.id;', "close-own-tab")

# Android: the worker picks the Claude tab per page; a Claude tab never rebinds itself.
p = os.path.join(out, "vivaldi-panel-rebind.js"); s = open(p).read()
old = '  if (params.get("mode") === "window" || params.has("mcpPermissionOnly")) return;'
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
