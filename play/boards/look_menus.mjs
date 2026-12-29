// Panels that say how a chosen thing looks: colours, letters, lines, shapes, tags, emoji. A panel stays open and shows the new state.
import { FONTS, FRAME_SIZES, LINE_ENDS, PALETTE, STROKES } from "./shared/objects.mjs";
import { fillColor, lettersOn, strongColor } from "./shared/draw.mjs";
import { EMOJI_GROUPS, findEmoji, QUICK_EMOJI, withTone } from "./shared/emoji.mjs";
import { lineEnd } from "./shared/lines.mjs";
import { COLOR_SIGNS } from "./shared/marks.mjs";
import { SHAPE_FORMS } from "./shared/shapes.mjs";
import { FONT_STACKS } from "./shared/text.mjs";
import { WITH_TAGS } from "./shared/things.mjs";
import { STICKY_SIZES } from "./tool_look.mjs";
import { brandSwatches } from "./brand_store.mjs";
import { moreColors, rememberColor } from "./canvas_colors.mjs";
import { fontTitle, openFonts } from "./canvas_windows.mjs";
import { shapeShelf } from "./shape_shelf.mjs";
import { element, openMenu } from "./dom.mjs";
import { icon } from "./icons.mjs";
import { preferences } from "./preferences.mjs";

const SPACE = "http://www.w3.org/2000/svg";
const TEXT_SIZES = [10, 12, 14, 16, 18, 24, 32, 36, 48, 64, 72, 96, 120, 160];
const MAIN_FONTS = ["sans", "serif", "mono", "hand"];
const LINE_WIDTHS = [1, 2, 3, 5, 8, 12];
const LINE_FACES = { elbow: ["Ломаная", "M4 18V12H20V6"], curve: ["Плавная", "M4 18C4 6 20 18 20 6"], straight: ["Прямая", "M4 18L20 6"] };
const STROKE_FACES = { solid: "", dash: "5 4", dot: "0.5 4.5" };
const TAG_COLORS = ["red", "orange", "yellow", "green", "teal", "blue", "violet", "pink", "gray"];

// build({ refresh, close }) returns nodes; refresh draws the panel anew after a change.
export function openPanel(anchor, build, options = {}) {
  const box = element("div", { class: "lookpanel" });
  let shut = () => {};
  const tools = { close: () => shut(), refresh: () => {
    const { scrollTop } = box.parentElement || box;
    box.replaceChildren(...build(tools).flat(Infinity).filter(Boolean));
    if (box.parentElement) {
      box.parentElement.scrollTop = scrollTop;
    }
  } };
  tools.refresh();
  shut = openMenu(anchor, [box], options);
  return shut;
}

function drawing(paths, { box = "0 0 24 24", width = 24 } = {}) {
  const picture = document.createElementNS(SPACE, "svg");
  Object.entries({ viewBox: box, width, height: 24, fill: "none", stroke: "currentColor", "stroke-width": 1.8, "stroke-linejoin": "round",
    "stroke-linecap": "round", "aria-hidden": "true" }).forEach(([name, value]) => picture.setAttribute(name, value));
  paths.filter(([path]) => path).forEach(([path, more = {}]) => {
    const line = document.createElementNS(SPACE, "path");
    line.setAttribute("d", path);
    Object.entries(more).forEach(([name, value]) => line.setAttribute(name, value));
    picture.append(line);
  });
  return picture;
}

export function shapeFace(name) {
  const form = SHAPE_FORMS[name](2, 4, 28, 20);
  return drawing([[form.behind], [form.path], [form.extra], [form.dashed, { "stroke-dasharray": "3 2" }],
    [form.marks, { fill: "currentColor" }]], { box: "0 1 34 28", width: 30 });
}

