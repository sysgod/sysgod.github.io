// Own fields on the card of a record: every kind of field with its control, links to other things, private fields, what is counted.
import { html, icon, markdown } from "tracker/base";
import { attempt, canEdit, personName, state } from "tracker/api";
import { act, cardNow, change, line, redrawCard } from "tracker/card";
import { ask, option, peopleOptions } from "tracker/dialogs";
import { askLine, checkedIf, NUMBERS, optionsFor, valueView, valueWords } from "tracker/field_look";
import { fieldsFor, ownKinds } from "tracker/kinds_look";
import { pickTarget } from "tracker/field_window";
import { myFields, myValues, saveMine } from "tracker/my_fields";

const note = field => field.note ? html`<small class="fld-note">${field.note}</small>` : "";
const titled = field => html`${field.name}${NUMBERS.includes(field.type) ? { money: `, ${field.currency || "$"}`,
  percent: ", %" }[field.type] || (field.unit ? `, ${field.unit}` : "") : ""}${
  field.lock ? icon("lock", 13) : ""}`;
const box = (field, control, wide = false) => html`<div class="cardfield ${wide ?
  "wide" : ""}"><span>${titled(field)}</span>${control}${note(field)}</div>`;

const placeOf = { item: id => `#/item/${id}`, project: id => `#/project/${encodeURIComponent(id)}/overview`,
  goal: id => `#/goals?goal=${id}`, portfolio: id => `#/portfolio?id=${id}`,
  group: id => `#/team/${encodeURIComponent(id)}`, person: id => `#/all/list?assignee=${encodeURIComponent(id)}`,
    row: id => `#/row/${id}` };

function linkLines(field, links) {
  return html`<span class="fld-links">${links.map(link => html`<span class="fld-link"><a href="${placeOf[link.kind](link.id)}">${link.title}</a>${canEdit()
    ? html`<button type="button" class="fld-off" data-ref-off="${field.name}" data-id="${link.id}" aria-label="Убрать связь: ${link.title}">✕</button>` : ""}</span>`)}
    ${canEdit() ? html`<button type="button" class="ghost small" data-ref-add="${field.name}">${links.length &&
      !field.many ? "Другая связь" : "+ Связь"}</button>` : ""}</span>`;
}

function dateControl(field, value) {
  if (field.form === "period") {
    const [from = "", to = ""] = String(value).split("..");
    return html`<span class="fld-period"><input type="date" data-period="${field.name}" value="${from}" aria-label="${field.name}: с"><input type="date" data-period="${field.name}"
      value="${to}" aria-label="${field.name}: по"></span>`;
  }
  return field.form === "time" ? html`<input type="datetime-local" data-custom="${field.name}" value="${value.replace(" ",
    "T")}">` : html`<input type="date" data-custom="${field.name}" value="${value}">`;
}

function fieldLine(item, field) {
  const value = (item.custom || {})[field.name] ?? "";
  if (["formula", "lookup", "id", "timer"].includes(field.type)) {
    return line(titled(field), html`<output title="${field.formula || field.note || ""}">${valueWords(field, item.formulas?.[field.name]) ||
      "–"}</output>`);
  }
  if (field.type === "reference") {
    return box(field, linkLines(field, item.links?.[field.name] || []), true);
  }
  if (field.type === "select") {
    return html`<label class="cardfield"><span>${titled(field)}</span><select data-custom="${field.name}" data-tint="${field.colors?.[value] || ""}">${[option("", "–", value),
      ...optionsFor(field, value).map(name => option(name, name, value))]}</select>${note(field)}</label>`;
  }
  if (field.type === "multi") {
    return box(field, html`<span class="checks">${optionsFor(field,
      value).map(name => html`<label class="flag fld-chip" data-tint="${field.colors?.[name] || ""}"><input type="checkbox"
      data-custom-multi="${field.name}" value="${name}" ${checkedIf((value || []).includes(name))}> ${name}</label>`)}</span>`);
  }
  if (field.type === "people") {
    return box(field, html`<span class="fld-links">${(value ||
      []).map(person => html`<span class="fld-link">${personName(person)}<button type="button" class="fld-off" data-people-off="${field.name}"
      data-id="${person}" aria-label="Убрать: ${personName(person)}">✕</button></span>`)}<select data-people-add="${field.name}" aria-label="${field.name}: добавить человека">${peopleOptions("", "+ Человек")}</select></span>`);
  }
  if (field.type === "text" && field.rich) {
    return box(field, html`${value ? html`<div class="text">${markdown(value)}</div>` : ""}<button type="button" class="ghost small" data-text-edit="${field.name}">${value ? "Изменить" : "Написать"}</button>`, true);
  }
  const control = { person: () => html`<select data-custom="${field.name}">${peopleOptions(value, "–")}</select>`,
    flag: () => html`<input type="checkbox" data-custom="${field.name}" ${checkedIf(value)}>`,
    date: () => dateControl(field, value), link: () => /^https?:/.test(value) ?
      html`<span class="linkline"><input data-custom="${field.name}" value="${value}"><a href="${value}" target="_blank"
      rel="noopener noreferrer">открыть</a></span>` : html`<input data-custom="${field.name}" value="${value}" placeholder="https://">` }[field.type];
  return html`<label class="cardfield"><span>${titled(field)}</span>${control ?
    control() : html`<input type="${NUMBERS.includes(field.type) ? "number" : "text"}" step="any"
    data-custom="${field.name}" value="${value}">`}${note(field)}</label>`;
}

