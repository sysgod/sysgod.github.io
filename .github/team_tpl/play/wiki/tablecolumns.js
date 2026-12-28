// Columns of a table: the menu of a header and the window with the type and its settings. grid is the open table (tableview.js).
import { formDialog, line } from "./asks.js";
import { button, confirmDialog, icon, iconButton, make, openMenu, toast } from "./dom.js";
import { FORMULA_WORDS } from "./formula.js";
import { relativePath } from "./state.js";
import { chipClass, fitsType, numberText } from "./tablecells.js";
import { addColumn, changeColumn, CHOICE_TYPES, COLOURS, COLUMN_TYPES, deleteColumn, STATUS_GROUPS } from "./table.js";
import { createReader, plainValue, readRelation, readRollup, ROLLUPS, viewColumns, writeRelation } from "./tabledata.js";
import { actionList } from "./tablerules.js";

const COLOUR_WORDS = { gray: "Серый", brown: "Коричневый", orange: "Оранжевый", yellow: "Жёлтый", green: "Зелёный", blue: "Синий",
  purple: "Фиолетовый",
  pink: "Розовый", red: "Красный" };
const NUMBER_FORMS = { "": "Как написано", comma: "1 234,5", percent: "Проценты (0,5 = 50 %)", usd: "Доллары", eur: "Евро", rub: "Рубли",
  "bar 100": "Полоса до 100", "ring 100": "Кольцо до 100" };
const FORMULA_HELP = "prop(\"Цена\") * 2, if(prop(\"Готово\"), \"да\", \"нет\"), dateBetween(prop(\"Срок\"), now(), \"days\")";

export const selectOf = (label, pairs, value = "") => {
  const select = make("select", { "aria-label": label }, pairs.map(([key, text]) => make("option", { value: key, text })));
  select.value = value;
  return select;
};

export function columnMenu(grid, anchor, column) {
  const { table, view, canEdit } = grid;
  const sortBy = descending => grid.changeView({ sorts: [{ column: column.name, descending }] });
  const shown = viewColumns(table, view).map(entry => entry.name);
  const shift = step => {
    const names = [...shown];
    const at = names.indexOf(column.name);
    names.splice(at, 1);
    names.splice(at + step, 0, column.name);
    grid.changeView({ show: names });
  };
  const at = shown.indexOf(column.name);
  openMenu(anchor, [
    ...(table.isPlain ? [] : [
      { label: "По возрастанию", icon: "up", run: () => sortBy(false) }, { label: "По убыванию", icon: "down", run: () => sortBy(true) },
      { label: "Фильтр по колонке", icon: "filter", run: () => grid.filterDialog(column.name) },
      { label: "Группы по колонке", icon: "list", run: () => grid.changeView({ group: view.group === column.name ? "" : column.name }),
        isActive: view.group === column.name },
      canEdit && at > 0 ? { label: "Левее", icon: "chevron", run: () => shift(-1) } : null,
      canEdit && at < shown.length - 1 ? { label: "Правее", icon: "chevron", run: () => shift(1) } : null,
      canEdit && shown.length > 1 ? { label: "Скрыть в этом виде", icon: "eye", run: () => grid.changeView(view.show?.length
        ? { show: shown.filter(name => name !== column.name) } : { hide: [...(view.hide || []), column.name] }) } : null,
    ]),
    canEdit ? { label: table.isPlain ? "Переименовать" : "Название и тип", icon: "edit", run: () => columnDialog(grid, column) } : null,
    canEdit && !table.isPlain ? { label: "Дублировать колонку", icon: "copy", run: () => copyColumn(grid, column) } : null,
    canEdit ? { label: "Удалить колонку", icon: "trash", danger: true, run: async () => {
      if (await confirmDialog(`Удалить колонку «${column.name}»?`, "Значения колонки уйдут из таблицы. Прошлая версия останется в истории.",
        "Удалить", { danger: true })) {
        grid.attempt(raw => deleteColumn(raw, column.name));
      }
    } } : null,
  ], { label: column.name });
}

