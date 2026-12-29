// Hands of the cards of tasks on the board: the state by one press, every value in its place, many cards at once, stickies into cards, CSV.
import { NAME, readSet, setValue, valueOf } from "./shared/records.mjs";
import { mayBecomeRow, rowsOfTasks } from "./shared/records_make.mjs";
import { fieldOf } from "./shared/records_query.mjs";
import { TASK, TASK_SET, taskTarget } from "./shared/task_card.mjs";
import { toCsv } from "./shared/widget_table.mjs";
import { layoutOf } from "./shared/widgets.mjs";
import { element, openMenu, saveFile, toast } from "./dom.mjs";
import { newData } from "./data_actions.mjs";
import { swatchOf } from "./data_dom.mjs";
import { icon } from "./icons.mjs";
import { openRecord } from "./record_panel.mjs";
import { setTag } from "./task_tags.mjs";
import { editValue } from "./value_editors.mjs";

const CARD = { width: 300, height: 150 };

const chosenCards = new WeakMap();
const isInside = (spot, [x, y]) => x >= spot.x && x <= spot.x + spot.width && y >= spot.y && y <= spot.y + spot.height;
const spotUnder = (tools, object, world) => layoutOf(object, tools.store.objects).spots.findLast(spot => isInside(spot, world)) || null;

function rectOf(tools, { x, y, width, height }) {
  const { view } = tools;
  const [left, top] = view.toScreen(x, y);
  const box = view.canvas.getBoundingClientRect();
  return { x: box.left + left, y: box.top + top, width: width * view.camera.zoom, height: height * view.camera.zoom };
}

const anchorOf = (tools, spot) => {
  const { x, y, height } = rectOf(tools, spot);
  return { x, y: y + height };
};

// ---------------------------------------------------------------- one card

function editField(tools, object, key, spot) {
  const { store, screen } = tools;
  const target = taskTarget(object, store.objects);
  const field = target && fieldOf(target.set, key);
  if (field) {
    editValue({ screen, ids: [target.record.id], field, set: () => taskTarget(store.objects.get(object.id) || object, store.objects)?.set
      || target.set, records: () => target.records }, rectOf(tools, spot));
  }
}

function stateMenu(tools, object, spot) {
  const target = taskTarget(object, tools.store.objects);
  const { options } = readSet(target.set).byKey.get(target.statusKey);
  const field = readSet(target.set).byKey.get(target.statusKey);
  const now = valueOf(target.record, field, target.set);
  const put = key => () => tools.store.edit([{ id: target.record.id, set: setValue(target.record, field, key) }]);
  openMenu(anchorOf(tools, spot), [...options.map(option => ({ name: `state_${option.key}`, icon: option.key === now ? "check" : "",
    label: String(option.title), run: put(option.key) })), now ? { name: "state_none", icon: "close", label: "Без состояния", run: put("") }
    : null]);
}

function tap(tools, object, world) {
  const spot = spotUnder(tools, object, world);
  const wasChosen = chosenCards.get(tools) === object.id;
  chosenCards.delete(tools);
  if (spot?.kind === "open") {
    openRecord(tools.screen, object.id);
    return true;
  }
  if (!spot || !tools.store.canEdit || object.locked) {
    return false;
  }
  if (spot.kind === "status") {
    stateMenu(tools, object, spot);
    return true;
  }
  if (spot.kind === "value" && wasChosen) {
    editField(tools, object, spot.key, spot);
    return true;
  }
  return true;
}

function type(tools, object, world) {
  const spot = spotUnder(tools, object, world);
  if (spot?.kind === "status" || spot?.kind === "value") {
    return true;
  }
  if (!tools.store.canEdit || object.locked || spot?.kind !== "title") {
    openRecord(tools.screen, object.id);
    return true;
  }
  if (object.record) {
    editField(tools, object, NAME, spot);
    return true;
  }
  tools.editSpot(object.id, spot);
  return true;
}

// ---------------------------------------------------------------- many cards

const ownFields = readSet(TASK_SET).fields.filter(field => !["files", "link"].includes(field.kind));

