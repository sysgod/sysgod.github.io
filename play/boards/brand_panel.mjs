// "Стиль студии" beside the board: paint with it, take its signs and pictures, put a ready slide, read the rules.
import { call, uploadPicture } from "./api.mjs";
import { brandChanges } from "./shared/brand_apply.mjs";
import { fillColor } from "./shared/colors.mjs";
import { freshCopy } from "./shared/fresh_copy.mjs";
import { carriedWith, frameAt, freePlace, shiftChanges } from "./shared/layout.mjs";
import { FONTS, topLayer } from "./shared/objects.mjs";
import { FONT_STACKS } from "./shared/text.mjs";
import { boundsOf } from "./shared/geometry.mjs";
import { pictureForm, slideForm, styleForm } from "./brand_form.mjs";
import { chooseStyle, chosenStyle, knownBrand, loadBrand } from "./brand_store.mjs";
import { confirmDialog, element, iconButton, openMenu, pickFiles, toast } from "./dom.mjs";
import { icon } from "./icons.mjs";
import { keepPainted } from "./slide_picture.mjs";

const PICTURE_TYPES = "image/png,image/jpeg,image/webp,image/gif";
const SIGN_SIDE = 240;
const SLIDE_WIDTH = 296;
const slideContents = new Map();
let folder = "";

// ---------------------------------------------------------------- the style on things

// ids: what to paint with everything it carries; without them the whole board.
export function applyBrand(screen, style = chosenStyle(), ids = null) {
  const { store } = screen;
  const chosen = ids ? carriedWith(ids, store.objects) : null;
  const things = [...store.objects.values()].filter(object => !chosen || chosen.has(object.id) || chosen.has(object.inDoc));
  const changes = brandChanges(style, things);
  if (!changes.length) {
    toast(things.length ? "Здесь уже всё в этом стиле" : "На доске пока нечего красить");
    return;
  }
  store.edit(changes);
  toast(`Стиль «${style.name}»: изменено ${changes.length}`, { action: "Вернуть", onAction: () => store.undo() });
}

// ---------------------------------------------------------------- ready slides

async function contentsOf(slide) {
  const key = `${slide.id}.${slide.updated}`;
  if (!slideContents.has(key)) {
    slideContents.set(key, call("brand_slide", { slide: slide.id }).then(answer => answer.objects));
    slideContents.get(key).catch(() => slideContents.delete(key));
  }
  return slideContents.get(key);
}

// world = the left upper corner; without it the first free place of the board. Returns the number of the new frame.
export async function insertBrandSlide(screen, slide, world = null) {
  const { store, tools, view } = screen;
  const kept = await contentsOf(slide);
  const layer = topLayer(store.objects.values());
  const made = freshCopy(kept).map((object, index) => ({ ...object, z: layer + 1 + index }));
  const [frame] = made;
  const place = world ? { x: world[0], y: world[1] } : freePlace(store.objects);
  const map = new Map(made.map(object => [object.id, object]));
  shiftChanges(new Set(map.keys()), Math.round(place.x) - frame.x, Math.round(place.y) - frame.y, map)
    .forEach(({ id, set }) => map.set(id, { ...map.get(id), ...set }));
  const under = frameAt(boundsOf(map.get(frame.id)), store.objects, { type: "frame" });
  if (under) {
    map.set(frame.id, { ...map.get(frame.id), frame: under.id });
  }
  store.add([...map.values()]);
  tools.setTool("select");
  tools.select([frame.id], { isAlone: true });
  if (!world) {
    view.flyTo(view.cameraFor(boundsOf(map.get(frame.id)), { margin: view.width < 700 ? 16 : 60 }));
  }
  return frame.id;
}

function slideCard(side, slide) {
  const { screen } = side;
  const canvas = element("canvas", { width: SLIDE_WIDTH * 2, height: Math.round(SLIDE_WIDTH * 2 * slide.height / slide.width) });
  contentsOf(slide).then(objects => keepPainted(canvas, objects[0], new Map(objects.map(object => [object.id, object])),
    { picture: id => screen.view.pictureOf(id), things: objects.slice(1) }))
    .catch(error => canvas.replaceWith(element("p", { class: "problem" }, error.message)));
  const take = async () => {
    try {
      await insertBrandSlide(screen, slide);
    } catch (error) {
      toast(error.message, { isBad: true });
    }
  };
  return element("div", { class: "brandslide" },
    element("button", { type: "button", "data-slide": slide.id, "aria-label": `Поставить слайд «${slide.title}»`, onclick: take }, canvas,
      element("span", {}, slide.title)),
    slide.may_change ? iconButton("trash", `Убрать «${slide.title}» из готовых`, () => confirmDialog("Убрать готовый слайд?",
      `«${slide.title}» пропадёт из общего собрания. На досках, где он уже стоит, он останется.`, "Убрать", async () => {
        await sent(side, () => call("brand_slide_remove", { slide: slide.id }));
      })) : null);
}

