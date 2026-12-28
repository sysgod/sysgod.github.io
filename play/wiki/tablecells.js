// One cell of a table: how each type looks and how it is changed. grid is the open table (tableview.js).
import { imageAddress } from "./api.js";
import { formDialog, line } from "./asks.js";
import { button, icon, iconButton, make, placeNear, toast } from "./dom.js";
import { inlineTokens, resolveTarget } from "./markdown.js";
import { dateWords, itemAddress, pageAddress, renderTokens } from "./render.js";
import { findItems } from "./services.js";
import { state } from "./state.js";
import { CHOICE_TYPES, changeColumn, formatValue, readValue, STATUS_GROUPS, titleTarget } from "./table.js";
import { plainValue, readRelation, rowTitle } from "./tabledata.js";

const CURRENCIES = { usd: "USD", eur: "EUR", rub: "RUB" };
const REMINDERS = { "": "Без напоминания", "0m": "В это время", "15m": "За 15 минут", "1h": "За час", "1d": "За день" };
const OLD_COLOURS = 6;
const CHOICES_SHOWN = 60;
const LONG_TEXT = 60;
const DATE_PARTS = /^(\d{4}-\d{2}-\d{2})(?: (\d{2}:\d{2}))?(?: → (\d{4}-\d{2}-\d{2})(?: (\d{2}:\d{2}))?)?(?: ⏰(\d+[mhd]))?$/;
export const READ_ONLY_TYPES = ["formula", "rollup", "created", "edited", "creator", "editor", "id"];

export function chipClass(option, column) {
  if (column.colours?.[option]) {
    return `back-${column.colours[option]}`;
  }
  const known = column.options.indexOf(option);
  return `colour-${(known >= 0 ? known : [...option].reduce((sum, letter) => sum + letter.codePointAt(0), 0)) % OLD_COLOURS}`;
}

export const chip = (text, column) => make("span", { class: `chip ${chipClass(text, column)}`, text });

// number = usd | eur | rub | percent | comma, "digits 2", "bar 100", "ring 100"
export function numberText(value, detail = "") {
  const words = String(detail).toLowerCase().split(/\s+/);
  const digits = words.includes("digits") ? Number(words[words.indexOf("digits") + 1]) : NaN;
  const isFixed = Number.isInteger(digits) && digits >= 0 && digits <= 8;
  const fixed = isFixed ? { minimumFractionDigits: digits, maximumFractionDigits: digits } : { maximumFractionDigits: 6 };
  const currency = words.find(word => Object.hasOwn(CURRENCIES, word));
  if (currency) {
    const cents = isFixed ? fixed : { minimumFractionDigits: 0, maximumFractionDigits: 2 };
    return value.toLocaleString("ru-RU", { style: "currency", currency: CURRENCIES[currency], ...cents });
  }
  if (words.includes("percent")) {
    return `${(value * 100).toLocaleString("ru-RU", fixed)} %`;
  }
  return words.includes("comma") || isFixed ? value.toLocaleString("ru-RU", fixed) : String(value);
}

function showNumber(value, detail) {
  const bar = String(detail).match(/\b(bar|ring)\s+(\d+(?:\.\d+)?)/i);
  const text = make("span", { text: numberText(value, detail) });
  if (!bar) {
    return [text];
  }
  const share = Math.max(0, Math.min(1, value / Number(bar[2])));
  const kind = bar[1].toLowerCase();
  const mark = make("i", { class: `number-${kind}` }, kind === "bar" ? make("b", {}) : null);
  mark.style.setProperty("--share", `${share * 100}%`);
  return [text, mark];
}

// "2026-12-28 14:00 → 2026-12-30 ⏰1h" in words
export function periodWords(cell) {
  const [period, remind] = String(cell).split(" ⏰");
  return `${period.split(" → ").map(dateWords).join(" → ")}${remind ? " ⏰" : ""}`;
}

