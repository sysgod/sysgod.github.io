// «Справочники»: tables of rows that are not work. A list of tables, one table with its views and filters, the card of a row.
import { changed } from "tracker/hooks";
import { csvLine, html, icon, isoDate, plural, saveFile, toast } from "tracker/base";
import { api, attempt, canEdit, personName, state } from "tracker/api";
import { empty } from "tracker/views";
import { ask, askSure, option } from "tracker/dialogs";
import { askLevels } from "tracker/access_kit";
import { fieldWindow, openForm, typed } from "tracker/field_window";
import { levelsToPeople } from "tracker/fields_page";
import { askLine, isTyped, NUMBERS, TYPE_WORDS, valueView, valueWords } from "tracker/field_look";
import { filesBox, historyBox, notesBox } from "tracker/thing_talk";

const PAGE = 200;
const ROW_TYPES = ["text", "number", "money", "percent", "select", "multi", "date", "person", "people", "flag", "link", "formula"];
const LEVEL = { view: "смотрит", edit: "меняет строки", manage: "ведёт справочник" };
const mayEdit = level => ["edit", "manage"].includes(level);
const act = (name, words, data = {}, look = "ghost") => html`<button type="button" class="${look}" data-act="${name}" ${Object.entries(data).map(([key, value]) => html` data-${key}="${value}"`)}>${words}</button>`;

// A menu that was used, or left, folds by itself.
// News may draw the page again in the very second when a menu «⋯» is open: the same menu, known by its buttons, stays open.
const MENUS = ".tb-more, .frm-more, .ru-more";
const buttonsOf = menu => [...menu.querySelectorAll("[data-act]")].map(button => JSON.stringify(button.dataset)).join();
let openMenu = "";
document.addEventListener("toggle", ({ target }) => {
  if (target.matches?.(MENUS)) {
    openMenu = target.open ? buttonsOf(target) : openMenu === buttonsOf(target) ? "" : openMenu;
  }
}, true);
document.addEventListener("click", ({ target }) => {
  if (target.closest(`:is(${MENUS}) [data-act]`)) {
    openMenu = "";
  }
}, true);
window.addEventListener("hashchange", () => {
  openMenu = "";
});
export function keepMenu(root, isFirst) {
  const same = openMenu && !isFirst && [...root.querySelectorAll(MENUS)].find(menu => buttonsOf(menu) === openMenu);
  if (same) {
    same.open = true;
  }
}

document.addEventListener("click", ({ target }) => document.querySelectorAll(".tb-more[open], .frm-more[open]").forEach(menu => {
  menu.open = menu.querySelector("summary").contains(target);
}));

export const loadTables = () => api("tables");
export const tablesView = ({ tables }) => html`<div class="overview wide">${canEdit() ?
  html`<div class="actions">${act("tb-new", html`${icon("plus", 16)} Новый справочник`, {}, "primary")}
    ${act("tb-csv", "Из файла CSV", { table: "" })}${act("tb-project", "Из проекта")}</div>` : ""}
  ${tables.length ? html`<div class="projectgrid">${tables.map(table =>
    html`<a class="panelbox projecttile" href="#/table/${table.id}"><h3>${table.title} ${table.access === "closed" ? icon("lock",
      14) : ""}</h3>
    ${table.note ? html`<p>${table.note}</p>` : ""}<p class="muted">${plural(table.total, "строка", "строки",
      "строк")} · ${LEVEL[table.level]}</p></a>`)}</div>`
    : empty("Справочников пока нет", "Клиенты, места, товары: то, на что ссылаются записи, но что само не работа.")}</div>`;

// ------------------------------------------------------------ one table

const wishOf = filter => {
  const where = JSON.parse(filter.where || "{}");
  return { ...(filter.text ? { text: filter.text } : {}), ...(Object.keys(where).length ? { where } : {}),
    ...(filter.sort ? { sort: filter.sort } : {}), ...(filter.trash ? { trashed: true } : {}) };
};
export async function loadTable({ id, filter }) {
  return api("table", { id: Number(id), ...wishOf(filter), limit: PAGE, offset: Number(filter.from || 0) });
}

function go({ id, filter }, changes) {
  const query = new URLSearchParams(Object.entries({ ...filter, from: "", ...changes }).filter(([, value]) => value &&
    value !== "{}")).toString();
  location.hash = `#/table/${id}${query ? `?${query}` : ""}`;
}

