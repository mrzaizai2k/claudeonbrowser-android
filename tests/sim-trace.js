// Runs vivaldi-trace.js in a fake service worker (Node) and a fake Claude tab (jsdom).
// Usage: node sim-trace.js BUILD_DIR
const fs = require("fs"); const { JSDOM } = require("jsdom");
const src = fs.readFileSync(process.argv[2] + "/vivaldi-trace.js", "utf8");
const ok = (c, s) => console.log((c ? "PASS " : "FAIL ") + s);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const later = (ms, v, fail) => new Promise((res, rej) => setTimeout(() => (fail ? rej(new Error(v)) : res(v)), ms));
const ANDROID = "Mozilla/5.0 (Linux; Android 14; SM-X706B) AppleWebKit/537.36 Chrome/150 Mobile Safari/537.36 Vivaldi/8.3";
const DESKTOP = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/150 Safari/537.36";

function fakeChrome(session, local) {
  const area = (store) => ({
    get: async (k) => ({ [k]: store[k] }), set: async (o) => { Object.assign(store, o); },
    getKeys: async () => Object.keys(store),
    getBytesInUse: async (k) => (k == null ? JSON.stringify(store).length : JSON.stringify(store[k] ?? "").length),
  });
  return {
    storage: { session: area(session), local: area(local), managed: area({}) },
    identity: { launchWebAuthFlow: () => later(600, "https://x.chromiumapp.org/?code=1") },
    runtime: { sendMessage: (m, cb) => (typeof cb === "function" ? (cb("cb-reply"), undefined) : later(10, "reply")), getContexts: async () => [] },
    tabs: { get: async (id) => ({ id }), query: async () => [], getCurrent: () => new Promise(() => {}) },
  };
}

async function workerTests() {
  const session = { accessToken: "SECRET" }, local = {};
  const chrome = fakeChrome(session, local);
  global.chrome = chrome;
  global.navigator = { userAgent: ANDROID };
  global.location = { href: "chrome-extension://abc/service-worker-loader.js" };
  global.ServiceWorkerGlobalScope = { [Symbol.hasInstance]: () => true };
  global.fetch = (u) => (String(u).includes("slow") ? later(600, "bad gateway", true) : later(5, { ok: true }));
  delete globalThis.__vivaldiTrace;
  new Function(src)();

  ok(globalThis.__vivaldiAndroid === true && globalThis.__vivaldiTabBuild === true, "worker: flags set");
  const s = await chrome.storage.session.get("accessToken");
  ok(s.accessToken === "SECRET", "worker: wrapped storage.session.get returns the same value");
  const r = await chrome.identity.launchWebAuthFlow({ url: "https://claude.ai/oauth" });
  ok(r.startsWith("https://x.chromiumapp.org"), "worker: wrapped launchWebAuthFlow returns the same value");
  let err;
  try { await fetch("https://api.anthropic.com/slow?token=abc"); } catch (e) { err = e; }
  ok(err?.message === "bad gateway", "worker: wrapped fetch passes the error through");
  await fetch("https://claude.ai/fast");
  let cbReply; chrome.runtime.sendMessage({ type: "x" }, (v) => { cbReply = v; });
  ok(cbReply === "cb-reply", "worker: callback form passes straight through");
  chrome.tabs.getCurrent(); // never answers
  await sleep(700);

  const saved = session.vivaldiTraceSw ?? [];
  const names = saved.map((e) => e.name);
  ok(names.includes("worker started"), "worker: start time recorded");
  ok(names.some((n) => /^login at start: session token yes, disk token no$/.test(n)), "worker: login state recorded as yes/no only");
  ok(!JSON.stringify(saved).includes("SECRET"), "worker: token value never stored");
  const auth = saved.find((e) => e.name === "identity.launchWebAuthFlow");
  ok(auth && auth.ms >= 500 && auth.outcome === "ok", `worker: slow launchWebAuthFlow recorded (${auth?.ms} ms)`);
  const f = saved.find((e) => e.name.startsWith("fetch api.anthropic.com/slow"));
  ok(f && f.outcome.startsWith("error") && !f.name.includes("token="), "worker: slow failing fetch recorded, without the query string");
  ok(!names.some((n) => n.includes("claude.ai/fast")) && !names.some((n) => n.startsWith("storage.session.get accessToken")), "worker: fast calls not recorded");
  const p = saved.find((e) => e.name === "tabs.getCurrent");
  ok(p && p.outcome === "pending" && p.ms === null, "worker: call that never answers recorded as pending");
  delete global.ServiceWorkerGlobalScope;
}

