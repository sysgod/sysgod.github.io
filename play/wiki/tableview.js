// A table of a document: its views, tools and rows (spec WK-02 «База данных»). It changes the Markdown of its block and hands it back
// through onChange; without the right to edit the views, filters and sorting still work, but only on this screen.
// The parts: tablecells (values), tablebody (table, list, board, gallery, feed), tabletime, tablechart, tablecolumns, tableviews, tablerow,
// tablerules. All of them work with the grid made here.
import { formDialog, line } from "./asks.js";
import { button, confirmDialog, icon, iconButton, make, openMenu, toast } from "./dom.js";
import { mergeTexts } from "./lines.js";
import { resolveTarget } from "./markdown.js";
import { problemText, state } from "./state.js";
import { addRow, addRows, CHOICE_TYPES, deleteRows, moveRow, parseTable, readValue, setRow, setRows, setView, titleTarget, titleText,
  VIEW_KINDS } from "./table.js";
import { createReader, fillValues, parseActions, parseValues, readTemplates, rowTitle, studioNow, viewColumns, viewRows, writeWhere,
  parseWhere } from "./tabledata.js";
import { drawBoard, drawFeed, drawGallery, drawList, drawTable } from "./tablebody.js";
import { drawCalendar, drawTimeline } from "./tabletime.js";
import { drawChart, drawForm } from "./tablechart.js";
import { columnDialog } from "./tablecolumns.js";
import { drawBulkBar, openRowDialog, rowMenu } from "./tablerow.js";
import { exportCsv, extrasDialog, importCsv, linksDialog } from "./tablerules.js";
import { emptyView, filterDialog, newView, settingsMenu, SIGN_NAMES, sortDialog, viewDialog } from "./tableviews.js";

const ROWS_SHOWN = 200;
const VIEW_ICONS = { table: "table", board: "columns", list: "list", gallery: "image", calendar: "calendar", timeline: "sort",
  chart: "chart", feed: "comment",
  form: "form" };
const BODIES = { table: drawTable, board: drawBoard, list: drawList, gallery: drawGallery, calendar: drawCalendar, timeline: drawTimeline,
  chart: drawChart,
  feed: drawFeed, form: drawForm };
// What the reader chose stays when the block is drawn anew: the view, the month, closed groups, the search.
const memories = new Map();
// The newest drawing of every table: a window opened before a change of somebody else goes on with the fresh rows.
const newest = new Map();

const memoryOf = key => {
  if (!memories.has(key)) {
    memories.set(key, { view: "", search: "", isSearching: false, closed: new Set(), closedTrees: new Set(), places: new Map() });
  }
  return memories.get(key);
};

