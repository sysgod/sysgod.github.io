// Block «work» of the page: everyday work: lists of a person, projects, messages, the live room. The server's part: Tools/Tracker/core/block_work.mjs.
import { changed } from "tracker/hooks";
import { html, icon } from "tracker/base";
import { api, attempt, canEdit, countOf, isGuest, loadItems, state } from "tracker/api";
import { keepInLetter, MESSAGE_ACTIONS, MESSAGE_FORMS, messagesView, messageView } from "tracker/messages";
import { MY_ACTIONS, myView, triageView } from "tracker/my_work";
import { careView, drawPane, INBOX_ACTIONS, INBOX_FORMS, INBOX_KEYS, inboxChange, inboxView, loadCare, loadInbox, markTab } from "tracker/inbox_page";
import { loadMyPage, MODE_ACTIONS } from "tracker/my_modes";
import { crumbs, loadSteps, loadTrash, remember, STEP_ACTIONS, stepsView, trashView } from "tracker/first_steps";
import { homeView, HOME_ACTIONS, HOME_FORMS, hubView, loadHome, loadHub, loadYear, yearView } from "tracker/home_page";
import { loadPerson, markAway, PERSON_ACTIONS, personView, warnAway } from "tracker/person_page";
import { keepInPage, loadPage, loadPages, NOTES_TAB, PAGE_ACTIONS, PAGE_FORMS, pagesView, pageView } from "tracker/pages_page";
import { keepInNews, loadNews, NEWS_ACTIONS, NEWS_FORMS, newsView } from "tracker/news_page";
import { keptView, loadKept, loadSearch, loadTag, loadTags, SEARCH_ACTIONS, SEARCH_FORMS, searchChange, searchView, TAG_ACTIONS, tagsView, tagView } from "tracker/search_page";
import { activityPart, briefPart, browseGo, browseLine, loadBrowse, milestonesPart, nothingFound, OVERVIEW_ACTIONS, OVERVIEW_FORMS, overviewData, placesPart, resourcesPart, starMenu } from "tracker/overview_parts";
import {
  aboutProject, filesView, loadOverview, loadProjects, overviewView, PROJECT_ACTIONS, PROJECT_FORMS, projectLinks, projectSections,
  projectsPage, projectVersions,
} from "tracker/project_page";
import { startRoom } from "tracker/room";
import { ITEM_CARD_ACTIONS } from "tracker/item_menu";
import { foldGroup, groupMenu, LIST_ACTIONS, LIST_FORMS, whereButtons } from "tracker/list_tools";
import { toggleChildren } from "tracker/list_view";
import { LIST_KEYS } from "tracker/list_keys";
import { placeBeside } from "tracker/list_drag";
import { EMBED_TAB, TAB_ACTIONS } from "tracker/project_tabs";
import { calendarChange } from "tracker/calendar";
import { newOwnFields } from "tracker/list_tools";
import { react } from "tracker/talk";
import { askAbout, isAssistant } from "tracker/ai_panel";
import { sumMenu } from "tracker/table_keys";
import { addChildren } from "tracker/item_parts";
import { goWith } from "tracker/list_tools";
import { keepInItem } from "tracker/item_files";
import { applyLook, foldButton, LOOK_ACTIONS, lookChange, lookView } from "tracker/look";

