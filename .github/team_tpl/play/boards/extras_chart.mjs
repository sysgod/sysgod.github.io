// A chart with its own numbers: the window where they are typed or pasted, the kinds, the title, the legend and the numbers on the marks.
import { cellField, cellsOf, linesOf, newKey } from "./shared/cells.mjs";
import { CHART_KINDS } from "./shared/objects.mjs";
import { hasOwnNumbers, isRound, numbersOf } from "./shared/widget_chart.mjs";
import { chartNumbers, parseRows, rowsOf } from "./shared/widget_table.mjs";
import { layoutOf } from "./shared/widgets.mjs";
import { title } from "./look_menus.mjs";
import { element, field, openDialog } from "./dom.mjs";
import { icon } from "./icons.mjs";

const EXAMPLE = [["", "Доход", "Расход"], ["Янв", 12, 8], ["Фев", 18, 9], ["Мар", 26, 14]];
const MOST_ROWS = 60;
const MOST_COLUMNS = 12;

export const ownChart = () => ({ chart: "bar", text: "", ...chartNumbers(EXAMPLE) });

const checked = (isChosen, entry) => ({ icon: isChosen ? "check" : "", ...entry });

// ---------------------------------------------------------------- the window with the numbers

// Works on keys of rows and columns, and saves only what was changed here: what another person typed meanwhile stays.
class NumbersForm {
  constructor(tools, id) {
    this.tools = tools;
    this.id = id;
    const object = tools.store.objects.get(id);
    this.rows = [...linesOf(object, "rows")];
    this.columns = [...linesOf(object, "columns")];
    this.gone = [];
    this.before = new Map(this.places().map(([row, column]) => [`${row}.${column}`, String(cellsOf(object).get(row)?.[column] ?? "")]));
    this.words = new Map(this.before);
    this.text = element("input", { name: "title", maxlength: 200, value: object.text || "", placeholder: "Название графика" });
    this.sheet = element("div", { class: "numbersheet", role: "group", "aria-label": "Числа графика" });
    this.close = openDialog("Числа графика", element("form", { class: "stack", onsubmit: event => {
      event.preventDefault();
      this.save();
    } }, field("Название", this.text), this.sheet,
    element("p", { class: "soft" }, "Первая колонка: подписи. Каждая следующая: ряд чисел. Ячейки из Excel можно вставить сюда целиком."),
    element("div", { class: "actions" },
      element("button", { type: "button", class: "ghost", "data-action": "add_row", onclick: () => this.grow("rows") }, icon("plus", 18),
        "Строка"),
      element("button", { type: "button", class: "ghost", "data-action": "add_series", onclick: () => this.grow("columns") }, icon("plus",
        18), "Ряд чисел"),
      element("button", { type: "submit", class: "primary" }, "Готово"))), { wide: true });
    this.fill();
  }

  places() {
    return this.rows.flatMap(row => this.columns.map(column => [row, column]));
  }

  grow(name, count = 1) {
    const room = (name === "rows" ? MOST_ROWS : MOST_COLUMNS) - this[name].length;
    if (room < count) {
      const most = name === "rows" ? `${MOST_ROWS} строк` : `${MOST_COLUMNS} рядов`;
      this.tools.emit("hint", { text: `Больше ${most} на графике не прочитать` });
    }
    for (let i = 0; i < Math.min(count, room); i++) {
      this[name].push(newKey(name[0]));
    }
    this.fill();
  }

  drop(name, key) {
    this[name] = this[name].filter(entry => entry !== key);
    this.gone.push(key);
    this.fill();
  }

  put(row, column, value) {
    this.words.set(`${row}.${column}`, value);
  }

  // Cells copied from Excel spread from the field they were pasted into.
  paste(event, rowIndex, columnIndex) {
    const text = event.clipboardData.getData("text/plain");
    if (!/[\t\n]/.test(text.trim())) {
      return;
    }
    event.preventDefault();
    const rows = parseRows(text);
    const [high, wide] = [rowIndex + rows.length - this.rows.length, columnIndex + Math.max(...rows.map(row => row.length))
      - this.columns.length];
    if (high > 0) {
      this.grow("rows", high);
    }
    if (wide > 0) {
      this.grow("columns", wide);
    }
    rows.forEach((row, down) => row.forEach((value, along) => {
      const place = [this.rows[rowIndex + down], this.columns[columnIndex + along]];
      if (place.every(Boolean)) {
        this.put(...place, value);
      }
    }));
    this.fill();
  }

