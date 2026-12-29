// Own types of records: a line in «Поля и виды студии» and the window where states, colours, fields and people of a type are set.
import { changed } from "tracker/hooks";
import { html, icon, plural, toast } from "tracker/base";
import { api, label, personName, projectTitle, state, statusesOf, vocabulary } from "tracker/api";
import { ask, option } from "tracker/dialogs";
import { askLevels } from "tracker/access_kit";
import { fieldWindow, moved, openForm, pick, tintOptions, typed } from "tracker/field_window";
import { checkedIf } from "tracker/field_look";

const ICONS = { "": "как у основы", ticket: "билет", release: "выпуск", client: "клиент", flag: "флаг", star: "звезда", art: "картинка",
  form: "форма", goals: "цель", calendar: "календарь", comment: "разговор" };
const isMine = kind => ["owner", "edit"].includes(kind.level);

export const kindCard = kind => html`<div class="fld-row" data-kind-row="${kind.id}"><span class="fld-name">${icon(kind.icon || kind.base,
  16)} ${kind.title}</span><span class="grow">${kind.states.map(entry =>
    html`<span class="status s-${entry.means}" data-tint="${entry.color}" title="Обычный статус: ${label(entry.means)}">${entry.title}</span>`)}
    <span class="muted">${[kind.fields.length ? plural(kind.fields.length, "своё поле", "своих поля", "своих полей") : "",
      kind.use_by === "named" ? "только названные люди" : "", `завёл ${personName(kind.owner)}`,
      kind.default_in.length ? `обычный в: ${kind.default_in.map(projectTitle).join(", ")}` : ""].filter(Boolean).join(" · ")}</span></span>
  <span class="fld-buttons"><a class="ghost small" href="#/all/list?kind=${encodeURIComponent(kind.id)}">Записи</a>${isMine(kind) ?
    html`<button type="button" class="ghost small" data-act="own-kind-edit" data-id="${kind.id}">Изменить</button>` : ""}
  ${kind.level === "owner" ? html`<button type="button" class="ghost small" data-act="own-kind-people" data-id="${kind.id}">Кто пользуется</button><button type="button" class="ghost small" data-act="own-kind-remove"
    data-id="${kind.id}">Убрать</button>` : ""}</span></div>`;

const START = { title: "", icon: "", base: "task", states: [{ title: "Новое", means: "new", color: "" },
  { title: "Делается", means: "in_work", color: "blue" }, { title: "Готово", means: "done", color: "green" },
  { title: "Отменено", means: "rejected", color: "gray" }], fields: [], hidden: [] };

function readKind(form, values) {
  const data = new FormData(form);
  const [titles, colors, means] = ["state_title", "state_color", "state_means"].map(name => data.getAll(name));
  return { ...values, title: data.get("title").trim(), icon: data.get("icon"), base: data.get("base") ?? values.base,
    hidden: data.getAll("hidden"),
    states: titles.map((title, index) => ({ ...values.states[index], title: title.trim(), color: colors[index], means: means[index] })) };
}

