// Block "formats": formats of a board: their list, the whole screen, states, the first view of a board (spec BD-03)
import { FORMAT_KINDS, startFrame } from "./shared/format_starts.mjs";
import { FORMAT_TYPES, isFormat } from "./shared/format_part.mjs";
import { boundsOf } from "./shared/geometry.mjs";
import { topLayer } from "./shared/objects.mjs";
import { call, isGuest } from "./api.mjs";
import { newData } from "./data_actions.mjs";
import { newDeck } from "./deck_hands.mjs";
import { confirmDialog, element, iconButton, openMenu, toast } from "./dom.mjs";
import { copyAddress, focusAddress, mayFocus, openFocus, stateEntries } from "./focus.mjs";
import { guarded } from "./page_parts.mjs";
import { schemeFocus } from "./scheme_focus.mjs";
import { BoardScreen } from "./screen.mjs";

const TILE_ICON = { doc: "doc", table: "datatable", scheme: "schemeboard", deck: "deck", prototype: "prototype" };
const isSlide = (store, object) => store.objects.get(object.frame)?.type === "deck";
const nameOf = object => object.text || FORMAT_TYPES[object.type];

// A scheme and a prototype open at once: there they are drawn.
function newFrame(screen, kind) {
  const { store, tools } = screen;
  if (!store.canEdit) {
    return;
  }
  tools.commitText();
  const [sample] = startFrame(kind);
  const [x, y] = tools.freePoint("frame", sample);
  const objects = startFrame(kind, { x: Math.round(x - sample.width / 2), y: Math.round(y - sample.height / 2),
    z: topLayer(store.objects.values()) + 1 });
  store.add(objects);
  tools.setTool("select");
  openFocus(screen, objects[0].id);
}

const MAKERS = { doc: screen => screen.tools.addWidget("doc"), table: screen => newData(screen, "table"), deck: screen => newDeck(screen),
  scheme: screen => newFrame(screen, "scheme"), prototype: screen => newFrame(screen, "prototype") };

// ---------------------------------------------------------------- what opens first

async function setFirst(screen, given, message) {
  const { format } = await call("format_start", { board: screen.boardId, ...given });
  screen.store.format = format;
  toast(message);
}

function firstEntries(screen, object) {
  const { store } = screen;
  if (!store.canEdit || isGuest() || isSlide(store, object)) {
    return [];
  }
  const isFirst = store.format?.format === object.id;
  const isOnly = isFirst && store.format.only;
  return [
    { name: "format_first", icon: isFirst ? "check" : "flag", label: isFirst ? "Доска открывается отсюда" : "Открывать доску отсюда",
      run: guarded(() => (isFirst ? setFirst(screen, { off: true }, "Доска снова открывается целиком")
        : setFirst(screen, { object: object.id, only: false }, `Доска будет открываться на «${nameOf(object)}»`))) },
    { name: "format_only", icon: isOnly ? "check" : "hidden", label: isOnly ? "Зрители видят только это" : "Зрителям показывать только это",
      run: () => (isOnly ? guarded(() => setFirst(screen, { object: object.id, only: false }, "Зрители снова видят всю доску"))()
        : confirmDialog(`Показывать зрителям только «${nameOf(object)}»?`, "Кто смотрит или комментирует, увидит только это и то, что сюда"
          + " вложено. Остальное на доске, поиск по ней, версии и копии для них закроются. Кто меняет доску, видит всё, как раньше.",
        "Показывать только это", guarded(() => setFirst(screen, { object: object.id, only: true }, "Зрители видят только это")))) },
  ];
}

const linkEntry = (screen, object) => ({ name: "format_link", icon: "link", label: "Ссылка на весь экран",
  run: () => copyAddress(focusAddress(screen.boardId, object.id)) });

function objectMenu(screen, chosen) {
  const [object] = chosen;
  const { store } = screen;
  if (chosen.length !== 1 || !isFormat(object) || !mayFocus(object)) {
    return [];
  }
  const mayState = store.canEdit && !object.locked;
  return [["frame", "doc"].includes(object.type) && !isSlide(store, object) ? { name: "schemeopen", icon: "fit",
    label: "Открыть во весь экран",
    run: () => openFocus(screen, object.id) } : null,
  { name: "format", icon: "flag", label: "Состояние, ссылка, первый вид", run: () => openMenu(middleOf(screen, object), [
    ...(mayState ? [...stateEntries(screen, object), element("hr")] : []), linkEntry(screen, object), ...firstEntries(screen, object)]) }];
}

