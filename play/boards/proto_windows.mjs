// Windows and panels of a prototype: where a part leads, what is written in it, the look of all screens, earlier looks, files.
import { FONTS } from "./shared/objects.mjs";
import { DEVICES, viewOf } from "./shared/proto_devices.mjs";
import { cellsOf, entriesOf, letterOf, PARTS } from "./shared/proto_parts.mjs";
import { iconParts, ICONS } from "./shared/proto_icons.mjs";
import { SKIN_FIELDS, SKIN_WORDS, SKINS, skinOf } from "./shared/proto_skins.mjs";
import { WAYS } from "./shared/kinds_prototypes.mjs";
import { partsOfScreen, screensOf } from "./shared/proto_screens.mjs";
import { filesOf, prototypeHtml } from "./shared/proto_page.mjs";
import { buildPdf } from "./shared/pdf.mjs";
import { zip } from "./shared/zip.mjs";
import { blobToAddress, call, readPicture } from "./api.mjs";
import { element, field, formDialog, openDialog, pickFiles, saveFile, timeAgo, toast } from "./dom.mjs";
import { askQuality, picturesIn } from "./doc_files.mjs";
import { title } from "./look_menus.mjs";
import { guarded } from "./page_parts.mjs";
import { uploadAll } from "./pictures.mjs";
import { goalChanges, screenOf, shapeIt } from "./proto_hands.mjs";
import { paintSlide } from "./slide_picture.mjs";
import { assertTake } from "./take_guard.mjs";
import { closedWords, leavingFor } from "./closed_ticks.mjs";

const SPACE = "http://www.w3.org/2000/svg";
const POINTS_IN_PIXEL = 0.75;

const option = (value, label, chosen) => element("option", { value, selected: value === chosen }, label);
const select = (name, options, chosen, run) => element("select", { "data-proto": name, onchange: event => run(event.currentTarget.value) },
  options.map(([value, label]) => option(value, label, chosen)));

export function iconFace(name, side = 24) {
  const picture = document.createElementNS(SPACE, "svg");
  Object.entries({ viewBox: "0 0 24 24", width: side, height: side, "aria-hidden": "true" }).forEach(([key, value]) => picture.setAttribute(key, value));
  for (const { path, fill, stroke, strokeWidth } of iconParts(name, 0, 0, 24, "currentColor")) {
    const line = document.createElementNS(SPACE, "path");
    Object.entries({ d: path, fill: fill || "none", stroke, "stroke-width": strokeWidth, "stroke-linecap": "round", "stroke-linejoin": "round" })
      .forEach(([key, value]) => line.setAttribute(key, value));
    picture.append(line);
  }
  return picture;
}

// ---------------------------------------------------------------- where it leads

export const goalPanel = (screen, id) => ({ refresh }) => {
  const { store } = screen;
  const part = store.objects.get(id);
  const sheet = screenOf(store, part);
  const prototype = sheet && store.objects.get(sheet.frame);
  if (!prototype) {
    return [element("p", { class: "muted" }, "Переходы работают у частей, которые лежат на экране прототипа.")];
  }
  const goals = [["", "никуда"], ["back", "на прошлый экран"], ...screensOf(prototype, store.objects).filter(entry => entry.id !== sheet.id)
    .map((entry, index) => [entry.id, `${entry.text || `Экран ${index + 1}`}`])];
  const lead = index => goal => {
    store.edit(goalChanges(store.objects.get(id), goal, index));
    refresh();
  };
  const cells = cellsOf(part);
  const entries = PARTS[part.piece].cells === "dots" ? [] : entriesOf(part);
  return [title("Нажатие ведёт"), field(entries.length ? "Вся часть" : "Куда", select("goal", goals, part.goTo || "", lead(-1))),
    ...entries.slice(0, cells.length).map((entry, index) => (entry.text || entry.icon ? field(entry.text || ICONS[entry.icon]?.label || `Строка ${index + 1}`,
      select(`goal-${index}`, goals, part.goItems?.[index] || "", lead(index))) : null)),
    part.goTo || part.goItems ? field("Экран сменится", select("way", Object.entries(WAYS), part.goBy || "none", way => {
      store.edit([{ id, set: { goBy: way === "none" ? null : way } }]);
      refresh();
    })) : null];
};

// ---------------------------------------------------------------- what is in it

