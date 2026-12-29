// The fields of a row by the arrangement of its table: under the title, at the side, in named parts, in tabs (spec WK-03 «Страница
// строки»). The same drawing serves the window of a row, its own page and the preview in the window of the arrangement.
import { formDialog } from "./asks.js";
import { button, confirmDialog, icon, iconButton, make, openDialog, toast } from "./dom.js";
import { LAYOUT_OPTIONS, MOST_HEADING, readLayout, restOf, seenWhen, writeLayout } from "./rowlayout.js";
import { relativePath } from "./state.js";
import { parseTable, relationNames, setAbout } from "./table.js";
import { editCell, isTyped, READ_ONLY_TYPES, showValue } from "./tablecells.js";
import { followDrag } from "./tablebody.js";
import { cardList, flat, pick, typed } from "./tablesteps.js";

const SEEN_WORDS = { always: "Видно всегда", filled: "Пока не пусто", never: "Скрыто за «Ещё»" };
const TYPE_ICONS = { date: "calendar", person: "person", number: "number", checkbox: "check", relation: "link", link: "link", files: "file",
  status: "columns", select: "list",
  multi: "list", formula: "math", rollup: "sort", button: "button", place: "globe" };
const findColumn = (table, name) => table.columns.find(column => column.name.toLowerCase() === String(name).toLowerCase()
  && !column.isDeleted);

function drawField(grid, find, column, { changed, hasIcons }) {
  const row = find();
  const canEdit = grid.canEdit && !READ_ONLY_TYPES.includes(column.type) && column.type !== "button";
  const place = make("div", { class: "field-value", role: canEdit ? "button" : null, tabindex: canEdit ? "0" : null,
    "aria-label": canEdit ? `${column.name}: изменить` : null }, showValue(grid, row, column));
  if (!place.childNodes.length) {
    place.append(make("span", { class: "soft", text: "Пусто" }));
  }
  const open = event => {
    if (event.target.closest("a, button, input, textarea")) {
      return;
    }
    event.preventDefault();
    editCell(grid, place, find(), column, changed);
  };
  if (canEdit) {
    place.addEventListener("click", open);
    place.addEventListener("keydown", event => {
      if (event.target === place && ["Enter", " "].includes(event.key)) {
        open(event);
      }
    });
  }
  const mark = hasIcons ? column.about?.icon ? make("span", { class: "field-icon", text: column.about.icon }) : icon(TYPE_ICONS[column.type]
    || "text") : null;
  return make("div", { class: `field ${isTyped(column) ? "is-typed" : ""}`, data: { field: column.name } }, make("span",
    { class: "field-name", title: column.about?.note || null },
    mark, make("span", { text: column.name })), place);
}

// The order of the fields that stand in the common list changes by the mouse; on a phone there is the window of the arrangement.
function makeSortable(grid, list, redraw) {
  if (!grid.canEdit) {
    return;
  }
  list.querySelectorAll(":scope > .field").forEach(field => field.querySelector(".field-name").addEventListener("pointerdown", start => {
    if (start.pointerType !== "mouse" || start.button) {
      return;
    }
    let target = null;
    followDrag(start, { onMove(event) {
      field.classList.add("is-dragged");
      target?.classList.remove("is-target");
      target = document.elementsFromPoint(event.clientX, event.clientY).map(element => element.closest(".field")).find(entry => entry
        && entry !== field && list.contains(entry)) || null;
      target?.classList.add("is-target");
    }, onDrop() {
      field.classList.remove("is-dragged");
      target?.classList.remove("is-target");
      if (target) {
        const names = [...list.children].map(entry => entry.dataset.field).filter(name => name && name !== field.dataset.field);
        const isAfter = field.compareDocumentPosition(target) & Node.DOCUMENT_POSITION_FOLLOWING;
        names.splice(names.indexOf(target.dataset.field) + (isAfter ? 1 : 0), 0, field.dataset.field);
        grid.attempt(raw => {
          const table = parseTable(raw);
          return writeLayout(raw, table, { ...readLayout(table), order: names });
        });
        redraw();
      }
    } });
  }));
}

