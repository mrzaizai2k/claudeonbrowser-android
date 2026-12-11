// Claude in Chrome: Vivaldi popup build, resizable popup (popup-p5)
//
// Runs in sidepanel.html when it is shown in the toolbar popup (?popup=1).
// A popup sizes itself to its page, so the page's size is the popup's size.
//  - Drag the corner grip (bottom-right) to resize.
//  - Use the − / + buttons (top-left) to shrink or grow in steps.
// The size is remembered (localStorage, read synchronously so there is no jump).

(() => {
  if (!new URLSearchParams(location.search).has("popup")) return;
  const KEY = "vivaldiPopupSize";
  const MIN_W = 320, MIN_H = 360, MAX_W = 800, MAX_H = 600; // Chromium's popup limit is 800x600
  const DEFAULT = { w: 420, h: 540 };

  const clamp = (s) => ({
    w: Math.round(Math.min(Math.max(s.w, MIN_W), MAX_W)),
    h: Math.round(Math.min(Math.max(s.h, MIN_H), MAX_H)),
  });
  let size;
  try { size = clamp(JSON.parse(localStorage.getItem(KEY)) || DEFAULT); } catch (e) { size = DEFAULT; }

  const style = document.createElement("style");
  document.documentElement.appendChild(style);
  const apply = () => {
    style.textContent =
      `html,body{width:${size.w}px!important;height:${size.h}px!important;min-height:0!important;overflow:hidden}` +
      `#root{height:100%}.min-h-screen{min-height:${size.h}px!important}`;
  };
  const save = () => { try { localStorage.setItem(KEY, JSON.stringify(size)); } catch (e) {} };
  apply();

  function addControls() {
    const host = document.createElement("div");
    host.style.cssText = "all:initial;position:fixed;inset:0;pointer-events:none;z-index:2147483647";
    const root = host.attachShadow({ mode: "closed" });
    root.innerHTML = `
      <style>
        .ctl{position:fixed;left:6px;top:6px;display:flex;gap:4px;pointer-events:auto}
        .btn{width:30px;height:28px;border:0;border-radius:7px;background:rgba(60,59,56,.85);color:#e8e5df;
          font:17px system-ui;display:flex;align-items:center;justify-content:center;cursor:pointer}
        .btn:active{background:#55534f}
        .grip{position:fixed;right:0;bottom:0;width:30px;height:30px;pointer-events:auto;cursor:nwse-resize;touch-action:none;
          background:linear-gradient(135deg,transparent 55%,#9a978f 55%,#9a978f 62%,transparent 62%,transparent 72%,#9a978f 72%,#9a978f 79%,transparent 79%)}
      </style>
      <div class="ctl"><button class="btn sm" title="Smaller">−</button><button class="btn lg" title="Bigger">+</button></div>
      <div class="grip" title="Drag to resize"></div>`;
    const step = (f) => { size = clamp({ w: size.w * f, h: size.h * f }); apply(); save(); };
    root.querySelector(".sm").addEventListener("click", () => step(0.85));
    root.querySelector(".lg").addEventListener("click", () => step(1 / 0.85));

    const grip = root.querySelector(".grip");
    grip.addEventListener("pointerdown", (e) => {
      e.preventDefault();
      try { grip.setPointerCapture(e.pointerId); } catch (err) {}
      const start = { x: e.screenX, y: e.screenY, ...size };
      const move = (ev) => { size = clamp({ w: start.w + ev.screenX - start.x, h: start.h + ev.screenY - start.y }); apply(); };
      const up = () => {
        grip.removeEventListener("pointermove", move);
        grip.removeEventListener("pointerup", up);
        grip.removeEventListener("pointercancel", up);
        save();
      };
      grip.addEventListener("pointermove", move);
      grip.addEventListener("pointerup", up);
      grip.addEventListener("pointercancel", up);
    });
    document.body.appendChild(host);
  }
  if (document.body) addControls();
  else document.addEventListener("DOMContentLoaded", addControls);
})();
