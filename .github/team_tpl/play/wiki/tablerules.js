// What a table does by itself: rules, templates of rows, buttons; files in and out. grid is the open table (tableview.js).
import { formDialog, line } from "./asks.js";
import { button, confirmDialog, iconButton, make, openDialog, toast } from "./dom.js";
import { parseCsv, tableToCsv } from "./csv.js";
import { state } from "./state.js";
import { addColumn, addRows, COMPUTED_TYPES, setExtra } from "./table.js";
import { fieldFor } from "./tablechart.js";
import { parseActions, parseRule, plainValue, readTemplates, rowTitle, viewColumns } from "./tabledata.js";
import { saveText } from "./transfer.js";

const ACTION_KINDS = { set: "Поставить значения", notify: "Сообщить человеку", add: "Добавить строку в таблицу",
  ticket: "Завести запись в трекере" };
const TICKET_KINDS = [["task", "Задача"], ["bug", "Баг"], ["change", "Правка"], ["idea", "Идея"]];
const HINT = "Можно {Колонка}, today, me";

const pickFrom = (label, pairs, value) => {
  const select = make("select", { "aria-label": label }, pairs.map(([key, text]) => make("option", { value: key, text })));
  select.value = value;
  return select;
};
const quoteFree = text => text.replace(/[\r\n|]+/g, " ").trim();

// A list of actions as they stand in the document: "do set Дата=today do notify Алёна: {Название}".
export function actionList(grid, text) {
  let actions = [];
  try {
    actions = text ? parseActions(text) : [];
  } catch {
    actions = [];
  }
  actions = actions.length ? actions : [{ kind: "set", target: "", text: "" }];
  const box = make("div", { class: "action-list" });
  const fill = () => {
    box.replaceChildren(...actions.map((action, index) => {
      const kind = pickFrom("Действие", Object.entries(ACTION_KINDS), action.kind);
      kind.addEventListener("change", () => {
        Object.assign(action, { kind: kind.value, target: "", text: "" });
        fill();
      });
      const target = { notify: () => pickFrom("Кому", [["", "Выберите человека"], ...state.people.map(person => [person.name, person.name]),
        ...grid.table.columns.filter(column => column.type === "person")
        .map(column => [`{${column.name}}`, `Кто в колонке «${column.name}»`])], action.target),
      add: () => pickFrom("Таблица", grid.ownTables().map(table => [table.name, table.name]), action.target || grid.table.name),
      ticket: () => pickFrom("Вид записи", TICKET_KINDS, action.target || "task") }[action.kind]?.();
      if (target) {
        action.target = target.value;
        target.addEventListener("change", () => {
          action.target = target.value;
        });
      }
      const isValues = ["set", "add"].includes(action.kind);
      const words = make("input", { value: action.text, "aria-label": isValues ? "Значения" : "Текст",
        placeholder: isValues ? "Статус=Готово, Дата=today" : "{Название} готово" });
      words.addEventListener("input", () => {
        action.text = words.value;
      });
      return make("div", { class: "action-line" }, make("div", { class: "date-pair" }, kind,
        actions.length > 1 ? iconButton("close", "Убрать действие", () => {
        actions.splice(index, 1);
        fill();
      }) : null), target || null, words, make("small", { class: "soft", text: HINT }));
    }), button("Ещё действие", () => {
      actions.push({ kind: "set", target: "", text: "" });
      fill();
    }, { class: "quiet small", icon: "plus" }));
  };
  fill();
  return { element: box, read: () => actions.filter(action => action.text.trim() || action.kind === "add")
    .map(action => `do ${action.kind} ${
    action.kind === "set" ? "" : `${action.target}: `}${quoteFree(action.text)}`).join(" ") };
}

