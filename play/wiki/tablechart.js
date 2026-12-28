// The chart and the form of a table. grid is the open table (tableview.js).
import { button, make, toast } from "./dom.js";
import { line } from "./asks.js";
import { isPhone } from "./state.js";
import { chipClass, numberText, READ_ONLY_TYPES } from "./tablecells.js";
import { CHOICE_TYPES, formatValue } from "./table.js";
import { chartNumbers } from "./tabledata.js";

export const CHART_KINDS = { column: "Столбцы", bar: "Полосы", line: "Линия", donut: "Кольцо", number: "Число" };
const SVG = "http://www.w3.org/2000/svg";
// On a phone the picture is narrower, so that its letters stay readable.
let chartWidth = 720;
const HEIGHT = 300;
const EDGE = { left: 46, right: 12, top: 18, bottom: 34 };
const COLOUR_NAMES = ["blue", "orange", "green", "purple", "red", "yellow", "pink", "brown", "gray"];
const MOST_GROUPS = 30;

function draw(name, attributes, text) {
  const node = document.createElementNS(SVG, name);
  Object.entries(attributes).forEach(([key, value]) => node.setAttribute(key, value));
  if (text !== undefined) {
    node.textContent = text;
  }
  return node;
}

const short = value => (Math.abs(value) >= 1e6 ? `${Math.round(value / 1e5) / 10} млн` : Math.abs(value) >= 1e4
  ? `${Math.round(value / 100) / 10} тыс.`
  : String(Math.round(value * 100) / 100));
const cut = (text, most) => (text.length > most ? `${text.slice(0, most - 1)}…` : text);
const withTitle = (node, text) => {
  node.append(draw("title", {}, text));
  return node;
};

// A round step for the lines of the scale: 1, 2, 5, 10, 20, 50...
function stepOf(most) {
  const rough = most / 4 || 1;
  const power = 10 ** Math.floor(Math.log10(rough));
  return [1, 2, 5, 10].map(value => value * power).find(value => value >= rough);
}

const fillOf = index => `chart-fill-${COLOUR_NAMES[index % COLOUR_NAMES.length]}`;

function scaleLines(svg, top, step, isAcross) {
  for (let value = 0; value <= top + step / 1000; value += step) {
    const share = value / top;
    const place = isAcross ? 130 + share * (chartWidth - 130 - 50) : HEIGHT - EDGE.bottom - share * (HEIGHT - EDGE.top - EDGE.bottom);
    svg.append(isAcross ? draw("line", { x1: place, x2: place, y1: 4, y2: svg.dataset.height - 22, class: "chart-line" })
      : draw("line", { x1: EDGE.left, x2: chartWidth - EDGE.right, y1: place, y2: place, class: "chart-line" }));
    svg.append(isAcross ? draw("text", { x: place, y: svg.dataset.height - 6, "text-anchor": "middle" }, short(value))
      : draw("text", { x: EDGE.left - 6, y: place + 4, "text-anchor": "end" }, short(value)));
  }
}

const partsOf = (group, names) => (group.parts.length ? group.parts.filter(part => part.value > 0)
  .map(part => ({ ...part, index: names.indexOf(part.label) }))
  : [{ label: group.label, value: Math.max(0, group.value), index: 0 }]);

function drawBars(numbers, names, isAcross) {
  const height = isAcross ? numbers.length * 34 + 30 : HEIGHT;
  const svg = draw("svg", { viewBox: `0 0 ${chartWidth} ${height}`, class: "chart", role: "img" });
  svg.dataset.height = height;
  const most = Math.max(1e-9, ...numbers.map(group => partsOf(group, names).reduce((sum, part) => sum + part.value, 0)));
  const step = stepOf(most);
  const top = Math.ceil(most / step) * step;
  scaleLines(svg, top, step, isAcross);
  const room = (chartWidth - EDGE.left - EDGE.right) / numbers.length;
  numbers.forEach((group, index) => {
    let sum = 0;
    const size = isAcross ? 22 : Math.min(64, room * 0.7);
    const middle = isAcross ? index * 34 + 19 : EDGE.left + room * (index + 0.5);
    for (const part of partsOf(group, names)) {
      const [low, high] = [sum / top, (sum + part.value) / top];
      sum += part.value;
      const [full, base] = isAcross ? [chartWidth - 180, 130] : [HEIGHT - EDGE.top - EDGE.bottom, HEIGHT - EDGE.bottom];
      const place = isAcross ? { x: base + low * full, y: middle - size / 2, width: Math.max(1, (high - low) * full - 1), height: size }
        : { x: middle - size / 2, y: base - high * full, width: size, height: Math.max(1, (high - low) * full - 1) };
      svg.append(withTitle(draw("rect", { ...place, rx: 3, class: fillOf(part.index) }),
        `${group.label}${group.parts.length ? `, ${part.label}` : ""}: ${part.value}`));
    }
    svg.append(isAcross ? draw("text", { x: 122, y: middle + 4, "text-anchor": "end" }, cut(group.label, 17))
      : draw("text", { x: middle, y: HEIGHT - 12, "text-anchor": "middle" }, cut(group.label, Math.max(3, Math.floor(room / 8)))));
    svg.append(isAcross ? draw("text", { x: 136 + sum / top * (chartWidth - 180), y: middle + 4, class: "chart-value" }, short(group.value))
      : draw("text", { x: middle, y: HEIGHT - EDGE.bottom - sum / top * (HEIGHT - EDGE.top - EDGE.bottom) - 5, "text-anchor": "middle",
        class: "chart-value" }, short(group.value)));
  });
  return svg;
}

