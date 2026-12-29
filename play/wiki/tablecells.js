// One cell of a table: how each type looks and how it is changed. grid is the open table (tableview.js).
import { formDialog, line } from "./asks.js";
import { button, icon, make, placeNear, toast } from "./dom.js";
import { remindWords } from "./datewords.js";
import { inlineTokens, resolveTarget } from "./markdown.js";
import { itemAddress, pageAddress, renderTokens } from "./render.js";
import { showNumber as numberNodes } from "./tablenumbers.js";
import { editFiles, showFiles } from "./tablefiles.js";
import { dateNodes } from "./tabledates.js";
import { editPlace, showPlace } from "./tableplace.js";
import { editVerified, showVerified } from "./tableverify.js";
import { findItems, readItem } from "./services.js";
import { state } from "./state.js";
import { CHOICE_TYPES, changeColumn, formatValue, readValue, STATUS_GROUPS, titleTarget } from "./table.js";
import { plainValue, readRelation, rowTitle, viewRows } from "./tabledata.js";

export { fileLinks, pictureFrame } from "./tablefiles.js";
export const COLOUR_WORDS = { gray: "Серый", brown: "Коричневый", orange: "Оранжевый", yellow: "Жёлтый", green: "Зелёный", blue: "Синий",
  purple: "Фиолетовый", pink: "Розовый", red: "Красный" };
const REMINDERS = { "": "Без напоминания", "0m": "В это время", "15m": "За 15 минут", "1h": "За час", "1d": "За день", "7d": "За неделю" };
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

function showComputed(value, about) {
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
      return [...comma, ...numberNodes(entry, about.format || "")];
    }
    const isDate = /^\d{4}-\d{2}-\d{2}/.test(entry);
    return [...comma, ...(isDate ? dateNodes(entry, about) : renderTokens(inlineTokens(String(entry)), {}))];
  });
}

function showRelation(grid, row, column, cell) {
  const goal = readRelation(column.detail);
  const target = grid.read.targetOf(column);
  const found = grid.read.relatedRows(row, column);
  const base = goal.path ? resolveTarget(goal.path, grid.options.path)?.path || grid.options.path : grid.options.path;
  const fields = String(column.about?.fields || "").split(",").map(name => target.table?.columns.find(entry => entry.name === name.trim()))
    .filter(Boolean);
  const inner = fields.length ? { ...grid, table: target.table, read: target.read, canEdit: false, options: { ...grid.options,
    path: base } } : null;
  return readValue(cell, column).map(name => {
    const related = found.find(entry => rowTitle(entry).toLowerCase() === name.toLowerCase());
    const page = related && titleTarget(related.cells[0]) ? resolveTarget(titleTarget(related.cells[0]), base)?.path : "";
    const values = related ? fields.map(entry => make("small", { class: "relation-value", title: entry.name }, showValue(inner, related,
      entry))) : [];
    if (page) {
      return make("a", { class: "relation-chip", href: pageAddress(page) }, icon("page"), name, values);
    }
    return related ? make("button", { type: "button", class: "relation-chip", title: "Открыть строку", onclick: event => {
      event.stopPropagation();
      grid.openRelated(column, name);
    } }, icon("link"), name, values) : make("span", { class: "relation-chip is-lost", title: target.problem || "Такой строки нет" },
      icon("link"), name);
  });
}

// A record of the tracker: its code at once, its name and state when the tracker answers.
function showItem(code) {
  const box = make("span", { class: "item-live" }, make("a", { class: "item-code", href: itemAddress(code), text: code }));
  readItem(code).then(item => item && box.append(make("span", { class: "item-title", text: item.title }),
    make("span", { class: `chip back-${item.colour}`, text: item.status_label })));
  return box;
}

