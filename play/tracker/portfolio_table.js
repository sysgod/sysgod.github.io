// The table of a portfolio: columns with totals, own fields written right in the cell, groups, order; and the choice of columns.
import { ago, durationText, html, icon, plural, shortDate } from "tracker/base";
import { api, canEdit, personName } from "tracker/api";
import { avatar, HEALTH_LABEL } from "tracker/views";
import { ask, option } from "tracker/dialogs";
import { fieldsOf } from "tracker/chart_words";
import { healthMark, progressBar } from "tracker/health";
import { placeWith } from "tracker/scale_parts";

// The same names as on the server (core/portfolio_columns.mjs).
export const COLUMN_TITLE = { progress: "Готово", health: "Состояние", left: "Осталось", blockers: "Блокеры", late: "Опаздывают",
  last_day: "Последний срок",
  first_day: "Первый день", start_date: "Начало проекта", due_date: "Срок проекта", owner: "Ведущий", kind: "Вид",
    next_milestone: "Ближайшая веха",
  silent: "Молчит, дней", "sum:estimate": "Оценка, сумма", "average:estimate": "Оценка, среднее", "sum:spent": "Потрачено, сумма",
  "min:start_date": "Самое раннее начало", "max:due_date": "Самый поздний срок" };
const USUAL = ["progress", "health", "left", "blockers", "late", "last_day"];
const FIELD_TYPE = { text: "текст", number: "число", date: "дата", choice: "выбор из списка" };
const FIELD_WAY = { sum: "сумма", average: "среднее" };

const digits = new Intl.NumberFormat("ru", { maximumFractionDigits: 1 });
const isEmpty = value => value === null || value === undefined || value === "";

const TEXTS = {
  percent: value => `${value} %`,
  health: value => HEALTH_LABEL[value],
  date: shortDate,
  own_date: shortDate,
  person: personName,
  minutes: value => durationText(Math.round(value)),
  days: value => `${value}`,
  number: value => digits.format(value),
  own_number: value => digits.format(value),
  milestone: value => `${value.title}, ${shortDate(value.due_date)}`,
};
export const cellText = (type, value) => (isEmpty(value) ? "" : String(TEXTS[type]?.(value) ?? value));

function ownInput(column, project, value) {
  const names = html`data-own-field="${column.name.slice(6)}" data-project="${project.key}" aria-label="${column.title}: ${project.title}"`;
  if (column.type === "own_choice") {
    return html`<select ${names}>${option("", "–", value)}${column.options.map(name => option(name, name, value))}</select>`;
  }
  const type = { own_number: "number", own_date: "date" }[column.type] || "text";
  return html`<input type="${type}" ${type === "number" ? "step=any" : ""} ${names} value="${value}">`;
}

function cell(column, project) {
  const value = project.cells[column.name];
  if (column.type.startsWith("own_") && project.key && canEdit()) {
    return ownInput(column, project, value);
  }
  if (column.type === "percent") {
    return progressBar(value, project.cells.health || project.update?.health || project.health || "");
  }
  if (column.type === "health") {
    const { update } = project;
    return !value ? html`<span class="muted">никто не писал</span>`
      : html`<span title="${update?.text || ""}">${healthMark(value)} ${update ? html`<span class="muted">${ago(update.created)}</span>`
        : ""}</span>`;
  }
  if (isEmpty(value)) {
    return "–";
  }
  if (column.type === "person") {
    return html`${avatar(value)} ${personName(value)}`;
  }
  return column.type === "milestone" ? html`<a href="#/item/${value.code}">${cellText("milestone", value)}</a>`
    : cellText(column.type, value);
}

const looksOf = (column, value) => (column.type === "percent" ? "progresscell" : column.type === "alarm" && value ? "late" : "");
const cellsOf = (columns, project) =>
  columns.map(column => html`<td class="${looksOf(column, project.cells[column.name])}">${cell(column, project)}</td>`);

const projectRow = (project, columns, id) =>
  html`<tr><td><a href="#/project/${encodeURIComponent(project.key)}/overview">${project.title}</a>${canEdit()
  ? html` <button type="button" class="ghost icon small rowmenu" data-act="portfolio-project" data-id="${id}" data-project="${project.key}"
    aria-label="Что сделать с проектом «${project.title}»">⋯</button>` : ""}</td>${cellsOf(columns, project)}</tr>`;

const insideRow = (entry, columns) => html`<tr><td><a href="#/portfolio?id=${entry.id}">${icon("portfolio", 16)} ${entry.title}</a>
  <span class="muted">${plural(entry.projects, "проект", "проекта", "проектов")}</span></td>${cellsOf(columns, entry)}</tr>`;

