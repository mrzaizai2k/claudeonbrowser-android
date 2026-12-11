// Claude in Chrome: Vivaldi floating box, service worker part (build float-p3)
//
// Loaded after vivaldi-sidepanel-patch.js and before Anthropic's bundle.
//  1. The toolbar icon (and the toggle shortcut) shows/hides a floating box in
//     the page (float-box.js) instead of opening the side panel.
//  2. Dictation: the voice websocket auth rule only matches requests outside
//     any tab (tabIds:[TAB_ID_NONE]). In Vivaldi the panel lives in a tab, so
//     the rule never matched and dictation failed with "lost its connection".
//     We add the tab ids of open Claude panels to that rule.
//  3. claude.ai embedded in the box's panel is recognized as the side panel
//     embed (its parent frame is our sidepanel.html).
//  4. The box is hidden while Claude takes screenshots or sends clicks/keys to
//     a page, so it is never captured and never blocks Claude's clicks.

const FLOAT_TAG = "[Vivaldi float box]";
const FLOAT_SIDEPANEL_URL = chrome.runtime.getURL("sidepanel.html");
const FLOAT_PANEL_TAB_KEY = "vivaldiPanelTabId";

function floatWrapEvent(event, adapt) {
  const wrapped = new WeakMap();
  const add = event.addListener.bind(event);
  const remove = event.removeListener.bind(event);
  const has = event.hasListener.bind(event);
  event.addListener = (fn, ...rest) => {
    let w = wrapped.get(fn);
    if (!w) {
      w = adapt(fn);
      if (w === null) return; // listener dropped
      wrapped.set(fn, w);
    }
    return add(w, ...rest);
  };
  event.removeListener = (fn) => remove(wrapped.get(fn) ?? fn);
  event.hasListener = (fn) => has(wrapped.get(fn) ?? fn);
  return add;
}

function floatOverride(obj, name, value) {
  try { obj[name] = value; } catch (e) {}
  if (obj[name] !== value) {
    try { Object.defineProperty(obj, name, { value, configurable: true, writable: true }); }
    catch (e) { console.warn(FLOAT_TAG, "could not override", name, e); }
  }
}

// ---- 1. Icon and shortcut toggle the floating box -------------------------

async function toggleFloatBox(tab) {
  const tabId = tab?.id;
  if (!Number.isInteger(tabId)) return;
  chrome.storage.session.set({ [FLOAT_PANEL_TAB_KEY]: tabId }).catch(() => {});
  try {
    await chrome.scripting.executeScript({
      target: { tabId },
      func: (id) => { globalThis.__claudeFloatTabId = id; },
      args: [tabId],
    });
    await chrome.scripting.executeScript({ target: { tabId }, files: ["float-box.js"] });
  } catch (e) {
    // Pages where extensions can't run (vivaldi://, the Web Store...): open the
    // panel as a normal tab bound to this tab instead.
    console.warn(FLOAT_TAG, "can't show the box on this page, opening a tab", e);
    chrome.tabs.create({ url: `${FLOAT_SIDEPANEL_URL}?tabId=${tabId}`, index: (tab.index ?? 0) + 1 });
  }
}

const addActionListener = floatWrapEvent(chrome.action.onClicked, () => null);
addActionListener((tab) => toggleFloatBox(tab));

const PANEL_COMMANDS = new Set(["toggle-side-panel", "focus-side-panel"]);
const addCommandListener = floatWrapEvent(chrome.commands.onCommand, (fn) => function (command, tab) {
  if (PANEL_COMMANDS.has(command)) return;
  return fn.call(this, command, tab);
});
addCommandListener((command, tab) => {
  if (!PANEL_COMMANDS.has(command)) return;
  if (tab?.id) return toggleFloatBox(tab);
  chrome.tabs.query({ active: true, currentWindow: true }).then(([t]) => toggleFloatBox(t));
});

// ---- 2. Dictation: let the voice auth rule match panels hosted in a tab ----

const VOICE_RULE_IDS = new Set([100, 101]);
const voiceTabIds = new Set();
chrome.tabs.onRemoved.addListener((tabId) => voiceTabIds.delete(tabId));

floatWrapEvent(chrome.runtime.onConnect, (fn) => function (port) {
  const tabId = port?.sender?.tab?.id;
  if (port?.name === "sidepanel-voice-auth" && Number.isInteger(tabId)) voiceTabIds.add(tabId);
  return fn.call(this, port);
});

