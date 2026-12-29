// Block «fields» of the page: own fields, own types of records, tables, the view «Таблица», CSV files. The server's part:
// Tools/Tracker/core/block_fields.mjs.
import { changed, redraw } from "tracker/hooks";
import { html, icon, isoDate, shortDate } from "tracker/base";
import { api, attempt, canEdit, personName, state } from "tracker/api";
import { ask, option } from "tracker/dialogs";
import { tableView, toggleColumn } from "tracker/table";
import { loadChildren } from "tracker/list_view";
import { openCell, TABLE_ACTIONS } from "tracker/table_page";
import { askLine, valueView } from "tracker/field_look";
import { changeLine, kindLine, linkedLines, mineLines, ownLines, pressLine, privateLines } from "tracker/field_lines";
import { FIELD_ACTIONS, fieldsView, loadFields, loadStudio, setUsualKind, studioView } from "tracker/fields_page";
import { KIND_ACTIONS } from "tracker/kinds_page";
import { PEOPLE_FIELD_ACTIONS } from "tracker/people_fields";
import { defaultKind, kindOf, ownKinds } from "tracker/kinds_look";
import { loadMine, myFields, myValues } from "tracker/my_fields";
import { keepMenu, loadRow, loadTable, loadTables, rowTitle, rowView, TABLE_PAGE_ACTIONS, TABLE_PAGE_FORMS, tablesView,
  tableView as oneTableView } from "tracker/tables_page";
import { pickedThingFile, TALK_ACTIONS, TALK_FORMS } from "tracker/thing_talk";

// Values of projects and goals: read once when the page opens and after every change of them.
let things = { project: { fields: [], values: {} }, goal: { fields: [], values: {} } };
async function loadThings() {
  const [project, goal] = await Promise.all(["project", "goal"].map(kind => api("thing_fields", { kind }).catch(() => things[kind])));
  things = { project, goal };
}
const chips = (kind, subject) => {
  const { fields, values } = things[kind];
  const filled = fields.filter(field => valueView(field, values[subject]?.[field.id]));
  return fields.length ? html`<p class="fld-chips">${filled.map(field =>
    html`<span><span class="muted">${field.name}:</span> ${valueView(field, values[subject][field.id])}</span>`)}
    ${canEdit() ? html`<button type="button" class="ghost small" data-act="thing-values" data-kind="${kind}" data-subject="${subject}">${filled.length ? "Изменить поля" : "Заполнить поля"}</button>` : ""}</p>` : "";
};
const day = time => (time ? shortDate(isoDate(new Date(time))) : "");
const person = label => (label ? personName(label.split("@")[0].split("/")[0]) : "");
const isMine = () => (location.hash || "#/my").startsWith("#/my");

function kindFilter(filter) {
  const kinds = ownKinds();
  const states = (filter.kind ? [kindOf(filter.kind)].filter(Boolean) : kinds).flatMap(kind => kind.states.map(entry => [entry.id,
    filter.kind ? entry.title : `${kind.title}: ${entry.title}`]));
  return kinds.length ? html`<label>Свой вид<select data-filter-select="kind">${[option("", "Любой", filter.kind),
    ...kinds.map(kind => option(kind.id, kind.title, filter.kind))]}</select></label>
    <label>Своё состояние<select data-filter-select="stage">${[option("", "Любое", filter.stage),
      ...states.map(([id, title]) => option(id, title, filter.stage))]}</select></label>` : "";
}
function multiFilter(filter, { project }) {
  return (state.start.projects.find(entry => entry.key === project)?.custom_fields ||
    []).filter(field => field.type === "multi").map(field => {
    const [, mode = "", list = ""] = (filter[`own.${field.name}`] || "").match(/^(any|all|exact):(.*)$/) || [];
    return html`<label>${field.name}<button type="button" class="ghost" data-act="fld-multi" data-name="${field.name}">${mode ?
      `${{ any: "любой из", all: "все", exact: "ровно" }[mode]}: ${list.split("|").join(", ")}` : "Любое"}</button></label>`;
  });
}
function newKind(values) {
  const kinds = ownKinds().filter(kind => kind.base === values.type);
  const usual = defaultKind(values.project);
  return kinds.length ? html`<label class="fieldline"><span>Свой вид</span><select name="kind" data-new-kind>${[option("auto", usual &&
    usual.base === values.type ? `как в проекте: ${usual.title}` : "как в проекте", values.kind || "auto"),
    option("", "обычный", values.kind ?? "auto"), ...kinds.map(kind => option(kind.id, kind.title, values.kind))]}</select></label>` : "";
}

