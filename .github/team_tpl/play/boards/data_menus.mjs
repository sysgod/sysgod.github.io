// The windows that set a view of data up: fields and their options, the filter, the order, groups, totals, columns, days, milestones.
// Every change goes at once and is seen by everybody; a window stays open and shows the new state. place = data_place.mjs.
import { cellField, cellsOf, newKey } from "./shared/cells.mjs";
import { DAY_WIDTHS, SCALE_NAMES } from "./shared/view_timeline.mjs";
import { FORMULA_WORDS, readFormula, toKeys, toNames } from "./shared/formula.mjs";
import { PALETTE } from "./shared/names.mjs";
import { FIELD_KINDS, NAME, newField, newOption, nameOfRecord, OPTION_COLORS, readSet, RECORD_LIMITS, textOfValue, valueOf, VIEW_KINDS,
  withoutCells } from "./shared/records.mjs";
import { calcsFor, CALCS, familyOf, fieldOf, filtersOf, groupsOf, NO_VALUE, sortsOf, TESTS } from "./shared/records_query.mjs";
import { groupKey } from "./shared/view_table.mjs";
import { chooser, formLine, swatchOf } from "./data_dom.mjs";
import { confirmDialog, element, iconButton, openDialog, openMenu, toast } from "./dom.mjs";
import { dragOrder } from "./drag_order.mjs";
import { icon } from "./icons.mjs";

const KIND_NOTE = { formula: "считает сама", depends: "что нужно сделать раньше", updates: "что нового, с автором и временем" };
const middleOf = (list, index, step) => {
  const others = list.filter((_, place) => place !== index);
  const at = index + step;
  const [before, after] = [others[at - 1]?.order, others[at]?.order];
  return before === undefined ? (after ?? 1) - 1 : after === undefined ? before + 1 : (before + after) / 2;
};

const editSet = (place, set) => place.store.edit([{ id: place.data.set.id, set }]);
// Who only looks at a board sets the view up for themselves, whoever changes it, for all.
const editView = (place, set) => place.setLook(set);

// A window that follows the board: filled again when anything changes, but never under a hand that types.
export function dataWindow(place, title, build, options = {}) {
  const box = element("div", { class: "datawindow stack" });
  const stop = new AbortController();
  const fill = () => {
    const focused = document.activeElement;
    if (box.contains(focused) && focused.matches("input:not([type=checkbox]):not([type=color]), textarea")) {
      return;
    }
    const mark = box.contains(focused) ? focused.dataset.keep : "";
    box.replaceChildren(...build(fill).flat().filter(Boolean));
    if (mark) {
      box.querySelector(`[data-keep="${mark}"]`)?.focus({ preventScroll: true });
    }
  };
  place.store.addEventListener("objects", fill, { signal: stop.signal });
  const close = openDialog(title, box, { ...options, onClose: () => stop.abort() });
  fill();
  return () => {
    stop.abort();
    close();
  };
}

const keep = (input, save) => {
  input.addEventListener("change", () => save(input.value));
  input.addEventListener("keydown", event => event.key === "Enter" && input.blur());
  return input;
};
const words = (label, value, save, more = {}) => keep(element("input", { type: "text", value: value ?? "", "aria-label": label,
  maxlength: 200,
  ...more }), save);

export function colorPick(anchor, current, run) {
  const close = openMenu(anchor, [element("div", { class: "swatches", role: "group", "aria-label": "Цвет" },
    Object.entries(PALETTE).filter(([name]) => !["white", "black"].includes(name)).map(([name, { label, fill }]) => element("button", {
      type: "button", class: "swatch", title: label, "aria-label": label, "data-color": name, "aria-pressed": String(name === current),
      style: `--swatch: ${fill}`, onclick: () => {
        close();
        run(name);
      } })))]);
}

const colorButton = (label, color, run, more = {}) => element("button", { type: "button", class: "tool", title: label, "aria-label": label,
  onclick: event => colorPick(event.currentTarget, color, run), ...more }, swatchOf(color));

// ---------------------------------------------------------------- fields

export function addField(place, anchor) {
  const { set } = place.data;
  if (readSet(set).fields.length >= RECORD_LIMITS.fields) {
    toast(`В таблице не больше ${RECORD_LIMITS.fields} полей`, { isBad: true });
    return;
  }
  openMenu(anchor, Object.entries(FIELD_KINDS).map(([kind, label]) => ({ name: `kind_${kind}`, label, hint: KIND_NOTE[kind] || "",
    run: () => {
    const { key, set: cells } = newField(place.data.set, { title: label, kind });
    editSet(place, cells);
    place.showField(key);
    fieldWindow(place, key, { isNew: true });
  } })), { className: "kindmenu" });
}

function moveField(place, key, step) {
  const { fields } = readSet(place.data.set);
  const index = fields.findIndex(field => field.key === key);
  editSet(place, { [cellField(key, "order")]: middleOf(fields.map(field => ({ order: field.order ?? 0 })), index, step) });
}