const HAS_ICON = ["counter", "big_button", "popup", "bar_progress", "reward", "round_button", "timer", "icon_button", "icon", "button", "field", "toast"];
const HAS_PICTURE = ["picture", "avatar", "video", "card", "reward", "popup"];
const SWITCHED = { counter: "Плюс рядом", check: "Отмечено", toggle: "Включено" };
const COUNTED = { bar_progress: ["Заполнено, %", 100], progress: ["Заполнено, %", 100], slider: ["Положение, %", 100], stars: ["Звёзд", 3], rating: ["Звёзд", 5],
  level_map: ["Пройдено уровней", 6], stepper: ["Число", 9999] };

export const partPanel = (screen, id) => ({ close, refresh }) => {
  const { store } = screen;
  const part = store.objects.get(id);
  const { piece } = part;
  const change = set => {
    store.edit([{ id, set }]);
    refresh();
  };
  const isPicked = !!PARTS[piece].cells && PARTS[piece].live === "pick";
  const lines = element("textarea", { rows: Math.min(8, (part.partItems || []).length + 1), "data-proto": "items", "aria-label": "Строки" });
  lines.value = (part.partItems || []).join("\n");
  lines.addEventListener("change", () => {
    const items = lines.value.split("\n").map(entry => entry.trim()).filter(Boolean).slice(0, 24);
    change({ partItems: items, ...(part.goItems ? { goItems: items.map((_, index) => part.goItems[index] || "") } : {}) });
  });
  const [counted, most] = COUNTED[piece] || [];
  const text = element("textarea", { rows: 2, "data-proto": "text", "aria-label": "Слова", maxlength: 2000 });
  text.value = part.text || "";
  text.addEventListener("change", () => change({ text: text.value.trim() }));
  return [title(PARTS[piece].label),
    PARTS[piece].set.text !== undefined || part.text ? field("Слова", text) : null,
    part.partItems ? [field("Строки, каждая с новой", lines), element("p", { class: "muted hintline" }, "Со значком и подписью: значок|Слова|подпись. "
      + "Значки: coin, gem, home, gear, gift…")] : null,
    isPicked && part.partItems ? field("Выбрано сначала", select("chosen", part.partItems.map((entry, index) => [String(index),
      entriesOf(part)[index].text || entry]), String(part.partValue ?? 0), value => change({ partValue: Number(value) }))) : null,
    counted ? field(counted, element("input", { type: "number", min: 0, max: most, value: String(part.partValue ?? 0), "data-proto": "value",
      onchange: event => change({ partValue: Math.max(0, Math.min(most, Number(event.currentTarget.value) || 0)) }) })) : null,
    SWITCHED[piece] ? element("label", { class: "check" }, element("input", { type: "checkbox", checked: !!part.isOn, "data-proto": "on",
      onchange: event => change({ isOn: event.currentTarget.checked }) }), SWITCHED[piece]) : null,
    field("Размер букв", element("input", { type: "number", min: 6, max: 400, value: String(letterOf(part)), "data-proto": "letters",
      onchange: event => change({ textSize: Math.max(6, Math.min(400, Number(event.currentTarget.value) || 16)) }) })),
    HAS_PICTURE.includes(piece) ? element("div", { class: "actions" }, element("button", { type: "button", class: "ghost", "data-proto": "picture", onclick: () => {
      close();
      choosePicture(screen, id);
    } }, part.file ? "Другая картинка" : "Картинка"), part.file ? element("button", { type: "button", class: "ghost", "data-proto": "no-picture",
      onclick: () => change({ file: null }) }, "Без картинки") : null) : null,
    HAS_ICON.includes(piece) ? [title("Значок"), element("div", { class: "protoicons" }, Object.entries(ICONS).map(([name, { label }]) => element("button",
      { type: "button", class: "tool", title: label, "aria-label": label, "aria-pressed": String(part.partIcon === name), "data-icon": name,
        onclick: () => change({ partIcon: part.partIcon === name && !["icon", "icon_button", "round_button"].includes(piece) ? null : name }) },
      iconFace(name))))] : null];
};

