// Hands of the scheme of people: a person under a person, drag to another boss, the form of a card, fields, looks, a file in and out.
import { cellField } from "./shared/cells.mjs";
import { COLUMN_KINDS, guessColumns, peopleFromRows, peopleToRows, reportWords } from "./shared/people_rows.mjs";
import { addField, addMate, addPerson, crewmate, crewOf, fieldsOf, movePerson, paintPerson, peopleBelow, removeField,
  showField } from "./shared/widget_people.mjs";
import { foldNode } from "./shared/widget_mind.mjs";
import { toCsv } from "./shared/widget_table.mjs";
import { layoutOf } from "./shared/widgets.mjs";
import { colorRow, title } from "./look_menus.mjs";
import { colorMenu } from "./properties_widgets.mjs";
import { sheetsOf } from "./extras_sheets.mjs";
import { element, field, formDialog, pickFiles, saveFile, toast } from "./dom.mjs";
import { icon } from "./icons.mjs";

const PLUS_AWAY = 26;
const NEAR = 60;
const FILES = ".csv,.tsv,.xlsx";
const COLOURS = { branch: "По веткам", team: "По отделам", none: "Без цвета" };
const words = value => String(value ?? "").trim();
const nameOf = person => words(person.text) || words(person.role) || "Без имени";

// ---------------------------------------------------------------- the card of a person

function personForm(tools, id, key) {
  const object = tools.store.objects.get(id);
  const person = object && crewmate(object, key);
  if (!person) {
    return;
  }
  const { people } = crewOf(object);
  const below = new Set([key, ...peopleBelow(person).map(entry => entry.key)]);
  const bosses = [...people.values()].filter(entry => !below.has(entry.key))
    .sort((first, second) => nameOf(first).localeCompare(nameOf(second)));
  const input = (name, label) => field(label, element("input", { name, maxlength: 200, value: words(person[name]) }));
  formDialog(words(person.text) || "Человек на схеме", [
    input("text", "Имя"),
    ...fieldsOf(object).map(entry => input(entry.name, entry.title)),
    input("code", "Номер в компании"),
    field("Начальник", element("select", { name: "parent" }, element("option", { value: "" }, "Никого, стоит сверху"),
      bosses.map(entry => element("option", { value: entry.key, selected: entry.key === person.parent }, nameOf(entry))))),
    element("label", { class: "check" }, element("input", { type: "checkbox", name: "open", checked: !!person.open }),
      "Открытая должность"),
  ], "Сохранить", ({ parent, open, ...given }) => {
    const now = tools.store.objects.get(id) || object;
    // Only what was changed here goes out: another person may be writing in the same card.
    const set = Object.fromEntries(Object.entries(given).filter(([name, value]) => value.trim() !== words(person[name]))
      .map(([name, value]) => [cellField(key, name), value.trim() || null]));
    if (!!open !== !!person.open) {
      set[cellField(key, "open")] = open ? 1 : null;
    }
    tools.editInside(now, { ...set, ...(parent !== (person.parent || "") ? movePerson(now, key, parent) : {}) });
  });
}

// ---------------------------------------------------------------- a file with people

function columnsForm(tools, file, rows, object) {
  const guessed = guessColumns(rows[0]);
  const example = index => rows.slice(1).map(row => words(row[index])).find(Boolean) || "пусто";
  const selects = rows[0].map((heading, index) => element("label", { class: "columnpick" },
    element("span", {}, element("b", {}, words(heading) || `Колонка ${index + 1}`), element("small", {}, example(index))),
    element("select", { "data-column": index, "aria-label": `Что в колонке «${words(heading) || index + 1}»` },
      Object.entries(COLUMN_KINDS).map(([kind, { label }]) => element("option", { value: kind, selected: kind === guessed[index] },
        label)))));
  const removes = element("input", { type: "checkbox", name: "removes" });
  formDialog(object ? "Обновить схему из файла" : "Схема подчинения из файла", [
    element("p", {}, `«${file.name}», строк: ${rows.length - 1}. Что лежит в колонках:`),
    element("div", { class: "columnpicks" }, selects),
    object ? element("label", { class: "check" }, removes, "Убрать со схемы тех, кого нет в файле") : null,
  ], object ? "Обновить" : "Построить схему", () => {
    const kinds = selects.map(label => label.querySelector("select").value);
    const now = object && tools.store.objects.get(object.id);
    const { set, report } = peopleFromRows(now || null, rows, kinds, { removesMissing: removes.checked });
    if (now) {
      tools.editInside(now, set);
    } else {
      tools.addWidget("people", set);
    }
    toast(`Схема: ${reportWords(report)}`, { isBad: report.lost.length > 0 });
  });
}

export async function openPeopleFile(tools, object = null) {
  const [file] = await pickFiles(FILES);
  if (!file) {
    return;
  }
  try {
    const sheet = (await sheetsOf(file)).find(entry => entry.rows.length > 1);
    if (!sheet) {
      throw new Error("нужна строка заголовков и хотя бы один человек");
    }
    columnsForm(tools, file, sheet.rows, object);
  } catch (error) {
    toast(`«${file.name}» не прочитался: ${error.message}`, { isBad: true });
  }
}

