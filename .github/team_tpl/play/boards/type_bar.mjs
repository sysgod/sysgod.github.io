// The small bar over the words while a part of them is chosen: how these words look, a link, a list.
import { PALETTE } from "./shared/objects.mjs";
import { fillColor, strongColor } from "./shared/colors.mjs";
import { element, iconButton, openDialog, openMenu } from "./dom.mjs";

const FLAGS = [["bold", "Жирный (Ctrl + B)"], ["italic", "Курсив (Ctrl + I)"], ["underline", "Подчёркнутый (Ctrl + U)"],
  ["strike", "Зачёркнутый (Ctrl + Shift + X)"]];
const LISTS = [["dot", "bullets", "Точки: «- » в начале строки"], ["number", "numbers", "Номера: «1. » в начале строки"],
  ["check", "task", "Дела: «[] » в начале строки"]];

export function askLink(area, hint) {
  const { link, from, until } = area.linkAt();
  if (from === until) {
    hint("Сначала выделите слова, которые станут ссылкой");
    return;
  }
  area.isHeld = true;
  const input = element("input", { type: "text", name: "link", value: link, placeholder: "https://…", "aria-label": "Адрес",
    maxlength: 600 });
  const take = address => {
    close();
    area.focus({ preventScroll: true });
    area.setSelection(from, until);
    area.setLook({ link: address });
  };
  const close = openDialog("Ссылка на словах", [element("form", { class: "tagform", onsubmit: event => {
    event.preventDefault();
    const address = input.value.trim();
    const whole = !address || /^(https?:\/\/|mailto:|#\/b_)/i.test(address) ? address : `https://${address}`;
    if (whole && !/^(https?:\/\/[^\s.]+\.\S+|mailto:\S+@\S+|#\/b_\S+)$/i.test(whole)) {
      hint("Адрес выглядит так: https://site.com");
      return;
    }
    take(whole);
  } }, input, element("button", { type: "submit", class: "primary" }, "Готово"),
  link ? element("button", { type: "button", onclick: () => take("") }, "Убрать ссылку") : null)], { onClose: () => {
    area.isHeld = false;
  } });
  input.focus();
}

// -> { place(), remove() }. The bar never takes the caret: everything happens on pointerdown without the focus.
export function typeBar({ area, theme, hint, host }) {
  const hold = event => event.preventDefault();
  const colors = name => event => {
    const { currentTarget } = event;
    const chosen = area.marked();
    const shut = openMenu(currentTarget, [element("div", { class: "swatches", onpointerdown: hold, onmousedown: hold },
      element("button", { type: "button", class: "swatch none", "aria-label": "Без цвета", title: "Без цвета",
        [`data-word-${name}`]: "none",
        onclick: () => take("") }),
      Object.entries(PALETTE).map(([color, { label }]) =>
        element("button", { type: "button", class: "swatch", title: label, "aria-label": label,
        [`data-word-${name}`]: color, style: `--swatch: ${name === "color" ? strongColor(color, theme()) : fillColor(color)}`,
        onclick: () => take(color) })))]);
    const take = color => {
      shut();
      area.focus({ preventScroll: true });
      area.setSelection(...chosen);
      area.setLook({ [name]: color });
    };
  };
  const button = (name, icon, label, run) => iconButton(icon, label, run, { "data-word": name });
  const flags = FLAGS.map(([name, label]) => button(name, name, label, () => area.setLook({ [name]: !area.lookAt()[name] })));
  const lists = LISTS.map(([kind, icon, label]) => button(`list_${kind}`, icon, label, () => area.setList(kind)));
  const bar = element("div", { class: "typebar", role: "toolbar", "aria-label": "Вид выделенных слов", onpointerdown: hold,
    onmousedown: hold },
    ...flags, button("color", "palette", "Цвет букв", colors("color")), button("highlight", "marker", "Маркер", colors("highlight")),
    button("link", "link", "Ссылка (Ctrl + K)", () => askLink(area, hint)), ...lists,
    button("clear", "eraser", "Убрать вид", () => area.clearLooks()));
  bar.hidden = true;
  host.append(bar);

  const place = () => {
    const [from, until] = area.marked();
    bar.hidden = from === until;
    if (bar.hidden) {
      return;
    }
    const look = area.lookAt();
    flags.forEach((node, index) => node.setAttribute("aria-pressed", String(!!look[FLAGS[index][0]])));
    const list = area.listAt();
    lists.forEach((node, index) => node.setAttribute("aria-pressed", String(list?.kind === LISTS[index][0])));
    const box = area.getBoundingClientRect();
    const frame = host.getBoundingClientRect();
    const { width, height } = bar.getBoundingClientRect();
    const above = box.top - frame.top - height - 12;
    const left = box.left - frame.left + box.width / 2 - width / 2;
    bar.style.left = `${Math.max(8, Math.min(frame.width - width - 8, left))}px`;
    bar.style.top = `${above > 72 ? above : Math.min(frame.height - height - 8, box.bottom - frame.top + 12)}px`;
  };
  const follow = () => document.activeElement === area && place();
  document.addEventListener("selectionchange", follow);
  area.addEventListener("input", place);
  return { place, remove: () => {
    document.removeEventListener("selectionchange", follow);
    bar.remove();
  } };
}