// A relation as a list of its rows: each one opens, a new one may be added through the cell.
function drawRelation(grid, find, part) {
  const column = findColumn(grid.table, part.column);
  if (!column) {
    return make("p", { class: "soft", text: `Нет колонки «${part.column}»` });
  }
  const names = relationNames(find().cells[grid.table.columns.indexOf(column)] || "");
  const place = make("div", { class: "relation-place" });
  return make("div", { class: "relation-list" }, names.map(name => button(name, () => grid.openRelated(column, name), { class: "result",
    icon: "page" })),
    names.length ? null : make("p", { class: "soft", text: "Пока ничего не связано" }), place, grid.canEdit ? button("Связать",
      () => editCell(grid, place, find(), column, () => grid.draw()),
      { class: "quiet small", icon: "plus" }) : null);
}

function drawPart(grid, find, part, tools) {
  if (part.kind === "relation") {
    return drawRelation(grid, find, part);
  }
  if (part.kind === "view") {
    return grid.drawOther ? grid.drawOther(part) : make("p", { class: "soft", text: `Вид «${part.view || part.table}»` });
  }
  return make("div", { class: "row-fields" }, part.names.map(name => findColumn(grid.table,
    name)).filter(Boolean).map(column => drawField(grid, find, column, tools)));
}

// memory keeps the open tab, the panel and «Ещё» while the fields are drawn again.
export function drawRow(grid, find, { changed, memory = {}, table = grid.table } = {}) {
  const layout = readLayout(table);
  const tools = { changed, hasIcons: !layout.options.noicons };
  const redraw = () => changed?.(true);
  const row = find();
  const isFilled = column => {
    const cell = row.cells[table.columns.indexOf(column)];
    return column.type === "checkbox" ? /^\[x\]$/i.test(cell) : ["formula", "rollup", "button"].includes(column.type) || !!cell;
  };
  const fields = names => names.map(name => findColumn(table, name)).filter(Boolean).map(column => drawField(grid, find, column, tools));
  const rest = restOf(table, layout);
  const shown = rest.filter(column => seenWhen(column) === "always" || (seenWhen(column) === "filled" && isFilled(column)));
  const hidden = rest.filter(column => !shown.includes(column));
  const list = make("div", { class: "row-fields is-common" }, shown.map(column => drawField(grid, find, column, tools)));
  makeSortable(grid, list, redraw);
  const tabs = layout.parts.filter(part => part.place === "tab");
  const chosen = tabs.find(part => part.name === memory.tab) || tabs[0];
  const main = make("div", { class: "row-main" }, ...[layout.heading.length ? make("div", { class: "row-heading" }, fields(layout.heading))
    : null, list,
    hidden.length ? make("details", { class: "row-more", open: !!memory.isMore, ontoggle: event => {
      memory.isMore = event.currentTarget.open;
    } }, make("summary", { text: `Ещё полей: ${hidden.length}` }), make("div", { class: "row-fields" }, hidden.map(column => drawField(grid,
      find, column, tools)))) : null,
    ...layout.parts.filter(part => part.place !== "tab").map(part => make("section", { class: `row-part is-${part.place}`,
      data: { part: part.name } }, make("h3", { text: part.name }),
      drawPart(grid, find, part, tools))),
    tabs.length ? make("section", { class: "row-tabs" }, make("div", { class: "view-tabs", role: "tablist" },
      tabs.map(part => make("button", { type: "button", role: "tab",
      class: part === chosen ? "is-active" : "", "aria-selected": String(part === chosen), text: part.name, onclick: () => {
        memory.tab = part.name;
        redraw();
      } }))), drawPart(grid, find, chosen, tools)) : null].filter(Boolean));
  const isClosed = memory.isPanelClosed ?? layout.panel.isClosed;
  const panel = layout.panel.names.length ? make("aside", { class: `row-panel ${isClosed ? "is-closed" : ""}` }, button(isClosed
    ? "Показать панель" : "Скрыть панель", () => {
    memory.isPanelClosed = !isClosed;
    redraw();
  }, { class: "quiet small", icon: "columns", "aria-expanded": String(!isClosed) }), isClosed ? null : make("div", { class: "row-fields" },
    fields(layout.panel.names))) : null;
  return make("div", { class: `row-layout ${panel && !isClosed ? "has-panel" : ""}`,
    data: { options: Object.keys(layout.options).join(" ") } }, main, panel);
}

