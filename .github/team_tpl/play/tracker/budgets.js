// Budgets of projects in hours and in money, rates of people (spec TR-06 «Бюджеты», «Ставки и деньги»). Money is asked from the server only
// by
// whoever may see it; the server refuses the others whatever the page does.
import { changed } from "tracker/hooks";
import { durationText, html, icon, isoDate, shortDate } from "tracker/base";
import { api, canEdit, isOwner, personName, projectTitle, state } from "tracker/api";
import { secure } from "tracker/account";
import { avatar } from "tracker/views";
import { ask } from "tracker/dialogs";
import { plot, plotTable } from "tracker/plots";
import { placeWith, settingSelect } from "tracker/scale_parts";

const FULL = 100;
const NO_BUDGETS = { budgets: [], total: null };

const moneyText = (value, currency) => new Intl.NumberFormat("ru", { style: "currency", currency, maximumFractionDigits: 2 }).format(value);
const hoursText = minutes => durationText(minutes) || "0";
const textOf = (row, currency) => value => currency ? moneyText(value, row.currency || currency) : hoursText(value);
const activeProjects = () => state.start.projects.filter(project => project.status === "active")
  .map(project => [project.key, project.title]);

export async function loadBudgets({ filter }) {
  const given = filter.portfolio ? { portfolio: Number(filter.portfolio) } : {};
  const project = filter.project || "";
  const { money: isOpen } = state.start;
  const [hours, money, { portfolios }, hourHistory,
    moneyHistory] = await Promise.all([api("budgets", given), isOpen ? api("money_budgets", given) : NO_BUDGETS,
    api("portfolios").catch(() => ({ portfolios: [] })), project ? api("budget_history", { project }) : null,
      project && isOpen ? api("money_history", { project }) : null]);
  return { hours, money, portfolios, hourHistory, moneyHistory, project };
}

const toneOf = row => row.percent >= FULL ? "over" : row.percent >= (row.alert || 80) ? "near" : "fine";
const TONE_WORD = { over: "бюджет кончился", near: "подходит к концу", fine: "" };

// Spent as a filled bar, expected as a mark on the same bar.
export function budgetBar(row, currency = "") {
  const show = textOf(row, currency);
  const scale = Math.max(row.limit, row.spent, row.expected || 0) || 1;
  const words = `Потрачено ${show(row.spent)} из ${show(row.limit)}, ${row.left >= 0 ? `осталось ${show(row.left)}`
    : `сверх ${show(-row.left)}`}`;
  return html`<div class="budget tone-${toneOf(row)}"><div class="budgetline" role="img" aria-label="${words}"><i
    style="width:${row.spent / scale * 100}%"></i>
      <u style="left:${row.limit / scale * 100}%" title="Бюджет: ${show(row.limit)}"></u></div>
    <p>${words}${TONE_WORD[toneOf(row)] ? html`. <b class="late">${TONE_WORD[toneOf(row)]}</b>` : ""}</p>
    <p class="muted">${row.expected === null ? "Ожидаемая трата: план людей тебе не открыт"
      : `Ожидается всего: ${show(row.expected)}${row.expected > row.limit ? ", это больше бюджета" : ""}`}. Оплачивается
      ${show(row.billable)}, своё ${show(row.own)}</p></div>`;
}

const editButton = (row, isMoney) => canEdit() || isMoney
  ? html`<button type="button" class="ghost small" data-act="budget-edit" data-project="${row.project}" data-money="${isMoney ? 1
  : ""}">Изменить</button>` : "";

function budgetList({ title, answer, isMoney, filter }) {
  const { budgets, total, currency = "" } = answer;
  return html`<section class="panelbox"><h3>${title}</h3>${budgets.map(row =>
    html`<div class="budgetrow"><div class="linkline"><a class="grow" href="${placeWith("time", filter,
    { part: "budgets", project: row.project })}"><b>${projectTitle(row.project)}</b></a>
      ${editButton(row, isMoney)}</div>${budgetBar(row, currency)}</div>`)}
    ${budgets.length > 1 ? html`<div class="budgetrow totalrow"><b>Все вместе${currency ? `, ${currency}`
      : ""}</b>${budgetBar({ ...total, percent: total.limit ? Math.floor(total.spent / total.limit * FULL) : 0, currency })}</div>` : ""}
    ${budgets.length ? "" : html`<p class="muted">Бюджетов нет.</p>`}
    ${canEdit() || isMoney ? html`<button type="button" class="ghost" data-act="budget-edit" data-money="${isMoney ? 1
      : ""}">${icon("plus", 16)} Бюджет ${isMoney ? "в деньгах" : "в часах"}</button>` : ""}</section>`;
}