// The block of a linked table: ```linked [[X.md#Имя]] and the views of this page; the rows live on the other page.
function readLinked(raw) {
  const goal = raw.match(/\[\[([^\]#]+?)(?:#([^\]]*))?\]\]/);
  return goal ? { path: goal[1], name: goal[2] || "" } : null;
}

function joinChanges(before, mine, theirs) {
  const { text } = mergeTexts(before, mine, theirs);
  if (text === null) {
    throw new Error("Эту строку только что изменил другой человек. Посмотрите и повторите");
  }
  return text;
}

const mainWords = raw => raw.replace(/\r\n/g, "\n");

export function createTable(block, options) {
  const linked = options.isLinked ? readLinked(block.raw) : null;
  let own = mainWords(block.raw);          // the text of this block
  let source = linked ? null : own;        // the text of the table with the rows
  const box = make("section", { class: "table-box" });
  const placeKey = `${options.path}#${options.key}`;
  const memory = memoryOf(placeKey);
  const loaded = new Map();
  const waiting = new Set();
  let error = "";
  let loading = null;

  const grid = { box, options, canEdit: options.canEdit, selected: new Set(), shown: ROWS_SHOWN, table: null, view: null, rows: [],
    read: null,
    place: { now: 0, me: state.me?.name || "" } };
  if (linked) {
    grid.options = { ...options, path: resolveTarget(linked.path, options.path)?.path || linked.path };
  }

  // A linked table: rows and columns of the source, views of this block.
  function compose() {
    if (!linked) {
      return parseTable(own);
    }
    const table = parseTable(source);
    return { ...table, views: parseTable(own).views };
  }

  // ---------------- changes ----------------
  function put(next) {
    if (linked) {
      const before = source;
      source = next;
      grid.draw();
      if (grid.canEdit) {
        options.changeOther(grid.options.path, linked.name, raw => joinChanges(before, next, raw)).catch(problem => {
          source = before;
          grid.draw();
          toast(problemText(problem));
        });
      }
      return;
    }
    own = next;
    source = next;
    grid.draw();
    if (grid.canEdit) {
      options.onChange(next);
    }
  }

  function live() {
    const other = newest.get(placeKey);
    return !box.isConnected && other && other !== grid && other.box.isConnected ? other : null;
  }

  Object.assign(grid, {
    // change(raw) gives the new text of the table. False when it was refused; the reason is shown.
    attempt(change) {
      const fresh = live();
      if (fresh) {
        const isDone = fresh.attempt(change);
        source = fresh.source();
        own = linked ? own : source;
        grid.draw();
        return isDone;
      }
      try {
        const next = change(source);
        if (next !== source) {
          put(next);
        }
        return true;
      } catch (problem) {
        toast(problem.message);
        return false;
      }
    },
    source: () => source,
    fresh: () => (live() || grid).table,
    changeViews(change) {
      const fresh = live();
      if (fresh) {
        return fresh.changeViews(change);
      }
      try {
        const next = change(own);
        if (next !== own) {
          own = next;
          source = linked ? source : own;
          grid.draw();
          if (options.canEdit) {
            options.onChange(own);
          }
        }
        return true;
      } catch (problem) {
        toast(problem.message);
        return false;
      }
    },
    changeView: change => grid.changeViews(raw => setView(raw, grid.view.name, { ...grid.view, ...change })),
    replaceView(name, view) {
      memory.view = view ? view.name : "";
      return grid.changeViews(raw => setView(raw, name, view));
    },
    copyView() {
      const names = grid.table.views.map(view => view.name);
      let name = `${grid.view.name} 2`;
      for (let number = 3; names.includes(name); number++) {
        name = `${grid.view.name} ${number}`;
      }
      grid.replaceView(name, { ...grid.view, name });
    },
    addView(kind) {
      const view = newView(grid, kind);
      if (view) {
        grid.replaceView(view.name, view);
      }
    },

    // ---------------- rows ----------------
    findRow(row) {
      const { rows } = grid.fresh();
      const same = rows[row.row - 1];
      return same && rowTitle(same) === rowTitle(row) ? same : rows.find(entry => rowTitle(entry) && rowTitle(entry) === rowTitle(row))
        || same || null;
    },
    saveCells(row, values) {
      const now = grid.findRow(row);
      if (!now) {
        toast("Этой строки больше нет");
        return false;
      }
      const isSaved = grid.attempt(raw => setRow(raw, now.row, values));
      if (isSaved) {
        row.cells = grid.fresh().rows[now.row - 1]?.cells || row.cells;
      }
      return isSaved;
    },
    // The title of a row with its own page stays a link: only its words change.
    saveCell(row, column, value) {
      const target = column.name === grid.table.columns[0].name ? titleTarget(row.cells[0]) : "";
      const isLink = target && !titleTarget(value) && String(value).trim();
      return grid.saveCells(row, { [column.name]: isLink ? `[${String(value).trim().replace(/[[\]\\]/g, "\\$&")}](${target})` : value });
    },
    saveMany(rows, values) {
      const isSaved = grid.attempt(raw => setRows(raw, rows, values));
      if (isSaved) {
        grid.selected.clear();
        grid.draw();
      }
      return isSaved;
    },
    fillColumn: (raw, name, cells) => cells.reduce((text, cell, index) => (cell ? setRow(text, index + 1, { [name]: cell }) : text), raw),
    renameOptions(raw, name, renamed) {
      const names = new Map();
      renamed.forEach(([from, to]) => {
        const first = [...names].find(([, value]) => value === from)?.[0] || from;
        names.set(first, to);
      });
      const index = grid.table.columns.findIndex(column => column.name === name);
      const column = { ...grid.table.columns[index], options: [] };
      const table = parseTable(raw);
      const open = raw.replace(table.lines[table.columns[index].at], `column ${name}: ${column.type}\n`);
      return table.rows.reduce((text, row) => {
        const values = String(row.cells[index]).split(",").map(part => part.trim());
        const next = values.map(value => names.get(value) || value).join(", ");
        return next === values.join(", ") ? text : setRow(text, row.row, { [name]: next });
      }, open);
    },
    // New values that make the row pass the filters of the view, as the row must not vanish at once.
    valuesOfView() {
      const values = {};
      for (const filter of grid.view.filters.filter(entry => entry.sign === "=" && entry.value)) {
        const column = grid.table.columns.find(entry => entry.name === filter.column);
        if (column && !["formula", "rollup", "created", "edited", "creator", "editor", "id", "button"].includes(column.type)) {
          values[column.name] = fillValues(filter.value, grid.table, { cells: [] }, grid.read, grid.place);
        }
      }
      return values;
    },
    addQuietly: values => grid.attempt(raw => addRow(raw, { ...grid.valuesOfView(), ...values })),
    newRow(values = {}) {
      if (grid.addQuietly(values)) {
        const { rows } = grid.fresh();
        grid.openRow(rows[rows.length - 1]);
      }
    },
    newChild(row) {
      const parent = grid.table.extras.find(extra => extra.kind === "subitems").name;
      grid.newRow({ [parent]: [rowTitle(row)] });
    },
    insertRow(row, isBelow) {
      grid.attempt(raw => {
        const added = addRow(raw, grid.valuesOfView());
        const { rows } = parseTable(added);
        const goal = row.row + (isBelow ? 1 : 0);
        return goal >= rows.length ? added : moveRow(added, rows.length, goal);
      });
    },
    copyRows(rows) {
      grid.attempt(raw => addRows(raw, rows.map(row => Object.fromEntries(grid.table.columns.filter(column =>
        !["formula", "rollup", "button", "created", "edited", "creator", "editor", "id"].includes(column.type))
        .map(column => [column.name, column === grid.table.columns[0] ? `${rowTitle(row)} (копия)`
          : row.cells[grid.table.columns.indexOf(column)]])))));
      grid.selected.clear();
      grid.draw();
    },
    async removeRows(rows) {
      if (await confirmDialog(rows.length > 1 ? `Удалить строк: ${rows.length}?` : "Удалить строку?",
        "Прошлая версия страницы останется в истории.", "Удалить", { danger: true })) {
        grid.attempt(raw => deleteRows(raw, rows));
        grid.selected.clear();
        grid.draw();
      }
    },
    placeRow(row, before) {
      if (grid.view.sorts.length) {
        toast("Строки стоят по порядку вида. Уберите порядок, чтобы двигать их рукой");
        return;
      }
      grid.attempt(raw => moveRow(raw, row.row, before > row.row && before === grid.table.rows.length ? 0 : before > row.row ? before + 1
        : before));
    },
    dropCard(row, values, before) {
      grid.attempt(raw => {
        const text = Object.keys(values).length ? setRow(raw, row.row, values) : raw;
        return before && before !== row.row && !grid.view.sorts.length ? moveRow(text, row.row, before) : text;
      });
    },
    openRow: row => openRowDialog(grid, row),
    async openRowPage(row) {
      const target = titleTarget(row.cells[0]);
      if (target) {
        options.openPage(resolveTarget(target, grid.options.path).path);
        return;
      }
      if (!grid.canEdit) {
        throw new Error("У этой строки нет страницы");
      }
      if (!rowTitle(row)) {
        throw new Error("Сначала дайте строке название");
      }
      const answer = await options.change("row_page", { path: grid.options.path, name: grid.table.name, row: row.row });
      options.openPage(answer.path);
    },
    async pressButton(row, column) {
      try {
        const place = { ...grid.place, now: studioNow(Date.now()) };
        const fill = text => fillValues(text, grid.table, row, grid.read, place);
        for (const action of parseActions(column.detail)) {
          if (action.kind === "set") {
            grid.saveCells(row, Object.fromEntries(Object.entries(parseValues(action.text)).map(([name, value]) => [name, fill(value)])));
          } else {
            await options.runAction({ kind: action.kind, target: fill(action.target), text: fill(action.text) });
          }
        }
      } catch (problem) {
        toast(problemText(problem));
      }
    },

    // ---------------- what the windows ask ----------------
    usedValues(column) {
      const index = grid.table.columns.findIndex(entry => entry.name === column.name);
      const cells = grid.table.rows.map(row => row.cells[index]).filter(Boolean);
      return [...new Set(CHOICE_TYPES.includes(column.type) || column.type === "person"
        ? cells.flatMap(cell => readValue(cell, { ...column, type: "multi" })) : cells)];
    },
    knownNames(column) {
      if (column.type === "relation") {
        return (grid.read.targetOf(column).table?.rows || []).map(rowTitle).filter(Boolean);
      }
      return [...new Set([...state.people.map(person => person.name), ...grid.usedValues(column)])];
    },
    resolve: path => resolveTarget(path, grid.options.path)?.path || path,
    ownTables: () => (linked ? [grid.table] : options.ownTables?.() || [grid.table]),
    tablesOf: path => options.tablesOf(resolveTarget(path, grid.options.path)?.path || path),
    readPage: path => options.readPage(path),
    changeOther: (path, name, change) => options.changeOther(path, name, change),
    related: goal => related(goal),
    // Tables of other pages come when something asks for them: a cell without a value has not asked yet.
    whenLoaded() {
      grid.table.columns.filter(column => column.type === "relation").forEach(column => grid.read.targetOf(column));
      if (waiting.size) {
        loading = loadWaiting();
      }
      return loading;
    },
    cellOf: (row, column) => box.querySelector(`td[data-row="${row.row}"][data-column="${CSS.escape(column.name)}"]`),
    focusCell(row, column, step) {
      const names = viewColumns(grid.table, grid.view).map(entry => entry.name);
      const lines = [...box.querySelectorAll("tbody tr[data-row]")];
      const at = lines.findIndex(entry => Number(entry.dataset.row) === row.row);
      const goal = lines[Math.min(lines.length - 1, Math.max(0, at + (step.row || 0)))];
      const name = names[Math.min(names.length - 1, Math.max(0, names.indexOf(column.name) + (step.column || 0)))];
      goal?.querySelector(`td[data-column="${CSS.escape(name)}"]`)?.focus();
    },
    isGroupClosed: key => memory.closed.has(`${grid.view.name}/${key}`),
    toggleGroup(key) {
      const name = `${grid.view.name}/${key}`;
      if (!memory.closed.delete(name)) {
        memory.closed.add(name);
      }
      grid.draw();
    },
    isTreeClosed: row => memory.closedTrees.has(rowTitle(row)),
    toggleTree(row) {
      if (!memory.closedTrees.delete(rowTitle(row))) {
        memory.closedTrees.add(rowTitle(row));
      }
      grid.draw();
    },
    columnDialog: column => columnDialog(grid, column),
    filterDialog: name => filterDialog(grid, name),
    extrasDialog: kind => extrasDialog(grid, kind),
    linksDialog: () => linksDialog(grid),
    rowMenu: (anchor, row) => rowMenu(grid, anchor, row),
    importCsv: () => importCsv(grid),
    exportCsv: () => exportCsv(grid),
    renameTable() {
      const name = make("input", { value: grid.table.name, "aria-label": "Название", required: true });
      formDialog("Название таблицы", [line("Название", name)], "Сохранить", () => grid.attempt(raw =>
        raw.replace(/^(\s*[`~]+\s*table)[^\n]*/, `$1 ${name.value.replace(/[\r\n`]/g, " ").trim()}`)));
    },
  });

  // ---------------- tables of other pages for relations ----------------
  function related(goal) {
    const path = goal.path ? resolveTarget(goal.path, grid.options.path)?.path : grid.options.path;
    const key = String(path).toLowerCase();
    const isHere = !linked && key === options.path.toLowerCase();
    const tables = isHere ? options.ownTables?.() : loaded.get(key);
    if (isHere && !tables) {
      // The page is still being built: its other tables are asked again when it stands.
      setTimeout(() => box.isConnected && grid.draw());
      return goal.name.toLowerCase() === grid.table.name.toLowerCase() ? grid.table : null;
    }
    if (!tables) {
      waiting.add(path);
      return null;
    }
    return (goal.name ? tables.find(table => table.name.toLowerCase() === goal.name.toLowerCase()) : tables[0]) || null;
  }

  async function loadWaiting() {
    const paths = [...waiting].filter(path => path && !loaded.has(path.toLowerCase()));
    waiting.clear();
    if (!paths.length || !options.tablesOf) {
      return;
    }
    await Promise.all(paths.map(async path => {
      loaded.set(path.toLowerCase(), await options.tablesOf(path).catch(() => []));
    }));
    grid.draw();
  }

  async function loadLinked() {
    try {
      const found = (await options.tablesOf(grid.options.path)).find(table => !linked.name
        || table.name.toLowerCase() === linked.name.toLowerCase());
      if (!found) {
        throw new Error(`Таблицы «${linked.name}» на той странице больше нет`);
      }
      source = found.lines.join("");
      grid.canEdit = options.canEdit && !!options.changeOther;
    } catch (problem) {
      error = problemText(problem);
    }
    grid.draw();
  }

  // ---------------- drawing ----------------
  function drawTabs() {
    const { table, view } = grid;
    const views = table.views.length ? table.views : [emptyView("table")];
    const tabs = make("div", { class: "view-tabs", role: "tablist" }, views.map(entry => {
      const isChosen = entry.name === view.name;
      return make("button", { type: "button", role: "tab", "aria-selected": String(isChosen), class: isChosen ? "is-active" : "",
        onclick: () => {
        if (isChosen && options.canEdit) {
          viewDialog(grid);
          return;
        }
        memory.view = entry.name;
        memory.day = undefined;
        memory.left = undefined;
        grid.selected.clear();
        grid.draw();
      } }, icon(VIEW_ICONS[entry.kind]), make("span", { text: entry.name }));
    }));
    if (options.canEdit) {
      tabs.append(iconButton("plus", "Добавить вид", event => openMenu(event.currentTarget,
        Object.entries(VIEW_KINDS).map(([kind, label]) => ({ label, icon: VIEW_ICONS[kind], run: () => grid.addView(kind) })),
        { label: "Новый вид" })));
    }
    return tabs;
  }

  function whereWords(text) {
    try {
      return writeWhere(parseWhere(text)).replace(/"/g, "").replace(/ and /g, " и ").replace(/ or /g, " или ");
    } catch (problem) {
      return `Условие не читается: ${problem.message}`;
    }
  }

  function drawConditions() {
    const { view } = grid;
    const drop = (word, entry) => () => grid.changeView({ [word]: view[word].filter(other => other !== entry) });
    return make("div", { class: "conditions" },
      view.sorts.map(sort => button(`${sort.column}: ${sort.descending ? "по убыванию" : "по возрастанию"}`, drop("sorts", sort),
        { class: "condition", icon: "close", title: "Убрать порядок" })),
      view.filters.map(filter => button(`${filter.column} ${SIGN_NAMES[filter.sign]} ${filter.value || "пусто"}`, drop("filters", filter),
        { class: "condition", icon: "close", title: "Убрать фильтр" })),
      view.where ? button(whereWords(view.where), () => grid.changeView({ where: "" }),
        { class: "condition", icon: "close", title: "Убрать фильтр" }) : null,
      button("Фильтр", () => filterDialog(grid), { class: "quiet small", icon: "filter" }),
      iconButton("sort", "Порядок строк", () => sortDialog(grid), { class: "small" }),
      iconButton("search", "Найти в таблице", () => {
        memory.isSearching = !memory.isSearching;
        memory.search = "";
        grid.draw();
        box.querySelector(".table-search")?.focus();
      }, { class: "small" }),
      iconButton("settings", "Настройки таблицы", event => settingsMenu(grid, event.currentTarget), { class: "small" }));
  }

  function drawSearch() {
    const input = make("input", { type: "search", class: "table-search", "aria-label": "Найти в таблице", placeholder: "Найти в таблице",
      value: memory.search });
    input.addEventListener("input", () => {
      memory.search = input.value;
      const place = input.selectionStart;
      grid.draw();
      const next = box.querySelector(".table-search");
      next.focus();
      next.setSelectionRange(place, place);
    });
    return input;
  }

  function addButton() {
    const templates = readTemplates(grid.table);
    const add = button("Добавить строку", () => (grid.table.isPlain ? grid.attempt(raw => addRow(raw)) : grid.newRow()),
      { class: "quiet small add-row", icon: "plus" });
    if (!templates.length) {
      return add;
    }
    return make("div", { class: "add-line" }, add, button("По шаблону",
      event => openMenu(event.currentTarget, templates.map(template => ({ label: template.name, icon: "page",
      run: () => useTemplate(template) })), { label: "Шаблоны строк" }), { class: "quiet small" }));
  }

  async function useTemplate(template) {
    const values = Object.fromEntries(Object.entries(template.values).map(([name, value]) =>
      [name, fillValues(value, grid.table, { cells: grid.table.columns.map(() => "") }, grid.read, grid.place)]));
    const title = values[grid.table.columns[0].name] || template.name;
    if (!grid.addQuietly({ [grid.table.columns[0].name]: title, ...values })) {
      return;
    }
    const { rows } = grid.fresh();
    if (!template.page) {
      grid.openRow(rows[rows.length - 1]);
      return;
    }
    try {
      const answer = await options.change("row_page", { path: grid.options.path, name: grid.table.name, row: rows.length,
        template: template.name });
      options.openPage(answer.path);
    } catch (problem) {
      toast(problemText(problem));
    }
  }

  const matches = row => {
    const words = memory.search.trim().toLowerCase();
    return !words || row.cells.some((cell, index) => (index ? cell : titleText(cell)).toLowerCase().includes(words));
  };

  grid.draw = () => {
    if (source === null) {
      box.replaceChildren(make("p", { class: "empty", text: error || "Открываю таблицу…" }));
      return;
    }
    const table = compose();
    grid.table = table;
    if (table.headerAt < 0) {
      box.replaceChildren(make("pre", { text: own }));
      return;
    }
    const views = table.views.length ? table.views : [emptyView("table")];
    grid.memory = memory;
    grid.view = views.find(entry => entry.name === memory.view) || views[0];
    grid.place = { now: studioNow(Date.now()), me: state.me?.name || "" };
    grid.read = createReader(table, { related, now: grid.place.now });
    grid.rows = viewRows(table, table.isPlain ? null : grid.view, grid.read, grid.place).filter(matches);
    const { kind } = grid.view;
    const scroller = box.querySelector(".table-scroll, .board");
    const scrollLeft = scroller?.scrollLeft || 0;
    const tabsLeft = box.querySelector(".view-tabs")?.scrollLeft || 0;
    const isLong = grid.rows.length > grid.shown && ["table", "list", "board", "gallery"].includes(kind);
    const hasAdd = grid.canEdit && !["board", "chart", "form"].includes(kind);
    box.replaceChildren(...[
      table.isPlain ? null : make("header", { class: "table-head" },
        table.name ? make("strong", { class: "table-name", text: table.name }) : null, drawTabs(), drawConditions()),
      memory.isSearching && !table.isPlain ? drawSearch() : null,
      grid.selected.size ? drawBulkBar(grid) : null,
      (table.isPlain ? drawTable : BODIES[kind])(grid),
      !grid.rows.length && !table.isPlain && !["form", "chart"].includes(kind) ? make("p", { class: "empty",
        text: table.rows.length ? "Под фильтр ничего не подходит" : "Строк пока нет" }) : null,
      isLong ? button(`Показать ещё (${grid.rows.length - grid.shown})`, () => {
        grid.shown += ROWS_SHOWN;
        grid.draw();
      }, { class: "quiet small" }) : null,
      hasAdd ? addButton() : null,
    ].filter(Boolean));
    const next = box.querySelector(".table-scroll, .board");
    if (next) {
      next.scrollLeft = scrollLeft;
    }
    const tabs = box.querySelector(".view-tabs");
    if (tabs) {
      tabs.scrollLeft = tabsLeft;
    }
    if (waiting.size) {
      loading = loadWaiting();
    }
    options.onDraw?.(grid);
  };
  // Another table of the page changed: values that come from it are counted again. A cell in work is left alone.
  grid.follow = () => {
    if (grid.table?.columns.some(column => column.type === "relation") && !box.querySelector(".cell-input")) {
      grid.draw();
    }
  };

  newest.set(placeKey, grid);
  if (linked) {
    grid.canEdit = false;
    loadLinked();
  }
  grid.draw();
  box.grid = grid;
  return box;
}