// ---------------- the window of the arrangement ----------------
const PLACES = [["rest", "В общем списке"], ["heading", "Под заголовком"], ["panel", "В боковой панели"]];
export function layoutDialog(grid, onDone) {
  const { table } = grid;
  const layout = structuredClone(readLayout(table));
  const seen = new Map(table.columns.map(column => [column.name, seenWhen(column)]));
  const order = restOf(table, layout).map(column => column.name);
  const columns = table.columns.slice(1).filter(column => !column.isDeleted);
  const sections = () => layout.parts.filter(part => part.place === "section");
  const placeOf = name => (layout.heading.includes(name) ? "heading" : layout.panel.names.includes(name) ? "panel"
    : sections().some(part => part.names.includes(name)) ? `section ${sections().find(part => part.names.includes(name)).name}` : "rest");
  const preview = make("div", { class: "layout-preview", inert: true });
  const editor = make("div", { class: "form-lines" });
  const sorted = () => [...columns].sort((first, second) => (order.indexOf(first.name) + 1 || 999) - (order.indexOf(second.name) + 1
    || 999));
  const written = raw => {
    const base = [...seen].reduce((text, [name, when]) => (when === seenWhen(table.columns.find(column => column.name === name) || {})
      ? text
      : setAbout(text, name, { visible: when === "always" ? "" : when })), raw);
    return writeLayout(base, parseTable(base), { ...layout, order: order.filter(name => placeOf(name) === "rest") });
  };
  const drawPreview = () => {
    try {
      const next = parseTable(written(grid.source()));
      const row = next.rows[0] || { row: 1, at: -1, cells: next.columns.map(() => "") };
      preview.replaceChildren(make("strong", { text: String(row.cells[0] || "Название").replace(/^\[(.*)\]\(.*\)$/, "$1") }),
        drawRow({ ...grid, table: next, canEdit: false, drawOther: null }, () => row, { table: next }));
      preview.classList.toggle("is-wide", !!layout.options.wide);
    } catch (error) {
      preview.replaceChildren(make("p", { class: "problem", text: error.message }));
    }
  };
  const put = (name, place) => {
    layout.heading = layout.heading.filter(entry => entry !== name);
    layout.panel.names = layout.panel.names.filter(entry => entry !== name);
    sections().forEach(part => {
      part.names = part.names.filter(entry => entry !== name);
    });
    if (place === "heading") {
      if (layout.heading.length >= MOST_HEADING) {
        toast(`Под заголовком помещается до ${MOST_HEADING} полей`);
        return;
      }
      layout.heading.push(name);
    } else if (place === "panel") {
      layout.panel.names.push(name);
    } else if (place !== "rest") {
      sections().find(part => `section ${part.name}` === place)?.names.push(name);
    }
  };
  const fill = () => {
    const places = [...PLACES, ...sections().map(part => [`section ${part.name}`, `В разделе «${part.name}»`])];
    const move = (name, shift) => () => {
      const names = sorted().map(column => column.name);
      const at = names.indexOf(name);
      names.splice(at + shift, 0, ...names.splice(at, 1));
      order.splice(0, order.length, ...names);
      fill();
    };
    const parts = cardList(layout.parts, { name: "Часть", draw: (part, redraw) => partFields(grid, part, () => {
      redraw();
      drawPreview();
    }) });
    parts.element.addEventListener("click", () => setTimeout(drawPreview));
    parts.element.addEventListener("change", drawPreview);
    const addPart = (place, base) => () => {
      const words = { section: "Раздел", tab: "Вкладка", block: "Блок" }[place];
      let number = 1;
      while (layout.parts.some(part => part.place === place && part.name === `${words} ${number}`)) {
        number++;
      }
      layout.parts.push({ place, name: `${words} ${number}`, ...base });
      fill();
    };
    const relation = columns.find(column => column.type === "relation");
    const module = relation ? { kind: "relation", column: relation.name } : { kind: "fields", names: [] };
    editor.replaceChildren(...sorted().map((column, index, list) => make("div", { class: "layout-line", data: { column: column.name } },
      make("strong", { text: column.name }),
      pick(`Где «${column.name}»`, places, placeOf(column.name), value => {
        put(column.name, value);
        fill();
      }), pick(`Когда видно «${column.name}»`, Object.entries(SEEN_WORDS), seen.get(column.name), value => {
        seen.set(column.name, value);
        drawPreview();
      }), make("span", { class: "step-tools" }, index ? iconButton("up", `${column.name} выше`, move(column.name, -1)) : null,
        index < list.length - 1 ? iconButton("down", `${column.name} ниже`, move(column.name, 1)) : null))),
    make("strong", { text: "Разделы, вкладки, блоки" }), parts.element, make("div", { class: "actions is-start" }, button("Раздел",
      addPart("section", { kind: "fields", names: [] }),
      { class: "quiet small", icon: "plus" }), button("Вкладка", addPart("tab", module), { class: "quiet small", icon: "plus" }),
    button("Блок", addPart("block", module), { class: "quiet small", icon: "plus" })), make("strong", { text: "Страница" }),
    ...Object.entries({ ...LAYOUT_OPTIONS }).map(([name, words]) => make("label", { class: "choice" }, make("input", { type: "checkbox",
      checked: !!layout.options[name],
      onchange: event => {
        layout.options[name] = event.target.checked;
        drawPreview();
      } }), make("span", { text: words }))), make("label", { class: "choice" }, make("input", { type: "checkbox",
        checked: layout.panel.isClosed, onchange: event => {
      layout.panel.isClosed = event.target.checked;
      drawPreview();
    } }), make("span", { text: "Боковая панель сначала закрыта" })));
    drawPreview();
  };
  fill();
  const opened = formDialog("Страница строки", [make("p", { class: "soft", text: "Так будут выглядеть все строки таблицы." }), make("div",
    { class: "layout-editor" }, editor, preview)],
    "Сохранить для всех строк", () => {
      const isSaved = grid.attempt(written);
      onDone?.();
      return isSaved;
    }, { wide: true, extra: button("Обычный вид", async () => {
      if (await confirmDialog("Вернуть обычный вид?", "Поля и значения останутся, уйдёт только расстановка.", "Вернуть")) {
        grid.attempt(raw => table.columns.reduce((text, column) => (column.about?.visible ? setAbout(text, column.name, { visible: "" })
          : text), writeLayout(raw, parseTable(raw), null)));
        opened.close();
        onDone?.();
      }
    }, { class: "quiet", icon: "undo", data: { role: "layout-reset" } }) });
}

