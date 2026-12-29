// Block "depend": what waits for what all over the board: the meaning of a line, drafts, a window with all of them, which ones to show
// (spec BD-03)
import { circlesIn, dependenciesOf, isDependency, isLineShown, SHOWN } from "./shared/dependencies.mjs";
import { uniteBounds } from "./shared/geometry.mjs";
import { boundsForDrawing } from "./shared/svg.mjs";
import { DEPEND } from "./shared/kinds_depend.mjs";
import { createObject, topLayer } from "./shared/objects.mjs";
import { call, isGuest } from "./api.mjs";
import { element, field, openDialog, toast } from "./dom.mjs";
import { guarded } from "./page_parts.mjs";

const JOINED = ["task", "sticky", "shape", "card", "wiki", "text", "doc", "frame", "picture", "dataview"];
const mayJoin = object => JOINED.includes(object.type) && !object.locked;
const numberOf = (store, id) => {
  const object = store.objects.get(id);
  return object?.code || object?.item || store.objects.get(object?.record)?.item || "";
};

// ---------------------------------------------------------------- the meaning of a line

function lineEntries(screen, lines) {
  const { store } = screen;
  const change = set => store.edit(lines.map(line => ({ id: line.id, set })));
  const [first] = lines;
  const isSame = kind => lines.every(line => (line.depend || "") === kind);
  const isDraft = lines.every(line => line.draft);
  const all = lines.every(line => line.depend);
  const [blocker, waiting] = lines.length === 1 ? [numberOf(store, first.fromId), numberOf(store, first.toId)] : [];
  return [
    ...Object.entries(DEPEND).map(([kind, { label }]) => ({ name: `depend_${kind}`, icon: isSame(kind) ? "check" : "dependency", label,
      run: () => change({ depend: kind }) })),
    { name: "depend_off", icon: isSame("") ? "check" : "connector", label: "Просто линия", run: () => change({ depend: null,
      draft: null }) },
    ...(all ? [element("hr"), { name: "depend_draft", icon: isDraft ? "check" : "edit", label: "Черновик, пунктиром",
      run: () => change({ draft: isDraft ? null : true }) },
    { name: "depend_turn", icon: "swap", label: "Наоборот: поменять местами", run: () => store.edit(lines.map(line => ({ id: line.id,
      set: Object.fromEntries([["Id"], ["Side"], ["X"], ["Y"]].flatMap(([part]) => [[`from${part}`, line[`to${part}`] ?? null],
        [`to${part}`, line[`from${part}`] ?? null]])) }))) },
    blocker && waiting && first.depend === "blocks" && !isGuest() ? { name: "depend_tracker", icon: "task",
      label: `Записать в трекер: ${waiting} ждёт ${blocker}`, run: guarded(async () => {
        const { tracker } = await call("depend", { board: screen.boardId, from: first.fromId, to: first.toId, tracker: true });
        store.hurry();
        toast(`В трекере: ${tracker}`);
      }) } : null] : []),
  ];
}

const properties = (bar, chosen) => (chosen.length && chosen.every(object => object.type === "connector" && !object.locked)
  && bar.screen.store.canEdit ? [bar.menuButton("dependency", "Зависимость", () => lineEntries(bar.screen, bar.screen.tools.selected))]
    : []);

// Chosen things one after another, as they lie: the first holds the second, the second holds the third.
function join(screen, chosen) {
  const { store, tools } = screen;
  const list = [...chosen].sort((first, second) => (Math.abs(first.x - second.x) > first.width / 2 ? first.x - second.x
    : first.y - second.y));
  const known = new Set([...store.objects.values()].filter(isDependency).map(line => `${line.fromId} ${line.toId}`));
  const lines = list.slice(1).map((object, index) => createObject("connector", { fromId: list[index].id, toId: object.id, style: "elbow",
    toEnd: "arrow", depend: "blocks", z: topLayer(store.objects.values()) + 1 + index }))
    .filter(line => !known.has(`${line.fromId} ${line.toId}`));
  if (!lines.length) {
    toast("Эти вещи уже связаны зависимостью");
    return;
  }
  store.add(lines);
  tools.select(lines.map(line => line.id), { isAlone: true });
  toast(lines.length === 1 ? "Левая мешает правой. Смысл линии меняет кнопка «Зависимость»" : `Связано по порядку, линий: ${lines.length}`);
}

// ---------------------------------------------------------------- which lines are shown: every person for themselves

const nameOfChoice = board => `boards.depend.${board}`;

