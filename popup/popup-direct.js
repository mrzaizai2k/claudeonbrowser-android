// Claude in Chrome: Vivaldi popup build, direct open
//
// The toolbar popup opens plain "sidepanel.html" (manifest default_popup).
// Vivaldi Android does not open a popup whose manifest path has a query string
// (an earlier build used "sidepanel.html?popup=1" and the popup never appeared), so the
// popup is recognized here instead: sidepanel.html with no tabId, no mode and
// no mcpPermissionOnly can only be our popup (this build never opens a side
// panel, and the extension's own windows always carry one of those params).
//
// 1. Synchronously mark the URL with ?popup=1, before the other scripts read it.
// 2. Look up the tab the popup was opened on and add ?tabId=N. The app's first
//    check (BJe, patched) awaits globalThis.__vivaldiTabReady, so nothing reads
//    tabId before it is there.

(() => {
  const q = new URLSearchParams(location.search);
  if (q.has("tabId") || q.has("mode") || q.has("mcpPermissionOnly")) return;
  const setUrl = () => history.replaceState(history.state, "", `${location.pathname}?${q}${location.hash}`);
  if (!q.has("popup")) { q.set("popup", "1"); setUrl(); }
  globalThis.__vivaldiTabReady = chrome.tabs
    .query({ active: true, currentWindow: true })
    .then(([tab]) => {
      if (!Number.isInteger(tab?.id)) return;
      q.set("tabId", String(tab.id));
      setUrl();
      chrome.storage.session.set({ vivaldiPanelTabId: tab.id }).catch(() => {});
    })
    .catch((e) => console.warn("[Vivaldi popup] tab lookup failed", e));
})();
