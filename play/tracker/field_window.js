// The windows of own fields: a window that redraws itself while it is filled, the editor of one field, the choice of a link.
import { debounce, html, icon, raw } from "tracker/base";
import { api, attempt, state } from "tracker/api";
import { option } from "tracker/dialogs";
import { checkedIf, COUNTED, NUMBERS, TYPE_WORDS } from "tracker/field_look";
import { TINTS } from "tracker/kinds_look";

// draw(values) -> html; read(form, values) -> values; actions {name(values, dataset)} for buttons data-win; save(values) -> anything but
// null closes the window.
export function openForm({ title, button = "Сохранить", start, draw, read, actions = {}, save, ready = () => {} }) {
  return new Promise(resolve => {
    let values = start;
    let result = null;
    const window_ = Object.assign(document.createElement("dialog"), { className: "dialog wide" });
    const form = () => window_.querySelector("form");
    const render = () => {
      const top = window_.scrollTop;
      window_.innerHTML = html`<form method="dialog"><header><h2>${title}</h2><button type="button" class="icon ghost" data-close aria-label="Закрыть">${icon("close")}</button></header>
        ${draw(values)}${save ? html`<footer><button type="button" class="ghost" data-close>Отмена</button><button class="primary">${button}</button></footer>` : ""}</form>`.text;
      window_.scrollTop = top;
      ready(window_, picked => {
        result = picked;
        window_.close();
      });
    };
    window_.addEventListener("click", async event => {
      const pressed = event.target.closest("[data-win], [data-close]");
      if (pressed?.dataset.close !== undefined) {
        window_.close();
      } else if (pressed) {
        values = read(form(), values);
        await actions[pressed.dataset.win](values, pressed.dataset);
        render();
      }
    });
    window_.addEventListener("change", event => {
      if (event.target.matches("[data-redraw]")) {
        values = read(form(), values);
        render();
      }
    });
    window_.addEventListener("submit", async event => {
      event.preventDefault();
      values = read(form(), values);
      result = await attempt(async () => await save(values) ?? true);
      if (result !== null) {
        window_.close();
      }
    });
    window_.addEventListener("close", () => {
      window_.remove();
      resolve(result);
    });
    document.body.append(window_);
    render();
    window_.showModal();
    window_.querySelector("input:not([type=hidden]), textarea, select")?.focus();
  });
}

export const moved = (list, index, step) => {
  const target = index + step;
  if (target >= 0 && target < list.length) {
    list.splice(target, 0, ...list.splice(index, 1));
  }
};
export const tintOptions = chosen => Object.entries(TINTS).map(([tint, words]) => option(tint, words, chosen));
export const pick = (title, name, options, chosen, isRedrawn = false) =>
  html`<label class="fieldline"><span>${title}</span><select name="${name}" ${isRedrawn ? raw("data-redraw") : ""}>${
  options.map(([key, words]) => option(key, words, chosen))}</select></label>`;
export const typed = (title, name, value, more = "") => html`<label class="fieldline"><span>${title}</span><input name="${name}" value="${value ?? ""}" autocomplete="off" ${raw(more)}></label>`;
export const tick = (title, name, value, more = "") => html`<label class="flag"><input type="checkbox" name="${name}" ${checkedIf(value)} ${raw(more)}> ${title}</label>`;

const TO_WORDS = { item: "запись", project: "проект", goal: "цель", portfolio: "портфель", group: "группу", person: "человека",
  row: "строку справочника" };
const TAKES = { item: ["Статус", "Кому", "Срок", "Приоритет", "Проект"], project: ["Название"], goal: ["Название"], portfolio: ["Название"],
  group: ["Название"], person: ["Название"], row: [] };

function optionRows({ options }) {
  return html`<fieldset class="fieldline"><legend>Варианты</legend>${options.map((entry,
    index) => html`<div class="fld-option"><input name="option" value="${entry.title}" aria-label="Вариант ${index + 1}"
    autocomplete="off"><select name="color" aria-label="Цвет варианта">${tintOptions(entry.color)}</select><label class="flag"><input type="checkbox" name="on" value="${index}" ${checkedIf(entry.isOn)}> в выборе</label>
    <button type="button" class="ghost small" data-win="up" data-index="${index}" aria-label="Выше">↑</button><button type="button" class="ghost small" data-win="drop" data-index="${index}"
    aria-label="Убрать вариант">✕</button></div>`)}<button type="button" class="ghost" data-win="add">+ Вариант</button><small>Снятая отметка убирает вариант из выбора, но он остаётся там, где уже стоит.</small></fieldset>`;
}

