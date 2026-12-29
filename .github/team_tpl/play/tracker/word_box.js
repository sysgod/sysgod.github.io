// Writing with comfort (block W): a field with buttons for the look of words, names after «@», signs after «:», an insert menu after «/», pictures and
// video inside the text. Used by the words and the text of a record, by letters, pages and news.
import { firstOf, partsOf } from "tracker/hooks";
import { debounce, html, icon, raw, STICKERS, toast } from "tracker/base";
import { api, attempt, canEdit, isGuest, state } from "tracker/api";
import { ask } from "tracker/dialogs";

const SIGNS = {
  "👍": "класс палец да", "❤️": "сердце люблю", "🔥": "огонь", "🎉": "праздник ура", "😄": "улыбка смех", "🙏": "спасибо прошу", "👏": "браво хлопаю", "🚀": "ракета запуск", "✅": "готово галочка",
  "👀": "смотрю глаза", "🤔": "думаю", "😢": "грусть", "😮": "ого удивление", "😂": "смешно", "💯": "сто", "⚠️": "внимание", "🐞": "баг жук", "🎮": "игра", "🎨": "графика краски", "🔊": "звук",
  "⏰": "время часы", "📌": "важно кнопка", "💡": "идея лампа", "💎": "кристалл", "💰": "деньги", "🏆": "кубок победа", "🍕": "пицца", "☕": "кофе", "🌙": "ночь", "☀️": "солнце", "❓": "вопрос", "❌": "нет крест",
  "🚂": "поезд", "🏗️": "стройка", "🧪": "проверка тест", "📦": "сборка коробка", "📱": "телефон", "🖥️": "компьютер", "📈": "рост", "📉": "падение",
};
export const QUICK_SIGNS = ["👍", "❤️", "🔥", "🎉", "👀"];
const MARKS = [["bold", "Ж", "Жирно, Ctrl+B"], ["slant", "К", "Наклонно, Ctrl+I"], ["cross", "З", "Зачеркнуть, Ctrl+Shift+X"], ["list", "•", "Список, Ctrl+Shift+8"], ["number", "1.", "Список с номерами, Ctrl+Shift+7"],
  ["tick", "☑", "Пункты с галочкой"], ["code", "<>", "Код, Ctrl+E"], ["quote", "❝", "Цитата"], ["link", "🔗", "Ссылка, Ctrl+K"], ["name", "@", "Позвать человека, назвать запись"], ["sign", "☺", "Значок"], ["insert", "＋", "Вставить: /"]];
const AROUND = { bold: "**", slant: "_", cross: "~~", code: "`" };
const LINE = { list: "- ", number: "1. ", tick: "- [ ] ", quote: "> ", heading: "## " };
const KEYS = { KeyB: "bold", KeyI: "slant", KeyE: "code", KeyK: "link" };
const SHIFTED = { KeyX: "cross", Digit8: "list", Digit7: "number" };
const MOST_OFFERED = 8;

export const insideNames = () => state.start.people.filter(person => person.active);

// ---------------------------------------------------------------- the field

export function wordBox({ name = "text", value = "", placeholder = "", rows = 3, id = "", label = "Текст", isRequired = false, more = "" }) {
  return html`<div class="wk-words"><div class="wk-tools" role="toolbar" aria-label="Оформление">${MARKS.map(([mark, title, hint]) => html`<button type="button" class="ghost small wk-m-${mark}" data-mark="${mark}"
    title="${hint}" aria-label="${hint}">${title}</button>`)}${partsOf("wordTools").map(part => part.view())}</div><textarea ${id ? raw(`id="${id}"`) : ""} name="${name}" rows="${rows}" data-words placeholder="${placeholder}" aria-label="${label}" ${isRequired
    ? raw("required") : ""} ${more}>${value}</textarea></div>`;
}

const tell = box => box.dispatchEvent(new Event("input", { bubbles: true }));

// Written through the browser's own way of typing when it can: then Ctrl+Z takes it back.
export function putWords(box, text, from = box.selectionStart, to = box.selectionEnd) {
  box.focus();
  box.setSelectionRange(from, to);
  if (!document.execCommand("insertText", false, text)) {
    box.setRangeText(text, from, to, "end");
    tell(box);
  }
}

