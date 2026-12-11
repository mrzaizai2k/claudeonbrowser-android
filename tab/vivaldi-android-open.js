// Claude in Chrome: open Claude directly as a tab on Vivaldi Android (tab-p8)
//
// Vivaldi on Android has no real side panel. When the extension tries to open
// one (chrome.sidePanel.open, then its tab-group setup), the click can hang for
// ~30 s before Claude shows up. On Android we replace the side panel API so that
// every way of opening Claude (toolbar icon, shortcut, claude.ai) immediately
// opens or switches to a Claude tab bound to the page: sidepanel.html?tabId=N.
//
// Loaded first in service-worker-loader.js. Does nothing outside Android, so
// the same build keeps the real side panel on a PC.

(() => {
  if (!/Android/i.test(navigator.userAgent)) return;
  const TAG = "[Vivaldi Android open]";
  const PANEL_URL = chrome.runtime.getURL("sidepanel.html");
  const PANEL_TAB_KEY = "vivaldiPanelTabId";
  const GUARD_MS = 1500;
  const sp = chrome.sidePanel;
  if (!sp) return; // the extension then shows its own "not supported" notice

  const isClaudeTab = (url) => {
    if (typeof url !== "string" || !url.startsWith(PANEL_URL)) return false;
    const q = new URL(url).searchParams;
    return !q.has("mode") && !q.has("mcpPermissionOnly");
  };

  const recent = new Map(); // page tabId -> time of last open
  async function openPanelTab(tabId) {
    if (!Number.isInteger(tabId)) return;
    const now = Date.now();
    if (now - (recent.get(tabId) ?? 0) < GUARD_MS) return; // same tap reported twice
    recent.set(tabId, now);
    chrome.storage.session.set({ [PANEL_TAB_KEY]: tabId }).catch(() => {});
    const tabs = await chrome.tabs.query({}).catch(() => []);
    const existing = tabs.find((t) => isClaudeTab(t.url ?? t.pendingUrl));
    if (existing) {
      // The Claude tab's rebind script reloads it only if it was bound to another page.
      await chrome.tabs.update(existing.id, { active: true }).catch(() => {});
      if (Number.isInteger(existing.windowId)) chrome.windows?.update(existing.windowId, { focused: true }).catch(() => {});
      return;
    }
    const page = tabs.find((t) => t.id === tabId);
    const create = { url: `${PANEL_URL}?tabId=${tabId}`, active: true, openerTabId: tabId };
    if (Number.isInteger(page?.index)) create.index = page.index + 1;
    if (Number.isInteger(page?.windowId)) create.windowId = page.windowId;
    await chrome.tabs.create(create).catch((e) => console.warn(TAG, "could not open Claude tab", e));
  }

  const replace = (name, fn) => {
    try { sp[name] = fn; } catch (e) {}
    if (sp[name] !== fn) {
      try { Object.defineProperty(sp, name, { value: fn, configurable: true, writable: true }); }
      catch (e) { console.warn(TAG, "could not replace sidePanel." + name, e); }
    }
  };

  // Never wait on the real side panel: resolve at once, open the tab first.
  replace("open", (options, callback) => {
    openPanelTab(options?.tabId).catch(() => {});
    if (typeof callback === "function") { callback(); return; }
    return Promise.resolve();
  });
  replace("setOptions", (options, callback) => {
    if (typeof callback === "function") { callback(); return; }
    return Promise.resolve();
  });

  // Stop the browser itself from trying to open a side panel on icon click.
  try { sp.setPanelBehavior?.({ openPanelOnActionClick: false })?.catch?.(() => {}); } catch (e) {}

  globalThis.__vivaldiOpenPanelTab = openPanelTab; // for tests
  console.log(TAG, "active");
})();
