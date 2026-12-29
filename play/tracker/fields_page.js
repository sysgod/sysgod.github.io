// «Поля проекта» and «Поля и виды студии»: which own fields there are, who changes them, what lies in the trash of fields.
import { changed } from "tracker/hooks";
import { html, icon, toast } from "tracker/base";
import { api, canEdit, personName, projectTitle, state } from "tracker/api";
import { fieldLabel } from "tracker/views";
import { ask, option } from "tracker/dialogs";
import { askLevels } from "tracker/access_kit";
import { TYPE_WORDS } from "tracker/field_look";
import { fieldWindow, moved } from "tracker/field_window";
import { loadMine } from "tracker/my_fields";
import { ownKinds } from "tracker/kinds_look";
import { peoplePart } from "tracker/people_fields";
import { kindCard } from "tracker/kinds_page";

const LOCKED = ["due_date", "start_date", "assignee", "status", "priority"];
const THING_TYPES = ["text", "number", "money", "percent", "select", "multi", "date", "person", "people", "flag", "link"];
const button = (act, words, data = {}, look = "ghost small") =>
  html`<button type="button" class="${look}" data-act="${act}" ${Object.entries(data).map(([name,
    value]) => html` data-${name}="${value}"`)}>${words}</button>`;

const about = field => html`<span class="muted">${[TYPE_WORDS[field.type], field.options?.length ? field.options.join(", ") : "",
  field.formula ? `= ${field.formula}` : "", field.prefix || "",
  field.note ? `«${field.note}»` : "", field.notify ? "сообщает об изменении" : ""].filter(Boolean).join(" · ")}</span>${field.lock ?
    icon("lock", 14) : ""}${field.shared ? html`<span class="mark">общее</span>` : ""}`;
const fieldRow = (field, buttons) => html`<div class="fld-row"><span class="fld-name">${field.name}</span><span class="grow">${about(field)}</span><span class="fld-buttons">${buttons}</span></div>`;

export async function loadFields({ id }) {
  const [project, locks, personal, trash, library] = await Promise.all([api("project", { key: id }), api("locks", { project: id }),
    api("private_fields", { project: id }).catch(() => ({ fields: [] })),
    canEdit() ? api("own_field_trash", { project: id }) : { fields: [] }, canEdit() ? api("studio_fields") : { fields: [] }]);
  return { key: id, fields: project.project.custom_fields, locks: locks.locks, isMine: locks.is_mine, personal: personal.fields,
    trash: trash.fields, library: library.fields,
    usual: state.start.default_kinds?.[id] || "" };
}

export function fieldsView({ key, fields, locks, isMine, personal, trash, library, usual }) {
  const free = library.filter(field => !fields.some(own => own.shared === field.id));
  const kinds = ownKinds();
  return html`<div class="overview"><p><a href="#/project/${encodeURIComponent(key)}/overview">${projectTitle(key)}</a> › поля</p>
    <section class="panelbox"><h3>Поля записей</h3><div class="fld-list">${fields.map((field, index) => fieldRow(field,
      canEdit() ? html`${index ? button("fld-up", "↑", { name: field.name }) : ""}
      ${field.shared ? "" : button("fld-edit", "Изменить", { name: field.name })}${["select", "multi"].includes(field.type) &&
        !field.shared ? button("fld-to-table", "В справочник", { name: field.name }) : ""}
      ${field.shared ? "" : button("fld-share", "Сделать общим", { name: field.name })}${button("fld-remove", "Убрать",
        { name: field.name })}` : ""))}</div>
      ${fields.length ? "" : html`<p class="muted">Своих полей пока нет.</p>`}
      ${canEdit() ? html`<div class="actions">${button("fld-new", html`${icon("plus", 16)} Новое поле`, {}, "primary")}${free.length ?
        button("fld-from-studio", "Взять общее поле", {}, "ghost") : ""}</div>` : ""}</section>
    ${kinds.length ? html`<section class="panelbox"><h3>Обычный вид новой записи</h3><select data-usual-kind="${key}" aria-label="Обычный вид новой записи" ${canEdit() ? "" : "disabled"}>${[option("", "как всегда", usual),
      ...kinds.map(kind => option(kind.id, kind.title, usual))]}</select></section>` : ""}
    <section class="panelbox"><h3>Что меняют не все</h3><div class="fld-list">${LOCKED.map(name => {
      const lock = locks.find(entry => entry.name === name);
      return html`<div class="fld-row"><span class="fld-name">${fieldLabel(name)}</span><span class="grow muted">${lock ?
        `только ведущие${lock.people.length ? ` и ${lock.people.map(personName).join(", ")}` : ""}` : "все, кто меняет записи"}</span>
        ${isMine ? button("fld-lock", "Изменить", { name }) : ""}</div>`;
    })}</div></section>
    ${canEdit() ? html`<section class="panelbox"><h3>${icon("lock",
      15)} Личные поля</h3><p class="muted">Поле и его значения видят только названные люди. Их нет в поиске, правилах, копиях и выгрузке.</p>
      <div class="fld-list">${personal.map(field => fieldRow({ ...field, note: `видят ${field.people.map(personName).join(", ")}` },
        field.author === state.start.me.person
        ? html`${button("fld-private-edit", "Изменить", { id: field.id })}${button("fld-private-remove", "Убрать",
          { id: field.id })}` : ""))}</div>${button("fld-private-new", "Новое личное поле", {}, "ghost")}</section>` : ""}
    ${trash.length ? html`<section class="panelbox"><h3>Убранные поля</h3><p class="muted">Поле вернётся вместе со значениями. Через 30 дней его уже может не быть.</p><div class="fld-list">${trash.map(field => html`<div class="fld-row">
      <span class="fld-name">${field.name}</span><span class="grow muted">${TYPE_WORDS[field.type]} · осталось дней: ${field.days_left}</span>${button("fld-restore", "Вернуть", { id: field.id })}</div>`)}</div></section>` : ""}
    <p><a class="ghost" href="#/kinds">Поля и виды студии</a></p></div>`;
}

