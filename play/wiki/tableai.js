// The assistant in tables: a column that fills itself, a draft of a table, a form or a dashboard, a formula by words
// (spec WK-03 «Помощник в таблицах»). grid is the open table (tableview.js).
import { webColumnDialog } from "./ai_webcolumn.js";
import { call } from "./api.js";
import { formDialog, line } from "./asks.js";
import { askHelper, followFill } from "./askhelper.js";
import { button, make, openMenu, toast } from "./dom.js";
import { check } from "./columnsettings.js";
import { applyDraft, draftTable } from "./drafts.js";
import { FILL_KINDS, FILL_TIMES, FILL_TYPES, readFill } from "./fills.js";
import { readForm } from "./forms.js";
import { parseFormula } from "./formula.js";
import { state } from "./state.js";
import { scheduleFields } from "./tableschedule.js";
import { selectOf } from "./tablecolumns.js";
import { COLUMN_TYPES, parseTable, VIEW_KINDS } from "./table.js";

const LANGUAGES = ["английский", "испанский", "португальский", "немецкий", "французский", "русский"];
const DEFAULT_EVERY = "every day at 09:00";

// ---------------- the setting of a column ----------------
export function fillFields(grid, column, type, about) {
  if (!FILL_TYPES.includes(type) || !grid.table.rows || column && column === grid.table.columns[0]) {
    return null;
  }
  const known = about.fill ? readFill(about.fill) : { kind: "", words: "" };
  const kinds = Object.entries(FILL_KINDS).filter(([kind]) => kind !== "tag" || ["select", "multi", "status"].includes(type));
  const kind = selectOf("Заполняет Мурка", [["", "Нет"], ...kinds], known.kind);
  const words = make("input", { value: known.words, list: "fill-languages" });
  const languages = make("datalist", { id: "fill-languages" }, LANGUAGES.map(name => make("option", { value: name })));
  const wordsLine = make("label", { class: "form-line" }, make("span"), words, languages);
  const docs = check("Искать ответ и в документах студии", about.docs);
  const mode = /^every\s/i.test(about.when || "") ? "every" : about.when || "";
  const when = selectOf("Когда заполнять", Object.entries(FILL_TIMES), mode);
  let plan = mode === "every" ? about.when : DEFAULT_EVERY;
  const every = scheduleFields(plan, next => {
    plan = next;
  });
  const more = make("div", { class: "form-lines" }, wordsLine, docs.element, line("Когда заполнять", when), every,
    make("small", { class: "soft", text: "Сам он проверяет таблицу раз в 15 минут. То, что вписал человек, не меняет" }));
  const follow = () => {
    more.hidden = !kind.value;
    wordsLine.hidden = !["fact", "translate", "ask"].includes(kind.value);
    const label = { fact: "Что найти", translate: "На какой язык", ask: "Просьба" }[kind.value] || "";
    wordsLine.firstChild.textContent = label;
    words.setAttribute("aria-label", label);
    words.toggleAttribute("list", kind.value === "translate");
    if (kind.value === "translate") {
      words.setAttribute("list", "fill-languages");
    }
    docs.element.hidden = kind.value !== "ask";
    every.hidden = when.value !== "every";
  };
  [kind, when].forEach(field => field.addEventListener("change", follow));
  follow();
  return { element: make("div", { class: "form-lines" }, line("Заполняет Мурка", kind), more), read() {
    const fill = kind.value ? `${kind.value} ${wordsLine.hidden ? "" : words.value.replace(/[;\r\n]+/g, " ").trim()}`.trim() : "";
    if (fill) {
      readFill(fill);
    }
    return { fill, docs: !!fill && kind.value === "ask" && docs.input.checked, when: !fill ? "" : when.value === "every" ? plan
      : when.value };
  } };
}

