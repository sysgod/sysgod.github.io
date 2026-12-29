// The other screens: a folder, the inbox, pages that went apart from their files. The first screen: homepage.js, templates: gallery.js.
import { call } from "./api.js";
import { openConflict } from "./dialogs.js";
import { button, icon, make, timeText, toast } from "./dom.js";
import { pageAddress } from "./render.js";
import { drawSign } from "./signview.js";
import { drawCrumbs, fetchFolder, loadSide, loadUnread } from "./side.js";
import { actions, copyText, folderOf, folderTitle, nestOf, parts, problemText, state } from "./state.js";

export const put = (...children) => parts.view.replaceChildren(make("div", { class: "home" }, ...children));
export const soft = text => make("p", { class: "soft", text });
const nameOf = page => make("b", {}, page.icon ? [drawSign(page.icon, page.path), " "] : null, page.title);
const pageCard = page => make("a", { class: "page-card", href: pageAddress(page.path) }, nameOf(page),
  make("small", { text: [folderOf(page.path).split("/").filter(Boolean).slice(-2).map(part => part.replace(/_/g, " ")).join(" / "),
    page.author, timeText(page.updated || page.opened)].filter(Boolean).join(" · ") }));
export const section = (title, content) => (content ? make("section", {}, make("h2", { text: title }), content) : null);
export const cards = pages => (pages.length ? make("div", { class: "cards" }, pages.map(pageCard)) : null);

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
