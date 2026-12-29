// «Знания» (block W): pages that live beside the work. A page is written by several people at once, remarks stand on its words, every version comes
// back, chosen lines become records. The same page is the description of a project and its tab «Заметки».
import { changed, redraw } from "tracker/hooks";
import { ago, fullTime, html, icon, markdown, raw, saveFile, toast } from "tracker/base";
import { api, attempt, authorWords, canEdit, personName, projectTitle, state, toBase64 } from "tracker/api";
import { ask, askSure, projectOptions } from "tracker/dialogs";
import { askLevels, showActions } from "tracker/access_kit";
import { avatar, empty } from "tracker/views";
import { wordBox } from "tracker/word_box";
import { splitLines } from "tracker/lines";
import { tellPlace, watchPlaces } from "tracker/room";

const SCOPES = [["", "Все"], ["mine", "Мои"], ["recent", "Недавние"], ["shared", "Со мной поделились"], ["trash", "Корзина"]];
const KIND_WORDS = { page: "страница", brief: "описание проекта", note: "заметка", own: "личная" };
const mayWrite = page => ["edit", "manage"].includes(page.level) && !page.trashed;

// ---------------------------------------------------------------- the list

export const loadPages = ({ filter }) => api("pages", { ...(filter.scope ? { scope: filter.scope } : {}), ...(filter.project ? { project: filter.project } : {}), ...(filter.text ? { text: filter.text } : {}) });