function historyCharts(title, history, isMoney) {
  if (!history?.columns.length) {
    return "";
  }
  const format = isMoney ? value => moneyText(value, history.currency) : hours => hoursText(Math.round(hours * 60));
  const size = value => isMoney ? value : value / 60;
  const rows = history.columns.map(column =>
    ({ name: column.start, title: shortDate(column.start), sum: size(column.sum), values: [size(column.own), size(column.billable)] }));
  const weekly = { title: `${title} по неделям`, rows, series: [{ title: "Своё" }, { title: "Оплачивается" }], format };
  const grown = { title: `${title}: сколько набежало`, rows: rows.map(row => ({ ...row, values: [row.sum] })),
    series: [{ title: "Потрачено всего" }], format, kind: rows.length > 1 ? "line" : "stack",
    limit: history.limit ? { value: size(history.limit), title: "Бюджет" } : null };
  return html`<div class="chartgrid"><section
    class="panelbox chart"><h3>${weekly.title}</h3>${plot(weekly)}${plotTable({ ...weekly, head: "Неделя с" })}</section>
    <section class="panelbox chart"><h3>${grown.title}</h3>${plot(grown)}${plotTable({ ...grown, head: "Неделя с" })}</section></div>`;
}

export const budgetsView = ({ hours, money, portfolios, hourHistory, moneyHistory, project }, filter) => html`<div class="overview">
  <div class="scalebar">${settingSelect({ page: "time", filter, name: "portfolio", title: "Портфель",
    options: [["", "Все проекты"], ...portfolios.map(entry => [entry.id, entry.title])] })}
    ${settingSelect({ page: "time", filter, name: "project", title: "Графики проекта",
      options: [["", "Графики проекта…"], ...activeProjects()] })}</div>
  ${project ? html`<h3>${projectTitle(project)}</h3>${historyCharts("Часы", hourHistory, false)}${historyCharts("Деньги", moneyHistory,
    true)}${hourHistory?.columns.length ? "" : html`<p class="muted">Времени в этом проекте ещё не писали.</p>`}` : ""}
  ${budgetList({ title: "В часах", answer: hours, isMoney: false, filter })}${state.start.money
    ? budgetList({ title: "В деньгах", answer: money, isMoney: true, filter }) : ""}</div>`;

async function editBudget({ project = "", money: isMoney }) {
  const [known] = project ? (await api(isMoney ? "money_budgets" : "budgets", { project })).budgets : [];
  const values = await ask({ title: isMoney ? "Бюджет в деньгах" : "Бюджет в часах",
    fields: [...(project ? [] : [{ name: "project", title: "Проект", options: activeProjects() }]),
    { name: "size", title: isMoney ? `Сумма${known ? `, ${known.currency}` : " в валюте проекта"}` : "Часов", type: "number",
      value: known ? isMoney ? known.limit : known.limit / 60 : "", required: true, hint: "0: убрать бюджет" },
    { name: "alert", title: "Предупредить, когда потрачено, %", type: "number", value: known?.alert || 80 },
    { name: "source", title: "Ожидаемую трату считать", value: known?.source || "estimates",
      options: [["estimates", "по оценкам записей"], ["plan", "по плану людей"]] },
    { name: "only_billable", title: "Считать только оплачиваемое", type: "flag", value: known?.only_billable }] });
  if (values) {
    const { size, alert, ...rest } = values;
    await api(isMoney ? "money_budget_set" : "hour_budget_set",
      { project, ...rest, alert: Number(alert), [isMoney ? "amount" : "hours"]: Number(size) });
    changed();
  }
}

// ---------------------------------------------------------------- the project page

export const loadProjectBudget = async key => {
  const [hours, money] = await Promise.all([api("budgets", { project: key }).catch(() => NO_BUDGETS),
    state.start.money ? api("money_budgets", { project: key }) : NO_BUDGETS]);
  return { budget: { hours: hours.budgets[0] || null, money: money.budgets[0] || null, currency: money.currency || "" } };
};

export function projectBudget({ project, budget }) {
  if (!budget || (!canEdit() && !budget.hours && !budget.money)) {
    return "";
  }
  return html`<section class="panelbox projectbudget"><h3>Бюджет</h3>${budget.hours ? budgetBar(budget.hours) : ""}${budget.money
    ? budgetBar(budget.money, budget.currency) : ""}
    <div class="actions">${canEdit()
      ? html`<button type="button" class="ghost small" data-act="budget-edit" data-project="${project.key}">${budget.hours ? "Изменить"
      : "Бюджет в часах…"}</button>` : ""}
      ${state.start.money ? html`<button type="button" class="ghost small" data-act="budget-edit" data-project="${project.key}"
        data-money="1">${budget.money ? "Изменить в деньгах" : "В деньгах…"}</button>` : ""}
      ${canEdit() ? html`<button type="button" class="ghost small" data-act="project-billable" data-project="${project.key}">Оплачивается ли
        время…</button>` : ""}
      <a class="ghost small" href="${placeWith("time", { part: "budgets", project: project.key })}">Графики</a></div></section>`;
}

// ---------------------------------------------------------------- rates

export const loadMoney = () => api("money");

const rateLine = (rate, currency) => html`<div class="linkline"><span class="grow">${rate.project ? projectTitle(rate.project)
  : "везде"}${rate.from_date ? `, с ${shortDate(rate.from_date)}` : ""}</span>
  <b>${moneyText(rate.amount, currency)} в час</b><button type="button" class="ghost small" data-act="rate-remove"
    data-id="${rate.id}">Убрать</button></div>`;

