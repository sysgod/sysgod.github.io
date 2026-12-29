// Hands of the grid of dates: the window with its settings, one more step or lane, a sticky by a double press.
import { cellField, linesOf, paintField } from "./shared/cells.mjs";
import { createObject, isSolid, topLayer } from "./shared/objects.mjs";
import { DATE_UNITS, datesOf, layoutDates, momentOf, MOST_STEPS, moveThings, stepsOf, unitOf } from "./shared/widget_dates.mjs";
import { dayText } from "./shared/widget_timeline.mjs";
import { colorRow, title } from "./look_menus.mjs";
import { colorMenu } from "./properties_widgets.mjs";
import { element, field, formDialog, toast } from "./dom.mjs";

const PLUS_AWAY = 24;
const DAY_MS = 86400000;
const WAYS = { right: "Лёжа, слева направо", down: "Стоя, сверху вниз" };
const laneWords = object => linesOf(object, "rows").map(key => object[cellField(key, "text")] || "");
const todayText = () => dayText(Math.floor((Date.now() - new Date().getTimezoneOffset() * 60000) / DAY_MS));

// Without an object: a new grid.
export function datesForm(tools, object = null) {
  const now = object || { dateUnit: "day", start: todayText(), dateCount: 14 };
  const until = element("p", { class: "soft", role: "status" });
  const pick = (name, entries, chosen) => element("select", { name }, Object.entries(entries).map(([value, label]) =>
    element("option", { value, selected: value === chosen }, label)));
  const unit = pick("unit", DATE_UNITS, unitOf(now));
  const start = element("input", { type: "date", name: "start", required: true, value: now.start || todayText() });
  const hour = element("input", { type: "number", name: "hour", min: 0, max: 23, value: now.dateHour ?? 9, inputmode: "numeric" });
  const count = element("input", { type: "number", name: "count", min: 1, max: MOST_STEPS, required: true, value: now.dateCount || 14,
    inputmode: "numeric" });
  const hourField = field("Первый час", hour);
  const read = () => ({ dateUnit: unit.value, start: start.value || undefined, dateHour: Number(hour.value) || 0,
    dateCount: Number(count.value) || 1 });
  const tell = () => {
    hourField.hidden = unit.value !== "hour";
    const given = read();
    const last = new Date(momentOf(given, stepsOf(given).length) - 1);
    const written = last.toLocaleDateString("ru", { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" });
    until.textContent = `Последний день: ${written}`;
  };
  tell();
  formDialog(object ? "Настройки сетки дат" : "Сетка дат", [
    element("div", { class: "formpair", oninput: tell }, field("Шаг", unit), field("Сколько шагов", count)),
    element("div", { class: "formpair", oninput: tell }, field("Начало", start), hourField),
    until,
    field("Дорожки, каждая с новой строки. Можно без них", element("textarea", { name: "lanes", rows: 3, maxlength: 2000,
      placeholder: "Арт\nКод", value: object ? laneWords(object).join("\n") : "" })),
    field("Как стоит", pick("direction", WAYS, now.direction || "right")),
  ], object ? "Сохранить" : "Поставить", given => {
    const lanes = given.lanes.split("\n").map(text => text.trim()).filter(Boolean).slice(0, 30);
    const fresh = object && tools.store.objects.get(object.id);
    const set = datesOf({ unit: given.unit, start: given.start, hour: Number(given.hour) || 0, count: Number(given.count), lanes,
      direction: given.direction }, fresh || null);
    if (fresh) {
      resettle(tools, fresh, set);
    } else {
      tools.addWidget("dates", set);
    }
  });
}

function resettle(tools, object, set) {
  const { store } = tools;
  const after = { ...object, ...set };
  Object.keys(after).forEach(name => after[name] === null && delete after[name]);
  const things = [...store.objects.values()].filter(thing => thing.frame === object.id && isSolid(thing) && !thing.locked);
  const { changes, lost } = moveThings(object, after, things);
  store.edit([{ id: object.id, set }, ...changes]);
  if (lost) {
    toast(`Вне дат: ${lost}. Они стоят под сеткой`);
  }
}

function buttons(bar, object, spot) {
  const { tools, screen } = bar;
  const { theme } = screen.view;
  const edit = set => tools.editInside(object, set);
  return [
    spot ? colorMenu(bar, spot.color, [{ name: "part", label: "Цвет", run: color => edit({ [paintField(spot.key)]: color || null }) }])
      : null,
    bar.button("calendar", "Шаг, начало, дорожки", () => datesForm(tools, object)),
    bar.panelButton("edges", "Цвет шапки", () => ({ refresh }) => {
      const now = tools.store.objects.get(object.id);
      return now ? [title("Шапка с датами"), colorRow(now.color, { theme, canBeNone: true, name: "head", run: color => {
        tools.editInside(now, { color: color || null });
        refresh();
      } })] : [];
    }),
    bar.button("row", "Новая дорожка", () => edit(oneMoreLane(object))),
    spot ? bar.button("edit", "Название дорожки", () => tools.editSpot(object.id, spot)) : null,
  ];
}

const oneMoreLane = object => datesOf({ lanes: [...laneWords(object), `Дорожка ${linesOf(object, "rows").length + 1}`] }, object);

function type(tools, object, [x, y]) {
  const { field: room, steps, across, isDown } = layoutDates(object);
  if (!tools.store.canEdit || object.locked || x < room.x || y < room.y || x > room.x + room.width || y > room.y + room.height) {
    return false;
  }
  const [{ length }] = steps;
  const sticky = createObject("sticky", { color: tools.options.sticky.color });
  const step = Math.floor((isDown ? y - room.y : x - room.x) / length);
  const lane = Math.floor((isDown ? x - room.x : y - room.y) / across);
  // The sticky fits into its step; a narrow step gets a smaller one.
  const side = Math.round(Math.max(60, Math.min(sticky.width, length - 12, across - 12)));
  const middle = [(isDown ? room.y : room.x) + (step + 0.5) * length, (isDown ? room.x : room.y) + (lane + 0.5) * across];
  const [centerX, centerY] = isDown ? [...middle].reverse() : middle;
  Object.assign(sticky, { width: side, height: side, frame: object.id, x: Math.round(centerX - side / 2), y: Math.round(centerY - side / 2),
    z: topLayer(tools.store.objects.values()) + 1 });
  tools.store.add([sticky]);
  tools.select([sticky.id], { isAlone: true });
  tools.edit(sticky.id, { isNew: true });
  return true;
}

export const datesHands = {
  buttons, type,
  starter: () => ({ set: datesOf({ unit: "day", start: todayText(), count: 14, lanes: [] }) }),
  pluses(tools, object) {
    const { zoom } = tools.view.camera;
    if (object.width * zoom < 130 || object.height * zoom < 90) {
      return [];
    }
    const [right, bottom] = [object.x + object.width, object.y + object.height];
    const isDown = object.direction === "down";
    const step = () => tools.editInside(object, datesOf({ count: stepsOf(object).length + 1 }, object));
    const lane = () => tools.editInside(object, oneMoreLane(object));
    return [{ x: right, y: object.y, shiftX: PLUS_AWAY, shiftY: 22, label: isDown ? "Дорожка" : "Ещё шаг", run: isDown ? lane : step },
      { x: object.x, y: bottom, shiftX: 26, shiftY: PLUS_AWAY, label: isDown ? "Ещё шаг" : "Дорожка", run: isDown ? step : lane }];
  },
};