function ruleDialog(grid, extra, done) {
  let rule = { trigger: { kind: "added" }, actions: [] };
  try {
    rule = extra ? parseRule(extra.text) : rule;
  } catch (error) {
    toast(error.message);
  }
  const name = make("input", { value: extra?.name || "", "aria-label": "Название правила", required: true,
    placeholder: "Например: Готово" });
  const kind = pickFrom("Когда", [["added", "Добавлена строка"], ["changed", "Изменилась колонка"], ["test", "Колонка стала равна"]],
    rule.trigger.kind);
  const column = pickFrom("Колонка", grid.table.columns.map(entry => [entry.name, entry.name]),
    rule.trigger.column || grid.table.columns[0].name);
  const value = make("input", { value: rule.trigger.value || "", "aria-label": "Значение" });
  const [columnLine, valueLine] = [line("Колонка", column), line("Значение", value)];
  const refresh = () => {
    columnLine.hidden = kind.value === "added";
    valueLine.hidden = kind.value !== "test";
  };
  kind.addEventListener("change", refresh);
  refresh();
  const actions = actionList(grid, extra ? extra.text.replace(/^.*?\s(?=do\s)/i, "") : "");
  formDialog(extra ? "Правило" : "Новое правило", [line("Название", name), line("Когда", kind), columnLine, valueLine,
    make("strong", { text: "Что сделать" }),
    actions.element], "Сохранить", () => {
    const when = { added: "added", changed: `${column.value} changed`, test: `${column.value} = ${quoteFree(value.value)}` }[kind.value];
    const text = `when ${when} ${actions.read()}`;
    parseRule(text);
    const isSaved = grid.attempt(raw => setExtra(extra && extra.name !== name.value.trim() ? setExtra(raw, "rule", extra.name, null) : raw,
      "rule", name.value.trim(),
      { kind: "rule", name: name.value.trim(), text }));
    done();
    return isSaved;
  });
}

function templateDialog(grid, template, done) {
  const { table } = grid;
  const name = make("input", { value: template?.name || "", "aria-label": "Название шаблона", required: true });
  const fields = table.columns.filter(column => !COMPUTED_TYPES.includes(column.type) && !["id", "created", "edited", "creator", "editor"]
    .includes(column.type))
    .map(column => ({ column, field: fieldFor(grid, column, template?.values[column.name] || "") }));
  let page = template?.page || "";
  const pageButton = button(page || "Без текста", async () => {
    const chosen = await grid.options.pickPage("Чей текст взять для страницы строки?");
    if (chosen) {
      page = chosen.path;
      pageButton.querySelector("span").textContent = chosen.title;
    }
  }, { class: "quiet", icon: "page" });
  formDialog(template ? "Шаблон строки" : "Новый шаблон строки",
    [line("Название", name), ...fields.map(({ column, field }) => line(column.name, field.element)),
    line("Текст страницы строки", pageButton)], "Сохранить", () => {
    const values = fields.map(({ column, field }) => [column.name, field.read()]).filter(([, value]) => value !== "" && value !== false)
      .map(([key, value]) => `${key}=${value === true ? "да" : quoteFree(String(value)).replace(/;/g, " ")}`);
    const text = [values.length ? `set ${values.join(", ")}` : "", page ? `page [[${page}]]` : ""].filter(Boolean).join("; ");
    const isSaved = grid.attempt(raw => setExtra(template && template.name !== name.value.trim()
      ? setExtra(raw, "template", template.name, null) : raw, "template",
      name.value.trim(), { kind: "template", name: name.value.trim(), text }));
    done();
    return isSaved;
  });
}

