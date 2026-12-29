// Windows of the style of the studio: its colours, letters and rules; the name and the folder of a picture; a frame as a ready slide.
import { call } from "./api.mjs";
import { contrastOf, EMPTY_LOOK, ROLES } from "./shared/brand_apply.mjs";
import { fillColor } from "./shared/colors.mjs";
import { FONTS, PALETTE } from "./shared/objects.mjs";
import { idsInFrames } from "./shared/frames.mjs";
import { FONT_STACKS } from "./shared/text.mjs";
import { ticksOfBoard } from "./closed_ticks.mjs";
import { element, field, formDialog, iconButton, toast } from "./dom.mjs";

const MOST_COLORS = 24;
const FIRST = [["Основной", "#2f80ed"], ["Второй", "#f2994a"], ["Третий", "#27ae60"]];
const START = { ...EMPTY_LOOK, colors: FIRST.map(([name, color]) => ({ name, color })), title: "#1f2933", text: "#323f4b", back: "#ffffff",
  line: "#7b8794" };
const hex = (color, usual) => (color ? fillColor(color) : usual);

export function styleForm(style, { mayKeep, done }) {
  const look = style || START;
  const colors = element("div", { class: "brandcolors" });
  const sample = element("div", { class: "brandsample" });
  const inputs = Object.fromEntries(Object.keys(ROLES).map(role => [role, element("input", { type: "color", name: role,
    value: hex(look[role], START[role]) })]));
  const fonts = Object.fromEntries([["titleFont", "Шрифт заголовков"], ["textFont", "Шрифт текста"]].map(([name, label]) =>
    [name, element("select", { name, "aria-label": label }, Object.entries(FONTS).map(([font, title]) =>
      element("option", { value: font, selected: font === look[name] }, title)))]));
  const show = () => {
    const font = name => FONT_STACKS[fonts[name].value];
    const isFaint = contrastOf(inputs.title.value, inputs.back.value) < 3 || contrastOf(inputs.text.value, inputs.back.value) < 4.5;
    sample.style.background = inputs.back.value;
    sample.style.borderColor = inputs.line.value;
    sample.replaceChildren(element("b", { style: `color: ${inputs.title.value}; font-family: ${font("titleFont")}` }, "Заголовок слайда"),
      element("span", { style: `color: ${inputs.text.value}; font-family: ${font("textFont")}` }, "Обычный текст на рамке"),
      element("span", { class: "brandchips" }, [...colors.querySelectorAll("[type=color]")].map(input =>
        element("i", { style: `background: ${input.value}` }))),
      isFaint ? element("small", { class: "problem", role: "status" }, "Буквы плохо видны на этом фоне") : "");
  };
  const add = (name, color) => {
    const line = element("div", { class: "brandcolor" }, element("input", { type: "color", value: hex(color, "#2f80ed"),
      "aria-label": "Цвет" }),
      element("input", { type: "text", value: name, maxlength: 40, placeholder: "Имя цвета", "aria-label": "Имя цвета" }),
      iconButton("trash", "Убрать цвет", () => {
        line.remove();
        show();
      }));
    colors.append(line);
  };
  look.colors.forEach(({ name, color }) => add(name, color));
  show();
  const close = formDialog(style ? `Стиль «${style.name}»` : "Новый стиль", [
    field("Название", element("input", { name: "name", required: true, maxlength: 80, value: style?.name || "",
      placeholder: "Стиль студии" })),
    element("div", { class: "brandform", oninput: show },
      element("h3", {}, "Цвета вещей"), colors,
      element("button", { type: "button", class: "ghost", "data-action": "add_color", onclick: () => {
        if (colors.children.length >= MOST_COLORS) {
          toast(`Цветов не больше ${MOST_COLORS}`);
          return;
        }
        // A colour that is not in the list yet: two equal ones would paint different things alike.
        const used = [...colors.querySelectorAll("[type=color]")].map(input => input.value);
        add("", Object.values(PALETTE).map(entry => entry.strong).find(color => !used.includes(color)) || "#2f80ed");
        colors.lastElementChild.querySelector("[type=text]").focus();
        show();
      } }, "Добавить цвет"),
      element("h3", {}, "Буквы и фон"),
      element("div", { class: "brandroles" }, Object.entries(ROLES).map(([role, label]) => element("label", {}, inputs[role],
        element("span", {}, label)))),
      element("div", { class: "formpair" }, field("Шрифт заголовков", fonts.titleFont), field("Шрифт текста", fonts.textFont)), sample),
    field("Правила: как ставить знак, чего не делать", element("textarea", { name: "rules", rows: 4, maxlength: 5000, value: style?.rules
      || "" })),
    mayKeep && !style?.main ? element("label", { class: "check" }, element("input", { type: "checkbox", name: "main" }),
      "Основной стиль студии") : null,
  ], "Сохранить", async given => {
    const saved = await call("brand_save", { ...(style ? { style: style.id } : {}), name: given.name, rules: given.rules,
      colors: [...colors.children].map(line => ({ color: line.querySelector("[type=color]").value,
        name: line.querySelector("[type=text]").value.trim() })),
      ...Object.fromEntries(Object.entries(inputs).map(([role, input]) => [role, input.value])),
      title_font: fonts.titleFont.value, text_font: fonts.textFont.value, ...(given.main ? { main: true } : {}) });
    done(saved);
  });
  return close;
}

export function pictureForm(style, picture, done) {
  const folders = [...new Set(style.pictures.map(entry => entry.folder).filter(Boolean))];
  formDialog("Картинка стиля", [
    field("Имя", element("input", { name: "name", maxlength: 80, value: picture.name })),
    field("Папка", element("input", { name: "folder", maxlength: 80, value: picture.folder, list: "brandfolders",
      placeholder: "Без папки" })),
    element("datalist", { id: "brandfolders" }, folders.map(folder => element("option", { value: folder }))),
    field("Что это", element("select", { name: "kind" }, [["sign", "Знак"], ["picture", "Картинка"]].map(([kind, label]) =>
      element("option", { value: kind, selected: kind === picture.kind }, label)))),
  ], "Сохранить", async given => {
    await call("brand_picture", { file: picture.file, ...given });
    done();
  });
}

export function slideForm(screen, frame, { styles, slides }, done) {
  const own = slides.filter(slide => slide.may_change);
  const inside = idsInFrames([frame.id], [...screen.store.objects.values()]).add(frame.id);
  const ticks = ticksOfBoard(new Map([...screen.store.objects].filter(([id]) => inside.has(id))));
  formDialog("Рамка в готовые слайды", [
    element("p", { class: "soft" }, "Слайд с этими вещами увидит и возьмёт вся студия, с любой доски."),
    field("Название", element("input", { name: "title", required: true, maxlength: 80, value: frame.text || "" })),
    field("Для какого стиля", element("select", { name: "style" }, element("option", { value: "" }, "Для всех"),
      styles.map(style => element("option", { value: style.id }, style.name)))),
    own.length ? field("Куда", element("select", { name: "slide" }, element("option", { value: "" }, "Новый слайд"),
      own.map(slide => element("option", { value: slide.id }, `Вместо «${slide.title}»`)))) : null, ticks.node,
  ].filter(Boolean), "Сохранить", async given => {
    // What was drawn a moment ago must be on the server before it is taken from there.
    await screen.store.hurry();
    const saved = await call("brand_slide_save", { board: screen.boardId, frame: frame.id, closed: ticks.opened(),
      ...Object.fromEntries(Object.entries(given).filter(([, value]) => value)) });
    toast(`В готовых слайдах: «${saved.title}»`);
    done();
  });
}
