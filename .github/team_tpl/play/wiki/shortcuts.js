// The keys of the wiki and the window that names them.
import { make, openDialog } from "./dom.js";
import { actions, addressOf, state } from "./state.js";
import { goUp, startSearch, toggleSide } from "./side.js";
import { goPlaceNumber } from "./places_menu.js";
import { switchTheme } from "./theme.js";

const GROUPS = [
  ["Везде", [["Ctrl K", "Найти страницу"], ["Ctrl P", "Найти страницу"], ["Ctrl Alt N", "Новая страница"], ["Ctrl \\", "Боковая панель"],
    ["Ctrl F", "Найти на странице"],
    ["Ctrl L", "Скопировать ссылку на страницу"], ["Ctrl Shift A", "Мурка"], ["Ctrl [ ]", "Назад и вперёд"], ["Ctrl Shift U", "На уровень выше"],
    ["Ctrl Alt Shift N", "Новое окно"], ["Ctrl Alt O", "Эта страница в новом окне"],
    ["Ctrl Alt P", "Показать слайдами (стрелки листают, Esc заканчивает)"],
    ["Alt T", "Новая вкладка внутри вики"], ["Alt W", "Закрыть вкладку"], ["Alt Shift T", "Вернуть закрытую"], ["Alt 1…9", "Вкладка по номеру"],
    ["Alt нажатие", "Ссылка в новой вкладке"], ["Ctrl Shift 1…9", "Другая студия"],
    ["Ctrl Shift L", "Светлые или тёмные цвета"], ["Ctrl S", "Сохранить сейчас, хотя всё сохраняется само"], ["?", "Это окно"]]],
  ["Текст", [["Ctrl B", "Жирный"], ["Ctrl I", "Курсив"], ["Ctrl U", "Подчёркнутый"], ["Ctrl Shift S", "Зачёркнутый"], ["Ctrl E", "Код"],
    ["Ctrl Shift E", "Формула"], ["Ctrl Shift V", "Вставить без оформления"],
    ["Ctrl K", "Ссылка на выделенном"],
    ["Ctrl Shift H", "Последний цвет"], ["Ctrl Shift M", "Комментарий"], ["Ctrl Z", "Отменить"], ["Ctrl Shift Z", "Вернуть"]]],
  ["Блоки", [["/", "Меню блоков"], ["Enter", "Новый блок"], ["Shift Enter", "Новая строка в блоке"], ["Tab", "Вложить"],
    ["Shift Tab", "Вынуть"], ["Esc", "Выбрать блок"],
    ["Ctrl A", "Весь блок, ещё раз: вся страница"], ["Shift ↑ ↓", "Выбрать несколько"], ["Shift нажатие", "Выбрать от блока до блока"],
    ["Alt Shift нажатие", "Добавить один блок"], ["Alt перенос", "Поставить копию"], ["Пробел", "Картинка на весь экран"],
    ["Ctrl Alt T", "Раскрыть или свернуть всё"], ["Ctrl D", "Копия блока"], ["Ctrl Shift ↑ ↓", "Передвинуть"], ["Ctrl /", "Меню блока"],
    ["Ctrl Enter", "Отметить дело, раскрыть список"],
    ["Ctrl Alt 0…9", "Сменить вид блока"], ["Delete", "Удалить выбранное"]]],
  ["Пока пишете", [["# ## ### ####", "Заголовок"], ["- * +", "Список"], ["1. a. i.", "Список с номерами"], ["[]", "Дело с галочкой"],
    [">", "Сворачиваемый блок"], ["\"", "Цитата"], ["```", "Код"],
    ["---", "Черта"], ["**слово**", "Жирный"], ["*слово*", "Курсив"], ["~~слово~~", "Зачёркнутый"], ["`слово`", "Код"], ["$x$", "Формула"],
    ["@", "Человек, страница, дата, задача"],
    ["[[", "Страница"], ["+имя", "Новая страница"], [":", "Эмодзи"]]],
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
    const newWindow = hash => open(addressOf(hash), "_blank", "noopener,popup,width=1200,height=900");
    const run = work => {
      event.preventDefault();
      work();
    };
    if (isCommand && !event.shiftKey && !event.altKey && ["KeyK", "KeyP"].includes(event.code)) {
      run(startSearch);
    } else if (isCommand && event.altKey && event.shiftKey && event.code === "KeyN") {
      run(() => newWindow("#/"));
    } else if (isCommand && event.altKey && event.code === "KeyO") {
      run(() => newWindow(location.hash || "#/"));
    } else if (isCommand && event.altKey && event.code === "KeyP" && state.screen?.startShow) {
      run(() => state.screen.startShow());
    } else if (isCommand && event.altKey && event.code === "KeyT" && state.screen) {
      run(() => state.screen.toggleAll());
    } else if (isCommand && !event.altKey && !event.shiftKey && ["BracketLeft", "BracketRight"].includes(event.code)) {
      run(() => history[event.code === "BracketLeft" ? "back" : "forward"]());
    } else if (isCommand && event.shiftKey && event.code === "KeyU") {
      run(goUp);
    } else if (isCommand && event.altKey && event.code === "KeyN") {
      run(() => actions.newPage());
    } else if (isCommand && event.code === "Backslash") {
      run(toggleSide);
    } else if (isCommand && !event.shiftKey && event.code === "KeyS") {
      run(() => state.screen?.save());
    } else if (isCommand && !event.shiftKey && !event.altKey && event.code === "KeyF" && state.screen) {
      run(() => state.screen.find());
    } else if (isCommand && event.shiftKey && !event.altKey && /^Digit[1-9]$/.test(event.code) && !isTyping) {
      run(() => goPlaceNumber(Number(event.code.slice(5))));
    } else if (isCommand && event.shiftKey && event.code === "KeyL") {
      run(switchTheme);
    } else if (isCommand && !event.altKey && event.code === "KeyL") {
      run(() => actions.copyLink());
    } else if (event.key === "?" && !isTyping) {
      run(openShortcuts);
    } else if (event.key === "Escape") {
      document.getElementById("app").classList.remove("is-side-open");
    }
  });
}