export function removeField(place, key) {
  const { set, records } = place.data;
  const field = readSet(set).byKey.get(key);
  const used = records.filter(record => textOfValue(valueOf(record, field, set), field, set)).length;
  const run = () => {
    editSet(place, withoutCells(set, key, ...field.options.map(option => option.key), ...readSet(set).rules.filter(rule => rule.f === key)
      .map(rule => rule.key)));
    const step = place.store.undoSteps.at(-1);
    toast(`Поле «${field.title}» убрано`, { action: "Вернуть", onAction: () => place.store.undoOnly(step) });
  };
  if (used) {
    confirmDialog(`Убрать поле «${field.title}»?`, `Оно заполнено в ${used} из ${records.length} строк и пропадёт во всех видах этой`
      + " таблицы. Сразу после этого его можно вернуть.", "Убрать", run);
  } else {
    run();
  }
}

export function fieldMenu(place, anchor, key) {
  const { set, view } = place.data;
  const field = fieldOf(set, key);
  if (!place.canEdit) {
    openMenu(anchor, [element("p", { class: "muted" }, `${field.title}: ${field.kind === "name" ? "название строки" : FIELD_KINDS[field.kind]}`)]);
    return;
  }
  const { fields } = readSet(set);
  const index = fields.findIndex(entry => entry.key === key);
  const isName = key === NAME;
  const sort = way => () => editView(place, { ...withoutCells(view, ...sortsOf(view).map(entry => entry.key)),
    ...sortCells(key, way, 0) });
  openMenu(anchor, [
    { name: "field_setup", icon: "edit", label: "Название и настройки", run: () => fieldWindow(place, key) },
    { name: "field_up", icon: "up", label: "Порядок: от меньшего", run: sort("up") },
    { name: "field_down", icon: "down", label: "Порядок: от большего", run: sort("down") },
    { name: "field_filter", icon: "search", label: "Отобрать по этому полю", run: () => filterWindow(place, key) },
    isName ? null : { name: "field_group", icon: "group", label: view.groupBy === key ? "Без групп" : "Группы по этому полю",
      run: () => editView(place, { groupBy: view.groupBy === key ? null : key }) },
    { name: "field_calc", icon: "table", label: "Итог столбца", run: () => calcMenu(place, anchor, key) },
    index > 0 ? { name: "field_left", icon: "back", label: "Передвинуть влево", run: () => moveField(place, key, -1) } : null,
    !isName && index < fields.length - 1 ? { name: "field_right", icon: "next", label: "Передвинуть вправо",
      run: () => moveField(place, key, 1) } : null,
    isName ? null : { name: "field_hide", icon: "minus", label: "Скрыть здесь", run: () => {
      editView(place, { [cellField(key, "hide")]: 1 });
      toast(`Поле «${field.title}» скрыто в этом виде`, { action: "Показать", onAction: () => editView(place,
        { [cellField(key, "hide")]: null }) });
    } },
    isName ? null : { name: "field_remove", icon: "trash", label: "Убрать поле", isBad: true, run: () => removeField(place, key) },
  ]);
}

export function calcMenu(place, anchor, key) {
  const { set, view } = place.data;
  const current = cellsOf(view).get(key)?.calc || "";
  const put = name => () => editView(place, { [cellField(key, "calc")]: name || null });
  openMenu(anchor, [...calcsFor(fieldOf(set, key)).map(name => ({ name: `calc_${name}`, icon: current === name ? "check" : "",
    label: CALCS[name], run: put(name) })), current ? { name: "calc_none", icon: "close", label: "Без итога", run: put("") } : null]);
}

// All fields of the table: what is seen in this view, the order, a new one.
export function fieldsWindow(place) {
  const isCards = () => !["table"].includes(place.view.view);
  const close = dataWindow(place, "Поля", () => {
    const { set, view } = place.data;
    const { fields } = readSet(set);
    const flag = isCards() ? "card" : "hide";
    const list = element("div", { class: "orderlist" }, fields.map(field => {
      const isOn = isCards() ? !!cellsOf(view).get(field.key)?.card : !cellsOf(view).get(field.key)?.hide;
      const box = element("input", { type: "checkbox", checked: isOn, "aria-label": `Показывать поле ${field.title}`,
        "data-keep": field.key,
        onchange: () => editView(place, { [cellField(field.key, flag)]: isCards() === box.checked ? 1 : null,
          ...(isCards() ? { cardLook: "rich" } : {}) }) });
      return element("div", { class: "orderrow", "data-order": field.key }, place.canEdit ? element("button", { type: "button",
        class: "grip", "aria-label": `Передвинуть ${field.title}` }, "⠿") : null, element("label", { class: "check" }, box,
      element("span", {}, field.title, element("small", { class: "muted" }, ` ${FIELD_KINDS[field.kind]}`))),
      iconButton("edit", `Настроить поле ${field.title}`, () => {
        close();
        fieldWindow(place, field.key);
      }, { "data-setup": field.key }));
    }));
    if (place.canEdit) {
      dragOrder(list, { grip: ".grip", item: ".orderrow", onDrop: (moved, _, target, side) => {
        const rest = fields.filter(field => field.key !== moved);
        const at = rest.findIndex(field => field.key === target.dataset.order) + (side === "after" ? 1 : 0);
        const [before, after] = [rest[at - 1]?.order, rest[at]?.order];
        editSet(place, { [cellField(moved, "order")]: before === undefined ? (after ?? 1) - 1 : after === undefined ? before + 1
          : (before + after) / 2 });
      } });
    }
    return [element("p", { class: "muted" }, isCards() ? "Отмеченные поля видны на карточках этого вида"
      : "Отмеченные поля видны в этом виде"),
      list, element("button", { type: "button", class: "ghost", "data-action": "field-add", onclick: event => addField(place,
        event.currentTarget) }, icon("plus", 18), "Поле")];
  });
  return close;
}

