// The window of a view: kind, groups, columns, filters, sorting, colours. grid is the open table (tableview.js).
import { tableAccessDialog } from "./tableaccess.js";
import { formDialog, line } from "./asks.js";
import { button, iconButton, make, openMenu, toast } from "./dom.js";
import { copyText } from "./state.js";
import { COLOURS, setExtra, VIEW_KINDS } from "./table.js";
import { COLOUR_WORDS } from "./tablecells.js";
import { selectOf } from "./tablecolumns.js";
import { parseWhere, VERIFIED_STATES, viewColumns, writeWhere } from "./tabledata.js";
import { TAB_LOOKS, viewChooser } from "./viewtabs.js";
import { viewDialog } from "./viewsettings.js";
import { baseDialog, limitsDialog, sourcesDialog } from "./basedialogs.js";

export const SIGN_NAMES = { "=": "равно", "!=": "не равно", "~": "содержит", "!~": "не содержит", ">": "больше", "<": "меньше",
  ">=": "не меньше",
  "<=": "не больше" };
const DATE_TYPES = ["date", "created", "edited"];
// Days that mean another date every day; the words stand in the file, the page says them in Russian.
export const DATE_LABELS = { today: "сегодня", "today+7": "через неделю", "today-7": "неделю назад", "today-1month": "месяц назад",
  week: "эта неделя",
  "week+1": "следующая неделя", "week-1": "прошлая неделя", month: "этот месяц", "month-1": "прошлый месяц", year: "этот год" };
// A cell of a relation or of several choices holds a list: "равно" there means that the list has this value.
export const signName = (column, sign) => (column && ["relation", "multi"].includes(column.type) && ["=", "!="].includes(sign)
  ? SIGN_NAMES[sign === "=" ? "~" : "!~"] : SIGN_NAMES[sign]);
const MOST_LEVELS = 3;

function signsFor(column) {
  if (column.type === "checkbox") {
    return ["="];
  }
  if (["select", "status", "multi", "relation", "verification"].includes(column.type)) {
    return ["=", "!="];
  }
  if (column.type === "number") {
    return ["=", "!=", ">", "<", ">=", "<="];
  }
  return DATE_TYPES.includes(column.type) ? ["=", ">", "<", ">=", "<="] : ["formula", "rollup"].includes(column.type)
    ? ["=", "!=", "~", "!~", ">", "<", ">=", "<="] : ["~", "!~", "=", "!="];
}

const isDated = column => DATE_TYPES.includes(column.type) || ["formula", "rollup"].includes(column.type);

// Ready words for a date and "between": two days that make "2026-12-01..2026-12-31".
function dateWordsLine(input, put) {
  const words = make("select", { "aria-label": "Готовый срок" }, make("option", { value: "", text: "Готовый срок" }),
    Object.entries(DATE_LABELS).map(([value, text]) => make("option", { value, text })));
  words.value = DATE_LABELS[input.value] ? input.value : "";
  words.addEventListener("change", () => words.value && put(words.value)());
  const [from = "", to = ""] = input.value.includes("..") ? input.value.split("..") : [];
  const [first, last] = [["С", from], ["По", to]].map(([label, value]) => make("input", { type: "date", "aria-label": label, value }));
  const between = make("span", { class: "date-pair", hidden: !from }, first, last);
  const fill = () => first.value && last.value && put(`${first.value}..${last.value}`)();
  first.addEventListener("change", fill);
  last.addEventListener("change", fill);
  return make("span", { class: "date-words" }, words, button("Между датами", () => {
    between.hidden = !between.hidden;
  }, { class: "quiet small" }), between);
}