export function pagesView({ pages }, filter) {
  const hashOf = changes => `#/pages?${new URLSearchParams(Object.entries({ ...filter, ...changes }).filter(([, value]) => value))}`;
  return html`<div class="overview wk-pages"><div class="filters flat">${SCOPES.map(([scope, title]) => html`<a class="chipbutton ${scope === (filter.scope || "") ? "on" : ""}" href="${hashOf({ scope })}">${title}</a>`)}
      <select data-goto="${hashOf({ project: "" })}${Object.values({ ...filter, project: "" }).some(Boolean) ? "&" : ""}project=" aria-label="Проект">${projectOptions(filter.project, "Все проекты")}</select>
      <button type="button" class="primary" data-act="page-new" data-project="${filter.project || ""}">${icon("plus", 16)} Страница</button>
      ${state.config.wiki ? html`<a class="ghost" href="${state.config.wiki}">Большие документы студии</a>` : ""}</div>
    ${pages.length ? html`<div class="wk-pagelist">${pages.map(page => html`<a class="panelbox" href="#/page/${page.id}"><h3>${page.icon ? html`<span aria-hidden="true">${page.icon}</span> ` : ""}${page.title || "Без названия"}${page.access === "closed" || page.kind === "own"
      ? icon("lock", 14) : ""}</h3><p class="muted">${page.body.replace(/[#*>`|_-]/g, " ").slice(0, 140)}</p><p class="muted">${page.kind === "page" ? "" : `${KIND_WORDS[page.kind]} · `}${page.project ? `${projectTitle(page.project)} · ` : ""}${personName(page.updated_by.split("@")[0])}, ${ago(page.updated)}</p></a>`)}</div>`
    : empty("Страниц нет", "Страница это правила, план, разбор: то, что длиннее записи. Её пишут вместе.")}</div>`;
}

// ---------------------------------------------------------------- one page

const writing = { id: 0, base: "", text: "", title: "" };
export const isPageOpen = () => !!writing.id;

export const loadPage = async ({ id }) => api("page", { id: Number(id) });

// A remark stands on its words: the first place with the same words gets a mark with its number.
function withNotes(body, notes) {
  let text = markdown(body).text;
  notes.filter(note => note.quote && !note.solved && !note.parent).forEach(note => {
    const quote = note.quote.replace(/[&<>"']/g, sign => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", "\"": "&quot;", "'": "&#39;" })[sign]);
    const place = text.indexOf(quote);
    if (place >= 0) {
      text = `${text.slice(0, place)}<mark class="wk-quote" data-note="${note.id}">${quote}</mark>${text.slice(place + quote.length)}`;
    }
  });
  return raw(text);
}

const noteOf = (note, all, page) => html`<article class="comment ${note.solved ? "wk-solved" : ""}" data-note-box="${note.id}">${avatar(note.author.split("@")[0])}<div><b>${personName(note.author.split("@")[0])}</b> <span class="muted">${ago(note.created)}${note.solved
  ? `, решено: ${personName(note.solved_by.split("@")[0])}` : ""}</span>${note.quote ? html`<p class="wk-quoted">${note.quote}</p>` : ""}<div class="text">${markdown(note.text)}</div>
    ${all.filter(answer => answer.parent === note.id && !answer.deleted).map(answer => html`<p><b>${personName(answer.author.split("@")[0])}:</b> ${answer.text}</p>`)}
    <div class="actions"><button type="button" class="ghost small" data-act="note-answer" data-id="${note.id}">Ответить</button><button type="button" class="ghost small" data-act="note-solve" data-id="${note.id}" data-on="${note.solved ? "" : "1"}">${note.solved
    ? "Вернуть" : "Решено"}</button>${note.author.split("@")[0] === state.start.me.person || page.level === "manage" ? html`<button type="button" class="ghost small" data-act="note-remove" data-id="${note.id}">Убрать</button>` : ""}</div></div></article>`;

let showsSolved = false;

export function pageBody({ page, notes }) {
  if (writing.id === page.id) {
    return html`<form data-form="page-save" data-id="${page.id}" class="stack"><input name="title" class="wk-pagetitle" value="${writing.title}" aria-label="Название" maxlength="200">
      ${wordBox({ name: "body", value: writing.text, rows: 22, label: "Текст страницы", placeholder: "Пиши. / вставит таблицу, картинку, список", more: raw(`data-inside data-page="${page.id}"`) })}
      <p class="muted" id="wk-writers" aria-live="polite"></p><div class="actions"><button class="primary">Сохранить</button><button type="button" class="ghost" data-act="page-stop">Не сохранять</button></div></form>`;
  }
  return html`<div class="text wk-pagetext" data-page-text="${page.id}">${page.body.trim() ? withNotes(page.body, notes) : html`<p class="muted">Здесь пока пусто.</p>`}</div>`;
}

export function pageView(extra) {
  const { page, notes, people, versions } = extra;
  const open = notes.filter(note => !note.parent && !note.deleted && (showsSolved || !note.solved));
  const solved = notes.filter(note => !note.parent && !note.deleted && note.solved).length;
  const isWriting = writing.id === page.id;
  return html`<div class="wk-page"><article class="panelbox"><p class="muted notpaper"><a href="#/pages">Знания</a>${page.project ? html` › <a href="#/pages?project=${encodeURIComponent(page.project)}">${projectTitle(page.project)}</a>` : ""}${page.item
    ? html` › <a href="#/item/${page.item}">${page.item}</a>` : ""}</p>${page.trashed ? html`<p class="warning">В корзине. <button type="button" class="ghost small" data-act="page-back" data-id="${page.id}">Вернуть</button></p>` : ""}
      ${isWriting ? "" : html`<h2 class="wk-pagetitle">${page.icon ? html`<span aria-hidden="true">${page.icon}</span> ` : ""}${page.title || "Без названия"}</h2><p class="muted">${personName(page.updated_by.split("@")[0])}, ${fullTime(page.updated)}${page.kind === "own"
    ? " · видишь только ты" : page.access === "closed" ? ` · закрытая: ${people.map(entry => personName(entry.person)).join(", ") || "только автор"}` : ""}</p>
      <div class="actions notpaper">${mayWrite(page) ? html`<button type="button" class="primary" data-act="page-write" data-id="${page.id}">Писать</button>` : ""}<button type="button" class="ghost" data-act="page-more" data-versions="${versions}">Ещё действия</button></div>`}
      ${pageBody(extra)}</article>
    <aside class="panelbox notpaper"><h3>Замечания ${open.length || ""}</h3>${open.map(note => noteOf(note, notes, page))}${solved ? html`<button type="button" class="ghost small" data-act="notes-solved">${showsSolved ? "Скрыть решённые" : `Решённые: ${solved}`}</button>` : ""}
      ${page.trashed ? "" : html`<form data-form="page-note" data-id="${page.id}" class="stack"><p class="wk-quoted" id="wk-quote" hidden></p><textarea name="text" data-words rows="2" required aria-label="Замечание" placeholder="Замечание. Выдели слова страницы, и оно встанет на них"></textarea>
      <button class="ghost">Добавить</button></form>`}</aside></div>`;
}

// ---------------------------------------------------------------- chosen words

let chosen = "";
document.addEventListener("selectionchange", () => {
  const selection = document.getSelection();
  const place = selection.anchorNode?.parentElement?.closest?.("[data-page-text]");
  const text = place && !selection.isCollapsed ? selection.toString().trim() : "";
  const box = document.getElementById("wk-quote");
  if (text && box) {
    chosen = text.slice(0, 300);
    box.hidden = false;
    box.textContent = chosen.split("\n")[0];
  }
});

async function linesToItems(page) {
  const values = await ask({ title: "Строки станут записями", button: "Создать", fields: [{ name: "lines", title: "По записи на строке", type: "area", rows: 6, required: true, value: chosen || splitLines(page.body).slice(0, 20).join("\n") },
    { name: "type", title: "Тип", value: "task", options: Object.entries(state.start.vocabulary.types) }, ...(page.project ? [] : [{ name: "project", title: "Проект", options: state.start.projects.filter(project => project.status === "active").map(project => [project.key, project.title]) }])] });
  if (values) {
    const { items } = await api("page_to_items", { id: page.id, lines: splitLines(values.lines), type: values.type, ...(values.project ? { project: values.project } : {}) });
    toast(`Создано записей: ${items.length}, в каждой ссылка на эту страницу`);
    chosen = "";
    changed();
  }
}

// ---------------------------------------------------------------- versions side by side

const linesDiffer = (before, after) => {
  const known = new Set(before.split("\n"));
  const now = new Set(after.split("\n"));
  return html`<div class="wk-compare"><div><h3>Было</h3>${before.split("\n").map(line => html`<p class="${now.has(line) ? "" : "wk-gone"}">${line || raw("&nbsp;")}</p>`)}</div>
    <div><h3>Сейчас</h3>${after.split("\n").map(line => html`<p class="${known.has(line) ? "" : "wk-come"}">${line || raw("&nbsp;")}</p>`)}</div></div>`;
};

async function showVersion(page, rev) {
  const { versions: [version] } = await api("page_versions", { id: page.id, rev });
  const window_ = Object.assign(document.createElement("dialog"), { className: "dialog wide" });
  window_.innerHTML = html`<form method="dialog"><header><h2>${fullTime(version.created)}, ${authorWords(version.author)}</h2><button type="button" class="icon ghost" data-close aria-label="Закрыть">${icon("close")}</button></header>${linesDiffer(version.body, page.body)}
    <footer><button type="button" class="ghost" data-close>Закрыть</button>${mayWrite(page) ? html`<button class="primary">Вернуть эту версию</button>` : ""}</footer></form>`.text;
  window_.querySelectorAll("[data-close]").forEach(button => button.addEventListener("click", () => window_.close()));
  window_.addEventListener("submit", () => attempt(async () => {
    await api("page_return", { id: page.id, rev });
    toast("Версия возвращена, нынешняя осталась среди прежних");
    changed();
  }));
  window_.addEventListener("close", () => window_.remove());
  document.body.append(window_);
  window_.showModal();
}

// ---------------------------------------------------------------- presses

export async function newPage({ project = "", item = "", kind = "page", title = "" }) {
  const values = await ask({ title: "Новая страница", button: "Создать", fields: [{ name: "title", title: "Название", value: title, required: true }, { name: "icon", title: "Значок" },
    ...(item || kind !== "page" ? [] : [{ name: "project", title: "Проект", value: project, options: [["", "без проекта: видит вся студия"], ...state.start.projects.map(entry => [entry.key, entry.title])] }]),
    { name: "access", title: "Кому открыта", options: [["open", "всем, кому открыт проект"], ["closed", "только тем, кого назову"]] }] });
  if (values) {
    const { id } = await api("page_add", { kind, title: values.title, icon: values.icon, access: values.access, ...(values.project || project ? { project: values.project || project } : {}), ...(item ? { item } : {}) });
    Object.assign(writing, { id, base: "", text: "", title: values.title });
    location.hash = `#/page/${id}`;
  }
}