export default {
  pages: {
    home: { title: "Главная", load: () => loadHome(), view: extra => homeView(extra) },
    hub: { title: "Уголок студии", printed: true, load: () => loadHub(), view: extra => hubView(extra) },
    year: { title: "Мой год", printed: true, load: route => loadYear(route), view: extra => yearView(extra) },
    my: { title: "Мои", forGuests: true, printed: true, load: route => loadMyPage(route), items: extra => extra.todo, view: (extra, route) => myView(extra, route) },
    inbox: { title: "Входящие", forGuests: true, load: route => loadInbox(route), view: (extra, route) => inboxView(extra, route) },
    notices: { title: "Вести: какие и куда", load: () => loadCare(), view: extra => careView(extra) },
    search: { title: "Поиск", forGuests: true, printed: true, load: route => loadSearch(route), items: extra => extra.items, view: (extra, route) => searchView(extra, route) },
    view: { title: "Поиск", load: route => loadKept(route), view: extra => keptView(extra) },
    tags: { title: "Метки", load: route => loadTags(route), view: extra => tagsView(extra) },
    tag: { title: "Метка", printed: true, name: extra => extra && `#${extra.tag}`, load: route => loadTag(route), items: extra => extra.items, view: extra => tagView(extra) },
    person: { title: "Человек", printed: true, name: extra => extra && extra.person.name, load: route => loadPerson(route), items: extra => extra.open, view: extra => personView(extra) },
    pages: { title: "Знания", load: route => loadPages(route), view: (extra, { filter }) => pagesView(extra, filter) },
    page: { title: "Страница", printed: true, name: extra => extra && (extra.page.title || "Страница"), load: route => loadPage(route), view: extra => pageView(extra) },
    news: { title: "Новости проекта", printed: true, load: route => loadNews(route), view: (extra, route) => newsView(extra, route) },
    steps: { title: "С чего начать", load: () => loadSteps(), view: extra => stepsView(extra) },
    triage: { title: "Разобрать", load: async () => (await loadItems({ status: "triage", sort: "created", ...(state.start.tag_looks ? { awake: true } : {}) })).items,
      view: extra => triageView(extra) },
    trash: { title: "Корзина", load: () => loadTrash({ loadItems }), view: extra => trashView(extra) },
    look: { title: "Вид и меню", load: async () => ({}), view: () => lookView() },
    projects: { title: "Проекты", forGuests: true, load: async route => {
      const projects = await loadProjects();
      if (!state.start.has_work || isGuest()) {
        return { projects };
      }
      const browse = await loadBrowse(route);
      return { browse, projects: browse.projects.map(found => ({ ...found, ...projects.find(project => project.key === found.key) })) };
    }, view: ({ projects, browse }, { filter }) => html`${browse ? browseLine(filter, browse) : ""}${projects.length ? projectsPage(projects) : nothingFound()}` },
    files: { title: "Файлы", load: ({ filter }) => api("project_files", { ...(filter.project ? { key: filter.project } : {}), ...(state.start.has_work ? Object.fromEntries(["kind", "author", "since", "text"].filter(name => filter[name]).map(name => [name, filter[name]])) : {}) }),
      view: (extra, { filter }) => filesView(extra, filter) },
    messages: { title: "Сообщения", load: ({ filter }) => api("messages", Object.fromEntries(["project", "from", "text"].filter(name => filter[name]).map(name => [name, filter[name]]))),
      view: (extra, { filter }) => messagesView(extra, filter.project || "", filter) },
    message: { title: "Сообщение", printed: true, load: ({ filter }) => api("message", { id: Number(filter.id) || 0 }),
      view: extra => messageView(extra) },
  },
  tabs: { embed: EMBED_TAB, notes: NOTES_TAB, overview: { title: "Обзор", order: 80, onlyProject: true, isWhole: true, load: ({ project }) => loadOverview(project),
    view: (_, __, extra) => overviewView(extra) } },
  menu: [
    { order: 5, hash: "#/home", icon: "home", title: "Главная" },
    { order: 10, hash: "#/my", icon: "mine", title: "Мои", forGuests: true },
    { order: 20, hash: "#/inbox", icon: "inbox", title: "Входящие", count: () => state.start.inbox, isHot: true, forGuests: true },
    { order: 30, hash: "#/messages", icon: "comment", title: "Сообщения" },
    { order: 40, hash: "#/triage", icon: "triage", title: "Разобрать", count: () => countOf(() => true, "triage") },
    { order: 45, hash: "#/pages", icon: "book", title: "Знания", isOn: base => /^#\/pages?\b/.test(base) },
    { group: "last", order: 32, hash: "#/tags", icon: "tag", title: "Метки", isOn: base => /^#\/tags?\b/.test(base) },
    { group: "last", order: 1, hash: "#/steps", icon: "help", title: "С чего начать" },
    { group: "last", order: 30, hash: "#/trash", icon: "trash", title: "Корзина" },
  ],
  overviewData,
  overview: [
    { order: 5, view: data => resourcesPart(data) }, { order: 12, view: data => briefPart(data) }, { order: 32, view: data => milestonesPart(data) },
    { order: 34, view: data => placesPart(data) }, { order: 88, view: data => activityPart(data) },
    { order: 30, view: data => aboutProject(data) },
    { order: 50, view: data => projectLinks(data) },
    { order: 60, view: data => projectVersions(data) },
    { order: 90, view: data => projectSections(data) },
  ],
  projectLinks: [
    { order: 20,
      view: project => html`<a class="ghost" href="#/files?project=${encodeURIComponent(project.key)}">${icon("files", 16)} Все файлы проекта</a>` },
    { order: 30,
      view: project => html`<a class="ghost" href="#/messages?project=${encodeURIComponent(project.key)}">${icon("comment", 16)} Сообщения</a>` },
    { order: 50,
      view: () => canEdit() ? html`<button type="button" class="ghost" data-act="setup-copy">Взять настройки другого проекта</button>` : "" },
  ],
  cardActions: ITEM_CARD_ACTIONS,
  keys: LIST_KEYS,
  filters: [{ order: 1, view: (filter, about) => state.start.has_work && !isGuest() ? whereButtons(filter, about) : "" }],
  filterNames: ["closed_by"],
  addChildren,
  // The words of the window go to the assistant as a question; the project is made only when the person takes its offer.
  projectWays: [{ name: "helper", title: "с Муркой: она предложит разделы, поля и записи", isOn: () => isAssistant(),
    run: ({ key, title, description }) => askAbout(null, { question: `Собери новый проект «${title || key}», короткое имя ${key}. ${description || "О чём он: "}`, fill: true }) }],
  newFields: [{ order: 40, view: (values, own) => newOwnFields(values.project, own) }],
  placeBeside,
  keepFile: box => keepInPage(box) || keepInNews(box) || keepInLetter(box) || keepInItem(box),
  keyWords: INBOX_KEYS,
  sideTop: [{ order: 10, view: link => starMenu().map(link) }],
  above: [{ order: 10, view: route => state.start.has_work && route.page !== "home" && route.view !== "timeline" ? crumbs() : "" }],
  actions: { ...LOOK_ACTIONS, ...LIST_ACTIONS, ...TAB_ACTIONS, ...INBOX_ACTIONS, ...MODE_ACTIONS, ...STEP_ACTIONS, ...HOME_ACTIONS, ...PERSON_ACTIONS, ...PAGE_ACTIONS, ...NEWS_ACTIONS, ...SEARCH_ACTIONS, ...TAG_ACTIONS, ...OVERVIEW_ACTIONS, ...MY_ACTIONS, ...PROJECT_ACTIONS, ...MESSAGE_ACTIONS },
  forms: { ...LIST_FORMS, ...INBOX_FORMS, ...HOME_FORMS, ...PAGE_FORMS, ...NEWS_FORMS, ...SEARCH_FORMS, ...OVERVIEW_FORMS, ...PROJECT_FORMS, ...MESSAGE_FORMS },
  settings: [{ order: 1, view: () => state.start.has_work && !isGuest() ? html`<section class="panelbox"><h3>Вид и меню</h3><p class="muted">Тема, плотность, цвета, начало недели, даты, порядок меню.</p>
    <div class="actions"><a class="ghost" href="#/look">Вид и меню</a><a class="ghost" href="#/notices">Вести: какие и куда</a></div></section>` : "" }],
  sideHead: [{ order: 10, view: () => state.start.has_work ? foldButton() : "" }],
  // A page and a news that are being written are not drawn anew by the news of others.
  isBusy: () => !!document.querySelector("#content [data-page], #content .wk-compose"),
  cardDrawn: layer => markAway(layer),
  windowDrawn: window_ => markAway(window_),
  assigned: (person, code) => warnAway(person, code),
  drawn(root, isFirst) {
    applyLook();
    drawPane({ route: { page: location.hash.startsWith("#/inbox") || (location.hash.startsWith("#/item/") && !!root.querySelector(".wk-inbox")) ? "inbox" : "" } });
    markTab(state.start.inbox);
    markAway(root);
    if (isFirst) {
      setTimeout(remember);
      const key = decodeURIComponent(location.hash.match(/^#\/project\/([^/?]+)/)?.[1] || "");
      if (key && state.start.has_work && !isGuest()) {
        api("project_open", { key }).catch(() => {});
      }
    }
  },
  change(target, { route }) {
    const { dataset, value } = target;
    if (lookChange(target) || calendarChange(target) || searchChange(target, { route }) || inboxChange(target, { route })) {
      return true;
    }
    if (dataset.browse) {
      browseGo(route, { [dataset.browse]: value });
      return true;
    }
    if (dataset.files) {
      goWith(route, { [dataset.files]: value });
      return true;
    }
    if (dataset.actChange === "closed-days") {
      goWith(route, { recent_days: value, status: "" });
      return true;
    }
    if (dataset.version) {
      attempt(() => api("version_set", { project: route.project, name: dataset.version, status: value })).then(changed);
      return true;
    }
    return false;
  },
  click(event, shown) {
    const sign = event.target.closest("[data-react]");
    if (sign) {
      attempt(async () => await react(sign.dataset.react, sign.dataset.sign) && changed());
      return true;
    }
    const button = event.target.closest("[data-fold], [data-group-menu], [data-unfold], [data-sum]");
    if (button?.dataset.unfold) {
      toggleChildren(button.dataset.unfold);
      changed();
    } else if (button?.dataset.sum) {
      sumMenu(button.dataset.sum, shown);
    } else if (button) {
      (button.dataset.groupMenu === undefined ? foldGroup : groupMenu)(button.dataset, shown);
    }
    return !!button;
  },
  begin: onNews => isGuest() ? undefined : startRoom(onNews),
};