const cell = (field, row) => (field.type === "formula" ? valueWords(field, row.formulas[field.name]) : valueView(field,
  row.fields[field.name]));

export function tableView({ table, rows, total, views, rules, people }, { filter }) {
  const [sorted, way] = (filter.sort || "title").split(":");
  const where = JSON.parse(filter.where || "{}");
  const columns = table.fields.filter(field => !filter.columns || filter.columns.split("|").includes(field.name));
  const head = (name, words) => html`<th><button type="button" data-act="tb-sort" data-name="${name}">${words}${sorted === name ?
    (way === "desc" ? " ↓" : " ↑") : ""}</button></th>`;
  const from = Number(filter.from || 0);
  const conditions = Object.entries(where).map(([name, value]) =>
    html`<button type="button" class="chipbutton on" data-act="tb-unfilter" data-name="${name}" aria-label="Убрать отбор: ${name}">${name}: ${
    typeof value === "object" ? [value.from, value.to].map(edge => edge || "…").join(" – ") : value === true ? "да" : value} ✕</button>`);
  return html`<div class="overview wide"><p><a href="#/tables">Справочники</a> › ${table.title}</p>${table.note ?
    html`<p class="muted">${table.note}</p>` : ""}
    <div class="actions">${mayEdit(table.level) && !filter.trash ? act("tb-row", html`${icon("plus", 16)} Строка`, {}, "primary") : ""}
      <form data-form="tb-search" class="inline"><input type="search" name="text" value="${filter.text ||
        ""}" placeholder="Найти в справочнике" aria-label="Найти в справочнике"></form>
      ${act("tb-filter", "Отбор")}${act("tb-columns", "Столбцы")}<details class="tb-more"><summary class="ghost">Ещё</summary><div class="tb-menu">
        ${act("tb-view-save", "Сохранить этот вид")}${act("tb-save-csv", "Скачать CSV")}${mayEdit(table.level) &&
          canEdit() ? html`${act("tb-csv", "Добавить из CSV", { table: table.id })}${act("tb-fields", "Поля")}
        ${act("tb-rules", `Правила · ${rules.length}`)}${act("tb-form", "Сделать форму")}` : ""}${act("tb-trash",
          filter.trash ? "Назад к строкам" : "Корзина строк")}
        ${table.level === "manage" ? html`${act("tb-edit", "Название")}${act("tb-people",
          `Кто видит${people?.length ? ` · ${people.length}` : ""}`)}${act("tb-remove", "Убрать справочник", {},
            "ghost danger")}` : ""}</div></details></div>
    <div class="filters flat">${views.map(view => html`<span class="tb-view"><button type="button" class="chipbutton" data-act="tb-view" data-id="${view.id}">${view.title}${view.shared ? "" : icon("lock", 12)}</button>${
      view.is_mine || table.level === "manage" ? html`<button type="button" class="fld-off" data-act="tb-view-remove" data-id="${view.id}" aria-label="Убрать вид ${view.title}">✕</button>` : ""}</span>`)}${conditions}
      <span class="muted total">${plural(total, "строка", "строки", "строк")}${filter.trash ? " в корзине" : ""}</span></div>
    ${rows.length ? html`<div class="sheetbox"><table class="sheet"><thead><tr>${head("title",
      "Название")}${columns.map(field => field.type === "formula" ? html`<th>${field.name}</th>` : head(field.name,
        field.name))}</tr></thead>
      <tbody>${rows.map(row => html`<tr><th scope="row">${filter.trash ?
        html`${row.title} ${mayEdit(table.level) ? act("tb-row-back", "Вернуть", { id: row.id },
          "ghost small") : ""}` : html`<a href="#/row/${row.id}">${row.title}
        ${row.access === "closed" ? icon("lock", 13) : ""}</a>`}</th>${columns.map(field => html`<td>${cell(field,
          row)}</td>`)}</tr>`)}</tbody></table></div>
      ${total > PAGE ? html`<div class="actions">${from ? act("tb-page", "← Назад", { from: from - PAGE }) : ""}<span class="muted">${from +
        1}–${from + rows.length} из ${total}</span>${from + rows.length < total
        ? act("tb-page", "Дальше →", { from: from + PAGE }) : ""}</div>` : ""}`
      : empty(filter.trash ? "Корзина пуста" : "Строк нет", filter.text ||
        conditions.length ? "Под отбор ничего не подходит." : "Добавь первую строку или залей файл CSV.")}</div>`;
}

