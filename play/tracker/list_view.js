// «Список» and «Доска» (block W): groups by any field in one or two steps, folded groups, subtasks under their records, sections with their menu,
// columns of a board by any field with options. Rows and tiles themselves are drawn in views.js.
import { html, raw } from "tracker/base";
import { canEdit, isClosed, label, loadItems, personName, projectTitle, state, statusesOf, vocabulary } from "tracker/api";
import { empty, PRIORITY_LABEL, row, tile } from "tracker/views";
import { kindOf, ownKinds, stageTitle } from "tracker/kinds_look";

export const GROUPS = { status: "по статусу", section: "по разделам", priority: "по приоритету", assignee: "по людям", type: "по типу", project: "по проектам",
  version: "по версии", due_date: "по сроку", kind: "по своему виду", stage: "по своему состоянию", none: "без групп" };
const BOARD_GROUPS = ["status", "section", "priority", "assignee", "version"];
const MOST_TILES = 200;

export const fieldsOf = project => state.start.projects.find(entry => entry.key === project)?.custom_fields || [];
const groupFields = project => fieldsOf(project).filter(field => ["select", "person", "flag"].includes(field.type));

export function groupOptions(view, chosen, project = "") {
  const names = view === "board" ? BOARD_GROUPS : Object.keys(GROUPS);
  const own = groupFields(project).filter(field => view !== "board" || field.type === "select");
  return [...names.map(name => [name, GROUPS[name]]), ...own.map(field => [`own.${field.name}`, `по полю «${field.name}»`])]
    .map(([name, title]) => html`<option value="${name}" ${name === chosen ? raw("selected") : ""}>${title}</option>`);
}

// ---------------------------------------------------------------- what a person folded and how they put the groups

const placeKey = (project, by) => `studio_groups_${project}|${by}`;
export const groupLook = (project, by) => ({ folded: [], order: [], ...JSON.parse(localStorage.getItem(placeKey(project, by)) || "{}") });
export const keepGroupLook = (project, by, look) => localStorage.setItem(placeKey(project, by), JSON.stringify(look));

// ---------------------------------------------------------------- groups

function groupKey(item, by, project) {
  if (by === "section") {
    return String((project && item.project !== project ? item.sections_in?.[project] : item.section) || "");
  }
  if (by.startsWith("own.")) {
    return String(item.custom?.[by.slice(4)] ?? "");
  }
  return by === "none" ? "" : by === "version" ? item.target || item.found_in || "" : item[by] || "";
}

export function groupsOf(items, by, sections = [], project = "") {
  const field = by.startsWith("own.") ? fieldsOf(project).find(entry => entry.name === by.slice(4)) : null;
  const statuses = [...new Set([...vocabulary().work_statuses, ...vocabulary().idea_statuses])];
  const present = [...new Set(items.map(item => groupKey(item, by, project)))];
  const known = { status: statuses, priority: vocabulary().priorities, type: Object.keys(vocabulary().types), section: ["", ...sections.map(section => String(section.id))],
    kind: [...ownKinds().map(kind => kind.id), ""], stage: [...new Set(ownKinds().flatMap(kind => kind.states.map(entry => entry.id))), ""], none: [""] }[by]
    || (field?.type === "select" ? [...field.options, ""] : field?.type === "flag" ? ["true", ""] : present.sort((first, second) => !first - !second || first.localeCompare(second, "ru")));
  const names = { status: label, priority: key => PRIORITY_LABEL[key], type: key => vocabulary().types[key], assignee: key => key ? personName(key) : "Никому",
    project: key => key ? projectTitle(key) : "Без проекта", version: key => key || "Без версии", due_date: key => key || "Без срока", none: () => "Все",
    section: key => key ? sections.find(section => String(section.id) === key)?.title || "Раздел" : "Без раздела",
    kind: key => key ? kindOf(key)?.title || key : "Обычные", stage: key => key ? stageTitle(key) : "Обычные состояния" }[by]
    || (key => !key ? `Без «${field?.name || by.slice(4)}»` : field?.type === "person" ? personName(key) : field?.type === "flag" ? field.name : key);
  const { order } = groupLook(project, by);
  const place = key => order.includes(key) ? order.indexOf(key) : order.length;
  const keys = [...new Set([...known, ...present])];
  return keys.map((key, index) => ({ key, index })).sort((first, second) => place(first.key) - place(second.key) || first.index - second.index)
    .map(({ key }) => ({ key, title: names(key), items: items.filter(item => groupKey(item, by, project) === key) }));
}

const CAN_DROP = ["status", "section", "priority", "assignee", "type", "version", "project", "due_date", "kind", "stage"];
const dropOf = (by, key) => CAN_DROP.includes(by) || by.startsWith("own.") ? raw(`data-drop-field="${by === "version" ? "target" : by.replaceAll("\"", "&quot;")}" data-drop-value="${String(key).replaceAll("\"", "&quot;")}"`) : "";

export function quickAdd(group, by) {
  const usable = ["status", "section", "priority", "assignee", "type", "none", "due_date"].includes(by) || by.startsWith("own.");
  return usable && !isClosed(group.key) && canEdit() ? html`<form class="quick" data-quick data-field="${by}" data-value="${group.key}">
    <input name="title" placeholder="+ Добавить и Enter" aria-label="Новая запись: ${group.title}" maxlength="300" autocomplete="off"></form>` : "";
}

// ---------------------------------------------------------------- subtasks under their records

const unfolded = new Set();
export const isUnfolded = code => unfolded.has(code);
export const toggleChildren = code => unfolded[unfolded.has(code) ? "delete" : "add"](code);

