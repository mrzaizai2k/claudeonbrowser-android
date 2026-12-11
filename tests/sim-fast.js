const fs = require("fs"); const { JSDOM } = require("jsdom");
const D = process.argv[2];
const direct = fs.readFileSync(D + "/popup-direct.js", "utf8"), timing = fs.readFileSync(D + "/popup-timing.js", "utf8");
const boot = fs.readFileSync(require("path").join(D, "assets", fs.readdirSync(D + "/assets").find((f) => /^boot-.*\.js$/.test(f))), "utf8");
// Extract the patched BJe function from the real bundle.
const start = boot.indexOf("async function BJe(){"), end = boot.indexOf("function zJe(){", start);
const bje = boot.slice(start, end);
const ok = (c, s) => console.log((c ? "PASS " : "FAIL ") + s);
function page(search) {
  const dom = new JSDOM("<!doctype html><html><head></head><body></body></html>", { runScripts: "outside-only", url: "https://ext.test/sidepanel.html" + search });
  const w = dom.window; let stored = null;
  w.chrome = { tabs: { query: () => new Promise((r) => setTimeout(() => r([{ id: 77 }]), 30)), getCurrent: async () => ({ id: 999 }) },
    storage: { session: { set: async (o) => { stored = o; } } },
    runtime: { getContexts: async () => [], ContextType: { SIDE_PANEL: "SIDE_PANEL" } } };
  w.CJe = { getState: () => ({ setPermissionMode() {} }) }; w.We = "x"; w.iu = async () => null;
  w.eval(direct); w.eval(timing); w.eval(bje);
  return { w, stored: () => stored };
}
(async () => {
  let p = page("?popup=1");
  ok(p.w.location.search === "?popup=1", "before lookup: no tabId yet");
  const r = await p.w.BJe();
  ok(p.w.location.search === "?popup=1&tabId=77", "after BJe: URL is " + p.w.location.search);
  ok(r.kind === "sidePanel", "patched BJe returns sidePanel (not refused): " + JSON.stringify(r));
  ok(p.stored()?.vivaldiPanelTabId === 77, "tab id saved for the service worker");
  p = page("?tabId=5");
  const r2 = await p.w.BJe();
  ok(p.w.location.search === "?tabId=5" && r2.kind === "sidePanel" && p.w.__vivaldiTabReady === undefined, "side panel mode unchanged");
  // Timing badge
  p = page("?popup=1");
  const f = p.w.document.createElement("iframe"); f.setAttribute("src", "https://claude.ai/cic/new?surface=cic_sidepanel");
  p.w.document.body.appendChild(f);
  await new Promise((r) => setTimeout(r, 20));
  f.dispatchEvent(new p.w.Event("load"));
  const badge = [...p.w.document.body.children].find((e) => e !== f);
  ok(!!badge, "timing badge shown after claude.ai frame loads");
})();