  fill() {
    this.sheet.style.setProperty("--columns", this.columns.length);
    const cell = (row, rowIndex) => (column, columnIndex) => {
      const name = rowIndex ? (columnIndex ? `Число, строка ${rowIndex}, ряд ${columnIndex}` : `Подпись ${rowIndex}`)
        : columnIndex ? `Имя ряда ${columnIndex}` : "Угол";
      return element("input", { value: this.words.get(`${row}.${column}`) || "", "aria-label": name, maxlength: 200,
        "data-place": `${rowIndex}.${columnIndex}`, class: rowIndex && columnIndex ? "number" : "name",
        inputmode: rowIndex && columnIndex ? "decimal" : "text",
        oninput: event => this.put(row, column, event.target.value), onpaste: event => this.paste(event, rowIndex, columnIndex) });
    };
    const remove = (name, key, label, isOn) => element("button", { type: "button", class: "tool", title: label, "aria-label": label,
      disabled: !isOn, onclick: () => this.drop(name, key) }, icon("close", 16));
    this.sheet.replaceChildren(...this.rows.flatMap((row, rowIndex) => [...this.columns.map(cell(row, rowIndex)),
      rowIndex ? remove("rows", row, `Убрать строку ${rowIndex}`, this.rows.length > 2) : element("span")]),
    ...this.columns.map((column, index) => (index ? remove("columns", column, `Убрать ряд ${index}`, this.columns.length > 2)
      : element("span"))), element("span"));
  }

  save() {
    const { store } = this.tools;
    const object = store.objects.get(this.id);
    if (!object) {
      this.close();
      this.tools.emit("hint", { text: "График уже убрали с доски" });
      return;
    }
    const set = {};
    for (const [row, column] of this.places()) {
      const place = `${row}.${column}`;
      const words = (this.words.get(place) || "").trim();
      if (words !== (this.before.get(place) || "")) {
        set[cellField(row, column)] = words || null;
      }
    }
    for (const name of ["rows", "columns"]) {
      const known = linesOf(object, name);
      const next = [...known.filter(key => !this.gone.includes(key)), ...this[name].filter(key => !known.includes(key))];
      if (next.join() !== known.join()) {
        set[name] = next;
      }
    }
    Object.keys(object).filter(name => name.startsWith("cell.") && name.split(".").some(key => this.gone.includes(key)))
      .forEach(name => {
        set[name] = null;
      });
    if (this.text.value.trim() !== (object.text || "")) {
      set.text = this.text.value.trim();
    }
    this.tools.editInside(object, set);
    this.close();
  }
}

export const openNumbers = (tools, id) => new NumbersForm(tools, id);

// ---------------------------------------------------------------- the look and the bar

function chartPanel(bar, id) {
  const { tools } = bar;
  return ({ refresh }) => {
    const object = tools.store.objects.get(id);
    if (!object) {
      return [];
    }
    const item = (name, label, isOn, set) => element("button", { type: "button", class: "menuitem", "data-menu": name,
      "aria-pressed": String(isOn), onclick: () => {
        tools.editInside(tools.store.objects.get(id), set);
        refresh();
      } }, isOn ? icon("check", 18) : element("i"), element("span", {}, label));
    const { data, marks } = layoutOf(object, tools.store.objects);
    const isNumbered = object.chartLabels ? object.chartLabels === "on" : isRound(object) || (data.series.length === 1
      && marks.items.length <= 12);
    return [
      title("Показывать"),
      item("chart_title", "Название", !object.noTitle, { noTitle: object.noTitle ? null : true }),
      item("chart_legend", "Подписи рядов", !object.noLegend, { noLegend: object.noLegend ? null : true }),
      item("chart_labels", "Числа", isNumbered, { chartLabels: isNumbered ? "off" : "on" }),
    ];
  };
}

export function chartButtons(bar, object) {
  const { tools } = bar;
  const { objects } = tools.store;
  const kind = object.chart || "bar";
  const tables = [...objects.values()].filter(entry => entry.type === "table");
  const isOwn = hasOwnNumbers(object);
  const table = numbersOf(object, objects);
  const toOwn = () => {
    tools.editInside(object, { source: null, ...chartNumbers(table ? rowsOf(table) : EXAMPLE) });
    openNumbers(tools, object.id);
  };
  return [
    bar.menuButton("chartkind", `Вид графика: ${CHART_KINDS[kind]}`, () => Object.entries(CHART_KINDS).map(([name, label]) => ({
      name: `chart_${name}`, icon: `chart_${name}`, label: name === kind ? `${label}, сейчас` : label,
      run: () => tools.change({ chart: name }) })), icon(`chart_${kind}`)),
    isOwn ? bar.button("numbers", "Числа графика", () => openNumbers(tools, object.id))
      : bar.menuButton("numbers", "Откуда числа", () => [
        ...tables.map(entry => checked(entry.id === object.source, { name: "source",
          label: rowsOf(entry).flat().filter(Boolean).slice(0, 3).join(", ") || "Пустая таблица",
          run: () => tools.change({ source: entry.id }) })),
        { name: "own_numbers", icon: "edit", label: "Свои числа, без таблицы", run: toOwn }]),
    bar.panelButton("chartlook", "Название и подписи", () => chartPanel(bar, object.id)),
    bar.button("edit", "Заголовок", () => tools.edit(object.id)),
  ];
}
