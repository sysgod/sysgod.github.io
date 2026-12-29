// The list without a mouse (block W): walking, choosing in a row and one by one, moving, letters for what is done most. And one window with all keys.
import { changed, firstOf, gathered, redraw } from "tracker/hooks";
import { html, toast } from "tracker/base";
import { api, attempt, canEdit, isGuest, state } from "tracker/api";
import { ask, askClose } from "tracker/dialogs";
import { cardNow, openCode } from "tracker/card";
import { showText } from "tracker/access_kit";
import { addLines, goWith, linesOf } from "tracker/list_tools";
import { toggleWide } from "tracker/item_menu";
import { prefOf } from "tracker/look";
import { splitLines } from "tracker/lines";

const LINES = "#content [data-code].row, #content [data-code].tile, #content tr[data-code], #content [data-line]";
const allLines = () => [...document.querySelectorAll(LINES)].filter(line => line.offsetParent);
const linkOf = line => line.matches("a") ? line : line.querySelector("a[href], [data-open]") || line;
let here = "";
let lastPicked = "";

export const lineHere = () => allLines().find(line => (line.dataset.code || line.dataset.line) === here);
const markOf = line => line.dataset.code || line.dataset.line;

export function markHere() {
  document.querySelectorAll(".wk-here").forEach(line => line.classList.remove("wk-here"));
  const line = here && lineHere();
  if (line && (openCode() || document.activeElement === linkOf(line))) {
    line.classList.add("wk-here");
  }
}

function walk(step) {
  const lines = allLines();
  if (!lines.length) {
    return;
  }
  const index = lines.findIndex(line => markOf(line) === (openCode() || here));
  const line = lines[index < 0 ? (step > 0 ? 0 : lines.length - 1) : Math.min(Math.max(index + step, 0), lines.length - 1)];
  here = markOf(line);
  linkOf(line).focus({ preventScroll: true });
  line.scrollIntoView({ block: "nearest" });
  markHere();
  if (openCode() || (prefOf("trials") || []).includes("keys_list")) {
    linkOf(line).click();
  }
}

document.addEventListener("focusin", event => {
  const line = event.target.closest?.(LINES);
  if (line) {
    here = markOf(line);
    markHere();
  }
});

// ---------------------------------------------------------------- choosing

// With Shift everything between the last chosen one and this one gets the same mark.
export function pick(code, isOn, isRange) {
  const codes = allLines().map(line => line.dataset.code).filter(Boolean);
  const [from, to] = [codes.indexOf(lastPicked), codes.indexOf(code)].sort((first, second) => first - second);
  (isRange && from >= 0 ? codes.slice(from, to + 1) : [code]).forEach(entry => state.selected[isOn ? "add" : "delete"](entry));
  lastPicked = code;
  redraw();
}

let isShift = false;
document.addEventListener("click", event => {
  isShift = event.shiftKey;
  const line = event.target.closest?.("#content .row[data-code], #content .tile[data-code]");
  if (line && canEdit() && (event.ctrlKey || event.metaKey || event.shiftKey) && !event.target.closest("input, button")) {
    event.preventDefault();
    event.stopPropagation();
    pick(line.dataset.code, !state.selected.has(line.dataset.code), event.shiftKey);
  }
}, true);

export function pickChange({ dataset, checked }) {
  if (!dataset.pick) {
    return false;
  }
  pick(dataset.pick, checked, isShift);
  return true;
}

// ---------------------------------------------------------------- letters for one record: the open card, or the line the eyes are on

const target = shown => {
  const code = openCode() || here;
  return openCode() ? cardNow()?.item : shown.items.find(item => item.code === code) || (/^[A-Z]-/.test(code) ? { code } : null);
};

async function set(shown, changes, words) {
  const item = target(shown);
  if (!item || !canEdit()) {
    return;
  }
  await api("set", { code: item.code, changes: typeof changes === "function" ? changes(item) : changes });
  toast(`${item.code}: ${words}`);
  window.dispatchEvent(new CustomEvent("tracker:refresh"));
}

async function askSet(shown, title, field, read = value => value) {
  const item = target(shown);
  if (item && canEdit()) {
    const values = await ask({ title: `${item.code}: ${title}`, fields: [{ name: "value", title, value: item[field.name] || "", ...field }] });
    if (values) {
      await set(shown, read(values.value, item), title.toLowerCase());
    }
  }
}

const people = () => [["", "никому"], ...state.start.people.filter(person => person.active).map(person => [person.id, person.name])];
const focusCard = selector => document.querySelector(`#layer ${selector}`)?.focus();
const inCard = (shown, selector) => {
  if (openCode()) {
    focusCard(selector);
  } else if (target(shown)) {
    location.hash = `#/item/${target(shown).code}`;
    setTimeout(() => focusCard(selector), 700);
  }
};

