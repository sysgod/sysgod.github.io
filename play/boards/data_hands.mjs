// Hands of a view of data that lies on the board: the same presses and drags as on the whole screen (data_place.mjs, data_drag.mjs).
// The first press chooses the widget, cards, bars and handles work at once.
import { layoutOf } from "./shared/widgets.mjs";
import { FAR_ZOOM } from "./shared/draw_records.mjs";
import { nameOfRecord } from "./shared/records.mjs";
import { mayBecomeRow } from "./shared/records_make.mjs";
import { filtersOf } from "./shared/records_query.mjs";
import { placeRows, setGroup, takeThings } from "./data_actions.mjs";
import { beginDataDrag, borderOf, dropFor } from "./data_drag.mjs";
import { filterWindow, viewEntries } from "./data_menus.mjs";
import { drawMark } from "./data_focus.mjs";
import { BoardPlace } from "./data_place.mjs";
import { toast } from "./dom.mjs";
import { openFocus } from "./focus.mjs";

const FREE_DRAGS = ["row", "rowname", "card", "bar", "link"];
const isFar = tools => tools.view.camera.zoom < FAR_ZOOM;

function tap(tools, object, world) {
  const place = BoardPlace.of(tools.screen, object.id);
  const isSecond = !!place.wasChosen;
  place.wasChosen = false;
  if (isFar(tools)) {
    return true;
  }
  return place.tap(place.spotAt(...world), null, { isSecond });
}

function type(tools, object, world) {
  const place = BoardPlace.of(tools.screen, object.id);
  const spot = place.spotAt(...world);
  if (isFar(tools) || !spot || ["head", "square", "line"].includes(spot.kind)) {
    openFocus(tools.screen, object.id);
    return true;
  }
  return place.tap(spot, null);
}

function begin(tools, object, start) {
  const place = BoardPlace.of(tools.screen, object.id);
  const isChosen = tools.selection.has(object.id);
  place.wasChosen = isChosen;
  if (isFar(tools) || object.locked || !tools.store.canEdit) {
    return null;
  }
  const spot = place.spotAt(...start.world);
  const reach = 7 / tools.view.camera.zoom;
  if (!isChosen && !FREE_DRAGS.includes(spot?.kind)) {
    return null;
  }
  const action = beginDataDrag(place, start.world, { reach });
  return action && { move: ({ world }) => action.move(world), finish: ({ world }) => action.finish(world), cancel: () => action.cancel?.(),
    click: point => tools.tap(point, start) };
}

function cursor(tools, object, world) {
  const place = BoardPlace.of(tools.screen, object.id);
  if (isFar(tools)) {
    return "move";
  }
  const isChosen = tools.selection.has(object.id);
  if (isChosen && borderOf(place, world, 7 / tools.view.camera.zoom)) {
    return "col-resize";
  }
  const spot = place.spotAt(...world);
  return !spot || ["square", "line", "head"].includes(spot.kind) ? "move" : spot.kind === "link" ? "crosshair" : spot.kind === "cell"
    ? (isChosen ? "cell" : "move") : "pointer";
}

function tip(object, world, objects) {
  const spot = layoutOf(object, objects).spots.findLast(entry => world[0] >= entry.x && world[0] <= entry.x + entry.width
    && world[1] >= entry.y && world[1] <= entry.y + entry.height);
  return spot?.kind === "bar" ? nameOfRecord(spot.record) : spot?.kind === "mend" ? `${spot.text}. Нажмите, чтобы исправить` : "";
}

// Things let go over the view become rows of it, in the square, the group or on the day under the mouse.
function take(tools, object, things, world) {
  const { store, screen } = tools;
  const place = BoardPlace.of(screen, object.id);
  if (!store.canEdit || !things.length) {
    return false;
  }
  const { set, byId } = place.data;
  // A card that shows a row of this very table: the row moves to where it was let go, the card on the board goes.
  const own = things.filter(thing => thing.type === "task" && byId.has(thing.record));
  if (own.length === things.length) {
    const drop = dropFor(place, world);
    placeRows(store, object.id, own.map(card => card.record), { target: drop?.target || "", isAfter: drop?.isAfter,
      also: own.map(card => ({ id: card.id, set: { deleted: true } })), more: record => (drop?.groups || []).reduce((made, { field,
        group }) => ({ ...made, ...setGroup({ ...record, ...made }, field, group,
        set) }), {}) });
    tools.select([object.id], { isAlone: true });
    return true;
  }
  if (!set || !things.every(mayBecomeRow)) {
    if (set && things.some(mayBecomeRow)) {
      toast("Строками становятся стикеры, карточки, тексты и фигуры. Остальное осталось на доске");
    }
    return false;
  }
  const drop = dropFor(place, world) || {};
  const ids = takeThings(store, object.id, things, drop);
  tools.select([object.id], { isAlone: true });
  return ids.length > 0;
}

export const dataHands = {
  starter: () => ({ set: {} }),
  tap, type, begin, cursor, tip, take,
  size: (object, set) => ({ width: Math.max(320, Math.round(set.width)), height: Math.max(200, Math.round(set.height)) }),
  key(tools, event, object) {
    return event.code === "Enter" ? () => openFocus(tools.screen, object.id) : null;
  },
  buttons(bar, object) {
    const { screen } = bar;
    const place = BoardPlace.of(screen, object.id);
    if (place.data.isMissing) {
      return [];
    }
    const filters = filtersOf(object).length;
    return [bar.button("fit", "Открыть во весь экран (Enter)", () => openFocus(screen, object.id), { "data-action": "data-open" }),
      bar.menuButton("dataview", "Вид: таблица, канбан, лента", () => viewEntries(object.view, kind => screen.store.edit([{ id: object.id,
        set: { view: kind } }]))),
      bar.button("funnel", filters ? `Отбор: ${filters}` : "Отбор", () => filterWindow(place), { "data-action": "data-filter" }),
      bar.button("plus", "Новая строка", () => place.startRow(), { "data-action": "data-row" })];
  },
};

// What a drag shows is drawn over the board, after the widgets.
export function watchMarks(screen) {
  screen.tools.overlay = context => {
    if (screen.dataMark) {
      const { view } = screen;
      drawMark(context, screen.dataMark, view.theme, point => view.toScreen(...point), view.camera.zoom);
    }
  };
}

