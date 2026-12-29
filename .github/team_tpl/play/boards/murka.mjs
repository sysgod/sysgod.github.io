// The face of Мурка, the studio's assistant: one cat for the three pages, drawn like their other icons (24 x 24, a line). The owner may set
// another sign in the settings: then the page shows that one as it is. Shared file: change it in Tools/ServiceKit/page, then page_files.mjs copy.
export const MURKA_FACE = "M5 4l4 3.500h6L19 4v9c0 4-3.100 7-7 7s-7-3-7-7zM9 12v1.500M15 12v1.500M10.500 16c.5.700 1 .700 1.500 0c.5.700 1 .700 1.500 0";
// "✦" is what stood there before she had a name.
export const isHerFace = look => !look || ["🐱", "✦"].includes(look);

const HELPER = /^assistant(?::0)?$/i;
// "assistant" and "assistant:0" are Мурка herself, "assistant:12" is a helper somebody has made.
export const isMurka = agent => HELPER.test(agent);
// An author as the service keeps it, in words for a person: "Алёна · assistant", "Assistant", "Алёна · murka" (the bot in Telegram).
export function writerWords(author) {
  const [agent, ...before] = String(author || "").split(" · ").reverse();
  const name = isMurka(agent) ? "Мурка" : /^murka$/i.test(agent) ? "Мурка в Telegram"
    : /^assistant:\d+$/i.test(agent) ? "свой помощник" : agent;
  return [...before.reverse(), name].join(" · ");
}
// Before she had a name her answers began with «**Помощник**: »: they stay as they were written and are shown as hers.
export const herWords = text => String(text ?? "").replace(/^\*\*Помощник\*\*: /, "**Мурка**: ");