// A picture that is on the board already, or one from the computer.
export function choosePicture(screen, id) {
  const { store } = screen;
  const put = file => store.edit([{ id, set: { file } }]);
  const files = [...new Map([...store.objects.values()].filter(object => object.type === "picture" && object.file).map(object => [object.file, object])).values()]
    .slice(0, 60);
  const close = openDialog("Картинка", [element("button", { type: "button", class: "primary", "data-proto": "upload", onclick: async () => {
    const [file] = await pickFiles("image/*");
    if (file) {
      close();
      const { uploaded, failed } = await uploadAll(screen.boardId, [{ file }]);
      uploaded.length ? put(uploaded[0].file) : toast(`Не загружено: ${failed[0]?.message || "файл не подошёл"}`, { isBad: true });
    }
  } }, "С компьютера"), files.length ? element("h3", {}, "С этой доски") : null, element("div", { class: "protopictures" }, files.map(object => {
    const image = element("img", { alt: object.text || object.name || "Картинка доски", loading: "lazy" });
    readPicture(object.file).then(blobToAddress).then(address => {
      image.src = address;
    }).catch(() => {});
    return element("button", { type: "button", "data-file": object.file, onclick: () => {
      close();
      put(object.file);
    } }, image);
  }))].filter(Boolean));
}

// ---------------------------------------------------------------- a screen

export const screenPanel = (screen, id) => ({ refresh }) => {
  const { store } = screen;
  const sheet = store.objects.get(id);
  const shape = given => {
    shapeIt(screen, store.objects.get(id), given);
    refresh();
  };
  const { height } = viewOf(sheet);
  const chip = (name, isOn, label, run) => element("button", { type: "button", class: "chip", "aria-pressed": String(isOn), "data-shape-screen": name,
    onclick: run }, label);
  return [title("Устройство"), element("div", { class: "scopes" }, Object.entries(DEVICES).map(([name, { label }]) => chip(name, sheet.device === name, label,
    () => shape({ device: name })))),
  title("Положение"), element("div", { class: "scopes" }, chip("upright", !sheet.isTurned, sheet.device === "computer" ? "Лёжа" : "Стоя", () =>
    shape({ turned: false })), chip("turned", !!sheet.isTurned, sheet.device === "computer" ? "Стоя" : "На боку", () => shape({ turned: true }))),
  title("Высота"), element("div", { class: "scopes" }, [1, 1.5, 2, 3].map(share => chip(`high${share}`, Math.abs(sheet.height - height * share) < 2,
    share === 1 ? "Как экран" : `В ${String(share).replace(".", ",")} раза`, () => shape({ height: Math.round(height * share) })))),
  element("p", { class: "muted hintline" }, "Длинный экран в просмотре прокручивается. Высоту можно и потянуть за угол.")];
};

// ---------------------------------------------------------------- the look of all screens

export const lookPanel = (screen, id) => ({ close, refresh }) => {
  const { store } = screen;
  const prototype = store.objects.get(id);
  const skin = skinOf(prototype);
  const change = set => {
    store.edit([{ id, set }]);
    refresh();
  };
  const cleared = Object.fromEntries(Object.values(SKIN_FIELDS).map(name => [name, null]));
  return [title("Готовый вид"), element("div", { class: "protoskins" }, Object.entries(SKINS).map(([name, look]) => element("button", { type: "button",
    class: "protoskin", "data-skin": name, "aria-pressed": String((prototype.skin || "plain") === name), onclick: () => change({ skin: name, ...cleared }) },
  element("span", { class: "skinface", style: `background:${look.ground};border-color:${look.line}` }, element("i", { style: `background:${look.accent}` }),
    element("i", { style: `background:${look.plate}` })), look.label))),
  title("Свои цвета"), ["accent", "ground", "plate", "ink", "line"].map(name => element("label", { class: "protocolor" }, element("span", {}, SKIN_WORDS[name]),
    element("input", { type: "color", value: skin[name], "data-skin-color": name, onchange: event => change({ [SKIN_FIELDS[name]]: event.currentTarget.value }) }))),
  field(SKIN_WORDS.font, select("font", Object.entries(FONTS), skin.font, font => change({ skinFont: font }))),
  field(SKIN_WORDS.round, element("input", { type: "range", min: 0, max: 40, value: String(skin.round), "data-proto": "round",
    onchange: event => change({ skinRound: Number(event.currentTarget.value) }) })),
  element("button", { type: "button", class: "ghost", "data-proto": "from-site", onclick: () => {
    close();
    askSite(screen, id);
  } }, "Взять вид с сайта")];
};

