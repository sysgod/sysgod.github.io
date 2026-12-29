// The settings of a column that do not change its values: a note, an icon, what a new row gets, how a date looks, who hears about it
// (the line "about Колонка: ..." of a table, spec WK-02 «Колонки»). grid is the open table (tableview.js).
import { fillFields } from "./tableai.js";
import { emojiMenu, line } from "./asks.js";
import { button, make } from "./dom.js";
import { CURRENCIES, numberText, readNumberForm, writeNumberForm } from "./numbers.js";
import { CLOCK_LOOKS, dateNodes, DAY_LOOKS, ZONES, zoneName } from "./tabledates.js";
import { selectOf } from "./tablecolumns.js";
import { parseWhere, writeWhere } from "./tabledata.js";
import { testLine } from "./tableviews.js";
import { COLOURS } from "./table.js";
import { COLOUR_WORDS } from "./tablecells.js";

const NUMBER_BASES = { "": "Как написано", comma: "С пробелами: 1 234,5", percent: "Проценты: 0,5 это 50 %" };
const HEAVY = ["button", "id", "created", "edited", "creator", "editor", "formula", "rollup", "verification"];
export const check = (label, isOn) => {
  const input = make("input", { type: "checkbox", checked: !!isOn, "aria-label": label });
  return { input, element: make("label", { class: "choice" }, input, make("span", { text: label })) };
};

// The form of a number: currency, digits, a bar or a ring. Used by number columns, formulas and rollups.
export function numberForm(value) {
  const form = readNumberForm(value);
  const base = selectOf("Формат числа", [...Object.entries(NUMBER_BASES), ...Object.entries(CURRENCIES).map(([code, name]) =>
    [code, `${name}, ${code.toUpperCase()}`])], form.base);
  const digits = selectOf("Знаков после запятой", [["", "Сколько есть"], ...Array.from({ length: 9 }, (_, count) => [String(count),
    String(count)])],
    form.digits === null ? "" : String(form.digits));
  const look = selectOf("Показать как", [["", "Число"], ["bar", "Полоса"], ["ring", "Кольцо"]], form.look);
  const most = make("input", { type: "number", min: "0", step: "any", value: String(form.most), "aria-label": "Предел" });
  const colour = selectOf("Цвет полосы", [["", "Обычный"], ...COLOURS.map(name => [name, COLOUR_WORDS[name]])], form.colour);
  const isShown = check("Показывать само число", !form.isBare);
  const more = make("div", { class: "form-lines" }, line("Предел", most, "Полная полоса или кольцо"), line("Цвет", colour),
    isShown.element);
  const sample = make("small", { class: "soft" });
  const read = () => writeNumberForm({ base: base.value, digits: digits.value === "" ? null : Number(digits.value), look: look.value,
    most: Number(most.value) || 100, colour: colour.value, isBare: !isShown.input.checked });
  const show = () => {
    more.hidden = !look.value;
    sample.textContent = `Например: ${numberText(base.value === "percent" ? 0.256 : 1234.5, read())}`;
  };
  const element = make("div", { class: "form-lines" }, line("Формат", base), line("Знаков после запятой", digits), line("Показать как",
    look),
    more, sample);
  element.addEventListener("change", show);
  show();
  return { element, read };
}

function defaultField(column, type, choices) {
  const about = column?.about?.default || "";
  if (["select", "status", "multi"].includes(type)) {
    return selectOf("У новой строки", [["", "Пусто"], ...choices().map(option => [option, option])], about);
  }
  if (type === "person") {
    return selectOf("У новой строки", [["", "Пусто"], ["me", "Тот, кто её создал"], ...(about && about !== "me" ? [[about, about]] : [])],
      about);
  }
  if (type === "date") {
    return selectOf("У новой строки", [["", "Пусто"], ["today", "Сегодня"], ["today+1", "Завтра"], ["today+7", "Через неделю"],
      ...(about && !["today", "today+1", "today+7"].includes(about) ? [[about, about]] : [])], about);
  }
  return type === "checkbox" ? selectOf("У новой строки", [["", "Не отмечено"], ["да", "Отмечено"]], about)
    : make("input", { value: about, "aria-label": "У новой строки", placeholder: "Пусто" });
}

function dateFields(about) {
  const day = selectOf("Вид даты", Object.entries(DAY_LOOKS), about.day || "");
  const clock = selectOf("Вид времени", Object.entries(CLOCK_LOOKS).sort(([first]) => (first ? 1 : -1)), String(about.clock || ""));
  const zones = [...new Set([...ZONES, about.zone].filter(Boolean))];
  const zone = selectOf("Часовой пояс", [["", "Студии"], ...zones.map(name => [name, zoneName(name)])], about.zone || "");
  const sample = make("small", { class: "soft" });
  const read = () => ({ day: day.value, clock: clock.value, zone: zone.value });
  const show = () => sample.replaceChildren("Например: ", ...dateNodes("2026-12-28 14:00", read()));
  const element = make("div", { class: "form-lines" }, line("Вид даты", day), line("Время", clock),
    line("Часовой пояс", zone, "Время в ячейке записано по этому поясу, при наведении видно ваше"), sample);
  element.addEventListener("change", show);
  show();
  return { element, read };
}