// ---------------------------------------------------------------- the panel

async function sent(side, run) {
  try {
    await run();
    await loadBrand();
  } catch (error) {
    toast(error.message, { isBad: true });
  }
  side.fill();
}

const again = side => async () => {
  await loadBrand();
  side.fill();
};

async function addPictures(side, style, kind) {
  const files = await pickFiles(PICTURE_TYPES, true);
  await sent(side, async () => {
    for (const file of files) {
      const { file: id, name, width, height } = await uploadPicture(side.screen.boardId, file);
      await call("brand_picture", { style: style.id, file: id, kind, name: name.replace(/\.\w{2,5}$/, ""), width, height,
        folder: kind === "picture" ? folder : "" });
    }
  });
}

function pictureTile(side, style, picture) {
  const { screen } = side;
  const canvas = element("canvas", { width: 176, height: 128 });
  const paint = () => {
    const image = screen.view.pictureOf(picture.file);
    if (!image) {
      setTimeout(() => (canvas.isConnected || !canvas.dataset.shown) && paint(), 200);
      return;
    }
    canvas.dataset.shown = "yes";
    const scale = Math.min(canvas.width / image.width, canvas.height / image.height);
    const [width, height] = [image.width * scale, image.height * scale];
    canvas.getContext("2d").drawImage(image, (canvas.width - width) / 2, (canvas.height - height) / 2, width, height);
  };
  paint();
  const put = () => {
    const [width, height] = [picture.width || SIGN_SIDE, picture.height || SIGN_SIDE];
    const scale = Math.min(1, SIGN_SIDE / Math.max(width, height));
    screen.tools.addPictures([{ file: picture.file, name: picture.name, width: Math.round(width * scale),
      height: Math.round(height * scale) }]);
  };
  const more = style.may_change ? iconButton("more", `«${picture.name}»: ещё`, event => openMenu(event.currentTarget, [
    { name: "picture_edit", icon: "edit", label: "Имя и папка", run: () => pictureForm(style, picture, again(side)) },
    { name: "picture_remove", icon: "trash", label: "Убрать из стиля", isBad: true,
      run: () => sent(side, () => call("brand_picture_remove", { file: picture.file })) },
  ])) : null;
  return element("div", { class: "brandpicture" }, element("button", { type: "button", title: `Поставить на доску: ${picture.name}`,
    "aria-label": `Поставить на доску: ${picture.name}`, "data-brandfile": picture.file, onclick: put }, canvas,
  element("span", {}, picture.name)), more);
}

const part = (name, label, nodes, add = null) => element("section", { class: "brandpart", "data-part": name },
  element("header", {}, element("h3", {}, label), add), nodes);

function pictureParts(side, style, mayEdit) {
  const adding = (kind, label) => (mayEdit && style.may_change ? iconButton("plus", label, () => addPictures(side, style, kind),
    { "data-action": `add_${kind}` }) : null);
  const signs = style.pictures.filter(picture => picture.kind === "sign");
  const pictures = style.pictures.filter(picture => picture.kind === "picture");
  const folders = [...new Set(pictures.map(picture => picture.folder).filter(Boolean))];
  folder = folders.includes(folder) ? folder : "";
  const shown = pictures.filter(picture => !folder || picture.folder === folder);
  const tiles = list => element("div", { class: "brandpictures" }, list.map(picture => pictureTile(side, style, picture)));
  const empty = words => element("p", { class: "muted" }, words);
  return [
    part("signs", "Знаки", signs.length ? tiles(signs) : empty("Знаков пока нет"), adding("sign", "Добавить знак")),
    part("pictures", "Картинки", [folders.length ? element("div", { class: "scopes" }, ["", ...folders].map(name =>
      element("button", { type: "button", class: "chip", "data-folder": name, "aria-pressed": String(name === folder), onclick: () => {
        folder = name;
        side.fill();
      } }, name || "Все"))) : null, shown.length ? tiles(shown) : empty("Картинок пока нет")], adding("picture", "Добавить картинки")),
  ];
}

