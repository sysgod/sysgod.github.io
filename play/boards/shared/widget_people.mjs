// Who answers to whom: cards of people, the order finds itself. Every person is cells of the object: `cell.p….text` the name, `role`,
// `team`, `place`, `code` (a number in the company), `parent`, `order`, `open` (a place nobody has yet), `folded` and fields of one's
// own `f…`. Two people may write in two cards, or in two fields of one card, at the same moment.
import { byPlace, cellField, cellsOf, newKey, paintField, paintOf, placeBetween, withoutKeys } from "./cells.mjs";
import { borderOf, fillColor, lettersOn, strongColor } from "./colors.mjs";
import { PALETTE } from "./names.mjs";
import { circle, roundedBox } from "./shapes.mjs";
import { measureText, wrapClamped } from "./text.mjs";

const CARD = 208;
const FACE = 17;
const GAP = 22;
const DROP = 46;
const EDGE = 24;
const INDENT = 26;
const LINE = 17;
const FOLD = 10;
const MOST_ASIDE = 3;
export const MOST_PEOPLE = 400;
export const USUAL_FIELDS = { role: "Должность", team: "Отдел", place: "Место" };
// What may be hidden: `cell.f….hidden`, the usual fields have keys of the same kind.
const FIELD_KEYS = { role: "frole", team: "fteam", place: "fplace" };
const BRANCHES = ["blue", "orange", "green", "violet", "pink", "teal", "red", "yellow"];

const words = value => String(value ?? "").trim();
const isPerson = key => key[0] === "p";

// The fields of a card in their order: { name (of the cell), key, title, isHidden, isOwn }.
export function fieldsOf(object) {
  const cells = cellsOf(object);
  const own = [...cells].filter(([key, cell]) => key[0] === "f" && cell.title !== undefined)
    .map(([key, cell]) => ({ name: key, key, title: words(cell.title) || "Поле", isHidden: !!cell.hidden, isOwn: true, order: cell.order }))
    .sort(byPlace);
  return [...Object.entries(USUAL_FIELDS).map(([name, title]) => ({ name, key: FIELD_KEYS[name], title,
    isHidden: !!cells.get(FIELD_KEYS[name])?.hidden, isOwn: false })), ...own];
}

// Everybody by the key, each with `children`; `tops` have nobody above. A circle of bosses is opened at the first of them.
export function crewOf(object) {
  const people = new Map([...cellsOf(object)].filter(([key]) => isPerson(key)).map(([key, cell]) => [key, { key, ...cell, children: [] }]));
  const isUnder = (key, above) => {
    const seen = new Set();
    for (let step = key; step && !seen.has(step); step = people.get(step)?.parent) {
      if (step === above) {
        return true;
      }
      seen.add(step);
    }
    return false;
  };
  const tops = [];
  for (const person of [...people.values()].sort(byPlace)) {
    const boss = people.get(person.parent);
    if (boss && boss !== person && !isInCircle(people, person.key, isUnder)) {
      boss.children.push(person);
    } else {
      tops.push(person);
    }
  }
  return { people, tops };
}

// Two people who made each other the boss at the same moment: the one with the smallest key stands on top.
function isInCircle(people, key, isUnder) {
  if (!isUnder(people.get(key).parent, key)) {
    return false;
  }
  const circleKeys = [];
  for (let step = key; !circleKeys.includes(step); step = people.get(step).parent) {
    circleKeys.push(step);
  }
  return key === circleKeys.sort()[0];
}

export const peopleBelow = person => person.children.flatMap(child => [child, ...peopleBelow(child)]);

// ---------------------------------------------------------------- the filter

// "" everybody, "open" places nobody has yet, "team=Арт" one value of a field, anything else: these letters in any field.
export function matches(person, filter) {
  const wanted = words(filter).toLowerCase();
  if (!wanted) {
    return true;
  }
  if (wanted === "open") {
    return !!person.open;
  }
  const [, name, value] = wanted.match(/^([a-z0-9]{1,12})=(.*)$/) || [];
  return name ? words(person[name]).toLowerCase() === value
    : Object.entries(person).some(([field, text]) => ["text", "role", "team", "place", "code"].includes(field) || field[0] === "f"
      ? words(text).toLowerCase().includes(wanted) : false);
}

// ---------------------------------------------------------------- where everybody stands

const linesFor = (person, fields) => fields.filter(field => !field.isHidden && words(person[field.name]))
  .map(field => ({ field, text: field.isOwn ? `${field.title}: ${words(person[field.name])}` : words(person[field.name]) }));

// Many people without people of their own stand in a column under the boss, so the scheme does not grow endlessly wide.
const isColumn = person => !person.folded && person.children.length > MOST_ASIDE
  && person.children.every(child => !child.children.length);

