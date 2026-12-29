// What can be done with rows of data on the page: a new row, values, order, copies, another table, cards on the board. A place is where the
// person works: the widget on the board or the whole screen (data_place.mjs); every action is one step for Ctrl+Z.
import { newKey } from "./shared/cells.mjs";
import { factsNow } from "./shared/draw_records.mjs";
import { freePlace } from "./shared/layout.mjs";
import { changeFor, createObject, topLayer } from "./shared/objects.mjs";
import { dataOf, lastPlace, newRecord, readSet, RECORD_LIMITS, setValue, textOfValue, valueOf, withoutCells } from "./shared/records.mjs";
import { copyRecords, copySet, makeRows, makeSet, mayBecomeRow, planOfWidget, rowsOfTable, rowsOfThings,
  START_FIELDS } from "./shared/records_make.mjs";
import { groupsOf, NO_VALUE, queryView, sortsOf, filtersOf } from "./shared/records_query.mjs";
import { toCsv } from "./shared/widget_table.mjs";
import { isGuest } from "./api.mjs";
import { sendRowsWindow } from "./tracker_watch.mjs";
import { confirmDialog, openMenu, saveFile, toast } from "./dom.mjs";

// { view, set, fields, shown, all, records, byId }: one object for one state of the rows, the view and the search.
export function readData(view, objects, search = "") {
  return queryView(view, objects, { search, ...factsNow() });
}
const dataById = (store, id, search) => readData(store.objects.get(id), store.objects, search);

export const mayWrite = store => store.canEdit;

const undoLast = (store, words) => {
  const step = store.undoSteps.at(-1);
  toast(words, { action: "Вернуть", onAction: () => store.undoOnly(step) });
};
export const countWords = (count, [one, few, many]) => `${count} ${count % 10 === 1 && count % 100 !== 11 ? one
  : [2, 3, 4].includes(count % 10) && ![12, 13, 14].includes(count % 100) ? few : many}`;
export const rowWords = count => countWords(count, ["строка", "строки", "строк"]);

function hasRoom(data, more) {
  const total = data.records.length + more;
  if (total > RECORD_LIMITS.rows) {
    toast(`В таблице не больше ${RECORD_LIMITS.rows} строк, сейчас ${data.records.length}. Начните новую таблицу`, { isBad: true });
    return false;
  }
  if (total >= RECORD_LIMITS.warnRows && data.records.length < RECORD_LIMITS.warnRows) {
    toast(`Строк уже ${total} из ${RECORD_LIMITS.rows}. Скоро понадобится новая таблица`);
  }
  return true;
}

// ---------------------------------------------------------------- values that stand behind a group, a column or a lane

// The value a row gets when it is put into this group; undefined when words of a group cannot be written back.
export function valueOfGroup(field, group, before = [], from = null) {
  const { key } = group;
  switch (field?.kind) {
    case "select": return key === "none" ? "" : key;
    case "multi": return key === "none" ? [] : [...new Set([...before.filter(option => option !== from?.key), key])];
    case "person": return key === "none" ? [] : [{ id: key.slice(2), name: group.title }];
    case "check": return key === "on";
    default: return undefined;
  }
}

export function setGroup(record, field, group, set, from = null) {
  if (!field || !group || group.key === from?.key) {
    return {};
  }
  const value = valueOfGroup(field, group, [].concat(valueOf(record, field, set) || []), from);
  return value === undefined ? {} : setValue(record, field, value);
}

// A new row must not vanish behind the filter: what the filter asks for in one plain condition is given to the row at once.
function valuesOfFilter(view, set, record) {
  const values = {};
  for (const filter of filtersOf(view)) {
    const field = readSet(set).byKey.get(filter.f);
    const [first] = String(filter.value ?? "").split("\n");
    if (!field || filter.grp || NO_VALUE.includes(filter.test) || !["any", "is"].includes(filter.test) || !first) {
      continue;
    }
    const value = { select: () => first, multi: () => [first], number: () => Number(first), date: () => first,
      text: () => first }[field.kind];
    if (value) {
      Object.assign(values, setValue(record, field, value()));
    }
  }
  return values;
}

// ---------------------------------------------------------------- rows

// Where the new row stands: after this one, else the last.
function placeAfter(records, after) {
  const index = records.findIndex(record => record.id === after);
  const here = records[index]?.rowAt;
  const next = records[index + 1]?.rowAt;
  return index < 0 ? lastPlace(records) : next === undefined ? here + 1 : (here + next) / 2;
}