function showComputed(value) {
  if (value?.problem) {
    return [make("span", { class: "problem", text: "ошибка", title: value.problem })];
  }
  const shown = [plainValue(value)].flat().filter(entry => entry !== null && entry !== undefined && entry !== "");
  return shown.flatMap((entry, index) => {
    const comma = index ? [", "] : [];
    if (typeof entry === "boolean") {
      return [...comma, make("span", { class: `mark ${entry ? "is-on" : ""}` }, entry ? icon("check") : null)];
    }
    if (typeof entry === "number") {
      return [...comma, make("span", { text: String(entry) })];
    }
    const isDate = /^\d{4}-\d{2}-\d{2}/.test(entry);
    return [...comma, ...(isDate ? [make("span", { text: periodWords(entry) })] : renderTokens(inlineTokens(String(entry)), {}))];
  });
}

export function fileLinks(cell) {
  const links = [...String(cell).matchAll(/!?\[([^\]]*)\]\(<?([^)>]+)>?\)/g)].map(match => ({ name: match[1], target: match[2] }));
  return links.length ? links : String(cell).split(",").map(part => part.trim()).filter(Boolean)
    .map(target => ({ name: target.split("/").pop(), target }));
}

const knownFile = (grid, target) => {
  const path = resolveTarget(target, grid.options.path)?.path;
  return path && grid.options.context.images?.[path.toLowerCase()];
};

export function pictureFrame(grid, target) {
  const id = knownFile(grid, target);
  const frame = make("span", { class: "file-thumb" }, icon("image"));
  if (id) {
    imageAddress(id).then(address => frame.replaceChildren(make("img", { src: address, alt: "" }))).catch(() => {});
  }
  return frame;
}

function showFiles(grid, cell) {
  return fileLinks(cell).map(({ name, target }) => {
    const id = knownFile(grid, target);
    return /\.(png|jpe?g|webp|gif)$/i.test(target) ? pictureFrame(grid, target)
      : make("button", { type: "button", class: "file-chip", disabled: !id, onclick: event => {
        event.stopPropagation();
        grid.options.saveFile?.(id, name);
      } }, icon("file"), make("span", { text: name }));
  });
}

function showRelation(grid, row, column, cell) {
  const goal = readRelation(column.detail);
  const found = grid.read.relatedRows(row, column);
  const base = goal.path ? resolveTarget(goal.path, grid.options.path)?.path || grid.options.path : grid.options.path;
  return readValue(cell, column).map(name => {
    const target = found.find(entry => rowTitle(entry).toLowerCase() === name.toLowerCase());
    const own = target && titleTarget(target.cells[0]);
    const page = own ? resolveTarget(own, base)?.path : goal.path ? base : "";
    return page ? make("a", { class: "relation-chip", href: pageAddress(page) }, icon("page"), name)
      : make("span", { class: "relation-chip" }, icon("link"), name);
  });
}

export function showValue(grid, row, column) {
  const cell = row.cells[grid.table.columns.indexOf(column)] ?? "";
  if (column.type === "formula" || column.type === "rollup") {
    return showComputed(grid.read(row, column));
  }
  if (column.type === "checkbox") {
    const isOn = readValue(cell, column);
    return [make("span", { class: `mark ${isOn ? "is-on" : ""}` }, isOn ? icon("check") : null)];
  }
  if (column.type === "button") {
    return [button(column.name, event => {
      event.stopPropagation();
      grid.pressButton(row, column);
    }, { class: "quiet small cell-button", disabled: !grid.canEdit })];
  }
  if (!cell) {
    return [];
  }
  switch (column.type) {
    case "select":
    case "status": return [chip(cell, column)];
    case "multi": return readValue(cell, column).map(option => chip(option, column));
    case "item": return [make("a", { class: "item-code", href: itemAddress(cell), text: cell })];
    case "person":
    case "creator":
    case "editor": return cell.split(",").map(name => make("span", { class: "person", text: name.trim() }));
    case "date":
    case "created":
    case "edited": return [make("span", { text: periodWords(cell) })];
    case "number": {
      const value = readValue(cell, column);
      return value === null ? [make("span", { text: cell })] : showNumber(value, column.detail);
    }
    case "id": return [make("span", { text: cell })];
    case "email": return [make("a", { href: /^[^\s@]+@[^\s@]+$/.test(cell) ? `mailto:${cell}` : null, text: cell })];
    case "phone": return [make("a", { href: /^[+\d][\d\s()-]+$/.test(cell) ? `tel:${cell.replace(/[^\d+]/g, "")}` : null, text: cell })];
    case "files": return showFiles(grid, cell);
    case "relation": return showRelation(grid, row, column, cell);
    default: return cell.split("\n").flatMap((part, index) => [index ? make("br") : null,
      ...renderTokens(inlineTokens(part), grid.options.context)]).filter(Boolean);
  }
}