// The value of all chosen cards. A card that shows a row takes it into the field of the same kind of its own table.
function manyField(screen, chosen, key, anchor) {
  const { store } = screen;
  const field = readSet(TASK_SET).byKey.get(key);
  const linked = chosen.filter(card => card.record);
  const plain = chosen.filter(card => !card.record);
  const apply = value => store.edit(chosen.map(card => {
    const target = taskTarget(store.objects.get(card.id) || card, store.objects);
    if (!target) {
      return null;
    }
    const own = target.isLinked ? sameField(target.set, key) : field;
    if (!own) {
      return null;
    }
    const given = own.kind === "select" && target.isLinked ? own.options.find(option => option.title === titleOf(value))?.key : value;
    return given === undefined ? null : { id: target.record.id, set: setValue(target.record, own, given) };
  }).filter(Boolean));
  const titleOf = option => readSet(TASK_SET).optionByKey.get(option)?.title;
  if (field.kind === "select") {
    openMenu(anchor, [...field.options.map(option => ({ name: `state_${option.key}`, label: String(option.title), run: () => apply(
      option.key) })), { name: "state_none", icon: "close", label: "Без состояния", run: () => apply("") }]);
    return;
  }
  // The window shows the first card; what it writes goes to every other one in the same step.
  const first = plain[0] || linked[0];
  const target = taskTarget(first, store.objects);
  const own = target.isLinked ? sameField(target.set, key) : field;
  const before = store.undoSteps.length;
  editValue({ screen, ids: chosen.filter(card => (!card.record) === !first.record && taskTarget(card, store.objects)?.set.id
    === target.set.id).map(card => taskTarget(card, store.objects).record.id), field: own, set: () => taskTarget(first, store.objects).set,
  records: () => target.records }, { ...anchor, width: 260, height: 0 }, { onDone: () => {
    const now = taskTarget(store.objects.get(first.id), store.objects);
    const others = chosen.filter(card => taskTarget(card, store.objects)?.set.id !== target.set.id);
    if (others.length && store.undoSteps.length > before) {
      const value = valueOf(now.record, own, now.set);
      store.edit(others.map(card => {
        const other = taskTarget(card, store.objects);
        const into = other && (other.isLinked ? sameField(other.set, key) : field);
        return into ? { id: other.record.id, set: setValue(other.record, into, value) } : null;
      }).filter(Boolean));
    }
  } });
}

function sameField(set, key) {
  const { fields } = readSet(set);
  const dates = fields.filter(field => field.kind === "date");
  return { [TASK.status]: fields.find(field => field.kind === "select"), [TASK.who]: fields.find(field => field.kind === "person"),
    [TASK.start]: dates.length > 1 ? dates[0] : null, [TASK.due]: dates[1] || dates[0] }[key] || null;
}

function tagsOfMany(screen, chosen, anchor) {
  const { store } = screen;
  const ids = chosen.map(card => card.id);
  const names = [...new Set([...store.objects.values()].flatMap(object => object.tags || []))].map(tag => tag.split("|"));
  const input = element("input", { type: "text", placeholder: "Новая метка и Enter", "aria-label": "Новая метка", maxlength: 40,
    onkeydown: event => {
      if (event.key === "Enter" && input.value.trim()) {
        setTag(store, ids, input.value);
        input.value = "";
        fill();
      }
    } });
  const list = element("div", { class: "datalist" });
  const fill = () => {
    const now = ids.map(id => store.objects.get(id)).filter(Boolean);
    const all = [...new Map([...names, ...now.flatMap(card => card.tags || []).map(tag => tag.split("|"))])];
    list.replaceChildren(...all.map(([name, color]) => {
      const isOn = now.every(card => (card.tags || []).some(tag => tag.split("|")[0] === name));
      return element("button", { type: "button", class: "menuitem", role: "menuitemcheckbox", "aria-checked": String(isOn),
        "data-tag": name,
        onclick: () => {
          setTag(store, ids, name, { isOff: isOn });
          fill();
        } }, isOn ? icon("check", 18) : element("i"), swatchOf(color), element("span", {}, name));
    }));
  };
  openMenu(anchor, [element("b", { class: "datatitle" }, "Метки"), input, list], { className: "datamenu" });
  fill();
  if (matchMedia("(pointer: fine)").matches) {
    input.focus({ preventScroll: true });
  }
}

export const manyEntries = (bar, chosen, anchor) => [
  ...ownFields.map(field => ({ name: `tasks_${field.key}`, icon: { cstatus: "check", cwho: "people", cstart: "calendar", cdue: "calendar"
  }[field.key], label: field.title, run: () => manyField(bar.screen, chosen, field.key, anchor()) })),
  { name: "tasks_tags", icon: "tag", label: "Метки", run: () => tagsOfMany(bar.screen, chosen, anchor()) },
];