function applyButton(side, style) {
  const { screen } = side;
  const { selected } = screen.tools;
  const label = selected.length ? `Применить к выбранному: ${selected.length}` : "Применить ко всей доске";
  return element("button", { type: "button", class: "primary", "data-action": "apply_brand", onclick: () =>
    applyBrand(screen, style, selected.length ? selected.map(object => object.id) : null) }, label);
}

const styleMenu = (side, style) => {
  const { may_keep: mayKeep, styles } = knownBrand();
  return [
    style?.may_change ? { name: "style_edit", icon: "edit", label: "Изменить стиль", run: () => styleForm(style, { mayKeep,
      done: again(side) }) }
      : null,
    { name: "style_new", icon: "plus", label: "Новый стиль", run: () => styleForm(null, { mayKeep, done: ({ style: id }) => {
      chooseStyle(id);
      again(side)();
    } }) },
    mayKeep && style && !style.main ? { name: "style_main", icon: "star", label: "Сделать основным",
      run: () => sent(side, () => call("brand_save", { style: style.id, main: true })) } : null,
    style?.may_change && (!style.main || styles.length === 1) ? { name: "style_remove", icon: "trash", label: "Удалить стиль", isBad: true,
      run: () => confirmDialog("Удалить стиль?", `«${style.name}» пропадёт у всей студии. На досках всё останется как есть.`, "Удалить",
        () => sent(side, () => call("brand_remove", { style: style.id }))) } : null,
  ].filter(Boolean);
};

export async function brandPanel(side) {
  const { screen } = side;
  const mayEdit = screen.store.canEdit;
  const { styles, slides } = knownBrand().styles.length ? knownBrand() : await loadBrand();
  const style = chosenStyle();
  if (!style) {
    return [element("p", {}, "У студии пока нет своего стиля: цветов, шрифтов, знаков и готовых слайдов."),
      mayEdit ? element("button", { type: "button", class: "primary", "data-action": "first_style",
        onclick: () => styleForm(null, { mayKeep: knownBrand().may_keep, done: again(side) }) }, "Создать стиль") : null].filter(Boolean);
  }
  const { selected } = screen.tools;
  const paint = color => (selected.length ? screen.tools.change({ color }) : toast("Выберите на доске, что покрасить"));
  const frame = selected.length === 1 && selected[0].type === "frame" ? selected[0] : null;
  const fitting = slides.filter(slide => !slide.style || slide.style === style.id);
  return [
    element("div", { class: "scopes", role: "group", "aria-label": "Стиль" }, styles.map(entry => element("button", { type: "button",
      class: "chip",
      "data-style": entry.id, "aria-pressed": String(entry === style), title: entry.main ? "Основной стиль студии"
        : `Автор: ${entry.author_name}`,
      onclick: () => {
        chooseStyle(entry.id);
        side.fill();
      } }, entry.main ? icon("star", 14) : null, entry.name))),
    element("div", { class: "brandtop" }, mayEdit ? applyButton(side, style) : null, mayEdit ? iconButton("more", "Стиль: ещё", event =>
      openMenu(event.currentTarget, styleMenu(side, style)), { "data-action": "style_menu" }) : null),
    part("colors", "Цвета", element("div", { class: "brandlist" }, style.colors.map(({ name, color }) => element("button", { type: "button",
      "data-brandcolor": color, title: "Покрасить выбранное", onclick: () => paint(color) },
    element("i", { style: `background: ${fillColor(color)}` }), element("span", {}, name))))),
    part("fonts", "Шрифты", [["Заголовки", style.titleFont, style.title], ["Текст", style.textFont, style.text]].map(([label, font,
      color]) =>
      element("p", { class: "brandfont" }, element("i", { style: `background: ${fillColor(color || "black")}` }),
        element("span", { style: `font-family: ${FONT_STACKS[font]}` }, label), element("small", {}, FONTS[font])))),
    ...pictureParts(side, style, mayEdit),
    part("slides", "Готовые слайды", fitting.length ? fitting.map(slide => slideCard(side, slide))
      : element("p", { class: "muted" }, "Выберите рамку на доске и нажмите +, она станет готовым слайдом для всех"),
    mayEdit ? iconButton("plus", "Выбранную рамку в готовые слайды", () => (frame ? slideForm(screen, frame, knownBrand(), again(side))
      : toast("Сначала выберите на доске одну рамку")), { "data-action": "add_slide" }) : null),
    style.rules ? part("rules", "Правила", element("p", { class: "brandrules" }, style.rules)) : null,
  ].filter(Boolean);
}
