// The window of a view: kind, groups, columns, filters, sorting, colours. grid is the open table (tableview.js).
import { formDialog, line } from "./asks.js";
import { button, iconButton, make, openMenu, toast } from "./dom.js";
import { COLOURS, VIEW_KINDS } from "./table.js";
import { selectOf } from "./tablecolumns.js";
import { GROUP_TYPES } from "./tablebody.js";
import { CHART_KINDS, formQuestions } from "./tablechart.js";
import { TIMELINE_STEPS } from "./tabletime.js";
import { parseWhere, ROLLUPS, viewColumns, writeWhere } from "./tabledata.js";

export const SIGN_NAMES = { "=": "равно", "!=": "не равно", "~": "содержит", "!~": "не содержит", ">": "больше", "<": "меньше",
  ">=": "не меньше",
  "<=": "не больше" };
const COLOUR_WORDS = { gray: "Серый", brown: "Коричневый", orange: "Оранжевый", yellow: "Жёлтый", green: "Зелёный", blue: "Синий",
  purple: "Фиолетовый",
  pink: "Розовый", red: "Красный" };
const DATE_TYPES = ["date", "created", "edited"];
const DATE_WORDS = ["today", "today+7", "today-7"];
const MOST_LEVELS = 3;

function signsFor(column) {
  if (column.type === "checkbox") {
    return ["="];
  }
  if (["select", "status", "multi", "relation"].includes(column.type)) {
    return ["=", "!="];
  }
  if (column.type === "number") {
    return ["=", "!=", ">", "<", ">=", "<="];
  }
  return DATE_TYPES.includes(column.type) ? ["=", ">", "<", ">=", "<="] : ["formula", "rollup"].includes(column.type)
    ? ["=", "!=", "~", "!~", ">", "<", ">=", "<="] : ["~", "!~", "=", "!="];
}

