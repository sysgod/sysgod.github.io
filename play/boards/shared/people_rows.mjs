// A scheme of people out of rows (CSV, Excel) and back. The person says which column is what; a new file brings a known scheme up to date.
import { cellField, newKey, withoutKeys } from "./cells.mjs";
import { crewOf, fieldsOf, MOST_PEOPLE, USUAL_FIELDS } from "./widget_people.mjs";

// What a column may be, with the titles that are recognised by themselves.
export const COLUMN_KINDS = {
  text: { label: "Имя", known: /^(имя|фио|сотрудник|человек|name|full name|employee)/i },
  boss: { label: "Начальник", known: /^(начальник|руководител|менеджер|кому подчин|manager|reports to|boss|supervisor)/i },
  code: { label: "Номер", known: /^(номер|код|табельный|id$|employee id|code)/i },
  role: { label: USUAL_FIELDS.role, known: /^(должност|роль|title|role|position|job)/i },
  team: { label: USUAL_FIELDS.team, known: /^(отдел|команда|подразделение|team|department|group)/i },
  place: { label: USUAL_FIELDS.place, known: /^(место|город|офис|страна|location|office|city)/i },
  open: { label: "Открыта", known: /^(открыт|вакансия|open|vacan)/i },
  own: { label: "Своё поле", known: /^$/ },
  skip: { label: "Не брать", known: /^$/ },
};

const clean = value => String(value ?? "").replace(/\s+/g, " ").trim();
const same = value => clean(value).toLowerCase();
const isYes = value => /^(да|yes|true|1|\+|открыта|open)$/i.test(clean(value));

// A guess for every column; each kind but «своё поле» is given once.
export function guessColumns(titles) {
  const taken = new Set();
  return titles.map(title => {
    const [kind] = Object.entries(COLUMN_KINDS).find(([name, { known }]) => !taken.has(name) && known.test(clean(title)))
      || [clean(title) ? "own" : "skip"];
    if (!["own", "skip"].includes(kind)) {
      taken.add(kind);
    }
    return kind;
  });
}

function assertColumns(kinds) {
  if (!kinds.includes("text")) {
    throw new Error("Укажите колонку «Имя»");
  }
  const twice = kinds.find((kind, index) => !["own", "skip"].includes(kind) && kinds.indexOf(kind) !== index);
  if (twice) {
    throw new Error(`«${COLUMN_KINDS[twice].label}» выбрано в двух колонках`);
  }
}

