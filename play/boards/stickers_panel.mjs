// «+», «Наклейка» and «Значок»: stickers drawn by the studio in packs, the last ones used, emoji with the chosen colour of the skin; signs
// by
// a word and in a colour.
import { ARTS, artName, artParts, findArts, PACKS } from "./shared/sticker_art.mjs";
import { findEmoji, TONES } from "./shared/emoji.mjs";
import { findSigns, signNamed, SIGNS } from "./shared/signs.mjs";
import { strongColor, THEMES } from "./shared/draw.mjs";
import { paintParts } from "./paint.mjs";
import { element } from "./dom.mjs";
import { colorRow, emojiPanel, openPanel, title } from "./look_menus.mjs";
import { preferences } from "./preferences.mjs";

export const ART_SIZE = 140;
const [RECENT, SIGN_COLOR] = ["boards.stickers", "boards.signcolor"];
const MOST_RECENT = 12;
const FACE = 52;
const SPACE = "http://www.w3.org/2000/svg";

function readList() {
  try {
    const list = JSON.parse(localStorage.getItem(RECENT) || "[]");
    return Array.isArray(list) ? list.filter(entry => typeof entry === "string") : [];
  } catch {
    return [];
  }
}

const remember = entry => localStorage.setItem(RECENT,
  JSON.stringify([entry, ...readList().filter(other => other !== entry)].slice(0, MOST_RECENT)));

function artFace(art, run) {
  const canvas = element("canvas", { width: FACE * 2, height: FACE * 2, "aria-hidden": "true" });
  const context = canvas.getContext("2d");
  context.scale(2, 2);
  paintParts(context, artParts({ type: "sticker", id: "", art, x: 1, y: 1, width: FACE - 2, height: FACE - 2 }, THEMES.light),
    { zoom: 2, pictures: () => null, smallest: 0 });
  return element("button", { type: "button", class: "tool art", title: artName(art), "aria-label": artName(art), "data-art": art,
    onclick: () => run({ art }) }, canvas);
}

// run({ emoji } | { art }).
export function stickersPanel(run) {
  const take = look => {
    remember(look.art || look.emoji);
    run(look);
  };
  return ({ refresh }) => {
    const [quick, input, list] = emojiPanel(emoji => take({ emoji }))();
    const arts = names => element("div", { class: "lookrow arts" }, names.map(art => artFace(art, take)));
    const recent = readList().filter(entry => !entry.includes(".") || ARTS.includes(entry));
    const recentRow = element("div", { class: "lookrow arts", "data-look": "recent" },
      recent.map(entry => (entry.includes(".") ? artFace(entry, take)
      : element("button", { type: "button", class: "tool emoji", "aria-label": entry, "data-emoji": entry,
        onclick: () => take({ emoji: entry }) }, entry))));
    const packs = element("div", { class: "artlist" }, Object.entries(PACKS).flatMap(([pack, { label, items }]) => [title(label),
      arts(Object.keys(items).map(name => `${pack}.${name}`))]));
    const found = element("div", { class: "artlist", hidden: true });
    const tones = element("div", { class: "lookrow", role: "group", "aria-label": "Цвет кожи" },
      TONES.map((hand, tone) => element("button", { type: "button",
      class: "tool emoji", "data-look": `tone_${tone}`, "aria-pressed": String(preferences.get("skinTone") === tone),
        "aria-label": tone ? `Цвет кожи ${tone}` : "Обычный цвет",
      onclick: () => {
        preferences.set("skinTone", tone);
        refresh();
      } }, hand)));
    const parts = [recent.length ? title("Недавние") : null, recent.length ? recentRow : null, packs, title("Эмодзи"), tones, quick];
    input.addEventListener("input", () => {
      const words = input.value.trim();
      const names = words ? findArts(words) : [];
      parts.forEach(part => part && (part.hidden = !!words));
      found.hidden = !names.length;
      found.replaceChildren(arts(names));
      list.hidden = !!names.length && !findEmoji(words).length;
    });
    input.placeholder = "Найти: кот, готово, огонь";
    return [input, found, ...parts, list];
  };
}

function signFace({ path }, color) {
  const picture = document.createElementNS(SPACE, "svg");
  Object.entries({ viewBox: "0 0 24 24", width: 26, height: 26, fill: "none", stroke: color, "stroke-width": 1.8, "stroke-linecap": "round",
    "stroke-linejoin": "round",
    "aria-hidden": "true" }).forEach(([name, value]) => picture.setAttribute(name, value));
  const line = document.createElementNS(SPACE, "path");
  line.setAttribute("d", path);
  picture.append(line);
  return picture;
}

// run({ sign, color }); current: the sign that is changed now, or nothing for a new one.
export function signsPanel(theme, run, current = null) {
  let words = "";
  return ({ refresh }) => {
    const color = current?.color || localStorage.getItem(SIGN_COLOR) || "gray";
    const shown = strongColor(color, theme);
    const list = element("div", { class: "signlist" });
    const face = sign => element("button", { type: "button", class: "tool", title: sign.label, "aria-label": sign.label,
      "data-sign": sign.name,
      "aria-pressed": String(current?.sign === sign.name), onclick: () => run({ sign: sign.name, color }) }, signFace(sign, shown));
    const fill = () => {
      const found = words ? findSigns(words) : SIGNS;
      const groups = [...new Set(found.map(({ group }) => group))];
      list.replaceChildren(...(found.length ? groups.flatMap(group =>
        [title(group), element("div", { class: "lookrow" }, found.filter(sign => sign.group === group).map(face))])
        : [element("p", { class: "empty" }, "Такого значка нет")]));
    };
    fill();
    const input = element("input", { type: "search", value: words, placeholder: "Найти: лампа, стрелка, cart", "aria-label": "Найти значок",
      oninput: () => {
      words = input.value;
      fill();
    } });
    return [input, current ? null : colorRow(color, { isStrong: true, isCompact: true, theme, name: "signcolor", run: next => {
      localStorage.setItem(SIGN_COLOR, next || "gray");
      refresh();
    } }), list];
  };
}

export const openSigns = (anchor, theme, run, current) => {
  let build = null;
  return openPanel(anchor, tools => {
    build ||= signsPanel(theme, look => {
      tools.close();
      run(look);
    }, current && signNamed(current.sign) ? current : null);
    return build(tools);
  });
};