export function askSite(screen, id) {
  formDialog("Вид с сайта", [element("p", { class: "muted" }, "Берутся только цвета, шрифт и скругление. Слова и картинки сайта не копируются."),
    field("Адрес", element("input", { name: "url", type: "url", placeholder: "https://", required: true }))], "Взять вид", async ({ url }) => {
    const { look, site } = await call("site_look", { url: url.trim() });
    const { store } = screen;
    store.edit([{ id, set: { skin: "plain", ...Object.fromEntries(Object.entries(look).map(([name, value]) => [SKIN_FIELDS[name], value])) } }]);
    toast(`Вид взят с ${site}`, { action: "Вернуть прежний", onAction: () => store.undo() });
  });
}

// ---------------------------------------------------------------- earlier looks

const FACE = 260;
function versionFace(screen, { prototype: id, objects }) {
  const map = new Map(objects.map(object => [object.id, object]));
  const prototype = map.get(id);
  return element("div", { class: "versionscreens" }, screensOf(prototype, map).slice(0, 12).map(sheet => {
    const canvas = element("canvas", { width: FACE, height: Math.round(FACE * sheet.height / sheet.width), role: "img", "aria-label": sheet.text || "Экран" });
    const plain = new Map(map).set(id, { ...prototype, hidesLinks: true });
    paintSlide(canvas, sheet, plain, { picture: file => screen.view.pictureOf(file), things: partsOfScreen(sheet, plain) });
    return element("figure", {}, canvas, element("figcaption", {}, sheet.text || "Экран"));
  }));
}

export async function openVersions(screen, id) {
  const { boardId, store } = screen;
  const given = { board: boardId, prototype: id };
  const { versions } = await call("prototype_versions", given);
  const show = element("div", { class: "versionshow" }, element("p", { class: "muted" }, versions.length ? "Выберите, что посмотреть"
    : "Прежних видов ещё нет. Они сохраняются сами, пока прототип меняют, и здесь по кнопке."));
  const list = element("ul", { class: "rows versionlist" }, versions.map(version => element("li", {}, element("button", { type: "button", class: "row",
    "data-look": version.id, onclick: guarded(async () => {
      const look = await call("prototype_version", { ...given, version: version.id });
      show.replaceChildren(versionFace(screen, look), store.canEdit && !store.objects.get(id)?.locked && store.mayRestore !== false
        ? element("button", { type: "button", class: "primary", "data-action": "look-back", onclick: guarded(async () => {
          await call("prototype_back", { ...given, version: version.id });
          store.hurry();
          close();
          toast("Прежний вид вернулся. Тот, что был, тоже в списке");
        }) }, "Вернуть этот вид") : "");
    }) }, element("b", {}, version.title || "Сохранилось само"), element("span", { class: "muted" }, `${version.author_name}, ${timeAgo(version.created)}, `
      + `экранов: ${version.screens}`)))));
  const close = openDialog("Прежние виды", [store.canEdit ? element("button", { type: "button", class: "ghost", "data-action": "look-keep", onclick: () => {
    close();
    formDialog("Запомнить вид", [field("Название", element("input", { name: "title", maxlength: 120, placeholder: "До новых кнопок" }))], "Запомнить",
      async ({ title: words }) => {
        await call("prototype_keep", { ...given, title: words });
        toast("Вид сохранён");
      });
  } }, "Запомнить нынешний") : null, element("div", { class: "versionwindow" }, list, show)].filter(Boolean), { wide: true });
}

// ---------------------------------------------------------------- files

async function sheetBlob(sheet, prototype, given, sharp, type) {
  const objects = new Map(given).set(prototype.id, { ...prototype, hidesLinks: true });
  const things = partsOfScreen(sheet, objects);
  const picture = await picturesIn([sheet, ...things].map(thing => thing.file).filter(Boolean));
  const canvas = document.createElement("canvas");
  Object.assign(canvas, { width: Math.round(sheet.width * sharp), height: Math.round(sheet.height * sharp) });
  paintSlide(canvas, sheet, objects, { picture, things });
  return { blob: await new Promise(resolve => canvas.toBlob(resolve, type, 0.9)), across: canvas.width, down: canvas.height };
}

