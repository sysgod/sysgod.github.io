// Menus of a board: what can be added, the board itself, the chosen objects, an empty place.
import { createObject, isSolid, topLayer } from "./shared/objects.mjs";
import { boundsOf, uniteBounds } from "./shared/geometry.mjs";
import { freePlace } from "./shared/layout.mjs";
import { fromMermaid } from "./shared/mermaid.mjs";
import { hasService, isGuest } from "./api.mjs";
import { collect, isTaken, joinGroups, toolsIn } from "./blocks.mjs";
import { element, formDialog, openMenu, pickFiles } from "./dom.mjs";
import { insertPanel } from "./insert_panel.mjs";
import { openPanel } from "./look_menus.mjs";
import { ART_SIZE, stickersPanel } from "./stickers_panel.mjs";
import { openAccess } from "./manage.mjs";
import { hostOf } from "./pictures.mjs";
import { TURNED } from "./tool_layers.mjs";
import { linesIn, WRITTEN } from "./tool_look.mjs";
import { TOOL_LABEL } from "./tool_names.mjs";
import { FILE_KINDS } from "./screen_files.mjs";
import { settingsPanel } from "./view_settings.mjs";

// A guest by a link draws and writes; what the service would refuse is not offered (Tools/Boards/core/block_sharing.mjs, GUEST_TYPES).
const VISITOR_TILES = ["smile", "many", "scheme", "frame", "hand", "marker", "smart", "lasso", "eraser", "vote"];
const forVisitor = groups => (isGuest() ? groups.map(([title, tiles]) => [title, tiles.filter(tile => VISITOR_TILES.includes(tile.name))])
  : groups);

