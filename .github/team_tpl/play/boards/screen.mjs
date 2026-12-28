// One open board: canvas, tools, bars and windows put together.
import { framesInOrder, SHAPE_LABEL, SHAPES, shortText, topLayer } from "./shared/objects.mjs";
import { boundsOf, growBounds, uniteBounds } from "./shared/geometry.mjs";
import { freePlace, shiftChanges, topBlocks } from "./shared/layout.mjs";
import { renderSvg } from "./shared/svg.mjs";
import { toJsonCanvas } from "./shared/canvas_format.mjs";
import { buildTemplate, listTemplates } from "./shared/templates.mjs";
import { blobToAddress, call, hasService, readPicture } from "./api.mjs";
import { hostOf, PICTURE_ADDRESS, PICTURE_WIDTH, picturesIn, trackerPictures, uploadAll } from "./pictures.mjs";
import { BoardStore } from "./store.mjs";
import { BoardView, personColor } from "./view.mjs";
import { BoardTools } from "./tools.mjs";
import { CardFacts } from "./facts.mjs";
import { PropertyBar, swatches } from "./properties.mjs";
import { askRestoreVersion, SidePanel } from "./side.mjs";
import { closeMenu, confirmDialog, element, field, formDialog, fullTime, iconButton, openDialog, openMenu, pickFiles, saveFile,
  toast } from "./dom.mjs";
import { icon } from "./icons.mjs";

const TOOL_LABEL = {
  select: "Выбор (V)", hand: "Двигать холст (H)", sticky: "Стикер (N)", text: "Текст (T)", shape: "Фигура (S)", connector: "Связь (L)",
    frame: "Рамка (F)",
  pen: "Карандаш (P)", marker: "Маркер (M)", eraser: "Ластик (E)", comment: "Комментарий (C)", vote: "Голосовать",
};
const SHOWN_TOOLS = ["select", "hand", "sticky", "text", "shape", "connector", "frame", "pen", "comment"];
const PHONE_TOOLS = ["select", "sticky", "text", "shape", "connector", "pen", "comment"];
const TASK_TYPES = [["task", "Задача"], ["bug", "Баг"], ["change", "Правка"], ["idea", "Идея"]];
const TITLE_LIMIT = 100;
const PEOPLE_SHOWN = 4;
const MINIMAP_KEY = "boards_minimap";
const KEYS = [
  ["V, H", "выбор, двигать холст"], ["N, T, S", "стикер, текст, фигура"], ["L, F", "связь, рамка"], ["P, M, E", "карандаш, маркер, ластик"],
    ["C", "комментарий"],
  ["Пробел + мышь", "двигать холст"], ["Колесо, Ctrl + колесо", "масштаб"], ["Shift + колесо", "вбок"],
    ["Shift + 1, Shift + 2", "вся доска, выбранное"], ["Ctrl + 0", "масштаб 100 %"],
  ["Enter, двойное нажатие", "изменить текст"], ["Esc", "закончить, снять выбор"], ["Ctrl + Z, Ctrl + Shift + Z", "отменить своё, вернуть"],
    ["Ctrl + C, X, V", "копировать, вырезать, вставить"],
  ["Ctrl + D, Alt + мышь", "сделать копию"], ["Ctrl + A, Ctrl + G", "выбрать всё, сгруппировать"], ["Ctrl + Shift + L", "замок"],
    ["Ctrl + ], Ctrl + [", "на передний план, назад"],
  ["Стрелки, Shift + стрелки", "сдвинуть чуть, сильнее"], ["Ctrl при перетаскивании", "без прилипания"],
    ["Shift при перетаскивании", "по прямой"], ["Delete", "удалить в корзину"],
];
const HANDS = [
  ["Один палец", "двигает холст, а выбранный объект тянет"], ["Два пальца", "масштаб"], ["Нажать", "выбрать"],
    ["Нажать дважды", "изменить текст"], ["Держать", "выбрать несколько"],
  ["Связь", "нажать начало, потом конец"],
];

export class BoardScreen {
  constructor(root, boardId, { focus = "", onLost, onTitle }) {
    this.root = root;
    this.boardId = boardId;
    this.focus = focus;
    this.onLost = onLost;
    this.onTitle = onTitle;
    this.stop = new AbortController();
  }

  async open() {
    this.root.replaceChildren(element("p", { class: "loading" }, "Открываю доску…"));
    this.store = new BoardStore(this.boardId);
    await this.store.open();
    if (this.stop.signal.aborted) {
      this.store.close();
      return;
    }
    this.build();
  }

