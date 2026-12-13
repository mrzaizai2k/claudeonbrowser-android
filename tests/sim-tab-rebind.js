// In the tab build on Android a Claude tab never rebinds itself
// (the worker opens one Claude tab per page). Runs the built rebind script.
// Usage: node sim-tab-rebind.js BUILD_DIR
const fs = require("fs");
const src = fs.readFileSync(process.argv[2] + "/vivaldi-panel-rebind.js", "utf8");
const ok = (c, s) => console.log((c ? "PASS " : "FAIL ") + s);

async function run(search, flags) {
  const replaced = [], listeners = [];
  global.location = { search, pathname: "/sidepanel.html", replace: (u) => replaced.push(u) };
  global.chrome = {
    tabs: { getCurrent: async () => ({ id: 999 }), get: async (id) => (id === 948 ? { id } : Promise.reject(new Error("no tab"))), query: async () => [{ id: 948 }], onRemoved: { addListener: (f) => listeners.push(f) } },
    storage: { onChanged: { addListener: (f) => listeners.push(f) }, session: { get: async () => ({ vivaldiPanelTabId: 948 }) } },
  };
  delete globalThis.__vivaldiTabBuild; delete globalThis.__vivaldiAndroid;
  Object.assign(globalThis, flags);
  new Function(src)();
  const seen = await chrome.tabs.getCurrent();
  await new Promise((r) => setTimeout(r, 20));
  return { replaced, listeners, seen };
}

(async () => {
  let r = await run("?tabId=928", { __vivaldiTabBuild: true, __vivaldiAndroid: true });
  ok(r.replaced.length === 0 && r.listeners.length === 0, "tab build, Android: bound to another page than the last tap -> no reload, no listeners");
  ok(r.seen === undefined, "tab build, Android: app still sees side panel mode (getCurrent -> undefined)");
  r = await run("?tabId=928", { __vivaldiTabBuild: true, __vivaldiAndroid: false });
  ok(r.replaced.length === 1, "tab build, not Android: old rebind behaviour kept");
})();
