// A table of a document: its views, tools and rows (spec WK-02 «База данных»). It changes the Markdown of its block and hands it back
// through onChange; without the right to edit the views, filters and sorting still work, but only on this screen.
// The parts: tablecells (values), tablebody (table), tablecards, tablefeed, tabletime, charts, dashboard, tablemap, tablecolumns,
// tableviews,
// viewsettings, viewtabs, tablerow, tablerules. All of them work with the grid made here.
import { formDialog, line } from "./asks.js";
import { button, confirmDialog, make, openMenu, toast } from "./dom.js";
import { limitGrid, limitLine } from "./tablelimits.js";
import { mergeTexts } from "./lines.js";
import { resolveTarget } from "./markdown.js";
import { problemText, state } from "./state.js";
import { addRow, addRows, CHOICE_TYPES, deleteRows, moveRow, orderViews, parseTable, readValue, setExtra, setRow, setRows, setView,
  titleTarget,
  titleText, writeView } from "./table.js";
import { fillValues, readTemplates } from "./actions.js";
import { createReader, defaultValues, groupRows, readRelation, rowTitle, studioNow, viewColumns, viewRows } from "./tabledata.js";
import { drawTable } from "./tablebody.js";
import { drawBoard, drawGallery, drawList } from "./tablecards.js";
import { drawFeed } from "./tablefeed.js";
import { drawCalendar } from "./tablecalendar.js";
import { drawTimeline } from "./tabletime.js";
import { drawChart } from "./tablechart.js";
import { drawForm } from "./tableform.js";
import { drawDashboard } from "./dashboard.js";
import { drawMap } from "./tablemap.js";
import { createRange } from "./tablerange.js";
import { noteViews } from "./side.js";
import { drawConditions, drawTabs } from "./viewtabs.js";
import { groupNamesOf } from "./viewsettings.js";
import { keepMemory, memoryOf } from "./viewmemory.js";
import { columnBasket, columnDialog } from "./tablecolumns.js";
import { drawBulkBar, openRowDialog, rowMenu } from "./tablerow.js";
import { layoutDialog } from "./tablelayout.js";
import { copyValues, withChildren } from "./worklinks.js";
import { pageAddress } from "./render.js";
import { exportCsv, importCsv } from "./tablecsv.js";
import { rulesDialog } from "./tablerules.js";
import { defaultTemplate, templatesDialog, useTemplate } from "./tabletemplates.js";
import { sprintLine, workDialog } from "./tablework.js";
import { mayGoOn } from "./pagebuttons.js";
import { emptyView, filterDialog, newView, settingsMenu, sortDialog } from "./tableviews.js";

const ROWS_SHOWN = 200;
const BODIES = { table: drawTable, board: drawBoard, list: drawList, gallery: drawGallery, calendar: drawCalendar, timeline: drawTimeline,
  chart: drawChart, feed: drawFeed, form: drawForm, dashboard: drawDashboard, map: drawMap };
