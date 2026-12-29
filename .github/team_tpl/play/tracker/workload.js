// «Загрузка людей» (spec TR-06): people or projects against days, weeks, months; in hours, shares of a day, records or points.
import { changed, redraw } from "tracker/hooks";
import { durationText, html, icon, raw, shortDate, toast } from "tracker/base";
import { api, attempt, canEdit, personName, projectTitle, state } from "tracker/api";
import { avatar } from "tracker/views";
import { ask, projectOptions } from "tracker/dialogs";
import { awayIn, columnTitle, countFor, headCells, listOf, numberFields, placeWith, rangeHead, scaleSelect, settingSelect,
  strips } from "tracker/scale_parts";
import { onStripMoved } from "tracker/strip_drag";

const MEASURE_LABEL = { hours: "в часах", share: "в долях дня", records: "число записей" };
const WEEKDAYS = ["Пн", "Вт", "Ср", "Чт", "Пт", "Сб", "Вс"];
const MOST_DAYS_IN_DIALOG = 31;
// What of the address goes to the server, and what a kept view remembers.
const SETTINGS = ["scale", "measure", "by", "project", "group", "hide", "people", "portfolio"];

let openCell = "";
let openRow = "";
let limitsShown = null;

const queryOf = filter =>
  ({ scale: filter.scale || "week", ...(filter.measure ? { measure: filter.measure } : {}), ...(filter.by ? { by: filter.by } : {}),
  ...(filter.project ? { project: filter.project } : {}), ...(filter.group ? { group: filter.group } : {}),
    ...(filter.hide ? { hide: listOf(filter.hide) } : {}),
  ...(filter.people ? { people: listOf(filter.people) } : {}), ...(filter.portfolio ? { portfolio: Number(filter.portfolio) } : {}) });

// The page may come out before the service.
const orNone = (promise, name) => promise.catch(() => ({ [name]: [] }));

export async function loadWorkload({ filter }) {
  const query = queryOf(filter);
  const [table, { views }, { groups },
    { portfolios }] = await Promise.all(
    [api("load", { ...query, count: countFor(query.scale), ...(filter.from ? { from: filter.from } : {}) }),
    orNone(api("load_views"), "views"), orNone(api("groups"), "groups"), orNone(api("portfolios"), "portfolios")]);
  return { table, views, groups, portfolios };
}

export const loadProjectLoad = ({ project }) => api("load", { project, scale: "week", count: countFor("week") })
  .then(table => ({ table, project }));

export const workloadItems = ({ table }) => table.items;

const tenth = value => Math.round(value * 10) / 10;

function valueText({ value, limit, parts }, measure) {
  if (!parts.length) {
    return "";
  }
  if (measure === "hours") {
    return value ? `${tenth(value / 60)} ч` : `${parts.length} без оценки`;
  }
  if (measure === "share") {
    return value ? limit ? `${Math.round(value / limit * 100)} %` : `${value} %` : `${parts.length} без доли`;
  }
  return String(tenth(value));
}

function limitText({ limit }, measure) {
  if (limit === null) {
    return "предела нет";
  }
  return measure === "hours" ? `может ${tenth(limit / 60)} ч` : measure === "share" ? limit ? "может 100 %" : "не работает"
    : `может ${tenth(limit)}`;
}

const isTooMuch = ({ value, limit }) => limit !== null && value > limit;

function loadCell({ cell, key, title, measure, free }) {
  const share = cell.limit ? cell.value / cell.limit : cell.limit === null ? 0 : cell.value ? 2 : 0;
  return html`<td class="load ${isTooMuch(cell) ? "toomuch" : ""} ${openCell === key ? "open" : ""} ${cell.limit === 0 ? "nohours"
    : ""}"><button type="button" data-act="load-open" data-key="${key}"
    ${cell.parts.length ? "" : raw("disabled")} title="${title}: ${valueText(cell, measure)
      || "пусто"}, ${limitText(cell, measure)}"><i style="height:${Math.min(100, share * 100)}%"></i>
    <span>${valueText(cell, measure)}${isTooMuch(cell) ? " !" : ""}</span>${free ? html`<small>${free}</small>` : ""}</button></td>`;
}

// ---------------------------------------------------------------- settings above the table