// One condition: column, sign, value. test is changed in place.
export function testLine(grid, test, onRemove) {
  const { table } = grid;
  const column = selectOf("Колонка", table.columns.filter(entry => !entry.isDeleted && entry.type !== "button").map(entry => [entry.name,
    entry.name]), test.column);
  const place = make("span", { class: "test-value" });
  const sign = selectOf("Условие", []);
  const refresh = isNew => {
    const chosen = table.columns.find(entry => entry.name === column.value) || table.columns[0];
    const signs = signsFor(chosen);
    sign.replaceChildren(...[...signs, "is empty", "is filled"].map(entry => make("option", { value: entry,
      text: signName(chosen, entry) || (entry === "is empty" ? "пусто" : "заполнено") })));
    const isBlank = !isNew && !test.value && chosen.type !== "checkbox" && ["=", "!="].includes(test.sign);
    sign.value = isBlank ? (test.sign === "=" ? "is empty" : "is filled") : !isNew && signs.includes(test.sign) ? test.sign : signs[0];
    const choices = chosen.type === "checkbox" ? ["да", "нет"] : chosen.type === "verification" ? VERIFIED_STATES : chosen.options;
    const names = ["person", "creator", "editor", "relation"].includes(chosen.type) ? ["me", ...grid.knownNames(chosen)] : [];
    const input = choices.length ? selectOf("Значение", choices.map(entry => [entry, entry]), isNew ? choices[0] : test.value)
      : make("input", { "aria-label": "Значение", value: isNew ? "" : test.value.trim(), list: names.length ? "filter-names" : null,
        placeholder: isDated(chosen) ? "2026-12-31 или today+7" : names.length ? "Имя или me" : "" });
    if (choices.length && !choices.includes(input.value)) {
      input.value = choices[0];
    }
    const read = () => {
      const isWord = ["is empty", "is filled"].includes(sign.value);
      input.hidden = isWord;
      Object.assign(test, { column: chosen.name, sign: isWord ? (sign.value === "is empty" ? "=" : "!=") : sign.value,
        value: isWord ? "" : input.value });
    };
    input.addEventListener("input", read);
    input.addEventListener("change", read);
    sign.onchange = read;
    const put = word => () => {
      input.value = word;
      read();
    };
    place.replaceChildren(...[input, names.length ? make("datalist", { id: "filter-names" },
      names.map(name => make("option", { value: name }))) : null,
      ["person", "creator", "editor"].includes(chosen.type) ? button("Я", put("me"), { class: "quiet small" }) : null,
      isDated(chosen) ? dateWordsLine(input, put) : null].filter(Boolean));
    read();
  };
  column.addEventListener("change", () => refresh(true));
  refresh(false);
  return make("div", { class: "test-line" }, column, sign, place, onRemove ? iconButton("close", "Убрать условие", onRemove) : null);
}

const freshTest = (grid, column) => ({ kind: "test", column: column || grid.table.columns[0].name, sign: "", value: " " });

function groupBox(grid, tree, level, redraw, onRemove) {
  const kind = selectOf("Как связаны условия", [["and", "Все условия"], ["or", "Любое из условий"]], tree.kind);
  kind.addEventListener("change", () => {
    tree.kind = kind.value;
  });
  const remove = item => () => {
    tree.items = tree.items.filter(entry => entry !== item);
    redraw();
  };
  const add = item => () => {
    tree.items.push(item());
    redraw();
  };
  return make("fieldset", { class: "test-group" }, make("div", { class: "date-pair" }, kind,
    onRemove ? iconButton("close", "Убрать группу", onRemove) : null),
    tree.items.map(item => (item.items ? groupBox(grid, item, level + 1, redraw, remove(item)) : testLine(grid, item, remove(item)))),
    make("div", { class: "date-pair" }, button("Условие", add(() => freshTest(grid)), { class: "quiet small", icon: "plus" }),
      level < MOST_LEVELS ? button("Группа", add(() => ({ kind: "or", items: [freshTest(grid)] })), { class: "quiet small", icon: "plus" })
      : null));
}

// Simple conditions joined by "and" are kept as "filter" words, anything deeper as one "where".
export function filterDialog(grid, columnName) {
  const { view } = grid;
  let tree = { kind: "and", items: view.filters.map(filter => ({ kind: "test", ...filter })) };
  try {
    const known = view.where ? parseWhere(view.where) : null;
    if (known?.items) {
      tree = tree.items.length ? { kind: "and", items: [...tree.items, known] } : known;
    } else if (known) {
      tree.items.push(known);
    }
  } catch (error) {
    toast(error.message);
  }
  if (hasNot(tree)) {
    toast("Условие со словом not меняют в тексте страницы");
    return;
  }
  if (columnName || !tree.items.length) {
    tree.items.push(freshTest(grid, columnName));
  }
  const box = make("div", {});
  const redraw = () => box.replaceChildren(groupBox(grid, tree, 1, redraw));
  redraw();
  formDialog("Фильтр", [box], "Показать", () => {
    const isPlain = tree.kind === "and" && tree.items.every(item => item.kind === "test");
    const trim = item => (item.items ? { ...item, items: item.items.filter(entry => !entry.items || entry.items.length).map(trim) } : item);
    return grid.changeView({ filters: isPlain ? tree.items.map(({ column, sign, value }) => ({ column, sign, value })) : [],
      where: isPlain || !tree.items.length ? "" : writeWhere(trim(tree)) });
  });
}

