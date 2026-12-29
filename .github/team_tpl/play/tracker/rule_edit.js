// The builder of a rule: when, what fits, what to do, branch by branch. The draft lives here; every control knows its place in it by `data-path`.
import { html, icon, raw, toast } from "tracker/base";
import { api, attempt, label, personName, state, vocabulary } from "tracker/api";
import { HEALTH_LABEL, PRIORITY_LABEL, SUBTYPE_LABEL } from "tracker/views";
import { option } from "tracker/dialogs";
import { ownKinds } from "tracker/kinds_look";
import { aiStepView, closeAiStep, newAiStep, openAiStep, tryAiStep } from "tracker/ai_step";
import { ABOUT_LABEL, COMPARE_LABEL, EVENT_LABEL, MORE_EVENT_LABEL, nameOf, ownFields, PLACE_LABEL, ROLE_LABEL, STEP_LABEL, SUBTASK_LABEL, TEXT_WORDS, THING_EVENT_LABEL, UNIT_LABEL, VERDICT_LABEL,
  WEEK_DAYS } from "tracker/rule_words";

const THING_STEPS = ["ai", "notify", "create", "message", "news", "chat", "goal", "web", "script"];
const CONDITION_FIELDS = ["status", "priority", "type", "subtype", "kind", "stage", "project", "section", "assignee", "author", "who", "followers", "tag", "text", "title", "due_date", "start_date", "days_left", "due_time", "estimate",
  "place", "found_in", "fixed_in", "parent"];
const THING_FIELDS = ["health", "owner", "title", "text"];
const SET_FIELDS = ["status", "stage", "priority", "assignee", "due_date", "start_date", "due_time", "section", "title", "body", "place", "target", "fixed_in", "estimate"];
const MODES = [["all", "верно всё"], ["any", "верно хоть одно"], ["none", "не верно ни одно"], ["notall", "верно не всё сразу"]];
const DAY_CHOICES = [["today", "сегодня"], ["today+1", "завтра"], ["today+1wd", "следующий рабочий день"], ["today+3wd", "через 3 рабочих дня"], ["today+5wd", "через 5 рабочих дней"], ["today+7", "через неделю"],
  ["due-2wd", "за 2 рабочих дня до срока"], ["due+7", "неделя после срока"], ["start+3", "3 дня после начала"]];
const DATES = ["due_date", "start_date"];
const PEOPLE = ["assignee", "author", "followers", "who", "owner"];
const START = { title: "", about: "item", projects: [], when: [{ on: "added" }], branches: [{ if: null, do: [{ do: "set", fields: { priority: "high" } }] }], subtasks: "all", chain: false, limit: 300, enabled: true };

// ---------------------------------------------------------------- a rule <-> what the window edits

function openTree(tree) {
  if (!tree) {
    return { mode: "all", parts: [] };
  }
  const inner = list => list.map(part => (part.field ? { ...part } : openTree(part)));
  if (tree.all || tree.any) {
    return { mode: tree.all ? "all" : "any", parts: inner(tree.all || tree.any) };
  }
  if (tree.not) {
    return tree.not.all ? { mode: "notall", parts: inner(tree.not.all) } : { mode: "none", parts: inner(tree.not.any || [tree.not]) };
  }
  return { mode: "all", parts: [{ ...tree }] };
}

function closeTree({ mode, parts }) {
  const inner = parts.map(part => (part.parts ? closeTree(part) : part)).filter(Boolean);
  if (!inner.length) {
    return null;
  }
  return { all: { all: inner }, any: { any: inner }, none: { not: { any: inner } }, notall: { not: { all: inner } } }[mode];
}

const openFields = fields => Object.entries(fields || {}).flatMap(([name, value]) => (name === "custom" ? Object.entries(value).map(([own, inside]) => ({ name: `custom:${own}`, value: inside }))
  : [value?.turn ? { name, value: "@turn", turn: value.turn } : { name, value }]));

function closeFields(pairs) {
  const fields = {};
  for (const { name, value, turn } of pairs.filter(pair => pair.name)) {
    if (name.startsWith("custom:")) {
      fields.custom = { ...fields.custom, [name.slice(7)]: value };
    } else {
      fields[name] = value === "@turn" ? { turn: turn || [] } : value ?? "";
    }
  }
  return fields;
}

const linesOf = text => String(text || "").split("\n").map(entry => entry.trim()).filter(Boolean);

function openStep(step) {
  if (step.do === "ai") {
    return openAiStep(step);
  }
  const { fields, body, value, ...rest } = step;
  return { ...rest, ...(["set", "create"].includes(step.do) ? { pairs: openFields(fields) } : {}), ...(step.do === "web" ? { body: Object.entries(body || {}).map(([name, text]) => `${name}: ${text}`).join("\n") } : {}),
    ...(step.do === "goal" ? { way: value === undefined ? "add" : "value", amount: value === undefined ? step.add : value } : {}) };
}