// One condition: column, sign, value. test is changed in place.
function testLine(grid, test, onRemove) {
  const { table } = grid;
  const column = selectOf("Колонка", table.columns.map(entry => [entry.name, entry.name]), test.column);
  const place = make("span", { class: "test-value" });
  const sign = selectOf("Условие", []);
  const refresh = isNew => {
    const chosen = table.columns.find(entry => entry.name === column.value) || table.columns[0];
    const signs = signsFor(chosen);
    sign.replaceChildren(...[...signs, "is empty", "is filled"].map(entry => make("option", { value: entry,
      text: SIGN_NAMES[entry] || (entry === "is empty" ? "пусто" : "заполнено") })));
    const isBlank = !isNew && !test.value && chosen.type !== "checkbox" && ["=", "!="].includes(test.sign);
    sign.value = isBlank ? (test.sign === "=" ? "is empty" : "is filled") : !isNew && signs.includes(test.sign) ? test.sign : signs[0];
    const choices = chosen.type === "checkbox" ? ["да", "нет"] : chosen.options;
    const names = ["person", "creator", "editor", "relation"].includes(chosen.type) ? ["me", ...grid.knownNames(chosen)] : [];
    const input = choices.length ? selectOf("Значение", choices.map(entry => [entry, entry]), isNew ? choices[0] : test.value)
      : make("input", { "aria-label": "Значение", value: isNew ? "" : test.value.trim(), list: names.length ? "filter-names" : null,
        placeholder: DATE_TYPES.includes(chosen.type) ? "2026-12-31 или today+7" : names.length ? "Имя или me" : "" });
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
    place.replaceChildren(...[input, names.length ? make("datalist", { id: "filter-names" },
      names.map(name => make("option", { value: name }))) : null,
        DATE_TYPES.includes(chosen.type) ? make("span", { class: "date-words" }, DATE_WORDS.map(word => button(word, () => {
      input.value = word;
      read();
    }, { class: "quiet small" }))) : null].filter(Boolean));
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

export function paintDialog(grid) {
  const paints = (grid.view.paints || []).map(paint => ({ ...paint }));
  const box = make("div", { class: "form-lines" });
  const fill = () => box.replaceChildren(...paints.map((paint, index) => {
    const colour = selectOf("Цвет", COLOURS.map(name => [name, COLOUR_WORDS[name]]), paint.colour);
    colour.addEventListener("change", () => {
      paint.colour = colour.value;
    });
    return make("div", { class: "paint-line" }, colour, testLine(grid, paint, () => {
      paints.splice(index, 1);
      fill();
    }));
  }), button("Ещё правило", () => {
    paints.push({ colour: "yellow", ...freshTest(grid) });
    fill();
  }, { class: "quiet small", icon: "plus" }));
  fill();
  formDialog("Цвет строк", [make("p", { class: "soft", text: "Строку красит первое подходящее условие." }), box], "Сохранить",
    () => grid.changeView({ paints: paints.map(({ colour, column, sign, value }) => ({ colour, column, sign, value })) }));
}

export function columnsDialog(grid) {
  const { table } = grid;
  const shown = viewColumns(table, grid.view).map(column => column.name);
  const order = [...shown, ...table.columns.map(column => column.name).filter(name => !shown.includes(name))];
  const visible = new Set(shown);
  const box = make("div", { class: "column-list" });
  const fill = () => box.replaceChildren(...order.map((name, index) =>
    make("div", { class: "option-line" }, make("label", { class: "choice" },
    make("input", { type: "checkbox", checked: visible.has(name),
      onchange: event => (event.target.checked ? visible.add(name) : visible.delete(name)) }),
    make("span", { text: name })), iconButton("up", `Выше: ${name}`, () => {
    if (index) {
      order.splice(index - 1, 2, order[index], order[index - 1]);
      fill();
    }
  }), iconButton("edit", `Настроить: ${name}`, () => grid.columnDialog(grid.fresh().columns.find(column => column.name === name))))));
  fill();
  formDialog("Колонки вида", [box], "Сохранить", () => {
    const names = order.filter(name => visible.has(name));
    if (!names.length) {
      toast("Оставьте хотя бы одну колонку");
      return false;
    }
    const isAll = names.length === table.columns.length && names.every((name, index) => table.columns[index].name === name);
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

export function viewDialog(grid) {
  const { table, view } = grid;
  const name = make("input", { value: view.name, "aria-label": "Название вида", required: true });
  const kind = selectOf("Вид", Object.entries(VIEW_KINDS), view.kind);
  const columnsOf = types => [["", "Нет"], ...table.columns.filter(column => !types || types.includes(column.type))
    .map(column => [column.name, column.name])];
  const fields = {
    group: selectOf("Группы по колонке", columnsOf(GROUP_TYPES), view.group),
    sub: selectOf("Внутри ещё по колонке", columnsOf(GROUP_TYPES), view.sub || ""),
    date: selectOf("Дата из колонки", columnsOf([...DATE_TYPES, "formula"]), view.date),
    end: selectOf("Конец из колонки", columnsOf([...DATE_TYPES, "formula"]), view.end || ""),
    cover: selectOf("Обложка из колонки", columnsOf(["text", "link", "files"]), view.cover),
    count: selectOf("Число из колонки", columnsOf(["number", "formula", "rollup"]), view.count || ""),
    chart: selectOf("Какой график", Object.entries(CHART_KINDS), view.chart || "column"),
  };
  const by = selectOf("Как делить группы", [["", "Сами значения"], ["day", "По дням"], ["week", "По неделям"], ["month", "По месяцам"],
    ["year", "По годам"],
    ["group", "По группам статуса"], ["letter", "По первой букве"], ["10", "По 10"], ["100", "По 100"]], view.by || "");
  const cards = selectOf("Размер карточек", [["small", "Маленькие"], ["medium", "Средние"], ["large", "Большие"]], view.size || "medium");
  const steps = selectOf("Масштаб", Object.entries(TIMELINE_STEPS), view.size || "month");
  const measure = selectOf("Как считать", Object.entries(ROLLUPS)
    .filter(([how]) => ["count", "sum", "average", "median", "min", "max", "distinct"].includes(how)), view.size || "sum");
  const isWeek = selectOf("Показывать", [["", "Месяц"], ["week", "Неделю"]], view.by || "");
  const isWrapped = make("input", { type: "checkbox", checked: view.wrap });
  const text = make("textarea", { rows: 2, "aria-label": "Слова над формой" });
  text.value = view.text || "";
  const asked = new Map(formQuestions(table, view).map(entry => [entry.column.name, entry.isNeeded]));
  const questions = make("div", { class: "column-list" }, table.columns.filter(column =>
    !["formula", "rollup", "button", "id", "created", "edited", "creator", "editor"]
    .includes(column.type)).map(column => {
    const isAsked = make("input", { type: "checkbox", checked: asked.has(column.name), data: { ask: column.name } });
    const isNeeded = make("input", { type: "checkbox", checked: !!asked.get(column.name), data: { needed: column.name } });
    return make("div", { class: "option-line" }, make("label", { class: "choice" }, isAsked, make("span", { text: column.name })),
      make("label", { class: "choice" }, isNeeded, make("span", { text: "обязательно" })));
  }));
  const place = make("div", { class: "form-lines" });
  const field = (word, note) => line(fields[word].getAttribute("aria-label"), fields[word], note);
  const linesFor = {
    table: () => [field("group"), line("Как делить группы", by), field("sub"),
      make("label", { class: "choice" }, isWrapped, make("span", { text: "Переносить длинный текст" }))],
    board: () => [field("group"), line("Как делить группы", by), field("sub", "Ряды доски"), field("count", "Сумма над колонкой")],
    list: () => [field("group"), line("Как делить группы", by)], gallery: () => [field("cover"), line("Размер карточек", cards)],
    calendar: () => [field("date"), field("end"), line("Показывать", isWeek)],
    timeline: () => [field("date"), field("end"), field("group"), line("Масштаб", steps)],
    chart: () => [field("chart"), field("group"), line("Как делить группы", by), field("sub", "Части столбца или отдельные линии"),
      field("count", "Без колонки считаются строки"),
      line("Как считать", measure)],
    feed: () => [make("p", { class: "soft", text: "Лента показывает новые строки сверху вместе с текстом их страниц" })],
    form: () => [line("Слова над формой", text), make("strong", { text: "Вопросы" }), questions],
  };
  const refresh = () => place.replaceChildren(...linesFor[kind.value]());
  kind.addEventListener("change", refresh);
  refresh();
  const inUse = element => place.contains(element);
  const pickValue = (element, before) => (inUse(element) ? element.value : before);
  const save = () => {
    const next = { ...view, name: name.value.trim() || view.name, kind: kind.value, wrap: inUse(isWrapped) ? isWrapped.checked : view.wrap,
      by: inUse(isWeek) ? isWeek.value : pickValue(by, view.by), text: pickValue(text, view.text),
      size: inUse(cards) ? (cards.value === "medium" ? "" : cards.value) : inUse(steps) ? steps.value : inUse(measure)
      && fields.count.value ? measure.value : "" };
    for (const [word, element] of Object.entries(fields)) {
      next[word] = pickValue(element, view[word]);
    }
    if (inUse(questions)) {
      next.ask = [...questions.querySelectorAll("[data-ask]:checked")]
        .map(box => box.dataset.ask + (questions.querySelector(`[data-needed="${CSS.escape(box.dataset.ask)}"]`).checked ? "!" : ""));
    }
    if (kind.value !== "chart") {
      next.chart = "";
    }
    return grid.replaceView(view.name, next);
  };
  formDialog("Вид таблицы", [line("Название", name), line("Вид", kind), place], "Сохранить", save, {
    extra: button("Удалить вид", event => {
      event.currentTarget.closest("dialog").close();
      grid.replaceView(view.name, null);
    }, { class: "quiet is-danger" }) });
}

export function settingsMenu(grid, anchor) {
  const { canEdit, table } = grid;
  openMenu(anchor, [
    canEdit ? { label: "Настройки вида", icon: "settings", run: () => viewDialog(grid) } : null,
    { label: "Колонки вида", icon: "eye", run: () => columnsDialog(grid) },
    { label: "Порядок строк", icon: "sort", run: () => sortDialog(grid) },
    { label: "Цвет строк", icon: "colour", run: () => paintDialog(grid) },
    canEdit ? { label: "Дублировать вид", icon: "copy", run: () => grid.copyView() } : null,
    canEdit ? { label: "Шаблоны строк", icon: "page", run: () => grid.extrasDialog("template") } : null,
    canEdit ? { label: "Правила", icon: "sync", run: () => grid.extrasDialog("rule") } : null,
    canEdit ? { label: "Подзадачи и порядок", icon: "flow", run: () => grid.linksDialog() } : null,
    canEdit ? { label: "Переименовать таблицу", icon: "edit", run: () => grid.renameTable() } : null,
    canEdit ? { label: "Добавить из CSV", icon: "up", run: () => grid.importCsv() } : null,
    { label: "Скачать CSV", icon: "download", run: () => grid.exportCsv() },
  ], { label: table.name || "Таблица" });
}

