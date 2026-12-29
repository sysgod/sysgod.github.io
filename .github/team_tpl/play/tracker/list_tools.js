// What is done to a list as a whole (block W): the menu of a group and of a section, how the list is arranged, conditions with «and» and «or», ready
// filters, changes of many records at once. The address of the page keeps all of it, so a link shows the same list.
import { changed, redraw } from "tracker/hooks";
import { addDays, html, icon, isoDate, plural, raw, toast } from "tracker/base";
import { api, attempt, canEdit, label, state, vocabulary } from "tracker/api";
import { ask, field, option } from "tracker/dialogs";
import { askLine, isTyped } from "tracker/field_look";
import { showActions } from "tracker/access_kit";
import { fieldsOf, groupLook, groupOptions, groupsOf, keepGroupLook } from "tracker/list_view";
import { PRIORITY_LABEL } from "tracker/views";
import { editRule } from "tracker/rule_edit";
import { askPlace } from "tracker/item_menu";
import { splitLines } from "tracker/lines";

const activePeople = () => state.start.people.filter(person => person.active).map(person => [person.id, person.name]);

export function goWith(route, changes) {
  const query = new URLSearchParams(Object.entries({ ...route.filter, ...changes }).filter(([, value]) => value)).toString();
  const place = route.page === "items" ? `${route.project ? `project/${encodeURIComponent(route.project)}` : "all"}/${route.view}` : route.page;
  location.hash = `#/${place}${query ? `?${query}` : ""}`;
}

// ---------------------------------------------------------------- many lines become records

export async function addLines(route, field, value, given = "") {
  const values = await ask({ title: "Записи списком", button: "Создать", text: "Каждая строка станет записью. Точки, номера и галочки в начале уберутся сами.",
    fields: [{ name: "text", title: "Строки", type: "area", value: given, required: true }, ...(route.project ? [] : [{ name: "project", title: "Проект", options: state.start.projects.filter(project =>
      project.status === "active").map(project => [project.key, project.title]) }]), { name: "type", title: "Тип", value: route.filter.type || "task", options: Object.entries(vocabulary().types) }] });
  const titles = values ? splitLines(values.text) : [];
  if (!titles.length) {
    return;
  }
  const own = field?.startsWith("own.") ? { custom: { [field.slice(4)]: value } } : field && value && !["none", "type", "kind", "stage"].includes(field) ? { [field === "version" ? "target" : field]: field === "section" ? Number(value) : value } : {};
  const made = [];
  for (const title of titles) {
    const answer = await attempt(() => api("add", { type: values.type, project: route.project || values.project, title: title.replace(/^[A-Z]-\d+(\.\d+)?\s+/, ""), ...own }));
    if (!answer) {
      break;
    }
    made.push(answer.item.code);
  }
  changed();
  toast(`Создано: ${plural(made.length, "запись", "записи", "записей")}`, made.length ? { action: "Отменить", onAction: () => attempt(async () => {
    for (const code of made) {
      await api("trash", { code });
    }
    changed();
  }) } : {});
}

// ---------------------------------------------------------------- the menu of a group

async function moveSection(route, sections, id, step) {
  const index = sections.findIndex(section => section.id === id);
  const order = sections.map(section => section.id);
  order.splice(index + step, 0, ...order.splice(index, 1));
  for (const [place, section] of order.entries()) {
    await api("section_set", { key: route.project, id: section, position: (place + 1) * 1000 });
  }
}

// `before`: the section another one was dropped on.
export async function putSection(route, sections, id, before) {
  const from = sections.findIndex(section => section.id === id);
  const to = sections.findIndex(section => section.id === before);
  await moveSection(route, sections, id, to - from);
  changed();
}

async function copySection(route, section) {
  const values = await ask({ title: `Копия раздела «${section.title}»`, button: "Скопировать", fields: [{ name: "title", title: "Название копии", value: `${section.title} (копия)`, required: true },
    { name: "to", title: "В какой проект", value: route.project, options: state.start.projects.filter(project => project.status === "active").map(project => [project.key, project.title]) },
    { name: "items", title: "Вместе с записями", type: "flag", value: true }] });
  if (values) {
    const answer = await api("section_copy", { key: route.project, id: section.id, ...values });
    toast(`Раздел скопирован, записей: ${answer.items ?? 0}`);
    return true;
  }
  return false;
}

