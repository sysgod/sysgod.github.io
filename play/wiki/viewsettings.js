// The window of a view: one list of fields says which settings a kind has and which of them stand under «Ещё» (spec WK-03 «Виды»).
// Every field is a word of the view line (VIEW_SETTINGS in table.js). grid is the open table (tableview.js).
import { formDialog, line } from "./asks.js";
import { button, make, toast } from "./dom.js";
import { addColumn, VIEW_KINDS, VIEW_SETTINGS } from "./table.js";
import { archiveColumn, cleanGroup, ROLLUPS, rollupsFor } from "./tabledata.js";
import { CHART_KINDS, COVERS, GROUP_TYPES, OPEN_MODES, PALETTES, TIMELINE_STEPS } from "./viewkinds.js";
import { formFields } from "./formsettings.js";
import { selectOf } from "./tablecolumns.js";

const DATE_TYPES = ["date", "created", "edited", "formula", "rollup"];
const BY_DATE = [["day", "По дням"], ["week", "По неделям"], ["month", "По месяцам"], ["year", "По годам"]];
const BY_TYPE = { date: BY_DATE, created: BY_DATE, edited: BY_DATE, status: [["group", "По частям статуса"]], text: [["letter",
  "По первой букве"]],
  number: [["1", "По 1"], ["5", "По 5"], ["10", "По 10"], ["100", "По 100"], ["1000", "По 1000"]] };
BY_TYPE.formula = [...BY_DATE, ...BY_TYPE.number, ...BY_TYPE.text];
BY_TYPE.rollup = BY_TYPE.formula;
const OWN_STEP = "own";
const SIZES = [["small", "Маленькие"], ["", "Средние"], ["large", "Большие"]];
const ORDERS = [["", "Как в таблице"], ["name", "По имени"], ["name desc", "По имени, с конца"], ["value desc", "Сначала большие"],
  ["value", "Сначала маленькие"]];
const NESTED = [["", "Деревом"], ["flat", "Все вместе"], ["parents", "Только родители"], ["children", "Только подзадачи"]];
const HOW_CHOICE = column => rollupsFor(column).filter(([how]) => !["show", "unique", "earliest", "latest", "period"].includes(how));

const pick = (word, label, pairs, options = {}) => ({ word, label, kind: "pick", pairs, ...options });
const flag = (word, label, options = {}) => ({ word, label, kind: "flag", ...options });
const column = (word, label, types, options = {}) => ({ word, label, kind: "column", types, ...options });
const text = (word, label, options = {}) => ({ word, label, kind: "text", ...options });

const hasCover = ({ values }) => !!values.cover && values.cover !== "content";
const hasRows = table => table.extras.some(extra => extra.kind === "subitems");
const group = [column("group", "Группы по колонке", GROUP_TYPES), { word: "by", kind: "by", of: "group", label: "Как делить группы" }];
const sub = note => [column("sub", "Внутри ещё по колонке", GROUP_TYPES, { note }), { word: "subby", kind: "by", of: "sub",
  label: "Как делить вторые группы" }];
const nested = pick("nested", "Подзадачи", NESTED, { when: ({ table }) => hasRows(table) });
const groupOrder = [pick("groupsort", "Порядок групп", ORDERS), flag("noempty", "Скрыть пустые группы"),
  { word: "hidegroups", kind: "groups", label: "Группы, которые видны" }];
const cover = [{ word: "cover", kind: "cover", label: "Обложка из колонки" }, pick("fit", "Картинка", [["",
  "Заполняет место, края срезаны"], ["contain", "Видна целиком"]], { when: hasCover }),
  { word: "shift", kind: "range", label: "Сдвиг кадра вниз", when: hasCover }];
const load = pick("load", "Сколько строк показать сразу", [["10", "10"], ["25", "25"], ["50", "50"], ["100", "100"], ["", "200"]]);
const open = pick("open", "Как открывать строку", Object.entries(OPEN_MODES));
const isKind = (...kinds) => ({ values }) => kinds.includes(values.chart || "column");

