// Boards of the whole studio for whoever runs them (spec BD-03 §11): all boards with filters and many at once, owners, embeds, teams.
import { call } from "./api.mjs";
import { STATES } from "./board_windows.mjs";
import { element, iconButton, openDialog, openMenu, saveFile, toast } from "./dom.mjs";
import { icon } from "./icons.mjs";
import { Selection } from "./list_select.mjs";
import { openAccess } from "./manage.mjs";
import { button, choose, day, guarded, iconFace, many, studioPeople, table, tableFile } from "./page_parts.mjs";
import { openMake, openMerge, openSpacePeople, openSpaceSettings, openDelete } from "./space_windows.mjs";

const OPEN = [["", "студии"], ["comment", "для комментариев"], ["view", "для просмотра"], ["closed", "названным людям"]];
const openTo = team => OPEN.find(([id]) => id === team)?.[1] || team;
const LINK_NAME = { view: "ссылка: смотрят", comment: "ссылка: комментируют", edit: "ссылка: меняют" };
const MOST_ROWS = 20000;

// ---------------------------------------------------------------- all boards

// Stands in for the page of boards, so ticks and the bar of many boards are the same as there.
class Explorer {
  constructor(page) {
    this.page = page;
    this.root = page.root;
    this.grid = element("div");
    this.boards = [];
    this.filter = { trash: page.more === "trash" };
    this.given = { sort: "updated", ...(page.more === "trash" ? { trash: true } : page.more === "shared" ? { shared: true } : {}) };
    this.selection = new Selection(this);
  }

  async load() {
    const { boards, next } = await call("office_boards", this.given);
    this.take(boards, next);
  }

  take(boards, next) {
    this.boards = boards.map(board => ({ ...board, level: "manage" }));
    this.next = next;
    this.filter.trash = !!this.given.trash;
    this.show();
    this.selection.show();
  }

  show() {
    const rows = this.boards.map(board => {
      const card = element("span", { class: "tickcell", "data-board": board.id });
      this.selection.dress(board, card);
      return [card, element("a", { href: `#/${board.id}` }, board.title), board.author_name || "нет владельца", board.space_title || "",
        openTo(board.team), board.link_level ? LINK_NAME[board.link_level] : "",
        board.label_name || "", STATES.find(([id]) => id && id === board.status)?.[1] || "", String(board.objects), day(board.updated),
        board.held ? "держит дело" : board.kept_until > Date.now() ? `хранить до ${day(board.kept_until)}` : board.leaves
          ? `уйдёт ${day(board.leaves)}` : "", this.menuOf(board)];
    });
    this.grid.replaceChildren(this.boards.length ? table(["", "Доска", "Владелец", "Место", "Открыта", "По ссылке", "Метка", "Состояние",
      "Вещей", "Правка", "Хранение", ""], rows)
      : element("p", { class: "muted" }, "Таких досок нет."), this.next ? button("Ещё сто", "office-more", guarded(async () => {
      const answer = await call("office_boards", { ...this.given, from: this.next });
      this.take([...this.boards, ...answer.boards], answer.next);
    })) : "");
  }

  menuOf(board) {
    const menu = iconButton("more", `Действия: ${board.title}`, () => openMenu(menu, [
      { name: "office-access", icon: "people", label: "Доступ…", run: () => openAccess(board.id, () => this.load()) },
      { name: "office-log", icon: "history", label: "Журнал доски", run: () => {
        location.hash = `#/admin/changes/${board.id}`;
      } }]), { class: "tool small" });
    return menu;
  }

  set(name, value) {
    this.given = { ...this.given, [name]: value };
    value || delete this.given[name];
    this.selection.chosen.clear();
    return guarded(() => this.load())();
  }

  // Everything that fits the filter, not only what is on the page.
  async saveTable(node) {
    const rows = [];
    for (let from = 0; rows.length < MOST_ROWS;) {
      const { boards, next } = await call("office_boards", { ...this.given, from });
      rows.push(...boards);
      node.textContent = `${rows.length}…`;
      if (!next) {
        break;
      }
      from = next;
    }
    node.textContent = "Таблицей";
    saveFile(`доски студии ${new Date().toISOString().slice(0, 10)}.csv`, tableFile([["Номер", "Название", "Игра", "Владелец", "Место",
      "Открыта", "По ссылке", "Метка",
      "Состояние", "Вещей", "Создана", "Правка", "В корзине с", "Хранить до", "Уйдёт", "Дело"],
        ...rows.map(board => [board.id, board.title, board.project, board.author_name, board.space_title,
      openTo(board.team), board.link_level, board.label_name, board.status, board.objects, day(board.created), day(board.updated),
        day(board.trashed), day(board.kept_until), day(board.leaves),
      board.held ? "да" : ""])]));
    toast(`В таблице ${many(rows.length, "доска", "доски", "досок")}`);
  }
}