const UNITS = [["", "Просто число"], ["percent", "Проценты"], ["money", "Деньги, $"]];

export function fieldWindow(place, key, { isNew = false } = {}) {
  const close = dataWindow(place, isNew ? "Новое поле" : "Поле", () => {
    const { set } = place.data;
    const field = fieldOf(set, key);
    if (!field) {
      return [element("p", { class: "empty" }, "Поле убрали")];
    }
    const put = (name, value) => editSet(place, { [cellField(key, name)]: value === "" || value === undefined ? null : value });
    const title = words("Название поля", field.title, value => value.trim() && put("title", value.trim()), { autofocus: true });
    if (field.kind === "name") {
      return [formLine("Название", title)];
    }
    const kinds = chooser("Вид поля", Object.entries(FIELD_KINDS), field.kind, kind => put("kind", kind), { "data-keep": "kind" });
    const isNumber = field.kind === "number" || field.kind === "formula";
    return [formLine("Название", title), formLine("Вид", kinds),
      field.kind === "select" || field.kind === "multi" ? optionList(place, field) : null,
      field.kind === "formula" ? formulaBox(place, field, put) : null, ...(isNumber ? numberLines(field, put) : []),
      isNumber || field.kind === "date" ? ruleList(place, field) : null];
  }, { onClose: () => {} });
  return close;
}

function numberLines(field, put) {
  const amount = (label, name) => words(label, field[name], value => put(name, value.trim() === "" ? "" : Number(value.replace(",", "."))
    || 0), { inputmode: "decimal", placeholder: "само" });
  const own = !["", "percent", "money"].includes(field.unit || "");
  return [formLine("Чего", [chooser("Единица", [...UNITS, ["own", "Своё слово"]], own ? "own" : field.unit || "", value => put("unit",
    value === "own" ? "шт" : value), { "data-keep": "unit" }), own ? words("Своё слово", field.unit, value => put("unit",
    value.trim())) : null]),
  formLine("Знаков после запятой", chooser("Знаков после запятой", [["", "Сколько есть"], ["0", "0"], ["1", "1"], ["2", "2"], ["3", "3"]],
    field.digits === undefined ? "" : String(field.digits), value => put("digits", value === "" ? "" : Number(value)),
    { "data-keep": "digits" })),
  formLine("Показ", [chooser("Показ", [["", "Числом"], ["bar", "Полоской"]], field.look || "", value => put("look", value),
    { "data-keep": "look" }), field.look === "bar" ? colorButton("Цвет полоски", field.tint || "blue", color => put("tint", color))
      : null]),
  field.look === "bar" ? formLine("Полоска от и до", [amount("Меньшее", "min"), amount("Большее", "max")]) : null];
}

function optionList(place, field) {
  const { options } = field;
  const edit = (key, name, value) => editSet(place, { [cellField(key, name)]: value });
  const list = element("div", { class: "orderlist" }, options.map((option, index) => element("div", { class: "orderrow",
    "data-order": option.key }, element("button", { type: "button", class: "grip", "aria-label": `Передвинуть ${option.title}` }, "⠿"),
  colorButton(`Цвет: ${option.title}`, option.color, color => edit(option.key, "color", color)),
  words(`Вариант ${index + 1}`, option.title, value => value.trim() && edit(option.key, "title", value.trim())),
  iconButton("trash", `Убрать вариант ${option.title}`, () => removeOption(place, option)))));
  dragOrder(list, { grip: ".grip", item: ".orderrow", onDrop: (moved, _, target, side) => orderOption(place, field, moved,
    target.dataset.order,
    side === "after") });
  const fresh = element("input", { type: "text", placeholder: "Новый вариант и Enter", "aria-label": "Новый вариант", maxlength: 200,
    onkeydown: event => {
      if (event.key === "Enter" && fresh.value.trim()) {
        event.preventDefault();
        if (options.length >= RECORD_LIMITS.options) {
          toast(`Не больше ${RECORD_LIMITS.options} вариантов`, { isBad: true });
          return;
        }
        const title = fresh.value.trim();
        fresh.value = "";
        fresh.blur();
        editSet(place, newOption(place.data.set, field.key, { title }).set);
        document.querySelector(".datawindow [aria-label='Новый вариант']")?.focus();
      }
    } });
  return element("div", { class: "optionlist" }, element("b", {}, "Варианты"), list, fresh);
}

