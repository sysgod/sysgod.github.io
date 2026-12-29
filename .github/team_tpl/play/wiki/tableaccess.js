// The window "who sees which rows and columns" of a table (spec WK-06, core/table_rules.mjs) and a look at the page through the eyes of
// another person. What the rules leave out never comes to this page: the service cuts the text itself.
import { call } from "./api.js";
import { button, icon, iconButton, make, openDialog, toast } from "./dom.js";
import { peopleSelect } from "./share.js";
import { parseBlocks } from "./markdown.js";
import { problemText, state } from "./state.js";
import { parseTable, titleText } from "./table.js";

const CELLS = { full: "Всё, и саму колонку", edit: "Править значения", view: "Только видеть", hidden: "Скрыта" };
const AGENT = "помощники и агенты";
const cellList = (value, label, onPick) => {
  const list = make("select", { "aria-label": label, onchange: () => onPick(list.value) },
    Object.entries(CELLS).map(([level, text]) => make("option", { value: level, text })));
  list.value = value;
  return list;
};
const isAboutPeople = column => ["person", "creator"].includes(column.type);

// What the other person gets, as plain tables: the words come from the service, so nothing here can show more than they see.
async function lookThrough(path, tableName, person) {
  const answer = await call("table_access_see", { path, person });
  const block = parseBlocks(answer.text).find(entry => entry.kind === "database" && parseTable(entry.raw).name === tableName);
  if (!block) {
    return make("p", { class: "soft", text: `${answer.person} не видит эту таблицу.` });
  }
  const table = parseTable(block.raw);
  return make("div", { class: "table-scroll", data: { role: "seen-table" } }, make("table", {}, make("thead", {},
    make("tr", {}, table.columns.map(column => make("th", { text: column.name })))), make("tbody", {}, table.rows.map(row =>
    make("tr", {}, table.columns.map((column, index) => make("td", { text: titleText(row.cells[index] || "") })))))));
}

