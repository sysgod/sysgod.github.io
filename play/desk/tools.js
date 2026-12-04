/* Мурка Desk designer panel (spec Tools/TeamBot/Docs/Specs/TB-03_desk_designer_tools.spec.md).
 * Превью: the Team-published build of the chat's prototype, decrypted in THIS browser with the team key the person already unlocked on the team page
 *   (localStorage pf_key, same origin) and served by the team page's own service worker (../sw.js, run/<id>/<stamp>/). Nothing new is published
 *   (studio rule 16). The catalog is re-read every 30 s while the preview is open: a newer publish shows «Вышла новая версия».
 * Правки: the visual bug tracker (relay /v1/items, mirrored by the bot into board.json + the prototype's REVIEW ledger).
 * Документы: the GDD / specs / review ledgers snapshot the bot uploads. Обзор: facts + links. Действия: templates that only FILL the composer.
 * Ids are read by Tools/TeamBot/desk/test/page_gate.mjs. */
(function () {
  "use strict";
  var $ = function (id) { return document.getElementById(id); }, D = window.DESK, C = window.PFCrypto;
  var PLAY = new URL("../", location.href).href;
  var DEV = { phone: [390, 844], tablet: [820, 1180] };
  var CAT_MS = Math.max(1000, +(new URLSearchParams(location.search).get("catms") || 30000));   // spec: 30 s; the page gate shortens it
  var S = { project: "", tab: "preview", m: "chat", dev: "phone", projects: [], items: [], catalog: null, key: null, run: null, docs: null, docPath: "", catTimer: 0, itTimer: 0 };
  function lsGet(k) { try { return localStorage.getItem(k); } catch (e) { return null; } }
  function lsSet(k, v) { try { if (v == null) localStorage.removeItem(k); else localStorage.setItem(k, v); } catch (e) { } }
  var esc = D.esc;
  function ago(ts) {
    var s = Math.max(0, (Date.now() - (typeof ts === "number" ? ts : Date.parse(ts))) / 1000);
    return s < 90 ? "только что" : s < 3600 ? Math.round(s / 60) + " мин назад" : s < 86400 ? Math.round(s / 3600) + " ч назад" : Math.round(s / 86400) + " дн назад";
  }
  function fileUrl(f) { return D.API + "/v1/file/" + encodeURIComponent(f.id) + "?t=" + encodeURIComponent(D.token); }

  // ------------------------------------------------------------------ layout: panel tabs (desktop), bottom tabs (phone), panel toggle
  function setTab(t) {
    S.tab = t;
    document.querySelectorAll(".ptabs [data-ptab]").forEach(function (b) { b.setAttribute("aria-selected", String(b.dataset.ptab === t)); });
    ["preview", "items", "docs", "info"].forEach(function (k) { $("pv_" + k).hidden = k !== t; });
    if (t === "preview") preview(false);
    if (t === "items") loadItems();
    if (t === "docs") loadDocs();
    if (t === "info") info();
    lsSet("desk_ptab", t);
  }
  document.querySelectorAll(".ptabs [data-ptab]").forEach(function (b) { b.onclick = function () { setTab(b.dataset.ptab); }; });
  function setM(m) {
    S.m = m; $("app").dataset.m = m;
    document.querySelectorAll("#mtabs [data-m]").forEach(function (b) { b.setAttribute("aria-pressed", String(b.dataset.m === m)); });
    if (m !== "chat") setTab(m);
  }
  document.querySelectorAll("#mtabs [data-m]").forEach(function (b) { b.onclick = function () { setM(b.dataset.m); }; });
  function panelOn(on) {
    $("app").classList.toggle("nopanel", !on); $("panelToggle").setAttribute("aria-pressed", String(on)); lsSet("desk_panel", on ? null : "0");
    if (on) setTab(S.tab);
  }
  $("panelToggle").onclick = function () { panelOn($("app").classList.contains("nopanel")); };
  function layout() {
    var phone = D.isPhone(); $("mtabs").hidden = !phone; $("panelToggle").hidden = phone;
    if (!phone) $("app").dataset.m = "chat";
    else $("app").dataset.m = S.m;
    fitDevice();
  }
  window.addEventListener("resize", layout);

  // ------------------------------------------------------------------ projects
  async function loadProjects() {
    try { S.projects = (await D.api("GET", "/v1/projects")).projects || []; } catch (e) { return; }
    $("projList").innerHTML = S.projects.map(function (p) { return '<option value="' + esc(p.name) + '">'; }).join("");
    fillProjSelect();
  }
  function fillProjSelect() {
    var names = S.projects.map(function (p) { return p.name; });
    if (S.project && names.indexOf(S.project) < 0) names.unshift(S.project);
    $("itProj").innerHTML = '<option value="">- прототип -</option>' + names.map(function (n) { return '<option' + (n === S.project ? " selected" : "") + ">" + esc(n) + "</option>"; }).join("");
  }
  $("itProj").onchange = function () { var v = $("itProj").value; if (v && D.chat) D.setProject(v); else { S.project = v; loadItems(); } };
  function proj() { return S.projects.find(function (p) { return p.name === S.project; }) || null; }

  // ------------------------------------------------------------------ ПРЕВЬЮ
  function pvMsg(html) { $("pvMsg").innerHTML = html || ""; }
  async function teamKey() {
    if (S.key) return S.key;
    var saved = lsGet("pf_key"); if (!saved) return null;
    try { S.key = await C.importKey(saved); return S.key; } catch (e) { lsSet("pf_key", null); return null; }
  }
  async function getBuf(u, cb) {
    var r = await fetch(u + (u.indexOf("?") < 0 ? "?" : "&") + "t=" + Date.now(), { cache: "no-store" }); if (!r.ok) throw new Error(u.split("/").pop() + " " + r.status);
    if (!cb || !r.body) return r.arrayBuffer();   // a reader locks the body: take it only when progress is wanted
    var total = +r.headers.get("content-length") || 0, rd = r.body.getReader();
    var chunks = [], got = 0; for (;;) { var x = await rd.read(); if (x.done) break; chunks.push(x.value); got += x.value.length; cb(got, total); }
    var out = new Uint8Array(got), o = 0; chunks.forEach(function (c) { out.set(c, o); o += c.length; }); return out.buffer;
  }
  async function readCatalog(key) {
    var buf = await getBuf(PLAY + "catalog.bin");
    return JSON.parse(new TextDecoder().decode(await C.decrypt(key, buf)));
  }
  $("teamForm").addEventListener("submit", async function (e) {
    e.preventDefault(); $("teamErr").textContent = "Проверяю…";
    try {
      var meta = await (await fetch(PLAY + "meta.json?t=" + Date.now(), { cache: "no-store" })).json(), k = await C.deriveKey($("teamPw").value, meta);
      S.catalog = await readCatalog(k); S.key = k; lsSet("pf_key", await C.exportKey(k));
      $("teamErr").textContent = ""; $("teamPw").value = ""; $("teamForm").hidden = true; preview(true);
    } catch (err) { $("teamErr").textContent = err && err.name === "OperationError" ? "Пароль не подходит" : "Не открылось: " + (err && err.message); }
  });
  var MIME = { html: "text/html", js: "text/javascript", mjs: "text/javascript", css: "text/css", json: "application/json", png: "image/png", jpg: "image/jpeg", jpeg: "image/jpeg", gif: "image/gif", webp: "image/webp", svg: "image/svg+xml", mp3: "audio/mpeg", ogg: "audio/ogg", wav: "audio/wav", mp4: "video/mp4", webm: "video/webm", woff: "font/woff", woff2: "font/woff2", ttf: "font/ttf", wasm: "application/wasm", txt: "text/plain" };
  // force: reload even when this publish already runs in the frame
  async function preview(force) {
    var name = S.project; $("pvName").textContent = name || "-"; $("pvBanner").hidden = true;
    if (!name) { stopFrame(); $("teamForm").hidden = true; pvMsg("Выбери прототип в шапке чата, и здесь запустится его версия из Team."); return; }
    var key = await teamKey();
    if (!key) { stopFrame(); pvMsg(""); $("teamForm").hidden = false; return; }
    $("teamForm").hidden = true;
    try { S.catalog = await readCatalog(key); } catch (e) {
      if (/catalog/.test(e.message)) { stopFrame(); pvMsg("В Team пока ничего не выложено."); return; }
      S.key = null; lsSet("pf_key", null); stopFrame(); $("teamForm").hidden = false; pvMsg("Пароль Team сменился: введи новый."); return;
    }
    var p = (S.catalog.prototypes || []).find(function (x) { return x.name === name; });
    if (!p) {
      stopFrame();
      pvMsg("<b>" + esc(name) + "</b> ещё не выложен в Team. <button type=\"button\" class=\"linkbtn\" id=\"pvAskPublish\">Попросить Мурку выложить</button>");
      $("pvAskPublish").onclick = function () { D.fill("Выложи " + name + " в Team, чтобы я посмотрела его в превью Пульта."); if (D.isPhone()) setM("chat"); };
      return;
    }
    if (!force && S.run && S.run.name === name && S.run.updated === p.updated) { pvMsg(""); watchCatalog(); return; }
    await launch(p, key);
  }
  async function launch(p, key) {
    var seq = (S.seq = (S.seq || 0) + 1);
    try {
      pvMsg("Загружаю " + esc(p.title || p.name) + "…");
      var last = 0, enc = await getBuf(PLAY + p.bundle, function (g, t) { var now = Date.now(); if (now - last > 300) { last = now; pvMsg("Загружаю " + esc(p.title || p.name) + ": " + (t ? Math.round(g / t * 100) + " %" : Math.round(g / 1048576) + " МБ")); } });
      if (seq !== S.seq) return;
      pvMsg("Распаковываю…");
      var files = C.unpack(await C.gunzip(await C.decrypt(key, enc)));
      if (!("serviceWorker" in navigator)) throw new Error("браузер без service worker (приватный режим?)");
      await navigator.serviceWorker.register(PLAY + "sw.js", { scope: PLAY }); await navigator.serviceWorker.ready;
      // the team page's own layout: one url prefix per publish (art urls are unversioned), old publishes of this game wiped first
      var cache = await caches.open("pf-run"), idPrefix = PLAY + "run/" + p.id + "/", prefix = idPrefix + Date.parse(p.updated).toString(36) + "/";
      await Promise.all((await cache.keys()).filter(function (rq) { return rq.url.indexOf(idPrefix) === 0 && rq.url.indexOf(prefix) !== 0; }).map(function (rq) { return cache.delete(rq); }));
      for (var i = 0; i < files.length; i++) {
        var f = files[i], ext = f.p.split(".").pop().toLowerCase();
        await cache.put(prefix + f.p.split("/").map(encodeURIComponent).join("/"), new Response(f.bytes, { headers: { "Content-Type": f.t || MIME[ext] || "application/octet-stream" } }));
      }
      if (seq !== S.seq) return;
      S.run = { name: p.name, updated: p.updated, url: prefix + "index.html", title: p.title || p.name };
      $("frame").src = S.run.url; pvMsg(""); fitDevice(); watchCatalog();
    } catch (e) { pvMsg('<span class="bad">Не запустилось: ' + esc(e.message) + "</span>"); }
  }
  function stopFrame() { S.run = null; S.seq = (S.seq || 0) + 1; if ($("frame").getAttribute("src")) $("frame").removeAttribute("src"); try { $("frame").contentWindow.location.replace("about:blank"); } catch (e) { } clearInterval(S.catTimer); }
  function watchCatalog() {
    clearInterval(S.catTimer);
    S.catTimer = setInterval(async function () {
      if (S.tab !== "preview" || $("pv_preview").hidden || !S.run || document.hidden) return;
      try {
        var cat = await readCatalog(await teamKey()), p = (cat.prototypes || []).find(function (x) { return x.name === S.run.name; });
        if (p && p.updated !== S.run.updated) { S.catalog = cat; $("pvBanner").hidden = false; }
      } catch (e) { }
    }, CAT_MS);
  }
  $("pvUpdate").onclick = function () { $("pvBanner").hidden = true; preview(true); };
  $("pvReload").onclick = function () { if (S.run) { try { $("frame").contentWindow.location.reload(); } catch (e) { $("frame").src = S.run.url; } } else preview(true); };
  $("pvTab").onclick = function () { if (S.run) window.open(S.run.url, "_blank", "noopener"); };
  document.querySelectorAll("[data-dev]").forEach(function (b) {
    b.onclick = function () { S.dev = b.dataset.dev; lsSet("desk_dev", S.dev); document.querySelectorAll("[data-dev]").forEach(function (x) { x.setAttribute("aria-pressed", String(x === b)); }); fitDevice(); };
  });
  function fitDevice() {
    var d = $("device"), st = $("stage").getBoundingClientRect();
    d.classList.toggle("wide", S.dev === "wide");
    if (S.dev === "wide") { d.style.width = d.style.height = d.style.transform = ""; return; }
    var wh = DEV[S.dev], k = Math.min(1, (st.width - 16) / wh[0], (st.height - 16) / wh[1]);
    if (!(k > 0)) k = 1;
    d.style.width = wh[0] + "px"; d.style.height = wh[1] + "px"; d.style.transform = "translate(-50%,-50%) scale(" + k.toFixed(4) + ")";
  }
  if (window.ResizeObserver) new ResizeObserver(fitDevice).observe($("stage"));

  // ------------------------------------------------------------------ Снимок: the game canvas (read in the game's own frame), else the screen
  function blank(cv) {
    try {
      var w = 24, h = 24, t = document.createElement("canvas"); t.width = w; t.height = h; var x = t.getContext("2d"); x.drawImage(cv, 0, 0, w, h);
      var d = x.getImageData(0, 0, w, h).data, lit = 0; for (var i = 0; i < d.length; i += 4) if (d[i + 3] > 8 && d[i] + d[i + 1] + d[i + 2] > 24) lit++;
      return lit < 6;
    } catch (e) { return true; }
  }
  function frameCanvas() {
    return new Promise(function (ok) {
      var win, doc; try { win = $("frame").contentWindow; doc = win.document; } catch (e) { return ok(null); }
      var list = [].slice.call(doc.querySelectorAll("canvas")).filter(function (c) { var r = c.getBoundingClientRect(); return r.width > 40 && r.height > 40; });
      if (!list.length) return ok(null);
      // a WebGL canvas without preserveDrawingBuffer reads black outside the game's frame: read inside the next animation frame, after the game drew
      win.requestAnimationFrame(function () {
        var vw = win.innerWidth, vh = win.innerHeight, out = document.createElement("canvas");
        out.width = Math.max(1, Math.round(vw)); out.height = Math.max(1, Math.round(vh));
        var x = out.getContext("2d"), drawn = 0; x.fillStyle = "#000"; x.fillRect(0, 0, out.width, out.height);
        list.forEach(function (c) { var r = c.getBoundingClientRect(); try { if (!blank(c)) { x.drawImage(c, r.left, r.top, r.width, r.height); drawn++; } } catch (e) { } });
        ok(drawn ? out : null);
      });
    });
  }
  async function screenGrab() {
    var stream = await navigator.mediaDevices.getDisplayMedia({ video: { displaySurface: "browser" }, audio: false, preferCurrentTab: true, selfBrowserSurface: "include" });
    try {
      var v = document.createElement("video"); v.muted = true; v.srcObject = stream; await v.play();
      await new Promise(function (r) { setTimeout(r, 250); });
      var vw = v.videoWidth, vh = v.videoHeight, out = document.createElement("canvas");
      var r = $("device").getBoundingClientRect(), kx = vw / window.innerWidth, ky = vh / window.innerHeight;
      var ownTab = Math.abs(kx - ky) < 0.05 && Math.abs(vw / vh - window.innerWidth / window.innerHeight) < 0.05;   // the shared surface is this tab: crop to the device
      if (ownTab && r.width > 40) { out.width = Math.round(r.width * kx); out.height = Math.round(r.height * ky); out.getContext("2d").drawImage(v, r.left * kx, r.top * ky, out.width, out.height, 0, 0, out.width, out.height); }
      else { out.width = vw; out.height = vh; out.getContext("2d").drawImage(v, 0, 0); }
      return out;
    } finally { stream.getTracks().forEach(function (t) { t.stop(); }); }
  }
  $("pvShot").onclick = async function () {
    if (!S.project) { pvMsg("Сначала выбери прототип."); return; }
    var cv = S.run ? await frameCanvas() : null;
    if (!cv) { try { cv = await screenGrab(); } catch (e) { cv = null; } }
    editor(cv);
  };

  // ------------------------------------------------------------------ editor: marks on the screenshot + the правка form
  var E = { img: null, marks: [], tool: "arrow", col: "#ff3b3b", drag: null };
  function editor(cv) {
    E.img = cv; E.marks = []; E.drag = null;
    $("edName").value = ""; $("edText").value = ""; $("edPrio").value = "normal"; $("edErr").textContent = "";
    $("edTitle").textContent = "Новая правка" + (S.project ? " · " + S.project : "");
    var c = $("edCanvas"); c.hidden = !cv; $("edNoShot").hidden = !!cv;
    $("ed").hidden = false; if (cv) { var k = Math.min(1, 1600 / Math.max(cv.width, cv.height)); c.width = Math.round(cv.width * k); c.height = Math.round(cv.height * k); redraw(); }
    setTimeout(function () { $("edName").focus(); }, 30);
  }
  function redraw() {
    var c = $("edCanvas"), x = c.getContext("2d"); x.clearRect(0, 0, c.width, c.height); x.drawImage(E.img, 0, 0, c.width, c.height);
    var lw = Math.max(4, Math.min(c.width, c.height) / 70);   // marks must read on a phone-shaped capture shown small
    E.marks.concat(E.drag ? [E.drag] : []).forEach(function (m) {
      x.strokeStyle = x.fillStyle = m.col; x.lineWidth = lw; x.lineCap = x.lineJoin = "round"; x.shadowColor = "rgba(0,0,0,.6)"; x.shadowBlur = lw;
      var p = m.pts, a = p[0], b = p[p.length - 1];
      x.beginPath();
      if (m.tool === "pen") { x.moveTo(a[0], a[1]); p.forEach(function (q) { x.lineTo(q[0], q[1]); }); x.stroke(); }
      else if (m.tool === "circle") { x.ellipse((a[0] + b[0]) / 2, (a[1] + b[1]) / 2, Math.abs(b[0] - a[0]) / 2 + 1, Math.abs(b[1] - a[1]) / 2 + 1, 0, 0, Math.PI * 2); x.stroke(); }
      else {
        x.moveTo(a[0], a[1]); x.lineTo(b[0], b[1]); x.stroke();
        var ang = Math.atan2(b[1] - a[1], b[0] - a[0]), h = lw * 4.5;
        x.beginPath(); x.moveTo(b[0], b[1]); x.lineTo(b[0] - h * Math.cos(ang - 0.45), b[1] - h * Math.sin(ang - 0.45)); x.lineTo(b[0] - h * Math.cos(ang + 0.45), b[1] - h * Math.sin(ang + 0.45)); x.closePath(); x.fill();
      }
      x.shadowBlur = 0;
    });
  }
  function pt(e) { var c = $("edCanvas"), r = c.getBoundingClientRect(); return [(e.clientX - r.left) * c.width / r.width, (e.clientY - r.top) * c.height / r.height]; }
  $("edCanvas").addEventListener("pointerdown", function (e) { if (!E.img) return; e.preventDefault(); this.setPointerCapture(e.pointerId); var p = pt(e); E.drag = { tool: E.tool, col: E.col, pts: [p, p] }; redraw(); });
  $("edCanvas").addEventListener("pointermove", function (e) { if (!E.drag) return; var p = pt(e); if (E.drag.tool === "pen") E.drag.pts.push(p); else E.drag.pts[1] = p; redraw(); });
  function endDrag() { if (!E.drag) return; var a = E.drag.pts[0], b = E.drag.pts[E.drag.pts.length - 1]; if (E.drag.tool === "pen" ? E.drag.pts.length > 2 : Math.hypot(b[0] - a[0], b[1] - a[1]) > 6) E.marks.push(E.drag); E.drag = null; redraw(); }
  $("edCanvas").addEventListener("pointerup", endDrag); $("edCanvas").addEventListener("pointercancel", endDrag);
  document.querySelectorAll("[data-tool]").forEach(function (b) { b.onclick = function () { E.tool = b.dataset.tool; document.querySelectorAll("[data-tool]").forEach(function (x) { x.setAttribute("aria-pressed", String(x === b)); }); }; });
  document.querySelectorAll("[data-col]").forEach(function (b) { b.style.setProperty("--c", b.dataset.col); b.onclick = function () { E.col = b.dataset.col; document.querySelectorAll("[data-col]").forEach(function (x) { x.setAttribute("aria-pressed", String(x === b)); }); }; });
  $("edUndo").onclick = function () { E.marks.pop(); if (E.img) redraw(); };
  $("edCancel").onclick = function () { $("ed").hidden = true; };
  function shotData() {
    if (!E.img) return [];
    var c = $("edCanvas"), q = 0.85, data = c.toDataURL("image/jpeg", q);
    while (data.length * 0.75 > 1.15 * 1024 * 1024 && q > 0.4) { q -= 0.15; data = c.toDataURL("image/jpeg", q); }
    return [{ name: "screen.jpg", type: "image/jpeg", data: data.split(",")[1] }];
  }
  async function saveItem(andSend) {
    $("edErr").textContent = "";
    var title = $("edName").value.trim(); if (!title) { $("edErr").textContent = "Напиши коротко, что не так"; $("edName").focus(); return; }
    if (!S.project) { $("edErr").textContent = "Выбери прототип"; return; }
    $("edSave").disabled = $("edSend").disabled = true;
    try {
      var j = await D.api("POST", "/v1/items", { project: S.project, title: title, text: $("edText").value.trim(), priority: $("edPrio").value, files: shotData() });
      $("ed").hidden = true;
      if (andSend) await sendItem(j.id); else { await loadItems(); if (!D.isPhone()) setTab("items"); }
    } catch (e) { $("edErr").textContent = e.message === "login" ? "" : "Не сохранилось: " + e.message; }
    $("edSave").disabled = $("edSend").disabled = false;
  }
  $("edSave").onclick = function () { saveItem(false); };
  $("edSend").onclick = function () { saveItem(true); };
  $("itNew").onclick = function () { editor(null); };

  // ------------------------------------------------------------------ ПРАВКИ: kanban
  var COLS = [["new", "Новые", "Сюда попадают снимки с отметками. «Отправить Мурке» - и она возьмётся."], ["in_work", "В работе", "Мурка исправляет."],
    ["check", "Проверить", "Мурка закончила: проверь в превью."], ["done", "Готово", "Проверенные правки."]];
  var PRIO = { normal: "", high: "важная", blocker: "блокер" };
  async function loadItems() {
    if (!D.token) return;
    try { S.items = (await D.api("GET", "/v1/items" + (S.project ? "?project=" + encodeURIComponent(S.project) : ""))).items || []; } catch (e) { return; }
    board();
  }
  function board() {
    var n = S.items.filter(function (i) { return i.status === "check"; }).length;
    $("itemsBadge").hidden = !n; $("itemsBadge").textContent = n;
    $("itFixAll").disabled = !S.items.some(function (i) { return i.status === "new"; });
    if ($("pv_items").hidden) return;
    $("board").innerHTML = COLS.map(function (c) {
      var list = S.items.filter(function (i) { return i.status === c[0]; });
      return '<section class="col" data-col="' + c[0] + '"><h3>' + c[1] + "<span>" + list.length + "</span></h3>" +
        (list.length ? list.map(card).join("") : '<div class="hint">' + c[2] + "</div>") + "</section>";
    }).join("");
  }
  function card(i) {
    return '<button type="button" class="icard" data-item="' + i.id + '">' + (i.shots && i.shots[0] ? '<img loading="lazy" alt="" src="' + fileUrl(i.shots[0]) + '">' : "") +
      '<div class="it">' + esc(i.title) + '</div><div class="im"><span>' + esc(i.code) + "</span>" + (PRIO[i.priority] ? '<span class="prio ' + esc(i.priority) + '">' + PRIO[i.priority] + "</span>" : "") +
      (S.project ? "" : "<span>" + esc(i.project) + "</span>") + "<span>" + ago(i.updated) + "</span></div></button>";
  }
  $("board").addEventListener("click", function (e) { var b = e.target.closest(".icard"); if (b) openCard(+b.dataset.item); });
  async function sendItem(id, note) {
    var it = S.items.find(function (x) { return x.id === id; }), body = note ? { note: "Не исправлено: " + note } : {};
    if (D.chat && D.project === ((it && it.project) || S.project)) body.chat = D.chat;   // the open chat of this prototype keeps the context
    var j = await D.api("POST", "/v1/items/" + id + "/send", body);
    await loadItems();
    if (j.chat) { await D.openChat(j.chat); if (D.isPhone()) setM("chat"); }
    return j;
  }
  $("itFixAll").onclick = async function () {
    var news = S.items.filter(function (i) { return i.status === "new"; }); if (!news.length) return;
    $("itFixAll").disabled = true;
    try { for (var k = 0; k < news.length; k++) await sendItem(news[k].id); } catch (e) { }
    $("itFixAll").disabled = false;
  };
  var CARD = null;
  var LOG_RU = { new: "новая", in_work: "в работе", check: "проверить", done: "готово" };
  async function openCard(id) {
    var j; try { j = await D.api("GET", "/v1/items/" + id); } catch (e) { return; }
    CARD = j.item; var it = CARD;
    $("cardTitle").textContent = it.code + " · " + it.title;
    $("cardBody").innerHTML = (it.shots.length ? '<div class="gal">' + it.shots.map(function (f) { return '<img alt="" src="' + fileUrl(f) + '">'; }).join("") + "</div>" : "") +
      '<div class="im muted">' + esc(it.project) + " · " + esc(it.author || "") + " · " + (PRIO[it.priority] || "обычная") + " · " + (LOG_RU[it.status] || it.status) + "</div>" +
      (it.text ? '<div class="b">' + D.md(it.text) + "</div>" : "") +
      '<div class="log">' + j.log.map(function (l) { return "<div>" + esc(new Date(l.ts).toLocaleString("ru-RU", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" })) + " · " + esc(l.who) + ": " + (l.kind === "status" ? "статус: " + esc(LOG_RU[l.text] || l.text) : esc(l.text)) + "</div>"; }).join("") + "</div>";
    var acts = { new: [["send", "Отправить Мурке", "primary"], ["done", "Закрыть без правки", "ghost"]], in_work: [["chat", "Открыть чат", "ghost"]],
      check: [["ok", "Проверено", "primary"], ["no", "Не исправлено", "danger"], ["preview", "Открыть превью", "ghost"]], done: [["reopen", "Вернуть в работу", "ghost"]] }[it.status] || [];
    $("cardAct").innerHTML = acts.map(function (a) { return '<button type="button" class="' + a[2] + '" data-act="' + a[0] + '">' + a[1] + "</button>"; }).join("");
    $("cardComment").value = ""; $("card").hidden = false;
  }
  $("cardAct").addEventListener("click", async function (e) {
    var b = e.target.closest("[data-act]"); if (!b || !CARD) return; var it = CARD, a = b.dataset.act, note = $("cardComment").value.trim();
    b.disabled = true;
    try {
      if (a === "send") { $("card").hidden = true; await sendItem(it.id); return; }
      if (a === "chat") { $("card").hidden = true; if (it.chat) { await D.openChat(it.chat); if (D.isPhone()) setM("chat"); } return; }
      if (a === "preview") { $("card").hidden = true; if (it.project !== S.project && D.chat) await D.setProject(it.project); if (D.isPhone()) setM("preview"); else setTab("preview"); return; }
      if (a === "ok") await D.api("POST", "/v1/items/" + it.id, { status: "done", comment: note || undefined });
      if (a === "done") await D.api("POST", "/v1/items/" + it.id, { status: "done", comment: note || "закрыта без правки" });
      if (a === "reopen") await D.api("POST", "/v1/items/" + it.id, { status: "new", comment: note || undefined });
      if (a === "no") {
        if (!note) { $("cardComment").focus(); $("cardComment").placeholder = "Что именно не исправлено? Это уйдёт Мурке."; b.disabled = false; return; }
        await D.api("POST", "/v1/items/" + it.id, { status: "new", comment: note });
        $("card").hidden = true; await sendItem(it.id, note); return;   // the follow-up goes to the same chat (it.chat) with the comment in the item log
      }
      $("card").hidden = true; await loadItems();
    } catch (err) { } finally { b.disabled = false; }
  });
  $("cardCommentBtn").onclick = async function () { var t = $("cardComment").value.trim(); if (!t || !CARD) return; await D.api("POST", "/v1/items/" + CARD.id, { comment: t }); openCard(CARD.id); };
  $("cardClose").onclick = function () { $("card").hidden = true; };
  $("cardBody").addEventListener("click", function (e) {
    var im = e.target.closest(".gal img"); if (!im) return;
    var lb = document.createElement("div"); lb.className = "lightbox"; lb.innerHTML = '<img alt="" src="' + im.src + '">'; lb.onclick = function () { lb.remove(); }; document.body.appendChild(lb);
  });
  document.addEventListener("keydown", function (e) {
    if (e.key !== "Escape") return;
    if (!$("actMenu").hidden) { menu(false); return; }
    if (!$("card").hidden) $("card").hidden = true; else if (!$("ed").hidden) $("ed").hidden = true;
  });

  // ------------------------------------------------------------------ ДОКУМЕНТЫ
  function mdDoc(src) {   // the studio's Markdown: headings, lists, tables, code, quotes, bold / code / links (on escaped text)
    var lines = String(src).replace(/\r/g, "").split("\n"), out = [], i = 0;
    function inl(s) { return esc(s).replace(/`([^`]+)`/g, "<code>$1</code>").replace(/\*\*([^*]+)\*\*/g, "<b>$1</b>").replace(/(^|[\s(])\*([^*\s][^*]*)\*/g, "$1<i>$2</i>")
      .replace(/\[([^\]]+)\]\((https?:[^)\s]+)\)/g, '<a href="$2" target="_blank" rel="noopener">$1</a>').replace(/(^|[\s(])(https?:\/\/[^\s<]+[^\s<.,;:!?)])/g, '$1<a href="$2" target="_blank" rel="noopener">$2</a>'); }
    while (i < lines.length) {
      var l = lines[i];
      if (/^```/.test(l)) { var code = []; i++; while (i < lines.length && !/^```/.test(lines[i])) code.push(lines[i++]); i++; out.push("<pre>" + esc(code.join("\n")) + "</pre>"); continue; }
      var h = l.match(/^(#{1,4})\s+(.*)/); if (h) { out.push("<h" + h[1].length + ">" + inl(h[2]) + "</h" + h[1].length + ">"); i++; continue; }
      if (/^\s*\|/.test(l)) {
        var rows = []; while (i < lines.length && /^\s*\|/.test(lines[i])) rows.push(lines[i++]);
        var cells = function (r) { return r.trim().replace(/^\||\|$/g, "").split("|").map(function (c) { return c.trim(); }); };
        var body = rows.filter(function (r) { return !/^\s*\|[\s:|-]+\|\s*$/.test(r); });
        out.push("<table>" + body.map(function (r, k) { var t = k === 0 && rows.length > 1 && /^\s*\|[\s:|-]+\|\s*$/.test(rows[1]) ? "th" : "td"; return "<tr>" + cells(r).map(function (c) { return "<" + t + ">" + inl(c) + "</" + t + ">"; }).join("") + "</tr>"; }).join("") + "</table>");
        continue;
      }
      if (/^\s*([-*]|\d+\.)\s+/.test(l)) {
        var ol = /^\s*\d+\./.test(l), items = [];
        while (i < lines.length && /^\s*([-*]|\d+\.)\s+/.test(lines[i])) { var ind = lines[i].match(/^\s*/)[0].length; items.push('<li style="margin-left:' + Math.min(ind, 12) * 8 + 'px">' + inl(lines[i].replace(/^\s*([-*]|\d+\.)\s+/, "")) + "</li>"); i++;
          while (i < lines.length && /^\s{2,}\S/.test(lines[i]) && !/^\s*([-*]|\d+\.)\s+/.test(lines[i])) { items[items.length - 1] = items[items.length - 1].replace(/<\/li>$/, " " + inl(lines[i].trim()) + "</li>"); i++; } }
        out.push((ol ? "<ol>" : "<ul>") + items.join("") + (ol ? "</ol>" : "</ul>")); continue;
      }
      if (/^>\s?/.test(l)) { var q = []; while (i < lines.length && /^>\s?/.test(lines[i])) q.push(lines[i++].replace(/^>\s?/, "")); out.push("<blockquote>" + inl(q.join(" ")) + "</blockquote>"); continue; }
      if (/^(---|\*\*\*)\s*$/.test(l)) { out.push("<hr>"); i++; continue; }
      if (!l.trim()) { i++; continue; }
      var para = []; while (i < lines.length && lines[i].trim() && !/^(#{1,4}\s|```|\s*\||\s*([-*]|\d+\.)\s|>)/.test(lines[i])) para.push(lines[i++]);
      if (!para.length) para.push(lines[i++]);
      out.push("<p>" + inl(para.join(" ")) + "</p>");
    }
    return out.join("\n");
  }
  var docWait = 0;
  async function loadDocs(keepPath) {
    $("docsName").textContent = S.project || "-";
    if (!S.project) { $("docList").innerHTML = ""; $("docView").innerHTML = '<p class="muted">Выбери прототип в шапке чата.</p>'; $("docsTime").textContent = ""; return; }
    var name = S.project, j;
    try { j = await D.api("GET", "/v1/docs?project=" + encodeURIComponent(name)); } catch (e) { return; }
    if (name !== S.project) return;
    S.docs = j.docs || [];
    if (!S.docs.length) {
      $("docList").innerHTML = ""; $("docsTime").textContent = "";
      $("docView").innerHTML = '<p class="muted">Документы ещё не загружены. Мурка пришлёт их за минуту (если она на связи).</p>';
      if (!docWait) requestDocs();
      return;
    }
    var newest = Math.max.apply(null, S.docs.map(function (d) { return d.updated; }));
    $("docsTime").textContent = "снимок " + ago(newest);
    var order = function (p) { return /gdd/i.test(p) ? 0 : /\/Specs\//.test(p) ? 2 : /REVIEW_/.test(p) ? 3 : 1; };
    S.docs.sort(function (a, b) { return order(a.path) - order(b.path) || (order(a.path) === 3 ? b.path.localeCompare(a.path) : a.path.localeCompare(b.path)); });
    $("docList").innerHTML = S.docs.map(function (d) { return '<button type="button" data-path="' + esc(d.path) + '">' + esc(d.path.replace(/^Docs\//, "").replace(/\.md$/, "")) + "</button>"; }).join("");
    var want = keepPath && S.docs.some(function (d) { return d.path === S.docPath; }) ? S.docPath : S.docs[0].path;
    openDoc(want);
  }
  async function openDoc(path) {
    S.docPath = path;
    document.querySelectorAll("#docList [data-path]").forEach(function (b) { b.setAttribute("aria-current", String(b.dataset.path === path)); });
    try { var j = await D.api("GET", "/v1/docs?project=" + encodeURIComponent(S.project) + "&path=" + encodeURIComponent(path)); $("docView").innerHTML = mdDoc(j.text || ""); $("docView").scrollTop = 0; }
    catch (e) { $("docView").innerHTML = '<p class="bad">Не открылся</p>'; }
  }
  $("docList").addEventListener("click", function (e) { var b = e.target.closest("[data-path]"); if (b) openDoc(b.dataset.path); });
  async function requestDocs() {
    if (!S.project) return; var name = S.project, before = (S.docs || []).reduce(function (m, d) { return Math.max(m, d.updated); }, 0);
    try { await D.api("POST", "/v1/projects/" + encodeURIComponent(name) + "/refresh"); } catch (e) { return; }
    $("docsTime").textContent = "обновляю…"; clearInterval(docWait);
    var n = 0; docWait = setInterval(async function () {
      if (++n > 30 || name !== S.project) { clearInterval(docWait); docWait = 0; if (name === S.project) loadDocs(true); return; }
      try { var j = await D.api("GET", "/v1/docs?project=" + encodeURIComponent(name)); var t = (j.docs || []).reduce(function (m, d) { return Math.max(m, d.updated); }, 0);
        if (t > before) { clearInterval(docWait); docWait = 0; loadDocs(true); } } catch (e) { }
    }, 3000);
  }
  $("docsRefresh").onclick = requestDocs;

  // ------------------------------------------------------------------ ОБЗОР
  function info() {
    var p = proj(), name = S.project;
    if (!name) { $("info").innerHTML = '<p class="muted">Выбери прототип в шапке чата.</p>'; return; }
    var cnt = function (s) { return S.items.filter(function (i) { return i.status === s; }).length; };
    var f = p ? [["ГДД", p.gdd ? "есть" : "нет"], ["Спеки фич", p.specs || 0], ["В Team", p.team ? "да, " + ago(p.team) : "нет"], ["Аналитика PlayerLens", p.live ? "подключена" : "нет"], ["Последние изменения", p.mtime ? ago(p.mtime * 1000) : "-"]] : [["Прототип", "нет в списке студии"]];
    f.push(["Правки", cnt("new") + " новых · " + cnt("in_work") + " в работе · " + cnt("check") + " проверить · " + cnt("done") + " готово"]);
    $("info").innerHTML = "<h2>" + esc(name) + '</h2><dl class="facts">' + f.map(function (r) { return "<dt>" + esc(r[0]) + "</dt><dd>" + esc(r[1]) + "</dd>"; }).join("") + "</dl>" +
      '<div class="links"><a class="ghost small" href="../" target="_blank" rel="noopener">Страница Team</a>' + (p && p.live ? '<a class="ghost small" href="../analytics/" target="_blank" rel="noopener">Аналитика</a>' : "") +
      '<button type="button" class="ghost small" data-goto="docs">Документы</button><button type="button" class="ghost small" data-goto="items">Правки</button></div>';
  }
  $("info").addEventListener("click", function (e) { var b = e.target.closest("[data-goto]"); if (b) setTab(b.dataset.goto); });

  // ------------------------------------------------------------------ ДЕЙСТВИЯ: templates that fill the composer (never send by themselves)
  var ACTIONS = [
    ["Правки", [
      ["Исправить все новые правки", "Возьми все новые правки {P} из Пульта и исправь их по очереди. После каждой покажи снимок до / после."],
      ["Что сейчас открыто", "Покажи список открытых правок {P} (Пульт + доска + REVIEW): что сделано, что в работе, что ждёт меня."],
      ["Проверить после правок", "Пройди {P} как игрок с нового сохранения и проверь, что правки на месте. Снимки каждого экрана."]]],
    ["Прототип", [
      ["Выложить в Team", "Выложи текущую версию {P} в Team, чтобы я посмотрела её в превью."],
      ["Снимки всех экранов", "Сделай снимки всех экранов и попапов {P} на телефоне 390x844 и пришли их сюда."],
      ["Что изменилось", "Что изменилось в {P} за последние 2 дня? Коротко, по пунктам, со снимками того, что видно игроку."],
      ["Прогнать проверки", "Прогони проверки {P} (acceptance, ui, иконки, слоп-слова) и покажи таблицу PASS / FAIL."]]],
    ["Геймдизайн", [
      ["Обновить ГДД", "Обнови ГДД {P}: "],
      ["Новая фича (спек)", "Напиши спек новой фичи для {P} по ГДД: "],
      ["Баланс: прогон ботов", "Прогони трёх ботов (blind / medium / perfect) по уровням {P} и покажи кривую сложности и проблемные уровни."],
      ["Сравнить с референсом", "Сравни {P} с референсом бок о бок (снимки одного и того же экрана) и дай таблицу отличий: "],
      ["Идеи для удержания", "Предложи 3 изменения {P}, которые поднимут D1, с доказательствами из базы знаний студии."]]]
  ];
  function menu(on) {
    $("actMenu").hidden = !on; $("actBtn").setAttribute("aria-expanded", String(on));
    if (!on) return;
    var P = S.project || "прототипа";
    $("actMenu").innerHTML = ACTIONS.map(function (g, gi) {
      return "<h4>" + esc(g[0]) + "</h4>" + g[1].map(function (a, ai) { return '<button type="button" role="menuitem" data-a="' + gi + "." + ai + '">' + esc(a[0]) + "<small>" + esc(a[1].replace(/\{P\}/g, P)) + "</small></button>"; }).join("");
    }).join("");
    var first = $("actMenu").querySelector("button"); if (first) first.focus();
  }
  $("actBtn").onclick = function (e) { e.stopPropagation(); menu($("actMenu").hidden); };
  $("actMenu").addEventListener("click", function (e) {
    var b = e.target.closest("[data-a]"); if (!b) return; var ix = b.dataset.a.split("."), a = ACTIONS[+ix[0]][1][+ix[1]];
    D.fill(a[1].replace(/\{P\}/g, S.project || "прототипа")); menu(false);
  });
  document.addEventListener("click", function (e) { if (!$("actMenu").hidden && !e.target.closest(".actwrap")) menu(false); });

  // ------------------------------------------------------------------ follow the open chat
  D.onChat(function (c) {
    var changed = c.project !== S.project; S.project = c.project || "";
    fillProjSelect();
    if (!changed) return;
    S.docs = null; S.docPath = ""; clearInterval(docWait); docWait = 0;
    loadItems().then(function () { if (S.tab === "info") info(); });
    if (S.tab === "preview" && !$("pv_preview").hidden && !$("app").classList.contains("nopanel")) preview(false);
    else if (S.run && S.run.name !== S.project) stopFrame();
    if (S.tab === "docs") loadDocs();
  });

  window.DESK_TOOLS = {
    start: function () {
      var dv = lsGet("desk_dev"); if (DEV[dv] || dv === "wide") { S.dev = dv; document.querySelectorAll("[data-dev]").forEach(function (x) { x.setAttribute("aria-pressed", String(x.dataset.dev === dv)); }); }
      var t = lsGet("desk_ptab"); if (["preview", "items", "docs", "info"].indexOf(t) >= 0) S.tab = t;
      layout(); panelOn(lsGet("desk_panel") !== "0");
      loadProjects(); setInterval(loadProjects, 10 * 60 * 1000);
      clearInterval(S.itTimer); S.itTimer = setInterval(function () { if (!document.hidden) loadItems(); }, 8000);
    },
    _state: S   // page gate
  };
})();