export function moneyView(money) {
  const currencyOf = project => money.projects.find(row => row.project === project)?.currency || money.currency;
  const owners = [...new Set(money.rates.map(rate => rate.place ? `place:${rate.place}` : rate.person))];
  const titleOf = owner => owner.startsWith("place:") ? money.places.find(place => `place:${place.id}` === owner)?.title || "Место"
    : personName(owner);
  return html`<div class="overview"><section
    class="panelbox"><h3>Ставки</h3>${owners.map(owner => html`<div class="rateowner"><b>${owner.startsWith("place:") ? ""
    : avatar(owner)} ${titleOf(owner)}</b>
      ${money.rates.filter(rate => (rate.place ? `place:${rate.place}` : rate.person) === owner)
        .map(rate => rateLine(rate, currencyOf(rate.project)))}</div>`)}
      ${owners.length ? "" : html`<p class="muted">Ставок нет: деньги везде будут нулём.</p>`}
      <button type="button" class="primary" data-act="rate-new">${icon("plus", 16)} Ставка</button></section>
    <section class="panelbox"><h3>Валюта</h3><p>Общая:
      <b>${money.currency}</b></p>${money.projects.map(row => html`<p>${projectTitle(row.project)}: <b>${row.currency}</b>
      <span class="muted">1 ${money.currency} = ${row.course} ${row.currency}</span></p>`)}
      <button type="button" class="ghost" data-act="money-currency">Изменить</button></section>
    <section class="panelbox"><h3>${icon("lock", 16)} Кто видит деньги</h3><p>Владелец${money.people.length
      ? `, ${money.people.map(personName).join(", ")}` : ""}. Больше никто: ни агенты, ни гости, ни выгрузки.</p>
      ${isOwner() ? html`<button type="button" class="ghost" data-act="money-people">Изменить</button>` : ""}</section></div>`;
}

export const BUDGET_ACTIONS = {
  "budget-edit": dataset => editBudget(dataset),
  async "project-billable"({ project }) {
    const values = await ask({ title: "Время проекта оплачивается?",
      text: "Это слово по умолчанию. У строки времени и у вида времени может стоять своё.",
      fields: [{ name: "billable", title: "Оплачивается", options: [["yes", "да"], ["no", "нет"]] }] });
    if (values) {
      await api("project_billable_set", { project, billable: values.billable === "yes" });
      changed();
    }
  },
  async "rate-new"(_, { extra }) {
    const people = state.start.people.filter(person => person.active && person.role !== "guest").map(person => [person.id, person.name]);
    const values = await ask({ title: "Ставка в час",
      fields: [{ name: "who", title: "Кто",
      options: [...people, ...extra.places.map(place => [`place:${place.id}`, `Место: ${place.title}`])] },
      { name: "amount", title: "Сколько в час", type: "number", required: true },
        { name: "project", title: "Только в проекте", options: [["", "везде"], ...activeProjects()],
        hint: "Ставка проекта пишется в валюте проекта" },
      { name: "from_date", title: "С какого дня", type: "date",
        hint: `Пусто: всегда. Повышение пиши с днём, например ${shortDate(isoDate(new Date()))}: прошлое не пересчитается` }] });
    if (values) {
      const { who, amount, project, from_date: from } = values;
      await api("rate_set", { ...(who.startsWith("place:") ? { place: Number(who.slice(6)) } : { person: who }), amount: Number(amount),
        ...(project ? { project } : {}), ...(from ? { from_date: from } : {}) });
      changed();
    }
  },
  async "rate-remove"({ id }) {
    await api("rate_remove", { id: Number(id) });
    changed();
  },
  async "money-currency"(_, { extra }) {
    const values = await ask({ title: "Валюта",
      fields: [{ name: "project", title: "Чья", options: [["", "общая для студии"], ...activeProjects()] },
      { name: "currency", title: "Валюта", value: extra.currency, required: true, hint: "Три буквы: USD, EUR, PLN" },
        { name: "course", title: `Сколько её в 1 ${extra.currency}`, type: "number", hint: "Только для проекта" }] });
    if (values) {
      await api("money_currency_set",
        { ...(values.project ? { project: values.project } : {}), currency: values.currency,
        ...(values.project && values.course ? { course: Number(values.course) } : {}) });
      changed();
    }
  },
  async "money-people"(_, { extra }) {
    const people = state.start.people.filter(person => person.active && !["owner", "guest"].includes(person.role));
    const values = await ask({ title: "Кто видит деньги",
      text: "Названные увидят ставки всех и бюджеты в деньгах тех проектов, что им открыты.",
      fields: [{ name: "people", title: "Люди", type: "checks", options: people.map(person => [person.id, person.name]),
        value: extra.people }] });
    for (const person of values ? people : []) {
      const isOpen = values.people.includes(person.id);
      if (isOpen !== extra.people.includes(person.id)) {
        await secure("money_person_set", { person: person.id, open: isOpen });
      }
    }
    if (values) {
      changed();
    }
  },
};
