// «План людей» (spec TR-06): who is busy with which project and how much, ahead of the records. The server:
// Tools/Tracker/core/people_plan.mjs.
import { changed, redraw } from "tracker/hooks";
import { addDays, html, icon, isoDate, raw, shortDate, toast } from "tracker/base";
import { api, isOwner, personName, projectTitle, state } from "tracker/api";
import { avatar } from "tracker/views";
import { ask, askSure } from "tracker/dialogs";
import { awayIn, columnTitle, countFor, headCells, rangeHead, scaleSelect, settingSelect, strips } from "tracker/scale_parts";
import { onStripMoved } from "tracker/strip_drag";

const UNIT_LABEL = { hours: "в часах", percent: "в процентах", months: "в человеко-месяцах" };
const AMOUNT_LABEL = { hours: "часов в день", percent: "% дня", months: "человеко-месяцев на весь срок" };
const SIGN = { hours: "ч", percent: "%", months: "чм" };
const LEVEL_LABEL = { "": "как у роли", none: "не видит", view: "смотрит", edit: "меняет" };

let picked = null;
let shownBy = "person";

export async function loadPeoplePlan({ filter }) {
  const scale = filter.scale || "week";
  const by = filter.by || "person";
  const isKnownGroup = by === "project" ? ["kind", "owner", "portfolio"].includes(filter.group_by) : filter.group_by
    && !["kind", "owner", "portfolio"].includes(filter.group_by);
  const given = { scale, count: countFor(scale), by,
    ...Object.fromEntries(["from", "unit", "project"].filter(name => filter[name]).map(name => [name, filter[name]])),
    ...(isKnownGroup ? { group_by: filter.group_by } : {}), ...(filter.portfolio ? { portfolio: Number(filter.portfolio) } : {}) };
  const [plan, { portfolios },
    { fields }] = await Promise.all([api("people_plan", given), api("portfolios").catch(() => ({ portfolios: [] })),
    api("directory").catch(() => ({ fields: [] }))]);
  return { plan, portfolios, fields: (fields || []).filter(field => field.audience === "studio") };
}

const amountText = row => row.unit === "percent" ? `${row.amount} %` : row.unit === "months" ? `${Math.round(row.amount * 100) / 100} чм`
  : `${row.amount} ч/день`;
const placeTitle = (plan, id) => plan.places.find(place => place.id === Number(id))?.title || "Место без человека";
const whoTitle = (plan, row) => row.place ? placeTitle(plan, row.place) : personName(row.person);

function planCell({ cell, unit, title, free }) {
  const isTooMuch = cell.limit !== null && cell.value > cell.limit;
  const share = cell.limit ? cell.value / cell.limit : 0;
  const text = cell.value ? cell.shown === null ? "нет часов" : `${cell.shown} ${SIGN[unit]}` : "";
  return html`<td class="load plancell ${isTooMuch ? "toomuch" : ""}" title="${title}: ${text
    || "свободно"}"><div><i style="height:${Math.min(100, share * 100)}%"></i><span>${text}${isTooMuch ? " !" : ""}</span>
    ${free ? html`<small>${free}</small>` : ""}</div></td>`;
}

function rowName(row, plan) {
  if (row.kind === "project") {
    return html`<a href="#/project/${encodeURIComponent(row.key)}/overview">${projectTitle(row.key)}</a>`;
  }
  if (row.kind === "place") {
    return html`<button type="button" class="rowname" data-act="place-edit" data-id="${row.key.slice(6)}" ${plan.can_edit ? ""
      : raw("disabled")}><span class="avatar none">?</span><span>${row.title}</span></button>`;
  }
  return html`<button type="button" class="rowname" data-act="plan-role" data-person="${row.key}" data-role="${row.group}" ${plan.can_edit
    ? "" : raw("disabled")} title="Роль в плане">${avatar(row.key)}
    <span>${personName(row.key)}</span></button>`;
}


