// Rows from outside: how big a new table or grid is, what cells from the clipboard become, what an Excel file becomes.
import { changeFor, createObject, topLayer } from "./shared/objects.mjs";
import { GRID_LIMITS, gridOf } from "./shared/widget_grid.mjs";
import { mergeCells, rangeOf } from "./shared/cell_looks.mjs";
import { TABLE_LIMITS, tableFromRows, parseRows } from "./shared/widget_table.mjs";
import { readXlsx } from "./shared/xlsx.mjs";
import { element, field, openDialog, toast } from "./dom.mjs";
import { icon } from "./icons.mjs";
import { openPanel } from "./look_menus.mjs";

const SQUARES = { rows: 8, columns: 10 };
const MOST_THINGS = 900;
const SHEET_FILE = /\.(xlsx|csv|tsv)$/i;
const NOTE = { width: 200, height: 200, gap: 24 };

// ---------------------------------------------------------------- the size of a new table or grid

// The squares choose with one press, the numbers go up to 50 × 50.
export function sizePanel(screen, first = "grid") {
  const { tools } = screen;
  let kind = first;
  let [rows, columns] = [2, 3];
  return ({ refresh, close }) => {
    const make = () => {
      close();
      tools.addWidget(kind, kind === "grid" ? gridOf(rows, columns)
        : tableFromRows(Array.from({ length: rows }, () => Array.from({ length: columns }, () => ""))));
    };
    const words = element("b", {}, `${rows} × ${columns}`);
    const squares = element("div", { class: "sizesquares", role: "group", "aria-label": "Строк и колонок" });
    const light = () => {
      words.textContent = `${rows} × ${columns}`;
      squares.querySelectorAll("button").forEach(node => node.classList.toggle("on", node.dataset.row <= rows
        && node.dataset.column <= columns));
    };
    for (let row = 1; row <= SQUARES.rows; row++) {
      for (let column = 1; column <= SQUARES.columns; column++) {
        const look = () => {
          [rows, columns] = [row, column];
          light();
        };
        squares.append(element("button", { type: "button", "aria-label": `${row} × ${column}`, "data-row": row, "data-column": column,
          onpointerenter: look, onfocus: look, onclick: () => {
            look();
            make();
          } }));
      }
    }
    const number = (name, label, value, run) => {
      const input = element("input", { type: "number", name, min: 1, max: 50, value, inputmode: "numeric", oninput: () => {
        run(Math.max(1, Math.min(50, Math.round(Number(input.value)) || 1)));
        light();
      } });
      return field(label, input);
    };
    light();
    const chip = (name, label) => element("button", { type: "button", class: "chip", "data-kind": name,
      "aria-pressed": String(kind === name),
      onclick: () => {
        kind = name;
        refresh();
      } }, label);
    return [
      element("div", { class: "scopes" }, chip("grid", "Сетка для вещей"), chip("table", "Таблица для слов")),
      squares, element("p", { class: "sizewords" }, words),
      element("div", { class: "sizenumbers" }, number("rows", "Строк, до 50", rows, value => {
        rows = value;
      }), number("columns", "Колонок, до 50", columns, value => {
        columns = value;
      })),
      element("button", { type: "button", class: "primary", "data-action": "make", onclick: make }, "Поставить"),
    ];
  };
}

export const openSize = (screen, button, kind) => openPanel(button, sizePanel(screen, kind), { isBeside: true });

// ---------------------------------------------------------------- rows -> things on the board

const filled = rows => rows.reduce((sum, row) => sum + row.filter(text => String(text).trim()).length, 0);

function assertFits(count) {
  if (count > MOST_THINGS) {
    throw new Error(`Получится ${count} стикеров, за раз не больше ${MOST_THINGS}. Возьмите часть строк или таблицу`);
  }
}

// Every cell with words is a sticky; they stand as the cells stood.
export function rowsToStickies(tools, rows, near = null) {
  assertFits(filled(rows));
  const across = Math.max(...rows.map(row => row.length));
  const step = NOTE.width + NOTE.gap;
  const block = { width: across * step - NOTE.gap, height: rows.length * step - NOTE.gap };
  const [middleX, middleY] = tools.freePoint("sticky", block, near);
  const layer = topLayer(tools.store.objects.values());
  const notes = rows.flatMap((row, down) => row.flatMap((text, along) => (String(text).trim() ? [createObject("sticky", {
    color: tools.options.sticky.color, text: String(text).trim(), width: NOTE.width, height: NOTE.height, z: layer + 1,
    x: Math.round(middleX - block.width / 2 + along * step), y: Math.round(middleY - block.height / 2 + down * step) })] : [])));
  tools.store.edit([...notes.map(changeFor), ...tools.membership(notes.map(note => note.id),
    new Map([...tools.store.objects, ...notes.map(note => [note.id, note])]))]);
  tools.select(notes.map(note => note.id), { isAlone: true });
  return notes;
}

// The first row gives the names of the columns, every other cell with words is a sticky in its cell of the grid.
export function rowsToGrid(tools, rows, near = null) {
  const [titles, ...body] = rows.length > 1 ? rows : [[], ...rows];
  const across = Math.max(...rows.map(row => row.length));
  if (body.length > GRID_LIMITS.rows || across > GRID_LIMITS.columns) {
    throw new Error(`В сетке не больше ${GRID_LIMITS.rows} строк и ${GRID_LIMITS.columns} колонок, здесь ${body.length} × ${across}`);
  }
  assertFits(filled(body));
  const grid = tools.addWidget("grid", gridOf(body.length, across, { columns: titles.map(text => String(text).trim()) }), { near });
  const layer = topLayer(tools.store.objects.values());
  const notes = body.flatMap((row, down) => row.flatMap((text, along) => (String(text).trim() ? [createObject("sticky", {
    color: tools.options.sticky.color, text: String(text).trim(), frame: grid.id, inCell: `${grid.rows[down]}.${grid.columns[along]}`,
    x: grid.x, y: grid.y, width: NOTE.width, height: NOTE.height, z: layer + 1 })] : [])));
  tools.store.edit(notes.map(changeFor), { isUndoable: true });
  tools.showWhole(tools.store.objects.get(grid.id));
  return grid;
}

