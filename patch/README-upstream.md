# Claude in Chrome: Vivaldi side panel patch

This is an unofficial patch that makes the Cowork side panel of the Claude in Chrome extension (tested with 1.0.94) work in Vivaldi. It's not affiliated with Anthropic or Vivaldi.

## What it fixes

1. **"Can't reach the Claude extension."** Vivaldi hosts extension side panels as tabs, so `sender.tab` is set for the side panel page and for the claude.ai frame inside it. The extension relies on `sender.tab === undefined` to recognize its side panel. Because of that it:
   - drops the `cic-panel` port,
   - refuses `CIC_IFRAME_*` messages ("sender is not an extension page"),
   - withholds the account from claude.ai's `get_sidepanel_host_info`.

   The patch removes `sender.tab` for exactly those messages and ports, and only when the sender is the extension's own `sidepanel.html` or claude.ai embedded in it.
2. **Tab binding.** Vivaldi ignores per-tab side panel paths, so the panel keeps the `?tabId=` it was first opened with, even after that tab is closed. With the patch:
   - clicking the toolbar icon (or using the shortcut) on a tab rebinds the panel to that tab,
   - if the bound tab is closed, the panel rebinds to the active tab.

   The panel reloads when it rebinds, so a chat that's open in it restarts.

Anthropic's code isn't modified. The build adds two scripts, loads them first, drops `modulepreload` hints (they only cause warnings in Vivaldi), and sets `version_name` to e.g. `1.0.94-vivaldi-p1`.

## Usage

1. Install Claude from the Chrome Web Store in Vivaldi as usual.
2. Run `./patch.sh`. It finds the installed extension in your Vivaldi profiles (macOS and Linux) and builds `claude-vivaldi-patched/`. Alternatively, pass the source folder explicitly: `./patch.sh <path>/Extensions/fcoeoabgfenejglbffodgkkbkcdhcgfn/<version>`.
3. **Keep a copy of the source folder.** Vivaldi deletes it when you remove the store version.
4. In `vivaldi://extensions`: remove the store version, enable Developer mode, then **Load unpacked** → `claude-vivaldi-patched/`. The extension ID stays the same. You'll need to sign in again.

The unpacked copy doesn't auto-update. After a new release, run `./patch.sh` against the new version and click **Reload** on the extension.

## Files

- `vivaldi-sidepanel-patch.js`: service worker part (sender fix, records the tab the icon was clicked on)
- `vivaldi-panel-rebind.js`: side panel part (tab binding)
- `patch.sh`: builds the patched copy