  build() {
    const { store } = this;
    const { signal } = this.stop;
    this.canvas = element("canvas", { id: "canvas", tabindex: "-1",
      "aria-label": "Холст доски. Прочитать доску текстом: кнопка «Найти на доске»" });
    this.stage = element("div", { id: "stage" });
    this.top = element("header", { class: "topbar" });
    this.bar = element("nav", { class: "toolbar", "aria-label": "Инструменты" });
    this.optionsNode = element("div", { class: "options", hidden: true });
    this.propertyNode = element("div", { class: "properties", role: "toolbar", "aria-label": "Выбранный объект", hidden: true });
    this.banner = element("div", { class: "banner", role: "status", hidden: true });
    this.hint = element("div", { class: "hint", role: "status", hidden: true });
    this.emptyNode = element("div", { class: "emptyboard", hidden: true });
    this.sideNode = element("aside", { class: "side", hidden: true });
    this.zoomLabel = element("button", { type: "button", class: "zoomlabel", title: "Масштаб 100 %", "aria-label": "Масштаб 100 %",
      onclick: () => this.view.zoomCenter(1 / this.view.camera.zoom) });
    this.minimap = element("canvas", { class: "minimap", width: 340, height: 210, "aria-label": "Миникарта",
      hidden: localStorage.getItem(MINIMAP_KEY) !== "on" });
    this.zoomBox = element("div", { class: "zoombox" },
      iconButton("map", "Миникарта", () => this.toggleMinimap(), { "data-action": "minimap" }),
        iconButton("minus", "Мельче", () => this.view.zoomCenter(0.8)), this.zoomLabel,
      iconButton("plus", "Крупнее", () => this.view.zoomCenter(1.25)),
        iconButton("fit", "Показать всё (Shift+1)", () => this.view.fitAll(), { "data-action": "fit" }),
      iconButton("help", "Клавиши и жесты (?)", () => this.openHelp(), { "data-action": "help" }));
    this.page = element("div", { class: "boardpage" }, this.canvas, this.stage, this.emptyNode, this.top, this.bar, this.optionsNode,
      this.propertyNode, this.minimap, this.zoomBox,
      this.banner, this.hint, this.sideNode);
    this.root.replaceChildren(this.page);
    this.view = new BoardView(this.canvas, store);
    window.boardView = this.view;   // for the gates and for looking into a problem from the console
    this.tools = new BoardTools(this.view, store, this.stage);
    this.facts = new CardFacts(this.view, store);
    this.properties = new PropertyBar(this.propertyNode, this);
    this.side = new SidePanel(this.sideNode, this);

    // Only our own events carry their message in detail: a mouse or drag event has a number there (0), and `event.detail ?? event`
    // gave that number to the handlers, so dropping files and the minimap did nothing (2026-12-28).
    const listen = (target, name, run) => target.addEventListener(name, event => run(event instanceof CustomEvent ? event.detail : event),
      { signal });
    listen(store, "status", () => this.showStatus());
    listen(store, "people", () => this.showPeople());
    listen(store, "board", () => this.showTop());
    listen(store, "objects", () => {
      this.side.boardChanged();
      this.showEmpty();
      this.minimapIsOld = true;
    });
    listen(store, "refused", ({ message }) => toast(`Не сохранено: ${message}`, { isBad: true }));
    listen(store, "restored", ({ count }) => toast(`Отправляю изменения, которые остались с прошлого раза: ${count}`));
    listen(store, "lost", details => this.onLost(details));
    listen(this.tools, "selection", () => this.properties.update());
    listen(this.tools, "tool", () => this.showTool());
    listen(this.tools, "hint", ({ text }) => this.say(text));
    listen(this.tools, "help", () => this.openHelp());
    listen(this.tools, "removed", ({ count }) => {
      const step = store.undoSteps[store.undoSteps.length - 1];
      toast(count === 1 ? "Удалено в корзину" : `Удалено в корзину: ${count}`,
        { action: "Отменить", onAction: () => store.undoOnly(step) });
    });
    listen(this.tools, "comment", details => (details.thread
      ? this.side.open("comments", { thread: details.thread }) : this.side.open("comments", { draft: details })));
    listen(this.tools, "openlink", ({ object }) => this.openLink(object));
    listen(this.tools, "pictures", ({ pictures, world }) => this.addPictures(pictures, world));
    listen(this.tools, "contextmenu", ({ object, world, ...point }) => this.openContextMenu(point, object, world));
    listen(this.minimap, "pointerdown", event => this.jump(event));
    listen(this.minimap, "pointermove", event => event.buttons && this.jump(event));
    listen(this.page, "dragover", event => event.preventDefault());
    listen(this.page, "drop", event => this.drop(event));
    listen(window, "online", () => store.hurry());
    listen(document, "visibilitychange", () => document.hidden || store.hurry());
    this.view.onCamera = () => this.showZoom();
    this.view.onDraw = () => this.afterDraw();
    this.showTop();
    this.showTools();
    this.showEmpty();
    this.view.fitAll({ isInstant: true });
    this.showZoom();
    const wanted = this.focus && store.objects.get(this.focus);
    if (wanted) {
      this.showObject(wanted);
    }
  }

  close() {
    this.stop.abort();
    closeMenu();
    if (this.view) {
      this.tools.close();
      this.facts.close();
      this.view.close();
    }
    // What is not sent yet lies in the browser and goes out at the next opening; one more try costs nothing.
    if (this.store) {
      this.store.exchange().finally(() => this.store.close());
    }
  }

  // ---------------------------------------------------------------- bars

  showTop() {
    const { store } = this;
    this.onTitle(store.board.title);
    const side = (name, kind, label) => iconButton(name, label, () => this.side.toggle(kind),
      { "data-side": kind, "aria-pressed": String(this.side?.kind === kind), class: "tool wideonly" });
    this.status = element("span", { class: "status", role: "status" });
    this.people = element("div", { class: "people" });
    const title = element("button", { type: "button", class: "boardtitle", title: "Название, проект, папка", disabled: !store.canEdit,
      onclick: () => this.openBoardForm() },
      element("b", {}, store.board.title), store.board.project ? element("span", { class: "muted" }, store.board.project) : null);
    this.top.replaceChildren(
      element("a", { class: "tool", href: "#/", title: "Все доски", "aria-label": "Все доски" }, icon("back")), title, this.status,
        element("span", { class: "grow" }), this.people,
      ...(store.canDiscuss ? [iconButton("undo", "Отменить своё (Ctrl+Z)", () => store.undo(), { "data-action": "undo" }),
        iconButton("redo", "Вернуть (Ctrl+Shift+Z)", () => store.redo(), { "data-action": "redo" })] : []),
      side("search", "search", "Найти на доске"), side("comment", "comments", "Комментарии"), side("play", "frames", "Рамки и показ"),
        side("history", "history", "Версии и журнал"),
      iconButton("more", "Меню доски", event => openMenu(event.currentTarget, this.boardMenu()), { "data-action": "menu" }));
    this.showBanner();
    this.showStatus();
    this.showPeople();
    if (this.tools) {
      this.showTools();
      this.properties.update();
    }
  }