function middleOf(screen, object) {
  const { x, y, width } = boundsOf(object);
  const [left, top] = screen.view.toScreen(x + width / 2, y);
  const box = screen.view.canvas.getBoundingClientRect();
  return { x: Math.max(box.left + 8, Math.min(box.right - 60, box.left + left)), y: Math.max(box.top + 60, Math.min(box.bottom - 60,
    box.top + top)) };
}

// A board that opens on a format: only by its own address, a link to a place on it goes to that place.
function openFirst(screen) {
  const { store, boardId } = screen;
  const { format, only } = store.format || {};
  const isOnly = !!only && ["view", "comment"].includes(store.me.level);
  if (!format || (!isOnly && location.hash !== `#/${boardId}`)) {
    return;
  }
  if (store.objects.has(format)) {
    openFocus(screen, format, { isOnly });
  } else if (isOnly) {
    screen.page.append(element("section", { class: "focus", "aria-label": "Во весь экран" }, element("div", { class: "focusbox" },
      element("div", { class: "state" }, element("h1", {}, "Здесь пока нечего смотреть"),
        element("p", {}, "Зрителям этой доски был открыт один её формат, и его убрали. Спросите того, кто дал вам ссылку."),
        isGuest() ? null : element("a", { class: "primary", href: "#/" }, "Все доски")))));
  }
}

// ---------------------------------------------------------------- the list of boards

function newBoardMenu(list, button) {
  openMenu(button, Object.entries(FORMAT_KINDS).map(([kind, label]) => ({ name: `new_${kind}`, icon: TILE_ICON[kind], label,
    run: guarded(async () => {
      const { id, object } = await call("format_board", { kind, project: list.filter?.project || "", space: list.where?.space || "" });
      location.hash = `#/${id}/focus/${object}`;
    }) })));
}

export const formatsBlock = {
  name: "formats",
  icons: {
    schemeboard: "M4 5h6v4H4zM14 5h6v4h-6zM9 15h6v4H9zM7 9v3h10V9M12 12v3",
    prototype: "M4 4h7v14H4zM13 6h7v14h-7zM6 15h3M15 17h3M11 10h2",
    newformat: "M6 3h8l4 4v6M6 3v18h6M14 3v4h4M17 15v6M14 18h6",
  },
  focus: { frame: { build: schemeFocus } },
  insert: screen => [["Форматы", Object.entries(FORMAT_KINDS).map(([kind, label]) => ({ name: TILE_ICON[kind], label,
    run: () => MAKERS[kind](screen) }))]],
  objectMenu,
  focusMenu: host => firstEntries(host.screen, host.object),
  boardMenu: screen => {
    const first = screen.store.format && screen.store.objects.get(screen.store.format.format);
    return screen.store.canEdit && !isGuest() && screen.store.format ? [{ name: "format-off", icon: "flag", label: first
      ? `Не открывать сразу «${nameOf(first)}»` : "Открывать доску целиком", run: guarded(() => setFirst(screen, { off: true },
      "Доска снова открывается целиком")) }] : [];
  },
  listTools: list => [iconButton("newformat", "Новый документ, таблица, схема или слайды", event => newBoardMenu(list, event.currentTarget),
    { "data-action": "new-format" })],
  routes: [{ pattern: /^#\/(b_[0-9a-f]{12})\/focus\/(o_[0-9a-f]{12})$/, open: async ([, board, id], page) => {
    const screen = new BoardScreen(page.root, board, { onLost: page.showProblem, onTitle: title => {
      document.title = `${title} · Доски`;
    } });
    await page.openScreen(screen);
    if (screen.tools && !screen.focused?.isOnly && !openFocus(screen, id)) {
      toast("Этого формата больше нет на доске");
      history.replaceState(null, "", `#/${board}`);
    }
  } }],
  start(screen) {
    queueMicrotask(() => !screen.stop.signal.aborted && openFirst(screen));
    return [];
  },
};
