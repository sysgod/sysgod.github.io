// The shelf of files (spec BD-03 §22): pictures, sound, video and documents kept once and taken onto any board. Own and common ones.
import { call, readPicture } from "./api.mjs";
import { element, field, formDialog, iconButton, openDialog, toast } from "./dom.mjs";
import { icon } from "./icons.mjs";
import { choose, guarded } from "./page_parts.mjs";

const KINDS = [["", "Всё"], ["picture", "Картинки"], ["sound", "Звук"], ["video", "Видео"], ["document", "Документы"]];
const SEARCH_DELAY = 250;

export function putOnShelf(screen, object) {
  const name = element("input", { name: "name", maxlength: 200, required: true, value: object.name || object.text || "", autofocus: true });
  const shared = element("input", { type: "checkbox", name: "shared", checked: true });
  formDialog("Положить на полку", [field("Название", name), element("label", { class: "check" }, shared, "видна всей студии")], "Положить",
      async () => {
    await call("shelf_put", { board: screen.boardId, object: object.id, name: name.value.trim(), shared: shared.checked });
    toast("Файл на полке. Он останется там, даже если доску удалят");
  });
}

export function openShelfWindow(screen) {
  const list = element("div", { class: "shelffiles", "data-part": "shelf" });
  const addresses = [];
  let turn = 0;
  let type = "";
  const query = element("input", { type: "search", placeholder: "Найти по названию", "aria-label": "Найти файл", oninput: () => {
    clearTimeout(turn);
    turn = setTimeout(load, SEARCH_DELAY);
  } });
  const face = file => {
    const picture = element("span", { class: "shelfface" }, icon(file.type.startsWith("image/") ? "picture" : "file", 30));
    if (file.type.startsWith("image/")) {
      readPicture(file.id).then(blob => {
        const address = URL.createObjectURL(blob);
        addresses.push(address);
        picture.replaceChildren(element("img", { src: address, alt: "" }));
      }, () => {});
    }
    return picture;
  };
  const take = file => guarded(async () => {
    const area = screen.view.visibleArea;
    const { id } = await call("shelf_take", { board: screen.boardId, file: file.id, x: Math.round(area.x + area.width / 2),
      y: Math.round(area.y + area.height / 2) });
    close();
    await screen.store.hurry();
    screen.tools.setTool("select");
    screen.store.objects.has(id) && screen.tools.select([id]);
    toast(`«${file.name}» на доске`);
  });
  const ownButtons = file => [
    iconButton("edit", "Переименовать", () => {
      const name = element("input", { name: "name", maxlength: 200, required: true, value: file.name, autofocus: true });
      const shared = element("input", { type: "checkbox", checked: file.shared });
      formDialog("Файл на полке", [field("Название", name), element("label", { class: "check" }, shared, "виден всей студии")],
          "Сохранить", async () => {
        await call("shelf_change", { file: file.id, name: name.value.trim(), shared: shared.checked });
        load();
      });
    }, { class: "tool small", "data-action": "shelf-edit" }),
    iconButton("trash", "Убрать с полки. На досках файл останется", guarded(async () => {
      await call("shelf_remove", { file: file.id });
      load();
    }, "Убрано с полки"), { class: "tool small", "data-action": "shelf-remove" })];
  const row = file => element("article", { class: "shelffile", "data-shelf-file": file.id },
    element("button", { type: "button", class: "shelftake", "data-action": "shelf-take", title: `Поставить на доску: ${file.name}`,
      onclick: take(file) },
      face(file), element("b", {}, file.name), element("small", { class: "muted" }, file.shared ? file.owner_name || "общий"
        : "только мой")),
    file.is_mine ? element("div", { class: "actions" }, ownButtons(file)) : null);
  async function load() {
    try {
      const { files } = await call("shelf_files", { ...(query.value.trim() ? { query: query.value.trim() } : {}),
        ...(type ? { type } : {}) });
      list.replaceChildren(...(files.length ? files.map(row) : [element("p", { class: "muted" }, query.value || type
        ? "Такого файла на полке нет."
        : "Полка пуста. Выберите на доске картинку, звук или документ и нажмите «На полку».")]));
    } catch (error) {
      list.replaceChildren(element("p", { class: "problem" }, error.message));
    }
  }
  const close = openDialog("Сохранённые файлы", element("div", { class: "stack" }, element("div", { class: "actions" }, query,
    choose(KINDS, "", value => {
      type = value;
      load();
    }, { "aria-label": "Какие файлы", "data-action": "shelf-kind" })), list),
      { wide: true, onClose: () => addresses.forEach(URL.revokeObjectURL) });
  load();
}