  showBanner() {
    const version = this.store.shownVersion;
    this.banner.hidden = !version;
    if (!version) {
      return;
    }
    const canRestore = this.store.me.role !== "tester";
    this.banner.replaceChildren(element("span", {}, `Старая версия: ${version.title || "автоматическая"}, ${fullTime(version.created)}`),
      canRestore ? element("button", { type: "button", class: "primary", "data-action": "restore-version",
        onclick: () => askRestoreVersion(version, () => this.restoreVersion(version)) }, "Вернуть эту версию") : null,
      element("button", { type: "button", class: "ghost", "data-action": "close-version", onclick: () => this.store.showVersion(null) },
        "К доске"));
  }

  showStatus() {
    const { store } = this;
    const count = store.unsentCount;
    const [text, state] = store.isOffline ? [count ? `Нет связи. Изменения сохранены здесь: ${count}` : "Нет связи", "offline"]
      : count ? ["Сохраняю…", "busy"] : ["Сохранено", "saved"];
    this.status.textContent = text;
    this.status.dataset.state = state;
    this.top.querySelector("[data-action=undo]")?.toggleAttribute("disabled", !store.undoSteps.length);
    this.top.querySelector("[data-action=redo]")?.toggleAttribute("disabled", !store.redoSteps.length);
  }

  showPeople() {
    const { people } = this.store;
    this.people.replaceChildren(...people.slice(0, PEOPLE_SHOWN).map(person => element("button", {
      type: "button", class: "person", title: `${person.name} на доске. Нажмите, чтобы посмотреть, где`, "aria-label": person.name,
        style: `--person: ${personColor(person.name)}`,
      onclick: () => this.goTo(person),
    }, person.name.slice(0, 1).toUpperCase())), people.length > PEOPLE_SHOWN
      ? element("span", { class: "person more" }, `+${people.length - PEOPLE_SHOWN}`) : "");
  }

  goTo({ name, x, y }) {
    if (!Number.isFinite(x)) {
      toast(`${name}: на доске, но ещё ничего не показывает`);
      return;
    }
    const { view } = this;
    view.flyTo({ zoom: view.camera.zoom, x: x - view.width / 2 / view.camera.zoom, y: y - view.height / 2 / view.camera.zoom });
  }

  showTools() {
    const { store, tools } = this;
    const isPhone = matchMedia("(max-width: 700px)").matches;
    const button = name => iconButton(name, TOOL_LABEL[name], () => tools.setTool(tools.tool === name ? "select" : name),
      { "data-tool": name, "aria-pressed": String(tools.tool === name) });
    const names = !store.canDiscuss ? [] : store.canEdit ? (isPhone ? PHONE_TOOLS : SHOWN_TOOLS) : ["select", "hand", "comment", "vote"];
    this.bar.replaceChildren(...names.map(button));
    this.bar.hidden = !names.length;
    if (store.canEdit) {
      const insert = iconButton("plus", "Добавить ещё", () => openMenu(insert, this.insertMenu(isPhone)), { "data-tool": "insert" });
      this.bar.append(insert);
    }
    this.showTool();
  }

  showTool() {
    const { tools } = this;
    this.bar.querySelectorAll("[data-tool]")
      .forEach(button => button.setAttribute("aria-pressed", String(button.dataset.tool === tools.tool)));
    this.hint.hidden = true;
    const choose = (name, value) => () => tools.setTool(tools.tool, { [name]: value });
    const colors = (name, isStrong) => swatches(tools.options[name].color, isStrong, color => choose("color", color)(), this.view.theme);
    const pick = (list, name, face) => list.map(([value, label]) => element("button",
      { type: "button", class: "tool", title: label, "aria-label": label, "data-option": value,
      "aria-pressed": String(tools.options[tools.tool][name] === value), onclick: choose(name, value) }, face(value)));
    const width = value => element("span", { class: "stroke", style: `height:${Math.min(16, value)}px` });
    const strokes = pairs => element("div", { class: "row3" }, pick(pairs, "lineWidth", width),
      iconButton("eraser", TOOL_LABEL.eraser, () => tools.setTool("eraser"), { "data-option": "eraser" }));
    const build = {
      sticky: () => [colors("sticky", false)],
      shape: () => [element("div", { class: "row3" }, pick(SHAPES.map(shape => [shape, SHAPE_LABEL[shape]]), "shape", face)),
        colors("shape", false)],
      connector: () => [element("div", { class: "row3" },
        pick([["elbow", "Ломаная"], ["curve", "Плавная"], ["straight", "Прямая"]], "style", face))],
      pen: () => [strokes([[2, "Тонкий"], [4, "Обычный"], [8, "Толстый"]]), colors("pen", true)],
      marker: () => [strokes([[12, "Тонкий"], [18, "Обычный"], [28, "Толстый"]]), colors("marker", true)],
    }[tools.tool];
    this.optionsNode.hidden = !build;
    this.optionsNode.replaceChildren(...(build ? build() : []));
    const words = { eraser: "Ластик стирает карандаш и маркер", vote: "Нажимайте на стикеры: каждое нажатие отдаёт голос",
      comment: "Нажмите на место, о котором вопрос", connector: "Проведите от одного объекта к другому" }[tools.tool];
    if (words) {
      this.say(words, true);
    }
    this.properties.update();
  }