function readChoice(board) {
  try {
    return JSON.parse(localStorage.getItem(nameOfChoice(board))) || {};
  } catch {
    return {};
  }
}

class DependLines {
  constructor(screen) {
    this.screen = screen;
    this.choice = readChoice(screen.boardId);
    const { view, store, tools } = screen;
    view.hidesLine = line => !isLineShown(line, this.choice, { selection: view.selection, objects: store.objects,
      circles: this.circles });
    tools.addEventListener("selection", () => this.choice.show === "chosen" && this.redraw(), { signal: screen.stop.signal });
    this.redraw();
  }

  // Counted once for a state of the board, and only when somebody asks for the troubles.
  get circles() {
    const { objects } = this.screen.store;
    if (this.choice.show !== "problems") {
      return new Set();
    }
    if (!this.known || this.known.revision !== objects.revision) {
      this.known = { revision: objects.revision, circles: circlesIn(objects) };
    }
    return this.known.circles;
  }

  set(change) {
    Object.assign(this.choice, change);
    try {
      localStorage.setItem(nameOfChoice(this.screen.boardId), JSON.stringify(this.choice));
    } catch {
      // Private window: the choice lives until the page is closed.
    }
    this.redraw();
  }

  redraw() {
    this.screen.view.sorted = null;
    this.screen.view.invalidate();
  }
}

// ---------------------------------------------------------------- the window with all of them

function showLine(screen, entry) {
  const { tools, view, store } = screen;
  tools.select([entry.id], { isAlone: true });
  const ends = [entry.fromId, entry.toId, entry.id].map(id => store.objects.get(id)).filter(Boolean);
  view.flyTo(view.cameraFor(uniteBounds(ends.map(object => boundsForDrawing(object, store.objects)).filter(Boolean)), { margin: 60,
    largest: 1 }));
}

function openList(screen) {
  const { store } = screen;
  const lines = screen.dependLines;
  const list = element("ul", { class: "rows dependlist" });
  const count = element("p", { class: "muted", role: "status" });
  const pick = (label, name, options, value) => field(label, element("select", { name, onchange: event => {
    lines.set({ [name]: event.currentTarget.value });
    fill();
  } }, options.map(([key, words]) => element("option", { value: key, selected: key === value }, words))));
  const fill = () => {
    const all = dependenciesOf(store.objects);
    const circles = circlesIn(store.objects);
    const { selection } = screen.view;
    const shown = all.filter(entry => isLineShown(store.objects.get(entry.id), lines.choice, { selection, objects: store.objects,
      circles }));
    const troubles = all.filter(entry => entry.problem).length;
    count.textContent = `Всего ${all.length}, с проблемой ${troubles}, на доске сейчас видно ${shown.length}`;
    list.replaceChildren(...(lines.choice.show === "none" ? all : shown).map(entry => element("li", {}, element("button", { type: "button",
      class: `dependrow${entry.problem ? " is-bad" : ""}`, "data-depend": entry.id, onclick: () => {
        close();
        showLine(screen, entry);
      } }, element("span", {}, element("b", {}, entry.from), ` ${DEPEND[entry.kind].verb} `, element("b", {}, entry.to),
      entry.isDraft ? " · черновик" : ""), entry.problem ? element("small", { class: "problem" }, entry.problem) : entry.state === "done"
      ? element("small", { class: "muted" }, "Готово, больше не мешает") : null))));
  };
  const close = openDialog("Зависимости", [
    element("div", { class: "dependpicks" }, pick("Показывать на доске", "show", Object.entries(SHOWN), lines.choice.show || "all"),
      pick("Какие", "kind", [["", "Любые"], ...Object.entries(DEPEND).map(([kind, { label }]) => [kind, label])], lines.choice.kind || "")),
    count, list], { wide: true });
  fill();
}

export const dependBlock = {
  name: "depend",
  icons: { dependency: "M4 5h6v5H4zM14 14h6v5h-6zM7 10v7h5M10 15l2 2-2 2" },
  properties,
  objectMenu: (screen, chosen) => (chosen.length > 1 && chosen.length <= 20 && chosen.every(mayJoin) && screen.store.canEdit
    ? [{ name: "join_depend", icon: "dependency", label: "Связать зависимостью по порядку", run: () => join(screen, chosen) }] : []),
  boardMenu: screen => ([...screen.store.objects.values()].some(isDependency) ? [{ name: "dependencies", icon: "dependency",
    label: "Зависимости", run: () => openList(screen) }] : []),
  start(screen) {
    screen.dependLines = new DependLines(screen);
    return [];
  },
};
