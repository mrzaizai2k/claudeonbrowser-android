// Runs tab-direct.js and the patched BJe check in a fake sidepanel.html page.
// Usage: node sim-tab-direct.js BUILD_DIR
const fs = require("fs"); const { JSDOM } = require("jsdom");
const D = process.argv[2];
const direct = fs.readFileSync(D + "/tab-direct.js", "utf8");
const boot = fs.readFileSync(D + "/assets/" + fs.readdirSync(D + "/assets").find((f) => /^boot-.*\.js$/.test(f)), "utf8");
const bje = boot.slice(boot.indexOf("async function BJe(){"), boot.indexOf("function zJe(){"));
const ok = (c, s) => console.log((c ? "PASS " : "FAIL ") + s);
const never = () => new Promise(() => {});

function page(search, { stored, storageHangs = false, existing = [77, 10, 11] } = {}) {
  const dom = new JSDOM("<!doctype html><html><head></head><body></body></html>", { runScripts: "outside-only", url: "https://ext.test/sidepanel.html" + search });
  const w = dom.window;
  w.chrome = {
    storage: { session: { get: async (k) => (storageHangs ? never() : { [k]: stored }) } },
    tabs: {
      get: async (id) => { if (!existing.includes(id)) throw new Error("no tab"); return { id }; },
      getCurrent: async () => ({ id: 500 }),
      query: async () => [
        { id: 500, url: "https://ext.test/sidepanel.html", lastAccessed: 999 },
        { id: 10, url: "https://vnexpress.net/", lastAccessed: 50 },
        { id: 11, url: "https://voz.vn/", lastAccessed: 80 },
      ],
    },
    runtime: { getContexts: async () => [], ContextType: { SIDE_PANEL: "SIDE_PANEL" } },
  };
  w.CJe = { getState: () => ({ setPermissionMode() {} }) }; w.We = "x"; w.iu = async () => null;
  w.eval(direct); w.eval(bje);
  return w;
}

(async () => {
  let w = page("", { stored: 77 });
  let r = await w.BJe();
  ok(w.location.search === "?tabId=77" && r.kind === "sidePanel", `bookmark: uses the last tapped tab -> ${w.location.search} ${r.kind}`);

  w = page("", { stored: 999 });
  r = await w.BJe();
  ok(w.location.search === "?tabId=11", `stored tab closed: falls back to the most recently used page -> ${w.location.search}`);

  w = page("", { storageHangs: true });
  const t0 = Date.now();
  r = await w.BJe();
  const ms = Date.now() - t0;
  ok(w.location.search === "?tabId=11" && ms < 1300, `storage hangs: falls back after ${ms} ms (limit ~1 s) -> ${w.location.search}`);

  for (const s of ["?tabId=5", "?mode=window", "?popup=1", "?mcpPermissionOnly=true"]) {
    w = page(s, { stored: 77 });
    ok(w.location.search === s && w.__vivaldiTabReady === undefined, "untouched: " + s);
  }
})();