  say(text, stays = false) {
    clearTimeout(this.hintTimer);
    this.hint.textContent = text;
    this.hint.hidden = false;
    if (!stays) {
      this.hintTimer = setTimeout(() => {
        this.hint.hidden = true;
      }, 4000);
    }
  }

  showZoom() {
    this.zoomLabel.textContent = `${Math.round(this.view.camera.zoom * 100)} %`;
    this.minimapIsOld = true;
  }

  // Runs after a frame: the bar follows its object; the minimap is repainted at most five times a second.
  afterDraw() {
    if (!this.properties) {
      return;
    }
    if (!this.propertyNode.hidden || this.tools.selection.size) {
      this.properties.update();
    }
    if (!this.minimap.hidden && this.minimapIsOld && !this.minimapTimer) {
      this.minimapTimer = setTimeout(() => {
        this.minimapTimer = null;
        this.minimapIsOld = false;
        this.minimapPlace = this.view.drawMinimap(this.minimap);
      }, 200);
    }
  }

  toggleMinimap() {
    this.minimap.hidden = !this.minimap.hidden;
    localStorage.setItem(MINIMAP_KEY, this.minimap.hidden ? "off" : "on");
    this.minimapIsOld = true;
    this.view.invalidate();
  }

  jump(event) {
    if (!this.minimapPlace) {
      return;
    }
    const { scale, x, y } = this.minimapPlace;
    const box = this.minimap.getBoundingClientRect();
    const worldX = x + (event.clientX - box.left) * (this.minimap.width / box.width) / scale;
    const worldY = y + (event.clientY - box.top) * (this.minimap.height / box.height) / scale;
    const { zoom } = this.view.camera;
    this.view.moveCamera({ zoom, x: worldX - this.view.width / 2 / zoom, y: worldY - this.view.height / 2 / zoom });
  }

  showEmpty() {
    const isEmpty = !this.store.objects.size && !this.store.shownVersion;
    if (this.emptyNode.hidden === !isEmpty) {
      return;
    }
    this.emptyNode.hidden = !isEmpty;
    this.emptyNode.replaceChildren(element("h2", {}, "Доска пустая"),
      element("p", {}, this.store.canEdit ? "Возьмите стикер и нажмите на холст или начните с шаблона." : "Здесь пока ничего нет."),
      this.store.canEdit ? element("div", { class: "actions" },
        element("button", { type: "button", class: "primary", onclick: () => this.tools.setTool("sticky") }, icon("sticky", 18), "Стикер"),
        element("button", { type: "button", class: "ghost", "data-action": "template", onclick: () => this.openTemplates() },
          icon("template", 18), "Шаблон")) : null);
  }

  sideChanged() {
    this.top.querySelectorAll("[data-side]")
      .forEach(button => button.setAttribute("aria-pressed", String(button.dataset.side === this.side.kind)));
    this.page.classList.toggle("has-side", !!this.side.kind);
  }

  // ---------------------------------------------------------------- menus

  insertMenu(isPhone) {
    const { tools } = this;
    const tool = name => ({ name, icon: name, label: TOOL_LABEL[name].replace(/ \(.\)$/, ""), run: () => tools.setTool(name) });
    return [
      ...(isPhone ? [tool("frame"), tool("hand")] : []), tool("marker"), tool("eraser"), tool("vote"),
      { icon: "picture", label: "Картинка", run: async () => this.addPictures((await pickFiles("image/*", true)).map(file => ({ file }))) },
      { icon: "card", label: "Карточка трекера", run: () => this.openCardForm() },
      { icon: "wiki", label: "Страница вики", run: () => this.openWikiForm() },
      { icon: "link", label: "Ссылка", run: () => this.openLinkForm() },
      { icon: "template", label: "Шаблон", run: () => this.openTemplates() },
    ];
  }

  boardMenu() {
    const { store } = this;
    const { canEdit } = store;
    const panel = (kind, name, label) => ({ name: kind, icon: name, label, run: () => this.side.open(kind) });
    return [
      panel("search", "search", "Найти на доске"), panel("comments", "comment", "Комментарии"), panel("frames", "play", "Рамки и показ"),
        panel("history", "history", "Версии и журнал"),
      panel("trash", "trash", "Корзина доски"), element("hr"),
      canEdit ? { icon: "edit", label: "Название, проект, папка", run: () => this.openBoardForm() } : null,
      { icon: "link", label: "Скопировать ссылку", run: () => this.copyLink() },
      { icon: "export", label: "Скачать", run: () => this.openExport() },
      canEdit ? { icon: "import", label: "Загрузить JSON Canvas сюда", run: () => this.importCanvas() } : null,
      { icon: "help", label: "Клавиши и жесты", run: () => this.openHelp() },
      canEdit ? { name: "board-trash", icon: "trash", label: "Убрать доску в корзину", isBad: true, run: () => this.trashBoard() } : null,
    ];
  }

