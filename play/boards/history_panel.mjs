// The panel of the history: versions with what can be done with them, and the log of the board by days and people, each row a way to its
// place.
import { BLOCK_FIELDS } from "./shared/kinds.mjs";
import { shortText, TYPE_LABEL } from "./shared/objects.mjs";
import { call, isGuest } from "./api.mjs";
import { element, formDialog, fullTime, iconButton, openDialog, openMenu, toast } from "./dom.mjs";
import { ticksFor } from "./closed_ticks.mjs";
import { button, choose, guarded } from "./page_parts.mjs";
import { writerWords } from "./murka.mjs";

const TOGETHER_MS = 60000;
const LISTED = 100;
const FIELD_LABEL = {
  text: "текст", x: "место", y: "место", width: "размер", height: "размер", color: "цвет", frame: "рамка", z: "слой", shape: "форма",
  resolved: "вопрос", item: "запись трекера", fromId: "связь", toId: "связь", locked: "замок", group: "группа", order: "порядок",
  textSize: "вид текста", bold: "вид текста", align: "вид текста", style: "вид линии", italic: "вид текста", underline: "вид текста",
  strike: "вид текста", highlight: "вид текста", textColor: "вид текста", bullets: "вид текста", valign: "вид текста", font: "вид текста",
  strokeColor: "обводка", stroke: "обводка", lineWidth: "толщина", opacity: "прозрачность", angle: "поворот", flipX: "отражение",
  flipY: "отражение", crop: "обрезка", hidden: "видимость", tags: "метки", notes: "заметки", body: "текст", bends: "линия", rows: "строки",
  columns: "колонки", lockedBy: "замок", file: "файл",
};

export const wordsOfFields = fields => [...new Set(fields.map(name => (name.startsWith("votes.") ? "голос" : name.startsWith("react.")
  ? "отметка"
  : FIELD_LABEL[name] || BLOCK_FIELDS[name]?.label)).filter(Boolean))];

const whatOf = ({ set }) => (set.type ? [`новое: ${TYPE_LABEL[set.type]}`] : "deleted" in set
  ? [set.deleted ? "удаление" : "возврат из корзины"] : wordsOfFields(Object.keys(set)));

const dayOf = moment => new Date(moment).toLocaleDateString("ru", { day: "numeric", month: "long" });

// ---------------------------------------------------------------- versions

function versionMenu(side, version, anchor) {
  const { screen, store } = side;
  openMenu(anchor, [
    { name: "version-look", icon: "eye", label: "Посмотреть", run: () => screen.viewVersion(version) },
    store.may.copy === false || isGuest() ? null : { name: "version-copy", icon: "copy", label: "Открыть отдельной доской",
      run: guarded(async () => {
        const ticks = await ticksFor({ board: screen.boardId, version: version.id });
        formDialog("Новая доска из версии", [ticks.node, element("input", { name: "title", maxlength: 120, "aria-label": "Название",
        value: `${store.board.title} (${version.title || fullTime(version.created)})`.slice(0, 120) })].filter(Boolean), "Создать", async ({ title }) => {
        const { id } = await call("version_copy", { board: screen.boardId, version: version.id, title,
          closed: ticks.opened() });
        location.hash = `#/${id}`;
        });
      }) },
  ]);
}

async function ruleNode(side) {
  const { store } = side;
  if (isGuest()) {
    return null;
  }
  const { restore, label, may, by_studio: byStudio } = await call("version_rule", { board: store.boardId });
  store.mayRestore = may;
  if (store.me.level !== "manage" || byStudio) {
    return element("p", { class: "muted", "data-part": "version-rule" }, `Возвращают версии: ${label}`);
  }
  return element("label", { class: "field", "data-part": "version-rule" }, element("span", {}, "Возвращают версии"),
    choose([["edit", "все, кто меняет доску"], ["manage", "только владельцы"]], restore, value => guarded(() => call("version_rule_set",
      { board: store.boardId, restore: value }), "Сохранено")(), { "data-action": "version-rule" }));
}

function saveForm(side) {
  const input = element("input", { name: "title", maxlength: 100, placeholder: "Например: до переделки меню",
    "aria-label": "Название версии",
    required: true });
  const submit = element("button", { type: "submit", class: "primary" }, "Сохранить версию");
  return element("form", { class: "composer", onsubmit: async event => {
    event.preventDefault();
    submit.disabled = true;
    try {
      await call("version_save", { board: side.store.boardId, title: input.value.trim() });
      toast("Версия сохранена");
      side.fill();
    } catch (error) {
      toast(error.message, { isBad: true });
      submit.disabled = false;
    }
  } }, input, submit);
}

