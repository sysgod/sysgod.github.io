// The field of a formula: lines, a list of columns and functions with examples, words that go on by themselves, the first answer and its
// kind, the wrong place (spec WK-02 «Формулы»). Used by a column and by the actions of buttons and rules.
import { formulaHelper } from "./tableai.js";
import { line } from "./asks.js";
import { button, icon, make } from "./dom.js";
import { kindOfValue, VALUE_KINDS } from "./formula.js";
import { FORMULA_HELP, FORMULA_SIGNS } from "./formula_help.js";
import { createReader, plainValue } from "./tabledata.js";
import { COLUMN_TYPES } from "./table.js";

const WORD_BEFORE = /(?:prop\(\s*["']?)?[\p{L}_][\p{L}\p{N}_ ]*$/u;
const MOST_NEXT = 7;
const BRACKETS = { "(": 1, "[": 1, ")": -1, "]": -1 };

// The text with every pair of brackets in its own colour, the wrong place underlined. It lies under the letters of the field.
function paintText(text, place) {
  const nodes = [];
  const pieces = text.split(/("(?:[^"\\]|\\.)*"?|\/\*[\s\S]*?\*\/)/);
  let at = 0;
  let depth = 0;
  for (const [index, piece] of pieces.entries()) {
    const parts = index % 2 ? [piece] : piece.split(/([()[\]])/);
    for (const part of parts) {
      const step = index % 2 ? 0 : BRACKETS[part] || 0;
      depth += step < 0 ? -1 : 0;
      const isWrong = place && at < place.end && at + part.length > place.at;
      const kind = index % 2 ? (piece.startsWith("/*") ? "is-comment" : "is-text") : step ? `bracket-${Math.max(0, depth) % 4}` : "";
      nodes.push(make("span", { class: `${kind} ${isWrong ? "is-wrong" : ""}`.trim() || null, text: part }));
      depth += step > 0 ? 1 : 0;
      at += part.length;
    }
  }
  return nodes;
}

// options: { value, label, onCheck }. Returns { element, read(), field }.
export function formulaField(grid, { value = "", label = "Формула", column = null, note = "" } = {}) {
  const field = make("textarea", { rows: Math.min(12, Math.max(4, value.split("\n").length + 1)), "aria-label": label, spellcheck: "false",
    class: "raw small", autocapitalize: "off", placeholder: "prop(\"Цена\") * 2" });
  field.value = value;
  const colours = make("div", { class: "formula-colours", "aria-hidden": "true" });
  const next = make("div", { class: "formula-next", role: "listbox", "aria-label": "Продолжить" });
  const answer = make("p", { class: "soft formula-answer", role: "status" });
  const list = make("div", { class: "formula-list" });
  const search = make("input", { type: "search", "aria-label": "Найти функцию или колонку", placeholder: "Найти функцию или колонку" });
  const columns = grid.table.columns.filter(entry => entry !== column && !entry.isDeleted && entry.type !== "button");
  const functions = FORMULA_HELP.flatMap(part => part.functions);
  const choices = [...columns.map(entry => ({ word: entry.name, text: `prop("${entry.name}")`, note: COLUMN_TYPES[entry.type],
    isColumn: true })),
    ...functions.map(entry => ({ word: entry.name, text: entry.args ? `${entry.name}(` : `${entry.name}()`, note: entry.words })),
    { word: "current", text: "current", note: "значение списка" }, { word: "index", text: "index", note: "место в списке" },
    { word: "true", text: "true", note: "да" }, { word: "false", text: "false", note: "нет" }];

  function insert(text, from = field.selectionStart) {
    field.setRangeText(text, from, field.selectionEnd, "end");
    field.focus();
    check();
  }

  function check() {
    const text = field.value.trim();
    const probe = { name: " проба", type: "formula", detail: field.value, options: [], about: {} };
    let place = null;
    answer.classList.remove("problem");
    if (!text) {
      answer.textContent = "Наберите имя колонки или функции, продолжение появится ниже";
    } else {
      const table = { ...grid.table, columns: [...grid.table.columns, probe] };
      const row = grid.table.rows[0] || { at: 0, cells: grid.table.columns.map(() => "") };
      const found = createReader(table, { related: grid.related, now: grid.place.now, mailOf: grid.mailOf })(row, probe);
      const shown = plainValue(found);
      place = found?.place || null;
      answer.classList.toggle("problem", !!found?.problem);
      answer.textContent = found?.problem ? `${found.problem}${place ? `. Место: ${field.value.slice(place.at, place.end)}` : ""}`
        : `Первая строка: ${
          Array.isArray(shown) ? shown.join(", ") : typeof shown === "boolean" ? (shown ? "да" : "нет") : shown ?? "пусто"}`
          + ` · ${VALUE_KINDS[kindOfValue(found)]}`;
    }
    colours.replaceChildren(...paintText(field.value, place), "\n");
    suggest();
  }

  function suggest() {
    const before = field.value.slice(0, field.selectionStart);
    const typed = (before.match(WORD_BEFORE)?.[0] || "").replace(/^prop\(\s*["']?/, "").trimStart();
    const start = field.selectionStart - (before.match(WORD_BEFORE)?.[0] || "").length;
    const isInText = (before.match(/"/g) || []).length % 2 === 1 && !/prop\(\s*"[^"]*$/.test(before);
    const words = typed.toLowerCase();
    const found = words && !isInText ? choices.filter(entry => entry.word.toLowerCase().startsWith(words)
      && entry.word.toLowerCase() !== words || entry.isColumn && entry.word.toLowerCase().includes(words)).slice(0, MOST_NEXT) : [];
    next.replaceChildren(...found.map((entry, index) => make("button", { type: "button", role: "option", "aria-selected": String(!index),
      onpointerdown: event => event.preventDefault(), onclick: () => insert(entry.text, start) },
    make("b", { text: entry.word }), make("small", { text: entry.note }))));
  }

  field.addEventListener("input", check);
  field.addEventListener("click", suggest);
  field.addEventListener("scroll", () => {
    colours.scrollTop = field.scrollTop;
    colours.scrollLeft = field.scrollLeft;
  });
  field.addEventListener("keydown", event => {
    event.stopPropagation();
    if (event.key === "Tab" && !event.shiftKey) {
      event.preventDefault();
      if (next.firstElementChild) {
        next.firstElementChild.click();
      } else {
        insert("  ");
      }
    }
  });

  function fillList() {
    const words = search.value.trim().toLowerCase();
    const isFit = (...texts) => !words || texts.some(text => text.toLowerCase().includes(words));
    const row = (name, note, example, text) => make("button", { type: "button", class: "formula-help", onclick: () => insert(text) },
      make("b", { text: name }), make("span", { text: note }), example ? make("code", { text: example }) : null);
    const own = columns.filter(entry => isFit(entry.name));
    const parts = FORMULA_HELP.map(part => ({ title: part.title, functions: part.functions.filter(entry => isFit(entry.name,
      entry.words)) }))
      .filter(part => part.functions.length);
    const signs = FORMULA_SIGNS.filter(([sign, note]) => isFit(sign, note));
    list.replaceChildren(...[own.length ? make("strong", { text: "Колонки" }) : null,
      ...own.map(entry => row(entry.name, COLUMN_TYPES[entry.type], "", `prop("${entry.name}")`)),
      ...parts.flatMap(part => [make("strong", { text: part.title }), ...part.functions.map(entry =>
        row(`${entry.name}(${entry.args})`, entry.words, `${entry.example} → ${entry.answer}`, entry.args ? `${entry.name}(`
          : `${entry.name}()`))]),
      signs.length ? make("strong", { text: "Знаки" }) : null,
      ...signs.map(([sign, words2]) => make("p", { class: "formula-help" }, make("b", { text: sign }), make("span", { text: words2 }))),
      !own.length && !parts.length && !signs.length ? make("p", { class: "soft", text: "Ничего не нашлось" }) : null].filter(Boolean));
  }
  search.addEventListener("input", fillList);
  fillList();
  const help = make("details", { class: "formula-more", open: innerWidth > 900 }, make("summary", { text: "Колонки и функции" }), search,
    list);
  check();
  const helper = formulaHelper(grid, { read: () => field.value.trim(), problem: () => (answer.classList.contains("problem")
    ? answer.textContent : ""), write(text) {
    field.value = text;
    check();
    field.focus();
  } });
  const element = make("div", { class: "form-lines" }, line(label, make("div", { class: "formula-field" }, colours, field), note), next,
    answer, helper, help);
  return { element, field, read: () => field.value.trim(), insert };
}

export const formulaButton = onclick => button("Формула", onclick, { class: "quiet small", icon: "math",
  "aria-label": "Вставить формулу" });
export const wrongMark = problem => make("span", { class: "problem", title: problem }, icon("warning"), "ошибка");
