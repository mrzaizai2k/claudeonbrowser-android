// Runs float-box.js in a fake page and checks open, drag, resize, toggle and agent hiding.
const fs = require("fs");
const { JSDOM } = require("jsdom");
const src = fs.readFileSync(process.argv[2], "utf8");

const dom = new JSDOM("<!doctype html><html><body><p>page</p></body></html>", { pretendToBeVisual: true, runScripts: "outside-only", url: "https://vnexpress.net/" });
const w = dom.window;
Object.defineProperty(w.document.documentElement, "clientWidth", { value: 1280 });
Object.defineProperty(w, "innerHeight", { value: 800 });
w.Element.prototype.setPointerCapture = function () {};
let stored = {};
let msgListener;
w.chrome = {
  runtime: { id: "ext", getURL: (p) => "chrome-extension://ext/" + p, onMessage: { addListener: (f) => { msgListener = f; } } },
  storage: { local: { get: async (k) => ({ [k]: stored[k] }), set: async (o) => { Object.assign(stored, o); } } },
};
w.__claudeFloatTabId = 7;
const run = () => w.eval(src);
// Reach into the closed shadow root for testing.
let shadow;
const origAttach = w.Element.prototype.attachShadow;
w.Element.prototype.attachShadow = function (o) { shadow = origAttach.call(this, o); return shadow; };

const ok = (c, s) => console.log((c ? "PASS " : "FAIL ") + s);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const ptr = (el, type, x, y) => el.dispatchEvent(new w.MouseEvent(type, { bubbles: true, clientX: x, clientY: y }));

(async () => {
  // jsdom has no PointerEvent: map pointer* to MouseEvent with a pointerId.
  run();
  await sleep(20);
  const host = w.document.body.lastElementChild;
  const box = shadow.querySelector(".box"), bar = shadow.querySelector(".bar"), grip = shadow.querySelector(".grip");
  const frame = shadow.querySelector("iframe");
  ok(host.getAttribute("aria-hidden") === "true", "box host is hidden from the page's accessibility tree");
  ok(frame.getAttribute("src") === "chrome-extension://ext/sidepanel.html?tabId=7&float=1", "iframe loads the panel bound to tab 7");
  ok(box.style.width === "400px" && box.style.height === "560px" && box.style.left === "864px" && box.style.top === "224px",
    `default 400x560 at bottom-right (${box.style.left},${box.style.top})`);

  ptr(bar, "pointerdown", 900, 240); ptr(bar, "pointermove", 600, 140); ptr(bar, "pointerup", 600, 140);
  ok(box.style.left === "564px" && box.style.top === "124px", `drag moves the box (${box.style.left},${box.style.top})`);
  ptr(grip, "pointerdown", 0, 0); ptr(grip, "pointermove", -200, -400); ptr(grip, "pointerup", -200, -400);
  ok(box.style.width === "300px" && box.style.height === "320px", `resize stops at the minimum 300x320 (${box.style.width}x${box.style.height})`);
  await sleep(5);
  ok(stored.floatBoxRect?.w === 300 && stored.floatBoxRect?.x === 564, "size and position are saved");
  shadow.querySelector(".lg").click();
  ok(parseInt(box.style.width) === 353, `+ button enlarges (${box.style.width})`);

  shadow.querySelector(".close").click();
  ok(host.style.display === "none", "✕ hides the box");
  run(); // second icon tap
  ok(host.style.display === "" && w.document.querySelectorAll("body > div").length === 1 && shadow.querySelector("iframe") === frame,
    "icon tap again: same box shown again, iframe not recreated (no reload)");

  let acked = false;
  const keep = msgListener({ floatBox: "hide-for-agent" }, { id: "ext" }, () => { acked = true; });
  ok(keep === true && host.style.visibility === "hidden", "agent action: box made invisible");
  await sleep(150);
  ok(acked, "agent action: hide acknowledged");
  msgListener({ floatBox: "restore" }, { id: "ext" }, () => {});
  ok(host.style.visibility === "", "after agent action: box visible again");
  ok(msgListener({ floatBox: "hide-for-agent" }, { id: "other-ext" }, () => {}) === undefined, "messages from other extensions ignored");
})();