// ---------------- a list to choose from, with search ----------------
// entries: [{ value, node, note }]. onDone(values) runs once, when the list closes with a choice. create(text) offers a new value,
// find(text) asks the service for the entries.
export function openChooser(anchor, { label, entries, chosen = [], isMany = false, create, onDone, find }) {
  document.querySelector(".menu")?.remove();
  const picked = new Set(chosen);
  const search = make("input", { type: "search", "aria-label": "Найти", placeholder: create ? "Найти или создать" : "Найти" });
  const list = make("div", { class: "chooser-list" });
  const menu = make("div", { class: "menu chooser", role: "dialog", "aria-label": label }, search, list);
  let known = entries;
  let isClosed = false;
  let wait = 0;

  const close = isSaved => {
    if (isClosed) {
      return;
    }
    isClosed = true;
    clearTimeout(wait);
    menu.remove();
    document.removeEventListener("pointerdown", outside, true);
    if (isSaved) {
      onDone([...picked]);
    }
  };
  const outside = event => {
    if (!menu.contains(event.target)) {
      close(isMany);
    }
  };
  const use = value => {
    if (!isMany) {
      picked.clear();
      picked.add(value);
      close(true);
      return;
    }
    if (!picked.delete(value)) {
      picked.add(value);
    }
    fill();
    // The list is drawn anew: without this the keys would go to nobody.
    search.focus({ preventScroll: true });
  };

  function fill() {
    const words = search.value.trim();
    const lower = words.toLowerCase();
    const shown = known.filter(entry => !words || find || entry.value.toLowerCase().includes(lower)).slice(0, CHOICES_SHOWN);
    const canCreate = create && words && !known.some(entry => entry.value.toLowerCase() === lower);
    const buttons = shown.map(entry => make("button", { type: "button", role: "option", "aria-selected": String(picked.has(entry.value)),
      onclick: () => use(entry.value) }, entry.node || make("span", { text: entry.value }),
    entry.note ? make("small", { text: entry.note }) : null, picked.has(entry.value) ? icon("check") : null));
    if (canCreate) {
      buttons.push(make("button", { type: "button", class: "choice-new", onclick: () => {
        create(words);
        known = [...known, { value: words }];
        search.value = "";
        use(words);
      } }, icon("plus"), make("span", { text: `Создать «${words}»` })));
    }
    if (!buttons.length) {
      buttons.push(make("p", { class: "soft", text: "Ничего не нашлось" }));
    }
    if (picked.size) {
      buttons.push(make("button", { type: "button", class: "choice-clear", onclick: () => {
        picked.clear();
        close(true);
      } }, icon("close"), make("span", { text: "Очистить" })));
    }
    list.replaceChildren(...buttons);
  }

  search.addEventListener("input", () => {
    fill();
    if (find) {
      clearTimeout(wait);
      wait = setTimeout(async () => {
        known = await find(search.value.trim());
        if (!isClosed) {
          fill();
        }
      }, 250);
    }
  });
  menu.addEventListener("keydown", event => {
    event.stopPropagation();
    const items = [...list.querySelectorAll("button")];
    const step = { ArrowDown: 1, ArrowUp: -1 }[event.key];
    if (event.key === "Escape") {
      event.preventDefault();
      close(isMany);
    } else if (event.key === "Enter" && event.target === search) {
      event.preventDefault();
      items[0]?.click();
    } else if (step && items.length) {
      event.preventDefault();
      items[(items.indexOf(document.activeElement) + step + items.length) % items.length].focus();
    }
  });
  (anchor.closest?.("dialog") || document.body).append(menu);
  fill();
  placeNear(menu, anchor);
  document.addEventListener("pointerdown", outside, true);
  search.focus({ preventScroll: true });
}