function toolbar({ filter, table, views, groups, portfolios }) {
  const page = "workload";
  const chosenView = views.find(view => String(view.id) === filter.view);
  const viewHash = view => placeWith(page,
    { ...Object.fromEntries(Object.entries(view.query).map(([name, value]) => [name, String(value)])), view: view.id });
  const hidden = listOf(filter.hide).length;
  const chosenPeople = listOf(filter.people).length;
  return html`<div class="filters flat loadviews"><a class="chipbutton ${chosenView ? "" : "on"}" href="#/workload">Вся
    студия</a>${views.map(view => html`<a class="chipbutton ${view === chosenView ? "on" : ""}"
      href="${viewHash(view)}">${view.title}</a>`)}
      <button type="button" class="ghost small" data-act="load-view-save">${icon("plus", 14)} Свой вид</button>
      ${chosenView?.is_mine ? html`<button type="button" class="ghost small" data-act="load-view-remove" data-id="${chosenView.id}">Убрать
        вид</button>` : ""}</div>
    <div class="scalebar">${scaleSelect(page, filter, "week")}
      ${settingSelect({ page, filter, name: "measure", title: "Мера",
        options: [["", MEASURE_LABEL.hours], ["share", MEASURE_LABEL.share], ["records", MEASURE_LABEL.records],
        ...numberFields().map(name => [name, `поле «${name}»`])] })}
      ${settingSelect({ page, filter, name: "by", title: "Строки", options: [["", "по людям"], ["project", "по проектам"]] })}
      <details class="more"><summary>Кого показать${hidden + chosenPeople + (filter.project ? 1 : 0) + (filter.group ? 1 : 0)
        + (filter.portfolio ? 1 : 0) ? " ·" : ""}</summary><div class="moregrid">
        <label>Проект<select data-goto="${withoutSetting(filter, "project")}" data-setting="project">${projectOptions(filter.project || "",
          "Все")}</select></label>
        <label>Группа людей${settingSelect({ page, filter, name: "group", title: "Группа людей",
          options: [["", "Все"], ...groups.map(group => [group.id, group.name])] })}</label>
        <label>Портфель${settingSelect({ page, filter, name: "portfolio", title: "Портфель",
          options: [["", "Все"], ...portfolios.map(entry => [entry.id, entry.title])] })}</label>
        <button type="button" class="ghost" data-act="load-hide">Спрятать проекты${hidden ? `: ${hidden}` : "…"}</button>
        <button type="button" class="ghost" data-act="load-people">Выбрать людей${chosenPeople ? `: ${chosenPeople}`
          : "…"}</button></div></details></div>
    ${rangeHead(page, filter, table)}`;
}

function withoutSetting(filter, name) {
  const rest = placeWith("workload", filter, { [name]: "" });
  return `${rest}${rest.includes("?") ? "&" : "?"}${name}=`;
}

// ---------------------------------------------------------------- the table

function peopleRow({ row, table, items }) {
  const { columns, measure, by } = table;
  const isPerson = by === "person";
  const name = isPerson ? personName(row.name) : projectTitle(row.name) || "Без проекта";
  const isOpen = openRow === row.name;
  const drop = isPerson && canEdit() ? html`data-drop-field="assignee" data-drop-value="${row.name}" data-strip-row="${row.name}"` : "";
  const mine = isOpen ? items.filter(item => (isPerson ? item.assignee : item.project) === row.name && item.due_date) : [];
  return html`<tr ${drop}><th><button type="button" class="rowname" data-act="load-row" data-name="${row.name}" aria-expanded="${isOpen}"
    title="Показать записи полосами">${isPerson ? avatar(row.name) : ""}
      <span>${name}</span></button> ${isPerson ? canEdit()
        ? html`<button type="button" class="ghost small" data-act="capacity" data-person="${row.name}"
        title="Сколько человек может">${tenth(row.hours)} ч</button>`
      : html`<span class="muted">${tenth(row.hours)} ч</span>` : ""}</th>
      ${row.cells.map((cell, index) =>
        loadCell({ cell, key: `${row.name}:${index}`, title: `${name}, ${columnTitle(columns[index], table.scale)}`, measure,
        free: isPerson && awayIn(table.away, row.name, columns[index]) ? "отпуск" : "" }))}
      <td class="load ${openCell === `${row.name}:none` ? "open"
        : ""}"><button type="button" data-act="load-open" data-key="${row.name}:none"
        ${row.no_due.length ? "" : raw("disabled")}><span>${row.no_due.length || ""}</span></button></td></tr>
    ${isOpen ? html`<tr class="striprow" ${isPerson ? html`data-strip-row="${row.name}"` : ""}><th><span class="muted">${canEdit()
      ? "Тяни полосу или её край" : ""}</span></th><td colspan="${columns.length}">
      ${strips({ columns, kind: "item", act: "load-item",
        bars: mine.map(item => ({ id: item.code, start: item.start_date && item.start_date < item.due_date ? item.start_date
        : item.due_date,
        end: item.due_date, title: `${item.code} ${item.title}`, tone: `t-${item.type}`, isLocked: !canEdit(),
        hint: `${item.title}: ${shortDate(item.start_date || item.due_date)} – ${shortDate(item.due_date)}, ${durationText(item.estimate)
          || "без оценки"}` })) })}</td><td></td></tr>` : ""}`;
}

