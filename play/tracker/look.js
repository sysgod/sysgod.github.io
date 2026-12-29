// How the tracker looks for one person (block W): theme, density, colours, week, dates, the menu. Kept by the service (prefs.mjs), so a phone and a
// computer look the same. `prefOf(name)` is the way to ask; `setPrefs` saves and draws anew.
import { partsOf, redraw } from "tracker/hooks";
import { html, icon, raw, setDateForm, setToastSeconds, toast } from "tracker/base";
import { api, state } from "tracker/api";

export const prefOf = name => state.start?.prefs?.[name];

const option = (value, title, chosen) => html`<option value="${value}" ${String(value) === String(chosen ?? "") ? raw("selected") : ""}>${title}</option>`;

// ---------------------------------------------------------------- applied to the page

const DARK = "(prefers-color-scheme: dark)";
const darkRules = () => [...document.styleSheets].flatMap(sheet => {
  try {
    return [...sheet.cssRules].filter(rule => rule.media && (rule.wasDark || rule.media.mediaText === DARK));
  } catch {
    return [];
  }
});

// Every block writes its dark colours under one condition; the choice of the person takes the place of the system in all of them.
function applyTheme(theme) {
  for (const rule of darkRules()) {
    rule.wasDark = true;
    rule.media.mediaText = theme === "dark" ? "all" : theme === "light" ? "not all" : DARK;
  }
  document.documentElement.dataset.theme = theme || "";
  document.documentElement.style.colorScheme = theme || "";
}

let applied = "";

// Called at every drawing: the work is done only when something is new.
export function applyLook() {
  const mark = JSON.stringify([state.start?.prefs, document.styleSheets.length]);
  if (mark === applied) {
    return;
  }
  applied = mark;
  const prefs = state.start?.prefs || {};
  applyTheme(prefs.theme);
  const { classList, style } = document.body;
  classList.toggle("wk-compact", prefs.density === "compact");
  classList.toggle("wk-numbers", !!prefs.row_numbers);
  classList.toggle("wk-safe", prefs.colors === "safe");
  classList.toggle("wk-folded", !!prefs.side?.folded);
  style.setProperty("--wk-side", `${prefs.side?.width || 256}px`);
  setDateForm(prefs.date_form || "", prefs.time_zone || "");
  setToastSeconds(prefs.toast_seconds);
}

export async function setPrefs(values) {
  const { prefs } = await api("prefs_set", { values });
  state.start.prefs = prefs;
  applyLook();
  redraw();
}

export const weekStart = () => prefOf("week_start") ?? 1;
export const WEEKDAYS = ["Вс", "Пн", "Вт", "Ср", "Чт", "Пт", "Сб"];
export const weekdays = () => WEEKDAYS.map((_, index) => WEEKDAYS[(index + weekStart()) % 7]);
export const sideOf = () => ({ width: 256, folded: false, order: [], hidden: [], mode: "", ...(prefOf("side") || {}) });

// ---------------------------------------------------------------- the menu: order, what is put away, kinds of work

