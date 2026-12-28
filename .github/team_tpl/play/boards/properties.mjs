// The bar of a chosen object: only what can be done with it now. Computer: above the object. Phone: under the thumb, above the tools.
import { PALETTE, SHAPE_LABEL, SHAPES, votesOf } from "./shared/objects.mjs";
import { uniteBounds } from "./shared/geometry.mjs";
import { arrangeFrame } from "./shared/layout.mjs";
import { fillColor, strongColor } from "./shared/draw.mjs";
import { element, iconButton, openMenu } from "./dom.mjs";
import { icon } from "./icons.mjs";

const TEXT_SIZES = [0, 14, 18, 24, 36, 48, 72, 120];
const LINE_WIDTHS = [2, 3, 5, 9, 18];
const DISTANCE = 44;
const EDGE = 8;
const TOP_BAR = 60;
const ALIGNMENT = [
  ["left", "По левому краю"], ["center", "По центру"], ["right", "По правому краю"], ["top", "По верхнему краю"], ["middle", "По середине"],
    ["bottom", "По нижнему краю"],
];
const LINE_STYLE = { elbow: "Ломаная", curve: "Плавная", straight: "Прямая" };

export function swatches(chosen, isStrong, pick, theme) {
  return element("div", { class: "swatches" }, Object.entries(PALETTE).map(([name, { label }]) => element("button", {
    type: "button", class: "swatch", title: label, "aria-label": label, "aria-pressed": String(name === chosen), "data-color": name,
    style: `--swatch: ${isStrong ? strongColor(name, theme) : fillColor(name)}`, onclick: () => pick(name),
  })));
}

export class PropertyBar {
  constructor(node, screen) {
    this.node = node;
    this.screen = screen;
    this.signature = "";
  }

  get tools() {
    return this.screen.tools;
  }

  update() {
    const { tools } = this;
    const chosen = tools.selected;
    const isHidden = !chosen.length || !!tools.editing || (!!tools.action && tools.hasMoved) || !this.screen.store.canDiscuss;
    this.node.hidden = isHidden;
    if (isHidden) {
      this.signature = "";
      return;
    }
    // Rebuilt only when it would look different, so a poll never takes a button away from under a finger.
    const signature = JSON.stringify([chosen.length > 60
      ? chosen.length : chosen.map(object => ({ ...object, x: 0, y: 0, points: 0, bends: 0 })), tools.isAdding]);
    if (signature !== this.signature) {
      this.signature = signature;
      this.node.replaceChildren(...this.build(chosen).filter(Boolean));
    }
    this.place();
  }

  place() {
    if (this.node.hidden || matchMedia("(max-width: 700px)").matches) {
      this.node.style.transform = "";
      return;
    }
    const { view } = this.screen;
    const bounds = uniteBounds(this.tools.selected.map(object => view.drawingOf(object).bounds).filter(Boolean));
    if (!bounds) {
      return;
    }
    const { width, height } = this.node.getBoundingClientRect();
    const [left, top] = view.toScreen(bounds.x, bounds.y);
    const [right, bottom] = view.toScreen(bounds.x + bounds.width, bounds.y + bounds.height);
    const x = Math.max(EDGE + 64, Math.min(view.width - width - EDGE, (left + right - width) / 2));
    const above = top - height - DISTANCE;
    const below = bottom + DISTANCE;
    const y = above > TOP_BAR ? above : below + height < view.height - EDGE ? below : TOP_BAR;
    this.node.style.transform = `translate(${Math.round(x)}px, ${Math.round(y)}px)`;
  }

  button(name, label, run, more = {}) {
    return iconButton(name, label, run, { "data-action": name, ...more });
  }

  // A button that opens a menu beside itself.
  menuButton(name, label, items, face = null) {
    const button = element("button", { type: "button", class: "tool", title: label, "aria-label": label, "aria-haspopup": "menu",
      "data-action": name,
      onclick: () => openMenu(button, items()) }, face || icon(name));
    return button;
  }