// ------------------------------------------------------------ the card of a row

export const loadRow = ({ id }) => api("row", { id });
export const rowTitle = extra => extra && extra.row.title;
export function rowView({ row, level, table, items, notes, files, history, people }) {
  const place = { kind: "row", thing: row.id };
  return html`<div class="overview"><p><a href="#/tables">Справочники</a> › <a href="#/table/${table.id}">${table.title}</a></p>
    <section class="panelbox"><h2>${row.title} ${row.access === "closed" ? icon("lock",
      16) : ""}</h2><div class="fld-list">${table.fields.map(field =>
        html`<div class="fld-row"><span class="fld-name" title="${field.note || ""}">${field.name}</span>
      <span class="grow">${cell(field, row) || "–"}</span></div>`)}</div>
      ${mayEdit(level) ? html`<div class="actions">${act("tb-row-edit", "Изменить", {}, "primary")}${level === "manage" ?
        act("tb-row-people", people?.length ? `Кто видит · ${people.length}` : "Кто видит") : ""}
        ${act("tb-row-trash", "В корзину", {}, "ghost danger")}</div>` : ""}</section>
    <section class="panelbox"><h3>Работы с этой строкой</h3>${items.length ?
      items.map(item => html`<div class="linkline"><a href="#/item/${item.code}"><span class="code">${item.code}</span> ${item.title}</a>
      <span class="muted">${item.field}</span></div>`) : html`<p class="muted">Пока ни одна запись не ссылается сюда.</p>`}</section>
    ${filesBox(files, place)}${notesBox(notes, place)}${historyBox(history,
      { title: "название", created: "заведена", trashed: "корзина", file: "файл" })}</div>`;
}

const typedValue = (field, value) => (field.type === "date" && field.form === "time" ? value.replace("T", " ") : value);
const askRow = (title, fields, row) => ask({ title, fields: [{ name: "row_title", title: "Название", required: true, value: row?.title ||
  "" },
  ...fields.filter(isTyped).map((field, index) => askLine(field, row?.fields[field.name], `field${index}`))] });
const readRow = (fields, values) => ({ title: values.row_title,
  fields: Object.fromEntries(fields.filter(isTyped).map((field, index) => [field.name, typedValue(field, values[`field${index}`])])) });

// ------------------------------------------------------------ windows of a table

function tableFields(table) {
  const again = async (definitions, renamed) => {
    if (renamed) {
      await api("table_field_rename", { id: table.id, ...renamed });
    }
    await api("table_save", { id: table.id, fields: definitions });
  };
  const edit = (values, index) => fieldWindow({ title: index === undefined ? "Новое поле" : "Поле справочника",
    ...(index === undefined ? {} : { field: values.fields[index] }), types: ROW_TYPES, fields: values.fields,
    async save(definition) {
      const next = [...values.fields];
      const old = next[index];
      next.splice(index === undefined ? next.length : index, 1, definition);
      await again(next, old && old.name !== definition.name ? { from: old.name, to: definition.name } : null);
      values.fields = next;
    } });
  return openForm({ title: `Поля: ${table.title}`, start: { fields: table.fields }, read: (_, values) => values, button: "Готово",
    save: async () => true,
    draw: ({ fields }) => html`<div class="fld-list">${fields.map((field,
      index) => html`<div class="fld-row"><span class="fld-name">${field.name}</span><span class="grow muted">${TYPE_WORDS[field.type]}</span><button type="button"
      class="ghost small" data-win="edit" data-index="${index}">Изменить</button><button type="button" class="ghost small" data-win="remove" data-index="${index}">Убрать</button></div>`)}</div>
      <button type="button" class="ghost" data-win="edit">+ Поле</button><p class="muted">Убранное поле пропадает из справочника, его значения в строках больше не видны.</p>`,
    actions: { edit: (values, { index }) => edit(values, index === undefined ? undefined : Number(index)), async remove(values, { index }) {
      if (await askSure(`Убрать поле «${values.fields[index].name}»?`, "Значения в строках больше не будут видны.", "Убрать")) {
        const next = values.fields.filter((_, place) => place !== Number(index));
        if (await attempt(async () => (await again(next), true))) {
          values.fields = next;
        }
      }
    } } });
}

