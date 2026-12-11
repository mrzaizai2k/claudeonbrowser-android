#!/bin/bash
# Builds the Vivaldi Android popup version of Claude in Chrome.
#
# Usage: ./build.sh [SOURCE_DIR]
#   SOURCE_DIR  an unmodified Claude in Chrome extension folder (with manifest.json).
#               If omitted, the current version is downloaded from Google's update
#               server into build/original.
#
# Output (in build/):
#   claude-patched/       side panel build (Domdron's patch + getCurrent fix)
#   claude-popup-resize/  popup, resizable, dictation fix (popup-p5, known to work)
#   claude-popup-fast/    popup-p5 + direct open, preconnect, timing badge (popup-p7)
#   claude-tab/           Claude opens directly as a tab on Android, no side panel attempt (tab-p8)
set -euo pipefail
HERE="$(cd "$(dirname "$0")" && pwd)"
B="$HERE/build"
mkdir -p "$B"

SRC="${1:-}"
if [ -z "$SRC" ]; then
  EXT_ID="fcoeoabgfenejglbffodgkkbkcdhcgfn"
  echo "Downloading Claude in Chrome from Google's update server..."
  curl -sL -o "$B/claude.crx" \
    "https://clients2.google.com/service/update2/crx?response=redirect&prodversion=150&acceptformat=crx2,crx3&x=id%3D${EXT_ID}%26uc"
  rm -rf "$B/original"
  unzip -q -o "$B/claude.crx" -d "$B/original" 2>/dev/null || true  # CRX header makes unzip warn
  SRC="$B/original"
fi
[ -f "$SRC/manifest.json" ] || { echo "No manifest.json in $SRC" >&2; exit 1; }

bash "$HERE/patch/patch.sh" "$SRC" "$B/claude-patched"
bash "$HERE/popup/build-popup.sh" "$B/claude-patched" "$B/claude-popup-resize"
bash "$HERE/popup/build-popup-fast.sh" "$B/claude-popup-resize" "$B/claude-popup-fast"
bash "$HERE/tab/build-tab.sh" "$B/claude-popup-resize" "$B/claude-tab"

for d in claude-popup-resize claude-popup-fast claude-tab; do
  (cd "$B" && rm -f "$d.zip" && python3 -I -c "import shutil,sys; shutil.make_archive(sys.argv[1],'zip','.',sys.argv[1])" "$d")
done
echo "Done. Copy build/claude-popup-fast (or its .zip) to the tablet and Load unpacked."
