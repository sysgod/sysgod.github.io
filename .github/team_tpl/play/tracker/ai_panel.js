// The common assistant of the studio inside the tracker (SK-02): the panel at the side, what is open here, how a change is taken back.
// The panel itself is Tools/ServiceKit/page/assistant_panel.mjs, the service part Tools/Tracker/core/ai_tracker.mjs.
import { changed } from "tracker/hooks";
import { fromIso, toast } from "tracker/base";
import { api, canEdit, projectTitle, state, token, upload } from "tracker/api";
import { cardNow, openCard, openCode } from "tracker/card";
import { ask } from "tracker/dialogs";
import { HEALTH_LABEL, PRIORITY_LABEL } from "tracker/views";
import { putWords } from "tracker/word_box";

export const SCREENS = ["talk", "talks", "shared", "memory", "skills", "mates", "mate", "runs", "run", "timers", "meetings", "sound",
  "usage", "owner", "log", "servers"];
const ASKED_PARTS = { shared: "id", mate: "id", run: "id", sound: "id", talk: "talk" };
const NUMBERED = ["mate", "run"];
const PICKED_LETTERS = 12000;
let panel = null;
let making = null;
let picked = "";
let lastBox = null;

export const isAssistant = () => !!state.start?.assistant?.is_open && canEdit();
const addressOf = hash => `${location.origin}${location.pathname}${hash}`;

// ---------------------------------------------------------------- what the person looks at

