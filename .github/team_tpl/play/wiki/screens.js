// The other screens: home, a folder, inbox, templates, trash, pages that went apart from their files.
import { call } from "./api.js";
import { openConflict } from "./dialogs.js";
import { button, icon, make, timeText, toast } from "./dom.js";
import { pageAddress } from "./render.js";
import { myItems, statusWords } from "./services.js";
import { drawCrumbs, drawSide, fetchFolder, loadSide, loadUnread, startSearch } from "./side.js";
import { actions, copyText, folderOf, folderTitle, go, load, nestOf, parts, problemText, readList, state } from "./state.js";
import { importDialog } from "./transfer.js";

const put = (...children) => parts.view.replaceChildren(make("div", { class: "home" }, ...children));
const soft = text => make("p", { class: "soft", text });
const nameOf = page => (page.icon ? `${page.icon} ${page.title}` : page.title);
const pageCard = page => make("a", { class: "page-card", href: pageAddress(page.path) }, make("b", { text: nameOf(page) }),
  make("small", { text: [folderOf(page.path).split("/").filter(Boolean).slice(-2).map(part => part.replace(/_/g, " ")).join(" / "),
    page.author, timeText(page.updated || page.opened)].filter(Boolean).join(" · ") }));
const section = (title, content) => (content ? make("section", {}, make("h2", { text: title }), content) : null);
const cards = pages => (pages.length ? make("div", { class: "cards" }, pages.map(pageCard)) : null);

export function reminderRow(reminder, onDone) {
  return make("div", { class: "list-row", data: { reminder: reminder.key } },
    make("a", { href: pageAddress(reminder.path) }, make("b", { text: reminder.text || reminder.title }),
    make("small", { text: `${reminder.moment || timeText(reminder.due)} · ${reminder.title}` })), button("Готово", async () => {
    try {
      await call("reminder_done", { path: reminder.path, key: reminder.key });
      loadUnread();
      onDone();
    } catch (error) {
      toast(problemText(error));
    }
  }, { class: "quiet", icon: "check" }));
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
  const visited = answer.visited.length ? answer.visited : readList("wiki_visited");
  const tasks = make("div");
  put(make("h1", { text: "Документы студии" }), button("Найти в документах", () => startSearch(), { class: "home-search", icon: "search" }),
    make("div", { class: "home-actions" }, button("Новая страница", () => actions.newPage("StudioDocs"), { class: "quiet", icon: "plus" }),
      button("Загрузить файлы", () => importDialog("StudioDocs"), { class: "quiet", icon: "file" })),
    ...[section("Скоро напомню", answer.reminders.length ? make("div", { class: "rows" },
      answer.reminders.map(entry => reminderRow(entry, () => actions.openRoute()))) : null),
      section("Вы открывали", cards(visited.slice(0, 6))), section("Избранное", cards(answer.favourites))].filter(Boolean),
    tasks, section("Последние изменения", cards(answer.changed)) || soft("Изменений пока нет."));
  const items = await myItems().catch(() => []);
  if (items.length && isCurrent()) {
    tasks.append(section("Мои задачи в трекере", make("div", { class: "rows" }, items.slice(0, 6).map(item =>
      make("a", { class: "list-row", href: `${state.config.tracker || "../tracker/"}#/item/${item.code}` },
        make("b", { text: item.title }),
        make("small", { text: `${item.code} · ${statusWords(item.status)}` }))))));
  }
}

export async function openFolder(path, isCurrent) {
  const pages = await fetchFolder(path);
  if (!isCurrent()) {
    return;
  }
  document.title = folderTitle(path);
  drawCrumbs(folderOf(path), folderTitle(path));
  parts.actions.replaceChildren(button("Новая страница", () => actions.newPage(path),
    { class: "quiet", icon: "plus", data: { role: "folder-new" } }));
  const own = pages.map(page => nestOf(page.path).toLowerCase());
  const folders = state.folders.filter(folder => folderOf(folder.path) === path && !own.includes(folder.path.toLowerCase()));
  put(make("h1", { text: folderTitle(path) }), button(path, () => copyText(path, "Путь папки скопирован"),
    { class: "path-copy", icon: "copy" }),
    folders.length ? make("div", { class: "cards" }, folders.map(folder =>
      make("a", { class: "page-card is-folder", href: `#/folder/${encodeURIComponent(folder.path)}` },
      icon("folder"), make("b", { text: folder.name }), make("small", { text: `страниц: ${folder.total}` })))) : null,
    cards(pages) || (folders.length ? null : soft("В этой папке пока нет страниц.")));
}

