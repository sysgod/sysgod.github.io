// Order of work in a table: sub-items, rows that wait for others, a table of tasks, sprints (spec WK-03 «Работа»). grid: tableview.js.
import { formDialog, line } from "./asks.js";
import { button, confirmDialog, make, openDialog, toast } from "./dom.js";
import { problemText } from "./state.js";
import { addColumn, readWords, relationNames, setExtra, writeWords } from "./table.js";
import { pick } from "./tablesteps.js";
import { rowTitle } from "./tabledata.js";
import { dayNumber, dependsOf, guessTasks, isDone, LONGEST_SPRINT_WEEKS, SHIFTS, periodOfRow, sprintsOf, tasksOf, WEEKDAYS,
  writeTasks } from "./worklinks.js";

export const NESTED = { "": "Деревом", flat: "Одним списком", parents: "Только родители", children: "Только подзадачи" };
const LEFT = [["next", "В следующий спринт"], ["store", "В запас"], ["stay", "Оставить в этом"]];
const NEW = "＋";

const extraOf = (table, kind) => table.extras.find(extra => extra.kind === kind);

function linksForm(grid, done) {
  const { table } = grid;
  const own = table.columns.filter(column => column.type === "relation" && !column.isDeleted).map(column => [column.name, column.name]);
  const choice = (label, name, now) => pick(label, [["", "Нет"], ...own, ...(own.some(([known]) => known === name) ? [] : [[`${NEW}${name}`,
    `Новая колонка «${name}»`]])], now);
  const parent = choice("Колонка с родителем", "Родитель", extraOf(table, "subitems")?.name || "");
  const wait = choice("Чего ждёт строка", "Ждёт", extraOf(table, "depends")?.name || "");
  const plan = dependsOf(table);
  const words = readWords(extraOf(table, "depends")?.text || "");
  const shift = pick("Сдвигать зависимые", Object.entries(SHIFTS), plan?.shift || "overlap");
  const weekends = make("input", { type: "checkbox", checked: plan?.hasNoWeekends });
  const nested = pick("Подзадачи в этом виде", Object.entries(NESTED), grid.view.nested || "");
  const dates = make("div", { class: "form-lines" }, line("Если дата сдвинулась", shift), make("label", { class: "choice" }, weekends,
    make("span", { text: "Не начинать и не кончать в выходные" })));
  const refresh = () => {
    dates.hidden = !wait.value;
  };
  wait.addEventListener("change", refresh);
  refresh();
  formDialog("Подзадачи и порядок", [line("Колонка с родителем", parent, "Строки встанут деревом, у родителя видно число подзадач"),
    line("В этом виде", nested),
    line("Чего ждёт строка", wait, "На шкале времени видны стрелки"), dates], "Сохранить", () => {
    const isSaved = grid.attempt(raw => [["subitems", parent.value, ""], ["depends", wait.value, writeWords({ ...words, shift: shift.value,
      weekends: weekends.checked ? "off" : "" })]]
      .reduce((text, [kind, chosen, tail]) => {
        const name = chosen.replace(NEW, "");
        const base = chosen.startsWith(NEW) ? addColumn(text, { name, type: "relation", detail: `this${kind === "subitems" ? "; one" : ""}`,
          options: [] }) : text;
        return setExtra(base, kind, name, name ? { kind, name, text: tail } : null);
      }, raw));
    if (isSaved && nested.value !== (grid.view.nested || "")) {
      grid.changeView({ nested: nested.value });
    }
    done();
    return isSaved;
  });
}

function tasksForm(grid, done) {
  const { table } = grid;
  const known = tasksOf(table) || guessTasks(table);
  const fitting = types => table.columns.filter(column => types.includes(column.type) && !column.isDeleted).map(column => [column.name,
    column.name]);
  const status = pick("Статус", [["", "Выберите"], ...fitting(["status", "checkbox"])], known.status?.name || "");
  const person = pick("Ответственный", [["", "Выберите"], ...fitting(["person"])], known.person?.name || "");
  const date = pick("Срок", [["", "Без срока"], ...fitting(["date"])], known.date?.name || "");
  formDialog("Таблица задач", [make("p", { class: "soft",
    text: "Незаконченные строки появятся у ответственных на начальном экране, в «Мои задачи»." }),
    line("Статус", status), line("Ответственный", person), line("Срок", date)], "Сохранить", () => {
    if (!status.value || !person.value) {
      throw new Error("Нужны колонка статуса и колонка с человеком. Добавьте их в таблицу");
    }
    const isSaved = grid.attempt(raw => writeTasks(raw, [status, person,
      date].map(field => table.columns.find(column => column.name === field.value))));
    done();
    return isSaved;
  });
}