function copyColumn(grid, column) {
  let name = `${column.name} 2`;
  for (let number = 3; grid.table.columns.some(entry => entry.name === name); number++) {
    name = `${column.name} ${number}`;
  }
  const index = grid.table.columns.indexOf(column);
  const isValued = !["formula", "rollup", "button", "id"].includes(column.type);
  grid.attempt(raw => {
    const added = addColumn(raw, { ...column, name, at: undefined });
    return isValued ? grid.fillColumn(added, name, grid.table.rows.map(row => row.cells[index])) : added;
  });
}

// Options of a choice: name, colour, order. For a status every group has its own list.
function optionEditor(column, grid) {
  const colours = { ...column.colours };
  const groups = column.type === "status" ? STATUS_GROUPS.map((_, index) => [...(column.groups?.[index] || [])]) : [[...column.options]];
  const box = make("div", { class: "option-editor" });
  const renamed = [];
  const colourMenu = (anchor, option) => openMenu(anchor, [{ label: "Сама", run: () => paint(option, "") },
    ...COLOURS.map(colour => ({ label: COLOUR_WORDS[colour], swatch: `${colour}_bg`, isActive: colours[option] === colour,
      run: () => paint(option, colour) }))], { label: "Цвет" });
  const paint = (option, colour) => {
    colours[option] = colour;
    fill();
  };
  const optionLine = (list, option, index) => {
    const name = make("input", { value: option, "aria-label": "Вариант" });
    name.addEventListener("change", () => {
      const next = name.value.replace(/[,{}|;]/g, " ").trim();
      if (!next || groups.flat().includes(next)) {
        name.value = option;
        return;
      }
      list[index] = next;
      colours[next] = colours[option];
      renamed.push([option, next]);
      fill();
    });
    const look = { ...column, options: groups.flat(), colours };
    return make("div", { class: "option-line" }, make("button", { type: "button", class: `option-colour ${chipClass(option, look)}`,
      "aria-label": `Цвет: ${option}`,
      onclick: event => colourMenu(event.currentTarget, option) }), name, iconButton("up", "Выше", () => {
      if (index) {
        list.splice(index - 1, 2, list[index], list[index - 1]);
        fill();
      }
    }), iconButton("close", "Убрать", () => {
      list.splice(index, 1);
      fill();
    }));
  };
  const add = list => {
    const input = make("input", { "aria-label": "Новый вариант", placeholder: "Новый вариант" });
    const put = () => {
      const name = input.value.replace(/[,{}|;]/g, " ").trim();
      if (name && !groups.flat().includes(name)) {
        list.push(name);
        fill();
        box.querySelectorAll("input[aria-label='Новый вариант']")[groups.indexOf(list)].focus();
      }
    };
    input.addEventListener("change", put);
    input.addEventListener("keydown", event => {
      if (event.key === "Enter") {
        event.preventDefault();
        put();
      }
    });
    return make("div", { class: "option-line" }, icon("plus"), input);
  };
  function fill() {
    box.replaceChildren(...groups.flatMap((list, group) => [column.type === "status" ? make("strong", { text: STATUS_GROUPS[group] })
      : null,
      ...list.map((option, index) => optionLine(list, option, index)), add(list)]).filter(Boolean));
  }
  fill();
  return { element: box, read: () => {
    const typed = [...box.querySelectorAll("input[aria-label='Новый вариант']")];
    typed.forEach((input, index) => input.value.trim() && !groups[index].includes(input.value.trim()) && groups[index]
      .push(input.value.replace(/[,{}|;]/g, " ").trim()));
    return { options: groups.flat(), groups, colours, renamed, usedBy: grid };
  } };
}

