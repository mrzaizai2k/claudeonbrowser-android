// Runs vivaldi-fast-store.js with a slow fake storage.local and checks that
// "features" is served from the in-memory copy with the same results.
// Usage: node sim-fast-store.js BUILD_DIR
const fs = require("fs");
const src = fs.readFileSync(process.argv[2] + "/vivaldi-fast-store.js", "utf8");
const ok = (c, s) => console.log((c ? "PASS " : "FAIL ") + s);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const ANDROID = "Mozilla/5.0 (Linux; Android 10; K) AppleWebKit/537.36 Chrome/156 Safari/537.36";
const SLOW = 300;
const clone = (x) => JSON.parse(JSON.stringify(x));

function setup(ua, sw) {
  const localStore = { features: { flagA: { on: true } }, accountUuid: "acc-1" };
  const sessionStore = {};
  const listeners = [];
  const reads = [];
  const pick = (store, keys) => {
    if (keys == null) return clone(store);
    if (typeof keys === "string") keys = [keys];
    if (Array.isArray(keys)) return Object.fromEntries(keys.filter((k) => k in store).map((k) => [k, clone(store[k])]));
    return Object.fromEntries(Object.entries(keys).map(([k, d]) => [k, k in store ? clone(store[k]) : d]));
  };
  const area = (store, name, delay) => ({
    get: (keys, cb) => {
      if (name === "local") reads.push(keys);
      const p = sleep(delay).then(() => pick(store, keys));
      if (typeof cb === "function") { p.then(cb); return; }
      return p;
    },
    set: async (o) => {
      const changes = {};
      for (const [k, v] of Object.entries(o)) { changes[k] = { oldValue: store[k], newValue: v }; store[k] = clone(v); }
      listeners.forEach((f) => f(changes, name));
    },
    remove: async (k) => {
      const changes = { [k]: { oldValue: store[k] } }; delete store[k];
      listeners.forEach((f) => f(changes, name));
    },
  });
  global.chrome = { storage: { local: area(localStore, "local", SLOW), session: area(sessionStore, "session", 1), onChanged: { addListener: (f) => listeners.push(f) } } };
  global.navigator = { userAgent: ua };
  if (sw) global.ServiceWorkerGlobalScope = { [Symbol.hasInstance]: () => true }; else delete global.ServiceWorkerGlobalScope;
  delete globalThis.__vivaldiFastStore;
  new Function(src)();
  return { localStore, sessionStore, reads };
}

async function timed(f) { const t = Date.now(); const r = await f(); return [r, Date.now() - t]; }

(async () => {
  let s = setup(ANDROID, true);
  let [r] = await timed(() => chrome.storage.local.get("features"));
  ok(JSON.stringify(r) === '{"features":{"flagA":{"on":true}}}', "first read: same result as storage.local");
  await sleep(10);
  ok(s.sessionStore.vivaldiFeaturesCopy?.v?.flagA?.on === true, "first read fills the in-memory copy");

  let t;
  [r, t] = await timed(() => chrome.storage.local.get("features"));
  ok(r.features.flagA.on === true && t < SLOW / 2 && s.reads.length === 1, `second read (string): from the copy in ${t} ms, storage.local not touched`);
  [r, t] = await timed(() => chrome.storage.local.get(["features", "accountUuid"]));
  ok(JSON.stringify(r) === '{"accountUuid":"acc-1","features":{"flagA":{"on":true}}}' && JSON.stringify(s.reads[1]) === '["accountUuid"]', "array with other keys: features from the copy, only accountUuid read from storage.local");
  [r] = await timed(() => chrome.storage.local.get({ features: null, missing: 7 }));
  ok(r.features.flagA.on === true && r.missing === 7, "defaults object: same result shape (features + default for a missing key)");
  r = await new Promise((res) => chrome.storage.local.get("features", res));
  ok(r?.features?.flagA?.on === true, "callback form works");
  r = await chrome.storage.local.get("accountUuid");
  ok(r.accountUuid === "acc-1" && JSON.stringify(s.reads.at(-1)) === '"accountUuid"', "reads without features pass straight through");
  r = await chrome.storage.local.get(null);
  ok(r.features && r.accountUuid && s.reads.at(-1) === null, "read of everything passes straight through");

  r.features.flagA.on = false; // caller changes its result: copy must not change
  r = await chrome.storage.local.get("features");
  ok(r.features.flagA.on === true, "callers' changes to a result don't leak into the copy");

  await chrome.storage.local.set({ features: { flagA: { on: false }, flagB: { on: true } } });
  await sleep(10);
  r = await chrome.storage.local.get("features");
  ok(r.features.flagA.on === false && r.features.flagB.on === true, "features changed in storage.local: the worker updates the copy");
  await chrome.storage.local.remove("features");
  await sleep(10);
  r = await chrome.storage.local.get("features");
  ok(!("vivaldiFeaturesCopy" in s.sessionStore) && !("features" in r), "features removed: copy removed, read gives nothing");

  s = setup(ANDROID, false);
  s.localStore.features = { x: 1 };
  r = await chrome.storage.local.get({ features: "DEFAULT" });
  await sleep(10);
  ok(r.features.x === 1 && !("vivaldiFeaturesCopy" in s.sessionStore), "page: defaults-object reads return the value but don't fill the copy");

  s = setup("Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/156 Safari/537.36", true);
  await chrome.storage.local.get("features");
  await chrome.storage.local.get("features");
  ok(globalThis.__vivaldiFastStore === undefined && s.reads.length === 2 && !s.sessionStore.vivaldiFeaturesCopy, "desktop: nothing changed, every read goes to storage.local");
})();