function markWords(box, mark) {
  const { selectionStart: from, selectionEnd: to, value } = box;
  const chosen = value.slice(from, to);
  if (AROUND[mark]) {
    const sign = AROUND[mark];
    const isMarked = value.slice(from - sign.length, from) === sign && value.slice(to, to + sign.length) === sign;
    putWords(box, isMarked ? chosen : `${sign}${chosen}${sign}`, isMarked ? from - sign.length : from, isMarked ? to + sign.length : to);
    const start = isMarked ? from - sign.length : from + sign.length;
    box.setSelectionRange(start, start + chosen.length);
  } else if (LINE[mark]) {
    const start = value.lastIndexOf("\n", from - 1) + 1;
    const lines = value.slice(start, to).split("\n");
    const isMarked = lines.every(line => line.startsWith(LINE[mark]));
    putWords(box, lines.map(line => (isMarked ? line.slice(LINE[mark].length) : LINE[mark] + line)).join("\n"), start, to);
  }
}

async function addLink(box) {
  const { selectionStart: from, selectionEnd: to, value } = box;
  const values = await ask({ title: "Ссылка", button: "Вставить", fields: [{ name: "url", title: "Адрес", value: "https://", required: true }, { name: "words", title: "Слова", value: value.slice(from, to) }] });
  if (values) {
    putWords(box, values.words ? `[${values.words.replace(/[[\]]/g, "")}](${values.url.replace(/\s/g, "")})` : values.url, from, to);
  }
}

// ---------------------------------------------------------------- what is offered while typing

let offered = null;

export const isOffering = () => !!offered;

function closeOffer() {
  offered?.place.remove();
  offered = null;
}

function drawOffer() {
  const { place, entries, chosen, box } = offered;
  place.innerHTML = entries.length ? entries.map((entry, index) => html`<button type="button" role="option" id="wk-offer-${index}" aria-selected="${index === chosen}" class="${index === chosen ? "on" : ""}" data-offer="${index}">
    ${entry.sign ? html`<b>${entry.sign}</b>` : ""}<span>${entry.title}</span>${entry.hint ? html`<small>${entry.hint}</small>` : ""}</button>`.text).join("") : html`<p class="muted">Ничего не нашлось</p>`.text;
  box.setAttribute("aria-activedescendant", entries.length ? `wk-offer-${chosen}` : "");
  place.querySelector(".on")?.scrollIntoView({ block: "nearest" });
}

function openOffer(box, kind, from, entries) {
  if (offered?.box !== box) {
    closeOffer();
    const place = Object.assign(document.createElement("div"), { className: "wk-offer" });
    place.setAttribute("role", "listbox");
    box.closest(".wk-words, dialog, form").append(place);
    offered = { box, place };
  }
  Object.assign(offered, { kind, from, entries, chosen: 0 });
  drawOffer();
}

function takeOffer(index) {
  const { box, from, entries } = offered;
  const entry = entries[index];
  closeOffer();
  if (!entry) {
    return;
  }
  if (entry.run) {
    putWords(box, "", from, box.selectionStart);
    entry.run(box);
  } else {
    putWords(box, `${entry.text} `, from, box.selectionStart);
  }
}

const signsLike = words => Object.entries(SIGNS).filter(([, names]) => names.includes(words)).map(([sign, names]) => ({ sign, title: names.split(" ")[0], text: sign }));
export const INSERTS = [
  { sign: "H", title: "Заголовок", run: box => markWords(box, "heading") }, { sign: "•", title: "Список", run: box => markWords(box, "list") },
  { sign: "☑", title: "Пункты с галочкой", run: box => markWords(box, "tick") }, { sign: "❝", title: "Цитата", run: box => markWords(box, "quote") },
  { sign: "<>", title: "Код в несколько строк", run: box => putWords(box, "```\n\n```\n") }, { sign: "▦", title: "Таблица", run: box => putWords(box, "| Что | Кто |\n| --- | --- |\n|  |  |\n") },
  { sign: "—", title: "Черта", run: box => putWords(box, "\n---\n") }, { sign: "🖼", title: "Картинка или видео", run: box => pickInside(box) },
  { sign: "⏺", title: "Записать видео", run: box => recordInside(box) }, { sign: "★", title: "Наклейка", run: box => pickSticker(box) }, { sign: "🔗", title: "Ссылка", run: addLink },
];

// Groups are asked when somebody writes «@», and again after a while: a new group must be there without a reload.
const GROUPS_MS = 5000;
let groupsAsked = 0;
async function loadGroups() {
  if (!isGuest() && Date.now() - groupsAsked > GROUPS_MS) {
    groupsAsked = Date.now();
    state.groups = (await api("groups").catch(() => ({ groups: [] }))).groups;
  }
}