function endFace(kind, isStart) {
  const points = isStart ? [[26, 12], [5, 12]] : [[6, 12], [27, 12]];
  const end = lineEnd(kind, points, 9);
  return drawing([[`M${points[0].join(" ")}L${points[1].join(" ")}`], [end.hollow, { fill: "var(--surface-1)" }],
    [end.fill, { fill: "currentColor" }], [end.stroke]], { box: "0 0 32 24", width: 28 });
}

export const title = text => element("h3", {}, text);
export const row = (...nodes) => element("div", { class: "lookrow" }, nodes.flat(Infinity));

export function pick(name, label, face, isOn, run) {
  return element("button", { type: "button", class: "tool", title: label, "aria-label": label, "aria-pressed": String(!!isOn),
    "data-look": name, onclick: run }, face);
}

function range(label, name, value, minimum, maximum, run) {
  const input = element("input", { type: "range", min: minimum, max: maximum, value, "aria-label": label, "data-look": name,
    onchange: () => run(Number(input.value)) });
  return element("label", { class: "lookrange" }, element("span", {}, label), input);
}

// ---------------------------------------------------------------- colours

// Own colours after the named ones: any colour of the system window, and a pipette where the browser has one.
// The sign of a colour on its swatch, the same as on the stickies.
function signFace(color) {
  const face = drawing([[COLOR_SIGNS[color].path, { fill: "currentColor", stroke: "none" }]], { box: "0 0 12 12", width: 14 });
  face.setAttribute("height", "14");
  face.style.color = lettersOn(fillColor(color));
  return face;
}

export function colorRow(chosen, { isStrong = false, theme, canBeNone = false, name = "color", isSticky = false, isCompact = false, run: take }) {
  const run = color => {
    take(color);
    rememberColor(color);
  };
  const shown = color => (isStrong ? strongColor(color, theme) : fillColor(color));
  const isOwn = !!chosen && !PALETTE[chosen];
  const signs = preferences.get("marksColors");
  const swatch = (color, label, style) => element("button", { type: "button", class: `swatch${color ? "" : " none"}`, title: label,
    "aria-label": label, "aria-pressed": String((chosen || "") === color), [`data-${name}`]: color || "none", style,
      onclick: () => run(color) }, signs && color ? signFace(color) : null);
  const own = element("input", { type: "color", value: isOwn ? chosen : "#3b82f6", "aria-label": "Свой цвет", title: "Свой цвет",
    onchange: () => run(own.value) });
  const pipette = window.EyeDropper ? element("button", { type: "button", class: "swatch pipette", title: "Взять цвет с экрана",
    "aria-label": "Взять цвет с экрана", onclick: async () => {
      try {
        run((await new window.EyeDropper().open()).sRGBHex);
      } catch {
        // Escape: nothing was taken.
      }
    } }, icon("pipette", 16)) : null;
  const usual = element("div", { class: "swatches" }, canBeNone ? swatch("", "Без цвета", "") : null,
    Object.entries(PALETTE).map(([color, { label }]) => swatch(color, label, `--swatch: ${shown(color)}`)),
    element("label", { class: `swatch own${isOwn ? " chosen" : ""}`, style: isOwn ? `--swatch: ${chosen}` : "" }, own), pipette);
  // The colours of the studio's style (block "brand") stand under the usual ones.
  const ofStudio = brandSwatches({ current: chosen, name, run });
  const more = moreColors({ current: chosen, name, isSticky, run });
  if (isCompact) {
    // Over a small screen the board matters more: the rest of the colours opens by a press.
    more.hidden = true;
    usual.append(element("button", { type: "button", class: "swatch morebutton", "aria-label": "Ещё цвета", title: "Ещё цвета", "data-look": "more_colors",
      onclick: () => {
        more.hidden = !more.hidden;
      } }, icon("plus", 18)));
  }
  return element("div", { class: "colorrows" }, usual, ofStudio, more);
}