export function rowsToTable(tools, rows, { merges = [], near = null, header = true } = {}) {
  const set = tableFromRows(rows, { header });
  const object = { type: "table", ...set };
  for (const [first, last] of merges) {
    const at = ({ row, column }) => ({ key: set.rows[row], name: set.columns[column] });
    if (set.rows[last.row] && set.columns[last.column]) {
      Object.entries(mergeCells(object, rangeOf(object, at(first), at(last)))).forEach(([name, value]) => {
        if (value === null) {
          delete set[name];
        } else {
          set[name] = value;
        }
      });
    }
  }
  return tools.addWidget("table", set, { near });
}

// ---------------------------------------------------------------- cells from the clipboard: a table at once, with a way to choose another

export class PasteChoice {
  constructor(screen) {
    this.screen = screen;
    this.node = element("div", { class: "pastebar", role: "group", "aria-label": "Чем вставить ячейки", hidden: true });
    screen.stage.append(this.node);
  }

  show({ id, rows }) {
    const { tools, store } = this.screen;
    const near = () => {
      const { x, y, width, height } = store.objects.get(id);
      return [x + width / 2, y + height / 2];
    };
    const other = (name, face, label, run) => element("button", { type: "button", class: "chip", "data-paste": name, onclick: () => {
      try {
        const place = near();
        run(place);
        store.edit([{ id, set: { deleted: true } }]);
        this.hide();
      } catch (error) {
        toast(error.message, { isBad: true });
      }
    } }, icon(face, 16), label);
    this.id = id;
    this.node.replaceChildren(element("span", {}, "Вставлено таблицей"),
      other("sticky", "sticky", "Стикерами", place => rowsToStickies(tools, rows, place)),
      other("grid", "grid", "Сеткой", place => rowsToGrid(tools, rows, place)),
      element("button", { type: "button", class: "tool", "aria-label": "Оставить таблицу", title: "Оставить таблицу", "data-paste": "keep",
        onclick: () => this.hide() }, icon("check", 18)));
    this.node.hidden = false;
  }

  // The offer lives while the pasted table is chosen and nobody writes in it.
  selected() {
    const { tools } = this.screen;
    if (!this.node.hidden && (tools.editing || tools.selection.size !== 1 || !tools.selection.has(this.id))) {
      this.hide();
    }
  }

  hide() {
    this.node.hidden = true;
  }

  close() {
    this.node.remove();
  }
}

// ---------------------------------------------------------------- a file with rows

export async function sheetsOf(file) {
  if (!/\.xlsx$/i.test(file.name)) {
    return [{ name: file.name, rows: parseRows(await file.text()), merges: [] }];
  }
  return readXlsx(new Uint8Array(await file.arrayBuffer()));
}

export const isSheetFile = file => SHEET_FILE.test(file.name);

// An Excel or CSV file: a table, a grid or just the file on the board, as the person says.
export async function openSheetFile(screen, file, place = null) {
  const { tools } = screen;
  let sheets;
  try {
    sheets = (await sheetsOf(file)).filter(sheet => filled(sheet.rows));
    if (!sheets.length) {
      throw new Error("в файле нет ни одной заполненной ячейки");
    }
  } catch (error) {
    toast(`«${file.name}» не прочитался: ${error.message}`, { isBad: true });
    return;
  }
  const isExcel = /\.xlsx$/i.test(file.name);
  const choices = [["table", "table", "Таблица", "Слова и числа в ячейках, можно построить график"],
    ["grid", "grid", "Сетка со стикерами", "Каждая ячейка станет стикером на своём месте"],
    ...(isExcel ? [["file", "file", "Файл как есть", "Карточка с файлом, открывается и скачивается"]] : [])];
  const which = element("select", { name: "sheet" }, sheets.map((sheet, index) => element("option", { value: index },
    `${sheet.name} (${sheet.rows.length} × ${Math.max(...sheet.rows.map(row => row.length))})`)));
  const run = name => {
    const { rows, merges } = sheets[Number(which.value) || 0];
    if (name === "file") {
      screen.addFiles([file], place, { isAsIs: true });
      return;
    }
    if (name === "grid") {
      rowsToGrid(tools, rows, place);
      return;
    }
    rowsToTable(tools, rows, { merges, near: place });
    const across = Math.max(...rows.map(row => row.length));
    if (rows.length > TABLE_LIMITS.rows || across > TABLE_LIMITS.columns) {
      toast(`В таблицу вошли первые ${TABLE_LIMITS.rows} строк и ${TABLE_LIMITS.columns} колонок, в файле ${rows.length} × ${across}`);
    }
  };
  const problem = element("p", { class: "problem", role: "alert", hidden: true });
  const close = openDialog(`Что сделать из «${file.name}»`, element("div", { class: "stack" },
    sheets.length > 1 ? field("Лист", which) : null,
    choices.map(([name, face, label, words]) => element("button", { type: "button", class: "choice", "data-choice": name, onclick: () => {
      try {
        run(name);
        close();
      } catch (error) {
        problem.textContent = error.message;
        problem.hidden = false;
      }
    } }, icon(face, 24), element("span", {}, element("b", {}, label), element("small", {}, words)))), problem));
}

