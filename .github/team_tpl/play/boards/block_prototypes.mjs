// Block "prototypes": screens of ready parts with links, a show over the whole window, their look, sketches, earlier looks, files, and live
// pages HTML in a closed frame.
import { boundsOf } from "./shared/geometry.mjs";
import { isPlaceless, isSolid } from "./shared/objects.mjs";
import { viewOf } from "./shared/proto_devices.mjs";
import { firstScreen, followPrototypes, placeScreens, screensOf, settlePrototype } from "./shared/proto_screens.mjs";
import { prototypeOf } from "./shared/proto_skins.mjs";
import { readPicture } from "./api.mjs";
import { shareEntry } from "./doc_files.mjs";
import { iconButton, toast } from "./dom.mjs";
import { copyAddress, openFocus } from "./focus.mjs";
import { askPage, isHtmlFile, openPage, pageEntries, putHtmlFile } from "./html_frame.mjs";
import { guarded } from "./page_parts.mjs";
import { addScreen, chooseReady, copyScreen, isSketch, layOut, linkHands, mayChange, moveIt, paintLinks, removeIt, shapeIt, sketchIn,
  sketchOut } from "./proto_hands.mjs";
import { partsPanel } from "./proto_panel.mjs";
import { PrototypeShow } from "./proto_show.mjs";
import { goalPanel, lookPanel, openFiles, openVersions, partPanel, savePicture, screenPanel } from "./proto_windows.mjs";
import { BoardScreen } from "./screen.mjs";

const RESETTLE_MS = 900;
const PLUS_AWAY = 30;
const playAddress = (screen, prototype, sheet = "") => `${location.href.split("#")[0]}#/${screen.boardId}/play/${prototype}${sheet ? `/${sheet}` : ""}`;

export function play(screen, prototype, start = "") {
  if (!prototype || !screensOf(prototype, screen.store.objects).length) {
    toast("Сначала добавьте экран");
    return;
  }
  screen.tools.commitText();
  screen.protoShow?.close();
  const { store } = screen;
  const stop = new AbortController();
  const before = location.hash;
  const show = new PrototypeShow({ prototype: prototype.id, objects: () => store.objects, read: readPicture, start, onClose: () => {
    stop.abort();
    screen.protoShow = null;
    screen.stop.signal.aborted || history.replaceState(null, "", before.includes("/play/") ? `#/${screen.boardId}` : before);
  }, more: [iconButton("link", "Ссылка на просмотр", () => copyAddress(playAddress(screen, prototype.id)), { "data-action": "show-link" })] });
  screen.protoShow = show;
  store.addEventListener("objects", () => show.changed(), { signal: stop.signal });
  screen.stop.signal.addEventListener("abort", () => show.close(), { signal: stop.signal });
  show.open(document.body);
}

// ---------------------------------------------------------------- the board keeps the screens in their places

function keepPrototypes(screen) {
  const { store, view, tools } = screen;
  let timer = 0;
  const follow = (changes, objects) => {
    const more = followPrototypes(changes, objects);
    if (more.length) {
      clearTimeout(timer);
      // Two people may put screens at the same moment; when both changes are here, the places are counted once more.
      timer = setTimeout(() => {
        const late = store.canEdit && !store.draft.size ? [...store.objects.values()].filter(object => object.type === "prototype" && !object.locked)
          .flatMap(prototype => settlePrototype(prototype, store.objects)) : [];
        late.length && store.edit(late, { isUndoable: false, isStep: true });
      }, RESETTLE_MS);
    }
    return more;
  };
  store.companions.push(follow);
  view.overlays.push(context => paintLinks(context, screen));
  screen.playPrototype = (prototype, start = "") => play(screen, store.objects.get(prototype), start);
  return { close: () => clearTimeout(timer), selected: () => screen.side.kind === "protoparts" && screen.side.boardChanged(), place: () => {}, tools };
}

const openParts = screen => (screen.side.kind === "protoparts" ? screen.side.close() : screen.side.open("protoparts"));

