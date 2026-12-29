// Dragging inside of a view of data: a row to another place or into another row, a card to another square, a bar along the days, an edge of
// a column, a line from bar to bar. Over the edge of the widget a row becomes a card on the board. at = [x, y] in the place's own measure.
import { cellField } from "./shared/cells.mjs";
import { dayText, NAME, readSet, setValue, whyNotUnder } from "./shared/records.mjs";
import { daysOf, spanFields } from "./shared/records_query.mjs";
import { cardsOut, placeRows, setGroup } from "./data_actions.mjs";
import { orderOption } from "./data_menus.mjs";
import { toast } from "./dom.mjs";

const EDGE_REACH = 7;
const NEST_FROM = 90;

export function beginDataDrag(place, at, { reach = EDGE_REACH } = {}) {
  const spot = place.spotAt(...at);
  if (!place.canEdit) {
    return null;
  }
  const edge = borderOf(place, at, reach);
  if (edge) {
    return dragWidth(place, edge, at);
  }
  const begin = { row: dragRow, card: dragCard, bar: dragBar, link: dragLink, rowname: dragRow, field: dragField, column: dragGroup,
    lane: dragGroup }[spot?.kind];
  return begin ? begin(place, spot, at) : null;
}

const within = ({ x, y, width, height }, [left, top]) => left >= x && top >= y && left <= x + width && top <= y + height;

// ---------------------------------------------------------------- the width of a column

export function borderOf(place, [x, y], reach = EDGE_REACH) {
  const { layout } = place;
  const heads = layout.kind === "table" ? layout.spots.filter(spot => spot.kind === "field") : [];
  return heads.find(spot => y >= spot.y && y <= spot.y + spot.height && Math.abs(x - spot.x - spot.width) <= reach
    && place.isSeen(spot, x, y)) || null;
}

function dragWidth(place, spot, [startX]) {
  const set = ([pointerX]) => ({ [cellField(spot.key, "width")]: Math.round(Math.max(60, Math.min(900, spot.width + pointerX - startX))) });
  return { cursor: "col-resize", move: point => place.store.preview([{ id: place.id, set: set(point) }]),
    finish: point => place.store.edit([{ id: place.id, set: set(point) }]), cancel: () => place.store.dropPreview() };
}

// ---------------------------------------------------------------- rows

const moving = (place, id) => (place.chosen.has(id) ? [...place.chosen] : [id]);

// Between which rows, or into which one: { target, isAfter } or { into }.
function rowUnder(place, at, ids) {
  const { layout } = place;
  const kind = layout.kind === "timeline" ? "rowname" : "row";
  const rows = layout.spots.filter(spot => spot.kind === kind);
  const spot = rows.find(entry => at[1] >= entry.y && at[1] <= entry.y + entry.height) || (at[1] > (rows.at(-1)?.y ?? Infinity)
    ? rows.at(-1) : null);
  if (!spot || ids.includes(spot.key)) {
    const group = layout.spots.find(entry => ["group", "newrow"].includes(entry.kind) && at[1] >= entry.y && at[1] <= entry.y
      + entry.height);
    return group ? { group: group.group, box: group } : null;
  }
  const line = layout.lines.find(entry => entry.kind === "record" && entry.record.id === spot.key);
  const share = (at[1] - spot.y) / spot.height;
  if (at[0] - layout.area.x > NEST_FROM && share > 0.3 && share < 0.7) {
    return { into: spot.key, box: spot, group: line.group };
  }
  return { target: spot.key, isAfter: share > 0.5, under: line.record.under || "", box: spot, group: line.group };
}

function dragRow(place, spot, at) {
  const ids = moving(place, spot.key);
  const names = ids.length === 1 ? spot.text : `Строк: ${ids.length}`;
  let drop = null;
  const { area } = place.layout;
  return {
    cursor: "grabbing",
    move: now => {
      const isOut = place.isBoard && !within(place.view, now);
      drop = isOut ? { isOut: true } : rowUnder(place, now, ids);
      const { box } = drop || {};
      place.mark({ label: isOut ? "Карточкой на доску" : drop?.into ? `Внутрь: ${box.text}` : names, at: now,
        line: box && drop.target ? { x: area.x, y: box.y + (drop.isAfter ? box.height : 0) - 1.5, width: area.width, height: 3 } : null,
        ghost: box && !drop.target ? { x: area.x, y: box.y, width: area.width, height: box.height } : null });
    },
    finish: now => {
      place.mark(null);
      if (drop) {
        dropRows(place, ids, drop, now);
      }
    },
    cancel: () => place.mark(null),

  };
}

