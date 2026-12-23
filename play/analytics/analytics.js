/* Studio Analytics v2 - PlayerLens Live team page (specs Tools/PlayerLens/Docs/Specs/PL-01 §6, PL-02 §6).
 * Unlock: the team space key (localStorage pf_key, same as the team page, or the team password + ../meta.json) decrypts key.bin =
 * {api, readKey}; every report is a GET <api>/v1/q/<report> with header X-PL-Read (the Worker allows this origin only).
 * Filters: game, platform group (Editor + test hidden unless picked), source, build, country, period; KPI tiles compare with the previous
 * period. Every table has a CSV button; "Report" renders every section for the period in a print view (Print / Save as PDF).
 * Sessions: list -> replay player (the timeline of screens, levels, events and per-screen interaction style, played back over time).
 * Charts are drawn after insertion at their own box width (desktop once cut the newest bars). Shown numbers carry data-v="<report>.<field>"
 * so the page gate compares them to the API. Refresh: Realtime every 30 s, others 300 s; on an API error the last numbers stay ("stale"). */
(function () {
  "use strict";
  var C = window.PFCrypto, $ = function (id) { return document.getElementById(id); };
  // PL-04.8 (owner 2026-12-02: "claudflare has limits lets make updates not so often"): Realtime every 60 s, other tabs every 10 min, nothing
  // while the tab is hidden, and auto-refresh pauses after 20 min without a touch (a page left open overnight used to call all night).
  // Same numbers as live/config.json ui.refreshSec / refreshSlowSec / idleMin (page_gate CALLS row compares them).
  var REFRESH_FAST = 60000, REFRESH_SLOW = 600000, IDLE_MS = 20 * 60000, RET_DAYS = [1, 2, 3, 7, 14, 30, 60, 90, 120];
  var API = null, READ = null, timer = 0, lastOk = 0, cache = {}, charts = {}, SPECS = [], SPECMAP = {}, specN = 0, replayTimer = 0;
  function lsGet(k) { try { return localStorage.getItem(k); } catch (e) { return null; } }
  function lsSet(k, v) { try { if (v == null) localStorage.removeItem(k); else localStorage.setItem(k, v); } catch (e) { } }
  var UI = (function () { try { return JSON.parse(lsGet("pla_ui") || "{}"); } catch (e) { return {}; } })();
  UI.tab = UI.tab || "realtime"; UI.days = UI.days || "7"; UI.src = UI.src || "all"; UI.country = UI.country || "all"; UI.by = UI.by || "day";
  UI.group = UI.group || ""; UI.build = UI.build || ""; UI.sesf = UI.sesf || "";
  // PL-04.7 custom date range (owner 2026-12-02 "date range to select in filters where it can be aplied"): UI.days = "custom" + UI.from / UI.to (UTC days)
  if (UI.days === "custom" && !(/^\d{4}-\d{2}-\d{2}$/.test(UI.from || "") && /^\d{4}-\d{2}-\d{2}$/.test(UI.to || "") && UI.from <= UI.to)) UI.days = "7";
  function saveUI() { lsSet("pla_ui", JSON.stringify(UI)); }
  var qs = new URLSearchParams(location.search);
  if (+qs.get("idleMs") > 0) IDLE_MS = +qs.get("idleMs"); if (+qs.get("fastMs") > 0) REFRESH_FAST = +qs.get("fastMs");   // tests only
  window.__plRefresh = { fast: REFRESH_FAST, slow: REFRESH_SLOW, idle: IDLE_MS };
  var lastInput = Date.now(), paused = false;
  if (qs.get("theme") === "light" || qs.get("theme") === "dark") document.documentElement.dataset.theme = qs.get("theme");
  else fetch("../space.json", { cache: "no-store" }).then(function (r) { return r.json(); }).then(function (s) { if (!document.documentElement.dataset.theme) document.documentElement.dataset.theme = s.mode === "light" ? "light" : "dark"; }).catch(function () { });

  // ---------- formatting ----------
  function esc(s) { return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]; }); }
  function n(x) { return x == null ? "-" : Number(x).toLocaleString("en-US"); }
  function pct(x) { return x == null ? "-" : (Math.round(x * 10) / 10).toFixed(1) + "%"; }
  function dur(ms) { if (ms == null) return "-"; var s = Math.round(ms / 1000); return s < 60 ? s + " s" : Math.floor(s / 60) + " m " + String(s % 60).padStart(2, "0") + " s"; }
  function secs(s) { return s == null ? "-" : s < 60 ? s + " s" : s < 3600 ? Math.floor(s / 60) + " m " + (s % 60) + " s" : Math.floor(s / 3600) + " h " + Math.floor(s % 3600 / 60) + " m"; }
  function hhmm(t) { var d = new Date(t); return String(d.getHours()).padStart(2, "0") + ":" + String(d.getMinutes()).padStart(2, "0"); }
  function mmss(ms) { var s = Math.max(0, Math.round(ms / 1000)); return String(Math.floor(s / 60)).padStart(2, "0") + ":" + String(s % 60).padStart(2, "0"); }
  function utcDay(ms) { return new Date(ms).toISOString().slice(0, 10); }
  function v(key, text) { return '<span data-v="' + esc(key) + '">' + text + "</span>"; }
  function delta(cur, prev, goodUp) {
    if (cur == null || prev == null || prev === 0) return '<span class="delta muted">no earlier data</span>';
    var d = (cur - prev) / Math.abs(prev) * 100, up = d >= 0, good = goodUp ? up : !up, flat = Math.abs(d) < 0.5;
    return '<span class="delta ' + (flat ? "muted" : (good ? "good" : "badd") + (up ? " up" : " down")) + '" title="vs the preceding period of the same length">' + (flat ? "0.0" : Math.abs(d).toFixed(1)) + "%</span>";
  }

  // ---------- unlock ----------
  async function unlockWith(key) {
    var buf = await (await fetch("key.bin?t=" + Date.now(), { cache: "no-store" })).arrayBuffer();
    var j = JSON.parse(new TextDecoder().decode(await C.decrypt(key, buf)));   // throws on a wrong key: nothing is sent anywhere
    API = String(j.api).replace(/\/$/, ""); READ = j.readKey;
    $("gate").hidden = true; $("app").hidden = false; $("lock").hidden = false; $("report").hidden = false;
    readHash();   // PL-06: a shared link (URL hash) wins over the view kept on this device
    await loadGames(); show(UI.tab, false);
  }
  $("gateForm").addEventListener("submit", async function (e) {
    e.preventDefault(); $("err").textContent = "";
    try {
      var meta = await (await fetch("../meta.json?t=" + Date.now(), { cache: "no-store" })).json(), k = await C.deriveKey($("pw").value, meta);
      await unlockWith(k); if ($("rem").checked) lsSet("pf_key", await C.exportKey(k));
    } catch (err) { $("err").textContent = "Wrong password"; }
  });
  $("lock").onclick = function () { lsSet("pf_key", null); location.reload(); };
  var saved = lsGet("pf_key");
  if (saved) C.importKey(saved).then(unlockWith).catch(function () { $("gate").hidden = false; });
  else $("gate").hidden = false;

  // ---------- API + filters ----------
  function span() { return UI.days === "custom" ? Math.round((Date.parse(UI.to) - Date.parse(UI.from)) / 86400000) + 1 : +UI.days; }
  function range(days, shift) { var end = UI.days === "custom" ? Date.parse(UI.to + "T12:00:00Z") : Date.now(), to = end - (shift || 0) * 86400000; days = days || span(); return { from: utcDay(to - (days - 1) * 86400000), to: utcDay(to) }; }
  function params(extra) {
    var r = range(), p = { game: UI.game, from: r.from, to: r.to };
    if (UI.src !== "all") p.src = UI.src; else if (UI.group) p.group = UI.group;
    if (UI.build) p.build = UI.build; if (UI.country !== "all") p.country = UI.country;
    for (var k in extra) { if (extra[k] == null) delete p[k]; else p[k] = extra[k]; }
    return p;
  }
  // PL-09 (owner 2026-12-21 "the site breaks when several people look"): the server answers from a shared cache and, when its database is
  // busy, with the last good numbers (header X-PL-Stale = their age in s) or 503 + Retry-After. A busy answer / a dropped connection is retried
  // twice after a short random wait (viewers do not retry in step), every call gives up after 30 s, and a stale answer is said in the header.
  var FRESH = false, STALE_AT = 0;
  var sleep = function (ms) { return new Promise(function (r) { setTimeout(r, ms); }); };
  async function q(report, p) {
    if (FRESH) { p = Object.assign({}, p, { fresh: "1" }); }
    var url = API + "/v1/q/" + report + "?" + new URLSearchParams(p), last = null;
    for (var i = 0; i < 3; i++) {
      var ac = typeof AbortController === "function" ? new AbortController() : null, tm = ac ? setTimeout(function () { ac.abort(); }, 30000) : 0, r = null;
      try { r = await fetch(url, { headers: { "X-PL-Read": READ }, cache: "no-store", signal: ac ? ac.signal : undefined }); }
      catch (e) { last = new Error(report + ": " + (e && e.name === "AbortError" ? "timed out" : "no connection")); }
      finally { clearTimeout(tm); }
      if (r && r.ok) {
        var st = +r.headers.get("X-PL-Stale"), at = +r.headers.get("X-PL-At");
        if (st > 0 && at > 0) STALE_AT = STALE_AT ? Math.min(STALE_AT, at) : at;
        return r.json();
      }
      if (r && [502, 503, 504, 520, 522, 524].indexOf(r.status) < 0) throw new Error(report + " " + r.status);
      if (r) last = new Error(report + " " + r.status + " (server busy)");
      if (!r && i >= 1) break;   // no connection at all: one quick retry, then the page says so (it keeps the last numbers)
      if (i < 2) await sleep((r ? Math.min(5000, (+r.headers.get("Retry-After") || 1.5) * 1000 * (i + 1)) : 1000) * (0.6 + Math.random() * 0.8));
    }
    throw last;
  }
  async function loadGames() {
    var g = (await q("games", {})).games || [];
    var sel = $("fGame"); sel.innerHTML = g.map(function (x) { return "<option>" + esc(x.game) + "</option>"; }).join("") || "<option value=''>(no games yet)</option>";
    if (!g.some(function (x) { return x.game === UI.game; })) UI.game = g.length ? g[0].game : "";
    sel.value = UI.game; syncControls();
    await loadDims(); syncControls();
  }
  // PL-06 (owner 2026-12-12 "still has filters bugs"): the Source and Build lists offer ONLY what the picked Platform can show. The Source list
  // used to hold every source (a Debug source under Platform = Android silently overrode the Platform, params() sends src before group), and the
  // Build list was read with showTest=1 and no Platform, so it offered builds that the numbers could never contain. "(none)" had value "" =
  // "All builds": an empty build cannot be filtered by the store, so it is listed disabled with the reason.
  var DIMS = { src: [], build: [] }, GN = {}, NOGROUP = "";   // what the lists hold now (PL-05: a newer source / build makes the lists reload)
  var GROUP_ORDER = ["proto", "web", "android", "ios", "other", "test"];
  var GROUPN = { proto: "Prototype (web)", web: "Web portals", android: "Android", ios: "iOS", mobile: "Android + iOS", test: "Debug (Editor / QA)", other: "Other" };
  function inGroup(g, grp) { return !grp || g === grp || (grp === "mobile" && (g === "android" || g === "ios")); }
  function scopeP() { var p = { game: UI.game }; if (UI.src !== "all") p.src = UI.src; else if (UI.group) p.group = UI.group; return p; }
  async function loadDims() {   // sources, builds and countries of this game, read in that order (each one scopes the next)
    if (!UI.game) return;
    try {
      // PL-09: one cached call ("dims") instead of sources + builds + audience; an older server without it answers 404 -> the three calls
      var D = null; try { D = await q("dims", params({ country: null })); } catch (e) { if (!/ 404$/.test(String(e && e.message))) throw e; }
      var s = D ? { groups: D.groups, sources: D.sources } : await q("sources", { game: UI.game }); GN = s.groups || {};
      var list = s.sources.filter(function (x) { return inGroup(x.group, UI.group); });
      // a Platform this game never sent from: say so (zeros alone read like a broken filter; RailEmpire 12-12 had no Android source yet)
      var seen = s.sources.map(function (x) { return x.group; }).filter(function (g, i, a) { return a.indexOf(g) === i; }).map(function (g) { return GN[g] || GROUPN[g] || g; });
      NOGROUP = UI.group && !list.length ? UI.game + " has sent no " + (GROUPN[UI.group] || UI.group) + " sessions yet" + (seen.length ? " (sources seen: " + seen.join(", ") + ")" : "") : "";
      if (UI.src !== "all" && !list.some(function (x) { return x.src === UI.src; })) UI.src = "all";
      var groups = GROUP_ORDER.concat(list.map(function (x) { return x.group; }).filter(function (g) { return GROUP_ORDER.indexOf(g) < 0; }));
      $("fSrc").innerHTML = "<option value='all'>" + (UI.group ? "All " + esc(GROUPN[UI.group] || UI.group) + " sources" : "All sources") + "</option>" + groups.filter(function (g, i) { return groups.indexOf(g) === i; }).map(function (g) {
        var xs = list.filter(function (x) { return x.group === g; }); if (!xs.length) return "";
        return '<optgroup label="' + esc(GN[g] || GROUPN[g] || g) + '">' + xs.map(function (x) { return "<option value='" + esc(x.src) + "'>" + esc(x.src) + (/-local$/.test(x.src) ? " (local PC)" : "") + " - " + n(x.players) + " players</option>"; }).join("") + "</optgroup>";
      }).join("");
      var b = D ? { builds: D.builds } : await q("builds", scopeP()), bl = b.builds.slice().reverse();
      DIMS = { src: s.sources.map(function (x) { return x.src; }), build: b.builds.map(function (x) { return x.build || ""; }) };
      if (UI.build && !b.builds.some(function (x) { return x.build === UI.build; })) UI.build = "";
      $("fBuild").innerHTML = "<option value=''>All builds</option>" + bl.map(function (x) {
        return x.build ? "<option value='" + esc(x.build) + "'>" + esc(x.build) + " - " + n(x.players) + " players</option>"
          : "<option value='__none' disabled title='Sessions sent without a build name: the store cannot filter them'>(no build name) - " + n(x.players) + " players</option>"; }).join("");
      var a = D ? { country: D.countries } : await q("audience", params({ country: null })), cl = (a.country || []).map(function (c) { return c.k; });
      if (UI.country !== "all" && cl.indexOf(UI.country) < 0) cl.push(UI.country);
      $("fCountry").innerHTML = "<option value='all'>All countries</option>" + cl.map(function (c) { return "<option>" + esc(c) + "</option>"; }).join("");
    } catch (e) { }
  }
  function setSel(id, val) { var s = $(id); if ([].some.call(s.options, function (o) { return o.value === val && !o.disabled; })) s.value = val; }
  // every control, the range inputs, the chips and the scope line are drawn FROM UI (never the other way round): the range inputs used to
  // be shown from the OLD period (a capture listener ran before UI.days changed), so Custom hid them and 28 days showed stale dates
  function syncControls() {
    if (UI.game) setSel("fGame", UI.game); $("fGroup").value = UI.group; $("fDays").value = UI.days;
    setSel("fSrc", UI.src); setSel("fBuild", UI.build); setSel("fCountry", UI.country);
    showRange(); renderChips(); renderScope();
  }
  // PL-04.5: a change swaps the view AT ONCE (cached view of that filter or Loading - the old numbers never stay under a new filter),
  // reloads the lists first (they may reset src / build), then reads the data. gen++: an answer still on its way may not draw.
  async function applyFilters(reload, push) {
    syncControls(); saveUI(); writeHash(push !== false); swapView(); gen++; busy(true);
    if (reload) await loadDims();
    syncControls(); saveUI(); writeHash(false); swapView(); return refresh();   // PL-09: returned, so a manual Refresh keeps fresh=1 to the end
  }
  var FMAP = { fGame: "game", fGroup: "group", fSrc: "src", fBuild: "build", fDays: "days", fCountry: "country" };
  Object.keys(FMAP).forEach(function (id) {
    $(id).addEventListener("change", function () {
      if (id === "fDays" && this.value === "custom" && !(UI.from && UI.to)) { var r = range(7); UI.from = r.from; UI.to = r.to; }
      UI[FMAP[id]] = this.value;
      if (id === "fGame") { UI.country = "all"; UI.src = "all"; UI.build = ""; UI.va = UI.vb = ""; }
      if (id === "fGroup") UI.src = "all";   // a source of another platform never overrides the Platform
      if (id === "fDays") pop("datePop", this.value === "custom");
      applyFilters(id !== "fCountry" && id !== "fBuild");   // Source rescopes the Build list; Game / Platform / Period rescope all lists
    });
  });
  // custom range: two date inputs, shown only for "Custom range" on a tab that uses the period; applies when from <= to <= today
  function showRange() {
    var on = UI.days === "custom" && !(UNUSED[UI.tab] || {}).fDays, today = utcDay(Date.now()); $("fRange").hidden = !on; $("fFrom").max = $("fTo").max = today;
    if (UI.days === "custom") { $("fFrom").value = UI.from; $("fTo").value = UI.to; } else $("fRangeErr").textContent = "";
    var rt = UI.tab === "realtime", all = UI.tab === "versions", r = range();
    $("rtPill").hidden = !rt; $("allTimePill").hidden = !all; $("dateBtn").hidden = rt || all; if (rt || all) pop("", false);
    $("dateTxt").textContent = (UI.days === "custom" ? "Custom" : periodText()) + "  \u00b7  " + (r.from === r.to ? dshort(r.from) : dshort(r.from) + " - " + dshort(r.to));
    [].forEach.call($("datePop").querySelectorAll("[data-days]"), function (b) { b.setAttribute("aria-pressed", b.dataset.days === UI.days ? "true" : "false"); });
    var nf = (UI.src !== "all") + !!UI.build + (UI.country !== "all"); $("addFilter").textContent = nf ? "Filters (" + nf + ")" : "Add filter";
  }
  ["fFrom", "fTo"].forEach(function (id) {
    $(id).addEventListener("change", function () {
      var f = $("fFrom").value, t = $("fTo").value, today = utcDay(Date.now()), bad = !f || !t || f > t || t > today;
      $("fRangeErr").textContent = bad ? (f > t ? "From is after To" : t > today ? "To is in the future" : "Pick both days") : ""; if (bad) return;
      UI.days = "custom"; UI.from = f; UI.to = t; applyFilters(true);
    });
  });
  function swapView() { var k = key(); if (cache[k]) { $("view").innerHTML = cache[k]; drawCharts(charts[k]); bindView(UI.tab); } else $("view").innerHTML = '<div class="empty">Loading...</div>'; }
  // a filter the tab does not use is disabled and says why (it used to look like "the filter does not refresh")
  // PL-05: Errors are stored without a country, so Country is disabled there instead of silently ignored
  var UNUSED = { realtime: { fDays: "Realtime always shows the last 30 minutes" }, versions: { fDays: "Versions compares whole builds", fBuild: "Versions compares whole builds" },
    errors: { fCountry: "Errors are stored per build and source, without a country" } };
  function markFilters() {
    ["fDays", "fBuild", "fCountry"].forEach(function (id) { var why = (UNUSED[UI.tab] || {})[id] || ""; $(id).disabled = !!why; $(id).title = why; $(id).parentNode.classList.toggle("off", !!why); });
    var why = (UNUSED[UI.tab] || {}).fDays || ""; $("fFrom").disabled = $("fTo").disabled = !!why; $("fRange").title = why; $("fRange").classList.toggle("off", !!why);
    showRange(); renderChips(); renderScope();
  }
  // PL-06 chips: one per active filter, its x clears it; a filter this tab cannot apply is shown struck through with the reason
  var FID = { group: "fGroup", src: "fSrc", build: "fBuild", country: "fCountry", days: "fDays" };
  function periodText() { return UI.days === "custom" ? UI.from + " .. " + UI.to + " (UTC)" : ({ 1: "Today", 7: "Last 7 days", 28: "Last 28 days", 90: "Last 90 days", 130: "Last 130 days" })[UI.days] || UI.days + " days"; }
  function renderChips() {
    var c = [], off = UNUSED[UI.tab] || {};
    if (UI.group) c.push(["group", "Platform: " + (GROUPN[UI.group] || UI.group)]);
    if (UI.src !== "all") c.push(["src", "Source: " + UI.src]);
    if (UI.build) c.push(["build", "Build: " + UI.build]);
    if (UI.country !== "all") c.push(["country", "Country: " + UI.country]);
    if (UI.days !== "7") c.push(["days", "Period: " + periodText()]);
    $("chips").innerHTML = c.map(function (x) { var why = off[FID[x[0]]];
      return '<span class="chip' + (why ? ' off" title="' + esc(why) + ' - not applied on this tab' : "") + '" data-chipk="' + x[0] + '">' + esc(x[1]) + '<button type="button" class="x" data-chip="' + x[0] + '" aria-label="Clear ' + esc(x[1]) + '"></button></span>'; }).join("") +
      (c.length ? '<button type="button" class="ghost chipreset" data-chip="all">Reset filters</button>' : "");
    $("chips").hidden = !c.length;
  }
  document.addEventListener("click", function (e) {
    var b = e.target.closest && e.target.closest("[data-chip]"); if (!b) return;
    var k = b.dataset.chip, all = k === "all";
    if (all || k === "group") { UI.group = ""; UI.src = "all"; } if (all || k === "src") UI.src = "all"; if (all || k === "build") UI.build = "";
    if (all || k === "country") UI.country = "all"; if (all || k === "days") UI.days = "7";
    applyFilters(true);
  });
  // PL-06 scope line: which filters this tab applies, and which part of it ignores which one (the store keeps no such column there)
  var FN = { group: "Platform", src: "Source", build: "Build", country: "Country", days: "Period" }, ALLF = ["group", "src", "build", "country", "days"];
  var SCOPE = {
    realtime: [["group", "src", "build", "country"], "always the last 30 minutes; Top events today = the UTC day"],
    overview: [ALLF, "days are UTC; today is still filling"],
    retention: [ALLF, "cohorts = players who installed in the period; Build and Country = the player's first build / country"],
    levels: [ALLF, ""],
    behaviour: [ALLF, "the screen trouble table ignores Country and its Buttons column ignores every filter (stored without them); churn uses installs 8+ days old"],
    sessions: [ALLF, "the newest 200 sessions"],
    versions: [["group", "src", "country"], "compares whole builds over all time"],
    benchmarks: [ALLF, "KPIs over at least the last 28 days"],
    revenue: [ALLF, "LTV projection: installs of the last 90 days. LTV and ROAS revenue ignores Build"],
    events: [ALLF, "event parameters ignore Country (stored without it)"],
    audience: [ALLF, ""],
    errors: [["group", "src", "build", "days"], "errors are stored without a country"] };
  function renderScope() {
    var s = SCOPE[UI.tab]; if (!s) { $("scope").textContent = ""; return; }
    $("scope").innerHTML = (NOGROUP ? '<b class="warnline">' + esc(NOGROUP) + ".</b> " : "") + esc("Applies here: " + s[0].map(function (k) { return FN[k]; }).join(", ") + (s[1] ? ". Note: " + s[1] + "." : "."));
  }
  // PL-06 the view lives in the URL hash (tab + filters): a link opens the same view, Back / Forward walk the views. The URL wins over the
  // view kept in localStorage (a shared link must open what was shared).
  var HK = ["tab", "game", "group", "src", "build", "country", "days", "from", "to"];
  function writeHash(push) {
    var p = new URLSearchParams();
    HK.forEach(function (k) { var x = UI[k]; if ((k === "from" || k === "to") && UI.days !== "custom") return; if (x == null || x === "" || ((k === "src" || k === "country") && x === "all") || (k === "days" && x === "7")) return; p.set(k, x); });
    var h = "#" + p.toString(); if (h === location.hash) return;
    try { history[push ? "pushState" : "replaceState"](null, "", location.pathname + location.search + h); } catch (e) { }
  }
  function readHash() {
    if (!location.hash || location.hash.length < 2) return false;
    var p = new URLSearchParams(location.hash.slice(1)), tabs = [].map.call(document.querySelectorAll(".tabs button"), function (b) { return b.dataset.tab; });
    UI.tab = tabs.indexOf(p.get("tab")) >= 0 ? p.get("tab") : UI.tab; if (p.get("game")) UI.game = p.get("game");
    UI.group = GROUPN[p.get("group")] ? p.get("group") : ""; UI.src = p.get("src") || "all"; UI.build = p.get("build") || ""; UI.country = p.get("country") || "all";
    var d = p.get("days") || "7", f = p.get("from") || "", t = p.get("to") || "";
    if (d === "custom" && /^\d{4}-\d{2}-\d{2}$/.test(f) && /^\d{4}-\d{2}-\d{2}$/.test(t) && f <= t) { UI.days = "custom"; UI.from = f; UI.to = t; } else UI.days = d === "custom" || !$("fDays").querySelector('option[value="' + d.replace(/"/g, "") + '"]') ? "7" : d;
    return true;
  }
  addEventListener("popstate", function () {
    if (!API || !readHash()) return;
    if (![].some.call($("fGame").options, function (o) { return o.value === UI.game; })) UI.game = $("fGame").value;
    markTabs(); markFilters(); applyFilters(true, false);
  });
  function busy(on) { $("busy").hidden = !on; }
  // a manual Refresh also re-reads the lists; PL-09: and asks the server for fresh numbers (fresh=1), not its shared cache
  $("refresh").onclick = function () { FRESH = true; applyFilters(true, false).then(function () { FRESH = false; }, function () { FRESH = false; }); };
  Array.prototype.forEach.call(document.querySelectorAll(".tabs button"), function (b) { b.onclick = function () { show(b.dataset.tab); }; });
  // arrow keys / Home / End move between the report tabs (role=tab)
  document.querySelector(".tabs").addEventListener("keydown", function (e) {
    if (!/^(Arrow(Up|Down|Left|Right)|Home|End)$/.test(e.key)) return;
    var bs = [].slice.call(this.querySelectorAll("button")), i = bs.indexOf(document.activeElement); if (i < 0) return; e.preventDefault();
    var j = e.key === "Home" ? 0 : e.key === "End" ? bs.length - 1 : (i + (/Down|Right/.test(e.key) ? 1 : -1) + bs.length) % bs.length;
    bs[j].focus(); show(bs[j].dataset.tab);
  });
  var TITLE = { realtime: "Realtime", overview: "Dashboard", events: "Events", levels: "Levels funnel", behaviour: "Engagement", sessions: "Sessions", retention: "Retention",
    audience: "Audience", versions: "Releases", revenue: "Revenue", benchmarks: "Benchmarks", errors: "Errors" };
  // Firebase-style popovers (date range, Add filter): one open at a time, closed by Escape, an outside click or Done
  function pop(id, open) {
    ["datePop", "filterPop"].forEach(function (p) { var on = p === id && open; $(p).hidden = !on; var b = $(p === "datePop" ? "dateBtn" : "addFilter"); if (b) b.setAttribute("aria-expanded", on ? "true" : "false"); });
  }
  $("dateBtn").onclick = function () { pop("datePop", $("datePop").hidden); };
  $("addFilter").onclick = function () { pop("filterPop", $("filterPop").hidden); };
  $("filterDone").onclick = function () { pop("", false); };
  document.addEventListener("keydown", function (e) { if (e.key === "Escape") pop("", false); });
  document.addEventListener("pointerdown", function (e) { var t = e.target; if (!t.closest || t.closest(".pop, #dateBtn, #addFilter")) return; if (!$("datePop").hidden || !$("filterPop").hidden) pop("", false); });
  $("datePop").querySelector(".presets").innerHTML = [].map.call($("fDays").options, function (o) { return '<button type="button" class="preset" data-days="' + o.value + '">' + esc(o.textContent) + "</button>"; }).join("");
  $("datePop").addEventListener("click", function (e) { var b = e.target.closest && e.target.closest("[data-days]"); if (!b) return; var d = $("fDays"); d.value = b.dataset.days; d.dispatchEvent(new Event("change")); });
  var MON = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
  function dshort(d) { var p = d.split("-"); return MON[+p[1] - 1] + " " + (+p[2]); }
  function markTabs() {
    $("pageTitle").textContent = TITLE[UI.tab] || UI.tab; document.title = (TITLE[UI.tab] || "Analytics") + " - " + (UI.game || "Studio Analytics"); Array.prototype.forEach.call(document.querySelectorAll(".tabs button"), function (b) { var on = b.dataset.tab === UI.tab; b.setAttribute("aria-selected", on ? "true" : "false"); b.tabIndex = on ? 0 : -1; }); }

  function show(tab, push) {
    UI.tab = tab; saveUI(); clearInterval(replayTimer); markTabs(); markFilters(); writeHash(push !== false);
    swapView();
    refresh();
  }
  function key() { return [UI.tab, UI.game, UI.group, UI.src, UI.build, UI.days, UI.days === "custom" ? UI.from + ".." + UI.to : "", UI.country, UI.by, UI.sesf, UI.va, UI.vb, UI.tab === "overview" ? UI.metric : ""].join("|"); }
  var LAST_RT = null;
  // PL-05: the Source / Build / Country lists used to load only on a game change, so a new build or source never showed up until a reload.
  // Realtime (60 s): reload them only when its answer names a source / build the lists do not hold (no extra calls otherwise);
  // other tabs (10 min): reload with every auto refresh.
  function dimsStale(tab) {
    if (tab !== "realtime") return true;
    if (!LAST_RT) return false;
    return (LAST_RT.bySrc || []).some(function (x) { return DIMS.src.indexOf(x.k) < 0; }) || (LAST_RT.byBuild || []).some(function (x) { return DIMS.build.indexOf(x.k === "(none)" ? "" : x.k) < 0; });
  }
  var gen = 0;   // only the newest refresh may draw and re-arm the timer (two overlapping ones used to start two polling loops)
  // the auto timer: skipped while hidden (visible again = one refresh) and after IDLE_MS without input (banner + Resume)
  var nextAt = 0;   // when the next auto refresh is due (the header counts down to it; no extra calls)
  // PL-09: +-10 % so viewers who opened the page together do not ask the server in the same second forever
  function arm(tab) { clearTimeout(timer); var ms = Math.round((tab === "realtime" ? REFRESH_FAST : REFRESH_SLOW) * (0.9 + Math.random() * 0.2)); nextAt = Date.now() + ms; timer = setTimeout(auto, ms); }
  function auto() {
    nextAt = 0;
    if (document.hidden) return;   // visibilitychange restarts it
    if (Date.now() - lastInput > IDLE_MS) { paused = true; $("paused").hidden = false; return; }
    // PL-09: Realtime named a source / build the lists lack -> read the lists fresh (the cached ones are what lacks it)
    if (dimsStale(UI.tab)) { var k0 = key(), fr = UI.tab === "realtime"; if (fr) FRESH = true; loadDims().then(function () { if (fr) FRESH = false; syncControls(); saveUI(); writeHash(false); if (key() !== k0) swapView(); refresh(); }); return; }
    refresh();
  }
  // PL-06 live status, local clock only: "Updated hh:mm - next in N s", and Realtime's "last event" age keeps counting between the 60 s calls
  var rtGot = 0, rtAge = null;
  setInterval(function () {
    if (!lastOk || !API) return;
    var t = "Updated " + hhmm(lastOk) + (paused ? " - auto-refresh paused" : nextAt > Date.now() && !document.hidden ? " - next in " + secs(Math.ceil((nextAt - Date.now()) / 1000)) : "");
    if ($("upd").textContent !== t) $("upd").textContent = t;
    var el = UI.tab === "realtime" && rtAge != null && document.querySelector('#view [data-v="realtime.lastEventAgeS"]');
    if (el) el.textContent = secs(rtAge + Math.round((Date.now() - rtGot) / 1000));
  }, 1000);
  function wake() { lastInput = Date.now(); if (paused) { paused = false; $("paused").hidden = true; if (API) refresh(); } }
  ["pointerdown", "keydown", "wheel", "touchstart"].forEach(function (t) { addEventListener(t, wake, { passive: true, capture: true }); });
  async function refresh() {
    clearTimeout(timer); nextAt = 0; var my = ++gen; STALE_AT = 0;
    if (!UI.game) { busy(false); $("view").innerHTML = '<div class="empty">No game sends live data yet. Register one in Telegram: /register &lt;Game&gt;.</div>'; return; }
    busy(true);
    var k = key(), tab = UI.tab;
    try {
      SPECS = []; var html = await RENDER[tab](), specs = SPECS;
      if (my !== gen || k !== key()) return;
      (charts[k] || []).forEach(function (id) { delete SPECMAP[id]; });
      cache[k] = html; charts[k] = specs; $("view").innerHTML = html; drawCharts(specs); bindView(tab);
      lastOk = Date.now(); $("upd").textContent = "Updated " + hhmm(lastOk);
      // PL-09: the server was busy and gave its last good numbers: say so (they are real, only older)
      if (STALE_AT) { $("stale").hidden = false; $("stale").textContent = "The analytics server is busy - showing its numbers from " + hhmm(STALE_AT) + "; they update by themselves."; }
      else $("stale").hidden = true;
    } catch (e) {
      $("stale").hidden = false; $("stale").textContent = lastOk ? "Cannot reach the analytics server - showing numbers from " + hhmm(lastOk) + " (stale since then)." : "Cannot reach the analytics server: " + e.message;
      if (cache[k]) { $("view").innerHTML = cache[k]; drawCharts(charts[k]); bindView(tab); }
    } finally {
      if (my === gen) { arm(tab); busy(false); }
    }
  }

  // ---------- charts (inline SVG, single axis, thin marks, hover tooltip on every mark) ----------
  function niceMax(m) { var raw = Math.max(1, m) / 4, p = Math.pow(10, Math.floor(Math.log10(raw))), f = raw / p, st = Math.max(1, (f <= 1 ? 1 : f <= 2 ? 2 : f <= 5 ? 5 : 10) * p); return st * 4; }
  // a chart is found by its own id, never by its place in a shared list: two renders in flight (a filter change during a refresh) used to
  // push into one list, and the drawn view showed another view's charts
  function placeholder(draw) { var id = "c" + (++specN); SPECMAP[id] = draw; SPECS.push(id); return '<div class="chartbox" data-c="' + id + '"></div>'; }
  function drawCharts(specs, root) {
    Array.prototype.forEach.call((root || document).querySelectorAll(".chartbox"), function (box) {
      var f = SPECMAP[box.dataset.c]; if (!f) return;
      box.innerHTML = f(Math.max(200, box.clientWidth || 300));
      var ms = box.querySelector("svg.map"); if (ms) mapApply(ms);   // button states + zoom class for the kept view
    });
  }
  // PL-04 world map: Natural Earth land (world.js, Mercator) + one dot per city, area by players, a surface ring, a hit circle bigger than the dot
  function mapChart(points) { return placeholder(function (W) { return drawMap(points, W); }); }
  // Zoom + pan (owner 2026-12-02 "should be zoomable and interactive"): wheel / pinch / double-click / buttons zoom around the pointer, drag pans,
  // a dot click filters the page by its country. The view (zoom, centre) lives here, so the 60 s refresh redraws at the same place.
  var MAPV = { z: 1, cx: null, cy: null }, MAP_ZMAX = 12;
  function mapGeo() { return window.PLWorld || { w: 1000, h: 587, d: "", proj: function (lon, lat) { return [(lon + 180) / 360 * 1000, (90 - lat) / 180 * 587]; } }; }
  function mapBox(W, H) {   // the visible map rect for the current zoom, with the svg's own aspect, kept inside the world
    var M = mapGeo(), a = H / W, w0 = Math.min(M.w, M.h / a), w = w0 / MAPV.z, h = w * a;
    if (MAPV.cx == null) { MAPV.cx = M.w / 2; MAPV.cy = M.h / 2; }
    MAPV.cx = Math.max(w / 2, Math.min(M.w - w / 2, MAPV.cx)); MAPV.cy = h >= M.h ? M.h / 2 : Math.max(h / 2, Math.min(M.h - h / 2, MAPV.cy));
    return { x: MAPV.cx - w / 2, y: MAPV.cy - h / 2, w: w, h: h, k: W / w };
  }
  function drawMap(points, W) {
    var M = mapGeo(), H = Math.round(Math.min(W * M.h / M.w, 460)), b = mapBox(W, H), max = Math.max.apply(null, points.map(function (p) { return p.n; }).concat([1]));
    var s = '<div class="mapwrap"><svg class="chart map" width="' + W + '" height="' + H + '" viewBox="' + [b.x, b.y, b.w, b.h].map(function (x) { return x.toFixed(2); }).join(" ") + '" preserveAspectRatio="xMidYMid meet" role="img" aria-label="World map of players in the last 30 minutes: ' + points.length + ' cities. Scroll or pinch to zoom, drag to move, click a dot to filter by its country.">' +
      '<rect class="sea" x="-1000" y="-1000" width="' + (M.w + 2000) + '" height="' + (M.h + 2000) + '"/><path class="land" d="' + M.d + '"/>';
    points.slice().sort(function (a, b) { return b.n - a.n; }).forEach(function (p) {   // big dots first, small ones stay visible on top
      var xy = M.proj(p.lon, p.lat), px = 4 + 12 * Math.sqrt(p.n / max);   // dot size in screen px, the same at every zoom
      s += '<circle class="dot" data-px="' + px.toFixed(1) + '" cx="' + xy[0].toFixed(1) + '" cy="' + xy[1].toFixed(1) + '" r="' + (px / b.k).toFixed(3) + '" stroke-width="' + (2 / b.k).toFixed(3) + '"/>' +
        '<circle class="hit" data-px="' + (px + 6).toFixed(1) + '" data-c="' + esc(p.c) + '" data-city="' + esc((p.city || "?") + ", " + p.c) + '" cx="' + xy[0].toFixed(1) + '" cy="' + xy[1].toFixed(1) + '" r="' + ((px + 6) / b.k).toFixed(3) + '" data-tip="' + esc((p.city || "Unknown city") + ", " + p.c + "\nPlayers: " + n(p.n) + "\nClick: show only " + p.c) + '"/>';
    });
    return s + '</svg><div class="mapctl" role="group" aria-label="Map zoom"><button type="button" class="ghost" data-mapzoom="in">Zoom in</button><button type="button" class="ghost" data-mapzoom="out">Zoom out</button><button type="button" class="ghost" data-mapzoom="reset">Reset</button></div></div>';
  }
  function mapApply(svg) {   // zoom / pan without a redraw: move the viewBox, keep dot sizes in screen px
    var W = +svg.getAttribute("width"), H = +svg.getAttribute("height"), b = mapBox(W, H);
    svg.setAttribute("viewBox", [b.x, b.y, b.w, b.h].map(function (x) { return x.toFixed(2); }).join(" "));
    Array.prototype.forEach.call(svg.querySelectorAll("circle"), function (c) { c.setAttribute("r", (+c.dataset.px / b.k).toFixed(3)); if (c.classList.contains("dot")) c.setAttribute("stroke-width", (2 / b.k).toFixed(3)); });
    svg.classList.toggle("zoomed", MAPV.z > 1.001);
    var w = svg.parentNode; w.querySelector('[data-mapzoom=in]').disabled = MAPV.z >= MAP_ZMAX; w.querySelector('[data-mapzoom=out]').disabled = w.querySelector('[data-mapzoom=reset]').disabled = MAPV.z <= 1.001;
  }
  function mapPoint(svg, clientX, clientY) { var r = svg.getBoundingClientRect(), W = +svg.getAttribute("width"), H = +svg.getAttribute("height"), b = mapBox(W, H); return [b.x + (clientX - r.left) / b.k, b.y + (clientY - r.top) / b.k]; }
  function mapZoom(svg, f, clientX, clientY) {   // the map point under the pointer stays under it
    var z = Math.max(1, Math.min(MAP_ZMAX, MAPV.z * f)); if (z === MAPV.z) return;
    var r = svg.getBoundingClientRect(), p = clientX == null ? [MAPV.cx, MAPV.cy] : mapPoint(svg, clientX, clientY), g = MAPV.z / z;
    MAPV.cx = p[0] + (MAPV.cx - p[0]) * g; MAPV.cy = p[1] + (MAPV.cy - p[1]) * g; MAPV.z = z; mapApply(svg);
  }
  (function () {
    var drag = null, pts = {};
    var svgOf = function (e) { return e.target && e.target.closest && e.target.closest("svg.map"); };
    document.addEventListener("wheel", function (e) { var s = svgOf(e); if (!s) return; e.preventDefault(); mapZoom(s, e.deltaY < 0 ? 1.25 : 0.8, e.clientX, e.clientY); }, { passive: false });
    document.addEventListener("dblclick", function (e) { var s = svgOf(e); if (s) { e.preventDefault(); mapZoom(s, 2, e.clientX, e.clientY); } });
    document.addEventListener("click", function (e) {
      var bt = e.target.closest && e.target.closest("[data-mapzoom]"); if (!bt) return;
      var s = bt.closest(".mapwrap").querySelector("svg.map"), a = bt.dataset.mapzoom;
      if (a === "reset") { MAPV.z = 1; MAPV.cx = MAPV.cy = null; mapApply(s); } else mapZoom(s, a === "in" ? 2 : 0.5);
    });
    document.addEventListener("pointerdown", function (e) {
      var s = svgOf(e); if (!s) return; pts[e.pointerId] = [e.clientX, e.clientY];
      drag = { s: s, x: e.clientX, y: e.clientY, cx: MAPV.cx, cy: MAPV.cy, moved: false, hit: e.target.classList.contains("hit") ? e.target : null, pinch: null };
      var ids = Object.keys(pts); if (ids.length === 2) { var a = pts[ids[0]], b = pts[ids[1]]; drag.pinch = { d: Math.hypot(a[0] - b[0], a[1] - b[1]), z: MAPV.z }; }
    });
    document.addEventListener("pointermove", function (e) {
      if (!drag || !pts[e.pointerId]) return; pts[e.pointerId] = [e.clientX, e.clientY];
      var ids = Object.keys(pts);
      if (drag.pinch && ids.length === 2) { var a = pts[ids[0]], b = pts[ids[1]], d = Math.hypot(a[0] - b[0], a[1] - b[1]); drag.moved = true; mapZoom(drag.s, drag.pinch.z * d / drag.pinch.d / MAPV.z, (a[0] + b[0]) / 2, (a[1] + b[1]) / 2); return; }
      var dx = e.clientX - drag.x, dy = e.clientY - drag.y; if (Math.abs(dx) + Math.abs(dy) > 4) drag.moved = true;
      if (drag.moved && MAPV.z > 1.001) { var k = mapBox(+drag.s.getAttribute("width"), +drag.s.getAttribute("height")).k; MAPV.cx = drag.cx - dx / k; MAPV.cy = drag.cy - dy / k; mapApply(drag.s); }
    });
    var up = function (e) {
      delete pts[e.pointerId]; if (!drag) return;
      if (!drag.moved && drag.hit && e.type === "pointerup" && drag.hit.dataset.c) {   // a click on a dot = filter by its country
        var c = drag.hit.dataset.c, sel = $("fCountry");
        if (![].some.call(sel.options, function (o) { return o.value === c; })) { var o = document.createElement("option"); o.textContent = c; sel.appendChild(o); }
        sel.value = c; sel.dispatchEvent(new Event("change"));
      }
      if (!Object.keys(pts).length) drag = null;
    };
    document.addEventListener("pointerup", up); document.addEventListener("pointercancel", up);
  })();
  function barChart(items, opt) { return placeholder(function (W) { return drawBar(items, opt, W); }); }
  function lineChart(xs, series, opt) { return placeholder(function (W) { return drawLine(xs, series, opt, W); }); }
  function drawBar(items, opt, W) {
    var H = opt && opt.h || 180, L = 36, B = 22, T = 8, max = niceMax(Math.max.apply(null, items.map(function (i) { return i.value; }).concat([0])));
    var bw = (W - L) / Math.max(1, items.length), s = '<svg class="chart" width="' + W + '" height="' + H + '" role="img" aria-label="' + esc(opt && opt.aria || "bar chart") + '">';
    for (var g = 0; g <= 4; g++) { var y = T + (H - T - B) * (1 - g / 4); s += '<line class="gridl" x1="' + L + '" x2="' + W + '" y1="' + y + '" y2="' + y + '"/><text class="axis" x="' + (L - 6) + '" y="' + (y + 4) + '" text-anchor="end">' + n(Math.round(max * g / 4)) + "</text>"; }
    var every = Math.ceil(items.length / Math.max(1, Math.floor((W - L) / 46)));
    items.forEach(function (it, i) {
      var h = (H - T - B) * it.value / max, w = Math.min(56, Math.max(1, bw - Math.min(4, bw * 0.3))), x = L + i * bw + (bw - w) / 2, y = H - B - h, r = Math.min(4, w / 2, h);
      if (h > 0) s += '<path fill="' + (it.color || "var(--series-1)") + '" d="M' + x + "," + (H - B) + "V" + (y + r) + "Q" + x + "," + y + " " + (x + r) + "," + y + "H" + (x + w - r) + "Q" + (x + w) + "," + y + " " + (x + w) + "," + (y + r) + "V" + (H - B) + 'Z"/>';
      s += '<rect class="hit" x="' + (L + i * bw) + '" y="' + T + '" width="' + bw + '" height="' + (H - T - B) + '" data-tip="' + esc(it.tip || it.label + ": " + n(it.value)) + '"/>';
      if (i % every === 0) s += '<text class="axis" x="' + (L + i * bw + bw / 2) + '" y="' + (H - 6) + '" text-anchor="middle">' + esc(it.label) + "</text>";
    });
    return s + "</svg>";
  }
  function drawLine(xs, series, opt, W) {
    var H = 200, L = 40, B = 22, T = 10, all = [0];
    series.forEach(function (s) { all = all.concat(s.values); });
    var max = niceMax(Math.max.apply(null, all)), step = (W - L) / Math.max(1, xs.length - 1), X = function (i) { return xs.length === 1 ? L + (W - L) / 2 : L + i * step; }, Y = function (val) { return T + (H - T - B) * (1 - val / max); };
    var s = '<svg class="chart" width="' + W + '" height="' + H + '" role="img" aria-label="' + esc(opt.aria) + '">';
    for (var g = 0; g <= 4; g++) { var y = Y(max * g / 4); s += '<line class="gridl" x1="' + L + '" x2="' + W + '" y1="' + y + '" y2="' + y + '"/><text class="axis" x="' + (L - 6) + '" y="' + (y + 4) + '" text-anchor="end">' + n(Math.round(max * g / 4)) + "</text>"; }
    series.forEach(function (se, si) {   // PL-06: series 2+ dashed, so a line under an equal one stays visible
      s += '<polyline fill="none" stroke="' + se.color + '" stroke-width="' + (se.dash ? 2 : 2.5) + '" stroke-linejoin="round" stroke-linecap="round"' + (se.dash ? ' stroke-dasharray="5 4" opacity=".8"' : "") + ' points="' + se.values.map(function (val, i) { return X(i) + "," + Y(val); }).join(" ") + '"/>';
      if (xs.length <= 31 && !se.dash) se.values.forEach(function (val, i) { s += '<circle cx="' + X(i) + '" cy="' + Y(val) + '" r="3.5" fill="' + se.color + '" stroke="var(--surface-1)" stroke-width="1.5"/>'; });
    });
    var every = Math.ceil(xs.length / Math.max(1, Math.floor((W - L) / 60))), hw = xs.length > 1 ? step : W - L;
    xs.forEach(function (x, i) {
      var tip = x + series.map(function (se) { return "\n" + se.name + (se.dates ? " (" + se.dates[i] + ")" : "") + ": " + (se.fmt || n)(se.values[i]); }).join("");
      // PL-06: hover rects clamped to the plot (the last one stuck out half its width past the card, gate "nothing off screen")
      var x0 = Math.max(L, X(i) - hw / 2), x1 = Math.min(W, X(i) + hw / 2);
      s += '<rect class="hit" x="' + x0 + '" y="' + T + '" width="' + Math.max(1, x1 - x0) + '" height="' + (H - T - B) + '" data-tip="' + esc(tip) + '"/>';
      if ((i % every === 0 && (i === xs.length - 1 || xs.length - 1 - i >= Math.max(1, every * 0.6))) || i === xs.length - 1) s += '<text class="axis" x="' + X(i) + '" y="' + (H - 6) + '" text-anchor="' + (i === xs.length - 1 && xs.length > 1 ? "end" : i === 0 && xs.length > 1 ? "start" : "middle") + '">' + esc(x.slice(5)) + "</text>";
    });
    return s + "</svg>";
  }
  function legend(series) { return '<div class="legend">' + series.map(function (s) { return '<span><i class="' + (s.dash ? "dash" : "") + '" style="' + (s.dash ? "border-color:" : "background:") + s.color + '"></i>' + esc(s.name) + "</span>"; }).join("") + "</div>"; }
  var tblN = 0;
  var TABLE_SEARCH_MIN_ROWS = 15;
  function table(head, rows, name, ps) {
    var id = "t" + (++tblN), nm = esc(name || "table"); ps = ps == null ? 10 : ps;
    return '<div class="tblhead">' + (rows.length > TABLE_SEARCH_MIN_ROWS ? '<input type="search" class="tsearch" data-for="' + id + '" placeholder="Search ' + rows.length + ' rows" aria-label="Search this table">' : "") +
      '<button type="button" class="ghost csv" data-csv="' + id + '" data-name="' + nm + '">CSV</button></div><div class="scroll"><table class="tbl" id="' + id + '" data-name="' + nm + '" data-ps="' + ps + '"><thead><tr>' +
      head.map(function (h) { var t = typeof h === "string" ? h : h.t; return "<th" + (h.num ? ' class="num"' : "") + (t ? ' aria-sort="none"><button type="button" class="sortb">' + esc(t) + "</button>" : ">") + "</th>"; }).join("") + "</tr></thead><tbody>" + rows.join("") + "</tbody></table></div>" + (ps && rows.length > ps ? '<div class="pager" data-for="' + id + '"></div>' : "");
  }
  var PAGE = {};
  function paginate(t) {
    var ps = +t.dataset.ps || 0, pg = document.querySelector('.pager[data-for="' + t.id + '"]'); if (!ps || !pg || !t.tBodies[0]) return;
    var all = [].slice.call(t.tBodies[0].rows), rows = all.filter(function (r) { return !r.hidden; }), pages = Math.max(1, Math.ceil(rows.length / ps)), p = Math.min(PAGE[t.dataset.name] || 0, pages - 1);
    PAGE[t.dataset.name] = p; all.forEach(function (r) { r.classList.remove("pgh"); }); rows.forEach(function (r, i) { if (i < p * ps || i >= (p + 1) * ps) r.classList.add("pgh"); });
    pg.innerHTML = rows.length > ps ? "<span>" + (p * ps + 1) + "-" + Math.min(rows.length, (p + 1) * ps) + " of " + rows.length + '</span><button type="button" class="pgb prev" data-pg="-1" data-t="' + t.id + '" aria-label="Previous page"' + (p ? "" : " disabled") + '></button><button type="button" class="pgb next" data-pg="1" data-t="' + t.id + '" aria-label="Next page"' + (p < pages - 1 ? "" : " disabled") + "></button>" : "";
  }
  document.addEventListener("click", function (e) { var b = e.target.closest && e.target.closest("[data-pg]"); if (!b) return; var t = document.getElementById(b.dataset.t); if (!t) return; PAGE[t.dataset.name] = (PAGE[t.dataset.name] || 0) + +b.dataset.pg; paginate(t); });
  // PL-06 sort: numbers as numbers ("1,234", "12.5%", "$0.01", "L7", "9 m 44 s"), "-" last; kept per table name across refreshes
  var SORT = {}, SEARCH = {};
  function cellKey(td) {
    var nm = td && td.querySelector(".nm"), t = (nm || td ? (nm || td).textContent : "").replace(/\s+/g, " ").trim(), m; if (t === "" || t === "-" || t === "\u2026") return null;
    if ((m = /^L?(-?[\d,]*\.?\d+) ?(%|s)?$/.exec(t.replace(/^\$/, "")))) return parseFloat(m[1].replace(/,/g, ""));
    if (/^(\d+ h ?)?(\d+ m ?)?(\d+ s)?$/.test(t)) { var sec = 0; t.replace(/(\d+) (h|m|s)/g, function (_, x, u) { sec += +x * (u === "h" ? 3600 : u === "m" ? 60 : 1); }); return sec; }
    return t.toLowerCase();
  }
  function sortTable(tbl, col, dir) {
    var tb = tbl.tBodies[0]; if (!tb || !tbl.tHead) return;
    var rows = [].slice.call(tb.rows), pin = rows.filter(function (r) { return r.dataset.pin; }), rest = rows.filter(function (r) { return !r.dataset.pin; });
    rest.sort(function (a, b) { var x = cellKey(a.cells[col]), y = cellKey(b.cells[col]); if (x === y) return 0; if (x == null) return 1; if (y == null) return -1;
      return (typeof x === typeof y ? (x < y ? -1 : 1) : typeof x === "number" ? -1 : 1) * dir; });
    pin.concat(rest).forEach(function (r) { tb.appendChild(r); }); PAGE[tbl.dataset.name] = 0; paginate(tbl);
    [].forEach.call(tbl.tHead.rows[0].cells, function (th, i) { if (th.hasAttribute("aria-sort")) th.setAttribute("aria-sort", i === col ? (dir > 0 ? "ascending" : "descending") : "none"); });
  }
  function searchTable(tbl, text) { var w = String(text || "").toLowerCase().trim(); [].forEach.call(tbl.tBodies[0] ? tbl.tBodies[0].rows : [], function (r) { r.hidden = !!w && r.textContent.toLowerCase().indexOf(w) < 0 && !r.dataset.pin; }); PAGE[tbl.dataset.name] = 0; paginate(tbl); }
  function tablesApply(root) {   // the kept sort / search of each table, after every draw
    [].forEach.call((root || $("view")).querySelectorAll("table.tbl[data-name]"), function (t) {
      var nm = t.dataset.name; if (SORT[nm]) sortTable(t, SORT[nm][0], SORT[nm][1]);
      if (SEARCH[nm]) { searchTable(t, SEARCH[nm]); var i = document.querySelector('.tsearch[data-for="' + t.id + '"]'); if (i) i.value = SEARCH[nm]; }
      paginate(t); });
  }
  document.addEventListener("click", function (e) {
    var b = e.target.closest && e.target.closest("th > button.sortb"); if (!b) return;
    var th = b.parentNode, tbl = th.closest("table"), col = [].indexOf.call(th.parentNode.cells, th), cur = th.getAttribute("aria-sort");
    var dir = cur === "ascending" ? -1 : cur === "descending" ? 1 : th.classList.contains("num") ? -1 : 1;   // numbers start biggest first
    SORT[tbl.dataset.name] = [col, dir]; sortTable(tbl, col, dir);
  });
  document.addEventListener("input", function (e) {
    if (!e.target.classList || !e.target.classList.contains("tsearch")) return;
    var t = document.getElementById(e.target.dataset.for); if (!t) return; SEARCH[t.dataset.name] = e.target.value; searchTable(t, e.target.value);
  });
  function kv(rows, name) { return table([{ t: "Metric" }, { t: "Value", num: 1 }], rows.map(function (r) { return "<tr><td>" + esc(r[0]) + '</td><td class="num">' + r[1] + "</td></tr>"; }), name); }
  function empty(t) { return '<div class="empty">' + esc(t) + "</div>"; }
  function tile(label, keyv, text, extra) { return '<div class="tile"><div class="k">' + esc(label) + '</div><div class="v">' + v(keyv, text) + "</div>" + (extra || "") + "</div>"; }
  function card(title, body, wide, titleHtml) { return '<div class="card' + (wide ? " wide" : "") + '">' + (title ? "<h3>" + (titleHtml ? title : esc(title)) + "</h3>" : "") + body + "</div>"; }

  // ---------- PL-10 cohort table, the FreePlay report's method and layout (core/reports_roas.mjs) ----------
  // The CPI is typed on the page and lives only until the page is closed (owner 2026-12-23: "да не хранить"): cost = CPI x installs.
  var ROAS_ALWAYS_SHOWN_DAYS = 7, ROAS_CPI = {}, ROAS_REPORTS = {};
  function typedCpi() { return ROAS_CPI[UI.game] || (ROAS_CPI[UI.game] = { all: "", days: {} }); }
  // roas-model:start (test/roas_gate.mjs runs this block on FreePlay's own cohorts)
  function parseCpi(text) { var value = parseFloat(String(text == null ? "" : text).replace(",", ".")); return value > 0 ? value : null; }
  function roasModel(report, typed, moneyKey) {
    var percent = function (part, whole) { return part == null || !(whole > 0) ? null : 100 * part / whole; };
    var rows = report.rows.map(function (cohort) {
      var cpi = parseCpi(typed.days[cohort.cohort]) || parseCpi(typed.all);
      var cost = cpi ? cpi * cohort.players : cohort.cost, cells = {};
      report.days.forEach(function (depth) {
        var item = cohort.d[depth];
        cells[depth] = item ? { usd: item[moneyKey], cost: cost, roas: percent(item[moneyKey], cost), returned: item.returned, installs: cohort.players, ret: item.retentionPct } : null;
      });
      return { cohort: cohort.cohort, installs: cohort.players, cpi: cpi, cost: cost, cells: cells };
    });
    var add = function (cells, field) { return cells.reduce(function (sum, cell) { return sum + (cell[field] || 0); }, 0); };
    var totals = {};
    report.days.forEach(function (depth) {   // only finished days; ROAS only over the dates with a cost
      var finished = rows.map(function (cohort) { return cohort.cells[depth]; }).filter(Boolean), paid = finished.filter(function (cell) { return cell.cost > 0; });
      var splitKnown = paid.length > 0 && paid.every(function (cell) { return cell.usd != null; });
      var usd = splitKnown ? add(paid, "usd") : null, cost = add(paid, "cost"), returned = add(finished, "returned"), installs = add(finished, "installs");
      totals[depth] = { dates: finished.length, usd: usd, cost: cost, roas: percent(usd, cost), returned: returned, installs: installs, ret: depth ? percent(returned, installs) : null };
    });
    return { rows: rows, totals: totals, cost: add(rows, "cost") };
  }
  // roas-model:end
  function roasCard(report) {
    var metric = UI.roasMetric === "ret" ? "ret" : "roas", showRetention = metric === "ret", withIap = !!UI.roasIap, typed = typedCpi();
    var model = roasModel(report, typed, withIap ? "totalUsd" : "adsUsd");
    var usd = function (value) { return value == null ? "-" : "$" + value.toFixed(2); };
    var share = function (value) { return value == null ? "-" : value.toFixed(1) + "%"; };
    var days = report.days.filter(function (depth) { return depth >= 1 && (depth <= ROAS_ALWAYS_SHOWN_DAYS || model.totals[depth].dates > 0); });
    var how = function (label, depth, cell) {   // the numerator and the denominator of a cell, as in FreePlay's table
      var value = label + ", D" + depth + ": " + share(cell[metric]) + " = ";
      return showRetention ? value + n(cell.returned) + " returned of " + n(cell.installs) + " installs" : value + usd(cell.usd) + " revenue D0-D" + depth + " / " + usd(cell.cost) + " cost";
    };
    var button = function (label, depth, cell, inner) { return '<button type="button" class="roas-cell" data-how="' + esc(how(label, depth, cell)) + '">' + inner + "</button>"; };
    var cpiInput = function (day, value, hint, label) {
      return '<input class="roas-cpi" data-cpi="' + day + '" inputmode="decimal" autocomplete="off" aria-label="' + esc(label) + '" placeholder="' + esc(hint) + '" value="' + esc(value || "") + '">';
    };
    var rows = model.rows.map(function (cohort) {
      var cells = days.map(function (depth) {
        var cell = cohort.cells[depth], value = cell && cell[metric];
        if (value == null) return '<td class="cell muted" title="' + (cell ? "type a CPI for this date" : "this day is not over yet (UTC)") + '">–</td>';
        var strength = Math.min(0.35, value / (showRetention ? 100 : 250) * 0.45);
        return '<td class="cell" style="background:rgba(var(--seq-rgb),' + strength.toFixed(3) + ')">' + button(cohort.cohort, depth, cell, share(value)) + "</td>";
      }).join("");
      var money = showRetention ? "" : '<td class="num roas-cpi-cell">' + cpiInput(cohort.cohort, typed.days[cohort.cohort], typed.all || "CPI", "CPI " + cohort.cohort) + '</td><td class="num">' + usd(cohort.cost) + "</td>";
      return '<tr data-cohort="' + esc(cohort.cohort) + '"><td>' + esc(cohort.cohort) + '</td><td class="num">' + n(cohort.installs) + "</td>" + money + cells + "</tr>";
    });
    var totals = days.map(function (depth) {
      var total = model.totals[depth], text = v("roas.D" + depth, share(total[metric]));
      return '<td class="cell"><b>' + (total[metric] == null ? text : button("Weighted total", depth, total, text)) + "</b></td>";
    }).join("");
    rows.push('<tr data-pin="1" data-cohort="total"><td><b>Weighted total</b></td><td class="num"><b>' + n(report.players) + "</b></td>" +
      (showRetention ? "" : '<td></td><td class="num"><b>' + (model.cost ? usd(model.cost) : "-") + "</b></td>") + totals + "</tr>");
    var controls = '<div class="filters"><label>Metric <select id="roasMetric"><option value="roas">ROAS</option><option value="ret"' + (showRetention ? " selected" : "") + ">Retention</option></select></label>" +
      (showRetention ? "" : "<label>CPI for all dates, $ " + cpiInput("all", typed.all, "0.16", "CPI for all dates, $") + "</label>" +
      '<label class="roas-iap"><input type="checkbox" id="roasIap"' + (withIap ? " checked" : "") + "> With IAP</label>") + "</div>";
    var hint = showRetention ? "" : '<p class="muted">Cost = CPI x installs. Type one CPI for all dates, or a CPI in the row of a date. It is not saved.</p>';
    if (report.buildIgnored) hint += '<p class="muted">The Build filter does not apply here: cohort revenue is not stored per build.</p>';
    var head = [{ t: "Cohort" }, { t: "Installs", num: 1 }].concat(showRetention ? [] : [{ t: "CPI, $", num: 1 }, { t: "Cost", num: 1 }], days.map(function (depth) { return { t: "D" + depth }; }));
    return card("ROAS and retention by install date (" + report.from + " .. " + report.to + ")", controls + hint + table(head, rows, "roas_cohorts", 0) +
      '<p id="roasHow" aria-live="polite">Tap a cell to see its numerator and denominator.</p><p class="muted">– = the day is not over yet or has no CPI. ' + esc(report.note) + "</p>", true);
  }
  function bindRoasCells() {
    [].forEach.call(document.querySelectorAll(".roas-cell"), function (button) { button.onclick = function () { $("roasHow").textContent = button.dataset.how; }; });
  }
  /** a new CPI: only the numbers are drawn again, the inputs stay, so the typing is never interrupted */
  function recalcRoas() {
    var report = ROAS_REPORTS[key()], fresh = document.createElement("div"); if (!report) return;
    fresh.innerHTML = roasCard(report);
    [].forEach.call(document.querySelectorAll("#view tr[data-cohort]"), function (row) {
      var next = fresh.querySelector('tr[data-cohort="' + row.dataset.cohort + '"]'); if (!next || next.cells.length !== row.cells.length) return;
      [].slice.call(next.cells).forEach(function (cell, column) { if (!cell.querySelector(".roas-cpi")) row.cells[column].replaceWith(cell); });
    });
    [].forEach.call(document.querySelectorAll("#view .roas-cpi"), function (input) {
      var typed = typedCpi(), day = input.dataset.cpi, value = day === "all" ? typed.all : typed.days[day] || "";
      if (input !== document.activeElement) input.value = value;
      if (day !== "all") input.placeholder = typed.all || "CPI";
    });
    $("roasHow").textContent = "Tap a cell to see its numerator and denominator."; bindRoasCells();
  }
  function bindRoas() {
    $("roasMetric").onchange = function () { UI.roasMetric = this.value; saveUI(); refresh(); };
    if ($("roasIap")) $("roasIap").onchange = function () { UI.roasIap = this.checked; saveUI(); refresh(); };
    [].forEach.call(document.querySelectorAll("#view .roas-cpi"), function (input) {
      input.oninput = function () { if (input.dataset.cpi === "all") typedCpi().all = input.value.trim(); else typedCpi().days[input.dataset.cpi] = input.value.trim(); recalcRoas(); };
    });
    recalcRoas();
  }

  // ---------- reports ----------
  var RENDER = {
    realtime: async function () {
      // PL-04 Firebase-like Realtime: KPIs + per-minute bars beside a world map of players, then the last-30-minute breakdowns
      var r = await q("realtime", params({ from: null, to: null })), now = Date.now(); LAST_RT = r; rtAge = r.lastEventAgeS; rtGot = now;
      var bars = r.bars.map(function (b) { var ago = Math.max(0, Math.round((now - b.t) / 60000)); return { label: ago ? "-" + ago + " min" : "now", value: b.users, tip: hhmm(b.t) + "\nPlayers: " + b.users }; });
      var none = "No users in the last 30 minutes.";
      // Firebase realtime cards: name with a share bar under it, the count, top 5 then "1-5 of N" pages
      var share = function (name, x, tot) { return '<div class="nm">' + esc(name) + '</div><div class="shr"><i style="width:' + (tot ? Math.max(2, 100 * x / tot).toFixed(1) : 0) + '%"></i></div>'; };
      var kt = function (title, list, head, pre, name) { var tot = r.users30 || (list || []).reduce(function (a, x) { return a + x.n; }, 0);
        return card(title, list && list.length ? table([{ t: head }, { t: "Users", num: 1 }], list.map(function (x) { return "<tr><td>" + share(x.k, x.n, tot) + '</td><td class="num">' + v(pre + x.k, n(x.n)) + "</td></tr>"; }), name, 5) : empty(none)); };
      var cities = (r.points || []).map(function (p) { return { k: (p.city || "?") + ", " + p.c, n: p.n }; });
      var overviewCard = card("", '<div class="rt"><div class="rt-kpi"><div class="rt-label">Users in last 30 minutes</div><div class="hero">' + v("realtime.users30", n(r.users30)) + "</div>" +
          '<div class="rt-sub"><span>Last 5 min <b>' + v("realtime.users5", n(r.users5)) + '</b></span><span>New users <b>' + v("realtime.new30", n(r.new30)) + "</b></span></div>" +
          '<div class="rt-label">Users per minute</div>' + barChart(bars, { aria: "Users per minute, last 30 minutes", h: 120 }) + '<p class="muted">Last event ' + v("realtime.lastEventAgeS", r.lastEventAgeS == null ? "never" : secs(r.lastEventAgeS)) + " ago</p></div>" +
          '<div class="rt-map">' + mapChart(r.points || []) + '<p class="muted">Each dot is a city (about 10 km); its size is the number of players there now. Location comes from the network, never from the game.</p></div></div>', true);
      return '<div class="grid">' + overviewCard +
        kt("Users by country", (r.countries || []).map(function (c) { return { k: c.c, n: c.n }; }), "Country", "realtime.country.", "realtime_countries") +
        kt("Users by city", cities, "City", "realtime.city.", "realtime_cities") +
        kt("Users by source", r.bySrc, "Source", "realtime.src.", "realtime_sources") +
        kt("Users by screen now", r.screens, "Screen", "realtime.sc.", "realtime_screens") +
        kt("Users by build", r.byBuild, "Build", "realtime.build.", "realtime_builds") +
        kt("Users by OS", r.byOs, "OS", "realtime.os.", "realtime_os") +
        (function (ev) { var tot = ev.reduce(function (a, e) { return a + e.c; }, 0);
          return card("Event count by event name, last 30 min", ev.length ? table([{ t: "Event name" }, { t: "Count", num: 1 }], ev.map(function (e) { return "<tr><td>" + share(e.n, e.c, tot) + '</td><td class="num">' + v("realtime.ev." + e.n, n(e.c)) + "</td></tr>"; }), "realtime_events", 5) : empty("No events in the last 30 minutes.")); })(r.events30 || []) +
        (function (ev) { var tot = ev.reduce(function (a, e) { return a + e.c; }, 0);
          return card("Event count today (UTC)", ev.length ? table([{ t: "Event name" }, { t: "Count", num: 1 }], ev.map(function (e) { return "<tr><td>" + share(e.n, e.c, tot) + '</td><td class="num">' + n(e.c) + "</td></tr>"; }), "events_today", 5) : empty("No events today.")); })(r.eventsToday || []) + "</div>";
    },
    overview: async function () {
      // a KPI card click redraws from the answers it already has (no server call); any filter change reads them again
      var kk = [UI.game, UI.group, UI.src, UI.build, UI.country, UI.days, UI.from, UI.to].join("|"), o, prev;
      if (OVLOCAL && LAST_OV && LAST_OV.k === kk) { o = LAST_OV.o; prev = LAST_OV.prev; }
      else { var pr = range(span(), span()); o = await q("overview", params()); prev = await q("overview", params({ from: pr.from, to: pr.to })); LAST_OV = { k: kk, o: o, prev: prev }; }
      OVLOCAL = false;
      var MET = { dau: ["Users per day", function (s) { return s.dau; }, n], new: ["New users per day", function (s) { return s.new; }, n], sessions: ["Sessions per day", function (s) { return s.sessions; }, n],
        eng: ["Engagement time per user (s)", function (s) { return s.dau ? Math.round(s.engagedS / s.dau) : 0; }, secs] }, met = MET[UI.metric] ? UI.metric : "dau", M = MET[met];
      var xs = o.series.map(function (s) { return s.day; }), off = o.series.length - prev.series.length;
      var S = [{ name: periodText(), color: "var(--series-1)", values: o.series.map(M[1]), fmt: M[2] },
        { name: "Preceding period", color: "var(--text-secondary)", dash: true, fmt: M[2], values: o.series.map(function (s, i) { var p = prev.series[i - off]; return p ? M[1](p) : 0; }), dates: o.series.map(function (s, i) { var p = prev.series[i - off]; return p ? p.day : ""; }) }];
      var tiles = [["Daily active users (" + dshort(o.to) + ")", "overview.dau", o.dau, prev.dau, n, true, "dau"], ["New users", "overview.newPlayers", o.newPlayers, prev.newPlayers, n, true, "new"],
        ["Engagement time / user / day", "overview.engagedSPerPlayer", o.engagedSPerPlayer, prev.engagedSPerPlayer, secs, true, "eng"], ["Sessions / user / day", "overview.sessionsPerPlayer", o.sessionsPerPlayer, prev.sessionsPerPlayer, String, true, "sessions"],
        ["Weekly active users", "overview.wau", o.wau, prev.wau, n, true, ""], ["Monthly active users", "overview.mau", o.mau, prev.mau, n, true, ""]];
      var kpis = '<div class="tiles kpis" role="tablist" aria-label="Chart metric">' + tiles.map(function (t) {
        var body = '<div class="k">' + esc(t[0]) + '</div><div class="v">' + v(t[1], t[4](t[2])) + "</div>" + delta(t[2], t[3], t[5]);
        return t[6] ? '<button type="button" role="tab" class="tile kpi" data-metric="' + t[6] + '" aria-selected="' + (met === t[6]) + '">' + body + "</button>" : '<div class="tile">' + body + "</div>"; }).join("") + "</div>" +
        '<p class="muted cap">Arrows compare with the preceding ' + span() + (span() === 1 ? " day" : " days") + '. Click a card to chart it.</p>';
      return kpis + card(M[0], legend(S) + lineChart(xs, S, { aria: M[0] + ", this period and the preceding one" }), true) +
        card("Per day", table([{ t: "Day" }, { t: "Users", num: 1 }, { t: "New users", num: 1 }, { t: "Sessions", num: 1 }, { t: "Engagement / user", num: 1 }], o.series.slice().reverse().map(function (s) { return "<tr><td>" + s.day + (s.day === utcDay(Date.now()) ? ' <span class="muted">(today, partial)</span>' : "") + '</td><td class="num">' + n(s.dau) + '</td><td class="num">' + n(s.new) + '</td><td class="num">' + n(s.sessions) + '</td><td class="num">' + secs(s.dau ? Math.round(s.engagedS / s.dau) : 0) + "</td></tr>"; }), "overview_per_day"), true);
    },
    retention: async function () {
      var all = await q("retention", params({ by: "all" })), r = await q("retention", params({ by: UI.by }));
      var cell = function (c, tag) {
        if (c === null || c === undefined) return '<td class="cell muted" title="Not enough days yet">…</td>';
        if (!c.base) return '<td class="cell muted">-</td>';
        var x = 100 * c.k / c.base, a = Math.min(0.85, 0.08 + x / 60);
        return '<td class="cell" style="background:rgba(var(--seq-rgb),' + a.toFixed(2) + ");color:" + (a > 0.5 ? "#fff" : "inherit") + '" title="' + c.k + " of " + c.base + ' players">' + (tag ? v(tag, x.toFixed(1) + "%") : x.toFixed(1) + "%") + "</td>";
      };
      var head = [{ t: "Installs (cohort)" }, { t: "Players", num: 1 }].concat(RET_DAYS.map(function (d) { return { t: "D" + d }; }));
      var a0 = all.rows[0];
      var top = a0 ? "<tr data-pin=\"1\"><td><b>All in range</b></td><td class='num'>" + v("retention.installs", n(a0.installs)) + "</td>" + RET_DAYS.map(function (d) { return cell(a0.d[d], "retention.all.D" + d); }).join("") + "</tr>" : "";
      var rows = r.rows.slice().reverse().map(function (x) { return "<tr><td>" + esc(x.cohort) + "</td><td class='num'>" + n(x.installs) + "</td>" + RET_DAYS.map(function (d) { return cell(x.d[d]); }).join("") + "</tr>"; });
      var seg = '<div class="seg" role="group" aria-label="Cohort size">' + ["day", "week", "all"].map(function (b) { return '<button type="button" data-by="' + b + '" aria-pressed="' + (UI.by === b) + '">' + { day: "By day", week: "By week", all: "Total" }[b] + "</button>"; }).join("") + "</div>";
      return card("Retention: share of players who came back on day N after install (" + all.from + " .. " + all.to + ")", seg + (a0 ? table(head, [top].concat(UI.by === "all" ? [] : rows), "retention", 0) : empty("No installs in this period.")) + '<p class="muted">… = the cohort is not old enough for that day yet.</p>', true);
    },
    levels: async function () {
      var l = await q("levels", params());
      if (!l.rows.length) return card("Levels", empty("No level events in this period."), true);
      var bars = l.rows.map(function (r) { return { label: "L" + r.level, value: r.starts, tip: "Level " + r.level + "\nStarts: " + n(r.starts) + "\nWin " + pct(r.winPct) + "  Fail " + pct(r.failPct) + "  Quit " + pct(r.quitPct) }; });
      var head = [{ t: "Level" }, { t: "Starts", num: 1 }, { t: "Wins", num: 1 }, { t: "Fails", num: 1 }, { t: "Quits", num: 1 }, { t: "Win %", num: 1 }, { t: "Fail %", num: 1 }, { t: "Quit %", num: 1 }, { t: "Avg win time", num: 1 }, { t: "" }];
      var rows = l.rows.map(function (r) {
        return "<tr" + (r.starts < l.minStarts ? ' class="muted"' : "") + "><td>" + esc(r.level) + '</td><td class="num">' + v("levels." + r.level + ".starts", n(r.starts)) + '</td><td class="num">' + n(r.wins) + '</td><td class="num">' + n(r.fails) + '</td><td class="num">' + n(r.quits) + '</td><td class="num">' + pct(r.winPct) + '</td><td class="num">' + v("levels." + r.level + ".failPct", pct(r.failPct)) + '</td><td class="num">' + pct(r.quitPct) + '</td><td class="num">' + dur(r.avgWinMs) + "</td><td>" + (r.spike ? '<span class="flag">jump vs previous level</span>' : "") + "</td></tr>";
      });
      return card("Starts per level", barChart(bars, { aria: "Level starts" }), true) + card("Level funnel (fail % = fails / (wins + fails); grey rows have fewer than " + l.minStarts + " starts)", table(head, rows, "levels", 25), true);
    },
    behaviour: async function () {
      var b = await q("behaviour", params()), c = await q("churn", params({ from: null, to: null })), ix = await q("interaction", params());
      var fs = b.firstSession;
      var tiles = '<div class="tiles t4col">' + tile("Sessions", "behaviour.sessions", n(b.sessions)) + tile("Time in front / session", "behaviour.avgEngagedS", secs(b.avgEngagedS)) + tile("Levels / session", "behaviour.levelsPerSession", b.levelsPerSession == null ? "-" : String(b.levelsPerSession)) +
        tile("First level after", "behaviour.timeToFirstLevelS", b.timeToFirstLevelS == null ? "-" : b.timeToFirstLevelS + " s") + tile("Quit mid-level", "behaviour.quitMidLevelPct", pct(b.quitMidLevelPct)) + tile("Sessions with no level", "behaviour.noLevelPct", pct(b.noLevelPct)) +
        tile("Sessions with errors", "behaviour.errorSessionsPct", pct(b.errorSessionsPct)) + tile("Sessions with rage taps", "behaviour.rageSessionsPct", pct(b.rageSessionsPct)) + "</div>";
      var lenBars = b.lengthBuckets.map(function (x) { return { label: x.k, value: x.n }; });
      var firstBars = fs.maxLevelReached.map(function (x) { return { label: x.level >= 20 ? "20+" : String(x.level), value: x.n, tip: "Furthest level " + x.level + " in the first session\nPlayers: " + n(x.n) }; });
      var side = function (s) { return [s.players, secs(s.avgEngagedDay1S), s.avgMaxLevelDay1, s.avgFailsDay1, s.sessionsDay1, pct(s.failStreak2Pct), pct(s.lastQuitMidLevelPct), pct(s.errorPct), pct(s.ragePct)]; };
      var names = ["Players", "Time in front, day 1", "Furthest level, day 1", "Fails, day 1", "Sessions, day 1", "Ended on 2+ fails in a row", "Last session ended mid-level", "Hit an error", "Rage-tapped"];
      var ch = side(c.churners), rt = side(c.returners);
      var churnRows = names.map(function (nm, i) { return "<tr><td>" + nm + '</td><td class="num">' + (i === 0 ? v("churn.churners.players", n(ch[0])) : ch[i] == null ? "-" : ch[i]) + '</td><td class="num">' + (i === 0 ? n(rt[0]) : rt[i] == null ? "-" : rt[i]) + "</td></tr>"; });
      var lastLvBars = c.churnersLastLevel.map(function (x, i) { return { label: "L" + x.k, value: x.n, color: i === 0 ? "var(--critical)" : null }; });
      var ixRows = ix.screens.slice(0, 20).map(function (s, i) { return "<tr><td>" + (i < 3 && s.trouble >= 20 ? '<span class="flag">trouble</span> ' : "") + esc(s.screen) + '</td><td class="num">' + n(s.visits) + '</td><td class="num">' + s.tapsPerVisit + '</td><td class="num">' + v("interaction." + s.screen + ".rage", pct(s.ragePct)) + '</td><td class="num">' + pct(s.deadPct) + '</td><td class="num">' + (s.hesitationS == null ? "-" : s.hesitationS + " s") + '</td><td class="num">' + s.dwellS + " s</td><td>" + esc(s.buttons.map(function (b) { return b.btn + " x" + b.n; }).join(", ")) + "</td></tr>"; });
      return tiles + '<div class="grid">' +
        card("Session length (time in front)", barChart(lenBars, { aria: "Sessions by length" })) +
        card("First session of new players (" + n(fs.n) + ")", kv([["Started a level", pct(fs.startedPct)], ["Won a level", pct(fs.wonPct)], ["Failed a level", pct(fs.failedPct)], ["Quit mid-level", pct(fs.quitPct)], ["Furthest level (avg)", fs.avgMaxLevel == null ? "-" : fs.avgMaxLevel], ["Time in front (avg)", secs(fs.avgEngagedS)]], "first_session") + barChart(firstBars, { aria: "Furthest level in the first session", h: 140 })) + "</div>" +
        card("Why players leave: day-1 churners vs returners (" + c.from + " .. " + c.to + ", churn " + pct(c.churnPct) + ")", '<p class="muted">' + esc(c.note) + "</p>" + table([{ t: "" }, { t: "Did not come back", num: 1 }, { t: "Came back", num: 1 }], churnRows, "churn_vs_return"), true) +
        '<div class="grid">' + card("Churners: last level they played", lastLvBars.length ? barChart(lastLvBars, { aria: "Last level of churners" }) + table([{ t: "Last level" }, { t: "Players", num: 1 }], c.churnersLastLevel.map(function (x, i) { return "<tr><td>L" + esc(x.k) + '</td><td class="num">' + (i === 0 ? v("churn.lastLevel.0", n(x.n)) : n(x.n)) + "</td></tr>"; }), "churners_last_level") : empty("No churners in mature cohorts yet.")) +
        card("Churners: how the last session ended", table([{ t: "Last result" }, { t: "Players", num: 1 }], c.churnersLastResult.map(function (x) { return "<tr><td>" + esc(x.k) + '</td><td class="num">' + n(x.n) + "</td></tr>"; }), "churners_last_result") +
          table([{ t: "Last screen" }, { t: "Players", num: 1 }], c.churnersLastScreen.map(function (x) { return "<tr><td>" + esc(x.k) + '</td><td class="num">' + n(x.n) + "</td></tr>"; }), "churners_last_screen")) + "</div>" +
        card("Where players struggle: screens by trouble (rage / dead taps, slow first tap)", ix.screens.length ? table([{ t: "Screen" }, { t: "Visits", num: 1 }, { t: "Taps / visit", num: 1 }, { t: "Rage %", num: 1 }, { t: "Dead %", num: 1 }, { t: "First tap", num: 1 }, { t: "Stay", num: 1 }, { t: "Buttons" }], ixRows, "interaction") : empty("No interaction data yet (SDK with PL-02 interaction summaries)."), true) +
        '<div class="grid">' + card("Session ends: last level result", table([{ t: "Result" }, { t: "Sessions", num: 1 }], b.sessionEnds.map(function (x) { return "<tr><td>" + esc(x.k) + '</td><td class="num">' + n(x.n) + "</td></tr>"; }), "session_ends")) +
        card("Screens sessions end on", table([{ t: "Screen" }, { t: "Sessions", num: 1 }], b.endScreens.map(function (x) { return "<tr><td>" + esc(x.k) + '</td><td class="num">' + n(x.n) + "</td></tr>"; }), "end_screens")) + "</div>";
    },
    sessions: async function () {
      var f = { churned: UI.sesf === "churned" ? "1" : null, hasErr: UI.sesf === "errors" ? "1" : null, result: UI.sesf === "fail" ? "fail" : null, limit: 200 };
      var s = (await q("sessions", params(f))).sessions;
      var seg = '<div class="seg" role="group" aria-label="Session filter">' + [["", "All"], ["churned", "Did not come back"], ["fail", "Ended on a fail"], ["errors", "With errors"]].map(function (o) { return '<button type="button" data-sesf="' + o[0] + '" aria-pressed="' + (UI.sesf === o[0]) + '">' + o[1] + "</button>"; }).join("") + "</div>";
      var rows = s.map(function (x) { return '<tr class="click" data-sid="' + esc(x.sid) + '"><td>' + new Date(x.t0).toISOString().slice(5, 16).replace("T", " ") + "</td><td>" + esc(x.src) + "</td><td>" + esc(x.build || "-") + "</td><td>" + esc(x.country) + '</td><td class="num">' + secs(x.engaged_s) +
        '</td><td class="num">' + x.lv_starts + " / " + x.lv_wins + "W " + x.lv_fails + "F " + x.lv_quits + 'Q</td><td class="num">L' + x.max_level + "</td><td>" + esc((x.last_level ? "L" + x.last_level + " " : "") + (x.last_result || "")) + '</td><td class="num">' + (x.rage || "") + "</td><td>" + (x.churned ? '<span class="flag">left</span>' : "") + "</td></tr>"; });
      return card("Sessions (" + v("sessions.count", n(s.length)) + "), newest first - click one to replay", seg + (s.length ? table([{ t: "Start (UTC)" }, { t: "Source" }, { t: "Build" }, { t: "Country" }, { t: "In front", num: 1 }, { t: "Levels", num: 1 }, { t: "Furthest", num: 1 }, { t: "Ended on" }, { t: "Rage", num: 1 }, { t: "" }], rows, "sessions") : empty("No sessions for these filters.")), true, true) + '<div id="replay"></div>';
    },
    versions: async function () {
      var vv = await q("versions", params({ build: null, from: null, to: null, a: UI.va || null, b: UI.vb || null })), c = vv.compare;
      if (!vv.builds.length) return card("Versions", empty("No builds yet."), true);
      var rows = vv.builds.slice().reverse().map(function (b) { return "<tr><td>" + esc(b.build || "(none)") + "</td><td>" + new Date(b.firstSeen).toISOString().slice(0, 10) + '</td><td class="num">' + n(b.players) + '</td><td class="num">' + n(b.installs) + '</td><td class="num">' + v("versions." + b.build + ".d1", pct(b.d1Pct)) + '</td><td class="num">' + pct(b.d7Pct) + '</td><td class="num">' + secs(b.avgEngagedS) + '</td><td class="num">' + pct(b.failPct) + '</td><td class="num">' + pct(b.quitPct) + '</td><td class="num">' + pct(b.errorSessionsPct) + "</td></tr>"; });
      var opts = function (sel) { return vv.builds.map(function (b) { return "<option" + (b.build === sel ? " selected" : "") + ">" + esc(b.build) + "</option>"; }).join(""); };
      var cmp = c ? '<div class="filters"><label>Compare <select id="vA">' + opts(c.a) + '</select></label><label>with <select id="vB">' + opts(c.b) + "</select></label></div>" +
        (c.flags.length ? '<div class="stale">' + c.flags.map(function (f) { return '<div><span class="flag">worse</span> ' + esc(f.text) + (f.z ? " (z " + f.z + ")" : "") + "</div>"; }).join("") + "</div>" : '<p class="muted">' + esc(c.b) + " is not measurably worse than " + esc(c.a) + " (a flag needs a big gap - 3 pts D1, 10 pts level fail, 2 pts error sessions - AND z >= 2.5, so it is not noise).</p>") +
        table([{ t: "Level" }, { t: "Fail % " + c.a, num: 1 }, { t: "Fail % " + c.b, num: 1 }, { t: "Starts " + c.a, num: 1 }, { t: "Starts " + c.b, num: 1 }], c.levels.filter(function (l) { return l.startsA || l.startsB; }).map(function (l) { var worse = c.flags.some(function (f) { return f.level === l.level; }); return "<tr><td>" + (worse ? '<span class="flag">worse</span> ' : "") + "L" + esc(l.level) + '</td><td class="num">' + pct(l.failA) + '</td><td class="num">' + pct(l.failB) + '</td><td class="num">' + n(l.startsA) + '</td><td class="num">' + n(l.startsB) + "</td></tr>"; }), "versions_levels") : '<p class="muted">One build only: nothing to compare yet.</p>';
      return card("Builds (D1 / D7 over installs old enough)", table([{ t: "Build" }, { t: "First seen" }, { t: "Players", num: 1 }, { t: "Installs", num: 1 }, { t: "D1", num: 1 }, { t: "D7", num: 1 }, { t: "In front / session", num: 1 }, { t: "Fail %", num: 1 }, { t: "Quit %", num: 1 }, { t: "Error sessions", num: 1 }], rows, "versions"), true) + card("What changed between builds", cmp, true);
    },
    benchmarks: async function () {   // PL-03: our KPIs vs the genre + publisher bars (live/benchmarks.json: source, date, confidence per number)
      var b = await q("benchmarks", params({ from: range(Math.max(28, span())).from }));
      var gsel = '<div class="filters"><label>Genre <select id="bGenre"><option value="">(pick the game\'s genre)</option>' + Object.keys(b.genres).map(function (k) { return "<option value='" + esc(k) + "'" + (k === b.genre ? " selected" : "") + ">" + esc(b.genres[k]) + "</option>"; }).join("") + "</select></label></div>";
      var CONF = { A: "A: primary / our own test", B: "B: publisher interview / own post", C: "C: secondary blog (directional)" };
      var scale = function (r) {   // our value on the genre scale: median and top 25 % marks, one hue, the text carries the meaning
        if (r.ours == null || r.median == null) return "";
        var lo = r.kpi === "cpi" ? 0 : 0, hi = Math.max(r.ours, r.top25 || r.median) * 1.25 || 1, X = function (v) { return Math.max(0, Math.min(100, 100 * (v - lo) / (hi - lo))); };
        return '<div class="bscale" aria-hidden="true"><span class="bmark med" style="left:' + X(r.median) + '%"></span>' + (r.top25 != null ? '<span class="bmark top" style="left:' + X(r.top25) + '%"></span>' : "") + '<span class="bours" style="left:' + X(r.ours) + '%"></span></div>';
      };
      var rows = b.rows.map(function (r) { var bad = r.position === "below median"; return "<tr><td>" + esc(r.label) + '</td><td class="num">' + v("bench." + r.kpi, r.ours == null ? "-" : String(r.ours)) + '</td><td class="num">' + (r.median == null ? "-" : r.median) + '</td><td class="num">' + (r.top25 == null ? "-" : r.top25) +
        '</td><td style="min-width:120px">' + scale(r) + "</td><td>" + (r.position ? (bad ? '<span class="flag">' + esc(r.position) + "</span>" : esc(r.position)) : '<span class="muted">' + (r.median == null ? "no benchmark" : "needs data") + "</span>") + '</td><td class="muted" title="' + esc(r.src || "") + '">' + esc(r.conf ? CONF[r.conf] : "") + (r.date ? ", " + esc(r.date) : "") + "</td></tr>"; });
      var VER = { fits: "fits", close: "close", "not yet": "not yet", "no data": "no data" };
      var fit = b.fit.map(function (f) {
        var bars = f.bars.map(function (x) { return '<div class="fitbar st-' + x.status.replace(/\s/g, "") + '">' + esc(x.label) + ": " + (x.ours == null ? "-" : esc(String(x.ours))) + " " + esc(x.op) + " " + esc(String(x.bar)) + " - <b>" + esc(x.status) + "</b>" + (x.note ? ' <span class="muted">(' + esc(x.note) + ")</span>" : "") + "</div>"; }).join("") || '<span class="muted">' + esc(f.note || "no published bars") + "</span>";
        return "<tr><td><b>" + esc(f.publisher) + "</b></td><td>" + v("fit." + f.publisher, '<span class="verdict v-' + f.verdict.replace(/\s/g, "") + '">' + esc(VER[f.verdict] || f.verdict) + "</span>") + "</td><td>" + bars + "</td></tr>"; });
      return card("Benchmarks: " + esc(UI.game) + " vs its genre (" + b.from + " .. " + b.to + ")", gsel + (b.genre ? "" : '<p class="stale">Pick the genre to compare with (also in Telegram: /genre ' + esc(UI.game) + " &lt;genre&gt;).</p>") +
        table([{ t: "KPI" }, { t: "Ours", num: 1 }, { t: "Genre median", num: 1 }, { t: "Top 25 %", num: 1 }, { t: "Scale" }, { t: "Position" }, { t: "Benchmark source" }], rows, "benchmarks") + '<p class="muted">' + esc(b.note) + " Benchmarks updated " + esc(b.updated) + ".</p>", true, true) +
        card("Publisher fit (their published bars, sources in live/benchmarks.json)", table([{ t: "Publisher" }, { t: "Verdict" }, { t: "Bars" }], fit, "publisher_fit"), true);
    },
    revenue: async function () {   // PL-03: only what the ad network / store reports (no estimates); LTV + calculators
      var r = await q("revenue", params()), l = await q("ltv", params({ from: range(90).from })), viewKey = key(), roas = await q("roas", params()); ROAS_REPORTS[viewKey] = roas;
      var tiles = '<div class="tiles">' + tile("Revenue", "rev.total", "$" + n(r.totalUsd)) + tile("Ads", "rev.ad", "$" + n(r.adUsd)) + tile("IAP (gross)", "rev.iap", "$" + n(r.iapUsd)) +
        tile("ARPDAU", "rev.arpdau", r.arpdau == null ? "-" : "$" + r.arpdau) + tile("Payers", "rev.payers", n(r.payers) + " (" + pct(r.payerPct) + ")") + tile("ARPPU", "rev.arppu", r.arppu == null ? "-" : "$" + r.arppu) + "</div>";
      var bars = r.days.map(function (d) { return { label: d.day.slice(5), value: Math.round((d.adUsd + d.iapUsd) * 100) / 100, tip: d.day + "\nAds $" + d.adUsd + "\nIAP $" + d.iapUsd + "\nDAU " + d.dau }; });
      var ltvRows = l.curve.map(function (x) { return "<tr><td>D" + x.d + '</td><td class="num">' + v("ltv.D" + x.d, x.ltv == null ? "-" : "$" + x.ltv.toFixed(4)) + "</td><td>" + (x.ltv == null ? "-" : x.measured ? "measured (" + n(x.base) + " installs)" : "projected") + '</td><td class="num">' + (x.roasPct == null ? "-" : x.roasPct + "%") + "</td></tr>"; });
      UI._curve = l.curve;
      var calc = '<div class="calc"><label>CPI $ <input id="cCpi" type="number" min="0" step="0.01" value="' + (l.cpi != null ? l.cpi : "") + '"></label><label>Target ROAS % <input id="cRoas" type="number" min="1" step="1" value="100"></label>' +
        '<label>IAP net share % <input id="cNet" type="number" min="0" max="100" step="1" value="100" title="100 = gross; 70 after a 30 % store fee"></label></div><div id="cOut" class="tiles"></div>' +
        '<p class="muted">' + esc(l.cpiSource ? "CPI from " + l.cpiSource : "No spend recorded: type a CPI, or add spend below / in Telegram (/spend).") + " LTV: " + esc(l.note) + ".</p>";
      var spend = '<form id="spendForm" class="calc"><label>Day <input name="day" type="date" value="' + utcDay(Date.now()) + '"></label><label>Spend $ <input name="usd" type="number" min="0" step="0.01" required></label><label>Installs <input name="installs" type="number" min="0" step="1" required></label><label>Country <input name="country" maxlength="2" placeholder="BR"></label><label>Network <input name="network" placeholder="unity"></label><button type="submit" class="primary">Save spend</button><span id="spendMsg" class="muted"></span></form>';
      return tiles + card("Revenue per day (" + r.from + " .. " + r.to + ")", barChart(bars, { aria: "Revenue per day" }) + '<p class="muted">' + esc(r.note) + "</p>", true) + roasCard(roas) +
        '<div class="grid">' + card("LTV per install, ROAS (projection)", table([{ t: "Day" }, { t: "LTV", num: 1 }, { t: "" }, { t: "ROAS", num: 1 }], ltvRows, "ltv")) +
        card("Revenue by format / product", r.formats.length ? table([{ t: "Kind" }, { t: "Format / product" }, { t: "Count", num: 1 }, { t: "USD", num: 1 }], r.formats.map(function (x) { return "<tr><td>" + esc(x.kind) + "</td><td>" + esc(x.format) + '</td><td class="num">' + n(x.n) + '</td><td class="num">$' + n(x.usd) + "</td></tr>"; }), "revenue_formats") : empty("No revenue events yet.")) + "</div>" +
        card("Calculators: CPI, ARPU, LTV, ROAS, payback, max CPI", calc, true) + card("Add UA spend (from the publisher / network dashboard)", spend, true);
    },
    events: async function () {
      var e = await q("events", params());
      if (!e.rows.length) return card("Events", empty("No events in this period."), true);
      var max = Math.max.apply(null, e.rows.map(function (r) { return r.n; }));
      var rows = e.rows.map(function (r) { return '<tr class="click" data-ev="' + esc(r.name) + '"><td>' + esc(r.name) + '</td><td class="num">' + v("events." + r.name, n(r.n)) + '</td><td style="width:40%"><span class="sharebar" style="width:' + (100 * r.n / max).toFixed(1) + '%"></span></td></tr>'; });
      return '<div class="grid">' + card("Events (click one for its parameters)", table([{ t: "Event" }, { t: "Count", num: 1 }, { t: "" }], rows, "events")) + '<div class="card" id="evDetail"><h3>Parameters</h3>' + empty("Pick an event.") + "</div></div>";
    },
    audience: async function () {
      var a = await q("audience", params());
      var block = function (k, title) {
        var rows = (a[k] || []).slice(0, 15).map(function (r) { return "<tr><td>" + esc(r.k) + '</td><td class="num">' + v("audience." + k + "." + r.k, n(r.players)) + '</td><td class="num">' + pct(r.share) + '</td><td style="width:35%"><span class="sharebar" style="width:' + (r.share || 0) + '%"></span></td></tr>'; });
        return card(title, rows.length ? table([{ t: title }, { t: "Players", num: 1 }, { t: "Share", num: 1 }, { t: "" }], rows, "audience_" + k) : empty("No players."));
      };
      return '<div class="grid">' + block("country", "Country") + block("src", "Source") + block("os", "OS") + block("model", "Device / browser") + block("build", "Build (first seen)") + "</div>";
    },
    errors: async function () {
      var e = await q("errors", params());
      return card("Errors (top 50)", e.rows.length ? table([{ t: "Message" }, { t: "Build" }, { t: "Count", num: 1 }], e.rows.map(function (r, i) { return '<tr><td style="white-space:normal;word-break:break-word">' + esc(r.msg) + "</td><td>" + esc(r.build) + '</td><td class="num">' + v("errors." + i, n(r.n)) + "</td></tr>"; }), "errors") : empty("No errors in this period."), true);
    },
  };

  // ---------- replay player (PL-02: the session's timeline, played back) ----------
  function evLine(e) {
    var p = e.p || {};
    if (e.t === "start") return { k: "start", t: "Session start" + (e.dev ? " - " + [e.dev.os, e.dev.model].filter(Boolean).join(", ") : "") + (e.sn ? " (session #" + e.sn + ")" : "") };
    if (e.t === "sc") return { k: "screen", t: "Screen " + e.n };
    if (e.t === "ts") { var b = e.btn ? Object.keys(e.btn).sort(function (x, y) { return e.btn[y] - e.btn[x]; }).map(function (k) { return k + " x" + e.btn[k]; }).join(", ") : "";
      return { k: e.rage ? "trouble" : "taps", t: e.sc + ": " + e.n + " tap(s)" + (b ? " [" + b + "]" : "") + (e.hes >= 0 ? ", first tap after " + (e.hes / 1000).toFixed(1) + " s" : "") + ", stayed " + Math.round(e.dwell / 1000) + " s" + (e.rage ? ", RAGE taps " + e.rage : "") + (e.dead ? ", dead taps " + e.dead : "") }; }
    if (e.t === "ev" && e.n === "_hb") return null;
    if (e.t === "ev" && e.n === "level_start") return { k: "level", t: "Level " + p.level + " start" };
    if (e.t === "ev" && /^level_(complete|win)$/.test(e.n)) return { k: "win", t: "Level " + p.level + " WON" + (p.duration ? " in " + Math.round(p.duration) + " s" : "") };
    if (e.t === "ev" && e.n === "level_fail") return { k: "fail", t: "Level " + p.level + " FAILED" + (p.reason ? " (" + p.reason + ")" : "") + (p.duration ? " after " + Math.round(p.duration) + " s" : "") };
    if (e.t === "ev" && e.n === "level_quit") return { k: "fail", t: "Level " + p.level + " QUIT" + (p.synthetic ? " - left the game mid-level" : "") };
    if (e.t === "ev") return { k: "event", t: e.n + (Object.keys(p).length ? " " + JSON.stringify(p) : "") };
    if (e.t === "err") return { k: "fail", t: "ERROR " + e.m };
    if (e.t === "end") return { k: "end", t: "Session end" };
    return null;
  }
  async function openReplay(sid) {
    var box = $("replay"); if (!box) return;
    box.innerHTML = card("Replay", empty("Loading..."), true);
    try {
      var r = await q("session", { game: UI.game, sid: sid }), s = r.session, list = r.events.map(function (e) { var l = evLine(e); return l ? { ms: e.ms || 0, k: l.k, t: l.t } : null; }).filter(Boolean);
      var total = Math.max(1, list.length ? list[list.length - 1].ms : 1);
      box.innerHTML = card("Replay - session " + esc(s.sid.slice(0, 12)) + " (" + esc(s.src) + " " + esc(s.build || "-") + ", " + esc(s.country) + ")",
        '<div class="tiles">' + tile("Length", "replay.dur", secs(s.durS)) + tile("In front", "replay.eng", secs(s.engaged_s)) + tile("Levels", "replay.levels", s.lv_starts + " / " + s.lv_wins + "W " + s.lv_fails + "F " + s.lv_quits + "Q") + tile("Ended on", "replay.end", (s.last_level ? "L" + s.last_level + " " : "") + (s.last_result || "-")) + tile("Fail streak", "replay.streak", String(s.fail_streak)) + tile("Rage / dead taps", "replay.rage", s.rage + " / " + s.dead) + "</div>" +
        '<div class="player"><button type="button" class="primary" id="rpPlay">Play</button><div class="seg" role="group" aria-label="Speed">' + [1, 4, 16].map(function (x) { return '<button type="button" data-speed="' + x + '" aria-pressed="' + (x === 4) + '">x' + x + "</button>"; }).join("") +
        '</div><input type="range" id="rpBar" min="0" max="' + total + '" value="' + total + '" aria-label="Replay position"><span class="muted" id="rpTime">' + mmss(total) + " / " + mmss(total) + "</span></div>" +
        (r.gaps.length ? '<p class="muted">Missing batches ' + r.gaps.map(function (g) { return g.from + "-" + g.to; }).join(", ") + " (not sent yet or lost).</p>" : "") +
        '<ol class="timeline" id="rpList" data-v="replay.lines" data-n="' + list.length + '">' + list.map(function (l, i) { return '<li class="tl-' + l.k + '" data-ms="' + l.ms + '" data-i="' + i + '"><span class="tm">' + mmss(l.ms) + "</span>" + esc(l.t) + "</li>"; }).join("") + "</ol>", true);
      var speed = 4, pos = total, bar = $("rpBar");
      var paint = function () { $("rpTime").textContent = mmss(pos) + " / " + mmss(total); bar.value = pos; Array.prototype.forEach.call(document.querySelectorAll("#rpList li"), function (li) { var m = +li.dataset.ms; li.classList.toggle("future", m > pos); li.classList.toggle("now", m <= pos && (!li.nextElementSibling || +li.nextElementSibling.dataset.ms > pos)); }); };
      Array.prototype.forEach.call(document.querySelectorAll("[data-speed]"), function (b) { b.onclick = function () { speed = +b.dataset.speed; Array.prototype.forEach.call(document.querySelectorAll("[data-speed]"), function (x) { x.setAttribute("aria-pressed", x === b); }); }; });
      bar.oninput = function () { pos = +bar.value; clearInterval(replayTimer); $("rpPlay").textContent = "Play"; paint(); };
      $("rpPlay").onclick = function () {
        if (replayTimer) { clearInterval(replayTimer); replayTimer = 0; this.textContent = "Play"; return; }
        if (pos >= total) pos = 0; this.textContent = "Pause"; var btn = this;
        replayTimer = setInterval(function () { pos = Math.min(total, pos + 100 * speed); paint(); if (pos >= total) { clearInterval(replayTimer); replayTimer = 0; btn.textContent = "Play"; } }, 100);
      };
      paint(); box.scrollIntoView({ behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth", block: "start" });
    } catch (e) { box.innerHTML = card("Replay", empty("Cannot load: " + e.message), true); }
  }

  // ---------- CSV + report ----------
  function csvOf(tbl) {
    return Array.prototype.filter.call(tbl.querySelectorAll("tr"), function (tr) { return !tr.hidden; }).map(function (tr) { return Array.prototype.map.call(tr.children, function (c) { var t = c.textContent.replace(/\s+/g, " ").trim(); return /[",\n;]/.test(t) ? '"' + t.replace(/"/g, '""') + '"' : t; }).join(","); }).join("\r\n");
  }
  function download(name, text) {
    var a = document.createElement("a"); a.href = URL.createObjectURL(new Blob(["﻿" + text], { type: "text/csv;charset=utf-8" }));
    a.download = name; document.body.appendChild(a); a.click(); setTimeout(function () { URL.revokeObjectURL(a.href); a.remove(); }, 1000);
  }
  document.addEventListener("click", function (e) {
    var b = e.target.closest && e.target.closest("[data-csv]"); if (!b) return;
    var t = document.getElementById(b.dataset.csv); if (!t) return;
    var csv = csvOf(t); window.__lastCsv = csv;   // the page gate reads it
    download([UI.game, b.dataset.name, range().from, range().to].join("_") + ".csv", csv);
  });
  $("report").onclick = async function () {
    var rv = $("reportView"), r = range(), tabs = ["overview", "retention", "levels", "behaviour", "versions", "benchmarks", "revenue", "events", "audience", "errors"];
    rv.hidden = false; $("app").hidden = true;
    rv.innerHTML = '<div class="rp-head"><h1>' + esc(UI.game) + " - analytics report</h1><p>" + r.from + " .. " + r.to + " | platform: " + esc(UI.group || "all players") + (UI.src !== "all" ? " / " + esc(UI.src) : "") + (UI.build ? " | build " + esc(UI.build) : "") + (UI.country !== "all" ? " | " + esc(UI.country) : "") +
      ' | generated ' + new Date().toISOString().slice(0, 16).replace("T", " ") + ' UTC</p><div class="noprint"><button type="button" class="primary" id="rpPrint">Print / Save as PDF</button> <button type="button" class="ghost" id="rpClose">Back</button></div></div><div id="rpBody">' + empty("Building the report...") + "</div>";
    $("rpClose").onclick = function () { rv.hidden = true; $("app").hidden = false; };
    $("rpPrint").onclick = function () { window.print(); };
    var html = "", specs = [];
    for (var i = 0; i < tabs.length; i++) {
      SPECS = []; try { var h = await RENDER[tabs[i]](); specs = specs.concat(SPECS); html += '<section class="rp-sec"><h2>' + tabs[i][0].toUpperCase() + tabs[i].slice(1) + "</h2>" + h + "</section>"; }
      catch (e) { html += '<section class="rp-sec"><h2>' + tabs[i] + "</h2>" + empty("Cannot load: " + e.message) + "</section>"; }
    }
    $("rpBody").innerHTML = html; drawCharts(specs, $("rpBody")); rv.dataset.ready = "1";
  };

  // PL-09: right after a team write the next refresh bypasses the server cache (fresh=1), so the new genre / spend shows at once
  function freshRefresh() { FRESH = true; refresh().then(function () { FRESH = false; }, function () { FRESH = false; }); }
  async function post(path, p) {
    var r = await fetch(API + path + "?" + new URLSearchParams(p), { method: "POST", headers: { "X-PL-Read": READ } });
    return r.json();
  }
  // calculators: everything from the measured LTV curve + typed inputs (math also checked by page_gate)
  function calcRun() {
    var c = UI._curve || [], cpi = parseFloat($("cCpi").value), roas = parseFloat($("cRoas").value) || 100, net = (parseFloat($("cNet").value) || 100) / 100;
    var at = function (d) { var x = c.filter(function (k) { return k.ltv != null && k.d <= d; }).pop(); return x ? x.ltv * net : null; };
    var out = [["ARPU D7 (LTV D7)", at(7)], ["ARPU D30", at(30)], ["LTV D90", at(90)]].map(function (x) { return tile(x[0], "calc." + x[0].split(" ")[1], x[1] == null ? "-" : "$" + x[1].toFixed(4)); }).join("");
    if (cpi > 0) {
      var pay = c.find(function (k) { return k.ltv != null && k.ltv * net >= cpi; });
      out += tile("ROAS D7", "calc.roasD7", at(7) == null ? "-" : (100 * at(7) / cpi).toFixed(1) + "%") + tile("ROAS D30", "calc.roasD30", at(30) == null ? "-" : (100 * at(30) / cpi).toFixed(1) + "%") +
        tile("Payback", "calc.payback", pay ? "day " + pay.d : "not by D90");
    }
    out += tile("Max CPI for " + roas + "% ROAS D30", "calc.maxCpi", at(30) == null ? "-" : "$" + (at(30) / (roas / 100)).toFixed(4));
    $("cOut").innerHTML = out;
  }

  var OVLOCAL = false, LAST_OV = null;
  function bindView(tab) {
    tablesApply();
    if (tab === "overview") [].forEach.call(document.querySelectorAll("#view [data-metric]"), function (b) { b.onclick = function () { UI.metric = b.dataset.metric; saveUI(); OVLOCAL = true; swapView(); refresh(); }; });
    if (tab === "revenue" && $("roasMetric")) bindRoas();
    if (tab === "benchmarks" && $("bGenre")) $("bGenre").onchange = async function () { if (!this.value) return; await post("/v1/team/genre", { game: UI.game, genre: this.value }); freshRefresh(); };
    if (tab === "revenue" && $("cCpi")) {
      ["cCpi", "cRoas", "cNet"].forEach(function (id) { $(id).oninput = calcRun; }); calcRun();
      $("spendForm").onsubmit = async function (e) {
        e.preventDefault(); var f = new FormData(this), p = { game: UI.game, by: "team page" }; f.forEach(function (val, k) { if (val) p[k] = val; });
        try { var r = await post("/v1/team/spend", p); $("spendMsg").textContent = r.ok ? "Saved: CPI $" + r.cpi : "Not saved: " + (r.error || "?"); if (r.ok) setTimeout(freshRefresh, 600); } catch (er) { $("spendMsg").textContent = "Not saved: " + er.message; }
      };
    }
    if (tab === "retention") Array.prototype.forEach.call(document.querySelectorAll("[data-by]"), function (b) { b.onclick = function () { UI.by = b.dataset.by; saveUI(); refresh(); }; });
    if (tab === "sessions") {
      Array.prototype.forEach.call(document.querySelectorAll("[data-sesf]"), function (b) { b.onclick = function () { UI.sesf = b.dataset.sesf; saveUI(); refresh(); }; });
      Array.prototype.forEach.call(document.querySelectorAll("[data-sid]"), function (tr) { tr.onclick = function () { clearTimeout(timer); nextAt = 0; openReplay(tr.dataset.sid); }; });
    }
    if (tab === "versions") { var A = $("vA"), B = $("vB"); if (A && B) A.onchange = B.onchange = function () { UI.va = A.value; UI.vb = B.value; refresh(); }; }
    if (tab === "events") Array.prototype.forEach.call(document.querySelectorAll("[data-ev]"), function (tr) {
      tr.onclick = async function () {
        var box = $("evDetail"); box.innerHTML = "<h3>" + esc(tr.dataset.ev) + "</h3>" + empty("Loading...");
        try {
          var d = await q("event", params({ name: tr.dataset.ev }));
          box.innerHTML = "<h3>Parameters of " + esc(d.name) + "</h3>" + (UI.country !== "all" ? '<p class="muted">Parameters are stored without a country: Platform, Source and Build apply here, Country does not.</p>' : "") + (d.params.length ? d.params.map(function (p) {
            return "<p class='muted'>" + esc(p.key) + (p.sum ? " (sum " + n(p.sum) + ")" : "") + "</p>" + table([{ t: "Value" }, { t: "Count", num: 1 }], p.values.slice(0, 20).map(function (x) { return "<tr><td>" + esc(x.val) + '</td><td class="num">' + n(x.n) + "</td></tr>"; }), "event_" + d.name + "_" + p.key);
          }).join("") : empty("This event has no parameters in this period."));
        } catch (e) { box.innerHTML = "<h3>Parameters</h3>" + empty("Cannot load: " + e.message); }
      };
    });
  }
  // hover tooltip for every chart mark
  var tip = $("tip");
  document.addEventListener("mousemove", function (e) {
    var t = e.target && e.target.getAttribute && e.target.getAttribute("data-tip");
    if (!t) { tip.hidden = true; return; }
    tip.textContent = t; tip.hidden = false;
    var x = e.clientX + 14, y = e.clientY + 14, r = tip.getBoundingClientRect();
    if (x + r.width > innerWidth - 8) x = e.clientX - r.width - 14; if (y + r.height > innerHeight - 8) y = e.clientY - r.height - 14;
    tip.style.left = Math.max(8, x) + "px"; tip.style.top = Math.max(8, y) + "px";
  });
  document.addEventListener("touchstart", function (e) { var t = e.target && e.target.getAttribute && e.target.getAttribute("data-tip"); if (!t) tip.hidden = true; }, { passive: true });
  // back on the tab: refresh only when the shown numbers are older than the tab's interval (switching tabs often made a call each time)
  document.addEventListener("visibilitychange", function () {
    if (document.hidden || !API) return; lastInput = Date.now();
    var due = Date.now() - lastOk >= (UI.tab === "realtime" ? REFRESH_FAST : REFRESH_SLOW);
    if (paused) wake(); else if (due && UI.tab !== "sessions") refresh(); else arm(UI.tab);
  });
  var rz = 0, lastW = 0; addEventListener("resize", function () { clearTimeout(rz); rz = setTimeout(function () { var w = $("view").clientWidth; if (API && Math.abs(w - lastW) > 40) { lastW = w; drawCharts(charts[key()]); } }, 300); });
})();
