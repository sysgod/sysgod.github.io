// Copied from Tools/Wiki/core by `node Tools/Wiki/cloud/admin.mjs shared`. Change it there.
// Properties of a page: lines of the front matter at the top of the file (spec WK-02 «Страница»). Shared with the page.
//   icon: 🎮   cover: images/x.png or a colour   font: serif | mono   small_text, full_width, locked: true
//   no_spellcheck, no_outline: true   backlinks: open | off   discussions: short | off   cover_y: 30 (which part of the cover is seen, %)
//   page_owner: Алёна   verified_until: 2027-01-31   verified_by: Вадим
export const PAGE_PROPS = ["icon", "cover", "font", "small_text", "full_width", "locked", "page_owner", "verified_until", "verified_by",
  "no_spellcheck", "no_outline", "backlinks", "discussions", "cover_y", "wiki"];
export const FONTS = { "": "Обычный", serif: "С засечками", mono: "Как в коде" };
const FLAGS = ["small_text", "full_width", "locked", "no_spellcheck", "no_outline", "wiki"];
export const DISCUSSIONS = { "": "Раскрыты", short: "Коротко", off: "Выключены" };
export const BACKLINKS = { "": "По нажатию", open: "Раскрыты", off: "Спрятаны" };
const FRONT = /^(\uFEFF?---[ \t]*\r?\n)([\s\S]*?)(\r?\n)?(---[ \t]*(?:\r?\n|$))/;

function frontOf(text) {
  const match = String(text).match(FRONT);
  return match && /^[\w-]+:/.test(match[2]) && match[2].split("\n").length < 199 ? match : null;
}

const clean = value => value.trim().replace(/^(["'])(.*)\1$/, "$2");

// Every "name: value" line of the front matter; a value over several lines keeps its first one.
export function readFront(text) {
  const match = frontOf(text);
  const pairs = {};
  for (const line of match ? match[2].split("\n") : []) {
    const pair = line.match(/^([\p{L}\w-]+):[ \t]*(.*?)\r?$/u);
    if (pair) {
      pairs[pair[1]] = clean(pair[2]);
    }
  }
  return pairs;
}

export function readProps(text) {
  const pairs = readFront(text);
  return Object.fromEntries(PAGE_PROPS.filter(name => pairs[name]).map(name => [name,
    FLAGS.includes(name) ? /^(true|да|yes)$/i.test(pairs[name]) : pairs[name]]));
}

const writeValue = value => {
  const words = String(value).replace(/[\r\n]+/g, " ").trim();
  return /^[\s"'#&*!|>%@`[\]{},?-]|: |\s#|:$/.test(words) ? `"${words.replace(/"/g, "'")}"` : words;
};

// changes: { icon: "🎮", full_width: true, cover: "" }: an empty value or false takes the line away. Other lines stay as they are.
export function setProps(text, changes) {
  const ending = /\r\n/.test(text) ? "\r\n" : "\n";
  const match = frontOf(text);
  let lines = match && match[2] ? match[2].split(/\r?\n/) : [];
  for (const [name, value] of Object.entries(changes)) {
    const at = lines.findIndex(line => line.startsWith(`${name}:`));
    const isGone = value === "" || value === null || value === undefined || value === false;
    const line = isGone ? [] : [`${name}: ${writeValue(value)}`];
    if (at >= 0) {
      lines.splice(at, 1, ...line);
    } else {
      lines = [...lines, ...line];
    }
  }
  const body = match ? text.slice(match[0].length) : text;
  if (!lines.length) {
    return match ? body.replace(/^\r?\n/, "") : text;
  }
  if (match) {
    return `${match[1]}${lines.join(ending)}${ending}${match[4]}${body}`;
  }
  const mark = body.startsWith("\uFEFF") ? "\uFEFF" : "";
  return `${mark}---${ending}${lines.join(ending)}${ending}---${ending}${ending}${body.slice(mark.length)}`;
}
