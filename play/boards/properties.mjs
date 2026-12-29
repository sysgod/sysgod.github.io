// The bar of a chosen object: only what can be done with it now. Computer: above the object. Phone: under the thumb, above the tools.
import { isWidget, PALETTE, TRAITS, votesOf } from "./shared/objects.mjs";
import { uniteBounds } from "./shared/geometry.mjs";
import { arrangeFrame } from "./shared/layout.mjs";
import { CLUSTER_WAYS } from "./shared/cluster.mjs";
import { fillColor, strongColor } from "./shared/draw.mjs";
import { brandSwatches } from "./brand_store.mjs";
import { element, iconButton, openMenu } from "./dom.mjs";
import { icon } from "./icons.mjs";
import { colorPanel, emojiPanel, frameSizes, linePanel, openPanel, shapeKits, stickySizes, tagPanel, textPanel } from "./look_menus.mjs";
import { trashOf, widgetButtons } from "./properties_widgets.mjs";
import { cropHere } from "./crop_here.mjs";
import { blockWidget, collect } from "./blocks.mjs";
import { WITH_TAGS } from "./shared/things.mjs";
import { WRITTEN } from "./tool_look.mjs";

const LINE_WIDTHS = [2, 3, 5, 9, 18];
const DISTANCE = 44;
const EDGE = 8;
const TOP_BAR = 60;
const ALIGNMENT = [
  ["left", "По левому краю"], ["center", "По центру"], ["right", "По правому краю"], ["top", "По верхнему краю"], ["middle", "По середине"],
    ["bottom", "По нижнему краю"],
];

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
    const isHidden = !chosen.length || !!tools.editing || !!tools.isMeasuring || (!!tools.action && tools.hasMoved) || !this.screen.store.canDiscuss;
    this.node.hidden = isHidden;
    if (isHidden) {
      this.signature = "";
      return;
    }
    // Rebuilt only when it would look different, so a poll never takes a button away from under a finger.
    const signature = JSON.stringify([chosen.length > 60
      ? chosen.length : chosen.map(object => ({ ...object, x: 0, y: 0, points: 0, bends: 0 })), tools.isAdding, tools.part,
      chosen.length === 1 && chosen[0].file ? [this.screen.view.isMovie(chosen[0].file), this.screen.view.isPlaying(chosen[0].file)] : 0]);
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

  swatches(current, pick) {
    return element("div", {}, swatches(current, false, pick, this.screen.view.theme), brandSwatches({ current, run: pick }));
  }

  shade(color) {
    return color ? fillColor(color) : "transparent";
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
      this.panelButton("smile", "Отметить эмодзи", () => ({ close }) => emojiPanel(emoji => {
        close();
        tools.react(store.objects.get(first.id), emoji);
      })()),
      votesOf(first) ? element("span", { class: "count", title: "Голосов" }, String(votesOf(first))) : null,
    ] : [];
    const comment = isOne ? this.button("comment", "Комментарий", () => screen.commentOn(first)) : null;
    if (!store.canEdit) {
      return [...discuss, comment];
    }
    if (chosen.every(object => object.locked)) {
      const isForeign = !chosen.some(object => tools.mayUnlock(object));
      return [this.button("unlock", isForeign ? "Чужой замок, снять нельзя" : "Снять замок", () => tools.lock()), ...discuss, comment];
    }
    const widget = isOne && isWidget(first) ? first : null;
    const colored = chosen.filter(object => !TRAITS.uncolored.includes(object.type)
      && (!isWidget(object) || object.type === "doc") && !widget);
    const isLine = all("connector", "pen", "text");
    return [
      ...(widget ? widgetButtons(this, widget) : []),
      isOne && TRAITS.opened.includes(first.type)
        ? this.button("arrow_line", "Открыть", () => screen.openLink(first)) : null,
      all("picture") && isOne ? this.button("crop", "Обрезать", () => cropHere(screen, first)) : null,
      colored.length ? this.colorButton(colored, isLine) : null,
      all("shape") ? this.panelButton("shape", "Форма", () => ({ close }) => shapeKits(first.shape, (shape, { width: _, height: __, ...look }) => {
        close();
        tools.change({ shape, ...look });
      })) : null,
      all("sticky") ? this.panelButton("size", "Размер", () => ({ close }) => [stickySizes(first, name => {
        close();
        tools.resizeStickies(name);
      })]) : null,
      isOne && first.type === "frame" ? this.panelButton("size", "Размер рамки", () => ({ close }) => [frameSizes(first, size => {
        close();
        tools.resizeFrameTo(first, size);
      })]) : null,
      chosen.some(object => ["sticky", "text", "shape"].includes(object.type)) && !all("connector")
        ? this.panelButton("text", "Размер и вид текста", () => textPanel(this, object => WRITTEN.includes(object.type))) : null,
      chosen.every(object => WITH_TAGS.includes(object.type)) && !(isOne && first.type === "task")
        ? this.panelButton("tag", "Метки", () => tagPanel(this)) : null,
      all("connector") ? this.panelButton("connector", "Вид линии", () => linePanel(this)) : null,
      all("pen") ? this.menuButton("pen", "Толщина", () => LINE_WIDTHS.map(
        lineWidth => ({ name: `width${lineWidth}`, label: `${lineWidth} px`, run: () => tools.change({ lineWidth }) }))) : null,
      isOne && first.type !== "chart" && TRAITS.editable.includes(first.type)
        ? this.button("edit", first.type === "connector" ? "Подпись" : "Изменить текст", () => tools.edit(first.id)) : null,
      isOne && first.type === "frame" ? this.menuButton("align", "Навести порядок в рамке", () => this.frameMenu(first)) : null,
      isOne ? null : this.menuButton("align", "Выровнять", () => this.alignMenu(chosen)),
      isOne ? null : this.button("group", first.group && chosen.every(object => object.group === first.group)
        ? "Разгруппировать" : "Сгруппировать", () => tools.group()),
      chosen.some(object => object.type === "sticky" && !object.item)
        ? this.button("task", "Завести в трекере", () => screen.openTrackerDialog()) : null,
      ...collect("properties", this, chosen),
      ...discuss,
      comment,
      matchMedia("(pointer: coarse)").matches ? this.button("select_more", tools.isAdding ? "Готово, больше не выбирать" : "Выбрать ещё",
        () => {
        tools.isAdding = !tools.isAdding;
        this.update();
      }, { "aria-pressed": String(tools.isAdding) }) : null,
      (widget && (blockWidget(widget.type)?.trash?.(this, widget) || trashOf(this, widget))) || this.button("trash", "Удалить", () => tools.remove()),
      this.menuButton("more", "Ещё", () => screen.objectMenu()),
    ];
  }

  // A button that opens a panel of look_menus.mjs.
  panelButton(name, label, build, face = null) {
    const button = element("button", { type: "button", class: "tool", title: label, "aria-label": label, "aria-haspopup": "dialog",
      "data-action": name, onclick: () => openPanel(button, build()) }, face || icon(name));
    return button;
  }

  colorButton(colored, isLine) {
    const { theme } = this.screen.view;
    const current = colored[0].color || "";
    const shown = current ? (isLine ? strongColor(current, theme) : fillColor(current)) : "transparent";
    return this.panelButton("color", "Цвет", () => colorPanel(this, colored, isLine),
      element("span", { class: "dot", style: `--swatch: ${shown}` }));
  }

  alignMenu(chosen) {
    const { tools } = this;
    return [
      ...ALIGNMENT.map(([how, label]) => ({ name: how, label, run: () => tools.align(how) })),
      chosen.length > 2 ? { name: "distribute_x", label: "Равные промежутки по ширине", run: () => tools.distribute("x") } : null,
      chosen.length > 2 ? { name: "distribute_y", label: "Равные промежутки по высоте", run: () => tools.distribute("y") } : null,
      { name: "same_width", icon: "size", label: "Одна ширина у всех", run: () => tools.makeSame("width") },
      { name: "same_height", icon: "size", label: "Одна высота у всех", run: () => tools.makeSame("height") },
      { name: "tidy", icon: "template", label: "Разложить сеткой", run: () => tools.tidy() },
      ...(chosen.filter(object => object.type === "sticky").length > 1 ? Object.entries(CLUSTER_WAYS).map(([by, label]) => (
        { name: `cluster_${by}`, icon: by === "tag" ? "tag" : "", label: `Собрать ${label}`, run: () => tools.cluster(by) })) : []),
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