async function removeSection(route, section, others) {
  const values = await ask({ title: `Удалить раздел «${section.title}»?`, button: "Удалить", danger: true, fields: [{ name: "items", title: "Что с записями", options: [["keep", "оставить в проекте без раздела"],
    ...(others.length ? [["move", "перенести в другой раздел"]] : []), ["trash", "тоже удалить, в корзину"]] }, ...(others.length ? [{ name: "to", title: "Куда перенести", options: others.map(entry => [entry.id, entry.title]) }] : [])] });
  if (values) {
    await api("section_remove", { key: route.project, id: section.id, items: values.items, ...(values.items === "move" ? { to: Number(values.to) } : {}) });
    return true;
  }
  return false;
}

export function groupMenu({ groupMenu: key, by }, { route, items, extra }) {
  const { project } = route;
  const sections = extra?.sections || [];
  const section = by === "section" ? sections.find(entry => String(entry.id) === key) : null;
  const groups = groupsOf(items, by, sections, project);
  const group = groups.find(entry => entry.key === key);
  const look = groupLook(project, by);
  const keep = changes => () => {
    keepGroupLook(project, by, { ...look, ...changes });
    redraw();
    return false;
  };
  const index = sections.indexOf(section);
  const keys = groups.map(entry => entry.key);
  const shifted = step => {
    const order = [...keys];
    const from = order.indexOf(key);
    order.splice(from + step, 0, ...order.splice(from, 1));
    return keep({ order });
  };
  const isMine = section && canEdit();
  showActions(group?.title || "Группа", "", [
    isMine && ["⚡ Когда запись попала сюда: сделать само", () => editRule({ projects: [project], when: [{ on: "section", to: section.title }], title: `Пришло в «${section.title}»` }).then(Boolean)],
    canEdit() && ["Вставить записи списком", () => addLines(route, by, key).then(() => false)],
    canEdit() && group?.items.length && [`Выбрать все: ${group.items.length}`, () => {
      group.items.forEach(item => state.selected.add(item.code));
      redraw();
      return false;
    }],
    isMine && ["Переименовать раздел", async () => {
      const values = await ask({ title: "Раздел", fields: [{ name: "title", title: "Название", value: section.title, required: true }] });
      return values ? api("section_set", { key: project, id: section.id, title: values.title }) : false;
    }],
    isMine && index > 0 && ["Раздел выше", () => moveSection(route, sections, section.id, -1)],
    isMine && index < sections.length - 1 && ["Раздел ниже", () => moveSection(route, sections, section.id, 1)],
    isMine && ["Копия раздела", () => copySection(route, section)],
    by !== "section" && keys.indexOf(key) > 0 && ["Группа выше (только у меня)", shifted(-1)],
    by !== "section" && keys.indexOf(key) < keys.length - 1 && ["Группа ниже (только у меня)", shifted(1)],
    by !== "section" && look.order.length && ["Обычный порядок групп", keep({ order: [] })],
    ["Свернуть все", keep({ folded: keys })],
    look.folded.length && ["Раскрыть все", keep({ folded: [] })],
    isMine && ["Удалить раздел", () => removeSection(route, section, sections.filter(entry => entry !== section)), true],
  ].filter(Boolean));
}

export function foldGroup({ fold: key, by }, { route }) {
  const look = groupLook(route.project, by);
  keepGroupLook(route.project, by, { ...look, folded: look.folded.includes(key) ? look.folded.filter(entry => entry !== key) : [...look.folded, key] });
  redraw();
}

// ---------------------------------------------------------------- order and groups

const SORTS = { position: "свой порядок", due: "срок", start: "начало", priority: "приоритет", title: "название", assignee: "исполнитель", author: "кто завёл", project: "проект", status: "статус", type: "тип",
  created: "когда завели", updated: "когда меняли", closed: "когда закрыли", estimate: "оценка", section: "раздел", target: "версия" };