export function colorPanel(bar, objects, isStrong) {
  const { tools, screen } = bar;
  const { theme } = screen.view;
  const ids = new Set(objects.map(object => object.id));
  const change = set => tools.change(set, object => ids.has(object.id));
  return ({ refresh, close }) => {
    const first = screen.store.objects.get(objects[0].id) || objects[0];
    const later = set => {
      change(set);
      refresh();
    };
    const hasEdge = objects.every(object => ["shape", "frame"].includes(object.type));
    const stroke = first.stroke || (first.dash ? "dash" : "solid");
    return [
      hasEdge ? title("Заливка") : null,
      colorRow(first.color, { isStrong, theme, isSticky: objects.every(object => object.type === "sticky"), run: color => {
        close();
        change({ color });
      } }),
      hasEdge ? [title("Граница"), row(Object.entries(STROKES).map(([kind, label]) => pick(`stroke_${kind}`, label,
        kind === "none" ? icon("close") : drawing([["M3 12H21", { "stroke-dasharray": STROKE_FACES[kind] }]]), stroke === kind,
        () => later({ stroke: kind === "solid" ? null : kind, dash: null })))),
      stroke === "none" ? null : row(widthPicks(first.lineWidth || 2, later)),
      stroke === "none" ? null : colorRow(first.strokeColor, { isStrong: true, theme, canBeNone: true, name: "edge",
        run: color => later({ strokeColor: color || null }) })] : null,
      range("Непрозрачность", "opacity", Math.round((first.opacity ?? 1) * 100), 10, 100,
        value => later({ opacity: value === 100 ? null : value / 100 })),
    ];
  };
}

const widthPicks = (current, run) => LINE_WIDTHS.map(width => pick(`width${width}`, `Толщина ${width}`,
  element("span", { class: "stroke", style: `height:${width}px` }), current === width, () => run({ lineWidth: width })));

// ---------------------------------------------------------------- letters

export function textPanel(bar, accepts) {
  const { tools } = bar;
  return ({ refresh }) => {
    const [first] = tools.selected.filter(accepts);
    return first ? letterRows(bar, first, set => {
      tools.change(set, accepts);
      refresh();
    }) : [];
  };
}

// first: what is seen now ({ type, bold, align, ... }); usual: what stands there when nothing is said.
export function letterRows(bar, first, change, usual = {}) {
  const { tools, screen } = bar;
  const { theme } = screen.view;
  const flag = (name, label) => pick(name, label, icon(name), first[name], () => change({ [name]: first[name] ? null : true }));
  const one = (field, usual, entries) => entries.map(([value, face, label]) => pick(`${field}_${value}`, label, icon(face),
    (first[field] || usual) === value, () => change({ [field]: value })));
  const isText = first.type === "text";
  const hasSides = !isText && !usual.isNarrow;
  const size = first.textSize || (isText ? 24 : 0);
  const step = direction => {
    const from = size || 18;
    const next = direction > 0 ? TEXT_SIZES.find(value => value > from) : [...TEXT_SIZES].reverse().find(value => value < from);
    change({ textSize: next || from });
  };
  const sizes = element("select", { "aria-label": "Размер букв", "data-look": "size", onchange: event =>
    change({ textSize: Number(event.target.value) || null }) },
  [...(isText ? [] : [0]), ...new Set([...TEXT_SIZES, ...(size ? [size] : [])].sort((before, after) => before - after))]
    .map(value => element("option", { value, selected: value === size }, value ? String(value) : "Сам")));
  const link = element("input", { type: "url", value: first.href || "", placeholder: "https://…", "aria-label": "Ссылка на тексте",
    onchange: () => {
      const address = link.value.trim();
      if (!address || /^https?:\/\/\S+$/i.test(address)) {
        change({ href: address || null });
      } else {
        tools.emit("hint", { text: "Адрес начинается с https://" });
      }
    } });
  return [
    row(pick("smaller", "Мельче", icon("minus"), false, () => step(-1)), sizes,
      pick("larger", "Крупнее", icon("plus"), false, () => step(1))),
    row(flag("bold", "Жирный"), flag("italic", "Курсив"), flag("underline", "Подчёркнутый"), flag("strike", "Зачёркнутый")),
    row(one("align", usual.align || (isText ? "left" : "center"), [["left", "align_left", "Влево"], ["center", "align_center", "По центру"],
      ["right", "align_right", "Вправо"]])),
    !hasSides ? null : row(one("valign", usual.valign || "middle", [["top", "valign_top", "Вверху"], ["middle", "valign_middle",
      "Посередине"],
      ["bottom", "valign_bottom", "Внизу"]])),
    row(one("bullets", "none", [["none", "rows", "Без списка"], ["dot", "bullets", "Список с точками"],
      ["number", "numbers", "Список с номерами"], ["check", "task", "Список дел"]])),
    row(MAIN_FONTS.map(font => pick(`font_${font}`, FONTS[font],
      element("span", { class: "fontface", style: `font-family: ${FONT_STACKS[font]}` }, "Аа"), (first.font || "sans") === font,
      () => change({ font: font === "sans" ? null : font }))),
    element("button", { type: "button", class: "ghost small", "data-look": "fonts", onclick: () => openFonts(screen, first.font || "sans",
      font => change({ font: font === "sans" ? null : font })) }, MAIN_FONTS.includes(first.font || "sans") ? "Ещё шрифты"
      : fontTitle(first.font))),
    isText ? null : [title("Цвет букв"), colorRow(first.textColor, { isStrong: true, theme, canBeNone: true, name: "letters",
      run: color => change({ textColor: color || null }) })],
    title("Маркер под текстом"),
    colorRow(first.highlight, { theme, canBeNone: true, name: "highlight", run: color => change({ highlight: color || null }) }),
    title("Ссылка"), link,
  ];
}

