// Block "canvas" (spec BD-03): exact sizes and places, layers, corners, dividers, colours of the board, the ruler.
import { layersOf } from "./shared/board_layers.mjs";
import { isSolid } from "./shared/objects.mjs";
import { followHost } from "./shared/pinned_strokes.mjs";
import { followBundles } from "./shared/bundles.mjs";
import { openPhotoNotes } from "./photo_notes.mjs";
import { leadEntries, leadTool } from "./board_links.mjs";
import { copyAsPicture, copyAsText, keepKindMenu, mayFill, turnBars, turnFull } from "./board_commands.mjs";
import { openCommands } from "./command_window.mjs";
import { openSynced, startSynced, syncedEntries } from "./synced_copies.mjs";
import { openOwnBar, pressNth, startBarDrag } from "./own_bar.mjs";
import { cropPart } from "./crop_here.mjs";
import { openPictures, picturesPanel } from "./find_pictures.mjs";
import { openSigns } from "./stickers_panel.mjs";
import { call, readToken } from "./api.mjs";
import { describedMenu, FILM_PLACE, isFilm } from "./films.mjs";
import { dropToNotes, notesPanel, signNotes, startNotes } from "./notes_panel.mjs";
import { openPlanner } from "./planner_window.mjs";
import { useStore } from "./canvas_colors.mjs";
import { cornersPanel, dividerPanel, dividerRow, hasCorners, lineWordsPanel, openGround } from "./canvas_looks.mjs";
import { openSizes } from "./canvas_sizes.mjs";
import { openReset, tagsPanel } from "./canvas_windows.mjs";
import { whenFontComes } from "./own_fonts.mjs";
import { INTO } from "./shared/things.mjs";
import { openMenu } from "./dom.mjs";
import { layerEntries, layersPanel } from "./layers_panel.mjs";
import { row } from "./look_menus.mjs";

const all = (chosen, accepts) => chosen.length > 0 && chosen.every(accepts);
const menuOf = screen => screen.top.querySelector("[data-action=menu]");

// Alt held over chosen things shows how far they are from the others.
function startRuler({ tools, view, stop }) {
  const { signal } = stop;
  addEventListener("keydown", event => {
    if (event.key === "Alt" && tools.selection.size && !tools.editing && !tools.action) {
      event.preventDefault();
      tools.measure(true);
    }
  }, { signal });
  addEventListener("keyup", event => event.key === "Alt" && tools.measure(false), { signal });
  addEventListener("blur", () => tools.measure(false), { signal });
  // It measures to the thing under the mouse.
  addEventListener("pointermove", () => tools.isMeasuring && view.invalidate(), { signal });
}

// What stands in a bundle moves by itself, and the drawings over it go along.
const SIGN_SIZE = { width: 80, height: 80 };
const putSign = ({ tools }, look) => tools.create("sign", tools.freePoint("sign", SIGN_SIZE), { ...look, ...SIGN_SIZE });

function followThings(changes, objects) {
  const moved = followBundles(changes, objects);
  return [...moved, ...followHost([...changes, ...moved], objects)];
}

const mayEdit = screen => screen.store.canEdit;
const hasChoice = screen => screen.store.canEdit && screen.tools.selection.size > 0;
const SIDES = [["ArrowLeft", -1, 0], ["ArrowRight", 1, 0], ["ArrowUp", 0, -1], ["ArrowDown", 0, 1]];
const goNew = () => {
  location.hash = "#/new";
};

const KEYS = [
  { code: "Slash", keys: "/, Ctrl + /", meaning: "окно команд: всё по имени", run: openCommands },
  { code: "Slash", ctrl: true, run: openCommands },
  ...Array.from({ length: 9 }, (_, index) => ({ code: `Digit${index + 1}`,
    ...(index ? {} : { keys: "1 … 9", meaning: "инструмент по его месту на панели" }),
    isOn: mayEdit, run: screen => pressNth(screen, index + 1) })),
  ...["Delete", "Backspace"].map((code, index) => ({ code, shift: true,
    ...(index ? {} : { keys: "Shift + Delete", meaning: "стереть слова, вещь оставить" }),
    isOn: hasChoice, run: screen => screen.tools.clearWords() })),
  ...SIDES.map(([code, across, down], index) => ({ code, ctrl: true, alt: true,
    ...(index ? {} : { keys: "Ctrl + Alt + стрелка", meaning: "копия рядом" }),
    isOn: hasChoice, run: screen => screen.tools.duplicateTo(across, down) })),
  { code: "KeyB", alt: true, keys: "Alt + B", meaning: "новая доска", run: goNew },
  { code: "KeyU", alt: true, keys: "Alt + U", meaning: "убрать и вернуть полосы", run: turnBars },
  { code: "KeyF", alt: true, keys: "Alt + F", meaning: "доска во весь экран", isOn: mayFill, run: turnFull },
  { code: "KeyC", alt: true, shift: true, keys: "Alt + Shift + C", meaning: "скопировать картинкой",
    isOn: screen => screen.tools.selection.size > 0,
    run: copyAsPicture },
];