export const ownLines = item => fieldsFor(item).map(field => fieldLine(item, field));

// Which of the own types this record is; without own types there is no line.
export function kindLine(item) {
  const kinds = ownKinds().filter(kind => kind.base === item.type || kind.id === item.kind);
  return kinds.length ? line("Свой вид", html`<select data-set="kind">${[option("", "обычный", item.kind),
    ...kinds.map(kind => option(kind.id, kind.title, item.kind))]}</select>`) : "";
}

export function privateLines({ private: fields = [] }) {
  return fields.length ? html`<section><h3>${icon("lock", 15)} Личные поля</h3><p class="muted">Видят только названные люди. В поиск, правила и копии не попадают.</p><div class="fld-list">${fields.map(field =>
    html`<div class="fld-row"><span class="fld-name">${field.name}</span><span class="grow">${valueView(field, field.value) ||
      "–"}</span><button type="button" class="ghost small"
      data-private="${field.id}">Изменить</button></div>`)}</div></section>` : "";
}

export function mineLines({ item }) {
  const fields = item.assignee === state.start.me.person ? myFields() : [];
  return fields.length ? html`<section><h3>Мои поля</h3><p class="muted">Видишь только ты, в «Моих».</p><div class="fld-list">${fields.map(field => html`<div class="fld-row">
    <span class="fld-name">${field.name}</span><span class="grow">${valueView(field, myValues(item.code)[field.id]) ||
      "–"}</span><button type="button" class="ghost small" data-mine="${field.id}">Изменить</button></div>`)}</div></section>` : "";
}

export function linkedLines({ linked_from: items = [] }) {
  return items.length ? html`<section><h3>Сюда ведут связи</h3>${items.map(entry =>
    html`<div class="linkline"><a href="#/item/${entry.code}"><span class="code">${entry.code}</span> ${entry.title}</a>
    <span class="muted">${entry.field}</span></div>`)}</section>` : "";
}

// ------------------------------------------------------------ presses

const setOwn = (name, value) => change({ custom: { ...(cardNow().item.custom || {}), [name]: value } });
const fieldNamed = name => fieldsFor(cardNow().item).find(field => field.name === name);

async function askValue(field, value) {
  const given = await ask({ title: field.name, fields: [askLine(field, value, "value")] });
  return given ? given.value : undefined;
}

const PRESSES = {
  async refAdd(name) {
    const field = fieldNamed(name);
    const target = await pickTarget(field);
    if (target) {
      await act("ref_set", { field: name, add: [target] });
    }
  },
  refOff: (name, { id }) => act("ref_set", { field: name, remove: [id] }),
  peopleOff: (name, { id }) => setOwn(name, cardNow().item.custom[name].filter(person => person !== id)),
  async textEdit(name) {
    const text = await askValue(fieldNamed(name), cardNow().item.custom?.[name]);
    if (text !== undefined) {
      await setOwn(name, text);
    }
  },
  async private(id) {
    const field = cardNow().private.find(entry => entry.id === Number(id));
    const value = await askValue(field, field.value);
    if (value !== undefined) {
      await act("private_set", { id: field.id, value: { value } });
    }
  },
  async mine(id) {
    const field = myFields().find(entry => entry.id === Number(id));
    const { code } = cardNow().item;
    const value = await askValue(field, myValues(code)[field.id]);
    if (value !== undefined && await attempt(() => saveMine(field.id, code, value))) {
      redrawCard();
    }
  },
};

export function pressLine({ dataset }) {
  const name = Object.keys(PRESSES).find(entry => dataset[entry] !== undefined);
  if (name) {
    PRESSES[name](dataset[name], dataset);
  }
  return !!name;
}

export function changeLine(target) {
  const { dataset } = target;
  if (dataset.peopleAdd && target.value) {
    setOwn(dataset.peopleAdd, [...new Set([...(cardNow().item.custom?.[dataset.peopleAdd] || []), target.value])]);
  }
  if (dataset.period) {
    const [from, to] = [...target.parentElement.querySelectorAll("input")].map(input => input.value);
    if ((from && to) || (!from && !to)) {
      setOwn(dataset.period, from ? `${from}..${to}` : "");
    }
  }
  return !!(dataset.peopleAdd || dataset.period);
}