export function startPage(page) {
  Object.assign(writing, { id: page.id, base: page.body, text: page.body, title: page.title });
  redraw();
}

export const PAGE_ACTIONS = {
  "page-new": dataset => newPage(dataset),
  "page-write": (_, { extra }) => startPage(extra.page || extra),
  "page-stop"() {
    writing.id = 0;
    tellPlace("");
    changed();
  },
  async "page-back"({ id }) {
    await api("page_trash", { id: Number(id), back: true });
    changed();
  },
  "notes-solved"() {
    showsSolved = !showsSolved;
    redraw();
  },
  async "note-answer"({ id }, { extra }) {
    const values = await ask({ title: "Ответ", button: "Ответить", fields: [{ name: "text", title: "Слова", type: "area", required: true }] });
    if (values) {
      await api("page_note", { id: extra.page.id, parent: Number(id), text: values.text });
      changed();
    }
  },
  async "note-solve"({ id, on }) {
    await api("page_note_solve", { id: Number(id), on: !!on });
    changed();
  },
  async "note-remove"({ id }) {
    if (await askSure("Убрать замечание?", "Оно исчезнет у всех.", "Убрать")) {
      await api("page_note_solve", { id: Number(id), remove: true });
      changed();
    }
  },
  "page-more"({ versions }, { extra }) {
    const { page, people } = extra;
    showActions(page.title, "", [
      canEdit() && !page.trashed && ["Строки или выделенные слова сделать записями", () => linesToItems(page).then(() => false)],
      ["Прежние версии", async () => {
        const { versions: list } = await api("page_versions", { id: page.id });
        if (!list.length) {
          toast("Прежних версий нет");
          return false;
        }
        showActions("Прежние версии", "Нажми, чтобы сравнить и вернуть.", list.map(version => [`${fullTime(version.created)}, ${authorWords(version.author)}`, () => showVersion(page, version.rev).then(() => false)]));
        return false;
      }],
      page.level === "manage" && page.kind !== "own" && ["Кому открыта", async () => {
        const values = await ask({ title: "Кому открыта страница", fields: [{ name: "access", title: "Доступ", value: page.access, options: [["open", page.project ? "всем, кому открыт проект" : "всей студии"], ["closed", "только названным людям"]] }] });
        if (!values) {
          return false;
        }
        const levels = values.access === "closed" ? await askLevels({ title: "Люди", rows: state.start.people.filter(person => person.active && person.id !== state.start.me.person).map(person => [person.id, person.name, people.find(entry => entry.person === person.id)?.level || ""]),
          levels: [["", "не видит"], ["view", "смотрит"], ["comment", "пишет замечания"], ["edit", "правит"]] }) : {};
        return levels ? api("page_share", { id: page.id, access: values.access, people: Object.entries(levels).map(([person, level]) => ({ person, level })) }) : false;
      }],
      ["Скопировать ссылку", async () => {
        await navigator.clipboard.writeText(`${location.origin}${location.pathname}#/page/${page.id}`);
        toast("Ссылка скопирована. Откроется у тех, кому открыта страница");
        return false;
      }],
      ["Скачать в Markdown", () => {
        saveFile(`${page.title || "страница"}.md`, `# ${page.title}\n\n${page.body}`, "text/markdown");
        return false;
      }],
      ["Печать", () => {
        window.print();
        return false;
      }],
      mayWrite(page) && ["Удалить в корзину", async () => {
        await api("page_trash", { id: page.id });
        toast("Страница в корзине", { action: "Вернуть", onAction: () => attempt(() => api("page_trash", { id: page.id, back: true })).then(changed) });
        location.hash = "#/pages";
      }, true],
    ].filter(Boolean));
    return versions;
  },
};

