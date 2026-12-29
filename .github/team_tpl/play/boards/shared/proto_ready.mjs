// Ready screens: plain descriptions of parts, the same that an agent sends. A part without a place stands under the one before it.
const GAME_TABS = { part: "game_tabs" };

export const READY_SCREENS = {
  empty: { label: "Пустой", parts: [] },
  lobby: { label: "Лобби игры", isGame: true, parts: [
    { part: "counter", text: "1 250", x: 12, y: 14, width: 112 }, { part: "counter", icon: "gem", text: "80", x: 138, y: 14, width: 100 },
    { part: "icon_button", icon: "gear", x: 330, y: 9 }, { part: "ribbon", text: "Событие недели", y: 84 },
    { part: "round_button", icon: "gift", x: 14, y: 176 }, { part: "round_button", icon: "calendar", x: 316, y: 176 },
    { part: "picture", x: 85, y: 176, width: 220, height: 230 }, { part: "bar_progress", y: 440 },
    { part: "big_button", text: "Играть", y: 500 }, GAME_TABS] },
  play: { label: "Игровой экран", isGame: true, parts: [
    { part: "icon_button", icon: "pause", x: 330, y: 12 }, { part: "timer", x: 14, y: 18 }, { part: "bar_progress", text: "Волна 3", x: 140, y: 19, width: 180 },
    { part: "picture", x: 14, y: 76, width: 362, height: 420 }, { part: "stick", x: 24, y: 536 },
    { part: "round_button", icon: "sword", x: 286, y: 560, width: 80, height: 80 }] },
  reward: { label: "Окно награды", isGame: true, parts: [
    { part: "shade", x: 0, y: 0 }, { part: "stars", y: 82 }, { part: "popup", y: 172 }] },
  shop: { label: "Магазин", isGame: true, parts: [
    { part: "top_bar", text: "Магазин" }, { part: "segments", items: ["Наборы", "Монеты", "Облики"] }, { part: "goods" },
    { part: "big_button", text: "Бесплатно", icon: "video", color: "blue" }, { ...GAME_TABS, value: 0 }] },
  levels: { label: "Путь уровней", isGame: true, parts: [
    { part: "top_bar", text: "Глава 1", items: ["back|", "map|"] }, { part: "level_map", height: 460 }, { part: "big_button", text: "Уровень 4" }] },
  sign_in: { label: "Вход", parts: [
    { part: "avatar", y: 120, width: 96, height: 96 }, { part: "title", text: "С возвращением", align: "center" }, { part: "field", text: "Почта" },
    { part: "password" }, { part: "check" }, { part: "button", text: "Войти", width: 320 }, { part: "text_button", text: "Забыли пароль?" }] },
  list: { label: "Список", parts: [{ part: "top_bar", text: "Друзья" }, { part: "search" }, { part: "chips" }, { part: "list", height: 380 },
    { part: "tab_bar", value: 3 }] },
  settings: { label: "Настройки", parts: [{ part: "top_bar", text: "Настройки" }, { part: "toggle", text: "Звук" },
    { part: "toggle", text: "Музыка", on: false }, { part: "slider" }, { part: "picker" }, { part: "settings" }, { part: "button", text: "Сохранить", width: 320 }] },
  profile: { label: "Профиль", parts: [{ part: "top_bar", text: "Профиль" }, { part: "avatar", width: 110, height: 110 },
    { part: "title", text: "Имя игрока", align: "center", textSize: 24 }, { part: "progress", value: 60 }, { part: "settings" }, { part: "tab_bar", value: 3 }] },
  reading: { label: "Страница", parts: [{ part: "picture", height: 220 }, { part: "title", text: "Заголовок страницы" }, { part: "text", height: 120 },
    { part: "button", text: "Дальше" }, { part: "dots" }] },
};
