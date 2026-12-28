// Stickies sorted into named columns: by colour, tag, author or by the words they share.
import { BOARD_RULES, createObject, PALETTE } from "./objects.mjs";

export const CLUSTER_WAYS = { color: "по цвету", tag: "по меткам", author: "по авторам", words: "по словам" };
export const HEADING = "cluster";   // the name of a heading, so sorting again replaces the old headings
const STEM_LETTERS = 5;
const SHORTEST_WORD = 4;
const MOST_ROWS = 6;
const HEADING_HEIGHT = 40;
const OTHERS = "Остальное";
const EMPTY_WORDS = new Set(("будет было быть весь видно вместо всего всех если есть ещё игрок игрока игроку игроки когда который "
  + "которые кому меня "
  + "много можно надо нужен нужна нужно один одна около очень перед после потом почему просто сделать себя сейчас сколько слишком снова "
  + "такой также тогда только тоже хочется чего через чтобы этого этой этот about from have into that them then there they this what when "
  + "where which with would your").split(" "));

function stemsOf(text) {
  const words = String(text || "").toLowerCase().match(/[a-zа-яё]+/g) || [];
  return new Map(words.filter(word => word.length >= SHORTEST_WORD
    && !EMPTY_WORDS.has(word)).map(word => [word.slice(0, STEM_LETTERS), word]));
}

// The word that most of the free stickies share names the next group, until no word is shared any more.
function byWords(notes) {
  const free = new Map(notes.map(note => [note, stemsOf(note.text)]));
  const groups = new Map();
  while (free.size) {
    const uses = new Map();
    for (const stems of free.values()) {
      stems.forEach((word, stem) => uses.set(stem, [...(uses.get(stem) || []), word]));
    }
    const [best] = [...uses].filter(([, words]) => words.length > 1)
      .sort((first, second) => second[1].length - first[1].length || (first[0] < second[0] ? -1 : 1));
    if (!best) {
      break;
    }
    const [stem, words] = best;
    const title = [...words].sort((first, second) => first.length - second.length)[0];
    const members = [...free.keys()].filter(note => free.get(note).has(stem));
    groups.set(title[0].toUpperCase() + title.slice(1), members);
    members.forEach(note => free.delete(note));
  }
  return free.size ? groups.set(OTHERS, [...free.keys()]) : groups;
}

// Map title -> stickies. The order of the groups: the largest first, what fits nowhere last.
export function groupsOf(notes, by) {
  if (by === "words") {
    return byWords(notes);
  }
  const nameOf = {
    color: note => PALETTE[note.color || "yellow"]?.label || note.color,
    tag: note => (note.tags?.length ? note.tags[0].split("|")[0] : "Без метки"),
    author: note => note.authorName || "Без имени",
  }[by];
  const groups = new Map();
  notes.forEach(note => groups.set(nameOf(note), [...(groups.get(nameOf(note)) || []), note]));
  const isLast = title => title === "Без метки" || title === "Без имени";
  return new Map([...groups].sort((first, second) => isLast(first[0]) - isLast(second[0]) || second[1].length - first[1].length));
}

// Places from the corner x, y: one block per group with its heading above. Returns { places: Map id -> {x, y}, headings, width, height }.
export function layGroups(groups, { x, y, z = 0, frame = "" }) {
  const { gap } = BOARD_RULES;
  const places = new Map();
  const headings = [];
  let left = x;
  let bottom = y;
  for (const [title, notes] of groups) {
    const across = Math.ceil(notes.length / MOST_ROWS);
    const width = Math.max(...notes.map(note => note.width));
    const height = Math.max(...notes.map(note => note.height));
    headings.push(createObject("text", { name: HEADING, text: `${title} · ${notes.length}`, bold: true, textSize: 22, x: left, y,
      width: Math.max(width, across * (width + gap) - gap), height: HEADING_HEIGHT, z: z + headings.length, ...(frame ? { frame } : {}) }));
    notes.forEach((note, index) => {
      const place = { x: Math.round(left + (index % across) * (width + gap)),
        y: Math.round(y + HEADING_HEIGHT + gap / 2 + Math.floor(index / across) * (height + gap)) };
      places.set(note.id, place);
      bottom = Math.max(bottom, place.y + note.height);
    });
    left += across * (width + gap) + gap;
  }
  return { places, headings, width: left - x - gap * 2, height: bottom - y };
}