// ------------------------------------------------------------ the studio

export async function loadStudio() {
  const [library, { kinds }, projects, goals, mine, people] = await Promise.all([api("studio_fields"), api("kinds"),
    api("thing_fields", { kind: "project" }), api("thing_fields", { kind: "goal" }), loadMine(),
      api("directory").catch(() => ({ fields: [] }))]);
  return { library: library.fields, repeated: library.repeated, kinds,
    things: { project: projects.fields, goal: goals.fields, my: mine.fields }, peopleFields: people.fields };
}

const THINGS = { project: ["Поля проектов", "Жанр, движок, рынок: видны в «Обзоре» проекта."],
  goal: ["Поля целей", "Видны на странице цели."], my: ["Мои поля", "Свои пометки в «Моих»: видишь только ты."] };

export function studioView({ library, repeated, kinds, things, peopleFields }) {
  return html`<div class="overview"><section class="panelbox"><h3>Виды записей</h3><p class="muted">Свои состояния, поля и значок. Внутри остаётся обычный статус, поэтому сроки, правила и отчёты работают как раньше.</p>
      ${kinds.map(kindCard)}${canEdit() ? html`<div class="actions">${button("own-kind-new", html`${icon("plus", 16)} Новый вид`, {},
        "primary")}</div>` : ""}</section>
    <section class="panelbox"><h3>Общие поля</h3><p class="muted">Одно поле во многих проектах: поменялось здесь, поменялось везде.</p><div class="fld-list">${library.map(field => html`<div class="fld-row" data-studio-field="${field.id}">
      <span class="fld-name">${field.name}</span><span class="grow">${about({ ...field,
        shared: null })}<span class="muted"> · завёл ${personName(field.owner)}<br>${field.projects.length
        ? html`стоит в: ${field.projects.map((project, index) => html`${index ?
          ", " : ""}<a href="#/fields/${encodeURIComponent(project.key)}">${project.title}</a>`)}` : "пока нигде не стоит"}</span>
        ${field.twins.map(twin => html`<br><span class="late">двойник в ${twin.title}</span> ${canEdit() ? button("studio-instead",
          "Заменить общим", { id: field.id, project: twin.project, name: twin.name }) : ""}`)}</span>
      <span class="fld-buttons">${["owner", "edit"].includes(field.level) ? button("studio-edit", "Изменить",
        { id: field.id }) : ""}${field.level === "owner" ? html`${button("studio-people", "Кто меняет", { id: field.id })}
        ${button("studio-remove", "Убрать", { id: field.id })}` : ""}${canEdit() ? button("studio-use", "Поставить в проект",
          { id: field.id }) : ""}</span></div>`)}</div>
      ${library.length ? "" : html`<p class="muted">Общих полей пока нет.</p>`}${canEdit() ?
        html`<div class="actions">${button("studio-new", "Новое общее поле", {}, "ghost")}</div>` : ""}
      ${repeated.length ? html`<details><summary>Одинаковые поля в разных проектах: ${repeated.length}</summary>${repeated.map(group =>
        html`<p>${group[0].name}: ${group.map(entry => entry.title).join(", ")}
        ${canEdit() ? button("fld-share", "Сделать общим", { name: group[0].name,
          project: group[0].project }) : ""}</p>`)}</details>` : ""}</section>
    ${Object.entries(THINGS).map(([kind, [title, words]]) => html`<section class="panelbox"><h3>${title}</h3><p class="muted">${words}</p><div class="fld-list">${things[kind].map(field => fieldRow(field, canEdit() || kind === "my"
      ? html`${button("thing-field", "Изменить", { kind, id: field.id })}${button("thing-field-remove", "Убрать",
        { kind, id: field.id })}` : ""))}</div>
      ${canEdit() || kind === "my" ? button("thing-field", "Новое поле", { kind }, "ghost") : ""}</section>`)}
    ${peoplePart(peopleFields)}<p class="muted">Поля портфеля живут в его столбцах.</p></div>`;
}

