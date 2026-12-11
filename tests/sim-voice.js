const fs = require("fs"); const dir = process.argv[2];
const ev = () => { const ls = []; return { ls, addListener: (f) => ls.push(f), removeListener() {}, hasListener: () => false, fire: (...a) => ls.forEach((f) => f(...a)) }; };
let rules;
global.chrome = { runtime: { id: "x", getURL: (p) => "chrome-extension://x/" + p, onConnect: ev(), onMessage: ev(), onMessageExternal: ev() },
  tabs: { TAB_ID_NONE: -1, onRemoved: ev(), query: async () => [] }, action: { onClicked: ev() }, commands: { onCommand: ev() },
  storage: { session: { set: async () => {} } },
  declarativeNetRequest: { updateSessionRules: async (o) => { rules = o.addRules; } } };
for (const f of ["vivaldi-voice-fix.js", "vivaldi-sidepanel-patch.js"]) new Function(fs.readFileSync(dir + "/" + f, "utf8"))();
let seen; chrome.runtime.onConnect.addListener((p) => { seen = p.sender; });
chrome.runtime.onConnect.fire({ name: "sidepanel-voice-auth", sender: { id: "x", url: "chrome-extension://x/sidepanel.html?tabId=5&popup=1", tab: { id: 42 } } });
chrome.declarativeNetRequest.updateSessionRules({ addRules: [{ id: 100, condition: { tabIds: [-1] } }, { id: 101, condition: { tabIds: [-1] } }] }).then(() => {
  const ok = (c, s) => console.log((c ? "PASS " : "FAIL ") + s);
  ok(seen && seen.tab === undefined, "voice port reaches Claude's code without tab (passes its check)");
  ok(JSON.stringify(rules.map((r) => r.condition.tabIds)) === "[[-1,42],[-1,42]]", "voice rules now also match the popup's tab 42");
});
