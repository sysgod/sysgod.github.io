// The keys of the calendar, their list with a search and the menu of commands (spec WK-04 «Клавиши»). One table feeds all three.
import { button, make, openDialog } from "./dom.js";
import { ask, cal, clockWords, dayWords } from "./calendar_state.js";
import * as time from "./calendar_time.js";

// [group, keys to show, words, what to do, test of the event]
const plain = (...codes) => event => codes.includes(event.code) && !event.ctrlKey && !event.metaKey && !event.altKey && !event.shiftKey;
const shifted = (...codes) => event => codes.includes(event.code) && event.shiftKey && !event.ctrlKey && !event.metaKey && !event.altKey;
const command = code => event => event.code === code && (event.ctrlKey || event.metaKey) && !event.altKey && !event.shiftKey;

const KEYS = [
  ["Дни", "T", "Сегодня", () => cal.show(cal.view, cal.today()), plain("KeyT")],
  ["Дни", "J или →", "Дальше", () => cal.step(1), plain("KeyJ", "ArrowRight")],
  ["Дни", "K или ←", "Назад", () => cal.step(-1), plain("KeyK", "ArrowLeft")],
  ["Дни", ".", "Перейти к дате", () => cal.askDate(), event => event.key === "." || plain("Period")(event)],
  ["Вид", "D", "День", () => cal.show("day"), plain("KeyD")],
  ["Вид", "W или 0", "Неделя", () => cal.show("week"), plain("KeyW", "Digit0")],
  ["Вид", "M", "Месяц", () => cal.show("month"), plain("KeyM")],
  ["Вид", "L", "Список", () => cal.show("list"), plain("KeyL")],
  ["Вид", "1 … 9", "Столько дней рядом", event => cal.showDays(Number(event.code.slice(5))), event => /^Digit[1-9]$/.test(event.code)
    && !event.ctrlKey && !event.metaKey && !event.altKey && !event.shiftKey],
  ["Вид", "Shift E", "Показать или спрятать выходные", () => cal.toggleSetting("has_weekends"), shifted("KeyE")],
  ["Вид", "Shift + и Shift -", "Час выше, час ниже", event => cal.zoom(event.code === "Minus" ? -8 : 8), shifted("Equal", "Minus")],
  ["Вид", "/", "Спрятать или показать левую колонку", () => cal.toggleSide(), plain("Slash")],
  ["Встречи", "C", "Новая встреча", () => cal.startDraft(cal.nextFree()), plain("KeyC")],
  ["Встречи", "E или Enter", "Открыть выбранную", () => cal.focusPanel(), plain("KeyE")],
  ["Встречи", "Ctrl D", "Копия выбранной", () => cal.duplicate(), command("KeyD")],
  ["Встречи", "Ctrl C, Ctrl V", "Скопировать встречу, вставить на открытый день",
    event => (event.code === "KeyC" ? cal.copyChosen() : cal.pasteCopied()), event => ["KeyC", "KeyV"].includes(event.code)
    && command(event.code)(event) && !getSelection().toString()],
  ["Встречи", "Delete", "Удалить выбранные", () => cal.removeChosen(), plain("Delete", "Backspace")],
  ["Встречи", "Y, N, U", "Буду, не буду, возможно", event => cal.answerOpen({ KeyY: "yes", KeyN: "no", KeyU: "maybe" }[event.code]),
    plain("KeyY", "KeyN", "KeyU")],
  ["Встречи", "V", "Войти в ближайший звонок", () => cal.joinNext(), plain("KeyV")],
  ["Встречи", "Shift и нажатие", "Выбрать несколько", null, null],
  ["Время", "S", "Ссылки «выбери время»", () => cal.openLinks(), plain("KeyS")],
  ["Время", "F", "Свободное время нескольких людей", () => cal.findCommon([...cal.people, cal.data.me]), plain("KeyF")],
  ["Время", "Shift C", "Скопировать своё свободное время словами", () => cal.copyFree(), shifted("KeyC")],
  ["Время", "Z", "Посмотреть из другого города", () => cal.peekZone(), plain("KeyZ")],
  ["Прочее", "Ctrl K", "Все команды и поиск встреч", () => openCommands(), command("KeyK")],
  ["Прочее", "Ctrl ,", "Настройки календаря", () => cal.openSettings(), command("Comma")],
  ["Прочее", "R", "Обновить", () => cal.reload(true), plain("KeyR")],
  ["Прочее", "Esc", "Закрыть встречу, снять выбор", () => cal.escape(), plain("Escape")],
  ["Прочее", "?", "Это окно", () => openKeys(), event => event.key === "?" || shifted("Slash")(event)],
];

