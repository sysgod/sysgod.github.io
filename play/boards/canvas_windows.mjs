// Windows and panels of the block "canvas" that work over the whole board: its tags, cleaning it for the next time, all fonts.
import { FONT_GROUPS, FONTS, ownFontFile, stackOf } from "./shared/fonts.mjs";
import { PALETTE } from "./shared/objects.mjs";
import { RESET_PARTS, tagChanges, tagsOf } from "./shared/things.mjs";
import { element, iconButton, openDialog, openMenu, toast } from "./dom.mjs";
import { addOwnFont, dropOwnFont, knownFonts, loadFontList, showFont } from "./own_fonts.mjs";
import { title } from "./look_menus.mjs";

const TAG_COLORS = ["red", "orange", "yellow", "green", "teal", "blue", "violet", "pink", "gray"];

// The side panel «Метки доски».
export function tagsPanel({ screen }) {
  const { store, tools } = screen;
  const tags = tagsOf(store.objects.values());
  const change = (name, how) => store.edit(tagChanges(store.objects.values(), name, how));
  const colorMenu = (tag, anchor) => {
    const shut = openMenu(anchor, [element("div", { class: "swatches" }, TAG_COLORS.map(color => element("button", { type: "button",
      class: "swatch", title: PALETTE[color].label, "aria-label": PALETTE[color].label, "aria-pressed": String(color === tag.color),
      "data-tagcolor": color, style: `--swatch: ${PALETTE[color].strong}`, onclick: () => {
        shut();
        change(tag.name, { color });
      } })))]);
  };
  const line = tag => {
    const input = element("input", { type: "text", value: tag.name, maxlength: 40, "aria-label": `Название метки ${tag.name}`,
      disabled: !store.canEdit, onchange: () => {
        const to = input.value.replace(/[|\n]/g, " ").trim();
        if (to && to !== tag.name) {
          change(tag.name, { to });
        } else {
          input.value = tag.name;
        }
      }, onkeydown: event => event.key === "Enter" && input.blur() });
    return element("div", { class: "tagline", "data-tag": tag.name },
      element("button", { type: "button", class: "swatch", "aria-label": `Цвет метки ${tag.name}`, title: "Цвет", disabled: !store.canEdit,
        "data-action": "tag-color", style: `--swatch: ${PALETTE[tag.color]?.strong || PALETTE.gray.strong}`,
        onclick: event => colorMenu(tag, event.currentTarget) }), input,
      element("button", { type: "button", class: "ghost small", title: "Выбрать всё с этой меткой", "data-action": "tag-show",
        onclick: () => tools.select([...store.objects.values()].filter(object => (object.tags || []).some(entry => entry.split("|")[0]
          === tag.name)).map(object => object.id), { isAlone: true }) }, String(tag.count)),
      store.canEdit ? iconButton("trash", `Убрать метку ${tag.name} отовсюду`, () => {
        change(tag.name, { isGone: true });
        toast(`Метка «${tag.name}» убрана отовсюду`, { action: "Вернуть", onAction: () => store.undo() });
      }, { "data-action": "tag-drop" }) : null);
  };
  return tags.length ? [element("p", { class: "muted" }, "Новое имя и цвет меняются сразу на всех объектах"), ...tags.map(line)]
    : [element("p", { class: "empty" }, "Меток пока нет. Выберите стикер, фигуру или карточку и нажмите «Метки»")];
}

export function openReset(screen) {
  const { tools, store } = screen;
  const count = tools.selection.size;
  const boxes = Object.entries(RESET_PARTS).map(([name, label]) => element("label", { class: "check" },
    element("input", { type: "checkbox", checked: name !== "tags", "data-reset": name }), label));
  const close = openDialog("Очистить для нового раза", [
    element("p", {}, count ? `Стикеры, фигуры и карточки среди выбранного (${count}) останутся на местах, но станут чистыми.`
      : "Все стикеры, фигуры и карточки доски останутся на местах, но станут чистыми. Заголовки, рамки и картинки не изменятся."),
    element("div", { class: "resetparts" }, boxes),
    element("div", { class: "actions" }, element("button", { type: "button", class: "primary", "data-action": "reset", onclick: () => {
      const parts = boxes.map(box => box.querySelector("input")).filter(input => input.checked).map(input => input.dataset.reset);
      const cleaned = tools.resetContent(parts);
      close();
      toast(cleaned ? `Очищено: ${cleaned}` : "Чистить нечего", cleaned ? { action: "Вернуть", onAction: () => store.undo() } : {});
    } }, "Очистить"))]);
}

// ---------------------------------------------------------------- fonts

export function openFonts(screen, current, take) {
  const list = element("div", { class: "fontlist" });
  const face = (name, label) => element("button", { type: "button", class: "fontline", "data-font": name,
    "aria-pressed": String(name === current),
    style: `font-family: ${stackOf(name)}`, onclick: () => {
      close();
      take(name);
    } }, element("b", {}, label), element("span", {}, name.startsWith("japan") ? "こんにちは 漢字" : name === "korean" ? "안녕하세요"
    : name.startsWith("chinese") ? "你好 世界" : "Съешь ещё 123"));
  const file = element("input", { type: "file", accept: ".ttf,.otf,.woff,.woff2", hidden: true, "data-font-file": "",
    onchange: async () => {
    const [chosen] = file.files;
    file.value = "";
    try {
      chosen && await addOwnFont(chosen);
      chosen && toast(`Шрифт «${chosen.name}» добавлен для всей студии`);
      show();
    } catch (error) {
      toast(error.message, { isBad: true });
    }
  } });
  const show = () => {
    const own = knownFonts();
    own.forEach(font => showFont(font.name));
    list.replaceChildren(...[
      title("Свои шрифты студии"),
      ...own.map(font => element("div", { class: "ownfont" }, face(font.name, font.title), font.may_remove
        ? iconButton("trash", `Убрать шрифт ${font.title}`, async () => {
          await dropOwnFont(font.id).catch(error => toast(error.message, { isBad: true }));
          show();
        }, { "data-action": "font-drop" }) : null)),
      element("button", { type: "button", class: "ghost", "data-action": "font-add", onclick: () => file.click() }, "Добавить файлом"),
      ...FONT_GROUPS.flatMap(({ group, fonts }) => [title(group), ...fonts.map(name => face(name, FONTS[name]))]),
    ].filter(Boolean));
  };
  const close = openDialog("Шрифт", [list, file]);
  show();
  loadFontList().then(show, () => {});
}

export const fontTitle = name => FONTS[name] || knownFonts().find(font => font.name === name)?.title
  || (ownFontFile(name) ? "Свой шрифт" : FONTS.sans);
