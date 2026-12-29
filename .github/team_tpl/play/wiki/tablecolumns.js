// Columns of a table: the menu of a header and the window with the type and its settings. grid is the open table (tableview.js).
import { fillEntries } from "./tableai.js";
import { formDialog, line } from "./asks.js";
import { button, confirmDialog, icon, iconButton, make, openDialog, openMenu, toast } from "./dom.js";
import { numberForm, settingsOf } from "./columnsettings.js";
import { formulaField } from "./formulaeditor.js";
import { relativePath } from "./state.js";
import { chipClass, COLOUR_WORDS, fitsType, openSource } from "./tablecells.js";
import { addColumn, changeColumn, CHOICE_TYPES, COLOURS, COLUMN_TYPES, deleteColumn, setAbout, STATUS_GROUPS,
  translateCell } from "./table.js";
import { readRelation, readRollup, ROLLUPS, rollupsFor, viewColumns, writeRelation } from "./tabledata.js";
import { fitColumn } from "./tablebody.js";
import { stepsPlace } from "./tablerules.js";
import { actionList } from "./tablesteps.js";


export const selectOf = (label, pairs, value = "") => {
  const select = make("select", { "aria-label": label }, pairs.map(([key, text]) => make("option", { value: key, text })));
  select.value = value;
  return select;
};

export function columnMenu(grid, anchor, column) {
  const { table, view } = grid;
  const canEdit = table.isPlain ? grid.canEdit : grid.canShape;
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
    ...fillEntries(grid, column),
    column.about?.synced ? { label: "Откуда строки", icon: "sync", role: "source-info", run: () => openSource(column) } : null,
    column.about?.note ? { label: column.about.note, icon: "bulb", run: () => {} } : null,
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
    canEdit && !table.isPlain && view.kind === "table" ? { label: view.freeze === column.name ? "Открепить колонки"
      : "Закрепить до этой колонки", icon: "lock",
      run: () => grid.changeView({ freeze: view.freeze === column.name ? "" : column.name }) } : null,
    canEdit && !table.isPlain ? { label: column.about?.wrap ? "Не переносить текст" : "Переносить текст", icon: "text",
      run: () => grid.attempt(raw => setAbout(raw, column.name, { wrap: !column.about?.wrap })) } : null,
    canEdit && !table.isPlain && view.kind === "table" ? { label: "По ширине содержимого", icon: "columns", run: () => fitColumn(grid,
      column) } : null,
    canEdit ? { label: table.isPlain ? "Переименовать" : "Название и тип", icon: "edit", run: () => columnDialog(grid, column) } : null,
    canEdit && !table.isPlain ? { label: "Дублировать колонку", icon: "copy", run: () => copyColumn(grid, column) } : null,
    canEdit && !table.isPlain && at > 0 ? { label: "Новая колонка левее", icon: "plus", run: () => columnDialog(grid, null, column.name) }
      : null,
    canEdit && !table.isPlain ? { label: "Новая колонка правее", icon: "plus", run: () => columnDialog(grid, null,
      table.columns[table.columns.indexOf(column) + 1]?.name) } : null,
    canEdit && column !== table.columns[0] ? { label: "Удалить колонку", icon: "trash", danger: true, run: () => {
      dropColumn(grid, column);
    } } : null,
  ], { label: column.name });
}

// A deleted column lies in the basket of the table with its values: nothing is lost by a wrong tap. A plain table has no basket.
export function dropColumn(grid, column) {
  if (column === grid.table.columns[0]) {
    toast("Первая колонка это название строки, её можно только переименовать");
    return;
  }
  if (grid.table.isPlain) {
    grid.attempt(raw => deleteColumn(raw, column.name));
    return;
  }
  if (grid.attempt(raw => setAbout(raw, column.name, { deleted: true }))) {
    toast(`Колонка «${column.name}» в корзине базы`, { label: "Вернуть", run: () => grid.attempt(raw => setAbout(raw, column.name,
      { deleted: false })) });
  }
}

