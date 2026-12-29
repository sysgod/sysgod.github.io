// Small shared pieces of the block «access»: who is who, windows of choice, lines of a list. Used by the pages of people, teams and
// «Управление».
import { html, icon } from "tracker/base";
import { attempt, loadStart, state } from "tracker/api";
import { changed } from "tracker/hooks";
import { option } from "tracker/dialogs";

export const ROLE_TITLE = { owner: "владелец", member: "участник", tester: "тестировщик", guest: "гость" };
export const LEVEL_TITLE = { view: "смотрит", comment: "комментирует", edit: "меняет записи", manage: "ведёт" };
export const nameOf = id => state.start.people.find(person => person.id === id)?.name || id;
export const hasRight = right => (state.start.me.rights || []).includes(right);
export const mayAdmin = () => ["people", "guests", "directory", "keys", "journal"].some(hasRight);
export const members = () => state.start.people.filter(person => person.active);
// Whom work, a project or a group may be given to.
export const workers = () => members().filter(person => person.role !== "guest");
// A window that offers people asks for the list anew: whoever came in a minute ago must be in it.
export const freshPeople = () => loadStart().catch(() => {});
export const freshWorkers = async () => {
  await freshPeople();
  return workers();
};
export const chip = (hash, title, isOn) => html`<a class="chipbutton ${isOn ? "on" : ""}" href="${hash}">${title}</a>`;
export const find = (list, id) => list.find(entry => String(entry.id) === String(id));
export const addressOf = hash => `${location.origin}${location.pathname}${hash}`;

// One line of a list: words on the left, buttons on the right. A button = [data-act, words, {data}, look].
export const lineOf = (words, buttons = []) =>
  html`<div class="linkline accessentry"><span class="grow">${words}</span>${buttons.filter(Boolean).map(([act, title,
  data = {}, look = "ghost"]) => html`<button type="button" class="${look} small" data-act="${act}" ${Object.entries(data).map(([name,
    value]) =>
  html` data-${name}="${value}"`)}>${title}</button>`)}</div>`;

export const thenChanged = run => async (...given) => {
  if (await run(...given) !== false) {
    changed();
  }
};

function openWindow(content, { isWide = false, onClose = () => {} } = {}) {
  const window_ = Object.assign(document.createElement("dialog"), { className: `dialog${isWide ? " wide" : ""}` });
  window_.innerHTML = content.text;
  window_.querySelectorAll("[data-close]").forEach(close => close.addEventListener("click", () => window_.close()));
  window_.addEventListener("close", () => {
    window_.remove();
    onClose();
  });
  document.body.append(window_);
  window_.showModal();
  return window_;
}

export const headOf = title => html`<header><h2>${title}</h2><button type="button" class="icon ghost" data-close
  aria-label="Закрыть">${icon("close")}</button></header>`;

// A row with a list for each person or project; gives { name: level } without the empty ones, or null.
export function askLevels({ title, text = "", rows, levels, button = "Сохранить" }) {
  return new Promise(resolve => {
    let result = null;
    const window_ = openWindow(html`<form method="dialog">${headOf(title)}
      ${text ? html`<p class="muted">${text}</p>` : ""}<div class="accesslist">${rows.map(([id, name, level]) => html`<label
        class="accessrow"><span>${name}</span>
        <select name="${id}">${levels.map(([value, words]) => option(value, words, level))}</select></label>`)}</div>
      <footer><button type="button" class="ghost" data-close>Отмена</button><button
        class="primary">${button}</button></footer></form>`, { onClose: () => resolve(result) });
    window_.querySelector("form").addEventListener("submit", event => {
      result = Object.fromEntries([...new FormData(event.target)].filter(([, level]) => level));
    });
  });
}

// Something to read before a decision; gives true when the button was pressed. Without a button it is only to read.
export function showText({ title, body, button = "", isDanger = false }) {
  return new Promise(resolve => {
    let isAgreed = false;
    const window_ = openWindow(html`<form method="dialog">${headOf(title)}<div class="longlist">${body}</div><footer><button type="button"
      class="ghost"
      data-close>${button ? "Отмена" : "Закрыть"}</button>${button ? html`<button class="${isDanger ? "danger"
        : "primary"}">${button}</button>` : ""}</footer></form>`,
    { isWide: true, onClose: () => resolve(isAgreed) });
    window_.querySelector("form").addEventListener("submit", () => {
      isAgreed = true;
    });
  });
}

export function showActions(title, text, actions) {
  const window_ = openWindow(html`<form method="dialog">${headOf(title)}
    ${text ? html`<p class="muted">${text}</p>` : ""}<div class="actionlist">${actions.map(([name, , isDanger], index) => html`<button
      type="button" class="ghost ${isDanger ? "danger" : ""}"
      data-index="${index}">${name}</button>`)}</div></form>`);
  window_.addEventListener("click", event => {
    const button = event.target.closest("[data-index]");
    if (button) {
      window_.close();
      attempt(async () => {
        if (await actions[Number(button.dataset.index)][1]() !== false) {
          changed();
        }
      });
    }
  });
}

// The text of a table the person chose on this device, or null.
export function pickTable() {
  return new Promise(resolve => {
    const picker = Object.assign(document.createElement("input"), { type: "file", accept: ".csv,text/csv", className: "picktable" });
    picker.addEventListener("change", async () => {
      picker.remove();
      resolve(picker.files[0] ? (await picker.files[0].text()).replace(/^\uFEFF/, "") : null);
    });
    picker.addEventListener("cancel", () => {
      picker.remove();
      resolve(null);
    });
    document.body.append(picker);
    picker.click();
  });
}

// ---------------------------------------------------------------- marks of a form that is not sent yet

// News draw the page anew. Words being typed are kept by app.js; marks and chosen lists are kept here, or a person would save half of
// what they chose and not know. Only forms with a button to send: a list that acts at once keeps nothing.
const MARKS = "select[name], input[type=checkbox][name], input[type=radio][name]";
const kept = new Map();
const isMark = field => field.type === "checkbox" || field.type === "radio";
const markKey = field => JSON.stringify([field.form.dataset.form, field.form.dataset.id, field.form.dataset.kind, field.name,
  isMark(field) ? field.value : ""]);
const mayKeep = field => field.matches(MARKS) && field.form?.dataset.form && field.closest("#content")
  && field.form.querySelector("button:not([type=button])");

document.addEventListener("change", ({ target }) => {
  if (mayKeep(target)) {
    // The choice of one circle takes the choice of the others away.
    const touched = target.type === "radio" ? [...target.form.elements].filter(field => field.name === target.name) : [target];
    touched.forEach(field => kept.set(markKey(field), { form: field.form, value: isMark(field) ? field.checked : field.value }));
  }
});

export function putMarks(root, isFirst) {
  for (const [key, { form }] of [...kept]) {
    if (isFirst || form.dataset.sent !== undefined) {
      kept.delete(key);
    }
  }
  const fields = kept.size ? [...root.querySelectorAll("#content form select, #content form input")].filter(mayKeep) : [];
  for (const field of fields) {
    const mark = kept.get(markKey(field));
    if (mark) {
      field[isMark(field) ? "checked" : "value"] = mark.value;
      mark.form = field.form;
    }
  }
}
