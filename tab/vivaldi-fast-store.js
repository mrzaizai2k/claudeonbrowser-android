// Claude in Chrome: Vivaldi Android fast copy of "features"
//
// On the tablet every chrome.storage.local read of "features" (Claude's saved
// feature settings) takes ~4 s, and Claude waits for it about three times while
// loading. This keeps a copy in chrome.storage.session (in memory) and serves
// "features" from it; other keys are still read from storage.local.
//   - writes still go to storage.local, so storage.onChanged works as before;
//   - the worker updates the copy whenever "features" changes in storage.local;
//   - storage.session is cleared when the browser restarts: the first read
//     after that goes to storage.local and fills the copy again.
// Loaded right after vivaldi-trace.js in the worker and in sidepanel.html.
// Android only.

(() => {
  if (!/Android/i.test(navigator.userAgent) || globalThis.__vivaldiFastStore) return;
  const KEY = "features";
  const COPY = "vivaldiFeaturesCopy";
  const local = chrome.storage?.local;
  const session = chrome.storage?.session;
  if (!local?.get || !session?.get) return;
  const IS_SW = typeof ServiceWorkerGlobalScope !== "undefined" && globalThis instanceof ServiceWorkerGlobalScope;
  const realGet = local.get.bind(local);
  const sGet = session.get.bind(session);
  const sSet = session.set.bind(session);
  const sRemove = session.remove.bind(session);
  const note = (name, ms) => globalThis.__vivaldiTrace?.add({ where: IS_SW ? "sw" : "page", name, at: Date.now() - ms, ms, outcome: "ok" });

  // Split a get() request into "features" and the rest, in the same form.
  function split(keys) {
    if (typeof keys === "string") return keys === KEY ? { rest: null } : undefined;
    if (Array.isArray(keys)) {
      if (!keys.includes(KEY)) return undefined;
      const rest = keys.filter((k) => k !== KEY);
      return { rest: rest.length ? rest : null };
    }
    if (keys && typeof keys === "object") {
      if (!(KEY in keys)) return undefined;
      const rest = { ...keys }; delete rest[KEY];
      return { rest: Object.keys(rest).length ? rest : null };
    }
    return undefined; // null / undefined: everything, read as usual
  }

  async function readCopy() {
    try { return (await sGet(COPY))[COPY]; } catch (e) { return undefined; }
  }
  const saveCopy = (value) => (value === undefined ? sRemove(COPY) : sSet({ [COPY]: { v: value } })).catch(() => {});

  async function get(keys) {
    const parts = split(keys);
    if (!parts) return realGet(keys);
    const t0 = Date.now();
    const copy = await readCopy();
    if (!copy || !("v" in copy)) {
      const result = await realGet(keys);
      // With a defaults object a missing value comes back as the default: don't copy that.
      const withDefaults = keys && typeof keys === "object" && !Array.isArray(keys);
      if (!withDefaults && result && KEY in result) saveCopy(result[KEY]);
      return result;
    }
    const result = parts.rest === null ? {} : await realGet(parts.rest);
    result[KEY] = copy.v;
    note(`features served from the in-memory copy (rest: ${parts.rest === null ? "none" : "storage.local"})`, Date.now() - t0);
    return result;
  }

  const fn = function (keys, callback) {
    if (typeof keys === "function") { callback = keys; keys = null; }
    const p = get(keys);
    if (typeof callback === "function") {
      p.then((r) => callback(r), (e) => { console.warn("[Vivaldi fast store]", e); callback(undefined); });
      return;
    }
    return p;
  };
  try { local.get = fn; } catch (e) {}
  if (local.get !== fn) {
    try { Object.defineProperty(local, "get", { value: fn, configurable: true, writable: true }); } catch (e) { return; }
  }

  // The worker keeps the copy in step with storage.local.
  if (IS_SW) {
    chrome.storage.onChanged.addListener((changes, area) => {
      if (area === "local" && KEY in changes) saveCopy(changes[KEY].newValue);
    });
  }
  globalThis.__vivaldiFastStore = { get, split, COPY };
})();
