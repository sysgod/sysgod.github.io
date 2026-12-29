// «Таблица»: records as rows, fields as columns. A click on a cell changes it in place; numbers have a sum under them.
import { gathered } from "tracker/hooks";
import { csvLine, durationText, html, icon, isoDate, parseDuration, raw, shortDate } from "tracker/base";
import { canEdit, isClosed, label, personName, projectTitle, state, statusesOf, vocabulary } from "tracker/api";
import { empty, PRIORITY_LABEL } from "tracker/views";
import { groupLook, groupsOf, isUnfolded } from "tracker/list_view";
import { COUNTED, NUMBERS, numberText, optionsFor, valueWords } from "tracker/field_look";
import { kindMark, kindOf, stageOf } from "tracker/kinds_look";

const PLAIN = ["text", "number", "money", "percent", "select", "multi", "date", "person", "flag", "link"];
const isPlain = field => PLAIN.includes(field.type) && !field.rich && (field.form || "day") === "day";

const MOST_ROWS = 400;

const COLUMN_KEY = "tracker_columns_";

export const COLUMNS = {
  status: "Статус", assignee: "Кому", priority: "Приоритет", due_date: "Срок", start_date: "Начало", estimate: "Оценка", spent: "Потрачено", section: "Раздел",
  target: "К версии", fixed_in: "Исправлено", tags: "Метки", project: "Проект", author: "Завёл", created: "Создано",
};

// How wide the columns are and what stands under them: kept on this device for every project.
const LOOK_KEY = "tracker_table_";
export const tableLook = project => ({ widths: {}, sums: {}, ...JSON.parse(localStorage.getItem(LOOK_KEY + project) || "{}") });
export const keepTableLook = (project, changes) => localStorage.setItem(LOOK_KEY + project, JSON.stringify({ ...tableLook(project), ...changes }));
export const SUM_KINDS = { sum: "сумма", average: "среднее", least: "наименьшее", most: "наибольшее", count: "сколько заполнено", none: "ничего" };

const DEFAULT_COLUMNS = ["status", "assignee", "priority", "due_date", "estimate", "spent"];

const EDITED = ["status", "assignee", "priority", "due_date", "start_date", "estimate", "section", "target", "fixed_in", "tags"];

let order = { column: "", isDown: false };

// `*`: the table of «Мои» stands over all projects, so it has the fields of all of them, one of a name.
export const tableFields = project => project === "*" ? [...new Map(state.start.projects.flatMap(entry => entry.custom_fields || []).map(field => [field.name, field])).values()]
  : state.start.projects.find(entry => entry.key === project)?.custom_fields || [];

export function chosenColumns(project) {
  const saved = localStorage.getItem(COLUMN_KEY + project);
  return saved ? JSON.parse(saved) : [...DEFAULT_COLUMNS, ...tableFields(project).map(field => `custom:${field.name}`), ...(project ? [] : ["project"])];
}

export function toggleColumn(project, name) {
  const now = chosenColumns(project);
  localStorage.setItem(COLUMN_KEY + project, JSON.stringify(now.includes(name) ? now.filter(entry => entry !== name) : [...now, name]));
}

// A column goes to the place of another one, or one step with the keyboard.
export function moveColumn(project, name, before) {
  const now = chosenColumns(project).filter(entry => entry !== name);
  now.splice(before ? now.indexOf(before) : now.length, 0, name);
  localStorage.setItem(COLUMN_KEY + project, JSON.stringify(now));
}

export const setColumns = (project, names) => localStorage.setItem(COLUMN_KEY + project, JSON.stringify(names));

export function sortBy(column) {
  order = { column, isDown: order.column === column ? !order.isDown : false };
}

// Columns of the blocks are asked when they are drawn: this file is read before the blocks are connected.
const columnTitles = () => ({ ...COLUMNS, ...Object.fromEntries(Object.entries(gathered("columns")).map(([name, { title }]) => [name, title])) });

function valueOf(item, column, fields) {
  const given = gathered("columns")[column];
  if (given) {
    return given.value(item) ?? "";
  }
  if (!column.startsWith("custom:")) {
    return item[column] ?? "";
  }
  const name = column.slice(7);
  const type = fields.find(field => field.name === name)?.type;
  return type === "reference" ? (item.links?.[name] || []).map(link => link.title) : COUNTED.includes(type) ? item.formulas?.[name] ?? "" : item.custom?.[name] ?? "";
}

