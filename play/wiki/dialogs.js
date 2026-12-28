// Windows of the wiki: search, new page, move, history, conflicts, both texts of a refused save.
import { ApiError, call, recall } from "./api.js";
import { findPages, folderTitle, state } from "./state.js";
import { button, confirmDialog, icon, make, openDialog, timeText, toast } from "./dom.js";
import { diffLines, patchText } from "./lines.js";
import { pageAddress } from "./render.js";

const SEARCH_DELAY_MS = 180;
const go = address => {
  location.hash = address;
};
const formLine = (label, input, note) => make("label", { class: "form-line" }, make("span", { text: label }), input, note || null);

export const problemText = error => (error instanceof ApiError ? error.message : "Что-то сломалось на странице. Обновите её.");

export function marked(text, marks) {
  const nodes = [];
  let at = 0;
  for (const [start, end] of marks) {
    nodes.push(document.createTextNode(text.slice(at, start)), make("mark", { text: text.slice(start, end) }));
    at = end;
  }
  return [...nodes, document.createTextNode(text.slice(at))];
}

const DAY_MS = 86400000;
const PERIODS = [["", "За всё время"], [String(DAY_MS), "За день"], [String(7 * DAY_MS), "За неделю"], [String(30 * DAY_MS), "За месяц"],
  [String(365 * DAY_MS), "За год"]];
const placeOf = path => path.split("/").slice(0, -1).join(" / ");

export function resultRow(result, onPick) {
  return make("a", { class: "result", href: pageAddress(result.path, result.anchor), onclick: onPick },
    make("span", { class: "result-title" }, icon("page"), make("b", { text: result.title }),
      result.heading && result.heading !== result.title ? make("span", { text: result.heading }) : null),
    result.snippet ? make("span", { class: "snippet" }, marked(result.snippet, result.marks)) : null,
    make("small", { text: `${placeOf(result.path)}${result.copies?.length ? ` · такие же копии: ${result.copies.length}` : ""}` }));
}

export function openSearch({ folder = "", folderTitle: folderName = "", recent = [], onPick } = {}) {
  const input = make("input", { type: "search", placeholder: "Искать во всех документах", "aria-label": "Поиск", autocomplete: "off",
    enterkeyhint: "search" });
  const list = make("div", { class: "results", role: "list" });
  let place = "";
  let number = 0;
  let timer = 0;
  let chosen = 0;
  const pick = result => event => {
    if (event && (event.ctrlKey || event.metaKey)) {
      return;
    }
    event?.preventDefault();
    opened.close();
    if (onPick) {
      onPick(result);
    } else {
      go(pageAddress(result.path, result.anchor));
    }
  };
  let results = [];
  const mark = () => [...list.querySelectorAll(".result")].forEach((row, index) => row.classList.toggle("is-chosen", index === chosen));
  const show = (rows, title) => {
    results = rows;
    chosen = 0;
    list.replaceChildren(make("h3", { text: title }), ...rows.map(row => resultRow(row, pick(row))));
    mark();
  };
  const search = async () => {
    const query = input.value.trim();
    const mine = ++number;
    if (!query) {
      show(recent, recent.length ? "Недавние" : "Начните вводить слова");
      return;
    }
    list.classList.add("is-waiting");
    try {
      const answer = await call("search", { query, limit: 20, prefix: true, ...(place ? { folder: place } : {}),
        ...(titles.checked ? { titles: true } : {}),
        ...(author.value ? { author: author.value } : {}), ...(period.value
          ? { after: new Date(Date.now() - Number(period.value)).toISOString().slice(0, 10) } : {}) });
      if (mine === number) {
        show(answer.results, answer.results.length ? `Нашлось страниц: ${answer.results.length}`
          : "Ничего не нашлось. Попробуйте другое слово.");
      }
    } catch (error) {
      if (mine === number) {
        const words = query.toLowerCase();
        const known = (recall("titles")?.data || []).filter(page => page.title.toLowerCase().includes(words)).slice(0, 12);
        show(known, error.isOffline ? "Нет связи: ищу только по названиям открытых папок" : problemText(error));
      }
    }
    if (mine === number) {
      list.classList.remove("is-waiting");
    }
  };
  input.addEventListener("input", () => {
    clearTimeout(timer);
    timer = setTimeout(search, SEARCH_DELAY_MS);
  });
  input.addEventListener("keydown", event => {
    const step = { ArrowDown: 1, ArrowUp: -1 }[event.key];
    if (step && results.length) {
      event.preventDefault();
      chosen = (chosen + step + results.length) % results.length;
      mark();
      list.querySelectorAll(".result")[chosen].scrollIntoView({ block: "nearest" });
    } else if (event.key === "Enter" && results[chosen]) {
      event.preventDefault();
      pick(results[chosen])();
    }
  });
  const titles = make("input", { type: "checkbox", onchange: search });
  const author = make("select", { "aria-label": "Кто менял", onchange: search }, make("option", { value: "", text: "Кто угодно" }),
    state.people.map(person => make("option", { value: person.name, text: person.name })));
  const period = make("select", { "aria-label": "Когда меняли", onchange: search },
    PERIODS.map(([value, text]) => make("option", { value, text })));
  const scope = make("div", { class: "search-filters" }, folder
    ? make("label", { class: "scope" }, make("input", { type: "checkbox", onchange: event => {
    place = event.target.checked ? folder : "";
    search();
  } }), make("span", { text: `только в «${folderName}»` })) : null,
    make("label", { class: "scope" }, titles, make("span", { text: "только названия" })), author, period);
  const opened = openDialog(onPick ? "Выберите страницу" : "Поиск", make("div", { class: "dialog-body search-body" }, input, scope, list),
    { wide: true });
  input.focus();
  search();
}