export async function arrange({ route }) {
  const { filter, project, view } = route;
  const own = fieldsOf(project).filter(field => !["formula", "lookup", "reference", "id", "timer"].includes(field.type)).map(field => [`own.${field.name}`, field.name]);
  const known = [["", "–"], ...Object.entries(SORTS), ...own].flatMap(([name, title]) => name && name !== "position" ? [[name, title], [`-${name}`, `${title}, наоборот`]] : [[name, title]]);
  const now = (filter.sort || "").split(",");
  const groups = groupOptions(view, "", project).map(entry => entry.text.match(/value="([^"]*)"\s*>([^<]*)/)).map(([, name, title]) => [name.replaceAll("&quot;", "\""), title]);
  const values = await ask({ title: "Порядок и группы", button: "Показать", fields: [
    ...(["list", "board", "table"].includes(view) ? [{ name: "group", title: view === "board" ? "Колонки" : "Группы", value: filter.group || (view === "table" ? "none" : "status"), options: groups }] : []),
    ...(view === "list" ? [{ name: "group2", title: "Внутри группы ещё", value: filter.group2 || "", options: [["", "без второй ступени"], ...groups.filter(([name]) => name !== "none")] },
      { name: "empty", title: "Показать пустые группы", type: "flag", value: filter.empty }] : []),
    ...(view === "board" ? [] : [{ name: "nest", title: "Подзадачи раскрыты под своими записями", type: "flag", value: filter.nest }]),
    { name: "first", title: "Сначала по", value: now[0] || "", options: known }, { name: "second", title: "Потом по", value: now[1] || "", options: known }, { name: "third", title: "И ещё по", value: now[2] || "", options: known }] });
  if (values) {
    goWith(route, { ...("group" in values ? { group: values.group === (view === "table" ? "none" : "status") ? "" : values.group } : {}), group2: values.group2 || "", empty: values.empty ? "1" : "", nest: values.nest ? "1" : "",
      sort: [values.first, values.second, values.third].filter(Boolean).join(",") });
  }
}

// ---------------------------------------------------------------- ready filters

export const QUICK = {
  mine: { title: "Мои", filter: { assignee: "me" } }, given: { title: "Поручил я", filter: { author: "me" } },
  week: { title: "На этой неделе", filter: () => ({ due_after: isoDate(new Date()), due_before: addDays(isoDate(new Date()), 6) }) },
  late: { title: "Просрочены", filter: () => ({ due_before: addDays(isoDate(new Date()), -1) }) },
  nobody: { title: "Ничьи", filter: { assignee: "none" } }, waiting: { title: "Ждут других", filter: { waiting: "1" } },
};
const quickFilter = name => typeof QUICK[name].filter === "function" ? QUICK[name].filter() : QUICK[name].filter;
const isQuickOn = (name, filter) => Object.entries(quickFilter(name)).every(([key, value]) => filter[key] === value);
export const quickLine = filter => html`<div class="wk-quick">${Object.entries(QUICK).map(([name, { title }]) => html`<button type="button" class="chipbutton ${isQuickOn(name, filter) ? "on" : ""}" data-act="filter-quick" data-name="${name}">${title}</button>`)}</div>`;

export function toggleQuick(name, route) {
  const wanted = quickFilter(name);
  goWith(route, isQuickOn(name, route.filter) ? Object.fromEntries(Object.keys(wanted).map(key => [key, ""])) : wanted);
}

export const closedDays = filter => html`<label>Закрытые<select data-act-change="closed-days" aria-label="Показать закрытые">${[["", filter.status ? "по статусу" : "не показывать"], ["1", "за сегодня"], ["7", "за 7 дней"],
  ["14", "за 14 дней"], ["30", "за 30 дней"], ["90", "за 90 дней"]].map(([value, title]) => option(value, title, filter.recent_days || ""))}</select></label>`;

// ---------------------------------------------------------------- conditions