// ---------------------------------------------------------------- lines

export function linePanel(bar) {
  const { tools } = bar;
  return ({ refresh }) => {
    const first = tools.selected.find(object => object.type === "connector");
    if (!first) {
      return [];
    }
    const change = set => {
      tools.change(set, object => object.type === "connector");
      refresh();
    };
    const ends = (field, usual, isStart) => row(Object.entries(LINE_ENDS).map(([kind, label]) => pick(`${field}_${kind}`, label,
      endFace(kind, isStart), (first[field] || usual) === kind, () => change({ [field]: kind }))));
    const stroke = first.stroke || (first.dash ? "dash" : "solid");
    return [
      row(Object.entries(LINE_FACES).map(([style, [label, path]]) => element("button", { type: "button", class: "tool", title: label,
        "aria-label": label, "aria-pressed": String((first.style || "elbow") === style), "data-menu": style,
        onclick: () => change({ style, bends: null, fromSide: null, toSide: null, textAt: null }) }, drawing([[path]])))),
      row(Object.entries(STROKE_FACES).map(([kind, dash]) => pick(`stroke_${kind}`, STROKES[kind],
        drawing([["M3 12H21", { "stroke-dasharray": dash }]]), stroke === kind,
          () => change({ stroke: kind === "solid" ? null : kind, dash: null })))),
      row(widthPicks(first.lineWidth || 3, change)),
      title("Начало"), ends("fromEnd", "none", true), title("Конец"), ends("toEnd", "arrow", false),
      row(pick("swap", "Поменять концы местами", icon("swap"), false,
        () => change({ fromEnd: first.toEnd || "arrow", toEnd: first.fromEnd || "none" })),
      pick("jumps", "Мостики на пересечениях", drawing([["M3 14H8A4 4 0 0 1 16 14H21M12 14V21M12 3V7"]]), first.jumps,
        () => change({ jumps: first.jumps ? null : true })),
      first.bends ? pick("straighten", "Убрать изгибы", icon("undo"), false, () => {
        tools.straightenLine();
        refresh();
      }) : null),
    ];
  };
}

// ---------------------------------------------------------------- shapes, stickies

export const shapeKits = (current, run) => shapeShelf(current, run, { face: shapeFace, title });

