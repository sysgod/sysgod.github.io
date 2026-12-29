// What a person does with one thing of a scheme besides its look: the tail of a callout, facts, the list of its lines, a shape put on a
// line, a line that ends in the middle (spec BD-03 §21).
import { factGone, FACTS, factSet, FACT_TYPES, factsOf, newFactKey } from "./shared/shape_facts.mjs";
import { insertOnLine, LINE_WAYS, linesOf } from "./shared/line_actions.mjs";
import { isCallout, tailed } from "./shared/draw_diagrams.mjs";
import { TAIL } from "./shared/kit_forms.mjs";
import { shortText, TYPE_LABEL } from "./shared/objects.mjs";
import { element, iconButton } from "./dom.mjs";
import { shapeKits } from "./look_menus.mjs";
import { button } from "./page_parts.mjs";

const TOLD = 12;

// ---------------------------------------------------------------- the tail of a callout

// Dropped on a thing it looks at this thing and follows it, dropped on an empty place it stays there.
export function calloutHandles(tools, object) {
  if (object.type !== "shape" || !isCallout(object.shape)) {
    return [];
  }
  const { store, view } = tools;
  const { tailX = object.width * TAIL[0], tailY = object.height * TAIL[1] } = tailed(object, store.objects);
  const [x, y] = view.toScreen(object.x + tailX, object.y + tailY);
  let set = {};
  return [{ x, y, isRound: true, cursor: "grab", begin: () => ({
    move: ({ world }) => {
      const target = tools.solidAt(world, object.id);
      tools.target = target?.type === "frame" ? null : target;
      set = tools.target ? { tailTo: target.id, tailX: null, tailY: null }
        : { tailTo: null, tailX: Math.round(world[0] - object.x), tailY: Math.round(world[1] - object.y) };
      store.preview([{ id: object.id, set }]);
    },
    finish: () => {
      tools.target = null;
      store.dropPreview();
      store.edit([{ id: object.id, set }]);
    },
    cancel: () => {
      tools.target = null;
      store.dropPreview();
    },
  }) }];
}

// ---------------------------------------------------------------- facts

export const mayHaveFacts = object => FACT_TYPES.includes(object.type);

export function factsTip(object) {
  const facts = mayHaveFacts(object) ? factsOf(object) : [];
  return facts.length ? [`${facts.slice(0, TOLD).map(({ name, value }) => `${name}: ${value}`).join("\n")}${facts.length > TOLD
    ? `\nи ещё ${facts.length - TOLD}` : ""}`] : [];
}

const chosenIn = side => {
  const [object] = side.screen.tools.selected;
  return side.screen.tools.selection.size === 1 ? object : null;
};

export const factsPanel = {
  title: "Сведения о предмете",
  follows: true,
  build(side) {
  const { store } = side;
  const object = chosenIn(side);
  if (!object || !mayHaveFacts(object)) {
    return [element("p", { class: "empty" }, "Выберите фигуру, картинку, таблицу, рамку или линию.")];
  }
  const facts = factsOf(object);
  const mayEdit = store.canEdit && !object.locked;
  // The list is filled a moment after this, a new pair waits for its words.
  setTimeout(() => {
    const fresh = side.newFact && side.body.querySelector(`[data-key=${side.newFact}] [data-fact=name]`);
    if (fresh) {
      side.newFact = "";
      fresh.select();
    }
  }, 30);
  const input = (key, name, value, label, longest) => element("input", { value, maxlength: longest, readonly: !mayEdit, "aria-label": label,
    "data-fact": name, onchange: event => {
      const row = event.target.closest(".factrow");
      const [first, second] = ["name", "value"].map(part => row.querySelector(`[data-fact=${part}]`).value);
      store.edit([{ id: object.id, set: first.trim() ? factSet(key, first, second) : factGone(key) }]);
    } });
  return [element("p", { class: "muted" },
    `${TYPE_LABEL[object.type]} «${shortText(object, 60)}». Сведения видно, когда мышь стоит над предметом.`),
    ...facts.map(({ key, name, value }) => element("div", { class: "factrow", "data-key": key }, input(key, "name", name, "Что",
      FACTS.name),
      input(key, "value", value, "Значение", FACTS.value), mayEdit ? iconButton("trash", "Убрать",
        () => store.edit([{ id: object.id, set: factGone(key) }]))
        : null)),
    facts.length ? null : element("p", { class: "empty" }, "Пока ничего не записано: например, владелец, адрес, версия, срок."),
    mayEdit && facts.length < FACTS.most ? button("Добавить", "fact-add", () => {
      side.newFact = newFactKey();
      store.edit([{ id: object.id, set: factSet(side.newFact, "Название", "") }]);
    }) : null].filter(Boolean);
} };

// ---------------------------------------------------------------- the lines of a thing

export const linesPanel = {
  title: "Связи предмета",
  follows: true,
  build(side) {
  const { screen, store } = side;
  const object = chosenIn(side) || store.objects.get(side.linesFrom);
  if (!object || object.type === "connector") {
    return [element("p", { class: "empty" }, "Выберите предмет, чтобы увидеть его связи.")];
  }
  side.linesFrom = object.id;
  const lines = linesOf(object, store.objects);
  const show = ({ id, other }) => {
    const line = store.objects.get(id);
    line && screen.showObject(other ? store.objects.get(other.id) : line);
    screen.tools.select([id], { isAlone: true });
  };
  return [element("p", { class: "muted" }, `«${shortText(object, 60)}»: связей ${lines.length}`),
    ...Object.entries(LINE_WAYS).map(([way, label]) => [label, lines.filter(line => line.way === way), way])
      .filter(([, list]) => list.length)
      .map(([label, list, way]) => element("section", { "data-lines": way }, element("h3", {}, `${label}: ${list.length}`),
        element("ul", { class: "rows" }, list.map(line => element("li", {},
          element("button", { type: "button", class: "row", "data-line": line.id,
          onclick: () => show(line) }, element("b", {}, line.other?.text || "ни к чему не прикреплена"), element("span", { class: "muted" },
          line.text || "без подписи")))))))];
} };

// ---------------------------------------------------------------- a line

function putOnLine(screen, line, shape, look) {
  const { store, tools } = screen;
  const { thing, changes } = insertOnLine(line, store.objects,
    { type: "shape", ...Object.fromEntries(Object.entries(look).filter(([, value]) =>
    value !== null)), shape });
  store.edit(changes);
  tools.select([thing.id], { isAlone: true });
  tools.edit(thing.id, { isNew: false });
}

export function lineButtons(bar, chosen) {
  const { screen, tools } = bar;
  if (!screen.store.canEdit || !chosen.length || !chosen.every(object => object.type === "connector" && !object.locked)) {
    return [];
  }
  const [line] = chosen;
  const isMiddle = end => chosen.every(object => object[`${end}Middle`]);
  return [
    chosen.length === 1 ? bar.panelButton("plus", "Вставить фигуру в линию", () => ({ close }) => shapeKits("", (shape, look) => {
      close();
      putOnLine(screen, screen.store.objects.get(line.id), shape, look);
    }), null) : null,
    bar.menuButton("fit", "Куда приходят концы линии",
      () => ["from", "to"].map(end => ({ name: `middle_${end}`, icon: isMiddle(end) ? "check" : "",
      label: end === "from" ? "Начало из середины предмета" : "Конец в середину предмета",
      run: () => tools.change({ [`${end}Middle`]: isMiddle(end) ? null : true, [`${end}Side`]: null }) }))),
  ];
}
