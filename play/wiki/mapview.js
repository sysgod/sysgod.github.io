// A map that moves and grows: our own outlines, city names and pins, nothing from the network (spec WK-03 «Карта»). It knows nothing of
// tables: createMap({ height, pins, start, onPins, onPress, onMove }) -> { element, look, showAll, setPins }.
import { iconButton, make } from "./dom.js";
import { draw } from "./chartdraw.js";
import { CITIES } from "./places.js";
import { followDrag } from "./tablebody.js";
import { LAKES, LAND } from "./worldmap.js";

const TILE = 256;
const ZOOM = { least: 0.4, most: 11, names: 2.6, step: 0.8 };
const HIGHEST = 82;
const MOST_NAMES = 40;
const LETTER = 7;
const PIN_NEAR = 24;
const KNOWN_FROM_AFAR = ["Москва", "Лондон", "Лиссабон", "Стамбул", "Каир", "Дели", "Пекин", "Токио", "Сидней", "Нью-Йорк", "Лос-Анджелес",
  "Мехико", "Буэнос-Айрес", "Сан-Паулу",
  "Йоханнесбург", "Найроби", "Лагос", "Дубай", "Сингапур", "Новосибирск", "Рейкьявик", "Берлин"];

// Mercator: the whole world is a square from 0 to 1.
const acrossOf = longitude => (longitude + 180) / 360;
const downOf = latitude => {
  const angle = Math.max(-HIGHEST, Math.min(HIGHEST, latitude)) * Math.PI / 180;
  return (1 - Math.log(Math.tan(angle) + 1 / Math.cos(angle)) / Math.PI) / 2;
};
const longitudeOf = across => across * 360 - 180;
const latitudeOf = down => Math.atan(Math.sinh(Math.PI * (1 - 2 * down))) * 180 / Math.PI;
const project = shape => shape.map(([longitude, latitude]) => [acrossOf(longitude), downOf(latitude)]);
const SHAPES = { land: LAND.map(project), lakes: LAKES.map(project) };
const NAMES = [...CITIES].sort((first, second) => KNOWN_FROM_AFAR.includes(second.name) - KNOWN_FROM_AFAR.includes(first.name))
  .map(city => ({ ...city, across: acrossOf(city.longitude), down: downOf(city.latitude), isKnown: KNOWN_FROM_AFAR.includes(city.name) }));