function relationEditor(grid, column) {
  const goal = readRelation(column?.detail || "this");
  const tables = selectOf("Таблица", []);
  const pageButton = button(goal.path ? goal.path.split("/").pop() : "Эта страница", async () => {
    const page = await grid.options.pickPage("С какой страницы таблица?");
    if (page) {
      goal.path = page.path === grid.options.path ? "" : relativePath(grid.options.path, page.path);
      goal.full = page.path;
      pageButton.querySelector("span").textContent = page.title;
      await fill();
    }
  }, { class: "quiet", icon: "page" });
  const isOne = make("input", { type: "checkbox", checked: goal.isOne });
  const back = make("input", { value: goal.back, "aria-label": "Обратная колонка", placeholder: "Без обратной связи" });
  async function fill() {
    const found = goal.path ? await grid.tablesOf(goal.full || goal.path).catch(() => []) : grid.ownTables();
    tables.replaceChildren(...found.map(entry => make("option", { value: entry.name,
      text: entry.name === grid.table.name && !goal.path ? `${entry.name} (эта)` : entry.name })));
    tables.value = goal.name === "this" ? grid.table.name : goal.name;
    if (!tables.value && found.length) {
      tables.value = found[0].name;
    }
  }
  fill();
  return { element: make("div", { class: "form-lines" }, line("Страница", pageButton), line("Таблица", tables),
    make("label", { class: "choice" }, isOne, make("span", { text: "Только одна строка" })),
    line("Колонка с обратной связью", back, "Появится в той таблице и будет заполняться сама")),
  read: () => ({ detail: writeRelation({ path: goal.path, name: !goal.path && tables.value === grid.table.name ? "this" : tables.value,
    back: back.value.trim(),
    isOne: isOne.checked }), back: back.value.trim(), goal: { path: goal.path, full: goal.full, name: tables.value } }) };
}

function rollupEditor(grid, column) {
  const rule = readRollup(column?.detail || "");
  const relations = grid.table.columns.filter(entry => entry.type === "relation");
  const relation = selectOf("Связь", relations.map(entry => [entry.name, entry.name]), rule.relation || relations[0]?.name);
  const goal = selectOf("Колонка", []);
  const how = selectOf("Как считать", Object.entries(ROLLUPS), rule.how);
  const fill = () => {
    const chosen = relations.find(entry => entry.name === relation.value);
    const target = chosen && grid.read.targetOf(chosen).table;
    goal.replaceChildren(...(target ? target.columns.map(entry => make("option", { value: entry.name, text: entry.name })) : []));
    if (target?.columns.some(entry => entry.name === rule.column)) {
      goal.value = rule.column;
    }
  };
  relation.addEventListener("change", fill);
  fill();
  return { element: relations.length ? make("div", { class: "form-lines" }, line("Связь", relation), line("Колонка той таблицы", goal),
    line("Как считать", how))
    : make("p", { class: "soft", text: "Сначала добавьте колонку «Связь»" }),
    read: () => ({ detail: `${relation.value}; ${goal.value}; ${how.value}` }) };
}

function formulaEditor(grid, column) {
  const field = make("textarea", { rows: 4, "aria-label": "Формула", spellcheck: "false", class: "raw small" });
  field.value = column?.type === "formula" ? column.detail : "";
  const answer = make("p", { class: "soft", role: "status" });
  const insert = text => {
    field.setRangeText(text, field.selectionStart, field.selectionEnd, "end");
    field.focus();
    check();
  };
  const check = () => {
    const text = field.value.replace(/\s*\n\s*/g, " ").trim();
    if (!text) {
      answer.textContent = `Например: ${FORMULA_HELP}`;
      return;
    }
    const probe = { name: " проба", type: "formula", detail: text, options: [] };
    const table = { ...grid.table, columns: [...grid.table.columns, probe] };
    const row = grid.table.rows[0] || { at: 0, cells: grid.table.columns.map(() => "") };
    const value = plainValue(createReader(table, { related: grid.related, now: grid.place.now })(row, probe));
    answer.textContent = `Первая строка: ${Array.isArray(value) ? value.join(", ") : value ?? "пусто"}`;
  };
  field.addEventListener("input", check);
  check();
  const names = selectOf("Вставить колонку", [["", "Колонка…"], ...grid.table.columns.filter(entry => entry !== column)
    .map(entry => [entry.name, entry.name])]);
  names.addEventListener("change", () => {
    insert(`prop("${names.value}")`);
    names.value = "";
  });
  const words = selectOf("Вставить функцию", [["", "Функция…"], ...FORMULA_WORDS.map(word => [word, word])]);
  words.addEventListener("change", () => {
    insert(`${words.value}(`);
    words.value = "";
  });
  return { element: make("div", { class: "form-lines" }, line("Формула", field), make("div", { class: "date-pair" }, names, words), answer),
    read: () => ({ detail: field.value.replace(/\s*\n\s*/g, " ").trim() }) };
}

