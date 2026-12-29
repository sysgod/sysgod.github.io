// The search window (spec WK-06): pages with filters and an order, rows of tables, comments, files, people, actions and settings by their
// names.
import { openAssistant } from "./ai_wiki.js";
import { call, fileLink, recall } from "./api.js";
import { marked, problemText } from "./dialogs.js";
import { button, icon, iconButton, make, openDialog, timeText, toast } from "./dom.js";
import { choice, pageMarks, peopleList } from "./pagelist.js";
import { pageAddress } from "./render.js";
import { drawSign } from "./signview.js";
import { actions, copyText, fileOf, state } from "./state.js";
import { writerWords } from "./murka.mjs";

const DELAY_MS = 180;
const DAY_MS = 86400000;
const PAGES = 20;
const FEW = 5;
const OWN_DAYS = "own";
const PERIODS = { "": "За всё время", [DAY_MS]: "За день", [7 * DAY_MS]: "За неделю", [30 * DAY_MS]: "За месяц", [365 * DAY_MS]: "За год",
  [OWN_DAYS]: "Свои дни…" };
const ORDERS = { best: "Лучшее сверху", updated: "Сначала изменённые", created: "Сначала новые" };
const KINDS = { pages: "Страницы", rows: "Строки таблиц", comments: "Комментарии", files: "Файлы", people: "Люди" };
const HOW_FAR = 40;
const placeOf = path => path.split("/").slice(0, -1).join(" / ");
const simple = text => String(text).toLowerCase().replace(/ё/g, "е");
const dayBefore = milliseconds => new Date(Date.now() - milliseconds).toISOString().slice(0, 10);

// Everything that can be done without a page, by its name and the words people call it. The page adds its own (actions.pageCommands).
const goTo = address => () => {
  location.hash = address;
};
const COMMANDS = [["Новая страница", "создать документ", "plus", () => actions.newPage()],
  ["Новая таблица", "база создать", "table", () => actions.newBase()],
  ["Новая встреча", "событие календарь создать", "video", () => actions.newMeeting()],
  ["Мои задачи", "дела", "check", () => actions.showTasks()],
  ["Библиотека", "все страницы список", "bookmark", goTo("#/library")], ["Архив", "убранные", "archive", goTo("#/library/archive")],
  ["Корзина", "удалённые", "trash", goTo("#/trash")], ["Файлы", "картинки вложения", "file", goTo("#/files")],
  ["Шаблоны", "галерея", "star", goTo("#/templates")],
  ["Календарь", "встречи", "calendar", goTo("#/calendar")], ["Входящие", "новости уведомления", "bell", goTo("#/inbox")],
  ["Люди и группы", "участники команда", "people", goTo("#/people")],
  ["Пространства", "отделы", "board", goTo("#/spaces")],
  ["Настроить боковую панель", "вкладки разделы", "sidebar", () => actions.panelDialog()],
  ["Настройки", "параметры", "settings", () => actions.openSettings()],
  ["Тема: светлая или тёмная", "цвета оформление контраст настройка", "eye", () => actions.openSettings("look")],
  ["Уведомления", "настройка новости тихие часы сводка", "bell", () => actions.openSettings("news")],
  ["Время", "настройка пояс неделя", "clock", () => actions.openSettings("place")],
  ["Что открывать при входе", "настройка начальный экран", "home", () => actions.openSettings("start")],
  ["Клавиши", "сочетания горячие", "keyboard", async () => (await import("./shortcuts.js")).openShortcuts()]];
function findCommands(query) {
  const words = simple(query).split(/\s+/).filter(Boolean);
  const list = [...COMMANDS, ...(actions.pageCommands?.() || [])];
  return words.length
    ? list.filter(([name, more]) => words.every(word => simple(`${name} ${more}`).split(/[\s:]+/).some(own => own.startsWith(word)))) : [];
}
const findPeople = query =>
  state.people.filter(person => simple(query).split(/\s+/)
    .every(word => simple(`${person.name} ${person.username || ""} ${person.title || ""}`).includes(word)));

const highlight = found => (found.snippet ? make("span", { class: "snippet" }, marked(found.snippet, found.marks)) : null);

