/* RemoteConfig editor (spec Tools/RemoteConfig/Docs/Specs/RC-01 §6). Unlock = the team space key (localStorage pf_key or the Team
 * password + ../meta.json) decrypts key.bin = {api, editKey}; every call is <api>/v1/e/... with header X-RC-Key (the Worker allows
 * this origin only). Drafts live in memory per game + version (switching versions keeps them; a dot marks a version with drafts).
 * Publish = review of every changed path + the server check, then PUT with base = the revision the draft started from; a 409 offers
 * "apply my changes on top of the new revision". No browser dialogs (alert / confirm) anywhere: the page gate drives it headless. */
(function () {
  "use strict";
  var C = window.PFCrypto, $ = function (id) { return document.getElementById(id); };
  var API = null, KEY = null, S = { games: [], game: null, version: null, tab: "cfg", drafts: {}, lvlSel: null, lvlMode: "form" };
  var SECT = { features: "Фичи: включить / выключить", balance: "Баланс", ads: "Реклама: места и частота", rewards: "Награды", iap: "Покупки (IAP)" };
  function lsGet(k) { try { return localStorage.getItem(k); } catch (e) { return null; } }
  function lsSet(k, v) { try { if (v == null) localStorage.removeItem(k); else localStorage.setItem(k, v); } catch (e) { } }
  var UI = (function () { try { return JSON.parse(lsGet("rc_ui") || "{}"); } catch (e) { return {}; } })();
  function saveUI() { lsSet("rc_ui", JSON.stringify({ game: S.game, version: S.version, tab: S.tab })); }
  var qs = new URLSearchParams(location.search);
  if (qs.get("theme") === "light" || qs.get("theme") === "dark") document.documentElement.dataset.theme = qs.get("theme");
  else fetch("../space.json", { cache: "no-store" }).then(function (r) { return r.json(); }).then(function (s) { if (!document.documentElement.dataset.theme) document.documentElement.dataset.theme = s.mode === "light" ? "light" : "dark"; }).catch(function () { });

  // ---------- small helpers ----------
  function esc(s) { return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]; }); }
  function el(tag, attrs, kids) {
    var e = document.createElement(tag);
    for (var k in attrs || {}) { var v = attrs[k]; if (v == null || v === false) continue; if (k === "text") e.textContent = v; else if (k === "html") e.innerHTML = v; else if (k.slice(0, 2) === "on") e.addEventListener(k.slice(2), v); else e.setAttribute(k, v === true ? "" : v); }
    (kids || []).forEach(function (c) { if (c != null) e.appendChild(typeof c === "string" ? document.createTextNode(c) : c); });
    return e;
  }
  function typeOf(v) { return v === null ? "null" : Array.isArray(v) ? "array" : typeof v; }
  function isObj(v) { return v !== null && typeof v === "object" && !Array.isArray(v); }
  function clone(v) { return v === undefined ? undefined : JSON.parse(JSON.stringify(v)); }
  function canon(v) { return JSON.stringify(v, null, 2) + "\n"; }
  function same(a, b) { return JSON.stringify(a) === JSON.stringify(b); }
  function getPath(o, p) { if (!p) return o; var c = o, s = p.split("."); for (var i = 0; i < s.length; i++) { if (c == null || typeof c !== "object") return undefined; c = c[s[i]]; } return c; }
  function setPath(o, p, v) { var s = p.split("."), c = o; for (var i = 0; i < s.length - 1; i++) { if (c[s[i]] == null || typeof c[s[i]] !== "object") c[s[i]] = {}; c = c[s[i]]; } if (v === undefined) { if (Array.isArray(c)) c.splice(+s[s.length - 1], 1); else delete c[s[s.length - 1]]; } else c[s[s.length - 1]] = v; }
  function short(v) { if (v === undefined) return "нет"; var s = JSON.stringify(v); return s.length > 80 ? s.slice(0, 77) + "..." : s; }
  function when(ts) { var d = new Date(ts); return d.toLocaleDateString("ru-RU") + " " + d.toLocaleTimeString("ru-RU", { hour: "2-digit", minute: "2-digit" }); }
  function diff(a, b, path, out) {
    out = out || []; path = path || "";
    if (isObj(a) && isObj(b)) { var ks = {}; Object.keys(a).concat(Object.keys(b)).forEach(function (k) { ks[k] = 1; }); Object.keys(ks).forEach(function (k) { diff(a[k], b[k], path ? path + "." + k : k, out); }); return out; }
    if (!same(a, b)) out.push({ path: path || "(весь документ)", from: a, to: b });
    return out;
  }
  // schema (same rules as Tools/RemoteConfig/core/schema.mjs; the server checks again on publish)
  function fieldFor(schema, path) {
    var f = (schema && schema.fields) || {}; if (f[path]) return f[path];
    var segs = path.split("."), best = null, bs = 1e9;
    Object.keys(f).forEach(function (k) { var ks = k.split("."); if (ks.length !== segs.length) return; var st = 0; for (var i = 0; i < ks.length; i++) { if (ks[i] === "*") st++; else if (ks[i] !== segs[i]) return; } if (st < bs) { best = f[k]; bs = st; } });
    return best;
  }
  function checkOne(f, v) {
    var t = typeOf(v);
    if (!f) return null;
    switch (f.type) {
      case "boolean": if (t !== "boolean") return "нужно да / нет"; break;
      case "integer": if (t !== "number" || !Number.isInteger(v)) return "нужно целое число"; break;
      case "number": if (t !== "number" || !isFinite(v)) return "нужно число"; break;
      case "string": if (t !== "string") return "нужна строка"; if (f.pattern && !new RegExp(f.pattern).test(v)) return "не подходит под шаблон " + f.pattern; break;
      case "enum": if ((f.enum || []).indexOf(v) < 0) return "допустимо: " + (f.enum || []).join(", "); break;
      default: return null;
    }
    if (t === "number") { if (f.min != null && v < f.min) return "меньше минимума " + f.min; if (f.max != null && v > f.max) return "больше максимума " + f.max; }
    return null;
  }
  function fieldError(D, path, v) {
    var f = fieldFor(D.schema.live, path), e = checkOne(f, v);
    if (e) return e;
    if (!f) { var old = getPath(D.cfg.live, path); if (old !== undefined && old !== null && v !== null && typeOf(old) !== typeOf(v)) return "тип изменился: был " + typeOf(old) + ", стал " + typeOf(v); }
    return null;
  }
  function allErrors(D, root, base) {
    var out = [];
    (function walk(v, p) {
      if (p && !isObj(v) && !Array.isArray(v)) { var e = fieldError(D, p, v); if (e) out.push({ path: p, error: e }); }
      if (isObj(v)) Object.keys(v).forEach(function (k) { walk(v[k], p ? p + "." + k : k); });
      else if (Array.isArray(v)) v.forEach(function (x, i) { walk(x, p ? p + "." + i : String(i)); });
    })(root, base || "");
    return out;
  }
  function toast(msg, bad) { var t = $("toast"); t.textContent = msg; t.className = "toast" + (bad ? " err" : ""); t.hidden = false; clearTimeout(toast.t); toast.t = setTimeout(function () { t.hidden = true; }, bad ? 5000 : 2600); }
  function who() { return ($("who").value || "").trim(); }

  // ---------- API ----------
  function api(method, route, body) {
    return fetch(API + "/v1/e/" + route, { method: method, headers: { "X-RC-Key": KEY, "Content-Type": "application/json" }, body: body ? JSON.stringify(body) : undefined, cache: "no-store" })
      .then(function (r) { return r.json().catch(function () { return {}; }).then(function (j) { if (!r.ok) { var e = new Error(j.error || ("HTTP " + r.status)); e.status = r.status; e.body = j; throw e; } return j; }); });
  }
  function q(o) { return new URLSearchParams(o).toString(); }

  // ---------- unlock ----------
  async function unlockWith(key) {
    var buf = await (await fetch("key.bin?t=" + Date.now(), { cache: "no-store" })).arrayBuffer();
    var j = JSON.parse(new TextDecoder().decode(await C.decrypt(key, buf)));   // throws on a wrong key: nothing is sent anywhere
    API = String(j.api).replace(/\/$/, ""); KEY = j.editKey;
    $("gate").hidden = true; $("app").hidden = false; $("lock").hidden = false; $("whoBox").hidden = false;
    $("who").value = lsGet("rc_who") || "";
    await loadGames(UI.game, UI.version);
  }
  $("gateForm").addEventListener("submit", async function (e) {
    e.preventDefault(); $("err").textContent = "";
    try {
      var meta = await (await fetch("../meta.json?t=" + Date.now(), { cache: "no-store" })).json(), k = await C.deriveKey($("pw").value, meta);
      await unlockWith(k); if ($("rem").checked) lsSet("pf_key", await C.exportKey(k));
    } catch (err) { $("err").textContent = "Неверный пароль"; }
  });
  $("lock").onclick = function () { lsSet("pf_key", null); location.reload(); };
  $("who").addEventListener("input", function () { lsSet("rc_who", who()); $("whoBox").classList.remove("need"); });
  var saved = lsGet("pf_key");
  if (saved) C.importKey(saved).then(unlockWith).catch(function () { $("gate").hidden = false; }); else $("gate").hidden = false;

  // ---------- games + versions ----------
  async function loadGames(pickGame, pickVersion) {
    S.games = (await api("GET", "games")).games.filter(function (g) { return g.game !== "SmokeTest"; });
    renderGames();
    var g = S.games.find(function (x) { return x.game === pickGame; }) || null;
    if (g) await selectGame(g.game, pickVersion); else { $("empty").hidden = false; $("gameView").hidden = true; }
  }
  function renderGames() {
    var f = ($("gSearch").value || "").toLowerCase(), box = $("gList"); box.innerHTML = "";
    S.games.filter(function (g) { return !f || (g.game + " " + g.title).toLowerCase().indexOf(f) >= 0; }).forEach(function (g) {
      box.appendChild(el("button", { type: "button", role: "listitem", "aria-current": g.game === S.game ? "true" : "false", "data-game": g.game, onclick: function () { selectGame(g.game); } },
        [el("span", { class: "t", text: g.title || g.game }), el("span", { class: "n", text: g.game + " · " + g.versions.length + " верс." })]));
    });
    if (!box.children.length) box.appendChild(el("div", { class: "muted", text: S.games.length ? "Ничего не найдено" : "Игр пока нет" }));
  }
  $("gSearch").addEventListener("input", renderGames);
  $("gAdd").onclick = function () { $("gForm").hidden = false; $("gAdd").hidden = true; $("gName").focus(); };
  $("gCancel").onclick = function () { $("gForm").hidden = true; $("gAdd").hidden = false; $("gErr").textContent = ""; };
  $("gForm").addEventListener("submit", async function (e) {
    e.preventDefault(); $("gErr").textContent = "";
    try {
      var name = $("gName").value.trim();
      await api("POST", "game", { game: name, title: $("gTitle").value.trim() || name, author: who() });
      $("gForm").hidden = true; $("gAdd").hidden = false; $("gName").value = ""; $("gTitle").value = "";
      await loadGames(name); toast("Игра создана. Теперь создайте её первую версию.");
      $("vForm").hidden = false; $("vName").value = "1.0.0"; $("vName").focus();
    } catch (err) { $("gErr").textContent = err.message; }
  });
  function gameRec() { return S.games.find(function (g) { return g.game === S.game; }); }
  async function selectGame(game, pickVersion) {
    S.game = game; renderGames();
    var g = gameRec(); $("empty").hidden = true; $("gameView").hidden = false;
    $("gT").textContent = g.title || g.game; $("gN").textContent = g.game; renderFlags();
    var v = g.versions.find(function (x) { return x.version === pickVersion; }) || g.versions[g.versions.length - 1];
    if (v) await selectVersion(v.version); else { S.version = null; renderVersions(); showTab(null); }
    saveUI();
  }
  // ---------- RC-05 game controls ----------
  function renderFlags() {
    var g = gameRec(), f = (g && g.flags) || { remoteOn: true, murkaTune: false };
    $("fRemote").checked = f.remoteOn; $("fMurka").checked = f.murkaTune; $("fErr").textContent = "";
    $("offBanner").hidden = f.remoteOn; $("gCtl").classList.toggle("off", !f.remoteOn);
    $("fInfo").textContent = f.ts ? "последнее переключение: " + (f.author || "—") + ", " + when(f.ts) : "";
  }
  function flagSwitch(id, key) {
    $(id).addEventListener("change", async function () {
      var inp = this, want = inp.checked; $("fErr").textContent = "";
      if (!who()) { inp.checked = !want; $("whoBox").classList.add("need"); $("fErr").textContent = "Впишите своё имя вверху страницы: оно попадёт в историю."; return; }
      inp.disabled = true;
      try {
        var body = { game: S.game, author: who(), source: "web" }; body[key] = want;
        var r = await api("POST", "flags", body), g = gameRec();
        g.flags = { remoteOn: r.remoteOn, murkaTune: r.murkaTune, ts: r.ts, author: r.author }; renderFlags();
        toast(key === "remoteOn" ? (want ? "Remote config включён" : "Remote config выключен: игры возьмут встроенный конфиг") : (want ? "Мурке разрешено подстраивать параметры" : "Мурка больше не меняет параметры"));
      } catch (e) { inp.checked = !want; $("fErr").textContent = e.message; }
      inp.disabled = false;
    });
  }
  flagSwitch("fRemote", "remoteOn"); flagSwitch("fMurka", "murkaTune");
  function dk() { return S.game + "/" + S.version; }
  function D() { return S.drafts[dk()]; }
  function dirty(d) { if (!d) return false; if (d.cfg.bad || !same(d.cfg.live, d.cfg.work)) return true; for (var id in d.lv) if (lvDirty(d.lv[id])) return true; return false; }
  function lvDirty(l) { return l && (l.bad || !same(l.live, l.work)); }
  function renderVersions() {
    var g = gameRec(), box = $("vList"); box.innerHTML = "";
    g.versions.forEach(function (v) {
      var d = S.drafts[S.game + "/" + v.version];
      var vs = (v.verify && v.verify.state) || "empty";
      box.appendChild(el("button", { type: "button", class: "chip", "aria-pressed": v.version === S.version ? "true" : "false", "data-version": v.version, "data-state": vs, title: (VSTATE[vs] || "") + (v.last ? " · последняя правка: " + v.last.author + ", " + when(v.last.ts) : ""), onclick: function () { selectVersion(v.version); } },
        [el("span", { class: "vdot " + vs, "aria-hidden": "true" }), v.version, dirty(d) ? el("span", { class: "dot", title: "есть неопубликованные правки" }) : null]));
    });
    if (!g.versions.length) box.appendChild(el("span", { class: "muted", text: "версий нет" }));
    var sel = $("vFrom"); sel.innerHTML = "";
    g.versions.slice().reverse().forEach(function (v) { sel.appendChild(el("option", { value: v.version, text: v.version })); });
    sel.appendChild(el("option", { value: "", text: "шаблон (стартовый конфиг)" }));
    sel.appendChild(el("option", { value: "__blank", text: "пустой конфиг { } (новая версия с другим конфигом)" }));
  }
  $("vAdd").onclick = function () { $("vForm").hidden = false; $("vName").focus(); };
  $("vCancel").onclick = function () { $("vForm").hidden = true; $("vErr").textContent = ""; };
  $("vForm").addEventListener("submit", async function (e) {
    e.preventDefault(); $("vErr").textContent = "";
    try {
      var ver = $("vName").value.trim();
      var fr = $("vFrom").value;
      await api("POST", "version", { game: S.game, version: ver, from: fr === "__blank" ? "" : fr, blank: fr === "__blank" || undefined, author: who(), source: "web" });
      $("vForm").hidden = true; $("vName").value = ""; await loadGames(S.game, ver); toast("Версия " + ver + " создана");
    } catch (err) { $("vErr").textContent = err.message; }
  });

  // The draft key is taken BEFORE the awaits: a quick switch 1.0.0 -> 1.1.0 -> 1.0.0 once let the slow 1.1.0 load land under the key of
  // the version shown by then and wiped the 1.0.0 draft (page gate «draft survives a version switch»). A stale load is dropped.
  async function selectVersion(ver) {
    S.version = ver; renderVersions();
    var key = S.game + "/" + ver, game = S.game;
    if (!S.drafts[key]) {
      var docs = (await api("GET", "docs?" + q({ game: game, version: ver }))).docs;
      var cfg = docs.find(function (d) { return d.path === "config.json"; }), sch = docs.find(function (d) { return d.path === "schema.json"; });
      var c = cfg ? await api("GET", "doc?" + q({ game: game, version: ver, path: "config.json" })) : null;
      var s = sch ? await api("GET", "doc?" + q({ game: game, version: ver, path: "schema.json" })) : null;
      var live = c ? JSON.parse(c.body) : {};
      if (S.drafts[key]) return;   // loaded meanwhile by a second click
      S.drafts[key] = {
        cfg: { live: live, rev: c ? c.rev : 0, work: clone(live), by: c ? c.author : "", ts: c ? c.ts : 0 },
        schema: { live: s ? JSON.parse(s.body) : null, rev: s ? s.rev : 0, work: s ? JSON.parse(s.body) : { fields: {} } },
        levels: docs.filter(function (d) { return d.path.indexOf("levels/") === 0; }).map(function (d) { return d.path.slice(7, -5); }),
        lv: {},
      };
      sortLevels(S.drafts[key]);
    }
    if (S.game !== game || S.version !== ver) return;   // the user moved on while this loaded
    S.lvlSel = null; renderVStatus(); showTab(UI.tab && S.tab === "cfg" ? UI.tab : S.tab); UI.tab = null; saveUI();
  }
  // ---------- RC-07 test status of the shown version (from the games list: no extra server call; the run table loads on click) ----------
  var VSTATE = { live: "зелёный: в играх", candidate: "на проверке: ждёт тестов игры", red: "красный: тесты игры не прошли", empty: "пусто" };
  function renderVStatus() {
    var g = gameRec(), v = g && g.versions.find(function (x) { return x.version === S.version; }), box = $("vStatus");
    if (!v) { box.hidden = true; return; }
    var st = (v.verify && v.verify.state) || "empty", vf = v.verify || {}; box.hidden = false; box.className = "vstatus " + st; box.innerHTML = "";
    var line = el("div", { class: "row" }, [el("span", { class: "vdot " + st }), el("b", { text: VSTATE[st] || st })]);
    if (st === "live") line.appendChild(el("span", { class: "muted", text: "проверил " + (vf.runner || "—") + (vf.liveTs ? ", " + when(vf.liveTs) : "") }));
    if (st === "candidate") line.appendChild(el("span", { class: "muted", text: (vf.liveSnap ? "игры пока получают прошлый зелёный снимок. " : "игры получают встроенный конфиг сборки. ") + "Мурка запустит тесты игры на студийном ПК (до 10 мин) или: node Tools/RemoteConfig/rc.mjs verify " + S.game + " " + S.version }));
    if (st === "red") line.appendChild(el("span", { class: "muted", text: "провалы: " + ((vf.lastRun && vf.lastRun.fails) || []).join(", ") + (vf.liveSnap ? ". Игры получают прошлый зелёный снимок." : ". Игры получают встроенный конфиг сборки.") }));
    if (vf.lastRun || vf.liveSnap) line.appendChild(el("button", { type: "button", class: "ghost small", id: "vRuns", onclick: loadRuns }, ["Прогоны тестов"]));
    box.appendChild(line); box.appendChild(el("div", { id: "vRunsBox" }));
  }
  async function loadRuns() {
    var box = $("vRunsBox"); box.innerHTML = "<div class='muted'>загрузка…</div>";
    try {
      var runs = (await api("GET", "runs?" + q({ game: S.game, version: S.version, limit: 5 }))).runs, tb = el("tbody");
      runs.forEach(function (r) { r.results.forEach(function (x, i) {
        tb.appendChild(el("tr", { class: x.ok ? "" : "bad" }, [el("td", { text: i ? "" : when(r.ts) + (r.promoted ? " → в играх" : "") }), el("td", { text: x.name }), el("td", { text: x.ok ? "PASS" : "FAIL" }), el("td", { text: x.sec + " с" }), el("td", {}, [x.ok || !x.out ? null : el("pre", { class: "snip", text: x.out.slice(-1200) })])]));
      }); });
      box.innerHTML = ""; box.appendChild(el("table", { class: "h runs" }, [el("thead", {}, [el("tr", {}, ["Когда", "Тест", "Итог", "Время", "Вывод"].map(function (t) { return el("th", { text: t }); }))]), tb]));
      if (!runs.length) box.appendChild(el("div", { class: "muted", text: "прогонов ещё нет" }));
    } catch (e) { box.textContent = e.message; }
  }
  function sortLevels(d) { d.levels.sort(function (a, b) { var x = +a, y = +b; return isFinite(x) && isFinite(y) ? x - y : String(a).localeCompare(String(b)); }); }

  // ---------- tabs ----------
  document.querySelectorAll(".tabs button").forEach(function (b) { b.onclick = function () { UI.tab = null; showTab(b.dataset.tab); }; });   // a click while loading wins over the remembered tab
  function showTab(t) {
    if (!S.version) { document.querySelectorAll(".tab").forEach(function (s) { s.hidden = true; }); $("pubBar").hidden = true; return; }
    S.tab = t || "cfg"; saveUI();
    document.querySelectorAll(".tabs button").forEach(function (b) { b.setAttribute("aria-selected", b.dataset.tab === S.tab ? "true" : "false"); });
    document.querySelectorAll(".tab").forEach(function (s) { s.hidden = s.id !== "t-" + S.tab; });
    if (S.tab === "cfg") renderCfg(); else if (S.tab === "lvl") renderLevels(); else if (S.tab === "hist") renderHistory(); else if (S.tab === "json") renderJson(); else if (S.tab === "conn") renderConn();
    updateBar();
  }

  // ---------- form editor (shared by config and levels) ----------
  // ctx = { d: draft, live, work (getters), onChange(), schemaOn: bool }
  function editorFor(ctx, path, v) {
    var f = ctx.schemaOn ? fieldFor(ctx.d.schema.live, path) : null, t = f ? f.type : typeOf(v), inp;
    function commit(val) { setPath(ctx.work(), path, val); ctx.onChange(path); }
    if (t === "boolean") {
      inp = el("input", { type: "checkbox", "aria-label": path, "data-path": path }); inp.checked = v === true;
      inp.addEventListener("change", function () { commit(inp.checked); });
      return el("label", { class: "sw" }, [inp, el("span")]);
    }
    if (t === "enum") {
      inp = el("select", { "aria-label": path, "data-path": path });
      (f.enum || []).forEach(function (o) { var op = el("option", { value: JSON.stringify(o), text: String(o) }); if (same(o, v)) op.selected = true; inp.appendChild(op); });
      inp.addEventListener("change", function () { commit(JSON.parse(inp.value)); }); return inp;
    }
    if (t === "integer" || t === "number") {
      inp = el("input", { type: "number", "aria-label": path, "data-path": path, step: t === "integer" ? "1" : "any", min: f && f.min != null ? f.min : null, max: f && f.max != null ? f.max : null, inputmode: "decimal" });
      inp.value = v == null ? "" : v;
      inp.addEventListener("input", function () { var s = inp.value.trim(); commit(s === "" || !isFinite(+s) ? s : +s); }); return inp;
    }
    if (t === "string") { inp = el("input", { type: "text", "aria-label": path, "data-path": path }); inp.value = v == null ? "" : v; inp.addEventListener("input", function () { commit(inp.value); }); return inp; }
    // null / json / anything else: JSON text
    inp = el("input", { type: "text", "aria-label": path, "data-path": path, class: "json" }); inp.value = JSON.stringify(v);
    inp.addEventListener("input", function () { try { commit(JSON.parse(inp.value)); inp.removeAttribute("aria-invalid"); } catch (e) { inp.setAttribute("aria-invalid", "true"); } });
    return inp;
  }
  function tuneTag(f) { var t = f && f.tune; return t && typeof t.min === "number" ? el("span", { class: "tag tune", title: "Мурка может менять этот ключ в этих границах, шаг до " + (t.maxStepPct || "") + " %", text: "Мурка: " + t.min + ".." + t.max }) : null; }
  function labelOf(ctx, path, key) {
    var f = ctx.schemaOn ? fieldFor(ctx.d.schema.live, path) : null;
    return el("span", { class: "k", title: (f && f.help) || path }, [el("code", { text: key }), f && f.label ? el("span", { class: "lab", text: f.label }) : null, tuneTag(f)]);
  }
  function markField(ctx, row, path) {
    var cur = getPath(ctx.work(), path), old = getPath(ctx.live(), path), ch = !same(cur, old), err = ctx.schemaOn ? fieldError(ctx.d, path, cur) : null;
    row.classList.toggle("changed", ch); row.classList.toggle("invalid", !!err);
    row.querySelector(".was").textContent = ch ? (old === undefined ? "новое поле" : "было: " + short(old)) : "";
    row.querySelector(".err").textContent = err || "";
  }
  function fieldRow(ctx, path, key, v) {
    var row = el("div", { class: "f" + (typeOf(v) === "boolean" ? " bool" : ""), "data-row": path, "data-search": (path + " " + ((fieldFor(ctx.d.schema.live, path) || {}).label || "")).toLowerCase() },
      [labelOf(ctx, path, key), editorFor(ctx, path, v), el("span", { class: "was" }), el("span", { class: "err" })]);
    ctx.rows[path] = function () { markField(ctx, row, path); };
    markField(ctx, row, path); return row;
  }
  function arrayBlock(ctx, path, key, arr) {
    var wrap = el("div", { class: "f arr", "data-row": path, "data-search": (path + " " + ((fieldFor(ctx.d.schema.live, path) || {}).label || "")).toLowerCase() });
    function rerender() { var nb = arrayBlock(ctx, path, key, getPath(ctx.work(), path)); wrap.replaceWith(nb); ctx.onChange(path); }
    var head = el("div", { style: "grid-column:1/-1;display:flex;gap:8px;align-items:baseline;flex-wrap:wrap" }, [labelOf(ctx, path, key), el("span", { class: "muted", text: arr.length + " шт." })]);
    wrap.appendChild(head);
    var body = el("div", { style: "grid-column:1/-1;min-width:0" }); wrap.appendChild(body);
    var objs = arr.length && arr.every(isObj), prims = arr.every(function (x) { return !isObj(x) && !Array.isArray(x); });
    function move(i, j) { var a = getPath(ctx.work(), path); if (j < 0 || j >= a.length) return; var t = a[i]; a[i] = a[j]; a[j] = t; rerender(); }
    function acts(i) {
      var a = getPath(ctx.work(), path);
      return el("td", { class: "acts" }, [
        el("button", { type: "button", class: "ghost small", title: "выше", "aria-label": "строка " + i + " выше", onclick: function () { move(i, i - 1); } }, ["выше"]),
        el("button", { type: "button", class: "ghost small", title: "ниже", "aria-label": "строка " + i + " ниже", onclick: function () { move(i, i + 1); } }, ["ниже"]),
        el("button", { type: "button", class: "ghost small", "aria-label": "копия строки " + i, onclick: function () { a.splice(i + 1, 0, clone(a[i])); rerender(); } }, ["копия"]),
        el("button", { type: "button", class: "ghost small danger", "aria-label": "удалить строку " + i, onclick: function () { a.splice(i, 1); rerender(); } }, ["удалить"]),
      ]);
    }
    if (objs) {
      var cols = []; arr.forEach(function (o) { Object.keys(o).forEach(function (k) { if (cols.indexOf(k) < 0) cols.push(k); }); });
      var tb = el("tbody"), live = Array.isArray(getPath(ctx.live(), path)) ? getPath(ctx.live(), path) : [];
      arr.forEach(function (o, i) {
        var tr = el("tr", {}, [el("td", { class: "ix", text: String(i) })]);
        cols.forEach(function (c) {
          var p = path + "." + i + "." + c, v = o[c], td = el("td", { "data-cell": p });
          td.appendChild(v === undefined ? el("span", { class: "muted", text: "—" }) : editorFor(ctx, p, v));
          var mark = function () { td.classList.toggle("changed", !same(getPath(ctx.work(), p), live[i] ? live[i][c] : undefined)); };
          ctx.rows[p] = mark; mark(); tr.appendChild(td);
        });
        tr.appendChild(acts(i)); tb.appendChild(tr);
      });
      body.appendChild(el("div", { class: "tblwrap" }, [el("table", { class: "t" }, [el("thead", {}, [el("tr", {}, [el("th", { text: "#" })].concat(cols.map(function (c) { return el("th", { text: c }); })).concat([el("th")]))]), tb])]));
    } else if (prims) {
      var list = el("div", { class: "list" });
      arr.forEach(function (v, i) {
        var p = path + "." + i, li = el("div", { class: "li", "data-cell": p }, [el("span", { class: "ix", text: String(i) }), editorFor(ctx, p, v),
          el("button", { type: "button", class: "ghost small danger", "aria-label": "удалить " + p, onclick: function () { getPath(ctx.work(), path).splice(i, 1); rerender(); } }, ["удалить"])]);
        list.appendChild(li);
      });
      body.appendChild(list);
    } else {
      var ta = el("textarea", { class: "code", style: "min-height:120px", "aria-label": path, "data-path": path }); ta.value = "[\n" + arr.map(function (x) { return "  " + JSON.stringify(x); }).join(",\n") + "\n]";   // one row per line: grids read as grids
      var er = el("div", { class: "bad" });
      ta.addEventListener("input", function () { try { var v = JSON.parse(ta.value); setPath(ctx.work(), path, v); er.textContent = ""; ctx.onChange(path); } catch (e) { er.textContent = "JSON: " + e.message; } });
      body.appendChild(ta); body.appendChild(er);
    }
    if (objs || prims) body.appendChild(el("div", { class: "row" }, [el("button", { type: "button", class: "ghost small", "data-add": path, onclick: function () {
      var a = getPath(ctx.work(), path); a.push(a.length ? clone(a[a.length - 1]) : 0); rerender();
    } }, [objs ? "+ строка" : "+ значение"])]));
    var was = el("span", { class: "was" }), err = el("span", { class: "err" }); wrap.appendChild(was); wrap.appendChild(err);
    ctx.rows[path] = function () { markField(ctx, wrap, path); };
    markField(ctx, wrap, path);
    return wrap;
  }
  function renderNode(ctx, v, path, parent) {
    Object.keys(v).forEach(function (k) {
      var p = path ? path + "." + k : k, x = v[k];
      if (isObj(x)) {
        var det = el("details", { class: "obj", open: ctx.small !== false, "data-row": p, "data-search": p.toLowerCase() }, [el("summary", {}, [k + " ", el("span", { class: "muted", text: ((fieldFor(ctx.d.schema.live, p) || {}).label) || "" })])]);
        renderNode(ctx, x, p, det); parent.appendChild(det);
      } else if (Array.isArray(x)) parent.appendChild(arrayBlock(ctx, p, k, x));
      else parent.appendChild(fieldRow(ctx, p, k, x));
    });
  }
  function filterRows(root, f) {
    root.querySelectorAll("[data-row]").forEach(function (r) { r.hidden = false; });
    if (!f) return;
    root.querySelectorAll(".f[data-row]").forEach(function (r) { r.hidden = r.dataset.search.indexOf(f) < 0; });
    root.querySelectorAll("details[data-row]").forEach(function (d) { if (d.dataset.search.indexOf(f) >= 0) { d.querySelectorAll("[data-row]").forEach(function (r) { r.hidden = false; }); } });
    root.querySelectorAll("details[data-row]").forEach(function (d) { d.hidden = !d.querySelector(".f[data-row]:not([hidden])") && d.dataset.search.indexOf(f) < 0; });
    root.querySelectorAll(".card").forEach(function (c) { c.hidden = !c.querySelector(".f[data-row]:not([hidden])"); });
    root.querySelectorAll("details[data-row]:not([hidden])").forEach(function (d) { d.open = true; });   // closed groups of a big config open on a match
  }

  // ---------- config tab ----------
  function cfgCtx() {
    var d = D();
    return { d: d, schemaOn: true, rows: {}, live: function () { return d.cfg.live; }, work: function () { return d.cfg.work; }, onChange: function (p) { var ctx = this; Object.keys(ctx.rows).forEach(function (k) { if (k === p || p.indexOf(k + ".") === 0 || k.indexOf(p + ".") === 0) ctx.rows[k](); }); updateBar(); } };
  }
  function renderCfg() {
    var d = D(), box = $("cfgForm"); box.innerHTML = "";
    $("cfgInfo").textContent = d.cfg.rev ? "ревизия " + d.cfg.rev + (d.cfg.by ? " · " + d.cfg.by : "") + (d.cfg.ts ? " · " + when(d.cfg.ts) : "") : "конфиг ещё не опубликован";
    var ctx = cfgCtx(), w = d.cfg.work, nodes = 0;
    (function cnt(v) { nodes++; if (nodes < 600 && v && typeof v === "object") for (var k in v) cnt(v[k]); })(w);
    ctx.small = nodes < 600;   // RC-03: a big config (DawnVigil 7000 nodes) opens with nested groups closed; search opens what it finds
    if (!isObj(w)) { box.appendChild(el("div", { class: "muted", text: "config.json не объект — правьте во вкладке JSON" })); return; }
    var loose = el("div", { class: "card" }, [el("h3", { text: "Прочее" })]), looseRows = el("div", { class: "rows" }); loose.appendChild(looseRows);
    Object.keys(w).forEach(function (k) {
      var x = w[k];
      if (isObj(x)) {
        var card = el("section", { class: "card sec-" + k, "data-section": k }, [el("h3", {}, [k, el("span", { class: "muted", text: SECT[k] || ((fieldFor(d.schema.live, k) || {}).label) || "" })])]);
        var rows = el("div", { class: "rows" }); card.appendChild(rows); renderNode(ctx, x, k, rows); box.appendChild(card);
      } else if (Array.isArray(x)) looseRows.appendChild(arrayBlock(ctx, k, k, x));
      else looseRows.appendChild(fieldRow(ctx, k, k, x));
    });
    if (looseRows.children.length) box.appendChild(loose);
    filterRows(box, ($("fSearch").value || "").toLowerCase());
    box.dataset.loaded = S.game + "/" + S.version;   // the page gate waits for this
  }
  $("fSearch").addEventListener("input", function () { filterRows($("cfgForm"), this.value.toLowerCase()); });

  // ---------- publish bar + review ----------
  function current() {   // what the bar publishes on this tab
    var d = D(); if (!d) return null;
    if (S.tab === "lvl") { var l = S.lvlSel != null && d.lv[S.lvlSel]; return l ? { kind: "level", id: S.lvlSel, path: "levels/" + S.lvlSel + ".json", rec: l } : null; }
    if (S.tab === "cfg" || S.tab === "json") return { kind: "config", path: "config.json", rec: d.cfg };
    return null;
  }
  function updateBar() {
    var c = current(), n = 0;
    if (c && c.rec) n = c.rec.bad ? 1 : diff(c.rec.live || {}, c.rec.work).length + (c.kind === "level" && c.rec.live === undefined ? 1 : 0);
    $("pubBar").hidden = !n;
    if (n) $("pubCount").textContent = (c.kind === "level" ? "Уровень " + c.id + (c.rec.live === undefined ? ": новый" : ": " + n + " " + plural(n)) : n + " " + plural(n) + " в конфиге " + S.game + " " + S.version) + (c.rec.bad ? " · JSON с ошибкой" : "");
    renderVersions();
    if (S.tab === "lvl") renderLevelList();
  }
  function plural(n) { var m = n % 10, h = n % 100; return m === 1 && h !== 11 ? "изменение" : m >= 2 && m <= 4 && (h < 12 || h > 14) ? "изменения" : "изменений"; }
  $("pubUndo").onclick = function () {
    var c = current(); if (!c) return;
    if (c.kind === "level" && c.rec.live === undefined) { var d = D(); d.levels = d.levels.filter(function (x) { return x !== c.id; }); delete d.lv[c.id]; S.lvlSel = null; }
    else { c.rec.work = clone(c.rec.live); c.rec.bad = false; }
    showTab(S.tab); toast("Правки отменены");
  };
  var pending = null, allowType = false;
  function isTypeErr(e) { return /^тип изменился/.test(e.error || ""); }
  $("pubReview").onclick = function () { openReview(current()); };
  async function openReview(c) {
    if (!c) return; pending = c; allowType = false;
    var d = D(), body = $("mBody"); body.innerHTML = ""; $("mErr").textContent = ""; $("mGo").disabled = false;
    var ch = diff(c.rec.live || {}, c.rec.work);
    body.appendChild(el("p", { class: "muted", text: S.game + " " + S.version + " · " + c.path + (c.rec.rev ? " · от ревизии " + c.rec.rev : " · новый документ") }));
    var ul = el("ul", { class: "diff" });
    ch.forEach(function (x) { ul.appendChild(el("li", {}, [el("code", { text: x.path }), ": ", el("span", { class: "from", text: short(x.from) }), " → ", el("span", { class: "to", text: short(x.to) })])); });
    if (!ch.length) ul.appendChild(el("li", { text: "новый уровень: " + short(c.rec.work) }));
    body.appendChild(ul);
    if (c.rec.bad) { $("mErr").textContent = "JSON с ошибкой: исправьте его в режиме «Код» (ошибка подсвечена), потом публикуйте."; $("mGo").disabled = true; $("mT").textContent = "Проверка перед публикацией"; $("modal").hidden = false; return; }
    var errs = c.kind === "config" ? allErrors(d, c.rec.work) : [];
    try { var sv = await api("POST", "check", { game: S.game, version: S.version, path: c.path, value: c.rec.work }); (sv.errors || []).forEach(function (e) { if (!errs.some(function (x) { return x.path === e.path; })) errs.push(e); }); }
    catch (e) { errs.push({ path: "", error: "сервер: " + e.message }); }
    // RC-03.2: a deliberate type change (number -> text, ...) is allowed by a tick; the server checks again with allowTypeChange
    var typeErrs = errs.filter(isTypeErr), hard = errs.filter(function (e) { return !isTypeErr(e); });
    if (typeErrs.length) {
      var tick = el("input", { type: "checkbox", id: "mAllowType" });
      tick.addEventListener("change", function () { allowType = tick.checked; $("mGo").disabled = !!hard.length || !tick.checked || !who(); });
      body.appendChild(el("div", { class: "conflict typewarn" }, [el("strong", { text: "Смена типа" }),
        el("div", { class: "muted", text: typeErrs.map(function (e) { return e.path + ": " + e.error; }).join("; ") }),
        el("div", { class: "muted", text: "Игра, у которой в сборке этот ключ другого типа, проигнорирует новое значение и возьмёт свой дефолт." }),
        el("label", { class: "row" }, [tick, " Разрешить смену типа"])]));
      $("mGo").disabled = true;
    }
    if (hard.length) { $("mErr").innerHTML = "Исправьте перед публикацией:<br>" + hard.map(function (e) { return esc((e.path || "документ") + ": " + e.error); }).join("<br>"); $("mGo").disabled = true; }
    if (!who()) { $("whoBox").classList.add("need"); $("mErr").innerHTML += (errs.length ? "<br>" : "") + "Впишите своё имя вверху страницы: оно попадёт в историю."; $("mGo").disabled = true; }
    $("mT").textContent = "Проверка перед публикацией"; $("modal").hidden = false;
  }
  $("mBack").onclick = function () { $("modal").hidden = true; pending = null; };
  $("mGo").onclick = async function () {
    var c = pending; if (!c) return; $("mGo").disabled = true; $("mErr").textContent = "";
    try {
      var r = await api("PUT", "doc", { game: S.game, version: S.version, path: c.path, value: c.rec.work, base: c.rec.rev, author: who(), note: $("mNote").value.trim(), source: "web", allowTypeChange: allowType || undefined });
      c.rec.live = clone(c.rec.work); c.rec.rev = r.rev; c.rec.by = who(); c.rec.ts = r.ts;
      if (c.kind === "level" && D().levels.indexOf(c.id) < 0) { D().levels.push(c.id); sortLevels(D()); }
      $("modal").hidden = true; $("mNote").value = ""; pending = null; showTab(S.tab);
      toast("Отправлено на проверку: ревизия " + r.rev + ". В игры попадёт, когда тесты игры пройдут зелёными (Мурка запускает их на студийном ПК).");
      refreshGamesQuiet();
    } catch (e) {
      if (e.status === 409) return showConflict(c, e.body && e.body.head);
      $("mErr").textContent = e.body && e.body.errors ? e.body.errors.map(function (x) { return x.path + ": " + x.error; }).join("; ") : e.message; $("mGo").disabled = false;
    }
  };
  function showConflict(c, head) {
    var box = el("div", { class: "conflict" }, [
      el("strong", { text: "Пока вы правили, документ уже опубликовали" }),
      el("div", { class: "muted", text: head ? (head.author || "кто-то") + " · ревизия " + head.rev + " · " + when(head.ts) + " (" + head.source + ")" : "" }),
      el("div", { class: "row" }, [el("button", { type: "button", class: "primary", id: "rebase", onclick: function () { rebase(c); } }, ["Наложить мои правки на новую версию"])]),
    ]);
    $("mBody").prepend(box); $("mGo").disabled = true;
  }
  async function rebase(c) {
    var mine = diff(c.rec.live || {}, c.rec.work), h = await api("GET", "doc?" + q({ game: S.game, version: S.version, path: c.path }));
    var live = JSON.parse(h.body), work = clone(live);
    mine.forEach(function (x) { if (x.path === "(весь документ)") work = clone(x.to); else setPath(work, x.path, clone(x.to)); });
    c.rec.live = live; c.rec.rev = h.rev; c.rec.work = work; c.rec.by = h.author; c.rec.ts = h.ts;
    showTab(S.tab); openReview(c);
  }
  async function refreshGamesQuiet() { try { S.games = (await api("GET", "games")).games.filter(function (g) { return g.game !== "SmokeTest"; }); renderGames(); renderVersions(); renderVStatus(); } catch (e) { } }

  // ---------- levels ----------
  function renderLevels() { renderLevelList(); renderLevel(); }
  function renderLevelList() {
    var d = D(), f = ($("lSearch").value || "").toLowerCase(), box = $("lList"); box.innerHTML = "";
    d.levels.filter(function (id) { return !f || String(id).toLowerCase().indexOf(f) >= 0; }).forEach(function (id) {
      box.appendChild(el("button", { type: "button", role: "listitem", "data-level": id, "aria-current": id === S.lvlSel ? "true" : "false", onclick: function () { openLevel(id); } }, ["Уровень " + id, lvDirty(d.lv[id]) ? el("span", { class: "dot" }) : null]));
    });
    if (!d.levels.length) box.appendChild(el("div", { class: "muted", text: "нет уровней" }));
  }
  $("lSearch").addEventListener("input", renderLevelList);
  async function openLevel(id) {
    var d = D(); S.lvlSel = id; $("lErr").textContent = "";
    if (!d.lv[id]) { var h = await api("GET", "doc?" + q({ game: S.game, version: S.version, path: "levels/" + id + ".json" })); var v = JSON.parse(h.body); d.lv[id] = { live: v, rev: h.rev, work: clone(v), by: h.author, ts: h.ts }; }
    renderLevels(); updateBar();
  }
  function lvlCtx(l) { var d = D(); return { d: d, schemaOn: false, rows: {}, live: function () { return l.live || {}; }, work: function () { return l.work; }, onChange: function (p) { var ctx = this; Object.keys(ctx.rows).forEach(function (k) { if (k === p || p.indexOf(k + ".") === 0 || k.indexOf(p + ".") === 0) ctx.rows[k](); }); updateBar(); } }; }
  function renderLevel() {
    var d = D(), box = $("lMain"), id = S.lvlSel, l = id != null && d.lv[id]; box.innerHTML = "";
    if (!l) { box.appendChild(el("div", { class: "muted pad", text: d.levels.length ? "Выберите уровень слева." : "Уровней пока нет. Добавьте первый или положите их в репозиторий конфигов." })); return; }
    var del = el("button", { type: "button", class: "ghost small danger", id: "lDel", onclick: function () {
      if (del.dataset.armed !== "1") { del.dataset.armed = "1"; del.textContent = "Точно удалить уровень " + id + "?"; return; }
      if (l.live === undefined) { d.levels = d.levels.filter(function (x) { return x !== id; }); delete d.lv[id]; S.lvlSel = null; renderLevels(); updateBar(); return; }
      if (!who()) { $("whoBox").classList.add("need"); toast("Впишите своё имя вверху страницы", true); return; }
      api("POST", "delete", { game: S.game, version: S.version, path: "levels/" + id + ".json", base: l.rev, author: who(), source: "web" }).then(function () {
        d.levels = d.levels.filter(function (x) { return x !== id; }); delete d.lv[id]; S.lvlSel = null; renderLevels(); updateBar(); toast("Уровень " + id + " удалён (он остаётся в истории)");
      }).catch(function (e) { toast(e.status === 409 ? "Уровень уже изменили: обновите страницу" : e.message, true); });
    } }, ["Удалить"]);
    box.appendChild(el("div", { class: "toolbar" }, [
      el("h3", { style: "margin:0", text: "Уровень " + id }),
      el("span", { class: "muted", text: l.live === undefined ? "новый, ещё не опубликован" : "ревизия " + l.rev + (l.by ? " · " + l.by : "") }),
      el("span", { class: "grow" }),
      el("span", { class: "seg", role: "group", "aria-label": "Вид" }, [
        el("button", { type: "button", "aria-pressed": S.lvlMode === "form" ? "true" : "false", onclick: function () { if (l.bad) return toast("Сначала исправьте JSON", true); S.lvlMode = "form"; renderLevel(); } }, ["Форма"]),
        el("button", { type: "button", "aria-pressed": S.lvlMode === "json" ? "true" : "false", onclick: function () { S.lvlMode = "json"; renderLevel(); } }, ["JSON"])]),
      el("button", { type: "button", class: "ghost small", onclick: function () { $("lNew").value = nextId(d); $("lNew").focus(); } }, ["Копия"]), del]));
    if (S.lvlMode === "json" || !isObj(l.work)) {
      var host = el("div", { class: "card" }); box.appendChild(host);
      JsonEd.create({ host: host, mode: "code", rootObject: false, ids: { code: "lJson", err: "lJsonErr" }, get: function () { return l.work; }, set: function (v) { l.work = v; }, live: function () { return l.live; },
        onChange: updateBar, onBad: function (b) { l.bad = b; updateBar(); }, toast: toast });
    } else { var card = el("div", { class: "card" }), rows = el("div", { class: "rows" }); card.appendChild(rows); renderNode(lvlCtx(l), l.work, "", rows); box.appendChild(card); }
  }
  function nextId(d) { var n = d.levels.map(Number).filter(isFinite); return n.length ? String(Math.max.apply(null, n) + 1) : "1"; }
  $("lAdd").onclick = function () {
    var d = D(), id = ($("lNew").value || "").trim(); $("lErr").textContent = "";
    if (!/^[A-Za-z0-9_-]{1,64}$/.test(id)) { $("lErr").textContent = "id: латиница, цифры, - _"; return; }
    if (d.levels.indexOf(id) >= 0) { $("lErr").textContent = "уровень " + id + " уже есть"; return; }
    var src = S.lvlSel != null && d.lv[S.lvlSel] ? clone(d.lv[S.lvlSel].work) : {};
    if (isObj(src) && "id" in src) src.id = isFinite(+id) ? +id : id;
    d.levels.push(id); sortLevels(d); d.lv[id] = { live: undefined, rev: 0, work: src };
    $("lNew").value = ""; S.lvlSel = id; renderLevels(); updateBar();
  };

  // ---------- history ----------
  function renderHistory() {
    var d = D(), sel = $("hDoc"), keep = sel.value; sel.innerHTML = "";
    ["config.json", "schema.json"].concat(d.levels.map(function (id) { return "levels/" + id + ".json"; })).forEach(function (p) { sel.appendChild(el("option", { value: p, text: p })); });
    sel.value = keep && [].some.call(sel.options, function (o) { return o.value === keep; }) ? keep : "config.json";
    loadHistory();
  }
  $("hDoc").addEventListener("change", loadHistory);
  async function loadHistory() {
    var p = $("hDoc").value, box = $("hList"); $("hView").innerHTML = ""; box.innerHTML = "<div class='muted'>загрузка…</div>";
    var h = (await api("GET", "history?" + q({ game: S.game, version: S.version, path: p }))).history;
    var tb = el("tbody");
    h.forEach(function (r, i) {
      var tr = el("tr", { class: "click", "data-rev": r.rev, onclick: function () { [].forEach.call(tb.children, function (x) { x.classList.remove("sel"); }); tr.classList.add("sel"); showRev(p, r, h[0]); } }, [
        el("td", { text: "r" + r.rev + (i === 0 ? " (сейчас)" : "") }), el("td", { text: when(r.ts) }), el("td", { text: r.author || "—" }), el("td", {}, [el("span", { class: "tag", text: { web: "страница", git: "git", cli: "Claude / Мурка" }[r.source] || r.source })]), el("td", { text: (r.deleted ? "[удалён] " : "") + (r.note || "") })]);
      tb.appendChild(tr);
    });
    box.innerHTML = ""; box.appendChild(el("div", { class: "card" }, [el("table", { class: "h" }, [el("thead", {}, [el("tr", {}, ["Ревизия", "Когда", "Кто", "Откуда", "Что"].map(function (t) { return el("th", { text: t }); }))]), tb])]));
    if (!h.length) box.appendChild(el("div", { class: "muted", text: "истории нет" }));
  }
  async function showRev(p, r, head) {
    var view = $("hView"); view.innerHTML = "";
    var a = await api("GET", "doc?" + q({ game: S.game, version: S.version, path: p, rev: r.rev })), cur = head.deleted ? undefined : JSON.parse((await api("GET", "doc?" + q({ game: S.game, version: S.version, path: p, rev: head.rev }))).body);
    var old = a.body == null ? undefined : JSON.parse(a.body), ch = diff(old, cur), ul = el("ul", { class: "diff" });
    ch.forEach(function (x) { ul.appendChild(el("li", {}, [el("code", { text: x.path }), ": в r" + r.rev + " ", el("span", { class: "from", text: short(x.from) }), " → сейчас ", el("span", { class: "to", text: short(x.to) })])); });
    if (!ch.length) ul.appendChild(el("li", { text: "совпадает с текущей ревизией" }));
    var card = el("div", { class: "card" }, [el("h3", { text: "r" + r.rev + " против текущей r" + head.rev }), ul]);
    if (r.rev !== head.rev && a.body != null) card.appendChild(el("div", { class: "row" }, [el("button", { type: "button", class: "primary", id: "doRollback", onclick: async function () {
      if (!who()) { $("whoBox").classList.add("need"); return toast("Впишите своё имя вверху страницы", true); }
      try {
        var res = await api("POST", "rollback", { game: S.game, version: S.version, path: p, rev: r.rev, base: head.rev, author: who(), source: "web" });
        var d = D(), v = JSON.parse(a.body), rec = p === "config.json" ? d.cfg : p === "schema.json" ? null : d.lv[p.slice(7, -5)];
        if (p === "schema.json") { if (same(d.schema.work, d.schema.live || { fields: {} })) d.schema.work = clone(v); d.schema.live = v; d.schema.rev = res.rev; }
        else if (rec) { var dirtyNow = !same(rec.live, rec.work); rec.live = v; rec.rev = res.rev; if (!dirtyNow) rec.work = clone(v); }
        toast("Откат записан: ревизия " + res.rev + ". В игры попадёт после зелёных тестов игры (аварийно: выключите Remote config игры)."); loadHistory(); refreshGamesQuiet();
      } catch (e) { toast(e.status === 409 ? "Документ уже изменили: обновите историю" : e.message, true); }
    } }, ["Откатить к r" + r.rev])]));
    view.appendChild(card);
  }

  // ---------- JSON ----------
  function renderJson() {
    var d = D(), doc = $("jDoc").value; $("sErr").textContent = ""; $("sPub").hidden = doc !== "schema.json";
    if (doc === "schema.json") {
      JsonEd.create({ host: $("jHost"), mode: S.jMode || "tree", ids: { code: "jSch", err: "jSchErr" }, get: function () { return d.schema.work; }, set: function (v) { d.schema.work = v; }, live: function () { return d.schema.live || { fields: {} }; },
        onChange: function () { $("sPub").disabled = d.schema.bad || same(d.schema.work, d.schema.live || { fields: {} }); }, onBad: function (b) { d.schema.bad = b; $("sPub").disabled = b; }, toast: toast, onMode: function (m) { S.jMode = m; } });
      $("sPub").disabled = same(d.schema.work, d.schema.live || { fields: {} });
    } else {
      JsonEd.create({ host: $("jHost"), mode: S.jMode || "tree", ids: { code: "jCfg", err: "jErr" }, get: function () { return d.cfg.work; }, set: function (v) { d.cfg.work = v; }, live: function () { return d.cfg.live; },
        check: function (p, v) { return fieldError(d, p, v); }, tag: function (p) { return tuneTag(fieldFor(d.schema.live, p)); }, onChange: updateBar, onBad: function (b) { d.cfg.bad = b; updateBar(); }, toast: toast, onMode: function (m) { S.jMode = m; } });   // the mode survives a re-render (a refused switch does not count)
    }
    $("jHost").dataset.loaded = S.game + "/" + S.version + "/" + doc;   // the page gate waits for this
  }
  $("jDoc").addEventListener("change", renderJson);
  $("sPub").onclick = async function () {
    var d = D(); $("sErr").textContent = "";
    if (!who()) { $("whoBox").classList.add("need"); $("sErr").textContent = "Впишите своё имя вверху страницы"; return; }
    try { var v = clone(d.schema.work); var r = await api("PUT", "doc", { game: S.game, version: S.version, path: "schema.json", value: v, base: d.schema.rev, author: who(), note: "схема", source: "web" }); d.schema.live = v; d.schema.rev = r.rev; $("sPub").disabled = true; toast("Схема опубликована: ревизия " + r.rev); }
    catch (e) { $("sErr").textContent = e.status === 409 ? "Схему уже изменили: обновите страницу" : (e.body && e.body.errors ? e.body.errors.map(function (x) { return x.path + ": " + x.error; }).join("; ") : e.message); }
  };

  // ---------- connect ----------
  function renderConn() {
    var g = S.game, v = S.version, box = $("connBody"); box.innerHTML = "";
    box.appendChild(el("h3", { text: "Как игра получает этот конфиг" }));
    box.appendChild(el("p", { class: "muted", html: "Игра с интернетом берёт конфиг <b>своей точной версии</b>; без интернета, при ошибке, за " + 3 + " с без ответа или если папки этой версии нет — свой встроенный дефолт. Значения сливаются поверх дефолта: чего нет здесь, остаётся как в сборке." }));
    box.appendChild(el("pre", { class: "snip", text: "GET " + API + "/v1/c/" + g + "/" + v + "\nGET " + API + "/v1/l/" + g + "/" + v + "/<id уровня>" }));
    box.appendChild(el("p", { class: "muted", text: "Веб / прототип (клиент Tools/RemoteConfig/sdk/rc.js, копируется в игру):" }));
    box.appendChild(el("pre", { class: "snip", text: '<script src="rc.js"></script>\nawait RemoteConfig.init({ game: "' + g + '", version: "' + v + '", defaults: GAMECONFIG });\nRemoteConfig.isOn("shop");                 // features.shop\nRemoteConfig.get("balance.startCoins", 100);\nconst level = await RemoteConfig.level("12", DEFAULT_LEVELS[12]);' }));
    box.appendChild(el("p", { class: "muted", text: "Claude / Мурка: node Tools/RemoteConfig/rc.mjs set " + g + " " + v + " features.shop false   ·   репозиторий: github.com/sysgod/axisgames-remoteconfig, games/" + g + "/" + v + "/" }));
  }
})();