// rows: with the titles first; kinds: one of COLUMN_KINDS for every column. object: the scheme to bring up to date, or null for a new one.
// Known people are found by the number, then by the name. Fields that are not in the file stay as they were.
export function peopleFromRows(object, rows, kinds, { removesMissing = false } = {}) {
  assertColumns(kinds);
  const [titles, ...body] = rows;
  const before = object || { type: "people" };
  const { people } = crewOf(before);
  const set = {};
  const own = new Map(fieldsOf(before).filter(field => field.isOwn).map(field => [same(field.title), field.name]));
  const places = kinds.map((kind, index) => {
    if (kind !== "own") {
      return kind;
    }
    const title = clean(titles[index]) || `Поле ${index + 1}`;
    if (!own.has(same(title))) {
      const key = newKey("f");
      own.set(same(title), key);
      Object.assign(set, { [cellField(key, "title")]: title, [cellField(key, "order")]: index });
    }
    return own.get(same(title));
  });
  const [byCode, byName] = [new Map(), new Map()];
  for (const person of people.values()) {
    byCode.set(same(person.code), person.key);
    byName.set(same(person.text), byName.get(same(person.text)) || person.key);
  }
  const seen = new Set();
  const list = body.map((row, index) => ({ index, ...Object.fromEntries(places.map((place, column) => [place, clean(row[column])])) }))
    .filter(entry => entry.text || entry.role || isYes(entry.open));
  if (!list.length) {
    throw new Error("В файле нет ни одного человека");
  }
  if (list.length + (removesMissing ? 0 : people.size) > MOST_PEOPLE * 2 || list.length > MOST_PEOPLE) {
    throw new Error(`На одной схеме не больше ${MOST_PEOPLE} человек, в файле ${list.length}`);
  }
  const report = { added: 0, changed: 0, removed: 0, lost: [] };
  const fresh = [].concat(newKey("p", list.length));
  list.forEach((entry, index) => {
    const known = (entry.code && byCode.get(same(entry.code))) || (entry.text && byName.get(same(entry.text)));
    entry.key = known && !seen.has(known) ? known : fresh[index];
    entry.isNew = entry.key === fresh[index];
    seen.add(entry.key);
    if (entry.code) {
      byCode.set(same(entry.code), entry.key);
    }
    // Of two people with one name the first answers to it, the other one is found by the number.
    if (entry.text && (!entry.isNew || !byName.has(same(entry.text)))) {
      byName.set(same(entry.text), entry.key);
    }
  });
  const hasBoss = kinds.includes("boss");
  for (const entry of list) {
    const old = people.get(entry.key) || {};
    const next = Object.fromEntries(places.filter(place => !["skip", "boss", "open"].includes(place)).map(place => [place, entry[place]
      || null]));
    if (kinds.includes("open") || (!entry.text && entry.isNew)) {
      next.open = isYes(entry.open) || (!entry.text && !kinds.includes("open")) ? 1 : null;
    }
    if (hasBoss) {
      const boss = entry.boss ? byCode.get(same(entry.boss)) || byName.get(same(entry.boss)) : null;
      if (entry.boss && !boss) {
        report.lost.push(entry.boss);
      }
      next.parent = boss && boss !== entry.key ? boss : null;
    }
    if (entry.isNew) {
      next.order = entry.index + (people.size ? 1000 : 0);
    }
    const changed = Object.entries(next).filter(([name, value]) => (old[name] ?? null) !== value);
    changed.forEach(([name, value]) => {
      if (value !== null || !entry.isNew) {
        set[cellField(entry.key, name)] = value;
      }
    });
    report[entry.isNew ? "added" : "changed"] += entry.isNew || changed.length ? 1 : 0;
  }
  if (removesMissing) {
    const gone = [...people.values()].filter(person => !seen.has(person.key));
    const goneKeys = gone.map(person => person.key);
    report.removed = gone.length;
    // People of somebody who is gone and who are not in the file with another boss go to the nearest boss who stays.
    for (const person of people.values()) {
      if (seen.has(person.key) && goneKeys.includes(set[cellField(person.key, "parent")] ?? person.parent)) {
        let boss = person.parent;
        while (goneKeys.includes(boss)) {
          boss = people.get(boss)?.parent;
        }
        set[cellField(person.key, "parent")] = boss || null;
      }
    }
    Object.assign(set, withoutKeys(before, goneKeys));
  }
  report.lost = [...new Set(report.lost)];
  return { set, report };
}

// Everybody as rows, in the order of the scheme, ready for CSV or Excel and for the way back.
export function peopleToRows(object) {
  const { people, tops } = crewOf(object);
  const fields = fieldsOf(object);
  const names = new Map();
  people.forEach(person => names.set(same(person.text), (names.get(same(person.text)) || 0) + 1));
  // A boss whose name is not the only one is written by the number.
  const nameOf = boss => (boss ? (names.get(same(boss.text)) > 1 || !clean(boss.text) ? boss.code || clean(boss.text) : clean(boss.text))
    : "");
  const rows = [];
  const write = person => {
    rows.push([clean(person.code), clean(person.text), ...fields.map(field => clean(person[field.name])), nameOf(people.get(person.parent)),
      person.open ? "да" : ""]);
    person.children.forEach(write);
  };
  tops.forEach(write);
  return [["Номер", "Имя", ...fields.map(field => field.title), "Начальник", "Открыта"], ...rows];
}

export const reportWords = ({ added, changed, removed, lost }) => [`добавлено ${added}`, changed ? `обновлено ${changed}` : "",
  removed ? `убрано ${removed}` : "", lost.length ? `не найдены начальники: ${lost.slice(0, 5).join(", ")}`
    : ""].filter(Boolean).join(", ");
