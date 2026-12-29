// Block «reports» of the page: goals, portfolios, charts, pages of reports, slides. The server's part:
// Tools/Tracker/core/block_reports.mjs.
import { api } from "tracker/api";
import { isMovingChart } from "tracker/chart_drag";
import { chartsView } from "tracker/charts";
import { mapDrawn, MAP_ACTIONS, mapJump } from "tracker/goal_map";
import { GOAL_FORMS, GOAL_PAGE_ACTIONS } from "tracker/goal_page";
import { GOAL_ACTIONS, goalsView, loadGoals } from "tracker/goals";
import { LIVE_ACTIONS } from "tracker/live_links";
import { CHART_ACTIONS } from "tracker/own_charts";
import { loadPortfolio, loadPortfolios, portfolioChange, PORTFOLIO_ACTIONS, PORTFOLIO_FORMS, portfoliosView,
  portfolioView } from "tracker/portfolios";
import { projectHealth, projectNews, projectNumbers, REPORT_ACTIONS, REPORT_FORMS, reportView } from "tracker/report";
import { loadSheets, SHEET_PAGE_ACTIONS, sheetsView } from "tracker/sheets";
import { slidesButton } from "tracker/slides";
import { askInsteadOfThing, THING_VIEW_ACTIONS } from "tracker/thing_views";
import { workloadItems } from "tracker/workload";

export default {
  pages: {
    goals: { title: "Цели", name: extra => extra?.one?.goal.title, printed: true, load: loadGoals, view: goalsView },
    portfolios: { title: "Портфели", load: loadPortfolios, view: portfoliosView },
    portfolio: { title: "Портфель", name: extra => extra?.portfolio?.title, printed: true, load: loadPortfolio,
      items: extra => (extra?.table ? workloadItems(extra) : []),
      view: portfolioView },
    sheets: { title: "Графики", name: extra => extra?.sheet?.title, printed: true, load: loadSheets, view: sheetsView },
    report: { title: "Отчёт", printed: true,
      load: ({ filter }) => api("report", { days: Number(filter.days) || 7, ...(filter.project ? { project: filter.project } : {}) }),
      view: (extra, { filter }) => reportView(extra, filter.project) },
  },
  tabs: { charts: { title: "Графики", order: 60, isWhole: true, notForGuests: true,
    load: ({ project }) => api("charts", project ? { project } : {}),
    view: (_, __, extra) => chartsView(extra) } },
  menu: [
    { group: "plans", order: 10, hash: "#/goals", icon: "goals", title: "Цели" },
    { group: "plans", order: 20, hash: "#/portfolios", icon: "portfolio", title: "Портфели" },
    { group: "plans", order: 50, hash: "#/sheets", icon: "charts", title: "Графики" },
    { group: "plans", order: 60, hash: "#/report", icon: "report", title: "Отчёт" },
  ],
  overview: [
    { order: 10, view: data => projectNumbers(data) },
    { order: 40, view: data => projectHealth(data) },
    { order: 80, view: data => projectNews(data) },
  ],
  projectLinks: [{ order: 40, view: () => slidesButton }],
  noticeKinds: [["goal,portfolio", "Цели и портфели"]],
  failed: [{ order: 20, view: askInsteadOfThing }],
  actions: { ...GOAL_ACTIONS, ...GOAL_PAGE_ACTIONS, ...MAP_ACTIONS, ...PORTFOLIO_ACTIONS, ...CHART_ACTIONS, ...SHEET_PAGE_ACTIONS,
    ...LIVE_ACTIONS, ...THING_VIEW_ACTIONS,
    ...REPORT_ACTIONS },
  forms: { ...REPORT_FORMS, ...GOAL_FORMS, ...PORTFOLIO_FORMS },
  change: portfolioChange,
  click: mapJump,
  isBusy: isMovingChart,
  drawn: mapDrawn,
};