export function layoutPeople(object) {
  const { people, tops } = crewOf(object);
  const fields = fieldsOf(object);
  const top = object.y + EDGE;
  const all = [...people.values()];
  all.forEach(person => {
    person.lines = linesFor(person, fields);
    person.name = words(person.text) || (person.open ? "Вакансия" : "");
  });
  const height = 40 + LINE * Math.max(0, ...all.map(person => person.lines.length)) + (all.some(person => person.lines.length) ? 8 : 6);
  const shown = [];
  const wide = person => {
    const children = person.folded ? [] : person.children;
    person.wide = isColumn(person) ? CARD + INDENT : Math.max(CARD, children.reduce((sum, child) => sum + wide(child) + GAP, -GAP));
    return person.wide;
  };
  const put = (person, left, level, branch) => {
    const isAside = isColumn(person);
    const children = person.folded ? [] : person.children;
    Object.assign(person, { level, branch, height, width: CARD, isAside, y: top + level * (height + DROP),
      x: Math.round(isAside ? left : left + (person.wide - CARD) / 2) });
    shown.push(person);
    let next = left;
    children.forEach((child, index) => {
      const own = person.level === 0 && tops.length === 1 ? index : branch;
      if (isAside) {
        Object.assign(child, { level: level + 1, branch: own, height, width: CARD, x: left + INDENT, isStacked: true,
          y: person.y + (height + DROP) + index * (height + 14) });
        shown.push(child);
      } else {
        put(child, next, level + 1, own);
        next += child.wide + GAP;
      }
    });
  };
  let left = object.x + EDGE;
  tops.forEach((person, index) => {
    wide(person);
    put(person, left, 0, tops.length === 1 ? -1 : index);
    left += person.wide + GAP * 2;
  });
  const right = Math.max(object.x + EDGE + CARD, ...shown.map(person => person.x + CARD));
  const bottom = Math.max(top + height, ...shown.map(person => person.y + height + (person.children.length && person.folded ? 12 : 0)));
  const spots = shown.map(person => ({ kind: "person", key: person.key, field: cellField(person.key, "text"), x: person.x, y: person.y,
    width: CARD, height, text: words(person.text), size: 15, bold: true, align: "left", person }));
  const folds = shown.filter(person => person.children.length).map(person => ({ kind: "fold", key: person.key,
    x: foldX(person) - FOLD - 6, y: person.y + height - 6, width: FOLD * 2 + 12, height: FOLD * 2 + 8 }));
  return { width: right - object.x + EDGE, height: bottom - object.y + EDGE, spots: [...spots, ...folds], shown, fields, tops, people,
    rootX: (shown[0]?.x ?? object.x + EDGE) - object.x, rootY: EDGE, isAnchored: true };
}

const foldX = person => (person.isAside && !person.folded ? person.x + INDENT / 2 : person.x + CARD / 2);

// ---------------------------------------------------------------- the picture

function colorsOf(object, shown) {
  const how = object.peopleColors || "branch";
  const teams = [...new Set(shown.map(person => words(person.team)).filter(Boolean))].sort();
  return person => paintOf(object, person.key) || (how === "none" ? "" : how === "team"
    ? (words(person.team) ? BRANCHES[teams.indexOf(words(person.team)) % BRANCHES.length] : "gray")
    : person.branch < 0 ? "gray" : BRANCHES[person.branch % BRANCHES.length]);
}

const initials = name => name.split(/\s+/).slice(0, 2).map(part => part[0] || "").join("").toUpperCase();

function cardParts(person, { object, theme, color, isFaint }) {
  const ground = object.cardColor ? fillColor(object.cardColor) : theme.card;
  const ink = object.cardColor ? lettersOn(ground) : theme.ink;
  const muted = object.cardColor ? ink : theme.muted;
  const strong = color ? PALETTE[color]?.strong || color : theme.muted;
  const edge = object.stroke === "none" ? "" : object.strokeColor ? strongColor(object.strokeColor, theme) : person.open ? strong
    : object.cardColor ? borderOf(object.cardColor) : theme.sheetLine;
  const opacity = isFaint ? 0.22 : 1;
  const { x, y, width, height } = person;
  const parts = [{ path: roundedBox(x, y, width, height, 9), fill: ground, stroke: edge, strokeWidth: person.open ? 2 : 1.5, opacity,
    dash: person.open ? "dash" : "" },
  { path: circle(x + 14 + FACE, y + 12 + FACE, FACE), fill: person.open ? "" : strong, stroke: strong, strokeWidth: 2, opacity,
    dash: person.open ? "dash" : "" },
  { lines: [{ text: person.open ? "+" : initials(person.name) || "?", x: x + 14 + FACE, y: y + 17 + FACE }], size: person.open ? 20 : 13,
    bold: true, color: person.open ? ink : lettersOn(strong), anchor: "middle", opacity }];
  const left = x + 14 + FACE * 2 + 10;
  const room = x + width - 10 - left;
  parts.push({ lines: [{ text: wrapClamped(person.name || "Без имени", room, 15, 1, true)[0], x: left, y: y + 27 }], size: 15, bold: true,
    color: person.name ? ink : muted, anchor: "start", opacity });
  person.lines.forEach((line, index) => parts.push({ lines: [{ text: wrapClamped(line.text, room, 13, 1)[0], x: left,
    y: y + 27 + LINE * (index + 1) }], size: 13, color: index || !words(person.role) ? muted : ink, anchor: "start", opacity }));
  return parts;
}