export const PAGE_FORMS = {
  async "page-save"(form) {
    const id = Number(form.dataset.id);
    const answer = await api("page_save", { id, base: writing.base, body: form.elements.body.value, title: form.elements.title.value });
    if (answer.body !== undefined && answer.body !== form.elements.body.value) {
      toast("Пока ты писал(а), страницу поправили. Обе правки на месте: проверь");
    }
    writing.id = 0;
    tellPlace("");
    document.activeElement?.blur();
    changed();
  },
  async "page-note"(form) {
    await api("page_note", { id: Number(form.dataset.id), text: form.elements.text.value, ...(chosen ? { quote: chosen.split("\n")[0] } : {}) });
    chosen = "";
    form.elements.text.value = "";
    document.activeElement?.blur();
    changed();
  },
};

document.addEventListener("input", event => {
  if (event.target.matches?.("[data-page]")) {
    writing.text = event.target.value;
  } else if (event.target.matches?.("form[data-form='page-save'] [name=title]")) {
    writing.title = event.target.value;
  }
});
document.addEventListener("selectionchange", () => {
  const box = document.activeElement;
  if (box?.matches?.("[data-page]")) {
    tellPlace(`page:${box.dataset.page}`, box.value.slice(0, box.selectionStart).split("\n").length);
  }
});
watchPlaces(others => {
  const box = document.querySelector("[data-page]");
  const place = document.getElementById("wk-writers");
  if (place) {
    const here = others.filter(other => other.place === `page:${box?.dataset.page}`);
    place.textContent = here.length ? `Сейчас пишет: ${here.map(other => `${other.name}, строка ${other.line}`).join("; ")}` : "";
  }
});

