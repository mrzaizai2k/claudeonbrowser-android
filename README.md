# claudeonbrowser-android

Claude in Chrome on Vivaldi Android.

Unofficial patches that make the Claude in Chrome extension work in Vivaldi on Android. Claude opens in its own **browser tab**, one per page you use it on, and dictation works. There is also a build that opens Claude as a resizable toolbar popup.

Tested with Claude in Chrome 1.0.112 on a Galaxy Tab S8.

> Not affiliated with Anthropic or Vivaldi. This repo holds only the patches and build scripts. The extension itself belongs to Anthropic, and the build script downloads it from Google's update server.

## Build it yourself

You need a computer with Linux, macOS or Windows with WSL (tested on WSL), plus `bash`, `curl`, `unzip`, `perl` and `python3`. The tests also need Node.js 18 or later.

```bash
git clone https://github.com/mrzaizai2k/claudeonbrowser-android.git
cd claudeonbrowser-android
./build.sh                 # downloads the current extension and patches it
```

To patch an unpacked copy you already have, run `./build.sh path/to/extension`.

The patches look for exact pieces of Anthropic's code. If a newer version changed them, the build stops with an error such as `expected exactly 1 match`. In that case, use a copy of 1.0.112 or update the patch.

Output goes to `build/`, which git ignores:

| Folder | What it is | Status on the tablet |
|---|---|---|
| `claude-tab/` | **Recommended.** Claude opens as a tab | Works. The first load of a Claude tab is slow (see below) |
| `claude-popup-resize/` | Resizable popup with the dictation fix | Works. Reloads each time it opens |
| `claude-popup-fast/` | The popup, with faster opening and a timing badge | Not tested on a tablet |
| `claude-patched/` | Side panel build, the base for the others | Opens as a tab; not meant for daily use |

## Install on Android

### Quick install with an AI agent

Paste this into an AI coding agent that can run commands on your computer, such as Claude Code:

```text
Build and help me install the patched Claude in Chrome extension for Vivaldi on Android.

1. Clone https://github.com/mrzaizai2k/claudeonbrowser-android and read README.md and build.sh before running anything.
2. Check that bash, curl, unzip, perl, python3 and Node.js 18+ are available. Ask me before installing anything.
3. Run ./build.sh, then tests/run.sh. There must be no FAIL lines. A warning that "the sender check the patch targets wasn't found" is expected with 1.0.112.
4. Check that build/claude-tab/manifest.json has a version_name ending in "-vivaldi-android", and tell me the version. The patches were tested with 1.0.112.
5. If the build stops with "expected exactly 1 match" or another error, the extension has probably changed. Don't remove or loosen the checks. Show me the error and suggest a fix.
6. Give me the full path of build/claude-tab, then walk me through "Manual install" in README.md one step at a time. If adb is already set up and my tablet is connected, offer to copy the folder to its Download folder.

Don't change the patches, and never ask for my Claude password or login token.
```

### Manual install

1. Copy the whole `build/claude-tab` folder to the tablet. If you copy `claude-tab.zip` instead, extract it on the tablet first.
2. In Vivaldi, open `vivaldi://extensions`.
3. Remove the store version of Claude if it's installed. Both use the same extension ID, so they can't be installed together.
4. Turn on **Developer mode**, tap **Load unpacked** and pick the folder that contains `manifest.json`.
5. Open a web page, tap the Claude icon and sign in.

Keep the folder on the tablet after installing. The patched extension doesn't auto-update: to update, build again, replace the folder and reload the extension.

## Good to know

- **Slow first load.** A new Claude tab took 17 to 46 seconds to load on the test tablet. Going back to a Claude tab that's already open doesn't reload it. Measurements point to loading the extension's own files, but the cause isn't confirmed.
- **Timing badge.** The ⏱ badge at the bottom left shows the load time. Tap it for details, or to close it. Its log stays on the device unless you copy it.
- **Login is kept on disk.** On Android, the tab build saves the login refresh token in the extension's local storage, so you stay signed in after Android closes Vivaldi. Anyone who can read the browser's data could use it. Sign out of Claude before lending or selling the device.
- **Broad permissions.** Claude in Chrome can read and act on the pages you visit. Build it yourself, or only install a copy from someone you trust.

