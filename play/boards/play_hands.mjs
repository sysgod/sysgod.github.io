// Hands of the wheel of choice and of the cards with two sides. The wheel turns on every page to the place the service has drawn.
import { isBackShown } from "./shared/draw_activities.mjs";
import { liveState, setLiveState } from "./shared/live_states.mjs";
import { shuffled, turnAt, WHEEL_MS, wheelWords } from "./shared/wheel.mjs";
import { spotAt } from "./shared/widgets.mjs";
import { askSaved } from "./activity_panel.mjs";
import { colorRow, title } from "./look_menus.mjs";
import { element, field, formDialog, toast } from "./dom.mjs";

const FRESH_MS = 15000;

const repaint = ({ view }, id) => {
  view.scene.changed([id]);
  view.invalidate();
};

// Watches the board: a wheel that has been turned a moment ago turns here too; somebody has turned a card for all, my own look at it ends.
export class PlayWatch {
  constructor(screen) {
    const { store, stop: { signal } } = screen;
    Object.assign(this, { screen, turns: new Map(), sides: new Map() });
    this.look(null, true);
    store.addEventListener("objects", ({ detail }) => this.look(detail?.ids), { signal });
  }

  look(ids, isFirst = false) {
    const { objects, clockShift } = this.screen.store;
    const list = ids ? [...ids].map(id => objects.get(id)).filter(Boolean) : [...objects.values()];
    for (const object of list) {
      if (object.type === "wheel") {
        const turn = object.wheelTurn || 0;
        const before = this.turns.get(object.id);
        this.turns.set(object.id, turn);
        const isFresh = !isFirst && before !== undefined && before !== turn && Math.abs(Date.now() + clockShift - (object.wheelAt
          || 0)) < FRESH_MS;
        isFresh && this.turn(object.id, before, turn);
      } else if (object.type === "flipcard" && this.sides.get(object.id) !== !!object.isFlipped) {
        this.sides.set(object.id, !!object.isFlipped);
        setLiveState(object.id, undefined);
      }
    }
  }

  turn(id, from, to) {
    const { view, stop } = this.screen;
    if (view.reducedMotion.matches) {
      return;
    }
    const start = performance.now();
    // After a very long play the number begins again; the wheel still turns forward.
    const begin = from > to ? from - 360000 : from;
    const step = now => {
      const isOver = now - start >= WHEEL_MS || stop.signal.aborted;
      setLiveState(id, isOver ? undefined : { turn: turnAt(begin, to, now - start), isTurning: true });
      if (!stop.signal.aborted) {
        repaint(this.screen, id);
        isOver || requestAnimationFrame(step);
      }
    };
    step(start);
  }
}

// ---------------------------------------------------------------- the wheel

export function openWheelForm(screen, object = null) {
  const { tools, store } = screen;
  const lines = element("textarea", { name: "lines", rows: 8, required: true, "data-part": "wheel-words" });
  lines.value = (object?.wheelWords || ["Первый", "Второй", "Третий"]).join("\n");
  const here = () => [...new Set([store.me.name, ...store.people.map(person => person.name)].filter(Boolean))];
  formDialog(object ? "Слова на колесе" : "Колесо выбора", [
    field("Название", element("input", { name: "title", maxlength: 120, value: object?.text || "", placeholder: "Кто начинает?" })),
    field("Что на колесе, по одному в строке", lines),
    element("button", { type: "button", class: "ghost", "data-action": "wheel-people", onclick: () => {
      lines.value = here().join("\n");
    } }, "Люди, которые сейчас на доске")], object ? "Сохранить" : "Положить на доску", ({ title: name, lines: text }) => {
    const words = wheelWords(text.split("\n"));
    if (words.length < 2) {
      throw new Error("Нужно хотя бы два слова");
    }
    if (object) {
      store.edit([{ id: object.id, set: { text: name.trim(), wheelWords: words, wheelPick: null, wheelBy: null } }]);
    } else {
      tools.addWidget("wheel", { text: name.trim(), wheelWords: words });
    }
  });
}

async function spin(screen, object) {
  if (liveState(object.id)?.isTurning) {
    return;
  }
  try {
    await askSaved(screen, "wheel_spin", { object: object.id });
  } catch (error) {
    toast(error.message, { isBad: true });
  }
}

