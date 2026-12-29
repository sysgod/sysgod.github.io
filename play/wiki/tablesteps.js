// The list of actions of a rule or a button: what is done, in which order (spec WK-03 «Правила и кнопки»). Written in the document as
// "let итог = prop("Цена") * 2 do set Дата=today do notify Алёна: {Название}". place says what is at hand:
// { table (null for a button of a page), tables: () => [table], pickPage, path, isButton, hooks: () => window of addresses, call }.
import { button, iconButton, make, toast } from "./dom.js";
import { ACTION_KINDS, parseChanges, parseRule, readLetter, writeAction } from "./actions.js";
import { problemText, relativePath, state } from "./state.js";
import { COMPUTED_TYPES } from "./table.js";
import { parseWhere, writeWhere } from "./tabledata.js";

const TICKET_KINDS = [["task", "Задача"], ["bug", "Баг"], ["change", "Правка"], ["idea", "Идея"]];
export const PLACES = [["below", "Под кнопкой"], ["above", "Над кнопкой"], ["start", "В начало страницы"], ["end", "В конец страницы"]];
const SIGNS = [["=", "="], ["+=", "добавить"], ["-=", "убрать"]];
const TESTS = [["=", "равно"], ["!=", "не равно"], ["~", "содержит"], [">", "больше"], ["<", "меньше"]];
const SCREEN_KINDS = ["open", "insert", "ask"];
export const readPlace = text => {
  const match = String(text).match(/^(above|below|start|end):\s*(.*)$/is);
  return match ? { where: match[1].toLowerCase(), text: match[2] } : { where: "below", text };
};

export const pick = (label, pairs, value, onchange) => {
  const select = make("select", { "aria-label": label }, pairs.map(([key, text]) => make("option", { value: key, text })));
  if (value !== undefined && !pairs.some(([key]) => key === value) && value !== "") {
    select.append(make("option", { value, text: value }));
  }
  select.value = value ?? pairs[0]?.[0] ?? "";
  if (onchange) {
    select.addEventListener("change", () => onchange(select.value));
  }
  return select;
};
export const typed = (label, value, oninput, options = {}) => {
  const input = make(options.rows ? "textarea" : "input", { "aria-label": label, value: value ?? "", ...options });
  input.addEventListener("input", () => oninput(input.value));
  return input;
};
export const flat = text => String(text).replace(/[\r\n|]+/g, " ").trim();
const mayChange = column => !column.isDeleted && !COMPUTED_TYPES.includes(column.type) && !["id", "created", "edited", "creator",
  "editor"].includes(column.type);

// Rows of cards that can be moved, added and removed. draw(item, redraw) gives the inside of a card.
export function cardList(items, { draw, add, addLabel, least = 0, name }) {
  const box = make("div", { class: "action-list" });
  const fill = () => box.replaceChildren(...items.map((item, index) => {
    const move = shift => () => {
      items.splice(index + shift, 0, ...items.splice(index, 1));
      fill();
    };
    return make("div", { class: "action-line", data: { step: index + 1 } }, ...[draw(item, fill)].flat().filter(Boolean),
      make("div", { class: "step-tools" }, index ? iconButton("up", `${name} выше`, move(-1)) : null,
        index < items.length - 1 ? iconButton("down", `${name} ниже`, move(1)) : null,
        items.length > least ? iconButton("close", `Убрать: ${name.toLowerCase()}`, () => {
          items.splice(index, 1);
          fill();
        }) : null));
  }), add ? button(addLabel, () => {
    items.push(add());
    fill();
  }, { class: "quiet small", icon: "plus" }) : "");
  fill();
  return { element: box, refresh: fill };
}

