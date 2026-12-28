// «Таблица»: records as rows, fields as columns. A click on a cell changes it in place; numbers have a sum under them.
import { csvLine, durationText, html, icon, parseDuration, raw, shortDate, isoDate } from "tracker/base";
import { canEdit, isClosed, label, personName, projectTitle, state, statusesOf, vocabulary } from "tracker/api";
import { PRIORITY_LABEL, empty, typeMark } from "tracker/views";

const MOST_ROWS = 400;
const COLUMN_KEY = "tracker_columns_";
export const COLUMNS = {
  status: "Статус", assignee: "Кому", priority: "Приоритет", due_date: "Срок", start_date: "Начало", estimate: "Оценка", spent: "Потрачено", section: "Раздел",
  target: "К версии", fixed_in: "Исправлено", tags: "Метки", project: "Проект", author: "Завёл", created: "Создано",
};
const DEFAULT_COLUMNS = ["status", "assignee", "priority", "due_date", "estimate", "spent"];
const EDITED = ["status", "assignee", "priority", "due_date", "start_date", "estimate", "section", "target", "fixed_in", "tags"];
const NUMERIC = ["number", "money", "percent", "formula"];
let order = { column: "", isDown: false };

const fieldsOf = project => state.start.projects.find(entry => entry.key === project)?.custom_fields || [];

export function chosenColumns(project) {
  const saved = localStorage.getItem(COLUMN_KEY + project);
  return saved ? JSON.parse(saved) : [...DEFAULT_COLUMNS, ...fieldsOf(project).map(field => `custom:${field.name}`), ...(project ? [] : ["project"])];
}

export function toggleColumn(project, name) {
  const now = chosenColumns(project);
  localStorage.setItem(COLUMN_KEY + project, JSON.stringify(now.includes(name) ? now.filter(entry => entry !== name) : [...now, name]));
}

export function sortBy(column) {
  order = { column, isDown: order.column === column ? !order.isDown : false };
}

function valueOf(item, column, fields) {
  if (!column.startsWith("custom:")) {
    return item[column] ?? "";
  }
  const name = column.slice(7);
  return fields.find(field => field.name === name)?.type === "formula" ? item.formulas?.[name] ?? "" : item.custom?.[name] ?? "";
}

export function numberText(value, type) {
  const text = Number(value).toLocaleString("ru-RU", { maximumFractionDigits: 2 });
  return type === "money" ? `$${text}` : type === "percent" ? `${text} %` : text;
}

