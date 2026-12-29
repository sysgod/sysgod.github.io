// The view «Карта» of a table: rows as pins by a column with places (spec WK-03 «Карта»). grid is the open table (tableview.js).
import { button, make } from "./dom.js";
import { createMap } from "./mapview.js";
import { readPlace } from "./places.js";
import { groupColumn, paintClass } from "./tablebody.js";
import { rowsDialog } from "./tablechart.js";
import { rowTitle } from "./tabledata.js";

const MOST_PINS = 100;
const HEIGHT = 460;
const NAMES_SHOWN = 5;

export function drawMap(grid) {
  const { table, view, rows, memory, options } = grid;
  const column = groupColumn(table, view.place) || table.columns.find(entry => entry.type === "place" && !entry.isDeleted);
  if (!column) {
    return make("p", { class: "empty", text: "Карте нужна колонка «Место». Добавьте её: плюс справа от колонок." });
  }
  const index = table.columns.indexOf(column);
  const all = rows.map(row => ({ row, ...readPlace(row.cells[index]) }));
  const known = all.filter(place => place.latitude !== null);
  const lost = all.filter(place => place.latitude === null);
  const pins = known.slice(0, MOST_PINS).map(({ row, latitude, longitude, name }) => ({ latitude, longitude, row, place: name,
    title: rowTitle(row) || "Без названия",
    colour: paintClass(grid, row) }));
  memory.maps ||= new Map();
  const map = createMap({ height: options.room || HEIGHT, pins, start: memory.maps.get(view.name),
    onMove: look => memory.maps.set(view.name, look),
    label: `Карта: ${view.name}`, onPins: list => (list.length === 1 ? grid.openRow(list[0].row) : rowsDialog(grid, list[0].place,
      list.map(pin => pin.row), null)) });
  const names = lost.slice(0, NAMES_SHOWN).map(({ row }) => rowTitle(row) || "Без названия").join(", ");
  return make("div", { class: "table-map" }, map.element, known.length > MOST_PINS ? make("p", { class: "soft", text:
    `Показаны первые ${MOST_PINS} точек из ${known.length}. Поставьте фильтр, чтобы увидеть остальные` }) : null,
  lost.length ? make("p", { class: "soft map-lost" }, `Без точки на карте: ${names}${
    lost.length > NAMES_SHOWN ? ` и ещё ${lost.length - NAMES_SHOWN}` : ""}. `,
    button("Показать", () => rowsDialog(grid, "Без точки на карте", lost.map(place => place.row), null), { class: "quiet small" })) : null);
}
