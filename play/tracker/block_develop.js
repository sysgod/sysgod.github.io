// Block «develop» of the page: teams with their queue, releases, cycles, GitHub, agents; the games: facts, versions, pictures by Codex.
// The server's part: Tools/Tracker/core/block_develop.mjs.
import { html } from "tracker/base";
import { api, canEdit, state } from "tracker/api";
import { openNewItem } from "tracker/dialogs";
import { brief, CODEX_CARD_ACTIONS, CODEX_CARD_FORMS, codexView } from "tracker/codex";
import { bugFrom, gameView } from "tracker/games";
import { place } from "tracker/develop_kit";
import { agentPart, GIT_ACTIONS, GIT_CARD_ACTIONS, gitPart } from "tracker/develop_git";
import { cardReleases, forecastButton, inPortfolio, portfolioReleases, RELEASE_ACTIONS,
  RELEASE_CARD_ACTIONS } from "tracker/develop_releases";
import { developName, developView, keepShown, loadDevelop, TEAM_ACTIONS, TRIAGE_ACTIONS, triageButtons } from "tracker/develop_team";

// The page may be published before the service: a server that does not know the block sends no colours of tags.
const isNew = () => !!state.start.tag_looks;
const withShown = actions => Object.fromEntries(Object.entries(actions).map(([name, run]) => [name,
  (dataset, shown) => run(dataset, shown)]));

export default {
  pages: { codex: { title: "Графика", load: async () => (await api("codex_queue")).items, view: extra => codexView(extra) },
    dev: { title: "Разработка", name: developName, load: loadDevelop, view: (extra, route) => {
      keepShown({ extra, route });
      return developView(extra, route);
    } } },
  menu: [{ order: 64, hash: "#/dev", icon: "flag", title: "Разработка", isOn: base => base.startsWith("#/dev") },
    { order: 70, hash: "#/codex", icon: "art", title: "Графика" }],
  overview: [{ order: 20, view: data => canEdit() ? gameView(data.facts || [], data.facts_problem) : "" }],
  aboutProject: [{ order: 30, view: ({ project }) => (isNew() ?
    html`<p><a class="ghost small" href="${place(`p.${project.key}`)}">Очередь и выпуски</a></p>` : "") }],
  actions: { "fact-bug": (dataset, { route, extra }) => openNewItem({ type: "bug", project: route.project, steps: "",
    ...bugFrom(extra.facts, dataset) }),
    ...withShown({ ...TEAM_ACTIONS, ...TRIAGE_ACTIONS, ...RELEASE_ACTIONS, ...GIT_ACTIONS }) },
  triageButtons: [{ order: 10, view: item => (isNew() ? triageButtons(item) : "") }],
  portfolioData: portfolioReleases,
  inPortfolio: [{ order: 10, view: inPortfolio }],
  cardFields: [{ order: 62, view: cardReleases }],
  cardButtons: [{ order: 60, view: forecastButton }],
  cardParts: [{ order: 20, view: ({ item }) => brief(item) }, { order: 30, view: agentPart }, { order: 32, view: gitPart }],
  cardActions: { ...CODEX_CARD_ACTIONS, ...RELEASE_CARD_ACTIONS, ...GIT_CARD_ACTIONS },
  cardForms: CODEX_CARD_FORMS,
  filterNames: ["release", "cycle"],
  fieldLabels: { rank: "место в очереди", cycle: "отрезок", snoozed: "отложено до", release: "выпуск" },
  // An open menu of a line must not fold because somebody else changed something.
  isBusy: () => !!document.querySelector(".dev-page .tb-more[open]"),
  noticeKinds: [["review,agent", "Проверки и агенты"]],
  help: [{ order: 25, view: () => html`<section class="panelbox"><h3>Разработка</h3><ul><li><b>Очередь</b>: выше значит раньше. Строку тащат за неё саму или двигают в меню «⋯».</li>
    <li><b>Выпуск</b>: набор записей со сроком. В очереди видно, где он кончается и успеваем ли.</li><li><b>Отрезок</b>: одна или две недели, наполняется с верха очереди.</li>
    <li><b>GitHub</b>: ветка или запрос на слияние с номером записи, например T-12, сами встают на её карточку.</li></ul></section>` }],
};