export const stickySizes = (current, run) => row(Object.entries(STICKY_SIZES).map(([name, { label, width, height }]) => pick(`size_${name}`,
  label,
  element("i", { class: "sizeface", style: `width:${width / 13}px;height:${height / 13}px` }),
  current && current.width === width && current.height === height, () => run(name))));

export const frameSizes = (current, run) => element("div", { class: "lookrow" }, Object.entries(FRAME_SIZES)
  .filter(([size]) => size !== "free").map(([size, { label, width, height }]) => element("button", { type: "button", class: "framesize",
    "data-look": `frame_${size}`, "aria-pressed": String(current.width === width && current.height === height), onclick: () => run(size) },
  element("i", { class: "sizeface",
    style: `width:${26 * width / Math.max(width, height)}px;height:${26 * height / Math.max(width, height)}px` }),
  label)));

export function tagPanel(bar) {
  const { tools, screen } = bar;
  let color = "blue";
  return ({ refresh }) => {
    const notes = tools.selected.filter(object => WITH_TAGS.includes(object.type));
    const known = [...new Set([...screen.store.objects.values()].flatMap(object => object.tags || []))].sort();
    const isOn = tag => notes.length > 0 && notes.every(note => (note.tags || []).includes(tag));
    const turn = tag => {
      tools.turnTag(tag);
      refresh();
    };
    const input = element("input", { type: "text", maxlength: 40, placeholder: "Новая метка", "aria-label": "Новая метка",
      autocomplete: "off" });
    return [
      known.length ? element("div", { class: "tagrow" }, known.map(tag => {
        const [name, shade] = tag.split("|");
        return element("button", { type: "button", class: "tag", "data-tag": name, "aria-pressed": String(isOn(tag)),
          style: `--swatch: ${PALETTE[shade]?.strong || PALETTE.gray.strong}`, onclick: () => turn(tag) }, name);
      })) : null,
      element("form", { class: "tagform", onsubmit: event => {
        event.preventDefault();
        const name = input.value.replace(/[|\n]/g, " ").trim();
        if (name) {
          turn(`${name}|${color}`);
        }
      } }, input, element("button", { type: "submit", class: "primary" }, "Добавить")),
      element("div", { class: "swatches" }, TAG_COLORS.map(name => element("button",
        { type: "button", class: "swatch", title: PALETTE[name].label,
        "aria-label": PALETTE[name].label, "aria-pressed": String(name === color), "data-tagcolor": name,
        style: `--swatch: ${PALETTE[name].strong}`, onclick: event => {
          color = name;
          event.currentTarget.parentElement.querySelectorAll(".swatch").forEach(node =>
            node.setAttribute("aria-pressed", String(node === event.currentTarget)));
        } }))),
    ];
  };
}

// ---------------------------------------------------------------- emoji

export function emojiPanel(run) {
  const face = ({ emoji: usual, words }) => {
    const emoji = withTone(usual, preferences.get("skinTone"));
    return element("button", { type: "button", class: "tool emoji", title: words, "aria-label": words || emoji,
      "data-emoji": emoji, onclick: () => run(emoji) }, emoji);
  };
  const all = () => EMOJI_GROUPS.flatMap(group => [title(group.title), element("div", { class: "lookrow" }, group.entries.map(face))]);
  return () => {
    const list = element("div", { class: "emojilist" }, all());
    const input = element("input", { type: "search", placeholder: "Найти: огонь, баг, приз", "aria-label": "Найти эмодзи", oninput: () => {
      const found = findEmoji(input.value);
      list.replaceChildren(...(input.value.trim() ? found.length ? [element("div", { class: "lookrow" }, found.map(face))]
        : [element("p", { class: "empty" }, "Такого нет")] : all()));
    } });
    return [element("div", { class: "lookrow" }, QUICK_EMOJI.map(emoji => face({ emoji, words: "" }))), input, list];
  };
}
