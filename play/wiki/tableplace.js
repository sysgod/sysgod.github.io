// A cell with a place: how it looks and the window that fills it (spec WK-03 «Карта»). A point comes from our list of cities, from typed
// numbers or a pasted map link, from a press on the map or from this device; no map service is asked.
import { formDialog, line } from "./asks.js";
import { button, icon, make, toast } from "./dom.js";
import { createMap } from "./mapview.js";
import { findPlaces, nearestCity, pointIn, readPlace, writePlace } from "./places.js";

const MAP_HEIGHT = 240;
const NEAR_KM = 40;
const WAIT_MS = 15000;

export function showPlace(cell) {
  const place = readPlace(cell);
  const title = place.latitude === null ? "Точки на карте нет"
    : `${place.latitude}, ${place.longitude}${place.isRough ? ", по городу" : ""}`;
  return [make("span", { class: "place", title }, icon("globe"), make("span", { text: place.name }))];
}

const pointText = point => `${Number(point.latitude.toFixed(5))}, ${Number(point.longitude.toFixed(5))}`;

export function editPlace(grid, row, column, cell, done) {
  const place = readPlace(cell);
  const name = make("input", { value: place.name, "aria-label": "Название или адрес", placeholder: "Офис, Лиссабон", autocomplete: "off" });
  const point = make("input", { value: place.latitude === null || place.isRough ? "" : pointText(place),
    "aria-label": "Координаты или ссылка на карту", placeholder: "38.72, -9.14" });
  const found = make("div", { class: "place-found" });
  const map = createMap({ height: MAP_HEIGHT, label: "Выбрать точку на карте", onPress: put });
  const now = () => pointIn(point.value) || (place.isRough && !point.value && name.value === place.name ? place : null);

  function show(isFollowed) {
    const chosen = pointIn(point.value) || (readPlace(name.value).latitude === null ? null : readPlace(name.value));
    map.setPins(chosen ? [{ ...chosen, title: name.value.trim() || "Здесь" }] : []);
    if (chosen && isFollowed) {
      map.goTo(chosen);
    }
  }
  function put(spot) {
    point.value = pointText(spot);
    const city = nearestCity(spot);
    if (!name.value.trim() && city.km < NEAR_KM) {
      name.value = city.name;
    }
    show(false);
  }
  function suggest() {
    const words = name.value.split(",").pop();
    const list = findPlaces(words);
    found.replaceChildren(...list.map(city => button(city.name === city.english ? city.name : `${city.name} · ${city.english}`, () => {
      const before = name.value.split(",").slice(0, -1).map(part => part.trim()).filter(Boolean);
      name.value = [...before, city.name].join(", ");
      point.value = pointText(city);
      found.replaceChildren();
      show(true);
    }, { class: "quiet small", data: { place: city.name } })));
  }
  name.addEventListener("input", () => {
    // A link pasted into the first line is a point too.
    const link = pointIn(name.value);
    if (link) {
      point.value = pointText(link);
      name.value = "";
      put(link);
      show(true);
      return;
    }
    suggest();
    show(true);
  });
  point.addEventListener("input", () => show(true));
  const here = button("Где я сейчас", () => {
    if (!navigator.geolocation) {
      toast("Это устройство не говорит, где оно");
      return;
    }
    here.disabled = true;
    navigator.geolocation.getCurrentPosition(({ coords }) => {
      here.disabled = false;
      put({ latitude: coords.latitude, longitude: coords.longitude });
      show(true);
    }, problem => {
      here.disabled = false;
      toast(problem.code === 1 ? "Браузер не разрешил узнать место. Разрешите его для этого сайта"
        : "Не получилось узнать место, попробуйте ещё раз");
    }, { timeout: WAIT_MS, maximumAge: 60000 });
  }, { class: "quiet", icon: "globe" });
  const clear = button("Очистить", event => {
    name.value = "";
    point.value = "";
    event.currentTarget.closest("form").requestSubmit();
  }, { class: "quiet", icon: "close" });
  formDialog(column.name, [line("Название или адрес", name), found, line("Координаты или ссылка на карту", point), make("div",
    { class: "date-pair" }, here, clear), map.element], "Сохранить", () => {
    if (point.value.trim() && !pointIn(point.value)) {
      throw new Error("Координаты пишутся так: 38.72, -9.14. Ещё можно вставить ссылку на точку карты");
    }
    const chosen = now() || readPlace(name.value);
    return grid.saveCell(row, column, writePlace({ name: name.value, latitude: chosen.latitude, longitude: chosen.longitude }));
  }, { onclose: done });
  show(true);
}