function rulesWindow({ table, rules }) {
  const fresh = { title: "", event: "added", condition: {}, action: {}, enabled: 0 };
  const names = table.fields.filter(field => isTyped(field));
  const edit = async rule => {
    const [when = ""] = Object.keys(rule.condition);
    const [fills = ""] = Object.keys(rule.action.set || {});
    const values = await ask({ title: rule.id ? "Правило" : "Новое правило",
      fields: [{ name: "title", title: "Название", value: rule.title, required: true },
      { name: "event", title: "Когда", value: rule.event, options: [["added", "строка появилась"], ["changed", "строку изменили"]] },
      { name: "when", title: "Если поле", value: when, options: [["", "любое"], ...names.map(field => [field.name, field.name])] },
        { name: "is", title: "стало таким", value: rule.condition[when] || "" },
      { name: "fills", title: "Записать в поле", value: fills, options: [["", "ничего"], ...names.map(field => [field.name, field.name])] },
        { name: "with", title: "значение", value: rule.action.set?.[fills] ?? "" },
      { name: "project", title: "Завести задачу в", value: rule.action.task?.project || "",
        options: [["", "не заводить"], ...state.start.projects.filter(project => project.status === "active").map(project => [project.key,
          project.title])] },
      { name: "task", title: "Название задачи", value: rule.action.task?.title || "{строка}", hint: "{строка} заменится названием строки" },
      { name: "notify", title: "Позвать", type: "checks", value: rule.action.notify || [],
        options: state.start.people.filter(person => person.active && person.role !== "guest").map(person => [person.id, person.name]) },
      { name: "enabled", title: "Включено", type: "flag", value: !!rule.enabled }] });
    if (values) {
      await attempt(() => api("table_rule_save", { ...(rule.id ? { id: rule.id } : {}), table: table.id, title: values.title,
        event: values.event, enabled: values.enabled,
        condition: values.when ? { [values.when]: values.is } : {},
          action: { ...(values.fills ? { set: { [values.fills]: values.with } } : {}),
          ...(values.project ? { task: { project: values.project, title: values.task } } : {}),
            ...(values.notify.length ? { notify: values.notify } : {}) } }));
    }
  };
  const again = async values => {
    values.rules = (await api("table", { id: table.id, limit: 1 })).rules;
  };
  return openForm({ title: `Правила: ${table.title}`, start: { rules }, read: (_, values) => values, button: "Готово",
    save: async () => true,
    draw: values => html`<div class="fld-list">${values.rules.map((rule,
      index) => html`<div class="fld-row"><span class="fld-name">${rule.title}</span><span class="grow muted">${rule.enabled ?
        "включено" : "выключено"}</span>
      <button type="button" class="ghost small" data-win="edit" data-index="${index}">Изменить</button><button type="button" class="ghost small" data-win="remove" data-index="${index}">Убрать</button></div>`)}</div>
      ${values.rules.length ? "" : html`<p class="muted">Правил нет. Новое правило выключено, пока его не включат.</p>`}<button type="button" class="ghost" data-win="edit">+ Правило</button>`,
    actions: { async edit(values, { index }) {
      await edit(index === undefined ? fresh : values.rules[index]);
      await again(values);
    }, async remove(values, { index }) {
      await attempt(() => api("table_rule_remove", { table: table.id, id: values.rules[index].id }));
      await again(values);
    } } });
}