const shortAddress = address => address.replace(/^https?:\/\/(www\.)?/i, "").split(/[/?#]/)[0];
function showLink(cell, column) {
  const isAddress = /^(https?:\/\/)?[^\s@/]+\.[^\s@/.]+(\/\S*)?$/i.test(cell);
  return isAddress ? [make("a", { class: "cell-link", href: /^https?:/i.test(cell) ? cell : `https://${cell}`, target: "_blank",
    rel: "noopener noreferrer",
    title: cell, text: column.about?.short ? shortAddress(cell) : cell })] : null;
}

const groupOf = (column, option) => column.groups?.findIndex(options => options.includes(option)) ?? -1;

export function showValue(grid, row, column) {
  const cell = row.cells[grid.table.columns.indexOf(column)] ?? "";
  if (column.type === "formula" || column.type === "rollup") {
    return showComputed(grid.read(row, column), column.about || {});
  }
  if (column.type === "checkbox") {
    const isOn = readValue(cell, column);
    return [make("span", { class: `mark ${isOn ? "is-on" : ""}` }, isOn ? icon("check") : null)];
  }
  if (column.type === "status" && column.about?.look === "checkbox") {
    const part = groupOf(column, cell);
    return [make("span", { class: `mark ${part === 2 ? "is-on" : part === 1 ? "is-half" : ""}`, title: cell || "Пусто" },
      part === 2 ? icon("check") : part === 1 ? icon("minus") : null)];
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
    case "item": return [showItem(cell)];
    case "verification": return showVerified(grid, cell);
    case "person":
    case "creator":
    case "editor": return cell.split(",").map(name => name.trim()).map(name => (isGroup(name) ? make("span", { class: "person is-group",
      title: "Группа людей" }, icon("person"), name)
      : make("span", { class: "person", text: name })));
    case "date":
    case "created":
    case "edited": return dateNodes(cell, column.about);
    case "number": {
      const value = readValue(cell, column);
      return value === null ? [make("span", { text: cell })] : numberNodes(value, column.detail);
    }
    case "id": return [make("span", { text: cell })];
    case "email": return [make("a", { href: /^[^\s@]+@[^\s@]+$/.test(cell) ? `mailto:${cell}` : null, text: cell })];
    case "phone": return [make("a", { href: /^[+\d][\d\s()-]+$/.test(cell) ? `tel:${cell.replace(/[^\d+]/g, "")}` : null, text: cell })];
    case "files": return showFiles(grid, cell);
    case "place": return showPlace(cell);
    case "relation": return showRelation(grid, row, column, cell);
    case "link":
    case "text": if (column.type === "link" && showLink(cell, column)) {
      return showLink(cell, column);
    }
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
  const { table: target, read } = grid.read.targetOf(column);
  if (!target) {
    toast("Таблица связи не открылась. Проверьте её в настройках колонки");
    done();
    return;
  }
  const chosen = readValue(cell, column);
  const added = [];
  // "pick" of the column: only the fitting rows are offered; what is chosen already stays in the list.
  const fitting = new Set(viewRows(target, column.about.pick ? { where: column.about.pick } : null, read, grid.place).map(rowTitle));
  openChooser(place.isConnected ? place : grid.cellOf(row, column) || place,
    { label: column.name, isMany: !readRelation(column.detail).isOne, chosen,
    entries: target.rows.map(rowTitle).filter(name => name && (fitting.has(name) || chosen.includes(name))).map(name => ({ value: name })),
    create: grid.canEdit ? name => added.push(name) : null,
    async onDone(values) {
      const fresh = values.filter(name => added.includes(name));
      if (fresh.length && !await grid.addRelated(column, fresh)) {
        done();
        return;
      }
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
  if (remind && !Object.hasOwn(REMINDERS, remind)) {
    reminder.append(make("option", { value: remind, text: remindWords(remind) }));      // «⏰2d» written by hand is not lost by a save
  }
  reminder.value = remind;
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

// Ctrl+B and the others in a cell of text put the same signs as in a document.
const MARK_KEYS = { KeyB: ["**", "**"], KeyI: ["*", "*"], KeyU: ["<u>", "</u>"], KeyE: ["`", "`"], KeyK: ["[", "](https://)"] };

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
    const mark = column.type === "text" && (event.ctrlKey || event.metaKey) && !event.altKey ? MARK_KEYS[event.code] : null;
    if (mark) {
      event.preventDefault();
      const [start, end] = [input.selectionStart, input.selectionEnd];
      const isOn = input.value.slice(start - mark[0].length, start) === mark[0] && input.value.slice(end, end + mark[1].length) === mark[1];
      const words = input.value.slice(start, end);
      input.setRangeText(isOn ? words : mark[0] + words + mark[1], isOn ? start - mark[0].length : start, isOn ? end + mark[1].length : end,
        "select");
      const shift = isOn ? 0 : mark[0].length;
      input.setSelectionRange(input.selectionStart + shift, input.selectionStart + shift + words.length);
    } else if (event.key === "Escape") {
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

const isGroup = name => state.groups.some(group => group.name === name) && !state.people.some(person => person.name === name);

function editPerson(grid, place, row, column, cell, done) {
  const names = grid.knownNames(column);
  openChooser(place, { label: column.name, isMany: !column.about?.one, entries: names.map(name => ({ value: name, note: isGroup(name)
    ? "группа" : "" })), create: () => {},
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

// The column says which connection brings it (datasources.js).
export const openSource = async column => (await import("./datasources.js")).sourceInfo(Number(String(column.about.synced).split(" ")[0]));

// place is the element of the cell; done runs when the value is chosen or refused.
export function editCell(grid, place, row, column, done = () => {}) {
  if (grid.isClosedColumn?.(column)) {
    return;
  }
  const cell = row.cells[grid.table.columns.indexOf(column)] ?? "";
  if (column.about?.synced) {
    toast("Это приходит из другого места и меняется там", { label: "Откуда", run: () => openSource(column) });
    return;
  }
  if (READ_ONLY_TYPES.includes(column.type)) {
    toast("Эта колонка заполняется сама");
  } else if (column.type === "verification") {
    editVerified(grid, row, column, cell, done);
  } else if (column.type === "status" && column.about?.look === "checkbox") {
    grid.saveCell(row, column, column.groups[groupOf(column, cell) === 2 ? 0 : 2]?.[0] || "");
    done();
  } else if (column.type === "checkbox") {
    grid.saveCell(row, column, !readValue(cell, column));
    done();
  } else if (CHOICE_TYPES.includes(column.type)) {
    editChoice(grid, place, row, column, cell, done);
  } else if (column.type === "date") {
    editDate(grid, row, column, cell, done);
  } else if (column.type !== "button") {
    const editor = { relation: editRelation, person: editPerson, item: editItem }[column.type];
    if (column.type === "place") {
      editPlace(grid, row, column, cell, done);
    } else if (column.type === "files") {
      editFiles(grid, row, column, cell, done);
    } else {
      (editor || editTyped)(grid, place, row, column, cell, done);
    }
  }
}

export const isTyped = column => ["text", "number", "link", "email", "phone"].includes(column.type);

export function fitsType(cell, column) {
  try {
    formatValue(cell, column);
    return true;
  } catch {
    return false;
  }
}