const SIGNS = { equal: "равно", not: "не равно", any: "одно из", none: "ни одно из", contains: "содержит", lacks: "не содержит", above: "больше или с даты", below: "меньше или до даты", between: "между", empty: "пусто", filled: "заполнено" };
const BY_KIND = { choice: ["equal", "not", "any", "none", "empty", "filled"], words: ["contains", "lacks", "equal", "empty", "filled"], number: ["equal", "above", "below", "between", "empty", "filled"],
  day: ["equal", "above", "below", "between", "empty", "filled"], there: ["filled", "empty"] };
const FIELDS = { title: ["Название", "words"], body: ["Описание", "words"], words: ["Слова под записью", "words"], status: ["Статус", "choice"], priority: ["Приоритет", "choice"], type: ["Тип", "choice"],
  assignee: ["Кому", "choice"], author: ["Кто завёл", "choice"], closed_by: ["Кто закрыл", "choice"], follower: ["Кто следит", "choice"], project: ["Проект", "choice"], section: ["Раздел", "choice"], tag: ["Метка", "words"],
  target: ["К версии", "words"], fixed_in: ["Исправлено в", "words"], place: ["Где", "words"], outer_id: ["Номер в другой системе", "words"], due_date: ["Срок", "day"], start_date: ["Начало", "day"], created: ["Заведена", "day"],
  updated: ["Менялась", "day"], closed: ["Закрыта", "day"], estimate: ["Оценка, минут", "number"], files: ["Файлы", "there"], comments: ["Комментарии", "there"], subtasks: ["Подзадачи", "there"], waits: ["Ждёт других", "there"] };
const TAG_SIGNS = ["equal", "not", "empty", "filled"];

const conditionFields = project => ({ ...FIELDS, ...Object.fromEntries(fieldsOf(project).filter(field => !["formula", "lookup", "reference", "id", "timer"].includes(field.type)).map(field => [`own.${field.name}`, [field.name,
  ["select", "multi", "person"].includes(field.type) ? "choice" : ["number", "money", "percent"].includes(field.type) ? "number" : field.type === "date" ? "day" : field.type === "flag" ? "there" : "words"]])) });

function choicesOf(field, project, sections) {
  const own = field.startsWith("own.") ? fieldsOf(project).find(entry => entry.name === field.slice(4)) : null;
  const people = [["me", "я"], ...activePeople()];
  return own ? own.type === "person" ? activePeople() : own.options.map(name => [name, name]) : { status: vocabulary().work_statuses.map(name => [name, label(name)]), priority: vocabulary().priorities.map(name => [name, PRIORITY_LABEL[name]]),
    type: Object.entries(vocabulary().types), section: sections.map(section => [section.id, section.title]), project: state.start.projects.map(entry => [entry.key, entry.title]) }[field] || people;
}

function valueControl({ field, is, value }, kind, project, sections, path) {
  const mark = raw(`data-where="${path}"`);
  if (["empty", "filled"].includes(is) || kind === "there") {
    return "";
  }
  if (kind === "choice") {
    const isMany = ["any", "none"].includes(is);
    const chosen = [value].flat().map(String);
    return html`<select ${mark} ${isMany ? raw("multiple size=\"4\"") : ""} aria-label="Значение">${choicesOf(field, project, sections).map(([key, title]) => html`<option value="${key}" ${chosen.includes(String(key)) ? raw("selected") : ""}>${title}</option>`)}</select>`;
  }
  // A day may be written with words: a saved search stays true tomorrow.
  const input = (entry, index) => kind === "day" ? html`<input ${mark} data-part="${index}" value="${entry ?? ""}" placeholder="2026-12-31, today, today-7" list="wk-days" aria-label="Дата">`
    : html`<input ${mark} data-part="${index}" type="${kind === "number" ? "number" : "text"}" step="any" value="${entry ?? ""}" aria-label="Значение">`;
  const pair = [value].flat();
  return is === "between" ? html`${input(pair[0], 0)}${input(pair[1], 1)}` : input(pair[0], 0);
}

const EMPTY = () => ({ field: "assignee", is: "equal", value: "me" });