function kindLines(values, { fields, tables }) {
  const lines = [];
  if (["select", "multi"].includes(values.type)) {
    lines.push(optionRows(values));
  }
  if ([...NUMBERS, "formula"].includes(values.type)) {
    lines.push(html`<div class="two">${typed("Знаков после запятой", "digits", values.digits,
      "type=\"number\" min=\"0\" max=\"6\" placeholder=\"сколько есть\"")}${typed("Подпись после числа", "unit", values.unit,
      "maxlength=\"12\" placeholder=\"км, ур.\"")}</div>`);
  }
  if (values.type === "money") {
    lines.push(pick("Валюта", "currency", ["$", "€", "₽", "₸", "£"].map(sign => [sign, sign]), values.currency || "$"));
  }
  if (values.type === "text") {
    lines.push(tick("С оформлением: жирный, списки, ссылки", "rich", values.rich));
  }
  if (values.type === "date") {
    lines.push(pick("Что записывать", "form", [["day", "день"], ["time", "день и час"], ["period", "промежуток: с какого по какой"]],
      values.form || "day"));
  }
  if (values.type === "formula") {
    lines.push(html`<label class="fieldline"><span>Формула</span><input name="formula" value="${values.formula ||
      ""}" required autocomplete="off"><small>Поля в скобках: [Цена] * 2. Дни: [Срок] − сегодня(),
      [Начало] + 5. Подзадачи: сумма(подзадачи; [Цена]). Связи: среднее([Клиенты]; [Скидка]). Ещё [Оценка], [Потрачено], [Создано], [Закрыто].</small></label>`);
  }
  if (values.type === "reference") {
    lines.push(pick("Ведёт на", "to", Object.entries(TO_WORDS), values.to || "item", true));
    if (values.to === "row") {
      lines.push(tables.length ? pick("Справочник", "table", tables.map(table => [table.id, table.title]),
        values.table) : html`<p class="late">Справочников пока нет: заведи в разделе «Справочники».</p>`);
    }
    lines.push(tick("Можно несколько связей", "many", values.many));
  }
  if (values.type === "lookup") {
    const links = fields.filter(field => field.type === "reference");
    const via = links.find(field => field.name === values.via) || links[0];
    const takes = via?.to === "row" ? ["Название", ...(tables.find(table => table.id === via.table)?.names || [])] : via ?
      [...TAKES[via.to], ...fields.filter(field => !COUNTED.includes(field.type)
      && field.type !== "reference").map(field => field.name)] : [];
    lines.push(via ? html`${pick("Из какой связи", "via", links.map(field => [field.name, field.name]), via.name,
      true)}${pick("Что показать", "take", takes.map(name => [name, name]), values.take)}`
      : html`<p class="late">Сначала нужно поле вида «Связь».</p>`);
  }
  if (values.type === "id") {
    lines.push(typed("Приставка", "prefix", values.prefix, "required maxlength=\"8\" placeholder=\"UI\""));
  }
  if (values.type === "timer") {
    lines.push(pick("Состояние", "state", [["", "то, в котором запись сейчас"], ...Object.entries(state.start.vocabulary.labels),
      ...(state.start.kinds || []).flatMap(kind => kind.states.map(entry =>
      [entry.id, `${kind.title}: ${entry.title}`]))], values.state));
  }
  return lines;
}

const unfold = field => ({ ...field, options: (field.options ||
  []).map(title => ({ title, color: field.colors?.[title] || "", isOn: !field.off?.includes(title) })),
  lock: field.lock ? (field.lock.people ? "people" : "manage") : "", lock_people: field.lock?.people || [] });

function readField(form, values) {
  const data = new FormData(form);
  const text = name => (data.has(name) ? String(data.get(name)).trim() : undefined);
  const on = new Set(data.getAll("on").map(Number));
  const colors = data.getAll("color");
  const kept = Object.fromEntries(["name", "type", "note", "digits", "unit", "currency", "form", "formula", "to", "table", "via", "take",
    "prefix", "state", "lock"].map(name => [name, text(name) ?? values[name]]));
  const flags = Object.fromEntries(["rich", "many", "notify"].map(name => [name, form.elements[name] ? data.has(name) : values[name]]));
  return { ...values, ...kept, ...flags, lock_people: form.elements.lock_people ? data.getAll("lock_people") : values.lock_people,
    options: form.elements.option ? data.getAll("option").map((title,
      index) => ({ title: title.trim(), color: colors[index], isOn: on.has(index) })) : values.options };
}

