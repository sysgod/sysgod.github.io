// A table of a document: table, board, gallery and calendar views, filter, sort, typed cells. It changes the Markdown of its block and
// hands it
// back through onChange; without the right to edit the views and filters still work, but only on this screen.
import { imageAddress } from "./api.js";
import { button, confirmDialog, icon, iconButton, make, openDialog, openMenu, toast } from "./dom.js";
import { inlineTokens, resolveTarget } from "./markdown.js";
import { itemAddress, renderTokens } from "./render.js";
import { addColumn, addRow, changeColumn, COLUMN_TYPES, deleteColumn, deleteRow, formatValue, parseTable, readValue, setRow, setView,
  viewRows,
  VIEW_KINDS } from "./table.js";

const SIGN_NAMES = { "=": "равно", "!=": "не равно", "~": "содержит", ">": "больше", "<": "меньше", ">=": "не меньше", "<=": "не больше" };
const MONTHS = ["Январь", "Февраль", "Март", "Апрель", "Май", "Июнь", "Июль", "Август", "Сентябрь", "Октябрь", "Ноябрь", "Декабрь"];
const WEEKDAYS = ["Пн", "Вт", "Ср", "Чт", "Пт", "Сб", "Вс"];
const COLOURS = 6;
const NO_GROUP = "Без значения";
const ROWS_SHOWN = 200;
const DRAG_START_PX = 6;
const chosenViews = new Map();
const chosenMonths = new Map();