const hasNot = tree => tree.kind === "not" || (tree.items || []).some(hasNot);

export function sortDialog(grid) {
  const sorts = grid.view.sorts.map(sort => ({ ...sort }));
  const box = make("div", { class: "form-lines" });
  const names = grid.table.columns.map(column => [column.name, column.name]);
  const fill = () => box.replaceChildren(...sorts.map((sort, index) => {
    const column = selectOf("Колонка", names, sort.column);
    const way = selectOf("Порядок", [["", "По возрастанию"], ["desc", "По убыванию"]], sort.descending ? "desc" : "");
    column.addEventListener("change", () => {
      sort.column = column.value;
    });
    way.addEventListener("change", () => {
      sort.descending = way.value === "desc";
    });
    return make("div", { class: "test-line" }, column, way, iconButton("up", "Важнее", () => {
      if (index) {
        sorts.splice(index - 1, 2, sorts[index], sorts[index - 1]);
        fill();
      }
    }), iconButton("close", "Убрать", () => {
      sorts.splice(index, 1);
      fill();
    }));
  }), button("Ещё порядок", () => {
    sorts.push({ column: names[0][0], descending: false });
    fill();
  }, { class: "quiet small", icon: "plus" }));
  if (!sorts.length) {
    sorts.push({ column: names[0][0], descending: false });
  }
  fill();
  formDialog("Порядок строк", [box], "Показать", () => grid.changeView({ sorts }));
}

const treeOf = where => {
  const tree = parseWhere(where);
  return tree.items ? tree : { kind: "and", items: [tree] };
};

export function paintDialog(grid) {
  const paints = (grid.view.paints || []).map(paint => ({ ...paint, tree: paint.where ? treeOf(paint.where) : null }));
  const box = make("div", { class: "form-lines" });
  const fill = () => box.replaceChildren(...paints.map((paint, index) => {
    const colour = selectOf("Цвет", COLOURS.map(name => [name, COLOUR_WORDS[name]]), paint.colour);
    colour.addEventListener("change", () => {
      paint.colour = colour.value;
    });
    const remove = () => {
      paints.splice(index, 1);
      fill();
    };
    if (paint.tree) {
      return make("div", { class: "paint-line" }, colour, make("span", { class: "soft", text: "Вся строка" }), groupBox(grid, paint.tree, 1,
        fill, remove));
    }
    const what = selectOf("Что красить", [["", "Всю строку"], ["cell", "Только ячейку колонки"]], paint.isCell ? "cell" : "");
    what.addEventListener("change", () => {
      paint.isCell = what.value === "cell";
    });
    return make("div", { class: "paint-line" }, colour, what, testLine(grid, paint, remove));
  }), make("div", { class: "date-pair" }, button("Ещё правило", () => {
    paints.push({ colour: "yellow", isCell: false, ...freshTest(grid) });
    fill();
  }, { class: "quiet small", icon: "plus" }), button("Несколько условий", () => {
    paints.push({ colour: "yellow", tree: { kind: "and", items: [freshTest(grid)] } });
    fill();
  }, { class: "quiet small", icon: "plus" })));
  fill();
  formDialog("Цвет строк", [make("p", { class: "soft", text: "Строку красит первое подходящее условие." }), box], "Сохранить",
    () => grid.changeView({ paints: paints.filter(paint => !paint.tree || paint.tree.items.length).map(({ colour, isCell, tree, column,
      sign, value }) =>
      (tree ? { colour, where: writeWhere(tree) } : { colour, isCell, column, sign, value })) }));
}

