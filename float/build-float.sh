#!/bin/bash
# Builds the floating-box variant from an already patched folder (patch.sh output).
# Usage: build-float.sh PATCHED_DIR OUTPUT_DIR
set -euo pipefail
HERE="$(cd "$(dirname "$0")" && pwd)"
SRC="${1%/}"; OUT="${2%/}"
[ -f "$SRC/manifest.json" ] && grep -q vivaldi-sidepanel-patch.js "$SRC/service-worker-loader.js" \
  || { echo "Not a patched folder: $SRC" >&2; exit 1; }

rm -rf "$OUT"; cp -R "$SRC" "$OUT"
cp "$HERE/float-box.js" "$HERE/vivaldi-float-worker.js" "$OUT/"

# Float worker loads first so its onConnect wrapper sees the original sender.
python3 -I - "$OUT" <<'EOF'
import sys, json, glob, os
out = sys.argv[1]

p = os.path.join(out, "service-worker-loader.js")
s = open(p).read()
assert "vivaldi-float-worker.js" not in s
open(p, "w").write("import './vivaldi-float-worker.js';\n" + s)

p = os.path.join(out, "vivaldi-panel-rebind.js")
s = open(p).read()
old = '  if (params.get("mode") === "window" || params.has("mcpPermissionOnly")) return;'
assert old in s, "rebind early-return not found"
s = s.replace(old, '  if (params.get("mode") === "window" || params.has("mcpPermissionOnly") || params.has("float")) return;', 1)
open(p, "w").write(s)

boots = glob.glob(os.path.join(out, "assets", "boot-*.js"))
assert len(boots) == 1, boots
p = boots[0]; s = open(p).read()
old = 'if(window.top!==window)e="framed";else{'
assert s.count(old) == 1, "framed check: expected exactly 1 match, found %d" % s.count(old)
s = s.replace(old, 'if(window.top!==window&&!new URLSearchParams(location.search).has("float"))e="framed";else{', 1)
# Panel mode (sidepanel.html?tabId=N, no ?mode=): always "side panel", without
# relying on the chrome.tabs.getCurrent override (Vivaldi may ignore it).
PANEL = '(new URLSearchParams(location.search).has("tabId")&&!new URLSearchParams(location.search).has("mode"))'
old = 'const t=await chrome.tabs.getCurrent();if(void 0===t)return{kind:"sidePanel"};'
assert s.count(old) == 1, "side panel check: expected exactly 1 match, found %d" % s.count(old)
s = s.replace(old, 'const t=' + PANEL + '?void 0:await chrome.tabs.getCurrent();if(void 0===t)return{kind:"sidePanel"};', 1)
open(p, "w").write(s)

# "Close own tab" helper: in panel mode the current tab is the user's page, never close it.
lw = glob.glob(os.path.join(out, "assets", "lastWindow-*.js"))
assert len(lw) == 1, lw
p = lw[0]; s = open(p).read()
old = 'void 0:(await chrome.tabs.getCurrent())?.id;'
assert s.count(old) == 1, "close-own-tab: expected exactly 1 match, found %d" % s.count(old)
s = s.replace(old, 'void 0:' + PANEL + '?void 0:(await chrome.tabs.getCurrent())?.id;', 1)
open(p, "w").write(s)

# Visible diagnosis if the panel still refuses (screenshot it and send it back).
p = os.path.join(out, "vivaldi-panel-rebind.js")
s = open(p).read()
s += '''
// Diagnosis: if the panel still shows "Claude isn't available on this page",
// print why under the message so a screenshot is enough to debug it.
(() => {
  let n = 0;
  const t = setInterval(async () => {
    const el = document.querySelector('[data-testid="unrecognized-window"]');
    if (!el && ++n < 40) return;
    clearInterval(t);
    if (!el) return;
    let cur = "?";
    try { const c = await vivaldiRealGetCurrent(); cur = c ? `tab ${c.id} listed=${(await chrome.tabs.query({})).some((x) => x.id === c.id)}` : "none"; } catch (e) { cur = "error " + e.message; }
    const d = document.createElement("pre");
    d.style.cssText = "position:fixed;left:8px;right:8px;bottom:8px;font:11px monospace;color:#c96;white-space:pre-wrap;z-index:9";
    d.textContent = `debug ${chrome.runtime.getManifest().version_name}\\nurl ${location.search}\\nframed ${window.top !== window}\\ngetCurrent replaced ${chrome.tabs.getCurrent.toString().length < 200 && !/native/.test(chrome.tabs.getCurrent.toString())}\\nreal getCurrent ${cur}`;
    document.body.appendChild(d);
  }, 250);
})();
'''
open(p, "w").write(s)

p = os.path.join(out, "manifest.json")
m = json.load(open(p))
m.get("action", {}).pop("default_popup", None)
m.setdefault("web_accessible_resources", []).append({"resources": ["sidepanel.html"], "matches": ["<all_urls>"], "use_dynamic_url": False})
m["version_name"] = m["version"] + "-vivaldi-float-p4"
json.dump(m, open(p, "w"), indent=2, ensure_ascii=False)
print("built", m["version_name"])
EOF