// { kind: { main: [...], more: [...] } }. The form keeps its own list (formsettings.js), a dashboard is changed on the screen itself.
const FIELDS = {
  table: { main: [...group, ...sub(), flag("wrap", "Переносить длинный текст")],
    more: [...groupOrder, pick("height", "Высота строк", [["low", "Ниже"], ["", "Обычная"], ["high", "Выше"]]),
      column("freeze", "Закрепить слева до колонки"), flag("nolines", "Без вертикальных линий"), flag("noicons", "Без значков страниц"),
        nested, load, open] },
  board: { main: [...group, ...sub("Ряды доски"), column("count", "Число из колонки", null, { note: "Итог над колонкой доски" }),
    { word: "calc", kind: "how", of: "count", label: "Как считать" }, pick("size", "Размер карточек", SIZES), ...cover],
  more: [flag("colourcolumns", "Красить колонки цветом варианта"), ...groupOrder, flag("noname", "Карточка без названия"), nested, load,
    open] },
  list: { main: [...group], more: [...groupOrder, flag("noicons", "Без значков страниц"), nested, load, open] },
  gallery: { main: [cover[0], pick("size", "Размер карточек", SIZES), ...cover.slice(1)],
    more: [flag("noname", "Карточка без названия"), nested, load, open] },
  calendar: { main: [column("date", "Дата из колонки", DATE_TYPES), column("end", "Конец из колонки", DATE_TYPES),
    pick("by", "Показывать", [["", "Месяц"], ["week", "Неделю"]])],
  more: [pick("weekstart", "Неделя начинается", [["", "Как в моих настройках"], ["monday", "С понедельника"], ["sunday", "С воскресенья"]]), flag("noweekends",
    "Скрыть выходные"), nested, open] },
  timeline: { main: [column("date", "Дата из колонки", DATE_TYPES), column("end", "Конец из колонки", DATE_TYPES), ...group,
    pick("size", "Масштаб", Object.entries(TIMELINE_STEPS), { isAlways: "month" })],
  more: [flag("nosides", "Спрятать таблицу слева"), { word: "side", kind: "columns", label: "Колонки слева" }, { word: "show",
    kind: "columns", label: "Поля на полосе" }, ...groupOrder, nested, load, open] },
  chart: { main: [pick("chart", "Какой график", Object.entries(CHART_KINDS), { isAlways: "column" }), ...group.map(field => ({ ...field,
    when: isKind("column", "bar", "line", "donut") })),
    ...sub("Части столбца или отдельные линии").map(field => ({ ...field, when: isKind("column", "bar", "line") })),
    column("count", "Число из колонки", null, { note: "Без колонки считаются строки" }), { word: "size", kind: "how", of: "count",
      label: "Как считать" }],
  more: [pick("stack", "Части столбца", [["", "Друг на друге"], ["side", "Рядом"], ["share", "Доли от целого"]], { when: isKind("column",
    "bar") }),
    ...groupOrder.filter(field => field.word !== "noempty"), flag("nozero", "Не показывать нули"), flag("cumulative", "Нарастающий итог",
      { when: isKind("column", "line") }),
    pick("palette", "Цвета", Object.entries(PALETTES).map(([key, { label }]) => [key === "mix" ? "" : key, label])),
    flag("heat", "Цвет по величине", { when: isKind("column", "bar") }),
    pick("height", "Высота", [["small", "Маленькая"], ["", "Средняя"], ["large", "Большая"], ["huge", "Очень большая"]]),
    pick("gridlines", "Линии сетки", [["", "По значениям"], ["none", "Нет"], ["x", "По горизонтали"], ["y", "По вертикали"], ["both",
      "Обе"]], { when: isKind("column", "bar", "line") }),
    text("xname", "Подпись групп", { when: isKind("column", "bar", "line") }), text("yname", "Подпись чисел", { when: isKind("column",
      "bar", "line") }),
    pick("labels", "Числа на графике", [["", "Главные"], ["value", "Все"], ["percent", "Проценты"], ["none", "Нет"]],
      { when: isKind("column", "bar", "line") }),
    pick("labels", "Числа у кольца", [["", "Показать"], ["name", "Имя"], ["percent", "Процент"], ["all", "Имя, число и процент"], ["none",
      "Нет"]], { when: isKind("donut") }),
    flag("smooth", "Сгладить линию", { when: isKind("line") }), flag("area", "Залить под линией", { when: isKind("line") }),
    pick("legend", "Подписи цветов", [["", "Показать"], ["off", "Убрать"]]), pick("center", "В середине кольца", [["", "Общее число"],
      ["none", "Ничего"]], { when: isKind("donut") }),
    text("goal", "Линия цели", { note: "Число, при желании слова: 100 План", when: isKind("column", "bar", "line") }), nested, open] },
  feed: { main: [], more: [load, open] },
  map: { main: [column("place", "Место из колонки", ["place"])], more: [nested, open] },
  form: { main: [], more: [] }, dashboard: { main: [], more: [] },
};
const ARCHIVE = flag("archived", "Показать архив: только убранные строки");
const NOTES = { feed: "Лента показывает новые строки сверху вместе с текстом их страниц",
  dashboard: "Виджеты ставят и двигают на самой панели кнопкой «Изменить панель»" };

const columnNamed = (table, name) => table.columns.find(entry => entry.name === name);