// First a look at what was understood; the kind of every column can be changed, a column can be left out.
async function loadCsv(tableId, title) {
  const picker = Object.assign(document.createElement("input"), { type: "file", accept: ".csv,.tsv,.txt" });
  picker.addEventListener("change", () => attempt(async () => {
    const text = await picker.files[0].text();
    const place = tableId ? { table: Number(tableId) } : { title };
    const first = await api("table_load", { text, ...place });
    const types = [["", "не брать"], ["title", "название строки"],
      ...ROW_TYPES.filter(type => !["formula", "people"].includes(type)).map(type => [type, TYPE_WORDS[type]])];
    const done = await openForm({ title: "Загрузить файл", button: "Загрузить",
      start: { ...first, name: title || picker.files[0].name.replace(/\.\w+$/, "") },
      read: (form, values) => ({ ...values, name: form.elements.table_title?.value ?? values.name,
        types: new FormData(form).getAll("column") }),
      draw: values => html`${tableId ? "" : typed("Название справочника", "table_title", values.name,
        "required maxlength=\"40\"")}<p class="muted">Строк к загрузке: ${values.total}.${values.failed.length
        ? ` Не подойдут: ${values.failed.length}, например строка ${values.failed[0].line}: ${values.failed[0].error}.` : ""}</p>
        <div class="sheetbox"><table class="sheet"><thead><tr>${first.columns.map((column,
          index) => html`<th>${column.name}<br><select name="column" aria-label="Вид столбца ${column.name}">${types.map(([key, words]) =>
          option(key, words, values.types ? values.types[index] : column.type))}</select></th>`)}</tr></thead><tbody>${values.rows.slice(0,
            5).map(row => html`<tr>${first.columns.map(column => html`<td>${column.type === "title" ? row.title
          : [row.fields[column.name] ?? ""].flat().join(", ")}</td>`)}</tr>`)}</tbody></table></div><button type="button" class="ghost" data-win="look">Проверить ещё раз</button>`,
      actions: { async look(values) {
        const answer = await attempt(() => api("table_load", { text, ...place, columns: columnsOf(first, values.types) }));
        Object.assign(values, answer ? { total: answer.total, failed: answer.failed } : {});
      } },
      save: values => api("table_load", { text, ...(tableId ? place : { title: values.name }), columns: columnsOf(first, values.types),
        apply: true }) });
    if (done) {
      toast(`Загружено строк: ${done.total}${done.failed.length ?
        `. Не вышло: ${done.failed.map(entry => `строка ${entry.line} (${entry.error})`).slice(0, 3).join("; ")}` : ""}`,
          { bad: done.failed.length > 0 });
      location.hash = `#/table/${done.id}`;
      changed();
    }
  }));
  picker.click();
}
const columnsOf = (first, types) => first.columns.map((column, index) => (types[index] ? { name: column.name, type: types[index] } : null));

const peopleLevels = (people, levels, title, text) => askLevels({ title, text, levels,
  rows: state.start.people.filter(person => person.active && person.role !== "guest" && person.id !== state.start.me.person).map(person =>
  [person.id, person.name, people.find(entry => entry.person === person.id)?.level || ""]) });

const FORM_TYPE = { text: "text", number: "number", money: "number", percent: "number", select: "select", multi: "multi", date: "date",
  flag: "flag", link: "url" };

