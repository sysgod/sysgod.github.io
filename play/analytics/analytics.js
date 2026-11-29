/* Studio Analytics - PlayerLens Live team page (spec Tools/PlayerLens/Docs/Specs/PL-01 §6).
 * Unlock: the team space key (localStorage pf_key, same as the team page, or the team password + ../meta.json) decrypts key.bin =
 * {api, readKey}; then every report is a GET <api>/v1/q/<report> with header X-PL-Read. The Worker allows this origin only.
 * Refresh: Realtime every 30 s, other tabs every 300 s (= live/config.json ui.refreshSec / refreshSlowSec). On an API error the last
 * numbers stay on screen under a "stale since" line. Shown numbers carry data-v="<report>.<field>" so the page gate compares them to the API. */
(function () {
  "use strict";
  var C = window.PFCrypto, $ = function (id) { return document.getElementById(id); };
  var REFRESH_FAST = 30000, REFRESH_SLOW = 300000, RET_DAYS = [1, 2, 3, 7, 14, 30, 60, 90, 120];
  var API = null, READ = null, timer = 0, lastOk = 0, cache = {}, charts = {}, SPECS = [], loading = false;
  function lsGet(k) { try { return localStorage.getItem(k); } catch (e) { return null; } }
  function lsSet(k, v) { try { if (v == null) localStorage.removeItem(k); else localStorage.setItem(k, v); } catch (e) { } }
  var UI = (function () { try { return JSON.parse(lsGet("pla_ui") || "{}"); } catch (e) { return {}; } })();
  UI.tab = UI.tab || "realtime"; UI.days = UI.days || "7"; UI.src = UI.src || "all"; UI.country = UI.country || "all"; UI.by = UI.by || "day";
  function saveUI() { lsSet("pla_ui", JSON.stringify(UI)); }
  var qs = new URLSearchParams(location.search);
  if (qs.get("theme") === "light" || qs.get("theme") === "dark") document.documentElement.dataset.theme = qs.get("theme");
  else fetch("../space.json", { cache: "no-store" }).then(function (r) { return r.json(); }).then(function (s) { if (!document.documentElement.dataset.theme) document.documentElement.dataset.theme = s.mode === "light" ? "light" : "dark"; }).catch(function () { });

  // ---------- formatting ----------
  function esc(s) { return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]; }); }
  function n(x) { return x == null ? "-" : Number(x).toLocaleString("en-US"); }
  function pct(x) { return x == null ? "-" : (Math.round(x * 10) / 10).toFixed(1) + "%"; }
  function dur(ms) { if (ms == null) return "-"; var s = Math.round(ms / 1000); return s < 60 ? s + " s" : Math.floor(s / 60) + " m " + String(s % 60).padStart(2, "0") + " s"; }
  function secs(s) { return s == null ? "-" : s < 60 ? s + " s" : s < 3600 ? Math.floor(s / 60) + " m " + (s % 60) + " s" : Math.floor(s / 3600) + " h " + Math.floor(s % 3600 / 60) + " m"; }
  function hhmm(t) { var d = new Date(t); return String(d.getHours()).padStart(2, "0") + ":" + String(d.getMinutes()).padStart(2, "0"); }
  function utcDay(ms) { return new Date(ms).toISOString().slice(0, 10); }
  function v(key, text) { return '<span data-v="' + key + '">' + text + "</span>"; }

  // ---------- unlock ----------
  async function unlockWith(key) {
    var buf = await (await fetch("key.bin?t=" + Date.now(), { cache: "no-store" })).arrayBuffer();
    var j = JSON.parse(new TextDecoder().decode(await C.decrypt(key, buf)));   // throws on a wrong key: nothing is sent anywhere
    API = String(j.api).replace(/\/$/, ""); READ = j.readKey;
    $("gate").hidden = true; $("app").hidden = false; $("lock").hidden = false;
    await loadGames(); show(UI.tab);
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

  // ---------- API ----------
  function range() { var to = Date.now(), days = +UI.days; return { from: utcDay(to - (days - 1) * 86400000), to: utcDay(to) }; }
  function params(extra) {
    var r = range(), p = { game: UI.game, from: r.from, to: r.to };
    if (UI.src !== "all") p.src = UI.src; if (UI.country !== "all") p.country = UI.country; if (UI.test) p.showTest = 1;
    for (var k in extra) if (extra[k] != null) p[k] = extra[k];
    return p;
  }
  async function q(report, p) {
    var r = await fetch(API + "/v1/q/" + report + "?" + new URLSearchParams(p), { headers: { "X-PL-Read": READ }, cache: "no-store" });
    if (!r.ok) throw new Error(report + " " + r.status);
    return r.json();
  }
  async function loadGames() {
    var g = (await q("games", {})).games || [];
    var sel = $("fGame"); sel.innerHTML = g.map(function (x) { return "<option>" + esc(x.game) + "</option>"; }).join("") || "<option value=''>(no games yet)</option>";
    if (!g.some(function (x) { return x.game === UI.game; })) UI.game = g.length ? g[0].game : "";
    sel.value = UI.game;
    $("fSrc").value = UI.src; $("fDays").value = UI.days; $("fTest").checked = !!UI.test;
    await loadCountries();
  }
  async function loadCountries() {
    if (!UI.game) return;
    try {
      var a = await q("audience", params({ country: null }));
      var list = (a.country || []).map(function (c) { return c.k; });
      if (UI.country !== "all" && list.indexOf(UI.country) < 0) list.push(UI.country);
      $("fCountry").innerHTML = "<option value='all'>All countries</option>" + list.map(function (c) { return "<option>" + esc(c) + "</option>"; }).join("");
      $("fCountry").value = UI.country;
    } catch (e) { }
  }
  ["fGame", "fSrc", "fDays", "fCountry"].forEach(function (id) {
    $(id).addEventListener("change", function () { var k = { fGame: "game", fSrc: "src", fDays: "days", fCountry: "country" }[id]; UI[k] = this.value; saveUI(); if (id === "fGame") { UI.country = "all"; loadCountries(); } refresh(); });
  });
  $("fTest").addEventListener("change", function () { UI.test = this.checked; saveUI(); refresh(); });
  $("refresh").onclick = function () { refresh(); };
  Array.prototype.forEach.call(document.querySelectorAll(".tabs button"), function (b) { b.onclick = function () { show(b.dataset.tab); }; });

  function show(tab) {
    UI.tab = tab; saveUI();
    Array.prototype.forEach.call(document.querySelectorAll(".tabs button"), function (b) { b.setAttribute("aria-selected", b.dataset.tab === tab ? "true" : "false"); });
    $("view").innerHTML = cache[key()] ? cache[key()] : '<div class="empty">Loading...</div>'; if (cache[key()]) drawCharts(charts[key()]);
    refresh();
  }
  function key() { return [UI.tab, UI.game, UI.src, UI.days, UI.country, UI.test ? 1 : 0, UI.by].join("|"); }
  async function refresh() {
    clearTimeout(timer);
    if (!UI.game) { $("view").innerHTML = '<div class="empty">No game sends live data yet. Register one with <code>node Tools/PlayerLens/live/admin.mjs add-game &lt;Name&gt;</code>.</div>'; return; }
    var k = key(), tab = UI.tab;
    try {
      loading = true;
      SPECS = []; var html = await RENDER[tab](), specs = SPECS;
      if (k !== key()) return;   // the viewer switched tab / filter meanwhile
      cache[k] = html; charts[k] = specs; $("view").innerHTML = html; drawCharts(specs); bindView(tab);
      lastOk = Date.now(); $("stale").hidden = true; $("upd").textContent = "Updated " + hhmm(lastOk);
    } catch (e) {
      $("stale").hidden = false; $("stale").textContent = lastOk ? "Cannot reach the analytics server - showing numbers from " + hhmm(lastOk) + " (stale since then)." : "Cannot reach the analytics server: " + e.message;
      if (cache[k]) { $("view").innerHTML = cache[k]; drawCharts(charts[k]); bindView(tab); }
    } finally {
      loading = false;
      timer = setTimeout(refresh, tab === "realtime" ? REFRESH_FAST : REFRESH_SLOW);
    }
  }

  // ---------- charts (inline SVG, single axis, thin marks, hover tooltip on every mark) ----------
  // axis: 4 steps of a 1-2-5 step, so tick labels are distinct integers (a max of 2 once printed "2, 2, 1, 1, 0")
  function niceMax(m) { var raw = Math.max(1, m) / 4, p = Math.pow(10, Math.floor(Math.log10(raw))), f = raw / p, st = Math.max(1, (f <= 1 ? 1 : f <= 2 ? 2 : f <= 5 ? 5 : 10) * p); return st * 4; }
  // Charts are drawn AFTER the html is on the page, at their own box's pixel width (no viewBox scaling): 11 px axis text stays 11 px.
  // (2026-11-29: sizing from the whole view drew a 1110 px chart into a one-third card on desktop and cut off the newest bars.)
  function placeholder(draw) { SPECS.push(draw); return '<div class="chartbox" data-c="' + (SPECS.length - 1) + '"></div>'; }
  function drawCharts(specs) {
    Array.prototype.forEach.call(document.querySelectorAll("#view .chartbox"), function (box) {
      var f = specs && specs[+box.dataset.c]; if (!f) return;
      box.innerHTML = f(Math.max(200, box.clientWidth || 300));
    });
  }
  function barChart(items, opt) { return placeholder(function (W) { return drawBar(items, opt, W); }); }
  function lineChart(xs, series, opt) { return placeholder(function (W) { return drawLine(xs, series, opt, W); }); }
  function drawBar(items, opt, W) {   // items: [{label, value, tip}]
    var H = opt && opt.h || 180, L = 36, B = 22, T = 8, max = niceMax(Math.max.apply(null, items.map(function (i) { return i.value; }).concat([0])));
    var bw = (W - L) / Math.max(1, items.length), s = '<svg class="chart" width="' + W + '" height="' + H + '" role="img" aria-label="' + esc(opt && opt.aria || "bar chart") + '">';
    for (var g = 0; g <= 4; g++) { var y = T + (H - T - B) * (1 - g / 4); s += '<line class="gridl" x1="' + L + '" x2="' + W + '" y1="' + y + '" y2="' + y + '"/><text class="axis" x="' + (L - 6) + '" y="' + (y + 4) + '" text-anchor="end">' + n(Math.round(max * g / 4)) + "</text>"; }
    var every = Math.ceil(items.length / 12);
    items.forEach(function (it, i) {
      var h = (H - T - B) * it.value / max, w = Math.min(56, Math.max(1, bw - Math.min(4, bw * 0.3))), x = L + i * bw + (bw - w) / 2, y = H - B - h, r = Math.min(4, w / 2, h);   // a bar never wider than 56 px (one level filled the whole chart)
      if (h > 0) s += '<path fill="var(--series-1)" d="M' + x + "," + (H - B) + "V" + (y + r) + "Q" + x + "," + y + " " + (x + r) + "," + y + "H" + (x + w - r) + "Q" + (x + w) + "," + y + " " + (x + w) + "," + (y + r) + "V" + (H - B) + 'Z"/>';
      s += '<rect class="hit" x="' + (L + i * bw) + '" y="' + T + '" width="' + bw + '" height="' + (H - T - B) + '" data-tip="' + esc(it.tip || it.label + ": " + n(it.value)) + '"/>';
      if (i % every === 0) s += '<text class="axis" x="' + (L + i * bw + bw / 2) + '" y="' + (H - 6) + '" text-anchor="middle">' + esc(it.label) + "</text>";
    });
    return s + "</svg>";
  }
  function drawLine(xs, series, opt, W) {   // series: [{name, color, values}]
    var H = 200, L = 40, B = 22, T = 10, all = [0];
    series.forEach(function (s) { all = all.concat(s.values); });
    var max = niceMax(Math.max.apply(null, all)), step = (W - L) / Math.max(1, xs.length - 1), X = function (i) { return xs.length === 1 ? L + (W - L) / 2 : L + i * step; }, Y = function (val) { return T + (H - T - B) * (1 - val / max); };
    var s = '<svg class="chart" width="' + W + '" height="' + H + '" role="img" aria-label="' + esc(opt.aria) + '">';
    for (var g = 0; g <= 4; g++) { var y = Y(max * g / 4); s += '<line class="gridl" x1="' + L + '" x2="' + W + '" y1="' + y + '" y2="' + y + '"/><text class="axis" x="' + (L - 6) + '" y="' + (y + 4) + '" text-anchor="end">' + n(Math.round(max * g / 4)) + "</text>"; }
    series.forEach(function (se) {
      s += '<polyline fill="none" stroke="' + se.color + '" stroke-width="2" stroke-linejoin="round" stroke-linecap="round" points="' + se.values.map(function (val, i) { return X(i) + "," + Y(val); }).join(" ") + '"/>';
      if (xs.length <= 31) se.values.forEach(function (val, i) { s += '<circle cx="' + X(i) + '" cy="' + Y(val) + '" r="3" fill="' + se.color + '" stroke="var(--surface-1)" stroke-width="2"/>'; });
    });
    var every = Math.ceil(xs.length / 8), hw = xs.length > 1 ? step : W - L;
    xs.forEach(function (x, i) {
      var tip = x + series.map(function (se) { return "\n" + se.name + ": " + n(se.values[i]); }).join("");
      s += '<rect class="hit" x="' + (X(i) - hw / 2) + '" y="' + T + '" width="' + hw + '" height="' + (H - T - B) + '" data-tip="' + esc(tip) + '"/>';
      if (i % every === 0 || i === xs.length - 1) s += '<text class="axis" x="' + X(i) + '" y="' + (H - 6) + '" text-anchor="' + (i === xs.length - 1 && xs.length > 1 ? "end" : i === 0 && xs.length > 1 ? "start" : "middle") + '">' + esc(x.slice(5)) + "</text>";
    });
    return s + "</svg>";
  }
  function legend(series) { return '<div class="legend">' + series.map(function (s) { return '<span><i style="background:' + s.color + '"></i>' + esc(s.name) + "</span>"; }).join("") + "</div>"; }
  function table(head, rows, cls) { return '<div class="scroll"><table class="tbl ' + (cls || "") + '"><thead><tr>' + head.map(function (h) { return "<th" + (h.num ? ' class="num"' : "") + ">" + esc(typeof h === "string" ? h : h.t) + "</th>"; }).join("") + "</tr></thead><tbody>" + rows.join("") + "</tbody></table></div>"; }
  function empty(t) { return '<div class="empty">' + esc(t) + "</div>"; }

  // ---------- reports ----------
  var RENDER = {
    realtime: async function () {
      var r = await q("realtime", params({ from: null, to: null }));
      var bars = r.bars.map(function (b) { return { label: hhmm(b.t), value: b.users, tip: hhmm(b.t) + "-" + hhmm(b.t + 300000) + "\nPlayers: " + b.users }; });
      return '<div class="grid"><div class="card"><h3>Players in the last 30 minutes</h3><div class="hero">' + v("realtime.users30", n(r.users30)) + '</div><p class="muted">Last event ' + v("realtime.lastEventAgeS", r.lastEventAgeS == null ? "never" : secs(r.lastEventAgeS)) + ' ago</p>' +
        barChart(bars, { aria: "Players per 5 minutes", h: 150 }) + '</div><div class="card"><h3>Countries (last 30 min)</h3>' +
        (r.countries.length ? table([{ t: "Country" }, { t: "Players", num: 1 }], r.countries.map(function (c) { return "<tr><td>" + esc(c.c) + '</td><td class="num">' + v("realtime.country." + c.c, n(c.n)) + "</td></tr>"; })) : empty("Nobody is playing right now.")) +
        '</div><div class="card"><h3>Top events today (UTC)</h3>' + (r.eventsToday.length ? table([{ t: "Event" }, { t: "Count", num: 1 }], r.eventsToday.map(function (e) { return "<tr><td>" + esc(e.n) + '</td><td class="num">' + n(e.c) + "</td></tr>"; })) : empty("No events today.")) + "</div></div>";
    },
    overview: async function () {
      var o = await q("overview", params());
      var tiles = [["DAU (" + o.to + ")", "overview.dau", n(o.dau)], ["WAU", "overview.wau", n(o.wau)], ["MAU", "overview.mau", n(o.mau)], ["New players", "overview.newPlayers", n(o.newPlayers)], ["Sessions / player / day", "overview.sessionsPerPlayer", o.sessionsPerPlayer], ["Engagement / player / day", "overview.engagedSPerPlayer", secs(o.engagedSPerPlayer)]];
      var xs = o.series.map(function (s) { return s.day; }), S = [{ name: "Daily players", color: "var(--series-1)", values: o.series.map(function (s) { return s.dau; }) }, { name: "New players", color: "var(--series-2)", values: o.series.map(function (s) { return s.new; }) }];
      return '<div class="tiles">' + tiles.map(function (t) { return '<div class="tile"><div class="k">' + esc(t[0]) + '</div><div class="v">' + v(t[1], t[2]) + "</div></div>"; }).join("") + "</div>" +
        '<div class="card"><h3>Players per day</h3>' + legend(S) + lineChart(xs, S, { aria: "Daily and new players per day" }) + "</div>" +
        '<div class="card" style="margin-top:12px"><h3>Per day</h3>' + table([{ t: "Day" }, { t: "Players", num: 1 }, { t: "New", num: 1 }, { t: "Sessions", num: 1 }, { t: "Engaged / player", num: 1 }], o.series.slice().reverse().map(function (s) { return "<tr><td>" + s.day + '</td><td class="num">' + n(s.dau) + '</td><td class="num">' + n(s.new) + '</td><td class="num">' + n(s.sessions) + '</td><td class="num">' + secs(s.dau ? Math.round(s.engagedS / s.dau) : 0) + "</td></tr>"; })) + "</div>";
    },
    retention: async function () {
      var p = params({ by: UI.by }), all = await q("retention", params({ by: "all" })), r = await q("retention", p);
      var cell = function (c, tag) {
        if (c === null || c === undefined) return '<td class="cell muted" title="Not enough days yet">…</td>';
        if (!c.base) return '<td class="cell muted">-</td>';
        var x = 100 * c.k / c.base, a = Math.min(0.85, 0.08 + x / 60);
        return '<td class="cell" style="background:rgba(var(--seq-rgb),' + a.toFixed(2) + ");color:" + (a > 0.5 ? "#fff" : "inherit") + '" title="' + c.k + " of " + c.base + ' players">' + (tag ? v(tag, x.toFixed(1) + "%") : x.toFixed(1) + "%") + "</td>";
      };
      var head = [{ t: "Installs (cohort)" }, { t: "Players", num: 1 }].concat(RET_DAYS.map(function (d) { return { t: "D" + d }; }));
      var a0 = all.rows[0];
      var top = a0 ? "<tr><td><b>All in range</b></td><td class='num'>" + v("retention.installs", n(a0.installs)) + "</td>" + RET_DAYS.map(function (d) { return cell(a0.d[d], "retention.all.D" + d); }).join("") + "</tr>" : "";
      var rows = r.rows.slice().reverse().map(function (x) { return "<tr><td>" + esc(x.cohort) + "</td><td class='num'>" + n(x.installs) + "</td>" + RET_DAYS.map(function (d) { return cell(x.d[d]); }).join("") + "</tr>"; });
      var seg = '<div class="seg" role="group" aria-label="Cohort size">' + ["day", "week", "all"].map(function (b) { return '<button type="button" data-by="' + b + '" aria-pressed="' + (UI.by === b) + '">' + { day: "By day", week: "By week", all: "Total" }[b] + "</button>"; }).join("") + "</div>";
      return '<div class="card"><h3>Retention: share of players who came back on day N after install (' + esc(all.from) + " .. " + esc(all.to) + ")</h3>" + seg +
        (a0 ? table(head, [top].concat(UI.by === "all" ? [] : rows)) : empty("No installs in this period.")) + '<p class="muted">… = the cohort is not old enough for that day yet.</p></div>';
    },
    levels: async function () {
      var l = await q("levels", params());
      if (!l.rows.length) return '<div class="card">' + empty("No level events in this period.") + "</div>";
      var bars = l.rows.map(function (r) { return { label: "L" + r.level, value: r.starts, tip: "Level " + r.level + "\nStarts: " + n(r.starts) + "\nWin " + pct(r.winPct) + "  Fail " + pct(r.failPct) + "  Quit " + pct(r.quitPct) }; });
      var head = [{ t: "Level" }, { t: "Starts", num: 1 }, { t: "Wins", num: 1 }, { t: "Fails", num: 1 }, { t: "Quits", num: 1 }, { t: "Win %", num: 1 }, { t: "Fail %", num: 1 }, { t: "Quit %", num: 1 }, { t: "Avg win time", num: 1 }, { t: "" }];
      var rows = l.rows.map(function (r) {
        var thin = r.starts < l.minStarts;
        return "<tr" + (thin ? ' class="muted"' : "") + "><td>" + esc(r.level) + '</td><td class="num">' + v("levels." + r.level + ".starts", n(r.starts)) + '</td><td class="num">' + n(r.wins) + '</td><td class="num">' + n(r.fails) + '</td><td class="num">' + n(r.quits) + '</td><td class="num">' + pct(r.winPct) + '</td><td class="num">' + v("levels." + r.level + ".failPct", pct(r.failPct)) + '</td><td class="num">' + pct(r.quitPct) + '</td><td class="num">' + dur(r.avgWinMs) + "</td><td>" + (r.spike ? '<span class="flag">jump vs previous level</span>' : "") + "</td></tr>";
      });
      return '<div class="card"><h3>Starts per level</h3>' + barChart(bars, { aria: "Level starts" }) + '</div><div class="card" style="margin-top:12px"><h3>Level funnel (fail % = fails / (wins + fails); grey rows have fewer than ' + l.minStarts + " starts)</h3>" + table(head, rows) + "</div>";
    },
    events: async function () {
      var e = await q("events", params());
      if (!e.rows.length) return '<div class="card">' + empty("No events in this period.") + "</div>";
      var max = Math.max.apply(null, e.rows.map(function (r) { return r.n; }));
      var rows = e.rows.map(function (r) { return '<tr class="click" data-ev="' + esc(r.name) + '"><td>' + esc(r.name) + '</td><td class="num">' + v("events." + r.name, n(r.n)) + '</td><td style="width:40%"><span class="sharebar" style="width:' + (100 * r.n / max).toFixed(1) + '%"></span></td></tr>'; });
      return '<div class="grid"><div class="card"><h3>Events (click one for its parameters)</h3>' + table([{ t: "Event" }, { t: "Count", num: 1 }, { t: "" }], rows) + '</div><div class="card" id="evDetail"><h3>Parameters</h3>' + empty("Pick an event.") + "</div></div>";
    },
    audience: async function () {
      var a = await q("audience", params());
      var block = function (k, title) {
        var rows = (a[k] || []).slice(0, 15).map(function (r) { return "<tr><td>" + esc(r.k) + '</td><td class="num">' + v("audience." + k + "." + r.k, n(r.players)) + '</td><td class="num">' + pct(r.share) + '</td><td style="width:35%"><span class="sharebar" style="width:' + (r.share || 0) + '%"></span></td></tr>'; });
        return '<div class="card"><h3>' + title + "</h3>" + (rows.length ? table([{ t: title }, { t: "Players", num: 1 }, { t: "Share", num: 1 }, { t: "" }], rows) : empty("No players.")) + "</div>";
      };
      return '<div class="grid">' + block("country", "Country") + block("src", "Source") + block("os", "OS") + block("model", "Device / browser") + block("build", "Build (first seen)") + "</div>";
    },
    errors: async function () {
      var e = await q("errors", params());
      return '<div class="card"><h3>Errors (top 50)</h3>' + (e.rows.length ? table([{ t: "Message" }, { t: "Build" }, { t: "Count", num: 1 }], e.rows.map(function (r, i) { return '<tr><td style="white-space:normal;word-break:break-word">' + esc(r.msg) + "</td><td>" + esc(r.build) + '</td><td class="num">' + v("errors." + i, n(r.n)) + "</td></tr>"; })) : empty("No errors in this period.")) + "</div>";
    },
  };

  function bindView(tab) {
    if (tab === "retention") Array.prototype.forEach.call(document.querySelectorAll("[data-by]"), function (b) { b.onclick = function () { UI.by = b.dataset.by; saveUI(); refresh(); }; });
    if (tab === "events") Array.prototype.forEach.call(document.querySelectorAll("[data-ev]"), function (tr) {
      tr.onclick = async function () {
        var box = $("evDetail"); box.innerHTML = "<h3>" + esc(tr.dataset.ev) + "</h3>" + empty("Loading...");
        try {
          var d = await q("event", params({ name: tr.dataset.ev }));
          box.innerHTML = "<h3>Parameters of " + esc(d.name) + "</h3>" + (d.params.length ? d.params.map(function (p) {
            return "<p class='muted'>" + esc(p.key) + (p.sum ? " (sum " + n(p.sum) + ")" : "") + "</p>" + table([{ t: "Value" }, { t: "Count", num: 1 }], p.values.slice(0, 20).map(function (x) { return "<tr><td>" + esc(x.val) + '</td><td class="num">' + n(x.n) + "</td></tr>"; }));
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
  document.addEventListener("visibilitychange", function () { if (!document.hidden && API) refresh(); });
  var rz = 0, lastW = 0; addEventListener("resize", function () { clearTimeout(rz); rz = setTimeout(function () { var w = $("view").clientWidth; if (API && Math.abs(w - lastW) > 40) { lastW = w; drawCharts(charts[key()]); } }, 300); });
})();
