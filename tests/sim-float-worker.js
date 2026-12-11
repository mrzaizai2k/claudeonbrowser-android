// Simulates the service worker: fake chrome APIs, our two patch files in load
// order, then "bundle" listeners, and checks the behaviour.
const fs = require("fs");
const dir = process.argv[2];
const log = [];
const t0 = Date.now();
const L = (s) => log.push(`${String(Date.now() - t0).padStart(4)}ms ${s}`);

function makeEvent(name) {
  const ls = [];
  return { ls, addListener(f) { ls.push(f); }, removeListener(f) { const i = ls.indexOf(f); if (i >= 0) ls.splice(i, 1); },
    hasListener(f) { return ls.includes(f); }, fire(...a) { let r; for (const f of ls) r = f(...a) ?? r; return r; }, name };
}
const ID = "fcoeoabgfenejglbffodgkkbkcdhcgfn";
const frames = { "7:5": { parentFrameId: 3, url: "https://claude.ai/cic/new?surface=cic_sidepanel" },
  "7:3": { parentFrameId: 0, url: `chrome-extension://${ID}/sidepanel.html?tabId=7&float=1` },
  "8:5": { parentFrameId: 2, url: "https://claude.ai/cic/new?surface=cic_sidepanel" },
  "8:2": { parentFrameId: 0, url: "https://evil.example/frame.html" } };
global.chrome = {
  runtime: { id: ID, getURL: (p) => `chrome-extension://${ID}/${p}`, lastError: undefined,
    onMessage: makeEvent("onMessage"), onMessageExternal: makeEvent("ext"), onConnect: makeEvent("connect") },
  action: { onClicked: makeEvent("action") },
  commands: { onCommand: makeEvent("cmd") },
  storage: { session: { set: async () => {}, get: async () => ({}) } },
  scripting: { executeScript: async (o) => { L(`executeScript ${o.files ? o.files[0] : "set tabId=" + o.args[0]}`); } },
  tabs: { TAB_ID_NONE: -1, onRemoved: makeEvent("removed"), create: async (o) => L("tabs.create " + o.url),
    query: async () => [{ id: 7 }],
    sendMessage: async (tabId, msg) => { L(`msg tab${tabId} ${msg.floatBox}`); return { ok: true }; },
    captureVisibleTab: async () => { L("CAPTURE"); return "data:png"; } },
  webNavigation: { getFrame: async ({ tabId, frameId }) => frames[`${tabId}:${frameId}`] ?? null },
  declarativeNetRequest: { updateSessionRules: async (o) => { L("DNR tabIds=" + JSON.stringify(o.addRules.map((r) => [r.id, r.condition.tabIds]))); } },
  debugger: { sendCommand(target, method, params, cb) {
    L(`debugger ${method}`);
    if (cb) { setTimeout(() => { chrome.runtime.lastError = method === "Input.fail" ? { message: "boom" } : undefined; cb({ r: method }); chrome.runtime.lastError = undefined; }, 5); return; }
    return Promise.resolve({ r: method }); } },
};
for (const f of ["vivaldi-float-worker.js", "vivaldi-sidepanel-patch.js"]) new Function(fs.readFileSync(`${dir}/${f}`, "utf8"))();

// "Bundle" listeners, as Anthropic's code registers them.
let opened = 0, cmdSeen = [], portSender, extSenders = [];
chrome.action.onClicked.addListener(() => { opened++; });
chrome.commands.onCommand.addListener((c) => { cmdSeen.push(c); });
chrome.runtime.onConnect.addListener((port) => { portSender = port.sender; });
chrome.runtime.onMessageExternal.addListener((m, s, r) => { extSenders.push(s); r({ ok: true }); });

const ok = (c, s) => console.log((c ? "PASS " : "FAIL ") + s);
(async () => {
  // 1. icon click
  chrome.action.onClicked.fire({ id: 7, index: 0 });
  await new Promise((r) => setTimeout(r, 10));
  ok(opened === 0, "icon click: Anthropic's side panel opener not called");
  ok(log.some((l) => l.includes("float-box.js")), "icon click: float-box.js injected");
  chrome.commands.onCommand.fire("toggle-side-panel", { id: 7 });
  chrome.commands.onCommand.fire("stop-claude", { id: 7 });
  ok(JSON.stringify(cmdSeen) === '["stop-claude"]', "commands: bundle gets stop-claude, not toggle-side-panel");

  // 2. dictation
  const port = { name: "sidepanel-voice-auth", sender: { id: ID, url: `chrome-extension://${ID}/sidepanel.html?tabId=7&float=1`, tab: { id: 7 } } };
  chrome.runtime.onConnect.fire(port);
  ok(portSender && portSender.tab === undefined, "voice port: bundle sees sender without tab (passes its check)");
  await chrome.declarativeNetRequest.updateSessionRules({ removeRuleIds: [100, 101], addRules: [
    { id: 100, condition: { tabIds: [-1], urlFilter: "x" } }, { id: 101, condition: { tabIds: [-1] } }, { id: 5, condition: { tabIds: [-1] } }] });
  ok(log.some((l) => l.includes('[[100,[-1,7]],[101,[-1,7]],[5,[-1]]]')), "voice rule: tab 7 added to rules 100/101 only");

  // 3. embed check
  const good = { tab: { id: 7, url: "https://vnexpress.net/" }, origin: "https://claude.ai", frameId: 5, url: "https://claude.ai/cic/new?surface=cic_sidepanel" };
  const bad = { tab: { id: 8, url: "https://evil.example/" }, origin: "https://claude.ai", frameId: 5, url: "https://claude.ai/cic/new?surface=cic_sidepanel" };
  let resp = [];
  chrome.runtime.onMessageExternal.fire({ type: "get_sidepanel_host_info" }, good, (x) => resp.push(x));
  chrome.runtime.onMessageExternal.fire({ type: "get_sidepanel_host_info" }, bad, (x) => resp.push(x));
  await new Promise((r) => setTimeout(r, 10));
  ok(extSenders[0] && extSenders[0].tab === undefined, "embed in our box: account info allowed (tab stripped)");
  ok(extSenders[1] && extSenders[1].tab?.id === 8, "embed in a foreign frame: left untouched (still refused)");
  ok(resp.length === 2, "embed: sendResponse still delivered");

  // 4. debugger hide/restore
  log.length = 0;
  let cbErr;
  await new Promise((res) => chrome.debugger.sendCommand({ tabId: 7 }, "Input.fail", {}, () => { cbErr = chrome.runtime.lastError; res(); }));
  ok(cbErr?.message === "boom", "callback form: lastError reaches Anthropic's callback");
  await chrome.debugger.sendCommand({ tabId: 7 }, "Page.captureScreenshot", {});
  await chrome.debugger.sendCommand({ tabId: 7 }, "Page.getFrameTree", {});
  await chrome.tabs.captureVisibleTab(1, { format: "png" });
  await new Promise((r) => setTimeout(r, 600));
  const seq = log.map((l) => l.slice(7)).join(" | ");
  console.log("  sequence:", seq);
  ok(seq === "msg tab7 hide-for-agent | debugger Input.fail | debugger Page.captureScreenshot | debugger Page.getFrameTree | CAPTURE | msg tab7 restore",
    "hide once before first action, no hide for non-input calls, one restore after the burst");
})();