export function orderOption(place, field, moved, target, isAfter) {
  const rest = field.options.filter(option => option.key !== moved);
  const at = rest.findIndex(option => option.key === target) + (isAfter ? 1 : 0);
  const [before, after] = [rest[at - 1]?.order, rest[at]?.order];
  editSet(place, { [cellField(moved, "order")]: before === undefined ? (after ?? 1) - 1 : after === undefined ? before + 1
    : (before + after) / 2 });
}

export function removeOption(place, option) {
  const { set, records } = place.data;
  const used = records.filter(record => Object.entries(record).some(([field, value]) => field.startsWith("cell.") && (value === option.key
    || field.endsWith(`.${option.key}`)))).length;
  const run = () => {
    editSet(place, withoutCells(set, option.key));
    const step = place.store.undoSteps.at(-1);
    toast(`«${option.title}» убрано`, { action: "Вернуть", onAction: () => place.store.undoOnly(step) });
  };
  if (used) {
    confirmDialog(`Убрать «${option.title}»?`, `Это значение стоит в строках: ${used}. Строки останутся, но без значения.`, "Убрать", run);
  } else {
    run();
  }
}

function formulaBox(place, field, put) {
  const { set, records } = place.data;
  const { fields, name } = readSet(set);
  const others = [{ key: NAME, title: name }, ...fields.filter(entry => entry.key !== field.key)];
  const area = element("textarea", { rows: 2, class: "formula", "aria-label": "Формула", maxlength: 1000, spellcheck: "false",
    placeholder: "{Цена} * {Число}", value: field.formula ? toNames(String(field.formula), others) : "" });
  const answer = element("p", { class: "muted", role: "status" });
  const tell = () => {
    try {
      const keys = toKeys(area.value, others);
      if (!area.value.trim()) {
        answer.textContent = `Знаки: + - * / % ^ & = < >. Слова: ${FORMULA_WORDS}. Части слова разделяет «;»`;
        return null;
      }
      readFormula(keys);
      const [sample] = records;
      const shown = sample ? textOfValue(valueOf(sample, { ...field, formula: keys }, set), field, set) : "";
      answer.textContent = sample ? `«${nameOfRecord(sample)}»: ${shown || "пусто"}` : "Формула понятна";
      answer.className = "muted";
      return keys;
    } catch (error) {
      answer.textContent = error.message;
      answer.className = "problem";
      return null;
    }
  };
  area.addEventListener("input", tell);
  area.addEventListener("change", () => {
    const keys = tell();
    if (keys) {
      put("formula", keys);
    } else if (!area.value.trim()) {
      put("formula", "");
    }
  });
  tell();
  return element("div", { class: "stack" }, element("b", {}, "Формула"), area, element("div", { class: "chips" },
    others.map(entry => element("button", { type: "button", class: "chip", "data-insert": entry.title, onpointerdown: event => {
      event.preventDefault();
      area.focus();
      area.setRangeText(`{${entry.title}}`, area.selectionStart, area.selectionEnd, "end");
      tell();
    } }, entry.title))), answer);
}

// ---------------------------------------------------------------- one condition: used by the filter and by the rules of colour