function dropRows(place, ids, drop, now) {
  const { set, view, records, byId } = place.data;
  if (drop.isOut) {
    cardsOut(place.screen, ids, now.map(Math.round));
    return;
  }
  const field = view.groupBy && readSet(set).byKey.get(view.groupBy);
  const more = record => (field && drop.group ? setGroup(record, field, drop.group, set, groupOf(place, record.id)) : {});
  if (drop.into) {
    const why = ids.map(id => whyNotUnder(byId.get(id), byId.get(drop.into), { records, byId })).find(Boolean);
    if (why) {
      toast(why, { isBad: true });
      return;
    }
    placeRows(place.store, place.id, ids, { under: drop.into, more });
    return;
  }
  const parent = byId.get(drop.under);
  const why = parent && ids.map(id => whyNotUnder(byId.get(id), parent, { records, byId })).find(Boolean);
  if (why) {
    toast(why, { isBad: true });
    return;
  }
  placeRows(place.store, place.id, ids, { target: drop.target, isAfter: drop.isAfter, more,
    ...(drop.target ? { under: parent?.id || "" } : {}) });
}

const groupOf = (place, id) => place.layout.lines?.find(line => line.kind === "record" && line.record.id === id)?.group;

// ---------------------------------------------------------------- cards

export function squareUnder(place, at, ids = []) {
  const { spots } = place.layout;
  const square = spots.find(spot => spot.kind === "square" && within(spot, at));
  if (!square) {
    return null;
  }
  const cards = spots.filter(spot => spot.kind === "card" && !ids.includes(spot.key) && spot.column.id === square.column.id
    && spot.lane.id === square.lane.id);
  const next = cards.find(card => at[1] < card.y + card.height / 2);
  const last = cards.at(-1);
  return { square, target: next?.key || last?.key || "", isAfter: !next,
    line: { x: square.x + 8, y: (next ? next.y : last ? last.y + last.height + 4 : square.y + 8) - 3, width: square.width - 16,
      height: 3 } };
}

function dragCard(place, spot) {
  const ids = moving(place, spot.key);
  let drop = null;
  return {
    cursor: "grabbing",
    move: now => {
      const isOut = place.isBoard && !within(place.view, now);
      drop = isOut ? { isOut: true } : squareUnder(place, now, ids);
      place.mark({ label: isOut ? "Карточкой на доску" : ids.length > 1 ? `Карточек: ${ids.length}` : spot.text, at: now,
        line: drop?.line, ghost: drop?.square || null });
    },
    finish: now => {
      place.mark(null);
      if (drop?.isOut) {
        cardsOut(place.screen, ids, now.map(Math.round));
      } else if (drop) {
        const { set } = place.data;
        const { columnField, laneField } = place.layout;
        placeRows(place.store, place.id, ids, { target: drop.target, isAfter: drop.isAfter, more: record => {
          const columned = setGroup(record, columnField, drop.square.column, set, spot.column);
          return { ...columned, ...(laneField ? setGroup({ ...record, ...columned }, laneField, drop.square.lane, set, spot.lane) : {}) };
        } });
      }
    },
    cancel: () => place.mark(null),
  };
}

// ---------------------------------------------------------------- bars

function dragBar(place, spot, [startX]) {
  const { layout, data: { set } } = place;
  const fields = spanFields(place.view, set);
  const { from, until } = daysOf(spot.record, fields, set);
  const reach = Math.min(10, spot.width / 3);
  const edge = fields.start === fields.end ? "" : startX < spot.x + reach ? "start" : startX > spot.x + spot.width - reach ? "end" : "";
  const setAt = ([pointerX]) => {
    const shift = Math.round((pointerX - startX) / layout.dayWidth);
    const first = edge === "end" ? from : Math.min(from + shift, edge === "start" ? until : Infinity);
    const last = edge === "start" ? until : Math.max(until + shift, edge === "end" ? from : -Infinity);
    return { ...setValue(spot.record, fields.start, dayText(first)), ...(fields.start === fields.end ? {}
      : setValue(spot.record, fields.end, dayText(last))) };
  };
  return { cursor: edge ? "ew-resize" : "grabbing",
    move: now => {
      const cells = setAt(now);
      place.store.preview([{ id: spot.key, set: cells }]);
      const days = Object.values(cells);
      place.mark({ label: days.map(day => day.split("-").reverse().slice(0, 2).join(".")).join(" · "), at: now });
    },
    finish: now => {
      place.mark(null);
      place.store.edit([{ id: spot.key, set: setAt(now) }]);
    },
    cancel: () => {
      place.mark(null);
      place.store.dropPreview();
    } };
}