function closeStep(step) {
  if (step.do === "ai") {
    return closeAiStep(step);
  }
  const { pairs, way, amount, ...rest } = step;
  if (pairs) {
    return { ...rest, fields: closeFields(pairs), ...(step.do === "create" && step.what === "row" ? { table: Number(step.table) } : {}), ...(step.do === "create" && step.what === "item" && step.template ? { template: Number(step.template) } : {}) };
  }
  if (step.do === "goal") {
    return { do: "goal", id: Number(step.id), [way]: Number(amount) };
  }
  if (step.do === "web") {
    return { do: "web", hook: Number(step.hook), body: Object.fromEntries(linesOf(step.body).map(line => [line.split(":")[0].trim(), line.slice(line.indexOf(":") + 1).trim()])) };
  }
  if (step.do === "kind") {
    return Object.fromEntries(Object.entries(rest).filter(([name, value]) => name === "do" || value !== "same"));
  }
  if (step.do === "app") {
    return { ...rest, app: Number(step.app) };
  }
  return step.do === "shift" ? { ...rest, days: Number(rest.days) } : rest;
}

const openDraft = given => ({ ...structuredClone(START), ...structuredClone(given), branches: (given.branches || START.branches).map(branch => ({ isElse: !branch.if, if: openTree(branch.if), do: branch.do.map(openStep) })) });

function closeDraft(draft) {
  const { about, projects, portfolio } = draft;
  const last = draft.branches.length - 1;
  return { title: draft.title, about, projects: about === "my" || about === "portfolio" ? [] : projects, ...(about === "portfolio" ? { portfolio: Number(portfolio) } : {}), subtasks: draft.subtasks, chain: draft.chain, limit: Number(draft.limit),
    enabled: draft.enabled, when: draft.when, branches: draft.branches.map((branch, index) => ({ if: index === last && branch.isElse && last > 0 ? null : closeTree(branch.if), do: branch.do.map(closeStep) })),
    ...(draft.when.some(event => event.on === "button") ? { button: draft.button || {} } : {}) };
}

// ---------------------------------------------------------------- controls

const again = isAgain => (isAgain ? raw("data-again") : "");
const line = (title, control, hint = "") => html`<label class="fieldline"><span>${title}</span>${control}${hint ? html`<small>${hint}</small>` : ""}</label>`;
const input = (path, value, { type = "text", kind = "text", more = "" } = {}) => html`<input type="${type}" data-path="${path}" data-kind="${kind}" value="${value ?? ""}" ${raw(more)} autocomplete="off">`;
const area = (path, value, rows = 3) => html`<textarea data-path="${path}" data-kind="text" rows="${rows}">${value ?? ""}</textarea>`;
const flag = (path, isOn, title, isAgain = false) => html`<label class="flag"><input type="checkbox" data-path="${path}" data-kind="flag" ${isOn ? raw("checked") : ""} ${again(isAgain)}> ${title}</label>`;

// A choice that is not on the list any more (a person who left, a section that was renamed) stays visible.
function select(path, value, choices, { isAgain = false, name = "" } = {}) {
  const known = choices.some(([key]) => String(key) === String(value ?? "")) ? choices : [...choices, [value, `${value} (больше нет)`]];
  return html`<select data-path="${path}" data-kind="text" ${again(isAgain)} aria-label="${name}">${known.map(([key, title]) => option(key, title, value))}</select>`;
}

const checks = (path, chosen, choices, title) => html`<details class="ru-checks"><summary>${title}: ${(chosen || []).length ? chosen.map(key => choices.find(([name]) => name === key)?.[1] || key).join(", ") : "выбери"}</summary>
  <fieldset data-path="${path}" data-kind="checks">${choices.map(([key, words]) => html`<label class="flag"><input type="checkbox" value="${key}" ${(chosen || []).includes(key) ? raw("checked") : ""}> ${words}</label>`)}</fieldset></details>`;

const words = path => html`<details class="ru-words"><summary>Вставить слово из записи</summary><div class="actions">${TEXT_WORDS.map(([word, title]) => html`<button type="button" class="ghost small" data-word="${word}"
  data-into="${path}">${title}</button>`)}</div></details>`;

const activePeople = () => state.start.people.filter(person => person.active).map(person => [person.id, person.name]);
const peopleAndRoles = () => [...Object.entries(ROLE_LABEL), ...activePeople(), ...state.start.agents.map(agent => [agent, personName(agent)])];
const projectChoices = () => state.start.projects.filter(project => project.status !== "archived").map(project => [project.key, project.title]);

// Two types may have a state of one name: the service finds the right one by the type of the record, so it stands in the list once.
const stageChoices = () => [...new Map(ownKinds().flatMap(kind => kind.states.map(entry => [entry.id, `${entry.title} (${kind.title})`]))).entries()];