export default {
  pages: {
    fields: { title: "Поля", name: () => "Поля проекта", load: loadFields, view: fieldsView },
    kinds: { title: "Поля и виды студии", load: loadStudio, view: studioView },
    tables: { title: "Справочники", load: loadTables, view: tablesView },
    table: { title: "Справочник", name: extra => extra && extra.table.title, printed: true, load: loadTable, view: oneTableView },
    row: { title: "Строка", name: rowTitle, printed: true, load: loadRow, view: rowView },
  },
  tabs: { table: { title: "Таблица", order: 30, view: (items, options, extra) => tableView(items, options, extra), more: route => loadChildren(route) } },
  menu: [{ order: 65, hash: "#/tables", icon: "table", title: "Справочники", isOn: base => /^#\/(tables|table|row)\b/.test(base) },
    { group: "last", order: 35, hash: "#/kinds", icon: "flag", title: "Поля и виды" }],
  actions: { ...TABLE_ACTIONS, ...FIELD_ACTIONS, ...KIND_ACTIONS, ...PEOPLE_FIELD_ACTIONS, ...TABLE_PAGE_ACTIONS, ...TALK_ACTIONS,
    async "thing-values"({ kind, subject }) {
      const { fields, values } = things[kind];
      const now = values[subject] || {};
      const given = await ask({ title: "Поля", fields: fields.map(field => askLine(field, now[field.id], `field${field.id}`)) });
      if (given) {
        for (const field of fields.filter(entry => JSON.stringify(given[`field${entry.id}`]) !== JSON.stringify(now[entry.id] ??
          (["multi", "people"].includes(entry.type) ? [] : entry.type === "flag" ? false : "")))) {
          await attempt(() => api("thing_value_set", { kind, id: field.id, subject, value: { value: given[`field${field.id}`] } }));
        }
        await loadThings();
        changed();
      }
    },
    async "fld-multi"({ name }, { route }) {
      const field = state.start.projects.find(entry => entry.key === route.project).custom_fields.find(entry => entry.name === name);
      const [, mode = "any", list = ""] = (route.filter[`own.${name}`] || "").match(/^(any|all|exact):(.*)$/) || [];
      const values = await ask({ title: name, button: "Показать",
        fields: [{ name: "mode", title: "У записи есть", value: mode,
          options: [["any", "любой из отмеченных"], ["all", "все отмеченные сразу"], ["exact", "ровно эти и никаких других"]] },
        { name: "chosen", title: "Варианты", type: "checks", value: list.split("|"),
          options: field.options.map(entry => [entry, entry]) }] });
      if (values) {
        const query = new URLSearchParams(Object.entries({ ...route.filter,
          [`own.${name}`]: values.chosen.length ? `${values.mode}:${values.chosen.join("|")}` : "" }).filter(([, value]) => value));
        location.hash = `#/project/${encodeURIComponent(route.project)}/${route.view}?${query}`;
      }
    } },
  forms: { ...TABLE_PAGE_FORMS, ...TALK_FORMS },
  cardFields: [{ order: 5, view: kindLine }, { order: 90, view: ownLines }],
  cardParts: [{ order: 22, view: mineLines }, { order: 24, view: privateLines }, { order: 47, view: linkedLines }],
  aboutProject: [{ order: 20, view: ({ project }) => html`${chips("project",
    project.key)}<p><a class="ghost small" href="#/fields/${encodeURIComponent(project.key)}">${icon("table",
      14)} Поля и виды проекта</a></p>` }],
  aboutThing: [{ order: 20, view: (kind, thing) => kind === "goal" ? chips("goal", String(thing.id)) : "" }],
  marks: [{ order: 5, view: item => isMine() ? myFields().map(field => {
    const shown = valueView(field, myValues(item.code)[field.id]);
    return shown ? html`<span class="mark" title="${field.name}: видишь только ты">${shown}</span>` : "";
  }) : "" }],
  filters: [{ order: 10, view: kindFilter }, { order: 11, view: multiFilter }],
  filterNames: ["kind", "stage", "linked"],
  newFields: [{ order: 10, view: newKind }],
  columns: {
    updated: { title: "Изменено", value: item => item.updated, text: item => day(item.updated) },
    changed_by: { title: "Кто изменил", value: item => item.changed_by || "", text: item => person(item.changed_by) },
    closed: { title: "Закрыто", value: item => item.closed || "", text: item => day(item.closed) },
    closed_by: { title: "Кто закрыл", value: item => item.closed_by || "", text: item => person(item.closed_by) },
    kind: { title: "Свой вид", value: item => item.kind || "", text: item => kindOf(item.kind)?.title || "" },
  },
  fieldLabels: { kind: "свой вид", stage: "состояние", links: "связи" },
  help: [{ order: 20, view: () => html`<section class="panelbox"><h3>Свои поля и справочники</h3><ul><li><b>Поля</b>: «Обзор» проекта → «Поля и виды проекта». Цвета вариантов, формулы, связи с другими записями.</li>
    <li><b>Вид записи</b>: свои состояния и поля, например «Ролик» с «Монтажом» и «Озвучкой».</li><li><b>Справочники</b>: клиенты, места, товары. На строке видно все работы, где она стоит.</li></ul></section>` }],
  begin: () => {
    loadMine();
    loadThings();
  },
  click(event, shown) {
    const cell = event.target.closest("[data-cell]");
    if (cell) {
      openCell(cell, shown);
    }
    return !!cell;
  },
  drawn: keepMenu,
  // A form that is being filled in and the words after sending are not swept away by news.
  isBusy: () => !!document.querySelector(".publicform .form-sent") ||
    [...document.querySelectorAll(".publicform :is(input, textarea)")].some(field =>
      (["checkbox", "radio"].includes(field.type) ? field.checked : field.value)),
  cardClick: pressLine,
  cardChange: changeLine,
  keydown(event, shown) {
    const isCell = event.key === "Enter" && event.target.matches("[data-cell]");
    if (isCell) {
      event.preventDefault();
      openCell(event.target, shown);
    }
    return isCell;
  },
  change(target, { route }) {
    const { dataset } = target;
    if (dataset.columnPick) {
      toggleColumn(route.project, dataset.columnPick);
      redraw();
    } else if (dataset.usualKind) {
      attempt(() => setUsualKind(dataset.usualKind, target.value));
    } else if (dataset.thingFile) {
      attempt(() => pickedThingFile(target));
    }
    return !!(dataset.columnPick || dataset.usualKind || dataset.thingFile);
  },
};