// One found thing: { address, sign, title, more, small, body, marks, run }.
function drawFound(found, onPick) {
  const title = make("span", { class: "result-title" }, found.sign, make("b", { text: found.title }),
    found.more ? make("span", { text: found.more }) : null, found.marks || []);
  const content = [title, found.body || null, found.small ? make("small", { text: found.small }) : null];
  const main = found.address
    ? make("a", { class: "result", href: found.address, onclick: onPick }, content) : make("button",
      { type: "button", class: "result", onclick: onPick }, content);
  return make("div", { class: "result-row", role: "listitem" }, main, found.address ? make("span", { class: "result-tools" },
    iconButton("link", `Скопировать ссылку: ${found.title}`,
      () => copyText(new URL(found.address, location.href).href, "Ссылка скопирована"), { data: { role: "copy-link" } }),
    make("a", { class: "icon-button", href: found.address, target: "_blank", rel: "noopener", title: "Открыть в новой вкладке",
      "aria-label": `Открыть в новой вкладке: ${found.title}`,
      data: { role: "new-tab" } }, icon("outside"))) : null);
}

const pageFound = result =>
  ({ result, address: pageAddress(result.path, result.anchor), sign: result.icon ? drawSign(result.icon, result.path) : icon("page"),
    title: result.title,
  more: result.heading && result.heading !== result.title ? result.heading : "", marks: pageMarks(result), body: highlight(result),
  small: `${placeOf(result.path)}${result.copies?.length ? ` · такие же копии: ${result.copies.length}` : ""}` });
const rowFound = entry =>
  ({ address: pageAddress(entry.path, `row:${entry.table}/${entry.title}`), sign: icon("table"), title: entry.title || "Без имени",
    more: entry.table,
  body: entry.values.length
  ? make("span", { class: "snippet", text: entry.values.map(({ column, value }) => `${column}: ${value}`).join(" · ") }) : null,
    small: entry.page });
const commentFound = entry =>
  ({ address: pageAddress(entry.path, `comment:${entry.thread}`), sign: icon("comment"), title: writerWords(entry.author), more: entry.title,
    body: highlight(entry),
  small: `${timeText(entry.created)}${entry.resolved ? " · решено" : ""}` });
const fileFound = entry =>
  ({ ...(entry.page ? { address: pageAddress(entry.page.path) } : {}), sign: icon("file"), title: fileOf(entry.path),
    more: entry.page?.title || "", body: highlight(entry),
  small: placeOf(entry.path), run: async () => {
    const { address } = await fileLink(entry.id);
    open(address, "_blank", "noopener");
  } });
const personFound = person =>
  ({ address: `#/person/${encodeURIComponent(person.id)}`, sign: icon("person"), title: person.name, small: person.title || "" });
const commandFound = ([name, , sign, run]) => ({ sign: icon(sign), title: name, small: "действие", run });