function choicesOf(name, draft) {
  const statuses = [...new Set([...vocabulary().work_statuses, ...vocabulary().idea_statuses])].filter(status => status !== "duplicate");
  const lists = { status: () => statuses.map(key => [key, label(key)]), priority: () => vocabulary().priorities.map(key => [key, PRIORITY_LABEL[key]]), type: () => Object.entries(vocabulary().types),
    subtype: () => Object.entries(SUBTYPE_LABEL), project: projectChoices, health: () => Object.entries(HEALTH_LABEL), kind: () => ownKinds().map(kind => [kind.id, kind.title]), stage: stageChoices };
  if (PEOPLE.includes(name)) {
    return peopleAndRoles();
  }
  if (name.startsWith("custom:")) {
    const field = ownFields(draft.projects).find(entry => entry.name === name.slice(7));
    return field?.options?.length ? field.options.map(entry => [entry.title || entry, entry.title || entry]) : field?.type === "flag" ? [["true", "да"], ["false", "нет"]] : null;
  }
  return lists[name]?.() || null;
}

function valueControl(path, name, value, draft, { isSet = false } = {}) {
  const choices = choicesOf(name, draft);
  if (choices) {
    const more = isSet && name === "assignee" ? [["@turn", "по очереди из списка"]] : [];
    return select(path, value ?? "", [["", isSet ? "убрать" : "пусто"], ...more, ...choices.filter(([key]) => key !== "")], { isAgain: isSet, name: "Значение" });
  }
  if (DATES.includes(name)) {
    return html`<input data-path="${path}" data-kind="text" value="${value ?? ""}" list="ruDays" placeholder="today+3wd или 2027-03-01" aria-label="День" autocomplete="off">`;
  }
  return html`<input data-path="${path}" data-kind="text" value="${value ?? ""}" aria-label="Значение" autocomplete="off">`;
}

const fieldNames = (names, draft) => [...names.map(name => [name, nameOf(name)]), ...ownFields(draft.projects).filter(field => !["formula", "lookup", "id", "timer"].includes(field.type)).map(field => [`custom:${field.name}`, `поле «${field.name}»`])];
const isThing = draft => draft.about === "project" || draft.about === "portfolio";

// ---------------------------------------------------------------- when

const EVENT_VALUE = { status: "status", priority: "priority", assigned: "assignee", member: "assignee", section: "section", joined: "project", tag: "tag", field: "text", approval: "verdict" };

function eventMore(event, path, draft, lists) {
  const { on } = event;
  if (on === "due_in") {
    return html`<div class="ru-line">${input(`${path}.amount`, event.amount ?? 1, { type: "number", kind: "number", more: "min=\"1\" max=\"1000\" aria-label=\"Сколько\"" })}${select(`${path}.unit`, event.unit || "days", Object.entries(UNIT_LABEL), { name: "Чего" })}</div>`;
  }
  if (on === "clock") {
    const every = event.every || "week";
    const days = every === "week" ? WEEK_DAYS.map((title, index) => [String(index + 1), title]) : Array.from({ length: 31 }, (_, index) => [String(index + 1), index === 30 ? "последний день" : String(index + 1)]);
    return html`<div class="ru-line">${select(`${path}.every`, every, [["day", "каждый день"], ["week", "по дням недели"], ["month", "по числам месяца"]], { isAgain: true, name: "Как часто" })}
      ${input(`${path}.time`, event.time || "09:30", { type: "time", more: "aria-label=\"Во сколько\"" })}</div>${every === "day" ? "" : checks(`${path}.days`, (event.days || []).map(String), days, "Дни")}
      ${isThing(draft) ? "" : flag(`${path}.each`, event.each, "для каждой подходящей записи (иначе один раз, без записи)")}`;
  }
  if (on === "form") {
    return select(`${path}.form`, event.form || "", [["", "любая форма"], ...lists.forms.map(form => [form.id, `${form.title}`])], { name: "Форма" });
  }
  if (on === "button") {
    return html`<div class="ru-line">${line("Слова на кнопке", input("button.title", draft.button?.title, { more: "maxlength=\"40\"" }))}${isThing(draft) ? "" : line("Где кнопка", select("button.place", draft.button?.place || "card", Object.entries(PLACE_LABEL)))}</div>
      ${line("Значок", select("button.icon", draft.button?.icon || "rules", [["rules", "молния"], ["star", "звезда"], ["flag", "флаг"], ["release", "ящик"], ["bug", "жук"], ["comment", "слова"], ["people", "люди"], ["clock", "часы"]]))}`;
  }
  if (on === "mail") {
    return html`<small class="muted">Письмо на адрес проекта стало записью. Заработает, когда владелец подключит почту студии.</small>`;
  }
  if (on === "web") {
    return html`<small class="muted">Адрес для другой программы появится на странице правила после сохранения. Её данные: {web.имя}.</small>`;
  }
  const name = EVENT_VALUE[on];
  if (!name) {
    return "";
  }
  const fields = ownFields(draft.projects).map(field => [`custom:${field.name}`, field.name]);
  const control = (place, title) => (name === "verdict" ? select(`${path}.${place}`, event[place] || "", [["", title], ...Object.entries(VERDICT_LABEL)])
    : choicesOf(name, draft) ? select(`${path}.${place}`, event[place] || "", [["", title], ...choicesOf(name, draft).filter(([key]) => !key.startsWith("@"))]) : html`<input data-path="${path}.${place}" data-kind="text" value="${event[place] || ""}" placeholder="${title}" autocomplete="off">`);
  return html`${on === "field" ? select(`${path}.field`, event.field || "", [["", "любое поле"], ...fields], { isAgain: true, name: "Поле" }) : ""}<div class="ru-line">${["status", "priority", "field"].includes(on) ? control("from", "с любого") : ""}${control("to", "на любое")}</div>`;
}