// ---------------------------------------------------------------- a prototype under the hand

const sheetHands = {
  starter: () => ({ set: {} }),
  cursor: () => "move",
  size: object => ({ x: object.x, y: object.y, width: object.width, height: object.height }),
  pluses(tools, prototype) {
    const { zoom } = tools.view.camera;
    if (prototype.width * zoom < 160 || !mayChange(tools.store, prototype)) {
      return [];
    }
    const { screens } = placeScreens(prototype, tools.store.objects);
    const last = screens.at(-1);
    const [x, y] = last ? [last.x + last.screen.width, last.y + last.screen.height / 2] : [prototype.x + prototype.width / 2, prototype.y + prototype.height];
    return [{ x, y, ...(last ? { shiftX: PLUS_AWAY } : { shiftY: PLUS_AWAY }), label: "Ещё экран", run: () => {
      const [left, top] = tools.view.toScreen(x, y);
      chooseReady({ x: left, y: top }, prototype, ready => addScreen(tools.screen, prototype, { ready, ...sameDevice(last?.screen) }));
    } }];
  },
  buttons: (bar, prototype) => {
    const { screen } = bar;
    const may = mayChange(screen.store, prototype);
    const adder = may ? bar.button("screen-add", "Добавить экран", () => chooseReady(adder, prototype, ready => addScreen(screen, prototype, { ready,
      ...sameDevice(screensOf(prototype, screen.store.objects).at(-1)) }))) : null;
    return [bar.button("play", "Смотреть", () => play(screen, prototype)), adder,
      may ? bar.button("protoparts", "Части экранов", () => openParts(screen)) : null,
      may ? bar.panelButton("protolook", "Вид всех экранов", () => lookPanel(screen, prototype.id)) : null].filter(Boolean);
  },
};
// The next screen is for the same device as the one before it.
const sameDevice = sheet => (sheet ? { device: sheet.device, turned: !!sheet.isTurned } : {});

const sheetOnly = {
  // The width is that of the device; a screen is only made longer or shorter.
  size: (object, set) => ({ x: object.x, y: object.y, width: object.width, height: Math.max(viewOf(object).height, set.height || object.height) }),
};

function prototypeMenu(screen, prototype) {
  const { store } = screen;
  const may = mayChange(store, prototype);
  return [
    { name: "protoplay", icon: "play", label: "Смотреть", run: () => play(screen, prototype) },
    { name: "protoopen", icon: "fit", label: "Открыть во весь экран", run: () => openFocus(screen, prototype.id) },
    { name: "protolink", icon: "link", label: "Ссылка на просмотр", run: () => copyAddress(playAddress(screen, prototype.id)) },
    shareEntry(screen, prototype),
    may ? { name: "protofree", icon: prototype.isFree ? "" : "check", label: "Экраны стоят по порядку", run: () => layOut(screen, prototype,
      { isFree: !prototype.isFree }) } : null,
    may && !prototype.isFree ? { name: "protoorder", icon: "swap", label: "Расставить по переходам", run: () => layOut(screen, prototype, { byLinks: true }) } : null,
    may ? { name: "protolines", icon: prototype.hidesLinks ? "" : "check", label: "Показывать линии переходов", run: () => store.edit([{ id: prototype.id,
      set: { hidesLinks: prototype.hidesLinks ? null : true } }]) } : null,
    may ? { name: "protosketch", icon: "pen", label: "Сделать набросок из фигур", run: () => sketchOut(screen, prototype) } : null,
    { name: "protofiles", icon: "export", label: "Скачать: HTML, картинки, PDF", run: () => openFiles(screen, prototype) },
    { name: "protoversions", icon: "history", label: "Прежние виды", run: guarded(() => openVersions(screen, prototype.id)) },
  ].filter(Boolean);
}

