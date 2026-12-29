// An hour for one record: only it is on the screen, its time runs, news wait till the end and are then counted in one line. The hour is kept in
// this browser, so a reload does not lose it.
import { changed } from "tracker/hooks";
import { html, icon, markdown, plural, toast } from "tracker/base";
import { api, attempt, isClosed, state } from "tracker/api";
import { ask, askClose } from "tracker/dialogs";

const KEPT = "tracker_focus";
const LENGTHS = [["25", "25 минут"], ["50", "50 минут"], ["60", "час"], ["90", "полтора часа"]];
const MINUTE_MS = 60000;
let clock = 0;

function kept() {
  try {
    const hour = JSON.parse(localStorage.getItem(KEPT) || "null");
    return hour?.code && Number.isFinite(hour.until) && Date.now() < hour.until + 12 * 60 * MINUTE_MS ? hour : null;
  } catch {
    return null;
  }
}

const isHere = () => location.hash.startsWith("#/focus/");
export const isFocused = () => isHere() && !!kept();
export const loadFocus = async ({ id }) => ({ ...(await api("show", { code: id })), hour: kept()?.code === id ? kept() : null });
export const focusTitle = extra => extra?.item?.code || "Час без помех";

function leftWords(until) {
  const left = Math.max(0, until - Date.now());
  return `${String(Math.floor(left / MINUTE_MS)).padStart(2, "0")}:${String(Math.floor(left / 1000) % 60).padStart(2, "0")}`;
}

export function focusView({ item, subtasks = [], hour }) {
  return html`<div class="overview fo-page"><section class="panelbox fo-clock"><b data-focus-left aria-live="off">${hour ? leftWords(hour.until) : "—"}</b><span class="muted" data-focus-words>${hour ? "Вести подождут. Время идёт в запись." : "Час ещё не начат."}</span></section>
    <section class="panelbox"><h2>${item.title}</h2>${markdown(item.body || item.steps || "")}${subtasks.map(child => html`<div class="linkline"><span class="grow">${isClosed(child.status) ? "✓ " : ""}${child.title}</span>${
      isClosed(child.status) ? "" : html`<button type="button" class="ghost small" data-act="focus-subtask" data-code="${child.code}">Готово</button>`}</div>`)}</section>
    <form class="panelbox dv-try" data-form="focus-note"><label class="fieldline"><span>Мысль по ходу, ляжет в комментарии</span><textarea name="text" rows="2"></textarea></label><button class="ghost">Записать</button></form>
    <div class="actions"><button type="button" class="primary" data-act="focus-done" data-code="${item.code}">Запись готова</button>${hour ? html`<button type="button" class="ghost" data-act="focus-end">Закончить час</button>` : html`<button type="button" class="ghost" data-act="focus-start" data-code="${item.code}">Начать час</button>`}</div></div>`;
}

async function startHour(code) {
  const values = await ask({ title: "Час без помех", button: "Начать", text: "На экране останется одна запись, пойдёт её время, вести подождут.", fields: [{ name: "minutes", title: "Сколько", options: LENGTHS, value: "50" }] });
  if (values) {
    const { notices } = await api("inbox");
    await api("time_start", { code });
    localStorage.setItem(KEPT, JSON.stringify({ code, until: Date.now() + Number(values.minutes) * MINUTE_MS, inbox: notices.length }));
    location.hash = `#/focus/${code}`;
    changed();
  }
}

async function endHour() {
  const hour = kept();
  localStorage.removeItem(KEPT);
  document.body.classList.remove("focused");
  await api("time_stop");
  const { notices } = await api("inbox");
  const came = Math.max(0, notices.length - (hour?.inbox || 0));
  toast(came ? `Час закончен. За это время ${plural(came, "весть", "вести", "вестей")}` : "Час закончен. Вестей не было");
  location.hash = hour ? `#/item/${hour.code}` : "#/my";
  changed();
}

// The rest of the page steps back while the hour goes; the clock ticks once a second without drawing the page anew.
export function drawFocus() {
  const hour = kept();
  document.body.classList.toggle("focused", isHere() && !!hour);
  clearInterval(clock);
  if (!isHere() || !hour) {
    return;
  }
  const tick = () => {
    const place = document.querySelector("[data-focus-left]");
    if (!place || !isHere()) {
      clearInterval(clock);
      document.body.classList.remove("focused");
      return;
    }
    place.textContent = leftWords(hour.until);
    if (Date.now() >= hour.until && !hour.isTold) {
      hour.isTold = true;
      document.querySelector("[data-focus-words]").textContent = "Время вышло. Закончи или доделай.";
      place.closest(".fo-clock").classList.add("over");
    }
  };
  tick();
  clock = setInterval(tick, 1000);
}

export const focusButton = item => (isClosed(item.status) || state.start.me.kind === "guest" ? "" : html`<button type="button" class="ghost" data-card="focus" data-code="${item.code}">${icon("clock", 16)} Час без помех</button>`);
export const FOCUS_CARD = { focus: ({ code }) => startHour(code) };

export const FOCUS_ACTIONS = {
  "focus-end": () => attempt(endHour),
  "focus-start": ({ code }) => attempt(() => startHour(code)),
  "focus-done": (_, { extra: { item } }) => attempt(async () => {
    const values = await askClose(item);
    if (values) {
      const { text, status, ...fields } = values;
      if (text) {
        await api("comment", { code: item.code, text });
      }
      await (status ? api("set", { code: item.code, changes: { status } }) : api("close", { code: item.code, ...fields }));
      await (kept()?.code === item.code ? endHour() : changed());
    }
  }),
  "focus-subtask": ({ code }) => attempt(async () => {
    await api("close", { code });
    changed();
  }),
};

export const FOCUS_FORMS = {
  "focus-note": (form, { extra: { item } }) => attempt(async () => {
    const text = form.elements.text.value.trim();
    if (text) {
      await api("comment", { code: item.code, text });
      form.reset();
      toast("Записано");
    }
  }),
};
