// What the side panel is made of (spec WK-06): tabs, each with sections that a person shows, hides, moves and sorts; ready sets of the
// studio.
// Without any choice it is the panel everybody knows: links, favourites, folders. The drawing of the tree itself is in side.js.
import { call } from "./api.js";
import { homeMeetings } from "./calendar_remind.js";
import { button, confirmDialog, icon, iconButton, make, openDialog, openMenu, timeText, toast } from "./dom.js";
import { checkMark, choice } from "./pagelist.js";
import { pageAddress } from "./render.js";
import { setOwn, settings } from "./settings.js";
import { pageSign } from "./signview.js";
import { actions, load, parts, problemText, readList, state } from "./state.js";
import { VIEW_ICONS } from "./viewkinds.js";

const MOST_TABS = 6;
const TAB_NAME = "wiki_side_tab";
const FOLDED = "wiki_side_folded";
const say = error => toast(problemText(error));

export const LINKS = { home: ["Начало", "home", "#/"], inbox: ["Входящие", "bell", "#/inbox"],
  calendar: ["Календарь", "calendar", "#/calendar"],
  library: ["Библиотека", "bookmark", "#/library"], templates: ["Шаблоны", "star", "#/templates"], trash: ["Корзина", "trash", "#/trash"],
  archive: ["Архив", "archive", "#/library/archive"], files: ["Файлы", "file", "#/files"],
  checked: ["Проверенные", "check", "#/library/verified"],
  people: ["Люди", "people", "#/people"], spaces: ["Пространства", "board", "#/spaces"], settings: ["Настройки", "settings", "#/settings"],
  page: ["Новая страница", "plus"], base: ["Новая база", "table"], meeting: ["Новая встреча", "video"], tasks: ["Мои задачи", "check"],
  tracker: ["Трекер", "check"], boards: ["Доски", "board"], help: ["Помощь", "help"] };
export const SECTIONS = { links: "Кнопки", pins: "Закреплённое", favourites: "Избранное", recent: "Недавнее", shared: "Общее со мной",
  private: "Личное",
  spaces: "Пространства", folders: "Папки", meetings: "Встречи", inbox: "Новое во входящих", tasks: "Мои задачи" };
const SORTS = { hand: "Как поставлено", updated: "Сначала изменённые", title: "По названию" };
const SORTED = ["pins", "favourites", "recent", "shared", "private"];
const MOST = { 0: "Все", 5: "5", 10: "10", 20: "20" };
const READY_TABS = { meetings: { name: "Встречи", icon: "calendar",
  parts: [{ kind: "links", items: ["calendar", "meeting"] }, { kind: "meetings" }] },
  inbox: { name: "Входящие", icon: "bell", parts: [{ kind: "links", items: ["inbox"] }, { kind: "inbox" }] },
  tasks: { name: "Задачи", icon: "check", parts: [{ kind: "tasks" }, { kind: "links", items: ["tracker", "boards"] }] },
  own: { name: "Моя вкладка", icon: "star", parts: [{ kind: "favourites" }, { kind: "recent" }] } };
const FIRST_PANEL = [{ id: "home", name: "Дом", icon: "home",
  parts: [{ kind: "links", items: ["home", "inbox", "calendar"] }, { kind: "pins" }, { kind: "favourites" },
  { kind: "recent", hidden: true }, { kind: "shared" }, { kind: "private" }, { kind: "spaces" }, { kind: "folders" },
  { kind: "links", items: ["library", "templates", "trash", "tracker", "boards", "help"] }] }];

const setOf = id => (settings.studio.side_sets || []).find(set => set.id === id);
const mustSet = () => (settings.studio.side_sets || []).find(set => set.must);
export const isOwnPanel = () => !!settings.own.side?.tabs;
export function readPanel() {
  const { tabs, set } = settings.own.side || {};
  const chosen = tabs || setOf(set)?.tabs || mustSet()?.tabs || FIRST_PANEL;
  return chosen.length ? chosen : FIRST_PANEL;
}
export const savePanel = tabs => setOwn({ side: { tabs } }).then(actions.drawSide, say);
const shownTab = () => {
  const tabs = readPanel();
  return tabs.find(tab => tab.id === localStorage.getItem(TAB_NAME)) || tabs[0];
};
const changePart = (tab, part, changes) => savePanel(readPanel().map(entry => (entry !== tab ? entry : { ...entry,
  parts: entry.parts.map(own => (own === part ? { ...own, ...changes } : own)) })));

