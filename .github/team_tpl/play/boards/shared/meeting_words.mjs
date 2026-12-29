// What the page and the service of a meeting call by the same names (block "meeting").
export const NAMELESS = "Без имени";

// Music while a timer runs, made by the page itself (meeting_sound.mjs): no files.
export const TIMER_MUSIC = { calm: "Спокойная", piano: "Клавиши", ticking: "Часы", bright: "Бодрая", waves: "Волны" };

// What the viewers of a common show may use while they look at it.
export const SHOW_TOOLS = { reactions: "Реакции", hand: "Поднять руку", say: "Слова у курсора", laser: "Указка", comment: "Комментарии",
  sticky: "Стикеры" };
export const SHOW_TOOLS_AT_FIRST = ["reactions", "hand", "comment"];

export const CALL_PEOPLE = 25;
export const CALL_CAMERAS = 8;
export const MOST_GROUPS = 30;
export const COUNTDOWN_SECONDS = 5;

// Whole audiences that may be called with «@». The service works out who that is (core/meeting_people.mjs).
export const EVERYONE = { everyone_board: "доска", everyone_space: "пространство" };

// Words at the cursor that send an emoji up, besides being read.
const GREETINGS = [
  ["👋", ["привет", "приветик", "здравствуйте", "добрый день", "всем привет", "пока", "до встречи", "hi", "hello", "bye"]],
  ["👏", ["браво", "молодец", "молодцы", "круто", "отлично", "супер", "здорово", "bravo", "great"]],
  ["🎉", ["ура", "поздравляю", "готово", "победа", "yay", "congrats"]],
  ["❤️", ["спасибо", "спасибо большое", "благодарю", "люблю", "thanks", "thank you"]],
  ["😂", ["ха", "хаха", "ахаха", "лол", "haha", "lol"]],
  ["👍", ["да", "ок", "согласен", "согласна", "хорошо", "ok", "yes"]],
  ["🤔", ["хм", "хмм", "почему", "hmm"]],
];

// The whole line must be the greeting: «да» inside of a sentence is only a word.
export function emojiOfWords(text) {
  const words = String(text).toLowerCase().replaceAll("ё", "е").replace(/[^\p{L}\s]/gu, " ").replace(/\s+/g, " ").trim();
  return GREETINGS.find(([, list]) => list.includes(words))?.[0] || "";
}
