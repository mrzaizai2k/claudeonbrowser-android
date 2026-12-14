#!/bin/bash
# Builds Claude in Chrome for Vivaldi Android. Claude opens in its own browser tab.
#
# Usage: ./build.sh [SOURCE_DIR]
#   SOURCE_DIR  an unmodified Claude in Chrome extension folder (with manifest.json).
#               If omitted, the current version is downloaded from Google's update
#               server into build/original.
#
# Output (in build/):
#   claude-tab/      the extension, for "Load unpacked"
#   claude-tab.zip   the same folder, zipped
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

# Intermediate step (sender.tab fix and panel rebind), not a release.
TMP="$(mktemp -d)"
trap 'rm -rf "$TMP"' EXIT
bash "$HERE/patch/patch.sh" "$SRC" "$TMP/patched" >/dev/null
bash "$HERE/tab/build-tab.sh" "$TMP/patched" "$B/claude-tab"

(cd "$B" && rm -f claude-tab.zip && python3 -I -c "import shutil; shutil.make_archive('claude-tab','zip','.','claude-tab')")
echo "Done. Copy build/claude-tab to the tablet and Load unpacked (see README.md)."