function whenPart(draft, lists) {
  const known = isThing(draft) ? THING_EVENT_LABEL : { ...EVENT_LABEL, ...MORE_EVENT_LABEL };
  return html`<section class="ru-part"><h3>Когда</h3>${draft.when.map((event, index) => html`<div class="ru-box"><div class="ru-line">${select(`when.${index}.on`, event.on, Object.entries(known), { isAgain: true, name: "Событие" })}
    ${draft.when.length > 1 ? html`<button type="button" class="ghost icon" data-ru="drop" data-at="when.${index}" aria-label="Убрать событие">${icon("close", 16)}</button>` : ""}</div>${eventMore(event, `when.${index}`, draft, lists)}</div>`)}
    <button type="button" class="ghost" data-ru="event">+ Или другое событие</button></section>`;
}

// ---------------------------------------------------------------- if

function leaf(part, path, draft) {
  const names = fieldNames(isThing(draft) ? THING_FIELDS : CONDITION_FIELDS, draft);
  const choices = part.field && choicesOf(part.field, draft);
  const control = ["empty", "filled"].includes(part.is) ? "" : part.is === "any" ? choices ? checks(`${path}.value`, [part.value].flat().filter(Boolean), choices.filter(([key]) => key !== ""), "Одно из")
    : html`<input data-path="${path}.value" data-kind="list" value="${[part.value].flat().join(", ")}" placeholder="через запятую" aria-label="Одно из">` : valueControl(`${path}.value`, part.field || "", part.value, draft);
  return html`<div class="ru-line ru-leaf">${select(`${path}.field`, part.field || "", [["", "поле…"], ...names], { isAgain: true, name: "Поле" })}${select(`${path}.is`, part.is || "eq", Object.entries(COMPARE_LABEL), { isAgain: true, name: "Сравнение" })}
    ${control}<button type="button" class="ghost icon" data-ru="drop" data-at="${path}" aria-label="Убрать условие">${icon("close", 16)}</button></div>`;
}

const group = (tree, path, draft, depth = 0) => html`<div class="ru-group ${depth ? "inner" : ""}">${tree.parts.length > 1 || depth || tree.mode !== "all" ? html`<div class="ru-line">${select(`${path}.mode`, tree.mode, MODES, { name: "Как соединить" })}
    ${depth ? html`<button type="button" class="ghost icon" data-ru="drop" data-at="${path}" aria-label="Убрать группу">${icon("close", 16)}</button>` : ""}</div>` : ""}
  ${tree.parts.map((part, index) => (part.parts ? group(part, `${path}.parts.${index}`, draft, depth + 1) : leaf(part, `${path}.parts.${index}`, draft)))}
  <div class="actions"><button type="button" class="ghost small" data-ru="leaf" data-at="${path}.parts">+ Условие</button>${depth < 3 ? html`<button type="button" class="ghost small" data-ru="group" data-at="${path}.parts">+ Группа</button>` : ""}</div></div>`;

// ---------------------------------------------------------------- do

function pairsPart(step, path, draft) {
  return html`${step.pairs.map((pair, index) => html`<div class="ru-line ru-leaf">${select(`${path}.pairs.${index}.name`, pair.name, [["", "поле…"], ...fieldNames(SET_FIELDS, draft)], { isAgain: true, name: "Поле" })}
      ${valueControl(`${path}.pairs.${index}.value`, pair.name || "", pair.value, draft, { isSet: true })}<button type="button" class="ghost icon" data-ru="drop" data-at="${path}.pairs.${index}" aria-label="Убрать поле">${icon("close", 16)}</button></div>
      ${pair.value === "@turn" ? checks(`${path}.pairs.${index}.turn`, pair.turn, activePeople(), "Кто в очереди") : ""}`)}
    <button type="button" class="ghost small" data-ru="pair" data-at="${path}.pairs">+ Поле</button>`;
}