// One field: { element, read }. values: what the other fields say now.
function drawField(grid, field, view, values) {
  const { table } = grid;
  const { word, label } = field;
  const now = view[word];
  if (field.kind === "flag") {
    const box = make("input", { type: "checkbox", checked: !!now, "aria-label": label });
    return { element: make("label", { class: "choice" }, box, make("span", { text: label })), read: () => box.checked };
  }
  if (field.kind === "text") {
    const input = make("input", { value: now || "", "aria-label": label });
    return { element: line(label, input, field.note), read: () => input.value.trim() };
  }
  if (field.kind === "range") {
    const input = make("input", { type: "range", min: "0", max: "100", step: "5", value: now || "50", "aria-label": label });
    return { element: line(label, input), read: () => (input.value === "50" ? "" : input.value) };
  }
  if (field.kind === "groups" || field.kind === "columns") {
    return drawBoxes(grid, field, view);
  }
  if (field.kind === "by") {
    return drawStep(field, now, columnNamed(table, values[field.of]));
  }
  if (field.kind === "how") {
    return drawHow(field, view, columnNamed(table, values[field.of]));
  }
  const pairs = field.kind === "cover" ? [["", "Нет"], ...Object.entries(COVERS), ...table.columns.filter(entry => ["text", "link",
    "files"].includes(entry.type))
    .map(entry => [entry.name, entry.name])] : field.kind === "column" ? [["", "Нет"], ...table.columns.filter(entry => !entry.isDeleted
      && (!field.types || field.types.includes(entry.type))).map(entry => [entry.name, entry.name])] : field.pairs;
  const select = selectOf(label, pairs, now || field.isAlways || "");
  if (select.selectedIndex < 0) {
    select.selectedIndex = 0;
  }
  return { element: line(label, select, field.note), read: () => select.value, input: select };
}

function drawStep(field, now, of) {
  const pairs = of ? BY_TYPE[of.type] : null;
  if (!pairs) {
    return null;
  }
  const isNumber = pairs.some(([key]) => key === "10");
  const isOwn = !!now && !pairs.some(([key]) => key === now) && Number(now) > 0;
  const select = selectOf(field.label, [["", "Сами значения"], ...pairs, ...(isNumber ? [[OWN_STEP, "Свой шаг"]] : [])], isOwn ? OWN_STEP
    : now || "");
  if (select.selectedIndex < 0) {
    select.selectedIndex = 0;
  }
  const own = make("input", { inputmode: "decimal", "aria-label": `Шаг: ${field.label}`, value: isOwn ? now : "", hidden: !isOwn,
    placeholder: "Например, 25" });
  select.addEventListener("change", () => {
    own.hidden = select.value !== OWN_STEP;
  });
  return { element: line(field.label, make("span", { class: "date-pair" }, select, own)), read() {
    if (select.value !== OWN_STEP) {
      return select.value;
    }
    const step = Number(own.value.replace(",", "."));
    if (!(step > 0)) {
      throw new Error("Шаг групп: нужно число больше нуля");
    }
    return String(step);
  } };
}

// For a board the way to count is a pair of "calc", for a chart the word "size".
function drawHow(field, view, of) {
  if (!of) {
    return null;
  }
  const now = field.word === "calc" ? view.calc?.[of.name] : view.size;
  const pairs = HOW_CHOICE(of);
  const usual = pairs.some(([how]) => how === "sum") ? "sum" : "count";
  const select = selectOf(field.label, pairs, now || usual);
  if (select.selectedIndex < 0) {
    select.value = usual;
  }
  return { element: line(field.label, select), read: () => (field.word === "calc" ? { ...view.calc, [of.name]: select.value }
    : select.value) };
}

function drawBoxes(grid, field, view) {
  const isGroups = field.kind === "groups";
  const names = isGroups ? grid.groupNames?.() || [] : grid.table.columns.slice(1).filter(entry => !entry.isDeleted).map(entry =>
    entry.name);
  const all = isGroups ? [...new Set([...names, ...(view.hidegroups || [])])] : names;
  if (!all.length) {
    return null;
  }
  const isOn = name => (isGroups ? !(view.hidegroups || []).includes(name) : (view[field.word] || []).includes(name));
  const boxes = all.map(name => make("input", { type: "checkbox", value: name, checked: isOn(name),
    "aria-label": `${field.label}: ${name}` }));
  return { element: make("fieldset", { class: "boxes", "aria-label": field.label }, make("legend", { text: field.label }), boxes.map(box =>
    make("label", { class: "choice" }, box, make("span", { text: box.value })))),
  read() {
    const chosen = boxes.filter(box => box.checked !== isGroups).map(box => box.value);
    // A list of shown columns always begins with the name of the row.
    return field.word === "show" && chosen.length ? [grid.table.columns[0].name, ...chosen] : chosen;
  } };
}

const isGiven = value => (Array.isArray(value) ? value.length > 0 : !!value);