// ---------------- the sections ----------------
const folded = new Set(readList(FOLDED));
const keyOf = (tab, part) => `${tab.id}:${part.kind}`;

function sorted(pages, { sort = "hand", most = 0 }) {
  const list = [...pages];
  if (sort === "updated") {
    list.sort((first, second) => (second.updated || 0) - (first.updated || 0));
  } else if (sort === "title") {
    list.sort((first, second) => first.title.localeCompare(second.title, "ru", { numeric: true }));
  }
  return most ? list.slice(0, most) : list;
}

export const pageRow = (page, more = {}) =>
  make("div",
    { class: `tree-row ${state.page?.path === page.path && !page.view ? "is-active" : ""}`, data: { side: page.path, ...more.data } },
  make("a", { href: pageAddress(page.path, page.view ? `view:${page.view}` : undefined), class: "tree-page", title: page.path,
    draggable: more.isMoving ? "false" : null }, page.view
    ? icon(VIEW_ICONS.table) : pageSign(page),
      make("span", { text: page.view ? page.view.split("/").slice(1).join("/") || page.view : page.title }), checkMark(page)),
  more.menu ? iconButton("more", `Действия: ${page.title}`, event => more.menu(event.currentTarget, page), { class: "tree-more" }) : null,
  more.away ? iconButton("close", `Убрать: ${page.title}`, () => more.away(page), { class: "tree-more" }) : null);

function linkOf(name) {
  const [label, sign, address] = LINKS[name] || [];
  if (!label) {
    return null;
  }
  const tracker = state.config.tracker || "../tracker/";
  const place = { tracker, boards: state.config.boards }[name] || address;
  const work = { page: () => actions.newPage(), base: () => actions.newBase(), meeting: () => actions.newMeeting(),
    help: event => actions.openHelp(event.currentTarget),
    tasks: () => actions.showTasks() }[name];
  if (name === "boards" && !place) {
    return null;
  }
  return work ? button(label, work, { class: "side-help", icon: sign, data: { role: name === "help" ? "help" : `quick-${name}` } })
    : make("a", { href: place, data: { role: name } }, icon(sign), make("span", { text: label }), name === "inbox" ? parts.unread : null);
}

const DRAWN = {
  links: part => make("nav", { class: "side-links" }, (part.items || []).map(linkOf)),
  pins: part => sorted(state.side.pins, part)
  .map(page => pageRow(page, { away: () => actions.pin(page, false), data: { pin: page.view || page.path } })),
  recent: part => sorted(state.side.recent, { most: 10, ...part }).map(page => pageRow(page)),
  shared: part => sorted(state.side.shared, part).map(page => pageRow(page)),
  private: part => sorted(state.side.private, part).map(page => pageRow(page, { menu: actions.pageMenu })),
  spaces: () =>
  state.side.spaces.map(space => make("div", { class: "tree-row", data: { space: space.id } },
    make("a", { class: "tree-page", href: `#/space/${space.id}`, title: space.about || space.name },
    space.icon ? pageSign(space) : icon("people"), make("span", { text: space.name })),
  iconButton("plus", `Страница в пространстве: ${space.name}`, () => actions.newPage(space.folder.replace(/\.md$/i, "")),
    { class: "tree-more" }))),
  meetings: () =>
  later("meetings", async () => (await homeMeetings()) || make("p", { class: "soft side-words", text: "Встреч на три дня нет." })),
  inbox: () => later("inbox", async () => {
    const { news } = await call("inbox", { limit: 12, unread: true });
    return make("div", {},
      news.length ? news.map(entry => make("a", { class: "side-news", href: entry.path ? pageAddress(entry.path) : "#/inbox" },
      make("b", { text: `${entry.author}: ${entry.what}` }),
      make("small", { text: `${entry.title} · ${timeText(entry.created)}` }))) : make("p",
      { class: "soft side-words", text: "Нового нет." }));
  }),
  tasks: () => later("tasks", async () => {
    const { tasks } = await call("my_tasks", { limit: 12 });
    return make("div", {},
      tasks.length
      ? tasks.map(entry =>
        make("a", { class: `side-news ${entry.isLate ? "is-late" : ""}`,
          href: pageAddress(entry.path, `row:${entry.table}/${entry.title}`) },
      make("b", { text: entry.title }), make("small", { text: [entry.status, entry.page].filter(Boolean).join(" · ") }))) : make("p",
      { class: "soft side-words", text: "Задач нет." }));
  }),
};
// Lists that are asked for when their tab is opened; what was seen last stands there meanwhile.
const kept = new Map();
const FRESH_MS = 30000;
function later(name, read) {
  const old = kept.get(name);
  const box = make("div", {}, old?.element || make("p", { class: "soft side-words", text: "Загружаю…" }));
  if (!old || Date.now() - old.time > FRESH_MS) {
    kept.set(name, { element: old?.element, time: Date.now() });
    read().then(element => {
      kept.set(name, { element, time: Date.now() });
      (box.isConnected ? box : parts.sections.querySelector(`[data-section=${name}] > div`))?.replaceChildren(element);
    }).catch(() => box.replaceChildren(make("p", { class: "soft side-words", text: "Не загрузилось." })));
  }
  return box;
}
export const forgetLater = () => kept.clear();