// ---------------- inbox ----------------
export async function openInbox(isCurrent) {
  const answer = await call("inbox", {});
  if (!isCurrent()) {
    return;
  }
  document.title = "Входящие";
  drawCrumbs("", "Входящие");
  const fresh = answer.news.filter(entry => !entry.seen);
  const row = entry => make("a", { class: `list-row news ${entry.seen ? "" : "is-new"}`, href: pageAddress(entry.path),
    data: { news: entry.id }, onclick: () => {
    if (!entry.seen) {
      call("inbox_seen", { ids: [entry.id] }).then(loadUnread).catch(() => {});
    }
  } }, make("div", {}, make("b", { text: `${entry.what[0].toUpperCase()}${entry.what.slice(1)}` }), make("span", { text: entry.text }),
    make("small", { text: `${entry.author} · ${entry.title} · ${timeText(entry.created)}` })));
  put(make("div", { class: "home-title" }, make("h1", { text: "Входящие" }), fresh.length ? button("Всё прочитано", async () => {
    await call("inbox_seen", {}).catch(error => toast(problemText(error)));
    loadUnread();
    actions.openRoute();
  }, { class: "quiet", icon: "check", data: { role: "all-seen" } }) : null),
  answer.reminders.length ? section("Напоминания", make("div", { class: "rows" },
    answer.reminders.map(entry => reminderRow(entry, () => actions.openRoute())))) : null,
  answer.news.length ? make("div", { class: "rows" }, answer.news.map(row))
    : soft("Здесь появится, когда вас позовут через @, ответят вам или изменят страницу, за которой вы следите."));
  loadUnread();
}

// ---------------- templates ----------------
export async function openTemplates(isCurrent) {
  const answer = await call("templates", {});
  if (!isCurrent()) {
    return;
  }
  document.title = "Шаблоны";
  drawCrumbs("", "Шаблоны");
  put(make("h1", { text: "Шаблоны" }), soft(
    "Свой шаблон: откройте любую страницу, «Ещё», «Сохранить как шаблон». В тексте шаблона {title} станет названием, {date} датой."),
    make("div", { class: "cards" }, answer.templates.map(template =>
      make("div", { class: "page-card is-template" }, make("b", { text: nameOf(template) }),
      make("small", { text: template.folder ? `для «${folderTitle(template.folder)}»` : template.id.includes("/") ? "шаблон студии"
        : "готовый" }),
      make("div", { class: "actions" }, button("Создать страницу", () => actions.newPage(template.folder || "StudioDocs", template.id),
        { class: "quiet small", icon: "plus" }),
        template.id.includes("/") ? button("Изменить", () => go(pageAddress(template.id)), { class: "quiet small", icon: "edit" })
        : null)))));
}

// ---------------- trash ----------------
export async function openTrash(isCurrent) {
  const list = make("div", { class: "rows" });
  const restore = page => async () => {
    try {
      const answer = await call("restore", { path: page.path });
      toast("Страница вернулась", { label: "Открыть", run: () => go(pageAddress(answer.path)) });
      await loadSide();
      actions.openRoute();
    } catch (error) {
      toast(problemText(error));
    }
  };
  let number = 0;
  const show = async query => {
    const mine = ++number;
    const { pages } = await call("trash_list", { limit: 100, ...(query ? { query } : {}) });
    if (mine === number) {
      list.replaceChildren(...(pages.length ? pages.map(page => make("div", { class: "list-row" },
        make("div", {}, make("b", { text: nameOf(page) }),
        make("small", { text: `${page.path} · ${page.by || ""} ${timeText(page.trashed)}` })),
          button("Вернуть", restore(page), { class: "quiet", icon: "undo" })))
        : [soft(query ? "В корзине такого нет." : "Корзина пуста.")]));
    }
  };
  await show("");
  if (!isCurrent()) {
    return;
  }
  document.title = "Корзина";
  drawCrumbs("", "Корзина");
  const field = make("input", { type: "search", "aria-label": "Найти в корзине", placeholder: "Найти в корзине", oninput: () =>
    show(field.value.trim()).catch(error => toast(problemText(error))) });
  put(make("h1", { text: "Корзина" }), soft("Файлы не стираются: на ПК они лежат в папке корзины, отсюда их можно вернуть."), field, list);
}

// ---------------- both texts are kept ----------------
export async function openConflicts(isCurrent) {
  const { conflicts } = await call("conflicts");
  if (!isCurrent()) {
    return;
  }
  document.title = "Разошлись с файлом";
  drawCrumbs("", "Разошлись с файлом");
  const done = () => {
    loadSide().catch(() => {});
    actions.openRoute();
  };
  put(make("h1", { text: "Разошлись с файлом" }), soft("Страницу правили и на сайте, и на ПК. Оба текста целы, нужно выбрать верный."),
    conflicts.length ? make("div", { class: "rows" }, conflicts.map(entry =>
      make("div", { class: "list-row" }, make("div", {}, make("b", { text: entry.title }),
      make("small", { text: `${entry.path} · ${timeText(entry.updated)}` })),
        button("Сравнить", () => openConflict(entry.id, done), { class: "primary" }))))
      : soft("Всё совпадает."));
}
