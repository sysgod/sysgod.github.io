// Block "spaces" on the page (spec BD-03 §8): the switcher of teams, the pages of spaces, the panel of a space beside an open board.
import { call, isGuest } from "./api.mjs";
import { element, iconButton, openMenu } from "./dom.mjs";
import { icon } from "./icons.mjs";
import { button, guarded, iconFace } from "./page_parts.mjs";
import { SpaceScreen } from "./space_screen.mjs";
import { SpacesPage } from "./spaces_page.mjs";

// ---------------------------------------------------------------- the switcher over the list of boards

function switcher() {
  const node = button("Пространства", "spaces", guarded(async () => {
    const { spaces } = await call("spaces", {});
    const order = (first, second) => second.pinned - first.pinned || first.place - second.place
      || first.title.localeCompare(second.title, "ru");
    const go = space => element("a", { class: "menuitem", role: "menuitem", href: `#/space/${space.id}`, "data-menu": space.id },
      element("i", {}, iconFace(space.icon)),
      element("span", {}, space.title), space.pinned ? element("kbd", {}, "закреплено") : null);
    const mine = spaces.filter(space => space.level).sort(order);
    const teams = mine.filter(space => space.kind === "team");
    openMenu(node, [...(teams.length ? [element("h3", { class: "menuhead" }, "Команды"), ...teams.map(go)] : []),
      ...(mine.length > teams.length ? [element("h3", { class: "menuhead" }, "Пространства"),
        ...mine.filter(space => space.kind !== "team").slice(0, 12).map(go)] : []),
      element("hr"), element("a", { class: "menuitem", role: "menuitem", href: "#/spaces", "data-menu": "all-spaces" }, element("i"),
        element("span", {}, "Все, новое, войти в команду"))]);
  }));
  node.classList.add("shortonphone");
  node.setAttribute("aria-label", "Пространства");
  node.replaceChildren(icon("space"), element("span", {}, "Пространства"));
  return node;
}

// ---------------------------------------------------------------- the space beside an open board

function buildPanel(side) {
  const { screen } = side;
  const { about } = screen.store;
  const list = element("div", { class: "stack" }, element("p", { class: "muted" }, "Смотрю…"));
  const search = element("input", { type: "search", placeholder: "Найти в пространстве", "aria-label": "Найти в пространстве",
    oninput: () => {
    clearTimeout(search.timer);
    search.timer = setTimeout(find, 300);
  } });
  let [space, boards] = [null, []];
  const line = (id, title, words = "") => element("li", {}, element("a", { class: "row", href: `#/${id}`,
    ...(id === screen.boardId ? { "aria-current": "page" } : {}) },
    element("b", {}, title), words ? element("span", { class: "muted" }, words) : null));
  const show = () => {
    const known = new Set(space.sections.map(section => section.id));
    const inside = id => boards.filter(board => (known.has(board.section) ? board.section : "") === id)
      .sort((first, second) => second.pinned - first.pinned || first.place - second.place);
    list.replaceChildren(...[{ id: "", name: "" }, ...space.sections].map(section => [section,
      inside(section.id)]).filter(([, rows]) => rows.length)
      .map(([section, rows]) => element("section", {}, section.name ? element("h3", {}, section.name) : null,
        element("ul", { class: "rows" }, rows.map(board => line(board.id, board.title))))));
  };
  const find = async () => {
    const query = search.value.trim();
    if (!query) {
      show();
      return;
    }
    const { objects } = await call("find", { query, space: about.space });
    const named = boards.filter(board => board.title.toLowerCase().includes(query.toLowerCase()));
    list.replaceChildren(element("ul", { class: "rows", "data-part": "space-found" }, named.map(board => line(board.id, board.title)),
      objects.map(object => line(`${object.board}/${object.id}`, object.text, object.board_title))),
        named.length + objects.length ? "" : element("p", { class: "muted" }, "Ничего не нашлось."));
  };
  Promise.all([call("space_read", { space: about.space }), call("boards", { space: about.space })]).then(([read, listed]) => {
    [space, boards] = [read, listed.boards];
    head.replaceChildren(iconFace(space.icon) || "", element("a", { href: `#/space/${space.id}` }, space.title));
    show();
  }).catch(error => list.replaceChildren(element("p", { class: "problem" }, error.message)));
  const head = element("p", { class: "spacename" });
  return [head, search, list, screen.store.mayEdit ? button("Новая доска здесь", "space-board", guarded(async () => {
    const { id } = await call("board_create", { title: "Новая доска", space: about.space });
    location.hash = `#/${id}`;
  })) : null].filter(Boolean);
}

export const spacesBlock = {
  name: "spaces",
  icons: { pin: "M9 3h6l-1 7 4 4H6l4-4zM12 14v7", space: "M3 7l9-4 9 4-9 4zM3 12l9 4 9-4M3 17l9 4 9-4" },
  routes: [
    { pattern: /^#\/spaces$/, open: (_, page) => page.openScreen(new SpacesPage(page.root)) },
    { pattern: /^#\/space\/(p_[0-9a-f]{12})$/, open: ([, id], page) => page.openScreen(new SpaceScreen(page.root, id,
      { onLost: page.showProblem })) },
  ],
  listTop: () => [switcher()],
  panels: { space: { title: "Пространство", build: buildPanel } },
  top: screen => (screen.store.about?.space && !isGuest() ? [iconButton("space", "Доски этого пространства",
    () => screen.side.toggle("space"),
    { "data-side": "space", "aria-pressed": String(screen.side?.kind === "space"), class: "tool wideonly" })] : []),
  boardMenu: screen => (screen.store.about?.space && !isGuest() ? [{ name: "space", icon: "space", label: "Доски этого пространства",
    run: () => screen.side.open("space") }] : []),
};
