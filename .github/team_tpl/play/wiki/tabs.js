// Tabs inside a page: a strip of names above the blocks of the chosen one. In the text they are containers: "::: tabs" with "::: tab Имя".
import { button, icon, iconButton, make, openMenu } from "./dom.js";
import { emojiMenu, formDialog, line } from "./asks.js";
import { newRow, parentOf, rowsOf } from "./rows.js";

const SIGN = /^(\p{Extended_Pictographic}\S*)\s*/u;
const DRAG_START_PX = 5;
const signOf = row => row.value.match(SIGN)?.[1] || "";
const nameOf = row => row.value.replace(SIGN, "").trim();
const keyOf = (path, row, tabs) => `wiki_tab:${path}:${tabs.map(tab => tab.value).join("|").slice(0, 120)}:${row.level || 0}`;

// The strip is drawn after every layout: names, order and count of tabs are read from the rows below.
export function showTabs(row, tabs, view, path) {
  if (!tabs.length) {
    return;
  }
  row.tabs = tabs;
  if (!tabs.includes(row.openTab)) {
    const kept = Number(sessionStorage.getItem(keyOf(path, row, tabs))) || 0;
    row.openTab = tabs[Math.min(kept, tabs.length - 1)];
  }
  tabs.forEach(tab => {
    tab.element.hidden = tab !== row.openTab;
  });
  const strip = row.body.firstChild;
  const canEdit = view.canEdit() && !view.isLocked(row);
  const look = JSON.stringify([tabs.map(tab => [tab.id, tab.value]), tabs.indexOf(row.openTab), canEdit]);
  if (!strip || strip.dataset.look === look) {
    return;
  }
  strip.dataset.look = look;
  strip.replaceChildren(...tabs.map(tab => {
    const isOpen = tab === row.openTab;
    const entry = button("", event => (isOpen && canEdit ? tabMenu(row, tab, view, event.currentTarget) : chooseTab(row, tab, view, path)),
      { role: "tab", class: `quiet ${isOpen ? "is-active" : ""}`, "aria-selected": String(isOpen), data: { tab: tab.id } });
    entry.append(...[signOf(tab) ? make("i", { text: signOf(tab) }) : null, make("span", { text: nameOf(tab) || "Вкладка" }),
      isOpen && canEdit ? icon("chevron") : null].filter(Boolean));
    if (canEdit) {
      entry.addEventListener("pointerdown", event => dragTab(row, tab, view, event));
    }
    return entry;
  }), ...(canEdit ? [iconButton("plus", "Добавить вкладку", () => addTab(row, view, path), { data: { role: "tab-add" } })] : []));
}

export const drawStrip = () => make("div", { class: "tab-strip", role: "tablist" });

export function chooseTab(row, tab, view, path) {
  row.openTab = tab;
  sessionStorage.setItem(keyOf(path, row, row.tabs), String(row.tabs.indexOf(tab)));
  showTabs(row, row.tabs, view, path);
}

function rename(row, tab, view) {
  let sign = signOf(tab);
  const field = make("input", { value: nameOf(tab), maxlength: "80", "aria-label": "Имя вкладки" });
  const mark = button(sign || "Выбрать", event => emojiMenu(event.currentTarget, next => {
    sign = next;
    mark.textContent = next || "Выбрать";
  }, { canClear: true }), { type: "button", data: { role: "tab-sign" } });
  formDialog("Вкладка", [line("Имя", field), line("Значок", mark)], "Готово", () =>
    view.change(tab, { value: `${sign} ${field.value.trim() || "Вкладка"}`.trim() }));
}

function tabMenu(row, tab, view, anchor) {
  const at = row.tabs.indexOf(tab);
  openMenu(anchor, [
    { label: "Имя и значок", icon: "edit", role: "tab-rename", run: () => rename(row, tab, view) },
    { label: "Сделать копию", icon: "copy", role: "tab-copy", run: () => view.tabs.copy(tab) },
    at > 0 ? { label: "Передвинуть влево", icon: "move", role: "tab-left", run: () => view.tabs.move(tab, row.tabs[at - 1], true) } : null,
    at < row.tabs.length - 1 ? { label: "Передвинуть вправо", icon: "move", role: "tab-right",
      run: () => view.tabs.move(tab, row.tabs[at + 1], false) } : null,
    row.tabs.length > 1 ? { label: "Удалить вкладку", icon: "trash", danger: true, role: "tab-delete",
    run: () => view.tabs.remove(tab) } : null,
  ], { label: "Вкладка" });
}

function addTab(row, view, path) {
  const [first] = view.tabs.add(row.tabs[row.tabs.length - 1], rowsOf(`::: tab Вкладка ${row.tabs.length + 1}\n:::\n`));
  chooseTab(row, first, view, path);
  view.tabs.focus(first);
}

function dragTab(row, tab, view, start) {
  if (start.button) {
    return;
  }
  let goal = null;
  const move = event => {
    if (Math.abs(event.clientX - start.clientX) < DRAG_START_PX && !goal) {
      return;
    }
    const over = document.elementFromPoint(event.clientX, start.clientY)?.closest?.("[data-tab]");
    row.body.querySelectorAll(".is-target").forEach(entry => entry.classList.remove("is-target"));
    const target = row.tabs.find(entry => String(entry.id) === over?.dataset.tab);
    goal = target ? { target, isBefore: row.tabs.indexOf(target) < row.tabs.indexOf(tab) } : goal;
    over?.classList.add("is-target");
  };
  const stop = () => {
    document.removeEventListener("pointermove", move);
    document.removeEventListener("pointerup", stop);
    document.removeEventListener("pointercancel", stop);
    row.body.querySelectorAll(".is-target").forEach(entry => entry.classList.remove("is-target"));
    if (goal && goal.target !== tab) {
      document.addEventListener("click", event => event.stopPropagation(), { capture: true, once: true });
      setTimeout(() => view.tabs.move(tab, goal.target, goal.isBefore));
    }
  };
  document.addEventListener("pointermove", move);
  document.addEventListener("pointerup", stop);
  document.addEventListener("pointercancel", stop);
}

// What the strip asks of the editor.
export function tabWork(editor) {
  const group = row => editor.groupOf(row);
  return {
    copy(tab) {
      const rows = editor.allRows();
      const parent = parentOf(rows, rows.indexOf(tab));
      const added = rowsOf(editor.markdownOf(group(tab)));
      added[0].value = `${added[0].value} (копия)`;
      added[0].isChanged = true;
      parent.openTab = added[0];
      editor.addBelow(tab, ...added);
    },
    move(tab, target, isBefore) {
      editor.remember();
      const rows = editor.allRows();
      const moved = group(tab);
      rows.splice(rows.indexOf(tab), moved.length);
      const edge = isBefore ? rows.indexOf(target) : rows.indexOf(group(target)[group(target).length - 1]) + 1;
      rows.splice(edge, 0, ...moved);
      editor.arrange();
      editor.changed();
    },
    remove(tab) {
      editor.removeRows([tab]);
      editor.arrange();
      editor.changed();
    },
    add(last, rows) {
      rows.splice(1, 0, newRow({ kind: "paragraph" }));
      editor.addBelow(last, ...rows);
      return rows;
    },
    focus(tab) {
      const rows = editor.allRows();
      editor.focusRow(rows[rows.indexOf(tab) + 1], 0);
    },
  };
}