function drawLines(numbers, names) {
  const svg = draw("svg", { viewBox: `0 0 ${chartWidth} ${HEIGHT}`, class: "chart", role: "img" });
  const series = names.length ? names.map(name => ({ name, values: numbers.map(group =>
    group.parts.find(part => part.label === name)?.value || 0) }))
    : [{ name: "", values: numbers.map(group => group.value) }];
  const most = Math.max(1e-9, ...series.flatMap(entry => entry.values));
  const step = stepOf(most);
  const top = Math.ceil(most / step) * step;
  scaleLines(svg, top, step, false);
  const room = (chartWidth - EDGE.left - EDGE.right) / numbers.length;
  const place = (value, index) => [EDGE.left + room * (index + 0.5),
    HEIGHT - EDGE.bottom - Math.max(0, value) / top * (HEIGHT - EDGE.top - EDGE.bottom)];
  series.forEach((entry, order) => {
    svg.append(draw("path", { d: entry.values.map((value, index) => `${index ? "L" : "M"}${place(value, index).join(" ")}`).join(""),
      class: `chart-stroke ${fillOf(order).replace("fill", "stroke")}` }));
    entry.values.forEach((value, index) => {
      const [x, y] = place(value, index);
      svg.append(withTitle(draw("circle", { cx: x, cy: y, r: 4, class: fillOf(order) }),
        `${numbers[index].label}${entry.name ? `, ${entry.name}` : ""}: ${value}`));
    });
  });
  const every = Math.ceil(numbers.length / 12);
  numbers.forEach((group, index) => index % every || svg.append(
    draw("text", { x: place(0, index)[0], y: HEIGHT - 12, "text-anchor": "middle" },
    cut(group.label, 12))));
  return svg;
}

function drawDonut(numbers) {
  const svg = draw("svg", { viewBox: "0 0 220 220", class: "chart is-donut", role: "img" });
  const positive = numbers.filter(group => group.value > 0);
  const total = positive.reduce((sum, group) => sum + group.value, 0);
  const round = 2 * Math.PI * 80;
  let done = 0;
  numbers.forEach((group, index) => {
    if (group.value > 0) {
      const size = group.value / total * round;
      svg.append(withTitle(draw("circle", { cx: 110, cy: 110, r: 80, class: `chart-ring ${fillOf(index).replace("fill", "stroke")}`,
        "stroke-dasharray": `${Math.max(1, size - (positive.length > 1 ? 2 : 0))} ${round}`, "stroke-dashoffset": -done,
        transform: "rotate(-90 110 110)" }),
      `${group.label}: ${group.value}`));
      done += size;
    }
  });
  svg.append(draw("text", { x: 110, y: 118, "text-anchor": "middle", class: "chart-total" }, short(total)));
  return svg;
}

export function drawChart(grid) {
  const { table, rows, view, read } = grid;
  const kind = Object.hasOwn(CHART_KINDS, view.chart) ? view.chart : "column";
  if (!view.group && kind !== "number") {
    return make("p", { class: "empty", text: "Графику нужна колонка для групп. Нажмите на название вида и выберите её." });
  }
  chartWidth = isPhone() ? 380 : 720;
  const all = chartNumbers(table, rows, { ...view, chart: kind }, read);
  if (kind === "number") {
    const measure = table.columns.find(column => column.name === view.count);
    return make("div", { class: "chart-number" }, make("b", { text: numberText(Math.round(all[0].value * 100) / 100,
      measure?.detail || "comma") }),
      make("span", { text: measure ? measure.name : "строк" }));
  }
  const numbers = all.filter(group => group.value || group.key).slice(0, MOST_GROUPS);
  if (!numbers.length) {
    return make("p", { class: "empty", text: "Данных для графика пока нет" });
  }
  const names = [...new Set(numbers.flatMap(group => group.parts.map(part => part.label)))];
  const picture = kind === "donut" ? drawDonut(numbers) : kind === "line" ? drawLines(numbers, names)
    : drawBars(numbers, names, kind === "bar");
  picture.setAttribute("aria-label", numbers.map(group => `${group.label}: ${short(group.value)}`).join(", "));
  const legend = kind === "donut" ? numbers.map(group => `${group.label}: ${short(group.value)}`) : names;
  return make("figure", { class: "chart-box" }, picture, legend.length ? make("figcaption", {}, legend.map((text, index) =>
    make("span", {}, make("i", { class: fillOf(index).replace("fill", "back") }), text))) : null,
  all.length > MOST_GROUPS ? make("small", { class: "soft", text: `Показаны первые ${MOST_GROUPS} групп из ${all.length}` }) : null);
}

