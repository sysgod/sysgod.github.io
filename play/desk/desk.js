/* Мурка Desk page (spec Tools/TeamBot/Docs/Specs/TB-02_web_desk.spec.md).
 * Login: a one-time code from Murka (/desk in her private chat) -> a personal token (localStorage desk_token).
 * Chats: each chat is ONE Claude Code session on the studio PC (continued with --resume): the page sends only the new message.
 * Polling: 1.5 s while the chat is queued / running, 6 s idle; the chats list every 10 s. Shown elements carry ids the page gate reads. */
(function () {
  "use strict";
  var $ = function (id) { return document.getElementById(id); };
  var API = null, TOKEN = null, ME = null, CHATS = [], CUR = null, LAST = 0, STATE = "idle", timer = 0, listTimer = 0, pending = [], turnEl = null, stepsEl = null;
  function lsGet(k) { try { return localStorage.getItem(k); } catch (e) { return null; } }
  function lsSet(k, v) { try { if (v == null) localStorage.removeItem(k); else localStorage.setItem(k, v); } catch (e) { } }
  function esc(s) { return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]; }); }
  function links(h) { return h.replace(/https?:\/\/[^\s<]+[^\s<.,;:!?)»]/g, function (u) { return '<a href="' + u + '" target="_blank" rel="noopener">' + u + "</a>"; }); }
  function linkify(s) { return links(esc(s)); }
  // Murka writes the light Markdown of the CLI (live run 2026-11-30 showed «**150**» and raw backticks): code blocks, `code`, **bold**,
  // links - on escaped text, so nothing from the model becomes HTML
  function md(s) {
    var parts = esc(s).split(/```[\w-]*\n?([\s\S]*?)```/g), out = "";
    for (var i = 0; i < parts.length; i++) {
      if (i % 2) { out += "<pre>" + parts[i].replace(/\n$/, "") + "</pre>"; continue; }
      out += links(parts[i].replace(/`([^`\n]+)`/g, "<code>$1</code>").replace(/\*\*([^*\n]+)\*\*/g, "<b>$1</b>"));
    }
    return out;
  }
  var qs = new URLSearchParams(location.search);
  if (qs.get("theme") === "light" || qs.get("theme") === "dark") document.documentElement.dataset.theme = qs.get("theme");
  else fetch("../space.json", { cache: "no-store" }).then(function (r) { return r.json(); }).then(function (s) { if (!document.documentElement.dataset.theme) document.documentElement.dataset.theme = s.mode === "light" ? "light" : "dark"; }).catch(function () { });

  async function api(method, path, body) {
    var r = await fetch(API + path, { method: method, headers: Object.assign({ "Content-Type": "application/json" }, TOKEN ? { Authorization: "Bearer " + TOKEN } : {}), body: body ? JSON.stringify(body) : undefined });
    var j = await r.json().catch(function () { return {}; });
    if (r.status === 401 && path !== "/v1/login") { logout(); throw new Error("login"); }
    if (!r.ok) throw new Error(j.error || ("HTTP " + r.status));
    return j;
  }
  function logout() { lsSet("desk_token", null); TOKEN = null; $("app").hidden = true; $("logout").hidden = true; $("gate").hidden = false; $("who").textContent = ""; clearTimeout(timer); clearInterval(listTimer); }

  // ---------- login ----------
  $("gateForm").addEventListener("submit", async function (e) {
    e.preventDefault(); $("err").textContent = "";
    try { var j = await api("POST", "/v1/login", { code: $("code").value }); TOKEN = j.token; lsSet("desk_token", TOKEN); await start(); }
    catch (err) { $("err").textContent = err.message === "login" ? "Код неверный или устарел" : err.message; }
  });
  $("logout").onclick = logout;

  // ---------- chats ----------
  function setOnline(on) {
    var o = $("online"); o.hidden = false; o.className = "pill " + (on ? "on" : "off"); o.textContent = on ? "Мурка на связи" : "Мурка не на связи";
    $("offline").hidden = on || !CUR;
  }
  async function loadChats() {
    var j = await api("GET", "/v1/chats"); CHATS = j.chats; setOnline(j.online); renderList();
  }
  function renderList() {
    var mine = $("onlyMine").checked, html = "";
    CHATS.filter(function (c) { return !mine || c.mine; }).forEach(function (c) {
      html += '<button type="button" class="chat' + (c.id === CUR ? " sel" : "") + '" data-id="' + c.id + '"><span class="dot ' + esc(c.state) + '"></span>' +
        '<span class="t">' + esc(c.title) + '</span><span class="s">' + esc(c.author) + (c.project ? " · " + esc(c.project) : "") + "</span></button>";
    });
    $("chatList").innerHTML = html || '<p class="muted">Чатов пока нет</p>';
  }
  $("chatList").addEventListener("click", function (e) { var b = e.target.closest(".chat"); if (b) { openChat(+b.dataset.id); $("chats").classList.remove("open"); } });
  $("onlyMine").onchange = function () { lsSet("desk_mine", $("onlyMine").checked ? "1" : null); renderList(); };
  $("newChat").onclick = async function () {
    var j = await api("POST", "/v1/chats", { title: "Новый чат" }); await loadChats(); openChat(j.id); $("title").focus(); $("title").select();
  };
  $("title").addEventListener("change", async function () { if (CUR) { await api("POST", "/v1/chats/" + CUR, { title: $("title").value.trim() || "Чат" }); loadChats(); } });
  $("project").addEventListener("change", async function () { if (CUR) { await api("POST", "/v1/chats/" + CUR, { project: $("project").value.trim() }); await loadChats(); emit(); } });
  $("side").onclick = function () { $("chats").classList.toggle("open"); };

  function openChat(id) {
    CUR = id; LAST = 0; turnEl = null; stepsEl = null; lsSet("desk_chat", String(id));
    var c = CHATS.find(function (x) { return x.id === id; }) || {};
    $("chatHead").hidden = false; $("composer").hidden = false; $("title").value = c.title || ""; $("project").value = c.project || "";
    $("msgs").innerHTML = ""; $("empty").hidden = true; renderList(); clearTimeout(timer); poll();
    emit();
  }
  // TB-03: the designer panel (tools.js) follows the open chat and its prototype
  var HOOKS = [];
  function emit() { var c = CHATS.find(function (x) { return x.id === CUR; }) || {}; HOOKS.forEach(function (f) { try { f({ chat: CUR, project: c.project || $("project").value.trim(), title: c.title }); } catch (e) { } }); }
  window.DESK = {
    api: function (m, p, b) { return api(m, p, b); },
    get API() { return API; }, get token() { return TOKEN; }, get chat() { return CUR; },
    get project() { return (CHATS.find(function (x) { return x.id === CUR; }) || {}).project || $("project").value.trim(); },
    onChat: function (f) { HOOKS.push(f); },
    md: function (t) { return md(t); }, esc: esc, imgs: function (f) { return imgs(f); },
    fill: function (text) { $("text").value = text; $("text").dispatchEvent(new Event("input")); $("text").focus(); },
    openChat: function (id) { return loadChats().then(function () { openChat(id); }); },
    newChat: async function (project) { var j = await api("POST", "/v1/chats", { title: project ? "Работа над " + project : "Новый чат", project: project || "" }); await loadChats(); openChat(j.id); return j.id; },
    setProject: async function (name) { if (!CUR) return; $("project").value = name; await api("POST", "/v1/chats/" + CUR, { project: name }); await loadChats(); emit(); },
    pollNow: function () { clearTimeout(timer); poll(); },
    isPhone: function () { return isPhone(); }
  };

  // ---------- messages ----------
  function atBottom() { var m = $("msgs"); return m.scrollHeight - m.scrollTop - m.clientHeight < 80; }
  // pictures show inline; any other file (PDF, docs, sheets, archives, 2026-12-04) is a chip that downloads (the relay sends it as attachment)
  var IMG_T = /^image\/(png|jpeg|webp|gif)$/;
  var FILE_SVG = '<svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true"><path d="M14 3H7a2 2 0 00-2 2v14a2 2 0 002 2h10a2 2 0 002-2V8z M14 3v5h5" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round"/></svg>';
  function mb(n) { return n >= 1048576 ? (n / 1048576).toFixed(1) + " МБ" : Math.max(1, Math.round((n || 0) / 1024)) + " КБ"; }
  function chip(name, size, href) {
    var inner = FILE_SVG + '<span class="fn">' + esc(name) + "</span>" + (size ? '<span class="fs">' + mb(size) + "</span>" : "");
    return href ? '<a class="fchip" href="' + href + '" download="' + esc(name) + '" target="_blank" rel="noopener">' + inner + "</a>" : '<span class="fchip">' + inner + "</span>";
  }
  function imgs(files) {
    if (!files || !files.length) return "";
    return '<div class="imgs">' + files.map(function (f) {
      var url = API + "/v1/file/" + esc(f.id) + "?t=" + encodeURIComponent(TOKEN);
      return IMG_T.test(f.type || "") ? '<img loading="lazy" alt="' + esc(f.name) + '" src="' + url + '">' : chip(f.name, f.size, url);
    }).join("") + "</div>";
  }
  function newTurn() { turnEl = document.createElement("div"); turnEl.className = "turn"; $("msgs").appendChild(turnEl); stepsEl = null; }
  function render(m) {
    if (m.role === "user") {
      newTurn();
      turnEl.insertAdjacentHTML("beforeend", '<div class="u" data-role="user"><span class="a">' + esc(m.author) + "</span>" + linkify(m.text) + imgs(m.files) + "</div>");
      return;
    }
    if (!turnEl) newTurn();
    if (m.role === "step") {
      if (!stepsEl) { stepsEl = document.createElement("details"); stepsEl.className = "steps"; stepsEl.open = true; stepsEl.innerHTML = "<summary>шаги</summary>"; turnEl.appendChild(stepsEl); }
      stepsEl.insertAdjacentHTML("beforeend", '<div class="step" data-role="step">' + esc(m.text) + "</div>");
      stepsEl.querySelector("summary").textContent = "шаги: " + stepsEl.querySelectorAll(".step").length;
      return;
    }
    if (m.role === "text") { stepsEl = null; turnEl.insertAdjacentHTML("beforeend", '<div class="b" data-role="text">' + md(m.text) + imgs(m.files) + "</div>"); return; }
    var cls = m.role === "error" ? "st err" : m.role === "done" ? "st done" : "st";
    turnEl.insertAdjacentHTML("beforeend", '<div class="' + cls + '" data-role="' + esc(m.role) + '">' + linkify(m.text) + imgs(m.files) + "</div>");
    if (m.role === "done" || m.role === "error") turnEl.querySelectorAll("details.steps").forEach(function (d) { d.open = false; });
  }
  var STATE_RU = { idle: "", queued: "в очереди…", running: "Мурка работает…", error: "ошибка", stopped: "остановлено" };
  async function poll() {
    var id = CUR; if (!id) return;
    try {
      var stick = atBottom(), j = await api("GET", "/v1/chats/" + id + "/msgs?after=" + LAST);
      if (id !== CUR) return;
      j.msgs.forEach(function (m) { render(m); LAST = Math.max(LAST, m.id); });
      $("empty").hidden = LAST > 0;
      if (j.msgs.length && (stick || j.msgs.some(function (m) { return m.role === "user"; }))) $("msgs").scrollTop = $("msgs").scrollHeight;
      STATE = j.state; $("state").textContent = STATE_RU[STATE] || ""; $("state").dataset.state = STATE;
      $("stop").hidden = !(STATE === "running" || STATE === "queued"); setOnline(j.online);
      var c = CHATS.find(function (x) { return x.id === id; }); if (c && c.state !== STATE) { c.state = STATE; renderList(); }
    } catch (e) { if (e.message === "login") return; }
    timer = setTimeout(poll, STATE === "running" || STATE === "queued" ? 1500 : 6000);
  }

  // ---------- composer ----------
  function resize(file) {
    return new Promise(function (ok, bad) {
      var img = new Image(), url = URL.createObjectURL(file);
      img.onload = function () {
        var k = Math.min(1, 1600 / Math.max(img.width, img.height)), c = document.createElement("canvas");
        c.width = Math.round(img.width * k); c.height = Math.round(img.height * k); c.getContext("2d").drawImage(img, 0, 0, c.width, c.height);
        URL.revokeObjectURL(url);
        var q = 0.85, data = c.toDataURL("image/jpeg", q);
        while (data.length * 0.75 > 1.15 * 1024 * 1024 && q > 0.4) { q -= 0.15; data = c.toDataURL("image/jpeg", q); }
        ok({ name: (file.name || "image").replace(/\.\w+$/, "") + ".jpg", type: "image/jpeg", data: data.split(",")[1], preview: data, size: Math.round(data.length * 0.75) });
      };
      img.onerror = function () { URL.revokeObjectURL(url); bad(new Error("не картинка")); };
      img.src = url;
    });
  }
  // any file type (TB-02.8): pictures are shrunk and sent inline; every other file (<= 20 MB) is uploaded in parts before the message
  var MAX_FILES = 10, MAX_BYTES = 20 * 1024 * 1024;
  async function addFiles(list) {
    var skipped = [];
    for (var i = 0; i < list.length; i++) {
      var f = list[i];
      if (pending.length >= MAX_FILES) { skipped.push(f.name + " (не больше " + MAX_FILES + " файлов)"); continue; }
      if (IMG_T.test(f.type) || /^image\/(bmp|avif)$/.test(f.type)) { try { pending.push(await resize(f)); continue; } catch (e) { } }
      if (f.size > MAX_BYTES) { skipped.push(f.name + " (больше 20 МБ)"); continue; }
      if (!f.size) { skipped.push(f.name + " (пустой)"); continue; }
      pending.push({ name: f.name || "file", type: f.type || "application/octet-stream", size: f.size, blob: f });
    }
    $("sendErr").textContent = skipped.length ? "Не приложено: " + skipped.join(", ") : "";
    drawThumbs();
  }
  function drawThumbs() {
    $("thumbs").innerHTML = pending.map(function (f, i) {
      return '<span class="thumb">' + (f.preview ? '<img alt="" src="' + f.preview + '">' : chip(f.name, f.size)) + '<button type="button" data-i="' + i + '" aria-label="Убрать">×</button></span>';
    }).join("");
  }
  function b64(blob) {
    return new Promise(function (ok, bad) { var r = new FileReader(); r.onload = function () { ok(String(r.result).split(",")[1] || ""); }; r.onerror = function () { bad(new Error("файл не читается")); }; r.readAsDataURL(blob); });
  }
  async function uploadAll() {   // ids are kept on the pending entry, so a failed send is retried without uploading again
    var total = 0, done = 0;
    pending.forEach(function (f) { if (f.blob && !f.id) total += f.size; });
    for (var i = 0; i < pending.length; i++) {
      var f = pending[i]; if (!f.blob || f.id) continue;
      var st = await api("POST", "/v1/upload", { name: f.name, type: f.type, size: f.size });
      for (var k = 0; k < st.parts; k++) {
        var part = f.blob.slice(k * st.part, Math.min(f.size, (k + 1) * st.part));
        $("upl").textContent = "Загружаю файлы: " + mb(done) + " из " + mb(total);
        await api("POST", "/v1/upload/" + st.id + "/" + k, { data: await b64(part) });
        done += part.size;
      }
      f.id = st.id;
    }
    $("upl").textContent = "";
  }
  $("thumbs").addEventListener("click", function (e) { var b = e.target.closest("button"); if (b) { pending.splice(+b.dataset.i, 1); drawThumbs(); } });
  $("attach").onclick = function () { $("file").click(); };
  $("file").onchange = function () { addFiles($("file").files); $("file").value = ""; };
  $("text").addEventListener("paste", function (e) { var f = [].slice.call((e.clipboardData || {}).files || []); if (f.length) { e.preventDefault(); addFiles(f); } });
  // drop files onto the composer (desktop)
  $("composer").addEventListener("dragover", function (e) { if (e.dataTransfer && [].indexOf.call(e.dataTransfer.types || [], "Files") >= 0) { e.preventDefault(); $("composer").classList.add("drop"); } });
  $("composer").addEventListener("dragleave", function () { $("composer").classList.remove("drop"); });
  $("composer").addEventListener("drop", function (e) { $("composer").classList.remove("drop"); var f = [].slice.call((e.dataTransfer || {}).files || []); if (f.length) { e.preventDefault(); addFiles(f); } });
  // desktop: Enter sends (like the CLI); phone: Enter is a new line, the Send button sends (a phone keyboard has no Shift+Enter)
  $("text").addEventListener("keydown", function (e) { if (e.key === "Enter" && !e.shiftKey && !e.isComposing && !isPhone()) { e.preventDefault(); $("composer").requestSubmit(); } });
  $("text").addEventListener("input", function () { this.style.height = "auto"; this.style.height = Math.min(this.scrollHeight, window.innerHeight * 0.4) + "px"; });
  document.querySelectorAll(".exa").forEach(function (b) { b.onclick = function () { $("text").value = b.textContent; $("text").focus(); }; });
  $("composer").addEventListener("submit", async function (e) {
    e.preventDefault(); $("sendErr").textContent = "";
    var text = $("text").value; if (!text.trim() && !pending.length) return;
    $("send").disabled = true;
    try {
      await uploadAll();
      await api("POST", "/v1/chats/" + CUR + "/send", { text: text, files: pending.map(function (f) { return f.id ? { id: f.id } : { name: f.name, type: f.type, data: f.data }; }) });
      $("text").value = ""; $("text").style.height = ""; pending = []; drawThumbs();
      STATE = STATE === "running" ? "running" : "queued"; clearTimeout(timer); poll();
    } catch (err) { $("upl").textContent = ""; $("sendErr").textContent = err.message === "login" ? "" : "Не отправилось: " + err.message; }
    $("send").disabled = false;
  });
  $("stop").onclick = async function () { try { await api("POST", "/v1/chats/" + CUR + "/stop"); $("state").textContent = "останавливаю…"; } catch (e) { } };
  $("msgs").addEventListener("click", function (e) {
    var im = e.target.closest(".imgs img"); if (!im) return;
    var lb = document.createElement("div"); lb.className = "lightbox"; lb.innerHTML = '<img alt="" src="' + im.src + '">'; lb.onclick = function () { lb.remove(); }; document.body.appendChild(lb);
  });
  function isPhone() { return window.matchMedia("(max-width: 760px)").matches; }
  function mobile() {
    $("side").hidden = !isPhone();
    $("text").placeholder = isPhone() ? "Что сделать? Можно приложить картинку или любой файл." : "Что сделать? Enter - отправить, Shift+Enter - новая строка. Файлы любого типа: скрепка, вставка из буфера или перетащить сюда.";
  }
  window.addEventListener("resize", mobile);

  // ---------- start ----------
  async function start() {
    var me = await api("GET", "/v1/me"); ME = me;
    $("gate").hidden = true; $("app").hidden = false; $("logout").hidden = false; $("who").textContent = me.name; mobile();
    $("onlyMine").checked = lsGet("desk_mine") === "1";
    await loadChats();
    if (window.DESK_TOOLS) window.DESK_TOOLS.start();
    var want = +(lsGet("desk_chat") || 0);
    if (CHATS.some(function (c) { return c.id === want; })) openChat(want);
    else if (CHATS.length) openChat((CHATS.find(function (c) { return c.mine; }) || CHATS[0]).id);
    else { $("empty").hidden = false; }
    clearInterval(listTimer); listTimer = setInterval(function () { loadChats().catch(function () { }); }, 10000);
  }
  async function boot() {
    var cfg = await (await fetch("config.json?t=" + Date.now(), { cache: "no-store" })).json();
    API = String(cfg.api).replace(/\/$/, "");
    var o = qs.get("api"); if (o && /^http:\/\/(127\.0\.0\.1|localhost):\d+$/.test(o)) API = o;   // page gate against a local relay only
    TOKEN = lsGet("desk_token");
    if (TOKEN) start().catch(function () { logout(); }); else $("gate").hidden = false;
  }
  boot();
})();