// Which columns of the related row stand beside its name, and which rows are offered.
function relationFields(grid, column, about) {
  const target = column ? grid.read.targetOf(column).table : null;
  if (!target) {
    return null;
  }
  const shown = new Set(String(about.fields || "").split(",").map(name => name.trim()).filter(Boolean));
  const boxes = target.columns.slice(1).filter(entry => !entry.isDeleted).map(entry => ({ name: entry.name, ...check(entry.name,
    shown.has(entry.name)) }));
  let test = null;
  try {
    const known = about.pick ? parseWhere(about.pick) : null;
    test = known?.kind === "test" ? known : null;
  } catch {
    test = null;
  }
  const place = make("div", { class: "form-lines" });
  const drawTest = () => place.replaceChildren(test ? testLine({ ...grid, table: target, knownNames: () => [] }, test, () => {
    test = null;
    drawTest();
  }) : button("Предлагать только подходящие строки", () => {
    test = { kind: "test", column: target.columns[0].name, sign: "", value: " " };
    drawTest();
  }, { class: "quiet small", icon: "filter" }));
  drawTest();
  return { element: make("div", { class: "form-lines" }, boxes.length ? make("div", { class: "form-line" }, make("span",
    { text: "Видно рядом с названием" }),
    make("div", { class: "column-list" }, boxes.map(box => box.element))) : null, place),
  read: () => ({ fields: boxes.filter(box => box.input.checked).map(box => box.name).join(", "), pick: test ? writeWhere(test) : "" }) };
}

// type may differ from the type of the column: it was just chosen in the window. choices() gives the options as they stand in the window.
export function settingsOf(grid, column, type, choices) {
  const about = column?.about || {};
  let sign = about.icon || "";
  const signButton = button(sign || "Нет", () => emojiMenu(signButton, chosen => {
    sign = chosen;
    signButton.querySelector("span").textContent = chosen || "Нет";
  }, { canClear: true }), { class: "quiet", "aria-label": "Значок колонки" });
  const note = make("input", { value: about.note || "", "aria-label": "Пояснение", placeholder: "Видно при наведении на название" });
  const parts = [{ element: line("Пояснение", note), read: () => ({ note: note.value.trim() }) },
    { element: line("Значок", signButton), read: () => ({ icon: sign }) }];
  const isTitle = column && column === grid.table.columns[0];
  if (!HEAVY.includes(type) && type !== "relation" && type !== "files" && !isTitle) {
    const field = defaultField(column?.type === type ? column : null, type, choices);
    parts.push({ element: line("У новой строки", field), read: () => ({ default: field.value.trim() }) });
  }
  if (["status", "select", "multi"].includes(type)) {
    const isMark = check("Показывать галочкой", about.look === "checkbox");
    const isFilled = check("Красить ячейку целиком", about.look === "cell");
    parts.push({ element: make("div", {}, type === "status" ? isMark.element : null, isFilled.element),
      read: () => ({ look: isMark.input.checked ? "checkbox" : isFilled.input.checked ? "cell" : "" }) });
  }
  if (["text", "select", "multi", "relation", "formula", "rollup", "files", "person", "link"].includes(type)) {
    const isWrapped = check("Переносить длинный текст", about.wrap);
    parts.push({ element: isWrapped.element, read: () => ({ wrap: isWrapped.input.checked }) });
  }
  if (type === "person") {
    const isOne = check("Только один человек", about.one);
    const notify = selectOf("Сообщать о назначении", [["", "Людям"], ["groups", "Людям и группам"], ["off", "Никому"]], about.notify || "");
    parts.push({ element: isOne.element, read: () => ({ one: isOne.input.checked }) },
      { element: line("Сообщать о назначении", notify), read: () => ({ notify: notify.value }) });
  }
  if (type === "link") {
    const isShort = check("Показывать коротко, без полного адреса", about.short);
    parts.push({ element: isShort.element, read: () => ({ short: isShort.input.checked }) });
  }
  if (["date", "created", "edited"].includes(type)) {
    parts.push(dateFields(about));
  }
  if (type === "relation") {
    parts.push(relationFields(grid, column?.type === "relation" ? column : null, about));
  }
  if (["formula", "rollup"].includes(type)) {
    const form = numberForm(about.format || "");
    parts.push({ element: make("details", {}, make("summary", { text: "Вид числа" }), form.element),
      read: () => ({ format: form.read() }) });
  }
  parts.push(grid.isLinkedTable ? null : fillFields(grid, column, type, about));
  const own = parts.filter(Boolean);
  return { element: make("details", { class: "more-settings", open: !!(about.note || about.icon || about.default) }, make("summary",
    { text: "Ещё настройки" }),
    make("div", { class: "form-lines" }, own.map(part => part.element))), read: () => Object.assign({}, ...own.map(part => part.read())) };
}