const KEYS = {
  KeyM: ["M", "взять себе", shown => set(shown, { assignee: state.start.me.person }, "теперь твоя")],
  KeyA: ["A", "кому", shown => askSet(shown, "Кому", { options: people(), value: target(shown)?.assignee || "" }, value => ({ assignee: value }))],
  KeyD: ["D", "срок", shown => askSet(shown, "Срок", { type: "date", value: target(shown)?.due_date || "" }, value => ({ due_date: value }))],
  KeyT: ["T", "метки", shown => askSet(shown, "Метки через запятую", { value: (target(shown)?.tags || []).join(", ") }, value => ({ tags: value.split(",").map(entry => entry.trim()).filter(Boolean) }))],
  KeyS: ["S", "новая подзадача", shown => inCard(shown, "[data-cardform=subtask] input")],
  KeyC: ["C", "написать слова", shown => inCard(shown, "#comment")],
  KeyH: ["H", "сердце", async shown => {
    const item = target(shown);
    if (item) {
      await api("like", { target: item.code });
      window.dispatchEvent(new CustomEvent("tracker:refresh"));
    }
  }],
  KeyG: ["G", "готово", async shown => {
    const item = target(shown);
    const values = item && canEdit() ? await askClose(item) : null;
    if (values) {
      await api("close", { code: item.code, ...Object.fromEntries(Object.entries(values).filter(([, value]) => value)) });
      toast(`${item.code} закрыта`);
      window.dispatchEvent(new CustomEvent("tracker:refresh"));
    }
  }],
  KeyL: ["L", "следить или нет", async shown => {
    const item = target(shown);
    if (item) {
      const on = !(item.followers || []).includes(state.start.me.person);
      await api("follow", { code: item.code, on });
      toast(on ? `Следишь за ${item.code}` : `Больше не следишь за ${item.code}`);
      window.dispatchEvent(new CustomEvent("tracker:refresh"));
    }
  }],
  KeyF: ["F", "карточка на весь экран", () => openCode() && toggleWide()],
  KeyX: ["X", "выбрать запись", () => lineHere() && canEdit() && pick(here, !state.selected.has(here), false)],
  KeyR: ["R", "новый раздел", async ({ route }) => {
    const values = route.project && canEdit() ? await ask({ title: "Новый раздел", fields: [{ name: "title", title: "Название", required: true }] }) : null;
    if (values) {
      await api("section_set", { key: route.project, title: values.title });
      goWith(route, { group: "section" });
      changed();
    }
  }],
  KeyI: ["I", "Входящие", () => { location.hash = "#/inbox"; }],
  KeyO: ["O", "Мои", () => { location.hash = "#/my"; }],
};
export const LIST_KEYS = Object.fromEntries(Object.entries(KEYS).map(([code, [, , run]]) => [code, shown => isGuest() ? undefined : run(shown)]));

const OTHER_KEYS = [["N", "новая запись"], ["/", "поиск"], ["Esc", "закрыть карточку"], ["↑ ↓", "по записям"], ["Enter", "открыть запись"], ["Shift + ↑ ↓", "выбирать подряд"], ["Alt + ↑ ↓", "двигать запись выше и ниже"],
  ["Shift + щелчок", "выбрать всё между"], ["Ctrl + щелчок", "выбрать по одной"], ["Ctrl + C", "скопировать выбранные строками"], ["Ctrl + V", "вставить строки записями"], ["Ctrl + Enter", "отправить слова"],
  ["Ctrl + B, I, E, K", "жирный, наклонный, код, ссылка в тексте"], ["?", "это окно"]];

export function showKeys() {
  const more = gathered("keyWords");
  showText({ title: "Клавиши", body: html`<div class="wk-keys">${[...OTHER_KEYS, ...Object.values(KEYS).map(([key, words]) => [key, words]), ...Object.entries(more)].map(([key, words]) => html`<p><kbd>${key}</kbd> ${words}</p>`)}</div>` });
}

const isTyping = event => event.target.matches?.("input:not([type=checkbox]), textarea, select, [contenteditable]");

async function shift(step, shown) {
  const lines = allLines().filter(line => line.dataset.code);
  const index = lines.findIndex(line => line.dataset.code === here);
  const near = lines[index + step];
  if (index >= 0 && near && canEdit()) {
    await firstOf("placeBeside", here, near.dataset.code, step > 0, shown);
  }
}

let shownNow = () => ({ items: [], route: { filter: {} } });
export const watchKeys = read => { shownNow = read; };

document.addEventListener("keydown", event => {
  if (!state.start || document.querySelector("dialog[open]") || isTyping(event) || event.ctrlKey || event.metaKey) {
    return;
  }
  const step = { ArrowDown: 1, ArrowUp: -1 }[event.key];
  if (event.key === "?") {
    event.preventDefault();
    event.stopPropagation();
    showKeys();
  } else if (step && !event.target.closest?.("[data-cell], .timeline, [role=listbox]") && allLines().length) {
    event.preventDefault();
    if (event.altKey) {
      attempt(() => shift(step, shownNow()));
    } else {
      if (event.shiftKey && here && canEdit()) {
        state.selected.add(here);
      }
      walk(step);
      if (event.shiftKey && canEdit()) {
        const kept = here;
        state.selected.add(here);
        redraw();
        here = kept;
        const line = lineHere();
        if (line) {
          linkOf(line).focus({ preventScroll: true });
        }
      }
    }
  }
}, true);

// ---------------------------------------------------------------- many lines from and to the clipboard

document.addEventListener("copy", event => {
  if (state.selected?.size && !isTyping(event) && !String(document.getSelection())) {
    event.preventDefault();
    event.clipboardData.setData("text/plain", linesOf(shownNow().items));
    toast(`Скопировано строк: ${state.selected.size}`);
  }
});

document.addEventListener("paste", event => {
  const text = event.clipboardData.getData("text/plain");
  const quick = event.target.closest?.("form[data-quick]");
  const child = event.target.closest?.("[data-cardform=subtask]");
  const isMany = splitLines(text).length > 1;
  const { route } = shownNow();
  if (quick && isMany) {
    event.preventDefault();
    addLines(route, quick.dataset.field, quick.dataset.value, text);
  } else if (child && isMany) {
    event.preventDefault();
    attempt(() => firstOf("addChildren", text));
  } else if (!isTyping(event) && text.trim() && state.start && canEdit() && route.page === "items" && !openCode() && !document.querySelector("dialog[open]") && ["list", "board", "table"].includes(route.view)) {
    event.preventDefault();
    addLines(route, "", "", text);
  }
});
