// Emoji of the system for reactions and stickers, with the words they are looked for by.
const GROUPS = {
  "Решение": "👍 да нравится палец|👎 нет не нравится|✅ готово галочка|❌ нет крест отмена|❓ вопрос|❗ важно внимание|⚠️ опасно осторожно"
    + "|⛔ стоп нельзя|🔥 огонь горячо|⭐ звезда лучшее|💯 сто отлично|🚩 флаг|📌 закрепить важное|🔒 замок закрыто|➕ плюс добавить|➖ минус",
  "Лица": "🙂 улыбка|😀 радость смех|😂 смешно смех|😍 люблю нравится|🤔 думаю сомнение|😮 удивление ого|😐 всё равно|🙁 грустно"
    + "|😡 злость|😴 скучно сон|🤯 взрыв сложно|🥳 праздник|😎 круто|🤩 восторг|😬 неловко|🙈 не вижу",
  "Руки и люди": "👏 хлопать браво|🙌 ура|🙏 спасибо просьба|💪 сила|👀 смотрю глаза|🤝 договорились|✋ рука стоп|👋 привет|🫶 сердце руки"
    + "|🧑‍💻 программист|🧑‍🎨 художник|🧑‍🔧 инженер|👥 люди команда|👶 новичок ребёнок",
  "Игра": "🎮 игра|🕹️ управление|🎯 цель|🏆 кубок победа|🥇 первое место|💎 кристалл|🪙 монета|💰 деньги|🎁 подарок награда|📦 "
    + "посылка ящик"
    + "|🔑 ключ|❤️ сердце жизнь|⚡ энергия быстро|🛡️ щит|⚔️ бой|💣 бомба|🎲 случай кубик|🧩 головоломка пазл|👑 корона|🚂 поезд|🏠 "
      + "дом|🏗️ стройка",
  "Работа": "💡 идея лампа|📝 заметка текст|📅 дата календарь|⏰ время часы|⏳ ждём|🐞 баг жук|🔧 починить|🧪 проверка тест|🎨 картинка арт"
    + "|🎵 звук музыка|📈 рост график|📉 падение график|📱 телефон|💬 разговор|🔗 ссылка|🚀 выпуск запуск|🧊 заморожено|🗑️ "
      + "выбросить|🔍 поиск",
  "Стрелки и числа": "➡️ вправо|⬅️ влево|⬆️ вверх|⬇️ вниз|🔄 повтор круг|1️⃣ один|2️⃣ два|3️⃣ три|4️⃣ четыре|5️⃣ пять|🔴 красный|🟡 жёлтый"
    + "|🟢 зелёный|🔵 синий|⚪ белый|⚫ чёрный",
};
// The colour of the skin of hands and people: 0 = the usual yellow one, 1..5 from light to dark.
export const TONES = ["✋", "✋🏻", "✋🏼", "✋🏽", "✋🏾", "✋🏿"];
const SKIN = ["👍", "👎", "👏", "🙌", "🙏", "💪", "✋", "👋", "🫶", "🧑", "👶", "👆", "👇", "👉", "👈", "🤝", "✌", "👌", "🤞"];
export function withTone(emoji, tone) {
  const [first, ...others] = [...emoji];
  return tone && SKIN.includes(first) ? [first, String.fromCodePoint(0x1f3fa + tone), ...others.filter((letter, index) => index || letter !== "\ufe0f")].join("") : emoji;
}

export const QUICK_EMOJI = ["👍", "❤️", "🔥", "😂", "😮", "🤔", "👎", "✅"];
export const EMOJI_GROUPS = Object.entries(GROUPS).map(([title, entries]) => ({ title, entries: entries.split("|").map(entry => {
  const [emoji, ...words] = entry.split(" ");
  return { emoji, words: words.join(" ") };
}) }));

export function findEmoji(query) {
  const words = query.trim().toLowerCase();
  return EMOJI_GROUPS.flatMap(group => group.entries).filter(entry => entry.emoji === words || entry.words.includes(words));
}

const MOST_REACTIONS = 5;

// The field with my reactions after one more press on this emoji.
export function turnReaction(object, person, emoji) {
  const mine = String(object[`react.${person}`] || "").split(" ").filter(Boolean);
  const next = mine.includes(emoji) ? mine.filter(entry => entry !== emoji) : [...mine, emoji].slice(-MOST_REACTIONS);
  return { [`react.${person}`]: next.length ? next.join(" ") : null };
}