// Chooses one page: resolves with { path, title } or null.
export function openPagePick(title) {
  return new Promise(resolve => {
    let chosen = null;
    const input = make("input", { type: "search", placeholder: "Название страницы", "aria-label": "Название страницы",
      autocomplete: "off" });
    const list = make("div", { class: "results", role: "list" });
    let number = 0;
    const show = async () => {
      const mine = ++number;
      const pages = await findPages(input.value).catch(() => []);
      if (mine !== number) {
        return;
      }
      list.replaceChildren(...pages.slice(0, 12).map(page => make("button", { type: "button", class: "result", onclick: () => {
        chosen = page;
        opened.close();
      } }, make("span", { class: "result-title" }, icon("page"), make("b", { text: page.title })), make("small", { text: page.folder }))));
    };
    input.addEventListener("input", show);
    input.addEventListener("keydown", event => {
      if (event.key === "Enter") {
        event.preventDefault();
        list.querySelector("button")?.click();
      }
    });
    const opened = openDialog(title, make("div", { class: "dialog-body search-body" }, input, list), { onclose: () => resolve(chosen) });
    input.focus();
    show();
  });
}

const fileName = title => title.trim().replace(/[\\/:*?"<>|#%\r\n]+/g, "").replace(/\s+/g, "_").slice(0, 80);

export async function openNewPage({ folder = "StudioDocs", folders = [], template: wanted = "", onDone }) {
  const title = make("input", { "aria-label": "Название", placeholder: "Например: Экономика событий", required: true });
  const place = make("input", { "aria-label": "Папка", value: folder, list: "wiki-folders" });
  const options = make("datalist", { id: "wiki-folders" }, folders.map(entry => make("option", { value: entry.path, label: entry.name })));
  const template = make("select", { "aria-label": "Шаблон" }, make("option", { value: "empty", text: "Пустая страница" }));
  const preview = make("small", { class: "path-preview" });
  const problem = make("p", { class: "problem", role: "alert", hidden: true });
  const pathOf = () => `${place.value.trim().replace(/\\/g, "/").replace(/^\/+|\/+$/g, "")}/${fileName(title.value) || "…"}.md`.replace(
    /^\//, "");
  const refresh = () => {
    preview.textContent = `Файл: ${pathOf()}`;
  };
  title.addEventListener("input", refresh);
  place.addEventListener("input", refresh);
  refresh();
  const save = async event => {
    event.preventDefault();
    if (!fileName(title.value)) {
      title.focus();
      return;
    }
    submit.disabled = true;
    try {
      const page = await call("create", { path: pathOf(), title: title.value.trim(), template: template.value });
      opened.close();
      onDone(page);
    } catch (error) {
      problem.textContent = problemText(error);
      problem.hidden = false;
      submit.disabled = false;
    }
  };
  const submit = make("button", { type: "submit", class: "primary", text: "Создать" });
  const opened = openDialog("Новая страница", make("form", { class: "dialog-body", onsubmit: save }, formLine("Название", title),
    formLine("Шаблон", template),
    formLine("Папка", place, options), preview, problem, make("div", { class: "actions" }, submit)));
  title.focus();
  const known = await call("templates", { folder }).catch(() => null);
  if (known) {
    template.replaceChildren(...known.templates.map(entry => make("option",
      { value: entry.id, text: `${entry.icon ? `${entry.icon} ` : ""}${entry.title}${
      entry.near ? " (для этой папки)" : entry.folder ? ` (${folderTitle(entry.folder)})` : ""}` })));
    template.value = wanted || "empty";
  }
}

export function openMove(page, onDone) {
  const path = make("input", { value: page.path, "aria-label": "Новый путь" });
  const problem = make("p", { class: "problem", role: "alert", hidden: true });
  const submit = make("button", { type: "submit", class: "primary", text: "Перенести" });
  const save = async event => {
    event.preventDefault();
    submit.disabled = true;
    try {
      const answer = await call("move", { path: page.path, to: path.value.trim() });
      opened.close();
      const fixed = answer.fixed?.length ? `, ссылки поправлены в страницах: ${answer.fixed.length}` : "";
      const skipped = answer.skipped?.length ? `, не поправлены: ${answer.skipped.length}` : "";
      toast(`Страница теперь ${answer.path}${fixed}${skipped}`);
      onDone(answer);
    } catch (error) {
      problem.textContent = problemText(error);
      problem.hidden = false;
      submit.disabled = false;
    }
  };
  const opened = openDialog("Переименовать или перенести", make("form", { class: "dialog-body", onsubmit: save },
    formLine("Путь файла", path), make("p", { class: "soft",
      text: "Ссылки на эту страницу поправятся сами. Файл на диске переедет при следующей синхронизации." }), problem,
    make("div", { class: "actions" }, submit)));
  path.focus();
  const start = page.path.lastIndexOf("/") + 1;
  path.setSelectionRange(start, page.path.length - 3);
}

// ---------------- differences ----------------
export function patchView(patch) {
  const kinds = { "+": "is-new", "-": "is-old", "@": "is-place" };
  return make("div", { class: "patch" }, patch.split("\n").map(line =>
    make("div", { class: kinds[line[0]] || "", text: line[0] === "@" ? line.replace(/@@/g, "").trim() : line || " " })));
}

const JOIN_MS = 600000;
// Saving by itself makes many versions: those of one author within ten minutes are one line, the last of them.
export function joinVersions(versions) {
  const joined = [];
  for (const version of versions) {
    const last = joined[joined.length - 1];
    if (last && last.reason === "auto" && version.reason === "auto" && last.author === version.author
      && last.first - version.created < JOIN_MS) {
      Object.assign(last, { first: version.created, count: last.count + 1, added: last.added + version.added,
        removed: last.removed + version.removed });
    } else {
      if (last) {
        last.older = version.rev;
      }
      joined.push({ ...version, first: version.created, count: 1 });
    }
  }
  return joined;
}

const REASONS = { sync: "файл изменился на ПК", merge: "слито с чужой правкой", move: "перенос", trash: "в корзину", tick: "отметка",
  append: "дописано", table: "таблица", create: "создана" };

export async function openHistory(page, canEdit, onDone) {
  const list = make("div", { class: "versions" }, make("p", { class: "soft", text: "Загружаю версии…" }));
  const view = make("div", { class: "version-view" });
  const opened = openDialog("История страницы", make("div", { class: "dialog-body history" }, list, view), { wide: true });
  let isFirst = true;
  const show = async (version, row) => {
    list.querySelectorAll("button").forEach(entry => entry.classList.toggle("is-chosen", entry === row));
    view.replaceChildren(make("p", { class: "soft", text: "Сравниваю…" }));
    try {
      const answer = await call("diff", { path: page.path, to: version.rev,
        ...(version.count > 1 && version.older ? { from: version.older } : {}) });
      const restore = async () => {
        if (await confirmDialog(`Вернуть версию ${version.rev}?`, "Она станет новой версией. Нынешний текст останется в истории.",
          "Вернуть")) {
          try {
            const restored = await call("restore", { path: page.path, rev: version.rev });
            opened.close();
            toast(`Версия ${version.rev} возвращена`);
            onDone(restored);
          } catch (error) {
            toast(problemText(error));
          }
        }
      };
      view.replaceChildren(make("header", {}, make("b", { text: `Версия ${version.rev}` }),
        make("span", { class: "soft", text: `${version.author}, ${timeText(version.created)}` }),
        canEdit && version.rev !== page.rev ? button("Вернуть эту версию", restore, { class: "primary small", icon: "undo" }) : null),
      answer.text ? patchView(answer.text) : make("p", { class: "soft", text: "Текст не менялся" }));
      if (!isFirst && matchMedia("(max-width: 767px)").matches) {
        view.scrollIntoView({ block: "start" });
      }
      isFirst = false;
    } catch (error) {
      view.replaceChildren(make("p", { class: "problem", text: problemText(error) }));
    }
  };
  const load = async before => {
    const answer = await call("history", { path: page.path, limit: 50, ...(before ? { before } : {}) });
    const rows = joinVersions(answer.versions).map(version => {
      const reason = REASONS[version.reason.split(" ")[0]] || (version.reason.startsWith("restore")
        ? `возвращена версия ${version.reason.slice(8)}` : "");
      const row = make("button", { type: "button", onclick: () => show(version, row) }, make("b", { text: version.author }),
        make("span", { text: timeText(version.created) }), make("small", {}, make("i", { class: "plus", text: `+${version.added}` }), " ",
          make("i", { class: "minus", text: `−${version.removed}` }),
          reason ? ` · ${reason}` : "", version.count > 1 ? ` · правок: ${version.count}` : ""));
      return row;
    });
    const last = answer.versions[answer.versions.length - 1];
    if (last && last.rev > 1 && answer.versions.length === 50) {
      const more = button("Показать раньше", () => {
        more.remove();
        load(last.rev).catch(error => toast(problemText(error)));
      }, { class: "quiet small" });
      rows.push(more);
    }
    if (!before) {
      list.replaceChildren(...rows);
      show(joinVersions(answer.versions)[0], rows[0]);
    } else {
      list.append(...rows);
    }
  };
  load().catch(error => list.replaceChildren(make("p", { class: "problem", text: problemText(error) })));
}

// ---------------- two texts ----------------
// Resolves with the text to save, or null. sides: { mine: {label, text}, theirs: {label, text} }
export function chooseText(title, explanation, sides, labels) {
  return new Promise(resolve => {
    let answer = null;
    const area = make("textarea", { class: "raw", "aria-label": "Общий текст", hidden: true, spellcheck: "false" });
    const finish = value => {
      answer = value;
      opened.close();
    };
    const patch = patchText(diffLines(sides.theirs.text, sides.mine.text));
    const difference = make("div", {}, make("p", { class: "legend" }, make("span", { class: "is-old", text: `− ${sides.theirs.label}` }),
      make("span", { class: "is-new", text: `+ ${sides.mine.label}` })),
      patchView(patch || " тексты одинаковы"));
    const combine = button("Соединить вручную", () => {
      if (area.hidden) {
        area.value = sides.mine.text;
        area.hidden = false;
        combine.querySelector("span").textContent = "Сохранить общий текст";
        combine.className = "primary";
        area.focus();
      } else {
        finish({ choice: "text", text: area.value });
      }
    }, { class: "quiet" });
    const opened = openDialog(title, make("div", { class: "dialog-body" }, make("p", { text: explanation }), difference, area,
      make("div", { class: "actions" }, button(labels.theirs, () => finish({ choice: "theirs", text: sides.theirs.text }),
        { class: "quiet" }), combine,
        button(labels.mine, () => finish({ choice: "mine", text: sides.mine.text }), { class: "primary" }))),
          { wide: true, onclose: () => resolve(answer) });
  });
}

export async function openConflict(id, onDone) {
  try {
    const conflict = await call("conflict_show", { id });
    const words = { edit: "Файл на ПК изменили, пока правка с сайта ждала записи.",
      trash: "Страницу убрали в корзину на сайте, а файл на ПК изменили.",
      create: "Страница создана на сайте, а на ПК уже есть другой файл с тем же именем." }[conflict.kind] || "";
    const chosen = await chooseText(conflict.path, `${words} Сами мы ничего не затёрли: выберите, какой текст верный.`,
      { mine: { label: `на сайте (${conflict.author})`, text: conflict.site }, theirs: { label: "в файле на ПК", text: conflict.disk } },
        { mine: "Оставить сайт", theirs: "Оставить файл" });
    if (!chosen) {
      return;
    }
    const choice = { mine: "site", theirs: "disk", text: "text" }[chosen.choice];
    await call("conflict_resolve", { id, choice, ...(choice === "text" ? { text: chosen.text } : {}) });
    toast("Конфликт решён");
    onDone();
  } catch (error) {
    toast(problemText(error));
  }
}