export function addRow(store, id, { text = "", groups = [], after = "", under = "", values = {} } = {}) {
  const data = dataById(store, id);
  if (!mayWrite(store) || !data.set || !hasRoom(data, 1)) {
    return "";
  }
  const empty = newRecord(data.set.id, { text, rowAt: placeAfter(data.records, after || under), ...(under ? { under } : {}) });
  let record = { ...empty, ...valuesOfFilter(data.view, data.set, empty) };
  for (const { field, group } of groups) {
    record = { ...record, ...setGroup(record, field, group, data.set) };
  }
  const made = Object.fromEntries(Object.entries({ ...record, ...values }).filter(([, value]) => value !== null));
  store.add([made]);
  return made.id;
}

export function editRows(store, ids, setOf) {
  const changes = ids.map(id => store.objects.get(id)).filter(Boolean).map(record => ({ id: record.id, set: setOf(record) }));
  return store.edit(changes);
}

export function removeRows(store, id, ids) {
  const { records } = dataById(store, id);
  const all = new Set(ids);
  // Rows inside of the removed ones go with them; three steps of nesting need three rounds.
  for (let size = 0; size !== all.size;) {
    size = all.size;
    records.forEach(record => all.has(record.under) && all.add(record.id));
  }
  const run = () => {
    store.edit([...all].map(row => ({ id: row, set: { deleted: true } })));
    undoLast(store, `Убрано: ${rowWords(all.size)}`);
  };
  if (all.size > 20) {
    confirmDialog("Убрать строки?", `Будет убрано: ${rowWords(all.size)}. Они лягут в корзину доски, оттуда их можно вернуть.`, "Убрать",
      run);
  } else {
    run();
  }
}

export function copyRows(store, id, ids) {
  const data = dataById(store, id);
  const list = data.records.filter(record => ids.includes(record.id));
  if (!hasRoom(data, list.length)) {
    return [];
  }
  const copies = copyRecords(list, data.records);
  // The copies of rows that stand together stand right after them.
  const from = data.records.findIndex(record => record.id === list.at(-1).id);
  const here = data.records[from].rowAt ?? 0;
  const next = data.records[from + 1]?.rowAt ?? here + 1;
  store.add(copies.map((copy, index) => ({ ...copy, rowAt: here + (next - here) * (index + 1) / (copies.length + 1) })));
  return copies.map(copy => copy.id);
}

export const isSorted = view => sortsOf(view).length > 0;

// Moves rows before or after another one. With an order by a field a place by hand means nothing, so the person is told.
export function placeRows(store, id, ids, { target = "", isAfter = false, under, more = () => ({}), also = [] }) {
  const { view, records } = dataById(store, id);
  const rest = records.filter(record => !ids.includes(record.id));
  const index = rest.findIndex(record => record.id === target);
  const at = index < 0 ? rest.length : index + (isAfter ? 1 : 0);
  const [before, after] = [rest[at - 1]?.rowAt, rest[at]?.rowAt];
  const first = before === undefined ? (after ?? 0) - 1 : before;
  const last = after === undefined ? first + 2 : after;
  const isFixed = isSorted(view);
  const step = (last - first) / (ids.length + 1);
  store.edit([...also, ...ids.map((row, place) => ({ id: row, set: { ...(isFixed || !target ? {} : { rowAt: first + step * (place + 1) }),
    ...(under === undefined ? {} : { under: under || null }), ...more(store.objects.get(row), place) } }))]);
  if (isFixed && target) {
    toast("Порядок строк задан полем, место рукой не меняется", { action: "Убрать порядок", onAction: () => store.edit([{ id: view.id,
      set: withoutCells(view, ...sortsOf(view).map(sort => sort.key)) }]) });
  }
}

export function moveRows(store, id, ids, targetSet) {
  const data = dataById(store, id);
  const into = dataOf(targetSet, store.objects);
  const list = data.records.filter(record => ids.includes(record.id));
  if (!hasRoom(into, list.length)) {
    return;
  }
  const names = new Map(readSet(into.set).fields.map(field => [field.title.trim().toLowerCase(), field]));
  const rows = list.map(record => ({ name: record.text, body: record.body, color: record.color,
    values: Object.fromEntries(readSet(data.set).fields.filter(field => names.has(field.title.trim().toLowerCase())
      && !["formula", "updates", "files", "depends"].includes(field.kind)).map(field => {
      const value = valueOf(record, field, data.set);
      return [names.get(field.title.trim().toLowerCase()).key, field.kind === "date" ? value : field.kind === "link" && value ? value.url
        : typeof value === "number" ? String(value) : textOfValue(value, field, data.set)];
    }).filter(([, words]) => words)) }));
  const made = makeRows(into.set, into.records, rows, { today: factsNow().today, people: peopleIn(store) });
  store.edit([...made.changes, ...list.map(record => ({ id: record.id, set: { deleted: true } }))]);
  undoLast(store, `В «${into.set.text || "таблицу"}» перенесено: ${rowWords(list.length)}`);
}