function openedPanel({ table, items }) {
  const cut = openCell.lastIndexOf(":");
  const [name, index] = [openCell.slice(0, cut), openCell.slice(cut + 1)];
  const row = name === "" ? null : table.rows.find(entry => entry.name === name);
  const isTotal = openCell.startsWith("*total*:");
  if (!openCell || (!row && !isTotal)) {
    return "";
  }
  const column = table.columns[Number(index)];
  const parts = isTotal ? table.rows.flatMap(entry => entry.cells[Number(index)].parts) : index === "none"
    ? row.no_due.map(code => [code, 0]) : row.cells[Number(index)].parts;
  const who = isTotal ? "Все вместе" : table.by === "person" ? personName(name) : projectTitle(name) || "Без проекта";
  const amountText = amount => table.measure === "hours" ? durationText(amount) || "без оценки" : table.measure === "share" ? `${amount} %`
    : table.measure === "records" ? "" : String(tenth(amount));
  const known = new Map(items.map(item => [item.code, item]));
  return html`<section class="panelbox loadparts"><h3>${who}: ${index === "none" ? "без срока" : columnTitle(column, table.scale)}</h3>
    <div class="chips">${parts.map(([code, amount]) => ({ item: known.get(code), amount })).filter(part => part.item)
      .map(({ item, amount }) => html`<div class="chipline"><a class="chip t-${item.type}"
      href="#/item/${item.code}" data-drag="${item.code}">${item.code} ${item.title} <span class="muted">${index === "none"
        ? durationText(item.estimate) || "без оценки" : amountText(amount)}</span></a>
      ${canEdit() && item.due_date
        ? html`<button type="button" class="ghost small" data-act="load-days" data-code="${item.code}">По
        дням${table.own_days.includes(item.code) ? " ✓" : ""}</button>` : ""}</div>`)}</div></section>`;
}

const hoursLine = hours => hours.map((value, index) => value ? `${WEEKDAYS[index]} ${value}` : "").filter(Boolean).join(", ")
  || "не работает";

function limitsPanel() {
  if (!openRow || limitsShown?.person !== openRow) {
    return "";
  }
  const { person, hours, periods, records } = limitsShown;
  return html`<section class="panelbox"><h3>Сколько может ${personName(person)}</h3><p>${tenth(hours)} ч в неделю${records
    ? `, записей сразу: ${records}` : ""}. Отпуска и выходные вычитаются сами.</p>
    ${periods.map(row => html`<div class="linkline"><span class="grow">${shortDate(row.start_date)} – ${shortDate(row.end_date)}:
      ${hoursLine(row.hours)} <span class="muted">${row.note}</span></span>
      ${canEdit() ? html`<button type="button" class="ghost small" data-act="limit-remove" data-id="${row.id}">Убрать</button>`
        : ""}</div>`)}
    ${canEdit() ? html`<div class="actions"><button type="button" class="ghost" data-act="capacity" data-person="${person}">Изменить
      предел</button>
      <button type="button" class="ghost" data-act="limit-add" data-person="${person}">Другие часы на время…</button></div>`
        : ""}</section>`;
}