const STEP_VIEW = {
  ai: (step, path, draft, lists) => aiStepView({ select, area, checks, input, line, ownNames: fieldNames([], draft), isThing: isThing(draft) }, step, path, lists),
  set: (step, path, draft) => pairsPart(step, path, draft),
  comment: (step, path) => html`${area(`${path}.text`, step.text)}${words(`${path}.text`)}`,
  notify: (step, path) => html`${checks(`${path}.people`, step.people, peopleAndRoles(), "Кому")}${line("Слова", input(`${path}.text`, step.text))}${words(`${path}.text`)}`,
  subtasks: (step, path) => html`${line("Подзадачи", html`<textarea data-path="${path}.titles" data-kind="lines" rows="3">${(step.titles || []).join("\n")}</textarea>`, "По одной на строке")}
    ${line("Кому", select(`${path}.assignee`, step.assignee || "", [["", "никому"], ...peopleAndRoles()]))}`,
  tags: (step, path) => html`<div class="ru-line">${line("Добавить", input(`${path}.add`, (step.add || []).join(", "), { kind: "list" }), "Через запятую")}${line("Снять", input(`${path}.remove`, (step.remove || []).join(", "), { kind: "list" }))}</div>`,
  followers: (step, path) => html`${checks(`${path}.add`, step.add, peopleAndRoles(), "Позвать")}${checks(`${path}.remove`, step.remove, peopleAndRoles(), "Отпустить")}`,
  show: (step, path) => checks(`${path}.projects`, step.projects, projectChoices(), "Проекты"),
  move: (step, path) => html`<div class="ru-line">${line("В проект", select(`${path}.project`, step.project || "", [["", "в этом же"], ...projectChoices()]))}${line("В раздел", input(`${path}.section`, step.section))}</div>`,
  leave: (step, path) => select(`${path}.project`, step.project || "", [["", "какой проект…"], ...projectChoices()], { name: "Проект" }),
  kind: (step, path) => html`<div class="ru-line">${line("Тип", select(`${path}.type`, step.type ?? "same", [["same", "не менять"], ...Object.entries(vocabulary().types)]))}
    ${line("Особый вид", select(`${path}.subtype`, step.subtype ?? "same", [["same", "не менять"], ...Object.entries(SUBTYPE_LABEL)]))}
    ${ownKinds().length ? line("Свой вид", select(`${path}.kind`, step.kind ?? "same", [["same", "не менять"], ["", "обычный"], ...ownKinds().map(kind => [kind.id, kind.title])])) : ""}</div>`,
  shift: (step, path) => html`<div class="ru-line">${line("Что", select(`${path}.what`, step.what || "both", [["both", "начало и срок"], ["due", "срок"], ["start", "начало"]]))}${line("На сколько дней", input(`${path}.days`, step.days ?? 1, { type: "number", kind: "number" }), "Минус = раньше")}</div>
    ${flag(`${path}.work`, step.work, "считать рабочими днями")}`,
  create: createView,
  message: (step, path) => html`${line("Проект", select(`${path}.project`, step.project || "", [["", "проект записи"], ...projectChoices()]))}${checks(`${path}.people`, step.people, peopleAndRoles(), "Кому, если не всем в проекте")}
    ${line("О чём", input(`${path}.title`, step.title))}${line("Текст", area(`${path}.text`, step.text))}${words(`${path}.text`)}`,
  news: (step, path) => html`${line("Состояние", select(`${path}.health`, step.health || "good", Object.entries(HEALTH_LABEL)))}${line("Текст", area(`${path}.text`, step.text))}${words(`${path}.text`)}`,
  goal: (step, path, draft, lists) => html`${line("Цель", select(`${path}.id`, step.id || "", [["", "какая…"], ...lists.goals.map(goal => [goal.id, goal.title])]))}
    <div class="ru-line">${select(`${path}.way`, step.way || "add", [["add", "прибавить"], ["value", "поставить"]], { name: "Как" })}${input(`${path}.amount`, step.amount ?? 1, { type: "number", kind: "number", more: "step=\"any\" aria-label=\"Число\"" })}</div>`,
  web: (step, path, draft, lists) => (lists.hooks.length ? html`${line("Куда", select(`${path}.hook`, step.hook || "", [["", "адрес…"], ...lists.hooks.map(hook => [hook.id, hook.title])]))}
    ${line("Что послать", html`<textarea data-path="${path}.body" data-kind="text" rows="3" placeholder="name: {title}">${step.body || ""}</textarea>`, "По одному на строке: имя: значение")}`
    : html`<p class="muted">Адресов пока нет. Их заводит владелец студии: «Настройки» → «Новости для других программ», событие «из правила».</p>`),
  app: (step, path, draft, lists) => (lists.apps.length ? html`${line("Приложение", select(`${path}.app`, step.app || "", [["", "какое…"], ...lists.apps.map(app => [app.id, app.title])]))}${line("Что сделать", input(`${path}.action`, step.action), "Слова для приложения, например build {code}")}`
    : html`<p class="muted">Приложений для правил пока нет: <a href="#/apps">Приложения</a>.</p>`),
  script: (step, path) => html`<textarea class="ru-code" data-path="${path}.code" data-kind="raw" rows="8" spellcheck="false" placeholder="if (item.priority == &quot;blocker&quot;) { comment(&quot;Срочно&quot;); }">${step.code || ""}</textarea>
    <small class="muted">Есть item, who, today, web; умеет set(поле, значение), comment(слова), subtask(заголовок), create({title}), notify(кто, слова), day("today+3wd"), log(слова). До 20 действий.</small>`,
  my: (step, path, draft, lists) => select(`${path}.place`, step.place || "", [["", "раздел…"], ...lists.places.map(place => [place, place])], { name: "Мой раздел" }),
  chat: (step, path) => html`${area(`${path}.text`, step.text)}${words(`${path}.text`)}<p class="muted">Слова со ссылкой относит Мурка. Работает, когда владелец включил «Чат студии» в «Управлении»; слова закрытого проекта в чат не идут.</p>`,
  mail: (step, path) => html`${line("Кому", input(`${path}.to`, (step.to || []).join(", "), { kind: "list" }), "Адреса почты через запятую, до десяти")}${line("Тема", input(`${path}.title`, step.title))}
    ${line("Текст", area(`${path}.text`, step.text))}${words(`${path}.text`)}<p class="muted">Письма уходят, когда владелец подключит почту студии. Пока её нет, правило напишет в журнал, что письмо не ушло. Своим людям: «отправить письмо студии».</p>`,
};