function fold({ options, lock, lock_people: people, digits, table, ...values }) {
  const used = options.filter(entry => entry.title);
  return { ...values, options: used.map(entry => entry.title),
    colors: Object.fromEntries(used.filter(entry => entry.color).map(entry => [entry.title, entry.color])),
    off: used.filter(entry => !entry.isOn).map(entry => entry.title),
      ...(digits === "" || digits === undefined ? {} : { digits: Number(digits) }), ...(table ? { table: Number(table) } : {}),
    lock: lock === "people" ? { people } : lock ? { level: "manage" } : null };
}

// types = which kinds are offered; hasRules = this field lives in a project: news and who changes the values.
export async function fieldWindow({ title, field = { name: "", type: "text", options: [] }, fields = [], types = Object.keys(TYPE_WORDS),
  hasRules = false, save }) {
  const tables = types.includes("reference") ? await api("tables").then(answer => Promise.all(answer.tables.map(async table => ({ ...table,
    names: (await api("table", { id: table.id, limit: 1 })).table.fields.map(entry => entry.name) })))).catch(() => []) : [];
  return openForm({ title, start: unfold(field), read: readField,
    draw: values => html`${typed("Название", "name", values.name, "required maxlength=\"40\"")}${pick("Вид", "type",
      types.map(type => [type, TYPE_WORDS[type]]), values.type, true)}${kindLines(values, { fields, tables })}
      ${typed("Пояснение: что сюда писать", "note", values.note, "maxlength=\"500\"")}${hasRules ?
        html`${tick("Сообщать тем, кто следит за записью, когда поле изменилось", "notify", values.notify)}
      ${COUNTED.includes(values.type) ? "" : pick("Кто меняет значения", "lock",
        [["", "все, кто меняет записи"], ["manage", "только ведущие проекта"], ["people", "ведущие и названные люди"]], values.lock, true)}
      ${values.lock === "people" ? html`<fieldset class="fieldline checks"><legend>Кому ещё можно</legend>${state.start.people.filter(person => person.active && person.role !== "guest").map(person =>
        html`<label class="flag"><input type="checkbox" name="lock_people" value="${person.id}" ${checkedIf(values.lock_people.includes(person.id))}> ${person.name}</label>`)}</fieldset>` : ""}` : ""}`,
    actions: { add: values => values.options.push({ title: "", color: "", isOn: true }),
      drop: (values, { index }) => values.options.splice(Number(index), 1),
      up: (values, { index }) => moved(values.options, Number(index), -1) },
    save: values => save(fold(values)) });
}

// Gives the number of what was chosen, or null.
export function pickTarget(field) {
  const find = text => api("ref_find", { to: field.to, text, ...(field.table ? { table: field.table } : {}) }).then(({ found }) =>
    found).catch(() => []);
  return openForm({ title: field.name, start: {}, read: (_, values) => values,
    draw: () => html`<label class="fieldline"><span>Найти</span><input name="word" type="search" autocomplete="off"
    placeholder="слово или номер"></label><div class="fld-found" role="listbox"></div>`, ready(window_, finish) {
    const place = window_.querySelector(".fld-found");
    const show = async () => {
      const found = await find(window_.querySelector("[name=word]")?.value || "");
      place.innerHTML = found.length ? found.map(entry => html`<button type="button" class="ghost" data-target="${entry.id}">${entry.title}</button>`.text).join("") : "<p class=\"muted\">Ничего не нашлось</p>";
    };
    window_.querySelector("[name=word]").addEventListener("input", debounce(show, 250));
    window_.querySelector("form").addEventListener("submit", event => {
      event.preventDefault();
      event.stopPropagation();
      place.querySelector("[data-target]")?.click();
    });
    place.addEventListener("click", event => {
      const chosen = event.target.closest("[data-target]");
      if (chosen) {
        finish(chosen.dataset.target);
      }
    });
    show();
  } });
}