export function peopleIn(store) {
  const people = new Map([[store.me.id, store.me.name]]);
  store.objects.forEach(object => object.author && people.set(object.author, object.authorName || object.author));
  return [...people].map(([id, name]) => ({ id, name }));
}

// Rows as cards on the board: the card and the row are one thing.
export function cardsOut(screen, ids, at = null) {
  const { store, tools, view } = screen;
  const known = new Map([...store.objects.values()].filter(object => object.type === "task" && object.record).map(card => [card.record,
    card]));
  const fresh = ids.filter(id => !known.has(id));
  const [left, top] = at || Object.values(freePlace(store.objects));
  const z = topLayer(store.objects.values());
  const columns = Math.max(1, Math.min(5, Math.ceil(Math.sqrt(fresh.length))));
  const homeOf = id => [...store.objects.values()].find(object => object.type === "dataview"
    && object.source === store.objects.get(id)?.source
    && object.home)?.home;
  const cards = fresh.map((record, index) => ({ ...createObject("task", { x: 0, y: 0 }), record, ...(store.linked?.get(record)
    ? { home: homeOf(record) } : {}), z: z + 1 + index,
    x: Math.round(left + (index % columns) * 320), y: Math.round(top + Math.floor(index / columns) * 170) }));
  store.add(cards);
  const chosen = [...cards.map(card => card.id), ...ids.map(id => known.get(id)?.id).filter(Boolean)];
  tools.select(chosen, { isAlone: true });
  if (!at) {
    view.flyTo(view.cameraFor({ x: left, y: top, width: columns * 320, height: Math.ceil(cards.length / columns) * 170 }, { margin: 80,
      largest: 1 }));
  }
  toast(cards.length ? "Карточка и строка это одно: правка видна в обоих местах" : "Карточка этой строки уже на доске");
  return cards;
}

// ---------------------------------------------------------------- a new table of data

export function mayAddView(store, more = 1) {
  const count = [...store.objects.values()].filter(object => object.type === "dataview").length;
  if (count + more > RECORD_LIMITS.dataviews) {
    toast(`На доске не больше ${RECORD_LIMITS.dataviews} таблиц данных. Уберите лишние или начните новую доску`, { isBad: true });
    return false;
  }
  if (count + more >= RECORD_LIMITS.dataviews * 0.9) {
    toast(`Таблиц данных на доске ${count + more} из ${RECORD_LIMITS.dataviews}`);
  }
  return true;
}


const LAYOUTS = {
  table: { title: "Таблица", fields: START_FIELDS, rows: ["", "", ""] },
  kanban: { title: "Канбан", fields: START_FIELDS, rows: [] },
  timeline: { title: "Лента", fields: START_FIELDS, rows: [] },
  matrix: { title: "Матрица", fields: [{ title: "Польза", kind: "select", options: [{ title: "Большая польза", color: "green" },
    { title: "Малая польза", color: "gray" }] }, { title: "Труд", kind: "select", options: [{ title: "Мало труда", color: "blue" },
    { title: "Много труда", color: "orange" }] }], look: ([use, work]) => ({ columnBy: work, laneBy: use }) },
  journey: { title: "Путь игрока", fields: [{ title: "Шаг", kind: "select", options: ["Реклама", "Установка", "Первый бой",
    "Возвращение"] },
    { title: "Полоса", kind: "select", options: ["Что делает", "Что думает", "Что мешает", "Идеи"] },
    { title: "Чувство", kind: "number", min: 1, max: 5 }], look: ([steps, lane, mood]) => ({ columnBy: steps, laneBy: lane, moodBy: mood }),
  stages: [["Узнал", ["Реклама", "Установка"]], ["Играет", ["Первый бой", "Возвращение"]]] },
  story: { title: "Карта историй", view: "journey", fields: [{ title: "Шаг", kind: "select", options: ["Зайти", "Выбрать", "Построить",
    "Похвастаться"] }, { title: "Выпуск", kind: "select", options: ["Выпуск 1", "Выпуск 2", "Потом"] },
  { title: "Состояние", kind: "select", options: START_FIELDS[0].options }, { title: "Кому", kind: "person" }],
  look: ([steps, release, state]) => ({ columnBy: steps, laneBy: release, colorBy: state }),
  stages: [["Начало", ["Зайти", "Выбрать"]], ["Дело", ["Построить", "Похвастаться"]]] },
};
export const DATA_STARTS = { table: "Таблица данных", kanban: "Канбан данных", timeline: "Лента данных", matrix: "Матрица",
  journey: "Путь игрока", story: "Карта историй" };

