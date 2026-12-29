// Work over many things of a board at once, the same for the page and the service: clean it for the next time, rename a tag everywhere,
// turn stickies into rows of a table, branches of a mind map or cards of a kanban.
import { looseEnds } from "./geometry.mjs";
import { cellField, linesOf } from "./cells.mjs";
import { changeFor, createObject, reactorOf, topLayer, voterOf } from "./objects.mjs";
import { addNode } from "./widget_mind.mjs";
import { addCard, columnsOf, kanbanFromColumns } from "./widget_kanban.mjs";
import { addLine, TABLE_LIMITS, tableFromRows } from "./widget_table.mjs";
import { widgetChange } from "./widgets.mjs";

export const WITH_TAGS = ["sticky", "shape", "task"];
const CLEANED = ["sticky", "shape", "task", "text"];
export const RESET_PARTS = { text: "Текст", emoji: "Эмодзи и голоса", tags: "Метки", authors: "Имена авторов" };

const has = (object, test) => Object.keys(object).filter(field => test(field) && object[field] !== null);

// Things stay where they lie with their colour and size; what people have put into them goes. Written headings (texts) stay.
export function resetChanges(objects, parts) {
  const wanted = new Set(parts);
  return [...objects].filter(object => CLEANED.includes(object.type) && !object.locked).map(object => {
    const isHeading = object.type === "text";
    const set = {
      ...(wanted.has("text") && !isHeading && object.text ? { text: "" } : {}),
      ...(wanted.has("text") && !isHeading && object.looks ? { looks: null } : {}),
      ...(wanted.has("text") && object.type === "task" && object.body ? { body: null } : {}),
      ...(wanted.has("emoji") ? Object.fromEntries(has(object,
        field => !!voterOf(field) || !!reactorOf(field)).map(field => [field, null])) : {}),
      ...(wanted.has("tags") && object.tags?.length ? { tags: null } : {}),
      ...(wanted.has("authors") && object.type === "sticky" && !object.isNameless ? { isNameless: true } : {}),
    };
    return { id: object.id, set };
  }).filter(({ set }) => Object.keys(set).length);
}

// ---------------------------------------------------------------- tags

// [{ name, color, count }] by name.
export function tagsOf(objects) {
  const found = new Map();
  for (const object of objects) {
    for (const tag of object.tags || []) {
      const [name, color] = tag.split("|");
      const known = found.get(name) || { name, color, count: 0 };
      known.count += 1;
      found.set(name, known);
    }
  }
  return [...found.values()].sort((first, second) => first.name.localeCompare(second.name));
}

// A new name or colour everywhere at once; without a name the tag goes from everything. Two tags of one name become one.
export function tagChanges(objects, name, { to = name, color, isGone = false }) {
  return [...objects].filter(object => (object.tags || []).some(tag => tag.split("|")[0] === name)).map(object => {
    const next = [];
    for (const tag of object.tags) {
      const [own, shade] = tag.split("|");
      const fresh = own !== name ? tag : isGone ? "" : `${to}|${color || shade}`;
      if (fresh && !next.some(entry => entry.split("|")[0] === fresh.split("|")[0])) {
        next.push(fresh);
      }
    }
    return { id: object.id, set: { tags: next.length ? next : null } };
  });
}

// ---------------------------------------------------------------- stickies become a part of a widget

export const INTO = { mindmap: "Превратить в ветки карты", table: "Превратить в строки таблицы", kanban: "Превратить в карточки канбана" };
export const mayGoInto = object => ["sticky", "shape", "text"].includes(object.type) && !object.locked && !!object.text?.trim();

function setInto(type, target, sources) {
  let grown = target;
  const take = set => {
    grown = { ...grown, ...set };
  };
  if (type === "mindmap") {
    sources.forEach(source => take(addNode(grown, "root", source.text).set));
  } else if (type === "kanban") {
    const [{ key }] = columnsOf(grown);
    sources.forEach(source => take(addCard(grown, key, source.text, { color: source.type === "text" ? "" : source.color }).set));
  } else {
    sources.slice(0, TABLE_LIMITS.rows - linesOf(grown, "rows").length).forEach(source => {
      take(addLine(grown, "row"));
      const rows = linesOf(grown, "rows");
      take({ [cellField(rows[rows.length - 1], linesOf(grown, "columns")[0])]: source.text });
    });
  }
  return Object.fromEntries(Object.entries(grown).filter(([field, value]) => target[field] !== value));
}

// target: the widget that was chosen together with the stickies; without it a new one stands in their place. -> { id, changes }
export function intoWidget(type, chosen, objects, target = null) {
  const sources = chosen.filter(mayGoInto).sort((first, second) => first.y - second.y || first.x - second.x);
  const x = Math.min(...sources.map(source => source.x));
  const y = Math.min(...sources.map(source => source.y));
  const fresh = target ? null : createObject(type,
    { x, y, z: topLayer(objects.values()) + 1, ...(sources[0].frame ? { frame: sources[0].frame }
    : {}), ...{ mindmap: () => ({ [cellField("root", "text")]: "Тема" }), kanban: () => kanbanFromColumns([{ title: "Карточки" }]),
    table: () => tableFromRows([["Текст"]]) }[type]() });
  const widget = target || fresh;
  const set = widgetChange(widget, setInto(type, widget, sources));
  const ids = sources.map(source => source.id);
  return { id: widget.id, changes: [...looseEnds(ids, objects), ...ids.map(id => ({ id, set: { deleted: true } })),
    fresh ? changeFor({ ...fresh, ...set }) : { id: widget.id, set }] };
}