async function pageTests() {
  const t0 = Date.now();
  const session = { vivaldiTraceSw: [
    { where: "sw", name: "worker started", at: t0 - 100, ms: 0, outcome: "mark" },
    { where: "sw", name: "identity.launchWebAuthFlow", at: t0 + 50, ms: 35000, outcome: "error: timed out" },
    { where: "sw", name: "fetch old.example/x", at: t0 - 600000, ms: 900, outcome: "ok" }, // long before this page
  ] };
  const dom = new JSDOM('<!doctype html><html><head></head><body><div id="root"></div></body></html>', { runScripts: "outside-only", url: "chrome-extension://abc/sidepanel.html?tabId=5" });
  const w = dom.window;
  const shadows = [];
  const attach = w.Element.prototype.attachShadow;
  w.Element.prototype.attachShadow = function () { const r = attach.call(this, { mode: "open" }); shadows.push(r); return r; };
  let copied;
  Object.defineProperty(w.navigator, "userAgent", { value: ANDROID });
  Object.defineProperty(w.navigator, "clipboard", { value: { writeText: async (t) => { copied = t; } } });
  w.chrome = fakeChrome(session, { features: { a: 1 }, bigBlob: "SECRETVALUE".repeat(3000) });
  w.eval(src);
  ok(w.__vivaldiAndroid === true, "page: flags set");

  const root = w.document.getElementById("root");
  root.innerHTML = '<div class="flex h-screen items-center justify-center"><span>spinner</span></div>';
  await sleep(700);
  const badge = () => shadows[0]?.textContent ?? "";
  ok(/⏱ loading \d+\.\ds/.test(badge()), `page: badge counts while loading -> "${badge().trim().slice(0, 40)}"`);
  root.innerHTML = '<div class="flex flex-col h-screen"><div data-testid="panel-region"><textarea></textarea></div></div>';
  await sleep(100);
  ok(/⏱ \d+\.\ds · sw identity\.launchWebAuthFlow 35\.0s/.test(badge()), `page: badge shows ready time and slowest call -> "${badge().trim()}"`);

  shadows[0].querySelector('[data-act="toggle"]').dispatchEvent(new w.MouseEvent("click", { bubbles: true, composed: true }));
  await sleep(50);
  const list = shadows[0].querySelector("pre")?.textContent ?? "";
  ok(list.includes("ready (loading screen gone)") && list.includes("sw identity.launchWebAuthFlow 35.0s [error: timed out]"), "page: tap opens the full list");
  ok(!list.includes("old.example"), "page: worker entries from long before this page are left out");
  shadows[0].querySelector('[data-act="copy"]').dispatchEvent(new w.MouseEvent("click", { bubbles: true, composed: true }));
  await sleep(50);
  ok(copied?.startsWith("Claude tab ready after") && copied.includes("launchWebAuthFlow"), "page: Copy puts the list on the clipboard");
  await sleep(1700);
  const t = await w.__vivaldiTrace.text();
  const m = t.slice(t.indexOf("Measurements:"));
  ok(/storage speed at start: local missing key \d+ ms, session missing key \d+ ms, session features copy absent/.test(m), "page: storage speed measured at start");
  ok(/storage speed 1\.5 s after ready:/.test(m), "page: storage speed measured again after ready");
  ok(/page open: /.test(m) && /files: /.test(m) && /running code/.test(m), "page: page-open, file and code timing listed");
  ok(/storage\.local: \d+ KB in 2 keys .*features 0 KB; largest: bigBlob \d+ KB, features 0 KB/.test(m) && /storage\.session: /.test(m), "page: storage size and largest keys listed");
  ok(!m.includes("SECRETVALUE"), "page: stored values never listed, only names and sizes");
}

async function desktopTests() {
  const dom = new JSDOM('<!doctype html><html><body><div id="root"></div></body></html>', { runScripts: "outside-only", url: "chrome-extension://abc/sidepanel.html?tabId=5" });
  const w = dom.window;
  Object.defineProperty(w.navigator, "userAgent", { value: DESKTOP });
  w.chrome = fakeChrome({}, {});
  const get = w.chrome.storage.session.get, flow = w.chrome.identity.launchWebAuthFlow;
  w.eval(src);
  await sleep(50);
  ok(w.__vivaldiAndroid === false && w.chrome.storage.session.get === get && w.chrome.identity.launchWebAuthFlow === flow, "desktop: nothing wrapped");
  ok(w.document.body.children.length === 1, "desktop: no badge");
}

(async () => { await workerTests(); await pageTests(); await desktopTests(); })();