function cellText(item, column, { fields, sections }) {
  const value = valueOf(item, column, fields);
  if (value === "" || value === null) {
    return "";
  }
  const given = gathered("columns")[column];
  if (given?.text) {
    return given.text(item);
  }
  const readers = { status: name => stageOf(item)?.title || label(name), assignee: personName, priority: key => PRIORITY_LABEL[key], due_date: shortDate, start_date: shortDate, estimate: durationText, spent: durationText,
    section: id => sections.find(section => section.id === id)?.title || "", project: projectTitle, author: key => personName(key.split("@")[0]), created: time => shortDate(isoDate(new Date(time))) };
  const field = fields.find(entry => `custom:${entry.name}` === column);
  if (field) {
    return field.type === "flag" ? (value ? "✓" : "") : valueWords(field, value);
  }
  return readers[column] ? readers[column](value) : Array.isArray(value) ? value.join(", ") : String(value);
}

function sorted(items, fields) {
  if (!order.column) {
    return items;
  }
  const rank = item => order.column === "title" ? item.title.toLowerCase() : order.column === "priority" ? vocabulary().priorities.indexOf(item.priority) : valueOf(item, order.column, fields);
  const isEmpty = value => value === "" || value === null || value === undefined;
  return [...items].sort((first, second) => {
    const [left, right] = [rank(first), rank(second)];
    if (isEmpty(left) || isEmpty(right)) {
      return isEmpty(left) - isEmpty(right);
    }
    const difference = typeof left === "number" && typeof right === "number" ? left - right : String(left).localeCompare(String(right), "ru");
    return order.isDown ? -difference : difference;
  });
}

const isNumeric = (column, fields) => ["estimate", "spent"].includes(column) || ["number", "money", "percent", "formula"].includes(fields.find(entry => `custom:${entry.name}` === column)?.type);

function totalOf(items, column, fields, kind = "sum") {
  const field = fields.find(entry => `custom:${entry.name}` === column);
  const filled = items.map(item => valueOf(item, column, fields)).filter(value => value !== "" && value !== null && value !== undefined && !(Array.isArray(value) && !value.length));
  if (kind === "count") {
    return `${filled.length} из ${items.length}`;
  }
  if (!isNumeric(column, fields) || kind === "none") {
    return "";
  }
  const numbers = filled.map(Number).filter(Number.isFinite);
  const sum = numbers.reduce((total, number) => total + number, 0);
  const value = { sum, average: numbers.length ? sum / numbers.length : 0, least: numbers.length ? Math.min(...numbers) : 0, most: numbers.length ? Math.max(...numbers) : 0 }[kind];
  return value ? column.startsWith("custom:") ? numberText(Math.round(value * 100) / 100, field.type, field) : durationText(Math.round(value)) : "";
}