function screenMenu(screen, sheet) {
  const { store } = screen;
  const prototype = store.objects.get(sheet.frame);
  if (prototype?.type !== "prototype") {
    return [];
  }
  const screens = screensOf(prototype, store.objects);
  const index = screens.findIndex(entry => entry.id === sheet.id);
  const may = mayChange(store, prototype);
  const isFirst = firstScreen(prototype, store.objects)?.id === sheet.id;
  return [
    { name: "screenplay", icon: "play", label: "Смотреть с этого экрана", run: () => play(screen, prototype, sheet.id) },
    may && !isFirst ? { name: "screenstart", icon: "flag", label: "Начинать просмотр отсюда", run: () => store.edit([{ id: prototype.id,
      set: { startScreen: sheet.id } }]) } : null,
    may ? { name: "screencopy", icon: "copy", label: "Ещё один такой же экран", run: () => copyScreen(screen, sheet) } : null,
    may ? { name: "screenturn", icon: "swap", label: "Повернуть экран", run: () => shapeIt(screen, sheet, { turned: !sheet.isTurned }) } : null,
    may && index > 0 && !prototype.isFree ? { name: "screenback", icon: "back", label: "Передвинуть раньше", run: () => moveIt(screen, sheet,
      index > 1 ? screens[index - 2] : "start") } : null,
    may && index < screens.length - 1 && !prototype.isFree ? { name: "screennext", icon: "next", label: "Передвинуть позже", run: () => moveIt(screen, sheet,
      screens[index + 1]) } : null,
    { name: "screenpng", icon: "export", label: "Скачать экран картинкой", run: guarded(() => savePicture(screen, sheet)) },
    may ? { name: "screenremove", icon: "trash", label: "Убрать экран", isBad: true, run: () => removeIt(screen, sheet) } : null,
  ].filter(Boolean);
}

function objectMenu(screen, chosen) {
  const [first] = chosen;
  if (chosen.length === 1 && first.type === "prototype") {
    return prototypeMenu(screen, first);
  }
  if (chosen.length === 1 && first.type === "screen") {
    return screenMenu(screen, first);
  }
  return [...pageEntries(screen, chosen), screen.store.canEdit && isSketch(chosen, screen.store.objects) ? { name: "sketch-in", icon: "prototype",
    label: "Сделать прототипом", run: () => sketchIn(screen, chosen) } : null].filter(Boolean);
}

function properties(bar, chosen) {
  const [first] = chosen;
  const { screen } = bar;
  if (chosen.length !== 1) {
    return [];
  }
  if (first.type === "part") {
    const prototype = prototypeOf(first, screen.store.objects);
    return [bar.panelButton("protogoal", "Куда ведёт", () => goalPanel(screen, first.id)),
      bar.panelButton("protoset", "Настроить часть", () => partPanel(screen, first.id)),
      bar.button("protoparts", "Части экранов", () => openParts(screen)),
      prototype ? bar.button("play", "Смотреть", () => play(screen, prototype, first.frame)) : null].filter(Boolean);
  }
  if (first.type === "screen") {
    return [bar.panelButton("device", "Устройство, поворот, высота", () => screenPanel(screen, first.id)),
      bar.button("protoparts", "Части экранов", () => openParts(screen)),
      bar.button("play", "Смотреть отсюда", () => play(screen, screen.store.objects.get(first.frame), first.id))];
  }
  return [];
}

// ---------------------------------------------------------------- on the whole screen: the board with nothing but this prototype

