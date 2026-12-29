// Ready spaces (spec BD-03 §8): sections with boards made of the shelf of templates. A board without `template` starts empty.
const board = (title, template = "") => ({ title, template });

export const BLUEPRINTS = {
  new_game: { title: "Новая игра", icon: "🎮", about: "От идеи до прототипа: обещание, петля, экраны, проверка с людьми", sections: [
    { name: "Идея", boards: [board("Игра на одной странице", "one_page"), board("Мудборд", "moodboard"),
      board("Разбор чужой игры", "rival")] },
    { name: "Устройство", boards: [board("Петля игры", "core_loop"), board("Экраны", "screen_flow"), board("Экономика", "economy_flow")] },
    { name: "Проверка", boards: [board("Проверка с людьми", "test_plan"), board("Решения", "decision")] }] },
  release: { title: "Выход игры", icon: "🚀", about: "Последние недели: сборка, магазин, ролик, первые числа", sections: [
    { name: "Готовность", boards: [board("Перед выходом", "release_list"), board("Что может сломаться", "risk")] },
    { name: "Магазин", boards: [board("Иконка", "icon_ideas"), board("Кадры ролика", "storyboard")] },
    { name: "После", boards: [board("Числа недели", "numbers_review"), board("Ответы игрокам", "support")] }] },
  team_work: { title: "Работа команды", icon: "🧭", about: "Цели, недели, встречи и разборы в одном месте", sections: [
    { name: "Планы", boards: [board("Цели на квартал", "goals"), board("План недели", "week"),
      board("Работа по столбцам", "kanban_start")] },
    { name: "Встречи", boards: [board("Повестка", "agenda"), board("Ретро", "retro")] }] },
  levels: { title: "Уровни", icon: "🧩", about: "Механики, пачки уровней, разбор трудных мест", sections: [
    { name: "Механики", boards: [board("Разбор механики", "mechanic"), board("Ход уровня", "level_flow")] },
    { name: "Пачки", boards: [board("Уровни 1-10", "level_batch"), board("Уровни 11-20", "level_batch")] },
    { name: "Проверка", boards: [board("Обсуждение проверки", "playtest_talk")] }] },
  art_work: { title: "Вид игры", icon: "🎨", about: "Стиль, герои, заказы рисунков и звука", sections: [
    { name: "Стиль", boards: [board("Мудборд", "moodboard"), board("Лист стиля", "style")] },
    { name: "Герои", boards: [board("Герой", "character")] },
    { name: "Заказы", boards: [board("Заказ рисунков", "art_order"), board("Список звуков", "sound_list")] }] },
  live_game: { title: "Живая игра", icon: "📈", about: "События, опыты, отзывы, сбои", sections: [
    { name: "События", boards: [board("Событие недели", "event_week")] },
    { name: "Опыты", boards: [board("Опыт с двумя версиями", "ab_test")] },
    { name: "Игроки", boards: [board("Отзывы по группам", "reviews"), board("Числа недели", "numbers_review")] },
    { name: "Сбои", boards: [board("Разбор сбоя", "incident")] }] },
};