function createView(step, path, draft, lists) {
  const what = step.what || "item";
  const top = select(`${path}.what`, what, [["item", "запись"], ["row", "строку справочника"], ["project", "проект из шаблона"]], { isAgain: true, name: "Что завести" });
  const title = html`${line("Название", input(`${path}.title`, step.title), "Пусто = как у записи, с которой всё началось")}${words(`${path}.title`)}`;
  if (what === "row") {
    return html`${top}${line("Справочник", select(`${path}.table`, step.table || "", [["", "какой…"], ...lists.tables.map(table => [table.id, table.title])]))}${title}`;
  }
  if (what === "project") {
    return html`${top}${line("Шаблон", select(`${path}.template`, step.template || "", [["", "какой…"], ...lists.samples.map(sample => [sample.key, sample.title])]))}${title}${line("Начать", html`<input data-path="${path}.start" data-kind="text" list="ruDays" value="${step.start || ""}" placeholder="today+1wd">`)}`;
  }
  return html`${top}${line("По шаблону записи", select(`${path}.template`, step.template || "", [["", "без шаблона"], ...lists.templates.map(template => [template.id, template.title])]))}${title}
    <div class="ru-line">${line("В проект", select(`${path}.project`, step.project || "", [["", "в этот же"], ...projectChoices()]))}${line("В раздел", input(`${path}.section`, step.section))}</div>
    ${isThing(draft) ? "" : line("Связь с исходной", select(`${path}.link`, step.link || "none", [["none", "никакой"], ["parent", "новая: её подзадача"], ["waits", "исходная ждёт новую"], ["holds", "новая ждёт исходную"]]))}${pairsPart(step, path, draft)}`;
}

function stepBox(step, path, draft, lists, isAlone) {
  const names = Object.entries(STEP_LABEL).filter(([name]) => (name !== "my" || draft.about === "my") && (!isThing(draft) || THING_STEPS.includes(name)));
  return html`<div class="ru-box"><div class="ru-line">${select(`${path}.do`, step.do, names, { isAgain: true, name: "Действие" })}
    <button type="button" class="ghost icon" data-ru="up" data-at="${path}" aria-label="Выше">↑</button>${isAlone ? "" : html`<button type="button" class="ghost icon" data-ru="drop" data-at="${path}" aria-label="Убрать действие">${icon("close", 16)}</button>`}</div>
    ${STEP_VIEW[step.do]?.(step, path, draft, lists) || ""}</div>`;
}

function branchPart(branch, index, draft, lists) {
  const path = `branches.${index}`;
  const isElse = branch.isElse && index > 0;
  return html`<section class="ru-part"><div class="ru-line"><h3>${index ? isElse ? "Иначе" : "Иначе если" : "Если"}</h3><span class="grow"></span>${draft.branches.length > 1 ? html`<button type="button" class="ghost small" data-ru="drop" data-at="${path}">Убрать ветку</button>` : ""}</div>
    ${isElse ? "" : html`${branch.if.parts.length ? "" : html`<p class="muted">Условий нет: подходит всё.</p>`}${group(branch.if, `${path}.if`, draft)}`}
    <h4>Сделать</h4>${branch.do.map((step, place) => stepBox(step, `${path}.do.${place}`, draft, lists, branch.do.length === 1))}<button type="button" class="ghost" data-ru="step" data-at="${path}.do">+ Действие</button></section>`;
}

