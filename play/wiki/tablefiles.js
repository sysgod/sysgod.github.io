// Files of a cell: load, an address, order by hand, download, a large look (spec WK-02 «Колонки»). grid is the open table (tableview.js).
import { imageAddress } from "./api.js";
import { formDialog, line } from "./asks.js";
import { button, icon, iconButton, make, openDialog, toast } from "./dom.js";
import { resolveTarget } from "./markdown.js";
import { problemText } from "./state.js";

const isPicture = target => /\.(png|jpe?g|webp|gif)$/i.test(target);
const isWeb = target => /^https:\/\//i.test(target);

export function fileLinks(cell) {
  const links = [...String(cell).matchAll(/!?\[([^\]]*)\]\(<?([^)>]+)>?\)/g)].map(match => ({ name: match[1], target: match[2] }));
  return links.length ? links : String(cell).split(",").map(part => part.trim()).filter(Boolean)
    .map(target => ({ name: target.split("/").pop(), target }));
}

export const knownFile = (grid, target) => {
  const path = isWeb(target) ? "" : resolveTarget(target, grid.options.path)?.path;
  return path && grid.options.context.images?.[path.toLowerCase()];
};

export function pictureFrame(grid, target) {
  const id = knownFile(grid, target);
  const frame = make("span", { class: "file-thumb" }, icon("image"));
  if (id) {
    imageAddress(id).then(address => frame.replaceChildren(make("img", { src: address, alt: "" }))).catch(() => {});
  }
  return frame;
}

// A picture as large as the screen, the next and the last one by arrows.
export function openPictures(grid, links, start) {
  let at = start;
  const place = make("div", { class: "picture-large" });
  const words = make("small", { class: "soft" });
  const show = async step => {
    at = (at + step + links.length) % links.length;
    const id = knownFile(grid, links[at].target);
    words.textContent = links.length > 1 ? `${at + 1} из ${links.length}` : "";
    opened.dialog.querySelector("h2").textContent = links[at].name || "Картинка";
    try {
      place.replaceChildren(make("img", { src: await imageAddress(id), alt: links[at].name }));
    } catch (error) {
      place.replaceChildren(make("p", { class: "soft", text: problemText(error) }));
    }
  };
  const isMany = links.length > 1;
  const body = make("div", { class: "dialog-body" }, place, make("div", { class: "actions" },
    isMany ? iconButton("chevron", "Прошлая картинка", () => show(-1), { class: "is-back" }) : null, words,
    isMany ? iconButton("chevron", "Следующая картинка", () => show(1)) : null,
    button("Скачать", () => grid.options.saveFile?.(knownFile(grid, links[at].target), links[at].name), { class: "quiet",
      icon: "download" })));
  const opened = openDialog("Картинка", body, { wide: true });
  opened.dialog.addEventListener("keydown", event => {
    const step = { ArrowLeft: -1, ArrowRight: 1 }[event.key];
    if (step && isMany) {
      show(step);
    }
  });
  show(0);
}

export function showFiles(grid, cell) {
  const links = fileLinks(cell);
  const pictures = links.filter(({ target }) => isPicture(target) && knownFile(grid, target));
  return links.map(link => {
    const id = knownFile(grid, link.target);
    if (pictures.includes(link)) {
      return make("button", { type: "button", class: "file-picture", "aria-label": `Открыть крупно: ${link.name}`, onclick: event => {
        event.stopPropagation();
        openPictures(grid, pictures, pictures.indexOf(link));
      } }, pictureFrame(grid, link.target));
    }
    if (isWeb(link.target)) {
      return make("a", { class: "file-chip", href: link.target, target: "_blank", rel: "noopener noreferrer" }, icon("link"), link.name
        || link.target);
    }
    return make("button", { type: "button", class: "file-chip", disabled: !id, title: id ? "Скачать" : "Файла ещё нет в документах",
      onclick: event => {
      event.stopPropagation();
      grid.options.saveFile?.(id, link.name);
    } }, icon("file"), make("span", { text: link.name }));
  });
}

const cleanName = name => name.replace(/[[\]]/g, "");
// A picture is written as a picture: only such a link is loaded and copied together with its page.
const writeTarget = target => (/[\s()]/.test(target) ? `<${target}>` : target);
export const writeFiles = links => links.map(({ name, target }) =>
  `${isPicture(target) && !isWeb(target) ? "!" : ""}[${cleanName(name)}](${writeTarget(target)})`).join(", ");

export function editFiles(grid, row, column, cell, done) {
  const links = cell ? fileLinks(cell) : [];
  const list = make("div", { class: "file-list" });
  const chooser = make("input", { type: "file", multiple: true, "aria-label": "Выбрать файлы" });
  const address = make("input", { type: "url", "aria-label": "Адрес файла", placeholder: "https://…" });
  const move = (index, step) => () => {
    const [link] = links.splice(index, 1);
    links.splice(index + step, 0, link);
    fill();
  };
  const fill = () => list.replaceChildren(...(links.length ? links.map((entry, index) => make("div", { class: "file-row" },
    isPicture(entry.target) ? pictureFrame(grid, entry.target) : icon("file"), make("b", { text: entry.name || entry.target }),
    index ? iconButton("up", `Выше: ${entry.name}`, move(index, -1)) : null,
    index < links.length - 1 ? iconButton("down", `Ниже: ${entry.name}`, move(index, 1)) : null,
    knownFile(grid, entry.target) ? iconButton("download", `Скачать: ${entry.name}`, () =>
      grid.options.saveFile?.(knownFile(grid, entry.target), entry.name)) : null,
    iconButton("close", `Убрать: ${entry.name}`, () => {
      links.splice(index, 1);
      fill();
    }))) : [make("p", { class: "soft", text: "Файлов пока нет" })]));
  fill();
  // A chosen file is loaded at once: it stands in the list and can be moved before the window is saved.
  chooser.addEventListener("change", async () => {
    chooser.disabled = true;
    for (const file of [...chooser.files]) {
      try {
        const saved = await grid.options.upload(file);
        links.push({ name: file.name, target: saved.target });
        fill();
      } catch (error) {
        toast(`${file.name}: ${problemText(error)}`);
      }
    }
    chooser.value = "";
    chooser.disabled = false;
  });
  formDialog(column.name, [list, grid.options.upload ? line("С устройства", chooser) : null, line("Или по адресу",
    address)].filter(Boolean),
    "Сохранить", () => {
      const typed = address.value.trim();
      if (typed && !isWeb(typed)) {
        toast("Адрес начинается с https://");
        return false;
      }
      return grid.saveCell(row, column, writeFiles(typed ? [...links, { name: typed.split("/").pop() || typed, target: typed }] : links));
    }, { onclose: done });
}