const PLACES = [["project", /^#\/project\/([^/?]+)/], ["goal", /^#\/goals\?(?:.*&)?goal=(\d+)/],
  ["portfolio", /^#\/portfolio\?(?:.*&)?id=(\d+)/], ["page", /^#\/page\/(\d+)/],
  ["meeting", /^#\/meeting\/(\d+)/], ["ticket", /^#\/ticket\/(\d+)/], ["client", /^#\/client\/(\d+)/], ["article", /^#\/article\/(\d+)/]];
export function placeHere() {
  const code = openCode();
  if (code) {
    const { title } = cardNow().item;
    return { kind: "item", id: code, title: `${code} ${title}`, ...(picked ? { picked } : {}) };
  }
  for (const [kind, address] of PLACES) {
    const [, id] = location.hash.match(address) || [];
    if (id) {
      const known = decodeURIComponent(id);
      return { kind, id: known, title: kind === "project" ? projectTitle(known) : document.querySelector(".top h1")?.textContent || known,
        ...(picked ? { picked } : {}) };
    }
  }
  return null;
}

// Words chosen in a text or in a field are remembered: a press into the panel takes the choice away.
document.addEventListener("selectionchange", () => {
  const selection = document.getSelection();
  const holder = selection.anchorNode?.parentElement;
  if (holder && !holder.closest(".ai-panel")) {
    picked = holder.closest(".text, .cardbody, main") ? selection.toString().trim().slice(0, PICKED_LETTERS) : "";
  }
});
document.addEventListener("focusin", ({ target }) => {
  lastBox = target.matches?.("textarea:not(.ai-panel *)") ? target : target.closest?.(".ai-panel") ? lastBox : null;
});

// ---------------------------------------------------------------- the way back

const lose = (operation, given) => [{ operation, arguments: given }];
const trashOf = codes => codes.map(code => ({ operation: "trash", arguments: { code } }));
async function fieldsBack({ code, changes }) {
  const { item } = await api("show", { code });
  const empty = value => (Array.isArray(value) ? [] : value && typeof value === "object" ? {} : typeof value === "number" ? 0 : "");
  const before = Object.fromEntries(Object.entries(changes).map(([name, value]) => [name, item[name] ?? empty(value)]));
  if (changes.custom) {
    // An own field that was empty is named too: `call` below keeps every field nobody names.
    before.custom = Object.fromEntries(Object.keys(changes.custom).map(name => [name, item.custom?.[name] ?? empty(changes.custom[name])]));
  }
  return () => lose("set", { code, changes: before });
}
async function thingBack(operation, kind, names, given) {
  if (!given.id) {
    return null;
  }
  const old = (await api(kind, { id: given.id }))[kind];
  return () => lose(operation, { id: given.id, ...Object.fromEntries(names.filter(name => given[name] !== undefined
    && old[name] !== undefined && old[name] !== null).map(name =>
    [name, old[name]])) });
}
const GOAL_FIELDS = ["title", "description", "owner", "parent", "period", "start_date", "due_date", "measure", "unit", "start_value",
  "target_value", "value"];

const BACK = {
  add: async () => answer => trashOf([answer.item.code]),
  add_many: async () => answer => trashOf(answer.items.map(item => item.code)),
  copy: async () => answer => trashOf([answer.item.code]),
  follow_up: async () => answer => trashOf([answer.item?.code].filter(Boolean)),
  set: fieldsBack,
  comment: async () => answer => (answer.id ? lose("comment_edit", { id: answer.id }) : []),
  trash: async ({ code }) => () => lose("restore", { code }),
  project_build: async () => answer => lose("project_trash", { key: answer.key }),
  project_add: async () => answer => lose("project_trash", { key: answer.project.key }),
  own_field_set: async ({ project, field, name }) => {
    const { project: before } = await api("project", { key: project });
    return () => (name || before.custom_fields.some(entry => entry.name === field.name) ? []
      : lose("own_field_remove", { project, name: field.name }));
  },
  section_set: async ({ key, id }) => answer => (id ? [] : lose("section_set", { key, id: answer.id, remove: true })),
  project_update: async () => answer => (answer.id ? lose("project_news_remove", { id: answer.id }) : []),
  goal_save: async given => await thingBack("goal_save", "goal", GOAL_FIELDS, given) || (answer => lose("goal_remove", { id: answer.id })),
  page_add: async () => answer => lose("page_trash", { id: answer.id }),
  page_save: async ({ id }) => {
    const { page } = await api("page", { id });
    return () => lose("page_return", { id, rev: page.rev });
  },
  rule_save: async ({ id }) => answer => (id ? [] : lose("rule_remove", { id: answer.id })),
  client_news_save: async ({ client, id }) => answer => (id ? [] : lose("client_news_save", { client, id: answer.id, remove: true })),
  service_set: async given => {
    const { ticket } = await api("service_ticket", { id: given.id });
    const names = ["title", "state", "priority", "category", "city"].filter(name => given[name] !== undefined
      && ticket.means !== "snoozed");
    return () => (names.length ? lose("service_set", { id: given.id, ...Object.fromEntries(names.map(name => [name, ticket[name]])) })
      : []);
  },
  kb_article_save: async ({ id }) => answer => (id ? [] : lose("kb_article_remove", { id: answer.id })),
};

const TITLES = { add: "Новая запись", add_many: "Новые записи", set: "Изменить запись", comment: "Слова под записью",
  project_build: "Новый проект целиком", own_field_set: "Своё поле проекта",
  section_set: "Раздел проекта", project_update: "Новость проекта", portfolio_update: "Новость портфеля", goal_update: "Новость цели",
    goal_save: "Цель", page_save: "Новый текст страницы",
  page_add: "Новая страница", rule_save: "Правило", meeting_finish: "Итоги встречи и записи", service_answer: "Ответ отправителю",
    service_set: "Изменить заявку",
  client_news_save: "Новость клиенту", kb_article_save: "Статья базы знаний", ai_mate_save: "Свой помощник",
    message_send: "Письмо в студии", link_set: "Связь записей", trash: "В корзину" };
const LABELS = { code: "запись", changes: "что поменять", project: "проект", key: "проект", text: "текст", title: "название",
  titles: "записи", parent: "главная запись", body: "подробности",
  health: "состояние", field: "поле", items: "записи", fields: "поля", sections: "разделы", due_date: "срок", assignee: "кому",
    priority: "важность", base: "было", id: "номер" };

// Fields and lists of an offer in words of the tracker: a person must read what will change, not the letters of a program.
const FIELD_WORDS = { ...LABELS, status: "статус", section: "раздел", tags: "метки", parent: "главная запись", start_date: "начало",
  estimate: "займёт минут",
  priority: "важность", custom: "", name: "название", type: "вид", options: "варианты", subtasks: "подзадачи", add: "добавить",
    at: "когда" };
const VALUE_WORDS = { ...PRIORITY_LABEL, ...HEALTH_LABEL, text: "текст", number: "число", select: "выбор", date: "дата",
  flag: "да или нет", task: "задача", bug: "баг",
  change: "правка", idea: "идея" };
export function sayValue(value) {
  if (Array.isArray(value)) {
    return value.map(entry => sayValue(entry)).join("; ");
  }
  if (value && typeof value === "object") {
    return Object.entries(value).filter(([, entry]) => entry !== "" && entry !== null).map(([name, entry]) => {
      const title = FIELD_WORDS[name] ?? name;
      return title ? `${title}: ${sayValue(entry)}` : sayValue(entry);
    }).join(", ");
  }
  return typeof value === "boolean" ? value ? "да" : "нет" : Object.hasOwn(VALUE_WORDS, value) ? VALUE_WORDS[value] : String(value ?? "");
}

// ---------------------------------------------------------------- the panel

export function openLink(link) {
  if (matchMedia("(max-width: 1000px)").matches) {
    panel.close();
  }
  if (link.startsWith("../")) {
    location.assign(link);
  } else {
    location.hash = link.replace(/^#?/, "#");
  }
}

function insert(text) {
  const box = lastBox?.isConnected ? lastBox : document.querySelector("#comment");
  if (!box) {
    return false;
  }
  putWords(box, `${box.value && box.selectionStart ? "\n" : ""}${text}`);
  return true;
}

async function takePicture({ data, name, type }) {
  const code = openCode();
  if (!code) {
    throw new Error("Открой запись, к которой приложить картинку");
  }
  await upload(code, new File([Uint8Array.from(atob(data), letter => letter.charCodeAt(0))], name, { type }));
  await openCard(code, { quiet: true });
}

// The own fields of a record are laid anew as a whole: the assistant names only the changed ones, the others must stay.
async function call(operation, given) {
  if (operation === "set" && given.changes?.custom) {
    const { item } = await api("show", { code: given.code });
    return api("set", { ...given, changes: { ...given.changes, custom: { ...item.custom, ...given.changes.custom } } });
  }
  return api(operation, given);
}

const linkOf = (operation, given, answer) => (answer.item?.code ? `#/item/${answer.item.code}` : operation === "project_build"
  ? `#/project/${encodeURIComponent(answer.key)}/list`
  : operation === "rule_save" ? `#/rule/${answer.id}` : operation === "ai_mate_save" ? `#/assistant/mate/${answer.id}`
  : operation.startsWith("page_") ? `#/page/${answer.id || given.id}`
  : operation === "goal_save" ? `#/goals?goal=${answer.id}` : operation.startsWith("service_") ? `#/ticket/${given.id}`
  : operation === "kb_article_save" ? `#/article/${answer.id}`
  : operation === "add_many" && given.project ? `#/project/${encodeURIComponent(given.project)}/list` : given.code
  ? `#/item/${given.code}` : "");

// ---------------------------------------------------------------- a recording becomes a meeting of the tracker

const clock = seconds => `${String(Math.floor(seconds / 60)).padStart(2, "0")}:${String(Math.floor(seconds % 60)).padStart(2, "0")}`;
async function keepSound(id) {
  const { sound } = await api("ai_sound", { id });
  if (sound.state !== "done") {
    throw new Error("Расшифровка ещё не готова");
  }
  const nameOf = who => sound.names[who] || state.start.people.find(person => person.id === who)?.name || who || "";
  const transcript = sound.lines.map(line => `${clock(line.from || 0)} ${nameOf(line.who)}: ${line.text}`).join("\n");
  const { points = [], decisions = [], tasks = [] } = sound.summary || {};
  const results = [...(decisions.length ? decisions : points).map(entry => `- ${entry.text}`)].join("\n");
  const [kind, place = ""] = (sound.place || "").split(":");
  const known = kind === "meeting" ? Number(place) : Number(sound.event) || 0;
  const project = kind === "project" ? place : kind === "item" ? (await api("show", { code: place })).item.project || "" : "";
  const values = known ? {} : await ask({ title: "Сохранить встречу", button: "Сохранить",
    text: "Слова и итоги лягут во «Встречи». Дела станут записями проекта, если он выбран и галочка стоит.",
    fields: [{ name: "title", title: "Название", value: sound.title, required: true },
      { name: "project", title: "Проект", value: project, options: [["", "без проекта"],
        ...state.start.projects.filter(entry => entry.status === "active").map(entry => [entry.key, entry.title])] },
      ...(tasks.length ? [{ name: "tasks", title: `Завести дела: ${tasks.length}`, type: "flag", value: true }] : [])] });
  if (!values) {
    return;
  }
  const day = new Date(sound.created).toISOString().slice(0, 10);
  const meeting = known || (await api("meeting_save", { title: values.title, day, project: values.project,
    people: Object.keys(sound.people) })).id;
  await api("meeting_words", { id: meeting, transcript, ...(sound.notes ? { notes: sound.notes } : {}) });
  if (results) {
    const people = state.start.people.map(person => person.id);
    await api("meeting_finish", { id: meeting, results, tasks: values.tasks && values.project
      ? tasks.map(task => ({ title: task.text.slice(0, 100),
      ...(people.includes(task.who) ? { assignee: task.who } : {}), ...(/^\d{4}-\d{2}-\d{2}$/.test(task.due || "")
        && !Number.isNaN(fromIso(task.due).getTime()) ? { due_date: task.due } : {}) })) : [] });
  }
  changed();
  toast("Встреча сохранена", { action: "Открыть", onAction: () => openLink(`#/meeting/${meeting}`) });
}

async function pick(query) {
  const { items } = await api("search", { text: query });
  const wanted = query.toLowerCase();
  return [...state.start.projects.filter(project => project.title.toLowerCase().includes(wanted)).slice(0,
    3).map(project => ({ kind: "project", id: project.key, title: `Проект ${project.title}` })),
    ...items.slice(0, 8).map(item => ({ kind: "item", id: item.code, title: `${item.code} ${item.title}` }))];
}

// «Искать только здесь»: the project of what is open.
function scopesOf(place) {
  const key = place?.kind === "project" ? place.id : place?.kind === "item" ? cardNow()?.item.project : "";
  return key ? [[`project:${key}`, `в проекте ${projectTitle(key)}`]] : [];
}

// An answer worth keeping becomes a page beside the project it was about.
async function keepAnswer(title, text) {
  const [[scope] = []] = scopesOf(placeHere());
  const { id } = await api("page_add", { title: String(title).split("\n")[0].slice(0, 100), body: text,
    ...(scope ? { project: scope.slice(8) } : {}) });
  toast("Страница сохранена", { action: "Открыть", onAction: () => openLink(`#/page/${id}`) });
  changed();
}

async function makePanel() {
  state.groups ||= (await api("groups").catch(() => ({ groups: [] }))).groups;
  const [{ createAssistantPanel }, { openRoom }] = await Promise.all([import("./assistant_panel.mjs"), import("tracker/live")]);
  return createAssistantPanel({ call, openRoom, api: state.config.api || location.origin, token: () => token.get(),
    person: state.start.me.person, place: placeHere, pick, openLink, insert, takePicture,
    keepSound, back: BACK, linkOf, labels: LABELS, sayValue, describe: proposal => TITLES[proposal.operation] || "",
    people: () => state.start.people.filter(person => person.active && !["guest",
      "tester"].includes(person.role)).map(({ id, name }) => ({ id, name })),
    thingsOf: (operation, given, answer) => [answer?.item?.code || given.code].filter(Boolean),
    groups: () => state.groups || [], scopes: scopesOf, keepAnswer, isWorkPlace: key => key.startsWith("project:"),
    placeTitle: key => (key.startsWith("project:") ? `Проект ${projectTitle(key.slice(8))}` : key.replace(/^\w+:/, "")),
    sharedLink: id => addressOf(`#/assistant/shared/${id}`), windowLink: () => addressOf("#/assistant/talk"),
    onOpen: isOpen => document.querySelector("[data-act=ai-toggle]")?.setAttribute("aria-pressed", String(isOpen)),
    onDone() {
      changed();
      if (openCode()) {
        openCard(openCode(), { quiet: true });
      }
    } });
}
export async function panelNow() {
  making ||= makePanel();
  panel ||= await making;
  return panel;
}

export async function openAssistant(given = {}) {
  if (!isAssistant()) {
    toast("Мурка выключена. Включает её владелец студии", { bad: true });
    return null;
  }
  await (await panelNow()).open(given);
  return panel;
}
// The same place goes on with its talk; another one begins a new talk, with the wishes that fit it.
let askedAt = null;
export async function toggleAssistant() {
  if (panel?.isOpen) {
    panel.close();
    return;
  }
  const place = placeHere();
  const here = place ? `${place.kind}:${place.id}` : "";
  const isSame = askedAt === here;
  askedAt = here;
  await openAssistant(isSame ? {} : { screen: "talk", place });
}
// One wish about one place: the question is written in the panel and goes by itself, unless the person has to add words.
export const askAbout = (place, { question, fill = false }) => {
  askedAt = place ? `${place.kind}:${place.id}` : "";
  return openAssistant({ screen: "talk", place, question,
  ...(fill ? {} : { send: true }) });
};

// «#/assistant/run/12», «#/assistant/shared/<id>»: from a link, a notice, a window of its own.
export function openScreen(name, id = "") {
  const screen = SCREENS.includes(name) ? name : "talk";
  return openAssistant({ screen, ...(id && ASKED_PARTS[screen] ? { [ASKED_PARTS[screen]]: NUMBERED.includes(screen) ? Number(id) : id }
    : {}) });
}

export function listenForAnswers() {
  if (isAssistant()) {
    panelNow().then(made => made.listen()).catch(() => {});
  }
}

document.addEventListener("keydown", event => {
  if ((event.ctrlKey || event.metaKey) && event.shiftKey && !event.altKey && event.code === "KeyA" && isAssistant()
    && !document.querySelector("dialog[open]")) {
    event.preventDefault();
    toggleAssistant();
  }
});
