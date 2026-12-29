// One open board: canvas, tools, bars and menus put together. Windows, files and the show live in screen_*.mjs.
import { FRAME_SIZES, SHAPE_LABEL } from "./shared/objects.mjs";
import { boundsOf } from "./shared/geometry.mjs";
import { call, isGuest } from "./api.mjs";
import { BoardStore } from "./store.mjs";
import { LiveBoard } from "./live_board.mjs";
import { openAccess } from "./manage.mjs";
import { BoardView, personColor } from "./view.mjs";
import { Workshop } from "./workshop.mjs";
import { BoardTools } from "./tools.mjs";
import { CardFacts } from "./facts.mjs";
import { toolLook } from "./shape_shelf.mjs";
import { colorRow, openPanel, shapeFace, shapeKits, stickySizes } from "./look_menus.mjs";
import { OutsideLayer } from "./outside.mjs";
import { PropertyBar } from "./properties.mjs";
import { STICKY_SIZES } from "./tool_look.mjs";
import { TOOL_LABEL } from "./tool_names.mjs";
import { barTools } from "./own_bar.mjs";
import { PEN_TOOLS } from "./tool_pen.mjs";
import { eraserSizes, penPresets } from "./canvas_pens.mjs";
import { Talktrack } from "./talktrack.mjs";
import { applySettings, readSettings, turnGrid } from "./view_settings.mjs";
import { withExport } from "./screen_export.mjs";
import { withMenus } from "./screen_menus.mjs";
import { askRestoreVersion, SidePanel } from "./side.mjs";
import { closeMenu, element, fullTime, iconButton, openDialog, openMenu, toast } from "./dom.mjs";
import { icon } from "./icons.mjs";
import { blockTool, collect, isTaken, toolsIn } from "./blocks.mjs";
import { face } from "./forms.mjs";
import { withFiles } from "./screen_files.mjs";
import { withShow } from "./screen_show.mjs";
import { withWindows } from "./screen_windows.mjs";

const SHOWN_TOOLS = ["select", "hand", "sticky", "text", "shape", "connector", "frame", "pen", "comment"];
const PHONE_TOOLS = ["select", "sticky", "text", "shape", "connector", "pen", "comment"];
const FIRST_SHAPES = ["rectangle", "rounded", "ellipse", "diamond", "triangle", "arrow", "cylinder"];
const PEOPLE_SHOWN = 4;
const MINIMAP_KEY = "boards_minimap";

function frameFace({ width, height }) {
  const scale = 26 / Math.max(width, height);
  return element("i", { class: "sizeface", style: `width:${width * scale}px;height:${height * scale}px` });
}