// ---------------- form ----------------
export const formQuestions = (table, view) => (view.ask?.length ? view.ask
  : table.columns.filter(column => !READ_ONLY_TYPES.includes(column.type)
  && column.type !== "button").map(column => column.name)).map(name => ({ isNeeded: name.endsWith("!"), name: name.replace(/!$/, "") }))
  .map(entry => ({ ...entry, column: table.columns.find(column => column.name.toLowerCase() === entry.name.toLowerCase()) }))
  .filter(entry => entry.column);

// A plain field for a value of a column. read() gives the value.
export function fieldFor(grid, column, value = "") {
  if (CHOICE_TYPES.includes(column.type) && column.options.length && column.type !== "multi") {
    const select = make("select", { "aria-label": column.name }, make("option", { value: "", text: "Не выбрано" }),
      column.options.map(option => make("option", { value: option, text: option })));
    select.value = value;
    return { element: select, read: () => select.value };
  }
  if (column.type === "multi" && column.options.length) {
    const chosen = new Set(String(value).split(",").map(part => part.trim()));
    const boxes = column.options.map(option => make("input", { type: "checkbox", value: option, checked: chosen.has(option) }));
    return { element: make("div", { class: "choice-list", role: "group", "aria-label": column.name }, boxes.map((box, index) =>
      make("label", { class: "choice" }, box, make("span", { class: `chip ${chipClass(column.options[index], column)}`,
        text: column.options[index] })))),
    read: () => boxes.filter(box => box.checked).map(box => box.value).join(", ") };
  }
  if (column.type === "checkbox") {
    const box = make("input", { type: "checkbox", "aria-label": column.name, checked: /x|да/i.test(value) });
    return { element: box, read: () => box.checked };
  }
  const isPeople = column.type === "person" || column.type === "relation";
  const input = make(column.type === "text" && grid.table.columns[0] !== column ? "textarea" : "input",
    { "aria-label": column.name, rows: "2",
    type: { date: "date", number: "text", email: "email", phone: "tel" }[column.type],
    inputmode: column.type === "number" ? "decimal" : null,
    list: isPeople ? `known-${column.name}` : null });
  input.value = value;
  const names = isPeople ? grid.knownNames(column) : [];
  return { element: isPeople ? make("span", { class: "with-list" }, input,
    make("datalist", { id: `known-${column.name}` }, names.map(name =>
    make("option", { value: name })))) : input, read: () => input.value.trim() };
}

export function drawForm(grid) {
  const { table, view, canEdit } = grid;
  const questions = formQuestions(table, view).map(entry => ({ ...entry, field: fieldFor(grid, entry.column) }));
  const send = make("button", { type: "submit", class: "primary", text: view.button || "Отправить", disabled: !canEdit });
  const form = make("form", { class: "form-view", onsubmit: event => {
    event.preventDefault();
    const values = {};
    for (const { column, field, isNeeded } of questions) {
      const value = field.read();
      if (isNeeded && (value === "" || value === false)) {
        toast(`Ответьте на вопрос «${column.name}»`);
        return;
      }
      if (value !== "") {
        try {
          values[column.name] = formatValue(value, column);
        } catch (error) {
          toast(error.message);
          return;
        }
      }
    }
    if (grid.addQuietly(values)) {
      form.replaceChildren(make("strong", { text: "Записано" }), make("p", { text: "Ответ добавлен строкой в таблицу." }),
        button("Ответить ещё раз", () => grid.draw(), { class: "quiet" }));
    }
  } }, view.text ? make("p", { text: view.text }) : null, questions.map(({ column, field, isNeeded }) =>
    line(`${column.name}${isNeeded ? " *" : ""}`, field.element)), make("div", { class: "actions" }, send),
  canEdit ? null : make("small", { class: "soft", text: "Отвечать могут те, кому можно править страницу" }));
  return form;
}