// The parts of a new widget: { view (its fields), objects (the set and the rows, without a place) }.
export function startData(kind, { title = "", things = [] } = {}) {
  const plan = LAYOUTS[kind];
  let set = makeSet({ title: title || plan.title, name: kind === "journey" || kind === "story" ? "Карточка" : "Название",
    fields: plan.fields });
  const byTitle = words => readSet(set).fields.flatMap(field => field.options).find(option => option.title === words);
  (plan.stages || []).forEach(([name, steps], index) => {
    const key = newKey("g");
    set = { ...set, [`cell.${key}.title`]: name, [`cell.${key}.color`]: ["blue", "violet"][index % 2],
      [`cell.${key}.order`]: index, ...Object.fromEntries(steps.map(words => [`cell.${byTitle(words).key}.stage`, key])) };
  });
  const facts = { today: factsNow().today };
  const made = things.length ? rowsOfThings(set, [], things, facts) : makeRows(set, [], (plan.rows || []).map(name => ({ name })), facts);
  return { view: { source: set.id, text: set.text, view: plan.view || kind, ...(plan.look?.(readSet(set).fields.map(field => field.key))
    || {}) },
    objects: [{ ...set, ...made.add }, ...made.records] };
}

export function newData(screen, kind, { things = [], at = null } = {}) {
  const { store } = screen;
  if (!store.canEdit) {
    return null;
  }
  const { view, objects } = startData(kind, { things });
  return putData(screen, view, objects, { at, gone: things });
}

// A new view with its set and rows in one step. gone: things of the board that became this data.
export function putData(screen, view, objects, { at = null, gone = [] } = {}) {
  const { store, tools } = screen;
  if (!mayAddView(store)) {
    return null;
  }
  const empty = createObject("dataview", { x: 0, y: 0 });
  const made = { ...empty, ...view, ...(objects.length > 12 ? { height: 640 } : {}) };
  const [x, y] = at || tools.freePoint("dataview", made);
  Object.assign(made, { x: Math.round(at ? x : x - made.width / 2), y: Math.round(at ? y : y - made.height / 2),
    z: topLayer(store.objects.values()) + 1 });
  store.edit([...objects.map(changeFor), changeFor(made), ...gone.map(thing => ({ id: thing.id, set: { deleted: true } }))]);
  tools.setTool("select");
  tools.select([made.id], { isAlone: true });
  tools.showWhole(made);
  return made;
}

// A table, a kanban or a time line of the board becomes data that every view can show; the old widget goes into the trash.
export function dataFromWidget(screen, object) {
  const { today } = factsNow();
  const plan = planOfWidget(object, today);
  const set = makeSet(plan);
  const made = makeRows(set, [], plan.rows, { today, people: peopleIn(screen.store) });
  const view = putData(screen, { source: set.id, text: plan.title, view: plan.view, ...(object.frame ? { frame: object.frame } : {}) },
    [{ ...set, ...made.add }, ...made.records], { at: [object.x, object.y], gone: [object] });
  if (view) {
    undoLast(screen.store, "Теперь это данные: поля, отбор и другие виды тех же строк");
  }
  return view;
}

// The same rows in one more window beside this one, looking another way.
export function anotherView(screen, id, kind) {
  const { store, tools } = screen;
  const view = store.objects.get(id);
  if (!mayAddView(store)) {
    return null;
  }
  const { id: _, author, authorName, created, frame, group, ...look } = view;
  const made = { ...createObject("dataview", { x: 0, y: 0 }), ...look, view: kind, x: view.x, y: view.y + view.height + 60,
    z: topLayer(store.objects.values()) + 1, formatState: undefined };
  store.add([Object.fromEntries(Object.entries(made).filter(([, value]) => value !== undefined))]);
  tools.select([made.id], { isAlone: true });
  tools.showWhole(made);
  toast("Это те же строки: правка видна в обоих видах");
  return made;
}

export function ownCopy(screen, id) {
  const { store, tools } = screen;
  const { view, set, records } = dataById(store, id);
  if (!mayAddView(store)) {
    return null;
  }
  const copy = copySet(set, records, `${view.text || set.text || "Таблица"}, копия`);
  const { id: _, author, authorName, created, ...look } = view;
  const made = { ...createObject("dataview", { x: 0, y: 0 }), ...look, source: copy.set.id, text: copy.set.text, x: view.x + view.width
    + 60,
    z: topLayer(store.objects.values()) + 1 };
  delete made.formatState;
  store.add([copy.set, ...copy.records, made]);
  tools.select([made.id], { isAlone: true });
  tools.showWhole(made);
  return made;
}