// ---------------------------------------------------------------- the panels

function lookPanel(bar, id) {
  const { tools, screen } = bar;
  const { theme } = screen.view;
  return ({ refresh }) => {
    const object = tools.store.objects.get(id);
    if (!object) {
      return [];
    }
    const change = set => {
      tools.editInside(tools.store.objects.get(id), set);
      refresh();
    };
    const colors = (name, label, given, isStrong) => [title(label), colorRow(object[given], { isStrong, theme, canBeNone: true, name,
      run: color => change({ [given]: color || null }) })];
    return [
      title("Цвет людей"),
      element("div", { class: "scopes" }, Object.entries(COLOURS).map(([how, label]) => element("button", { type: "button", class: "chip",
        "data-colours": how, "aria-pressed": String((object.peopleColors || "branch") === how),
        onclick: () => change({ peopleColors: how === "branch" ? null : how }) }, label))),
      ...colors("card", "Карточки", "cardColor"), ...colors("edge", "Граница карточек", "strokeColor", true),
      ...colors("ground", "Фон схемы", "color"),
    ];
  };
}

function filterPanel(bar, id) {
  const { tools } = bar;
  return ({ refresh }) => {
    const object = tools.store.objects.get(id);
    if (!object) {
      return [];
    }
    const filter = object.peopleFilter || "";
    const people = [...crewOf(object).people.values()];
    const choose = value => {
      tools.editInside(tools.store.objects.get(id), { peopleFilter: value && value !== filter ? value : null });
      refresh();
    };
    const chip = (value, label) => element("button", { type: "button", class: "chip", "data-filter": value,
      "aria-pressed": String(filter === value), onclick: () => choose(value) }, label);
    const valuesOf = name => [...new Set(people.map(person => words(person[name])).filter(Boolean))].sort().slice(0, 30);
    const search = element("input", { type: "search", value: /=|^open$/.test(filter) ? "" : filter, placeholder: "Имя, должность, место",
      "aria-label": "Показать, где есть слова", onchange: () => choose(search.value.trim().slice(0, 100)) });
    return [
      title("Выделить на схеме"),
      element("div", { class: "scopes" }, chip("", "Все"), people.some(person => person.open) ? chip("open", "Открытые должности") : null),
      search,
      ...fieldsOf(object).filter(entry => entry.name !== "role").flatMap(entry => {
        const values = valuesOf(entry.name);
        return values.length ? [title(entry.title), element("div", { class: "scopes" }, values.map(value => chip(`${entry.name}=${value}`,
          value)))] : [];
      }),
    ];
  };
}

function fieldsPanel(bar, id) {
  const { tools } = bar;
  return ({ refresh }) => {
    const object = tools.store.objects.get(id);
    if (!object) {
      return [];
    }
    const change = set => {
      tools.editInside(tools.store.objects.get(id), set);
      refresh();
    };
    const name = element("input", { maxlength: 60, placeholder: "Новое поле, например «Стаж»", "aria-label": "Название нового поля" });
    const add = () => name.value.trim() && change(addField(tools.store.objects.get(id), name.value.trim()).set);
    return [
      title("Поля на карточках"),
      ...fieldsOf(object).map(entry => element("div", { class: "fieldrow" },
        element("label", { class: "check" }, element("input", { type: "checkbox", checked: !entry.isHidden, "data-field": entry.title,
          onchange: event => change(showField(entry, event.target.checked)) }), entry.title),
        entry.isOwn ? element("button", { type: "button", class: "tool", title: `Убрать поле «${entry.title}»`,
          "aria-label": `Убрать поле «${entry.title}»`, onclick: () => change(removeField(tools.store.objects.get(id), entry.key)) },
        icon("trash", 16)) : null)),
      element("form", { class: "fieldrow", onsubmit: event => {
        event.preventDefault();
        add();
      } }, name, element("button", { type: "submit", class: "tool", title: "Добавить поле", "aria-label": "Добавить поле",
        "data-action": "add_field" }, icon("plus", 18))),
    ];
  };
}

// ---------------------------------------------------------------- the bar, the pointer, the keyboard

const add = (tools, object, made) => tools.addAndType(object, made, "person");