  objectMenu() {
    const { tools, store } = this;
    const { selected } = tools;
    const [first] = selected;
    return [
      { icon: "copy", label: "Копия", hint: "Ctrl D", run: () => tools.duplicate() },
      { icon: "front", label: "На передний план", hint: "Ctrl ]", run: () => tools.order(1) },
      { name: "back", icon: "group", label: "На задний план", hint: "Ctrl [", run: () => tools.order(-1) },
      { icon: "lock", label: selected.every(object => object.locked) ? "Снять замок" : "Закрепить замком", hint: "Ctrl Shift L",
        run: () => tools.lock() },
      selected.length === 1 && first.type === "sticky" && (first.text || "").includes("\n")
        ? { name: "split", icon: "sticky", label: "Разделить по строкам", run: () => tools.splitLines() } : null,
      selected.length === 1 && first.item ? { name: "item", icon: "task", label: `Открыть ${first.item}`,
        run: () => this.openLink({ type: "card", code: first.item }) } : null,
      ...(selected.length === 1 ? this.pictureMenu(first) : []),
      { icon: "link", label: "Ссылка на это место", run: () => this.copyLink(first.id) },
      { icon: "export", label: "Скачать выбранное", run: () => this.openExport() },
      store.canEdit && first.type === "frame" ? { icon: "play", label: "Показ с этой рамки", run: () => this.present(first.id) } : null,
    ];
  }

  pictureMenu(object) {
    const { type, url, code } = object;
    const { canEdit } = this.store;
    if (type === "picture") {
      return [{ name: "open-picture", icon: "fit", label: "Открыть крупно", run: () => this.openPicture(object) },
        url ? { name: "source", icon: "arrow_line", label: `Источник: ${hostOf(url)}`, run: () => this.openLink({ type: "link", url }) } : null,
        canEdit ? { name: "replace", icon: "picture", label: "Заменить картинку", run: () => this.replacePicture(object) } : null];
    }
    return [
      canEdit && type === "link" ? { name: "page-picture", icon: "picture", label: "Взять картинку со страницы",
        run: () => this.addPictures([{ url }], this.besideOf(object)) } : null,
      canEdit && type === "card" && hasService("tracker") ? { name: "item-pictures", icon: "picture", label: `Картинки из ${code}`,
        run: () => this.unpackCard(object) } : null,
    ];
  }

  openContextMenu(point, object, world) {
    const { tools, store } = this;
    if (object && store.canEdit && object.type !== "comment") {
      openMenu(point, [...this.objectMenu(), { icon: "trash", label: "Удалить", hint: "Delete", isBad: true, run: () => tools.remove() }]);
      return;
    }
    openMenu(point, [
      store.canEdit ? { icon: "sticky", label: "Стикер сюда", run: () => tools.create("sticky", world) } : null,
      store.canEdit ? { icon: "text", label: "Текст сюда", run: () => tools.create("text", world) } : null,
      { icon: "comment", label: "Комментарий сюда", run: () => this.side.open("comments",
        { draft: { x: Math.round(world[0]), y: Math.round(world[1]), target: "" } }) },
      { icon: "fit", label: "Показать всё", hint: "Shift 1", run: () => this.view.fitAll() },
    ]);
  }

  // ---------------------------------------------------------------- going to things

  showObject(object) {
    const { view, tools } = this;
    const bounds = view.drawingOf(object).bounds || boundsOf(object);
    const isSmallScreen = view.width < 700;
    view.flyTo(view.cameraFor(bounds, { margin: isSmallScreen ? 24 : 100, bottom: isSmallScreen && this.side.kind ? view.height * 0.55 : 0,
      largest: 1 }));
    if (object.type !== "comment") {
      tools.select([object.id], { isAlone: true });
    }
  }

  commentOn(object) {
    this.side.open("comments", { draft: { x: Math.round(object.x + object.width), y: Math.round(object.y), target: object.id } });
  }

  openLink(object) {
    if (object.type === "picture") {
      this.openPicture(object);
      return;
    }
    const address = object.type === "link" ? object.url : object.type === "wiki"
      ? `../wiki/#/page/${encodeURIComponent(object.path)}` : `../tracker/#/item/${object.code}`;
    if (object.type === "link" && !/^https?:\/\//i.test(address)) {
      return;
    }
    window.open(address, "_blank", "noopener,noreferrer");
  }

  async copyLink(objectId = "") {
    const address = `${location.href.split("#")[0]}#/${this.boardId}${objectId ? `/${objectId}` : ""}`;
    try {
      await navigator.clipboard.writeText(address);
      toast("Ссылка скопирована");
    } catch (error) {
      openDialog("Ссылка", element("input", { value: address, readonly: true, "aria-label": "Ссылка" }));
    }
  }

  // ---------------------------------------------------------------- windows

  openHelp() {
    const table = rows => element("dl", { class: "keys" },
      rows.flatMap(([keys, meaning]) => [element("dt", {}, keys), element("dd", {}, meaning)]));
    const isTouch = matchMedia("(pointer: coarse)").matches;
    const parts = [[element("h3", {}, "Пальцами"), table(HANDS)], [element("h3", {}, "Мышью и клавишами"), table(KEYS)]];
    openDialog("Клавиши и жесты", isTouch ? parts.flat() : parts.reverse().flat(), { wide: true });
  }

  openBoardForm() {
    const { board } = this.store;
    boardForm("Доска", board, "Сохранить", async given => {
      await call("board_set", { board: this.boardId, ...given });
      Object.assign(board, given);
      this.showTop();
    });
  }

  openCardForm() {
    formDialog("Карточка трекера", field("Номер записи",
      element("input", { name: "code", placeholder: "B-12", required: true, autocapitalize: "characters", autocomplete: "off" })),
      "Добавить", ({ code }) => {
      const clean = code.trim().toUpperCase().replace(/^([A-ZТВ])-?(\d)/, "$1-$2").replace("Т-", "T-").replace("В-", "B-");
      if (!/^[A-Z]-\d+(\.\d+)?$/.test(clean)) {
        throw new Error("Номер выглядит так: B-12 или T-7");
      }
      this.tools.create("card", this.tools.freePoint("card"), { code: clean });
    });
  }