// Files of a page and of a letter lie at them; the number begins with `t-`, so the reader knows where to ask (api.js).
export async function keepThing(kind, thing, file) {
  const bytes = new Uint8Array(await file.arrayBuffer());
  const started = await api("thing_file_start", { kind, thing: String(thing), name: file.name || "снимок.png", type: file.type || "application/octet-stream", size: bytes.length });
  for (let part = 0; part < started.parts; part++) {
    await api("thing_file_part", { id: started.id, part, data: toBase64(bytes.subarray(part * started.part_size, (part + 1) * started.part_size)) });
  }
  return `t-${started.id}`;
}
export const keepInPage = box => box.dataset.page ? file => keepThing("page", box.dataset.page, file) : undefined;

// ---------------------------------------------------------------- «Заметки» of a project

export const NOTES_TAB = { title: "Заметки", isHidden: true, order: 210, onlyProject: true, isWhole: true,
  async load({ project }) {
    const [{ pages }, whole] = await Promise.all([api("pages", { project, kind: "note" }), api("project", { key: project })]);
    return { ...whole, ...(pages.length ? await api("page", { id: pages[0].id }) : { page: null }) };
  },
  view: (_, { project }, extra) => extra.page ? pageView(extra) : html`<div class="empty"><h2>Заметок пока нет</h2><p>Одно место для слов команды: решения, договорённости, черновики.</p>
    ${canEdit() ? html`<button type="button" class="primary" data-act="notes-start" data-project="${project}">Начать заметки</button>` : ""}</div>` };

PAGE_ACTIONS["notes-start"] = async ({ project }) => {
  const { id } = await api("page_add", { kind: "note", title: "Заметки", project });
  Object.assign(writing, { id, base: "", text: "", title: "Заметки" });
  changed();
};
