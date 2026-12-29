// The first screen (spec WK-06): sections that a person chooses and puts in order, a view of a table among them, and which screen opens
// first.
import { call } from "./api.js";
import { formDialog, line } from "./asks.js";
import { homeMeetings } from "./calendar_remind.js";
import { openPagePick } from "./dialogs.js";
import { button, icon, iconButton, make, openDialog, toast } from "./dom.js";
import { choice } from "./pagelist.js";
import { pageAddress } from "./render.js";
import { cards, put, reminderRow, section, soft } from "./screens.js";
import { myItems, statusWords } from "./services.js";
import { setOwn, settings } from "./settings.js";
import { drawCrumbs, drawSide, startSearch } from "./side.js";
import { readTables } from "./sources.js";
import { actions, load, problemText, readList, state } from "./state.js";
import { createTable } from "./tableview.js";
import { writeView } from "./table.js";
import { importDialog } from "./transfer.js";

const SHOWN = 6;
export const HOME_PARTS = { reminders: "Скоро напомню", visited: "Вы открывали", favourites: "Избранное", meetings: "Ближайшие встречи",
  tasks: "Мои задачи",
  tracker: "Мои задачи в трекере", view: "Вид таблицы", changed: "Последние изменения" };
const FIRST = ["reminders", "visited", "favourites", "meetings", "tasks", "tracker", "changed"];
export const STARTS = { "": "Начальный экран", last: "Последняя открытая страница", first: "Первая страница в избранном", inbox: "Входящие",
  calendar: "Календарь", page: "Одна страница…" };
const say = error => toast(problemText(error));
export const homeParts = () => settings.own.home?.parts || FIRST.map(kind => ({ kind }));
const saveHome = change => setOwn({ home: { ...settings.own.home, ...change } });

// Where the wiki opens when the address names no page.
export function startAddress() {
  const { start = "", page = "" } = settings.own.home || {};
  const last = readList("wiki_visited")[0]?.path;
  const [first] = state.favourites;
  return { last: last && pageAddress(last), first: first && pageAddress(first.path), inbox: "#/inbox", calendar: "#/calendar",
    page: page && pageAddress(page) }[start] || "";
}

const taskRows = tasks =>
  make("div", { class: "rows" },
    tasks.map(entry => make("a", { class: `list-row ${entry.isLate ? "is-late" : ""}`, data: { task: entry.title },
  href: pageAddress(entry.path, `row:${entry.table}/${entry.title}`) }, make("b", { text: entry.title }), make("small", { text: [entry.due
  ? `${entry.isLate ? "просрочено, " : ""}${entry.due.slice(0, 10).split("-").reverse().slice(0, 2).join(".")}` : "", entry.status,
    entry.page].filter(Boolean).join(" · ") }))));

const itemRows = items =>
  make("div", { class: "rows" },
    items.slice(0, SHOWN).map(item => make("a", { class: "list-row", href: `${state.config.tracker || "../tracker/"}#/item/${item.code}` },
  make("b", { text: item.title }), make("small", { text: `${item.code} · ${statusWords(item.status)}` }))));

// One view of a table, only to look at; its rows open where they live.
async function drawView({ path, table: tableName, view: viewName }) {
  const table = (await readTables(path)).find(entry => entry.name === tableName);
  const view = table?.views.find(entry => entry.name === viewName);
  if (!table) {
    return soft("Таблицы, которая здесь стояла, больше нет.");
  }
  const raw = `\`\`\`linked [[${path}#${tableName}]]\n${view ? writeView(view) : "view Таблица: table"}\n\`\`\`\n`;
  const context = { path, links: {}, images: {}, people: new Set(state.people.map(person => person.name.toLowerCase())), me: state.me.name,
    canEdit: false };
  return make("div", { class: "home-view", data: { homeView: `${tableName}/${viewName}` } },
    make("a", { class: "soft", href: pageAddress(path, `view:${tableName}/${viewName}`), text: "Открыть таблицу" }),
    createTable({ kind: "linked", raw },
      { path, key: `home ${path} ${tableName} ${viewName}`, context, canEdit: false, isLinked: true, onChange: () => {}, call,
      openPage: target => {
        location.hash = pageAddress(target);
      }, readPage: async target => call("open", { path: target }), tablesOf: readTables, ownTables: () => null }));
}

const DRAWN = {
  reminders: ({ reminders }) =>
  (reminders.length ? make("div", { class: "rows" }, reminders.map(entry => reminderRow(entry, () => actions.openRoute()))) : null),
  visited: ({ visited }) => cards((visited.length ? visited : readList("wiki_visited")).slice(0, SHOWN)),
  favourites: ({ favourites }) => cards(favourites),
  changed: ({ changed }) => cards(changed) || soft("Изменений пока нет."),
  tasks: async () => {
    const { tasks } = await call("my_tasks", { limit: 12 });
    return tasks.length ? taskRows(tasks) : null;
  },
  tracker: async () => {
    const items = await myItems();
    return items.length ? itemRows(items) : null;
  },
  view: (_, part) => drawView(part),
};

function drawPart(part, answer) {
  if (part.hidden) {
    return null;
  }
  const holder = make("div", { data: { home: part.kind } });
  if (part.kind === "meetings") {
    homeMeetings().then(block => block && holder.append(block)).catch(() => {});
    return holder;
  }
  const title = part.kind === "view" ? `${part.table}: ${part.view}` : HOME_PARTS[part.kind];
  Promise.resolve(DRAWN[part.kind]?.(answer, part)).then(content => content && holder.append(section(title, content)), () => {});
  return holder;
}