function prototypeFocus(host) {
  const { screen, store, id } = host;
  const { view, tools } = screen;
  const before = view.camera;
  // What is put beside the screens here belongs to the prototype, otherwise it would be gone from sight at once.
  const keep = (changes, objects) => changes.filter(({ id: thing, set }) => set.type && !set.frame && !set.deleted && !objects.has(thing)
    && !["screen", "prototype", "comment", "connector"].includes(set.type) && isSolid(set) && !isPlaceless(set))
    .map(change => ({ id: change.id, set: { frame: id } }));
  store.companions.push(keep);
  tools.select([]);
  view.showOnly(id);
  const fit = () => view.flyTo(view.cameraFor(boundsOf(host.object), { margin: view.width < 700 ? 16 : 40, largest: 1 }));
  fit();
  host.tools.append(iconButton("play", "Смотреть", () => play(screen, host.object), { "data-action": "focus-play" }));
  if (mayChange(store, host.object)) {
    const adder = iconButton("screen-add", "Добавить экран", () => chooseReady(adder, host.object, ready => addScreen(screen, host.object, { ready,
      ...sameDevice(screensOf(host.object, store.objects).at(-1)) })), { "data-action": "focus-screen" });
    host.tools.append(adder, iconButton("protoparts", "Части экранов", () => openParts(screen), { "data-action": "focus-parts" }),
      iconButton("undo", "Отменить своё (Ctrl+Z)", () => store.undo(), { "data-action": "focus-undo" }));
  }
  return {
    isBoard: true,
    isBusy: () => tools.selected.length > 0 || !!tools.editing || !["select", "hand"].includes(tools.tool) || !!screen.protoShow,
    menu: () => [...prototypeMenu(screen, host.object).filter(entry => entry.name !== "protoopen"), { name: "proto-fit", icon: "fit",
      label: "Показать все экраны", run: fit }],
    close() {
      store.companions.splice(store.companions.indexOf(keep), 1);
      view.showOnly("");
      if (!screen.stop.signal.aborted) {
        view.flyTo(before);
      }
    },
  };
}

export const prototypesBlock = {
  name: "prototypes",
  icons: {
    "screen-add": "M7 3h10v18h-10zM12 9v6M9 12h6",
    protoparts: "M4 4h7v5H4zM13 4h7v9h-7zM4 11h7v9H4zM13 15h7v5h-7z",
    protolook: "M12 3a9 9 0 1 0 0 18c2 0 1.500-2 .800-3c-.800-1.500.500-2.500 2-2.500h2.200a4 4 0 0 0 4-4c0-4.700-4-8.500-9-8.500M7.500 11v.010M11 7.500v.010M15.500 8.500v.010",
    protogoal: "M4 12h13M12 6.500l5.500 5.500l-5.500 5.500M20.500 5v14",
    protoset: "M4 7h9M17 7h3M4 17h3M11 17h9M13 4.500v5M9 14.500v5",
    device: "M8 3h8v18h-8zM11 18h2",
    htmlpage: "M3 5h18v14H3zM3 9h18M9 12.500l-2 2l2 2M15 12.500l2 2l-2 2",
  },
  widgets: { prototype: sheetHands, screen: sheetOnly },
  handles: linkHands,
  focus: { prototype: { build: prototypeFocus } },
  panels: { protoparts: { title: "Части экранов", build: partsPanel } },
  insert: screen => [["Документы", [{ name: "htmlpage", label: "Живая страница HTML", run: () => askPage(screen) }]]],
  objectMenu,
  properties,
  openLink(screen, object) {
    if (object.type !== "page") {
      return false;
    }
    openPage(screen, object);
    return true;
  },
  takeFile(screen, file, place) {
    if (!isHtmlFile(file)) {
      return false;
    }
    putHtmlFile(screen, file, place);
    return true;
  },
  routes: [{ pattern: /^#\/(b_[0-9a-f]{12})\/play\/(o_[0-9a-f]{12})(?:\/(o_[0-9a-f]{12}))?$/, open: async ([, board, id, start = ""], page) => {
    const screen = new BoardScreen(page.root, board, { onLost: page.showProblem, onTitle: title => {
      document.title = `${title} · Доски`;
    } });
    await page.openScreen(screen);
    const prototype = screen.store?.objects.get(id);
    if (prototype?.type === "prototype") {
      play(screen, prototype, start);
    } else if (screen.tools) {
      toast("Этого прототипа больше нет на доске");
      history.replaceState(null, "", `#/${board}`);
    }
  } }],
  startPage: () => addEventListener("lostwords", ({ detail }) => toast(detail, { isBad: true })),
  start: keepPrototypes,
};
