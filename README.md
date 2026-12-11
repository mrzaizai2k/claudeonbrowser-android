# claudeonbrowser-android

Claude in Chrome on Vivaldi Android.

Unofficial patches that make the Claude in Chrome extension (tested with 1.0.112) work in Vivaldi on Android, tested on a Galaxy Tab S8. Claude opens as a **resizable toolbar popup**, and dictation works.

Not affiliated with Anthropic or Vivaldi. The patched extension doesn't auto-update. Rebuild it when a new version comes out.

## Build

```bash
./build.sh                 # downloads the current extension from Google's update server
./build.sh path/to/ext     # or use an unpacked extension folder you already have
```

Output goes to `build/`, which git ignores:

| Folder | What it is | Status on the tablet |
|---|---|---|
| `claude-popup-fast/` | popup-p7: popup-p5 + direct open, early claude.ai connection, timing badge | waiting for test |
| `claude-popup-resize/` | popup-p5: resizable popup, dictation fix | works |
| `claude-patched/` | side panel build | panel shows as a tab; not used |

Install: copy the folder to the tablet, then go to `vivaldi://extensions`, remove the store version of Claude, turn on Developer mode, tap **Load unpacked** and pick the folder. The extension ID stays the same, so sign-in works.

## Tests

```bash
tests/run.sh               # runs Node/jsdom simulations against build/
```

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

## Lessons from testing on the tablet

- Vivaldi Android doesn't open a popup whose manifest path has a query string (`sidepanel.html?popup=1`). Keep manifest paths plain.
- Replacing `chrome.tabs.getCurrent` isn't reliable there. Patch the check in the bundle instead.
- A popup is destroyed on close, so each open restarts claude.ai and reloads the chat. This can be trimmed but not cached.
- The in-page floating box (`float/`) didn't work on the tablet. It's kept for reference and isn't part of `build.sh`.

## Credits

- Root cause and the original side panel patch: Domdron, [anthropics/claude-code#95975](https://github.com/anthropics/claude-code/issues/95975). Their README is in `patch/README-upstream.md`.