function conditionLine(place, field, rule, put, remove, more = []) {
  const { set } = place.data;
  const tests = TESTS[familyOf(field, field.kind === "formula" ? 1 : "")];
  const change = (name, value) => put({ [name]: value });
  const isBare = NO_VALUE.includes(rule.test);
  const isChoice = ["select", "multi", "person"].includes(field.kind);
  const chosen = String(rule.value ?? "").split("\n").filter(Boolean);
  const people = field.kind === "person" ? place.data.records.flatMap(record => valueOf(record, field, set)) : [];
  const list = field.kind === "person" ? [...new Map(people.map(person => [person.id, { key: person.id, title: person.name }])).values()]
    : field.options || [];
  const value = isBare ? null : isChoice ? element("button", { type: "button", class: "ghost small", "data-keep": `value_${rule.key}`,
    "data-condition": "value", onclick: event => {
      const anchor = event.currentTarget;
      const node = element("div", { class: "datalist" });
      const fill = () => node.replaceChildren(...list.map(option => element("button", { type: "button", class: "menuitem",
        "data-choice": option.key, onclick: () => {
          const index = chosen.indexOf(option.key);
          index < 0 ? chosen.push(option.key) : chosen.splice(index, 1);
          change("value", chosen.join("\n"));
          fill();
        } }, chosen.includes(option.key) ? icon("check", 18) : element("i"), option.color ? swatchOf(option.color) : null,
      element("span", {}, String(option.title)))));
      fill();
      openMenu(anchor, [node], { className: "datamenu" });
    } }, chosen.map(entry => list.find(option => option.key === entry)?.title || "?").join(", ") || "выбрать")
    : keep(element("input", { type: field.kind === "date" ? "date" : "text", value: rule.value ?? "", "aria-label": "Значение",
      "data-condition": "value", ...(familyOf(field, 1) === "number" ? { inputmode: "decimal" } : {}) }), text => change("value", text));
  return element("div", { class: "condition" }, ...more, chooser("Условие", Object.entries(tests), rule.test, test => change("test", test),
    { "data-keep": `test_${rule.key}`, "data-condition": "test" }), value, rule.test === "between" ? words("До", rule.until,
    text => change("until", text), { inputmode: "decimal" }) : null, iconButton("close", "Убрать условие", remove));
}

const cellsFor = (key, values) => Object.fromEntries(Object.entries(values).map(([name, value]) => [cellField(key, name), value]));

function ruleList(place, field) {
  const { set } = place.data;
  const rules = readSet(set).rules.filter(rule => rule.f === field.key);
  const [firstTest] = field.kind === "date" ? ["past"] : ["more"];
  return element("div", { class: "stack" }, element("b", {}, "Цвет по правилам"), rules.map(rule => conditionLine(place, field, rule,
    values => editSet(place, cellsFor(rule.key, values)), () => editSet(place, withoutCells(set, rule.key)),
    [colorButton("Цвет правила", rule.color || "red", color => editSet(place, { [cellField(rule.key, "color")]: color }))])),
  element("button", { type: "button", class: "ghost small", "data-action": "rule-add", onclick: () => editSet(place, cellsFor(newKey("w"),
    { f: field.key, test: firstTest, value: field.kind === "date" ? "" : "0", color: rules.length ? "green" : "red",
      order: readSet(set).rules.length })) }, icon("plus", 16), "Правило"),
  rules.length > 1 ? element("p", { class: "muted" }, "Действует первое подходящее правило") : null);
}

// ---------------------------------------------------------------- filter, order, groups

export function filterWindow(place, startWith = "") {
  const add = (key, group) => {
    const { set, view } = place.data;
    const field = fieldOf(set, key);
    const [test] = Object.keys(TESTS[familyOf(field, field.kind === "formula" ? 1 : "")]);
    editView(place, cellsFor(newKey("f"), { f: key, test, value: "", order: filtersOf(view).length, grp: group }));
  };
  if (startWith && !filtersOf(place.view).some(filter => filter.f === startWith)) {
    add(startWith, filtersOf(place.view)[0]?.grp ?? 0);
  }
  return dataWindow(place, "Отбор строк", () => {
    const { set, view, shown, records } = place.data;
    const fields = [fieldOf(set, NAME), ...readSet(set).fields];
    const filters = filtersOf(view);
    const groups = [...new Set(filters.map(filter => filter.grp ?? 0))].sort((first, second) => first - second);
    const adder = (label, group, name) => element("button", { type: "button", class: "ghost small", "data-action": name, onclick: event =>
      openMenu(event.currentTarget, fields.map(field => ({ name: `by_${field.key}`, label: field.title, run: () => add(field.key,
        group) }))) },
    icon("plus", 16), label);
    return [element("p", { class: "muted", role: "status" }, filters.length
      ? `Видно ${shown.length} из ${records.length} строк. ${place.canEdit ? "Отбор видят все,"
      + " кто открыл этот вид" : "Отбор видите только вы"}` : "Показаны все строки. Отбор меняет только этот вид, строки остаются"),
    ...groups.flatMap((group, index) => [index ? element("b", { class: "orword" }, "или") : null, element("div", { class: "condgroup",
      "data-group": group },
      filters.filter(filter => (filter.grp ?? 0) === group).map(filter => {
        const field = fieldOf(set, filter.f);
        const remove = () => editView(place, withoutCells(place.view, filter.key));
        return field ? conditionLine(place, field, filter, values => editView(place, cellsFor(filter.key, values)), remove,
          [element("b", { class: "condname" }, field.title)]) : element("div", { class: "condition" }, element("span", { class: "muted" },
          "Поле убрали"), iconButton("close", "Убрать условие", remove));
      }), adder("И ещё условие", group, "filter-and"))]),
    element("div", { class: "actions" }, adder(filters.length ? "Или другое" : "Условие", (groups.at(-1) ?? -1) + 1, "filter-add"),
      filters.length ? element("button", { type: "button", class: "ghost small", "data-action": "filter-clear",
        onclick: () => editView(place,
        withoutCells(place.view, ...filters.map(filter => filter.key))) }, "Показать все строки") : null)];
  });
}