function planRow(row, plan) {
  const { columns, by, unit, scale } = plan;
  const mine = plan.allocations.filter(entry => (by === "project" ? entry.project : entry.place ? `place:${entry.place}`
    : entry.person) === row.key);
  const title = row.kind === "project" ? projectTitle(row.key) : row.title || personName(row.key);
  return html`<tr data-strip-row="${row.key}"><th>${rowName(row,
    plan)}</th>${row.cells.map((cell, index) => planCell({ cell, unit, title: `${title}, ${columnTitle(columns[index], scale)}`,
    free: row.kind === "person" && awayIn(plan.away, row.key, columns[index]) ? "отпуск" : "" }))}</tr>
    ${mine.length ? html`<tr class="striprow" data-strip-row="${row.key}"><th></th><td
      colspan="${columns.length}">${strips({ columns, kind: "alloc", act: "alloc-edit", bars: mine.map(entry => {
      const name = by === "project" ? whoTitle(plan, entry) : projectTitle(entry.project);
      return { id: entry.id, start: entry.start_date, end: entry.end_date, title: `${name}, ${amountText(entry)}`, isLocked: !plan.can_edit,
        tone: picked?.has(entry.id) ? "picked" : entry.place ? "vacant" : "",
        hint: `${projectTitle(entry.project)}, ${whoTitle(plan,
          entry)}: ${shortDate(entry.start_date)} – ${shortDate(entry.end_date)}, ${amountText(entry)}${entry.note ? `. ${entry.note}`
          : ""}` };
    }) })}</td></tr>` : ""}`;
}

function planBody(plan) {
  if (!plan.groups.length) {
    return plan.rows.map(row => planRow(row, plan));
  }
  const nameOf = name => plan.group_by === "owner" ? personName(name) : { game: "игры", tool: "инструменты", other: "другое" }[name]
    || name;
  return plan.groups.map(group => html`<tr class="plangroup"><th>${group.name ? nameOf(group.name)
    : "Без группы"}</th>${group.cells.map((cell, index) => planCell({ cell, unit: plan.unit,
    title: `${group.name || "Без группы"}, ${columnTitle(plan.columns[index], plan.scale)}` }))}</tr>${plan.rows.filter(row =>
      row.group === group.name).map(row => planRow(row, plan))}`);
}

function manyBar() {
  return html`<div class="bulk planbulk"><b>Выбрано: ${picked.size}</b><button type="button" class="ghost" data-act="alloc-many"
    data-what="who">Отдать другому…</button>
    <button type="button" class="ghost" data-act="alloc-many" data-what="amount">Сменить долю…</button><button type="button" class="ghost"
      data-act="alloc-many" data-what="shift">Сдвинуть…</button>
    <button type="button" class="ghost danger" data-act="alloc-many" data-what="remove">Убрать</button><button type="button" class="ghost"
      data-act="alloc-pick">Готово</button></div>`;
}

export function peoplePlanView({ plan, portfolios, fields }, filter) {
  shownBy = plan.by;
  const page = "workload";
  const groupChoices = plan.by === "project" ? [["", "без групп"], ["kind", "по виду проекта"], ["owner", "по ведущему"],
    ["portfolio", "по портфелю"]]
    : [["", "без групп"], ["role", "по ролям"], ["team", "по командам"],
      ...fields.map(field => [`field:${field.id}`, `по полю «${field.title}»`])];
  return html`<div class="overview wide"><div class="scalebar">${scaleSelect(page, filter, "week")}
      ${settingSelect({ page, filter, name: "by", title: "Строки", options: [["", "по людям"], ["project", "по проектам"]] })}
      ${settingSelect({ page, filter, name: "unit", title: "Единицы",
        options: [["", UNIT_LABEL.hours], ["percent", UNIT_LABEL.percent], ["months", UNIT_LABEL.months]] })}
      ${settingSelect({ page, filter, name: "group_by", title: "Группы", options: groupChoices })}
      ${settingSelect({ page, filter, name: "portfolio", title: "Портфель",
        options: [["", "все портфели"], ...portfolios.map(entry => [entry.id, entry.title])] })}</div>
    ${rangeHead(page, filter, plan)}
    <div class="actions">${plan.can_edit
      ? html`<button type="button" class="primary" data-act="alloc-new">${icon("plus", 16)} Занять</button>
      <button type="button" class="ghost" data-act="place-new">Нужен человек…</button><button type="button" class="ghost"
        data-act="alloc-pick">${picked ? "Не выбирать" : "Выбрать несколько"}</button>` : ""}
      ${isOwner() ? html`<button type="button" class="ghost" data-act="plan-access">${icon("lock", 16)} Кому открыт</button>` : ""}</div>
    ${plan.rows.length ? html`<div class="sheetbox"><table class="workload"><thead><tr><th>${plan.by === "person" ? "Кто"
      : "Проект"}</th>${headCells(plan)}</tr></thead><tbody>${planBody(plan)}</tbody>
      <tfoot><tr><th>Все вместе</th>${plan.total.map((cell, index) =>
        planCell({ cell, unit: plan.unit, title: `Все, ${columnTitle(plan.columns[index], plan.scale)}` }))}</tr></tfoot></table></div>`
    : html`<p class="muted">Плана пока нет. «Занять» ставит человека на проект на срок.</p>`}
    <details class="muted hintline"><summary>Как это считается</summary><p>Это план до записей: кто на каком проекте и сколько часов в
      рабочий день. Тяни полосу, её край или на строку другого.
      Стрелки на клавиатуре двигают выбранную полосу на день, с Shift меняют её конец. Человеко-месяц это 160 часов. Отпуска и выходные
        вычитаются.</p></details>
    ${picked?.size ? manyBar() : ""}</div>`;
}