export const canvasBlock = {
  name: "canvas",
  icons: { sheet: "M4 4h12v12H4zM8 20h12V8", layers: "M12 3l9 5-9 5-9-5zM3 12l9 5 9-5M3 16l9 5 9-5",
    ruler: "M3 16L16 3l5 5L8 21zM7 12l2 2M10 9l3 3M13 6l2 2",
    divider: "M3 12h18M7 7h10M7 17h10", corners: "M4 20V11a7 7 0 0 1 7-7h9", ground: "M4 4h16v16H4zM4 14l6-6M4 20L20 4M12 20l8-8" },
  tools: { lead: leadTool, divider: { label: "Разделитель", place: "insert", words: "Проведите черту или нажмите на место",
    begin: (tools, start) => tools.beginDivider(start),
    build: screen => [dividerRow(screen.tools.dividerKind, kind => {
      screen.tools.dividerKind = kind;
      screen.showTool();
    }), row()] },
  stack: { label: "Стопка стикеров", place: "insert", words: "Нажмите, где поставить стопку. Верхний лист берут и тянут",
    begin: (tools, start) => {
      const put = ({ world }) => tools.create("stack", world, { color: tools.options.sticky.color || "yellow" });
      return { move: () => {}, click: put, finish: () => put(start) };
    } } },
  insert: (screen, button) => [["Вставить", [
    { name: "photo_notes", icon: "sticky", label: "Стикеры с фото", run: () => openPhotoNotes(screen) },
    { name: "signs", icon: "star", label: "Значок", run: () => openSigns(button, screen.view.theme, look => putSign(screen, look)) },
    { name: "find_pictures", icon: "search", label: "Найти картинку", run: () => openPictures(screen, "any") },
    { name: "film_place", icon: "video", label: "Место под видео",
      run: () => screen.tools.create("media", screen.tools.freePoint("media", FILM_PLACE),
      { ...FILM_PLACE, mime: "video/mp4" }, { isTyped: false }) },
    { name: "find_gifs", icon: "play", label: "GIF", run: () => openPictures(screen, "gif") }]],
  ["Данные и задачи", [{ name: "planner", icon: "planner", label: "Доска планирования", run: () => openPlanner(screen) }]]],
  keys: KEYS,
  // The short address that opens a new board at once: <page>#/new. The address changes to the board's own, so going back makes no second
  // one.
  routes: [{ pattern: /^#\/new$/, open: async () => {
    if (!readToken()) {
      location.replace(`${location.href.split("#")[0]}#/`);
      return;
    }
    const { id } = await call("board_create", { title: "Новая доска" });
    location.replace(`${location.href.split("#")[0]}#/${id}`);
  } }],
  properties: (bar, chosen) => [
    all(chosen, object => object.type === "connector" && !object.locked)
      ? bar.panelButton("text", "Вид подписи", () => lineWordsPanel(bar)) : null,
    all(chosen, object => hasCorners(object) && !object.locked)
      ? bar.panelButton("corners", chosen[0].type === "picture" ? "Углы, форма и граница" : "Скругление углов",
        () => cornersPanel(bar)) : null,
    chosen.length === 1 && chosen[0].type === "stack" && !chosen[0].locked
      ? bar.button("sheet", "Взять верхний стикер", () => bar.screen.tools.takeSheet(chosen[0])) : null,
    chosen.length === 1 && chosen[0].type === "bundle" && !chosen[0].locked
      ? bar.button("text", "Назвать", () => bar.screen.tools.edit(chosen[0].id)) : null,
    chosen.length === 1 && chosen[0].type === "sign" && !chosen[0].locked
      ? bar.button("star", "Другой значок", event => openSigns(event.currentTarget, bar.screen.view.theme,
        look => bar.screen.store.edit([{ id: chosen[0].id, set: { sign: look.sign } }]), chosen[0])) : null,
    all(chosen, object => object.type === "divider" && !object.locked)
      ? bar.panelButton("divider", "Вид черты", () => dividerPanel(bar)) : null,
  ],
  objectMenu: (screen, chosen) => [
    { name: "copy_text", icon: "copy", label: "Скопировать словами", run: () => copyAsText(screen) },
    { name: "copy_picture", icon: "picture", label: "Скопировать картинкой", hint: "Alt Shift C", run: () => copyAsPicture(screen) },
    keepKindMenu(screen, chosen),
    ...syncedEntries(screen, chosen),
    screen.store.canEdit && chosen.length === 1 && isFilm(chosen[0]) && chosen[0].file && !chosen[0].locked
      ? { name: "described", icon: "sound",
      label: "Запись со словесным описанием", run: () =>
        describedMenu(screen, chosen[0], document.querySelector(".properties [data-action=more]") || screen.canvas) } : null,
    ...(screen.store.canEdit ? [
    chosen.some(object => isSolid(object) && !object.locked) ? { name: "sizes", icon: "ruler", label: "Точный размер и место",
      run: () => openSizes(screen) } : null,
    chosen.some(isSolid) ? { name: "frame_around", icon: "frame", label: "Обвести рамкой", run: () => screen.tools.frameAround() } : null,
    chosen.length && chosen.every(object => object.type === "frame" && !object.isStub) ? { name: "frame_close", icon: "lock",
      label: chosen.every(frame => frame.isClosed) ? "Открыть участникам" : "Закрыть содержимое от участников",
      run: () => screen.tools.closeFrames(chosen.map(frame => frame.id), !chosen.every(frame => frame.isClosed)) } : null,
    screen.tools.sortedHeadings.length ? { name: "bundle_sorted", icon: "group", label: "Сделать столбцы группами",
      run: () => screen.tools.bundleSorted() } : null,
    screen.tools.bundled.length ? { name: "bundle", icon: "group", label: "Группа с названием", run: () => screen.tools.bundle() } : null,
    chosen.some(object => object.type === "bundle") ? { name: "unbundle", icon: "group", label: "Убрать группу, вещи оставить",
      run: () => screen.tools.unbundle() } : null,
    ...leadEntries(screen, chosen),
    { name: "to_layer", icon: "layers", label: "На слой…", run: () => openMenu(screen.propertyNode.hidden ? menuOf(screen)
      : screen.propertyNode, layerEntries(screen, chosen)) },
    ...screen.tools.intoKinds().map(type => ({ name: `into_${type}`, icon: type, label: INTO[type],
      run: () => screen.tools.turnInto(type) })),
    { name: "reset", icon: "eraser", label: "Очистить выбранное для нового раза", run: () => openReset(screen) },
    ] : []),
  ],
  openLink: (screen, object) => object.type === "synced" && openSynced(screen, object),
  boardMenu: screen => [
    { name: "commands", icon: "search", label: "Команды: всё по имени", hint: "/", run: () => openCommands(screen) },
    mayFill() ? { name: "full", icon: "fit", label: "Во весь экран", hint: "Alt F", run: turnFull } : null,
    { name: "bars", icon: "hidden", label: "Убрать полосы", hint: "Alt U", run: () => turnBars(screen) },
    screen.store.canEdit ? { name: "own_bar", icon: "rows", label: "Инструменты на панели", run: () => openOwnBar(screen) } : null,
    screen.store.canEdit && screen.tools.allLocked.length
      ? { name: "unlock_all", icon: "unlock", label: `Снять все замки: ${screen.tools.allLocked.length}`,
      run: () => screen.tools.unlockAll() } : null,
    screen.store.canEdit || layersOf(screen.store.objects).length > 1
      ? { name: "layers", icon: "layers", label: "Слои", run: () => screen.side.open("layers") } : null,
    screen.store.canEdit ? { name: "ground", icon: "ground", label: "Цвет доски", run: () => openGround(screen, menuOf(screen)) } : null,
    { name: "notes", icon: "notes", label: "Заметки доски", run: () => screen.side.open("notes") },
    { name: "tags", icon: "tag", label: "Метки доски", run: () => screen.side.open("tags") },
    screen.store.canEdit ? { name: "reset", icon: "eraser", label: "Очистить для нового раза", run: () => {
      screen.tools.select([]);
      openReset(screen);
    } } : null,
  ],
  dropThings: dropToNotes,
  panels: { notes: { title: "Заметки", build: notesPanel }, pictures: { title: "Картинки и GIF", build: picturesPanel },
    layers: { title: "Слои", build: layersPanel, follows: true }, tags: { title: "Метки доски", build: tagsPanel, follows: true } },
  start(screen) {
    useStore(screen.store);
    screen.store.companions.push((changes, objects) => signNotes(screen.store, changes, objects),
      (changes, objects) => screen.tools.followLayer(changes, objects), followThings);
    startRuler(screen);
    startBarDrag(screen);
    startSynced(screen);
    whenFontComes(() => screen.view.invalidate());
    return [cropPart(screen), startNotes(screen)];
  },
};