function numberEditor(column) {
  const known = column?.detail || "";
  const pairs = Object.hasOwn(NUMBER_FORMS, known) ? Object.entries(NUMBER_FORMS) : [...Object.entries(NUMBER_FORMS), [known, known]];
  const form = selectOf("Формат числа", pairs, known);
  const sample = make("small", { class: "soft" });
  const show = () => {
    sample.textContent = `Например: ${numberText(0.5, form.value)}`;
  };
  form.addEventListener("change", show);
  show();
  return { element: make("div", { class: "form-lines" }, line("Формат", form), sample), read: () => ({ detail: form.value }) };
}

function editorFor(grid, type, column) {
  const same = column?.type === type ? column : null;
  if (CHOICE_TYPES.includes(type)) {
    const base = { type, options: [...(column?.options || [])], colours: column?.colours || {}, groups: column?.groups };
    if (column && !CHOICE_TYPES.includes(column.type)) {
      base.options = grid.usedValues(column);
    }
    if (type === "status" && !base.groups) {
      base.groups = base.options.length ? [base.options, [], []] : [["Не начато"], ["Идёт"], ["Готово"]];
    }
    return optionEditor(base, grid);
  }
  if (type === "id") {
    const prefix = make("input", { value: same?.detail || "", "aria-label": "Буквы перед номером", placeholder: "Например BUG" });
    return { element: line("Буквы перед номером", prefix), read: () => ({ detail: prefix.value.trim() }) };
  }
  if (type === "button") {
    const actions = actionList(grid, same?.detail || "");
    return { element: actions.element, read: () => ({ detail: actions.read() }) };
  }
  const makers = { relation: relationEditor, rollup: rollupEditor, formula: formulaEditor };
  return makers[type] ? makers[type](grid, same) : type === "number" ? numberEditor(same) : { element: null, read: () => ({ detail: "" }) };
}

// The other side of a two-way relation gets its column, if it is not there yet.
async function addBack(grid, { goal, back }, name) {
  const detail = writeRelation({ path: goal.path ? relativePath(goal.full || grid.resolve(goal.path), grid.options.path) : "",
    name: grid.table.name, back: name, isOne: false });
  await grid.changeOther(goal.path ? goal.full || grid.resolve(goal.path) : grid.options.path, goal.name,
    (raw, table) => (table.columns.some(entry => entry.name.toLowerCase() === back.toLowerCase()) ? raw
      : addColumn(raw, { name: back, type: "relation", detail, options: [] })));
}

export function columnDialog(grid, column) {
  const { table } = grid;
  const name = make("input", { value: column ? column.name : "", "aria-label": "Название колонки", required: true });
  const type = selectOf("Тип", Object.entries(COLUMN_TYPES), column ? column.type : "text");
  const place = make("div", { class: "form-lines" });
  let editor = null;
  const refresh = () => {
    editor = editorFor(grid, type.value, column);
    place.replaceChildren(...[editor.element].filter(Boolean));
  };
  type.addEventListener("change", refresh);
  if (!table.isPlain) {
    refresh();
  }
  const save = async () => {
    if (table.isPlain) {
      return grid.attempt(raw => (column ? changeColumn(raw, column.name, { name: name.value.trim() })
        : addColumn(raw, { name: name.value.trim(), type: "text" })));
    }
    const extra = editor.read();
    const next = { name: name.value.trim(), type: type.value, options: [], groups: undefined, colours: {}, detail: "", ...extra };
    if (column && !["formula", "rollup", "button", "relation"].includes(next.type)) {
      const isBad = grid.usedValues(column).some(value => !fitsType(value, { ...next, options: [] }));
      if (isBad) {
        toast(`В колонке есть значения, которые не подходят к типу «${COLUMN_TYPES[next.type]}». Исправьте их сначала.`);
        return false;
      }
    }
    const isSaved = grid.attempt(raw => {
      let current = raw;
      if (column && extra.renamed?.length) {
        current = grid.renameOptions(current, column.name, extra.renamed);
      }
      return column ? changeColumn(current, column.name, next) : addColumn(current, next);
    });
    if (isSaved && next.type === "relation" && extra.back) {
      await addBack(grid, extra, next.name);
    }
    return isSaved;
  };
  formDialog(column ? "Колонка" : "Новая колонка", [line("Название", name), table.isPlain ? null : line("Тип", type), place]
    .filter(Boolean), "Сохранить", save);
}