function buttons(bar, object, spot) {
  const { tools, screen } = bar;
  const person = spot?.kind === "person" ? spot.person : null;
  const edit = set => tools.editInside(object, set);
  return [
    person ? colorMenu(bar, "", [{ name: "person", label: "Человек", run: color => edit(paintPerson(person.key, color)) }]) : null,
    bar.button("child", person ? "Подчинённый (Tab)" : "Новый человек сверху", () => add(tools, object, addPerson(object, person?.key))),
    person ? bar.button("brother", "Коллега рядом (Enter)", () => add(tools, object, addMate(object, person.key))) : null,
    bar.button("vacancy", person ? "Открытая должность под этим человеком" : "Открытая должность", () => {
      const { key, set } = addPerson(object, person?.key, "", { open: true, role: "Должность" });
      edit(set);
      tools.choosePart(object.id, { kind: "person", key });
      personForm(tools, object.id, key);
    }),
    person ? bar.button("edit", "Карточка: имя, должность, отдел, начальник", () => personForm(tools, object.id, person.key)) : null,
    person?.children.length ? bar.button(person.folded ? "plus" : "minus", person.folded ? "Развернуть" : "Свернуть",
      () => edit(foldNode(object, person.key)), { "data-action": "fold" }) : null,
    bar.panelButton("crewfields", "Поля на карточках", () => fieldsPanel(bar, object.id)),
    bar.panelButton("crewfilter", "Выделить людей", () => filterPanel(bar, object.id)),
    bar.panelButton("crewlook", "Вид схемы", () => lookPanel(bar, object.id)),
    bar.menuButton("export", "Файл CSV: обновить и скачать", () => [
      { name: "people_in", icon: "import", label: "Обновить из CSV или Excel", run: () => openPeopleFile(tools, object) },
      { name: "people_out", icon: "export", label: "Скачать CSV", run: () => saveFile(`${screen.store.board.title}, люди.csv`,
        new Blob([toCsv(peopleToRows(object))], { type: "text/csv" })) }]),
  ];
}

const spotUnder = (tools, object, [x, y], kind) => layoutOf(object, tools.store.objects).spots.find(spot => spot.kind === kind
  && x >= spot.x && x <= spot.x + spot.width && y >= spot.y && y <= spot.y + spot.height);

function begin(tools, object, start) {
  const spot = !spotUnder(tools, object, start.world, "fold") && spotUnder(tools, object, start.world, "person");
  if (!spot || !tools.selection.has(object.id) || !tools.store.canEdit) {
    return null;
  }
  const gone = new Set([spot.key, ...peopleBelow(spot.person).map(person => person.key)]);
  const others = layoutOf(object, tools.store.objects).spots.filter(entry => entry.kind === "person" && !gone.has(entry.key));
  let boss = null;
  return {
    move: ({ world }) => {
      const [x, y] = world;
      const away = entry => Math.hypot(Math.max(entry.x - x, 0, x - entry.x - entry.width), Math.max(entry.y - y, 0,
        y - entry.y - entry.height));
      const near = others.filter(entry => away(entry) < NEAR).sort((first, second) => away(first) - away(second))[0];
      boss = near && near.key !== spot.person.parent ? near : null;
      tools.dropMark = { ghost: { ...spot, x: spot.x + x - start.world[0], y: spot.y + y - start.world[1] },
        line: boss ? { x: boss.x, y: boss.y + boss.height, width: boss.width, height: 4 } : null };
      tools.view.invalidate();
    },
    finish: () => {
      tools.dropMark = null;
      if (boss) {
        tools.editInside(object, movePerson(object, spot.key, boss.key));
      } else {
        tools.emit("hint", { text: "Чтобы сменить начальника, положите человека на другую карточку" });
      }
      tools.choosePart(object.id, spot);
      tools.view.invalidate();
    },
    click: point => tools.tap(point, start),
    cancel: () => {
      tools.dropMark = null;
      tools.view.invalidate();
    },
  };
}

function key(tools, event, object) {
  const spot = tools.partSpot;
  if (spot?.kind !== "person" || !tools.store.canEdit || object.locked || event.ctrlKey || event.metaKey) {
    return null;
  }
  const made = { Tab: () => addPerson(object, spot.key), Enter: () => addMate(object, spot.key) }[event.code];
  return made ? () => add(tools, object, made()) : null;
}

export const starterPeople = () => {
  let object = { type: "people" };
  const take = ({ key: made, set }) => {
    object = Object.fromEntries(Object.entries({ ...object, ...set }).filter(([, value]) => value !== null));
    return made;
  };
  const boss = take(addPerson(object, "", "Имя", { role: "Директор" }));
  ["Арт", "Код", "Рост"].forEach(team => take(addPerson(object, boss, "Имя", { role: "Ведущий", team })));
  const { type: _, ...set } = object;
  return { set, typeAt: "person" };
};

export const peopleHands = {
  buttons, begin, key,
  starter: starterPeople,
  cursor: (tools, object, world) => (spotUnder(tools, object, world, "fold") ? "pointer" : "move"),
  pluses(tools, object) {
    const spot = tools.partSpot;
    return spot?.kind === "person" && tools.view.camera.zoom > 0.35 && !(spot.person.folded && spot.person.children.length)
      ? [{ x: spot.x + spot.width / 2, y: spot.y + spot.height, shiftY: PLUS_AWAY, label: "Подчинённый",
        run: () => add(tools, object, addPerson(object, spot.key)) }] : [];
  },
};