// "Статус=Готово, Метки+=срочно" as lines: a column, a sign, a value.
function changesField(table, action) {
  const columns = (table?.columns || []).filter(mayChange);
  const changes = parseChanges(action.text);
  if (!changes.length) {
    changes.push({ name: "", sign: "=", text: "" });
  }
  const write = () => {
    action.text = changes.filter(change => change.name).map(({ name, sign, text }) => `${name}${sign}${flat(text)}`).join(", ");
  };
  const box = make("div", { class: "form-lines" });
  const fill = () => box.replaceChildren(...changes.map((change, index) => {
    const column = columns.find(entry => entry.name === change.name);
    const known = column?.options?.length ? make("datalist", { id: `step-${column.name}` }, column.options.map(option => make("option",
      { value: option }))) : null;
    return make("div", { class: "test-line" }, pick("Колонка", [["", "Колонка"], ...columns.map(entry => [entry.name, entry.name])],
      change.name, value => {
      change.name = value;
      write();
      fill();
    }), column && ["multi", "person", "relation", "number"].includes(column.type) ? pick("Как менять", SIGNS, change.sign, value => {
      change.sign = value;
      write();
    }) : null, make("span", { class: "test-value" }, typed("Значение", change.text, value => {
      change.text = value;
      write();
    }, { placeholder: "today, me, {Колонка}", list: known ? known.id : null }), known), changes.length > 1 ? iconButton("close",
      "Убрать колонку", () => {
      changes.splice(index, 1);
      write();
      fill();
    }) : null);
  }), button("Ещё колонка", () => {
    changes.push({ name: "", sign: "=", text: "" });
    fill();
  }, { class: "quiet small", icon: "plus" }));
  fill();
  return box;
}

const tableOf = (place, target) => place.tables().find(table => table.name.toLowerCase() === String(target).toLowerCase()) || null;
// The table of this page, or one of another page as [[Other.md#Имя]].
function tableField(place, action, onPick) {
  const other = "…";
  return pick("Таблица", [...place.tables().map(table => [table.name, table.name || "Таблица"]), [other, "С другой страницы…"]],
    action.target, async value => {
    if (value !== other) {
      onPick(value);
      return;
    }
    const page = await place.pickPage("На какой странице таблица?");
    const tables = page ? await place.tablesOf(page.path).catch(() => []) : [];
    if (page && !tables.length) {
      toast("На этой странице нет таблиц с видами");
    }
    onPick(tables.length ? `[[${relativePath(place.path, page.path)}#${tables[0].name}]]` : action.target);
  });
}

function whereField(table, action) {
  let test = null;
  try {
    const tree = action.where ? parseWhere(action.where) : { kind: "test", column: table?.columns[0]?.name || "", sign: "=", value: "" };
    test = tree.kind === "test" ? tree : null;
  } catch {
    test = null;
  }
  if (!test || !table) {
    return typed("Какие строки", action.where, value => {
      action.where = flat(value);
    }, { placeholder: "\"Статус\" = \"Новый\"" });
  }
  const write = () => {
    action.where = writeWhere(test);
  };
  write();
  return make("div", { class: "test-line" }, make("small", { text: "где" }), pick("Колонка условия",
    table.columns.filter(column => !column.isDeleted)
    .map(column => [column.name, column.name]), test.column, value => {
    test.column = value;
    write();
  }), pick("Условие", TESTS, test.sign, value => {
    test.sign = value;
    write();
  }), make("span", { class: "test-value" }, typed("Чему", test.value, value => {
    test.value = flat(value);
    write();
  }, { placeholder: "today, me, {Колонка}" })));
}

export function peopleField(label, names, value, onchange) {
  const chosen = new Set(String(value).split(",").map(name => name.trim()).filter(Boolean));
  const words = make("span", { text: [...chosen].join(", ") || "Выберите людей" });
  return make("details", { class: "people-field" }, make("summary", {}, words), make("div", { class: "choice-list", role: "group",
    "aria-label": label },
    names.map(([name, text]) => make("label", { class: "choice" }, make("input", { type: "checkbox", checked: chosen.has(name),
      onchange: event => {
      if (event.target.checked) {
        chosen.add(name);
      } else {
        chosen.delete(name);
      }
      words.textContent = [...chosen].join(", ") || "Выберите людей";
      onchange([...chosen].join(", "));
    } }), make("span", { text })))));
}