function tableView(table) {
  const { rows, total, columns, by } = table;
  const items = table.items;
  return html`<div class="sheetbox"><table class="workload"><thead><tr><th>${by === "person" ? "Кто"
    : "Проект"}</th>${headCells(table)}<th>Без срока</th></tr></thead>
    <tbody>${rows.map(row => peopleRow({ row, table, items }))}</tbody>
    <tfoot><tr><th>Все вместе</th>${total.map((cell, index) =>
      loadCell({ cell: { ...cell, parts: rows.flatMap(row => row.cells[index].parts) }, key: `*total*:${index}`,
      title: `Все, ${columnTitle(columns[index], table.scale)}`, measure: table.measure }))}<td
        class="load"></td></tr></tfoot></table></div>
    ${openedPanel({ table, items })}${limitsPanel()}`;
}

const HINT = html`<details class="muted hintline"><summary>Как это считается</summary><p>Оценка записи ложится на рабочие дни между началом
  и сроком: ровно или так, как расписано «По дням».
  «!» = больше, чем человек может. Нажми на клетку: увидишь записи. Нажми на имя: записи встанут полосами, их можно двигать, растягивать и
    отдавать другому.</p></details>`;

export const workloadView = (extra, filter) => html`<div class="overview wide">${toolbar({ ...extra, filter })}
  ${extra.table.rows.length ? tableView(extra.table)
    : html`<p class="muted">Здесь пока никого: ни у кого из выбранных нет записей.</p>`}${HINT}</div>`;

export const loadPortfolioLoad = portfolio => api("load", { portfolio, scale: "week", count: countFor("week") });

export const projectLoadView = ({ table, ...place }) => html`<div class="overview wide"><p><a href="${placeWith("workload", place)}">Другой
  масштаб и мера</a></p>
  ${table.rows.some(row => row.no_due.length || row.cells.some(cell => cell.parts.length)) ? tableView(table)
    : html`<p class="muted">Здесь никому ничего не назначено.</p>`}${HINT}</div>`;

// ---------------------------------------------------------------- what can be done

onStripMoved("item", async (code, { start, end, isDated, row }) => {
  if (isDated) {
    const { moved, item } = await api("reschedule", { code, due_date: end, ...(start === end ? {} : { start_date: start }) });
    toast(moved?.length ? `${code}: срок ${shortDate(item.due_date)}, за ней сдвинуто: ${moved.length}`
      : `${code}: ${shortDate(start)} – ${shortDate(end)}`);
  }
  if (row) {
    await api("set", { code, changes: { assignee: row } });
    toast(`${code} теперь у ${personName(row)}`);
  }
  changed();
});

const showLimits = async person => {
  limitsShown = await api("capacity", { person });
  redraw();
};

async function saveChoice(name, values, all, isHidden) {
  const chosen = values.filter(value => all.includes(value));
  const filter = Object.fromEntries(new URLSearchParams(location.hash.split("?")[1] || ""));
  location.hash = placeWith("workload", filter,
    { [name]: isHidden ? all.filter(value => !chosen.includes(value)).join(",") : chosen.length === all.length ? "" : chosen.join(","),
    view: "" });
}

