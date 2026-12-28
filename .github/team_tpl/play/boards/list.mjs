// The list of boards: projects and folders, pictures, search, copy, trash, new board from a template.
import { listTemplates } from "./shared/templates.mjs";
import { fillColor } from "./shared/draw.mjs";
import { call } from "./api.mjs";
import { confirmDialog, element, iconButton, openMenu, pickFiles, timeAgo, toast } from "./dom.mjs";
import { boardForm, readCanvasFile } from "./screen.mjs";
import { icon } from "./icons.mjs";

const SPACE = "http://www.w3.org/2000/svg";
const SEARCH_DELAY_MS = 300;
const NO_PROJECT = "Без проекта";

function shape(tag, attributes) {
  const node = document.createElementNS(SPACE, tag);
  Object.entries(attributes).forEach(([name, value]) => node.setAttribute(name, value));
  return node;
}

// The service sends the board as a few boxes and lines; the picture needs no files.
function previewPicture(items) {
  const picture = shape("svg", { viewBox: "0 0 320 180", class: "preview", "aria-hidden": "true" });
  for (const [kind, x, y, width, height, color] of items) {
    if (kind === "line") {
      picture.append(shape("line", { x1: x, y1: y, x2: width, y2: height, class: "wire" }));
    } else if (kind === "frame") {
      picture.append(shape("rect", { x, y, width, height, rx: 2, class: "sheet" }));
    } else if (kind === "ellipse") {
      picture.append(shape("ellipse", { cx: x + width / 2, cy: y + height / 2, rx: width / 2, ry: height / 2,
        fill: fillColor(color || "white"), class: "thing" }));
    } else if (kind === "diamond") {
      picture.append(shape("path",
        { d: `M${x + width / 2} ${y}l${width / 2} ${height / 2}l${-width / 2} ${height / 2}l${-width / 2} ${-height / 2}z`,
        fill: fillColor(color || "white"), class: "thing" }));
    } else if (kind === "text") {
      picture.append(shape("rect", { x, y, width, height, rx: 1, class: "words" }));
    } else {
      const isPlain = ["picture", "pen", "card", "wiki", "link"].includes(kind);
      picture.append(shape("rect", { x, y, width, height, rx: 1.5, class: isPlain ? "thing plain" : "thing",
        ...(isPlain ? {} : { fill: fillColor(color || (kind === "sticky" ? "yellow" : "white")) }) }));
    }
  }
  return picture;
}

export class BoardList {
  constructor(root, { onLost }) {
    this.root = root;
    this.onLost = onLost;
    this.filter = { query: "", project: null, trash: false };
    this.boards = [];
  }

  async open() {
    this.searchInput = element("input", { type: "search", placeholder: "Название или слово с доски", "aria-label": "Поиск досок",
      oninput: () => {
      clearTimeout(this.searchTimer);
      this.searchTimer = setTimeout(() => {
        this.filter.query = this.searchInput.value.trim();
        this.load();
      }, SEARCH_DELAY_MS);
    } });
    this.projects = element("nav", { class: "projects", "aria-label": "Проекты" });
    this.grid = element("main", { class: "grid" });
    this.trashButton = iconButton("trash", "Корзина досок", () => {
      this.filter = { ...this.filter, trash: !this.filter.trash, project: null };
      this.load();
    }, { "data-action": "trash", "aria-pressed": "false" });
    this.root.replaceChildren(element("div", { class: "listpage" },
      element("header", { class: "listbar" }, element("a", { class: "tool", href: "../", title: "Все инструменты",
        "aria-label": "Все инструменты" }, icon("back")), element("h1", {}, "Доски"),
        element("div", { class: "searchbox" }, icon("search", 18), this.searchInput), element("span", { class: "grow" }), this.trashButton,
        iconButton("import", "Загрузить JSON Canvas новой доской", () => this.importBoard(), { "data-action": "import" }),
        element("button", { type: "button", class: "primary", "data-action": "new", onclick: () => this.openNew() }, icon("plus", 18),
          element("span", {}, "Новая доска"))),
      this.projects, this.grid));
    this.grid.replaceChildren(...Array.from({ length: 6 }, () => element("div", { class: "card waiting", "aria-hidden": "true" })));
    await this.load();
  }

  close() {
    clearTimeout(this.searchTimer);
    this.isClosed = true;
  }

  async load() {
    const { query, trash } = this.filter;
    this.request = (this.request || 0) + 1;
    const mine = this.request;
    try {
      const { boards } = await call("boards", { ...(query ? { query } : {}), ...(trash ? { trash } : {}) });
      if (mine !== this.request || this.isClosed) {
        return;
      }
      this.boards = boards;
      if (!query && !trash) {
        localStorage.setItem("boards_projects", JSON.stringify([...new Set(boards.map(board => board.project).filter(Boolean))]));
      }
      this.show();
    } catch (error) {
      if (this.isClosed) {
        return;
      }
      if (error.status === 401 || error.status === 403) {
        this.onLost(error);
        return;
      }
      this.grid.replaceChildren(element("div", { class: "state" },
        element("h2", {}, error.isOffline ? "Нет связи с досками" : "Список не открылся"), element("p", {}, error.message),
        element("button", { type: "button", class: "primary", "data-action": "retry", onclick: () => this.load() }, "Повторить")));
    }
  }