function partFields(grid, part, redraw) {
  const relations = grid.table.columns.filter(column => column.type === "relation" && !column.isDeleted);
  const name = typed("Название части", part.name, value => {
    part.name = flat(value).replace(/:/g, " ").trim() || part.name;
  });
  if (part.place === "section") {
    return [name, make("small", { class: "soft", text: "Поля раздела выбираются выше, в списке полей" })];
  }
  const kind = pick("Что внутри", [["relation", "Связь списком"], ["view", "Вид другой таблицы"], ["fields", "Поля"]], part.kind, value => {
    Object.keys(part).filter(key => !["place", "name"].includes(key)).forEach(key => delete part[key]);
    Object.assign(part, { kind: value }, value === "relation" ? { column: relations[0]?.name || "" } : value === "fields" ? { names: [] }
      : { path: "", table: grid.table.name, view: "" });
    redraw();
  });
  if (part.kind === "relation") {
    return [name, kind, pick("Связь", relations.map(column => [column.name, column.name]), part.column, value => {
      part.column = value;
    })];
  }
  if (part.kind === "fields") {
    return [name, kind, make("div", { class: "choice-list" },
      grid.table.columns.slice(1).filter(column => !column.isDeleted).map(column => make("label", { class: "choice" },
      make("input", { type: "checkbox", checked: part.names.includes(column.name), onchange: event => {
        part.names = event.target.checked ? [...part.names, column.name] : part.names.filter(entry => entry !== column.name);
      } }), make("span", { text: column.name }))))];
  }
  return [name, kind, make("div", { class: "date-pair" }, make("span",
    { text: `${part.table || "Таблица"}${part.view ? ` · ${part.view}` : ""}` }), button("Выбрать таблицу", async () => {
    const page = await grid.options.pickPage("На какой странице таблица?");
    const tables = page ? await grid.options.tablesOf(page.path).catch(() => []) : [];
    if (!tables.length) {
      return;
    }
    const body = make("div", { class: "dialog-body" });
    const opened = openDialog("Какой вид?", body);
    body.append(...tables.flatMap(table => (table.views.length ? table.views : [{ name: "" }]).map(view => button([table.name || "Таблица",
      view.name].filter(Boolean).join(" · "), () => {
      Object.assign(part, { path: page.path === grid.options.path ? "" : relativePath(grid.options.path, page.path), table: table.name,
        view: view.name });
      opened.close();
      redraw();
    }, { class: "result" }))));
  }, { class: "quiet small", icon: "table" }))];
}