const sortCells = (field, way, order) => cellsFor(newKey("s"), { f: field, way, order });

export function sortWindow(place) {
  return dataWindow(place, "Порядок строк", () => {
    const { set, view } = place.data;
    const fields = [fieldOf(set, NAME), ...readSet(set).fields];
    const sorts = sortsOf(view);
    return [sorts.length ? null : element("p", { class: "muted" }, "Сейчас порядок задан рукой: строки можно перетаскивать"),
      ...sorts.map((sort, index) => element("div", { class: "condition" }, element("span", { class: "muted" }, index ? "затем" : "сначала"),
        chooser("Поле", fields.map(field => [field.key, field.title]), sort.f, value => editView(place, { [cellField(sort.key,
          "f")]: value }),
          { "data-keep": `sort_${sort.key}` }), chooser("Направление", [["up", "от меньшего"], ["down", "от большего"]], sort.way || "up",
          way => editView(place, { [cellField(sort.key, "way")]: way }), { "data-keep": `way_${sort.key}`, "data-sort": "way" }),
        iconButton("close", "Убрать", () => editView(place, withoutCells(place.view, sort.key))))),
      element("button", { type: "button", class: "ghost small", "data-action": "sort-add", onclick: event => openMenu(event.currentTarget,
        fields.filter(field => !sorts.some(sort => sort.f === field.key)).map(field => ({ name: `by_${field.key}`, label: field.title,
          run: () => editView(place, sortCells(field.key, "up", sorts.length)) }))) }, icon("plus", 16), "Поле")];
  });
}

const optional = (fields, label = "Нет") => [["", label], ...fields.map(field => [field.key, field.title])];

// What the view stands on: groups, columns, lanes, days, colour, the curve.
export function lookWindow(place) {
  return dataWindow(place, "Вид", () => {
    const { set, view } = place.data;
    const { fields, stages } = readSet(set);
    const of = (...kinds) => fields.filter(field => kinds.includes(field.kind));
    const choice = (label, name, list, { empty = "Нет", note = "" } = {}) => formLine(label, [chooser(label, optional(list, empty),
      view[name] || "", value => editView(place, { [name]: value || null }), { "data-keep": name, "data-look": name }),
    note ? element("small", { class: "muted" }, note) : null]);
    const cross = of("select", "multi", "person", "check");
    const { view: kind } = view;
    const lines = {
      table: () => [choice("Группы", "groupBy", fields.filter(field => !["updates", "files", "depends"].includes(field.kind)))],
      kanban: () => [choice("Столбцы", "columnBy", cross, { empty: "Первый выбор" }), choice("Дорожки", "laneBy", cross),
        choice("Нагрузка", "loadBy", of("number", "formula"), { note: "Сумма над столбцом. Сколько помещается, задают в меню столбца" })],
      matrix: () => [choice("Столбцы", "columnBy", cross, { empty: "Первый выбор" }), choice("Строки", "laneBy", cross,
        { empty: "Второй выбор" })],
      journey: () => [choice("Шаги", "columnBy", cross, { empty: "Первый выбор" }), choice("Полосы", "laneBy", cross,
        { empty: "Второй выбор" }), choice("Кривая по числу", "moodBy", of("number", "formula")),
      formLine("Цвет", chooser("Цвет пути", [["lane", "По полосам"], ["stage", "По этапам"]], view.pathColor || "lane",
        value => editView(place, { pathColor: value }), { "data-look": "pathColor", "data-keep": "pathColor" })), stageList(place, stages)],
      timeline: () => [choice("Начало", "startBy", of("date"), { empty: "Первая дата" }), choice("Срок", "endBy", of("date"),
        { empty: "Вторая дата" }), choice("На полосе", "barText", fields.filter(field => !["files", "updates"].includes(field.kind)),
        { empty: "Название" }), choice("Группы", "groupBy", cross), formLine("Масштаб", chooser("Масштаб", Object.entries(SCALE_NAMES),
        view.scale || "week", value => editView(place, { scale: value, start: null, end: null }), { "data-look": "scale",
          "data-keep": "scale" })), markList(place)],
    }[kind || "table"]();
    const isCards = ["kanban", "matrix", "journey"].includes(kind);
    return [...lines, kind === "table" || !kind ? null : choice("Цвет по полю", "colorBy", of("select", "multi")),
      isCards ? formLine("Карточки", chooser("Карточки", [["rich", "С полями и обложкой"], ["plain", "Только название"]], view.cardLook
        || "rich", value => editView(place, { cardLook: value }), { "data-look": "cardLook", "data-keep": "cardLook" })) : null,
      hiddenList(place)];
  });
}