export function readWhere(filter) {
  try {
    const kept = JSON.parse(filter.where || "null");
    return kept && (kept.all || kept.any) ? kept : { all: [] };
  } catch {
    return { all: [] };
  }
}

// One group of conditions with smaller groups inside: «(A and B) or C». -> the conditions, "" for none, null when closed.
export function askWhere({ where, project, sections = [] }) {
  const tree = structuredClone(where);
  const [sign] = Object.keys(tree);
  const root = { sign, list: tree[sign].map(entry => entry.all || entry.any ? { sign: entry.all ? "all" : "any", list: entry.all || entry.any } : entry) };
  if (!root.list.length) {
    root.list.push(EMPTY());
  }
  const fields = conditionFields(project);
  const window_ = Object.assign(document.createElement("dialog"), { className: "dialog wide" });
  const nodeAt = path => path.split(".").reduce((node, index) => node.list[Number(index)], root);
  const line = (entry, path) => {
    const [, kind] = fields[entry.field] || ["", "words"];
    const signs = entry.field === "tag" ? TAG_SIGNS : BY_KIND[kind];
    return html`<div class="wk-condition"><select data-where-field="${path}" aria-label="Поле">${Object.entries(fields).map(([name, [title]]) => option(name, title, entry.field))}</select>
      <select data-where-sign="${path}" aria-label="Условие">${signs.map(name => option(name, SIGNS[name], entry.is))}</select>${valueControl(entry, kind, project, sections, path)}
      <button type="button" class="ghost small" data-where-drop="${path}" aria-label="Убрать условие">✕</button></div>`;
  };
  const group = (node, path) => html`<fieldset class="wk-conditions"><select data-where-join="${path}" aria-label="Как соединить условия">${option("all", "все условия сразу", node.sign)}${option("any", "любое из условий", node.sign)}</select>
    ${node.list.map((entry, index) => entry.list ? group(entry, `${path}${path ? "." : ""}${index}`) : line(entry, `${path}${path ? "." : ""}${index}`))}
    <div class="inline"><button type="button" class="ghost small" data-where-add="${path}">+ Условие</button>${path.split(".").length < 2 || !path ? html`<button type="button" class="ghost small" data-where-group="${path}">+ Группа</button>` : ""}
      ${path ? html`<button type="button" class="ghost small" data-where-drop="${path}">Убрать группу</button>` : ""}</div></fieldset>`;
  const draw = () => {
    window_.innerHTML = html`<form method="dialog"><header><h2>Условия</h2><button type="button" class="icon ghost" data-close aria-label="Закрыть">${icon("close")}</button></header>${group(root, "")}
      <datalist id="wk-days"><option value="today">сегодня</option><option value="today-7">неделю назад</option><option value="today+7">через неделю</option><option value="week">с понедельника</option><option value="month">с начала месяца</option></datalist>
      <footer><button type="button" class="ghost" data-where-clear>Без условий</button><button class="primary">Показать</button></footer></form>`.text;
  };
  const read = () => window_.querySelectorAll("[data-where]").forEach(control => {
    const node = nodeAt(control.dataset.where);
    const value = control.multiple ? [...control.selectedOptions].map(entry => entry.value) : control.type === "number" && control.value ? Number(control.value) : control.value.trim();
    if (node.is === "between") {
      node.value = [node.value].flat();
      node.value[Number(control.dataset.part)] = value;
    } else {
      node.value = value;
    }
  });
  const parentOf = path => path.includes(".") ? nodeAt(path.slice(0, path.lastIndexOf("."))) : root;
  const pack = node => node.list ? { [node.sign]: node.list.map(pack).filter(entry => !(entry.all || entry.any) || (entry.all || entry.any).length) } : { field: node.field, is: node.is,
    ...(["empty", "filled"].includes(node.is) ? {} : { value: node.value ?? "" }) };
  return new Promise(resolve => {
    let result = null;
    window_.addEventListener("change", event => {
      const { whereField, whereSign, whereJoin } = event.target.dataset;
      read();
      if (whereField !== undefined) {
        const [, kind] = fields[event.target.value];
        Object.assign(nodeAt(whereField), { field: event.target.value, is: event.target.value === "tag" ? "equal" : BY_KIND[kind][0], value: kind === "choice" ? choicesOf(event.target.value, project, sections)[0]?.[0] ?? "" : "" });
      } else if (whereSign !== undefined) {
        nodeAt(whereSign).is = event.target.value;
      } else if (whereJoin !== undefined) {
        (whereJoin ? nodeAt(whereJoin) : root).sign = event.target.value;
      } else {
        return;
      }
      draw();
    });
    window_.addEventListener("click", event => {
      const { whereAdd, whereGroup, whereDrop, whereClear, close } = event.target.closest("button")?.dataset || {};
      const node = path => path ? nodeAt(path) : root;
      if (close !== undefined) {
        window_.close();
        return;
      }
      if (whereClear !== undefined) {
        result = "";
        window_.close();
        return;
      }
      if ([whereAdd, whereGroup, whereDrop].every(path => path === undefined)) {
        return;
      }
      read();
      if (whereAdd !== undefined) {
        node(whereAdd).list.push(EMPTY());
      } else if (whereGroup !== undefined) {
        node(whereGroup).list.push({ sign: "any", list: [EMPTY(), EMPTY()] });
      } else {
        const { list } = parentOf(whereDrop);
        list.splice(Number(whereDrop.split(".").at(-1)), 1);
      }
      draw();
    });
    window_.addEventListener("submit", () => {
      read();
      const packed = pack(root);
      result = (packed.all || packed.any).length ? packed : "";
    });
    window_.addEventListener("close", () => {
      window_.remove();
      resolve(result);
    });
    draw();
    document.body.append(window_);
    window_.showModal();
  });
}