async function startFill(grid, column, isAll) {
  // The service reads its own copy: what was typed a moment ago goes there first.
  await state.screen?.save?.();
  const asked = await call("fill_ask", { path: grid.options.path, name: grid.table.name, column: column.name, all: isAll });
  if (!asked.jobs.length) {
    toast("Пустых ячеек нет");
    return;
  }
  toast(`Мурка заполняет ячеек: ${asked.rows}${asked.left ? `. Ещё ${asked.left} попросите потом: за раз не больше` : ""}`);
  followFill(asked.jobs);
}

async function openWebColumn(grid, column) {
  await state.screen?.save?.();
  // A row keeps its values as a list in the order of the columns.
  const names = grid.table.columns.map(entry => entry.name);
  const rows = grid.table.rows.map((row, index) => ({ number: index + 1, title: row.cells[0] || "",
    cells: Object.fromEntries(names.map((name, at) => [name, row.cells[at] ?? ""])) })).filter(row => row.title && !row.cells[column.name]);
  if (!rows.length) {
    toast("Пустых ячеек нет");
    return;
  }
  webColumnDialog({ column, rows, columns: names,
    put: (row, value) => call("row_set", { path: grid.options.path, name: grid.table.name, row: row.number, values: { [column.name]: value } }) });
}

export function fillEntries(grid, column) {
  if (!grid.canEdit || grid.isLinkedTable) {
    return [];
  }
  const [title] = grid.table.columns;
  const web = column !== title && ["text", "number", "date", "link"].includes(column.type)
    ? [{ label: "Найти в интернете…", icon: "globe", run: () => openWebColumn(grid, column).catch(problem => toast(problem.message)) }] : [];
  if (!column.about?.fill) {
    return web;
  }
  const run = isAll => () => startFill(grid, column, isAll).catch(problem => toast(problem.message));
  return [{ label: "Заполнить пустые", icon: "murka", run: run(false) }, { label: "Заполнить всё заново", icon: "undo", run: run(true) }, ...web];
}

// ---------------- drafts ----------------
function draftWords(draft) {
  const table = parseTable(draft.raw);
  const taken = kind => draft.taken.filter(text => text.startsWith(`${kind} `));
  const list = (label, items) => (items.length ? make("p", {}, make("b", { text: `${label}: ` }), items.join(", ")) : null);
  const names = taken("column").map(text => text.match(/^column ([^:]+)/)[1]);
  const views = taken("view").map(text => text.match(/^view ([^:]+)/)[1]);
  const { questions = [] } = table.views.filter(view => view.kind === "form" && views.includes(view.name)).map(view => readForm(table,
    view))[0] || {};
  return [list("Колонки", table.columns.filter(column => names.includes(column.name)).map(
    column => `${column.name} (${COLUMN_TYPES[column.type].toLowerCase()})`)),
    list("Виды", table.views.filter(view => views.includes(view.name)).map(
      view => `${view.name} (${VIEW_KINDS[view.kind].toLowerCase()})`)),
    list("Вопросы", questions.map(question => question.label + (question.isNeeded ? " *" : ""))),
    draft.rowCount ? list("Строк-примеров", [String(draft.rowCount)]) : null,
    draft.refused.length ? make("details", {}, make("summary", { text: `Не подошло: ${draft.refused.length}` }),
      ...draft.refused.map(entry =>
      make("p", { class: "soft", text: `${entry.line}: ${entry.text}` }))) : null].filter(Boolean);
}

const GOALS = { base: { title: "Таблица по описанию", label: "Что это за таблица?",
  example: "Список багов: что сломалось, серьёзность, кто чинит, срок. Доска по статусам", done: "Вставить" },
  form: { title: "Форма по описанию", label: "О чём форма?",
    example: "Отзыв тестировщика: имя, устройство, что понравилось, что сломалось и скриншот", done: "Взять" },
  dashboard: { title: "Панель по описанию", label: "Что видеть на панели?",
    example: "Сколько багов открыто, сколько по серьёзности, список просроченных", done: "Взять" } };