export const WORKLOAD_ACTIONS = {
  "load-open"({ key }) {
    openCell = openCell === key ? "" : key;
    redraw();
  },
  "load-item"({ id }) {
    location.hash = `#/item/${id}`;
  },
  async "load-row"({ name }, { extra }) {
    openRow = openRow === name ? "" : name;
    limitsShown = null;
    redraw();
    if (openRow && extra.table.by === "person") {
      await showLimits(name);
    }
  },
  async capacity({ person }, { extra }) {
    const measure = extra.table?.measure;
    const own = numberFields().includes(measure) ? measure : "";
    const known = await api("capacity", { person });
    const values = await ask({ title: personName(person),
      fields: [{ name: "hours", title: "Часов в неделю", type: "number", value: tenth(known.hours), required: true },
      { name: "records", title: "Записей одновременно", type: "number", value: known.records || "", hint: "Пусто: без предела" },
      ...(own ? [{ name: "points", title: `«${own}» в неделю`, type: "number", hint: "0: без предела" }] : [])] });
    if (values) {
      await api("capacity_set",
        { person, hours: Number(values.hours), records: Number(values.records) || 0,
        ...(own && values.points !== "" ? { points: Number(values.points), field: own } : {}) });
      limitsShown = limitsShown?.person === person ? await api("capacity", { person }) : null;
      changed();
    }
  },
  async "limit-add"({ person }) {
    const values = await ask({ title: `Другие часы: ${personName(person)}`,
      text: "Например, учёба или половина дня. Отпуск пишут в справочнике людей.", fields: [
      { name: "start_date", title: "С", type: "date", required: true }, { name: "end_date", title: "По", type: "date", required: true },
      { name: "hours", title: "Часов в день", type: "numbers", labels: WEEKDAYS, value: [8, 8, 8, 8, 8, 0, 0] },
        { name: "note", title: "Почему" }] });
    if (values) {
      await api("capacity_period_add", { person, ...values });
      await showLimits(person);
      changed();
    }
  },
  async "limit-remove"({ id }) {
    await api("capacity_period_remove", { id: Number(id) });
    await showLimits(openRow);
    changed();
  },
  async "load-days"({ code }) {
    await askOwnDays(code);
  },
  async "load-hide"(_, { route }) {
    const projects = state.start.projects.filter(project => project.status === "active");
    const hidden = listOf(route.filter.hide);
    const values = await ask({ title: "Какие проекты показать",
      fields: [{ name: "shown", title: "Проекты", type: "checks", options: projects.map(project => [project.key, project.title]),
      value: projects.filter(project => !hidden.includes(project.key)).map(project => project.key) }], button: "Показать" });
    if (values) {
      saveChoice("hide", values.shown, projects.map(project => project.key), true);
    }
  },
  async "load-people"(_, { route }) {
    const people = state.start.people.filter(person => person.active && person.role !== "guest");
    const chosen = listOf(route.filter.people);
    const values = await ask({ title: "Кого показать",
      fields: [{ name: "shown", title: "Люди", type: "checks", options: people.map(person => [person.id, person.name]),
      value: chosen.length ? chosen : people.map(person => person.id) }], button: "Показать" });
    if (values) {
      saveChoice("people", values.shown, people.map(person => person.id), false);
    }
  },
  async "load-view-save"(_, { route }) {
    const values = await ask({ title: "Свой вид загрузки", text: "Запомнит масштаб, меру, людей и проекты, которые сейчас на экране.",
      fields: [{ name: "title", title: "Название", required: true }, { name: "shared", title: "Показать всем", type: "flag" }] });
    if (values) {
      const { filter } = route;
      const { id } = await api("load_view_save", { ...values, query: queryOf(filter) });
      location.hash = placeWith("workload", Object.fromEntries(SETTINGS.filter(name => filter[name]).map(name => [name, filter[name]])),
        { view: id });
      changed();
    }
  },
  async "load-view-remove"({ id }) {
    await api("load_view_remove", { id: Number(id) });
    location.hash = "#/workload";
  },
};

// Hours of one record day by day. Shown on the load and in the card.
export async function askOwnDays(code) {
  const { days, estimate, is_own: isOwn } = await api("load_day_list", { code });
  const all = Object.keys(days).sort();
  if (!all.length) {
    toast("Сначала поставь записи срок", { bad: true });
    return;
  }
  if (all.length > MOST_DAYS_IN_DIALOG) {
    toast(`Срок длиннее ${MOST_DAYS_IN_DIALOG} дней: раздели запись на части`, { bad: true });
    return;
  }
  const values = await ask({ title: `${code}: часы по дням`,
    text: `Оценка ${durationText(estimate) || "не поставлена"}. ${isOwn ? "Сейчас расписано своё." : "Сейчас разложено ровно."}`, fields: [
    { name: "hours", title: "Часов", type: "numbers", labels: all.map(shortDate), value: all.map(day => tenth(days[day] / 60)) },
    { name: "even", title: "Снова ровно по оценке", type: "flag" }] });
  if (values) {
    const chosen = values.even ? {} : Object.fromEntries(all.map((day, index) => [day, Math.round((values.hours[index] || 0) * 60)]));
    await attempt(() => api("load_days", { code, days: chosen }));
    changed();
  }
}