export function tableView(items, { project, sections, group = "none", filter = {} }, extra = null) {
  if (!items.length) {
    return empty("Здесь пусто", "Ничего не подходит под фильтр. Новая запись: кнопка «+ Создать».");
  }
  const fields = tableFields(project);
  const all = { ...columnTitles(), ...Object.fromEntries(fields.map(field => [`custom:${field.name}`, field.name])) };
  const columns = chosenColumns(project).filter(name => all[name]);
  const children = extra?.children || [];
  const isOpen = item => !!filter.nest || isUnfolded(item.code);
  const all_ = new Set(items.map(item => item.code));
  const top = items.filter(item => !(item.parent && all_.has(item.parent) && (filter.nest || isUnfolded(item.parent))));
  const rows = sorted(top, fields).slice(0, MOST_ROWS);
  const look = tableLook(project);
  const today = isoDate(new Date());
  const isEditable = column => canEdit() && (EDITED.includes(column) || (column.startsWith("custom:") && isPlain(fields.find(field => `custom:${field.name}` === column))))
    && (column !== "section" || project);
  const wide = name => look.widths[name] ? raw(`style="width:${Number(look.widths[name])}px;min-width:${Number(look.widths[name])}px;max-width:${Number(look.widths[name])}px"`) : "";
  const head = (name, title) => html`<th data-head="${name}" ${wide(name)}><button type="button" data-act="sort" data-column="${name}">${title}${order.column === name ? order.isDown ? " ↓" : " ↑" : ""}</button>
    <i class="wk-grip" data-resize="${name}" title="Тяни: ширина столбца"></i></th>`;
  const line = (item, depth = 0) => html`<tr data-code="${item.code}" class="${isClosed(item.status) ? "done" : ""}"><th scope="row" ${wide("title")}><span class="wk-titlecell" ${raw(`style="--depth:${depth}"`)}>${item.subtasks
      ? html`<button type="button" class="ghost wk-unfold" data-unfold="${item.code}" aria-expanded="${isOpen(item)}" aria-label="Подзадачи ${item.code}: ${item.subtasks}">${isOpen(item) ? "▾" : "▸"}</button>` : ""}
      <a href="#/item/${item.code}">${kindMark(item)}<span class="code">${item.code}</span> <span class="sheettitle">${item.title}</span></a></span></th>
      ${columns.map(column => html`<td ${wide(column)} class="${isEditable(column) ? "canedit" : ""} ${column === "due_date" && item.due_date && item.due_date < today && !isClosed(item.status) ? "late" : ""}"
        ${isEditable(column) ? raw(`tabindex="0" data-cell="${column.replaceAll("\"", "&quot;")}"`) : ""}>${cellText(item, column, { fields, sections })}</td>`)}</tr>
      ${isOpen(item) && depth < 5 ? children.filter(child => child.parent === item.code).map(child => line(child, depth + 1)) : ""}`;
  const footer = (list, words) => html`<tr><th>${words}</th>${columns.map(column => html`<td><button type="button" class="wk-sum" data-sum="${column}" title="Что считать под столбцом" aria-label="Под столбцом «${all[column]}»: ${SUM_KINDS[look.sums[column]
    || (isNumeric(column, fields) ? "sum" : "none")]}">${totalOf(list, column, fields, look.sums[column] || "sum") || "·"}</button></td>`)}</tr>`;
  const { folded } = groupLook(project, group);
  const groups = group && group !== "none" ? groupsOf(rows, group, sections, project).filter(entry => entry.items.length) : null;
  return html`<div class="tabletools"><details class="more"><summary>Столбцы · ${columns.length}</summary><div class="moregrid columnpick">${Object.entries(all).map(([name, title]) =>
      html`<div class="wk-column"><label class="flag"><input type="checkbox" data-column-pick="${name}" ${columns.includes(name) ? raw("checked") : ""}> ${title}</label>${columns.indexOf(name) > 0
        ? html`<button type="button" class="ghost small" data-act="column-left" data-column="${name}" aria-label="Левее: ${title}">←</button>` : ""}</div>`)}</div></details>
    <button type="button" class="ghost" data-act="csv-save">${icon("table", 16)} Скачать CSV</button><span id="wk-chosen" class="muted" aria-live="polite"></span>
    ${canEdit() && project ? html`<button type="button" class="ghost" data-act="csv-load">Загрузить CSV</button>` : ""}
    ${items.length > MOST_ROWS ? html`<span class="muted">Показаны первые ${MOST_ROWS}, сумма по всем ${items.length}</span>` : ""}</div>
    <div class="sheetbox"><table class="sheet"><thead><tr>${head("title", "Запись")}${columns.map(name => head(name, all[name]))}</tr></thead>
    <tbody>${groups ? groups.map(entry => html`<tr class="wk-grouprow"><th colspan="${columns.length + 1}"><button type="button" class="ghost wk-fold" data-fold="${entry.key}" data-by="${group}" aria-expanded="${!folded.includes(entry.key)}"
      aria-label="${folded.includes(entry.key) ? "Раскрыть" : "Свернуть"}: ${entry.title}">${folded.includes(entry.key) ? "▸" : "▾"}</button>${entry.title} <span class="count">${entry.items.length}</span></th></tr>
      ${folded.includes(entry.key) ? "" : entry.items.map(item => line(item))}<tr class="wk-groupsum">${html`<th>В группе</th>${columns.map(column => html`<td>${totalOf(entry.items, column, fields, look.sums[column] || "sum")}</td>`)}`}</tr>`)
      : rows.map(item => line(item))}</tbody>
    <tfoot>${footer(items, `Всего: ${items.length}`)}</tfoot></table></div>`;
}