  openWikiForm() {
    formDialog("Страница вики", field("Путь страницы",
      element("input", { name: "path", placeholder: "StudioDocs/DevelopmentRules.md", required: true, autocomplete: "off" })), "Добавить",
      ({ path }) => {
        this.tools.create("wiki", this.tools.freePoint("wiki"), { path: path.trim().replaceAll("\\", "/") });
      });
  }

  openLinkForm() {
    formDialog("Ссылка", [field("Адрес страницы или картинки", element("input", { name: "url", type: "url", placeholder: "https://", required: true })),
      field("Подпись", element("input", { name: "text", maxlength: 200 }))],
      "Добавить", ({ url, text }) => {
        if (!/^https?:\/\/\S+$/i.test(url.trim())) {
          throw new Error("Нужен адрес, который начинается с https://");
        }
        if (!text.trim() && PICTURE_ADDRESS.test(url.trim())) {
          this.addPictures([{ url: url.trim() }]);
          return;
        }
        this.tools.create("link", this.tools.freePoint("link"), { url: url.trim(), text: text.trim() }, { isTyped: false });
      });
  }

  openTemplates() {
    const close = openDialog("Шаблоны", element("div", { class: "templates" },
      listTemplates().map(({ id, title, summary }) => element("button", {
      type: "button", class: "template", "data-template": id, onclick: () => {
        close();
        this.addTemplate(id);
      } }, element("b", {}, title), element("span", { class: "muted" }, summary)))), { wide: true });
  }

  addTemplate(id) {
    const { store, view } = this;
    const layer = topLayer(store.objects.values()) + 1;
    const built = new Map(buildTemplate(id, { z: layer }).map(object => [object.id, object]));
    const place = freePlace(store.objects);
    const bounds = uniteBounds(topBlocks(built).map(block => block.bounds));
    shiftChanges(new Set(built.keys()), place.x - bounds.x, place.y - bounds.y, built)
      .forEach(({ id: key, set }) => built.set(key, { ...built.get(key), ...set }));
    store.add([...built.values()]);
    view.flyTo(view.cameraFor(uniteBounds(topBlocks(built).map(block => block.bounds)), { margin: view.width < 700 ? 16 : 40 }));
  }

  // Chosen stickies become items of the tracker; each sticky then carries the number of its item.
  openTrackerDialog() {
    const { store } = this;
    const stickies = this.tools.selected.filter(object => object.type === "sticky" && !object.item && (object.text || "").trim());
    if (!hasService("tracker")) {
      toast("Адрес трекера не задан, завести запись нельзя", { isBad: true });
      return;
    }
    if (!stickies.length) {
      toast("На выбранных стикерах нет текста");
      return;
    }
    const created = new Map();
    const list = element("ul", { class: "rows" },
      stickies.map(sticky => element("li", { "data-sticky": sticky.id }, shortText(sticky, 90))));
    formDialog(stickies.length === 1 ? "Завести в трекере" : `Завести в трекере: ${stickies.length}`, [
      list,
      field("Что это", element("select", { name: "type" }, TASK_TYPES.map(([value, label]) => element("option", { value }, label)))),
      field("Проект", element("input", { name: "project", value: store.board.project || "", placeholder: "RailEmpire" })),
    ], "Завести", async ({ type, project }) => {
      for (const sticky of stickies.filter(entry => !created.has(entry.id))) {
        const text = sticky.text.trim();
        const [line] = text.split("\n");
        const title = line.length > TITLE_LIMIT ? `${line.slice(0, TITLE_LIMIT - 1)}…` : line;
        const address = `${location.href.split("#")[0]}#/${this.boardId}/${sticky.id}`;
        const { item } = await call("add", { type, title, ...(project.trim() ? { project: project.trim() } : {}),
          body: `${text}\n\nС доски «${store.board.title}»: ${address}` },
          { service: "tracker", key: `board_${sticky.id}` });
        created.set(sticky.id, item.code);
        store.edit([{ id: sticky.id, set: { item: item.code } }], { isUndoable: false });
        list.querySelector(`[data-sticky="${sticky.id}"]`)?.prepend(element("b", {}, `${item.code} `));
      }
      toast(`Заведено: ${[...created.values()].join(", ")}`);
    });
  }

  // ---------------------------------------------------------------- pictures

  async drop(event) {
    event.preventDefault();
    const { files } = event.dataTransfer;
    const world = this.view.toWorld(event.clientX, event.clientY);
    const pictures = picturesIn(event.dataTransfer);
    const canvas = [...files].find(file => file.name.endsWith(".canvas"));
    if (!this.store.canEdit) {
      return;
    }
    if (pictures.length) {
      this.addPictures(pictures, world);
    } else if (canvas) {
      this.loadCanvas(canvas);
    } else if (files.length) {
      toast("На доску можно положить картинки и файлы .canvas", { isBad: true });
    } else {
      this.store.cursor = world;
      this.tools.pasteText(event.dataTransfer.getData("text/plain").trim() || "…");
    }
  }

  // sources: [{ file, url }]. place: where they were dropped; without it they find free room by themselves.
  async addPictures(sources, place = null) {
    if (!sources.length) {
      return;
    }
    const what = sources.length === 1 ? "картинку" : `картинки: ${sources.length}`;
    this.say(`Загружаю ${what}`, true);
    const { uploaded, failed } = await uploadAll(this.boardId, sources,
      share => this.say(`Загружаю ${what}, ${Math.round(share * 100)} %`, true));
    this.hint.hidden = true;
    this.tools.addPictures(uploaded, place);
    if (failed.length) {
      toast(`Не загружено: ${failed.length}. ${failed[0].message}`, { isBad: true, action: "Повторить",
        onAction: () => this.addPictures(failed.map(entry => entry.source), place) });
    }
  }