const ADDS = { favourites: () => actions.newPage(), private: () => actions.newPrivate(),
  folders: () => actions.newPage(state.folder || "StudioDocs"), spaces: () => actions.newSpace(),
  recent: null };

function partMenu(anchor, tab, part) {
  const at = tab.parts.indexOf(part);
  const step = by => {
    const list = [...tab.parts];
    list.splice(at + by, 0, list.splice(at, 1)[0]);
    savePanel(readPanel().map(entry => (entry === tab ? { ...entry, parts: list } : entry)));
  };
  openMenu(anchor,
    [...(SORTED.includes(part.kind)
      ? [{ words: "Порядок" },
        ...Object.entries(SORTS).map(([value, label]) => ({ label, isActive: (part.sort || "hand") === value, role: `sort-${value}`,
    run: () => changePart(tab, part, { sort: value }) })), { words: "Сколько страниц" },
    ...Object.entries(MOST).map(([value, label]) => ({ label, isActive: (part.most || 0) === Number(value), role: `most-${value}`,
    run: () => changePart(tab, part, { most: Number(value) }) }))] : []),
  part.kind === "folders" ? { label: "Свернуть всё", icon: "up", role: "fold-all", run: () => actions.foldTree() } : null,
  at > 0 ? { label: "Выше", icon: "up", role: "part-up", run: () => step(-1) } : null, at < tab.parts.length - 1
  ? { label: "Ниже", icon: "down", role: "part-down", run: () => step(1) } : null,
  { label: "Спрятать раздел", icon: "eye", role: "part-hide", run: () => {
    changePart(tab, part, { hidden: true });
    toast("Раздел спрятан", { label: "Настроить панель", run: panelDialog });
  } }, { label: "Настроить панель", icon: "settings", role: "panel", run: panelDialog }], { label: SECTIONS[part.kind] });
}

function drawPart(tab, part) {
  if (part.hidden || !Object.hasOwn(SECTIONS, part.kind)) {
    return null;
  }
  if (part.kind === "links") {
    return DRAWN.links(part);
  }
  const body = { folders: () => parts.tree, favourites: () => parts.favourites }[part.kind]?.() || DRAWN[part.kind](part);
  const isEmpty = part.kind === "favourites" ? !state.favourites.length : Array.isArray(body) && !body.length;
  // An empty section says nothing; the ones a person has asked for themselves stay with a word about what will stand there.
  if (isEmpty && !isOwnPanel()) {
    return null;
  }
  const key = keyOf(tab, part);
  const isFolded = folded.has(key);
  const head = make("div", { class: "side-head-row" },
    make("h3", {}, make("button", { type: "button", "aria-expanded": String(!isFolded), onclick: () => {
    folded[isFolded ? "delete" : "add"](key);
    localStorage.setItem(FOLDED, JSON.stringify([...folded]));
    drawSections();
  } }, SECTIONS[part.kind], icon("chevron"))),
    iconButton("more", `Раздел: ${SECTIONS[part.kind]}`, event => partMenu(event.currentTarget, tab, part), { class: "tree-more" }),
  part.kind === "folders"
  ? iconButton("minus", "Свернуть всё дерево", () => actions.foldTree(), { class: "tree-more", data: { role: "fold-tree" } }) : null,
  ADDS[part.kind]
  ? iconButton("plus", `Добавить: ${SECTIONS[part.kind]}`, ADDS[part.kind],
    { class: "tree-more", data: { role: `add-${part.kind}` } }) : null);
  return make("section", { class: "side-section", data: { section: part.kind } }, head, isFolded ? null : isEmpty
    ? make("p", { class: "soft side-words", text: "Пока пусто." }) : body);
}