async function buildBoards(page) {
  const list = new Explorer(page);
  const [{ people }, { spaces }, { labels }] = await Promise.all([studioPeople(), call("spaces", {}), call("labels", {})]);
  const search = element("input", { type: "search", placeholder: "Название или номер", "aria-label": "Найти доску",
    "data-office-filter": "query", oninput: () => {
    clearTimeout(search.timer);
    search.timer = setTimeout(() => list.set("query", search.value.trim()), 300);
  } });
  const pick = (name, label, options, value = "") => choose(options, value, chosen => list.set(name, chosen),
    { "data-office-filter": name, "aria-label": label });
  const state = page.more;
  const filters = element("div", { class: "searchfilters officefilters" }, search,
    pick("owner", "Владелец", [["", "Любой владелец"], ["nobody", "Без владельца"], ...people.map(({ id, name }) => [id, name])]),
    pick("space", "Место", [["", "Любое место"], ["none", "Без пространства"], ...spaces.map(({ id, title }) => [id, title])]),
    pick("label", "Метка", [["", "Любая метка"], ["none", "Без метки"], ...labels.map(({ id, name }) => [id, name])]),
    pick("access", "Кому открыта", [["", "Открыта кому угодно"], ["role", "Студии"],
      ...OPEN.slice(1).map(([id, name]) => [id, name[0].toUpperCase() + name.slice(1)])]),
    choose([["", "Все доски"], ["shared", "Открытые по ссылке"], ["kind", "Шаблоны"], ["trash", "Корзина"]],
      ["shared", "trash"].includes(state) ? state : "", chosen => {
      ["shared", "kind", "trash"].forEach(name => delete list.given[name]);
      list.set(chosen || "kind", chosen === "kind" ? "template" : !!chosen);
    }, { "data-office-filter": "which", "aria-label": "Какие" }),
    pick("sort", "Порядок", [["updated", "Сначала новые правки"], ["created", "Сначала новые доски"], ["title", "По названию"],
      ["objects", "Сначала большие"]], "updated"),
    button("Выбрать все", "office-all", () => {
      list.boards.forEach(board => list.selection.chosen.add(board.id));
      list.show();
      list.selection.show();
    }), button("Таблицей", "office-csv", guarded(node => list.saveTable(node))));
  await list.load();
  list.selection.turn(true);
  return [filters, list.grid];
}

// ---------------------------------------------------------------- owners

async function buildOwners(page) {
  const [{ owners }, { people }] = await Promise.all([call("board_owners", {}), studioPeople()]);
  const isHere = id => people.some(person => person.id === id);
  const give = ({ person: owner, name }) => {
    const box = element("div", { class: "stack" });
    const close = openDialog(`Доски: ${name || owner || "без владельца"}`, box);
    const show = async to => {
      const plan = await call("boards_handover", { from: owner, dry: true });
      box.replaceChildren(element("p", {},
        `Перейдёт ${many(plan.boards, "доска", "доски", "досок")} и ${many(plan.spaces, "пространство", "пространства", "пространств")}.`),
        element("ul", { class: "rows", "data-part": "handover" }, plan.titles.slice(0,
          8).map(board => element("li", { class: "row" }, board.title))),
        choose([["", "Кому передать…"], ...people.filter(person => person.id !== owner).map(person => [person.id, person.name])], to,
          chosen => guarded(() => show(chosen))(),
          { "data-action": "handover-to", "aria-label": "Кому передать" }),
        to ? element("div", { class: "actions" }, element("button", { type: "button", class: "primary", "data-action": "handover",
          onclick: event => guarded(async () => {
          await call("boards_handover", { from: owner, to, name: people.find(person => person.id === to).name });
          close();
          await page.load();
        }, "Доски переданы")(event.currentTarget) }, "Передать")) : "");
    };
    guarded(() => show(""))();
  };
  const gone = owners.filter(entry => entry.person && !isHere(entry.person));
  return [gone.length ? element("p", { class: "askbox" },
    `Владельцев нет в студии: ${gone.map(entry => entry.name || entry.person).join(", ")}. Передайте их доски.`) : null,
    table(["Владелец", "Досок", ""], owners.map(entry => [element("span", {}, entry.name || entry.person || "Без владельца",
      entry.person && !isHere(entry.person)
      ? element("i", { class: "sign" }, "нет в студии") : null), String(entry.boards),
        entry.person ? button("Передать…", `give-${entry.person}`, () => give(entry))
        : element("a", { href: "#/admin/boards" }, "Найти")]))];
}