// ---------------------------------------------------------------- one allocation

const whoOptions = places => [["", "Кто?"], ...state.start.people.filter(person => person.active && person.role !== "guest")
  .map(person => [person.id, person.name]),
  ...state.start.agents.map(agent => [agent, personName(agent)]), ...places.map(place => [`place:${place.id}`, `Место: ${place.title}`])];
const whoGiven = value => value.startsWith("place:") ? { place: Number(value.slice(6)) } : { person: value };
const activeProjects = () => state.start.projects.filter(project => project.status === "active")
  .map(project => [project.key, project.title]);

const amountFields = (amount, unit) => [{ name: "amount", title: "Сколько", type: "number", value: amount, required: true },
  { name: "unit", title: "Чего", value: unit, options: Object.entries(AMOUNT_LABEL) }];

async function editAllocation(plan, id) {
  const row = plan.allocations.find(entry => entry.id === id);
  if (!row) {
    return;
  }
  const values = await ask({ title: "Занятость",
    fields: [{ name: "project", title: "Проект", value: row.project, options: activeProjects() },
    { name: "who", title: "Кто", value: row.place ? `place:${row.place}` : row.person, options: whoOptions(plan.places) },
    { name: "start_date", title: "С", type: "date", value: row.start_date, required: true },
      { name: "end_date", title: "По", type: "date", value: row.end_date, required: true },
    ...amountFields(row.amount, row.unit), { name: "note", title: "Слова", value: row.note },
    { name: "cut", title: "Разрезать: вторая часть с дня", type: "date", hint: "Дальше у каждой части свой срок и своя доля" },
      { name: "remove", title: "Убрать эту занятость", type: "flag" }] });
  if (!values) {
    return;
  }
  const { cut, remove, who, amount, ...fields } = values;
  if (remove) {
    await api("alloc_many", { ids: [id], remove: true });
  } else {
    await api("alloc_set", { id, ...fields, ...whoGiven(who), amount: Number(amount) });
    if (cut) {
      await api("alloc_split", { id, day: cut });
    }
  }
  changed();
}

onStripMoved("alloc", async (id, { start, end, isDated, row }) => {
  const target = !row ? {} : shownBy === "project" ? { project: row } : whoGiven(row);
  await api("alloc_set", { id: Number(id), ...(isDated ? { start_date: start, end_date: end } : {}), ...target });
  toast(`${shortDate(start)} – ${shortDate(end)}`);
  changed();
});

const MANY = {
  who: async plan => {
    const values = await ask({ title: "Отдать другому",
      fields: [{ name: "who", title: "Кому", options: whoOptions(plan.places), required: true }], button: "Отдать" });
    return values?.who ? whoGiven(values.who) : null;
  },
  amount: async () => {
    const values = await ask({ title: "Сменить долю", fields: amountFields("", "percent") });
    return values && { amount: Number(values.amount), unit: values.unit };
  },
  shift: async () => {
    const values = await ask({ title: "Сдвинуть",
      fields: [{ name: "shift", title: "На сколько дней", type: "number", required: true, hint: "Минус: раньше" }] });
    return values && { shift: Number(values.shift) };
  },
  remove: async () => await askSure(`Убрать занятостей: ${picked.size}?`, "Записи и время останутся, исчезнет только план.", "Убрать")
    ? { remove: true } : null,
};

