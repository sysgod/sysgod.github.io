// Block «capacity» of the page: hours of people: load, the plan of people, time, timesheets, budgets, rates. The server's part:
// Tools/Tracker/core/block_capacity.mjs.
import { html } from "tracker/base";
import { api, attempt, canEdit, isGuest, state } from "tracker/api";
import { BUDGET_ACTIONS, budgetsView, loadBudgets, loadMoney, loadProjectBudget, moneyView, projectBudget } from "tracker/budgets";
import { line, openCard, openCode } from "tracker/card";
import { COMPARE_ACTIONS, compareView, loadCompare } from "tracker/load_compare";
import { loadPeoplePlan, PEOPLE_PLAN_ACTIONS, peoplePlanView } from "tracker/people_plan";
import { isMovingStrip } from "tracker/strip_drag";
import { chooseTag, loadTimeReport, TIME_ACTIONS, TIME_CARD_ACTIONS, timeBlock, timerMark, timeView } from "tracker/time";
import { loadTimeSetup, TIME_SETUP_ACTIONS, timeFileChanged, timeSetupView } from "tracker/time_setup";
import { loadSheet, loadSheets, SHEET_ACTIONS, SHEET_FORMS, sheetCellChanged, sheetsView, sheetView } from "tracker/timesheet";
import { askOwnDays, loadProjectLoad, loadWorkload, projectLoadView, WORKLOAD_ACTIONS, workloadItems,
  workloadView } from "tracker/workload";

// Pages of several parts: «Загрузка людей» and «Время». The first part opens by itself.
const LOAD_PARTS = {
  load: { title: "Загрузка", load: loadWorkload, view: workloadView },
  plan: { title: "План людей", load: loadPeoplePlan, view: peoplePlanView, isShown: () => state.start.people_plan !== "none" },
  compare: { title: "План, оценка, факт", load: loadCompare, view: compareView },
};
const TIME_PARTS = {
  report: { title: "Отчёт", load: loadTimeReport, view: timeView },
  sheet: { title: "Мой табель", load: loadSheet, view: sheetView },
  sheets: { title: "Табели", load: loadSheets, view: sheetsView },
  budgets: { title: "Бюджеты", load: loadBudgets, view: budgetsView },
  money: { title: "Ставки", load: loadMoney, view: moneyView, isShown: () => !!state.start.money },
  setup: { title: "Настройка", load: loadTimeSetup, view: timeSetupView },
};

const partOf = (parts, filter) => parts[filter.part]?.isShown?.() === false ? Object.keys(parts)[0] : parts[filter.part] ? filter.part
  : Object.keys(parts)[0];

function pageOfParts({ page, title, parts }) {
  return { title, printed: true, load: route => parts[partOf(parts, route.filter)].load(route),
    items: extra => extra?.table ? workloadItems(extra) : [],
    view(extra, { filter }) {
      const chosen = partOf(parts, filter);
      return html`<div class="pageparts" role="tablist">${Object.entries(parts).filter(([, part]) => part.isShown?.() !== false)
        .map(([name, part], index) => html`<a role="tab" aria-selected="${name === chosen}"
        class="${name === chosen ? "on" : ""}" href="#/${page}${index ? `?part=${name}` : ""}">${part.title}</a>`)}</div>${parts[chosen]
          .view(extra, filter)}`;
    } };
}

export default {
  pages: {
    workload: pageOfParts({ page: "workload", title: "Загрузка людей", parts: LOAD_PARTS }),
    time: pageOfParts({ page: "time", title: "Время", parts: TIME_PARTS }),
  },
  tabs: { load: { title: "Загрузка", order: 55, onlyProject: true, isWhole: true, notForGuests: true, load: loadProjectLoad,
    view: (_, __, extra) => projectLoadView(extra) } },
  menu: [
    { group: "plans", order: 30, hash: "#/workload", icon: "load", title: "Загрузка людей" },
    { group: "plans", order: 40, hash: "#/time", icon: "clock", title: "Время" },
  ],
  overview: [{ order: 45, view: data => projectBudget(data) }],
  overviewData: async key => isGuest() ? {} : loadProjectBudget(key),
  noticeKinds: [["timesheet,budget,money", "Табели и бюджеты"]],
  fieldLabels: { load_share: "доля дня", day_load: "часы по дням" },
  actions: { ...WORKLOAD_ACTIONS, ...PEOPLE_PLAN_ACTIONS, ...COMPARE_ACTIONS, ...TIME_ACTIONS, ...SHEET_ACTIONS, ...TIME_SETUP_ACTIONS,
    ...BUDGET_ACTIONS },
  forms: SHEET_FORMS,
  change: (target, shown) => sheetCellChanged(target, shown) || timeFileChanged(target) || chooseTag(target),
  isBusy: isMovingStrip,
  topbar: [{ order: 10, view: () => timerMark() }],
  cardMore: [{ order: 60, view: item => item.type === "idea" ? ""
    : html`${line("Доля дня, %",
    html`<input type="number" min="0" max="300" data-set-number="load_share" value="${item.load_share || ""}" placeholder="50">`)}
    ${item.due_date && canEdit()
      ? line("Часы по дням", html`<button type="button" class="ghost" data-card="own-days">${item.has_own_days ? "Расписано своё"
      : "Ровно по оценке"}</button>`) : ""}` }],
  cardParts: [{ order: 50, view: card => card.item.type === "idea" ? "" : timeBlock(card) }],
  cardActions: { ...TIME_CARD_ACTIONS, "own-days": () => askOwnDays(openCode()).then(() => openCard(openCode(), { quiet: true })) },
  cardClick({ dataset }) {
    if (dataset.timeRemove) {
      attempt(() => api("time_remove", { id: Number(dataset.timeRemove) })).then(() => openCard(openCode(), { quiet: true }));
    }
    return !!dataset.timeRemove;
  },
};
