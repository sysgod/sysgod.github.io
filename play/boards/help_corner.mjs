// The corner of help: short moving pictures of the hands, what is new, examples to touch (spec BD-03 §8b).
import { call } from "./api.mjs";
import { collect } from "./blocks.mjs";
import { element, openDialog } from "./dom.mjs";
import { button, day, guarded } from "./page_parts.mjs";
import { NEWS } from "./shared/news.mjs";
import { SHELF } from "./shared/template_shelf.mjs";

const SPACE = "http://www.w3.org/2000/svg";
const node = (tag, attributes, ...children) => {
  const made = document.createElementNS(SPACE, tag);
  Object.entries(attributes).forEach(([name, value]) => made.setAttribute(name, value));
  made.append(...children);
  return made;
};
const move = (attribute, values, more = {}) => node("animate", { attributeName: attribute, values, dur: "4s", repeatCount: "indefinite",
  ...more });
const travel = (values, more = {}) => node("animateTransform", { attributeName: "transform", type: "translate", values, dur: "4s",
  repeatCount: "indefinite", ...more });
const note = (x, y, color, ...inside) => node("rect", { x, y, width: 44, height: 44, rx: 3, fill: color }, ...inside);
const hand = values => node("path", { d: "M0 0l0 16 4-4 3 7 3-1-3-7 6 0z", fill: "#222", stroke: "#fff", "stroke-width": 1 },
  travel(values));

// What moves is drawn, not filmed: it weighs nothing, fits a dark page and stands still for whoever asked for less motion.
const TIPS = [
  { title: "Стикер", text: "Нажмите N и щёлкните по доске. Tab ставит следующий рядом.",
    draw: () => [note(30, 30, "#ffd84d", move("opacity", "0;0;1;1;1")),
    note(84, 30, "#ffd84d", move("opacity", "0;0;0;1;1")), hand("150 90;50 60;50 60;105 60;105 60")] },
  { title: "Связь", text: "Потяните за точку у края. Отпустите на пустом месте: появится следующий.",
    draw: () => [note(20, 40, "#a5d8ff"), note(136, 40, "#b2f2bb"),
    node("line", { x1: 64, y1: 62, x2: 136, y2: 62, stroke: "#4263eb", "stroke-width": 3 }, move("x2", "64;64;136;136")),
      hand("64 62;64 62;136 62;136 62")] },
  { title: "Ходить по доске", text: "Пробел и мышь двигают доску, Ctrl и колесо меняют масштаб.",
    draw: () => [node("g", {}, travel("0 0;-40 10;-40 10;0 0"), note(50, 20, "#ffc9c9"), note(110, 50, "#d0bfff")),
    hand("120 70;80 80;80 80;120 70")] },
  { title: "Много сразу", text: "Обведите рамкой с Shift. Панель сверху меняет всё выбранное.",
    draw: () => [note(40, 25, "#ffd84d"), note(100, 45, "#ffd84d"), node("rect", { x: 25, y: 12, width: 0, height: 0, fill: "#4263eb22",
    stroke: "#4263eb" }, move("width", "0;135;135;0"), move("height", "0;92;92;0")), hand("25 12;160 104;160 104;25 12")] },
  { title: "Рамки как слайды", text: "F ставит рамку. «Рамки и показ» ведёт людей по ним.",
    draw: () => [0, 1, 2].map(index => node("rect", { x: 14 + index * 60, y: 35, width: 50, height: 36, rx: 3,
    fill: "none", stroke: "#868e96", "stroke-width": 2 })).concat(node("rect",
      { x: 12, y: 33, width: 54, height: 40, rx: 4, fill: "none", stroke: "#4263eb", "stroke-width": 3 },
    move("x", "12;12;72;72;132;132", { calcMode: "discrete" }))) },
  { title: "Вместе", text: "Курсоры видны сразу. Нажмите на лицо сверху и смотрите глазами другого.",
    draw: () => [note(80, 35, "#b2f2bb"), node("circle", { r: 7, fill: "#e8590c" }, travel("20 20;70 50;60 90;20 20")),
    node("circle", { r: 7, fill: "#7048e8" }, travel("180 90;130 60;150 25;180 90"))] },
];
const EXAMPLES = ["one_page", "first_session", "economy_flow", "level_batch"];

function tip({ title, text, draw }) {
  const picture = node("svg", { viewBox: "0 0 200 120", class: "tipmovie", "aria-hidden": "true" }, ...draw());
  if (document.documentElement.dataset.motion === "less") {
    picture.setCurrentTime?.(2.4);
    picture.pauseAnimations?.();
  }
  return element("article", { class: "helptip" }, picture, element("b", {}, title), element("p", { class: "muted" }, text));
}

export function openHelpCorner({ screen = null } = {}) {
  const close = openDialog("Помощь", element("div", { class: "stack helpcorner" }, element("div", { class: "tips" }, TIPS.map(tip)),
    element("div", { class: "actions" }, screen ? button("Клавиши и жесты", "help-keys", () => {
      close();
      screen.openHelp();
    }) : null, ...collect("helpEntries", { screen, close: () => close() })),
    element("h3", {}, "Потрогать на примере"), element("div", { class: "actions" },
      EXAMPLES.map(id => button(SHELF[id].title, "help-example", guarded(async () => {
      const { id: board } = await call("gallery_use", { template: id, filled: true, title: `${SHELF[id].title}: пример` });
      close();
      location.hash = `#/${board}`;
    }), { "data-example": id }))),
    element("h3", {}, "Что нового"), element("div", { class: "stack", "data-part": "news" },
      NEWS.map(entry => element("article", { class: "newsline" }, element("b", {}, entry.title), element("p", {}, entry.text),
      element("small", { class: "muted" }, day(entry.date)))))), { wide: true });
}