// start: { across, down, zoom } of an earlier look. pins: [{ latitude, longitude, title, value }].
export function createMap({ height, pins = [], start = null, onPins, onPress, onMove, label = "Карта" }) {
  const svg = draw("svg", { class: "map-picture", role: "group", "aria-label": label });
  const layer = make("div", { class: "map-pins" });
  const element = make("div", { class: "map-box", tabindex: "0", role: "region", "aria-label": label }, layer);
  element.prepend(svg);
  element.style.height = `${height}px`;
  let points = [];
  let look = start ? { ...start } : null;
  let size = { width: 640, height };

  const scale = () => TILE * 2 ** look.zoom;
  const placeOf = point => ({ x: size.width / 2 + (point.across - look.across) * scale(), y: size.height / 2
    + (point.down - look.down) * scale() });
  const pointAt = (x, y) => ({ across: look.across + (x - size.width / 2) / scale(), down: look.down + (y - size.height / 2) / scale() });

  function hold() {
    look.zoom = Math.max(ZOOM.least, Math.min(ZOOM.most, look.zoom));
    look.across = Math.max(0, Math.min(1, look.across));
    look.down = Math.max(downOf(HIGHEST), Math.min(downOf(-HIGHEST + 10), look.down));
  }

  // The look that holds all the points with some room around.
  function fit(list) {
    if (!list.length) {
      return { across: 0.52, down: 0.4, zoom: Math.max(ZOOM.least, Math.log2(size.width / TILE)) };
    }
    const [left, right] = [Math.min(...list.map(point => point.across)), Math.max(...list.map(point => point.across))];
    const [top, bottom] = [Math.min(...list.map(point => point.down)), Math.max(...list.map(point => point.down))];
    const room = Math.min((size.width - 120) / Math.max(right - left, 1e-6), (size.height - 90) / Math.max(bottom - top, 1e-6));
    return { across: (left + right) / 2, down: (top + bottom) / 2, zoom: Math.max(ZOOM.least, Math.min(6, Math.log2(room / TILE))) };
  }

  const pathOf = shapes => shapes.map(shape => `M${shape.map(([across, down]) => {
    const { x, y } = placeOf({ across, down });
    return `${Math.round(x * 10) / 10} ${Math.round(y * 10) / 10}`;
  }).join("L")}Z`).join("");

  function drawNames(taken) {
    const shown = [];
    for (const city of NAMES) {
      if (shown.length >= MOST_NAMES || (look.zoom < ZOOM.names && !city.isKnown)) {
        break;
      }
      const { x, y } = placeOf(city);
      const box = { left: x - 4, right: x + city.name.length * LETTER + 8, top: y - 9, bottom: y + 9 };
      const isInside = x > 4 && y > 10 && box.right < size.width && y < size.height - 10;
      if (isInside && !taken.some(other => other.left < box.right && other.right > box.left && other.top < box.bottom
        && other.bottom > box.top)) {
        taken.push(box);
        shown.push(draw("circle", { cx: x, cy: y, r: 2, class: "map-city" }), draw("text", { x: x + 6, y: y + 4, class: "map-name" },
          city.name));
      }
    }
    return shown;
  }

  function drawAll() {
    hold();
    svg.setAttribute("viewBox", `0 0 ${size.width} ${size.height}`);
    // Pins that would lie on each other stand as one with a number.
    const groups = [];
    for (const point of points) {
      const { x, y } = placeOf(point);
      const near = groups.find(group => Math.hypot(group.x - x, group.y - y) < PIN_NEAR);
      near ? near.list.push(point) : groups.push({ x, y, list: [point] });
    }
    const inside = groups.filter(pin => pin.x > -20 && pin.x < size.width + 20 && pin.y > -10 && pin.y < size.height + 30);
    const taken = inside.map(pin => ({ left: pin.x - 14, right: pin.x + 14, top: pin.y - 30, bottom: pin.y + 4 }));
    layer.replaceChildren(...inside.map(group => {
      const { x, y, list } = group;
      const [first] = list;
      const words = list.length > 1 ? `${list.length}` : first.title;
      const box = { left: x + 14, right: x + 20 + words.length * LETTER, top: y - 28, bottom: y - 6 };
      const isNamed = list.length === 1 && !taken.some(other => other.left < box.right && other.right > box.left && other.top < box.bottom
        && other.bottom > box.top);
      if (isNamed) {
        taken.push(box);
      }
      const pin = make("button", { type: "button", class: `map-pin ${list.length > 1 ? "is-many" : ""} ${first.colour || ""}`,
        title: list.map(point => point.title).slice(0, 8).join(", "),
        "aria-label": list.length > 1 ? `Здесь ${list.length}` : first.title, data: { pin: list.length > 1 ? "many" : first.title },
          onclick() {
          const spread = Math.max(...list.map(point => Math.hypot(point.across - first.across, point.down - first.down)));
          // Neighbours come apart when the map grows; the same place never does.
          if (list.length > 1 && spread * TILE * 2 ** ZOOM.most > PIN_NEAR * 2 && look.zoom < ZOOM.most - 1) {
            look = { ...fit(list), zoom: Math.min(ZOOM.most, Math.max(look.zoom + 1, Math.log2(120 / spread / TILE))) };
            moved();
          } else {
            onPins?.(list);
          }
        } }, make("i", {}, list.length > 1 ? make("b", { text: String(list.length) }) : null), isNamed ? make("span", { text: first.title })
          : null);
      pin.style.left = `${x}px`;
      pin.style.top = `${y}px`;
      return pin;
    }));
    svg.replaceChildren(draw("path", { d: pathOf(SHAPES.land), class: "map-land" }), draw("path", { d: pathOf(SHAPES.lakes),
      class: "map-water" }), ...drawNames(taken));
  }

  const moved = () => {
    drawAll();
    onMove?.({ ...look });
  };
  // The point under the pointer stays where it is while the map grows.
  const grow = (by, x = size.width / 2, y = size.height / 2) => {
    const before = pointAt(x, y);
    look.zoom = Math.max(ZOOM.least, Math.min(ZOOM.most, look.zoom + by));
    const after = pointAt(x, y);
    look.across += before.across - after.across;
    look.down += before.down - after.down;
    moved();
  };
  const spotOf = event => {
    const area = element.getBoundingClientRect();
    return { x: event.clientX - area.left, y: event.clientY - area.top };
  };

  const fingers = new Map();
  element.addEventListener("pointerdown", event => {
    if (event.target.closest("button") || event.button) {
      return;
    }
    fingers.set(event.pointerId, spotOf(event));
    let last = spotOf(event);
    let isMoved = false;
    if (fingers.size > 1) {
      return;
    }
    const drop = () => element.classList.remove("is-moving");
    followDrag(event, { onMove(move) {
      if (fingers.size > 1) {
        return;
      }
      const spot = spotOf(move);
      isMoved = true;
      element.classList.add("is-moving");
      look.across -= (spot.x - last.x) / scale();
      look.down -= (spot.y - last.y) / scale();
      last = spot;
      moved();
    }, onDrop: drop });
    if (onPress) {
      element.addEventListener("click", press => {
        const { x, y } = spotOf(press);
        if (!isMoved && !press.target.closest("button")) {
          const point = pointAt(x, y);
          onPress({ latitude: latitudeOf(point.down), longitude: longitudeOf(point.across) });
        }
      }, { once: true });
    }
  });
  // Two fingers: the distance between them is the size of the map.
  element.addEventListener("pointermove", event => {
    if (!fingers.has(event.pointerId) || fingers.size < 2) {
      return;
    }
    const gap = () => {
      const [first, second] = [...fingers.values()];
      return { long: Math.hypot(first.x - second.x, first.y - second.y), x: (first.x + second.x) / 2, y: (first.y + second.y) / 2 };
    };
    const before = gap();
    fingers.set(event.pointerId, spotOf(event));
    const after = gap();
    if (before.long && after.long) {
      grow(Math.log2(after.long / before.long), after.x, after.y);
    }
  });
  ["pointerup", "pointercancel", "pointerleave"].forEach(name => element.addEventListener(name, event => fingers.delete(event.pointerId)));
  element.addEventListener("wheel", event => {
    // Over a page the wheel scrolls the page; with Ctrl, or after a press into the map, it changes the size.
    if (event.ctrlKey || element.contains(document.activeElement)) {
      event.preventDefault();
      const { x, y } = spotOf(event);
      grow(-Math.sign(event.deltaY) * ZOOM.step / 2, x, y);
    }
  }, { passive: false });
  element.addEventListener("keydown", event => {
    const shift = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[event.key];
    if (event.target !== element) {
      return;
    }
    if (shift) {
      event.preventDefault();
      look.across += shift[0] * 80 / scale();
      look.down += shift[1] * 80 / scale();
      moved();
    } else if (["+", "=", "-"].includes(event.key)) {
      event.preventDefault();
      grow(event.key === "-" ? -ZOOM.step : ZOOM.step);
    }
  });

  function showAll() {
    look = fit(points);
    moved();
  }
  function setPins(list) {
    points = list.map(pin => ({ ...pin, across: acrossOf(pin.longitude), down: downOf(pin.latitude) }));
    if (look) {
      drawAll();
    }
  }
  element.append(make("div", { class: "map-tools" }, iconButton("plus", "Ближе", () => grow(ZOOM.step)), iconButton("minus", "Дальше",
    () => grow(-ZOOM.step)),
    iconButton("globe", "Показать все точки", showAll)));
  setPins(pins);
  new ResizeObserver(([entry]) => {
    const width = Math.round(entry.contentRect.width);
    if (width && element.isConnected) {
      size = { width, height: Math.round(entry.contentRect.height) || height };
      look ||= fit(points);
      drawAll();
    }
  }).observe(element);
  return { element, showAll, setPins, look: () => look, goTo(point, zoom = 5) {
    look = { across: acrossOf(point.longitude), down: downOf(point.latitude), zoom };
    moved();
  } };
}
