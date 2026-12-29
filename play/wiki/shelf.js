// The trash, the archive and the files of the wiki (spec WK-06): what lies there, who put it there, till when; back or away for ever.
import { call, fileLink } from "./api.js";
import { button, confirmDialog, make, openDialog, timeText, toast } from "./dom.js";
import { chooseFolder } from "./folderpick.js";
import { sizeText } from "./help.js";
import { drawReader } from "./readonly.js";
import { choice, pageName, peopleList } from "./pagelist.js";
import { pageAddress } from "./render.js";
import { drawCrumbs, loadSide } from "./side.js";
import { setStudio, settings } from "./settings.js";
import { actions, copyText, fileOf, folderOf, go, parts, problemText, state } from "./state.js";

const TYPED_MS = 200;
const DAY_MS = 86400000;
const put = (...children) => parts.view.replaceChildren(make("div", { class: "home" }, ...children));
const soft = text => make("p", { class: "soft", text });
const isOwner = () => state.me?.role === "owner";
const say = error => toast(problemText(error));

export const goneWords = erased => {
  const days = Math.max(0, Math.ceil((erased - Date.now()) / DAY_MS));
  return days ? `Исчезнет через ${days} дн., ${timeText(erased)}` : "Исчезнет сегодня";
};

async function bringBack(path) {
  try {
    const answer = await call("restore", { path });
    toast("Страница вернулась", { label: "Открыть", run: () => go(pageAddress(answer.path)) });
    await loadSide();
    return answer.path;
  } catch (error) {
    say(error);
    return "";
  }
}
async function eraseForever(page) {
  const isSure = await confirmDialog("Удалить навсегда?",
    `«${page.title}» исчезнет из вики вместе с историей и комментариями, вернуть её здесь будет нельзя. `
    + "Файл останется в папке корзины на ПК студии и в истории git.", "Удалить навсегда", { danger: true });
  if (!isSure) {
    return false;
  }
  try {
    await call("trash_delete", { path: page.path });
    toast("Удалено навсегда");
    return true;
  } catch (error) {
    say(error);
    return false;
  }
}

// ---------------- the trash ----------------
function termDialog() {
  const field = make("input",
    { type: "number", min: 0, max: 3650, "aria-label": "Сколько дней хранить", value: String(settings.studio.trash_days || 0) });
  const opened = openDialog("Срок корзины", make("form", { class: "dialog-body", onsubmit: async event => {
    event.preventDefault();
    try {
      await setStudio({ trash_days: Number(field.value) || 0 });
      opened.close();
      actions.openRoute();
    } catch (error) {
      say(error);
    }
  } }, make("label", { class: "form-line" }, make("span", { text: "Дней в корзине, потом страница исчезает сама. 0: не исчезает никогда" }),
    field),
  make("div", { class: "actions" }, make("button", { type: "submit", class: "primary", text: "Сохранить" }))));
}

async function clearAll() {
  if (!await confirmDialog("Очистить корзину?",
    "Все страницы корзины исчезнут из вики навсегда. Файлы останутся в папке корзины на ПК студии.", "Очистить", { danger: true })) {
    return;
  }
  try {
    let answer;
    let erased = 0;
    do {
      answer = await call("trash_clear", {});
      erased += answer.erased;
    } while (answer.left && answer.erased);
    toast(`Удалено страниц: ${erased}${answer.waiting ? `. Ждут сверки с ПК: ${answer.waiting}` : ""}`);
  } catch (error) {
    say(error);
  }
  actions.openRoute();
}

