/* RemoteConfig JSON editor (spec Tools/RemoteConfig/Docs/Specs/RC-03). One component for config.json, schema.json and levels:
 * «Дерево» (lazy rows: a node's children are built only while it is open, so a 7000-node DawnVigil config paints in milliseconds) and
 * «Код» (line numbers, error «строка N, столбец M», a click on the error moves the caret there). Both modes edit the SAME draft through
 * get() / set(); every structural edit and the first keystroke of a field push one undo step (UNDO_MAX). No browser dialogs: a container
 * with children is deleted by a second click. Paths are key arrays (a key may hold a dot); the dot string is only for people and diffs.
 *   var ed = JsonEd.create({ host, get, set, live, check(pathStr, v) -> error | null, onChange(), onBad(bool), toast(msg, bad),
 *                            mode: "tree" | "code", ids: { code, err }, rootObject: true });
 */
(function (root) {
  "use strict";
  var UNDO_MAX = 200, SEARCH_MIN = 2, OPEN_ALL_MAX = 5000, ROW_CAP = 800;
  var TYPES = [["string", "текст"], ["number", "число"], ["boolean", "да / нет"], ["null", "null"], ["object", "объект"], ["array", "список"]];
  function typeOf(v) { return v === null ? "null" : Array.isArray(v) ? "array" : typeof v; }
  function isObj(v) { return v !== null && typeof v === "object" && !Array.isArray(v); }
  function isBox(v) { return v !== null && typeof v === "object"; }
  function clone(v) { return v === undefined ? undefined : JSON.parse(JSON.stringify(v)); }
  function same(a, b) { return JSON.stringify(a) === JSON.stringify(b); }
  function canon(v) { return JSON.stringify(v, null, 2) + "\n"; }
  function el(tag, attrs, kids) {
    var e = document.createElement(tag);
    for (var k in attrs || {}) { var v = attrs[k]; if (v == null || v === false) continue; if (k === "text") e.textContent = v; else if (k.slice(0, 2) === "on") e.addEventListener(k.slice(2), v); else e.setAttribute(k, v === true ? "" : v); }
    (kids || []).forEach(function (c) { if (c != null) e.appendChild(typeof c === "string" ? document.createTextNode(c) : c); });
    return e;
  }
  function getAt(o, p) { for (var i = 0; i < p.length; i++) { if (o == null || typeof o !== "object") return undefined; o = o[p[i]]; } return o; }
  function pid(p) { return JSON.stringify(p); }
  function dot(p) { return p.join("."); }
  function short(v) { if (v === undefined) return "нет"; var s = JSON.stringify(v); return s.length > 60 ? s.slice(0, 57) + "..." : s; }
  function count(v) { return Array.isArray(v) ? v.length + " шт." : Object.keys(v).length + " " + plural(Object.keys(v).length, "ключ", "ключа", "ключей"); }
  function plural(n, a, b, c) { var m = n % 10, h = n % 100; return m === 1 && h !== 11 ? a : m >= 2 && m <= 4 && (h < 12 || h > 14) ? b : c; }
  // Type change keeps what it can (RC-03 §4).
  function convert(v, t) {
    var from = typeOf(v);
    if (t === from) return v;
    if (t === "string") return from === "object" || from === "array" ? "" : from === "null" ? "" : String(v);
    if (t === "number") { var n = from === "boolean" ? (v ? 1 : 0) : +v; return from !== "object" && from !== "array" && isFinite(n) && v !== null && v !== "" ? n : 0; }
    if (t === "boolean") return from === "object" || from === "array" ? false : !!v && v !== "false" && v !== "0";
    if (t === "null") return null;
    if (t === "object") return from === "array" ? v.reduce(function (o, x, i) { o[String(i)] = x; return o; }, {}) : {};
    if (t === "array") return from === "object" ? Object.keys(v).map(function (k) { return v[k]; }) : from === "null" || from === "string" && v === "" ? [] : [v];
    return v;
  }
  function blank(t) { return t === "string" ? "" : t === "number" ? 0 : t === "boolean" ? false : t === "object" ? {} : t === "array" ? [] : null; }
  // rebuild an object with key `k` replaced / inserted / moved, keeping the order of the others
  function rekey(obj, fn) { var ks = fn(Object.keys(obj)), out = {}; ks.forEach(function (x) { out[x[0]] = x[1]; }); Object.keys(obj).forEach(function (k) { delete obj[k]; }); Object.keys(out).forEach(function (k) { obj[k] = out[k]; }); }
  function errPos(msg, text) {
    var m = /line (\d+) column (\d+)/.exec(msg); if (m) { var ln = +m[1], col = +m[2], pos = 0, lines = text.split("\n"); for (var i = 0; i < ln - 1 && i < lines.length; i++) pos += lines[i].length + 1; return { line: ln, col: col, pos: pos + col - 1 }; }
    m = /position (\d+)/.exec(msg); var p = m ? +m[1] : text.length, before = text.slice(0, p).split("\n");
    return { line: before.length, col: before[before.length - 1].length + 1, pos: p };
  }

  function create(o) {
    var st = { mode: o.mode || "tree", open: {}, sel: null, q: "", undo: [], redo: [], bad: false, armed: null, form: null, typing: null };
    var host = o.host; host.innerHTML = ""; host.classList.add("jed");
    var get = o.get, live = o.live || function () { return undefined; };
    function changed() { o.onChange && o.onChange(); }
    function setBad(b) { st.bad = b; o.onBad && o.onBad(b); modeBtns(); }
    function snap() { st.undo.push(JSON.stringify(get())); if (st.undo.length > UNDO_MAX) st.undo.shift(); st.redo = []; undoBtns(); }
    function commitStruct(fn) { snap(); fn(); render(); changed(); }

    // ---------- chrome ----------
    var bTree = el("button", { type: "button", "data-jmode": "tree", onclick: function () { setMode("tree"); } }, ["Дерево"]);
    var bCode = el("button", { type: "button", "data-jmode": "code", onclick: function () { setMode("code"); } }, ["Код"]);
    var search = el("input", { type: "search", class: "field jsearch", placeholder: "Найти ключ или значение", "aria-label": "Найти ключ или значение" });
    var hits = el("span", { class: "muted jhits" });
    var bOpen = el("button", { type: "button", class: "ghost small", "data-jact": "openall", onclick: function () { openAll(true); } }, ["Открыть всё"]);
    var bClose = el("button", { type: "button", class: "ghost small", "data-jact": "closeall", onclick: function () { openAll(false); } }, ["Закрыть всё"]);
    var bUndo = el("button", { type: "button", class: "ghost small", "data-jact": "undo", title: "Ctrl+Z", onclick: function () { undo(); } }, ["Шаг назад"]);
    var bRedo = el("button", { type: "button", class: "ghost small", "data-jact": "redo", title: "Ctrl+Shift+Z / Ctrl+Y", onclick: function () { redo(); } }, ["Шаг вперёд"]);
    var top = el("div", { class: "jtop" }, [el("span", { class: "seg", role: "group", "aria-label": "Вид JSON" }, [bTree, bCode]), search, hits, el("span", { class: "grow" }), bOpen, bClose, bUndo, bRedo]);
    var selBar = el("div", { class: "jsel" }), formBox = el("div", { class: "jform", hidden: true });
    var tree = el("div", { class: "jtree", role: "tree", "aria-label": "JSON" });
    var gutter = el("pre", { class: "jgut", "aria-hidden": "true" });
    var ta = el("textarea", { class: "code jcode", spellcheck: "false", id: o.ids && o.ids.code, "aria-label": "JSON код", wrap: "off" });
    var cerr = el("button", { type: "button", class: "jerr bad", id: o.ids && o.ids.err, hidden: true });
    var codeBox = el("div", { class: "jcodebox" }, [el("div", { class: "jcodewrap" }, [gutter, ta]), cerr, el("div", { class: "row" }, [
      el("button", { type: "button", class: "ghost small", "data-jact": "format", onclick: function () { if (!st.bad) ta.value = canon(get()); lines(); } }, ["Формат"]),
      el("button", { type: "button", class: "ghost small", "data-jact": "compact", onclick: function () { if (!st.bad) ta.value = JSON.stringify(get()) + "\n"; lines(); } }, ["Сжать"])])]);
    host.appendChild(top); host.appendChild(selBar); host.appendChild(formBox); host.appendChild(tree); host.appendChild(codeBox);
    function modeBtns() { bTree.setAttribute("aria-pressed", st.mode === "tree" ? "true" : "false"); bCode.setAttribute("aria-pressed", st.mode === "code" ? "true" : "false"); }
    function undoBtns() { bUndo.disabled = !st.undo.length; bRedo.disabled = !st.redo.length; }
    function setMode(m) {
      if (m === "tree" && st.bad) { o.toast && o.toast("Сначала исправьте JSON", true); return; }
      st.mode = m; render(); o.onMode && o.onMode(m);
    }
    search.addEventListener("input", function () { st.q = search.value.trim().toLowerCase(); renderTree(); });
    host.addEventListener("keydown", function (e) {
      if (!(e.ctrlKey || e.metaKey)) return;
      var k = e.key.toLowerCase();
      if (k === "z" && !e.shiftKey) { if (e.target === ta) return; e.preventDefault(); undo(); }
      else if (k === "y" || (k === "z" && e.shiftKey)) { if (e.target === ta) return; e.preventDefault(); redo(); }
    });
    function undo() { if (!st.undo.length) return; st.redo.push(JSON.stringify(get())); o.set(JSON.parse(st.undo.pop())); st.typing = null; setBad(false); render(); changed(); }
    function redo() { if (!st.redo.length) return; st.undo.push(JSON.stringify(get())); o.set(JSON.parse(st.redo.pop())); st.typing = null; setBad(false); render(); changed(); }

    // ---------- tree ----------
    function rowsNow() {
      var out = [], r = get();
      if (st.q.length >= SEARCH_MIN) {
        var keep = {};
        (function walk(v, p) {
          if (p.length) {
            var k = String(p[p.length - 1]).toLowerCase(), hit = k.indexOf(st.q) >= 0 || (!isBox(v) && String(v).toLowerCase().indexOf(st.q) >= 0) || dot(p).toLowerCase() === st.q;
            if (hit) { for (var i = 1; i <= p.length; i++) keep[pid(p.slice(0, i))] = i === p.length ? 2 : keep[pid(p.slice(0, i))] || 1; }
          }
          if (isBox(v)) Object.keys(v).forEach(function (k) { walk(v[k], p.concat(Array.isArray(v) ? +k : k)); });
        })(r, []);
        (function walk2(v, p, d) { Object.keys(v).forEach(function (k) { var q = p.concat(Array.isArray(v) ? +k : k), id = pid(q); if (!keep[id]) return; out.push({ p: q, v: v[k], d: d, hit: keep[id] === 2 }); if (isBox(v[k])) walk2(v[k], q, d + 1); }); })(r, [], 0);
        hits.textContent = out.filter(function (x) { return x.hit; }).length + " совп.";
        return out;
      }
      hits.textContent = "";
      (function walk(v, p, d) { Object.keys(v).forEach(function (k) { var q = p.concat(Array.isArray(v) ? +k : k); out.push({ p: q, v: v[k], d: d }); if (isBox(v[k]) && st.open[pid(q)]) walk(v[k], q, d + 1); }); })(r, [], 0);
      return out;
    }
    function renderTree() {
      tree.innerHTML = "";
      var r = get();
      if (!isBox(r)) { tree.appendChild(el("div", { class: "muted pad", text: "Документ не объект: правьте в режиме «Код»." })); return; }
      var rows = rowsNow();
      rows.slice(0, ROW_CAP).forEach(function (x) { tree.appendChild(rowEl(x)); });
      if (rows.length > ROW_CAP) tree.appendChild(el("div", { class: "muted pad", text: "показаны первые " + ROW_CAP + " строк из " + rows.length + ": уточните поиск или закройте ветки" }));
      if (!rows.length) tree.appendChild(el("div", { class: "muted pad", text: st.q.length >= SEARCH_MIN ? "ничего не найдено" : "пусто: нажмите «+ Ключ»" }));
      tree.dataset.rows = String(rows.length);
      renderSel();
    }
    function mark(row, p) {
      var cur = getAt(get(), p), old = getAt(live(), p), ch = live() !== undefined && !same(cur, old), err = !isBox(cur) && o.check ? o.check(dot(p), cur) : null;
      row.classList.toggle("changed", ch); row.classList.toggle("invalid", !!err);
      row.querySelector(".was").textContent = ch ? (old === undefined ? "новое" : "было: " + short(old)) : "";
      row.querySelector(".err").textContent = err || "";
    }
    function valueEl(p, v, row) {
      var t = typeOf(v), inp;
      function start() { if (st.typing !== pid(p)) { snap(); st.typing = pid(p); } }
      function put(nv) { var par = getAt(get(), p.slice(0, -1)); par[p[p.length - 1]] = nv; mark(row, p); changed(); }
      if (t === "boolean") { inp = el("input", { type: "checkbox", "aria-label": dot(p), "data-jval": dot(p) }); inp.checked = v; inp.addEventListener("change", function () { snap(); st.typing = null; put(inp.checked); }); return el("label", { class: "sw" }, [inp, el("span")]); }
      if (t === "number") {
        inp = el("input", { type: "text", inputmode: "decimal", class: "jnum", "aria-label": dot(p), "data-jval": dot(p) }); inp.value = String(v);
        inp.addEventListener("input", function () { start(); var s = inp.value.trim(), n = +s; if (s !== "" && isFinite(n)) { inp.removeAttribute("aria-invalid"); put(n); } else inp.setAttribute("aria-invalid", "true"); }); return inp;
      }
      if (t === "string") { inp = el("input", { type: "text", "aria-label": dot(p), "data-jval": dot(p) }); inp.value = v; inp.addEventListener("input", function () { start(); put(inp.value); }); return inp; }
      if (t === "null") return el("span", { class: "muted", text: "null" });
      return el("span", { class: "muted jcount", text: count(v) });
    }
    function rowEl(x) {
      var p = x.p, v = x.v, box = isBox(v), open = !!st.open[pid(p)] || st.q.length >= SEARCH_MIN;
      var row = el("div", { class: "jn" + (x.hit ? " hit" : "") + (st.sel && pid(st.sel) === pid(p) ? " sel" : ""), role: "treeitem", "data-jp": pid(p), "data-path": dot(p), "aria-selected": st.sel && pid(st.sel) === pid(p) ? "true" : "false", style: "padding-left:" + (6 + x.d * 18) + "px" });
      var tg = box ? el("button", { type: "button", class: "jtg" + (open ? " open" : ""), "aria-label": (open ? "закрыть " : "открыть ") + dot(p), "aria-expanded": open ? "true" : "false", onclick: function (e) { e.stopPropagation(); var id = pid(p); if (st.open[id]) delete st.open[id]; else st.open[id] = 1; renderTree(); } }) : el("span", { class: "jtg none" });
      var key = el("code", { class: "jk" + (typeof p[p.length - 1] === "number" ? " ix" : ""), text: String(p[p.length - 1]) });
      var ts = el("select", { class: "jt", "aria-label": "тип " + dot(p), "data-jtype": dot(p) });
      TYPES.forEach(function (t) { var op = el("option", { value: t[0], text: t[1] }); if (t[0] === typeOf(v)) op.selected = true; ts.appendChild(op); });
      ts.addEventListener("change", function () { var nt = ts.value; commitStruct(function () { var par = getAt(get(), p.slice(0, -1)); par[p[p.length - 1]] = convert(par[p[p.length - 1]], nt); }); });
      [tg, key, ts, valueEl(p, v, row), o.tag ? o.tag(dot(p)) : null, el("span", { class: "was" }), el("span", { class: "err" })].forEach(function (c) { if (c) row.appendChild(c); });
      row.addEventListener("click", function (e) { if (e.target.closest("input,select,label,button")) { if (!st.sel || pid(st.sel) !== pid(p)) { st.sel = p; markSel(); } return; } st.sel = p; markSel(); });
      mark(row, p);
      return row;
    }
    function markSel() { tree.querySelectorAll(".jn").forEach(function (r) { var on = st.sel && r.dataset.jp === pid(st.sel); r.classList.toggle("sel", !!on); r.setAttribute("aria-selected", on ? "true" : "false"); }); st.armed = null; renderSel(); }
    function openAll(on) {
      if (!on) { st.open = {}; renderTree(); return; }
      var n = 0; st.open = {};
      (function walk(v, p) { if (n > OPEN_ALL_MAX) return; Object.keys(v).forEach(function (k) { var q = p.concat(Array.isArray(v) ? +k : k); if (isBox(v[k])) { st.open[pid(q)] = 1; n++; walk(v[k], q); } }); })(get(), []);
      if (n > OPEN_ALL_MAX) o.toast && o.toast("Слишком много веток: открыто " + OPEN_ALL_MAX + ". Пользуйтесь поиском.", true);
      renderTree();
    }

    // ---------- selection actions ----------
    function parentOf(p) { return getAt(get(), p.slice(0, -1)); }
    function act(name, label, fn, cls) { return el("button", { type: "button", class: "ghost small" + (cls ? " " + cls : ""), "data-jact": name, onclick: fn }, [label]); }
    function renderSel() {
      selBar.innerHTML = "";
      var r = get(); if (!isBox(r)) return;
      var p = st.sel && getAt(r, st.sel) !== undefined ? st.sel : null; st.sel = p;
      var v = p ? getAt(r, p) : r, par = p ? parentOf(p) : null;
      selBar.appendChild(el("code", { class: "jpath", text: p ? dot(p) : "(корень)" }));
      if (isBox(v)) selBar.appendChild(act("addin", Array.isArray(v) ? "+ Элемент" : "+ Ключ", function () { addForm(p || [], v); }));
      if (p) {
        selBar.appendChild(act("addnext", "+ Рядом", function () { addForm(p.slice(0, -1), par, p[p.length - 1]); }));
        if (isObj(par)) selBar.appendChild(act("rename", "Переименовать", function () { renameForm(p); }));
        selBar.appendChild(act("dup", "Копия", function () { dup(p); }));
        selBar.appendChild(act("up", "Выше", function () { move(p, -1); }));
        selBar.appendChild(act("down", "Ниже", function () { move(p, 1); }));
        selBar.appendChild(act("copypath", "Путь", function () { var s = dot(p); (navigator.clipboard ? navigator.clipboard.writeText(s) : Promise.reject()).then(function () { o.toast && o.toast("Скопировано: " + s); }, function () { o.toast && o.toast(s); }); }));
        var many = isBox(v) && Object.keys(v).length > 0, armed = st.armed === pid(p);
        selBar.appendChild(act("del", armed ? "Точно удалить " + count(v) + "?" : "Удалить", function () {
          if (many && !armed) { st.armed = pid(p); renderSel(); return; }
          commitStruct(function () { var pr = parentOf(p), k = p[p.length - 1]; if (Array.isArray(pr)) pr.splice(k, 1); else delete pr[k]; st.sel = p.length > 1 ? p.slice(0, -1) : null; st.armed = null; });
        }, "danger"));
      }
    }
    function uniqueKey(obj, base) { if (!(base in obj)) return base; for (var i = 2; ; i++) if (!((base + "_" + i) in obj)) return base + "_" + i; }
    function closeForm() { st.form = null; formBox.hidden = true; formBox.innerHTML = ""; }
    function addForm(cp, c, after) {   // add into container c at path cp; `after` = sibling key / index to insert behind
      formBox.innerHTML = ""; formBox.hidden = false; st.form = "add";
      var arr = Array.isArray(c), last = arr && c.length ? c[c.length - 1] : undefined;
      var kIn = arr ? null : el("input", { class: "field", "data-jf": "key", placeholder: "имя ключа", "aria-label": "имя нового ключа" });
      var tIn = el("select", { class: "field", "data-jf": "type", "aria-label": "тип" }); TYPES.forEach(function (t) { tIn.appendChild(el("option", { value: t[0], text: t[1] })); });
      tIn.value = arr && last !== undefined ? typeOf(last) : "number";
      var er = el("span", { class: "bad" });
      function go() {
        var t = tIn.value, val = arr && last !== undefined && typeOf(last) === t ? clone(last) : blank(t);
        if (!arr) { var k = kIn.value.trim(); if (!k) { er.textContent = "впишите имя ключа"; return; } if (k in c) { er.textContent = "ключ «" + k + "» уже есть"; return; } }
        commitStruct(function () {
          var tgt = getAt(get(), cp);
          if (arr) { var at = after === undefined ? tgt.length : after + 1; tgt.splice(at, 0, val); st.sel = cp.concat(at); }
          else if (after === undefined) { tgt[k] = val; st.sel = cp.concat(k); }
          else { rekey(tgt, function (ks) { var out = []; ks.forEach(function (x) { out.push([x, tgt[x]]); if (x === after) out.push([k, val]); }); return out; }); st.sel = cp.concat(k); }
          if (cp.length) st.open[pid(cp)] = 1;
          closeForm();
        });
      }
      [el("span", { class: "muted", text: (after === undefined ? "Добавить в " : "Добавить после " + after + " в ") + (cp.length ? dot(cp) : "корень") }), kIn, tIn,
        el("button", { type: "button", class: "primary small", "data-jf": "ok", onclick: go }, ["Добавить"]), el("button", { type: "button", class: "ghost small", "data-jf": "cancel", onclick: closeForm }, ["Отмена"]), er].forEach(function (x) { if (x) formBox.appendChild(x); });
      (kIn || tIn).addEventListener("keydown", function (e) { if (e.key === "Enter") { e.preventDefault(); go(); } });
      (kIn || tIn).focus();
    }
    function renameForm(p) {
      formBox.innerHTML = ""; formBox.hidden = false; st.form = "rename";
      var old = p[p.length - 1], kIn = el("input", { class: "field", "data-jf": "key", "aria-label": "новое имя ключа" }); kIn.value = old;
      var er = el("span", { class: "bad" });
      function go() {
        var k = kIn.value.trim(), par = parentOf(p);
        if (!k) { er.textContent = "имя не может быть пустым"; return; }
        if (k === old) { closeForm(); return; }
        if (k in par) { er.textContent = "ключ «" + k + "» уже есть"; return; }
        commitStruct(function () { var pr = parentOf(p); rekey(pr, function (ks) { return ks.map(function (x) { return [x === old ? k : x, pr[x]]; }); }); var wasOpen = st.open[pid(p)]; delete st.open[pid(p)]; st.sel = p.slice(0, -1).concat(k); if (wasOpen) st.open[pid(st.sel)] = 1; closeForm(); });
      }
      kIn.addEventListener("keydown", function (e) { if (e.key === "Enter") { e.preventDefault(); go(); } });
      [el("span", { class: "muted", text: "Переименовать " + dot(p) }), kIn, el("button", { type: "button", class: "primary small", "data-jf": "ok", onclick: go }, ["Готово"]), el("button", { type: "button", class: "ghost small", "data-jf": "cancel", onclick: closeForm }, ["Отмена"]), er].forEach(function (x) { formBox.appendChild(x); });
      kIn.focus(); kIn.select();
    }
    function dup(p) {
      commitStruct(function () {
        var pr = parentOf(p), k = p[p.length - 1];
        if (Array.isArray(pr)) { pr.splice(k + 1, 0, clone(pr[k])); st.sel = p.slice(0, -1).concat(k + 1); }
        else { var nk = uniqueKey(pr, k + "_copy"); rekey(pr, function (ks) { var out = []; ks.forEach(function (x) { out.push([x, pr[x]]); if (x === k) out.push([nk, clone(pr[k])]); }); return out; }); st.sel = p.slice(0, -1).concat(nk); }
      });
    }
    function move(p, d) {
      var pr = parentOf(p), k = p[p.length - 1];
      if (Array.isArray(pr)) { var j = k + d; if (j < 0 || j >= pr.length) return; commitStruct(function () { var a = parentOf(p), t = a[k]; a[k] = a[j]; a[j] = t; st.sel = p.slice(0, -1).concat(j); }); return; }
      var ks = Object.keys(pr), i = ks.indexOf(k), j2 = i + d; if (j2 < 0 || j2 >= ks.length) return;
      commitStruct(function () { var a = parentOf(p); rekey(a, function (list) { var t = list[i]; list[i] = list[j2]; list[j2] = t; return list.map(function (x) { return [x, a[x]]; }); }); });
    }

    // ---------- code ----------
    function lines() {
      var n = ta.value.split("\n").length, bad = st.badLine || 0, out = [];
      for (var i = 1; i <= n; i++) out.push(i === bad ? "<b>" + i + "</b>" : String(i));
      gutter.innerHTML = out.join("\n"); gutter.scrollTop = ta.scrollTop;
    }
    ta.addEventListener("scroll", function () { gutter.scrollTop = ta.scrollTop; });
    ta.addEventListener("focus", function () { st.codeSnap = false; });
    ta.addEventListener("keydown", function (e) {
      if (e.key !== "Tab") return; e.preventDefault();
      var s = ta.selectionStart, en = ta.selectionEnd; ta.value = ta.value.slice(0, s) + "  " + ta.value.slice(en); ta.selectionStart = ta.selectionEnd = s + 2; ta.dispatchEvent(new Event("input"));
    });
    ta.addEventListener("input", function () {
      var v, text = ta.value;
      try { v = JSON.parse(text); if (o.rootObject !== false && !isObj(v)) throw new Error("нужен объект { } на верхнем уровне"); }
      catch (e) {
        var ps = errPos(e.message, text); st.badLine = ps.line; st.badPos = ps.pos;
        cerr.hidden = false; cerr.textContent = "JSON с ошибкой: строка " + ps.line + ", столбец " + ps.col + " (" + e.message.replace(/^JSON\.parse: /, "") + "). Нажмите, чтобы перейти.";
        setBad(true); lines(); return;
      }
      if (!st.codeSnap) { st.undo.push(st.lastGood || JSON.stringify(get())); if (st.undo.length > UNDO_MAX) st.undo.shift(); st.redo = []; st.codeSnap = true; undoBtns(); }
      st.badLine = 0; cerr.hidden = true; cerr.textContent = ""; o.set(v); st.lastGood = JSON.stringify(v); setBad(false); lines(); changed();
    });
    cerr.addEventListener("click", function () { ta.focus(); ta.setSelectionRange(st.badPos, st.badPos); var lh = parseFloat(getComputedStyle(ta).lineHeight) || 19; ta.scrollTop = Math.max(0, (st.badLine - 4) * lh); });

    function render() {
      modeBtns(); undoBtns();
      var tr = st.mode === "tree";
      tree.hidden = !tr; selBar.hidden = !tr; search.hidden = !tr; hits.hidden = !tr; bOpen.hidden = !tr; bClose.hidden = !tr; if (!tr) closeForm();
      codeBox.hidden = tr;
      if (tr) renderTree();
      else if (!st.bad) { ta.value = canon(get()); st.lastGood = JSON.stringify(get()); st.badLine = 0; cerr.hidden = true; lines(); }
      host.dataset.mode = st.mode;
    }
    render();
    return { render: render, setMode: setMode, mode: function () { return st.mode; }, bad: function () { return st.bad; }, undo: undo, redo: redo, select: function (p) { st.sel = p; renderTree(); } };
  }
  root.JsonEd = { create: create, convert: convert, errPos: errPos };
})(typeof window !== "undefined" ? window : globalThis);
