// A page HTML read as plain words: which headings, buttons, fields and lists it has. Nothing of it is ever run or shown here. The service
// reads the text itself and puts the parts one under another; the page of the boards asks a closed frame where everything stands
// (html_frame.mjs) and gives the same description with places. The text comes from a stranger, so it is walked once, without patterns that
// look back.
import { viewOf } from "./proto_devices.mjs";

const RAW = ["script", "style", "title", "textarea", "template", "noscript", "svg"];
const MOST = { pieces: 60000, parts: 160, screens: 30, words: 600 };
const NAMED = { amp: "&", lt: "<", gt: ">", quot: "\"", apos: "'", nbsp: " ", laquo: "«", raquo: "»", mdash: "—", ndash: "–", hellip: "…", copy: "©",
  times: "×", middot: "·", bull: "•", rarr: "→", larr: "←" };

export const plainWords = text => String(text ?? "").replace(/&(#x?[0-9a-f]{1,6}|[a-z]{2,8});/gi, (whole, name) => {
  const code = name[0] === "#" ? (/^#x/i.test(name) ? parseInt(name.slice(2), 16) : parseInt(name.slice(1), 10)) : 0;
  return code > 0 && code < 0x110000 ? String.fromCodePoint(code) : NAMED[name.toLowerCase()] ?? whole;
}).replace(/\s+/g, " ").trim();

// [{ tag, look, words }]: a tag ("/div" when it closes), its attributes as they are, and the words right after it.
export function piecesOf(html) {
  const pieces = [];
  let at = html.indexOf("<");
  while (at >= 0 && at < html.length && pieces.length < MOST.pieces) {
    if (html.startsWith("<!--", at)) {
      const end = html.indexOf("-->", at + 4);
      at = end < 0 ? -1 : html.indexOf("<", end + 3);
      continue;
    }
    const [, tag = ""] = html.slice(at + 1, at + 40).match(/^(\/?[a-z][a-z0-9-]*)/i) || [];
    if (!tag) {
      at = html.indexOf("<", at + 1);
      continue;
    }
    // A ">" inside of quotes does not end the tag.
    let end = at + 1 + tag.length;
    for (let quote = ""; end < html.length && (quote || html[end] !== ">"); end++) {
      if (quote) {
        quote = html[end] === quote ? "" : quote;
      } else if (html[end] === "\"" || html[end] === "'") {
        quote = html[end];
      }
    }
    const name = tag.toLowerCase();
    const look = html.slice(at + 1 + tag.length, end);
    if (RAW.includes(name) && !look.endsWith("/")) {
      const close = closing(html, name, end + 1);
      pieces.push({ tag: name, look, words: html.slice(end + 1, close) });
      at = close < html.length ? close : -1;
      continue;
    }
    const next = html.indexOf("<", end + 1);
    pieces.push({ tag: name, look, words: html.slice(end + 1, next < 0 ? html.length : next) });
    at = next;
  }
  return pieces;
}

function closing(html, name, from) {
  for (let at = html.indexOf("</", from); at >= 0; at = html.indexOf("</", at + 2)) {
    if (html.slice(at + 2, at + 2 + name.length).toLowerCase() === name) {
      return at;
    }
  }
  return html.length;
}

export function attributesOf(look) {
  const found = {};
  for (const [, name, , quoted, single, bare] of look.slice(0, 20000).matchAll(/([a-z][\w:-]{0,60})(\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'>]+)))?/gi)) {
    found[name.toLowerCase()] ??= plainWords(quoted ?? single ?? bare ?? "").slice(0, 2000);
  }
  return found;
}

export function titleOfHtml(html) {
  const title = piecesOf(html.slice(0, 200000)).find(piece => piece.tag === "title");
  return title ? plainWords(title.words).slice(0, 200) : "";
}

// ---------------------------------------------------------------- one thing of a page -> one part of a screen

const FIELD_OF = { password: "password", search: "search", date: "date", "datetime-local": "date", checkbox: "check", radio: "radio", range: "slider",
  number: "stepper" };
const cut = (text, most = MOST.words) => plainWords(text).slice(0, most);

function fieldPart({ tag, type, value, isOn }, text, entries, look) {
  if (["button", "submit", "reset", "image"].includes(type)) {
    return { part: "button", text: text || cut(value) || "Готово", ...look };
  }
  if (type === "hidden") {
    return null;
  }
  const part = tag === "textarea" ? "area" : tag === "select" ? "picker" : FIELD_OF[type] || "field";
  if (part === "radio") {
    return { part, items: [text || "Вариант"], value: isOn ? 0 : 1, ...look };
  }
  return { part, text, ...(part === "picker" ? { items: entries } : {}), ...(["slider", "stepper"].includes(part) ? { value: Number(value) || 0 } : {}),
    ...(part === "check" ? { on: !!isOn } : {}), ...look };
}

// given: { tag, type, role, className, text, items: [{ text, href }], href, isOn, value, isLow, x, y, width, height, size, bold, align }
export function partOfThing(given) {
  const { tag, type = "", role = "", className = "", href = "" } = given;
  const place = Object.fromEntries(["x", "y", "width", "height"].filter(side => Number.isFinite(given[side])).map(side => [side, Math.round(given[side])]));
  const look = { ...place, ...(Number.isFinite(given.size) ? { text_size: Math.round(given.size) } : {}),
    ...(["center", "right"].includes(given.align) ? { align: given.align } : {}) };
  const text = cut(given.text);
  const go = href.startsWith("#") && href.length > 1 ? { go: href.slice(1, 200) } : {};
  const items = (given.items || []).slice(0, 24).map(item => ({ text: cut(item.text, 120), go: item.href?.startsWith("#") ? item.href.slice(1, 200) : "" }))
    .filter(item => item.text);
  const goals = most => (items.some(item => item.go) ? { go_items: items.slice(0, most).map(item => item.go) } : {});
  const entries = items.map(item => item.text);
  if (/^h[1-6]$/.test(tag)) {
    return text ? { part: "title", text, text_size: { h1: 28, h2: 23, h3: 20 }[tag] || 17, ...look } : null;
  }
  if (["input", "textarea", "select"].includes(tag)) {
    return fieldPart({ ...given, type }, text, entries, look);
  }
  if (tag === "nav" || role === "tablist") {
    return entries.length < 2 ? null : given.isLow ? { part: "tab_bar", items: entries.slice(0, 5).map(entry => `star|${entry}`), ...goals(5), ...look }
      : { part: "tabs", items: entries.slice(0, 6), ...goals(6), ...look };
  }
  if (["ul", "ol", "table"].includes(tag)) {
    return entries.length ? { part: tag === "table" ? "table" : "list", items: entries, ...goals(24), height: Math.max(56, entries.length * 52), ...look }
      : null;
  }
  if (tag === "button" || role === "button" || (tag === "a" && /btn|button|cta/i.test(className))) {
    return text ? { part: "button", text, ...go, ...look } : { part: "icon_button", ...go, ...look };
  }
  if (tag === "a") {
    return text ? { part: "text_button", text, ...go, ...look } : null;
  }
  const plain = { img: "picture", picture: "picture", svg: "picture", canvas: "picture", video: "video", iframe: "video", hr: "divider", box: "box" }[tag];
  if (plain) {
    return { part: plain, ...look };
  }
  if (tag === "progress" || tag === "meter") {
    return { part: "progress", value: Math.round((Number(given.value) || 0) * 100), ...look };
  }
  // A paragraph takes as many rows as its words need, when nobody has measured it.
  return text ? { part: given.bold ? "title" : "text", text, ...(given.bold ? { text_size: 16 } : {}),
    height: Math.max(26, Math.ceil(text.length / 38) * 22), ...look } : null;
}

// ---------------------------------------------------------------- the service: only the text

const BLOCKS = new Set(["div", "p", "section", "article", "header", "footer", "main", "form", "fieldset", "aside", "blockquote", "figure", "figcaption",
  "br", "dd", "dt", "body"]);
const LISTS = ["ul", "ol", "table", "nav", "select"];
const ENTRY = { ul: "li", ol: "li", table: "tr", nav: "a", select: "option" };
const ALONE = ["input", "textarea", "img", "video", "iframe", "progress", "meter", "hr", "svg", "canvas"];
const UNSEEN = ["script", "style", "title", "template", "noscript", "head"];
const WRITTEN = /^(h[1-6]|button|a|label|p)$/;

class HtmlReader {
  constructor(device) {
    Object.assign(this, { device, screens: [], words: "", open: null, list: null, label: "" });
    this.start();
  }

  start(title = "", id = "") {
    this.screen = { title, id, device: this.device, points: "phone", parts: [] };
    this.screens.push(this.screen);
  }

  add(thing) {
    const part = this.screen.parts.length < MOST.parts ? partOfThing(thing) : null;
    part && this.screen.parts.push(part);
  }

  flush() {
    const text = plainWords(this.words);
    this.words = "";
    if (!text) {
      return;
    }
    if (this.list) {
      const entry = this.list.items.at(-1);
      entry && (entry.text = `${entry.text}${entry.text ? "|" : ""}${text.replace(/\|/g, "/")}`);
    } else if (this.open?.tag === "label") {
      this.label = text;
    } else {
      this.add({ tag: "p", text });
    }
  }

  inList(tag, given, isLate) {
    const { list } = this;
    if (tag === `/${list.tag}`) {
      this.flush();
      this.add({ tag: list.tag, items: list.items, text: this.label, isLow: list.tag === "nav" && isLate });
      Object.assign(this, { list: null, label: "" });
    } else if (tag === ENTRY[list.tag]) {
      this.flush();
      list.items.push({ text: "", href: given.href || "" });
    } else if (tag === "a" && list.items.length) {
      list.items.at(-1).href ||= given.href || "";
    } else if (["/td", "/th", "/li", "/tr"].includes(tag)) {
      this.flush();
    }
  }

  alone(tag, given) {
    const before = this.open?.tag === "label" ? plainWords(this.words) : "";
    before ? this.words = "" : this.flush();
    const high = tag === "input" ? 0 : Number(given.height);
    this.add({ tag, type: (given.type || "").toLowerCase(), text: before || this.label || given.placeholder || given["aria-label"] || given.value || "",
      isOn: "checked" in given, value: given.value, ...(high > 0 ? { height: Math.min(600, high) } : {}) });
    this.label = "";
  }

  close() {
    const { open } = this;
    const text = plainWords(this.words);
    if (open.tag === "label" || open.tag === "p") {
      this.flush();
    } else {
      this.words = "";
      this.add({ tag: open.tag, text, href: open.given.href || "", className: open.given.class || "", role: open.given.role || "" });
    }
    this.open = null;
  }

  read(tag, given, isLate) {
    if (this.list) {
      this.inList(tag, given, isLate);
    } else if (LISTS.includes(tag)) {
      this.flush();
      this.list = { tag, items: [] };
    } else if (ALONE.includes(tag)) {
      this.alone(tag, given);
    } else if (WRITTEN.test(tag)) {
      this.flush();
      this.open = { tag, given };
    } else if (this.open && tag === `/${this.open.tag}`) {
      this.close();
    } else if (BLOCKS.has(tag.replace("/", ""))) {
      this.flush();
    }
  }
}

export function screensOfHtml(html, { device = "phone" } = {}) {
  const pieces = piecesOf(html);
  const marks = pieces.map(({ tag, look }) => (tag === "section" || tag === "main" || (tag[0] !== "/" && look.includes("data-screen")) ? attributesOf(look)
    : null));
  const nameOf = given => given?.id || given?.["data-screen"] || "";
  const isApart = marks.filter(nameOf).length > 1;
  const reader = new HtmlReader(device);
  pieces.forEach(({ tag, look, words }, index) => {
    if (UNSEEN.includes(tag)) {
      return;
    }
    if (isApart && nameOf(marks[index])) {
      reader.flush();
      reader.start(marks[index]["aria-label"] || marks[index]["data-title"] || "", nameOf(marks[index]));
    }
    reader.read(tag, tag[0] === "/" ? {} : attributesOf(look), index > pieces.length * 0.6);
    reader.words += ["textarea", "svg"].includes(tag) ? "" : `${tag === "br" ? " " : ""}${words}`;
  });
  reader.flush();
  return named(reader.screens.filter(entry => entry.parts.length).slice(0, MOST.screens));
}

// A screen without a name takes its first heading; links "#id" become the numbers of the screens by order.
function named(screens) {
  const order = new Map(screens.map((screen, index) => [screen.id, String(index + 1)]).filter(([id]) => id));
  const goal = wanted => order.get(wanted) || "";
  return { screens: screens.map(({ id: _, ...screen }, index) => ({ ...screen, title: (screen.title || screen.parts.find(part => part.part === "title")?.text
    || `Экран ${index + 1}`).slice(0, 80), parts: screen.parts.map(part => ({ ...part, ...(part.go ? { go: goal(part.go) } : {}),
    ...(part.go_items ? { go_items: part.go_items.map(goal) } : {}) })) })) };
}

// ---------------------------------------------------------------- the page: places measured in a closed frame

const number = (value, least, most) => (Number.isFinite(value) ? Math.max(least, Math.min(most, value)) : null);
const words = value => (typeof value === "string" ? value.slice(0, 2000) : "");

function measuredThing(thing, scale, limit) {
  const place = { x: number(thing?.x, 0, 5000), y: number(thing?.y, 0, 40000), width: number(thing?.width, 4, 5000), height: number(thing?.height, 4, 5000) };
  if (Object.values(place).some(value => value === null) || (place.y + place.height) * scale > limit) {
    return null;
  }
  const items = (Array.isArray(thing.items) ? thing.items : []).slice(0, 24).map(item => ({ text: words(item?.text), href: words(item?.href) }));
  return partOfThing({ tag: words(thing.tag).toLowerCase(), type: words(thing.type).toLowerCase(), role: words(thing.role), className: words(thing.className),
    text: words(thing.text), href: words(thing.href), value: words(String(thing.value ?? "")), isOn: thing.isOn === true, isLow: thing.isLow === true,
    bold: thing.bold === true, align: words(thing.align), size: (number(thing.size, 6, 200) || 16) * scale, items,
    ...Object.fromEntries(Object.entries(place).map(([side, value]) => [side, value * scale])) });
}

// report: [{ id, title, width, things: [as partOfThing takes them, with places] }] from the frame. It is a stranger's word: only numbers in
// their limits and plain words pass.
export function screensOfReport(report, { device = "phone" } = {}) {
  const view = viewOf({ device });
  const list = (Array.isArray(report) ? report.slice(0, MOST.screens) : []).filter(entry => entry && Array.isArray(entry.things));
  return named(list.map(entry => {
    const scale = view.width / (number(entry.width, 100, 5000) || view.width);
    const parts = entry.things.slice(0, MOST.parts).map(thing => measuredThing(thing, scale, view.height * 6)).filter(Boolean);
    const bottom = Math.max(0, ...parts.map(part => part.y + part.height));
    return { id: words(entry.id), title: cut(words(entry.title), 80), device, height: Math.round(Math.max(view.height, bottom + 16)), parts };
  }).filter(entry => entry.parts.length));
}
