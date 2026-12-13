// Simulates vivaldi-android-open.js in a service worker with fake chrome APIs.
// Usage: node sim-android-open.js BUILD_DIR
const fs = require("fs");
const src = fs.readFileSync(process.argv[2] + "/vivaldi-android-open.js", "utf8");
const ok = (c, s) => console.log((c ? "PASS " : "FAIL ") + s);
const ID = "fcoeoabgfenejglbffodgkkbkcdhcgfn";
const URLBASE = `chrome-extension://${ID}/sidepanel.html`;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function worker(ua) {
  const calls = [];
  const session = {};
  const tabs = [10, 11, 12, 13, 14].map((id, i) => ({ id, index: i, windowId: 1, url: `https://site${id}.test/`, lastAccessed: 0 }));
  let nextId = 100, clock = 1000;
  const chrome = {
    runtime: { getURL: (p) => `chrome-extension://${ID}/${p}` },
    storage: {
      session: {
        set: async (o) => { Object.assign(session, o); if ("vivaldiPanelTabId" in o) calls.push("storage " + JSON.stringify(o)); },
        get: async (k) => ({ [k]: session[k] }),
      },
    },
    tabs: {
      query: async () => tabs.map((t) => ({ ...t })),
      create: async (o) => {
        calls.push(`create ${o.url} index=${o.index}`);
        const t = { id: nextId++, index: o.index, windowId: o.windowId, url: o.url, lastAccessed: ++clock };
        tabs.push(t); return { ...t };
      },
      update: async (id, o) => {
        const t = tabs.find((x) => x.id === id);
        if ("autoDiscardable" in o) { calls.push(`keep ${id}`); return {}; }
        if (o.url) { calls.push(`load ${id} ${o.url}`); t.url = o.url; }
        if (o.active) { calls.push(`activate ${id}`); t.lastAccessed = ++clock; }
        return {};
      },
    },
    windows: { update: async () => ({}) },
    sidePanel: {
      open: () => { calls.push("REAL sidePanel.open"); return new Promise(() => {}); }, // hangs like Vivaldi Android
      setOptions: () => { calls.push("REAL setOptions"); return new Promise(() => {}); },
      setPanelBehavior: async (o) => { calls.push("setPanelBehavior " + JSON.stringify(o)); },
    },
  };
  global.chrome = chrome; global.navigator = { userAgent: ua };
  delete globalThis.__vivaldiOpenPanelTab; delete globalThis.__vivaldiAndroid;
  new Function(src)();
  return { chrome, calls, tabs };
}

// Pw-style sequence from the service worker: setOptions, open (not awaited), then awaits slow tab-group work.
async function pw(chrome, tabId) {
  chrome.sidePanel.setOptions({ tabId, path: `sidepanel.html?tabId=${tabId}`, enabled: true });
  const r = chrome.sidePanel.open({ tabId });
  r.then(() => {}, () => {});
  await sleep(20); // stands in for the hanging jw()
}
const creates = (w) => w.calls.filter((c) => c.startsWith("create"));
const loads = (w) => w.calls.filter((c) => c.startsWith("load"));

(async () => {
  const ANDROID = "Mozilla/5.0 (Linux; Android 14; SM-X706B) AppleWebKit/537.36 Chrome/150 Mobile Safari/537.36 Vivaldi/8.3";
  let w = worker(ANDROID);
  const t0 = Date.now();
  await pw(w.chrome, 10);
  ok(w.calls.includes(`create ${URLBASE}?tabId=10 index=1`), "Android tap: Claude tab created next to the page, bound to it");
  ok(Date.now() - t0 < 200, `Android tap: opened in ${Date.now() - t0} ms, not waiting for the side panel`);
  ok(!w.calls.some((c) => c.startsWith("REAL")), "Android: real sidePanel.open / setOptions never called");
  ok(w.calls.includes('setPanelBehavior {"openPanelOnActionClick":false}'), "Android: browser auto-open on icon click turned off");
  ok(w.calls.includes('storage {"vivaldiPanelTabId":10}'), "Android: tapped tab recorded (for bookmarks)");
  ok(w.calls.includes("keep 100"), "Android: Claude tab asked not to be discarded");
  ok(globalThis.__vivaldiAndroid === true, "Android: __vivaldiAndroid flag set in the worker");

  w.chrome.sidePanel.open({ tabId: 10 }); // the same tap reported again
  await sleep(10);
  ok(creates(w).length === 1, "double report of one tap: still one tab");

  await sleep(1600); // past the double-tap guard
  w.calls.length = 0;
  await pw(w.chrome, 10);
  ok(w.calls.includes("activate 100") && !creates(w).length && !loads(w).length, "same page again: its Claude tab is shown, no new tab, no reload");

  w.calls.length = 0;
  await pw(w.chrome, 11);
  await pw(w.chrome, 12);
  ok(creates(w).length === 2 && !loads(w).length, "2nd and 3rd page: each gets its own Claude tab (3 in total)");

  await sleep(1600); // past the double-tap guard
  w.calls.length = 0;
  await pw(w.chrome, 11); // makes 100 (page 10) the least recently used
  ok(w.calls.includes("activate 101") && !loads(w).length, "back to page 11: its Claude tab is shown without reload");

  w.calls.length = 0;
  await pw(w.chrome, 13);
  ok(!creates(w).length && w.calls.includes(`load 100 ${URLBASE}?tabId=13`), "4th page: no 4th tab, least recently used Claude tab (page 10) is reused");

  w.calls.length = 0;
  w.tabs.splice(w.tabs.findIndex((t) => t.id === 12), 1); // page 12 closed
  await pw(w.chrome, 14);
  ok(w.calls.includes(`load 102 ${URLBASE}?tabId=14`), "page closed: its Claude tab is reused first");

  w = worker("Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/150 Safari/537.36");
  await pw(w.chrome, 10);
  ok(w.calls.includes("REAL sidePanel.open") && !creates(w).length, "desktop: real side panel used, nothing replaced");
  ok(globalThis.__vivaldiAndroid === undefined, "desktop: __vivaldiAndroid flag not set");
})();
