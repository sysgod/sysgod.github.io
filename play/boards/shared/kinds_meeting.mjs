// Block "meeting": a button on the board that starts something, the frames of groups, a sticky opened before the others.
import { flag, identifier, list, oneOf, string, whole } from "./rules.mjs";
import { TIMER_MUSIC } from "./meeting_words.mjs";

// What a button does. sign: the picture on it; words: what stands on it until somebody writes their own; needs: whose right it takes on
// the board (core/meeting_state.mjs), nothing = everybody who sees the board. The page keeps what each of them runs in action_hands.mjs.
export const ACTS = {
  timer: { label: "Включить таймер", sign: "⏱", words: "Таймер", needs: "timer" },
  voting: { label: "Начать голосование", sign: "🗳", words: "Голосование", needs: "voting" },
  goto: { label: "Перейти к месту доски", sign: "➜", words: "Дальше", needs: "" },
  template: { label: "Вставить шаблон", sign: "▦", words: "Шаблон", needs: "" },
  hidden: { label: "Закрыть новые стикеры", sign: "🔒", words: "Пишем молча", needs: "hidden" },
  bring: { label: "Позвать всех сюда", sign: "👥", words: "Все сюда", needs: "bring" },
  show: { label: "Начать показ для всех", sign: "▶", words: "Показ", needs: "show" },
  reaction: { label: "Запустить реакцию", sign: "🎉", words: "Ура!", needs: "" },
  helper: { label: "Попросить Мурку", sign: "🐱", words: "Мурка", needs: "" },
};

export const MEETING_KINDS = {
  types: { action: { label: "кнопка", defaults: { width: 240, height: 64, act: "timer", color: "green", text: "" }, traits: [] } },
  fields: {
    act: { rule: oneOf(Object.keys(ACTS)), label: "что делает кнопка" },
    actMinutes: { rule: whole(1, 600), label: "минут у таймера или голосования" },
    actMusic: { rule: oneOf(Object.keys(TIMER_MUSIC)), label: "музыка таймера" },
    actVotes: { rule: whole(1, 50), label: "голосов у каждого" },
    actMost: { rule: whole(1, 50), label: "голосов за один объект" },
    actObjects: { rule: list(1000, identifier), label: "за что голосуют" },
    actTarget: { rule: identifier, label: "куда ведёт кнопка" },
    actTemplate: { rule: string(60), label: "номер шаблона с полки" },
    actEmoji: { rule: string(16), label: "какая реакция" },
    isGroup: { rule: flag, label: "рамка одной из групп встречи" },
    shownAt: { rule: whole(0, 100000000000000), label: "стикер личного режима открыт раньше остальных" },
  },
};