export class BoardScreen extends withMenus(withExport(withShow(withFiles(withWindows(Object))))) {
  constructor(root, boardId, { focus = "", onLost, onTitle }) {
    super();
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
    this.tools.screen = this;
    applySettings(this.view, this.tools, readSettings());
    this.facts = new CardFacts(this.view, store);
    this.properties = new PropertyBar(this.propertyNode, this);
    this.outside = new OutsideLayer(this);
    this.talktrack = new Talktrack(this);
    this.side = new SidePanel(this.sideNode, this);
    this.live = new LiveBoard(this);
    this.workshop = new Workshop(this);
    this.parts = collect("start", this);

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
    listen(store, "reading", ({ count, isOver }) => this.showReading(count, isOver));
    listen(store, "refused", ({ message }) => toast(`Не сохранено: ${message}`, { isBad: true }));
    listen(store, "restored", ({ count }) => toast(`Отправляю изменения, которые остались с прошлого раза: ${count}`));
    listen(store, "lost", details => this.onLost(details));
    listen(this.tools, "selection", () => {
      this.properties.update();
      this.parts.forEach(part => part.selected?.());
    });
    listen(this.tools, "tool", () => {
      this.showTool();
      this.showEmpty();
    });
    listen(this.tools, "hint", ({ text }) => this.say(text));
    listen(this.tools, "help", () => this.openHelp());
    listen(this.tools, "lostwords", ({ text }) => toast(text ? `Это место на доске убрали. Ваш текст: ${text.slice(0, 300)}`
      : "Это место на доске убрали",
      text ? { action: "Стикером", onAction: () => this.tools.create("sticky", this.tools.freePoint("sticky"), { text },
        { isTyped: false }) } : {}));
    listen(this.tools, "pastedlines", ({ count }) => toast(`Вставлено одним стикером, строк ${count}`,
      { action: "По стикеру на строку", onAction: () => this.replaceBySplit() }));
    listen(this.tools, "hidden", ({ count }) => toast(count === 1 ? "Скрыто" : `Скрыто: ${count}`,
      { action: "Вернуть", onAction: () => store.undo() }));
    listen(this.tools, "scheme", ({ text }) => {
      try {
        this.addScheme(text);
      } catch (error) {
        toast(`Схема не прочитана: ${error.message}`, { isBad: true });
      }
    });
    listen(this.tools, "loosened", details => this.openNext(details));
    listen(this.tools, "removed", ({ count }) => {
      const step = store.undoSteps[store.undoSteps.length - 1];
      toast(count === 1 ? "Удалено в корзину" : `Удалено в корзину: ${count}`,
        { action: "Отменить", onAction: () => store.undoOnly(step) });
    });
    listen(this.tools, "comment", details => (details.thread
      ? this.side.open("comments", { thread: details.thread }) : this.side.open("comments", { draft: details })));
    listen(this.tools, "openlink", ({ object }) => this.openLink(object));
    listen(this.tools, "command", ({ name }) => ({ find: () => this.side.open("search"), link: () => store.canEdit && this.openLinkForm(),
      minimap: () => this.toggleMinimap(), print: () => (this.exportOpened = [], this.print([])).catch(error => toast(error.message, { isBad: true })),
      grid: () => turnGrid(this.view, this.tools), saved: () => toast("Сохраняется само, за каждым изменением") })[name]());
    listen(this.tools, "linked", ({ id }) => this.describeLink(id));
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
      this.live.close();
      this.workshop.close();
      this.parts.forEach(part => part.close?.());
      this.outside.hide();
      this.talktrack.close();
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
    this.shownPeople = "";   // a new row is empty: without this the faces were gone after every change of the board's name, mode or rights
    const title = element("button", { type: "button", class: "boardtitle", title: "Название, проект, папка", disabled: !store.canEdit,
      onclick: () => this.openBoardForm() },
      element("b", {}, store.board.title), store.board.project ? element("span", { class: "muted" }, store.board.project) : null);
    this.top.replaceChildren(...[
      isGuest() ? null : element("a", { class: "tool", href: "#/", title: "Все доски", "aria-label": "Все доски" }, icon("back")), title,
        this.status,
        element("span", { class: "grow" }), this.people,
      ...(store.canDiscuss ? [iconButton("undo", "Отменить своё (Ctrl+Z)", () => store.undo(), { "data-action": "undo" }),
        iconButton("redo", "Вернуть (Ctrl+Shift+Z)", () => store.redo(), { "data-action": "redo" })] : []),
      side("search", "search", "Найти на доске"), side("comment", "comments", "Комментарии"), side("play", "frames", "Рамки и показ"),
        side("history", "history", "Версии и журнал"), ...collect("top", this),
      iconButton("clock", "Встреча: таймер, голосование, реакции", event => this.workshop.openMeeting(event.currentTarget),
        { "data-action": "meeting" }),
      isGuest() ? "" : iconButton("people", "Кому открыта доска", () => openAccess(this.boardId, () => this.store.hurry()),
        { "data-action": "access", class: "tool wideonly" }),
      iconButton("more", "Меню доски", event => openMenu(event.currentTarget, this.boardMenu()),
        { "data-action": "menu" })].filter(Boolean));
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
    const canRestore = ["edit", "manage"].includes(this.store.me.level) && this.store.mayRestore;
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
      : count || store.isTyping ? ["Сохраняю…", "busy"] : ["Сохранено", "saved"];
    this.status.textContent = text;
    this.status.dataset.state = state;
    this.top.querySelector("[data-action=undo]")?.toggleAttribute("disabled", !store.undoSteps.length);
    this.top.querySelector("[data-action=redo]")?.toggleAttribute("disabled", !store.redoSteps.length);
  }