const colourOf = (option, column) => {
  const index = column.options.indexOf(option);
  return (index >= 0 ? index : [...option].reduce((sum, letter) => sum + letter.codePointAt(0), 0)) % COLOURS;
};
const dayKey = date => `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;

export function createTable(block, options) {
  let raw = block.raw;
  let shown = ROWS_SHOWN;
  const box = make("section", { class: "table-box" });
  const placeKey = `${options.path}#${options.key}`;

  function commit(next) {
    if (next === raw) {
      return;
    }
    raw = next;
    draw();
    if (options.canEdit) {
      options.onChange(next);
    }
  }

  function attempt(change) {
    try {
      commit(change());
      return true;
    } catch (error) {
      toast(error.message);
      return false;
    }
  }

  // ---------------- one value ----------------
  function chip(text, column) {
    return make("span", { class: `chip colour-${colourOf(text, column)}`, text });
  }

  function showValue(cell, column) {
    if (column.type === "checkbox") {
      return [make("span", { class: `mark ${readValue(cell, column) ? "is-on" : ""}` }, readValue(cell, column) ? icon("check") : null)];
    }
    if (!cell) {
      return [];
    }
    if (column.type === "select") {
      return [chip(cell, column)];
    }
    if (column.type === "multi") {
      return readValue(cell, column).map(option => chip(option, column));
    }
    if (column.type === "item") {
      return [make("a", { class: "item-code", href: itemAddress(cell), text: cell })];
    }
    if (column.type === "person") {
      return [make("span", { class: "person", text: cell })];
    }
    if (column.type === "date") {
      const [day, time = ""] = cell.split(" ");
      const date = new Date(`${day}T00:00:00`);
      const words = Number.isNaN(date.getTime()) ? cell : date.toLocaleDateString("ru-RU",
        { day: "numeric", month: "short", year: "numeric" });
      return [make("span", { text: `${words} ${time}`.trim() })];
    }
    return cell.split("\n").flatMap((line, index) => [index ? make("br") : null,
      ...renderTokens(inlineTokens(line), options.context)]).filter(Boolean);
  }

  function saveCell(row, column, value) {
    return attempt(() => setRow(raw, row.row, { [column.name]: value }));
  }

  // ---------------- editing one value ----------------
  function editCell(place, row, column, done = () => {}) {
    const cell = row.cells[parseTable(raw).columns.findIndex(entry => entry.name === column.name)];
    if (column.type === "checkbox") {
      saveCell(row, column, !readValue(cell, column));
      done();
      return;
    }
    if (column.type === "select" && column.options.length) {
      openMenu(place, [...column.options.map(option => ({ label: option, isActive: option === cell, run: () => {
        saveCell(row, column, option);
        done();
      } })), { label: "Очистить", icon: "close", run: () => {
        saveCell(row, column, "");
        done();
      } }], { label: column.name });
      return;
    }
    if (column.type === "multi" && column.options.length) {
      editMulti(row, column, cell, done);
      return;
    }
    const isLong = column.type === "text" && (cell.includes("\n") || cell.length > 60);
    const input = make(isLong ? "textarea" : "input", { "aria-label": column.name, class: "cell-input" });
    if (!isLong) {
      input.type = column.type === "date" ? "date" : "text";
      input.inputMode = column.type === "number" ? "decimal" : "";
    }
    input.value = column.type === "date" ? cell.slice(0, 10) : cell;
    let isFinished = false;
    const finish = isSaved => {
      if (isFinished) {
        return;
      }
      isFinished = true;
      const isSame = input.value === cell || (column.type === "date" && input.value === cell.slice(0, 10));
      if (!isSaved || isSame || !saveCell(row, column, input.value)) {
        draw();
      }
      done();
    };
    input.addEventListener("blur", () => finish(true));
    input.addEventListener("keydown", event => {
      event.stopPropagation();
      if (event.key === "Escape") {
        event.preventDefault();
        finish(false);
      } else if (event.key === "Enter" && !event.shiftKey) {
        event.preventDefault();
        finish(true);
      }
    });
    place.replaceChildren(input);
    input.focus();
  }

  function editMulti(row, column, cell, done) {
    const chosen = new Set(readValue(cell, column));
    const list = make("div", { class: "choice-list" }, column.options.map(option => make("label", { class: "choice" },
      make("input", { type: "checkbox", checked: chosen.has(option),
        onchange: event => (event.target.checked ? chosen.add(option) : chosen.delete(option)) }),
      chip(option, column))));
    const save = () => {
      saveCell(row, column, column.options.filter(option => chosen.has(option)));
      opened.close();
    };
    const opened = openDialog(column.name, make("div", { class: "dialog-body" }, list,
      make("div", { class: "actions" }, button("Готово", save, { class: "primary" }))),
      { onclose: done });
  }

  function openRow(row) {
    const table = parseTable(raw);
    const fresh = table.rows[row.row - 1];
    if (!fresh) {
      return;
    }
    const fields = make("div", { class: "row-fields" });
    const fill = () => {
      const current = parseTable(raw);
      const target = current.rows[row.row - 1];
      fields.replaceChildren(...current.columns.map((column, index) => {
        const place = make(options.canEdit ? "button" : "div",
          { class: "field-value", type: options.canEdit ? "button" : null, "aria-label": `${column.name}: изменить` },
          showValue(target.cells[index], column));
        if (!target.cells[index] && column.type !== "checkbox") {
          place.append(make("span", { class: "soft", text: "Пусто" }));
        }
        const line = make("div", { class: "field" }, make("span", { class: "field-name", text: column.name }), place);
        if (options.canEdit) {
          place.addEventListener("click", event => {
            if (!event.target.closest("a")) {
              const holder = make("div", { class: "field-value" });
              const isTyped = !["checkbox", "select", "multi"].includes(column.type)
                || (column.type !== "checkbox" && !column.options.length);
              if (isTyped) {
                place.replaceWith(holder);
              }
              editCell(isTyped ? holder : place, target, column, fill);
            }
          });
        }
        return line;
      }));
    };
    fill();
    const remove = async () => {
      if (await confirmDialog("Удалить строку?", "Прошлая версия страницы останется в истории.", "Удалить", { danger: true })) {
        attempt(() => deleteRow(raw, row.row));
        opened.close();
      }
    };
    const opened = openDialog(fresh.cells[0] || "Строка", make("div", { class: "dialog-body" }, fields,
      options.canEdit ? make("div", { class: "actions" }, button("Удалить строку", remove, { class: "quiet is-danger", icon: "trash" }))
        : null));
  }

  function newRow(values = {}) {
    if (attempt(() => addRow(raw, values))) {
      openRow({ row: parseTable(raw).rows.length });
    }
  }

  // ---------------- columns ----------------
  function columnDialog(column) {
    const name = make("input", { value: column ? column.name : "", "aria-label": "Название колонки" });
    const type = make("select", { "aria-label": "Тип" }, Object.entries(COLUMN_TYPES).map(([value, label]) =>
      make("option", { value, text: label })));
    type.value = column ? column.type : "text";
    const choices = make("input", { value: column ? column.options.join(", ") : "", "aria-label": "Варианты через запятую" });
    const choicesLine = make("label", { class: "form-line" }, make("span", { text: "Варианты через запятую" }), choices);
    const refresh = () => {
      choicesLine.hidden = !["select", "multi"].includes(type.value);
    };
    type.addEventListener("change", refresh);
    refresh();
    const save = () => {
      const next = { name: name.value.trim(), type: type.value,
        options: choices.value.split(",").map(part => part.trim()).filter(Boolean) };
      if (!["select", "multi"].includes(next.type)) {
        next.options = [];
      }
      if (column && badValues(column, next) && !next.options.length) {
        toast(`В колонке есть значения, которые не подходят к типу «${COLUMN_TYPES[next.type]}». Исправьте их сначала.`);
        return;
      }
      if (column && next.options.length) {
        next.options = [...new Set([...next.options, ...valuesOf(column, next.type)])];
      }
      if (attempt(() => (column ? changeColumn(raw, column.name, next) : addColumn(raw, next)))) {
        opened.close();
      }
    };
    const isPlain = parseTable(raw).isPlain;
    const opened = openDialog(column ? "Колонка" : "Новая колонка", make("form", { class: "dialog-body", onsubmit: event => {
      event.preventDefault();
      save();
    } }, make("label", { class: "form-line" }, make("span", { text: "Название" }), name),
    isPlain ? null : make("label", { class: "form-line" }, make("span", { text: "Тип" }), type), isPlain ? null : choicesLine,
    make("div", { class: "actions" }, make("button", { class: "primary", type: "submit", text: "Сохранить" }))));
    name.focus();
  }

  function valuesOf(column, type) {
    const table = parseTable(raw);
    const index = table.columns.findIndex(entry => entry.name === column.name);
    const cells = table.rows.map(row => row.cells[index]).filter(Boolean);
    return type === "multi" ? cells.flatMap(cell => cell.split(",").map(part => part.trim())).filter(Boolean) : cells;
  }

  function badValues(column, next) {
    return valuesOf(column, next.type).some(cell => {
      try {
        formatValue(cell, next);
        return false;
      } catch {
        return true;
      }
    });
  }

  function columnMenu(anchor, column, view) {
    const sortBy = descending => changeView(view, { sorts: [{ column: column.name, descending }] });
    const isPlain = parseTable(raw).isPlain;
    openMenu(anchor, [
      isPlain ? null : { label: "По возрастанию", icon: "up", run: () => sortBy(false) },
      isPlain ? null : { label: "По убыванию", icon: "down", run: () => sortBy(true) },
      isPlain ? null : { label: "Фильтр по колонке", icon: "search", run: () => filterDialog(view, column.name) },
      options.canEdit ? { label: isPlain ? "Переименовать" : "Название и тип", icon: "edit", run: () => columnDialog(column) } : null,
      options.canEdit ? { label: "Удалить колонку", icon: "trash", danger: true, run: async () => {
        if (await confirmDialog(`Удалить колонку «${column.name}»?`,
          "Значения колонки уйдут из таблицы. Прошлая версия останется в истории.", "Удалить", { danger: true })) {
          attempt(() => deleteColumn(raw, column.name));
        }
      } } : null,
    ], { label: column.name });
  }

  // ---------------- views ----------------
  const emptyView = kind => ({ name: VIEW_KINDS[kind], kind, group: "", date: "", cover: "", sorts: [], filters: [] });

  function changeView(view, change) {
    attempt(() => setView(raw, view.name, { ...view, ...change }));
  }

  const columnsOf = (...types) => parseTable(raw).columns.filter(column => types.includes(column.type));

  function addView(kind) {
    const table = parseTable(raw);
    const view = emptyView(kind);
    for (let number = 2; table.views.some(entry => entry.name === view.name); number++) {
      view.name = `${VIEW_KINDS[kind]} ${number}`;
    }
    const needed = { board: ["select", "person", "checkbox"], calendar: ["date"] }[kind];
    if (needed) {
      const [column] = needed.flatMap(type => columnsOf(type));
      if (!column) {
        toast(kind === "board" ? "Для доски нужна колонка «Выбор», «Человек» или «Галочка»" : "Для календаря нужна колонка «Дата»");
        return;
      }
      view[kind === "board" ? "group" : "date"] = column.name;
    }
    chosenViews.set(placeKey, view.name);
    attempt(() => setView(raw, view.name, view));
  }

  function viewDialog(view) {
    const name = make("input", { value: view.name, "aria-label": "Название вида" });
    const pick = (label, value, columns) => {
      const list = make("select", { "aria-label": label }, make("option", { value: "", text: "Нет" }),
        columns.map(column => make("option", { value: column.name, text: column.name })));
      list.value = value;
      return { list, line: make("label", { class: "form-line" }, make("span", { text: label }), list) };
    };
    const group = pick("Группы по колонке", view.group, columnsOf("select", "person", "checkbox"));
    const date = pick("Дата из колонки", view.date, columnsOf("date"));
    const cover = pick("Обложка из колонки", view.cover, columnsOf("text", "link"));
    const save = () => {
      const next = { ...view, name: name.value.trim() || view.name, group: group.list.value, date: date.list.value,
        cover: cover.list.value };
      chosenViews.set(placeKey, next.name);
      if (attempt(() => setView(raw, view.name, next))) {
        opened.close();
      }
    };
    const remove = () => {
      chosenViews.delete(placeKey);
      attempt(() => setView(raw, view.name, null));
      opened.close();
    };
    const opened = openDialog("Вид таблицы", make("div", { class: "dialog-body" },
      make("label", { class: "form-line" }, make("span", { text: "Название" }), name),
      view.kind === "board" ? group.line : null, view.kind === "calendar" ? date.line : null, view.kind === "gallery" ? cover.line : null,
      make("div", { class: "actions" }, button("Удалить вид", remove, { class: "quiet is-danger" }),
        button("Сохранить", save, { class: "primary" }))));
  }

  function filterDialog(view, columnName) {
    const table = parseTable(raw);
    const column = make("select", { "aria-label": "Колонка" },
      table.columns.map(entry => make("option", { value: entry.name, text: entry.name })));
    column.value = columnName || table.columns[0].name;
    const sign = make("select", { "aria-label": "Условие" });
    const place = make("div", {});
    let value;
    const refresh = () => {
      const chosen = table.columns.find(entry => entry.name === column.value);
      const signs = { checkbox: ["="], select: ["=", "!="], multi: ["=", "!="], number: ["=", "!=", ">", "<", ">=", "<="],
        date: ["=", ">", "<", ">=", "<="] }[chosen.type] || ["~", "=", "!="];
      sign.replaceChildren(...signs.map(entry => make("option", { value: entry, text: SIGN_NAMES[entry] })));
      const choices = chosen.type === "checkbox" ? ["да", "нет"] : chosen.options;
      value = choices.length ? make("select", { "aria-label": "Значение" },
        choices.map(entry => make("option", { value: entry, text: entry })))
        : make("input", { "aria-label": "Значение", type: chosen.type === "date" ? "date" : "text" });
      place.replaceChildren(value);
    };
    column.addEventListener("change", refresh);
    refresh();
    const save = () => {
      changeView(view, { filters: [...view.filters, { column: column.value, sign: sign.value, value: value.value }] });
      opened.close();
    };
    const line = (label, input) => make("label", { class: "form-line" }, make("span", { text: label }), input);
    const opened = openDialog("Фильтр", make("div", { class: "dialog-body" }, line("Колонка", column), line("Условие", sign),
      line("Значение", place),
      make("div", { class: "actions" }, button("Добавить", save, { class: "primary" }))));
  }

  // ---------------- drawing ----------------
  function drawHead(table, view) {
    const tabs = make("div", { class: "view-tabs", role: "tablist" });
    const views = table.views.length ? table.views : [emptyView("table")];
    for (const entry of views) {
      const isChosen = entry.name === view.name;
      const tab = make("button", { type: "button", role: "tab", "aria-selected": String(isChosen), class: isChosen ? "is-active" : "",
        text: entry.name });
      tab.addEventListener("click", () => {
        if (isChosen && options.canEdit && table.views.length) {
          viewDialog(entry);
          return;
        }
        chosenViews.set(placeKey, entry.name);
        draw();
      });
      tabs.append(tab);
    }
    if (options.canEdit) {
      tabs.append(iconButton("plus", "Добавить вид", event => openMenu(event.currentTarget,
        Object.entries(VIEW_KINDS).map(([kind, label]) => ({ label, run: () => addView(kind) })), { label: "Новый вид" })));
    }
    const conditions = make("div", { class: "conditions" },
      view.sorts.map(sort => button(`${sort.column}: ${sort.descending ? "по убыванию" : "по возрастанию"}`,
        () => changeView(view, { sorts: view.sorts.filter(entry => entry !== sort) }),
          { class: "condition", icon: "close", title: "Убрать порядок" })),
      view.filters.map(filter => button(`${filter.column} ${SIGN_NAMES[filter.sign]} ${filter.value || "пусто"}`,
        () => changeView(view, { filters: view.filters.filter(entry => entry !== filter) }),
          { class: "condition", icon: "close", title: "Убрать фильтр" })),
      button("Фильтр", () => filterDialog(view), { class: "quiet small" }));
    return make("header", { class: "table-head" }, table.name ? make("strong", { class: "table-name", text: table.name }) : null, tabs,
      conditions);
  }

  function drawTable(table, rows, view) {
    const head = make("tr", {}, table.columns.map(column => make("th", { scope: "col" }, options.canEdit || !table.isPlain
      ? make("button", { type: "button", class: "column", onclick: event => columnMenu(event.currentTarget, column, view) },
        renderTokens(inlineTokens(column.name), options.context))
      : renderTokens(inlineTokens(column.name), options.context))),
    options.canEdit ? make("th", { class: "narrow" }, iconButton("plus", "Добавить колонку", () => columnDialog(null))) : null);
    const body = make("tbody", {}, rows.slice(0, shown).map(row => {
      const line = make("tr", {}, table.columns.map((column, index) => {
        const cell = make("td", { class: `type-${column.type}` }, showValue(row.cells[index], column));
        if (options.canEdit) {
          cell.tabIndex = 0;
          cell.addEventListener("click", event => {
            if (!event.target.closest("a, input, textarea")) {
              editCell(cell, row, column);
            }
          });
          cell.addEventListener("keydown", event => {
            if (event.key === "Enter" && event.target === cell) {
              event.preventDefault();
              editCell(cell, row, column);
            }
          });
        }
        return cell;
      }));
      if (options.canEdit) {
        line.append(make("td", { class: "narrow" }, iconButton("more", "Открыть строку", () => openRow(row))));
      }
      return line;
    }));
    return make("div", { class: "table-scroll", tabindex: "0", role: "region", "aria-label": table.name || "Таблица" },
      make("table", {}, make("thead", {}, head), body));
  }

  function drawCard(table, row, skipped = []) {
    const lines = table.columns.map((column, index) => ({ column, cell: row.cells[index], index }))
      .filter(entry => entry.index && !skipped.includes(entry.column.name) && (entry.cell || entry.column.type === "checkbox")
        && entry.cell !== "[ ]");
    const card = make("article", { class: "card", tabindex: "0", role: "button" },
      make("strong", {}, row.cells[0] ? renderTokens(inlineTokens(row.cells[0]), options.context) : "Без названия"),
      lines.map(entry => make("div", { class: "card-line", title: entry.column.name },
        entry.column.type === "checkbox" ? make("small", { text: entry.column.name }) : null,
        showValue(entry.cell, entry.column))));
    card.addEventListener("click", event => {
      if (!event.target.closest("a") && !card.dataset.dragged) {
        openRow(row);
      }
    });
    card.addEventListener("keydown", event => {
      if (event.key === "Enter" && event.target === card) {
        openRow(row);
      }
    });
    return card;
  }

  // A mouse drags a card to another column; on a phone the card opens and the value is chosen there, so the page still scrolls under a
  // finger.
  function makeDraggable(card, row, group) {
    card.addEventListener("pointerdown", start => {
      if (start.pointerType !== "mouse" || start.button || !options.canEdit) {
        return;
      }
      const move = event => {
        const distance = Math.hypot(event.clientX - start.clientX, event.clientY - start.clientY);
        if (distance > DRAG_START_PX) {
          card.dataset.dragged = "1";
          card.classList.add("is-dragged");
          card.style.transform = `translate(${event.clientX - start.clientX}px, ${event.clientY - start.clientY}px)`;
        }
      };
      const stop = event => {
        document.removeEventListener("pointermove", move);
        document.removeEventListener("pointerup", stop);
        card.style.transform = "";
        card.classList.remove("is-dragged");
        const target = card.dataset.dragged && document.elementsFromPoint(event.clientX,
          event.clientY).map(element => element.closest(".board-column")).find(Boolean);
        setTimeout(() => delete card.dataset.dragged);
        if (target && box.contains(target)) {
          saveCell(row, group, target.dataset.value);
        }
      };
      document.addEventListener("pointermove", move);
      document.addEventListener("pointerup", stop);
    });
  }

  function drawBoard(table, rows, view) {
    const index = table.columns.findIndex(column => column.name === view.group);
    if (index < 0) {
      return make("p", { class: "empty", text: "Доске нужна колонка для групп. Нажмите на название вида и выберите её." });
    }
    const group = table.columns[index];
    const isCheck = group.type === "checkbox";
    const valueOf = row => (isCheck ? String(readValue(row.cells[index], group)) : row.cells[index]);
    const values = isCheck ? ["false", "true"] : [...new Set([...group.options, ...rows.map(valueOf)])].filter(Boolean);
    if (!isCheck && rows.some(row => !valueOf(row))) {
      values.push("");
    }
    return make("div", { class: "board" }, values.map(value => {
      const inside = rows.filter(row => valueOf(row) === value);
      const label = isCheck ? (value === "true" ? "Да" : "Нет") : value || NO_GROUP;
      return make("section", { class: "board-column", data: { value } },
        make("header", {}, value && !isCheck ? chip(label, group) : make("span", { text: label }), make("small", { text: inside.length })),
        inside.slice(0, shown).map(row => {
          const card = drawCard(table, row, [group.name]);
          makeDraggable(card, row, group);
          return card;
        }), options.canEdit ? button("Добавить", () => newRow({ [group.name]: value }), { class: "quiet small", icon: "plus" }) : null);
    }));
  }

  function drawGallery(table, rows, view) {
    const index = table.columns.findIndex(column => column.name === view.cover);
    return make("div", { class: "gallery" }, rows.slice(0, shown).map(row => {
      const card = drawCard(table, row, index >= 0 ? [view.cover] : []);
      const target = index >= 0 ? row.cells[index].match(/!?\[[^\]]*\]\(([^)]+)\)/)?.[1] || row.cells[index] : "";
      const id = target && options.context.images?.[resolveTarget(target, options.path)?.path.toLowerCase()];
      const cover = make("div", { class: "cover" });
      if (id) {
        imageAddress(id).then(address => cover.append(make("img", { src: address, alt: "" }))).catch(() => cover.append(icon("image")));
      } else if (index >= 0) {
        cover.append(icon("image"));
      }
      if (index >= 0) {
        card.prepend(cover);
      }
      return card;
    }));
  }

  function drawCalendar(table, rows, view) {
    const index = table.columns.findIndex(column => column.name === view.date);
    if (index < 0) {
      return make("p", { class: "empty", text: "Календарю нужна колонка с датой. Нажмите на название вида и выберите её." });
    }
    const dated = rows.filter(row => /^\d{4}-\d{2}-\d{2}/.test(row.cells[index]));
    const monthKey = `${placeKey}/${view.name}`;
    const today = new Date();
    const firstDated = dated.map(row => row.cells[index].slice(0, 7)).sort();
    const thisMonth = dayKey(today).slice(0, 7);
    const month = chosenMonths.get(monthKey) || firstDated.find(entry => entry >= thisMonth) || firstDated[firstDated.length - 1]
      || thisMonth;
    const [year, number] = month.split("-").map(Number);
    const step = shift => () => {
      chosenMonths.set(monthKey, dayKey(new Date(year, number - 1 + shift, 1)).slice(0, 7));
      draw();
    };
    const start = new Date(year, number - 1, 1);
    const lead = (start.getDay() + 6) % 7;
    const count = new Date(year, number, 0).getDate();
    const cells = Array.from({ length: Math.ceil((lead + count) / 7) * 7 }, (_, position) => {
      const date = new Date(year, number - 1, position - lead + 1);
      const key = dayKey(date);
      const inside = dated.filter(row => row.cells[index].startsWith(key));
      const isOther = date.getMonth() !== number - 1;
      return make("div", { class: `day ${isOther ? "is-other" : ""} ${key === dayKey(today) ? "is-today" : ""} ${inside.length ? "" : "is-empty"}`, data: { day: key } },
        make("span", { class: "day-number" }, make("b", { text: date.getDate() }), make("small", { text: WEEKDAYS[position % 7] })),
        inside.map(row => button(row.cells[0] || "Без названия", () => openRow(row), { class: "event" })),
        options.canEdit && !isOther ? iconButton("plus", `Добавить на ${key}`, () => newRow({ [view.date]: key }), { class: "day-add" })
          : null);
    });
    const without = rows.length - dated.length;
    return make("div", { class: "calendar" }, make("header", {}, iconButton("chevron", "Прошлый месяц", step(-1), { class: "is-back" }),
      make("strong", { text: `${MONTHS[number - 1]} ${year}` }), iconButton("chevron", "Следующий месяц", step(1)),
      without ? make("small", { text: `без даты: ${without}` }) : null),
    make("div", { class: "weekdays" }, WEEKDAYS.map(name => make("span", { text: name }))), make("div", { class: "days" }, cells));
  }

  function draw() {
    const table = parseTable(raw);
    if (table.headerAt < 0) {
      box.replaceChildren(make("pre", { text: raw }));
      return;
    }
    const views = table.views.length ? table.views : [emptyView("table")];
    const view = views.find(entry => entry.name === chosenViews.get(placeKey)) || views[0];
    const rows = viewRows(table, table.isPlain ? null : view);
    const scrollLeft = box.querySelector(".table-scroll, .board")?.scrollLeft || 0;
    const body = { board: drawBoard, gallery: drawGallery, calendar: drawCalendar }[view.kind] || drawTable;
    const isLong = rows.length > shown && view.kind !== "calendar";
    box.replaceChildren(...[table.isPlain ? null : drawHead(table, view), body(table, rows, view),
      !rows.length && !table.isPlain ? make("p", { class: "empty",
        text: table.rows.length ? "Под фильтр ничего не подходит" : "Строк пока нет" }) : null,
      isLong ? button(`Показать ещё (${rows.length - shown})`, () => {
        shown += ROWS_SHOWN;
        draw();
      }, { class: "quiet small" }) : null,
      options.canEdit && view.kind !== "board" ? button("Добавить строку", () => (table.isPlain ? attempt(() => addRow(raw)) : newRow()),
        { class: "quiet small add-row", icon: "plus" }) : null,
    ].filter(Boolean));
    const scroller = box.querySelector(".table-scroll, .board");
    if (scroller) {
      scroller.scrollLeft = scrollLeft;
    }
  }

  draw();
  return box;
}
