// Claude in Chrome: Vivaldi side panel patch
//
// Vivaldi hosts extension side panels as tabs. So for the side panel page, and
// for the claude.ai frame embedded in it, `sender.tab` is set, where Chrome
// leaves it undefined. The service worker treats "no sender.tab" as proof that
// a message came from the side panel, for example:
//
//     function Si(e){ return void 0===e.tab && e.id===chrome.runtime.id }
//
// With sender.tab set, it drops the "cic-panel" port, refuses CIC_IFRAME_*
// messages ("sender is not an extension page"), and withholds the account from
// claude.ai's get_sidepanel_host_info. claude.ai then shows
// "Can't reach the Claude extension."
//
// This file runs before the service worker bundle and wraps the runtime
// listeners. Only when a sender is this extension's side panel (or a frame
// inside it) do listeners see the sender without `tab`, and only for the
// side-panel-specific messages and ports below. Everything else is untouched.

const SIDEPANEL_URL = chrome.runtime.getURL("sidepanel.html");
const TAG = "[Vivaldi side panel patch]";

// Messages from the side panel page itself (onMessage).
const PANEL_MESSAGE_PREFIX = "CIC_IFRAME_";
// Ports opened by the side panel page itself (onConnect).
const PANEL_PORTS = new Set(["cic-panel", "sidepanel-voice-auth"]);
// Messages from claude.ai embedded in the side panel (onMessageExternal).
const EMBED_ORIGINS = new Set(["https://claude.ai"]);
const EMBED_MESSAGES = new Set(["get_sidepanel_host_info", "open_options", "set_locale"]);

const isSidePanelUrl = (url) => typeof url === "string" && url.startsWith(SIDEPANEL_URL);

// The side panel page: our own extension page, shown in a Vivaldi panel "tab".
function isOwnSidePanel(sender) {
  return (
    !!sender?.tab &&
    sender.id === chrome.runtime.id &&
    isSidePanelUrl(sender.url)
  );
}

// claude.ai inside the side panel: its "tab" is the panel, i.e. sidepanel.html.
// claude.ai in a normal tab has its own URL as the tab URL and isn't matched.
function isEmbedInSidePanel(sender) {
  return (
    !!sender?.tab &&
    EMBED_ORIGINS.has(sender.origin) &&
    isSidePanelUrl(sender.tab.url ?? sender.tab.pendingUrl)
  );
}

function withoutTab(sender) {
  const { tab, ...rest } = sender;
  return rest;
}

// Wraps addListener/removeListener/hasListener of a chrome.events.Event so the
// original bundle can still remove the listeners it registered.
function wrapEvent(event, adapt) {
  const wrapped = new WeakMap();
  const add = event.addListener.bind(event);
  const remove = event.removeListener.bind(event);
  const has = event.hasListener.bind(event);
  event.addListener = (fn, ...rest) => {
    let w = wrapped.get(fn);
    if (!w) {
      w = adapt(fn);
      wrapped.set(fn, w);
    }
    return add(w, ...rest);
  };
  event.removeListener = (fn) => remove(wrapped.get(fn) ?? fn);
  event.hasListener = (fn) => has(wrapped.get(fn) ?? fn);
}

function wrapMessages(event, applies) {
  wrapEvent(event, (fn) => function (message, sender, sendResponse) {
    if (applies(message, sender)) sender = withoutTab(sender);
    return fn.call(this, message, sender, sendResponse);
  });
}

wrapMessages(
  chrome.runtime.onMessage,
  (message, sender) =>
    typeof message?.type === "string" &&
    message.type.startsWith(PANEL_MESSAGE_PREFIX) &&
    isOwnSidePanel(sender)
);

wrapMessages(
  chrome.runtime.onMessageExternal,
  (message, sender) => {
    if (!EMBED_MESSAGES.has(message?.type)) return false;
    if (isEmbedInSidePanel(sender)) return true;
    if (sender?.tab && EMBED_ORIGINS.has(sender.origin) && sender.url?.includes("surface=cic_sidepanel")) {
      console.warn(TAG, "side panel embed not recognized; tab url:", sender.tab.url, sender);
    }
    return false;
  }
);

wrapEvent(chrome.runtime.onConnect, (fn) => function (port) {
  if (PANEL_PORTS.has(port?.name) && isOwnSidePanel(port.sender)) {
    try {
      Object.defineProperty(port, "sender", { value: withoutTab(port.sender), configurable: true });
    } catch (e) {
      console.warn(TAG, "could not override port.sender", e);
    }
  }
  return fn.call(this, port);
});

// Vivaldi ignores per-tab side panel paths: once open, the panel keeps the
// ?tabId= it first loaded with. Record the tab the toolbar icon (or the
// shortcut) was used on. vivaldi-panel-rebind.js binds the panel to that tab,
// both when the panel loads and while it's open.
const PANEL_TAB_KEY = "vivaldiPanelTabId";
const rememberPanelTab = (tabId) => {
  if (Number.isInteger(tabId)) chrome.storage.session.set({ [PANEL_TAB_KEY]: tabId }).catch(() => {});
};
chrome.action?.onClicked.addListener((tab) => rememberPanelTab(tab?.id));
chrome.commands?.onCommand.addListener((command) => {
  if (command !== "toggle-side-panel") return;
  chrome.tabs.query({ active: true, currentWindow: true }).then(([tab]) => rememberPanelTab(tab?.id));
});

console.log(TAG, "active");
