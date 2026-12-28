// The keys of the wiki and the window that names them.
import { make, openDialog } from "./dom.js";
import { actions, state } from "./state.js";
import { startSearch, toggleSide } from "./side.js";

const GROUPS = [
  ["Везде", [["Ctrl K", "Найти страницу"], ["Ctrl P", "Найти страницу"], ["Ctrl Alt N", "Новая страница"], ["Ctrl \\", "Боковая панель"],
    ["Ctrl F", "Найти на странице"],
    ["Ctrl Shift L", "Скопировать ссылку на страницу"], ["Ctrl S", "Сохранить сейчас, хотя всё сохраняется само"], ["?", "Это окно"]]],
  ["Текст", [["Ctrl B", "Жирный"], ["Ctrl I", "Курсив"], ["Ctrl U", "Подчёркнутый"], ["Ctrl Shift S", "Зачёркнутый"], ["Ctrl E", "Код"],
    ["Ctrl K", "Ссылка на выделенном"],
    ["Ctrl Shift H", "Последний цвет"], ["Ctrl Shift M", "Комментарий"], ["Ctrl Z", "Отменить"], ["Ctrl Shift Z", "Вернуть"]]],
  ["Блоки", [["/", "Меню блоков"], ["Enter", "Новый блок"], ["Shift Enter", "Новая строка в блоке"], ["Tab", "Вложить"],
    ["Shift Tab", "Вынуть"], ["Esc", "Выбрать блок"],
    ["Shift ↑ ↓", "Выбрать несколько"], ["Ctrl D", "Копия блока"], ["Ctrl Shift ↑ ↓", "Передвинуть"], ["Ctrl /", "Меню блока"],
    ["Ctrl Enter", "Отметить дело, раскрыть список"],
    ["Ctrl Alt 0…9", "Сменить вид блока"], ["Delete", "Удалить выбранное"]]],
  ["Пока пишете", [["# ## ###", "Заголовок"], ["- или *", "Список"], ["1.", "Список с номерами"], ["[]", "Дело с галочкой"],
    [">", "Сворачиваемый блок"], ["\"", "Цитата"], ["```", "Код"],
    ["---", "Черта"], ["**слово**", "Жирный"], ["*слово*", "Курсив"], ["~~слово~~", "Зачёркнутый"], ["`слово`", "Код"], ["$x$", "Формула"],
    ["@", "Человек, страница, дата, задача"],
    ["[[", "Страница"], [":", "Эмодзи"]]],
];

export function openShortcuts() {
  openDialog("Клавиши", make("div", { class: "dialog-body shortcuts" },
    GROUPS.map(([title, rows]) => make("section", {}, make("h3", { text: title }),
    make("dl", {}, rows.flatMap(([keys, words]) => [make("dt", {}, make("kbd", { text: keys })), make("dd", { text: words })]))))),
      { wide: true });
}

export function addShortcuts() {
  addEventListener("keydown", event => {
    if (!state.me || document.querySelector("dialog[open]") || event.defaultPrevented) {
      return;
    }
    const isCommand = event.ctrlKey || event.metaKey;
    const isTyping = !!event.target.closest?.("input, textarea, select, [contenteditable=true]");
    const run = work => {
      event.preventDefault();
      work();
    };
    if (isCommand && !event.shiftKey && !event.altKey && ["KeyK", "KeyP"].includes(event.code)) {
      run(startSearch);
    } else if (isCommand && event.altKey && event.code === "KeyN") {
      run(() => actions.newPage());
    } else if (isCommand && event.code === "Backslash") {
      run(toggleSide);
    } else if (isCommand && !event.shiftKey && event.code === "KeyS") {
      run(() => state.screen?.save());
    } else if (isCommand && !event.shiftKey && !event.altKey && event.code === "KeyF" && state.screen) {
      run(() => state.screen.find());
    } else if (isCommand && event.shiftKey && event.code === "KeyL") {
      run(() => actions.copyLink());
    } else if (event.key === "?" && !isTyping) {
      run(openShortcuts);
    } else if (event.key === "Escape") {
      document.getElementById("app").classList.remove("is-side-open");
    }
  });
}