// ---------------- changing a value ----------------
function choiceEntries(grid, column) {
  if (column.type === "status") {
    return column.groups.flatMap((options, index) =>
      options.map(option => ({ value: option, node: chip(option, column), note: STATUS_GROUPS[index] })));
  }
  return [...new Set([...column.options, ...grid.usedValues(column)])].map(option => ({ value: option, node: chip(option, column) }));
}

function editChoice(grid, place, row, column, cell, done) {
  const isMany = column.type === "multi";
  const options = [...column.options];
  openChooser(place, { label: column.name, entries: choiceEntries(grid, column), chosen: cell ? [readValue(cell, column)].flat() : [],
    isMany,
    create: column.type === "status" ? null : name => options.push(name),
    onDone(values) {
      if (options.length > column.options.length) {
        grid.attempt(raw => changeColumn(raw, column.name, { options }));
      }
      grid.saveCell(row, column, isMany ? values : values[0] || "");
      done();
    } });
}

async function editRelation(grid, place, row, column, cell, done) {
  await grid.whenLoaded();
  const target = grid.read.targetOf(column).table;
  if (!target) {
    toast("Таблица связи не открылась. Проверьте её в настройках колонки");
    done();
    return;
  }
  openChooser(place.isConnected ? place : grid.cellOf(row, column) || place,
    { label: column.name, isMany: !readRelation(column.detail).isOne, chosen: readValue(cell, column),
    entries: target.rows.map(rowTitle).filter(Boolean).map(name => ({ value: name })),
    onDone(values) {
      grid.saveCell(row, column, values);
      done();
    } });
}

function editDate(grid, row, column, cell, done) {
  const [, day = "", time = "", endDay = "", endTime = "", remind = ""] = cell.match(DATE_PARTS) || [];
  const field = (type, value, label) => make("input", { type, value, "aria-label": label });
  const start = field("date", day, "День");
  const startTime = field("time", time, "Время");
  const end = field("date", endDay, "До какой даты");
  const lastTime = field("time", endTime, "До какого времени");
  const reminder = make("select", { "aria-label": "Напомнить" },
    Object.entries(REMINDERS).map(([value, text]) => make("option", { value, text })));
  reminder.value = Object.hasOwn(REMINDERS, remind) ? remind : "";
  const pair = (label, ...inputs) => make("div", { class: "form-line", role: "group", "aria-label": label },
    make("span", { text: label }), make("div", { class: "date-pair" }, inputs));
  const clear = button("Очистить", event => {
    start.value = "";
    event.currentTarget.closest("form").requestSubmit();
  }, { class: "quiet small", icon: "close" });
  const save = () => {
    const isPeriod = end.value && end.value >= start.value;
    const last = isPeriod ? ` → ${end.value}${lastTime.value ? ` ${lastTime.value}` : ""}` : "";
    const first = `${start.value}${startTime.value ? ` ${startTime.value}` : ""}`;
    return grid.saveCell(row, column, start.value ? `${first}${last}${reminder.value ? ` ⏰${reminder.value}` : ""}` : "");
  };
  formDialog(column.name, [pair("Дата", start, startTime), pair("До, если это срок", end, lastTime), line("Напомнить", reminder), clear],
    "Сохранить", save, { onclose: done });
}

