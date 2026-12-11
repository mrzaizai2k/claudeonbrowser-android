const fs = require("fs"); const { JSDOM } = require("jsdom");
const src = fs.readFileSync(process.argv[2], "utf8");
const ok = (c, s) => console.log((c ? "PASS " : "FAIL ") + s);
function page(search, stored) {
  const dom = new JSDOM("<!doctype html><html><head></head><body><div id=root></div></body></html>", { runScripts: "outside-only", url: "https://ext.test/sidepanel.html" + search });
  const w = dom.window; if (stored) w.localStorage.setItem("vivaldiPopupSize", stored);
  w.Element.prototype.setPointerCapture = function () {};
  let shadow; const a = w.Element.prototype.attachShadow; w.Element.prototype.attachShadow = function (o) { return shadow = a.call(this, o); };
  w.eval(src); return { w, shadow: () => shadow, css: () => [...w.document.querySelectorAll("style")].map((s) => s.textContent).join("") };
}
let p = page("?tabId=5", null);
ok(p.css() === "" && !p.shadow(), "side panel mode (no ?popup): nothing changed");
p = page("?tabId=5&popup=1", null);
ok(p.css().includes("width:420px") && p.css().includes("height:540px"), "popup default 420x540");
const sh = p.shadow(), ev = (el, t, x, y) => el.dispatchEvent(new p.w.MouseEvent(t, { bubbles: true, screenX: x, screenY: y }));
const g = sh.querySelector(".grip"); ev(g, "pointerdown", 100, 100); ev(g, "pointermove", 250, 160); ev(g, "pointerup", 250, 160);
ok(p.css().includes("width:570px") && p.css().includes("height:600px"), "grip drag resizes, height capped at 600");
sh.querySelector(".sm").click();
ok(p.css().includes("width:485px") && p.css().includes("height:510px"), "− shrinks 15%");
for (let i = 0; i < 9; i++) sh.querySelector(".sm").click();
ok(p.css().includes("width:320px") && p.css().includes("height:360px"), "stops at minimum 320x360");
const saved = p.w.localStorage.getItem("vivaldiPopupSize");
ok(saved === '{"w":320,"h":360}', "size saved: " + saved);
p = page("?tabId=5&popup=1", '{"w":500,"h":450}');
ok(p.css().includes("width:500px") && p.css().includes("height:450px"), "reopen uses saved size immediately");
