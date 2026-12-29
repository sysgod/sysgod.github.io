// The text and the subtasks of a record (block W). The text is written by several people at once: what each of them changed is laid together, and
// every former text can be returned. Subtasks stand in named parts and are moved by hand.
import { durationText, fullTime, html, plural, raw, shortDate, toast } from "tracker/base";
import { api, attempt, authorWords, canEdit, isClosed, state } from "tracker/api";
import { avatar, statusPill } from "tracker/views";
import { ask } from "tracker/dialogs";
import { cardNow, openCard } from "tracker/card";
import { showActions } from "tracker/access_kit";
import { wordBox } from "tracker/word_box";
import { splitLines } from "tracker/lines";
import { changed } from "tracker/hooks";

const again = () => openCard(cardNow().item.code, { quiet: true });

// ---------------------------------------------------------------- the text

const writing = { code: "", base: "", text: "" };

export const isWriting = code => writing.code === code;

export function startWriting() {
  const { item } = cardNow();
  Object.assign(writing, { code: item.code, base: item.body || "", text: item.body || "" });
}

export const stopWriting = () => Object.assign(writing, { code: "", base: "", text: "" });

export const bodyBox = item => wordBox({ name: "body", value: isWriting(item.code) ? writing.text : item.body || "", rows: 8, label: "Описание", placeholder: "Описание. / вставит картинку, таблицу, список", more: raw("data-inside data-body") });

document.addEventListener("input", event => {
  if (event.target.matches?.("[data-body]")) {
    writing.text = event.target.value;
  }
});

// Gives false when the text was not kept, so the form stays open with everything typed.
export async function saveBody(text) {
  const { item } = cardNow();
  if (text === writing.base) {
    return true;
  }
  const answer = await attempt(() => api("body_save", { code: item.code, base: writing.base, text }));
  if (answer && answer.body !== text) {
    toast("Пока ты писал(а), текст поправили. Обе правки на месте: проверь");
  }
  return !!answer;
}

export async function showVersions() {
  const { item } = cardNow();
  const { versions } = await api("body_history", { code: item.code });
  if (!versions.length) {
    toast("Описание ещё не меняли");
    return;
  }
  showActions("Прошлые описания", "Нажми, чтобы посмотреть и вернуть.", versions.map(version => [`${fullTime(version.created)}, ${authorWords(version.author)}`, async () => {
    const values = await ask({ title: `До ${fullTime(version.created)}`, button: "Вернуть этот текст", fields: [{ name: "text", title: "Каким был текст", type: "area", value: version.old || "" }] });
    if (values) {
      await api("body_save", { code: item.code, base: item.body || "", text: values.text });
      await again();
      toast("Текст возвращён");
    }
    return false;
  }]));
}

// ---------------------------------------------------------------- subtasks

const row = (child, isMine) => html`<div class="linkline wk-child ${isClosed(child.status) ? "wk-done" : ""}" data-child="${child.code}" ${isMine ? raw('draggable="true"') : ""}>${isMine
  ? html`<button type="button" class="ghost small wk-tick" data-child-done="${child.code}" aria-label="${isClosed(child.status) ? "Открыть снова" : "Готово"}: ${child.title}">${isClosed(child.status) ? "☑" : "☐"}</button>` : ""}
  <a class="grow" href="#/item/${child.code}"><span class="code">${child.code}</span> ${child.title}</a>${child.due_date ? html`<span class="muted">${shortDate(child.due_date)}</span>` : ""}${statusPill(child.status)}
  ${child.assignee ? avatar(child.assignee) : ""}${isMine ? html`<button type="button" class="ghost small" data-child-more="${child.code}" aria-label="Ещё о ${child.code}">⋯</button>` : ""}</div>`;

const FIELD_SUM = ([name, value]) => `${name}: ${Math.round(value * 100) / 100}`;

export function subtasksBlock({ item, subtasks, below }) {
  const parts = [...new Set(subtasks.map(child => child.part || ""))].sort((first, second) => (first ? 1 : 0) - (second ? 1 : 0));
  const isMine = canEdit() && !item.trashed;
  const sums = below ? [below.estimate ? `займут ${durationText(below.estimate)}` : "", below.spent ? `потрачено ${durationText(below.spent)}` : "", ...Object.entries(below.fields).map(FIELD_SUM)].filter(Boolean) : [];
  return html`<section class="wk-children"><h3>Подзадачи ${subtasks.length ? html`<span class="count">${subtasks.filter(child => isClosed(child.status)).length}/${subtasks.length}</span>` : ""}</h3>
    ${sums.length ? html`<p class="muted wk-below">Вместе ${sums.join(", ")}</p>` : ""}
    ${parts.map(part => html`${part ? html`<h4 class="wk-part" data-part="${part}">${part}</h4>` : ""}${subtasks.filter(child => (child.part || "") === part).map(child => row(child, isMine))}`)}
    ${isMine ? html`<form data-cardform="subtask" class="quick"><input name="title" placeholder="+ Подзадача и Enter. Несколько строк: вставь списком" aria-label="Новая подзадача" autocomplete="off"></form>` : ""}</section>`;
}