  async replacePicture(object) {
    const [file] = await pickFiles("image/*");
    if (!file) {
      return;
    }
    const { uploaded: [picture], failed } = await uploadAll(this.boardId, [{ file }],
      share => this.say(`Загружаю картинку, ${Math.round(share * 100)} %`, true));
    this.hint.hidden = true;
    if (!picture) {
      toast(`Картинка не загружена: ${failed[0].message}`, { isBad: true });
      return;
    }
    const height = Math.max(1, Math.round(object.width * picture.height / picture.width));
    this.store.edit([{ id: object.id, set: { file: picture.file, name: picture.name, height, url: null } }]);
  }

  async openPicture(object) {
    try {
      const blob = await readPicture(object.file);
      const address = URL.createObjectURL(blob);
      const source = object.url && hostOf(object.url);
      const extension = blob.type.split("/")[1].replace("jpeg", "jpg");
      const name = object.name || "картинка";
      openDialog(shortText(object), [element("img", { class: "bigpicture", src: address, alt: name }),
        element("div", { class: "actions" },
          element("button", { type: "button", class: "primary", "data-action": "save-picture",
            onclick: () => saveFile(/[.]\w{3,4}$/.test(name) ? name : `${name}.${extension}`, blob) }, "Скачать"),
          source ? element("a", { class: "ghost", href: object.url, target: "_blank", rel: "noopener noreferrer" }, `Источник: ${source}`) : null)],
      { wide: true, onClose: () => URL.revokeObjectURL(address) });
    } catch (error) {
      toast(`Не открылась: ${error.message}`, { isBad: true });
    }
  }

  // The pictures of a tracker item (ideas are often references) next to its card.
  async unpackCard(object) {
    try {
      this.say(`Беру картинки ${object.code}`, true);
      const sources = await trackerPictures(object.code);
      this.hint.hidden = true;
      if (!sources.length) {
        toast(`У ${object.code} нет картинок`);
      }
      this.addPictures(sources, this.besideOf(object));
    } catch (error) {
      this.hint.hidden = true;
      toast(`Не получилось: ${error.message}`, { isBad: true });
    }
  }

  besideOf(object) {
    return [object.x + object.width + PICTURE_WIDTH / 2 + 40, object.y + object.height / 2];
  }

  // ---------------------------------------------------------------- files

  openExport() {
    const { store, tools } = this;
    const chosen = tools.selected.filter(object => object.type !== "comment");
    const what = chosen.length ? "Скачается выбранное" : "Скачается вся доска";
    const run = make => async event => {
      const button = event.currentTarget;
      button.disabled = true;
      try {
        await make(chosen);
        close();
      } catch (error) {
        toast(`Не получилось: ${error.message}`, { isBad: true });
        button.disabled = false;
      }
    };
    const row = (name, title, about, make) => element("button", { type: "button", class: "template", "data-export": name,
      onclick: run(make) }, element("b", {}, title), element("span", { class: "muted" }, about));
    const close = openDialog("Скачать", [element("p", { class: "muted" }, store.objects.size ? what : "Доска пустая"),
      element("div", { class: "templates" },
      row("png", "PNG", "картинка для чата и документа", objects => this.savePng(objects)),
        row("svg", "SVG", "картинка без потери чёткости", objects => this.saveSvg(objects)),
      row("canvas", "JSON Canvas", "всё содержимое, открывается в Obsidian и загружается обратно", () => this.saveCanvas()))]);
  }

  // The chosen things with everything that lies in the chosen frames.
  exportArea(chosen) {
    const bounds = chosen.length ? uniteBounds(chosen.map(object => this.view.drawingOf(object).bounds)
      .filter(Boolean)) : this.view.contentBounds();
    if (!bounds) {
      throw new Error("доска пустая");
    }
    const hasFrame = chosen.some(object => object.type === "frame");
    return hasFrame ? growBounds({ ...bounds, y: bounds.y - 30, height: bounds.height + 30 }, 20) : growBounds(bounds, 30);
  }

  async savePng(chosen) {
    saveFile(`${this.store.board.title}.png`, await this.view.toPicture(this.exportArea(chosen)));
  }

  async saveSvg(chosen) {
    const pictures = new Map();
    const objects = [...this.store.objects.values()];
    for (const { file } of objects.filter(object => object.type === "picture")) {
      if (!pictures.has(file)) {
        pictures.set(file, await blobToAddress(await readPicture(file)));
      }
    }
    const { svg } = renderSvg(objects, { area: this.exportArea(chosen), theme: this.view.theme, pictures, facts: this.view.facts });
    saveFile(`${this.store.board.title}.svg`, new Blob([svg], { type: "image/svg+xml" }));
  }

  async saveCanvas() {
    const canvas = toJsonCanvas([...this.store.objects.values()], this.store.board);
    saveFile(`${this.store.board.title}.canvas`, new Blob([JSON.stringify(canvas, null, 1)], { type: "application/json" }));
  }

  async importCanvas() {
    const [file] = await pickFiles(".canvas,.json,application/json");
    if (file) {
      this.loadCanvas(file);
    }
  }

  async loadCanvas(file) {
    try {
      const canvas = await readCanvasFile(file);
      const { objects } = await call("import_canvas", { canvas, board: this.boardId });
      this.store.hurry();
      toast(`Загружено объектов: ${objects}. Они в свободном месте доски`, { action: "Показать всё", onAction: () => this.view.fitAll() });
    } catch (error) {
      toast(`Файл не загружен: ${error.message}`, { isBad: true });
    }
  }

