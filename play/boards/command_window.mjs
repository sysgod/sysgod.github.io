// The window of commands: type the name of a tool, a shape, an action or a board and press Enter. Everything comes from the menus that are
// there already, so a new entry of a menu is found here by itself.
import { FRAME_SIZES } from "./shared/objects.mjs";
import { SHAPE_KITS } from "./shared/names.mjs";
import { call, isGuest } from "./api.mjs";
import { toolLabels } from "./own_bar.mjs";
import { element, openDialog } from "./dom.mjs";
import { icon, hasIcon } from "./icons.mjs";

const MOST_SHOWN = 40;

function entriesOf(screen) {
  const { tools, store } = screen;
  const list = [];
  const add = (group, sign, label, run, hint = "") => list.push({ group, sign, label, run, hint });
  const fromMenu = (group, entries) => entries.filter(entry => entry?.label && entry.run)
    .forEach(({ name, icon: sign, label, run, hint }) => add(group, sign || name, label, run, hint));
  if (tools.selection.size && store.canEdit) {
    fromMenu("Выбранное", screen.objectMenu());
  }
  if (store.canEdit) {
    toolLabels().forEach(([name, label]) => add("Инструмент", name, label, () => tools.setTool(name)));
    screen.insertGroups(screen.bar, false).flatMap(([, tiles]) => tiles).filter(tile => !toolLabels().some(([name]) => name === tile.name))
      .forEach(({ name, label, run }) => add("Добавить", name, label, run));
    Object.entries(FRAME_SIZES).forEach(([size, { label, width, height }]) => add("Рамка", "frame", `Рамка: ${label}`,
      () => tools.setTool("frame", { size, width, height })));
    Object.values(SHAPE_KITS).forEach(({ label: kit, shapes }) =>
      Object.entries(shapes).forEach(([shape, label]) => add(kit, "shape", label,
      () => tools.setTool("shape", { shape }))));
  }
  fromMenu("Доска", screen.boardMenu());
  return list;
}

// Every word of the question must be there; what begins with it comes first.
export function findCommands(entries, question) {
  const words = question.trim().toLowerCase().split(/\s+/).filter(Boolean);
  const rank = ({ label }) => {
    const name = label.toLowerCase();
    return name.startsWith(words.join(" ")) ? 0 : words.every(word => name.split(/[^\p{L}\p{N}]+/u).some(part => part.startsWith(word)))
      ? 1 : 2;
  };
  return entries.map((entry, index) => ({ entry, index })).filter(({ entry }) =>
    words.every(word => `${entry.label} ${entry.group}`.toLowerCase()
    .includes(word))).sort((first, second) => (words.length ? rank(first.entry) - rank(second.entry) : 0) || first.index - second.index)
    .map(({ entry }) => entry);
}

export function openCommands(screen) {
  let entries = entriesOf(screen);
  let shown = [];
  let current = 0;
  const input = element("input", { type: "search", placeholder: "Инструмент, фигура, действие или доска", "aria-label": "Команда",
    autofocus: true,
    role: "combobox", "aria-expanded": "true", "aria-controls": "commandlist", autocomplete: "off" });
  const list = element("ul", { class: "rows commandlist", id: "commandlist", role: "listbox" });
  const start = entry => {
    close();
    entry?.run();
  };
  const mark = () => [...list.children].forEach((node, index) => {
    node.setAttribute("aria-selected", String(index === current));
    index === current && node.scrollIntoView({ block: "nearest" });
  });
  const show = () => {
    shown = findCommands(entries, input.value).slice(0, MOST_SHOWN);
    current = 0;
    list.replaceChildren(...shown.map((entry, index) =>
      element("li", { role: "option", "data-command": entry.label, onclick: () => start(entry),
      onpointermove: () => {
        if (current !== index) {
          current = index;
          mark();
        }
      } }, icon(hasIcon(entry.sign) ? entry.sign : "arrow_line", 20), element("b", {}, entry.label),
    element("span", { class: "muted" }, entry.hint || entry.group))));
    shown.length || list.append(element("li", { class: "empty" }, "Такого нет. Попробуйте другое слово"));
    mark();
  };
  input.addEventListener("input", show);
  input.addEventListener("keydown", event => {
    const step = { ArrowDown: 1, ArrowUp: -1 }[event.key];
    if (step && shown.length) {
      event.preventDefault();
      current = (current + step + shown.length) % shown.length;
      mark();
    } else if (event.key === "Enter") {
      event.preventDefault();
      shown.length && start(shown[current]);
    }
  });
  const close = openDialog("Команды", [input, list], { wide: false });
  show();
  if (!isGuest()) {
    call("boards", {}).then(({ boards }) => {
      entries = [...entries, ...boards.filter(board => board.id !== screen.boardId).sort((first, second) => second.updated - first.updated)
        .map(board => ({ group: board.project || "Доска", sign: "board", label: board.title, run: () => {
          location.hash = `#/${board.id}`;
        } }))];
      list.isConnected && show();
    }).catch(() => {});
  }
}
