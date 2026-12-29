// The words of a document as page elements. Everything is built with textContent and checked addresses, there is no innerHTML in this
// folder (page_gate checks). Every element remembers its Markdown (inline.js), so an edited block is written back from the page.
import { imageAddress } from "./api.js";
import { drawSign, ownEmojiPicture } from "./signview.js";
import { icon, make } from "./dom.js";
import { linePieces, NOTHING, sourceOf } from "./inline.js";
import { ownDate } from "./ownclock.js";
import { inlineTokens, pathInCode, plainText, resolveTarget } from "./markdown.js";

export const pageAddress = (path, anchor = "") => `#/page/${encodeURIComponent(path)}${anchor ? `/${encodeURIComponent(anchor)}` : ""}`;
export const itemAddress = code => `../tracker/#/item/${encodeURIComponent(code)}`;
export const isWebAddress = target => /^https?:\/\//i.test(target);

// A piece that is one whole for the caret: it is taken away with one press, its words are not edited letter by letter.
function whole(element, raw) {
  sourceOf.set(element, raw);
  element.contentEditable = "false";
  return element;
}

function renderLink(token, context) {
  if (token.isMention && isWebAddress(token.target)) {
    const sign = make("i", { class: "mention-sign", data: { site: token.target } }, icon("globe"));
    context.onSite?.(sign, token.target);
    return whole(make("a", { class: "site-mention", href: token.target, target: "_blank", rel: "noopener noreferrer" }, sign, plainText(token.children)), token.raw);
  }
  const children = renderTokens(token.children, context);
  const isAuto = token.raw === token.target;
  const data = { target: token.target, ...(isAuto ? { isAuto: "1" } : {}) };
  if (isWebAddress(token.target) || /^mailto:/i.test(token.target)) {
    return make("a", { href: token.target, target: "_blank", rel: "noopener noreferrer", data }, children);
  }
  if (context.publicLink && /^public:\d+$/.test(token.target)) {
    return make("a", { href: context.publicLink(token.target.slice(7)), class: "page-link" }, children);
  }
  const resolved = resolveTarget(token.target, context.path);
  const known = resolved && (resolved.path === context.path ? { path: context.path } : context.links?.[resolved.path.toLowerCase()]);
  if (known) {
    return make("a", { href: pageAddress(known.path, resolved.anchor), class: "page-link", title: known.title, data }, children);
  }
  const file = resolved && context.images?.[resolved.path.toLowerCase()];
  return file ? make("a", { href: "#", class: "file-link", data: { ...data, file } }, children)
    : make("span", { class: "missing-link", data,
      title: resolved ? `Этого файла нет в вики: ${resolved.path}` : "Такие ссылки вики не открывает" }, children);
}

// Sizes of pictures seen before: the page keeps their place while they load, so the words do not jump from under a finger.
const SIZES = "wiki_picture_sizes";
const SIZES_LIMIT = 400;
let sizes = null;
function knownSizes() {
  try {
    sizes ??= new Map(JSON.parse(localStorage.getItem(SIZES) || "[]"));
  } catch {
    sizes = new Map();
  }
  return sizes;
}

function keepSize(id, { naturalWidth: width, naturalHeight: height }) {
  if (!width || String(knownSizes().get(id)) === String([width, height])) {
    return;
  }
  sizes.set(id, [width, height]);
  try {
    localStorage.setItem(SIZES, JSON.stringify([...sizes].slice(-SIZES_LIMIT)));
  } catch {
    // Without room for it the pictures only take their place later.
  }
}

export function pictureOf(target, alt, context) {
  const resolved = resolveTarget(target, context.path);
  const id = resolved && context.images?.[resolved.path.toLowerCase()];
  if (!id) {
    const words = [icon("image"), make("span", { text: alt || target })];
    return isWebAddress(target) ? make("a", { class: "image-place", href: target, target: "_blank", rel: "noopener noreferrer" }, words)
      : make("span", { class: "image-place", title: `Картинки нет в вики: ${target}` }, words);
  }
  const [width, height] = knownSizes().get(id) || [];
  const image = make("img", { alt, loading: "lazy", class: "is-loading", draggable: "false", width, height });
  image.addEventListener("load", () => {
    image.classList.remove("is-loading");
    keepSize(id, image);
  });
  imageAddress(id).then(address => {
    image.src = address;
  }).catch(() => image.replaceWith(make("span", { class: "image-place" }, icon("image"),
    make("span", { text: `${alt || "Картинка"}: не загрузилась` }))));
  return image;
}