export const favouritesPart = () => readPanel().flatMap(tab => tab.parts).find(part => part.kind === "favourites") || {};
export const shownFavourites = () => sorted(state.favourites, favouritesPart());

export function drawSections() {
  const tabs = readPanel();
  const tab = shownTab();
  parts.sideTabs.hidden = tabs.length < 2;
  parts.sideTabs.replaceChildren(
    ...tabs.map(entry => iconButton(entry.icon in { home: 1, calendar: 1, bell: 1, check: 1, star: 1, people: 1, folder: 1, chart: 1 }
      ? entry.icon : "star", entry.name, () => {
    localStorage.setItem(TAB_NAME, entry.id);
    drawSections();
  }, { "aria-pressed": String(entry === tab), data: { sideTab: entry.id } })));
  parts.sections.replaceChildren(...tab.parts.map(part => drawPart(tab, part)).filter(Boolean));
  parts.unread.hidden = !state.unread;
}

export async function loadSections() {
  const side = await load("side", {}, "side").catch(() => null);
  state.side = side || state.side;
  if (side) {
    state.favourites = side.favourites;
    settings.studio.side_sets = side.sets;
  }
}

// ---------------- the window where the panel is put together ----------------
const copyOf = value => JSON.parse(JSON.stringify(value));
export function panelDialog() {
  let tabs = copyOf(readPanel());
  let open = tabs.find(tab => tab.id === shownTab().id) || tabs[0];
  const body = make("div", { class: "dialog-body panel-setup" });
  const save = () => savePanel(tabs).then(draw);
  const move = (list, from, by) => {
    list.splice(from + by, 0, list.splice(from, 1)[0]);
    save();
  };
  const steps = (list, index, name) => [iconButton("up", `Выше: ${name}`, () => move(list, index, -1), { disabled: !index }),
    iconButton("down", `Ниже: ${name}`, () => move(list, index, 1), { disabled: index === list.length - 1 })];
  const openLinks = new Set();
  const partRow = (part, index) => {
    const box = make("input", { type: "checkbox", checked: !part.hidden, data: { part: part.kind }, onchange: () => {
      part.hidden = !box.checked;
      save();
    } });
    const items = part.kind !== "links" ? null : make("div", { class: "link-choice" }, Object.entries(LINKS).map(([name, [label]]) => {
      const own = make("input", { type: "checkbox", checked: part.items.includes(name), data: { link: name }, onchange: () => {
        part.items = own.checked ? [...part.items, name] : part.items.filter(entry => entry !== name);
        save();
      } });
      return make("label", { class: "scope" }, own, make("span", { text: label }));
    }));
    return make("div", { class: "panel-part" },
      make("div", { class: "share-row" }, make("label", { class: "scope" }, box, make("span", { text: SECTIONS[part.kind] })),
      items ? make("details",
        { open: openLinks.has(part), ontoggle: event => openLinks[event.currentTarget.open ? "add" : "delete"](part) },
        make("summary", { text: `кнопок: ${part.items.length}` }), items) : null, steps(open.parts, index, SECTIONS[part.kind])));
  };
  const missing = () => Object.keys(SECTIONS).filter(kind => kind === "links" || !open.parts.some(part => part.kind === kind));
  function draw() {
    const name = make("input", { "aria-label": "Имя вкладки", value: open.name, maxlength: 40, onchange: () => {
      open.name = name.value.trim() || open.name;
      save();
    } });
    body.replaceChildren(make("div", { class: "screen-tabs" },
      tabs.map(tab => make("button", { type: "button", "aria-pressed": String(tab === open), data: { setupTab: tab.id }, onclick: () => {
      open = tab;
      draw();
    } }, tab.name)), tabs.length < MOST_TABS
      ? button("Вкладка",
        event => openMenu(event.currentTarget, Object.entries(READY_TABS).map(([kind, tab]) => ({ label: tab.name, icon: tab.icon,
      role: `tab-${kind}`, run: () => {
        open = { id: `${kind}_${Math.random().toString(36).slice(2, 8)}`, ...copyOf(tab) };
        tabs.push(open);
        save();
      } })), { label: "Новая вкладка" }), { class: "quiet small", icon: "plus", data: { role: "tab-add" } }) : null),
    make("div", { class: "share-row" }, name, tabs.length > 1
      ? [...steps(tabs, tabs.indexOf(open), open.name), iconButton("trash", `Убрать вкладку: ${open.name}`, () => {
      tabs = tabs.filter(tab => tab !== open);
      [open] = tabs;
      save();
    }, { data: { role: "tab-remove" } })] : null), ...open.parts.map(partRow),
    missing().length
    ? choice("Добавить раздел", "", { "": "Добавить раздел…", ...Object.fromEntries(missing().map(kind => [kind, SECTIONS[kind]])) },
      kind => {
      open.parts.push({ kind, ...(kind === "links" ? { items: ["library"] } : {}) });
      save();
    }) : "",
    setsRow());
  }
  function setsRow() {
    const sets = settings.studio.side_sets || [];
    const take = async id => {
      try {
        const { side } = await call("side_take", { id });
        settings.own.side = side;
        await actions.loadSettings();
        actions.drawSide();
        tabs = copyOf(readPanel());
        [open] = tabs;
        draw();
        toast(id ? "Панель как в наборе" : "Панель снова исходная");
      } catch (error) {
        say(error);
      }
    };
    return make("div", { class: "panel-sets" }, make("h3", { text: "Готовые наборы" }),
      make("div", { class: "actions chips" }, sets.map(set => button(set.name, () => take(set.id), { class: "quiet small",
      data: { takeSet: set.name } })),
      button("Вернуть исходную", () => take(""), { class: "quiet small", icon: "undo", data: { role: "panel-reset" } }),
    state.me.role === "owner"
    ? button("Наборы студии", () => setsDialog(tabs), { class: "quiet small", icon: "settings", data: { role: "panel-sets" } }) : null));
  }
  draw();
  openDialog("Боковая панель", body, { wide: true });
}

