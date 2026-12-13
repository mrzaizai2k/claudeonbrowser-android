const fs = require("fs"); const { JSDOM } = require("jsdom"); const D = process.argv[2];
const read = (f) => fs.readFileSync(D + "/" + f, "utf8");
const boot = read("assets/" + fs.readdirSync(D + "/assets").find((f) => /^boot-.*\.js$/.test(f)));
const bje = boot.slice(boot.indexOf("async function BJe(){"), boot.indexOf("function zJe(){"));
const ok = (c, s) => console.log((c ? "PASS " : "FAIL ") + s);
function page(search) {
  const dom = new JSDOM("<!doctype html><html><head></head><body><div id=root></div></body></html>", { runScripts: "outside-only", url: "https://ext.test/sidepanel.html" + search });
  const w = dom.window; w.Element.prototype.setPointerCapture = () => {};
  let replaced = [];
  w.chrome = { tabs: { query: () => new Promise((r) => setTimeout(() => r([{ id: 77 }]), 30)), getCurrent: async () => ({ id: 999 }), get: async (id) => ({ id }), onRemoved: { addListener() {} } },
    storage: { session: { set: async () => {}, get: async () => ({}) }, onChanged: { addListener() {} } },
    runtime: { getContexts: async () => [], ContextType: { SIDE_PANEL: "SIDE_PANEL" } } };
  w.CJe = { getState: () => ({ setPermissionMode() {} }) }; w.We = "x"; w.iu = async () => null;
  const origReplace = w.location.replace; 
  // Load in the same order as sidepanel.html
  for (const f of ["popup-direct.js", "vivaldi-panel-rebind.js", "popup-size.js"]) w.eval(read(f));
  w.eval(bje);
  return w;
}
(async () => {
  let w = page("");
  ok(w.location.search === "?popup=1", "plain sidepanel.html: marked as popup immediately (" + w.location.search + ")");
  ok([...w.document.querySelectorAll("style")].some((s) => s.textContent.includes("width:420px")), "size controls see popup mode");
  const r = await w.BJe();
  ok(w.location.search === "?popup=1&tabId=77" && r.kind === "sidePanel", "after BJe: " + w.location.search + " " + r.kind);
  await new Promise((r) => setTimeout(r, 50));
  ok(w.location.search === "?popup=1&tabId=77", "rebind script did not reload or redirect the popup");
  for (const s of ["?mode=window", "?mcpPermissionOnly=true&requestId=1", "?tabId=5"]) {
    w = page(s); ok(w.location.search === s && w.__vivaldiTabReady === undefined, "other mode untouched: " + s);
  }
})();