export async function chooseWhere({ route, extra }) {
  const where = await askWhere({ where: readWhere(route.filter), project: route.project, sections: extra?.sections });
  if (where !== null) {
    goWith(route, { where: where ? JSON.stringify(where) : "" });
  }
}

const countConditions = where => (where.all || where.any || []).reduce((sum, entry) => sum + (entry.all || entry.any ? countConditions(entry) : 1), 0);

export function whereButtons(filter, { view }) {
  const total = countConditions(readWhere(filter));
  return html`${closedDays(filter)}<button type="button" class="ghost ${total ? "on" : ""}" data-act="where">Условия «и», «или»${total ? ` · ${total}` : "…"}</button>
    ${["list", "board", "table"].includes(view) ? html`<button type="button" class="ghost" data-act="arrange">Порядок и группы…</button>` : ""}`;
}

// ---------------------------------------------------------------- many records at once

const chosenCodes = () => [...state.selected].slice(0, 100);

async function change(given) {
  const answer = await api("bulk", { codes: chosenCodes(), changes: {}, ...given });
  state.selected.clear();
  toast(answer.failed.length ? `Изменено ${answer.changed.length}. Не вышло: ${answer.failed.map(entry => `${entry.code} (${entry.error})`).join("; ")}` : `Изменено: ${answer.changed.length}`, { bad: answer.failed.length > 0 });
  changed();
  return false;
}

const words = text => text.split(",").map(entry => entry.trim()).filter(Boolean);