// Conditions stay with the reader until they are given to everybody ("Сохранить для всех").
const OWN_WORDS = ["filters", "where", "sorts"];
// Views that show nothing of a list: no "Добавить строку" under them, no words about an empty table.
const WITHOUT_ROWS = ["board", "chart", "form", "dashboard"];
// The newest drawing of every table: a window opened before a change of somebody else goes on with the fresh rows.
const newest = new Map();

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
  let source = linked ? options.given || null : own;        // the text of the table with the rows
  const box = make("section", { class: "table-box" });
  const placeKey = `${options.path}#${options.key}`;
  const memory = memoryOf(placeKey);
  const loaded = new Map();
  const waiting = new Set();
  const remember = () => keepMemory(placeKey);
  let error = "";
  let loading = null;

  const grid = { box, options, canEdit: options.canEdit, selected: new Set(), shown: ROWS_SHOWN, extra: 0, remember, table: null,
    view: null, rows: [],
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
    // Filters and the order of rows change for this reader only; everything else changes the view for all.
    changeView(change) {
      const isOwn = Object.keys(change).every(word => OWN_WORDS.includes(word));
      if (isOwn) {
        const mine = Object.fromEntries(OWN_WORDS.map(word => [word, change[word] ?? grid.view[word]]));
        const isSame = OWN_WORDS.every(word => JSON.stringify(mine[word] || "") === JSON.stringify(grid.shared[word] || ""));
        if (isSame) {
          delete memory.mine[grid.view.name];
        } else {
          memory.mine[grid.view.name] = mine;
        }
        remember();
        grid.draw();
        return true;
      }
      if (grid.isLocked) {
        toast("Виды и колонки этой таблицы закреплены. Снять: настройки таблицы, «Вся таблица»");
        return false;
      }
      return grid.changeViews(raw => setView(raw, grid.view.name, { ...grid.shared, ...change }));
    },
    hasMine: () => !!memory.mine[grid.view.name],
    shareMine() {
      const mine = memory.mine[grid.view.name];
      delete memory.mine[grid.view.name];
      remember();
      return grid.changeViews(raw => setView(raw, grid.view.name, { ...grid.shared, ...mine }));
    },
    dropMine() {
      delete memory.mine[grid.view.name];
      remember();
      grid.draw();
    },
    // questions: lines "question Вид / Колонка: ..." of a form, null leaves them as they are. isQuiet: the reader stays on the open view.
    replaceView(name, view, questions = null, { isQuiet = false } = {}) {
      if (!isQuiet && (view || memory.view === name)) {
        memory.view = view ? view.name : "";
      }
      return grid.changeViews(raw => {
        const next = setView(raw, name, view);
        return !questions ? next : Object.entries(questions).reduce((text, [column, words]) => setExtra(text, "question",
          `${view.name} / ${column}`,
          words ? { kind: "question", name: `${view.name} / ${column}`, text: words } : null), next);
      });
    },
    removeView(name) {
      const { views } = grid.table;
      const old = views.find(view => view.name === name);
      if (old && grid.replaceView(name, null)) {
        toast(`Вид «${name}» удалён`, { label: "Вернуть", run: () => {
          grid.replaceView(name, old);
          grid.orderViews(views.map(view => view.name));
        } });
      }
    },
    // "Доска" when no view has this name, else "Доска 2", "Доска 3".
    freeViewName(wanted) {
      const names = grid.table.views.map(entry => entry.name.toLowerCase());
      const clean = wanted.replace(/[;:|\r\n]/g, " ").trim() || "Вид";
      let name = clean;
      for (let number = 2; names.includes(name.toLowerCase()); number++) {
        name = `${clean} ${number}`;
      }
      return name;
    },
    orderViews: names => grid.changeViews(raw => orderViews(raw, names)),
    copyView(view = grid.shared) {
      const names = grid.table.views.map(entry => entry.name);
      const name = grid.freeViewName(view.name);
      // The link of a form belongs to one form: its copy starts without one, with the same questions.
      const lines = grid.table.extras.filter(extra => extra.kind === "question" && extra.name.startsWith(`${view.name} / `));
      const questions = view.kind === "form" ? Object.fromEntries(lines.map(extra => [extra.name.slice(view.name.length + 3), extra.text]))
        : null;
      if (grid.replaceView(name, { ...view, name, link: "" }, questions)) {
        grid.orderViews(names.flatMap(entry => (entry === view.name ? [entry, name] : [entry])));
      }
    },
    addressOfView: view => `${location.href.split("#")[0]}${pageAddress(options.path, `view:${grid.table.name}/${view.name}`)}`,
    groupNames: () => (grid.view.group ? groupNamesOf(groupRows(grid.table, grid.table.rows, grid.view.group, grid.read, grid.view.by))
      : []),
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
    addQuietly: values => grid.attempt(raw => addRow(raw, { ...defaultValues(grid.table, grid.place), ...grid.valuesOfView(), ...values })),
    // A row of the related table opens in the window of its own table: on this page or on another one.
    openRelated(column, name) {
      const goal = readRelation(column.detail);
      const target = grid.read.targetOf(column).table;
      const wanted = entry => rowTitle(entry).toLowerCase() === name.toLowerCase();
      if (target === grid.table) {
        grid.openRow(grid.table.rows.find(wanted));
        return;
      }
      const path = goal.path ? resolveTarget(goal.path, grid.options.path)?.path : grid.options.path;
      let isOpened = false;
      createTable({ kind: "linked", raw: `\`\`\`linked [[${path}#${target.name}]]\nview Таблица: table\n\`\`\`\n` }, { ...options,
        isLinked: true, onChange: () => {},
        key: `related ${path}#${target.name}`, onDraw(other) {
          const row = other.table.rows.find(wanted);
          if (row && !isOpened) {
            isOpened = true;
            other.openRow(row);
          }
        } });
    },
    // New rows of the related table, made while choosing. False when they were refused; the reason is shown.
    async addRelated(column, names) {
      const goal = readRelation(column.detail);
      const target = grid.read.targetOf(column).table;
      const add = raw => names.reduce((text, name) => addRow(text, { ...defaultValues(target, grid.place),
        [target.columns[0].name]: name }), raw);
      if (target === grid.table) {
        return grid.attempt(add);
      }
      try {
        const path = goal.path ? resolveTarget(goal.path, grid.options.path)?.path : grid.options.path;
        await options.changeOther(path, target.name, add);
        if (loaded.has(path.toLowerCase())) {
          loaded.delete(path.toLowerCase());
          waiting.add(path);
          await loadWaiting();
        }
        return true;
      } catch (problem) {
        toast(problemText(problem));
        return false;
      }
    },
    isLinkedTable: !!linked,
    newRow(values = {}) {
      const template = defaultTemplate(grid);
      if (template) {
        useTemplate(grid, template, values);
        return;
      }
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
        const added = addRow(raw, { ...defaultValues(grid.table, grid.place), ...grid.valuesOfView() });
        const { rows } = parseTable(added);
        const goal = row.row + (isBelow ? 1 : 0);
        return goal >= rows.length ? added : moveRow(added, rows.length, goal);
      });
    },
    copyRows(rows) {
      grid.attempt(raw => addRows(raw, copyValues(grid.table, rows)));
      grid.selected.clear();
      grid.draw();
    },
    async removeRows(numbers) {
      const { rows } = grid.fresh();
      const chosen = rows.filter(row => numbers.includes(row.row));
      const all = withChildren(grid.fresh(), chosen);
      const more = all.length - chosen.length;
      const isAgreed = await confirmDialog(chosen.length > 1 ? `Удалить строк: ${chosen.length}?` : "Удалить строку?",
        `${more ? `Вместе с подзадачами: ${more}. ` : ""}${
          chosen.some(row => titleTarget(row.cells[0])) ? "Страница строки останется в дереве. " : ""
        }Прошлая версия таблицы останется в истории.`,
        "Удалить", { danger: true });
      if (isAgreed) {
        grid.attempt(raw => deleteRows(raw, all.map(row => row.row)));
        grid.selected.clear();
        grid.draw();
      }
      return isAgreed;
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
    // The place of a row in an address: its number when it has one, else its name.
    addressOf(row) {
      const id = grid.table.columns.findIndex(column => column.type === "id");
      const base = location.href.split("#")[0];
      return id >= 0 && row.cells[id] ? `${base}#/row/${encodeURIComponent(row.cells[id])}`
        : `${base}${pageAddress(grid.options.path, `row:${grid.table.name}/${rowTitle(row)}`)}`;
    },
    openRow(row) {
      if (grid.view?.open === "full" && titleTarget(row.cells[0])) {
        grid.openRowPage(row).catch(problem => toast(problemText(problem)));
      } else {
        openRowDialog(grid, row);
      }
    },
    layoutDialog: () => layoutDialog(grid),
    chooseView(name) {
      memory.view = name;
      memory.left = undefined;
      grid.extra = 0;
      grid.selected.clear();
      grid.draw();
    },
    // A view of another table inside the page of a row.
    drawOther(part) {
      const path = part.path ? resolveTarget(part.path, grid.options.path)?.path || part.path : grid.options.path;
      const place = make("div", {}, make("p", { class: "soft", text: "Открываю таблицу…" }));
      options.tablesOf(path).then(tables => {
        const found = tables.find(entry => entry.name.toLowerCase() === part.table.toLowerCase()) || tables[0];
        const view = found?.views.find(entry => entry.name.toLowerCase() === part.view.toLowerCase());
        const words = view ? found.lines[view.at].trim() : "view Таблица: table";
        place.replaceChildren(createTable({ kind: "linked",
          raw: `\`\`\`linked [[${path}#${found?.name || part.table}]]\n${words}\n\`\`\`\n` },
          { ...options, isLinked: true, onChange: () => {}, onDraw: null, key: `part ${path}#${part.table} ${part.view}` }));
      }).catch(problem => place.replaceChildren(make("p", { class: "problem", text: problemText(problem) })));
      return place;
    },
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
        if (!column.detail.trim()) {
          throw new Error("У кнопки нет действий. Задайте их в настройке колонки");
        }
        if (await mayGoOn(column.detail)) {
          const now = grid.findRow(row);
          const answer = await options.change("row_press", { path: grid.options.path, name: grid.table.name, row: now?.row || row.row,
            column: column.name });
          await options.showSteps(answer);
          if (linked) {
            await loadLinked();
          }
        }
      } catch (problem) {
        toast(problemText(problem));
      }
    },
    // A line of the description goes through the service: it checks the words and says what is wrong. old: [kind, name] of the line it
    // replaces.
    async checkedLine(line, old) {
      const place = { path: grid.options.path, name: grid.table.name };
      await options.change("table_define", { ...place, line });
      if (old) {
        await options.change("table_undefine", { ...place, kind: old[0], of: old[1] });
      }
      if (linked) {
        await loadLinked();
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
      return [...new Set([...state.people.map(person => person.name), ...(column.type === "person" ? state.groups.map(group => group.name)
        : []), ...grid.usedValues(column)])];
    },
    resolve: path => resolveTarget(path, grid.options.path)?.path || path,
    ownTables: () => (linked ? [grid.table] : options.ownTables?.() || [grid.table]),
    tablesOf: path => options.tablesOf(resolveTarget(path, grid.options.path)?.path || path),
    readPage: path => options.readPage(path),
    changeOther: (path, name, change) => options.changeOther(path, name, change),
    related: (goal, from) => related(goal, from),
    mailOf: name => state.people.find(person => person.name === name)?.email || "",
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
      remember();
      grid.draw();
    },
    isTreeClosed: row => memory.closedTrees.has(rowTitle(row)),
    toggleTree(row) {
      if (!memory.closedTrees.delete(rowTitle(row))) {
        memory.closedTrees.add(rowTitle(row));
      }
      remember();
      grid.draw();
    },
    columnDialog: (column, before) => columnDialog(grid, column, before),
    columnBasket: () => columnBasket(grid),
    filterDialog: name => filterDialog(grid, name),
    extrasDialog: kind => (kind === "rule" ? rulesDialog(grid) : templatesDialog(grid)),
    linksDialog: () => workDialog(grid),
    rowMenu: (anchor, row) => rowMenu(grid, anchor, row),
    importCsv: () => importCsv(grid),
    exportCsv: isWhole => exportCsv(grid, isWhole),
    renameTable() {
      const name = make("input", { value: grid.table.name, "aria-label": "Название", required: true });
      formDialog("Название таблицы", [line("Название", name)], "Сохранить", () => grid.attempt(raw =>
        raw.replace(/^(\s*[`~]+\s*table)[^\n]*/, `$1 ${name.value.replace(/[\r\n`]/g, " ").trim()}`)));
    },
  });

  // ---------------- tables of other pages for relations ----------------
  function related(goal, from = grid.options.path) {
    const path = goal.path ? resolveTarget(goal.path, from)?.path || goal.path : from;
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
    if (tables.problem) {
      return tables;
    }
    tables.forEach(table => Object.assign(table, { path }));
    return (goal.name ? tables.find(table => table.name.toLowerCase() === goal.name.toLowerCase()) : tables[0]) || null;
  }

  async function loadWaiting() {
    const paths = [...waiting].filter(path => path && !loaded.has(path.toLowerCase()));
    waiting.clear();
    if (!paths.length || !options.tablesOf) {
      return;
    }
    await Promise.all(paths.map(async path => {
      loaded.set(path.toLowerCase(), await options.tablesOf(path).catch(problem =>
        ({ problem: `Не открылась страница «${path.split("/").pop()}»: ${problemText(problem)}` })));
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
  const toggleSearch = () => {
    memory.isSearching = !memory.isSearching;
    memory.search = "";
    grid.draw();
    box.querySelector(".table-search")?.focus();
  };

  // A view that takes its rows from another table: "from [[Планы.md#Встречи]]". The tabs stay, the inside is that table.
  function drawFrom(view) {
    const words = writeView({ ...view, from: "" });
    return createTable({ kind: "linked", raw: `\`\`\`linked ${view.from}\n${words}\n\`\`\`\n` }, { ...options, path: grid.options.path,
      isLinked: true,
      isInside: true, key: `${options.key} from ${view.name}`, onDraw: null, onChange(next) {
        const [changed] = parseTable(next).views;
        grid.changeViews(raw => setView(raw, view.name, { ...changed, from: view.from }));
      } });
  }

  function drawHead(views) {
    const { table, view } = grid;
    if (options.isInside) {
      return make("header", { class: "table-head is-inside" }, drawConditions(grid, { sortDialog, settingsMenu, toggleSearch }));
    }
    return make("header", { class: "table-head" }, table.name ? make("strong", { class: "table-name", text: table.name }) : null,
      drawTabs(grid, views), view.from
        ? make("div", { class: "conditions" }, grid.canEdit ? make("button", { type: "button", class: "quiet small", text: "Таблица",
          onclick: event => settingsMenu(grid, event.currentTarget) }) : null)
        : drawConditions(grid, { sortDialog, settingsMenu, toggleSearch }));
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
      run: () => useTemplate(grid, template) })), { label: "Шаблоны строк" }), { class: "quiet small" }));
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
    table.path = grid.options.path;
    grid.table = table;
    if (table.headerAt < 0) {
      box.replaceChildren(make("pre", { text: own }));
      return;
    }
    const views = table.views.length ? table.views : [emptyView("table")];
    grid.memory = memory;
    grid.shared = views.find(entry => entry.name === memory.view) || views[0];
    grid.view = { ...grid.shared, ...memory.mine[grid.shared.name] };
    grid.isLocked = table.extras.some(extra => extra.kind === "lock");
    grid.canShape = grid.canEdit && !grid.isLocked;
    limitGrid(grid);
    grid.shown = Number(grid.view.load || ROWS_SHOWN) + grid.extra;
    grid.place = { now: studioNow(Date.now()), me: state.me?.name || "",
      groups: state.groups.filter(group => group.isMine).map(group => group.name) };
    grid.read = createReader(table, { related, now: grid.place.now, mailOf: grid.mailOf });
    grid.rows = viewRows(table, table.isPlain ? null : grid.view, grid.read, grid.place).filter(matches);
    const { kind } = grid.view;
    if (!options.isWidget && !options.isInside && !grid.isLinkedTable && !table.isPlain) {
      noteViews(options.path, table.name, table.views);
    }
    const scroller = box.querySelector(".table-scroll, .board");
    const scrollLeft = scroller?.scrollLeft || 0;
    const isOutside = !!grid.view.from && !table.isPlain;
    const groups = grid.view.group && ["table", "list", "board", "timeline"].includes(kind)
      ? groupRows(table, grid.rows, grid.view.group, grid.read, grid.view.by) : [{ rows: grid.rows }];
    const longest = Math.max(0, ...groups.map(group => group.rows.length));
    const isLong = !isOutside && longest > grid.shown && ["table", "list", "board", "gallery", "feed", "timeline"].includes(kind);
    const hasAdd = grid.canEdit && !isOutside && !WITHOUT_ROWS.includes(kind);
    box.replaceChildren(...[
      table.isPlain || options.isBare ? null : drawHead(views),
      limitLine(grid),
      memory.isSearching && !table.isPlain ? drawSearch() : null,
      table.isPlain ? null : sprintLine(grid),
      grid.selected.size ? drawBulkBar(grid) : null,
      isOutside ? drawFrom(grid.view) : (table.isPlain ? drawTable : BODIES[kind])(grid),
      !grid.rows.length && !table.isPlain && !isOutside && !WITHOUT_ROWS.includes(kind) ? make("p", { class: "empty",
        text: table.rows.length ? "Под фильтр ничего не подходит" : "Строк пока нет" }) : null,
      isLong ? button(`Показать ещё (${longest - grid.shown})`, () => {
        grid.extra += Number(grid.view.load || ROWS_SHOWN);
        grid.draw();
      }, { class: "quiet small show-more" }) : null,
      hasAdd ? addButton() : null,
    ].filter(Boolean));
    const next = box.querySelector(".table-scroll, .board");
    if (next) {
      next.scrollLeft = scrollLeft;
    }
    grid.range?.drawAgain();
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
  if (linked && !options.given) {
    grid.canEdit = false;
    loadLinked();
  }
  grid.range = grid.canEdit || linked ? createRange(grid) : null;
  grid.draw();
  box.grid = grid;
  return box;
}

