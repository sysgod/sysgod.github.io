// "Экраны": ready screens for a phone, a tablet or a computer, and every piece of a screen to put one by one.
import { freePlace } from "./shared/layout.mjs";
import { boundsOf } from "./shared/geometry.mjs";
import { SHAPE_KITS, topLayer } from "./shared/objects.mjs";
import { SHAPE_FORMS } from "./shared/shapes.mjs";
import { buildScreen, DEVICES, listScreens, pieceSize } from "./shared/wireframes.mjs";
import { openPanel, title } from "./look_menus.mjs";
import { element } from "./dom.mjs";

const SPACE = "http://www.w3.org/2000/svg";
let device = "phone";

// A piece as it stands on the board, only small: the lines keep their width.
function pieceFace(name) {
  const { width, height } = pieceSize(name);
  const form = SHAPE_FORMS[name](0, 0, width, height);
  const picture = document.createElementNS(SPACE, "svg");
  const margin = Math.max(width, height) * 0.04;
  Object.entries({ viewBox: `${-margin} ${-margin} ${width + margin * 2} ${height + margin * 2}`, width: 56, height: 34,
    "aria-hidden": "true" })
    .forEach(([attribute, value]) => picture.setAttribute(attribute, value));
  for (const [path, isFilled] of [[form.path, form.isBare], [form.extra], [form.dashed], [form.marks, true]]) {
    if (path) {
      const line = document.createElementNS(SPACE, "path");
      line.setAttribute("d", path);
      line.setAttribute("vector-effect", "non-scaling-stroke");
      line.setAttribute("class", isFilled ? "filled" : "");
      picture.append(line);
    }
  }
  return picture;
}

function putScreen(screen, name) {
  const { store, view, tools } = screen;
  const made = buildScreen(name, device, { z: topLayer(store.objects.values()) + 1 });
  const place = freePlace(store.objects);
  made.forEach(object => Object.assign(object, { x: object.x + place.x, y: object.y + place.y }));
  store.add(made);
  tools.setTool("select");
  tools.select(made.map(object => object.id));
  view.flyTo(view.cameraFor(boundsOf(made[0]), { margin: view.width < 700 ? 24 : 80 }));
}

const wirePanel = screen => ({ close, refresh }) => {
  const choice = (name, isOn, label, run, more = {}) => element("button", { type: "button", class: "chip", "aria-pressed": String(isOn),
    "data-wire": name, onclick: run, ...more }, label);
  const pieces = { ...SHAPE_KITS.wireframe.shapes, ...SHAPE_KITS.wireframe_more.shapes };
  return [
    title("Готовый экран"),
    element("div", { class: "scopes" }, Object.entries(DEVICES).map(([name, { label }]) => choice(name, name === device, label, () => {
      device = name;
      refresh();
    }))),
    element("div", { class: "wirescreens" }, listScreens().map(({ name, label }) => element("button", { type: "button", "data-screen": name,
      onclick: () => {
        close();
        putScreen(screen, name);
      } }, label))),
    title("Детали"),
    element("div", { class: "wirepieces" }, Object.entries(pieces).map(([name, label]) => element("button", { type: "button",
      "data-shape": name, onclick: () => {
        close();
        screen.tools.setTool("shape", { shape: name, ...pieceSize(name) });
      } }, pieceFace(name), element("span", {}, label)))),
  ];
};

export const openWire = (screen, button) => openPanel(button, wirePanel(screen), { isBeside: true });