// ---------------------------------------------------------------- embeds

const PLACE_STATE = { on: "можно", waits: "ждёт решения", strange: "неизвестное место", off: "отозвано" };

async function buildEmbeds(page) {
  const { embeds } = await call("embeds_all", {});
  const decide = (embed, state) => guarded(async () => {
    await call("embed_decide", { embed, state });
    await page.load();
  }, state === "on" ? "Разрешено" : "Отозвано");
  return [element("p", { class: "muted" },
    "Доска видна на чужой странице, пока место разрешено. Неизвестное место: доску пробует показать страница, которой никто не давал."),
    embeds.length ? table(["Доска", "Где", "Состояние", ""], embeds.map(entry => [element("a", { href: `#/${entry.board}` },
      entry.title || entry.board), entry.state === "strange" ? entry.seen_at : entry.site || entry.name,
      element("i", { class: "sign", "data-embed-state": entry.state }, PLACE_STATE[entry.state] || entry.state),
        element("div", { class: "actions" },
        entry.state !== "on" ? button("Разрешить", `embed-on-${entry.id}`, decide(entry.id, "on")) : null,
          entry.state !== "off" ? button("Отозвать", `embed-off-${entry.id}`, decide(entry.id, "off")) : null)]))
      : element("p", { class: "muted" }, "Ни одна доска никуда не встроена.")];
}

// ---------------------------------------------------------------- teams

const PRIVACY = [["", "Любая видимость"], ["open", "вход свободный"], ["ask", "вход по просьбе"], ["hidden", "скрыта"]];
const RULE_OPTIONS = {
  link: ["По ссылке без входа", [["", "как в студии"], ["nobody", "нельзя"], ["view", "смотреть"], ["comment", "комментировать"]]],
  inviters: ["Зовут людей", [["", "как в студии"], ["manage", "владельцы доски"], ["edit", "кто меняет доску"]]],
  coowners: ["Совладельцы", [["", "можно"], ["no", "нельзя"]]],
};

