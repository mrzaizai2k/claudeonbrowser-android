// Claude in Chrome: open Claude directly as a tab on Vivaldi Android
//
// Vivaldi on Android has no real side panel. On Android we replace the side
// panel API so that every way of opening Claude (toolbar icon, shortcut,
// claude.ai) immediately opens or switches to a Claude tab bound to the page:
// sidepanel.html?tabId=N.
//
// One Claude tab per page, at most 3. Claude reads its page only when
// it starts, so a tab is never rebound in place:
//   - the page already has a Claude tab: switch to it (no reload);
//   - fewer than 3 Claude tabs: open a new one next to the page;
//   - otherwise reuse the Claude tab whose page is closed, else the least
//     recently used one (that one reloads).
// Claude tabs are asked not to be discarded (autoDiscardable: false).
//
// Loaded early in service-worker-loader.js. Does nothing outside Android, so
// the same build keeps the real side panel on a PC.

(() => {
  if (!/Android/i.test(navigator.userAgent)) return;
  globalThis.__vivaldiAndroid = true;
  const TAG = "[Vivaldi Android open]";
  const PANEL_URL = chrome.runtime.getURL("sidepanel.html");
  const PANEL_TAB_KEY = "vivaldiPanelTabId";
  const USE_KEY = "vivaldiClaudeTabUse";
  const MAX_TABS = 3;
  const GUARD_MS = 1500;
  const sp = chrome.sidePanel;
  if (!sp) return; // the extension then shows its own "not supported" notice

  const urlOf = (t) => t.url || t.pendingUrl || "";
  const isClaudeTab = (url) => {
    if (typeof url !== "string" || !url.startsWith(PANEL_URL)) return false;
    const q = new URL(url).searchParams;
    return !q.has("mode") && !q.has("mcpPermissionOnly");
  };
  const boundPage = (url) => {
    const n = Number(new URL(url).searchParams.get("tabId"));
    return Number.isInteger(n) && n > 0 ? n : undefined;
  };

  // Last time we showed each Claude tab, kept across worker restarts.
  // Used with tab.lastAccessed, which some browsers don't fill in.
  async function readUse() {
    try { return (await chrome.storage.session.get(USE_KEY))[USE_KEY] ?? {}; } catch (e) { return {}; }
  }
  async function noteUse(claudeTabId, use) {
    use[claudeTabId] = Date.now();
    await chrome.storage.session.set({ [USE_KEY]: use }).catch(() => {});
  }
  const keepLoaded = (id) => chrome.tabs.update(id, { autoDiscardable: false }).catch(() => {});

  const recent = new Map(); // page tabId -> time of last open
  async function openPanelTab(tabId) {
    if (!Number.isInteger(tabId)) return;
    const now = Date.now();
    if (now - (recent.get(tabId) ?? 0) < GUARD_MS) return; // same tap reported twice
    recent.set(tabId, now);
    chrome.storage.session.set({ [PANEL_TAB_KEY]: tabId }).catch(() => {}); // for bookmarks (tab-direct.js)
    const [tabs, use] = await Promise.all([chrome.tabs.query({}).catch(() => []), readUse()]);
    const claude = tabs.filter((t) => isClaudeTab(urlOf(t)));

    const mine = claude.find((t) => boundPage(urlOf(t)) === tabId);
    if (mine) {
      await chrome.tabs.update(mine.id, { active: true }).catch(() => {});
      if (Number.isInteger(mine.windowId)) chrome.windows?.update(mine.windowId, { focused: true }).catch(() => {});
      keepLoaded(mine.id);
      await noteUse(mine.id, use);
      return;
    }

    const url = `${PANEL_URL}?tabId=${tabId}`;
    if (claude.length < MAX_TABS) {
      const page = tabs.find((t) => t.id === tabId);
      const create = { url, active: true, openerTabId: tabId };
      if (Number.isInteger(page?.index)) create.index = page.index + 1;
      if (Number.isInteger(page?.windowId)) create.windowId = page.windowId;
      const made = await chrome.tabs.create(create).catch((e) => console.warn(TAG, "could not open Claude tab", e));
      if (made?.id !== undefined) { keepLoaded(made.id); await noteUse(made.id, use); }
      return;
    }

    const open = new Set(tabs.map((t) => t.id));
    const used = (t) => Math.max(t.lastAccessed ?? 0, use[t.id] ?? 0);
    const victim = claude.find((t) => !open.has(boundPage(urlOf(t)))) ?? [...claude].sort((a, b) => used(a) - used(b))[0];
    console.log(TAG, `reusing Claude tab ${victim.id} for page ${tabId}`);
    await chrome.tabs.update(victim.id, { url, active: true }).catch((e) => console.warn(TAG, "could not reuse Claude tab", e));
    keepLoaded(victim.id);
    await noteUse(victim.id, use);
  }

  const replace = (name, fn) => {
    try { sp[name] = fn; } catch (e) {}
    if (sp[name] !== fn) {
      try { Object.defineProperty(sp, name, { value: fn, configurable: true, writable: true }); }
      catch (e) { console.warn(TAG, "could not replace sidePanel." + name, e); }
    }
  };

  // Never wait on the real side panel: resolve at once, open the tab first.
  replace("open", (options, callback) => {
    openPanelTab(options?.tabId).catch(() => {});
    if (typeof callback === "function") { callback(); return; }
    return Promise.resolve();
  });
  replace("setOptions", (options, callback) => {
    if (typeof callback === "function") { callback(); return; }
    return Promise.resolve();
  });

  // Stop the browser itself from trying to open a side panel on icon click.
  try { sp.setPanelBehavior?.({ openPanelOnActionClick: false })?.catch?.(() => {}); } catch (e) {}

  globalThis.__vivaldiOpenPanelTab = openPanelTab; // for tests
  console.log(TAG, "active");
})();