export async function openTrash(isCurrent) {
  const asked = { query: "", by: "", folder: "" };
  const list = make("div", { class: "rows" });
  const people = make("div", { class: "filter-slot" });
  let number = 0;
  let timer = 0;
  const row = page => make("div", { class: "list-row", data: { trashed: page.path } },
    make("a", { href: `#/trash/${encodeURIComponent(page.path)}` }, pageName(page),
      make("small", { text: `${page.path} · ${page.by || ""} ${timeText(page.trashed)}` }),
      page.erased ? make("small", { class: "is-late-word", text: goneWords(page.erased) }) : null),
    make("div", { class: "actions" }, button("Вернуть", async () => await bringBack(page.path) && show(), { class: "quiet", icon: "undo" }),
      button("Навсегда", async () => await eraseForever(page) && show(),
        { class: "quiet is-danger", icon: "trash", data: { role: "erase" } })));
  const show = async () => {
    const mine = ++number;
    const answer = await call("trash_list", { limit: 100, ...Object.fromEntries(Object.entries(asked).filter(([, value]) => value)) });
    if (mine !== number) {
      return;
    }
    people.replaceChildren(peopleList("Кто убрал", asked.by, value => change("by", value),
      { any: "Убрал: любой", list: answer.people.map(name => ({ name })) }));
    list.replaceChildren(...(answer.pages.length ? answer.pages.map(row)
      : [soft(asked.query || asked.by || asked.folder ? "В корзине такого нет." : "Корзина пуста.")]));
  };
  const change = (name, value) => {
    asked[name] = value;
    show().catch(say);
  };
  await show();
  if (!isCurrent()) {
    return;
  }
  document.title = "Корзина";
  drawCrumbs("", "Корзина");
  const field = make("input", { type: "search", "aria-label": "Найти в корзине", placeholder: "Найти в корзине", oninput: () => {
    clearTimeout(timer);
    timer = setTimeout(() => change("query", field.value.trim()), TYPED_MS);
  } });
  const place = button("Откуда: везде", async () => {
    const folder = await chooseFolder("Откуда убрана", { canRoot: true });
    if (folder !== null) {
      place.lastChild.textContent = folder ? `Откуда: ${fileOf(folder)}` : "Откуда: везде";
      change("folder", folder);
    }
  }, { class: "quiet", icon: "folder", data: { role: "trash-place" } });
  const spaces = make("div", { class: "filter-slot" });
  call("spaces", {}).then(answer => answer.spaces.length && spaces.replaceChildren(choice("Пространство", "",
    { "": "Пространство: любое", ...Object.fromEntries(answer.spaces.map(space => [space.folder.replace(/\.md$/i, ""), space.name])) },
    value => change("folder", value)))).catch(() => {});
  const days = settings.studio.trash_days || 0;
  put(make("div", { class: "home-title" }, make("h1", { text: "Корзина" }), isOwner() ? make("div", { class: "actions" },
    button(days ? `Хранить ${days} дн.` : "Хранить всегда", termDialog, { class: "quiet", icon: "clock", data: { role: "trash-term" } }),
    button("Очистить корзину", clearAll, { class: "quiet is-danger", icon: "trash", data: { role: "trash-clear" } })) : null),
  soft(`Файлы не стираются: на ПК они лежат в папке корзины, отсюда их можно вернуть.${days
    ? ` Через ${days} дн. страница исчезает отсюда сама.` : ""}`),
  make("div", { class: "library-tools" }, field, people, spaces, place), list);
}

// One page out of the trash: it is read, not changed.
export async function openTrashed(path, isCurrent) {
  const page = await call("trash_show", { path });
  if (!isCurrent()) {
    return;
  }
  document.title = page.title;
  drawCrumbs(folderOf(page.path), page.title);
  const banner = make("div", { class: "banner is-alert", role: "status", data: { role: "trash-banner" } },
    make("span",
      { text: `Страница в корзине: ${page.by || "кто-то"}, ${timeText(page.trashed)}. ${page.erased
        ? goneWords(page.erased) : "Сама не исчезнет"}. Править её здесь нельзя.` }),
    page.can_restore ? button("Вернуть", async () => {
      const restored = await bringBack(page.path);
      if (restored) {
        go(pageAddress(restored));
      }
    }, { class: "quiet small", icon: "undo", data: { role: "bring-back" } }) : null,
    page.can_delete
    ? button("Удалить навсегда", async () => await eraseForever(page) && go("#/trash"),
      { class: "quiet small is-danger", icon: "trash", data: { role: "erase" } }) : null);
  parts.view.replaceChildren(make("div", { class: "page" },
    make("div", { class: "page-main" }, banner, drawReader(page.text, page.path).root)));
}

// ---------------- the files ----------------
const KINDS = { "": "Все виды", image: "Картинки", video: "Видео", audio: "Звук", document: "Документы", other: "Другое" };