const placePart = (draft, lists) => html`<section class="ru-part"><h3>Где работает</h3>${line("Правило", select("about", draft.about, Object.entries(ABOUT_LABEL), { isAgain: true }))}
  ${draft.about === "item" || draft.about === "project" ? checks("projects", draft.projects, projectChoices(), draft.about === "item" ? "Проекты (ни одного = все)" : "Проекты") : ""}
  ${draft.about === "portfolio" ? line("Портфель", select("portfolio", draft.portfolio || "", [["", "какой…"], ...lists.portfolios.map(entry => [entry.id, entry.title])])) : ""}
  ${draft.about === "my" ? html`<p class="muted">Работает с записями, где исполнитель ты. Другие его не видят.</p>` : ""}
  ${isThing(draft) ? "" : line("Подзадачи", select("subtasks", draft.subtasks, Object.entries(SUBTASK_LABEL)))}</section>`;

const morePart = draft => html`<details class="askmore"><summary>Пределы</summary>${flag("chain", draft.chain, "может запускать другие правила (до пяти подряд)")}
  ${line("Не чаще, чем раз в час", input("limit", draft.limit, { type: "number", kind: "number", more: "min=\"1\" max=\"1000\"" }), "Дальше правило остановится до следующего часа и скажет об этом")}</details>`;

// ---------------------------------------------------------------- the window

const placeIn = (draft, path) => {
  const names = path.split(".");
  const last = names.pop();
  let place = draft;
  for (const name of names) {
    place[name] ??= {};
    place = place[name];
  }
  return [place, last];
};
const READ = {
  text: control => control.value.trim(), raw: control => control.value, flag: control => control.checked, number: control => Number(control.value), lines: control => linesOf(control.value),
  list: control => control.value.split(",").map(entry => entry.trim()).filter(Boolean), checks: control => [...control.querySelectorAll("input:checked")].map(entry => entry.value),
};
const NEW_STEP = { set: { pairs: [{ name: "priority", value: "high" }] }, create: { what: "item", pairs: [] }, tags: { add: [], remove: [] }, followers: { add: [], remove: [] }, goal: { way: "add", amount: 1 }, shift: { days: 1, what: "both" }, notify: { people: ["@assignee"] } };

const quietly = async (operation, name, given = {}) => (await api(operation, given).catch(() => ({})))[name] || [];
async function loadLists() {
  const [templates, samples, goals, tables, hooks, forms, portfolios, mine, apps, mates, sites] = await Promise.all([quietly("templates", "templates"), quietly("project_samples", "own"), quietly("goals", "goals"), quietly("tables", "tables"),
    quietly("rule_hooks", "hooks"), quietly("forms", "forms"), quietly("portfolios", "portfolios"), quietly("my", "sections"), quietly("card_apps", "apps"), quietly("ai_mates", "mates"), quietly("ai_sites", "sites")]);
  return { mates, sites: sites.filter(site => site.read), templates, samples, goals: goals.filter(goal => goal.measure === "manual"), tables, hooks, forms, portfolios, apps: apps.filter(app => app.parts.includes("rule")), places: mine.map(entry => entry.title || entry) };
}