  showPeople() {
    const { people } = this.store;
    // Cursors move all the time; the buttons are made anew only for other people, or a press would lose its button.
    const shown = JSON.stringify([people.length, people.slice(0, PEOPLE_SHOWN).map(({ client, name }) => [client, name])]);
    if (shown === this.shownPeople) {
      return;
    }
    this.shownPeople = shown;
    this.people.replaceChildren(...people.slice(0, PEOPLE_SHOWN).map(person => element("button", {
      type: "button", class: "person", title: `${person.name} на доске. Нажмите, чтобы посмотреть, где`, "aria-label": person.name,
        style: `--person: ${personColor(person.name)}`, "data-client": person.client,
      onclick: event => this.live.openPerson(event.currentTarget, this.store.people.find(({ client }) => client === person.client) || person),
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

  // Looking only, by the person's own choice: a finger that moves the board changes nothing on it.
  setViewing(isOn) {
    this.store.isViewing = isOn;
    this.tools.setTool("select");
    this.tools.select([]);
    this.showTop();
    this.showEmpty();
  }

  showTools() {
    const { store, tools } = this;
    const isPhone = matchMedia("(max-width: 700px)").matches;
    const button = name => iconButton(name, TOOL_LABEL[name], () => tools.setTool(tools.tool === name ? "select" : name),
      { "data-tool": name, "aria-pressed": String(tools.tool === name) });
    const brought = isPhone ? toolsIn("phone") : toolsIn("bar", "phone");
    const names = !store.canDiscuss ? [] : store.canEdit ? barTools([...(isPhone ? PHONE_TOOLS : SHOWN_TOOLS), ...brought], isPhone)
      : ["select", "hand", "comment", "vote"];
    if (store.isViewing && !store.shownVersion) {
      this.bar.replaceChildren(...(store.canDiscuss ? [button("comment")] : []),
        element("button", { type: "button", class: "primary startedit",
        "data-action": "start-edit", onclick: () => this.setViewing(false) }, icon("edit", 18), "Править"));
      this.bar.hidden = false;
      this.showTool();
      return;
    }
    this.bar.replaceChildren(...names.map(button));
    this.bar.hidden = !names.length;
    if (store.canEdit) {
      const insert = iconButton("plus", "Добавить ещё", () => this.openInsert(insert, isPhone), { "data-tool": "insert" });
      this.bar.append(insert);
    }
    this.showTool();
  }

  showTool() {
    const { tools } = this;
    this.bar.querySelectorAll("[data-tool]")
      .forEach(button => button.setAttribute("aria-pressed", String(button.dataset.tool === tools.tool
        || (button.dataset.tool === "pen" && PEN_TOOLS.includes(tools.tool)))));
    this.hint.hidden = true;
    const choose = (name, value) => () => tools.setTool(tools.tool, { [name]: value });
    const colors = (name, isStrong) => colorRow(tools.options[name].color,
      { isStrong, theme: this.view.theme, isSticky: name === "sticky", isCompact: matchMedia("(max-width: 700px)").matches, run: color => choose("color", color)() });
    const pick = (list, name, face) => list.map(([value, label]) => element("button",
      { type: "button", class: "tool", title: label, "aria-label": label, "data-option": value,
      "aria-pressed": String(tools.options[tools.tool][name] === value), onclick: choose(name, value) }, face(value)));
    const width = value => element("span", { class: "stroke", style: `height:${Math.min(16, value)}px` });
    const pens = element("div", { class: "row5" }, PEN_TOOLS.map(name => iconButton(name, TOOL_LABEL[name], () => tools.setTool(name),
      { "data-option": name, "aria-pressed": String(tools.tool === name) })));
    const strokes = pairs => element("div", { class: "row5" }, pick(pairs, "lineWidth", width));
    const { shape: current } = tools.options.shape;
    const shapes = FIRST_SHAPES.includes(current) ? FIRST_SHAPES : [current, ...FIRST_SHAPES.slice(1)];
    const moreShapes = () => iconButton("more", "Все фигуры", event => openPanel(event.currentTarget,
      ({ close }) => shapeKits(current, (shape, look) => {
      close();
      tools.setTool("shape", { shape, ...toolLook(look) });
    })), { "data-option": "all" });
    const build = {
      sticky: () => [stickySizes({ ...STICKY_SIZES.medium, ...tools.options.sticky }, size => tools.setTool("sticky",
        { width: STICKY_SIZES[size].width, height: STICKY_SIZES[size].height })), colors("sticky", false)],
      shape: () => [element("div", { class: "row3" }, pick(shapes.map(shape => [shape, SHAPE_LABEL[shape]]), "shape", shapeFace),
        moreShapes()),
        colors("shape", false)],
      connector: () => [element("div", { class: "row3" },
        pick([["elbow", "Ломаная"], ["curve", "Плавная"], ["straight", "Прямая"]], "style", face))],
      pen: () => [pens, strokes([[1, "Волосок"], [2, "Тонкий"], [4, "Обычный"], [8, "Толстый"], [14, "Очень толстый"]]),
        colors("pen", true), penPresets(this)],
      marker: () => [pens, strokes([[10, "Тонкий"], [14, "Уже"], [18, "Обычный"], [28, "Толстый"], [40, "Очень толстый"]]),
        colors("marker", true), penPresets(this)],
      smart: () => [pens, strokes([[2, "Тонкий"], [3, "Обычный"], [5, "Толстый"]]), colors("smart", true), penPresets(this)],
      eraser: () => [pens, eraserSizes(tools)], lasso: () => [pens],
      frame: () => [element("div", { class: "frames" }, Object.entries(FRAME_SIZES).map(([size, preset]) => element("button",
        { type: "button",
        class: "framesize", "data-option": size, "aria-pressed": String((tools.options.frame.size || "free") === size),
        onclick: () => tools.setTool("frame", { size, width: preset.width, height: preset.height }) }, frameFace(preset), preset.label)))],
    }[tools.tool] || blockTool(tools.tool)?.build;
    this.optionsNode.hidden = !build;
    this.optionsNode.replaceChildren(...(build ? build(this) : []));
    const words = { eraser: "Ластик стирает карандаш и маркер", lasso: "Обведите то, что выбрать",
      smart: "Фигура или стрелка станет ровной, квадрат без угла стикером. Зачеркните лишнее, оно уйдёт", vote: "Нажимайте на стикеры: каждое нажатие отдаёт голос",
      comment: "Нажмите на место, о котором вопрос", connector: "Проведите от одного объекта к другому" }[tools.tool]
      || blockTool(tools.tool)?.words;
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

  // A large board comes in parts: how much of it is here already.
  showReading(count, isOver) {
    this.readingNode ||= this.page.appendChild(element("div", { class: "readingstrip", role: "status", "data-part": "reading" }));
    this.readingNode.textContent = `Читаю доску: ${count.toLocaleString("ru-RU")}`;
    if (isOver) {
      this.readingNode.remove();
      this.readingNode = null;
    }
  }

  // Runs after a frame: the bar follows its object; the minimap is repainted at most five times a second.
  afterDraw() {
    this.workshop?.place();
    this.outside?.place();
    this.parts?.forEach(part => part.place?.());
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
    // With a tool in the hand the next press is for the canvas: the buttons of the hint stood just where people press first.
    const isFree = ["select", "hand"].includes(this.tools?.tool ?? "select");
    const isEmpty = !this.store.objects.size && !this.store.shownVersion && isFree;
    if (this.emptyNode.hidden === !isEmpty) {
      return;
    }
    this.emptyNode.hidden = !isEmpty;
    this.emptyNode.replaceChildren(element("h2", {}, "Доска пустая"),
      element("p", {}, this.store.canEdit ? "Возьмите стикер и нажмите на холст или начните с шаблона." : "Здесь пока ничего нет."),
      this.store.canEdit ? element("div", { class: "actions" },
        element("button", { type: "button", class: "primary", onclick: () => this.tools.setTool("sticky") }, icon("sticky", 18), "Стикер"),
        isGuest() ? null : element("button", { type: "button", class: "ghost", "data-action": "template", onclick: () => this.openTemplates() },
          icon("template", 18), "Шаблон")) : null, ...collect("emptyBoard", this));
  }

  sideChanged() {
    this.top.querySelectorAll("[data-side]")
      .forEach(button => button.setAttribute("aria-pressed", String(button.dataset.side === this.side.kind)));
    this.page.classList.toggle("has-side", !!this.side.kind);
    this.parts?.forEach(part => part.sideChanged?.(this.side.kind));
  }

  // ---------------------------------------------------------------- going to things

  showObject(object) {
    const { view, tools } = this;
    if (isTaken("showThing", this, object)) {
      return;
    }
    const bounds = view.drawingOf(object).bounds || boundsOf(object);
    const isSmallScreen = view.width < 700;
    view.flyTo(view.cameraFor(bounds, { margin: isSmallScreen ? 24 : 100, bottom: isSmallScreen && this.side.kind ? view.height * 0.55 : 0,
      largest: 1 }));
    if (object.type !== "comment") {
      tools.select([object.id], { isAlone: true });
    }
  }

  commentOn(object) {
    const spot = object.type === "mindmap" ? this.tools.partSpot : null;
    const place = spot || object;
    this.side.open("comments", { draft: { x: Math.round(place.x + place.width), y: Math.round(place.y), target: object.id,
      ...(spot ? { part: spot.key } : {}) } });
  }

  openLink(object) {
    if (isTaken("openLink", this, object)) {
      return;
    }
    if (object.type === "picture") {
      this.openPicture(object);
      return;
    }
    if (object.type === "media") {
      this.openFile(object);
      return;
    }
    if (object.type === "embed" && this.outside.openEmbed(object)) {
      return;
    }
    const address = ["link", "embed"].includes(object.type) ? object.url : object.type === "wiki"
      ? `../wiki/#/page/${encodeURIComponent(object.path)}` : `../tracker/#/item/${object.code}`;
    if (["link", "embed"].includes(object.type) && !/^https?:\/\//i.test(address)) {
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
}