async function buildTeams(page) {
  const [{ spaces }, { spaces: gone }] = await Promise.all([call("spaces", {}), call("spaces", { trash: true })]);
  const teams = spaces.filter(space => space.kind === "team");
  const chosen = new Set();
  const box = element("div");
  const bar = element("div", { class: "actions", "data-part": "team-bulk" });
  // Kept with the window: the list is built again after every change, and what the person looks for must stay.
  page.teamsWanted ||= { query: "", privacy: "" };
  const where = page.teamsWanted;
  const redraw = () => page.load();
  const act = run => guarded(async () => {
    const failed = [];
    for (const id of chosen) {
      await call("space_set",
        { space: id, ...run }).catch(error => failed.push(`${teams.find(team => team.id === id).title}: ${error.message}`));
    }
    failed.length ? toast(failed.join("; "), { isBad: true }) : toast(`Изменено: ${many(chosen.size, "команда", "команды", "команд")}`);
    await redraw();
  });
  const showBar = () => bar.replaceChildren(...(chosen.size ? [element("b", {}, many(chosen.size, "команда", "команды", "команд")),
    choose([["", "Видимость…"], ...PRIVACY.slice(1)], "", privacy =>
    act({ privacy })(), { "data-action": "teams-privacy", "aria-label": "Видимость" }),
      ...Object.entries(RULE_OPTIONS).map(([name, [label, options]]) => choose([["?", `${label}…`], ...options], "?", value =>
    act({ rules: { [name]: name === "coowners" ? value !== "no" : value } })(), { "data-action": `teams-${name}`, "aria-label": label }))]
      : [element("span", { class: "muted" }, "Отметьте команды, чтобы менять многие сразу")]));
  const show = () => {
    const found = teams.filter(team => team.title.toLowerCase().includes(where.query)
      && (!where.privacy || team.privacy === where.privacy));
    box.replaceChildren(found.length ? table(["", "Команда", "Ведёт", "Людей", "Досок", "Видимость", ""], found.map(team => {
      const input = element("input", { type: "checkbox", checked: chosen.has(team.id), "aria-label": `Выбрать: ${team.title}`,
        "data-team": team.id, onchange: () => {
        input.checked ? chosen.add(team.id) : chosen.delete(team.id);
        showBar();
      } });
      const read = run => guarded(async () => run(await call("space_read", { space: team.id })));
      const menu = iconButton("more", `Действия: ${team.title}`, () => openMenu(menu, [
        { name: "team-people", icon: "people", label: "Люди и роли…", run: () => openSpacePeople(team.id, redraw) },
        { name: "team-rules", icon: "edit", label: "Название и правила…", run: read(space => openSpaceSettings(space, redraw)) },
        { name: "team-merge", icon: "folder", label: "Влить в другую…", run: read(space => openMerge(space, redraw)) },
        { name: "team-delete", icon: "trash", label: "Удалить…", run: read(space => openDelete(space, redraw)) }]),
          { class: "tool small" });
      return [element("label", { class: "tickcell" }, input), element("a", { href: `#/space/${team.id}` }, iconFace(team.icon),
        team.title), team.owner_name, String(team.people), String(team.boards),
        PRIVACY.find(([id]) => id === team.privacy)?.[1] || team.privacy, menu];
    })) : element("p", { class: "muted" }, "Команд нет."));
  };
  const search = element("input", { type: "search", placeholder: "Найти команду", "aria-label": "Найти команду", value: where.query,
    oninput: () => {
    where.query = search.value.trim().toLowerCase();
    show();
  } });
  show();
  showBar();
  const goneTeams = gone.filter(space => space.kind === "team" && space.level === "manage");
  return [element("div", { class: "searchfilters officefilters" }, search, choose(PRIVACY, where.privacy, privacy => {
    where.privacy = privacy;
    show();
  }, { "data-office-filter": "privacy", "aria-label": "Видимость" }), button("Новая команда", "office-team-new",
    guarded(() => openMake({ kind: "team", onDone: redraw })))), bar, box,
  goneTeams.length ? element("h3", {}, "Удалённые, вернуть можно 90 дней") : null,
    goneTeams.length ? table(["Команда", "Можно вернуть до", ""], goneTeams.map(team => [team.title, day(team.gone_at),
    button("Вернуть", `team-return-${team.id}`, guarded(async () => {
      await call("space_return", { space: team.id });
      await redraw();
    }, "Команда вернулась вместе с досками"))])) : null];
}

// ---------------------------------------------------------------- templates that wait for the check

async function buildShelf(page) {
  const { templates } = await call("gallery", { sort: "new" });
  const own = templates.filter(template => template.state);
  const waits = own.filter(template => template.state === "check");
  const line = template => [element("a", { href: `#/template/${template.id}` }, template.title), template.author_name,
    String(template.uses), { check: "ждёт проверки", on: "на полке", draft: "черновик",
    off: "снят" }[template.state], template.state === "check" ? button("На полку", `shelf-yes-${template.id}`, guarded(async () => {
    await call("gallery_set", { template: template.id, state: "on" });
    await page.load();
  }, "Шаблон на полке")) : ""];
  return [element("p", { class: "muted" }, waits.length ? `Ждут проверки: ${waits.length}` : "Проверки ничего не ждёт."),
    own.length ? table(["Шаблон", "Автор", "Взяли", "Состояние", ""],
    [...waits, ...own.filter(template => template.state !== "check")].map(line)) : null,
      element("a", { href: "#/templates" }, icon("template", 18), " Вся полка")];
}

const group = "Доски";
export const boardParts = [
  { name: "boards", group, title: "Все доски", words: "поиск отбор владелец доступ корзина выгрузка таблица csv", role: "content",
    build: buildBoards },
  { name: "owners", group, title: "Владельцы досок", words: "передать ушёл уволился без владельца", role: "content", build: buildOwners },
  { name: "teams", group, title: "Команды", words: "пространства видимость вход правила соединить удалить", role: "content",
    build: buildTeams },
  { name: "shelf", group, title: "Шаблоны студии", words: "полка проверка", role: "content", build: buildShelf },
  { name: "embeds", group, title: "Доски на чужих страницах", words: "встроить iframe отозвать", role: "security", build: buildEmbeds },
];