function drawKind(values) {
  const means = statusesOf(values.base).filter(status => status !== "duplicate").map(status => [status, label(status)]);
  const names = [...new Set(state.start.projects.flatMap(project => project.custom_fields.map(field => field.name)))].sort();
  return html`<div class="two">${typed("Название", "title", values.title, "required maxlength=\"40\"")}${pick("Значок", "icon",
    Object.entries(ICONS), values.icon)}</div>
    ${values.id ? "" : pick("На чём стоит", "base", Object.entries(vocabulary().types), values.base, true)}
    <fieldset class="fieldline"><legend>Состояния по порядку</legend>${values.states.map((entry,
      index) => html`<div class="fld-option"><input name="state_title" value="${entry.title}" required aria-label="Состояние ${index + 1}"
      autocomplete="off"><select name="state_color" aria-label="Цвет">${tintOptions(entry.color)}</select><select name="state_means" aria-label="Что оно значит">${means.map(([status, words]) =>
      option(status, `значит «${words}»`, entry.means))}</select><button type="button" class="ghost small" data-win="up" data-index="${index}" aria-label="Выше">↑</button><button type="button" class="ghost small"
      data-win="drop" data-index="${index}" aria-label="Убрать состояние">✕</button></div>`)}<button type="button" class="ghost" data-win="add">+ Состояние</button>
      <small>«Готово» и «Не будем» закрывают запись, остальные оставляют открытой.</small></fieldset>
    <fieldset class="fieldline"><legend>Поля этого вида</legend>${values.fields.map((field,
      index) => html`<div class="fld-row"><span class="fld-name">${field.name}</span><span class="grow"></span>
      <button type="button" class="ghost small" data-win="field" data-index="${index}">Изменить</button><button type="button" class="ghost small" data-win="unfield" data-index="${index}">Убрать</button></div>`)}
      <button type="button" class="ghost" data-win="field">+ Поле</button></fieldset>
    ${names.length ? html`<details class="askmore"><summary>Какие поля проекта не показывать</summary><fieldset class="fieldline checks">${names.map(name => html`<label class="flag"><input type="checkbox" name="hidden"
      value="${name}" ${checkedIf(values.hidden.includes(name))}> ${name}</label>`)}</fieldset></details>` : ""}`;
}

async function kindWindow(kind) {
  const made = await openForm({ title: kind ? `Вид «${kind.title}»` : "Новый вид записи", start: structuredClone(kind || START),
    draw: drawKind, read: readKind, actions: {
    add: values => values.states.push({ title: "", color: "", means: "new" }),
      drop: (values, { index }) => values.states.splice(Number(index), 1),
        up: (values, { index }) => moved(values.states, Number(index), -1),
    unfield: (values, { index }) => values.fields.splice(Number(index), 1),
    field: (values, { index }) => fieldWindow({ title: "Поле вида", ...(index === undefined ? {} : { field: values.fields[index] }),
      fields: values.fields, async save(definition) {
      values.fields.splice(index === undefined ? values.fields.length : Number(index), 1, definition);
    } }),
  }, save: ({ id, title, icon: mark, base, states, fields, hidden }) => api("kind_save",
    { ...(id ? { id } : {}), title, icon: mark, base, states, fields, hidden }) });
  if (made) {
    toast("Вид записи сохранён");
  }
  changed();
}

const kindIn = (extra, id) => extra.kinds.find(kind => kind.id === id);
const saved = kind => ({ id: kind.id, title: kind.title, icon: kind.icon, base: kind.base, states: kind.states, fields: kind.fields,
  hidden: kind.hidden });

export const KIND_ACTIONS = {
  "own-kind-new": () => kindWindow(null),
  "own-kind-edit": ({ id }, { extra }) => kindWindow(kindIn(extra, id)),
  async "own-kind-people"({ id }, { extra }) {
    const kind = kindIn(extra, id);
    const levels = await askLevels({ title: `Кто пользуется видом «${kind.title}»`,
      text: "Пока не выбран никто, видом пользуется вся студия. Выбран хоть один: только выбранные и ты.",
      rows: state.start.people.filter(person => person.active && person.role !== "guest" &&
        person.id !== kind.owner).map(person => [person.id, person.name, kind.people.find(entry => entry.person === person.id)?.level ||
          ""]),
      levels: [["", "–"], ["use", "пользуется"], ["edit", "меняет вид"]] });
    if (levels) {
      const people = Object.entries(levels).map(([person, level]) => ({ person, level }));
      await api("kind_save", { ...saved(kind), people, use_by: people.some(({ level }) => level === "use") ? "named" : "all" });
      changed();
    }
  },
  async "own-kind-remove"({ id }, { extra }) {
    if (await ask({ title: `Убрать вид «${kindIn(extra, id).title}»?`,
      text: "Новые записи с ним не заводят. Старые остаются как есть, со своими состояниями.", button: "Убрать", danger: true })) {
      await api("kind_remove", { id });
      toast("Вид убран", { action: "Вернуть", onAction: async () => {
        await api("kind_remove", { id, back: true });
        changed();
      } });
      changed();
    }
  },
};