// Columns and lanes that are hidden here, with the way back.
function hiddenList(place) {
  const { set, view } = place.data;
  const { byKey, optionByKey } = readSet(set);
  // People and words have no options of their own: their groups are named by the rows.
  const named = new Map(["columnBy", "laneBy", "groupBy"].map(name => byKey.get(view[name])).filter(Boolean)
    .flatMap(field => groupsOf(place.data.records, field, set).map(group => [groupKey(group), group.title])));
  const hidden = [...cellsOf(view)].filter(([, cell]) => cell.hide).map(([key]) => ({ key, title: byKey.get(key)?.title
    || optionByKey.get(key)?.title || named.get(key) || (key === "none" ? "Без значения" : "") })).filter(entry => entry.title);
  return hidden.length ? formLine("Скрыто", hidden.map(({ key, title }) => element("button", { type: "button", class: "chip",
    "data-show": key, title: "Показать снова", onclick: () => editView(place, { [cellField(key, "hide")]: null }) }, String(title),
  icon("plus", 14)))) : null;
}

function stageList(place, stages) {
  const { set } = place.data;
  return element("div", { class: "optionlist" }, element("b", {}, "Этапы над шагами"), stages.map((stage, index) => element("div",
    { class: "orderrow" }, colorButton(`Цвет этапа ${stage.title}`, stage.color, color => editSet(place, { [cellField(stage.key,
      "color")]: color })), words(`Этап ${index + 1}`, stage.title, value => value.trim() && editSet(place, { [cellField(stage.key,
    "title")]: value.trim() })), index ? iconButton("up", `Раньше: ${stage.title}`, () => editSet(place, { [cellField(stage.key, "order")]:
      middleOf(stages, index, -1) })) : null, iconButton("trash", `Убрать этап ${stage.title}`, () => editSet(place, withoutCells(set,
    stage.key))))), element("button", { type: "button", class: "ghost small", "data-action": "stage-add", onclick: () => editSet(place,
    cellsFor(newKey("g"), { title: `Этап ${stages.length + 1}`, color: OPTION_COLORS[stages.length % OPTION_COLORS.length],
      order: (stages.at(-1)?.order ?? -1) + 1 })) }, icon("plus", 16), "Этап"));
}

// ---------------------------------------------------------------- columns, lanes, stages by a press on their heads

export function groupMenu(place, anchor, spot) {
  const { set, view } = place.data;
  const { layout } = place;
  const isLane = spot.kind === "lane";
  const isGroup = spot.kind === "groupname";
  const field = isGroup ? layout.groupField : isLane ? layout.laneField : layout.columnField;
  const group = spot.group || (isLane ? spot.lane : spot.column);
  const list = isGroup ? layout.groups : isLane ? layout.lanes : layout.columns;
  const isDown = isLane || isGroup;
  const index = list.findIndex(entry => entry.key === group.key);
  const option = readSet(set).optionByKey.get(group.key);
  const isFolded = !!cellsOf(view).get(spot.key)?.fold;
  const setFlag = (name, value) => () => editView(place, { [cellField(spot.key, name)]: value });
  const noun = isGroup ? "группу" : isLane ? "строку" : "столбец";
  const step = shift => () => {
    const options = readSet(set).byKey.get(field.key).options.filter(entry => list.some(other => other.key === entry.key));
    const target = options[options.findIndex(entry => entry.key === option.key) + shift];
    orderOption(place, readSet(set).byKey.get(field.key), option.key, target.key, shift > 0);
  };
  const { stages } = readSet(set);
  openMenu(anchor, !place.canEdit ? [element("p", { class: "muted" }, `${group.title}: ${group.records.length}`)] : [
    option ? element("div", { class: "menuline" }, words("Название", option.title, value => value.trim() && editSet(place,
      { [cellField(option.key, "title")]: value.trim() })), colorButton("Цвет", option.color, color => editSet(place,
      { [cellField(option.key, "color")]: color }))) : null,
    option && !isLane && !isGroup && layout.columns.length && view.loadBy ? formLine("Ёмкость", words("Ёмкость", option.cap ?? "",
      value => editSet(place, { [cellField(option.key, "cap")]: Math.max(0, Number(value.replace(",", "."))) || null }),
      { inputmode: "decimal", placeholder: "сколько помещается", "data-column": "cap" })) : null,
    { name: "group_fold", icon: isFolded ? "down" : "up", label: isFolded ? "Развернуть" : "Свернуть", run: setFlag("fold", isFolded ? null
      : 1) },
    { name: "group_hide", icon: "minus", label: `Скрыть ${noun}`, run: () => {
      setFlag("hide", 1)();
      toast(`«${group.title}» скрыто в этом виде`, { action: "Показать", onAction: setFlag("hide", null) });
    } },
    option && index > 0 ? { name: "group_back", icon: isDown ? "up" : "back", label: isDown ? "Выше" : "Левее", run: step(-1) } : null,
    option && index < list.length - 1 && list[index + 1].key !== "none" ? { name: "group_on", icon: isDown ? "down" : "next",
      label: isDown ? "Ниже" : "Правее", run: step(1) } : null,
    option && !isLane && view.view === "journey" && stages.length ? { name: "group_stage", icon: "group", label: "Этап этого шага",
      run: () => openMenu(anchor, [...stages.map(stage => ({ name: `stage_${stage.key}`, icon: option.stage === stage.key ? "check" : "",
        label: stage.title, run: () => editSet(place, { [cellField(option.key, "stage")]: stage.key }) })), { name: "stage_none",
        icon: "close", label: "Без этапа", run: () => editSet(place, { [cellField(option.key, "stage")]: null }) }]) } : null,
    { name: "group_field", icon: "swap", label: `Взять ${isGroup ? "группы" : isLane ? "строки" : "столбцы"} из другого поля`,
      run: () => openMenu(anchor, readSet(set).fields.filter(entry => ["select", "multi", "person", "check"].includes(entry.kind))
        .map(entry => ({ name: `from_${entry.key}`, icon: entry.key === field.key ? "check" : "", label: entry.title,
          run: () => editView(place, { [isGroup ? "groupBy" : isLane ? "laneBy" : "columnBy"]: entry.key }) }))) },
    option ? { name: "group_remove", icon: "trash", label: `Убрать ${noun}`, isBad: true, run: () => removeOption(place, option) } : null]);
}