  build(chosen) {
    const { tools, screen } = this;
    const { store } = screen;
    const [first] = chosen;
    const isOne = chosen.length === 1;
    const all = (...types) => chosen.every(object => types.includes(object.type));
    const discuss = isOne && !["connector", "pen"].includes(first.type) ? [
      this.button("vote", "Отдать голос", () => tools.vote(first, 1)),
      first[`votes.${store.me.id}`] ? this.button("minus", "Забрать голос", () => tools.vote(first, -1)) : null,
      votesOf(first) ? element("span", { class: "count", title: "Голосов" }, String(votesOf(first))) : null,
    ] : [];
    const comment = isOne ? this.button("comment", "Комментарий", () => screen.commentOn(first)) : null;
    if (!store.canEdit) {
      return [...discuss, comment];
    }
    if (chosen.every(object => object.locked)) {
      return [this.button("unlock", "Снять замок", () => tools.lock()), ...discuss, comment];
    }
    const colored = chosen.filter(object => !["picture", "card", "wiki", "link", "comment"].includes(object.type));
    const isLine = all("connector", "pen", "text");
    return [
      all("card", "wiki", "link", "picture") && isOne ? this.button("arrow_line", "Открыть", () => screen.openLink(first)) : null,
      colored.length ? this.colorButton(colored, isLine) : null,
      all("shape") ? this.menuButton("shape", "Форма",
        () => SHAPES.map(shape => ({ name: shape, label: SHAPE_LABEL[shape], run: () => tools.change({ shape }) }))) : null,
      chosen.some(object => ["sticky", "text", "shape"].includes(object.type)) && !all("connector")
        ? this.menuButton("text", "Размер и вид текста", () => this.textMenu(chosen)) : null,
      all("connector") ? this.menuButton("connector", "Вид линии", () => this.lineMenu(first)) : null,
      all("pen") ? this.menuButton("pen", "Толщина", () => LINE_WIDTHS.map(
        lineWidth => ({ name: `width${lineWidth}`, label: `${lineWidth} px`, run: () => tools.change({ lineWidth }) }))) : null,
      isOne && ["sticky", "text", "shape", "frame", "connector", "link"].includes(first.type)
        ? this.button("edit", first.type === "connector" ? "Подпись" : "Изменить текст", () => tools.edit(first.id)) : null,
      isOne && first.type === "frame" ? this.menuButton("align", "Навести порядок в рамке", () => this.frameMenu(first)) : null,
      isOne ? null : this.menuButton("align", "Выровнять", () => this.alignMenu(chosen)),
      isOne ? null : this.button("group", first.group && chosen.every(object => object.group === first.group)
        ? "Разгруппировать" : "Сгруппировать", () => tools.group()),
      chosen.some(object => object.type === "sticky" && !object.item)
        ? this.button("task", "Завести в трекере", () => screen.openTrackerDialog()) : null,
      ...discuss,
      comment,
      matchMedia("(pointer: coarse)").matches ? this.button("select_more", tools.isAdding ? "Готово, больше не выбирать" : "Выбрать ещё",
        () => {
        tools.isAdding = !tools.isAdding;
        this.update();
      }, { "aria-pressed": String(tools.isAdding) }) : null,
      this.button("trash", "Удалить", () => tools.remove()),
      this.menuButton("more", "Ещё", () => screen.objectMenu()),
    ];
  }

  colorButton(colored, isLine) {
    const { theme } = this.screen.view;
    const current = colored[0].color || "";
    const shown = current ? (isLine ? strongColor(current, theme) : fillColor(current)) : "transparent";
    const button = element("button", { type: "button", class: "tool", title: "Цвет", "aria-label": "Цвет", "data-action": "color",
      onclick: () => {
      const close = openMenu(button, [swatches(current, isLine, color => {
        close();
        this.tools.change({ color }, object => colored.some(entry => entry.id === object.id));
      }, theme)]);
    } }, element("span", { class: "dot", style: `--swatch: ${shown}` }));
    return button;
  }

  textMenu(chosen) {
    const { tools } = this;
    const written = object => ["sticky", "text", "shape"].includes(object.type);
    const [first] = chosen.filter(written);
    return [
      { icon: "bold", label: first.bold ? "Обычный" : "Жирный", run: () => tools.change({ bold: first.bold ? null : true }, written) },
      ...[["left", "Влево"], ["center", "По центру"], ["right", "Вправо"]].map(
        ([align, label]) => ({ name: `text_${align}`, label, run: () => tools.change({ align }, written) })),
      ...TEXT_SIZES.filter(size => size || first.type !== "text").map(size => ({
        name: `size${size}`, icon: (first.textSize || 0) === size ? "check" : "", label: size ? `${size} px` : "Размер сам",
          run: () => tools.change({ textSize: size || null }, written),
      })),
    ];
  }

  lineMenu(first) {
    const { tools } = this;
    const toEnd = first.toEnd || "arrow";
    const fromEnd = first.fromEnd || "none";
    return [
      ...Object.entries(LINE_STYLE)
        .map(([style, label]) => ({ name: style, icon: (first.style || "elbow") === style ? "check" : "", label,
        run: () => tools.change({ style, bends: null, textAt: null }) })),
      { name: "to_end", icon: toEnd === "arrow" ? "check" : "", label: "Стрелка в конце",
        run: () => tools.change({ toEnd: toEnd === "arrow" ? "none" : "arrow" }) },
      { name: "from_end", icon: fromEnd === "arrow" ? "check" : "", label: "Стрелка в начале",
        run: () => tools.change({ fromEnd: fromEnd === "arrow" ? "none" : "arrow" }) },
      { name: "dash", icon: first.dash ? "check" : "", label: "Пунктир", run: () => tools.change({ dash: first.dash ? null : true }) },
      ...LINE_WIDTHS.slice(0, 4)
        .map(lineWidth => ({ name: `width${lineWidth}`, icon: (first.lineWidth || 3) === lineWidth ? "check" : "",
        label: `Толщина ${lineWidth}`, run: () => tools.change({ lineWidth }) })),
    ];
  }

  alignMenu(chosen) {
    const { tools } = this;
    return [
      ...ALIGNMENT.map(([how, label]) => ({ name: how, label, run: () => tools.align(how) })),
      chosen.length > 2 ? { name: "distribute_x", label: "Равные промежутки по ширине", run: () => tools.distribute("x") } : null,
      chosen.length > 2 ? { name: "distribute_y", label: "Равные промежутки по высоте", run: () => tools.distribute("y") } : null,
      { name: "tidy", icon: "template", label: "Разложить сеткой", run: () => tools.tidy() },
    ];
  }

  frameMenu(frame) {
    const { store } = this.screen;
    const tidy = how => () => store.edit(arrangeFrame(frame, store.objects, how));
    return [
      { name: "grid", label: "Сеткой", run: tidy("grid") }, { name: "row", label: "В ряд", run: tidy("row") },
        { name: "column", label: "Столбцом", run: tidy("column") },
      { name: "by_color", label: "По цветам", run: tidy("color") },
        { name: "as_diagram", label: "Как схему, по связям", run: tidy("diagram") },
    ];
  }
}