export function drawPeople(object, { theme }, { shown, width, height }) {
  const parts = object.color ? [{ path: roundedBox(object.x, object.y, width, height, 14), fill: fillColor(object.color) }] : [];
  if (!shown.length) {
    return [...parts, { lines: [{ text: "Пока никого: добавьте человека или файл CSV", x: object.x + width / 2, y: object.y + 46 }],
      size: 14,
      color: theme.muted, anchor: "middle" }];
  }
  const colorOf = colorsOf(object, shown);
  const lines = [];
  const cards = [];
  for (const person of shown) {
    const color = colorOf(person);
    const strong = color ? PALETTE[color]?.strong || color : theme.muted;
    const isFaint = !matches(person, object.peopleFilter);
    cards.push(...cardParts(person, { object, theme, color, isFaint }));
    if (!person.children.length) {
      continue;
    }
    const [x, y] = [foldX(person), person.y + person.height];
    for (const child of person.folded ? [] : person.children) {
      const shade = colorOf(child);
      const stroke = shade ? PALETTE[shade]?.strong || shade : theme.muted;
      const path = child.isStacked ? `M${x} ${y}V${child.y + child.height / 2}H${child.x}`
        : `M${x} ${y}V${y + DROP / 2}H${child.x + child.width / 2}V${child.y}`;
      lines.push({ path, stroke, strokeWidth: 2, round: true });
    }
    const count = String(peopleBelow(person).length);
    const box = Math.max(FOLD * 2, measureText(count, 11, true) + 12);
    cards.push(person.folded ? { path: roundedBox(x - box / 2, y - 2, box, FOLD * 2, 100), fill: strong }
      : { path: circle(x, y, 5), fill: theme.card, stroke: strong, strokeWidth: 1.5 });
    if (person.folded) {
      cards.push({ lines: [{ text: count, x, y: y + 12 }], size: 11, bold: true, color: lettersOn(strong), anchor: "middle" });
    }
  }
  return [...parts, ...lines, ...cards];
}

export function describePeople(object) {
  const { tops, people } = crewOf(object);
  const fields = fieldsOf(object);
  const write = depth => person => [`${"  ".repeat(depth)}${depth ? "- " : ""}${[words(person.text)
    || (person.open ? "Открытая должность" : "Без имени"), ...fields.map(field => words(person[field.name]) && (field.isOwn
    ? `${field.title}: ${words(person[field.name])}` : words(person[field.name])))].filter(Boolean).join(", ")}`,
  ...person.children.flatMap(write(depth + 1))];
  return [`людей ${people.size}, открытых должностей ${[...people.values()].filter(person => person.open).length}`,
    ...tops.flatMap(write(0))];
}

// ---------------------------------------------------------------- changes

export const crewmate = (object, key) => crewOf(object).people.get(key) || null;
const lastOrder = list => placeBetween(list[list.length - 1]?.order, undefined);

// more = { role, team, place, open, f… }; without a boss the person stands on top.
export function addPerson(object, boss = "", name = "", more = {}) {
  const { people, tops } = crewOf(object);
  const key = newKey("p");
  const above = people.get(boss);
  const given = Object.entries({ ...more, text: name, order: lastOrder(above ? above.children : tops), ...(above ? { parent: boss }
    : {}) });
  return { key, set: { ...(above?.folded ? { [cellField(boss, "folded")]: null } : {}),
    ...Object.fromEntries(given.filter(([, value]) => value !== undefined && value !== null && value !== false)
      .map(([field, value]) => [cellField(key, field), value === true ? 1 : value])) } };
}

export function addMate(object, key, name = "", more = {}) {
  return addPerson(object, crewmate(object, key)?.parent || "", name, more);
}

// "" as the boss: to the top.
export function movePerson(object, key, boss) {
  const { people, tops } = crewOf(object);
  const person = people.get(key);
  const above = people.get(boss);
  if (!person || (boss && !above) || key === boss || peopleBelow(person).some(entry => entry.key === boss)) {
    return {};
  }
  return { [cellField(key, "parent")]: boss || null,
    [cellField(key, "order")]: lastOrder((above ? above.children : tops).filter(entry => entry.key !== key)) };
}

// Who is gone leaves the people to the boss above.
export function removePerson(object, key) {
  const person = crewmate(object, key);
  return person ? { ...withoutKeys(object, [key]), ...Object.fromEntries(person.children.map(child => [cellField(child.key, "parent"),
    person.parent || null])) } : {};
}

export const addField = (object, title) => {
  const key = newKey("f");
  return { key, set: { [cellField(key, "title")]: title,
    [cellField(key, "order")]: lastOrder(fieldsOf(object).filter(field => field.isOwn)) } };
};
export const showField = (field, isShown) => ({ [cellField(field.key, "hidden")]: isShown ? null : 1 });

export function removeField(object, key) {
  return Object.fromEntries(Object.keys(object).filter(name => name.startsWith("cell.") && name.split(".").slice(1).includes(key))
    .map(name => [name, null]));
}

export const paintPerson = (key, color) => ({ [paintField(key)]: color || null });
export const PEOPLE_DEFAULTS = { width: CARD + EDGE * 2, height: 100 };