// table: { name, columns }. onDone runs after the rules changed.
export async function tableAccessDialog({ path, table, onDone = () => {} }) {
  const body = make("div", { class: "dialog-body" }, make("p", { class: "soft", text: "Загружаю…" }));
  openDialog(`Строки и колонки: ${table.name}`, body, { wide: true });
  let rule = { rows: null, columns: {} };
  let isChanged = false;
  let loaded = { rows: null, columns: {} };

  function rowsPart() {
    const known = [["", "Все строки видны всем, кому открыта страница"], ...table.columns.filter(isAboutPeople).map(column =>
      [column.type === "creator" ? "creator" : column.name, column.type === "creator"
        ? "Каждый видит то, что создал сам" : `Каждый видит строки, где он в «${column.name}»`])];
    const by = make("select", { "aria-label": "Кто какие строки видит", onchange: () => {
      rule.rows = by.value ? { by: by.value, open: rule.rows?.open || [] } : null;
      change();
    } }, known.map(([value, text]) => make("option", { value, text })));
    by.value = rule.rows?.by || "";
    const open = rule.rows?.open || [];
    return make("section", { class: "share-rules" }, make("h3", { text: "Строки" }), by, known.length < 2
      ? make("p", { class: "soft", text: "Чтобы закрыть чужие строки, нужна колонка «Человек» или «Кто создал»." }) : null,
    rule.rows ? make("div", { class: "share-row" }, make("span", {}, icon("eye"), "Все строки видят ещё"),
      ...open.map(name => button(`${name} ×`, () => {
        rule.rows.open = open.filter(entry => entry !== name);
        change();
      }, { class: "quiet small" })), peopleSelect("Добавить", open, name => {
        rule.rows.open = [...open, name];
        change();
      }, { role: "open-rows" })) : null);
  }

  function columnPart(column, index) {
    const own = rule.columns[column.name] || { everyone: "full", people: {} };
    const put = next => {
      rule.columns[column.name] = next;
      if (next.everyone === "full" && !Object.keys(next.people).length && !next.row) {
        delete rule.columns[column.name];
      }
      change();
    };
    const people = Object.entries(own.people);
    const persons = table.columns.filter(entry => isAboutPeople(entry) && entry !== column);
    const inRow = make("select", { "aria-label": `${column.name}: человек из строки`, onchange: () =>
      put({ ...own, row: inRow.value ? { column: inRow.value, level: "edit" } : undefined }) },
    make("option", { value: "", text: "Человек из строки: как все" }),
    persons.map(entry => make("option", { value: entry.name, text: `Кто в «${entry.name}», правит` })));
    inRow.value = own.row?.column || "";
    const add = peopleSelect("Исключение", people.map(([name]) => name), name => put({ ...own, people: { ...own.people, [name]: "full" } }),
      { role: "column-person" });
    add.append(make("option", { value: AGENT, text: "Помощники и агенты" }));
    return make("details", { class: "more-settings", data: { columnRule: column.name }, open: column.name === openColumn },
      make("summary", { onclick: () => {
        openColumn = openColumn === column.name ? "" : column.name;
      } }, column.name,
        make("small",
          { class: "soft", text: rule.columns[column.name]
            ? ` ${CELLS[own.everyone].toLowerCase()}${people.length || own.row ? ", есть исключения" : ""}` : "" })),
      make("div", { class: "form-lines" }, make("div", { class: "share-row" }, make("span", { text: "Все" }),
        cellList(own.everyone, `${column.name}: все`, level => level === "hidden" && !index
          ? (toast("Первую колонку спрятать нельзя: без неё строку не узнать. Закройте строки"),
            draw()) : put({ ...own, everyone: level }))),
      ...people.map(([name, level]) => make("div", { class: "share-row" }, make("span", { text: name }),
        cellList(level, `${column.name}: ${name}`, next => put({ ...own, people: { ...own.people, [name]: next } })),
        iconButton("close", `Убрать: ${name}`, () => {
          const { [name]: gone, ...rest } = own.people;
          put({ ...own, people: rest });
        }))), make("div", { class: "actions chips" }, add, persons.length ? inRow : null)));
  }
  let openColumn = "";

  async function save(given) {
    try {
      read(await call("table_access_set", { path, table: table.name, ...given }));
      isChanged = false;
      toast("Доступ к таблице изменён");
      onDone();
    } catch (error) {
      toast(problemText(error));
    }
    draw();
  }
  // The rules as the service takes them.
  const outgoing = () => ({ rows: rule.rows, columns: Object.fromEntries(Object.entries(rule.columns).map(([name, own]) => [name,
    { everyone: own.everyone,
      people: Object.fromEntries(Object.entries(own.people).map(([who, level]) => [who === AGENT ? "agent" : who, level])),
      ...(own.row ? { row: own.row } : {}) }])) });

  function read(answer) {
    rule = { may: answer.may_change, limited: answer.limited, keepers: answer.keepers || [], rows: answer.rows || null,
      columns: Object.fromEntries(
      Object.entries(answer.keepers ? answer.columns : {}).map(([name, own]) => [name, { everyone: own.everyone, row: own.row,
        people: Object.fromEntries(own.people.map(entry => [entry.name, entry.level])) }])) };
    loaded = outgoing();
  }
  // Somebody else may have saved other rules while this window was open: only what was changed here is laid on the rules of this moment.
  async function saveMine() {
    const [before, mine] = [loaded, outgoing()];
    const answer = await call("table_access", { path, table: table.name }).catch(() => null);
    if (answer?.may_change) {
      read(answer);
    }
    const isMine = pick => JSON.stringify(pick(mine) ?? null) !== JSON.stringify(pick(before) ?? null);
    const names = [...new Set([...Object.keys(mine.columns), ...Object.keys(loaded.columns)])];
    const columns = names.map(name => [name, (isMine(source => source.columns[name]) ? mine : loaded).columns[name]])
      .filter(([, own]) => own);
    await save({ rows: (isMine(source => source.rows) ? mine : loaded).rows, columns: Object.fromEntries(columns) });
  }
  function change() {
    isChanged = true;
    draw();
  }

  const seen = make("div", { class: "seen-as" });
  const other = make("select", { "aria-label": "Глазами кого посмотреть", data: { role: "see-as" }, onchange: async () => {
    seen.replaceChildren();
    if (other.value) {
      seen.replaceChildren(await lookThrough(path, table.name, other.value)
        .catch(error => make("p", { class: "problem", text: problemText(error) })));
    }
  } }, make("option", { value: "", text: "Посмотреть глазами…" }),
    state.people.map(person => make("option", { value: person.name, text: person.name })));

  function draw() {
    if (!rule.may) {
      body.replaceChildren(
        make("p", { text: rule.limited ? "Вы видите не всё: часть строк или колонок закрыта. Решает тот, кто поставил правила."
        : "Доступ к строкам и колонкам меняет тот, у кого полный доступ к странице." }));
      return;
    }
    body.replaceChildren(rowsPart(),
      make("section", { class: "share-web" }, make("h3", { text: "Колонки" }), table.columns.map(columnPart)),
      make("p", { class: "soft",
        text: "Закрытое не попадает в поиск, фильтры, формулы, итоги, связи и выгрузку: на экран к человеку оно не приходит."
        + (rule.keepers.length ? ` Правила ставит: ${rule.keepers.join(", ")}.` : "") }),
      make("div", { class: "actions" }, rule.keepers.length
        ? button("Снять все правила", () => save({ clear: true }), { class: "danger small", data: { role: "clear-rules" } })
        : null, button("Сохранить", saveMine, { class: "primary", disabled: !isChanged, data: { role: "save-rules" } })),
      make("section", { class: "share-web" }, make("h3", { text: "Проверить" }),
        isChanged ? make("p", { class: "soft", text: "Сначала сохраните правила." }) : other, seen));
  }

  try {
    read(await call("table_access", { path, table: table.name }));
    draw();
  } catch (error) {
    body.replaceChildren(make("p", { class: "problem", text: problemText(error) }));
  }
}