const totalRow = (title, total, columns, look) =>
  html`<tr class="${look}"><th>${title}</th>${columns.map(column => html`<td class="${looksOf(column, total[column.name])}">${
  column.type === "percent" && !isEmpty(total[column.name]) ? progressBar(total[column.name]) : column.type === "health"
    ? healthMark(total[column.name])
    : cellText(column.type, total[column.name])}</td>`)}</tr>`;

function groupName(group, name, columns) {
  if (!name) {
    return { owner: "Без ведущего", health: "Никто не писал" }[group] || "Пусто";
  }
  const column = columns.find(entry => entry.name === group);
  return { owner: personName, health: key => HEALTH_LABEL[key] }[group]?.(name) || cellText(column?.type || "text", name);
}

function headCell(name, title, filter) {
  const isUp = filter.sort === name;
  const isDown = filter.sort === `-${name}`;
  return html`<th aria-sort="${isUp ? "ascending" : isDown ? "descending" : "none"}"><a class="${isUp || isDown ? "on" : ""}"
    href="${placeWith("portfolio", filter, { sort: isUp ? `-${name}` : isDown ? "" : name })}">${title}${isUp ? " ↑" : isDown ? " ↓"
      : ""}</a></th>`;
}

export function projectsTable({ portfolio, columns, projects, inside, total, groups }, filter) {
  const rowsOf = list => list.map(project => projectRow(project, columns, portfolio.id));
  const count = columns.length + 1;
  return html`<div class="tablewrap"><table class="table portfoliotable"><thead><tr>${headCell("title", "Проект",
    filter)}${columns.map(column =>
    headCell(column.name, column.title, filter))}</tr></thead>
    <tbody>${inside.map(entry => insideRow(entry, columns))}${groups
      ? groups.map(group => html`${totalRow(groupName(filter.group, group.name, columns), group.total, columns,
      "grouprow")}${rowsOf(projects.filter(project => project.group === group.name))}`) : rowsOf(projects)}
      ${projects.length || inside.length ? ""
        : html`<tr><td colspan="${count}" class="muted">Под этот отбор ничего не подошло.</td></tr>`}</tbody>
    <tfoot>${totalRow("Всего", total, columns, "totalrow")}</tfoot></table></div>`;
}

// ---------------------------------------------------------------- which columns

function ownColumns(text) {
  return text.split("\n").map(line => line.trim()).filter(Boolean).map(line => {
    const [title, kind = "", options = ""] = line.split(":").map(part => part.trim());
    const type = Object.entries(FIELD_TYPE).find(([, words]) => kind && words.startsWith(kind.toLowerCase()))?.[0] || "text";
    return { name: `field:${title}`, type,
      ...(type === "choice" ? { options: options.split(",").map(name => name.trim()).filter(Boolean) } : {}) };
  });
}

const ownLine = ({ title, type, options }) => [title, FIELD_TYPE[type.slice(4)], ...(options ? [options.join(", ")] : [])].join(": ");

// Chosen columns stand in the order they had, new ones come after them.
export async function askColumns({ portfolio, columns }) {
  const sums = fieldsOf("").filter(field => field.type === "number")
    .flatMap(field => Object.entries(FIELD_WAY).map(([way, words]) => [`${way}:custom:${field.name}`, `${field.name}: ${words}`]));
  const known = [...Object.entries(COLUMN_TITLE), ...sums];
  const shown = columns.map(column => column.name);
  const names = [...shown.filter(name => !name.startsWith("field:")), ...known.map(([name]) => name).filter(name => !shown.includes(name))];
  const titleOf = name => known.find(([key]) => key === name)?.[1] || columns.find(column => column.name === name)?.title || name;
  const values = await ask({ title: "Колонки портфеля", fields: [
    { name: "chosen", title: "Показать", type: "checks", options: names.map(name => [name, titleOf(name)]), value: shown },
    { name: "first", title: "Поставить первой", options: [["", "как сейчас"], ...names.map(name => [name, titleOf(name)])] },
    { name: "own", title: "Свои поля проектов", type: "area", rows: 3,
      value: columns.filter(column => column.type.startsWith("own_")).map(ownLine).join("\n"),
      hint: "По одному на строке. «Рынок: выбор: Бразилия, США», «Бюджет: число», «Запуск: дата»" }] });
  if (!values) {
    return false;
  }
  const chosen = values.chosen.includes(values.first) || !values.first ? values.chosen : [values.first, ...values.chosen];
  const ordered = [...chosen].sort((left, right) => Number(right === values.first) - Number(left === values.first));
  const own = ownColumns(values.own);
  const all = [...ordered, ...own];
  await api("portfolio_columns_set", { id: portfolio.id, columns: all.join() === USUAL.join() ? [] : all });
  return true;
}
