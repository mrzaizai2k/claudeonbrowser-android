// Claude in Chrome: Vivaldi side panel patch, panel side
//
// The side panel learns which tab it works on only from its own ?tabId=. Chrome
// gives each tab its own panel with its own tabId. Vivaldi shows one panel and
// keeps the tabId it was first opened with, even after that tab is closed.
//
// This script runs in sidepanel.html before the app bundle, and only when the
// page is hosted in a Vivaldi panel "tab" (chrome.tabs.getCurrent() returns a
// tab; in a real Chrome side panel it returns undefined). It reloads the panel
// bound to another tab when:
//   - the toolbar icon or shortcut was used on another tab (recorded in
//     storage.session by vivaldi-sidepanel-patch.js in the service worker), or
//   - the bound tab doesn't exist (anymore): then the active tab is used.

// Patch p2 (for 1.0.112+): the panel refuses to render ("Claude isn't available
// on this page") when chrome.tabs.getCurrent() returns a tab and
// chrome.runtime.getContexts({SIDE_PANEL}) is empty, which is always the case in
// Vivaldi. In a side panel (sidepanel.html?tabId=N, not ?mode=window or the MCP
// permission popup) report "no current tab", as Chrome does for a real panel.
// This runs synchronously, before the app bundle (a module script) starts.
const vivaldiRealGetCurrent = chrome.tabs.getCurrent.bind(chrome.tabs);
(() => {
  const q = new URLSearchParams(location.search);
  if (!q.has("tabId") || q.get("mode") === "window" || q.has("mcpPermissionOnly")) return;
  const fake = (cb) => {
    if (typeof cb === "function") { cb(undefined); return; }
    return Promise.resolve(undefined);
  };
  try { chrome.tabs.getCurrent = fake; } catch (e) {}
  if (chrome.tabs.getCurrent !== fake) {
    try { Object.defineProperty(chrome.tabs, "getCurrent", { value: fake, configurable: true, writable: true }); }
    catch (e) { console.warn("[Vivaldi side panel patch] could not override tabs.getCurrent", e); }
  }
})();

(async () => {
  const TAG = "[Vivaldi side panel patch]";
  const PANEL_TAB_KEY = "vivaldiPanelTabId";
  const params = new URLSearchParams(location.search);
  if (params.get("mode") === "window" || params.has("mcpPermissionOnly")) return;

  const self = await vivaldiRealGetCurrent();
  if (!self) return; // real side panel (Chrome), nothing to fix

  const bound = Number(params.get("tabId"));
  const tabExists = (tabId) =>
    Number.isInteger(tabId) && chrome.tabs.get(tabId).then(() => true, () => false);

  async function rebind(tabId) {
    if (!Number.isInteger(tabId) || tabId === bound || tabId === self.id) return false;
    if (!(await tabExists(tabId))) return false;
    console.log(TAG, `rebinding panel from tab ${bound} to tab ${tabId}`);
    params.set("tabId", String(tabId));
    location.replace(`${location.pathname}?${params}`);
    return true;
  }

  async function rebindToActiveTab() {
    const [tab] = await chrome.tabs.query({ active: true, lastFocusedWindow: true });
    if (tab) await rebind(tab.id);
  }

  chrome.storage.onChanged.addListener((changes, area) => {
    if (area === "session" && PANEL_TAB_KEY in changes) rebind(changes[PANEL_TAB_KEY].newValue);
  });

  chrome.tabs.onRemoved.addListener((tabId) => {
    if (tabId === bound) rebindToActiveTab();
  });

  const { [PANEL_TAB_KEY]: requested } = await chrome.storage.session.get(PANEL_TAB_KEY);
  if (await rebind(requested)) return;
  if (!(await tabExists(bound))) await rebindToActiveTab();
})();