function editFiles(grid, row, column, cell, done) {
  let links = cell ? fileLinks(cell) : [];
  const list = make("div", { class: "file-list" });
  const fill = () => {
    const rows = links.map(entry => make("div", { class: "file-row" }, icon("file"), make("b", { text: entry.name || entry.target }),
      iconButton("close", "Убрать", () => {
        links = links.filter(other => other !== entry);
        fill();
      })));
    list.replaceChildren(...(rows.length ? rows : [make("p", { class: "soft", text: "Файлов пока нет" })]));
  };
  fill();
  const address = make("input", { "aria-label": "Адрес файла", placeholder: "https://…" });
  const chooser = make("input", { type: "file", multiple: true, "aria-label": "Выбрать файлы" });
  formDialog(column.name, [list, grid.options.upload ? line("С устройства", chooser) : null, line("Или по адресу", address)]
    .filter(Boolean),
    "Сохранить", async () => {
      for (const file of [...chooser.files]) {
        const saved = await grid.options.upload(file);
        links.push({ name: file.name, target: saved.target });
      }
      const typed = address.value.trim();
      if (typed) {
        links.push({ name: typed.split("/").pop() || typed, target: typed });
      }
      return grid.saveCell(row, column, links.map(({ name, target }) => `[${name.replace(/[[\]]/g, "")}](${target})`).join(", "));
    }, { onclose: done });
}

function editTyped(grid, place, row, column, cell, done) {
  const isLong = column.type === "text" && (cell.includes("\n") || cell.length > LONG_TEXT);
  const input = make(isLong ? "textarea" : "input", { "aria-label": column.name, class: "cell-input" });
  if (!isLong) {
    input.type = { email: "email", phone: "tel" }[column.type] || "text";
    input.inputMode = column.type === "number" ? "decimal" : "";
  }
  input.value = cell;
  let isFinished = false;
  const finish = isSaved => {
    if (isFinished) {
      return;
    }
    isFinished = true;
    if (!isSaved || input.value === cell || !grid.saveCell(row, column, input.value)) {
      grid.draw();
    }
    done();
  };
  input.addEventListener("blur", () => finish(true));
  input.addEventListener("keydown", event => {
    event.stopPropagation();
    if (event.key === "Escape") {
      event.preventDefault();
      finish(false);
    } else if ((event.key === "Enter" && !event.shiftKey) || event.key === "Tab") {
      event.preventDefault();
      finish(true);
      grid.focusCell(row, column, event.key === "Tab" ? { column: event.shiftKey ? -1 : 1 } : { row: 1 });
    }
  });
  place.replaceChildren(input);
  input.focus({ preventScroll: true });
}

function editPerson(grid, place, row, column, cell, done) {
  const names = [...new Set([...state.people.map(person => person.name), ...grid.usedValues(column)])];
  openChooser(place, { label: column.name, isMany: true, entries: names.map(name => ({ value: name })), create: () => {},
    chosen: cell.split(",").map(name => name.trim()).filter(Boolean), onDone(values) {
      grid.saveCell(row, column, values.join(", "));
      done();
    } });
}

function editItem(grid, place, row, column, cell, done) {
  openChooser(place, { label: column.name, entries: cell ? [{ value: cell }] : [], chosen: cell ? [cell] : [], create: () => {},
    find: async words => (await findItems(words)).map(item => ({ value: item.code, note: item.title })), onDone(values) {
      grid.saveCell(row, column, values[0] || "");
      done();
    } });
}

// place is the element of the cell; done runs when the value is chosen or refused.
export function editCell(grid, place, row, column, done = () => {}) {
  const cell = row.cells[grid.table.columns.indexOf(column)] ?? "";
  if (READ_ONLY_TYPES.includes(column.type)) {
    toast("Эта колонка заполняется сама");
  } else if (column.type === "checkbox") {
    grid.saveCell(row, column, !readValue(cell, column));
    done();
  } else if (CHOICE_TYPES.includes(column.type)) {
    editChoice(grid, place, row, column, cell, done);
  } else if (column.type === "date") {
    editDate(grid, row, column, cell, done);
  } else if (column.type !== "button") {
    const editor = { relation: editRelation, person: editPerson, item: editItem }[column.type];
    if (column.type === "files") {
      editFiles(grid, row, column, cell, done);
    } else {
      (editor || editTyped)(grid, place, row, column, cell, done);
    }
  }
}

export const isTyped = column => ["text", "number", "link", "email", "phone", "place"].includes(column.type);

export function fitsType(cell, column) {
  try {
    formatValue(cell, column);
    return true;
  } catch {
    return false;
  }
}
