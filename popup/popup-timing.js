// Claude in Chrome: Vivaldi popup build, open-time badge (popup-p6)
//
// Shows how long the popup took to open, split into the extension's part
// (until the claude.ai frame is created) and claude.ai's part (until that
// frame has loaded). Shown for 5 seconds at the bottom-left; tap to hide.

(() => {
  if (!new URLSearchParams(location.search).has("popup")) return;
  const fmt = (ms) => (ms / 1000).toFixed(1) + "s";
  let created = 0;

  function show(panelMs, claudeMs) {
    const host = document.createElement("div");
    host.style.cssText = "all:initial;position:fixed;left:6px;bottom:6px;z-index:2147483647";
    const root = host.attachShadow({ mode: "closed" });
    root.innerHTML = `<div style="font:12px system-ui,sans-serif;color:#e8e5df;background:rgba(40,39,37,.9);
      padding:4px 8px;border-radius:6px;cursor:pointer">⏱ panel ${fmt(panelMs)} · claude.ai ${fmt(claudeMs)}</div>`;
    host.addEventListener("click", () => host.remove());
    document.body.appendChild(host);
    setTimeout(() => host.remove(), 5000);
  }

  function watch(frame) {
    created = performance.now();
    frame.addEventListener("load", () => show(created, performance.now() - created), { once: true });
  }

  const find = () => document.querySelector('iframe[src^="https://claude.ai"]');
  const obs = new MutationObserver(() => {
    const f = find();
    if (f) { obs.disconnect(); watch(f); }
  });
  obs.observe(document.documentElement, { childList: true, subtree: true });
  setTimeout(() => obs.disconnect(), 60000);
})();