export function bulkMore({ route, items }) {
  const total = state.selected.size;
  const chosen = items.filter(item => state.selected.has(item.code));
  const askList = (title, name, act) => async () => {
    const values = await ask({ title, fields: [name === "followers" ? { name: "list", title: "Кто", type: "checks", options: activePeople() } : { name: "list", title: "Метки через запятую", required: true }] });
    const list = values ? [values.list].flat().flatMap(words) : [];
    return list.length ? change({ [act]: { [name]: list } }) : false;
  };
  showActions(`Выбрано: ${total}`, "", [
    ["Перенести в другой проект", async () => {
      if (await askPlace(chosenCodes(), { project: route.project })) {
        state.selected.clear();
        changed();
      }
      return false;
    }],
    ["Срок и начало", async () => {
      const values = await ask({ title: "Даты", text: "Пустое поле не меняется.", fields: [{ name: "start_date", title: "Начало", type: "date" }, { name: "due_date", title: "Срок", type: "date" }, { name: "none", title: "Убрать срок совсем", type: "flag" }] });
      const dates = values ? Object.fromEntries(Object.entries({ start_date: values.start_date, due_date: values.due_date }).filter(([, value]) => value)) : {};
      return values && (values.none || Object.keys(dates).length) ? change({ changes: values.none ? { due_date: "", start_date: "" } : dates }) : false;
    }],
    ["Добавить метки", askList("Добавить метки", "tags", "add")], ["Убрать метки", askList("Убрать метки", "tags", "drop")],
    ["Добавить наблюдателей", askList("Добавить наблюдателей", "followers", "add")], ["Убрать наблюдателей", askList("Убрать наблюдателей", "followers", "drop")],
    ...fieldsOf(route.project).filter(field => ["select", "text", "number", "money", "percent", "date", "person"].includes(field.type)).slice(0, 12).map(field => [`Поле «${field.name}»`, async () => {
      const values = await ask({ title: field.name, fields: [{ name: "value", title: "Значение у всех выбранных", ...(field.type === "select" ? { options: [["", "–"], ...field.options.map(name => [name, name])] }
        : field.type === "person" ? { options: [["", "–"], ...activePeople()] } : field.type === "date" ? { type: "date" } : ["number", "money", "percent"].includes(field.type) ? { type: "number" } : {}) }] });
      if (!values) {
        return false;
      }
      const value = ["number", "money", "percent"].includes(field.type) && values.value !== "" ? Number(values.value) : values.value;
      // Own fields are kept as one whole: the others of each record go along, or they would be wiped.
      for (const item of chosen) {
        await api("set", { code: item.code, changes: { custom: { ...(item.custom || {}), [field.name]: value } } });
      }
      state.selected.clear();
      toast(`Изменено: ${chosen.length}`);
      changed();
      return false;
    }]),
    ["Сделать копии", async () => {
      for (const code of chosenCodes()) {
        await api("copy", { code });
      }
      state.selected.clear();
      toast(`Копий: ${total}`);
      changed();
      return false;
    }],
    total > 1 && ["Это одно и то же: объединить", async () => {
      const values = await ask({ title: "Объединить", button: "Объединить", text: "Остальные закроются как дубликаты, их слова и файлы видны в главной.", fields: [{ name: "into", title: "Какая главная", options: chosen.map(item => [item.code, `${item.code} ${item.title}`]) }] });
      if (values) {
        for (const code of chosenCodes().filter(entry => entry !== values.into)) {
          await api("merge", { code, into: values.into });
        }
        state.selected.clear();
        changed();
      }
      return false;
    }],
    ["Скопировать текстом", async () => {
      await navigator.clipboard.writeText(linesOf(items));
      toast(`Скопировано строк: ${total}. Вставь где угодно, хоть в другом проекте`);
      return false;
    }],
  ].filter(Boolean));
}

export const linesOf = items => items.filter(item => state.selected.has(item.code)).map(item => `${item.code} ${item.title}`).join("\n");

// Own fields of the chosen project in the window of a new record.
export function newOwnFields(project, values = {}) {
  const fields = fieldsOf(project).filter(isTyped);
  return fields.length ? html`<details class="askmore" open><summary>Поля проекта</summary>${fields.map(entry => field(askLine(entry, values[entry.name], `own.${entry.name}`)))}</details>` : "";
}

export const LIST_ACTIONS = {
  "filter-quick": ({ name }, { route }) => toggleQuick(name, route),
  where: (_, shown) => chooseWhere(shown),
  arrange: (_, shown) => arrange(shown),
  "bulk-more": (_, shown) => bulkMore(shown),
};
export const LIST_FORMS = {
  async "section-new"(form, { route }) {
    const title = form.elements.title.value.trim();
    if (title) {
      await api("section_set", { key: route.project, title });
      form.elements.title.value = "";
      changed();
    }
  },
};