// The owner keeps the sets: a set that is a must stands for everybody who has not put the panel together themselves.
function setsDialog(mine) {
  let sets = copyOf(settings.studio.side_sets || []);
  const body = make("div", { class: "dialog-body" });
  const save = async () => {
    try {
      sets = (await call("side_sets", { sets })).sets;
      settings.studio.side_sets = sets;
      actions.drawSide();
    } catch (error) {
      say(error);
      sets = copyOf(settings.studio.side_sets || []);
    }
    draw();
  };
  const row = (set, index) => {
    const name = make("input", { "aria-label": "Имя набора", value: set.name, onchange: () => {
      set.name = name.value.trim() || set.name;
      save();
    } });
    const must = make("input", { type: "checkbox", checked: set.must, data: { role: "set-must" }, onchange: () => {
      sets.forEach(entry => {
        entry.must = entry === set && must.checked;
      });
      save();
    } });
    const move = by => {
      sets.splice(index + by, 0, sets.splice(index, 1)[0]);
      save();
    };
    return make("div", { class: "share-row panel-set", data: { set: set.name } }, name,
      make("label", { class: "scope" }, must, make("span", { text: "для всех" })),
      iconButton("up", `Выше: ${set.name}`, () => move(-1), { disabled: !index }),
      iconButton("down", `Ниже: ${set.name}`, () => move(1), { disabled: index === sets.length - 1 }),
      iconButton("copy", `Копия: ${set.name}`, () => {
        sets.splice(index + 1, 0, { ...copyOf(set), id: "", name: `${set.name} (копия)`, must: false });
        save();
      }), iconButton("trash", `Удалить: ${set.name}`, async () => {
        if (await confirmDialog("Удалить набор?", `У тех, кто взял «${set.name}», панель станет исходной.`, "Удалить", { danger: true })) {
          sets.splice(index, 1);
          save();
        }
      }));
  };
  function draw() {
    body.replaceChildren(
      make("p", { class: "soft",
        text: "Набор «для всех» стоит у каждого, кто не собрал панель сам. Остальные наборы человек берёт по желанию." }), ...sets.map(row),
      button("Моя панель как новый набор", () => {
        sets.push({ name: `Набор ${sets.length + 1}`, must: false, tabs: copyOf(mine) });
        save();
      }, { class: "primary", icon: "plus", data: { role: "set-new" } }));
  }
  draw();
  openDialog("Наборы панели для студии", body, { wide: true });
}