// Opens the builder. -> the number of the saved rule, or 0.
// `keep(rule)` takes the rule instead of the server: a bundle holds its rules itself. `forms` = more forms to choose from.
export async function editRule(given = {}, { hint = "", keep = null, forms = [] } = {}) {
  const lists = await loadLists();
  lists.forms = [...forms, ...lists.forms];
  const draft = openDraft(given);
  draft.when = draft.when.map(event => (event.on === "clock" ? { ...event, days: (event.days || []).map(String) } : event));
  const window_ = document.createElement("dialog");
  window_.className = "dialog wide ru-window";
  let saved = 0;

  function readAll() {
    window_.querySelectorAll("[data-path]").forEach(control => {
      const [place, name] = placeIn(draft, control.dataset.path);
      place[name] = READ[control.dataset.kind](control);
    });
  }

  function render() {
    const scroll = window_.querySelector("form")?.scrollTop || window_.scrollTop;
    const open = new Set([...window_.querySelectorAll("details[open]")].map(part => part.querySelector("[data-path]")?.dataset.path));
    const hasElse = draft.branches.length > 1 && draft.branches.at(-1).isElse;
    window_.innerHTML = html`<form method="dialog"><header><h2>${given.id ? "Изменить правило" : "Новое правило"}</h2><button type="button" class="icon ghost" data-close aria-label="Закрыть">${icon("close")}</button></header>
      ${hint ? html`<p class="ru-hint">${hint}</p>` : ""}${line("Название", html`<input data-path="title" data-kind="text" value="${draft.title}" required maxlength="80">`)}
      ${placePart(draft, lists)}${whenPart(draft, lists)}${draft.branches.map((branch, index) => branchPart(branch, index, draft, lists))}
      <div class="actions"><button type="button" class="ghost" data-ru="branch">+ Иначе если</button>${hasElse ? "" : html`<button type="button" class="ghost" data-ru="else">+ Иначе</button>`}</div>${morePart(draft)}
      <datalist id="ruDays">${DAY_CHOICES.map(([value, title]) => html`<option value="${value}">${title}</option>`)}</datalist>
      <p class="muted">Правило работает с твоими правами: сделает только то, что можешь ты.</p>
      <footer>${flag("enabled", draft.enabled, "включено")}<span class="grow"></span><button type="button" class="ghost" data-close>Отмена</button><button type="button" class="primary" data-ru="save">Сохранить</button></footer></form>`.text;
    window_.querySelectorAll("details").forEach(part => {
      const path = part.querySelector("[data-path]")?.dataset.path;
      part.open = !!path && open.has(path);
    });
    window_.scrollTop = scroll;
  }

  const work = {
    event: () => draft.when.push({ on: isThing(draft) ? "news" : "status" }),
    leaf: list => list.push({ field: "", is: "eq", value: "" }),
    group: list => list.push({ mode: "any", parts: [{ field: "", is: "eq", value: "" }] }),
    pair: list => list.push({ name: "", value: "" }),
    step: list => list.push({ do: "comment", text: "" }),
    branch: () => draft.branches.splice(draft.branches.at(-1).isElse && draft.branches.length > 1 ? -1 : draft.branches.length, 0, { isElse: false, if: openTree({ field: "priority", is: "eq", value: "high" }), do: [{ do: "comment", text: "" }] }),
    else: () => draft.branches.push({ isElse: true, if: openTree(null), do: [{ do: "comment", text: "" }] }),
  };

  async function press(button) {
    const { ru: name, at = "" } = button.dataset;
    readAll();
    if (name === "save") {
      // The question of the window about empty fields comes first, like everywhere.
      if (window_.querySelector("form").reportValidity()) {
        if (keep) {
          keep(closeDraft(draft));
          saved = 1;
        } else {
          ({ id: saved } = await api("rule_save", { ...closeDraft(draft), ...(given.id ? { id: given.id } : {}) }));
          toast("Правило сохранено");
        }
        window_.close();
      }
      return;
    }
    const [place, last] = at ? placeIn(draft, at) : [];
    if (name === "try") {
      await tryAiStep(closeStep(place[last]), draft.projects[0]);
      return;
    }
    if (name === "drop") {
      place.splice(Number(last), 1);
    } else if (name === "up") {
      place.splice(Math.max(0, Number(last) - 1), 0, ...place.splice(Number(last), 1));
    } else {
      work[name](at ? place[last] : null);
    }
    render();
  }

  window_.addEventListener("click", ({ target }) => {
    const button = target.closest("[data-ru], [data-close], [data-word]");
    if (button?.dataset.close !== undefined) {
      window_.close();
    } else if (button?.dataset.word) {
      const field = window_.querySelector(`[data-path="${button.dataset.into}"]`);
      field.setRangeText(`{${button.dataset.word}}`, field.selectionStart ?? field.value.length, field.selectionEnd ?? field.value.length, "end");
      field.focus();
    } else if (button) {
      attempt(() => press(button));
    }
  });
  // A field, an event or a step of another kind needs other controls.
  window_.addEventListener("change", ({ target }) => {
    if (target.dataset.again === undefined) {
      return;
    }
    const before = target.dataset.path.endsWith(".do") ? placeIn(draft, target.dataset.path) : null;
    readAll();
    if (before) {
      Object.assign(before[0], before[0].do === "ai" ? newAiStep(isThing(draft)) : structuredClone(NEW_STEP[before[0].do] || {}));
    }
    // «Сменился на…» of the former event must not stay behind.
    if (/^when\.\d+\.on$/.test(target.dataset.path)) {
      const [place, last] = placeIn(draft, target.dataset.path.slice(0, -3));
      place[last] = { on: target.value, ...(target.value === "clock" ? { every: "week", days: ["1"], time: "09:30", each: !isThing(draft) } : {}) };
    }
    if (target.dataset.path === "about") {
      draft.when = [{ on: isThing(draft) ? "news" : "added" }];
      draft.branches = [{ isElse: false, if: openTree(null), do: [{ do: "notify", people: ["@lead"], text: "" }] }];
    }
    render();
  });
  document.body.append(window_);
  render();
  window_.showModal();
  await new Promise(resolve => {
    window_.addEventListener("close", resolve, { once: true });
  });
  window_.remove();
  return saved;
}