export async function loadChildren({ project, filter }) {
  const wanted = filter.nest ? [{ field: "parent", is: "filled" }, ...(project ? [{ field: "project", is: "equal", value: project }] : [])]
    : [{ field: "parent", is: "any", value: [...unfolded].slice(0, 60) }];
  return filter.nest || unfolded.size ? { children: (await loadItems({ status: "all", sort: "position", where: { all: wanted } })).items } : {};
}

function withChildren(item, children, isAll, look, depth = 0) {
  const isOpen = isAll || unfolded.has(item.code);
  const below = isOpen ? children.filter(child => child.parent === item.code) : [];
  const lead = item.subtasks ? html`<button type="button" class="ghost wk-unfold" data-unfold="${item.code}" aria-expanded="${isOpen}" aria-label="Подзадачи ${item.code}: ${item.subtasks}">${isOpen ? "▾" : "▸"}</button>` : "";
  return html`${row(item, { ...look, lead, depth })}${depth < 5 ? below.map(child => withChildren(child, children, isAll, look, depth + 1)) : ""}`;
}

// ---------------------------------------------------------------- the list

function headOf(group, by, project, isFolded, level) {
  const isMine = canEdit() && by === "section" && project;
  return html`<h3 class="wk-head"><button type="button" class="ghost wk-fold" data-fold="${group.key}" data-by="${by}" aria-expanded="${!isFolded}" aria-label="${isFolded ? "Раскрыть" : "Свернуть"}: ${group.title}">${isFolded
    ? "▸" : "▾"}</button>${group.title} <span class="count">${group.items.length}</span>${level ? "" : html`<button type="button" class="ghost small wk-groupmenu" data-group-menu="${group.key}" data-by="${by}"
      ${isMine && group.key && state.start.has_work ? raw("data-lightning") : ""} aria-label="Ещё: ${group.title}"></button>`}</h3>`;
}

export function listView(items, { group, sections, project, filter = {} }, extra = null) {
  const by = GROUPS[group] || group?.startsWith("own.") ? group : "status";
  const second = filter.group2 && filter.group2 !== by ? filter.group2 : "";
  const children = extra?.children || [];
  const isAll = !!filter.nest;
  const inside = new Set(children.filter(child => isAll || unfolded.has(child.parent)).map(child => child.code));
  const shown = new Set(items.map(item => item.code));
  const top = items.filter(item => !(inside.has(item.code) && shown.has(item.parent)));
  const groups = groupsOf(top, by, sections, project).filter(entry => entry.items.length || by === "section" || filter.empty);
  if (!groups.length || (!items.length && by !== "section")) {
    return empty("Здесь пусто", "Ничего не подходит под фильтр. Новая запись: кнопка «+ Создать».");
  }
  const { folded } = groupLook(project, by);
  const lines = list => list.map(item => withChildren(item, children, isAll, { project: !project }));
  return html`<div class="list">${groups.map(entry => html`<section class="group" ${dropOf(by, entry.key)}>
    ${by === "none" ? "" : headOf(entry, by, project, folded.includes(entry.key), 0)}
    ${folded.includes(entry.key) ? "" : html`${second ? groupsOf(entry.items, second, sections, project).filter(inner => inner.items.length || filter.empty).map(inner => html`<div class="wk-second"><h4>${inner.title}
      <span class="count">${inner.items.length}</span></h4>${lines(inner.items)}</div>`) : lines(entry.items)}${quickAdd(entry, by)}`}</section>`)}
    ${by === "section" && project && canEdit() ? html`<form class="quick wk-newsection" data-form="section-new"><input name="title" placeholder="+ Раздел и Enter" aria-label="Новый раздел" maxlength="80" autocomplete="off"></form>` : ""}</div>`;
}

// ---------------------------------------------------------------- the board

export function boardView(items, { group, sections, project, type, filter = {} }, extra = null) {
  const kind = kindOf(filter.kind);
  // The board of one own type stands in the columns of its own states.
  const by = ["section", "priority", "assignee", "version"].includes(group) || group?.startsWith("own.") ? group : kind ? "stage" : "status";
  let columns = groupsOf(items, by, sections, project);
  if (by === "stage") {
    columns = columns.filter(column => kind.states.some(entry => entry.id === column.key)).sort((first, second) => kind.states.findIndex(entry => entry.id === first.key)
      - kind.states.findIndex(entry => entry.id === second.key));
  }
  if (by === "status") {
    const allowed = type ? statusesOf(type) : items.every(item => item.type === "idea") && items.length ? vocabulary().idea_statuses : vocabulary().work_statuses;
    columns = columns.filter(column => column.items.length || (allowed.includes(column.key) && !["duplicate", "triage", "rejected", "parked"].includes(column.key)));
  }
  if (by === "assignee") {
    const present = new Set(columns.map(column => column.key));
    const people = state.start.people.filter(person => person.active && !present.has(person.id));
    columns = [...columns, ...people.map(person => ({ key: person.id, title: person.name, items: [] }))];
  }
  const fields = extra?.settings?.card_fields;
  const { folded } = groupLook(project, by);
  return html`<div class="board">${columns.map(column => folded.includes(column.key) ? html`<section class="column wk-foldedcolumn" ${dropOf(by, column.key)}><button type="button" class="ghost" data-fold="${column.key}" data-by="${by}"
      aria-expanded="false" aria-label="Раскрыть: ${column.title}">▸ ${column.title} ${column.items.length}</button></section>` : html`<section class="column" ${dropOf(by, column.key)}>
    <h3>${column.title} <span class="count">${column.items.length}</span><button type="button" class="ghost small wk-groupmenu" data-group-menu="${column.key}" data-by="${by}" aria-label="Ещё: ${column.title}"></button></h3>
    <div class="tiles">${column.items.slice(0, MOST_TILES).map(item => tile(item, { project: !project, fields }))}</div>${quickAdd(column, by)}</section>`)}</div>`;
}