  trashBoard() {
    confirmDialog("Убрать доску в корзину?", `«${this.store.board.title}» уйдёт из списка у всех. Вернуть её можно из корзины досок.`,
      "Убрать", async () => {
      try {
        await call("board_trash", { board: this.boardId });
        location.hash = "#/";
      } catch (error) {
        toast(error.message, { isBad: true });
      }
    });
  }

  // ---------------------------------------------------------------- versions

  async viewVersion(version) {
    try {
      const loaded = await call("version_view", { version: version.id });
      this.tools.select([]);
      this.store.showVersion(loaded);
      if (this.view.width < 700) {
        this.side.close();
      }
    } catch (error) {
      toast(error.message, { isBad: true });
    }
  }

  async restoreVersion(version) {
    try {
      const { changed } = await call("version_restore", { board: this.boardId, version: version.id });
      this.store.showVersion(null);
      this.store.hurry();
      toast(changed ? `Версия возвращена, изменено объектов: ${changed}` : "Доска и так такая, как в этой версии");
      if (this.side.kind === "history") {
        this.side.fill();
      }
    } catch (error) {
      toast(error.message, { isBad: true });
    }
  }

  // ---------------------------------------------------------------- show by frames

  present(startId = "") {
    const frames = framesInOrder([...this.store.objects.values()]);
    let index = Math.max(0, frames.findIndex(frame => frame.id === startId));
    const before = this.view.camera;
    const title = element("span", { class: "grow" });
    const go = step => {
      index = Math.max(0, Math.min(frames.length - 1, index + step));
      title.textContent = `${index + 1} из ${frames.length}. ${shortText(frames[index], 50)}`;
      previous.disabled = index === 0;
      next.disabled = index === frames.length - 1;
      this.view.flyTo(this.view.cameraFor(boundsOf(frames[index]), { margin: 16, bottom: 56, largest: 3, isBare: true }));
    };
    const previous = iconButton("back", "Назад", () => go(-1), { "data-action": "previous" });
    const next = iconButton("next", "Дальше", () => go(1), { "data-action": "next" });
    const onKey = event => {
      const step = { ArrowRight: 1, ArrowDown: 1, PageDown: 1, " ": 1, Enter: 1, ArrowLeft: -1, ArrowUp: -1, PageUp: -1 }[event.key];
      if (event.key === "Escape") {
        finish();
      } else if (step) {
        event.preventDefault();
        go(step);
      }
    };
    const finish = () => {
      bar.remove();
      window.removeEventListener("keydown", onKey, true);
      this.page.classList.remove("is-showing");
      this.tools.isPresenting = false;
      this.view.showsGrid = true;
      this.view.flyTo(before);
    };
    const bar = element("div", { class: "showbar" }, previous, title, next,
      iconButton("close", "Закончить показ", finish, { "data-action": "finish" }));
    this.side.close();
    this.tools.setTool("hand");
    this.tools.isPresenting = true;
    this.view.showsGrid = false;
    this.page.classList.add("is-showing");
    this.page.append(bar);
    window.addEventListener("keydown", onKey, { capture: true, signal: this.stop.signal });
    go(0);
  }
}

export async function readCanvasFile(file) {
  try {
    return JSON.parse(await file.text());
  } catch (error) {
    throw new Error("это не JSON Canvas");
  }
}

// Name, project and folder are the same three questions for a new board and an old one.
export function boardForm(title, board, action, submit, more = []) {
  const known = [...new Set(JSON.parse(localStorage.getItem("boards_projects") || "[]"))];
  formDialog(title, [
    field("Название", element("input", { name: "title", value: board.title || "", maxlength: 120, required: true, autocomplete: "off" })),
    field("Проект", element("input", { name: "project", value: board.project || "", list: "projects", maxlength: 60,
      placeholder: "RailEmpire", autocomplete: "off" })),
    element("datalist", { id: "projects" }, known.map(project => element("option", { value: project }))),
    field("Папка", element("input", { name: "folder", value: board.folder || "", maxlength: 60, placeholder: "можно не заполнять",
      autocomplete: "off" })),
    ...more,
  ], action, given => submit(Object.fromEntries(Object.entries(given).map(([name, value]) => [name, value.trim()]))));
}

const FACE_PATH = {
  rectangle: "M3 5h18v14H3z", rounded: "M7 5h10a4 4 0 0 1 4 4v6a4 4 0 0 1-4 4H7a4 4 0 0 1-4-4V9a4 4 0 0 1 4-4z",
    ellipse: "M12 5c5 0 9 3.100 9 7s-4 7-9 7-9-3.100-9-7 4-7 9-7z",
  diamond: "M12 3l10 9-10 9-10-9z", triangle: "M12 4l10 16H2z", arrow: "M3 9h10V4l9 8-9 8v-5H3z",
    cylinder: "M4 7c0-4 16-4 16 0v10c0 4-16 4-16 0zM4 7c0 4 16 4 16 0",
  cloud: "M7 19a4.500 4.500 0 0 1-.5-9 6 6 0 0 1 11.300 1A4 4 0 0 1 17.500 19z", elbow: "M4 18V12H20V6", curve: "M4 18C4 6 20 18 20 6",
    straight: "M4 18L20 6",
};

function face(name) {
  const picture = icon("more");
  picture.setAttribute("stroke-width", "1.8");
  picture.firstChild.setAttribute("d", FACE_PATH[name]);
  return picture;
}