export function saveTasks(screen, cards) {
  saveFile(screen.nameFor("csv"), new Blob([toCsv(rowsOfTasks(cards, screen.store.objects))], { type: "text/csv" }));
}

// Stickies, texts and shapes stay where they lie and become cards; their labels and colours stay with them.
export function intoCards(screen, things) {
  const { store, tools } = screen;
  store.edit(things.map(thing => {
    const [first = "", ...rest] = String(thing.text || "").split("\n");
    const made = { type: "task", text: first.slice(0, 300), width: CARD.width, height: CARD.height, ...(rest.length
      ? { body: rest.join("\n") }
      : {}), ...(["yellow", "white"].includes(thing.color) ? { color: null } : {}) };
    // Fields a card does not have (the shape, sizes of letters) go away.
    const gone = Object.keys(thing).filter(name => !KEPT.includes(name) && !(name in made)).map(name => [name, null]);
    return { id: thing.id, set: { ...Object.fromEntries(gone), ...made, x: Math.round(thing.x + (thing.width - CARD.width) / 2),
      y: Math.round(thing.y + (thing.height - CARD.height) / 2) } };
  }));
  tools.select(things.map(thing => thing.id), { isAlone: true });
  toast(things.length === 1 ? "Теперь это карточка задачи" : `Стало карточками: ${things.length}`, { action: "Вернуть",
    onAction: () => store.undo() });
}
const KEPT = ["id", "type", "x", "y", "z", "text", "body", "color", "tags", "frame", "group", "item", "author", "authorName", "created",
  "width", "height", "locked", "lockedBy", "hidden", "votes", "createdAt"];
export const mayBecomeCard = thing => ["sticky", "text", "shape"].includes(thing.type) && !thing.locked;

// ---------------------------------------------------------------- the block takes these

function placeCard(tools, [x, y]) {
  const made = tools.create("task", [x, y], {}, { isTyped: false });
  if (made) {
    const spot = layoutOf(made, tools.store.objects).spots.find(entry => entry.kind === "title");
    tools.choosePart(made.id, spot);
    tools.editSpot(made.id, spot, { isKept: true });
  }
}

export const taskTool = {
  label: "Карточка задачи (D)", key: "KeyD", place: "insert", options: {}, words: "Нажмите туда, где встанет карточка",
  begin: (tools, start) => ({ move: () => {}, finish: ({ world }) => placeCard(tools, world), click: () => placeCard(tools, start.world) }),
};

export const taskHands = {
  starter: () => ({ set: {}, typeAt: "title" }),
  tap, type,
  begin(tools, object) {
    if (tools.selection.has(object.id)) {
      chosenCards.set(tools, object.id);
    }
    return null;
  },
  cursor: (tools, object, world) => (["status", "open"].includes(spotUnder(tools, object, world)?.kind) ? "pointer" : "move"),
  size: (object, set) => ({ width: Math.max(180, Math.round(set.width)), height: Math.max(96, Math.round(set.height)) }),
  key: (tools, event, object) => (event.code === "Enter" ? () => openRecord(tools.screen, object.id) : null),
  buttons(bar, object) {
    const { screen, tools } = bar;
    const target = taskTarget(object, screen.store.objects);
    if (!target) {
      return [];
    }
    const spotOf = name => layoutOf(object, screen.store.objects).spots.find(spot => spot.kind === name) || object;
    const open = key => editField(tools, object, key, spotOf("title"));
    const keyFor = key => (target.isLinked ? sameField(target.set, key)?.key : key);
    const button = (name, label, key) => (keyFor(key) ? bar.button(name, label, () => open(keyFor(key)), { "data-action": `task-${key}` })
      : null);
    return [bar.button("fit", "Открыть карточку (Enter)", () => openRecord(screen, object.id), { "data-action": "task-open" }),
      target.statusKey ? bar.button("check", "Состояние", () => stateMenu(tools, object, spotOf("status")), { "data-action": "task-state" })
        : null,
      button("people", "Кому", TASK.who), button("calendar", "Срок", TASK.due),
      bar.button("tag", "Метки", () => tagsOfMany(screen, [object], anchorOf(tools, spotOf("title"))), { "data-action": "task-tags" })];
  },
};

export const cardsIntoData = (screen, things, kind = "table") => newData(screen, kind, { things: things.filter(mayBecomeRow) });