// `only`: the columns that are seen now; without it everything the tracker knows.
export function tableCsv(items, { project, sections, only = null }) {
  const fields = tableFields(project);
  const columns = only || [...Object.keys(columnTitles()), ...fields.map(field => `custom:${field.name}`)];
  const hours = item => ({ ...item, estimate: item.estimate ? Math.round(item.estimate / 6) / 10 : "", spent: item.spent ? Math.round(item.spent / 6) / 10 : "" });
  const text = (item, column) => ["estimate", "spent", "due_date", "start_date"].includes(column) ? item[column] || "" : cellText(item, column, { fields, sections });
  const header = ["Номер", "Тип", "Название", ...columns.map(column => ({ estimate: "Оценка, ч", spent: "Потрачено, ч" })[column] || columnTitles()[column] || column.slice(7)), "Описание"];
  return [header, ...items.map(hours).map(item => [item.code, vocabulary().types[item.type], item.title, ...columns.map(column => text(item, column)), item.body || ""])].map(csvLine).join("\r\n");
}

const kindStates = item => kindOf(item.kind).states.map(entry => [entry.id, entry.title]);

// ---------------------------------------------------------------- a cell becomes a control only while it is changed
function controlFor(item, column, { project, sections }) {
  const field = tableFields(project || item.project).find(entry => `custom:${entry.name}` === column);
  const value = column === "status" && stageOf(item) ? item.stage : valueOf(item, column, field ? [field] : []);
  const choice = list => html`<select>${list.map(([key, title]) => html`<option value="${key}" ${String(key) === String(value ?? "") ? raw("selected") : ""}>${title}</option>`)}</select>`;
  const people = [["", "Никому"], ...state.start.people.filter(person => person.active).map(person => [person.id, person.name]), ...state.start.agents.map(agent => [agent, personName(agent)])];
  const pickers = { status: () => stageOf(item) ? choice(kindStates(item)) : choice(statusesOf(item.type).filter(name => name !== "duplicate").map(name => [name, label(name)])), assignee: () => choice(people),
    priority: () => choice(vocabulary().priorities.map(name => [name, PRIORITY_LABEL[name]])), section: () => choice([["", "Без раздела"], ...sections.map(section => [section.id, section.title])]) };
  if (pickers[column]) {
    return pickers[column]();
  }
  if (field?.type === "select") {
    return choice([["", "–"], ...optionsFor(field, value).map(name => [name, name])]);
  }
  if (field?.type === "person") {
    return choice(people);
  }
  if (field?.type === "flag") {
    return choice([["", "нет"], ["true", "да"]]);
  }
  const type = /_date$/.test(column) || field?.type === "date" ? "date" : NUMBERS.includes(field?.type) ? "number" : "text";
  return html`<input type="${type}" step="any" value="${column === "estimate" ? durationText(value) : Array.isArray(value) ? value.join(", ") : value}">`;
}

export function changesFor(item, column, text, project) {
  const list = () => text.split(",").map(entry => entry.trim()).filter(Boolean);
  if (column.startsWith("custom:")) {
    const field = tableFields(project || item.project).find(entry => `custom:${entry.name}` === column);
    const value = field.type === "multi" ? list() : field.type === "flag" ? text === "true" : NUMBERS.includes(field.type) && text ? Number(text) : text;
    return { custom: { ...(item.custom || {}), [field.name]: value } };
  }
  if (column === "status" && stageOf(item)) {
    return { stage: text };
  }
  return { [column]: column === "estimate" ? parseDuration(text) : column === "tags" ? list() : column === "section" ? Number(text) || null : text };
}

export function editCell(cell, item, options, save) {
  if (cell.querySelector("input, select")) {
    return;
  }
  const before = cell.innerHTML;
  const column = cell.dataset.cell;
  cell.innerHTML = controlFor(item, column, options).text;
  const control = cell.firstElementChild;
  const start = control.value;
  let isOver = false;
  const finish = shouldSave => {
    if (isOver) {
      return;
    }
    isOver = true;
    if (!shouldSave || control.value === start) {
      cell.innerHTML = before;
      return;
    }
    const { value } = control;
    cell.textContent = "…";
    save(() => changesFor(item, column, value.trim(), options.project), () => {
      cell.innerHTML = before;
    });
  };
  control.focus();
  if (control.matches("select")) {
    control.addEventListener("change", () => finish(true));
  }
  control.addEventListener("blur", () => finish(true));
  control.addEventListener("keydown", event => {
    if (event.key === "Enter" || event.key === "Escape") {
      event.preventDefault();
      event.stopPropagation();
      finish(event.key === "Enter");
      cell.focus();
    }
  });
}