function cellText(item, column, { fields, sections }) {
  const value = valueOf(item, column, fields);
  if (value === "" || value === null) {
    return "";
  }
  const readers = { status: label, assignee: personName, priority: key => PRIORITY_LABEL[key], due_date: shortDate, start_date: shortDate, estimate: durationText, spent: durationText,
    section: id => sections.find(section => section.id === id)?.title || "", project: projectTitle, author: key => personName(key.split("@")[0]), created: time => shortDate(isoDate(new Date(time))) };
  const field = fields.find(entry => `custom:${entry.name}` === column);
  if (field) {
    return NUMERIC.includes(field.type) ? numberText(value, field.type) : field.type === "person" ? personName(value) : field.type === "date" ? shortDate(value)
      : field.type === "flag" ? value ? "✓" : "" : Array.isArray(value) ? value.join(", ") : String(value);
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

function totalOf(items, column, fields) {
  const type = fields.find(field => `custom:${field.name}` === column)?.type;
  if (!["estimate", "spent"].includes(column) && !["number", "money", "formula"].includes(type)) {
    return "";
  }
  const sum = items.reduce((total, item) => total + (Number(valueOf(item, column, fields)) || 0), 0);
  return sum ? column.startsWith("custom:") ? numberText(sum, type) : durationText(sum) : "";
}

export function tableView(items, { project, sections }) {
  if (!items.length) {
    return empty("Здесь пусто", "Ничего не подходит под фильтр. Новая запись: кнопка «+ Создать».");
  }
  const fields = fieldsOf(project);
  const all = { ...COLUMNS, ...Object.fromEntries(fields.map(field => [`custom:${field.name}`, field.name])) };
  const columns = chosenColumns(project).filter(name => all[name]);
  const rows = sorted(items, fields).slice(0, MOST_ROWS);
  const today = isoDate(new Date());
  const isEditable = column => canEdit() && (EDITED.includes(column) || (column.startsWith("custom:") && fields.find(field => `custom:${field.name}` === column)?.type !== "formula"))
    && (column !== "section" || project);
  const head = (name, title) => html`<th><button type="button" data-act="sort" data-column="${name}">${title}${order.column === name ? order.isDown ? " ↓" : " ↑" : ""}</button></th>`;
  return html`<div class="tabletools"><details class="more"><summary>Столбцы · ${columns.length}</summary><div class="moregrid columnpick">${Object.entries(all).map(([name, title]) =>
      html`<label class="flag"><input type="checkbox" data-column-pick="${name}" ${columns.includes(name) ? raw("checked") : ""}> ${title}</label>`)}</div></details>
    <button type="button" class="ghost" data-act="csv-save">${icon("table", 16)} Скачать CSV</button>
    ${canEdit() && project ? html`<button type="button" class="ghost" data-act="csv-load">Загрузить CSV</button>` : ""}
    ${items.length > MOST_ROWS ? html`<span class="muted">Показаны первые ${MOST_ROWS}, сумма по всем ${items.length}</span>` : ""}</div>
    <div class="sheetbox"><table class="sheet"><thead><tr>${head("title", "Запись")}${columns.map(name => head(name, all[name]))}</tr></thead>
    <tbody>${rows.map(item => html`<tr data-code="${item.code}" class="${isClosed(item.status) ? "done" : ""}"><th scope="row"><a href="#/item/${item.code}">${typeMark(item.type)}
      <span class="code">${item.code}</span> <span class="sheettitle">${item.title}</span></a></th>
      ${columns.map(column => html`<td class="${isEditable(column) ? "canedit" : ""} ${column === "due_date" && item.due_date && item.due_date < today && !isClosed(item.status) ? "late" : ""}"
        ${isEditable(column) ? raw(`tabindex="0" data-cell="${column.replaceAll("\"", "&quot;")}"`) : ""}>${cellText(item, column, { fields, sections })}</td>`)}</tr>`)}</tbody>
    <tfoot><tr><th>Всего: ${items.length}</th>${columns.map(column => html`<td>${totalOf(items, column, fields)}</td>`)}</tr></tfoot></table></div>`;
}

export function tableCsv(items, { project, sections }) {
  const fields = fieldsOf(project);
  const columns = [...Object.keys(COLUMNS), ...fields.map(field => `custom:${field.name}`)];
  const hours = item => ({ ...item, estimate: item.estimate ? Math.round(item.estimate / 6) / 10 : "", spent: item.spent ? Math.round(item.spent / 6) / 10 : "" });
  const text = (item, column) => ["estimate", "spent", "due_date", "start_date"].includes(column) ? item[column] || "" : cellText(item, column, { fields, sections });
  const header = ["Номер", "Тип", "Название", ...columns.map(column => ({ estimate: "Оценка, ч", spent: "Потрачено, ч" })[column] || COLUMNS[column] || column.slice(7)), "Описание"];
  return [header, ...items.map(hours).map(item => [item.code, vocabulary().types[item.type], item.title, ...columns.map(column => text(item, column)), item.body || ""])].map(csvLine).join("\r\n");
}

// ---------------------------------------------------------------- a cell becomes a control only while it is changed

function controlFor(item, column, { project, sections }) {
  const field = fieldsOf(project || item.project).find(entry => `custom:${entry.name}` === column);
  const value = valueOf(item, column, field ? [field] : []);
  const choice = list => html`<select>${list.map(([key, title]) => html`<option value="${key}" ${String(key) === String(value ?? "") ? raw("selected") : ""}>${title}</option>`)}</select>`;
  const people = [["", "Никому"], ...state.start.people.filter(person => person.active).map(person => [person.id, person.name]), ...state.start.agents.map(agent => [agent, personName(agent)])];
  const pickers = { status: () => choice(statusesOf(item.type).filter(name => name !== "duplicate").map(name => [name, label(name)])), assignee: () => choice(people),
    priority: () => choice(vocabulary().priorities.map(name => [name, PRIORITY_LABEL[name]])), section: () => choice([["", "Без раздела"], ...sections.map(section => [section.id, section.title])]) };
  if (pickers[column]) {
    return pickers[column]();
  }
  if (field?.type === "select") {
    return choice([["", "–"], ...field.options.map(name => [name, name])]);
  }
  if (field?.type === "person") {
    return choice(people);
  }
  if (field?.type === "flag") {
    return choice([["", "нет"], ["true", "да"]]);
  }
  const type = /_date$/.test(column) || field?.type === "date" ? "date" : ["number", "money", "percent"].includes(field?.type) ? "number" : "text";
  return html`<input type="${type}" step="any" value="${column === "estimate" ? durationText(value) : Array.isArray(value) ? value.join(", ") : value}">`;
}

function changesFor(item, column, text, project) {
  const list = () => text.split(",").map(entry => entry.trim()).filter(Boolean);
  if (column.startsWith("custom:")) {
    const field = fieldsOf(project || item.project).find(entry => `custom:${entry.name}` === column);
    const value = field.type === "multi" ? list() : field.type === "flag" ? text === "true" : ["number", "money", "percent"].includes(field.type) && text ? Number(text) : text;
    return { custom: { ...(item.custom || {}), [field.name]: value } };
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