export function columnsDialog(grid) {
  const { table } = grid;
  const shown = viewColumns(table, grid.view).map(column => column.name);
  const live = table.columns.filter(column => !column.isDeleted);
  const order = [...shown, ...live.map(column => column.name).filter(name => !shown.includes(name))];
  const visible = new Set(shown);
  const box = make("div", { class: "column-list" });
  const search = make("input", { type: "search", "aria-label": "Найти колонку", placeholder: "Найти колонку" });
  search.addEventListener("input", () => fill());
  const isFit = name => name.toLowerCase().includes(search.value.trim().toLowerCase());
  const signOf = name => live.find(column => column.name === name)?.about.icon || "";
  const fill = () => box.replaceChildren(...order.map((name, index) => !isFit(name) ? null :
    make("div", { class: "option-line" }, make("label", { class: "choice" },
    make("input", { type: "checkbox", checked: visible.has(name),
      onchange: event => (event.target.checked ? visible.add(name) : visible.delete(name)) }),
    make("span", { text: `${signOf(name)} ${name}`.trim() })), iconButton("up", `Выше: ${name}`, () => {
    if (index) {
      order.splice(index - 1, 2, order[index], order[index - 1]);
      fill();
    }
  }), iconButton("edit", `Настроить: ${name}`, () => grid.columnDialog(grid.fresh().columns.find(column => column.name === name)))))
    .filter(Boolean));
  fill();
  const setAll = isOn => () => {
    order.filter(isFit).forEach(name => (isOn || name === table.columns[0].name ? visible.add(name) : visible.delete(name)));
    fill();
  };
  formDialog("Колонки вида", [live.length > 7 ? search : null, make("div", { class: "date-pair" }, button("Показать все", setAll(true),
    { class: "quiet small" }),
    button("Скрыть все", setAll(false), { class: "quiet small" }), grid.canEdit && table.columns.some(column => column.isDeleted)
      ? button("Корзина", () => grid.columnBasket(), { class: "quiet small", icon: "trash" }) : null), box].filter(Boolean), "Сохранить",
        () => {
    const names = order.filter(name => visible.has(name));
    if (!names.length) {
      toast("Оставьте хотя бы одну колонку");
      return false;
    }
    const isAll = names.length === live.length && table.columns.length === live.length && names.every((name,
      index) => table.columns[index].name === name);
    return grid.changeView({ show: isAll ? [] : names, hide: [] });
  });
}

// ---------------- the window of a view ----------------
export const emptyView = kind => ({ name: VIEW_KINDS[kind], kind, group: "", date: "", cover: "", sorts: [], filters: [], paints: [],
  where: "", wrap: false });

const NEEDED = { board: { word: "group", types: ["status", "select", "person", "checkbox", "multi"],
  text: "Для доски нужна колонка «Выбор», «Человек» или «Галочка»" },
  calendar: { word: "date", types: ["date", "created", "edited", "formula"], text: "Для календаря нужна колонка «Дата»" },
  timeline: { word: "date", types: ["date", "formula"], text: "Для шкалы времени нужна колонка «Дата»" },
  map: { word: "place", types: ["place"], text: "Для карты нужна колонка «Место»" },
  chart: { word: "group", types: ["status", "select", "person", "multi", "checkbox", "date"], text: "" } };

export function newView(grid, kind) {
  const { table } = grid;
  const view = emptyView(kind);
  for (let number = 2; table.views.some(entry => entry.name === view.name); number++) {
    view.name = `${VIEW_KINDS[kind]} ${number}`;
  }
  const needed = NEEDED[kind];
  if (needed) {
    const [column] = needed.types.flatMap(type => table.columns.filter(entry => entry.type === type));
    if (!column && needed.text) {
      toast(needed.text);
      return null;
    }
    view[needed.word] = column?.name || "";
  }
  if (kind === "gallery") {
    view.cover = table.columns.find(column => column.type === "files")?.name || "";
  }
  return view;
}

// Which columns stand as quick filters over the table.
function pinsDialog(grid) {
  const pinned = new Set(grid.view.pin || []);
  const columns = grid.table.columns.filter(column => !column.isDeleted && !["button", "files", "formula", "rollup"].includes(column.type));
  const boxes = columns.map(column => make("input", { type: "checkbox", value: column.name, checked: pinned.has(column.name) }));
  formDialog("Быстрые фильтры", [make("p", { class: "soft",
    text: "Отмеченные колонки стоят строкой над таблицей и меняются одним нажатием." }),
    make("div", { class: "column-list" }, boxes.map(box => make("label", { class: "choice" }, box, make("span", { text: box.value }))))],
      "Сохранить",
  () => grid.changeView({ pin: boxes.filter(box => box.checked).map(box => box.value) }));
}