function webhookFields(place, action) {
  const chosen = new Set(action.text.split(",").map(name => name.trim()).filter(Boolean));
  const names = pick("Адрес", [["", "Выберите адрес"]], action.target, value => {
    action.target = value;
  });
  const load = () => place.call("hooks", { path: place.path }).then(answer => {
    names.replaceChildren(...[["", answer.hooks.length ? "Выберите адрес" : "Адресов пока нет"], ...answer.hooks.map(hook => [hook.name,
      `${hook.name} (${hook.site})`])]
      .map(([value, text]) => make("option", { value, text })));
    names.value = action.target;
  }).catch(error => toast(problemText(error)));
  load();
  return [make("div", { class: "date-pair" }, names, button("Адреса…", () => place.hooks(load), { class: "quiet small" })),
    place.table ? make("details", {}, make("summary", { text: "Какие колонки уйдут" }), make("div", { class: "choice-list" },
      place.table.columns
      .filter(column => !column.isDeleted && column.type !== "button").map(column => make("label", { class: "choice" },
        make("input", { type: "checkbox", checked: !chosen.size || chosen.has(column.name), onchange: event => {
          if (!chosen.size) {
            place.table.columns.filter(entry => !entry.isDeleted && entry.type !== "button").forEach(entry => chosen.add(entry.name));
          }
          chosen[event.target.checked ? "add" : "delete"](column.name);
          action.text = [...chosen].join(", ");
        } }), make("span", { text: column.name }))))) : null,
    place.table ? button("Показать, что уйдёт", async event => {
      const holder = event.currentTarget.nextElementSibling;
      try {
        const answer = await place.call("hook_preview", { path: place.path, name: place.table.name, columns: action.text });
        const body = JSON.stringify(JSON.parse(answer.body), null, 1);
        holder.textContent = `POST ${answer.site || ""}\n${answer.headers.join("\n")}\n\n${body}`;
        holder.hidden = false;
      } catch (error) {
        toast(problemText(error));
      }
    }, { class: "quiet small", icon: "eye" }) : null, make("pre", { class: "hook-preview", hidden: true })];
}

function openFields(place, action) {
  const words = typed("Что открыть", action.text, value => {
    action.text = flat(value);
  }, { placeholder: "https://… или [[Страница.md]]" });
  return make("div", { class: "date-pair" }, words, button("Страница…", async () => {
    const page = await place.pickPage("Какую страницу открыть?");
    if (page) {
      words.value = `[[${relativePath(place.path, page.path)}]]`;
      action.text = words.value;
    }
  }, { class: "quiet small" }));
}

function insertFields(action) {
  const known = readPlace(action.text);
  const write = () => {
    action.text = `${known.where}: ${known.text.replace(/\r?\n/g, "\\n")}`;
  };
  return [pick("Куда вставить", PLACES, known.where, value => {
    known.where = value;
    write();
  }), typed("Текст", known.text.replace(/\\n/g, "\n"), value => {
    known.text = value;
    write();
  }, { rows: 3, placeholder: "- [ ] задача" })];
}

// The columns with an address of mail are offered, any address may be typed.
function letterFields(place, action) {
  const known = readLetter({ target: action.target || "", text: action.text || "" });
  const letter = { to: known.to.join(", "), copy: known.copy.join(", "), reply: known.reply, subject: known.subject, words: known.words };
  const write = (name, value) => {
    letter[name] = name === "words" ? value.replace(/\|/g, "/").replace(/\r?\n/g, "\\n") : flat(value);
    action.target = [letter.to, letter.copy && `copy ${letter.copy}`, letter.reply && `reply ${letter.reply}`].filter(Boolean).join(" ");
    action.text = letter.subject || letter.words ? `${letter.subject} // ${letter.words}` : "";
  };
  const column = (place.table?.columns || []).find(entry => entry.type === "email" && !entry.isDeleted);
  const part = (label, name, placeholder, more = {}) => make("label", { class: "letter-part" }, make("small", { text: label }), typed(label, name === "words" ? letter.words.replace(/\\n/g, "\n") : letter[name],
    value => write(name, value), { placeholder, ...more }));
  return [part("Кому", "to", column ? `{${column.name}}` : "anna@example.com"), part("Копия", "copy", "Можно не заполнять"),
    part("Куда отвечать", "reply", "Можно не заполнять"), part("Тема", "subject", "{Название} готово"),
    part("Слова письма", "words", "Здравствуйте! …", { rows: 4 })];
}

const wordsField = (label, action, placeholder) => typed(label, action.text, value => {
  action.text = flat(value);
}, { placeholder });