export function addGroup(place, field) {
  const { key, set } = newOption(place.data.set, field.key, { title: "Новый" });
  editSet(place, set);
  return key;
}

// ---------------------------------------------------------------- days and milestones

export function daysMenu(place, anchor) {
  const { view } = place.data;
  const { layout } = place;
  const show = day => new Date(day * 86400000).toISOString().slice(0, 10);
  const start = element("input", { type: "date", value: view.start || show(layout.from), "aria-label": "С какого дня",
    "data-range": "start" });
  const end = element("input", { type: "date", value: view.end || show(layout.until), "aria-label": "По какой день", "data-range": "end" });
  const isEditor = place.mayLook;
  const close = openMenu(anchor, [element("b", { class: "datatitle" }, "Какой отрезок показать"), element("div", { class: "menuline" },
    start,
    end), isEditor ? element("button", { type: "button", class: "primary", "data-action": "range-set", onclick: () => {
    if (!start.value || !end.value || end.value < start.value) {
      toast("Последний день должен быть не раньше первого", { isBad: true });
      return;
    }
    close();
    editView(place, { start: start.value, end: end.value });
  } }, "Показать") : null,
  { name: "range_all", icon: "fit", label: "Вместить всё", run: () => place.fitDays() },
  { name: "range_today", icon: "next", label: "К сегодняшнему дню", run: () => place.goToDay() },
  ...(isEditor ? Object.keys(DAY_WIDTHS).map(scale => ({ name: `scale_${scale}`, icon: (view.scale || "week") === scale && !view.end
    ? "check" : "", label: SCALE_NAMES[scale], run: () => editView(place, { scale, start: null, end: null }) })) : [])],
  { className: "datamenu" });
}

function markLine(place, mark) {
  const put = (name, value) => editSet(place, { [cellField(mark.key, name)]: value });
  return element("div", { class: "orderrow" }, colorButton(`Цвет вехи ${mark.title}`, mark.color || "violet", color => put("color", color)),
    words("Название вехи", mark.title, value => value.trim() && put("title", value.trim())), keep(element("input", { type: "date",
      value: mark.date, "aria-label": "День вехи" }), value => value && put("date", value)), iconButton("trash",
        `Убрать веху ${mark.title}`,
      () => editSet(place, withoutCells(place.data.set, mark.key))));
}

export function addMark(place, day) {
  const { marks } = readSet(place.data.set);
  editSet(place, cellsFor(newKey("m"), { title: `Веха ${marks.length + 1}`, date: day, color: "violet", order: marks.length }));
}

function markList(place) {
  const { marks } = readSet(place.data.set);
  return element("div", { class: "optionlist" }, element("b", {}, "Вехи"), marks.map(mark => markLine(place, mark)),
    element("button", { type: "button", class: "ghost small", "data-action": "mark-add", onclick: () => addMark(place, place.today) },
      icon("plus", 16), "Веха"));
}

export function markMenu(place, anchor, key) {
  const mark = readSet(place.data.set).marks.find(entry => entry.key === key);
  if (mark) {
    openMenu(anchor, [place.canEdit ? markLine(place, mark) : element("p", {}, `${mark.title}, ${mark.date}`)], { className: "datamenu" });
  }
}

export const viewEntries = (current, run) => Object.entries(VIEW_KINDS).map(([kind, label]) => ({ name: `view_${kind}`,
  icon: (current || "table") === kind ? "check" : "", label, run: () => run(kind) }));