export function saveCsv(store, id, search = "") {
  const data = dataById(store, id, search);
  saveFile(`${data.view.text || "Таблица"}.csv`, new Blob([toCsv(rowsOfTable(data))], { type: "text/csv" }));
}

// Things from the board dropped into a view: each becomes a row, the thing itself goes, all in one step.
export function takeThings(store, id, things, { groups = [], target = "", isAfter = true, more = {} } = {}) {
  const data = dataById(store, id);
  const good = things.filter(mayBecomeRow);
  if (!good.length || !data.set || !hasRoom(data, good.length)) {
    return [];
  }
  const made = rowsOfThings(data.set, data.records, good, { today: factsNow().today, people: peopleIn(store) });
  const index = data.records.findIndex(record => record.id === target);
  const [before, after] = isAfter ? [data.records[index]?.rowAt, data.records[index + 1]?.rowAt]
    : [data.records[index - 1]?.rowAt, data.records[index]?.rowAt];
  const start = before ?? (after ?? 0) - 1;
  const end = after ?? start + 2;
  const set = { ...data.set, ...made.add };
  const rows = made.records.map((record, place) => {
    let row = { ...record, ...(index < 0 ? {} : { rowAt: start + (end - start) * (place + 1) / (made.records.length + 1) }) };
    groups.forEach(({ field, group }) => Object.assign(row, setGroup(row, field, group, set)));
    row = { ...row, ...more };
    return Object.fromEntries(Object.entries(row).filter(([, value]) => value !== null));
  });
  store.edit([...(Object.keys(made.add).length ? [{ id: set.id, set: made.add }] : []), ...rows.map(changeFor),
    ...good.map(thing => ({ id: thing.id, set: { deleted: true } }))]);
  undoLast(store, good.length === 1 ? "Теперь это строка таблицы" : `Стало строками: ${good.length}`);
  return rows.map(row => row.id);
}

// ---------------------------------------------------------------- the menu of chosen rows

export const groupChoices = (records, field, set) => groupsOf(records, field, set, { withEmpty: true });

export function rowMenu(place, anchor, ids, editField) {
  const { screen, store, id } = place;
  const { set } = dataById(store, id);
  const others = [...store.objects.values()].filter(object => object.type === "records" && object.id !== set.id).slice(0, 12);
  openMenu(anchor, [
    ids.length === 1 ? { name: "row_open", icon: "fit", label: "Открыть строку", run: () => place.openRow(ids[0]) } : null,
    ...(!place.canEdit ? [] : [
      { name: "row_change", icon: "edit", label: ids.length > 1 ? `Изменить поле у ${ids.length} строк` : "Изменить поле",
        run: () => openMenu(anchor, readSet(set).fields.filter(field => !["formula", "updates", "files"].includes(field.kind))
          .map(field => ({ name: `change_${field.key}`, label: field.title, run: () => editField(field) }))) },
      ids.length === 1 ? { name: "row_inside", icon: "plus", label: "Строка внутри", run: () => place.startRow({ under: ids[0] }) } : null,
      ids.some(row => store.objects.get(row)?.under) ? { name: "row_out", icon: "back", label: "Вынуть наверх",
        run: () => editRows(store, ids, () => ({ under: null })) } : null,
      ids.some(row => !store.objects.get(row)?.item) && !isGuest() ? { name: "row_tracker", icon: "taskcard", label: "Завести в трекере",
        run: () => sendRowsWindow(screen, set, ids) } : null,
      { name: "row_copy", icon: "copy", label: "Копировать", run: () => copyRows(store, id, ids) },
      { name: "row_cards", icon: "card", label: ids.length > 1 ? "Вынести карточками на доску" : "Вынести карточкой на доску",
        run: () => {
          place.leave();
          cardsOut(screen, ids);
        } },
      others.length ? { name: "row_move", icon: "next", label: "Перенести в другую таблицу", run: () => openMenu(anchor, others.map(other =>
        ({ name: `move_${other.id}`, label: other.text || "Таблица", run: () => moveRows(store, id, ids, other.id) }))) } : null,
      { name: "row_remove", icon: "trash", label: ids.length > 1 ? `Убрать строки: ${ids.length}` : "Убрать строку", isBad: true,
        run: () => removeRows(store, id, ids) }]),
  ]);
}