function dragLink(place, spot) {
  const start = [spot.x + spot.width / 2, spot.y + spot.height / 2];
  const under = now => place.layout.spots.find(entry => ["bar", "rowname", "line"].includes(entry.kind) && entry.key !== spot.key
    && within(entry, now));
  return { cursor: "crosshair",
    move: now => {
      const target = under(now);
      const bar = target && place.layout.spots.find(entry => entry.kind === "bar" && entry.key === target.key);
      place.mark({ wire: [start, now], ghost: bar || target || null, label: target ? `После этого: ${target.record.text || "строка"}`
        : "Ведите к полосе, которая ждёт", at: now });
    },
    finish: now => {
      place.mark(null);
      const target = under(now);
      if (target) {
        place.joinRows(spot.key, target.key);
      }
    },
    cancel: () => place.mark(null) };
}

// ---------------------------------------------------------------- the order of fields, columns and lanes

function dragField(place, spot) {
  if (spot.key === NAME) {
    return null;
  }
  const { fields } = readSet(place.data.set);
  const heads = () => place.layout.spots.filter(entry => entry.kind === "field" && entry.key !== NAME);
  let drop = null;
  return { cursor: "grabbing",
    move: now => {
      const over = heads().find(entry => now[0] >= entry.x && now[0] <= entry.x + entry.width);
      drop = over && over.key !== spot.key ? { key: over.key, isAfter: now[0] > over.x + over.width / 2 } : null;
      place.mark({ label: spot.text, at: now, line: drop && { x: over.x + (drop.isAfter ? over.width : 0) - 1.5, y: over.y, width: 3,
        height: place.layout.area.height } });
    },
    finish: () => {
      place.mark(null);
      if (drop) {
        const rest = fields.filter(field => field.key !== spot.key);
        const at = rest.findIndex(field => field.key === drop.key) + (drop.isAfter ? 1 : 0);
        const [before, after] = [rest[at - 1]?.order, rest[at]?.order];
        place.store.edit([{ id: place.data.set.id, set: { [cellField(spot.key, "order")]: before === undefined ? (after ?? 1) - 1
          : after === undefined ? before + 1 : (before + after) / 2 } }]);
      }
    },
    cancel: () => place.mark(null) };
}

function dragGroup(place, spot) {
  const isLane = spot.kind === "lane";
  const field = isLane ? place.layout.laneField : place.layout.columnField;
  const own = readSet(place.data.set).byKey.get(field.key);
  if (!own.options.some(option => option.key === (isLane ? spot.lane : spot.column).key)) {
    return null;
  }
  const [axis, size] = isLane ? ["y", "height"] : ["x", "width"];
  let drop = null;
  return { cursor: "grabbing",
    move: now => {
      const point = now[isLane ? 1 : 0];
      const over = place.layout.spots.filter(entry => entry.kind === spot.kind).find(entry => point >= entry[axis]
        && point <= entry[axis] + entry[size]);
      const key = over && (isLane ? over.lane : over.column).key;
      drop = over && over.key !== spot.key && own.options.some(option => option.key === key) ? { key, isAfter: point > over[axis]
        + over[size] / 2 }
        : null;
      const { area } = place.layout;
      const edge = drop && over[axis] + (drop.isAfter ? over[size] : 0) - 1.5;
      place.mark({ label: spot.text, at: now, line: drop && (isLane ? { x: area.x, y: edge, width: area.width, height: 3 }
        : { x: edge, y: over.y, width: 3, height: area.y + area.height - over.y }) });
    },
    finish: () => {
      place.mark(null);
      if (drop) {
        orderOption(place, own, (isLane ? spot.lane : spot.column).key, drop.key, drop.isAfter);
      }
    },
    cancel: () => place.mark(null) };
}

// Where things carried over the view would go: { groups, target, isAfter, more, box }.
export function dropFor(place, at) {
  const { layout, data: { set, view } } = place;
  if (!set) {
    return null;
  }
  if (layout.kind === "lanes") {
    const drop = squareUnder(place, at);
    return drop && { groups: place.groupsAt(drop.square), target: drop.target, isAfter: drop.isAfter, box: drop.square };
  }
  const row = rowUnder(place, at, []);
  const field = view.groupBy && readSet(set).byKey.get(view.groupBy);
  const groups = field && row?.group ? [{ field, group: row.group }] : [];
  const spans = layout.kind === "timeline" ? spanFields(view, set) : {};
  const day = spans.start && at[0] > layout.left ? Math.floor(layout.from + (at[0] - layout.xOf(layout.from)) / layout.dayWidth) : null;
  return { groups, target: row?.target || row?.into || "", isAfter: row?.isAfter ?? true, box: layout.area,
    more: day === null ? {} : { [cellField(spans.start.key, "v")]: dayText(day), ...(spans.end === spans.start ? {}
      : { [cellField(spans.end.key, "v")]: dayText(day + 4) }) } };
}