## Tests

```bash
./build.sh
tests/run.sh               # Node/jsdom simulations against build/, about 1 minute
```

There should be no `FAIL` lines. These are simulations on a computer and don't replace a test on a real tablet.

## What each patch fixes

| Problem on Vivaldi Android | Fix | File |
|---|---|---|
| Vivaldi hosts the panel in a tab, so the worker refuses it (`sender.tab` set): "Can't reach the Claude extension" | Strip `sender.tab` for the panel's own messages and ports | `patch/vivaldi-sidepanel-patch.js` (Domdron) |
| Panel keeps the first `?tabId=` | Rebind to the tab where the icon was tapped | `patch/vivaldi-panel-rebind.js` (Domdron, extended) |
| "Claude isn't available on this page" (`getContexts` returns nothing) | Patch `BJe()` in `assets/boot-*.js`: panel mode counts as a side panel | `popup/build-popup.sh` |
| "Close own tab" helper could close the user's page | Patch it in `assets/lastWindow-*.js` | `popup/build-popup.sh` |
| "Dictation lost its connection" (voice auth rule matches only `TAB_ID_NONE`) | Add the panel's tab id to DNR rules 100/101 | `popup/vivaldi-voice-fix.js` |
| Popup too big, fixed size | Corner grip, −/+ buttons, size remembered (320×360 to 800×600) | `popup/popup-size.js` |
| Slow open | No redirect page, preconnect to claude.ai, timing badge | `popup/popup-direct.js`, `popup/popup-timing.js` |
| Icon tap takes ~35 s (side panel attempt hangs on Android) | On Android, `sidePanel.open` opens or reuses a Claude tab at once; `setOptions` no-op; auto-open off | `tab/vivaldi-android-open.js` |
| Link to `sidepanel.html` without `tabId` is slow | Pick the page from storage or the last used tab, 1 s limit | `tab/tab-direct.js` |
| Claude takes ~35 s to load (suspect: silent sign-in through `launchWebAuthFlow`, 30 s + 5 s timeout) | On Android the silent sign-in fails at once | `tab/build-tab.sh` (patches `assets/earlyRequests-*.js`) |
| Login lost when Android kills Vivaldi (token only in `storage.session`) | On Android, turn on the extension's own disk copy of the refresh token (`cic_ext_disk_refresh_token`) | `tab/build-tab.sh` |
| Unknown which step is slow | Records calls of 500 ms or more; badge in the Claude tab shows load time and slowest call, tap for the list and Copy. The list also has storage speed, storage size (names and sizes only), page-open and code timing | `tab/vivaldi-trace.js` |
| Reads of `features` from `storage.local` took ~4 s each in some loads | Serve `features` from a copy in `storage.session`; the worker keeps the copy in step | `tab/vivaldi-fast-store.js` |
| One Claude tab reloads on every page change | One Claude tab per page (max 3, least recently used is reused), asked not to be discarded; Claude tabs don't rebind themselves | `tab/vivaldi-android-open.js` |

## Lessons from testing on the tablet

- Vivaldi Android doesn't open a popup whose manifest path has a query string (`sidepanel.html?popup=1`). Keep manifest paths plain.
- Replacing `chrome.tabs.getCurrent` isn't reliable there. Patch the check in the bundle instead.
- A popup is destroyed on close, so each open restarts claude.ai and reloads the chat. This can be trimmed but not cached.
- The in-page floating box (`float/`) didn't work on the tablet. It's kept for reference and isn't part of `build.sh`.

## Credits

- Root cause and the original side panel patch: Domdron, [anthropics/claude-code#95975](https://github.com/anthropics/claude-code/issues/95975). Their README is in `patch/README-upstream.md`.