function tabsDialog(grid) {
  const look = selectOf("Вкладки", Object.entries(TAB_LOOKS), grid.table.views[0]?.tab || "");
  formDialog("Вкладки видов", [line("Как выглядят вкладки", look)], "Сохранить",
    () => grid.replaceView(grid.table.views[0].name, { ...grid.table.views[0], tab: look.value }, null, { isQuiet: true }));
}

// The lock keeps the columns, views, rules and buttons as they are; the values of rows change as before. Whoever may edit takes it off
// here.
const toggleLock = grid => grid.attempt(raw => setExtra(raw, "lock", "views", grid.isLocked ? null : { kind: "lock", name: "views",
  text: "" }));

// The menu of the table: what is asked for often stands here, the rest one step deeper.
export function settingsMenu(grid, anchor) {
  const { canEdit, canShape, table } = grid;
  const entries = [
    canShape ? { label: "Настройки вида", icon: "settings", run: () => viewDialog(grid) } : null,
    { label: "Колонки вида", icon: "eye", run: () => columnsDialog(grid) },
    { label: "Порядок строк", icon: "sort", run: () => sortDialog(grid) },
    { label: "Цвет строк", icon: "colour", run: () => paintDialog(grid) },
    canShape ? { label: "Быстрые фильтры", icon: "filter", run: () => pinsDialog(grid) } : null,
    table.views.length > 1 ? { label: "Перейти к виду", icon: "search", run: () => viewChooser(grid, anchor) } : null,
    { label: "Ссылка на вид", icon: "link", run: () => copyText(grid.addressOfView(grid.view), "Ссылка на вид скопирована") },
    canShape ? { label: "Дублировать вид", icon: "copy", run: () => grid.copyView() } : null,
    canShape ? { label: "Страница строки", icon: "text", run: () => grid.layoutDialog() } : null,
    canShape ? { label: "Шаблоны строк", icon: "page", run: () => grid.extrasDialog("template") } : null,
    canShape ? { label: "Правила", icon: "sync", run: () => grid.extrasDialog("rule") } : null,
    { label: "Вся таблица", icon: "table", run: () => tableMenu(grid, anchor) },
    { label: "Скачать CSV этого вида", icon: "download", role: "csv-view", run: () => grid.exportCsv() },
    { label: "Скачать CSV всей таблицы", icon: "download", role: "csv-all", run: () => grid.exportCsv(true) },
  ];
  openMenu(anchor, entries, { label: table.name || "Таблица" });
}

function tableMenu(grid, anchor) {
  const { canEdit, canShape, table, isLocked } = grid;
  const isHere = canEdit && !grid.isLinkedTable;
  openMenu(anchor, [
    canShape ? { label: "Переименовать таблицу", icon: "edit", run: () => grid.renameTable() } : null,
    canShape ? { label: "Задачи, порядок, спринты", icon: "flow", run: () => grid.linksDialog() } : null,
    canShape && table.views.length ? { label: "Вкладки видов", icon: "columns", run: () => tabsDialog(grid) } : null,
    canEdit ? { label: "Добавить из CSV", icon: "up", run: () => grid.importCsv() } : null,
    { label: "Источники и где показана", icon: "link", run: () => sourcesDialog(grid) },
    isHere ? { label: "Копия таблицы", icon: "copy", run: () => baseDialog(grid, "copy") } : null,
    isHere ? { label: "Перенести", icon: "move", run: () => baseDialog(grid, "move") } : null,
    isHere ? { label: "Сделать страницей", icon: "page", run: () => baseDialog(grid, "page") } : null,
    isHere && table.name ? { label: "Доступ к строкам и колонкам", icon: "lock", role: "table-access",
      run: () => tableAccessDialog({ path: grid.options.path, table, onDone: () => grid.options.reload?.() }) } : null,
    { label: "Пределы таблицы", icon: "bulb", run: () => limitsDialog(grid) },
    canEdit ? { label: isLocked ? "Разрешить менять виды и колонки" : "Закрепить виды и колонки", icon: "lock",
      run: () => toggleLock(grid) } : null,
    isHere ? { label: "Убрать в корзину", icon: "trash", danger: true, run: () => baseDialog(grid, "trash") } : null,
  ], { label: "Вся таблица" });
}