// A search field eats the first Esc to clear itself; here one Esc closes the window.
const closeOnEscape = (event, close) => {
  if (event.key === "Escape") {
    event.preventDefault();
    close();
  }
};

export function openKeys() {
  const list = make("div", { class: "cal-keys" });
  const draw = words => {
    const typed = words.trim().toLowerCase();
    const found = KEYS.filter(([, keys, label]) => `${keys} ${label}`.toLowerCase().includes(typed));
    const groups = [...new Set(found.map(([group]) => group))];
    list.replaceChildren(...(found.length
      ? groups.map(group => make("section", {}, make("h3", { text: group }),
      make("dl", {}, found.filter(([own]) => own === group).flatMap(([, keys, label]) => [make("dt", {}, make("kbd", { text: keys })),
      make("dd", { text: label })]))))
      : [make("p", { class: "soft", text: "Такой клавиши нет" })]));
  };
  const search = make("input", { type: "search", placeholder: "Найти клавишу", "aria-label": "Найти клавишу", data: { role: "find-key" },
    oninput: () => draw(search.value),
    onkeydown: event => closeOnEscape(event, () => opened.close()) });
  const opened = openDialog("Клавиши календаря", make("div", { class: "dialog-body" }, search, list), { wide: true });
  draw("");
  search.focus();
}

// Commands by words, and below them meetings with these words.
export function openCommands() {
  const list = make("div", { class: "cal-commands", role: "listbox" });
  let timer = 0;
  const commands = KEYS.filter(([, , , run]) => run).filter(([, keys]) => !["1 … 9", "Shift + и Shift -", "Y, N, U", "Ctrl C, Ctrl V",
    "Esc", "Ctrl K"].includes(keys)).map(([, keys, label, run]) => ({ label, note: keys, run: () => run({}) }));
  const draw = (entries, meetings = []) => list.replaceChildren(...entries.map(entry => button(entry.label, () => {
    opened.close();
    entry.run();
  }, { class: "cal-command", data: { command: entry.label } })).map((element, index) => {
    element.append(make("kbd", { text: entries[index].note }));
    return element;
  }), ...meetings.map(entry => button(entry.title, () => {
    opened.close();
    cal.goTo(entry);
  }, { class: "cal-command", icon: "calendar", data: { meeting: entry.title } })).map((element, index) => {
    element.append(make("small",
      { text: `${dayWords(time.dayNumber(meetings[index].start))}${meetings[index].all_day ? "" : `, ${clockWords(meetings[index].start.slice(11))}`}` }));
    return element;
  }), entries.length || meetings.length ? "" : make("p", { class: "soft", text: "Ничего не нашлось" }));
  const search = make("input", { type: "search", placeholder: "Команда или название встречи", "aria-label": "Команда или название встречи",
    data: { role: "command" }, oninput: () => {
    const typed = search.value.trim().toLowerCase();
    const found = commands.filter(entry => entry.label.toLowerCase().includes(typed));
    draw(found);
    clearTimeout(timer);
    if (typed.length > 1) {
      timer = setTimeout(async () => {
        const { entries } = await ask("calendar_find", { text: typed }).catch(() => ({ entries: [] }));
        draw(found, entries.slice(0, 12));
      }, 200);
    }
  }, onkeydown: event => {
    closeOnEscape(event, () => opened.close());
    if (event.key === "Enter") {
      event.preventDefault();
      list.querySelector("button")?.click();
    }
  } });
  const opened = openDialog("Команды", make("div", { class: "dialog-body" }, search, list));
  draw(commands);
  search.focus();
}

// Heard before the keys of the whole wiki: Ctrl K here is a menu of the calendar. Returns what takes the listener away.
export function addKeys() {
  const onKey = event => {
    const isTyping = !!event.target.closest?.("input:not([type=checkbox]), textarea, select, [contenteditable=true]");
    if (document.querySelector("dialog[open], .menu") || event.defaultPrevented || event.isComposing) {
      return;
    }
    if (isTyping && event.key !== "Escape" && !(command("KeyK")(event))) {
      return;
    }
    if (event.target.closest?.("button, a, .cal-event") && ["Enter", "Space"].includes(event.code)) {
      return;
    }
    const found = KEYS.find(([, , , , fits]) => fits?.(event));
    if (found && found[3](event) !== false) {
      event.preventDefault();
      event.stopImmediatePropagation();
    }
  };
  document.addEventListener("keydown", onKey, true);
  return () => document.removeEventListener("keydown", onKey, true);
}