const askNames = debounce(async (box, from, words) => {
  const found = words.length > 1 && !isGuest() ? await api("find", { text: words, kinds: ["items", "projects", "letters"] }).catch(() => ({})) : {};
  if (offered?.box === box && offered.kind === "@" && offered.from === from && box.value.slice(from + 1, box.selectionStart) === words) {
    offered.entries = [...namesLike(words), ...(found.items || []).slice(0, 5).map(item => ({ sign: "▫", title: `${item.code} ${item.title}`, text: item.code })),
      ...(found.projects || []).slice(0, 3).map(project => ({ sign: "◆", title: project.title, hint: "проект", text: `[${project.title}](#/project/${encodeURIComponent(project.key)}/overview)` })),
      ...(found.letters || []).slice(0, 3).map(letter => ({ sign: "✉", title: letter.title, hint: "письмо", text: `[${letter.title.replace(/[[\]]/g, "")}](#/message?id=${letter.id})` }))];
    drawOffer();
  }
}, 250);

function namesLike(words) {
  const wanted = words.toLowerCase();
  const people = insideNames().filter(person => person.id.toLowerCase().includes(wanted) || person.name.toLowerCase().includes(wanted)).slice(0, MOST_OFFERED)
    .map(person => ({ sign: "@", title: person.name, hint: `@${person.id}${person.away ? ", нет на месте" : ""}`, text: `@${person.id}` }));
  const groups = (state.groups || []).filter(group => group.name.toLowerCase().includes(wanted)).slice(0, 4)
    .map(group => ({ sign: "👥", title: group.name, hint: "все из группы", text: `[@${group.name.replace(/[[\]]/g, "")}](#/team/${group.id})` }));
  return [...people, ...partsOf("names").flatMap(part => part.view(wanted)), ...groups];
}