export async function openFiles(isCurrent) {
  const asked = { query: "", kind: "", unused: false };
  const list = make("div", { class: "rows" });
  let next = "";
  let number = 0;
  let timer = 0;
  const openFile = file => async () => {
    try {
      const { address } = await fileLink(file.id);
      open(address, "_blank", "noopener");
    } catch (error) {
      say(error);
    }
  };
  const remove = (file, element) => async () => {
    if (!await confirmDialog("Убрать файл?", `«${fileOf(file.path)}» не стоит ни на одной странице. Копия на ПК и в истории git останется.`,
      "Убрать", { danger: true })) {
      return;
    }
    try {
      await call("file_remove", { id: file.id });
      element.remove();
      toast("Файл убран");
    } catch (error) {
      say(error);
    }
  };
  const row = file => {
    const element = make("div", { class: "list-row", data: { file: file.path } });
    element.append(make("div", {},
      button(fileOf(file.path), openFile(file), { class: "file-name", icon: file.kind === "image" ? "image" : "file" }),
      make("small", { text: [sizeText(file.bytes), file.author, timeText(file.created), folderOf(file.path)].filter(Boolean).join(" · ") }),
      file.pages.length
      ? make("small", {}, "Стоит на: ",
        file.pages.flatMap((page, index) => [index ? ", " : "", make("a", { href: pageAddress(page.path), text: page.title })])) 
        : make("small",
          { class: "is-late-word", text: file.used ? `Стоит на страницах, закрытых для вас: ${file.used}` : "Нигде не стоит" })),
    make("div", { class: "actions" },
      button("Путь", () => copyText(file.path, "Путь файла скопирован"), { class: "quiet small", icon: "copy" }),
      file.used ? null : button("Убрать", remove(file, element),
        { class: "quiet small is-danger", icon: "trash", data: { role: "file-remove" } })));
    return element;
  };
  const more = button("Показать ещё", () => show(true).catch(say), { class: "quiet", hidden: true });
  const show = async (isMore = false) => {
    const mine = ++number;
    const answer = await call("file_list", { ...(asked.query ? { query: asked.query } : {}), ...(asked.kind ? { kind: asked.kind } : {}),
      ...(asked.unused ? { unused: true } : {}), ...(isMore ? { after: next } : {}) });
    if (mine !== number) {
      return;
    }
    next = answer.next || "";
    more.hidden = !next;
    list[isMore ? "append" : "replaceChildren"](...(answer.files.length || isMore ? answer.files.map(row) : [soft("Таких файлов нет.")]));
  };
  await show();
  if (!isCurrent()) {
    return;
  }
  document.title = "Файлы";
  drawCrumbs("", "Файлы");
  const field = make("input", { type: "search", "aria-label": "Найти файл", placeholder: "Имя файла", oninput: () => {
    clearTimeout(timer);
    timer = setTimeout(() => {
      asked.query = field.value.trim();
      show().catch(say);
    }, TYPED_MS);
  } });
  const unused = make("input", { type: "checkbox", data: { role: "files-unused" }, onchange: () => {
    asked.unused = unused.checked;
    show().catch(say);
  } });
  put(make("h1", { text: "Файлы" }), soft("Все картинки и файлы страниц, которые вам открыты."),
    make("div", { class: "library-tools" }, field,
    choice("Вид файла", "", KINDS, value => {
      asked.kind = value;
      show().catch(say);
    }), make("label", { class: "scope" }, unused, make("span", { text: "только те, что нигде не стоят" }))), list, more);
}

// ---------------- the archive ----------------
export async function setArchived(page, on) {
  const answer = await call("archive", { path: page.path, on });
  await loadSide().catch(() => {});
  const inside = answer.pages.length > 1 ? ` Вместе с ней вложенных: ${answer.pages.length - 1}.` : "";
  toast(on ? `Страница в архиве.${inside}` : `Страница снова на месте.${inside}`,
    on ? { label: "Вернуть", run: () => setArchived(page, false).then(actions.openRoute, say) } : undefined);
}
export const archiveBanner = (page, reload) =>
  (page.archived ? make("div", { class: "banner", role: "status", data: { role: "archive-banner" } },
  make("span",
    { text: `В архиве: ${page.archived_by
      || "кто-то"}, ${timeText(page.archived)}. В дереве и поиске страницы нет, по ссылке она открывается.` }),
  page.can_edit && !page.only_rows
  ? button("Вернуть из архива", () => setArchived(page, false).then(reload, say),
    { class: "quiet small", icon: "undo", data: { role: "unarchive" } }) : null) : null);