export const withMenus = Base => class extends Base {
  openInsert(button, isPhone) {
    const close = openMenu(button, insertPanel(forVisitor(this.insertGroups(button, isPhone)), () => close()), { isBeside: !isPhone });
  }

  // [[title, [{ name, label, run }]]]: the window of commands shows the same things.
  insertGroups(button, isPhone) {
    const { tools } = this;
    const tool = name => ({ name, label: TOOL_LABEL[name].replace(/ \(.\)$/, ""), run: () => tools.setTool(name) });
    const widget = (name, label) => ({ name, label, run: () => tools.addWidget(name) });
    return joinGroups([
      ["Форматы", []],
      ["Списки и схемы", [widget("mindmap", "Карта мыслей"), widget("table", "Таблица"), widget("kanban", "Канбан"),
        widget("timeline", "План по датам"),
        widget("lanes", "Дорожки"), { name: "chart", label: "График", run: () => tools.addChart() },
          widget("code", "Код")]],
      ["Вставить", [
        { name: "picture", label: "Картинка", run: async () => this.addPictures((await pickFiles("image/*",
          true)).map(file => ({ file }))) },
        { name: "file", label: "Файл", run: async () => this.addFiles(await pickFiles(FILE_KINDS, true)) },
        { name: "video", label: "Видео, Figma", run: () => this.openLinkForm() },
        { name: "mic", label: "Рассказ голосом", run: () => this.talktrack.record() },
        { name: "card", label: "Карточка трекера", run: () => this.openCardForm() },
        { name: "wiki", label: "Страница вики", run: () => this.openWikiForm() },
        { name: "link", label: "Ссылка", run: () => this.openLinkForm() },
        { name: "template", label: "Шаблон", run: () => this.openTemplates() },
        { name: "smile", label: "Наклейка", run: () => this.openStickers(button) },
        { name: "many", label: "Много стикеров", run: () => this.openManyStickies() },
        { name: "scheme", label: "Схема из текста", run: () => this.openScheme() }]],
      ["Инструменты", [...(isPhone ? [tool("frame"), tool("hand")] : []), tool("marker"), tool("smart"), tool("lasso"), tool("eraser"),
        tool("vote"), ...toolsIn("insert").map(tool)]],
    ], collect("insert", this, button));
  }

  // Pasted lines as one sticky each: the sticky they came in goes away.
  replaceBySplit() {
    const { tools, store } = this;
    const [note] = tools.selected;
    if (note?.type === "sticky") {
      tools.splitLines();
      store.edit([{ id: note.id, set: { deleted: true } }]);
    }
  }

  // A line let go over an empty place asks what stands there. Escape leaves the line as it is.
  openNext({ connector, source, x, y }) {
    const { tools, store } = this;
    const from = store.objects.get(source);
    const hang = (type, look) => () => tools.hangNext(connector, type, look);
    const same = from?.type === "shape" ? { shape: from.shape, color: from.color, width: from.width, height: from.height } : null;
    openMenu({ x, y }, [
      same ? { name: "next_same", icon: "shape", label: "Такая же фигура", run: hang("shape", same) } : null,
      { name: "next_shape", icon: "shape", label: "Фигура", run: hang("shape", { shape: tools.options.shape.shape }) },
      { name: "next_sticky", icon: "sticky", label: "Стикер", run: hang("sticky", { color: tools.options.sticky.color }) },
      { name: "next_text", icon: "text", label: "Текст", run: hang("text") },
      { name: "next_none", icon: "connector", label: "Только линия", run: () => {} },
    ]);
  }

  openStickers(button) {
    openPanel(button, panel => stickersPanel(look => {
      panel.close();
      const { tools } = this;
      const { width, height } = createObject("sticker");
      const size = look.art ? { width: ART_SIZE, height: ART_SIZE } : { width, height };
      tools.create("sticker", tools.freePoint("sticker", size), { ...look, ...size });
    })(panel));
  }

  openManyStickies() {
    const area = element("textarea", { name: "lines", rows: 9, required: true, placeholder: "Каждая строка станет стикером" });
    formDialog("Много стикеров", [area], "Поставить", ({ lines }) => {
      if (!this.tools.addStickies(linesIn(lines)).length) {
        throw new Error("Напишите хотя бы одну строку");
      }
    });
  }

  boardMenu() {
    const { store } = this;
    const { canEdit } = store;
    const panel = (kind, name, label) => ({ name: kind, icon: name, label, run: () => this.side.open(kind) });
    return [
      panel("search", "search", "Найти и заменить"), panel("comments", "comment", "Комментарии"), panel("frames", "play", "Рамки и показ"),
        panel("history", "history", "Версии и журнал"),
      panel("trash", "trash", "Корзина доски"), element("hr"),
      canEdit ? { icon: "edit", label: "Название, проект, папка", run: () => this.openBoardForm() } : null,
      isGuest() ? null : { name: "access", icon: "people", label: "Кому открыта доска",
        run: () => openAccess(this.boardId, () => store.hurry()) },
      { icon: "link", label: "Скопировать ссылку", run: () => this.copyLink() },
      { icon: "export", label: "Скачать", run: () => this.openExport() },
      canEdit ? { icon: "import", label: "Загрузить JSON Canvas сюда", run: () => this.importCanvas() } : null,
      { name: "view", icon: "eye", label: "Вид доски", run: () => openPanel(this.top.querySelector("[data-action=menu]"),
        settingsPanel(this.view, this.tools)) },
      { name: "stats", icon: "rows", label: "Что на доске: числа", run: () => this.openStatistics() },
      ...collect("boardMenu", this),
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
      ...["sticky", "shape", "text"].filter(type => selected.every(object => WRITTEN.includes(object.type))
        && selected.some(object => object.type !== type)).map(type => ({ name: `to_${type}`, icon: type,
        label: { sticky: "Превратить в стикер", shape: "Превратить в фигуру", text: "Превратить в текст" }[type],
          run: () => tools.convert(type) })),
      { icon: "painter", label: "Скопировать вид", hint: "Ctrl Alt C", run: () => tools.copyLook() },
      tools.look ? { name: "look", icon: "painter", label: "Вставить вид", hint: "Ctrl Alt V", run: () => tools.pasteLook() } : null,
      { icon: "front", label: "На передний план", hint: "Ctrl ]", run: () => tools.order(1) },
      { name: "back", icon: "group", label: "На задний план", hint: "Ctrl [", run: () => tools.order(-1) },
      { name: "step_up", icon: "up", label: "На слой выше", hint: "PageUp", run: () => tools.orderStep(1) },
      { name: "step_down", icon: "down", label: "На слой ниже", hint: "PageDown", run: () => tools.orderStep(-1) },
      { icon: "lock", label: selected.every(object => object.locked) ? "Снять замок" : "Закрепить замком", hint: "Ctrl Shift L",
        run: () => tools.lock() },
      { name: "lock_mine", icon: "lock", label: "Закрепить: снять смогу только я", run: () => tools.lock({ isMine: true }) },
      { name: "hide", icon: "hidden", label: selected.every(object => object.hidden) ? "Показать снова" : "Скрыть", hint: "Ctrl Shift H",
        run: () => tools.hide() },
      ...(selected.every(object => TURNED.includes(object.type)) ? [
        { name: "turn", icon: "redo", label: "Повернуть на 90°", run: () => tools.turnBy(90) }] : []),
      ...(selected.every(object => ["picture", "shape"].includes(object.type)) ? [
        { name: "flip_x", icon: "flip_x", label: "Отразить слева направо", run: () => tools.turnOver("flipX") },
        { name: "flip_y", icon: "flip_y", label: "Отразить сверху вниз", run: () => tools.turnOver("flipY") }] : []),
      selected.length === 1 && first.type === "sticky" && (first.text || "").includes("\n")
        ? { name: "split", icon: "sticky", label: "Разделить по строкам", run: () => tools.splitLines() } : null,
      selected.length === 1 && first.item ? { name: "item", icon: "task", label: `Открыть ${first.item}`,
        run: () => this.openLink({ type: "card", code: first.item }) } : null,
      ...(selected.length === 1 ? this.pictureMenu(first) : []),
      { icon: "link", label: "Ссылка на это место", run: () => this.copyLink(first.id) },
      { icon: "export", label: "Скачать выбранное", run: () => this.openExport() },
      store.canEdit && first.type === "frame" ? { icon: "play", label: "Показ с этой рамки", run: () => this.present(first.id) } : null,
      ...collect("objectMenu", this, selected),
    ];
  }

  pictureMenu(object) {
    const { type, url, code } = object;
    const { canEdit } = this.store;
    if (type === "picture") {
      return [{ name: "open-picture", icon: "fit", label: "Открыть крупно", run: () => this.openPicture(object) },
        url ? { name: "source", icon: "arrow_line", label: `Источник: ${hostOf(url)}`, run: () => this.openLink({ type: "link", url }) }
          : null,
        canEdit ? { name: "crop", icon: "crop", label: "Обрезать", run: () => this.cropPicture(object) } : null,
        canEdit ? { name: "replace", icon: "picture", label: "Заменить картинку", run: () => this.replacePicture(object) } : null];
    }
    return [
      type === "media" && object.file ? { name: "download", icon: "export", label: "Скачать файл", run: () => this.downloadFile(object) } : null,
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
      ...collect("placeMenu", this, world),
    ]);
  }

  // Arrows, an outline of a mind map or Mermaid: the scheme is drawn on free room of the board.
  openScheme(given = "") {
    const area = element("textarea", { name: "text", rows: 10, required: true, spellcheck: "false",
      placeholder: "Меню -> Игра: старт\nИгра -> {Победа?}\n{Победа?} -> Награда: да\n\nили Mermaid: flowchart, mindmap, sequenceDiagram" },
        given);
    formDialog("Схема из текста", [area], "Нарисовать", ({ text }) => this.addScheme(text));
  }

  addScheme(text) {
    const { store, view, tools } = this;
    if (isTaken("takeScheme", this, text)) {
      return;
    }
    const { objects } = fromMermaid(text, { ...freePlace(store.objects), z: topLayer(store.objects.values()) + 1 });
    store.add(objects);
    tools.setTool("select");
    view.flyTo(view.cameraFor(uniteBounds(objects.filter(isSolid).map(boundsOf)), { margin: view.width < 700 ? 16 : 40 }));
  }
};