export function openSearch({ folder = "", folderTitle: folderName = "", recent = [], words = "", onPick } = {}) {
  const input = make("input",
    { type: "search", placeholder: "Искать во всех документах", "aria-label": "Поиск", autocomplete: "off", enterkeyhint: "search",
      value: words });
  const list = make("div", { class: "results", role: "list" });
  const asked = { kind: "pages", place: "", space: "", author: "", creator: "", sort: "best", titles: false, archive: false, exact: false,
    changed: { period: "", from: "", to: "" }, made: { period: "", from: "", to: "" } };
  let number = 0;
  let timer = 0;
  let chosen = 0;
  let shown = [];

  const pick = found => async event => {
    if (event && (event.ctrlKey || event.metaKey)) {
      return;
    }
    event?.preventDefault();
    opened.close();
    if (found.result && onPick) {
      onPick(found.result);
    } else if (found.run) {
      try {
        await found.run();
      } catch (error) {
        toast(problemText(error));
      }
    } else {
      location.hash = found.address;
    }
  };
  const mark = () => [...list.querySelectorAll(".result")].forEach((row, index) => row.classList.toggle("is-chosen", index === chosen));
  // parts: [[heading, [found]]]
  const show = (parts, note = "") => {
    shown = parts.flatMap(([, rows]) => rows);
    chosen = 0;
    list.replaceChildren(
      ...parts.flatMap(([title, rows]) => [make("h3", { text: title }), ...rows.map(found => drawFound(found, pick(found)))]),
      note ? make("p", { class: "soft", role: "status", text: note }) : "");
    mark();
  };

  const daysOf = ({ period, from, to }, names) =>
    (period === OWN_DAYS ? { ...(from ? { [names[0]]: from } : {}), ...(to ? { [names[1]]: to } : {}) }
    : period ? { [names[0]]: dayBefore(Number(period)) } : {});
  const wantedPages = query =>
    ({ query: asked.exact ? `"${query.replace(/"/g, "")}"` : query, limit: PAGES, prefix: !asked.exact, sort: asked.sort,
    ...(asked.space || asked.place ? { folder: asked.space || asked.place } : {}), ...(asked.titles ? { titles: true } : {}),
    ...(asked.author ? { author: asked.author } : {}),
    ...(asked.creator ? { creator: asked.creator } : {}), ...(asked.archive ? { archive: true } : {}),
    ...daysOf(asked.changed, ["after", "before"]),
    ...daysOf(asked.made, ["created_after", "created_before"]) });
  const READERS = {
    async pages(query) {
      const { results } = await call("search", wantedPages(query));
      const [commands, people] = onPick ? [[], []] : [findCommands(query).slice(0, FEW), findPeople(query).slice(0, 3)];
      const found = [`Нашлось страниц: ${results.length}`, results.map(pageFound)];
      // A question is answered from the documents, with links to the places. A search by a word stays a search: the assistant is offered
      // there only when nothing was found.
      const isQuestion = /\?\s*$/.test(query) || query.split(/\s+/).length > 3;
      const helper = onPick || query.length < 3 || (!isQuestion && results.length) ? [] : [["Мурка", [{ sign: icon("murka"), title: `Спросить: ${query}`,
        small: "ответ по документам, со ссылками на места", run: () => openAssistant({ screen: "talk", place: null, question: query, send: true }) }]]];
      const small = [commands.length ? ["Действия и настройки", commands.map(commandFound)] : null, people.length
        ? ["Люди", people.map(personFound)] : null].filter(Boolean);
      return [[...(isQuestion ? helper : []), ...(results.length ? [found] : []), ...small, ...(isQuestion ? [] : helper)], results.length || small.length
        ? "" : "Ничего не нашлось. Попробуйте другое слово."];
    },
    async rows(query) {
      const { rows } = await call("find_rows",
        { query, limit: HOW_FAR, ...(asked.space || asked.place ? { folder: asked.space || asked.place } : {}) });
      return [rows.length ? [[`Нашлось строк: ${rows.length}`, rows.map(rowFound)]] : [], rows.length ? "" : "Таких строк в таблицах нет."];
    },
    async comments(query) {
      const { comments } = await call("find_comments", { query, limit: HOW_FAR });
      return [comments.length ? [[`Нашлось комментариев: ${comments.length}`, comments.map(commentFound)]] : [], comments.length
        ? "" : "Таких комментариев нет."];
    },
    async files(query) {
      const { files } = await call("find_files", { query, limit: HOW_FAR });
      return [files.length ? [[`Нашлось файлов: ${files.length}`, files.map(fileFound)]] : [],
        files.length ? "" : "В файлах такого нет. Читаются PDF, Word, Excel, PowerPoint и текст."];
    },
    async people(query) {
      const people = findPeople(query);
      return [people.length ? [["Люди", people.map(personFound)]] : [], people.length ? "" : "Такого человека нет."];
    },
  };

  const search = async () => {
    const query = input.value.trim();
    const mine = ++number;
    if (!query) {
      show([[recent.length ? "Недавние" : "Начните вводить слова", recent.map(page => pageFound(page))]]);
      return;
    }
    list.classList.add("is-waiting");
    // An answer that came after a newer question is not shown.
    const isFresh = () => mine === number;
    try {
      const [parts, note] = await READERS[asked.kind](query);
      if (isFresh()) {
        show(parts, note);
      }
    } catch (error) {
      if (isFresh()) {
        const known = (recall("titles")?.data || []).filter(page => simple(page.title).includes(simple(query))).slice(0, 12);
        show([[error.isOffline ? "Нет связи: ищу только по названиям открытых папок" : problemText(error), known.map(pageFound)]]);
      }
    }
    if (isFresh()) {
      list.classList.remove("is-waiting");
    }
  };

  input.addEventListener("input", () => {
    clearTimeout(timer);
    timer = setTimeout(search, DELAY_MS);
  });
  input.addEventListener("keydown", event => {
    const step = { ArrowDown: 1, ArrowUp: -1 }[event.key];
    if (step && shown.length) {
      event.preventDefault();
      chosen = (chosen + step + shown.length) % shown.length;
      mark();
      list.querySelectorAll(".result")[chosen].scrollIntoView({ block: "nearest" });
    } else if (event.key === "Enter" && shown[chosen]) {
      event.preventDefault();
      if ((event.ctrlKey || event.metaKey) && shown[chosen].address) {
        open(shown[chosen].address, "_blank", "noopener");
        return;
      }
      pick(shown[chosen])();
    } else if (event.key.toLowerCase() === "c" && event.ctrlKey && event.shiftKey && shown[chosen]?.address) {
      event.preventDefault();
      copyText(new URL(shown[chosen].address, location.href).href, "Ссылка скопирована");
    }
  });

  const set = (name, value) => {
    asked[name] = value;
    search();
  };
  const tick = (name, label) => {
    const box = make("input", { type: "checkbox", data: { find: name }, onchange: () => set(name, box.checked) });
    return make("label", { class: "scope" }, box, make("span", { text: label }));
  };
  // A ready period or days of one's own: two fields appear.
  const period = (name, label) => {
    const days = make("span", { class: "own-days", hidden: true }, ["from", "to"].map(edge => {
      const field = make("input", { type: "date", "aria-label": `${label}: ${edge === "from" ? "с" : "по"}`, onchange: () => {
        asked[name][edge] = field.value;
        search();
      } });
      return field;
    }));
    return [choice(label, "", PERIODS, value => {
      asked[name].period = value;
      days.hidden = value !== OWN_DAYS;
      search();
    }), days];
  };
  const spaceSlot = make("span", { class: "filter-slot" });
  const named = (words, ...fields) => make("div", { class: "named-field" }, make("span", { text: words }), ...fields);
  const more = make("details",
    { class: "more-filters", ontoggle: () => more.open && !spaceSlot.childElementCount
      && call("spaces", {}).then(answer => answer.spaces.length
    && spaceSlot.replaceChildren(choice("Пространство", "",
      { "": "Любое пространство", ...Object.fromEntries(answer.spaces.map(space => [space.folder.replace(/\.md$/i, ""), space.name])) },
      value => set("space", value)))).catch(() => {}) }, make("summary", { text: "Ещё фильтры и порядок" }),
  make("div", { class: "search-filters" }, choice("Порядок", "best", ORDERS, value => set("sort", value)),
    peopleList("Кто создал", "", value => set("creator", value), { any: "Создал кто угодно" }),
    named("Создана", ...period("made", "Когда создали")), spaceSlot, tick("exact", "точная фраза"), tick("archive", "и архив")));
  const filters = make("div", { class: "search-filters" },
    folder ? make("label", { class: "scope" },
      make("input", { type: "checkbox", onchange: event => set("place", event.target.checked ? folder : "") }),
    make("span", { text: `только в «${folderName}»` })) : null, tick("titles", "только названия"),
    peopleList("Кто менял", "", value => set("author", value)), ...period("changed", "Когда меняли"));
  const kinds = make("div", { class: "screen-tabs", role: "toolbar", "aria-label": "Что искать" },
    Object.entries(KINDS).map(([kind, label]) => button(label, () => {
    asked.kind = kind;
    kinds.querySelectorAll("button").forEach(entry => entry.setAttribute("aria-pressed", String(entry.dataset.kind === kind)));
    [filters, more].forEach(box => {
      box.hidden = kind !== "pages";
    });
    input.focus();
    search();
  }, { "aria-pressed": String(kind === "pages"), data: { kind } })));
  const opened = openDialog(onPick ? "Выберите страницу" : "Поиск",
    make("div", { class: "dialog-body search-body" }, input, onPick ? null : kinds, filters, more, list), { wide: true });
  input.focus();
  search();
}