function look(box) {
  const before = box.value.slice(0, box.selectionStart);
  const [, called] = before.match(/(?:^|[\s(])@([\wа-яё-]{0,30})$/i) || [];
  const [, sign] = before.match(/(?:^|\s):([а-яёa-z]{2,20})$/i) || [];
  const [, insert] = before.match(/(?:^|\n)\/([а-яё]{0,20})$/i) || [];
  if (called !== undefined) {
    const from = before.length - called.length - 1;
    openOffer(box, "@", from, namesLike(called));
    loadGroups();
    askNames(box, from, called);
  } else if (sign !== undefined && signsLike(sign.toLowerCase()).length) {
    openOffer(box, ":", before.length - sign.length - 1, signsLike(sign.toLowerCase()).slice(0, MOST_OFFERED));
  } else if (insert !== undefined) {
    openOffer(box, "/", before.length - insert.length - 1, INSERTS.filter(entry => entry.title.toLowerCase().includes(insert.toLowerCase())));
  } else {
    closeOffer();
  }
}

// ---------------------------------------------------------------- signs, stickers

export function pickSign() {
  return new Promise(resolve => {
    const window_ = Object.assign(document.createElement("dialog"), { className: "dialog wk-signs" });
    const list = words => Object.entries(SIGNS).filter(([, names]) => names.includes(words)).map(([sign, names]) => html`<button type="button" class="ghost" data-sign="${sign}" title="${names}" aria-label="${names}">${sign}</button>`.text).join("");
    window_.innerHTML = html`<form method="dialog"><header><h2>Значок</h2><button class="icon ghost" value="" aria-label="Закрыть">${icon("close")}</button></header>
      <input type="search" placeholder="Найти: огонь, спасибо…" aria-label="Найти значок"><div class="wk-signgrid">${raw(list(""))}</div></form>`.text;
    let chosen = "";
    window_.querySelector("input").addEventListener("input", event => {
      window_.querySelector(".wk-signgrid").innerHTML = list(event.target.value.trim().toLowerCase());
    });
    window_.addEventListener("click", event => {
      const button = event.target.closest("[data-sign]");
      if (button) {
        chosen = button.dataset.sign;
        window_.close();
      }
    });
    window_.addEventListener("close", () => {
      window_.remove();
      resolve(chosen);
    });
    document.body.append(window_);
    window_.showModal();
  });
}

export const stickerOf = name => (STICKERS[name] ? html`<span class="wk-sticker wk-s-${name}" role="img" aria-label="Наклейка: ${STICKERS[name]}"><b>${STICKERS[name]}</b></span>` : "");

function pickSticker(box) {
  const window_ = Object.assign(document.createElement("dialog"), { className: "dialog wide" });
  window_.innerHTML = html`<form method="dialog"><header><h2>Наклейка</h2><button class="icon ghost" aria-label="Закрыть">${icon("close")}</button></header>
    <div class="wk-stickergrid">${Object.keys(STICKERS).map(name => html`<button type="button" class="ghost" data-sticker="${name}">${stickerOf(name)}</button>`)}</div></form>`.text;
  window_.addEventListener("click", event => {
    const button = event.target.closest("[data-sticker]");
    if (button) {
      window_.close();
      putWords(box, `:sticker-${button.dataset.sticker}: `);
    }
  });
  window_.addEventListener("close", () => window_.remove());
  document.body.append(window_);
  window_.showModal();
}

// ---------------------------------------------------------------- pictures and video inside the text

// News may draw the page anew while a file is on its way: the same field then is another element, and the words go there.
const aliveBox = box => box.isConnected ? box : [...document.querySelectorAll("textarea[data-words]")].find(other => other.name === box.name && other.id === box.id
  && ["letter", "page", "news"].every(place => other.dataset[place] === box.dataset[place])) || box;

// The place that keeps files says how: a record, a letter, a page. Without such a place there is nothing to put in.
async function putFiles(box, files) {
  const keep = firstOf("keepFile", box);
  if (!keep) {
    toast("Сюда файл не вставить: сначала сохрани текст", { bad: true });
    return;
  }
  for (const file of files) {
    toast(`Загружаю ${file.name || "снимок"}…`);
    const id = await attempt(() => keep(file));
    if (id) {
      putWords(aliveBox(box), `![${(file.name || "снимок").replace(/[[\]()]/g, "")}](file:${id})\n`);
    }
  }
}

function pickInside(box) {
  const picker = Object.assign(document.createElement("input"), { type: "file", accept: "image/*,video/*", multiple: true, className: "picktable" });
  picker.addEventListener("change", () => {
    picker.remove();
    putFiles(box, [...picker.files]);
  });
  document.body.append(picker);
  picker.click();
}

const LONGEST_VIDEO_MS = 5 * 60000;

export async function recordInside(box) {
  const values = await ask({ title: "Записать видео", text: "Запись идёт только у тебя, пока не нажмёшь «Готово». До 5 минут.", button: "Начать", fields: [
    { name: "from", title: "Что снимать", options: [["screen", "экран"], ["camera", "камеру"]] }, { name: "sound", title: "С моим голосом", type: "flag", value: true }] });
  if (!values) {
    return;
  }
  const streams = [];
  try {
    const { mediaDevices } = navigator;
    streams.push(values.from === "screen" ? await mediaDevices.getDisplayMedia({ video: true, audio: true }) : await mediaDevices.getUserMedia({ video: true }));
    if (values.sound) {
      streams.push(await mediaDevices.getUserMedia({ audio: true }).catch(() => new MediaStream()));
    }
  } catch {
    streams.forEach(stream => stream.getTracks().forEach(track => track.stop()));
    toast("Браузер не дал снимать. Разреши экран или камеру и попробуй ещё раз", { bad: true });
    return;
  }
  const recorder = new MediaRecorder(new MediaStream(streams.flatMap(stream => stream.getTracks())), { videoBitsPerSecond: 1500000 });
  const parts = [];
  const line = Object.assign(document.createElement("div"), { className: "wk-record" });
  line.innerHTML = html`<i></i><span>Идёт запись</span><button type="button" class="primary" data-keep>Готово</button><button type="button" class="ghost" data-drop>Не нужно</button>`.text;
  document.body.append(line);
  let isKept = true;
  const stop = () => recorder.state !== "inactive" && recorder.stop();
  line.querySelector("[data-keep]").addEventListener("click", stop);
  line.querySelector("[data-drop]").addEventListener("click", () => {
    isKept = false;
    stop();
  });
  streams[0].getVideoTracks()[0]?.addEventListener("ended", stop);
  const timer = setTimeout(stop, LONGEST_VIDEO_MS);
  recorder.addEventListener("dataavailable", event => parts.push(event.data));
  recorder.addEventListener("stop", () => {
    clearTimeout(timer);
    line.remove();
    streams.forEach(stream => stream.getTracks().forEach(track => track.stop()));
    if (isKept && parts.length) {
      const type = recorder.mimeType.split(";")[0] || "video/webm";
      putFiles(box, [new File(parts, `видео-${new Date().toISOString().slice(0, 16).replace(":", "-")}.${type.includes("mp4") ? "mp4" : "webm"}`, { type })]);
    }
  });
  recorder.start(1000);
}

// ---------------------------------------------------------------- listeners: one set for every such field, now and later

document.addEventListener("click", event => {
  const mark = event.target.closest("[data-mark]");
  const offer = event.target.closest("[data-offer]");
  if (offer && offered) {
    takeOffer(Number(offer.dataset.offer));
  } else if (mark) {
    const box = mark.closest(".wk-words").querySelector("textarea");
    const name = mark.dataset.mark;
    if (name === "link") {
      addLink(box);
    } else if (name === "sign") {
      pickSign().then(sign => sign && putWords(box, sign));
    } else if (name === "name") {
      putWords(box, /(^|\s)$/.test(box.value.slice(0, box.selectionStart)) ? "@" : " @");
      look(box);
    } else if (name === "insert") {
      box.focus();
      openOffer(box, "/", box.selectionStart, INSERTS);
    } else {
      markWords(box, name);
    }
  } else if (offered && event.target !== offered.box) {
    closeOffer();
  }
});

document.addEventListener("input", event => event.target.matches?.("textarea[data-words]") && look(event.target));

document.addEventListener("keydown", event => {
  if (offered && event.target === offered.box) {
    const step = { ArrowDown: 1, ArrowUp: -1 }[event.key];
    if (step || ["Enter", "Tab"].includes(event.key) && offered.entries.length || event.key === "Escape") {
      event.preventDefault();
      event.stopPropagation();
      if (step) {
        offered.chosen = (offered.chosen + step + offered.entries.length) % Math.max(1, offered.entries.length);
        drawOffer();
      } else if (event.key === "Escape") {
        closeOffer();
      } else {
        takeOffer(offered.chosen);
      }
      return;
    }
  }
  const name = (event.ctrlKey || event.metaKey) && event.target.matches?.("textarea[data-words]") && (event.shiftKey ? SHIFTED : KEYS)[event.code];
  if (name) {
    event.preventDefault();
    if (name === "link") {
      addLink(event.target);
    } else {
      markWords(event.target, name);
    }
  }
}, true);

// A picture from the clipboard goes into the text where the cursor stands, not among the other files.
document.addEventListener("paste", event => {
  if (event.target.matches?.("textarea[data-words][data-inside]") && event.clipboardData.files.length) {
    event.preventDefault();
    event.stopPropagation();
    putFiles(event.target, [...event.clipboardData.files]);
  }
}, true);

// ---------------------------------------------------------------- links that say what they lead to

const STATE_WORDS = { good: "всё по плану", risk: "есть риск", bad: "плохо", paused: "на паузе", finished: "закончен" };

export async function nameLinks(root) {
  const links = [...root.querySelectorAll(".text a[href*='#/']:not([data-named])")].filter(link => /#\/(item|project|page)\//.test(link.getAttribute("href"))
    && link.origin === location.origin && link.pathname === location.pathname);
  links.forEach(link => { link.dataset.named = ""; });
  if (!links.length || !state.start.has_work || isGuest()) {
    return;
  }
  const { links: known } = await api("link_titles", { links: [...new Set(links.map(link => link.getAttribute("href")))] }).catch(() => ({ links: [] }));
  for (const link of links) {
    const found = known.find(entry => entry.link === link.getAttribute("href"));
    const words = link.textContent.trim();
    if (found) {
      const isBare = words === link.getAttribute("href") || /^https?:/.test(words) || words === String(found.id);
      const status = found.kind === "item" ? state.start.vocabulary.labels[found.state] || "" : STATE_WORDS[found.state] || "";
      link.classList.add("wk-link");
      link.innerHTML = html`${isBare ? `${found.kind === "item" ? `${found.id} ` : ""}${found.title}` : words}${status ? html` <small>${status}</small>` : ""}`.text;
    }
  }
}

// A foreign address says nothing of itself. The service asks it only when a person presses: nobody learns of the record by itself.
export function offerPreviews(root) {
  if (!canEdit() || !state.start.has_work) {
    return;
  }
  for (const link of root.querySelectorAll(".text a[href^='https:']:not([data-look])")) {
    link.dataset.look = "";
    if (link.textContent.trim() === link.href.replace(/\/$/, "") || link.textContent.trim() === link.getAttribute("href")) {
      link.insertAdjacentHTML("afterend", html` <button type="button" class="ghost small" data-preview="${link.getAttribute("href")}">Что там</button>`.text);
    }
  }
}

document.addEventListener("click", event => {
  const button = event.target.closest("[data-preview]");
  if (button) {
    button.disabled = true;
    attempt(() => api("link_preview", { url: button.dataset.preview })).then(found => {
      button.disabled = false;
      if (found) {
        button.outerHTML = found.title ? html`<a class="wk-preview" href="${found.url}" target="_blank" rel="noopener noreferrer">${found.picture ? html`<img src="${found.picture}" alt="">` : ""}<span><b>${found.title}</b>${
          found.about ? html`<small>${found.about}</small>` : ""}<small>${new URL(found.url).hostname}</small></span></a>`.text : html`<small class="muted">страница о себе ничего не говорит</small>`.text;
      }
    });
  }
});