// ------------------------------------------------------------ presses

const peopleRows = given => state.start.people.filter(person => person.active && person.role !== "guest" &&
  person.id !== state.start.me.person).map(person =>
  [person.id, person.name, given.find(entry => entry.person === person.id)?.level || ""]);
export const levelsToPeople = levels => Object.entries(levels).map(([person, level]) => ({ person, level }));

async function editOwn(extra, name) {
  const field = extra.fields.find(entry => entry.name === name);
  await fieldWindow({ title: name ? `Поле «${name}»` : "Новое поле", ...(field ? { field } : {}), fields: extra.fields, hasRules: true,
    save: definition => api("own_field_set", { project: extra.key, field: definition, ...(name ? { name } : {}) }) });
  changed();
}

const sureOf = (title, text) => ask({ title, text, button: "Убрать", danger: true });
const projectKeys = except => state.start.projects.filter(project => project.status === "active" &&
  !except.includes(project.key)).map(project => [project.key, project.title]);

export const FIELD_ACTIONS = {
  "fld-new": (_, { extra }) => editOwn(extra, ""),
  "fld-edit": ({ name }, { extra }) => editOwn(extra, name),
  async "fld-up"({ name }, { extra }) {
    const names = extra.fields.map(field => field.name);
    moved(names, names.indexOf(name), -1);
    await api("own_field_order", { project: extra.key, names });
    changed();
  },
  async "fld-remove"({ name }, { extra }) {
    if (await sureOf(`Убрать поле «${name}»?`, "Поле и его значения лягут в «Убранные поля» на 30 дней, оттуда их можно вернуть.")) {
      await api("own_field_remove", { project: extra.key, name });
      changed();
    }
  },
  async "fld-restore"({ id }, { extra }) {
    await api("own_field_restore", { project: extra.key, id: Number(id) });
    toast("Поле вернулось со значениями");
    changed();
  },
  async "fld-share"({ name, project }, { extra }) {
    await api("studio_field_from", { project: project || extra.key, name });
    toast(`«${name}» теперь общее поле студии`);
    changed();
  },
  async "fld-from-studio"(_, { extra }) {
    const free = extra.library.filter(field => !extra.fields.some(own => own.shared === field.id));
    const values = await ask({ title: "Взять общее поле", button: "Поставить",
      fields: [{ name: "id", title: "Поле", options: free.map(field => [field.id, `${field.name} · ${TYPE_WORDS[field.type]}`]) }] });
    if (values) {
      await api("studio_field_use", { id: Number(values.id), project: extra.key });
      changed();
    }
  },
  async "fld-to-table"({ name }, { extra }) {
    const values = await ask({ title: `«${name}» в справочник`, button: "Превратить",
      text: "Каждый вариант станет строкой справочника, записи сошлются на неё. Старое поле ляжет в «Убранные поля».",
      fields: [{ name: "title", title: "Название справочника", value: name, required: true }] });
    if (values) {
      const { table } = await api("field_to_table", { project: extra.key, name, title: values.title });
      location.hash = `#/table/${table}`;
    }
  },
  async "fld-lock"({ name }, { extra }) {
    const lock = extra.locks.find(entry => entry.name === name);
    const values = await ask({ title: `Кто меняет: ${fieldLabel(name)}`,
      fields: [{ name: "who", title: "Кому можно", value: lock ? "some" : "all",
        options: [["all", "всем, кто меняет записи"], ["some", "только ведущим и отмеченным"]] },
      { name: "people", title: "Кому ещё, кроме ведущих", type: "checks", value: lock?.people || [],
        options: peopleRows([]).map(([id, title]) => [id, title]) }] });
    if (values) {
      await api("lock_set", { project: extra.key, name, ...(values.who === "all" ? { off: true } : { people: values.people }) });
      changed();
    }
  },
  "fld-private-new": (_, { extra }) => privateWindow(extra, null),
  "fld-private-edit": ({ id }, { extra }) => privateWindow(extra, extra.personal.find(field => field.id === Number(id))),
  async "fld-private-remove"({ id }, { extra }) {
    if (await sureOf("Убрать личное поле?", "Его значения исчезнут, вернуть их нельзя.")) {
      await api("private_field_remove", { project: extra.key, id: Number(id), sure: true });
      changed();
    }
  },
  "studio-new": () => studioWindow(null),
  "studio-edit": ({ id }, { extra }) => studioWindow(extra.library.find(field => field.id === Number(id))),
  async "studio-people"({ id }, { extra }) {
    const field = extra.library.find(entry => entry.id === Number(id));
    const levels = await askLevels({ title: `Кто меняет «${field.name}»`,
      text: "Остальные ставят поле в свои проекты, но само поле не меняют.", rows: peopleRows(field.people),
      levels: [["", field.use_by === "named" ? "не пользуется" : "ставит в проекты"], ["use", "ставит в проекты"],
        ["edit", "меняет поле"]] });
    if (levels) {
      await api("studio_field_save", { id: field.id, field, people: levelsToPeople(levels) });
      changed();
    }
  },
  async "studio-remove"({ id }) {
    if (await sureOf("Убрать из общих полей?", "В проектах поле останется их своим, со всеми значениями.")) {
      await api("studio_field_remove", { id: Number(id) });
      changed();
    }
  },
  async "studio-use"({ id }, { extra }) {
    const field = extra.library.find(entry => entry.id === Number(id));
    const values = await ask({ title: `Поставить «${field.name}»`, button: "Поставить",
      fields: [{ name: "project", title: "Проект", options: projectKeys(field.projects.map(project => project.key)) }] });
    if (values?.project) {
      await api("studio_field_use", { id: field.id, project: values.project });
      changed();
    }
  },
  async "studio-instead"({ id, project, name }) {
    await api("studio_field_use", { id: Number(id), project, instead: name });
    toast("Поле заменено общим, значения на месте");
    changed();
  },
  async "thing-field"({ kind, id }, { extra }) {
    const field = extra.things[kind].find(entry => entry.id === Number(id));
    await fieldWindow({ title: field ? `Поле «${field.name}»` : "Новое поле", ...(field ? { field } : {}), types: THING_TYPES,
      save: definition => api("thing_field_save", { kind, field: definition, ...(field ? { id: field.id } : {}) }) });
    changed();
  },
  async "thing-field-remove"({ kind, id }) {
    if (await sureOf("Убрать поле?", "Его значения исчезнут, вернуть их нельзя.")) {
      await api("thing_field_remove", { kind, id: Number(id), sure: true });
      changed();
    }
  },
};

async function studioWindow(field) {
  await fieldWindow({ title: field ? `Общее поле «${field.name}»` : "Новое общее поле", ...(field ? { field } : {}),
    types: Object.keys(TYPE_WORDS).filter(type => type !== "id"),
    save: definition => api("studio_field_save", { field: definition, ...(field ? { id: field.id } : {}) }) });
  changed();
}

async function privateWindow(extra, field) {
  const values = await ask({ title: field ? `Личное поле «${field.name}»` : "Новое личное поле", button: "Дальше",
    fields: [{ name: "people", title: "Кто видит, кроме тебя", type: "checks", value: field?.people || [],
    options: peopleRows([]).map(([id, title]) => [id, title]) }] });
  if (values) {
    await fieldWindow({ title: "Личное поле", ...(field ? { field } : {}), types: THING_TYPES,
      save: definition => api("private_field_save", { project: extra.key, field: definition, people: values.people,
        ...(field ? { id: field.id } : {}) }) });
    changed();
  }
}

export async function setUsualKind(project, kind) {
  await api("project_kind", { project, kind });
  toast(kind ? "Новые записи проекта будут этого вида" : "Новые записи снова обычные");
  changed();
}