export const TABLE_PAGE_ACTIONS = {
  async "tb-new"() {
    const values = await ask({ title: "Новый справочник", button: "Создать",
      fields: [{ name: "title", title: "Название", required: true }, { name: "note", title: "Что в нём", type: "area", rows: 2 }] });
    if (values) {
      const { id } = await api("table_save", values);
      location.hash = `#/table/${id}`;
    }
  },
  "tb-csv": ({ table }) => loadCsv(table, ""),
  async "tb-project"() {
    const values = await ask({ title: "Справочник из проекта", button: "Сделать",
      text: "Каждая запись станет строкой, свои поля станут полями справочника.", fields: [
      { name: "project", title: "Проект", options: state.start.projects.map(project => [project.key, project.title]) },
        { name: "title", title: "Название", hint: "Пусто = как у проекта" },
      { name: "archive", title: "Проект убрать в архив", type: "flag" }] });
    if (values) {
      const { id } = await api("table_from_project", { project: values.project, ...(values.title ? { title: values.title } : {}),
        archive: values.archive });
      location.hash = `#/table/${id}`;
    }
  },
  "tb-sort": ({ name }, { route }) => go(route, { sort: (route.filter.sort || "title") === name ? `${name}:desc` : name }),
  "tb-page": ({ from }, { route }) => go(route, { from }),
  "tb-trash": (_, { route }) => go(route, { trash: route.filter.trash ? "" : "1" }),
  "tb-unfilter"({ name }, { route }) {
    const { [name]: _, ...where } = JSON.parse(route.filter.where || "{}");
    go(route, { where: JSON.stringify(where) });
  },
  async "tb-filter"(_, { route, extra }) {
    const where = JSON.parse(route.filter.where || "{}");
    const fields = extra.table.fields.filter(isTyped);
    const isSpan = field => NUMBERS.includes(field.type) || field.type === "date";
    const values = await ask({ title: "Отбор", button: "Показать", fields: fields.flatMap((field, index) => {
      const type = NUMBERS.includes(field.type) ? "number" : "date";
      return isSpan(field) ? [{ name: `from${index}`, title: `${field.name}: от`, type, value: where[field.name]?.from },
        { name: `to${index}`, title: `${field.name}: до`, type, value: where[field.name]?.to }]
        : [{ name: `is${index}`, title: field.name, value: String(where[field.name] ?? ""),
          ...(field.options.length ? { options: [["", "любое"], ...field.options.map(name => [name, name])] }
          : field.type === "flag" ? { options: [["", "любое"], ["true", "да"], ["false", "нет"]] } : ["person",
            "people"].includes(field.type) ? { options: [["", "любой"],
              ...state.start.people.map(person => [person.id, person.name])] } : {}) }];
    }) });
    if (values) {
      go(route, { where: JSON.stringify(Object.fromEntries(fields.map((field, index) => [field.name,
        isSpan(field) ? (values[`from${index}`] || values[`to${index}`]) && { from: values[`from${index}`], to: values[`to${index}`] }
        : values[`is${index}`]]).filter(([, value]) => value))) });
    }
  },
  async "tb-columns"(_, { route, extra }) {
    const names = extra.table.fields.map(field => field.name);
    const values = await ask({ title: "Столбцы", fields: [{ name: "columns", title: "Показывать", type: "checks",
      value: route.filter.columns ? route.filter.columns.split("|") : names, options: names.map(name => [name, name]) }] });
    if (values) {
      go(route, { columns: values.columns.length === names.length ? "" : values.columns.join("|") });
    }
  },
  async "tb-view-save"(_, { route, extra }) {
    const values = await ask({ title: "Сохранить вид", fields: [{ name: "title", title: "Название", required: true },
      ...(mayEdit(extra.table.level) ? [{ name: "shared", title: "Видят все", type: "flag" }] : [])] });
    if (values) {
      const { filter } = route;
      await api("table_view_save", { table: extra.table.id, title: values.title, shared: !!values.shared,
        settings: { text: filter.text || "", where: JSON.parse(filter.where || "{}"), sort: filter.sort || "",
        columns: filter.columns ? filter.columns.split("|") : [] } });
      changed();
    }
  },
  "tb-view"({ id }, { route, extra }) {
    const { settings } = extra.views.find(view => view.id === Number(id));
    go({ id: route.id, filter: {} }, { text: settings.text, where: JSON.stringify(settings.where), sort: settings.sort,
      columns: settings.columns.join("|") });
  },
  async "tb-view-remove"({ id }, { extra }) {
    await api("table_view_remove", { table: extra.table.id, id: Number(id) });
    changed();
  },
  async "tb-fields"(_, { extra }) {
    await tableFields(extra.table);
    changed();
  },
  async "tb-rules"(_, { extra }) {
    await rulesWindow(extra);
    changed();
  },
  async "tb-form"(_, { extra }) {
    const { table } = extra;
    const values = await ask({ title: "Форма для справочника", button: "Сделать",
      text: "Каждый ответ станет строкой. Вопросы берутся из полей, потом их можно поправить в «Формах» проекта.", fields: [
      { name: "title", title: "Название формы", required: true, value: table.title },
        { name: "project", title: "В каком проекте её держать",
          options: state.start.projects.filter(project => project.status === "active").map(project => [project.key, project.title]) },
      { name: "access", title: "Кто отвечает", options: [["team", "только свои"], ["link", "любой, у кого есть ссылка"]] }] });
    if (values) {
      const questions = [{ name: "Название", type: "text", goes_to: "title", required: true },
        ...table.fields.filter(field => FORM_TYPE[field.type]).map(field => ({ name: field.name, type: FORM_TYPE[field.type],
        goes_to: `custom:${field.name}`, options: field.options }))];
      const { id } = await api("form_save", { ...values, questions, data_table: table.id });
      location.hash = `#/form/${id}`;
    }
  },
  async "tb-edit"(_, { extra }) {
    const values = await ask({ title: "Справочник", fields: [{ name: "title", title: "Название", required: true, value: extra.table.title },
      { name: "note", title: "Что в нём", type: "area", rows: 2, value: extra.table.note }] });
    if (values) {
      await api("table_save", { id: extra.table.id, ...values });
      changed();
    }
  },
  async "tb-people"(_, { extra }) {
    const { table, people } = extra;
    const values = await ask({ title: "Кто видит справочник", button: "Дальше",
      fields: [{ name: "access", title: "Открыт", value: table.access,
        options: [["studio", "всей студии"], ["closed", "только названным людям"]] },
      { name: "studio_level", title: "Если всей студии, то она", value: table.studio_level,
        options: [["view", "только смотрит"], ["edit", "меняет строки"]] }] });
    const levels = values && await peopleLevels(people || [],
      [["", values.access === "closed" ? "не видит" : "как вся студия"], ...Object.entries(LEVEL)], "Люди справочника",
        "Названным людям можно дать больше, чем всей студии.");
    if (levels) {
      await api("table_save", { id: table.id, ...values, people: levelsToPeople(levels) });
      changed();
    }
  },
  async "tb-remove"(_, { extra }) {
    const { id, title } = extra.table;
    if (await askSure(`Убрать справочник «${title}»?`, "Он уйдёт в корзину вместе со строками. Записи, которые на него ссылались, останутся.", "Убрать")) {
      await api("table_trash", { id });
      toast("Справочник в корзине", { action: "Вернуть", onAction: async () => {
        await attempt(() => api("table_trash", { id, back: true }));
        changed();
      } });
      location.hash = "#/tables";
    }
  },
  async "tb-save-csv"(_, { route, extra }) {
    const { table, total } = extra;
    const rows = [];
    while (rows.length < total) {
      const page = await api("table", { id: table.id, ...wishOf(route.filter), limit: PAGE, offset: rows.length });
      rows.push(...page.rows);
      if (!page.rows.length) {
        break;
      }
    }
    saveFile(`${table.title} ${isoDate(new Date())}.csv`, `\uFEFF${[["Название", ...table.fields.map(field => field.name)],
      ...rows.map(row => [row.title, ...table.fields.map(field =>
      field.type === "formula" ? row.formulas[field.name] ?? "" : field.type === "person" ? personName(row.fields[field.name] ||
        "") : [row.fields[field.name] ?? ""].flat().join(", "))])].map(csvLine).join("\r\n")}`, "text/csv");
  },
  async "tb-row"(_, { extra }) {
    const values = await askRow("Новая строка", extra.table.fields);
    if (values) {
      await api("row_save", { table: extra.table.id, ...readRow(extra.table.fields, values) });
      changed();
    }
  },
  async "tb-row-edit"(_, { extra }) {
    const values = await askRow(extra.row.title, extra.table.fields, extra.row);
    if (values) {
      await api("row_save", { id: String(extra.row.id), rev: extra.row.rev, ...readRow(extra.table.fields, values) });
      changed();
    }
  },
  async "tb-row-people"(_, { extra }) {
    const { row, people } = extra;
    const values = await ask({ title: "Кто видит эту строку", button: "Дальше",
      fields: [{ name: "who", title: "Строка", value: row.access || "open",
        options: [["open", "открыта всем, кому открыт справочник"], ["closed", "только названным людям"]] }] });
    const levels = values?.who === "closed" ? await peopleLevels(people || [], [["", "не видит"], ["view", "смотрит"], ["edit", "меняет"]],
      "Люди строки", "Ведущие справочника видят её всегда.") : values && {};
    if (levels) {
      await api("row_access", { id: String(row.id), closed: values.who === "closed", people: levelsToPeople(levels) });
      changed();
    }
  },
  async "tb-row-trash"(_, { extra }) {
    const id = String(extra.row.id);
    await api("row_trash", { id });
    toast("Строка в корзине", { action: "Вернуть", onAction: async () => {
      await attempt(() => api("row_trash", { id, back: true }));
      changed();
    } });
    location.hash = `#/table/${extra.table.id}`;
  },
  async "tb-row-back"({ id }) {
    await api("row_trash", { id, back: true });
    changed();
  },
};

export const TABLE_PAGE_FORMS = {
  "tb-search": (form, { route }) => go(route, { text: form.elements.text.value.trim() }),
};