const nameOf = prototype => prototype.text || "Прототип";
// Every file of a prototype takes its things from here: what lies in closed frames, or is drawn from them, stays on the board. The
// prototype itself goes by the hand of the person who has pressed (closed_ticks.mjs).
const leavingWith = (screen, prototype) => {
  const { objects, out } = leavingFor(screen.store.objects, [prototype]);
  const count = out.filter(frame => objects.has(frame.frame)).length;
  return { objects, tellClosed: () => count && toast(`Не вошло: ${closedWords(count)}`) };
};
const shown = (prototype, objects) => {
  const screens = screensOf(prototype, objects).filter(sheet => !sheet.hidden);
  if (!screens.length) {
    throw new Error("в прототипе ещё нет экранов");
  }
  return screens;
};

export async function savePicture(screen, sheet) {
  assertTake("export", "png");
  const prototype = screen.store.objects.get(sheet.frame);
  const { objects, tellClosed } = leavingWith(screen, prototype);
  const { blob } = await sheetBlob(sheet, prototype, objects, sheet.width > 1000 ? 1 : 2, "image/png");
  saveFile(`${sheet.text || "Экран"}.png`, blob);
  tellClosed();
}

// Several pictures go as one archive: a browser stops a page that saves many files at once.
async function savePictures(screen, prototype) {
  assertTake("export", "png");
  const { objects, tellClosed } = leavingWith(screen, prototype);
  const screens = shown(prototype, objects);
  const files = [];
  for (const sheet of screens) {
    toast(`Готовлю картинки: ${files.length + 1} из ${screens.length}`);
    const { blob } = await sheetBlob(sheet, prototype, objects, sheet.width > 1000 ? 1 : 2, "image/png");
    const name = (sheet.text || "Экран").replace(/[\\/:*?"<>|]/g, " ").trim().slice(0, 80);
    files.push([`${String(files.length + 1).padStart(2, "0")} ${name}.png`, new Uint8Array(await blob.arrayBuffer())]);
  }
  saveFile(`${nameOf(prototype)}, экраны.zip`, new Blob([await zip(files)], { type: "application/zip" }));
  tellClosed();
}

async function savePdf(screen, prototype, sharp) {
  assertTake("export", "pdf");
  const { objects, tellClosed } = leavingWith(screen, prototype);
  const screens = shown(prototype, objects);
  const pages = [];
  for (const sheet of screens) {
    toast(`Готовлю PDF: ${pages.length + 1} из ${screens.length}`);
    const share = sheet.width > 1000 ? 0.5 : 1;
    const { blob, across, down } = await sheetBlob(sheet, prototype, objects, sharp * share, "image/jpeg");
    pages.push({ jpeg: new Uint8Array(await blob.arrayBuffer()), across, down, width: sheet.width * share * POINTS_IN_PIXEL,
      height: sheet.height * share * POINTS_IN_PIXEL });
  }
  saveFile(`${nameOf(prototype)}.pdf`, new Blob([buildPdf(pages, { title: nameOf(prototype) })], { type: "application/pdf" }));
  tellClosed();
}

async function saveHtml(screen, prototype) {
  assertTake("export", "html");
  const { objects, tellClosed } = leavingWith(screen, prototype);
  shown(prototype, objects);
  const pictures = new Map();
  let lost = 0;
  for (const file of filesOf(prototype, objects)) {
    try {
      pictures.set(file, await blobToAddress(await readPicture(file)));
    } catch (error) {
      lost += 1;
    }
  }
  saveFile(`${nameOf(prototype)}.html`, new Blob([prototypeHtml(prototype, objects, { pictures })], { type: "text/html" }));
  tellClosed();
  lost && toast(`Картинок не загрузилось: ${lost}. В файле на их месте пусто`, { isBad: true });
}

export function openFiles(screen, prototype) {
  const row = (name, words, about, run) => element("button", { type: "button", class: "template", "data-proto-file": name, onclick: guarded(async () => {
    close();
    await run();
  }) }, element("b", {}, words), element("span", { class: "muted" }, about));
  const close = openDialog("Скачать прототип", element("div", { class: "templates" },
    row("html", "HTML", "один файл: открывается двойным нажатием, переходы и поля работают, сеть не нужна", () => saveHtml(screen, prototype)),
    row("png", "Картинки PNG", "каждый экран отдельной картинкой, все в одном архиве", () => savePictures(screen, prototype)),
    row("pdf", "PDF", "экран на страницу", async () => askQuality("PDF: качество", sharp => savePdf(screen, prototype, sharp)))));
}