// One window for both: the list, a press opens an entry, the cross removes it.
export function extrasDialog(grid, kind) {
  const isRule = kind === "rule";
  const body = make("div", { class: "dialog-body" });
  const fill = () => {
    const entries = grid.fresh().extras.filter(extra => extra.kind === kind);
    const edit = entry => (isRule ? ruleDialog(grid, entry, fill)
      : templateDialog(grid, entry && readTemplates(grid.fresh()).find(template => template.name === entry.name), fill));
    body.replaceChildren(make("p", { class: "soft", text: isRule
      ? "Правило срабатывает при сохранении страницы, когда строку меняет человек или агент."
      : "Шаблон заполняет новую строку и её страницу." }), ...entries.map(entry => make("div", { class: "extra-line" },
      make("button", { type: "button", class: "result", onclick: () => edit(entry) }, make("strong", { text: entry.name }),
        make("small", { text: entry.text })),
      iconButton("trash", "Удалить", async () => {
        if (await confirmDialog(`Удалить «${entry.name}»?`, "", "Удалить", { danger: true })) {
          grid.attempt(raw => setExtra(raw, kind, entry.name, null));
          fill();
        }
      }))), button(isRule ? "Новое правило" : "Новый шаблон", () => edit(null), { class: "primary", icon: "plus" }));
  };
  fill();
  openDialog(isRule ? "Правила таблицы" : "Шаблоны строк", body);
}

export function linksDialog(grid) {
  const now = kind => grid.table.extras.find(extra => extra.kind === kind)?.name || "";
  const own = grid.table.columns.filter(column => column.type === "relation").map(column => [column.name, column.name]);
  const parent = pickFrom("Подзадачи", [["", "Нет"], ...own, ...(own.length ? [] : [["Родитель", "Создать колонку «Родитель»"]])],
    now("subitems"));
  const wait = pickFrom("Порядок работ", [["", "Нет"], ...own, ...(own.some(([name]) => name === "Ждёт") ? []
    : [["Ждёт", "Создать колонку «Ждёт»"]])], now("depends"));
  formDialog("Подзадачи и порядок", [line("Колонка с родителем", parent, "Строки встанут деревом"),
    line("Колонка «чего ждёт»", wait, "Стрелки на шкале времени")], "Сохранить",
    () => grid.attempt(raw => [["subitems", parent.value], ["depends", wait.value]].reduce((text, [kind, name]) => {
      const isNew = name && !grid.table.columns.some(column => column.name === name);
      const base = isNew ? addColumn(text, { name, type: "relation", detail: `this${kind === "subitems" ? "; one" : ""}`, options: [] })
        : text;
      return setExtra(base, kind, name, name ? { kind, name, text: "" } : null);
    }, raw)));
}

// ---------------- CSV ----------------
export function exportCsv(grid) {
  const columns = viewColumns(grid.table, grid.view);
  const rows = grid.rows.map(row => columns.map(column => (column === grid.table.columns[0] ? rowTitle(row)
    : String([plainValue(grid.read(row, column)) ?? ""].flat().join(", ")))));
  saveText(tableToCsv(columns.map(column => column.name), rows), `${grid.table.name || "Таблица"}.csv`, "text/csv");
}

export function importCsv(grid) {
  const chooser = make("input", { type: "file", accept: ".csv,text/csv", "aria-label": "Файл CSV", required: true });
  formDialog("Добавить строки из CSV", [line("Файл", chooser, "Первая строка с названиями колонок. Колонок, которых нет, таблица добавит")],
    "Добавить", async () => {
    const [head = [], ...rows] = parseCsv(await chooser.files[0].text()).filter(cells => cells.some(cell => cell.trim()));
    if (!head.length || !rows.length) {
      throw new Error("В файле нет строк");
    }
    const names = head.map((name, index) => name.trim() || `Колонка ${index + 1}`);
    const isSaved = grid.attempt(raw => {
      const known = new Map(grid.fresh().columns.map(column => [column.name.toLowerCase(), column]));
      const base = names.filter(name => !known.has(name.toLowerCase()))
        .reduce((text, name) => addColumn(text, { name, type: "text" }), raw);
      const isFilled = name => !["formula", "rollup", "button"].includes(known.get(name.toLowerCase())?.type);
      return addRows(base, rows.map(cells => Object.fromEntries(names.map((name, index) => [name, (cells[index] || "").trim()])
        .filter(([name, value]) => value && isFilled(name)))));
    });
    if (isSaved) {
      toast(`Добавлено строк: ${rows.length}`);
    }
    return isSaved;
  });
}

