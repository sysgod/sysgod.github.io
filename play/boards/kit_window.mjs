// The window of own shapes: kits are gathered from SVG files and chosen things of a board, named, opened to the studio, taken out and
// brought in as files (spec BD-03 §21).
import { blobToAddress, call, isGuest } from "./api.mjs";
import { confirmDialog, element, field, formDialog, iconButton, openDialog, openMenu, pickFiles, saveFile, toast } from "./dom.mjs";
import { button, guarded } from "./page_parts.mjs";
import { forgetKits, ownFace, readOwnKits } from "./shape_shelf.mjs";

const FILES = ".svg,.vssx,.xml,.json,.drawio,image/svg+xml";
const OUTLINE = ["outline", "outlineLines", "outlineMarks", "width", "height"];

async function bringFiles(kit) {
  const files = await pickFiles(FILES, true);
  const failed = [];
  let into = kit;
  for (const file of files) {
    try {
      const address = await blobToAddress(file);
      const made = await call("kit_load", { name: file.name, data: address.slice(address.indexOf(",") + 1),
        ...(into ? { kit: into } : {}) });
      into = into || (/\.svg$/i.test(file.name) ? made.id : "");
    } catch (error) {
      failed.push(error.message);
    }
  }
  if (failed.length) {
    toast(failed.join(" "), { isBad: true });
  } else if (files.length) {
    toast(files.length === 1 ? "Файл загружен" : `Загружено файлов: ${files.length}`);
  }
}

// Things of the board that have an outline of their own go into a kit as they are.
const ownThings = screen => (screen?.tools.selected || []).filter(object => object.type === "shape" && object.shape === "own")
    .map(object => ({
  name: (object.text || "Фигура").slice(0, 80), ...Object.fromEntries(OUTLINE.filter(name => object[name] !== undefined)
    .map(name => [name, object[name]])) }));

export function openKits(screen) {
  const box = element("div", { class: "stack", "data-part": "kits" });
  const again = async () => {
    forgetKits();
    await fill();
  };
  const act = run => guarded(async () => {
    await run();
    await again();
  });
  const rename = (label, value, run) => formDialog(label,
    [field("Название", element("input", { name: "name", value, required: true, maxlength: 80 }))],
    "Сохранить", async ({ name }) => {
      await run(name);
      await again();
    });
  const save = (kit, shapes) => call("kit_save", { kit: kit.id, content: { shapes } });
  const file = async (kit, format) => {
    const made = await call("kit_file", { kit: kit.id, format });
    saveFile(made.name, new Blob([made.text], { type: made.type }));
  };
  const shapeMenu = (kit, index, node) => openMenu(node, [
    { name: "shape-rename", icon: "edit", label: "Переименовать", run: () => rename("Фигура", kit.shapes[index].name, name =>
      save(kit, kit.shapes.map((shape, place) => (place === index ? { ...shape, name } : shape)))) },
    { name: "shape-remove", icon: "trash", label: "Убрать из набора", isBad: true,
      run: act(() => save(kit, kit.shapes.filter((_, place) => place !== index))) },
  ]);
  const kitMenu = (kit, node) => openMenu(node, [
    kit.mine ? { name: "kit-rename", icon: "edit", label: "Переименовать", run: () => rename("Набор", kit.name,
      name => call("kit_save", { kit: kit.id, name })) } : null,
    kit.mine && !isGuest() ? { name: "kit-share", icon: "people", label: kit.shared ? "Закрыть: только для меня" : "Открыть студии",
      run: act(() => call("kit_save", { kit: kit.id, shared: !kit.shared })) } : null,
    { name: "kit-json", icon: "export", label: "Выгрузить файлом", run: guarded(() => file(kit, "json")) },
    { name: "kit-drawio", icon: "export", label: "Выгрузить для draw.io", run: guarded(() => file(kit, "drawio")) },
    kit.mine ? { name: "kit-remove", icon: "trash", label: "Удалить набор", isBad: true,
      run: () => confirmDialog(`Удалить набор «${kit.name}»?`,
      "Фигуры, которые уже стоят на досках, останутся.", "Удалить", act(() => call("kit_remove", { kit: kit.id }))) } : null,
  ]);
  const kitNode = kit => {
    const more = iconButton("more", "Ещё", () => kitMenu(kit, more), { "data-action": "kit-menu" });
    return element("section", { class: "kitbox", "data-kit-id": kit.id, "data-kit-name": kit.name },
      element("header", {}, element("b", {}, kit.name), element("span", { class: "muted" }, kit.mine ? (kit.shared ? "открыт студии"
        : "только мой")
        : `собрал(а) ${kit.owner_name}`), more),
      element("div", { class: "lookrow" }, kit.shapes.map((shape, index) => element("button", { type: "button", class: "tool",
        title: shape.name,
        "aria-label": shape.name, "data-kitshape": shape.name, disabled: !kit.mine, onclick: event => shapeMenu(kit, index,
          event.currentTarget) },
      ownFace(shape))), kit.mine ? iconButton("plus", "Добавить файлы SVG, Visio, draw.io", act(() => bringFiles(kit.id)),
        { "data-action": "kit-add" }) : null),
      kit.mine && things.length ? button(`Добавить выбранное: ${things.length}`, "kit-chosen",
        act(() => call("kit_save", { kit: kit.id, add: things }))) : null);
  };
  const things = ownThings(screen);
  const fill = async () => {
    const kits = await readOwnKits();
    box.replaceChildren(element("p", { class: "muted" },
      "Свои фигуры стоят в общем списке фигур, под готовыми. Их красят, подписывают и соединяют, как обычные."),
      element("div", { class: "actions" }, button("Новый набор", "kit-new", () => rename("Новый набор", "",
        name => call("kit_save", { name, content: { shapes: [] } }))),
        button("Загрузить файл", "kit-load", act(() => bringFiles("")))),
      ...(kits.length ? kits.map(kitNode) : [element("p", { class: "empty" },
        "Своих фигур пока нет. Подойдут SVG, набор Visio (.vssx) и набор draw.io.")]));
  };
  openDialog("Свои фигуры", box, { wide: true });
  fill().catch(error => box.replaceChildren(element("p", { class: "problem" }, error.message)));
}