const askPart = async child => {
  const known = [...new Set(cardNow().subtasks.map(entry => entry.part).filter(Boolean))];
  const values = await ask({ title: `${child.code}: часть списка`, fields: [{ name: "part", title: "Название части", value: child.part || "", hint: known.length ? `Уже есть: ${known.join(", ")}. Пусто = без части` : "Например «Звук». Пусто = без части" }] });
  if (values) {
    await api("item_place", { code: child.code, changes: { part: values.part } });
    await again();
  }
};

function moreOf(code) {
  const { subtasks } = cardNow();
  const index = subtasks.findIndex(child => child.code === code);
  const child = subtasks[index];
  const place = given => async () => {
    await api("item_place", { code, ...given });
    await again();
    return false;
  };
  showActions(`${code}: ${child.title}`, "", [
    index > 0 && ["Выше", place({ before: subtasks[index - 1].code })],
    index < subtasks.length - 1 && ["Ниже", place({ after: subtasks[index + 1].code })],
    ["Часть списка: назвать или сменить", () => askPart(child).then(() => false)],
    ["Кому", async () => {
      const values = await ask({ title: `${code}: кому`, fields: [{ name: "assignee", title: "Исполнитель", value: child.assignee || "", options: [["", "никому"], ...state.start.people.filter(person => person.active).map(person => [person.id, person.name])] }] });
      return values ? place({ changes: { assignee: values.assignee } })() : false;
    }],
    ["Срок", async () => {
      const values = await ask({ title: `${code}: срок`, fields: [{ name: "due_date", title: "Срок", type: "date", value: child.due_date || "" }] });
      return values ? place({ changes: { due_date: values.due_date } })() : false;
    }],
    ["Сделать отдельной записью", place({ parent: "" })],
  ].filter(Boolean));
}

export async function addChildren(text) {
  const { code, project } = cardNow().item;
  const titles = splitLines(text);
  for (const title of titles) {
    await api("add", { type: "task", title, parent: code, ...(project && titles.length > 1 ? { project } : {}) });
  }
  if (titles.length > 1) {
    toast(`Добавлено: ${plural(titles.length, "подзадача", "подзадачи", "подзадач")}`);
  }
  await again();
}

export function partsClick({ dataset }) {
  if (dataset.childDone) {
    const child = cardNow().subtasks.find(entry => entry.code === dataset.childDone);
    attempt(async () => {
      await (isClosed(child.status) ? api("reopen", { code: child.code, reason: "Отметка снята в списке подзадач" }) : api("close", { code: child.code }));
      changed();
      await again();
    });
  } else if (dataset.childMore) {
    moreOf(dataset.childMore);
  } else {
    return false;
  }
  return true;
}

// ---------------------------------------------------------------- moved by hand

let carried = "";
const childAt = event => event.target.closest?.("[data-child], [data-part]");
const clean = () => document.querySelectorAll(".wk-over").forEach(place => place.classList.remove("wk-over"));

document.addEventListener("dragstart", event => {
  carried = event.target.dataset?.child || "";
  if (carried) {
    event.dataTransfer.setData("text/plain", carried);
    event.dataTransfer.effectAllowed = "move";
  }
});
document.addEventListener("dragover", event => {
  const place = carried && childAt(event);
  if (place) {
    event.preventDefault();
    clean();
    place.classList.add("wk-over");
  }
});
document.addEventListener("dragend", () => {
  carried = "";
  clean();
});
document.addEventListener("drop", event => {
  const place = carried && childAt(event);
  if (!place || place.dataset.child === carried) {
    return;
  }
  event.preventDefault();
  event.stopPropagation();
  const code = carried;
  carried = "";
  const { subtasks } = cardNow();
  const target = subtasks.find(child => child.code === place.dataset.child);
  const isLower = target && event.clientY > place.getBoundingClientRect().top + place.offsetHeight / 2;
  attempt(async () => {
    await api("item_place", { code, ...(target ? { [isLower ? "after" : "before"]: target.code } : {}), changes: { part: target ? target.part || "" : place.dataset.part } });
    await again();
  });
}, true);