function sprintsForm(grid, done) {
  const plan = sprintsOf(grid.table);
  const weeks = pick("Длина", Array.from({ length: LONGEST_SPRINT_WEEKS }, (_, index) => [String(index + 1), `${index + 1} нед.`]),
    String(plan?.weeks || 2));
  const from = pick("Начинается", WEEKDAYS.map(name => [name, name]), WEEKDAYS[plan?.from || 0]);
  const auto = make("input", { type: "checkbox", checked: !!plan?.isAuto });
  formDialog(plan ? "Настройка спринтов" : "Включить спринты", [line("Длина спринта", weeks), line("День начала", from), make("label",
    { class: "choice" }, auto,
    make("span", { text: "Завершать и начинать самим" })), make("p", { class: "soft",
    text: plan ? "Новая длина подействует со следующего спринта."
      : "Появятся таблица спринтов и виды: доска спринта, планирование, запас." })], "Сохранить", async () => {
    await grid.options.change("sprints_start", { path: grid.options.path, name: grid.table.name, weeks: Number(weeks.value),
      from: from.value, auto: auto.checked });
    done();
  });
}

export function finishDialog(grid, done = () => {}) {
  const move = pick("Незаконченные задачи", LEFT, "next");
  formDialog("Завершить спринт", [line("Незаконченные задачи", move)], "Завершить", async () => {
    const answer = await grid.options.change("sprint_finish", { path: grid.options.path, name: grid.table.name, move: move.value });
    toast(`${answer.finished} завершён, идёт ${answer.started}${answer.moved ? `. Перенесено задач: ${answer.moved}` : ""}`);
    done();
  });
}

// Over the views of a table with sprints: which one runs, until when, how much is done.
export function sprintLine(grid) {
  const plan = sprintsOf(grid.table);
  const sprints = plan && !grid.isLinkedTable && grid.ownTables().find(table => table.name === plan.tableName);
  const state = sprints?.columns.find(column => column.type === "status");
  const date = sprints?.columns.find(column => column.type === "date");
  const now = state && date && sprints.rows.find(row => state.groups[1]?.includes(row.cells[sprints.columns.indexOf(state)]));
  if (!now) {
    return null;
  }
  const period = periodOfRow(sprints, now, { date });
  const left = period ? period.end - dayNumber(new Date(grid.place.now).toISOString()) + 1 : 0;
  const status = (tasksOf(grid.table) || guessTasks(grid.table)).status;
  const rows = grid.table.rows.filter(row => relationNames(row.cells[grid.table.columns.indexOf(plan.column)]).includes(rowTitle(now)));
  const done = status ? rows.filter(row => isDone(grid.table, row, status)).length : 0;
  return make("div", { class: "sprint-line", data: { role: "sprint" } }, make("b", { text: rowTitle(now) }), make("span", { class: "soft",
    text: [`готово ${done} из ${rows.length}`, left > 0 ? `осталось дней: ${left}` : "срок вышел"].join(" · ") }), grid.canEdit
      ? button("Завершить", () => finishDialog(grid),
    { class: "quiet small" }) : null);
}

export function workDialog(grid) {
  const body = make("div", { class: "dialog-body" });
  const entry = (title, note, onclick) => make("div", { class: "extra-line" }, make("button", { type: "button", class: "result", onclick },
    make("strong", { text: title }),
    make("small", { text: note })));
  const fill = () => {
    const table = grid.fresh();
    const own = Object.assign(Object.create(grid), { table });
    const [parent, wait, tasks, sprint] = [extraOf(table, "subitems"), extraOf(table, "depends"), tasksOf(table), sprintsOf(table)];
    const stop = (title, text, work) => async () => {
      if (await confirmDialog(title, text, "Выключить")) {
        try {
          await work();
          fill();
        } catch (error) {
          toast(problemText(error));
        }
      }
    };
    body.replaceChildren(...[entry("Подзадачи и порядок работ", [parent ? `родитель: ${parent.name}` : "", wait ? `ждёт: ${wait.name}`
      : ""].filter(Boolean).join(" · ") || "Выключено",
      () => linksForm(own, fill)), entry("Таблица задач", tasks ? [tasks.status, tasks.person,
        tasks.date].filter(Boolean).map(column => column.name).join(" · ") : "Выключено",
      () => tasksForm(own, fill)), tasks ? button("Больше не таблица задач", () => {
      grid.attempt(raw => writeTasks(raw, null));
      fill();
    }, { class: "quiet small" }) : null, grid.isLinkedTable ? null : entry("Спринты", sprint
      ? `${sprint.weeks} нед., с ${WEEKDAYS[sprint.from]}${sprint.isAuto ? ", сами" : ""}` : "Выключены",
      () => sprintsForm(own, fill)), sprint && !grid.isLinkedTable ? make("div", { class: "actions is-start" }, button("Завершить спринт",
        () => finishDialog(own, fill), { class: "primary small" }),
      button("Выключить спринты", stop("Выключить спринты?", "Задачи и список спринтов останутся.",
        () => grid.options.change("sprints_stop", { path: grid.options.path, name: table.name })), { class: "quiet small" }))
          : null].filter(Boolean));
  };
  fill();
  openDialog("Работа в таблице", body);
}
