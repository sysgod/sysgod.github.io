// Panels of the block "canvas": corners and cuts, the words on a line, kinds of dividers, the ground of a board.
import { settingsChange, settingsOf } from "./shared/board_settings.mjs";
import { CUTS, cutPath } from "./shared/picture_cut.mjs";
import { DIVIDERS } from "./shared/kinds_canvas.mjs";
import { labelsOf } from "./shared/lines.mjs";
import { STROKES } from "./shared/objects.mjs";
import { element } from "./dom.mjs";
import { icon } from "./icons.mjs";
import { colorRow, openPanel, pick, row, title } from "./look_menus.mjs";

const SPACE = "http://www.w3.org/2000/svg";
const LARGEST_CORNER = 200;
const EDGES = [0, 1, 2, 4, 8, 16];

function face(path, more = {}) {
  const picture = document.createElementNS(SPACE, "svg");
  Object.entries({ viewBox: "0 0 30 24", width: 28, height: 24, fill: "none", stroke: "currentColor", "stroke-width": 1.8,
    "aria-hidden": "true" }).forEach(([name, value]) => picture.setAttribute(name, value));
  const line = document.createElementNS(SPACE, "path");
  Object.entries({ d: path, ...more }).forEach(([name, value]) => line.setAttribute(name, value));
  picture.append(line);
  return picture;
}

// A slider and a number that say the same.
export function numberRow(label, name, value, maximum, run) {
  const input = element("input", { type: "number", min: 0, max: maximum, value: String(value), "aria-label": label, "data-look": name,
    onchange: () => run(Math.max(0, Math.min(maximum, Math.round(Number(input.value) || 0)))) });
  const slider = element("input", { type: "range", min: 0, max: maximum, value: String(value), "aria-label": `${label}, ползунок`,
    "data-look": `${name}_range`, oninput: () => {
      input.value = slider.value;
    }, onchange: () => run(Number(slider.value)) });
  return element("label", { class: "numberrow" }, element("span", {}, label), slider, input);
}

const ROUND = ["rectangle", "rounded"];
export const hasCorners = object => (object.type === "shape" ? ROUND.includes(object.shape || "rectangle") : object.type === "picture");

// Corners by a number for boxes and pictures; for pictures also the edge and the outline they are cut to.
export function cornersPanel(bar) {
  const { tools, screen } = bar;
  const { theme } = screen.view;
  return ({ refresh }) => {
    const chosen = tools.selected.filter(hasCorners);
    const [first] = chosen;
    if (!first) {
      return [];
    }
    const change = set => {
      tools.change(set, hasCorners);
      refresh();
    };
    const usual = first.type === "shape" ? (first.shape === "rounded" ? 18 : 1) : 0;
    const arePictures = chosen.every(object => object.type === "picture");
    return [
      numberRow("Углы", "radius", first.radius ?? usual, LARGEST_CORNER,
        radius => change({ radius, ...(arePictures ? { cut: null } : {}) })),
      arePictures ? [title("Обрезать по форме"), row(pick("cut_none", "Целая", icon("picture"), !first.cut, () => change({ cut: null })),
        Object.entries(CUTS).map(([cut, label]) => pick(`cut_${cut}`, label, face(cutPath(cut, 4, 2, 22, 20)), first.cut === cut,
          () => change({ cut, radius: null })))),
      title("Граница"), row(EDGES.map(width => pick(`edge_${width}`, width ? `Граница ${width}` : "Без границы",
        width ? element("span", { class: "stroke", style: `height:${Math.min(14, width)}px` }) : icon("close"),
          (first.lineWidth || 0) === width,
        () => change({ lineWidth: width || null, ...(width ? {} : { strokeColor: null, stroke: null }) })))),
      first.lineWidth ? row(["solid", "dash", "dot"].map(kind => pick(`stroke_${kind}`, STROKES[kind],
        face("M3 12H27", { "stroke-dasharray": { solid: "", dash: "5 4", dot: "1 4" }[kind] }), (first.stroke || "solid") === kind,
        () => change({ stroke: kind === "solid" ? null : kind })))) : null,
      first.lineWidth ? colorRow(first.strokeColor, { isStrong: true, theme, canBeNone: true, name: "edge",
        run: color => change({ strokeColor: color || null }) }) : null] : null,
    ];
  };
}

// The words on a line: size, colour, along the line or level, with a plate under them or without.
export function lineWordsPanel(bar) {
  const { tools, screen } = bar;
  const { theme } = screen.view;
  return ({ refresh }) => {
    const first = tools.selected.find(object => object.type === "connector");
    if (!first) {
      return [];
    }
    const change = set => {
      tools.change(set, object => object.type === "connector");
      refresh();
    };
    const flag = (name, label, sign) => pick(name, label, icon(sign), first[name], () => change({ [name]: first[name] ? null : true }));
    return [
      row([10, 12, 14, 18, 24, 36, 48].map(size =>
        pick(`words_${size}`, `Буквы ${size}`, element("span", { class: "sizeword" }, String(size)),
        (first.textSize || labelsOf(first, [[0, 0], [1, 0]])[0]?.size) === size, () => change({ textSize: size })))),
      row(flag("bold", "Жирный", "bold"), flag("italic", "Курсив", "italic"),
        pick("level", "Ровно", icon("align_center"), !first.textAlong, () => change({ textAlong: null })),
        pick("along", "Вдоль линии", face("M3 20L27 6M9 12l9-5"), first.textAlong, () => change({ textAlong: true })),
        first.textAlong ? null : pick("isPlain", "Без плашки", icon("text"), first.isPlain,
          () => change({ isPlain: first.isPlain ? null : true }))),
      title("Цвет букв"),
      colorRow(first.textColor, { isStrong: true, theme, canBeNone: true, name: "letters",
        run: color => change({ textColor: color || null }) }),
    ];
  };
}

export const dividerRow = (current, run) => row(Object.entries(DIVIDERS).map(([kind, label]) => pick(`divider_${kind}`, label,
  element("span", { class: `dividerface is-${kind}` }), current === kind, () => run(kind))));

const WIDTHS = [1, 2, 3, 5, 8, 12];
export function dividerPanel(bar) {
  const { tools } = bar;
  return ({ refresh }) => {
    const [first] = tools.selected;
    const change = set => {
      tools.change(set, object => object.type === "divider");
      refresh();
    };
    return !first ? [] : [dividerRow(first.divider || "line", divider => change({ divider })),
      row(WIDTHS.map(width => pick(`width${width}`, `Толщина ${width}`, element("span", { class: "stroke", style: `height:${width}px` }),
        (first.lineWidth || 3) === width, () => change({ lineWidth: width }))))];
  };
}

// The colour of the board, the same for everybody on it.
export function openGround(screen, anchor) {
  const { store, view } = screen;
  openPanel(anchor, ({ refresh }) => [title("Цвет доски, его видят все"),
    colorRow(settingsOf(store.objects).color || "", { theme: view.theme, canBeNone: true, name: "ground", run: color => {
      store.edit([settingsChange(store.objects, { color: color || null })]);
      refresh();
    } })]);
}