export const PEOPLE_PLAN_ACTIONS = {
  async "alloc-new"(_, { extra, route }) {
    const today = isoDate(new Date());
    const values = await ask({ title: "Занять в проекте", button: "Занять",
      fields: [{ name: "project", title: "Проект", value: route.filter.project, options: activeProjects() },
      { name: "who", title: "Кто", options: whoOptions(extra.plan.places) },
        { name: "start_date", title: "С", type: "date", value: today, required: true },
      { name: "end_date", title: "По", type: "date", value: addDays(today, 13), required: true }, ...amountFields(8, "hours"),
        { name: "note", title: "Слова" }] });
    if (values) {
      const { who, amount, ...fields } = values;
      await api("alloc_add", { ...fields, ...whoGiven(who), amount: Number(amount) });
      changed();
    }
  },
  async "alloc-edit"({ id }, { extra }) {
    if (picked) {
      picked.has(Number(id)) ? picked.delete(Number(id)) : picked.add(Number(id));
      redraw();
    } else if (extra.plan.can_edit) {
      await editAllocation(extra.plan, Number(id));
    }
  },
  "alloc-pick"() {
    picked = picked ? null : new Set();
    toast(picked ? "Нажимай на полосы: они выберутся" : "Выбор снят");
    redraw();
  },
  async "alloc-many"({ what }, { extra }) {
    const change = await MANY[what](extra.plan);
    if (change) {
      await api("alloc_many", { ids: [...picked], ...change });
      picked = null;
      changed();
    }
  },
  async "place-new"() {
    const values = await ask({ title: "Нужен человек", text: "Место без человека стоит в плане, пока его не займут.", button: "Добавить",
      fields: [
      { name: "title", title: "Кто нужен", required: true, hint: "Нужен художник" }, { name: "role", title: "Роль", hint: "художник" }] });
    if (values) {
      await api("staff_place_save", values);
      changed();
    }
  },
  async "place-edit"({ id }, { extra }) {
    const place = extra.plan.places.find(entry => entry.id === Number(id));
    const values = await ask({ title: place.title,
      fields: [{ name: "title", title: "Кто нужен", value: place.title, required: true },
      { name: "role", title: "Роль", value: place.role },
      { name: "person", title: "Человек нашёлся", options: whoOptions([]), hint: "Вся занятость места перейдёт к нему" },
        { name: "remove", title: "Убрать место вместе с занятостью", type: "flag" }] });
    if (!values) {
      return;
    }
    if (values.remove) {
      await api("staff_place_remove", { id: place.id });
    } else if (values.person) {
      const { moved } = await api("staff_place_fill", { id: place.id, person: values.person });
      toast(`${personName(values.person)}: занятостей перешло ${moved}`);
    } else {
      await api("staff_place_save",
        { id: place.id, title: values.title, role: values.role, ...(place.project ? { project: place.project } : {}) });
    }
    changed();
  },
  async "plan-role"({ person, role }, { extra }) {
    const values = await ask({ title: personName(person),
      fields: [{ name: "role", title: "Роль в плане", value: extra.plan.group_by === "role" ? role : "",
      hint: "художник, программист" }] });
    if (values) {
      await api("people_plan_role", { person, role: values.role });
      changed();
    }
  },
  async "plan-access"() {
    const access = await api("people_plan_access");
    const people = state.start.people.filter(person => person.active && !["owner", "guest"].includes(person.role));
    const levels = Object.entries(LEVEL_LABEL);
    const values = await ask({ title: "Кому открыт план людей",
      text: "Обычно сотрудники меняют план, тестировщики смотрят, гости не видят.", fields: [
      { name: "rule", title: "Всем", value: access.rule, options: levels },
        ...people.map(person => ({ name: `person:${person.id}`, title: person.name, options: [["", "как всем"], ...levels.slice(1)],
        value: access.people.find(row => row.person === person.id)?.level || "" }))] });
    if (values) {
      await api("people_plan_access_set",
        { rule: values.rule, people: people.map(person => ({ person: person.id, level: values[`person:${person.id}`] }))
        .filter(row => row.level) });
      changed();
    }
  },
};
