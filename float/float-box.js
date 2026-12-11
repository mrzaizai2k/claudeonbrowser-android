// Claude in Chrome: Vivaldi floating box (unofficial patch, build float-p3)
//
// Injected into the page by the service worker when you tap the Claude icon.
// Shows the Claude panel (sidepanel.html) in a floating, draggable, resizable box.
// Tapping the icon again hides it; the box keeps running while hidden, so
// reopening on the same page is instant. Size and position are remembered.
// The service worker hides it briefly while Claude takes screenshots or
// clicks/types on the page, so it never shows up in Claude's screenshots or
// blocks its clicks.

(() => {
  const STATE_KEY = "__claudeFloatBox";
  const existing = globalThis[STATE_KEY];
  if (existing) {
    existing.toggle();
    return;
  }
  if (window.top !== window) return;

  const tabId = globalThis.__claudeFloatTabId;
  if (!Number.isInteger(tabId)) return;

  const RECT_KEY = "floatBoxRect";
  const MIN_W = 300, MIN_H = 320, HEADER = 34, EDGE = 4;
  const vw = () => document.documentElement.clientWidth || window.innerWidth;
  const vh = () => window.innerHeight;

  const host = document.createElement("div");
  host.setAttribute("aria-hidden", "true");
  host.style.cssText = "all:initial;position:fixed;z-index:2147483647;left:0;top:0;width:0;height:0;";
  const root = host.attachShadow({ mode: "closed" });
  root.innerHTML = `
    <style>
      .box{position:fixed;display:flex;flex-direction:column;background:#1f1e1d;border:1px solid #3a3937;
        border-radius:12px;box-shadow:0 8px 32px rgba(0,0,0,.45);overflow:hidden;box-sizing:border-box;
        font:13px system-ui,sans-serif;color:#d6d3ce}
      .bar{height:${HEADER}px;flex:0 0 ${HEADER}px;display:flex;align-items:center;gap:6px;padding:0 6px 0 12px;
        background:#2a2927;cursor:move;touch-action:none;user-select:none;-webkit-user-select:none}
      .title{flex:1;font-weight:600;letter-spacing:.2px}
      .btn{width:30px;height:26px;border:0;border-radius:6px;background:transparent;color:#d6d3ce;
        font:16px system-ui;cursor:pointer;display:flex;align-items:center;justify-content:center}
      .btn:active{background:#3a3937}
      iframe{flex:1;width:100%;border:0;background:#1f1e1d}
      .grip{position:absolute;right:0;bottom:0;width:30px;height:30px;cursor:nwse-resize;touch-action:none;
        background:linear-gradient(135deg,transparent 55%,#8a8780 55%,#8a8780 62%,transparent 62%,transparent 72%,#8a8780 72%,#8a8780 79%,transparent 79%)}
      .cover{position:absolute;inset:${HEADER}px 0 0 0;display:none}
      .dragging .cover{display:block}
    </style>
    <div class="box">
      <div class="bar"><span class="title">Claude</span>
        <button class="btn sm" title="Smaller">−</button>
        <button class="btn lg" title="Bigger">+</button>
        <button class="btn close" title="Hide">✕</button></div>
      <iframe allow="clipboard-read; clipboard-write; microphone"></iframe>
      <div class="cover"></div>
      <div class="grip"></div>
    </div>`;
  const box = root.querySelector(".box");
  const bar = root.querySelector(".bar");
  const grip = root.querySelector(".grip");
  const frame = root.querySelector("iframe");

  let rect = null;
  const clamp = (r) => {
    const w = Math.min(Math.max(r.w, MIN_W), vw() - 2 * EDGE);
    const h = Math.min(Math.max(r.h, MIN_H), vh() - 2 * EDGE);
    const x = Math.min(Math.max(r.x, EDGE), vw() - w - EDGE);
    const y = Math.min(Math.max(r.y, EDGE), vh() - h - EDGE);
    return { x, y, w, h };
  };
  const apply = () => {
    rect = clamp(rect);
    Object.assign(box.style, { left: rect.x + "px", top: rect.y + "px", width: rect.w + "px", height: rect.h + "px" });
  };
  const save = () => chrome.storage.local.set({ [RECT_KEY]: rect }).catch(() => {});

  // Drag (header) and resize (corner grip) with pointer events: works with touch.
  function track(el, onMove) {
    el.addEventListener("pointerdown", (e) => {
      if (e.target.closest(".btn")) return;
      e.preventDefault();
      el.setPointerCapture(e.pointerId);
      const start = { px: e.clientX, py: e.clientY, ...rect };
      box.classList.add("dragging");
      const move = (ev) => { onMove(start, ev.clientX - start.px, ev.clientY - start.py); apply(); };
      const up = () => {
        el.removeEventListener("pointermove", move);
        el.removeEventListener("pointerup", up);
        el.removeEventListener("pointercancel", up);
        box.classList.remove("dragging");
        save();
      };
      el.addEventListener("pointermove", move);
      el.addEventListener("pointerup", up);
      el.addEventListener("pointercancel", up);
    });
  }
  track(bar, (s, dx, dy) => { rect = { ...rect, x: s.x + dx, y: s.y + dy }; });
  track(grip, (s, dx, dy) => { rect = { ...rect, w: s.w + dx, h: s.h + dy }; });

  const scale = (f) => {
    const cx = rect.x + rect.w, cy = rect.y + rect.h; // keep bottom-right corner in place
    const w = Math.round(rect.w * f), h = Math.round(rect.h * f);
    rect = { x: cx - w, y: cy - h, w, h };
    apply();
    save();
  };
  root.querySelector(".sm").addEventListener("click", () => scale(0.85));
  root.querySelector(".lg").addEventListener("click", () => scale(1 / 0.85));
  root.querySelector(".close").addEventListener("click", () => setOpen(false));
  window.addEventListener("resize", () => { if (rect) apply(); });

  let open = true;
  function setOpen(v) {
    open = v;
    host.style.display = v ? "" : "none";
  }

  // Hidden briefly while Claude screenshots, clicks or types on this page.
  chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
    if (sender.id !== chrome.runtime.id || !msg?.floatBox) return;
    if (msg.floatBox === "hide-for-agent") {
      host.style.visibility = "hidden";
      requestAnimationFrame(() => requestAnimationFrame(() => sendResponse({ ok: true })));
      setTimeout(() => sendResponse({ ok: true }), 120); // rAF is paused in background tabs
      return true;
    }
    if (msg.floatBox === "restore") host.style.visibility = "";
  });

  globalThis[STATE_KEY] = { toggle: () => setOpen(!open) };

  chrome.storage.local.get(RECT_KEY).then(({ [RECT_KEY]: saved }) => {
    const w = 400, h = 560;
    rect = saved && saved.w ? saved : { x: vw() - w - 16, y: vh() - h - 16, w, h };
    apply();
    frame.src = chrome.runtime.getURL(`sidepanel.html?tabId=${tabId}&float=1`);
    (document.body || document.documentElement).appendChild(host);
  });
})();