export const wheelHands = {
  tap(tools, object, world) {
    if (spotAt(object, ...world, tools.store.objects)?.kind === "spin") {
      tools.store.canEdit ? spin(tools.screen, object) : tools.emit("hint", { text: "Крутит тот, кто меняет доску" });
    }
    return true;
  },
  type: () => true,
  cursor: (tools, object, world) => (spotAt(object, ...world, tools.store.objects)?.kind === "spin" ? "pointer" : "move"),
  size: (object, set) => ({ ...set, width: Math.max(220, Math.round(set.width)), height: Math.max(300, Math.round(set.height)) }),
  buttons: (bar, object) => [bar.button("play", "Крутить", () => spin(bar.screen, object), { "data-action": "wheel-spin" }),
    bar.button("edit", "Слова на колесе", () => openWheelForm(bar.screen, object), { "data-action": "wheel-words" }),
    object.wheelPick && (object.wheelWords || []).length > 2 ? bar.button("minus", `Убрать «${object.wheelPick}» с колеса`, () => {
      const words = [...object.wheelWords];
      words.splice(words.indexOf(object.wheelPick), 1);
      bar.tools.store.edit([{ id: object.id, set: { wheelWords: words, wheelPick: null } }]);
    }, { "data-action": "wheel-drop" }) : null],
};

// ---------------------------------------------------------------- cards with two sides

export function openCardForm(screen, object = null) {
  const area = (name, value) => {
    const node = element("textarea", { name, rows: 4, maxlength: 2000 });
    node.value = value || "";
    return node;
  };
  formDialog(object ? "Две стороны карточки" : "Карточка с двумя сторонами", [field("Лицо", area("front", object?.text)),
    field("Обратная сторона",
    area("back", object?.body))], object ? "Сохранить" : "Положить на доску", ({ front, back }) => {
    if (!front.trim() && !back.trim()) {
      throw new Error("Напишите хотя бы одну сторону");
    }
    const set = { text: front.trim(), body: back.trim() };
    object ? screen.store.edit([{ id: object.id, set }]) : screen.tools.addWidget("flipcard", set);
  });
}

// Whoever changes the board turns the card for everybody; the others look at the back alone.
function turnCard(tools, object) {
  if (tools.store.canEdit && !object.locked) {
    tools.store.edit([{ id: object.id, set: { isFlipped: isBackShown(object) ? null : true } }]);
    return;
  }
  setLiveState(object.id, { isFlipped: !isBackShown(object) });
  repaint(tools.screen, object.id);
}

const sidesPanel = (bar, object) => ({ refresh }) => {
  const { store } = bar.tools;
  const now = store.objects.get(object.id) || object;
  const row = (label, name) => [title(label), colorRow(now[name], { theme: bar.screen.view.theme, name, run: color => {
    store.edit([{ id: object.id, set: { [name]: color || null } }]);
    refresh();
  } })];
  return [...row("Лицо", "color"), ...row("Обратная сторона", "backColor")];
};

export const cardHands = {
  tap(tools, object, world) {
    spotAt(object, ...world, tools.store.objects)?.kind === "turn" && turnCard(tools, object);
    return true;
  },
  type(tools, object) {
    tools.store.canEdit && !object.locked ? openCardForm(tools.screen, object) : turnCard(tools, object);
    return true;
  },
  key: (tools, event, object) => (event.code === "Enter" ? () => turnCard(tools, object) : null),
  cursor: (tools, object, world) => (spotAt(object, ...world, tools.store.objects)?.kind === "turn" ? "pointer" : "move"),
  size: (object, set) => ({ ...set, width: Math.max(120, Math.round(set.width)), height: Math.max(140, Math.round(set.height)) }),
  buttons: (bar, object) => [bar.button("swap", "Перевернуть (Enter)", () => turnCard(bar.tools, object), { "data-action": "card-turn" }),
    bar.button("edit", "Что на сторонах", () => openCardForm(bar.screen, object), { "data-action": "card-sides" }),
    bar.panelButton("painter", "Цвет сторон", () => sidesPanel(bar, object))],
};

export function cardEntries({ store }, chosen) {
  const cards = chosen.filter(object => object.type === "flipcard" && !object.locked);
  if (cards.length < 2 || !store.canEdit) {
    return [];
  }
  const all = set => () => store.edit(cards.map(({ id }) => ({ id, set })));
  return [{ name: "cards-shuffle", icon: "swap", label: "Перемешать карточки", run: () => {
    const places = shuffled(cards.map(({ x, y }) => ({ x, y })));
    store.edit(cards.map(({ id }, index) => ({ id, set: { ...places[index], isFlipped: null } })));
  } }, { name: "cards-front", icon: "eye", label: "Все лицом", run: all({ isFlipped: null }) },
  { name: "cards-back", icon: "hidden", label: "Все обратной стороной", run: all({ isFlipped: true }) }];
}
