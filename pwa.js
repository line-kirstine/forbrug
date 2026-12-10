// Forbrug phone app runtime: keeps data in localStorage and syncs it with a private GitHub repo.
// Loaded before the main UI script; the UI calls window.fbApi / window.fbInit when they exist.
(() => {
  const C = window.ForbrugCore;
  const LS_STATE = "fb-state", LS_SYNC = "fb-sync";
  const DEFAULT_REPO = "line-kirstine/forbrug-data";
  let notify = () => {};
  let syncing = null, again = false, timer = null, busy = false;

  const load = () => { try { return C.normalize(JSON.parse(localStorage.getItem(LS_STATE) || "{}")); } catch { return C.emptyState(); } };
  const persist = (st) => localStorage.setItem(LS_STATE, JSON.stringify(C.normalize(st)));
  const cfg = () => { try { return { repo: DEFAULT_REPO, ...JSON.parse(localStorage.getItem(LS_SYNC) || "{}") }; } catch { return { repo: DEFAULT_REPO }; } };
  const setCfg = (patch) => localStorage.setItem(LS_SYNC, JSON.stringify({ ...cfg(), ...patch }));
  const clone = (x) => JSON.parse(JSON.stringify(x));

  window.fbApi = async (path, method = "GET", body) => {
    const st = load();
    try {
      const { result, mutated } = C.route(st, method, path, body || {});
      if (mutated) { persist(st); notify(load()); requestSync(800); }
      return clone(result);
    } catch (e) { throw new Error(e.message || "Something went wrong"); }
  };

  function friendly(e) {
    const m = String(e && e.message || e);
    if (/401/.test(m)) return "The access token no longer works. Create a new one and paste it here.";
    if (/403|404/.test(m)) return "The token has no access to the repo. Check that it grants access to " + cfg().repo + ".";
    if (/Failed to fetch|NetworkError|Load failed/i.test(m)) return "No connection right now. Your changes are saved and sent later.";
    return m;
  }

  async function runSync() {
    const c = cfg();
    if (!c.token) return;
    busy = true; paint();
    try {
      await C.syncOnce({ token: c.token, repo: c.repo }, {
        who: "telefon",
        readLocal: async () => load(),
        writeLocal: async (merged) => { const m = C.merge(load(), merged); persist(m); notify(m); },
      });
      setCfg({ lastOk: new Date().toISOString(), lastErr: null });
    } catch (e) {
      setCfg({ lastErr: friendly(e) });
    } finally { busy = false; paint(); }
  }

  function requestSync(delay = 0) {
    clearTimeout(timer);
    if (delay) { timer = setTimeout(() => requestSync(0), delay); return; }
    if (syncing) { again = true; return syncing; }
    syncing = (async () => { do { again = false; await runSync(); } while (again); syncing = null; })();
    return syncing;
  }

  // ---- Sync button + dialog ----
  const $ = (id) => document.getElementById(id);
  const ico = (n) => `<svg class="i" aria-hidden="true"><use href="#i-${n}"/></svg>`;
  const time = (iso) => new Date(iso).toLocaleString("en-GB", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });

  function statusText() {
    const c = cfg();
    if (!c.token) return { icon: "cloud-off", short: "Not connected", long: "Not connected. Your data is only saved on this phone until you paste an access token." };
    if (busy) return { icon: "sync", short: "Syncing", long: "Syncing…" };
    if (c.lastErr) return { icon: "cloud-off", short: "Sync error", long: c.lastErr };
    if (c.lastOk) return { icon: "cloud", short: "Synced", long: "Synced with your Mac " + time(c.lastOk) + "." };
    return { icon: "cloud", short: "Connected", long: "Connected. Syncing soon." };
  }

  function paint() {
    const s = statusText(), btn = $("syncBtn");
    if (btn) { btn.innerHTML = ico(s.icon); btn.setAttribute("aria-label", "Sync: " + s.short); btn.title = s.short; }
    const st = $("syncStatus");
    if (st) st.textContent = s.long;
    const has = !!cfg().token;
    if ($("syncNow")) $("syncNow").hidden = !has;
    if ($("syncForget")) $("syncForget").hidden = !has;
  }

  function mountUi() {
    const actions = document.querySelector(".top .actions");
    actions.insertAdjacentHTML("afterbegin", `<button class="round" id="syncBtn" type="button"></button>`);
    document.body.insertAdjacentHTML("beforeend", `
<dialog id="syncDlg" aria-labelledby="syncTitle">
  <form id="syncForm" autocomplete="off">
    <div class="dlg-head"><h2 id="syncTitle">Sync</h2><button type="button" class="ghost" id="syncClose" aria-label="Close">${ico("close")}</button></div>
    <p class="note" id="syncStatus" role="status"></p>
    <label class="f">GitHub access token<input id="syncToken" type="password" placeholder="github_pat_…" autocapitalize="off" spellcheck="false"></label>
    <p class="small muted" style="margin:0">Create the token at <a href="https://github.com/settings/personal-access-tokens/new" target="_blank" rel="noopener">github.com/settings/personal-access-tokens/new</a>; select only the repo <strong id="syncRepoName"></strong> and grant <em>Contents: Read and write</em>.</p>
    <details><summary class="small muted">Advanced</summary><label class="f" style="margin-top:8px">Repo<input id="syncRepo" autocapitalize="off" spellcheck="false"></label></details>
    <div class="err" id="syncErr" role="alert"></div>
    <button class="btn brand" type="submit" style="min-height:48px">Save and sync</button>
    <button class="btn" type="button" id="syncNow" style="min-height:48px">${ico("sync")} Sync now</button>
    <button class="btn" type="button" id="syncForget" style="min-height:48px">Disconnect</button>
  </form>
</dialog>`);
    const open = () => { $("syncToken").value = ""; $("syncRepo").value = cfg().repo; $("syncRepoName").textContent = cfg().repo; $("syncErr").textContent = ""; paint(); $("syncDlg").showModal(); };
    $("syncBtn").onclick = open;
    $("syncClose").onclick = () => $("syncDlg").close();
    $("syncDlg").addEventListener("click", (e) => { if (e.target === $("syncDlg")) $("syncDlg").close(); });
    $("syncForm").onsubmit = async (e) => {
      e.preventDefault();
      const token = $("syncToken").value.trim(), repo = $("syncRepo").value.trim() || DEFAULT_REPO;
      if (!token && !cfg().token) { $("syncErr").textContent = "Paste your access token first."; return; }
      setCfg({ repo, ...(token ? { token } : {}), lastErr: null });
      $("syncToken").value = "";
      await requestSync(0);
      paint();
      if (!cfg().lastErr) $("syncDlg").close();
    };
    $("syncNow").onclick = () => requestSync(0);
    $("syncForget").onclick = () => { if (confirm("Disconnect? Your data stays on this phone.")) { setCfg({ token: null, lastOk: null, lastErr: null }); paint(); } };
    paint();
    if (!cfg().token) open();
  }

  window.fbInit = (cb) => {
    notify = cb;
    cb(load());
    mountUi();
    requestSync(0);
    document.addEventListener("visibilitychange", () => { if (document.visibilityState === "visible") requestSync(0); });
    addEventListener("online", () => requestSync(0));
    setInterval(() => { if (document.visibilityState === "visible") requestSync(0); }, 60_000);
  };

  if ("serviceWorker" in navigator) addEventListener("load", () => navigator.serviceWorker.register("sw.js").catch(() => {}));
})();