function renderCode(token, context) {
  const path = pathInCode(token.text);
  const known = path && context.links?.[resolveTarget(path, context.path)?.path.toLowerCase()];
  const code = make("code", { text: token.text });
  return known ? make("a", { href: pageAddress(known.path), class: "page-link", title: known.title }, code) : code;
}

const DAY_WORDS = { "-1": "вчера", 0: "сегодня", 1: "завтра" };
export function dateWords(text) {
  const [day, time = ""] = text.split(" ");
  const date = new Date(`${day}T00:00:00`);
  if (Number.isNaN(date.getTime())) {
    return text;
  }
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  const near = DAY_WORDS[Math.round((date - today) / 86400000)];
  const isThisYear = date.getFullYear() === today.getFullYear();
  const words = near || date.toLocaleDateString("ru-RU", { day: "numeric", month: "short", ...(isThisYear ? {} : { year: "numeric" }) });
  return `${words}${time ? ` ${time}` : ""}`;
}

const DAY_MS = 86400000;
const nearWords = new Intl.RelativeTimeFormat("ru", { numeric: "auto" });
const dayStart = date => new Date(date.getFullYear(), date.getMonth(), date.getDate());
const plainDate = text => new Date(text.replace(" ", "T") + (text.length > 10 ? "" : "T00:00"));

// The same moment on the clock of the reader. zone: the one the date names, else the date is written in the reader's own time.
function ownTime(text, zone) {
  const wall = Date.parse(`${text.replace(" ", "T")}Z`);
  try {
    const parts = Object.fromEntries(new Intl.DateTimeFormat("en-GB", { timeZone: zone, hourCycle: "h23", year: "numeric", month: "numeric",
      day: "numeric", hour: "numeric", minute: "numeric" }).formatToParts(new Date(wall)).map(part => [part.type, Number(part.value)]));
    return ownDate(2 * wall - Date.UTC(parts.year, parts.month - 1, parts.day, parts.hour, parts.minute));
  } catch {
    return plainDate(text);
  }
}

function sayDate(text, look, zone) {
  const date = zone && text.length > 10 ? ownTime(text, zone) : plainDate(text);
  const clock = text.length > 10 ? date.toLocaleTimeString("ru-RU", { hour: "2-digit", minute: "2-digit" }) : "";
  const pad = number => String(number).padStart(2, "0");
  const words = look === "full" ? date.toLocaleDateString("ru-RU", { day: "numeric", month: "long", year: "numeric" })
    : look === "near" ? nearWords.format(Math.round((dayStart(date) - dayStart(new Date())) / DAY_MS), "day")
      : dateWords(`${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`);
  return { date, words: `${words}${clock ? ` ${clock}` : ""}` };
}

// data-date lets the page draw it again when the day changes; a reminder that has passed is red, today is green.
function renderDate(token) {
  const start = sayDate(token.date, token.look, token.zone);
  if (Number.isNaN(start.date.getTime())) {
    return make("span", { class: "date-word", text: token.date });
  }
  const isClockOnly = /^\d\d:/.test(token.end);
  const end = token.end ? sayDate(isClockOnly ? `${token.date.slice(0, 10)} ${token.end}` : token.end, token.look, token.zone) : null;
  const last = end?.date || start.date;
  const isWhole = (token.end && !isClockOnly ? token.end : token.date).length === 10;
  const today = dayStart(new Date());
  const isPast = token.remind && (isWhole ? last < today : last < new Date());
  const isToday = start.date < new Date(today.getTime() + DAY_MS) && last >= today;
  const words = `${start.words}${end ? ` → ${isClockOnly ? end.words.split(" ").pop() : end.words}` : ""}`;
  return make("span", { class: `date-word ${token.remind ? "has-reminder" : ""} ${isPast ? "is-past" : isToday ? "is-today" : ""}`,
    data: { date: token.raw || "" }, title: `${token.date}${token.end ? ` → ${token.end}` : ""}${token.zone ? ` (${token.zone}), здесь по вашему времени` : ""}${
      token.remind ? ", напомнить" : ""}` }, token.remind ? icon("bell") : null, words);
}