const versionRow = (side, version) => element("li", {}, element("button", { type: "button", class: "row", "data-version": version.id,
  onclick: () => side.screen.viewVersion(version) }, element("b", {}, version.title || "Автоматическая"),
element("span", { class: "muted" }, `${fullTime(version.created)} · ${writerWords(version.author_name)} · ${version.objects} об.`)),
iconButton("more", "Что сделать с версией", event => versionMenu(side, version, event.currentTarget), { "data-action": "version-menu" }));

// ---------------------------------------------------------------- the log

// Changes of one person that came together read as one line; the lines stand under their day.
export function groupChanges(changes) {
  const groups = [];
  for (const change of changes) {
    const last = groups.at(-1);
    if (last && last.author === change.author_name && last.created - change.created < TOGETHER_MS
        && dayOf(last.created) === dayOf(change.created)) {
      last.changes.push(change);
    } else {
      groups.push({ author: change.author_name, created: change.created, changes: [change] });
    }
  }
  return groups;
}

function journal(side, changes, person) {
  const { store, screen } = side;
  const nodes = [];
  let day = "";
  for (const group of groupChanges(changes.filter(change => !person || change.author_name === person))) {
    if (dayOf(group.created) !== day) {
      day = dayOf(group.created);
      nodes.push(element("li", { class: "journalday" }, day));
    }
    const here = [...new Set(group.changes.map(change => change.object))].map(id => store.objects.get(id)).filter(Boolean);
    const target = here[0];
    const place = target?.type === "reply" ? store.objects.get(target.thread) : target;
    nodes.push(element("li", {}, element("button", { type: "button", class: "row", disabled: !place, "data-journal": place?.id || "",
      onclick: () => screen.showObject(place) }, element("b", {}, writerWords(group.author)),
    element("span", {}, [...new Set(group.changes.flatMap(whatOf))].slice(0, 5).join(", ") || "изменение"),
    place ? element("span", { class: "muted" }, `${shortText(place, 50)}${here.length > 1 ? ` и ещё ${here.length - 1}` : ""}`) : null,
    element("span", { class: "muted" }, new Date(group.created).toLocaleTimeString("ru", { hour: "2-digit", minute: "2-digit" })))));
  }
  return nodes;
}

export async function historyPanel(side) {
  const { store, screen } = side;
  const board = store.boardId;
  const [{ versions }, first, rule] = await Promise.all([call("versions", { board }), call("history", { board, limit: LISTED }),
    ruleNode(side)]);
  const changes = [...first.changes];
  const list = element("ul", { class: "rows journal" });
  let person = "";
  const names = () => [["", "Все люди"], ...[...new Set(changes.map(change => change.author_name))].map(name => [name, writerWords(name)])];
  const who = element("div", { class: "actions" });
  const show = () => {
    list.replaceChildren(...journal(side, changes, person));
    who.replaceChildren(choose(names(), person, value => {
      person = value;
      show();
    }, { "aria-label": "Чьи изменения", "data-action": "journal-person" }), button("Подсветить на доске", "highlight",
      guarded(() => screen.catchUp
      .light(!screen.catchUp.isLit, 7)), { class: "ghost small", "aria-pressed": String(!!screen.catchUp?.isLit) }));
  };
  const more = button("Показать раньше", "journal-more", guarded(async () => {
    const answer = await call("history", { board, limit: LISTED, before: changes.at(-1).seq });
    changes.push(...answer.changes);
    more.hidden = answer.changes.length < LISTED;
    show();
  }));
  more.hidden = first.changes.length < LISTED;
  show();
  return [store.canEdit ? saveForm(side) : null, element("h3", {}, "Версии"),
    versions.length ? element("ul", { class: "rows" }, versions.map(version => versionRow(side, version)))
      : element("p", { class: "empty" }, "Версий пока нет. Автоматическая сохраняется сама, когда на доске работают."), rule,
    element("h3", {}, "Последние изменения"), who, list, more].filter(Boolean);
}

// ---------------------------------------------------------------- who made one object

export async function openInfo(screen, object) {
  const info = await call("object_info", { board: screen.boardId, object: object.id });
  openDialog("Кто создал и правил", element("div", { class: "stack", "data-part": "info" },
    element("p", {}, `${info.type}: ${shortText(object, 80)}`),
    element("p", {}, element("b", {}, "Создано: "),
      `${writerWords(info.author_name) || "неизвестно"}${info.created ? `, ${fullTime(info.created)}` : ""}`),
    element("ul", { class: "rows" }, info.edits.map(edit => element("li", {}, element("div", { class: "row" }, element("b", {}, edit.name),
      element("span", {}, edit.fields.includes("type") ? "создание" : wordsOfFields(edit.fields).slice(0, 5).join(", ") || "изменение"),
      element("span", { class: "muted" }, fullTime(edit.created))))))));
}