export const MODES = {
  "": { title: "Всё меню" },
  work: { title: "Работа", names: ["home", "my", "inbox", "messages", "triage", "all", "people", "meetings", "trash"] },
  plans: { title: "Планы", names: ["home", "goals", "portfolios", "workload", "time", "sheets", "report"] },
  know: { title: "Знания", names: ["home", "pages", "tags", "messages", "tables", "help", "forms"] },
  service: { title: "Служба", names: ["inbox", "queues", "service", "clients", "kb", "mail", "forms", "rules"] },
  develop: { title: "Разработка", names: ["dev", "codex", "all", "triage", "report"] },
};
export const lineName = hash => hash.slice(2).replace(/\W/g, ".");
export const nameOfPlace = hash => hash.replace(/^#\//, "").split(/[/?]/)[0];

// Lines of the menu as this person wants them. The page the person stands on is always there, whatever was put away.
export function orderedMenu(entries, base) {
  const { order, hidden, mode } = sideOf();
  const place = entry => {
    const index = order.indexOf(lineName(entry.hash));
    return index < 0 ? order.length + (entry.order || 0) / 1000 : index;
  };
  const allowed = MODES[mode]?.names;
  return entries.filter(entry => base.split("?")[0] === entry.hash || (!hidden.includes(lineName(entry.hash)) && (!allowed || allowed.includes(nameOfPlace(entry.hash)))))
    .sort((first, second) => place(first) - place(second));
}

// What stands above the projects; everything else waits under «Ещё». With 21 lines in a row the projects had gone below the screen.
const USUAL_TOP = ["home", "my", "inbox", "messages", "assistant"];
const ALWAYS_BELOW = ["settings", "help"];
const MORE_OPEN = "tracker_menu_more";
const topOf = () => sideOf().top || USUAL_TOP;

// { top, below, last } for the menu; lists(group) gives the lines of one group in the order of this person. A chosen kind of work is short already.
export function dividedMenu(lists, isOn) {
  const [work, plans, last] = ["", "plans", "last"].map(lists);
  if (sideOf().mode) {
    return { top: [...work, ...plans], more: [], last };
  }
  const inTop = entry => topOf().includes(lineName(entry.hash));
  const isLast = entry => ALWAYS_BELOW.includes(lineName(entry.hash));
  const every = [...work, ...plans, ...last.filter(entry => !isLast(entry))];
  const more = [["", work], ["Планы", plans], ["Для порядка", last.filter(entry => !isLast(entry))]]
    .map(([title, entries]) => ({ title, entries: entries.filter(entry => !inTop(entry)) })).filter(part => part.entries.length);
  return { top: every.filter(inTop), more, last: last.filter(isLast),
    isOpen: localStorage.getItem(MORE_OPEN) === "1" || more.some(part => part.entries.some(isOn)) };
}
document.addEventListener("toggle", event => event.target.matches?.(".sidemore") && localStorage.setItem(MORE_OPEN, event.target.open ? "1" : ""), true);

// ---------------------------------------------------------------- the page «Вид и удобство»

const ZONES = ["Europe/Warsaw", "Europe/Kyiv", "Europe/London", "Europe/Berlin", "Europe/Istanbul", "Asia/Tbilisi", "Asia/Almaty", "Asia/Dubai", "America/Sao_Paulo", "America/New_York", "America/Los_Angeles",
  "Asia/Tokyo", "UTC"];
const CHOICES = {
  theme: ["Тема", [["", "как в системе"], ["light", "светлая"], ["dark", "тёмная"]]],
  density: ["Строки", [["", "обычные"], ["compact", "плотные"]]],
  colors: ["Цвета", [["", "обычные"], ["safe", "понятные при дальтонизме"]]],
  week_start: ["Неделя начинается", [["1", "с понедельника"], ["0", "с воскресенья"], ["6", "с субботы"]]],
  date_form: ["Вид дат", [["", "31 дек."], ["dots", "31.12.2026"], ["iso", "2026-12-31"], ["words", "31 декабря"]]],
  toast_seconds: ["Сколько держится строка внизу", [["", "обычно: 4 секунды"], ["8", "8 секунд"], ["15", "15 секунд"], ["30", "полминуты"], ["60", "минуту"]]],
  mention_follow: ["Позвал через @: в наблюдатели?", [["ask", "спрашивать"], ["always", "всегда добавлять"], ["never", "не добавлять"]]],
};
const USUAL = { week_start: "1", mention_follow: "ask" };
const FLAGS = { row_numbers: "Номера строк в списке и таблице", party: "Маленький праздник, когда закрываешь запись" };

const lineOf = (title, control) => html`<label class="wk-setting"><span>${title}</span>${control}</label>`;

const GROUPS = { "": "Работа", plans: "Планы", last: "Внизу меню" };
export const menuLines = () => partsOf("menu", state.ownMenu || []).filter(entry => GROUPS[entry.group || ""] && entry.title)
  .map(entry => ({ ...entry, name: lineName(entry.hash), group: entry.group || "" }));
const inOrder = lines => {
  const { order } = sideOf();
  return [...lines].sort((first, second) => (order.indexOf(first.name) + 1 || 99) - (order.indexOf(second.name) + 1 || 99));
};

export function lookView() {
  const side = sideOf();
  const lines = menuLines();
  const trials = state.start.trials || {};
  return html`<div class="overview"><section class="panelbox"><h3>Вид</h3><p class="muted">Меняется только у тебя, сразу, на всех твоих устройствах.</p>
    ${Object.entries(CHOICES).map(([name, [title, choices]]) => lineOf(title, html`<select data-look="${name}">${choices.map(([value, words]) => option(value, words, prefOf(name) ?? USUAL[name] ?? ""))}</select>`))}
    ${lineOf("Часовой пояс", html`<select data-look="time_zone">${option("", "как на этом устройстве", prefOf("time_zone"))}${[...new Set([...ZONES, prefOf("time_zone")].filter(Boolean))].map(zone => option(zone, zone, prefOf("time_zone")))}</select>`)}
    ${Object.entries(FLAGS).map(([name, title]) => html`<label class="flag"><input type="checkbox" data-look="${name}" ${prefOf(name) ? raw("checked") : ""}> ${title}</label>`)}</section>
    <section class="panelbox"><h3>Меню слева</h3>${lineOf("Показывать", html`<select data-look="side.mode">${Object.entries(MODES).map(([name, { title }]) => option(name, title, side.mode))}</select>`)}
    ${lineOf("Ширина", html`<input type="range" min="180" max="420" step="10" value="${side.width}" data-look="side.width" aria-label="Ширина меню">`)}
    <label class="flag"><input type="checkbox" data-look="side.folded" ${side.folded ? raw("checked") : ""}> Свернуть до значков</label>
    <div class="wk-sidelines">${Object.entries(GROUPS).map(([group, words]) => html`<h4 class="wk-part">${words}</h4>${inOrder(lines.filter(entry => entry.group === group)).map(({ name, title }, index) => html`<div class="linkline"><label class="flag grow"><input type="checkbox" data-look-line="${name}" ${side.hidden.includes(name) ? "" : raw("checked")}> ${title}</label><button type="button" class="ghost small" data-act="side-top" data-name="${name}" ${ALWAYS_BELOW.includes(name) ? raw("disabled") : ""}
      aria-pressed="${topOf().includes(name)}">${topOf().includes(name) ? "Убрать в «Ещё»" : "Поднять наверх"}</button><button type="button" class="ghost small" data-act="side-up" data-name="${name}" ${index ? "" : raw("disabled")} aria-label="Выше: ${title}">↑</button></div>`)}`)}</div>
    <button type="button" class="ghost" data-act="side-usual">Вернуть обычное меню</button></section>
    <section class="panelbox"><h3>Попробовать раньше всех</h3>${Object.entries(trials).map(([name, title]) => html`<label class="flag"><input type="checkbox" data-look-trial="${name}" ${(prefOf("trials") || []).includes(name)
      ? raw("checked") : ""}> ${title}</label>`)}</section></div>`;
}

export function lookChange(target) {
  const { look, lookLine, lookTrial } = target.dataset;
  const value = target.type === "checkbox" ? target.checked : target.value;
  if (look?.startsWith("side.")) {
    setPrefs({ side: { ...sideOf(), [look.slice(5)]: look === "side.width" ? Number(value) : value } }).catch(error => toast(error.message, { bad: true }));
  } else if (look) {
    const isNumber = ["week_start", "toast_seconds"].includes(look);
    setPrefs({ [look]: value === "" ? null : isNumber ? Number(value) : value }).catch(error => toast(error.message, { bad: true }));
  } else if (lookLine) {
    const { hidden } = sideOf();
    setPrefs({ side: { ...sideOf(), hidden: value ? hidden.filter(name => name !== lookLine) : [...hidden, lookLine] } }).catch(error => toast(error.message, { bad: true }));
  } else if (lookTrial) {
    const trials = (prefOf("trials") || []).filter(name => name !== lookTrial);
    setPrefs({ trials: value ? [...trials, lookTrial] : trials }).catch(error => toast(error.message, { bad: true }));
  } else {
    return false;
  }
  return true;
}

export const LOOK_ACTIONS = {
  "side-fold": () => setPrefs({ side: { ...sideOf(), folded: !sideOf().folded } }),
  "side-usual": () => setPrefs({ side: null }),
  "side-top": ({ name }) => setPrefs({ side: { ...sideOf(), top: topOf().includes(name) ? topOf().filter(entry => entry !== name) : [...topOf(), name] } }),
  async "side-up"({ name }) {
    const lines = menuLines();
    const { group } = lines.find(line => line.name === name);
    const names = inOrder(lines.filter(line => line.group === group)).map(line => line.name);
    const index = names.indexOf(name);
    names.splice(index - 1, 0, ...names.splice(index, 1));
    await setPrefs({ side: { ...sideOf(), order: [...names, ...inOrder(lines.filter(line => line.group !== group)).map(line => line.name)] } });
  },
};

export const foldButton = () => html`<button type="button" class="ghost icon notphone" data-act="side-fold" title="Свернуть или раскрыть меню" aria-label="Свернуть или раскрыть меню">${icon("menu", 16)}</button>`;

// ---------------------------------------------------------------- a small feast

export function feast() {
  if (!prefOf("party") || matchMedia("(prefers-reduced-motion: reduce)").matches) {
    return;
  }
  const place = Object.assign(document.createElement("div"), { className: "wk-feast", ariaHidden: "true" });
  place.innerHTML = Array.from({ length: 24 }, (_, index) => `<i style="--turn:${index * 15}deg;--far:${90 + (index * 37) % 90}px;--tone:var(--c${index % 6 + 1})"></i>`).join("");
  document.body.append(place);
  setTimeout(() => place.remove(), 1400);
}
