#!/bin/bash
# Builds the resizable popup variant from an already patched folder (patch.sh output).
# Usage: build-popup.sh PATCHED_DIR OUTPUT_DIR
set -euo pipefail
HERE="$(cd "$(dirname "$0")" && pwd)"
SRC="${1%/}"; OUT="${2%/}"
[ -f "$SRC/manifest.json" ] && grep -q vivaldi-sidepanel-patch.js "$SRC/service-worker-loader.js" \
  || { echo "Not a patched folder: $SRC" >&2; exit 1; }

rm -rf "$OUT"; cp -R "$SRC" "$OUT"
cp "$HERE/popup-size.js" "$HERE/vivaldi-voice-fix.js" "$OUT/"

cat > "$OUT/popup.html" <<'EOF'
<!doctype html>
<html><head><meta charset="utf-8"><title>Claude</title>
<style>html,body{margin:0;background:#262624;color:#ccc;font:14px sans-serif}</style>
</head><body><p style="padding:16px">Opening Claude…</p>
<script src="/popup-open.js"></script></body></html>
EOF
cat > "$OUT/popup-open.js" <<'EOF'
// Toolbar popup: bind the Claude panel to the tab you are on and load it here.
(async () => {
  try {
    const s = JSON.parse(localStorage.getItem("vivaldiPopupSize"));
    if (s?.w) Object.assign(document.documentElement.style, { width: s.w + "px", height: s.h + "px" });
  } catch (e) {}
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  if (!tab?.id) { document.body.textContent = "No active tab found."; return; }
  chrome.storage.session.set({ vivaldiPanelTabId: tab.id }).catch(() => {});
  location.replace(`sidepanel.html?tabId=${tab.id}&popup=1`);
})();
EOF

python3 -I - "$OUT" <<'EOF'
import sys, json, glob, os
out = sys.argv[1]
PANEL = '(new URLSearchParams(location.search).has("tabId")&&!new URLSearchParams(location.search).has("mode"))'

def patch_one(pattern, old, new, what):
    files = glob.glob(os.path.join(out, "assets", pattern))
    assert len(files) == 1, (what, files)
    s = open(files[0]).read()
    assert s.count(old) == 1, "%s: expected exactly 1 match, found %d" % (what, s.count(old))
    open(files[0], "w").write(s.replace(old, new, 1))

# Voice fix loads first so its onConnect wrapper sees the original sender.
p = os.path.join(out, "service-worker-loader.js"); s = open(p).read()
open(p, "w").write("import './vivaldi-voice-fix.js';\n" + s)

# Size controls load right after the rebind script, before the app bundle.
p = os.path.join(out, "sidepanel.html"); s = open(p).read()
old = '<script src="/vivaldi-panel-rebind.js"></script>'
assert s.count(old) == 1
open(p, "w").write(s.replace(old, old + '\n    <script src="/popup-size.js"></script>', 1))

# The popup is always bound to the tab it was opened on: no rebinding.
p = os.path.join(out, "vivaldi-panel-rebind.js"); s = open(p).read()
old = '  if (params.get("mode") === "window" || params.has("mcpPermissionOnly")) return;'
assert old in s
open(p, "w").write(s.replace(old, '  if (params.get("mode") === "window" || params.has("mcpPermissionOnly") || params.has("popup")) return;', 1))

# Panel mode is always "side panel", without relying on the getCurrent override.
patch_one("boot-*.js", 'const t=await chrome.tabs.getCurrent();if(void 0===t)return{kind:"sidePanel"};',
          'const t=' + PANEL + '?void 0:await chrome.tabs.getCurrent();if(void 0===t)return{kind:"sidePanel"};', "side panel check")
# "Close own tab" helper must never close the user's page.
patch_one("lastWindow-*.js", 'void 0:(await chrome.tabs.getCurrent())?.id;',
          'void 0:' + PANEL + '?void 0:(await chrome.tabs.getCurrent())?.id;', "close-own-tab")

p = os.path.join(out, "manifest.json"); m = json.load(open(p))
m["action"]["default_popup"] = "popup.html"
m["version_name"] = m["version"] + "-vivaldi-popup-p5"
json.dump(m, open(p, "w"), indent=2, ensure_ascii=False)
print("built", m["version_name"])
EOF