const dnr = chrome.declarativeNetRequest;
const origUpdateSessionRules = dnr.updateSessionRules.bind(dnr);
floatOverride(dnr, "updateSessionRules", function (options, ...rest) {
  if (options?.addRules?.length && voiceTabIds.size) {
    options = {
      ...options,
      addRules: options.addRules.map((rule) => {
        const tabIds = rule?.condition?.tabIds;
        if (!VOICE_RULE_IDS.has(rule.id) || !Array.isArray(tabIds) || !tabIds.includes(chrome.tabs.TAB_ID_NONE)) return rule;
        return { ...rule, condition: { ...rule.condition, tabIds: [...new Set([...tabIds, ...voiceTabIds])] } };
      }),
    };
  }
  return origUpdateSessionRules(options, ...rest);
});

// ---- 3. claude.ai inside the box's panel ----------------------------------

const FLOAT_EMBED_MESSAGES = new Set(["get_sidepanel_host_info", "open_options", "set_locale"]);

async function isEmbedInFloatPanel(sender) {
  try {
    const tabId = sender.tab.id;
    const frame = await chrome.webNavigation.getFrame({ tabId, frameId: sender.frameId });
    if (!frame || frame.parentFrameId < 0) return false;
    const parent = await chrome.webNavigation.getFrame({ tabId, frameId: frame.parentFrameId });
    return typeof parent?.url === "string" && parent.url.startsWith(FLOAT_SIDEPANEL_URL);
  } catch (e) {
    return false;
  }
}

floatWrapEvent(chrome.runtime.onMessageExternal, (fn) => function (message, sender, sendResponse) {
  const candidate =
    FLOAT_EMBED_MESSAGES.has(message?.type) &&
    sender?.tab &&
    sender.origin === "https://claude.ai" &&
    Number.isInteger(sender.frameId) && sender.frameId > 0 &&
    typeof sender.url === "string" && sender.url.includes("surface=cic_sidepanel") &&
    !(sender.tab.url ?? "").startsWith(FLOAT_SIDEPANEL_URL);
  if (!candidate) return fn.call(this, message, sender, sendResponse);
  isEmbedInFloatPanel(sender).then((ok) => {
    const { tab, ...rest } = sender;
    fn.call(this, message, ok ? rest : sender, sendResponse);
  });
  return true; // keep sendResponse alive for the async check
});

// ---- 4. Hide the box while Claude looks at or acts on the page ------------

const RESTORE_DELAY_MS = 400;
const HIDE_ACK_TIMEOUT_MS = 200;
const hiddenTabs = new Map(); // tabId -> restore timer

function needsHide(method) {
  return method === "Page.captureScreenshot" || (typeof method === "string" && method.startsWith("Input."));
}

async function hideBox(tabId) {
  if (!Number.isInteger(tabId)) return;
  const timer = hiddenTabs.get(tabId);
  if (timer !== undefined) { clearTimeout(timer); hiddenTabs.set(tabId, null); return; }
  hiddenTabs.set(tabId, null);
  await Promise.race([
    chrome.tabs.sendMessage(tabId, { floatBox: "hide-for-agent" }, { frameId: 0 }).catch(() => {}),
    new Promise((r) => setTimeout(r, HIDE_ACK_TIMEOUT_MS)),
  ]);
}

function scheduleRestore(tabId) {
  if (!Number.isInteger(tabId)) return;
  clearTimeout(hiddenTabs.get(tabId) ?? undefined);
  hiddenTabs.set(tabId, setTimeout(() => {
    hiddenTabs.delete(tabId);
    chrome.tabs.sendMessage(tabId, { floatBox: "restore" }, { frameId: 0 }).catch(() => {});
  }, RESTORE_DELAY_MS));
}

const origSendCommand = chrome.debugger.sendCommand.bind(chrome.debugger);
floatOverride(chrome.debugger, "sendCommand", function (target, method, params, callback) {
  const tabId = target?.tabId;
  if (!needsHide(method) || !Number.isInteger(tabId)) {
    return callback === undefined ? origSendCommand(target, method, params) : origSendCommand(target, method, params, callback);
  }
  const ready = hideBox(tabId);
  if (typeof callback === "function") {
    // Callback form: hand Anthropic's callback the real result and lastError.
    ready.then(() => origSendCommand(target, method, params, (result) => {
      scheduleRestore(tabId);
      callback(result);
    }));
    return;
  }
  return ready.then(() => origSendCommand(target, method, params)).finally(() => scheduleRestore(tabId));
});

const origCaptureVisibleTab = chrome.tabs.captureVisibleTab.bind(chrome.tabs);
floatOverride(chrome.tabs, "captureVisibleTab", async function (windowId, options) {
  const query = Number.isInteger(windowId) ? { active: true, windowId } : { active: true, currentWindow: true };
  const [tab] = await chrome.tabs.query(query).catch(() => []);
  await hideBox(tab?.id);
  try {
    return await origCaptureVisibleTab(windowId, options);
  } finally {
    scheduleRestore(tab?.id);
  }
});

console.log(FLOAT_TAG, "active");