// onTake(draft): draft.raw is the whole table. For a form and a dashboard the draft adds lines to the table of the grid.
export function draftDialog(goal, { grid = null, onTake }) {
  const { title, label, example, done } = GOALS[goal];
  const text = make("textarea", { rows: 3, "aria-label": label, placeholder: example });
  const place = make("div", { class: "draft-place" });
  let draft = null;
  const ask = button("Набросать", async () => {
    if (!text.value.trim()) {
      text.focus();
      return;
    }
    ask.disabled = true;
    opened.dialog.querySelector("[data-role=form-submit]").hidden = true;
    try {
      const { answer } = await askHelper("table_draft", { goal, text: text.value.trim(), ...(grid ? { path: grid.options.path,
        name: grid.table.name } : {}) }, place);
      draft = goal === "base" ? draftTable(answer) : applyDraft(grid.source(), answer);
      draft.rowCount = goal === "base" ? parseTable(draft.raw).rows.length : 0;
      const isEmpty = !draft.taken.length;
      place.replaceChildren(...(isEmpty ? [make("p", { class: "problem", text: "Из этого не получилось черновика. Опишите иначе" })]
        : draftWords(draft)));
      opened.dialog.querySelector("[data-role=form-submit]").hidden = isEmpty;
      ask.querySelector("span").textContent = "Набросать ещё раз";
    } catch (problem) {
      place.replaceChildren(make("p", { class: "problem", role: "alert", text: problem.message }));
    } finally {
      ask.disabled = false;
    }
  }, { class: "quiet", icon: "murka", data: { role: "draft-ask" } });
  const opened = formDialog(title, [line(label, text), place], done, () => draft && onTake(draft), { extra: ask });
  opened.dialog.querySelector("[data-role=form-submit]").hidden = true;
}

// Lines of the draft go into the table of the grid, then its new view opens.
export function draftInto(grid, goal) {
  draftDialog(goal, { grid, onTake(draft) {
    const before = grid.table.views.map(view => view.name);
    const isTaken = grid.attempt(() => draft.raw);
    const fresh = isTaken && grid.table.views.find(view => view.kind === goal && !before.includes(view.name));
    if (fresh) {
      grid.chooseView(fresh.name);
    }
    return !!isTaken;
  } });
}

// ---------------- formulas ----------------
export function formulaHelper(grid, { read, write, problem }) {
  const place = make("div", { class: "formula-helper" });
  const ask = (mode, text = "") => askHelper("table_formula", { mode, path: grid.options.path, name: grid.table.name, text, formula: read(),
    problem: problem() }, place)
    .then(({ answer }) => {
      const isNew = mode !== "explain" && answer.formula && answer.formula !== read();
      let wrong = "";
      try {
        parseFormula(answer.formula);
      } catch (error) {
        wrong = error.message;
      }
      place.replaceChildren(make("p", { text: answer.words }), ...(isNew ? [make("pre", { class: "raw small", text: answer.formula }), wrong
        ? make("p", { class: "problem", text: wrong }) : null,
        button("Вставить", () => {
          write(answer.formula);
          place.replaceChildren();
        }, { class: "quiet small", icon: "check" })].filter(Boolean) : []));
    }).catch(error => place.replaceChildren(make("p", { class: "problem", role: "alert", text: error.message })));
  const askWords = () => {
    const words = make("input", { "aria-label": "Что посчитать", placeholder: "Например, сколько дней до срока" });
    const go = button("Написать", () => words.value.trim() && ask("write", words.value.trim()), { class: "quiet small" });
    words.addEventListener("keydown", event => {
      if (event.key === "Enter") {
        event.preventDefault();
        event.stopPropagation();
        go.click();
      }
    });
    place.replaceChildren(make("div", { class: "helper-line" }, words, go));
    words.focus();
  };
  const open = button("Мурка", event => (read() ? openMenu(event.currentTarget, [{ label: "Написать по словам", icon: "edit",
    run: askWords },
    { label: "Объяснить", icon: "help", run: () => ask("explain") }, problem() ? { label: "Починить", icon: "settings",
      run: () => ask("fix") } : null].filter(Boolean)) : askWords()),
  { class: "quiet small", icon: "murka", data: { role: "formula-helper" } });
  return make("div", {}, open, place);
}