function renderName(token, context) {
  const [name, anchor = ""] = token.name.split("#");
  const known = /\.md$/i.test(name) ? context.links?.[resolveTarget(name, context.path)?.path.toLowerCase()]
    : context.links?.[`name:${name.trim().toLowerCase()}`];
  // A link that says the name of the page follows a new name; words chosen by a person stay.
  const isName = !!known && (token.label === token.name || known.former?.includes(token.label));
  return known ? make("a", { class: `page-link ${known.verified === undefined ? "" : known.verified ? "is-checked" : "is-old-check"}`, href: pageAddress(known.path, anchor), title: known.path },
    known.icon ? drawSign(known.icon, known.path, { className: "link-sign" }) : null, known.icon ? " " : null, isName && !anchor ? known.title : token.label)
    : make("span", { class: "missing-link", title: "Такой страницы нет", text: token.label });
}

const wordsNode = token => {
  const node = document.createTextNode(token.text);
  if (token.raw !== undefined && token.raw !== token.text) {
    sourceOf.set(node, { text: token.text, raw: token.raw });
  }
  return node;
};

function renderToken(token, context) {
  switch (token.kind) {
    case "code": return renderCode(token, context);
    case "strong": return make("strong", {}, renderTokens(token.children, context));
    case "em": return make("em", {}, renderTokens(token.children, context));
    case "strike": return make("s", {}, renderTokens(token.children, context));
    case "underline": return make("u", {}, renderTokens(token.children, context));
    case "colour": return make("span", { class: token.color.endsWith("_bg") ? `back-${token.color.slice(0, -3)}` : `ink-${token.color}`,
      data: { colour: token.color } }, renderTokens(token.children, context));
    case "link": return renderLink(token, context);
    case "image": return whole(make("span", { class: "inline-image" }, pictureOf(token.target, token.alt, context)), token.raw);
    case "item": return whole(make("a", { class: "item-code", href: itemAddress(token.code), title: "Открыть в трекере",
      text: token.code }),
      token.raw);
    case "break": {
      const lineBreak = make("br");
      sourceOf.set(lineBreak, token.raw);
      return lineBreak;
    }
    case "wiki": return whole(renderName(token, context), token.raw);
    case "date": return whole(renderDate(token), token.raw);
    case "emoji": return whole(make("span", { class: "emoji-word", title: token.text }, ownEmojiPicture(token.name)), token.raw);
    case "math": return whole(make("span", { class: "math-word", data: { tex: token.text }, text: token.text }), token.raw);
    case "person": return context.people?.has(token.name.toLowerCase())
      ? whole(make("span", { class: `person-word ${token.name === context.me ? "is-me" : ""}`, text: `@${token.name}` }), token.raw)
      : document.createTextNode(token.raw);
    default: return wordsNode(token);
  }
}

export function renderTokens(tokens, context) {
  const nodes = tokens.map(token => renderToken(token, context));
  if (context.onMath && nodes.some(node => node.dataset?.tex !== undefined)) {
    context.onMath(nodes.filter(node => node.dataset?.tex !== undefined));
  }
  return nodes;
}

// The words of a block with its line breaks. A piece that cannot be edited needs a place for the caret at the edges.
export function renderWords(value, context) {
  const nodes = linePieces(value).flatMap(piece => {
    if (!piece.lineBreak) {
      return renderTokens(inlineTokens(piece.text), context);
    }
    const lineBreak = make("br");
    sourceOf.set(lineBreak, piece.lineBreak);
    return [lineBreak];
  });
  // The last empty line has no height of its own: the caret needs a second <br> to stand in it.
  if (context.canEdit && nodes[nodes.length - 1]?.nodeName === "BR") {
    nodes.push(make("br", { data: { filler: "1" } }));
  }
  const isStiff = node => node && typeof sourceOf.get(node) === "string";
  if (context.canEdit && nodes.length) {
    if (isStiff(nodes[0])) {
      nodes.unshift(document.createTextNode(NOTHING));
    }
    if (isStiff(nodes[nodes.length - 1])) {
      nodes.push(document.createTextNode(NOTHING));
    }
  }
  return nodes;
}