function fieldsOf(place, action, redraw) {
  const pickTable = value => {
    Object.assign(action, { target: value, text: "", where: action.kind === "edit" ? "" : undefined });
    redraw();
  };
  if (["add", "edit"].includes(action.kind) && !action.target) {
    action.target = (place.table || place.tables()[0])?.name || "";
  }
  const table = tableOf(place, action.target);
  const people = [...state.people.map(person => [person.name, person.name]), ...state.groups.map(group => [group.name,
    `${group.name} (группа)`]), ...(place.table?.columns || []).filter(column => column.type === "person")
    .map(column => [`{${column.name}}`, `Кто в колонке «${column.name}»`])];
  return { set: () => changesField(place.table, action), add: () => [tableField(place, action, pickTable), table ? changesField(table,
    action)
    : wordsField("Значения", action, "Имя={Имя}, Дата=today")],
  edit: () => [tableField(place, action, pickTable), whereField(table, action), table ? changesField(table, action) : wordsField("Значения",
    action, "Статус=Готово")],
  notify: () => [peopleField("Кому", people, action.target, value => {
    action.target = value;
  }), wordsField("Текст", action, "{Название} готово")],
  ticket: () => [pick("Вид записи", TICKET_KINDS, action.target || "task", value => {
    action.target = value;
  }), wordsField("Заголовок записи", action, "{Название}")],
  chat: () => wordsField("Что написать в чат студии", action, "{Название} готово"), mail: () => letterFields(place, action),
  webhook: () => webhookFields(place, action), open: () => openFields(place, action), insert: () => insertFields(action),
  ask: () => wordsField("Вопрос", action, "Точно закрыть?"), archive: () => null, confetti: () => null }[action.kind]();
}

export function kindsFor({ table, isButton }) {
  return Object.entries(ACTION_KINDS).filter(([kind]) => (table || !["set", "archive"].includes(kind)) && (isButton
    || !SCREEN_KINDS.includes(kind))
    && (kind !== "insert" || !table));
}

// text: "let … do …". read() gives it back.
export function actionList(place, text) {
  let values = [];
  let actions = [];
  try {
    ({ values, actions } = text ? parseRule(`when any ${text}`) : { values, actions });
  } catch (error) {
    toast(error.message);
  }
  const kinds = kindsFor(place);
  if (!actions.length) {
    actions.push({ kind: kinds[0][0], target: "", text: "" });
  }
  const steps = cardList(actions, { name: "Действие", least: 1, addLabel: "Ещё действие", add: () => ({ kind: kinds[0][0], target: "",
    text: "" }),
    draw: (action, redraw) => [pick("Действие", kinds, action.kind, value => {
      Object.assign(action, { kind: value, target: "", text: "", where: undefined });
      redraw();
    }), fieldsOf(place, action, redraw)].flat() });
  const known = cardList(values, { name: "Значение", addLabel: "Своё значение", add: () => ({ name: "", text: "" }),
    draw: value => make("div", { class: "test-line" }, typed("Имя значения", value.name, words => {
      value.name = flat(words).replace(/[{}=]/g, "");
    }, { placeholder: "итог" }), make("span", { class: "test-value" }, typed("Формула", value.text, words => {
      value.text = flat(words);
    }, { placeholder: "prop(\"Цена\") * 2" }))) });
  const element = make("div", { class: "form-lines" }, steps.element, make("small", { class: "soft",
    text: "В словах можно {Колонка}, {= формула}, {today}, {me}" }), make("details", { open: values.length > 0 }, make("summary",
      { text: "Свои значения" }), known.element));
  const fullOnly = action => action.text.trim() || ["add", "archive", "confetti", "webhook"].includes(action.kind);
  return { element, read: () => [...values.filter(value => value.name && value.text).map(value => `let ${value.name} = ${value.text}`),
    ...actions.filter(fullOnly).map(action => {
      if (["notify", "webhook"].includes(action.kind) && !action.target) {
        throw new Error(action.kind === "notify" ? "Выберите, кому сообщить" : "Выберите адрес для отправки");
      }
      return writeAction({ ...action, target: action.kind === "ticket" ? action.target || "task" : action.target,
        text: action.kind === "insert" ? action.text : flat(action.text) });
    })].join(" "), hasActions: () => actions.some(fullOnly) };
}