export function copyColumn(grid, column) {
  const base = column.name.replace(/ \d+$/, "");
  let name = `${base} 2`;
  for (let number = 3; grid.table.columns.some(entry => entry.name === name); number++) {
    name = `${base} ${number}`;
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
    }), index < list.length - 1 ? iconButton("down", "Ниже", () => {
      list.splice(index, 2, list[index + 1], list[index]);
      fill();
    }) : null, iconButton("close", "Убрать", () => {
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
  return { element: box, choices: () => groups.flat(), read: () => {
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
  const fillWays = () => {
    const chosen = grid.read.targetOf(relations.find(entry => entry.name === relation.value) || relations[0]).table;
    const target = chosen?.columns.find(entry => entry.name === goal.value);
    const known = how.value || rule.how;
    how.replaceChildren(...(target ? rollupsFor(target) : Object.entries(ROLLUPS)).map(([key, text]) => make("option", { value: key,
      text })));
    how.value = known;
    how.value = how.value || "show";
  };
  goal.addEventListener("change", fillWays);
  const fill = () => {
    const chosen = relations.find(entry => entry.name === relation.value);
    const target = chosen && grid.read.targetOf(chosen).table;
    goal.replaceChildren(...(target ? target.columns.map(entry => make("option", { value: entry.name, text: entry.name })) : []));
    if (target?.columns.some(entry => entry.name === rule.column)) {
      goal.value = rule.column;
    }
    if (relations.length) {
      fillWays();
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
  const field = formulaField(grid, { value: column?.type === "formula" ? column.detail : "", column });
  return { element: field.element, read: () => ({ detail: field.read() }) };
}

function numberEditor(column) {
  const form = numberForm(column?.detail || "");
  return { element: form.element, read: () => ({ detail: form.read() }) };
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
    const actions = actionList(stepsPlace(grid, { isButton: true }), same?.detail || "");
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

// before: a new column stands in front of this one.
const TYPE_WORDS = ["default", "look", "day", "clock", "zone", "one", "notify", "short", "fields", "pick", "format", "fill", "when",
  "docs"];
export function columnDialog(grid, column, before) {
  const { table } = grid;
  const name = make("input", { value: column ? column.name : "", "aria-label": "Название колонки", required: true });
  const type = selectOf("Тип", Object.entries(COLUMN_TYPES), column ? column.type : "text");
  const place = make("div", { class: "form-lines" });
  let editor = null;
  let settings = null;
  const refresh = () => {
    editor = editorFor(grid, type.value, column);
    settings = settingsOf(grid, column, type.value, () => editor.choices?.() || []);
    place.replaceChildren(...[editor.element, settings.element].filter(Boolean));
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
    const about = { ...Object.fromEntries(TYPE_WORDS.map(word => [word, ""])), ...settings.read() };
    const next = { name: name.value.trim(), type: type.value, options: [], groups: undefined, colours: {}, detail: "", ...extra };
    if (column && !["formula", "rollup", "button", "relation"].includes(next.type)) {
      const cells = table.rows.map(row => row.cells[table.columns.indexOf(column)]).filter(Boolean);
      const lost = next.type === column.type ? grid.usedValues(column).filter(value => !fitsType(value, { ...next, options: [] }))
        : cells.filter(cell => translateCell(cell, column, next) === null);
      if (lost.length) {
        toast(`К типу «${COLUMN_TYPES[next.type]}» не подходит: ${[...new Set(lost)].slice(0, 3).join(", ")}. Исправьте сначала.`);
        return false;
      }
    }
    const isSaved = grid.attempt(raw => {
      let current = raw;
      if (column && extra.renamed?.length) {
        current = grid.renameOptions(current, column.name, extra.renamed);
      }
      current = column ? changeColumn(current, column.name, next) : addColumn(current, next, before);
      return setAbout(current, next.name, about);
    });
    if (isSaved && next.type === "relation" && extra.back) {
      await addBack(grid, extra, next.name);
    }
    return isSaved;
  };
  formDialog(column ? "Колонка" : "Новая колонка", [line("Название", name), table.isPlain ? null : line("Тип", type), place]
    .filter(Boolean), "Сохранить", save, column && !table.isPlain && column !== table.columns[0] ? { extra: button("Удалить", event => {
    event.currentTarget.closest("dialog").close();
    dropColumn(grid, column);
  }, { class: "quiet is-danger" }) } : {});
}

// The basket of columns: they keep their values until somebody erases them.
export function columnBasket(grid) {
  const box = make("div", { class: "column-list" });
  const fill = () => {
    const columns = grid.fresh().columns.filter(column => column.isDeleted);
    box.replaceChildren(...(columns.length ? columns.map(column => make("div", { class: "option-line" }, make("b", { text: column.name }),
      make("small", { class: "soft", text: COLUMN_TYPES[column.type] }), button("Вернуть", () => {
        grid.attempt(raw => setAbout(raw, column.name, { deleted: false }));
        fill();
      }, { class: "quiet small" }), button("Стереть", async () => {
        if (await confirmDialog(`Стереть колонку «${column.name}»?`,
          "Её значения уйдут из таблицы насовсем. Останется только прошлая версия страницы.",
          "Стереть", { danger: true })) {
          grid.attempt(raw => deleteColumn(raw, column.name));
          fill();
        }
      }, { class: "quiet small is-danger" }))) : [make("p", { class: "soft", text: "Корзина пуста" })]));
  };
  fill();
  openDialog("Корзина колонок", make("div", { class: "dialog-body" }, box));
}