export async function openHome(isCurrent) {
  const answer = await load("home", {}, "home").catch(async error => {
    // A service without this screen still has its list of changes.
    if (error.status !== 404) {
      throw error;
    }
    const recent = await load("recent", { limit: 20 }, "recent");
    return { visited: [], favourites: state.favourites, changed: recent.pages, reminders: [] };
  });
  if (!isCurrent()) {
    return;
  }
  document.title = "Вики студии";
  drawCrumbs("", "Начало");
  drawSide();
  put(make("div", { class: "home-title" }, make("h1", { text: "Документы студии" }),
    button("Настроить", homeDialog, { class: "quiet small", icon: "settings", data: { role: "home-setup" } })),
    button("Найти в документах", () => startSearch(), { class: "home-search", icon: "search" }),
    make("div", { class: "home-actions" }, button("Новая страница", () => actions.newPage("StudioDocs"), { class: "quiet", icon: "plus" }),
      button("Загрузить файлы", () => importDialog("StudioDocs"), { class: "quiet", icon: "file" })),
    answer.visited.length < 2 && !settings.own.home ? starterCard() : null,
    ...homeParts().map(part => drawPart(part, answer)).filter(Boolean));
}

// A new person has nothing here yet: three pages of their own to begin with.
function starterCard() {
  return make("div", { class: "banner starter", data: { role: "starter" } },
    make("span",
      { text: "Впервые в вики? Возьмите стартовый набор: страница «С чего начать», заметки и список дел. Видите их вы и владелец студии." }),
    button("Взять набор", async () => {
      try {
        const { made, folder } = await call("starter_take", {});
        await actions.loadSide();
        toast(made.length ? `Готово, страниц: ${made.length}. Они в разделе «Личное»` : "Набор у вас уже есть");
        location.hash = made.length ? pageAddress(made[0]) : `#/folder/${encodeURIComponent(folder)}`;
      } catch (error) {
        say(error);
      }
    }, { class: "primary small", icon: "star", data: { role: "starter-take" } }));
}

// ---------------- the window of settings ----------------
async function pickView(onDone) {
  const page = await openPagePick("Страница с таблицей");
  if (!page) {
    return;
  }
  try {
    const views = (await readTables(page.path))
    .flatMap(table => table.views.map(view => ({ path: page.path, table: table.name, view: view.name })));
    if (!views.length) {
      throw Object.assign(new Error("На этой странице нет таблиц с видами"), { isOwn: true });
    }
    const field = make("select", { "aria-label": "Какой вид" },
      views.map((entry, index) => make("option", { value: index, text: `${entry.table}: ${entry.view}` })));
    formDialog("Вид на начальном экране", [line("Какой вид", field)], "Поставить",
      () => onDone({ kind: "view", ...views[Number(field.value)] }));
  } catch (error) {
    toast(error.isOwn ? error.message : problemText(error));
  }
}

function homeDialog() {
  let list = homeParts().map(part => ({ ...part }));
  const body = make("div", { class: "dialog-body" });
  const save = async () => {
    await saveHome({ parts: list }).catch(say);
    draw();
    actions.openRoute();
  };
  const row = (part, index) => {
    const name = part.kind === "view" ? `${part.table}: ${part.view}` : HOME_PARTS[part.kind];
    const box = make("input", { type: "checkbox", checked: !part.hidden, data: { homePart: part.kind }, onchange: () => {
      part.hidden = !box.checked;
      save();
    } });
    const step = by => () => {
      list.splice(index + by, 0, list.splice(index, 1)[0]);
      save();
    };
    return make("div", { class: "share-row" }, make("label", { class: "scope" }, box, make("span", { text: name })),
      iconButton("up", `Выше: ${name}`, step(-1), { disabled: !index }),
      iconButton("down", `Ниже: ${name}`, step(1), { disabled: index === list.length - 1 }), part.kind === "view"
      ? iconButton("trash", `Убрать: ${name}`, () => {
        list.splice(index, 1);
        save();
      }) : null);
  };
  function draw() {
    const missing = Object.keys(HOME_PARTS).filter(kind => kind !== "view" && !list.some(part => part.kind === kind));
    list = [...list, ...missing.map(kind => ({ kind, hidden: true }))];
    body.replaceChildren(...list.map(row), make("div", { class: "actions chips" }, button("Вид таблицы", () => pickView(part => {
      list.unshift(part);
      save();
    }), { class: "quiet", icon: "plus", data: { role: "home-view" } }), button("Как было сначала", () => {
      list = FIRST.map(kind => ({ kind }));
      save();
    }, { class: "quiet", icon: "undo" })), startField());
  }
  draw();
  openDialog("Начальный экран", body);
}

// Also stands in the window of settings (settingswindow.js).
export function startField() {
  const words = make("small", { class: "soft", text: settings.own.home?.page || "" });
  return make("label", { class: "form-line" }, make("span", { text: "Что открывать при входе" }),
    choice("Что открывать при входе", settings.own.home?.start || "", STARTS, async value => {
    try {
      const page = value === "page" ? await openPagePick("Какую страницу открывать") : null;
      await saveHome({ start: value === "page" && !page ? "" : value, page: page?.path || "" });
      words.textContent = page?.path || "";
      toast("Сохранено");
    } catch (error) {
      say(error);
    }
  }), words);
}
