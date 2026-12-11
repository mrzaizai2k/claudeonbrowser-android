// Claude in Chrome: Vivaldi tab build, direct link (tab-p8)
//
// sidepanel.html opened without ?tabId= (a bookmark or a typed link) must know
// which page to work on. Before the app bundle runs, find that tab within 1 s:
//   1. the tab you last tapped the Claude icon on (storage.session), if it still exists,
//   2. otherwise the most recently used other tab in this window,
// and add ?tabId=N to the URL. The app's first check (BJe, patched) awaits
// globalThis.__vivaldiTabReady, so it never waits longer than that.

(() => {
  const q = new URLSearchParams(location.search);
  if (q.has("tabId") || q.has("mode") || q.has("mcpPermissionOnly") || q.has("popup")) return;
  const PANEL_TAB_KEY = "vivaldiPanelTabId";
  const TIMEOUT_MS = 1000;
  const self = location.href.split("?")[0];

  async function stored() {
    const { [PANEL_TAB_KEY]: id } = await chrome.storage.session.get(PANEL_TAB_KEY);
    if (!Number.isInteger(id)) return undefined;
    return chrome.tabs.get(id).then((t) => t.id, () => undefined);
  }

  async function lastUsed() {
    const me = await chrome.tabs.getCurrent().catch(() => undefined);
    const tabs = await chrome.tabs.query({ lastFocusedWindow: true });
    const others = tabs.filter((t) => t.id !== me?.id && !(t.url ?? "").startsWith(self));
    others.sort((a, b) => (b.lastAccessed ?? 0) - (a.lastAccessed ?? 0));
    return others[0]?.id;
  }

  const timeout = (ms) => new Promise((r) => setTimeout(() => r(undefined), ms));
  const started = Date.now();
  globalThis.__vivaldiTabReady = (async () => {
    let id = await Promise.race([stored().catch(() => undefined), timeout(TIMEOUT_MS)]);
    if (!Number.isInteger(id)) {
      id = await Promise.race([lastUsed().catch(() => undefined), timeout(Math.max(100, TIMEOUT_MS - (Date.now() - started)))]);
    }
    if (!Number.isInteger(id)) return;
    q.set("tabId", String(id));
    history.replaceState(history.state, "", `${location.pathname}?${q}${location.hash}`);
  })();
})();
