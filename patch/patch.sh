#!/bin/bash
# Builds a patched copy of the Claude in Chrome extension for Vivaldi.
#
# Usage: ./patch.sh [SOURCE_DIR] [OUTPUT_DIR]
#   SOURCE_DIR  an unmodified Claude extension version folder, e.g.
#               ~/Library/Application Support/Vivaldi/Default/Extensions/fcoeoabgfenejglbffodgkkbkcdhcgfn/1.0.94_0
#               Defaults to the newest version found in any Vivaldi profile or in ./source.
#   OUTPUT_DIR  defaults to ./claude-vivaldi-patched (load this via "Load unpacked")
#
# Anthropic's files are copied unchanged, except: service-worker-loader.js imports
# vivaldi-sidepanel-patch.js first, sidepanel.html loads vivaldi-panel-rebind.js
# before the app bundle, modulepreload hints are removed from the HTML pages, and
# _metadata/ is dropped (the browser refuses to load unpacked extensions that
# contain it).
set -euo pipefail

EXT_ID="fcoeoabgfenejglbffodgkkbkcdhcgfn"
HERE="$(cd "$(dirname "$0")" && pwd)"
PATCH_JS="vivaldi-sidepanel-patch.js"
PANEL_JS="vivaldi-panel-rebind.js"
# Bump when the patch changes. Shown as "<version>-<PATCH_REV>" on the extensions page.
PATCH_REV="vivaldi-p1"

SRC="${1:-}"
if [ -z "$SRC" ]; then
  SRC="$(ls -d "$HOME/Library/Application Support/Vivaldi/"*/Extensions/$EXT_ID/*/ \
               "$HOME/.config/vivaldi/"*/Extensions/$EXT_ID/*/ "$HERE"/source/*/ 2>/dev/null \
        | awk -F/ '{print $(NF-1) "\t" $0}' | sort -t. -k1,1n -k2,2n -k3,3n | tail -1 | cut -f2- || true)"
fi
SRC="${SRC%/}"
OUT="${2:-$HERE/claude-vivaldi-patched}"

[ -f "$SRC/manifest.json" ] || { echo "No extension found at: $SRC" >&2; exit 1; }
grep -q "$PATCH_JS" "$SRC/service-worker-loader.js" && { echo "Source is already patched: $SRC" >&2; exit 1; }

VERSION="$(python3 -c 'import json,sys; print(json.load(open(sys.argv[1]))["version"])' "$SRC/manifest.json")"
echo "Source:  $SRC (version $VERSION)"
echo "Output:  $OUT"

rm -rf "$OUT"
cp -R "$SRC" "$OUT"
rm -rf "$OUT/_metadata"
cp "$HERE/$PATCH_JS" "$HERE/$PANEL_JS" "$OUT/"
{ echo "import './$PATCH_JS';"; cat "$SRC/service-worker-loader.js"; } > "$OUT/service-worker-loader.js"
python3 - "$OUT/sidepanel.html" "$PANEL_JS" <<'EOF'
import sys
path, js = sys.argv[1], sys.argv[2]
html = open(path).read()
anchor = '<script type="module"'
assert anchor in html, "sidepanel.html: app bundle <script> not found"
html = html.replace(anchor, f'<script src="/{js}"></script>\n    {anchor}', 1)
open(path, "w").write(html)
EOF
# Drop <link rel="modulepreload"> hints. The scripts still load via their imports,
# but the hints make Vivaldi log "cross-world extension resource mismatch"
# warnings, which show up as Errors on unpacked extensions.
perl -i -ne 'print unless /<link rel="modulepreload"/' "$OUT"/*.html
# Mark the build as patched. "version" must stay numeric (the extension reports it
# and checks it against a minimum version); "version_name" is only displayed.
python3 - "$OUT/manifest.json" "$VERSION-$PATCH_REV" <<'EOF'
import json, sys
path, name = sys.argv[1], sys.argv[2]
manifest = json.load(open(path))
manifest["version_name"] = name
json.dump(manifest, open(path, "w"), indent=2, ensure_ascii=False)
EOF

# Sanity check: the patch targets this exact sender check in the service worker.
if ! grep -q 'void 0===e.tab&&e.id===chrome.runtime.id' "$OUT"/assets/service-worker*.js; then
  echo "WARNING: the sender check the patch targets wasn't found in this version." >&2
  echo "         The patch may be unnecessary or may need updating." >&2
fi

echo "Done. Built $VERSION-$PATCH_REV. In vivaldi://extensions, click Reload on Claude (or Load unpacked: $OUT)."
