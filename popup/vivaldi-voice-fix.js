// Claude in Chrome: Vivaldi dictation fix (service worker, loaded first)
//
// Dictation's websocket gets its sign-in from a network rule that only matches
// requests made outside any tab (tabIds:[TAB_ID_NONE]). In Vivaldi the Claude
// panel/popup lives in a tab, so the rule never matched and dictation failed
// with "Dictation lost its connection". We add the tab ids of open Claude
// panels to that rule. It still applies only to Claude's own voice URL.

const VOICE_TAG = "[Vivaldi voice fix]";
const VOICE_RULE_IDS = new Set([100, 101]);
const voiceTabIds = new Set();
chrome.tabs.onRemoved.addListener((tabId) => voiceTabIds.delete(tabId));

// Must load before vivaldi-sidepanel-patch.js: that patch removes sender.tab,
// and the last-added wrapper runs first, so this one sees the original sender.
{
  const ev = chrome.runtime.onConnect;
  const add = ev.addListener.bind(ev), remove = ev.removeListener.bind(ev), has = ev.hasListener.bind(ev);
  const wrapped = new WeakMap();
  ev.addListener = (fn, ...rest) => {
    let w = wrapped.get(fn);
    if (!w) {
      w = function (port) {
        const tabId = port?.sender?.tab?.id;
        if (port?.name === "sidepanel-voice-auth" && Number.isInteger(tabId)) voiceTabIds.add(tabId);
        return fn.call(this, port);
      };
      wrapped.set(fn, w);
    }
    return add(w, ...rest);
  };
  ev.removeListener = (fn) => remove(wrapped.get(fn) ?? fn);
  ev.hasListener = (fn) => has(wrapped.get(fn) ?? fn);
}

{
  const dnr = chrome.declarativeNetRequest;
  const orig = dnr.updateSessionRules.bind(dnr);
  const patched = function (options, ...rest) {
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
    return orig(options, ...rest);
  };
  try { dnr.updateSessionRules = patched; } catch (e) {}
  if (dnr.updateSessionRules !== patched) {
    try { Object.defineProperty(dnr, "updateSessionRules", { value: patched, configurable: true, writable: true }); }
    catch (e) { console.warn(VOICE_TAG, "could not wrap updateSessionRules", e); }
  }
}

console.log(VOICE_TAG, "active");
