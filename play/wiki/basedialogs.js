// The windows of a whole table: its copy, its move, its own page, the trash, its sources and its limits (spec WK-03 «Источники»).
// The service does the work (core/base_ops.mjs); grid is the open table (tableview.js).
import { formDialog, line } from "./asks.js";
import { button, confirmDialog, icon, iconButton, make, openDialog, toast } from "./dom.js";
import { pageAddress } from "./render.js";
import { go, problemText } from "./state.js";
import { check } from "./columnsettings.js";
import { selectOf } from "./tablecolumns.js";
import { setView } from "./table.js";

const placeOf = grid => ({ path: grid.options.path, name: grid.table.name });
const PLACE_KINDS = { linked: "связанная таблица", view: "вкладка", relation: "связь" };
const SPACE_WARNING = 0.8;
export const cleanFile = name => name.replace(/[\\/:*?"<>|#]/g, " ").replace(/\s+/g, " ").trim();
const nestedPath = (path, name) => `${path.replace(/\.md$/i, "")}/${cleanFile(name) || "Таблица"}.md`;

function copyDialog(grid) {
  const name = make("input", { "aria-label": "Название копии", value: `${grid.table.name} копия`, required: true });
  const rows = selectOf("Что взять", [["yes", "Таблицу со строками"], ["", "Только колонки и виды"]], "yes");
  formDialog("Копия таблицы", [line("Название", name), line("Что взять", rows)], "Сделать копию", async () => {
    await grid.options.change("table_copy", { ...placeOf(grid), to_name: name.value.trim(), rows: !!rows.value });
    toast("Копия стоит под таблицей");
  });
}

function moveDialog(grid) {
  let path = "";
  const chosen = make("span", { class: "soft", text: "Страница не выбрана" });
  const views = check("Вместе с видами", true);
  const leave = check("Оставить здесь вид на неё", false);
  const isAlone = !!document.querySelector(".page.is-wide .doc") && grid.options.ownTables?.()?.length === 1;
  const drop = check("Пустую страницу убрать в корзину", isAlone);
  const tab = selectOf("Показать вкладкой в таблице", [["", "Отдельной таблицей"]]);
  const pickPage = async () => {
    const page = await grid.options.pickPage("Куда перенести таблицу");
    if (page) {
      path = page.path || page;
      chosen.textContent = path.split("/").pop().replace(/\.md$/i, "");
      const tables = await grid.tablesOf(`/${path}`).catch(() => []);
      tab.replaceChildren(make("option", { value: "", text: "Отдельной таблицей" }), ...tables.filter(table => !table.isPlain && table.name)
        .map(table => make("option", { value: table.name, text: `Вкладкой в «${table.name}»` })));
    }
  };
  formDialog("Перенести таблицу", [make("div", { class: "date-pair" }, button("Выбрать страницу", pickPage, { class: "quiet",
    icon: "page" }), chosen),
    views.element, leave.element, isAlone ? drop.element : null, line("На той странице", tab)], "Перенести", async () => {
    if (!path) {
      toast("Выберите страницу");
      return false;
    }
    const answer = await grid.options.change("table_move", { ...placeOf(grid), to: path, leave: leave.input.checked, tab: tab.value,
      views: views.input.checked,
      trash_empty: isAlone && drop.input.checked });
    if (answer.from.trashed) {
      go(pageAddress(answer.path));
    }
    toast(`Таблица перенесена${answer.fixed.length ? `, ссылки исправлены на страницах: ${answer.fixed.length}` : ""}`,
      { label: "Открыть", run: () => go(pageAddress(answer.path)) });
    return true;
  });
}

function pageDialog(grid) {
  const name = make("input", { "aria-label": "Название страницы", value: grid.table.name, required: true });
  const leave = check("Оставить здесь вид на неё", true);
  formDialog("Сделать таблицу страницей", [line("Название страницы", name), leave.element], "Сделать страницей", async () => {
    const answer = await grid.options.change("table_move", { ...placeOf(grid), to: nestedPath(grid.options.path, name.value),
      leave: leave.input.checked });
    go(pageAddress(answer.path));
  });
}

async function trash(grid) {
  const { rows, name } = grid.table;
  if (await confirmDialog(`Убрать таблицу «${name}»?`, `Строк: ${rows.length}. Она ляжет в корзину страницей, оттуда её можно вернуть.`,
    "Убрать", { danger: true })) {
    try {
      const answer = await grid.options.change("table_trash", placeOf(grid));
      toast("Таблица в корзине", { label: "Вернуть", run: () => grid.options.call("restore", { path: answer.path })
        .then(() => go(pageAddress(answer.path))).catch(error => toast(problemText(error))) });
    } catch (error) {
      toast(problemText(error));
    }
  }
}

export function baseDialog(grid, kind) {
  return { copy: copyDialog, move: moveDialog, page: pageDialog, trash }[kind](grid);
}

// ---------------- sources and places ----------------
// onAdd gets the name of the new view; without it the view is opened.
export function newSource(grid, close, onAdd = null) {
  let tables = grid.ownTables().filter(table => table.name !== grid.table.name);
  let path = "";
  const choice = selectOf("Таблица", []);
  const fill = () => choice.replaceChildren(...tables.map(table => make("option", { value: table.name, text: table.name })));
  fill();
  const place = make("span", { class: "soft", text: "На этой странице" });
  const other = button("Другая страница", async () => {
    const page = await grid.options.pickPage("Страница с таблицей");
    if (page) {
      path = page.path || page;
      tables = (await grid.tablesOf(`/${path}`)).filter(table => !table.isPlain);
      place.textContent = path.split("/").pop().replace(/\.md$/i, "");
      fill();
    }
  }, { class: "quiet", icon: "page" });
  formDialog("Добавить источник", [make("div", { class: "date-pair" }, other, place), line("Таблица", choice)], "Добавить вкладку", () => {
    if (!choice.value) {
      toast("На этой странице нет другой таблицы");
      return false;
    }
    close();
    const names = grid.table.views.map(view => view.name);
    let name = choice.value.replace(/[;:|]/g, " ");
    for (let number = 2; names.includes(name); number++) {
      name = `${choice.value} ${number}`;
    }
    const isAdded = grid.replaceView(name, { name, kind: "table", from: `[[${path || grid.options.path}#${choice.value}]]`, sorts: [],
      filters: [], paints: [], rows: [] },
      null, { isQuiet: !!onAdd });
    onAdd?.(name);
    return isAdded;
  });
}

export async function sourcesDialog(grid) {
  try {
    const { sources, places } = await grid.options.call("table_places", placeOf(grid));
    const open = path => () => {
      opened.close();
      go(pageAddress(path));
    };
    const title = path => path.split("/").pop().replace(/\.md$/i, "");
    const lineOf = (words, path, tools = null) => make("div", { class: "option-line" }, button(words, open(path), { class: "result",
      icon: "page" }), tools);
    const drop = source => iconButton("trash", `Убрать источник ${source.name}`, () => {
      opened.close();
      const view = grid.table.views.find(entry => entry.name === source.view);
      grid.attempt(raw => setView(raw, source.view, null));
      toast(`Вкладка «${source.view}» убрана, сама таблица осталась на своей странице`, { label: "Вернуть",
        run: () => grid.replaceView(view.name, view) });
    });
    const body = make("div", { class: "dialog-body" },
      make("section", { class: "source-list" }, make("strong", { text: "Откуда строки" }), lineOf(`${grid.table.name} (эта таблица)`,
        grid.options.path),
        sources.map(source => lineOf(`${source.name || "Первая таблица"} · ${title(source.path)}`, source.path, grid.canShape ? drop(source)
          : null)),
        grid.canShape ? button("Добавить источник", () => newSource(grid, () => opened.close()), { class: "quiet", icon: "plus" }) : null),
      make("section", { class: "place-list" }, make("strong", { text: "Где показана" }), places.length ? places.map(place =>
        lineOf(`${place.title} · ${PLACE_KINDS[place.kind]}${place.name ? ` «${place.name}»` : ""}`, place.page))
        : make("p", { class: "soft", text: "Больше нигде" })));
    const opened = openDialog("Источники", body);
  } catch (error) {
    toast(problemText(error));
  }
}

// ---------------- limits ----------------
const kilobytes = bytes => `${Math.max(1, Math.round(bytes / 1024)).toLocaleString("ru-RU")} КБ`;
export async function limitsDialog(grid) {
  try {
    const { limits } = await grid.options.call("table_places", placeOf(grid));
    const share = limits.page_bytes / limits.most_bytes;
    const rowsLeft = limits.rows ? Math.floor((limits.most_bytes - limits.page_bytes) / (limits.bytes / limits.rows)) : 0;
    const meter = make("div", { class: `space-meter ${share > SPACE_WARNING ? "is-late" : ""}` }, make("i"));
    meter.firstChild.style.width = `${Math.min(100, Math.max(1, share * 100))}%`;
    openDialog("Пределы таблицы", make("div", { class: "dialog-body limits" },
      make("p", { text: `Строк: ${limits.rows}. Места хватит примерно ещё на ${rowsLeft.toLocaleString("ru-RU")} таких же.` }),
      make("p", { text: `Страница занимает ${kilobytes(limits.page_bytes)} из ${kilobytes(limits.most_bytes)}.` }), meter,
      make("p", { text: `Колонок: ${limits.columns} из ${limits.most_columns}.` }), make("p",
        { text: `Самая длинная строка: ${kilobytes(limits.longest_row)}.` }),
      share > SPACE_WARNING ? make("p", { class: "problem" }, icon("warning"),
        " Место кончается. Перенесите старые строки в другую таблицу или сделайте эту таблицу отдельной страницей.")
        : make("p", { class: "soft", text: "Длинный список показывается частями: сколько строк сразу, решает вид." })));
  } catch (error) {
    toast(problemText(error));
  }
}

