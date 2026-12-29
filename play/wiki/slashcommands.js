// What "/" can do besides adding a block: act on the block it is typed in, turn it into another kind, give it a colour. Shown only for
// typed words, so the first look at the menu stays short; what a person takes often stands first there.
import { openAssistant } from "./ai_wiki.js";
import { scanPaper } from "./ai_scan.js";
import { dictate, openWords } from "./ai_words.js";
import { state } from "./state.js";
import { COLOURS } from "./markdown.js";
import { BLOCK_KINDS, findKinds } from "./rows.js";

const USED = "wiki_used_blocks";
const USED_SHOWN = 4;
const USED_KEPT = 40;
const COLOUR_WORDS = { gray: "Серый", brown: "Коричневый", orange: "Оранжевый", yellow: "Жёлтый", green: "Зелёный", blue: "Синий",
  purple: "Фиолетовый", pink: "Розовый", red: "Красный" };
const ACTIONS = [
  { id: "aiwords", label: "Мурка с этим блоком", icon: "murka", words: "ии ai исправить короче перевести", run: (tools, row) => openWords(row.element, row) },
  { id: "aivoice", label: "Продиктовать", icon: "audio", words: "голос диктовка voice dictate", run: () => dictate() },
  { id: "aipaper", label: "Снять бумагу словами", icon: "text", words: "скан фото распознать текст scan ocr", run: (tools, row) => scanPaper(text => {
    const { editor } = state.screen;
    editor.remember();
    editor.addMarkdown(row, text);
    editor.changed();
  }) },
  { id: "aipicture", label: "Нарисовать картинку", icon: "image", words: "картинка ии draw picture ai",
    run: () => openAssistant({ screen: "talk", question: "Нарисуй картинку: " }) },
  { id: "duplicate", label: "Копия блока", icon: "copy", words: "дублировать duplicate copy", run: (tools, row) => tools.selection.duplicate([row]) },
  { id: "move", label: "Перенести на другую страницу", icon: "move", words: "move to", run: (tools, row) => tools.moveToPage([row]) },
  { id: "delete", label: "Удалить блок", icon: "trash", words: "убрать delete remove", run: (tools, row) => tools.selection.remove([row]) },
  { id: "comment", label: "Обсудить блок", icon: "comment", words: "комментарий comment", run: (tools, row) => tools.comment(row, "") },
  { id: "copylink", label: "Ссылка на этот блок", icon: "link", words: "скопировать copy link", run: (tools, row) => tools.copyBlockLink(row) },
  { id: "topage", label: "Превратить в страницу", icon: "page", words: "turn into page", run: (tools, row) => tools.extras.toPage([row]) },
];

const readUsed = () => {
  try {
    return JSON.parse(localStorage.getItem(USED)) || [];
  } catch {
    return [];
  }
};
export const noteUsed = id => localStorage.setItem(USED, JSON.stringify([id, ...readUsed()].slice(0, USED_KEPT)));

// The most often and the most recently taken kinds: every use counts, a newer one a little more.
export function usedKinds() {
  const scores = new Map();
  readUsed().forEach((id, index) => scores.set(id, (scores.get(id) || 0) + 1 + 1 / (index + 1)));
  return [...scores].sort((first, second) => second[1] - first[1]).map(([id]) => BLOCK_KINDS.find(entry => entry.id === id)).filter(Boolean)
    .slice(0, USED_SHOWN);
}

const fits = (entry, typed) => {
  const all = `${entry.label} ${entry.words}`.toLowerCase();
  return typed.split(" ").every(part => all.split(/\s+/).some(word => word.startsWith(part)));
};

// tools: { selection, extras, moveToPage(rows), comment(row, quote), copyBlockLink(row) }
export function slashEntries(typed, row, tools) {
  const words = typed.trim().toLowerCase();
  const kinds = findKinds(words).map(entry => ({ ...entry, kind: entry }));
  if (!words) {
    const used = usedKinds();
    return [...used.map((entry, index) => ({ ...entry, kind: entry, group: index ? "" : "Часто берёте", isUsed: true })), ...kinds];
  }
  if (words.length < 3) {
    return kinds;
  }
  const actions = ACTIONS.map(action => ({ ...action, act: () => action.run(tools, row) }));
  const colours = [{ id: "colour-none", label: "Обычный цвет", words: "default color", swatch: "", colour: "" },
    ...COLOURS.flatMap(name => ["", "_bg"].map(end => ({ id: `colour-${name}${end}`, label: `${COLOUR_WORDS[name]}${end ? " фон" : ""}`,
      words: `цвет color ${name}${end ? " background" : ""}`, swatch: `${name}${end}`, colour: `${name}${end}` })))]
    .map(entry => ({ ...entry, icon: "colour", act: () => tools.selection.paint([row], entry.colour) }));
  const turning = /^(превр\S*|turn\S*)(?: (?:в|into))?(?: (.*))?$/.exec(words);
  const turns = turning ? BLOCK_KINDS.filter(entry => entry.turn && (!turning[2] || fits(entry, turning[2])))
    .map(entry => ({ id: `turn-${entry.id}`, label: `Превратить в: ${entry.label}`, icon: entry.icon, act: () => tools.selection.turnAll([row], entry.turn) })) : [];
  const group = (title, entries) => entries.map((entry, index) => ({ ...entry, group: index ? "" : title }));
  return [...kinds, ...group("С этим блоком", [...actions.filter(entry => fits(entry, words)), ...turns]),
    ...group("Цвет блока", colours.filter(entry => fits(entry, words)))];
}