  show() {
    const { filter, boards } = this;
    this.trashButton.setAttribute("aria-pressed", String(filter.trash));
    const counts = new Map();
    boards.forEach(board => counts.set(board.project || "", (counts.get(board.project || "") || 0) + 1));
    const chip = (project, label, count) => element("button",
      { type: "button", class: "chip", "aria-pressed": String(filter.project === project), "data-project": project ?? "*", onclick: () => {
      filter.project = project;
      this.show();
    } }, label, element("span", { class: "muted" }, String(count)));
    const names = [...counts.keys()].sort((first, second) => (first === "") - (second === "") || first.localeCompare(second));
    this.projects.hidden = names.length < 2;
    this.projects.replaceChildren(chip(null, "Все", boards.length), ...names.map(name => chip(name, name || NO_PROJECT, counts.get(name))));
    if (filter.project !== null && !counts.has(filter.project)) {
      filter.project = null;
    }
    const shown = filter.project === null ? boards : boards.filter(board => (board.project || "") === filter.project);
    if (!shown.length) {
      this.grid.replaceChildren(this.emptyState());
      return;
    }
    // Inside a chosen project its folders become headings.
    const folders = new Map();
    shown.forEach(board => {
      const key = filter.project === null ? "" : board.folder || "";
      folders.set(key, [...(folders.get(key) || []), board]);
    });
    const nodes = [];
    [...folders].sort(([first], [second]) => first.localeCompare(second)).forEach(([folder, members]) => {
      if (folder) {
        nodes.push(element("h2", { class: "folder" }, icon("folder", 18), folder));
      }
      nodes.push(...members.map(board => this.card(board)));
    });
    this.grid.replaceChildren(...nodes);
  }

  emptyState() {
    const { query, trash } = this.filter;
    if (trash) {
      return element("div", { class: "state" }, element("h2", {}, "Корзина пуста"));
    }
    if (query) {
      return element("div", { class: "state" }, element("h2", {}, "Ничего не нашлось"),
        element("p", {}, `Ни в названиях, ни на досках нет «${query}».`));
    }
    return element("div", { class: "state" }, element("h2", {}, "Досок ещё нет"),
      element("p", {}, "Начните с пустой доски или с шаблона: мозговой штурм, петля игры, схема экранов."),
      element("button", { type: "button", class: "primary", onclick: () => this.openNew() }, icon("plus", 18), "Новая доска"));
  }

  card(board) {
    const about = [board.project, board.folder].filter(Boolean).join(" / ");
    const { trash } = this.filter;
    const face = [previewPicture(board.preview), element("b", {}, board.title),
      element("span", { class: "muted" }, [about, `${timeAgo(board.updated)}, ${board.updated_by}`].filter(Boolean).join(" · "))];
    const main = trash ? element("div", { class: "cardface" }, face) : element("a", { class: "cardface", href: `#/${board.id}` }, face);
    const menu = iconButton("more", `Действия: ${board.title}`, () => openMenu(menu, this.menuOf(board)), { class: "tool cardmenu" });
    return element("article", { class: "card", "data-board": board.id }, main, menu);
  }

  menuOf(board) {
    const run = (operation, given, message) => async () => {
      try {
        await call(operation, { board: board.id, ...given });
        toast(message);
        this.load();
      } catch (error) {
        toast(error.message, { isBad: true });
      }
    };
    if (this.filter.trash) {
      return [{ name: "restore", icon: "undo", label: "Вернуть", run: run("board_restore", {}, "Доска возвращена") },
        { name: "purge", icon: "trash", label: "Удалить навсегда", isBad: true, run: () => confirmDialog("Удалить навсегда?",
          `«${board.title}» со всеми версиями и картинками исчезнет. Вернуть её будет нельзя.`, "Удалить навсегда",
            run("board_purge", {}, "Доска удалена навсегда")) }];
    }
    return [
      { icon: "edit", label: "Название, проект, папка", run: () => boardForm("Доска", board, "Сохранить", async given => {
        await call("board_set", { board: board.id, ...given });
        this.load();
      }) },
      { icon: "copy", label: "Сделать копию", run: run("board_copy", {}, "Копия готова") },
      { icon: "trash", label: "В корзину", isBad: true, run: async () => {
        await run("board_trash", {}, "Доска в корзине")();
      } },
    ];
  }

  openNew() {
    const options = [{ id: "", title: "Пустая", summary: "чистый холст" }, ...listTemplates()];
    const templates = element("div", { class: "templates choice", role: "radiogroup", "aria-label": "Шаблон" },
      options.map(({ id, title, summary }) => element("label", { class: "template" },
      element("input", { type: "radio", name: "template", value: id, ...(id ? {} : { checked: true }) }), element("b", {}, title),
        element("span", { class: "muted" }, summary))));
    boardForm("Новая доска", { project: this.filter.project || "" }, "Создать", async given => {
      const { id } = await call("board_create", Object.fromEntries(Object.entries(given).filter(([, value]) => value)));
      location.hash = `#/${id}`;
    }, [templates]);
  }

  async importBoard() {
    const [file] = await pickFiles(".canvas,.json,application/json");
    if (!file) {
      return;
    }
    try {
      const canvas = await readCanvasFile(file);
      const { id } = await call("import_canvas", { canvas, title: canvas.studio?.title || file.name.replace(/\.(canvas|json)$/i, ""),
        ...(this.filter.project ? { project: this.filter.project } : {}) });
      location.hash = `#/${id}`;
    } catch (error) {
      toast(`Файл не загружен: ${error.message}`, { isBad: true });
    }
  }
}