export function viewDialog(grid, name = grid.view.name) {
  const { table } = grid;
  const view = table.views.find(entry => entry.name === name) || grid.shared || grid.view;
  const title = make("input", { value: view.name, "aria-label": "Название вида", required: true });
  const sign = make("input", { value: view.icon || "", "aria-label": "Значок вида", class: "sign-input", maxlength: "8",
    placeholder: "🙂" });
  const kind = selectOf("Вид", Object.entries(VIEW_KINDS), view.kind);
  const place = make("div", { class: "form-lines" });
  let shown = [];
  const known = {};
  const values = () => Object.fromEntries(shown.map(({ field, drawn }) => [field.word, drawn.input ? drawn.read() : null])
    .filter(([, value]) => value !== null));

  const refresh = (fresh = {}) => {
    Object.assign(known, values(), fresh);
    const isMoreOpen = place.querySelector(".more-settings")?.open;
    const now = { ...view, ...known };
    const drawList = fields => fields.filter(field => !field.when || field.when({ values: now, table }))
      .map(field => ({ field, drawn: drawField(grid, field, now, now) })).filter(entry => entry.drawn);
    if (kind.value === "form") {
      const drawn = formFields(grid, view);
      shown = [{ field: { word: "form" }, drawn }];
      place.replaceChildren(drawn.element);
      return;
    }
    const { main, more } = FIELDS[kind.value];
    const [first, second] = [drawList(main), drawList(archiveColumn(table) && kind.value !== "dashboard" ? [...more, ARCHIVE] : more)];
    shown = [...first, ...second];
    for (const { field, drawn } of shown) {
      if (["group", "sub", "count", "chart", "cover"].includes(field.word)) {
        drawn.input.addEventListener("change", () => {
          // Another column is divided in another way: "по месяцам" says nothing about a person.
          const step = { group: "by", sub: "subby" }[field.word];
          refresh(step ? { [step]: "" } : {});
        });
      }
    }
    place.replaceChildren(...[NOTES[kind.value] ? make("p", { class: "soft", text: NOTES[kind.value] }) : null,
      ...first.map(entry => entry.drawn.element),
      second.length ? make("details", { class: "more-settings", open: !!isMoreOpen }, make("summary", { text: "Ещё настройки" }),
        second.map(entry => entry.drawn.element)) : null].filter(Boolean));
  };
  kind.addEventListener("change", () => refresh());
  refresh();

  const save = () => {
    const isSameKind = kind.value === view.kind;
    // Words of another kind mean something else there ("size"), so they go away with it.
    const kept = isSameKind ? view : Object.fromEntries(Object.entries(view).filter(([word]) => !Object.hasOwn(VIEW_SETTINGS, word)
      || ["show", "hide", "group", "date", "icon"].includes(word)));
    const next = { ...kept, name: title.value.replace(/[;:|]/g, " ").trim() || view.name, kind: kind.value,
      icon: sign.value.replace(/[;|]/g, "").trim() };
    const [first] = FIELDS[kind.value].main;
    if (isSameKind) {
      FIELDS[kind.value].main.filter(field => field.kind === "by" && !shown.some(entry => entry.field === field)).forEach(field => {
        next[field.word] = "";
      });
    }
    for (const { field, drawn } of shown) {
      const value = drawn.read();
      if (field.word === "form") {
        Object.assign(next, value.view);
        const isKnown = !value.newColumn || table.columns.some(column => column.name === value.newColumn);
        if (!isKnown && !grid.attempt(raw => addColumn(raw, { name: value.newColumn, type: "person", options: [] }))) {
          return false;
        }
      } else {
        next[field.word] = value === field.isAlways && !isGiven(view[field.word]) ? "" : value;
      }
    }
    if (next.name !== view.name && table.views.some(entry => entry.name.toLowerCase() === next.name.toLowerCase()
      && entry.name !== view.name)) {
      toast(`Вид «${next.name}» уже есть`);
      return false;
    }
    if (first?.word === "date" && !next.date) {
      toast("Выберите колонку с датой");
      return false;
    }
    const extras = kind.value === "form" ? shown[0].drawn.read().questions : null;
    return grid.replaceView(view.name, next, extras, { isQuiet: view.name !== grid.view.name });
  };
  formDialog("Вид таблицы", [make("div", { class: "date-pair name-line" }, line("Название", title), line("Значок", sign)), line("Вид",
    kind), place], "Сохранить", save, {
    extra: button("Удалить вид", event => {
      event.currentTarget.closest("dialog").close();
      grid.removeView(view.name);
    }, { class: "quiet is-danger" }) });
}

export const groupNamesOf = groups => groups.map(entry => cleanGroup(entry.label));
export const howLabel = how => ROLLUPS[how];
