// Claude in Chrome: Vivaldi Android timing trace
//
// Finds out which step makes Claude take ~35 s to load on the tablet.
// Loaded first in the service worker and in sidepanel.html. On Android only:
//   - wraps a few async browser calls (fetch, launchWebAuthFlow, sendMessage,
//     storage and tab reads) and records every call that takes 500 ms or more,
//     or that is still pending after 500 ms;
//   - the worker keeps its list in storage.session (vivaldiTraceSw);
//   - the Claude tab shows a badge: time until Claude is ready and the slowest
//     call. Tap it for the full list and a Copy button.
//   - the list ends with measurements: storage speed (at start and
//     after ready), storage size and largest keys (names and sizes only), how
//     the page opened (navigation and file timing) and time spent running code.
// Also sets the flags the other tab-build patches read:
//   globalThis.__vivaldiAndroid, globalThis.__vivaldiTabBuild.

(() => {
  const ANDROID = /Android/i.test(navigator.userAgent);
  globalThis.__vivaldiAndroid = ANDROID;
  globalThis.__vivaldiTabBuild = true;
  if (!ANDROID || globalThis.__vivaldiTrace) return;

  const IS_SW = typeof ServiceWorkerGlobalScope !== "undefined" && globalThis instanceof ServiceWorkerGlobalScope;
  const WHERE = IS_SW ? "sw" : "page";
  const SW_KEY = "vivaldiTraceSw";
  const SLOW_MS = 500;
  const MAX = 40;
  const now = () => Date.now();
  const area = chrome.storage?.session;
  const origGet = area?.get?.bind(area);
  const origSet = area?.set?.bind(area);
  const origLocalGet = chrome.storage?.local?.get?.bind(chrome.storage.local);
  const entries = [];

  // ---- recording -----------------------------------------------------------
  let saving = Promise.resolve();
  function save() {
    if (!IS_SW || !origSet) return;
    const copy = entries.slice(-MAX);
    saving = saving.then(() => origSet({ [SW_KEY]: copy })).catch(() => {});
  }
  function add(e) {
    entries.push(e);
    if (entries.length > MAX) entries.splice(0, entries.length - MAX);
    save();
    return e;
  }
  const short = (x) => String(x?.message ?? x).slice(0, 80);

  function track(name) {
    const at = now();
    let entry;
    const timer = setTimeout(() => { entry = add({ where: WHERE, name, at, ms: null, outcome: "pending" }); }, SLOW_MS);
    return (outcome) => {
      clearTimeout(timer);
      const ms = now() - at;
      if (entry) { entry.ms = ms; entry.outcome = outcome; save(); }
      else if (ms >= SLOW_MS) add({ where: WHERE, name, at, ms, outcome });
    };
  }

  function set(obj, key, fn) {
    try { obj[key] = fn; } catch (e) {}
    if (obj[key] !== fn) {
      try { Object.defineProperty(obj, key, { value: fn, configurable: true, writable: true }); } catch (e) {}
    }
  }

  // Promise-form calls only; a call with a callback passes straight through.
  function wrap(obj, key, label) {
    const orig = obj?.[key];
    if (typeof orig !== "function" || orig.__vivaldiTraced) return;
    const fn = function (...args) {
      if (typeof args[args.length - 1] === "function") return orig.apply(this, args);
      let name;
      try { name = typeof label === "function" ? label(args) : label; } catch (e) { name = String(key); }
      const done = track(name);
      let r;
      try { r = orig.apply(this, args); } catch (e) { done("threw: " + short(e)); throw e; }
      if (r && typeof r.then === "function") r.then(() => done("ok"), (e) => done("error: " + short(e)));
      else done("ok");
      return r;
    };
    fn.__vivaldiTraced = true;
    set(obj, key, fn);
  }

  const keys = (k) => (typeof k === "string" ? k : Array.isArray(k) ? k.slice(0, 3).join(",") : k && typeof k === "object" ? Object.keys(k).slice(0, 3).join(",") : "all");
  const where = (u) => {
    try { const x = new URL(String(u?.url ?? u), location.href); return x.host + x.pathname; } catch (e) { return "?"; }
  };

  wrap(globalThis, "fetch", ([u]) => "fetch " + where(u));
  wrap(chrome.identity, "launchWebAuthFlow", "identity.launchWebAuthFlow");
  wrap(chrome.runtime, "sendMessage", ([m]) => "runtime.sendMessage " + (m?.type ?? typeof m));
  wrap(chrome.runtime, "getContexts", "runtime.getContexts");
  for (const a of ["session", "local", "managed"]) wrap(chrome.storage?.[a], "get", ([k]) => `storage.${a}.get ${keys(k)}`);
  for (const k of ["get", "query", "getCurrent"]) wrap(chrome.tabs, k, "tabs." + k);

  globalThis.__vivaldiTrace = { entries, add, track };

  if (IS_SW) {
    add({ where: "sw", name: "worker started", at: now(), ms: 0, outcome: "mark" });
    // Which login state the worker woke up with (yes/no only, never the token).
    Promise.all([
      origGet?.("accessToken").catch(() => ({})),
      origLocalGet?.("diskRefreshToken").catch(() => ({})),
    ]).then(([s, l]) => add({ where: "sw", name: `login at start: session token ${s?.accessToken ? "yes" : "no"}, disk token ${l?.diskRefreshToken ? "yes" : "no"}`, at: now(), ms: 0, outcome: "mark" }), () => {});
    // Storage speed at worker start: a key that doesn't exist.
    const p0 = now();
    origLocalGet?.("__vivaldiProbeMissing").then(() => add({ where: "sw", name: "storage.local probe (missing key)", at: p0, ms: now() - p0, outcome: "ok" }), () => {});
    return;
  }

  // ---- page: badge ---------------------------------------------------------
  const start = Math.round(performance.timeOrigin || now());
  const mark = (name) => entries.push({ where: "page", name, at: now(), ms: 0, outcome: "mark" });
  const LOADER = 'div[class="flex h-screen items-center justify-center"]'; // the app's full-screen spinner
  const fmt = (ms) => (ms / 1000).toFixed(1) + "s";
  let readyAt = 0;
  let host, root, expanded = false;

  async function all() {
    let sw = [];
    try { sw = (await origGet(SW_KEY))?.[SW_KEY] ?? []; } catch (e) {}
    const end = readyAt || now();
    const inWindow = (e) => e.at <= end && e.at + (e.ms ?? end - e.at) >= start - 2000;
    return [...sw.filter(inWindow), ...entries].sort((a, b) => a.at - b.at);
  }
  const dur = (e) => e.ms ?? (readyAt || now()) - e.at;
  function line(e) {
    const rel = (e.at - start) / 1000;
    const len = e.outcome === "mark" ? "" : ` ${fmt(dur(e))}${e.ms === null ? "+" : ""}`;
    const out = e.outcome === "ok" || e.outcome === "mark" ? "" : ` [${e.outcome}]`;
    return `${rel >= 0 ? "+" : ""}${rel.toFixed(1)}s ${e.where} ${e.name}${len}${out}`;
  }
  async function text() {
    const list = await all();
    const head = `Claude tab ${readyAt ? "ready after " + fmt(readyAt - start) : "still loading after " + fmt(now() - start)}`;
    return [head, `${navigator.userAgent}`, ...list.map(line), ...(info.length ? ["Measurements:", ...info] : [])].join("\n");
  }

  async function render() {
    if (!document.body) return;
    if (!host) {
      host = document.createElement("div");
      host.style.cssText = "all:initial;position:fixed;left:6px;bottom:6px;z-index:2147483647;max-width:calc(100vw - 12px)";
      root = host.attachShadow({ mode: "closed" });
      root.addEventListener("click", onClick);
      document.body.appendChild(host);
    }
    const list = await all();
    const calls = list.filter((e) => e.outcome !== "mark");
    const slow = calls.reduce((m, e) => (!m || dur(e) > dur(m) ? e : m), null);
    const total = readyAt ? fmt(readyAt - start) : "loading " + fmt(now() - start);
    const summary = `⏱ ${total}${slow ? ` · ${slow.where} ${slow.name} ${fmt(dur(slow))}` : ""}`;
    const esc = (s) => s.replace(/[&<>]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;" })[c]);
    root.innerHTML = `<div style="font:12px system-ui,sans-serif;color:#e8e5df;background:rgba(40,39,37,.92);padding:4px 8px;border-radius:6px;cursor:pointer">
      <div data-act="toggle" style="white-space:nowrap;overflow:hidden;text-overflow:ellipsis">${esc(summary)}</div>
      ${expanded ? `<pre style="font:11px ui-monospace,monospace;white-space:pre-wrap;max-height:50vh;overflow:auto;margin:6px 0">${esc((await text()))}</pre>
      <button data-act="copy" style="font:12px system-ui">Copy</button> <button data-act="close" style="font:12px system-ui">Close</button>` : ""}
    </div>`;
  }

  async function onClick(ev) {
    const act = ev.composedPath().map((n) => n.dataset?.act).find(Boolean);
    if (!act) return;
    if (act === "close") { stop(); host?.remove(); host = null; return; }
    if (act === "copy") {
      const t = await text();
      try { await navigator.clipboard.writeText(t); } catch (e) {
        const ta = document.createElement("textarea"); ta.value = t; root.appendChild(ta); ta.select();
        try { document.execCommand("copy"); } catch (e2) {}
        ta.remove();
      }
      return;
    }
    expanded = !expanded;
    render();
  }

  // ---- page: measurements -----------------------------------------
  const info = [];
  const ms = (x) => (x >= 1000 ? fmt(x) : Math.round(x) + " ms");
  const kb = (b) => (typeof b === "number" && b >= 0 ? (b >= 1048576 ? (b / 1048576).toFixed(1) + " MB" : Math.round(b / 1024) + " KB") : "?");
  async function timed(f) {
    const t = performance.now();
    try { return [await f(), performance.now() - t]; } catch (e) { return [undefined, performance.now() - t, short(e)]; }
  }
  async function probe(when) {
    const [, a, ea] = await timed(() => origLocalGet("__vivaldiProbeMissing"));
    const [, b, eb] = await timed(() => origGet("__vivaldiProbeMissing"));
    const [c, cm] = await timed(() => origGet("vivaldiFeaturesCopy"));
    info.push(`storage speed ${when}: local missing key ${ea ? "error " + ea : ms(a)}, session missing key ${eb ? "error " + eb : ms(b)}, session features copy ${c?.vivaldiFeaturesCopy ? "present" : "absent"} ${ms(cm)}`);
    render();
  }
  let longN = 0, longMs = 0, longOk = false;
  try {
    new PerformanceObserver((l) => { for (const e of l.getEntries()) if (!readyAt) { longN++; longMs += e.duration; } })
      .observe({ type: "longtask", buffered: true });
    longOk = true;
  } catch (e) {}
  function opened() {
    const n = performance.getEntriesByType?.("navigation")?.[0];
    if (n) info.push(`page open: request +${fmt(n.fetchStart)}, file loaded +${fmt(n.responseEnd)}, DOM ready +${fmt(n.domInteractive)}, DOMContentLoaded +${fmt(n.domContentLoadedEventEnd)}`);
    else info.push("page open: no navigation timing");
    const files = (performance.getEntriesByType?.("resource") ?? [])
      .filter((r) => /\/assets\/(sidepanel|boot|src)-[^/]*\.(js|css)$/.test(r.name))
      .map((r) => `${r.name.split("/").pop()} ${ms(r.duration)} (from +${fmt(r.startTime)} to +${fmt(r.responseEnd)})`);
    info.push("files: " + (files.length ? files.join(", ") : "no resource timing"));
    info.push(longOk ? `running code before ready: ${longN} long tasks, ${fmt(longMs)} in total` : "running code: long tasks not supported");
  }
  async function sizes() {
    const L = chrome.storage.local;
    const [total, tt, et] = await timed(() => L.getBytesInUse(null));
    let keys = [];
    try { keys = typeof L.getKeys === "function" ? await L.getKeys() : []; } catch (e) {}
    const each = await Promise.all(keys.slice(0, 300).map(async (k) => [k, await L.getBytesInUse(k).catch(() => -1)]));
    each.sort((a, b) => b[1] - a[1]);
    const feat = each.find(([k]) => k === "features")?.[1] ?? (await L.getBytesInUse("features").catch(() => -1));
    const top = each.slice(0, 5).map(([k, b]) => `${String(k).slice(0, 40)} ${kb(b)}`).join(", ");
    info.push(`storage.local: ${et ? "error " + et : kb(total)} in ${keys.length || "?"} keys (size check took ${ms(tt)}); features ${kb(feat)}; largest: ${top || "?"}`);
    const [st] = await timed(() => chrome.storage.session.getBytesInUse(null));
    info.push(`storage.session: ${kb(st)}`);
  }
  let measured = false;
  async function measure() {
    if (measured) return;
    measured = true;
    opened();
    await new Promise((r) => setTimeout(r, 1500));
    await probe("1.5 s after ready");
    await sizes().catch((e) => info.push("storage size: error " + short(e)));
    render();
  }

  let seenRoot = false;
  function check() {
    const app = document.getElementById("root");
    if (!seenRoot && app?.firstElementChild) { seenRoot = true; mark("app drew first screen"); }
    if (!readyAt && app?.firstElementChild && !app.querySelector(LOADER)) {
      readyAt = now();
      mark("ready (loading screen gone)");
      stop();
      render();
      measure();
    }
  }
  const obs = new MutationObserver(check);
  const tick = setInterval(() => { check(); if (!readyAt) render(); }, 500);
  const cap = setTimeout(() => { if (!readyAt) { mark("still loading after 120 s"); } stop(); render(); measure(); }, 120000);
  function stop() { obs.disconnect(); clearInterval(tick); clearTimeout(cap); }
  mark("page scripts started");
  probe("at start");
  const begin = () => { obs.observe(document.documentElement, { childList: true, subtree: true }); check(); render(); };
  if (document.body) begin(); else document.addEventListener("DOMContentLoaded", begin, { once: true });
  globalThis.__vivaldiTrace.text = text;
})();
